# 04 - Project Plan, Cost, Testing, Safety, and References

This document covers the requested sections **20. Estimated Project Cost**,
**21. Human Resources Required**, **22. Five-Member Task Allocation**,
**23. Implementation Timeline**, **24. Testing and Validation**,
**25. Safety and Privacy**, **26. Limitations**, **27. Future Enhancements**,
**28. Conclusion**, and **29. References and Purchase Links**.

---

## 20. Estimated Project Cost

Prices are approximate Indian retail estimates for **December 2026**, in INR,
including GST where the supplier lists inclusive prices. They are planning
figures, not quotations. Stock and shipping vary, and the exact breakout you
receive may differ slightly.

### 20.1 Configuration A - Essential USB bench prototype

| # | Component | Qty | Low (INR) | High (INR) |
|---:|---|---:|---:|---:|
| 1 | ESP32 DevKit V1 (30-pin) | 1 | 370 | 500 |
| 2 | MAX30102 breakout | 1 | 150 | 260 |
| 3 | MPU6050 GY-521 | 1 | 145 | 200 |
| 4 | DS18B20 waterproof probe | 1 | 65 | 150 |
| 5 | SSD1306 0.96" OLED | 1 | 100 | 225 |
| 6 | Tactile button | 1 | 5 | 15 |
| 7 | Pull-up resistors (4.7k x3) | 3 | 3 | 8 |
| 8 | Capacitors (100uF, 10uF, 0.1uF x4) | 1 set | 20 | 60 |
| 9 | Breadboard 830-point | 1 | 90 | 150 |
| 10 | Jumper wires (M-M, M-F) | 1 set | 80 | 150 |
| 11 | USB data cable | 1 | 80 | 150 |
| 12 | 5V 1A USB supply | 1 | 150 | 400 |
| 13 | Header pins | 1 set | 30 | 80 |
| 14 | Enclosure | 1 | 150 | 350 |
| 15 | Optional battery divider (2x100k + 0.1uF) | 1 | 3 | 8 |
| | **Subtotal per unit** | | **1,441** | **2,706** |

Round planning figure: **~₹2,000 per unit** (mid-range).

### 20.2 Configuration B - Portable battery build

Adds the optional battery path to Configuration A:

| # | Component | Qty | Low (INR) | High (INR) |
|---:|---|---:|---:|---:|
| 16 | TP4056 charger with protection | 1 | 50 | 100 |
| 17 | MT3608 boost converter | 1 | 60 | 120 |
| 18 | Protected 18650 cell (2600 mAh) | 1 | 150 | 450 |
| 19 | 18650 holder | 1 | 25 | 60 |
| 20 | Slide switch | 1 | 10 | 25 |
| 21 | PTC resettable fuse | 1 | 10 | 25 |
| 22 | Schottky diodes (SS34) | 2 | 20 | 50 |
| | **Battery add-on** | | **325** | **830** |
| | **Subtotal per unit (A+B)** | | **1,766** | **3,536** |

Round planning figure: **~₹2,600 per portable unit**.

### 20.3 Configuration C - Advanced build

Adds clinical-grade contact temperature, non-contact IR, a custom PCB, and
robustness parts:

| # | Component | Qty | Low (INR) | High (INR) |
|---:|---|---:|---:|---:|
| 23 | MAX30205 contact temperature breakout | 1 | 640 | 1,700 |
| 24 | MLX90614 / GY-906 IR thermometer | 1 | 800 | 1,200 |
| 25 | Custom 2-layer PCB (5 pcs, incl. shipping) | 1 lot | 800 | 2,000 |
| 26 | ESD/transient protection | 3 | 20 | 60 |
| 27 | ATECC608A secure element | 1 | 250 | 500 |
| 28 | Vibration motor + driver (optional) | 1 | 60 | 120 |
| | **Advanced add-on** | | **2,570** | **5,580** |
| | **Subtotal per unit (A+B+C, PCB amortised)** | | **~3,700** | **~7,500** |

Round planning figure: **~₹5,500 per advanced unit** once the 5-PCB batch is
shared across units. Adding the advanced parts to a portable unit therefore
lands around **~₹3,700-7,500 per unit**.

### 20.4 Tools and test equipment (one-time, shared by the team)

