import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import websocket from '@fastify/websocket';
import {
  NodeCommandRequestSchema,
  NodeKeySchema,
  SceneSchema,
  SceneStepSchema,
  inferNodeKeyFromRole,
  type CommandLogEntry,
  type EspNowPeer,
  type WsEvent,
} from '@smartlab/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { CentralBridge } from './centralBridge.js';
import type { ApiDb } from './db.js';
import { createN8nBridge, type N8nBridge } from './n8nBridge.js';
import { registerOrgRoutes } from './orgRoutes.js';

interface WsClient {
  readyState: number;
  send(data: string): void;
}

export async function buildApp(opts: {
  db: ApiDb;
  bridge: CentralBridge;
  n8n?: N8nBridge;
  inboundToken?: string;
}): Promise<FastifyInstance> {
  const { db, bridge } = opts;
  const n8n = opts.n8n ?? createN8nBridge({ db, webhookUrl: '' });
  const app = Fastify({ logger: false });

  await app.register(cors, { origin: true });
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(websocket);

  const wsClients = new Set<WsClient>();

  const broadcast = (event: WsEvent) => {
    const raw = JSON.stringify(event);
    for (const client of wsClients) {
      if (client.readyState === 1) {
        client.send(raw);
      }
    }
  };

  const syncSnapshotsFromPeers = async (peers: EspNowPeer[]) => {
    for (const peer of peers) {
      const nodeKey = inferNodeKeyFromRole(peer.role);
      if (!nodeKey) continue;
      await db.nodeSnapshot.upsert({
        where: { nodeKey },
        create: {
          nodeKey,
          mac: peer.mac,
          name: peer.name,
          online: Boolean(peer.online),
        },
        update: {
          mac: peer.mac,
          name: peer.name,
          online: Boolean(peer.online),
        },
      });
    }
  };

  const toLogDto = (row: {
    id: number;
    source: string;
    nodeKey: string;
    command: string;
    ok: boolean;
    replyJson: string | null;
    createdAt: Date;
  }): CommandLogEntry => ({
    id: row.id,
    source: row.source,
    nodeKey: row.nodeKey,
    command: row.command,
    ok: row.ok,
    replyJson: row.replyJson,
    createdAt: row.createdAt.toISOString(),
  });

  app.get('/ws', { websocket: true }, (socket) => {
    wsClients.add(socket);
    socket.on('close', () => {
      wsClients.delete(socket);
    });
  });

  app.get('/api/health', async () => ({
    ok: true,
    centralUrl: bridge.baseUrl,
  }));

  app.get('/api/central/status', async (_req, reply) => {
    try {
      return await bridge.getStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Central inacessivel';
      return reply.code(502).send({ ok: false, message });
    }
  });

  app.get('/api/central/peers', async (_req, reply) => {
    try {
      const data = await bridge.getPeers();
      await syncSnapshotsFromPeers(data.peers);
      return data;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Central inacessivel';
      return reply.code(502).send({ ok: false, message });
    }
  });

  app.post('/api/central/discover', async (_req, reply) => {
    try {
      const data = await bridge.discover();
      await syncSnapshotsFromPeers(data.peers);
      broadcast({ type: 'peers_updated', peers: data.peers });
      return data;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha na descoberta ESP-NOW';
      return reply.code(502).send({ ok: false, message });
    }
  });

  app.get('/api/nodes', async () => {
    return db.nodeSnapshot.findMany({ orderBy: { nodeKey: 'asc' } });
  });

  app.post('/api/nodes/:nodeKey/cmd', async (req, reply) => {
    const keyParsed = NodeKeySchema.safeParse((req.params as { nodeKey?: string }).nodeKey);
    if (!keyParsed.success) {
      return reply.code(400).send({ ok: false, message: 'No invalido' });
    }
    const bodyParsed = NodeCommandRequestSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return reply.code(400).send({ ok: false, message: 'Payload de comando invalido' });
    }

    const nodeKey = keyParsed.data;
    const { cmd, source } = bodyParsed.data;

    let result: Record<string, unknown>;
    let ok = true;
    try {
      result = await bridge.sendNodeCommand(nodeKey, cmd);
      ok = result.ok !== false;
    } catch (err) {
      ok = false;
      result = { ok: false, message: err instanceof Error ? err.message : 'Erro ao comunicar com Central' };
    }

    const replyStr = JSON.stringify(result);
    const saved = await db.commandLog.create({
      data: {
        source,
        nodeKey,
        command: cmd,
        ok,
        replyJson: replyStr,
      },
    });

    if (ok) {
      await db.nodeSnapshot.upsert({
        where: { nodeKey },
        create: { nodeKey, online: true, stateJson: replyStr },
        update: { online: true, stateJson: replyStr },
      });
    }

    broadcast({ type: 'command_executed', entry: toLogDto(saved) });
    return reply.code(ok ? 200 : 502).send(result);
  });

  app.get('/api/history', async () => {
    const rows = await db.commandLog.findMany({
      orderBy: { id: 'desc' },
      take: 50,
    });
    return rows.map(toLogDto);
  });

  app.get('/api/scenes', async () => {
    const rows = await db.scene.findMany({ orderBy: { id: 'asc' } });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      steps: z.array(SceneStepSchema).parse(JSON.parse(r.stepsJson)),
    }));
  });

  app.post('/api/scenes', async (req, reply) => {
    const parsed = SceneSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, message: 'Cena invalida' });
    }
    const scene = parsed.data;
    await db.scene.upsert({
      where: { id: scene.id },
      create: {
        id: scene.id,
        name: scene.name,
        description: scene.description,
        stepsJson: JSON.stringify(scene.steps),
      },
      update: {
        name: scene.name,
        description: scene.description,
        stepsJson: JSON.stringify(scene.steps),
      },
    });
    return reply.code(201).send(scene);
  });

  app.post('/api/scenes/:id/run', async (req, reply) => {
    const sceneId = String((req.params as { id?: string }).id || '');
    const row = await db.scene.findUnique({ where: { id: sceneId } });
    if (!row) {
      return reply.code(404).send({ ok: false, message: 'Cena nao encontrada' });
    }

    const steps = z.array(SceneStepSchema).parse(JSON.parse(row.stepsJson));
    const results: Array<{ nodeKey: string; command: string; ok: boolean; reply: unknown }> = [];
    let applied = 0;

    for (const step of steps) {
      let stepReply: Record<string, unknown>;
      let ok = true;
      try {
        stepReply = await bridge.sendNodeCommand(step.nodeKey, step.command);
        ok = stepReply.ok !== false;
      } catch (err) {
        ok = false;
        stepReply = { ok: false, message: err instanceof Error ? err.message : 'Erro na etapa' };
      }
      if (ok) applied++;

      const saved = await db.commandLog.create({
        data: {
          source: 'scene',
          nodeKey: step.nodeKey,
          command: step.command,
          ok,
          replyJson: JSON.stringify(stepReply),
        },
      });
      broadcast({ type: 'command_executed', entry: toLogDto(saved) });
      results.push({ nodeKey: step.nodeKey, command: step.command, ok, reply: stepReply });
    }

    broadcast({
      type: 'scene_executed',
      sceneId,
      applied,
      total: steps.length,
    });
    void n8n.sendEvent('scene.executed', { sceneId, applied, total: steps.length });

    return {
      ok: applied > 0,
      scene: sceneId,
      applied,
      total: steps.length,
      results,
    };
  });

  registerOrgRoutes(app, { db, n8n, inboundToken: opts.inboundToken });

  return app;
}
