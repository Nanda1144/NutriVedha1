import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from './prisma';
import { config } from './config';

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hashDeviceToken(token: string): string {
  return sha256Hex(token + config.deviceTokenPepper);
}

export function hashPairingCode(code: string): string {
  return sha256Hex(code.trim().toUpperCase() + config.pairingCodePepper);
}

export function generateDeviceToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generatePairingCode(): string {
  return crypto.randomBytes(5).toString('hex').toUpperCase();
}

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

// Verifies the user/admin JWT issued by the Auth service and exposes
// req.userId / req.role. The gateway forwards the Authorization header.
export function userAuth(req: Request, res: Response, next: NextFunction): void {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Missing bearer token' } });
    return;
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret) as unknown as Record<string, unknown>;
    const userId = (payload.sub || payload.userId || payload.id) as string | undefined;
    if (!userId) throw new Error('no subject');
    req.userId = userId;
    req.role = String(payload.role || '');
    next();
  } catch {
    res.status(401).json({ success: false, error: { code: 'INVALID_TOKEN', message: 'Token is invalid or expired' } });
  }
}

const ADMIN_ROLES = new Set(['Admin', 'SUPER_ADMIN', 'SuperAdmin', 'PLATFORM_ADMIN']);

export function adminOnly(req: Request, res: Response, next: NextFunction): void {
  const decoded = jwt.decode(bearerToken(req) || '') as unknown as { permissions?: string[] } | null;
  const permissions = decoded?.permissions || [];
  const isAdmin = ADMIN_ROLES.has(req.role || '') || permissions.includes('*');
  if (!isAdmin) {
    res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Admin role required' } });
    return;
  }
  next();
}

// Authenticates a physical device by hashing its bearer token and looking up an
// ACTIVE device. The device is attached to req.device; routes must verify that
// the payload deviceId matches req.device.hardwareId.
export async function deviceAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Missing device token' } });
    return;
  }
  try {
    const device = await prisma.device.findUnique({ where: { tokenHash: hashDeviceToken(token) } });
    if (!device || device.status !== 'ACTIVE') {
      res.status(401).json({ success: false, error: { code: 'INVALID_DEVICE', message: 'Unknown or revoked device' } });
      return;
    }
    req.device = device;
    next();
  } catch (err) {
    next(err);
  }
}
