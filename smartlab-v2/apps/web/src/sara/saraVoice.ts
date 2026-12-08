import { Capacitor, registerPlugin } from '@capacitor/core';
import { isCapacitorNative } from '../transports/bleCentralTransport.js';

interface NativeSaraVoicePlugin {
  checkInternet(): Promise<{ online: boolean }>;
  requestMicPermission(): Promise<{ granted: boolean }>;
  startListening(): Promise<void>;
  stopListening(): Promise<void>;
  speak(opts: { text: string; voiceName?: string; pitch?: number; rate?: number }): Promise<void>;
  stopSpeaking(): Promise<void>;
  listVoices(): Promise<{
    activeVoice: string;
    voices: Array<{ name: string; locale: string; quality: number; network: boolean; isDefault: boolean }>;
  }>;
  setVoiceConfig(opts: { voiceName?: string; pitch?: number; rate?: number }): Promise<{ ok: boolean }>;
  addListener(eventName: string, cb: (data: { text?: string; code?: string }) => void): Promise<{ remove: () => Promise<void> }>;
}

const NativeSaraVoice = registerPlugin<NativeSaraVoicePlugin>('SaraVoice');
const VOICE_STORAGE_KEY = 'smartlab_sara_v2_voice';

export const SARA_VOICE_PROFILES = [
  { id: 'sara_warm', label: 'SARA Suave (padrão)', pitch: 1.12, rate: 1.06 },
  { id: 'sara_clear', label: 'SARA Clara e rápida', pitch: 1.18, rate: 1.12 },
  { id: 'sara_calm', label: 'SARA Grave e calma', pitch: 0.9, rate: 0.96 },
  { id: 'system', label: 'Sem ajuste de tom', pitch: 1.0, rate: 1.0 },
] as const;

export interface VoiceOption {
  name: string;
  label: string;
  locale: string;
  isDefault: boolean;
}

const PROFILE_MAP = Object.fromEntries(SARA_VOICE_PROFILES.map((p) => [p.id, p]));

function loadVoiceConfig() {
  const fallback = { voiceName: 'auto', profileId: 'sara_warm' };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(VOICE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { voiceName?: string; profileId?: string };
    return {
      voiceName: parsed.voiceName?.trim() || 'auto',
      profileId: parsed.profileId && PROFILE_MAP[parsed.profileId] ? parsed.profileId : 'sara_warm',
    };
  } catch {
    return fallback;
  }
}

function saveVoiceConfig(cfg: { voiceName: string; profileId: string }) {
  try {
    localStorage.setItem(VOICE_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignora erro de quota
  }
}

function formatAndroidVoiceLabel(v: { name: string; locale: string; quality: number; network: boolean }): string {
  const raw = String(v.name || '');
  const lower = raw.toLowerCase();
  if (lower.includes('thalita')) return 'Thalita Neural (Dinâmica)';
  if (lower.includes('francisca')) return 'Francisca Neural (Suave)';
  if (lower.includes('antonio')) return 'Antônio Neural (Grave)';
  const suffix = raw.includes('#') ? raw.split('#').pop() || raw : raw;
  const qualityTxt = v.quality >= 400 ? 'alta' : 'padrão';
  const netTxt = v.network ? 'online' : 'local';

  if (lower.includes('pte')) return `BR Alternativa E (${netTxt}, ${qualityTxt})`;
  if (lower.includes('ptf')) return `BR Alternativa F (${netTxt}, ${qualityTxt})`;
  if (lower.includes('ptg')) return `BR Alternativa G (${netTxt}, ${qualityTxt})`;
  if (lower.includes('ptd')) return `BR Alternativa D (${netTxt}, ${qualityTxt})`;
  if (lower.includes('afs')) return `BR Padrão Google (${netTxt})`;
  if (lower.includes('smt') || lower.includes('samsung')) return `BR Samsung (${suffix})`;
  return `${suffix} (${v.locale || 'pt-BR'})`;
}

function scoreWebVoice(v: SpeechSynthesisVoice): number {
  const lang = String(v.lang || '').toLowerCase();
  if (!lang.startsWith('pt')) return -1000;
  const name = String(v.name || '').toLowerCase();
  let score = lang.includes('br') ? 60 : 10;
  if (name.includes('natural') || name.includes('online')) score += 30;
  if (/francisca|thalita|maria|luciana|vitoria|vitória|antonio|antônio/.test(name)) score += 25;
  if (name.includes('microsoft')) score += 15;
  if (name.includes('google')) score -= 35;
  if (v.default) score -= 15;
  return score;
}

function getWebVoicesAsync(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve([]);
  }
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window.speechSynthesis.removeEventListener('voiceschanged', finish);
      resolve(window.speechSynthesis.getVoices());
    };
    const timer = setTimeout(finish, 400);
    window.speechSynthesis.addEventListener('voiceschanged', finish);
  });
}

