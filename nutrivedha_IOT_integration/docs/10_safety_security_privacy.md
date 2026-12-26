# Safety, Security and Privacy

Controls for battery, electrical, data and user safety. Main document Sections 23 and 38.

## Safety controls

- Protected cell + TP4056/DW01 + PTC + switch; presetting MT3608 to 5.1 V; current-limited bring-up; continuity checks.
- Vent slots; battery spacing; supervised charging; stop on heat/swelling.
- Surface-only probe; smooth optical window; no insertion into body orifices.
- Certified 5 V adapter; no simultaneous USB + bench supply.

## Security controls

- Existing NutriVedha JWT auth; owner-scoped queries; admin role for registry/revoke.
- Pairing codes hashed, single-use, 10-min expiry, rate limited.
- Device token in NVS; `secrets.example.h` only placeholders; no real secrets in repo.
- TLS at reverse proxy/gateway in deployment (documented limitation for local dev).
- Input validation and body size limit; error codes without internals.

## Privacy and ethics

- Minimal wellness data only; no diagnosis fields; no auto-write into medical records.
- Disclaimers in app; consent for pilot volunteers; informational alerts only; no automated treatment advice.
- No health payloads or tokens in logs.

## Required disclaimer

NutriVedha IoT is a wellness prototype for academic purposes. It is not a medical device and is not intended to diagnose, treat, cure or prevent any disease. All readings are estimates for personal awareness only; consult a qualified healthcare professional for medical advice.
