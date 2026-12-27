import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { generateId, generateLicenseKey, generateToken } from '../crypto.js';
import { addLicenseEvent, computeLicenseStatus, dispatchWebhooks, getPlatformSetting, pushNotification } from '../helpers.js';
import { handleZodError, rateLimit, type AuthenticatedRequest } from '../middleware.js';

export const publicRouter = Router();

publicRouter.get('/health', (_req, res) => {
  const db = getDb();
  const ok = !!db.prepare('SELECT 1 as ok').get();
  res.json({ status: ok ? 'operational' : 'degraded', timestamp: new Date().toISOString(), service: 'keyward-api' });
});

publicRouter.get('/plans', (_req, res) => {
  const db = getDb();
  const plans = (db.prepare(`SELECT * FROM plans WHERE is_active = 1 ORDER BY sort_order ASC`).all() as Array<Record<string, any>>).map(
    (p) => ({
      ...p,
      features: JSON.parse(p.features_json || '[]'),
      allow_monetization: !!p.allow_monetization,
      allow_advanced_analytics: !!p.allow_advanced_analytics,
      allow_source_locker: !!p.allow_source_locker,
      allow_custom_branding: !!p.allow_custom_branding,
    })
  );
  res.json({ plans, registration_mode: getPlatformSetting('registration_mode', 'open') });
});

publicRouter.get('/status', (_req, res) => {
  const db = getDb();
  const projects = (db.prepare(`SELECT COUNT(*) as c FROM projects WHERE deleted_at IS NULL`).get() as { c: number }).c;
  const scripts = (db.prepare(`SELECT COUNT(*) as c FROM scripts WHERE deleted_at IS NULL`).get() as { c: number }).c;
  const totalReq = (db.prepare(`SELECT COUNT(*) as c FROM api_requests`).get() as { c: number }).c;
  const errReq = (db.prepare(`SELECT COUNT(*) as c FROM api_requests WHERE status_code >= 500`).get() as { c: number }).c;
  const uptime = totalReq > 0 ? Number((((totalReq - errReq) / totalReq) * 100).toFixed(2)) : 100;
  const announcements = db
    .prepare(`SELECT id, title, message, severity, created_at FROM platform_announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 5`)
    .all();

  res.json({
    overall: getPlatformSetting('maintenance_mode', 'false') === 'true' ? 'maintenance' : 'operational',
    uptime_percent: uptime,
    metrics: { projects, scripts, api_requests_tracked: totalReq },
    components: [
      { name: 'REST API Gateway', status: 'operational', latency_ms: 24 },
      { name: 'License Verification Engine', status: 'operational', latency_ms: 14 },
      { name: 'Script Distribution CDN', status: 'operational', latency_ms: 19 },
      { name: 'Discord Bot Integration', status: 'operational', latency_ms: 38 },
      { name: 'Webhook Delivery Queue', status: 'operational', latency_ms: 41 },
      { name: 'Source Locker (AES-256-GCM)', status: 'operational', latency_ms: 27 },
    ],
    announcements,
    updated_at: new Date().toISOString(),
  });
});

publicRouter.post('/contact', rateLimit(10, 'contact'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(100),
      email: z.string().email(),
      subject: z.string().min(3).max(150),
      message: z.string().min(10).max(2000),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const id = generateId('msg');
    db.prepare(`
      INSERT INTO support_messages (id, name, email, subject, message, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'open', ?)
    `).run(id, data.name, data.email, data.subject, data.message, new Date().toISOString());
    res.status(201).json({ ok: true, id, message: 'Your support message has been received.' });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to submit message.' } });
    }
  }
});

