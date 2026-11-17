/*
 * ======================================================================================
 *  PROJETO: Controle Remoto Inteligente Wi-Fi/IR para TV Philips 58PUG6654/78 (ESP32)
 *  HARDWARE: ESP32 (esp32dev) + LED IR 940nm (GPIO 4) + BC547 (1kΩ Base, 100Ω VIN->LED)
 *  MÓDULOS: include/ir_codes.h | include/ir_engine.h | include/web_ui.h
 * ======================================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <WiFiManager.h>

#include "ir_codes.h"
#include "ir_engine.h"
#include "web_ui.h"

constexpr char WIFI_SSID[] = "GREENLANTERN 2532";
constexpr char WIFI_PASS[] = "verde123";
constexpr char MDNS_HOSTNAME[] = "philips-tv";
constexpr char AP_SETUP_SSID[] = "Philips-TV-Setup";
constexpr char AP_FALLBACK_SSID[] = "Philips-TV-Remote";

WebServer server(80);
bool apFallbackActive = false;

// ======================================================================================
// HANDLERS DA API HTTP
// ======================================================================================
void sendReportJson(const IrSendReport& rep, int httpCode = 200) {
  char json[384];
  snprintf(
      json, sizeof(json),
      "{\"ok\":%s,\"protocol\":\"%s\",\"hexCode\":\"%s\",\"bits\":%u,\"button\":\"%s\",\"message\":\"%s\"}",
      rep.ok ? "true" : "false",
      jsonEscape(rep.protocol).c_str(),
      jsonEscape(rep.hexCode).c_str(),
      rep.bits,
      jsonEscape(rep.button).c_str(),
      jsonEscape(rep.message).c_str());
  server.send(httpCode, "application/json", json);
}

void handleRoot() {
  server.send_P(200, "text/html", INDEX_HTML);
}

void handleStatus() {
  String ip = apFallbackActive ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  char json[420];
  snprintf(
      json, sizeof(json),
      "{\"ok\":true,\"profile\":%u,\"necSub\":%u,\"profileName\":\"%s\",\"lastSignal\":\"%s\",\"ip\":\"%s\",\"rc5Toggle\":%s,\"rc6Toggle\":%s}",
      activeProfile, activeNecSub,
      jsonEscape(getProfileLabel(activeProfile, activeNecSub)).c_str(),
      jsonEscape(lastSignalSummary).c_str(),
      jsonEscape(ip).c_str(),
      rc5Toggle ? "true" : "false",
      rc6Toggle ? "true" : "false");
  server.send(200, "application/json", json);
}

void handleCommand() {
  if (!server.hasArg("btn")) {
    sendReportJson({false, "", "", 0, "", "Parâmetro 'btn' ausente."}, 400);
    return;
  }
  String btn = server.arg("btn");
  btn.toLowerCase();
  IrSendReport rep = dispatchProfileCommand(activeProfile, activeNecSub, btn);
  sendReportJson(rep, rep.ok ? 200 : 400);
}

void handleTest() {
  if (!server.hasArg("profile") || !server.hasArg("cmd")) {
    sendReportJson({false, "", "", 0, "", "Parâmetros 'profile' e 'cmd' obrigatórios."}, 400);
    return;
  }
  int profile = server.arg("profile").toInt();
  int necSub = server.hasArg("nec_sub") ? server.arg("nec_sub").toInt() : NEC_SUB_02FD;
  String cmd = server.arg("cmd");
  cmd.toLowerCase();

  if (!isValidProfileArgs(profile, necSub)) {
    sendReportJson({false, "", "", 0, cmd, "Perfil ou sub-tabela inválida."}, 400);
    return;
  }
  IrSendReport rep = dispatchProfileCommand(static_cast<uint8_t>(profile), static_cast<uint8_t>(necSub), cmd);
  sendReportJson(rep, rep.ok ? 200 : 400);
}

void handleSaveProfile() {
  if (!server.hasArg("profile")) {
    server.send(400, "application/json", "{\"ok\":false,\"message\":\"Parâmetro 'profile' ausente.\"}");
    return;
  }
  int profile = server.arg("profile").toInt();
  int necSub = server.hasArg("nec_sub") ? server.arg("nec_sub").toInt() : NEC_SUB_02FD;

  if (!isValidProfileArgs(profile, necSub)) {
    server.send(400, "application/json", "{\"ok\":false,\"message\":\"Valores inválidos.\"}");
    return;
  }
  saveSettingsToNVS(static_cast<uint8_t>(profile), static_cast<uint8_t>(necSub));

  char json[256];
  snprintf(json, sizeof(json),
           "{\"ok\":true,\"profile\":%u,\"necSub\":%u,\"profileName\":\"%s\"}",
           activeProfile, activeNecSub,
           jsonEscape(getProfileLabel(activeProfile, activeNecSub)).c_str());
  server.send(200, "application/json", json);
}

void handleCustom() {
  if (!server.hasArg("proto") || !server.hasArg("hex")) {
    sendReportJson({false, "", "", 0, "manual", "Parâmetros 'proto' e 'hex' obrigatórios."}, 400);
    return;
  }

  String proto = server.arg("proto");
  proto.toUpperCase();
  String hexStr = server.arg("hex");
  hexStr.trim();

  char* endPtr = nullptr;
  uint64_t value = hexStr.length() ? strtoull(hexStr.c_str(), &endPtr, 16) : 0;
  if (hexStr.length() == 0 || endPtr == hexStr.c_str() || *endPtr != '\0') {
    sendReportJson({false, proto, hexStr, 0, "manual", "Código hexadecimal inválido."}, 400);
    return;
  }

  IrSendReport rep;
  if (proto == "NEC") {
    rep = sendNECCode(static_cast<uint32_t>(value & 0xFFFFFFFFULL), "manual");
  } else if (proto == "RC5") {
    if (value <= 0x7FULL) {
      rep = sendRC5Code(static_cast<uint8_t>(value), "manual");
    } else {
      uint16_t bits = server.hasArg("bits") ? server.arg("bits").toInt() : kRC5Bits;
      if (rc5Toggle) value = irsend.toggleRC5(value);
      irsend.sendRC5(value, bits);
      rc5Toggle = !rc5Toggle;
      rep = {true, "RC5", formatHex(value, 3), bits, "manual", "RC5 manual enviado"};
    }
  } else if (proto == "RC6") {
    if (value <= 0xFFULL) {
      rep = sendRC6Code(static_cast<uint8_t>(value), "manual");
    } else {
      uint16_t bits = server.hasArg("bits") ? server.arg("bits").toInt() : kRC6Mode0Bits;
      if (rc6Toggle) value = irsend.toggleRC6(value, bits);
      irsend.sendRC6(value, bits);
      rc6Toggle = !rc6Toggle;
      rep = {true, "RC6", formatHex(value, 5), bits, "manual", "RC6 manual enviado"};
    }
  } else {
    sendReportJson({false, proto, hexStr, 0, "manual", "Protocolo inválido (use NEC, RC5 ou RC6)."}, 400);
    return;
  }

  lastSignalSummary = rep.protocol + " " + rep.hexCode + " (" + String(rep.bits) + " bits) [MANUAL]";
  Serial.printf("[IR] %s\n", lastSignalSummary.c_str());
  sendReportJson(rep, 200);
}

void handleType() {
  if (!server.hasArg("text")) {
    server.send(400, "application/json", "{\"ok\":false,\"message\":\"Parâmetro 'text' obrigatório.\"}");
    return;
  }
  String clean = normalizeAsciiForYouTube(server.arg("text"));
  clean.trim();
  if (clean.length() == 0) {
    server.send(400, "application/json", "{\"ok\":false,\"message\":\"Use letras A-Z ou espaços.\"}");
    return;
  }
  if (clean.length() > 40) clean = clean.substring(0, 40);

  int delayArg = server.hasArg("delay") ? server.arg("delay").toInt() : 180;
  uint16_t stepDelayMs = static_cast<uint16_t>(constrain(delayArg, 80, 600));
  startYouTubeTyping(clean, stepDelayMs);

  char json[256];
  snprintf(json, sizeof(json),
           "{\"ok\":true,\"started\":true,\"typed\":\"%s\",\"message\":\"Digitando '%s'... (clique em Parar para cancelar)\"}",
           clean.c_str(), clean.c_str());
  server.send(200, "application/json", json);
}

void handleTypeStop() {
  stopYouTubeTyping();
  server.send(200, "application/json", "{\"ok\":true,\"stopped\":true,\"message\":\"Digitação interrompida!\"}");
}

// ======================================================================================
// WI-FI, SERVIDOR WEB, SETUP E LOOP
// ======================================================================================
void setupConnectivity() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);

  Serial.printf("[WiFi] Conectando em \"%s\"...\n", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }
  Serial.println();

  bool connected = (WiFi.status() == WL_CONNECTED);
  if (!connected) {
    Serial.println("[WiFi] Não conectou em 15s. Abrindo portal WiFiManager...");
    WiFiManager wm;
    wm.setConfigPortalTimeout(180);
    connected = wm.autoConnect(AP_SETUP_SSID);
  }

  if (!connected) {
    WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_FALLBACK_SSID);
    apFallbackActive = true;
    Serial.printf("[WiFi] Modo AP ativo! Rede: %s | IP: %s\n",
                  AP_FALLBACK_SSID, WiFi.softAPIP().toString().c_str());
  } else {
    apFallbackActive = false;
    Serial.printf("[WiFi] Conectado! IP do ESP32: %s\n", WiFi.localIP().toString().c_str());
  }

  if (MDNS.begin(MDNS_HOSTNAME)) {
    MDNS.addService("http", "tcp", 80);
    Serial.printf("[mDNS] Disponível em: http://%s.local\n", MDNS_HOSTNAME);
  }
}

void setupWebServer() {
  server.enableCORS(true);
  server.on("/", HTTP_GET, handleRoot);
  server.on("/api/status", HTTP_GET, handleStatus);
  server.on("/api/command", HTTP_ANY, handleCommand);
  server.on("/api/test", HTTP_ANY, handleTest);
  server.on("/api/save-profile", HTTP_ANY, handleSaveProfile);
  server.on("/api/custom", HTTP_ANY, handleCustom);
  server.on("/api/type", HTTP_ANY, handleType);
  server.on("/api/type-stop", HTTP_ANY, handleTypeStop);
  server.onNotFound([]() {
    server.send(404, "application/json", "{\"ok\":false,\"message\":\"Endpoint não encontrado.\"}");
  });
  server.begin();
  Serial.println("[HTTP] Servidor Web iniciado na porta 80.");
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== Philips Smart IR Remote (ESP32) ===");
  irsend.begin();
  loadSettingsFromNVS();
  setupConnectivity();
  setupWebServer();
}

void loop() {
  server.handleClient();
  processYouTubeTypingStep();
}
