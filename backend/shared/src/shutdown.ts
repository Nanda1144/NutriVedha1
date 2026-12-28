import type { Server } from 'node:http';
import { closeDb } from './db.js';
import { logger } from './logger.js';

export interface GracefulShutdownOptions {
  timeoutMs?: number;
}

/**
 * Registers SIGINT/SIGTERM handlers that stop accepting connections, close the
 * PostgreSQL pool, and exit cleanly. A second signal forces immediate exit.
 */
export function registerGracefulShutdown(
  server: Server,
  serviceName: string,
  options: GracefulShutdownOptions = {},
): void {
  const timeoutMs = options.timeoutMs ?? 10_000;
  let shuttingDown = false;

  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) {
      logger.warn('Second shutdown signal received; forcing exit', { service: serviceName, signal });
      process.exit(1);
    }
    shuttingDown = true;

    logger.info('Shutdown signal received', { service: serviceName, signal });

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit', { service: serviceName, signal, timeoutMs });
      process.exit(1);
    }, timeoutMs);
    forceTimer.unref();

    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }

    server.close((serverError?: Error) => {
      clearTimeout(forceTimer);
      void (async () => {
        try {
          await closeDb();
        } catch (error) {
          logger.error('Failed to close database pool', {
            service: serviceName,
            error: error instanceof Error ? error.message : String(error),
          });
          process.exitCode = 1;
        }

        if (serverError) {
          logger.error('HTTP server closed with an error', {
            service: serviceName,
            error: serverError.message,
          });
          process.exitCode = 1;
        }

        logger.info('Service stopped gracefully', { service: serviceName, signal });
        process.exit(process.exitCode ?? 0);
      })();
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}
