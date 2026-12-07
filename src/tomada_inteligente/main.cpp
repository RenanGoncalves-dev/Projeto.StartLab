// Tomada Inteligente Wi-Fi para Impressora 3D - ESP32-C3 Super Mini
// Rele 1 canal no GPIO 0 (Active-LOW) com maquina de estados para impressao,
// pos-calibracao/finalizacao e resfriamento antes do desligamento.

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
constexpr char MDNS_HOSTNAME[] = "tomada";

WebServer server(80);
bool relayState = false;

enum PrinterState {
  STATE_OFF = 0,
  STATE_MANUAL_ON,
  STATE_PRINTING,
  STATE_POST_CALIBRATION,
  STATE_COOLDOWN,
  STATE_FINISHED
};

PrinterState currentState = STATE_OFF;

uint32_t cfgPrintSec = 60;
uint32_t cfgMarginSec = 10;
uint32_t cfgPostCalibSec = 120; // Corte/recuo de filamento, limpeza e estacionamento
uint32_t cfgCooldownSec = 15;   // Mantem a ventoinha ligada ate o hotend esfriar

uint32_t stageStartMs = 0;
uint32_t stageTotalSec = 0;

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

bool isTimedState(PrinterState st) {
  return st == STATE_PRINTING || st == STATE_POST_CALIBRATION || st == STATE_COOLDOWN;
}

void setRelay(bool on) {
  relayState = on;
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
  if (Serial) {
    Serial.printf("[RELE] Estado fisico alterado para: %s\n", relayState ? "LIGADO" : "DESLIGADO");
  }
}

void setManualState(bool on) {
  setRelay(on);
  currentState = on ? STATE_MANUAL_ON : STATE_OFF;
  stageTotalSec = 0;
}

const char* getStateCode(PrinterState st) {
  switch (st) {
    case STATE_OFF:              return "OFF";
    case STATE_MANUAL_ON:        return "MANUAL_ON";
    case STATE_PRINTING:         return "PRINTING";
    case STATE_POST_CALIBRATION: return "POST_CALIBRATION";
    case STATE_COOLDOWN:         return "COOLDOWN";
    case STATE_FINISHED:         return "FINISHED";
    default:                     return "OFF";
  }
}

const char* getStateLabel(PrinterState st) {
  switch (st) {
    case STATE_OFF:              return "Desligada";
    case STATE_MANUAL_ON:        return "Ligada (manual)";
    case STATE_PRINTING:         return "Imprimindo";
    case STATE_POST_CALIBRATION: return "Pós-calibração / finalização";
    case STATE_COOLDOWN:         return "Resfriando hotend";
    case STATE_FINISHED:         return "Ciclo concluído";
    default:                     return "Desligada";
  }
}

uint32_t getRemainingMs() {
  if (!isTimedState(currentState)) {
    return 0;
  }
  uint64_t totalMs = static_cast<uint64_t>(stageTotalSec) * 1000ULL;
  uint32_t elapsedMs = millis() - stageStartMs;
  if (static_cast<uint64_t>(elapsedMs) >= totalMs) {
    return 0;
  }
  return static_cast<uint32_t>(totalMs - static_cast<uint64_t>(elapsedMs));
}

uint32_t getRemainingSeconds() {
  uint32_t remMs = getRemainingMs();
  return (remMs / 1000UL) + ((remMs % 1000UL) ? 1UL : 0UL);
}

void finishCycle() {
  setRelay(false);
  currentState = STATE_FINISHED;
  stageTotalSec = 0;
  if (Serial) {
    Serial.println("[3D] Resfriamento concluido com seguranca! Rele DESLIGADO automaticamente.");
  }
}

void enterCooldownStage() {
  if (cfgCooldownSec > 0) {
    currentState = STATE_COOLDOWN;
    stageStartMs = millis();
    stageTotalSec = cfgCooldownSec;
    setRelay(true);
    if (Serial) {
      Serial.printf("[3D] Iniciando RESFRIAMENTO de %u segundos...\n", cfgCooldownSec);
    }
  } else {
    finishCycle();
  }
}

void enterPostCalibrationStage() {
  if (cfgPostCalibSec > 0) {
    currentState = STATE_POST_CALIBRATION;
    stageStartMs = millis();
    stageTotalSec = cfgPostCalibSec;
    setRelay(true);
    if (Serial) {
      Serial.printf("[3D] Iniciando POS-CALIBRACAO / finalizacao de %u segundos...\n", cfgPostCalibSec);
    }
  } else {
    enterCooldownStage();
  }
}

