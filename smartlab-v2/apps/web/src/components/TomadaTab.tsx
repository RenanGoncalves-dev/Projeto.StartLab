import { BAMBULAB_PRESETS, TomadaStatusSchema, type TomadaStatus } from '@smartlab/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSmartLab } from '../hooks/useSmartLab.js';

function formatHMS(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export function TomadaTab() {
  const { sendNodeCmd, saraEngine, refreshSaraState, mode, bleConnected } = useSmartLab();
  const [selectedPreset, setSelectedPreset] = useState(BAMBULAB_PRESETS[0].id);
  const [pSecTotal, setPSecTotal] = useState(10);
  const [mSecTotal, setMSecTotal] = useState(5);
  const [pcSecTotal, setPcSecTotal] = useState(5);
  const [cSecTotal, setCSecTotal] = useState(10);

  const [tomada, setTomada] = useState<TomadaStatus>({
    on: false,
    state: 'OFF',
    stateLabel: 'Desligada',
    remainingSec: 0,
    remainingMs: 0,
    stageTotalSec: 0,
  });
  const [syncedAtMs, setSyncedAtMs] = useState(Date.now());
  const [liveRemMs, setLiveRemMs] = useState(0);
  const [statusLine, setStatusLine] = useState('Aguardando leitura pela Central...');
  const [statusErr, setStatusErr] = useState(false);

  const applyTomada = (raw: Record<string, unknown>) => {
    if (raw.ok === false) {
      setStatusErr(true);
      setStatusLine(String(raw.message || 'Nó Tomada 3D sem resposta'));
      return;
    }
    const parsed = TomadaStatusSchema.safeParse(raw);
    if (!parsed.success) return;
    const data = parsed.data;
    setTomada(data);
    const remMs = data.remainingMs > 0 ? data.remainingMs : data.remainingSec * 1000;
    setLiveRemMs(remMs);
    setSyncedAtMs(Date.now());
    setStatusErr(false);
    setStatusLine(`Relé ${data.on ? 'LIGADO' : 'DESLIGADO'} | MAC ${data.mac || '-'}`);
    saraEngine.noteTomadaStatus(data);
    refreshSaraState();
  };

  const canQuery = mode !== 'ble' || bleConnected;
  const query = useQuery({
    queryKey: ['node', 'tomada', mode, bleConnected],
    queryFn: async () => {
      const res = await sendNodeCmd('tomada', 'status');
      applyTomada(res);
      return res;
    },
    enabled: canQuery,
    refetchInterval: 4000,
    retry: false,
  });

  const isTimed =
    tomada.state === 'PRINTING' || tomada.state === 'POST_CALIBRATION' || tomada.state === 'COOLDOWN';

  useEffect(() => {
    if (!isTimed) {
      setLiveRemMs(0);
      return;
    }
    const baseMs = tomada.remainingMs > 0 ? tomada.remainingMs : tomada.remainingSec * 1000;
    const id = setInterval(() => {
      const rem = Math.max(0, baseMs - (Date.now() - syncedAtMs));
      setLiveRemMs(rem);
      if (rem === 0) void query.refetch();
    }, 400);
    return () => clearInterval(id);
  }, [isTimed, tomada.remainingMs, tomada.remainingSec, syncedAtMs, query]);

  const pct =
    isTimed && tomada.stageTotalSec > 0
      ? Math.min(100, Math.max(0, ((tomada.stageTotalSec * 1000 - liveRemMs) / (tomada.stageTotalSec * 1000)) * 100))
      : 0;

  const runCmd = async (cmd: string) => {
    try {
      applyTomada(await sendNodeCmd('tomada', cmd));
    } catch (err) {
      setStatusErr(true);
      setStatusLine(err instanceof Error ? err.message : 'Erro na tomada 3D');
    }
  };

  const activeHint = BAMBULAB_PRESETS.find((p) => p.id === selectedPreset)?.hint || '';
  const normalizedStage = tomada.state === 'FINISHED' ? 'OFF' : tomada.state;

  return (
    <section className="card">
      <div className="header-top">
        <h2 className="section-title">Tomada 3D</h2>
        <span className="badge">{tomada.stateLabel || tomada.state}</span>
      </div>

      <div className={`status-line ${statusErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
        {statusLine}
      </div>

      <div className="status-card">
        <div className="timer-big">{isTimed ? formatHMS(Math.ceil(liveRemMs / 1000)) : '00:00:00'}</div>
        <div
          className="progress-bar"
          role="progressbar"
          aria-label="Progresso da etapa"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
        >
          <div className={`progress-fill ${tomada.state}`} style={{ width: `${pct.toFixed(1)}%` }} />
        </div>
      </div>

      <div className="stage-steps">
        {[
          ['PRINTING', '1. Impressão'],
          ['POST_CALIBRATION', '2. Pós-cal.'],
          ['COOLDOWN', '3. Resfriam.'],
          ['OFF', '4. Desligada'],
        ].map(([code, label]) => (
          <div key={code} className={`stage-pill ${normalizedStage === code ? `active-${tomada.state}` : ''}`}>
            {label}
          </div>
        ))}
      </div>

      <div className="grid-2">
        {BAMBULAB_PRESETS.map((preset) => {
          const active = selectedPreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`preset-chip ${active ? 'active' : ''}`}
              aria-pressed={active}
              onClick={() => {
                setSelectedPreset(preset.id);
                setPSecTotal(preset.values[0]);
                setMSecTotal(preset.values[1]);
                setPcSecTotal(preset.values[2]);
                setCSecTotal(preset.values[3]);
              }}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <div className="hint-box">
        <div>{activeHint}</div>
        <small>A tomada atua por tempo, sem ler o sensor de temperatura da impressora.</small>
      </div>

      {[
        ['Impressão', pSecTotal, setPSecTotal],
        ['Margem', mSecTotal, setMSecTotal],
        ['Pós-calibração', pcSecTotal, setPcSecTotal],
        ['Resfriamento', cSecTotal, setCSecTotal],
      ].map(([label, total, setter]) => {
        const val = total as number;
        const setVal = setter as (n: number) => void;
        const mins = Math.floor(val / 60);
        const secs = val % 60;
        return (
          <div key={String(label)} className="var-row">
            <span className="var-label">{String(label)}</span>
            <div className="time-inputs">
              <input
                type="number"
                min={0}
                value={mins}
                aria-label={`Minutos de ${String(label)}`}
                onChange={(e) => setVal(Math.max(0, Number(e.target.value) || 0) * 60 + secs)}
              />
              <span>m</span>
              <input
                type="number"
                min={0}
                value={secs}
                aria-label={`Segundos de ${String(label)}`}
                onChange={(e) => setVal(mins * 60 + Math.max(0, Number(e.target.value) || 0))}
              />
              <span>s</span>
            </div>
          </div>
        );
      })}

      <button
        type="button"
        className="btn btn-primary"
        onClick={() => void runCmd(`start:${pSecTotal},${mSecTotal},${pcSecTotal},${cSecTotal}`)}
      >
        Iniciar ciclo
      </button>

      <div className="grid-2">
        <button type="button" className="btn btn-warn" onClick={() => void runCmd('next')}>
          Avançar etapa
        </button>
        <button type="button" className="btn" onClick={() => void runCmd('add:15')}>
          +15s na etapa
        </button>
        <button type="button" className="btn btn-success" onClick={() => void runCmd('on')}>
          Ligar manual
        </button>
        <button type="button" className="btn btn-danger" onClick={() => void runCmd('off')}>
          Desligar agora
        </button>
      </div>
    </section>
  );
}
