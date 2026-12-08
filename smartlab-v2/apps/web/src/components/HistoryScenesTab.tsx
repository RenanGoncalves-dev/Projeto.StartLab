import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSmartLab } from '../hooks/useSmartLab.js';

interface OrgTask {
  id: number;
  title: string;
  category: string;
  priority: string;
  status: string;
  source: string;
}

interface OrgNote {
  id: number;
  content: string;
  category: string;
  promotedTaskId: number | null;
}

interface OrgSummary {
  tasks: { pending: number; inProgress: number; completed: number };
  totalNotes: number;
  n8n: { configured: boolean; inboundProtected: boolean };
}

export function HistoryScenesTab() {
  const { client, mode, localLogs } = useSmartLab();
  const queryClient = useQueryClient();
  const [section, setSection] = useState<'org' | 'logs'>('org');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskCategory, setNewTaskCategory] = useState('projeto');
  const [newNoteText, setNewNoteText] = useState('');
  const [syncMessage, setSyncMessage] = useState('');

  const apiBase = client.apiUrl.replace(/\/+$/, '');

  const historyQuery = useQuery({
    queryKey: ['history', mode],
    queryFn: () => client.getHistory(),
    enabled: mode === 'api',
    retry: false,
  });

  const summaryQuery = useQuery<OrgSummary>({
    queryKey: ['org-summary', apiBase],
    queryFn: async () => {
      const res = await fetch(`${apiBase}/api/org/summary`);
      if (!res.ok) throw new Error('Falha ao carregar resumo');
      return (await res.json()) as OrgSummary;
    },
    enabled: mode === 'api',
    retry: false,
  });

  const tasksQuery = useQuery<OrgTask[]>({
    queryKey: ['org-tasks', apiBase],
    queryFn: async () => {
      const res = await fetch(`${apiBase}/api/org/tasks`);
      if (!res.ok) throw new Error('Falha ao carregar tarefas');
      return (await res.json()) as OrgTask[];
    },
    enabled: mode === 'api',
    retry: false,
  });

  const notesQuery = useQuery<OrgNote[]>({
    queryKey: ['org-notes', apiBase],
    queryFn: async () => {
      const res = await fetch(`${apiBase}/api/org/notes`);
      if (!res.ok) throw new Error('Falha ao carregar ideias');
      return (await res.json()) as OrgNote[];
    },
    enabled: mode === 'api',
    retry: false,
  });

  const refreshOrg = () => {
    void queryClient.invalidateQueries({ queryKey: ['org-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['org-tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['org-notes'] });
  };

  const createTask = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${apiBase}/api/org/tasks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: newTaskTitle.trim(), category: newTaskCategory, priority: 'media' }),
      });
      if (!res.ok) throw new Error('Erro ao salvar tarefa');
    },
    onSuccess: () => {
      setNewTaskTitle('');
      refreshOrg();
    },
  });

  const toggleTask = useMutation({
    mutationFn: async (task: OrgTask) => {
      const nextStatus = task.status === 'concluida' ? 'pendente' : 'concluida';
      const res = await fetch(`${apiBase}/api/org/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error('Erro ao atualizar tarefa');
    },
    onSuccess: refreshOrg,
  });

  const createNote = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${apiBase}/api/org/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: newNoteText.trim(), category: 'ideia' }),
      });
      if (!res.ok) throw new Error('Erro ao salvar ideia');
    },
    onSuccess: () => {
      setNewNoteText('');
      refreshOrg();
    },
  });

  const promoteNote = useMutation({
    mutationFn: async (noteId: number) => {
      const res = await fetch(`${apiBase}/api/org/notes/${noteId}/promote`, { method: 'POST' });
      if (!res.ok) throw new Error('Erro ao converter ideia');
    },
    onSuccess: refreshOrg,
  });

  const manualSync = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${apiBase}/api/integrations/n8n/sync`, { method: 'POST' });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || 'Falha ao sincronizar com n8n');
      }
      return data;
    },
    onSuccess: () => {
      setSyncMessage('Sincronização enviada para o n8n com sucesso.');
      refreshOrg();
    },
    onError: (err) => {
      setSyncMessage(err instanceof Error ? err.message : 'Erro na sincronização n8n');
    },
  });

  const entries = mode === 'api' ? historyQuery.data ?? [] : localLogs;

  return (
    <section className="card">
      <div className="header-top">
        <div>
          <div className="eyebrow">Central S.A.R.A</div>
          <h2 className="section-title">{section === 'org' ? 'Organização & n8n' : 'Atividade Recente'}</h2>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`badge ${section === 'org' ? 'ok' : ''}`}
            onClick={() => setSection('org')}
          >
            Organização
          </button>
          <button
            type="button"
            className={`badge ${section === 'logs' ? 'ok' : ''}`}
            onClick={() => setSection('logs')}
          >
            Logs ({entries.length})
          </button>
        </div>
      </div>

      {section === 'org' ? (
        mode !== 'api' ? (
          <div className="hint-box">
            Mude o modo de conexão para <strong>API</strong> no topo para usar Tarefas, Ideias e sincronização com o{' '}
            <strong>n8n</strong>.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="slot-row">
              <div className="slot-meta">
                <strong>
                  Pendentes: {summaryQuery.data?.tasks.pending ?? 0} · Concluídas:{' '}
                  {summaryQuery.data?.tasks.completed ?? 0} · Ideias: {summaryQuery.data?.totalNotes ?? 0}
                </strong>
                <small>
                  n8n: {summaryQuery.data?.n8n.configured ? 'Webhook configurado' : 'Configure N8N_WEBHOOK_URL no .env'}
                </small>
              </div>
              <button
                type="button"
                className="btn-secondary"
                disabled={manualSync.isPending}
                onClick={() => manualSync.mutate()}
              >
                {manualSync.isPending ? 'Enviando...' : 'Sincronizar n8n'}
              </button>
            </div>

            {syncMessage && <div className="hint-box">{syncMessage}</div>}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newTaskTitle.trim()) createTask.mutate();
              }}
              style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
            >
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Nova tarefa (envia automático pro n8n)..."
                style={{ flex: 1, minWidth: 180 }}
              />
              <select value={newTaskCategory} onChange={(e) => setNewTaskCategory(e.target.value)}>
                <option value="projeto">Projeto</option>
                <option value="estudos">Estudos</option>
                <option value="casa">Casa</option>
                <option value="pessoal">Pessoal</option>
              </select>
              <button type="submit" className="btn-primary" disabled={createTask.isPending}>
                + Tarefa
              </button>
            </form>

            <div className="sara-log-list">
              {(tasksQuery.data ?? []).length === 0 ? (
                <div className="hint-box">Nenhuma tarefa cadastrada ainda.</div>
              ) : (
                (tasksQuery.data ?? []).map((task) => (
                  <div key={task.id} className="slot-row">
                    <div className="slot-meta">
                      <strong style={{ textDecoration: task.status === 'concluida' ? 'line-through' : 'none' }}>
                        {task.title}
                      </strong>
                      <small>
                        {task.category} · {task.priority} · origem: {task.source}
                      </small>
                    </div>
                    <button
                      type="button"
                      className={`badge ${task.status === 'concluida' ? 'ok' : ''}`}
                      onClick={() => toggleTask.mutate(task)}
                    >
                      {task.status === 'concluida' ? 'Concluída' : 'Concluir'}
                    </button>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newNoteText.trim()) createNote.mutate();
              }}
              style={{ display: 'flex', gap: 8 }}
            >
              <input
                type="text"
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value)}
                placeholder="Capturar ideia rápida..."
                style={{ flex: 1 }}
              />
              <button type="submit" className="btn-secondary" disabled={createNote.isPending}>
                + Ideia
              </button>
            </form>

            <div className="sara-log-list">
              {(notesQuery.data ?? []).map((note) => (
                <div key={note.id} className="slot-row">
                  <div className="slot-meta">
                    <strong>{note.content}</strong>
                    <small>{note.promotedTaskId ? `Convertida na tarefa #${note.promotedTaskId}` : note.category}</small>
                  </div>
                  {!note.promotedTaskId && (
                    <button type="button" className="badge" onClick={() => promoteNote.mutate(note.id)}>
                      Virar tarefa
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )
      ) : (
        <>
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
        </>
      )}
    </section>
  );
}
