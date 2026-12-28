#pragma once
#include <Arduino.h>
#include "../storage/sd_logger.h"
#include "../connectivity/wifi_upload.h"
#include "../connectivity/ble_service.h"

// Sync orchestration: Wi-Fi batch upload is the primary path; BLE chunk notifications are the
// fallback when the phone requests a sync. Both honour the SD checkpoint and server idempotency.
uint32_t lastSyncAttemptMs = 0;
uint32_t lastSyncOkMs = 0;
uint32_t syncBatchesSent = 0;
uint32_t syncRecordsSent = 0;
uint32_t syncFailures = 0;
bool syncWindowOpen = false;

inline void syncBegin() {
  wifiBegin();
  lastSyncAttemptMs = millis() - SYNC_INTERVAL_MS;  // allow an early first attempt
}

inline String makeBatchId() {
  char buf[48];
  snprintf(buf, sizeof(buf), "%s-%lu", DEVICE_SERIAL, (unsigned long)millis());
  return String(buf);
}

// One Wi-Fi batch: returns true when a batch was accepted (or duplicates) and checkpoint advanced.
inline bool syncOneWifiBatch() {
  if (sdPendingCount() == 0) return false;
  if (wifiState != WIFI_CONNECTED) return false;
  String body;
  uint32_t nextOffset, nextLines;
  uint8_t n = sdReadBatch(body, nextOffset, nextLines);
  if (n == 0) return false;
  String payload = String("{\"batch_id\":\"") + makeBatchId() + "\",\"device_serial\":\"" + DEVICE_SERIAL +
                   "\",\"transport\":\"WIFI\",\"readings\":[" + body + "]}";
  int code = httpPostJson("/api/v1/iot/ingest/batch", payload);
  if (code >= 200 && code < 300) {
    sdCommit(nextOffset, nextLines);  // advance only after 2xx
    lastSyncOkMs = millis();
    syncBatchesSent++;
    syncRecordsSent += n;
    return true;
  }
  if (code == 409) {  // whole batch already stored previously -> safe to advance
    sdCommit(nextOffset, nextLines);
    lastSyncOkMs = millis();
    return true;
  }
  syncFailures++;
  wifiBackoff();
  return false;
}

// BLE fallback: called when the phone requests sync and Wi-Fi is unavailable.
inline bool syncOneBleBatch() {
  if (!bleConnected || !bleSyncRequested) return false;
  if (sdPendingCount() == 0) { bleSyncRequested = false; return false; }
  String body;
  uint32_t nextOffset, nextLines;
  uint8_t n = sdReadBatch(body, nextOffset, nextLines, 20, 1200);
  if (n == 0) return false;
  String payload = String("{\"batch_id\":\"") + makeBatchId() + "\",\"device_serial\":\"" + DEVICE_SERIAL +
                   "\",\"transport\":\"BLE\",\"readings\":[" + body + "]}";
  uint16_t frames = bleSendBatch(payload);
  if (frames > 0) {
    // BLE notify is not acknowledged at the application layer; the phone calls back with
    // SYNC_START again after persisting. Reference behaviour advances optimistically; production
    // should wait for a phone ACK characteristic before committing.
    sdCommit(nextOffset, nextLines);
    syncBatchesSent++;
    syncRecordsSent += n;
    return true;
  }
  return false;
}

inline void syncTick() {
  wifiTick();
  if (sdPendingCount() == 0) {
    sdMaybeRotate();
    if (bleConnected) bleSyncRequested = false;
    return;
  }
  bool due = (uint32_t)(millis() - lastSyncAttemptMs) >= SYNC_INTERVAL_MS;
  if (!due && !bleSyncRequested) return;
  if (wifiState == WIFI_CONNECTED) {
    lastSyncAttemptMs = millis();
    for (uint8_t i = 0; i < 3 && sdPendingCount() > 0; i++) {
      if (!syncOneWifiBatch()) break;
    }
  } else if (bleSyncRequested && bleConnected) {
    lastSyncAttemptMs = millis();
    syncOneBleBatch();
  }
}
