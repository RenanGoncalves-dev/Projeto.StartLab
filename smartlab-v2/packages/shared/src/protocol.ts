import type {
  BuzzerSongMeta,
  NodeKey,
  PrinterDurationPreset,
  SafePrinterCycle,
  SceneDefinition,
} from './schemas.js';

export const SMARTLAB_BLE = {
  serviceUuid: '4fafc201-1fb5-459e-8fcc-c5c9c331914b',
  rxCharUuid: 'beb5483e-36e1-4688-b7f5-ea07361b26a8',
  txCharUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
} as const;

export const CENTRAL_DEFAULTS = {
  bleName: 'SmartLab-Central',
  defaultHost: 'http://smartlab-central.local',
  apHost: 'http://192.168.4.1',
  defaultApiUrl: 'http://localhost:3333',
} as const;

export const NODE_ROLES: Record<NodeKey, { key: NodeKey; label: string; espNowRole: string; bleName: string }> = {
  tv: {
    key: 'tv',
    label: 'TV & Buzzer',
    espNowRole: 'tv_buzzer',
    bleName: 'SmartLab-TV',
  },
  tomada: {
    key: 'tomada',
    label: 'Tomada 3D',
    espNowRole: 'tomada_3d',
    bleName: 'SmartLab-Tomada',
  },
  bocal: {
    key: 'bocal',
    label: 'Bocal Lâmpada',
    espNowRole: 'bocal',
    bleName: 'SmartLab-Bocal',
  },
};

function formatCompactSec(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  if (sec < 60) return `${sec}s`;
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const remM = mins % 60;
  return remM > 0 ? `${h}h${remM}m` : `${h}h`;
}

/**
 * Calcula automaticamente margem de seguranca, finalizacao e resfriamento a partir do tempo de impressao.
 */
export function computeSafePrinterCycle(printSec: number): SafePrinterCycle {
  const safePrint = Math.max(10, Math.round(Number(printSec) || 10));
  if (safePrint <= 60) {
    const marginSec = 5;
    const postCalibSec = 5;
    const cooldownSec = 10;
    return {
      printSec: safePrint,
      marginSec,
      postCalibSec,
      cooldownSec,
      totalSec: safePrint + marginSec + postCalibSec + cooldownSec,
      summary: 'margem 5s + finalizacao 5s + resfriamento 10s',
    };
  }

  const marginSec = Math.min(900, Math.max(180, Math.round(safePrint * 0.1)));
  const postCalibSec = 120;
  const cooldownSec = safePrint <= 3600 ? 300 : safePrint <= 10800 ? 480 : 720;
  return {
    printSec: safePrint,
    marginSec,
    postCalibSec,
    cooldownSec,
    totalSec: safePrint + marginSec + postCalibSec + cooldownSec,
    summary: `margem ${formatCompactSec(marginSec)} + finalizacao ${formatCompactSec(postCalibSec)} + resfriamento ${formatCompactSec(cooldownSec)}`,
  };
}

export const PRINTER_DURATION_PRESETS: PrinterDurationPreset[] = [
  {
    id: 'bench',
    label: 'Teste rápido (10s)',
    printSec: 10,
    hint: 'Teste rápido em bancada: 10s de impressão + 20s de sequência segura automática.',
  },
  {
    id: '30m',
    label: '30 minutos',
    printSec: 1800,
    hint: 'Impressão curta: adiciona 3 min de margem, 2 min de finalização e 5 min de resfriamento.',
  },
  {
    id: '1h',
    label: '1 hora',
    printSec: 3600,
    hint: 'Impressão média: adiciona 6 min de margem (10%), 2 min de finalização e 5 min de resfriamento.',
  },
  {
    id: '2h',
    label: '2 horas',
    printSec: 7200,
    hint: 'Impressão longa: adiciona 12 min de margem (10%), 2 min de finalização e 8 min de resfriamento.',
  },
  {
    id: '4h',
    label: '4 horas',
    printSec: 14400,
    hint: 'Impressão estendida: adiciona 15 min de margem (teto), 2 min de finalização e 12 min de resfriamento.',
  },
];

export const BUZZER_SONGS: BuzzerSongMeta[] = [
  { id: 'evangelion', title: "A Cruel Angel's Thesis", subtitle: 'Neon Genesis Evangelion' },
  { id: 'rei_leao', title: 'Hoje à Noite na Grande Selva', subtitle: 'O Rei Leão' },
  { id: 'imperial', title: 'Marcha Imperial', subtitle: 'Star Wars' },
  { id: 'mario', title: 'Super Mario Bros', subtitle: 'Tema clássico' },
  { id: 'tetris', title: 'Tetris', subtitle: 'Korobeiniki' },
  { id: 'final_fantasy', title: 'Victory Fanfare', subtitle: 'Final Fantasy' },
  { id: 'song_of_time', title: 'Song of Time', subtitle: 'Zelda: Ocarina of Time' },
  { id: 'sarias_song', title: "Saria's Song", subtitle: 'Zelda: Lost Woods' },
  { id: 'zelda_lullaby', title: "Zelda's Lullaby", subtitle: 'Zelda: Ocarina of Time' },
  { id: 'song_of_storms', title: 'Song of Storms', subtitle: 'Zelda: Ocarina of Time' },
  { id: 'botw_opening', title: 'Breath of the Wild', subtitle: 'Tema de abertura' },
];

export const DEFAULT_SCENES: SceneDefinition[] = [
  {
    id: 'cinema',
    name: 'Modo Cinema',
    description: 'Apaga a luz do bocal e abre o YouTube na TV.',
    steps: [
      { nodeKey: 'bocal', command: 'off' },
      { nodeKey: 'tv', command: 'tv:youtube' },
    ],
  },
  {
    id: 'bancada',
    name: 'Modo Bancada 3D',
    description: 'Acende a luz do bocal e inicia um ciclo de 1h com margem segura automática na tomada 3D.',
    steps: [
      { nodeKey: 'bocal', command: 'on' },
      { nodeKey: 'tomada', command: 'start:3600,360,120,300' },
    ],
  },
  {
    id: 'desligar_tudo',
    name: 'Desligar Tudo',
    description: 'Para o buzzer, apaga o bocal e desliga a tomada 3D.',
    steps: [
      { nodeKey: 'tv', command: 'buzzer:stop' },
      { nodeKey: 'bocal', command: 'off' },
      { nodeKey: 'tomada', command: 'off' },
    ],
  },
];

export function inferNodeKeyFromRole(role?: string | null): NodeKey | null {
  if (role === 'tv_buzzer') return 'tv';
  if (role === 'tomada_3d') return 'tomada';
  if (role === 'bocal') return 'bocal';
  return null;
}

export function parseResilientJson(rawText: string): Record<string, unknown> {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { ok: false, message: 'Resposta vazia' };
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { ok: true, value: parsed };
  } catch {
    // Continua para tentativa de reparo em JSON truncado
  }

  if (trimmed.startsWith('{')) {
    let lastSafeComma = -1;
    let inString = false;
    let escaped = false;

    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString && ch === ',') {
        lastSafeComma = i;
      }
    }

    if (lastSafeComma > 0) {
      const candidate = trimmed.slice(0, lastSafeComma) + '}';
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // Segue para fallback
      }
    }
  }

  return { ok: false, message: 'Resposta JSON inválida', raw: trimmed };
}
