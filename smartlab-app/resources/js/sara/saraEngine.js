import { BAMBULAB_PRESETS } from '../transports/protocol.js';

const STATE_STORAGE_KEY = 'smartlab_sara_state_v1';

const PRESET_MAP = Object.fromEntries(BAMBULAB_PRESETS.map((p) => [p.id, p]));

const SONG_MATCHERS = [
  { id: 'evangelion', title: "A Cruel Angel's Thesis", keywords: ['evangelion', 'cruel angel', 'eva', 'anime'] },
  { id: 'rei_leao', title: 'Hoje à Noite na Grande Selva', keywords: ['rei leao', 'grande selva', 'selva', 'leao'] },
  { id: 'imperial', title: 'Marcha Imperial', keywords: ['marcha imperial', 'imperial', 'star wars', 'darth vader', 'vader'] },
  { id: 'mario', title: 'Super Mario Bros', keywords: ['mario', 'super mario'] },
  { id: 'tetris', title: 'Tetris', keywords: ['tetris', 'korobeiniki'] },
  { id: 'final_fantasy', title: 'Victory Fanfare', keywords: ['final fantasy', 'vitoria', 'victory', 'fanfare'] },
  { id: 'song_of_time', title: 'Song of Time', keywords: ['song of time', 'musica do tempo', 'tempo'] },
  { id: 'sarias_song', title: "Saria's Song", keywords: ['saria', 'lost woods', 'floresta'] },
  { id: 'zelda_lullaby', title: "Zelda's Lullaby", keywords: ['lullaby', 'ninar'] },
  { id: 'song_of_storms', title: 'Song of Storms', keywords: ['storms', 'tempestade', 'tempestades'] },
  { id: 'botw_opening', title: 'Breath of the Wild', keywords: ['breath of the wild', 'botw', 'zelda'] },
];

const PT_NUMBERS = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4,
  cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  quinze: 15, vinte: 20, trinta: 30,
};

