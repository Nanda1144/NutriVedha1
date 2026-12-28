#pragma once
#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <time.h>
#include "../../config.h"

#if __has_include("../../secrets.h")
#include "../../secrets.h"
#else
#include "../../secrets.example.h"
#endif

enum WifiState { WIFI_OFF = 0, WIFI_CONNECTING, WIFI_CONNECTED, WIFI_BACKOFF };
WifiState wifiState = WIFI_OFF;
uint32_t wifiBackoffMs = SYNC_RETRY_BASE_MS;
uint32_t wifiLastAttemptMs = 0;
uint32_t wifiEvents = 0;

inline const char* wifiStateName() {
  switch (wifiState) {
    case WIFI_CONNECTED: return "connected";
    case WIFI_CONNECTING: return "connecting";
    case WIFI_BACKOFF: return "backoff";
    default: return "off";
  }
}

inline void wifiBegin() {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.setSleep(false);                // lower latency during short sync windows (measurable power trade-off)
  WiFi.persistent(false);
  wifiState = WIFI_OFF;
  wifiLastAttemptMs = millis();
}

inline void wifiTick() {
  uint32_t now = millis();
  if (wifiState == WIFI_CONNECTED) {
    if (WiFi.status() != WL_CONNECTED) { wifiState = WIFI_OFF; }  // reconnect via backoff
    return;
  }
  if (wifiState == WIFI_CONNECTING) {
    if (WiFi.status() == WL_CONNECTED) {
      wifiState = WIFI_CONNECTED;
      wifiBackoffMs = SYNC_RETRY_BASE_MS;
      return;
    }
    if ((uint32_t)(now - wifiLastAttemptMs) > WIFI_CONNECT_TIMEOUT_MS) {
      WiFi.disconnect();
      wifiState = WIFI_BACKOFF;
      wifiLastAttemptMs = now;
      wifiBackoffMs = min(wifiBackoffMs * 2, (uint32_t)SYNC_RETRY_MAX_MS);
    }
    return;
  }
  if (wifiState == WIFI_BACKOFF) {
    if ((uint32_t)(now - wifiLastAttemptMs) >= wifiBackoffMs) wifiState = WIFI_OFF;
    return;
  }
  // OFF: only start a connection attempt inside a sync window.
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  wifiState = WIFI_CONNECTING;
  wifiLastAttemptMs = now;
}

// Seeds the DS3231 from NTP after Wi-Fi connect (only if caller asks; never blocks sampling for >2 s here).
inline bool wifiSyncClock(uint32_t timeoutMs = 1500) {
  if (wifiState != WIFI_CONNECTED) return false;
  configTime(TZ_OFFSET_SEC, DST_OFFSET_SEC, NTP_SERVER_1, NTP_SERVER_2);
  uint32_t start = millis();
  struct tm t;
  while ((uint32_t)(millis() - start) < timeoutMs) {
    if (getLocalTime(&t, 50)) return true;
  }
  return false;
}

// POST a JSON body; returns HTTP status or a negative error code (-1 connect, -2 timeout).
inline int httpPostJson(const char* path, const String& body) {
  if (wifiState != WIFI_CONNECTED) return -1;
  HTTPClient http;
  String url = String(API_BASE_URL) + path;
  http.setConnectTimeout(HTTP_CONNECT_TIMEOUT_MS);
  http.setTimeout(HTTP_REQUEST_TIMEOUT_MS);
  if (!http.begin(url)) return -1;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + IOT_DEVICE_TOKEN);
  http.addHeader("X-Device-Id", DEVICE_ID);
  http.addHeader("X-Firmware", FW_VERSION);
  int code = http.POST((uint8_t*)body.c_str(), body.length());
  if (code > 0) {
    // Drain small response body for debugging; never log tokens or health payloads in production.
    String resp = http.getString();
    if (code < 200 || code >= 300) Serial.printf("POST %s -> %d %s\n", path, code, resp.c_str());
  }
  http.end();
  return code;
}

inline void wifiBackoff() {
  wifiState = WIFI_BACKOFF;
  wifiLastAttemptMs = millis();
  wifiBackoffMs = min(wifiBackoffMs * 2, (uint32_t)SYNC_RETRY_MAX_MS);
}
