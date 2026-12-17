import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: Number(process.env.PORT || 3012),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-me',
  deviceTokenPepper: process.env.DEVICE_TOKEN_PEPPER || 'dev-device-pepper',
  pairingCodePepper: process.env.PAIRING_CODE_PEPPER || 'dev-pairing-pepper',
  corsOrigins: (process.env.CORS_ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:5174')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  deviceOfflineSeconds: Number(process.env.DEVICE_OFFLINE_SECONDS || 90),
  alertThresholds: {
    highHeartRate: Number(process.env.ALERT_HIGH_HR || 120),
    lowHeartRate: Number(process.env.ALERT_LOW_HR || 45),
    lowSpo2: Number(process.env.ALERT_LOW_SPO2 || 90),
    highTemperatureC: Number(process.env.ALERT_HIGH_TEMP_C || 38.0),
  },
};
