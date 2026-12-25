import { Router } from 'express';
import { healthController } from '../controllers/health.controller.js';
import { DatabaseCheck } from '../repositories/health.repository.js';

export function healthRoutes(checkDatabase: DatabaseCheck): Router {
  const router = Router();
  router.get('/health', healthController(checkDatabase));
  return router;
}
