// Bocal de Lampada Inteligente Wi-Fi - ESP32-C3 Super Mini
// Rele 1 canal no GPIO 0 (Active-LOW), API HTTP com CORS e mDNS (bocal.local).

#include <Arduino.h>
#include <ESPmDNS.h>
#include <WebServer.h>
#include <WiFi.h>
#include "smartlab_ble.h"
#include "smartlab_espnow.h"

constexpr uint8_t RELAY_PIN = 0;
constexpr bool RELAY_ACTIVE_LOW = true;

constexpr char WIFI_SSID[] = "GREENLANTERN 2532";
constexpr char WIFI_PASS[] = "verde123";
constexpr char MDNS_HOSTNAME[] = "bocal";

WebServer server(80);
bool lampState = false;

bool timerActive = false;
uint32_t timerStartMs = 0;
uint32_t timerDurationSec = 0;

char deviceMacStr[18] = "00:00:00:00:00:00";
uint8_t deviceMacBytes[6] = {0, 0, 0, 0, 0, 0};

void initDeviceMac() {
  WiFi.macAddress(deviceMacBytes);
  snprintf(deviceMacStr, sizeof(deviceMacStr),
           "%02X:%02X:%02X:%02X:%02X:%02X",
           deviceMacBytes[0], deviceMacBytes[1], deviceMacBytes[2],
           deviceMacBytes[3], deviceMacBytes[4], deviceMacBytes[5]);
}

void formatCurrentIp(char* out, size_t len) {
  IPAddress ip = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP() : WiFi.softAPIP();
  snprintf(out, len, "%u.%u.%u.%u", ip[0], ip[1], ip[2], ip[3]);
}

void setLamp(bool on) {
  lampState = on;
  if (RELAY_ACTIVE_LOW) {
    if (on) {
      pinMode(RELAY_PIN, OUTPUT);
      digitalWrite(RELAY_PIN, LOW);
    } else {
      // Alta impedancia (INPUT) corta totalmente a corrente, evitando que reles 5V
      // continuem acionados com os 3.3V do nivel HIGH do ESP32.
      digitalWrite(RELAY_PIN, HIGH);
      pinMode(RELAY_PIN, INPUT);
    }
  } else {
    pinMode(RELAY_PIN, OUTPUT);
    digitalWrite(RELAY_PIN, on ? HIGH : LOW);
  }

  if (!on) {
    timerActive = false;
    timerDurationSec = 0;
  }

  if (Serial) {
    Serial.printf("[BOCAL] Lampada: %s\n", lampState ? "ACESA" : "APAGADA");
  }
}

uint32_t getRemainingTimerSec() {
  if (!timerActive || !lampState) return 0;
  uint32_t elapsedSec = (millis() - timerStartMs) / 1000;
  if (elapsedSec >= timerDurationSec) return 0;
  return timerDurationSec - elapsedSec;
}

uint32_t getRemainingTimerMs() {
  if (!timerActive || !lampState) return 0;
  uint32_t elapsedMs = millis() - timerStartMs;
  uint32_t totalMs = timerDurationSec * 1000UL;
  if (elapsedMs >= totalMs) return 0;
  return totalMs - elapsedMs;
}

void startAutoOffTimer(uint32_t seconds) {
  if (seconds == 0) {
    timerActive = false;
    timerDurationSec = 0;
    return;
  }
  setLamp(true);
  timerActive = true;
  timerStartMs = millis();
  timerDurationSec = seconds;
  if (Serial) {
    Serial.printf("[BOCAL] Timer ativado: desligar em %u segundos.\n", seconds);
  }
}

void updateTimer() {
  if (timerActive && lampState && getRemainingTimerMs() == 0) {
    if (Serial) {
      Serial.println("[BOCAL] Timer finalizado! Apagando a lampada.");
    }
    setLamp(false);
  }
}

void addCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
  server.sendHeader("Cache-Control", "no-store");
}

