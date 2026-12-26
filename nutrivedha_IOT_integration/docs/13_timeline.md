# Project Timeline and Milestones

18-week plan with 6 milestones. Main document Section 36.

## Tasks

| ID | Activity | Start week | End week | Duration (weeks) |
|---|---|---|---|---|
| T01 | Requirements, scope and claims review | 1 | 2 | 2 |
| T02 | Hardware selection, comparison matrix and BOM | 2 | 3 | 2 |
| T03 | Procurement and component incoming check | 2 | 4 | 3 |
| T04 | Breadboard assembly and I2C bring-up | 4 | 4 | 1 |
| T05 | Sensor drivers and OLED status | 4 | 5 | 2 |
| T06 | Power path, charging and battery safety | 5 | 5 | 1 |
| T07 | Offline SD logging, RTC and recovery | 5 | 6 | 2 |
| T08 | Backend IoT service (port 3013) and DB schema | 6 | 8 | 3 |
| T09 | Mobile BLE and sync integration | 7 | 10 | 4 |
| T10 | End-to-end integration and defect fixing | 10 | 11 | 2 |
| T11 | Test plan execution (TC-01..TC-34) | 11 | 12 | 2 |
| T12 | PCB layout, DRC and gerber review | 12 | 13 | 2 |
| T13 | Enclosure CAD and fit check | 13 | 14 | 2 |
| T14 | Perfboard carrier assembly | 13 | 14 | 2 |
| T15 | Pilot PCB fabrication and first-article test | 14 | 15 | 2 |
| T16 | Pilot sessions, documentation and demo/handover | 15 | 18 | 4 |

## Milestones

| Milestone | Description | Target | Exit criteria |
|---|---|---|---|
| M1 | Firmware feature-complete on breadboard | End of W6 | All drivers, state machine, OLED, SD/RTC logging working on bench |
| M2 | IoT backend and database schema complete | End of W8 | Port 3013 service, Prisma models, pairing/ingest endpoints pass tests |
| M3 | Mobile integration complete | End of W10 | BLE pairing, live monitoring, history and offline sync on device |
| M4 | End-to-end integration pass | End of W11 | Offline records sync to DB exactly once |
| M5 | Hardware build (PCB/enclosure) ready | End of W15 | Perfboard carrier / pilot PCB and enclosure pass fit and electrical checks |
| M6 | Documentation, testing and handover | End of W18 | TC-01..TC-34 closed or deferred with justification; demo repeatable |

## Critical path

P02 sourcing -> P03 I2C bring-up -> P04/P05/P06 sensor/power/storage -> P10 integration -> P11 testing -> P16 pilot -> P17/P18 documentation/demo. Drop optional pilot PCB (C33) before dropping safety or E2E tests.
