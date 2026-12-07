import { CENTRAL_DEFAULTS, inferNodeKeyFromRole, type NodeKey } from '@smartlab/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSmartLab } from '../hooks/useSmartLab.js';

export function ConnectionBar({ onOpenSara }: { onOpenSara: () => void }) {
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
  };

  const useApHost = async () => {
    const saved = client.saveUrls(CENTRAL_DEFAULTS.apHost, apiUrlInput);
    setCentralUrlInput(saved.centralUrl);
    await testConnection();
  };

  const queryErrorText =
    peersQuery.isError && peersQuery.error instanceof Error ? peersQuery.error.message : '';

  return (
    <header className="header">
      <div className="header-top">
        <div className="brand">
          <span className="brand-dot" aria-hidden="true" />
          <span>SmartLab Central</span>
        </div>
        <div className="header-actions">
          <button type="button" className="btn btn-primary btn-small" onClick={onOpenSara}>
            SARA
          </button>
          <div className="mode-switch" role="group" aria-label="Modo de conexão">
            <button
              type="button"
              className={`mode-btn ${mode === 'ble' ? 'active' : ''}`}
              aria-pressed={mode === 'ble'}
              onClick={() => setMode('ble')}
            >
              BLE
            </button>
            <button
              type="button"
              className={`mode-btn ${mode === 'wifi' ? 'active' : ''}`}
              aria-pressed={mode === 'wifi'}
              onClick={() => setMode('wifi')}
            >
              Wi-Fi
            </button>
            <button
              type="button"
              className={`mode-btn ${mode === 'api' ? 'active' : ''}`}
              aria-pressed={mode === 'api'}
              onClick={() => setMode('api')}
            >
              API
            </button>
          </div>
        </div>
      </div>

      <div
        className={`status-line ${globalStatus.isError || queryErrorText ? 'error' : 'ok'}`}
        role="status"
        aria-live="polite"
      >
        {queryErrorText ? `${globalStatus.text} | Erro: ${queryErrorText}` : globalStatus.text}
      </div>

      {mode === 'ble' ? (
        <div className="conn-panel">
          <div className="grid-2">
            <button type="button" className="btn btn-primary btn-small" onClick={() => void scanBle()}>
              Escanear Central BLE
            </button>
            <button type="button" className="btn btn-small" onClick={() => void pickBleNative()}>
              Seletor BLE nativo
            </button>
          </div>
          <div className="slot-row">
            <div className="slot-meta">
              <strong>SmartLab-Central</strong>
              <small>{bleConnected ? `Conectada: ${bleDeviceName}` : 'Desconectada'}</small>
            </div>
            {bleConnected && (
              <button type="button" className="btn btn-danger btn-small" onClick={() => void disconnectBle()}>
                Desconectar
              </button>
            )}
          </div>
          <div className="status-line">
            Conecte o Bluetooth apenas na SmartLab-Central. TV, Tomada 3D e Bocal funcionam ao mesmo tempo via ESP-NOW pela Central.
          </div>
          {discoveredBle.length > 0 && (
            <div className="wifi-hosts">
              {discoveredBle.map((dev) => {
                const lower = dev.name.toLowerCase();
                const isCentral = lower.includes('central');
                const leafKey: NodeKey | null = isCentral
                  ? null
                  : lower.includes('smartlab-tv')
                    ? 'tv'
                    : lower.includes('smartlab-tomada')
                      ? 'tomada'
                      : lower.includes('smartlab-bocal')
                        ? 'bocal'
                        : null;
                const isCurrent =
                  bleConnected && (bleDeviceId ? bleDeviceId === dev.deviceId : bleDeviceName === dev.name);
                const rssiText = dev.rssi !== null ? ` (${dev.rssi} dBm)` : '';

                return (
                  <div key={dev.deviceId} className="slot-row">
                    <div className="slot-meta">
                      <strong>{dev.name}</strong>
                      <small>
                        {leafKey !== null
                          ? `Controlado pela SmartLab-Central via ESP-NOW (${dev.deviceId}${rssiText})`
                          : `${dev.deviceId}${rssiText}${dev.isFallback ? ' (BLE próximo)' : ''}`}
                      </small>
                    </div>
                    {leafKey !== null ? (
                      <span className={`badge ${peersByNode.get(leafKey)?.online ? 'ok' : ''}`}>Via ESP-NOW</span>
                    ) : isCurrent ? (
                      <span className="badge ok">Conectada</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        onClick={() => void connectBle(dev)}
                      >
                        {isCentral ? 'Conectar Central' : 'Conectar'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="conn-panel">
          {mode === 'wifi' ? (
            <div className="wifi-row">
              <label htmlFor="centralHostInput">URL da Central ESP-NOW</label>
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
                URL da API Fastify {wsConnected ? '(WebSocket ativo)' : '(conectando WS...)'}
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
              Salvar e conectar
            </button>
            <button type="button" className="btn btn-small" onClick={() => void useApHost()}>
              Usar AP 192.168.4.1
            </button>
          </div>
          <div className="status-line">
            No Android, use o IP da Central (ex: http://192.168.137.118) ou toque em Usar AP 192.168.4.1.
          </div>
        </div>
      )}

      <div className="peer-pills" aria-label="Status dos nós ESP-NOW">
        {(['tv', 'tomada', 'bocal'] as NodeKey[]).map((key) => {
          const info = peersByNode.get(key);
          const label = key === 'tv' ? 'TV/Buzzer' : key === 'tomada' ? 'Tomada 3D' : 'Bocal';
          return (
            <span key={key} className={`badge ${info?.online ? 'ok' : 'off'}`}>
              {label}: {info?.online ? 'online' : 'offline'}
            </span>
          );
        })}
      </div>
    </header>
  );
}
