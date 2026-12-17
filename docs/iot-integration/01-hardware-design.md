# 01 - Hardware Design

This document covers requested sections **1-13**: introduction, need, proposed solution, system and hardware architecture, BOM, component deep-dive, selection justification, circuit, block diagram, physical arrangement, pin table and power design.

> **Read me first:** The selected design is a **3.3 V sensor system** built around an **ESP32 DevKit V1**. The MAX30102, MPU6050 and SSD1306 share one I2C bus. The DS18B20 uses one separate 1-Wire GPIO. No 5 V logic is connected to any sensor. The optional battery path uses a protected 18650 cell, a TP4056 module and an MT3608 boost converter, and must follow the safety rules in `04-project-plan.md` §25.

---

## 1. Project Introduction

### 1.1 The existing platform

NutriVedha is an integrated healthcare and personalised wellness platform. The existing software already covers:

1. AI-assisted preliminary health screening.
2. Symptom-based health assessment.
3. Personalised diet recommendations.
4. AI-generated recipes with nutritional information.
5. Fitness and yoga recommendations.
6. Health reports and monitoring.
7. A conversational AI healthcare assistant.
8. Doctor discovery and appointment scheduling.
9. Telemedicine support.
10. A wellness and food marketplace.
11. An admin dashboard and health analytics.

The platform is built as a TypeScript monorepo. The frontend is React 19 + Vite. The backend is Node.js + Express with a gateway and microservices. PostgreSQL is accessed through Prisma. Authentication is JWT-based with role-based access control (RBAC). The API gateway exposes services under `/api/v1/...` with a consistent `{ success, data, meta }` envelope.

### 1.2 What is missing

Most of the current inputs are **self-reported**: symptoms typed by the user, meals logged manually, workout sessions entered by hand, reports uploaded as files. Self-reported data is valuable, but it is intermittent, subjective and prone to recall bias. The platform cannot currently answer questions such as:

- What was the user's resting heart rate during the last 10 minutes?
- Did the user's SpO2 estimate fall below their personal baseline while sitting still?
- How much did the user move today?
- Is the user's skin-contact temperature trending upward over several hours?
- Is the wearable device online, charged and transmitting?

The coordinator has therefore asked for an **IoT module** that collects live health and activity measurements from electronic sensors, transmits them to the backend, stores them, and displays them on the user and admin dashboards.

### 1.3 Project objective

Design, build and demonstrate a low-cost IoT health-monitoring device that:

1. Measures heart rate and SpO2 with a reflective optical sensor.
2. Measures movement, activity level and an estimated step count with an accelerometer.
3. Measures skin-surface or ambient temperature with a digital probe.
4. Sends timestamped, validated JSON to the NutriVedha backend over Wi-Fi.
5. Associates each reading with the correct user through a secure device-claim flow.
6. Displays live readings, history and device status on the React dashboards.
7. Clearly communicates measurement quality and limitations.
8. Is safe, affordable, reproducible and understandable by a five-member student team.

### 1.4 Scope

**In scope for this academic prototype**

- One ESP32-based device per user.
- Heart rate, SpO2, skin/ambient temperature, motion, activity level and estimated steps.
- Local OLED status display.
- USB-powered operation; optional protected 18650 battery.
- HTTPS/HTTP JSON ingestion through the existing gateway.
- PostgreSQL storage with Prisma models.
- Device claim/pairing and per-device token authentication.
- Socket.IO live updates plus REST fallback.
- User live-vitals page, history page and admin device-monitoring page.
- Test plan, calibration/verification procedure and documentation.

**Out of scope**

- Clinical-grade measurements or medical certification.
- ECG, blood pressure, blood glucose, hydration or body composition.
- Sleep staging (only movement patterns can be inferred).
- Fall detection as a safety-critical function.
- Implantable or wearable medical-device design.
- 5 GHz Wi-Fi (ESP32 is 2.4 GHz only).
- Long-range LoRa/cellular connectivity.
- Production PCB certification, EMC testing or battery certification.

### 1.5 Success criteria

| Criterion | Target for the academic prototype |
|---|---|
| Device boots and initialises all selected sensors | 100% of demo boots |
| Valid heart-rate estimate at rest | Within ±5 bpm of a commercial pulse oximeter in a controlled rest test (wellness target, not clinical) |
| Valid SpO2 estimate at rest | Within ±3 percentage points of a commercial pulse oximeter in a controlled rest test (wellness target, not clinical) |
| Temperature verification | DS18B20 within ±0.5 °C of a reference thermometer in a stirred water bath at 35-40 °C |
| Step estimate | Within ±10-15% of a manual 100-step count on a straight walk |
| End-to-end latency | Reading visible on dashboard within 2 seconds of a successful POST on the local network |
| Offline behaviour | No fabricated values; queued samples retried; dropped-sample count reported |
| Data association | Device token maps to exactly one claimed user; no `userId` accepted from the device |
| Security | Device token stored hashed in DB; all production traffic over TLS; user endpoints JWT-protected |
| Documentation | Every component and pin explainable during review |

### 1.6 Deliverables

1. This proposal set (`README.md`, `01`-`04`).
2. Seven diagrams in editable SVG/Mermaid form.
3. Bill of materials and three costed configurations.
4. A wired and tested breadboard prototype.
5. Optional custom PCB layout for the advanced configuration.
6. Complete ESP32 firmware.
7. Reference IoT microservice, Prisma models, React hooks and dashboard components.
8. Test log with actual results.
9. Final report and viva slides derived from this material.

---

## 2. Need for IoT Integration

### 2.1 Why the platform needs objective data

| Current limitation | Consequence | IoT improvement |
|---|---|---|
| Symptoms and lifestyle are self-reported | Recommendations may be based on incomplete or inaccurate inputs | Objective heart rate, SpO2, temperature and activity data supplement self-reports |
| Data is entered occasionally | The platform sees snapshots, not trends | Continuous or periodic measurements reveal personal baselines and trends |
| Diet and fitness recommendations are generic until the user logs a lot of data | Personalisation is slow | Activity and recovery data can adjust recommendations sooner |
| No device status is visible to administrators | Silent failures are invisible | Device `lastSeenAt`, battery and sensor status are visible in the admin console |
| Health reports are uploaded manually | No real-time view during a telemedicine call | Live vitals can be shown to the user and, with consent, to a clinician |
| Engagement depends on manual logging | Users drift away | A visible live device creates a daily wellness habit |

### 2.2 Academic value

The IoT module demonstrates, in one project:

- Sensor interfacing and datasheet interpretation.
- Mixed-signal circuit design and power budgeting.
- I2C and 1-Wire protocols.
- Real-time embedded firmware and data validation.
- Network protocols, HTTP/JSON and TLS.
- Backend API design, authentication and authorisation.
- Relational database modelling and idempotency.
- Real-time web communication with WebSockets.
- Human factors, privacy, safety and medical-device limitations.

This is a strong final-year scope because it crosses hardware, firmware, backend, database, frontend and human factors without requiring a certified medical device.

### 2.3 User stories

1. **As a user**, I want to place my finger on the device and see my heart rate and SpO2 within 15 seconds, so that I can check my resting state.
2. **As a user**, I want my activity and estimated steps for today, so that I can compare them with my goals.
3. **As a user**, I want to see whether my device is online and charged, so that I do not mistake a dead device for a healthy reading.
4. **As a user**, I want a clear disclaimer that these are wellness estimates, so that I do not use them for diagnosis.
5. **As a doctor/nutritionist (future)**, I want to view consented trends, so that I can discuss lifestyle changes with context.
6. **As an administrator**, I want to see device connectivity and error rates, so that I can support users and detect abuse.
7. **As the project team**, we want a reproducible BOM and wiring guide, so that we can rebuild the prototype after a failure.

### 2.4 Why not just use a commercial smartwatch?

A commercial smartwatch is more accurate and polished, but it does not demonstrate sensor interfacing, circuit design, firmware, power budgeting or device authentication. It also locks the team out of raw data and custom algorithms. The academic requirement is to **build and explain the measurement chain**, not to resell a consumer device. The prototype is not intended to compete with a smartwatch; it is a teaching and research platform.

---

## 3. Proposed IoT Solution

### 3.1 Physical concept

A small bedside/desk unit (or a hand-held unit) with:

- A finger window over the MAX30102 for heart rate and SpO2.
- The MPU6050 mounted rigidly to the enclosure for body/device motion.
- A DS18B20 probe touching the skin under an armband, or clipped to the enclosure for ambient/skin-surface temperature.
- A 0.96-inch OLED showing live values and connection state.
- A push-button for page/mode selection.
- USB power for the basic build, with an optional protected 18650 battery for portable demonstrations.

The device is **not** a wrist-worn medical wearable in the first build. A desk unit with a finger window is easier to demonstrate, easier to keep still, and much more reliable for PPG measurement than a loose wrist strap. The advanced build can move to a wrist enclosure with a custom PCB.

### 3.2 Measurement modes

| Mode | How it is used | What is transmitted |
|---|---|---|
| **Vitals mode** | User rests a finger on the MAX30102 window for 8-10 seconds | Heart rate, SpO2, signal quality, finger-present flag |
| **Activity mode** | Device is worn or carried; MPU6050 samples continuously | Estimated steps since last report, activity level, movement index |
| **Sleep-movement mode (optional)** | User presses the button to mark sleep; device counts movements | Movement index and movement counts, not sleep stages |
| **Temperature mode** | DS18B20 touches skin or sits in ambient air | `skinTemperatureC` or `ambientTemperatureC`, source label |
| **Status mode** | Always | Battery voltage/percentage, Wi-Fi RSSI, firmware version, sensor status |

### 3.3 Data cadence

| Data | Sampling | Transmission | Rationale |
|---|---|---|---|
| MAX30102 raw PPG | 100 Hz | Not raw; only derived values | 100 Hz is enough for beat detection and keeps FIFO/memory manageable |
| Heart rate / SpO2 | Computed every 10 s from the last 8 s window | Every 15 s | PPG needs several seconds for a stable estimate |
| MPU6050 | 50 Hz | Aggregated every 15 s | Enough for step/activity estimation; keeps I2C and CPU load low |
| DS18B20 | Every 5 s (750 ms conversion) | Every 15 s | Temperature changes slowly |
| Battery | Every 60 s | Every 15 s (latest value) | Slow-changing |
| Device status | Every 15 s | Every payload | Allows admin connectivity monitoring |

### 3.4 Design principles

1. **Measure, validate, then transmit.** No fabricated numbers.
2. **Quality is part of the data.** A heart rate without a signal-quality flag is misleading.
3. **The device is dumb about identity.** It knows its device token, not the user's identity.
4. **The backend is authoritative.** Timestamps, ranges, rate limits and alerts are enforced server-side.
5. **The dashboard is honest.** It shows "no valid reading", "stale" and "low quality" states.
6. **Safety first.** USB power for the first demo; battery only with protection and supervision.
7. **Reproducibility.** Every part is available in India and every connection is documented.

---

## 4. Overall System Architecture

### 4.1 Diagram 1 - Overall IoT system architecture

Editable sources:

- `diagrams/01-system-architecture.mmd` (Mermaid)
- `diagrams/01-system-architecture.svg` (SVG)

```mermaid
flowchart LR
    U[User] -->|finger / wear| S[Sensor unit<br/>MAX30102 + MPU6050 + DS18B20]
    S -->|I2C / 1-Wire| E[ESP32 DevKit V1<br/>firmware]
    E -->|Wi-Fi 2.4 GHz<br/>HTTPS JSON| R[Wi-Fi router / hotspot]
    R --> G[API Gateway :8080<br/>/api/v1/iot]
    G --> I[IoT microservice :3012<br/>device auth + validation]
    I --> D[(PostgreSQL<br/>devices, readings, alerts)]
    I -->|Socket.IO| F[React user dashboard<br/>/health/live]
    I -->|Socket.IO| A[React admin dashboard<br/>/admin/devices]
    D --> AI[AI / analytics / reports]
    AI --> F
    I --> N[Notification service]
```

### 4.2 Layers

| Layer | Responsibility | Technology |
|---|---|---|
| Sensing | Convert physiological/motion state to electrical signals | MAX30102, MPU6050, DS18B20 |
| Edge processing | Sample, filter, validate, timestamp, queue, transmit | ESP32 firmware (C/C++) |
| Network | Local Wi-Fi and internet path | 2.4 GHz 802.11 b/g/n |
| Ingress | TLS termination, routing, rate limiting, CORS | Existing Express gateway |
| Application | Device auth, payload validation, storage, alerts, real-time fan-out | New Express + Socket.IO IoT service |
| Persistence | Devices, readings, alerts, summaries | PostgreSQL + Prisma |
| Presentation | Live cards, charts, history, device status | React 19 + TypeScript + Vite + Recharts |
| Intelligence (future) | Trends, personalisation, clinician summaries | Existing AI/analytics services |

### 4.3 End-to-end path

1. The user places a finger on the MAX30102 and/or wears the device.
2. The ESP32 samples the sensors and computes validated estimates.
3. Every 15 seconds it builds a JSON payload and sends an HTTPS POST to `/api/v1/iot/ingest` with its device token.
4. The gateway forwards the request to the IoT service.
5. The service hashes the token, finds the device, checks status and rate limits.
6. Zod validates the payload. Invalid values are rejected or stored as `null` with quality flags.
7. The reading is inserted idempotently (`readingId` unique) and the device's `lastSeenAt`/battery are updated.
8. Threshold rules may create a wellness alert.
9. Socket.IO emits `vitals:new` to `user:<userId>` and `device:update` to `admin:devices`.
10. The React dashboard updates the cards and chart within approximately 1-2 seconds on a local network.
11. REST endpoints provide history, daily summaries and fallback polling.

### 4.4 Trust boundaries

| Boundary | Control |
|---|---|
| Device → gateway | Per-device bearer token over TLS; device ID must match token; timestamp window; rate limit |
| Gateway → IoT service | Internal network; service verifies tokens independently (zero trust) |
| User browser → API | JWT access token; RBAC; user ID taken from token, never from request body |
| Admin browser → API | Admin JWT + role check; audit log for device revoke/claim |
| IoT service → database | Prisma parameterised queries; least-privilege DB user in production |
| Analytics/AI | De-identified or consented data only; no raw device tokens |

