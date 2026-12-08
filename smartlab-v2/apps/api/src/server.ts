import { buildApp } from './app.js';
import { HttpCentralBridge } from './centralBridge.js';
import { createDb, ensureSchemaAndSeed } from './db.js';
import { loadEnv } from './env.js';
import { createN8nBridge } from './n8nBridge.js';

async function main() {
  const env = loadEnv();
  const db = createDb(env.databaseUrl);
  await ensureSchemaAndSeed(db);

  const bridge = new HttpCentralBridge(env.centralUrl);
  const n8n = createN8nBridge({
    db,
    webhookUrl: env.n8nWebhookUrl,
    webhookSecret: env.n8nWebhookSecret,
  });

  const app = await buildApp({
    db,
    bridge,
    n8n,
    inboundToken: env.saraInboundToken,
  });

  await app.listen({ port: env.port, host: env.host });
  console.log(
    `SmartLab API v2 ouvindo em http://${env.host}:${env.port} (Central: ${env.centralUrl} | n8n: ${n8n.isConfigured() ? 'ativo' : 'nao configurado'})`
  );
}

main().catch((err) => {
  console.error('Falha ao iniciar SmartLab API v2:', err);
  process.exit(1);
});
