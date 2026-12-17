# 02 - Firmware Design and Embedded Code

This document covers the requested sections **14. Firmware Architecture** and **15. Sample Embedded Code**. The complete, ready-to-flash sketch lives in [`firmware/health_node/health_node.ino`](./firmware/health_node/health_node.ino) with a template at [`firmware/health_node/secrets.example.h`](./firmware/health_node/secrets.example.h). This document explains how it is structured, how to install it, and how each part works.

> **Scope reminder:** this is a wellness prototype, not a medical device. The firmware never invents a value: an unreadable measurement is uploaded as `null` with the matching quality flag set to `false`.

---

## 14. Firmware Architecture

### 14.1 Development environment

| Item | Choice | Notes |
|---|---|---|
| IDE | Arduino IDE 2.x | Also works in PlatformIO with minor `platformio.ini` changes |
| Board package | Espressif **esp32** by Espressif Systems | Install via Boards Manager |
| Target board | **ESP32 Dev Module** (or "DOIT ESP32 DEVKIT V1") | 30-pin DevKit V1 |
| Upload speed | 921600 (fallback 115200) | Depends on the USB-UART chip |
| Flash size | 4 MB | Default partition scheme is fine |
| Serial monitor | 115200 baud | Same as `Serial.begin(115200)` |

Install steps:

1. Arduino IDE → **File → Preferences → Additional Boards Manager URLs**, add:
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
2. **Tools → Board → Boards Manager** → search `esp32` → install "esp32 by Espressif Systems".
3. Select **Tools → Board → ESP32 Arduino → ESP32 Dev Module**.

### 14.2 Required libraries

Install through **Tools → Manage Libraries**:

| Library | Author | Purpose |
|---|---|---|
| SparkFun MAX3010x Pulse and Proximity Sensor Library | SparkFun | MAX30102 driver, `heartRate.h`, `spo2_algorithm.h` |
| Adafruit MPU6050 | Adafruit | MPU6050 driver |
| Adafruit Unified Sensor | Adafruit | Dependency of the MPU6050 library |
| OneWire | Paul Stoffregen | 1-Wire transport |
| DallasTemperature | Miles Burton | DS18B20 temperature |
| U8g2 | oliver | SSD1306 OLED graphics |
| ArduinoJson | Benoit Blanchon | JSON payload (v7 API) |

Verify the ArduinoJson major version is 7. The sketch uses `JsonDocument doc;` which is the v7 style.

### 14.3 Project layout

```text
firmware/health_node/
├── health_node.ino     <- open this file in the Arduino IDE
└── secrets.example.h   <- copy to secrets.h and fill in
```

The sketch includes `secrets.h` if it exists, otherwise it falls back to `secrets.example.h`. That means the project **still compiles** before you create `secrets.h`, but it will not connect until you fill in real values.

### 14.4 Firmware layers

```text
+-------------------------------------------------------------+
|  Application: periodic tasks, state, payload assembly        |
+-------------------------------------------------------------+
|  Services: Wi-Fi manager, NTP time, HTTPS client, RAM queue  |
+-------------------------------------------------------------+
|  Processing: beat detection, SpO2 algorithm, motion stats,   |
|              temperature conversion, quality flags           |
+-------------------------------------------------------------+
|  Drivers: MAX30102, MPU6050, DS18B20, SSD1306, button, ADC   |
+-------------------------------------------------------------+
|  Arduino-ESP32 HAL: Wire, WiFi, HTTPClient, ADC, GPIO        |
+-------------------------------------------------------------+
```

Each layer only talks to the layer below. That keeps the sampling code independent of the upload code, which makes testing and future changes easier.

### 14.5 Timing model

The firmware is **cooperative and non-blocking**. There is a single `loop()` and each task checks whether its interval has elapsed.

| Task | Period | Function | Why this period |
|---|---:|---|---|
| PPG FIFO drain | as fast as available (~100 Hz) | `drainPpg()` | Match the MAX30102 output rate |
| Beat detection | per sample | inside `pushSample()` | Detect each pulse |
| Motion sampling | 50 Hz | `updateMotion()` | Enough for activity and movement index |
| Temperature conversion | 5 s | `updateTemperature()` | DS18B20 needs ~750 ms and changes slowly |
| Battery read | 2 s | `updateBattery()` | Slow-changing, avoids noise |
| Vitals compute | 10 s | `computeVitals()` | Stable HR/SpO2 over a window |
| Upload | 15 s | `sendCycle()` | Batches data, keeps traffic low |
| Display refresh | 300 ms | `drawPage()` | Smooth enough, saves CPU |
| Wi-Fi reconnect | 10 s (on failure) | `maintainWifi()` | Avoid hammering the AP |

