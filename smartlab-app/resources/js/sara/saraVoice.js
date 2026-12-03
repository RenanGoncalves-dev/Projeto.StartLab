import { Capacitor, registerPlugin } from '@capacitor/core';

const NativeSaraVoice = registerPlugin('SaraVoice');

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

    if (this.native) {
      try {
        await NativeSaraVoice.speak({ text: clean });
      } catch {
        // Nao bloqueia fluxo caso TTS falhe
      }
      return;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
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
        utter.lang = 'pt-BR';
        utter.rate = 1.02;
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
