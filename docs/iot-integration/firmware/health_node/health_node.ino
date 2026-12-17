// =============================================================================
// NutriVedha Health Node - ESP32 firmware (reference sketch)
// -----------------------------------------------------------------------------
// Reads MAX30102 (HR/SpO2), MPU6050 (motion), DS18B20 (temperature) and an
// optional battery divider, then posts a validated JSON payload over HTTPS to
// the IoT microservice every SEND_INTERVAL_MS.
//
// Design rules:
//   * Never fabricate values. Invalid measurements are sent as null with a
//     quality flag set to false.
//   * readingId is stable per sample, so the backend can de-duplicate.
//   * Failed uploads are kept in a small RAM queue and retried.
//
// Board: ESP32 DevKit V1 (30-pin), Arduino IDE 2.x, ESP32 core 2.x/3.x.
// Libraries (Library Manager):
//   - SparkFun MAX3010x Pulse and Proximity Sensor Library
//   - Adafruit MPU6050 + Adafruit Unified Sensor
//   - OneWire + DallasTemperature
//   - U8g2
//   - ArduinoJson (v7)
// =============================================================================

#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <time.h>
#include <math.h>
#include <esp_system.h>

#include "MAX30105.h"
#include "heartRate.h"
#include "spo2_algorithm.h"

#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

#include <OneWire.h>
#include <DallasTemperature.h>

#include <U8g2lib.h>

#if __has_include("secrets.h")
  #include "secrets.h"
#else
  #include "secrets.example.h"
#endif

// -----------------------------------------------------------------------------
// Pin map (must match 01-hardware-design.md section 12)
// -----------------------------------------------------------------------------
#define I2C_SDA 21
#define I2C_SCL 22
#define ONE_WIRE_BUS 4
#define BUTTON_PIN 27
#define BATTERY_ADC_PIN 34

// -----------------------------------------------------------------------------
// Timing / sizing
// -----------------------------------------------------------------------------
#define PPG_SAMPLE_INTERVAL_MS 10      // 100 Hz target
#define COMPUTE_INTERVAL_MS 10000      // recompute vitals every 10 s
#define SEND_INTERVAL_MS 15000         // upload every 15 s
#define MOTION_SAMPLE_INTERVAL_MS 20   // 50 Hz motion
#define TEMP_INTERVAL_MS 5000          // DS18B20 conversion every 5 s
#define DISPLAY_INTERVAL_MS 300
#define BATTERY_INTERVAL_MS 2000
#define WIFI_RETRY_MS 10000

#define RING_SIZE 512
#define WINDOW_SAMPLES 100
#define QUEUE_MAX 20
#define FINGER_IR_THRESHOLD 50000UL

// -----------------------------------------------------------------------------
// Globals
// -----------------------------------------------------------------------------
MAX30105 particleSensor;
Adafruit_MPU6050 mpu;
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature tempSensors(&oneWire);
U8G2_SSD1306_128X64_NONAME_F_HW_I2C display(U8G2_R0, U8X8_PIN_NONE);

bool ppgReady = false;
bool mpuReady = false;
bool tempReady = false;
bool oledReady = false;
bool wifiReady = false;

uint32_t irRing[RING_SIZE];
uint32_t redRing[RING_SIZE];
uint16_t ringHead = 0;
uint16_t ringCount = 0;

uint32_t redWindow[WINDOW_SAMPLES];
uint32_t irWindow[WINDOW_SAMPLES];

float bpmEma = NAN;
uint32_t lastBeatMs = 0;
uint32_t lastIrValue = 0;
bool fingerPresent = false;

float hrBpm = NAN;
float spo2Pct = NAN;
bool hrValid = false;
bool spo2Valid = false;

float skinTempC = NAN;
bool tempValid = false;
bool tempConversionPending = false;
uint32_t tempRequestMs = 0;
uint32_t lastTempRequestMs = 0;

float batteryV = NAN;
int batteryPct = -1;
uint32_t lastBatteryMs = 0;

double motionSum = 0.0;
double motionSumSq = 0.0;
uint32_t motionCount = 0;
float accelMean = NAN;
float movementIndex = NAN;

