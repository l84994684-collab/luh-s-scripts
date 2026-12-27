import { Router } from 'express';
import { getDb } from '../db.js';
import { generateId, generateLicenseKey } from '../crypto.js';
import { getAccountPlan, getAccountUsage } from '../helpers.js';
import { rateLimit, requireApiKey, type AuthenticatedRequest } from '../middleware.js';

// Documented Developer REST API (/api/v1/*)
export const v1Router = Router();
v1Router.use(rateLimit(120, 'v1'));

v1Router.get('/account', requireApiKey('read'), (req: AuthenticatedRequest, res) => {
  res.json({
    request_id: req.requestId,
    data: {
      account: { id: req.account!.id, username: req.account!.username, email: req.account!.email, role: req.account!.role },
      plan: getAccountPlan(req.account!.id),
      usage: getAccountUsage(req.account!.id),
    },
  });
});

v1Router.get('/projects', requireApiKey('read'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const projects = db.prepare(`SELECT id, name, slug, description, category, visibility, status, created_at, updated_at FROM projects WHERE owner_id = ? AND deleted_at IS NULL ORDER BY created_at DESC`).all(req.account!.id);
  res.json({ request_id: req.requestId, data: projects, count: projects.length });
});

v1Router.get('/projects/:id', requireApiKey('read'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const project = db.prepare(`SELECT id, name, slug, description, category, visibility, status, created_at, updated_at FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(String(req.params.id), req.account!.id);
  if (!project) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found.', requestId: req.requestId } });
  res.json({ request_id: req.requestId, data: project });
});

v1Router.get('/scripts', requireApiKey('read'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const scripts = db.prepare(`SELECT id, project_id, name, description, current_version, script_type, visibility, status, kill_switch, execution_count, updated_at FROM scripts WHERE owner_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC`).all(req.account!.id);
  res.json({ request_id: req.requestId, data: scripts, count: scripts.length });
});

v1Router.get('/licenses', requireApiKey('licenses'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '25'), 10) || 25));
  const offset = (page - 1) * limit;
  const rows = db.prepare(`SELECT id, project_id, license_key, user_id, discord_id, username, license_type, status, max_devices, execution_count, reset_count, expires_at, created_at FROM licenses WHERE owner_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(req.account!.id, limit, offset);
  const total = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ?`).get(req.account!.id) as { c: number }).c;
  res.json({ request_id: req.requestId, data: rows, pagination: { page, limit, total } });
});

v1Router.post('/licenses', requireApiKey('licenses'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const projectId = String(req.body?.project_id || '');
  const proj = db.prepare(`SELECT id FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(projectId, req.account!.id);
  if (!proj) return res.status(404).json({ error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.', requestId: req.requestId } });

  const id = generateId('lic');
  const key = generateLicenseKey('KW');
  const now = new Date().toISOString();
  const type = String(req.body?.license_type || 'temporary');
  const days = Number(req.body?.duration_days ?? 30);
  const expiresAt = type === 'permanent' ? null : new Date(Date.now() + days * 86400_000).toISOString();

  db.prepare(`
    INSERT INTO licenses (id, owner_id, project_id, license_key, user_id, discord_id, username, license_type, status, max_devices, note, expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unclaimed', ?, ?, ?, ?, ?)
  `).run(id, req.account!.id, projectId, key, generateId('usr'), String(req.body?.discord_id || ''), String(req.body?.username || ''), type, Number(req.body?.max_devices || 1), String(req.body?.note || 'Created via API'), expiresAt, now, now);

  res.status(201).json({ request_id: req.requestId, data: { id, project_id: projectId, license_key: key, status: 'unclaimed', expires_at: expiresAt } });
});

v1Router.post('/licenses/:id/reset-hwid', requireApiKey('licenses'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const lic = db.prepare(`SELECT id FROM licenses WHERE id = ? AND owner_id = ?`).get(String(req.params.id), req.account!.id);
  if (!lic) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'License not found.', requestId: req.requestId } });
  const now = new Date().toISOString();
  db.prepare(`UPDATE device_associations SET status = 'revoked', revoked_at = ? WHERE license_id = ? AND status = 'active'`).run(now, String(req.params.id));
  db.prepare(`UPDATE licenses SET reset_count = reset_count + 1, last_reset_at = ?, updated_at = ? WHERE id = ?`).run(now, now, String(req.params.id));
  res.json({ request_id: req.requestId, ok: true });
});

v1Router.get('/analytics', requireApiKey('analytics'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const totalExecs = (db.prepare(`SELECT COUNT(*) as c FROM execution_logs WHERE owner_id = ?`).get(req.account!.id) as { c: number }).c;
  const activeLicenses = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ? AND status = 'active'`).get(req.account!.id) as { c: number }).c;
  const totalApi = (db.prepare(`SELECT COUNT(*) as c FROM api_requests WHERE owner_id = ?`).get(req.account!.id) as { c: number }).c;
  res.json({ request_id: req.requestId, data: { total_executions: totalExecs, active_licenses: activeLicenses, total_api_requests: totalApi } });
});

v1Router.get('/webhooks', requireApiKey('read'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const hooks = db.prepare(`SELECT id, name, url, events_json, enabled, created_at FROM webhooks WHERE owner_id = ?`).all(req.account!.id);
  res.json({ request_id: req.requestId, data: hooks });
});
