# NutriVedha IoT Integration Proposal

**Version:** 1.0  
**Date:** 14 December 2026  
**Prepared for:** Final-year project coordinator, review panel, and the five-member implementation team  
**Scope:** A buildable, testable, academically defensible IoT add-on for the existing NutriVedha healthcare and wellness platform

---

## 1. What this package is

This folder is a complete engineering proposal for adding a real-time health-monitoring IoT device to NutriVedha. It is written so that:

1. The coordinator can evaluate the technical approach and academic scope.
2. The team can purchase the correct parts.
3. The team can wire the circuit without guessing pinouts or voltage levels.
4. The team can flash and test the ESP32 firmware.
5. The team can connect the device to the existing Node.js/Express/PostgreSQL/React stack.
6. The team can demonstrate live readings on the user dashboard and device status on the admin dashboard.
7. Every component can be explained during a viva or project review.

The proposal deliberately separates **wellness estimates** from **clinical measurements**. The prototype is an academic wellness-monitoring device, not a certified diagnostic or emergency medical device.

---

## 2. Final recommended hardware configuration

| Function | Selected part | Why this part |
|---|---|---|
| Microcontroller | **ESP32 DevKit V1, 30-pin, ESP32-WROOM-32** | Dual-core 240 MHz, 520 KB SRAM, 4 MB flash, Wi-Fi 2.4 GHz, 3.3 V logic, onboard USB-UART and AMS1117 regulator, breadboard-friendly, widely available in India at roughly Rs. 370-500 |
| Heart rate and SpO2 | **MAX30102 breakout (GY-MAX30102 class)** | Integrated red/IR LEDs, photodetector, 18-bit ADC, I2C, 1.8 V core with 3.3 V LED supply on most breakouts, mature Arduino libraries, low cost (roughly Rs. 150-260) |
| Movement, activity, estimated steps | **MPU6050 GY-521 breakout** | 3-axis accelerometer + 3-axis gyroscope, I2C, onboard 3.3 V regulator on GY-521, extremely well documented, roughly Rs. 145-200 |
| Skin-surface / ambient temperature | **DS18B20 waterproof 3-wire probe** | Digital 1-Wire, -10 to +85 °C with ±0.5 °C accuracy, 3.0-5.5 V supply, cheap, waterproof, ideal for a first prototype. It does **not** measure core body temperature |
| Local status display | **SSD1306 0.96-inch 128x64 OLED, I2C, address 0x3C** | Shows heart rate, SpO2, temperature, steps, Wi-Fi and battery status during the demo; roughly Rs. 100-225 |
| User input | **Tactile push-button** | Toggle display page / sleep-mode marker; GPIO27 with internal pull-up |
| Power (basic) | **5 V USB adapter or power bank, 1 A or higher** | Safest and simplest for laboratory demonstration |
| Power (optional portable) | **Protected 18650 cell + TP4056 module with DW01 protection + MT3608 boost converter** | Portable demonstration. Requires the safety rules in this document. A USB power bank is strongly preferred for the first build |
| Battery monitoring (optional) | **100 kΩ + 100 kΩ divider + 100 nF capacitor to GPIO34** | Reports battery voltage/percentage. GPIO34 is input-only and must never exceed 3.3 V |

**Optional upgrade, not required for the basic build:** MAX30205 body-temperature breakout. The MAX30205 is accurate to ±0.1 °C over 37-39 °C, but genuine breakouts in India cost roughly Rs. 640-1,700 and are often out of stock. A bare MAX30205 is an 8-pin TDFN 3x3 mm package and is not breadboard-friendly. The DS18B20 is the practical first-build choice; the MAX30205 is an advanced-build upgrade for a custom PCB.

**Optional upgrade, non-contact temperature:** MLX90614 / GY-906 IR thermometer (I2C, roughly Rs. 800-1,200). It measures surface temperature without skin contact. It is not a core-temperature device either.

---

## 3. Key engineering decisions

