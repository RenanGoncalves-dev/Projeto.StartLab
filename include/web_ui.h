#pragma once

#include <Arduino.h>

// ======================================================================================
// INTERFACE WEB RESPONSIVA (HTML / CSS / JS EM PROGMEM - DARK MODE MOBILE-FIRST)
// ======================================================================================
const char INDEX_HTML[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>Philips Smart IR Remote</title>
  <style>
    :root {
      --bg: #0b1120;
      --surface: #151e32;
      --surface-2: #1e293b;
      --border: #334155;
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --accent-dark: #0284c7;
      --danger: #ef4444;
      --danger-dark: #b91c1c;
      --success: #22c55e;
      --warning: #f59e0b;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      margin: 0;
      padding: 12px 12px 28px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top, #172554 0%, var(--bg) 55%);
      color: var(--text);
      min-height: 100vh;
      display: flex;
      justify-content: center;
    }
    .app {
      width: 100%;
      max-width: 430px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .header {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .header-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .brand {
      font-size: 1.05rem;
      font-weight: 700;
      letter-spacing: 0.3px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--success);
      box-shadow: 0 0 8px var(--success);
      flex-shrink: 0;
    }
    .badge {
      font-size: 0.72rem;
      font-weight: 600;
      padding: 4px 8px;
      border-radius: 999px;
      background: rgba(56, 189, 248, 0.14);
      color: var(--accent);
      border: 1px solid rgba(56, 189, 248, 0.35);
      white-space: nowrap;
    }
    .status-line {
      font-size: 0.78rem;
      color: var(--muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      background: var(--surface);
      padding: 5px;
      border-radius: 14px;
      border: 1px solid var(--border);
    }
    .tab-btn {
      border: none;
      background: transparent;
      color: var(--muted);
      padding: 10px 8px;
      border-radius: 10px;
      font-size: 0.9rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s, color 0.15s;
    }
    .tab-btn.active {
      background: var(--accent-dark);
      color: #fff;
    }
    .panel { display: none; flex-direction: column; gap: 12px; }
    .panel.active { display: flex; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    button.ir-btn {
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      border-radius: 14px;
      font-size: 0.95rem;
      font-weight: 600;
      min-height: 54px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      user-select: none;
      transition: transform 0.08s ease, background 0.12s ease, border-color 0.12s ease;
      box-shadow: 0 3px 0 rgba(0, 0, 0, 0.35);
    }
    button.ir-btn:active {
      transform: scale(0.94);
      background: #293548;
      border-color: var(--accent);
    }
    .btn-power {
      background: linear-gradient(145deg, var(--danger), var(--danger-dark)) !important;
      border-color: #f87171 !important;
      color: #fff !important;
    }
    .btn-accent {
      background: linear-gradient(145deg, #0ea5e9, var(--accent-dark)) !important;
      border-color: var(--accent) !important;
      color: #fff !important;
    }
    .btn-success {
      background: linear-gradient(145deg, #22c55e, #15803d) !important;
      border-color: #4ade80 !important;
      color: #fff !important;
    }
    .btn-warn {
      background: rgba(245, 158, 11, 0.16) !important;
      border-color: rgba(245, 158, 11, 0.5) !important;
      color: #fcd34d !important;
    }
    .top-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; }
    .dpad-wrap { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; padding: 6px 0; }
    .dpad-wrap .ir-btn { min-height: 62px; font-size: 1.05rem; }
    .btn-ok {
      border-radius: 50% !important;
      background: linear-gradient(145deg, #1d4ed8, #1e40af) !important;
      border-color: #60a5fa !important;
      font-size: 1.05rem !important;
      font-weight: 700 !important;
    }
    .btn-side { font-size: 0.82rem !important; color: var(--muted) !important; }
    .rockers { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .rocker-box {
      background: rgba(15, 23, 42, 0.7);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .rocker-label {
      text-align: center;
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.8px;
      color: var(--muted);
    }
    .rocker-box .ir-btn { min-height: 58px; font-size: 1.25rem; }
    .fn-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .fn-grid .ir-btn { min-height: 44px; font-size: 0.78rem; border-radius: 11px; }
    .color-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
    .color-btn {
      min-height: 34px !important;
      border-radius: 10px !important;
      font-size: 0.72rem !important;
      color: #fff !important;
      border-width: 1px !important;
    }
    .c-red    { background: #dc2626 !important; border-color: #f87171 !important; }
    .c-green  { background: #16a34a !important; border-color: #4ade80 !important; }
    .c-yellow { background: #ca8a04 !important; border-color: #facc15 !important; }
    .c-blue   { background: #2563eb !important; border-color: #60a5fa !important; }
    .numpad-toggle { min-height: 42px !important; font-size: 0.85rem !important; color: var(--accent) !important; }
    .numpad-grid { display: none; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .numpad-grid.open { display: grid; }
    .numpad-grid .ir-btn { min-height: 48px; font-size: 1.05rem; }
    .num-zero { grid-column: 2; }
    .app-row { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
    .app-btn { min-height: 46px !important; font-size: 0.86rem !important; font-weight: 700 !important; letter-spacing: 0.4px; }
    .btn-netflix { background: linear-gradient(145deg, #18181b, #09090b) !important; border-color: #dc2626 !important; color: #ef4444 !important; }
    .btn-youtube { background: linear-gradient(145deg, #991b1b, #7f1d1d) !important; border-color: #f87171 !important; color: #fff !important; }
    .btn-prime   { background: linear-gradient(145deg, #0369a1, #0c4a6e) !important; border-color: #38bdf8 !important; color: #fff !important; }
    .btn-smart   { background: linear-gradient(145deg, #334155, #1e293b) !important; border-color: #94a3b8 !important; color: #f8fafc !important; }
    .media-row { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
    .media-row .ir-btn { min-height: 42px; font-size: 0.95rem; border-radius: 10px; }
    .typer-box {
      background: rgba(15, 23, 42, 0.72);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .typer-row { display: flex; gap: 8px; }
    .typer-row input[type="text"] { flex: 1; padding: 10px 12px; }
    .typer-row .ir-btn { min-height: 44px; padding: 0 14px; font-size: 0.85rem; white-space: nowrap; }
    .typer-opts {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 0.75rem;
      color: var(--muted);
    }
    .typer-opts select { width: auto; padding: 5px 8px; font-size: 0.75rem; }
    .kbd-toggle { display: flex; align-items: center; gap: 6px; cursor: pointer; user-select: none; }
    .profile-card {
      background: rgba(15, 23, 42, 0.65);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .profile-card.selected { border-color: var(--accent); box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.35); }
    .profile-title { font-weight: 700; font-size: 0.95rem; display: flex; justify-content: space-between; align-items: center; }
    .profile-desc { font-size: 0.78rem; color: var(--muted); line-height: 1.35; }
    .test-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .test-grid .ir-btn { min-height: 44px; font-size: 0.85rem; }
    label.field-label { font-size: 0.8rem; color: var(--muted); font-weight: 600; display: block; margin-bottom: 4px; }
    select, input[type="text"] {
      width: 100%;
      background: #0f172a;
      border: 1px solid var(--border);
      color: var(--text);
      border-radius: 10px;
      padding: 11px 12px;
      font-size: 0.92rem;
      outline: none;
    }
    select:focus, input[type="text"]:focus { border-color: var(--accent); }
    .hint { font-size: 0.76rem; color: var(--muted); line-height: 1.4; }
  </style>
</head>
<body>
  <div class="app">
    <header class="header">
      <div class="header-top">
        <div class="brand"><span class="dot"></span> Philips 58PUG6654/78</div>
        <span class="badge" id="profileBadge">Carregando...</span>
      </div>
      <div class="status-line" id="statusLine">Pronto para enviar comandos IR</div>
    </header>

    <nav class="tabs">
      <button class="tab-btn active" onclick="switchTab('remote', this)">Controle Remoto</button>
      <button class="tab-btn" onclick="switchTab('calibrate', this)">Calibração / Descoberta</button>
    </nav>

    <section id="tab-remote" class="panel active">
      <div class="card">
        <div class="top-row">
          <button class="ir-btn btn-power" onclick="sendCmd('power')">⏻ POWER</button>
          <button class="ir-btn" onclick="sendCmd('mute')">🔇 MUDO</button>
          <button class="ir-btn btn-accent" onclick="sendCmd('source')">📺 SOURCE</button>
        </div>
        <div class="app-row">
          <button class="ir-btn app-btn btn-netflix" onclick="sendCmd('netflix')">NETFLIX</button>
          <button class="ir-btn app-btn btn-youtube" onclick="sendCmd('youtube')">▶ YouTube</button>
          <button class="ir-btn app-btn btn-prime" onclick="sendCmd('prime')">Prime Video</button>
          <button class="ir-btn app-btn btn-smart" onclick="sendCmd('smarttv')">✨ Smart TV</button>
        </div>
        <div class="fn-grid">
          <button class="ir-btn" onclick="sendCmd('home')">🏠 HOME</button>
          <button class="ir-btn" onclick="sendCmd('settings')">⚙️ CONFIG</button>
          <button class="ir-btn" onclick="sendCmd('options')">☰ OPÇÕES</button>
          <button class="ir-btn" onclick="sendCmd('info')">ℹ️ INFO</button>
          <button class="ir-btn" onclick="sendCmd('guide')">📋 GUIA</button>
          <button class="ir-btn" onclick="sendCmd('exit')">🚪 SAIR / TV</button>
        </div>
        <div class="dpad-wrap">
          <button class="ir-btn btn-side" onclick="sendCmd('menu')">☰ MENU</button>
          <button class="ir-btn" onclick="sendCmd('up')">▲</button>
          <button class="ir-btn btn-side" onclick="sendCmd('back')">↩ VOLTAR</button>
          <button class="ir-btn" onclick="sendCmd('left')">◀</button>
          <button class="ir-btn btn-ok" onclick="sendCmd('ok')">OK</button>
          <button class="ir-btn" onclick="sendCmd('right')">▶</button>
          <div></div>
          <button class="ir-btn" onclick="sendCmd('down')">▼</button>
          <div></div>
        </div>
        <div class="rockers">
          <div class="rocker-box">
            <div class="rocker-label">VOLUME</div>
            <button class="ir-btn" onclick="sendCmd('vol_up')">＋</button>
            <button class="ir-btn" onclick="sendCmd('vol_down')">－</button>
          </div>
          <div class="rocker-box">
            <div class="rocker-label">CANAL</div>
            <button class="ir-btn" onclick="sendCmd('ch_up')">▲</button>
            <button class="ir-btn" onclick="sendCmd('ch_down')">▼</button>
          </div>
        </div>
        <div class="color-row">
          <button class="ir-btn color-btn c-red" onclick="sendCmd('red')">●</button>
          <button class="ir-btn color-btn c-green" onclick="sendCmd('green')">●</button>
          <button class="ir-btn color-btn c-yellow" onclick="sendCmd('yellow')">●</button>
          <button class="ir-btn color-btn c-blue" onclick="sendCmd('blue')">●</button>
        </div>
        <div class="media-row">
          <button class="ir-btn" onclick="sendCmd('rew')">⏪</button>
          <button class="ir-btn" onclick="sendCmd('play')">▶</button>
          <button class="ir-btn" onclick="sendCmd('pause')">⏸</button>
          <button class="ir-btn" onclick="sendCmd('stop')">⏹</button>
          <button class="ir-btn" onclick="sendCmd('ff')">⏩</button>
        </div>
        <div class="typer-box">
          <div class="typer-row">
            <input type="text" id="ytTypeInput" placeholder="Digitar na busca do YouTube (ex: final fantasy)" onkeydown="if(event.key==='Enter'){event.preventDefault();sendType();}">
            <button class="ir-btn btn-accent" onclick="sendType()">⌨️ Digitar</button>
            <button class="ir-btn btn-power" onclick="stopType()" title="Parar digitação imediatamente">🛑 Parar</button>
          </div>
          <div class="typer-opts">
            <label class="kbd-toggle"><input type="checkbox" id="pcKbdCheck" checked> Usar teclado do PC (Setas/Enter/Esc)</label>
            <select id="typeDelay" title="Velocidade entre cliques IR">
              <option value="130">Rápido (130ms)</option>
              <option value="180" selected>Normal (180ms)</option>
              <option value="260">Lento (260ms)</option>
            </select>
          </div>
          <div class="hint">Deixe o cursor da TV na letra <strong>A</strong> do teclado do YouTube antes de clicar em <strong>Digitar</strong>.</div>
        </div>
        <button class="ir-btn numpad-toggle" onclick="toggleNumpad(this)">🔢 Mostrar Teclado Numérico (0-9)</button>
        <div class="numpad-grid" id="numpadGrid">
          <button class="ir-btn" onclick="sendCmd('num_1')">1</button>
          <button class="ir-btn" onclick="sendCmd('num_2')">2</button>
          <button class="ir-btn" onclick="sendCmd('num_3')">3</button>
          <button class="ir-btn" onclick="sendCmd('num_4')">4</button>
          <button class="ir-btn" onclick="sendCmd('num_5')">5</button>
          <button class="ir-btn" onclick="sendCmd('num_6')">6</button>
          <button class="ir-btn" onclick="sendCmd('num_7')">7</button>
          <button class="ir-btn" onclick="sendCmd('num_8')">8</button>
          <button class="ir-btn" onclick="sendCmd('num_9')">9</button>
          <button class="ir-btn num-zero" onclick="sendCmd('num_0')">0</button>
        </div>
      </div>
    </section>

    <section id="tab-calibrate" class="panel">
      <div class="card">
        <div class="hint">
          A TV <strong>Philips 58PUG6654/78</strong> (controle original <code>RC4154301/01</code>) usa por padrão o <strong>Perfil B — RC6 Mode 0 (20 bits)</strong>, já pré-ativado de fábrica. Se precisar testar outro padrão, use os botões <strong>POWER</strong> e <strong>MUTE</strong> abaixo e salve o que responder.
        </div>
        <div class="profile-card" id="card-p1">
          <div class="profile-title"><span>Perfil B — RC6 Mode 0 (20 bits)</span><span class="badge">Nativo 58PUG6654/78</span></div>
          <div class="profile-desc">Power: <code>0x0C</code> | Mute: <code>0x0D</code> (com alternância de toggle bit RC6).</div>
          <div class="test-grid">
            <button class="ir-btn btn-power" onclick="testProfile(1, 0, 'power')">Testar POWER</button>
            <button class="ir-btn btn-warn" onclick="testProfile(1, 0, 'mute')">Testar MUTE</button>
          </div>
        </div>
        <div class="profile-card" id="card-p0">
          <div class="profile-title"><span>Perfil A — RC5 Padrão (12 bits)</span><span class="badge">Philips Clássico</span></div>
          <div class="profile-desc">Power: <code>0x0C</code> | Mute: <code>0x0D</code> (com alternância de toggle bit <code>0x800</code>).</div>
          <div class="test-grid">
            <button class="ir-btn btn-power" onclick="testProfile(0, 0, 'power')">Testar POWER</button>
            <button class="ir-btn btn-warn" onclick="testProfile(0, 0, 'mute')">Testar MUTE</button>
          </div>
        </div>
        <div class="profile-card" id="card-p2-0">
          <div class="profile-title"><span>Perfil C1 — NEC 32-bit (0x02FD)</span><span class="badge">TPV / AOC Brasil</span></div>
          <div class="profile-desc">Power: <code>0x02FD48B7</code> | Mute: <code>0x02FD08F7</code>.</div>
          <div class="test-grid">
            <button class="ir-btn btn-power" onclick="testProfile(2, 0, 'power')">Testar POWER</button>
            <button class="ir-btn btn-warn" onclick="testProfile(2, 0, 'mute')">Testar MUTE</button>
          </div>
        </div>
        <div class="profile-card" id="card-p2-1">
          <div class="profile-title"><span>Perfil C2 — NEC 32-bit (0x20DF)</span><span class="badge">TPV Alternativo</span></div>
          <div class="profile-desc">Power: <code>0x20DF10EF</code> | Mute: <code>0x20DF906F</code>.</div>
          <div class="test-grid">
            <button class="ir-btn btn-power" onclick="testProfile(2, 1, 'power')">Testar POWER</button>
            <button class="ir-btn btn-warn" onclick="testProfile(2, 1, 'mute')">Testar MUTE</button>
          </div>
        </div>
        <div>
          <label class="field-label" for="profileSelect">Escolha o perfil que funcionou na sua TV:</label>
          <select id="profileSelect">
            <option value="1-0">Perfil B — RC6 Mode 0 (20 bits) [58PUG6654/78]</option>
            <option value="0-0">Perfil A — RC5 Padrão (12 bits)</option>
            <option value="2-0">Perfil C1 — NEC 32-bit (0x02FD48B7)</option>
            <option value="2-1">Perfil C2 — NEC 32-bit (0x20DF10EF)</option>
          </select>
        </div>
        <button class="ir-btn btn-success" onclick="saveProfile()">💾 Salvar Perfil Escolhido (NVS)</button>
      </div>
      <div class="card">
        <div class="profile-title"><span>Teste Manual / Código Hex Customizado</span></div>
        <div>
          <label class="field-label" for="customProto">Protocolo</label>
          <select id="customProto">
            <option value="RC6">RC6 Mode 0 (20 bits / comando ou raw)</option>
            <option value="RC5">RC5 (12 bits / comando ou raw)</option>
            <option value="NEC">NEC (32 bits)</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="customHex">Código Hexadecimal (ex: 0x0C ou 0x02FD48B7)</label>
          <input type="text" id="customHex" placeholder="0x0C" value="0x0C">
        </div>
        <button class="ir-btn btn-accent" onclick="sendCustom()">📡 Enviar Código Manual</button>
      </div>
    </section>
  </div>

  <script>
    function vibrate() { if (navigator.vibrate) navigator.vibrate(40); }
    function toggleNumpad(btn) {
      const isOpen = document.getElementById('numpadGrid').classList.toggle('open');
      btn.textContent = isOpen ? '🔢 Ocultar Teclado Numérico' : '🔢 Mostrar Teclado Numérico (0-9)';
    }
    function switchTab(tab, el) {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
      el.classList.add('active');
      document.getElementById('tab-' + tab).classList.add('active');
    }
    function setStatus(msg, isError = false) {
      const el = document.getElementById('statusLine');
      el.textContent = msg;
      el.style.color = isError ? '#f87171' : '#38bdf8';
    }
    function highlightActiveCard(profile, necSub) {
      document.querySelectorAll('.profile-card').forEach(c => c.classList.remove('selected'));
      const card = document.getElementById((profile === 2) ? `card-p2-${necSub}` : `card-p${profile}`);
      if (card) card.classList.add('selected');
      document.getElementById('profileSelect').value = `${profile}-${necSub}`;
    }
    async function loadStatus() {
      try {
        const data = await (await fetch('/api/status')).json();
        document.getElementById('profileBadge').textContent = data.profileName;
        highlightActiveCard(data.profile, data.necSub);
        if (data.lastSignal) setStatus(data.lastSignal);
      } catch { setStatus('Erro ao consultar status do ESP32', true); }
    }
    async function sendCmd(btn) {
      vibrate();
      try {
        const data = await (await fetch(`/api/command?btn=${encodeURIComponent(btn)}`, { method: 'POST' })).json();
        if (data.ok) setStatus(`Enviado [${btn.toUpperCase()}]: ${data.protocol} ${data.hexCode} (${data.bits} bits)`);
        else setStatus(data.message || 'Falha ao enviar comando', true);
      } catch { setStatus('Falha de conexão com o ESP32', true); }
    }
    async function testProfile(profile, necSub, cmd) {
      vibrate();
      try {
        const data = await (await fetch(`/api/test?profile=${profile}&nec_sub=${necSub}&cmd=${encodeURIComponent(cmd)}`, { method: 'POST' })).json();
        if (data.ok) setStatus(`Teste [${data.protocol}]: ${data.hexCode} (${data.bits} bits) - ${cmd.toUpperCase()}`);
        else setStatus(data.message || 'Falha no teste', true);
      } catch { setStatus('Erro ao disparar teste IR', true); }
    }
    async function saveProfile() {
      vibrate();
      const [profile, necSub] = document.getElementById('profileSelect').value.split('-').map(Number);
      try {
        const data = await (await fetch(`/api/save-profile?profile=${profile}&nec_sub=${necSub}`, { method: 'POST' })).json();
        if (data.ok) {
          document.getElementById('profileBadge').textContent = data.profileName;
          highlightActiveCard(profile, necSub);
          setStatus(`Perfil salvo na NVS: ${data.profileName}`);
        } else setStatus('Erro ao salvar perfil', true);
      } catch { setStatus('Erro de comunicação ao salvar perfil', true); }
    }
    async function sendCustom() {
      vibrate();
      const proto = document.getElementById('customProto').value;
      const hex = document.getElementById('customHex').value.trim();
      if (!hex) return setStatus('Digite um código hexadecimal válido', true);
      try {
        const data = await (await fetch(`/api/custom?proto=${encodeURIComponent(proto)}&hex=${encodeURIComponent(hex)}`, { method: 'POST' })).json();
        if (data.ok) setStatus(`Manual [${data.protocol}]: ${data.hexCode} (${data.bits} bits)`);
        else setStatus(data.message || 'Código inválido', true);
      } catch { setStatus('Erro ao enviar código manual', true); }
    }
    async function sendType() {
      const input = document.getElementById('ytTypeInput');
      const text = input.value.trim();
      if (!text) return setStatus('Digite uma frase para enviar ao YouTube', true);
      setStatus(`Digitando "${text}" na TV... clique em Parar se precisar`);
      try {
        const data = await (await fetch(`/api/type?text=${encodeURIComponent(text)}&delay=${document.getElementById('typeDelay').value}`, { method: 'POST' })).json();
        if (data.ok) { setStatus(data.message); input.value = ''; }
        else setStatus(data.message || 'Erro ao digitar texto', true);
      } catch { setStatus('Erro de conexão ao enviar texto', true); }
    }
    async function stopType() {
      vibrate();
      try {
        const data = await (await fetch('/api/type-stop', { method: 'POST' })).json();
        setStatus(data.message || 'Digitação interrompida!', true);
      } catch { setStatus('Erro ao enviar comando de parada', true); }
    }
    let lastKeyAt = 0;
    document.addEventListener('keydown', (e) => {
      const kbdCheck = document.getElementById('pcKbdCheck');
      if (!kbdCheck || !kbdCheck.checked) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const map = {
        ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
        Enter: 'ok', Backspace: 'back', Escape: 'back', ' ': 'play',
        PageUp: 'ch_up', PageDown: 'ch_down', '+': 'vol_up', '=': 'vol_up', '-': 'vol_down',
        m: 'mute', M: 'mute', h: 'home', H: 'home'
      };
      let cmd = map[e.key];
      if (!cmd && e.key >= '0' && e.key <= '9') cmd = 'num_' + e.key;
      if (cmd) {
        e.preventDefault();
        const now = Date.now();
        if (e.repeat && now - lastKeyAt < 110) return;
        lastKeyAt = now;
        sendCmd(cmd);
      }
    });
    window.addEventListener('DOMContentLoaded', loadStatus);
  </script>
</body>
</html>
)rawliteral";