void startPrintCycle(uint32_t printSec, uint32_t marginSec, uint32_t postCalibSec, uint32_t cooldownSec) {
  cfgPrintSec = printSec;
  cfgMarginSec = marginSec;
  cfgPostCalibSec = postCalibSec;
  cfgCooldownSec = cooldownSec;

  uint32_t totalPrintPhase = cfgPrintSec + cfgMarginSec;
  setRelay(true);

  if (totalPrintPhase > 0) {
    currentState = STATE_PRINTING;
    stageStartMs = millis();
    stageTotalSec = totalPrintPhase;
    if (Serial) {
      Serial.printf("[3D] Ciclo iniciado! Impressao: %us + Margem: %us | Pos-calibracao: %us | Cooldown: %us\n",
                    cfgPrintSec, cfgMarginSec, cfgPostCalibSec, cfgCooldownSec);
    }
  } else {
    enterPostCalibrationStage();
  }
}

void updatePrinterStateMachine() {
  if (currentState == STATE_PRINTING) {
    if (getRemainingMs() == 0) {
      enterPostCalibrationStage();
    }
  } else if (currentState == STATE_POST_CALIBRATION) {
    if (getRemainingMs() == 0) {
      enterCooldownStage();
    }
  } else if (currentState == STATE_COOLDOWN) {
    if (getRemainingMs() == 0) {
      finishCycle();
    }
  }
}

uint32_t parseNonNegativeArg(const char* name, uint32_t fallback) {
  if (!server.hasArg(name)) return fallback;
  long value = server.arg(name).toInt();
  return (value > 0) ? static_cast<uint32_t>(value) : 0;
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

  uint32_t remMs = getRemainingMs();
  uint32_t remSec = (remMs / 1000UL) + ((remMs % 1000UL) ? 1UL : 0UL);

  snprintf(json, len,
           "{\"on\":%s,\"state\":\"%s\",\"stateLabel\":\"%s\","
           "\"remainingSec\":%lu,\"remainingMs\":%lu,\"stageTotalSec\":%lu,"
           "\"printSec\":%lu,\"marginSec\":%lu,\"postCalibSec\":%lu,\"cooldownSec\":%lu,"
           "\"mac\":\"%s\",\"macBytes\":\"%s\",\"ip\":\"%s\",\"hostname\":\"%s\"}",
           relayState ? "true" : "false",
           getStateCode(currentState),
           getStateLabel(currentState),
           static_cast<unsigned long>(remSec),
           static_cast<unsigned long>(remMs),
           static_cast<unsigned long>(stageTotalSec),
           static_cast<unsigned long>(cfgPrintSec),
           static_cast<unsigned long>(cfgMarginSec),
           static_cast<unsigned long>(cfgPostCalibSec),
           static_cast<unsigned long>(cfgCooldownSec),
           deviceMacStr,
           macBytesStr,
           ipStr,
           MDNS_HOSTNAME);
}

void sendStatusJson() {
  char json[512];
  formatStatusJson(json, sizeof(json));
  addCorsHeaders();
  server.send(200, "application/json", json);
}

void advanceStage() {
  if (currentState == STATE_PRINTING) {
    enterPostCalibrationStage();
  } else if (currentState == STATE_POST_CALIBRATION) {
    enterCooldownStage();
  } else if (currentState == STATE_COOLDOWN) {
    finishCycle();
  } else {
    enterPostCalibrationStage();
  }
}

void formatTomadaMeshStatus(char* out, size_t len) {
  snprintf(out, len, "%s:%lus",
           getStateCode(currentState),
           static_cast<unsigned long>(getRemainingSeconds()));
}

