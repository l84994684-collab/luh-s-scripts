import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { generateId } from '../crypto.js';
import { dispatchWebhooks, getAccountPlan, logAudit, logSecurityEvent } from '../helpers.js';
import { handleZodError, requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const scriptsRouter = Router();
scriptsRouter.use(requireAuth);

const ALLOWED_EXTENSIONS = new Set(['lua', 'luau', 'txt', 'json', 'js', 'ts']);

scriptsRouter.get('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const projectId = req.query.project_id ? String(req.query.project_id) : null;
  let sql = `
    SELECT s.*, p.name as project_name,
      (SELECT COUNT(*) FROM script_versions v WHERE v.script_id = s.id) as versions_count,
      (SELECT file_size FROM script_versions v WHERE v.script_id = s.id ORDER BY v.created_at DESC LIMIT 1) as latest_file_size
    FROM scripts s
    JOIN projects p ON p.id = s.project_id
    WHERE s.owner_id = ? AND s.deleted_at IS NULL
  `;
  const params: any[] = [req.account!.id];
  if (projectId) {
    sql += ` AND s.project_id = ?`;
    params.push(projectId);
  }
  sql += ` ORDER BY s.updated_at DESC`;
  res.json({ scripts: db.prepare(sql).all(...params) });
});

scriptsRouter.get('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const script = db.prepare(`
    SELECT s.*, p.name as project_name FROM scripts s JOIN projects p ON p.id = s.project_id
    WHERE s.id = ? AND s.owner_id = ? AND s.deleted_at IS NULL
  `).get(String(req.params.id), req.account!.id);
  if (!script) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Script not found.' } });

  const versions = db.prepare(`SELECT * FROM script_versions WHERE script_id = ? ORDER BY created_at DESC`).all(String(req.params.id));
  res.json({ script, versions });
});

scriptsRouter.post('/', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      project_id: z.string().min(1),
      name: z.string().min(2).max(100),
      description: z.string().max(400).optional().default(''),
      icon: z.string().max(40).optional().default('code'),
      version: z.string().min(1).max(30).default('1.0.0'),
      script_type: z.enum(['lua', 'luau', 'txt', 'json', 'js', 'ts']).default('luau'),
      visibility: z.enum(['licensed', 'public', 'private']).default('licensed'),
      access_requirements: z.string().max(120).optional().default('active_license'),
      content: z.string().min(1).max(2_000_000),
      filename: z.string().max(120).optional(),
      changelog: z.string().max(500).optional().default('Initial release'),
      setting_ffa: z.boolean().optional().default(false),
      setting_silent_mode: z.boolean().optional().default(false),
      setting_heartbeat: z.boolean().optional().default(true),
      setting_lightning_mode: z.boolean().optional().default(false),
      setting_prefer_v4_loader: z.boolean().optional().default(true),
    });
    const data = schema.parse(req.body);
    const db = getDb();

    const project = db.prepare(`SELECT id FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(data.project_id, req.account!.id);
    if (!project) return res.status(404).json({ error: { code: 'PROJECT_NOT_FOUND', message: 'Selected project not found.' } });

    const plan = getAccountPlan(req.account!.id);
    const curCount = (db.prepare(`SELECT COUNT(*) as c FROM scripts WHERE project_id = ? AND deleted_at IS NULL`).get(data.project_id) as { c: number }).c;
    if (curCount >= plan.max_scripts_per_project) {
      return res.status(403).json({
        error: { code: 'PLAN_LIMIT_REACHED', message: `Your ${plan.name} plan allows up to ${plan.max_scripts_per_project} scripts per project.` },
      });
    }

    const id = generateId('scr');
    const verId = generateId('ver');
    const now = new Date().toISOString();
    const fname = data.filename || `${data.name.replace(/[^a-zA-Z0-9._-]/g, '_')}.${data.script_type}`;
    const ext = fname.split('.').pop()?.toLowerCase() || data.script_type;
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return res.status(400).json({ error: { code: 'INVALID_FILE_TYPE', message: `Unsupported script extension: .${ext}` } });
    }

    db.prepare(`
      INSERT INTO scripts (
        id, project_id, owner_id, name, description, icon, current_version, script_type,
        visibility, access_requirements, status, kill_switch, setting_ffa, setting_silent_mode,
        setting_heartbeat, setting_lightning_mode, setting_prefer_v4_loader, execution_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      id, data.project_id, req.account!.id, data.name, data.description, data.icon, data.version,
      data.script_type, data.visibility, data.access_requirements,
      data.setting_ffa ? 1 : 0, data.setting_silent_mode ? 1 : 0, data.setting_heartbeat ? 1 : 0,
      data.setting_lightning_mode ? 1 : 0, data.setting_prefer_v4_loader ? 1 : 0, now, now
    );

    db.prepare(`
      INSERT INTO script_versions (id, script_id, version, filename, content, file_size, changelog, dev_notes, status, author_id, author_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, '', 'published', ?, ?, ?)
    `).run(verId, id, data.version, fname, data.content, Buffer.byteLength(data.content, 'utf8'), data.changelog, req.account!.id, req.account!.username, now);

    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'script.created', targetType: 'script', targetId: id, details: { name: data.name, version: data.version }, ipAddress: req.ip });
    dispatchWebhooks(req.account!.id, 'script.created', { script_id: id, name: data.name, version: data.version }, data.project_id).catch(() => {});

    res.status(201).json({ script: db.prepare(`SELECT * FROM scripts WHERE id = ?`).get(id) });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to create script.' } });
    }
  }
});

scriptsRouter.patch('/:id', (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const cur = db.prepare(`SELECT * FROM scripts WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(String(req.params.id), req.account!.id) as Record<string, any> | undefined;
    if (!cur) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Script not found.' } });

    const schema = z.object({
      name: z.string().min(2).max(100).optional(),
      description: z.string().max(400).optional(),
      visibility: z.enum(['licensed', 'public', 'private']).optional(),
      status: z.enum(['active', 'disabled', 'paused', 'archived']).optional(),
      kill_switch: z.boolean().optional(),
      setting_ffa: z.boolean().optional(),
      setting_silent_mode: z.boolean().optional(),
      setting_heartbeat: z.boolean().optional(),
      setting_lightning_mode: z.boolean().optional(),
      setting_prefer_v4_loader: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE scripts SET
        name = ?, description = ?, visibility = ?, status = ?, kill_switch = ?,
        setting_ffa = ?, setting_silent_mode = ?, setting_heartbeat = ?,
        setting_lightning_mode = ?, setting_prefer_v4_loader = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(
      data.name ?? cur.name,
      data.description ?? cur.description,
      data.visibility ?? cur.visibility,
      data.status ?? cur.status,
      data.kill_switch !== undefined ? (data.kill_switch ? 1 : 0) : cur.kill_switch,
      data.setting_ffa !== undefined ? (data.setting_ffa ? 1 : 0) : cur.setting_ffa,
      data.setting_silent_mode !== undefined ? (data.setting_silent_mode ? 1 : 0) : cur.setting_silent_mode,
      data.setting_heartbeat !== undefined ? (data.setting_heartbeat ? 1 : 0) : cur.setting_heartbeat,
      data.setting_lightning_mode !== undefined ? (data.setting_lightning_mode ? 1 : 0) : cur.setting_lightning_mode,
      data.setting_prefer_v4_loader !== undefined ? (data.setting_prefer_v4_loader ? 1 : 0) : cur.setting_prefer_v4_loader,
      now, String(req.params.id), req.account!.id
    );

    if (data.kill_switch === true && !cur.kill_switch) {
      logSecurityEvent({ ownerId: req.account!.id, severity: 'critical', category: 'script', title: 'Kill Switch Activated', description: `Immediate access suspension triggered for ${cur.name}.`, ipAddress: req.ip });
      dispatchWebhooks(req.account!.id, 'script.disabled', { script_id: cur.id, name: cur.name, kill_switch: true }, cur.project_id).catch(() => {});
    }
    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'script.updated', targetType: 'script', targetId: String(req.params.id), details: data, ipAddress: req.ip });
    res.json({ script: db.prepare(`SELECT * FROM scripts WHERE id = ?`).get(String(req.params.id)) });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to update script.' } });
    }
  }
});

