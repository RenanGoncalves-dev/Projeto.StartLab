import { describe, expect, it } from 'vitest';
import { CentralPeersResponseSchema, SaraEngine, parseResilientJson, type NodeKey } from '../src/index.js';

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
    expect(calls.filter((c) => c.node === 'tv').map((c) => c.cmd)).toEqual(['tv:power', 'tv:youtube']);

    const p1 = await engine.executeTranscript('iniciar impressao PLA', { requireWakeWord: false });
    expect(p1.spokenReply).toContain('Iniciei o ciclo');

    const p2 = await engine.executeTranscript('iniciar impressao PETG', { requireWakeWord: false });
    expect(p2.spokenReply).toContain('já tem um ciclo ativo');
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
});