void executeTomadaUnifiedCommand(const char* cmd, String& replyOut) {
  if (!cmd || cmd[0] == '\0') {
    replyOut = "{\"ok\":false,\"message\":\"Comando vazio\"}";
    return;
  }
  if (strcmp(cmd, "status") == 0) {
    char json[512];
    formatStatusJson(json, sizeof(json));
    replyOut = json;
    return;
  }
  if (strcmp(cmd, "mac") == 0) {
    char ipStr[16];
    formatCurrentIp(ipStr, sizeof(ipStr));
    char json[224];
    snprintf(json, sizeof(json),
             "{\"ok\":true,\"role\":\"tomada_3d\",\"mac\":\"%s\",\"macBytes\":\"%s\",\"ip\":\"%s\"}",
             slSelfMac.str, slSelfMac.cArray, ipStr);
    replyOut = json;
    return;
  }
  char st[96];
  formatTomadaMeshStatus(st, sizeof(st));
  if (smartlabHandleMeshCommand(cmd, st, replyOut)) {
    return;
  }
  if (strcmp(cmd, "on") == 0) {
    setManualState(true);
    char json[512];
    formatStatusJson(json, sizeof(json));
    replyOut = json;
    return;
  }
  if (strcmp(cmd, "off") == 0) {
    setManualState(false);
    char json[512];
    formatStatusJson(json, sizeof(json));
    replyOut = json;
    return;
  }
  if (strcmp(cmd, "toggle") == 0) {
    setManualState(!relayState);
    char json[512];
    formatStatusJson(json, sizeof(json));
    replyOut = json;
    return;
  }
  if (strncmp(cmd, "start:", 6) == 0) {
    unsigned long p = cfgPrintSec;
    unsigned long m = cfgMarginSec;
    unsigned long pc = cfgPostCalibSec;
    unsigned long c = cfgCooldownSec;
    int count = sscanf(cmd + 6, "%lu,%lu,%lu,%lu", &p, &m, &pc, &c);
    if (count < 1) {
      replyOut = "{\"ok\":false,\"message\":\"Parametros start invalidos\"}";
      return;
    }
    startPrintCycle(static_cast<uint32_t>(p), static_cast<uint32_t>(m),
                    static_cast<uint32_t>(pc), static_cast<uint32_t>(c));
    char json[512];
    formatStatusJson(json, sizeof(json));
    replyOut = json;
    return;
  }
  if (strcmp(cmd, "next") == 0) {
    advanceStage();
    char json[512];
    formatStatusJson(json, sizeof(json));
    replyOut = json;
    return;
  }
  if (strncmp(cmd, "add:", 4) == 0) {
    long rawExtra = atol(cmd + 4);
    uint32_t extraSec = (rawExtra > 0) ? static_cast<uint32_t>(rawExtra) : 0;
    if (isTimedState(currentState)) {
      stageTotalSec += extraSec;
    }
    char json[512];
    formatStatusJson(json, sizeof(json));
    replyOut = json;
    return;
  }
  replyOut = "{\"ok\":false,\"message\":\"Comando desconhecido na tomada\"}";
}

void onTomadaEspNowCmd(const char* cmd, char* replyOut, size_t replySize) {
  String reply;
  executeTomadaUnifiedCommand(cmd, reply);
  if (cmd && (strcmp(cmd, "status") == 0 || strcmp(cmd, "on") == 0 || strcmp(cmd, "off") == 0 ||
              strcmp(cmd, "toggle") == 0 || strncmp(cmd, "start:", 6) == 0 ||
              strcmp(cmd, "next") == 0 || strncmp(cmd, "add:", 4) == 0)) {
    uint32_t remMs = getRemainingMs();
    uint32_t remSec = (remMs / 1000UL) + ((remMs % 1000UL) ? 1UL : 0UL);
    snprintf(replyOut, replySize,
             "{\"ok\":true,\"on\":%s,\"state\":\"%s\",\"stateLabel\":\"%s\","
             "\"remainingSec\":%lu,\"remainingMs\":%lu,\"stageTotalSec\":%lu}",
             relayState ? "true" : "false",
             getStateCode(currentState),
             getStateLabel(currentState),
             static_cast<unsigned long>(remSec),
             static_cast<unsigned long>(remMs),
             static_cast<unsigned long>(stageTotalSec));
    return;
  }
  snprintf(replyOut, replySize, "%s", reply.c_str());
}

void onTomadaBleCmd(const char* cmd, String& replyOut) {
  executeTomadaUnifiedCommand(cmd, replyOut);
}

