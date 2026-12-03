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
  SL_ROLE_SCANNER = 4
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

struct __attribute__((packed)) SmartLabEspNowPacket {
  uint8_t magic[2];
  uint8_t version;
  uint8_t type;
  uint8_t role;
  uint8_t channel;
  char nodeName[20];
  char payload[128];
};

struct SmartLabPeer {
  bool used;
  uint8_t mac[6];
  char macStr[18];
  char macArray[40];
  uint8_t role;
  char name[20];
  char status[96];
  uint32_t lastSeenMs;
};

typedef void (*SmartLabEspNowCmdCallback)(const char* cmd, char* replyOut, size_t replySize);
typedef void (*SmartLabEspNowStatusProvider)(char* statusOut, size_t statusSize);

constexpr size_t SL_MAX_PEERS = 8;
constexpr size_t SL_RX_QUEUE_CAP = 4;
constexpr uint8_t SL_BROADCAST_MAC[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

struct SmartLabQueuedRx {
  uint8_t mac[6];
  SmartLabEspNowPacket pkt;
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

inline void slUpsertPeer(const uint8_t mac[6], uint8_t role, const char* name, const char* status) {
  int freeIdx = -1;
  int oldestIdx = 0;
  uint32_t oldestMs = slPeers[0].lastSeenMs;

  for (size_t i = 0; i < SL_MAX_PEERS; ++i) {
    if (slPeers[i].used && memcmp(slPeers[i].mac, mac, 6) == 0) {
      slPeers[i].role = role;
      snprintf(slPeers[i].name, sizeof(slPeers[i].name), "%s", name ? name : "");
      if (status && status[0] != '\0') {
        snprintf(slPeers[i].status, sizeof(slPeers[i].status), "%s", status);
      }
      slPeers[i].lastSeenMs = millis();
      return;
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
  slPeers[slot].used = true;
  memcpy(slPeers[slot].mac, mac, 6);
  smartlabFormatMac(mac, slPeers[slot].macStr, sizeof(slPeers[slot].macStr),
                    slPeers[slot].macArray, sizeof(slPeers[slot].macArray));
  slPeers[slot].role = role;
  snprintf(slPeers[slot].name, sizeof(slPeers[slot].name), "%s", name ? name : "");
  snprintf(slPeers[slot].status, sizeof(slPeers[slot].status), "%s", status ? status : "");
  slPeers[slot].lastSeenMs = millis();
}

inline void onEspNowRecv(const uint8_t* mac, const uint8_t* data, int len) {
  if (!mac || !data || len != static_cast<int>(sizeof(SmartLabEspNowPacket))) {
    return;
  }
  SmartLabEspNowPacket incoming;
  memcpy(&incoming, data, sizeof(incoming));
  if (incoming.magic[0] != 'S' || incoming.magic[1] != 'L' || incoming.version != 1) {
    return;
  }
  incoming.nodeName[sizeof(incoming.nodeName) - 1] = '\0';
  incoming.payload[sizeof(incoming.payload) - 1] = '\0';

  portENTER_CRITICAL(&slEspNowMux);
  if (slRxCount < SL_RX_QUEUE_CAP) {
    memcpy(slRxQueue[slRxTail].mac, mac, 6);
    slRxQueue[slRxTail].pkt = incoming;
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

inline bool slEspNowSendPacket(const uint8_t targetMac[6], SmartLabPacketType type, const char* payload) {
  if (!slEspNowReady || !targetMac) return false;
  if (!smartlabEspNowEnsurePeer(targetMac)) return false;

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

inline bool smartlabEspNowBroadcastDiscover() {
  return slEspNowSendPacket(SL_BROADCAST_MAC, SL_PKT_DISCOVER, "discover");
}

inline bool smartlabEspNowBroadcastAnnounce(const char* status) {
  return slEspNowSendPacket(SL_BROADCAST_MAC, SL_PKT_ANNOUNCE, status ? status : "online");
}

inline bool smartlabEspNowSendCommand(const uint8_t targetMac[6], const char* cmd) {
  return slEspNowSendPacket(targetMac, SL_PKT_CMD, cmd);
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

    if (item.pkt.type == SL_PKT_DISCOVER) {
      slUpsertPeer(item.mac, item.pkt.role, item.pkt.nodeName, "discover");
      char statusBuf[96] = "online";
      if (statusProvider) {
        statusProvider(statusBuf, sizeof(statusBuf));
      }
      slEspNowSendPacket(item.mac, SL_PKT_ANNOUNCE, statusBuf);
    } else if (item.pkt.type == SL_PKT_ANNOUNCE) {
      slUpsertPeer(item.mac, item.pkt.role, item.pkt.nodeName, item.pkt.payload);
      if (Serial) {
        char macStr[18];
        smartlabFormatMac(item.mac, macStr, sizeof(macStr), nullptr, 0);
        Serial.printf("[ESPNOW] Peer ativo: %s | %s (%s) | %s\n",
                      macStr, item.pkt.nodeName, smartlabRoleName(item.pkt.role), item.pkt.payload);
      }
    } else if (item.pkt.type == SL_PKT_CMD) {
      slUpsertPeer(item.mac, item.pkt.role, item.pkt.nodeName, nullptr);
      char replyBuf[128] = "{\"ok\":false,\"message\":\"Sem handler\"}";
      if (cmdCallback) {
        cmdCallback(item.pkt.payload, replyBuf, sizeof(replyBuf));
      }
      slEspNowSendPacket(item.mac, SL_PKT_ACK, replyBuf);
    } else if (item.pkt.type == SL_PKT_ACK) {
      slUpsertPeer(item.mac, item.pkt.role, item.pkt.nodeName, item.pkt.payload);
      if (Serial) {
        char macStr[18];
        smartlabFormatMac(item.mac, macStr, sizeof(macStr), nullptr, 0);
        Serial.printf("[ESPNOW] ACK de %s (%s): %s\n",
                      macStr, item.pkt.nodeName, item.pkt.payload);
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
  out.reserve(512);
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
    out += '}';
  }
  out += "]}";
}

inline bool smartlabHandleMeshCommand(const char* cmd, const char* selfStatus, String& replyOut) {
  if (!cmd) return false;
  if (strcmp(cmd, "mesh:discover") == 0) {
    smartlabEspNowBroadcastDiscover();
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
