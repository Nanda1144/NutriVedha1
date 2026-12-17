import type { Server } from 'socket.io';

let io: Server | null = null;

export function setIo(server: Server): void {
  io = server;
}

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export const ADMIN_ROOM = 'admin:devices';

export function emitVitals(userId: string, payload: unknown): void {
  io?.to(userRoom(userId)).emit('iot:vitals', payload);
}

export function emitDeviceStatus(payload: unknown): void {
  io?.to(ADMIN_ROOM).emit('iot:device-status', payload);
  const userId = (payload as { userId?: string })?.userId;
  if (userId) io?.to(userRoom(userId)).emit('iot:device-status', payload);
}

export function emitAlert(userId: string, payload: unknown): void {
  io?.to(userRoom(userId)).emit('iot:alert', payload);
  io?.to(ADMIN_ROOM).emit('iot:alert', payload);
}