### 4.5 Deployment views

**Local development**

```text
ESP32 → Wi-Fi → laptop (192.168.x.x)
  gateway :8080
  iot service :3012
  postgres :5432
  user frontend :5173
  admin frontend :5174
```

For local development, HTTP is acceptable on a trusted lab network. For any deployment outside the lab, HTTPS is mandatory.

**Production (future)**

```text
ESP32 → HTTPS → reverse proxy / load balancer
  → gateway → iot service (multiple replicas)
  → managed PostgreSQL
  → Redis adapter for Socket.IO (if multiple replicas)
  → React static hosting
```

---

## 5. Hardware Architecture

### 5.1 Diagram 2 - Hardware block diagram

Editable sources:

- `diagrams/02-hardware-block.mmd`
- `diagrams/02-hardware-block.svg`

```mermaid
flowchart TB
    USB[USB 5V input<br/>J1] --> PWR[5V_SYS rail]
    BAT[Optional 18650<br/>J2 + TP4056 + MT3608] --> PWR
    PWR --> ESP[U1 ESP32 DevKit V1<br/>3.3V regulator onboard]
    ESP -->|3V3| RAIL[3.3V rail]
    RAIL --> M1[U2 MAX30102<br/>HR / SpO2<br/>I2C 0x57]
    RAIL --> M2[U3 MPU6050<br/>motion<br/>I2C 0x68]
    RAIL --> M3[U5 SSD1306 OLED<br/>I2C 0x3C]
    RAIL --> M4[U4 DS18B20<br/>temperature<br/>1-Wire]
    ESP <-->|GPIO21 SDA<br/>GPIO22 SCL| M1
    ESP <-->|GPIO21 SDA<br/>GPIO22 SCL| M2
    ESP <-->|GPIO21 SDA<br/>GPIO22 SCL| M3
    ESP <-->|GPIO4 DQ<br/>4.7k pull-up| M4
    BTN[BTN1<br/>GPIO27] --> ESP
    DIV[R2/R3 divider<br/>GPIO34] --> ESP
```

### 5.2 Buses and signals

| Bus/signal | Pins | Devices | Notes |
|---|---|---|---|
| I2C | GPIO21 (SDA), GPIO22 (SCL) | MAX30102, MPU6050, SSD1306 | 100 kHz for first bring-up; 400 kHz after verification. Addresses 0x57, 0x68, 0x3C |
| 1-Wire | GPIO4 | DS18B20 | 4.7 kΩ pull-up to 3.3 V, 3-wire powered mode |
| GPIO input | GPIO27 | Push-button | Internal pull-up, active low, debounced in firmware |
| ADC input | GPIO34 | Battery divider | Input-only pin; 0-3.3 V maximum; divider ratio 1:2 |
| Power | 5V_SYS, 3V3, GND | All | Common ground; 3.3 V for all sensor logic |

### 5.3 Power domains

| Domain | Source | Loads | Notes |
|---|---|---|---|
| 5V_SYS | USB 5 V or boost converter | ESP32 VIN, optional modules | 1 A supply recommended; 500 mA PTC fuse optional |
| 3V3 | ESP32 onboard AMS1117 | Sensors, OLED, pull-ups | Do not exceed the devkit regulator's thermal limit; total sensor load is small |
| VBAT | 18650 (3.0-4.2 V) | TP4056, MT3608 input | Protected cell only; divider to GPIO34 for monitoring |

### 5.4 Why one I2C bus is acceptable

- The three I2C devices have distinct 7-bit addresses.
- Total bus capacitance on a short breadboard build is well below the I2C limit.
- 100 kHz is robust on jumper wires; 400 kHz works on short, tidy wiring.
- Each breakout usually has its own pull-ups. Four parallel 4.7 kΩ pull-ups would give about 1.2 kΩ, which is still acceptable at 100 kHz, but the team should measure and remove extra pull-ups if the bus behaves badly.
- If a future build adds more I2C devices with address conflicts, use a TCA9548A multiplexer rather than changing the architecture.

### 5.5 Physical constraints

- Keep the MAX30102 optical window away from the OLED and the ESP32 antenna; heat and stray light affect PPG.
- Keep the ESP32 antenna end overhanging the breadboard/PCB and away from the battery and metal enclosure.
- Keep I2C wires short (under ~30 cm) and route SDA/SCL together.
- Keep the DS18B20 cable away from the Wi-Fi antenna and power wires; use twisted pair for runs over ~1 m.
- Do not place the TP4056 or MT3608 against the battery; they can warm up.
- Use a rigid mounting for the MPU6050; a loose sensor adds motion noise.
- Provide a finger rest so the user does not press hard; pressure changes PPG amplitude.

---

## 6. Components List

### 6.1 How to read the BOM

- **Essential** items are required for the basic working prototype.
- **Optional** items are upgrades or portable-power parts and can be omitted.
- Prices are approximate Indian retail estimates for December 2026, including GST where the supplier lists inclusive prices. They are **not quotations**. Shipping and stock vary.
- "Availability" is a qualitative summary: high (many Indian hobby suppliers), medium (a few suppliers, stock varies), low (import/limited stock).
- The exact breakout board you receive may have a different pin order or regulator. Verify before powering.

### 6.2 Essential BOM

| S.No | Component | Model / Part | Qty | Operating voltage | Operating current | Communication | Purpose in the project | Why required | How it works | Where it connects | Est. price (INR) | Availability in India |
|---:|---|---|---:|---|---|---|---|---|---|---|---:|---|
| 1 | Microcontroller board (Essential) | ESP32 DevKit V1, 30-pin, ESP32-WROOM-32 | 1 | 3.3 V logic; 5 V VIN/USB | ~80-120 mA average, ~240-500 mA peak during Wi-Fi TX | Wi-Fi 2.4 GHz, UART, I2C, GPIO, ADC | Runs firmware, reads sensors, connects to Wi-Fi, posts JSON | Dual-core, Wi-Fi, 3.3 V logic, abundant libraries, low cost | Xtensa LX6 dual-core MCU with flash, SRAM, Wi-Fi radio and USB-UART bridge | U1, centre of circuit | 370-500 | High |
| 2 | Heart rate / SpO2 sensor (Essential) | MAX30102 breakout (GY-MAX30102 class) | 1 | 3.3 V (breakout VIN; IC core 1.8 V, LED rail 3.1-5 V) | ~0.6 mA IC + LED current (typically ~10-30 mA average) | I2C, 0x57 | Reflective PPG for heart rate and SpO2 estimate | Integrated red/IR LEDs, photodetector and 18-bit ADC; mature libraries | LEDs illuminate skin; photodetector measures reflected light; pulse and colour ratio derive HR/SpO2 | U2; I2C bus and 3.3 V | 150-260 | High |
| 3 | Motion sensor (Essential) | MPU6050 GY-521 | 1 | 3.3 V (GY-521 accepts 3.3-5 V, but use 3.3 V) | ~3.9 mA | I2C, 0x68 (AD0 low) | Activity, movement index, estimated steps, sleep-movement marker | Low-cost 6-axis IMU with library support | MEMS accelerometer and gyroscope with 16-bit ADCs and I2C interface | U3; I2C bus and 3.3 V | 145-200 | High |
| 4 | Temperature probe (Essential) | DS18B20 waterproof, 3-wire, 1 m | 1 | 3.0-5.5 V | ~1 mA active, <1 µA standby | 1-Wire | Skin-surface or ambient temperature | Digital, waterproof, cheap, ±0.5 °C from -10 to +85 °C | Band-gap temperature sensor with 12-bit ADC and 1-Wire interface | U4; GPIO4, 3.3 V, GND, 4.7 kΩ pull-up | 65-150 | High |
| 5 | Local display (Essential for demo, optional electrically) | SSD1306 0.96-inch 128x64 OLED, 4-pin I2C | 1 | 3.3 V (module accepts 3.3-5 V; use 3.3 V) | ~10-20 mA | I2C, 0x3C | Shows live values, Wi-Fi, battery and error status | Makes the demo self-explanatory and helps debugging in the field | OLED pixels driven by SSD1306 controller over I2C | U5; I2C bus and 3.3 V | 100-225 | High |
| 6 | Push-button (Essential for mode control) | 6x6 mm tactile switch | 1 | 3.3 V logic | <1 mA | GPIO | Toggle display page / sleep-mode marker | Simple user input without a phone | Momentary short to ground; firmware uses internal pull-up | BTN1; GPIO27 to GND | 5-15 | High |
| 7 | I2C pull-up resistors (Essential if breakouts lack them) | 4.7 kΩ, 1/4 W | 2 | - | - | I2C | Pull SDA/SCL high | I2C is open-drain and needs pull-ups | Resistor from line to 3.3 V | R4/R5, only if needed | 2-5 | High |
| 8 | DS18B20 pull-up (Essential) | 4.7 kΩ, 1/4 W | 1 | - | - | 1-Wire | Pull DQ high | 1-Wire bus requires a pull-up | Resistor from DQ to 3.3 V | R1 | 1-3 | High |
| 9 | Decoupling capacitors (Essential) | 100 µF 16 V electrolytic; 10 µF 16 V; 0.1 µF ceramic (x4) | 1 each | - | - | - | Stabilise 5 V and 3.3 V rails; suppress noise | Wi-Fi current bursts can brown out the board | Store charge and filter high-frequency noise | C1 5V_SYS-GND; C2/C3 3V3-GND; C4-C6 near sensors | 20-60 | High |
| 10 | Breadboard (Essential for prototype) | 830-point solderless breadboard | 1 | - | - | - | Build and modify the circuit quickly | No soldering required; easy to debug | Spring contacts connect component leads | Mounts U1-U5 and passives | 90-150 | High |
| 11 | Jumper wires (Essential) | 40-piece M-M and M-F dupont set | 1 set | - | - | - | Connect modules and power rails | Required for breadboard assembly | Copper wires with 2.54 mm headers | Between all modules | 80-150 | High |
| 12 | USB cable (Essential) | USB-A to micro-USB or USB-C, data-capable | 1 | 5 V | Up to 1 A | USB | Power and programming | Must carry data, not charge-only | USB 2.0 cable | J1 to PC/power | 80-150 | High |
| 13 | 5 V power supply (Essential) | 5 V 1 A USB adapter or power bank | 1 | 5 V | 1 A | - | Powers the prototype | ESP32 Wi-Fi peaks need a stable supply | AC-DC adapter or battery bank | J1 | 150-400 | High |
| 14 | Header pins (Essential) | 2.54 mm male/female headers | 1 set | - | - | - | Connect breakouts to breadboard | Some modules ship without soldered headers | Solder or press-fit headers | U2-U5 | 30-80 | High |
| 15 | Enclosure (Essential for final demo) | ABS project box ~100x60x25 mm or 3D-printed | 1 | - | - | - | Protect the circuit and user | Prevents shorts, strain and probe damage | Rigid box with ventilation and finger window | Around the circuit | 150-350 | High |
| 16 | Resistors for battery divider (Optional but recommended with battery) | 100 kΩ, 1/4 W | 2 | - | - | ADC | Scale 4.2 V battery to <3.3 V | GPIO34 cannot take 4.2 V | Voltage divider | R2/R3 to GPIO34 | 2-5 | High |
| 17 | Battery monitoring capacitor (Optional) | 0.1 µF ceramic | 1 | - | - | ADC | Filter ADC noise | Stabilises the divider node | C5 GPIO34-GND | 1-3 | High |

### 6.3 Optional / advanced BOM

| S.No | Component | Model / Part | Qty | Operating voltage | Operating current | Communication | Purpose in the project | Why required | How it works | Where it connects | Est. price (INR) | Availability in India |
|---:|---|---|---:|---|---|---|---|---|---|---|---:|---|
| 18 | Li-ion charger with protection (Optional) | TP4056 module with DW01 + FS8205 protection, micro-USB or USB-C | 1 | 4.5-5.5 V input; 4.2 V charge | Up to 1 A charge (set by RPROG) | - | Charge and protect the 18650 | Li-ion cells must not be charged without protection | Linear charger with constant-current/constant-voltage profile; protection IC trips on over-voltage/over-current | U6; J2 battery, J1 5 V, U7 boost | 50-100 | High |
| 19 | Boost converter (Optional) | MT3608 | 1 | 2-24 V input; output set to 5.1 V | Up to 2 A (thermal limits); ~1 mA quiescent | - | Raise 3.7 V battery to 5 V | ESP32 VIN needs ~5 V for the onboard 3.3 V regulator | Step-up switching regulator | U7; U6 output to U1 VIN | 60-120 | High |
| 20 | Li-ion cell (Optional) | Protected 18650, 2600 mAh, genuine brand | 1 | 3.7 V nominal; 4.2 V full; 2.5-3.0 V cutoff | Load-dependent | - | Portable power | Demonstration without a wall adapter | Rechargeable lithium-ion cell | J2/BT1 through TP4056 | 150-450 | High (verify genuine) |
| 21 | Battery holder (Optional) | 18650 single-cell holder | 1 | - | - | - | Safe cell mounting | Do not solder directly to a cell | Spring contacts | Enclosure | 25-60 | High |
| 22 | Slide switch (Optional) | SPDT, 1 A | 1 | - | - | - | Battery on/off | Prevents drain and provides a safe disconnect | Mechanical switch | SW1 between TP4056 OUT+ and MT3608 IN+ | 10-25 | High |
| 23 | Resettable fuse (Recommended) | PTC 500 mA | 1 | - | - | - | Limit fault current on 5 V input | Protects wiring and battery path | Polymer fuse opens on over-current | F1 in 5 V input | 10-25 | Medium |
| 24 | Schottky diodes (Optional) | SS34, 3 A 40 V | 2 | - | - | - | OR-ing USB and battery boost | Prevents backfeeding between sources | Low-forward-drop diode | D1 USB to 5V_SYS; D2 boost to 5V_SYS | 10-25 each | High |
| 25 | Body-temperature sensor (Advanced) | MAX30205 breakout (or bare IC on custom PCB) | 1 | 2.7-3.6 V | ~600 µA | I2C, 0x48/0x49/0x4F depending on A0-A2 | Contact body-temperature measurement | ±0.1 °C over 37-39 °C; better than DS18B20 | Band-gap sensor with 16-bit ADC and I2C | U8; I2C bus, 3.3 V | 640-1,700 | Low-medium (often out of stock) |
| 26 | IR thermometer (Advanced) | MLX90614 / GY-906 | 1 | 3.3 V (breakout may accept 5 V; use 3.3 V) | ~1.5 mA | I2C, 0x5A | Non-contact skin-surface temperature | Avoids skin contact and probe sterilisation | IR thermopile with internal ADC and DSP | U9; I2C bus, 3.3 V | 800-1,200 | Medium |
| 27 | Custom PCB (Advanced) | 2-layer, ~80x50 mm, 1.6 mm FR4 | 5 pcs | - | - | - | Replace the breadboard | More reliable and presentable | Copper traces replace jumper wires | Whole circuit | 800-2,000 for 5 pcs incl. shipping | Medium (JLCPCB/Indian vendors) |
| 28 | ESD/transient protection (Advanced) | USBLC6-2SC6 or PESD5V0S1BA | 2-3 | - | - | - | Protect I2C/USB lines | Improves robustness in a wearable | Clamps transient voltages | Near connectors | 20-60 | Medium |
| 29 | Secure element (Advanced) | ATECC608A breakout | 1 | 2.0-5.5 V | <1 mA | I2C, 0x60 | Hardware-protected device key | Makes token extraction harder | Cryptographic co-processor | I2C bus | 250-500 | Low-medium |
| 30 | Vibration motor (Optional) | Coin vibration motor + NPN driver | 1 | 3.3 V | 60-100 mA | GPIO/PWM | Haptic feedback for measurement start/stop | Improves usability | Eccentric rotating mass | GPIO26 via transistor | 60-120 | Medium |

