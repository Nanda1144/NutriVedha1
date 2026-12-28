import { logger, registerGracefulShutdown } from '@nutrivedha/shared';
import { config } from './config/env.js';
import { createApp } from './app.js';

process.env.SERVICE_NAME = process.env.SERVICE_NAME || config.serviceName;

const app = createApp();
const server = app.listen(config.port, () => {
  logger.info('NutriVedha AI Service listening', {
    port: config.port,
    service: config.serviceName,
    provider: config.provider,
    model: config.model,
  });
  for (const issue of config.issues) {
    logger.warn(issue, { service: config.serviceName });
  }
});

server.on('error', (error: Error) => {
  logger.error('HTTP server error', { service: config.serviceName, error: error.message });
  process.exit(1);
});

registerGracefulShutdown(server, config.serviceName);

export default app;
