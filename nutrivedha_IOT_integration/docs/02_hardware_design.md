# Hardware Design

Circuit-level design for the ESP32 wellness node. Main document Sections 6-13, 16, 31-33.

## Selected architecture

ESP32 DevKit V1 (30-pin) + MAX30102 (0x57) + MPU6050 (0x69, AD0=3V3) + DS18B20 (GPIO4) + DS3231 RTC (0x68) + SSD1306 OLED (0x3C) + microSD (SPI) + push-button (GPIO27) + battery divider (GPIO34). Power: USB 5 V -> PTC -> TP4056+DW01 -> protected 18650 -> SPDT switch -> MT3608 5.1 V -> SS34 OR-ing -> 5V_SYS -> ESP32 3.3 V.

## Pin map

| GPIO | Function | Connected to | Notes |
|---|---|---|---|
| GPIO21 | I2C SDA | MAX30102, MPU6050, DS3231, SSD1306 | Bidirectional, open-drain, 3.3 V | 4.7 kohm pull-up to 3V3 if module pull-ups are insufficient |
| GPIO22 | I2C SCL | MAX30102, MPU6050, DS3231, SSD1306 | Output, open-drain, 3.3 V | 4.7 kohm pull-up to 3V3 if module pull-ups are insufficient |
| GPIO4 | 1-Wire DQ | DS18B20 probe | Bidirectional, open-drain, 3.3 V | Mandatory 4.7 kohm pull-up to 3V3 |
| GPIO5 | SPI CS | microSD module | Output, 3.3 V | 10 kohm pull-up optional; keep wire short |
| GPIO18 | SPI SCK | microSD module | Output, 3.3 V | Keep wire short; no long stubs |
| GPIO23 | SPI MOSI | microSD module | Output, 3.3 V | Keep wire short |
| GPIO19 | SPI MISO | microSD module | Input, 3.3 V | Keep wire short |
| GPIO27 | Button input | Tactile push-button to GND | Input with internal pull-up | 50 ms firmware debounce |
| GPIO34 | ADC1 CH6 (VSENSE) | 100k/100k battery divider | Analog input only, 0-3.3 V, no internal pull | 100 nF to GND; divider ratio 2:1; never exceed 3.3 V |
| GPIO26 | Optional motor drive | NPN base resistor 1 kohm (future/optional) | Output, 3.3 V | Not fitted in base build |
| GPIO32 | Optional ECG analog in | AD8232 OUTPUT (future/optional) | ADC1 input, 0-3.3 V | Not fitted in base build |
| GPIO25 | Optional ECG LO+ | AD8232 LO+ (future/optional) | Input | Not fitted in base build |
| GPIO33 | Optional ECG LO- | AD8232 LO- (future/optional) | Input | Not fitted in base build |
| GPIO1 / GPIO3 | UART0 TX/RX | USB-UART bridge (programming/logging) | Reserved | Do not reassign |
| GPIO6-GPIO11 | SPI flash (module internal) | Not available | Reserved | Do not use |
| GPIO0 / GPIO2 / GPIO12 / GPIO15 | Boot strapping pins | Unused | Reserved / strapping | Avoid external pulls that change boot mode |
| EN | Reset / enable | DevKit reset button | Input | Leave as on DevKit |
| VIN / 5V | 5 V input | 5V_SYS rail | Power | 100 uF + 10 uF close to board; 5.0-5.5 V |
| 3V3 | 3.3 V output | All sensors, OLED, RTC, microSD | Power output | 10 uF + 0.1 uF decoupling; budget <=500 mA total |
| GND | Ground | Common ground | Power | Star/ground plane; single-point join power and signal grounds |
| USB (J1) | 5 V + data | PC / charger via PTC fuse | Power/data | F1 PTC in series with 5 V |
| Battery (BT1) | 3.0-4.2 V | TP4056 B+/B- via holder | Power | Protected cell; correct polarity; never reverse |

## I2C addresses

| Device | Address | Configuration | Part | Purpose |
|---|---|---|---|---|
| MAX30102 | 0x57 | Fixed (7-bit) | C02 | PPG front-end |
| MPU6050 | 0x69 | AD0 tied HIGH to 3V3 | C03 | IMU (0x68 reserved for DS3231) |
| DS3231 | 0x68 | Fixed (7-bit) | C06 | RTC |
| SSD1306 OLED | 0x3C | Fixed on most modules (0x3D possible) | C05 | Display |
| AT24C32 EEPROM (on ZS-042 RTC module) | 0x50 | Fixed (7-bit) | C06 | On-module EEPROM, unused by firmware |
| MAX30205 (optional) | 0x48/0x49/0x4F | Address-select pins on breakout | C27 | Contact temperature |
| MLX90614 (optional) | 0x5A | Fixed (7-bit) | C28 | IR temperature |
| ATECC608A (optional) | 0x60 | Fixed (7-bit) | C29 | Secure element |

## Pre-power checklist

1. Resistance 5V_SYS to GND >1 kohm
2. Resistance 3V3 to GND >1 kohm
3. Battery polarity verified at holder and TP4056 B+/B-
4. MT3608 output preset to 5.1 V with no load
5. PTC in series with USB 5 V (no bypass)
6. SS34 cathodes toward 5V_SYS
7. All sensor VCC on 3V3, none on 5 V
8. MPU6050 AD0 tied to 3V3
9. DS18B20 4.7 k pull-up DQ->3V3
10. Battery divider 100k/100k, midpoint GPIO34
11. 100 uF polarity correct on 5V_SYS
12. No solder bridges or stray strands

## Design review status

DESIGN REVIEWED on paper only. No physical measurements yet: TC-01 to TC-13 are NOT TESTED / PENDING HARDWARE VALIDATION.

## Critical safety rules

- Protected 18650 cell and holder only; never solder to cell terminals; never reverse polarity.
- Set MT3608 to 5.1 V before connecting the ESP32.
- Never connect USB and external 5 V bench supply simultaneously.
- First power-up on a current-limited supply; stop if any component is more than slightly warm.
- Do not charge with switch ON for long periods (boost may load the cell while charging).