```cpp
void loop() {
  uint32_t now = millis();
  maintainWifi(now);
  drainPpg();
  if (now - lastMotionMs >= MOTION_SAMPLE_INTERVAL_MS) { updateMotion(); }
  updateTemperature(now);
  updateBattery(now);
  if (now - lastComputeMs >= COMPUTE_INTERVAL_MS) { computeVitals(); }
  if (now - lastSendMs >= SEND_INTERVAL_MS) { sendCycle(buildPayload()); }
  handleButton(now);
  if (now - lastDisplayMs >= DISPLAY_INTERVAL_MS) { drawPage(displayPage); }
  delay(1);
}
```

Only the DS18B20 read is inherently slow; it is handled with a small state machine (`requestTemperatures()` now, read the result ~800 ms later) so it never blocks the PPG drain.

### 14.6 Payload schema

Every upload is a single JSON object. This is the exact schema produced by `buildPayload()`:

```json
{
  "deviceId": "esp32-health-node-001",
  "readingId": "esp32-health-node-001-305419896-17",
  "sequence": 17,
  "firmwareVersion": "1.0.0",
  "timestamp": "2026-12-14T09:15:00Z",
  "heartRateBpm": 74.0,
  "spo2Percent": 97.2,
  "skinTemperatureC": 33.4,
  "skinTemperatureSource": "ds18b20_contact",
  "motion": {
    "accelMagnitude": 1.02,
    "movementIndex": 0.03
  },
  "batteryVoltage": 4.05,
  "batteryPercent": 83,
  "quality": {
    "fingerPresent": true,
    "hrValid": true,
    "spo2Valid": true,
    "tempValid": true,
    "motionValid": true
  }
}
```

Field rules:

| Field | Type | Rule |
|---|---|---|
| `deviceId` | string | Must match the claimed device |
| `readingId` | string | Unique per sample; used for idempotent ingest |
| `sequence` | integer | Monotonic counter for ordering/diagnostics |
| `firmwareVersion` | string | From `secrets.h` |
| `timestamp` | ISO-8601 string or null | Null until NTP syncs |
| `heartRateBpm` | number or null | Null unless `hrValid` |
| `spo2Percent` | number or null | Null unless `spo2Valid` |
| `skinTemperatureC` | number or null | Null unless `tempValid` |
| `motion.accelMagnitude` | number or null | Mean gravity magnitude in g |
| `motion.movementIndex` | number or null | Standard deviation of magnitude |
| `batteryVoltage` / `batteryPercent` | number or null | Null if no valid divider reading |
| `quality.*` | boolean | Truthful validity flags |

> **Why the flags matter:** a dashboard can show "no finger" or "poor signal" instead of a fake number. This is the core honesty rule of the project.

### 14.7 Sampling and filtering

**PPG (MAX30102).** The sensor is configured with 4x hardware averaging and a 400 Hz output rate, giving an effective ~100 Hz sample stream. The library FIFO is drained continuously into a 512-sample ring buffer. Every 10 seconds the most recent 100 samples are copied into fixed arrays and passed to the Maxim `maxim_heart_rate_and_oxygen_saturation()` function for the SpO2 estimate.

**Beat detection.** `checkForBeat()` from the SparkFun `heartRate.h` library flags a pulse from the IR waveform. The firmware converts the time between beats into an instantaneous BPM and smooths it with an exponential moving average (`bpmEma = 0.8*bpmEma + 0.2*instant`). The BPM is accepted only in the 30-220 range. The Maxim HR is a fallback if beat detection has not yet produced a value.

**Finger presence.** The IR value is compared with a threshold (`FINGER_IR_THRESHOLD`, default 50000). Below it, the firmware assumes no finger, and HR/SpO2 are marked invalid.

**Motion.** The accelerometer is sampled at 50 Hz. The firmware accumulates the magnitude and its square, then computes the mean and standard deviation every 10 seconds. The standard deviation is the `movementIndex`: high when the subject moves, near zero at rest.

**Temperature.** The DS18B20 performs a conversion every 5 seconds. The result is marked valid only when it is between -10 °C and +60 °C and the probe is connected (`DEVICE_DISCONNECTED_C` is rejected).

**Battery.** `analogRead()` on GPIO34 is scaled by 2 (100k/100k divider). Values below 3.0 V are treated as "no battery divider present" and reported as null.

### 14.8 Quality flags and the no-fabrication policy

| Flag | Becomes true when |
|---|---|
| `fingerPresent` | IR above threshold |
| `hrValid` | Finger present and BPM in 30-220 |
| `spo2Valid` | Finger present and algorithm result 70-100 with its own validity bit |
| `tempValid` | Probe connected and temperature in -10..60 °C |
| `motionValid` | At least two motion samples in the window |

The corresponding numeric fields are set to `null` whenever their flag is `false`. The backend stores the null and the flag, and the UI displays "no signal" rather than a fabricated value.

