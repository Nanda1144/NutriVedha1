# Diagrams

Seven diagrams support the IoT integration report. The `.svg` files are ready to
open in any browser, embed in a report, or export to PDF. The `.mmd` files are
Mermaid sources for the diagrams that are useful to edit as code.

| File | Section | What it shows |
|---|---|---|
| `01-system-architecture.svg` / `.mmd` | 01 §4 | Users, gateway, IoT service, existing services, database, device |
| `02-hardware-block.svg` / `.mmd` | 01 §5, §10 | ESP32 with sensors, power, and the cloud link |
| `03-circuit-schematic.svg` | 01 §9 | Simplified wiring: I2C bus, 1-Wire, button, divider, power |
| `04-breadboard-layout.svg` | 01 §11 | Suggested breadboard and enclosure arrangement |
| `05-data-flow.svg` / `.mmd` | 03 §19 | End-to-end ingest-to-UI flow with fallback polling |
| `06-power-supply.svg` | 01 §13 | USB and battery paths, regulator, loads, runtime |
| `07-software-integration.svg` / `.mmd` | 03 §16-19 | Layered software architecture |

## Viewing

- **SVG:** double-click, or open in Chrome/Edge/Firefox. They scale cleanly.
- **Mermaid:** paste into https://mermaid.live, or use the Mermaid plugin for
  VS Code / GitHub / GitLab markdown.

## Editing

- The SVGs are hand-written and use a small, consistent palette:
  - Forest `#2f5d50`, teal `#2f8f6f`, olive `#7a8a44`, sand `#a98b3f`,
    ink `#3c4a44`, muted `#6b7a72`, background `#fbf9f3`.
- Keep text as text (not paths) so it stays searchable and selectable.
- If you edit geometry, keep the `viewBox` and update the `width`/`height` to
  match.
- Prefer updating the `.mmd` source first, then re-export if a diagram changes
  meaning.

## Exporting to the report

- **PNG:** open the SVG and use the browser's print-to-PDF, or a tool such as
  Inkscape: `inkscape 01-system-architecture.svg --export-type=png`.
- **PDF:** `inkscape 03-circuit-schematic.svg --export-type=pdf`.
- Insert the PNG/PDF into the report at a readable size; the SVGs are designed
  for a landscape page.

## Notes

- The circuit and breadboard diagrams are **conceptual**. Always verify the
  exact breakout pin order and voltage before powering a real board.
- Diagram 3 is intentionally simplified to stay readable; the authoritative
  net-by-net description is in `01-hardware-design.md` §9 and the pin table in
  §12.
