import { DEFAULT_SCENES } from '@smartlab/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSmartLab, type TabKey } from '../hooks/useSmartLab.js';
import { IconBulb, IconPrinter, IconSparkles, IconTv } from './Icons.js';

export function CentralMeshTab({ onNavigate }: { onNavigate?: (tab: TabKey) => void }) {
  const { client, mode, bleConnected, runScene, saraState } = useSmartLab();
  const queryClient = useQueryClient();
  const [statusMsg, setStatusMsg] = useState('');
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
      setStatusMsg('Buscando dispositivos na rede ESP-NOW...');
      const data = await client.discoverPeers();
      queryClient.setQueryData(['central-peers', mode, bleConnected], data);
      setStatusMsg(`${data.peers.length} dispositivo(s) encontrado(s).`);
    } catch (err) {
      setStatusErr(true);
      setStatusMsg(err instanceof Error ? err.message : 'Erro na descoberta ESP-NOW');
    }
  };

  const handlePing = async (mac: string) => {
    try {
      setStatusErr(false);
      await client.sendMeshRaw(mac, 'status');
      setStatusMsg(`Dispositivo ${mac} respondeu online.`);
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
          ? `Cena "${label}" falhou.`
          : `Cena "${label}" ativada (${String(res.applied ?? '')}/${String(res.total ?? '')}).`
      );
    } catch (err) {
      setStatusErr(true);
      setStatusMsg(err instanceof Error ? err.message : 'Erro ao ativar cena');
    }
  };

  const central = centralStatusQuery.data;
  const peers = peersQuery.data?.peers ?? [];

  const tvLabel = !saraState.tv.powerKnown
    ? 'Toque p/ abrir'
    : saraState.tv.powerOn
      ? 'Ligada'
      : 'Desligada';

  return (
    <div className="stack">
      <section className="card">
        <div className="header-top">
          <div>
            <div className="eyebrow">Ambiente SmartLab</div>
            <h2 className="section-title">Acesso Rápido</h2>
          </div>
          <span className={`badge ${central?.ok ? 'ok' : ''}`}>
            {central?.ok ? `${peers.filter((p) => p.online).length} online` : 'Local'}
          </span>
        </div>

        <div className="device-quick-grid">
          <button
            type="button"
            className={`device-tile ${saraState.tv.powerKnown && saraState.tv.powerOn ? 'active' : ''}`}
            onClick={() => onNavigate?.('tv')}
          >
            <span className="tile-icon">
              <IconTv width={20} height={20} />
            </span>
            <span className="tile-meta">
              <strong>TV &amp; Som</strong>
              <small>{tvLabel}</small>
            </span>
          </button>

          <button
            type="button"
            className={`device-tile ${saraState.tomada.on ? 'active' : ''}`}
            onClick={() => onNavigate?.('tomada')}
          >
            <span className="tile-icon">
              <IconPrinter width={20} height={20} />
            </span>
            <span className="tile-meta">
              <strong>3D Print</strong>
              <small>{saraState.tomada.on ? saraState.tomada.stateLabel : 'Desligada'}</small>
            </span>
          </button>

          <button
            type="button"
            className={`device-tile ${saraState.bocal.on ? 'active-amber' : ''}`}
            onClick={() => onNavigate?.('bocal')}
          >
            <span className="tile-icon">
              <IconBulb width={20} height={20} />
            </span>
            <span className="tile-meta">
              <strong>Lâmpada</strong>
              <small>{saraState.bocal.on ? 'Acesa' : 'Apagada'}</small>
            </span>
          </button>
        </div>
      </section>

      <section className="card">
        <div className="header-top">
          <div>
            <div className="eyebrow">Automações</div>
            <h2 className="section-title">Cenas do Laboratório</h2>
          </div>
          <IconSparkles width={18} height={18} />
        </div>

        {statusMsg && (
          <div className={`status-line ${statusErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
            {statusMsg}
          </div>
        )}

        <div className="scene-grid">
          {DEFAULT_SCENES.map((scene) => (
            <button
              key={scene.id}
              type="button"
              className="scene-card"
              onClick={() => void handleRunScene(scene.id, scene.name)}
            >
              <div className="scene-card-text">
                <strong>{scene.name}</strong>
                <small>{scene.description}</small>
              </div>
              <span className="badge">Ativar</span>
            </button>
          ))}
        </div>
      </section>

      <details className="clean-drawer">
        <summary>
          <span>Malha ESP-NOW ({peers.length} nós)</span>
        </summary>
        <div className="clean-drawer-body">
          {central && (
            <div className="slot-row">
              <div className="slot-meta">
                <strong>{central.name || 'SmartLab-Central'}</strong>
                <small>
                  IP {central.ip || '-'} · Canal {central.channel ?? '-'} · {central.mac || '-'}
                </small>
              </div>
              <span className="badge ok">{central.apMode ? 'AP' : 'Wi-Fi'}</span>
            </div>
          )}

          <button type="button" className="btn btn-primary btn-small" onClick={() => void handleDiscover()}>
            Atualizar descoberta ESP-NOW
          </button>

          <div className="peer-list">
            {peers.length === 0 ? (
              <div className="status-line">Nenhum nó listado pela Central ainda.</div>
            ) : (
              peers.map((peer) => (
                <div key={peer.mac} className="peer-card">
                  <div className="header-top">
                    <strong>{peer.name}</strong>
                    <span className={`badge ${peer.online ? 'ok' : 'off'}`}>
                      {peer.online ? 'Online' : 'Offline'}
                    </span>
                  </div>
                  <div className="header-top">
                    <code>{peer.mac}</code>
                    <small style={{ color: 'var(--muted)' }}>{peer.status || peer.role}</small>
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
                      className="btn btn-small"
                      onClick={() => void handlePing(peer.mac)}
                    >
                      Testar Ping
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