### 6.4 Tools and consumables (not part of the device BOM)

| Item | Purpose | Est. price (INR) |
|---|---|---:|
| Digital multimeter | Voltage, continuity, current, resistance checks | 500-1,500 |
| Soldering iron + solder + flux | Header pins and PCB work | 400-1,000 |
| Wire stripper/cutter | Cable preparation | 150-400 |
| Helping hands / tweezers | Assembly | 200-500 |
| Heat-shrink tubing | Insulation and strain relief | 50-150 |
| Double-sided foam tape / hot glue | Mounting sensors and modules | 50-150 |
| Isopropyl alcohol wipes | Cleaning the optical window | 50-100 |
| USB power meter | Current and voltage logging | 300-800 |
| Pulse oximeter (reference) | Validation only, not part of the device | 800-1,500 |
| Digital thermometer (reference) | DS18B20 validation in a water bath | 150-400 |

---

## 7. Detailed Explanation of Every Component

The structure below follows the requested **A-O** format. It is written to be beginner-friendly but technically accurate. Where a value depends on the exact breakout board, the text says so explicitly.

### 7.1 ESP32 DevKit V1 (U1)

**A. Component name and model**  
ESP32 DevKit V1, 30-pin development board based on the ESP32-WROOM-32 module. Common clones use the same pinout but different USB-UART chips and regulators; verify the board in hand.

**B. What is this component?**  
A microcontroller development board with a dual-core 32-bit Xtensa LX6 processor, 520 KB SRAM, 4 MB flash (typical), 2.4 GHz Wi-Fi, Bluetooth Classic/BLE, and a USB-to-UART bridge for programming.

**C. Why is it required in our project?**  
It is the edge computer. It reads the sensors, runs the heart-rate/SpO2 and activity algorithms, connects to Wi-Fi, and sends JSON to the backend. It also drives the OLED and handles the button.

**D. What is its primary purpose?**  
Acquire sensor data reliably, validate it, attach a timestamp, and transmit it securely. It also provides local status feedback.

**E. How does it work internally?**  
The ESP32-WROOM-32 contains the ESP32 SoC, a 2.4 GHz radio, flash memory, and an antenna. The devkit adds a 3.3 V regulator (usually AMS1117), USB-UART bridge, reset/boot buttons and pin headers. Firmware runs on one or both cores; Wi-Fi and TCP/IP are handled by the ESP-IDF/Arduino core.

**F. What data does it collect or process?**  
It collects raw PPG samples from the MAX30102, accelerometer/gyroscope samples from the MPU6050, temperature from the DS18B20, button state, battery voltage (optional), Wi-Fi RSSI, and its own uptime/firmware version. It processes these into heart rate, SpO2 estimate, activity level, estimated steps, movement index, temperature and status.

**G. Operating voltage and current**  
3.3 V logic and I/O. The board is powered from 5 V USB or the 5 V `VIN` pin; an onboard regulator produces 3.3 V. Average current is roughly 80-120 mA with Wi-Fi active; peaks during transmission can reach several hundred milliamps. Budget a 5 V 1 A supply.

**H. Communication interface**  
Wi-Fi 802.11 b/g/n (2.4 GHz), UART0 for programming/serial debug, I2C (GPIO21/22), GPIO, ADC, PWM. It does not support 5 GHz Wi-Fi.

**I. How to connect it to the circuit**  
Place it across the breadboard centre channel so the two pin rows are on opposite halves. Connect 5 V to `VIN`, common ground to `GND`, sensors to the 3.3 V pin, I2C to GPIO21/22, DS18B20 to GPIO4, button to GPIO27, and the battery divider (optional) to GPIO34.

**J. Exact pin connections**  
See §12. Key pins: `3V3` → 3.3 V rail; `GND` → ground rail; `VIN` → 5V_SYS; `GPIO21` → SDA; `GPIO22` → SCL; `GPIO4` → DS18B20 DQ; `GPIO27` → button; `GPIO34` → battery divider; `GPIO2` → onboard LED (do not load externally).

**K. What happens when the system is switched ON?**  
The regulator powers the 3.3 V rail. The ESP32 boots from flash, runs `setup()`, starts Serial at 115200, initialises I2C, scans for sensors, initialises the OLED, connects to Wi-Fi, synchronises time via NTP, and enters `loop()`. The onboard LED may blink during connection.

**L. How does it communicate with other components?**  
I2C for MAX30102, MPU6050 and OLED; 1-Wire for DS18B20; GPIO for the button and battery divider; Wi-Fi for the backend.

**M. How is the collected information transmitted to the software platform?**  
The firmware builds a JSON object and sends an HTTP/HTTPS POST to `/api/v1/iot/ingest` with `Authorization: Bearer <deviceToken>`. The gateway forwards it to the IoT service, which validates and stores it and emits a Socket.IO event.

**N. Limitations and possible technical problems**  
- 2.4 GHz only; congested Wi-Fi can cause retries.
- GPIO34-39 are input-only and cannot use internal pull-ups.
- GPIO6-11 are connected to flash and must not be used.
- GPIO0, 2, 12, 15 are boot-strapping pins; external loads can prevent boot.
- The onboard AMS1117 can overheat if the 5 V input is high and current is high; keep the supply near 5 V.
- ADC is not perfectly linear; calibrate the battery divider.
- Wi-Fi transmission causes current spikes; use a stout 5 V supply and decoupling.
- The antenna must not be enclosed in metal or pressed against the battery.

**O. Testing and troubleshooting procedures**  
1. Power from USB only; measure 3.3 V at the `3V3` pin.
2. Upload a blink sketch; confirm the board is detected.
3. Run an I2C scanner; expect 0x57, 0x68, 0x3C (and 0x48/0x49/0x4F if MAX30205 is used).
4. Check Wi-Fi RSSI in serial logs; keep better than -75 dBm for the demo.
5. If the board reboots during transmission, add a 100 µF capacitor at 5V_SYS and use a 1 A supply.
6. If it will not boot with sensors attached, disconnect GPIO0/2/12/15 loads and retest.
7. If Wi-Fi connects but HTTP fails, check gateway URL, port, token and TLS certificate.

### 7.2 MAX30102 heart rate and SpO2 sensor (U2)

**A. Component name and model**  
MAX30102 pulse-oximetry and heart-rate sensor breakout (commonly GY-MAX30102 or a similar board). The IC is the Analog Devices/Maxim MAX30102.

**B. What is this component?**  
An integrated optical biosensor containing red and infrared LEDs, a photodetector, optical filters, and a low-noise 18-bit ADC with an I2C interface. It measures reflected light from tissue (photoplethysmography, PPG).

**C. Why is it required in our project?**  
It provides the heart-rate and SpO2 estimates that make the device a health-monitoring prototype rather than a motion tracker.

**D. What is its primary purpose?**  
Detect the pulsatile component of blood volume in a fingertip and estimate heart rate and blood oxygen saturation from the red/infrared signal ratio.

**E. How does it work internally?**  
The red (~660 nm) and infrared (~880 nm) LEDs illuminate the skin. Oxygenated and deoxygenated haemoglobin absorb the two wavelengths differently. The photodetector measures the reflected light. The AC pulsatile component comes from arterial volume changes with each heartbeat; the DC component comes from tissue, bone and venous blood. The ratio of the normalised AC/DC values at the two wavelengths is used to estimate SpO2. Heart rate is derived from the period between PPG peaks.

**F. What data does it collect or process?**  
Raw red and IR ADC samples at a configured sample rate (50-3200 Hz; this design uses 100 Hz), FIFO samples, part ID, and derived heart rate/SpO2/signal quality computed by the ESP32.

**G. Operating voltage and current**  
The bare IC core supply is 1.8 V and the LED supply is 3.1-5.0 V. Most breakouts accept 3.3-5 V on `VIN` and include a 1.8 V regulator. **Use 3.3 V on `VIN`** so the I2C pull-ups cannot pull the bus to 5 V. IC current is about 0.6 mA typical, plus LED current; average module current is roughly 10-30 mA depending on LED amplitude and duty cycle.

**H. Communication interface**  
I2C, 7-bit address **0x57**, up to 400 kHz. Interrupt output `INT` is optional; this design polls the FIFO.

**I. How to connect it to the ESP32**  
Connect `VIN` to 3.3 V, `GND` to ground, `SDA` to GPIO21, `SCL` to GPIO22. Leave `INT` unconnected (or connect to an input-only GPIO if you want interrupts). Do not connect the 5 V pin to the I2C lines.

**J. Exact pin connections**  
| MAX30102 breakout pin | ESP32 pin | Note |
|---|---|---|
| VIN | 3V3 | Use 3.3 V, not 5 V |
| GND | GND | Common ground |
| SDA | GPIO21 | I2C data |
| SCL | GPIO22 | I2C clock |
| INT | NC | Optional; not used in basic firmware |

Some boards label the LED supply separately (`VLED`) and the logic supply (`VDD`). If both are broken out, connect both to 3.3 V unless the board documentation explicitly requires a different LED voltage. Verify with the seller's schematic.

**K. What happens when the system is switched ON?**  
The firmware resets the sensor, reads the part ID (expected 0x15 for MAX30102), configures the FIFO (4-sample average, 100 Hz, 18-bit, 411 µs pulse width), sets LED currents, and starts sampling. The OLED shows `--` until a finger is detected and a valid estimate is computed.

**L. How does it communicate with other components?**  
It shares the I2C bus with the MPU6050 and OLED. The ESP32 reads its FIFO and computes the values; the sensor does not talk to the other sensors directly.

**M. How is the collected information transmitted to the software platform?**  
The ESP32 sends derived `heartRate`, `spo2` and `signalQuality` fields in the JSON payload. Raw PPG samples are not sent in the basic build because of bandwidth and privacy; they can be logged locally for research if consent is obtained.

**N. Limitations and possible technical problems**  
- Motion artifacts: any finger/hand movement corrupts the signal.
- Ambient light: direct sunlight or strong lamps can saturate the detector.
- Poor perfusion: cold hands, low blood pressure, Raynaud's phenomenon.
- Skin characteristics: skin tone, tattoos, nail polish, dirt, moisture.
- Placement: too much or too little pressure changes the signal.
- Irregular rhythms: the peak detector may mis-count in atrial fibrillation or frequent ectopy.
- SpO2 calibration: the ratio-of-ratios curve is empirical and not individually calibrated; the result is a wellness estimate.
- The sensor is not a medical oximeter and must not be used for diagnosis.
- The breakout's 1.8 V regulator and level shifting vary; some cheap boards are not 5 V-safe on I2C.

**O. Testing and troubleshooting procedures**  
1. Run an I2C scanner; confirm 0x57.
2. Read the part ID; if it is not 0x15, the board may be a MAX30100/MAX30105 clone or faulty.
3. Cover the window; the IR DC value should rise when a finger is present.
4. Compare at rest with a commercial pulse oximeter; record paired values and compute mean absolute error.
5. If the value jumps randomly, reduce LED current, improve finger contact, shield ambient light, and check for motion.
6. If the bus hangs, power off, check SDA/SCL for shorts, remove extra pull-ups, and retry at 100 kHz.
7. Clean the window with an isopropyl wipe; do not scratch the glass.

### 7.3 MPU6050 motion sensor (U3)

**A. Component name and model**  
MPU6050 6-axis IMU on a GY-521 breakout.

**B. What is this component?**  
A MEMS accelerometer (3 axes) and gyroscope (3 axes) with 16-bit ADCs, a digital motion processor (DMP), a 1024-byte FIFO and an I2C interface.

**C. Why is it required in our project?**  
It provides physical activity, movement intensity, estimated steps and sleep-movement patterns. It also helps flag motion artifacts during PPG measurement.

**D. What is its primary purpose?**  
Measure acceleration and rotation so the firmware can classify activity and estimate steps/movement.

**E. How does it work internally?**  
MEMS proof masses move under acceleration/rotation, changing capacitance. The chip digitises the signals with 16-bit ADCs. The accelerometer measures gravity plus motion; the gyroscope measures angular rate. The DMP can run sensor fusion, but this project reads raw data for transparency and simplicity.

**F. What data does it collect or process?**  
Acceleration in m/s² (or g), angular rate in °/s, die temperature (not accurate for room temperature), and derived activity level, movement index, step estimate and sleep-movement marker.

**G. Operating voltage and current**  
The bare chip is 2.375-3.46 V; the GY-521 breakout has a 3.3 V regulator and accepts 3.3-5 V on VCC. **Use 3.3 V** because the breakout's I2C pull-ups may reference VCC. Current is about 3.9 mA typical, 5 µA in sleep.

**H. Communication interface**  
I2C, up to 400 kHz, address **0x68** with AD0 low (0x69 with AD0 high).

