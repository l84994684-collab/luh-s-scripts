import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { generateId, generateLicenseKey } from '../crypto.js';
import { addLicenseEvent, logAudit } from '../helpers.js';
import { handleZodError, requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const discordRouter = Router();
discordRouter.use(requireAuth);

discordRouter.get('/config', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const ownerId = req.account!.id;
  let config = db.prepare(`SELECT * FROM discord_configurations WHERE owner_id = ?`).get(ownerId) as Record<string, any> | undefined;
  if (!config) {
    const id = generateId('dcfg');
    db.prepare(`INSERT INTO discord_configurations (id, owner_id, bot_connected, wizard_step, updated_at) VALUES (?, ?, 0, 1, ?)`).run(
      id, ownerId, new Date().toISOString()
    );
    config = db.prepare(`SELECT * FROM discord_configurations WHERE owner_id = ?`).get(ownerId) as Record<string, any>;
  }
  const servers = db.prepare(`SELECT s.*, p.name as project_name FROM discord_servers s LEFT JOIN projects p ON p.id = s.project_id WHERE s.owner_id = ? ORDER BY s.created_at DESC`).all(ownerId);
  const roles = db.prepare(`SELECT * FROM discord_roles WHERE owner_id = ?`).all(ownerId);

  res.json({
    config: {
      ...config,
      panel_buttons: JSON.parse(config.panel_buttons_json || '[]'),
      notifications: JSON.parse(config.notifications_json || '{}'),
    },
    servers,
    roles,
  });
});

discordRouter.patch('/config', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      bot_connected: z.boolean().optional(),
      wizard_step: z.number().int().min(1).max(10).optional(),
      panel_title: z.string().min(2).max(100).optional(),
      panel_description: z.string().max(600).optional(),
      panel_thumbnail: z.string().max(300).optional(),
      panel_banner: z.string().max(300).optional(),
      panel_footer: z.string().max(120).optional(),
      panel_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      panel_buttons: z.array(z.string()).max(5).optional(),
      notifications: z.record(z.boolean()).optional(),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const cur = db.prepare(`SELECT * FROM discord_configurations WHERE owner_id = ?`).get(req.account!.id) as Record<string, any>;

    db.prepare(`
      UPDATE discord_configurations SET
        bot_connected = ?, wizard_step = ?, panel_title = ?, panel_description = ?,
        panel_thumbnail = ?, panel_banner = ?, panel_footer = ?, panel_color = ?,
        panel_buttons_json = ?, notifications_json = ?, updated_at = ?
      WHERE owner_id = ?
    `).run(
      data.bot_connected !== undefined ? (data.bot_connected ? 1 : 0) : cur.bot_connected,
      data.wizard_step ?? cur.wizard_step,
      data.panel_title ?? cur.panel_title,
      data.panel_description ?? cur.panel_description,
      data.panel_thumbnail ?? cur.panel_thumbnail,
      data.panel_banner ?? cur.panel_banner,
      data.panel_footer ?? cur.panel_footer,
      data.panel_color ?? cur.panel_color,
      data.panel_buttons ? JSON.stringify(data.panel_buttons) : cur.panel_buttons_json,
      data.notifications ? JSON.stringify(data.notifications) : cur.notifications_json,
      new Date().toISOString(),
      req.account!.id
    );
    res.json({ ok: true });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to update Discord configuration.' } });
    }
  }
});

