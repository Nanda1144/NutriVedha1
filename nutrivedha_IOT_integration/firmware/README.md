# NutriVedha health_node firmware (reference implementation)

Arduino-ESP32 sketch for the wellness node. **NOT hardware-verified** — all bench tests
(TC-01..TC-25) are PENDING HARDWARE VALIDATION. Treat as the reference source to compile,
flash and debug on the bench, not as a validated build.

## Hardware assumptions

- ESP32 DevKit V1 (30-pin), I2C on GPIO21/22 at 400 kHz.
- MAX30102 module at 0x57 (SparkFun MAX3010x + PulseOximeter libraries).
- MPU6050 GY-521 with **AD0 tied to 3.3 V -> address 0x69** (DS3231 uses 0x68).
- DS3231 RTC at 0x68 (RTClib). SSD1306 128x64 at 0x3C (Adafruit SSD1306 + GFX).
- DS18B20 on GPIO4 with 4.7 kohm pull-up (OneWire + DallasTemperature).
- microSD on SPI: CS=GPIO5, SCK=GPIO18, MOSI=GPIO23, MISO=GPIO19.
- Push-button GPIO27 (INPUT_PULLUP); battery divider 100k/100k on GPIO34.
- Offline-first: every reading is appended to `/nv_queue.jsonl` on SD before any upload.
  Wi-Fi batch upload posts to `POST /api/v1/iot/ingest/batch`; the checkpoint advances only
  after a 2xx response, so replays are safe because the server deduplicates on `reading_id`.

## Libraries (Library Manager / GitHub)

| Library | Author | Version tested target |
|---|---|---|
| ESP32 board package (Arduino-ESP32) | Espressif | 2.0.x or 3.x (BLE API compatible) |
| SparkFun MAX3010x Pulse and Proximity Sensor | SparkFun | 1.1.2 |
| SparkFun Pulse Oximeter and Heart Rate Sensor | SparkFun | 1.0.0 |
| Adafruit SSD1306 + Adafruit GFX | Adafruit | latest |
| RTClib | Adafruit | 2.x |
| OneWire | Paul Stoffregen | 2.3.8 |
| DallasTemperature | Miles Burton | 3.11 |
| SD (bundled with ESP32 core) | Arduino | bundled |

## Build notes

1. Copy `secrets.example.h` to `secrets.h` on the build machine only; never commit real tokens.
   For production, provision the device token into NVS at pairing and read from NVS instead.
2. Arduino IDE: open `health_node.ino` with this folder named `health_node`.
3. Bring-up order: I2C scan (TC-09) -> OLED/RTC/SD -> PPG/IMU/temp -> power checks -> Wi-Fi upload.
4. Do not connect the battery until 5V_SYS and the MT3608 5.1 V preset are verified.

## Records and endpoints

- SD record: one JSON object per line (`quality.h::readingToJson`).
- Batch body: `{"batch_id":"...","device_serial":"...","readings":[{...}]}` (1..50 records).
- Auth: `Authorization: Bearer <IOT_DEVICE_TOKEN>`, gateway path `/api/v1/iot/ingest/batch`.
- BLE GATT: service `0000a000-...`; `a001` identity (read), `a002` live vitals (notify),
  `a003` sensor status (read/notify), `a004` sync control (write: `SYNC_START`, `SYNC_STOP`),
  `a005` sync batch (notify chunks), `a006` pairing hint (read). See `docs/07_mobile_integration.md`.
