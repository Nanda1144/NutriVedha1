# Human Resources

Roles, responsibilities, effort and staffing. Main document Section 35.

## Roles

| Role | Responsibilities | Skills | Hours | Rate INR/h | Notional cost INR | Deliverables |
|---|---|---|---|---|---|---|
| Embedded/firmware engineer | Firmware architecture, sensor drivers, SD/RTC/BLE/sync, unit integration | C/C++ / Arduino-ESP32, I2C/SPI/1-Wire/ADC debugging | 150 | 500 | 75000 | ESP32 firmware source, test logs |
| Electronics hardware engineer | Schematic, breadboard bring-up, power path, PCB layout, assembly | Schematic capture, DMM/oscilloscope, soldering, PCB DRC | 130 | 550 | 71500 | Schematics, BOM, PCB files, assembly record |
| Mobile application developer | BLE service client, pairing, live dashboard, history, offline sync UI | React Native/Flutter + BLE plugin, REST clients | 130 | 450 | 58500 | Mobile screens, BLE integration tests |
| Backend / IoT platform developer | IoT service (port 3013), pairing/ingest/alerts endpoints, gateway patch, auth integration | Node.js/TypeScript, Express, existing NutriVedha services | 140 | 450 | 63000 | API service, gateway patch, endpoint tests |
| Database and integration engineer | Prisma schema (6 tables), migrations, retention and indexing review | PostgreSQL, Prisma ORM, existing schema | 120 | 450 | 54000 | Prisma model, migration, DB tests |
| Biomedical advisor / clinical reviewer | Wellness-vs-medical boundary review, signal-quality review, risk register sign-off | Biomedical instrumentation, clinical risk communication | 90 | 600 | 54000 | Reviewed claims, risk register sign-off |
| QA and documentation engineer | Test plan TC-01..TC-34, evidence capture, user/hardware documentation | Test design, Python/pytest (backend), manual hardware checks | 100 | 450 | 45000 | Test report, this document, sign-off checklist |
| PCB designer / mechanical CAD designer | 2-layer 85x55 mm PCB, enclosure CAD, optical/button apertures, mounting | KiCad, Fusion 360/FreeCAD | 80 | 0 | 0 | Gerbers, DXF/STL, enclosure drawings |
| Project manager / faculty mentor | Scope, milestones, review gates, procurement tracking, demo rehearsal | Project planning, vendor coordination | 60 | 0 | 0 | Gantt, milestone reviews, meeting notes |
| Optional test volunteers | Controlled resting PPG/temperature/motion comparison sessions (non-medical) | Informed consent, rest protocols, comfort feedback | 30 | 0 | 0 | Consent notes, measurement worksheets |

## Totals

Total notional effort: **1,030 person-hours** across 10 roles. Notional imputed labour: **INR 421,000**. The biomedical/clinical reviewer must be independent of implementers for claim sign-off.

## Team scenarios

| Scenario | Roles | Feasibility | Trade-off |
|---|---|---|---|
| Minimum 3 people | Firmware+hardware; backend+DB; mobile+QA; advisor consultant | Tight, 22-26 weeks | Less parallel work; PCB/pilot deferred; advisor still required |
| Recommended 5 people | Firmware, hardware, mobile, backend/DB, QA/docs | Matches 18 weeks | Balanced; PCB CAD shared |
| Full 7-10 people | All roles | 18 weeks with margin | Higher coordination; single PM required |
