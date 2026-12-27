import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import {
  computeTotpCode,
  generateApiKey,
  generateId,
  generateToken,
  generateTotpSecret,
  hashPassword,
  sha256,
  verifyPassword,
  verifyTotpCode,
} from '../crypto.js';
import { getAccountPlan, getAccountUsage, getPlatformSetting, logAudit, logSecurityEvent, pushNotification } from '../helpers.js';
import { handleZodError, rateLimit, requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const authRouter = Router();

function setSessionCookie(res: any, token: string, maxAgeSec = 7 * 86400) {
  res.setHeader(
    'Set-Cookie',
    `kw_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`
  );
}

function clearSessionCookie(res: any) {
  res.setHeader('Set-Cookie', `kw_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function createSession(accountId: string, req: AuthenticatedRequest) {
  const db = getDb();
  const token = generateToken(32);
  const hash = sha256(token);
  const id = generateId('ses');
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
  const ua = String(req.headers['user-agent'] || '').slice(0, 200);
  const deviceLabel = ua.includes('Mobile') ? 'Mobile Browser' : ua.includes('Windows') ? 'Windows Browser' : ua.includes('Mac') ? 'macOS Browser' : 'Web Client';

  db.prepare(`
    INSERT INTO account_sessions (id, account_id, token_hash, user_agent, ip_address, device_label, expires_at, created_at, last_used_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, accountId, hash, ua, req.ip || '', deviceLabel, expiresAt, now, now);

  return { id, token, expiresAt };
}

authRouter.post('/register', rateLimit(15, 'register'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      email: z.string().email().max(160),
      username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_.-]+$/),
      password: z.string().min(8).max(128),
      invitation_code: z.string().optional().default(''),
    });
    const data = schema.parse(req.body);
    const db = getDb();

    const mode = getPlatformSetting('registration_mode', 'open');
    let inviteRow: Record<string, any> | undefined;

    if (mode === 'invite_only' || data.invitation_code.trim()) {
      const code = data.invitation_code.trim().toUpperCase();
      if (!code) {
        return res.status(403).json({
          error: { code: 'INVITE_REQUIRED', message: 'Registration is currently invitation-only. Enter a valid invitation code.' },
        });
      }
      inviteRow = db.prepare(`SELECT * FROM invitations WHERE UPPER(code) = ?`).get(code) as Record<string, any> | undefined;
      if (!inviteRow || inviteRow.revoked) {
        return res.status(400).json({ error: { code: 'INVALID_INVITE', message: 'Invitation code is invalid or revoked.' } });
      }
      if (inviteRow.expires_at && new Date(inviteRow.expires_at).getTime() < Date.now()) {
        return res.status(400).json({ error: { code: 'EXPIRED_INVITE', message: 'Invitation code has expired.' } });
      }
      if (inviteRow.uses_count >= inviteRow.max_uses) {
        return res.status(400).json({ error: { code: 'INVITE_EXHAUSTED', message: 'Invitation code has reached its usage limit.' } });
      }
    }

    const emailLower = data.email.trim().toLowerCase();
    const exists = db.prepare(`SELECT id FROM accounts WHERE LOWER(email) = ? OR LOWER(username) = ?`).get(emailLower, data.username.toLowerCase());
    if (exists) {
      return res.status(409).json({ error: { code: 'ACCOUNT_EXISTS', message: 'An account with that email or username already exists.' } });
    }

    const id = generateId('acc');
    const now = new Date().toISOString();
    const verifyToken = generateToken(16);
    const colors = ['#6366f1', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ec4899'];
    const color = colors[Math.floor(Math.random() * colors.length)];

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        INSERT INTO accounts (
          id, email, username, password_hash, role, status, email_verified, email_verification_token,
          avatar_color, notification_prefs_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'developer', 'active', 0, ?, ?, ?, ?, ?)
      `).run(
        id, emailLower, data.username.trim(), hashPassword(data.password), verifyToken, color,
        JSON.stringify({ security: true, license: true, script: true, billing: true, system: true }),
        now, now
      );

      if (inviteRow) {
        const upd = db.prepare(`UPDATE invitations SET uses_count = uses_count + 1 WHERE id = ? AND uses_count < max_uses`).run(inviteRow.id);
        if (upd.changes === 0) {
          db.exec('ROLLBACK;');
          return res.status(400).json({ error: { code: 'INVITE_EXHAUSTED', message: 'Invitation code has reached its usage limit.' } });
        }
        db.prepare(`INSERT INTO invitation_redemptions (id, invitation_id, account_id, redeemed_at) VALUES (?, ?, ?, ?)`).run(
          generateId('ired'), inviteRow.id, id, now
        );
      }

      const defaultPlan = db.prepare(`SELECT id FROM plans ORDER BY sort_order ASC LIMIT 1`).get() as { id: string };
      db.prepare(`
        INSERT INTO subscriptions (id, account_id, plan_id, status, billing_cycle, current_period_start, current_period_end, created_at, updated_at)
        VALUES (?, ?, ?, 'active', 'monthly', ?, ?, ?, ?)
      `).run(generateId('sub'), id, defaultPlan.id, now, new Date(Date.now() + 30 * 86400_000).toISOString(), now, now);

      db.prepare(`INSERT INTO discord_configurations (id, owner_id, bot_connected, wizard_step, updated_at) VALUES (?, ?, 0, 1, ?)`).run(
        generateId('dcfg'), id, now
      );

      db.exec('COMMIT;');
    } catch (inner) {
      db.exec('ROLLBACK;');
      throw inner;
    }

    const session = createSession(id, req);
    setSessionCookie(res, session.token);

    pushNotification({ ownerId: id, type: 'system', title: 'Welcome to Keyward', message: 'Your developer workspace is ready. Create your first project to get started.' });
    logAudit({ ownerId: id, actorId: id, actorName: data.username, action: 'account.registered', targetType: 'account', targetId: id, ipAddress: req.ip });

    res.status(201).json({
      token: session.token,
      verification_token: verifyToken,
      account: { id, email: emailLower, username: data.username.trim(), role: 'developer', status: 'active', email_verified: 0, two_factor_enabled: 0, avatar_color: color },
    });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Registration failed.' } });
    }
  }
});

authRouter.post('/login', rateLimit(20, 'login'), (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      email: z.string().min(3).max(160),
      password: z.string().min(1).max(128),
      totp_code: z.string().optional().default(''),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const idf = data.email.trim().toLowerCase();

    const acc = db
      .prepare(`SELECT * FROM accounts WHERE (LOWER(email) = ? OR LOWER(username) = ?) AND deleted_at IS NULL LIMIT 1`)
      .get(idf, idf) as Record<string, any> | undefined;

    if (!acc) {
      logSecurityEvent({ severity: 'info', category: 'auth', title: 'Failed login attempt', description: `Unknown account identifier: ${idf}`, ipAddress: req.ip });
      return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' } });
    }

    if (acc.locked_until && new Date(acc.locked_until).getTime() > Date.now()) {
      return res.status(423).json({ error: { code: 'ACCOUNT_LOCKED', message: 'Account is temporarily locked due to repeated failed attempts. Try again later.' } });
    }

    if (!verifyPassword(data.password, acc.password_hash)) {
      const attempts = (acc.failed_login_attempts || 0) + 1;
      const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null;
      db.prepare(`UPDATE accounts SET failed_login_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`).run(
        attempts, lockUntil, new Date().toISOString(), acc.id
      );
      logSecurityEvent({
        ownerId: acc.id,
        severity: attempts >= 5 ? 'critical' : 'warning',
        category: 'auth',
        title: attempts >= 5 ? 'Account locked after failed logins' : 'Invalid password attempt',
        description: `Failed login attempt #${attempts} for ${acc.username}.`,
        ipAddress: req.ip,
      });
      return res.status(401).json({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: lockUntil ? 'Too many failed attempts. Account locked for 15 minutes.' : 'Invalid email or password.',
        },
      });
    }

    if (acc.status !== 'active') {
      return res.status(403).json({ error: { code: 'ACCOUNT_SUSPENDED', message: 'Your account has been suspended by an administrator.' } });
    }

    if (acc.two_factor_enabled && acc.two_factor_secret) {
      if (!data.totp_code) {
        return res.status(200).json({ requires_2fa: true, message: 'Enter your 6-digit two-factor authentication code.' });
      }
      if (!verifyTotpCode(acc.two_factor_secret, data.totp_code)) {
        return res.status(401).json({ error: { code: 'INVALID_2FA', message: 'Invalid two-factor authentication code.' } });
      }
    }

    db.prepare(`UPDATE accounts SET failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`).run(
      new Date().toISOString(), acc.id
    );

    const session = createSession(acc.id, req);
    setSessionCookie(res, session.token);

    logAudit({ ownerId: acc.id, actorId: acc.id, actorName: acc.username, action: 'account.login', targetType: 'account', targetId: acc.id, ipAddress: req.ip });

    res.json({
      token: session.token,
      account: {
        id: acc.id,
        email: acc.email,
        username: acc.username,
        role: acc.role,
        status: acc.status,
        email_verified: acc.email_verified,
        two_factor_enabled: acc.two_factor_enabled,
        avatar_color: acc.avatar_color,
        bio: acc.bio,
        discord_id: acc.discord_id,
      },
    });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Login failed.' } });
    }
  }
});

