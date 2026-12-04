import type { BambuPreset, BuzzerSongMeta, NodeKey, SceneDefinition } from './schemas.js';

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

export const BAMBULAB_PRESETS: BambuPreset[] = [
  {
    id: 'bench',
    label: 'Teste bancada (10s / 5s / 5s / 10s)',
    values: [10, 5, 5, 10],
    hint: 'Teste rápido em bancada para validar a sequência completa do relé em segundos.',
  },
  {
    id: 'pla',
    label: 'PLA - Bambu Lab (1h / 5m / 2m / 5m)',
    values: [3600, 300, 120, 300],
    hint: 'Referência Bambu Lab para PLA (bico ~220 °C, mesa ~60 °C): 2 min para corte/recuo e estacionamento + 5 min de resfriamento até o hotend baixar de 50 °C.',
  },
  {
    id: 'petg',
    label: 'PETG - Bambu Lab (1h30 / 5m / 2m / 8m)',
    values: [5400, 300, 120, 480],
    hint: 'Referência Bambu Lab para PETG (bico ~250 °C, mesa ~75 °C): 2 min de finalização + 8 min de resfriamento para dissipar calor da mesa e do hotend.',
  },
  {
    id: 'abs',
    label: 'ABS/ASA - Bambu Lab (2h / 10m / 3m / 15m)',
    values: [7200, 600, 180, 900],
    hint: 'Referência Bambu Lab para ABS/ASA (bico ~270 °C, mesa ~100 °C): 3 min de finalização + 15 min de resfriamento gradual para preservar a ventoinha e reduzir choque térmico.',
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
    description: 'Acende a luz do bocal e inicia o ciclo PLA na tomada 3D.',
    steps: [
      { nodeKey: 'bocal', command: 'on' },
      { nodeKey: 'tomada', command: 'start:3600,300,120,300' },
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
