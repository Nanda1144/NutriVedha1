# NutriVedha Workspace Instructions & Persistent Memory

## 1. Installed WebGL Fluid Simulation Skill (`PavelDoGreat/WebGL-Fluid-Simulation`)
- Full skill specification & shader reference: `.agents/skills/webgl-fluid-simulation/SKILL.md` (and globally in `~/.gemini/config/skills/webgl-fluid-simulation/SKILL.md`).
- When building or tuning WebGL fluid animations, always implement Jos Stam Stable Fluids (curl, vorticity, divergence, Jacobi pressure solve, gradient subtraction, advection) with surface normal shading, multi-pass Bloom pyramid, zero React re-renders during pointer movement, `pointer-events: none`, tab inactivity pause, `prefers-reduced-motion` static fallback, and full WebGL resource cleanup.

## 2. NutriVedha Public Dark-Theme & Fluid Animation Scope
- Apply the **dark background (`#080B12`, `#0D1220`, `#111827`, `#151B2A`) and WebGL fluid cursor/autonomous background simulation** strictly to these **5 public routes only**:
  - `/` (Home — Electric Wellness: `#2583FF`, `#00E5FF`, `#8855FF`, `#00E6B8`)
  - `/about` (About — Creative Trust: `#9B5CFF`, `#F04CBB`, `#FF76C8`, `#BBA2FF`)
  - `/services` (Services — Healthcare Technology: `#00D69A`, `#00BFA5`, `#00E5D4`, `#B4F000`)
  - `/developers` (Developers — Innovation: `#327BFF`, `#5546FF`, `#9B5CFF`, `#00D9FF`)
  - `/contact` (Contact — Warm Connection: `#FF8A32`, `#FFD43B`, `#FF5D62`, `#FF75A9`)
- **Do NOT** apply dark theme or fluid canvas to `/login`, `/signup`, User Dashboard, Admin Dashboard, Doctor, Nutritionist, Farmer, Trainer, or Delivery modules.
- Public navigation bar (`PublicNavbar`) stays fixed at the top with a solid dark background on those 5 routes (no fluid or animated gradient inside the navbar).

## 3. Shared Admin Color System Across All Portals
- All light-mode modules (`frontend/user` dashboards & auth, `frontend/doctor`, `frontend/nutritionist`, `frontend/farmer`, `frontend/trainer`, `frontend/delivery`, `frontend/shared`) **must follow the Admin Console color combination**:
  - Primary Forest: `#174D3A` (`hover: #123F2F`, `dark: #0F3527`)
  - Secondary Teal: `#286B50` (`soft: #E7EFE8`)
  - Accent Mint/Sage: `#75A987`
  - Surface Base: `#F0F3EC`, Card: `#FFFFFF`, Highlight: `#E7EFE8`, Border: `#E4E8DF`
  - Ink Primary: `#202820`, Muted: `#566157`
  - States: Success `#2E7D5B`, Warning `#C98A2E`, Error `#C0554F`