### 14.9 Idempotency

`readingId` is built as `deviceId + "-" + bootId + "-" + sequence`, where `bootId` is a random 32-bit value generated at boot with `esp_random()`. Combined with a unique index on the backend, this means:

- If a POST succeeds but the response is lost, a retry with the same `readingId` does **not** create a duplicate.
- Restarting the device generates a new `bootId`, so old and new sequences do not collide.

### 14.10 Offline queue and retry

- If Wi-Fi is down or the POST fails, the payload is pushed into a 20-slot RAM queue.
- When the queue is full, the oldest sample is dropped and a message is printed to Serial.
- On each upload cycle the firmware first flushes the oldest queued payload, then sends the current one.
- The queue is **RAM only**; a power cycle clears it. That is acceptable for a demo and avoids wearing out flash.

### 14.11 Time synchronisation

`configTime(0, 0, "pool.ntp.org", "time.nist.gov")` runs once the Wi-Fi connects. `timeSynced()` returns true only when `time(nullptr)` is a plausible epoch. Until then, `timestamp` is sent as `null` and the backend can stamp server time. The device also keeps a monotonic `sequence` so ordering is never lost.

### 14.12 Security

| Control | Implementation |
|---|---|
| Device authentication | `Authorization: Bearer <DEVICE_TOKEN>` on every POST |
| Transport | HTTPS via `WiFiClientSecure` |
| Certificate handling | `client.setCACert(ROOT_CA)` if provided; otherwise `setInsecure()` |
| Secret storage | `secrets.h` is git-ignored; never commit real tokens |
| Least privilege | Device token can only ingest for its own `deviceId` |
| No user identity on device | The device never sends `userId`; the backend maps device → user |

> **`setInsecure()` warning:** it skips certificate validation and is only acceptable on a trusted local network for a demo. For any real deployment, paste the server root CA into `ROOT_CA` in `secrets.h`. This is called out again in the safety section of `04-project-plan.md`.

### 14.13 Boot and connection state machine

```text
Power on
  -> init Serial, GPIO, ADC, I2C
  -> init OLED (optional)
  -> init MAX30102 (optional)
  -> init MPU6050 (optional)
  -> init DS18B20 (optional)
  -> start Wi-Fi
  -> loop:
       not connected? retry every 10 s
       connected? start NTP once
       sample -> compute (10 s) -> upload (15 s)
       on upload failure -> RAM queue
```

Any sensor that fails to initialise is simply marked not-ready; the firmware still runs with the sensors that are present. This lets the team test the board even if one module is missing or faulty.

### 14.14 Resource budget

| Resource | Estimate |
|---|---|
| Flash | Well under 4 MB with Wi-Fi + libraries |
| SRAM | Ring buffers ~4 KB; JSON and queues small; ample in 520 KB |
| CPU | PPG drain is light; SpO2 compute runs every 10 s |
| Radio | One HTTPS POST per 15 s plus keep-alive-less reconnects |

### 14.15 Display pages

Two ways to change page: the physical button cycles pages.

| Page | Contents |
|---|---|
| 0 | HR (bpm), SpO2 (%), skin temperature (°C), finger status |
| 1 | accel magnitude, movement index, battery voltage, queue depth |
| 2 | device id, IP address, RSSI, uptime |

The OLED is optional; if it is not detected, the firmware runs headless.

### 14.16 Button

GPIO27 with the internal pull-up. A 50 ms debounce plus an edge check means one page change per press. The button never affects measurement or upload.

### 14.17 Wi-Fi reconnect

`maintainWifi()` checks the link every loop. If disconnected, it re-issues `WiFi.begin()` at most once every 10 seconds. This avoids the classic bug of calling `WiFi.begin()` on every loop and never letting the radio associate.

### 14.18 Error handling summary

| Situation | Firmware behaviour | User-visible result |
|---|---|---|
| No Wi-Fi | Queue payloads | Dashboard shows last known + stale badge |
| POST fails | Retry next cycle, keep in queue | No data loss within queue depth |
| Finger removed | Flags false, values null | "No finger" on the panel |
| Sensor not found | Mark not-ready, keep running | Field null / "unavailable" |
| NTP not synced | `timestamp` null | Backend stamps time |
| Queue overflow | Drop oldest | Logged on Serial |
| TLS failure | POST fails, queued | Nothing sent until fixed |

### 14.19 Flashing steps

1. Copy `secrets.example.h` to `secrets.h` in the same folder and fill in Wi-Fi, device id, token, and URL.
2. Open `health_node.ino` in the Arduino IDE. A tab for `secrets.h` appears automatically.
3. Select the board (**ESP32 Dev Module**) and the correct COM port.
4. Click **Upload**. If uploading fails, hold the **BOOT** button while it connects, then release.
5. Open the Serial Monitor at **115200** to watch boot and upload logs.

