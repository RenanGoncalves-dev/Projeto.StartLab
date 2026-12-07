import {
  SaraEngine,
  WsEventSchema,
  type CommandLogEntry,
  type CommandSource,
  type NodeKey,
  type SaraState,
  type TransportMode,
  type TvStatus,
} from '@smartlab/shared';
import { useQueryClient } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SaraVoiceController } from '../sara/saraVoice.js';
import type { BleDiscoveredDevice } from '../transports/bleCentralTransport.js';
import { CentralClient } from '../transports/centralClient.js';

export type TabKey = 'central' | 'tv' | 'tomada' | 'bocal' | 'sara' | 'history';

interface SmartLabContextValue {
  client: CentralClient;
  saraVoice: SaraVoiceController;
  saraEngine: SaraEngine;
  mode: TransportMode;
  setMode: (mode: TransportMode) => void;
  bleConnected: boolean;
  bleDeviceName: string;
  bleDeviceId: string;
  discoveredBle: BleDiscoveredDevice[];
  scanBle: () => Promise<void>;
  pickBleNative: () => Promise<void>;
  connectBle: (device?: BleDiscoveredDevice) => Promise<void>;
  disconnectBle: () => Promise<void>;
  testConnection: () => Promise<void>;
  globalStatus: { text: string; isError: boolean };
  setGlobalStatus: (text: string, isError?: boolean) => void;
  sendNodeCmd: (nodeKey: NodeKey, cmd: string, source?: CommandSource) => Promise<Record<string, unknown>>;
  runScene: (sceneId: string) => Promise<Record<string, unknown>>;
  localLogs: CommandLogEntry[];
  saraState: SaraState;
  refreshSaraState: () => void;
  wsConnected: boolean;
}

const SmartLabContext = createContext<SmartLabContextValue | null>(null);

function isLeafNodeBleName(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.includes('central')) return false;
  return (
    lower.includes('smartlab-tv') ||
    lower.includes('smartlab-tomada') ||
    lower.includes('smartlab-bocal')
  );
}

