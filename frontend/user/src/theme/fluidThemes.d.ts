export type PublicFluidPageKey =
  | 'home'
  | 'about'
  | 'services'
  | 'developers'
  | 'contact'
  | 'login'
  | 'signup';

export type FluidAnimationMode = 'cursor_and_auto' | 'cursor_only' | 'auto_only';

export interface FluidPageTheme {
  key: PublicFluidPageKey;
  label: string;
  tagline: string;
  enabled: boolean;
  warm?: boolean;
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

export const FLUID_THEME_STORAGE_KEY: string;
export const FLUID_THEME_CHANNEL_NAME: string;
export const FLUID_THEME_SYNC_PARAM: string;
export const PUBLIC_FLUID_ROUTES: Array<{ key: PublicFluidPageKey; path: string; label: string }>;
export const MULTICOLOR_RAINBOW_PALETTE: string[];
export const DEFAULT_PAGE_THEMES: Record<PublicFluidPageKey, FluidPageTheme>;
export const DEFAULT_FLUID_CONFIG: FluidThemeSystemConfig;

export function matchPublicFluidRoute(pathname: string): PublicFluidPageKey | null;
export function mergeFluidConfig(partial: Partial<FluidThemeSystemConfig> | null | undefined): FluidThemeSystemConfig;
export function loadStoredFluidConfig(): FluidThemeSystemConfig;
export function saveStoredFluidConfig(config: Partial<FluidThemeSystemConfig>): void;
export function decodeFluidConfigFromUrl(search: string): FluidThemeSystemConfig | null;
export function hexToNormalizedRgb(hex: string): [number, number, number];
