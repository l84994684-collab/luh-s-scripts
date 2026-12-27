import type { NextFunction, Request, Response } from 'express';
import { getDb } from './db.js';
import { generateId, sha256 } from './crypto.js';

export interface AuthAccount {
  id: string;
  email: string;
  username: string;
  role: 'developer' | 'admin';
  status: string;
  email_verified: number;
  two_factor_enabled: number;
  avatar_color: string;
  bio: string;
  discord_id: string | null;
}

export interface AuthenticatedRequest extends Request {
  requestId?: string;
  account?: AuthAccount;
  sessionId?: string;
  apiKey?: {
    id: string;
    owner_id: string;
    scopes: string[];
    rate_limit_per_min: number;
  };
}

// Simple in-memory sliding window rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(limitPerMin: number, keyPrefix = 'global') {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${req.apiKey?.id || req.account?.id || ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    const effectiveLimit = req.apiKey?.rate_limit_per_min || limitPerMin;

    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      res.setHeader('X-RateLimit-Limit', String(effectiveLimit));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, effectiveLimit - 1)));
      res.setHeader('X-RateLimit-Reset', String(Math.ceil((now + 60_000) / 1000)));
      return next();
    }

    bucket.count += 1;
    res.setHeader('X-RateLimit-Limit', String(effectiveLimit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, effectiveLimit - bucket.count)));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > effectiveLimit) {
      return res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please slow down and try again shortly.',
          requestId: req.requestId,
        },
      });
    }
    next();
  };
}

export function attachSecurityHeaders(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  req.requestId = generateId('req');
  res.setHeader('X-Request-Id', req.requestId);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('X-Keyward-API-Version', '2026-12-01');
  next();
}

export function extractCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }
  if (!token) {
    token = extractCookie(req, 'kw_session');
  }
  if (!token) {
    return res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Authentication required.', requestId: req.requestId },
    });
  }

  const db = getDb();
  const tokenHash = sha256(token);
  const session = db
    .prepare(
      `SELECT s.id as session_id, s.expires_at, s.revoked_at,
              a.id, a.email, a.username, a.role, a.status, a.email_verified,
              a.two_factor_enabled, a.avatar_color, a.bio, a.discord_id, a.deleted_at
       FROM account_sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = ?
       LIMIT 1`
    )
    .get(tokenHash) as unknown as (AuthAccount & { session_id: string; expires_at: string; revoked_at: string | null; deleted_at: string | null }) | undefined;

  if (!session || session.revoked_at || session.deleted_at) {
    return res.status(401).json({
      error: { code: 'SESSION_INVALID', message: 'Your session is invalid or has been revoked.', requestId: req.requestId },
    });
  }
  if (new Date(session.expires_at).getTime() < Date.now()) {
    return res.status(401).json({
      error: { code: 'SESSION_EXPIRED', message: 'Your session has expired. Please sign in again.', requestId: req.requestId },
    });
  }
  if (session.status !== 'active') {
    return res.status(403).json({
      error: { code: 'ACCOUNT_SUSPENDED', message: 'This account has been suspended.', requestId: req.requestId },
    });
  }

  db.prepare(`UPDATE account_sessions SET last_used_at = ? WHERE id = ?`).run(
    new Date().toISOString(),
    session.session_id
  );

  req.sessionId = session.session_id;
  req.account = {
    id: session.id,
    email: session.email,
    username: session.username,
    role: session.role,
    status: session.status,
    email_verified: session.email_verified,
    two_factor_enabled: session.two_factor_enabled,
    avatar_color: session.avatar_color,
    bio: session.bio,
    discord_id: session.discord_id,
  };
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.account?.role !== 'admin') {
      return res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Administrator privileges required.', requestId: req.requestId },
      });
    }
    next();
  });
}

export function requireApiKey(requiredScope?: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const start = Date.now();
    const rawKey =
      (req.headers['x-api-key'] as string | undefined) ||
      (req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : undefined);

    if (!rawKey) {
      return res.status(401).json({
        error: { code: 'API_KEY_MISSING', message: 'Provide an API key via X-API-Key header or Bearer token.', requestId: req.requestId },
      });
    }

    const db = getDb();
    const hash = sha256(rawKey);
    const keyRow = db
      .prepare(
        `SELECT k.*, a.email, a.username, a.role, a.status as acc_status, a.email_verified,
                a.two_factor_enabled, a.avatar_color, a.bio, a.discord_id
         FROM api_keys k
         JOIN accounts a ON a.id = k.owner_id
         WHERE k.key_hash = ? AND a.deleted_at IS NULL
         LIMIT 1`
      )
      .get(hash) as Record<string, any> | undefined;

    if (!keyRow || keyRow.status !== 'active' || keyRow.acc_status !== 'active') {
      return res.status(401).json({
        error: { code: 'API_KEY_INVALID', message: 'Invalid or revoked API key.', requestId: req.requestId },
      });
    }
    if (keyRow.expires_at && new Date(keyRow.expires_at).getTime() < Date.now()) {
      return res.status(401).json({
        error: { code: 'API_KEY_EXPIRED', message: 'API key has expired.', requestId: req.requestId },
      });
    }

    let scopes: string[] = [];
    try {
      scopes = JSON.parse(keyRow.scopes_json);
    } catch {
      scopes = [];
    }

    if (requiredScope && !scopes.includes('*') && !scopes.includes(requiredScope)) {
      return res.status(403).json({
        error: { code: 'INSUFFICIENT_SCOPE', message: `API key requires scope '${requiredScope}'.`, requestId: req.requestId },
      });
    }

    req.apiKey = {
      id: keyRow.id,
      owner_id: keyRow.owner_id,
      scopes,
      rate_limit_per_min: keyRow.rate_limit_per_min || 120,
    };
    req.account = {
      id: keyRow.owner_id,
      email: keyRow.email,
      username: keyRow.username,
      role: keyRow.role,
      status: keyRow.acc_status,
      email_verified: keyRow.email_verified,
      two_factor_enabled: keyRow.two_factor_enabled,
      avatar_color: keyRow.avatar_color,
      bio: keyRow.bio,
      discord_id: keyRow.discord_id,
    };

    db.prepare(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`).run(new Date().toISOString(), keyRow.id);

    res.on('finish', () => {
      try {
        db.prepare(`
          INSERT INTO api_requests (id, owner_id, api_key_id, method, path, status_code, duration_ms, ip_address, request_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId('reqlog'),
          keyRow.owner_id,
          keyRow.id,
          req.method,
          req.originalUrl.split('?')[0],
          res.statusCode,
          Date.now() - start,
          req.ip || '',
          req.requestId || generateId('rid'),
          new Date().toISOString()
        );
      } catch {
        // ignore logging errors
      }
    });

    next();
  };
}

export function handleZodError(err: unknown, res: Response, requestId?: string): boolean {
  if (err && typeof err === 'object' && 'issues' in err) {
    const issues = (err as { issues: Array<{ path: Array<string | number>; message: string }> }).issues;
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`).join('; '),
        details: issues,
        requestId,
      },
    });
    return true;
  }
  return false;
}
