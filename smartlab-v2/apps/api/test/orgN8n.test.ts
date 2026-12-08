import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { CentralBridge } from '../src/centralBridge.js';
import { createDb, ensureSchemaAndSeed } from '../src/db.js';
import { createN8nBridge } from '../src/n8nBridge.js';

const fakeBridge: CentralBridge = {
  async getHealth() {
    return { ok: true, mode: 'test' };
  },
  async getPeers() {
    return [];
  },
  async sendNodeCommand(nodeKey, cmd) {
    return { ok: true, nodeKey, cmd };
  },
};

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

async function setupTestApp(opts?: { webhookOk?: boolean; inboundToken?: string }) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'smartlab-org-'));
  tempDirs.push(dir);
  const db = createDb(`file:${path.join(dir, 'test.db')}`);
  await ensureSchemaAndSeed(db);

  const receivedPayloads: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    receivedPayloads.push({
      url: String(input),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
    });
    const ok = opts?.webhookOk ?? true;
    return new Response(JSON.stringify({ ok }), { status: ok ? 200 : 500 });
  };

  const n8n = createN8nBridge({
    db,
    webhookUrl: 'http://localhost:5678/webhook/sara-eventos',
    webhookSecret: 'segredo-teste',
    fetchImpl: fakeFetch,
  });

  const app = await buildApp({
    db,
    bridge: fakeBridge,
    n8n,
    inboundToken: opts?.inboundToken ?? 'token-entrada',
  });

  return { app, db, receivedPayloads };
}

describe('Organizacao & Integracao n8n', () => {
  it('cria tarefa, promove ideia para tarefa e dispara eventos para o n8n', async () => {
    const { app, db, receivedPayloads } = await setupTestApp();
    try {
      const resTask = await app.inject({
        method: 'POST',
        url: '/api/org/tasks',
        payload: { title: 'Testar voz neural no celular', category: 'projeto', priority: 'alta' },
      });
      expect(resTask.statusCode).toBe(201);
      expect(receivedPayloads.some((p) => p.body.eventType === 'task.created')).toBe(true);

      const resNote = await app.inject({
        method: 'POST',
        url: '/api/org/notes',
        payload: { content: 'Integrar lembrete diario no Notion via n8n', category: 'ideia' },
      });
      expect(resNote.statusCode).toBe(201);
      const noteId = resNote.json().note.id as number;

      const resPromote = await app.inject({
        method: 'POST',
        url: `/api/org/notes/${noteId}/promote`,
      });
      expect(resPromote.statusCode).toBe(201);

      const summary = await app.inject({ method: 'GET', url: '/api/org/summary' });
      expect(summary.statusCode).toBe(200);
      expect(summary.json().tasks.pending).toBe(2);
      expect(summary.json().totalNotes).toBe(1);
      expect(summary.json().n8n.configured).toBe(true);
    } finally {
      await app.close();
      await db.$disconnect();
    }
  });

  it('valida token no webhook inbound e evita duplicacao por externalId', async () => {
    const { app, db } = await setupTestApp({ inboundToken: 'segredo-123' });
    try {
      const semToken = await app.inject({
        method: 'POST',
        url: '/api/integrations/n8n/inbound',
        payload: { action: 'upsert_task', title: 'Tarefa bloqueada' },
      });
      expect(semToken.statusCode).toBe(401);

      const first = await app.inject({
        method: 'POST',
        url: '/api/integrations/n8n/inbound',
        headers: { 'x-sara-webhook-token': 'segredo-123' },
        payload: {
          action: 'upsert_task',
          title: 'Revisar firmware do bocal',
          category: 'projeto',
          externalId: 'notion-page-001',
        },
      });
      expect(first.statusCode).toBe(200);

      const second = await app.inject({
        method: 'POST',
        url: '/api/integrations/n8n/inbound',
        headers: { 'x-sara-webhook-token': 'segredo-123' },
        payload: {
          action: 'upsert_task',
          title: 'Revisar firmware do bocal (atualizado)',
          status: 'concluida',
          externalId: 'notion-page-001',
        },
      });
      expect(second.statusCode).toBe(200);

      const list = await app.inject({ method: 'GET', url: '/api/org/tasks' });
      const tasks = list.json() as Array<{ title: string; status: string }>;
      expect(tasks).toHaveLength(1);
      expect(tasks[0].title).toBe('Revisar firmware do bocal (atualizado)');
      expect(tasks[0].status).toBe('concluida');
    } finally {
      await app.close();
      await db.$disconnect();
    }
  });
});
