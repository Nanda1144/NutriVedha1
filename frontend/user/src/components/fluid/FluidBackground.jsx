import React, { useEffect, useRef, useState } from 'react';
import { usePageFluidTheme } from './PageFluidTheme';
import { FluidSimulation } from './FluidSimulation';

/**
 * Full-viewport background canvas hosting the GPU Navier-Stokes fluid simulation
 * on the public routes (dark pages plus the warm Login/Signup pages).
 * Continuously drives autonomous non-repetitive random impulses & updates palettes
 * smoothly on navigation without reloading WebGL shaders or framebuffers.
 */
export const FluidBackground = () => {
  const canvasRef = useRef(null);
  const simInstanceRef = useRef(null);
  const { activeTheme, config, isFluidRoute, isWarmFluidRoute, isFluidActive, registerSimulation } = usePageFluidTheme();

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

  // Initialize GPU simulation once when entering a fluid-enabled public page
  useEffect(() => {
    if (!isFluidActive || prefersReducedMotion) {
      if (simInstanceRef.current) {
        simInstanceRef.current.destroy();
        simInstanceRef.current = null;
        registerSimulation(null);
      }
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!simInstanceRef.current) {
      try {
        const sim = new FluidSimulation(canvas, {
          palette: activeTheme.palette,
          mode: config.mode,
          cursorRainbow: config.cursorRainbow,
          flowSpeed: config.flowSpeed,
          fluidIntensity: config.fluidIntensity,
          curlStrength: config.curlStrength,
          splashForce: config.splashForce,
          dyeDissipation: config.dyeDissipation,
          velocityDissipation: config.velocityDissipation,
        });
        simInstanceRef.current = sim;
        registerSimulation(sim);
      } catch (error) {
        console.warn('[FluidBackground] WebGL fluid disabled, using static background.', error);
      }
    }

    const onResize = () => simInstanceRef.current?.resize();
    const onVisibility = () => {
      simInstanceRef.current?.setPaused(document.visibilityState === 'hidden');
    };

    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      if (simInstanceRef.current) {
        simInstanceRef.current.destroy();
        simInstanceRef.current = null;
        registerSimulation(null);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFluidActive, prefersReducedMotion, registerSimulation]);

  // Smoothly interpolate color palette & physics when navigating between fluid pages
  useEffect(() => {
    if (!simInstanceRef.current) return;
    simInstanceRef.current.setOptions({
      palette: activeTheme.palette,
      mode: config.mode,
      cursorRainbow: config.cursorRainbow,
      flowSpeed: config.flowSpeed,
      fluidIntensity: config.fluidIntensity,
      curlStrength: config.curlStrength,
      splashForce: config.splashForce,
      dyeDissipation: config.dyeDissipation,
      velocityDissipation: config.velocityDissipation,
    });
  }, [
    activeTheme.palette,
    config.mode,
    config.cursorRainbow,
    config.flowSpeed,
    config.fluidIntensity,
    config.curlStrength,
    config.splashForce,
    config.dyeDissipation,
    config.velocityDissipation,
  ]);

  if (!isFluidRoute) {
    return null;
  }

  const [c0, c1, c2] = activeTheme.palette;

  // Static reduced-motion dark radial atmosphere fallback
  if (!isFluidActive || prefersReducedMotion) {
    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-0 transition-colors duration-700"
        style={{
          backgroundColor: activeTheme.bgPrimary || '#080B12',
          backgroundImage: `
            radial-gradient(circle at 18% 22%, ${c0}24 0%, transparent 45%),
            radial-gradient(circle at 82% 28%, ${c1}1F 0%, transparent 48%),
            radial-gradient(circle at 50% 80%, ${c2}1C 0%, transparent 52%)
          `,
        }}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden transition-colors duration-700"
      style={{
        backgroundColor: activeTheme.bgPrimary || '#080B12',
        backgroundImage: `radial-gradient(circle at 50% 0%, ${activeTheme.bgSecondary || '#0D1220'} 0%, ${activeTheme.bgPrimary || '#080B12'} 75%)`,
      }}
    >
      <canvas
        ref={canvasRef}
        className="w-full h-full block pointer-events-none"
        style={{ width: '100%', height: '100%', opacity: isWarmFluidRoute ? 0.5 : 0.72 }}
      />
    </div>
  );
};
