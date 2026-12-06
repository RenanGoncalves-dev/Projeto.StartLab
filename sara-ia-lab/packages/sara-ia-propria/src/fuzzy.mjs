/**
 * Normalizacao de texto em Portugues + Corretor Fuzzy para erros de reconhecimento de voz.
 * Usa distancia de Levenshtein + substituicoes foneticas comuns do PT-BR.
 */

const RE_ACENTOS = /[\u0300-\u036f]/g;
const RE_PONTUACAO = /[!?.,;:'"()[\]{}]+/g;
const RE_ESPACOS = /\s+/g;

/** Erros muito frequentes em STT (reconhecimento de voz) em PT-BR */
const CORRECOES_FONETICAS = new Map([
  ['iutube', 'youtube'],
  ['yotube', 'youtube'],
  ['yutube', 'youtube'],
  ['utube', 'youtube'],
  ['teve', 'tv'],
  ['televisao', 'tv'],
  ['televisor', 'tv'],
  ['bolume', 'volume'],
  ['vulume', 'volume'],
  ['valume', 'volume'],
  ['almenta', 'aumenta'],
  ['almentar', 'aumentar'],
  ['abaxa', 'abaixa'],
  ['abaxar', 'abaixar'],
  ['condicionadu', 'condicionado'],
  ['arcondicionado', 'ar'],
  ['tenperatura', 'temperatura'],
  ['lanpada', 'lampada'],
  ['silensio', 'mudo'],
  ['silenciar', 'mudo'],
  ['desligua', 'desliga'],
  ['ligua', 'liga'],
  ['tocar', 'toca'],
  ['muisca', 'musica'],
  ['musika', 'musica'],
  ['calour', 'calor'],
  ['friu', 'frio'],
  ['zara', 'sara'],
  ['saara', 'sara'],
  ['sarah', 'sara'],
  ['xara', 'sara'],
  ['tudo bem', 'tudo bem'],
  ['ta', 'esta'],
  ['to', 'estou'],
  ['pra', 'para'],
  ['pro', 'para'],
  ['vc', 'voce'],
  ['nao', 'nao'],
]);

/** Palavras muito curtas ou comuns que nao devem sofrer correcao fuzzy cega */
const STOP_NAO_CORRIGIR = new Set([
  'a', 'o', 'e', 'de', 'do', 'da', 'em', 'no', 'na', 'um', 'uma', 'me', 'te', 'se',
  'eu', 'tu', 'ou', 'ja', 'so', 'ai', 'la', 'ca', 'oi', 'ei', 'ok', 'sim', 'nao',
  'ar', 'tv', 'por', 'com', 'sem', 'que', 'mais', 'menos',
]);

export function normalizarTexto(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(RE_ACENTOS, '')
    .replace(RE_PONTUACAO, ' ')
    .replace(RE_ESPACOS, ' ')
    .trim();
}

export function tokenizar(texto) {
  const norm = normalizarTexto(texto);
  if (!norm) return [];
  return norm.split(' ').filter(Boolean);
}

/**
 * Distancia de Levenshtein entre duas strings.
 */
export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array(b.length + 1);
  const curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + custo);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

/**
 * Remove a wake-word ("oi sara", "sara", etc.) do inicio da frase,
 * preservando-a caso a frase seja apenas uma saudacao ou pergunta sobre a SARA.
 */
export function extrairWakeWord(textoNormalizado) {
  const match = textoNormalizado.match(
    /^(?:(?:oi|ola|ei|hey|fala|e ai)\s+)?(?:sara|saara|sarah|zara|xara)\b\s*(.*)$/
  );
  if (!match) {
    return { teveWakeWord: false, textoLimpo: textoNormalizado };
  }
  const resto = match[1].trim();
  if (!resto) {
    return { teveWakeWord: true, textoLimpo: textoNormalizado };
  }
  return { teveWakeWord: true, textoLimpo: resto };
}

/**
 * Corrige erros de voz comparando cada token com o vocabulario conhecido do modelo.
 * Retorna o texto corrigido e a lista detalhada de correcoes aplicadas.
 */
export function corrigirErrosDeVoz(textoBruto, vocabulario) {
  const tokensOriginais = tokenizar(textoBruto);
  const vocabLista = Array.from(vocabulario);
  const tokensCorrigidos = [];
  const correcoes = [];

  for (const tok of tokensOriginais) {
    // 1. Correcao fonetica direta
    const fonetica = CORRECOES_FONETICAS.get(tok);
    if (fonetica && fonetica !== tok) {
      tokensCorrigidos.push(fonetica);
      correcoes.push({ original: tok, corrigido: fonetica, tipo: 'fonetica', distancia: 1 });
      continue;
    }

    // 2. Se ja esta no vocabulario, numero ou palavra curta, mantem
    if (vocabulario.has(tok) || STOP_NAO_CORRIGIR.has(tok) || /^\d+$/.test(tok) || tok.length < 4) {
      tokensCorrigidos.push(tok);
      continue;
    }

    // 3. Busca palavra mais proxima por Levenshtein
    const limite = tok.length >= 6 ? 2 : 1;
    let melhorPalavra = null;
    let melhorDist = limite + 1;

    for (const candidata of vocabLista) {
      if (candidata.length < 4) continue;
      if (Math.abs(candidata.length - tok.length) > limite) continue;
      const dist = levenshtein(tok, candidata);
      if (dist > 0 && dist < melhorDist) {
        melhorDist = dist;
        melhorPalavra = candidata;
      }
    }

    if (melhorPalavra) {
      tokensCorrigidos.push(melhorPalavra);
      correcoes.push({
        original: tok,
        corrigido: melhorPalavra,
        tipo: 'fuzzy',
        distancia: melhorDist,
      });
    } else {
      tokensCorrigidos.push(tok);
    }
  }

  return {
    textoNormalizado: tokensOriginais.join(' '),
    textoCorrigido: tokensCorrigidos.join(' '),
    tokens: tokensCorrigidos,
    correcoes,
  };
}
