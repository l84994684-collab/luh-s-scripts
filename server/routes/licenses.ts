import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { generateId, generateLicenseKey } from '../crypto.js';
import { addLicenseEvent, computeLicenseStatus, dispatchWebhooks, getAccountPlan, getAccountUsage, logAudit, safeCsvCell } from '../helpers.js';
import { handleZodError, requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const licensesRouter = Router();
licensesRouter.use(requireAuth);

licensesRouter.get('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const ownerId = req.account!.id;
  const search = String(req.query.search || '').trim().toLowerCase();
  const status = String(req.query.status || '').trim();
  const projectId = String(req.query.project_id || '').trim();
  const licenseType = String(req.query.type || '').trim();
  const sortBy = String(req.query.sort || 'created_at');
  const order = String(req.query.order || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));
  const offset = (page - 1) * limit;

  const allowedSorts: Record<string, string> = {
    created_at: 'l.created_at',
    expires_at: 'l.expires_at',
    username: 'l.username',
    status: 'l.status',
    execution_count: 'l.execution_count',
    last_activity_at: 'l.last_activity_at',
  };
  const orderCol = allowedSorts[sortBy] || 'l.created_at';

  const where: string[] = ['l.owner_id = ?'];
  const params: any[] = [ownerId];

  if (projectId) {
    where.push('l.project_id = ?');
    params.push(projectId);
  }
  if (status) {
    where.push('l.status = ?');
    params.push(status);
  }
  if (licenseType) {
    where.push('l.license_type = ?');
    params.push(licenseType);
  }
  if (search) {
    where.push(
      `(LOWER(l.license_key) LIKE ? OR LOWER(l.username) LIKE ? OR LOWER(l.discord_id) LIKE ? OR LOWER(l.user_id) LIKE ? OR LOWER(l.note) LIKE ? OR LOWER(l.status) LIKE ? OR EXISTS (SELECT 1 FROM device_associations d WHERE d.license_id = l.id AND LOWER(d.device_token) LIKE ?))`
    );
    const pat = `%${search}%`;
    params.push(pat, pat, pat, pat, pat, pat, pat);
  }

  const whereSql = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) as c FROM licenses l WHERE ${whereSql}`).get(...params) as { c: number }).c;

  const rows = (db.prepare(`
    SELECT l.*, p.name as project_name,
      (SELECT COUNT(*) FROM device_associations d WHERE d.license_id = l.id AND d.status = 'active') as bound_devices
    FROM licenses l
    JOIN projects p ON p.id = l.project_id
    WHERE ${whereSql}
    ORDER BY ${orderCol} ${order}
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset) as Array<Record<string, any>>).map((r) => ({
    ...r,
    effective_status: computeLicenseStatus({ status: r.status, expires_at: r.expires_at }),
  }));

  res.json({ licenses: rows, pagination: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) } });
});

licensesRouter.get('/export', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const format = String(req.query.format || 'csv').toLowerCase();
  const projectId = req.query.project_id ? String(req.query.project_id) : null;
  let sql = `SELECT l.license_key, l.user_id, l.discord_id, l.username, l.license_type, l.status, l.max_devices, l.execution_count, l.reset_count, l.note, l.expires_at, l.created_at, p.name as project_name FROM licenses l JOIN projects p ON p.id = l.project_id WHERE l.owner_id = ?`;
  const params: any[] = [req.account!.id];
  if (projectId) {
    sql += ` AND l.project_id = ?`;
    params.push(projectId);
  }
  const rows = db.prepare(sql).all(...params) as Array<Record<string, any>>;

  if (format === 'txt') {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="keyward-licenses.txt"');
    return res.send(rows.map((r) => r.license_key).join('\n'));
  }
  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="keyward-licenses.json"');
    return res.send(JSON.stringify({ exported_at: new Date().toISOString(), count: rows.length, licenses: rows }, null, 2));
  }

  const headers = ['license_key', 'project_name', 'user_id', 'discord_id', 'username', 'license_type', 'status', 'max_devices', 'execution_count', 'reset_count', 'expires_at', 'note', 'created_at'];
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => safeCsvCell(r[h])).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="keyward-licenses.csv"');
  res.send(csv);
});

