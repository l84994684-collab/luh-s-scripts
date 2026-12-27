import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { generateId, generateInviteCode } from '../crypto.js';
import { getPlatformSetting, logAudit, safeCsvCell } from '../helpers.js';
import { handleZodError, requireAdmin, type AuthenticatedRequest } from '../middleware.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

adminRouter.get('/overview', (_req, res) => {
  const db = getDb();
  const totalDevelopers = (db.prepare(`SELECT COUNT(*) as c FROM accounts WHERE deleted_at IS NULL`).get() as { c: number }).c;
  const activeSubscriptions = (db.prepare(`SELECT COUNT(*) as c FROM subscriptions WHERE status = 'active'`).get() as { c: number }).c;
  const revenueCents = (db.prepare(`SELECT COALESCE(SUM(amount_cents), 0) as s FROM billing_records WHERE status = 'paid'`).get() as { s: number }).s;
  const totalProjects = (db.prepare(`SELECT COUNT(*) as c FROM projects WHERE deleted_at IS NULL`).get() as { c: number }).c;
  const totalScripts = (db.prepare(`SELECT COUNT(*) as c FROM scripts WHERE deleted_at IS NULL`).get() as { c: number }).c;
  const totalLicenses = (db.prepare(`SELECT COUNT(*) as c FROM licenses`).get() as { c: number }).c;
  const apiRequests = (db.prepare(`SELECT COUNT(*) as c FROM api_requests`).get() as { c: number }).c;
  const openMessages = (db.prepare(`SELECT COUNT(*) as c FROM support_messages WHERE status = 'open'`).get() as { c: number }).c;

  const developers = db.prepare(`
    SELECT a.id, a.email, a.username, a.role, a.status, a.email_verified, a.created_at,
           p.name as plan_name, s.plan_id, s.status as sub_status,
           (SELECT COUNT(*) FROM projects pr WHERE pr.owner_id = a.id AND pr.deleted_at IS NULL) as projects_count,
           (SELECT COUNT(*) FROM licenses l WHERE l.owner_id = a.id) as licenses_count
    FROM accounts a
    LEFT JOIN subscriptions s ON s.account_id = a.id
    LEFT JOIN plans p ON p.id = s.plan_id
    WHERE a.deleted_at IS NULL
    ORDER BY a.created_at DESC
  `).all();

  const plans = (db.prepare(`SELECT * FROM plans ORDER BY sort_order ASC`).all() as Array<Record<string, any>>).map((p) => ({
    ...p,
    features: JSON.parse(p.features_json || '[]'),
  }));

  const invitations = db.prepare(`
    SELECT i.*, a.username as created_by_name,
      (SELECT GROUP_CONCAT(ac.username, ', ') FROM invitation_redemptions ir JOIN accounts ac ON ac.id = ir.account_id WHERE ir.invitation_id = i.id) as redeemed_by
    FROM invitations i JOIN accounts a ON a.id = i.created_by
    ORDER BY i.created_at DESC
  `).all();

  const announcements = db.prepare(`SELECT * FROM platform_announcements ORDER BY created_at DESC`).all();
  const auditLogs = db.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 60`).all();
  const supportMessages = db.prepare(`SELECT * FROM support_messages ORDER BY created_at DESC LIMIT 30`).all();

  res.json({
    stats: {
      total_developers: totalDevelopers,
      active_subscriptions: activeSubscriptions,
      revenue_usd: Number((revenueCents / 100).toFixed(2)),
      total_projects: totalProjects,
      total_scripts: totalScripts,
      total_licenses: totalLicenses,
      api_requests: apiRequests,
      open_support_messages: openMessages,
    },
    settings: {
      registration_mode: getPlatformSetting('registration_mode', 'open'),
      maintenance_mode: getPlatformSetting('maintenance_mode', 'false') === 'true',
      platform_name: getPlatformSetting('platform_name', 'Keyward'),
    },
    developers,
    plans,
    invitations,
    announcements,
    audit_logs: auditLogs,
    support_messages: supportMessages,
  });
});

adminRouter.patch('/accounts/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const status = req.body?.status;
  const role = req.body?.role;
  const cur = db.prepare(`SELECT * FROM accounts WHERE id = ?`).get(String(req.params.id)) as Record<string, any> | undefined;
  if (!cur) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Account not found.' } });

  db.prepare(`UPDATE accounts SET status = ?, role = ?, updated_at = ? WHERE id = ?`).run(
    status ?? cur.status, role ?? cur.role, new Date().toISOString(), cur.id
  );
  logAudit({ ownerId: cur.id, actorId: req.account!.id, actorName: req.account!.username, action: 'admin.account_updated', targetType: 'account', targetId: cur.id, details: { status, role }, ipAddress: req.ip });
  res.json({ ok: true });
});

adminRouter.patch('/plans/:id', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(60).optional(),
      price_monthly_cents: z.number().int().min(0).optional(),
      price_yearly_cents: z.number().int().min(0).optional(),
      max_projects: z.number().int().min(1).optional(),
      max_scripts_per_project: z.number().int().min(1).optional(),
      max_active_licenses: z.number().int().min(1).optional(),
      max_api_requests_monthly: z.number().int().min(100).optional(),
      max_webhooks: z.number().int().min(0).optional(),
      allow_monetization: z.boolean().optional(),
      allow_advanced_analytics: z.boolean().optional(),
      allow_custom_branding: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const cur = db.prepare(`SELECT * FROM plans WHERE id = ?`).get(String(req.params.id)) as Record<string, any> | undefined;
    if (!cur) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Plan not found.' } });

    db.prepare(`
      UPDATE plans SET
        name = ?, price_monthly_cents = ?, price_yearly_cents = ?, max_projects = ?,
        max_scripts_per_project = ?, max_active_licenses = ?, max_api_requests_monthly = ?,
        max_webhooks = ?, allow_monetization = ?, allow_advanced_analytics = ?, allow_custom_branding = ?, updated_at = ?
      WHERE id = ?
    `).run(
      data.name ?? cur.name,
      data.price_monthly_cents ?? cur.price_monthly_cents,
      data.price_yearly_cents ?? cur.price_yearly_cents,
      data.max_projects ?? cur.max_projects,
      data.max_scripts_per_project ?? cur.max_scripts_per_project,
      data.max_active_licenses ?? cur.max_active_licenses,
      data.max_api_requests_monthly ?? cur.max_api_requests_monthly,
      data.max_webhooks ?? cur.max_webhooks,
      data.allow_monetization !== undefined ? (data.allow_monetization ? 1 : 0) : cur.allow_monetization,
      data.allow_advanced_analytics !== undefined ? (data.allow_advanced_analytics ? 1 : 0) : cur.allow_advanced_analytics,
      data.allow_custom_branding !== undefined ? (data.allow_custom_branding ? 1 : 0) : cur.allow_custom_branding,
      new Date().toISOString(),
      cur.id
    );
    logAudit({ actorId: req.account!.id, actorName: req.account!.username, action: 'admin.plan_updated', targetType: 'plan', targetId: cur.id, details: data, ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to update plan.' } });
    }
  }
});

adminRouter.post('/invitations', (req: AuthenticatedRequest, res) => {
  const count = Math.min(50, Math.max(1, Number(req.body?.count || 1)));
  const maxUses = Math.min(1000, Math.max(1, Number(req.body?.max_uses || 1)));
  const note = String(req.body?.note || '').slice(0, 120);
  const expiresDays = Number(req.body?.expires_days || 30);
  const expiresAt = expiresDays > 0 ? new Date(Date.now() + expiresDays * 86400_000).toISOString() : null;

  const db = getDb();
  const created: string[] = [];
  const stmt = db.prepare(`INSERT INTO invitations (id, code, created_by, max_uses, uses_count, expires_at, revoked, note, created_at) VALUES (?, ?, ?, ?, 0, ?, 0, ?, ?)`);
  for (let i = 0; i < count; i++) {
    const code = generateInviteCode();
    created.push(code);
    stmt.run(generateId('invc'), code, req.account!.id, maxUses, expiresAt, note, new Date().toISOString());
  }
  logAudit({ actorId: req.account!.id, actorName: req.account!.username, action: 'admin.invitations_created', targetType: 'invitation', targetId: 'batch', details: { count, maxUses }, ipAddress: req.ip });
  res.status(201).json({ codes: created });
});

adminRouter.patch('/invitations/:id/revoke', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE invitations SET revoked = 1 WHERE id = ?`).run(String(req.params.id));
  res.json({ ok: true });
});

