import { SaraBrain } from './brain/saraBrain.mjs';

const STORAGE_FRASES = 'sara_mobile_frases_aprendidas_v1';
const brain = new SaraBrain({ nomeUsuario: 'Renan' });

// Restaura frases ensinadas anteriormente no celular
try {
  const salvas = JSON.parse(localStorage.getItem(STORAGE_FRASES) || '[]');
  for (const item of salvas) {
    if (item?.frase && item?.intentId) {
      brain.aprenderFrase(item.frase, item.intentId);
    }
  }
} catch {
  // ignora
}

const chatFeed = document.getElementById('chatFeed');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const coreBtn = document.getElementById('coreBtn');
const hudCanvas = document.getElementById('hudCanvas');
const hudTag = document.getElementById('hudTag');
const hudTitle = document.getElementById('hudTitle');
const toggleVoz = document.getElementById('toggleVoz');
const devicesGrid = document.getElementById('devicesGrid');
const xrayPanel = document.getElementById('xrayPanel');
const teachForm = document.getElementById('teachForm');
const teachPhrase = document.getElementById('teachPhrase');
const teachIntent = document.getElementById('teachIntent');
const teachFeedback = document.getElementById('teachFeedback');

// --- Canvas Holografico S.A.R.A ---
const ctx = hudCanvas.getContext('2d');
let hudState = 'idle'; // idle | listening | thinking | speaking
let angle = 0;

function drawCore() {
  const w = hudCanvas.width;
  const h = hudCanvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const pulse = hudState === 'speaking' || hudState === 'listening' ? 0.5 + 0.5 * Math.sin(angle * 4) : 0.15;

  ctx.clearRect(0, 0, w, h);

  const primary =
    hudState === 'listening'
      ? '#2dd4bf'
      : hudState === 'speaking'
        ? '#34d399'
        : hudState === 'thinking'
          ? '#a78bfa'
          : '#22d3ee';

  angle += hudState === 'idle' ? 0.018 : 0.05;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.strokeStyle = primary;
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 6; i++) {
    const start = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.arc(0, 0, 64 + pulse * 8, start, start + Math.PI / 5);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-angle * 1.4);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, 48 + pulse * 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  const coreR = 23 + pulse * 8;
  const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, coreR);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.45, primary);
  grad.addColorStop(1, 'rgba(3, 7, 18, 0.1)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
  ctx.fill();

  requestAnimationFrame(drawCore);
}
drawCore();

function setHud(state, tag, titulo) {
  hudState = state;
  hudTag.textContent = tag;
  hudTitle.textContent = titulo;
}

