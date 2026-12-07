import { BUZZER_SONGS, computeSafePrinterCycle } from './protocol.js';
import type { BocalStatus, BuzzerStatus, NodeKey, TomadaStatus, TvStatus } from './schemas.js';
import {
  SaraBrain,
  type SaraBrainAction,
  type SaraBrainDiagnostic,
  type SaraBrainIntentInfo,
} from './brain/saraBrain.mjs';

const STATE_STORAGE_KEY = 'smartlab_sara_v2_state';
const LEARNED_PHRASES_KEY = 'smartlab_sara_v2_learned_phrases';

const SONG_KEYWORDS: Record<string, string[]> = {
  evangelion: ['evangelion', 'cruel angel', 'eva', 'anime'],
  rei_leao: ['rei leao', 'grande selva', 'selva', 'leao'],
  imperial: ['marcha imperial', 'imperial', 'star wars', 'darth vader', 'vader'],
  mario: ['mario', 'super mario'],
  tetris: ['tetris', 'korobeiniki'],
  final_fantasy: ['final fantasy', 'vitoria', 'victory', 'fanfare'],
  song_of_time: ['song of time', 'musica do tempo', 'tempo'],
  sarias_song: ['saria', 'lost woods', 'floresta'],
  zelda_lullaby: ['lullaby', 'ninar'],
  song_of_storms: ['storms', 'tempestade', 'tempestades'],
  botw_opening: ['breath of the wild', 'botw', 'zelda'],
};

const SONG_MATCHERS = BUZZER_SONGS.map((s) => ({
  id: s.id,
  title: s.title,
  keywords: SONG_KEYWORDS[s.id] ?? [s.id],
}));

const PT_NUMBERS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4,
  cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  quinze: 15, vinte: 20, trinta: 30,
};

const PT_WEEKDAYS = [
  'domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado',
];

const PT_MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

