import { getDb } from './db.js';
import {
  encryptAesGcm,
  generateApiKey,
  generateId,
  generateInviteCode,
  generateLicenseKey,
  hashPassword,
  sha256,
} from './crypto.js';

function daysAgoIso(days: number, hourOffset = 0): string {
  const d = new Date(Date.now() - days * 86400_000 - hourOffset * 3600_000);
  return d.toISOString();
}

function daysFromNowIso(days: number): string {
  const d = new Date(Date.now() + days * 86400_000);
  return d.toISOString();
}

export function seedDatabase(): void {
  const db = getDb();
  const existingPlan = db.prepare('SELECT id FROM plans LIMIT 1').get();
  if (existingPlan) return;

  const now = new Date().toISOString();

  // 1. Seed Plans (fully configurable via Admin Dashboard)
  const plans = [
    {
      id: 'plan_basic',
      slug: 'basic',
      name: 'Basic',
      description: 'Essential script licensing for solo developers launching their first product.',
      price_monthly_cents: 0,
      price_yearly_cents: 0,
      max_projects: 1,
      max_scripts_per_project: 5,
      max_active_licenses: 100,
      max_api_requests_monthly: 10000,
      max_webhooks: 2,
      allow_monetization: 0,
      allow_advanced_analytics: 0,
      allow_source_locker: 1,
      allow_custom_branding: 0,
      features: [
        '1 active project',
        'Up to 5 scripts per project',
        '100 active licenses',
        'Basic REST API (10k req/mo)',
        'Discord bot integration',
        'Basic analytics & audit logs',
      ],
      sort_order: 1,
    },
    {
      id: 'plan_premium',
      slug: 'premium',
      name: 'Premium',
      description: 'Multi-project management, webhooks, monetization checkpoints, and deep analytics.',
      price_monthly_cents: 1900,
      price_yearly_cents: 18000,
      max_projects: 5,
      max_scripts_per_project: 25,
      max_active_licenses: 2500,
      max_api_requests_monthly: 150000,
      max_webhooks: 15,
      allow_monetization: 1,
      allow_advanced_analytics: 1,
      allow_source_locker: 1,
      allow_custom_branding: 0,
      features: [
        'Up to 5 projects',
        '25 scripts per project',
        '2,500 active licenses',
        'Full REST API (150k req/mo)',
        'Signed webhooks & retries',
        'Monetization & reward campaigns',
        'Advanced analytics timelines',
      ],
      sort_order: 2,
    },
    {
      id: 'plan_pro',
      slug: 'pro',
      name: 'Pro',
      description: 'High-volume distribution with advanced project controls and priority support.',
      price_monthly_cents: 4900,
      price_yearly_cents: 46800,
      max_projects: 20,
      max_scripts_per_project: 100,
      max_active_licenses: 25000,
      max_api_requests_monthly: 1000000,
      max_webhooks: 50,
      allow_monetization: 1,
      allow_advanced_analytics: 1,
      allow_source_locker: 1,
      allow_custom_branding: 1,
      features: [
        'Up to 20 projects',
        '100 scripts per project',
        '25,000 active licenses',
        '1M API requests / month',
        'Multiple Discord servers & roles',
        'Custom Discord panel branding',
        'Priority support & SLA',
      ],
      sort_order: 3,
    },
    {
      id: 'plan_enterprise',
      slug: 'enterprise',
      name: 'Enterprise',
      description: 'Custom limits, dedicated infrastructure, granular permissions, and bespoke billing.',
      price_monthly_cents: 14900,
      price_yearly_cents: 142800,
      max_projects: 999,
      max_scripts_per_project: 999,
      max_active_licenses: 500000,
      max_api_requests_monthly: 10000000,
      max_webhooks: 250,
      allow_monetization: 1,
      allow_advanced_analytics: 1,
      allow_source_locker: 1,
      allow_custom_branding: 1,
      features: [
        'Unlimited-scale projects & scripts',
        '500,000+ active licenses',
        '10M+ API requests / month',
        'Custom RBAC & audit retention',
        'Dedicated onboarding & support',
        'Custom invoicing & SLA',
      ],
      sort_order: 4,
    },
  ];

  const insertPlan = db.prepare(`
    INSERT INTO plans (
      id, slug, name, description, price_monthly_cents, price_yearly_cents,
      max_projects, max_scripts_per_project, max_active_licenses, max_api_requests_monthly,
      max_webhooks, allow_monetization, allow_advanced_analytics, allow_source_locker,
      allow_custom_branding, features_json, is_active, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `);

  for (const p of plans) {
    insertPlan.run(
      p.id,
      p.slug,
      p.name,
      p.description,
      p.price_monthly_cents,
      p.price_yearly_cents,
      p.max_projects,
      p.max_scripts_per_project,
      p.max_active_licenses,
      p.max_api_requests_monthly,
      p.max_webhooks,
      p.allow_monetization,
      p.allow_advanced_analytics,
      p.allow_source_locker,
      p.allow_custom_branding,
      JSON.stringify(p.features),
      p.sort_order,
      now,
      now
    );
  }

  // 2. Platform settings
  const insertSetting = db.prepare(
    'INSERT OR REPLACE INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)'
  );
  insertSetting.run('registration_mode', 'open', now); // 'open' or 'invite_only'
  insertSetting.run('platform_name', 'Keyward', now);
  insertSetting.run('maintenance_mode', 'false', now);
  insertSetting.run('require_email_verification', 'false', now);

  // 3. Seed Owner Admin & Demo Developer Accounts
  const adminId = 'acc_owner_admin';
  const devId = 'acc_demo_dev';

  const insertAcc = db.prepare(`
    INSERT INTO accounts (
      id, email, username, password_hash, role, status, email_verified,
      avatar_color, bio, discord_id, notification_prefs_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?, ?, ?)
  `);

  insertAcc.run(
    adminId,
    'admin@keyward.dev',
    'keyward_owner',
    hashPassword('Admin1234!'),
    'admin',
    '#ec4899',
    'Keyward platform administrator and operations lead.',
    '100000000000000001',
    JSON.stringify({ security: true, license: true, script: true, billing: true, system: true }),
    daysAgoIso(90),
    now
  );

  insertAcc.run(
    devId,
    'demo@keyward.dev',
    'nova_studios',
    hashPassword('Demo1234!'),
    'developer',
    '#6366f1',
    'Independent software studio distributing Lua & Luau tooling with Keyward.',
    '248192041234567890',
    JSON.stringify({ security: true, license: true, script: true, billing: true, system: true }),
    daysAgoIso(45),
    now
  );

  // Subscriptions
  const insertSub = db.prepare(`
    INSERT INTO subscriptions (
      id, account_id, plan_id, status, billing_cycle,
      current_period_start, current_period_end, cancel_at_period_end, created_at, updated_at
    ) VALUES (?, ?, ?, 'active', 'monthly', ?, ?, 0, ?, ?)
  `);
  insertSub.run('sub_admin', adminId, 'plan_enterprise', daysAgoIso(10), daysFromNowIso(20), now, now);
  insertSub.run('sub_dev', devId, 'plan_pro', daysAgoIso(12), daysFromNowIso(18), now, now);

  // Billing history
  const insertBill = db.prepare(`
    INSERT INTO billing_records (
      id, account_id, subscription_id, invoice_number, plan_name, amount_cents, currency, status, description, paid_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'USD', 'paid', ?, ?, ?)
  `);
  insertBill.run(generateId('inv'), devId, 'sub_dev', 'KW-INV-2026-001', 'Pro', 4900, 'Pro Monthly Subscription', daysAgoIso(42), daysAgoIso(42));
  insertBill.run(generateId('inv'), devId, 'sub_dev', 'KW-INV-2026-002', 'Pro', 4900, 'Pro Monthly Subscription', daysAgoIso(12), daysAgoIso(12));
  insertBill.run(generateId('inv'), adminId, 'sub_admin', 'KW-INV-2026-003', 'Enterprise', 14900, 'Enterprise Monthly Subscription', daysAgoIso(10), daysAgoIso(10));

  // Invitations
  const insertInv = db.prepare(`
    INSERT INTO invitations (id, code, created_by, max_uses, uses_count, expires_at, revoked, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
  `);
  insertInv.run(generateId('invc'), 'INV-KEYW-2026-ALPHA', adminId, 10, 1, daysFromNowIso(60), 'Early access cohort', daysAgoIso(20));
  insertInv.run(generateId('invc'), generateInviteCode(), adminId, 5, 0, daysFromNowIso(30), 'Partner invite pool', daysAgoIso(5));

  // 4. Seed Projects for demo developer
  const proj1 = 'proj_aurora_hub';
  const proj2 = 'proj_vortex_tools';
  const insertProj = db.prepare(`
    INSERT INTO projects (
      id, owner_id, name, slug, description, icon, category,
      logs_webhook, alerts_webhook, hwid_reset_enabled, hwid_reset_cooldown_hours,
      default_license_duration_days, default_user_role, visibility, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'buyer', 'private', 'active', ?, ?)
  `);
  insertProj.run(
    proj1,
    devId,
    'Aurora Suite',
    'aurora-suite',
    'Modular Luau utility suite with versioned cloud distribution and automated license verification.',
    'sparkles',
    'Developer Tools',
    'https://discord.com/api/webhooks/example/logs',
    'https://discord.com/api/webhooks/example/alerts',
    24,
    30,
    daysAgoIso(40),
    now
  );
  insertProj.run(
    proj2,
    devId,
    'Vortex Telemetry',
    'vortex-telemetry',
    'Lightweight runtime diagnostics and performance profiler licensed per workspace.',
    'activity',
    'Analytics',
    '',
    '',
    12,
    90,
    daysAgoIso(22),
    now
  );

  // 5. Seed Scripts & Versions
  const scr1 = 'scr_aurora_core';
  const scr2 = 'scr_aurora_ui';
  const scr3 = 'scr_vortex_agent';

  const insertScript = db.prepare(`
    INSERT INTO scripts (
      id, project_id, owner_id, name, description, icon, current_version, script_type,
      visibility, access_requirements, status, kill_switch, setting_ffa, setting_silent_mode,
      setting_heartbeat, setting_lightning_mode, setting_prefer_v4_loader, execution_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active_license', 'active', 0, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertScript.run(scr1, proj1, devId, 'aurora_core.luau', 'Core runtime module with heartbeat verification and secure config loader.', 'cpu', '2.4.1', 'luau', 'licensed', 0, 0, 1, 1, 1, 14820, daysAgoIso(39), now);
  insertScript.run(scr2, proj1, devId, 'aurora_public_sdk.lua', 'Public helper SDK exposing documented utility wrappers.', 'code', '1.2.0', 'lua', 'public', 1, 0, 0, 0, 1, 5412, daysAgoIso(30), now);
  insertScript.run(scr3, proj2, devId, 'vortex_agent.luau', 'Telemetry collector agent with silent diagnostic mode.', 'terminal', '1.8.0', 'luau', 'licensed', 0, 1, 1, 0, 1, 6190, daysAgoIso(20), now);

  const insertVer = db.prepare(`
    INSERT INTO script_versions (
      id, script_id, version, filename, content, file_size, changelog, dev_notes, status, author_id, author_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, 'nova_studios', ?)
  `);
  const s1v1 = `-- Aurora Core v2.4.0\nlocal Aurora = { version = "2.4.0" }\nfunction Aurora.verify(session)\n  assert(session and session.token, "Missing session token")\n  return { ok = true, version = Aurora.version }\nend\nreturn Aurora\n`;
  const s1v2 = `-- Aurora Core v2.4.1\nlocal Aurora = { version = "2.4.1", heartbeat = true }\nfunction Aurora.verify(session)\n  assert(session and session.token, "Missing session token")\n  return { ok = true, version = Aurora.version, mode = "lightning" }\nend\nreturn Aurora\n`;
  insertVer.run(generateId('ver'), scr1, '2.4.0', 'aurora_core_2.4.0.luau', s1v1, s1v1.length, 'Added structured session token assertion.', 'Stable baseline', devId, daysAgoIso(14));
  insertVer.run(generateId('ver'), scr1, '2.4.1', 'aurora_core_2.4.1.luau', s1v2, s1v2.length, 'Enabled heartbeat verification and Lightning profile.', 'Recommended release', devId, daysAgoIso(3));

  const s2v1 = `-- Aurora Public SDK v1.2.0\nlocal SDK = { name = "Aurora SDK", ffa = true }\nreturn SDK\n`;
  insertVer.run(generateId('ver'), scr2, '1.2.0', 'aurora_public_sdk.lua', s2v1, s2v1.length, 'Initial public SDK release.', 'Open to all developers', devId, daysAgoIso(10));

  const s3v1 = `-- Vortex Agent v1.8.0\nlocal Agent = { version = "1.8.0", silent = true }\nreturn Agent\n`;
  insertVer.run(generateId('ver'), scr3, '1.8.0', 'vortex_agent.luau', s3v1, s3v1.length, 'Reduced memory footprint and added silent mode.', 'Production', devId, daysAgoIso(5));

  // 6. Seed Licenses & Devices
  const sampleLicenses = [
    { project: proj1, user: 'usr_1001', discord: '381920491029384712', username: 'aria_chen', type: 'permanent', status: 'active', days: null, execs: 412, resets: 0, note: 'Founding supporter' },
    { project: proj1, user: 'usr_1002', discord: '492019384712901823', username: 'marcus_dev', type: 'premium', status: 'active', days: 24, execs: 289, resets: 1, note: 'Team seat #1' },
    { project: proj1, user: 'usr_1003', discord: '583910293847561029', username: 'kyle_m', type: 'temporary', status: 'active', days: 9, execs: 134, resets: 0, note: 'Monthly plan' },
    { project: proj1, user: 'usr_1004', discord: '674829102938475610', username: 'luna_builds', type: 'trial', status: 'active', days: 3, execs: 47, resets: 0, note: 'Reward campaign claim' },
    { project: proj1, user: 'usr_1005', discord: '', username: '', type: 'premium', status: 'unclaimed', days: 30, execs: 0, resets: 0, note: 'Partner giveaway key' },
    { project: proj1, user: 'usr_1006', discord: '785930192837465102', username: 'dev_old', type: 'temporary', status: 'expired', days: -6, execs: 98, resets: 2, note: 'Needs renewal' },
    { project: proj1, user: 'usr_1007', discord: '896041203948576213', username: 'blocked_acc', type: 'temporary', status: 'banned', days: 15, execs: 12, resets: 4, note: 'Repeated key sharing attempt' },
    { project: proj1, user: 'usr_1008', discord: '907152314059687324', username: 'soren_ui', type: 'premium', status: 'reset', days: 45, execs: 205, resets: 1, note: 'Awaiting new device' },
    { project: proj2, user: 'usr_2001', discord: '118263425162738495', username: 'elena_ops', type: 'permanent', status: 'active', days: null, execs: 521, resets: 0, note: 'Enterprise pilot' },
    { project: proj2, user: 'usr_2002', discord: '229374536273849506', username: 'tomas_k', type: 'custom', status: 'active', days: 60, execs: 184, resets: 0, note: 'Custom SLA' },
    { project: proj2, user: 'usr_2003', discord: '', username: '', type: 'free', status: 'unclaimed', days: 14, execs: 0, resets: 0, note: 'Docs sample key' },
    { project: proj2, user: 'usr_2004', discord: '330485647384950617', username: 'revoked_user', type: 'temporary', status: 'revoked', days: 20, execs: 5, resets: 0, note: 'Refunded order' },
  ];

  const insertLic = db.prepare(`
    INSERT INTO licenses (
      id, owner_id, project_id, license_key, user_id, discord_id, username,
      license_type, status, max_devices, execution_count, reset_count, note,
      expires_at, redeemed_at, last_activity_at, ban_reason, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertLicEvent = db.prepare(`
    INSERT INTO license_events (id, license_id, owner_id, event_type, description, actor_id, actor_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertDev = db.prepare(`
    INSERT INTO device_associations (id, license_id, project_id, owner_id, device_token, device_label, status, first_seen_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `);

  sampleLicenses.forEach((l, idx) => {
    const licId = generateId('lic');
    const key = idx === 4 ? 'KW-DEMO-FREE-2026-0001' : generateLicenseKey('KW');
    const expires = l.days === null ? null : daysFromNowIso(l.days);
    const redeemed = l.status !== 'unclaimed' ? daysAgoIso(18 - (idx % 10)) : null;
    const lastAct = l.execs > 0 ? daysAgoIso(idx % 5, idx) : null;
    insertLic.run(
      licId,
      devId,
      l.project,
      key,
      l.user,
      l.discord,
      l.username,
      l.type,
      l.status,
      l.execs,
      l.resets,
      l.note,
      expires,
      redeemed,
      lastAct,
      l.status === 'banned' ? 'Repeated key sharing attempt' : '',
      daysAgoIso(25 - idx),
      now
    );
    insertLicEvent.run(generateId('lev'), licId, devId, 'created', `License created (${l.type})`, devId, 'nova_studios', daysAgoIso(25 - idx));
    if (redeemed) {
      insertLicEvent.run(generateId('lev'), licId, devId, 'redeemed', `Redeemed by ${l.username}`, null, l.username, redeemed);
    }
    if (l.status === 'active') {
      insertDev.run(
        generateId('dev'),
        licId,
        l.project,
        devId,
        sha256(`device-${licId}`).slice(0, 24),
        `Client-Node-${idx + 1}`,
        redeemed || daysAgoIso(10),
        lastAct || now
      );
    }
  });

  // 7. Seed Execution Logs (for real DB-backed charts over 30 days)
  const insertExec = db.prepare(`
    INSERT INTO execution_logs (id, owner_id, project_id, script_id, status, error_code, client_version, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'v4.1.0', ?)
  `);
  for (let d = 29; d >= 0; d--) {
    const count = 8 + ((d * 7) % 15);
    for (let j = 0; j < count; j++) {
      const ok = !((d + j) % 11 === 0);
      const proj = j % 3 === 0 ? proj2 : proj1;
      const scr = proj === proj2 ? scr3 : j % 2 === 0 ? scr1 : scr2;
      insertExec.run(
        generateId('exe'),
        devId,
        proj,
        scr,
        ok ? 'success' : 'failed',
        ok ? '' : 'LICENSE_EXPIRED',
        daysAgoIso(d, j % 23)
      );
    }
  }

  // 8. Seed API Key & Request Logs
  const demoApi = generateApiKey();
  const keyId = generateId('key');
  db.prepare(`
    INSERT INTO api_keys (id, owner_id, name, key_prefix, key_hash, scopes_json, status, rate_limit_per_min, last_used_at, created_at)
    VALUES (?, ?, 'Production Backend Key', ?, ?, '["read","write","licenses","scripts","analytics"]', 'active', 120, ?, ?)
  `).run(keyId, devId, demoApi.prefix, demoApi.hash, daysAgoIso(0, 1), daysAgoIso(30));

  const insertReq = db.prepare(`
    INSERT INTO api_requests (id, owner_id, api_key_id, method, path, status_code, duration_ms, ip_address, request_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, '203.0.113.42', ?, ?)
  `);
  for (let d = 14; d >= 0; d--) {
    const n = 5 + (d % 6);
    for (let j = 0; j < n; j++) {
      insertReq.run(
        generateId('req'),
        devId,
        keyId,
        j % 4 === 0 ? 'POST' : 'GET',
        j % 4 === 0 ? '/api/v1/licenses' : '/api/v1/projects',
        j === 4 ? 429 : 200,
        18 + ((d * 5 + j * 11) % 65),
        generateId('rid'),
        daysAgoIso(d, j * 2)
      );
    }
  }

  // 9. Seed Discord configuration, server, roles
  const srvId = generateId('dsrv');
  db.prepare(`
    INSERT INTO discord_servers (id, owner_id, project_id, guild_id, guild_name, status, log_channel_id, notification_channel_id, created_at, updated_at)
    VALUES (?, ?, ?, '112233445566778899', 'Nova Studios Official', 'connected', '998877665544332211', '998877665544332222', ?, ?)
  `).run(srvId, devId, proj1, daysAgoIso(28), now);

  const insertRole = db.prepare(`
    INSERT INTO discord_roles (id, server_id, owner_id, role_type, role_id, role_name, auto_sync)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  insertRole.run(generateId('drole'), srvId, devId, 'admin', '5001001001', 'Project Admin');
  insertRole.run(generateId('drole'), srvId, devId, 'manager', '5001001002', 'Support Manager');
  insertRole.run(generateId('drole'), srvId, devId, 'buyer', '5001001003', 'Verified Buyer');
  insertRole.run(generateId('drole'), srvId, devId, 'trial', '5001001004', 'Trial Access');
  insertRole.run(generateId('drole'), srvId, devId, 'expired', '5001001005', 'Expired License');

  db.prepare(`
    INSERT INTO discord_configurations (id, owner_id, bot_connected, wizard_step, updated_at)
    VALUES (?, ?, 1, 10, ?)
  `).run(generateId('dcfg'), devId, now);

  // 10. Seed Webhooks & Deliveries
  const whId = generateId('wh');
  db.prepare(`
    INSERT INTO webhooks (id, owner_id, project_id, name, url, secret, events_json, enabled, created_at, updated_at)
    VALUES (?, ?, ?, 'Primary Event Stream', 'https://hooks.example.com/keyward', 'whsec_demo_9f8a7b6c5d4e3f2a', ?, 1, ?, ?)
  `).run(
    whId,
    devId,
    proj1,
    JSON.stringify(['license.created', 'license.redeemed', 'license.banned', 'device.reset', 'script.updated']),
    daysAgoIso(20),
    now
  );
  db.prepare(`
    INSERT INTO webhook_deliveries (id, webhook_id, owner_id, event_type, payload_json, status, response_status, response_body, attempts, created_at)
    VALUES (?, ?, ?, 'license.redeemed', ?, 'delivered', 200, 'OK', 1, ?)
  `).run(generateId('whd'), whId, devId, JSON.stringify({ event: 'license.redeemed', project: 'aurora-suite' }), daysAgoIso(1));
  db.prepare(`
    INSERT INTO webhook_deliveries (id, webhook_id, owner_id, event_type, payload_json, status, response_status, response_body, attempts, created_at)
    VALUES (?, ?, ?, 'script.updated', ?, 'failed', 503, 'Upstream timeout', 2, ?)
  `).run(generateId('whd'), whId, devId, JSON.stringify({ event: 'script.updated', version: '2.4.1' }), daysAgoIso(3));

  // 11. Seed Reward Campaign
  db.prepare(`
    INSERT INTO reward_campaigns (
      id, owner_id, project_id, name, reward_type, reward_duration_hours,
      max_redemptions, redemptions_count, checkpoints_required, provider_name,
      cooldown_hours, status, expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, 'Weekend Trial Pass', 'trial_access', 24, 1000, 142, 2, 'Keyward Verified Checkpoints', 12, 'active', ?, ?, ?)
  `).run(generateId('cmp'), devId, proj1, daysFromNowIso(45), daysAgoIso(15), now);

  // 12. Seed AES-256-GCM Encrypted Source Backup
  const backupSrc = `-- Aurora Core Encrypted Archive\nlocal Config = { region = "global", strictAuth = true }\nreturn Config\n`;
  const enc = encryptAesGcm(backupSrc);
  const metaEnc = encryptAesGcm(JSON.stringify({ project: 'Aurora Suite', note: 'Pre-2.4.1 golden backup' }));
  db.prepare(`
    INSERT INTO source_backups (
      id, owner_id, project_id, name, filename, version, encrypted_payload,
      nonce, auth_tag, kdf_salt, uses_custom_passphrase, file_size, checksum_sha256, metadata_encrypted, created_at
    ) VALUES (?, ?, ?, 'Aurora Core Golden Snapshot', 'aurora_core_v2.4.1.luau', 1, ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `).run(
    generateId('bak'),
    devId,
    proj1,
    enc.ciphertext,
    enc.nonce,
    enc.authTag,
    enc.salt,
    backupSrc.length,
    sha256(backupSrc),
    JSON.stringify(metaEnc),
    daysAgoIso(3)
  );

  // 13. Notifications, Audit Logs, Security Events, Announcements
  const insertNotif = db.prepare(`
    INSERT INTO notifications (id, owner_id, type, title, message, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertNotif.run(generateId('ntf'), devId, 'script', 'Script Updated', 'aurora_core.luau was updated to version 2.4.1.', 0, daysAgoIso(3));
  insertNotif.run(generateId('ntf'), devId, 'security', 'Device Reset Requested', 'License usr_1008 requested an authorized HWID reset.', 0, daysAgoIso(1));
  insertNotif.run(generateId('ntf'), devId, 'billing', 'Invoice Paid', 'Invoice KW-INV-2026-002 ($49.00) was settled successfully.', 1, daysAgoIso(12));

  const insertAudit = db.prepare(`
    INSERT INTO audit_logs (id, owner_id, actor_id, actor_name, action, target_type, target_id, details_json, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, '198.51.100.14', ?)
  `);
  insertAudit.run(generateId('aud'), devId, devId, 'nova_studios', 'script.version_published', 'script', scr1, JSON.stringify({ version: '2.4.1' }), daysAgoIso(3));
  insertAudit.run(generateId('aud'), devId, devId, 'nova_studios', 'license.banned', 'license', 'usr_1007', JSON.stringify({ reason: 'Repeated key sharing attempt' }), daysAgoIso(4));
  insertAudit.run(generateId('aud'), adminId, adminId, 'keyward_owner', 'platform.seeded', 'system', 'root', JSON.stringify({ version: '1.0.0' }), daysAgoIso(90));

  const insertSec = db.prepare(`
    INSERT INTO security_events (id, owner_id, severity, category, title, description, ip_address, resolved, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertSec.run(generateId('sec'), devId, 'warning', 'license', 'Repeated device mismatch blocked', 'Blocked 3 unauthorized device attempts for usr_1007.', '192.0.2.88', 1, daysAgoIso(4));
  insertSec.run(generateId('sec'), devId, 'info', 'auth', 'New session authenticated', 'Developer signed in from Windows Web Browser.', '198.51.100.14', 1, daysAgoIso(0, 2));
  insertSec.run(generateId('sec'), devId, 'warning', 'webhook', 'Webhook delivery retry triggered', 'Upstream returned HTTP 503 for script.updated event.', 'system', 0, daysAgoIso(3));

  db.prepare(`
    INSERT INTO platform_announcements (id, title, message, severity, is_active, created_by, created_at)
    VALUES (?, 'Keyward v4 Loader Profile Available', 'Projects can now enable Prefer V4 Loader and Lightning Mode with full heartbeat verification.', 'info', 1, ?, ?)
  `).run(generateId('ann'), adminId, daysAgoIso(7));
}
