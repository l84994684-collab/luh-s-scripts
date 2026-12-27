import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const notifications = db.prepare(`SELECT * FROM notifications WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100`).all(req.account!.id);
  const acc = db.prepare(`SELECT notification_prefs_json FROM accounts WHERE id = ?`).get(req.account!.id) as { notification_prefs_json: string };
  let prefs = {};
  try {
    prefs = JSON.parse(acc?.notification_prefs_json || '{}');
  } catch {
    prefs = {};
  }
  res.json({ notifications, preferences: prefs });
});

notificationsRouter.patch('/:id/read', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND owner_id = ?`).run(String(req.params.id), req.account!.id);
  res.json({ ok: true });
});

notificationsRouter.post('/mark-all-read', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE owner_id = ?`).run(req.account!.id);
  res.json({ ok: true });
});

notificationsRouter.patch('/preferences', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE accounts SET notification_prefs_json = ?, updated_at = ? WHERE id = ?`).run(
    JSON.stringify(req.body || {}),
    new Date().toISOString(),
    req.account!.id
  );
  res.json({ ok: true });
});

notificationsRouter.delete('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`DELETE FROM notifications WHERE id = ? AND owner_id = ?`).run(String(req.params.id), req.account!.id);
  res.json({ ok: true });
});
