const chatFeed = document.getElementById('chatFeed');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const devicesGrid = document.getElementById('devicesGrid');
const xrayPanel = document.getElementById('xrayPanel');
const coreTrigger = document.getElementById('coreTrigger');
const hudCanvas = document.getElementById('hudCanvas');
const hudModeTag = document.getElementById('hudModeTag');
const orbEstadoTexto = document.getElementById('orbEstadoTexto');
const orbHint = document.getElementById('orbHint');
const toggleVoz = document.getElementById('toggleVoz');
const voiceSelect = document.getElementById('voiceSelect');
const teachForm = document.getElementById('teachForm');
const teachPhrase = document.getElementById('teachPhrase');
const teachIntent = document.getElementById('teachIntent');
const teachFeedback = document.getElementById('teachFeedback');

// --- Motor Visual Holografico Stark (Canvas + Web Audio Analyser) ---
const ctx = hudCanvas.getContext('2d');
let hudState = 'idle'; // idle | thinking | speaking
let audioCtx = null;
let analyser = null;
let freqData = null;
let currentAudio = null;
let angle = 0;

function getAudioEnergy() {
  if (!analyser || !freqData || hudState !== 'speaking') return 0;
  analyser.getByteFrequencyData(freqData);
  let sum = 0;
  for (let i = 0; i < freqData.length; i++) sum += freqData[i];
  return sum / (freqData.length * 255);
}

function drawStarkCore() {
  const w = hudCanvas.width;
  const h = hudCanvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const energy = getAudioEnergy();

  ctx.clearRect(0, 0, w, h);

  const primary =
    hudState === 'speaking'
      ? '#34d399'
      : hudState === 'thinking'
        ? '#a78bfa'
        : '#22d3ee';

  const speed = hudState === 'speaking' ? 0.045 : hudState === 'thinking' ? 0.06 : 0.015;
  angle += speed;

  // Anel externo segmentado (rotacao horaria)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.strokeStyle = primary;
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 6; i++) {
    const start = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.arc(0, 0, 62 + energy * 10, start, start + Math.PI / 5);
    ctx.stroke();
  }
  ctx.restore();

  // Anel intermediario (rotacao anti-horaria)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-angle * 1.4);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, 48 + energy * 7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Equalizador radial quando a S.A.R.A fala
  const bars = 28;
  for (let i = 0; i < bars; i++) {
    const theta = (i / bars) * Math.PI * 2 + angle * 0.5;
    const bin = freqData && hudState === 'speaking' ? freqData[i % freqData.length] / 255 : 0.12 + 0.06 * Math.sin(angle * 3 + i);
    const r1 = 30;
    const r2 = r1 + 6 + bin * (hudState === 'speaking' ? 22 : 5);
    ctx.strokeStyle = primary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(theta) * r1, cy + Math.sin(theta) * r1);
    ctx.lineTo(cx + Math.cos(theta) * r2, cy + Math.sin(theta) * r2);
    ctx.stroke();
  }

  // Nucleo central brilhante
  const coreRadius = 22 + energy * 8 + Math.sin(angle * 2) * 1.5;
  const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, coreRadius);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.45, primary);
  grad.addColorStop(1, 'rgba(3, 7, 18, 0.1)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, coreRadius, 0, Math.PI * 2);
  ctx.fill();

  requestAnimationFrame(drawStarkCore);
}
drawStarkCore();

function setHudStatus(state, tag, titulo, dica) {
  hudState = state;
  hudModeTag.textContent = tag;
  orbEstadoTexto.textContent = titulo;
  if (dica) orbHint.textContent = dica;
}