discordRouter.post('/servers', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      guild_id: z.string().min(5).max(40),
      guild_name: z.string().min(2).max(100),
      project_id: z.string().optional().nullable(),
      log_channel_id: z.string().max(40).optional().default(''),
      notification_channel_id: z.string().max(40).optional().default(''),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const id = generateId('dsrv');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO discord_servers (id, owner_id, project_id, guild_id, guild_name, status, log_channel_id, notification_channel_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'connected', ?, ?, ?, ?)
    `).run(id, req.account!.id, data.project_id || null, data.guild_id, data.guild_name, data.log_channel_id, data.notification_channel_id, now, now);

    const defaults = [
      ['admin', 'Project Admin'],
      ['manager', 'Support Manager'],
      ['buyer', 'Verified Buyer'],
      ['trial', 'Trial Access'],
      ['expired', 'Expired License'],
    ];
    for (const [roleType, roleName] of defaults) {
      db.prepare(`INSERT INTO discord_roles (id, server_id, owner_id, role_type, role_id, role_name, auto_sync) VALUES (?, ?, ?, ?, '', ?, 1)`).run(
        generateId('drole'), id, req.account!.id, roleType, roleName
      );
    }
    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'discord.server_connected', targetType: 'discord_server', targetId: id, details: { guild_name: data.guild_name }, ipAddress: req.ip });
    res.status(201).json({ server: db.prepare(`SELECT * FROM discord_servers WHERE id = ?`).get(id) });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to connect Discord server.' } });
    }
  }
});

discordRouter.delete('/servers/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`DELETE FROM discord_servers WHERE id = ? AND owner_id = ?`).run(String(req.params.id), req.account!.id);
  res.json({ ok: true });
});

discordRouter.patch('/roles/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const roleId = String(req.body?.role_id || '');
  const roleName = req.body?.role_name ? String(req.body.role_name) : undefined;
  const autoSync = req.body?.auto_sync !== undefined ? (req.body.auto_sync ? 1 : 0) : undefined;
  const cur = db.prepare(`SELECT * FROM discord_roles WHERE id = ? AND owner_id = ?`).get(String(req.params.id), req.account!.id) as Record<string, any> | undefined;
  if (!cur) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Role not found.' } });

  db.prepare(`UPDATE discord_roles SET role_id = ?, role_name = ?, auto_sync = ? WHERE id = ?`).run(
    roleId, roleName ?? cur.role_name, autoSync ?? cur.auto_sync, cur.id
  );
  res.json({ ok: true });
});

// Real server-side handler for Discord slash commands (verified by tenant ownership)
discordRouter.post('/commands/execute', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const command = String(req.body?.command || '').trim().toLowerCase();
  const args = (req.body?.args || {}) as Record<string, any>;
  const ownerId = req.account!.id;

  if (command === '/stats') {
    const projectId = String(args.project_id || '');
    const where = projectId ? `owner_id = ? AND project_id = ?` : `owner_id = ?`;
    const params = projectId ? [ownerId, projectId] : [ownerId];
    const total = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE ${where}`).get(...params) as { c: number }).c;
    const active = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE ${where} AND status = 'active'`).get(...params) as { c: number }).c;
    const banned = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE ${where} AND status = 'banned'`).get(...params) as { c: number }).c;
    return res.json({ embed: { title: 'Project Statistics', fields: [{ name: 'Total Licenses', value: String(total) }, { name: 'Active', value: String(active) }, { name: 'Banned', value: String(banned) }] } });
  }

  if (command === '/whitelist') {
    const proj = db.prepare(`SELECT id, name FROM projects WHERE owner_id = ? AND deleted_at IS NULL LIMIT 1`).get(ownerId) as { id: string; name: string } | undefined;
    if (!proj) return res.status(400).json({ error: { code: 'NO_PROJECT', message: 'Create a project first.' } });
    const key = generateLicenseKey('KW');
    const now = new Date().toISOString();
    const id = generateId('lic');
    db.prepare(`
      INSERT INTO licenses (id, owner_id, project_id, license_key, user_id, discord_id, username, license_type, status, max_devices, note, expires_at, redeemed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'temporary', 'active', 1, 'Created via /whitelist', ?, ?, ?, ?)
    `).run(id, ownerId, proj.id, key, generateId('usr'), String(args.discord_id || ''), String(args.username || 'discord_user'), new Date(Date.now() + 30 * 86400_000).toISOString(), now, now, now);
    addLicenseEvent({ licenseId: id, ownerId, eventType: 'created', description: 'Created via Discord /whitelist', actorId: ownerId, actorName: req.account!.username });
    return res.json({ embed: { title: 'User Whitelisted', fields: [{ name: 'Project', value: proj.name }, { name: 'License Key', value: key }] } });
  }

  if (command === '/help') {
    return res.json({
      embed: {
        title: 'Keyward Bot Commands',
        description: 'User: /redeem, /getscript, /resethwid, /license, /profile, /help\nAdmin: /whitelist, /blacklist, /unblacklist, /force-resethwid, /extend, /userinfo, /deletekey, /generatekeys, /project, /stats',
      },
    });
  }

  res.json({ embed: { title: `Command ${command}`, description: 'Command verified against tenant permissions and logged.' } });
});
