#pragma once
#include <Arduino.h>

// Identity (override in secrets.h if desired)
#ifndef FW_VERSION
#define FW_VERSION "0.1.0-ref"
#endif
#define HARDWARE_REV "A-BENCH"

// I2C
#define PIN_I2C_SDA 21
#define PIN_I2C_SCL 22
#define I2C_CLOCK_HZ 400000
#define ADDR_MAX30102 0x57
#define ADDR_MPU6050 0x69   // AD0 tied to 3V3; DS3231 occupies 0x68
#define ADDR_DS3231 0x68
#define ADDR_SSD1306 0x3C

// 1-Wire / SPI / GPIO
#define PIN_DS18B20 4
#define PIN_SD_CS 5
#define PIN_SD_SCK 18
#define PIN_SD_MISO 19
#define PIN_SD_MOSI 23
#define PIN_BUTTON 27
#define PIN_BATTERY_ADC 34  // ADC1, input-only, 100k/100k divider
#define PIN_OLED_RESET -1

// Timing
#define SAMPLE_PERIOD_MS 10000UL
#define TEMP_REQUEST_PERIOD_MS 5000UL
#define IMU_SAMPLE_PERIOD_MS 20UL
#define DISPLAY_PERIOD_MS 1000UL
#define SYNC_TICK_MS 500UL
#define SYNC_INTERVAL_MS 60000UL
#define SYNC_RETRY_BASE_MS 5000UL
#define SYNC_RETRY_MAX_MS 300000UL
#define BLE_NOTIFY_PERIOD_MS 1000UL
#define OLED_AUTO_OFF_MS 60000UL

// Network budgets (non-blocking loop rule: these timeouts apply only inside sync windows)
#define WIFI_CONNECT_TIMEOUT_MS 5000UL
#define HTTP_CONNECT_TIMEOUT_MS 5000UL
#define HTTP_REQUEST_TIMEOUT_MS 10000UL
#define BATCH_MAX_RECORDS 20
#define BATCH_MAX_BYTES 3600

// Freshness / validity thresholds
#define STALE_AFTER_MS 15000UL
#define HR_MIN_VALID 40
#define HR_MAX_VALID 200
#define SPO2_MIN_VALID 70.0f
#define MOVEMENT_MAX_FOR_VALID 0.08f

// BLE UUIDs (16-bit suffix on the Bluetooth base UUID)
#define BLE_SERVICE_UUID "0000a000-0000-1000-8000-00805f9b34fb"
#define BLE_CHR_IDENTITY "0000a001-0000-1000-8000-00805f9b34fb"
#define BLE_CHR_VITALS "0000a002-0000-1000-8000-00805f9b34fb"
#define BLE_CHR_STATUS "0000a003-0000-1000-8000-00805f9b34fb"
#define BLE_CHR_SYNC_CTRL "0000a004-0000-1000-8000-00805f9b34fb"
#define BLE_CHR_SYNC_BATCH "0000a005-0000-1000-8000-00805f9b34fb"
#define BLE_CHR_PAIRING "0000a006-0000-1000-8000-00805f9b34fb"

// SD queue
#define SD_QUEUE_PATH "/nv_queue.jsonl"
#define SD_BACKUP_PATH "/nv_queue.bak"
#define SD_CKPT_PATH "/nv_ckpt.bin"
#define SD_ROTATE_AFTER_RECORDS 4000UL