authRouter.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  if (req.sessionId) {
    db.prepare(`UPDATE account_sessions SET revoked_at = ? WHERE id = ?`).run(new Date().toISOString(), req.sessionId);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const plan = getAccountPlan(req.account!.id);
  const usage = getAccountUsage(req.account!.id);
  const db = getDb();
  const unreadNotifications = (
    db.prepare(`SELECT COUNT(*) as c FROM notifications WHERE owner_id = ? AND is_read = 0`).get(req.account!.id) as { c: number }
  ).c;
  res.json({
    account: req.account,
    plan,
    usage,
    unread_notifications: unreadNotifications,
  });
});

authRouter.patch('/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_.-]+$/).optional(),
      bio: z.string().max(300).optional(),
      discord_id: z.string().max(40).optional(),
      avatar_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const cur = db.prepare(`SELECT * FROM accounts WHERE id = ?`).get(req.account!.id) as Record<string, any>;
    db.prepare(`UPDATE accounts SET username = ?, bio = ?, discord_id = ?, avatar_color = ?, updated_at = ? WHERE id = ?`).run(
      data.username ?? cur.username,
      data.bio ?? cur.bio,
      data.discord_id ?? cur.discord_id,
      data.avatar_color ?? cur.avatar_color,
      new Date().toISOString(),
      req.account!.id
    );
    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'account.profile_updated', targetType: 'account', targetId: req.account!.id, ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(409).json({ error: { code: 'UPDATE_FAILED', message: 'Username may already be taken.' } });
    }
  }
});

