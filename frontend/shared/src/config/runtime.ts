const env = import.meta.env;

const clean = (value?: string) => (value || '').replace(/\/+$/, '');

const resolve = (explicit: string | undefined, local: string, production: string) =>
  clean(explicit) || (env.DEV ? local : production);

export const APP_URLS = {
  user: resolve(
    import.meta.env.VITE_USER_APP_URL,
    'http://localhost:5173',
    'https://user.nutrivedha.vercel.app'
  ),
  admin: resolve(
    import.meta.env.VITE_ADMIN_APP_URL,
    'http://localhost:5174',
    'https://admin.nutrivedha.vercel.app'
  ),
  doctor: resolve(
    import.meta.env.VITE_DOCTOR_APP_URL,
    'http://localhost:5176',
    'https://doctor.nutrivedha.vercel.app'
  ),
  nutritionist: resolve(
    import.meta.env.VITE_NUTRITIONIST_APP_URL,
    'http://localhost:5175',
    'https://nutrition.nutrivedha.vercel.app'
  ),
  trainer: resolve(
    import.meta.env.VITE_TRAINER_APP_URL,
    'http://localhost:5177',
    'https://trainer.nutrivedha.vercel.app'
  ),
  farmer: resolve(
    import.meta.env.VITE_FARMER_APP_URL,
    'http://localhost:5178',
    'https://farmer.nutrivedha.vercel.app'
  ),
  delivery: resolve(
    import.meta.env.VITE_DELIVERY_APP_URL,
    'http://localhost:5179',
    'https://delivery.nutrivedha.vercel.app'
  ),
} as const;

export type AppModule = keyof typeof APP_URLS;

export function moduleUrl(module: AppModule, path = ''): string {
  const base = APP_URLS[module];
  if (!path) return base;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}
