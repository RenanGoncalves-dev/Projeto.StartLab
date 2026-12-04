import { Capacitor, registerPlugin } from '@capacitor/core';

const NativeSaraVoice = registerPlugin('SaraVoice');
const VOICE_STORAGE_KEY = 'smartlab_sara_voice_v1';

export const SARA_VOICE_PROFILES = [
  { id: 'sara_warm', label: 'SARA Suave (padrão)', pitch: 1.12, rate: 1.06 },
  { id: 'sara_clear', label: 'SARA Clara e rápida', pitch: 1.18, rate: 1.12 },
  { id: 'sara_calm', label: 'SARA Grave e calma', pitch: 0.90, rate: 0.96 },
  { id: 'system', label: 'Sem ajuste de tom', pitch: 1.00, rate: 1.00 },
];

const PROFILE_MAP = Object.fromEntries(SARA_VOICE_PROFILES.map((p) => [p.id, p]));

function loadVoiceConfig() {
  const fallback = { voiceName: 'auto', profileId: 'sara_warm' };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(VOICE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const profileId = PROFILE_MAP[parsed.profileId] ? parsed.profileId : 'sara_warm';
    const voiceName = typeof parsed.voiceName === 'string' && parsed.voiceName.trim()
      ? parsed.voiceName.trim()
      : 'auto';
    return { voiceName, profileId };
  } catch {
    return fallback;
  }
}

function saveVoiceConfig(cfg) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(VOICE_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignora erro de quota
  }
}

function formatAndroidVoiceLabel(v) {
  const raw = String(v?.name || '');
  const lower = raw.toLowerCase();
  const suffix = raw.includes('#') ? raw.split('#').pop() : raw;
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

function scoreWebVoice(v) {
  const lang = String(v?.lang || '').toLowerCase();
  if (!lang.startsWith('pt')) return -1000;
  const name = String(v?.name || '').toLowerCase();
  let score = lang.includes('br') ? 60 : 10;
  if (name.includes('natural') || name.includes('online')) score += 30;
  if (/francisca|thalita|maria|luciana|vitoria|vitória|antonio|antônio/.test(name)) score += 25;
  if (name.includes('microsoft')) score += 15;
  if (name.includes('google')) score -= 35;
  if (v.default) score -= 15;
  return score;
}

function getWebVoicesAsync() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve([]);
  }
  const existing = window.speechSynthesis.getVoices();
  if (existing && existing.length > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (typeof window.speechSynthesis.removeEventListener === 'function') {
        window.speechSynthesis.removeEventListener('voiceschanged', finish);
      }
      resolve(window.speechSynthesis.getVoices() || []);
    };
    const timer = setTimeout(finish, 400);
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', finish);
    }
  });
}

function isCapacitorNative() {
  if (Capacitor && typeof Capacitor.isNativePlatform === 'function') {
    return Capacitor.isNativePlatform();
  }
  return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
}

export class SaraVoiceController {
  constructor() {
    this.native = isCapacitorNative();
    this.listening = false;
    this.activeCancel = null;
    this.webRecognition = null;
    this.voiceConfig = loadVoiceConfig();
  }

  getVoiceConfig() {
    const profile = PROFILE_MAP[this.voiceConfig.profileId] || SARA_VOICE_PROFILES[0];
    return {
      voiceName: this.voiceConfig.voiceName,
      profileId: profile.id,
      pitch: profile.pitch,
      rate: profile.rate,
    };
  }

  async setVoiceConfig({ voiceName, profileId } = {}) {
    if (typeof voiceName === 'string' && voiceName.trim()) {
      this.voiceConfig.voiceName = voiceName.trim();
    }
    if (typeof profileId === 'string' && PROFILE_MAP[profileId]) {
      this.voiceConfig.profileId = profileId;
    }
    saveVoiceConfig(this.voiceConfig);

    const cfg = this.getVoiceConfig();
    if (this.native) {
      await NativeSaraVoice.setVoiceConfig({
        voiceName: cfg.voiceName,
        pitch: cfg.pitch,
        rate: cfg.rate,
      }).catch(() => {});
    }
    return cfg;
  }

