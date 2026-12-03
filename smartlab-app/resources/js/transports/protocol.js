export const SMARTLAB_BLE = {
  serviceUuid: '4fafc201-1fb5-459e-8fcc-c5c9c331914b',
  rxCharUuid: 'beb5483e-36e1-4688-b7f5-ea07361b26a8',
  txCharUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
};

export const NODE_DEFAULTS = {
  tv: {
    key: 'tv',
    label: 'TV & Buzzer',
    bleName: 'SmartLab-TV',
    role: 'tv_buzzer',
    defaultHost: 'http://philips-tv.local',
  },
  tomada: {
    key: 'tomada',
    label: 'Tomada 3D',
    bleName: 'SmartLab-Tomada',
    role: 'tomada_3d',
    defaultHost: 'http://tomada.local',
  },
  bocal: {
    key: 'bocal',
    label: 'Bocal',
    bleName: 'SmartLab-Bocal',
    role: 'bocal',
    defaultHost: 'http://bocal.local',
  },
};

export const BAMBULAB_PRESETS = [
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

export function inferNodeKeyFromName(name) {
  const lower = String(name || '').toLowerCase();
  if (lower.includes('tomada')) return 'tomada';
  if (lower.includes('bocal')) return 'bocal';
  if (lower.includes('tv') || lower.includes('philips')) return 'tv';
  return null;
}

export function inferNodeKeyFromRole(role) {
  if (role === 'tv_buzzer') return 'tv';
  if (role === 'tomada_3d') return 'tomada';
  if (role === 'bocal') return 'bocal';
  return null;
}
