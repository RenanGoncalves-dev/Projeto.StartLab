#pragma once

#include <Arduino.h>

// Interface web responsiva em PROGMEM para controle da TV e Jukebox Buzzer via ESP32
const char INDEX_HTML[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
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
    button:focus-visible,
    input:focus-visible,
    select:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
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
    .status-line.ok { color: var(--accent); }
    .status-line.error { color: #fca5a5; }
    .tabs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
      background: var(--surface);
      padding: 5px;
      border-radius: 14px;
      border: 1px solid var(--border);
    }
    .tab-btn {
      border: none;
      background: transparent;
      color: var(--muted);
      padding: 10px 6px;
      border-radius: 10px;
      font-size: 0.84rem;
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
    .ir-btn {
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
    .ir-btn:active {
      transform: scale(0.94);
      background: #293548;
      border-color: var(--accent);
    }
    .ir-btn.btn-power {
      background: linear-gradient(145deg, var(--danger), var(--danger-dark));
      border-color: #f87171;
      color: #fff;
    }
    .ir-btn.btn-accent {
      background: linear-gradient(145deg, #0ea5e9, var(--accent-dark));
      border-color: var(--accent);
      color: #fff;
    }
    .ir-btn.btn-success {
      background: linear-gradient(145deg, #22c55e, #15803d);
      border-color: #4ade80;
      color: #fff;
    }
    .ir-btn.btn-warn {
      background: rgba(245, 158, 11, 0.16);
      border-color: rgba(245, 158, 11, 0.5);
      color: #fcd34d;
    }
    .top-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; }
    .dpad-wrap { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; padding: 6px 0; }
    .dpad-wrap .ir-btn { min-height: 62px; font-size: 1.05rem; }
    .ir-btn.btn-ok {
      border-radius: 50%;
      background: linear-gradient(145deg, #1d4ed8, #1e40af);
      border-color: #60a5fa;
      font-size: 1.05rem;
      font-weight: 700;
    }
    .ir-btn.btn-side { font-size: 0.82rem; color: var(--muted); }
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
    .ir-btn.color-btn {
      min-height: 34px;
      border-radius: 10px;
      font-size: 0.72rem;
      color: #fff;
      border-width: 1px;
    }
    .ir-btn.c-red    { background: #dc2626; border-color: #f87171; }
    .ir-btn.c-green  { background: #15803d; border-color: #4ade80; }
    .ir-btn.c-yellow { background: #eab308; border-color: #fde047; color: #0f172a; }
    .ir-btn.c-blue   { background: #2563eb; border-color: #60a5fa; }
    .ir-btn.numpad-toggle { min-height: 42px; font-size: 0.85rem; color: var(--accent); }
    .numpad-grid { display: none; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .numpad-grid.open { display: grid; }
    .numpad-grid .ir-btn { min-height: 48px; font-size: 1.05rem; }
    .num-zero { grid-column: 2; }
    .app-row { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
    .ir-btn.app-btn { min-height: 46px; font-size: 0.86rem; font-weight: 700; letter-spacing: 0.4px; }
    .ir-btn.btn-netflix { background: linear-gradient(145deg, #18181b, #09090b); border-color: #dc2626; color: #f87171; }
    .ir-btn.btn-youtube { background: linear-gradient(145deg, #991b1b, #7f1d1d); border-color: #f87171; color: #fff; }
    .ir-btn.btn-prime   { background: linear-gradient(145deg, #0369a1, #0c4a6e); border-color: #38bdf8; color: #fff; }
    .ir-btn.btn-smart   { background: linear-gradient(145deg, #334155, #1e293b); border-color: #94a3b8; color: #f8fafc; }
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
    .profile-title { font-weight: 700; font-size: 0.95rem; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .profile-desc { font-size: 0.78rem; color: var(--muted); line-height: 1.35; }
    .test-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .test-grid .ir-btn { min-height: 44px; font-size: 0.85rem; }
    .song-grid { display: flex; flex-direction: column; gap: 8px; }
    .ir-btn.song-btn {
      flex-direction: column;
      align-items: flex-start;
      text-align: left;
      padding: 10px 14px;
      min-height: 52px;
      gap: 2px;
      font-size: 0.92rem;
    }
    .ir-btn.song-btn small {
      font-size: 0.75rem;
      font-weight: 400;
      color: var(--muted);
    }
    .ir-btn.song-btn.active {
      background: var(--accent-dark);
      border-color: var(--accent);
      color: #fff;
    }
    .ir-btn.song-btn.active small { color: #e0f2fe; }
    label.field-label { font-size: 0.8rem; color: var(--muted); font-weight: 600; display: block; margin-bottom: 4px; }
    select, input[type="text"] {
      width: 100%;
      background: #0f172a;
      border: 1px solid var(--border);
      color: var(--text);
      border-radius: 10px;
      padding: 11px 12px;
      font-size: 0.92rem;
    }
    select:focus, input[type="text"]:focus { border-color: var(--accent); }
    .hint { font-size: 0.76rem; color: var(--muted); line-height: 1.4; }
  </style>
</head>
<body>
  <main class="app">
    <header class="header">
      <div class="header-top">
        <div class="brand"><span class="dot" aria-hidden="true"></span> Philips 58PUG6654/78</div>
        <span class="badge" id="profileBadge">Carregando...</span>
      </div>
      <div class="status-line" id="statusLine" role="status" aria-live="polite">Pronto para enviar comandos IR</div>
    </header>

    <nav class="tabs" role="tablist" aria-label="Modos do dispositivo">
      <button type="button" id="tabBtn-remote" class="tab-btn active" role="tab" aria-selected="true" aria-controls="tab-remote" data-tab="remote">Controle TV</button>
      <button type="button" id="tabBtn-calibrate" class="tab-btn" role="tab" aria-selected="false" aria-controls="tab-calibrate" data-tab="calibrate">Calibração</button>
      <button type="button" id="tabBtn-buzzer" class="tab-btn" role="tab" aria-selected="false" aria-controls="tab-buzzer" data-tab="buzzer">Buzzer</button>
    </nav>

    <section id="tab-remote" class="panel active" role="tabpanel" aria-labelledby="tabBtn-remote">
      <div class="card">
        <div class="profile-card">
          <div class="profile-title">
            <span>Estado atual da TV (IR)</span>
            <span class="badge" id="tvPowerBadge">Não informado</span>
          </div>
          <div class="hint">Como o IR é unidirecional, informe o estado real sem disparar o botão Power:</div>
          <div class="test-grid">
            <button type="button" id="syncTvOnBtn" class="ir-btn btn-success">TV está Ligada</button>
            <button type="button" id="syncTvOffBtn" class="ir-btn btn-power">TV está Desligada</button>
          </div>
        </div>
        <div class="top-row">
          <button type="button" class="ir-btn btn-success" data-cmd="on">Ligar TV</button>
          <button type="button" class="ir-btn btn-power" data-cmd="off">Desligar TV</button>
          <button type="button" class="ir-btn btn-warn" data-cmd="power">POWER (IR)</button>
        </div>
        <div class="test-grid">
          <button type="button" class="ir-btn" data-cmd="mute">MUDO</button>
          <button type="button" class="ir-btn btn-accent" data-cmd="source">SOURCE</button>
        </div>
        <div class="app-row">
          <button type="button" class="ir-btn app-btn btn-netflix" data-cmd="netflix">NETFLIX</button>
          <button type="button" class="ir-btn app-btn btn-youtube" data-cmd="youtube">YouTube</button>
          <button type="button" class="ir-btn app-btn btn-prime" data-cmd="prime">Prime Video</button>
          <button type="button" class="ir-btn app-btn btn-smart" data-cmd="smarttv">Smart TV</button>
        </div>
        <div class="fn-grid">
          <button type="button" class="ir-btn" data-cmd="home">HOME</button>
          <button type="button" class="ir-btn" data-cmd="settings">CONFIG</button>
          <button type="button" class="ir-btn" data-cmd="options">OPÇÕES</button>
          <button type="button" class="ir-btn" data-cmd="info">INFO</button>
          <button type="button" class="ir-btn" data-cmd="guide">GUIA</button>
          <button type="button" class="ir-btn" data-cmd="exit">SAIR / TV</button>
        </div>
        <div class="dpad-wrap">
          <button type="button" class="ir-btn btn-side" data-cmd="menu">MENU</button>
          <button type="button" class="ir-btn" data-cmd="up" aria-label="Seta para cima">▲</button>
          <button type="button" class="ir-btn btn-side" data-cmd="back">VOLTAR</button>
          <button type="button" class="ir-btn" data-cmd="left" aria-label="Seta para esquerda">◀</button>
          <button type="button" class="ir-btn btn-ok" data-cmd="ok">OK</button>
          <button type="button" class="ir-btn" data-cmd="right" aria-label="Seta para direita">▶</button>
          <div></div>
          <button type="button" class="ir-btn" data-cmd="down" aria-label="Seta para baixo">▼</button>
          <div></div>
        </div>
        <div class="rockers">
          <div class="rocker-box">
            <div class="rocker-label">VOLUME</div>
            <button type="button" class="ir-btn" data-cmd="vol_up" aria-label="Aumentar volume">＋</button>
            <button type="button" class="ir-btn" data-cmd="vol_down" aria-label="Diminuir volume">－</button>
          </div>
          <div class="rocker-box">
            <div class="rocker-label">CANAL</div>
            <button type="button" class="ir-btn" data-cmd="ch_up" aria-label="Próximo canal">▲</button>
            <button type="button" class="ir-btn" data-cmd="ch_down" aria-label="Canal anterior">▼</button>
          </div>
        </div>
        <div class="color-row">
          <button type="button" class="ir-btn color-btn c-red" data-cmd="red" aria-label="Botão vermelho">●</button>
          <button type="button" class="ir-btn color-btn c-green" data-cmd="green" aria-label="Botão verde">●</button>
          <button type="button" class="ir-btn color-btn c-yellow" data-cmd="yellow" aria-label="Botão amarelo">●</button>
          <button type="button" class="ir-btn color-btn c-blue" data-cmd="blue" aria-label="Botão azul">●</button>
        </div>
        <div class="media-row">
          <button type="button" class="ir-btn" data-cmd="rew" aria-label="Retroceder">⏪</button>
          <button type="button" class="ir-btn" data-cmd="play" aria-label="Reproduzir">▶</button>
          <button type="button" class="ir-btn" data-cmd="pause" aria-label="Pausar">⏸</button>
          <button type="button" class="ir-btn" data-cmd="stop" aria-label="Parar">⏹</button>
          <button type="button" class="ir-btn" data-cmd="ff" aria-label="Avançar">⏩</button>
        </div>
        <div class="typer-box">
          <div class="typer-row">
            <input type="text" id="ytTypeInput" aria-label="Texto para buscar no YouTube" placeholder="Digitar na busca do YouTube (ex: final fantasy)">
            <button type="button" id="sendTypeBtn" class="ir-btn btn-accent">Digitar</button>
            <button type="button" id="stopTypeBtn" class="ir-btn btn-power">Parar</button>
          </div>
          <div class="typer-opts">
            <label class="kbd-toggle"><input type="checkbox" id="pcKbdCheck" checked> Usar teclado do PC (Setas/Enter/Esc)</label>
            <select id="typeDelay" aria-label="Intervalo entre cliques IR">
              <option value="130">Rápido (130ms)</option>
              <option value="180" selected>Normal (180ms)</option>
              <option value="260">Lento (260ms)</option>
            </select>
          </div>
          <div class="hint">Posicione o cursor da TV na letra <strong>A</strong> do teclado do YouTube antes de clicar em <strong>Digitar</strong>.</div>
        </div>
        <button type="button" id="numpadToggle" class="ir-btn numpad-toggle" aria-expanded="false" aria-controls="numpadGrid">Mostrar teclado numérico (0-9)</button>
        <div class="numpad-grid" id="numpadGrid">
          <button type="button" class="ir-btn" data-cmd="num_1">1</button>
          <button type="button" class="ir-btn" data-cmd="num_2">2</button>
          <button type="button" class="ir-btn" data-cmd="num_3">3</button>
          <button type="button" class="ir-btn" data-cmd="num_4">4</button>
          <button type="button" class="ir-btn" data-cmd="num_5">5</button>
          <button type="button" class="ir-btn" data-cmd="num_6">6</button>
          <button type="button" class="ir-btn" data-cmd="num_7">7</button>
          <button type="button" class="ir-btn" data-cmd="num_8">8</button>
          <button type="button" class="ir-btn" data-cmd="num_9">9</button>
          <button type="button" class="ir-btn num-zero" data-cmd="num_0">0</button>
        </div>
      </div>
    </section>

    <section id="tab-calibrate" class="panel" role="tabpanel" aria-labelledby="tabBtn-calibrate">
      <div class="card">
        <div class="hint">
          A TV <strong>Philips 58PUG6654/78</strong> (controle <code>RC4154301/01</code>) usa o <strong>Perfil B - RC6 Mode 0 (20 bits)</strong> por padrão. Para testar outro protocolo, use <strong>Testar POWER</strong> ou <strong>Testar MUTE</strong> e salve o que responder.
        </div>
        <div class="profile-card" id="card-p1">
          <div class="profile-title"><span>Perfil B - RC6 Mode 0 (20 bits)</span><span class="badge">Nativo 58PUG6654/78</span></div>
          <div class="profile-desc">Power: <code>0x0C</code> | Mute: <code>0x0D</code> (alterna toggle bit RC6).</div>
          <div class="test-grid">
            <button type="button" class="ir-btn btn-power" data-test-profile="1" data-test-nec="0" data-test-cmd="power">Testar POWER</button>
            <button type="button" class="ir-btn btn-warn" data-test-profile="1" data-test-nec="0" data-test-cmd="mute">Testar MUTE</button>
          </div>
        </div>
        <div class="profile-card" id="card-p0">
          <div class="profile-title"><span>Perfil A - RC5 Padrão (12 bits)</span><span class="badge">Philips Clássico</span></div>
          <div class="profile-desc">Power: <code>0x0C</code> | Mute: <code>0x0D</code> (alterna toggle bit <code>0x800</code>).</div>
          <div class="test-grid">
            <button type="button" class="ir-btn btn-power" data-test-profile="0" data-test-nec="0" data-test-cmd="power">Testar POWER</button>
            <button type="button" class="ir-btn btn-warn" data-test-profile="0" data-test-nec="0" data-test-cmd="mute">Testar MUTE</button>
          </div>
        </div>
        <div class="profile-card" id="card-p2-0">
          <div class="profile-title"><span>Perfil C1 - NEC 32-bit (0x02FD)</span><span class="badge">TPV / AOC Brasil</span></div>
          <div class="profile-desc">Power: <code>0x02FD48B7</code> | Mute: <code>0x02FD08F7</code>.</div>
          <div class="test-grid">
            <button type="button" class="ir-btn btn-power" data-test-profile="2" data-test-nec="0" data-test-cmd="power">Testar POWER</button>
            <button type="button" class="ir-btn btn-warn" data-test-profile="2" data-test-nec="0" data-test-cmd="mute">Testar MUTE</button>
          </div>
        </div>
        <div class="profile-card" id="card-p2-1">
          <div class="profile-title"><span>Perfil C2 - NEC 32-bit (0x20DF)</span><span class="badge">TPV Alternativo</span></div>
          <div class="profile-desc">Power: <code>0x20DF10EF</code> | Mute: <code>0x20DF906F</code>.</div>
          <div class="test-grid">
            <button type="button" class="ir-btn btn-power" data-test-profile="2" data-test-nec="1" data-test-cmd="power">Testar POWER</button>
            <button type="button" class="ir-btn btn-warn" data-test-profile="2" data-test-nec="1" data-test-cmd="mute">Testar MUTE</button>
          </div>
        </div>
        <div>
          <label class="field-label" for="profileSelect">Perfil ativo na TV:</label>
          <select id="profileSelect">
            <option value="1-0">Perfil B - RC6 Mode 0 (20 bits) [58PUG6654/78]</option>
            <option value="0-0">Perfil A - RC5 Padrão (12 bits)</option>
            <option value="2-0">Perfil C1 - NEC 32-bit (0x02FD48B7)</option>
            <option value="2-1">Perfil C2 - NEC 32-bit (0x20DF10EF)</option>
          </select>
        </div>
        <button type="button" id="saveProfileBtn" class="ir-btn btn-success">Salvar perfil na NVS</button>
      </div>
      <div class="card">
        <div class="profile-title"><span>Teste manual por código hex</span></div>
        <div>
          <label class="field-label" for="customProto">Protocolo</label>
          <select id="customProto">
            <option value="RC6">RC6 Mode 0 (20 bits / comando ou raw)</option>
            <option value="RC5">RC5 (12 bits / comando ou raw)</option>
            <option value="NEC">NEC (32 bits)</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="customHex">Código hexadecimal (ex: 0x0C ou 0x02FD48B7)</label>
          <input type="text" id="customHex" placeholder="0x0C" value="0x0C">
        </div>
        <button type="button" id="sendCustomBtn" class="ir-btn btn-accent">Enviar código manual</button>
      </div>
    </section>

    <section id="tab-buzzer" class="panel" role="tabpanel" aria-labelledby="tabBtn-buzzer">
      <div class="card">
        <div class="profile-title">
          <span>Jukebox Buzzer (GPIO 23)</span>
          <span class="badge">Canal isolado</span>
        </div>
        <div id="buzzerStatus" class="status-line" role="status" aria-live="polite">Pronto para tocar</div>
        <div id="buzzerSongGrid" class="song-grid">
          <div class="hint">Carregando músicas...</div>
        </div>
        <button type="button" id="buzzerStopBtn" class="ir-btn btn-power">Parar música</button>
      </div>
    </section>
  </main>

  <script>
    let activeTab = 'remote';
    let buzzerSongsLoaded = false;
    let buzzerPlaying = false;
    let buzzerPollTimer = null;
    let buzzerPollInFlight = false;

    function vibrate() {
      if (navigator.vibrate) navigator.vibrate(40);
    }

    function setStatus(msg, isError = false) {
      const el = document.getElementById('statusLine');
      el.textContent = msg;
      el.className = 'status-line ' + (isError ? 'error' : 'ok');
    }

    function setBuzzerStatus(msg, isError = false) {
      const el = document.getElementById('buzzerStatus');
      el.textContent = msg;
      el.className = 'status-line ' + (isError ? 'error' : (buzzerPlaying ? 'ok' : ''));
    }

    function toggleNumpad(btn) {
      const isOpen = document.getElementById('numpadGrid').classList.toggle('open');
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      btn.textContent = isOpen ? 'Ocultar teclado numérico' : 'Mostrar teclado numérico (0-9)';
    }

    function switchTab(tab) {
      activeTab = tab;
      document.querySelectorAll('.tab-btn').forEach(b => {
        const active = b.dataset.tab === tab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      document.querySelectorAll('.panel').forEach(p => {
        p.classList.toggle('active', p.id === 'tab-' + tab);
      });
      if (tab === 'buzzer') {
        if (!buzzerSongsLoaded) loadBuzzerSongs();
        fetchBuzzerStatus();
      }
    }

    function highlightActiveCard(profile, necSub) {
      document.querySelectorAll('.profile-card').forEach(c => c.classList.remove('selected'));
      const card = document.getElementById((profile === 2) ? `card-p2-${necSub}` : `card-p${profile}`);
      if (card) card.classList.add('selected');
      document.getElementById('profileSelect').value = `${profile}-${necSub}`;
    }

    async function fetchJsonWithTimeout(path, method = 'GET', timeoutMs = 2500) {
      const controller = new AbortController();
      const timerId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const options = { cache: 'no-store', signal: controller.signal };
        if (method !== 'GET') options.method = method;
        const res = await fetch(path, options);
        const data = await res.json();
        if (!res.ok && !data.message) {
          throw new Error('HTTP ' + res.status);
        }
        return data;
      } finally {
        clearTimeout(timerId);
      }
    }

    function updateTvPowerBadge(powerOn, powerKnown) {
      const badge = document.getElementById('tvPowerBadge');
      if (!badge) return;
      if (!powerKnown) {
        badge.textContent = 'Não informado';
        badge.style.background = '';
        badge.style.borderColor = '';
        badge.style.color = '';
        return;
      }
      if (powerOn) {
        badge.textContent = 'TV Ligada';
        badge.style.background = 'rgba(34, 197, 94, 0.16)';
        badge.style.borderColor = 'rgba(34, 197, 94, 0.5)';
        badge.style.color = '#86efac';
      } else {
        badge.textContent = 'TV Desligada';
        badge.style.background = 'rgba(239, 68, 68, 0.16)';
        badge.style.borderColor = 'rgba(239, 68, 68, 0.5)';
        badge.style.color = '#fca5a5';
      }
    }

    async function syncTvState(powerState) {
      vibrate();
      try {
        const data = await fetchJsonWithTimeout(`/api/tv-state?power=${encodeURIComponent(powerState)}`, 'POST');
        if (data.ok) {
          updateTvPowerBadge(data.powerOn, data.powerKnown);
          setStatus(data.message || 'Estado da TV atualizado sem emitir IR');
        } else {
          setStatus(data.message || 'Erro ao atualizar estado da TV', true);
        }
      } catch {
        setStatus('Erro de conexão ao atualizar estado da TV', true);
      }
    }

    async function loadStatus() {
      try {
        const data = await fetchJsonWithTimeout('/api/status');
        document.getElementById('profileBadge').textContent = data.profileName;
        if (typeof data.powerOn === 'boolean') {
          updateTvPowerBadge(data.powerOn, Boolean(data.powerKnown));
        }
        highlightActiveCard(data.profile, data.necSub);
        if (data.lastSignal) setStatus(data.lastSignal);
      } catch {
        setStatus('Erro ao consultar status do ESP32', true);
      }
    }

    async function sendCmd(btn) {
      vibrate();
      try {
        const data = await fetchJsonWithTimeout(`/api/command?btn=${encodeURIComponent(btn)}`, 'POST');
        if (typeof data.powerOn === 'boolean') {
          updateTvPowerBadge(data.powerOn, data.powerKnown !== false);
        }
        if (data.ok) {
          if (data.protocol === 'STATE') setStatus(data.message || 'TV já estava neste estado (sem IR)');
          else setStatus(`Enviado [${btn.toUpperCase()}]: ${data.protocol} ${data.hexCode} (${data.bits} bits)`);
        } else {
          setStatus(data.message || 'Falha ao enviar comando', true);
        }
      } catch {
        setStatus('Falha de conexão com o ESP32', true);
      }
    }

    async function testProfile(profile, necSub, cmd) {
      vibrate();
      try {
        const data = await fetchJsonWithTimeout(`/api/test?profile=${profile}&nec_sub=${necSub}&cmd=${encodeURIComponent(cmd)}`, 'POST');
        if (data.ok) setStatus(`Teste [${data.protocol}]: ${data.hexCode} (${data.bits} bits) - ${cmd.toUpperCase()}`);
        else setStatus(data.message || 'Falha no teste', true);
      } catch {
        setStatus('Erro ao disparar teste IR', true);
      }
    }

    async function saveProfile() {
      vibrate();
      const [profile, necSub] = document.getElementById('profileSelect').value.split('-').map(Number);
      try {
        const data = await fetchJsonWithTimeout(`/api/save-profile?profile=${profile}&nec_sub=${necSub}`, 'POST');
        if (data.ok) {
          document.getElementById('profileBadge').textContent = data.profileName;
          highlightActiveCard(profile, necSub);
          setStatus(`Perfil salvo na NVS: ${data.profileName}`);
        } else {
          setStatus('Erro ao salvar perfil', true);
        }
      } catch {
        setStatus('Erro de comunicação ao salvar perfil', true);
      }
    }

    async function sendCustom() {
      vibrate();
      const proto = document.getElementById('customProto').value;
      const hex = document.getElementById('customHex').value.trim();
      if (!hex) return setStatus('Digite um código hexadecimal válido', true);
      try {
        const data = await fetchJsonWithTimeout(`/api/custom?proto=${encodeURIComponent(proto)}&hex=${encodeURIComponent(hex)}`, 'POST');
        if (data.ok) setStatus(`Manual [${data.protocol}]: ${data.hexCode} (${data.bits} bits)`);
        else setStatus(data.message || 'Código inválido', true);
      } catch {
        setStatus('Erro ao enviar código manual', true);
      }
    }

    async function sendType() {
      const input = document.getElementById('ytTypeInput');
      const text = input.value.trim();
      if (!text) return setStatus('Digite uma frase para enviar ao YouTube', true);
      setStatus(`Digitando "${text}" na TV... clique em Parar se precisar`);
      try {
        const delayMs = document.getElementById('typeDelay').value;
        const data = await fetchJsonWithTimeout(`/api/type?text=${encodeURIComponent(text)}&delay=${delayMs}`, 'POST');
        if (data.ok) {
          setStatus(data.message);
          input.value = '';
        } else {
          setStatus(data.message || 'Erro ao digitar texto', true);
        }
      } catch {
        setStatus('Erro de conexão ao enviar texto', true);
      }
    }

    async function stopType() {
      vibrate();
      try {
        const data = await fetchJsonWithTimeout('/api/type-stop', 'POST');
        setStatus(data.message || 'Digitação interrompida!', true);
      } catch {
        setStatus('Erro ao enviar comando de parada', true);
      }
    }

    function stopBuzzerPolling() {
      if (buzzerPollTimer !== null) {
        clearInterval(buzzerPollTimer);
        buzzerPollTimer = null;
      }
    }

    function startBuzzerPolling() {
      if (buzzerPollTimer !== null) return;
      buzzerPollTimer = setInterval(fetchBuzzerStatus, 2000);
    }

    function renderBuzzerSongs(songs) {
      const grid = document.getElementById('buzzerSongGrid');
      grid.textContent = '';
      if (!Array.isArray(songs) || songs.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'hint';
        empty.textContent = 'Nenhuma música cadastrada.';
        grid.appendChild(empty);
        return;
      }
      songs.forEach(song => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ir-btn song-btn';
        btn.dataset.songId = song.id;
        btn.setAttribute('aria-pressed', 'false');

        const titleNode = document.createTextNode(song.title);
        const subEl = document.createElement('small');
        subEl.textContent = song.subtitle;
        btn.appendChild(titleNode);
        btn.appendChild(subEl);
        grid.appendChild(btn);
      });
    }

    function updateBuzzerUI(data) {
      buzzerPlaying = Boolean(data.playing);
      document.querySelectorAll('#buzzerSongGrid .song-btn').forEach(btn => {
        const active = buzzerPlaying && btn.dataset.songId === data.id;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });

      if (buzzerPlaying) {
        setBuzzerStatus('Tocando: ' + (data.title || data.id));
        startBuzzerPolling();
      } else {
        setBuzzerStatus('Pronto para tocar');
        stopBuzzerPolling();
      }
    }

    async function loadBuzzerSongs() {
      const grid = document.getElementById('buzzerSongGrid');
      grid.innerHTML = '<div class="hint">Carregando músicas...</div>';
      try {
        const songs = await fetchJsonWithTimeout('/api/buzzer/songs', 'GET', 3000);
        renderBuzzerSongs(songs);
        buzzerSongsLoaded = true;
      } catch {
        buzzerSongsLoaded = false;
        grid.innerHTML = '<div class="hint">Não foi possível carregar as músicas.</div>';
        setBuzzerStatus('Erro ao carregar lista do buzzer', true);
      }
    }

    async function fetchBuzzerStatus() {
      if (buzzerPollInFlight) return;
      buzzerPollInFlight = true;
      try {
        const data = await fetchJsonWithTimeout('/api/buzzer/status', 'GET', 2500);
        updateBuzzerUI(data);
      } catch {
        buzzerPlaying = false;
        stopBuzzerPolling();
        setBuzzerStatus('Sem conexão com o buzzer', true);
      } finally {
        buzzerPollInFlight = false;
      }
    }

    async function playBuzzerSong(id) {
      vibrate();
      try {
        const data = await fetchJsonWithTimeout(`/api/buzzer/play?id=${encodeURIComponent(id)}`, 'POST', 3000);
        if (data.ok) updateBuzzerUI(data);
        else setBuzzerStatus(data.message || 'Erro ao tocar música', true);
      } catch {
        buzzerPlaying = false;
        stopBuzzerPolling();
        setBuzzerStatus('Erro ao enviar música para o buzzer', true);
      }
    }

    async function stopBuzzerSong() {
      vibrate();
      try {
        const data = await fetchJsonWithTimeout('/api/buzzer/stop', 'POST', 3000);
        updateBuzzerUI(data);
      } catch {
        stopBuzzerPolling();
        setBuzzerStatus('Erro ao parar o buzzer', true);
      }
    }

    document.addEventListener('click', (e) => {
      const cmdBtn = e.target.closest('[data-cmd]');
      if (cmdBtn) {
        sendCmd(cmdBtn.dataset.cmd);
        return;
      }
      const tabBtn = e.target.closest('[data-tab]');
      if (tabBtn) {
        switchTab(tabBtn.dataset.tab);
        return;
      }
      const testBtn = e.target.closest('[data-test-profile]');
      if (testBtn) {
        testProfile(Number(testBtn.dataset.testProfile), Number(testBtn.dataset.testNec), testBtn.dataset.testCmd);
        return;
      }
      const songBtn = e.target.closest('[data-song-id]');
      if (songBtn) {
        playBuzzerSong(songBtn.dataset.songId);
      }
    });

    document.getElementById('numpadToggle').addEventListener('click', function() { toggleNumpad(this); });
    document.getElementById('syncTvOnBtn').addEventListener('click', () => syncTvState('on'));
    document.getElementById('syncTvOffBtn').addEventListener('click', () => syncTvState('off'));
    document.getElementById('saveProfileBtn').addEventListener('click', saveProfile);
    document.getElementById('sendCustomBtn').addEventListener('click', sendCustom);
    document.getElementById('sendTypeBtn').addEventListener('click', sendType);
    document.getElementById('stopTypeBtn').addEventListener('click', stopType);
    document.getElementById('buzzerStopBtn').addEventListener('click', stopBuzzerSong);
    document.getElementById('ytTypeInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendType();
      }
    });

    let lastKeyAt = 0;
    document.addEventListener('keydown', (e) => {
      if (activeTab !== 'remote') return;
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
