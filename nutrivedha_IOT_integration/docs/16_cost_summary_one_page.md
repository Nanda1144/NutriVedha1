# Cost Summary at a Glance — One Page

The whole cost picture on one page: one device, every component one by one with bulk prices, hardware tools, software, spares, the final cash total and batch per-unit costs. Mirrors page 2 of the PDF and the 'Cost_Summary_OnePage' sheet of cost_estimation.xlsx. All figures are December-2026 estimates in INR, not quotations.

## Headline figures

| Item | INR | What it covers |
|---|---|---|
| ONE DEVICE — bench prototype | 4201 | Base BOM 3,349 + consumables 120 + freight 350 + 10% contingency 382 |
| TOTAL PROTOTYPE DEVELOPMENT (cash) | 10960 | One device 4,201 + hardware tools 4,559 + spares 2,200; notional labour excluded |
| SOFTWARE TOOLS | 0 | All software is free / open source — no licence fees |
| NOTIONAL LABOUR (not a cash cost) | 421000 | 1,030 hours across 10 roles (about 409 INR/hour); fully loaded project value 431,960 |

## Every component one by one (INR per piece; final column = qty x one-piece price)

| # | Component | Qty | 1 pc | 10 pcs | 50 pcs | 100 pcs | Line total |
|---|---|---|---|---|---|---|---|
| C01 | ESP32 DevKit V1 (30-pin) | 1 | 435 | 413 | 383 | 357 | 435 |
| C02 | MAX30102 pulse oximeter & heart-rate breakout | 1 | 205 | 195 | 180 | 168 | 205 |
| C03 | MPU6050 GY-521 6-axis IMU breakout | 1 | 172 | 163 | 151 | 141 | 172 |
| C04 | DS18B20 waterproof temperature probe | 1 | 108 | 103 | 95 | 89 | 108 |
| C05 | SSD1306 0.96-inch 128x64 OLED (I2C) | 1 | 162 | 154 | 143 | 133 | 162 |
| C06 | DS3231 precision RTC module (ZS-042 class) | 1 | 150 | 142 | 132 | 123 | 150 |
| C07 | microSD card module (SPI) | 1 | 150 | 142 | 132 | 123 | 150 |
| C08 | microSD card 16 GB (Class 10 / A1) | 1 | 300 | 291 | 279 | 270 | 300 |
| C09 | TP4056 Li-ion charger module with protection | 1 | 75 | 71 | 66 | 61 | 75 |
| C10 | MT3608 boost converter module | 1 | 90 | 86 | 79 | 74 | 90 |
| C11 | Protected 18650 Li-ion cell (2600 mAh) | 1 | 300 | 291 | 279 | 270 | 300 |
| C12 | 18650 single-cell holder | 1 | 42 | 41 | 39 | 38 | 42 |
| C13 | SPDT slide switch | 1 | 18 | 17 | 17 | 16 | 18 |
| C14 | PTC resettable fuse (500 mA hold) | 1 | 18 | 17 | 16 | 15 | 18 |
| C15 | SS34 Schottky diode (pair) | 2 | 36 | 34 | 32 | 30 | 72 |
| C16 | 6x6 mm tactile push-button | 1 | 10 | 10 | 9 | 9 | 10 |
| C17 | Resistor set (4.7 kohm x3, 100 kohm x2) | 1 | 12 | 12 | 11 | 11 | 12 |
| C18 | Capacitor set (100 uF, 10 uF, 0.1 uF x5) | 1 | 40 | 39 | 37 | 36 | 40 |
| C19 | 830-point solderless breadboard | 1 | 120 | 120 | 120 | 120 | 120 |
| C20 | Jumper wire set (M-M and M-F) | 1 | 115 | 115 | 115 | 115 | 115 |
| C21 | USB data cable | 1 | 115 | 112 | 107 | 104 | 115 |
| C22 | 5 V 1 A USB power supply | 1 | 275 | 275 | 275 | 275 | 275 |
| C23 | Header pins (2.54 mm) | 1 | 55 | 55 | 55 | 55 | 55 |
| C24 | Enclosure (ABS box / 3D-printed PETG) | 1 | 250 | 242 | 232 | 225 | 250 |
| C25 | Perfboard (prototype) / custom 2-layer PCB (pilot) | 1 | 60 | 58 | 56 | 54 | 60 |

**Base BOM total at one piece: INR 3,349.**

