#pragma once
#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include "../../config.h"

// Reference GATT server. Sync-batch chunking over BLE is intentionally simple: the payload is
// split into <=180-byte notification frames; the mobile layer reassembles and applies the same
// /ingest/batch contract (idempotent by reading_id). Hardware/MTU behaviour is PENDING HW VALIDATION.

BLEServer* bleServer = nullptr;
BLECharacteristic* chrVitals = nullptr;
BLECharacteristic* chrStatus = nullptr;
BLECharacteristic* chrSyncBatch = nullptr;
bool bleConnected = false;
bool bleSyncRequested = false;
uint16_t bleMtu = 23;

class ServerCB : public BLEServerCallbacks {
  void onConnect(BLEServer*) override {
    bleConnected = true;
    BLEDevice::setMTU(512);  // request; actual MTU negotiated on mobile side
  }
  void onDisconnect(BLEServer*) override {
    bleConnected = false;
    bleServer->startAdvertising();  // keep advertising for reconnect
  }
};

class SyncCtrlCB : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) override {
    String v = c->getValue();
    v.trim();
    if (v.equalsIgnoreCase("SYNC_START")) bleSyncRequested = true;
    else if (v.equalsIgnoreCase("SYNC_STOP")) bleSyncRequested = false;
  }
};

inline bool bleBegin(const char* serial) {
  BLEDevice::init(String("NutriVedha-") + serial);
  bleServer = BLEDevice::createServer();
  bleServer->setCallbacks(new ServerCB());
  BLEService* svc = bleServer->createService(BLE_SERVICE_UUID);

  BLECharacteristic* ident = svc->createCharacteristic(BLE_CHR_IDENTITY, BLECharacteristic::PROPERTY_READ);
  ident->setValue(String(serial) + "|" + FW_VERSION + "|" + HARDWARE_REV + "|NV-W1");

  chrVitals = svc->createCharacteristic(BLE_CHR_VITALS, BLECharacteristic::PROPERTY_NOTIFY);
  chrVitals->addDescriptor(new BLE2902());

  chrStatus = svc->createCharacteristic(BLE_CHR_STATUS,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  chrStatus->addDescriptor(new BLE2902());
  chrStatus->setValue("status:init");

  BLECharacteristic* ctrl = svc->createCharacteristic(BLE_CHR_SYNC_CTRL, BLECharacteristic::PROPERTY_WRITE);
  ctrl->setCallbacks(new SyncCtrlCB());

  chrSyncBatch = svc->createCharacteristic(BLE_CHR_SYNC_BATCH,
      BLECharacteristic::PROPERTY_NOTIFY | BLECharacteristic::PROPERTY_WRITE);
  chrSyncBatch->addDescriptor(new BLE2902());

  BLECharacteristic* pair = svc->createCharacteristic(BLE_CHR_PAIRING, BLECharacteristic::PROPERTY_READ);
  pair->setValue(String("{\"serial\":\"") + serial + "\",\"pairing_state\":\"see_backend\"}");

  svc->start();
  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(BLE_SERVICE_UUID);
  adv->setScanResponse(true);
  adv->setMinPreferred(0x06);
  adv->setMaxPreferred(0x12);
  BLEDevice::startAdvertising();
  return true;
}

inline void bleNotifyVitals(const char* json) {
  if (!bleConnected || !chrVitals) return;
  chrVitals->setValue((uint8_t*)json, strlen(json));
  chrVitals->notify();
}

inline void bleNotifyStatus(const char* json) {
  if (!bleConnected || !chrStatus) return;
  chrStatus->setValue((uint8_t*)json, strlen(json));
  chrStatus->notify();
}

// Sends a complete sync-batch JSON payload as ordered notifications.
inline uint16_t bleSendBatch(const String& payload) {
  if (!bleConnected || !chrSyncBatch) return 0;
  const size_t chunk = 180;
  uint16_t seq = 0;
  for (size_t i = 0; i < payload.length(); i += chunk) {
    String part = payload.substring(i, min(i + chunk, payload.length()));
    chrSyncBatch->setValue((uint8_t*)part.c_str(), part.length());
    chrSyncBatch->notify();
    seq++;
    delay(15);  // let the BLE stack flush; tune on hardware
  }
  return seq;
}