async function falar(texto) {
  if (!toggleVoz.checked || !texto) {
    setHudStatus('idle', 'SISTEMA ONLINE • AGUARDANDO', 'Pronta para conversar, Renan', 'Áudio desativado no topo');
    return;
  }

  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }

  setHudStatus('thinking', 'SINTETIZANDO VOZ NEURAL', 'Preparando resposta falada...', 'Gerando áudio PT-BR humanizado');

  try {
    const res = await window.saraApi.falarNeural(texto, voiceSelect.value);
    if (res && res.ok && res.audioBase64) {
      const audio = new Audio(`data:${res.mime};base64,${res.audioBase64}`);
      currentAudio = audio;

      if (!audioCtx) {
        audioCtx = new AudioContext();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        freqData = new Uint8Array(analyser.frequencyBinCount);
      }
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      const source = audioCtx.createMediaElementSource(audio);
      source.connect(analyser);
      analyser.connect(audioCtx.destination);

      setHudStatus('speaking', 'VOZ NEURAL ATIVA', 'S.A.R.A falando...', texto.slice(0, 72));
      audio.onended = () => {
        setHudStatus('idle', 'SISTEMA ONLINE • AGUARDANDO', 'Pronta para conversar, Renan', 'Digite abaixo ou use os comandos rápidos');
      };
      audio.onerror = () => {
        setHudStatus('idle', 'SISTEMA ONLINE • AGUARDANDO', 'Pronta para conversar, Renan', 'Erro ao reproduzir áudio');
      };
      await audio.play();
      return;
    }
  } catch {
    // cai no fallback offline abaixo
  }

  // Fallback offline Linux (spd-say)
  setHudStatus('speaking', 'FALLBACK OFFLINE', 'S.A.R.A falando (modo offline)...', texto.slice(0, 72));
  window.saraApi.falarSistema(texto).finally(() => {
    setTimeout(() => {
      setHudStatus('idle', 'SISTEMA ONLINE • AGUARDANDO', 'Pronta para conversar, Renan', 'Modo offline ativo');
    }, 1800);
  });
}

function adicionarMensagem(autor, texto, acoes = [], modoDecisao = '') {
  const div = document.createElement('div');
  div.className = `msg ${autor}`;
  div.textContent = texto;

  if (autor === 'sara' && (acoes.length > 0 || modoDecisao === 'pedindo_confirmacao')) {
    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    for (const ac of acoes) {
      const pill = document.createElement('span');
      pill.className = 'pill';
      pill.textContent = `${ac.dispositivo.toUpperCase()}: ${ac.tecla ?? ac.acao}${ac.temperatura ? ` (${ac.temperatura}°C)` : ''}${ac.texto ? ` "${ac.texto}"` : ''}`;
      meta.appendChild(pill);
    }
    if (modoDecisao === 'pedindo_confirmacao') {
      const pill = document.createElement('span');
      pill.className = 'pill warn';
      pill.textContent = 'Aguardando confirmação ("sim" / "não")';
      meta.appendChild(pill);
    }
    div.appendChild(meta);
  }

  chatFeed.appendChild(div);
  chatFeed.scrollTop = chatFeed.scrollHeight;
}

function renderizarCasa(estado) {
  const cards = [
    {
      titulo: '📺 TV Philips (IR)',
      on: estado.tv.ligada,
      detalhe: estado.tv.ligada
        ? `Ligada • ${estado.tv.appAtual} • Vol ${estado.tv.volume}${estado.tv.mudo ? ' (Mudo)' : ''}`
        : 'Desligada (presumido)',
    },
    {
      titulo: '❄️ Ar Midea (IR)',
      on: estado.ar.ligado,
      detalhe: estado.ar.ligado ? `Ligado • ${estado.ar.temperatura}°C` : `Desligado (última: ${estado.ar.temperatura}°C)`,
    },
    {
      titulo: '💡 Bocal Lâmpada',
      on: estado.lampada.acesa,
      detalhe: estado.lampada.acesa ? 'Acesa (ESP-NOW)' : 'Apagada',
    },
    {
      titulo: '🔌 Tomada 3D',
      on: estado.tomada.ligada,
      detalhe: estado.tomada.ligada ? 'Ligada (ESP-NOW)' : 'Desligada',
    },
  ];

  devicesGrid.innerHTML = cards
    .map(
      (c) => `
      <div class="device-card ${c.on ? 'on' : ''}">
        <strong>${c.titulo}</strong>
        <span>${c.detalhe}</span>
      </div>`
    )
    .join('');
}