adminRouter.get('/invitations/export', (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`SELECT code, max_uses, uses_count, revoked, expires_at, note, created_at FROM invitations ORDER BY created_at DESC`).all() as Array<Record<string, any>>;
  const headers = ['code', 'max_uses', 'uses_count', 'revoked', 'expires_at', 'note', 'created_at'];
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => safeCsvCell(r[h])).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="keyward-invitations.csv"');
  res.send(csv);
});

adminRouter.patch('/settings', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const now = new Date().toISOString();
  const allowed = ['registration_mode', 'maintenance_mode', 'platform_name'];
  for (const key of allowed) {
    if (req.body?.[key] !== undefined) {
      db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)`).run(key, String(req.body[key]), now);
    }
  }
  logAudit({ actorId: req.account!.id, actorName: req.account!.username, action: 'admin.settings_updated', targetType: 'system', targetId: 'settings', details: req.body, ipAddress: req.ip });
  res.json({ ok: true });
});

adminRouter.post('/announcements', (req: AuthenticatedRequest, res) => {
  const title = String(req.body?.title || '').trim();
  const message = String(req.body?.message || '').trim();
  const severity = String(req.body?.severity || 'info');
  if (!title || !message) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Title and message are required.' } });
  const db = getDb();
  const id = generateId('ann');
  db.prepare(`INSERT INTO platform_announcements (id, title, message, severity, is_active, created_by, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)`).run(
    id, title, message, severity, req.account!.id, new Date().toISOString()
  );
  res.status(201).json({ id, ok: true });
});

adminRouter.delete('/announcements/:id', (req, res) => {
  const db = getDb();
  db.prepare(`DELETE FROM platform_announcements WHERE id = ?`).run(String(req.params.id));
  res.json({ ok: true });
});