uint32_t bootId = 0;
uint32_t sequence = 0;

uint32_t lastPpgMs = 0;
uint32_t lastComputeMs = 0;
uint32_t lastSendMs = 0;
uint32_t lastMotionMs = 0;
uint32_t lastDisplayMs = 0;
uint32_t lastWifiAttemptMs = 0;

uint8_t displayPage = 0;
bool lastButtonReading = HIGH;
uint32_t lastButtonChangeMs = 0;

String ramQueue[QUEUE_MAX];
uint16_t queueCount = 0;

// -----------------------------------------------------------------------------
// Small helpers
// -----------------------------------------------------------------------------
bool timeSynced() {
  return time(nullptr) > 1600000000;
}

String isoNow() {
  if (!timeSynced()) return String();
  time_t now = time(nullptr);
  struct tm tmNow;
  gmtime_r(&now, &tmNow);
  char buf[25];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &tmNow);
  return String(buf);
}

float round1(float v) {
  return roundf(v * 10.0f) / 10.0f;
}

void enqueue(const String& payload) {
  if (queueCount < QUEUE_MAX) {
    ramQueue[queueCount++] = payload;
    return;
  }
  for (uint16_t i = 1; i < QUEUE_MAX; i++) {
    ramQueue[i - 1] = ramQueue[i];
  }
  ramQueue[QUEUE_MAX - 1] = payload;
  Serial.println("[queue] full, dropped oldest sample");
}

void removeOldest() {
  if (queueCount == 0) return;
  for (uint16_t i = 1; i < queueCount; i++) {
    ramQueue[i - 1] = ramQueue[i];
  }
  queueCount--;
}

// -----------------------------------------------------------------------------
// Sensor setup
// -----------------------------------------------------------------------------
void setupPpg() {
  if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("[ppg] MAX30102 not found");
    ppgReady = false;
    return;
  }
  byte ledBrightness = 60;
  byte sampleAverage = 4;
  byte ledMode = 2;        // red + IR
  int sampleRate = 400;    // effective 100 Hz after 4x averaging
  int pulseWidth = 411;
  int adcRange = 4096;
  particleSensor.setup(ledBrightness, sampleAverage, ledMode, sampleRate, pulseWidth, adcRange);
  ppgReady = true;
  Serial.println("[ppg] MAX30102 ready");
}

void setupMpu() {
  if (!mpu.begin()) {
    Serial.println("[mpu] MPU6050 not found");
    mpuReady = false;
    return;
  }
  mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
  mpu.setGyroRange(MPU6050_RANGE_500_DEG);
  mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);
  mpuReady = true;
  Serial.println("[mpu] MPU6050 ready");
}

void setupTemp() {
  tempSensors.begin();
  tempSensors.setWaitForConversion(false);
  tempReady = tempSensors.getDeviceCount() > 0;
  Serial.printf("[temp] DS18B20 devices: %d\n", tempSensors.getDeviceCount());
}

void setupDisplay() {
  oledReady = display.begin();
  if (oledReady) {
    display.setPowerSave(0);
    Serial.println("[oled] SSD1306 ready");
  } else {
    Serial.println("[oled] SSD1306 not found");
  }
}

// -----------------------------------------------------------------------------
// Wi-Fi
// -----------------------------------------------------------------------------
void startWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("[wifi] connecting to %s\n", WIFI_SSID);
}

void maintainWifi(uint32_t now) {
  if (WiFi.status() == WL_CONNECTED) {
    if (!wifiReady) {
      wifiReady = true;
      configTime(0, 0, "pool.ntp.org", "time.nist.gov");
      Serial.print("[wifi] connected, IP ");
      Serial.println(WiFi.localIP());
    }
    return;
  }
  wifiReady = false;
  if (now - lastWifiAttemptMs >= WIFI_RETRY_MS) {
    lastWifiAttemptMs = now;
    Serial.println("[wifi] reconnecting...");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  }
}