1. **One 3.3 V I2C bus** is used for MAX30102, MPU6050 and SSD1306. No 5 V logic is connected to any sensor. I2C addresses are 0x57 (MAX30102), 0x68 (MPU6050 with AD0 low) and 0x3C (SSD1306). There is no address conflict.
2. **DS18B20 uses a separate 1-Wire GPIO** (GPIO4) with a 4.7 kΩ pull-up to 3.3 V. It is powered in 3-wire mode, not parasite mode.
3. **No level shifter is required** for the selected sensors because every logic signal is 3.3 V. The ESP32 is not 5 V tolerant on GPIO.
4. **The device is authenticated with a per-device token**, not with a user ID. The backend maps device token → device → user. The firmware never sends `userId`.
5. **The firmware never fabricates a reading.** Invalid or missing measurements are sent as `null` with a quality/status field. The backend stores them and the dashboard shows "no valid reading" rather than a false number.
6. **The dashboard is real-time via Socket.IO**, with REST polling as a fallback and a stale-data indicator.
7. **All health data is sensitive personal data.** TLS, hashed device tokens, JWT-protected user endpoints, RBAC, audit logs, consent, and a retention policy are part of the design, not optional extras.
8. **The prototype is not a medical device.** Heart rate and SpO2 from a low-cost reflective PPG sensor are estimates affected by motion, perfusion, skin tone, nail polish, ambient light and placement. They must not be used to diagnose disease or change medication.

---

## 4. Document map: the requested 29 sections

Read the four main documents in order. Together they contain the complete report in the exact order requested.

| Requested section | Where it is covered |
|---|---|
| 1. Project Introduction | `01-hardware-design.md` §1 |
| 2. Need for IoT Integration | `01-hardware-design.md` §2 |
| 3. Proposed IoT Solution | `01-hardware-design.md` §3 |
| 4. Overall System Architecture | `01-hardware-design.md` §4; Diagram 1 |
| 5. Hardware Architecture | `01-hardware-design.md` §5; Diagram 2 |
| 6. Components List | `01-hardware-design.md` §6 |
| 7. Detailed Explanation of Each Component | `01-hardware-design.md` §7 |
| 8. Component Selection Justification | `01-hardware-design.md` §8 |
| 9. Complete Circuit Diagram | `01-hardware-design.md` §9; Diagram 3 |
| 10. 2D Hardware Block Diagram | `01-hardware-design.md` §10; Diagram 2 |
| 11. Physical Component Arrangement | `01-hardware-design.md` §11; Diagram 4 |
| 12. Pin-to-Pin Connection Table | `01-hardware-design.md` §12 |
| 13. Power Supply Design | `01-hardware-design.md` §13; Diagram 6 |
| 14. Firmware Architecture | `02-firmware.md` §14 |
| 15. Sample Embedded Code | `02-firmware.md` §15; `firmware/health_node/health_node.ino` |
| 16. Backend Integration | `03-software-integration.md` §16 |
| 17. Database Integration | `03-software-integration.md` §17 |
| 18. Frontend Integration | `03-software-integration.md` §18 |
| 19. Real-Time Data Flow | `03-software-integration.md` §19; Diagrams 5 and 7 |
| 20. Estimated Project Cost | `04-project-plan.md` §20 |
| 21. Human Resources Required | `04-project-plan.md` §21 |
| 22. Five-Member Task Allocation | `04-project-plan.md` §22 |
| 23. Implementation Timeline | `04-project-plan.md` §23 |
| 24. Testing and Validation | `04-project-plan.md` §24 |
| 25. Safety and Privacy | `04-project-plan.md` §25 |
| 26. Limitations | `04-project-plan.md` §26 |
| 27. Future Enhancements | `04-project-plan.md` §27 |
| 28. Conclusion | `04-project-plan.md` §28 |
| 29. References and Purchase Links | `04-project-plan.md` §29 |

---

## 5. What is included in this folder

