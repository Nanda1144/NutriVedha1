# NutriVedha IoT Integration — Editable Project Tree

This folder is the editable companion to the main engineering package:
`nutrivedha_IOT_integration.docx` / `.pdf` (Document ID NV-IOT-ENG-2026-001, v1.0, 24 December 2026, 51 sections, landscape edition).

Page 2 of the PDF is a one-page **Cost Summary at a Glance** (one device, every component one by one, tools, software, spares, final total). Section 50 is the **Circuit Design and Breadboard Wiring Guide** (Figures 20 and 21). Section 51 is the **Abbreviations and Full Forms** glossary.

## Contents

| Path | Description |
|---|---|
| `bill_of_materials.xlsx` | README, Cost_Summary_OnePage, Base BOM (C01-C25), optional items (C26-C34), tools, spares, photo provenance, Full_Forms |
| `component_comparison.xlsx` | README, 23-column master component comparison matrix, Full_Forms |
| `cost_estimation.xlsx` | README, Cost_Summary_OnePage (one device + every component + bulk prices + tools + software + spares + final total), Assumptions, Base_BOM, Prototype, Batch (10/50/100), NRE, Scenarios, Time, Full_Forms |
| `test_cases.xlsx` | TC-01 to TC-34 register with empty Actual result / evidence / defect columns |
| `docs/` | Markdown working documents mirroring the main package sections; `00_abbreviations_and_full_forms.md` (all full forms) and `16_cost_summary_one_page.md` (one-page cost summary) |
| `firmware/health_node/` | Reference modular Arduino-ESP32 firmware (NOT hardware-verified) |
| `integration/` | Reference IoT backend service files, Prisma schema, SQL DDL, gateway patch, mobile API/BLE notes |
| `assets/` | Generated diagrams and real component photographs (copied from the build) |

## Quick facts

- Controller: ESP32 DevKit V1; sensors: MAX30102 (0x57), MPU6050 (**0x69**, AD0=3V3), DS18B20 (GPIO4), DS3231 RTC (0x68), SSD1306 OLED (0x3C), microSD SPI (GPIO5/18/23/19), button GPIO27, battery sense GPIO34.
- IoT backend service port: **3013** (gateway routes `/api/v1/iot` -> 3013). Port 3012 is the existing nutritionist service.
- Base BOM: INR 3,349 (estimates). Bench prototype landed incl. contingency (ONE DEVICE): INR 4,201. Tools: INR 4,559; software: INR 0 (all free / open source); spares: INR 2,200; **final prototype development cash total: INR 10,960**.
- Batch material/services (excluding NRE): 10 units INR 39,647; 50 units INR 174,906; 100 units INR 320,868.
- Timeline: 18 weeks, 18 phases, 6 milestones; notional effort 1,030 person-hours across 10 roles.
- **Status:** wellness prototype, not a medical device. Design reviewed on paper; all hardware tests are NOT TESTED / PENDING HARDWARE VALIDATION; backend/mobile tests PENDING INTEGRATION.

## Regenerating the main document

From the repository root:

```powershell
python tmp/build/circuit_figs.py # regenerate Figures 20-21 (circuit schematic, breadboard layout)
python tmp/build/main.py        # rebuild DOCX (needs tmp/build/data*.py, part*.py, docx_kit.py, assets)
python tmp/build/export_pdf.py  # Word COM: update TOC/fields, save DOCX, export PDF
python tmp/build/make_tree.py   # rebuild this tree (spreadsheets, docs, asset copies)
```

## Safety

Use only a protected 18650 cell and holder; set the MT3608 boost to 5.1 V before connecting the ESP32; never connect USB and an external 5 V supply at the same time; never solder directly to a Li-ion cell. See `docs/04_power_and_battery.md` and `docs/10_safety_security_privacy.md`.
