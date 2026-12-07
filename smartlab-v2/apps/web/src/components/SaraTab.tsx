import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SaraBrainDiagnostic } from '@smartlab/shared';
import { useSmartLab } from '../hooks/useSmartLab.js';
import { SARA_VOICE_PROFILES, type VoiceOption } from '../sara/saraVoice.js';

interface SaraLogItem {
  time: string;
  heard: string;
  reply: string;
}

export function SaraTab() {
  const { saraVoice, saraEngine, saraState, refreshSaraState, bleConnected, mode, setGlobalStatus } = useSmartLab();

  const [online, setOnline] = useState(true);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [continuous, setContinuous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [heardLine, setHeardLine] = useState('Aguardando comando de voz');
  const [replyLine, setReplyLine] = useState('SARA pronta.');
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
      setReplyLine(`SARA: ${clean}`);
      if (ttsRef.current) {
        await saraVoice.speak(clean);
      }
    },
    [saraVoice]
  );

  const runTranscript = useCallback(
    async (text: string, requireWakeWord: boolean) => {
      setHeardLine(`Você disse: ${text}`);
      const res = await saraEngine.executeTranscript(text, {
        requireWakeWord,
        onProgress: (msg) => setReplyLine(`SARA: ${msg}`),
        onUiSync: () => refreshSaraState(),
      });
      if (!res.handled) return false;

      setLastDiagnostic(res.brainDiagnostic || null);
      const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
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
      const msg = 'Estou sem internet no momento. A SARA precisa de internet para reconhecimento de voz.';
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
    setReplyLine('Pode falar...');
    try {
      const transcript = await saraVoice.listenOnce((partial) => setHeardLine(`Você disse: ${partial}`));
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
      await speakIfEnabled('Sem internet. A escuta contínua da SARA exige conexão.');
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
        setHeardLine('Você disse: (aguardando "SARA...")');
        const transcript = await saraVoice.listenOnce((partial) => setHeardLine(`Ouvindo: ${partial}`));
        if (!continuousRef.current) break;
        if (transcript) {
          const matched = await runTranscript(transcript, true);
          if (!matched) {
            setReplyLine(`SARA: Aguardando você dizer "SARA" (ouvi "${transcript}").`);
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
          await speakIfEnabled('Sem internet para reconhecer voz. Escuta contínua pausada.');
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
        setTeachFeedback(`Frase "${clean}" vinculada a "${teachIntentId}".`);
      } else {
        setTeachFeedback('Não foi possível aprender esta frase.');
      }
    } catch (err) {
      setTeachFeedback(err instanceof Error ? err.message : 'Erro ao ensinar frase.');
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="header-top">
          <h2 className="section-title">Assistente de Voz SARA</h2>
          <div className="badge-row">
            <span className={`badge ${online ? 'ok' : 'off'}`}>{online ? 'Internet: OK' : 'Sem internet'}</span>
            <span className={`badge ${mode !== 'ble' || bleConnected ? 'ok' : 'off'}`}>
              {mode === 'ble' ? (bleConnected ? 'Central: BLE' : 'Central: off') : `Modo: ${mode.toUpperCase()}`}
            </span>
          </div>
        </div>

        <div className="hint-box">
          Reconhecimento de voz online em português, com resposta falada e controle pela Central ESP-NOW.
          <small>Exemplos: "Quem é você?", "O que você é capaz de fazer?", "Modo cinema", "SARA, ligue a TV e coloque no YouTube".</small>
        </div>

        <button type="button" className="btn btn-primary" onClick={() => void talkOnce()}>
          {busy ? 'Ouvindo... (toque para cancelar)' : 'Falar com a SARA'}
        </button>

        <div className="grid-2">
          <button
            type="button"
            className={`btn ${continuous ? 'btn-warn' : ''}`}
            aria-pressed={continuous}
            onClick={() => void toggleContinuous()}
          >
            Escuta contínua: {continuous ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            className={`btn ${ttsEnabled ? 'btn-success' : ''}`}
            aria-pressed={ttsEnabled}
            onClick={() => {
              const next = !ttsEnabled;
              setTtsEnabled(next);
              if (!next) void saraVoice.stopSpeaking();
            }}
          >
            Voz SARA: {ttsEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="sara-reply-box">
          <div className="status-line">{heardLine}</div>
          <div className="sara-reply-text" role="status" aria-live="polite">
            {replyLine}
          </div>
          {lastDiagnostic && (
            <div className="status-line">
              Raio-X IA: {lastDiagnostic.intentDetectada} ({Math.round(lastDiagnostic.confianca * 100)}%,{' '}
              {lastDiagnostic.modoDecisao})
              {lastDiagnostic.correcoes.length > 0 &&
                ` | Correções: ${lastDiagnostic.correcoes.map((c) => `${c.original} -> ${c.corrigido}`).join(', ')}`}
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
            placeholder="Testar comando por texto (ex: Quem é você?)"
          />
          <button type="button" className="btn btn-primary" onClick={() => void sendTextCommand()}>
            Enviar
          </button>
        </div>
      </section>

      <section className="card">
        <h2 className="section-title">Voz da SARA</h2>
        <div className="stack-sm">
          <div className="wifi-row">
            <label htmlFor="saraVoiceSelect">Voz do aparelho (pt-BR)</label>
            <select
              id="saraVoiceSelect"
              value={selectedVoice}
              onChange={(e) => {
                const v = e.target.value;
                setSelectedVoice(v);
                void saraVoice.setVoiceConfig({ voiceName: v });
                setReplyLine('SARA: Voz atualizada.');
              }}
            >
              <option value="auto">Automática (alternativa à padrão)</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.isDefault ? `${v.label} [padrão do sistema]` : v.label}
                </option>
              ))}
            </select>
          </div>
          <div className="wifi-row">
            <label htmlFor="saraVoiceProfile">Estilo da voz</label>
            <select
              id="saraVoiceProfile"
              value={selectedProfile}
              onChange={(e) => {
                const p = e.target.value;
                setSelectedProfile(p);
                void saraVoice.setVoiceConfig({ profileId: p });
                setReplyLine('SARA: Estilo de voz atualizado.');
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
            className="btn"
            onClick={() => void speakIfEnabled('Eu sou a SARA, sistema de automação residencial assistivo.')}
          >
            Testar voz da SARA
          </button>
        </div>
      </section>

      <section className="card">
        <div className="header-top">
          <h2 className="section-title">Memória de estado da SARA</h2>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              saraEngine.setTvPowerManual(!saraEngine.state.tv.powerOn);
              refreshSaraState();
            }}
          >
            Alternar TV (IR)
          </button>
        </div>
        <div className="sara-mem-grid">
          <div className="slot-row">
            <div className="slot-meta">
              <strong>TV Philips (IR)</strong>
              <small>
                {saraState.tv.powerOn
                  ? `Ligada${saraState.tv.currentApp !== 'none' ? ` (${saraState.tv.currentApp})` : ''}`
                  : 'Desligada'}
              </small>
            </div>
          </div>
          <div className="slot-row">
            <div className="slot-meta">
              <strong>Buzzer</strong>
              <small>{saraState.buzzer.playing ? `Tocando: ${saraState.buzzer.title || saraState.buzzer.id}` : 'Parado'}</small>
            </div>
          </div>
          <div className="slot-row">
            <div className="slot-meta">
              <strong>Impressora 3D</strong>
              <small>{saraState.tomada.on ? `Ligada (${saraState.tomada.stateLabel})` : 'Desligada'}</small>
            </div>
          </div>
          <div className="slot-row">
            <div className="slot-meta">
              <strong>Luz / Bocal</strong>
              <small>{saraState.bocal.on ? 'Acesa' : 'Apagada'}</small>
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="header-top">
          <h2 className="section-title">Ensinar nova frase à SARA (IA Própria)</h2>
          <span className="badge ok">Aprendidas: {learnedCount}</span>
        </div>
        <div className="stack-sm">
          <div className="wifi-row">
            <label htmlFor="saraTeachPhrase">Nova expressão</label>
            <input
              id="saraTeachPhrase"
              type="text"
              value={teachPhrase}
              onChange={(e) => setTeachPhrase(e.target.value)}
              placeholder="Ex: bota mais alto essa tv"
            />
          </div>
          <div className="wifi-row">
            <label htmlFor="saraTeachIntent">Intenção associada</label>
            <select
              id="saraTeachIntent"
              value={teachIntentId}
              onChange={(e) => setTeachIntentId(e.target.value)}
            >
              {brainIntents.map((intent) => (
                <option key={intent.id} value={intent.id}>
                  {intent.descricao} ({intent.id})
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn btn-primary" onClick={handleTeachPhrase}>
            Ensinar frase
          </button>
          {teachFeedback && <div className="status-line">{teachFeedback}</div>}
        </div>
      </section>

      <section className="card">
        <h2 className="section-title">Últimas respostas da SARA</h2>
        <div className="sara-log-list">
          {logs.length === 0 ? (
            <div className="status-line">Nenhuma interação registrada nesta sessão.</div>
          ) : (
            logs.map((item, idx) => (
              <div key={`${item.time}-${idx}`} className="sara-log-item">
                <small>
                  [{item.time}] Você: {item.heard}
                </small>
                <div>SARA: {item.reply}</div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
