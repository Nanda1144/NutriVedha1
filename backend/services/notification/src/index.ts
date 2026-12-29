import { logger, registerGracefulShutdown } from '@nutrivedha/shared';
import { config } from './config/env.js';
import { createApp, dispatchDueCampaigns } from './app.js';

process.env.SERVICE_NAME = process.env.SERVICE_NAME || config.serviceName;

const app = createApp();
const server = app.listen(config.port, () => {
  logger.info('NutriVedha Notification Service listening', {
    port: config.port,
    service: config.serviceName,
  });
});

server.on('error', (error: Error) => {
  logger.error('HTTP server error', { service: config.serviceName, error: error.message });
  process.exit(1);
});

registerGracefulShutdown(server, config.serviceName);

setInterval(() => {
  dispatchDueCampaigns().catch((error: Error) => logger.error('scheduled dispatch failed', { error: error.message }));
}, 30_000).unref();

export default app;
