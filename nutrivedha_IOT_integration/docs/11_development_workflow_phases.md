# Development Workflow and Phases

18 phases with outputs and exit criteria. Main document Section 34.

## Phases

| Phase | Name | Key activities | Key output / evidence | Responsible | Week |
|---|---|---|---|---|---|
| P01 | Requirements and scope lock | Wellness boundary, features, ports, sensor list, acceptance criteria | Requirements traceability list; this document Section 7 | Anand / faculty mentor | Week 1-2 |
| P02 | Sensor selection and sourcing | Compare candidates, verify current/interface, order parts from India suppliers | Selected C01-C25; procurement order | Electronics engineer | W2-W3 |
| P03 | Breadboard bring-up: I2C bus | Verify addresses 0x57, 0x69, 0x68, 0x3C; pull-ups; 3.3 V rails | Scanner output; bus waveform check | Firmware + electronics engineer | W4 |
| P04 | Sensor driver integration | MAX30102 FIFO at 100 Hz, MPU6050 50 Hz, DS18B20 12-bit, RTC time set/read | Firmware module tests | Firmware engineer | W4-W5 |
| P05 | Power path and battery safety | Set MT3608 to 5.1 V, verify TP4056 charge, PTC, OR-ing, rail ripple | DMM/scope measurements | Electronics engineer | W5 |
| P06 | Offline storage and timestamping | microSD JSONL logging, RTC timestamps, power-loss recovery | Firmware + SD card logs | Firmware engineer | W5-W6 |
| P07 | Firmware state machine and OLED pages | State machine, button paging, quality flags | Firmware | Firmware engineer | W6 |
| P08 | Backend IoT service (port 3013) | Prisma models, pairing/ingest/alerts endpoints, gateway patch, auth | Service + tests | Backend + DB engineers | W6-W8 |
| P09 | Mobile integration | BLE scan/connect, pairing code claim, live and history screens, offline sync queue | App build + demo | Mobile developer | W7-W10 |
| P10 | End-to-end integration | ESP32 -> BLE -> phone -> gateway -> IoT service -> DB -> dashboards | Integration test report | Whole team | W10-W11 |
| P11 | Test plan execution | TC-01..TC-34 functional, non-functional, hardware tests | Filled test report | QA + team | W11-W12, W16 |
| P12 | PCB design and review | 85x55 mm 2-layer layout, DRC, gerbers, netlist cross-check | KiCad project + gerbers | Electronics + PCB designer | W12-W13 |
| P13 | Enclosure design and fit check | 100x62x18 mm shell, optical/button apertures, battery spacing, vents | CAD files + trial fit | PCB designer + team | W13-W14 |
| P14 | Perfboard/carrier assembly | Solder modules to perfboard per netlist; continuity and polarity checks | Assembled unit | Electronics engineer | W13-W14 |
| P15 | Pilot PCB fabrication and assembly (optional) | Order 5 pcs, assemble first article, compare against perfboard | First-article test report | Electronics engineer | W14-W15 |
| P16 | Field/bench pilot sessions | Controlled resting comparisons vs oximeter/thermometer, motion artefacts, battery runtime | Pilot data sheets | Biomedical advisor + volunteers | W15-W16 |
| P17 | Documentation and reproducibility | This engineering document, spreadsheets, firmware README, wiring guide, BOM | Final package | QA + whole team | W16-W17 |
| P18 | Demo rehearsal and handover | Full offline->online demo, failure scenarios, handover session | Demo script, handover checklist | Project manager | W17-W18 |

## Delivery levels

| Level | Description | Build | Scope |
|---|---|---|---|
| Level 0 - Design table | Documentation and BOM only | Logged in this document; no hardware claimed |
| Level 1 - Breadboard bench prototype | Modules on breadboard with jumpers | Bench-only; no enclosure; bench tests TC-01..TC-11 |
| Level 2 - Perfboard carrier prototype | Soldered point-to-point carrier + enclosure | Handheld demo; all functional tests |
| Level 3 - Pilot PCB (5 pcs) | Custom 2-layer PCB + enclosure | First-article and small pilot; optional |
| Level 4 - Eternal/pilot batch (10-100) | Design-for-manufacture build | Requires design freeze, EMC/safety review, pilot feedback; not claimed now |

## How to execute

1. Lock scope/claims/BOM with advisor. 2. Order in two waves; inspect incoming parts against photos/datasheets. 3. Bring up hardware in dependency order (power -> I2C -> sensors -> storage -> PPG -> battery -> radio). 4. Build backend/DB, then mobile, then E2E (TC-31). 5. Freeze designs; optional pilot PCB. 6. Controlled pilot sessions with consent. 7. Finalise docs/demo/handover.
