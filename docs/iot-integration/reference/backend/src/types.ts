import type { Device } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      userId?: string;
      role?: string;
      device?: Device;
    }
  }
}

export {};
