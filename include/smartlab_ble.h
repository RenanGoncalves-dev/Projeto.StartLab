#pragma once

#include <Arduino.h>
#include <BLE2902.h>
#include <BLEAdvertising.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <esp_bt.h>
#include <cstring>
#include <string>

constexpr char SMARTLAB_BLE_SERVICE_UUID[] = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
constexpr char SMARTLAB_BLE_RX_CHAR_UUID[] = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
constexpr char SMARTLAB_BLE_TX_CHAR_UUID[] = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

typedef void (*SmartLabBleCmdHandler)(const char* cmd, String& replyOut);

constexpr size_t SL_BLE_QUEUE_CAP = 4;
constexpr size_t SL_BLE_CMD_MAX = 160;

static BLEServer* slBleServer = nullptr;
static BLECharacteristic* slBleTxChar = nullptr;
static BLEAdvertisementData slBleAdvData;
static BLEAdvertisementData slBleScanRspData;
static bool slBleHasAdvConfig = false;
static volatile bool slBleClientConnected = false;
static volatile bool slBleNeedRestartAdv = false;
static volatile uint32_t slBleDisconnectMs = 0;

static char slBleCmdQueue[SL_BLE_QUEUE_CAP][SL_BLE_CMD_MAX] = {};
static volatile size_t slBleHead = 0;
static volatile size_t slBleTail = 0;
static volatile size_t slBleCount = 0;
static portMUX_TYPE slBleMux = portMUX_INITIALIZER_UNLOCKED;

class SmartLabBleServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* pServer) override {
    (void)pServer;
    slBleClientConnected = true;
  }

  void onDisconnect(BLEServer* pServer) override {
    (void)pServer;
    slBleClientConnected = false;
    slBleDisconnectMs = millis();
    slBleNeedRestartAdv = true;
  }
};

class SmartLabBleRxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* pCharacteristic) override {
    std::string rxValue = pCharacteristic->getValue();
    if (rxValue.empty()) return;

    size_t copyLen = rxValue.size();
    if (copyLen >= SL_BLE_CMD_MAX) {
      copyLen = SL_BLE_CMD_MAX - 1;
    }

    portENTER_CRITICAL(&slBleMux);
    if (slBleCount < SL_BLE_QUEUE_CAP) {
      memcpy(slBleCmdQueue[slBleTail], rxValue.data(), copyLen);
      slBleCmdQueue[slBleTail][copyLen] = '\0';
      slBleTail = (slBleTail + 1) % SL_BLE_QUEUE_CAP;
      slBleCount++;
    }
    portEXIT_CRITICAL(&slBleMux);
  }
};

static SmartLabBleServerCallbacks slBleServerCallbacks;
static SmartLabBleRxCallbacks slBleRxCallbacks;

