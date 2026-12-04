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
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SmartLab Central ESP-NOW</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; padding: 20px; background: #0b1019; color: #f1f5f9; display: flex; justify-content: center; }
    .card { width: 100%; max-width: 520px; background: #131b29; border: 1px solid #293548; border-radius: 16px; padding: 18px; }
    h1 { margin: 0 0 6px; font-size: 1.25rem; }
    p { margin: 0 0 14px; color: #94a3b8; font-size: 0.86rem; }
    button { border: 1px solid #38bdf8; background: #0284c7; color: #fff; border-radius: 10px; padding: 10px 14px; font-weight: 600; cursor: pointer; }
    pre { background: #0b1019; border: 1px solid #293548; border-radius: 10px; padding: 12px; font-size: 0.78rem; overflow-x: auto; white-space: pre-wrap; }
  </style>
</head>
<body>
  <main class="card">
    <h1>SmartLab Central (ESP-NOW + BLE + Wi-Fi)</h1>
    <p>Gateway central para roteamento dos nos TV, Tomada 3D e Bocal.</p>
    <button type="button" id="discoverBtn">Descobrir nos ESP-NOW</button>
    <pre id="out">Carregando...</pre>
  </main>
  <script>
    const out = document.getElementById('out');
    async function load() {
      const r = await fetch('/api/central/peers', { cache: 'no-store' });
      out.textContent = JSON.stringify(await r.json(), null, 2);
    }
    document.getElementById('discoverBtn').addEventListener('click', async () => {
      const r = await fetch('/api/central/discover', { method: 'POST' });
      out.textContent = JSON.stringify(await r.json(), null, 2);
    });
    load();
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
  smartlabBleInit("SmartLab-Central");
  setupConnectivity();
  smartlabEspNowInit(SL_ROLE_CENTRAL, "SmartLab-Central");
  smartlabBleRestartAdvertising();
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