authRouter.post('/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      current_password: z.string().min(1),
      new_password: z.string().min(8).max(128),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const acc = db.prepare(`SELECT password_hash FROM accounts WHERE id = ?`).get(req.account!.id) as { password_hash: string };
    if (!verifyPassword(data.current_password, acc.password_hash)) {
      return res.status(400).json({ error: { code: 'INVALID_PASSWORD', message: 'Current password is incorrect.' } });
    }
    db.prepare(`UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?`).run(
      hashPassword(data.new_password), new Date().toISOString(), req.account!.id
    );
    logSecurityEvent({ ownerId: req.account!.id, severity: 'info', category: 'auth', title: 'Password updated', description: 'Account password was changed successfully.', ipAddress: req.ip });
    res.json({ ok: true, message: 'Password updated successfully.' });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to update password.' } });
    }
  }
});

authRouter.post('/forgot-password', rateLimit(10, 'forgot'), (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const db = getDb();
  const acc = db.prepare(`SELECT id FROM accounts WHERE LOWER(email) = ? AND deleted_at IS NULL`).get(email) as { id: string } | undefined;
  let devResetToken: string | undefined;
  if (acc) {
    devResetToken = generateToken(16);
    db.prepare(`UPDATE accounts SET password_reset_token = ?, password_reset_expires = ? WHERE id = ?`).run(
      devResetToken, new Date(Date.now() + 3600_000).toISOString(), acc.id
    );
  }
  res.json({ ok: true, message: 'If an account matches that email, a password reset link has been generated.', reset_token_preview: devResetToken });
});

