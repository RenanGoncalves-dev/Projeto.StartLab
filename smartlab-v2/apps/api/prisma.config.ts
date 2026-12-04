import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile(new URL('../../.env', import.meta.url));
} catch {
  // Sem arquivo .env; usa variaveis de ambiente ou fallback local
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: process.env.DATABASE_URL ?? 'file:./dev.db',
  },
});
