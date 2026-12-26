#pragma once
#include <Arduino.h>
#include <stdio.h>
#include <string.h>

// Central reading struct: field names match POST /api/v1/iot/ingest/batch records.
struct Reading {
  char reading_id[40];
  char recorded_at[32];
  int heart_rate_bpm;          // 0 when invalid
  float spo2_pct;              // 0 when invalid
  float skin_temp_c;
  float ambient_temp_c;
  float accel_mean_g;
  float movement_index;
  uint8_t quality;             // Quality enum
  bool valid_hr;
  bool valid_spo2;
  bool valid_temp;
  bool valid_motion;
  uint32_t epoch_ms;           // device monotonic-ish reference for staleness
};

enum Quality { Q_INVALID = 0, Q_POOR = 1, Q_GOOD = 2 };

inline const char* qualityName(uint8_t q) {
  return q == Q_GOOD ? "GOOD" : (q == Q_POOR ? "POOR" : "INVALID");
}

// reading_id = NV-<device tag>-<epoch ms at measurement>; stable across replays.
inline void makeReadingId(char* out, size_t n, const char* serial, uint32_t epochMs) {
  const char* tag = (strlen(serial) >= 7) ? (serial + strlen(serial) - 6) : serial;
  snprintf(out, n, "NV-%s-%lu", tag, (unsigned long)epochMs);
}

inline bool isFresh(uint32_t nowMs, uint32_t measuredMs) {
  return (uint32_t)(nowMs - measuredMs) <= STALE_AFTER_MS;
}

// Only printable, JSON-safe fields are written; no user data or diagnoses.
inline size_t readingToJson(const Reading& r, char* out, size_t n, const char* source) {
  char hr[12], sp[16], st[16], at[16], ag[16], mv[16];
  if (r.valid_hr) snprintf(hr, sizeof(hr), "%d", r.heart_rate_bpm); else strcpy(hr, "null");
  if (r.valid_spo2) snprintf(sp, sizeof(sp), "%.1f", r.spo2_pct); else strcpy(sp, "null");
  if (r.valid_temp) snprintf(st, sizeof(st), "%.2f", r.skin_temp_c); else strcpy(st, "null");
  if (r.ambient_temp_c > -100.0f && r.ambient_temp_c < 125.0f) snprintf(at, sizeof(at), "%.2f", r.ambient_temp_c); else strcpy(at, "null");
  if (r.valid_motion) {
    snprintf(ag, sizeof(ag), "%.3f", r.accel_mean_g);
    snprintf(mv, sizeof(mv), "%.4f", r.movement_index);
  } else { strcpy(ag, "null"); strcpy(mv, "null"); }
  return snprintf(out, n,
      "{\"reading_id\":\"%s\",\"recorded_at\":\"%s\",\"heart_rate_bpm\":%s,"
      "\"spo2_pct\":%s,\"skin_temp_c\":%s,\"ambient_temp_c\":%s,"
      "\"accel_mean_g\":%s,\"movement_index\":%s,\"quality\":\"%s\",\"source\":\"%s\"}",
      r.reading_id, r.recorded_at, hr, sp, st, at, ag, mv, qualityName(r.quality), source);
}

// Combined validity/quality rule used after all sensors are read for this cycle.
inline void finalizeQuality(Reading& r) {
  r.valid_hr = (r.heart_rate_bpm >= HR_MIN_VALID && r.heart_rate_bpm <= HR_MAX_VALID && r.valid_hr);
  r.valid_spo2 = (r.spo2_pct >= SPO2_MIN_VALID && r.spo2_pct <= 100.0f && r.valid_spo2);
  r.valid_temp = (r.skin_temp_c >= 20.0f && r.skin_temp_c <= 45.0f && r.valid_temp);
  r.valid_motion = r.valid_motion;
  bool skinAndTemp = r.valid_temp && r.valid_motion;
  if (!r.valid_hr && !r.valid_spo2) r.quality = Q_INVALID;
  else if (!r.valid_hr || !r.valid_spo2 || !skinAndTemp || r.movement_index > MOVEMENT_MAX_FOR_VALID) r.quality = Q_POOR;
  else r.quality = Q_GOOD;
}

inline const char* statusOf(bool sensorOk, bool fresh) { return sensorOk ? (fresh ? "OK" : "STALE") : "ERROR"; }