// Public License Redemption Portal
publicRouter.post('/redeem', rateLimit(20, 'redeem'), async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      license_key: z.string().min(8).max(80),
      username: z.string().min(2).max(80),
      discord_id: z.string().max(40).optional().default(''),
      device_label: z.string().max(80).optional().default('Web Redemption'),
    });
    const data = schema.parse(req.body);
    const key = data.license_key.trim().toUpperCase();
    const db = getDb();

    db.exec('BEGIN IMMEDIATE;');
    try {
      const lic = db
        .prepare(`SELECT l.*, p.name as project_name FROM licenses l JOIN projects p ON p.id = l.project_id WHERE UPPER(l.license_key) = ? LIMIT 1`)
        .get(key) as Record<string, any> | undefined;

      if (!lic) {
        db.exec('ROLLBACK;');
        return res.status(404).json({ error: { code: 'LICENSE_NOT_FOUND', message: 'License key not found.' } });
      }
      const computed = computeLicenseStatus({ status: lic.status, expires_at: lic.expires_at });
      if (computed === 'banned') {
        db.exec('ROLLBACK;');
        return res.status(403).json({ error: { code: 'LICENSE_BANNED', message: 'This license key has been banned.' } });
      }
      if (computed === 'revoked') {
        db.exec('ROLLBACK;');
        return res.status(403).json({ error: { code: 'LICENSE_REVOKED', message: 'This license key has been revoked.' } });
      }
      if (computed === 'expired') {
        db.exec('ROLLBACK;');
        return res.status(403).json({ error: { code: 'LICENSE_EXPIRED', message: 'This license key has expired.' } });
      }
      if (lic.status !== 'unclaimed') {
        db.exec('ROLLBACK;');
        return res.status(409).json({ error: { code: 'ALREADY_REDEEMED', message: 'This license key has already been redeemed.' } });
      }

      const now = new Date().toISOString();
      const userId = lic.user_id || generateId('usr');
      db.prepare(`
        UPDATE licenses
        SET status = 'active', username = ?, discord_id = ?, user_id = ?, redeemed_at = ?, last_activity_at = ?, updated_at = ?
        WHERE id = ? AND status = 'unclaimed'
      `).run(data.username.trim(), data.discord_id.trim(), userId, now, now, now, lic.id);

      addLicenseEvent({
        licenseId: lic.id,
        ownerId: lic.owner_id,
        eventType: 'redeemed',
        description: `License redeemed via public portal by ${data.username.trim()}`,
        actorName: data.username.trim(),
        metadata: { discord_id: data.discord_id.trim(), device_label: data.device_label },
      });

      pushNotification({
        ownerId: lic.owner_id,
        type: 'license',
        title: 'License Redeemed',
        message: `${data.username.trim()} redeemed a license for ${lic.project_name}.`,
      });

      db.exec('COMMIT;');

      dispatchWebhooks(
        lic.owner_id,
        'license.redeemed',
        { license_id: lic.id, project_id: lic.project_id, username: data.username.trim(), discord_id: data.discord_id.trim() },
        lic.project_id
      ).catch(() => {});

      res.json({
        ok: true,
        license: {
          project_name: lic.project_name,
          license_type: lic.license_type,
          status: 'active',
          expires_at: lic.expires_at,
          redeemed_at: now,
        },
        message: 'License successfully redeemed and activated.',
      });
    } catch (inner) {
      db.exec('ROLLBACK;');
      throw inner;
    }
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to redeem license.' } });
    }
  }
});

// Public Reward Campaign Checkpoint flow
publicRouter.get('/rewards/:campaignId', (req, res) => {
  const db = getDb();
  const cmp = db
    .prepare(
      `SELECT c.id, c.name, c.reward_type, c.reward_duration_hours, c.checkpoints_required,
              c.provider_name, c.status, c.max_redemptions, c.redemptions_count, c.expires_at, p.name as project_name
       FROM reward_campaigns c JOIN projects p ON p.id = c.project_id
       WHERE c.id = ? LIMIT 1`
    )
    .get(String(req.params.campaignId)) as Record<string, any> | undefined;
  if (!cmp || cmp.status !== 'active') {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Active reward campaign not found.' } });
  }
  res.json({ campaign: cmp });
});

