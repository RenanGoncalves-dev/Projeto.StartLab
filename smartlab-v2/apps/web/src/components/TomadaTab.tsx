import {
  PRINTER_DURATION_PRESETS,
  TomadaStatusSchema,
  computeSafePrinterCycle,
  type TomadaStatus,
} from '@smartlab/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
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
  const [selectedPreset, setSelectedPreset] = useState<string>('1h');
  const [printSecTotal, setPrintSecTotal] = useState(3600);
  const [manualOverride, setManualOverride] = useState(false);

  const autoCycle = useMemo(() => computeSafePrinterCycle(printSecTotal), [printSecTotal]);
  const [mSecManual, setMSecManual] = useState(autoCycle.marginSec);
  const [pcSecManual, setPcSecManual] = useState(autoCycle.postCalibSec);
  const [cSecManual, setCSecManual] = useState(autoCycle.cooldownSec);

  useEffect(() => {
    if (!manualOverride) {
      setMSecManual(autoCycle.marginSec);
      setPcSecManual(autoCycle.postCalibSec);
      setCSecManual(autoCycle.cooldownSec);
    }
  }, [autoCycle, manualOverride]);

  const effectiveMargin = manualOverride ? mSecManual : autoCycle.marginSec;
  const effectivePostCalib = manualOverride ? pcSecManual : autoCycle.postCalibSec;
  const effectiveCooldown = manualOverride ? cSecManual : autoCycle.cooldownSec;
  const effectiveTotalSec = printSecTotal + effectiveMargin + effectivePostCalib + effectiveCooldown;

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
  const [statusLine, setStatusLine] = useState('Pronta para iniciar ciclo');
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
    setStatusLine(`Relé ${data.on ? 'ATIVO' : 'CORTADO'}${data.mac ? ` · ${data.mac}` : ''}`);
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

  const normalizedStage = tomada.state === 'FINISHED' ? 'OFF' : tomada.state;
  const pHours = Math.floor(printSecTotal / 3600);
  const pMins = Math.floor((printSecTotal % 3600) / 60);
  const pSecs = printSecTotal % 60;

  return (
    <div className="stack">
      <section className="card">
        <div className="header-top">
          <div>
            <div className="eyebrow">Proteção Hotend</div>
            <h2 className="section-title">Impressora 3D</h2>
          </div>
          <span className={`badge ${tomada.on ? 'ok' : ''}`}>{tomada.stateLabel || tomada.state}</span>
        </div>

        <div className="status-card">
          <div className="eyebrow">{isTimed ? 'Tempo restante na etapa' : 'Cronômetro inativo'}</div>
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
            ['PRINTING', 'Impressão'],
            ['POST_CALIBRATION', 'Finaliz.'],
            ['COOLDOWN', 'Resfriam.'],
            ['OFF', 'Corte'],
          ].map(([code, label]) => (
            <div
              key={code}
              className={`stage-pill ${normalizedStage === code ? `active-${tomada.state}` : ''}`}
            >
              {label}
            </div>
          ))}
        </div>

        {isTimed && (
          <div className="grid-2">
            <button type="button" className="btn btn-warn btn-small" onClick={() => void runCmd('next')}>
              Avançar etapa
            </button>
            <button type="button" className="btn btn-small" onClick={() => void runCmd('add:15')}>
              +15s na etapa
            </button>
          </div>
        )}

        <div className={`status-line ${statusErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
          {statusLine}
        </div>
      </section>

      <section className="card">
        <div className="header-top">
          <div>
            <div className="eyebrow">Novo Ciclo</div>
            <h2 className="section-title">Tempo de Impressão</h2>
          </div>
          <span className="badge">Total {formatHMS(effectiveTotalSec)}</span>
        </div>

        <div className="chip-row">
          {PRINTER_DURATION_PRESETS.map((preset) => {
            const active = selectedPreset === preset.id;
            const shortLabel = preset.id === 'bench' ? '10s' : preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`preset-chip ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => {
                  setSelectedPreset(preset.id);
                  setPrintSecTotal(preset.printSec);
                }}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>

        <div className="var-row">
          <span className="var-label">Duração exata</span>
          <div className="time-inputs">
            <input
              type="number"
              min={0}
              value={pHours}
              aria-label="Horas de impressão"
              onChange={(e) => {
                setSelectedPreset('custom');
                const h = Math.max(0, Number(e.target.value) || 0);
                setPrintSecTotal(Math.max(10, h * 3600 + pMins * 60 + pSecs));
              }}
            />
            <span>h</span>
            <input
              type="number"
              min={0}
              max={59}
              value={pMins}
              aria-label="Minutos de impressão"
              onChange={(e) => {
                setSelectedPreset('custom');
                const m = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                setPrintSecTotal(Math.max(10, pHours * 3600 + m * 60 + pSecs));
              }}
            />
            <span>m</span>
            <input
              type="number"
              min={0}
              max={59}
              value={pSecs}
              aria-label="Segundos de impressão"
              onChange={(e) => {
                setSelectedPreset('custom');
                const s = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                setPrintSecTotal(Math.max(10, pHours * 3600 + pMins * 60 + s));
              }}
            />
            <span>s</span>
          </div>
        </div>

        <div className="hint-box">
          <div className="header-top" style={{ marginBottom: 4 }}>
            <strong>Margem segura automática</strong>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => setManualOverride((prev) => !prev)}
            >
              {manualOverride ? 'Automático' : 'Editar'}
            </button>
          </div>
          <small>
            +{formatHMS(effectiveMargin)} margem · +{formatHMS(effectivePostCalib)} finalização · +
            {formatHMS(effectiveCooldown)} resfriamento da ventoinha.
          </small>
        </div>

        {manualOverride &&
          [
            ['Margem', mSecManual, setMSecManual],
            ['Finalização', pcSecManual, setPcSecManual],
            ['Resfriamento', cSecManual, setCSecManual],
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
                    max={59}
                    value={secs}
                    aria-label={`Segundos de ${String(label)}`}
                    onChange={(e) =>
                      setVal(mins * 60 + Math.max(0, Math.min(59, Number(e.target.value) || 0)))
                    }
                  />
                  <span>s</span>
                </div>
              </div>
            );
          })}

        <button
          type="button"
          className="btn btn-primary"
          onClick={() =>
            void runCmd(`start:${printSecTotal},${effectiveMargin},${effectivePostCalib},${effectiveCooldown}`)
          }
        >
          Iniciar Ciclo Seguro
        </button>

        <div className="grid-2">
          <button type="button" className="btn btn-success btn-small" onClick={() => void runCmd('on')}>
            Ligar Direto
          </button>
          <button type="button" className="btn btn-danger btn-small" onClick={() => void runCmd('off')}>
            Cortar Energia
          </button>
        </div>
      </section>
    </div>
  );
}
