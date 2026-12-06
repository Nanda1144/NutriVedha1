import React, { useEffect, useState } from 'react';
import {
  Palette,
  Save,
  RotateCcw,
  ExternalLink,
  Sparkles,
  Check,
  Sliders,
  Eye,
  Copy,
  Download,
} from 'lucide-react';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { Input } from '../components/common/Input';
import { PublicThemeMiniPreview } from '../components/preview/PublicThemeMiniPreview';
import {
  DEFAULT_FLUID_CONFIG,
  DEFAULT_PAGE_THEMES,
  FLUID_THEME_PRESETS,
  FluidAnimationMode,
  FluidThemeSystemConfig,
  PUBLIC_FLUID_ROUTES,
  PublicFluidPageKey,
  buildSyncedUserPortalUrl,
  mergeFluidConfig,
} from '../theme/fluidThemes';
import { adminSettingsService } from '../services/adminSettingsService';
import { useAdminNotificationStore } from '../store/useAdminNotificationStore';

export const AppearanceSettings: React.FC = () => {
  const [config, setConfig] = useState<FluidThemeSystemConfig>(DEFAULT_FLUID_CONFIG);
  const [selectedPage, setSelectedPage] = useState<PublicFluidPageKey>('home');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const { addToast } = useAdminNotificationStore();

  useEffect(() => {
    let active = true;
    adminSettingsService
      .getFluidThemeConfig()
      .then((data) => {
        if (active) setConfig(data);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentPageTheme = config.pages[selectedPage];
  const currentRouteMeta =
    PUBLIC_FLUID_ROUTES.find((r) => r.key === selectedPage) || PUBLIC_FLUID_ROUTES[0];

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const saved = await adminSettingsService.saveFluidThemeConfig(config);
      setConfig(saved);
      addToast(
        'SUCCESS',
        'Dark fluid color themes saved. Click "Open Live Portal" to sync across local dev ports (:5174 → :5173).'
      );
    } catch {
      addToast('ERROR', 'Failed to persist fluid animation configuration.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetAll = async () => {
    setIsSaving(true);
    try {
      const reset = await adminSettingsService.resetFluidThemeConfig();
      setConfig(reset);
      addToast('INFO', 'Restored all 5 public dark routes & WebGL settings to defaults.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetCurrentPage = () => {
    setConfig((prev) => ({
      ...prev,
      pages: {
        ...prev.pages,
        [selectedPage]: { ...DEFAULT_PAGE_THEMES[selectedPage] },
      },
    }));
    addToast('INFO', `Reset ${currentPageTheme.label} (${currentPageTheme.tagline}) palette to default.`);
  };

  const handleApplyPreset = (presetPatch: Partial<FluidThemeSystemConfig>, label: string) => {
    setConfig((prev) =>
      mergeFluidConfig({ ...prev, ...presetPatch, pages: presetPatch.pages || prev.pages })
    );
    addToast('INFO', `Applied preset "${label}" — click Save Configuration to publish.`);
  };

  const updatePageField = <K extends keyof typeof currentPageTheme>(
    field: K,
    value: (typeof currentPageTheme)[K]
  ) => {
    setConfig((prev) => ({
      ...prev,
      pages: {
        ...prev.pages,
        [selectedPage]: {
          ...prev.pages[selectedPage],
          [field]: value,
        },
      },
    }));
  };

  const updatePaletteColor = (index: number, hex: string) => {
    const nextPalette = [...currentPageTheme.palette] as [string, string, string, string];
    nextPalette[index] = hex;
    updatePageField('palette', nextPalette);
  };

  const handleOpenLivePortal = async () => {
    const saved = await adminSettingsService.saveFluidThemeConfig(config);
    setConfig(saved);
    const syncedUrl = buildSyncedUserPortalUrl(saved, currentRouteMeta.path);
    window.open(syncedUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopySyncUrl = async () => {
    const syncedUrl = buildSyncedUserPortalUrl(config, currentRouteMeta.path);
    try {
      await navigator.clipboard.writeText(syncedUrl);
      addToast('SUCCESS', 'Live synced User Portal URL copied to clipboard.');
    } catch {
      addToast('WARNING', 'Clipboard unavailable; use Open Live Portal directly.');
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nutrivedha-dark-fluid-themes-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="py-20 text-center text-xs text-ink-muted">
        Loading Public Fluid Color Animation Studio...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-3 border-b border-surface-border">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-bold text-forest">
              Public Fluid Cursor &amp; Color Studio
            </h1>
            <Badge variant={config.enabled ? 'success' : 'warning'}>
              {config.enabled ? '5 Public Routes Active' : 'Fluid Disabled'}
            </Badge>
          </div>
          <p className="text-xs text-ink-muted mt-1">
            Configure the high-intensity dark WebGL fluid cursor trails, autonomous background impulses, and page themes strictly for Home, About, Services, Developers, and Contact. Login, Signup, User Dashboard, and all Admin/Provider modules stay light &amp; untouched.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={handleResetAll}>
            Reset All
          </Button>
          <Button variant="outline" size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={handleExportJson}>
            Export JSON
          </Button>
          <Button variant="secondary" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />} onClick={handleOpenLivePortal}>
            Open Live Portal ({currentPageTheme.label})
          </Button>
          <Button variant="primary" size="sm" icon={<Save className="w-3.5 h-3.5" />} onClick={handleSave} isLoading={isSaving}>
            Save Configuration
          </Button>
        </div>
      </div>

      {/* Live Preview + Global Motion Physics */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 space-y-3">
          <Card className="p-4 space-y-3 bg-white">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-forest" />
                <h2 className="text-sm font-semibold text-ink">
                  Interactive Dark Stage Preview — {currentPageTheme.label} ({currentRouteMeta.path})
                </h2>
              </div>
              <button
                type="button"
                onClick={handleCopySyncUrl}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal hover:underline cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                Copy Sync URL
              </button>
            </div>

            <PublicThemeMiniPreview config={config} pageTheme={currentPageTheme} />

            <p className="text-[11px] text-ink-muted">
              Admin Console stays strictly light Forest Green. Only the 5 designated public pages render the obsidian `#080B12` WebGL fluid simulation.
            </p>
          </Card>

          <Card className="p-4 space-y-3 bg-white">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal" />
              <h3 className="text-sm font-semibold text-ink">Fluid Physics Presets</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {FLUID_THEME_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyPreset(preset.patch, preset.name)}
                  className="text-left p-3 rounded-md border border-surface-border hover:border-forest/50 hover:bg-surface-highlight/50 transition-colors cursor-pointer space-y-1"
                >
                  <p className="text-xs font-semibold text-ink">{preset.name}</p>
                  <p className="text-[11px] text-ink-muted leading-snug">{preset.description}</p>
                </button>
              ))}
            </div>
          </Card>
        </div>

        <div className="xl:col-span-5 space-y-4">
          <Card className="p-5 space-y-4 bg-white">
            <div className="flex items-center justify-between border-b border-surface-border pb-3">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-forest" />
                <h2 className="text-sm font-semibold text-ink">WebGL Simulation Parameters</h2>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={config.enabled}
                  onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                  className="rounded border-surface-border text-forest focus:ring-forest"
                />
                <span>Master Enable</span>
              </label>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider">
                Pointer &amp; Autonomous Fluid Mode
              </label>
              <div className="space-y-2">
                {[
                  {
                    id: 'cursor_and_auto' as FluidAnimationMode,
                    title: 'Interactive Fluid Cursor + Autonomous Idle Waves',
                    desc: 'Recommended: Follows pointer velocity + continues autonomous glow when idle.',
                  },
                  {
                    id: 'cursor_only' as FluidAnimationMode,
                    title: 'Interactive Fluid Cursor Only',
                    desc: 'Fluid emits strictly on pointer trails, hovers, and click/touch splashes.',
                  },
                  {
                    id: 'auto_only' as FluidAnimationMode,
                    title: 'Autonomous Fluid + Click Splash Only',
                    desc: 'Continuous ambient streams with click bursts and no hover trail.',
                  },
                ].map((opt) => {
                  const selected = config.mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setConfig({ ...config, mode: opt.id })}
                      className={`w-full text-left p-2.5 rounded-md border text-xs transition-colors cursor-pointer flex items-start gap-2.5 ${
                        selected
                          ? 'bg-surface-highlight border-forest text-ink'
                          : 'bg-white border-surface-border hover:bg-surface-base text-ink-muted'
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-sm flex items-center justify-center shrink-0 border ${
                          selected ? 'bg-forest border-forest text-white' : 'border-surface-border bg-white'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" />}
                      </span>
                      <div>
                        <p className="font-semibold text-ink">{opt.title}</p>
                        <p className="text-[11px] text-ink-muted">{opt.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-3 rounded-md bg-surface-base border border-surface-border flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-ink">Multicolor Rainbow Cycling</p>
                <p className="text-[11px] text-ink-muted">
                  Blends Electric Blue, Cyan, Violet, Magenta, Pink, Orange, Yellow, Emerald &amp; Teal dynamically.
                </p>
              </div>
              <input
                type="checkbox"
                checked={config.cursorRainbow}
                onChange={(e) => setConfig({ ...config, cursorRainbow: e.target.checked })}
                className="w-4 h-4 rounded text-forest focus:ring-forest cursor-pointer"
              />
            </div>

            <div className="space-y-3 pt-1">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-ink">Autonomous Flow Speed</span>
                  <span className="font-mono text-forest font-semibold">{config.flowSpeed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.0}
                  step={0.05}
                  value={config.flowSpeed}
                  onChange={(e) => setConfig({ ...config, flowSpeed: Number(e.target.value) })}
                  className="w-full accent-forest cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-ink">Luminance &amp; Bloom Intensity</span>
                  <span className="font-mono text-forest font-semibold">{Math.round(config.fluidIntensity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={1.3}
                  step={0.05}
                  value={config.fluidIntensity}
                  onChange={(e) => setConfig({ ...config, fluidIntensity: Number(e.target.value) })}
                  className="w-full accent-forest cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-ink">Swirl / Curl Vorticity</span>
                  <span className="font-mono text-forest font-semibold">{config.curlStrength}</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={50}
                  step={1}
                  value={config.curlStrength}
                  onChange={(e) => setConfig({ ...config, curlStrength: Number(e.target.value) })}
                  className="w-full accent-forest cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-ink">Click &amp; Touch Splash Power</span>
                  <span className="font-mono text-forest font-semibold">{config.splashForce.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.0}
                  step={0.05}
                  value={config.splashForce}
                  onChange={(e) => setConfig({ ...config, splashForce: Number(e.target.value) })}
                  className="w-full accent-forest cursor-pointer"
                />
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Per-Page Color Theme Customizer (5 Dark Public Pages) */}
      <Card className="p-5 space-y-5 bg-white">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-surface-border pb-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-forest" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Page-Specific Neon Palettes &amp; Dark Surface Themes (5 Public Pages)
              </h2>
              <p className="text-[11px] text-ink-muted">
                Tune fluid colors, solid dark navbar accent, and obsidian canvas depth per route.
              </p>
            </div>
          </div>

          <Button variant="outline" size="sm" onClick={handleResetCurrentPage}>
            Reset {currentPageTheme.label} Only
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          {PUBLIC_FLUID_ROUTES.map((route) => {
            const pTheme = config.pages[route.key];
            const active = selectedPage === route.key;
            return (
              <button
                key={route.key}
                type="button"
                onClick={() => setSelectedPage(route.key)}
                className={`px-3.5 py-2 rounded-md border text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-forest bg-surface-highlight text-forest shadow-earth-sm'
                    : 'border-surface-border bg-white text-ink hover:bg-surface-base'
                }`}
              >
                <span
                  className="w-3 h-3 rounded-sm border border-black/15"
                  style={{ backgroundColor: pTheme.palette[0] }}
                />
                <span>{route.label}</span>
                <span className="text-[10px] font-mono text-ink-muted">{route.path}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                {currentPageTheme.label} ({currentPageTheme.tagline}) — 4 Luminous Fluid Colors
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentPageTheme.enabled}
                  onChange={(e) => updatePageField('enabled', e.target.checked)}
                  className="rounded text-forest focus:ring-forest"
                />
                <span>Enable on {currentPageTheme.label}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {currentPageTheme.palette.map((hex, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-md border border-surface-border bg-surface-base flex items-center gap-3"
                >
                  <input
                    type="color"
                    value={hex}
                    onChange={(e) => updatePaletteColor(idx, e.target.value)}
                    aria-label={`${currentPageTheme.label} fluid color ${idx + 1}`}
                    className="w-10 h-10 rounded-sm border border-surface-border bg-white cursor-pointer shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="text-xs font-semibold text-ink truncate">
                      {currentPageTheme.paletteNames?.[idx] || `Tone ${idx + 1}`}
                    </p>
                    <input
                      type="text"
                      value={hex}
                      onChange={(e) => updatePaletteColor(idx, e.target.value)}
                      className="w-full px-2 py-1 text-xs font-mono bg-white border border-surface-border rounded-sm uppercase"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
              Solid Dark Fixed Navbar &amp; Accent
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-md border border-surface-border bg-surface-base space-y-1.5">
                <span className="text-[11px] font-semibold text-ink block">Solid Navbar BG</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={currentPageTheme.navbarBg}
                    onChange={(e) => updatePageField('navbarBg', e.target.value)}
                    className="w-8 h-8 rounded-sm border border-surface-border cursor-pointer"
                  />
                  <Input
                    value={currentPageTheme.navbarBg}
                    onChange={(e) => updatePageField('navbarBg', e.target.value)}
                    className="!py-1 !text-xs font-mono"
                  />
                </div>
              </div>

              <div className="p-3 rounded-md border border-surface-border bg-surface-base space-y-1.5">
                <span className="text-[11px] font-semibold text-ink block">Navbar &amp; Glow Accent</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={currentPageTheme.navbarAccent}
                    onChange={(e) => updatePageField('navbarAccent', e.target.value)}
                    className="w-8 h-8 rounded-sm border border-surface-border cursor-pointer"
                  />
                  <Input
                    value={currentPageTheme.navbarAccent}
                    onChange={(e) => updatePageField('navbarAccent', e.target.value)}
                    className="!py-1 !text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="p-3 rounded-md border border-surface-border bg-surface-base space-y-2">
              <span className="text-[11px] font-semibold text-ink block">
                Dark Obsidian Canvas Base
              </span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: 'Obsidian', hex: '#080B12' },
                  { label: 'Midnight', hex: '#0D1220' },
                  { label: 'Slate Dark', hex: '#111827' },
                ].map((bg) => (
                  <button
                    key={bg.hex}
                    type="button"
                    onClick={() => updatePageField('bgPrimary', bg.hex)}
                    className={`p-2 rounded-sm border text-[11px] font-medium flex flex-col items-center gap-1 cursor-pointer transition-colors ${
                      currentPageTheme.bgPrimary.toUpperCase() === bg.hex
                        ? 'border-forest bg-white text-forest font-semibold shadow-earth-sm'
                        : 'border-surface-border bg-white/70 text-ink-muted hover:bg-white'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-sm border border-white/20"
                      style={{ backgroundColor: bg.hex }}
                    />
                    <span>{bg.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
};
