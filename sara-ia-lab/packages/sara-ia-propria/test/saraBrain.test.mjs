import assert from 'node:assert/strict';
import test from 'node:test';
import { SaraBrain } from '../src/saraBrain.mjs';

test('corrige erros de voz (fuzzy + fonetico) e aumenta volume da TV', () => {
  const brain = new SaraBrain();
  const res = brain.conversar('zara almenta o bolume da teve');
  assert.equal(res.diagnostico.intentDetectada, 'tv_volume_mais');
  assert.ok(res.diagnostico.correcoes.length >= 2);
  assert.equal(res.acoes[0].tecla, 'volume_mais');
});

test('conversa multi-turno: calor -> confirmacao com ajuste de temperatura', () => {
  const brain = new SaraBrain();
  const turno1 = brain.conversar('sara esta muito quente aqui');
  assert.equal(turno1.diagnostico.intentDetectada, 'sensacao_calor');
  assert.equal(turno1.acoes.length, 0);

  const turno2 = brain.conversar('sim poe em 20');
  assert.equal(turno2.estadoCasa.ar.ligado, true);
  assert.equal(turno2.estadoCasa.ar.temperatura, 20);
});

test('pesquisa no YouTube extrai termo e liga TV automaticamente', () => {
  const brain = new SaraBrain();
  const res = brain.conversar('pesquisa musica de chuva no iutube');
  assert.equal(res.diagnostico.intentDetectada, 'tv_youtube_pesquisar');
  assert.equal(res.acoes[0].texto, 'musica de chuva');
  assert.equal(res.estadoCasa.tv.appAtual, 'YouTube');
});

test('aprendizado ao vivo retreina modelo instantaneamente', () => {
  const brain = new SaraBrain();
  brain.aprenderFrase('bota um gelo nessa sala', 'ar_ligar');
  const res = brain.conversar('bota um gelo nessa sala');
  assert.equal(res.diagnostico.intentDetectada, 'ar_ligar');
  assert.equal(res.estadoCasa.ar.ligado, true);
});
