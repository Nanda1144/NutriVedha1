#pragma once
#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "../../config.h"
#include "../util/quality.h"
#include "../power/battery.h"

Adafruit_SSD1306 oled(128, 64, &Wire, PIN_OLED_RESET);
bool oledOk = false;
uint8_t oledPage = 0;
uint32_t oledLastInputMs = 0;

inline bool oledBegin() {
  oledOk = oled.begin(SSD1306_SWITCHCAPVCC, ADDR_SSD1306);
  if (oledOk) {
    oled.clearDisplay();
    oled.setTextColor(SSD1306_WHITE);
    oled.display();
    oledLastInputMs = millis();
  }
  return oledOk;
}

inline void oledWake() {
  oledLastInputMs = millis();
  if (oledOk) oled.ssd1306_command(SSD1306_DISPLAYON);
}

// Call every loop(): active-high button on GPIO27 (INPUT_PULLUP, pressed = LOW).
inline void oledButtonPoll() {
  static bool wasDown = false;
  bool down = (digitalRead(PIN_BUTTON) == LOW);
  if (down && !wasDown) {
    oledPage = (oledPage + 1) % 3;
    oledWake();
  }
  wasDown = down;
}

inline void oledRender(float hr, float spo2, float skin, const BatteryState& bat,
                       uint32_t pending, const char* wifiState, bool stale) {
  if (!oledOk) return;
  if ((uint32_t)(millis() - oledLastInputMs) > OLED_AUTO_OFF_MS) {
    oled.ssd1306_command(SSD1306_DISPLAYOFF);
    return;
  }
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setCursor(0, 0);
  if (oledPage == 0) {
    oled.println("NutriVedha / LIVE");
    oled.setTextSize(2);
    oled.setCursor(0, 16);
    oled.printf("HR %3.0f\n", hr);
    oled.printf("SpO2 %2.0f%%", spo2);
    oled.setTextSize(1);
    oled.setCursor(0, 54);
    oled.printf("%s  skin %.1fC", stale ? "STALE" : "OK", skin);
  } else if (oledPage == 1) {
    oled.println("POWER / STORAGE");
    oled.setTextSize(2);
    oled.setCursor(0, 16);
    oled.printf("%d%% %.2fV\n", bat.percent, bat.volts);
    oled.setTextSize(1);
    oled.setCursor(0, 44);
    oled.printf("SD queue: %lu\n", (unsigned long)pending);
    oled.println(pending ? "sync when online" : "queue empty");
  } else {
    oled.println("NETWORK / BLE");
    oled.setCursor(0, 20);
    oled.printf("Wi-Fi: %s\n", wifiState);
    oled.printf("BLE: advertising\n");
    oled.printf("Serial: %s\n", DEVICE_SERIAL);
    oled.println("Hold button: next page");
  }
  oled.display();
}
