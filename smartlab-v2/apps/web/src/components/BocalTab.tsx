import { BocalStatusSchema, type BocalStatus } from '@smartlab/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSmartLab } from '../hooks/useSmartLab.js';

function formatMS(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function BocalTab() {
  const { sendNodeCmd, saraEngine, refreshSaraState, mode, bleConnected } = useSmartLab();
  const [bocal, setBocal] = useState<BocalStatus>({ on: false, timerActive: false, remainingSec: 0 });
  const [statusLine, setStatusLine] = useState('Aguardando leitura pela Central...');
  const [statusErr, setStatusErr] = useState(false);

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
    setStatusLine(`MAC ${data.mac || '-'} | IP ${data.ip || '-'}`);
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
    <section className="card">
      <div className="header-top">
        <h2 className="section-title">Bocal Inteligente</h2>
        <span className={`badge ${bocal.on ? 'ok' : 'off'}`}>
          {bocal.on ? 'Lâmpada: ACESA' : 'Lâmpada: APAGADA'}
        </span>
      </div>

      <div className={`status-line ${statusErr ? 'error' : 'ok'}`} role="status" aria-live="polite">
        {statusLine}
      </div>

      <div className="status-card">
        <div className="timer-big">
          {bocal.timerActive && bocal.remainingSec > 0 ? `Apaga em ${formatMS(bocal.remainingSec)}` : 'Timer desativado'}
        </div>
      </div>

      <button type="button" className="btn btn-primary" onClick={() => void runCmd('toggle')}>
        Alternar lâmpada
      </button>

      <div className="grid-2">
        <button type="button" className="btn btn-success" onClick={() => void runCmd('on')}>
          Acender
        </button>
        <button type="button" className="btn btn-danger" onClick={() => void runCmd('off')}>
          Apagar
        </button>
      </div>

      <div className="section-title">Timer para apagar</div>
      <div className="grid-4">
        <button type="button" className="btn btn-small" onClick={() => void runCmd('timer:10')}>
          10s
        </button>
        <button type="button" className="btn btn-small" onClick={() => void runCmd('timer:300')}>
          5 min
        </button>
        <button type="button" className="btn btn-small" onClick={() => void runCmd('timer:1800')}>
          30 min
        </button>
        <button type="button" className="btn btn-danger btn-small" onClick={() => void runCmd('timer:0')}>
          Cancelar
        </button>
      </div>
    </section>
  );
}