// -----------------------------------------------------------------------------
// PPG sampling and beat detection
// -----------------------------------------------------------------------------
void pushSample(uint32_t red, uint32_t ir) {
  irRing[ringHead] = ir;
  redRing[ringHead] = red;
  ringHead = (ringHead + 1) % RING_SIZE;
  if (ringCount < RING_SIZE) ringCount++;

  lastIrValue = ir;
  fingerPresent = (ir > FINGER_IR_THRESHOLD);

  if (checkForBeat((int32_t)ir)) {
    uint32_t now = millis();
    uint32_t delta = now - lastBeatMs;
    lastBeatMs = now;
    if (delta > 300 && delta < 2000) {
      float instant = 60000.0f / (float)delta;
      if (isnan(bpmEma)) {
        bpmEma = instant;
      } else {
        bpmEma = 0.8f * bpmEma + 0.2f * instant;
      }
    }
  }
}

void drainPpg() {
  if (!ppgReady) return;
  particleSensor.check();
  while (particleSensor.available()) {
    uint32_t red = particleSensor.getFIFORed();
    uint32_t ir = particleSensor.getFIFOIR();
    particleSensor.nextSample();
    pushSample(red, ir);
  }
}

void fillWindow() {
  int start = ((int)ringHead - WINDOW_SAMPLES + RING_SIZE) % RING_SIZE;
  for (int i = 0; i < WINDOW_SAMPLES; i++) {
    int idx = (start + i) % RING_SIZE;
    redWindow[i] = redRing[idx];
    irWindow[i] = irRing[idx];
  }
}

// -----------------------------------------------------------------------------
// Motion
// -----------------------------------------------------------------------------
void updateMotion() {
  if (!mpuReady) return;
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  float mag = sqrtf(a.acceleration.x * a.acceleration.x +
                    a.acceleration.y * a.acceleration.y +
                    a.acceleration.z * a.acceleration.z);
  motionSum += mag;
  motionSumSq += (double)mag * (double)mag;
  motionCount++;
}

void finaliseMotion() {
  if (motionCount < 2) {
    accelMean = NAN;
    movementIndex = NAN;
  } else {
    double mean = motionSum / motionCount;
    double var = (motionSumSq / motionCount) - (mean * mean);
    if (var < 0) var = 0;
    accelMean = (float)mean;
    movementIndex = (float)sqrt(var);
  }
  motionSum = 0;
  motionSumSq = 0;
  motionCount = 0;
}

// -----------------------------------------------------------------------------
// Temperature (non-blocking DS18B20 conversion)
// -----------------------------------------------------------------------------
void updateTemperature(uint32_t now) {
  if (!tempReady) return;
  if (!tempConversionPending && (now - lastTempRequestMs >= TEMP_INTERVAL_MS)) {
    tempSensors.requestTemperatures();
    tempConversionPending = true;
    tempRequestMs = now;
    lastTempRequestMs = now;
  }
  if (tempConversionPending && (now - tempRequestMs >= 800)) {
    float t = tempSensors.getTempCByIndex(0);
    if (t == DEVICE_DISCONNECTED_C) {
      skinTempC = NAN;
      tempValid = false;
    } else {
      skinTempC = t;
      tempValid = (t > -10.0f && t < 60.0f);
    }
    tempConversionPending = false;
  }
}

// -----------------------------------------------------------------------------
// Battery (optional divider on GPIO34)
// -----------------------------------------------------------------------------
void updateBattery(uint32_t now) {
  if (now - lastBatteryMs < BATTERY_INTERVAL_MS) return;
  lastBatteryMs = now;
  int raw = analogRead(BATTERY_ADC_PIN);
  float vpin = raw * 3.3f / 4095.0f;
  float vbat = vpin * 2.0f;
  if (vbat < 3.0f || vbat > 4.35f) {
    batteryV = NAN;
    batteryPct = -1;
    return;
  }
  batteryV = vbat;
  float pct = (vbat - 3.3f) / (4.2f - 3.3f) * 100.0f;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  batteryPct = (int)pct;
}