const RE_DIACRITICS = /[\u0300-\u036f]/g;
const RE_PUNCT = /[!?.,;:]+/g;
const RE_MULTI_SPACE = /\s+/g;
const RE_WAKE = /\b(?:(?:oi|ola|ei|e ai|hey|fala)\s+)?(sara|saara|sarah|zara)\b/;
const RE_SELF_SUBJECT = /\b(?:o que significa|significa o que|quem (?:e|eh) (?:a )?|quem criou (?:a )?|quem desenvolveu (?:a )?|quem fez (?:a )?|como funciona (?:a )?)\s*(sara|saara|sarah|zara)\b/;
const RE_POLITE_PREFIX = /^(?:por favor|pode|poderia|quero que voce|me faz um favor)\s+/i;
const RE_STEP_COUNT = /\b(\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\b/;
const RE_HOUR_DURATION = /(\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s*(?:hora|horas|h)\b/;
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
const RE_SCENE_CINEMA = /\b(?:modo cinema|cena cinema|ativa\w* cinema)\b/;
const RE_SCENE_BANCADA = /\b(?:modo bancada|cena bancada|ativa\w* bancada)\b/;
const RE_SCENE_OFF_ALL = /\b(?:desliga\w* tudo|apaga\w* tudo|modo dormir|encerrar tudo)\b/;
const RE_BUZZER_WORDS = /\b(buzzer|musica|tocar|toca|toque|som)\b/;
const RE_STOP_WORDS = /\b(para|parar|pare|silenciar|desligar|desliga|stop)\b/;
const RE_PLAY_VERBS = /\b(toca|tocar|toque|coloca|coloque|poe|reproduz|buzzer|musica)\b/;
const RE_OTHER_NODES = /\b(tv|televisao|impressora|tomada|luz|lampada|bocal)\b/;
const RE_PRINTER_WORDS = /\b(impressora|tomada|impressao|3d)\b/;
const RE_PRINTER_START = /\b(inicia|iniciar|inicie|comeca|comecar|imprim|ciclo)\b/;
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
const RE_INTERROGATIVE_PREFIX = /^(?:qual|me diz se|verifica se|checa se|confere se|sera que|como esta)\b/;
const RE_TV_SYNC_ON =
  /\b(?:(?:a\s+)?(?:tv|televisao)\s+(?:ja\s+)?(?:esta|ta|fica|ficou)\s+(?:ligada|acesa)|(?:marca\w*|define|definir|ajusta\w*|corrig\w*|sincroniz\w*|informa\w*|avisa\w*|coloca\w*)\s+(?:o\s+estado\s+da\s+|estado\s+da\s+)?(?:a\s+)?(?:tv|televisao)\s+(?:como\s+|para\s+|em\s+)?ligada|estado\s+da\s+(?:tv|televisao)\s+(?:e\s+|eh\s+)?ligada)\b/;
const RE_TV_SYNC_OFF =
  /\b(?:(?:a\s+)?(?:tv|televisao)\s+(?:ja\s+)?(?:esta|ta|fica|ficou)\s+(?:desligada|apagada)|(?:marca\w*|define|definir|ajusta\w*|corrig\w*|sincroniz\w*|informa\w*|avisa\w*|coloca\w*)\s+(?:o\s+estado\s+da\s+|estado\s+da\s+)?(?:a\s+)?(?:tv|televisao)\s+(?:como\s+|para\s+|em\s+)?desligada|estado\s+da\s+(?:tv|televisao)\s+(?:e\s+|eh\s+)?desligada)\b/;

const PING_PHRASES = new Set([
  '', 'oi', 'ola', 'ei', 'voce esta ai', 'ta ai', 'responde', 'responda', 'me ouve',
]);

export interface SaraStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SaraTransport {
  sendNodeCommand(nodeKey: NodeKey, cmd: string): Promise<unknown>;
  runScene?(sceneId: string): Promise<unknown>;
}

export interface SaraState {
  tv: {
    powerOn: boolean;
    powerKnown: boolean;
    currentApp: string;
    muted: boolean;
    bootDelayMs: number;
  };
  buzzer: {
    playing: boolean;
    id: string;
    title: string;
  };
  tomada: {
    on: boolean;
    state: string;
    stateLabel: string;
  };
  bocal: {
    on: boolean;
    timerActive: boolean;
    remainingSec: number;
  };
}

export type SaraIntent =
  | { type: 'sara_status' }
  | { type: 'sara_ping' }
  | { type: 'sara_identity' }
  | { type: 'sara_capabilities' }
  | { type: 'sara_how_it_works' }
  | { type: 'sara_creator' }
  | { type: 'sara_time' }
  | { type: 'sara_date' }
  | { type: 'sara_greeting'; period: 'morning' | 'afternoon' | 'night' | 'general' }
  | { type: 'sara_thanks' }
  | { type: 'sara_goodbye' }
  | { type: 'scene_run'; sceneId: string; label: string }
  | { type: 'tv_sync'; powerOn: boolean }
  | { type: 'tv_on' }
  | { type: 'tv_off' }
  | { type: 'tv_app'; app: 'youtube' | 'netflix' | 'prime' | 'home'; label: string }
  | { type: 'tv_youtube_search'; query: string }
  | { type: 'tv_vol_up'; steps: number }
  | { type: 'tv_vol_down'; steps: number }
  | { type: 'tv_mute' }
  | { type: 'tv_ch_up' }
  | { type: 'tv_ch_down' }
  | { type: 'tv_source' }
  | { type: 'tv_back' }
  | { type: 'tv_play_pause' }
  | { type: 'buzzer_play'; songId: string; title: string }
  | { type: 'buzzer_stop' }
  | { type: 'tomada_start'; printSec: number }
  | { type: 'tomada_next' }
  | { type: 'tomada_add'; sec: number }
  | { type: 'tomada_on' }
  | { type: 'tomada_off' }
  | { type: 'bocal_timer'; sec: number }
  | { type: 'bocal_on' }
  | { type: 'bocal_off' };

interface RunContext {
  tvNeedsBootWait: boolean;
  tvBootedThisRun: boolean;
}

function createMemoryStorage(): SaraStorage {
  const store = new Map<string, string>();
  return {
    getItem: (k) => (store.has(k) ? store.get(k)! : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
  };
}

function defaultState(): SaraState {
  return {
    tv: { powerOn: false, powerKnown: false, currentApp: 'none', muted: false, bootDelayMs: 5000 },
    buzzer: { playing: false, id: '', title: '' },
    tomada: { on: false, state: 'OFF', stateLabel: 'Desligada' },
    bocal: { on: false, timerActive: false, remainingSec: 0 },
  };
}

function isPrinterCycleActive(stateCode: string): boolean {
  return stateCode === 'PRINTING' || stateCode === 'POST_CALIBRATION' || stateCode === 'COOLDOWN';
}

function formatPtTime(date: Date): string {
  const h = date.getHours();
  const m = date.getMinutes();
  if (h === 0 && m === 0) return 'Agora é meia-noite.';
  if (h === 12 && m === 0) return 'Agora é meio-dia.';
  if (m === 0) {
    return h === 1 ? 'Agora é 1 hora em ponto.' : `Agora são ${h} horas em ponto.`;
  }
  const hourPart = h === 0 ? 'Agora é meia-noite' : h === 1 ? 'Agora é 1 hora' : `Agora são ${h} horas`;
  const minPart = m === 1 ? '1 minuto' : `${m} minutos`;
  return `${hourPart} e ${minPart}.`;
}

function formatPtDate(date: Date): string {
  return `Hoje é ${PT_WEEKDAYS[date.getDay()]}, ${date.getDate()} de ${PT_MONTHS[date.getMonth()]} de ${date.getFullYear()}.`;
}

export function normalizePt(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(RE_DIACRITICS, '')
    .replace(RE_PUNCT, ' ')
    .replace(RE_MULTI_SPACE, ' ')
    .trim();
}

export function extractWakeAndCommand(rawText: string, requireWakeWord = true) {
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

function parseStepCount(clause: string, fallback = 2): number {
  const m = clause.match(RE_STEP_COUNT);
  if (!m) return fallback;
  const val = Number(m[1]) || PT_NUMBERS[m[1]] || fallback;
  return Math.max(1, Math.min(10, val));
}

function parseDurationSec(clause: string, defaultSec = 300): number {
  let total = 0;
  let matched = false;

  const hourMatch = clause.match(RE_HOUR_DURATION);
  if (hourMatch) {
    const val = Number(hourMatch[1]) || PT_NUMBERS[hourMatch[1]] || 1;
    total += Math.max(1, val) * 3600;
    matched = true;
  }

  const minMatch = clause.match(RE_MIN_DURATION);
  if (minMatch) {
    const val = Number(minMatch[1]) || PT_NUMBERS[minMatch[1]] || 1;
    total += Math.max(1, val) * 60;
    matched = true;
  }

  const secMatch = clause.match(RE_SEC_DURATION);
  if (secMatch) {
    const val = Number(secMatch[1]) || PT_NUMBERS[secMatch[1]] || 10;
    total += Math.max(1, val);
    matched = true;
  }

  return matched ? Math.max(1, Math.round(total)) : defaultSec;
}

function splitCompoundClauses(commandText: string): string[] {
  const raw = String(commandText || '').replace(/\s+é\s+/gi, ' __verb_e__ ');
  const norm = normalizePt(raw);
  if (!norm) return [];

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

function parseSingleClause(clause: string): SaraIntent[] {
  if (!clause) return [];

  if (!RE_INTERROGATIVE_PREFIX.test(clause)) {
    if (RE_TV_SYNC_OFF.test(clause)) return [{ type: 'tv_sync', powerOn: false }];
    if (RE_TV_SYNC_ON.test(clause)) return [{ type: 'tv_sync', powerOn: true }];
  }

  if (RE_STATUS_QUERY.test(clause)) return [{ type: 'sara_status' }];
  if (RE_PING_QUERY.test(clause)) return [{ type: 'sara_ping' }];
  if (RE_CAPABILITIES_QUERY.test(clause)) return [{ type: 'sara_capabilities' }];
  if (RE_HOW_IT_WORKS_QUERY.test(clause)) return [{ type: 'sara_how_it_works' }];
  if (RE_CREATOR_QUERY.test(clause)) return [{ type: 'sara_creator' }];
  if (RE_IDENTITY_QUERY.test(clause)) return [{ type: 'sara_identity' }];
  if (RE_TIME_QUERY.test(clause)) return [{ type: 'sara_time' }];
  if (RE_DATE_QUERY.test(clause)) return [{ type: 'sara_date' }];
  if (RE_GREETING.test(clause)) {
    const period = clause.includes('bom dia')
      ? 'morning'
      : clause.includes('boa tarde')
        ? 'afternoon'
        : clause.includes('boa noite')
          ? 'night'
          : 'general';
    return [{ type: 'sara_greeting', period }];
  }
  if (RE_THANKS.test(clause)) return [{ type: 'sara_thanks' }];
  if (RE_GOODBYE.test(clause)) return [{ type: 'sara_goodbye' }];

  if (RE_SCENE_CINEMA.test(clause)) return [{ type: 'scene_run', sceneId: 'cinema', label: 'Modo Cinema' }];
  if (RE_SCENE_BANCADA.test(clause)) return [{ type: 'scene_run', sceneId: 'bancada', label: 'Modo Bancada 3D' }];
  if (RE_SCENE_OFF_ALL.test(clause)) return [{ type: 'scene_run', sceneId: 'desligar_tudo', label: 'Desligar Tudo' }];

  const ytSearch = clause.match(RE_YT_SEARCH);
  if (ytSearch && ytSearch[1]) {
    return [{ type: 'tv_youtube_search', query: ytSearch[1].trim() }];
  }

  const song = SONG_MATCHERS.find((s) => s.keywords.some((kw) => clause.includes(kw))) || null;
  const mentionsBuzzer = RE_BUZZER_WORDS.test(clause);
  if (RE_STOP_WORDS.test(clause) && (mentionsBuzzer || song)) {
    return [{ type: 'buzzer_stop' }];
  }
  if (song && (RE_PLAY_VERBS.test(clause) || !RE_OTHER_NODES.test(clause))) {
    return [{ type: 'buzzer_play', songId: song.id, title: song.title }];
  }

  if (RE_PRINTER_WORDS.test(clause)) {
    if (RE_PRINTER_START.test(clause)) {
      const printSec =
        clause.includes('teste') || clause.includes('bancada') ? 10 : parseDurationSec(clause, 3600);
      return [{ type: 'tomada_start', printSec }];
    }
    if (RE_PRINTER_NEXT.test(clause)) return [{ type: 'tomada_next' }];
    if (RE_PRINTER_ADD.test(clause)) return [{ type: 'tomada_add', sec: parseDurationSec(clause, 15) }];
    if (RE_OFF_VERBS.test(clause)) return [{ type: 'tomada_off' }];
    if (RE_ON_VERBS.test(clause)) return [{ type: 'tomada_on' }];
  }

  if (RE_LAMP_WORDS.test(clause)) {
    if (RE_TIMER_HINT.test(clause) && RE_TIME_UNIT.test(clause)) {
      return [{ type: 'bocal_timer', sec: parseDurationSec(clause, 300) }];
    }
    if (RE_OFF_VERBS.test(clause)) return [{ type: 'bocal_off' }];
    if (RE_ON_VERBS.test(clause)) return [{ type: 'bocal_on' }];
  }

  const intents: SaraIntent[] = [];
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

export function parseCompoundIntents(commandText: string): SaraIntent[] {
  const clauses = splitCompoundClauses(commandText);
  const all: SaraIntent[] = [];
  for (const clause of clauses) {
    all.push(...parseSingleClause(clause));
  }
  return all;
}

export class SaraEngine {
  private transport: SaraTransport;
  private storage: SaraStorage;
  private delay: (ms: number) => Promise<void>;
  private now: () => Date;
  private brain: SaraBrain;
  private learnedPhrases: Array<{ frase: string; intentId: string }> = [];
  public state: SaraState;

  constructor(opts: {
    transport: SaraTransport;
    storage?: SaraStorage | null;
    delayFn?: ((ms: number) => Promise<void>) | null;
    nowFn?: (() => Date) | null;
    userName?: string;
  }) {
    this.transport = opts.transport;
    this.storage =
      opts.storage || (typeof localStorage !== 'undefined' ? localStorage : createMemoryStorage());
    this.delay = opts.delayFn || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = opts.nowFn || (() => new Date());
    this.brain = new SaraBrain({ nomeUsuario: opts.userName || 'Renan' });
    this.state = this.loadState();
    this.loadLearnedPhrases();
  }

  private loadLearnedPhrases(): void {
    try {
      const raw = this.storage.getItem(LEARNED_PHRASES_KEY);
      if (!raw) return;
      const list = JSON.parse(raw) as Array<{ frase?: string; intentId?: string }>;
      if (!Array.isArray(list)) return;
      for (const item of list) {
        if (item?.frase && item?.intentId) {
          try {
            if (this.brain.aprenderFrase(item.frase, item.intentId)) {
              this.learnedPhrases.push({ frase: item.frase, intentId: item.intentId });
            }
          } catch {
            // Ignora intencao invalida salva anteriormente
          }
        }
      }
    } catch {
      // Ignora erro de leitura
    }
  }

  private saveLearnedPhrases(): void {
    try {
      this.storage.setItem(LEARNED_PHRASES_KEY, JSON.stringify(this.learnedPhrases));
    } catch {
      // Ignora erro de quota
    }
  }

  learnPhrase(phrase: string, intentId: string): boolean {
    const clean = String(phrase || '').trim();
    if (!clean) return false;
    const learned = this.brain.aprenderFrase(clean, intentId);
    if (learned) {
      this.learnedPhrases.push({ frase: clean, intentId });
      this.saveLearnedPhrases();
    }
    return learned;
  }

  listBrainIntents(): SaraBrainIntentInfo[] {
    return this.brain.listarIntents();
  }

  getLearnedPhrases(): Array<{ frase: string; intentId: string }> {
    return [...this.learnedPhrases];
  }

  loadState(): SaraState {
    const base = defaultState();
    try {
      const raw = this.storage.getItem(STATE_STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<SaraState>;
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

  saveState(): void {
    try {
      this.storage.setItem(STATE_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignora erro de quota
    }
  }

  noteTvStatus(data?: Partial<TvStatus> | null): void {
    if (!data || typeof data.powerOn !== 'boolean') return;
    this.state.tv.powerOn = Boolean(data.powerOn);
    this.state.tv.powerKnown = typeof data.powerKnown === 'boolean' ? data.powerKnown : true;
    if (!this.state.tv.powerOn) this.state.tv.currentApp = 'none';
    this.saveState();
  }

  noteManualTvCommand(btn: string): void {
    const cmd = String(btn || '').toLowerCase();
    if (cmd === 'sync:on' || cmd === 'on' || cmd === 'power_on') {
      this.state.tv.powerOn = true;
      this.state.tv.powerKnown = true;
    } else if (cmd === 'sync:off' || cmd === 'off' || cmd === 'power_off') {
      this.state.tv.powerOn = false;
      this.state.tv.powerKnown = true;
      this.state.tv.currentApp = 'none';
    } else if (cmd === 'sync:unknown') {
      this.state.tv.powerOn = false;
      this.state.tv.powerKnown = false;
      this.state.tv.currentApp = 'none';
    } else if (cmd === 'power') {
      this.state.tv.powerOn = this.state.tv.powerKnown ? !this.state.tv.powerOn : true;
      this.state.tv.powerKnown = true;
      if (!this.state.tv.powerOn) this.state.tv.currentApp = 'none';
    } else if (['youtube', 'netflix', 'prime', 'home', 'smarttv'].includes(cmd)) {
      this.state.tv.powerOn = true;
      this.state.tv.powerKnown = true;
      this.state.tv.currentApp = cmd;
    } else if (cmd === 'mute') {
      this.state.tv.powerOn = true;
      this.state.tv.powerKnown = true;
      this.state.tv.muted = !this.state.tv.muted;
    }
    this.saveState();
  }

  setTvPowerManual(powerOn: boolean, powerKnown = true): void {
    this.state.tv.powerOn = Boolean(powerKnown ? powerOn : false);
    this.state.tv.powerKnown = Boolean(powerKnown);
    if (!this.state.tv.powerOn) this.state.tv.currentApp = 'none';
    this.saveState();
  }

  noteBuzzerStatus(data?: Partial<BuzzerStatus> | null): void {
    if (!data) return;
    this.state.buzzer = {
      playing: Boolean(data.playing),
      id: data.id || '',
      title: data.title || '',
    };
    this.saveState();
  }

  noteTomadaStatus(data?: Partial<TomadaStatus> | null): void {
    if (!data) return;
    this.state.tomada = {
      on: Boolean(data.on),
      state: data.state || (data.on ? 'MANUAL_ON' : 'OFF'),
      stateLabel: data.stateLabel || (data.on ? 'Ligada' : 'Desligada'),
    };
    this.saveState();
  }

  noteBocalStatus(data?: Partial<BocalStatus> | null): void {
    if (!data) return;
    this.state.bocal = {
      on: Boolean(data.on),
      timerActive: Boolean(data.timerActive),
      remainingSec: Number(data.remainingSec) || 0,
    };
    this.saveState();
  }

  async syncNode(nodeKey: 'tv'): Promise<SaraState['tv']>;
  async syncNode(nodeKey: 'buzzer'): Promise<SaraState['buzzer']>;
  async syncNode(nodeKey: 'tomada'): Promise<SaraState['tomada']>;
  async syncNode(nodeKey: 'bocal'): Promise<SaraState['bocal']>;
  async syncNode(nodeKey: 'tv' | 'buzzer' | 'tomada' | 'bocal') {
    if (nodeKey === 'tv') {
      const data = (await this.transport.sendNodeCommand('tv', 'status')) as Partial<TvStatus>;
      this.noteTvStatus(data);
      return this.state.tv;
    }
    if (nodeKey === 'buzzer') {
      const data = (await this.transport.sendNodeCommand('tv', 'buzzer:status')) as Partial<BuzzerStatus>;
      this.noteBuzzerStatus(data);
      return this.state.buzzer;
    }
    if (nodeKey === 'tomada') {
      const data = (await this.transport.sendNodeCommand('tomada', 'status')) as Partial<TomadaStatus>;
      this.noteTomadaStatus(data);
      return this.state.tomada;
    }
    const data = (await this.transport.sendNodeCommand('bocal', 'status')) as Partial<BocalStatus>;
    this.noteBocalStatus(data);
    return this.state.bocal;
  }

  private async sendSmartTvPower(wantOn: boolean): Promise<{ alreadyInState: boolean }> {
    const cmd = wantOn ? 'tv:on' : 'tv:off';
    const raw = (await this.transport.sendNodeCommand('tv', cmd)) as
      | (Partial<TvStatus> & { ok?: boolean; protocol?: string; message?: string })
      | null
      | undefined;

    if (raw && raw.ok === false && /n[aã]o mapeado/i.test(String(raw.message || ''))) {
      const legacy = (await this.transport.sendNodeCommand('tv', 'tv:power')) as
        | (Partial<TvStatus> & { ok?: boolean })
        | null
        | undefined;
      if (legacy && typeof legacy.powerOn === 'boolean') {
        this.noteTvStatus(legacy);
      } else {
        this.setTvPowerManual(wantOn, true);
      }
      return { alreadyInState: false };
    }

    if (raw && typeof raw.powerOn === 'boolean') {
      this.noteTvStatus(raw);
    } else {
      this.setTvPowerManual(wantOn, true);
    }
    return { alreadyInState: raw?.protocol === 'STATE' };
  }

  private async ensureTvReady(ctx: RunContext, onProgress?: ((msg: string) => void) | null): Promise<boolean> {
    if (this.state.tv.powerKnown && this.state.tv.powerOn) {
      if (ctx.tvNeedsBootWait) {
        if (onProgress) onProgress('Aguardando a TV inicializar...');
        await this.delay(this.state.tv.bootDelayMs);
        ctx.tvNeedsBootWait = false;
      }
      return false;
    }
    if (onProgress) {
      onProgress('Verificando/ligando a TV pela Central primeiro...');
    }
    const { alreadyInState } = await this.sendSmartTvPower(true);
    if (alreadyInState) {
      return false;
    }
    ctx.tvBootedThisRun = true;
    await this.delay(this.state.tv.bootDelayMs);
    return true;
  }

  buildStatusSummary(): string {
    const tvTxt = !this.state.tv.powerKnown
      ? 'TV com estado não informado'
      : this.state.tv.powerOn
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

  async executeIntent(intent: SaraIntent, ctx: RunContext, onProgress?: ((msg: string) => void) | null): Promise<string> {
    switch (intent.type) {
      case 'sara_ping':
        return 'Oi! Estou online e pronta para controlar pela Central ESP-NOW.';

      case 'sara_identity':
        return 'Eu sou a SARA, sistema de automação residencial assistivo.';

      case 'sara_capabilities':
        return 'Posso controlar a TV Philips, tocar músicas no buzzer, gerenciar a tomada da impressora 3D, controlar a luz do bocal e executar cenas pela Central ESP-NOW. Também respondo a hora, a data e o status dos dispositivos.';

      case 'sara_how_it_works':
        return 'Uso a internet do celular para entender a sua fala e envio os comandos localmente pela Central via Bluetooth ou Wi-Fi e ESP-NOW.';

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
        return greetings[intent.period];
      }

      case 'sara_thanks':
        return 'De nada! Se precisar de mais alguma coisa, é só chamar.';

      case 'sara_goodbye':
        return 'Até logo! Continuo por aqui quando precisar.';

      case 'sara_status': {
        await this.syncNode('tv').catch(() => {});
        await this.syncNode('buzzer').catch(() => {});
        await this.syncNode('tomada').catch(() => {});
        await this.syncNode('bocal').catch(() => {});
        return this.buildStatusSummary();
      }

      case 'scene_run': {
        if (this.transport.runScene) {
          await this.transport.runScene(intent.sceneId);
        } else if (intent.sceneId === 'cinema') {
          await this.transport.sendNodeCommand('bocal', 'off');
          await this.transport.sendNodeCommand('tv', 'tv:youtube');
        } else if (intent.sceneId === 'bancada') {
          await this.transport.sendNodeCommand('bocal', 'on');
          await this.transport.sendNodeCommand('tomada', 'start:3600,300,120,300');
        } else {
          await this.transport.sendNodeCommand('tv', 'buzzer:stop');
          await this.transport.sendNodeCommand('bocal', 'off');
          await this.transport.sendNodeCommand('tomada', 'off');
        }
        return `Executei a cena ${intent.label} pela Central.`;
      }

      case 'tv_sync': {
        const cmd = intent.powerOn ? 'tv:sync:on' : 'tv:sync:off';
        await this.transport.sendNodeCommand('tv', cmd).catch(() => {});
        this.setTvPowerManual(intent.powerOn, true);
        return intent.powerOn
          ? 'Anotei que a TV está ligada, sem enviar infravermelho.'
          : 'Anotei que a TV está desligada, sem enviar infravermelho.';
      }

      case 'tv_on': {
        if (this.state.tv.powerKnown && this.state.tv.powerOn) {
          return 'A TV já está ligada.';
        }
        const { alreadyInState } = await this.sendSmartTvPower(true);
        if (alreadyInState) {
          return 'A TV já está ligada.';
        }
        ctx.tvNeedsBootWait = true;
        return 'Liguei a TV.';
      }

      case 'tv_off': {
        if (this.state.tv.powerKnown && !this.state.tv.powerOn) {
          return 'A TV já está desligada.';
        }
        const { alreadyInState } = await this.sendSmartTvPower(false);
        if (alreadyInState) {
          return 'A TV já está desligada.';
        }
        return 'Desliguei a TV.';
      }

      case 'tv_app': {
        const turnedOnNow = await this.ensureTvReady(ctx, onProgress);
        await this.transport.sendNodeCommand('tv', `tv:${intent.app}`);
        this.state.tv.currentApp = intent.app;
        this.saveState();
        return turnedOnNow ? `Liguei a TV e abri o ${intent.label}.` : `Abri o ${intent.label} na TV.`;
      }

      case 'tv_youtube_search': {
        await this.ensureTvReady(ctx, onProgress);
        if (this.state.tv.currentApp !== 'youtube') {
          await this.transport.sendNodeCommand('tv', 'tv:youtube');
          this.state.tv.currentApp = 'youtube';
          this.saveState();
          await this.delay(2500);
        }
        await this.transport.sendNodeCommand('tv', `tv:type:180:${intent.query}`);
        return `Pesquisei ${intent.query} no YouTube.`;
      }

      case 'tv_vol_up':
      case 'tv_vol_down': {
        await this.ensureTvReady(ctx, onProgress);
        const cmd = intent.type === 'tv_vol_up' ? 'tv:vol_up' : 'tv:vol_down';
        for (let i = 0; i < intent.steps; i++) {
          await this.transport.sendNodeCommand('tv', cmd);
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
        const map: Record<string, [string, string]> = {
          tv_mute: ['tv:mute', 'Alternei o mudo da TV.'],
          tv_ch_up: ['tv:ch_up', 'Avancei o canal da TV.'],
          tv_ch_down: ['tv:ch_down', 'Voltei o canal da TV.'],
          tv_source: ['tv:source', 'Abri as entradas da TV.'],
          tv_back: ['tv:back', 'Voltei na tela da TV.'],
          tv_play_pause: ['tv:pause', 'Enviei pause na TV.'],
        };
        const [bleCmd, msg] = map[intent.type];
        await this.transport.sendNodeCommand('tv', bleCmd);
        if (intent.type === 'tv_mute') {
          this.state.tv.muted = !this.state.tv.muted;
          this.saveState();
        }
        return msg;
      }

      case 'buzzer_play': {
        const st = await this.syncNode('buzzer');
        if (st.playing && st.id === intent.songId) {
          return `${st.title || intent.title} já está tocando no buzzer.`;
        }
        if (st.playing) {
          await this.transport.sendNodeCommand('tv', 'buzzer:stop');
          await this.delay(120);
        }
        const res = (await this.transport.sendNodeCommand('tv', `buzzer:play:${intent.songId}`)) as Partial<BuzzerStatus>;
        this.noteBuzzerStatus(res);
        return `Tocando ${res?.title || intent.title} no buzzer.`;
      }

      case 'buzzer_stop': {
        const st = await this.syncNode('buzzer');
        if (!st.playing) return 'O buzzer já está parado.';
        const res = (await this.transport.sendNodeCommand('tv', 'buzzer:stop')) as Partial<BuzzerStatus>;
        this.noteBuzzerStatus(res);
        return 'Parei a música do buzzer.';
      }

      case 'tomada_on': {
        const st = await this.syncNode('tomada');
        if (st.on) return `A tomada da impressora 3D já está ligada em ${st.stateLabel || st.state}.`;
        const res = (await this.transport.sendNodeCommand('tomada', 'on')) as Partial<TomadaStatus>;
        this.noteTomadaStatus(res);
        return 'Liguei a tomada da impressora 3D.';
      }

      case 'tomada_off': {
        const st = await this.syncNode('tomada');
        if (!st.on && (st.state === 'OFF' || st.state === 'FINISHED')) {
          return 'A impressora 3D já está desligada.';
        }
        const res = (await this.transport.sendNodeCommand('tomada', 'off')) as Partial<TomadaStatus>;
        this.noteTomadaStatus(res);
        return 'Desliguei a tomada da impressora 3D.';
      }

      case 'tomada_start': {
        const st = await this.syncNode('tomada');
        if (isPrinterCycleActive(st.state)) {
          return `A impressora já tem um ciclo ativo em ${st.stateLabel || st.state}. Não sobrescrevi o timer.`;
        }
        const cycle = computeSafePrinterCycle(intent.printSec);
        const res = (await this.transport.sendNodeCommand(
          'tomada',
          `start:${cycle.printSec},${cycle.marginSec},${cycle.postCalibSec},${cycle.cooldownSec}`
        )) as Partial<TomadaStatus>;
        this.noteTomadaStatus(res);
        return `Iniciei o ciclo da impressora 3D com margem segura automática (${cycle.summary}).`;
      }

      case 'tomada_next': {
        const st = await this.syncNode('tomada');
        if (!isPrinterCycleActive(st.state)) {
          return 'A impressora não está em um ciclo ativo para avançar de etapa.';
        }
        const res = (await this.transport.sendNodeCommand('tomada', 'next')) as Partial<TomadaStatus>;
        this.noteTomadaStatus(res);
        return `Avancei a impressora para ${res?.stateLabel || res?.state || 'a próxima etapa'}.`;
      }

      case 'tomada_add': {
        const st = await this.syncNode('tomada');
        if (!isPrinterCycleActive(st.state)) {
          return 'Não há timer ativo na impressora para adicionar tempo.';
        }
        const res = (await this.transport.sendNodeCommand('tomada', `add:${intent.sec}`)) as Partial<TomadaStatus>;
        this.noteTomadaStatus(res);
        const unit = intent.sec === 1 ? 'segundo' : 'segundos';
        return `Adicionei ${intent.sec} ${unit} ao timer da impressora.`;
      }

      case 'bocal_on': {
        const st = await this.syncNode('bocal');
        if (st.on) return 'A luz do bocal já está acesa.';
        const res = (await this.transport.sendNodeCommand('bocal', 'on')) as Partial<BocalStatus>;
        this.noteBocalStatus(res);
        return 'Acendi a luz.';
      }

      case 'bocal_off': {
        const st = await this.syncNode('bocal');
        if (!st.on) return 'A luz do bocal já está apagada.';
        const res = (await this.transport.sendNodeCommand('bocal', 'off')) as Partial<BocalStatus>;
        this.noteBocalStatus(res);
        return 'Apaguei a luz.';
      }

      case 'bocal_timer': {
        const st = await this.syncNode('bocal');
        const wasOff = !st.on;
        const res = (await this.transport.sendNodeCommand('bocal', `timer:${intent.sec}`)) as Partial<BocalStatus>;
        this.noteBocalStatus(res);
        let label: string;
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
    }
  }

  private async executeBrainActions(
    acoes: SaraBrainAction[],
    ctx: RunContext,
    onProgress?: ((msg: string) => void) | null
  ): Promise<string[]> {
    const errors: string[] = [];

    for (const acao of acoes) {
      try {
        if (acao.dispositivo === 'tv') {
          if (acao.acao === 'tecla') {
            if (acao.tecla === 'power') {
              const res = (await this.transport.sendNodeCommand('tv', 'tv:power')) as Partial<TvStatus> | null | undefined;
              if (res && typeof res.powerOn === 'boolean') {
                this.noteTvStatus(res);
                if (res.powerOn) ctx.tvNeedsBootWait = true;
              } else {
                const nextPower = this.state.tv.powerKnown ? !this.state.tv.powerOn : true;
                this.setTvPowerManual(nextPower, true);
                if (nextPower) ctx.tvNeedsBootWait = true;
              }
            } else if (acao.tecla === 'volume_mais' || acao.tecla === 'volume_menos') {
              await this.ensureTvReady(ctx, onProgress);
              const cmd = acao.tecla === 'volume_mais' ? 'tv:vol_up' : 'tv:vol_down';
              const steps = Math.min(10, Math.max(1, acao.passos ?? 1));
              for (let i = 0; i < steps; i++) {
                await this.transport.sendNodeCommand('tv', cmd);
                if (i + 1 < steps) await this.delay(120);
              }
            } else if (acao.tecla === 'mudo') {
              await this.ensureTvReady(ctx, onProgress);
              await this.transport.sendNodeCommand('tv', 'tv:mute');
              this.state.tv.muted = !this.state.tv.muted;
              this.saveState();
            } else if (acao.tecla === 'youtube') {
              await this.ensureTvReady(ctx, onProgress);
              await this.transport.sendNodeCommand('tv', 'tv:youtube');
              this.state.tv.currentApp = 'youtube';
              this.saveState();
            }
          } else if (acao.acao === 'desligar_se_ligada') {
            if (this.state.tv.powerOn) {
              await this.sendSmartTvPower(false);
            }
          } else if (acao.acao === 'pesquisar_youtube') {
            await this.executeIntent(
              { type: 'tv_youtube_search', query: acao.texto || 'musica' },
              ctx,
              onProgress
            );
          }
        } else if (acao.dispositivo === 'lampada') {
          if (acao.acao === 'ligar' || acao.acao === 'desligar') {
            const cmd = acao.acao === 'ligar' ? 'on' : 'off';
            const res = (await this.transport.sendNodeCommand('bocal', cmd)) as Partial<BocalStatus>;
            this.noteBocalStatus(res);
          }
        } else if (acao.dispositivo === 'tomada') {
          if (acao.acao === 'ligar' || acao.acao === 'desligar') {
            const cmd = acao.acao === 'ligar' ? 'on' : 'off';
            const res = (await this.transport.sendNodeCommand('tomada', cmd)) as Partial<TomadaStatus>;
            this.noteTomadaStatus(res);
          }
        } else if (acao.dispositivo === 'buzzer') {
          if (acao.acao === 'tocar') {
            const songId = acao.musica === 'zelda' ? 'song_of_time' : acao.musica || 'mario';
            const res = (await this.transport.sendNodeCommand('tv', `buzzer:play:${songId}`)) as Partial<BuzzerStatus>;
            this.noteBuzzerStatus(res);
          } else if (acao.acao === 'parar') {
            const res = (await this.transport.sendNodeCommand('tv', 'buzzer:stop')) as Partial<BuzzerStatus>;
            this.noteBuzzerStatus(res);
          }
        } else if (acao.dispositivo === 'ar') {
          // Sem no de ar-condicionado no hardware atual; mantem apenas o contexto conversacional.
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao enviar comando pela Central.';
        errors.push(msg);
        break;
      }
    }

    return errors;
  }

  async executeTranscript(
    rawText: string,
    {
      requireWakeWord = true,
      onProgress = null,
      onUiSync = null,
    }: {
      requireWakeWord?: boolean;
      onProgress?: ((msg: string) => void) | null;
      onUiSync?: ((state: SaraState) => void) | null;
    } = {}
  ): Promise<{
    handled: boolean;
    wakeOnly: boolean;
    spokenReply: string;
    steps: string[];
    brainDiagnostic: SaraBrainDiagnostic | null;
  }> {
    const parsed = extractWakeAndCommand(rawText, requireWakeWord);
    if (!parsed.triggered) {
      return {
        handled: false,
        wakeOnly: false,
        spokenReply: '',
        steps: [] as string[],
        brainDiagnostic: null,
      };
    }
    if (parsed.wakeOnly) {
      return {
        handled: true,
        wakeOnly: true,
        spokenReply: 'Oi! Pode falar o comando para a SARA.',
        steps: [] as string[],
        brainDiagnostic: null,
      };
    }

    const ctx: RunContext = { tvNeedsBootWait: false, tvBootedThisRun: false };

    if (this.brain.memoria.acaoPendente) {
      const brainRes = this.brain.conversar(parsed.command, this.now());
      const actionErrors = await this.executeBrainActions(brainRes.acoes, ctx, onProgress);
      const steps = [brainRes.resposta, ...actionErrors];
      if (onUiSync) onUiSync(this.state);
      return {
        handled: true,
        wakeOnly: false,
        spokenReply: steps.join(' '),
        steps,
        brainDiagnostic: brainRes.diagnostico,
      };
    }

    const intents = parseCompoundIntents(parsed.command);
    if (intents.length === 0) {
      const brainRes = this.brain.conversar(parsed.command, this.now());
      const actionErrors = await this.executeBrainActions(brainRes.acoes, ctx, onProgress);
      const steps = [brainRes.resposta, ...actionErrors];
      if (onUiSync) onUiSync(this.state);
      return {
        handled: true,
        wakeOnly: false,
        spokenReply: steps.join(' '),
        steps,
        brainDiagnostic: brainRes.diagnostico,
      };
    }

    const replies: string[] = [];

    for (const intent of intents) {
      try {
        const reply = await this.executeIntent(intent, ctx, onProgress);
        if (reply) replies.push(reply);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao enviar comando pela Central.';
        replies.push(msg);
        break;
      }
    }

    if (onUiSync) onUiSync(this.state);

    return {
      handled: true,
      wakeOnly: false,
      spokenReply: replies.join(' '),
      steps: replies,
      brainDiagnostic: null,
    };
  }
}
