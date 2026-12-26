#pragma once
#include <Arduino.h>
#include <SD.h>
#include "../../config.h"

struct Ckpt {
  uint32_t magic;
  uint32_t offset;
  uint32_t linesDone;
};
static const uint32_t CKPT_MAGIC = 0x4E56434BUL;  // "NVCK"

uint32_t sdTotalLines = 0;
uint32_t sdDoneLines = 0;
uint32_t sdOffset = 0;
bool sdOk = false;

inline uint32_t countLinesFrom(uint32_t startOffset) {
  File f = SD.open(SD_QUEUE_PATH, FILE_READ);
  if (!f) return 0;
  if (startOffset < f.size()) f.seek(startOffset);
  uint32_t lines = 0;
  int last = -1;
  while (f.available()) {
    int c = f.read();
    if (c == '\n') lines++;
    last = c;
  }
  if (last >= 0 && last != '\n') lines++;  // partial final line counts once
  f.close();
  return lines;
}

inline void sdLoadCkpt() {
  File f = SD.open(SD_CKPT_PATH, FILE_READ);
  Ckpt c{0, 0, 0};
  if (f && f.read((uint8_t*)&c, sizeof(c)) == sizeof(c) && c.magic == CKPT_MAGIC) {
    sdOffset = c.offset;
    sdDoneLines = c.linesDone;
  } else {
    sdOffset = 0;
    sdDoneLines = 0;
  }
  if (f) f.close();
}

inline bool sdBegin() {
  // ESP32 Arduino core 2.x/3.x support this form; adjust if your core differs (see README).
  sdOk = SD.begin(PIN_SD_CS, SPI, 8000000);
  if (!sdOk) return false;
  sdLoadCkpt();
  sdTotalLines = countLinesFrom(0);
  if (sdDoneLines > sdTotalLines) sdDoneLines = sdTotalLines;  // defensive after card swap
  return true;
}

inline bool sdAppendRecord(const char* json) {
  if (!sdOk) return false;
  File f = SD.open(SD_QUEUE_PATH, FILE_APPEND);
  if (!f) return false;
  size_t w = f.println(json);
  f.flush();
  f.close();
  if (w == 0) return false;
  sdTotalLines++;
  return true;
}

inline uint32_t sdPendingCount() {
  return (sdTotalLines >= sdDoneLines) ? (sdTotalLines - sdDoneLines) : 0;
}

// Reads up to maxRecords / maxBytes of pending lines from the checkpoint.
// On return: n = records placed in outBody (comma-separated JSON objects), nextOffset/nextLines
// point just past the last included record. Does NOT advance the checkpoint.
inline uint8_t sdReadBatch(String& outBody, uint32_t& nextOffset, uint32_t& nextLines,
                           uint8_t maxRecords = BATCH_MAX_RECORDS, size_t maxBytes = BATCH_MAX_BYTES) {
  outBody = "";
  nextOffset = sdOffset;
  nextLines = sdDoneLines;
  if (!sdOk || sdPendingCount() == 0) return 0;
  File f = SD.open(SD_QUEUE_PATH, FILE_READ);
  if (!f) return 0;
  if (sdOffset < f.size()) f.seek(sdOffset);
  uint8_t n = 0;
  String line;
  while (f.available() && n < maxRecords) {
    line = f.readStringUntil('\n');
    line.trim();
    if (line.length() == 0) continue;
    if (outBody.length() + line.length() + 1 > maxBytes && n > 0) {
      // Do not consume this line: rewind to line start for the next batch.
      uint32_t pos = f.position();
      f.seek(pos - line.length());
      break;
    }
    if (n > 0) outBody += ",";
    outBody += line;
    n++;
    nextOffset = f.position();
    nextLines = sdDoneLines + n;
  }
  f.close();
  return n;
}

inline void sdCommit(uint32_t offset, uint32_t linesDone) {
  sdOffset = offset;
  sdDoneLines = linesDone;
  File f = SD.open(SD_CKPT_PATH, FILE_WRITE);
  if (!f) return;
  Ckpt c{CKPT_MAGIC, offset, linesDone};
  f.write((const uint8_t*)&c, sizeof(c));
  f.close();
}

// Only rotate when the pending queue is empty; keeps a single .bak copy.
inline bool sdMaybeRotate() {
  if (!sdOk || sdPendingCount() != 0) return false;
  File f = SD.open(SD_QUEUE_PATH, FILE_READ);
  uint32_t size = f ? f.size() : 0;
  if (f) f.close();
  if (sdTotalLines < SD_ROTATE_AFTER_RECORDS && size < 500000UL) return false;
  SD.remove(SD_BACKUP_PATH);
  SD.rename(SD_QUEUE_PATH, SD_BACKUP_PATH);
  sdTotalLines = 0;
  sdDoneLines = 0;
  sdOffset = 0;
  sdCommit(0, 0);
  return true;
}
