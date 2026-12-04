import { buildApp } from './app.js';
import { HttpCentralBridge } from './centralBridge.js';
import { createDb, ensureSchemaAndSeed } from './db.js';
import { loadEnv } from './env.js';

async function main() {
  const env = loadEnv();
  const db = createDb(env.databaseUrl);
  await ensureSchemaAndSeed(db);

  const bridge = new HttpCentralBridge(env.centralUrl);
  const app = await buildApp({ db, bridge });

  await app.listen({ port: env.port, host: env.host });
  console.log(`SmartLab API v2 ouvindo em http://${env.host}:${env.port} (Central: ${env.centralUrl})`);
}

main().catch((err) => {
  console.error('Falha ao iniciar SmartLab API v2:', err);
  process.exit(1);
});