inline void smartlabBleInit(const char* deviceName) {
  const char* advName = deviceName ? deviceName : "SmartLab-Node";

#if defined(CONFIG_IDF_TARGET_ESP32)
  if (esp_bt_controller_get_status() == ESP_BT_CONTROLLER_STATUS_IDLE) {
    esp_bt_controller_mem_release(ESP_BT_MODE_CLASSIC_BT);
  }
#endif

  BLEDevice::init(advName);
  BLEDevice::setMTU(517);
  BLEDevice::setPower(ESP_PWR_LVL_P9, ESP_BLE_PWR_TYPE_ADV);
  BLEDevice::setPower(ESP_PWR_LVL_P9, ESP_BLE_PWR_TYPE_DEFAULT);

  slBleServer = BLEDevice::createServer();
  slBleServer->setCallbacks(&slBleServerCallbacks);

  BLEService* service = slBleServer->createService(SMARTLAB_BLE_SERVICE_UUID);

  slBleTxChar = service->createCharacteristic(
      SMARTLAB_BLE_TX_CHAR_UUID,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  slBleTxChar->addDescriptor(new BLE2902());
  slBleTxChar->setValue("{\"ok\":true,\"ready\":true}");

  BLECharacteristic* rxChar = service->createCharacteristic(
      SMARTLAB_BLE_RX_CHAR_UUID,
      BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rxChar->setCallbacks(&slBleRxCallbacks);

  service->start();

  // Nome completo no pacote primario (<= 21B) e Service UUID 128-bit na Scan Response (18B)
  slBleAdvData = BLEAdvertisementData();
  slBleAdvData.setFlags(ESP_BLE_ADV_FLAG_GEN_DISC | ESP_BLE_ADV_FLAG_BREDR_NOT_SPT);
  slBleAdvData.setName(advName);

  slBleScanRspData = BLEAdvertisementData();
  slBleScanRspData.setCompleteServices(BLEUUID(SMARTLAB_BLE_SERVICE_UUID));
  slBleHasAdvConfig = true;

  BLEAdvertising* advertising = BLEDevice::getAdvertising();
  advertising->setAdvertisementType(ADV_TYPE_IND);
  advertising->setMinInterval(0x40);
  advertising->setMaxInterval(0x80);
  advertising->setAdvertisementData(slBleAdvData);
  delay(100);
  advertising->setScanResponseData(slBleScanRspData);
  delay(100);
  advertising->start();

  if (Serial) {
    Serial.printf("[BLE] GATT ativo: %s | MAC %s | adv=%uB scanRsp=%uB\n",
                  advName,
                  BLEDevice::getAddress().toString().c_str(),
                  static_cast<unsigned>(slBleAdvData.getPayload().length()),
                  static_cast<unsigned>(slBleScanRspData.getPayload().length()));
  }
}

inline void smartlabBleRestartAdvertising() {
  if (!slBleClientConnected) {
    BLEAdvertising* adv = BLEDevice::getAdvertising();
    adv->stop();
    delay(50);
    if (slBleHasAdvConfig) {
      adv->setAdvertisementData(slBleAdvData);
      delay(50);
      adv->setScanResponseData(slBleScanRspData);
      delay(50);
    }
    adv->start();
    if (Serial) {
      Serial.println("[BLE] Advertising rearmado.");
    }
  }
}

inline void smartlabBleNotify(const char* payload, size_t len) {
  if (!slBleTxChar || !payload) return;
  if (!slBleClientConnected) {
    slBleTxChar->setValue(reinterpret_cast<uint8_t*>(const_cast<char*>(payload)), len);
    return;
  }

  // Envia em fatias seguras para qualquer MTU e delimita o fim do JSON com '\n'
  constexpr size_t CHUNK_SIZE = 180;
  size_t offset = 0;
  while (offset < len) {
    size_t partLen = len - offset;
    if (partLen > CHUNK_SIZE) {
      partLen = CHUNK_SIZE;
    }
    slBleTxChar->setValue(reinterpret_cast<uint8_t*>(const_cast<char*>(payload + offset)), partLen);
    slBleTxChar->notify();
    offset += partLen;
    if (offset < len) {
      delay(8);
    }
  }
  uint8_t nl = '\n';
  slBleTxChar->setValue(&nl, 1);
  slBleTxChar->notify();
}

inline void smartlabBlePoll(SmartLabBleCmdHandler handler) {
  if (slBleNeedRestartAdv && (millis() - slBleDisconnectMs >= 150UL)) {
    slBleNeedRestartAdv = false;
    smartlabBleRestartAdvertising();
  }

  static String replyBuf;
  static bool replyReserved = false;
  if (!replyReserved) {
    replyBuf.reserve(512);
    replyReserved = true;
  }

  char cmd[SL_BLE_CMD_MAX];
  while (true) {
    bool hasCmd = false;
    portENTER_CRITICAL(&slBleMux);
    if (slBleCount > 0) {
      memcpy(cmd, slBleCmdQueue[slBleHead], SL_BLE_CMD_MAX);
      slBleHead = (slBleHead + 1) % SL_BLE_QUEUE_CAP;
      slBleCount--;
      hasCmd = true;
    }
    portEXIT_CRITICAL(&slBleMux);

    if (!hasCmd) break;

    size_t len = strlen(cmd);
    while (len > 0 && (cmd[len - 1] == '\r' || cmd[len - 1] == '\n' || cmd[len - 1] == ' ')) {
      cmd[--len] = '\0';
    }
    if (len == 0) continue;

    replyBuf = "";
    if (handler) {
      handler(cmd, replyBuf);
    } else {
      replyBuf = "{\"ok\":false,\"message\":\"Sem handler BLE\"}";
    }
    smartlabBleNotify(replyBuf.c_str(), replyBuf.length());
  }
}
