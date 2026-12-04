import { DEFAULT_SCENES } from '@smartlab/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSmartLab } from '../hooks/useSmartLab.js';

export function CentralMeshTab() {
  const { client, mode, bleConnected, runScene } = useSmartLab();
  const queryClient = useQueryClient();
  const [statusMsg, setStatusMsg] = useState('Pronto para consultar a Central.');
  const [statusErr, setStatusErr] = useState(false);

  const canQuery = mode !== 'ble' || bleConnected;

  const centralStatusQuery = useQuery({
    queryKey: ['central-status', mode, bleConnected],
    queryFn: () => client.getCentralStatus(),
    enabled: canQuery,
    retry: false,
  });

  const peersQuery = useQuery({
    queryKey: ['central-peers', mode, bleConnected],
    queryFn: () => client.getPeers(),
    enabled: canQuery,
    retry: false,
  });

  const handleDiscover = async () => {
    try {
      setStatusErr(false);
      setStatusMsg('Enviando broadcast ESP-NOW pela Central...');
      const data = await client.discoverPeers();
      queryClient.setQueryData(['central-peers', mode, bleConnected], data);
      setStatusMsg(`Descoberta concluída: ${data.peers.length} nó(s) listado(s).`);
    } catch (err) {
      setStatusErr(true);
      setStatusMsg(err instanceof Error ? err.message : 'Erro na descoberta ESP-NOW');
    }
  };

  const handlePing = async (mac: string) => {
    try {
      setStatusErr(false);
      const res = await client.sendMeshRaw(mac, 'status');
      setStatusMsg(`Resposta de ${mac}: ${JSON.stringify(res)}`);
    } catch (err) {
      setStatusErr(true);
      setStatusMsg(err instanceof Error ? err.message : 'Sem resposta ESP-NOW');
    }
  };

  const handleRunScene = async (sceneId: string, label: string) => {
    try {
      setStatusErr(false);
      const res = await runScene(sceneId);
      setStatusMsg(
        res.ok === false
          ? `Cena ${label} falhou: ${String(res.message || 'verifique os nós')}`
          : `Cena ${label} executada (${String(res.applied ?? '')}/${String(res.total ?? '')} etapas).`
      );
    } catch (err) {
      setStatusErr(true);
      setStatusMsg(err instanceof Error ? err.message : 'Erro ao executar cena');
    }
  };

  const central = centralStatusQuery.data;
  const peers = peersQuery.data?.peers ?? [];

  return (
    <div className="stack">
      <section className="card">
        <div className="header-top">
          <h2 className="section-title">Central ESP-NOW</h2>
          <span className={`badge ${central?.ok ? 'ok' : 'off'}`}>
            {central?.ok ? `Canal ${central.channel ?? '-'}` : 'Aguardando'}
          </span>
        </div>

        <div className={`status-line ${statusErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
          {statusMsg}
        </div>

        {central && (
          <div className="peer-card">
            <div>
              <strong>{central.name || 'SmartLab-Central'}</strong> ({central.ip || '-'})
            </div>
            <div>
              MAC: <code>{central.mac || '-'}</code>
            </div>
            <div className="status-line">
              Modo: {central.apMode ? 'Access Point local' : 'Wi-Fi STA'} | Uptime: {central.uptimeSec ?? 0}s
            </div>
          </div>
        )}

        <button type="button" className="btn btn-primary" onClick={() => void handleDiscover()}>
          Descobrir nós ESP-NOW
        </button>

        <div className="peer-list">
          {peers.length === 0 ? (
            <div className="status-line">Nenhum nó ESP-NOW descoberto ainda.</div>
          ) : (
            peers.map((peer) => (
              <div key={peer.mac} className="peer-card">
                <div className="header-top">
                  <strong>
                    {peer.name} ({peer.role})
                  </strong>
                  <span className={`badge ${peer.online ? 'ok' : 'off'}`}>
                    {peer.online ? 'Online' : 'Offline'} · v{peer.proto}
                  </span>
                </div>
                <div>
                  <code>{peer.mac}</code>
                </div>
                <div className="status-line">
                  Status: {peer.status || '-'} ({peer.ageSec}s)
                </div>
                <div className="peer-actions">
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      void navigator.clipboard?.writeText(peer.mac);
                      setStatusErr(false);
                      setStatusMsg(`MAC copiado: ${peer.mac}`);
                    }}
                  >
                    Copiar MAC
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-small"
                    onClick={() => void handlePing(peer.mac)}
                  >
                    Ping ESP-NOW
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="card">
        <h2 className="section-title">Cenas rápidas via Central</h2>
        <div className="stack-sm">
          {DEFAULT_SCENES.map((scene) => (
            <button
              key={scene.id}
              type="button"
              className="btn scene-btn"
              onClick={() => void handleRunScene(scene.id, scene.name)}
            >
              <strong>{scene.name}</strong>
              <small>{scene.description}</small>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