function falar(texto) {
  if (!toggleVoz.checked || !texto || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const voices = window.speechSynthesis.getVoices();
  const ptVoice =
    voices.find((v) => /pt[-_]br/i.test(v.lang) && /natural|online|francisca|thalita|google/i.test(v.name)) ||
    voices.find((v) => /^pt/i.test(v.lang));

  const utter = new SpeechSynthesisUtterance(texto);
  if (ptVoice) utter.voice = ptVoice;
  utter.lang = 'pt-BR';
  utter.rate = 1.05;
  utter.pitch = 1.04;
  utter.onstart = () => setHud('speaking', 'VOZ ATIVA', 'S.A.R.A falando...');
  utter.onend = () => setHud('idle', 'ONLINE • TOQUE NO NÚCLEO PARA FALAR', 'Pronta, Renan');
  utter.onerror = () => setHud('idle', 'ONLINE • TOQUE NO NÚCLEO PARA FALAR', 'Pronta, Renan');
  window.speechSynthesis.speak(utter);
}

function adicionarMensagem(autor, texto, acoes = []) {
  const div = document.createElement('div');
  div.className = `msg ${autor}`;
  div.textContent = texto;

  if (autor === 'sara' && acoes.length > 0) {
    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    for (const ac of acoes) {
      const pill = document.createElement('span');
      pill.className = 'pill';
      pill.textContent = `${ac.dispositivo.toUpperCase()}: ${ac.tecla ?? ac.acao}${ac.temperatura ? ` (${ac.temperatura}°C)` : ''}`;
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
      titulo: '📺 TV Philips',
      on: estado.tv.ligada,
      detalhe: estado.tv.ligada ? `Ligada • ${estado.tv.appAtual} • Vol ${estado.tv.volume}` : 'Desligada',
    },
    {
      titulo: '❄️ Ar Midea',
      on: estado.ar.ligado,
      detalhe: estado.ar.ligado ? `Ligado • ${estado.ar.temperatura}°C` : `Desligado (${estado.ar.temperatura}°C)`,
    },
    {
      titulo: '💡 Lâmpada',
      on: estado.lampada.acesa,
      detalhe: estado.lampada.acesa ? 'Acesa' : 'Apagada',
    },
    {
      titulo: '🔌 Tomada 3D',
      on: estado.tomada.ligada,
      detalhe: estado.tomada.ligada ? 'Ligada' : 'Desligada',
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
  const correcoes =
    diag.correcoes.length > 0
      ? diag.correcoes.map((c) => `<code>${c.original} → ${c.corrigido}</code>`).join(', ')
      : '<span class="muted">Nenhuma</span>';

  const top3 = diag.top3
    .map((item) => {
      const pct = Math.round(item.confianca * 100);
      return `
        <div class="bar-wrap">
          <span style="width:130px;overflow:hidden;text-overflow:ellipsis;">${item.intentId}</span>
          <div class="bar-bg"><div class="bar-fill" style="width:${pct}%"></div></div>
          <strong>${pct}%</strong>
        </div>`;
    })
    .join('');

  xrayPanel.innerHTML = `
    <div class="xray-row">
      <strong>Texto corrigido:</strong> ${diag.textoCorrigido || '—'}<br />
      <strong>Correções fuzzy:</strong> ${correcoes}
    </div>
    <div class="xray-row">
      <strong>Decisão:</strong> <code>${diag.modoDecisao}</code>
    </div>
    <div class="xray-row">
      <strong>Top 3 Intenções:</strong>
      ${top3}
    </div>
  `;
}

function processar(texto) {
  const limpo = String(texto ?? '').trim();
  if (!limpo) return;
  adicionarMensagem('user', limpo);
  setHud('thinking', 'ANALISANDO', 'Processando...');

  const res = brain.conversar(limpo);
  adicionarMensagem('sara', res.resposta, res.acoes);
  renderizarCasa(res.estadoCasa);
  renderizarRaioX(res.diagnostico);
  falar(res.resposta);
}

// Microfone nativo do celular (Android Chrome / Capacitor WebView)
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;

coreBtn.addEventListener('click', () => {
  if (!SpeechRec) {
    setHud('idle', 'USE O CAMPO DE TEXTO', 'Microfone não suportado neste navegador');
    chatInput.focus();
    return;
  }
  if (!rec) {
    rec = new SpeechRec();
    rec.lang = 'pt-BR';
    rec.interimResults = false;
    rec.onstart = () => setHud('listening', 'OUVINDO VOCÊ...', 'Fale agora em português');
    rec.onresult = (ev) => {
      const falado = ev.results?.[0]?.[0]?.transcript || '';
      if (falado) processar(falado);
    };
    rec.onerror = () => setHud('idle', 'ONLINE • TOQUE NO NÚCLEO PARA FALAR', 'Não captei o áudio, tente de novo');
    rec.onend = () => {
      if (hudState === 'listening') setHud('idle', 'ONLINE • TOQUE NO NÚCLEO PARA FALAR', 'Pronta, Renan');
    };
  }
  rec.start();
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = chatInput.value;
  chatInput.value = '';
  processar(txt);
});

document.getElementById('chipsContainer').addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (btn) processar(btn.dataset.msg);
});

document.getElementById('assistGrid').addEventListener('click', (e) => {
  const btn = e.target.closest('.assist-btn');
  if (!btn) return;
  processar(btn.dataset.cmd);
});

// Navegacao entre abas inferiores
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-view').forEach((v) => v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add('active');
  });
});

// Treino ao vivo persistido no celular
function preencherIntents() {
  const intents = brain.listarIntents();
  teachIntent.innerHTML = intents
    .map((i) => `<option value="${i.id}">${i.id} (${i.totalExemplos} ex.)</option>`)
    .join('');
}

teachForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const frase = teachPhrase.value.trim();
  const intentId = teachIntent.value;
  if (!frase || !intentId) return;

  if (brain.aprenderFrase(frase, intentId)) {
    try {
      const lista = JSON.parse(localStorage.getItem(STORAGE_FRASES) || '[]');
      lista.push({ frase, intentId });
      localStorage.setItem(STORAGE_FRASES, JSON.stringify(lista));
    } catch {
      // ignora
    }
    teachFeedback.textContent = `Aprendido e salvo no celular: "${frase}" → ${intentId}`;
    teachPhrase.value = '';
    preencherIntents();
  }
});

// Registra Service Worker para instalacao PWA offline
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// Inicializacao
renderizarCasa(brain.obterEstadoCasa());
preencherIntents();
adicionarMensagem(
  'sara',
  'Olá, Renan! S.A.R.A 2.0 Mobile pronta. Toque no núcleo holográfico para falar comigo ou use os botões assistivos na aba Casa.'
);
