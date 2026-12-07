// Controle Remoto Inteligente Wi-Fi/IR/BLE/ESP-NOW para TV Philips 58PUG6654/78 + Buzzer (ESP32)
// LED IR 940nm no GPIO 4 (via BC547) e Buzzer no GPIO 23 (canal LEDC 0 em hardware).

#include <Arduino.h>
#include <ESPmDNS.h>
#include <WebServer.h>
#include <WiFi.h>

#include "buzzer_engine.h"
#include "ir_codes.h"
#include "ir_engine.h"
#include "smartlab_ble.h"
#include "smartlab_espnow.h"
#include "web_ui.h"

constexpr char WIFI_SSID[] = "GREENLANTERN 2532";
constexpr char WIFI_PASS[] = "verde123";
constexpr char MDNS_HOSTNAME[] = "philips-tv";
constexpr char AP_FALLBACK_SSID[] = "Philips-TV-Remote";

WebServer server(80);
bool apFallbackActive = false;

static void formatCurrentIp(char* out, size_t len) {
  IPAddress ip = (!apFallbackActive && WiFi.status() == WL_CONNECTED) ? WiFi.localIP() : WiFi.softAPIP();
  snprintf(out, len, "%u.%u.%u.%u", ip[0], ip[1], ip[2], ip[3]);
}

static void sendJsonNoStore(int httpCode, const char* body) {
  server.sendHeader("Cache-Control", "no-store");
  server.send(httpCode, "application/json", body);
}

static void sendJsonNoStore(int httpCode, const String& body) {
  server.sendHeader("Cache-Control", "no-store");
  server.send(httpCode, "application/json", body);
}

static bool handlePreflight() {
  if (server.method() == HTTP_OPTIONS) {
    server.sendHeader("Cache-Control", "no-store");
    server.send(204);
    return true;
  }
  return false;
}

static void formatReportJson(const IrSendReport& rep, char* json, size_t len) {
  char escProto[20];
  char escHex[40];
  char escBtn[48];
  char escMsg[160];
  jsonEscapeTo(rep.protocol, escProto, sizeof(escProto));
  jsonEscapeTo(rep.hexCode, escHex, sizeof(escHex));
  jsonEscapeTo(rep.button, escBtn, sizeof(escBtn));
  jsonEscapeTo(rep.message, escMsg, sizeof(escMsg));

  snprintf(
      json, len,
      "{\"ok\":%s,\"powerOn\":%s,\"powerKnown\":%s,\"protocol\":\"%s\",\"hexCode\":\"%s\",\"bits\":%u,\"button\":\"%s\",\"message\":\"%s\"}",
      rep.ok ? "true" : "false",
      tvPowerOn ? "true" : "false",
      tvPowerKnown ? "true" : "false",
      escProto,
      escHex,
      rep.bits,
      escBtn,
      escMsg);
}

void sendReportJson(const IrSendReport& rep, int httpCode = 200) {
  char json[420];
  formatReportJson(rep, json, sizeof(json));
  sendJsonNoStore(httpCode, json);
}

void sendErrorReport(const char* button, const char* msg, const char* protocol = "", const char* hex = "") {
  IrSendReport rep;
  rep.ok = false;
  copyStr(rep.protocol, sizeof(rep.protocol), protocol);
  copyStr(rep.hexCode, sizeof(rep.hexCode), hex);
  copyStr(rep.button, sizeof(rep.button), button);
  copyStr(rep.message, sizeof(rep.message), msg);
  sendReportJson(rep, 400);
}

