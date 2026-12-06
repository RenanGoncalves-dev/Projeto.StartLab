/**
 * SaraBrain — Motor Conversacional Proprio da S.A.R.A (Zero APIs externas).
 * Personalidade estilo J.A.R.V.I.S. / F.R.I.D.A.Y.: natural, acolhedora, proativa e consciente de contexto.
 */

import { ClassificadorProprio } from './classifier.mjs';
import { extrairEntidades } from './entities.mjs';
import { corrigirErrosDeVoz, extrairWakeWord, normalizarTexto } from './fuzzy.mjs';
import { INTENTS_INICIAIS } from './intents.mjs';

const LIMIAR_EXECUCAO = 0.54;
const LIMIAR_CONFIRMACAO = 0.34;

function escolherVariacao(lista) {
  return lista[Math.floor(Math.random() * lista.length)];
}

function saudacaoPorHorario(agora = new Date()) {
  const h = agora.getHours();
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

export class SaraBrain {
  constructor(opcoes = {}) {
    this.nomeUsuario = opcoes.nomeUsuario ?? 'Renan';
    this.dataset = INTENTS_INICIAIS.map((item) => ({
      ...item,
      exemplos: [...item.exemplos],
    }));
    this.classificador = new ClassificadorProprio();
    this.classificador.treinar(this.dataset);

    this.estadoCasa = {
      tv: { ligada: false, volume: 18, mudo: false, appAtual: 'TV', ultimaBusca: '' },
      ar: { ligado: false, temperatura: 22 },
      lampada: { acesa: false },
      tomada: { ligada: false },
      buzzer: { tocando: '' },
      ...(opcoes.estadoInicial ?? {}),
    };

    this.memoria = {
      ultimoDispositivo: null,
      acaoPendente: null,
      turnos: 0,
    };
  }

  aprenderFrase(frase, intentId) {
    const alvo = this.dataset.find((i) => i.id === intentId);
    if (!alvo) {
      throw new Error(`Intencao desconhecida: ${intentId}`);
    }
    const limpa = normalizarTexto(frase);
    if (!limpa) return false;
    if (!alvo.exemplos.includes(limpa)) {
      alvo.exemplos.push(limpa);
      this.classificador.treinar(this.dataset);
    }
    return true;
  }

  listarIntents() {
    return this.dataset.map((i) => ({
      id: i.id,
      categoria: i.categoria,
      descricao: i.descricao,
      totalExemplos: i.exemplos.length,
    }));
  }

  obterEstadoCasa() {
    return structuredClone(this.estadoCasa);
  }

  conversar(textoBruto, agora = new Date()) {
    this.memoria.turnos += 1;
    const nome = this.nomeUsuario;

    // 1. Correcao fuzzy de erros de voz usando o vocabulario treinado
    const prep = corrigirErrosDeVoz(textoBruto, this.classificador.vocabularioPalavras);
    const { teveWakeWord, textoLimpo } = extrairWakeWord(prep.textoCorrigido);
    const tokensParaClassificar = textoLimpo.split(' ').filter(Boolean);

    // 2. Extracao de entidades
    const entidades = extrairEntidades(textoLimpo);

    // 3. Classificacao pelo motor proprio TF-IDF + Naive Bayes
    const ranking = this.classificador.classificar(tokensParaClassificar);
    const melhor = ranking[0] ?? { intentId: 'desconhecida', confianca: 0, cosseno: 0, naiveBayes: 0 };
    const top3 = ranking.slice(0, 3);

    const diagnostico = {
      textoOriginal: textoBruto,
      textoCorrigido: prep.textoCorrigido,
      teveWakeWord,
      correcoes: prep.correcoes,
      entidades,
      intentDetectada: melhor.intentId,
      confianca: melhor.confianca,
      top3,
      modoDecisao: 'desconhecido',
    };

    // 4. Se ha uma acao pendente aguardando confirmacao do usuario
    if (this.memoria.acaoPendente) {
      if (melhor.intentId === 'confirmacao' && melhor.confianca >= 0.4) {
        const pendente = this.memoria.acaoPendente;
        this.memoria.acaoPendente = null;
        const entidadesMescladas = { ...pendente.entidades, ...entidades };
        const exec = this._executarIntencao(pendente.intentId, entidadesMescladas, agora);
        diagnostico.modoDecisao = 'confirmacao_executada';
        return { ...exec, diagnostico, estadoCasa: this.obterEstadoCasa() };
      }

      if (melhor.intentId === 'negacao' && melhor.confianca >= 0.4) {
        this.memoria.acaoPendente = null;
        diagnostico.modoDecisao = 'cancelado_pelo_usuario';
        return {
          resposta: `Combinado, ${nome}. Deixei tudo como estava — qualquer coisa, é só chamar.`,
          acoes: [],
          diagnostico,
          estadoCasa: this.obterEstadoCasa(),
        };
      }

      if (
        this.memoria.acaoPendente.intentId === 'ar_ligar' &&
        entidades.numero !== undefined &&
        entidades.numero >= 17 &&
        entidades.numero <= 30
      ) {
        this.memoria.acaoPendente = null;
        const exec = this._executarIntencao('ar_ligar', { temperatura: entidades.numero }, agora);
        diagnostico.modoDecisao = 'contexto_ajustado';
        return { ...exec, diagnostico, estadoCasa: this.obterEstadoCasa() };
      }
    }

    // Atalho para pesquisa explicita no YouTube
    if (entidades.buscaYoutube) {
      this.memoria.acaoPendente = null;
      const exec = this._executarIntencao('tv_youtube_pesquisar', entidades, agora);
      diagnostico.intentDetectada = 'tv_youtube_pesquisar';
      diagnostico.confianca = Math.max(melhor.confianca, 0.92);
      diagnostico.modoDecisao = 'execucao_direta';
      return { ...exec, diagnostico, estadoCasa: this.obterEstadoCasa() };
    }

    // 5. Decisao por limiar de confianca
    if (melhor.confianca >= LIMIAR_EXECUCAO) {
      this.memoria.acaoPendente = null;
      const exec = this._executarIntencao(melhor.intentId, entidades, agora);
      diagnostico.modoDecisao = 'execucao_direta';
      return { ...exec, diagnostico, estadoCasa: this.obterEstadoCasa() };
    }

    if (melhor.confianca >= LIMIAR_CONFIRMACAO && melhor.intentId !== 'confirmacao' && melhor.intentId !== 'negacao') {
      const meta = this.dataset.find((i) => i.id === melhor.intentId);
      this.memoria.acaoPendente = {
        intentId: melhor.intentId,
        entidades,
        descricao: meta?.descricao ?? melhor.intentId,
      };
      diagnostico.modoDecisao = 'pedindo_confirmacao';
      return {
        resposta: `Só para confirmar, ${nome}: você quis dizer "${meta?.descricao ?? melhor.intentId}"? Posso executar agora?`,
        acoes: [],
        diagnostico,
        estadoCasa: this.obterEstadoCasa(),
      };
    }

    diagnostico.modoDecisao = 'nao_entendido';
    return {
      resposta: `Ainda não aprendi essa expressão, ${nome}. Se quiser, pode me ensinar ali no painel lateral ou tentar algo como "modo cinema", "diagnóstico do sistema" ou "tá quente aqui".`,
      acoes: [],
      diagnostico,
      estadoCasa: this.obterEstadoCasa(),
    };
  }

  _executarIntencao(intentId, entidades, agora) {
    const acoes = [];
    const nome = this.nomeUsuario;

    switch (intentId) {
      case 'tv_ligar': {
        this.memoria.ultimoDispositivo = 'tv';
        if (this.estadoCasa.tv.ligada) {
          return {
            resposta: `Pelo meu monitoramento, a TV já está ligada no ${this.estadoCasa.tv.appAtual}, ${nome}. Quer que eu mude o volume ou procure algo no YouTube?`,
            acoes,
          };
        }
        this.estadoCasa.tv.ligada = true;
        acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla: 'power' });
        return {
          resposta: escolherVariacao([
            `Entendido, ${nome}. Ligando a TV Philips agora.`,
            `Prontinho, ${nome}. Já enviei o sinal para ligar a TV.`,
          ]),
          acoes,
        };
      }

      case 'tv_desligar': {
        this.memoria.ultimoDispositivo = 'tv';
        this.estadoCasa.tv.ligada = false;
        acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla: 'power' });
        return {
          resposta: escolherVariacao([
            `Certo, ${nome}. Desliguei a TV para você.`,
            `TV desligada. Se precisar de mais alguma coisa, estou por aqui.`,
          ]),
          acoes,
        };
      }

      case 'tv_volume_mais': {
        this.memoria.ultimoDispositivo = 'tv';
        const passos = Math.min(10, Math.max(1, entidades.numero ?? 2));
        this.estadoCasa.tv.mudo = false;
        this.estadoCasa.tv.volume = Math.min(100, this.estadoCasa.tv.volume + passos * 2);
        acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla: 'volume_mais', passos });
        return {
          resposta: `Aumentei o volume da TV, ${nome} — agora estimado em ${this.estadoCasa.tv.volume}. Se quiser mais alto, basta dizer "mais um pouco".`,
          acoes,
        };
      }

      case 'tv_volume_menos': {
        this.memoria.ultimoDispositivo = 'tv';
        const passos = Math.min(10, Math.max(1, entidades.numero ?? 2));
        this.estadoCasa.tv.volume = Math.max(0, this.estadoCasa.tv.volume - passos * 2);
        acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla: 'volume_menos', passos });
        return {
          resposta: `Abaixei o som da TV para ${this.estadoCasa.tv.volume}. Ficou melhor assim?`,
          acoes,
        };
      }

      case 'tv_mudo': {
        this.memoria.ultimoDispositivo = 'tv';
        this.estadoCasa.tv.mudo = !this.estadoCasa.tv.mudo;
        acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla: 'mudo' });
        return {
          resposta: this.estadoCasa.tv.mudo
            ? `Silenciei a TV, ${nome}.`
            : `Som da TV restaurado, ${nome}.`,
          acoes,
        };
      }

      case 'tv_youtube_abrir': {
        this.memoria.ultimoDispositivo = 'tv';
        if (!this.estadoCasa.tv.ligada) {
          this.estadoCasa.tv.ligada = true;
          acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla: 'power' });
        }
        this.estadoCasa.tv.appAtual = 'YouTube';
        acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla: 'youtube' });
        return {
          resposta: `Abrindo o YouTube na TV, ${nome}. Se quiser que eu já pesquise algum vídeo, é só falar.`,
          acoes,
        };
      }

      case 'tv_youtube_pesquisar': {
        this.memoria.ultimoDispositivo = 'tv';
        const termo = entidades.buscaYoutube || 'musica';
        this.estadoCasa.tv.ligada = true;
        this.estadoCasa.tv.appAtual = 'YouTube';
        this.estadoCasa.tv.ultimaBusca = termo;
        acoes.push({ dispositivo: 'tv', acao: 'pesquisar_youtube', texto: termo });
        return {
          resposta: `Já estou digitando "${termo}" no YouTube da TV para você, ${nome}.`,
          acoes,
        };
      }

      case 'ar_ligar': {
        this.memoria.ultimoDispositivo = 'ar';
        const temp = entidades.temperatura ?? entidades.numero ?? this.estadoCasa.ar.temperatura;
        const tempSegura = Math.min(30, Math.max(17, temp));
        this.estadoCasa.ar.ligado = true;
        this.estadoCasa.ar.temperatura = tempSegura;
        acoes.push({ dispositivo: 'ar', acao: 'ligar', temperatura: tempSegura });
        return {
          resposta: `Entendido, ${nome}. Liguei o ar-condicionado Midea em ${tempSegura} graus — em poucos minutos o ambiente já fica bem mais agradável.`,
          acoes,
        };
      }

      case 'ar_desligar': {
        this.memoria.ultimoDispositivo = 'ar';
        this.estadoCasa.ar.ligado = false;
        acoes.push({ dispositivo: 'ar', acao: 'desligar' });
        return {
          resposta: `Ar-condicionado desligado, ${nome}.`,
          acoes,
        };
      }

      case 'ar_temperatura': {
        this.memoria.ultimoDispositivo = 'ar';
        const temp = entidades.temperatura ?? entidades.numero ?? 22;
        const tempSegura = Math.min(30, Math.max(17, temp));
        this.estadoCasa.ar.ligado = true;
        this.estadoCasa.ar.temperatura = tempSegura;
        acoes.push({ dispositivo: 'ar', acao: 'temperatura', temperatura: tempSegura });
        return {
          resposta: `Temperatura ajustada para ${tempSegura} graus no ar-condicionado, ${nome}.`,
          acoes,
        };
      }

      case 'lampada_ligar': {
        this.memoria.ultimoDispositivo = 'lampada';
        this.estadoCasa.lampada.acesa = true;
        acoes.push({ dispositivo: 'lampada', acao: 'ligar' });
        return { resposta: `Luz acesa, ${nome}. Muito melhor para enxergar agora.`, acoes };
      }

      case 'lampada_desligar': {
        this.memoria.ultimoDispositivo = 'lampada';
        this.estadoCasa.lampada.acesa = false;
        acoes.push({ dispositivo: 'lampada', acao: 'desligar' });
        return { resposta: `Apaguei a luz, ${nome}.`, acoes };
      }

      case 'tomada_ligar': {
        this.memoria.ultimoDispositivo = 'tomada';
        this.estadoCasa.tomada.ligada = true;
        acoes.push({ dispositivo: 'tomada', acao: 'ligar' });
        return { resposta: `Tomada inteligente energizada e pronta, ${nome}.`, acoes };
      }

      case 'tomada_desligar': {
        this.memoria.ultimoDispositivo = 'tomada';
        this.estadoCasa.tomada.ligada = false;
        acoes.push({ dispositivo: 'tomada', acao: 'desligar' });
        return { resposta: `Cortei a energia da tomada inteligente com segurança.`, acoes };
      }

      case 'buzzer_tocar': {
        this.memoria.ultimoDispositivo = 'buzzer';
        const musica = entidades.musica ?? { id: 'mario', titulo: 'Super Mario' };
        this.estadoCasa.buzzer.tocando = musica.titulo;
        acoes.push({ dispositivo: 'buzzer', acao: 'tocar', musica: musica.id });
        return { resposta: `Soltando ${musica.titulo} no buzzer! Boa escolha, ${nome}.`, acoes };
      }

      case 'cena_assistir_tv': {
        this.memoria.ultimoDispositivo = 'tv';
        if (!this.estadoCasa.tv.ligada) {
          this.estadoCasa.tv.ligada = true;
          acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla: 'power' });
        }
        this.estadoCasa.tv.appAtual = 'YouTube';
        this.estadoCasa.lampada.acesa = false;
        acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla: 'youtube' });
        acoes.push({ dispositivo: 'lampada', acao: 'desligar' });
        return {
          resposta: `Modo cinema ativado, ${nome}. Apaguei a luz e deixei a TV pronta no YouTube — bom filme!`,
          acoes,
        };
      }

      case 'cena_dormir': {
        this.estadoCasa.tv.ligada = false;
        this.estadoCasa.lampada.acesa = false;
        this.estadoCasa.ar.ligado = true;
        this.estadoCasa.ar.temperatura = 23;
        acoes.push({ dispositivo: 'tv', acao: 'desligar_se_ligada' });
        acoes.push({ dispositivo: 'lampada', acao: 'desligar' });
        acoes.push({ dispositivo: 'ar', acao: 'ligar', temperatura: 23 });
        return {
          resposta: `Boa noite, ${nome}. Desliguei a TV e a luz, e deixei o ar em 23 graus para você descansar bem.`,
          acoes,
        };
      }

      case 'sensacao_calor': {
        this.memoria.ultimoDispositivo = 'ar';
        this.memoria.acaoPendente = {
          intentId: 'ar_ligar',
          entidades: { temperatura: 22 },
          descricao: 'Ligar o ar-condicionado em 22 graus',
        };
        return {
          resposta: `Percebi que está quente aí, ${nome}. Quer que eu ligue o ar-condicionado em 22 graus, ou prefere outra temperatura?`,
          acoes,
        };
      }

      case 'sensacao_frio': {
        this.memoria.ultimoDispositivo = 'ar';
        this.memoria.acaoPendente = {
          intentId: 'ar_desligar',
          entidades: {},
          descricao: 'Desligar o ar-condicionado',
        };
        return {
          resposta: this.estadoCasa.ar.ligado
            ? `O ar-condicionado está ligado em ${this.estadoCasa.ar.temperatura} graus agora, ${nome}. Quer que eu desligue ele para você?`
            : `Nossa, está frio mesmo! O ar já está desligado por aqui, ${nome}. Precisa que eu ajude com mais alguma coisa?`,
          acoes,
        };
      }

      case 'ajuste_continuo': {
        if (this.memoria.ultimoDispositivo === 'ar') {
          const delta = entidades.direcao === 'menos' ? -1 : 1;
          const novaTemp = Math.min(30, Math.max(17, this.estadoCasa.ar.temperatura + delta));
          this.estadoCasa.ar.ligado = true;
          this.estadoCasa.ar.temperatura = novaTemp;
          acoes.push({ dispositivo: 'ar', acao: 'temperatura', temperatura: novaTemp });
          return { resposta: `Ajustei mais um pouco: o ar agora está em ${novaTemp} graus, ${nome}.`, acoes };
        }
        const tecla = entidades.direcao === 'menos' ? 'volume_menos' : 'volume_mais';
        const delta = entidades.direcao === 'menos' ? -4 : 4;
        this.estadoCasa.tv.volume = Math.min(100, Math.max(0, this.estadoCasa.tv.volume + delta));
        acoes.push({ dispositivo: 'tv', acao: 'tecla', tecla });
        return {
          resposta:
            tecla === 'volume_mais'
              ? `Subi mais um pouco o volume da TV — agora em ${this.estadoCasa.tv.volume}.`
              : `Abaixei mais um pouco o volume da TV — agora em ${this.estadoCasa.tv.volume}.`,
          acoes,
        };
      }

      case 'saudacao': {
        return {
          resposta: `${saudacaoPorHorario(agora)}, ${nome}! Todos os sistemas da casa estão online e prontos. No que posso te ajudar agora?`,
          acoes,
        };
      }

      case 'como_esta': {
        return {
          resposta: `Tudo excelente por aqui, ${nome}! Operando 100% local e pronta para controlar a casa ou conversar com você.`,
          acoes,
        };
      }

      case 'diagnostico_sistema': {
        const totalIntents = this.dataset.length;
        const totalExemplos = this.dataset.reduce((acc, i) => acc + i.exemplos.length, 0);
        const ativos = [
          this.estadoCasa.tv.ligada ? 'TV' : null,
          this.estadoCasa.ar.ligado ? `Ar (${this.estadoCasa.ar.temperatura}°C)` : null,
          this.estadoCasa.lampada.acesa ? 'Lâmpada' : null,
          this.estadoCasa.tomada.ligada ? 'Tomada' : null,
        ].filter(Boolean);
        const resumoAtivos = ativos.length ? ativos.join(', ') : 'nenhum dispositivo ativo no momento';
        return {
          resposta: `Diagnóstico completo, ${nome}: motor próprio operacional com ${totalIntents} intenções e ${totalExemplos} exemplos treinados. Estado presumido da casa: ${resumoAtivos}.`,
          acoes,
        };
      }

      case 'horas': {
        const hh = String(agora.getHours()).padStart(2, '0');
        const mm = String(agora.getMinutes()).padStart(2, '0');
        return {
          resposta: `Agora são ${hh} horas e ${mm} minutos, ${nome}.`,
          acoes,
        };
      }

      case 'agradecimento': {
        return {
          resposta: escolherVariacao([
            `Por nada, ${nome}. Sempre às ordens!`,
            `Imagina, ${nome}. Fico feliz em ajudar.`,
          ]),
          acoes,
        };
      }

      case 'elogio': {
        return {
          resposta: escolherVariacao([
            `Obrigada, ${nome}! Estou evoluindo a cada conversa com você.`,
            `Que bom que gostou, ${nome}! Pode contar comigo sempre.`,
          ]),
          acoes,
        };
      }

      case 'despedida': {
        return {
          resposta: `Até logo, ${nome}. Vou continuar monitorando os dispositivos por aqui.`,
          acoes,
        };
      }

      case 'identidade': {
        return {
          resposta: `Eu sou a S.A.R.A, sua assistente residencial com inteligência própria. Posso controlar a TV, o ar-condicionado, a luz, a tomada, rodar cenas e aprender novas frases com você em tempo real.`,
          acoes,
        };
      }

      case 'status_casa': {
        const tvTxt = this.estadoCasa.tv.ligada
          ? `TV ligada no ${this.estadoCasa.tv.appAtual} (volume ${this.estadoCasa.tv.volume})`
          : 'TV desligada';
        const arTxt = this.estadoCasa.ar.ligado
          ? `ar-condicionado ligado em ${this.estadoCasa.ar.temperatura} graus`
          : 'ar-condicionado desligado';
        const luzTxt = this.estadoCasa.lampada.acesa ? 'luz acesa' : 'luz apagada';
        return {
          resposta: `Resumo da casa, ${nome}: ${tvTxt}, ${arTxt} e ${luzTxt}.`,
          acoes,
        };
      }

      default:
        return {
          resposta: `Entendi o que você disse, ${nome}, mas ainda não tenho uma ação ligada a isso.`,
          acoes,
        };
    }
  }
}
