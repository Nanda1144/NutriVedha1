import { Router } from 'express';
import { prisma } from '../prisma';
import { userAuth } from '../security';
import { alertDto } from '../serialize';

export const alertsRouter = Router();

alertsRouter.get('/alerts', userAuth, async (req, res, next) => {
  try {
    const onlyUnack = req.query.unacknowledged === 'true';
    const alerts = await prisma.healthAlert.findMany({
      where: { userId: req.userId!, ...(onlyUnack ? { acknowledgedAt: null } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ success: true, data: alerts.map(alertDto), meta: { count: alerts.length } });
  } catch (err) {
    next(err);
  }
});

alertsRouter.patch('/alerts/:id/ack', userAuth, async (req, res, next) => {
  try {
    const result = await prisma.healthAlert.updateMany({
      where: { id: req.params.id, userId: req.userId! },
      data: { acknowledgedAt: new Date() },
    });
    if (result.count === 0) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND' } });
      return;
    }
    res.json({ success: true, data: { id: req.params.id, acknowledged: true } });
  } catch (err) {
    next(err);
  }
});
