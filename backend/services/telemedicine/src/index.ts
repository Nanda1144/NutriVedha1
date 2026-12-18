import dotenv from 'dotenv';
import { logger } from '@nutrivedha/shared';
import { createApp } from './app.js';

dotenv.config();

const PORT = Number(process.env.TELEMEDICINE_SERVICE_PORT ?? process.env.PORT) || 3006;
const app = createApp();

app.listen(PORT, () => {
  logger.info('NutriVedha Telemedicine & Doctor Service listening', { port: PORT, service: 'telemedicine' });
});

export default app;
