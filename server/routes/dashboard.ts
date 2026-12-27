import { Router } from 'express';
import { getDb } from '../db.js';
import { getAccountPlan, getAccountUsage } from '../helpers.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

dashboardRouter.get('/summary', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const ownerId = req.account!.id;
  const range = String(req.query.range || '30d');
  const daysMap: Record<string, number> = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 };
  const days = daysMap[range] || 30;
  const customFrom = req.query.from ? String(req.query.from) : null;
  const customTo = req.query.to ? String(req.query.to) : null;

  const sinceIso = customFrom
    ? new Date(customFrom).toISOString()
    : new Date(Date.now() - days * 86400_000).toISOString();
  const untilIso = customTo ? new Date(customTo).toISOString() : new Date().toISOString();

  const totalProjects = (db.prepare(`SELECT COUNT(*) as c FROM projects WHERE owner_id = ? AND deleted_at IS NULL`).get(ownerId) as { c: number }).c;
  const totalScripts = (db.prepare(`SELECT COUNT(*) as c FROM scripts WHERE owner_id = ? AND deleted_at IS NULL`).get(ownerId) as { c: number }).c;

  const licStats = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'active' AND (expires_at IS NULL OR expires_at >= ?) THEN 1 ELSE 0 END) as active,
      SUM(CASE WHEN status = 'unclaimed' THEN 1 ELSE 0 END) as unclaimed,
      SUM(CASE WHEN status = 'expired' OR (status = 'active' AND expires_at IS NOT NULL AND expires_at < ?) THEN 1 ELSE 0 END) as expired,
      SUM(CASE WHEN status = 'banned' THEN 1 ELSE 0 END) as banned,
      SUM(CASE WHEN status = 'revoked' THEN 1 ELSE 0 END) as revoked,
      SUM(CASE WHEN status = 'reset' THEN 1 ELSE 0 END) as reset
    FROM licenses WHERE owner_id = ?
  `).get(new Date().toISOString(), new Date().toISOString(), ownerId) as Record<string, number>;

  const execStats = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
      SUM(CASE WHEN status != 'success' THEN 1 ELSE 0 END) as failed
    FROM execution_logs WHERE owner_id = ? AND created_at BETWEEN ? AND ?
  `).get(ownerId, sinceIso, untilIso) as Record<string, number>;

  const apiTotal = (db.prepare(`SELECT COUNT(*) as c FROM api_requests WHERE owner_id = ? AND created_at BETWEEN ? AND ?`).get(ownerId, sinceIso, untilIso) as { c: number }).c;
  const apiErrors = (db.prepare(`SELECT COUNT(*) as c FROM api_requests WHERE owner_id = ? AND status_code >= 400 AND created_at BETWEEN ? AND ?`).get(ownerId, sinceIso, untilIso) as { c: number }).c;

  // Time-series chart bucketed by day (or hour for 24h)
  const bucketExpr = days === 1 ? `strftime('%Y-%m-%d %H:00', created_at)` : `strftime('%Y-%m-%d', created_at)`;
  const execSeries = db.prepare(`
    SELECT ${bucketExpr} as bucket,
           COUNT(*) as total,
           SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
           SUM(CASE WHEN status != 'success' THEN 1 ELSE 0 END) as failed
    FROM execution_logs
    WHERE owner_id = ? AND created_at BETWEEN ? AND ?
    GROUP BY bucket
    ORDER BY bucket ASC
  `).all(ownerId, sinceIso, untilIso);

  const recentActivity = db.prepare(`
    SELECT id, actor_name, action, target_type, target_id, created_at
    FROM audit_logs WHERE owner_id = ? ORDER BY created_at DESC LIMIT 8
  `).all(ownerId);

  const recentRedemptions = db.prepare(`
    SELECT l.id, l.username, l.discord_id, l.license_type, l.redeemed_at, p.name as project_name
    FROM licenses l JOIN projects p ON p.id = l.project_id
    WHERE l.owner_id = ? AND l.redeemed_at IS NOT NULL
    ORDER BY l.redeemed_at DESC LIMIT 6
  `).all(ownerId);

  const recentResets = db.prepare(`
    SELECT r.id, r.reset_type, r.reason, r.status, r.created_at, l.username, l.license_key
    FROM device_reset_requests r JOIN licenses l ON l.id = r.license_id
    WHERE r.owner_id = ? ORDER BY r.created_at DESC LIMIT 5
  `).all(ownerId);

  const recentSecurity = db.prepare(`
    SELECT id, severity, category, title, description, resolved, created_at
    FROM security_events WHERE owner_id = ? ORDER BY created_at DESC LIMIT 5
  `).all(ownerId);

  const recentNotifications = db.prepare(`
    SELECT id, type, title, message, is_read, created_at
    FROM notifications WHERE owner_id = ? ORDER BY created_at DESC LIMIT 5
  `).all(ownerId);

  const announcements = db.prepare(`
    SELECT id, title, message, severity, created_at
    FROM platform_announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 2
  `).all();

  const plan = getAccountPlan(ownerId);
  const usage = getAccountUsage(ownerId);

  res.json({
    range,
    kpis: {
      total_projects: totalProjects,
      total_scripts: totalScripts,
      total_users: licStats.total || 0,
      active_licenses: licStats.active || 0,
      inactive_licenses: (licStats.unclaimed || 0) + (licStats.reset || 0),
      expired_licenses: licStats.expired || 0,
      banned_licenses: licStats.banned || 0,
      revoked_licenses: licStats.revoked || 0,
      total_executions: execStats.total || 0,
      successful_executions: execStats.success || 0,
      failed_executions: execStats.failed || 0,
      api_requests: apiTotal,
      api_errors: apiErrors,
    },
    chart: execSeries,
    recent_activity: recentActivity,
    recent_redemptions: recentRedemptions,
    recent_resets: recentResets,
    recent_security: recentSecurity,
    recent_notifications: recentNotifications,
    announcements,
    plan,
    usage,
  });
});
