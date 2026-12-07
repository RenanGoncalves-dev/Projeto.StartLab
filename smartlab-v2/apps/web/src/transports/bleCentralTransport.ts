import { Capacitor } from '@capacitor/core';
import { CENTRAL_DEFAULTS, SMARTLAB_BLE, parseResilientJson } from '@smartlab/shared';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface BleDiscoveredDevice {
  deviceId: string;
  name: string;
  rssi: number | null;
  uuids?: string[];
  isFallback?: boolean;
  webDevice?: BluetoothDevice;
}

interface PendingCommand {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface ActiveConnection {
  kind: 'capacitor' | 'web';
  deviceId: string;
  name: string;
  webDevice?: BluetoothDevice;
  rxChar?: BluetoothRemoteGATTCharacteristic;
}

export function isCapacitorNative(): boolean {
  if (Capacitor && typeof Capacitor.isNativePlatform === 'function') {
    return Capacitor.isNativePlatform();
  }
  const winCap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(winCap && typeof winCap.isNativePlatform === 'function' && winCap.isNativePlatform());
}

export class BleCentralTransport {
  private capBle: typeof import('@capacitor-community/bluetooth-le').BleClient | null = null;
  private initialized = false;
  private conn: ActiveConnection | null = null;
  private rxBuffer = '';
  private pending: PendingCommand | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();
  public onStatusChange: ((connected: boolean, deviceName: string, deviceId?: string) => void) | null = null;

  async ensureReady(): Promise<void> {
    if (this.initialized) return;
    if (isCapacitorNative()) {
      const mod = await import('@capacitor-community/bluetooth-le');
      this.capBle = mod.BleClient;
      await this.capBle.initialize({ androidNeverForLocation: true });
    }
    this.initialized = true;
  }

  isConnected(): boolean {
    return this.conn !== null;
  }

  getDeviceName(): string {
    return this.conn?.name || '';
  }

  getDeviceId(): string {
    return this.conn?.deviceId || '';
  }

  async scanSmartLab(durationMs = 4500): Promise<BleDiscoveredDevice[]> {
    await this.ensureReady();

    if (this.capBle) {
      const enabled = await this.capBle.isEnabled();
      if (!enabled) await this.capBle.requestEnable();

      const matched = new Map<string, BleDiscoveredDevice>();
      const allNearby = new Map<string, BleDiscoveredDevice>();

      const mergeEntry = (
        map: Map<string, BleDiscoveredDevice>,
        id: string,
        name: string,
        uuids: string[],
        rssi: number | null
      ) => {
        const prev = map.get(id);
        const mergedName = name || prev?.name || '';
        const uuidSet = new Set([...(prev?.uuids || []), ...uuids]);
        const nextRssi = typeof rssi === 'number' ? rssi : (prev?.rssi ?? null);
        map.set(id, {
          deviceId: id,
          name: mergedName,
          rssi: nextRssi,
          uuids: Array.from(uuidSet),
        });
      };

      const collect = (
        result: { device?: { deviceId?: string; name?: string; uuids?: string[] }; localName?: string; uuids?: string[]; rssi?: number },
        requireMatch: boolean
      ) => {
        const id = result.device?.deviceId;
        if (!id) return;
        const name = (result.device?.name || result.localName || '').trim();
        const uuids = [...(result.uuids || []), ...(result.device?.uuids || [])].map((u) =>
          String(u).toLowerCase()
        );
        const rssi = typeof result.rssi === 'number' ? result.rssi : null;
        mergeEntry(allNearby, id, name, uuids, rssi);

        const lower = name.toLowerCase();
        const hasName = lower.includes('smartlab') || lower.includes('central');
        const hasUuid = uuids.includes(SMARTLAB_BLE.serviceUuid);
        if (!requireMatch || hasName || hasUuid) {
          mergeEntry(matched, id, name, uuids, rssi);
        }
      };

      const runScan = async (
        options: { services?: string[]; scanMode?: number; allowDuplicates?: boolean },
        waitMs: number,
        requireMatch: boolean
      ) => {
        await this.capBle!.requestLEScan(options, (result) => collect(result, requireMatch));
        try {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        } finally {
          await this.capBle!.stopLEScan();
        }
      };

      // Scan unico ativo sem filtro restritivo para descobrir todas as placas (Central, TV, Tomada, Bocal)
      await runScan({ scanMode: 2, allowDuplicates: true }, durationMs, true);

      const byPriority = (a: BleDiscoveredDevice, b: BleDiscoveredDevice) => {
        const aCentral = a.name.toLowerCase().includes('central') ? 1 : 0;
        const bCentral = b.name.toLowerCase().includes('central') ? 1 : 0;
        if (aCentral !== bCentral) return bCentral - aCentral;
        return (b.rssi ?? -999) - (a.rssi ?? -999);
      };

      if (matched.size > 0) {
        return Array.from(matched.values())
          .sort(byPriority)
          .map((d) => ({ ...d, name: d.name || `SmartLab (${d.deviceId.slice(-5)})` }));
      }

      if (allNearby.size > 0) {
        return Array.from(allNearby.values())
          .sort(byPriority)
          .slice(0, 10)
          .map((d) => ({ ...d, name: d.name || `Dispositivo BLE (${d.deviceId.slice(-5)})`, isFallback: true }));
      }

      const locOn = await this.capBle.isLocationEnabled().catch(() => true);
      if (locOn === false) {
        throw new Error('Nenhum pacote BLE recebido. Ative a Localização (GPS) do celular e tente novamente.');
      }
      throw new Error('Nenhum dispositivo BLE detectado por perto. Verifique a Central e tente o Seletor BLE nativo.');
    }

    if (!navigator.bluetooth) {
      throw new Error('Bluetooth Web indisponível neste navegador. Use Chrome/Edge ou o APK Android.');
    }

    const webDevice = await navigator.bluetooth.requestDevice({
      filters: [{ services: [SMARTLAB_BLE.serviceUuid] }, { namePrefix: 'SmartLab' }],
      optionalServices: [SMARTLAB_BLE.serviceUuid],
    });
    return [
      {
        deviceId: webDevice.id,
        name: webDevice.name || `SmartLab (${webDevice.id.slice(-5)})`,
        rssi: null,
        webDevice,
      },
    ];
  }

