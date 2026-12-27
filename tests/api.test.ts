import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';

process.env.KEYWARD_DB_PATH = ':memory:';

import { createApp } from '../server/index.js';
import { closeDb } from '../server/db.js';

let server: http.Server;
let baseUrl: string;
let devToken = '';
let dev2Token = '';
let adminToken = '';
let apiKey = '';
let createdProjectId = '';
let createdLicenseId = '';
let createdLicenseKey = '';
let createdScriptId = '';
let createdBackupId = '';

async function req(path: string, opts: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...((opts.headers as Record<string, string>) || {}),
    },
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, json };
}

before(async () => {
  const app = createApp();
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(() => {
  server?.close();
  closeDb();
});

describe('Keyward Full-Stack API Verification', () => {
  it('public health, plans, and status return real DB data', async () => {
    const h = await req('/api/public/health');
    assert.equal(h.status, 200);
    assert.equal(h.json.status, 'operational');

    const p = await req('/api/public/plans');
    assert.equal(p.status, 200);
    assert.ok(p.json.plans.length >= 4);

    const s = await req('/api/public/status');
    assert.equal(s.status, 200);
    assert.equal(s.json.overall, 'operational');
  });

  it('authenticates seeded demo developer and owner admin', async () => {
    const dev = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'demo@keyward.dev', password: 'Demo1234!' }),
    });
    assert.equal(dev.status, 200);
    assert.ok(dev.json.token);
    devToken = dev.json.token;

    const adm = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@keyward.dev', password: 'Admin1234!' }),
    });
    assert.equal(adm.status, 200);
    adminToken = adm.json.token;
  });

  it('blocks developer from admin console', async () => {
    const r = await req('/api/admin/overview', {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(r.status, 403);

    const ok = await req('/api/admin/overview', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.json.stats.total_developers >= 2);
  });

  it('enforces strict tenant isolation across developers', async () => {
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'tenant2@example.com',
        username: 'tenant_two',
        password: 'Password123!',
      }),
    });
    assert.equal(reg.status, 201);
    dev2Token = reg.json.token;

    // Tenant 2 must NOT see demo developer's projects
    const projRes = await req('/api/projects', {
      headers: { Authorization: `Bearer ${dev2Token}` },
    });
    assert.equal(projRes.status, 200);
    assert.equal(projRes.json.projects.length, 0);

    // Tenant 2 must get 404 when accessing demo developer's project directly
    const direct = await req('/api/projects/proj_aurora_hub', {
      headers: { Authorization: `Bearer ${dev2Token}` },
    });
    assert.equal(direct.status, 404);
  });

  it('creates project, script, version, and toggles kill switch', async () => {
    const proj = await req('/api/projects', {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ name: 'Test Workspace', category: 'Testing' }),
    });
    assert.equal(proj.status, 201);
    createdProjectId = proj.json.project.id;

    const scr = await req('/api/scripts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        project_id: createdProjectId,
        name: 'test_agent.luau',
        version: '1.0.0',
        content: 'return { ok = true }',
      }),
    });
    assert.equal(scr.status, 201);
    createdScriptId = scr.json.script.id;

    const ks = await req(`/api/scripts/${createdScriptId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ kill_switch: true }),
    });
    assert.equal(ks.status, 200);
    assert.equal(ks.json.script.kill_switch, 1);
  });

  it('creates license, redeems publicly, prevents duplicate redemption, bans, and resets HWID', async () => {
    const lic = await req('/api/licenses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        project_id: createdProjectId,
        license_type: 'temporary',
        duration_days: 30,
      }),
    });
    assert.equal(lic.status, 201);
    createdLicenseId = lic.json.license.id;
    createdLicenseKey = lic.json.license.license_key;

    const redeem1 = await req('/api/public/redeem', {
      method: 'POST',
      body: JSON.stringify({ license_key: createdLicenseKey, username: 'alice_buyer' }),
    });
    assert.equal(redeem1.status, 200);
    assert.equal(redeem1.json.ok, true);

    const redeemDup = await req('/api/public/redeem', {
      method: 'POST',
      body: JSON.stringify({ license_key: createdLicenseKey, username: 'bob_dup' }),
    });
    assert.equal(redeemDup.status, 409);

    const reset = await req('/api/devices/reset', {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ license_id: createdLicenseId, reason: 'Test reset', force: true }),
    });
    assert.equal(reset.status, 200);

    const ban = await req(`/api/licenses/${createdLicenseId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ status: 'banned', ban_reason: 'Automated test' }),
    });
    assert.equal(ban.status, 200);
    assert.equal(ban.json.license.status, 'banned');
  });

  it('encrypts and decrypts Source Locker backup with AES-256-GCM', async () => {
    const secretSource = 'local Secret = "Keyward-AES-256-GCM-Verified"\nreturn Secret';
    const created = await req('/api/locker', {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        name: 'Locked Test File',
        filename: 'secret.luau',
        project_id: createdProjectId,
        content: secretSource,
        passphrase: 'MyStrongPassphrase!99',
      }),
    });
    assert.equal(created.status, 201);
    createdBackupId = created.json.backup.id;

    const badPass = await req(`/api/locker/${createdBackupId}/decrypt`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ passphrase: 'wrong' }),
    });
    assert.equal(badPass.status, 403);

    const okDec = await req(`/api/locker/${createdBackupId}/decrypt`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ passphrase: 'MyStrongPassphrase!99' }),
    });
    assert.equal(okDec.status, 200);
    assert.equal(okDec.json.content, secretSource);
  });

  it('creates scoped API key and calls /api/v1/projects and /api/v1/licenses', async () => {
    const k = await req('/api/auth/api-keys', {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ name: 'CI Test Key', scopes: ['read', 'licenses'] }),
    });
    assert.equal(k.status, 201);
    apiKey = k.json.api_key.secret_once;

    const v1Proj = await req('/api/v1/projects', { headers: { 'X-API-Key': apiKey } });
    assert.equal(v1Proj.status, 200);
    assert.ok(v1Proj.headers.get('x-request-id'));
    assert.ok(v1Proj.headers.get('x-ratelimit-limit'));

    const v1Lic = await req('/api/v1/licenses', {
      method: 'POST',
      headers: { 'X-API-Key': apiKey },
      body: JSON.stringify({ project_id: createdProjectId, duration_days: 7 }),
    });
    assert.equal(v1Lic.status, 201);
    assert.ok(v1Lic.json.data.license_key.startsWith('KW-'));
  });
});
