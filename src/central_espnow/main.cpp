// Central SmartLab ESP-NOW + BLE + Wi-Fi Hub (ESP32 padrao)
// Concentra descoberta de nos, roteamento por papel/MAC, retorno de ACK e cenas locais.

#include <Arduino.h>
#include <ESPmDNS.h>
#include <WebServer.h>
#include <WiFi.h>
#include <cstring>

#include "smartlab_ble.h"
#include "smartlab_espnow.h"

constexpr uint8_t STATUS_LED_PIN = 2;
constexpr char WIFI_SSID[] = "GREENLANTERN 2532";
constexpr char WIFI_PASS[] = "verde123";
constexpr char MDNS_HOSTNAME[] = "smartlab-central";
constexpr char AP_FALLBACK_SSID[] = "SmartLab-Central";
constexpr uint32_t DISCOVER_INTERVAL_MS = 15000;
constexpr uint32_t ACK_TIMEOUT_MS = 450;

WebServer server(80);
bool apFallbackActive = false;
uint16_t nextCmdSeq = 1;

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

static uint8_t resolveRoleFromNodeKey(const char* nodeKey) {
  if (!nodeKey) return 0;
  if (strcmp(nodeKey, "tv") == 0 || strcmp(nodeKey, "tv_buzzer") == 0) return SL_ROLE_TV_BUZZER;
  if (strcmp(nodeKey, "tomada") == 0 || strcmp(nodeKey, "tomada_3d") == 0) return SL_ROLE_TOMADA_3D;
  if (strcmp(nodeKey, "bocal") == 0) return SL_ROLE_BOCAL;
  return 0;
}

static size_t countOnlinePeers() {
  const SmartLabPeer* peers[SL_MAX_PEERS];
  size_t count = smartlabEspNowGetPeers(peers, SL_MAX_PEERS);
  uint32_t now = millis();
  size_t online = 0;
  for (size_t i = 0; i < count; ++i) {
    if (((now - peers[i]->lastSeenMs) / 1000UL) <= 45UL) {
      online++;
    }
  }
  return online;
}

static void formatCentralMeshStatus(char* out, size_t len) {
  char ipStr[16];
  formatCurrentIp(ipStr, sizeof(ipStr));
  snprintf(out, len, "central:peers=%u,ip=%s", static_cast<unsigned>(countOnlinePeers()), ipStr);
}

static void formatCentralStatusJson(char* json, size_t len) {
  char ipStr[16];
  formatCurrentIp(ipStr, sizeof(ipStr));
  const SmartLabPeer* peers[SL_MAX_PEERS];
  size_t totalPeers = smartlabEspNowGetPeers(peers, SL_MAX_PEERS);

  snprintf(json, len,
           "{\"ok\":true,\"role\":\"central\",\"name\":\"%s\","
           "\"mac\":\"%s\",\"macBytes\":\"%s\",\"ip\":\"%s\","
           "\"apMode\":%s,\"channel\":%u,\"uptimeSec\":%lu,\"peerCount\":%u}",
           slSelfName,
           slSelfMac.str,
           slSelfMac.cArray,
           ipStr,
           apFallbackActive ? "true" : "false",
           static_cast<unsigned>(smartlabGetWifiChannel()),
           static_cast<unsigned long>(millis() / 1000UL),
           static_cast<unsigned>(totalPeers));
}

static void onCentralEspNowCmd(const char* cmd, char* replyOut, size_t replySize) {
  if (cmd && strcmp(cmd, "status") == 0) {
    formatCentralStatusJson(replyOut, replySize);
    return;
  }
  snprintf(replyOut, replySize, "{\"ok\":true,\"role\":\"central\",\"mac\":\"%s\"}", slSelfMac.str);
}

static bool dispatchToPeerSync(const uint8_t mac[6], uint8_t protoVer, const char* cmd, char* replyOut, size_t replySize) {
  if (!mac || !cmd || !replyOut || replySize == 0) return false;
  replyOut[0] = '\0';

  uint8_t targetProto = (protoVer >= 2) ? 2 : 1;
  for (uint8_t attempt = 0; attempt < 2; ++attempt) {
    uint16_t seq = nextCmdSeq++;
    if (nextCmdSeq == 0) nextCmdSeq = 1;

    uint32_t sentAt = millis();
    if (!smartlabEspNowSendCommandWithSeq(mac, cmd, seq, targetProto)) {
      delay(15);
      continue;
    }

    while ((millis() - sentAt) < ACK_TIMEOUT_MS) {
      smartlabEspNowPoll(onCentralEspNowCmd, formatCentralMeshStatus);
      const SmartLabPeer* peer = smartlabEspNowFindPeerByMac(mac);
      if (peer && peer->lastAckMs >= sentAt) {
        if (targetProto == 1 || peer->lastAckSeq == seq) {
          snprintf(replyOut, replySize, "%s", peer->lastAck);
          return true;
        }
      }
      delay(4);
    }
  }
  return false;
}

static void ensureValidJsonReply(const char* raw, String& out) {
  if (!raw || raw[0] == '\0') {
    out = "{\"ok\":false,\"message\":\"Resposta vazia\"}";
    return;
  }
  size_t len = strlen(raw);
  if (raw[0] != '{' || raw[len - 1] == '}') {
    out = raw;
    return;
  }
  int lastSafeComma = -1;
  bool inString = false;
  bool escaped = false;
  for (size_t i = 0; i < len; ++i) {
    char ch = raw[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch == '\\') {
      escaped = true;
      continue;
    }
    if (ch == '"') {
      inString = !inString;
      continue;
    }
    if (!inString && ch == ',') {
      lastSafeComma = static_cast<int>(i);
    }
  }
  if (lastSafeComma > 0) {
    out = "";
    out.reserve(static_cast<unsigned int>(lastSafeComma + 2));
    out.concat(raw, static_cast<unsigned int>(lastSafeComma));
    out += '}';
    return;
  }
  out = "{\"ok\":true,\"truncated\":true}";
}

static bool dispatchByNodeKey(const char* nodeKey, const char* cmd, String& replyOut) {
  uint8_t role = resolveRoleFromNodeKey(nodeKey);
  if (role == 0) {
    replyOut = "{\"ok\":false,\"message\":\"No desconhecido (use tv, tomada ou bocal)\"}";
    return false;
  }

  const SmartLabPeer* peer = smartlabEspNowFindPeerByRole(role);
  if (!peer) {
    smartlabEspNowBroadcastDiscoverDual();
    uint32_t startMs = millis();
    while ((millis() - startMs) < 250) {
      smartlabEspNowPoll(onCentralEspNowCmd, formatCentralMeshStatus);
      peer = smartlabEspNowFindPeerByRole(role);
      if (peer) break;
      delay(4);
    }
  }

  if (!peer) {
    char msg[160];
    snprintf(msg, sizeof(msg),
             "{\"ok\":false,\"node\":\"%s\",\"message\":\"No '%s' ainda nao descoberto no ESP-NOW\"}",
             nodeKey, nodeKey);
    replyOut = msg;
    return false;
  }

  char ackBuf[216];
  if (!dispatchToPeerSync(peer->mac, peer->protocolVersion, cmd, ackBuf, sizeof(ackBuf))) {
    char msg[180];
    snprintf(msg, sizeof(msg),
             "{\"ok\":false,\"node\":\"%s\",\"mac\":\"%s\",\"message\":\"Sem resposta ESP-NOW do no\"}",
             nodeKey, peer->macStr);
    replyOut = msg;
    return false;
  }

  ensureValidJsonReply(ackBuf, replyOut);
  return true;
}