| Item | Purpose | Low (INR) | High (INR) |
|---|---|---:|---:|
| Digital multimeter | Voltage, continuity, current | 500 | 1,500 |
| Soldering iron + solder + flux | Headers and PCB | 400 | 1,000 |
| Wire stripper/cutter | Cable prep | 150 | 400 |
| Helping hands / tweezers | Assembly | 200 | 500 |
| Heat-shrink tubing | Insulation | 50 | 150 |
| Foam tape / hot glue | Mounting | 50 | 150 |
| Isopropyl alcohol wipes | Sensor cleaning | 50 | 100 |
| USB power meter | Current logging | 300 | 800 |
| Pulse oximeter (reference) | HR/SpO2 validation | 800 | 1,500 |
| Digital thermometer (reference) | DS18B20 validation | 150 | 400 |
| **Subtotal** | | **2,650** | **6,500** |

### 20.5 Recommended team budget

A realistic five-member academic build: **3 portable units + 2 spare sensor
sets + shared tools**.

| Line | Low (INR) | High (INR) |
|---|---:|---:|
| 3 x portable unit (Config B) | 5,298 | 10,608 |
| Spare sensors and consumables | 1,000 | 2,500 |
| Shared tools and test equipment | 2,650 | 6,500 |
| Enclosure / 3D printing extras | 300 | 800 |
| **Total** | **9,248** | **20,408** |

Recommended planning figure: **₹12,000-16,000**, with a **15% contingency** for
shipping and re-buys.

### 20.6 Software and hosting cost

