import React, { useEffect, useRef } from 'react';
import { MousePointerClick } from 'lucide-react';
import { BrandLogo } from '@shared';
import { FluidPageTheme, FluidThemeSystemConfig } from '../../theme/fluidThemes';
import { createContainerFluidPreview, FluidSimulationHandle } from './fluidPreviewEngine';

interface PublicThemeMiniPreviewProps {
  config: FluidThemeSystemConfig;
  pageTheme: FluidPageTheme;
}

export const PublicThemeMiniPreview: React.FC<PublicThemeMiniPreviewProps> = ({
  config,
  pageTheme,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<FluidSimulationHandle | null>(null);
  const prevMoveRef = useRef({ x: 0, y: 0, active: false });
  const isFlowActive = config.enabled && pageTheme.enabled;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isFlowActive) {
      simRef.current?.destroy();
      simRef.current = null;
      return;
    }

    const sim = createContainerFluidPreview(canvas, {
      palette: pageTheme.palette,
      mode: config.mode,
      flowSpeed: config.flowSpeed,
      fluidIntensity: config.fluidIntensity,
      curlStrength: config.curlStrength,
      splashForce: config.splashForce,
      cursorRainbow: config.cursorRainbow,
    });
    simRef.current = sim;

    return () => {
      sim.destroy();
      simRef.current = null;
    };
  }, [isFlowActive]);

  useEffect(() => {
    simRef.current?.setOptions({
      palette: pageTheme.palette,
      mode: config.mode,
      flowSpeed: config.flowSpeed,
      fluidIntensity: config.fluidIntensity,
      curlStrength: config.curlStrength,
      splashForce: config.splashForce,
      cursorRainbow: config.cursorRainbow,
    });
  }, [config, pageTheme]);

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!simRef.current || !isFlowActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    simRef.current.splashAt(nx, ny, {
      force: config.splashForce,
      palette: pageTheme.palette,
    });
  };

  const handleStageMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!simRef.current || !isFlowActive || config.mode === 'auto_only') return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const prev = prevMoveRef.current;
    if (!prev.active) {
      prev.x = x;
      prev.y = y;
      prev.active = true;
      return;
    }
    const dx = x - prev.x;
    const dy = y - prev.y;
    prev.x = x;
    prev.y = y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1.2) return;

    simRef.current.movePointer(
      x / Math.max(1, rect.width),
      y / Math.max(1, rect.height),
      dx * 8.5,
      dy * 8.5,
      Math.min(2.5, Math.max(0.5, dist / 16))
    );
  };

  return (
    <div className="rounded-lg border border-surface-border overflow-hidden shadow-earth-md bg-[#080B12] select-none">
      {/* Solid Fixed Dark Navbar Preview (No fluid inside navbar) */}
      <div
        className="h-12 px-4 flex items-center justify-between border-b transition-colors duration-300"
        style={{
          backgroundColor: pageTheme.navbarBg,
          borderColor: pageTheme.navbarBorder,
          color: pageTheme.navbarText,
        }}
      >
        <div className="flex items-center gap-2">
          <BrandLogo className="h-6 w-6" />
          <span className="text-xs font-display font-semibold tracking-tight text-white">
            NutriVedha
          </span>
        </div>

        <div className="hidden sm:flex items-center gap-4 text-[10px] font-medium uppercase tracking-wider text-white/75">
          {['Home', 'About', 'Services', 'Developers', 'Contact'].map((item) => {
            const matches = pageTheme.label.toLowerCase() === item.toLowerCase();
            return (
              <span
                key={item}
                className="relative py-0.5"
                style={matches ? { color: '#FFFFFF', fontWeight: 700 } : undefined}
              >
                {item}
                {matches && (
                  <span
                    className="absolute bottom-0 left-0 right-0 h-0.5"
                    style={{ backgroundColor: pageTheme.navbarAccent }}
                  />
                )}
              </span>
            );
          })}
        </div>

        <span
          className="px-2.5 py-1 rounded-sm text-[10px] font-bold"
          style={{
            backgroundColor: pageTheme.navbarCtaBg,
            color: pageTheme.navbarCtaText,
          }}
        >
          Get Started
        </span>
      </div>

      {/* Dark Stage Canvas with Interactive Luminous Fluid */}
      <div
        onClick={handleStageClick}
        onMouseMove={handleStageMove}
        onMouseLeave={() => {
          prevMoveRef.current.active = false;
        }}
        className="relative h-72 overflow-hidden cursor-crosshair transition-colors duration-500"
        style={{
          backgroundColor: pageTheme.bgPrimary || '#080B12',
          backgroundImage: `radial-gradient(circle at 50% 0%, ${pageTheme.bgSecondary || '#0D1220'} 0%, ${pageTheme.bgPrimary || '#080B12'} 75%)`,
        }}
      >
        {isFlowActive && (
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />
        )}

        {/* Simulated Dark Content Surface Cards */}
        <div className="relative z-10 h-full p-5 flex flex-col justify-between pointer-events-none">
          <div className="max-w-md space-y-2">
            <span
              className="inline-block px-2 py-0.5 rounded-sm text-[10px] font-semibold border bg-[#111827]/90"
              style={{ color: pageTheme.navbarAccent, borderColor: `${pageTheme.navbarAccent}55` }}
            >
              {pageTheme.label} — {pageTheme.tagline}
            </span>
            <h4 className="text-lg font-display font-semibold text-white leading-snug">
              Precision Healthcare Rooted in Ayurvedic Wisdom
            </h4>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Move pointer or click inside this obsidian stage to test high-intensity liquid trails and splashes.
            </p>
          </div>

          <div className="grid grid-cols-4 gap-2.5">
            {pageTheme.palette.map((hex, i) => (
              <div
                key={i}
                className="bg-[#111827]/85 border border-white/10 rounded-md p-2 flex items-center gap-2 backdrop-blur-sm"
              >
                <span
                  className="w-3.5 h-3.5 rounded-sm shrink-0 border border-white/20"
                  style={{ backgroundColor: hex }}
                />
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold text-white truncate">
                    {pageTheme.paletteNames?.[i] || `Color ${i + 1}`}
                  </p>
                  <p className="text-[9px] font-mono text-slate-400 uppercase">{hex}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Interactive hint pill */}
        <div className="absolute bottom-2.5 right-3 z-20 pointer-events-none flex items-center gap-1 px-2 py-0.5 rounded-sm bg-[#111827]/90 border border-white/15 text-[10px] text-slate-200">
          <MousePointerClick className="w-3 h-3" style={{ color: pageTheme.navbarAccent }} />
          <span>{isFlowActive ? 'Move mouse or click to test fluid trail & burst' : 'Fluid paused on this route'}</span>
        </div>
      </div>
    </div>
  );
};