// -----------------------------------------------------------------------------
// Compute vitals
// -----------------------------------------------------------------------------
void computeVitals() {
  if (ppgReady && ringCount >= WINDOW_SAMPLES) {
    fillWindow();
    int32_t spo2Val = 0;
    int8_t spo2Ok = 0;
    int32_t hrVal = 0;
    int8_t hrOk = 0;
    maxim_heart_rate_and_oxygen_saturation(
        irWindow, WINDOW_SAMPLES, redWindow,
        &spo2Val, &spo2Ok, &hrVal, &hrOk);

    spo2Valid = fingerPresent && spo2Ok && spo2Val >= 70 && spo2Val <= 100;
    spo2Pct = spo2Valid ? (float)spo2Val : NAN;

    bool beatOk = !isnan(bpmEma) && bpmEma >= 30.0f && bpmEma <= 220.0f;
    if (fingerPresent && beatOk) {
      hrValid = true;
      hrBpm = bpmEma;
    } else if (fingerPresent && hrOk && hrVal >= 30 && hrVal <= 220) {
      hrValid = true;
      hrBpm = (float)hrVal;
    } else {
      hrValid = false;
      hrBpm = NAN;
    }
  } else {
    hrValid = false;
    spo2Valid = false;
    hrBpm = NAN;
    spo2Pct = NAN;
  }
  finaliseMotion();
}

