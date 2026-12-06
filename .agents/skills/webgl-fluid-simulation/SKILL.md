---
name: webgl-fluid-simulation
description: >-
  GPU-accelerated Navier-Stokes WebGL fluid dynamics simulation skill based on
  PavelDoGreat/WebGL-Fluid-Simulation (Jos Stam Stable Fluids, multi-pass Bloom
  pyramid, Sunrays, vorticity confinement, surface shading, and React/Vite integration).
  Use whenever implementing interactive liquid smoke cursors, flowing WebGL fluid
  backgrounds, pointer-reactive fluid splashes, or shader post-processing.
---

# WebGL Fluid Simulation Skill (`PavelDoGreat/WebGL-Fluid-Simulation`)

Canonical architecture and shader pipeline for real-time 2D GPU Navier-Stokes fluid
dynamics (`curl`, `vorticity`, `divergence`, iterative Jacobi `pressure`, `gradientSubtract`,
semi-Lagrangian `advection`, surface `shading`, 8-level `Bloom` mipmap pyramid, and
optional volumetric `Sunrays`).

Reference source archived locally:
- Upstream engine & GLSL shaders: [references/script.js](./references/script.js)
- MIT License attribution: [references/LICENSE](./references/LICENSE)

---

## Core Shader & Physics Pipeline

Each animation frame runs two phases on half-float ping-pong FBOs (`RGBA16F` / `RG16F` / `R16F`):

1. **Advection & Force Step (`step(dt)`)**:
   - `curlShader`: Computes local velocity rotation (`R - L - T + B`).
   - `vorticityShader`: Applies vorticity confinement force scaled by `CURL` (`24–38`) to preserve organic swirling eddies.
   - `divergenceShader`: Measures velocity expansion/compression.
   - `clearShader` (`PRESSURE = 0.8`) + `pressureShader` (`PRESSURE_ITERATIONS = 16–20`): Iterative Jacobi Poisson solver for incompressibility.
   - `gradientSubtractShader`: Projects velocity to divergence-free flow.
   - `advectionShader`: Advects velocity (`VELOCITY_DISSIPATION`) then dye (`DENSITY_DISSIPATION`), using hardware `LINEAR` filtering or `MANUAL_FILTERING` bilinear fallback.

2. **Post-Processing & Composite (`render()`)**:
   - **Shading**: Computes finite-difference surface normal `normalize(vec3(dx, dy, length(texelSize)))` lit along `vec3(0, 0, 1)` (`clamp(dot(n, l) + 0.7, 0.7, 1.0)`).
   - **Multi-Pass Bloom (`applyBloom`)**: Soft-knee prefilter (`BLOOM_THRESHOLD = 0.6`, `BLOOM_SOFT_KNEE = 0.7`) -> progressive downsample pyramid -> additive upsample (`gl.ONE, gl.ONE`) -> final intensity + `linearToGamma(bloom)`.
   - **Sunrays (`applySunrays`)**: Extracts high-brightness mask (`sunraysMaskShader`), traces 16 radial taps toward center (`sunraysShader`), followed by separable Gaussian blur (`blurShader`).

---

## React / Vite Integration Rules

When embedding into React applications:

1. **Zero React Re-Renders on Pointer Input**: Store pointer deltas, velocity, and simulation handles in `useRef` — never call `setState` inside `pointermove`, `pointerdown`, or `requestAnimationFrame`.
2. **Non-Blocking Overlay**: Place the `<canvas>` fixed behind content with `pointer-events: none` and `z-index: 0`. Attach passive `pointermove` / `pointerdown` listeners on `window` (excluding fixed navbars) so links, buttons, forms, and touch scrolling never get intercepted.
3. **WebGL Extension & Context Checks**:
   - WebGL2: probe `EXT_color_buffer_float` + `RGBA16F` / `RG16F` / `R16F` `FRAMEBUFFER_COMPLETE`; check `OES_texture_float_linear`.
   - WebGL1: probe `OES_texture_half_float` + `OES_texture_half_float_linear`.
   - Provide a smooth Canvas 2D fallback (`lighter` on dark themes, radial smoke on light themes) when float FBOs fail.
4. **HDR Color Calibration**: Keep base dye splat intensity around `0.15–0.35` on dark `#080B12` surfaces so overlapping additive trails glow through Bloom without clipping to flat white.
5. **Responsive & Eco Guardrails**:
   - Scale `SIM_RESOLUTION` (`64` mobile / `96` tablet / `128` desktop) and `DYE_RESOLUTION` (`256` / `512` / `768`).
   - Pause loop on `document.visibilityState === 'hidden'`.
   - Respect `prefers-reduced-motion: reduce` with a static gradient atmosphere.
   - Dispose all WebGL textures, framebuffers, buffers, programs, timers, and window listeners on unmount.
