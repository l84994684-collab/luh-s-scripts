import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { generateId } from '../crypto.js';
import { getAccountPlan, logAudit } from '../helpers.js';
import { handleZodError, requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const monetizationRouter = Router();
monetizationRouter.use(requireAuth);

monetizationRouter.get('/campaigns', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const campaigns = db.prepare(`
    SELECT c.*, p.name as project_name
    FROM reward_campaigns c JOIN projects p ON p.id = c.project_id
    WHERE c.owner_id = ?
    ORDER BY c.created_at DESC
  `).all(req.account!.id);
  const sessions = db.prepare(`
    SELECT s.*, c.name as campaign_name
    FROM reward_sessions s JOIN reward_campaigns c ON c.id = s.campaign_id
    WHERE s.owner_id = ?
    ORDER BY s.created_at DESC LIMIT 30
  `).all(req.account!.id);
  const plan = getAccountPlan(req.account!.id);
  res.json({ campaigns, sessions, allowed: !!plan.allow_monetization });
});

monetizationRouter.post('/campaigns', (req: AuthenticatedRequest, res) => {
  try {
    const plan = getAccountPlan(req.account!.id);
    if (!plan.allow_monetization) {
      return res.status(403).json({
        error: { code: 'PLAN_UPGRADE_REQUIRED', message: 'Monetization and reward campaigns require Premium, Pro, or Enterprise.' },
      });
    }
    const schema = z.object({
      project_id: z.string().min(1),
      name: z.string().min(2).max(100),
      reward_type: z.enum(['temporary_license', 'additional_time', 'promotional_access', 'trial_access']).default('temporary_license'),
      reward_duration_hours: z.number().int().min(1).max(720).default(24),
      max_redemptions: z.number().int().min(1).max(100000).default(500),
      checkpoints_required: z.number().int().min(1).max(5).default(2),
      provider_name: z.string().min(2).max(80).default('Verified Partner Gateway'),
      cooldown_hours: z.number().int().min(0).max(168).default(12),
      expires_at: z.string().optional().nullable(),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const id = generateId('cmp');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO reward_campaigns (
        id, owner_id, project_id, name, reward_type, reward_duration_hours,
        max_redemptions, redemptions_count, checkpoints_required, provider_name,
        cooldown_hours, status, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'active', ?, ?, ?)
    `).run(
      id, req.account!.id, data.project_id, data.name, data.reward_type, data.reward_duration_hours,
      data.max_redemptions, data.checkpoints_required, data.provider_name, data.cooldown_hours,
      data.expires_at || null, now, now
    );
    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'campaign.created', targetType: 'campaign', targetId: id, ipAddress: req.ip });
    res.status(201).json({ campaign: db.prepare(`SELECT * FROM reward_campaigns WHERE id = ?`).get(id) });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to create campaign.' } });
    }
  }
});

monetizationRouter.patch('/campaigns/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const status = String(req.body?.status || 'active');
  if (!['active', 'paused', 'ended'].includes(status)) {
    return res.status(400).json({ error: { code: 'INVALID_STATUS', message: 'Invalid status.' } });
  }
  db.prepare(`UPDATE reward_campaigns SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ?`).run(status, new Date().toISOString(), String(req.params.id), req.account!.id);
  res.json({ ok: true });
});

monetizationRouter.delete('/campaigns/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`DELETE FROM reward_campaigns WHERE id = ? AND owner_id = ?`).run(String(req.params.id), req.account!.id);
  res.json({ ok: true });
});
