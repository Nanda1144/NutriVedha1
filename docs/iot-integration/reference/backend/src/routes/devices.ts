import { Router } from 'express';
import { prisma } from '../prisma';
import { config } from '../config';
import { userAuth, hashPairingCode, hashDeviceToken, generateDeviceToken } from '../security';
import { claimSchema, readingsQuerySchema, summaryQuerySchema } from '../schemas';
import { deviceDto, readingDto } from '../serialize';

export const devicesRouter = Router();

async function ownedDevice(deviceId: string, userId: string) {
  return prisma.device.findFirst({ where: { id: deviceId, userId } });
}

// Claim a device using a one-time pairing code. Returns the raw device token
// ONCE; it is stored hashed and cannot be retrieved again.
devicesRouter.post('/devices/claim', userAuth, async (req, res, next) => {
  try {
    const parsed = claimSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
      return;
    }
    const { hardwareId, code, name } = parsed.data;

    const pairing = await prisma.devicePairingCode.findFirst({
      where: { hardwareId, codeHash: hashPairingCode(code) },
      orderBy: { createdAt: 'desc' },
    });
    if (!pairing || pairing.claimedAt || pairing.expiresAt < new Date()) {
      res.status(400).json({ success: false, error: { code: 'INVALID_PAIRING_CODE', message: 'Code is invalid, used, or expired' } });
      return;
    }

    const existing = await prisma.device.findUnique({ where: { hardwareId } });
    if (existing) {
      res.status(409).json({ success: false, error: { code: 'DEVICE_ALREADY_CLAIMED', message: 'This device is already registered' } });
      return;
    }

    const rawToken = generateDeviceToken();
    const device = await prisma.device.create({
      data: {
        hardwareId,
        userId: req.userId!,
        name: name || 'My Health Node',
        tokenHash: hashDeviceToken(rawToken),
      },
    });
    await prisma.devicePairingCode.update({ where: { id: pairing.id }, data: { claimedAt: new Date() } });

    res.status(201).json({
      success: true,
      data: {
        device: deviceDto(device, config.deviceOfflineSeconds),
        deviceToken: rawToken,
        note: 'Copy deviceToken into firmware secrets.h now. It cannot be shown again.',
      },
    });
  } catch (err) {
    next(err);
  }
});

devicesRouter.get('/devices', userAuth, async (req, res, next) => {
  try {
    const devices = await prisma.device.findMany({
      where: { userId: req.userId! },
      orderBy: { createdAt: 'desc' },
      include: { readings: { orderBy: { receivedAt: 'desc' }, take: 1 } },
    });
    res.json({
      success: true,
      data: devices.map((d) => deviceDto(d, config.deviceOfflineSeconds, d.readings[0] ?? null)),
      meta: { count: devices.length },
    });
  } catch (err) {
    next(err);
  }
});

devicesRouter.get('/devices/:id', userAuth, async (req, res, next) => {
  try {
    const device = await prisma.device.findFirst({
      where: { id: req.params.id, userId: req.userId! },
      include: { readings: { orderBy: { receivedAt: 'desc' }, take: 1 } },
    });
    if (!device) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND' } });
      return;
    }
    res.json({ success: true, data: deviceDto(device, config.deviceOfflineSeconds, device.readings[0] ?? null) });
  } catch (err) {
    next(err);
  }
});

devicesRouter.delete('/devices/:id', userAuth, async (req, res, next) => {
  try {
    const device = await ownedDevice(req.params.id, req.userId!);
    if (!device) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND' } });
      return;
    }
    // Rotating the token hash immediately invalidates the old device token.
    await prisma.device.update({
      where: { id: device.id },
      data: { status: 'REVOKED', tokenHash: hashDeviceToken(generateDeviceToken()) },
    });
    res.json({ success: true, data: { id: device.id, status: 'REVOKED' } });
  } catch (err) {
    next(err);
  }
});

devicesRouter.get('/devices/:id/latest', userAuth, async (req, res, next) => {
  try {
    const device = await ownedDevice(req.params.id, req.userId!);
    if (!device) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND' } });
      return;
    }
    const reading = await prisma.sensorReading.findFirst({
      where: { deviceId: device.id },
      orderBy: { receivedAt: 'desc' },
    });
    res.json({ success: true, data: reading ? readingDto(reading) : null });
  } catch (err) {
    next(err);
  }
});

devicesRouter.get('/devices/:id/readings', userAuth, async (req, res, next) => {
  try {
    const device = await ownedDevice(req.params.id, req.userId!);
    if (!device) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND' } });
      return;
    }
    const q = readingsQuerySchema.safeParse(req.query);
    if (!q.success) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', details: q.error.flatten() } });
      return;
    }
    const where: any = { deviceId: device.id, userId: req.userId! };
    if (q.data.from || q.data.to) {
      where.receivedAt = {};
      if (q.data.from) where.receivedAt.gte = new Date(q.data.from);
      if (q.data.to) where.receivedAt.lte = new Date(q.data.to);
    }
    const readings = await prisma.sensorReading.findMany({
      where,
      orderBy: { receivedAt: 'desc' },
      take: q.data.limit ?? 200,
    });
    res.json({ success: true, data: readings.map(readingDto), meta: { count: readings.length } });
  } catch (err) {
    next(err);
  }
});

devicesRouter.get('/devices/:id/summary', userAuth, async (req, res, next) => {
  try {
    const device = await ownedDevice(req.params.id, req.userId!);
    if (!device) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND' } });
      return;
    }
    const q = summaryQuerySchema.safeParse(req.query);
    if (!q.success) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', details: q.error.flatten() } });
      return;
    }
    const dateStr = q.data.date || new Date().toISOString().slice(0, 10);
    const start = new Date(`${dateStr}T00:00:00.000Z`);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

    const stored = await prisma.dailyHealthSummary.findFirst({
      where: { userId: req.userId!, deviceId: device.id, summaryDate: start },
    });
    if (stored) {
      res.json({ success: true, data: stored, meta: { source: 'stored' } });
      return;
    }

    const agg = await prisma.sensorReading.aggregate({
      where: { userId: req.userId!, deviceId: device.id, receivedAt: { gte: start, lt: end } },
      _avg: { heartRateBpm: true, spo2Percent: true, skinTemperatureC: true },
      _min: { heartRateBpm: true },
      _max: { heartRateBpm: true },
      _count: true,
    });
    res.json({
      success: true,
      meta: { source: 'computed', date: dateStr },
      data: {
        date: dateStr,
        avgHeartRateBpm: agg._avg.heartRateBpm !== null ? Number(agg._avg.heartRateBpm) : null,
        minHeartRateBpm: agg._min.heartRateBpm !== null ? Number(agg._min.heartRateBpm) : null,
        maxHeartRateBpm: agg._max.heartRateBpm !== null ? Number(agg._max.heartRateBpm) : null,
        avgSpo2Percent: agg._avg.spo2Percent !== null ? Number(agg._avg.spo2Percent) : null,
        avgTemperatureC: agg._avg.skinTemperatureC !== null ? Number(agg._avg.skinTemperatureC) : null,
        readingCount: agg._count,
      },
    });
  } catch (err) {
    next(err);
  }
});