  async listVoices() {
    if (this.native) {
      try {
        const res = await NativeSaraVoice.listVoices();
        const voices = Array.isArray(res?.voices) ? res.voices : [];
        return {
          activeVoice: res?.activeVoice || '',
          voices: voices.map((v) => ({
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

  async checkInternet() {
    if (this.native) {
      try {
        const res = await NativeSaraVoice.checkInternet();
        return Boolean(res?.online);
      } catch {
        return false;
      }
    }
    return Boolean(typeof navigator !== 'undefined' && navigator.onLine);
  }

  async requestMicPermission() {
    if (this.native) {
      const res = await NativeSaraVoice.requestMicPermission();
      return Boolean(res?.granted);
    }
    return true;
  }

  async listenOnce(onPartial) {
    const online = await this.checkInternet();
    if (!online) {
      const err = new Error('Sem internet. A SARA precisa de internet para reconhecimento de voz.');
      err.code = 'offline';
      throw err;
    }

    await this.stopListening().catch(() => {});

    if (this.native) {
      return this.listenNative(onPartial);
    }
    return this.listenWeb(onPartial);
  }

  async listenNative(onPartial) {
    const handles = [];
    let settled = false;

    const cleanup = async () => {
      this.listening = false;
      this.activeCancel = null;
      while (handles.length > 0) {
        const h = handles.pop();
        try {
          await h.remove();
        } catch {
          // Ignora falha ao remover listener
        }
      }
    };

    return new Promise((resolve, reject) => {
      const finishResolve = async (text) => {
        if (settled) return;
        settled = true;
        await cleanup();
        resolve(text);
      };

      const finishReject = async (message, code = 'unknown') => {
        if (settled) return;
        settled = true;
        await cleanup();
        const err = new Error(message);
        err.code = code;
        reject(err);
      };

      this.activeCancel = () => {
        NativeSaraVoice.stopListening().catch(() => {});
        finishReject('Escuta cancelada.', 'cancelled');
      };

      (async () => {
        try {
          handles.push(
            await NativeSaraVoice.addListener('saraPartial', (data) => {
              if (onPartial && data?.text) {
                onPartial(data.text);
              }
            })
          );
          handles.push(
            await NativeSaraVoice.addListener('saraResult', (data) => {
              finishResolve(String(data?.text || '').trim());
            })
          );
          handles.push(
            await NativeSaraVoice.addListener('saraError', (data) => {
              const code = data?.code || 'unknown';
              const msgMap = {
                network: 'Falha de rede durante o reconhecimento de voz.',
                no_match: 'Não consegui entender a fala.',
                speech_timeout: 'Tempo de escuta sem fala.',
                audio: 'Erro ao capturar áudio do microfone.',
                permission: 'Permissão de microfone negada.',
                busy: 'Reconhecimento de voz ocupado.',
                client: 'Escuta interrompida.',
              };
              finishReject(msgMap[code] || 'Erro no reconhecimento de voz.', code);
            })
          );

          this.listening = true;
          await NativeSaraVoice.startListening();
        } catch (err) {
          await finishReject(err?.message || 'Não foi possível iniciar o microfone.', 'start_failed');
        }
      })();
    });
  }

  listenWeb(onPartial) {
    const SpeechRec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRec) {
      const err = new Error('Reconhecimento de voz não disponível neste navegador. Use o APK Android.');
      err.code = 'unsupported';
      return Promise.reject(err);
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const rec = new SpeechRec();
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
          // Ignora falha ao abortar reconhecimento web
        }
        if (!settled) {
          settled = true;
          this.listening = false;
          this.webRecognition = null;
          this.activeCancel = null;
          const err = new Error('Escuta cancelada.');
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
        const err = new Error(code === 'no-speech' ? 'Tempo de escuta sem fala.' : `Erro de voz: ${code}`);
        err.code = code === 'no-speech' ? 'speech_timeout' : code;
        reject(err);
      };

      rec.onend = () => {
        if (!settled) {
          settled = true;
          this.listening = false;
          this.webRecognition = null;
          this.activeCancel = null;
          const err = new Error('Não consegui entender a fala.');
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

  async stopListening() {
    if (this.activeCancel) {
      this.activeCancel();
      return;
    }
    this.listening = false;
    if (this.native) {
      await NativeSaraVoice.stopListening().catch(() => {});
    } else if (this.webRecognition) {
      try {
        this.webRecognition.abort();
      } catch {
        // Ignora erro ao parar reconhecimento web
      }
      this.webRecognition = null;
    }
  }

  async speak(text) {
    const clean = String(text || '').trim();
    if (!clean) return;

    // Pausa o microfone antes de falar para evitar que a SARA escute a si mesma
    await this.stopListening().catch(() => {});

    const cfg = this.getVoiceConfig();

    if (this.native) {
      try {
        await NativeSaraVoice.speak({
          text: clean,
          voiceName: cfg.voiceName,
          pitch: cfg.pitch,
          rate: cfg.rate,
        });
      } catch {
        // Nao bloqueia fluxo caso TTS falhe
      }
      return;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    const voices = await getWebVoicesAsync();
    const ptVoices = voices
      .filter((v) => String(v.lang || '').toLowerCase().startsWith('pt'))
      .sort((a, b) => scoreWebVoice(b) - scoreWebVoice(a));

    let chosenVoice = null;
    if (cfg.voiceName && cfg.voiceName !== 'auto') {
      chosenVoice = ptVoices.find((v) => v.name === cfg.voiceName) || null;
    }
    if (!chosenVoice && ptVoices.length > 0) {
      chosenVoice = ptVoices[0];
    }

    await new Promise((resolve) => {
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

  async stopSpeaking() {
    if (this.native) {
      await NativeSaraVoice.stopSpeaking().catch(() => {});
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }
}