static void formatTvStatusJson(char* json, size_t len) {
  char ipStr[16];
  formatCurrentIp(ipStr, sizeof(ipStr));

  char escProfile[64];
  char escSignal[192];
  jsonEscapeTo(getProfileLabel(activeProfile, activeNecSub), escProfile, sizeof(escProfile));
  jsonEscapeTo(lastSignalSummary, escSignal, sizeof(escSignal));

  snprintf(
      json, len,
      "{\"ok\":true,\"powerOn\":%s,\"powerKnown\":%s,\"powerState\":\"%s\",\"profile\":%u,\"necSub\":%u,\"profileName\":\"%s\",\"lastSignal\":\"%s\",\"ip\":\"%s\",\"mac\":\"%s\",\"rc5Toggle\":%s,\"rc6Toggle\":%s}",
      tvPowerOn ? "true" : "false",
      tvPowerKnown ? "true" : "false",
      getTvPowerStateCode(),
      activeProfile, activeNecSub,
      escProfile,
      escSignal,
      ipStr,
      slSelfMac.str,
      rc5Toggle ? "true" : "false",
      rc6Toggle ? "true" : "false");
}

static void formatTvStateSyncJson(char* json, size_t len, const char* msg) {
  char escMsg[96];
  jsonEscapeTo(msg ? msg : "", escMsg, sizeof(escMsg));
  snprintf(
      json, len,
      "{\"ok\":true,\"powerOn\":%s,\"powerKnown\":%s,\"powerState\":\"%s\",\"synced\":true,\"message\":\"%s\"}",
      tvPowerOn ? "true" : "false",
      tvPowerKnown ? "true" : "false",
      getTvPowerStateCode(),
      escMsg);
}

static IrSendReport executeSmartTvPower(bool wantOn) {
  const char* actionBtn = wantOn ? "on" : "off";
  if (tvPowerKnown && tvPowerOn == wantOn) {
    IrSendReport rep;
    rep.ok = true;
    copyStr(rep.protocol, sizeof(rep.protocol), "STATE");
    copyStr(rep.hexCode, sizeof(rep.hexCode), wantOn ? "ON" : "OFF");
    rep.bits = 0;
    copyStr(rep.button, sizeof(rep.button), actionBtn);
    copyStr(rep.message, sizeof(rep.message),
            wantOn ? "TV ja marcada LIGADA (sem IR)" : "TV ja marcada DESLIGADA (sem IR)");
    return rep;
  }

  IrSendReport rep = dispatchProfileCommand(activeProfile, activeNecSub, "power");
  if (rep.ok) {
    setTvPowerState(wantOn, true, false);
    copyStr(rep.button, sizeof(rep.button), actionBtn);
  }
  return rep;
}

void handleRoot() {
  server.send_P(200, "text/html", INDEX_HTML);
}

void handleStatus() {
  char json[540];
  formatTvStatusJson(json, sizeof(json));
  sendJsonNoStore(200, json);
}

void handleTvState() {
  if (handlePreflight()) return;
  if (server.hasArg("power")) {
    String p = server.arg("power");
    p.toLowerCase();
    p.trim();
    const char* msg = nullptr;
    if (p == "on" || p == "1" || p == "true" || p == "ligada") {
      setTvPowerState(true, true, true);
      msg = "TV marcada como LIGADA (sem IR)";
    } else if (p == "off" || p == "0" || p == "false" || p == "desligada") {
      setTvPowerState(false, true, true);
      msg = "TV marcada como DESLIGADA (sem IR)";
    } else if (p == "unknown" || p == "reset") {
      setTvPowerState(false, false, true);
      msg = "Estado da TV marcado como nao informado";
    } else {
      sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Use power=on, power=off ou power=unknown\"}");
      return;
    }
    char json[220];
    formatTvStateSyncJson(json, sizeof(json), msg);
    sendJsonNoStore(200, json);
    return;
  }

  char json[220];
  formatTvStateSyncJson(json, sizeof(json),
                        !tvPowerKnown ? "Estado da TV nao informado"
                                      : (tvPowerOn ? "TV marcada como LIGADA" : "TV marcada como DESLIGADA"));
  sendJsonNoStore(200, json);
}