**I. How to connect it to the ESP32**  
`VCC` to 3.3 V, `GND` to ground, `SDA` to GPIO21, `SCL` to GPIO22, `AD0` to ground, `INT` unconnected (optional). Leave `XDA`/`XCL` unconnected.

**J. Exact pin connections**  
| MPU6050 pin | ESP32 pin | Note |
|---|---|---|
| VCC | 3V3 | Use 3.3 V |
| GND | GND | Common ground |
| SDA | GPIO21 | I2C data |
| SCL | GPIO22 | I2C clock |
| AD0 | GND | Sets address 0x68 |
| INT | NC | Optional data-ready interrupt |
| XDA/XCL | NC | Auxiliary bus, unused |

**K. What happens when the system is switched ON?**  
The firmware wakes the MPU6050 from sleep (it starts in sleep mode), sets accelerometer range (±2 g or ±4 g), gyro range (±250 °/s), digital low-pass filter, and sample rate. It then samples at 50 Hz.

**L. How does it communicate with other components?**  
It shares the I2C bus. The ESP32 reads it and combines activity data with PPG quality (high motion reduces PPG confidence).

**M. How is the collected information transmitted to the software platform?**  
The ESP32 sends `steps` (delta since last report), `stepsTotal` (session total), `activityLevel`, `movementIndex`, and optionally `sleepMode`/`sleepMovementIndex`. Raw acceleration is not sent continuously.

**N. Limitations and possible technical problems**  
- Step counting from a wrist/desk accelerometer is approximate; arm swings, vehicle vibration and hand shaking cause false counts.
- The gyroscope drifts if integrated; this project does not rely on absolute orientation.
- The DMP firmware is not used, so no built-in pedometer.
- Mounting looseness adds noise.
- The chip is obsolete/legacy but widely cloned; quality varies.
- Temperature output is die temperature, not ambient.
- It cannot perform sleep staging; only movement can be inferred.

**O. Testing and troubleshooting procedures**  
1. Run an I2C scanner; confirm 0x68.
2. Read `WHO_AM_I` (0x75); expect 0x68 for MPU6050 (clones may differ).
3. If all readings are zero, write 0 to `PWR_MGMT_1` (0x6B) to wake it.
4. Place the device flat; acceleration magnitude should be about 9.81 m/s².
5. Shake gently; the magnitude and movement index should change.
6. Walk 100 steps; compare the estimate with a manual count and tune the threshold/refractory.
7. If readings are noisy, lower the digital low-pass filter bandwidth and secure the mounting.

### 7.4 DS18B20 temperature probe (U4)

**A. Component name and model**  
DS18B20 digital thermometer in a waterproof stainless-steel probe, 3-wire, 1 m cable.

**B. What is this component?**  
A digital temperature sensor with a factory-programmed 64-bit ROM address, a band-gap temperature sensor, a 12-bit ADC and a 1-Wire interface.

**C. Why is it required in our project?**  
It provides a low-cost temperature channel for skin-surface or ambient monitoring and demonstrates digital sensor interfacing.

**D. What is its primary purpose?**  
Measure the temperature of the probe tip and report it digitally, without an external ADC.

**E. How does it work internally?**  
The band-gap sensor produces a voltage proportional to temperature. The ADC converts it to a 16-bit signed value with 0.0625 °C resolution at 12 bits. The 1-Wire interface uses a single data line with a reset/presence pulse and time-slotted bits. Conversion takes up to 750 ms at 12-bit resolution.

**F. What data does it collect or process?**  
Temperature in °C, the 64-bit ROM ID, and configuration/resolution. The ESP32 labels it as `skinTemperatureC` or `ambientTemperatureC`.

**G. Operating voltage and current**  
3.0-5.5 V. Active current is about 1 mA during conversion; standby is sub-microamp. It can be parasite-powered, but this design uses 3-wire powered mode for reliability.

**H. Communication interface**  
1-Wire (single data line plus ground, with a 4.7 kΩ pull-up to 3.3 V).

**I. How to connect it to the ESP32**  
Red wire to 3.3 V, black wire to ground, yellow/white data wire to GPIO4. Add a 4.7 kΩ resistor between the data wire and 3.3 V. Do not rely on the internal pull-up.

**J. Exact pin connections**  
| DS18B20 wire | ESP32 pin | Note |
|---|---|---|
| Red (VDD) | 3V3 | 3-wire powered mode |
| Black (GND) | GND | Common ground |
| Yellow/white (DQ) | GPIO4 | 1-Wire data |
| R1 4.7 kΩ | DQ to 3V3 | Pull-up |

**K. What happens when the system is switched ON?**  
The firmware initialises the 1-Wire bus, searches for devices, reads the ROM address, sets 12-bit resolution, and requests a conversion every 5 seconds. The first reading may be the power-on value (85 °C) and must be discarded.

**L. How does it communicate with other components?**  
It uses its own GPIO and does not share the I2C bus. The ESP32 reads it independently.

**M. How is the collected information transmitted to the software platform?**  
The ESP32 sends `skinTemperatureC` or `ambientTemperatureC` with a `temperatureSource` field in the JSON payload.

**N. Limitations and possible technical problems**  
- It measures the probe tip, not core body temperature.
- Skin contact is affected by ambient air, sweat, clothing and probe placement.
- The stainless-steel probe has thermal mass and responds slowly (tens of seconds).
- Long cables can cause 1-Wire errors; use twisted pair and a strong pull-up.
- Counterfeit DS18B20 parts are common; buy from a reputable supplier.
- The 85 °C power-on value must be rejected.
- Waterproof does not mean body-implantable or autoclavable.

**O. Testing and troubleshooting procedures**  
1. Run a 1-Wire scanner; confirm the ROM address is found.
2. Read room temperature; compare with a reference thermometer (within ±0.5 °C after stabilisation).
3. Stir the probe in a 35-40 °C water bath; compare with a calibrated thermometer. Do not immerse the cable end or connector.
4. If readings are -127 °C or 85 °C, check wiring, pull-up and conversion timing.
5. If the reading is unstable, shorten the cable, add a 0.1 µF capacitor across VDD/GND near the probe, and avoid running the cable next to the Wi-Fi antenna.
6. Clean and dry the probe between users; use a disinfectant wipe on the stainless steel only.

### 7.5 SSD1306 OLED display (U5)

**A. Component name and model**  
0.96-inch 128x64 monochrome OLED module with SSD1306 controller, 4-pin I2C interface.

**B. What is this component?**  
A small self-emitting OLED display module with an I2C controller.

**C. Why is it required in our project?**  
It provides local feedback so the device can be demonstrated and debugged without opening a laptop. It shows whether the sensors, Wi-Fi and battery are working.

**D. What is its primary purpose?**  
Display live values and status: heart rate, SpO2, temperature, steps, Wi-Fi RSSI, battery, errors.

**E. How does it work internally?**  
The SSD1306 controller has a display RAM (GDDRAM) organised in pages/columns. The ESP32 writes pixel data over I2C; the controller scans the OLED matrix. The module includes a charge pump for the OLED panel.

**F. What data does it collect or process?**  
It does not collect data; it displays data provided by the ESP32.

**G. Operating voltage and current**  
3.3 V (many modules accept 3.3-5 V). Current is roughly 10-20 mA depending on the number of lit pixels.

**H. Communication interface**  
I2C, address **0x3C** (some modules 0x3D), up to 400 kHz.

**I. How to connect it to the ESP32**  
`VCC` to 3.3 V, `GND` to ground, `SDA` to GPIO21, `SCL` to GPIO22. Use short wires.

**J. Exact pin connections**  
| OLED pin | ESP32 pin | Note |
|---|---|---|
| VCC | 3V3 | Use 3.3 V |
| GND | GND | Common ground |
| SDA | GPIO21 | I2C data |
| SCL | GPIO22 | I2C clock |

**K. What happens when the system is switched ON?**  
The firmware initialises U8g2/Adafruit SSD1306, clears the display, shows a boot screen, then updates values every second.

**L. How does it communicate with other components?**  
It shares the I2C bus with the sensors. It only receives display data; it does not affect sensor readings except through bus traffic and heat.

**M. How is the collected information transmitted to the software platform?**  
It is not transmitted; it is a local display. The same values are sent by the ESP32 to the backend.

**N. Limitations and possible technical problems**  
- I2C address conflicts (0x3C vs 0x3D).
- Some 7-pin modules are configured for SPI by default; the 4-pin module is the I2C version.
- OLED burn-in if the same static image is shown for long periods; use a screensaver or dim.
- The display and its charge pump add heat near the MAX30102; keep them separated.
- Long I2C wires can cause garbage or a blank screen.

**O. Testing and troubleshooting procedures**  
1. Run an I2C scanner; confirm 0x3C.
2. Run the U8g2 or Adafruit example; if blank, try 0x3D.
3. Check contrast/charge-pump settings in the library constructor.
4. If the display works alone but not with sensors, check total pull-up resistance and bus wiring.
5. If the display flickers, reduce the update rate and shorten the wires.

### 7.6 Push-button (BTN1)

**A. Component name and model**  
6x6 mm tactile momentary push-button.

**B. What is this component?**  
A mechanical switch that closes a circuit while pressed.

**C. Why is it required in our project?**  
It lets the user change display pages and mark a sleep/rest period without needing a phone.

**D. What is its primary purpose?**  
Provide a simple, debounced digital input.

**E. How does it work internally?**  
Pressing the button connects its two terminals. The ESP32 uses an internal pull-up so the pin reads HIGH when released and LOW when pressed. Firmware debounces for 30-50 ms.

**F. What data does it collect or process?**  
Button press/release events.

**G. Operating voltage and current**  
3.3 V logic; current is less than 1 mA through the internal pull-up.

**H. Communication interface**  
GPIO digital input.

**I. How to connect it to the ESP32**  
One terminal to GPIO27, the other to ground. No external resistor is required if the internal pull-up is enabled.

**J. Exact pin connections**  
| Button terminal | ESP32 pin | Note |
|---|---|---|
| Terminal 1 | GPIO27 | Input with `INPUT_PULLUP` |
| Terminal 2 | GND | Active low |

**K. What happens when the system is switched ON?**  
The firmware configures GPIO27 as an input with pull-up and reads it in the loop with debounce.

**L. How does it communicate with other components?**  
It only signals the ESP32; the ESP32 changes the OLED page or sleep-mode flag.

**M. How is the collected information transmitted to the software platform?**  
The resulting mode (`sleepMode`) is included in the JSON payload; the raw button event is not sent.

**N. Limitations and possible technical problems**  
- Switch bounce can cause multiple events; debounce in firmware.
- Long wires pick up noise; keep the button close or add a 100 nF capacitor to ground.
- A stuck button can prevent sleep or change modes unexpectedly.

**O. Testing and troubleshooting procedures**  
1. Print the raw pin state in serial; it should be 1 when released and 0 when pressed.
2. Press 20 times; the debounced count should match.
3. If the count is erratic, add debounce time and a capacitor.

### 7.7 Supporting passives: resistors and capacitors

**A. Component name and model**  
R1 4.7 kΩ 1/4 W (DS18B20 pull-up); R4/R5 4.7 kΩ (I2C pull-ups, only if needed); R2/R3 100 kΩ (battery divider); C1 100 µF 16 V electrolytic; C2 10 µF 16 V; C3-C6 0.1 µF ceramic.

**B. What are these components?**  
Passive components that set bus levels, divide voltage, filter noise and store charge.

**C. Why are they required?**  
- The DS18B20 1-Wire bus will not work reliably without a pull-up.
- I2C is open-drain and needs pull-ups.
- The battery voltage must be scaled below 3.3 V before the ADC.
- Wi-Fi current bursts need bulk and decoupling capacitance.

**D. What is their primary purpose?**  
Signal integrity, voltage scaling and power stability.

**E. How do they work internally?**  
Resistors limit current and set logic levels. Capacitors store charge and shunt high-frequency noise to ground. The battery divider scales 4.2 V to 2.1 V at the ADC.

**F. What data do they collect or process?**  
They do not collect data; they condition signals.

**G. Operating voltage and current**  
Resistors are rated for the rail voltage; 1/4 W is ample. Capacitors must be rated above the rail (16 V for 5 V, 50 V for 3.3 V ceramics).

**H. Communication interface**  
Not applicable; they are passive.

**I. How to connect them**  
R1 between DS18B20 DQ and 3.3 V. R4 between SDA and 3.3 V, R5 between SCL and 3.3 V (only if the bus lacks pull-ups). R2 from BAT+ to GPIO34, R3 from GPIO34 to GND. C1 across 5V_SYS and GND; C2/C3 across 3.3 V and GND; 0.1 µF near each sensor's VCC/GND.

**J. Exact pin connections**  
See §12 and the schematic in §9.

**K. What happens when the system is switched ON?**  
The pull-ups bring idle bus lines high; the divider produces a safe ADC voltage; the capacitors absorb the initial current surge.

**L. How do they communicate with other components?**  
They are part of the electrical network; they do not send data.

**M. How is the collected information transmitted?**  
Not applicable.

**N. Limitations and possible technical problems**  
- Too many I2C pull-ups in parallel can make the bus too strong; measure the effective resistance.
- A 100 kΩ/100 kΩ divider draws about 21 µA at 4.2 V, which is negligible.
- Electrolytic capacitors have polarity; reversing them can damage the capacitor.
- Ceramic capacitor voltage coefficient can reduce effective capacitance; use X7R and a higher voltage rating.

**O. Testing and troubleshooting procedures**  
1. Measure 3.3 V and 5 V rails with a multimeter.
2. Measure the effective SDA/SCL pull-up resistance with power off; expect roughly 1.2-10 kΩ depending on the boards.
3. Measure the divider output at the battery voltage; it should be half the battery voltage.
4. Check capacitor polarity and solder joints.

### 7.8 TP4056 charging and protection module (U6, optional)

**A. Component name and model**  
TP4056 linear Li-ion charger module with DW01 protection and dual MOSFET (FS8205), often sold as "TP4056 1A with protection".

**B. What is this component?**  
A charging module for a single 18650 cell, with over-charge, over-discharge, over-current and short-circuit protection on protected versions.

**C. Why is it required?**  
For a portable battery build, the cell must be charged safely and protected from abuse.