// Publish new version
scriptsRouter.post('/:id/versions', (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const cur = db.prepare(`SELECT * FROM scripts WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(String(req.params.id), req.account!.id) as Record<string, any> | undefined;
    if (!cur) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Script not found.' } });

    const schema = z.object({
      version: z.string().min(1).max(30),
      filename: z.string().max(120).optional(),
      content: z.string().min(1).max(2_000_000),
      changelog: z.string().max(500).optional().default(''),
      dev_notes: z.string().max(500).optional().default(''),
    });
    const data = schema.parse(req.body);
    const id = generateId('ver');
    const now = new Date().toISOString();
    const fname = data.filename || `${cur.name}_${data.version}.${cur.script_type}`;

    db.prepare(`
      INSERT INTO script_versions (id, script_id, version, filename, content, file_size, changelog, dev_notes, status, author_id, author_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?)
    `).run(id, cur.id, data.version, fname, data.content, Buffer.byteLength(data.content, 'utf8'), data.changelog, data.dev_notes, req.account!.id, req.account!.username, now);

    db.prepare(`UPDATE scripts SET current_version = ?, updated_at = ? WHERE id = ?`).run(data.version, now, cur.id);
    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'script.version_published', targetType: 'script', targetId: cur.id, details: { version: data.version }, ipAddress: req.ip });
    dispatchWebhooks(req.account!.id, 'script.updated', { script_id: cur.id, name: cur.name, version: data.version, changelog: data.changelog }, cur.project_id).catch(() => {});

    res.status(201).json({ version: db.prepare(`SELECT * FROM script_versions WHERE id = ?`).get(id) });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to publish version.' } });
    }
  }
});

// Restore an earlier version
scriptsRouter.post('/:id/versions/:verId/restore', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const script = db.prepare(`SELECT * FROM scripts WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(String(req.params.id), req.account!.id) as Record<string, any> | undefined;
  if (!script) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Script not found.' } });
  const ver = db.prepare(`SELECT * FROM script_versions WHERE id = ? AND script_id = ?`).get(String(req.params.verId), script.id) as Record<string, any> | undefined;
  if (!ver) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Version not found.' } });

  const now = new Date().toISOString();
  db.prepare(`UPDATE scripts SET current_version = ?, updated_at = ? WHERE id = ?`).run(ver.version, now, script.id);
  logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'script.version_restored', targetType: 'script', targetId: script.id, details: { version: ver.version }, ipAddress: req.ip });
  res.json({ ok: true, current_version: ver.version });
});

scriptsRouter.delete('/:id/versions/:verId', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const script = db.prepare(`SELECT id FROM scripts WHERE id = ? AND owner_id = ?`).get(String(req.params.id), req.account!.id);
  if (!script) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Script not found.' } });
  db.prepare(`DELETE FROM script_versions WHERE id = ? AND script_id = ?`).run(String(req.params.verId), String(req.params.id));
  res.json({ ok: true });
});

scriptsRouter.delete('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const now = new Date().toISOString();
  const r = db.prepare(`UPDATE scripts SET deleted_at = ?, status = 'archived', updated_at = ? WHERE id = ? AND owner_id = ?`).run(now, now, String(req.params.id), req.account!.id);
  if (r.changes === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Script not found.' } });
  logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'script.deleted', targetType: 'script', targetId: String(req.params.id), ipAddress: req.ip });
  res.json({ ok: true });
});