| Item | Cost |
|---|---|
| All software (Node, React, Prisma, PostgreSQL, Socket.IO, Arduino) | ₹0 (open source) |
| Local development | ₹0 |
| Optional cloud (Render/Neon free tier to small paid tier) | ₹0 - ₹1,500 / month |
| TLS certificate | ₹0 (Let's Encrypt / platform-managed) |
| Domain (optional) | ₹800 - ₹1,200 / year |

For the academic demo, software cost is effectively **₹0** if everything runs
locally or on free tiers.

### 20.7 What is excluded

- Labour cost (student project).
- Clinical validation or regulatory certification (out of scope; see section 25).
- A production SIM/cellular plan (Wi-Fi is used).
- Extended warranty or spares beyond the contingency.

---

## 21. Human Resources Required

### 21.1 Roles and skills

| Role | Core skills | Why needed |
|---|---|---|
| Embedded / Firmware Engineer | C/C++, Arduino-ESP32, I2C/1-Wire, sensor libraries, non-blocking design | Sensor drivers, sampling, filtering, upload logic |
| Hardware / Electronics Engineer | Schematic reading, breadboarding, soldering, power design, multimeter | BOM, circuit, assembly, power and battery safety |
| Backend Engineer | Node.js, Express, TypeScript, Prisma/PostgreSQL, REST, JWT | IoT service, schema, auth, alerts, gateway |
| Frontend Engineer | React 19, TypeScript, Tailwind, data fetching, Socket.IO client | Live vitals panel, claim flow, admin device page |
| QA / Integration / Documentation Lead | Test design, end-to-end testing, technical writing, coordination | Integration, validation, report, demo |
| Faculty advisor / mentor (optional) | Review, safety sign-off | Guidance and risk review |

### 21.2 Minimum viable team

Five people can cover all roles with pairing:

- Firmware + hardware can be one person for a simple build, but are split for
  speed and cross-checking.
- Backend and frontend are separate for parallelism.
- QA doubles as the integration lead and document owner.

This maps directly onto the five-member allocation in section 22.

### 21.3 Time commitment

For an 8-week academic project: roughly **10-15 hours per member per week**,
with peaks during hardware bring-up and final integration.

---

## 22. Five-Member Task Allocation

Each member owns one primary area and one secondary area so the team is not
blocked when someone is unavailable.

| Member | Primary responsibility | Secondary responsibility | Key deliverables | Est. working days |
|---|---|---|---|---:|
| **M1 - Hardware Lead** | BOM, circuit, breadboard assembly, power/battery, enclosure | Validate sensors with a multimeter; support firmware debugging | Working hardware, wiring diagram, power budget, enclosure | 18-22 |
| **M2 - Firmware Lead** | ESP32 sketch: sampling, HR/SpO2, motion, temperature, queue, upload, display | Help with hardware bring-up and sensor calibration | Flashing firmware, payload schema, Serial test log | 20-24 |
| **M3 - Backend Lead** | IoT microservice, Prisma schema, device auth, idempotent ingest, alerts, gateway route | DB migrations and security review | Running service, migrated DB, API docs, gateway patch | 20-24 |
| **M4 - Frontend Lead** | Live vitals panel, claim flow, admin device page, Socket.IO hook | UX states, accessibility, visual consistency | User `/health/live`, admin `/admin/devices`, realtime | 18-22 |
| **M5 - QA / Integration Lead** | Test plan, end-to-end integration, validation against reference devices, report and demo | Privacy/safety documentation, task tracking | Test report, integration checklist, final report, demo | 20-24 |

### 22.1 Shared responsibilities

| Activity | Owners |
|---|---|
| Requirements and data model review | All |
| End-to-end demo rehearsal | All |
| Security and privacy review | M3 + M5 |
| Sensor validation sign-off | M1 + M2 + M5 |
| Final presentation | M5 coordinates |

### 22.2 Hand-off points

| Hand-off | From -> To | Artefact |
|---|---|---|
| Wiring ready | M1 -> M2 | Pin table + assembled breadboard |
| Payload frozen | M2 -> M3 | JSON schema + example readings |
| API frozen | M3 -> M4 | Endpoint list + example responses |
| Real-time events | M3 -> M4 | Event names + payloads |
| Integration build | M3 + M4 -> M5 | Running stack + test credentials |
| Validation results | M5 -> All | Test report + defect list |

---

## 23. Implementation Timeline

An 8-week (40 working day) plan with a one-week buffer is realistic for a
five-member student team. Adjust dates to the academic calendar.

### 23.1 Phases

| Phase | Weeks | Goal | Exit criteria |
|---|---|---|---|
| P0 - Setup & design | 1 | Requirements, BOM order, repo/dev environment, schema draft | Parts ordered, dev environment runs, schema reviewed |
| P1 - Hardware bring-up | 2 | Breadboard works, each sensor detected | I2C scan shows 0x57/0x68/0x3C, DS18B20 reads, OLED on |
| P2 - Firmware core | 3 | Sampling + algorithms + payload | Serial prints valid JSON, nulls on no-signal |
| P3 - Backend core | 4 | Service, DB, auth, ingest, idempotency | `curl` ingest returns 201, duplicates return 200 |
| P4 - Frontend core | 5 | Service client, hook, live panel, admin page | Panel shows live values; admin lists devices |
| P5 - Integration | 6 | Real-time end-to-end, battery, alerts | Device -> DB -> socket -> UI works; battery runs |
| P6 - Testing & hardening | 7 | Full test pass, validation, security fixes | All critical tests pass; defects triaged |
| P7 - Demo & report | 8 | Final demo, documentation, buffer | Demo rehearsed, report submitted |

### 23.2 Gantt (ASCII)

```text
Week          1    2    3    4    5    6    7    8
M1 Hardware  #### #### ##
M2 Firmware       #### #### ####
M3 Backend             #### #### ####
M4 Frontend                 #### #### ####
M5 QA/Integ                       #### #### #### ####
Milestones   M0   M1   M2   M3   M4   M5   M6   M7
```

### 23.3 Milestones

| Milestone | End of week | Definition of done |
|---|---|---|
| M0 Setup | 1 | Parts ordered, environment and schema ready |
| M1 Sensors alive | 2 | Every sensor detected and producing readings |
| M2 Firmware payload | 3 | Valid JSON with honest nulls over Serial |
| M3 Ingest working | 4 | Device reading stored in PostgreSQL, duplicates handled |
| M4 UI live | 5 | Live panel and admin device list render real data |
| M5 End-to-end | 6 | Realtime device -> UI verified; portable power works |
| M6 Tested | 7 | Validation and security tests pass, defects closed |
| M7 Demo | 8 | Rehearsed demo + final report |

### 23.4 Critical path and risks

The critical path is **hardware bring-up -> firmware payload -> backend ingest
-> frontend live view**. Mitigations:

- Order parts in week 1; keep a spare sensor set.
- Freeze the payload schema at M2 so backend and frontend are not blocked.
- Keep the REST fallback so the demo does not depend on WebSockets.
- Keep a recorded demo as a backup.

---

## 24. Testing and Validation

### 24.1 Test levels

| Level | What is tested | Owner |
|---|---|---|
| Unit | Firmware helpers, Zod schemas, DTO serialization | M2 / M3 |
| Integration | Ingest -> DB, claim -> device -> token | M3 |
| Hardware | Each sensor, power rails, battery path | M1 / M2 |
| Real-time | Socket events and room isolation | M3 / M4 |
| End-to-end | Device -> gateway -> service -> DB -> UI | M5 |
| Validation | Sensor accuracy against reference devices | M2 / M5 |
| Security | Auth, token hashing, ownership, revocation | M3 / M5 |

### 24.2 Representative test cases

| ID | Layer | Input / action | Expected result |
|---|---|---|---|
| TC-01 | Hardware | Power on with USB | Boots, Serial prints boot log, no resets |
| TC-02 | Hardware | I2C scan | Finds 0x57, 0x68, 0x3C |
| TC-03 | Hardware | Touch DS18B20 | Temperature in plausible range, not -127 |
| TC-04 | Firmware | Finger off sensor | `fingerPresent=false`, HR/SpO2 null |
| TC-05 | Firmware | Finger on sensor at rest | HR within 30-220, SpO2 70-100, flags true |
| TC-06 | Firmware | Wi-Fi off | Payloads queue, no crash |
| TC-07 | Firmware | Wi-Fi restored | Queue flushes, readings appear |
| TC-08 | Backend | Valid ingest | 201, row stored, device lastSeen updated |
| TC-09 | Backend | Same readingId twice | Second returns 200 duplicate, one row |
| TC-10 | Backend | Wrong device token | 403/401, no row |
| TC-11 | Backend | Invalid body | 400 with field errors |
| TC-12 | Backend | High HR reading | HealthAlert HIGH_HR created and emitted |
| TC-13 | Backend | Revoke device | Old token rejected, status REVOKED |
| TC-14 | Frontend | Socket connected | Panel updates without refresh |
| TC-15 | Frontend | Socket dropped | Hook polls, values still update |
| TC-16 | Frontend | Null measurement | UI shows `--`, not 0 |
| TC-17 | Security | User A requests User B device | 404/403, no data leak |
| TC-18 | Security | No token on socket | Connection rejected |
| TC-19 | Power | Battery runtime | Meets ~13-15 h estimate within 20% |
| TC-20 | E2E | Full flow | Device to screen within one 15 s cycle |

### 24.3 Sensor validation method

- **HR/SpO2:** compare with a commercial pulse oximeter over 1-2 minutes at
  rest; record agreement and note motion artefact. Report as a wellness trend.
- **Temperature:** validate the DS18B20 in a stirred water bath against a
  reference thermometer across 25-45 °C.
- **Motion:** confirm the movement index rises while walking and falls at rest.
- **Battery:** compare reported pack voltage with a multimeter.

### 24.4 Acceptance criteria

The prototype is acceptable for the academic demo when:

1. All critical tests (TC-01 to TC-14, TC-17, TC-18) pass.
2. No fabricated values are ever shown (null + flag path verified).
3. End-to-end latency is within one upload cycle.
4. The device runs at least 2 hours on battery without reset.
5. Duplicate ingest never creates two rows.
6. A user cannot read another user's device.

### 24.5 Defect severity

| Severity | Definition | Action |
|---|---|---|
| Critical | Data leak, fabricated value, crash, unsafe power | Fix before demo |
| High | Ingest/claim broken, no realtime | Fix before demo |
| Medium | UI glitch, missing hint | Fix if time allows |
| Low | Cosmetic | Backlog |

---

## 25. Safety and Privacy

### 25.1 Electrical safety

- The design is **low-voltage** (5 V USB, 3.3 V logic). Never connect it to
  mains; use a certified 5 V adapter.
- Verify polarity before connecting the 18650. Do not solder directly to a cell.
- Use only **protected** Li-ion cells and a holder. Never use a swollen or
  damaged cell.
- Do not charge and stream continuously for long periods; monitor temperature.
- Add a PTC fuse on the USB input and Schottky OR-ing if both sources connect.
- Power off before rewiring to avoid shorts and damaged pins.

### 25.2 Sensor and user safety

- The MAX30102 optical window should be cleaned between users.
- The DS18B20 probe should be disinfected between users if it touches skin.
- Do not apply strong pressure to the finger; it distorts the PPG signal and can
  be uncomfortable.
- Keep the electronics and battery away from the skin-contact sensors; warm
  components bias temperature readings.
- The device is not waterproof beyond the DS18B20 probe tip.

### 25.3 Data privacy

| Risk | Control |
|---|---|
| Unauthorised reading access | Every user route filters by `userId`; sockets join `user:<userId>` only |
| Token theft | Device tokens stored hashed + pepper; raw token returned once |
| Pairing code reuse | Single-use, time-limited, hashed at rest |
| Data in transit | HTTPS and WSS in production |
| Over-collection | Store derived values only, no raw waveforms, no name/email on device |
| PII exposure in logs | Do not log tokens, JWTs, or full payloads |
| Retention | Document a retention window; summarise and delete old raw rows |
| Revocation | Device revoke rotates the token hash |

If the project is deployed in India, align with the **Digital Personal Data
Protection Act, 2023 (DPDP)** principles: purpose limitation, consent, data
minimisation, and the right to erasure. For a purely academic demo with consenting
volunteers, document consent and do not publish identifiable data.

### 25.4 Medical and ethical disclaimer

This is an **academic wellness prototype, not a medical device**. It is not
certified under any medical-device regulation (for example IEC 60601 or ISO
13485), and it must not be used to diagnose, treat, or make clinical decisions.
All heart-rate, SpO2, and temperature values are **estimates**. The UI and report
must show this disclaimer. Any interpretation that could imply a diagnosis is out
of scope.

### 25.5 Responsible disclosure

If a volunteer feels unwell, stop the session and seek professional medical
advice. The device is not an emergency monitor, and no alert is a substitute for
clinical care.

---

## 26. Limitations

| Limitation | Impact | Mitigation / honest framing |
|---|---|---|
| MAX30102 is wellness-grade | SpO2 is an estimate, motion-sensitive | Label "estimate"; require finger-present; show quality flags |
| DS18B20 measures surface, not core | Skin/ambient only | Call it "skin temperature"; optional MAX30205 upgrade |
| Single-point PPG | No blood pressure, no ECG | Do not claim those measurements |
| Motion artefact | Noisy HR/SpO2 during movement | Show low-quality state; advise rest for readings |
| Wi-Fi dependency | Offline when out of range | RAM queue, stale badge, REST fallback |
| Coarse 15 s upload cadence | Not continuous monitoring | Lower interval for research; document trade-off |
| RAM-only queue | Power cycle loses queued data | Acceptable for demo; optional flash/SD logging |
| Prototype enclosure | Not rugged or waterproof | Bench/demo use; handle with care |
| No per-user calibration | Individual variation | Trend, not absolute; validate against references |
| Battery runtime ~13-15 h | Not multi-day | Deep-sleep duty cycling is future work |
| No clinical validation | Cannot be a medical claim | Explicit disclaimer; validation is future work |
| `setInsecure()` in demo TLS | Weak transport validation | Pin root CA for real use |
| Unauthenticated admin auth assumption | Depends on real JWT claims | Confirm claims when the auth service is built |

---

## 27. Future Enhancements

1. **Deep-sleep duty cycling** to extend battery life to multiple days.
2. **BLE provisioning** so Wi-Fi credentials are set from a phone, not re-flashed.
3. **Signed OTA updates** with rollback.
4. **Hardware secure element** (ATECC608A) for device keys.
5. **MAX30205** for closer-to-core contact temperature.
6. **ML-based activity/sleep classification** on the backend using motion and HR.
7. **Arrhythmia screening research** (clearly non-diagnostic, with clinical
   partners and ethics approval).
8. **MQTT** for scaling to many devices with a broker.
9. **Edge feature extraction** to reduce upload volume.
10. **Multi-device dashboards** and family/caregiver access with consent.
11. **Native mobile app** with background sync.
12. **Nightly summary job** and long-term trend analytics.
13. **Alert acknowledgement workflow** and notification-service integration.
14. **Accessibility and localisation** for wider use.

---

## 28. Conclusion

This proposal adds a complete, honest IoT monitoring layer to NutriVedha without
disrupting the existing architecture. An ESP32 reads a MAX30102 (HR/SpO2
estimate), MPU6050 (motion), DS18B20 (skin/ambient temperature), and an optional
battery divider, then posts validated JSON over HTTPS to a new IoT microservice.
The service authenticates each device with a hashed token, stores readings
idempotently in PostgreSQL via Prisma, raises wellness alerts, and streams live
updates to the user and admin dashboards over Socket.IO.

The design is deliberately conservative: it uses parts that are cheap and
available in India, keeps a single 3.3 V logic level, avoids boot-strapping pins,
and never fabricates a measurement. Missing data is sent as `null` with a
quality flag, and every screen carries the "wellness estimate, not a medical
diagnosis" disclaimer. The reference code is kept outside the live build so the
team can integrate it safely, and the cost, staffing, timeline, testing, and
safety sections give a realistic path from breadboard to demo.

With the recommended ₹12,000-16,000 budget, a five-member team can deliver a
working, defensible prototype in about eight weeks, and the future-enhancement
list provides a clear route toward a more capable system.

---

## 29. References and Purchase Links

### 29.1 Datasheets and technical documentation

| Topic | Source |
|---|---|
| ESP32 series | Espressif Systems - https://www.espressif.com/en/products/socs/esp32 |
| ESP32 Arduino core | https://docs.espressif.com/projects/arduino-esp32/en/latest/ |
| MAX30102 optical sensor | Analog Devices / Maxim - https://www.analog.com/en/products/max30102.html |
| MPU6050 6-axis IMU | TDK InvenSense - https://invensense.tdk.com/products/motion-tracking/6-axis/mpu-6050/ |
| DS18B20 temperature sensor | Analog Devices - https://www.analog.com/en/products/ds18b20.html |
| MAX30205 body temperature | Analog Devices - https://www.analog.com/en/products/max30205.html |
| MLX90614 IR thermometer | Melexis - https://www.melexis.com/en/product/MLX90614 |
| SSD1306 OLED controller | Solomon Systech (SSD1306 datasheet) |
| TP4056 Li-ion charger | NanJing Top Power (TP4056 datasheet) |
| MT3608 boost converter | Aerosemi (MT3608 datasheet) |

### 29.2 Software libraries and frameworks

| Library / framework | Source |
|---|---|
| SparkFun MAX3010x library | https://github.com/sparkfun/SparkFun_MAX3010x_Sensor_Library |
| Adafruit MPU6050 | https://github.com/adafruit/Adafruit_MPU6050 |
| OneWire | https://github.com/PaulStoffregen/OneWire |
| DallasTemperature | https://github.com/milesburton/Arduino-Temperature-Control-Library |
| U8g2 | https://github.com/olikraus/u8g2 |
| ArduinoJson | https://arduinojson.org |
| Express | https://expressjs.com |
| Prisma | https://www.prisma.io/docs |
| Socket.IO | https://socket.io/docs/v4 |
| Zod | https://zod.dev |
| React | https://react.dev |
| PostgreSQL | https://www.postgresql.org/docs |

### 29.3 Indian component suppliers (search the part name)

| Supplier | Site |
|---|---|
| Robu.in | https://robu.in |
| Robocraze | https://robocraze.com |
| Quartz Components | https://quartzcomponents.com |
| ThinkRobotics | https://thinkrobotics.com |
| ProtoCentral (sensor breakouts) | https://protocentral.com |
| RobuKits | https://robukits.com |

Supplier stock and prices change frequently. Confirm the exact breakout pinout
and voltage before powering, and prefer protected 18650 cells from a reputable
seller.

### 29.4 Standards and guidance (informational)

- IEC 60601 series - medical electrical equipment safety (reference only; this
  prototype is not certified).
- ISO 13485 - medical device quality management (reference only).
- Digital Personal Data Protection Act, 2023 (India) - privacy principles.
- WHO guidance on digital health interventions - for context on responsible
  wellness tools.

### 29.5 Internal references

| Document | Purpose |
|---|---|
| [`README.md`](./README.md) | Package index and assumptions |
| [`01-hardware-design.md`](./01-hardware-design.md) | Hardware, circuit, pin table, power |
| [`02-firmware.md`](./02-firmware.md) | Firmware architecture and code |
| [`03-software-integration.md`](./03-software-integration.md) | Backend, DB, frontend, realtime |
| [`reference/backend/`](./reference/backend/) | Drop-in IoT service |
| [`reference/prisma/iot.prisma`](./reference/prisma/iot.prisma) | Prisma models |
| [`reference/frontend/`](./reference/frontend/) | Typed service, hook, UI |
| [`reference/gateway/gateway-iot.patch.md`](./reference/gateway/gateway-iot.patch.md) | Gateway/env/script changes |
| [`diagrams/`](./diagrams/) | Architecture and flow diagrams |
