import express, { Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config/env.js';
import { createAiRouter } from './routes/ai.routes.js';
import { createFreeLLMClient } from './services/freellm.service.js';
import { createKeyPool } from './services/keyPool.js';
import { logger } from './utils/logger.js';

const app = express();
const PORT = Number(process.env.AI_SERVICE_PORT ?? process.env.PORT) || 3003;

const keyPool = createKeyPool(config.keys, {
  maxConcurrencyPerKey: config.maxConcurrencyPerKey,
  cooldownMs: config.cooldownMs,
  rateLimitCooldownMs: config.rateLimitCooldownMs,
  authDisableMs: config.authDisableMs,
  queueTimeoutMs: config.queueTimeoutMs,
});

const freeLLM = createFreeLLMClient(keyPool, config);

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Standard Health Check Endpoint
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    service: 'ai',
    status: 'UP',
    port: PORT,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    ai: {
      provider: 'freellm',
      keysConfigured: keyPool.size,
    },
  });
});

const aiRouter = createAiRouter(freeLLM, keyPool);

app.use('/api/v1/ai', aiRouter);
// The API gateway strips the /api/v1/ai prefix before forwarding to this service.
app.use('/', aiRouter);

app.listen(PORT, () => {
  logger.info(`NutriVedha AI Service listening on port ${PORT}`);
  logger.info(`FreeLLM endpoint: ${config.baseUrl} | model: ${config.model}`);
  logger.info(`FreeLLM API keys configured: ${keyPool.size}`);

  for (const issue of config.issues) {
    logger.warn(issue);
  }
});

export default app;
