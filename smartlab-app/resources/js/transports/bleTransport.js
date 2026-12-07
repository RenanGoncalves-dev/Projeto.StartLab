import { Capacitor } from '@capacitor/core';
import { SMARTLAB_BLE, inferNodeKeyFromName } from './protocol.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function isCapacitorNative() {
  if (Capacitor && typeof Capacitor.isNativePlatform === 'function') {
    return Capacitor.isNativePlatform();
  }
  return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
}

export class SmartLabBleTransport {
  constructor() {
    this.capBle = null;
    this.initialized = false;
    this.connections = new Map();
    this.buffers = new Map();
    this.pending = new Map();
    this.writeQueues = new Map();
    this.onChange = null;
  }

  async ensureReady() {
    if (this.initialized) return;
    if (isCapacitorNative()) {
      const mod = await import('@capacitor-community/bluetooth-le');
      this.capBle = mod.BleClient;
      await this.capBle.initialize({ androidNeverForLocation: true });
    }
    this.initialized = true;
  }

  isConnected(nodeKey) {
    return this.connections.has(nodeKey);
  }

  getConnectedNodes() {
    const out = {};
    for (const [key, info] of this.connections.entries()) {
      out[key] = { name: info.name, deviceId: info.deviceId };
    }
    return out;
  }

