import { describe, expect, it } from 'vitest';
import {
  CentralPeersResponseSchema,
  SaraEngine,
  computeSafePrinterCycle,
  parseResilientJson,
  type NodeKey,
} from '../src/index.js';

describe('SaraEngine (v2 Central ESP-NOW)', () => {
  function createHarness(fixedDate = new Date(2026, 11, 4, 10, 15, 0)) {
    const calls: Array<{ node: NodeKey; cmd: string }> = [];
    const scenes: string[] = [];
    let tomadaState = { on: false, state: 'OFF', stateLabel: 'Desligada' };
    let bocalState = { on: false, timerActive: false, remainingSec: 0 };

    const engine = new SaraEngine({
      delayFn: async () => undefined,
      nowFn: () => fixedDate,
      transport: {
        async sendNodeCommand(node, cmd) {
          calls.push({ node, cmd });
          if (node === 'tomada' && cmd === 'status') return tomadaState;
          if (node === 'tomada' && cmd.startsWith('start:')) {
            tomadaState = { on: true, state: 'PRINTING', stateLabel: 'Imprimindo' };
            return tomadaState;
          }
          if (node === 'bocal' && cmd === 'status') return bocalState;
          if (node === 'bocal' && cmd.startsWith('timer:')) {
            bocalState = { on: true, timerActive: true, remainingSec: Number(cmd.split(':')[1]) };
            return bocalState;
          }
          if (node === 'bocal' && cmd === 'on') {
            bocalState = { on: true, timerActive: false, remainingSec: 0 };
            return bocalState;
          }
          return { ok: true };
        },
        async runScene(sceneId) {
          scenes.push(sceneId);
          return { ok: true, scene: sceneId };
        },
      },
    });

    return { engine, calls, scenes };
  }

  it('responde a identidade oficial ao perguntar quem é', async () => {
    const { engine } = createHarness();
    const expected = 'Eu sou a SARA, sistema de automação residencial assistivo.';
    for (const q of ['Quem é você?', 'SARA, quem é você?', 'quem e voce', 'O que significa SARA?']) {
      const res = await engine.executeTranscript(q, { requireWakeWord: q.toLowerCase().includes('sara') });
      expect(res.handled).toBe(true);
      expect(res.spokenReply).toBe(expected);
    }
  });

  it('responde perguntas genéricas, hora, data e saudações', async () => {
    const { engine } = createHarness();
    const cap = await engine.executeTranscript('O que você é capaz de fazer?', { requireWakeWord: false });
    expect(cap.spokenReply).toContain('Central ESP-NOW');

    const time = await engine.executeTranscript('Que horas são?', { requireWakeWord: false });
    expect(time.spokenReply).toBe('Agora são 10 horas e 15 minutos.');

    const date = await engine.executeTranscript('Que dia é hoje?', { requireWakeWord: false });
    expect(date.spokenReply).toBe('Hoje é sexta-feira, 4 de dezembro de 2026.');

    const greet = await engine.executeTranscript('SARA, bom dia e acende a luz', { requireWakeWord: true });
    expect(greet.spokenReply).toBe('Bom dia! Como posso ajudar? Acendi a luz.');
  });

  it('executa cenas pela Central e respeita pré-condições da TV e Tomada 3D', async () => {
    const { engine, calls, scenes } = createHarness();

    const cinema = await engine.executeTranscript('SARA, ativar modo cinema', { requireWakeWord: true });
    expect(cinema.spokenReply).toContain('Modo Cinema');
    expect(scenes).toEqual(['cinema']);

    const tv = await engine.executeTranscript('SARA, ligue a TV e coloque no YouTube', { requireWakeWord: true });
    expect(tv.spokenReply).toBe('Liguei a TV. Abri o YouTube na TV.');
    expect(calls.filter((c) => c.node === 'tv').map((c) => c.cmd)).toEqual(['tv:on', 'tv:youtube']);

    const p1 = await engine.executeTranscript('iniciar impressao 2 horas', { requireWakeWord: false });
    expect(p1.spokenReply).toContain('margem segura');
    expect(calls).toContainEqual({ node: 'tomada', cmd: 'start:7200,720,120,480' });

    const p2 = await engine.executeTranscript('iniciar impressao 1 hora', { requireWakeWord: false });
    expect(p2.spokenReply).toContain('já tem um ciclo ativo');
  });

  it('calcula margem segura automatica da impressora para diferentes duracoes', () => {
    expect(computeSafePrinterCycle(10)).toMatchObject({
      printSec: 10,
      marginSec: 5,
      postCalibSec: 5,
      cooldownSec: 10,
      totalSec: 30,
    });
    expect(computeSafePrinterCycle(1800)).toMatchObject({
      printSec: 1800,
      marginSec: 180,
      postCalibSec: 120,
      cooldownSec: 300,
      totalSec: 2400,
    });
    expect(computeSafePrinterCycle(3600)).toMatchObject({
      printSec: 3600,
      marginSec: 360,
      postCalibSec: 120,
      cooldownSec: 300,
      totalSec: 4380,
    });
    expect(computeSafePrinterCycle(7200)).toMatchObject({
      printSec: 7200,
      marginSec: 720,
      postCalibSec: 120,
      cooldownSec: 480,
      totalSec: 8520,
    });
    expect(computeSafePrinterCycle(14400)).toMatchObject({
      printSec: 14400,
      marginSec: 900,
      postCalibSec: 120,
      cooldownSec: 720,
      totalSec: 16140,
    });
  });

  it('valida payload de peers da Central com Zod', () => {
    const parsed = CentralPeersResponseSchema.parse({
      ok: true,
      self: { mac: 'AA:BB:CC:DD:EE:00', role: 'central', name: 'SmartLab-Central', channel: 1 },
      peers: [
        { mac: 'AA:BB:CC:DD:EE:01', role: 'bocal', name: 'SmartLab-Bocal', status: 'on=1', ageSec: 2, proto: 2, online: true },
      ],
    });
    expect(parsed.peers).toHaveLength(1);
    expect(parsed.peers[0].proto).toBe(2);
  });

  it('repara respostas JSON truncadas de nós proto v1', () => {
    const tvTruncated =
      '{"ok":true,"profile":1,"necSub":0,"profileName":"Philips 58PUG6654/78 (RC6 20-bit)","lastSignal":"Nenhum comando enviado ainda.';
    const tvParsed = parseResilientJson(tvTruncated);
    expect(tvParsed.ok).toBe(true);
    expect(tvParsed.profile).toBe(1);
    expect(tvParsed.profileName).toBe('Philips 58PUG6654/78 (RC6 20-bit)');

    const tomadaTruncated =
      '{"on":false,"state":"OFF","stateLabel":"Desligada","remainingSec":0,"remainingMs":0,"stageTotalSec":0,"printSec":60,"marginSec"';
    const tomadaParsed = parseResilientJson(tomadaTruncated);
    expect(tomadaParsed.on).toBe(false);
    expect(tomadaParsed.state).toBe('OFF');
    expect(tomadaParsed.stateLabel).toBe('Desligada');
  });

  it('corrige erros fuzzy/foneticos pelo SaraBrain e envia comando real para a TV', async () => {
    const { engine, calls } = createHarness();
    const res = await engine.executeTranscript('zara almenta o bolume da teve', { requireWakeWord: true });
    expect(res.handled).toBe(true);
    expect(res.brainDiagnostic).not.toBeNull();
    expect(res.brainDiagnostic!.intentDetectada).toBe('tv_volume_mais');
    expect(res.brainDiagnostic!.correcoes.length).toBeGreaterThanOrEqual(2);
    expect(calls.filter((c) => c.node === 'tv').map((c) => c.cmd)).toEqual([
      'tv:on',
      'tv:vol_up',
      'tv:vol_up',
    ]);
  });

  it('sincroniza estado da TV por voz sem emitir IR e respeita estado retornado pela placa', async () => {
    const { engine, calls } = createHarness();

    const syncOn = await engine.executeTranscript('SARA, a TV já está ligada', { requireWakeWord: true });
    expect(syncOn.spokenReply).toContain('sem enviar infravermelho');
    expect(calls).toContainEqual({ node: 'tv', cmd: 'tv:sync:on' });
    expect(engine.state.tv.powerKnown).toBe(true);
    expect(engine.state.tv.powerOn).toBe(true);

    const callsBeforeOn = calls.length;
    const redundantOn = await engine.executeTranscript('SARA, ligue a TV', { requireWakeWord: true });
    expect(redundantOn.spokenReply).toBe('A TV já está ligada.');
    expect(calls).toHaveLength(callsBeforeOn);

    const syncOff = await engine.executeTranscript('SARA, a TV está desligada', { requireWakeWord: true });
    expect(syncOff.spokenReply).toContain('sem enviar infravermelho');
    expect(calls).toContainEqual({ node: 'tv', cmd: 'tv:sync:off' });
    expect(engine.state.tv.powerOn).toBe(false);

    const callsBeforeOff = calls.length;
    const redundantOff = await engine.executeTranscript('SARA, desligue a TV', { requireWakeWord: true });
    expect(redundantOff.spokenReply).toBe('A TV já está desligada.');
    expect(calls).toHaveLength(callsBeforeOff);
  });

  it('evita toggle duplo quando o firmware responde STATE e faz fallback para firmware legado', async () => {
    const fwStateCalls: string[] = [];
    const fwStateEngine = new SaraEngine({
      delayFn: async () => undefined,
      transport: {
        async sendNodeCommand(_node, cmd) {
          fwStateCalls.push(cmd);
          if (cmd === 'tv:on') {
            return { ok: true, protocol: 'STATE', powerOn: true, powerKnown: true };
          }
          return { ok: true };
        },
      },
    });
    const r1 = await fwStateEngine.executeTranscript('SARA, ligue a TV', { requireWakeWord: true });
    expect(r1.spokenReply).toBe('A TV já está ligada.');
    expect(fwStateEngine.state.tv.powerOn).toBe(true);
    expect(fwStateCalls).toEqual(['tv:on']);

    const legacyCalls: string[] = [];
    const legacyEngine = new SaraEngine({
      delayFn: async () => undefined,
      transport: {
        async sendNodeCommand(_node, cmd) {
          legacyCalls.push(cmd);
          if (cmd === 'tv:on') {
            return { ok: false, message: 'Botão não mapeado no Perfil B (RC6).' };
          }
          return { ok: true };
        },
      },
    });
    const r2 = await legacyEngine.executeTranscript('SARA, ligue a TV', { requireWakeWord: true });
    expect(r2.spokenReply).toBe('Liguei a TV.');
    expect(legacyCalls).toEqual(['tv:on', 'tv:power']);
  });

  it('aprende nova frase ao vivo pelo SaraBrain e aciona o bocal na Central', async () => {
    const { engine, calls } = createHarness();
    const learned = engine.learnPhrase('acende o laboratorio todo', 'lampada_ligar');
    expect(learned).toBe(true);
    expect(engine.getLearnedPhrases()).toHaveLength(1);

    const res = await engine.executeTranscript('acende o laboratorio todo', { requireWakeWord: false });
    expect(res.handled).toBe(true);
    expect(res.brainDiagnostic?.intentDetectada).toBe('lampada_ligar');
    expect(calls).toContainEqual({ node: 'bocal', cmd: 'on' });
  });

  it('mantem contexto multi-turno no SaraBrain quando aguarda confirmacao', async () => {
    const { engine } = createHarness();
    const turno1 = await engine.executeTranscript('ta muito quente aqui', { requireWakeWord: false });
    expect(turno1.handled).toBe(true);
    expect(turno1.brainDiagnostic?.intentDetectada).toBe('sensacao_calor');

    const turno2 = await engine.executeTranscript('sim poe em 20', { requireWakeWord: false });
    expect(turno2.handled).toBe(true);
    expect(turno2.brainDiagnostic?.modoDecisao).toBe('contexto_ajustado');
    expect(turno2.spokenReply).toContain('20 graus');
  });
});
