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
        <h2 className="section-title">Histórico de comandos</h2>
        <span className="badge">{mode === 'api' ? 'SQLite + WebSocket' : 'Sessão local'}</span>
      </div>

      {mode === 'api' && historyQuery.isError && (
        <div className="status-line error">Não foi possível consultar a API Fastify em {client.apiUrl}.</div>
      )}

      <div className="sara-log-list">
        {entries.length === 0 ? (
          <div className="status-line">Nenhum comando enviado ainda.</div>
        ) : (
          entries.map((entry) => (
            <div key={entry.id} className="sara-log-item">
              <div className="header-top">
                <strong>
                  {entry.nodeKey} · {entry.command}
                </strong>
                <span className={`badge ${entry.ok ? 'ok' : 'off'}`}>{entry.ok ? 'OK' : 'Falha'}</span>
              </div>
              <small>
                origem: {entry.source} | {new Date(entry.createdAt).toLocaleTimeString('pt-BR')}
              </small>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