  async scanSmartLab(durationMs = 4500) {
    await this.ensureReady();
    if (this.capBle) {
      const enabled = await this.capBle.isEnabled();
      if (!enabled) {
        await this.capBle.requestEnable();
      }

      const matched = new Map();
      const allNearby = new Map();
      const mergeEntry = (map, id, name, uuids, rssi) => {
        const prev = map.get(id);
        const mergedName = name || prev?.name || '';
        const uuidSet = new Set([...(prev?.uuids || []), ...uuids]);
        const nextRssi = typeof rssi === 'number' ? rssi : (prev?.rssi ?? null);
        map.set(id, {
          deviceId: id,
          name: mergedName,
          rssi: nextRssi,
          uuids: Array.from(uuidSet),
          nodeKey: inferNodeKeyFromName(mergedName),
        });
      };

      const collect = (result, requireMatch) => {
        const id = result.device?.deviceId;
        if (!id) return;
        const name = (result.device?.name || result.localName || '').trim();
        const uuids = [...(result.uuids || []), ...(result.device?.uuids || [])].map((u) => String(u).toLowerCase());
        mergeEntry(allNearby, id, name, uuids, result.rssi ?? null);

        const hasName = name.toLowerCase().includes('smartlab');
        const hasUuid = uuids.includes(SMARTLAB_BLE.serviceUuid);
        if (!requireMatch || hasName || hasUuid) {
          mergeEntry(matched, id, name, uuids, result.rssi ?? null);
        }
      };

      const runScan = async (options, waitMs, requireMatch) => {
        await this.capBle.requestLEScan(options, (result) => collect(result, requireMatch));
        try {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        } finally {
          await this.capBle.stopLEScan();
        }
      };

      await runScan(
        { services: [SMARTLAB_BLE.serviceUuid], scanMode: 2, allowDuplicates: true },
        Math.min(durationMs, 2500),
        false
      );

      if (matched.size === 0) {
        await runScan({ scanMode: 2, allowDuplicates: true }, 3000, true);
      }

      const byRssiDesc = (a, b) => (b.rssi ?? -999) - (a.rssi ?? -999);
      if (matched.size > 0) {
        return Array.from(matched.values())
          .sort(byRssiDesc)
          .map((d) => ({ ...d, name: d.name || 'SmartLab' }));
      }

      if (allNearby.size > 0) {
        return Array.from(allNearby.values())
          .sort(byRssiDesc)
          .slice(0, 10)
          .map((d) => ({ ...d, name: d.name || 'Dispositivo BLE', isFallback: true }));
      }

      const locOn = await this.capBle.isLocationEnabled().catch(() => true);
      if (locOn === false) {
        throw new Error('Nenhum pacote BLE recebido. Ative a Localização (GPS) do celular e tente novamente.');
      }
      throw new Error('Nenhum dispositivo BLE detectado por perto. Verifique o ESP32 e tente o Seletor BLE nativo.');
    }

    if (!navigator.bluetooth) {
      throw new Error('BLE indisponível neste navegador. Use o APK Android ou mude para Wi-Fi.');
    }

    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [SMARTLAB_BLE.serviceUuid] }],
      optionalServices: [SMARTLAB_BLE.serviceUuid],
    });
    return [
      {
        deviceId: device.id,
        name: device.name || 'SmartLab',
        rssi: null,
        nodeKey: inferNodeKeyFromName(device.name),
        webDevice: device,
      },
    ];
  }

  async pickDeviceNative() {
    await this.ensureReady();
    if (this.capBle) {
      const enabled = await this.capBle.isEnabled();
      if (!enabled) {
        await this.capBle.requestEnable();
      }
      const device = await this.capBle.requestDevice({
        optionalServices: [SMARTLAB_BLE.serviceUuid],
      });
      const name = device.name || 'SmartLab';
      return {
        deviceId: device.deviceId,
        name,
        rssi: null,
        nodeKey: inferNodeKeyFromName(name),
      };
    }
    const list = await this.scanSmartLab(4500);
    return list[0];
  }

  async connect(nodeKey, target) {
    await this.ensureReady();
    await this.disconnect(nodeKey);

    if (this.capBle) {
      const deviceId = target.deviceId;
      await this.capBle.connect(deviceId, () => {
        this.cleanupNode(nodeKey);
      });
      try {
        const hasSmartLab = (services) => {
          const svc = (services || []).find((s) => String(s.uuid).toLowerCase() === SMARTLAB_BLE.serviceUuid);
          if (!svc || !Array.isArray(svc.characteristics)) return false;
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
          const foundUuids = (services || []).map((s) => s.uuid).join(', ') || 'nenhum';
          throw new Error(
            `Serviço GATT SmartLab não encontrado em ${target.name || deviceId} (${deviceId}). Serviços encontrados: ${foundUuids}. Verifique se selecionou a placa certa ou regrave o firmware.`
          );
        }
        await this.capBle.startNotifications(
          deviceId,
          SMARTLAB_BLE.serviceUuid,
          SMARTLAB_BLE.txCharUuid,
          (value) => this.handleNotifyBytes(nodeKey, value)
        );
      } catch (err) {
        await this.capBle.disconnect(deviceId).catch(() => undefined);
        throw err;
      }
      this.connections.set(nodeKey, {
        kind: 'capacitor',
        deviceId,
        name: target.name || nodeKey,
      });
    } else {
      const webDevice = target.webDevice;
      if (!webDevice) {
        throw new Error('Selecione o dispositivo pelo seletor BLE do navegador.');
      }
      webDevice.addEventListener('gattserverdisconnected', () => this.cleanupNode(nodeKey));
      const server = await webDevice.gatt.connect();
      const service = await server.getPrimaryService(SMARTLAB_BLE.serviceUuid);
      const rxChar = await service.getCharacteristic(SMARTLAB_BLE.rxCharUuid);
      const txChar = await service.getCharacteristic(SMARTLAB_BLE.txCharUuid);
      await txChar.startNotifications();
      txChar.addEventListener('characteristicvaluechanged', (ev) => {
        this.handleNotifyBytes(nodeKey, ev.target.value);
      });
      this.connections.set(nodeKey, {
        kind: 'web',
        deviceId: webDevice.id,
        name: webDevice.name || nodeKey,
        webDevice,
        rxChar,
      });
    }

    this.buffers.set(nodeKey, '');
    if (this.onChange) this.onChange(this.getConnectedNodes());
  }

  async disconnect(nodeKey) {
    const info = this.connections.get(nodeKey);
    if (!info) return;
    try {
      if (info.kind === 'capacitor' && this.capBle) {
        await this.capBle.stopNotifications(info.deviceId, SMARTLAB_BLE.serviceUuid, SMARTLAB_BLE.txCharUuid);
        await this.capBle.disconnect(info.deviceId);
      } else if (info.kind === 'web' && info.webDevice?.gatt?.connected) {
        info.webDevice.gatt.disconnect();
      }
    } catch {
      // Ignora erro de desconexao caso o periférico ja tenha caido
    } finally {
      this.cleanupNode(nodeKey);
    }
  }

  cleanupNode(nodeKey) {
    this.connections.delete(nodeKey);
    this.buffers.delete(nodeKey);
    const pending = this.pending.get(nodeKey);
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Dispositivo BLE desconectado.'));
      this.pending.delete(nodeKey);
    }
    if (this.onChange) this.onChange(this.getConnectedNodes());
  }

  handleNotifyBytes(nodeKey, dataView) {
    const chunk = decoder.decode(dataView);
    const merged = (this.buffers.get(nodeKey) || '') + chunk;
    const lines = merged.split('\n');
    this.buffers.set(nodeKey, lines.pop() || '');

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const pending = this.pending.get(nodeKey);
      if (pending) {
        clearTimeout(pending.timer);
        this.pending.delete(nodeKey);
        try {
          pending.resolve(JSON.parse(line));
        } catch {
          pending.reject(new Error('Resposta JSON inválida via BLE.'));
        }
      }
    }
  }

  sendCommand(nodeKey, cmd, timeoutMs = 4000) {
    const prev = this.writeQueues.get(nodeKey) || Promise.resolve();
    const task = prev.then(() => this.sendCommandImmediate(nodeKey, cmd, timeoutMs));
    this.writeQueues.set(nodeKey, task.catch(() => {}));
    return task;
  }

  async sendCommandImmediate(nodeKey, cmd, timeoutMs) {
    const info = this.connections.get(nodeKey);
    if (!info) {
      throw new Error(`Nó '${nodeKey}' não está conectado via BLE.`);
    }

    const bytes = encoder.encode(cmd);
    const payload = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.get(nodeKey)) {
          this.pending.delete(nodeKey);
          reject(new Error(`Tempo esgotado aguardando resposta BLE de ${nodeKey}.`));
        }
      }, timeoutMs);

      this.pending.set(nodeKey, { resolve, reject, timer });

      const writePromise = (info.kind === 'capacitor' && this.capBle)
        ? this.capBle.write(info.deviceId, SMARTLAB_BLE.serviceUuid, SMARTLAB_BLE.rxCharUuid, payload)
        : info.rxChar.writeValue(bytes);

      writePromise.catch((err) => {
        clearTimeout(timer);
        if (this.pending.get(nodeKey)) {
          this.pending.delete(nodeKey);
          reject(err);
        }
      });
    });
  }
}
