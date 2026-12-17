import { prisma } from './prisma';
import { config } from './config';
import type { IngestInput } from './schemas';

interface AlertDraft {
  type: string;
  severity: string;
  message: string;
  value: number;
}

// Simple wellness rules. These are NOT diagnostic thresholds. Every alert is
// only created when the firmware explicitly marked the measurement valid.
function buildAlertDrafts(input: IngestInput): AlertDraft[] {
  const alerts: AlertDraft[] = [];
  const quality = input.quality || {};
  const thresholds = config.alertThresholds;

  if (quality.hrValid && typeof input.heartRateBpm === 'number') {
    if (input.heartRateBpm > thresholds.highHeartRate) {
      alerts.push({
        type: 'HIGH_HR',
        severity: 'WARNING',
        message: `Heart rate ${input.heartRateBpm} bpm is above the wellness threshold (${thresholds.highHeartRate}).`,
        value: input.heartRateBpm,
      });
    } else if (input.heartRateBpm < thresholds.lowHeartRate) {
      alerts.push({
        type: 'LOW_HR',
        severity: 'WARNING',
        message: `Heart rate ${input.heartRateBpm} bpm is below the wellness threshold (${thresholds.lowHeartRate}).`,
        value: input.heartRateBpm,
      });
    }
  }

  if (quality.spo2Valid && typeof input.spo2Percent === 'number' && input.spo2Percent < thresholds.lowSpo2) {
    alerts.push({
      type: 'LOW_SPO2',
      severity: 'CRITICAL',
      message: `Estimated SpO2 ${input.spo2Percent}% is below ${thresholds.lowSpo2}%. This is a wellness estimate, not a diagnosis.`,
      value: input.spo2Percent,
    });
  }

  if (quality.tempValid && typeof input.skinTemperatureC === 'number' && input.skinTemperatureC > thresholds.highTemperatureC) {
    alerts.push({
      type: 'HIGH_TEMPERATURE',
      severity: 'WARNING',
      message: `Skin temperature ${input.skinTemperatureC} C is above the wellness threshold (${thresholds.highTemperatureC}).`,
      value: input.skinTemperatureC,
    });
  }

  return alerts;
}

export async function evaluateAndStoreAlerts(
  input: IngestInput,
  ctx: { userId: string; deviceId: string; readingId: string },
) {
  const drafts = buildAlertDrafts(input);
  if (drafts.length === 0) return [];

  return prisma.$transaction(
    drafts.map((draft) =>
      prisma.healthAlert.create({
        data: {
          userId: ctx.userId,
          deviceId: ctx.deviceId,
          readingId: ctx.readingId,
          type: draft.type,
          severity: draft.severity,
          message: draft.message,
          value: draft.value,
        },
      }),
    ),
  );
}
