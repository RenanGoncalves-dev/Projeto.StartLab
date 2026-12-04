import {
  CentralPeersResponseSchema,
  CentralStatusSchema,
  parseResilientJson,
  type CentralPeersResponse,
  type CentralStatus,
  type NodeKey,
} from '@smartlab/shared';

export interface CentralBridge {
  readonly baseUrl: string;
  getStatus(): Promise<CentralStatus>;
  getPeers(): Promise<CentralPeersResponse>;
  discover(): Promise<CentralPeersResponse>;
  sendNodeCommand(nodeKey: NodeKey, cmd: string): Promise<Record<string, unknown>>;
}

export class HttpCentralBridge implements CentralBridge {
  public readonly baseUrl: string;
  private timeoutMs: number;

  constructor(baseUrl: string, timeoutMs = 4000) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.timeoutMs = timeoutMs;
  }

  private async fetchJson(path: string, method: 'GET' | 'POST' = 'GET'): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        cache: 'no-store',
        signal: controller.signal,
      });
      const rawText = await res.text();
      const data = parseResilientJson(rawText);
      if (!res.ok && !data.message) {
        throw new Error(`Central HTTP ${res.status}`);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async getStatus(): Promise<CentralStatus> {
    const raw = await this.fetchJson('/api/central/status', 'GET');
    return CentralStatusSchema.parse(raw);
  }

  async getPeers(): Promise<CentralPeersResponse> {
    const raw = await this.fetchJson('/api/central/peers', 'GET');
    return CentralPeersResponseSchema.parse(raw);
  }

  async discover(): Promise<CentralPeersResponse> {
    const raw = await this.fetchJson('/api/central/discover', 'POST');
    return CentralPeersResponseSchema.parse(raw);
  }

  async sendNodeCommand(nodeKey: NodeKey, cmd: string): Promise<Record<string, unknown>> {
    const path = `/api/node/cmd?node=${encodeURIComponent(nodeKey)}&cmd=${encodeURIComponent(cmd)}`;
    const raw = await this.fetchJson(path, 'POST');
    if (raw && typeof raw === 'object') {
      return raw as Record<string, unknown>;
    }
    return { ok: false, message: 'Resposta invalida da Central' };
  }
}
