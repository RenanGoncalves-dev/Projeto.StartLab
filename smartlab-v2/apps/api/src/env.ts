import { CENTRAL_DEFAULTS } from '@smartlab/shared';

export interface ApiEnv {
  port: number;
  host: string;
  databaseUrl: string;
  centralUrl: string;
}

export function loadEnv(): ApiEnv {
  return {
    port: Number(process.env.PORT ?? 3333),
    host: process.env.HOST ?? '0.0.0.0',
    databaseUrl: process.env.DATABASE_URL ?? 'file:./dev.db',
    centralUrl: (process.env.CENTRAL_URL ?? CENTRAL_DEFAULTS.defaultHost).replace(/\/+$/, ''),
  };
}