const char HTML_PAGE[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Controle Impressora 3D - Tomada Inteligente</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      background: #0f1115;
      color: #edf0f4;
    }
    .card {
      width: 100%;
      max-width: 470px;
      background: #171a21;
      border: 1px solid #2b313d;
      border-radius: 18px;
      padding: 22px 18px;
      text-align: center;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.35);
    }
    h1 { margin: 0 0 4px; font-size: 1.32rem; }
    .subtitle { margin: 0 0 18px; font-size: 0.83rem; color: #94a0b2; }

    button:focus-visible,
    input:focus-visible {
      outline: 2px solid #5b84b1;
      outline-offset: 2px;
    }

    .top-status {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 16px;
      margin-bottom: 12px;
    }
    .power-btn {
      width: 108px;
      height: 108px;
      border-radius: 50%;
      border: 4px solid #475569;
      background: #0f172a;
      color: #cbd5e1;
      font-size: 0.92rem;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.1s ease;
      box-shadow: inset 0 0 20px rgba(0, 0, 0, 0.5);
      flex-shrink: 0;
    }
    .power-btn svg { width: 32px; height: 32px; stroke: currentColor; fill: none; stroke-width: 2.2; stroke-linecap: round; }
    .power-btn.on {
      border-color: #22c55e;
      color: #4ade80;
      box-shadow: 0 0 25px rgba(34, 197, 94, 0.35), inset 0 0 12px rgba(34, 197, 94, 0.15);
    }
    .power-btn.postcalib {
      border-color: #6366f1;
      color: #a5b4fc;
      box-shadow: 0 0 25px rgba(99, 102, 241, 0.38), inset 0 0 12px rgba(99, 102, 241, 0.18);
    }
    .power-btn.cooldown {
      border-color: #f59e0b;
      color: #fbbf24;
      box-shadow: 0 0 25px rgba(245, 158, 11, 0.4), inset 0 0 12px rgba(245, 158, 11, 0.2);
    }
    .power-btn.off {
      border-color: #ef4444;
      color: #fca5a5;
      box-shadow: 0 0 18px rgba(239, 68, 68, 0.2);
    }
    .power-btn:active { transform: scale(0.95); }

    .state-panel {
      text-align: left;
      flex: 1;
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 14px;
      padding: 12px 14px;
    }
    .state-title { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; }
    .state-badge {
      margin-top: 4px;
      font-size: 0.92rem;
      font-weight: 700;
      color: #f8fafc;
    }
    .state-badge.PRINTING { color: #38bdf8; }
    .state-badge.POST_CALIBRATION { color: #a5b4fc; }
    .state-badge.COOLDOWN { color: #fbbf24; }
    .state-badge.MANUAL_ON { color: #4ade80; }
    .state-badge.FINISHED { color: #c4b5fd; }
    .state-badge.OFF,
    .state-badge.ERROR { color: #fca5a5; }

    .timer-display {
      margin-top: 6px;
      font-family: ui-monospace, monospace;
      font-size: 1.45rem;
      font-weight: 800;
      color: #e2e8f0;
    }
    .progress-bar {
      width: 100%;
      height: 7px;
      background: #334155;
      border-radius: 999px;
      overflow: hidden;
      margin-top: 8px;
    }
    .progress-fill {
      height: 100%;
      width: 0%;
      background: #38bdf8;
      transition: width 0.25s linear;
    }
    .progress-fill.POST_CALIBRATION { background: #818cf8; }
    .progress-fill.COOLDOWN { background: #f59e0b; }

    .stage-steps {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 14px;
    }
    .stage-pill {
      padding: 6px 4px;
      border-radius: 8px;
      border: 1px solid #334155;
      background: #0f172a;
      color: #94a3b8;
      font-size: 0.7rem;
      font-weight: 600;
      text-align: center;
    }
    .stage-pill.active-PRINTING { border-color: #38bdf8; color: #38bdf8; background: rgba(56, 189, 248, 0.12); }
    .stage-pill.active-POST_CALIBRATION { border-color: #818cf8; color: #c7d2fe; background: rgba(99, 102, 241, 0.16); }
    .stage-pill.active-COOLDOWN { border-color: #f59e0b; color: #fcd34d; background: rgba(245, 158, 11, 0.14); }
    .stage-pill.active-OFF,
    .stage-pill.active-FINISHED { border-color: #64748b; color: #f8fafc; background: rgba(148, 163, 184, 0.14); }

    .section-box {
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 14px;
      padding: 14px;
      margin-bottom: 14px;
      text-align: left;
    }
    .section-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
    }
    .section-title {
      font-size: 0.85rem;
      font-weight: 700;
      color: #e2e8f0;
    }
    .presets {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      margin-bottom: 10px;
    }
    .chip {
      background: #1e293b;
      border: 1px solid #475569;
      color: #e2e8f0;
      border-radius: 8px;
      padding: 7px 8px;
      font-size: 0.73rem;
      font-weight: 600;
      cursor: pointer;
      text-align: left;
    }
    .chip:hover { border-color: #38bdf8; color: #38bdf8; }
    .chip.active {
      border-color: #38bdf8;
      background: rgba(56, 189, 248, 0.14);
      color: #e0f2fe;
    }

    .hint-box {
      background: #1e293b;
      border-left: 3px solid #38bdf8;
      border-radius: 8px;
      padding: 9px 10px;
      margin-bottom: 12px;
    }
    .hint-title {
      font-size: 0.74rem;
      font-weight: 700;
      color: #7dd3fc;
      margin-bottom: 3px;
    }
    .hint-box p {
      margin: 0;
      font-size: 0.74rem;
      line-height: 1.38;
      color: #cbd5e1;
    }
    .hint-box small {
      display: block;
      margin-top: 4px;
      font-size: 0.69rem;
      color: #94a3b8;
    }

    .var-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .var-row:last-child { margin-bottom: 0; }
    .var-label {
      font-size: 0.8rem;
      color: #cbd5e1;
      flex: 1;
    }
    .var-label small {
      display: block;
      font-size: 0.7rem;
      color: #94a3b8;
    }
    .time-inputs {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .time-inputs input {
      width: 54px;
      padding: 6px;
      border-radius: 8px;
      border: 1px solid #334155;
      background: #1e293b;
      color: #f8fafc;
      font-size: 0.85rem;
      text-align: center;
      font-weight: 600;
    }
    .time-inputs span {
      font-size: 0.72rem;
      color: #94a3b8;
    }

    .btn-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 10px;
    }
    .btn {
      border: none;
      border-radius: 11px;
      padding: 12px 10px;
      font-size: 0.88rem;
      font-weight: 600;
      cursor: pointer;
      color: #fff;
      transition: background 0.15s, transform 0.1s;
    }
    .btn:active { transform: scale(0.97); }
    .btn-full { grid-column: span 2; }
    .btn-start { background: #0284c7; }
    .btn-start:hover { background: #0369a1; }
    .btn-sim { background: #b45309; }
    .btn-sim:hover { background: #92400e; }
    .btn-add { background: #475569; }
    .btn-add:hover { background: #64748b; }
    .btn-on { background: #15803d; }
    .btn-on:hover { background: #16a34a; }
    .btn-off { background: #dc2626; }
    .btn-off:hover { background: #ef4444; }

    .device-info {
      margin-top: 14px;
      padding-top: 12px;
      border-top: 1px solid #334155;
      font-size: 0.75rem;
      color: #94a3b8;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px;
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
    <h1>Automação Impressora 3D</h1>
    <p class="subtitle">Desligamento automático com pós-calibração e resfriamento</p>

    <div class="top-status">
      <button id="powerBtn" type="button" class="power-btn off" data-action="/toggle" aria-pressed="false" aria-label="Alternar alimentação da tomada">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2v10"/>
          <path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>
        </svg>
        <span id="btnLabel">OFF</span>
      </button>

      <div class="state-panel">
        <div class="state-title">Etapa Atual</div>
        <div id="stateBadge" class="state-badge" role="status" aria-live="polite">Conectando...</div>
        <div id="timerDisplay" class="timer-display">00:00:00</div>
        <div id="progressBar" class="progress-bar" role="progressbar" aria-label="Progresso da etapa atual" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <div id="progressFill" class="progress-fill"></div>
        </div>
      </div>
    </div>

    <div class="stage-steps" aria-label="Sequência de etapas do ciclo">
      <div class="stage-pill" data-stage="PRINTING">1. Impressão</div>
      <div class="stage-pill" data-stage="POST_CALIBRATION">2. Pós-calibração</div>
      <div class="stage-pill" data-stage="COOLDOWN">3. Resfriamento</div>
      <div class="stage-pill" data-stage="OFF">4. Desligada</div>
    </div>

    <section class="section-box" aria-label="Tempos do ciclo de impressão">
      <div class="section-header">
        <span class="section-title">Tempo da impressão e margem segura</span>
      </div>

      <div class="presets">
        <button type="button" class="chip active" aria-pressed="true" data-duration="10">Teste bancada (10s)</button>
        <button type="button" class="chip" aria-pressed="false" data-duration="1800">30 minutos</button>
        <button type="button" class="chip" aria-pressed="false" data-duration="3600">1 hora</button>
        <button type="button" class="chip" aria-pressed="false" data-duration="7200">2 horas</button>
        <button type="button" class="chip" aria-pressed="false" data-duration="14400">4 horas</button>
      </div>

      <div class="hint-box">
        <div class="hint-title">Cálculo automático de segurança</div>
        <p id="coolingHintText">Margem de 10% + finalização + resfriamento calculados automaticamente para desligamento seguro.</p>
        <small>A tomada atua por tempo, mantendo a ventoinha alimentada após o fim da impressão para evitar desligamento com o bico quente.</small>
      </div>

      <div class="var-row">
        <div class="var-label">
          Tempo de impressão
          <small>Duração estimada pelo fatiador</small>
        </div>
        <div class="time-inputs">
          <input id="pMin" type="number" min="0" value="0" aria-label="Minutos de impressão"><span>min</span>
          <input id="pSec" type="number" min="0" value="10" aria-label="Segundos de impressão"><span>seg</span>
        </div>
      </div>

      <div class="var-row">
        <div class="var-label">
          Margem de segurança (auto)
          <small>Tolerância extra antes do fim</small>
        </div>
        <div class="time-inputs">
          <input id="mMin" type="number" min="0" value="0" aria-label="Minutos da margem de segurança"><span>min</span>
          <input id="mSec" type="number" min="0" value="5" aria-label="Segundos da margem de segurança"><span>seg</span>
        </div>
      </div>

      <div class="var-row">
        <div class="var-label">
          Pós-calibração / finalização (auto)
          <small>Recuo de filamento e estacionamento</small>
        </div>
        <div class="time-inputs">
          <input id="pcMin" type="number" min="0" value="0" aria-label="Minutos de pós-calibração"><span>min</span>
          <input id="pcSec" type="number" min="0" value="5" aria-label="Segundos de pós-calibração"><span>seg</span>
        </div>
      </div>

      <div class="var-row">
        <div class="var-label">
          Resfriamento (Cooldown auto)
          <small>Tempo para esfriar o bico após concluir</small>
        </div>
        <div class="time-inputs">
          <input id="cMin" type="number" min="0" value="0" aria-label="Minutos de resfriamento"><span>min</span>
          <input id="cSec" type="number" min="0" value="10" aria-label="Segundos de resfriamento"><span>seg</span>
        </div>
      </div>
    </section>

    <div class="btn-grid">
      <button id="startCycleBtn" type="button" class="btn btn-start btn-full">Iniciar ciclo</button>
      <button type="button" class="btn btn-sim" data-action="/simulate_finish">Avançar etapa</button>
      <button type="button" class="btn btn-add" data-action="/add_time?sec=15">+15s na etapa</button>
      <button type="button" class="btn btn-on" data-action="/on">Ligar manual</button>
      <button type="button" class="btn btn-off" data-action="/off">Desligar agora</button>
    </div>

    <div class="device-info">
      <div>MAC: <code id="macValue">--:--:--:--:--:--</code></div>
      <div>IP: <code id="ipValue">---</code></div>
    </div>
  </main>

  <script>
    let inFlight = false;
    const syncState = {
      state: 'OFF',
      stageTotalSec: 0,
      remainingMs: 0,
      syncedAtMs: 0,
      pendingZeroSync: false
    };

    function isTimedState(state) {
      return state === 'PRINTING' || state === 'POST_CALIBRATION' || state === 'COOLDOWN';
    }

    function formatHMS(totalSec) {
      totalSec = Math.max(0, Number(totalSec) || 0);
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
    }

    function setInputs(minId, secId, totalSec) {
      document.getElementById(minId).value = Math.floor(totalSec / 60);
      document.getElementById(secId).value = totalSec % 60;
    }

    function computeSafeMargin(printSec) {
      const safe = Math.max(10, Math.round(Number(printSec) || 10));
      if (safe <= 60) {
        return { printSec: safe, marginSec: 5, postCalibSec: 5, cooldownSec: 10 };
      }
      const marginSec = Math.min(900, Math.max(180, Math.round(safe * 0.1)));
      const postCalibSec = 120;
      const cooldownSec = safe <= 3600 ? 300 : safe <= 10800 ? 480 : 720;
      return { printSec: safe, marginSec, postCalibSec, cooldownSec };
    }

    function applyDuration(printSec, chipEl) {
      const cycle = computeSafeMargin(printSec);
      setInputs('pMin', 'pSec', cycle.printSec);
      setInputs('mMin', 'mSec', cycle.marginSec);
      setInputs('pcMin', 'pcSec', cycle.postCalibSec);
      setInputs('cMin', 'cSec', cycle.cooldownSec);

      document.querySelectorAll('.chip').forEach(c => {
        const active = c === chipEl;
        c.classList.toggle('active', active);
        c.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      const total = cycle.printSec + cycle.marginSec + cycle.postCalibSec + cycle.cooldownSec;
      document.getElementById('coolingHintText').textContent =
        'Margem: ' + formatHMS(cycle.marginSec) +
        ' | Finalização: ' + formatHMS(cycle.postCalibSec) +
        ' | Resfriamento: ' + formatHMS(cycle.cooldownSec) +
        ' | Total até desligar: ' + formatHMS(total);
    }

    function showConnectionError() {
      const badge = document.getElementById('stateBadge');
      badge.className = 'state-badge ERROR';
      badge.textContent = 'Sem conexão com a tomada';
    }

    function updateStagePills(state) {
      const normalized = (state === 'FINISHED') ? 'OFF' : state;
      document.querySelectorAll('.stage-pill').forEach(pill => {
        const match = pill.dataset.stage === normalized;
        pill.className = 'stage-pill' + (match ? (' active-' + state) : '');
      });
    }

    function renderLocalTick() {
      const timerDisp = document.getElementById('timerDisplay');
      const progBar = document.getElementById('progressBar');
      const progFill = document.getElementById('progressFill');

      if (!isTimedState(syncState.state)) {
        timerDisp.textContent = '00:00:00';
        progFill.style.width = '0%';
        progBar.setAttribute('aria-valuenow', '0');
        return;
      }

      const elapsedMs = Math.max(0, Date.now() - syncState.syncedAtMs);
      const remMs = Math.max(0, syncState.remainingMs - elapsedMs);
      const remSec = Math.ceil(remMs / 1000);
      timerDisp.textContent = formatHMS(remSec);

      const totMs = syncState.stageTotalSec * 1000;
      let pct = 0;
      if (totMs > 0) {
        pct = Math.min(100, Math.max(0, ((totMs - remMs) / totMs) * 100));
      }
      progFill.style.width = pct.toFixed(1) + '%';
      progBar.setAttribute('aria-valuenow', String(Math.round(pct)));

      if (remMs === 0 && !syncState.pendingZeroSync) {
        syncState.pendingZeroSync = true;
        fetchStatus();
      }
    }

    function updateUI(data) {
      const on = Boolean(data.on);
      const state = data.state || (on ? 'MANUAL_ON' : 'OFF');
      const btn = document.getElementById('powerBtn');
      const label = document.getElementById('btnLabel');
      const badge = document.getElementById('stateBadge');
      const progFill = document.getElementById('progressFill');

      if (state === 'POST_CALIBRATION') {
        btn.className = 'power-btn postcalib';
      } else if (state === 'COOLDOWN') {
        btn.className = 'power-btn cooldown';
      } else {
        btn.className = 'power-btn ' + (on ? 'on' : 'off');
      }
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      label.textContent = on ? 'LIGADA' : 'OFF';

      badge.className = 'state-badge ' + state;
      badge.textContent = data.stateLabel || state;
      progFill.className = 'progress-fill ' + state;
      updateStagePills(state);

      syncState.state = state;
      syncState.stageTotalSec = Number(data.stageTotalSec) || 0;
      syncState.remainingMs = (typeof data.remainingMs === 'number')
        ? Math.max(0, data.remainingMs)
        : (Math.max(0, Number(data.remainingSec) || 0) * 1000);
      syncState.syncedAtMs = Date.now();
      syncState.pendingZeroSync = false;

      renderLocalTick();

      if (data.mac) document.getElementById('macValue').textContent = data.mac;
      if (data.ip) document.getElementById('ipValue').textContent = data.ip;
    }

    async function fetchWithTimeout(path, timeoutMs = 2500) {
      const controller = new AbortController();
      const timerId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(path, { cache: 'no-store', signal: controller.signal });
        if (!res.ok) throw new Error();
        return await res.json();
      } finally {
        clearTimeout(timerId);
      }
    }

    async function sendAction(path) {
      try {
        updateUI(await fetchWithTimeout(path, 3000));
      } catch (e) {
        showConnectionError();
      }
    }

    function readSeconds(minId, secId) {
      const m = Math.max(0, Number(document.getElementById(minId).value) || 0);
      const s = Math.max(0, Number(document.getElementById(secId).value) || 0);
      return Math.round(m * 60 + s);
    }

    function startPrintCycle() {
      const pSec = readSeconds('pMin', 'pSec');
      const mSec = readSeconds('mMin', 'mSec');
      const pcSec = readSeconds('pcMin', 'pcSec');
      const cSec = readSeconds('cMin', 'cSec');
      sendAction(`/start?printSec=${pSec}&marginSec=${mSec}&postCalibSec=${pcSec}&cooldownSec=${cSec}`);
    }

    async function fetchStatus() {
      if (inFlight) return;
      inFlight = true;
      try {
        updateUI(await fetchWithTimeout('/status', 2500));
      } catch (e) {
        showConnectionError();
      } finally {
        inFlight = false;
      }
    }

    document.addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        sendAction(actionEl.dataset.action);
        return;
      }
      const durEl = e.target.closest('[data-duration]');
      if (durEl) {
        applyDuration(Number(durEl.dataset.duration), durEl);
      }
    });

    ['pMin', 'pSec'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => {
        applyDuration(readSeconds('pMin', 'pSec'), null);
      });
    });

    document.getElementById('startCycleBtn').addEventListener('click', startPrintCycle);
    applyDuration(10, document.querySelector('[data-duration="10"]'));

    fetchStatus();
    setInterval(fetchStatus, 2000);
    setInterval(renderLocalTick, 500);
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
    setManualState(true);
    sendStatusJson();
  });

  server.on("/off", HTTP_ANY, []() {
    if (handlePreflight()) return;
    setManualState(false);
    sendStatusJson();
  });

  server.on("/toggle", HTTP_ANY, []() {
    if (handlePreflight()) return;
    setManualState(!relayState);
    sendStatusJson();
  });

  server.on("/start", HTTP_ANY, []() {
    if (handlePreflight()) return;
    uint32_t pSec = parseNonNegativeArg("printSec", cfgPrintSec);
    uint32_t mSec = parseNonNegativeArg("marginSec", cfgMarginSec);
    uint32_t pcSec = parseNonNegativeArg("postCalibSec", cfgPostCalibSec);
    uint32_t cSec = parseNonNegativeArg("cooldownSec", cfgCooldownSec);
    startPrintCycle(pSec, mSec, pcSec, cSec);
    sendStatusJson();
  });

  server.on("/simulate_finish", HTTP_ANY, []() {
    if (handlePreflight()) return;
    advanceStage();
    sendStatusJson();
  });

  server.on("/add_time", HTTP_ANY, []() {
    if (handlePreflight()) return;
    uint32_t extraSec = parseNonNegativeArg("sec", 15);
    if (isTimedState(currentState)) {
      stageTotalSec += extraSec;
      if (Serial) {
        Serial.printf("[3D] Adicionados +%us na etapa atual.\n", extraSec);
      }
    }
    sendStatusJson();
  });

  server.on("/api/mesh/peers", HTTP_GET, []() {
    String json;
    char st[96];
    formatTomadaMeshStatus(st, sizeof(st));
    smartlabEspNowPeersToJson(json, st);
    addCorsHeaders();
    server.send(200, "application/json", json);
  });

  server.on("/api/mesh/discover", HTTP_ANY, []() {
    if (handlePreflight()) return;
    smartlabEspNowBroadcastDiscover();
    String json;
    char st[96];
    formatTomadaMeshStatus(st, sizeof(st));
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

  setRelay(false);
  currentState = STATE_OFF;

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
  Serial.println("=== Automacao Impressora 3D (Tomada Inteligente) - ESP32-C3 ===");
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
    Serial.println("Nao conectou em 8s. Subindo AP offline 'Tomada-Inteligente' (canal 1)...");
    WiFi.setAutoReconnect(false);
    WiFi.disconnect(false);
    delay(100);
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP("Tomada-Inteligente", nullptr, 1);
    Serial.print("AP ativo! Acesse: http://");
    Serial.println(WiFi.softAPIP());
  }

  smartlabEspNowInit(SL_ROLE_TOMADA_3D, "SmartLab-Tomada");
  smartlabBleInit("SmartLab-Tomada");
  setupWebServer();
  Serial.println("Servidor web e BLE iniciados!");
}

void loop() {
  server.handleClient();
  updatePrinterStateMachine();
  smartlabEspNowPoll(onTomadaEspNowCmd, formatTomadaMeshStatus);
  smartlabBlePoll(onTomadaBleCmd);

  static uint32_t lastHeartbeatMs = 0;
  uint32_t logIntervalMs = isTimedState(currentState) ? 1000UL : 5000UL;
  if (millis() - lastHeartbeatMs >= logIntervalMs) {
    lastHeartbeatMs = millis();
    if (Serial) {
      char ipStr[16];
      formatCurrentIp(ipStr, sizeof(ipStr));
      Serial.printf("[STATUS] IP: http://%s | Rele: %s | Etapa: %s | Restante: %us\n",
                    ipStr,
                    relayState ? "LIGADO" : "DESLIGADO",
                    getStateCode(currentState),
                    getRemainingSeconds());
    }
  }
}
