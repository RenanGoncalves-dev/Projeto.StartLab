import { BAMBULAB_PRESETS, NODE_DEFAULTS, inferNodeKeyFromName } from './transports/protocol.js';
import { SmartLabClient } from './transports/smartlabClient.js';
import { SaraVoiceController, SARA_VOICE_PROFILES } from './sara/saraVoice.js';
import { SaraEngine } from './sara/saraEngine.js';

const client = new SmartLabClient();
const saraVoice = new SaraVoiceController();
const saraEngine = new SaraEngine({ client });

const state = {
  activeTab: 'tv',
  discoveredBle: [],
  tomadaSync: { state: 'OFF', stageTotalSec: 0, remainingMs: 0, syncedAtMs: 0, pendingSync: false },
  buzzerSongsLoaded: false,
  meshPeers: [],
  saraTtsEnabled: true,
  saraContinuous: false,
  saraBusy: false,
  saraLog: [],
};

const dom = {};

function cacheDom() {
  const ids = [
    'globalStatus', 'tomadaTimer', 'tomadaProgressBar', 'tomadaFill',
    'saraNetBadge', 'saraBleBadge', 'saraMemTv', 'saraMemBuzzer',
    'saraMemTomada', 'saraMemBocal', 'saraContinuousBtn', 'saraTtsBtn',
    'saraTalkBtn', 'saraLogList', 'saraHeardLine', 'saraReplyLine',
  ];
  for (const id of ids) {
    dom[id] = document.getElementById(id);
  }
}

function setGlobalStatus(msg, isError = false) {
  const el = dom.globalStatus || document.getElementById('globalStatus');
  if (!el) return;
  el.textContent = msg;
  el.className = 'status-line ' + (isError ? 'error' : 'ok');
}

function setNodeStatus(id, msg, isError = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.className = 'status-line ' + (isError ? 'error' : 'ok');
}