static void appendNodeStateSummary(String& out, const char* nodeKey, uint8_t role) {
  const SmartLabPeer* peer = smartlabEspNowFindPeerByRole(role);
  out += '"';
  out += nodeKey;
  out += "\":";
  if (!peer) {
    out += "{\"discovered\":false,\"online\":false}";
    return;
  }
  uint32_t ageSec = (millis() - peer->lastSeenMs) / 1000UL;
  out += "{\"discovered\":true,\"online\":";
  out += (ageSec <= 45UL ? "true" : "false");
  out += ",\"mac\":\"";
  out += peer->macStr;
  out += "\",\"name\":\"";
  slAppendJsonEscaped(out, peer->name);
  out += "\",\"status\":\"";
  slAppendJsonEscaped(out, peer->status);
  out += "\",\"ageSec\":";
  out += String(ageSec);
  out += ",\"proto\":";
  out += String(peer->protocolVersion);
  out += '}';
}

static void buildCentralStateJson(String& out) {
  char centralJson[280];
  formatCentralStatusJson(centralJson, sizeof(centralJson));

  out = "";
  out.reserve(960);
  out += "{\"ok\":true,\"central\":";
  out += centralJson;
  out += ",\"nodes\":{";
  appendNodeStateSummary(out, "tv", SL_ROLE_TV_BUZZER);
  out += ',';
  appendNodeStateSummary(out, "tomada", SL_ROLE_TOMADA_3D);
  out += ',';
  appendNodeStateSummary(out, "bocal", SL_ROLE_BOCAL);
  out += "}}";
}

static bool executeCentralScene(const char* sceneId, String& replyOut) {
  if (!sceneId || sceneId[0] == '\0') {
    replyOut = "{\"ok\":false,\"message\":\"Cena nao informada\"}";
    return false;
  }

  String stepOut;
  int okCount = 0;
  int totalCount = 0;

  if (strcmp(sceneId, "cinema") == 0) {
    totalCount = 2;
    if (dispatchByNodeKey("bocal", "off", stepOut)) okCount++;
    if (dispatchByNodeKey("tv", "tv:youtube", stepOut)) okCount++;
  } else if (strcmp(sceneId, "bancada") == 0) {
    totalCount = 2;
    if (dispatchByNodeKey("bocal", "on", stepOut)) okCount++;
    if (dispatchByNodeKey("tomada", "start:3600,300,120,300", stepOut)) okCount++;
  } else if (strcmp(sceneId, "desligar_tudo") == 0) {
    totalCount = 3;
    if (dispatchByNodeKey("tv", "buzzer:stop", stepOut)) okCount++;
    if (dispatchByNodeKey("bocal", "off", stepOut)) okCount++;
    if (dispatchByNodeKey("tomada", "off", stepOut)) okCount++;
  } else {
    replyOut = "{\"ok\":false,\"message\":\"Cena desconhecida\"}";
    return false;
  }

  char json[192];
  snprintf(json, sizeof(json),
           "{\"ok\":%s,\"scene\":\"%s\",\"applied\":%d,\"total\":%d}",
           okCount > 0 ? "true" : "false", sceneId, okCount, totalCount);
  replyOut = json;
  return okCount > 0;
}

static void runDiscoveryPass(uint32_t waitMs) {
  smartlabEspNowBroadcastDiscoverDual();
  uint32_t startMs = millis();
  while ((millis() - startMs) < waitMs) {
    smartlabEspNowPoll(onCentralEspNowCmd, formatCentralMeshStatus);
    delay(5);
  }
}

static void executeCentralCommand(const char* cmd, String& replyOut) {
  if (!cmd || cmd[0] == '\0') {
    replyOut = "{\"ok\":false,\"message\":\"Comando vazio\"}";
    return;
  }

  if (strcmp(cmd, "status") == 0 || strcmp(cmd, "central:status") == 0) {
    char json[280];
    formatCentralStatusJson(json, sizeof(json));
    replyOut = json;
    return;
  }

  if (strcmp(cmd, "central:state") == 0) {
    buildCentralStateJson(replyOut);
    return;
  }

  if (strcmp(cmd, "central:peers") == 0 || strcmp(cmd, "mesh:peers") == 0) {
    char st[96];
    formatCentralMeshStatus(st, sizeof(st));
    smartlabEspNowPeersToJson(replyOut, st);
    return;
  }

  if (strcmp(cmd, "central:discover") == 0 || strcmp(cmd, "mesh:discover") == 0) {
    runDiscoveryPass(320);
    char st[96];
    formatCentralMeshStatus(st, sizeof(st));
    smartlabEspNowPeersToJson(replyOut, st);
    return;
  }

  if (strncmp(cmd, "scene:", 6) == 0) {
    executeCentralScene(cmd + 6, replyOut);
    return;
  }

  if (strncmp(cmd, "node:", 5) == 0) {
    const char* rest = cmd + 5;
    const char* sep = strchr(rest, ':');
    if (!sep || sep == rest || *(sep + 1) == '\0') {
      replyOut = "{\"ok\":false,\"message\":\"Formato: node:<tv|tomada|bocal>:<cmd>\"}";
      return;
    }
    char nodeKey[16];
    size_t keyLen = static_cast<size_t>(sep - rest);
    if (keyLen >= sizeof(nodeKey)) keyLen = sizeof(nodeKey) - 1;
    memcpy(nodeKey, rest, keyLen);
    nodeKey[keyLen] = '\0';
    dispatchByNodeKey(nodeKey, sep + 1, replyOut);
    return;
  }

  if (strncmp(cmd, "mesh:send:", 10) == 0) {
    const char* rest = cmd + 10;
    const char* sep = (strlen(rest) > 18 && rest[17] == ':') ? (rest + 17) : nullptr;
    if (!sep || *(sep + 1) == '\0') {
      replyOut = "{\"ok\":false,\"message\":\"Formato: mesh:send:MAC:cmd\"}";
      return;
    }
    char macStr[18];
    memcpy(macStr, rest, 17);
    macStr[17] = '\0';
    uint8_t targetMac[6];
    if (!smartlabParseMacString(macStr, targetMac)) {
      replyOut = "{\"ok\":false,\"message\":\"MAC invalido\"}";
      return;
    }
    const SmartLabPeer* peer = smartlabEspNowFindPeerByMac(targetMac);
    uint8_t protoVer = peer ? peer->protocolVersion : 1;
    char ackBuf[216];
    if (dispatchToPeerSync(targetMac, protoVer, sep + 1, ackBuf, sizeof(ackBuf))) {
      ensureValidJsonReply(ackBuf, replyOut);
    } else {
      char json[160];
      snprintf(json, sizeof(json), "{\"ok\":false,\"target\":\"%s\",\"message\":\"Sem ACK ESP-NOW\"}", macStr);
      replyOut = json;
    }
    return;
  }

  replyOut = "{\"ok\":false,\"message\":\"Comando desconhecido na Central\"}";
}

