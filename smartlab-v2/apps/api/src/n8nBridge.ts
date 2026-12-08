import type { ApiDb } from './db.js';

export interface N8nDispatchResult {
  sent: boolean;
  ok: boolean;
  statusCode: number | null;
  errorMessage: string | null;
}

export interface N8nBridge {
  isConfigured(): boolean;
  sendEvent(eventType: string, data: Record<string, unknown>): Promise<N8nDispatchResult>;
}

export function createN8nBridge(opts: {
  db: ApiDb;
  webhookUrl: string;
  webhookSecret?: string;
  fetchImpl?: typeof fetch;
}): N8nBridge {
  const webhookUrl = opts.webhookUrl.trim();
  const webhookSecret = (opts.webhookSecret ?? '').trim();
  const fetchFn = opts.fetchImpl ?? fetch;

  return {
    isConfigured() {
      return webhookUrl.length > 0;
    },

    async sendEvent(eventType: string, data: Record<string, unknown>): Promise<N8nDispatchResult> {
      const payload = {
        source: 'sara-smartlab',
        eventType,
        timestamp: new Date().toISOString(),
        data,
      };

      if (!webhookUrl) {
        return { sent: false, ok: false, statusCode: null, errorMessage: 'N8N_WEBHOOK_URL nao configurada' };
      }

      const headers: Record<string, string> = {
        'content-type': 'application/json',
      };
      if (webhookSecret) {
        headers['x-sara-secret'] = webhookSecret;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);

      let ok = false;
      let statusCode: number | null = null;
      let errorMessage: string | null = null;

      try {
        const res = await fetchFn(webhookUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        statusCode = res.status;
        ok = res.ok;
        if (!res.ok) {
          errorMessage = `HTTP ${res.status}`;
        }
      } catch (err) {
        errorMessage = err instanceof Error ? err.message : 'Falha ao enviar webhook n8n';
      } finally {
        clearTimeout(timeout);
      }

      await opts.db.syncLog.create({
        data: {
          provider: 'n8n',
          direction: 'outbound',
          eventType,
          ok,
          statusCode,
          errorMessage,
          payloadJson: JSON.stringify(payload),
        },
      });

      return { sent: true, ok, statusCode, errorMessage };
    },
  };
}
