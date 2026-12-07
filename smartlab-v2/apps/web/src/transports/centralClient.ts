import {
  CENTRAL_DEFAULTS,
  CentralPeersResponseSchema,
  CentralStatusSchema,
  parseResilientJson,
  type CentralPeersResponse,
  type CentralStatus,
  type CommandLogEntry,
  type CommandSource,
  type NodeKey,
  type SaraTransport,
  type SceneDefinition,
  type TransportMode,
} from '@smartlab/shared';
import { BleCentralTransport, isCapacitorNative } from './bleCentralTransport.js';

const STORAGE_MODE = 'smartlab_v2_mode';
const STORAGE_CENTRAL_URL = 'smartlab_v2_central_url';
const STORAGE_API_URL = 'smartlab_v2_api_url';

function normalizeUrl(raw: string, fallback: string): string {
  let url = String(raw || '').trim();
  if (!url) return fallback;
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/+$/, '');
}

async function fetchJsonWithTimeout(
  url: string,
  opts: RequestInit = {},
  timeoutMs = 3500
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, cache: 'no-store', signal: controller.signal });
    const rawText = await res.text();
    const data = parseResilientJson(rawText);
    if (!res.ok && !data.message) {
      throw new Error(`HTTP ${res.status}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function detectDefaultApiUrl(): string {
  if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol) && window.location.hostname) {
    return `http://${window.location.hostname}:3333`;
  }
  return CENTRAL_DEFAULTS.defaultApiUrl;
}

export class CentralClient implements SaraTransport {
  public readonly ble = new BleCentralTransport();
  public mode: TransportMode;
  public centralUrl: string;
  public apiUrl: string;

  constructor() {
    const savedMode = localStorage.getItem(STORAGE_MODE);
    const defaultMode: TransportMode = isCapacitorNative() ? 'ble' : 'api';
    this.mode =
      savedMode === 'ble' || savedMode === 'wifi' || savedMode === 'api' ? savedMode : defaultMode;
    this.centralUrl = normalizeUrl(
      localStorage.getItem(STORAGE_CENTRAL_URL) || '',
      CENTRAL_DEFAULTS.defaultHost
    );
    this.apiUrl = normalizeUrl(
      localStorage.getItem(STORAGE_API_URL) || '',
      detectDefaultApiUrl()
    );
  }

  setMode(mode: TransportMode): TransportMode {
    this.mode = mode;
    localStorage.setItem(STORAGE_MODE, mode);
    return mode;
  }

  saveUrls(centralUrl: string, apiUrl: string): { centralUrl: string; apiUrl: string } {
    this.centralUrl = normalizeUrl(centralUrl, CENTRAL_DEFAULTS.defaultHost);
    this.apiUrl = normalizeUrl(apiUrl, CENTRAL_DEFAULTS.defaultApiUrl);
    localStorage.setItem(STORAGE_CENTRAL_URL, this.centralUrl);
    localStorage.setItem(STORAGE_API_URL, this.apiUrl);
    return { centralUrl: this.centralUrl, apiUrl: this.apiUrl };
  }

  async getCentralStatus(): Promise<CentralStatus> {
    if (this.mode === 'ble') {
      return CentralStatusSchema.parse(await this.ble.sendCommand('central:status'));
    }
    const base = this.mode === 'api' ? this.apiUrl : this.centralUrl;
    return CentralStatusSchema.parse(await fetchJsonWithTimeout(`${base}/api/central/status`));
  }

  async getPeers(): Promise<CentralPeersResponse> {
    if (this.mode === 'ble') {
      return CentralPeersResponseSchema.parse(await this.ble.sendCommand('central:peers'));
    }
    const base = this.mode === 'api' ? this.apiUrl : this.centralUrl;
    return CentralPeersResponseSchema.parse(await fetchJsonWithTimeout(`${base}/api/central/peers`));
  }

  async discoverPeers(): Promise<CentralPeersResponse> {
    if (this.mode === 'ble') {
      return CentralPeersResponseSchema.parse(await this.ble.sendCommand('central:discover'));
    }
    const base = this.mode === 'api' ? this.apiUrl : this.centralUrl;
    return CentralPeersResponseSchema.parse(
      await fetchJsonWithTimeout(`${base}/api/central/discover`, { method: 'POST' })
    );
  }

  async sendNodeCommand(
    nodeKey: NodeKey,
    cmd: string,
    source: CommandSource = 'web'
  ): Promise<Record<string, unknown>> {
    if (this.mode === 'ble') {
      return this.ble.sendCommand(`node:${nodeKey}:${cmd}`);
    }
    if (this.mode === 'wifi') {
      return fetchJsonWithTimeout(
        `${this.centralUrl}/api/node/cmd?node=${encodeURIComponent(nodeKey)}&cmd=${encodeURIComponent(cmd)}`,
        { method: 'POST' }
      );
    }
    return fetchJsonWithTimeout(`${this.apiUrl}/api/nodes/${nodeKey}/cmd`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd, source }),
    });
  }

  async sendMeshRaw(mac: string, cmd: string): Promise<Record<string, unknown>> {
    if (this.mode === 'ble') {
      return this.ble.sendCommand(`mesh:send:${mac}:${cmd}`);
    }
    return fetchJsonWithTimeout(
      `${this.centralUrl}/api/mesh/send?mac=${encodeURIComponent(mac)}&cmd=${encodeURIComponent(cmd)}`,
      { method: 'POST' }
    );
  }

  async runScene(sceneId: string): Promise<Record<string, unknown>> {
    if (this.mode === 'ble') {
      return this.ble.sendCommand(`scene:${sceneId}`);
    }
    if (this.mode === 'wifi') {
      return fetchJsonWithTimeout(
        `${this.centralUrl}/api/scene?id=${encodeURIComponent(sceneId)}`,
        { method: 'POST' }
      );
    }
    return fetchJsonWithTimeout(`${this.apiUrl}/api/scenes/${encodeURIComponent(sceneId)}/run`, {
      method: 'POST',
    });
  }

  async getHistory(): Promise<CommandLogEntry[]> {
    if (this.mode !== 'api') return [];
    const res = await fetchJsonWithTimeout(`${this.apiUrl}/api/history`);
    return Array.isArray(res) ? (res as CommandLogEntry[]) : [];
  }

  async getScenes(): Promise<SceneDefinition[]> {
    if (this.mode !== 'api') return [];
    const res = await fetchJsonWithTimeout(`${this.apiUrl}/api/scenes`);
    return Array.isArray(res) ? (res as SceneDefinition[]) : [];
  }
}
