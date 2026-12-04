#pragma once

#include <Arduino.h>
#include <WiFi.h>
#include <esp_mac.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <cstring>

enum SmartLabNodeRole : uint8_t {
  SL_ROLE_TV_BUZZER = 1,
  SL_ROLE_TOMADA_3D = 2,
  SL_ROLE_BOCAL = 3,
  SL_ROLE_SCANNER = 4,
  SL_ROLE_CENTRAL = 5
};

enum SmartLabPacketType : uint8_t {
  SL_PKT_DISCOVER = 1,
  SL_PKT_ANNOUNCE = 2,
  SL_PKT_CMD = 3,
  SL_PKT_ACK = 4
};

struct SmartLabMacInfo {
  uint8_t bytes[6];
  char str[18];
  char cArray[40];
};

// Pacote v1 (154 bytes) mantido para compatibilidade com placas ja gravadas
struct __attribute__((packed)) SmartLabEspNowPacket {
  uint8_t magic[2];
  uint8_t version;
  uint8_t type;
  uint8_t role;
  uint8_t channel;
  char nodeName[20];
  char payload[128];
};

// Pacote v2 (244 bytes <= 250B do ESP-NOW) com sequencia para correlacao de ACK
struct __attribute__((packed)) SmartLabEspNowPacketV2 {
  uint8_t magic[2];
  uint8_t version;
  uint8_t type;
  uint8_t role;
  uint8_t channel;
  uint16_t seq;
  char nodeName[20];
  char payload[216];
};

struct SmartLabPeer {
  bool used;
  uint8_t mac[6];
  char macStr[18];
  char macArray[40];
  uint8_t role;
  uint8_t protocolVersion;
  uint16_t lastAckSeq;
  uint32_t lastAckMs;
  char name[20];
  char status[96];
  char lastAck[216];
  uint32_t lastSeenMs;
};

typedef void (*SmartLabEspNowCmdCallback)(const char* cmd, char* replyOut, size_t replySize);
typedef void (*SmartLabEspNowStatusProvider)(char* statusOut, size_t statusSize);

