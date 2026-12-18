import express, { Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createProxyMiddleware } from 'http-proxy-middleware';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 8080;

const DEFAULT_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://localhost:5176',
  'http://localhost:5177',
  'http://localhost:5178',
  'http://localhost:5179',
];

const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(helmet());
app.use(cors({
  origin: allowedOrigins.length > 0 ? allowedOrigins : DEFAULT_CORS_ORIGINS,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
}));

// Gateway Health
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    service: 'gateway',
    status: 'UP',
    port: PORT,
    timestamp: new Date().toISOString()
  });
});

const serviceTarget = (envName: string, fallback: string) =>
  (process.env[envName] || fallback).replace(/\/+$/, '');

type ServiceRoute = { prefix: string; target: string; rewriteTo?: string };

// Proxy routes mapping (each target can be overridden by a Render service URL).
// More specific prefixes must be listed before generic prefixes.
const services: ServiceRoute[] = [
  { prefix: '/api/v1/auth', target: serviceTarget('AUTH_SERVICE_URL', 'http://localhost:3001') },
  { prefix: '/api/v1/users', target: serviceTarget('USER_SERVICE_URL', 'http://localhost:3002') },
  { prefix: '/api/v1/ai', target: serviceTarget('AI_SERVICE_URL', 'http://localhost:3003') },
  { prefix: '/api/v1/medical', target: serviceTarget('MEDICAL_SERVICE_URL', 'http://localhost:3005') },

  // Member 2 provider notifications go to the shared Notification service.
  { prefix: '/api/v1/doctor/notifications', target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010'), rewriteTo: '/doctor/notifications' },
  { prefix: '/api/v1/nutritionist/notifications', target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010'), rewriteTo: '/nutritionist/notifications' },

  // Doctor portal preserves its /doctor mount on the Telemedicine & Doctor service.
  { prefix: '/api/v1/doctor', target: serviceTarget('TELEMEDICINE_SERVICE_URL', 'http://localhost:3006'), rewriteTo: '/doctor' },
  { prefix: '/api/v1/telemedicine', target: serviceTarget('TELEMEDICINE_SERVICE_URL', 'http://localhost:3006') },

  // Nutritionist portal preserves its /nutritionist mount.
  { prefix: '/api/v1/nutritionist', target: serviceTarget('NUTRITIONIST_SERVICE_URL', 'http://localhost:3012'), rewriteTo: '/nutritionist' },

  // Admin governance routes for Member 2 services.
  { prefix: '/api/v1/admin/doctors', target: serviceTarget('TELEMEDICINE_SERVICE_URL', 'http://localhost:3006'), rewriteTo: '/admin/doctors' },
  { prefix: '/api/v1/admin/appointments', target: serviceTarget('TELEMEDICINE_SERVICE_URL', 'http://localhost:3006'), rewriteTo: '/admin/appointments' },
  { prefix: '/api/v1/admin/nutritionists', target: serviceTarget('NUTRITIONIST_SERVICE_URL', 'http://localhost:3012'), rewriteTo: '/admin/nutritionists' },

  { prefix: '/api/v1/marketplace', target: serviceTarget('MARKETPLACE_SERVICE_URL', 'http://localhost:3007') },
  { prefix: '/api/v1/orders', target: serviceTarget('ORDERS_SERVICE_URL', 'http://localhost:3008') },
  { prefix: '/api/v1/fitness', target: serviceTarget('FITNESS_SERVICE_URL', 'http://localhost:3009') },
  { prefix: '/api/v1/notifications', target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010') },
  { prefix: '/api/v1/analytics', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011') }
];

services.forEach(({ prefix, target, rewriteTo }) => {
  app.use(
    prefix,
    createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite: (path) => {
        const rest = path.replace(new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '');
        if (!rewriteTo) return rest;
        if (!rest || rest === '/') return rewriteTo;
        return rewriteTo + (rest.startsWith('/') ? rest : '/' + rest);
      },
      on: {
        error: (err, req, res: any) => {
          console.error(`[Gateway Proxy Error] ${req.url} -> ${target}:`, err);
          if (res && !res.headersSent) {
            res.status(502).json({
              success: false,
              error: {
                code: 'UPSTREAM_SERVICE_UNAVAILABLE',
                message: `Target service at ${target} is unreachable.`,
                path: req.url
              }
            });
          }
        }
      }
    })
  );
});

app.listen(PORT, () => {
  console.log(`[NutriVedha API Gateway] Running on port ${PORT}`);
});

export default app;