licensesRouter.post('/import', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      project_id: z.string().min(1),
      format: z.enum(['csv', 'json']),
      rows: z.array(z.record(z.any())).min(1).max(1000),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const proj = db.prepare(`SELECT id FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(data.project_id, req.account!.id);
    if (!proj) return res.status(404).json({ error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' } });

    const now = new Date().toISOString();
    let imported = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (let i = 0; i < data.rows.length; i++) {
      const r = data.rows[i];
      const key = String(r.license_key || generateLicenseKey('KW')).trim().toUpperCase();
      const exists = db.prepare(`SELECT id FROM licenses WHERE UPPER(license_key) = ?`).get(key);
      if (exists) {
        skipped += 1;
        errors.push(`Row ${i + 1}: Duplicate key ${key}`);
        continue;
      }
      db.prepare(`
        INSERT INTO licenses (id, owner_id, project_id, license_key, user_id, discord_id, username, license_type, status, max_devices, note, expires_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        generateId('lic'), req.account!.id, data.project_id, key,
        String(r.user_id || generateId('usr')), String(r.discord_id || ''), String(r.username || ''),
        String(r.license_type || 'temporary'), String(r.status || 'unclaimed'),
        Number(r.max_devices || 1), String(r.note || 'Imported'),
        r.expires_at ? String(r.expires_at) : null, now, now
      );
      imported += 1;
    }

    db.prepare(`
      INSERT INTO import_history (id, owner_id, format, total_rows, imported_rows, skipped_rows, errors_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(generateId('imp'), req.account!.id, data.format, data.rows.length, imported, skipped, JSON.stringify(errors.slice(0, 50)), now);

    res.json({ ok: true, imported, skipped, errors });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Import failed.' } });
    }
  }
});

licensesRouter.get('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const lic = db.prepare(`
    SELECT l.*, p.name as project_name FROM licenses l JOIN projects p ON p.id = l.project_id
    WHERE l.id = ? AND l.owner_id = ?
  `).get(String(req.params.id), req.account!.id);
  if (!lic) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'License not found.' } });

  const events = db.prepare(`SELECT * FROM license_events WHERE license_id = ? ORDER BY created_at DESC LIMIT 50`).all(String(req.params.id));
  const devices = db.prepare(`SELECT * FROM device_associations WHERE license_id = ? ORDER BY last_seen_at DESC`).all(String(req.params.id));
  res.json({ license: lic, events, devices });
});

licensesRouter.post('/', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      project_id: z.string().min(1),
      license_type: z.enum(['temporary', 'permanent', 'trial', 'free', 'premium', 'custom']).default('temporary'),
      duration_days: z.number().int().min(0).max(3650).optional().default(30),
      expires_at: z.string().optional().nullable(),
      discord_id: z.string().max(40).optional().default(''),
      username: z.string().max(80).optional().default(''),
      note: z.string().max(300).optional().default(''),
      max_devices: z.number().int().min(1).max(20).default(1),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const proj = db.prepare(`SELECT id, name FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(data.project_id, req.account!.id) as { id: string; name: string } | undefined;
    if (!proj) return res.status(404).json({ error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' } });

    const plan = getAccountPlan(req.account!.id);
    const usage = getAccountUsage(req.account!.id);
    if (usage.activeLicenses >= plan.max_active_licenses) {
      return res.status(403).json({
        error: { code: 'PLAN_LIMIT_REACHED', message: `Your ${plan.name} plan allows up to ${plan.max_active_licenses} active licenses.` },
      });
    }

    const id = generateId('lic');
    const key = generateLicenseKey('KW');
    const now = new Date().toISOString();
    let expiresAt: string | null = null;
    if (data.license_type === 'permanent') {
      expiresAt = null;
    } else if (data.expires_at) {
      expiresAt = new Date(data.expires_at).toISOString();
    } else if (data.duration_days > 0) {
      expiresAt = new Date(Date.now() + data.duration_days * 86400_000).toISOString();
    }

    const status = data.discord_id || data.username ? 'active' : 'unclaimed';
    db.prepare(`
      INSERT INTO licenses (id, owner_id, project_id, license_key, user_id, discord_id, username, license_type, status, max_devices, note, expires_at, redeemed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.account!.id, data.project_id, key, generateId('usr'), data.discord_id, data.username, data.license_type, status, data.max_devices, data.note, expiresAt, status === 'active' ? now : null, now, now);

    addLicenseEvent({ licenseId: id, ownerId: req.account!.id, eventType: 'created', description: `License created (${data.license_type})`, actorId: req.account!.id, actorName: req.account!.username });
    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'license.created', targetType: 'license', targetId: id, details: { project: proj.name, type: data.license_type }, ipAddress: req.ip });
    dispatchWebhooks(req.account!.id, 'license.created', { license_id: id, project_id: data.project_id, license_type: data.license_type }, data.project_id).catch(() => {});

    res.status(201).json({ license: db.prepare(`SELECT * FROM licenses WHERE id = ?`).get(id) });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to create license.' } });
    }
  }
});

licensesRouter.post('/bulk-generate', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      project_id: z.string().min(1),
      count: z.number().int().min(1).max(200),
      license_type: z.enum(['temporary', 'permanent', 'trial', 'free', 'premium', 'custom']).default('temporary'),
      duration_days: z.number().int().min(0).max(3650).default(30),
      max_devices: z.number().int().min(1).max(20).default(1),
      note: z.string().max(200).optional().default('Bulk generated'),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const proj = db.prepare(`SELECT id FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(data.project_id, req.account!.id);
    if (!proj) return res.status(404).json({ error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' } });

    const plan = getAccountPlan(req.account!.id);
    const usage = getAccountUsage(req.account!.id);
    if (usage.activeLicenses + data.count > plan.max_active_licenses) {
      return res.status(403).json({
        error: { code: 'PLAN_LIMIT_REACHED', message: `Bulk generation exceeds your ${plan.name} limit of ${plan.max_active_licenses} active licenses.` },
      });
    }

    const now = new Date().toISOString();
    const expiresAt = data.license_type === 'permanent' || data.duration_days === 0 ? null : new Date(Date.now() + data.duration_days * 86400_000).toISOString();
    const keys: string[] = [];

    const insert = db.prepare(`
      INSERT INTO licenses (id, owner_id, project_id, license_key, user_id, license_type, status, max_devices, note, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'unclaimed', ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN;');
    try {
      for (let i = 0; i < data.count; i++) {
        const key = generateLicenseKey('KW');
        keys.push(key);
        insert.run(generateId('lic'), req.account!.id, data.project_id, key, generateId('usr'), data.license_type, data.max_devices, data.note, expiresAt, now, now);
      }
      db.exec('COMMIT;');
    } catch (inner) {
      db.exec('ROLLBACK;');
      throw inner;
    }

    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'license.bulk_generated', targetType: 'project', targetId: data.project_id, details: { count: data.count }, ipAddress: req.ip });
    res.status(201).json({ count: keys.length, keys });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Bulk generation failed.' } });
    }
  }
});

licensesRouter.post('/bulk-action', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      ids: z.array(z.string()).min(1).max(200),
      action: z.enum(['extend', 'suspend', 'revoke', 'restore', 'delete_unused']),
      extend_days: z.number().int().min(1).max(3650).optional().default(30),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const now = new Date().toISOString();
    let affected = 0;

    for (const id of data.ids) {
      const lic = db.prepare(`SELECT * FROM licenses WHERE id = ? AND owner_id = ?`).get(id, req.account!.id) as Record<string, any> | undefined;
      if (!lic) continue;
      if (data.action === 'extend') {
        const base = lic.expires_at && new Date(lic.expires_at).getTime() > Date.now() ? new Date(lic.expires_at).getTime() : Date.now();
        const next = new Date(base + data.extend_days * 86400_000).toISOString();
        db.prepare(`UPDATE licenses SET expires_at = ?, updated_at = ? WHERE id = ?`).run(next, now, id);
        affected += 1;
      } else if (data.action === 'suspend') {
        db.prepare(`UPDATE licenses SET status = 'banned', ban_reason = 'Bulk suspended', updated_at = ? WHERE id = ?`).run(now, id);
        affected += 1;
      } else if (data.action === 'revoke') {
        db.prepare(`UPDATE licenses SET status = 'revoked', updated_at = ? WHERE id = ?`).run(now, id);
        affected += 1;
      } else if (data.action === 'restore') {
        db.prepare(`UPDATE licenses SET status = 'active', ban_reason = '', updated_at = ? WHERE id = ?`).run(now, id);
        affected += 1;
      } else if (data.action === 'delete_unused' && lic.status === 'unclaimed') {
        db.prepare(`DELETE FROM licenses WHERE id = ?`).run(id);
        affected += 1;
      }
    }

    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: `license.bulk_${data.action}`, targetType: 'license', targetId: 'bulk', details: { affected }, ipAddress: req.ip });
    res.json({ ok: true, affected });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Bulk action failed.' } });
    }
  }
});

licensesRouter.patch('/:id', (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const cur = db.prepare(`SELECT * FROM licenses WHERE id = ? AND owner_id = ?`).get(String(req.params.id), req.account!.id) as Record<string, any> | undefined;
    if (!cur) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'License not found.' } });

    const schema = z.object({
      discord_id: z.string().max(40).optional(),
      username: z.string().max(80).optional(),
      note: z.string().max(300).optional(),
      status: z.enum(['active', 'unclaimed', 'expired', 'banned', 'reset', 'revoked']).optional(),
      expires_at: z.string().nullable().optional(),
      extend_days: z.number().int().min(1).max(3650).optional(),
      ban_reason: z.string().max(200).optional(),
      max_devices: z.number().int().min(1).max(20).optional(),
    });
    const data = schema.parse(req.body);
    const now = new Date().toISOString();
    let expiresAt = data.expires_at !== undefined ? data.expires_at : cur.expires_at;
    if (data.extend_days) {
      const base = cur.expires_at && new Date(cur.expires_at).getTime() > Date.now() ? new Date(cur.expires_at).getTime() : Date.now();
      expiresAt = new Date(base + data.extend_days * 86400_000).toISOString();
    }

    const nextStatus = data.status ?? cur.status;
    db.prepare(`
      UPDATE licenses SET discord_id = ?, username = ?, note = ?, status = ?, expires_at = ?, ban_reason = ?, max_devices = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(
      data.discord_id ?? cur.discord_id,
      data.username ?? cur.username,
      data.note ?? cur.note,
      nextStatus,
      expiresAt,
      data.ban_reason ?? cur.ban_reason,
      data.max_devices ?? cur.max_devices,
      now, String(req.params.id), req.account!.id
    );

    addLicenseEvent({
      licenseId: cur.id, ownerId: req.account!.id,
      eventType: nextStatus !== cur.status ? `status_${nextStatus}` : data.extend_days ? 'extended' : 'updated',
      description: data.extend_days ? `Extended expiration by ${data.extend_days} days` : `Updated license (${nextStatus})`,
      actorId: req.account!.id, actorName: req.account!.username,
    });
    if (nextStatus === 'banned' && cur.status !== 'banned') {
      dispatchWebhooks(req.account!.id, 'license.banned', { license_id: cur.id, reason: data.ban_reason || '' }, cur.project_id).catch(() => {});
    } else if (nextStatus === 'active' && cur.status === 'banned') {
      dispatchWebhooks(req.account!.id, 'license.restored', { license_id: cur.id }, cur.project_id).catch(() => {});
    }

    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'license.updated', targetType: 'license', targetId: cur.id, details: data, ipAddress: req.ip });
    res.json({ license: db.prepare(`SELECT * FROM licenses WHERE id = ?`).get(cur.id) });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to update license.' } });
    }
  }
});

licensesRouter.delete('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const r = db.prepare(`DELETE FROM licenses WHERE id = ? AND owner_id = ?`).run(String(req.params.id), req.account!.id);
  if (r.changes === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'License not found.' } });
  logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'license.deleted', targetType: 'license', targetId: String(req.params.id), ipAddress: req.ip });
  res.json({ ok: true });
});
