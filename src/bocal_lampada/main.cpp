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

  Serial.printf("[BOCAL] Lampada: %s\n", lampState ? "ACESA" : "APAGADA");
}

uint32_t getRemainingTimerSec() {
  if (!timerActive || !lampState) return 0;
  uint32_t elapsedSec = (millis() - timerStartMs) / 1000;
  if (elapsedSec >= timerDurationSec) return 0;
  return timerDurationSec - elapsedSec;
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
  Serial.printf("[BOCAL] Timer ativado: desligar em %u segundos.\n", seconds);
}

void updateTimer() {
  if (timerActive && lampState && getRemainingTimerSec() == 0) {
    Serial.println("[BOCAL] Timer finalizado! Apagando a lampada.");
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
           "{\"on\":%s,\"timerActive\":%s,\"remainingSec\":%lu,"
           "\"mac\":\"%s\",\"macBytes\":\"%s\",\"ip\":\"%s\",\"hostname\":\"%s\"}",
           lampState ? "true" : "false",
           timerActive ? "true" : "false",
           static_cast<unsigned long>(getRemainingTimerSec()),
           deviceMacStr,
           macBytesStr,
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
      background: #0f172a;
      color: #f8fafc;
    }
    .card {
      width: 100%;
      max-width: 390px;
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 22px;
      padding: 28px 24px;
      text-align: center;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
    }
    h1 { margin: 0 0 6px; font-size: 1.4rem; }
    .subtitle { margin: 0 0 22px; font-size: 0.85rem; color: #94a3b8; }

    button:focus-visible {
      outline: 2px solid #facc15;
      outline-offset: 2px;
    }

    .bulb-btn {
      width: 146px;
      height: 146px;
      border-radius: 50%;
      border: 4px solid #475569;
      background: #0f172a;
      color: #94a3b8;
      font-size: 1rem;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.1s ease;
      box-shadow: inset 0 0 20px rgba(0, 0, 0, 0.5);
    }
    .bulb-btn svg {
      width: 48px;
      height: 48px;
      stroke: currentColor;
      fill: none;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .bulb-btn.on {
      border-color: #facc15;
      color: #fde047;
      box-shadow: 0 0 36px rgba(250, 204, 21, 0.45), inset 0 0 18px rgba(250, 204, 21, 0.2);
    }
    .bulb-btn.off {
      border-color: #475569;
      color: #94a3b8;
    }
    .bulb-btn:active { transform: scale(0.95); }

    .status-badge {
      margin: 20px 0 18px;
      display: inline-block;
      padding: 6px 16px;
      border-radius: 999px;
      font-size: 0.9rem;
      font-weight: 600;
      background: #334155;
      color: #cbd5e1;
    }
    .status-badge.on { background: rgba(250, 204, 21, 0.16); color: #fde047; }
    .status-badge.off { background: rgba(148, 163, 184, 0.14); color: #cbd5e1; }
    .status-badge.error { background: rgba(239, 68, 68, 0.18); color: #fca5a5; }

    .actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
    }
    .btn {
      border: none;
      border-radius: 12px;
      padding: 13px;
      font-size: 0.95rem;
      font-weight: 600;
      cursor: pointer;
      color: #fff;
      transition: background 0.15s, transform 0.1s;
    }
    .btn:active { transform: scale(0.97); }
    .btn-on { background: #eab308; color: #0f172a; }
    .btn-on:hover { background: #facc15; }
    .btn-off { background: #475569; }
    .btn-off:hover { background: #64748b; }

    .timer-box {
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 14px;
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
      color: #fde047;
      font-size: 0.9rem;
    }
    .timer-chips {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
    }
    .chip {
      background: #1e293b;
      border: 1px solid #334155;
      color: #e2e8f0;
      border-radius: 8px;
      padding: 8px 4px;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
    }
    .chip:hover { border-color: #facc15; color: #fde047; }
    .chip.cancel { color: #fca5a5; border-color: #7f1d1d; }

    .device-info {
      margin-top: 18px;
      padding-top: 12px;
      border-top: 1px solid #334155;
      font-size: 0.76rem;
      color: #94a3b8;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .device-info code {
      font-family: ui-monospace, monospace;
      color: #e2e8f0;
      background: #0f172a;
      padding: 2px 6px;
      border-radius: 6px;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Bocal Inteligente</h1>
    <p class="subtitle">Controle de Lâmpada Wi-Fi - ESP32-C3</p>

    <button id="bulbBtn" type="button" class="bulb-btn off" data-action="/toggle" aria-pressed="false" aria-label="Alternar lâmpada">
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
        <span>Timer para apagar</span>
        <span id="timerCountdown" class="timer-countdown">Desativado</span>
      </div>
      <div class="timer-chips">
        <button type="button" class="chip" data-action="/timer?sec=10">10s</button>
        <button type="button" class="chip" data-action="/timer?sec=300">5 min</button>
        <button type="button" class="chip" data-action="/timer?sec=1800">30 min</button>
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

    function formatTime(sec) {
      sec = Math.max(0, Number(sec) || 0);
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }

    function showConnectionError() {
      const badge = document.getElementById('statusBadge');
      badge.className = 'status-badge error';
      badge.textContent = 'Sem conexão com o bocal';
    }

    function updateUI(data) {
      const on = Boolean(data.on);
      const btn = document.getElementById('bulbBtn');
      const label = document.getElementById('btnLabel');
      const badge = document.getElementById('statusBadge');
      const cd = document.getElementById('timerCountdown');

      btn.className = 'bulb-btn ' + (on ? 'on' : 'off');
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      badge.className = 'status-badge ' + (on ? 'on' : 'off');
      label.textContent = on ? 'ACESA' : 'APAGADA';
      badge.textContent = 'Lâmpada: ' + (on ? 'ACESA' : 'APAGADA');

      if (data.timerActive && Number(data.remainingSec) > 0) {
        cd.textContent = 'Apaga em ' + formatTime(data.remainingSec);
      } else {
        cd.textContent = 'Desativado';
      }

      if (data.mac) document.getElementById('macValue').textContent = data.mac;
      if (data.ip) document.getElementById('ipValue').textContent = data.ip;
    }

    async function sendAction(path) {
      try {
        const res = await fetch(path);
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
        const res = await fetch('/status');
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

    fetchStatus();
    setInterval(fetchStatus, 1000);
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
  smartlabBleInit("SmartLab-Bocal");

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
  smartlabBleRestartAdvertising();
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
