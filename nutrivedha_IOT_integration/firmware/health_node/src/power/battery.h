#pragma once
#include <Arduino.h>
#include "../../config.h"

struct BatteryState {
  float volts = 0.0f;
  int percent = 0;
  bool ok = false;
};

// 100k/100k divider -> Vsense = Vbat / 2 on GPIO34 (ADC1, usable with Wi-Fi).
inline BatteryState readBattery(uint8_t samples = 16) {
  BatteryState b;
  uint32_t acc = 0;
  for (uint8_t i = 0; i < samples; i++) {
    acc += analogRead(PIN_BATTERY_ADC);
    delay(2);
  }
  float raw = (float)acc / samples;
  // Calibrated reference/attenuation are nominal; verify against DMM in TC-11.
  float pin = raw * (3.3f / 4095.0f) * 2.0f;
  b.volts = pin;
  // Protected 18650: 3.20 V empty .. 4.20 V full, linear approximation for display only.
  float pct = (pin - 3.20f) / (4.20f - 3.20f) * 100.0f;
  if (pct < 0.0f) pct = 0.0f;
  if (pct > 100.0f) pct = 100.0f;
  b.percent = (int)(pct + 0.5f);
  b.ok = (pin > 2.80f && pin < 4.45f);
  return b;
}
