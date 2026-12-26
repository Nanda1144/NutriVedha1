#include "config.h"
#include "src/util/quality.h"
#include "src/power/battery.h"
#include "src/storage/rtc_ds3231.h"
#include "src/storage/sd_logger.h"
#include "src/sensors/ppg_max30102.h"
#include "src/sensors/imu_mpu6050.h"
#include "src/sensors/temp_ds18b20.h"
#include "src/ui/display_oled.h"
#include "src/connectivity/ble_service.h"
#include "src/connectivity/wifi_upload.h"
#include "src/sync/sync_manager.h"

// NutriVedha health_node - reference firmware, NOT hardware-verified.
// Offline-first loop: sample -> persist to microSD -> notify BLE/OLED -> sync in windows.
// Build with secrets.h present on the build machine (copy secrets.example.h).

uint32_t lastSampleMs = 0;
uint32_t lastDisplayMs = 0;
uint32_t lastBleMs = 0;
uint32_t lastImuMs = 0;
uint32_t lastClockSyncMs = 0;
bool clockSynced = false;

Reading lastReading;
bool haveReading = false;
BatteryState battery;

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println();
  Serial.println("NutriVedha health_node " FW_VERSION " (" HARDWARE_REV ") - reference build");
  Serial.println("NOT VALIDATED: run Section 15 bring-up and TC-01..TC-25 before trusting readings.");

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, I2C_CLOCK_HZ);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_BATTERY_ADC, ADC_11db);
  pinMode(PIN_BATTERY_ADC, INPUT);

  oledBegin();
  oledRender(0, 0, 0, battery, 0, "off", true);

  bool rtcOk = rtcBegin();
  Serial.printf("RTC 0x%02X: %s\n", ADDR_DS3231, rtcOk ? "present" : "FAILED");
  bool sdReady = sdBegin();
  Serial.printf("microSD: %s (pending %lu)\n", sdReady ? "mounted" : "FAILED", (unsigned long)sdPendingCount());
  bool ppgReady = ppgBegin();
  Serial.printf("MAX30102 0x%02X: %s\n", ADDR_MAX30102, ppgReady ? "present" : "FAILED");
  bool imuReady = imuBegin();
  Serial.printf("MPU6050 0x%02X: %s\n", ADDR_MPU6050, imuReady ? "present (WHO_AM_I ok)" : "FAILED");
  bool tempReady = tempBegin();
  Serial.printf("DS18B20 GPIO%d: %s\n", PIN_DS18B20, tempReady ? "present" : "FAILED");

  bleBegin(DEVICE_SERIAL);
  syncBegin();
  battery = readBattery();

  if (!rtcIsValid()) Serial.println("RTC time invalid: waiting for SET_TIME or NTP seed.");
  lastSampleMs = millis() - SAMPLE_PERIOD_MS;  // take a reading on the first loop pass
}

void buildReading(Reading& r) {
  memset(&r, 0, sizeof(r));
  uint32_t nowMs = millis();
  uint32_t epochMs = rtcIsValid() ? rtcNowEpochMs() : (nowMs + 1700000000000UL);
  r.epoch_ms = nowMs;
  makeReadingId(r.reading_id, sizeof(r.reading_id), DEVICE_SERIAL, epochMs);
  rtcNowIso(r.recorded_at, sizeof(r.recorded_at));

  int hr = 0;
  float spo2 = 0.0f;
  bool ppgValid = ppgRead(hr, spo2, r.valid_hr);
  r.heart_rate_bpm = r.valid_hr ? hr : 0;
  r.spo2_pct = r.valid_hr ? spo2 : 0.0f;
  r.valid_spo2 = r.valid_hr;

  float meanG = 0.0f, movement = 0.0f;
  imuFinishWindow(meanG, movement);
  r.accel_mean_g = meanG;
  r.movement_index = movement;
  r.valid_motion = (meanG > 0.0f);

  r.skin_temp_c = tempLastSkin;
  r.ambient_temp_c = NAN;  // single DS18B20 on the contact side in the bench build
  r.valid_temp = (tempLastSkin > 0.0f && tempReady);

  finalizeQuality(r);
}

void publishReading(const Reading& r) {
  char json[384];
  size_t len = readingToJson(r, json, sizeof(json), "BLE");
  if (len == 0 || len >= sizeof(json)) return;

  if (sdAppendRecord(json)) {
    Serial.printf("SD+ %s\n", json);
  } else {
    Serial.println("SD WRITE FAILED - record not persisted; check card");
  }
  if (bleConnected) bleNotifyVitals(json);
}

void publishStatus() {
  if (!bleConnected) return;
  char json[256];
  battery = readBattery();
  snprintf(json, sizeof(json),
           "{\"battery_pct\":%d,\"battery_v\":%.2f,\"queue\":%lu,\"wifi\":\"%s\","
           "\"sensors\":{\"ppg\":\"%s\",\"imu\":\"%s\",\"temp\":\"%s\",\"rtc\":\"%s\",\"sd\":\"%s\"}}",
           battery.percent, battery.volts, (unsigned long)sdPendingCount(), wifiStateName(),
           ppgOk ? "present" : "error", imuOk ? "present" : "error", tempOk ? "present" : "error",
           rtcIsValid() ? "ok" : "invalid", sdOk ? "ok" : "error");
  bleNotifyStatus(json);
}

void loop() {
  uint32_t now = millis();

  // Continuous, non-blocking sensor polling
  ppgPoll();
  if ((uint32_t)(now - lastImuMs) >= IMU_SAMPLE_PERIOD_MS) {
    lastImuMs = now;
    imuSample();
  }
  bool tempFresh = false;
  tempPoll(tempFresh);

  // Once per SAMPLE_PERIOD_MS: assemble, validate, persist and announce a reading
  if ((uint32_t)(now - lastSampleMs) >= SAMPLE_PERIOD_MS) {
    lastSampleMs = now;
    buildReading(lastReading);
    haveReading = true;
    publishReading(lastReading);
  }

  // OLED + button
  oledButtonPoll();
  if ((uint32_t)(now - lastDisplayMs) >= DISPLAY_PERIOD_MS) {
    lastDisplayMs = now;
    battery = readBattery();
    bool stale = !haveReading || !isFresh(now, lastReading.epoch_ms);
    oledRender(haveReading ? lastReading.heart_rate_bpm : 0,
               haveReading ? lastReading.spo2_pct : 0,
               haveReading ? lastReading.skin_temp_c : 0,
               battery, sdPendingCount(), wifiStateName(), stale);
  }

  // BLE status/heartbeat once per second
  if ((uint32_t)(now - lastBleMs) >= BLE_NOTIFY_PERIOD_MS) {
    lastBleMs = now;
    publishStatus();
  }

  // Seed the RTC from NTP once per connection when the RTC looks invalid
  if (wifiState == WIFI_CONNECTED && !clockSynced && (uint32_t)(now - lastClockSyncMs) > 5000UL) {
    lastClockSyncMs = now;
    if (!rtcIsValid() && wifiSyncClock()) {
      clockSynced = true;
      Serial.println("RTC seeded from NTP");
    }
  }

  // Network sync in windows; never blocks sampling for longer than HTTP timeouts inside a batch
  syncTick();
  delay(2);
}
