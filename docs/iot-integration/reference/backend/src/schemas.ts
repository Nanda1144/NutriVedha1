import { z } from 'zod';

const nullableNumber = (min: number, max: number) =>
  z.number().min(min).max(max).nullable().optional();

export const ingestSchema = z.object({
  deviceId: z.string().min(1).max(100),
  readingId: z.string().min(1).max(150),
  sequence: z.number().int().nonnegative().optional(),
  firmwareVersion: z.string().max(50).optional(),
  timestamp: z.string().datetime().nullable().optional(),
  heartRateBpm: nullableNumber(0, 300),
  spo2Percent: nullableNumber(0, 100),
  skinTemperatureC: nullableNumber(-20, 80),
  skinTemperatureSource: z.string().max(50).optional(),
  motion: z
    .object({
      accelMagnitude: nullableNumber(0, 20),
      movementIndex: nullableNumber(0, 20),
    })
    .optional(),
  batteryVoltage: nullableNumber(0, 6),
  batteryPercent: z.number().int().min(0).max(100).nullable().optional(),
  quality: z
    .object({
      fingerPresent: z.boolean().optional(),
      hrValid: z.boolean().optional(),
      spo2Valid: z.boolean().optional(),
      tempValid: z.boolean().optional(),
      motionValid: z.boolean().optional(),
    })
    .optional(),
});

export const claimSchema = z.object({
  hardwareId: z.string().min(1).max(100),
  code: z.string().min(4).max(32),
  name: z.string().min(1).max(100).optional(),
});

export const createPairingCodeSchema = z.object({
  hardwareId: z.string().min(1).max(100),
  expiresInMinutes: z.number().int().min(1).max(1440).optional(),
});

export const readingsQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
});

export const summaryQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export type IngestInput = z.infer<typeof ingestSchema>;
