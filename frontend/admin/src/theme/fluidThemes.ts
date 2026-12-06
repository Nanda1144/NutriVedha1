import { APP_URLS } from '@shared/config/runtime';

export type PublicFluidPageKey =
  | 'home'
  | 'about'
  | 'services'
  | 'developers'
  | 'contact';

export type FluidAnimationMode = 'cursor_and_auto' | 'cursor_only' | 'auto_only';

export interface FluidPageTheme {
  key: PublicFluidPageKey;
  label: string;
  tagline: string;
  enabled: boolean;
  palette: [string, string, string, string];
  paletteNames: string[];
  bgPrimary: string;
  bgSecondary: string;
  surfaceDark: string;
  navbarBg: string;
  navbarBorder: string;
  navbarText: string;
  navbarAccent: string;
  navbarCtaBg: string;
  navbarCtaText: string;
}

export interface FluidThemeSystemConfig {
  version: number;
  enabled: boolean;
  mode: FluidAnimationMode;
  cursorRainbow: boolean;
  flowSpeed: number;
  fluidIntensity: number;
  curlStrength: number;
  splashForce: number;
  dyeDissipation: number;
  velocityDissipation: number;
  updatedAt: string;
  pages: Record<PublicFluidPageKey, FluidPageTheme>;
}

export const FLUID_THEME_STORAGE_KEY = 'nv_fluid_theme_config_v5';
export const FLUID_THEME_CHANNEL_NAME = 'nv_fluid_theme_channel';
export const FLUID_THEME_SYNC_PARAM = 'nvTheme';

export const PUBLIC_FLUID_ROUTES: Array<{ key: PublicFluidPageKey; path: string; label: string }> = [
  { key: 'home', path: '/', label: 'Home' },
  { key: 'about', path: '/about', label: 'About' },
  { key: 'services', path: '/services', label: 'Services' },
  { key: 'developers', path: '/developers', label: 'Developers' },
  { key: 'contact', path: '/contact', label: 'Contact' },
];

export const MULTICOLOR_RAINBOW_PALETTE = [
  '#2583FF',
  '#00E5FF',
  '#8855FF',
  '#9B5CFF',
  '#F04CBB',
  '#FF76C8',
  '#FF8A32',
  '#FFD43B',
  '#00D69A',
  '#00BFA5',
];

