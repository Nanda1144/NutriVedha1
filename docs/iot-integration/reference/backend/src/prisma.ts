import { PrismaClient } from '@prisma/client';

// A single client per process. In dev, tsx watch can reuse connections; the
// global cache avoids exhausting the pool during hot reloads.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
