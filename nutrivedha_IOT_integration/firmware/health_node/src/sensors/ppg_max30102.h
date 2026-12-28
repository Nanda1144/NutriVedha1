#pragma once
#include <Arduino.h>
#include <Wire.h>
#include <SparkFun_MAX3010x_Sensor_Library.h>
#include "../../config.h"

MAX30105 ppgSensor;
PulseOximeter pox;
bool ppgOk = false;
bool ppgBeatDetected = false;

inline bool ppgBegin() {
  if (!ppgSensor.begin(Wire, I2C_SPEED_FAST)) return false;
  ppgSensor.setup();  // library defaults; tune LED currents on the bench (TC-09/TC-14)
  ppgOk = pox.begin(Wire, I2C_SPEED_FAST);
  return ppgOk;
}

// Call continuously from loop(): PulseOximeter needs frequent updates.
inline void ppgPoll() {
  if (!ppgOk) return;
  int8_t b = pox.update();
  if (b == 1) ppgBeatDetected = true;
}

// Read latest averaged estimate. validity = healthy PPG amplitude and non-zero HR/SpO2.
inline bool ppgRead(int& hrBpm, float& spo2Pct, bool& valid) {
  hrBpm = 0;
  spo2Pct = 0.0f;
  valid = false;
  if (!ppgOk) return false;
  int beat = pox.getHeartRate();
  int sp = pox.getSpO2();
  byte amp = pox.getPulseAmplitudeIR();
  hrBpm = beat;
  spo2Pct = (float)sp;
  valid = (beat > 0 && sp > 0 && amp > 5);
  ppgBeatDetected = false;
  return valid;
}