  async pickDeviceNative(): Promise<BleDiscoveredDevice> {
    await this.ensureReady();
    if (this.capBle) {
      const enabled = await this.capBle.isEnabled();
      if (!enabled) await this.capBle.requestEnable();
      const device = await this.capBle.requestDevice({
        optionalServices: [SMARTLAB_BLE.serviceUuid],
      });
      return {
        deviceId: device.deviceId,
        name: device.name || CENTRAL_DEFAULTS.bleName,
        rssi: null,
      };
    }
    const list = await this.scanSmartLab(4500);
    return list[0];
  }

  async scanAndPickCentral(durationMs = 4500): Promise<BleDiscoveredDevice> {
    const list = await this.scanSmartLab(durationMs);
    const central = list.find((d) => d.name.toLowerCase().includes('central'));
    return central || list[0];
  }

  private async verifyOrRefreshServices(deviceId: string, deviceName: string): Promise<void> {
    if (!this.capBle) return;

    const hasSmartLab = (services: Awaited<ReturnType<typeof this.capBle.getServices>>) => {
      const svc = services.find((s) => String(s.uuid).toLowerCase() === SMARTLAB_BLE.serviceUuid);
      if (!svc) return false;
      const charUuids = new Set(svc.characteristics.map((c) => String(c.uuid).toLowerCase()));
      return charUuids.has(SMARTLAB_BLE.rxCharUuid) && charUuids.has(SMARTLAB_BLE.txCharUuid);
    };

    let services = await this.capBle.getServices(deviceId);
    if (!hasSmartLab(services)) {
      await this.capBle.discoverServices(deviceId);
      await new Promise((resolve) => setTimeout(resolve, 250));
      services = await this.capBle.getServices(deviceId);
    }

    if (!hasSmartLab(services)) {
      const foundUuids = services.map((s) => s.uuid).join(', ') || 'nenhum';
      throw new Error(
        `Serviço GATT SmartLab não encontrado em ${deviceName || deviceId} (${deviceId}). Serviços encontrados: ${foundUuids}. Verifique se selecionou a placa certa ou regrave o firmware.`
      );
    }
  }