### 14.20 Expected Serial output

```text
NutriVedha health node booting...
[oled] SSD1306 ready
[ppg] MAX30102 ready
[mpu] MPU6050 ready
[temp] DS18B20 devices: 1
[wifi] connecting to MyNetwork
[wifi] connected, IP 192.168.1.42
[http] POST -> 201
[http] POST -> 201
```

### 14.21 Calibration and validation

- **HR:** compare against a commercial pulse oximeter over 1-2 minutes at rest. Expect agreement within a few bpm on a clean signal.
- **SpO2:** treat as a trend, not a clinical number. Expect a wellness estimate and note that it is not calibrated.
- **Temperature:** validate the DS18B20 in a stirred water bath against a reference thermometer; slope/offset correction can be applied if needed.
- **Motion:** confirm the movement index rises when walking and falls at rest.
- **Battery:** measure the pack with a multimeter and compare with the reported voltage.

### 14.22 Future firmware work

- Deep-sleep duty cycling for multi-day battery life.
- BLE provisioning to avoid re-flashing Wi-Fi credentials.
- Signed firmware OTA updates with rollback.
- On-device feature extraction (e.g., resting HR) to reduce upload volume.
- Hardware secure element (ATECC608A) for the device key.

---

## 15. Sample Embedded Code

### 15.1 What is provided

The full sketch is in [`firmware/health_node/health_node.ino`](./firmware/health_node/health_node.ino). It is complete and intended to compile as-is once `secrets.h` is filled in. The template is [`firmware/health_node/secrets.example.h`](./firmware/health_node/secrets.example.h).

### 15.2 Configuration template

```cpp
#pragma once
#define WIFI_SSID "your-wifi-ssid"
#define WIFI_PASSWORD "your-wifi-password"
#define DEVICE_ID "esp32-health-node-001"
#define DEVICE_TOKEN "paste-the-claim-token-here"
#define API_BASE_URL "https://your-server.example.com/api/v1/iot/ingest"
#define FIRMWARE_VERSION "1.0.0"
// #define ROOT_CA "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n"
```

### 15.3 Key excerpts

**Beat detection and ring buffer** (from `pushSample`):

```cpp
if (checkForBeat((int32_t)ir)) {
  uint32_t now = millis();
  uint32_t delta = now - lastBeatMs;
  lastBeatMs = now;
  if (delta > 300 && delta < 2000) {
    float instant = 60000.0f / (float)delta;
    bpmEma = isnan(bpmEma) ? instant : (0.8f * bpmEma + 0.2f * instant);
  }
}
```

**SpO2 computation** (from `computeVitals`):

```cpp
fillWindow();
maxim_heart_rate_and_oxygen_saturation(
    irWindow, WINDOW_SAMPLES, redWindow,
    &spo2Val, &spo2Ok, &hrVal, &hrOk);
spo2Valid = fingerPresent && spo2Ok && spo2Val >= 70 && spo2Val <= 100;
```

**HTTPS upload with device token** (from `sendPayload`):

```cpp
WiFiClientSecure client;
#if defined(ROOT_CA)
  client.setCACert(ROOT_CA);
#else
  client.setInsecure();
#endif
HTTPClient http;
http.begin(client, API_BASE_URL);
http.addHeader("Content-Type", "application/json");
http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
int code = http.POST(body);
```

**Honest null handling** (from `buildPayload`):

```cpp
if (hrValid) doc["heartRateBpm"] = round1(hrBpm);
else doc["heartRateBpm"] = nullptr;
```

### 15.4 Reading the full sketch

The sketch is organised top-to-bottom so it can be followed in the IDE:

1. Includes and pin/timing definitions.
2. Globals (sensor objects, buffers, vitals, queue).
3. Helpers (time, rounding, queue).
4. Sensor setup functions.
5. Wi-Fi manager.
6. PPG sampling and beat detection.
7. Motion, temperature, battery.
8. Vitals computation.
9. Upload and payload builder.
10. Display and button.
11. `setup()` and `loop()`.

Every function is short enough to read on one screen, which is deliberate: the team can debug a single concern without touching the rest.

### 15.5 Adapting the sketch

| To change | Edit |
|---|---|
| Wi-Fi or server | `secrets.h` only |
| Upload cadence | `SEND_INTERVAL_MS` |
| Compute window | `COMPUTE_INTERVAL_MS` and `WINDOW_SAMPLES` |
| Finger threshold | `FINGER_IR_THRESHOLD` |
| Pins | `01-hardware-design.md` §12 and the `#define`s |
| Disable the OLED | Comment out `setupDisplay()` and `drawPage()` calls |

---

Continue to [`03-software-integration.md`](./03-software-integration.md) for the backend, database, and frontend work that receives this payload.
