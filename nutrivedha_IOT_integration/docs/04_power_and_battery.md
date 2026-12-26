# Power and Battery

Power architecture, budget and safety. Main document Sections 16-17.

## Rails

| Rail | Source | Range | Loads |
|---|---|---|---|
| USB_5V | Certified 5 V adapter | 4.75-5.25 V | PTC input |
| 5V_SYS | PTC/D1 or MT3608/D2 | 4.75-5.3 V | ESP32 VIN, bulk caps |
| 3V3 | ESP32 regulator | 3.23-3.36 V, <=500 mA | All sensors, OLED, RTC, microSD |
| VSENSE | 100k/100k divider | 1.5-2.1 V | GPIO34 (ADC1) |

## Budget (3.3 V streaming estimate)

| Load | Typical mA |
|---|---|
| ESP32 Wi-Fi active | 80 |
| MAX30102 | 15 |
| MPU6050 | 4 |
| DS18B20 | 1 |
| SSD1306 OLED | 15 |
| DS3231 | 0.2 |
| microSD average | 4 |
| Divider/leakage | 0.1 |
| Total | 150 |

## Runtime estimate (not measured)

| Mode | Battery current | Estimated runtime |
|---|---|---|
| Streaming + Wi-Fi uploads + OLED | ~189 mA | ~11.7 h |
| Periodic BLE, OLED auto-off | ~90 mA | ~24.6 h |
| Deep sleep with timer (future) | ~10.4 mA at 16.7% duty (illustrative) | ~212 h (needs measured sleep current) |

## Assumptions

Usable capacity = 2600 mAh x 0.85 = 2210 mAh; boost efficiency 0.85; DevKit regulator 0.95; optional Schottky drop 0.1-0.2 V. Battery current = (150 mA x 3.3 / (5.0 x 0.95)) / 0.85 ≈ 189 mA incl. quiescent estimate. TC-04 must measure actual runtime.

## Battery safety

- Protected cell only; TP4056 with DW01 protection; PTC on USB; mechanical switch.
- Never solder directly to cell; no reverse polarity; no charging while wearing.
- Charge on non-flammable surface, supervised; stop if warm/swollen.
- Storage at ~50% charge, switch OFF.
