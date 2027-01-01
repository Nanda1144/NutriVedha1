import { Router } from 'express';
import { actionRouter } from './actions.js';
import { plans } from './plans.js';
import { profileRouter } from './profile.js';
import { resourceRouter } from './resource.js';
import * as r from './resources.js';

export function partnerRouter(): Router {
  const router = Router();
  router.use(profileRouter());
  router.use(actionRouter());
  const resources = {
    '/trainers': r.trainers, '/members': r.members, '/exercises': r.exercises, '/workout-plans': plans,
    '/yoga-classes': r.yogaClasses, '/sessions': r.sessions, '/attendance': r.attendance, '/progress': r.progress,
    '/training-history': r.history, '/membership-plans': r.membershipPlans, '/memberships': r.memberships,
  };
  for (const [path, definition] of Object.entries(resources)) router.use(path, resourceRouter(definition));
  return router;
}
