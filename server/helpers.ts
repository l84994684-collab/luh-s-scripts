import { getDb } from './db.js';
import { generateId, signWebhookPayload } from './crypto.js';

export interface PlanLimits {
  id: string;
  slug: string;
  name: string;
  max_projects: number;
  max_scripts_per_project: number;
  max_active_licenses: number;
  max_api_requests_monthly: number;
  max_webhooks: number;
  allow_monetization: number;
  allow_advanced_analytics: number;
  allow_source_locker: number;
  allow_custom_branding: number;
}

export function getAccountPlan(accountId: string): PlanLimits {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT p.* FROM subscriptions s
       JOIN plans p ON p.id = s.plan_id
       WHERE s.account_id = ? AND s.status IN ('active', 'trialing', 'grace_period')
       LIMIT 1`
    )
    .get(accountId) as unknown as PlanLimits | undefined;
  if (row) return row;

  const fallback = db
    .prepare(`SELECT * FROM plans ORDER BY sort_order ASC LIMIT 1`)
    .get() as unknown as PlanLimits | undefined;
  if (fallback) return fallback;

  return {
    id: 'plan_basic',
    slug: 'basic',
    name: 'Basic',
    max_projects: 1,
    max_scripts_per_project: 5,
    max_active_licenses: 100,
    max_api_requests_monthly: 10000,
    max_webhooks: 2,
    allow_monetization: 0,
    allow_advanced_analytics: 0,
    allow_source_locker: 1,
    allow_custom_branding: 0,
  };
}

export function getAccountUsage(accountId: string) {
  const db = getDb();
  const projects = (
    db.prepare(`SELECT COUNT(*) as c FROM projects WHERE owner_id = ? AND deleted_at IS NULL`).get(accountId) as { c: number }
  ).c;
  const scripts = (
    db.prepare(`SELECT COUNT(*) as c FROM scripts WHERE owner_id = ? AND deleted_at IS NULL`).get(accountId) as { c: number }
  ).c;
  const activeLicenses = (
    db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ? AND status IN ('active', 'unclaimed', 'reset')`).get(accountId) as { c: number }
  ).c;
  const webhooks = (
    db.prepare(`SELECT COUNT(*) as c FROM webhooks WHERE owner_id = ?`).get(accountId) as { c: number }
  ).c;
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const apiRequestsMonthly = (
    db.prepare(`SELECT COUNT(*) as c FROM api_requests WHERE owner_id = ? AND created_at >= ?`).get(accountId, monthStart.toISOString()) as { c: number }
  ).c;

  return { projects, scripts, activeLicenses, webhooks, apiRequestsMonthly };
}

export function logAudit(params: {
  ownerId?: string | null;
  actorId?: string | null;
  actorName?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO audit_logs (id, owner_id, actor_id, actor_name, action, target_type, target_id, details_json, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('aud'),
      params.ownerId ?? null,
      params.actorId ?? null,
      params.actorName ?? 'System',
      params.action,
      params.targetType ?? '',
      params.targetId ?? '',
      JSON.stringify(params.details ?? {}),
      params.ipAddress ?? '',
      new Date().toISOString()
    );
  } catch {
    // Do not break primary operation on audit failure
  }
}

export function logSecurityEvent(params: {
  ownerId?: string | null;
  severity: 'info' | 'warning' | 'critical';
  category: string;
  title: string;
  description: string;
  ipAddress?: string;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO security_events (id, owner_id, severity, category, title, description, ip_address, resolved, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      generateId('sec'),
      params.ownerId ?? null,
      params.severity,
      params.category,
      params.title,
      params.description,
      params.ipAddress ?? '',
      new Date().toISOString()
    );
  } catch {
    // ignore
  }
}

export function pushNotification(params: {
  ownerId: string;
  type: string;
  title: string;
  message: string;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO notifications (id, owner_id, type, title, message, is_read, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run(generateId('ntf'), params.ownerId, params.type, params.title, params.message, new Date().toISOString());
  } catch {
    // ignore
  }
}

export function addLicenseEvent(params: {
  licenseId: string;
  ownerId: string;
  eventType: string;
  description: string;
  actorId?: string | null;
  actorName?: string;
  metadata?: Record<string, unknown>;
}): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO license_events (id, license_id, owner_id, event_type, description, actor_id, actor_name, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId('lev'),
    params.licenseId,
    params.ownerId,
    params.eventType,
    params.description,
    params.actorId ?? null,
    params.actorName ?? 'System',
    JSON.stringify(params.metadata ?? {}),
    new Date().toISOString()
  );
}

export async function dispatchWebhooks(
  ownerId: string,
  eventType: string,
  data: Record<string, unknown>,
  projectId?: string | null
): Promise<void> {
  const db = getDb();
  const hooks = db
    .prepare(
      `SELECT * FROM webhooks WHERE owner_id = ? AND enabled = 1 AND (project_id IS NULL OR project_id = '' OR project_id = ?)`
    )
    .all(ownerId, projectId ?? '') as Array<{
    id: string;
    url: string;
    secret: string;
    events_json: string;
  }>;

  for (const hook of hooks) {
    let events: string[] = [];
    try {
      events = JSON.parse(hook.events_json);
    } catch {
      events = [];
    }
    if (!events.includes('*') && !events.includes(eventType)) continue;

    const timestamp = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({
      id: generateId('evt'),
      event: eventType,
      timestamp,
      data,
    });
    const signature = signWebhookPayload(hook.secret, timestamp, payload);

    // Record delivery; perform real HTTP fetch with short timeout when URL is not example.com
    let status = 'delivered';
    let responseStatus = 200;
    let responseBody = 'Accepted (simulated endpoint)';
    try {
      if (hook.url.includes('example.com') || hook.url.includes('example.org')) {
        status = 'delivered';
        responseStatus = 200;
        responseBody = 'Delivered (sandbox target)';
      } else {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const res = await fetch(hook.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Keyward-Event': eventType,
            'X-Keyward-Timestamp': String(timestamp),
            'X-Keyward-Signature': `v1=${signature}`,
          },
          body: payload,
          signal: controller.signal,
        });
        clearTimeout(timer);
        responseStatus = res.status;
        responseBody = (await res.text()).slice(0, 500) || res.statusText;
        status = res.ok ? 'delivered' : 'failed';
      }
    } catch (err) {
      status = 'failed';
      responseStatus = 0;
      responseBody = err instanceof Error ? err.message : 'Delivery error';
    }

    db.prepare(`
      INSERT INTO webhook_deliveries (id, webhook_id, owner_id, event_type, payload_json, status, response_status, response_body, attempts, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(generateId('whd'), hook.id, ownerId, eventType, payload, status, responseStatus, responseBody, new Date().toISOString());
  }
}

export function computeLicenseStatus(row: { status: string; expires_at: string | null }): string {
  if (['banned', 'revoked'].includes(row.status)) return row.status;
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
    return 'expired';
  }
  return row.status;
}

export function safeCsvCell(value: unknown): string {
  const s = String(value ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function getPlatformSetting(key: string, fallback = ''): string {
  const db = getDb();
  const row = db.prepare(`SELECT value FROM platform_settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}
