// Utilitario SmartLab para leitura de MAC Address e descoberta/comunicacao ESP-NOW
// Compativel com ESP32 padrao (espnow_mac) e ESP32-C3 Super Mini (espnow_mac_c3).

#include <Arduino.h>
#include <WiFi.h>
#include <esp_wifi.h>
#include "smartlab_espnow.h"

static SmartLabMacInfo localMac;

static void printLocalMac() {
  smartlabReadLocalMac(localMac);
  Serial.println();
  Serial.println("=== SmartLab MAC Address ===");
  Serial.printf("MAC STA      : %s\n", localMac.str);
  Serial.printf("MAC C-Array  : %s\n", localMac.cArray);
  Serial.printf("Canal Wi-Fi  : %u\n", smartlabGetWifiChannel());
}

static void printPeers() {
  const SmartLabPeer* peers[SL_MAX_PEERS];
  size_t count = smartlabEspNowGetPeers(peers, SL_MAX_PEERS);
  Serial.printf("\n=== Peers ESP-NOW encontrados (%u) ===\n", static_cast<unsigned>(count));
  if (count == 0) {
    Serial.println("Nenhum peer respondeu ainda. Digite 'd' para buscar novamente.");
    return;
  }
  uint32_t now = millis();
  for (size_t i = 0; i < count; ++i) {
    uint32_t ageSec = (now - peers[i]->lastSeenMs) / 1000UL;
    Serial.printf("[%u] %s | %s | role=%s | nome=%s | %lus atras | status=%s\n",
                  static_cast<unsigned>(i + 1),
                  peers[i]->macStr,
                  peers[i]->macArray,
                  smartlabRoleName(peers[i]->role),
                  peers[i]->name,
                  static_cast<unsigned long>(ageSec),
                  peers[i]->status);
  }
}

static void onScannerCmd(const char* cmd, char* replyOut, size_t replySize) {
  if (strcmp(cmd, "mac") == 0 || strcmp(cmd, "status") == 0) {
    snprintf(replyOut, replySize, "{\"ok\":true,\"role\":\"scanner\",\"mac\":\"%s\"}", localMac.str);
    return;
  }
  snprintf(replyOut, replySize, "{\"ok\":true,\"role\":\"scanner\",\"echo\":\"%s\"}", cmd);
}

static void onScannerStatus(char* statusOut, size_t statusSize) {
  snprintf(statusOut, statusSize, "scanner:%s", localMac.str);
}

static void handleSerialLine(const char* line) {
  if (!line || line[0] == '\0') return;

  if (strcmp(line, "m") == 0 || strcmp(line, "mac") == 0) {
    printLocalMac();
    return;
  }
  if (strcmp(line, "d") == 0 || strcmp(line, "discover") == 0) {
    Serial.println("[ESPNOW] Enviando broadcast de descoberta...");
    smartlabEspNowBroadcastDiscover();
    return;
  }
  if (strcmp(line, "p") == 0 || strcmp(line, "peers") == 0) {
    printPeers();
    return;
  }
  if (strncmp(line, "s ", 2) == 0) {
    const char* rest = line + 2;
    const char* space = strchr(rest, ' ');
    if (!space || space == rest || *(space + 1) == '\0') {
      Serial.println("Uso: s AA:BB:CC:DD:EE:FF <comando>");
      return;
    }
    char macBuf[20];
    size_t macLen = static_cast<size_t>(space - rest);
    if (macLen >= sizeof(macBuf)) {
      Serial.println("MAC invalido.");
      return;
    }
    memcpy(macBuf, rest, macLen);
    macBuf[macLen] = '\0';

    uint8_t targetMac[6];
    if (!smartlabParseMacString(macBuf, targetMac)) {
      Serial.println("Formato de MAC invalido. Exemplo: s AA:BB:CC:DD:EE:FF toggle");
      return;
    }
    const char* cmd = space + 1;
    bool ok = smartlabEspNowSendCommand(targetMac, cmd);
    Serial.printf("[ESPNOW] Envio para %s (%s): %s\n", macBuf, cmd, ok ? "OK" : "FALHOU");
    return;
  }

  if (strncmp(line, "c ", 2) == 0) {
    int ch = atoi(line + 2);
    if (ch < 1 || ch > 13) {
      Serial.println("Canal invalido. Use c <1-13>.");
      return;
    }
    esp_wifi_set_channel(static_cast<uint8_t>(ch), WIFI_SECOND_CHAN_NONE);
    Serial.printf("[WIFI] Canal ajustado para %u.\n", smartlabGetWifiChannel());
    return;
  }

  Serial.println("Comandos: m (MAC) | d (descobrir) | p (peers) | c <1-13> (canal) | s AA:BB:CC:DD:EE:FF <cmd>");
}

void setup() {
  Serial.begin(115200);
  uint32_t waitStart = millis();
  while (!Serial && (millis() - waitStart < 3000)) {
    delay(10);
  }
  delay(200);

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  esp_wifi_set_channel(1, WIFI_SECOND_CHAN_NONE);

  printLocalMac();
  smartlabEspNowInit(SL_ROLE_SCANNER, "SmartLab-Scanner");
  smartlabEspNowBroadcastDiscover();
  Serial.println("Comandos: m (MAC) | d (descobrir) | p (peers) | c <1-13> (canal) | s AA:BB:CC:DD:EE:FF <cmd>");
}

void loop() {
  smartlabEspNowPoll(onScannerCmd, onScannerStatus);

  static char serialBuf[160];
  static size_t serialLen = 0;
  while (Serial.available() > 0) {
    char c = static_cast<char>(Serial.read());
    if (c == '\r' || c == '\n') {
      if (serialLen > 0) {
        serialBuf[serialLen] = '\0';
        handleSerialLine(serialBuf);
        serialLen = 0;
      }
    } else if (serialLen < sizeof(serialBuf) - 1) {
      serialBuf[serialLen++] = c;
    }
  }

  static uint32_t lastDiscoverMs = 0;
  if (millis() - lastDiscoverMs >= 5000) {
    lastDiscoverMs = millis();
    smartlabEspNowBroadcastDiscover();
  }
}
