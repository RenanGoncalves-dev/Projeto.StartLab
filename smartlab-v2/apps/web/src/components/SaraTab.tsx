import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SaraBrainDiagnostic } from '@smartlab/shared';
import { useSmartLab } from '../hooks/useSmartLab.js';
import { SARA_VOICE_PROFILES, type VoiceOption } from '../sara/saraVoice.js';
import { IconMic } from './Icons.js';

interface SaraLogItem {
  time: string;
  heard: string;
  reply: string;
}

export function SaraTab() {
  const {
    saraVoice,
    saraEngine,
    saraState,
    refreshSaraState,
    setGlobalStatus,
    sendNodeCmd,
  } = useSmartLab();

  const [online, setOnline] = useState(true);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [continuous, setContinuous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [heardLine, setHeardLine] = useState('Toque no orbe para falar');
  const [replyLine, setReplyLine] = useState('Olá! Pronta para controlar o laboratório.');
  const [textInput, setTextInput] = useState('');
  const [logs, setLogs] = useState<SaraLogItem[]>([]);
  const [lastDiagnostic, setLastDiagnostic] = useState<SaraBrainDiagnostic | null>(null);

  const brainIntents = useMemo(() => saraEngine.listBrainIntents(), [saraEngine]);
  const [teachPhrase, setTeachPhrase] = useState('');
  const [teachIntentId, setTeachIntentId] = useState(() => brainIntents[0]?.id || 'tv_ligar');
  const [learnedCount, setLearnedCount] = useState(() => saraEngine.getLearnedPhrases().length);
  const [teachFeedback, setTeachFeedback] = useState('');

  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [selectedVoice, setSelectedVoice] = useState(saraVoice.getVoiceConfig().voiceName);
  const [selectedProfile, setSelectedProfile] = useState<string>(saraVoice.getVoiceConfig().profileId);

  const continuousRef = useRef(false);
  const ttsRef = useRef(true);
  ttsRef.current = ttsEnabled;

  useEffect(() => {
    void saraVoice.checkInternet().then(setOnline);
    void saraVoice.listVoices().then((res) => setVoices(res.voices));
  }, [saraVoice]);

  const speakIfEnabled = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      setReplyLine(clean);
      if (ttsRef.current) {
        await saraVoice.speak(clean);
      }
    },
    [saraVoice]
  );

  const runTranscript = useCallback(
    async (text: string, requireWakeWord: boolean) => {
      setHeardLine(`"${text}"`);
      const res = await saraEngine.executeTranscript(text, {
        requireWakeWord,
        onProgress: (msg) => setReplyLine(msg),
        onUiSync: () => refreshSaraState(),
      });
      if (!res.handled) return false;

      setLastDiagnostic(res.brainDiagnostic || null);
      const time = new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setLogs((prev) => [{ time, heard: text, reply: res.spokenReply }, ...prev].slice(0, 6));
      setGlobalStatus(`SARA: ${res.spokenReply}`);
      await speakIfEnabled(res.spokenReply);
      return true;
    },
    [refreshSaraState, saraEngine, setGlobalStatus, speakIfEnabled]
  );

  const talkOnce = async () => {
    if (busy) {
      await saraVoice.stopListening();
      return;
    }
    const isNetOk = await saraVoice.checkInternet();
    setOnline(isNetOk);
    if (!isNetOk) {
      const msg = 'Sem internet para reconhecimento de voz.';
      setGlobalStatus(msg, true);
      await speakIfEnabled(msg);
      return;
    }
    if (continuousRef.current) {
      continuousRef.current = false;
      setContinuous(false);
      await saraVoice.stopListening().catch(() => undefined);
    }

    setBusy(true);
    setHeardLine('Ouvindo...');
    setReplyLine('Pode falar o comando...');
    try {
      const transcript = await saraVoice.listenOnce((partial) => setHeardLine(`"${partial}"`));
      if (!transcript) {
        await speakIfEnabled('Não captei nenhuma fala. Tente novamente.');
        return;
      }
      await runTranscript(transcript, false);
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e.code !== 'cancelled') {
        const msg = e.message || 'Não consegui entender o comando.';
        setGlobalStatus(msg, true);
        await speakIfEnabled(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleContinuous = async () => {
    if (continuousRef.current) {
      continuousRef.current = false;
      setContinuous(false);
      await saraVoice.stopListening().catch(() => undefined);
      return;
    }

    const isNetOk = await saraVoice.checkInternet();
    setOnline(isNetOk);
    if (!isNetOk) {
      await speakIfEnabled('Sem internet. A escuta contínua exige conexão.');
      return;
    }
    const granted = await saraVoice.requestMicPermission();
    if (!granted) {
      await speakIfEnabled('Permissão de microfone negada.');
      return;
    }

    continuousRef.current = true;
    setContinuous(true);
    await speakIfEnabled('Escuta contínua ativada. Diga SARA seguido do comando.');

    while (continuousRef.current) {
      const stillOnline = await saraVoice.checkInternet();
      setOnline(stillOnline);
      if (!stillOnline) {
        continuousRef.current = false;
        setContinuous(false);
        await speakIfEnabled('A internet caiu. Pausando escuta da SARA.');
        break;
      }
      try {
        setHeardLine('Aguardando "SARA..."');
        const transcript = await saraVoice.listenOnce((partial) => setHeardLine(`"${partial}"`));
        if (!continuousRef.current) break;
        if (transcript) {
          const matched = await runTranscript(transcript, true);
          if (!matched) {
            setReplyLine(`Diga "SARA" antes do comando (ouvi "${transcript}").`);
          }
        }
        await new Promise((r) => setTimeout(r, 350));
      } catch (err) {
        const e = err as Error & { code?: string };
        if (!continuousRef.current || e.code === 'cancelled') break;
        if (e.code === 'no_match' || e.code === 'speech_timeout') {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        if (e.code === 'offline' || e.code === 'network') {
          continuousRef.current = false;
          setContinuous(false);
          await speakIfEnabled('Sem internet. Escuta contínua pausada.');
          break;
        }
        if (e.code === 'permission' || e.code === 'unsupported') {
          continuousRef.current = false;
          setContinuous(false);
          setGlobalStatus(e.message, true);
          break;
        }
        await new Promise((r) => setTimeout(r, 600));
      }
    }
  };

  const sendTextCommand = async () => {
    const clean = textInput.trim();
    if (!clean) return;
    setTextInput('');
    await runTranscript(clean, false);
  };

  const handleTeachPhrase = () => {
    const clean = teachPhrase.trim();
    if (!clean) {
      setTeachFeedback('Digite uma frase antes de ensinar.');
      return;
    }
    try {
      const ok = saraEngine.learnPhrase(clean, teachIntentId);
      if (ok) {
        setTeachPhrase('');
        setLearnedCount(saraEngine.getLearnedPhrases().length);
        setTeachFeedback(`Aprendido: "${clean}" -> ${teachIntentId}`);
      } else {
        setTeachFeedback('Não foi possível aprender esta frase.');
      }
    } catch (err) {
      setTeachFeedback(err instanceof Error ? err.message : 'Erro ao ensinar frase.');
    }
  };

  const isListening = busy || continuous;

  return (
    <div className="stack">
      <section className="card">
        <div className="header-top">
          <div>
            <div className="eyebrow">Assistente Neural</div>
            <h2 className="section-title">SARA</h2>
          </div>
          <span className={`badge ${online ? 'ok' : 'off'}`}>
            {online ? 'Voz Online' : 'Offline'}
          </span>
        </div>

        <div className="sara-hero">
          <button
            type="button"
            className={`sara-orb ${isListening ? 'listening' : ''}`}
            onClick={() => void talkOnce()}
          >
            <IconMic width={34} height={34} />
            <span>{busy ? 'OUVINDO...' : 'FALAR'}</span>
          </button>
        </div>

        <div className="grid-2">
          <button
            type="button"
            className={`btn btn-small ${continuous ? 'btn-success' : ''}`}
            aria-pressed={continuous}
            onClick={() => void toggleContinuous()}
          >
            Wake-word: {continuous ? 'Ativo' : 'Off'}
          </button>
          <button
            type="button"
            className={`btn btn-small ${ttsEnabled ? 'btn-primary' : ''}`}
            aria-pressed={ttsEnabled}
            onClick={() => {
              const next = !ttsEnabled;
              setTtsEnabled(next);
              if (!next) void saraVoice.stopSpeaking();
            }}
          >
            Resposta Falada: {ttsEnabled ? 'On' : 'Mudo'}
          </button>
        </div>

        <div className="sara-reply-box">
          <div className="status-line">{heardLine}</div>
          <div className="sara-reply-text" role="status" aria-live="polite">
            {replyLine}
          </div>
          {lastDiagnostic && (
            <div className="status-line ok">
              {lastDiagnostic.intentDetectada} ({Math.round(lastDiagnostic.confianca * 100)}%)
            </div>
          )}
        </div>

        <div className="typer-row">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void sendTextCommand();
            }}
            aria-label="Comando de texto para a SARA"
            placeholder="Ou digite um comando (ex: Modo cinema)..."
          />
          <button type="button" className="btn btn-primary btn-small" onClick={() => void sendTextCommand()}>
            Enviar
          </button>
        </div>
      </section>

      <details className="clean-drawer">
        <summary>
          <span>Memória de Estado dos Dispositivos</span>
        </summary>
        <div className="clean-drawer-body">
          <div className="segmented two" role="group" aria-label="Sincronizar estado da TV na SARA">
            <button
              type="button"
              className={`seg-btn ${saraState.tv.powerKnown && !saraState.tv.powerOn ? 'active-off' : ''}`}
              onClick={() => {
                saraEngine.setTvPowerManual(false, true);
                refreshSaraState();
                void sendNodeCmd('tv', 'tv:sync:off').catch(() => undefined);
              }}
            >
              TV Desligada
            </button>
            <button
              type="button"
              className={`seg-btn ${saraState.tv.powerKnown && saraState.tv.powerOn ? 'active-on' : ''}`}
              onClick={() => {
                saraEngine.setTvPowerManual(true, true);
                refreshSaraState();
                void sendNodeCmd('tv', 'tv:sync:on').catch(() => undefined);
              }}
            >
              TV Ligada
            </button>
          </div>

          <div className="sara-mem-grid">
            <div className="slot-row">
              <div className="slot-meta">
                <strong>TV Philips</strong>
                <small>
                  {!saraState.tv.powerKnown
                    ? 'Não informado'
                    : saraState.tv.powerOn
                      ? 'Ligada'
                      : 'Desligada'}
                </small>
              </div>
            </div>
            <div className="slot-row">
              <div className="slot-meta">
                <strong>Buzzer</strong>
                <small>{saraState.buzzer.playing ? saraState.buzzer.title || 'Tocando' : 'Parado'}</small>
              </div>
            </div>
            <div className="slot-row">
              <div className="slot-meta">
                <strong>3D Print</strong>
                <small>{saraState.tomada.on ? saraState.tomada.stateLabel : 'Desligada'}</small>
              </div>
            </div>
            <div className="slot-row">
              <div className="slot-meta">
                <strong>Lâmpada</strong>
                <small>{saraState.bocal.on ? 'Acesa' : 'Apagada'}</small>
              </div>
            </div>
          </div>
        </div>
      </details>

      <details className="clean-drawer">
        <summary>
          <span>Voz Neural S.A.R.A</span>
        </summary>
        <div className="clean-drawer-body">
          <div className="wifi-row">
            <label htmlFor="saraVoiceSelect">Timbre (pt-BR)</label>
            <select
              id="saraVoiceSelect"
              value={selectedVoice}
              onChange={(e) => {
                const v = e.target.value;
                setSelectedVoice(v);
                void saraVoice.setVoiceConfig({ voiceName: v });
                setReplyLine('Timbre de voz atualizado.');
              }}
            >
              <option value="auto">Automática (Thalita Neural)</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <div className="wifi-row">
            <label htmlFor="saraVoiceProfile">Cadência</label>
            <select
              id="saraVoiceProfile"
              value={selectedProfile}
              onChange={(e) => {
                const p = e.target.value;
                setSelectedProfile(p);
                void saraVoice.setVoiceConfig({ profileId: p });
                setReplyLine('Cadência de voz atualizada.');
              }}
            >
              {SARA_VOICE_PROFILES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn btn-small"
            onClick={() =>
              void speakIfEnabled('Eu sou a SARA, sistema de automação residencial assistivo.')
            }
          >
            Ouvir amostra de voz
          </button>
        </div>
      </details>

      <details className="clean-drawer">
        <summary>
          <span>Ensinar Nova Frase ({learnedCount})</span>
        </summary>
        <div className="clean-drawer-body">
          <div className="wifi-row">
            <label htmlFor="saraTeachPhrase">Quando eu disser</label>
            <input
              id="saraTeachPhrase"
              type="text"
              value={teachPhrase}
              onChange={(e) => setTeachPhrase(e.target.value)}
              placeholder="Ex: deixa tudo pronto pra imprimir"
            />
          </div>
          <div className="wifi-row">
            <label htmlFor="saraTeachIntent">Executar ação</label>
            <select
              id="saraTeachIntent"
              value={teachIntentId}
              onChange={(e) => setTeachIntentId(e.target.value)}
            >
              {brainIntents.map((intent) => (
                <option key={intent.id} value={intent.id}>
                  {intent.descricao}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn btn-primary btn-small" onClick={handleTeachPhrase}>
            Salvar Aprendizado
          </button>
          {teachFeedback && <div className="status-line ok">{teachFeedback}</div>}
        </div>
      </details>

      {logs.length > 0 && (
        <section className="card">
          <h2 className="section-title">Conversa Recente</h2>
          <div className="sara-log-list">
            {logs.map((item, idx) => (
              <div key={`${item.time}-${idx}`} className="sara-log-item">
                <small style={{ color: 'var(--muted)' }}>
                  {item.time} · &quot;{item.heard}&quot;
                </small>
                <div>{item.reply}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
