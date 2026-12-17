// Destination: frontend/user/src/hooks/useLiveVitals.ts
// Requires: npm install socket.io-client

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { iotService, IOT_WS_URL, type VitalsReading } from '../services/iotService';

export type LiveStatus = 'connecting' | 'live' | 'polling' | 'offline';

function readUserToken(): string | null {
  return localStorage.getItem('nv_user_token') || localStorage.getItem('nv_admin_token');
}

/**
 * Subscribes to live vitals for one device.
 * - Opens a Socket.IO connection to the IoT service (directly in dev).
 * - On every `iot:vitals` event it stores the reading (filtered by deviceId).
 * - Falls back to a 15 s REST poll so the UI still updates if the socket drops.
 */
export function useLiveVitals(deviceId?: string) {
  const [reading, setReading] = useState<VitalsReading | null>(null);
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    let cancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const apply = (next: VitalsReading | null) => {
      if (cancelled || !next) return;
      if (deviceId && next.deviceId !== deviceId) return;
      setReading(next);
    };

    const fetchLatest = async () => {
      if (!deviceId) return;
      try {
        apply(await iotService.getLatest(deviceId));
      } catch {
        /* keep last known value */
      }
    };

    void fetchLatest();

    const token = readUserToken();
    if (token) {
      const socket = io(IOT_WS_URL, {
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnection: true,
      });
      socketRef.current = socket;
      socket.on('connect', () => setStatus('live'));
      socket.on('disconnect', () => setStatus('polling'));
      socket.on('connect_error', () => setStatus('polling'));
      socket.on('iot:vitals', (payload: VitalsReading) => apply(payload));
    } else {
      setStatus('polling');
    }

    pollTimer = setInterval(() => {
      if (!socketRef.current?.connected) void fetchLatest();
    }, 15000);

    return () => {
      cancelled = true;
      if (pollTimer) clearInterval(pollTimer);
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [deviceId]);

  return { reading, status };
}