const RE_DIACRITICS = /[\u0300-\u036f]/g;
const RE_PUNCT = /[!?.,;:]+/g;
const RE_MULTI_SPACE = /\s+/g;
const RE_WAKE = /\b(?:(?:oi|ola|ei|e ai|hey|fala)\s+)?(sara|saara|sarah|zara)\b/;
const RE_SELF_SUBJECT = /\b(?:o que significa|significa o que|quem (?:e|eh) (?:a )?|quem criou (?:a )?|quem desenvolveu (?:a )?|quem fez (?:a )?|como funciona (?:a )?)\s*(sara|saara|sarah|zara)\b/;
const RE_POLITE_PREFIX = /^(?:por favor|pode|poderia|quero que voce|me faz um favor)\s+/i;
const RE_STEP_COUNT = /\b(\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\b/;
const RE_MIN_DURATION = /(\d+|um|uma|dois|duas|tres|quatro|cinco|dez|quinze|vinte|trinta)\s*(?:minuto|minutos|min)\b/;
const RE_SEC_DURATION = /(\d+|um|uma|dois|duas|tres|quatro|cinco|dez|quinze|vinte|trinta)\s*(?:segundo|segundos|seg|s)\b/;
const RE_YT_SEARCH = /\b(?:pesquis\w*|procur\w*|busc\w*)\s+(.+?)\s+(?:no|na)\s+youtube\b/;
const RE_SINGLE_QUESTION = /\b(?:quem (?:e|eh) (?:voce|(?:a )?sara)|quem voce (?:e|eh)|o que voce (?:e|eh|faz|pode fazer|sabe fazer|consegue fazer)|qual (?:(?:e|eh) )?(?:o )?seu nome|o que (?:e|eh|significa) (?:a )?sara|que dia (?:e|eh) hoje|qual (?:(?:e|eh) )?(?:a )?data|que hora (?:e|eh)|que horas sao|como voce funciona|quem (?:te criou|criou (?:a )?sara|fez voce|te desenvolveu))\b/;
const RE_COMPOUND_SPLIT = /\s+(?:e\s+depois|depois|e\s+entao|entao|e)\s+/;
const RE_STATUS_QUERY = /\b(?:status|como estao|resumo|ta ligada|esta ligada|ta tocando|esta tocando|ta acesa|esta acesa)\b/;
const RE_PING_QUERY = /^(?:voce esta ai|ta ai|responde|responda|me ouve)$/;
const RE_CAPABILITIES_QUERY = /\b(?:o que voce (?:(?:e|eh) )?capaz de fazer|o que voce (?:faz|pode fazer|sabe fazer|consegue fazer)|quais (?:sao )?(?:os )?(?:seus )?comandos|comandos voce aceita|me ajuda|preciso de ajuda|ajuda)\b/;
const RE_HOW_IT_WORKS_QUERY = /\b(?:como voce funciona|como funciona a sara|voce precisa de internet|voce usa internet|como voce controla)\b/;
const RE_CREATOR_QUERY = /\b(?:quem te criou|quem criou (?:a )?sara|quem fez voce|quem te desenvolveu|quem desenvolveu (?:a )?sara|de onde voce veio)\b/;
const RE_IDENTITY_QUERY = /\b(?:quem (?:e|eh) voce|quem voce (?:e|eh)|quem (?:e|eh) (?:a )?sara|qual (?:(?:e|eh) )?(?:o )?seu nome|como voce se chama|se apresent[ae]|o que (?:e|eh|significa) (?:a )?sara|o que voce (?:e|eh)(?!\s+capaz))\b/;
const RE_TIME_QUERY = /\b(?:que horas sao|que hora (?:e|eh)|qual (?:a )?hora|me diz as horas|me fala as horas|horas sao)\b/;
const RE_DATE_QUERY = /\b(?:que dia (?:e|eh) hoje|qual (?:(?:e|eh) )?(?:a )?data(?: de hoje)?|qual (?:o )?dia de hoje|em que mes estamos|que mes estamos)\b/;
const RE_GREETING = /\b(?:bom dia|boa tarde|boa noite|tudo bem|como voce esta|como vai)\b/;
const RE_THANKS = /\b(?:muito )?(?:obrigado|obrigada|valeu|agradecido|agradecida|agradeco)\b/;
const RE_GOODBYE = /\b(?:tchau|ate logo|ate mais|falou|adeus)\b/;
const RE_BUZZER_WORDS = /\b(buzzer|musica|tocar|toca|toque|som)\b/;
const RE_STOP_WORDS = /\b(para|parar|pare|silenciar|desligar|desliga|stop)\b/;
const RE_PLAY_VERBS = /\b(toca|tocar|toque|coloca|coloque|poe|reproduz|buzzer|musica)\b/;
const RE_OTHER_NODES = /\b(tv|televisao|impressora|tomada|luz|lampada|bocal)\b/;
const RE_PRINTER_WORDS = /\b(impressora|tomada|impressao|bambu|3d)\b/;
const RE_PRINTER_PRESETS = /\b(pla|petg|abs|asa|resfriamento|pos calibracao|bancada)\b/;
const RE_PRINTER_START = /\b(inicia|iniciar|inicie|comeca|comecar|imprim|ciclo|preset)\b/;
const RE_PRINTER_NEXT = /\b(avanca|avancar|proxima|pular|esfriar|resfriar|resfriamento|pos calibracao|finalizar etapa)\b/;
const RE_PRINTER_ADD = /\b(adicion|soma|mais tempo|aumenta\w* tempo)\b/;
const RE_LAMP_WORDS = /\b(luz|luzes|lampada|bocal|iluminacao)\b/;
const RE_TIMER_HINT = /\b(timer|temporizador|em \d+|daqui a|daqui)\b/;
const RE_TIME_UNIT = /\b(minuto|minutos|min|segundo|segundos|seg)\b/;
const RE_OFF_VERBS = /\b(desliga|desligar|desligue|apaga|apagar|apague|corta|desativa)\b/;
const RE_ON_VERBS = /\b(liga|ligar|ligue|ativa|ativar|acende|acender|acenda|ilumina)\b/;
const RE_TV_WORDS = /\b(tv|televisao)\b/;
const RE_HOME_APP = /\b(tela inicial|inicio|home|smart tv)\b/;
const RE_VOL_UP = /\b(aumenta|aumentar|aumente|subir|sobe|mais)\b/;
const RE_VOL_DOWN = /\b(abaixa|abaixar|abaixe|diminui|diminuir|baixa|baixar|menos)\b/;
const RE_VOL_WORDS = /\b(volume|som)\b/;
const RE_MUTE = /\b(mudo|mutar|silenciar tv|tirar o som|tirar som)\b/;
const RE_CH_UP = /\b(proximo canal|canal acima|mudar de canal|sobe canal)\b/;
const RE_CH_DOWN = /\b(canal anterior|canal abaixo|desce canal)\b/;
const RE_SOURCE = /\b(hdmi|entrada|source|fonte)\b/;
const RE_BACK = /\b(voltar|volta)\b/;
const RE_BACK_SCOPE = /\b(tv|menu|tela)\b/;
const RE_PLAY_PAUSE = /\b(pausar|pause|pausa|continuar|play)\b/;

const PING_PHRASES = new Set([
  '', 'oi', 'ola', 'ei', 'voce esta ai', 'ta ai', 'responde', 'responda', 'me ouve',
]);

const PT_WEEKDAYS = [
  'domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado',
];

const PT_MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

function formatPtTime(date) {
  const h = date.getHours();
  const m = date.getMinutes();
  if (h === 0 && m === 0) return 'Agora é meia-noite.';
  if (h === 12 && m === 0) return 'Agora é meio-dia.';
  if (m === 0) {
    return h === 1 ? 'Agora é 1 hora em ponto.' : `Agora são ${h} horas em ponto.`;
  }
  let hourPart;
  if (h === 0) hourPart = 'Agora é meia-noite';
  else if (h === 1) hourPart = 'Agora é 1 hora';
  else hourPart = `Agora são ${h} horas`;
  const minPart = m === 1 ? '1 minuto' : `${m} minutos`;
  return `${hourPart} e ${minPart}.`;
}

function formatPtDate(date) {
  const weekday = PT_WEEKDAYS[date.getDay()];
  const day = date.getDate();
  const month = PT_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `Hoje é ${weekday}, ${day} de ${month} de ${year}.`;
}

function isPrinterCycleActive(stateCode) {
  return stateCode === 'PRINTING' || stateCode === 'POST_CALIBRATION' || stateCode === 'COOLDOWN';
}

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
}

