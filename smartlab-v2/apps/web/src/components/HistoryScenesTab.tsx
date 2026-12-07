import { useQuery } from '@tanstack/react-query';
import { useSmartLab } from '../hooks/useSmartLab.js';

export function HistoryScenesTab() {
  const { client, mode, localLogs } = useSmartLab();

  const historyQuery = useQuery({
    queryKey: ['history', mode],
    queryFn: () => client.getHistory(),
    enabled: mode === 'api',
    retry: false,
  });

  const entries = mode === 'api' ? historyQuery.data ?? [] : localLogs;

  return (
    <section className="card">
      <div className="header-top">
        <div>
          <div className="eyebrow">Auditoria</div>
          <h2 className="section-title">Atividade Recente</h2>
        </div>
        <span className="badge">{mode === 'api' ? 'Servidor' : 'Local'}</span>
      </div>

      {mode === 'api' && historyQuery.isError && (
        <div className="status-line error">API indisponível em {client.apiUrl}</div>
      )}

      <div className="sara-log-list">
        {entries.length === 0 ? (
          <div className="hint-box">Os comandos enviados nesta sessão aparecerão aqui.</div>
        ) : (
          entries.map((entry) => (
            <div key={entry.id} className="slot-row">
              <div className="slot-meta">
                <strong>
                  {entry.nodeKey.toUpperCase()} · {entry.command}
                </strong>
                <small>
                  {entry.source} · {new Date(entry.createdAt).toLocaleTimeString('pt-BR')}
                </small>
              </div>
              <span className={`badge ${entry.ok ? 'ok' : 'off'}`}>{entry.ok ? 'OK' : 'Erro'}</span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
