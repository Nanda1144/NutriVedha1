#pragma once
// Copy to secrets.h on the build machine only. NEVER commit secrets.h.
// The values below are placeholders and will not authenticate.

// Device identity shown in NutriVedha IoT registry (must match the provisioned device).
#define DEVICE_SERIAL "NV-DEV-000000"
#define DEVICE_ID "00000000-0000-0000-0000-000000000000"

// Device-scoped JWT or long-lived device credential issued by the backend at provisioning.
// Prefer provisioning into NVS at pairing; this file is a bench convenience only.
#define IOT_DEVICE_TOKEN "replace-with-device-jwt"

// Gateway base URL (no trailing slash). Local desktop dev default:
#define API_BASE_URL "http://192.168.1.10:8080"

// Wi-Fi credentials for the lab network (2.4 GHz only).
#define WIFI_SSID "replace-with-ssid"
#define WIFI_PASSWORD "replace-with-password"

// NTP (used only to seed the DS3231 when the RTC is not set)
#define NTP_SERVER_1 "pool.ntp.org"
#define NTP_SERVER_2 "time.nist.gov"
#define TZ_OFFSET_SEC 19800        // IST = UTC+05:30
#define DST_OFFSET_SEC 0
