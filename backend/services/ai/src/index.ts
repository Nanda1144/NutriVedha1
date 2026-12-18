import dotenv from 'dotenv';
import { logger } from '@nutrivedha/shared';
import { createApp } from './app.js';
import { config } from './config/env.js';

dotenv.config();

const PORT = Number(process.env.AI_SERVICE_PORT ?? process.env.PORT) || 3003;
const app = createApp();

app.listen(PORT, () => {
  logger.info('NutriVedha AI Service listening', { port: PORT, service: 'ai', model: config.model });
  for (const issue of config.issues) {
    logger.warn(issue);
  }
});

export default app;