```text
docs/iot-integration/
├── README.md                         <- this file
├── 01-hardware-design.md             <- architecture, BOM, component deep-dive, circuit, pin table, power
├── 02-firmware.md                    <- firmware architecture, installation, full code explanation
├── 03-software-integration.md        <- backend, Prisma/PostgreSQL, React, WebSocket
├── 04-project-plan.md                <- cost, team, timeline, testing, safety, limitations, references
├── diagrams/
│   ├── README.md                     <- how to edit/render the diagrams
│   ├── 01-system-architecture.svg
│   ├── 01-system-architecture.mmd
│   ├── 02-hardware-block.svg
│   ├── 02-hardware-block.mmd
│   ├── 03-circuit-schematic.svg
│   ├── 04-breadboard-layout.svg
│   ├── 05-data-flow.svg
│   ├── 05-data-flow.mmd
│   ├── 06-power-supply.svg
│   ├── 07-software-integration.svg
│   └── 07-software-integration.mmd
├── firmware/
│   └── health_node/
│       ├── health_node.ino            <- complete ESP32 Arduino sketch
│       └── secrets.example.h          <- copy to secrets.h and fill in
└── reference/
    ├── prisma/iot.prisma              <- models to merge into database/schema/schema.prisma
    ├── backend/                       <- drop-in Express/Socket.IO reference service
    ├── frontend/                      <- typed React hooks and live-vitals components
    └── gateway/gateway-iot.patch.md   <- exact gateway/env/script changes
```

The reference code is deliberately kept outside `backend/services` and `frontend/user/src` so that it cannot break the existing build until the team chooses to integrate it. The integration steps are in `03-software-integration.md`.

---

## 6. Integration summary for the existing platform

The existing repository is a TypeScript monorepo with:

- React 19 + TypeScript + Vite frontends (`frontend/user`, `frontend/admin`, and role portals)
- Node.js + Express microservices behind an API gateway on port 8080
- PostgreSQL with Prisma ORM (`database/schema/schema.prisma`)
- JWT + RBAC conventions documented in `docs/security/security-guidelines.md`
- API envelope `{ success, data, meta }` and gateway prefixes `/api/v1/...`

This proposal adds:

| Layer | Addition |
|---|---|
| New microservice | `backend/services/iot` on port **3012** |
| Gateway route | `/api/v1/iot` → `http://localhost:3012` |
| Database | `devices`, `device_pairing_codes`, `sensor_readings`, `health_alerts`, optional `daily_health_summaries` |
| Device API | `POST /api/v1/iot/ingest` with `Authorization: Bearer <deviceToken>` |
| User API | claim device, list devices, latest reading, history, daily summary, alerts |
| Admin API | list devices, connectivity status, revoke device, ingest stats |
| Real-time | Socket.IO rooms `user:<userId>` and `admin:devices` |
| User UI | `/health/live` page and a live vitals panel on the dashboard |
| Admin UI | `/admin/devices` device-monitoring page |
| Firmware | ESP32 reads sensors, validates, queues, and posts JSON over HTTPS |

Port 3012 is the next free port after analytics (3011). All existing services currently expose only health-check endpoints, so the IoT service is a clean addition; the team must wire the real JWT verification from the auth service when that service is implemented.

---

## 7. Assumptions and unresolved technical uncertainties

These are stated openly so the team does not overclaim.

1. **Auth service implementation:** In this repository snapshot, `backend/services/auth/src/index.ts` exposes only `/health`. The reference IoT user-auth middleware assumes the access token payload contains `sub` (user UUID) and `role` (for example `User`, `Admin`). The team must align this with the final auth service.
2. **Gateway WebSocket support:** The current gateway proxies HTTP with `http-proxy-middleware`. WebSocket upgrade proxying is not configured. For development, connect the React client directly to the IoT service WebSocket URL. For production, add `ws: true` and an `upgrade` handler, or terminate Socket.IO at the gateway.
3. **Breakout-board differences:** MAX30102, MPU6050 and MAX30205 breakout boards differ in regulator, pull-up and pin-order details. Always measure and verify the exact board in hand. The wiring in this proposal assumes:
   - MAX30102 breakout with `VIN`, `GND`, `SDA`, `SCL`, `INT`; powered at **3.3 V**.
   - MPU6050 GY-521 with `VCC`, `GND`, `SDA`, `SCL`, `AD0`, `INT`; powered at **3.3 V** even though the GY-521 accepts 5 V, because its I2C pull-ups may reference VCC.
   - SSD1306 4-pin I2C board at **3.3 V**, address 0x3C.