void handleCommand() {
  if (handlePreflight()) return;
  if (!server.hasArg("btn")) {
    sendErrorReport("", "Parâmetro 'btn' ausente.");
    return;
  }
  String btn = server.arg("btn");
  btn.toLowerCase();
  IrSendReport rep;
  if (btn == "on") {
    rep = executeSmartTvPower(true);
  } else if (btn == "off") {
    rep = executeSmartTvPower(false);
  } else {
    rep = dispatchProfileCommand(activeProfile, activeNecSub, btn.c_str());
  }
  sendReportJson(rep, rep.ok ? 200 : 400);
}

void handleTest() {
  if (handlePreflight()) return;
  if (!server.hasArg("profile") || !server.hasArg("cmd")) {
    sendErrorReport("", "Parâmetros 'profile' e 'cmd' obrigatórios.");
    return;
  }
  int profile = server.arg("profile").toInt();
  int necSub = server.hasArg("nec_sub") ? server.arg("nec_sub").toInt() : NEC_SUB_02FD;
  String cmd = server.arg("cmd");
  cmd.toLowerCase();

  if (!isValidProfileArgs(profile, necSub)) {
    sendErrorReport(cmd.c_str(), "Perfil ou sub-tabela inválida.");
    return;
  }
  IrSendReport rep = dispatchProfileCommand(static_cast<uint8_t>(profile), static_cast<uint8_t>(necSub), cmd.c_str());
  sendReportJson(rep, rep.ok ? 200 : 400);
}

void handleSaveProfile() {
  if (handlePreflight()) return;
  if (!server.hasArg("profile")) {
    sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Parâmetro 'profile' ausente.\"}");
    return;
  }
  int profile = server.arg("profile").toInt();
  int necSub = server.hasArg("nec_sub") ? server.arg("nec_sub").toInt() : NEC_SUB_02FD;

  if (!isValidProfileArgs(profile, necSub)) {
    sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Valores inválidos.\"}");
    return;
  }
  saveSettingsToNVS(static_cast<uint8_t>(profile), static_cast<uint8_t>(necSub));

  char escProfile[64];
  jsonEscapeTo(getProfileLabel(activeProfile, activeNecSub), escProfile, sizeof(escProfile));

  char json[256];
  snprintf(json, sizeof(json),
           "{\"ok\":true,\"profile\":%u,\"necSub\":%u,\"profileName\":\"%s\"}",
           activeProfile, activeNecSub, escProfile);
  sendJsonNoStore(200, json);
}

static uint16_t parseCustomBits(uint16_t fallbackBits) {
  if (!server.hasArg("bits")) return fallbackBits;
  long parsed = server.arg("bits").toInt();
  if (parsed < 1 || parsed > 64) return fallbackBits;
  return static_cast<uint16_t>(parsed);
}

