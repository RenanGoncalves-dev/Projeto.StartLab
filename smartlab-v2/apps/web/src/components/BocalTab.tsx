import { BocalStatusSchema, type BocalStatus } from '@smartlab/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSmartLab } from '../hooks/useSmartLab.js';
import { IconBulb } from './Icons.js';

function formatMS(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function BocalTab() {
  const { sendNodeCmd, saraEngine, refreshSaraState, mode, bleConnected } = useSmartLab();
  const [bocal, setBocal] = useState<BocalStatus>({ on: false, timerActive: false, remainingSec: 0 });
  const [statusLine, setStatusLine] = useState('Pronto');
  const [statusErr, setStatusErr] = useState(false);
  const [customMin, setCustomMin] = useState(10);

  const applyBocal = (raw: Record<string, unknown>) => {
    if (raw.ok === false) {
      setStatusErr(true);
      setStatusLine(String(raw.message || 'Nó Bocal sem resposta'));
      return;
    }
    const parsed = BocalStatusSchema.safeParse(raw);
    if (!parsed.success) return;
    const data = parsed.data;
    setBocal(data);
    setStatusErr(false);
    setStatusLine(data.mac ? `ESP-NOW · ${data.mac}` : 'Sincronizado');
    saraEngine.noteBocalStatus(data);
    refreshSaraState();
  };

  useQuery({
    queryKey: ['node', 'bocal', mode, bleConnected],
    queryFn: async () => {
      const res = await sendNodeCmd('bocal', 'status');
      applyBocal(res);
      return res;
    },
    enabled: mode !== 'ble' || bleConnected,
    refetchInterval: 4000,
    retry: false,
  });

  const runCmd = async (cmd: string) => {
    try {
      applyBocal(await sendNodeCmd('bocal', cmd));
    } catch (err) {
      setStatusErr(true);
      setStatusLine(err instanceof Error ? err.message : 'Erro no bocal');
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="header-top">
          <div>
            <div className="eyebrow">Iluminação</div>
            <h2 className="section-title">Lâmpada Inteligente</h2>
          </div>
          <span className={`badge ${bocal.on ? 'ok' : ''}`}>{bocal.on ? 'Acesa' : 'Apagada'}</span>
        </div>

        <div className="lamp-stage">
          <button
            type="button"
            className={`lamp-orb ${bocal.on ? 'on' : ''}`}
            aria-pressed={bocal.on}
            aria-label="Alternar lâmpada"
            onClick={() => void runCmd('toggle')}
          >
            <IconBulb width={36} height={36} />
            <span className="lamp-orb-state">{bocal.on ? 'ACESA' : 'APAGADA'}</span>
            <span className="lamp-orb-sub">
              {bocal.timerActive && bocal.remainingSec > 0
                ? formatMS(bocal.remainingSec)
                : 'Toque p/ alternar'}
            </span>
          </button>
        </div>

        <div className="grid-2">
          <button type="button" className="btn btn-success" onClick={() => void runCmd('on')}>
            Acender
          </button>
          <button type="button" className="btn btn-danger" onClick={() => void runCmd('off')}>
            Apagar
          </button>
        </div>

        <div className={`status-line ${statusErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
          {statusLine}
        </div>
      </section>

      <section className="card">
        <div className="header-top">
          <div>
            <div className="eyebrow">Temporizador</div>
            <h2 className="section-title">Apagar Automaticamente</h2>
          </div>
          {bocal.timerActive && (
            <button
              type="button"
              className="btn btn-danger btn-small"
              onClick={() => void runCmd('timer:0')}
            >
              Cancelar
            </button>
          )}
        </div>

        <div className="chip-row">
          {[
            ['1m', 60],
            ['5m', 300],
            ['15m', 900],
            ['30m', 1800],
            ['1h', 3600],
          ].map(([label, sec]) => (
            <button
              key={String(label)}
              type="button"
              className="preset-chip"
              onClick={() => void runCmd(`timer:${sec}`)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="var-row">
          <span className="var-label">Personalizado</span>
          <div className="time-inputs">
            <input
              type="number"
              min={1}
              value={customMin}
              aria-label="Minutos do timer da lâmpada"
              onChange={(e) => setCustomMin(Math.max(1, Number(e.target.value) || 1))}
            />
            <span>min</span>
            <button
              type="button"
              className="btn btn-primary btn-small"
              onClick={() => void runCmd(`timer:${customMin * 60}`)}
            >
              Ativar
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
