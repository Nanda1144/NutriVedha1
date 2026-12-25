import { closeDb, logger } from '@nutrivedha/shared';
import { createApp } from './app.js';

process.env.SERVICE_NAME = 'notification';
// PORT is not used: the root .env sets PORT=8080 for the gateway.
const port = Number(process.env.NOTIFICATION_SERVICE_PORT ?? 3010);

const server = createApp().listen(port, () => logger.info('listening', { port }));

server.on('error', (error) => {
  logger.error('server failed to start', { error: error.message });
  process.exit(1);
});

function shutdown(signal: string): void {
  logger.info('shutting down', { signal });
  server.close(() => {
    closeDb().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
