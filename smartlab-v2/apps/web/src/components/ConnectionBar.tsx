import { CENTRAL_DEFAULTS, inferNodeKeyFromRole, type NodeKey } from '@smartlab/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSmartLab, type TabKey } from '../hooks/useSmartLab.js';
import { IconBluetooth, IconMic, IconSliders, IconWifi } from './Icons.js';

export function ConnectionBar({
  onOpenSara,
  activeTab,
}: {
  onOpenSara: () => void;
  activeTab?: TabKey;
}) {
  const {
    client,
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
    wsConnected,
  } = useSmartLab();

  const [centralUrlInput, setCentralUrlInput] = useState(client.centralUrl);
  const [apiUrlInput, setApiUrlInput] = useState(client.apiUrl);
  const [connExpanded, setConnExpanded] = useState(false);

  const peersQuery = useQuery({
    queryKey: ['central-peers', mode, bleConnected],
    queryFn: () => client.getPeers(),
    enabled: mode !== 'ble' || bleConnected,
    refetchInterval: 8000,
    retry: false,
  });

  const peersByNode = new Map<NodeKey, { online: boolean; name: string }>();
  if (peersQuery.data?.peers) {
    for (const p of peersQuery.data.peers) {
      const k = inferNodeKeyFromRole(p.role);
      if (k) peersByNode.set(k, { online: Boolean(p.online), name: p.name });
    }
  }

  const saveUrls = async () => {
    const saved = client.saveUrls(centralUrlInput, apiUrlInput);
    setCentralUrlInput(saved.centralUrl);
    setApiUrlInput(saved.apiUrl);
    await testConnection();
    setConnExpanded(false);
  };

  const useApHost = async () => {
    const saved = client.saveUrls(CENTRAL_DEFAULTS.apHost, apiUrlInput);
    setCentralUrlInput(saved.centralUrl);
    await testConnection();
    setConnExpanded(false);
  };

  const isHealthy = mode === 'ble' ? bleConnected : !peersQuery.isError;
  const connLabel =
    mode === 'ble'
      ? bleConnected
        ? 'BLE · Ativo'
        : 'BLE · Off'
      : mode === 'wifi'
        ? 'Wi-Fi'
        : wsConnected
          ? 'API · Live'
          : 'API';

  return (
    <header className="topbar">
      <div className="topbar-row">
        <div className="brand-lockup">
          <div className="brand">
            <span className={`brand-dot ${isHealthy ? '' : 'idle'}`} aria-hidden="true" />
            <span>SmartLab</span>
          </div>
          <div className="telemetry-strip" aria-label="Status dos nós ESP-NOW">
            {(['tv', 'tomada', 'bocal'] as NodeKey[]).map((key) => {
              const online = Boolean(peersByNode.get(key)?.online);
              const label = key === 'tv' ? 'TV' : key === 'tomada' ? '3D' : 'Luz';
              return (
                <span key={key} className={`node-led ${online ? 'online' : ''}`}>
                  {label}
                </span>
              );
            })}
          </div>
        </div>

        <div className="topbar-actions">
          {activeTab !== 'sara' && (
            <button
              type="button"
              className="conn-pill"
              aria-label="Abrir assistente de voz SARA"
              onClick={onOpenSara}
            >
              <IconMic width={15} height={15} />
              <span>SARA</span>
            </button>
          )}
          <button
            type="button"
            className={`conn-pill ${isHealthy ? 'connected' : ''}`}
            aria-expanded={connExpanded}
            onClick={() => setConnExpanded((prev) => !prev)}
          >
            {mode === 'ble' ? (
              <IconBluetooth width={15} height={15} />
            ) : mode === 'wifi' ? (
              <IconWifi width={15} height={15} />
            ) : (
              <IconSliders width={15} height={15} />
            )}
            <span>{connLabel}</span>
          </button>
        </div>
      </div>

      {mode === 'ble' && !bleConnected && !connExpanded && (
        <div className="ble-banner">
          <span>Central Bluetooth desconectada</span>
          <button type="button" className="btn btn-primary btn-small" onClick={() => void scanBle()}>
            Conectar
          </button>
        </div>
      )}

      {connExpanded && (
        <div className="conn-drawer">
          <div className="segmented" role="group" aria-label="Modo de conexão">
            <button
              type="button"
              className={`seg-btn ${mode === 'ble' ? 'active' : ''}`}
              aria-pressed={mode === 'ble'}
              onClick={() => setMode('ble')}
            >
              Bluetooth
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'wifi' ? 'active' : ''}`}
              aria-pressed={mode === 'wifi'}
              onClick={() => setMode('wifi')}
            >
              Wi-Fi Direto
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'api' ? 'active' : ''}`}
              aria-pressed={mode === 'api'}
              onClick={() => setMode('api')}
            >
              API Local
            </button>
          </div>

          <div
            className={`status-line ${globalStatus.isError ? 'error' : 'ok'}`}
            role="status"
            aria-live="polite"
          >
            {globalStatus.text}
          </div>

          {mode === 'ble' ? (
            <div className="stack-sm">
              <div className="grid-2">
                <button type="button" className="btn btn-primary btn-small" onClick={() => void scanBle()}>
                  Buscar Central
                </button>
                <button type="button" className="btn btn-small" onClick={() => void pickBleNative()}>
                  Lista Nativa
                </button>
              </div>
              <div className="slot-row">
                <div className="slot-meta">
                  <strong>{bleDeviceName || 'SmartLab-Central'}</strong>
                  <small>{bleConnected ? 'Conectada via BLE + ESP-NOW' : 'Aguardando conexão'}</small>
                </div>
                {bleConnected && (
                  <button
                    type="button"
                    className="btn btn-danger btn-small"
                    onClick={() => void disconnectBle()}
                  >
                    Desconectar
                  </button>
                )}
              </div>
              {discoveredBle.length > 0 && (
                <div className="stack-sm">
                  {discoveredBle.map((dev) => {
                    const lower = dev.name.toLowerCase();
                    const isCentral = lower.includes('central');
                    const isLeaf =
                      !isCentral &&
                      (lower.includes('smartlab-tv') ||
                        lower.includes('smartlab-tomada') ||
                        lower.includes('smartlab-bocal'));
                    const isCurrent =
                      bleConnected &&
                      (bleDeviceId ? bleDeviceId === dev.deviceId : bleDeviceName === dev.name);

                    return (
                      <div key={dev.deviceId} className="slot-row">
                        <div className="slot-meta">
                          <strong>{dev.name}</strong>
                          <small>
                            {isLeaf
                              ? 'Roteado automaticamente pela Central'
                              : dev.rssi !== null
                                ? `Sinal ${dev.rssi} dBm`
                                : dev.deviceId}
                          </small>
                        </div>
                        {isLeaf ? (
                          <span className="badge">ESP-NOW</span>
                        ) : isCurrent ? (
                          <span className="badge ok">Ativa</span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-primary btn-small"
                            onClick={() => void connectBle(dev)}
                          >
                            Conectar
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="stack-sm">
              {mode === 'wifi' ? (
                <div className="wifi-row">
                  <label htmlFor="centralHostInput">IP / Host da Central</label>
                  <input
                    id="centralHostInput"
                    type="text"
                    value={centralUrlInput}
                    onChange={(e) => setCentralUrlInput(e.target.value)}
                    placeholder="http://192.168.137.118"
                  />
                </div>
              ) : (
                <div className="wifi-row">
                  <label htmlFor="apiHostInput">
                    Servidor API {wsConnected ? '(tempo real ativo)' : ''}
                  </label>
                  <input
                    id="apiHostInput"
                    type="text"
                    value={apiUrlInput}
                    onChange={(e) => setApiUrlInput(e.target.value)}
                    placeholder={CENTRAL_DEFAULTS.defaultApiUrl}
                  />
                </div>
              )}
              <div className="grid-2">
                <button type="button" className="btn btn-primary btn-small" onClick={() => void saveUrls()}>
                  Salvar e Testar
                </button>
                <button type="button" className="btn btn-small" onClick={() => void useApHost()}>
                  AP 192.168.4.1
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
