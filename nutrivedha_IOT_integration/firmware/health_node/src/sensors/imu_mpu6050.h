#pragma once
#include <Arduino.h>
#include <Wire.h>
#include "../../config.h"

// Minimal register-level MPU6050 driver at address 0x69 (AD0 = 3V3).
bool imuOk = false;
uint16_t imuSamples = 0;
double imuGSum = 0.0;
double imuDevSum = 0.0;

inline bool imuWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(ADDR_MPU6050);
  Wire.write(reg);
  Wire.write(val);
  return Wire.endTransmission() == 0;
}

inline bool imuBegin() {
  Wire.beginTransmission(ADDR_MPU6050);
  Wire.write(0x75);  // WHO_AM_I
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(ADDR_MPU6050, 1) != 1) return false;
  uint8_t who = Wire.read();
  if (who != 0x68 && who != 0x70) return false;
  imuWrite(0x6B, 0x01);  // wake, PLL with X gyro
  imuWrite(0x1A, 0x03);  // DLPF ~44 Hz
  imuWrite(0x1B, 0x08);  // gyro +/-500 dps
  imuWrite(0x1C, 0x10);  // accel +/-4 g
  delay(50);
  imuOk = true;
  return true;
}

inline bool imuReadAccelG(float& ax, float& ay, float& az) {
  Wire.beginTransmission(ADDR_MPU6050);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(ADDR_MPU6050, 6) != 6) return false;
  int16_t rx = (Wire.read() << 8) | Wire.read();
  int16_t ry = (Wire.read() << 8) | Wire.read();
  int16_t rz = (Wire.read() << 8) | Wire.read();
  const float lsb = 8192.0f;  // +/-4 g range
  ax = rx / lsb;
  ay = ry / lsb;
  az = rz / lsb;
  return true;
}

// Call every IMU_SAMPLE_PERIOD_MS; accumulates mean |a| and mean deviation from 1 g.
inline void imuSample() {
  if (!imuOk) return;
  float ax, ay, az;
  if (!imuReadAccelG(ax, ay, az)) return;
  float g = sqrtf(ax * ax + ay * ay + az * az);
  imuGSum += g;
  imuDevSum += fabsf(g - 1.0f);
  imuSamples++;
}

// Returns mean magnitude (g) and movement index = mean |a - 1g| over the window, then resets.
inline void imuFinishWindow(float& meanG, float& movementIndex) {
  if (imuSamples == 0) { meanG = 0.0f; movementIndex = 0.0f; return; }
  meanG = (float)(imuGSum / imuSamples);
  movementIndex = (float)(imuDevSum / imuSamples);
  imuSamples = 0;
  imuGSum = 0.0;
  imuDevSum = 0.0;
}