authRouter.post('/reset-password', rateLimit(10, 'reset'), (req, res) => {
  try {
    const schema = z.object({ token: z.string().min(8), new_password: z.string().min(8).max(128) });
    const data = schema.parse(req.body);
    const db = getDb();
    const acc = db.prepare(`SELECT id, password_reset_expires FROM accounts WHERE password_reset_token = ?`).get(data.token) as { id: string; password_reset_expires: string } | undefined;
    if (!acc || new Date(acc.password_reset_expires).getTime() < Date.now()) {
      return res.status(400).json({ error: { code: 'INVALID_TOKEN', message: 'Reset token is invalid or expired.' } });
    }
    db.prepare(`UPDATE accounts SET password_hash = ?, password_reset_token = NULL, password_reset_expires = NULL, updated_at = ? WHERE id = ?`).run(
      hashPassword(data.new_password), new Date().toISOString(), acc.id
    );
    res.json({ ok: true, message: 'Password reset complete. You can now log in.' });
  } catch (err) {
    if (!handleZodError(err, res)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Reset failed.' } });
    }
  }
});

authRouter.post('/verify-email', (req, res) => {
  const token = String(req.body?.token || '').trim();
  const db = getDb();
  const acc = db.prepare(`SELECT id FROM accounts WHERE email_verification_token = ?`).get(token) as { id: string } | undefined;
  if (!acc) return res.status(400).json({ error: { code: 'INVALID_TOKEN', message: 'Verification token invalid.' } });
  db.prepare(`UPDATE accounts SET email_verified = 1, email_verification_token = NULL, updated_at = ? WHERE id = ?`).run(new Date().toISOString(), acc.id);
  res.json({ ok: true, message: 'Email verified successfully.' });
});

// 2FA setup / verify / disable
authRouter.post('/2fa/setup', requireAuth, (req: AuthenticatedRequest, res) => {
  const secret = generateTotpSecret();
  const db = getDb();
  db.prepare(`UPDATE accounts SET two_factor_secret = ?, updated_at = ? WHERE id = ?`).run(secret, new Date().toISOString(), req.account!.id);
  res.json({ secret, current_code_preview: computeTotpCode(secret) });
});

authRouter.post('/2fa/enable', requireAuth, (req: AuthenticatedRequest, res) => {
  const code = String(req.body?.code || '');
  const db = getDb();
  const acc = db.prepare(`SELECT two_factor_secret FROM accounts WHERE id = ?`).get(req.account!.id) as { two_factor_secret: string | null };
  if (!acc?.two_factor_secret || !verifyTotpCode(acc.two_factor_secret, code)) {
    return res.status(400).json({ error: { code: 'INVALID_2FA', message: 'Invalid 6-digit verification code.' } });
  }
  db.prepare(`UPDATE accounts SET two_factor_enabled = 1, updated_at = ? WHERE id = ?`).run(new Date().toISOString(), req.account!.id);
  logSecurityEvent({ ownerId: req.account!.id, severity: 'info', category: 'auth', title: '2FA enabled', description: 'Two-factor authentication was activated.', ipAddress: req.ip });
  res.json({ ok: true });
});

