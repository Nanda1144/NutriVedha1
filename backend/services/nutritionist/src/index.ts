import dotenv from 'dotenv';
import { logger } from '@nutrivedha/shared';
import { createApp } from './app.js';

dotenv.config();

const PORT = Number(process.env.NUTRITIONIST_SERVICE_PORT ?? process.env.PORT) || 3012;
const app = createApp();

app.listen(PORT, () => {
  logger.info('NutriVedha Nutritionist Service listening', { port: PORT, service: 'nutritionist' });
});

export default app;
