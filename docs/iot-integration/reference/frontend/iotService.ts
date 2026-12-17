// Destination: frontend/user/src/services/iotService.ts
// (and copy to frontend/admin/src/services/iotService.ts for the admin page)

import apiClient from './apiClient';

export const IOT_WS_URL = import.meta.env.VITE_IOT_WS_URL || 'http://localhost:3012';

export interface VitalsQuality {
  fingerPresent?: boolean;
  hrValid?: boolean;
  spo2Valid?: boolean;
  tempValid?: boolean;
  motionValid?: boolean;
}

export interface VitalsReading {
  id: string;
  deviceId: string;
  userId?: string;
  readingId: string;
  sequence?: number | null;
  heartRateBpm: number | null;
  spo2Percent: number | null;
  skinTemperatureC: number | null;
  accelMagnitude: number | null;
  movementIndex: number | null;
  batteryVoltage: number | null;
  batteryPercent: number | null;
  quality: VitalsQuality;
  recordedAt: string | null;
  receivedAt: string;
}

export interface DeviceSummary {
  id: string;
  hardwareId: string;
  name: string;
  deviceType: string;
  firmwareVersion: string | null;
  status: 'ACTIVE' | 'REVOKED' | string;
  online: boolean;
  lastSeenAt: string | null;
  lastBatteryPct: number | null;
  createdAt: string;
  latestReading: VitalsReading | null;
}

export interface DeviceOwnerDevice extends DeviceSummary {
  user?: { id: string; email: string; fullName: string };
}

export interface HealthAlertDto {
  id: string;
  userId: string;
  deviceId: string;
  readingId: string | null;
  type: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL' | string;
  message: string;
  value: number | null;
  acknowledgedAt: string | null;
  createdAt: string;
}

const unwrap = <T>(res: { data: { data: T } }): T => res.data.data;

export const iotService = {
  async listDevices(): Promise<DeviceSummary[]> {
    const res = await apiClient.get<{ data: DeviceSummary[] }>('/iot/devices');
    return res.data.data;
  },

  async getDevice(id: string): Promise<DeviceSummary> {
    const res = await apiClient.get<{ data: DeviceSummary }>(`/iot/devices/${id}`);
    return res.data.data;
  },

  async getLatest(id: string): Promise<VitalsReading | null> {
    const res = await apiClient.get<{ data: VitalsReading | null }>(`/iot/devices/${id}/latest`);
    return res.data.data;
  },

  async getReadings(id: string, params?: { from?: string; to?: string; limit?: number }): Promise<VitalsReading[]> {
    const res = await apiClient.get<{ data: VitalsReading[] }>(`/iot/devices/${id}/readings`, { params });
    return res.data.data;
  },

  async getSummary(id: string, date?: string): Promise<Record<string, unknown>> {
    const res = await apiClient.get<{ data: Record<string, unknown> }>(`/iot/devices/${id}/summary`, {
      params: date ? { date } : undefined,
    });
    return res.data.data;
  },

  async claimDevice(payload: { hardwareId: string; code: string; name?: string }): Promise<{ device: DeviceSummary; deviceToken: string }> {
    const res = await apiClient.post<{ data: { device: DeviceSummary; deviceToken: string } }>('/iot/devices/claim', payload);
    return res.data.data;
  },

  async revokeDevice(id: string): Promise<void> {
    await apiClient.delete(`/iot/devices/${id}`);
  },

  async listAlerts(onlyUnacknowledged = false): Promise<HealthAlertDto[]> {
    const res = await apiClient.get<{ data: HealthAlertDto[] }>('/iot/alerts', {
      params: onlyUnacknowledged ? { unacknowledged: true } : undefined,
    });
    return res.data.data;
  },

  async acknowledgeAlert(id: string): Promise<void> {
    await apiClient.patch(`/iot/alerts/${id}/ack`);
  },

  async adminListDevices(): Promise<DeviceOwnerDevice[]> {
    const res = await apiClient.get<{ data: DeviceOwnerDevice[] }>('/iot/admin/devices');
    return res.data.data;
  },

  async adminCreatePairingCode(hardwareId: string, expiresInMinutes = 30): Promise<{ pairingCode: string; expiresAt: string }> {
    const res = await apiClient.post<{ data: { pairingCode: string; expiresAt: string } }>('/iot/admin/pairing-codes', {
      hardwareId,
      expiresInMinutes,
    });
    return res.data.data;
  },

  async adminRevokeDevice(id: string): Promise<void> {
    await apiClient.post(`/iot/admin/devices/${id}/revoke`);
  },

  async adminStats(): Promise<{ totalDevices: number; activeDevices: number; readings24h: number; alerts24h: number }> {
    const res = await apiClient.get<{ data: { totalDevices: number; activeDevices: number; readings24h: number; alerts24h: number } }>(
      '/iot/admin/stats',
    );
    return res.data.data;
  },
};

export { unwrap };
