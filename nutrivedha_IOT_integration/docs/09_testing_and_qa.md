# Testing and QA

34 test cases and QA rules. Main document Section 37. Machine-readable register: `test_cases.xlsx`.

## Register

| ID | Category | Test | Expected result | Status | Corrective / status note |
|---|---|---|---|---|---|
| TC-01 | Power | 5 V rail voltage at VIN under idle and Wi-Fi streaming | 4.9-5.3 V idle; >=4.75 V during TX burst; no reset | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-02 | Power | 3.3 V rail regulation and ripple | 3.23-3.36 V; ripple <100 mV | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-03 | Power | TP4056 charge current and termination | CC ~<=1 A then CV; termination at 4.15-4.20 V; no heating | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-04 | Power | Battery runtime streaming vs periodic BLE vs sleep (if implemented) | Compare to Section 20: ~150 mA streaming (~12 h), ~70 mA periodic, <=1 mA deep sleep | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-05 | Power | PTC trip/reset and Schottky OR-ing behavior | PTC trips without damage; device recovers after cooling | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-06 | Sensor | I2C bus discovery and stability | 0x57, 0x69, 0x68, 0x3C present; zero failed scans | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-07 | Sensor | MAX30102 communication and FIFO read | Part ID matches; 900-1100 samples in 10 s at 100 Hz | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-08 | Sensor | MPU6050 identity, WHO_AM_I, address 0x69 and movement index | WHO_AM_I=0x68; static std <0.05 g; motion raises std and flags artefact | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-09 | Sensor | DS18B20 ROM read and temperature accuracy | Abs error <=1.0 C after 60 s equilibration | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-10 | Sensor | DS3231 timekeeping and battery backup | Drift <=2 s per day | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-11 | Sensor | microSD write/read and full-recovery | <=1 malformed tail line; all prior records parse | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-12 | Sensor | OLED pages and button paging | Each press advances page; 50 ms debounce; no missed/double actions | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-13 | Sensor | Battery voltage measurement vs DMM | Abs error <=0.05 V; no oscillation in UI | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-14 | Sensor | PPG heart rate vs reference oximeter (rest) | Mean difference <=5 bpm; intra-device CV <=10% | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-15 | Sensor | PPG SpO2 estimate vs reference oximeter (rest) | Report mean/95% limits of agreement; warn if >2-3% difference | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-16 | Functional | Firmware boot and sensor initialization | All sensors initialise or clear ERROR state within 5 s | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-17 | Functional | Offline logging for 10 minutes | ~60 records at 10 s period; timestamps monotonic | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-18 | Functional | Power-loss recovery and queue integrity | No duplicate/lost complete records; one corrupt tail line allowed | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-19 | Functional | BLE advertise/connect/disconnect | Reconnect within 5 s; failure logged; no hang | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-20 | Functional | BLE pairing claim and ownership | Valid code binds user; expired/invalid rejected with no binding | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-21 | Functional | Wi-Fi direct upload | Record appears within 5 s; reading_id matches | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-22 | Functional | 16-reading offline batch replay and duplicate protection | All 16 accepted once; second replay shows duplicates accepted_count=0 | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-23 | Functional | Server unreachable backoff | Exponential backoff; queue drains on restore; no data loss | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-24 | Functional | Mobile live dashboard update | Updates >=1 Hz; HR/SpO2 visible; stale indicator within 15 s | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-25 | Functional | Mobile history and daily summary | Matches API/DB values; pagination works | NOT TESTED | PENDING HARDWARE VALIDATION |
| TC-26 | Backend | API health, validation and auth | Health 200; bad input 400; missing JWT 401; wrong owner 403 | NOT TESTED | PENDING INTEGRATION |
| TC-27 | Backend | Batch idempotency and ordering | Unique constraint prevents duplicates; stored recorded_at preserved | NOT TESTED | PENDING INTEGRATION |
| TC-28 | Backend | Alert threshold and acknowledgement flow | Alert created once; PATCH changes status; no repeat spam | NOT TESTED | PENDING INTEGRATION |
| TC-29 | Backend | Port/route check (3013 and gateway) | Gateway routes to port 3013; no collision with 3012 nutritionist | NOT TESTED | PENDING INTEGRATION |
| TC-30 | Mobile | Offline sync replay from phone queue | Queued batch posts once; UI shows sync state; errors surfaced | NOT TESTED | PENDING INTEGRATION |
| TC-31 | Integration | End-to-end offline to cloud to dashboard | Records flow offline->BLE->phone->gateway->3013->DB->dashboard with no loss | NOT TESTED | PENDING INTEGRATION |
| TC-32 | Non-functional | Long-run stability and reconnect under network loss | No crash, queue drains, memory stable, <=1 reconnect failure per 100 attempts | NOT TESTED | PENDING INTEGRATION |
| TC-33 | Integration | Existing authentication compatibility | Existing tokens accepted; user isolation preserved | NOT TESTED | PENDING INTEGRATION |
| TC-34 | Design | Electrical, battery and mechanical design review | No open Critical/High findings; battery/PTC/OR-ing/creepage reviewed | DESIGN REVIEWED (documents) | DESIGN REVIEWED; hardware sample pending |

## Evidence rules

- Record date, tester, firmware/backend commit, hardware serial/revision, instruments, raw values and evidence file path.
- PASS only when criteria are met with evidence attached.
- Critical defects block milestones; High defects block related phase; deferred Medium/Low require written rationale.
- After a fix, re-run affected tests plus TC-06, TC-21, TC-22, TC-31.

## Acceptance targets

HR at rest: mean difference <=5 bpm, CV <=10%. SpO2: report bias and 95% limits of agreement. DS18B20: <=1.0 C after equilibration. Runtime: within ~30% of estimate unless explained.
