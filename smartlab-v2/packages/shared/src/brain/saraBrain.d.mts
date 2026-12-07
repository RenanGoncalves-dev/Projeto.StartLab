export interface SaraBrainCorrection {
  original: string;
  corrigido: string;
  tipo: 'fonetica' | 'fuzzy';
  distancia: number;
}

export interface SaraBrainRankedIntent {
  intentId: string;
  confianca: number;
  cosseno: number;
  naiveBayes: number;
}

export interface SaraBrainEntities {
  numero?: number;
  temperatura?: number;
  buscaYoutube?: string;
  musica?: {
    id: string;
    titulo: string;
    palavras: string[];
  };
  direcao?: 'mais' | 'menos';
}

export interface SaraBrainDiagnostic {
  textoOriginal: string;
  textoCorrigido: string;
  teveWakeWord: boolean;
  correcoes: SaraBrainCorrection[];
  entidades: SaraBrainEntities;
  intentDetectada: string;
  confianca: number;
  top3: SaraBrainRankedIntent[];
  modoDecisao:
    | 'execucao_direta'
    | 'pedindo_confirmacao'
    | 'confirmacao_executada'
    | 'cancelado_pelo_usuario'
    | 'contexto_ajustado'
    | 'nao_entendido'
    | 'desconhecido';
}

export interface SaraBrainAction {
  dispositivo: 'tv' | 'ar' | 'lampada' | 'tomada' | 'buzzer';
  acao: string;
  tecla?: string;
  passos?: number;
  texto?: string;
  temperatura?: number;
  musica?: string;
}

export interface SaraBrainHouseState {
  tv: {
    ligada: boolean;
    volume: number;
    mudo: boolean;
    appAtual: string;
    ultimaBusca: string;
  };
  ar: {
    ligado: boolean;
    temperatura: number;
  };
  lampada: {
    acesa: boolean;
  };
  tomada: {
    ligada: boolean;
  };
  buzzer: {
    tocando: string;
  };
}

export interface SaraBrainIntentInfo {
  id: string;
  categoria: string;
  descricao: string;
  totalExemplos: number;
}

export interface SaraBrainPendingAction {
  intentId: string;
  entidades: SaraBrainEntities;
  descricao: string;
}

export interface SaraBrainMemory {
  ultimoDispositivo: string | null;
  acaoPendente: SaraBrainPendingAction | null;
  turnos: number;
}

export interface SaraBrainResult {
  resposta: string;
  acoes: SaraBrainAction[];
  diagnostico: SaraBrainDiagnostic;
  estadoCasa: SaraBrainHouseState;
}

export interface SaraBrainOptions {
  nomeUsuario?: string;
  estadoInicial?: Partial<SaraBrainHouseState>;
}

export declare class SaraBrain {
  nomeUsuario: string;
  estadoCasa: SaraBrainHouseState;
  memoria: SaraBrainMemory;

  constructor(opcoes?: SaraBrainOptions);
  aprenderFrase(frase: string, intentId: string): boolean;
  listarIntents(): SaraBrainIntentInfo[];
  obterEstadoCasa(): SaraBrainHouseState;
  conversar(textoBruto: string, agora?: Date): SaraBrainResult;
}
