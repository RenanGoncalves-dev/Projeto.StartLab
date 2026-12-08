import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ApiDb } from './db.js';
import type { N8nBridge } from './n8nBridge.js';

const TaskCategorySchema = z.enum(['pessoal', 'casa', 'estudos', 'projeto', 'trabalho']);
const TaskPrioritySchema = z.enum(['alta', 'media', 'baixa']);
const TaskStatusSchema = z.enum(['pendente', 'em_andamento', 'concluida']);

const CreateTaskSchema = z.object({
  title: z.string().trim().min(2).max(160),
  category: TaskCategorySchema.default('pessoal'),
  priority: TaskPrioritySchema.default('media'),
  dueDate: z.string().trim().max(40).optional().nullable(),
  source: z.string().trim().max(32).default('app'),
  externalId: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

const UpdateTaskSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  category: TaskCategorySchema.optional(),
  priority: TaskPrioritySchema.optional(),
  status: TaskStatusSchema.optional(),
  dueDate: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

const CreateNoteSchema = z.object({
  content: z.string().trim().min(2).max(600),
  category: z.enum(['ideia', 'nota', 'referencia', 'decisao']).default('ideia'),
  source: z.string().trim().max(32).default('app'),
});

const InboundN8nSchema = z.object({
  action: z.enum(['upsert_task', 'create_note']),
  title: z.string().trim().min(2).max(160).optional(),
  content: z.string().trim().min(2).max(600).optional(),
  category: z.string().trim().max(32).optional(),
  priority: TaskPrioritySchema.optional(),
  status: TaskStatusSchema.optional(),
  dueDate: z.string().trim().max(40).optional().nullable(),
  externalId: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export function registerOrgRoutes(
  app: FastifyInstance,
  opts: { db: ApiDb; n8n: N8nBridge; inboundToken?: string }
): void {
  const { db, n8n } = opts;
  const inboundToken = (opts.inboundToken ?? '').trim();

  app.get('/api/org/summary', async () => {
    const [pendingTasks, inProgressTasks, completedTasks, totalNotes, recentSyncs] = await Promise.all([
      db.taskItem.count({ where: { status: 'pendente' } }),
      db.taskItem.count({ where: { status: 'em_andamento' } }),
      db.taskItem.count({ where: { status: 'concluida' } }),
      db.quickNote.count(),
      db.syncLog.findMany({ orderBy: { id: 'desc' }, take: 10 }),
    ]);

    return {
      tasks: {
        pending: pendingTasks,
        inProgress: inProgressTasks,
        completed: completedTasks,
      },
      totalNotes,
      n8n: {
        configured: n8n.isConfigured(),
        inboundProtected: inboundToken.length > 0,
      },
      recentSyncs: recentSyncs.map((s) => ({
        id: s.id,
        provider: s.provider,
        direction: s.direction,
        eventType: s.eventType,
        ok: s.ok,
        statusCode: s.statusCode,
        errorMessage: s.errorMessage,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  });

  app.get('/api/org/tasks', async (req) => {
    const status = (req.query as { status?: string }).status;
    const where = status && TaskStatusSchema.safeParse(status).success ? { status } : undefined;
    const rows = await db.taskItem.findMany({
      where,
      orderBy: [{ status: 'asc' }, { id: 'desc' }],
      take: 100,
    });
    return rows;
  });

  app.post('/api/org/tasks', async (req, reply) => {
    const parsed = CreateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, message: 'Dados de tarefa invalidos', issues: parsed.error.issues });
    }
    const data = parsed.data;
    const created = await db.taskItem.create({
      data: {
        title: data.title,
        category: data.category,
        priority: data.priority,
        dueDate: data.dueDate ?? null,
        source: data.source,
        externalId: data.externalId ?? null,
        notes: data.notes ?? null,
      },
    });

    const sync = await n8n.sendEvent('task.created', { task: created });
    return reply.code(201).send({ ok: true, task: created, sync });
  });

  app.patch('/api/org/tasks/:id', async (req, reply) => {
    const id = Number((req.params as { id?: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.code(400).send({ ok: false, message: 'ID de tarefa invalido' });
    }
    const parsed = UpdateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, message: 'Atualizacao de tarefa invalida' });
    }
    const existing = await db.taskItem.findUnique({ where: { id } });
    if (!existing) {
      return reply.code(404).send({ ok: false, message: 'Tarefa nao encontrada' });
    }

    const updated = await db.taskItem.update({
      where: { id },
      data: parsed.data,
    });

    const eventType = updated.status === 'concluida' ? 'task.completed' : 'task.updated';
    const sync = await n8n.sendEvent(eventType, { task: updated });
    return { ok: true, task: updated, sync };
  });

  app.delete('/api/org/tasks/:id', async (req, reply) => {
    const id = Number((req.params as { id?: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.code(400).send({ ok: false, message: 'ID de tarefa invalido' });
    }
    const existing = await db.taskItem.findUnique({ where: { id } });
    if (!existing) {
      return reply.code(404).send({ ok: false, message: 'Tarefa nao encontrada' });
    }
    await db.taskItem.delete({ where: { id } });
    return { ok: true, id };
  });

  app.get('/api/org/notes', async () => {
    return db.quickNote.findMany({ orderBy: { id: 'desc' }, take: 50 });
  });

  app.post('/api/org/notes', async (req, reply) => {
    const parsed = CreateNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, message: 'Nota/ideia invalida' });
    }
    const created = await db.quickNote.create({ data: parsed.data });
    const sync = await n8n.sendEvent('note.created', { note: created });
    return reply.code(201).send({ ok: true, note: created, sync });
  });

  app.post('/api/org/notes/:id/promote', async (req, reply) => {
    const id = Number((req.params as { id?: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.code(400).send({ ok: false, message: 'ID de nota invalido' });
    }
    const note = await db.quickNote.findUnique({ where: { id } });
    if (!note) {
      return reply.code(404).send({ ok: false, message: 'Nota nao encontrada' });
    }

    const task = await db.taskItem.create({
      data: {
        title: note.content.slice(0, 150),
        category: 'projeto',
        priority: 'media',
        source: 'idea_promoted',
        notes: `Convertida da ideia #${note.id}`,
      },
    });
    await db.quickNote.update({
      where: { id: note.id },
      data: { promotedTaskId: task.id },
    });

    const sync = await n8n.sendEvent('task.created', { task, fromNoteId: note.id });
    return reply.code(201).send({ ok: true, task, sync });
  });

  app.post('/api/integrations/n8n/sync', async (_req, reply) => {
    if (!n8n.isConfigured()) {
      return reply.code(400).send({
        ok: false,
        message: 'N8N_WEBHOOK_URL nao esta configurada no .env da API.',
      });
    }
    const [openTasks, recentNotes] = await Promise.all([
      db.taskItem.findMany({ where: { status: { not: 'concluida' } }, orderBy: { id: 'desc' }, take: 50 }),
      db.quickNote.findMany({ orderBy: { id: 'desc' }, take: 20 }),
    ]);

    const sync = await n8n.sendEvent('manual.sync', {
      openTasks,
      recentNotes,
    });
    return reply.code(sync.ok ? 200 : 502).send({ ok: sync.ok, sync, counts: { tasks: openTasks.length, notes: recentNotes.length } });
  });

  app.post('/api/integrations/n8n/inbound', async (req, reply) => {
    if (inboundToken) {
      const received = String(req.headers['x-sara-webhook-token'] ?? '').trim();
      if (received !== inboundToken) {
        return reply.code(401).send({ ok: false, message: 'Token de webhook invalido' });
      }
    }

    const parsed = InboundN8nSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, message: 'Payload inbound n8n invalido', issues: parsed.error.issues });
    }

    const data = parsed.data;
    if (data.action === 'upsert_task') {
      if (!data.title) {
        return reply.code(400).send({ ok: false, message: 'Campo title obrigatorio para upsert_task' });
      }
      const category = TaskCategorySchema.safeParse(data.category).success
        ? (data.category as z.infer<typeof TaskCategorySchema>)
        : 'pessoal';

      const task = data.externalId
        ? await db.taskItem.upsert({
            where: { externalId: data.externalId },
            create: {
              title: data.title,
              category,
              priority: data.priority ?? 'media',
              status: data.status ?? 'pendente',
              dueDate: data.dueDate ?? null,
              source: 'n8n',
              externalId: data.externalId,
              notes: data.notes ?? null,
            },
            update: {
              title: data.title,
              category,
              priority: data.priority ?? 'media',
              status: data.status ?? 'pendente',
              dueDate: data.dueDate ?? null,
              notes: data.notes ?? null,
            },
          })
        : await db.taskItem.create({
            data: {
              title: data.title,
              category,
              priority: data.priority ?? 'media',
              status: data.status ?? 'pendente',
              dueDate: data.dueDate ?? null,
              source: 'n8n',
              notes: data.notes ?? null,
            },
          });

      await db.syncLog.create({
        data: {
          provider: 'n8n',
          direction: 'inbound',
          eventType: 'upsert_task',
          ok: true,
          statusCode: 200,
          payloadJson: JSON.stringify(data),
        },
      });
      return reply.code(200).send({ ok: true, task });
    }

    if (!data.content) {
      return reply.code(400).send({ ok: false, message: 'Campo content obrigatorio para create_note' });
    }
    const note = await db.quickNote.create({
      data: {
        content: data.content,
        category: 'nota',
        source: 'n8n',
      },
    });
    await db.syncLog.create({
      data: {
        provider: 'n8n',
        direction: 'inbound',
        eventType: 'create_note',
        ok: true,
        statusCode: 200,
        payloadJson: JSON.stringify(data),
      },
    });
    return reply.code(201).send({ ok: true, note });
  });
}
