// Destination: frontend/user/src/components/health/LiveVitalsPanel.tsx

import React from 'react';
import { Activity, BatteryMedium, HeartPulse, Thermometer, Wind } from 'lucide-react';
import { Card, Badge } from '@shared';
import { useLiveVitals } from '../hooks/useLiveVitals';

const STATUS_VARIANT = {
  connecting: 'neutral',
  live: 'success',
  polling: 'warning',
  offline: 'danger',
} as const;

const STATUS_LABEL = {
  connecting: 'Connecting',
  live: 'Live',
  polling: 'Polling',
  offline: 'Offline',
} as const;

function format(value: number | null | undefined, unit: string, digits = 0): string {
  if (value === null || value === undefined) return '--';
  return `${value.toFixed(digits)} ${unit}`;
}

interface MetricProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}

const Metric: React.FC<MetricProps> = ({ icon, label, value, hint }) => (
  <div className="rounded-md border border-surface-border bg-surface-base p-4">
    <div className="flex items-center gap-2 text-ink-muted text-xs font-medium">
      {icon}
      <span>{label}</span>
    </div>
    <div className="mt-2 text-2xl font-semibold text-forest">{value}</div>
    {hint && <div className="mt-1 text-[11px] text-ink-muted">{hint}</div>}
  </div>
);

export const LiveVitalsPanel: React.FC<{ deviceId?: string }> = ({ deviceId }) => {
  const { reading, status } = useLiveVitals(deviceId);
  const quality = reading?.quality ?? {};

  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold text-forest">Live Vitals</h3>
          <p className="text-xs text-ink-muted">Wellness estimate, not a medical diagnosis.</p>
        </div>
        <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABEL[status]}</Badge>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Metric
          icon={<HeartPulse className="w-4 h-4" />}
          label="Heart rate"
          value={format(reading?.heartRateBpm, 'bpm')}
          hint={quality.hrValid ? 'Valid signal' : 'No valid signal'}
        />
        <Metric
          icon={<Wind className="w-4 h-4" />}
          label="SpO2 (estimate)"
          value={format(reading?.spo2Percent, '%', 1)}
          hint={quality.spo2Valid ? 'Estimate' : 'No valid signal'}
        />
        <Metric
          icon={<Thermometer className="w-4 h-4" />}
          label="Skin temperature"
          value={format(reading?.skinTemperatureC, '°C', 1)}
          hint={quality.tempValid ? 'DS18B20 contact' : 'Probe unavailable'}
        />
        <Metric
          icon={<BatteryMedium className="w-4 h-4" />}
          label="Battery"
          value={reading?.batteryPercent !== null && reading?.batteryPercent !== undefined ? `${reading.batteryPercent} %` : '--'}
          hint={reading?.batteryVoltage ? `${reading.batteryVoltage.toFixed(2)} V` : 'No divider'}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1">
          <Activity className="w-3.5 h-3.5" />
          Movement {reading?.movementIndex !== null && reading?.movementIndex !== undefined ? reading.movementIndex.toFixed(2) : '--'}
        </span>
        <span className="text-surface-border">|</span>
        <span>{quality.fingerPresent ? 'Finger detected' : 'No finger'}</span>
        <span className="text-surface-border">|</span>
        <span>Updated {reading?.receivedAt ? new Date(reading.receivedAt).toLocaleTimeString() : '--'}</span>
      </div>
    </Card>
  );
};
