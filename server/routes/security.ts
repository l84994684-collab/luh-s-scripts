import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const securityRouter = Router();
securityRouter.use(requireAuth);

securityRouter.get('/overview', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const ownerId = req.account!.id;
  const events = db.prepare(`SELECT * FROM security_events WHERE owner_id = ? ORDER BY created_at DESC LIMIT 50`).all(ownerId);
  const auditLogs = db.prepare(`SELECT * FROM audit_logs WHERE owner_id = ? ORDER BY created_at DESC LIMIT 60`).all(ownerId);
  const activeSessions = (db.prepare(`SELECT COUNT(*) as c FROM account_sessions WHERE account_id = ? AND revoked_at IS NULL AND expires_at > ?`).get(ownerId, new Date().toISOString()) as { c: number }).c;
  const unresolvedCount = (db.prepare(`SELECT COUNT(*) as c FROM security_events WHERE owner_id = ? AND resolved = 0`).get(ownerId) as { c: number }).c;
  const apiErrors24h = (db.prepare(`SELECT COUNT(*) as c FROM api_requests WHERE owner_id = ? AND status_code >= 400 AND created_at >= ?`).get(ownerId, new Date(Date.now() - 86400_000).toISOString()) as { c: number }).c;
  const bannedLicenses = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ? AND status = 'banned'`).get(ownerId) as { c: number }).c;

  res.json({
    summary: {
      active_sessions: activeSessions,
      unresolved_events: unresolvedCount,
      api_errors_24h: apiErrors24h,
      banned_licenses: bannedLicenses,
      two_factor_enabled: !!req.account!.two_factor_enabled,
    },
    events,
    audit_logs: auditLogs,
    policies: [
      { id: 'rbac', name: 'Role-Based Access Control', status: 'enforced', description: 'Strict separation between developer, manager, and administrator privileges.' },
      { id: 'tenant', name: 'Strict Tenant Isolation', status: 'enforced', description: 'Every database query scopes records to the authenticated account owner.' },
      { id: 'scrypt', name: 'scrypt Password Hashing', status: 'enforced', description: 'Passwords hashed with per-user cryptographic salts and timing-safe checks.' },
      { id: 'aes', name: 'AES-256-GCM Source Locker', status: 'enforced', description: 'Authenticated encryption with unique nonces and per-backup KDF salts.' },
      { id: 'hmac', name: 'Signed Webhook Delivery', status: 'enforced', description: 'HMAC-SHA256 signatures with timestamp headers for replay protection.' },
      { id: 'ratelimit', name: 'API Rate Limiting', status: 'enforced', description: 'Sliding-window rate limits with standard X-RateLimit response headers.' },
    ],
  });
});

securityRouter.patch('/events/:id/resolve', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE security_events SET resolved = 1 WHERE id = ? AND owner_id = ?`).run(String(req.params.id), req.account!.id);
  res.json({ ok: true });
});
