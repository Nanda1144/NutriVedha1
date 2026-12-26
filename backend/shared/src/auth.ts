import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { forbidden, unauthorized } from './errors.js';

export interface AuthContext {
  userId: string;
  role: string;
  portal?: string;
  permissions: string[];
  email?: string;
}

export interface AuthedRequest extends Request {
  auth?: AuthContext;
  requestId?: string;
}

function splitList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function verifyBearer(token: string): AuthContext | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  try {
    const payload = jwt.verify(token, secret) as Record<string, unknown>;
    const sub = typeof payload.sub === 'string' ? payload.sub : typeof payload.id === 'string' ? payload.id : null;
    if (!sub) return null;
    const role = typeof payload.role === 'string' ? payload.role : 'USER';
    return {
      userId: sub,
      role: role.toUpperCase(),
      portal: typeof payload.portal === 'string' ? payload.portal : undefined,
      permissions: Array.isArray(payload.permissions)
        ? payload.permissions.map(String)
        : splitList(typeof payload.permissions === 'string' ? payload.permissions : undefined),
      email: typeof payload.email === 'string' ? payload.email : undefined,
    };
  } catch {
    return null;
  }
}

function trustGatewayHeaders(): boolean {
  const value = (process.env.TRUST_GATEWAY_HEADERS ?? '').trim().toLowerCase();
  return ['true', '1', 'yes', 'on'].includes(value);
}

/**
 * Resolves identity from gateway-injected headers only when explicitly
 * enabled with TRUST_GATEWAY_HEADERS=true; otherwise identity always comes
 * from a verified Bearer JWT. This prevents clients from spoofing x-user-*
 * headers when a service is reachable directly or through a proxy that does
 * not strip incoming identity headers.
 */
export function resolveAuth(req: Request): AuthContext | null {
  // If TRUST_GATEWAY_HEADERS is false (the default), only signed Bearer JWTs
  // are accepted, so direct callers cannot forge identity headers.
  const headerUserId = req.header('x-user-id');
  const headerRole = req.header('x-user-role');
  if (trustGatewayHeaders() && headerUserId && headerRole) {
    return {
      userId: headerUserId,
      role: headerRole.toUpperCase(),
      portal: req.header('x-portal') ?? undefined,
      permissions: splitList(req.header('x-permissions')),
      email: req.header('x-user-email') ?? undefined,
    };
  }

  const authorization = req.header('authorization');
  if (authorization?.toLowerCase().startsWith('bearer ')) {
    const token = authorization.slice(7).trim();
    if (token) return verifyBearer(token);
  }
  return null;
}

export function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const auth = resolveAuth(req);
  if (!auth) {
    next(unauthorized('Authentication required.'));
    return;
  }
  req.auth = auth;
  next();
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  req.auth = resolveAuth(req) ?? undefined;
  next();
}

export function requireRole(...roles: string[]) {
  return (req: AuthedRequest, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(unauthorized('Authentication required.'));
      return;
    }
    const allowed = roles.map((role) => role.toUpperCase());
    if (!allowed.includes(req.auth.role.toUpperCase())) {
      next(forbidden(`This endpoint requires role: ${allowed.join(', ')}.`));
      return;
    }
    next();
  };
}

export function requirePermission(...requiredPermissions: string[]) {
  const required = requiredPermissions.map((permission) => permission.trim().toLowerCase()).filter(Boolean);
  return (req: AuthedRequest, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(unauthorized('Authentication required.'));
      return;
    }
    const granted = req.auth.permissions.map((permission) => permission.trim().toLowerCase()).filter(Boolean);
    // Admin role tokens without explicit permission claims retain full role access.
    if (granted.length === 0) {
      const role = req.auth.role.toUpperCase();
      if (role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'SUPERADMIN') {
        next();
        return;
      }
      next(forbidden(`This endpoint requires permission: ${requiredPermissions.join(' or ')}`));
      return;
    }
    const permitted = granted.some((permission) => {
      if (permission === '*') return true;
      if (permission.endsWith(':*')) {
        const prefix = permission.slice(0, -1);
        return required.some((item) => item.startsWith(prefix));
      }
      return required.includes(permission);
    });
    if (!permitted) {
      next(forbidden(`This endpoint requires permission: ${requiredPermissions.join(' or ')}.`));
      return;
    }
    next();
  };
}

export function requireAuthRole(...roles: string[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    requireAuth(req, res, (err?: unknown) => {
      if (err) {
        next(err);
        return;
      }
      requireRole(...roles)(req, res, next);
    });
  };
}

export function requireInternal(req: Request, _res: Response, next: NextFunction): void {
  const expected = process.env.INTERNAL_SERVICE_TOKEN;
  const provided = req.header('x-internal-service-token');
  if (!expected) {
    next(forbidden('Internal service token is not configured.'));
    return;
  }
  if (!provided) {
    next(unauthorized('Internal service token required.'));
    return;
  }
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length || !requireCryptoEqual(a, b)) {
    next(forbidden('Invalid internal service token.'));
    return;
  }
  next();
}

function requireCryptoEqual(a: Buffer, b: Buffer): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function getAuth(req: Request): AuthContext {
  const auth = (req as AuthedRequest).auth;
  if (!auth) throw unauthorized();
  return auth;
}