static bool executeCustomIr(const char* protoRaw, const char* hexRaw, uint16_t customBits, IrSendReport& rep) {
  String proto(protoRaw ? protoRaw : "");
  proto.toUpperCase();
  String hexStr(hexRaw ? hexRaw : "");
  hexStr.trim();

  char* endPtr = nullptr;
  uint64_t value = hexStr.length() ? strtoull(hexStr.c_str(), &endPtr, 16) : 0;
  if (hexStr.length() == 0 || endPtr == hexStr.c_str() || *endPtr != '\0') {
    rep.ok = false;
    copyStr(rep.protocol, sizeof(rep.protocol), proto.c_str());
    copyStr(rep.hexCode, sizeof(rep.hexCode), hexStr.c_str());
    copyStr(rep.button, sizeof(rep.button), "manual");
    copyStr(rep.message, sizeof(rep.message), "Código hexadecimal inválido.");
    return false;
  }

  if (proto == "NEC") {
    rep = sendNECCode(static_cast<uint32_t>(value & 0xFFFFFFFFULL), "manual");
  } else if (proto == "RC5") {
    if (value <= 0x7FULL) {
      rep = sendRC5Code(static_cast<uint8_t>(value), "manual");
    } else {
      uint16_t bits = (customBits >= 1 && customBits <= 64) ? customBits : kRC5Bits;
      if (rc5Toggle) value = irsend.toggleRC5(value);
      irsend.sendRC5(value, bits);
      rc5Toggle = !rc5Toggle;
      rep.ok = true;
      copyStr(rep.protocol, sizeof(rep.protocol), "RC5");
      formatHex(value, 3, rep.hexCode, sizeof(rep.hexCode));
      rep.bits = bits;
      copyStr(rep.button, sizeof(rep.button), "manual");
      copyStr(rep.message, sizeof(rep.message), "RC5 manual enviado");
    }
  } else if (proto == "RC6") {
    if (value <= 0xFFULL) {
      rep = sendRC6Code(static_cast<uint8_t>(value), "manual");
    } else {
      uint16_t bits = (customBits >= 1 && customBits <= 64) ? customBits : kRC6Mode0Bits;
      if (rc6Toggle) value = irsend.toggleRC6(value, bits);
      irsend.sendRC6(value, bits);
      rc6Toggle = !rc6Toggle;
      rep.ok = true;
      copyStr(rep.protocol, sizeof(rep.protocol), "RC6");
      formatHex(value, 5, rep.hexCode, sizeof(rep.hexCode));
      rep.bits = bits;
      copyStr(rep.button, sizeof(rep.button), "manual");
      copyStr(rep.message, sizeof(rep.message), "RC6 manual enviado");
    }
  } else {
    rep.ok = false;
    copyStr(rep.protocol, sizeof(rep.protocol), proto.c_str());
    copyStr(rep.hexCode, sizeof(rep.hexCode), hexStr.c_str());
    copyStr(rep.button, sizeof(rep.button), "manual");
    copyStr(rep.message, sizeof(rep.message), "Protocolo inválido (use NEC, RC5 ou RC6).");
    return false;
  }

  snprintf(lastSignalSummary, sizeof(lastSignalSummary),
           "%s %s (%u bits) [MANUAL]",
           rep.protocol, rep.hexCode, rep.bits);
  Serial.printf("[IR] %s\n", lastSignalSummary);
  return true;
}

void handleCustom() {
  if (handlePreflight()) return;
  if (!server.hasArg("proto") || !server.hasArg("hex")) {
    sendErrorReport("manual", "Parâmetros 'proto' e 'hex' obrigatórios.");
    return;
  }

  uint16_t bits = server.hasArg("bits") ? parseCustomBits(0) : 0;
  IrSendReport rep;
  bool ok = executeCustomIr(server.arg("proto").c_str(), server.arg("hex").c_str(), bits, rep);
  sendReportJson(rep, ok ? 200 : 400);
}

void handleType() {
  if (handlePreflight()) return;
  if (!server.hasArg("text")) {
    sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Parâmetro 'text' obrigatório.\"}");
    return;
  }

  char clean[41];
  size_t cleanLen = normalizeAsciiForYouTube(server.arg("text").c_str(), clean, 40);
  if (cleanLen == 0) {
    sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Use letras A-Z ou espaços.\"}");
    return;
  }

  int delayArg = server.hasArg("delay") ? server.arg("delay").toInt() : 180;
  uint16_t stepDelayMs = static_cast<uint16_t>(constrain(delayArg, 80, 600));
  startYouTubeTyping(clean, stepDelayMs);

  char json[256];
  snprintf(json, sizeof(json),
           "{\"ok\":true,\"started\":true,\"typed\":\"%s\",\"message\":\"Digitando '%s'... (clique em Parar para cancelar)\"}",
           clean, clean);
  sendJsonNoStore(200, json);
}

void handleTypeStop() {
  if (handlePreflight()) return;
  stopYouTubeTyping();
  sendJsonNoStore(200, "{\"ok\":true,\"stopped\":true,\"message\":\"Digitação interrompida!\"}");
}

