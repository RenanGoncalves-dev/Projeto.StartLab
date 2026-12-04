<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SmartLab - BLE, Wi-Fi e ESP-NOW</title>
  @vite(['resources/css/app.css', 'resources/js/app.js'])
</head>
<body>
  <main class="app">
    <header class="header">
      <div class="header-top">
        <div class="brand">SmartLab</div>
        <div class="header-actions">
          <button type="button" id="saraQuickBtn" class="btn btn-primary btn-small">SARA</button>
          <div class="mode-switch" role="group" aria-label="Modo de conexão">
            <button type="button" id="modeBleBtn" class="mode-btn active" aria-pressed="true">BLE</button>
            <button type="button" id="modeWifiBtn" class="mode-btn" aria-pressed="false">Wi-Fi</button>
          </div>
        </div>
      </div>
      <div id="globalStatus" class="status-line" role="status" aria-live="polite">Bluetooth (BLE)</div>

      <div id="blePanel" class="conn-panel">
        <div class="grid-2">
          <button type="button" id="scanBleAllBtn" class="btn btn-primary">Escanear BLE (SmartLab)</button>
          <button type="button" id="pickBleNativeBtn" class="btn">Seletor BLE nativo</button>
        </div>
        <div class="ble-slots">
          <div class="slot-row">
            <div class="slot-meta"><strong>TV &amp; Buzzer</strong><small id="bleSlot-tv">Desconectado</small></div>
            <button type="button" id="bleSlotBtn-tv" class="btn btn-small">Conectar</button>
          </div>
          <div class="slot-row">
            <div class="slot-meta"><strong>Tomada 3D</strong><small id="bleSlot-tomada">Desconectado</small></div>
            <button type="button" id="bleSlotBtn-tomada" class="btn btn-small">Conectar</button>
          </div>
          <div class="slot-row">
            <div class="slot-meta"><strong>Bocal Lâmpada</strong><small id="bleSlot-bocal">Desconectado</small></div>
            <button type="button" id="bleSlotBtn-bocal" class="btn btn-small">Conectar</button>
          </div>
        </div>
        <div id="bleFoundList" class="ble-slots"></div>
      </div>

      <div id="wifiPanel" class="conn-panel hidden">
        <div class="wifi-hosts">
          <div class="wifi-row">
            <label for="wifiHost-tv">URL TV &amp; Buzzer</label>
            <input id="wifiHost-tv" type="text" placeholder="http://philips-tv.local">
          </div>
          <div class="wifi-row">
            <label for="wifiHost-tomada">URL Tomada 3D</label>
            <input id="wifiHost-tomada" type="text" placeholder="http://tomada.local">
          </div>
          <div class="wifi-row">
            <label for="wifiHost-bocal">URL Bocal</label>
            <input id="wifiHost-bocal" type="text" placeholder="http://bocal.local">
          </div>
        </div>
        <div class="grid-2">
          <button type="button" id="saveWifiHostsBtn" class="btn btn-primary">Salvar e testar Wi-Fi</button>
          <button type="button" id="useApIpBtn" class="btn">Usar IP AP offline (192.168.4.1)</button>
        </div>
        <div class="status-line">Sem roteador: conecte no Wi-Fi do ESP e toque em "Usar IP AP offline".</div>
      </div>
    </header>

    <nav class="tabs" role="tablist" aria-label="Dispositivos SmartLab">
      <button type="button" id="tab-tv" class="tab-btn active" role="tab" aria-selected="true" aria-controls="panel-tv" data-tab="tv">TV/Buzzer</button>
      <button type="button" id="tab-tomada" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-tomada" data-tab="tomada">Tomada 3D</button>
      <button type="button" id="tab-bocal" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-bocal" data-tab="bocal">Bocal</button>
      <button type="button" id="tab-mesh" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-mesh" data-tab="mesh">ESP-NOW</button>
      <button type="button" id="tab-sara" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-sara" data-tab="sara">SARA</button>
    </nav>

    <section id="panel-tv" class="panel active" role="tabpanel" aria-labelledby="tab-tv">
      <div class="card">
        <div class="section-title">TV Philips 58PUG6654/78</div>
        <div id="tvStatusLine" class="status-line" role="status" aria-live="polite">Pronto</div>
        <div class="grid-3">
          <button type="button" class="btn btn-danger" data-tv-cmd="power">POWER</button>
          <button type="button" class="btn" data-tv-cmd="mute">MUDO</button>
          <button type="button" class="btn btn-primary" data-tv-cmd="source">SOURCE</button>
        </div>
        <div class="grid-2">
          <button type="button" class="btn" data-tv-cmd="netflix">Netflix</button>
          <button type="button" class="btn" data-tv-cmd="youtube">YouTube</button>
          <button type="button" class="btn" data-tv-cmd="home">HOME</button>
          <button type="button" class="btn" data-tv-cmd="back">VOLTAR</button>
        </div>
        <div class="grid-3">
          <div></div>
          <button type="button" class="btn" data-tv-cmd="up" aria-label="Seta para cima">▲</button>
          <div></div>
          <button type="button" class="btn" data-tv-cmd="left" aria-label="Seta para esquerda">◀</button>
          <button type="button" class="btn btn-ok" data-tv-cmd="ok">OK</button>
          <button type="button" class="btn" data-tv-cmd="right" aria-label="Seta para direita">▶</button>
          <div></div>
          <button type="button" class="btn" data-tv-cmd="down" aria-label="Seta para baixo">▼</button>
          <div></div>
        </div>
        <div class="grid-2">
          <button type="button" class="btn" data-tv-cmd="vol_up">Vol +</button>
          <button type="button" class="btn" data-tv-cmd="ch_up">Canal +</button>
          <button type="button" class="btn" data-tv-cmd="vol_down">Vol -</button>
          <button type="button" class="btn" data-tv-cmd="ch_down">Canal -</button>
        </div>
        <div class="grid-5">
          <button type="button" class="btn" data-tv-cmd="rew" aria-label="Retroceder">⏪</button>
          <button type="button" class="btn" data-tv-cmd="play" aria-label="Reproduzir">▶</button>
          <button type="button" class="btn" data-tv-cmd="pause" aria-label="Pausar">⏸</button>
          <button type="button" class="btn" data-tv-cmd="stop" aria-label="Parar">⏹</button>
          <button type="button" class="btn" data-tv-cmd="ff" aria-label="Avançar">⏩</button>
        </div>
        <div class="typer-row">
          <input type="text" id="tvTypeInput" aria-label="Texto para buscar no YouTube" placeholder="Buscar no YouTube...">
          <button type="button" id="tvTypeBtn" class="btn btn-primary">Digitar</button>
          <button type="button" id="tvTypeStopBtn" class="btn btn-danger">Parar</button>
        </div>
      </div>

      <div class="card">
        <div class="section-title">Jukebox Buzzer (GPIO 23)</div>
        <div id="buzzerStatusLine" class="status-line" role="status" aria-live="polite">Pronto para tocar</div>
        <div id="songList" class="song-list">
          <div class="status-line">Conecte para carregar as músicas.</div>
        </div>
        <button type="button" id="buzzerStopBtn" class="btn btn-danger">Parar música</button>
      </div>
    </section>

    <section id="panel-tomada" class="panel" role="tabpanel" aria-labelledby="tab-tomada">
      <div class="card">
        <div class="header-top">
          <span class="section-title">Tomada 3D</span>
          <span id="tomadaBadge" class="badge">Desligada</span>
        </div>
        <div id="tomadaStatusLine" class="status-line" role="status" aria-live="polite">Aguardando leitura...</div>
        <div class="status-card">
          <div id="tomadaTimer" class="timer-big">00:00:00</div>
          <div id="tomadaProgressBar" class="progress-bar" role="progressbar" aria-label="Progresso da etapa" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <div id="tomadaFill" class="progress-fill"></div>
          </div>
        </div>
        <div class="stage-steps">
          <div class="stage-pill" data-stage="PRINTING">1. Impressão</div>
          <div class="stage-pill" data-stage="POST_CALIBRATION">2. Pós-calibração</div>
          <div class="stage-pill" data-stage="COOLDOWN">3. Resfriamento</div>
          <div class="stage-pill" data-stage="OFF">4. Desligada</div>
        </div>
        <div id="presetGrid" class="grid-2"></div>
        <div class="hint-box">
          <div id="coolingHintText">Teste rápido em bancada para validar a sequência completa do relé em segundos.</div>
          <small>A tomada atua por tempo, sem ler o sensor de temperatura da impressora.</small>
        </div>
        <div class="var-row">
          <div class="var-label">Impressão</div>
          <div class="time-inputs">
            <input id="pMin" type="number" min="0" value="0" aria-label="Minutos de impressão"><span>m</span>
            <input id="pSec" type="number" min="0" value="10" aria-label="Segundos de impressão"><span>s</span>
          </div>
        </div>
        <div class="var-row">
          <div class="var-label">Margem</div>
          <div class="time-inputs">
            <input id="mMin" type="number" min="0" value="0" aria-label="Minutos de margem"><span>m</span>
            <input id="mSec" type="number" min="0" value="5" aria-label="Segundos de margem"><span>s</span>
          </div>
        </div>
        <div class="var-row">
          <div class="var-label">Pós-calibração</div>
          <div class="time-inputs">
            <input id="pcMin" type="number" min="0" value="0" aria-label="Minutos de pós-calibração"><span>m</span>
            <input id="pcSec" type="number" min="0" value="5" aria-label="Segundos de pós-calibração"><span>s</span>
          </div>
        </div>
        <div class="var-row">
          <div class="var-label">Resfriamento</div>
          <div class="time-inputs">
            <input id="cMin" type="number" min="0" value="0" aria-label="Minutos de resfriamento"><span>m</span>
            <input id="cSec" type="number" min="0" value="10" aria-label="Segundos de resfriamento"><span>s</span>
          </div>
        </div>
        <button type="button" id="tomadaStartBtn" class="btn btn-primary">Iniciar ciclo</button>
        <div class="grid-2">
          <button type="button" id="tomadaNextBtn" class="btn btn-warn">Avançar etapa</button>
          <button type="button" id="tomadaAddBtn" class="btn">+15s na etapa</button>
          <button type="button" id="tomadaOnBtn" class="btn btn-success">Ligar manual</button>
          <button type="button" id="tomadaOffBtn" class="btn btn-danger">Desligar agora</button>
        </div>
      </div>
    </section>

    <section id="panel-bocal" class="panel" role="tabpanel" aria-labelledby="tab-bocal">
      <div class="card">
        <div class="header-top">
          <span class="section-title">Bocal Inteligente</span>
          <span id="bocalBadge" class="badge">Desligado</span>
        </div>
        <div id="bocalStatusLine" class="status-line" role="status" aria-live="polite">Aguardando leitura...</div>
        <div class="status-card">
          <div id="bocalTimer" class="timer-big">Timer desativado</div>
        </div>
        <button type="button" id="bocalToggleBtn" class="btn btn-primary">Alternar lâmpada</button>
        <div class="grid-2">
          <button type="button" id="bocalOnBtn" class="btn btn-success">Acender</button>
          <button type="button" id="bocalOffBtn" class="btn btn-danger">Apagar</button>
        </div>
        <div class="section-title">Timer para apagar</div>
        <div class="grid-4">
          <button type="button" class="btn btn-small" data-bocal-timer="10">10s</button>
          <button type="button" class="btn btn-small" data-bocal-timer="300">5 min</button>
          <button type="button" class="btn btn-small" data-bocal-timer="1800">30 min</button>
          <button type="button" class="btn btn-danger btn-small" data-bocal-timer="0">Cancelar</button>
        </div>
      </div>
    </section>

    <section id="panel-mesh" class="panel" role="tabpanel" aria-labelledby="tab-mesh">
      <div class="card">
        <div class="section-title">Descoberta ESP-NOW e MAC Address</div>
        <div class="wifi-row">
          <label for="meshViaSelect">Consultar rede através do nó:</label>
          <select id="meshViaSelect">
            <option value="tv">SmartLab-TV</option>
            <option value="tomada">SmartLab-Tomada</option>
            <option value="bocal">SmartLab-Bocal</option>
          </select>
        </div>
        <button type="button" id="meshDiscoverBtn" class="btn btn-primary">Descobrir MACs via ESP-NOW</button>
        <div id="meshStatusLine" class="status-line" role="status" aria-live="polite">Pronto</div>
        <div id="meshSelfInfo" class="peer-card"></div>
        <div id="meshPeerList" class="peer-list"></div>
      </div>
    </section>

    <section id="panel-sara" class="panel" role="tabpanel" aria-labelledby="tab-sara">
      <div class="card">
        <div class="header-top">
          <div class="section-title">Assistente de Voz SARA</div>
          <div class="badge-row">
            <span id="saraNetBadge" class="badge off">Internet: checando</span>
            <span id="saraBleBadge" class="badge off">BLE: 0 nós</span>
          </div>
        </div>
        <div class="hint-box">
          Reconhecimento de voz online em português, com resposta falada e controle por Bluetooth (BLE).
          <small>Exemplos: "Quem é você?", "O que você é capaz de fazer?", "SARA, ligue a TV e coloque no YouTube", "iniciar ciclo PLA".</small>
        </div>

        <button type="button" id="saraTalkBtn" class="btn btn-primary">Falar com a SARA</button>
        <div class="grid-2">
          <button type="button" id="saraContinuousBtn" class="btn" aria-pressed="false">Escuta contínua: OFF</button>
          <button type="button" id="saraTtsBtn" class="btn btn-success" aria-pressed="true">Voz SARA: ON</button>
        </div>

        <div class="sara-reply-box">
          <div id="saraHeardLine" class="status-line">Aguardando comando de voz</div>
          <div id="saraReplyLine" class="sara-reply-text" role="status" aria-live="polite">SARA pronta.</div>
        </div>

        <div class="typer-row">
          <input id="saraTextInput" type="text" aria-label="Comando de texto para a SARA" placeholder="Testar comando por texto (ex: coloca no youtube)">
          <button type="button" id="saraTextSendBtn" class="btn btn-primary">Enviar</button>
        </div>
      </div>

      <div class="card">
        <div class="section-title">Voz da SARA</div>
        <div class="wifi-hosts">
          <div class="wifi-row">
            <label for="saraVoiceSelect">Voz do aparelho (pt-BR)</label>
            <select id="saraVoiceSelect">
              <option value="auto">Automática (alternativa à padrão)</option>
            </select>
          </div>
          <div class="wifi-row">
            <label for="saraVoiceProfile">Estilo da voz</label>
            <select id="saraVoiceProfile"></select>
          </div>
        </div>
        <button type="button" id="saraVoiceTestBtn" class="btn">Testar voz da SARA</button>
      </div>

      <div class="card">
        <div class="header-top">
          <div class="section-title">Memória de estado da SARA</div>
          <button type="button" id="saraTvStateToggle" class="btn btn-small">Alternar TV (IR)</button>
        </div>
        <div class="sara-mem-grid">
          <div class="slot-row"><div class="slot-meta"><strong>TV Philips (IR)</strong><small id="saraMemTv">Desligada</small></div></div>
          <div class="slot-row"><div class="slot-meta"><strong>Buzzer</strong><small id="saraMemBuzzer">Parado</small></div></div>
          <div class="slot-row"><div class="slot-meta"><strong>Impressora 3D</strong><small id="saraMemTomada">Desligada</small></div></div>
          <div class="slot-row"><div class="slot-meta"><strong>Luz / Bocal</strong><small id="saraMemBocal">Apagada</small></div></div>
        </div>
      </div>

      <div class="card">
        <div class="section-title">Últimas respostas da SARA</div>
        <div id="saraLogList" class="sara-log-list"></div>
      </div>
    </section>
  </main>
</body>
</html>