constexpr size_t SL_MAX_PEERS = 8;
constexpr size_t SL_RX_QUEUE_CAP = 8;
constexpr uint8_t SL_BROADCAST_MAC[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

struct SmartLabQueuedRx {
  uint8_t mac[6];
  uint8_t protocolVersion;
  uint16_t seq;
  uint8_t type;
  uint8_t role;
  uint8_t channel;
  char nodeName[20];
  char payload[216];
};

static SmartLabPeer slPeers[SL_MAX_PEERS] = {};
static SmartLabQueuedRx slRxQueue[SL_RX_QUEUE_CAP] = {};
static volatile size_t slRxHead = 0;
static volatile size_t slRxTail = 0;
static volatile size_t slRxCount = 0;
static portMUX_TYPE slEspNowMux = portMUX_INITIALIZER_UNLOCKED;

static bool slEspNowReady = false;
static uint8_t slSelfRole = SL_ROLE_SCANNER;
static char slSelfName[20] = "SmartLab-Node";
static SmartLabMacInfo slSelfMac = {};

inline const char* smartlabRoleName(uint8_t role) {
  switch (role) {
    case SL_ROLE_TV_BUZZER: return "tv_buzzer";
    case SL_ROLE_TOMADA_3D: return "tomada_3d";
    case SL_ROLE_BOCAL:     return "bocal";
    case SL_ROLE_SCANNER:   return "scanner";
    case SL_ROLE_CENTRAL:   return "central";
    default:                return "unknown";
  }
}

inline void smartlabFormatMac(const uint8_t mac[6], char* outStr, size_t strLen, char* outArray, size_t arrLen) {
  if (outStr && strLen > 0) {
    snprintf(outStr, strLen, "%02X:%02X:%02X:%02X:%02X:%02X",
             mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  }
  if (outArray && arrLen > 0) {
    snprintf(outArray, arrLen, "{0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X}",
             mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  }
}

inline void smartlabReadLocalMac(SmartLabMacInfo& out) {
  memset(&out, 0, sizeof(out));
  WiFi.macAddress(out.bytes);
  bool allZero = true;
  for (size_t i = 0; i < 6; ++i) {
    if (out.bytes[i] != 0) {
      allZero = false;
      break;
    }
  }
  if (allZero) {
    esp_read_mac(out.bytes, ESP_MAC_WIFI_STA);
  }
  smartlabFormatMac(out.bytes, out.str, sizeof(out.str), out.cArray, sizeof(out.cArray));
}

inline bool smartlabParseMacString(const char* macStr, uint8_t out[6]) {
  if (!macStr || !out) return false;
  unsigned int b[6] = {};
  int matched = sscanf(macStr, "%2x:%2x:%2x:%2x:%2x:%2x",
                       &b[0], &b[1], &b[2], &b[3], &b[4], &b[5]);
  if (matched != 6) {
    matched = sscanf(macStr, "%2x-%2x-%2x-%2x-%2x-%2x",
                     &b[0], &b[1], &b[2], &b[3], &b[4], &b[5]);
  }
  if (matched != 6) return false;
  for (size_t i = 0; i < 6; ++i) {
    if (b[i] > 0xFF) return false;
    out[i] = static_cast<uint8_t>(b[i]);
  }
  return true;
}

inline void slAppendJsonEscaped(String& out, const char* src) {
  if (!src) return;
  for (size_t i = 0; src[i] != '\0'; ++i) {
    uint8_t c = static_cast<uint8_t>(src[i]);
    if (c == '"' || c == '\\') {
      out += '\\';
      out += static_cast<char>(c);
    } else if (c == '\n') {
      out += "\\n";
    } else if (c == '\r') {
      out += "\\r";
    } else if (c == '\t') {
      out += "\\t";
    } else if (c >= 0x20) {
      out += static_cast<char>(c);
    }
  }
}

inline uint8_t smartlabGetWifiChannel() {
  uint8_t primary = 0;
  wifi_second_chan_t second = WIFI_SECOND_CHAN_NONE;
  if (esp_wifi_get_channel(&primary, &second) == ESP_OK) {
    return primary;
  }
  return 0;
}

inline SmartLabPeer* slUpsertPeer(const uint8_t mac[6], uint8_t role, const char* name, const char* status, uint8_t protoVersion = 1) {
  int freeIdx = -1;
  int oldestIdx = 0;
  uint32_t oldestMs = slPeers[0].lastSeenMs;

  for (size_t i = 0; i < SL_MAX_PEERS; ++i) {
    if (slPeers[i].used && memcmp(slPeers[i].mac, mac, 6) == 0) {
      slPeers[i].role = role;
      if (protoVersion > slPeers[i].protocolVersion) {
        slPeers[i].protocolVersion = protoVersion;
      }
      snprintf(slPeers[i].name, sizeof(slPeers[i].name), "%s", name ? name : "");
      if (status && status[0] != '\0') {
        snprintf(slPeers[i].status, sizeof(slPeers[i].status), "%s", status);
      }
      slPeers[i].lastSeenMs = millis();
      return &slPeers[i];
    }
    if (!slPeers[i].used && freeIdx < 0) {
      freeIdx = static_cast<int>(i);
    }
    if (slPeers[i].used && slPeers[i].lastSeenMs < oldestMs) {
      oldestMs = slPeers[i].lastSeenMs;
      oldestIdx = static_cast<int>(i);
    }
  }

  int slot = (freeIdx >= 0) ? freeIdx : oldestIdx;
  memset(&slPeers[slot], 0, sizeof(slPeers[slot]));
  slPeers[slot].used = true;
  memcpy(slPeers[slot].mac, mac, 6);
  smartlabFormatMac(mac, slPeers[slot].macStr, sizeof(slPeers[slot].macStr),
                    slPeers[slot].macArray, sizeof(slPeers[slot].macArray));
  slPeers[slot].role = role;
  slPeers[slot].protocolVersion = (protoVersion >= 1) ? protoVersion : 1;
  snprintf(slPeers[slot].name, sizeof(slPeers[slot].name), "%s", name ? name : "");
  snprintf(slPeers[slot].status, sizeof(slPeers[slot].status), "%s", status ? status : "");
  slPeers[slot].lastSeenMs = millis();
  return &slPeers[slot];
}

inline void onEspNowRecv(const uint8_t* mac, const uint8_t* data, int len) {
  if (!mac || !data) return;

  SmartLabQueuedRx queued = {};
  memcpy(queued.mac, mac, 6);

  if (len == static_cast<int>(sizeof(SmartLabEspNowPacketV2))) {
    SmartLabEspNowPacketV2 v2;
    memcpy(&v2, data, sizeof(v2));
    if (v2.magic[0] != 'S' || v2.magic[1] != 'L' || v2.version != 2) {
      return;
    }
    queued.protocolVersion = 2;
    queued.seq = v2.seq;
    queued.type = v2.type;
    queued.role = v2.role;
    queued.channel = v2.channel;
    snprintf(queued.nodeName, sizeof(queued.nodeName), "%.*s",
             static_cast<int>(sizeof(v2.nodeName)), v2.nodeName);
    snprintf(queued.payload, sizeof(queued.payload), "%.*s",
             static_cast<int>(sizeof(v2.payload)), v2.payload);
  } else if (len == static_cast<int>(sizeof(SmartLabEspNowPacket))) {
    SmartLabEspNowPacket v1;
    memcpy(&v1, data, sizeof(v1));
    if (v1.magic[0] != 'S' || v1.magic[1] != 'L' || v1.version != 1) {
      return;
    }
    queued.protocolVersion = 1;
    queued.seq = 0;
    queued.type = v1.type;
    queued.role = v1.role;
    queued.channel = v1.channel;
    snprintf(queued.nodeName, sizeof(queued.nodeName), "%.*s",
             static_cast<int>(sizeof(v1.nodeName)), v1.nodeName);
    snprintf(queued.payload, sizeof(queued.payload), "%.*s",
             static_cast<int>(sizeof(v1.payload)), v1.payload);
  } else {
    return;
  }

  portENTER_CRITICAL(&slEspNowMux);
  if (slRxCount < SL_RX_QUEUE_CAP) {
    slRxQueue[slRxTail] = queued;
    slRxTail = (slRxTail + 1) % SL_RX_QUEUE_CAP;
    slRxCount++;
  }
  portEXIT_CRITICAL(&slEspNowMux);
}

inline bool smartlabEspNowEnsurePeer(const uint8_t mac[6]) {
  if (esp_now_is_peer_exist(mac)) {
    return true;
  }
  esp_now_peer_info_t peerInfo = {};
  memcpy(peerInfo.peer_addr, mac, 6);
  peerInfo.channel = 0;
  peerInfo.ifidx = WIFI_IF_STA;
  peerInfo.encrypt = false;
  return esp_now_add_peer(&peerInfo) == ESP_OK;
}

inline bool smartlabEspNowSendPacketEx(const uint8_t targetMac[6], SmartLabPacketType type, const char* payload, uint16_t seq, uint8_t protoVersion) {
  if (!slEspNowReady || !targetMac) return false;
  if (!smartlabEspNowEnsurePeer(targetMac)) return false;

  if (protoVersion >= 2) {
    SmartLabEspNowPacketV2 pkt = {};
    pkt.magic[0] = 'S';
    pkt.magic[1] = 'L';
    pkt.version = 2;
    pkt.type = static_cast<uint8_t>(type);
    pkt.role = slSelfRole;
    pkt.channel = smartlabGetWifiChannel();
    pkt.seq = seq;
    snprintf(pkt.nodeName, sizeof(pkt.nodeName), "%s", slSelfName);
    if (payload) {
      snprintf(pkt.payload, sizeof(pkt.payload), "%s", payload);
    }
    return esp_now_send(targetMac, reinterpret_cast<const uint8_t*>(&pkt), sizeof(pkt)) == ESP_OK;
  }

  SmartLabEspNowPacket pkt = {};
  pkt.magic[0] = 'S';
  pkt.magic[1] = 'L';
  pkt.version = 1;
  pkt.type = static_cast<uint8_t>(type);
  pkt.role = slSelfRole;
  pkt.channel = smartlabGetWifiChannel();
  snprintf(pkt.nodeName, sizeof(pkt.nodeName), "%s", slSelfName);
  if (payload) {
    snprintf(pkt.payload, sizeof(pkt.payload), "%s", payload);
  }
  return esp_now_send(targetMac, reinterpret_cast<const uint8_t*>(&pkt), sizeof(pkt)) == ESP_OK;
}

inline bool slEspNowSendPacket(const uint8_t targetMac[6], SmartLabPacketType type, const char* payload) {
  return smartlabEspNowSendPacketEx(targetMac, type, payload, 0, 1);
}

inline bool smartlabEspNowBroadcastDiscover() {
  return slEspNowSendPacket(SL_BROADCAST_MAC, SL_PKT_DISCOVER, "discover");
}

inline bool smartlabEspNowBroadcastDiscoverDual() {
  bool okV2 = smartlabEspNowSendPacketEx(SL_BROADCAST_MAC, SL_PKT_DISCOVER, "discover", 0, 2);
  bool okV1 = smartlabEspNowSendPacketEx(SL_BROADCAST_MAC, SL_PKT_DISCOVER, "discover", 0, 1);
  return okV2 || okV1;
}

inline bool smartlabEspNowBroadcastAnnounce(const char* status) {
  return slEspNowSendPacket(SL_BROADCAST_MAC, SL_PKT_ANNOUNCE, status ? status : "online");
}

inline bool smartlabEspNowSendCommand(const uint8_t targetMac[6], const char* cmd) {
  return slEspNowSendPacket(targetMac, SL_PKT_CMD, cmd);
}

inline bool smartlabEspNowSendCommandWithSeq(const uint8_t targetMac[6], const char* cmd, uint16_t seq, uint8_t protoVersion) {
  return smartlabEspNowSendPacketEx(targetMac, SL_PKT_CMD, cmd, seq, protoVersion);
}

inline const SmartLabPeer* smartlabEspNowFindPeerByRole(uint8_t role) {
  const SmartLabPeer* best = nullptr;
  for (size_t i = 0; i < SL_MAX_PEERS; ++i) {
    if (!slPeers[i].used || slPeers[i].role != role) continue;
    if (!best || slPeers[i].lastSeenMs > best->lastSeenMs) {
      best = &slPeers[i];
    }
  }
  return best;
}

inline const SmartLabPeer* smartlabEspNowFindPeerByMac(const uint8_t mac[6]) {
  if (!mac) return nullptr;
  for (size_t i = 0; i < SL_MAX_PEERS; ++i) {
    if (slPeers[i].used && memcmp(slPeers[i].mac, mac, 6) == 0) {
      return &slPeers[i];
    }
  }
  return nullptr;
}

inline bool smartlabEspNowInit(SmartLabNodeRole role, const char* nodeName) {
  slSelfRole = static_cast<uint8_t>(role);
  snprintf(slSelfName, sizeof(slSelfName), "%s", nodeName ? nodeName : "SmartLab-Node");
  smartlabReadLocalMac(slSelfMac);

  if (esp_now_init() != ESP_OK) {
    if (Serial) {
      Serial.println("[ESPNOW] Falha ao inicializar esp_now_init.");
    }
    slEspNowReady = false;
    return false;
  }

  esp_now_register_recv_cb(onEspNowRecv);
  slEspNowReady = true;
  smartlabEspNowEnsurePeer(SL_BROADCAST_MAC);
  smartlabEspNowBroadcastAnnounce("online");

  if (Serial) {
    Serial.printf("[ESPNOW] Pronto | Node: %s (%s) | MAC: %s | Bytes: %s\n",
                  slSelfName,
                  smartlabRoleName(slSelfRole),
                  slSelfMac.str,
                  slSelfMac.cArray);
  }
  return true;
}

inline void smartlabEspNowPoll(SmartLabEspNowCmdCallback cmdCallback, SmartLabEspNowStatusProvider statusProvider) {
  if (!slEspNowReady) return;

  SmartLabQueuedRx item;
  while (true) {
    bool hasItem = false;
    portENTER_CRITICAL(&slEspNowMux);
    if (slRxCount > 0) {
      item = slRxQueue[slRxHead];
      slRxHead = (slRxHead + 1) % SL_RX_QUEUE_CAP;
      slRxCount--;
      hasItem = true;
    }
    portEXIT_CRITICAL(&slEspNowMux);

    if (!hasItem) break;

    if (item.type == SL_PKT_DISCOVER) {
      slUpsertPeer(item.mac, item.role, item.nodeName, "discover", item.protocolVersion);
      char statusBuf[96] = "online";
      if (statusProvider) {
        statusProvider(statusBuf, sizeof(statusBuf));
      }
      smartlabEspNowSendPacketEx(item.mac, SL_PKT_ANNOUNCE, statusBuf, item.seq, item.protocolVersion);
    } else if (item.type == SL_PKT_ANNOUNCE) {
      slUpsertPeer(item.mac, item.role, item.nodeName, item.payload, item.protocolVersion);
      if (Serial) {
        char macStr[18];
        smartlabFormatMac(item.mac, macStr, sizeof(macStr), nullptr, 0);
        Serial.printf("[ESPNOW] Peer ativo: %s | %s (%s v%u) | %s\n",
                      macStr, item.nodeName, smartlabRoleName(item.role),
                      static_cast<unsigned>(item.protocolVersion), item.payload);
      }
    } else if (item.type == SL_PKT_CMD) {
      slUpsertPeer(item.mac, item.role, item.nodeName, nullptr, item.protocolVersion);
      char replyBuf[216] = "{\"ok\":false,\"message\":\"Sem handler\"}";
      if (cmdCallback) {
        cmdCallback(item.payload, replyBuf, sizeof(replyBuf));
      }
      smartlabEspNowSendPacketEx(item.mac, SL_PKT_ACK, replyBuf, item.seq, item.protocolVersion);
    } else if (item.type == SL_PKT_ACK) {
      SmartLabPeer* peer = slUpsertPeer(item.mac, item.role, item.nodeName, item.payload, item.protocolVersion);
      if (peer) {
        peer->lastAckSeq = item.seq;
        peer->lastAckMs = millis();
        snprintf(peer->lastAck, sizeof(peer->lastAck), "%s", item.payload);
      }
      if (Serial) {
        char macStr[18];
        smartlabFormatMac(item.mac, macStr, sizeof(macStr), nullptr, 0);
        Serial.printf("[ESPNOW] ACK de %s (%s seq=%u): %s\n",
                      macStr, item.nodeName, static_cast<unsigned>(item.seq), item.payload);
      }
    }
  }
}

inline size_t smartlabEspNowGetPeers(const SmartLabPeer** outList, size_t maxCount) {
  size_t count = 0;
  for (size_t i = 0; i < SL_MAX_PEERS && count < maxCount; ++i) {
    if (slPeers[i].used) {
      outList[count++] = &slPeers[i];
    }
  }
  return count;
}

inline void smartlabEspNowPeersToJson(String& out, const char* selfStatus) {
  out = "";
  out.reserve(768);
  out += "{\"ok\":true,\"self\":{\"mac\":\"";
  out += slSelfMac.str;
  out += "\",\"macBytes\":\"";
  out += slSelfMac.cArray;
  out += "\",\"role\":\"";
  out += smartlabRoleName(slSelfRole);
  out += "\",\"name\":\"";
  slAppendJsonEscaped(out, slSelfName);
  out += "\",\"channel\":";
  out += String(smartlabGetWifiChannel());
  out += ",\"status\":\"";
  slAppendJsonEscaped(out, selfStatus ? selfStatus : "online");
  out += "\"},\"peers\":[";

  bool first = true;
  uint32_t now = millis();
  for (size_t i = 0; i < SL_MAX_PEERS; ++i) {
    if (!slPeers[i].used) continue;
    if (!first) out += ',';
    first = false;
    uint32_t ageSec = (now - slPeers[i].lastSeenMs) / 1000UL;
    bool online = ageSec <= 45UL;
    out += "{\"mac\":\"";
    out += slPeers[i].macStr;
    out += "\",\"macBytes\":\"";
    out += slPeers[i].macArray;
    out += "\",\"role\":\"";
    out += smartlabRoleName(slPeers[i].role);
    out += "\",\"name\":\"";
    slAppendJsonEscaped(out, slPeers[i].name);
    out += "\",\"status\":\"";
    slAppendJsonEscaped(out, slPeers[i].status);
    out += "\",\"ageSec\":";
    out += String(ageSec);
    out += ",\"proto\":";
    out += String(slPeers[i].protocolVersion);
    out += ",\"online\":";
    out += (online ? "true" : "false");
    out += ",\"lastAckMs\":";
    out += String(slPeers[i].lastAckMs);
    out += '}';
  }
  out += "]}";
}

inline bool smartlabHandleMeshCommand(const char* cmd, const char* selfStatus, String& replyOut) {
  if (!cmd) return false;
  if (strcmp(cmd, "mesh:discover") == 0) {
    smartlabEspNowBroadcastDiscoverDual();
    smartlabEspNowPeersToJson(replyOut, selfStatus);
    return true;
  }
  if (strcmp(cmd, "mesh:peers") == 0) {
    smartlabEspNowPeersToJson(replyOut, selfStatus);
    return true;
  }
  if (strncmp(cmd, "mesh:send:", 10) == 0) {
    const char* rest = cmd + 10;
    const char* sep = (strlen(rest) > 18 && rest[17] == ':') ? (rest + 17) : nullptr;
    if (!sep || *(sep + 1) == '\0') {
      replyOut = "{\"ok\":false,\"message\":\"Formato: mesh:send:MAC:cmd\"}";
      return true;
    }
    char macStr[18];
    memcpy(macStr, rest, 17);
    macStr[17] = '\0';
    uint8_t targetMac[6];
    if (!smartlabParseMacString(macStr, targetMac)) {
      replyOut = "{\"ok\":false,\"message\":\"MAC invalido\"}";
      return true;
    }
    bool ok = smartlabEspNowSendCommand(targetMac, sep + 1);
    char json[160];
    snprintf(json, sizeof(json), "{\"ok\":%s,\"target\":\"%s\"}", ok ? "true" : "false", macStr);
    replyOut = json;
    return true;
  }
  return false;
}