function renderizarRaioX(diag) {
  const correcoesHtml =
    diag.correcoes.length > 0
      ? diag.correcoes.map((c) => `<code>${c.original} → ${c.corrigido}</code> (${c.tipo})`).join(', ')
      : '<span class="muted">Nenhuma correção necessária</span>';

  const top3Html = diag.top3
    .map((item) => {
      const pct = Math.round(item.confianca * 100);
      return `
        <div class="bar-wrap">
          <span style="width: 150px; overflow: hidden; text-overflow: ellipsis;">${item.intentId}</span>
          <div class="bar-bg"><div class="bar-fill" style="width:${pct}%"></div></div>
          <strong style="width: 38px; text-align:right;">${pct}%</strong>
        </div>`;
    })
    .join('');

  xrayPanel.innerHTML = `
    <div class="xray-row">
      <strong>Texto corrigido:</strong> ${diag.textoCorrigido || '—'}<br />
      <strong>Correções fuzzy:</strong> ${correcoesHtml}
    </div>
    <div class="xray-row">
      <strong>Decisão:</strong> <code>${diag.modoDecisao}</code> •
      <strong>Entidades:</strong> <code>${JSON.stringify(diag.entidades)}</code>
    </div>
    <div class="xray-row">
      <strong>Top 3 Intenções (TF-IDF + Naive Bayes):</strong>
      ${top3Html}
    </div>
  `;
}

async function enviarMensagem(texto) {
  const limpo = texto.trim();
  if (!limpo) return;

  adicionarMensagem('user', limpo);
  setHudStatus('thinking', 'ANALISANDO INTENÇÃO', 'Processando no motor próprio...', 'Fuzzy + TF-IDF + Naive Bayes');

  const res = await window.saraApi.conversar(limpo);
  adicionarMensagem('sara', res.resposta, res.acoes, res.diagnostico.modoDecisao);
  renderizarCasa(res.estadoCasa);
  renderizarRaioX(res.diagnostico);
  await falar(res.resposta);
}

chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const texto = chatInput.value;
  chatInput.value = '';
  await enviarMensagem(texto);
});

document.getElementById('chipsContainer').addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  enviarMensagem(btn.dataset.msg || '');
});

coreTrigger.addEventListener('click', () => {
  chatInput.focus();
  falar('Estou ouvindo, Renan. Pode digitar ou escolher um comando para testar minha voz.');
});

teachForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const frase = teachPhrase.value.trim();
  const intentId = teachIntent.value;
  if (!frase || !intentId) return;

  const res = await window.saraApi.aprender(frase, intentId);
  if (res.ok) {
    teachFeedback.textContent = `Aprendido! "${frase}" → ${intentId} (modelo retreinado agora).`;
    teachPhrase.value = '';
    preencherIntents(res.intents);
  }
});

function preencherIntents(intents) {
  const atual = teachIntent.value;
  teachIntent.innerHTML = intents
    .map((i) => `<option value="${i.id}">${i.id} — ${i.descricao} (${i.totalExemplos} ex.)</option>`)
    .join('');
  if (atual) teachIntent.value = atual;
}

async function iniciar() {
  const init = await window.saraApi.obterEstado();
  renderizarCasa(init.estadoCasa);
  preencherIntents(init.intents);
  const boasVindas =
    'Olá, Renan. Núcleo S.A.R.A 2.0 inicializado com voz neural humanizada e inteligência própria. Todos os sistemas da casa estão prontos.';
  adicionarMensagem('sara', boasVindas);
  falar(boasVindas);
}

iniciar();