static void formatBuzzerStatusJson(char* json, size_t len) {
  const Song* current = getCurrentBuzzerSong();
  if (current) {
    char escId[48];
    char escTitle[96];
    jsonEscapeTo(current->id, escId, sizeof(escId));
    jsonEscapeTo(current->title, escTitle, sizeof(escTitle));
    snprintf(json, len,
             "{\"ok\":true,\"playing\":true,\"id\":\"%s\",\"title\":\"%s\"}",
             escId, escTitle);
  } else {
    snprintf(json, len, "{\"ok\":true,\"playing\":false}");
  }
}

static void sendBuzzerStatusJson(int httpCode = 200) {
  char json[192];
  formatBuzzerStatusJson(json, sizeof(json));
  sendJsonNoStore(httpCode, json);
}

static void replyBuzzerStatus(String& replyOut) {
  char json[192];
  formatBuzzerStatusJson(json, sizeof(json));
  replyOut = json;
}

static void buildBuzzerSongsJson(String& json) {
  json = "";
  json.reserve(SONG_COUNT * 110 + 16);
  json += '[';

  char escId[48];
  char escTitle[96];
  char escSubtitle[96];
  char entry[280];

  for (size_t i = 0; i < SONG_COUNT; ++i) {
    if (i > 0) json += ',';
    jsonEscapeTo(SONGS[i].id, escId, sizeof(escId));
    jsonEscapeTo(SONGS[i].title, escTitle, sizeof(escTitle));
    jsonEscapeTo(SONGS[i].subtitle, escSubtitle, sizeof(escSubtitle));
    snprintf(entry, sizeof(entry),
             "{\"id\":\"%s\",\"title\":\"%s\",\"subtitle\":\"%s\"}",
             escId, escTitle, escSubtitle);
    json += entry;
  }
  json += ']';
}

void handleBuzzerSongs() {
  String json;
  buildBuzzerSongsJson(json);
  sendJsonNoStore(200, json);
}

void handleBuzzerPlay() {
  if (handlePreflight()) return;
  if (!server.hasArg("id")) {
    sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Parâmetro 'id' ausente.\"}");
    return;
  }
  String id = server.arg("id");
  if (!startBuzzerSongById(id.c_str())) {
    sendJsonNoStore(404, "{\"ok\":false,\"message\":\"Música não encontrada.\"}");
    return;
  }
  sendBuzzerStatusJson();
}

void handleBuzzerStop() {
  if (handlePreflight()) return;
  stopBuzzerPlayback();
  if (Serial) {
    Serial.println("[BUZZER] Parado pela interface web.");
  }
  sendBuzzerStatusJson();
}

void handleBuzzerStatus() {
  sendBuzzerStatusJson();
}

static void formatTvMeshStatus(char* out, size_t len) {
  const Song* cur = getCurrentBuzzerSong();
  const char* pw = tvPowerKnown ? (tvPowerOn ? "on" : "off") : "?";
  if (cur) {
    snprintf(out, len, "tv:%u,pw:%s,bz:%s", activeProfile, pw, cur->id);
  } else {
    snprintf(out, len, "tv:%u,pw:%s,bz:idle", activeProfile, pw);
  }
}

