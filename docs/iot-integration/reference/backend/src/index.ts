import http from 'http';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import './types';
import { config } from './config';
import { setIo, ADMIN_ROOM, userRoom } from './realtime';
import { ingestRouter } from './routes/ingest';
import { devicesRouter } from './routes/devices';
import { alertsRouter } from './routes/alerts';
import { adminRouter } from './routes/admin';
import { userAuth, adminOnly } from './security';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
  }),
);
app.use(express.json({ limit: '32kb' }));

app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    service: 'iot',
    status: 'UP',
    port: config.port,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

// Device ingest and user-facing monitoring routes.
app.use(ingestRouter);
app.use(devicesRouter);
app.use(alertsRouter);

// Admin routes require a valid JWT plus an admin role.
app.use('/admin', userAuth, adminOnly, adminRouter);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
});

app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  console.error('[iot] unhandled error:', err);
  res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' } });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: config.corsOrigins, credentials: true },
});

const ADMIN_ROLES = new Set(['Admin', 'SUPER_ADMIN', 'SuperAdmin', 'PLATFORM_ADMIN']);

io.use((socket, next) => {
  const authToken = (socket.handshake.auth?.token as string | undefined) || '';
  const header = socket.handshake.headers.authorization || '';
  const token = authToken || (header.startsWith('Bearer ') ? header.slice(7) : '');
  if (!token) return next(new Error('unauthorized'));
  try {
    const payload = jwt.verify(token, config.jwtSecret) as unknown as Record<string, unknown>;
    socket.data.userId = payload.sub || payload.userId || payload.id;
    socket.data.role = String(payload.role || '');
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});

io.on('connection', (socket) => {
  const role = String(socket.data.role || '');
  const userId = socket.data.userId as string | undefined;
  if (ADMIN_ROLES.has(role)) socket.join(ADMIN_ROOM);
  if (userId) socket.join(userRoom(userId));
});

setIo(io);

server.listen(config.port, () => {
  console.log(`[NutriVedha IoT Service] Listening on port ${config.port}`);
});

export { app, server };