bool handlePreflight() {
  if (server.method() == HTTP_OPTIONS) {
    addCorsHeaders();
    server.send(204);
    return true;
  }
  return false;
}

void formatStatusJson(char* json, size_t len) {
  char macBytesStr[40];
  snprintf(macBytesStr, sizeof(macBytesStr),
           "{0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X}",
           deviceMacBytes[0], deviceMacBytes[1], deviceMacBytes[2],
           deviceMacBytes[3], deviceMacBytes[4], deviceMacBytes[5]);

  char ipStr[16];
  formatCurrentIp(ipStr, sizeof(ipStr));

  snprintf(json, len,
           "{\"ok\":true,\"on\":%s,\"timerActive\":%s,\"remainingSec\":%lu,\"remainingMs\":%lu,\"timerTotalSec\":%lu,"
           "\"mac\":\"%s\",\"ip\":\"%s\",\"hostname\":\"%s\"}",
           lampState ? "true" : "false",
           timerActive ? "true" : "false",
           static_cast<unsigned long>(getRemainingTimerSec()),
           static_cast<unsigned long>(getRemainingTimerMs()),
           static_cast<unsigned long>(timerDurationSec),
           deviceMacStr,
           ipStr,
           MDNS_HOSTNAME);
}

void sendStatusJson() {
  char json[256];
  formatStatusJson(json, sizeof(json));
  addCorsHeaders();
  server.send(200, "application/json", json);
}

void formatBocalMeshStatus(char* out, size_t len) {
  snprintf(out, len, "on=%d,rem=%lus",
           lampState ? 1 : 0,
           static_cast<unsigned long>(getRemainingTimerSec()));
}

static void replyBocalStatus(String& replyOut) {
  char json[256];
  formatStatusJson(json, sizeof(json));
  replyOut = json;
}

void executeBocalUnifiedCommand(const char* cmd, String& replyOut) {
  if (!cmd || cmd[0] == '\0') {
    replyOut = "{\"ok\":false,\"message\":\"Comando vazio\"}";
    return;
  }
  if (strcmp(cmd, "status") == 0) {
    replyBocalStatus(replyOut);
    return;
  }
  if (strcmp(cmd, "mac") == 0) {
    char ipStr[16];
    formatCurrentIp(ipStr, sizeof(ipStr));
    char json[224];
    snprintf(json, sizeof(json),
             "{\"ok\":true,\"role\":\"bocal\",\"mac\":\"%s\",\"macBytes\":\"%s\",\"ip\":\"%s\"}",
             slSelfMac.str, slSelfMac.cArray, ipStr);
    replyOut = json;
    return;
  }
  char st[96];
  formatBocalMeshStatus(st, sizeof(st));
  if (smartlabHandleMeshCommand(cmd, st, replyOut)) {
    return;
  }
  if (strcmp(cmd, "on") == 0) {
    timerActive = false;
    timerDurationSec = 0;
    setLamp(true);
    replyBocalStatus(replyOut);
    return;
  }
  if (strcmp(cmd, "off") == 0) {
    setLamp(false);
    replyBocalStatus(replyOut);
    return;
  }
  if (strcmp(cmd, "toggle") == 0) {
    timerActive = false;
    timerDurationSec = 0;
    setLamp(!lampState);
    replyBocalStatus(replyOut);
    return;
  }
  if (strncmp(cmd, "timer:", 6) == 0) {
    long rawSec = atol(cmd + 6);
    uint32_t sec = (rawSec > 0) ? static_cast<uint32_t>(rawSec) : 0;
    startAutoOffTimer(sec);
    replyBocalStatus(replyOut);
    return;
  }
  replyOut = "{\"ok\":false,\"message\":\"Comando desconhecido no bocal\"}";
}