export function SmartLabProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const client = useMemo(() => new CentralClient(), []);
  const saraVoice = useMemo(() => new SaraVoiceController(), []);

  const [mode, setModeState] = useState<TransportMode>(client.mode);
  const [bleConnected, setBleConnected] = useState<boolean>(client.ble.isConnected());
  const [bleDeviceName, setBleDeviceName] = useState<string>(client.ble.getDeviceName());
  const [bleDeviceId, setBleDeviceId] = useState<string>(client.ble.getDeviceId());
  const [discoveredBle, setDiscoveredBle] = useState<BleDiscoveredDevice[]>([]);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [globalStatus, setGlobalStatusState] = useState<{ text: string; isError: boolean }>({
    text: client.mode === 'ble' ? 'Central via BLE' : client.mode === 'wifi' ? 'Central via Wi-Fi' : 'API Fastify + WebSocket',
    isError: false,
  });
  const [localLogs, setLocalLogs] = useState<CommandLogEntry[]>([]);
  const logSeq = useRef(1);

  const saraEngine = useMemo(() => new SaraEngine({ transport: client }), [client]);
  const [saraState, setSaraState] = useState<SaraState>(saraEngine.state);

  const refreshSaraState = useCallback(() => {
    setSaraState({
      tv: { ...saraEngine.state.tv },
      buzzer: { ...saraEngine.state.buzzer },
      tomada: { ...saraEngine.state.tomada },
      bocal: { ...saraEngine.state.bocal },
    });
  }, [saraEngine]);

  const setGlobalStatus = useCallback((text: string, isError = false) => {
    setGlobalStatusState({ text, isError });
  }, []);

  useEffect(() => {
    client.ble.onStatusChange = (connected, name, deviceId) => {
      setBleConnected(connected);
      setBleDeviceName(name);
      setBleDeviceId(deviceId || '');
      if (connected) {
        setGlobalStatus(`Conectado à Central BLE: ${name} (nós via ESP-NOW)`);
        void queryClient.invalidateQueries({ queryKey: ['central-peers'] });
        void queryClient.invalidateQueries({ queryKey: ['central-status'] });
      }
    };
  }, [client, queryClient, setGlobalStatus]);

  useEffect(() => {
    if (mode !== 'api') {
      setWsConnected(false);
      return;
    }

    const wsUrl = client.apiUrl.replace(/^http/i, 'ws') + '/ws';
    let ws: WebSocket | null = null;
    let closed = false;

    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          const parsed = WsEventSchema.safeParse(JSON.parse(String(ev.data)));
          if (!parsed.success) return;
          if (parsed.data.type === 'command_executed') {
            void queryClient.invalidateQueries({ queryKey: ['history'] });
            const nk = parsed.data.entry.nodeKey;
            void queryClient.invalidateQueries({ queryKey: ['node', nk] });
          } else if (parsed.data.type === 'peers_updated') {
            void queryClient.invalidateQueries({ queryKey: ['central-peers'] });
          } else if (parsed.data.type === 'scene_executed') {
            void queryClient.invalidateQueries({ queryKey: ['history'] });
            void queryClient.invalidateQueries({ queryKey: ['node'] });
          }
        } catch {
          // Ignora frame inválido
        }
      };
    } catch {
      setWsConnected(false);
    }

    return () => {
      closed = true;
      ws?.close();
    };
  }, [mode, client.apiUrl, queryClient]);

  const setMode = useCallback(
    (nextMode: TransportMode) => {
      client.setMode(nextMode);
      setModeState(nextMode);
      const label =
        nextMode === 'ble'
          ? 'Central via BLE'
          : nextMode === 'wifi'
            ? `Central Wi-Fi (${client.centralUrl})`
            : `API Local (${client.apiUrl})`;
      setGlobalStatus(label);
      void queryClient.invalidateQueries();
    },
    [client, queryClient, setGlobalStatus]
  );

  const connectBle = useCallback(
    async (target?: BleDiscoveredDevice) => {
      try {
        setGlobalStatus(
          target ? `Conectando em ${target.name} via BLE...` : 'Buscando SmartLab-Central via BLE...'
        );
        await client.ble.connect(target);
        void queryClient.invalidateQueries();
      } catch (err) {
        setGlobalStatus(err instanceof Error ? err.message : 'Falha na conexão BLE', true);
      }
    },
    [client, queryClient, setGlobalStatus]
  );

  const scanBle = useCallback(async () => {
    try {
      setGlobalStatus('Escaneando dispositivos SmartLab via BLE...');
      const found = await client.ble.scanSmartLab(4500);
      setDiscoveredBle(found);
      const central = found.find((d) => d.name.toLowerCase().includes('central'));
      if (central) {
        await client.ble.connect(central);
        void queryClient.invalidateQueries();
        return;
      }
      if (found.every((d) => isLeafNodeBleName(d.name))) {
        setGlobalStatus(
          'SmartLab-Central não encontrada no scan BLE. Verifique se a Central está ligada (TV, Tomada e Bocal respondem via ESP-NOW pela Central).',
          true
        );
        return;
      }
      const hasFallback = found.some((d) => d.isFallback);
      setGlobalStatus(
        hasFallback
          ? `${found.length} dispositivo(s) BLE próximo(s). Escolha qual conectar.`
          : `${found.length} dispositivo(s) SmartLab encontrado(s). Toque para conectar.`
      );
    } catch (err) {
      setGlobalStatus(err instanceof Error ? err.message : 'Falha no scan BLE', true);
    }
  }, [client, queryClient, setGlobalStatus]);

  const pickBleNative = useCallback(async () => {
    try {
      setGlobalStatus('Abrindo seletor BLE nativo...');
      const dev = await client.ble.pickDeviceNative();
      setDiscoveredBle((prev) => [dev, ...prev.filter((d) => d.deviceId !== dev.deviceId)]);
      if (isLeafNodeBleName(dev.name)) {
        setGlobalStatus(
          'Selecione a placa SmartLab-Central no Bluetooth. TV, Tomada e Bocal já são controlados via ESP-NOW pela Central.',
          true
        );
        return;
      }
      await client.ble.connect(dev);
      void queryClient.invalidateQueries();
    } catch (err) {
      setGlobalStatus(err instanceof Error ? err.message : 'Falha no seletor BLE nativo', true);
    }
  }, [client, queryClient, setGlobalStatus]);

  const disconnectBle = useCallback(async () => {
    await client.ble.disconnect();
    setGlobalStatus('Central BLE desconectada.');
  }, [client, setGlobalStatus]);

  const testConnection = useCallback(async () => {
    try {
      setGlobalStatus('Testando conexão com a Central...');
      const status = await client.getCentralStatus();
      const peersData = await client.getPeers();
      queryClient.setQueryData(['central-status', mode, bleConnected], status);
      queryClient.setQueryData(['central-peers', mode, bleConnected], peersData);
      const onlineCount = peersData.peers.filter((p) => p.online).length;
      setGlobalStatus(
        `Conectado à Central (${status.ip || '-'}, canal ${status.channel ?? '-'}, ${onlineCount} nó(s) online)`
      );
    } catch (err) {
      setGlobalStatus(err instanceof Error ? err.message : 'Falha ao conectar à Central', true);
    }
  }, [bleConnected, client, mode, queryClient, setGlobalStatus]);

  const appendLocalLog = useCallback((source: string, nodeKey: string, command: string, ok: boolean, reply: unknown) => {
    const entry: CommandLogEntry = {
      id: logSeq.current++,
      source,
      nodeKey,
      command,
      ok,
      replyJson: JSON.stringify(reply),
      createdAt: new Date().toISOString(),
    };
    setLocalLogs((prev) => [entry, ...prev].slice(0, 40));
  }, []);

  const sendNodeCmd = useCallback(
    async (nodeKey: NodeKey, cmd: string, source: CommandSource = 'web') => {
      const res = await client.sendNodeCommand(nodeKey, cmd, source);
      appendLocalLog(source, nodeKey, cmd, res.ok !== false, res);
      if (nodeKey === 'tv') {
        if (typeof res.powerOn === 'boolean') {
          saraEngine.noteTvStatus(res as Partial<TvStatus>);
          refreshSaraState();
        } else if (cmd.startsWith('tv:')) {
          saraEngine.noteManualTvCommand(cmd.slice(3));
          refreshSaraState();
        }
      }
      if (mode === 'api') {
        void queryClient.invalidateQueries({ queryKey: ['history'] });
      }
      return res;
    },
    [appendLocalLog, client, mode, queryClient, refreshSaraState, saraEngine]
  );

  const runScene = useCallback(
    async (sceneId: string) => {
      const res = await client.runScene(sceneId);
      appendLocalLog('scene', 'central', `scene:${sceneId}`, res.ok !== false, res);
      void queryClient.invalidateQueries({ queryKey: ['node'] });
      void queryClient.invalidateQueries({ queryKey: ['history'] });
      return res;
    },
    [appendLocalLog, client, queryClient]
  );

  return (
    <SmartLabContext.Provider
      value={{
        client,
        saraVoice,
        saraEngine,
        mode,
        setMode,
        bleConnected,
        bleDeviceName,
        bleDeviceId,
        discoveredBle,
        scanBle,
        pickBleNative,
        connectBle,
        disconnectBle,
        testConnection,
        globalStatus,
        setGlobalStatus,
        sendNodeCmd,
        runScene,
        localLogs,
        saraState,
        refreshSaraState,
        wsConnected,
      }}
    >
      {children}
    </SmartLabContext.Provider>
  );
}

export function useSmartLab(): SmartLabContextValue {
  const ctx = useContext(SmartLabContext);
  if (!ctx) throw new Error('useSmartLab precisa estar dentro de SmartLabProvider');
  return ctx;
}
