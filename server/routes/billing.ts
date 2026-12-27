import { Router } from 'express';
import { getDb } from '../db.js';
import { generateId } from '../crypto.js';
import { getAccountUsage, logAudit, pushNotification } from '../helpers.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const billingRouter = Router();
billingRouter.use(requireAuth);

billingRouter.get('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const ownerId = req.account!.id;
  const subscription = db.prepare(`
    SELECT s.*, p.name as plan_name, p.slug as plan_slug, p.price_monthly_cents, p.price_yearly_cents,
           p.max_projects, p.max_scripts_per_project, p.max_active_licenses, p.max_api_requests_monthly,
           p.max_webhooks, p.allow_monetization, p.allow_advanced_analytics, p.allow_custom_branding
    FROM subscriptions s JOIN plans p ON p.id = s.plan_id
    WHERE s.account_id = ? LIMIT 1
  `).get(ownerId);
  const plans = (db.prepare(`SELECT * FROM plans WHERE is_active = 1 ORDER BY sort_order ASC`).all() as Array<Record<string, any>>).map((p) => ({
    ...p,
    features: JSON.parse(p.features_json || '[]'),
  }));
  const invoices = db.prepare(`SELECT * FROM billing_records WHERE account_id = ? ORDER BY created_at DESC LIMIT 30`).all(ownerId);
  const usage = getAccountUsage(ownerId);
  res.json({ subscription, plans, invoices, usage });
});

billingRouter.post('/change-plan', (req: AuthenticatedRequest, res) => {
  const planId = String(req.body?.plan_id || '');
  const cycle = req.body?.billing_cycle === 'yearly' ? 'yearly' : 'monthly';
  const db = getDb();
  const plan = db.prepare(`SELECT * FROM plans WHERE id = ? AND is_active = 1`).get(planId) as Record<string, any> | undefined;
  if (!plan) return res.status(404).json({ error: { code: 'PLAN_NOT_FOUND', message: 'Subscription plan not found.' } });

  const now = new Date();
  const periodEnd = new Date(now.getTime() + (cycle === 'yearly' ? 365 : 30) * 86400_000).toISOString();
  const amount = cycle === 'yearly' ? plan.price_yearly_cents : plan.price_monthly_cents;

  const existing = db.prepare(`SELECT id FROM subscriptions WHERE account_id = ?`).get(req.account!.id) as { id: string } | undefined;
  let subId = existing?.id || generateId('sub');

  if (existing) {
    db.prepare(`
      UPDATE subscriptions SET plan_id = ?, status = 'active', billing_cycle = ?, current_period_start = ?, current_period_end = ?, cancel_at_period_end = 0, updated_at = ?
      WHERE id = ?
    `).run(plan.id, cycle, now.toISOString(), periodEnd, now.toISOString(), existing.id);
  } else {
    db.prepare(`
      INSERT INTO subscriptions (id, account_id, plan_id, status, billing_cycle, current_period_start, current_period_end, cancel_at_period_end, created_at, updated_at)
      VALUES (?, ?, ?, 'active', ?, ?, ?, 0, ?, ?)
    `).run(subId, req.account!.id, plan.id, cycle, now.toISOString(), periodEnd, now.toISOString(), now.toISOString());
  }

  const invNum = `KW-INV-${now.getUTCFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
  db.prepare(`
    INSERT INTO billing_records (id, account_id, subscription_id, invoice_number, plan_name, amount_cents, currency, status, description, paid_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'USD', 'paid', ?, ?, ?)
  `).run(generateId('inv'), req.account!.id, subId, invNum, plan.name, amount, `${plan.name} (${cycle}) Subscription Change`, now.toISOString(), now.toISOString());

  pushNotification({ ownerId: req.account!.id, type: 'subscription', title: 'Plan Updated', message: `Your workspace is now on the ${plan.name} (${cycle}) plan.` });
  logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'billing.plan_changed', targetType: 'plan', targetId: plan.id, details: { plan: plan.name, cycle }, ipAddress: req.ip });
  res.json({ ok: true, plan_name: plan.name, billing_cycle: cycle, current_period_end: periodEnd });
});

billingRouter.post('/cancel', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE account_id = ?`).run(new Date().toISOString(), req.account!.id);
  pushNotification({ ownerId: req.account!.id, type: 'billing', title: 'Cancellation Scheduled', message: 'Your subscription will downgrade at the end of the current billing period.' });
  res.json({ ok: true });
});
