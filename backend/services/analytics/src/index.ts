import { logger, registerGracefulShutdown } from '@nutrivedha/shared';
import { config } from './config/env.js';
import { createApp } from './app.js';
import { startPolling } from './monitoring.js';

process.env.SERVICE_NAME = process.env.SERVICE_NAME || config.serviceName;

const app = createApp();
const server = app.listen(config.port, () => {
  logger.info('NutriVedha Analytics Service listening', {
    port: config.port,
    service: config.serviceName,
  });
});

server.on('error', (error: Error) => {
  logger.error('HTTP server error', { service: config.serviceName, error: error.message });
  process.exit(1);
});

registerGracefulShutdown(server, config.serviceName);

startPolling();

export default app;
