import { Router } from 'express';
import { prisma } from '../prisma';
import { config } from '../config';
import { createPairingCodeSchema } from '../schemas';
import { generatePairingCode, hashPairingCode, hashDeviceToken, generateDeviceToken } from '../security';
import { deviceDto } from '../serialize';

export const adminRouter = Router();

adminRouter.get('/devices', async (req, res, next) => {
  try {
    const devices = await prisma.device.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, email: true, fullName: true } },
        readings: { orderBy: { receivedAt: 'desc' }, take: 1 },
      },
    });
    res.json({
      success: true,
      data: devices.map((d) => ({
        ...deviceDto(d, config.deviceOfflineSeconds, d.readings[0] ?? null),
        user: d.user,
      })),
      meta: { count: devices.length },
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/pairing-codes', async (req, res, next) => {
  try {
    const parsed = createPairingCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
      return;
    }
    const { hardwareId, expiresInMinutes } = parsed.data;
    const code = generatePairingCode();
    const expiresAt = new Date(Date.now() + (expiresInMinutes ?? 30) * 60 * 1000);

    await prisma.devicePairingCode.create({
      data: {
        hardwareId,
        codeHash: hashPairingCode(code),
        createdByUserId: req.userId ?? null,
        expiresAt,
      },
    });

    res.status(201).json({
      success: true,
      data: {
        hardwareId,
        pairingCode: code,
        expiresAt: expiresAt.toISOString(),
        note: 'Give this code to the user once. It cannot be shown again.',
      },
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/devices/:id/revoke', async (req, res, next) => {
  try {
    const device = await prisma.device.findUnique({ where: { id: req.params.id } });
    if (!device) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND' } });
      return;
    }
    await prisma.device.update({
      where: { id: device.id },
      data: { status: 'REVOKED', tokenHash: hashDeviceToken(generateDeviceToken()) },
    });
    res.json({ success: true, data: { id: device.id, status: 'REVOKED' } });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/stats', async (_req, res, next) => {
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [totalDevices, activeDevices, readings24h, alerts24h] = await Promise.all([
      prisma.device.count(),
      prisma.device.count({ where: { status: 'ACTIVE' } }),
      prisma.sensorReading.count({ where: { receivedAt: { gte: since } } }),
      prisma.healthAlert.count({ where: { createdAt: { gte: since } } }),
    ]);
    res.json({ success: true, data: { totalDevices, activeDevices, readings24h, alerts24h } });
  } catch (err) {
    next(err);
  }
});
