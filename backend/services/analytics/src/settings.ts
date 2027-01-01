// ST1, ST3, ST4, ST5: general settings, fluid themes, security policy and notification settings.
import { Request, Router } from 'express';
import { z } from 'zod';
import { asyncHandler, audit, badRequest, db, forbidden, getAuth, notFound, requireRole, sendRaw } from '@nutrivedha/shared';

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest('Invalid settings.', result.error.flatten());
  return result.data;
}

const text = (max: number) => z.string().trim().max(max);
const generalSchema = z.object({
  appName: text(100).min(1), logoUrl: text(500).regex(/^$|^https?:\/\/|^\/(?!\/)/), contactEmail: z.email().or(z.literal('')),
  contactPhone: text(30), contactAddress: text(300), supportEmail: z.email(), supportPhone: text(30),
  defaultLanguage: text(10).min(2),
  timezone: text(60).refine((zone) => Intl.supportedValuesOf('timeZone').concat('Asia/Kolkata', 'UTC').includes(zone), 'Unknown timezone'),
  currency: z.string().regex(/^[A-Z]{3}$/),
  featureFlags: z.record(z.string().max(60), z.boolean()),
}).partial();

const GENERAL_DEFAULTS = {
  appName: 'NutriVedha', logoUrl: '', contactEmail: '', contactPhone: '', contactAddress: '',
  supportEmail: 'support@nutrivedha.local', supportPhone: '', defaultLanguage: 'en', timezone: 'Asia/Kolkata', currency: 'INR',
  featureFlags: { aiScanEnabled: true, telemedicineBookingEnabled: true, farmMarketplaceEnabled: true,
    signLanguageAssistEnabled: true, liveChatSupportEnabled: false },
};