**D. What is its primary purpose?**  
Charge the 18650 at a controlled current/voltage and protect the cell and load.

**E. How does it work internally?**  
The TP4056 uses a constant-current/constant-voltage profile: it charges at a current set by `RPROG` until the cell reaches 4.2 V, then holds 4.2 V while current tapers. The DW01 monitors cell voltage and current and drives the MOSFETs to disconnect the cell on fault.

**F. What data does it collect or process?**  
It does not report data to the MCU. It has status LEDs (charging/full) and protection behaviour.

**G. Operating voltage and current**  
Input 4.5-5.5 V; charge voltage 4.2 V; charge current up to 1 A (module default, set by `RPROG`; 1.2 kΩ ≈ 1 A). The module gets warm at 1 A.

**H. Communication interface**  
None.

**I. How to connect it**  
Battery `B+`/`B-` to the cell (through a holder, never soldered directly to a bare cell). `IN+`/`IN-` to a 5 V USB source. `OUT+`/`OUT-` to the boost converter/load. Use a switch and fuse as shown.

**J. Exact pin connections**  
| TP4056 module pad | Connection |
|---|---|
| IN+ | 5 V USB input (after fuse) |
| IN- | GND |
| B+ | 18650 positive (holder) |
| B- | 18650 negative (holder) |
| OUT+ | SW1 → MT3608 IN+ |
| OUT- | GND |

**K. What happens when the system is switched ON?**  
With USB connected, the charge LED lights and the cell charges. With USB removed, the cell powers the boost converter through `OUT+`. The protection IC disconnects the cell if voltage/current is unsafe.

**L. How does it communicate with other components?**  
It supplies power; it does not communicate data.

**M. How is the collected information transmitted?**  
Not applicable.

**N. Limitations and possible technical problems**  
- Most TP4056 modules do **not** provide true power-path/load sharing. Running a load while charging can confuse the charge termination and heat the module.
- The module is linear; at 5 V input and 1 A charge it dissipates significant heat.
- Cheap modules may use counterfeit protection ICs.
- Do not use an unprotected cell with a "protection" module that lacks the DW01/MOSFET components.
- Reverse polarity can destroy the module and the cell.

**O. Testing and troubleshooting procedures**  
1. With no battery, measure 4.2 V at `B+`/`B-` (open-circuit charge voltage) briefly; do not leave a cell disconnected while charging.
2. Insert a protected cell; confirm the charge LED.
3. Measure charge current with a USB meter; it should be near the designed value.
4. Confirm the module does not exceed ~50-60 °C during charge.
5. Test protection with a dummy load only if supervised; never short a cell intentionally.

### 7.9 MT3608 boost converter (U7, optional)

**A. Component name and model**  
MT3608 2 A step-up (boost) converter module.

**B. What is this component?**  
A DC-DC boost converter that raises the 3.0-4.2 V battery voltage to a regulated 5 V.

**C. Why is it required?**  
The ESP32 devkit's `VIN` expects approximately 5 V for its onboard 3.3 V regulator. A single 18650 is below that.

**D. What is its primary purpose?**  
Provide a stable 5 V rail from the battery.

**E. How does it work internally?**  
It switches an inductor with a MOSFET, stores energy, and transfers it to the output capacitor at a higher voltage. Feedback compares the output to an internal reference and adjusts the duty cycle. The module has a multi-turn potentiometer to set the output.

**F. What data does it collect or process?**  
None; it regulates voltage.

**G. Operating voltage and current**  
Input 2-24 V; output up to 28 V; module rated up to 2 A with thermal limits. Set the output to **5.1 V** before connecting the ESP32. Quiescent current is about 1 mA.

**H. Communication interface**  
None.

**I. How to connect it**  
`IN+` from TP4056 `OUT+` through switch/fuse; `IN-` to GND; `OUT+` to a Schottky diode then 5V_SYS; `OUT-` to GND. Add a 100 µF capacitor at the output.

**J. Exact pin connections**  
| MT3608 pad | Connection |
|---|---|
| IN+ | SW1 from TP4056 OUT+ |
| IN- | GND |
| OUT+ | D2 SS34 anode; D2 cathode → 5V_SYS |
| OUT- | GND |
| Potentiometer | Set 5.1 V before load |

**K. What happens when the system is switched ON?**  
The boost converter starts and raises the output. If the set voltage is too high, it can damage the ESP32. **Always set the voltage with a multimeter before connecting the load.**

**L. How does it communicate with other components?**  
It supplies power.

**M. How is the collected information transmitted?**  
Not applicable.

**N. Limitations and possible technical problems**  
- Output voltage can be accidentally changed by the potentiometer.
- Boost converters are noisy; add capacitors and keep away from the PPG sensor.
- Efficiency drops at high current; the module may overheat.
- No reverse-polarity protection on many modules.
- The output must not be connected to USB 5 V without OR-ing diodes.

**O. Testing and troubleshooting procedures**  
1. Connect a 5 V source to the input, leave the output unloaded, and set the potentiometer to 5.1 V with a multimeter.
2. Add a 100 Ω load and confirm the voltage stays near 5.1 V.
3. Connect the ESP32 and confirm 3.3 V at the devkit.
4. Check temperature under load; add ventilation if hot.
5. If the ESP32 browns out, use a larger input capacitor and a shorter, thicker wire.

### 7.10 18650 lithium-ion cell (BT1, optional)

**A. Component name and model**  
Protected 18650 Li-ion cell, 2600 mAh, genuine brand (for example Samsung/LG/Panasonic/DMEGC), with a protection circuit.

**B. What is this component?**  
A rechargeable lithium-ion cylindrical cell with a nominal voltage of 3.7 V.

**C. Why is it required?**  
For portable demonstrations without a wall outlet.

**D. What is its primary purpose?**  
Store energy for the device.

**E. How does it work internally?**  
Lithium ions move between a graphite anode and a metal-oxide cathode during charge/discharge. The cell must never be over-charged above 4.2 V, over-discharged below ~2.5-3.0 V, shorted, crushed, or heated.

**F. What data does it collect or process?**  
None; the battery voltage is measured by the ESP32 through the divider.

**G. Operating voltage and current**  
3.7 V nominal; 4.2 V full; 2.5-3.0 V cutoff. A 2600 mAh cell can supply the device's average current for many hours, but the boost converter and ESP32 peaks matter.

**H. Communication interface**  
None.

**I. How to connect it**  
Insert into a proper 18650 holder; connect the holder to TP4056 `B+`/`B-`. Never solder directly to a bare cell. Use a protected cell or a protection module.

**J. Exact pin connections**  
| Cell | Connection |
|---|---|
| Positive | Holder + → TP4056 B+ |
| Negative | Holder - → TP4056 B- |

**K. What happens when the system is switched ON?**  
The cell powers the TP4056 output and boost converter. The ESP32 reads the divided voltage and reports battery percentage.

**L. How does it communicate with other components?**  
It supplies power; the divider reports voltage.

**M. How is the collected information transmitted?**  
`batteryVoltage` and `batteryPercent` are included in the JSON payload.

**N. Limitations and possible technical problems**  
- Fake cells are common; capacity may be far below the label.
- Cells age; capacity drops after hundreds of cycles.
- Cold temperature reduces capacity.
- A protected cell adds length; check the holder fit.
- Never charge a swollen, dented or leaking cell.
- Never connect the cell backwards.

**O. Testing and troubleshooting procedures**  
1. Measure the cell voltage; it should be 3.0-4.2 V.
2. Charge with the TP4056 and confirm the full LED.
3. Discharge with a known load and estimate capacity; do not go below 3.0 V.
4. Check for heat/swelling during charge; stop immediately if abnormal.
5. Store at ~3.7-3.8 V if unused for months.

### 7.11 Breadboard, PCB, jumpers, USB cable, connectors and enclosure

**A. Component names and models**  
830-point breadboard; 2.54 mm jumper wires; USB data cable; 2.54 mm headers; ABS enclosure or 3D-printed case; optional custom 2-layer PCB.

**B. What are these components?**  
Mechanical and interconnect parts that hold the circuit together and protect it.

**C. Why are they required?**  
Without them the circuit cannot be assembled, programmed or safely handled.

**D. What is their primary purpose?**  
Reliable electrical connections, programming/power, and physical protection.

**E. How do they work internally?**  
The breadboard uses spring clips; jumper wires are copper conductors; headers adapt module pads to 2.54 mm spacing; the enclosure isolates the circuit from touch and strain.

**F. What data do they collect or process?**  
None.

**G. Operating voltage and current**  
Must be rated for 5 V and at least 1 A. USB cable must be data-capable, not charge-only.

**H. Communication interface**  
USB for programming; the rest are passive.

**I. How to connect them**  
Mount the ESP32 across the centre channel, sensors on either side, power rails at top/bottom. Keep the antenna end overhanging. Use short jumpers for I2C.

**J. Exact pin connections**  
Mechanical; see §9 and §12.

**K. What happens when the system is switched ON?**  
The breadboard distributes power and signals; the enclosure keeps fingers away from live parts.

**L. How do they communicate with other components?**  
They carry power and signals.

**M. How is the collected information transmitted?**  
Not applicable.

**N. Limitations and possible technical problems**  
- Breadboard contacts are not reliable long-term; intermittent faults are common.
- Jumper wires can break inside the insulation.
- USB charge-only cables will not program the board.
- A metal enclosure blocks Wi-Fi; use plastic or provide an antenna opening.
- A 3D-printed case may not be skin-safe or heat-resistant; use appropriate filament and finish.

**O. Testing and troubleshooting procedures**  
1. Wiggle each jumper while watching the serial log; replace intermittent wires.
2. Check continuity from module pin to ESP32 pin with a multimeter.
3. Try a known-good USB data cable.
4. Confirm the ESP32 antenna is not covered by metal or the battery.
5. Add strain relief to the USB and probe cables.

### 7.12 Optional MAX30205 body-temperature sensor (U8)

**A. Component name and model**  
MAX30205 human-body temperature sensor, ideally on a breakout board. Bare IC: 8-pin TDFN 3x3 mm with exposed pad.

**B. What is this component?**  
A digital contact-temperature sensor designed for body-temperature measurement, with 16-bit resolution (0.00390625 °C/LSB) and ±0.1 °C accuracy over 37-39 °C.

**C. Why is it required?**  
It is a better temperature sensor than the DS18B20 for contact body-temperature measurement, but it is optional because of cost and availability.

**D. What is its primary purpose?**  
Measure the temperature of a surface in good thermal contact with the skin.

**E. How does it work internally?**  
A band-gap temperature sensor is digitised by a 16-bit ADC. The I2C interface exposes temperature, configuration, hysteresis and over-temperature registers. Address pins A0/A1/A2 select the 7-bit address.

**F. What data does it collect or process?**  
Temperature in °C, over-temperature alarm status.

**G. Operating voltage and current**  
2.7-3.3 V; about 600 µA typical; shutdown ~3.5 µA.

**H. Communication interface**  
I2C, up to 400 kHz. Address depends on A0/A1/A2. With all three to GND, the datasheet address byte is 0x90, i.e. 7-bit **0x48**. Some breakouts default to **0x49** or **0x4F**; scan the bus.