export class SaraVoiceController {
  public readonly native = isCapacitorNative();
  public listening = false;
  private activeCancel: (() => void) | null = null;
  private webRecognition: { abort: () => void } | null = null;
  private voiceConfig = loadVoiceConfig();

  getVoiceConfig() {
    const profile = PROFILE_MAP[this.voiceConfig.profileId] || SARA_VOICE_PROFILES[0];
    return {
      voiceName: this.voiceConfig.voiceName,
      profileId: profile.id,
      pitch: profile.pitch,
      rate: profile.rate,
    };
  }

  async setVoiceConfig(next: { voiceName?: string; profileId?: string }) {
    if (next.voiceName?.trim()) this.voiceConfig.voiceName = next.voiceName.trim();
    if (next.profileId && PROFILE_MAP[next.profileId]) this.voiceConfig.profileId = next.profileId;
    saveVoiceConfig(this.voiceConfig);

    const cfg = this.getVoiceConfig();
    if (this.native && Capacitor.isPluginAvailable('SaraVoice')) {
      await NativeSaraVoice.setVoiceConfig({
        voiceName: cfg.voiceName,
        pitch: cfg.pitch,
        rate: cfg.rate,
      }).catch(() => undefined);
    }
    return cfg;
  }

  async listVoices(): Promise<{ activeVoice: string; voices: VoiceOption[] }> {
    if (this.native) {
      try {
        const res = await NativeSaraVoice.listVoices();
        return {
          activeVoice: res.activeVoice || '',
          voices: (res.voices || []).map((v) => ({
            name: v.name,
            label: formatAndroidVoiceLabel(v),
            locale: v.locale,
            isDefault: Boolean(v.isDefault),
          })),
        };
      } catch {
        return { activeVoice: '', voices: [] };
      }
    }

    const all = await getWebVoicesAsync();
    const ptVoices = all
      .filter((v) => String(v.lang || '').toLowerCase().startsWith('pt'))
      .sort((a, b) => scoreWebVoice(b) - scoreWebVoice(a));

    return {
      activeVoice: ptVoices[0]?.name || '',
      voices: ptVoices.map((v) => ({
        name: v.name,
        label: `${v.name} (${v.lang})`,
        locale: v.lang,
        isDefault: Boolean(v.default),
      })),
    };
  }

  async checkInternet(): Promise<boolean> {
    if (this.native) {
      try {
        const res = await NativeSaraVoice.checkInternet();
        return Boolean(res?.online);
      } catch {
        return false;
      }
    }
    return typeof navigator !== 'undefined' && navigator.onLine;
  }

  async requestMicPermission(): Promise<boolean> {
    if (this.native) {
      const res = await NativeSaraVoice.requestMicPermission();
      return Boolean(res?.granted);
    }
    return true;
  }

  async listenOnce(onPartial?: (text: string) => void): Promise<string> {
    const online = await this.checkInternet();
    if (!online) {
      const err = new Error('Sem internet. A SARA precisa de internet para reconhecimento de voz.') as Error & { code?: string };
      err.code = 'offline';
      throw err;
    }

    await this.stopListening().catch(() => undefined);
    return this.native ? this.listenNative(onPartial) : this.listenWeb(onPartial);
  }

  private listenNative(onPartial?: (text: string) => void): Promise<string> {
    const handles: Array<{ remove: () => Promise<void> }> = [];
    let settled = false;

    const cleanup = async () => {
      this.listening = false;
      this.activeCancel = null;
      while (handles.length > 0) {
        const h = handles.pop()!;
        await h.remove().catch(() => undefined);
      }
    };

    return new Promise((resolve, reject) => {
      const finishResolve = async (text: string) => {
        if (settled) return;
        settled = true;
        await cleanup();
        resolve(text);
      };

      const finishReject = async (message: string, code = 'unknown') => {
        if (settled) return;
        settled = true;
        await cleanup();
        const err = new Error(message) as Error & { code?: string };
        err.code = code;
        reject(err);
      };

      this.activeCancel = () => {
        NativeSaraVoice.stopListening().catch(() => undefined);
        void finishReject('Escuta cancelada.', 'cancelled');
      };

      (async () => {
        try {
          handles.push(
            await NativeSaraVoice.addListener('saraPartial', (data) => {
              if (onPartial && data?.text) onPartial(data.text);
            })
          );
          handles.push(
            await NativeSaraVoice.addListener('saraResult', (data) => {
              void finishResolve(String(data?.text || '').trim());
            })
          );
          handles.push(
            await NativeSaraVoice.addListener('saraError', (data) => {
              const code = data?.code || 'unknown';
              const msgMap: Record<string, string> = {
                network: 'Falha de rede durante o reconhecimento de voz.',
                no_match: 'Não consegui entender a fala.',
                speech_timeout: 'Tempo de escuta sem fala.',
                audio: 'Erro ao capturar áudio do microfone.',
                permission: 'Permissão de microfone negada.',
                busy: 'Reconhecimento de voz ocupado.',
                client: 'Escuta interrompida.',
              };
              void finishReject(msgMap[code] || 'Erro no reconhecimento de voz.', code);
            })
          );

          this.listening = true;
          await NativeSaraVoice.startListening();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Não foi possível iniciar o microfone.';
          void finishReject(msg, 'start_failed');
        }
      })();
    });
  }

