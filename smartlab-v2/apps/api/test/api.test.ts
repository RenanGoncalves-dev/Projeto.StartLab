import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { CentralBridge } from '../src/centralBridge.js';
import { createDb, ensureSchemaAndSeed, type ApiDb } from '../src/db.js';

describe('SmartLab API v2 (Fastify + Prisma SQLite)', () => {
  let tmpDir: string;
  let db: ApiDb;
  let app: Awaited<ReturnType<typeof buildApp>>;
  const sent: Array<{ nodeKey: string; cmd: string }> = [];

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartlab-v2-api-'));
    const dbUrl = `file:${path.join(tmpDir, 'test.db').replace(/\\/g, '/')}`;
    db = createDb(dbUrl);
    await ensureSchemaAndSeed(db);

    const mockBridge: CentralBridge = {
      baseUrl: 'http://smartlab-central.mock',
      async getStatus() {
        return { ok: true, role: 'central', name: 'SmartLab-Central', mac: 'AA:BB:CC:DD:EE:FF', channel: 1 };
      },
      async getPeers() {
        return {
          ok: true,
          peers: [
            { mac: '11:22:33:44:55:66', role: 'bocal', name: 'SmartLab-Bocal', status: 'on=0', ageSec: 1, proto: 2, online: true, lastAckMs: 0 },
          ],
        };
      },
      async discover() {
        return this.getPeers();
      },
      async sendNodeCommand(nodeKey, cmd) {
        sent.push({ nodeKey, cmd });
        if (nodeKey === 'bocal') {
          return { ok: true, on: cmd === 'on', timerActive: false, remainingSec: 0 };
        }
        return { ok: true, nodeKey, cmd };
      },
    };

    app = await buildApp({ db, bridge: mockBridge });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('responde /api/health e lista cenas padrão', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ ok: true, centralUrl: 'http://smartlab-central.mock' });

    const scenes = await app.inject({ method: 'GET', url: '/api/scenes' });
    expect(scenes.statusCode).toBe(200);
    const list = scenes.json() as Array<{ id: string }>;
    expect(list.map((s) => s.id)).toEqual(['bancada', 'cinema', 'desligar_tudo']);
  });

  it('encaminha comando para o nó pela Central e grava no histórico SQLite', async () => {
    const cmdRes = await app.inject({
      method: 'POST',
      url: '/api/nodes/bocal/cmd',
      payload: { cmd: 'on', source: 'web' },
    });
    expect(cmdRes.statusCode).toBe(200);
    expect(cmdRes.json().on).toBe(true);

    const hist = await app.inject({ method: 'GET', url: '/api/history' });
    expect(hist.statusCode).toBe(200);
    const rows = hist.json() as Array<{ nodeKey: string; command: string; ok: boolean }>;
    expect(rows[0].nodeKey).toBe('bocal');
    expect(rows[0].command).toBe('on');
    expect(rows[0].ok).toBe(true);
  });

  it('executa cena cinema e registra todas as etapas', async () => {
    sent.length = 0;
    const res = await app.inject({ method: 'POST', url: '/api/scenes/cinema/run' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; applied: number; total: number };
    expect(body.ok).toBe(true);
    expect(body.applied).toBe(2);
    expect(body.total).toBe(2);
    expect(sent).toEqual([
      { nodeKey: 'bocal', cmd: 'off' },
      { nodeKey: 'tv', cmd: 'tv:youtube' },
    ]);
  });
});
