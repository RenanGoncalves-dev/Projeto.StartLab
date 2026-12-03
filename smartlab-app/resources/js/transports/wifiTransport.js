import { NODE_DEFAULTS } from './protocol.js';

const HOST_STORAGE_KEY = 'smartlab_wifi_hosts_v1';

export function normalizeHttpUrl(raw, fallback) {
  let url = String(raw || '').trim();
  if (!url) return fallback;
  if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
  return url.replace(/\/+$/, '');
}

export class SmartLabWifiTransport {
  constructor() {
    this.hosts = this.loadHosts();
  }

  loadHosts() {
    const defaults = {
      tv: NODE_DEFAULTS.tv.defaultHost,
      tomada: NODE_DEFAULTS.tomada.defaultHost,
      bocal: NODE_DEFAULTS.bocal.defaultHost,
    };
    try {
      const raw = localStorage.getItem(HOST_STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        tv: normalizeHttpUrl(parsed.tv, defaults.tv),
        tomada: normalizeHttpUrl(parsed.tomada, defaults.tomada),
        bocal: normalizeHttpUrl(parsed.bocal, defaults.bocal),
      };
    } catch {
      return defaults;
    }
  }

  saveHosts(nextHosts) {
    this.hosts = {
      tv: normalizeHttpUrl(nextHosts.tv, NODE_DEFAULTS.tv.defaultHost),
      tomada: normalizeHttpUrl(nextHosts.tomada, NODE_DEFAULTS.tomada.defaultHost),
      bocal: normalizeHttpUrl(nextHosts.bocal, NODE_DEFAULTS.bocal.defaultHost),
    };
    localStorage.setItem(HOST_STORAGE_KEY, JSON.stringify(this.hosts));
    return this.hosts;
  }

  async request(nodeKey, path, method = 'GET', timeoutMs = 2500) {
    const base = this.hosts[nodeKey];
    if (!base) {
      throw new Error(`Host Wi-Fi não configurado para ${nodeKey}.`);
    }
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const options = { cache: 'no-store', signal: controller.signal };
      if (method !== 'GET') options.method = method;
      const res = await fetch(base + path, options);
      const data = await res.json();
      if (!res.ok && !data.message) {
        throw new Error(`HTTP ${res.status}`);
      }
      return data;
    } finally {
      clearTimeout(timerId);
    }
  }
}