function formatHMS(totalSec) {
  totalSec = Math.max(0, Number(totalSec) || 0);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function formatMS(totalSec) {
  totalSec = Math.max(0, Number(totalSec) || 0);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function renderModeUI() {
  const isBle = client.mode === 'ble';
  document.getElementById('modeBleBtn').classList.toggle('active', isBle);
  document.getElementById('modeWifiBtn').classList.toggle('active', !isBle);
  document.getElementById('modeBleBtn').setAttribute('aria-pressed', isBle ? 'true' : 'false');
  document.getElementById('modeWifiBtn').setAttribute('aria-pressed', !isBle ? 'true' : 'false');

  document.getElementById('blePanel').classList.toggle('hidden', !isBle);
  document.getElementById('wifiPanel').classList.toggle('hidden', isBle);
  setGlobalStatus(isBle ? 'Bluetooth (BLE)' : 'Wi-Fi local');
}

function renderBleSlots() {
  const connected = client.ble.getConnectedNodes();
  for (const key of ['tv', 'tomada', 'bocal']) {
    const label = document.getElementById(`bleSlot-${key}`);
    const btn = document.getElementById(`bleSlotBtn-${key}`);
    const info = connected[key];
    if (info) {
      label.textContent = `Conectado: ${info.name}`;
      btn.textContent = 'Desconectar';
      btn.dataset.bleAction = 'disconnect';
    } else {
      label.textContent = 'Desconectado';
      btn.textContent = 'Conectar';
      btn.dataset.bleAction = 'connect';
    }
  }
}

function renderBleFoundList() {
  const wrap = document.getElementById('bleFoundList');
  wrap.textContent = '';
  if (state.discoveredBle.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'status-line';
    empty.textContent = 'Nenhum dispositivo BLE escaneado ainda.';
    wrap.appendChild(empty);
    return;
  }

  for (const dev of state.discoveredBle) {
    const row = document.createElement('div');
    row.className = 'slot-row';
    const meta = document.createElement('div');
    meta.className = 'slot-meta';
    const title = document.createElement('strong');
    title.textContent = dev.name;
    const sub = document.createElement('small');
    const rssiTxt = dev.rssi !== null ? ` (${dev.rssi} dBm)` : '';
    const fallbackTxt = dev.isFallback ? ' (BLE próximo)' : '';
    sub.textContent = `${dev.deviceId}${rssiTxt}${fallbackTxt}`;
    meta.appendChild(title);
    meta.appendChild(sub);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary btn-small';
    const guess = dev.nodeKey || inferNodeKeyFromName(dev.name) || 'tv';
    btn.textContent = `Vincular ${NODE_DEFAULTS[guess].label}`;
    btn.addEventListener('click', async () => {
      try {
        setGlobalStatus(`Conectando em ${dev.name}...`);
        await client.ble.connect(guess, dev);
        renderBleSlots();
        setGlobalStatus(`Conectado via BLE em ${dev.name}`);
        refreshCurrentTab();
      } catch (err) {
        setGlobalStatus(err.message || 'Falha na conexão BLE', true);
      }
    });

    row.appendChild(meta);
    row.appendChild(btn);
    wrap.appendChild(row);
  }
}

async function scanAndConnectNode(nodeKey) {
  try {
    setGlobalStatus(`Buscando ${NODE_DEFAULTS[nodeKey].bleName} por BLE...`);
    const found = await client.ble.scanSmartLab(4000);
    state.discoveredBle = found;
    renderBleFoundList();

    const exact = found.find((d) => (d.nodeKey || inferNodeKeyFromName(d.name)) === nodeKey);
    const target = exact || (found.length === 1 ? found[0] : null);
    if (!target) {
      setGlobalStatus(`Selecione "${NODE_DEFAULTS[nodeKey].bleName}" na lista encontrada.`, true);
      return;
    }
    await client.ble.connect(nodeKey, target);
    renderBleSlots();
    setGlobalStatus(`Conectado em ${target.name} via BLE`);
    refreshCurrentTab();
  } catch (err) {
    setGlobalStatus(err.message || 'Falha no scan BLE', true);
  }
}

function renderBambuPresets() {
  const wrap = document.getElementById('presetGrid');
  wrap.textContent = '';
  BAMBULAB_PRESETS.forEach((preset, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-chip' + (idx === 0 ? ' active' : '');
    btn.textContent = preset.label;
    btn.setAttribute('aria-pressed', idx === 0 ? 'true' : 'false');
    btn.addEventListener('click', () => {
      const [p, m, pc, c] = preset.values;
      document.getElementById('pMin').value = Math.floor(p / 60);
      document.getElementById('pSec').value = p % 60;
      document.getElementById('mMin').value = Math.floor(m / 60);
      document.getElementById('mSec').value = m % 60;
      document.getElementById('pcMin').value = Math.floor(pc / 60);
      document.getElementById('pcSec').value = pc % 60;
      document.getElementById('cMin').value = Math.floor(c / 60);
      document.getElementById('cSec').value = c % 60;
      document.getElementById('coolingHintText').textContent = preset.hint;

      wrap.querySelectorAll('.preset-chip').forEach((other) => {
        const isCurrent = other === btn;
        other.classList.toggle('active', isCurrent);
        other.setAttribute('aria-pressed', isCurrent ? 'true' : 'false');
      });
    });
    wrap.appendChild(btn);
  });
}

function updateTomadaUI(data) {
  const stateCode = data.state || (data.on ? 'MANUAL_ON' : 'OFF');
  document.getElementById('tomadaBadge').textContent = data.stateLabel || stateCode;
  document.getElementById('tomadaFill').className = 'progress-fill ' + stateCode;

  const normalized = stateCode === 'FINISHED' ? 'OFF' : stateCode;
  document.querySelectorAll('.stage-pill').forEach((pill) => {
    const match = pill.dataset.stage === normalized;
    pill.className = 'stage-pill' + (match ? ` active-${stateCode}` : '');
  });

  state.tomadaSync.state = stateCode;
  state.tomadaSync.stageTotalSec = Number(data.stageTotalSec) || 0;
  state.tomadaSync.remainingMs = typeof data.remainingMs === 'number'
    ? Math.max(0, data.remainingMs)
    : Math.max(0, Number(data.remainingSec) || 0) * 1000;
  state.tomadaSync.syncedAtMs = Date.now();
  state.tomadaSync.pendingSync = false;

  renderTomadaTick();
  saraEngine.noteTomadaStatus(data);
  renderSaraMemory();
  setNodeStatus('tomadaStatusLine', `Relé ${data.on ? 'LIGADO' : 'DESLIGADO'} | MAC ${data.mac || '-'}`);
}

function renderTomadaTick() {
  const timerEl = dom.tomadaTimer || document.getElementById('tomadaTimer');
  const barEl = dom.tomadaProgressBar || document.getElementById('tomadaProgressBar');
  const fillEl = dom.tomadaFill || document.getElementById('tomadaFill');
  if (!timerEl || !barEl || !fillEl) return;
  const s = state.tomadaSync.state;
  const timed = s === 'PRINTING' || s === 'POST_CALIBRATION' || s === 'COOLDOWN';

  if (!timed) {
    timerEl.textContent = '00:00:00';
    fillEl.style.width = '0%';
    barEl.setAttribute('aria-valuenow', '0');
    return;
  }

  const remMs = Math.max(0, state.tomadaSync.remainingMs - Math.max(0, Date.now() - state.tomadaSync.syncedAtMs));
  timerEl.textContent = formatHMS(Math.ceil(remMs / 1000));
  const totMs = state.tomadaSync.stageTotalSec * 1000;
  const pct = totMs > 0 ? Math.min(100, Math.max(0, ((totMs - remMs) / totMs) * 100)) : 0;
  fillEl.style.width = pct.toFixed(1) + '%';
  barEl.setAttribute('aria-valuenow', String(Math.round(pct)));

  if (remMs === 0 && !state.tomadaSync.pendingSync) {
    state.tomadaSync.pendingSync = true;
    client.tomadaStatus().then(updateTomadaUI).catch(() => {});
  }
}

function updateBocalUI(data) {
  const on = Boolean(data.on);
  document.getElementById('bocalBadge').textContent = on ? 'Lâmpada: ACESA' : 'Lâmpada: APAGADA';
  document.getElementById('bocalTimer').textContent =
    data.timerActive && Number(data.remainingSec) > 0
      ? `Apaga em ${formatMS(data.remainingSec)}`
      : 'Timer desativado';
  setNodeStatus('bocalStatusLine', `MAC ${data.mac || '-'} | IP ${data.ip || '-'}`);
  saraEngine.noteBocalStatus(data);
  renderSaraMemory();
}

function renderSongs(songs) {
  const grid = document.getElementById('songList');
  grid.textContent = '';
  if (!Array.isArray(songs) || songs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'status-line';
    empty.textContent = 'Nenhuma música recebida.';
    grid.appendChild(empty);
    return;
  }
  for (const song of songs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn song-btn';
    btn.dataset.songId = song.id;
    btn.setAttribute('aria-pressed', 'false');
    btn.appendChild(document.createTextNode(song.title));
    const sub = document.createElement('small');
    sub.textContent = song.subtitle;
    btn.appendChild(sub);
    grid.appendChild(btn);
  }
}

function updateBuzzerUI(data) {
  const playing = Boolean(data.playing);
  document.querySelectorAll('#songList .song-btn').forEach((btn) => {
    const active = playing && btn.dataset.songId === data.id;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  setNodeStatus('buzzerStatusLine', playing ? `Tocando: ${data.title || data.id}` : 'Pronto para tocar', false);
  saraEngine.noteBuzzerStatus(data);
  renderSaraMemory();
}

function renderMeshPeers(data) {
  client.updateKnownPeers(data);
  const selfBox = document.getElementById('meshSelfInfo');
  if (data.self) {
    selfBox.textContent = '';
    const line1 = document.createElement('div');
    line1.textContent = `Nó consultado: ${data.self.name} (${data.self.role}) | Canal ${data.self.channel}`;
    const line2 = document.createElement('div');
    line2.appendChild(document.createTextNode('MAC: '));
    const codeMac = document.createElement('code');
    codeMac.textContent = data.self.mac;
    line2.appendChild(codeMac);
    line2.appendChild(document.createTextNode(' '));
    const codeArr = document.createElement('code');
    codeArr.textContent = data.self.macBytes;
    line2.appendChild(codeArr);
    selfBox.appendChild(line1);
    selfBox.appendChild(line2);
  }

  const list = document.getElementById('meshPeerList');
  list.textContent = '';
  const peers = Array.isArray(data.peers) ? data.peers : [];
  state.meshPeers = peers;

  if (peers.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'status-line';
    empty.textContent = 'Nenhum outro ESP respondeu ao broadcast ainda.';
    list.appendChild(empty);
    return;
  }

  for (const peer of peers) {
    const card = document.createElement('div');
    card.className = 'peer-card';

    const top = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = `${peer.name} (${peer.role})`;
    top.appendChild(strong);

    const macLine = document.createElement('div');
    const c1 = document.createElement('code');
    c1.textContent = peer.mac;
    const c2 = document.createElement('code');
    c2.textContent = peer.macBytes;
    macLine.appendChild(c1);
    macLine.appendChild(document.createTextNode(' '));
    macLine.appendChild(c2);

    const statusLine = document.createElement('div');
    statusLine.className = 'status-line';
    statusLine.textContent = `Status: ${peer.status || '-'} (${peer.ageSec}s)`;

    const actions = document.createElement('div');
    actions.className = 'peer-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-small';
    copyBtn.textContent = 'Copiar MAC';
    copyBtn.addEventListener('click', () => {
      if (navigator.clipboard) navigator.clipboard.writeText(peer.mac);
      setNodeStatus('meshStatusLine', `MAC copiado: ${peer.mac}`);
    });

    const copyBytesBtn = document.createElement('button');
    copyBytesBtn.type = 'button';
    copyBytesBtn.className = 'btn btn-small';
    copyBytesBtn.textContent = 'Copiar Array C';
    copyBytesBtn.addEventListener('click', () => {
      if (navigator.clipboard) navigator.clipboard.writeText(peer.macBytes);
      setNodeStatus('meshStatusLine', `Array copiado: ${peer.macBytes}`);
    });

    const pingBtn = document.createElement('button');
    pingBtn.type = 'button';
    pingBtn.className = 'btn btn-primary btn-small';
    pingBtn.textContent = 'Ping ESP-NOW';
    pingBtn.addEventListener('click', async () => {
      try {
        const via = document.getElementById('meshViaSelect').value;
        await client.meshSend(via, peer.mac, 'status');
        setNodeStatus('meshStatusLine', `Comando 'status' enviado via ESP-NOW para ${peer.mac}`);
      } catch (err) {
        setNodeStatus('meshStatusLine', err.message, true);
      }
    });

    actions.appendChild(copyBtn);
    actions.appendChild(copyBytesBtn);
    actions.appendChild(pingBtn);

    card.appendChild(top);
    card.appendChild(macLine);
    card.appendChild(statusLine);
    card.appendChild(actions);
    list.appendChild(card);
  }
}

async function refreshCurrentTab() {
  try {
    if (state.activeTab === 'tv') {
      const data = await client.tvStatus();
      setNodeStatus('tvStatusLine', `${data.profileName || ''} | ${data.lastSignal || 'Pronto'}`);
      if (!state.buzzerSongsLoaded) {
        const songs = await client.buzzerSongs();
        renderSongs(songs);
        state.buzzerSongsLoaded = true;
      }
      updateBuzzerUI(await client.buzzerStatus());
    } else if (state.activeTab === 'tomada') {
      updateTomadaUI(await client.tomadaStatus());
    } else if (state.activeTab === 'bocal') {
      updateBocalUI(await client.bocalStatus());
    } else if (state.activeTab === 'mesh') {
      const via = document.getElementById('meshViaSelect').value;
      renderMeshPeers(await client.meshPeers(via));
    }
  } catch (err) {
    if (state.activeTab === 'tv') setNodeStatus('tvStatusLine', err.message, true);
    if (state.activeTab === 'tomada') setNodeStatus('tomadaStatusLine', err.message, true);
    if (state.activeTab === 'bocal') setNodeStatus('bocalStatusLine', err.message, true);
    if (state.activeTab === 'mesh') setNodeStatus('meshStatusLine', err.message, true);
  }
}

async function renderSaraBadges() {
  const netBadge = dom.saraNetBadge || document.getElementById('saraNetBadge');
  const bleBadge = dom.saraBleBadge || document.getElementById('saraBleBadge');
  if (!netBadge || !bleBadge) return;

  const connectedCount = Object.keys(client.ble.getConnectedNodes()).length;
  bleBadge.textContent = `BLE: ${connectedCount} ${connectedCount === 1 ? 'nó' : 'nós'}`;
  bleBadge.className = 'badge ' + (connectedCount > 0 ? 'ok' : 'off');

  const online = await saraVoice.checkInternet();
  netBadge.textContent = online ? 'Internet: OK' : 'Sem internet';
  netBadge.className = 'badge ' + (online ? 'ok' : 'off');
}

function renderSaraMemory() {
  const memTv = dom.saraMemTv || document.getElementById('saraMemTv');
  const memBuzzer = dom.saraMemBuzzer || document.getElementById('saraMemBuzzer');
  const memTomada = dom.saraMemTomada || document.getElementById('saraMemTomada');
  const memBocal = dom.saraMemBocal || document.getElementById('saraMemBocal');
  if (!memTv) return;

  const s = saraEngine.state;
  memTv.textContent = s.tv.powerOn
    ? `Ligada${s.tv.currentApp && s.tv.currentApp !== 'none' ? ` (${s.tv.currentApp})` : ''}`
    : 'Desligada';
  memBuzzer.textContent = s.buzzer.playing
    ? `Tocando: ${s.buzzer.title || s.buzzer.id}`
    : 'Parado';
  memTomada.textContent = s.tomada.on
    ? `Ligada (${s.tomada.stateLabel || s.tomada.state})`
    : 'Desligada';
  memBocal.textContent = s.bocal.on ? 'Acesa' : 'Apagada';
}

function renderSaraButtons() {
  const contBtn = dom.saraContinuousBtn || document.getElementById('saraContinuousBtn');
  const ttsBtn = dom.saraTtsBtn || document.getElementById('saraTtsBtn');
  const talkBtn = dom.saraTalkBtn || document.getElementById('saraTalkBtn');
  if (contBtn) {
    contBtn.textContent = state.saraContinuous ? 'Escuta contínua: ON' : 'Escuta contínua: OFF';
    contBtn.className = 'btn ' + (state.saraContinuous ? 'btn-warn' : '');
    contBtn.setAttribute('aria-pressed', state.saraContinuous ? 'true' : 'false');
  }
  if (ttsBtn) {
    ttsBtn.textContent = state.saraTtsEnabled ? 'Voz SARA: ON' : 'Voz SARA: OFF';
    ttsBtn.className = 'btn ' + (state.saraTtsEnabled ? 'btn-success' : '');
    ttsBtn.setAttribute('aria-pressed', state.saraTtsEnabled ? 'true' : 'false');
  }
  if (talkBtn && !state.saraBusy) {
    talkBtn.textContent = 'Falar com a SARA';
  }
}

async function populateSaraVoiceUI() {
  const voiceSelect = document.getElementById('saraVoiceSelect');
  const profileSelect = document.getElementById('saraVoiceProfile');
  const cfg = saraVoice.getVoiceConfig();

  if (profileSelect) {
    profileSelect.textContent = '';
    for (const profile of SARA_VOICE_PROFILES) {
      const opt = document.createElement('option');
      opt.value = profile.id;
      opt.textContent = profile.label;
      profileSelect.appendChild(opt);
    }
    profileSelect.value = cfg.profileId;
  }

  if (voiceSelect) {
    const { voices } = await saraVoice.listVoices();
    voiceSelect.textContent = '';
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = 'Automática (alternativa à padrão)';
    voiceSelect.appendChild(autoOpt);

    for (const v of voices) {
      const opt = document.createElement('option');
      opt.value = v.name;
      opt.textContent = v.isDefault ? `${v.label} [padrão do sistema]` : v.label;
      voiceSelect.appendChild(opt);
    }

    const hasSaved = Array.from(voiceSelect.options).some((o) => o.value === cfg.voiceName);
    voiceSelect.value = hasSaved ? cfg.voiceName : 'auto';
  }
}

function appendSaraLog(heard, reply) {
  const list = dom.saraLogList || document.getElementById('saraLogList');
  if (!list) return;
  const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  state.saraLog.unshift({ time, heard, reply });
  state.saraLog = state.saraLog.slice(0, 6);

  list.textContent = '';
  for (const item of state.saraLog) {
    const row = document.createElement('div');
    row.className = 'sara-log-item';
    const top = document.createElement('small');
    top.textContent = `[${item.time}] Você: ${item.heard}`;
    const ans = document.createElement('div');
    ans.textContent = `SARA: ${item.reply}`;
    row.appendChild(top);
    row.appendChild(ans);
    list.appendChild(row);
  }
}

async function speakIfEnabled(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  const replyEl = dom.saraReplyLine || document.getElementById('saraReplyLine');
  if (replyEl) replyEl.textContent = `SARA: ${clean}`;
  if (state.saraTtsEnabled) {
    await saraVoice.speak(clean);
  }
}

async function executeSaraText(text, requireWakeWord) {
  const heardEl = dom.saraHeardLine || document.getElementById('saraHeardLine');
  const replyEl = dom.saraReplyLine || document.getElementById('saraReplyLine');
  if (heardEl) heardEl.textContent = `Você disse: ${text}`;
  const res = await saraEngine.executeTranscript(text, {
    requireWakeWord,
    onProgress: (msg) => {
      if (replyEl) replyEl.textContent = `SARA: ${msg}`;
    },
    onUiSync: () => {
      renderSaraMemory();
      renderSaraBadges();
    },
  });

  if (!res.handled) {
    return false;
  }

  appendSaraLog(text, res.spokenReply);
  setGlobalStatus(`SARA: ${res.spokenReply}`);
  await speakIfEnabled(res.spokenReply);
  if (state.activeTab !== 'sara') {
    refreshCurrentTab();
  }
  return true;
}

async function runSaraOnce() {
  if (state.saraBusy) {
    await saraVoice.stopListening();
    return;
  }

  const online = await saraVoice.checkInternet();
  await renderSaraBadges();
  if (!online) {
    const msg = 'Estou sem internet no momento. A SARA precisa de internet para reconhecimento de voz.';
    setGlobalStatus(msg, true);
    await speakIfEnabled(msg);
    return;
  }

  if (state.saraContinuous) {
    await stopContinuousLoop();
  }

  state.saraBusy = true;
  const talkBtn = dom.saraTalkBtn || document.getElementById('saraTalkBtn');
  const heardEl = dom.saraHeardLine || document.getElementById('saraHeardLine');
  const replyEl = dom.saraReplyLine || document.getElementById('saraReplyLine');
  if (talkBtn) talkBtn.textContent = 'Ouvindo... (toque para cancelar)';
  if (heardEl) heardEl.textContent = 'Ouvindo...';
  if (replyEl) replyEl.textContent = 'Pode falar...';

  try {
    const transcript = await saraVoice.listenOnce((partial) => {
      if (heardEl) heardEl.textContent = `Você disse: ${partial}`;
    });
    if (!transcript) {
      await speakIfEnabled('Não captei nenhuma fala. Tente novamente.');
      return;
    }
    await executeSaraText(transcript, false);
  } catch (err) {
    if (err?.code !== 'cancelled') {
      const msg = err?.message || 'Não consegui entender o comando.';
      setGlobalStatus(msg, true);
      await speakIfEnabled(msg);
    }
  } finally {
    state.saraBusy = false;
    renderSaraButtons();
  }
}

async function stopContinuousLoop() {
  state.saraContinuous = false;
  renderSaraButtons();
  await saraVoice.stopListening().catch(() => {});
}

async function startContinuousLoop() {
  const online = await saraVoice.checkInternet();
  await renderSaraBadges();
  if (!online) {
    const msg = 'Sem internet. A escuta contínua da SARA exige conexão com a internet.';
    setGlobalStatus(msg, true);
    await speakIfEnabled(msg);
    return;
  }

  const granted = await saraVoice.requestMicPermission();
  if (!granted) {
    const msg = 'Permissão de microfone negada.';
    setGlobalStatus(msg, true);
    await speakIfEnabled(msg);
    return;
  }

  state.saraContinuous = true;
  renderSaraButtons();
  await speakIfEnabled('Escuta contínua ativada. Diga SARA seguido do comando.');

  while (state.saraContinuous) {
    const stillOnline = await saraVoice.checkInternet();
    await renderSaraBadges();
    if (!stillOnline) {
      state.saraContinuous = false;
      renderSaraButtons();
      await speakIfEnabled('A internet caiu. Pausando escuta da SARA.');
      break;
    }

    const heardEl = dom.saraHeardLine || document.getElementById('saraHeardLine');
    const replyEl = dom.saraReplyLine || document.getElementById('saraReplyLine');
    try {
      if (heardEl) heardEl.textContent = 'Você disse: (aguardando "SARA...")';
      const transcript = await saraVoice.listenOnce((partial) => {
        if (heardEl) heardEl.textContent = `Ouvindo: ${partial}`;
      });
      if (!state.saraContinuous) break;
      if (transcript) {
        const matched = await executeSaraText(transcript, true);
        if (!matched && replyEl) {
          replyEl.textContent = `SARA: Aguardando você dizer "SARA" (ouvi "${transcript}").`;
        }
      }
      await new Promise((r) => setTimeout(r, 350));
    } catch (err) {
      if (!state.saraContinuous || err?.code === 'cancelled') {
        break;
      }
      if (err?.code === 'no_match' || err?.code === 'speech_timeout') {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      if (err?.code === 'offline' || err?.code === 'network') {
        state.saraContinuous = false;
        renderSaraButtons();
        await speakIfEnabled('Sem internet para reconhecer voz. Escuta contínua pausada.');
        break;
      }
      if (err?.code === 'permission' || err?.code === 'unsupported') {
        state.saraContinuous = false;
        renderSaraButtons();
        setGlobalStatus(err.message, true);
        break;
      }
      await new Promise((r) => setTimeout(r, 600));
    }
  }
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `panel-${tab}`);
  });
  if (tab === 'sara') {
    renderSaraBadges();
    renderSaraMemory();
    populateSaraVoiceUI();
  }
  refreshCurrentTab();
}

function readSec(minId, secId) {
  const m = Math.max(0, Number(document.getElementById(minId).value) || 0);
  const s = Math.max(0, Number(document.getElementById(secId).value) || 0);
  return Math.round(m * 60 + s);
}

function bindEvents() {
  client.ble.onChange = () => {
    renderBleSlots();
    renderSaraBadges();
  };

  document.getElementById('modeBleBtn').addEventListener('click', () => {
    client.setMode('ble');
    renderModeUI();
    refreshCurrentTab();
  });

  document.getElementById('modeWifiBtn').addEventListener('click', () => {
    client.setMode('wifi');
    renderModeUI();
    refreshCurrentTab();
  });

  document.getElementById('scanBleAllBtn').addEventListener('click', async () => {
    try {
      setGlobalStatus('Escaneando dispositivos SmartLab via BLE...');
      state.discoveredBle = await client.ble.scanSmartLab(4500);
      renderBleFoundList();
      const hasFallback = state.discoveredBle.some((d) => d.isFallback);
      const count = state.discoveredBle.length;
      const devWord = count === 1 ? 'dispositivo' : 'dispositivos';
      const nearWord = count === 1 ? 'próximo' : 'próximos';
      const foundWord = count === 1 ? 'encontrado' : 'encontrados';
      setGlobalStatus(
        hasFallback
          ? `${count} ${devWord} BLE ${nearWord} ${foundWord}.`
          : `${count} ${devWord} BLE ${foundWord}.`
      );
    } catch (err) {
      setGlobalStatus(err.message || 'Falha no scan BLE', true);
    }
  });

  document.getElementById('pickBleNativeBtn').addEventListener('click', async () => {
    try {
      setGlobalStatus('Abrindo seletor BLE nativo...');
      const dev = await client.ble.pickDeviceNative();
      if (!dev) return;
      state.discoveredBle = [dev, ...state.discoveredBle.filter((d) => d.deviceId !== dev.deviceId)];
      renderBleFoundList();
      const nodeKey = dev.nodeKey || inferNodeKeyFromName(dev.name) || 'tv';
      setGlobalStatus(`Conectando em ${dev.name}...`);
      await client.ble.connect(nodeKey, dev);
      renderBleSlots();
      setGlobalStatus(`Conectado via BLE em ${dev.name}`);
      refreshCurrentTab();
    } catch (err) {
      setGlobalStatus(err.message || 'Falha no seletor BLE nativo', true);
    }
  });

  for (const key of ['tv', 'tomada', 'bocal']) {
    document.getElementById(`bleSlotBtn-${key}`).addEventListener('click', async (ev) => {
      if (ev.currentTarget.dataset.bleAction === 'disconnect') {
        await client.ble.disconnect(key);
        renderBleSlots();
      } else {
        await scanAndConnectNode(key);
      }
    });
  }

  document.getElementById('saveWifiHostsBtn').addEventListener('click', () => {
    const saved = client.wifi.saveHosts({
      tv: document.getElementById('wifiHost-tv').value,
      tomada: document.getElementById('wifiHost-tomada').value,
      bocal: document.getElementById('wifiHost-bocal').value,
    });
    document.getElementById('wifiHost-tv').value = saved.tv;
    document.getElementById('wifiHost-tomada').value = saved.tomada;
    document.getElementById('wifiHost-bocal').value = saved.bocal;
    setGlobalStatus('Endereços Wi-Fi salvos.');
    refreshCurrentTab();
  });

  document.getElementById('useApIpBtn').addEventListener('click', () => {
    const saved = client.wifi.saveHosts({
      tv: 'http://192.168.4.1',
      tomada: 'http://192.168.4.1',
      bocal: 'http://192.168.4.1',
    });
    document.getElementById('wifiHost-tv').value = saved.tv;
    document.getElementById('wifiHost-tomada').value = saved.tomada;
    document.getElementById('wifiHost-bocal').value = saved.bocal;
    setGlobalStatus('Endereços AP offline (192.168.4.1) aplicados.');
    refreshCurrentTab();
  });

  document.addEventListener('click', async (ev) => {
    const tabBtn = ev.target.closest('[data-tab]');
    if (tabBtn) {
      switchTab(tabBtn.dataset.tab);
      return;
    }

    const tvCmdBtn = ev.target.closest('[data-tv-cmd]');
    if (tvCmdBtn) {
      try {
        const res = await client.tvCommand(tvCmdBtn.dataset.tvCmd);
        if (res.ok) {
          saraEngine.noteManualTvCommand(tvCmdBtn.dataset.tvCmd);
          renderSaraMemory();
        }
        setNodeStatus('tvStatusLine', res.ok ? `${res.protocol} ${res.hexCode} (${res.button})` : (res.message || 'Erro'), !res.ok);
      } catch (err) {
        setNodeStatus('tvStatusLine', err.message, true);
      }
      return;
    }

    const songBtn = ev.target.closest('[data-song-id]');
    if (songBtn) {
      try {
        updateBuzzerUI(await client.buzzerPlay(songBtn.dataset.songId));
      } catch (err) {
        setNodeStatus('buzzerStatusLine', err.message, true);
      }
      return;
    }

    const bocalTimerBtn = ev.target.closest('[data-bocal-timer]');
    if (bocalTimerBtn) {
      try {
        updateBocalUI(await client.bocalTimer(Number(bocalTimerBtn.dataset.bocalTimer)));
      } catch (err) {
        setNodeStatus('bocalStatusLine', err.message, true);
      }
    }
  });

  document.getElementById('tvTypeBtn').addEventListener('click', async () => {
    const text = document.getElementById('tvTypeInput').value.trim();
    if (!text) return;
    try {
      const res = await client.tvType(text, 180);
      setNodeStatus('tvStatusLine', res.message || 'Digitando...');
      document.getElementById('tvTypeInput').value = '';
    } catch (err) {
      setNodeStatus('tvStatusLine', err.message, true);
    }
  });

  document.getElementById('tvTypeStopBtn').addEventListener('click', async () => {
    try {
      const res = await client.tvTypeStop();
      setNodeStatus('tvStatusLine', res.message || 'Interrompido');
    } catch (err) {
      setNodeStatus('tvStatusLine', err.message, true);
    }
  });

  document.getElementById('buzzerStopBtn').addEventListener('click', async () => {
    try {
      updateBuzzerUI(await client.buzzerStop());
    } catch (err) {
      setNodeStatus('buzzerStatusLine', err.message, true);
    }
  });

  document.getElementById('tomadaStartBtn').addEventListener('click', async () => {
    try {
      const p = readSec('pMin', 'pSec');
      const m = readSec('mMin', 'mSec');
      const pc = readSec('pcMin', 'pcSec');
      const c = readSec('cMin', 'cSec');
      updateTomadaUI(await client.tomadaStart(p, m, pc, c));
    } catch (err) {
      setNodeStatus('tomadaStatusLine', err.message, true);
    }
  });

  document.getElementById('tomadaNextBtn').addEventListener('click', async () => {
    try { updateTomadaUI(await client.tomadaNext()); } catch (err) { setNodeStatus('tomadaStatusLine', err.message, true); }
  });
  document.getElementById('tomadaAddBtn').addEventListener('click', async () => {
    try { updateTomadaUI(await client.tomadaAddTime(15)); } catch (err) { setNodeStatus('tomadaStatusLine', err.message, true); }
  });
  document.getElementById('tomadaOnBtn').addEventListener('click', async () => {
    try { updateTomadaUI(await client.tomadaOn()); } catch (err) { setNodeStatus('tomadaStatusLine', err.message, true); }
  });
  document.getElementById('tomadaOffBtn').addEventListener('click', async () => {
    try { updateTomadaUI(await client.tomadaOff()); } catch (err) { setNodeStatus('tomadaStatusLine', err.message, true); }
  });

  document.getElementById('bocalToggleBtn').addEventListener('click', async () => {
    try { updateBocalUI(await client.bocalToggle()); } catch (err) { setNodeStatus('bocalStatusLine', err.message, true); }
  });
  document.getElementById('bocalOnBtn').addEventListener('click', async () => {
    try { updateBocalUI(await client.bocalOn()); } catch (err) { setNodeStatus('bocalStatusLine', err.message, true); }
  });
  document.getElementById('bocalOffBtn').addEventListener('click', async () => {
    try { updateBocalUI(await client.bocalOff()); } catch (err) { setNodeStatus('bocalStatusLine', err.message, true); }
  });

  document.getElementById('meshDiscoverBtn').addEventListener('click', async () => {
    try {
      const via = document.getElementById('meshViaSelect').value;
      setNodeStatus('meshStatusLine', 'Enviando broadcast ESP-NOW...');
      renderMeshPeers(await client.meshDiscover(via));
      setNodeStatus('meshStatusLine', 'Descoberta concluída.');
    } catch (err) {
      setNodeStatus('meshStatusLine', err.message, true);
    }
  });

  document.getElementById('saraQuickBtn').addEventListener('click', () => {
    switchTab('sara');
    runSaraOnce();
  });

  document.getElementById('saraTalkBtn').addEventListener('click', () => {
    runSaraOnce();
  });

  document.getElementById('saraContinuousBtn').addEventListener('click', () => {
    if (state.saraContinuous) {
      stopContinuousLoop();
    } else {
      startContinuousLoop();
    }
  });

  document.getElementById('saraTtsBtn').addEventListener('click', () => {
    state.saraTtsEnabled = !state.saraTtsEnabled;
    if (!state.saraTtsEnabled) {
      saraVoice.stopSpeaking();
    }
    renderSaraButtons();
  });

  const handleTextSara = async () => {
    const input = document.getElementById('saraTextInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    await executeSaraText(text, false);
  };
  document.getElementById('saraTextSendBtn').addEventListener('click', handleTextSara);
  document.getElementById('saraTextInput').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') handleTextSara();
  });

  document.getElementById('saraTvStateToggle').addEventListener('click', () => {
    saraEngine.setTvPowerManual(!saraEngine.state.tv.powerOn);
    renderSaraMemory();
    setGlobalStatus(`Memória da TV ajustada para ${saraEngine.state.tv.powerOn ? 'Ligada' : 'Desligada'}.`);
  });

  document.getElementById('saraVoiceSelect').addEventListener('change', async (ev) => {
    await saraVoice.setVoiceConfig({ voiceName: ev.target.value });
    const replyEl = dom.saraReplyLine || document.getElementById('saraReplyLine');
    if (replyEl) replyEl.textContent = 'SARA: Voz atualizada.';
  });

  document.getElementById('saraVoiceProfile').addEventListener('change', async (ev) => {
    await saraVoice.setVoiceConfig({ profileId: ev.target.value });
    const replyEl = dom.saraReplyLine || document.getElementById('saraReplyLine');
    if (replyEl) replyEl.textContent = 'SARA: Estilo de voz atualizado.';
  });

  document.getElementById('saraVoiceTestBtn').addEventListener('click', async () => {
    await speakIfEnabled('Eu sou a SARA, sistema de automação residencial assistivo.');
  });

  window.addEventListener('online', () => renderSaraBadges());
  window.addEventListener('offline', () => {
    renderSaraBadges();
    if (state.saraContinuous) {
      stopContinuousLoop();
    }
  });
}

function init() {
  cacheDom();
  document.getElementById('wifiHost-tv').value = client.wifi.hosts.tv;
  document.getElementById('wifiHost-tomada').value = client.wifi.hosts.tomada;
  document.getElementById('wifiHost-bocal').value = client.wifi.hosts.bocal;

  renderModeUI();
  renderBleSlots();
  renderBleFoundList();
  renderBambuPresets();
  renderSaraButtons();
  renderSaraMemory();
  renderSaraBadges();
  populateSaraVoiceUI();
  bindEvents();

  setInterval(() => {
    if (!document.hidden && state.activeTab === 'tomada') {
      renderTomadaTick();
    }
  }, 500);
  setInterval(() => {
    if (document.hidden) return;
    if (state.activeTab === 'tomada' || state.activeTab === 'bocal') {
      refreshCurrentTab();
    } else if (state.activeTab === 'sara') {
      renderSaraBadges();
    }
  }, 2500);
}

window.addEventListener('DOMContentLoaded', init);
