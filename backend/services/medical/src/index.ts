import dotenv from 'dotenv';
import { logger } from '@nutrivedha/shared';
import { createApp } from './app.js';

dotenv.config();

const port = Number(process.env.MEDICAL_SERVICE_PORT ?? process.env.PORT ?? 3005);
const app = createApp();

app.listen(port, () => {
  logger.info('NutriVedha Medical Vault Service listening', { port, service: 'medical' });
});

export default app;