4. **MAX30205 address:** The 7-bit address depends on A0/A1/A2. With all three tied to GND the datasheet address byte is 0x90, i.e. 7-bit 0x48; some breakouts default to 0x49 or 0x4F. Scan the bus and confirm. This is why MAX30205 is optional in the first build.
5. **DS18B20 is not a core thermometer.** It measures the temperature of its own stainless-steel probe. Under the arm or against the skin it reads a mix of skin and ambient temperature with a lag of tens of seconds. It must be labelled `skinTemperatureC` or `ambientTemperatureC`, never `coreBodyTemperature`.
6. **PPG accuracy:** The MAX30102 is a reflective pulse-oximetry front end, not a calibrated medical oximeter. The firmware's SpO2 calculation uses an empirical ratio-of-ratios curve. It is a wellness estimate. Validation against a commercial pulse oximeter is required, but even a good match does not make the prototype a medical device.
7. **Prices:** All INR prices are approximate retail estimates for December 2026, including GST where the supplier shows inclusive pricing. They are not quotations. Shipping, customs, seller markup and stock change frequently. Verify before purchase.
8. **Power path:** The optional TP4056 + MT3608 battery path is a student-grade solution. TP4056 modules do not provide true power-path/load-sharing. Do not charge and run high loads unattended. The safest demonstration is a 5 V USB power bank. The battery build must follow the safety rules in §25.
9. **Clinical validation:** No clinical validation has been performed. The device must not be presented as a diagnostic, monitoring or emergency device.
10. **Regulatory:** A real product would need BIS/CE/FDA and biomedical safety work. This proposal is for academic research and demonstration only.

---

## 8. Quick-start checklist

1. Read `01-hardware-design.md` and order the **Basic** BOM from §20.
2. Before powering anything, verify every breakout board's pin labels and voltage with a multimeter.
3. Wire the circuit exactly as in §9 and §12. Use a common ground.
4. Copy `firmware/health_node/secrets.example.h` to `secrets.h` and fill in Wi-Fi, API URL, device ID and device token.
5. Open `health_node.ino` in Arduino IDE 2.x, install the ESP32 board package and the listed libraries, select `ESP32 Dev Module`, and upload.
6. Open the Serial Monitor at 115200 baud. Confirm the I2C scan finds 0x57, 0x68 and 0x3C, and that the DS18B20 is detected.
7. Start PostgreSQL, apply the Prisma models, start the gateway and the IoT service.
8. Claim the device in the user UI using the device ID and one-time claim code.
9. Open `/health/live` and confirm readings arrive every 15 seconds.
10. Run the test cases in `04-project-plan.md` §24 and record actual results before the review.

---

## 9. Academic and safety disclaimer

This is a **wellness-monitoring prototype for academic study**. It is not a medical device. It is not intended to diagnose, treat, cure, monitor or prevent any disease, and it must not be used for emergency decisions. Heart rate and SpO2 readings from low-cost optical sensors can be wrong, especially during motion, poor finger contact, cold hands, low perfusion, nail polish, tattoos, or irregular heart rhythms. Temperature readings from a DS18B20 are surface/ambient readings, not core body temperature. Always consult a qualified healthcare professional for medical concerns. The software and hardware are provided as an educational reference, without warranty.

---

## 10. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-14 | Initial complete proposal: hardware, firmware, backend, frontend, diagrams, cost, team plan, testing, safety, references |