static void executeTvUnifiedCommand(const char* cmd, String& replyOut) {
  if (!cmd || cmd[0] == '\0') {
    replyOut = "{\"ok\":false,\"message\":\"Comando vazio\"}";
    return;
  }
  if (strcmp(cmd, "status") == 0) {
    char json[540];
    formatTvStatusJson(json, sizeof(json));
    replyOut = json;
    return;
  }
  if (strcmp(cmd, "mac") == 0) {
    char ipStr[16];
    formatCurrentIp(ipStr, sizeof(ipStr));
    char json[224];
    snprintf(json, sizeof(json),
             "{\"ok\":true,\"role\":\"tv_buzzer\",\"mac\":\"%s\",\"macBytes\":\"%s\",\"ip\":\"%s\"}",
             slSelfMac.str, slSelfMac.cArray, ipStr);
    replyOut = json;
    return;
  }
  char st[96];
  formatTvMeshStatus(st, sizeof(st));
  if (smartlabHandleMeshCommand(cmd, st, replyOut)) {
    return;
  }

  if (strncmp(cmd, "tv:test:", 8) == 0) {
    int profile = 0;
    int necSub = 0;
    char btnBuf[24] = "";
    if (sscanf(cmd + 8, "%d,%d,%23s", &profile, &necSub, btnBuf) != 3 ||
        !isValidProfileArgs(profile, necSub)) {
      replyOut = "{\"ok\":false,\"message\":\"Parametros tv:test invalidos\"}";
      return;
    }
    String btn(btnBuf);
    btn.toLowerCase();
    IrSendReport rep = dispatchProfileCommand(static_cast<uint8_t>(profile),
                                              static_cast<uint8_t>(necSub), btn.c_str());
    char json[384];
    formatReportJson(rep, json, sizeof(json));
    replyOut = json;
    return;
  }

  if (strncmp(cmd, "tv:profile:", 11) == 0) {
    int profile = 0;
    int necSub = 0;
    if (sscanf(cmd + 11, "%d,%d", &profile, &necSub) != 2 ||
        !isValidProfileArgs(profile, necSub)) {
      replyOut = "{\"ok\":false,\"message\":\"Perfil invalido\"}";
      return;
    }
    saveSettingsToNVS(static_cast<uint8_t>(profile), static_cast<uint8_t>(necSub));
    char escProfile[64];
    jsonEscapeTo(getProfileLabel(activeProfile, activeNecSub), escProfile, sizeof(escProfile));
    char json[256];
    snprintf(json, sizeof(json),
             "{\"ok\":true,\"profile\":%u,\"necSub\":%u,\"profileName\":\"%s\"}",
             activeProfile, activeNecSub, escProfile);
    replyOut = json;
    return;
  }

  if (strncmp(cmd, "tv:custom:", 10) == 0) {
    const char* rest = cmd + 10;
    const char* comma = strchr(rest, ',');
    if (!comma || comma == rest || *(comma + 1) == '\0') {
      replyOut = "{\"ok\":false,\"message\":\"Uso: tv:custom:PROTO,HEX\"}";
      return;
    }
    char protoBuf[16];
    size_t pLen = static_cast<size_t>(comma - rest);
    if (pLen >= sizeof(protoBuf)) pLen = sizeof(protoBuf) - 1;
    memcpy(protoBuf, rest, pLen);
    protoBuf[pLen] = '\0';

    IrSendReport rep;
    executeCustomIr(protoBuf, comma + 1, 0, rep);
    char json[384];
    formatReportJson(rep, json, sizeof(json));
    replyOut = json;
    return;
  }

  if (strncmp(cmd, "tv:type:", 8) == 0) {
    const char* rest = cmd + 8;
    const char* sep = strchr(rest, ':');
    int delayArg = 180;
    const char* textRaw = rest;
    if (sep && sep > rest) {
      delayArg = atoi(rest);
      textRaw = sep + 1;
    }
    char clean[41];
    size_t cleanLen = normalizeAsciiForYouTube(textRaw, clean, 40);
    if (cleanLen == 0) {
      replyOut = "{\"ok\":false,\"message\":\"Use letras A-Z ou espacos\"}";
      return;
    }
    uint16_t stepDelayMs = static_cast<uint16_t>(constrain(delayArg, 80, 600));
    startYouTubeTyping(clean, stepDelayMs);
    char json[256];
    snprintf(json, sizeof(json),
             "{\"ok\":true,\"started\":true,\"typed\":\"%s\",\"message\":\"Digitando '%s'...\"}",
             clean, clean);
    replyOut = json;
    return;
  }

  if (strcmp(cmd, "tv:type_stop") == 0) {
    stopYouTubeTyping();
    replyOut = "{\"ok\":true,\"stopped\":true,\"message\":\"Digitacao interrompida\"}";
    return;
  }

  if (strcmp(cmd, "tv:sync:on") == 0) {
    setTvPowerState(true, true, true);
    char json[220];
    formatTvStateSyncJson(json, sizeof(json), "TV marcada como LIGADA (sem IR)");
    replyOut = json;
    return;
  }

  if (strcmp(cmd, "tv:sync:off") == 0) {
    setTvPowerState(false, true, true);
    char json[220];
    formatTvStateSyncJson(json, sizeof(json), "TV marcada como DESLIGADA (sem IR)");
    replyOut = json;
    return;
  }

  if (strcmp(cmd, "tv:sync:unknown") == 0) {
    setTvPowerState(false, false, true);
    char json[220];
    formatTvStateSyncJson(json, sizeof(json), "Estado da TV marcado como nao informado");
    replyOut = json;
    return;
  }

  if (strcmp(cmd, "tv:on") == 0) {
    IrSendReport rep = executeSmartTvPower(true);
    char json[420];
    formatReportJson(rep, json, sizeof(json));
    replyOut = json;
    return;
  }

  if (strcmp(cmd, "tv:off") == 0) {
    IrSendReport rep = executeSmartTvPower(false);
    char json[420];
    formatReportJson(rep, json, sizeof(json));
    replyOut = json;
    return;
  }

  if (strncmp(cmd, "tv:", 3) == 0 && *(cmd + 3) != '\0') {
    String btn(cmd + 3);
    btn.toLowerCase();
    IrSendReport rep = dispatchProfileCommand(activeProfile, activeNecSub, btn.c_str());
    char json[420];
    formatReportJson(rep, json, sizeof(json));
    replyOut = json;
    return;
  }

  if (strcmp(cmd, "buzzer:songs") == 0) {
    buildBuzzerSongsJson(replyOut);
    return;
  }

  if (strncmp(cmd, "buzzer:play:", 12) == 0) {
    if (!startBuzzerSongById(cmd + 12)) {
      replyOut = "{\"ok\":false,\"message\":\"Musica nao encontrada\"}";
      return;
    }
    replyBuzzerStatus(replyOut);
    return;
  }

  if (strcmp(cmd, "buzzer:stop") == 0) {
    stopBuzzerPlayback();
    replyBuzzerStatus(replyOut);
    return;
  }

  if (strcmp(cmd, "buzzer:status") == 0) {
    replyBuzzerStatus(replyOut);
    return;
  }

  replyOut = "{\"ok\":false,\"message\":\"Comando desconhecido\"}";
}

