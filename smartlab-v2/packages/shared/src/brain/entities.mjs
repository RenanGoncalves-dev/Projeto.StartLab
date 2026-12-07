/**
 * Extrator de entidades em Portugues (temperaturas, passos de volume, busca YouTube, musicas).
 */

const NUMEROS_PT = new Map([
  ['um', 1], ['uma', 1], ['dois', 2], ['duas', 2], ['tres', 3], ['quatro', 4],
  ['cinco', 5], ['seis', 6], ['sete', 7], ['oito', 8], ['nove', 9], ['dez', 10],
  ['dezessete', 17], ['dezoito', 18], ['dezenove', 19], ['vinte', 20],
  ['vinte e um', 21], ['vinte e dois', 22], ['vinte e tres', 23], ['vinte e quatro', 24],
  ['vinte e cinco', 25], ['vinte e seis', 26], ['vinte e sete', 27], ['vinte e oito', 28],
]);

const MUSICAS_BUZZER = [
  { id: 'mario', titulo: 'Super Mario', palavras: ['mario', 'super mario'] },
  { id: 'evangelion', titulo: 'Evangelion', palavras: ['evangelion', 'eva', 'anime'] },
  { id: 'imperial', titulo: 'Marcha Imperial', palavras: ['imperial', 'star wars', 'vader'] },
  { id: 'tetris', titulo: 'Tetris', palavras: ['tetris'] },
  { id: 'zelda', titulo: 'Zelda', palavras: ['zelda', 'ocarina', 'tempo'] },
];

export function extrairEntidades(textoCorrigido) {
  const entidades = {};

  // 1. Numero (digito ou por extenso)
  const matchDigito = textoCorrigido.match(/\b(\d{1,2})\b/);
  if (matchDigito) {
    entidades.numero = Number(matchDigito[1]);
  } else {
    for (const [palavra, valor] of NUMEROS_PT.entries()) {
      if (new RegExp(`\\b${palavra}\\b`).test(textoCorrigido)) {
        entidades.numero = valor;
        break;
      }
    }
  }

  // 2. Temperatura valida para Ar Midea (17 a 30)
  if (
    entidades.numero !== undefined &&
    entidades.numero >= 17 &&
    entidades.numero <= 30 &&
    /(?:grau|ar|temperatura|poe|coloca|deixa|ajusta|muda)/.test(textoCorrigido)
  ) {
    entidades.temperatura = entidades.numero;
  }

  // 3. Termo de pesquisa no YouTube
  const matchYt = textoCorrigido.match(
    /\b(?:pesquis\w*|procur\w*|busc\w*|coloc\w*|assist\w*)\s+(.+?)\s+(?:no|na)\s+youtube\b/
  );
  if (matchYt && matchYt[1]) {
    entidades.buscaYoutube = matchYt[1].trim();
  }

  // 4. Musica do Buzzer
  for (const musica of MUSICAS_BUZZER) {
    if (musica.palavras.some((p) => textoCorrigido.includes(p))) {
      entidades.musica = musica;
      break;
    }
  }

  // 5. Direcao (para ajustes continuos como "aumenta mais" / "abaixa mais")
  if (/\b(?:aumenta|sobe|mais alto|mais)\b/.test(textoCorrigido)) {
    entidades.direcao = 'mais';
  } else if (/\b(?:abaixa|diminui|reduz|menos|baixa)\b/.test(textoCorrigido)) {
    entidades.direcao = 'menos';
  }

  return entidades;
}