function defaultState() {
  return {
    tv: {
      powerOn: false,
      currentApp: 'none',
      muted: false,
      bootDelayMs: 5000,
    },
    buzzer: {
      playing: false,
      id: '',
      title: '',
    },
    tomada: {
      on: false,
      state: 'OFF',
      stateLabel: 'Desligada',
    },
    bocal: {
      on: false,
      timerActive: false,
      remainingSec: 0,
    },
  };
}

export function normalizePt(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(RE_DIACRITICS, '')
    .replace(RE_PUNCT, ' ')
    .replace(RE_MULTI_SPACE, ' ')
    .trim();
}

export function extractWakeAndCommand(rawText, requireWakeWord = true) {
  const norm = normalizePt(rawText);
  if (!norm) {
    return { triggered: false, wakeOnly: false, command: '' };
  }

  const match = norm.match(RE_WAKE);

  if (requireWakeWord && !match) {
    return { triggered: false, wakeOnly: false, command: '' };
  }

  let command = norm;
  const selfSubjectMatch = norm.match(RE_SELF_SUBJECT);
  const wakeIsInsideSelfSubject = Boolean(
    match &&
    selfSubjectMatch &&
    typeof match.index === 'number' &&
    typeof selfSubjectMatch.index === 'number' &&
    match.index >= selfSubjectMatch.index &&
    match.index + match[0].length <= selfSubjectMatch.index + selfSubjectMatch[0].length
  );

  if (match && typeof match.index === 'number' && !wakeIsInsideSelfSubject) {
    const before = norm.slice(0, match.index).trim();
    const after = norm.slice(match.index + match[0].length).trim();
    command = `${before} ${after}`.replace(RE_MULTI_SPACE, ' ').trim();
  }

  command = command.replace(RE_POLITE_PREFIX, '').trim();

  if (PING_PHRASES.has(command)) {
    return { triggered: true, wakeOnly: true, command: '' };
  }

  return { triggered: true, wakeOnly: false, command };
}

function parseStepCount(clause, fallback = 2) {
  const m = clause.match(RE_STEP_COUNT);
  if (!m) return fallback;
  const val = Number(m[1]) || PT_NUMBERS[m[1]] || fallback;
  return Math.max(1, Math.min(10, val));
}

function parseDurationSec(clause, defaultSec = 300) {
  const minMatch = clause.match(RE_MIN_DURATION);
  if (minMatch) {
    const val = Number(minMatch[1]) || PT_NUMBERS[minMatch[1]] || 1;
    return Math.max(1, Math.round(val * 60));
  }
  const secMatch = clause.match(RE_SEC_DURATION);
  if (secMatch) {
    const val = Number(secMatch[1]) || PT_NUMBERS[secMatch[1]] || 10;
    return Math.max(1, Math.round(val));
  }
  return defaultSec;
}

function matchSong(clause) {
  for (const song of SONG_MATCHERS) {
    if (song.keywords.some((kw) => clause.includes(kw))) {
      return song;
    }
  }
  return null;
}