static void onTvEspNowCmd(const char* cmd, char* replyOut, size_t replySize) {
  if (cmd && strcmp(cmd, "status") == 0) {
    char escProfile[36];
    char escSignal[40];
    jsonEscapeTo(getProfileLabel(activeProfile, activeNecSub), escProfile, sizeof(escProfile));
    jsonEscapeTo(lastSignalSummary, escSignal, sizeof(escSignal));
    snprintf(replyOut, replySize,
             "{\"ok\":true,\"powerOn\":%s,\"powerKnown\":%s,\"profile\":%u,\"profileName\":\"%s\",\"lastSignal\":\"%s\"}",
             tvPowerOn ? "true" : "false",
             tvPowerKnown ? "true" : "false",
             activeProfile, escProfile, escSignal);
    return;
  }
  String reply;
  executeTvUnifiedCommand(cmd, reply);
  snprintf(replyOut, replySize, "%s", reply.c_str());
}

static void onTvBleCmd(const char* cmd, String& replyOut) {
  executeTvUnifiedCommand(cmd, replyOut);
}

void setupConnectivity() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(true);
  WiFi.setAutoReconnect(true);

  Serial.printf("[WiFi] Conectando em \"%s\" (ate 8s)...\n", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 16) {
    delay(500);
    Serial.print(".");
    attempts++;
  }
  Serial.println();

  bool connected = (WiFi.status() == WL_CONNECTED);
  if (!connected) {
    WiFi.setAutoReconnect(false);
    WiFi.disconnect(false);
    delay(100);
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP(AP_FALLBACK_SSID, nullptr, 1);
    apFallbackActive = true;
    Serial.printf("[WiFi] Modo AP offline ativo (canal 1)! Rede: %s | IP: %s\n",
                  AP_FALLBACK_SSID, WiFi.softAPIP().toString().c_str());
  } else {
    apFallbackActive = false;
    Serial.printf("[WiFi] Conectado! IP do ESP32: %s\n", WiFi.localIP().toString().c_str());
  }

  if (MDNS.begin(MDNS_HOSTNAME)) {
    MDNS.addService("http", "tcp", 80);
    Serial.printf("[mDNS] Disponivel em: http://%s.local\n", MDNS_HOSTNAME);
  }
}

