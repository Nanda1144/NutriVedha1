import { MULTICOLOR_RAINBOW_PALETTE, hexToNormalizedRgb } from '../../theme/fluidThemes';

function getPerformanceProfile() {
  if (typeof window === 'undefined') {
    return { simResolution: 128, dyeResolution: 512, bloomRes: 256, bloomIterations: 6, dpr: 1, tier: 'desktop' };
  }
  const width = window.innerWidth;
  const cores = navigator.hardwareConcurrency || 4;
  const dpr = Math.min(window.devicePixelRatio || 1, width < 768 ? 1.5 : 2);

  if (width < 768 || cores <= 2) {
    return { simResolution: 64, dyeResolution: 256, bloomRes: 128, bloomIterations: 4, dpr: 1, tier: 'mobile' };
  }
  if (width < 1024 || cores <= 4) {
    return { simResolution: 96, dyeResolution: 384, bloomRes: 192, bloomIterations: 5, dpr: Math.min(dpr, 1.5), tier: 'tablet' };
  }
  return { simResolution: 128, dyeResolution: 640, bloomRes: 256, bloomIterations: 7, dpr, tier: 'desktop' };
}

function lerpColor(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function sampleColor(rgbList, phase) {
  const len = rgbList.length;
  if (!len) return [0.0, 0.9, 1.0];
  const wrapped = ((phase % len) + len) % len;
  const idxA = Math.floor(wrapped);
  const idxB = (idxA + 1) % len;
  return lerpColor(rgbList[idxA], rgbList[idxB], wrapped - idxA);
}

/**
 * High-intensity GPU WebGL Navier-Stokes fluid simulation inspired by
 * PavelDoGreat/WebGL-Fluid-Simulation: Jos Stam Stable Fluids (curl, vorticity,
 * divergence, Jacobi pressure solve, gradient subtraction, advection),
 * surface normal shading, multi-pass Bloom mipmap pyramid, velocity-scaled
 * pointer trails, localized click/touch bursts, and autonomous random currents.
 */
export class FluidSimulation {
  constructor(canvas, initialOptions = {}) {
    this.canvas = canvas;
    this.profile = getPerformanceProfile();
    this.rainbowPalette = MULTICOLOR_RAINBOW_PALETTE.map(hexToNormalizedRgb);

    this.state = {
      destroyed: false,
      paused: false,
      rafId: 0,
      lastTime: performance.now(),
      palettePhase: 0,
      rainbowPhase: 0,
      lastUserMoveAt: -99999,
      lastBurstAt: 0,
      nextBurstDelay: 4.2 + Math.random() * 4.2,
      mode: initialOptions.mode || 'cursor_and_auto',
      cursorRainbow: initialOptions.cursorRainbow === true,
      flowSpeed: initialOptions.flowSpeed ?? 0.36,
      fluidIntensity: initialOptions.fluidIntensity ?? 0.504,
      curlStrength: initialOptions.curlStrength ?? 17.28,
      splashForce: initialOptions.splashForce ?? 0.648,
      dyeDissipation: initialOptions.dyeDissipation ?? 2.6,
      velocityDissipation: initialOptions.velocityDissipation ?? 1.4,
      bloomIntensity: initialOptions.bloomIntensity ?? 0.432,
      bloomThreshold: initialOptions.bloomThreshold ?? 0.55,
      bloomSoftKnee: initialOptions.bloomSoftKnee ?? 0.5,
      useContainerSize: Boolean(initialOptions.useContainerSize),
      targetPalette: (initialOptions.palette || ['#2583FF', '#00E5FF', '#8855FF', '#00E6B8']).map(hexToNormalizedRgb),
      currentPalette: (initialOptions.palette || ['#2583FF', '#00E5FF', '#8855FF', '#00E6B8']).map(hexToNormalizedRgb),
    };

    this.wanderers = [
      this._createWanderer(0),
      this._createWanderer(1.4),
      this._createWanderer(2.6),
      this._createWanderer(3.8),
      this._createWanderer(5.1),
    ];

    this._resizeCanvas();
    this._webgl = initWebGLFluid(this.canvas, this.profile, this.state);
    this.backend = this._webgl ? 'webgl' : 'canvas2d';
    this._fallback = this._webgl ? null : initCanvas2DFallback(this.canvas, this.state);

    this._seedInitialGlow();

    const loop = (now) => {
      if (this.state.destroyed) return;
      this.state.rafId = requestAnimationFrame(loop);
      if (this.state.paused) {
        this.state.lastTime = now;
        return;
      }
      const dt = Math.min((now - this.state.lastTime) / 1000, 0.033);
      this.state.lastTime = now;
      if (dt <= 0) return;

      this._resizeCanvas();
      this._lerpPalette(dt);
      this._stepAutonomous(dt, now);

      if (this._webgl) {
        this._webgl.frame(dt);
      } else if (this._fallback) {
        this._fallback.frame(dt);
      }
    };

    this.state.rafId = requestAnimationFrame(loop);
  }

  _createWanderer(offset) {
    const turnRate = (Math.random() - 0.5) * 0.864;
    const speed = 0.064 + Math.random() * 0.064;
    return {
      x: 0.14 + Math.random() * 0.72,
      y: 0.16 + Math.random() * 0.68,
      angle: Math.random() * Math.PI * 2,
      turnRate,
      targetTurnRate: turnRate,
      speed,
      targetSpeed: speed,
      colorOffset: offset,
      retargetTimer: 1.3 + Math.random() * 2.0,
    };
  }

  _resizeCanvas() {
    const parent = this.canvas.parentElement;
    const w =
      this.state.useContainerSize && parent
        ? parent.clientWidth
        : this.canvas.clientWidth || window.innerWidth;
    const h =
      this.state.useContainerSize && parent
        ? parent.clientHeight
        : this.canvas.clientHeight || window.innerHeight;
    const targetW = Math.max(1, Math.floor(w * this.profile.dpr));
    const targetH = Math.max(1, Math.floor(h * this.profile.dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      return true;
    }
    return false;
  }

  _lerpPalette(dt) {
    const rate = Math.min(1, dt * 1.2);
    for (let i = 0; i < this.state.targetPalette.length; i++) {
      const tgt = this.state.targetPalette[i];
      const cur = this.state.currentPalette[i] || tgt;
      this.state.currentPalette[i] = lerpColor(cur, tgt, rate);
    }
  }

  _pickDynamicColor(mixWithRainbow = true, offset = 0) {
    const pageCol = sampleColor(this.state.currentPalette, this.state.palettePhase + offset);
    if (!mixWithRainbow || !this.state.cursorRainbow) return pageCol;
    const rainbowCol = sampleColor(this.rainbowPalette, this.state.rainbowPhase + offset * 1.3);
    return lerpColor(pageCol, rainbowCol, 0.12);
  }

  _seedInitialGlow() {
    const spots = [
      [0.18, 0.30, 103.68, 51.84, 0],
      [0.82, 0.28, -103.68, 60.48, 1],
      [0.28, 0.76, 77.76, -60.48, 2],
      [0.74, 0.72, -77.76, -51.84, 3],
      [0.52, 0.50, 95.04, -77.76, 1],
      [0.38, 0.18, -103.68, 86.4, 2],
    ];
    for (const [x, y, vx, vy, idx] of spots) {
      const col = this.state.currentPalette[idx % this.state.currentPalette.length];
      this._emitSplat(x, y, vx, vy, col, 1.728, 0.408);
    }
  }

  _emitSplat(normX, normY, vx, vy, color, radiusScale = 1.0, strength = 1.0) {
    if (this._webgl) {
      this._webgl.splat(normX, 1.0 - normY, vx, -vy, color, radiusScale, strength);
    } else if (this._fallback) {
      this._fallback.splat(normX, normY, vx, vy, color, radiusScale, strength);
    }
  }

  _stepAutonomous(dt, now) {
    if (this.state.mode === 'cursor_only') return;

    const spd = Math.max(0.25, Math.min(2.2, this.state.flowSpeed));
    this.state.palettePhase += dt * 0.1728 * spd;
    this.state.rainbowPhase += dt * 0.2304 * spd;

    const msSinceMove = now - this.state.lastUserMoveAt;
    const isUserActive = msSinceMove < 650;
    const activityAttenuation = isUserActive ? 0.12 : 1.0;

    const turnEase = 1 - Math.exp(-dt * 1.1);

    for (const w of this.wanderers) {
      w.retargetTimer -= dt;
      if (w.retargetTimer <= 0) {
        w.retargetTimer = 1.8 + Math.random() * 2.4;
        w.targetTurnRate = (Math.random() - 0.5) * 0.864;
        w.targetSpeed = 0.0512 + Math.random() * 0.064;
      }

      w.turnRate += (w.targetTurnRate - w.turnRate) * turnEase;
      w.speed += (w.targetSpeed - w.speed) * turnEase;
      w.angle += w.turnRate * dt * spd;
      const vxNorm = Math.cos(w.angle) * w.speed * spd;
      const vyNorm = Math.sin(w.angle) * w.speed * spd;
      w.x += vxNorm * dt;
      w.y += vyNorm * dt;

      if (w.x < 0.08 || w.x > 0.92) {
        w.angle = Math.PI - w.angle + (Math.random() - 0.5) * 0.4;
        w.x = Math.min(0.92, Math.max(0.08, w.x));
      }
      if (w.y < 0.08 || w.y > 0.92) {
        w.angle = -w.angle + (Math.random() - 0.5) * 0.4;
        w.y = Math.min(0.92, Math.max(0.08, w.y));
      }

      const col = this._pickDynamicColor(true, w.colorOffset);
      this._emitSplat(
        w.x,
        w.y,
        vxNorm * 547.2 * activityAttenuation,
        vyNorm * 547.2 * activityAttenuation,
        col,
        1.296 * (0.75 + 0.25 * activityAttenuation),
        0.2304 * activityAttenuation
      );
    }

    this.state.lastBurstAt += dt * spd;
    if (!isUserActive && this.state.lastBurstAt >= this.state.nextBurstDelay) {
      this.state.lastBurstAt = 0;
      this.state.nextBurstDelay = 4.2 + Math.random() * 4.2;
      const bx = 0.16 + Math.random() * 0.68;
      const by = 0.18 + Math.random() * 0.64;
      this.splashAt(bx, by, { force: 0.42 * this.state.splashForce, lobes: 4 });
    }
  }

  emitPointerMove(normX, normY, vx, vy, speedFactor = 1.0) {
    if (this.state.mode === 'auto_only') return;
    this.state.lastUserMoveAt = performance.now();
    this.state.palettePhase += 0.03 + speedFactor * 0.02;
    this.state.rainbowPhase += 0.04 + speedFactor * 0.03;

    const col = this._pickDynamicColor(true, Math.random() * 0.4);
    const radiusScale = Math.min(1.0, 0.35 + speedFactor * 0.15);
    const strength = Math.min(0.28, 0.1 + speedFactor * 0.06);
    this._emitSplat(normX, normY, vx, vy, col, radiusScale, strength);
  }

  emitHoverSwirl(normX, normY) {
    if (this.state.mode === 'auto_only') return;
    const ang = performance.now() * 0.0015;
    const col = this._pickDynamicColor(true, 0.8);
    this._emitSplat(
      normX,
      normY,
      Math.cos(ang) * 45,
      Math.sin(ang) * 45,
      col,
      0.6,
      0.06
    );
  }

  splashAt(normX, normY, options = {}) {
    const x = Math.min(0.98, Math.max(0.02, normX));
    const y = Math.min(0.98, Math.max(0.02, normY));
    const force = (options.force ?? this.state.splashForce) * 1.0;
    const lobes = options.lobes ?? 8;
    const customPal =
      Array.isArray(options.palette) && options.palette.length
        ? options.palette.map((c) => (Array.isArray(c) ? c : hexToNormalizedRgb(c)))
        : this.state.currentPalette;

    const baseAngle = Math.random() * Math.PI * 2;
    for (let i = 0; i < lobes; i++) {
      const ang = baseAngle + (i / lobes) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const speed = (110 + Math.random() * 120) * force;
      const ox = Math.cos(ang) * 0.012;
      const oy = Math.sin(ang) * 0.012;
      const col = customPal[(i + Math.floor(this.state.palettePhase)) % customPal.length];
      this._emitSplat(
        x + ox,
        y + oy,
        Math.cos(ang) * speed,
        Math.sin(ang) * speed,
        col,
        0.7 + Math.random() * 0.3,
        0.35
      );
    }
  }

  setOptions(next = {}) {
    if (Array.isArray(next.palette) && next.palette.length > 0) {
      this.state.targetPalette = next.palette.map((c) =>
        Array.isArray(c) ? c : hexToNormalizedRgb(c)
      );
      while (this.state.currentPalette.length < this.state.targetPalette.length) {
        this.state.currentPalette.push([...this.state.targetPalette[this.state.currentPalette.length]]);
      }
    }
    if (typeof next.mode === 'string') this.state.mode = next.mode;
    if (typeof next.cursorRainbow === 'boolean') this.state.cursorRainbow = next.cursorRainbow;
    if (typeof next.flowSpeed === 'number') this.state.flowSpeed = next.flowSpeed;
    if (typeof next.fluidIntensity === 'number') this.state.fluidIntensity = next.fluidIntensity;
    if (typeof next.curlStrength === 'number') this.state.curlStrength = next.curlStrength;
    if (typeof next.splashForce === 'number') this.state.splashForce = next.splashForce;
    if (typeof next.dyeDissipation === 'number') this.state.dyeDissipation = next.dyeDissipation;
    if (typeof next.velocityDissipation === 'number') this.state.velocityDissipation = next.velocityDissipation;
  }

  setPaused(paused) {
    this.state.paused = Boolean(paused);
    if (!this.state.paused) this.state.lastTime = performance.now();
  }

  resize() {
    if (this._resizeCanvas() && this._webgl) {
      this._webgl.onResize();
    }
  }

  destroy() {
    this.state.destroyed = true;
    if (this.state.rafId) cancelAnimationFrame(this.state.rafId);
    if (this._webgl) this._webgl.cleanup();
    if (this._fallback) this._fallback.cleanup();
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// WEBGL NAVIER-STOKES + PAVELDOGREAT MULTI-PASS BLOOM PYRAMID ENGINE
// ═══════════════════════════════════════════════════════════════════════════

function initWebGLFluid(canvas, profile, state) {
  const params = {
    alpha: true,
    depth: false,
    stencil: false,
    antialias: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'default',
  };

  let gl = canvas.getContext('webgl2', params);
  const isWebGL2 = Boolean(gl);
  if (!gl) {
    gl = canvas.getContext('webgl', params) || canvas.getContext('experimental-webgl', params);
  }
  if (!gl) return null;

  let halfFloatTexType;
  let formatRGBA;
  let formatRG;
  let formatR;
  let supportLinearFiltering = false;

  if (isWebGL2) {
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    supportLinearFiltering = true;
    halfFloatTexType = gl.HALF_FLOAT;
    formatRGBA = getSupportedFormat(gl, gl.RGBA16F, gl.RGBA, halfFloatTexType);
    formatRG = getSupportedFormat(gl, gl.RG16F, gl.RG, halfFloatTexType) || formatRGBA;
    formatR = getSupportedFormat(gl, gl.R16F, gl.RED, halfFloatTexType) || formatRGBA;
  } else {
    const halfFloat = gl.getExtension('OES_texture_half_float');
    const halfLinear = gl.getExtension('OES_texture_half_float_linear');
    gl.getExtension('EXT_color_buffer_half_float');
    if (!halfFloat) return null;
    supportLinearFiltering = Boolean(halfLinear);
    halfFloatTexType = halfFloat.HALF_FLOAT_OES;
    formatRGBA = getSupportedFormat(gl, gl.RGBA, gl.RGBA, halfFloatTexType);
    formatRG = formatRGBA;
    formatR = formatRGBA;
  }

  if (!formatRGBA) return null;

  const baseVertexShader = compileShader(
    gl,
    gl.VERTEX_SHADER,
    `
    precision highp float;
    attribute vec2 aPosition;
    varying vec2 vUv;
    varying vec2 vL;
    varying vec2 vR;
    varying vec2 vT;
    varying vec2 vB;
    uniform vec2 texelSize;
    void main () {
      vUv = aPosition * 0.5 + 0.5;
      vL = vUv - vec2(texelSize.x, 0.0);
      vR = vUv + vec2(texelSize.x, 0.0);
      vT = vUv + vec2(0.0, texelSize.y);
      vB = vUv - vec2(0.0, texelSize.y);
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }
  `
  );
  if (!baseVertexShader) return null;

  const clearProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision mediump float;
      varying highp vec2 vUv;
      uniform sampler2D uTexture;
      uniform float value;
      void main () {
        gl_FragColor = value * texture2D(uTexture, vUv);
      }
    `
    )
  );

  const splatProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uTarget;
      uniform float aspectRatio;
      uniform vec3 color;
      uniform vec2 point;
      uniform float radius;
      void main () {
        vec2 p = vUv - point.xy;
        p.x *= aspectRatio;
        vec3 splat = exp(-dot(p, p) / radius) * color;
        vec3 base = texture2D(uTarget, vUv).xyz;
        gl_FragColor = vec4(base + splat, 1.0);
      }
    `
    )
  );

  const advectionProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uVelocity;
      uniform sampler2D uSource;
      uniform vec2 texelSize;
      uniform vec2 dyeTexelSize;
      uniform float dt;
      uniform float dissipation;

      vec4 bilerp (sampler2D sam, vec2 uv, vec2 tsize) {
        vec2 st = uv / tsize - 0.5;
        vec2 iuv = floor(st);
        vec2 fuv = fract(st);
        vec4 a = texture2D(sam, (iuv + vec2(0.5, 0.5)) * tsize);
        vec4 b = texture2D(sam, (iuv + vec2(1.5, 0.5)) * tsize);
        vec4 c = texture2D(sam, (iuv + vec2(0.5, 1.5)) * tsize);
        vec4 d = texture2D(sam, (iuv + vec2(1.5, 1.5)) * tsize);
        return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
      }

      void main () {
        ${
          supportLinearFiltering
            ? `
            vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
            vec4 result = texture2D(uSource, coord);
            `
            : `
            vec2 coord = vUv - dt * bilerp(uVelocity, vUv, texelSize).xy * texelSize;
            vec4 result = bilerp(uSource, coord, dyeTexelSize);
            `
        }
        float decay = 1.0 + dissipation * dt;
        gl_FragColor = result / decay;
      }
    `
    )
  );

  const divergenceProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision mediump float;
      varying highp vec2 vUv;
      varying highp vec2 vL;
      varying highp vec2 vR;
      varying highp vec2 vT;
      varying highp vec2 vB;
      uniform sampler2D uVelocity;
      void main () {
        float L = texture2D(uVelocity, vL).x;
        float R = texture2D(uVelocity, vR).x;
        float T = texture2D(uVelocity, vT).y;
        float B = texture2D(uVelocity, vB).y;
        vec2 C = texture2D(uVelocity, vUv).xy;
        if (vL.x < 0.0) { L = -C.x; }
        if (vR.x > 1.0) { R = -C.x; }
        if (vT.y > 1.0) { T = -C.y; }
        if (vB.y < 0.0) { B = -C.y; }
        float div = 0.5 * (R - L + T - B);
        gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
      }
    `
    )
  );

  const curlProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision mediump float;
      varying highp vec2 vUv;
      varying highp vec2 vL;
      varying highp vec2 vR;
      varying highp vec2 vT;
      varying highp vec2 vB;
      uniform sampler2D uVelocity;
      void main () {
        float L = texture2D(uVelocity, vL).y;
        float R = texture2D(uVelocity, vR).y;
        float T = texture2D(uVelocity, vT).x;
        float B = texture2D(uVelocity, vB).x;
        float vorticity = R - L - T + B;
        gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
      }
    `
    )
  );

  const vorticityProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision highp float;
      varying vec2 vUv;
      varying vec2 vL;
      varying vec2 vR;
      varying vec2 vT;
      varying vec2 vB;
      uniform sampler2D uVelocity;
      uniform sampler2D uCurl;
      uniform float curl;
      uniform float dt;
      void main () {
        float L = texture2D(uCurl, vL).x;
        float R = texture2D(uCurl, vR).x;
        float T = texture2D(uCurl, vT).x;
        float B = texture2D(uCurl, vB).x;
        float C = texture2D(uCurl, vUv).x;
        vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
        force /= length(force) + 0.0001;
        force *= curl * C;
        force.y *= -1.0;
        vec2 velocity = texture2D(uVelocity, vUv).xy;
        velocity += force * dt;
        velocity = min(max(velocity, -1000.0), 1000.0);
        gl_FragColor = vec4(velocity, 0.0, 1.0);
      }
    `
    )
  );

  const pressureProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision mediump float;
      varying highp vec2 vUv;
      varying highp vec2 vL;
      varying highp vec2 vR;
      varying highp vec2 vT;
      varying highp vec2 vB;
      uniform sampler2D uPressure;
      uniform sampler2D uDivergence;
      void main () {
        float L = texture2D(uPressure, vL).x;
        float R = texture2D(uPressure, vR).x;
        float T = texture2D(uPressure, vT).x;
        float B = texture2D(uPressure, vB).x;
        float divergence = texture2D(uDivergence, vUv).x;
        float pressure = (L + R + B + T - divergence) * 0.25;
        gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
      }
    `
    )
  );

  const gradientSubtractProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision mediump float;
      varying highp vec2 vUv;
      varying highp vec2 vL;
      varying highp vec2 vR;
      varying highp vec2 vT;
      varying highp vec2 vB;
      uniform sampler2D uPressure;
      uniform sampler2D uVelocity;
      void main () {
        float L = texture2D(uPressure, vL).x;
        float R = texture2D(uPressure, vR).x;
        float T = texture2D(uPressure, vT).x;
        float B = texture2D(uPressure, vB).x;
        vec2 velocity = texture2D(uVelocity, vUv).xy;
        velocity.xy -= vec2(R - L, T - B);
        gl_FragColor = vec4(velocity, 0.0, 1.0);
      }
    `
    )
  );

  // PavelDoGreat Bloom Pyramid Shaders
  const bloomPrefilterProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision mediump float;
      varying vec2 vUv;
      uniform sampler2D uTexture;
      uniform vec3 curve;
      uniform float threshold;
      void main () {
        vec3 c = texture2D(uTexture, vUv).rgb;
        float br = max(c.r, max(c.g, c.b));
        float rq = clamp(br - curve.x, 0.0, curve.y);
        rq = curve.z * rq * rq;
        c *= max(rq, br - threshold) / max(br, 0.0001);
        gl_FragColor = vec4(c, 0.0);
      }
    `
    )
  );

  const bloomBlurProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision mediump float;
      varying vec2 vL;
      varying vec2 vR;
      varying vec2 vT;
      varying vec2 vB;
      uniform sampler2D uTexture;
      void main () {
        vec4 sum = vec4(0.0);
        sum += texture2D(uTexture, vL);
        sum += texture2D(uTexture, vR);
        sum += texture2D(uTexture, vT);
        sum += texture2D(uTexture, vB);
        gl_FragColor = sum * 0.25;
      }
    `
    )
  );

  const bloomFinalProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision mediump float;
      varying vec2 vL;
      varying vec2 vR;
      varying vec2 vT;
      varying vec2 vB;
      uniform sampler2D uTexture;
      uniform float intensity;
      void main () {
        vec4 sum = vec4(0.0);
        sum += texture2D(uTexture, vL);
        sum += texture2D(uTexture, vR);
        sum += texture2D(uTexture, vT);
        sum += texture2D(uTexture, vB);
        gl_FragColor = sum * 0.25 * intensity;
      }
    `
    )
  );

  // Final Composite Shader with Surface Shading & Gamma Bloom
  const displayProgram = createProgram(
    gl,
    baseVertexShader,
    compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      `
      precision highp float;
      varying vec2 vUv;
      varying vec2 vL;
      varying vec2 vR;
      varying vec2 vT;
      varying vec2 vB;
      uniform sampler2D uTexture;
      uniform sampler2D uBloom;
      uniform vec2 texelSize;
      uniform float uIntensity;

      vec3 linearToGamma (vec3 color) {
        color = max(color, vec3(0.0));
        return max(1.055 * pow(color, vec3(0.416666667)) - 0.055, vec3(0.0));
      }

      void main () {
        vec3 c = texture2D(uTexture, vUv).rgb;
        vec3 lc = texture2D(uTexture, vL).rgb;
        vec3 rc = texture2D(uTexture, vR).rgb;
        vec3 tc = texture2D(uTexture, vT).rgb;
        vec3 bc = texture2D(uTexture, vB).rgb;

        float dx = length(rc) - length(lc);
        float dy = length(tc) - length(bc);
        vec3 n = normalize(vec3(dx, dy, length(texelSize) * 1.4));
        float diffuse = clamp(dot(n, vec3(0.0, 0.0, 1.0)) + 0.72, 0.72, 1.0);
        c *= diffuse;

        vec3 bloom = linearToGamma(texture2D(uBloom, vUv).rgb);
        vec3 combined = (c + bloom) * uIntensity;
        vec3 mapped = combined / (vec3(1.0) + combined * 0.42);
        float alpha = clamp(max(mapped.r, max(mapped.g, mapped.b)), 0.0, 0.96);
        gl_FragColor = vec4(mapped, alpha);
      }
    `
    )
  );

  const programs = [
    clearProgram,
    splatProgram,
    advectionProgram,
    divergenceProgram,
    curlProgram,
    vorticityProgram,
    pressureProgram,
    gradientSubtractProgram,
    bloomPrefilterProgram,
    bloomBlurProgram,
    bloomFinalProgram,
    displayProgram,
  ];
  if (programs.some((p) => !p)) return null;

  const quadBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);

  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);

  function blit(target, clear = false) {
    if (target == null) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } else {
      gl.viewport(0, 0, target.width, target.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    }
    if (clear) {
      gl.clearColor(0.0, 0.0, 0.0, 0.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  }

  let dye, velocity, divergence, curlFbo, pressure, bloom;
  let bloomFramebuffers = [];

  function getResolution(res) {
    let aspectRatio = gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight);
    if (aspectRatio < 1) aspectRatio = 1 / aspectRatio;
    const min = Math.round(res);
    const max = Math.round(res * aspectRatio);
    return gl.drawingBufferWidth > gl.drawingBufferHeight
      ? { width: max, height: min }
      : { width: min, height: max };
  }

  const filtering = supportLinearFiltering ? gl.LINEAR : gl.NEAREST;

  function disposeBloom() {
    if (bloom) {
      gl.deleteFramebuffer(bloom.fbo);
      gl.deleteTexture(bloom.texture);
      bloom = null;
    }
    bloomFramebuffers.forEach((f) => {
      gl.deleteFramebuffer(f.fbo);
      gl.deleteTexture(f.texture);
    });
    bloomFramebuffers = [];
  }

  function initBloomFramebuffers() {
    disposeBloom();
    const res = getResolution(profile.bloomRes);
    bloom = createFBO(gl, res.width, res.height, formatRGBA.internalFormat, formatRGBA.format, halfFloatTexType, filtering);
    for (let i = 0; i < profile.bloomIterations; i++) {
      const width = res.width >> (i + 1);
      const height = res.height >> (i + 1);
      if (width < 2 || height < 2) break;
      bloomFramebuffers.push(
        createFBO(gl, width, height, formatRGBA.internalFormat, formatRGBA.format, halfFloatTexType, filtering)
      );
    }
  }

  function initFramebuffers() {
    const simRes = getResolution(profile.simResolution);
    const dyeRes = getResolution(profile.dyeResolution);
    gl.disable(gl.BLEND);

    dye = createDoubleFBO(gl, dyeRes.width, dyeRes.height, formatRGBA.internalFormat, formatRGBA.format, halfFloatTexType, filtering);
    velocity = createDoubleFBO(gl, simRes.width, simRes.height, formatRG.internalFormat, formatRG.format, halfFloatTexType, filtering);
    divergence = createFBO(gl, simRes.width, simRes.height, formatR.internalFormat, formatR.format, halfFloatTexType, gl.NEAREST);
    curlFbo = createFBO(gl, simRes.width, simRes.height, formatR.internalFormat, formatR.format, halfFloatTexType, gl.NEAREST);
    pressure = createDoubleFBO(gl, simRes.width, simRes.height, formatR.internalFormat, formatR.format, halfFloatTexType, gl.NEAREST);
    initBloomFramebuffers();

    return (
      dye && velocity && divergence && curlFbo && pressure && bloom &&
      dye.read.complete && velocity.read.complete && divergence.complete && curlFbo.complete && pressure.read.complete
    );
  }

  if (!initFramebuffers()) return null;

  function applyBloom(source, destination) {
    if (bloomFramebuffers.length < 2) return;
    let last = destination;

    gl.disable(gl.BLEND);
    gl.useProgram(bloomPrefilterProgram.program);
    const knee = state.bloomThreshold * state.bloomSoftKnee + 0.0001;
    gl.uniform3f(
      bloomPrefilterProgram.uniforms.curve,
      state.bloomThreshold - knee,
      knee * 2,
      0.25 / knee
    );
    gl.uniform1f(bloomPrefilterProgram.uniforms.threshold, state.bloomThreshold);
    gl.uniform1i(bloomPrefilterProgram.uniforms.uTexture, source.attach(0));
    blit(last);

    gl.useProgram(bloomBlurProgram.program);
    for (let i = 0; i < bloomFramebuffers.length; i++) {
      const dest = bloomFramebuffers[i];
      gl.uniform2f(bloomBlurProgram.uniforms.texelSize, last.texelSizeX, last.texelSizeY);
      gl.uniform1i(bloomBlurProgram.uniforms.uTexture, last.attach(0));
      blit(dest);
      last = dest;
    }

    gl.blendFunc(gl.ONE, gl.ONE);
    gl.enable(gl.BLEND);
    for (let i = bloomFramebuffers.length - 2; i >= 0; i--) {
      const baseTex = bloomFramebuffers[i];
      gl.uniform2f(bloomBlurProgram.uniforms.texelSize, last.texelSizeX, last.texelSizeY);
      gl.uniform1i(bloomBlurProgram.uniforms.uTexture, last.attach(0));
      gl.viewport(0, 0, baseTex.width, baseTex.height);
      blit(baseTex);
      last = baseTex;
    }

    gl.disable(gl.BLEND);
    gl.useProgram(bloomFinalProgram.program);
    gl.uniform2f(bloomFinalProgram.uniforms.texelSize, last.texelSizeX, last.texelSizeY);
    gl.uniform1i(bloomFinalProgram.uniforms.uTexture, last.attach(0));
    gl.uniform1f(bloomFinalProgram.uniforms.intensity, state.bloomIntensity);
    blit(destination);
  }

  function stepPhysics(dt) {
    gl.disable(gl.BLEND);

    gl.useProgram(curlProgram.program);
    gl.uniform2f(curlProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(curlProgram.uniforms.uVelocity, velocity.read.attach(0));
    blit(curlFbo);

    gl.useProgram(vorticityProgram.program);
    gl.uniform2f(vorticityProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(vorticityProgram.uniforms.uVelocity, velocity.read.attach(0));
    gl.uniform1i(vorticityProgram.uniforms.uCurl, curlFbo.attach(1));
    gl.uniform1f(vorticityProgram.uniforms.curl, state.curlStrength);
    gl.uniform1f(vorticityProgram.uniforms.dt, dt);
    blit(velocity.write);
    velocity.swap();

    gl.useProgram(divergenceProgram.program);
    gl.uniform2f(divergenceProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(divergenceProgram.uniforms.uVelocity, velocity.read.attach(0));
    blit(divergence);

    gl.useProgram(clearProgram.program);
    gl.uniform1i(clearProgram.uniforms.uTexture, pressure.read.attach(0));
    gl.uniform1f(clearProgram.uniforms.value, 0.8);
    blit(pressure.write);
    pressure.swap();

    gl.useProgram(pressureProgram.program);
    gl.uniform2f(pressureProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(pressureProgram.uniforms.uDivergence, divergence.attach(0));
    for (let i = 0; i < 18; i++) {
      gl.uniform1i(pressureProgram.uniforms.uPressure, pressure.read.attach(1));
      blit(pressure.write);
      pressure.swap();
    }

    gl.useProgram(gradientSubtractProgram.program);
    gl.uniform2f(gradientSubtractProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(gradientSubtractProgram.uniforms.uPressure, pressure.read.attach(0));
    gl.uniform1i(gradientSubtractProgram.uniforms.uVelocity, velocity.read.attach(1));
    blit(velocity.write);
    velocity.swap();

    gl.useProgram(advectionProgram.program);
    gl.uniform2f(advectionProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform2f(advectionProgram.uniforms.dyeTexelSize, velocity.texelSizeX, velocity.texelSizeY);
    const velId = velocity.read.attach(0);
    gl.uniform1i(advectionProgram.uniforms.uVelocity, velId);
    gl.uniform1i(advectionProgram.uniforms.uSource, velId);
    gl.uniform1f(advectionProgram.uniforms.dt, dt);
    gl.uniform1f(advectionProgram.uniforms.dissipation, state.velocityDissipation);
    blit(velocity.write);
    velocity.swap();

    gl.uniform2f(advectionProgram.uniforms.dyeTexelSize, dye.texelSizeX, dye.texelSizeY);
    gl.uniform1i(advectionProgram.uniforms.uVelocity, velocity.read.attach(0));
    gl.uniform1i(advectionProgram.uniforms.uSource, dye.read.attach(1));
    gl.uniform1f(advectionProgram.uniforms.dissipation, state.dyeDissipation);
    blit(dye.write);
    dye.swap();
  }

  function render() {
    applyBloom(dye.read, bloom);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0.0, 0.0, 0.0, 0.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(displayProgram.program);
    gl.uniform2f(
      displayProgram.uniforms.texelSize,
      1.0 / Math.max(1, gl.drawingBufferWidth),
      1.0 / Math.max(1, gl.drawingBufferHeight)
    );
    gl.uniform1i(displayProgram.uniforms.uTexture, dye.read.attach(0));
    gl.uniform1i(displayProgram.uniforms.uBloom, bloom.attach(1));
    gl.uniform1f(displayProgram.uniforms.uIntensity, Math.max(0.25, state.fluidIntensity));
    blit(null, false);
  }

  return {
    splat(x, y, dx, dy, color, radiusScale = 1.0, dyeStrength = 0.72) {
      const aspect = canvas.width / Math.max(1, canvas.height);

      gl.disable(gl.BLEND);
      gl.useProgram(splatProgram.program);
      gl.uniform1i(splatProgram.uniforms.uTarget, velocity.read.attach(0));
      gl.uniform1f(splatProgram.uniforms.aspectRatio, aspect);
      gl.uniform2f(splatProgram.uniforms.point, x, y);
      gl.uniform3f(splatProgram.uniforms.color, dx, dy, 0.0);
      gl.uniform1f(splatProgram.uniforms.radius, correctRadius(0.0024 * radiusScale, aspect));
      blit(velocity.write);
      velocity.swap();

      gl.uniform1i(splatProgram.uniforms.uTarget, dye.read.attach(0));
      gl.uniform3f(
        splatProgram.uniforms.color,
        color[0] * dyeStrength,
        color[1] * dyeStrength,
        color[2] * dyeStrength
      );
      gl.uniform1f(splatProgram.uniforms.radius, correctRadius(0.0032 * radiusScale, aspect));
      blit(dye.write);
      dye.swap();
    },

    frame(dt) {
      stepPhysics(dt);
      render();
    },

    onResize() {
      initFramebuffers();
    },

    cleanup() {
      try {
        gl.deleteBuffer(quadBuffer);
        gl.deleteBuffer(indexBuffer);
        programs.forEach((p) => p && gl.deleteProgram(p.program));
        [dye, velocity, pressure].forEach((pair) => {
          if (!pair) return;
          gl.deleteFramebuffer(pair.read.fbo);
          gl.deleteTexture(pair.read.texture);
          gl.deleteFramebuffer(pair.write.fbo);
          gl.deleteTexture(pair.write.texture);
        });
        [divergence, curlFbo].forEach((single) => {
          if (!single) return;
          gl.deleteFramebuffer(single.fbo);
          gl.deleteTexture(single.texture);
        });
        disposeBloom();
      } catch {
        // Ignore lost-context cleanup errors
      }
    },
  };
}

function getSupportedFormat(gl, internalFormat, format, type) {
  if (!supportRenderTextureFormat(gl, internalFormat, format, type)) {
    if (internalFormat === gl.R16F) return getSupportedFormat(gl, gl.RG16F, gl.RG, type);
    if (internalFormat === gl.RG16F) return getSupportedFormat(gl, gl.RGBA16F, gl.RGBA, type);
    return null;
  }
  return { internalFormat, format };
}

function supportRenderTextureFormat(gl, internalFormat, format, type) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

  gl.deleteFramebuffer(fbo);
  gl.deleteTexture(texture);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return status === gl.FRAMEBUFFER_COMPLETE;
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl, vertexShader, fragmentShader) {
  if (!vertexShader || !fragmentShader) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.bindAttribLocation(program, 0, 'aPosition');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
}

function createFBO(gl, w, h, internalFormat, format, type, param) {
  gl.activeTexture(gl.TEXTURE0);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, param);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, param);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;

  return {
    texture,
    fbo,
    width: w,
    height: h,
    texelSizeX: 1.0 / w,
    texelSizeY: 1.0 / h,
    complete,
    attach(id) {
      gl.activeTexture(gl.TEXTURE0 + id);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      return id;
    },
  };
}

function createDoubleFBO(gl, w, h, internalFormat, format, type, param) {
  let fbo1 = createFBO(gl, w, h, internalFormat, format, type, param);
  let fbo2 = createFBO(gl, w, h, internalFormat, format, type, param);
  return {
    width: w,
    height: h,
    texelSizeX: fbo1.texelSizeX,
    texelSizeY: fbo1.texelSizeY,
    get read() {
      return fbo1;
    },
    set read(value) {
      fbo1 = value;
    },
    get write() {
      return fbo2;
    },
    set write(value) {
      fbo2 = value;
    },
    swap() {
      const temp = fbo1;
      fbo1 = fbo2;
      fbo2 = temp;
    },
  };
}

function correctRadius(radius, aspectRatio) {
  if (aspectRatio > 1) return radius * aspectRatio;
  return radius;
}

function initCanvas2DFallback(canvas, state) {
  const ctx = canvas.getContext('2d');
  const particles = [];

  return {
    splat(normX, normY, vx, vy, color, radiusScale = 1.0, strength = 0.85) {
      if (particles.length > 140) particles.shift();
      particles.push({
        x: normX,
        y: normY,
        vx: vx * 0.00018,
        vy: vy * 0.00018,
        color,
        radius: 0.08 * radiusScale,
        alpha: Math.min(0.9, strength * 0.55),
        age: 0,
        life: 1.4 + Math.random() * 1.1,
      });
    },

    frame(dt) {
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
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

        const progress = p.age / p.life;
        const envelope = Math.sin(progress * Math.PI);
        const alpha = p.alpha * envelope * intensity;
        const px = p.x * w;
        const py = p.y * h;
        const r = p.radius * Math.max(w, h);
        const [cr, cg, cb] = p.color.map((v) => Math.round(v * 255));

        const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
        grad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(${cr}, ${cg}, ${cb}, ${(alpha * 0.42).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    },

    cleanup() {
      particles.length = 0;
    },
  };
}
