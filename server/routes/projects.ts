import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { generateId } from '../crypto.js';
import { getAccountPlan, getAccountUsage, logAudit } from '../helpers.js';
import { handleZodError, requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const projectsRouter = Router();
projectsRouter.use(requireAuth);

const projectSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(400).optional().default(''),
  icon: z.string().max(40).optional().default('layers'),
  category: z.string().max(60).optional().default('Software'),
  logs_webhook: z.string().max(300).optional().default(''),
  alerts_webhook: z.string().max(300).optional().default(''),
  hwid_reset_enabled: z.boolean().optional().default(true),
  hwid_reset_cooldown_hours: z.number().int().min(0).max(720).optional().default(24),
  default_license_duration_days: z.number().int().min(1).max(3650).optional().default(30),
  default_user_role: z.string().max(40).optional().default('buyer'),
  visibility: z.enum(['private', 'public', 'unlisted']).optional().default('private'),
  status: z.enum(['active', 'disabled', 'archived']).optional().default('active'),
});

projectsRouter.get('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT p.*,
      (SELECT COUNT(*) FROM scripts s WHERE s.project_id = p.id AND s.deleted_at IS NULL) as scripts_count,
      (SELECT COUNT(*) FROM licenses l WHERE l.project_id = p.id) as total_users,
      (SELECT COUNT(*) FROM licenses l WHERE l.project_id = p.id AND l.status = 'active') as active_users,
      (SELECT COUNT(*) FROM licenses l WHERE l.project_id = p.id AND l.status = 'banned') as banned_users,
      (SELECT COUNT(*) FROM execution_logs e WHERE e.project_id = p.id) as total_executions
    FROM projects p
    WHERE p.owner_id = ? AND p.deleted_at IS NULL
    ORDER BY p.created_at DESC
  `).all(req.account!.id);
  res.json({ projects: rows });
});

projectsRouter.get('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const proj = db.prepare(`SELECT * FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(String(req.params.id), req.account!.id);
  if (!proj) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found.' } });

  const stats = db.prepare(`
    SELECT
      COUNT(*) as total_users,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_users,
      SUM(CASE WHEN status = 'banned' THEN 1 ELSE 0 END) as banned_users,
      SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) as expired_users,
      SUM(CASE WHEN status = 'unclaimed' THEN 1 ELSE 0 END) as unclaimed_users
    FROM licenses WHERE project_id = ? AND owner_id = ?
  `).get(String(req.params.id), req.account!.id) as Record<string, number>;

  const scriptsCount = (db.prepare(`SELECT COUNT(*) as c FROM scripts WHERE project_id = ? AND deleted_at IS NULL`).get(String(req.params.id)) as { c: number }).c;
  const totalExecs = (db.prepare(`SELECT COUNT(*) as c FROM execution_logs WHERE project_id = ?`).get(String(req.params.id)) as { c: number }).c;
  const recentEvents = db.prepare(`SELECT * FROM audit_logs WHERE owner_id = ? AND (target_id = ? OR target_type = 'license') ORDER BY created_at DESC LIMIT 10`).all(req.account!.id, String(req.params.id));

  res.json({ project: proj, stats: { ...stats, total_scripts: scriptsCount, total_executions: totalExecs }, recent_events: recentEvents });
});

projectsRouter.post('/', (req: AuthenticatedRequest, res) => {
  try {
    const plan = getAccountPlan(req.account!.id);
    const usage = getAccountUsage(req.account!.id);
    if (usage.projects >= plan.max_projects) {
      return res.status(403).json({
        error: {
          code: 'PLAN_LIMIT_REACHED',
          message: `Your ${plan.name} plan allows up to ${plan.max_projects} project(s). Upgrade to create more.`,
        },
      });
    }

    const data = projectSchema.parse(req.body);
    const id = generateId('proj');
    const slug = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id;
    const now = new Date().toISOString();
    const db = getDb();

    db.prepare(`
      INSERT INTO projects (
        id, owner_id, name, slug, description, icon, category,
        logs_webhook, alerts_webhook, hwid_reset_enabled, hwid_reset_cooldown_hours,
        default_license_duration_days, default_user_role, visibility, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, req.account!.id, data.name, slug, data.description, data.icon, data.category,
      data.logs_webhook, data.alerts_webhook, data.hwid_reset_enabled ? 1 : 0,
      data.hwid_reset_cooldown_hours, data.default_license_duration_days,
      data.default_user_role, data.visibility, data.status, now, now
    );

    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'project.created', targetType: 'project', targetId: id, details: { name: data.name }, ipAddress: req.ip });
    const created = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(id);
    res.status(201).json({ project: created });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to create project.' } });
    }
  }
});

projectsRouter.patch('/:id', (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const cur = db.prepare(`SELECT * FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(String(req.params.id), req.account!.id) as Record<string, any> | undefined;
    if (!cur) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found.' } });

    const data = projectSchema.partial().parse(req.body);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE projects SET
        name = ?, description = ?, icon = ?, category = ?, logs_webhook = ?, alerts_webhook = ?,
        hwid_reset_enabled = ?, hwid_reset_cooldown_hours = ?, default_license_duration_days = ?,
        default_user_role = ?, visibility = ?, status = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(
      data.name ?? cur.name,
      data.description ?? cur.description,
      data.icon ?? cur.icon,
      data.category ?? cur.category,
      data.logs_webhook ?? cur.logs_webhook,
      data.alerts_webhook ?? cur.alerts_webhook,
      data.hwid_reset_enabled !== undefined ? (data.hwid_reset_enabled ? 1 : 0) : cur.hwid_reset_enabled,
      data.hwid_reset_cooldown_hours ?? cur.hwid_reset_cooldown_hours,
      data.default_license_duration_days ?? cur.default_license_duration_days,
      data.default_user_role ?? cur.default_user_role,
      data.visibility ?? cur.visibility,
      data.status ?? cur.status,
      now, String(req.params.id), req.account!.id
    );

    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'project.updated', targetType: 'project', targetId: String(req.params.id), details: data, ipAddress: req.ip });
    res.json({ project: db.prepare(`SELECT * FROM projects WHERE id = ?`).get(String(req.params.id)) });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to update project.' } });
    }
  }
});

projectsRouter.delete('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const cur = db.prepare(`SELECT name FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(String(req.params.id), req.account!.id) as { name: string } | undefined;
  if (!cur) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found.' } });
  const now = new Date().toISOString();
  db.prepare(`UPDATE projects SET deleted_at = ?, status = 'archived', updated_at = ? WHERE id = ? AND owner_id = ?`).run(now, now, String(req.params.id), req.account!.id);
  logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'project.deleted', targetType: 'project', targetId: String(req.params.id), details: { name: cur.name }, ipAddress: req.ip });
  res.json({ ok: true });
});
