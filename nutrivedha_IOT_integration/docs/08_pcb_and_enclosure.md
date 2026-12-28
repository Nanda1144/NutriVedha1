# PCB and Enclosure

Pilot PCB and enclosure rules. Main document Sections 32-33.

## PCB specification

- 85 x 55 mm, 2-layer FR4 1.6 mm, 1 oz copper, HASL, 4 x M3 holes.
- Min track/space 0.25/0.2 mm; power >=0.8 mm; bottom ground pour.
- Power section at edge: PTC, USB, TP4056, MT3608; 100 uF at ESP32 VIN.
- Silkscreen labels all pins; note 'MPU AD0=3V3 -> 0x69'; test points 5V_SYS, 3V3, GND, SDA, SCL, GPIO34, GPIO4.
- Optional pads: AD8232, MAX30205/MLX90614, motor, USBLC6.
- DRC clean, netlist cross-check, design review before ordering 5 pcs.

## Enclosure

- 100 x 62 x 18 mm two-part shell, ABS box or PETG 3D print (2 mm wall).
- 6 mm optical aperture with dark foam shroud + clear film; concave fingertip rest.
- 26 x 14 mm OLED window; 8 mm button; side switch slot; probe port with strain relief; USB cutout; vent slots.
- Battery >=15 mm from optics and >=5 mm from boost; four M3 PCB standoffs; strap lugs; label area with serial and disclaimer.

## Status

DESIGN REVIEWED only. Fit check is phase P13; no fabricated PCB or enclosure sample in this package.