  async connect(target?: BleDiscoveredDevice): Promise<void> {
    await this.ensureReady();
    const chosen = target || (await this.scanAndPickCentral());
    await this.disconnect();

    if (this.capBle) {
      await this.capBle.connect(chosen.deviceId, () => {
        this.cleanup();
      });
      try {
        await this.verifyOrRefreshServices(chosen.deviceId, chosen.name);
        await this.capBle.startNotifications(
          chosen.deviceId,
          SMARTLAB_BLE.serviceUuid,
          SMARTLAB_BLE.txCharUuid,
          (value) => this.handleNotifyBytes(value)
        );
      } catch (err) {
        await this.capBle.disconnect(chosen.deviceId).catch(() => undefined);
        throw err;
      }
      this.conn = {
        kind: 'capacitor',
        deviceId: chosen.deviceId,
        name: chosen.name,
      };
    } else {
      const webDevice = chosen.webDevice;
      if (!webDevice?.gatt) {
        throw new Error('Dispositivo Web Bluetooth inválido.');
      }
      webDevice.addEventListener('gattserverdisconnected', () => this.cleanup());
      const server = await webDevice.gatt.connect();
      const service = await server.getPrimaryService(SMARTLAB_BLE.serviceUuid);
      const rxChar = await service.getCharacteristic(SMARTLAB_BLE.rxCharUuid);
      const txChar = await service.getCharacteristic(SMARTLAB_BLE.txCharUuid);
      await txChar.startNotifications();
      txChar.addEventListener('characteristicvaluechanged', (ev) => {
        const val = (ev.target as BluetoothRemoteGATTCharacteristic).value;
        if (val) this.handleNotifyBytes(val);
      });
      this.conn = {
        kind: 'web',
        deviceId: webDevice.id,
        name: chosen.name,
        webDevice,
        rxChar,
      };
    }

    this.rxBuffer = '';
    if (this.onStatusChange) this.onStatusChange(true, this.conn.name, this.conn.deviceId);
  }

  async disconnect(): Promise<void> {
    if (!this.conn) return;
    const active = this.conn;
    try {
      if (active.kind === 'capacitor' && this.capBle) {
        await this.capBle.stopNotifications(
          active.deviceId,
          SMARTLAB_BLE.serviceUuid,
          SMARTLAB_BLE.txCharUuid
        );
        await this.capBle.disconnect(active.deviceId);
      } else if (active.kind === 'web' && active.webDevice?.gatt?.connected) {
        active.webDevice.gatt.disconnect();
      }
    } catch {
      // Ignora erro caso o periférico já tenha desconectado
    } finally {
      this.cleanup();
    }
  }

  private cleanup(): void {
    this.conn = null;
    this.rxBuffer = '';
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error('Central BLE desconectada.'));
      this.pending = null;
    }
    if (this.onStatusChange) this.onStatusChange(false, '', '');
  }

  private handleNotifyBytes(dataView: DataView): void {
    const chunk = decoder.decode(dataView);
    const merged = this.rxBuffer + chunk;
    const lines = merged.split('\n');
    this.rxBuffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (this.pending) {
        const current = this.pending;
        clearTimeout(current.timer);
        this.pending = null;
        current.resolve(parseResilientJson(line));
      }
    }
  }

  sendCommand(cmd: string, timeoutMs = 4500): Promise<Record<string, unknown>> {
    const task = this.writeQueue.then(() => this.sendCommandImmediate(cmd, timeoutMs));
    this.writeQueue = task.catch(() => undefined);
    return task;
  }

  private sendCommandImmediate(cmd: string, timeoutMs: number): Promise<Record<string, unknown>> {
    const active = this.conn;
    if (!active) {
      return Promise.reject(new Error('Conecte a SmartLab-Central via BLE primeiro.'));
    }

    const bytes = encoder.encode(cmd);
    const payload = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending) {
          this.pending = null;
          reject(new Error('Tempo esgotado aguardando resposta da Central BLE.'));
        }
      }, timeoutMs);

      this.pending = { resolve, reject, timer };

      const writePromise =
        active.kind === 'capacitor' && this.capBle
          ? this.capBle
              .write(active.deviceId, SMARTLAB_BLE.serviceUuid, SMARTLAB_BLE.rxCharUuid, payload)
              .catch(async (err: unknown) => {
                const msg = err instanceof Error ? err.message : String(err);
                if (!/characteristic not found/i.test(msg)) {
                  throw err;
                }
                await this.capBle!.discoverServices(active.deviceId);
                await new Promise((r) => setTimeout(r, 200));
                await this.capBle!.write(active.deviceId, SMARTLAB_BLE.serviceUuid, SMARTLAB_BLE.rxCharUuid, payload);
              })
          : active.rxChar!.writeValue(bytes);

      writePromise.catch((err: unknown) => {
        clearTimeout(timer);
        if (this.pending) {
          this.pending = null;
          reject(err instanceof Error ? err : new Error('Erro de escrita BLE.'));
        }
      });
    });
  }
}
