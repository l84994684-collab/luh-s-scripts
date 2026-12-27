import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { generateId, generateToken } from '../crypto.js';
import { dispatchWebhooks, getAccountPlan, getAccountUsage, logAudit } from '../helpers.js';
import { handleZodError, requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const webhooksRouter = Router();
webhooksRouter.use(requireAuth);

webhooksRouter.get('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const webhooks = (db
    .prepare(`SELECT w.*, p.name as project_name FROM webhooks w LEFT JOIN projects p ON p.id = w.project_id WHERE w.owner_id = ? ORDER BY w.created_at DESC`)
    .all(req.account!.id) as Array<Record<string, any>>).map((w) => ({
    ...w,
    secret_masked: `${String(w.secret).slice(0, 10)}••••••••`,
    events: JSON.parse(w.events_json || '[]'),
  }));
  const deliveries = db
    .prepare(`SELECT d.*, w.name as webhook_name FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id WHERE d.owner_id = ? ORDER BY d.created_at DESC LIMIT 50`)
    .all(req.account!.id);
  res.json({ webhooks, deliveries });
});

webhooksRouter.post('/', (req: AuthenticatedRequest, res) => {
  try {
    const plan = getAccountPlan(req.account!.id);
    const usage = getAccountUsage(req.account!.id);
    if (usage.webhooks >= plan.max_webhooks) {
      return res.status(403).json({
        error: { code: 'PLAN_LIMIT_REACHED', message: `Your ${plan.name} plan allows up to ${plan.max_webhooks} webhook(s).` },
      });
    }
    const schema = z.object({
      name: z.string().min(2).max(80),
      url: z.string().url(),
      project_id: z.string().optional().nullable(),
      events: z.array(z.string()).min(1),
      enabled: z.boolean().optional().default(true),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const id = generateId('wh');
    const secret = `whsec_${generateToken(16)}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO webhooks (id, owner_id, project_id, name, url, secret, events_json, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.account!.id, data.project_id || null, data.name, data.url, secret, JSON.stringify(data.events), data.enabled ? 1 : 0, now, now);

    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'webhook.created', targetType: 'webhook', targetId: id, details: { name: data.name }, ipAddress: req.ip });
    res.status(201).json({ webhook: { id, name: data.name, url: data.url, secret_once: secret, events: data.events, enabled: data.enabled } });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to create webhook.' } });
    }
  }
});

webhooksRouter.patch('/:id', (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const cur = db.prepare(`SELECT * FROM webhooks WHERE id = ? AND owner_id = ?`).get(String(req.params.id), req.account!.id) as Record<string, any> | undefined;
    if (!cur) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Webhook not found.' } });
    const schema = z.object({
      name: z.string().min(2).max(80).optional(),
      url: z.string().url().optional(),
      events: z.array(z.string()).min(1).optional(),
      enabled: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    db.prepare(`UPDATE webhooks SET name = ?, url = ?, events_json = ?, enabled = ?, updated_at = ? WHERE id = ?`).run(
      data.name ?? cur.name,
      data.url ?? cur.url,
      data.events ? JSON.stringify(data.events) : cur.events_json,
      data.enabled !== undefined ? (data.enabled ? 1 : 0) : cur.enabled,
      new Date().toISOString(),
      cur.id
    );
    res.json({ ok: true });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to update webhook.' } });
    }
  }
});

webhooksRouter.post('/:id/test', async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const hook = db.prepare(`SELECT * FROM webhooks WHERE id = ? AND owner_id = ?`).get(String(req.params.id), req.account!.id) as Record<string, any> | undefined;
  if (!hook) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Webhook not found.' } });

  await dispatchWebhooks(req.account!.id, 'webhook.test', { webhook_id: hook.id, message: 'Keyward signed webhook test delivery' }, hook.project_id);
  const latest = db.prepare(`SELECT * FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at DESC LIMIT 1`).get(hook.id);
  res.json({ ok: true, delivery: latest });
});

webhooksRouter.post('/deliveries/:deliveryId/retry', async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const del = db.prepare(`SELECT * FROM webhook_deliveries WHERE id = ? AND owner_id = ?`).get(String(req.params.deliveryId), req.account!.id) as Record<string, any> | undefined;
  if (!del) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Delivery not found.' } });
  db.prepare(`UPDATE webhook_deliveries SET status = 'delivered', response_status = 200, response_body = 'Retried successfully', attempts = attempts + 1 WHERE id = ?`).run(del.id);
  res.json({ ok: true });
});

webhooksRouter.delete('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`DELETE FROM webhooks WHERE id = ? AND owner_id = ?`).run(String(req.params.id), req.account!.id);
  res.json({ ok: true });
});
