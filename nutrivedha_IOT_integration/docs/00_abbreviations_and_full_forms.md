# Abbreviations and Full Forms (Plain-English Glossary)

Every abbreviation used in the NutriVedha IoT package, with its full form and a plain-English explanation. Mirrors Section 51 of the main document and the 'Full_Forms' sheet in the Excel workbooks.

## How to read this glossary

The short form is what appears in tables and figures; the full form is the expanded name; the plain-English column explains what the term means in this project, so a reader who is new to hardware or to software delivery does not need to look anything up elsewhere.

## Full list

| Short form | Full form | What it means in this document |
|---|---|---|
| BOM | Bill of Materials | The complete shopping list of every part needed, with quantity and price. The base BOM here is components C01-C25. |
| NRE | Non-Recurring Engineering | One-time design, coding, testing and setup work paid once, not per device. Includes labour estimate and tooling. |
| GST | Goods and Services Tax | Government tax added to services (18% assumed for assembly/testing services in India). |
| INR / Rs / ₹ | Indian Rupee | Currency used throughout this workbook. All prices are December-2026 estimates, not quotations. |
| COGS | Cost of Goods Sold | Direct cost to make one device: material + assembly + test + packing + freight + PCB. |
| TCO | Total Cost of Ownership | Everything spent to own/run the project: prototype + tools + spares + (optionally) labour. |
| PCB | Printed Circuit Board | The green/blue board that replaces breadboard wires in the pilot version (85 x 55 mm, 2-layer). |
| PCBA | Printed Circuit Board Assembly | A PCB with components already soldered on it. |
| SMT | Surface-Mount Technology | Tiny parts soldered flat onto PCB pads by a machine; used on modules and pilot board. |
| THT / DIP | Through-Hole Technology / Dual In-line Package | Parts with legs that go through holes; easier for hand soldering and breadboards. |
| CAD | Computer-Aided Design | Software drawings for PCB (KiCad) and enclosure (STL/DXF). |
| DRC | Design Rule Check | Software check that PCB tracks/spacing obey manufacturer limits before ordering. |
| Gerber | Gerber files | Standard manufacturing files sent to a PCB factory. |
| MCU | Microcontroller Unit | The small computer that runs the firmware; here the ESP32 DevKit V1. |
| SoC | System on Chip / State of Charge | In this document: State of Charge (battery percent). Elsewhere: a chip with CPU+radio inside. |
| GPIO | General-Purpose Input/Output | A configurable pin on the ESP32, e.g. GPIO21 = I2C SDA. |
| ADC | Analog-to-Digital Converter | Pin that reads a voltage and converts it to a number; GPIO34 reads battery voltage. |
| PWM | Pulse-Width Modulation | Fast on/off switching used for dimming/motor speed; not used in base build. |
| I2C | Inter-Integrated Circuit | Two-wire bus (SDA = data, SCL = clock) shared by MAX30102, MPU6050, DS3231 and OLED. |
| SPI | Serial Peripheral Interface | Four-wire fast bus (CS, SCK, MOSI, MISO) used by the microSD module. |
| UART | Universal Asynchronous Receiver-Transmitter | Serial TX/RX lines used for USB programming and debug logs. |
| 1-Wire | One-Wire bus | Single data wire (GPIO4) with a 4.7 kΩ pull-up, used by the DS18B20 temperature probe. |
| BLE | Bluetooth Low Energy | Short-range 2.4 GHz radio in ESP32 used by the phone app. |
| GATT | Generic Attribute Profile | How BLE data is organised into services and characteristics (UUIDs a000-a006 here). |
| UUID | Universally Unique Identifier | The long ID string that identifies a BLE service/characteristic. |
| MTU | Maximum Transmission Unit | Largest BLE packet size negotiated; chunks of sync data are sized to fit. |
| Wi-Fi | Wireless Fidelity (IEEE 802.11) | 2.4 GHz network radio used by ESP32 to upload batches to the IoT server. |
| MAC | Media Access Control address | Hardware network ID of a Bluetooth/Wi-Fi chip (derived from ESP32 MAC in this design). |
| NTP | Network Time Protocol | Internet clock service used once to set the DS3231 RTC. |
| RTC | Real-Time Clock | Battery-backed clock chip (DS3231) that keeps the time with power off. |
| EEPROM | Electrically Erasable Programmable Read-Only Memory | Small non-volatile memory; the RTC module has an unused AT24C32 at 0x50. |
| NVS | Non-Volatile Storage | ESP32 flash area that keeps credentials/settings between resets. |
| OLED | Organic Light-Emitting Diode display | Tiny 0.96-inch screen (SSD1306 controller, I2C address 0x3C). |
| LED | Light-Emitting Diode | Indicator light; the MAX30102 uses red and IR LEDs. |
| IR | Infrared | Invisible light used by the pulse sensor for SpO2 estimate. |
| PPG | Photoplethysmography | Optical pulse wave measured by the MAX30102 (red/IR light absorption). |
| SpO2 | Peripheral capillary oxygen saturation (estimate) | Wellness estimate of blood oxygen from PPG; NOT a medical reading. |
| HR | Heart Rate | Beats per minute estimated from PPG (wellness estimate). |
| HRV | Heart-Rate Variability | Beat-to-beat timing variation; future research only, field exists but not validated. |
| IMU | Inertial Measurement Unit | Motion sensor: MPU6050 accelerometer + gyroscope (I2C address 0x69, AD0 tied to 3V3). |
| ECG | Electrocardiogram | Heart electrical waveform; optional AD8232 is NOT part of base build. |
| PTC | Positive Temperature Coefficient fuse | Resettable fuse (500 mA) that limits current and resets after cooling. |
| SPDT | Single-Pole Double-Throw switch | Three-terminal slide switch used as ON/OFF power switch. |
| Li-ion | Lithium-ion battery | Rechargeable 18650 cell (protected, 2600 mAh) powering the portable node. |
| mAh | Milliampere-hour | Battery capacity unit; 2600 mAh means ~2600 mA for one hour ideally. |
| SS34 | Schottky diode SS34 | 3 A, 40 V diode used for OR-ing USB and boost 5 V paths. |
| TP4056 | TP4056 Li-ion charger IC/module | Single-cell battery charger module with DW01 protection. |
| DW01 | DW01 protection IC | Battery protection chip on TP4056 boards (over-charge/discharge/current). |
| MT3608 | MT3608 boost converter | Step-up DC-DC module that raises 3.0-4.2 V battery to 5.1 V. |
| API | Application Programming Interface | Defined URLs/functions the mobile app, firmware and backend use to exchange data. |
| REST | Representational State Transfer | Style of HTTP API using methods like GET and POST; e.g. POST /api/v1/iot/ingest/batch. |
| JSON | JavaScript Object Notation | Text format for data, e.g. {"heart_rate_bpm": 74}. |
| JSONL | JSON Lines | File format with one JSON object per line; used on the microSD queue. |
| CSV | Comma-Separated Values | Simple spreadsheet text format (used by 'Export history' idea). |
| HTTP / HTTPS | Hypertext Transfer Protocol / Secure | Web protocol; HTTPS is HTTP encrypted with TLS. |
| TLS | Transport Layer Security | Encryption layer that protects data in transit (terminated at reverse proxy/gateway). |
| JWT | JSON Web Token | Signed login/provisioning token the gateway verifies before forwarding requests. |
| Idempotent | Idempotent operation | Safe to repeat: re-sending the same reading_id does not create duplicates. |
| QA / QC | Quality Assurance / Quality Control | Processes that prevent and detect defects; QA engineer role and test cases. |
| TC | Test Case | A numbered test (TC-01 to TC-34) with steps, expected result and evidence. |
| FAT32 | File Allocation Table 32-bit | microSD card file system format compatible with the ESP32 SD library. |
| microSD | microSD / SD card | Small removable flash card (16 GB, Class 10) storing the offline queue. |
| USB | Universal Serial Bus | Cable/port used to flash firmware, log serial data and charge a 5 V input. |
| M3 | Metric thread 3 mm | Standard screw size for mounting the PCB/enclosure standoffs. |
| ABS | Acrylonitrile Butadiene Styrene | Common moulded plastic used for off-the-shelf electronics boxes. |
| PETG | Polyethylene Terephthalate Glycol | Strong 3D-printable plastic suggested for the custom enclosure. |
| STL | Standard Tessellation Language (STL file) | 3D-printing mesh file for the enclosure. |
| IDE / CLI | Integrated Development Environment / Command Line Interface | Software editors/tools: Arduino IDE, VS Code, arduino-cli. |
| Git | Git version control | Tool that records code/document changes; repository hosting on GitHub. |
| DB / SQL | Database / Structured Query Language | PostgreSQL stores devices, readings, alerts and summaries. |
| Prisma | Prisma ORM | TypeScript database toolkit that defines the schema and queries. |
| DPDP Act | Digital Personal Data Protection Act, 2023 (India) | Indian privacy law guiding consent, minimal data and no medical claims. |
| PENDING HW VALIDATION | Pending Hardware Validation | Status meaning: designed on paper, not yet tested on a real board. |
| PENDING INTEGRATION | Pending Integration | Status meaning: software contract designed, not yet run end-to-end. |
| Design Reviewed | Design Reviewed (paper only) | Checked by schematic/document review; no physical measurement yet. |
