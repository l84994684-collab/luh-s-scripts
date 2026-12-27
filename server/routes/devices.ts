import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { generateId } from '../crypto.js';
import { addLicenseEvent, dispatchWebhooks, logAudit } from '../helpers.js';
import { handleZodError, requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const devicesRouter = Router();
devicesRouter.use(requireAuth);

devicesRouter.get('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const devices = db.prepare(`
    SELECT d.*, l.license_key, l.username, l.status as license_status, l.max_devices, l.reset_count, p.name as project_name,
           p.hwid_reset_enabled, p.hwid_reset_cooldown_hours
    FROM device_associations d
    JOIN licenses l ON l.id = d.license_id
    JOIN projects p ON p.id = d.project_id
    WHERE d.owner_id = ?
    ORDER BY d.last_seen_at DESC
    LIMIT 100
  `).all(req.account!.id);

  const requests = db.prepare(`
    SELECT r.*, l.license_key, l.username, p.name as project_name
    FROM device_reset_requests r
    JOIN licenses l ON l.id = r.license_id
    JOIN projects p ON p.id = r.project_id
    WHERE r.owner_id = ?
    ORDER BY r.created_at DESC
    LIMIT 100
  `).all(req.account!.id);

  res.json({ devices, reset_requests: requests });
});

devicesRouter.post('/reset', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      license_id: z.string().min(1),
      reason: z.string().max(200).optional().default('Administrator reset'),
      force: z.boolean().optional().default(true),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const lic = db.prepare(`
      SELECT l.*, p.hwid_reset_enabled, p.hwid_reset_cooldown_hours
      FROM licenses l JOIN projects p ON p.id = l.project_id
      WHERE l.id = ? AND l.owner_id = ?
    `).get(data.license_id, req.account!.id) as Record<string, any> | undefined;

    if (!lic) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'License not found.' } });
    if (lic.status === 'banned') return res.status(403).json({ error: { code: 'LICENSE_BANNED', message: 'License is banned.' } });
    if (lic.status === 'expired') return res.status(403).json({ error: { code: 'LICENSE_EXPIRED', message: 'License is expired.' } });

    if (!data.force) {
      if (!lic.hwid_reset_enabled) {
        return res.status(403).json({ error: { code: 'RESET_DISABLED', message: 'Device resets are disabled for this project.' } });
      }
      if (lic.last_reset_at) {
        const cooldownMs = (lic.hwid_reset_cooldown_hours || 24) * 3600_000;
        if (Date.now() - new Date(lic.last_reset_at).getTime() < cooldownMs) {
          return res.status(429).json({ error: { code: 'COOLDOWN_ACTIVE', message: 'Reset cooldown is currently active.' } });
        }
      }
    }

    const now = new Date().toISOString();
    db.prepare(`UPDATE device_associations SET status = 'revoked', revoked_at = ? WHERE license_id = ? AND status = 'active'`).run(now, lic.id);
    db.prepare(`UPDATE licenses SET status = CASE WHEN status = 'active' THEN 'reset' ELSE status END, reset_count = reset_count + 1, last_reset_at = ?, updated_at = ? WHERE id = ?`).run(now, now, lic.id);

    const reqId = generateId('rst');
    db.prepare(`
      INSERT INTO device_reset_requests (id, license_id, project_id, owner_id, requested_by, reset_type, reason, status, resolved_by, resolved_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?)
    `).run(reqId, lic.id, lic.project_id, req.account!.id, req.account!.username, data.force ? 'admin' : 'user', data.reason, req.account!.id, now, now);

    addLicenseEvent({ licenseId: lic.id, ownerId: req.account!.id, eventType: 'hwid_reset', description: `Device association reset (${data.reason})`, actorId: req.account!.id, actorName: req.account!.username });
    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'device.reset', targetType: 'license', targetId: lic.id, details: { reason: data.reason, force: data.force }, ipAddress: req.ip });
    dispatchWebhooks(req.account!.id, 'device.reset', { license_id: lic.id, reason: data.reason }, lic.project_id).catch(() => {});

    res.json({ ok: true, message: 'Device association cleared. License is ready for a new device.' });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to reset device.' } });
    }
  }
});
