import { BUZZER_SONGS, BuzzerStatusSchema, TvStatusSchema } from '@smartlab/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSmartLab } from '../hooks/useSmartLab.js';

export function TvBuzzerTab() {
  const { sendNodeCmd, mode, bleConnected } = useSmartLab();
  const [tvStatusText, setTvStatusText] = useState('Pronto');
  const [tvErr, setTvErr] = useState(false);
  const [ytText, setYtText] = useState('');
  const [buzzerStatusText, setBuzzerStatusText] = useState('Pronto para tocar');
  const [buzzerErr, setBuzzerErr] = useState(false);
  const [playingSongId, setPlayingSongId] = useState('');

  const canQuery = mode !== 'ble' || bleConnected;

  useQuery({
    queryKey: ['node', 'tv', mode, bleConnected],
    queryFn: async () => {
      const tvRaw = await sendNodeCmd('tv', 'status');
      const tv = TvStatusSchema.safeParse(tvRaw);
      if (tv.success && tv.data.lastSignal) {
        setTvErr(false);
        setTvStatusText(`${tv.data.profileName || ''} | ${tv.data.lastSignal}`);
      }
      const bzRaw = await sendNodeCmd('tv', 'buzzer:status');
      const bz = BuzzerStatusSchema.safeParse(bzRaw);
      if (bz.success) {
        setBuzzerErr(false);
        setPlayingSongId(bz.data.playing ? bz.data.id : '');
        setBuzzerStatusText(bz.data.playing ? `Tocando: ${bz.data.title || bz.data.id}` : 'Pronto para tocar');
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
      setTvStatusText(
        ok
          ? `${String(res.protocol || 'IR')} ${String(res.hexCode || '')} (${String(res.button || btn)})`
          : String(res.message || 'Sem resposta do nó TV')
      );
    } catch (err) {
      setTvErr(true);
      setTvStatusText(err instanceof Error ? err.message : 'Erro ao enviar comando IR');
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
      setBuzzerStatusText('Pronto para tocar');
    } catch (err) {
      setBuzzerErr(true);
      setBuzzerStatusText(err instanceof Error ? err.message : 'Erro ao parar buzzer');
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <h2 className="section-title">TV Philips 58PUG6654/78</h2>
        <div className={`status-line ${tvErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
          {tvStatusText}
        </div>

        <div className="grid-3">
          <button type="button" className="btn btn-danger" onClick={() => void runTv('power')}>
            POWER
          </button>
          <button type="button" className="btn" onClick={() => void runTv('mute')}>
            MUDO
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void runTv('source')}>
            SOURCE
          </button>
        </div>

        <div className="grid-2">
          <button type="button" className="btn" onClick={() => void runTv('netflix')}>
            Netflix
          </button>
          <button type="button" className="btn" onClick={() => void runTv('youtube')}>
            YouTube
          </button>
          <button type="button" className="btn" onClick={() => void runTv('home')}>
            HOME
          </button>
          <button type="button" className="btn" onClick={() => void runTv('back')}>
            VOLTAR
          </button>
        </div>

        <div className="grid-3">
          <div />
          <button type="button" className="btn" aria-label="Seta para cima" onClick={() => void runTv('up')}>
            ▲
          </button>
          <div />
          <button type="button" className="btn" aria-label="Seta para esquerda" onClick={() => void runTv('left')}>
            ◀
          </button>
          <button type="button" className="btn btn-ok" onClick={() => void runTv('ok')}>
            OK
          </button>
          <button type="button" className="btn" aria-label="Seta para direita" onClick={() => void runTv('right')}>
            ▶
          </button>
          <div />
          <button type="button" className="btn" aria-label="Seta para baixo" onClick={() => void runTv('down')}>
            ▼
          </button>
          <div />
        </div>

        <div className="grid-2">
          <button type="button" className="btn" onClick={() => void runTv('vol_up')}>
            Vol +
          </button>
          <button type="button" className="btn" onClick={() => void runTv('ch_up')}>
            Canal +
          </button>
          <button type="button" className="btn" onClick={() => void runTv('vol_down')}>
            Vol -
          </button>
          <button type="button" className="btn" onClick={() => void runTv('ch_down')}>
            Canal -
          </button>
        </div>

        <div className="grid-5">
          <button type="button" className="btn" aria-label="Retroceder" onClick={() => void runTv('rew')}>
            ⏪
          </button>
          <button type="button" className="btn" aria-label="Reproduzir" onClick={() => void runTv('play')}>
            ▶
          </button>
          <button type="button" className="btn" aria-label="Pausar" onClick={() => void runTv('pause')}>
            ⏸
          </button>
          <button type="button" className="btn" aria-label="Parar" onClick={() => void runTv('stop')}>
            ⏹
          </button>
          <button type="button" className="btn" aria-label="Avançar" onClick={() => void runTv('ff')}>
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
            placeholder="Buscar no YouTube..."
          />
          <button type="button" className="btn btn-primary" onClick={() => void sendType()}>
            Digitar
          </button>
          <button type="button" className="btn btn-danger" onClick={() => void stopType()}>
            Parar
          </button>
        </div>
      </section>

      <section className="card">
        <h2 className="section-title">Jukebox Buzzer (GPIO 23)</h2>
        <div className={`status-line ${buzzerErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
          {buzzerStatusText}
        </div>
        <div className="song-list">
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
        <button type="button" className="btn btn-danger" onClick={() => void stopSong()}>
          Parar música
        </button>
      </section>
    </div>
  );
}