export const DEFAULT_PAGE_THEMES: Record<PublicFluidPageKey, FluidPageTheme> = {
  home: {
    key: 'home',
    label: 'Home',
    tagline: 'Electric Wellness',
    enabled: true,
    palette: ['#2583FF', '#00E5FF', '#8855FF', '#00E6B8'],
    paletteNames: ['Electric Blue', 'Cyan', 'Violet', 'Mint'],
    bgPrimary: '#080B12',
    bgSecondary: '#0D1220',
    surfaceDark: '#111827',
    navbarBg: '#080B12',
    navbarBorder: '#1E293B',
    navbarText: '#F8FAFC',
    navbarAccent: '#00E5FF',
    navbarCtaBg: '#00E5FF',
    navbarCtaText: '#080B12',
  },
  about: {
    key: 'about',
    label: 'About',
    tagline: 'Creative Trust',
    enabled: true,
    palette: ['#9B5CFF', '#F04CBB', '#FF76C8', '#BBA2FF'],
    paletteNames: ['Purple', 'Magenta', 'Pink', 'Lavender'],
    bgPrimary: '#080B12',
    bgSecondary: '#0D1220',
    surfaceDark: '#111827',
    navbarBg: '#080B12',
    navbarBorder: '#241B3A',
    navbarText: '#F8FAFC',
    navbarAccent: '#F04CBB',
    navbarCtaBg: '#F04CBB',
    navbarCtaText: '#080B12',
  },
  services: {
    key: 'services',
    label: 'Services',
    tagline: 'Healthcare Technology',
    enabled: true,
    palette: ['#00D69A', '#00BFA5', '#00E5D4', '#B4F000'],
    paletteNames: ['Emerald', 'Teal', 'Aqua', 'Lime'],
    bgPrimary: '#080B12',
    bgSecondary: '#0D1220',
    surfaceDark: '#111827',
    navbarBg: '#080B12',
    navbarBorder: '#132A26',
    navbarText: '#F8FAFC',
    navbarAccent: '#00E5D4',
    navbarCtaBg: '#00D69A',
    navbarCtaText: '#080B12',
  },
  developers: {
    key: 'developers',
    label: 'Developers',
    tagline: 'Innovation',
    enabled: true,
    palette: ['#327BFF', '#5546FF', '#9B5CFF', '#00D9FF'],
    paletteNames: ['Electric Blue', 'Indigo', 'Violet', 'Cyan'],
    bgPrimary: '#080B12',
    bgSecondary: '#0D1220',
    surfaceDark: '#111827',
    navbarBg: '#080B12',
    navbarBorder: '#1E2440',
    navbarText: '#F8FAFC',
    navbarAccent: '#9B5CFF',
    navbarCtaBg: '#327BFF',
    navbarCtaText: '#FFFFFF',
  },
  contact: {
    key: 'contact',
    label: 'Contact',
    tagline: 'Warm Connection',
    enabled: true,
    palette: ['#FF8A32', '#FFD43B', '#FF5D62', '#FF75A9'],
    paletteNames: ['Orange', 'Yellow', 'Coral', 'Pink'],
    bgPrimary: '#080B12',
    bgSecondary: '#0D1220',
    surfaceDark: '#111827',
    navbarBg: '#080B12',
    navbarBorder: '#2C1D24',
    navbarText: '#F8FAFC',
    navbarAccent: '#FF8A32',
    navbarCtaBg: '#FF8A32',
    navbarCtaText: '#080B12',
  },
};

// Unify every public page onto the Home palette so the whole interface shares one colour combination.
const HOME_PAGE_THEME = DEFAULT_PAGE_THEMES.home;
for (const key of Object.keys(DEFAULT_PAGE_THEMES) as PublicFluidPageKey[]) {
  if (key === 'home') continue;
  const page = DEFAULT_PAGE_THEMES[key];
  page.palette = [...HOME_PAGE_THEME.palette] as [string, string, string, string];
  page.paletteNames = [...HOME_PAGE_THEME.paletteNames];
  page.bgPrimary = HOME_PAGE_THEME.bgPrimary;
  page.bgSecondary = HOME_PAGE_THEME.bgSecondary;
  page.surfaceDark = HOME_PAGE_THEME.surfaceDark;
  page.navbarBg = HOME_PAGE_THEME.navbarBg;
  page.navbarBorder = HOME_PAGE_THEME.navbarBorder;
  page.navbarText = HOME_PAGE_THEME.navbarText;
  page.navbarAccent = HOME_PAGE_THEME.navbarAccent;
  page.navbarCtaBg = HOME_PAGE_THEME.navbarCtaBg;
  page.navbarCtaText = HOME_PAGE_THEME.navbarCtaText;
}

export const DEFAULT_FLUID_CONFIG: FluidThemeSystemConfig = {
  version: 3,
  enabled: true,
  mode: 'cursor_and_auto',
  cursorRainbow: false,
  flowSpeed: 0.576,
  fluidIntensity: 0.504,
  curlStrength: 17.28,
  splashForce: 0.648,
  dyeDissipation: 2.6,
  velocityDissipation: 1.4,
  updatedAt: '2026-12-06T00:00:00Z',
  pages: DEFAULT_PAGE_THEMES,
};

