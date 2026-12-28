#pragma once
#include <Arduino.h>
#include <stdio.h>
#include <Wire.h>
#include <RTClib.h>
#include "../../config.h"

RTC_DS3231 rtc;

inline bool rtcBegin() {
  if (!rtc.begin()) return false;
  if (rtc.lostPower()) {
    // Caller should seed time from NTP or SET_TIME command; do not silently invent a date.
    return true;
  }
  return true;
}

inline bool rtcIsValid() {
  DateTime now = rtc.now();
  return now.year() >= 2024;
}

// ISO-8601 with local +05:30 offset, e.g. 2026-12-24T10:15:32.000+05:30
inline void rtcNowIso(char* out, size_t n) {
  DateTime now = rtc.now();
  snprintf(out, n, "%04d-%02d-%02dT%02d:%02d:%02d.000+05:30",
           now.year(), now.month(), now.day(), now.hour(), now.minute(), now.second());
}

inline uint32_t rtcNowEpochMs() {
  // DS3231 has 1 s resolution; milliseconds are taken from millis() offset for reading_id uniqueness.
  return (uint32_t)rtc.now().unixtime() * 1000UL + (millis() % 1000UL);
}

inline void rtcSetFromEpoch(uint32_t epochSeconds) {
  rtc.adjust(DateTime(epochSeconds));
}

inline void rtcSetFromIso(const char* iso) {
  // Expected "YYYY-MM-DDTHH:MM:SS" (timezone already converted to local IST by caller).
  int y, mo, d, h, mi, s;
  if (sscanf(iso, "%d-%d-%dT%d:%d:%d", &y, &mo, &d, &h, &mi, &s) == 6) {
    rtc.adjust(DateTime(y, mo, d, h, mi, s));
  }
}
