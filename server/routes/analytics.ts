import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);

analyticsRouter.get('/overview', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const ownerId = req.account!.id;
  const projectId = req.query.project_id ? String(req.query.project_id) : null;
  const days = Math.min(365, Math.max(1, parseInt(String(req.query.days || '30'), 10) || 30));
  const sinceIso = new Date(Date.now() - days * 86400_000).toISOString();

  const projFilter = projectId ? ` AND project_id = ?` : '';
  const execParams = projectId ? [ownerId, sinceIso, projectId] : [ownerId, sinceIso];

  const executionTimeline = db.prepare(`
    SELECT strftime('%Y-%m-%d', created_at) as date,
           COUNT(*) as total,
           SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
           SUM(CASE WHEN status != 'success' THEN 1 ELSE 0 END) as failed
    FROM execution_logs
    WHERE owner_id = ? AND created_at >= ?${projFilter}
    GROUP BY date ORDER BY date ASC
  `).all(...execParams);

  const licenseGrowth = db.prepare(`
    SELECT strftime('%Y-%m-%d', created_at) as date, COUNT(*) as created
    FROM licenses WHERE owner_id = ? AND created_at >= ?${projFilter}
    GROUP BY date ORDER BY date ASC
  `).all(...execParams);

  const redemptionTimeline = db.prepare(`
    SELECT strftime('%Y-%m-%d', redeemed_at) as date, COUNT(*) as redeemed
    FROM licenses WHERE owner_id = ? AND redeemed_at IS NOT NULL AND redeemed_at >= ?${projFilter}
    GROUP BY date ORDER BY date ASC
  `).all(...execParams);

  const apiUsage = db.prepare(`
    SELECT strftime('%Y-%m-%d', created_at) as date,
           COUNT(*) as requests,
           SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as errors
    FROM api_requests WHERE owner_id = ? AND created_at >= ?
    GROUP BY date ORDER BY date ASC
  `).all(ownerId, sinceIso);

  const webhookStats = db.prepare(`
    SELECT COUNT(*) as total,
           SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered,
           SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed
    FROM webhook_deliveries WHERE owner_id = ?
  `).get(ownerId) as Record<string, number>;

  const totalLic = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ?${projFilter}`).get(...(projectId ? [ownerId, projectId] : [ownerId])) as { c: number }).c;
  const redeemedLic = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ? AND redeemed_at IS NOT NULL${projFilter}`).get(...(projectId ? [ownerId, projectId] : [ownerId])) as { c: number }).c;
  const rewardRedemptions = (db.prepare(`SELECT COALESCE(SUM(redemptions_count), 0) as c FROM reward_campaigns WHERE owner_id = ?`).get(ownerId) as { c: number }).c;

  const statusBreakdown = db.prepare(`
    SELECT status, COUNT(*) as count FROM licenses WHERE owner_id = ?${projFilter} GROUP BY status
  `).all(...(projectId ? [ownerId, projectId] : [ownerId]));

  res.json({
    days,
    metrics: {
      redemption_rate: totalLic > 0 ? Number(((redeemedLic / totalLic) * 100).toFixed(1)) : 0,
      webhook_success_rate: webhookStats.total > 0 ? Number((((webhookStats.delivered || 0) / webhookStats.total) * 100).toFixed(1)) : 100,
      reward_redemptions: rewardRedemptions,
      total_webhooks_sent: webhookStats.total || 0,
    },
    execution_timeline: executionTimeline,
    license_growth: licenseGrowth,
    redemption_timeline: redemptionTimeline,
    api_usage: apiUsage,
    status_breakdown: statusBreakdown,
  });
});
