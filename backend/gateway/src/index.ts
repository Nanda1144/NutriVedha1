import http from 'node:http';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { createProxyMiddleware } from 'http-proxy-middleware';
import jwt from 'jsonwebtoken';
import {
  DEFAULT_CORS_ORIGINS,
  loadEnvFiles,
  parseBoolean,
  parsePositiveInt,
} from './config.js';

loadEnvFiles();

if (process.env.SERVICE_NAME === undefined) {
  process.env.SERVICE_NAME = 'gateway';
}

const PORT = parsePositiveInt(process.env.PORT ?? process.env.GATEWAY_PORT, 8080);
const NODE_ENV = process.env.NODE_ENV ?? 'development';
const JWT_SECRET = process.env.JWT_SECRET;
const INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN ?? '';
const ANALYTICS_SERVICE_URL = (process.env.ANALYTICS_SERVICE_URL ?? 'http://localhost:3011').replace(/\/+$/, '');
const MAINTENANCE_CHECK_ENABLED = parseBoolean(process.env.GATEWAY_MAINTENANCE_CHECK, true);

if (!JWT_SECRET || JWT_SECRET.trim().length < 8) {
  throw new Error('[gateway] Invalid environment configuration: JWT_SECRET must be at least 8 characters long');
}
if (NODE_ENV === 'production' && MAINTENANCE_CHECK_ENABLED && INTERNAL_SERVICE_TOKEN.trim().length < 8) {
  throw new Error('[gateway] Invalid environment configuration: INTERNAL_SERVICE_TOKEN must be at least 8 characters long when maintenance checks are enabled in production');
}

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'SUPERADMIN'];
const DOCTOR_ROLES = ['DOCTOR'];
const NUTRITIONIST_ROLES = ['NUTRITIONIST'];
const FITNESS_ROLES = ['FITNESS_PARTNER', 'TRAINER', 'FITNESS'];
const IDENTITY_HEADERS = [
  'x-user-id',
  'x-user-role',
  'x-portal',
  'x-permissions',
  'x-user-email',
];

interface GatewayIdentity {
  userId: string;
  role: string;
  portal?: string;
  permissions: string[];
  email?: string;
  sessionId?: string;
}

type GatewayRequest = Request & {
  identity?: GatewayIdentity;
  requestId?: string;
};

function splitList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function verifyBearerToken(req: Request): GatewayIdentity | null {
  const authorization = req.header('authorization');
  if (!authorization || !authorization.toLowerCase().startsWith('bearer ')) return null;
  const token = authorization.slice(7).trim();
  if (!token) return null;

  try {
    const payload = jwt.verify(token, JWT_SECRET as string, {
      algorithms: ['HS256', 'HS384', 'HS512'],
    }) as Record<string, unknown>;
    const sub = typeof payload.sub === 'string'
      ? payload.sub
      : typeof payload.id === 'string'
        ? payload.id
        : null;
    if (!sub) return null;
    const role = (typeof payload.role === 'string' ? payload.role : 'USER').toUpperCase();
    return {
      userId: sub,
      role,
      portal: typeof payload.portal === 'string' ? payload.portal : undefined,
      permissions: splitList(payload.permissions),
      email: typeof payload.email === 'string' ? payload.email : undefined,
      sessionId: typeof payload.sid === 'string' ? payload.sid : undefined,
    };
  } catch {
    return null;
  }
}

