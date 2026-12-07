/**
 * Classificador NLP Proprio da S.A.R.A (Zero APIs externas).
 * Combina:
 *  1) TF-IDF + Similaridade de Cosseno (unigramas + bigramas) por intencao
 *  2) Naive Bayes Multinomial com suavizacao de Laplace
 *  3) Media ponderada calibrada para score de confianca [0..1]
 */

import { tokenizar } from './fuzzy.mjs';

function extrairNgramas(tokens) {
  const features = [...tokens];
  for (let i = 0; i < tokens.length - 1; i++) {
    features.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return features;
}

export class ClassificadorProprio {
  constructor() {
    this.vocabularioPalavras = new Set();
    this.vocabularioFeatures = new Set();
    this.idf = new Map();
    this.vetoresPorExemplo = []; // { intentId, vetor, norma }
    this.nbContagemPorClasse = new Map();
    this.nbTotalTokensPorClasse = new Map();
    this.nbPrior = new Map();
    this.intents = new Map();
  }

  /**
   * Treina o modelo do zero a partir da lista de intencoes.
   * Executa em poucos milissegundos (permite retreino ao vivo!).
   */
  treinar(listaIntents) {
    this.vocabularioPalavras.clear();
    this.vocabularioFeatures.clear();
    this.idf.clear();
    this.vetoresPorExemplo = [];
    this.nbContagemPorClasse.clear();
    this.nbTotalTokensPorClasse.clear();
    this.nbPrior.clear();
    this.intents.clear();

    const docs = [];
    const df = new Map();
    let totalDocs = 0;

    for (const intent of listaIntents) {
      this.intents.set(intent.id, intent);
      const contagemClasse = new Map();
      let totalTokensClasse = 0;

      for (const exemplo of intent.exemplos) {
        const tokens = tokenizar(exemplo);
        if (!tokens.length) continue;

        totalDocs++;
        for (const t of tokens) this.vocabularioPalavras.add(t);

        const features = extrairNgramas(tokens);
        const vistosNoDoc = new Set();

        for (const f of features) {
          this.vocabularioFeatures.add(f);
          contagemClasse.set(f, (contagemClasse.get(f) ?? 0) + 1);
          totalTokensClasse++;
          if (!vistosNoDoc.has(f)) {
            vistosNoDoc.add(f);
            df.set(f, (df.get(f) ?? 0) + 1);
          }
        }

        docs.push({ intentId: intent.id, features });
      }

      this.nbContagemPorClasse.set(intent.id, contagemClasse);
      this.nbTotalTokensPorClasse.set(intent.id, totalTokensClasse);
      this.nbPrior.set(intent.id, intent.exemplos.length);
    }

    // Calcula IDF suavizado: ln((N + 1) / (df + 1)) + 1
    for (const [feature, freqDoc] of df.entries()) {
      this.idf.set(feature, Math.log((totalDocs + 1) / (freqDoc + 1)) + 1);
    }

    // Normaliza priors Naive Bayes
    for (const [intentId, qtd] of this.nbPrior.entries()) {
      this.nbPrior.set(intentId, Math.log((qtd + 1) / (totalDocs + listaIntents.length)));
    }

    // Vetoriza cada exemplo de treino com TF-IDF
    for (const doc of docs) {
      const { vetor, norma } = this._vetorizar(doc.features);
      this.vetoresPorExemplo.push({ intentId: doc.intentId, vetor, norma });
    }
  }

  _vetorizar(features) {
    const tf = new Map();
    for (const f of features) {
      tf.set(f, (tf.get(f) ?? 0) + 1);
    }
    const vetor = new Map();
    let somaQuad = 0;

    for (const [f, count] of tf.entries()) {
      const idf = this.idf.get(f);
      if (idf === undefined) continue;
      const peso = (count / features.length) * idf;
      vetor.set(f, peso);
      somaQuad += peso * peso;
    }

    return { vetor, norma: Math.sqrt(somaQuad) };
  }

  /**
   * Classifica os tokens ja corrigidos e devolve o ranking ordenado de intencoes.
   */
  classificar(tokens) {
    if (!tokens.length) {
      return [];
    }

    const features = extrairNgramas(tokens);
    const { vetor, norma } = this._vetorizar(features);

    // 1. Melhor similaridade de cosseno por classe (TF-IDF)
    const melhorCosseno = new Map();
    if (norma > 0) {
      for (const exemplo of this.vetoresPorExemplo) {
        if (exemplo.norma === 0) continue;
        let dot = 0;
        for (const [f, peso] of vetor.entries()) {
          const pesoEx = exemplo.vetor.get(f);
          if (pesoEx !== undefined) dot += peso * pesoEx;
        }
        const sim = dot / (norma * exemplo.norma);
        const atual = melhorCosseno.get(exemplo.intentId) ?? 0;
        if (sim > atual) melhorCosseno.set(exemplo.intentId, sim);
      }
    }

    // 2. Probabilidade posterior via Naive Bayes Multinomial (log-softmax)
    const V = Math.max(1, this.vocabularioFeatures.size);
    const logProbs = new Map();
    let maxLog = -Infinity;

    for (const intentId of this.intents.keys()) {
      const contagem = this.nbContagemPorClasse.get(intentId);
      const totalClasse = this.nbTotalTokensPorClasse.get(intentId) ?? 0;
      let logP = this.nbPrior.get(intentId) ?? 0;

      for (const f of features) {
        if (!this.vocabularioFeatures.has(f)) continue;
        const c = contagem.get(f) ?? 0;
        logP += Math.log((c + 1) / (totalClasse + V));
      }

      logProbs.set(intentId, logP);
      if (logP > maxLog) maxLog = logP;
    }

    let somaExp = 0;
    const probsNB = new Map();
    for (const [intentId, lp] of logProbs.entries()) {
      const e = Math.exp(lp - maxLog);
      probsNB.set(intentId, e);
      somaExp += e;
    }

    // 3. Combina Cosseno (70%) + Naive Bayes (30%)
    const resultados = [];
    for (const intentId of this.intents.keys()) {
      const cos = melhorCosseno.get(intentId) ?? 0;
      const nb = somaExp > 0 ? (probsNB.get(intentId) ?? 0) / somaExp : 0;
      const confianca = Number((cos * 0.72 + nb * 0.28).toFixed(3));
      resultados.push({
        intentId,
        confianca,
        cosseno: Number(cos.toFixed(3)),
        naiveBayes: Number(nb.toFixed(3)),
      });
    }

    resultados.sort((a, b) => b.confianca - a.confianca);
    return resultados;
  }
}