**I. How to connect it**  
`VDD` to 3.3 V, `GND` to ground, `SDA` to GPIO21, `SCL` to GPIO22. Tie A0/A1/A2 to GND for 0x48 (or follow the breakout's documented default). Add a 0.1 µF bypass capacitor at VDD.

**J. Exact pin connections**  
| MAX30205 pin | ESP32 pin | Note |
|---|---|---|
| VDD | 3V3 | 2.7-3.3 V only |
| GND | GND | Common ground |
| SDA | GPIO21 | I2C data |
| SCL | GPIO22 | I2C clock |
| A0 | GND | Address select |
| A1 | GND | Address select |
| A2 | GND | Address select |
| OS | NC | Optional over-temperature interrupt |

**K. What happens when the system is switched ON?**  
The firmware scans 0x48/0x49/0x4F, configures continuous conversion, waits for the first conversion, and reads the temperature register.

**L. How does it communicate with other components?**  
It shares the I2C bus. It does not conflict with 0x57, 0x68 or 0x3C.

**M. How is the collected information transmitted?**  
`bodyTemperatureC` (contact) with a source label, plus `temperatureQuality`.

**N. Limitations and possible technical problems**  
- Good thermal contact is essential; an air gap makes the reading meaningless.
- The sensor measures its own package temperature, which is influenced by the enclosure and ambient air.
- It is not a core-temperature thermometer.
- Breakouts are expensive/out of stock in India.
- Address pins must not float.
- Self-heating is small but nonzero.

**O. Testing and troubleshooting procedures**  
1. Scan the I2C bus; confirm the address.
2. Read room temperature; compare with a reference after 5 minutes.
3. Hold the sensor against the skin under a bandage/armband; compare with an oral thermometer (expect a difference; document it).
4. If the reading is 0 °C, wait for the first conversion or check shutdown mode.
5. If the reading is 64 °C low, check the extended-format bit.

### 7.13 Optional MLX90614 non-contact IR thermometer (U9)

**A. Component name and model**  
MLX90614 / GY-906 IR thermometer breakout.

**B. What is this component?**  
An infrared thermopile with signal conditioning and a DSP, reporting object and ambient temperature over I2C.

**C. Why is it required?**  
It measures surface temperature without skin contact, which is convenient for a demo and avoids probe cleaning.

**D. What is its primary purpose?**  
Non-contact skin-surface temperature screening/trending.

**E. How does it work internally?**  
A thermopile detects infrared radiation; the internal DSP compensates for ambient temperature and computes object temperature using emissivity assumptions.

**F. What data does it collect or process?**  
Object temperature and ambient temperature in °C.

**G. Operating voltage and current**  
3.3 V (breakout may accept 5 V; use 3.3 V), about 1.5 mA.

**H. Communication interface**  
I2C, 0x5A.

**I. How to connect it**  
`VCC` to 3.3 V, `GND` to ground, `SDA` to GPIO21, `SCL` to GPIO22.

**J. Exact pin connections**  
| MLX90614 pin | ESP32 pin | Note |
|---|---|---|
| VCC | 3V3 | Use 3.3 V |
| GND | GND | Common ground |
| SDA | GPIO21 | I2C data |
| SCL | GPIO22 | I2C clock |

**K. What happens when the system is switched ON?**  
The firmware reads the object-temperature register and reports it as `skinTemperatureC` with source `ir_noncontact`.

**L. How does it communicate with other components?**  
It shares the I2C bus; address 0x5A does not conflict.

**M. How is the collected information transmitted?**  
`skinTemperatureC` and `ambientTemperatureC` in the JSON payload.

**N. Limitations and possible technical problems**  
- Emissivity assumptions; shiny or wet skin changes the reading.
- Distance and field of view affect accuracy.
- Ambient temperature compensation is imperfect.
- It is not a core thermometer.
- It can be affected by nearby heat sources (ESP32, OLED, battery).

**O. Testing and troubleshooting procedures**  
1. Scan the bus; confirm 0x5A.
2. Point at a known surface (water bath) and compare.
3. Keep the sensor 2-5 cm from the skin, perpendicular.
4. Avoid direct sunlight and hot electronics in the field of view.

### 7.14 Components deliberately not included

| Component | Why it was considered | Why it is not in the final build |
|---|---|---|
| AD8232 ECG module | Adds an ECG waveform and looks impressive | Requires electrodes and careful analog design; very noise-prone; an ECG without clinical validation is misleading and potentially unsafe; adds cost and complexity |
| MAX30105 | More LEDs (red/IR/green) and a wider feature set | More expensive; green LED is not needed for HR/SpO2; library support is similar; no accuracy advantage for this project |
| MAX30100 | Cheaper optical sensor | Older design, fewer features, often poorer breakout quality; MAX30102 is a better choice at a similar price |
| GPS module | Location/activity context | Not needed for indoor wellness monitoring; adds power, cost and privacy risk |
| microSD card | Local logging | The backend is the source of truth; SD adds pins, power and failure modes; optional for research logging |
| LoRa module | Long-range connectivity | Requires a gateway; Wi-Fi is available in the lab/home; unnecessary for the academic demo |
| Camera | Visual wellness features | Privacy risk, cost, processing load; not required for the stated measurements |
| GSR/EDA sensor | Stress estimation | Unvalidated in DIY form; sensitive to sweat and contact; not clinically meaningful without a protocol |
| Bioimpedance body composition | Body fat/water estimates | Highly sensitive to electrode placement and hydration; DIY accuracy is poor; not suitable for a student prototype |
| Blood-pressure cuff module | BP measurement | Requires a calibrated pump/sensor and clinical validation; cannot be safely DIY'd into a medical claim |
| Vibration motor | Haptic feedback | Nice-to-have; adds current and mechanical complexity; can be added later |
| Buzzer | Audible alerts | Can be added later; not essential for the dashboard demo |

---

## 8. Component Selection Justification

Every part in the BOM was chosen after comparing it with realistic alternatives. The comparison uses the criteria that matter for an undergraduate wellness prototype that must actually be built, demonstrated, and defended:

- **Fitness for the measurement** — can it measure what the project claims?
- **Accuracy and resolution** — is the error small enough to be meaningful (with honest limits)?
- **Firmware support** — are there mature Arduino libraries and examples?
- **Power** — can it run from USB and optionally from a single 18650 cell?
- **Cost** — does it fit a student budget?
- **Availability in India** — can it be bought locally and re-bought if a part fails?
- **Buildability** — can a five-member team assemble it on a breadboard without custom SMT work?
- **Safety** — can it hurt the user or the builder if misused?

The tables below show the shortlisted candidates. The chosen part is listed first and marked **(chosen)**.

### 8.1 Microcontroller board

| Criterion | ESP32 DevKit V1 **(chosen)** | Arduino Uno R3 | ESP8266 NodeMCU | Raspberry Pi Pico W | STM32 "Blue Pill" |
|---|---|---|---|---|---|
| CPU | Dual-core Xtensa LX6, up to 240 MHz | ATmega328P, 16 MHz | Single-core, 80 MHz | Dual-core Cortex-M0+, 133 MHz | Cortex-M3, 72 MHz |
| SRAM | 520 KB | 2 KB | ~80 KB | 264 KB | 20 KB |
| Flash | 4 MB (typical) | 32 KB | 4 MB | 2 MB | 64 KB |
| Built-in Wi-Fi | Yes, 2.4 GHz | No (needs shield) | Yes, 2.4 GHz | Yes, 2.4 GHz | No (needs module) |
| Built-in Bluetooth | Classic + BLE 4.2 | No | No | BLE via CYW43439 (SDK) | No |
| Logic level | 3.3 V | 5 V | 3.3 V | 3.3 V | 3.3 V |
| Usable GPIO | ~25 | ~20 | ~11 | ~26 | ~30 |
| ADC | 18 x 12-bit (ADC1 usable with Wi-Fi) | 6 x 10-bit | 1 x 10-bit | 3 x 12-bit | 10 x 12-bit |
| Deep-sleep current | ~10 µA (board-dependent) | ~ n/a | ~20 µA | ~ n/a | µA range |
| Arduino library support | Excellent | Excellent | Good | Moderate | Moderate |
| USB programming | Built-in | Built-in | Built-in | Built-in (micro-USB) | Needs ST-Link |
| Typical price (INR) | 370-500 | 400-700 + Wi-Fi shield | 250-400 | 600-900 | 200-400 + Wi-Fi module |
| **Verdict** | **Best fit** | No Wi-Fi, too little RAM | Too few GPIO/ADC | Good but pricier, thinner library coverage | Needs extra radio |

**Why the ESP32 wins:** it is the only shortlisted board under ~₹500 that has Wi-Fi, a fast dual-core CPU, plenty of SRAM for JSON and buffers, many GPIO, several ADCs, and first-class support for every sensor in this BOM. The Wi-Fi radio removes the need for a separate module, and the 3.3 V logic matches the sensors directly. The Arduino Uno cannot reach the cloud without an add-on shield and has only 2 KB of SRAM, which is too tight for buffering readings. The ESP8266 is cheaper but has too few pins and only one ADC. The Pico W is capable but its sensor-library ecosystem is thinner and it costs more.

### 8.2 Heart-rate / SpO2 sensor

| Criterion | MAX30102 **(chosen)** | MAX30100 | MAX30105 | AD8232 ECG | Generic pulse sensor (SEN-11574) | Phone camera PPG |
|---|---|---|---|---|---|---|
| Measurement | Reflective PPG: HR + SpO2 estimate | Reflective PPG: HR + SpO2 | Reflective PPG + green LED, wider features | Analog ECG waveform | Analog pulse waveform | PPG from camera |
| LEDs | Red 660 nm + IR 880 nm | Red + IR | Red + IR + green | None | Green/red discrete | Phone flash |
| ADC | 18-bit, integrated | 16-bit | 18-bit | External (ESP32 12-bit) | External (12-bit) | Camera |
| Interface | I2C 0x57 | I2C 0x57 | I2C 0x57 | Analog + leads | Analog | App only |
| Library support | SparkFun, excellent | Poorer, more quirks | SparkFun | Many, but noise-heavy | Many | Not embeddable |
| Accuracy caveats | Motion/skin-contact sensitive; wellness only | Older design, more breakout defects | Equivalent for this use | Needs electrodes, very noise-prone | No SpO2, weak signal | Not a device |
| Power | ~0.6 mA + LED current | Similar | Slightly higher | Low | Low | n/a |
| Price (INR) | 150-260 | 120-220 | 400-700 | 250-500 | 80-150 | n/a |
| **Verdict** | **Best fit** | Older, less reliable | Overkill | Not wellness-only, risky claim | No SpO2 | Not buildable |

**Why the MAX30102 wins:** it integrates the LEDs, photodetector, and an 18-bit ADC in one small module, has a well-maintained SparkFun library, and is cheap and widely stocked. The MAX30100 is an older design with more breakout defects. The MAX30105 adds a green LED that this project does not need. The AD8232 can show an ECG trace but requires electrodes and careful analog design, and an unvalidated ECG is both misleading and potentially unsafe. The generic pulse sensor cannot estimate SpO2.

> **Honesty note:** the MAX30102 is a wellness-grade sensor. SpO2 values are estimates and must never be presented as a medical reading. The firmware and UI label them "estimate" and include a quality flag.

### 8.3 Motion sensor

| Criterion | MPU6050 **(chosen)** | MPU9250 | BMI160 | ADXL345 | LSM6DS3 |
|---|---|---|---|---|---|
| Axes | 3 accel + 3 gyro (6-axis) | 9-axis (adds magnetometer) | 6-axis | 3-axis accel only | 6-axis |
| Resolution | 16-bit | 16-bit | 16-bit | 13-bit | 16-bit |
| Interface | I2C 0x68 | I2C/SPI | I2C/SPI | I2C/SPI | I2C/SPI |
| Library support | Excellent (Adafruit) | Good but counterfeit-prone | Moderate | Good | Moderate |
| Power | ~3.9 mA | Higher | Lower | Low | Low |
| Price (INR) | 145-200 | 350-600 | 250-450 | 150-300 | 250-450 |
| **Verdict** | **Best fit** | Magnetometer unused, supply risk | Overkill, thinner libs | No gyro | Pricier, less common |

**Why the MPU6050 wins:** it gives acceleration and rotation at a price and library maturity that no alternative matches. The magnetometer on the MPU9250 is not needed for activity or sleep-movement estimates, and the 9250 is frequently counterfeited. The ADXL345 lacks a gyroscope. The BMI160 and LSM6DS3 are fine parts but have thinner Arduino example coverage and cost more.

### 8.4 Temperature sensor

| Criterion | DS18B20 **(chosen)** | MAX30205 | MLX90614 (GY-906) | DHT22 | LM35 | NTC thermistor |
|---|---|---|---|---|---|---|
| Type | Digital 1-Wire probe | Digital I2C contact | IR non-contact | Digital humidity+temp | Analog | Analog resistive |
| Accuracy | ±0.5 °C (-10 to +85 °C) | ±0.1 °C (37-39 °C) | ±0.5 °C (object) | ±0.5 °C | ±0.5 °C | ~±0.5-1 °C after calibration |
| Waterproof | Yes (probe version) | No | No | No | No | Depends on assembly |
| Interface | 1-Wire (one pin) | I2C | I2C | 1-Wire-like | Analog ADC | Analog ADC |
| Library support | Excellent | Good | Good | Excellent | Trivial | Needs calibration curve |
| Price (INR) | 65-150 | 640-1,700 | 800-1,200 | 150-300 | 60-120 | 20-60 |
| Availability | High | Often out of stock | Medium | High | High | High |
| **Verdict** | **Best fit for skin/ambient** | Best accuracy, expensive/rare | Good non-contact upgrade | Ambient only | Needs ADC, fragile | Needs calibration |

**Why the DS18B20 wins:** it is digital, waterproof, cheap, and reads over a single wire, leaving the I2C bus free for the other sensors. For a wellness prototype that reports skin-surface or ambient temperature, ±0.5 °C is honest and adequate. The MAX30205 is the most accurate contact option (±0.1 °C over 37-39 °C) but is expensive and frequently out of stock in India; it is listed as an advanced upgrade. The MLX90614 avoids skin contact but costs more and is affected by emissivity and ambient heat. The DHT22 is for room air, not skin. The LM35 needs an ADC and is not waterproof. An NTC is the cheapest but needs per-unit calibration.

> **Honesty note:** the DS18B20 measures the surface it touches, not core body temperature. The UI calls it "skin/ambient temperature" and never "body temperature".

### 8.5 Local display

| Criterion | SSD1306 OLED 0.96" **(chosen)** | 16x2 character LCD | ST7735 TFT | No display |
|---|---|---|---|---|
| Interface | I2C (2 wires) | Parallel (6+ wires) or I2C backpack | SPI (6+ wires) | None |
| Resolution | 128x64 pixels | 16x2 characters | 128x160 colour | None |
| Power | 10-20 mA | 20-40 mA + backlight | 30-60 mA | 0 |
| Library | U8g2 / Adafruit | LiquidCrystal | Adafruit | n/a |
| Price (INR) | 100-225 | 120-250 | 250-450 | 0 |
| **Verdict** | **Best fit** | Bulky, few pixels | Colour, more pins/power | No field feedback |

**Why the SSD1306 wins:** two I2C wires, a crisp 128x64 canvas for live numbers and status, low power, and excellent libraries. A character LCD needs many pins or a backpack and cannot show a graph. A colour TFT costs more, draws more power, and uses SPI pins that are better kept free. A display is not strictly required to measure, but it makes the demo self-explanatory and helps debugging in the field.

### 8.6 Connectivity

| Criterion | Wi-Fi **(chosen)** | BLE | LoRa | GSM/4G | Ethernet |
|---|---|---|---|---|---|
| Range | Building/home | ~10 m to phone | Kilometres | Cellular coverage | Cable |
| Bandwidth | High | Low | Very low | Moderate | High |
| Extra hardware | None (in ESP32) | None (in ESP32) | LoRa module + gateway | SIM + module | PHY + cable |
| Recurring cost | None (existing Wi-Fi) | None | Gateway | SIM plan | None |
| Power | Higher | Lower | Low | High | Moderate |
| Fit for indoor wellness demo | **Excellent** | Needs phone relay | Overkill | Overkill/costly | Not portable |
| **Verdict** | **Best fit** | Phone dependency | Unneeded gateway | Cost/complexity | Not wearable |

**Why Wi-Fi wins:** the ESP32 already has it, the lab and home have it, it needs no gateway or SIM, and it gives enough bandwidth for 15-second JSON posts and WebSocket updates. BLE would force a phone to act as a relay; LoRa needs a gateway and has very low bandwidth; GSM adds a SIM bill and consumes more power.

### 8.7 Data transport and protocol

| Criterion | HTTPS + JSON **(chosen)** | MQTT | CoAP | Raw TCP | WebSocket from device | Protobuf |
|---|---|---|---|---|---|---|
| Fits existing REST backend | Yes | Needs a broker | Needs a proxy | No | Possible | Needs schema |
| Human-readable/debuggable | Yes | Partly | Partly | No | Yes | No (binary) |
| Overhead | Moderate | Low | Low | Low | Low | Low |
| Extra infrastructure | None | MQTT broker | CoAP server | None | None | Schema files |
| Retry/idempotency | Easy (HTTP status) | Manual | Manual | Manual | Manual | Manual |
| **Verdict** | **Best fit** | Better at scale | Embedded-focused | Fragile | Use for server→UI only | Premature |

**Why HTTPS + JSON wins:** it drops straight into the existing Express/Prisma REST platform, returns normal HTTP status codes for retry logic, and is easy to debug with a browser or `curl`. MQTT is the right choice at large device scale but needs a broker and extra security work. The server→dashboard push uses WebSocket (Socket.IO), but the device itself keeps to plain HTTPS for reliability and simplicity.

### 8.8 Why 3.3 V logic everywhere

- The ESP32 is a **3.3 V device**; its pins are not 5 V tolerant.
- The MAX30102, MPU6050 (bare IC logic), SSD1306, and DS18B20 all run their logic at **3.3 V**.
- Keeping one logic level removes **level shifters**, which are a common source of wiring mistakes and intermittent faults.
- Some GY-521 and OLED breakouts accept 5 V on VIN, but their **logic pins still expect 3.3 V**. The design therefore powers every module from 3.3 V and drives every signal at 3.3 V.

### 8.9 Selection summary

| Function | Chosen part | One-line reason |
|---|---|---|
| Controller + radio | ESP32 DevKit V1 | Wi-Fi, dual-core, 3.3 V, cheap, best libraries |
| HR/SpO2 | MAX30102 | Integrated PPG, mature library, low cost |
| Motion | MPU6050 | 6-axis, 16-bit, ubiquitous and cheap |
| Temperature | DS18B20 | Digital, waterproof, one wire, ±0.5 °C |
| Display | SSD1306 OLED | 2-wire I2C, crisp, low power |
| Local input | Tactile button | Simple, no phone needed |
| Link | Wi-Fi | Already in ESP32, no gateway/SIM |
| Device protocol | HTTPS + JSON | Matches existing REST platform |

---

## 9. Complete Circuit Diagram

### 9.1 Where the diagram lives

The rendered schematic is **Diagram 3**, `diagrams/03-circuit-schematic.svg`. This section describes every net in plain text and includes an ASCII schematic so the circuit can be built even if the SVG is not open.

### 9.2 Power nets

Three nets run through the whole board:

| Net | Source | Voltage | Feeds |
|---|---|---|---|
| `5V_SYS` | USB 5 V (through PTC fuse), or boost converter output | 5.0-5.1 V | ESP32 `VIN` |
| `3V3` | ESP32 onboard regulator output | 3.3 V | MAX30102, MPU6050, SSD1306, DS18B20 `VDD`, I2C/1-Wire pull-ups |
| `GND` | USB ground / battery ground | 0 V | Everything (common ground) |

> **Critical:** all grounds must be tied together. A missing common ground is the single most common reason an I2C bus "does not see" a sensor.

### 9.3 I2C bus

The MAX30102, MPU6050, and SSD1306 share one I2C bus:

| Bus line | ESP32 pin | Pull-up | Notes |
|---|---|---|---|
| `SDA` | GPIO21 | 4.7 kΩ to `3V3` (only if breakouts lack their own) | Data |
| `SCL` | GPIO22 | 4.7 kΩ to `3V3` (only if breakouts lack their own) | Clock |

Device addresses on the shared bus:

| Device | 7-bit address | Binary | Set by |
|---|---|---|---|
| MAX30102 | `0x57` | 1010111 | Fixed |
| MPU6050 | `0x68` | 1101000 | `AD0` tied low |
| SSD1306 | `0x3C` | 0111100 | Module default |

Because the addresses do not collide, all three can share `SDA`/`SCL` without a multiplexer. **Do not** add duplicate pull-up sets if the breakouts already have them; too many parallel pull-ups can load the bus. When in doubt, measure with a multimeter: idle SDA/SCL should sit near 3.3 V.

### 9.4 1-Wire bus (DS18B20)

| Line | ESP32 pin | Component | Notes |
|---|---|---|---|
| `DQ` | GPIO4 | DS18B20 data | Requires a 4.7 kΩ pull-up **from DQ to 3V3** |
| `VDD` | `3V3` | DS18B20 power | Use normal (parasitic power off) |
| `GND` | `GND` | DS18B20 ground | |

The 4.7 kΩ pull-up is mandatory for reliable 1-Wire communication. The waterproof probe usually has three wires: red = VDD, black = GND, yellow/white = DQ. **Verify the wire colours with a multimeter** because they are not standardised across sellers.

### 9.5 Push-button

| Line | ESP32 pin | Wiring | Firmware |
|---|---|---|---|
| `BTN` | GPIO27 | One leg to GPIO27, other leg to `GND` | `pinMode(27, INPUT_PULLUP)`; pressed = LOW |

No external resistor is required because the ESP32 internal pull-up is enabled. A 0.1 µF capacitor across the button is optional for debounce; the firmware also debounces in software.

### 9.6 Battery-sense divider (optional)

| Node | Connection |
|---|---|
| `BAT+` | 18650 positive (after protection) |
| Top resistor `R2` | 100 kΩ from `BAT+` to `VSENSE` |
| Bottom resistor `R3` | 100 kΩ from `VSENSE` to `GND` |
| Filter cap `C5` | 0.1 µF from `VSENSE` to `GND` |
| `VSENSE` | GPIO34 (input-only ADC pin) |

With two equal 100 kΩ resistors the divider halves the voltage: a full 4.2 V cell reads ~2.1 V at the pin, safely below the 3.3 V limit. GPIO34 is an ADC1 channel, which keeps working while Wi-Fi is on.

> **Never** connect `BAT+` directly to a GPIO. It will exceed 3.3 V and damage the ESP32.

### 9.7 Decoupling and bulk capacitance

| Capacitor | Value | Location | Purpose |
|---|---|---|---|
| `C1` | 100 µF electrolytic, 16 V | Across `5V_SYS` and `GND` | Absorbs Wi-Fi current bursts |
| `C2` | 10 µF | Across `3V3` and `GND` near ESP32 | Bulk for the 3.3 V rail |
| `C3` | 0.1 µF ceramic | Across `3V3` and `GND` near ESP32 | High-frequency noise |
| `C4` | 0.1 µF ceramic | Near MAX30102 `VIN`/`GND` | Sensor decoupling |
| `C5` | 0.1 µF ceramic | Near MPU6050 `VCC`/`GND` | Sensor decoupling |
| `C6` | 0.1 µF ceramic | Near SSD1306 `VCC`/`GND` | Sensor decoupling |

The ESP32 draws short current spikes (hundreds of mA) every time the Wi-Fi radio transmits. Without bulk capacitance on the 5 V and 3.3 V rails these spikes can brown out the board and reset it, which looks like random disconnects.

### 9.8 ASCII schematic

```text
                       USB 5 V (J1)
                           |
                        [F1 PTC 500 mA]        (optional protection)
                           |
                       +---|----+----------------+-------------------+
                       |   5V_SYS                 |                   |
                      === C1 100uF             ESP32 VIN           (battery OR-ing path)
                       |                         |                   |
                      GND                 +----------------+         |
                                          |   ESP32 DevKit |---- 3V3 +--- 3.3V rail
                                          |      V1        |         |
                                          +----------------+         |
                                            |   |   |   |            |
                    +-----------------------+   |   |   |            |
                    | I2C SDA/SCL (GPIO21/22)   |   |   |            |
                    |                           |   |   |            |
          +---------+---------+       +---------+   |   |            |
          |       MAX30102     |       | MPU6050 |   |   |            |
          | VIN -> 3V3        |       | VCC->3V3|   |   |            |
          | GND -> GND        |       | GND->GND|   |   |            |
          | SDA -> GPIO21     |       | SDA->21 |   |   |            |
          | SCL -> GPIO22     |       | SCL->22 |   |   |            |
          +-------------------+       +---------+   |   |            |
                                                     |   |            |
                                    +----------------+   |            |
                                    |  SSD1306 OLED      |            |
                                    | VCC->3V3 GND->GND  |            |
                                    | SDA->GPIO21        |            |
                                    | SCL->GPIO22        |            |
                                    +--------------------+            |
                                                                       |
          DS18B20 (waterproof probe)                                  |
            VDD  ------------------------------- 3V3                    |
            GND  ------------------------------- GND                    |
            DQ   ----+------------------- GPIO4                         |
                     |                                                 |
                  [R1 4.7k]                                            |
                     |                                                 |
                   3V3                                                 |
                                                                        |
          Push button                                                  |
            GPIO27 ----[BTN1]---- GND   (internal pull-up ON)           |
                                                                        |
          Battery sense (optional)                                      |
            BAT+ ----[R2 100k]----+----[R3 100k]---- GND                |
                                  |                                     |
                              GPIO34 (ADC1)                             |
                                  |                                     |
                              [C5 0.1uF] to GND                          |
                                                                        |
          I2C pull-ups (only if breakouts lack them)                    |
            GPIO21 ----[4.7k]---- 3V3                                   |
            GPIO22 ----[4.7k]---- 3V3                                   |
```

### 9.9 Connection checklist

Before powering on, confirm each line:

1. `5V_SYS` reaches only ESP32 `VIN` (and the optional battery path). It never touches a sensor signal pin.
2. `3V3` reaches `VIN`/`VCC`/`VDD` of all four modules.
3. All `GND` pins share one common ground.
4. `SDA` = GPIO21 and `SCL` = GPIO22 on all three I2C devices.
5. DS18B20 `DQ` = GPIO4 with a 4.7 kΩ pull-up to `3V3`.
6. Button between GPIO27 and `GND`.
7. Battery divider (if used) connects only to GPIO34, never above 3.3 V.
8. No sensor is powered from 5 V.

### 9.10 Recommended assembly sequence

1. Place the ESP32 across the centre trench of the breadboard so its two pin rows are on separate halves.
2. Wire the `3V3` and `GND` rails first.
3. Add the SSD1306 and confirm it powers up (a blank or test pattern is fine).
4. Add the MPU6050 and scan the I2C bus; confirm `0x68`.
5. Add the MAX30102 and confirm `0x57`.
6. Add the DS18B20 with its pull-up and confirm a temperature reading.
7. Add the button and confirm it toggles a serial message.
8. Add the battery divider last (optional) and calibrate against a multimeter.
9. Add bulk and decoupling capacitors close to each load.
10. Only after everything works on USB, add the TP4056/MT3608 battery path.

### 9.11 Common wiring mistakes

| Mistake | Symptom | Fix |
|---|---|---|
| Sensor powered from 5 V | No I2C response or hot module | Move module VIN to `3V3` |
| Missing common ground | I2C scan finds nothing | Tie all grounds together |
| Missing DS18B20 pull-up | Probe reads -127 °C or nothing | Add 4.7 kΩ DQ→3V3 |
| Duplicate I2C pull-ups | Weak/flaky bus | Remove extra pull-ups |
| SDA/SCL swapped | Bus scan empty | Swap to GPIO21/GPIO22 |
| Battery `BAT+` on GPIO | Damaged pin | Use the 100k/100k divider only |
| Long unfiltered wires to sensors | Noise, dropouts | Shorten wires, add 0.1 µF decoupling |
| Connecting during power-on | Surprise resets, damaged pins | Power off before rewiring |

---

## 10. 2D Hardware Block Diagram

### 10.1 Where the diagram lives

The rendered 2D block diagram is **Diagram 2**, `diagrams/02-hardware-block.svg`. It shows the ESP32 at the centre, sensors on the left, power on the right, and the cloud link on top. This section gives the same information as an ASCII block diagram and a signal-flow table.

### 10.2 ASCII block diagram

```text
                          +---------------------------+
                          |     2.4 GHz Wi-Fi AP      |
                          +-------------+-------------+
                                        | HTTPS / WebSocket
                                        |
                          +-------------v-------------+
                          |        ESP32 DevKit V1     |
                          |  U1  (firmware, Wi-Fi)     |
                          |                            |
     I2C (SDA21/SCL22) ---| GPIO21/GPIO22              |
     +------------------->|                            |
     |                    | GPIO4   (1-Wire)  <--------+--- DS18B20 probe (U4)
     |                    | GPIO27  (button)  <--------+--- BTN1
     |                    | GPIO34  (ADC)     <--------+--- battery divider
     |                    | USB / VIN         <--------+--- 5V_SYS
     |                    | 3V3 (out)         -------->+--- 3.3V rail
     |                    +----------------------------+
     |
     |   +----------------+   +----------------+   +----------------+
     +-->| MAX30102 (U2)  |   | MPU6050 (U3)   |   | SSD1306 (U5)   |
         | PPG HR/SpO2    |   | 6-axis motion  |   | 128x64 OLED    |
         | 0x57           |   | 0x68           |   | 0x3C           |
         +----------------+   +----------------+   +----------------+

     Power:
       USB 5 V --[PTC]-- 5V_SYS -- ESP32 VIN -- onboard regulator -- 3V3
       18650 -- TP4056 -- switch -- MT3608 (5.1 V) -- 5V_SYS   (optional)
```

### 10.3 Signal-flow table

| From | To | Signal | Direction | Notes |
|---|---|---|---|---|
| MAX30102 | ESP32 | PPG samples (red/IR) | Sensor → MCU | I2C reads |
| MPU6050 | ESP32 | Accel + gyro | Sensor → MCU | I2C reads |
| SSD1306 | ESP32 | Display pixels | MCU → display | I2C writes |
| DS18B20 | ESP32 | Temperature | Sensor → MCU | 1-Wire |
| BTN1 | ESP32 | Press event | User → MCU | GPIO + pull-up |
| Battery divider | ESP32 | Pack voltage | Power → MCU | ADC |
| ESP32 | Wi-Fi AP | JSON over HTTPS | MCU → cloud | Device token auth |
| Cloud | ESP32 | HTTP status | Cloud → MCU | Retry/backoff |
| Cloud | Dashboard | WebSocket events | Cloud → browser | Socket.IO rooms |

### 10.4 Reading the block diagram

- The **left cluster** is the sensor set on the shared I2C bus plus the 1-Wire probe and the button.
- The **centre** is the ESP32, which owns sampling, filtering, validation, queuing, and the secure upload.
- The **right** is power: USB for bench use, optional battery for portable demos.
- The **top** is the only external dependency, the Wi-Fi access point and the cloud.
- The ESP32 is deliberately the **single point of control**: every sensor is read by it, and it is the only device that talks to the network.

---

## 11. Physical Component Arrangement

### 11.1 Where the diagram lives

The rendered layout is **Diagram 4**, `diagrams/04-breadboard-layout.svg`. It shows a suggested breadboard placement and an enclosure front view. The guidance below explains the reasoning so the team can adapt it to the parts they actually receive.

### 11.2 Breadboard layout (prototype)

```text
   +---------------------------------------------------------------+
   |  USB  [ESP32 DevKit V1]  antenna end ->                       |
   |  port | row A ......... row B |                               |
   |       |                       |                               |
   |  [SSD1306 OLED]   [MAX30102]        [MPU6050]                 |
   |   (top edge,        (front edge,      (side, away              |
   |    visible)          finger access)    from heat)             |
   |                                                               |
   |  [BTN1]                                   [DS18B20 wires out] |
   |  +3V3 rail ------------------------------  +5V rail            |
   |  GND rail -------------------------------  GND rail            |
   |  [R1 4.7k]  [R2/R3 divider]  [C1][C2][C3]                     |
   +---------------------------------------------------------------+
```

Placement rules:

1. **ESP32 across the centre trench.** The two pin rows must sit on opposite halves so pins do not short.
2. **Antenna end overhangs the board.** Keep the antenna end away from metal, the battery, and the OLED to protect Wi-Fi range.
3. **MAX30102 at the front edge.** The finger must rest on the optical window, so leave clear access and keep the module away from the ESP32's warm regulator.
4. **SSD1306 at the top edge.** It should face the user and not be covered by wires.
5. **MPU6050 on a side, away from heat and the MAX30102.** Motion sensing is ruined if the board vibrates or the module is bumped by the probe.
6. **DS18B20 routed out of the enclosure.** The probe cable exits through a strain-relieved hole so it can touch skin or ambient air.
7. **Power components (TP4056, MT3608, battery) in a separate compartment.** Keep lithium cells away from the ESP32 heat and from anything that can short the terminals.
8. **Capacitors close to their loads.** `C1` near `VIN`, `C2`/`C3` near the ESP32 `3V3`, `C4`-`C6` beside each sensor.

### 11.3 Enclosure arrangement (final demo)

| Zone | Contents | Notes |
|---|---|---|
| Front face | MAX30102 window, SSD1306, button | Finger window must align exactly with the sensor |
| Top edge | Vent slots | Let heat escape; do not block the antenna |
| Left side | DS18B20 cable gland | Strain relief so the probe is not pulled off the board |
| Rear | USB port cut-out | Align with the ESP32 USB connector |
| Internal top | ESP32 antenna end | Keep metal screws and the battery away |
| Internal bottom | Battery compartment | Physically separated, with double-sided tape |
| Internal side | TP4056 + MT3608 | Keep switching converter away from the MAX30102 |

### 11.4 Sensor placement and user safety

- **MAX30102:** press the fingertip lightly; too much pressure reduces blood flow and distorts the signal. Clean the window with an alcohol wipe between users.
- **DS18B20:** for skin use, place it against the skin with medical tape and let it settle for 30-60 seconds. Disinfect the probe between users.
- **Enclosure edges:** sand or file 3D-printed edges, and never leave the battery exposed.
- **Heat:** the ESP32 regulator and the MT3608 can get warm. Do not cover them, and keep them away from the skin-contact sensors.

### 11.5 Cable routing

- Keep the DS18B20 cable and the USB cable away from the I2C lines where possible.
- Twist or shorten long I2C jumper wires; long wires pick up noise.
- Use a cable tie or hot glue to anchor the probe cable at the enclosure exit.
- Leave a service loop so the board can be removed for re-flashing.

---

## 12. Pin-to-Pin Connection Table

### 12.1 Chosen pin map

This is the authoritative pin assignment for the firmware in `02-firmware.md`. Every pin was chosen to avoid the ESP32's boot-strapping and flash pins.

| ESP32 pin label | GPIO | Connected to | Signal type | Notes |
|---|---:|---|---|---|
| `3V3` | — | `3V3` rail | Power out | Feeds all sensors and pull-ups |
| `GND` | — | `GND` rail | Ground | Common ground for everything |
| `VIN` | — | `5V_SYS` | Power in | USB 5 V or boost 5.1 V |
| `D21` | 21 | I2C `SDA` | I2C data | MAX30102, MPU6050, SSD1306 |
| `D22` | 22 | I2C `SCL` | I2C clock | MAX30102, MPU6050, SSD1306 |
| `D4` | 4 | DS18B20 `DQ` | 1-Wire | 4.7 kΩ pull-up to `3V3` |
| `D27` | 27 | BTN1 | Digital input | `INPUT_PULLUP`, pressed = LOW |
| `D34` | 34 | Battery divider `VSENSE` | ADC1 input | Input-only pin; max 3.3 V |
| `D26` | 26 | Vibration motor (optional) | PWM output | Only if the optional motor is fitted |
| `EN` | — | Reset button | Reset | On-board |
| `BOOT` | 0 | Boot button | Strap | On-board; do not repurpose |

### 12.2 Sensor-side pin map

| Device | Pin | ESP32 connection |
|---|---|---|
| MAX30102 | `VIN` | `3V3` |
| MAX30102 | `GND` | `GND` |
| MAX30102 | `SDA` | GPIO21 |
| MAX30102 | `SCL` | GPIO22 |
| MPU6050 | `VCC` | `3V3` |
| MPU6050 | `GND` | `GND` |
| MPU6050 | `SDA` | GPIO21 |
| MPU6050 | `SCL` | GPIO22 |
| MPU6050 | `AD0` | `GND` (sets address `0x68`) |
| SSD1306 | `VCC` | `3V3` |
| SSD1306 | `GND` | `GND` |
| SSD1306 | `SDA` | GPIO21 |
| SSD1306 | `SCL` | GPIO22 |
| DS18B20 | `VDD` (red) | `3V3` |
| DS18B20 | `GND` (black) | `GND` |
| DS18B20 | `DQ` (yellow/white) | GPIO4 |
| BTN1 | Leg 1 | GPIO27 |
| BTN1 | Leg 2 | `GND` |
| Battery divider | `VSENSE` node | GPIO34 |
| TP4056 (optional) | `OUT+` | Switch → MT3608 `IN+` |
| TP4056 (optional) | `OUT-` | MT3608 `IN-` / `GND` |
| MT3608 (optional) | `OUT+` | `5V_SYS` |
| MT3608 (optional) | `OUT-` | `GND` |

### 12.3 Safe-use pin rules

| Rule | Reason |
|---|---|
| Use GPIO21/GPIO22 for I2C | They are the hardware I2C default and have no boot-strapping role |
| Use GPIO4 for 1-Wire | General-purpose, safe at boot, not a flash pin |
| Use GPIO27 for the button | Safe output/input, not a strap pin |
| Use GPIO34-39 only as inputs | These pins have **no output drivers and no internal pull-ups** |
| Avoid GPIO0, 2, 12, 15 | Boot-strapping pins; pulling them at boot changes boot mode |
| Avoid GPIO6-11 | Connected to the SPI flash; using them crashes the board |
| Avoid GPIO1/GPIO3 | UART0 programming/serial console |
| Remember ADC2 is unavailable with Wi-Fi | GPIO0,2,4,12,13,14,15,25,26,27 are ADC2; use ADC1 (GPIO32-39) for analog while Wi-Fi is on |
| Do not exceed 3.3 V on any signal pin | The ESP32 is not 5 V tolerant |

### 12.4 Pin conflicts checked

| Potential conflict | Status |
|---|---|
| I2C on GPIO21/22 vs flash pins | No conflict |
| 1-Wire on GPIO4 vs ADC2/Wi-Fi | No conflict (used as digital) |
| Button on GPIO27 vs ADC2 | No conflict (used as digital) |
| Battery sense on GPIO34 vs Wi-Fi | No conflict (ADC1 keeps working) |
| MAX30102 `0x57` vs MPU6050 `0x68` vs SSD1306 `0x3C` | No address collision |
| Optional motor on GPIO26 vs ADC2 | Fine when driven as PWM output |

The pin map is therefore **conflict-free** for the chosen hardware.

---

## 13. Power Supply Design

### 13.1 Design goals

1. Give the ESP32 a stable 5 V so its onboard 3.3 V regulator never browns out during Wi-Fi transmission.
2. Feed every sensor a clean 3.3 V.
3. Allow either USB or a single 18650 cell to power the device.
4. Protect the battery against over-charge, over-discharge, and short circuit.
5. Keep the design simple enough to build on a breadboard.

### 13.2 Power rails

| Rail | Nominal | Source | Loads |
|---|---|---|---|
| `5V_SYS` | 5.0 V (USB) / 5.1 V (boost) | USB through PTC, or MT3608 | ESP32 `VIN` |
| `3V3` | 3.3 V | ESP32 onboard regulator | MAX30102, MPU6050, SSD1306, DS18B20, pull-ups |
| `GND` | 0 V | USB / battery | All returns |

### 13.3 Current budget

| Block | Rail | Idle | Active | Peak (brief) | Typical average |
|---|---|---:|---:|---:|---:|
| ESP32, Wi-Fi connected | 3.3 V | ~20 mA (modem sleep) | ~100-120 mA | ~240-500 mA (TX burst) | ~110 mA |
| MAX30102 (LEDs at ~100 Hz) | 3.3 V | ~0.6 mA | ~15 mA | ~50 mA | ~15 mA |
| MPU6050 | 3.3 V | ~3.9 mA | ~4 mA | ~4 mA | ~4 mA |
| DS18B20 | 3.3 V | <1 µA | ~1 mA | ~1.5 mA | ~1 mA |
| SSD1306 | 3.3 V | ~10 mA | ~15-20 mA | ~20 mA | ~15 mA |
| **Total 3.3 V** | 3.3 V | ~35-45 mA | ~135-160 mA | **~570 mA** | **~145 mA** |

Derived 5 V draw (through the 3.3 V regulator at ~85% efficiency):

- Average: `145 mA × 3.3 / 5 / 0.85 ≈ 113 mA` on `5V_SYS`.
- Peak: `570 mA × 3.3 / 5 / 0.80 ≈ 470 mA` on `5V_SYS`.

A **5 V 1 A** USB supply therefore has comfortable headroom. A 500 mA charger may work on the bench but can brown out during Wi-Fi bursts.

### 13.4 USB power path (bench mode)

```text
USB 5 V --[PTC 500 mA]-- 5V_SYS -- ESP32 VIN -- [AMS1117 3.3 V] -- 3V3
```

- The PTC resettable fuse limits fault current and protects the cable and board.
- Decoupling: `C1` 100 µF on `5V_SYS`, `C2` 10 µF + `C3` 0.1 µF on `3V3`.
- The onboard regulator is usually an AMS1117-class linear regulator. At ~150 mA it dissipates roughly `(5.0 - 3.3) × 0.15 ≈ 0.26 W`, which is warm but safe. At peak it is brief and the bulk capacitors carry the spike.

### 13.5 Battery power path (portable mode)

```text
18650 (3.7 V) -- TP4056 (charge + protection) -- SW1 -- MT3608 (boost to 5.1 V) -- 5V_SYS
```

- **TP4056** charges the cell from USB (constant-current/constant-voltage) and, with its DW01 + FS8205 protection, trips on over-charge, over-discharge, and short circuit.
- **SW1** is a physical on/off switch so the cell does not drain when stored.
- **MT3608** boosts 3.7 V to a regulated 5.1 V, which feeds `VIN` just like USB.
- **OR-ing:** if USB and battery can both be connected, use two Schottky diodes (`SS34`) so the sources do not back-feed each other; otherwise use only one source at a time.

### 13.6 Battery runtime estimate

Using a genuine 2600 mAh 18650 and the average 5 V draw of ~113 mA:

```text
Battery current = 5 V draw × (5.1 / 3.7) / boost efficiency
                ≈ 113 mA × 1.378 / 0.85
                ≈ 183 mA

Runtime ≈ 2600 mAh / 183 mA ≈ 14.2 hours
```

Realistic range: **13-15 hours** of continuous streaming on a healthy cell. Age, temperature, and boost efficiency move this by 20-30%. Duty-cycling the Wi-Fi (sample, sleep, upload) can extend runtime, but each reconnect has a cost and the current firmware streams continuously for the demo.

### 13.7 Charging

- TP4056 default charge current is set by `RPROG`. The common module uses ~1 A; a 2600 mAh cell then charges in roughly 3 hours (CC/CV), longer at 500 mA.
- Charge only with a proper Li-ion charger; never charge a damaged or swollen cell.
- Do not charge and stream at the same time for long periods; the cell and regulator get warm.
- Replace the cell if it swells, smells sweet, or will not hold voltage.

### 13.8 Protection and filtering summary

| Element | Protects against |
|---|---|
| PTC fuse (500 mA) on USB | Over-current, short on the 5 V input |
| TP4056 + DW01 + FS8205 | Battery over-charge, over-discharge, over-current, short |
| Schottky OR-ing diodes | Back-feeding between USB and boost |
| `C1` 100 µF on 5 V | Wi-Fi current spikes, brown-out resets |
| `C2`/`C3` on 3.3 V | Regulator transients and high-frequency noise |
| `C4`-`C6` at sensors | Local supply noise |
| 100k/100k divider | Over-voltage at GPIO34 |
| Input polarity care | Reverse polarity (no built-in protection on most boards) |

### 13.9 Thermal considerations

- Do not cover the ESP32 regulator; leave the vent slots open.
- Keep the MT3608 away from the MAX30102; a warm board shifts optical readings.
- If the regulator is too hot to touch during long runs, reduce LED current, dim the OLED, or power the sensors from an external 3.3 V regulator.

### 13.10 Power safety checklist

1. Verify polarity before connecting the 18650.
2. Use only a **protected** cell and a holder, never solder directly to the cell.
3. Keep the battery away from the antenna and heat sources.
4. Never connect `BAT+` to a GPIO or to `3V3`.
5. Disconnect power before rewiring.
6. Use a genuine 5 V 1 A supply; avoid cheap chargers that sag under load.
7. Store the device with the battery switch off and the cell at ~50% charge for long storage.
8. Stop using the cell immediately if it swells or overheats.
