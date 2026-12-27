import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { getDb } from './db.js';
import { seedDatabase } from './seed.js';
import { attachSecurityHeaders } from './middleware.js';
import { publicRouter } from './routes/public.js';
import { authRouter } from './routes/auth.js';
import { dashboardRouter } from './routes/dashboard.js';
import { projectsRouter } from './routes/projects.js';
import { scriptsRouter } from './routes/scripts.js';
import { licensesRouter } from './routes/licenses.js';
import { devicesRouter } from './routes/devices.js';
import { discordRouter } from './routes/discord.js';
import { webhooksRouter } from './routes/webhooks.js';
import { monetizationRouter } from './routes/monetization.js';
import { lockerRouter } from './routes/locker.js';
import { analyticsRouter } from './routes/analytics.js';
import { securityRouter } from './routes/security.js';
import { notificationsRouter } from './routes/notifications.js';
import { billingRouter } from './routes/billing.js';
import { adminRouter } from './routes/admin.js';
import { v1Router } from './routes/v1.js';

export function createApp() {
  getDb();
  seedDatabase();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));
  app.use(attachSecurityHeaders);

  // API routes
  app.use('/api/public', publicRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/projects', projectsRouter);
  app.use('/api/scripts', scriptsRouter);
  app.use('/api/licenses', licensesRouter);
  app.use('/api/devices', devicesRouter);
  app.use('/api/discord', discordRouter);
  app.use('/api/webhooks', webhooksRouter);
  app.use('/api/monetization', monetizationRouter);
  app.use('/api/locker', lockerRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/security', securityRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/billing', billingRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/v1', v1Router);

  // Unknown API endpoint handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'ENDPOINT_NOT_FOUND', message: 'API endpoint not found.' } });
  });

  // Serve built frontend in production
  const distDir = path.join(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Global error handler
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Keyward API Error]', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' } });
  });

  return app;
}

const isMain = process.argv[1]?.endsWith('index.js') || process.argv[1]?.endsWith('index.ts');
if (isMain) {
  const port = Number(process.env.PORT || 3001);
  const app = createApp();
  app.listen(port, () => {
    console.log(`Keyward server running on http://localhost:${port}`);
  });
}
