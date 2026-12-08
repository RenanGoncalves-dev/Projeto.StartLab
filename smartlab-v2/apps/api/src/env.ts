import { CENTRAL_DEFAULTS } from '@smartlab/shared';

export interface ApiEnv {
  port: number;
  host: string;
  databaseUrl: string;
  centralUrl: string;
  n8nWebhookUrl: string;
  n8nWebhookSecret: string;
  saraInboundToken: string;
}

export function loadEnv(): ApiEnv {
  return {
    port: Number(process.env.PORT ?? 3333),
    host: process.env.HOST ?? '0.0.0.0',
    databaseUrl: process.env.DATABASE_URL ?? 'file:./dev.db',
    centralUrl: (process.env.CENTRAL_URL ?? CENTRAL_DEFAULTS.defaultHost).replace(/\/+$/, ''),
    n8nWebhookUrl: (process.env.N8N_WEBHOOK_URL ?? '').trim(),
    n8nWebhookSecret: (process.env.N8N_WEBHOOK_SECRET ?? '').trim(),
    saraInboundToken: (process.env.SARA_INBOUND_TOKEN ?? '').trim(),
  };
}
