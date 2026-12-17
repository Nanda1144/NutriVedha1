type AnyRecord = Record<string, any>;

const num = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);

const iso = (value: unknown): string | null =>
  value ? new Date(value as string).toISOString() : null;

export function readingDto(reading: AnyRecord) {
  return {
    id: reading.id,
    deviceId: reading.deviceId,
    userId: reading.userId,
    readingId: reading.deviceReadingId,
    sequence: reading.sequence,
    heartRateBpm: num(reading.heartRateBpm),
    spo2Percent: num(reading.spo2Percent),
    skinTemperatureC: num(reading.skinTemperatureC),
    accelMagnitude: num(reading.accelMagnitude),
    movementIndex: num(reading.movementIndex),
    batteryVoltage: num(reading.batteryVoltage),
    batteryPercent: reading.batteryPercent,
    quality: reading.quality ?? {},
    recordedAt: iso(reading.recordedAt),
    receivedAt: iso(reading.receivedAt),
  };
}

export function deviceDto(device: AnyRecord, offlineSeconds: number, latest?: AnyRecord | null) {
  const lastSeen = device.lastSeenAt ? new Date(device.lastSeenAt) : null;
  const ageSeconds = lastSeen ? (Date.now() - lastSeen.getTime()) / 1000 : null;
  const online = ageSeconds !== null && ageSeconds <= offlineSeconds && device.status === 'ACTIVE';

  return {
    id: device.id,
    hardwareId: device.hardwareId,
    name: device.name,
    deviceType: device.deviceType,
    firmwareVersion: device.firmwareVersion,
    status: device.status,
    online,
    lastSeenAt: iso(device.lastSeenAt),
    lastBatteryPct: device.lastBatteryPct,
    createdAt: iso(device.createdAt),
    latestReading: latest ? readingDto(latest) : null,
  };
}

export function alertDto(alert: AnyRecord) {
  return {
    id: alert.id,
    userId: alert.userId,
    deviceId: alert.deviceId,
    readingId: alert.readingId,
    type: alert.type,
    severity: alert.severity,
    message: alert.message,
    value: num(alert.value),
    acknowledgedAt: iso(alert.acknowledgedAt),
    createdAt: iso(alert.createdAt),
  };
}
