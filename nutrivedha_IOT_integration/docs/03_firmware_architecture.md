# Firmware Architecture

Offline-first ESP32 firmware structure. Main document Section 30. Reference source under `firmware/health_node/`.

## Modules

| File | Responsibility |
|---|---|
| health_node.ino | Setup/loop, state machine, cadence |
| config.h | Pins, periods, thresholds, BLE UUIDs |
| secrets.example.h | Credential template (no real secrets) |
| sensors/ppg_max30102.* | MAX30102 FIFO, HR/SpO2 estimate, quality |
| sensors/imu_mpu6050.* | IMU 0x69, 50 Hz sampling, movement index |
| sensors/temp_ds18b20.* | 1-Wire async conversion |
| storage/rtc_ds3231.* | RTC read/set, ISO-8601 |
| storage/sd_logger.* | JSONL append, checkpoint, recovery, queue reader |
| power/battery.* | ADC, SoC estimate |
| ui/display_oled.* | SSD1306 pages, button |
| connectivity/ble_service.* | GATT server, notify, sync chunks, commands |
| connectivity/wifi_upload.* | Wi-Fi, HTTP post, backoff, time sync |
| sync/sync_manager.* | Queue drain orchestration |
| util/quality.* | Validity rules & JSON record struct |

## Loop rules

- Sampling, display and SD logging never block on the network.
- 10 s record cadence; MAX30102 FIFO drained continuously (~100 Hz); MPU6050 at 50 Hz; DS18B20 conversion every 5 s (async); OLED refresh 1 Hz with button poll; sync tick every loop.
- Network uploads happen in scheduled windows with connect 5 s / request 10 s timeouts and exponential backoff.

## Record format

```json
{
  "reading_id": "NV-7F3A2C-1798012345678",
  "recorded_at": "2026-12-24T10:15:32.000+05:30",
  "heart_rate_bpm": 74,
  "spo2_pct": 97.2,
  "skin_temp_c": 33.4,
  "ambient_temp_c": 26.1,
  "accel_mean_g": 1.002,
  "movement_index": 0.021,
  "quality": "GOOD",
  "source": "WIFI"
}
```

## Status

Reference implementation provided but NOT hardware-verified (PENDING HARDWARE VALIDATION). Library versions: Arduino-ESP32 core, SparkFun MAX3010x, Adafruit SSD1306/GFX, RTClib, OneWire, DallasTemperature, SD, HTTPClient, ESP32 BLE (see firmware README).