function splitCompoundClauses(commandText) {
  const raw = String(commandText || '').replace(/\s+é\s+/gi, ' __verb_e__ ');
  const norm = normalizePt(raw);
  if (!norm) return [];

  // Protege busca do YouTube e perguntas com o verbo "e" contra quebra no meio da frase
  const hasExplicitChain = norm.includes(' depois ') || norm.includes(' e entao ');
  const ytSearchMatch = norm.match(RE_YT_SEARCH);
  if ((ytSearchMatch || RE_SINGLE_QUESTION.test(norm)) && !hasExplicitChain) {
    return [norm.replace(/__verb_e__/g, 'e')];
  }

  return norm
    .split(RE_COMPOUND_SPLIT)
    .map((s) => s.replace(/__verb_e__/g, 'e').trim())
    .filter(Boolean);
}

function parseSingleClause(clause) {
  if (!clause) return [];

  if (RE_STATUS_QUERY.test(clause)) {
    return [{ type: 'sara_status' }];
  }
  if (RE_PING_QUERY.test(clause)) {
    return [{ type: 'sara_ping' }];
  }
  if (RE_CAPABILITIES_QUERY.test(clause)) {
    return [{ type: 'sara_capabilities' }];
  }
  if (RE_HOW_IT_WORKS_QUERY.test(clause)) {
    return [{ type: 'sara_how_it_works' }];
  }
  if (RE_CREATOR_QUERY.test(clause)) {
    return [{ type: 'sara_creator' }];
  }
  if (RE_IDENTITY_QUERY.test(clause)) {
    return [{ type: 'sara_identity' }];
  }
  if (RE_TIME_QUERY.test(clause)) {
    return [{ type: 'sara_time' }];
  }
  if (RE_DATE_QUERY.test(clause)) {
    return [{ type: 'sara_date' }];
  }
  if (RE_GREETING.test(clause)) {
    let period = 'general';
    if (clause.includes('bom dia')) period = 'morning';
    else if (clause.includes('boa tarde')) period = 'afternoon';
    else if (clause.includes('boa noite')) period = 'night';
    return [{ type: 'sara_greeting', period }];
  }
  if (RE_THANKS.test(clause)) {
    return [{ type: 'sara_thanks' }];
  }
  if (RE_GOODBYE.test(clause)) {
    return [{ type: 'sara_goodbye' }];
  }

  const ytSearch = clause.match(RE_YT_SEARCH);
  if (ytSearch && ytSearch[1]) {
    return [{ type: 'tv_youtube_search', query: ytSearch[1].trim() }];
  }

  const song = matchSong(clause);
  const mentionsBuzzer = RE_BUZZER_WORDS.test(clause);
  if (RE_STOP_WORDS.test(clause) && (mentionsBuzzer || song)) {
    return [{ type: 'buzzer_stop' }];
  }
  if (song && RE_PLAY_VERBS.test(clause)) {
    return [{ type: 'buzzer_play', songId: song.id, title: song.title }];
  }
  if (song && !RE_OTHER_NODES.test(clause)) {
    return [{ type: 'buzzer_play', songId: song.id, title: song.title }];
  }

  if (RE_PRINTER_WORDS.test(clause) || RE_PRINTER_PRESETS.test(clause)) {
    if (RE_PRINTER_START.test(clause)) {
      let presetId = 'pla';
      if (clause.includes('petg')) presetId = 'petg';
      else if (clause.includes('abs') || clause.includes('asa')) presetId = 'abs';
      else if (clause.includes('bancada') || clause.includes('teste')) presetId = 'bench';
      return [{ type: 'tomada_start', presetId }];
    }
    if (RE_PRINTER_NEXT.test(clause)) {
      return [{ type: 'tomada_next' }];
    }
    if (RE_PRINTER_ADD.test(clause)) {
      const sec = parseDurationSec(clause, 15);
      return [{ type: 'tomada_add', sec }];
    }
    if (RE_OFF_VERBS.test(clause)) {
      return [{ type: 'tomada_off' }];
    }
    if (RE_ON_VERBS.test(clause)) {
      return [{ type: 'tomada_on' }];
    }
  }

  if (RE_LAMP_WORDS.test(clause)) {
    if (RE_TIMER_HINT.test(clause) && RE_TIME_UNIT.test(clause)) {
      const sec = parseDurationSec(clause, 300);
      return [{ type: 'bocal_timer', sec }];
    }
    if (RE_OFF_VERBS.test(clause)) {
      return [{ type: 'bocal_off' }];
    }
    if (RE_ON_VERBS.test(clause)) {
      return [{ type: 'bocal_on' }];
    }
  }

  const intents = [];
  const hasTvWord = RE_TV_WORDS.test(clause);
  if (RE_OFF_VERBS.test(clause) && hasTvWord) {
    intents.push({ type: 'tv_off' });
    return intents;
  }
  if (RE_ON_VERBS.test(clause) && hasTvWord) {
    intents.push({ type: 'tv_on' });
  }

  if (clause.includes('youtube')) {
    intents.push({ type: 'tv_app', app: 'youtube', label: 'YouTube' });
  } else if (clause.includes('netflix')) {
    intents.push({ type: 'tv_app', app: 'netflix', label: 'Netflix' });
  } else if (clause.includes('prime') || clause.includes('amazon')) {
    intents.push({ type: 'tv_app', app: 'prime', label: 'Prime Video' });
  } else if (RE_HOME_APP.test(clause)) {
    intents.push({ type: 'tv_app', app: 'home', label: 'tela inicial' });
  }

  if (RE_VOL_UP.test(clause) && RE_VOL_WORDS.test(clause)) {
    intents.push({ type: 'tv_vol_up', steps: parseStepCount(clause, 2) });
  } else if (RE_VOL_DOWN.test(clause) && RE_VOL_WORDS.test(clause)) {
    intents.push({ type: 'tv_vol_down', steps: parseStepCount(clause, 2) });
  } else if (RE_MUTE.test(clause)) {
    intents.push({ type: 'tv_mute' });
  } else if (RE_CH_UP.test(clause)) {
    intents.push({ type: 'tv_ch_up' });
  } else if (RE_CH_DOWN.test(clause)) {
    intents.push({ type: 'tv_ch_down' });
  } else if (RE_SOURCE.test(clause)) {
    intents.push({ type: 'tv_source' });
  } else if (RE_BACK.test(clause) && RE_BACK_SCOPE.test(clause)) {
    intents.push({ type: 'tv_back' });
  } else if (RE_PLAY_PAUSE.test(clause) && !mentionsBuzzer) {
    intents.push({ type: 'tv_play_pause' });
  }

  return intents;
}