// -----------------------------------------------------------------------------
// Upload
// -----------------------------------------------------------------------------
bool sendPayload(const String& body) {
  WiFiClientSecure client;
#if defined(ROOT_CA)
  client.setCACert(ROOT_CA);
#else
  client.setInsecure();
#endif

  HTTPClient http;
  http.setTimeout(10000);
  if (!http.begin(client, API_BASE_URL)) {
    Serial.println("[http] begin failed");
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
  int code = http.POST(body);
  http.end();

  Serial.printf("[http] POST -> %d\n", code);
  return (code >= 200 && code < 300);
}

void sendCycle(const String& current) {
  if (WiFi.status() != WL_CONNECTED) {
    enqueue(current);
    return;
  }
  if (queueCount > 0) {
    if (sendPayload(ramQueue[0])) {
      removeOldest();
    } else {
      enqueue(current);
      return;
    }
  }
  if (!sendPayload(current)) {
    enqueue(current);
  }
}

String buildPayload() {
  JsonDocument doc;
  sequence++;

  doc["deviceId"] = DEVICE_ID;
  doc["readingId"] = String(DEVICE_ID) + "-" + String(bootId) + "-" + String(sequence);
  doc["sequence"] = sequence;
  doc["firmwareVersion"] = FIRMWARE_VERSION;

  if (timeSynced()) {
    doc["timestamp"] = isoNow();
  } else {
    doc["timestamp"] = nullptr;
  }

  if (hrValid) doc["heartRateBpm"] = round1(hrBpm);
  else doc["heartRateBpm"] = nullptr;

  if (spo2Valid) doc["spo2Percent"] = round1(spo2Pct);
  else doc["spo2Percent"] = nullptr;

  if (tempValid) doc["skinTemperatureC"] = round1(skinTempC);
  else doc["skinTemperatureC"] = nullptr;

  doc["skinTemperatureSource"] = "ds18b20_contact";

  JsonObject motion = doc["motion"].to<JsonObject>();
  if (!isnan(accelMean)) motion["accelMagnitude"] = round1(accelMean);
  else motion["accelMagnitude"] = nullptr;
  if (!isnan(movementIndex)) motion["movementIndex"] = round1(movementIndex);
  else motion["movementIndex"] = nullptr;

  if (!isnan(batteryV)) {
    doc["batteryVoltage"] = round1(batteryV);
    doc["batteryPercent"] = batteryPct;
  } else {
    doc["batteryVoltage"] = nullptr;
    doc["batteryPercent"] = nullptr;
  }

  JsonObject quality = doc["quality"].to<JsonObject>();
  quality["fingerPresent"] = fingerPresent;
  quality["hrValid"] = hrValid;
  quality["spo2Valid"] = spo2Valid;
  quality["tempValid"] = tempValid;
  quality["motionValid"] = !isnan(movementIndex);

  String out;
  serializeJson(doc, out);
  return out;
}

// -----------------------------------------------------------------------------
// Display
// -----------------------------------------------------------------------------
void drawPage(uint8_t page) {
  if (!oledReady) return;
  display.clearBuffer();
  String line;

  if (page == 0) {
    display.setFont(u8g2_font_7x14B_tf);
    display.setCursor(0, 12);
    display.print("Vitals");
    display.setFont(u8g2_font_6x10_tf);
    display.setCursor(0, 26);
    line = "HR : " + (hrValid ? String(hrBpm, 0) + " bpm" : String("--"));
    display.print(line.c_str());
    display.setCursor(0, 38);
    line = "SpO2: " + (spo2Valid ? String(spo2Pct, 1) + " %" : String("--"));
    display.print(line.c_str());
    display.setCursor(0, 50);
    line = "Temp: " + (tempValid ? String(skinTempC, 1) + " C" : String("--"));
    display.print(line.c_str());
    display.setCursor(0, 60);
    line = "Finger:" + String(fingerPresent ? "yes" : "no");
    display.print(line.c_str());
  } else if (page == 1) {
    display.setFont(u8g2_font_6x10_tf);
    display.setCursor(0, 10);
    display.print("Motion / Power");
    display.setCursor(0, 24);
    line = "Accel: " + (isnan(accelMean) ? String("--") : String(accelMean, 2) + " g");
    display.print(line.c_str());
    display.setCursor(0, 36);
    line = "Move : " + (isnan(movementIndex) ? String("--") : String(movementIndex, 2));
    display.print(line.c_str());
    display.setCursor(0, 48);
    line = "Batt : " + (isnan(batteryV) ? String("--") : String(batteryV, 2) + " V");
    display.print(line.c_str());
    display.setCursor(0, 60);
    line = "Queue: " + String((unsigned)queueCount);
    display.print(line.c_str());
  } else {
    display.setFont(u8g2_font_6x10_tf);
    display.setCursor(0, 10);
    display.print("Device");
    display.setCursor(0, 24);
    display.print(DEVICE_ID);
    display.setCursor(0, 36);
    line = "IP : " + String(WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : String("offline"));
    display.print(line.c_str());
    display.setCursor(0, 48);
    line = "RSSI: " + String(WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0) + " dBm";
    display.print(line.c_str());
    display.setCursor(0, 60);
    line = "Up  : " + String((unsigned long)(millis() / 1000)) + " s";
    display.print(line.c_str());
  }

  display.sendBuffer();
}

void handleButton(uint32_t now) {
  bool reading = digitalRead(BUTTON_PIN);
  if (reading != lastButtonReading) {
    lastButtonChangeMs = now;
    lastButtonReading = reading;
  }
  if ((now - lastButtonChangeMs) > 50) {
    static bool buttonPressed = false;
    if (reading == LOW && !buttonPressed) {
      buttonPressed = true;
      displayPage = (displayPage + 1) % 3;
    } else if (reading == HIGH) {
      buttonPressed = false;
    }
  }
}

// -----------------------------------------------------------------------------
// Arduino entry points
// -----------------------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\nNutriVedha health node booting...");

  bootId = esp_random();

  pinMode(BUTTON_PIN, INPUT_PULLUP);
  analogReadResolution(12);
  analogSetPinAttenuation(BATTERY_ADC_PIN, ADC_11db);

  Wire.begin(I2C_SDA, I2C_SCL);

  setupDisplay();
  setupPpg();
  setupMpu();
  setupTemp();

  startWifi();

  lastComputeMs = millis();
  lastSendMs = millis();
  lastDisplayMs = millis();
  lastMotionMs = millis();
  lastBatteryMs = millis();
}

void loop() {
  uint32_t now = millis();

  maintainWifi(now);
  drainPpg();

  if (now - lastMotionMs >= MOTION_SAMPLE_INTERVAL_MS) {
    lastMotionMs = now;
    updateMotion();
  }

  updateTemperature(now);
  updateBattery(now);

  if (now - lastComputeMs >= COMPUTE_INTERVAL_MS) {
    lastComputeMs = now;
    computeVitals();
  }

  if (now - lastSendMs >= SEND_INTERVAL_MS) {
    lastSendMs = now;
    sendCycle(buildPayload());
  }

  handleButton(now);

  if (now - lastDisplayMs >= DISPLAY_INTERVAL_MS) {
    lastDisplayMs = now;
    drawPage(displayPage);
  }

  delay(1);
}