authRouter.post('/2fa/disable', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE accounts SET two_factor_enabled = 0, two_factor_secret = NULL, updated_at = ? WHERE id = ?`).run(new Date().toISOString(), req.account!.id);
  logSecurityEvent({ ownerId: req.account!.id, severity: 'warning', category: 'auth', title: '2FA disabled', description: 'Two-factor authentication was turned off.', ipAddress: req.ip });
  res.json({ ok: true });
});

// Sessions
authRouter.get('/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const sessions = db
    .prepare(`SELECT id, device_label, user_agent, ip_address, expires_at, revoked_at, created_at, last_used_at FROM account_sessions WHERE account_id = ? ORDER BY last_used_at DESC LIMIT 30`)
    .all(req.account!.id) as Array<Record<string, any>>;
  res.json({ sessions: sessions.map((s) => ({ ...s, is_current: s.id === req.sessionId })) });
});

authRouter.delete('/sessions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE account_sessions SET revoked_at = ? WHERE id = ? AND account_id = ?`).run(new Date().toISOString(), String(req.params.id), req.account!.id);
  res.json({ ok: true });
});

// API Keys management
authRouter.get('/api-keys', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const keys = (db
    .prepare(`SELECT id, name, key_prefix, scopes_json, status, rate_limit_per_min, last_used_at, expires_at, created_at FROM api_keys WHERE owner_id = ? ORDER BY created_at DESC`)
    .all(req.account!.id) as Array<Record<string, any>>).map((k) => ({ ...k, scopes: JSON.parse(k.scopes_json || '[]') }));
  res.json({ api_keys: keys });
});

authRouter.post('/api-keys', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(80),
      scopes: z.array(z.string()).min(1).default(['read', 'write', 'licenses', 'scripts', 'analytics']),
      rate_limit_per_min: z.number().int().min(10).max(5000).default(120),
    });
    const data = schema.parse(req.body);
    const { fullKey, prefix, hash } = generateApiKey();
    const id = generateId('key');
    const db = getDb();
    db.prepare(`
      INSERT INTO api_keys (id, owner_id, name, key_prefix, key_hash, scopes_json, status, rate_limit_per_min, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(id, req.account!.id, data.name, prefix, hash, JSON.stringify(data.scopes), data.rate_limit_per_min, new Date().toISOString());

    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'api_key.created', targetType: 'api_key', targetId: id, details: { name: data.name }, ipAddress: req.ip });
    res.status(201).json({ api_key: { id, name: data.name, key_prefix: prefix, scopes: data.scopes, status: 'active', rate_limit_per_min: data.rate_limit_per_min, secret_once: fullKey } });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to create API key.' } });
    }
  }
});

authRouter.post('/api-keys/:id/rotate', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const existing = db.prepare(`SELECT id, name FROM api_keys WHERE id = ? AND owner_id = ?`).get(String(req.params.id), req.account!.id) as { id: string; name: string } | undefined;
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API key not found.' } });
  const { fullKey, prefix, hash } = generateApiKey();
  db.prepare(`UPDATE api_keys SET key_prefix = ?, key_hash = ?, status = 'active' WHERE id = ?`).run(prefix, hash, existing.id);
  logSecurityEvent({ ownerId: req.account!.id, severity: 'info', category: 'api', title: 'API key rotated', description: `Key "${existing.name}" was rotated.`, ipAddress: req.ip });
  res.json({ id: existing.id, key_prefix: prefix, secret_once: fullKey });
});

authRouter.delete('/api-keys/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`DELETE FROM api_keys WHERE id = ? AND owner_id = ?`).run(String(req.params.id), req.account!.id);
  logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'api_key.revoked', targetType: 'api_key', targetId: String(req.params.id), ipAddress: req.ip });
  res.json({ ok: true });
});

authRouter.delete('/account', requireAuth, (req: AuthenticatedRequest, res) => {
  const confirm = String(req.body?.confirmation || '');
  if (confirm !== 'DELETE') {
    return res.status(400).json({ error: { code: 'CONFIRM_REQUIRED', message: 'Type DELETE to confirm account deletion.' } });
  }
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`UPDATE accounts SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?`).run(now, now, req.account!.id);
  db.prepare(`UPDATE account_sessions SET revoked_at = ? WHERE account_id = ?`).run(now, req.account!.id);
  clearSessionCookie(res);
  res.json({ ok: true, message: 'Account deleted.' });
});