## Hardware development tools — one-time purchase (INR)

| # | Tool / equipment | INR |
|---|---|---|
| T01 | Digital multimeter (DC voltage/current/continuity, 10 A range) | 799 |
| T02 | Soldering iron 60 W with temperature control + stand + sponge | 650 |
| T03 | Solder wire (60/40 or lead-free), flux pen, desoldering pump, tweezers | 380 |
| T04 | Precision screwdriver set (includes small Phillips/hex for M3) | 280 |
| T05 | Wire cutter + wire stripper (28-16 AWG) | 300 |
| T06 | USB power meter (voltage/current, 0.1 V/0.01 A resolution) | 450 |
| T07 | Fingertip pulse oximeter (reference comparison device, non-medical) | 850 |
| T08 | Calibrated reference thermometer (0-100 C, +/-0.5 C) or IR thermometer | 450 |
| T09 | Anti-static wrist strap + mat (or at minimum earthed metal bench) | 220 |
| T10 | USB-to-TTL serial adapter (CH340/CP2102, 3.3 V) as backup serial console | 180 |
|  | Hardware tools total | 4559 |

**Tools total: INR 4,559.**

## Software tools (INR)

| # | Software | Purpose | INR |
|---|---|---|---|
| S01 | Arduino IDE 2.x / arduino-cli + ESP32 Arduino core | Firmware build and flashing | 0 |
| S02 | SparkFun MAX3010x, Adafruit SSD1306/GFX, RTClib, OneWire, DallasTemperature, SD libraries | Sensor/display/RTC/storage libraries (open source) | 0 |
| S03 | KiCad 8 (schematic, PCB layout, DRC, Gerber export) | Pilot PCB design | 0 |
| S04 | VS Code + PlatformIO / TypeScript | Firmware, mobile and backend source editing | 0 |
| S05 | Node.js + Express + TypeScript | IoT backend service on port 3013 | 0 |
| S06 | PostgreSQL + Prisma ORM | Database and schema migration | 0 |
| S07 | Git + GitHub | Version control and collaboration | 0 |
| S08 | LibreOffice Calc / openpyxl | BOM, cost and test-case workbooks | 0 |
|  | Software total | All free / open source | 0 |

**Software total: INR 0 (all free / open source).**

## Spares and consumables — one-time allowance (INR)

| # | Spare / consumable | INR |
|---|---|---|
| P01 | Spare MAX30102, MPU6050 and DS3231 breakout boards (one each) | 600 |
| P02 | Spare microSD cards and a second genuine protected 18650 cell | 650 |
| P03 | Solder, flux, heat-shrink, wire, headers, foam, film, screws | 650 |
| P04 | Prototype perfboard and spare connectors | 300 |
|  | Spares total | 2200 |

**Spares total: INR 2,200.**

## Final cost of prototype development (cash)

| Step | INR |
|---|---|
| One bench device | 4201 |
| Hardware development tools (one-time) | 4559 |
| Spares and consumables | 2200 |
| FINAL TOTAL — PROTOTYPE DEVELOPMENT (CASH) | 10960 |
| Notional labour (not a cash cost) | 421000 |
| Fully-loaded project value (cash + labour) | 431960 |

## Batch production per unit (all-inclusive, excluding labour) and batch totals

| Volume | Per unit INR | Batch total INR |
|---|---|---|
| 10 pcs | 3965 | 39647 |
| 50 pcs | 3498 | 174906 |
| 100 pcs | 3209 | 320868 |

## Plain-English pricing notes

- One-piece price is the retail/market estimate for a single unit; bulk columns are the per-piece price at 10 / 50 / 100 pieces.
- Commodity items: x0.97 / x0.93 / x0.90; electronics: x0.95 / x0.88 / x0.82; bench items C19, C20, C22, C23 get no bulk discount (bench-only items are excluded from batch material).
- C15 is a pair of SS34 diodes: qty 2 at INR 36 each = INR 72.
- GST at 18% is applied to assembly/testing services in batch costs, not to the bench prototype.
- All numbers are estimates and must be re-quoted before procurement.

## Full forms used on this page

BOM = Bill of Materials; NRE = Non-Recurring Engineering; GST = Goods and Services Tax; INR = Indian Rupee; PCB = Printed Circuit Board; PCS = pieces. All abbreviations are expanded in `00_abbreviations_and_full_forms.md`.
