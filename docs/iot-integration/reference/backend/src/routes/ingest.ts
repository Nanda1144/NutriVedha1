import { Router } from 'express';
import { prisma } from '../prisma';
import { ingestSchema } from '../schemas';
import { deviceAuth } from '../security';
import { evaluateAndStoreAlerts } from '../alerts';
import { readingDto, alertDto } from '../serialize';
import { emitVitals, emitDeviceStatus, emitAlert } from '../realtime';

export const ingestRouter = Router();

ingestRouter.post('/ingest', deviceAuth, async (req, res, next) => {
  try {
    const parsed = ingestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid payload', details: parsed.error.flatten() },
      });
      return;
    }

    const body = parsed.data;
    const device = req.device!;

    // A device may only ingest for its own hardware id.
    if (body.deviceId !== device.hardwareId) {
      res.status(403).json({ success: false, error: { code: 'DEVICE_MISMATCH', message: 'Token does not match deviceId' } });
      return;
    }

    const existing = await prisma.sensorReading.findUnique({
      where: { deviceId_deviceReadingId: { deviceId: device.id, deviceReadingId: body.readingId } },
    });
    if (existing) {
      res.status(200).json({ success: true, data: { id: existing.id, duplicate: true } });
      return;
    }

    let reading;
    try {
      reading = await prisma.sensorReading.create({
        data: {
          deviceId: device.id,
          userId: device.userId,
          deviceReadingId: body.readingId,
          sequence: body.sequence ?? null,
          heartRateBpm: body.heartRateBpm ?? null,
          spo2Percent: body.spo2Percent ?? null,
          skinTemperatureC: body.skinTemperatureC ?? null,
          accelMagnitude: body.motion?.accelMagnitude ?? null,
          movementIndex: body.motion?.movementIndex ?? null,
          batteryVoltage: body.batteryVoltage ?? null,
          batteryPercent: body.batteryPercent ?? null,
          quality: body.quality ?? {},
          recordedAt: body.timestamp ? new Date(body.timestamp) : null,
        },
      });
    } catch (err: any) {
      // Concurrent duplicate (two retries at once).
      if (err?.code === 'P2002') {
        res.status(200).json({ success: true, data: { duplicate: true } });
        return;
      }
      throw err;
    }

    const updatedDevice = await prisma.device.update({
      where: { id: device.id },
      data: {
        lastSeenAt: new Date(),
        ...(body.firmwareVersion ? { firmwareVersion: body.firmwareVersion } : {}),
        ...(body.batteryPercent !== null && body.batteryPercent !== undefined
          ? { lastBatteryPct: body.batteryPercent }
          : {}),
      },
    });

    const alerts = await evaluateAndStoreAlerts(body, {
      userId: device.userId,
      deviceId: device.id,
      readingId: reading.id,
    });

    const dto = readingDto(reading);
    emitVitals(device.userId, dto);
    emitDeviceStatus({
      userId: device.userId,
      deviceId: device.id,
      hardwareId: updatedDevice.hardwareId,
      online: true,
      lastSeenAt: updatedDevice.lastSeenAt,
      batteryPercent: updatedDevice.lastBatteryPct,
    });
    for (const alert of alerts) {
      emitAlert(device.userId, alertDto(alert));
    }

    res.status(201).json({
      success: true,
      data: { id: reading.id, duplicate: false, alerts: alerts.length },
    });
  } catch (err) {
    next(err);
  }
});