const AUTH_URL = (process.env.AUTH_SERVICE_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const SESSION_CACHE_MS = 15_000;
const sessionCache = new Map<string, { active: boolean; until: number }>();

/**
 * Asks the auth service whether a session is still valid. If it cannot answer, the request is
 * allowed: the signature is already verified and the token expires within 15 minutes.
 */
async function sessionActive(sessionId: string): Promise<boolean> {
  const cached = sessionCache.get(sessionId);
  if (cached && cached.until > Date.now()) return cached.active;
  try {
    const response = await fetch(`${AUTH_URL}/internal/auth/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { 'x-internal-service-token': INTERNAL_SERVICE_TOKEN },
      signal: AbortSignal.timeout(500),
    });
    if (!response.ok) return true;
    const body = (await response.json()) as { data?: { active?: boolean } };
    const active = body.data?.active !== false;
    if (sessionCache.size > 10_000) sessionCache.clear();
    sessionCache.set(sessionId, { active, until: Date.now() + SESSION_CACHE_MS });
    return active;
  } catch {
    return true;
  }
}

function sendJson(res: Response | http.ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return;
  const expressResponse = res as Response;
  if (typeof expressResponse.status === 'function' && typeof expressResponse.json === 'function') {
    expressResponse.status(status).json(body);
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function sendError(
  req: Request,
  res: Response | http.ServerResponse,
  status: number,
  code: string,
  message: string,
): void {
  const requestId = (req as GatewayRequest).requestId ?? String(res.getHeader('x-request-id') ?? '');
  sendJson(res, status, {
    success: false,
    error: {
      code,
      message,
      ...(requestId ? { requestId } : {}),
    },
    message,
    code,
  });
}

function isPublicRoute(method: string, rawPath: string): boolean {
  // Express matches routes regardless of case, so the policy must too.
  const path = rawPath.toLowerCase();
  const upper = method.toUpperCase();
  if (upper === 'OPTIONS') return true;
  if (path === '/health') return true;

  if (upper === 'GET' || upper === 'HEAD') {
    if (path === '/api/v1/settings/public-theme') return true;
    if (path === '/api/v1/content' || path.startsWith('/api/v1/content/')) return true;
    if (path === '/api/v1/telemedicine/doctors' || path.startsWith('/api/v1/telemedicine/doctors/')) {
      return true;
    }
    if (path === '/api/v1/marketplace/categories') return true;
    if (path === '/api/v1/marketplace/products' || path.startsWith('/api/v1/marketplace/products/')) {
      return true;
    }
  }

  const publicAuthRoutes = [
    '/api/v1/auth/login',
    '/api/v1/auth/register',
    '/api/v1/auth/refresh',
    '/api/v1/auth/logout',
    '/api/v1/auth/forgot-password',
    '/api/v1/auth/reset-password',
    '/api/v1/auth/otp/request',
    '/api/v1/auth/otp/verify',
    '/api/v1/auth/doctor/login',
    '/api/v1/auth/nutritionist/login',
    '/api/v1/auth/fitness-partner/login',
    '/api/v1/fitness-partner/register',
    '/api/v1/admin/auth/login',
    '/api/v1/admin/auth/refresh',
  ];
  return publicAuthRoutes.includes(path);
}

function requiredRolesFor(rawPath: string): string[] | null {
  const path = rawPath.toLowerCase();
  if (path === '/api/v1/admin' || path.startsWith('/api/v1/admin/')) {
    if (path === '/api/v1/admin/auth/login' || path === '/api/v1/admin/auth/refresh') return null;
    return ADMIN_ROLES;
  }
  if (path === '/api/v1/doctor' || path.startsWith('/api/v1/doctor/')) return DOCTOR_ROLES;
  if (path === '/api/v1/nutritionist' || path.startsWith('/api/v1/nutritionist/')) {
    return NUTRITIONIST_ROLES;
  }
  if (path === '/api/v1/fitness-partner' || path.startsWith('/api/v1/fitness-partner/')) {
    return FITNESS_ROLES;
  }
  return null;
}

function notFoundHandler(req: Request, res: Response): void {
  sendError(req, res, 404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found.`);
}

function createApp(): express.Express {
  const app = express();
  if (NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }
  app.disable('x-powered-by');

  const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (NODE_ENV === 'production' && allowedOrigins.length === 0) {
    throw new Error('[gateway] Invalid environment configuration: CORS_ALLOWED_ORIGINS is required in production');
  }
  if (allowedOrigins.includes('*')) {
    throw new Error('[gateway] Invalid environment configuration: CORS_ALLOWED_ORIGINS must not contain a wildcard origin');
  }

  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins.length > 0 ? allowedOrigins : DEFAULT_CORS_ORIGINS,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
    }),
  );

  // Correlation ID + structured access logging.
  app.use((req: GatewayRequest, res: Response, next: NextFunction) => {
    const incoming = req.header('x-request-id');
    // Only a short, plain id is reused, so a client cannot inject text into logs.
    const requestId = incoming && /^[A-Za-z0-9._:-]{1,100}$/.test(incoming) ? incoming : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    req.requestId = requestId;
    req.headers['x-request-id'] = requestId;
    res.setHeader('x-request-id', requestId);

    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const fields = {
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        time: new Date().toISOString(),
        service: 'gateway',
        msg: 'Request completed',
        requestId,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
        userId: req.identity?.userId,
        role: req.identity?.role,
      };
      // eslint-disable-next-line no-console
      console.log(JSON.stringify(fields));
    });
    next();
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    const path = req.path;
    // No public URL may contain an "internal" segment, however deep or encoded.
    let decoded = path;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      // A malformed escape is checked as sent.
    }
    if (decoded.toLowerCase().split('/').includes('internal')) {
      sendError(req, res, 404, 'NOT_FOUND', `Route ${req.method} ${path} not found.`);
      return;
    }
    next();
  });

  // Maintenance mode cache populated from Member 4 analytics service.
  let maintenance = {
    enabled: false,
    message: 'NutriVedha is temporarily undergoing scheduled maintenance. Please try again shortly.',
    allowedRoles: ADMIN_ROLES.slice(),
    nextCheck: 0,
    inFlight: null as Promise<void> | null,
  };

  async function refreshMaintenance(): Promise<void> {
    if (!MAINTENANCE_CHECK_ENABLED) return;
    if (Date.now() < maintenance.nextCheck) return;
    if (maintenance.inFlight) return maintenance.inFlight;

    maintenance.inFlight = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 500);
      try {
        const response = await fetch(`${ANALYTICS_SERVICE_URL}/internal/settings/maintenance`, {
          headers: {
            ...(INTERNAL_SERVICE_TOKEN ? { 'x-internal-service-token': INTERNAL_SERVICE_TOKEN } : {}),
          },
          signal: controller.signal,
        });
        if (response.ok) {
          const body = (await response.json()) as Record<string, unknown>;
          const data = (body.data ?? body) as Record<string, unknown>;
          maintenance.enabled = Boolean(data.enabled);
          if (typeof data.message === 'string' && data.message.trim()) maintenance.message = data.message;
          const allowed = splitList(data.allowedRoles).map((role) => role.toUpperCase());
          maintenance.allowedRoles = allowed.length > 0 ? allowed : ADMIN_ROLES.slice();
        }
      } catch {
        // Fail open if the settings source is unavailable; do not take the API offline.
      } finally {
        clearTimeout(timer);
        maintenance.nextCheck = Date.now() + 30_000;
        maintenance.inFlight = null;
      }
    })();

    return maintenance.inFlight;
  }

  async function maintenanceMiddleware(req: GatewayRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      await refreshMaintenance();
    } catch {
      // Fail open.
    }

    const path = req.path;
    if (!maintenance.enabled) {
      next();
      return;
    }

    const bypass =
      path === '/health' ||
      path.startsWith('/internal/') ||
      path.startsWith('/api/v1/admin') ||
      path.startsWith('/api/v1/auth') ||
      path === '/api/v1/settings/public-theme';
    if (bypass) {
      next();
      return;
    }

    const identity = verifyBearerToken(req);
    if (identity && (maintenance.allowedRoles.includes(identity.role) || ADMIN_ROLES.includes(identity.role))) {
      next();
      return;
    }

    sendError(req, res, 503, 'MAINTENANCE_MODE', maintenance.message);
  }

  app.use(maintenanceMiddleware);

  app.get('/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      service: 'gateway',
      status: 'UP',
      port: PORT,
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  // Rate limits are applied after correlation/maintenance and before proxying.
  const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: parsePositiveInt(process.env.GATEWAY_RATE_LIMIT_GLOBAL, 100),
    // Signed-in people are counted individually, so one shared network does not block everyone.
    keyGenerator: (req) => verifyBearerToken(req)?.userId ?? req.ip ?? 'unknown',
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => sendError(req, res, 429, 'RATE_LIMITED', 'Too many requests. Please try again later.'),
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: parsePositiveInt(process.env.GATEWAY_RATE_LIMIT_AUTH, 10),
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => sendError(req, res, 429, 'RATE_LIMITED', 'Too many authentication attempts. Please try again later.'),
  });
  const aiScanLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: parsePositiveInt(process.env.GATEWAY_RATE_LIMIT_AI_SCAN, 20),
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    keyGenerator: (req) => (req as GatewayRequest).identity?.userId ?? req.ip ?? 'unknown',
    handler: (req, res) => sendError(req, res, 429, 'RATE_LIMITED', 'AI scan limit reached. Please try again later.'),
  });
  const broadcastLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: parsePositiveInt(process.env.GATEWAY_RATE_LIMIT_BROADCAST, 5),
    keyGenerator: (req) => (req as GatewayRequest).identity?.userId ?? req.ip ?? 'unknown',
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => sendError(req, res, 429, 'RATE_LIMITED', 'Broadcast limit reached. Please try again later.'),
  });

  app.use(globalLimiter);
  app.use(
    [
      '/api/v1/auth/login',
      '/api/v1/auth/register',
      '/api/v1/auth/forgot-password',
      '/api/v1/auth/reset-password',
      '/api/v1/auth/otp/request',
      '/api/v1/auth/otp/verify',
      '/api/v1/auth/doctor/login',
      '/api/v1/auth/nutritionist/login',
      '/api/v1/auth/fitness-partner/login',
      '/api/v1/fitness-partner/register',
      '/api/v1/admin/auth/login',
      '/api/v1/admin/auth/refresh',
    ],
    authLimiter,
  );

  // Authentication gate + identity header isolation/injection.
  app.use(async (req: GatewayRequest, res: Response, next: NextFunction) => {
    // Never trust client-supplied identity headers.
    for (const header of IDENTITY_HEADERS) {
      delete req.headers[header];
    }

    const path = req.path;
    const isPublic = isPublicRoute(req.method, path);
    const identity = verifyBearerToken(req);

    if (!isPublic && !identity) {
      sendError(req, res, 401, 'UNAUTHORIZED', 'Authentication required. Provide a valid Bearer token.');
      return;
    }

    if (identity?.sessionId && !isPublic && INTERNAL_SERVICE_TOKEN && !(await sessionActive(identity.sessionId))) {
      sendError(req, res, 401, 'SESSION_ENDED', 'Session has ended. Please sign in again.');
      return;
    }

    if (identity) {
      const requiredRoles = requiredRolesFor(path);
      if (!isPublic && requiredRoles && !requiredRoles.includes(identity.role)) {
        sendError(
          req,
          res,
          403,
          'FORBIDDEN',
          `This endpoint requires one of the following roles: ${requiredRoles.join(', ')}.`,
        );
        return;
      }
      req.identity = identity;
      req.headers['x-user-id'] = identity.userId;
      req.headers['x-user-role'] = identity.role;
      if (identity.portal) req.headers['x-portal'] = identity.portal;
      if (identity.permissions.length > 0) req.headers['x-permissions'] = identity.permissions.join(',');
      if (identity.email) req.headers['x-user-email'] = identity.email;
    }
    next();
  });

  if (MAINTENANCE_CHECK_ENABLED) {
    // Warm the maintenance cache asynchronously without delaying startup.
    void refreshMaintenance();
  }

  const serviceTarget = (envName: string, fallback: string) =>
    (process.env[envName] || fallback).replace(/\/+$/, '');

  type ServiceRoute = { prefix: string; target: string; rewriteTo?: string };

  // More specific prefixes must be listed before generic prefixes.
  const services: ServiceRoute[] = [
    { prefix: '/api/v1/auth', target: serviceTarget('AUTH_SERVICE_URL', 'http://localhost:3001') },
    { prefix: '/api/v1/users', target: serviceTarget('USER_SERVICE_URL', 'http://localhost:3002') },
    { prefix: '/api/v1/ai', target: serviceTarget('AI_SERVICE_URL', 'http://localhost:3003') },
    { prefix: '/api/v1/medical', target: serviceTarget('MEDICAL_SERVICE_URL', 'http://localhost:3005') },

    // Member 2 provider notifications go directly to the shared Notification service.
    {
      prefix: '/api/v1/doctor/notifications',
      target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010'),
      rewriteTo: '/doctor/notifications',
    },
    {
      prefix: '/api/v1/nutritionist/notifications',
      target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010'),
      rewriteTo: '/nutritionist/notifications',
    },
    {
      prefix: '/api/v1/fitness-partner/notifications',
      target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010'),
      rewriteTo: '/fitness-partner/notifications',
    },

    // Doctor portal preserves its /doctor mount on the Telemedicine & Doctor service.
    { prefix: '/api/v1/doctor', target: serviceTarget('TELEMEDICINE_SERVICE_URL', 'http://localhost:3006'), rewriteTo: '/doctor' },
    { prefix: '/api/v1/telemedicine', target: serviceTarget('TELEMEDICINE_SERVICE_URL', 'http://localhost:3006') },

    // Nutritionist portal preserves its /nutritionist mount.
    { prefix: '/api/v1/nutritionist', target: serviceTarget('NUTRITIONIST_SERVICE_URL', 'http://localhost:3012'), rewriteTo: '/nutritionist' },

    // Fitness partner portal preserves its service mount.
    { prefix: '/api/v1/fitness-partner', target: serviceTarget('FITNESS_SERVICE_URL', 'http://localhost:3009') },

    // Admin governance routes (raw JSON; gateway does not wrap or unwrap).
    { prefix: '/api/v1/admin/auth', target: serviceTarget('AUTH_SERVICE_URL', 'http://localhost:3001'), rewriteTo: '/admin/auth' },
    { prefix: '/api/v1/admin/administrators', target: serviceTarget('AUTH_SERVICE_URL', 'http://localhost:3001'), rewriteTo: '/admin/administrators' },
    { prefix: '/api/v1/admin/roles', target: serviceTarget('AUTH_SERVICE_URL', 'http://localhost:3001'), rewriteTo: '/admin/roles' },
    { prefix: '/api/v1/admin/users', target: serviceTarget('USER_SERVICE_URL', 'http://localhost:3002'), rewriteTo: '/admin/users' },
    { prefix: '/api/v1/admin/doctors', target: serviceTarget('TELEMEDICINE_SERVICE_URL', 'http://localhost:3006'), rewriteTo: '/admin/doctors' },
    { prefix: '/api/v1/admin/appointments', target: serviceTarget('TELEMEDICINE_SERVICE_URL', 'http://localhost:3006'), rewriteTo: '/admin/appointments' },
    { prefix: '/api/v1/admin/nutritionists', target: serviceTarget('NUTRITIONIST_SERVICE_URL', 'http://localhost:3012'), rewriteTo: '/admin/nutritionists' },
    { prefix: '/api/v1/admin/fitness-partners', target: serviceTarget('FITNESS_SERVICE_URL', 'http://localhost:3009'), rewriteTo: '/admin/fitness-partners' },
    { prefix: '/api/v1/admin/marketplace', target: serviceTarget('MARKETPLACE_SERVICE_URL', 'http://localhost:3007'), rewriteTo: '/admin/marketplace' },
    { prefix: '/api/v1/admin/categories', target: serviceTarget('MARKETPLACE_SERVICE_URL', 'http://localhost:3007'), rewriteTo: '/admin/categories' },
    { prefix: '/api/v1/admin/sellers', target: serviceTarget('MARKETPLACE_SERVICE_URL', 'http://localhost:3007'), rewriteTo: '/admin/sellers' },
    { prefix: '/api/v1/admin/orders', target: serviceTarget('ORDERS_SERVICE_URL', 'http://localhost:3008'), rewriteTo: '/admin/orders' },
    { prefix: '/api/v1/admin/delivery-partners', target: serviceTarget('ORDERS_SERVICE_URL', 'http://localhost:3008'), rewriteTo: '/admin/delivery-partners' },
    { prefix: '/api/v1/admin/dashboard', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011'), rewriteTo: '/admin/dashboard' },
    { prefix: '/api/v1/admin/analytics', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011'), rewriteTo: '/admin/analytics' },
    { prefix: '/api/v1/admin/audit-logs', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011'), rewriteTo: '/admin/audit-logs' },
    { prefix: '/api/v1/admin/monitoring', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011'), rewriteTo: '/admin/monitoring' },
    { prefix: '/api/v1/admin/settings', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011'), rewriteTo: '/admin/settings' },
    { prefix: '/api/v1/admin/notifications', target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010'), rewriteTo: '/admin/notifications' },
    { prefix: '/api/v1/admin/content', target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010'), rewriteTo: '/admin/content' },

    { prefix: '/api/v1/marketplace', target: serviceTarget('MARKETPLACE_SERVICE_URL', 'http://localhost:3007') },
    { prefix: '/api/v1/orders', target: serviceTarget('ORDERS_SERVICE_URL', 'http://localhost:3008') },
    { prefix: '/api/v1/fitness', target: serviceTarget('FITNESS_SERVICE_URL', 'http://localhost:3009') },
    { prefix: '/api/v1/notifications', target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010') },
    { prefix: '/api/v1/analytics', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011') },
    { prefix: '/api/v1/content', target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010'), rewriteTo: '/content' },
    { prefix: '/api/v1/settings/public-theme', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011'), rewriteTo: '/settings/public-theme' },
  ];

  app.use('/api/v1/ai/scan', aiScanLimiter);
  app.use('/api/v1/admin/notifications/broadcast', broadcastLimiter);

  for (const { prefix, target, rewriteTo } of services) {
    app.use(
      prefix,
      createProxyMiddleware({
        target,
        changeOrigin: true,
        pathRewrite: (path) => {
          const queryIndex = path.indexOf('?');
          const pathname = queryIndex === -1 ? path : path.slice(0, queryIndex);
          const query = queryIndex === -1 ? '' : path.slice(queryIndex);
          const rest = pathname.replace(new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '');
          let rewritten: string;
          if (!rewriteTo) rewritten = rest || '/';
          else if (!rest || rest === '/') rewritten = rewriteTo;
          else rewritten = rewriteTo + (rest.startsWith('/') ? rest : '/' + rest);
          return rewritten + query;
        },
        on: {
          proxyReq: (proxyReq: http.ClientRequest, req: Request) => {
            const gatewayReq = req as GatewayRequest;
            const identity = gatewayReq.identity;
            for (const header of IDENTITY_HEADERS) {
              proxyReq.removeHeader(header);
            }
            const requestId = gatewayReq.requestId ?? String(gatewayReq.headers['x-request-id'] ?? '');
            if (requestId) proxyReq.setHeader('x-request-id', requestId);
            if (identity) {
              proxyReq.setHeader('x-user-id', identity.userId);
              proxyReq.setHeader('x-user-role', identity.role);
              if (identity.portal) proxyReq.setHeader('x-portal', identity.portal);
              if (identity.permissions.length > 0) proxyReq.setHeader('x-permissions', identity.permissions.join(','));
              if (identity.email) proxyReq.setHeader('x-user-email', identity.email);
            }
          },
          error: (err: Error, req: Request, res: any) => {
            const requestId = (req as GatewayRequest).requestId ?? '';
            const body = {
              success: false,
              error: {
                code: 'UPSTREAM_SERVICE_UNAVAILABLE',
                message: 'Target service is unreachable.',
                ...(requestId ? { requestId } : {}),
              },
              message: 'Target service is unreachable.',
              code: 'UPSTREAM_SERVICE_UNAVAILABLE',
            };
            // eslint-disable-next-line no-console
            console.error(
              JSON.stringify({
                level: 'error',
                time: new Date().toISOString(),
                service: 'gateway',
                msg: 'Upstream proxy error',
                requestId,
                path: String(req.url ?? '').split('?')[0],
                target,
                error: err.message,
              }),
            );
            sendJson(res, 502, body);
          },
        },
      }),
    );
  }

  app.use(notFoundHandler);
  return app;
}

const app = createApp();

if (require.main === module) {
  const server = app.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify({
        level: 'info',
        time: new Date().toISOString(),
        service: 'gateway',
        msg: 'NutriVedha API Gateway listening',
        port: PORT,
      }),
    );
  });

  const shutdown = (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ level: 'info', service: 'gateway', msg: 'Shutdown requested', signal }));
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

export { createApp };
export default app;
