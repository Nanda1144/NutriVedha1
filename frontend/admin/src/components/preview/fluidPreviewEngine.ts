import { MULTICOLOR_RAINBOW_PALETTE, hexToNormalizedRgb } from '../../theme/fluidThemes';

export interface FluidSimulationOptions {
  mode?: string;
  flowSpeed?: number;
  fluidIntensity?: number;
  curlStrength?: number;
  splashForce?: number;
  cursorRainbow?: boolean;
  palette?: string[];
}

export interface FluidSimulationHandle {
  setOptions(next: Partial<FluidSimulationOptions>): void;
  setPaused(paused: boolean): void;
  splashAt(normX: number, normY: number, options?: { force?: number; palette?: string[] }): void;
  movePointer(normX: number, normY: number, vx: number, vy: number, speedFactor?: number): void;
  resize(): void;
  destroy(): void;
}

function lerpColor(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function sampleColor(rgbList: [number, number, number][], phase: number): [number, number, number] {
  const len = rgbList.length;
  if (!len) return [0.0, 0.9, 1.0];
  const wrapped = ((phase % len) + len) % len;
  const idxA = Math.floor(wrapped);
  const idxB = (idxA + 1) % len;
  return lerpColor(rgbList[idxA], rgbList[idxB], wrapped - idxA);
}

/**
 * Bounded dark-theme luminous fluid preview engine for Admin Color Studio.
 */
export function createContainerFluidPreview(
  canvas: HTMLCanvasElement,
  initialOptions: FluidSimulationOptions = {}
): FluidSimulationHandle {
  const rainbowRgb = MULTICOLOR_RAINBOW_PALETTE.map(hexToNormalizedRgb);
  const state = {
    destroyed: false,
    paused: false,
    rafId: 0,
    lastTime: performance.now(),
    palettePhase: 0,
    rainbowPhase: 0,
    lastUserMoveAt: -99999,
    mode: initialOptions.mode || 'cursor_and_auto',
    flowSpeed: initialOptions.flowSpeed ?? 0.4,
    fluidIntensity: initialOptions.fluidIntensity ?? 0.35,
    curlStrength: initialOptions.curlStrength ?? 12,
    splashForce: initialOptions.splashForce ?? 0.45,
    cursorRainbow: initialOptions.cursorRainbow === true,
    targetPalette: (initialOptions.palette || ['#2583FF', '#00E5FF', '#8855FF', '#00E6B8']).map(hexToNormalizedRgb),
    currentPalette: (initialOptions.palette || ['#2583FF', '#00E5FF', '#8855FF', '#00E6B8']).map(hexToNormalizedRgb),
  };

  function resizeCanvas() {
    const parent = canvas.parentElement;
    const w = parent ? parent.clientWidth : canvas.clientWidth || 600;
    const h = parent ? parent.clientHeight : canvas.clientHeight || 300;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const tw = Math.max(1, Math.floor(w * dpr));
    const th = Math.max(1, Math.floor(h * dpr));
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
  }

  resizeCanvas();

  const ctx = canvas.getContext('2d');
  const particles: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    color: [number, number, number];
    radius: number;
    alpha: number;
    age: number;
    life: number;
  }> = [];

  const wanderers = [
    { x: 0.25, y: 0.35, angle: 0.4, turn: 0.4, speed: 0.06, offset: 0 },
    { x: 0.75, y: 0.68, angle: 3.6, turn: -0.5, speed: 0.05, offset: 1.5 },
  ];

  function spawnSmoke(
    x: number,
    y: number,
    vx: number,
    vy: number,
    color: [number, number, number],
    radius: number,
    alpha: number,
    life = 1.6
  ) {
    if (particles.length > 60) particles.shift();
    particles.push({ x, y, vx, vy, color, radius, alpha, age: 0, life });
  }

  const pickColor = (offset = 0) => {
    const pCol = sampleColor(state.currentPalette, state.palettePhase + offset);
    if (!state.cursorRainbow) return pCol;
    const rCol = sampleColor(rainbowRgb, state.rainbowPhase + offset * 1.2);
    return lerpColor(pCol, rCol, 0.12);
  };

  const tick = (now: number) => {
    if (state.destroyed) return;
    state.rafId = requestAnimationFrame(tick);
    if (state.paused || !ctx) {
      state.lastTime = now;
      return;
    }

    const dt = Math.min((now - state.lastTime) / 1000, 0.04);
    state.lastTime = now;
    if (dt <= 0) return;

    resizeCanvas();

    const rate = Math.min(1, dt * 3.0);
    for (let i = 0; i < state.targetPalette.length; i++) {
      state.currentPalette[i] = lerpColor(state.currentPalette[i] || state.targetPalette[i], state.targetPalette[i], rate);
    }

    const spd = Math.max(0.25, Math.min(2.2, state.flowSpeed));
    state.palettePhase += dt * 0.12 * spd;
    state.rainbowPhase += dt * 0.16 * spd;

    if (state.mode !== 'cursor_only' && Math.random() < 0.25) {
      const att = now - state.lastUserMoveAt < 650 ? 0.35 : 1.0;
      for (const w of wanderers) {
        w.angle += w.turn * dt * spd;
        if (Math.random() < 0.04) w.turn = (Math.random() - 0.5) * 2.2;
        w.x += Math.cos(w.angle) * w.speed * spd * dt;
        w.y += Math.sin(w.angle) * w.speed * spd * dt;
        if (w.x < 0.1 || w.x > 0.9) w.angle = Math.PI - w.angle;
        if (w.y < 0.15 || w.y > 0.85) w.angle = -w.angle;
        spawnSmoke(
          w.x,
          w.y,
          Math.cos(w.angle) * 0.08 * att,
          Math.sin(w.angle) * 0.08 * att,
          pickColor(w.offset),
          0.18,
          0.16 * att,
          2.0
        );
      }
    }

    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.globalCompositeOperation = 'lighter';

    const intensity = Math.min(1.2, Math.max(0.2, state.fluidIntensity));
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.97;
      p.vy *= 0.97;
      p.radius += dt * 0.045;

      const env = Math.sin((p.age / p.life) * Math.PI);
      const a = Math.min(0.88, p.alpha * env * intensity);
      const px = p.x * cw;
      const py = p.y * ch;
      const r = p.radius * Math.max(cw, ch);
      const [cr, cg, cb] = p.color.map((v) => Math.round(v * 255));

      const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${a.toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(${cr}, ${cg}, ${cb}, ${(a * 0.45).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  state.rafId = requestAnimationFrame(tick);

  return {
    setOptions(next) {
      if (Array.isArray(next.palette) && next.palette.length) {
        state.targetPalette = next.palette.map(hexToNormalizedRgb);
      }
      if (typeof next.mode === 'string') state.mode = next.mode;
      if (typeof next.flowSpeed === 'number') state.flowSpeed = next.flowSpeed;
      if (typeof next.fluidIntensity === 'number') state.fluidIntensity = next.fluidIntensity;
      if (typeof next.curlStrength === 'number') state.curlStrength = next.curlStrength;
      if (typeof next.splashForce === 'number') state.splashForce = next.splashForce;
      if (typeof next.cursorRainbow === 'boolean') state.cursorRainbow = next.cursorRainbow;
    },
    setPaused(paused) {
      state.paused = Boolean(paused);
    },
    splashAt(normX, normY, opts = {}) {
      const pal = opts.palette?.length ? opts.palette.map(hexToNormalizedRgb) : state.currentPalette;
      const force = opts.force ?? state.splashForce;
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
        spawnSmoke(
          normX,
          normY,
          Math.cos(ang) * 0.1 * force,
          Math.sin(ang) * 0.1 * force,
          pal[i % pal.length],
          0.14 + Math.random() * 0.06,
          0.28,
          1.4
        );
      }
    },
    movePointer(normX, normY, vx, vy, speedFactor = 1.0) {
      if (state.mode === 'auto_only') return;
      state.lastUserMoveAt = performance.now();
      state.palettePhase += 0.04;
      state.rainbowPhase += 0.06;
      spawnSmoke(
        normX,
        normY,
        vx * 0.00025,
        vy * 0.00025,
        pickColor(0.2),
        0.10 + speedFactor * 0.03,
        0.24,
        1.2
      );
    },
    resize() {
      resizeCanvas();
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      particles.length = 0;
    },
  };
}
