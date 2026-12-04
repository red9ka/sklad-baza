import express from 'express';
import type { Router as ExpressRouter } from 'express';
import { requireAuth, requirePasswordChanged, requireUser } from '../auth.ts';
import { getBuildInfo, getServerStartedAt } from '../build-info.ts';
import type { AppDeps } from '../deps.ts';
import { badRequest } from '../errors.ts';
import { APP_VERSION, queryText } from '../http.ts';
import { getBoxByToken } from '../services/boxes.ts';
import { baseUrlFor, boxUrl, buildLabels, qrSvg } from '../services/labels.ts';
import { readSettings } from '../services/settings.ts';
import { authRoutes } from './auth.ts';
import { itemRoutes } from './items.ts';
import { boxRoutes } from './boxes.ts';
import { orderRoutes } from './orders.ts';
import { movementRoutes } from './movements.ts';
import { reportRoutes } from './reports.ts';
import { adminRoutes } from './admin.ts';

export function apiRoutes(deps: AppDeps): ExpressRouter {
  const router = express.Router();

  router.use('/auth', authRoutes(deps));
  router.use(requireAuth());

  router.get('/meta', (req, res) => {
    const settings = readSettings(deps.db, deps.cfg);
    res.json({
      app: {
        version: APP_VERSION,
        companyName: settings.companyName,
        timezone: settings.timezone,
        label: settings.label,
        baseUrl: baseUrlFor(deps.db, deps.cfg, req.get('host') ?? ''),
        build: getBuildInfo(),
        serverStartedAt: getServerStartedAt(),
      },
      user: requireUser(res),
    });
  });

  router.use(requirePasswordChanged());
  router.use('/items', itemRoutes(deps));
  router.use('/boxes', boxRoutes(deps));
  router.use('/orders', orderRoutes(deps));
  router.use('/movements', movementRoutes(deps));
  router.use('/reports', reportRoutes(deps));
  router.use('/admin', adminRoutes(deps));

  router.get('/labels', (req, res) => {
    const raw = queryText(req.query.tokens) ?? '';
    const tokens = raw
      .split(',')
      .map((token) => token.trim())
      .filter(Boolean);
    if (tokens.length === 0) throw badRequest('Выберите хотя бы одну коробку');
    if (tokens.length > 200) throw badRequest('Не более 200 коробок на один лист');
    res.json({ labels: buildLabels(deps.db, deps.cfg, req.get('host') ?? '', tokens) });
  });

  router.get('/qr/:token', async (req, res) => {
    const token = String(req.params.token ?? '').trim();
    const box = getBoxByToken(deps.db, token);
    const url = boxUrl(deps.db, deps.cfg, req.get('host') ?? '', box.token);
    const svg = await qrSvg(url, 240);
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.end(svg);
  });

  router.use((req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Метод API не найден' } });
  });

  return router;
}
