export const FLUID_THEME_STORAGE_KEY = 'nv_fluid_theme_config_v5';
export const FLUID_THEME_CHANNEL_NAME = 'nv_fluid_theme_channel';
export const FLUID_THEME_SYNC_PARAM = 'nvTheme';

export const PUBLIC_FLUID_ROUTES = [
  { key: 'home', path: '/', label: 'Home' },
  { key: 'about', path: '/about', label: 'About' },
  { key: 'services', path: '/services', label: 'Services' },
  { key: 'developers', path: '/developers', label: 'Developers' },
  { key: 'contact', path: '/contact', label: 'Contact' },
  { key: 'login', path: '/login', label: 'Login' },
  { key: 'signup', path: '/signup', label: 'Signup' },
];

export const MULTICOLOR_RAINBOW_PALETTE = [
  '#2583FF', // Electric Blue
  '#00E5FF', // Cyan
  '#8855FF', // Violet
  '#9B5CFF', // Purple
  '#F04CBB', // Magenta
  '#FF76C8', // Pink
  '#FF8A32', // Orange
  '#FFD43B', // Yellow
  '#00D69A', // Emerald
  '#00BFA5', // Teal
];

export const DEFAULT_PAGE_THEMES = {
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
  login: {
    key: 'login',
    label: 'Login',
    tagline: 'Warm Welcome',
    enabled: true,
    warm: true,
    palette: ['#FFD52A', '#FFF000', '#FFB000', '#FFC49D'],
    paletteNames: ['Golden Yellow', 'Vibrant Yellow', 'Amber', 'Soft Peach'],
    bgPrimary: '#FFFAF3',
    bgSecondary: '#FFF5E9',
    surfaceDark: '#FFF5E9',
    navbarBg: '#174D3A',
    navbarBorder: '#0F3527',
    navbarText: '#FFFFFF',
    navbarAccent: '#FF8500',
    navbarCtaBg: '#FFFFFF',
    navbarCtaText: '#174D3A',
  },
  signup: {
    key: 'signup',
    label: 'Signup',
    tagline: 'Begin Warmth',
    enabled: true,
    warm: true,
    palette: ['#FF8500', '#FFD52A', '#FFB000', '#FFE0BD'],
    paletteNames: ['Bright Orange', 'Golden Yellow', 'Amber', 'Cream Peach'],
    bgPrimary: '#FFFAF3',
    bgSecondary: '#FFF5E9',
    surfaceDark: '#FFF5E9',
    navbarBg: '#174D3A',
    navbarBorder: '#0F3527',
    navbarText: '#FFFFFF',
    navbarAccent: '#FF8500',
    navbarCtaBg: '#FFFFFF',
    navbarCtaText: '#174D3A',
  },
};

// Unify every public page onto the Home palette so the whole interface shares one colour combination.
// Login and Signup stay on their warm ivory/amber volumetric theme.
const HOME_PAGE_THEME = DEFAULT_PAGE_THEMES.home;
for (const key of Object.keys(DEFAULT_PAGE_THEMES)) {
  if (key === 'home' || key === 'login' || key === 'signup') continue;
  const page = DEFAULT_PAGE_THEMES[key];
  page.palette = [...HOME_PAGE_THEME.palette];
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

export const DEFAULT_FLUID_CONFIG = {
  version: 3,
  enabled: true,
  mode: 'cursor_and_auto', // 'cursor_and_auto' | 'cursor_only' | 'auto_only'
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

export function matchPublicFluidRoute(pathname) {
  const normalized = (pathname || '/').replace(/\/+$/, '') || '/';
  switch (normalized) {
    case '/':
      return 'home';
    case '/about':
      return 'about';
    case '/services':
      return 'services';
    case '/developers':
      return 'developers';
    case '/contact':
      return 'contact';
    case '/login':
      return 'login';
    case '/signup':
      return 'signup';
    default:
      return null;
  }
}

export function mergeFluidConfig(partial) {
  const pages = {};
  for (const key of Object.keys(DEFAULT_PAGE_THEMES)) {
    const defPage = DEFAULT_PAGE_THEMES[key];
    const overridePage = partial?.pages?.[key];
    pages[key] = {
      ...defPage,
      ...(overridePage || {}),
      palette:
        Array.isArray(overridePage?.palette) && overridePage.palette.length === 4
          ? overridePage.palette
          : defPage.palette,
    };
  }

  return {
    ...DEFAULT_FLUID_CONFIG,
    ...(partial || {}),
    pages,
  };
}

export function loadStoredFluidConfig() {
  if (typeof window === 'undefined') return DEFAULT_FLUID_CONFIG;
  try {
    const raw = window.localStorage.getItem(FLUID_THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_FLUID_CONFIG;
    return mergeFluidConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_FLUID_CONFIG;
  }
}

export function saveStoredFluidConfig(config) {
  if (typeof window === 'undefined') return;
  try {
    const normalized = mergeFluidConfig({
      ...config,
      updatedAt: new Date().toISOString(),
    });
    window.localStorage.setItem(FLUID_THEME_STORAGE_KEY, JSON.stringify(normalized));
    if ('BroadcastChannel' in window) {
      const ch = new BroadcastChannel(FLUID_THEME_CHANNEL_NAME);
      ch.postMessage({ type: 'FLUID_CONFIG_UPDATED', payload: normalized });
      ch.close();
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function decodeFluidConfigFromUrl(search) {
  try {
    const params = new URLSearchParams(search);
    const encoded = params.get(FLUID_THEME_SYNC_PARAM);
    if (!encoded) return null;
    const json = decodeURIComponent(escape(atob(encoded)));
    return mergeFluidConfig(JSON.parse(json));
  } catch {
    return null;
  }
}

export function hexToNormalizedRgb(hex) {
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