  private listenWeb(onPartial?: (text: string) => void): Promise<string> {
    const win = window as unknown as {
      SpeechRecognition?: new () => Record<string, unknown>;
      webkitSpeechRecognition?: new () => Record<string, unknown>;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      const err = new Error('Reconhecimento de voz indisponível neste navegador.') as Error & { code?: string };
      err.code = 'unsupported';
      return Promise.reject(err);
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const rec = new SpeechRec() as {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        continuous: boolean;
        start: () => void;
        abort: () => void;
        onresult: ((ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
      };
      rec.lang = 'pt-BR';
      rec.interimResults = true;
      rec.maxAlternatives = 3;
      rec.continuous = false;
      this.webRecognition = rec;
      this.listening = true;

      this.activeCancel = () => {
        try {
          rec.abort();
        } catch {
          // Ignora falha ao abortar
        }
        if (!settled) {
          settled = true;
          this.listening = false;
          this.webRecognition = null;
          this.activeCancel = null;
          const err = new Error('Escuta cancelada.') as Error & { code?: string };
          err.code = 'cancelled';
          reject(err);
        }
      };

      rec.onresult = (ev) => {
        const res = ev.results?.[ev.results.length - 1];
        if (!res) return;
        const transcript = String(res[0]?.transcript || '').trim();
        if (onPartial && transcript) onPartial(transcript);
        if (res.isFinal && !settled) {
          settled = true;
          this.listening = false;
          this.webRecognition = null;
          this.activeCancel = null;
          resolve(transcript);
        }
      };

      rec.onerror = (ev) => {
        if (settled) return;
        settled = true;
        this.listening = false;
        this.webRecognition = null;
        this.activeCancel = null;
        const code = ev?.error || 'unknown';
        const err = new Error(code === 'no-speech' ? 'Tempo de escuta sem fala.' : `Erro de voz: ${code}`) as Error & { code?: string };
        err.code = code === 'no-speech' ? 'speech_timeout' : code;
        reject(err);
      };

      rec.onend = () => {
        if (!settled) {
          settled = true;
          this.listening = false;
          this.webRecognition = null;
          this.activeCancel = null;
          const err = new Error('Não consegui entender a fala.') as Error & { code?: string };
          err.code = 'no_match';
          reject(err);
        }
      };

      try {
        rec.start();
      } catch (err) {
        settled = true;
        this.listening = false;
        this.webRecognition = null;
        this.activeCancel = null;
        reject(err);
      }
    });
  }

  async stopListening(): Promise<void> {
    if (this.activeCancel) {
      this.activeCancel();
      return;
    }
    this.listening = false;
    if (this.native) {
      await NativeSaraVoice.stopListening().catch(() => undefined);
    } else if (this.webRecognition) {
      try {
        this.webRecognition.abort();
      } catch {
        // Ignora erro
      }
      this.webRecognition = null;
    }
  }

  async speak(text: string): Promise<void> {
    const clean = String(text || '').trim();
    if (!clean) return;

    await this.stopListening().catch(() => undefined);
    const cfg = this.getVoiceConfig();

    if (this.native) {
      await NativeSaraVoice.speak({
        text: clean,
        voiceName: cfg.voiceName,
        pitch: cfg.pitch,
        rate: cfg.rate,
      }).catch(() => undefined);
      return;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const voices = await getWebVoicesAsync();
    const ptVoices = voices
      .filter((v) => String(v.lang || '').toLowerCase().startsWith('pt'))
      .sort((a, b) => scoreWebVoice(b) - scoreWebVoice(a));

    let chosenVoice: SpeechSynthesisVoice | null = null;
    if (cfg.voiceName && cfg.voiceName !== 'auto') {
      chosenVoice = ptVoices.find((v) => v.name === cfg.voiceName) || null;
    }
    if (!chosenVoice && ptVoices.length > 0) chosenVoice = ptVoices[0];

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, Math.max(4000, clean.length * 140));
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = chosenVoice?.lang || 'pt-BR';
        if (chosenVoice) utter.voice = chosenVoice;
        utter.pitch = cfg.pitch;
        utter.rate = cfg.rate;
        utter.onend = finish;
        utter.onerror = finish;
        window.speechSynthesis.speak(utter);
      } catch {
        finish();
      }
    });
  }

  async stopSpeaking(): Promise<void> {
    if (this.native) {
      await NativeSaraVoice.stopSpeaking().catch(() => undefined);
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }
}
