import { BUZZER_SONGS, BuzzerStatusSchema, TvStatusSchema } from '@smartlab/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSmartLab } from '../hooks/useSmartLab.js';
import {
  IconBack,
  IconHome,
  IconInput,
  IconMusic,
  IconPower,
  IconVolumeMute,
} from './Icons.js';

export function TvBuzzerTab() {
  const { sendNodeCmd, mode, bleConnected, saraState, saraEngine, refreshSaraState } = useSmartLab();
  const [tvStatusText, setTvStatusText] = useState('Controle infravermelho pronto');
  const [tvErr, setTvErr] = useState(false);
  const [ytText, setYtText] = useState('');
  const [buzzerStatusText, setBuzzerStatusText] = useState('Selecione uma faixa');
  const [buzzerErr, setBuzzerErr] = useState(false);
  const [playingSongId, setPlayingSongId] = useState('');

  const canQuery = mode !== 'ble' || bleConnected;

  useQuery({
    queryKey: ['node', 'tv', mode, bleConnected],
    queryFn: async () => {
      const tvRaw = await sendNodeCmd('tv', 'status');
      const tv = TvStatusSchema.safeParse(tvRaw);
      if (tv.success) {
        saraEngine.noteTvStatus(tv.data);
        refreshSaraState();
        if (tv.data.lastSignal) {
          setTvErr(false);
          setTvStatusText(tv.data.lastSignal);
        }
      }
      const bzRaw = await sendNodeCmd('tv', 'buzzer:status');
      const bz = BuzzerStatusSchema.safeParse(bzRaw);
      if (bz.success) {
        setBuzzerErr(false);
        setPlayingSongId(bz.data.playing ? bz.data.id : '');
        setBuzzerStatusText(
          bz.data.playing ? `Tocando: ${bz.data.title || bz.data.id}` : 'Selecione uma faixa'
        );
      }
      return tvRaw;
    },
    enabled: canQuery,
    retry: false,
  });

  const runTv = async (btn: string) => {
    try {
      const res = await sendNodeCmd('tv', `tv:${btn}`);
      const ok = res.ok !== false;
      setTvErr(!ok);
      if (ok && res.protocol === 'STATE') {
        setTvStatusText(String(res.message || 'TV já estava nesse estado (sem IR)'));
      } else {
        setTvStatusText(
          ok
            ? `Enviado: ${String(res.button || btn).toUpperCase()} (${String(res.protocol || 'IR')})`
            : String(res.message || 'Sem resposta do nó TV')
        );
      }
    } catch (err) {
      setTvErr(true);
      setTvStatusText(err instanceof Error ? err.message : 'Erro ao enviar comando IR');
    }
  };

  const syncTvState = async (powerOn: boolean) => {
    saraEngine.setTvPowerManual(powerOn, true);
    refreshSaraState();
    try {
      const res = await sendNodeCmd('tv', powerOn ? 'tv:sync:on' : 'tv:sync:off');
      const ok = res.ok !== false;
      setTvErr(!ok);
      setTvStatusText(
        ok
          ? `Sincronizado sem IR: TV ${powerOn ? 'Ligada' : 'Desligada'}`
          : String(res.message || 'Erro ao sincronizar')
      );
    } catch {
      setTvErr(false);
      setTvStatusText(`Salvo no app: TV ${powerOn ? 'Ligada' : 'Desligada'}`);
    }
  };

  const sendType = async () => {
    const clean = ytText.trim();
    if (!clean) return;
    try {
      const res = await sendNodeCmd('tv', `tv:type:180:${clean}`);
      setTvErr(res.ok === false);
      setTvStatusText(String(res.message || 'Digitando no YouTube...'));
      setYtText('');
    } catch (err) {
      setTvErr(true);
      setTvStatusText(err instanceof Error ? err.message : 'Erro ao digitar');
    }
  };

  const stopType = async () => {
    try {
      const res = await sendNodeCmd('tv', 'tv:type_stop');
      setTvErr(res.ok === false);
      setTvStatusText(String(res.message || 'Digitação interrompida'));
    } catch (err) {
      setTvErr(true);
      setTvStatusText(err instanceof Error ? err.message : 'Erro ao parar digitação');
    }
  };

  const playSong = async (id: string) => {
    try {
      const raw = await sendNodeCmd('tv', `buzzer:play:${id}`);
      const bz = BuzzerStatusSchema.safeParse(raw);
      if (bz.success) {
        setBuzzerErr(false);
        setPlayingSongId(bz.data.playing ? bz.data.id : id);
        setBuzzerStatusText(`Tocando: ${bz.data.title || id}`);
      }
    } catch (err) {
      setBuzzerErr(true);
      setBuzzerStatusText(err instanceof Error ? err.message : 'Erro no buzzer');
    }
  };

  const stopSong = async () => {
    try {
      await sendNodeCmd('tv', 'buzzer:stop');
      setBuzzerErr(false);
      setPlayingSongId('');
      setBuzzerStatusText('Reprodução parada');
    } catch (err) {
      setBuzzerErr(true);
      setBuzzerStatusText(err instanceof Error ? err.message : 'Erro ao parar buzzer');
    }
  };

  const isKnownOn = saraState.tv.powerKnown && saraState.tv.powerOn;
  const isKnownOff = saraState.tv.powerKnown && !saraState.tv.powerOn;
  const tvBadgeClass = !saraState.tv.powerKnown ? 'badge' : isKnownOn ? 'badge ok' : 'badge off';
  const tvBadgeLabel = !saraState.tv.powerKnown
    ? 'Não sincronizada'
    : isKnownOn
      ? 'Ligada'
      : 'Desligada';

  return (
    <div className="stack">
      <section className="remote-chassis" aria-label="Controle remoto Philips">
        <div className="header-top">
          <div>
            <div className="eyebrow">Infravermelho RC6</div>
            <h2 className="section-title">Philips 58&quot; Smart TV</h2>
          </div>
          <span className={tvBadgeClass}>{tvBadgeLabel}</span>
        </div>

        <div className="ir-sync-strip">
          <div className="ir-sync-head">
            <span>Estado real da TV (corrige sem emitir IR)</span>
          </div>
          <div className="segmented two" role="group" aria-label="Informar estado real da TV">
            <button
              type="button"
              className={`seg-btn ${isKnownOff ? 'active-off' : ''}`}
              aria-pressed={isKnownOff}
              onClick={() => void syncTvState(false)}
            >
              Está Desligada
            </button>
            <button
              type="button"
              className={`seg-btn ${isKnownOn ? 'active-on' : ''}`}
              aria-pressed={isKnownOn}
              onClick={() => void syncTvState(true)}
            >
              Está Ligada
            </button>
          </div>
        </div>

        <div className="remote-power-row">
          <button
            type="button"
            className="btn btn-success remote-pill-btn"
            onClick={() => void runTv('on')}
          >
            Ligar TV
          </button>
          <button
            type="button"
            className="btn btn-danger remote-pill-btn"
            onClick={() => void runTv('off')}
          >
            Desligar TV
          </button>
          <button
            type="button"
            className="btn remote-pill-btn"
            aria-label="Alternar Power IR direto"
            title="Pulso Power IR direto"
            onClick={() => void runTv('power')}
          >
            <IconPower width={18} height={18} />
          </button>
        </div>

        <div className="remote-core">
          <div className="rocker" role="group" aria-label="Volume">
            <button
              type="button"
              className="rocker-btn"
              aria-label="Aumentar volume"
              onClick={() => void runTv('vol_up')}
            >
              +
            </button>
            <span className="rocker-tag">VOL</span>
            <button
              type="button"
              className="rocker-btn"
              aria-label="Diminuir volume"
              onClick={() => void runTv('vol_down')}
            >
              −
            </button>
          </div>

          <div className="dpad-circle" role="group" aria-label="Navegação direcional">
            <button
              type="button"
              className="dpad-dir dpad-up"
              aria-label="Seta para cima"
              onClick={() => void runTv('up')}
            >
              ▲
            </button>
            <button
              type="button"
              className="dpad-dir dpad-left"
              aria-label="Seta para esquerda"
              onClick={() => void runTv('left')}
            >
              ◀
            </button>
            <button type="button" className="dpad-ok" onClick={() => void runTv('ok')}>
              OK
            </button>
            <button
              type="button"
              className="dpad-dir dpad-right"
              aria-label="Seta para direita"
              onClick={() => void runTv('right')}
            >
              ▶
            </button>
            <button
              type="button"
              className="dpad-dir dpad-down"
              aria-label="Seta para baixo"
              onClick={() => void runTv('down')}
            >
              ▼
            </button>
          </div>

          <div className="rocker" role="group" aria-label="Canal">
            <button
              type="button"
              className="rocker-btn"
              aria-label="Próximo canal"
              onClick={() => void runTv('ch_up')}
            >
              ▲
            </button>
            <span className="rocker-tag">CH</span>
            <button
              type="button"
              className="rocker-btn"
              aria-label="Canal anterior"
              onClick={() => void runTv('ch_down')}
            >
              ▼
            </button>
          </div>
        </div>

        <div className="app-shortcuts">
          <button type="button" className="app-pill" onClick={() => void runTv('back')}>
            <IconBack width={15} height={15} />
            <span>Voltar</span>
          </button>
          <button type="button" className="app-pill" onClick={() => void runTv('home')}>
            <IconHome width={15} height={15} />
            <span>Home</span>
          </button>
          <button type="button" className="app-pill" onClick={() => void runTv('mute')}>
            <IconVolumeMute width={15} height={15} />
            <span>Mudo</span>
          </button>
          <button type="button" className="app-pill" onClick={() => void runTv('source')}>
            <IconInput width={15} height={15} />
            <span>HDMI</span>
          </button>
        </div>

        <div className="grid-2">
          <button type="button" className="app-pill netflix" onClick={() => void runTv('netflix')}>
            Netflix
          </button>
          <button type="button" className="app-pill youtube" onClick={() => void runTv('youtube')}>
            YouTube
          </button>
        </div>

        <div className="media-strip" role="group" aria-label="Controles de mídia">
          <button type="button" className="media-btn" aria-label="Retroceder" onClick={() => void runTv('rew')}>
            ⏪
          </button>
          <button type="button" className="media-btn" aria-label="Reproduzir" onClick={() => void runTv('play')}>
            ▶
          </button>
          <button type="button" className="media-btn" aria-label="Pausar" onClick={() => void runTv('pause')}>
            ⏸
          </button>
          <button type="button" className="media-btn" aria-label="Parar" onClick={() => void runTv('stop')}>
            ⏹
          </button>
          <button type="button" className="media-btn" aria-label="Avançar" onClick={() => void runTv('ff')}>
            ⏩
          </button>
        </div>

        <div className="typer-row">
          <input
            type="text"
            value={ytText}
            onChange={(e) => setYtText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void sendType();
            }}
            aria-label="Texto para buscar no YouTube"
            placeholder="Digitar busca no YouTube..."
          />
          <button type="button" className="btn btn-primary btn-small" onClick={() => void sendType()}>
            Enviar
          </button>
          <button type="button" className="btn btn-danger btn-small" onClick={() => void stopType()}>
            Parar
          </button>
        </div>

        <div className={`status-line ${tvErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
          {tvStatusText}
        </div>
      </section>

      <section className="card">
        <div className="header-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconMusic width={18} height={18} />
            <div>
              <div className="eyebrow">Buzzer · GPIO 23</div>
              <h2 className="section-title">Jukebox</h2>
            </div>
          </div>
          {playingSongId && (
            <button type="button" className="btn btn-danger btn-small" onClick={() => void stopSong()}>
              Parar
            </button>
          )}
        </div>

        <div className={`status-line ${buzzerErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
          {buzzerStatusText}
        </div>

        <div className="song-grid-2">
          {BUZZER_SONGS.map((song) => {
            const active = playingSongId === song.id;
            return (
              <button
                key={song.id}
                type="button"
                className={`btn song-btn ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => void playSong(song.id)}
              >
                <span>{song.title}</span>
                <small>{song.subtitle}</small>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