export function parseCompoundIntents(commandText) {
  const clauses = splitCompoundClauses(commandText);
  const all = [];
  for (const clause of clauses) {
    all.push(...parseSingleClause(clause));
  }
  return all;
}

export class SaraEngine {
  constructor({ client, storage = null, delayFn = null, nowFn = null } = {}) {
    this.client = client;
    this.storage = storage || (typeof localStorage !== 'undefined' ? localStorage : createMemoryStorage());
    this.delay = delayFn || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = nowFn || (() => new Date());
    this.state = this.loadState();
  }

  loadState() {
    const base = defaultState();
    try {
      const raw = this.storage.getItem(STATE_STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      return {
        tv: { ...base.tv, ...(parsed.tv || {}) },
        buzzer: { ...base.buzzer, ...(parsed.buzzer || {}) },
        tomada: { ...base.tomada, ...(parsed.tomada || {}) },
        bocal: { ...base.bocal, ...(parsed.bocal || {}) },
      };
    } catch {
      return base;
    }
  }

  saveState() {
    try {
      this.storage.setItem(STATE_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignora erro de quota
    }
  }

  noteManualTvCommand(btn) {
    const cmd = String(btn || '').toLowerCase();
    if (cmd === 'power') {
      this.state.tv.powerOn = !this.state.tv.powerOn;
      if (!this.state.tv.powerOn) this.state.tv.currentApp = 'none';
    } else if (['youtube', 'netflix', 'prime', 'home'].includes(cmd)) {
      this.state.tv.powerOn = true;
      this.state.tv.currentApp = cmd;
    } else if (cmd === 'mute') {
      this.state.tv.powerOn = true;
      this.state.tv.muted = !this.state.tv.muted;
    }
    this.saveState();
  }

  setTvPowerManual(powerOn) {
    this.state.tv.powerOn = Boolean(powerOn);
    if (!this.state.tv.powerOn) {
      this.state.tv.currentApp = 'none';
    }
    this.saveState();
  }

  noteBuzzerStatus(data) {
    if (!data) return;
    this.state.buzzer = {
      playing: Boolean(data.playing),
      id: data.id || '',
      title: data.title || '',
    };
    this.saveState();
  }

  noteTomadaStatus(data) {
    if (!data) return;
    this.state.tomada = {
      on: Boolean(data.on),
      state: data.state || (data.on ? 'MANUAL_ON' : 'OFF'),
      stateLabel: data.stateLabel || (data.on ? 'Ligada' : 'Desligada'),
    };
    this.saveState();
  }

  noteBocalStatus(data) {
    if (!data) return;
    this.state.bocal = {
      on: Boolean(data.on),
      timerActive: Boolean(data.timerActive),
      remainingSec: Number(data.remainingSec) || 0,
    };
    this.saveState();
  }

  async syncNodeViaBle(nodeKey) {
    if (nodeKey === 'buzzer') {
      const data = await this.client.sendViaBle('tv', 'buzzer:status');
      this.noteBuzzerStatus(data);
      return this.state.buzzer;
    }
    if (nodeKey === 'tomada') {
      const data = await this.client.sendViaBle('tomada', 'status');
      this.noteTomadaStatus(data);
      return this.state.tomada;
    }
    if (nodeKey === 'bocal') {
      const data = await this.client.sendViaBle('bocal', 'status');
      this.noteBocalStatus(data);
      return this.state.bocal;
    }
    return null;
  }

  async ensureTvOn(ctx, onProgress) {
    if (this.state.tv.powerOn) {
      return false;
    }
    if (onProgress) {
      onProgress('A TV estava desligada. Ligando a TV via Bluetooth primeiro...');
    }
    await this.client.sendViaBle('tv', 'tv:power');
    this.state.tv.powerOn = true;
    this.saveState();
    ctx.tvBootedThisRun = true;
    await this.delay(this.state.tv.bootDelayMs);
    return true;
  }

  async ensureTvReady(ctx, onProgress) {
    const turnedOnNow = await this.ensureTvOn(ctx, onProgress);
    if (!turnedOnNow && ctx.tvNeedsBootWait) {
      if (onProgress) onProgress('Aguardando a TV inicializar...');
      await this.delay(this.state.tv.bootDelayMs);
      ctx.tvNeedsBootWait = false;
    }
    return turnedOnNow;
  }

  buildStatusSummary() {
    const tvTxt = this.state.tv.powerOn
      ? `TV ligada${this.state.tv.currentApp !== 'none' ? ` no ${this.state.tv.currentApp}` : ''}`
      : 'TV desligada';
    const buzzerTxt = this.state.buzzer.playing
      ? `buzzer tocando ${this.state.buzzer.title || this.state.buzzer.id}`
      : 'buzzer parado';
    const tomadaTxt = this.state.tomada.on
      ? `impressora 3D ligada em ${this.state.tomada.stateLabel || this.state.tomada.state}`
      : 'impressora 3D desligada';
    const bocalTxt = this.state.bocal.on ? 'luz acesa' : 'luz apagada';
    return `Estado atual: ${tvTxt}, ${buzzerTxt}, ${tomadaTxt} e ${bocalTxt}.`;
  }

  async executeIntent(intent, ctx, onProgress) {
    switch (intent.type) {
      case 'sara_ping':
        return 'Oi! Estou online e pronta para controlar por Bluetooth.';

      case 'sara_identity':
        return 'Eu sou a SARA, sistema de automação residencial assistivo.';

      case 'sara_capabilities':
        return 'Posso controlar a TV Philips, tocar músicas no buzzer, gerenciar a tomada da impressora 3D e controlar a luz do bocal pelo Bluetooth. Também respondo a hora, a data e o status dos dispositivos.';

      case 'sara_how_it_works':
        return 'Uso a internet do celular para entender a sua fala e envio os comandos localmente por Bluetooth e ESP-NOW para as placas do SmartLab.';

      case 'sara_creator':
        return 'Fui desenvolvida no projeto SmartLab para automação residencial e de bancada por voz.';

      case 'sara_time':
        return formatPtTime(this.now());

      case 'sara_date':
        return formatPtDate(this.now());

      case 'sara_greeting': {
        const greetings = {
          morning: 'Bom dia! Como posso ajudar?',
          afternoon: 'Boa tarde! Como posso ajudar?',
          night: 'Boa noite! Como posso ajudar?',
          general: 'Tudo ótimo por aqui! Pronta para ajudar no que precisar.',
        };
        return greetings[intent.period] || greetings.general;
      }

      case 'sara_thanks':
        return 'De nada! Se precisar de mais alguma coisa, é só chamar.';

      case 'sara_goodbye':
        return 'Até logo! Continuo por aqui quando precisar.';

      case 'sara_status': {
        await this.syncNodeViaBle('buzzer').catch(() => {});
        await this.syncNodeViaBle('tomada').catch(() => {});
        await this.syncNodeViaBle('bocal').catch(() => {});
        return this.buildStatusSummary();
      }

      case 'tv_on': {
        if (this.state.tv.powerOn) {
          return 'A TV já está ligada.';
        }
        await this.client.sendViaBle('tv', 'tv:power');
        this.state.tv.powerOn = true;
        this.saveState();
        ctx.tvNeedsBootWait = true;
        return 'Liguei a TV.';
      }

      case 'tv_off': {
        if (!this.state.tv.powerOn) {
          return 'A TV já está desligada.';
        }
        await this.client.sendViaBle('tv', 'tv:power');
        this.state.tv.powerOn = false;
        this.state.tv.currentApp = 'none';
        this.saveState();
        return 'Desliguei a TV.';
      }

      case 'tv_app': {
        const turnedOnNow = await this.ensureTvReady(ctx, onProgress);
        await this.client.sendViaBle('tv', `tv:${intent.app}`);
        this.state.tv.currentApp = intent.app;
        this.saveState();
        return turnedOnNow
          ? `Liguei a TV e abri o ${intent.label}.`
          : `Abri o ${intent.label} na TV.`;
      }

      case 'tv_youtube_search': {
        await this.ensureTvReady(ctx, onProgress);
        if (this.state.tv.currentApp !== 'youtube') {
          await this.client.sendViaBle('tv', 'tv:youtube');
          this.state.tv.currentApp = 'youtube';
          this.saveState();
          await this.delay(2500);
        }
        await this.client.sendViaBle('tv', `tv:type:180:${intent.query}`);
        return `Pesquisei ${intent.query} no YouTube.`;
      }

      case 'tv_vol_up':
      case 'tv_vol_down': {
        await this.ensureTvReady(ctx, onProgress);
        const cmd = intent.type === 'tv_vol_up' ? 'tv:vol_up' : 'tv:vol_down';
        for (let i = 0; i < intent.steps; i++) {
          await this.client.sendViaBle('tv', cmd);
          if (i + 1 < intent.steps) await this.delay(140);
        }
        const unit = intent.steps === 1 ? 'nível' : 'níveis';
        return intent.type === 'tv_vol_up'
          ? `Aumentei o volume da TV em ${intent.steps} ${unit}.`
          : `Abaixei o volume da TV em ${intent.steps} ${unit}.`;
      }

      case 'tv_mute':
      case 'tv_ch_up':
      case 'tv_ch_down':
      case 'tv_source':
      case 'tv_back':
      case 'tv_play_pause': {
        await this.ensureTvReady(ctx, onProgress);
        const map = {
          tv_mute: ['tv:mute', 'Alternei o mudo da TV.'],
          tv_ch_up: ['tv:ch_up', 'Avancei o canal da TV.'],
          tv_ch_down: ['tv:ch_down', 'Voltei o canal da TV.'],
          tv_source: ['tv:source', 'Abri as entradas da TV.'],
          tv_back: ['tv:back', 'Voltei na tela da TV.'],
          tv_play_pause: ['tv:pause', 'Enviei pause na TV.'],
        };
        const [bleCmd, msg] = map[intent.type];
        await this.client.sendViaBle('tv', bleCmd);
        if (intent.type === 'tv_mute') {
          this.state.tv.muted = !this.state.tv.muted;
          this.saveState();
        }
        return msg;
      }

      case 'buzzer_play': {
        const st = await this.syncNodeViaBle('buzzer');
        if (st.playing && st.id === intent.songId) {
          return `${st.title || intent.title} já está tocando no buzzer.`;
        }
        if (st.playing) {
          await this.client.sendViaBle('tv', 'buzzer:stop');
          await this.delay(120);
        }
        const res = await this.client.sendViaBle('tv', `buzzer:play:${intent.songId}`);
        this.noteBuzzerStatus(res);
        return `Tocando ${res?.title || intent.title} no buzzer.`;
      }

      case 'buzzer_stop': {
        const st = await this.syncNodeViaBle('buzzer');
        if (!st.playing) {
          return 'O buzzer já está parado.';
        }
        const res = await this.client.sendViaBle('tv', 'buzzer:stop');
        this.noteBuzzerStatus(res);
        return 'Parei a música do buzzer.';
      }

      case 'tomada_on': {
        const st = await this.syncNodeViaBle('tomada');
        if (st.on) {
          return `A tomada da impressora 3D já está ligada em ${st.stateLabel || st.state}.`;
        }
        const res = await this.client.sendViaBle('tomada', 'on');
        this.noteTomadaStatus(res);
        return 'Liguei a tomada da impressora 3D.';
      }

      case 'tomada_off': {
        const st = await this.syncNodeViaBle('tomada');
        if (!st.on && (st.state === 'OFF' || st.state === 'FINISHED')) {
          return 'A impressora 3D já está desligada.';
        }
        const res = await this.client.sendViaBle('tomada', 'off');
        this.noteTomadaStatus(res);
        return 'Desliguei a tomada da impressora 3D.';
      }

      case 'tomada_start': {
        const st = await this.syncNodeViaBle('tomada');
        if (isPrinterCycleActive(st.state)) {
          return `A impressora já tem um ciclo ativo em ${st.stateLabel || st.state}. Não sobrescrevi o timer.`;
        }
        const preset = PRESET_MAP[intent.presetId] || PRESET_MAP.pla;
        const [p, m, pc, c] = preset.values;
        const res = await this.client.sendViaBle('tomada', `start:${p},${m},${pc},${c}`);
        this.noteTomadaStatus(res);
        return `Iniciei o ciclo ${preset.label.split(' - ')[0]} na impressora 3D.`;
      }

      case 'tomada_next': {
        const st = await this.syncNodeViaBle('tomada');
        if (!isPrinterCycleActive(st.state)) {
          return 'A impressora não está em um ciclo ativo para avançar de etapa.';
        }
        const res = await this.client.sendViaBle('tomada', 'next');
        this.noteTomadaStatus(res);
        return `Avancei a impressora para ${res?.stateLabel || res?.state || 'a próxima etapa'}.`;
      }

      case 'tomada_add': {
        const st = await this.syncNodeViaBle('tomada');
        if (!isPrinterCycleActive(st.state)) {
          return 'Não há timer ativo na impressora para adicionar tempo.';
        }
        const res = await this.client.sendViaBle('tomada', `add:${intent.sec}`);
        this.noteTomadaStatus(res);
        const unit = intent.sec === 1 ? 'segundo' : 'segundos';
        return `Adicionei ${intent.sec} ${unit} ao timer da impressora.`;
      }

      case 'bocal_on': {
        const st = await this.syncNodeViaBle('bocal');
        if (st.on) {
          return 'A luz do bocal já está acesa.';
        }
        const res = await this.client.sendViaBle('bocal', 'on');
        this.noteBocalStatus(res);
        return 'Acendi a luz.';
      }

      case 'bocal_off': {
        const st = await this.syncNodeViaBle('bocal');
        if (!st.on) {
          return 'A luz do bocal já está apagada.';
        }
        const res = await this.client.sendViaBle('bocal', 'off');
        this.noteBocalStatus(res);
        return 'Apaguei a luz.';
      }

      case 'bocal_timer': {
        const st = await this.syncNodeViaBle('bocal');
        const wasOff = !st.on;
        const res = await this.client.sendViaBle('bocal', `timer:${intent.sec}`);
        this.noteBocalStatus(res);
        let label;
        if (intent.sec >= 60) {
          const mins = Math.round(intent.sec / 60);
          label = `${mins} ${mins === 1 ? 'minuto' : 'minutos'}`;
        } else {
          label = `${intent.sec} ${intent.sec === 1 ? 'segundo' : 'segundos'}`;
        }
        return wasOff
          ? `Acendi a luz com timer para apagar em ${label}.`
          : `Ajustei o timer da luz para ${label}.`;
      }

      default:
        return '';
    }
  }

  async executeTranscript(rawText, { requireWakeWord = true, onProgress = null, onUiSync = null } = {}) {
    const parsed = extractWakeAndCommand(rawText, requireWakeWord);
    if (!parsed.triggered) {
      return { handled: false, wakeOnly: false, spokenReply: '', steps: [] };
    }

    if (parsed.wakeOnly) {
      return {
        handled: true,
        wakeOnly: true,
        spokenReply: 'Oi! Pode falar o comando para a SARA.',
        steps: [],
      };
    }

    const intents = parseCompoundIntents(parsed.command);
    if (intents.length === 0) {
      return {
        handled: true,
        wakeOnly: false,
        spokenReply: 'Não entendi o comando. Tente dizer, por exemplo: SARA, ligue a TV e coloque no YouTube.',
        steps: [],
      };
    }

    const replies = [];
    const ctx = { tvNeedsBootWait: false, tvBootedThisRun: false };

    for (const intent of intents) {
      try {
        const reply = await this.executeIntent(intent, ctx, onProgress);
        if (reply) replies.push(reply);
      } catch (err) {
        replies.push(err?.message || 'Falha ao enviar comando via Bluetooth.');
        break;
      }
    }

    if (onUiSync) {
      onUiSync(this.state);
    }

    return {
      handled: true,
      wakeOnly: false,
      spokenReply: replies.join(' '),
      steps: replies,
    };
  }
}
