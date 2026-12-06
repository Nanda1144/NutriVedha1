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

// Proxy routes mapping (each target can be overridden by a Render service URL)
const services = [
  { prefix: '/api/v1/auth', target: serviceTarget('AUTH_SERVICE_URL', 'http://localhost:3001') },
  { prefix: '/api/v1/users', target: serviceTarget('USER_SERVICE_URL', 'http://localhost:3002') },
  { prefix: '/api/v1/ai', target: serviceTarget('AI_SERVICE_URL', 'http://localhost:3003') },
  { prefix: '/api/v1/medical', target: serviceTarget('MEDICAL_SERVICE_URL', 'http://localhost:3005') },
  { prefix: '/api/v1/telemedicine', target: serviceTarget('TELEMEDICINE_SERVICE_URL', 'http://localhost:3006') },
  { prefix: '/api/v1/marketplace', target: serviceTarget('MARKETPLACE_SERVICE_URL', 'http://localhost:3007') },
  { prefix: '/api/v1/orders', target: serviceTarget('ORDERS_SERVICE_URL', 'http://localhost:3008') },
  { prefix: '/api/v1/fitness', target: serviceTarget('FITNESS_SERVICE_URL', 'http://localhost:3009') },
  { prefix: '/api/v1/notifications', target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010') },
  { prefix: '/api/v1/analytics', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011') }
];

services.forEach(({ prefix, target }) => {
  app.use(
    prefix,
    createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite: (path) => path.replace(new RegExp('^' + prefix), ''),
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