void setupWebServer() {
  server.enableCORS(true);
  server.on("/", HTTP_GET, handleRoot);
  server.on("/api/status", HTTP_GET, handleStatus);
  server.on("/api/tv-state", HTTP_ANY, handleTvState);
  server.on("/api/command", HTTP_ANY, handleCommand);
  server.on("/api/test", HTTP_ANY, handleTest);
  server.on("/api/save-profile", HTTP_ANY, handleSaveProfile);
  server.on("/api/custom", HTTP_ANY, handleCustom);
  server.on("/api/type", HTTP_ANY, handleType);
  server.on("/api/type-stop", HTTP_ANY, handleTypeStop);

  server.on("/api/buzzer/songs", HTTP_GET, handleBuzzerSongs);
  server.on("/api/buzzer/play", HTTP_ANY, handleBuzzerPlay);
  server.on("/api/buzzer/stop", HTTP_ANY, handleBuzzerStop);
  server.on("/api/buzzer/status", HTTP_GET, handleBuzzerStatus);

  server.on("/api/mesh/peers", HTTP_GET, []() {
    String json;
    char st[96];
    formatTvMeshStatus(st, sizeof(st));
    smartlabEspNowPeersToJson(json, st);
    sendJsonNoStore(200, json);
  });

  server.on("/api/mesh/discover", HTTP_ANY, []() {
    if (handlePreflight()) return;
    smartlabEspNowBroadcastDiscover();
    String json;
    char st[96];
    formatTvMeshStatus(st, sizeof(st));
    smartlabEspNowPeersToJson(json, st);
    sendJsonNoStore(200, json);
  });

  server.on("/api/mesh/send", HTTP_ANY, []() {
    if (handlePreflight()) return;
    if (!server.hasArg("mac") || !server.hasArg("cmd")) {
      sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Parametros mac e cmd obrigatorios\"}");
      return;
    }
    uint8_t targetMac[6];
    if (!smartlabParseMacString(server.arg("mac").c_str(), targetMac)) {
      sendJsonNoStore(400, "{\"ok\":false,\"message\":\"MAC invalido\"}");
      return;
    }
    bool ok = smartlabEspNowSendCommand(targetMac, server.arg("cmd").c_str());
    sendJsonNoStore(ok ? 200 : 500,
                    ok ? "{\"ok\":true,\"sent\":true}" : "{\"ok\":false,\"message\":\"Falha ao enviar ESP-NOW\"}");
  });

  server.onNotFound([]() {
    sendJsonNoStore(404, "{\"ok\":false,\"message\":\"Endpoint não encontrado.\"}");
  });
  server.begin();
  Serial.println("[HTTP] Servidor Web iniciado na porta 80.");
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== Philips Smart IR Remote + Buzzer + BLE + ESP-NOW (ESP32) ===");
  irsend.begin();
  initBuzzer();
  loadSettingsFromNVS();
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(true);
  setupConnectivity();
  smartlabEspNowInit(SL_ROLE_TV_BUZZER, "SmartLab-TV");
  smartlabBleInit("SmartLab-TV");
  setupWebServer();
}

void loop() {
  server.handleClient();
  processYouTubeTypingStep();
  updateBuzzerPlayback();
  smartlabEspNowPoll(onTvEspNowCmd, formatTvMeshStatus);
  smartlabBlePoll(onTvBleCmd);
}
