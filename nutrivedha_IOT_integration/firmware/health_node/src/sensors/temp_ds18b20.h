#pragma once
#include <Arduino.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include "../../config.h"

OneWire oneWire(PIN_DS18B20);
DallasTemperature ds18b20(&oneWire);
bool tempOk = false;
bool tempPending = false;
uint32_t tempRequestMs = 0;
float tempLastSkin = 0.0f;
float tempLastAmbient = 0.0f;

inline bool tempBegin() {
  ds18b20.begin();
  uint8_t count = ds18b20.getDeviceCount();
  ds18b20.setResolution(12);
  ds18b20.setWaitForConversion(false);  // non-blocking: request, then poll
  tempOk = (count >= 1);
  return tempOk;
}

// Request conversions at most every TEMP_REQUEST_PERIOD_MS; returns true when a new value is ready.
inline bool tempPoll(bool& freshValue) {
  freshValue = false;
  if (!tempOk) return false;
  uint32_t now = millis();
  if (!tempPending) {
    if ((uint32_t)(now - tempRequestMs) >= TEMP_REQUEST_PERIOD_MS || tempRequestMs == 0) {
      ds18b20.requestTemperatures();
      tempPending = true;
      tempRequestMs = now;
    }
    return true;
  }
  if ((uint32_t)(now - tempRequestMs) >= 800) {  // 12-bit conversion <=750 ms
    float c = ds18b20.getTempCByIndex(0);
    tempPending = false;
    if (c > -100.0f && c < 125.0f) {
      // Single DS18B20 in the reference build measures the contact/skin side only.
      // ambient_temp_c is reported as null (NAN) until a second probe is fitted.
      tempLastSkin = c;
      tempLastAmbient = NAN;
      freshValue = true;
    }
  }
  return true;
}
