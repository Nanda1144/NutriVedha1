import { Router } from 'express';
import { requireInternal } from '../middleware/index.js';

/** Every /internal/* route needs the service token. Feature routes are added here. */
export const internalRoutes = Router();
internalRoutes.use(requireInternal);