static void onCentralBleCmd(const char* cmd, String& replyOut) {
  executeCentralCommand(cmd, replyOut);
}

const char CENTRAL_HTML[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <meta name="theme-color" content="#080a0f">
  <title>SmartLab Home · Central</title>
  <style>
    :root {
      --bg: #080a0f;
      --surface: #111520;
      --surface-2: #171d2b;
      --surface-3: #1f273a;
      --border: rgba(255,255,255,0.08);
      --border-hi: rgba(255,255,255,0.16);
      --text: #f3f6fc;
      --soft: #cbd5e1;
      --muted: #8693ab;
      --accent: #38bdf8;
      --emerald: #10b981;
      --amber: #f59e0b;
      --danger: #ef4444;
      --font: 'Plus Jakarta Sans', 'Avenir Next', 'Segoe UI Variable', -apple-system, sans-serif;
      --mono: 'JetBrains Mono', 'Cascadia Code', ui-monospace, monospace;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      margin: 0;
      padding: calc(10px + env(safe-area-inset-top,0px)) 14px calc(92px + env(safe-area-inset-bottom,0px));
      font-family: var(--font);
      background: radial-gradient(ellipse 90% 45% at 50% -10%, #0f1626, transparent 70%), var(--bg);
      background-attachment: fixed;
      color: var(--text);
      min-height: 100dvh;
      display: flex;
      justify-content: center;
    }
    button, input { font-family: inherit; }
    .wrap { width: 100%; max-width: 480px; display: flex; flex-direction: column; gap: 14px; }
    .topbar {
      background: rgba(17,21,32,0.88);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 11px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.06), 0 10px 24px rgba(0,0,0,0.28);
    }
    .row-between { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .brand { font-size: 1.04rem; font-weight: 700; letter-spacing: -0.02em; display: flex; align-items: center; gap: 8px; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--emerald); box-shadow: 0 0 10px var(--emerald); }
    .leds { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 2px; }
    .led { display: inline-flex; align-items: center; gap: 5px; font-size: 0.72rem; font-weight: 600; color: var(--muted); }
    .led::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: rgba(134,147,171,0.4); }
    .led.on { color: var(--soft); }
    .led.on::before { background: var(--emerald); box-shadow: 0 0 7px var(--emerald); }
    .pill-btn {
      border: 1px solid var(--border-hi);
      background: var(--surface-2);
      color: var(--text);
      border-radius: 999px;
      min-height: 36px;
      padding: 6px 12px;
      font-size: 0.75rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .toast { font-family: var(--mono); font-size: 0.73rem; color: #7dd3fc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .toast.err { color: #fca5a5; }
    .card {
      background: linear-gradient(180deg, rgba(25,31,46,0.9) 0%, rgba(17,21,32,0.96) 100%);
      border: 1px solid var(--border);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.06), 0 12px 28px rgba(0,0,0,0.32);
      border-radius: 20px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .eyebrow { font-size: 0.68rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }
    h2 { margin: 2px 0 0; font-size: 0.98rem; font-weight: 700; letter-spacing: -0.01em; }
    .badge { font-size: 0.7rem; font-weight: 700; padding: 4px 9px; border-radius: 999px; background: rgba(148,163,184,0.12); border: 1px solid var(--border-hi); color: var(--soft); white-space: nowrap; }
    .badge.ok { background: rgba(16,185,129,0.15); border-color: rgba(16,185,129,0.4); color: #6ee7b7; }
    .badge.off { background: rgba(239,68,68,0.14); border-color: rgba(239,68,68,0.35); color: #fca5a5; }
    .pane { display: none; flex-direction: column; gap: 14px; }
    .pane.active { display: flex; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .chips5 { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
    .btn {
      border: 1px solid var(--border-hi);
      background: var(--surface-2);
      color: var(--text);
      border-radius: 14px;
      min-height: 44px;
      padding: 9px 12px;
      font-size: 0.84rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: transform 0.08s ease;
    }
    .btn:active { transform: scale(0.96); }
    .btn.pri { background: linear-gradient(180deg, #0ea5e9, #0284c7); border-color: rgba(125,211,252,0.45); color: #fff; }
    .btn.ok { background: linear-gradient(180deg, #10b981, #059669); border-color: rgba(110,231,183,0.4); color: #fff; }
    .btn.danger { background: rgba(239,68,68,0.16); border-color: rgba(239,68,68,0.42); color: #fecaca; }
    .btn.warn { background: rgba(245,158,11,0.15); border-color: rgba(245,158,11,0.42); color: #fde68a; }
    .btn.sm { min-height: 36px; padding: 6px 10px; font-size: 0.76rem; border-radius: 10px; }
    input {
      width: 100%;
      min-height: 42px;
      padding: 8px 12px;
      border-radius: 12px;
      border: 1px solid var(--border-hi);
      background: var(--bg);
      color: var(--text);
      font-size: 0.86rem;
    }
    .row { display: flex; gap: 8px; align-items: center; }
    /* Tiles & Scenes */
    .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 9px; }
    .tile {
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      border-radius: 18px;
      padding: 12px 10px;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 9px;
      cursor: pointer;
      text-align: left;
    }
    .tile.on { background: linear-gradient(160deg, rgba(16,185,129,0.18), rgba(17,21,32,0.95)); border-color: rgba(16,185,129,0.4); }
    .tile.amber { background: linear-gradient(160deg, rgba(245,158,11,0.22), rgba(17,21,32,0.95)); border-color: rgba(245,158,11,0.45); }
    .tile-ico { width: 34px; height: 34px; border-radius: 10px; background: rgba(255,255,255,0.06); display: flex; align-items: center; justify-content: center; color: var(--accent); }
    .tile strong { display: block; font-size: 0.82rem; }
    .tile small { display: block; font-size: 0.7rem; color: var(--muted); margin-top: 2px; }
    .scene {
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      border-radius: 15px;
      padding: 12px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      text-align: left;
    }
    .scene small { display: block; color: var(--muted); font-size: 0.73rem; margin-top: 2px; }
    /* Physical Remote */
    .remote {
      background: radial-gradient(circle at 50% 0%, #1c2438 0%, #10141f 65%, #0c0f18 100%);
      border: 1px solid rgba(255,255,255,0.11);
      box-shadow: inset 0 1px 1px rgba(255,255,255,0.12), 0 20px 44px rgba(0,0,0,0.5);
      border-radius: 30px;
      padding: 18px 16px;
      display: flex;
      flex-direction: column;
      gap: 13px;
    }
    .sync-box { background: rgba(8,10,15,0.65); border: 1px solid var(--border); border-radius: 15px; padding: 9px 11px; display: flex; flex-direction: column; gap: 7px; }
    .seg2 { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; background: var(--bg); border: 1px solid var(--border); border-radius: 11px; padding: 4px; }
    .seg-btn { border: none; background: transparent; color: var(--muted); font-size: 0.75rem; font-weight: 700; min-height: 34px; border-radius: 8px; cursor: pointer; }
    .seg-btn.on { background: rgba(16,185,129,0.22); color: #a7f3d0; border: 1px solid rgba(16,185,129,0.45); }
    .seg-btn.off { background: rgba(239,68,68,0.18); color: #fecaca; border: 1px solid rgba(239,68,68,0.38); }
    .pwr-row { display: grid; grid-template-columns: 1fr 1fr auto; gap: 8px; }
    .pwr-row .btn { border-radius: 999px; }
    .rcore { display: grid; grid-template-columns: 54px 1fr 54px; align-items: center; justify-items: center; gap: 8px; padding: 4px 0; }
    .rocker {
      width: 54px; height: 172px; border-radius: 999px;
      background: linear-gradient(180deg, #1a2133, #111623);
      border: 1px solid rgba(255,255,255,0.11);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 8px 18px rgba(0,0,0,0.38);
      display: flex; flex-direction: column; align-items: center; justify-content: space-between; padding: 4px;
    }
    .rbtn { width: 44px; height: 54px; border: none; background: transparent; color: var(--text); border-radius: 999px; font-size: 1.1rem; font-weight: 700; cursor: pointer; }
    .rbtn:active { background: rgba(56,189,248,0.2); }
    .rtag { font-size: 0.64rem; font-weight: 700; color: var(--muted); letter-spacing: 0.08em; }
    .dpad {
      position: relative; width: 178px; height: 178px; border-radius: 50%;
      background: radial-gradient(circle at 50% 35%, #202940 0%, #131826 75%);
      border: 1px solid rgba(255,255,255,0.13);
      box-shadow: inset 0 2px 4px rgba(255,255,255,0.08), inset 0 -4px 10px rgba(0,0,0,0.5), 0 12px 26px rgba(0,0,0,0.45);
    }
    .ddir { position: absolute; width: 52px; height: 52px; border: none; background: transparent; color: var(--soft); border-radius: 50%; font-size: 0.95rem; cursor: pointer; }
    .ddir:active { background: rgba(56,189,248,0.2); color: #fff; }
    .dup { top: 4px; left: 50%; transform: translateX(-50%); }
    .ddown { bottom: 4px; left: 50%; transform: translateX(-50%); }
    .dleft { left: 4px; top: 50%; transform: translateY(-50%); }
    .dright { right: 4px; top: 50%; transform: translateY(-50%); }
    .dok {
      position: absolute; top: 50%; left: 50%; transform: translate(-50%,-50%);
      width: 64px; height: 64px; border-radius: 50%;
      border: 1px solid rgba(125,211,252,0.35);
      background: radial-gradient(circle at 50% 30%, #2b3856, #192236);
      color: #fff; font-weight: 700; font-size: 0.9rem; cursor: pointer;
      box-shadow: inset 0 1px 1px rgba(255,255,255,0.18), 0 6px 14px rgba(0,0,0,0.45);
    }
    .apps4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 7px; }
    /* Lamp Orb & Instrument */
    .orb-wrap { display: flex; justify-content: center; padding: 14px 0 6px; }
    .orb {
      width: 148px; height: 148px; border-radius: 50%;
      border: 1px solid rgba(255,255,255,0.14);
      background: radial-gradient(circle at 50% 35%, #222a3d 0%, #121622 75%);
      color: var(--muted);
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
      cursor: pointer;
      box-shadow: inset 0 2px 4px rgba(255,255,255,0.08), 0 16px 34px rgba(0,0,0,0.45);
    }
    .orb.on {
      border-color: rgba(251,191,36,0.75);
      background: radial-gradient(circle at 50% 35%, rgba(251,191,36,0.38) 0%, rgba(180,83,9,0.22) 60%, #171821 100%);
      color: #fef3c7;
      box-shadow: 0 0 50px rgba(245,158,11,0.26), inset 0 2px 8px rgba(254,243,199,0.35);
    }
    .readout { background: var(--bg); border: 1px solid var(--border); border-radius: 16px; padding: 14px; text-align: center; font-family: var(--mono); font-size: 0.85rem; color: var(--soft); }
    .drawer { background: linear-gradient(180deg, rgba(25,31,46,0.85), rgba(17,21,32,0.94)); border: 1px solid var(--border); border-radius: 20px; padding: 0 16px; }
    .drawer summary { list-style: none; cursor: pointer; min-height: 50px; display: flex; align-items: center; justify-content: space-between; font-weight: 700; font-size: 0.9rem; }
    .drawer summary::-webkit-details-marker { display: none; }
    .drawer-body { padding: 6px 0 16px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 10px; }
    .peer { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 13px; background: var(--bg); border: 1px solid var(--border); font-size: 0.8rem; cursor: pointer; }
    .peer small { display: block; color: var(--muted); font-size: 0.72rem; margin-top: 2px; }
    pre { margin: 4px 0 0; background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 10px; font-size: 0.72rem; overflow-x: auto; white-space: pre-wrap; color: #93c5fd; font-family: var(--mono); }
    /* Bottom Dock */
    .dock {
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 40;
      display: flex; justify-content: center;
      padding: 8px 12px calc(10px + env(safe-area-inset-bottom,0px));
      pointer-events: none;
    }
    .dock-in {
      pointer-events: auto; width: 100%; max-width: 480px;
      background: rgba(14,18,28,0.92);
      backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
      border: 1px solid rgba(255,255,255,0.11);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 14px 36px rgba(0,0,0,0.55);
      border-radius: 22px; padding: 5px;
      display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px;
    }
    .dtab {
      border: none; background: transparent; color: var(--muted);
      border-radius: 16px; min-height: 52px; padding: 6px 4px;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
      font-size: 0.68rem; font-weight: 600; cursor: pointer;
    }
    .dtab.active { background: rgba(56,189,248,0.15); color: var(--accent); }
    .dtab svg { width: 20px; height: 20px; stroke: currentColor; fill: none; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
    @media (max-width: 365px) {
      .rcore { grid-template-columns: 46px 1fr 46px; }
      .rocker { width: 46px; height: 154px; }
      .dpad { width: 154px; height: 154px; }
      .dok { width: 56px; height: 56px; }
    }
  </style>
</head>
<body>
  <main class="wrap">
    <header class="topbar">
      <div class="row-between">
        <div>
          <div class="brand"><span class="dot"></span><span>SmartLab Home</span></div>
          <div class="leds" id="nodePills">
            <span class="led">TV</span>
            <span class="led">3D</span>
            <span class="led">Luz</span>
          </div>
        </div>
        <button type="button" class="pill-btn" id="discoverBtn">Buscar Nós</button>
      </div>
      <div class="toast" id="feedback" role="status" aria-live="polite">Central ESP-NOW pronta</div>
    </header>

    <section class="pane active" id="pane-mesh">
      <div class="card">
        <div class="row-between">
          <div>
            <div class="eyebrow">Ambiente</div>
            <h2>Dispositivos</h2>
          </div>
          <span class="badge" id="centralMeta">ESP-NOW</span>
        </div>
        <div class="tiles">
          <button type="button" class="tile" id="tileTv" data-jump="tv">
            <span class="tile-ico">TV</span>
            <div><strong>TV &amp; Som</strong><small id="tileTvSub">Abrir</small></div>
          </button>
          <button type="button" class="tile" id="tileTomada" data-jump="tomada">
            <span class="tile-ico">3D</span>
            <div><strong>3D Print</strong><small id="tileTomadaSub">Abrir</small></div>
          </button>
          <button type="button" class="tile" id="tileBocal" data-jump="bocal">
            <span class="tile-ico">☀</span>
            <div><strong>Lâmpada</strong><small id="tileBocalSub">Abrir</small></div>
          </button>
        </div>
      </div>

      <div class="card">
        <div>
          <div class="eyebrow">Automações</div>
          <h2>Cenas do Laboratório</h2>
        </div>
        <button type="button" class="scene" data-scene="cinema">
          <div><strong>Modo Cinema</strong><small>Apaga a luz e abre o YouTube na TV</small></div>
          <span class="badge">Ativar</span>
        </button>
        <button type="button" class="scene" data-scene="bancada">
          <div><strong>Modo Bancada 3D</strong><small>Acende a luz e inicia ciclo seguro de 1h</small></div>
          <span class="badge">Ativar</span>
        </button>
        <button type="button" class="scene" data-scene="desligar_tudo">
          <div><strong>Desligar Tudo</strong><small>Silencia buzzer, apaga luz e corta tomada</small></div>
          <span class="badge">Ativar</span>
        </button>
      </div>

      <details class="drawer">
        <summary><span>Malha ESP-NOW &amp; Diagnóstico</span><span>▾</span></summary>
        <div class="drawer-body">
          <div class="row-between">
            <span class="eyebrow">Nós descobertos</span>
            <button type="button" class="btn sm" id="refreshPeersBtn">Atualizar</button>
          </div>
          <div id="peersList">Carregando...</div>
          <div class="eyebrow" style="margin-top:6px">Comando direto por MAC</div>
          <input type="text" id="rawMac" placeholder="MAC (ex: 70:4B:CA:03:63:00)">
          <div class="row">
            <input type="text" id="rawCmd" placeholder="Comando (ex: status)">
            <button type="button" class="btn pri sm" id="rawSendBtn">Enviar</button>
          </div>
          <pre id="rawJson">Aguardando leitura...</pre>
        </div>
      </details>
    </section>

    <section class="pane" id="pane-tv">
      <div class="remote">
        <div class="row-between">
          <div>
            <div class="eyebrow">Infravermelho RC6</div>
            <h2>Philips 58" Smart TV</h2>
          </div>
          <span class="badge" id="tvPowerBadge">Não sinc.</span>
        </div>

        <div class="sync-box">
          <div class="eyebrow" style="text-transform:none;letter-spacing:0">Estado real da TV (corrige sem enviar IR)</div>
          <div class="seg2">
            <button type="button" class="seg-btn" id="segTvOff" data-node="tv" data-cmd="tv:sync:off">Está Desligada</button>
            <button type="button" class="seg-btn" id="segTvOn" data-node="tv" data-cmd="tv:sync:on">Está Ligada</button>
          </div>
        </div>

        <div class="pwr-row">
          <button type="button" class="btn ok" data-node="tv" data-cmd="tv:on">Ligar TV</button>
          <button type="button" class="btn danger" data-node="tv" data-cmd="tv:off">Desligar TV</button>
          <button type="button" class="btn" title="Pulso Power IR direto" data-node="tv" data-cmd="tv:power">⏻</button>
        </div>

        <div class="rcore">
          <div class="rocker">
            <button type="button" class="rbtn" data-node="tv" data-cmd="tv:vol_up">+</button>
            <span class="rtag">VOL</span>
            <button type="button" class="rbtn" data-node="tv" data-cmd="tv:vol_down">−</button>
          </div>
          <div class="dpad">
            <button type="button" class="ddir dup" data-node="tv" data-cmd="tv:up">▲</button>
            <button type="button" class="ddir dleft" data-node="tv" data-cmd="tv:left">◀</button>
            <button type="button" class="dok" data-node="tv" data-cmd="tv:ok">OK</button>
            <button type="button" class="ddir dright" data-node="tv" data-cmd="tv:right">▶</button>
            <button type="button" class="ddir ddown" data-node="tv" data-cmd="tv:down">▼</button>
          </div>
          <div class="rocker">
            <button type="button" class="rbtn" data-node="tv" data-cmd="tv:ch_up">▲</button>
            <span class="rtag">CH</span>
            <button type="button" class="rbtn" data-node="tv" data-cmd="tv:ch_down">▼</button>
          </div>
        </div>

        <div class="apps4">
          <button type="button" class="btn sm" data-node="tv" data-cmd="tv:back">Voltar</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="tv:home">Home</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="tv:mute">Mudo</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="tv:source">HDMI</button>
        </div>

        <div class="grid2">
          <button type="button" class="btn sm" style="border-color:rgba(239,68,68,0.4);color:#fca5a5" data-node="tv" data-cmd="tv:netflix">Netflix</button>
          <button type="button" class="btn sm" style="border-color:rgba(248,113,113,0.45);color:#fecaca" data-node="tv" data-cmd="tv:youtube">YouTube</button>
        </div>

        <div class="row">
          <input type="text" id="ytInput" placeholder="Buscar no YouTube...">
          <button type="button" class="btn pri sm" id="ytSendBtn">Enviar</button>
          <button type="button" class="btn danger sm" data-node="tv" data-cmd="tv:type_stop">Parar</button>
        </div>
      </div>

      <div class="card">
        <div class="row-between">
          <div><div class="eyebrow">Buzzer · GPIO 23</div><h2>Jukebox</h2></div>
          <button type="button" class="btn danger sm" data-node="tv" data-cmd="buzzer:stop">Parar</button>
        </div>
        <div class="grid2">
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:evangelion">Evangelion</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:rei_leao">O Rei Leão</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:imperial">Marcha Imperial</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:mario">Super Mario</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:tetris">Tetris</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:final_fantasy">Final Fantasy</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:song_of_time">Song of Time</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:sarias_song">Saria's Song</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:zelda_lullaby">Zelda's Lullaby</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:song_of_storms">Song of Storms</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:play:botw_opening">Breath of the Wild</button>
          <button type="button" class="btn sm" data-node="tv" data-cmd="buzzer:status">Status</button>
        </div>
      </div>
    </section>

    <section class="pane" id="pane-tomada">
      <div class="card">
        <div class="row-between">
          <div><div class="eyebrow">Proteção Hotend</div><h2>Impressora 3D</h2></div>
          <button type="button" class="btn sm" data-node="tomada" data-cmd="status">Atualizar</button>
        </div>
        <div class="readout" id="tomadaInfo">Aguardando leitura da tomada...</div>
        <div class="chips5">
          <button type="button" class="btn sm" data-safe-sec="10">10s</button>
          <button type="button" class="btn sm" data-safe-sec="1800">30m</button>
          <button type="button" class="btn sm" data-safe-sec="3600">1h</button>
          <button type="button" class="btn sm" data-safe-sec="7200">2h</button>
          <button type="button" class="btn sm" data-safe-sec="14400">4h</button>
        </div>
        <div class="row">
          <input type="number" id="tomadaMins" min="1" value="60" placeholder="Minutos">
          <button type="button" class="btn pri" id="tomadaSafeStartBtn">Iniciar Ciclo Seguro</button>
        </div>
        <div class="readout" style="font-size:0.74rem" id="tomadaSafePreview">Margem segura automática ativa para 60 min.</div>
        <div class="grid2">
          <button type="button" class="btn warn sm" data-node="tomada" data-cmd="next">Avançar Etapa</button>
          <button type="button" class="btn sm" data-node="tomada" data-cmd="add:15">+15s</button>
          <button type="button" class="btn ok sm" data-node="tomada" data-cmd="on">Ligar Direto</button>
          <button type="button" class="btn danger sm" data-node="tomada" data-cmd="off">Cortar Energia</button>
        </div>
      </div>
    </section>

    <section class="pane" id="pane-bocal">
      <div class="card">
        <div class="row-between">
          <div><div class="eyebrow">Iluminação</div><h2>Lâmpada Inteligente</h2></div>
          <button type="button" class="btn sm" data-node="bocal" data-cmd="status">Atualizar</button>
        </div>
        <div class="orb-wrap">
          <button type="button" class="orb" id="bocalOrb" data-node="bocal" data-cmd="toggle">
            <strong id="bocalOrbText">ALTERNAR</strong>
            <small id="bocalInfo">Toque no orbe</small>
          </button>
        </div>
        <div class="grid2">
          <button type="button" class="btn ok" data-node="bocal" data-cmd="on">Acender</button>
          <button type="button" class="btn danger" data-node="bocal" data-cmd="off">Apagar</button>
        </div>
        <div class="eyebrow" style="margin-top:4px">Desligar Automaticamente</div>
        <div class="grid3">
          <button type="button" class="btn sm" data-node="bocal" data-cmd="timer:30">30s</button>
          <button type="button" class="btn sm" data-node="bocal" data-cmd="timer:60">1 min</button>
          <button type="button" class="btn sm" data-node="bocal" data-cmd="timer:300">5 min</button>
          <button type="button" class="btn sm" data-node="bocal" data-cmd="timer:900">15 min</button>
          <button type="button" class="btn sm" data-node="bocal" data-cmd="timer:1800">30 min</button>
          <button type="button" class="btn danger sm" data-node="bocal" data-cmd="timer:0">Cancelar</button>
        </div>
      </div>
    </section>
  </main>

  <nav class="dock" role="tablist" aria-label="Navegação">
    <div class="dock-in">
      <button type="button" class="dtab active" data-tab="mesh">
        <svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/></svg>
        <span>Início</span>
      </button>
      <button type="button" class="dtab" data-tab="tv">
        <svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="13" rx="2.5"/><path d="M8 21h8M12 17v4"/></svg>
        <span>TV &amp; Som</span>
      </button>
      <button type="button" class="dtab" data-tab="tomada">
        <svg viewBox="0 0 24 24"><path d="M6 3h12l2 4v11a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7l2-4ZM4 7h16M12 10v5M8 18h8"/></svg>
        <span>3D Print</span>
      </button>
      <button type="button" class="dtab" data-tab="bocal">
        <svg viewBox="0 0 24 24"><path d="M9 18h6M10 22h4M15.1 14c.2-1 .6-1.7 1.4-2.5a6 6 0 1 0-9 0c.8.8 1.2 1.5 1.4 2.5"/></svg>
        <span>Luz</span>
      </button>
    </div>
  </nav>

  <script>
    const centralMeta = document.getElementById('centralMeta');
    const nodePills = document.getElementById('nodePills');
    const feedback = document.getElementById('feedback');
    const tvPowerBadge = document.getElementById('tvPowerBadge');
    const segTvOn = document.getElementById('segTvOn');
    const segTvOff = document.getElementById('segTvOff');
    const tomadaInfo = document.getElementById('tomadaInfo');
    const bocalInfo = document.getElementById('bocalInfo');
    const bocalOrb = document.getElementById('bocalOrb');
    const bocalOrbText = document.getElementById('bocalOrbText');
    const peersList = document.getElementById('peersList');
    const rawJson = document.getElementById('rawJson');

    function setFeedback(text, isErr) {
      feedback.textContent = text;
      feedback.className = 'toast' + (isErr ? ' err' : '');
    }

    function openTab(tab) {
      document.querySelectorAll('.dtab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
      document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.id === 'pane-' + tab));
    }

    document.querySelectorAll('.dtab').forEach((btn) => {
      btn.addEventListener('click', () => openTab(btn.dataset.tab));
    });
    document.querySelectorAll('[data-jump]').forEach((btn) => {
      btn.addEventListener('click', () => openTab(btn.dataset.jump));
    });

    function renderTvPower(powerOn, powerKnown) {
      segTvOn.className = 'seg-btn' + (powerKnown && powerOn ? ' on' : '');
      segTvOff.className = 'seg-btn' + (powerKnown && !powerOn ? ' off' : '');
      const tile = document.getElementById('tileTv');
      const sub = document.getElementById('tileTvSub');
      if (!powerKnown) {
        tvPowerBadge.textContent = 'Não sinc.';
        tvPowerBadge.className = 'badge';
        tile.className = 'tile';
        sub.textContent = 'Abrir';
        return;
      }
      tvPowerBadge.textContent = powerOn ? 'Ligada' : 'Desligada';
      tvPowerBadge.className = 'badge ' + (powerOn ? 'ok' : 'off');
      tile.className = 'tile' + (powerOn ? ' on' : '');
      sub.textContent = powerOn ? 'Ligada' : 'Desligada';
    }

    function renderBocal(on, remSec) {
      bocalOrb.className = 'orb' + (on ? ' on' : '');
      bocalOrbText.textContent = on ? 'ACESA' : 'APAGADA';
      bocalInfo.textContent = remSec ? ('Timer ' + remSec + 's') : 'Toque p/ alternar';
      document.getElementById('tileBocal').className = 'tile' + (on ? ' amber' : '');
      document.getElementById('tileBocalSub').textContent = on ? 'Acesa' : 'Apagada';
    }

    async function sendNodeCmd(node, cmd) {
      setFeedback('Enviando ' + cmd + '...', false);
      try {
        const res = await fetch('/api/node/cmd?node=' + encodeURIComponent(node) + '&cmd=' + encodeURIComponent(cmd), {
          method: 'POST',
          cache: 'no-store'
        });
        const data = await res.json();
        const ok = res.ok && data.ok !== false;
        setFeedback(ok ? (data.message || ('Comando confirmado (' + node + ')')) : (data.message || 'Falha no comando'), !ok);
        if (node === 'tv' && typeof data.powerOn === 'boolean') {
          renderTvPower(data.powerOn, data.powerKnown !== false);
        }
        if (node === 'tomada' && data.stateLabel) {
          tomadaInfo.textContent = data.stateLabel + (data.remainingSec ? ' · ' + data.remainingSec + 's restantes' : '');
          document.getElementById('tileTomada').className = 'tile' + (data.on ? ' on' : '');
          document.getElementById('tileTomadaSub').textContent = data.stateLabel;
        }
        if (node === 'bocal' && typeof data.on === 'boolean') {
          renderBocal(data.on, data.remainingSec || 0);
        }
        rawJson.textContent = JSON.stringify(data, null, 2);
      } catch (err) {
        setFeedback('Sem resposta da Central: ' + err.message, true);
      }
    }

    async function runScene(id) {
      setFeedback('Ativando cena ' + id + '...', false);
      try {
        const res = await fetch('/api/scene?id=' + encodeURIComponent(id), { method: 'POST', cache: 'no-store' });
        const data = await res.json();
        const ok = res.ok && data.ok !== false;
        setFeedback(ok ? ('Cena ' + id + ' ativada (' + data.applied + '/' + data.total + ')') : 'Falha na cena', !ok);
        rawJson.textContent = JSON.stringify(data, null, 2);
        refreshState();
      } catch (err) {
        setFeedback('Erro ao executar cena: ' + err.message, true);
      }
    }

    function renderPeers(peers) {
      if (!peers || peers.length === 0) {
        peersList.innerHTML = '<div class="readout" style="font-size:0.75rem">Nenhum nó ESP-NOW descoberto ainda.</div>';
        return;
      }
      peersList.innerHTML = '';
      for (const p of peers) {
        const row = document.createElement('div');
        row.className = 'peer';
        const left = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = p.name;
        const small = document.createElement('small');
        small.textContent = p.mac + ' · ' + (p.status || p.role);
        left.appendChild(strong);
        left.appendChild(small);
        const badge = document.createElement('span');
        badge.className = 'badge ' + (p.online ? 'ok' : 'off');
        badge.textContent = p.online ? 'Online' : 'Off';
        row.appendChild(left);
        row.appendChild(badge);
        row.addEventListener('click', () => {
          document.getElementById('rawMac').value = p.mac;
        });
        peersList.appendChild(row);
      }
    }

    async function refreshState() {
      try {
        const [stRes, prRes] = await Promise.all([
          fetch('/api/central/state', { cache: 'no-store' }),
          fetch('/api/central/peers', { cache: 'no-store' })
        ]);
        const st = await stRes.json();
        const pr = await prRes.json();
        const c = st.central || {};
        centralMeta.textContent = (c.ip || '-') + ' · CH ' + (c.channel || '-');
        const nodes = st.nodes || {};
        const defs = [['tv', 'TV'], ['tomada', '3D'], ['bocal', 'Luz']];
        nodePills.innerHTML = '';
        for (const [k, label] of defs) {
          const n = nodes[k] || {};
          const span = document.createElement('span');
          span.className = 'led' + (n.online ? ' on' : '');
          span.textContent = label;
          nodePills.appendChild(span);
        }
        if (nodes.tv && nodes.tv.status) {
          if (nodes.tv.status.includes('pw:on')) renderTvPower(true, true);
          else if (nodes.tv.status.includes('pw:off')) renderTvPower(false, true);
          else if (nodes.tv.status.includes('pw:?')) renderTvPower(false, false);
        }
        if (nodes.tomada && nodes.tomada.status) tomadaInfo.textContent = nodes.tomada.status;
        if (nodes.bocal && nodes.bocal.status) {
          if (nodes.bocal.status.includes('on=1') || nodes.bocal.status.includes(':1')) renderBocal(true, 0);
          else if (nodes.bocal.status.includes('on=0') || nodes.bocal.status.includes(':0')) renderBocal(false, 0);
        }
        renderPeers(pr.peers || []);
        rawJson.textContent = JSON.stringify(pr, null, 2);
      } catch (err) {
        setFeedback('Reconectando à Central...', true);
      }
    }

    document.querySelectorAll('[data-node]').forEach((btn) => {
      btn.addEventListener('click', () => sendNodeCmd(btn.dataset.node, btn.dataset.cmd));
    });

    function computeSafeCycle(printSec) {
      const p = Math.max(10, Math.round(Number(printSec) || 10));
      if (p <= 60) return { p, m: 5, pc: 5, c: 10 };
      const m = Math.min(900, Math.max(180, Math.round(p * 0.1)));
      const pc = 120;
      const c = p <= 3600 ? 300 : p <= 10800 ? 480 : 720;
      return { p, m, pc, c };
    }

    function updateSafePreview(sec) {
      const cy = computeSafeCycle(sec);
      document.getElementById('tomadaSafePreview').textContent =
        '+' + cy.m + 's margem · +' + cy.pc + 's finalização · +' + cy.c + 's resfriamento';
      return cy;
    }

    document.getElementById('tomadaMins').addEventListener('input', (e) => {
      updateSafePreview((Number(e.target.value) || 1) * 60);
    });

    document.getElementById('tomadaSafeStartBtn').addEventListener('click', () => {
      const mins = Math.max(1, Number(document.getElementById('tomadaMins').value) || 60);
      const cy = updateSafePreview(mins * 60);
      sendNodeCmd('tomada', 'start:' + cy.p + ',' + cy.m + ',' + cy.pc + ',' + cy.c);
    });

    document.querySelectorAll('[data-safe-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = Number(btn.dataset.safeSec);
        if (sec >= 60) document.getElementById('tomadaMins').value = Math.round(sec / 60);
        const cy = updateSafePreview(sec);
        sendNodeCmd('tomada', 'start:' + cy.p + ',' + cy.m + ',' + cy.pc + ',' + cy.c);
      });
    });

    document.querySelectorAll('[data-scene]').forEach((btn) => {
      btn.addEventListener('click', () => runScene(btn.dataset.scene));
    });

    document.getElementById('ytSendBtn').addEventListener('click', () => {
      const txt = document.getElementById('ytInput').value.trim();
      if (!txt) return;
      sendNodeCmd('tv', 'tv:type:180:' + txt);
      document.getElementById('ytInput').value = '';
    });

    document.getElementById('discoverBtn').addEventListener('click', async () => {
      setFeedback('Procurando dispositivos ESP-NOW...', false);
      try {
        const res = await fetch('/api/central/discover', { method: 'POST', cache: 'no-store' });
        const pr = await res.json();
        renderPeers(pr.peers || []);
        rawJson.textContent = JSON.stringify(pr, null, 2);
        setFeedback((pr.peers ? pr.peers.length : 0) + ' dispositivo(s) encontrado(s).', false);
        refreshState();
      } catch (err) {
        setFeedback('Erro na descoberta: ' + err.message, true);
      }
    });

    document.getElementById('refreshPeersBtn').addEventListener('click', refreshState);

    document.getElementById('rawSendBtn').addEventListener('click', async () => {
      const mac = document.getElementById('rawMac').value.trim();
      const cmd = document.getElementById('rawCmd').value.trim();
      if (!mac || !cmd) return;
      setFeedback('Enviando para ' + mac + '...', false);
      try {
        const res = await fetch('/api/mesh/send?mac=' + encodeURIComponent(mac) + '&cmd=' + encodeURIComponent(cmd), {
          method: 'POST',
          cache: 'no-store'
        });
        const data = await res.json();
        setFeedback((!res.ok || data.ok === false) ? 'Sem resposta do MAC' : 'Resposta recebida', !res.ok || data.ok === false);
        rawJson.textContent = JSON.stringify(data, null, 2);
      } catch (err) {
        setFeedback('Erro ao enviar: ' + err.message, true);
      }
    });

    refreshState();
    setInterval(refreshState, 5000);
  </script>
</body>
</html>
)rawliteral";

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

  if (WiFi.status() != WL_CONNECTED) {
    WiFi.setAutoReconnect(false);
    WiFi.disconnect(false);
    delay(100);
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP(AP_FALLBACK_SSID, nullptr, 1);
    apFallbackActive = true;
    Serial.printf("[WiFi] Modo AP offline ativo (canal 1): %s | IP: %s\n",
                  AP_FALLBACK_SSID, WiFi.softAPIP().toString().c_str());
  } else {
    apFallbackActive = false;
    Serial.printf("[WiFi] Conectado! IP da Central: %s\n", WiFi.localIP().toString().c_str());
  }

  if (MDNS.begin(MDNS_HOSTNAME)) {
    MDNS.addService("http", "tcp", 80);
    Serial.printf("[mDNS] Disponivel em: http://%s.local\n", MDNS_HOSTNAME);
  }
}

void setupWebServer() {
  server.enableCORS(true);
  server.on("/", HTTP_GET, []() {
    server.send_P(200, "text/html", CENTRAL_HTML);
  });

  server.on("/api/central/status", HTTP_GET, []() {
    char json[280];
    formatCentralStatusJson(json, sizeof(json));
    sendJsonNoStore(200, json);
  });

  auto handlePeers = []() {
    String json;
    char st[96];
    formatCentralMeshStatus(st, sizeof(st));
    smartlabEspNowPeersToJson(json, st);
    sendJsonNoStore(200, json);
  };
  server.on("/api/central/peers", HTTP_GET, handlePeers);
  server.on("/api/mesh/peers", HTTP_GET, handlePeers);

  auto handleDiscover = []() {
    if (handlePreflight()) return;
    runDiscoveryPass(320);
    String json;
    char st[96];
    formatCentralMeshStatus(st, sizeof(st));
    smartlabEspNowPeersToJson(json, st);
    sendJsonNoStore(200, json);
  };
  server.on("/api/central/discover", HTTP_ANY, handleDiscover);
  server.on("/api/mesh/discover", HTTP_ANY, handleDiscover);

  server.on("/api/central/state", HTTP_GET, []() {
    String json;
    buildCentralStateJson(json);
    sendJsonNoStore(200, json);
  });

  server.on("/api/node/cmd", HTTP_ANY, []() {
    if (handlePreflight()) return;
    if (!server.hasArg("cmd")) {
      sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Parametro cmd obrigatorio\"}");
      return;
    }
    String cmd = server.arg("cmd");
    if (server.hasArg("node")) {
      String reply;
      bool ok = dispatchByNodeKey(server.arg("node").c_str(), cmd.c_str(), reply);
      sendJsonNoStore(ok ? 200 : 502, reply);
      return;
    }
    if (server.hasArg("mac")) {
      uint8_t targetMac[6];
      if (!smartlabParseMacString(server.arg("mac").c_str(), targetMac)) {
        sendJsonNoStore(400, "{\"ok\":false,\"message\":\"MAC invalido\"}");
        return;
      }
      const SmartLabPeer* peer = smartlabEspNowFindPeerByMac(targetMac);
      char ackBuf[216];
      bool ok = dispatchToPeerSync(targetMac, peer ? peer->protocolVersion : 1, cmd.c_str(), ackBuf, sizeof(ackBuf));
      if (ok) {
        String clean;
        ensureValidJsonReply(ackBuf, clean);
        sendJsonNoStore(200, clean);
      } else {
        sendJsonNoStore(502, "{\"ok\":false,\"message\":\"Sem ACK ESP-NOW\"}");
      }
      return;
    }
    sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Informe node ou mac\"}");
  });

  server.on("/api/scene", HTTP_ANY, []() {
    if (handlePreflight()) return;
    if (!server.hasArg("id")) {
      sendJsonNoStore(400, "{\"ok\":false,\"message\":\"Parametro id obrigatorio\"}");
      return;
    }
    String reply;
    bool ok = executeCentralScene(server.arg("id").c_str(), reply);
    sendJsonNoStore(ok ? 200 : 400, reply);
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
    const SmartLabPeer* peer = smartlabEspNowFindPeerByMac(targetMac);
    char ackBuf[216];
    bool ok = dispatchToPeerSync(targetMac, peer ? peer->protocolVersion : 1, server.arg("cmd").c_str(), ackBuf, sizeof(ackBuf));
    if (ok) {
      String clean;
      ensureValidJsonReply(ackBuf, clean);
      sendJsonNoStore(200, clean);
    } else {
      sendJsonNoStore(502, "{\"ok\":false,\"message\":\"Sem ACK ESP-NOW\"}");
    }
  });

  server.onNotFound([]() {
    sendJsonNoStore(404, "{\"ok\":false,\"message\":\"Endpoint nao encontrado.\"}");
  });
  server.begin();
  Serial.println("[HTTP] Servidor da Central iniciado na porta 80.");
}

void setup() {
  Serial.begin(115200);
  pinMode(STATUS_LED_PIN, OUTPUT);
  digitalWrite(STATUS_LED_PIN, LOW);
  delay(200);
  Serial.println("\nSmartLab Central (ESP-NOW + BLE + Wi-Fi)");

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(true);
  setupConnectivity();
  smartlabEspNowInit(SL_ROLE_CENTRAL, "SmartLab-Central");
  smartlabBleInit("SmartLab-Central");
  setupWebServer();
  smartlabEspNowBroadcastDiscoverDual();
}

void loop() {
  server.handleClient();
  smartlabEspNowPoll(onCentralEspNowCmd, formatCentralMeshStatus);
  smartlabBlePoll(onCentralBleCmd);

  static uint32_t lastDiscoverMs = 0;
  uint32_t now = millis();
  if (now - lastDiscoverMs >= DISCOVER_INTERVAL_MS) {
    lastDiscoverMs = now;
    smartlabEspNowBroadcastDiscoverDual();
  }

  digitalWrite(STATUS_LED_PIN, countOnlinePeers() > 0 ? HIGH : LOW);
}