export const FLUID_THEME_PRESETS: Array<{
  id: string;
  name: string;
  description: string;
  patch: Partial<FluidThemeSystemConfig>;
}> = [
  {
    id: 'electric_default',
    name: 'Dark Electric Fluid Default',
    description: 'High-intensity liquid smoke + cursor trails & autonomous glow across all 5 dark pages.',
    patch: DEFAULT_FLUID_CONFIG,
  },
  {
    id: 'calm_nocturne',
    name: 'Calm Obsidian Glow',
    description: 'Softer diffusion & slower swirl velocity for delicate low-glare reading.',
    patch: {
      flowSpeed: 0.65,
      fluidIntensity: 0.68,
      curlStrength: 22,
      splashForce: 0.9,
      mode: 'cursor_and_auto',
      cursorRainbow: true,
    },
  },
  {
    id: 'cursor_reactive_only',
    name: 'Interactive Cursor Only',
    description: 'Clean obsidian backdrop; fluid responds solely to mouse trails and click bursts.',
    patch: {
      flowSpeed: 1.0,
      fluidIntensity: 0.98,
      curlStrength: 36,
      splashForce: 1.35,
      mode: 'cursor_only',
      cursorRainbow: true,
    },
  },
  {
    id: 'hyper_vortex',
    name: 'High-Velocity Prism Vortex',
    description: 'Maximum curl vorticity & vibrant rainbow smoke dispersion on rapid sweeps.',
    patch: {
      flowSpeed: 1.3,
      fluidIntensity: 1.15,
      curlStrength: 44,
      splashForce: 1.5,
      mode: 'cursor_and_auto',
      cursorRainbow: true,
    },
  },
];

export function mergeFluidConfig(partial?: Partial<FluidThemeSystemConfig> | null): FluidThemeSystemConfig {
  const pages = {} as Record<PublicFluidPageKey, FluidPageTheme>;
  for (const key of Object.keys(DEFAULT_PAGE_THEMES) as PublicFluidPageKey[]) {
    const defPage = DEFAULT_PAGE_THEMES[key];
    const overridePage = partial?.pages?.[key];
    pages[key] = {
      ...defPage,
      ...(overridePage || {}),
      palette:
        Array.isArray(overridePage?.palette) && overridePage.palette.length === 4
          ? (overridePage.palette as [string, string, string, string])
          : defPage.palette,
    };
  }

  return {
    ...DEFAULT_FLUID_CONFIG,
    ...(partial || {}),
    pages,
  };
}

export function loadStoredFluidConfig(): FluidThemeSystemConfig {
  if (typeof window === 'undefined') return DEFAULT_FLUID_CONFIG;
  try {
    const raw = window.localStorage.getItem(FLUID_THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_FLUID_CONFIG;
    return mergeFluidConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_FLUID_CONFIG;
  }
}

export function saveStoredFluidConfig(config: Partial<FluidThemeSystemConfig>): FluidThemeSystemConfig {
  const normalized = mergeFluidConfig({
    ...config,
    updatedAt: new Date().toISOString(),
  });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FLUID_THEME_STORAGE_KEY, JSON.stringify(normalized));
      if ('BroadcastChannel' in window) {
        const ch = new BroadcastChannel(FLUID_THEME_CHANNEL_NAME);
        ch.postMessage({ type: 'FLUID_CONFIG_UPDATED', payload: normalized });
        ch.close();
      }
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

export function buildSyncedUserPortalUrl(
  config: FluidThemeSystemConfig,
  pagePath = '/',
  userOrigin = APP_URLS.user
): string {
  const json = JSON.stringify(config);
  const encoded = btoa(unescape(encodeURIComponent(json)));
  const normalizedPath = pagePath.startsWith('/') ? pagePath : `/${pagePath}`;
  return `${userOrigin}${normalizedPath}?${FLUID_THEME_SYNC_PARAM}=${encodeURIComponent(encoded)}`;
}

export function hexToNormalizedRgb(hex: string): [number, number, number] {
  const clean = (hex || '#00E5FF').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [0.0, 0.9, 1.0];
  return [
    ((num >> 16) & 255) / 255,
    ((num >> 8) & 255) / 255,
    (num & 255) / 255,
  ];
}