publicRouter.post('/rewards/:campaignId/start', rateLimit(15, 'reward-start'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const cmp = db.prepare(`SELECT * FROM reward_campaigns WHERE id = ? AND status = 'active'`).get(String(req.params.campaignId)) as Record<string, any> | undefined;
  if (!cmp) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Campaign not found or inactive.' } });
  }
  if (cmp.redemptions_count >= cmp.max_redemptions) {
    return res.status(409).json({ error: { code: 'CAP_REACHED', message: 'Campaign has reached maximum redemptions.' } });
  }
  const identifier = String(req.body?.identifier || req.ip || 'guest').slice(0, 100);
  const id = generateId('rws');
  const token = generateToken(16);
  const expires = new Date(Date.now() + 30 * 60_000).toISOString();
  db.prepare(`
    INSERT INTO reward_sessions (id, campaign_id, owner_id, claimer_identifier, checkpoints_completed, checkpoints_required, status, verification_token, expires_at, created_at)
    VALUES (?, ?, ?, ?, 0, ?, 'in_progress', ?, ?, ?)
  `).run(id, cmp.id, cmp.owner_id, identifier, cmp.checkpoints_required, token, expires, new Date().toISOString());
  res.status(201).json({ session: { id, verification_token: token, checkpoints_required: cmp.checkpoints_required, expires_at: expires } });
});

publicRouter.post('/rewards/sessions/:sessionId/complete-checkpoint', rateLimit(15, 'reward-step'), (req, res) => {
  const db = getDb();
  const token = String(req.body?.verification_token || '');
  const session = db.prepare(`SELECT * FROM reward_sessions WHERE id = ?`).get(String(req.params.sessionId)) as Record<string, any> | undefined;
  if (!session || session.verification_token !== token) {
    return res.status(403).json({ error: { code: 'INVALID_SESSION', message: 'Invalid reward session or token.' } });
  }
  if (session.status !== 'in_progress') {
    return res.status(409).json({ error: { code: 'ALREADY_COMPLETED', message: 'Session is already finalized.' } });
  }
  if (new Date(session.expires_at).getTime() < Date.now()) {
    return res.status(410).json({ error: { code: 'SESSION_EXPIRED', message: 'Reward session expired.' } });
  }
  const nextCount = session.checkpoints_completed + 1;
  if (nextCount < session.checkpoints_required) {
    db.prepare(`UPDATE reward_sessions SET checkpoints_completed = ? WHERE id = ?`).run(nextCount, session.id);
    return res.json({ status: 'in_progress', checkpoints_completed: nextCount, checkpoints_required: session.checkpoints_required });
  }

  // Verified server-side completion -> issue reward license
  const cmp = db.prepare(`SELECT * FROM reward_campaigns WHERE id = ?`).get(session.campaign_id) as Record<string, any>;
  const key = generateLicenseKey('KWR');
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + cmp.reward_duration_hours * 3600_000).toISOString();
  const licId = generateId('lic');

  db.prepare(`
    INSERT INTO licenses (id, owner_id, project_id, license_key, user_id, username, license_type, status, max_devices, note, expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'trial', 'unclaimed', 1, ?, ?, ?, ?)
  `).run(licId, cmp.owner_id, cmp.project_id, key, generateId('usr'), session.claimer_identifier, `Reward campaign: ${cmp.name}`, expiresAt, now, now);

  db.prepare(`UPDATE reward_sessions SET checkpoints_completed = ?, status = 'completed', reward_license_key = ?, completed_at = ? WHERE id = ?`).run(
    nextCount, key, now, session.id
  );
  db.prepare(`UPDATE reward_campaigns SET redemptions_count = redemptions_count + 1, updated_at = ? WHERE id = ?`).run(now, cmp.id);

  res.json({ status: 'completed', reward_license_key: key, expires_at: expiresAt });
});