void onBocalEspNowCmd(const char* cmd, char* replyOut, size_t replySize) {
  if (cmd && (strcmp(cmd, "status") == 0 || strcmp(cmd, "on") == 0 ||
              strcmp(cmd, "off") == 0 || strcmp(cmd, "toggle") == 0 ||
              strncmp(cmd, "timer:", 6) == 0)) {
    String unused;
    executeBocalUnifiedCommand(cmd, unused);
    snprintf(replyOut, replySize,
             "{\"ok\":true,\"on\":%s,\"timerActive\":%s,\"remainingSec\":%lu}",
             lampState ? "true" : "false",
             timerActive ? "true" : "false",
             static_cast<unsigned long>(getRemainingTimerSec()));
    return;
  }
  String reply;
  executeBocalUnifiedCommand(cmd, reply);
  snprintf(replyOut, replySize, "%s", reply.c_str());
}

void onBocalBleCmd(const char* cmd, String& replyOut) {
  executeBocalUnifiedCommand(cmd, replyOut);
}

const char HTML_PAGE[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Bocal Inteligente</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: #0f1115;
      color: #edf0f4;
    }
    .card {
      width: 100%;
      max-width: 410px;
      background: #171a21;
      border: 1px solid #2b313d;
      border-radius: 18px;
      padding: 24px 20px;
      text-align: center;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.35);
    }
    h1 { margin: 0 0 6px; font-size: 1.35rem; }
    .subtitle { margin: 0 0 20px; font-size: 0.84rem; color: #94a0b2; }

    button:focus-visible,
    input:focus-visible {
      outline: 2px solid #5b84b1;
      outline-offset: 2px;
    }

    .bulb-btn {
      width: 136px;
      height: 136px;
      border-radius: 50%;
      border: 3px solid #3c4454;
      background: #0f1115;
      color: #94a0b2;
      font-size: 0.95rem;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: border-color 0.2s ease, color 0.2s ease, transform 0.1s ease;
    }
    .bulb-btn svg {
      width: 44px;
      height: 44px;
      stroke: currentColor;
      fill: none;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .bulb-btn.on {
      border-color: #d69e2e;
      color: #f6e05e;
      background: #1d1b14;
    }
    .bulb-btn.off {
      border-color: #3c4454;
      color: #94a0b2;
    }
    .bulb-btn:active { transform: scale(0.96); }

    .status-badge {
      margin: 18px 0 16px;
      display: inline-block;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 0.86rem;
      font-weight: 600;
      background: #1f242e;
      border: 1px solid #2b313d;
      color: #cbd5e1;
    }
    .status-badge.on { background: #2d2614; border-color: #b7791f; color: #f6e05e; }
    .status-badge.off { background: #1f242e; color: #cbd5e1; }
    .status-badge.error { background: #3b1c1c; border-color: #b84444; color: #fecaca; }

    .actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 14px;
    }
    .btn {
      border: 1px solid #2b313d;
      border-radius: 10px;
      padding: 12px;
      font-size: 0.92rem;
      font-weight: 600;
      cursor: pointer;
      color: #edf0f4;
      background: #1f242e;
    }
    .btn:active { transform: scale(0.97); }
    .btn-on { background: #276749; border-color: #2f855a; color: #fff; }
    .btn-off { background: #9b2c2c; border-color: #b84444; color: #fff; }

    .timer-box {
      background: #0f1115;
      border: 1px solid #2b313d;
      border-radius: 12px;
      padding: 12px;
      text-align: left;
    }
    .timer-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
      font-size: 0.82rem;
      color: #cbd5e1;
      font-weight: 600;
    }
    .timer-countdown {
      font-family: ui-monospace, monospace;
      color: #ecc94b;
      font-size: 0.9rem;
    }
    .timer-custom {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 10px;
    }
    .timer-custom input {
      width: 68px;
      padding: 7px 8px;
      border-radius: 8px;
      border: 1px solid #2b313d;
      background: #171a21;
      color: #edf0f4;
      text-align: center;
      font-size: 0.85rem;
    }
    .timer-custom span { font-size: 0.78rem; color: #94a0b2; }
    .timer-custom button {
      margin-left: auto;
      background: #3d638c;
      border: 1px solid #5b84b1;
      color: #fff;
      border-radius: 8px;
      padding: 7px 12px;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }
    .timer-chips {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
    }
    .chip {
      background: #171a21;
      border: 1px solid #2b313d;
      color: #edf0f4;
      border-radius: 8px;
      padding: 8px 4px;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
    }
    .chip:hover { border-color: #5b84b1; }
    .chip.cancel { color: #fecaca; border-color: #742a2a; }

    .device-info {
      margin-top: 16px;
      padding-top: 12px;
      border-top: 1px solid #2b313d;
      font-size: 0.76rem;
      color: #94a0b2;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .device-info code {
      font-family: ui-monospace, monospace;
      color: #edf0f4;
      background: #0f1115;
      padding: 2px 6px;
      border-radius: 6px;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Bocal Inteligente</h1>
    <p class="subtitle">Controle de Lampada Comum - ESP32-C3 (GPIO 0)</p>

    <button id="bulbBtn" type="button" class="bulb-btn off" data-action="/toggle" aria-pressed="false" aria-label="Alternar lampada">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 18h6"/>
        <path d="M10 22h4"/>
        <path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>
      </svg>
      <span id="btnLabel">APAGADA</span>
    </button>

    <div>
      <span id="statusBadge" class="status-badge" role="status" aria-live="polite">Conectando...</span>
    </div>

    <div class="actions">
      <button type="button" class="btn btn-on" data-action="/on">Acender</button>
      <button type="button" class="btn btn-off" data-action="/off">Apagar</button>
    </div>

    <section class="timer-box" aria-label="Timer para apagar">
      <div class="timer-header">
        <span>Timer automatico</span>
        <span id="timerCountdown" class="timer-countdown">Desativado</span>
      </div>
      <div class="timer-custom">
        <input type="number" id="tMin" min="0" value="5" aria-label="Minutos do timer"><span>min</span>
        <input type="number" id="tSec" min="0" max="59" value="0" aria-label="Segundos do timer"><span>seg</span>
        <button type="button" id="applyTimerBtn">Ligar c/ timer</button>
      </div>
      <div class="timer-chips">
        <button type="button" class="chip" data-action="/timer?sec=60">1 min</button>
        <button type="button" class="chip" data-action="/timer?sec=300">5 min</button>
        <button type="button" class="chip" data-action="/timer?sec=900">15 min</button>
        <button type="button" class="chip" data-action="/timer?sec=1800">30 min</button>
        <button type="button" class="chip" data-action="/timer?sec=3600">1 hora</button>
        <button type="button" class="chip cancel" data-action="/timer?sec=0">Cancelar</button>
      </div>
    </section>

    <div class="device-info">
      <div>MAC: <code id="macValue">--:--:--:--:--:--</code></div>
      <div>IP: <code id="ipValue">---</code></div>
    </div>
  </main>

  <script>
    let inFlight = false;
    const timerSync = { active: false, remainingMs: 0, syncedAtMs: 0 };

    function formatTime(sec) {
      sec = Math.max(0, Number(sec) || 0);
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = sec % 60;
      if (h > 0) return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
      return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }

    function renderTimerTick() {
      const cd = document.getElementById('timerCountdown');
      if (!timerSync.active) {
        cd.textContent = 'Desativado';
        return;
      }
      const remMs = Math.max(0, timerSync.remainingMs - (Date.now() - timerSync.syncedAtMs));
      const remSec = Math.ceil(remMs / 1000);
      cd.textContent = remSec > 0 ? 'Apaga em ' + formatTime(remSec) : 'Finalizando...';
    }

    function showConnectionError() {
      const badge = document.getElementById('statusBadge');
      badge.className = 'status-badge error';
      badge.textContent = 'Sem conexao com o bocal';
    }

    function updateUI(data) {
      const on = Boolean(data.on);
      const btn = document.getElementById('bulbBtn');
      const label = document.getElementById('btnLabel');
      const badge = document.getElementById('statusBadge');

      btn.className = 'bulb-btn ' + (on ? 'on' : 'off');
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      badge.className = 'status-badge ' + (on ? 'on' : 'off');
      label.textContent = on ? 'ACESA' : 'APAGADA';
      badge.textContent = 'Lampada: ' + (on ? 'ACESA' : 'APAGADA');

      timerSync.active = Boolean(data.timerActive && on && (data.remainingMs > 0 || data.remainingSec > 0));
      timerSync.remainingMs = data.remainingMs > 0 ? Number(data.remainingMs) : (Number(data.remainingSec) || 0) * 1000;
      timerSync.syncedAtMs = Date.now();
      renderTimerTick();

      if (data.mac) document.getElementById('macValue').textContent = data.mac;
      if (data.ip) document.getElementById('ipValue').textContent = data.ip;
    }

    async function sendAction(path) {
      try {
        const res = await fetch(path, { cache: 'no-store' });
        if (!res.ok) throw new Error();
        updateUI(await res.json());
      } catch (e) {
        showConnectionError();
      }
    }

    async function fetchStatus() {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch('/status', { cache: 'no-store' });
        if (!res.ok) throw new Error();
        updateUI(await res.json());
      } catch (e) {
        showConnectionError();
      } finally {
        inFlight = false;
      }
    }

    document.addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (target) sendAction(target.dataset.action);
    });

    document.getElementById('applyTimerBtn').addEventListener('click', () => {
      const m = Math.max(0, Number(document.getElementById('tMin').value) || 0);
      const s = Math.max(0, Number(document.getElementById('tSec').value) || 0);
      const total = Math.round(m * 60 + s);
      sendAction('/timer?sec=' + total);
    });

    fetchStatus();
    setInterval(fetchStatus, 2000);
    setInterval(renderTimerTick, 500);
  </script>
</body>
</html>
)rawliteral";

void setupWebServer() {
  server.on("/", HTTP_GET, []() {
    addCorsHeaders();
    server.send_P(200, "text/html", HTML_PAGE);
  });

  server.on("/status", HTTP_GET, []() {
    sendStatusJson();
  });

  server.on("/mac", HTTP_GET, []() {
    sendStatusJson();
  });

  server.on("/on", HTTP_ANY, []() {
    if (handlePreflight()) return;
    timerActive = false;
    timerDurationSec = 0;
    setLamp(true);
    sendStatusJson();
  });

  server.on("/off", HTTP_ANY, []() {
    if (handlePreflight()) return;
    setLamp(false);
    sendStatusJson();
  });

  server.on("/toggle", HTTP_ANY, []() {
    if (handlePreflight()) return;
    timerActive = false;
    timerDurationSec = 0;
    setLamp(!lampState);
    sendStatusJson();
  });

  server.on("/timer", HTTP_ANY, []() {
    if (handlePreflight()) return;
    long rawSec = server.hasArg("sec") ? server.arg("sec").toInt() : 0;
    uint32_t sec = (rawSec > 0) ? static_cast<uint32_t>(rawSec) : 0;
    startAutoOffTimer(sec);
    sendStatusJson();
  });

  server.on("/api/mesh/peers", HTTP_GET, []() {
    String json;
    char st[96];
    formatBocalMeshStatus(st, sizeof(st));
    smartlabEspNowPeersToJson(json, st);
    addCorsHeaders();
    server.send(200, "application/json", json);
  });

  server.on("/api/mesh/discover", HTTP_ANY, []() {
    if (handlePreflight()) return;
    smartlabEspNowBroadcastDiscover();
    String json;
    char st[96];
    formatBocalMeshStatus(st, sizeof(st));
    smartlabEspNowPeersToJson(json, st);
    addCorsHeaders();
    server.send(200, "application/json", json);
  });

  server.on("/api/mesh/send", HTTP_ANY, []() {
    if (handlePreflight()) return;
    if (!server.hasArg("mac") || !server.hasArg("cmd")) {
      addCorsHeaders();
      server.send(400, "application/json", "{\"ok\":false,\"message\":\"Parametros mac e cmd obrigatorios\"}");
      return;
    }
    uint8_t targetMac[6];
    if (!smartlabParseMacString(server.arg("mac").c_str(), targetMac)) {
      addCorsHeaders();
      server.send(400, "application/json", "{\"ok\":false,\"message\":\"MAC invalido\"}");
      return;
    }
    bool ok = smartlabEspNowSendCommand(targetMac, server.arg("cmd").c_str());
    addCorsHeaders();
    server.send(ok ? 200 : 500, "application/json",
                ok ? "{\"ok\":true,\"sent\":true}" : "{\"ok\":false,\"message\":\"Falha ao enviar ESP-NOW\"}");
  });

  server.begin();
}

void setup() {
  Serial.begin(115200);

  setLamp(false);

  uint32_t serialWaitStart = millis();
  while (!Serial && (millis() - serialWaitStart < 3000)) {
    delay(10);
  }
  delay(200);

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(true);
  WiFi.setAutoReconnect(true);
  initDeviceMac();

  Serial.println();
  Serial.println("=== Bocal de Lampada Inteligente - ESP32-C3 Super Mini ===");
  Serial.printf("Rele -> GPIO %d | Logica: %s\n",
                RELAY_PIN,
                RELAY_ACTIVE_LOW ? "Active-LOW (LOW = Ligado)" : "Active-HIGH (HIGH = Ligado)");
  Serial.printf("MAC Address (STA): %s\n", deviceMacStr);
  Serial.printf("MAC p/ ESP-NOW   : {0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X}\n",
                deviceMacBytes[0], deviceMacBytes[1], deviceMacBytes[2],
                deviceMacBytes[3], deviceMacBytes[4], deviceMacBytes[5]);
  Serial.printf("Conectando ao Wi-Fi: %s (ate 8s)\n", WIFI_SSID);

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  WiFi.setTxPower(WIFI_POWER_8_5dBm);

  uint32_t wifiStart = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - wifiStart < 8000)) {
    delay(400);
    Serial.print(".");
  }

  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Conectado! IP: http://");
    Serial.println(WiFi.localIP());
    if (MDNS.begin(MDNS_HOSTNAME)) {
      Serial.printf("mDNS ativo: http://%s.local\n", MDNS_HOSTNAME);
    }
  } else {
    Serial.println("Nao conectou em 8s. Subindo AP offline 'Bocal-Lampada' (canal 1)...");
    WiFi.setAutoReconnect(false);
    WiFi.disconnect(false);
    delay(100);
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP("Bocal-Lampada", nullptr, 1);
    Serial.print("AP ativo! Acesse: http://");
    Serial.println(WiFi.softAPIP());
  }

  smartlabEspNowInit(SL_ROLE_BOCAL, "SmartLab-Bocal");
  smartlabBleInit("SmartLab-Bocal");
  setupWebServer();
  Serial.println("Servidor web e BLE do bocal iniciados!");
}

void loop() {
  server.handleClient();
  updateTimer();
  smartlabEspNowPoll(onBocalEspNowCmd, formatBocalMeshStatus);
  smartlabBlePoll(onBocalBleCmd);

  static uint32_t lastHeartbeatMs = 0;
  if (millis() - lastHeartbeatMs >= 5000) {
    lastHeartbeatMs = millis();
    char ipStr[16];
    formatCurrentIp(ipStr, sizeof(ipStr));
    Serial.printf("[BOCAL] http://%s | Lampada: %s | Timer: %us\n",
                  ipStr,
                  lampState ? "ACESA" : "APAGADA",
                  getRemainingTimerSec());
  }
}
