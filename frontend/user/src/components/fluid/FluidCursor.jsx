import React, { useEffect, useRef, useState } from 'react';
import { usePageFluidTheme } from './PageFluidTheme';
import { FluidSimulation } from './FluidSimulation';

/**
 * Handles high-intensity pointer movement, velocity-scaled multicolor liquid trails,
 * hover swirling, and click / mobile touch fluid splashes without React re-renders.
 * Works both integrated inside PageFluidTheme (via FluidBackground's shared simulation)
 * OR standalone when rendered outside PageFluidTheme.
 */
export const FluidCursor = ({ standalone = false, palette, rainbow = true }) => {
  const { activeTheme, config, isFluidActive, simulationRef } = usePageFluidTheme();
  const standaloneCanvasRef = useRef(null);
  const standaloneSimRef = useRef(null);

  const pointerRef = useRef({ x: 0, y: 0, initialized: false, hovering: false });
  const lastSplashRef = useRef({ time: 0, x: -1, y: -1 });
  const activeThemeRef = useRef(activeTheme);
  const configRef = useRef(config);

  activeThemeRef.current = activeTheme;
  configRef.current = config;

  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Optional standalone canvas initialization if component is mounted independently
  useEffect(() => {
    if (!standalone || prefersReducedMotion) return;
    const canvas = standaloneCanvasRef.current;
    if (!canvas) return;
    const sim = new FluidSimulation(canvas, {
      mode: 'cursor_only',
      cursorRainbow: rainbow,
      palette: palette || ['#2583FF', '#00E5FF', '#8855FF', '#00E6B8'],
    });
    standaloneSimRef.current = sim;
    const onResize = () => sim.resize();
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      sim.destroy();
      standaloneSimRef.current = null;
    };
  }, [standalone, prefersReducedMotion, palette, rainbow]);

  useEffect(() => {
    const enabled = standalone ? !prefersReducedMotion : isFluidActive && !prefersReducedMotion;
    if (!enabled) return;

    const getSim = () => (standalone ? standaloneSimRef.current : simulationRef.current);

    const isInNavbarZone = (e) => {
      const target = e.target;
      if (target && typeof target.closest === 'function' && target.closest('[data-nv-navbar="true"]')) {
        return true;
      }
      const headerEl = document.querySelector('[data-nv-navbar="true"]');
      if (headerEl && e.clientY <= headerEl.getBoundingClientRect().bottom) {
        return true;
      }
      return false;
    };

    const handlePointerMove = (e) => {
      if (isInNavbarZone(e)) {
        pointerRef.current.initialized = false;
        pointerRef.current.hovering = false;
        return;
      }

      const sim = getSim();
      if (!sim) return;

      const prev = pointerRef.current;
      prev.hovering = true;

      if (!prev.initialized) {
        prev.x = e.clientX;
        prev.y = e.clientY;
        prev.initialized = true;
        return;
      }

      const rawDx = e.clientX - prev.x;
      const rawDy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;

      const dist = Math.hypot(rawDx, rawDy);
      if (dist < 1.5) return;

      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;

      // Velocity factor increases spread, swirl, and glow intensity for fast movements
      const speedFactor = Math.min(1.2, Math.max(0.15, dist / 32));
      const gain = 1.8 + speedFactor * 0.9;

      // Interpolate intermediate sub-steps during very fast mouse swipes so trails stay continuous
      const steps = Math.min(2, Math.max(1, Math.floor(dist / 40)));
      for (let s = 1; s <= steps; s++) {
        const frac = s / steps;
        const ix = prev.x - rawDx * (1 - frac);
        const iy = prev.y - rawDy * (1 - frac);
        sim.emitPointerMove(
          ix / w,
          iy / h,
          (rawDx / steps) * gain,
          (rawDy / steps) * gain,
          speedFactor
        );
      }
    };

    const handlePointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      if (isInNavbarZone(e)) return;

      const now = performance.now();
      const prev = lastSplashRef.current;
      if (now - prev.time < 85 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 8) {
        return;
      }
      lastSplashRef.current = { time: now, x: e.clientX, y: e.clientY };

      const sim = getSim();
      if (!sim) return;

      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      const isInteractive =
        e.target &&
        typeof e.target.closest === 'function' &&
        Boolean(e.target.closest('button, a, [role="button"], .earth-card, input, select, textarea'));

      const splashForce = standalone ? 0.7 : configRef.current.splashForce ?? 0.45;
      sim.splashAt(e.clientX / w, e.clientY / h, {
        force: isInteractive ? splashForce * 0.35 : splashForce,
        lobes: isInteractive ? 4 : 6,
        palette: standalone ? palette : activeThemeRef.current.palette,
      });
    };

    // Subtle localized ambient swirl while hovering gently in place
    const hoverTimer = window.setInterval(() => {
      const prev = pointerRef.current;
      if (!prev.hovering || !prev.initialized) return;
      const sim = getSim();
      if (!sim) return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      sim.emitHoverSwirl(prev.x / w, prev.y / h);
    }, 260);

    const handlePointerLeave = () => {
      pointerRef.current.initialized = false;
      pointerRef.current.hovering = false;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave, { passive: true });

    return () => {
      window.clearInterval(hoverTimer);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, [standalone, palette, isFluidActive, prefersReducedMotion, simulationRef]);

  if (standalone && !prefersReducedMotion) {
    return (
      <canvas
        ref={standaloneCanvasRef}
        aria-hidden="true"
        className="fixed inset-0 w-full h-full pointer-events-none z-0"
      />
    );
  }

  return null;
};

export default FluidCursor;
