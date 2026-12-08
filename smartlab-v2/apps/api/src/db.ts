import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { DEFAULT_SCENES, NODE_ROLES } from '@smartlab/shared';
import { PrismaClient } from './generated/prisma/client.js';

export type ApiDb = PrismaClient;

export function createDb(databaseUrl: string): ApiDb {
  return new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: databaseUrl }),
  });
}

export async function ensureSchemaAndSeed(db: ApiDb): Promise<void> {
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "NodeSnapshot" (
      "nodeKey" TEXT NOT NULL PRIMARY KEY,
      "mac" TEXT,
      "name" TEXT,
      "online" INTEGER NOT NULL DEFAULT 0,
      "stateJson" TEXT,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CommandLog" (
      "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "source" TEXT NOT NULL,
      "nodeKey" TEXT NOT NULL,
      "command" TEXT NOT NULL,
      "ok" INTEGER NOT NULL,
      "replyJson" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "CommandLog_createdAt_idx" ON "CommandLog"("createdAt")
  `);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "Scene" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "name" TEXT NOT NULL,
      "description" TEXT NOT NULL,
      "stepsJson" TEXT NOT NULL,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "TaskItem" (
      "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "title" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'pessoal',
      "priority" TEXT NOT NULL DEFAULT 'media',
      "status" TEXT NOT NULL DEFAULT 'pendente',
      "dueDate" TEXT,
      "source" TEXT NOT NULL DEFAULT 'app',
      "externalId" TEXT UNIQUE,
      "notes" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "TaskItem_status_priority_idx" ON "TaskItem"("status", "priority")
  `);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "QuickNote" (
      "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "content" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'ideia',
      "source" TEXT NOT NULL DEFAULT 'app',
      "promotedTaskId" INTEGER,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "QuickNote_createdAt_idx" ON "QuickNote"("createdAt")
  `);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "SyncLog" (
      "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "provider" TEXT NOT NULL DEFAULT 'n8n',
      "direction" TEXT NOT NULL,
      "eventType" TEXT NOT NULL,
      "ok" INTEGER NOT NULL,
      "statusCode" INTEGER,
      "errorMessage" TEXT,
      "payloadJson" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "SyncLog_createdAt_idx" ON "SyncLog"("createdAt")
  `);

  for (const node of Object.values(NODE_ROLES)) {
    await db.nodeSnapshot.upsert({
      where: { nodeKey: node.key },
      create: { nodeKey: node.key, name: node.bleName, online: false },
      update: {},
    });
  }

  for (const scene of DEFAULT_SCENES) {
    await db.scene.upsert({
      where: { id: scene.id },
      create: {
        id: scene.id,
        name: scene.name,
        description: scene.description,
        stepsJson: JSON.stringify(scene.steps),
      },
      update: {},
    });
  }
}