const notificationSchema = z.object({
  channels: z.object({ inApp: z.boolean(), email: z.boolean(), sms: z.boolean(), push: z.boolean() }).partial(),
  senderName: text(80).min(1),
  quietHours: z.object({ enabled: z.boolean(), start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
  timezone: text(60),
}).partial();

const NOTIFICATION_DEFAULTS = {
  channels: { inApp: true, email: false, sms: false, push: false }, senderName: 'NutriVedha',
  quietHours: { enabled: false, start: '22:00', end: '07:00' }, timezone: 'Asia/Kolkata',
};

async function read<T extends object>(key: string, defaults: T): Promise<T> {
  const row: any = await db.one(`SELECT value FROM system_settings WHERE key = $1`, [key]);
  return { ...defaults, ...(row?.value ?? {}) };
}

async function write(key: string, value: unknown): Promise<void> {
  await db.query(
    `INSERT INTO system_settings (key, value) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, JSON.stringify(value)]);
}

async function record(req: Request, action: string, target: string) {
  const auth = getAuth(req);
  await audit({ actorId: auth.userId, actorRole: auth.role, action, targetType: 'settings', targetId: target,
    description: `Updated ${target}.`, ip: req.ip });
}

async function securityPolicy() {
  const row: any = await db.one(`SELECT * FROM security_policies WHERE id = 1`);
  return {
    minPasswordLength: row.min_password_length,
    requireComplexity: row.require_complexity,
    maxLoginAttempts: row.max_login_attempts,
    lockoutMinutes: row.lockout_minutes,
    sessionTimeoutMinutes: row.session_timeout_minutes,
    mfaEnabled: false, // not implemented, so never reported as active
  };
}

const securitySchema = z.object({
  minPasswordLength: z.number().int().min(8).max(64), requireComplexity: z.boolean(),
  maxLoginAttempts: z.number().int().min(3).max(20), lockoutMinutes: z.number().int().min(1).max(1440),
  sessionTimeoutMinutes: z.number().int().min(5).max(1440), mfaEnabled: z.literal(false, 'MFA is not implemented yet.'),
}).partial();

async function saveSecurity(input: z.infer<typeof securitySchema>, userId: string) {
  await db.query(
    `UPDATE security_policies SET min_password_length = COALESCE($1, min_password_length),
       require_complexity = COALESCE($2, require_complexity), max_login_attempts = COALESCE($3, max_login_attempts),
       lockout_minutes = COALESCE($4, lockout_minutes), session_timeout_minutes = COALESCE($5, session_timeout_minutes),
       updated_by = $6, updated_at = NOW() WHERE id = 1`,
    [input.minPasswordLength ?? null, input.requireComplexity ?? null, input.maxLoginAttempts ?? null,
      input.lockoutMinutes ?? null, input.sessionTimeoutMinutes ?? null, userId]);
}

async function generalSettings() {
  const general = await read('platform.general', GENERAL_DEFAULTS);
  const security = await securityPolicy();
  const maintenance: any = await db.one(`SELECT enabled, message FROM maintenance_settings WHERE id = 1`);
  const open: any = await db.one(`SELECT value FROM system_settings WHERE key = 'platform.registration_open'`);
  return {
    ...general,
    maintenanceMode: Boolean(maintenance?.enabled),
    maintenanceMessage: maintenance?.message ?? '',
    registrationAllowed: open?.value !== false,
    sessionTimeoutMinutes: security.sessionTimeoutMinutes,
    mfaRequiredForAdmins: false,
    maxFailedLogins: security.maxLoginAttempts,
  };
}

const colour = z.string().regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, 'Use a hex colour.');
const amount = z.number().min(0).max(100);
const themeSchema = z.object({
  version: z.number(), enabled: z.boolean(), mode: z.string().max(40), cursorRainbow: z.boolean(),
  flowSpeed: amount, fluidIntensity: amount, curlStrength: amount, splashForce: amount,
  dyeDissipation: amount, velocityDissipation: amount, updatedAt: z.string().max(40),
  pages: z.record(z.string().max(60), z.record(z.string(), z.unknown())),
}).partial();

/** Every "#..." string inside the page themes must be a valid colour. */
function assertColours(value: unknown): void {
  if (typeof value === 'string' && value.startsWith('#')) parse(colour, value);
  else if (value && typeof value === 'object') Object.values(value).forEach(assertColours);
}

async function themeResponse() {
  const rows: any[] = await db.many(`SELECT * FROM fluid_themes ORDER BY is_default DESC, name`);
  if (!rows.length) throw notFound('No fluid theme is configured.');
  return {
    ...rows[0].config,
    themes: rows.map((r) => ({ id: r.id, name: r.name, description: r.description, config: r.config,
      isActive: r.is_active, isDefault: r.is_default })),
  };
}

/** Mounted inside the admin router, which already requires an admin. */
export function createSettingsRouter(): Router {
  const router = Router();
  const superOnly = requireRole('SUPER_ADMIN', 'SUPERADMIN', 'ADMIN');

  router.get('/settings', asyncHandler(async (_req, res) => sendRaw(res, await generalSettings())));
  router.put('/settings', superOnly, asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const input = parse(generalSchema, body);
    const extra = parse(z.object({ registrationAllowed: z.boolean(), sessionTimeoutMinutes: z.number().int().min(5).max(1440),
      maxFailedLogins: z.number().int().min(3).max(20), mfaRequiredForAdmins: z.literal(false, 'MFA is not implemented yet.') }).partial(), body);
    // Sign-in rules are part of the security policy: only a super administrator may change them.
    const rules = await securityPolicy();
    const changesSecurity =
      (extra.sessionTimeoutMinutes !== undefined && extra.sessionTimeoutMinutes !== rules.sessionTimeoutMinutes) ||
      (extra.maxFailedLogins !== undefined && extra.maxFailedLogins !== rules.maxLoginAttempts);
    if (changesSecurity && !['SUPER_ADMIN', 'SUPERADMIN'].includes(getAuth(req).role)) {
      throw forbidden('Only a super administrator can change sign-in security settings.');
    }
    const current = await read('platform.general', GENERAL_DEFAULTS);
    await write('platform.general', { ...current, ...input, featureFlags: { ...current.featureFlags, ...input.featureFlags } });
    if (extra.registrationAllowed !== undefined) await write('platform.registration_open', extra.registrationAllowed);
    await saveSecurity({ sessionTimeoutMinutes: extra.sessionTimeoutMinutes, maxLoginAttempts: extra.maxFailedLogins }, getAuth(req).userId);
    await record(req, 'SETTINGS_UPDATE', 'general');
    sendRaw(res, await generalSettings()); // maintenance is changed only through its own endpoint
  }));

  router.get('/settings/security', asyncHandler(async (_req, res) => sendRaw(res, await securityPolicy())));
  router.put('/settings/security', requireRole('SUPER_ADMIN', 'SUPERADMIN'), asyncHandler(async (req, res) => {
    await saveSecurity(parse(securitySchema, req.body), getAuth(req).userId);
    await record(req, 'SECURITY_POLICY_UPDATE', 'security');
    sendRaw(res, await securityPolicy());
  }));

  const notifications = async () => ({
    ...(await read('platform.notifications', NOTIFICATION_DEFAULTS)),
    operational: { inApp: true, email: false, sms: false, push: false }, // no external adapters yet
  });
  router.get('/settings/notifications', asyncHandler(async (_req, res) => sendRaw(res, await notifications())));
  router.put('/settings/notifications', asyncHandler(async (req, res) => {
    const input = parse(notificationSchema, req.body);
    const current = await read('platform.notifications', NOTIFICATION_DEFAULTS);
    await write('platform.notifications', { ...current, ...input, channels: { ...current.channels, ...input.channels } });
    await record(req, 'SETTINGS_UPDATE', 'notifications');
    sendRaw(res, await notifications());
  }));

  router.get('/settings/fluid-themes', asyncHandler(async (_req, res) => sendRaw(res, await themeResponse())));

  const saveTheme = asyncHandler(async (req, res) => {
    const { isDefault, isActive, ...rest } = (req.body ?? {}) as Record<string, unknown>;
    const patch = parse(themeSchema, rest);
    assertColours(patch.pages);
    const flags = parse(z.object({ isDefault: z.boolean(), isActive: z.boolean() }).partial(), { isDefault, isActive });
    const id = req.params.id;
    if (id && !z.guid().safeParse(id).success) throw badRequest('Invalid theme id.');
    await db.transaction(async (client) => {
      const found = await client.query(
        id ? `SELECT * FROM fluid_themes WHERE id = $1 FOR UPDATE` : `SELECT * FROM fluid_themes WHERE is_default FOR UPDATE`,
        id ? [id] : []);
      const theme = found.rows[0];
      if (!theme) throw notFound('Theme not found.');
      if (flags.isDefault) await client.query(`UPDATE fluid_themes SET is_default = FALSE WHERE is_default`);
      await client.query(
        `UPDATE fluid_themes SET config = $2::jsonb, is_default = $3, is_active = $4, updated_at = NOW() WHERE id = $1`,
        [theme.id, JSON.stringify({ ...theme.config, ...patch }), flags.isDefault || theme.is_default, flags.isActive ?? theme.is_active]);
    });
    await record(req, 'SETTINGS_UPDATE', 'fluid-themes');
    sendRaw(res, await themeResponse());
  });
  router.put('/settings/fluid-themes', saveTheme);
  router.put('/settings/fluid-themes/:id', saveTheme);
  router.patch('/settings/fluid-themes/:id', saveTheme);

  return router;
}
