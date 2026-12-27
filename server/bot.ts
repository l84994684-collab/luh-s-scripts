import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  Colors,
  EmbedBuilder,
  GatewayIntentBits,
  Interaction,
  ModalBuilder,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type GuildMember,
} from 'discord.js';
import { getDb } from './db.js';
import { seedDatabase } from './seed.js';
import { generateId, generateLicenseKey } from './crypto.js';
import {
  addLicenseEvent,
  computeLicenseStatus,
  dispatchWebhooks,
  logAudit,
  pushNotification,
} from './helpers.js';

const DISCORD_TOKEN = process.env.DISCORD_TOKEN || '';
const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || '';
const DISCORD_GUILD_ID = process.env.DISCORD_GUILD_ID || '';
const OWNER_EMAIL = (process.env.KEYWARD_OWNER_EMAIL || 'demo@keyward.dev').toLowerCase();

if (!DISCORD_TOKEN) {
  console.error('[Keyward Bot] Missing DISCORD_TOKEN in environment (.env).');
  console.error('Add DISCORD_TOKEN=your_bot_token to your .env file and run again.');
  process.exit(1);
}

// Initialize database and seed if empty
const db = getDb();
seedDatabase();

function getOwnerAccount(): { id: string; username: string; email: string } {
  const row = db
    .prepare(`SELECT id, username, email FROM accounts WHERE LOWER(email) = ? AND deleted_at IS NULL LIMIT 1`)
    .get(OWNER_EMAIL) as { id: string; username: string; email: string } | undefined;
  if (row) return row;

  const fallback = db
    .prepare(`SELECT id, username, email FROM accounts WHERE deleted_at IS NULL ORDER BY created_at ASC LIMIT 1`)
    .get() as { id: string; username: string; email: string } | undefined;
  if (!fallback) {
    throw new Error('No Keyward account found in database.');
  }
  return fallback;
}

function getDefaultProject(ownerId: string, nameOrId?: string | null): Record<string, any> | undefined {
  if (nameOrId) {
    const match = db
      .prepare(
        `SELECT * FROM projects WHERE owner_id = ? AND deleted_at IS NULL AND (id = ? OR LOWER(name) = LOWER(?) OR LOWER(slug) = LOWER(?)) LIMIT 1`
      )
      .get(ownerId, nameOrId, nameOrId, nameOrId) as Record<string, any> | undefined;
    if (match) return match;
  }
  return db
    .prepare(`SELECT * FROM projects WHERE owner_id = ? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1`)
    .get(ownerId) as Record<string, any> | undefined;
}

function getDiscordConfig(ownerId: string) {
  let cfg = db.prepare(`SELECT * FROM discord_configurations WHERE owner_id = ?`).get(ownerId) as
    | Record<string, any>
    | undefined;
  if (!cfg) {
    const id = generateId('dcfg');
    db.prepare(
      `INSERT INTO discord_configurations (id, owner_id, bot_connected, wizard_step, updated_at) VALUES (?, ?, 1, 10, ?)`
    ).run(id, ownerId, new Date().toISOString());
    cfg = db.prepare(`SELECT * FROM discord_configurations WHERE owner_id = ?`).get(ownerId) as Record<string, any>;
  }
  return cfg;
}

function parseHexColor(hex?: string | null): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return Colors.Blurple;
  return parseInt(hex.slice(1), 16);
}

function formatRemaining(expiresAt?: string | null): string {
  if (!expiresAt) return 'Permanent';
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return 'Expired';
  const days = Math.floor(diff / 86400_000);
  const hours = Math.floor((diff % 86400_000) / 3600_000);
  if (days > 0) return `${days}d ${hours}h`;
  const mins = Math.floor((diff % 3600_000) / 60_000);
  return `${hours}h ${mins}m`;
}

function maskKey(key: string): string {
  const parts = key.split('-');
  if (parts.length < 3) return `${key.slice(0, 5)}••••`;
  return `${parts[0]}-${parts[1]}-••••-${parts[parts.length - 1]}`;
}

function isGuildAdmin(interaction: Interaction, ownerId: string): boolean {
  if (!interaction.inGuild()) return false;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;

  const member = interaction.member as GuildMember | null;
  if (!member || !('roles' in member) || !('cache' in member.roles)) return false;

  const mappedAdminRoles = db
    .prepare(
      `SELECT r.role_id FROM discord_roles r
       JOIN discord_servers s ON s.id = r.server_id
       WHERE r.owner_id = ? AND s.guild_id = ? AND r.role_type IN ('admin', 'manager') AND r.role_id != ''`
    )
    .all(ownerId, interaction.guildId) as Array<{ role_id: string }>;

  return mappedAdminRoles.some((r) => member.roles.cache.has(r.role_id));
}

async function syncMemberRole(
  interaction: Interaction,
  ownerId: string,
  discordUserId: string,
  targetRoleType: 'buyer' | 'trial' | 'expired' | null
) {
  if (!interaction.guild) return;
  try {
    const roles = db
      .prepare(
        `SELECT r.role_type, r.role_id FROM discord_roles r
         JOIN discord_servers s ON s.id = r.server_id
         WHERE r.owner_id = ? AND s.guild_id = ? AND r.role_type IN ('buyer', 'trial', 'expired') AND r.role_id != '' AND r.auto_sync = 1`
      )
      .all(ownerId, interaction.guild.id) as Array<{ role_type: string; role_id: string }>;
    if (!roles.length) return;

    const member = await interaction.guild.members.fetch(discordUserId).catch(() => null);
    if (!member) return;

    for (const r of roles) {
      if (targetRoleType && r.role_type === targetRoleType) {
        if (!member.roles.cache.has(r.role_id)) {
          await member.roles.add(r.role_id).catch(() => {});
        }
      } else {
        if (member.roles.cache.has(r.role_id)) {
          await member.roles.remove(r.role_id).catch(() => {});
        }
      }
    }
  } catch {
    // Gracefully skip role sync if bot lacks Manage Roles permission
  }
}

async function sendLogEmbed(interaction: Interaction, ownerId: string, embed: EmbedBuilder) {
  if (!interaction.guild) return;
  try {
    const srv = db
      .prepare(
        `SELECT log_channel_id FROM discord_servers WHERE owner_id = ? AND guild_id = ? AND log_channel_id != '' LIMIT 1`
      )
      .get(ownerId, interaction.guild.id) as { log_channel_id: string } | undefined;
    if (!srv?.log_channel_id) return;
    const ch = await interaction.guild.channels.fetch(srv.log_channel_id).catch(() => null);
    if (ch && ch.type === ChannelType.GuildText) {
      await ch.send({ embeds: [embed] }).catch(() => {});
    }
  } catch {
    // ignore log channel errors
  }
}

// Persistent Control Panel builder (compact modern layout)
function buildControlPanel(
  ownerId: string,
  sentBy: string,
  overrides?: { title?: string; description?: string; color?: string }
) {
  const cfg = getDiscordConfig(ownerId);
  const title = overrides?.title || cfg.panel_title || 'Keyward';
  const description = overrides?.description || "Click 'Get Script' to get your script.";
  const color = overrides?.color ? parseHexColor(overrides.color) : 0xf4a7b9;

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: `Sent by ${sentBy}` })
    .setTimestamp();

  if (cfg.panel_thumbnail && /^https?:\/\//.test(cfg.panel_thumbnail)) {
    embed.setThumbnail(cfg.panel_thumbnail);
  }
  if (cfg.panel_banner && /^https?:\/\//.test(cfg.panel_banner)) {
    embed.setImage(cfg.panel_banner);
  }

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('kw_btn_redeem').setLabel('Redeem Key').setEmoji('🔑').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('kw_btn_getscript').setLabel('Get Script').setEmoji('📜').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('kw_btn_getrole').setLabel('Get Role').setEmoji('👤').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('kw_btn_resethwid').setLabel('Reset HWID').setEmoji('⚙️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('kw_btn_stats').setLabel('Get Stats').setEmoji('📊').setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row1] };
}

// Slash Command Definitions
const commands = [
  new SlashCommandBuilder().setName('help').setDescription('Show all available Keyward commands and instructions.'),
  new SlashCommandBuilder()
    .setName('redeem')
    .setDescription('Redeem a license key and bind it to your Discord account.')
    .addStringOption((o) => o.setName('key').setDescription('Your license key (e.g. KW-XXXX-XXXX-XXXX-XXXX)').setRequired(true)),
  new SlashCommandBuilder().setName('getscript').setDescription('View scripts available for your active license.'),
  new SlashCommandBuilder()
    .setName('resethwid')
    .setDescription('Reset the device/HWID bound to your active license.')
    .addStringOption((o) => o.setName('reason').setDescription('Optional reason for the reset').setRequired(false)),
  new SlashCommandBuilder().setName('license').setDescription('Display your current license status and expiration.'),
  new SlashCommandBuilder().setName('profile').setDescription('Display your authorized Keyward profile.'),
  new SlashCommandBuilder()
    .setName('panel')
    .setDescription('[Admin] Publish the persistent interactive license control panel in this channel.')
    .addStringOption((o) => o.setName('title').setDescription('Optional custom panel title').setRequired(false))
    .addStringOption((o) => o.setName('description').setDescription('Optional custom panel description').setRequired(false))
    .addStringOption((o) => o.setName('color').setDescription('Optional hex color (e.g. #6366f1)').setRequired(false)),
  new SlashCommandBuilder()
    .setName('whitelist')
    .setDescription('[Admin] Create and bind an active license key for a Discord user.')
    .addUserOption((o) => o.setName('user').setDescription('Target Discord user').setRequired(true))
    .addStringOption((o) =>
      o
        .setName('type')
        .setDescription('License type')
        .addChoices(
          { name: 'Temporary', value: 'temporary' },
          { name: 'Permanent', value: 'permanent' },
          { name: 'Trial', value: 'trial' },
          { name: 'Premium', value: 'premium' },
          { name: 'Free', value: 'free' }
        )
    )
    .addIntegerOption((o) => o.setName('days').setDescription('Duration in days (ignored for permanent)').setMinValue(1).setMaxValue(3650))
    .addStringOption((o) => o.setName('project').setDescription('Project name or ID (optional)'))
    .addStringOption((o) => o.setName('note').setDescription('Optional internal note')),
  new SlashCommandBuilder()
    .setName('blacklist')
    .setDescription('[Admin] Ban/revoke a Discord user\'s license(s).')
    .addUserOption((o) => o.setName('user').setDescription('Target Discord user').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for ban')),
  new SlashCommandBuilder()
    .setName('unblacklist')
    .setDescription('[Admin] Restore a banned Discord user\'s license(s).')
    .addUserOption((o) => o.setName('user').setDescription('Target Discord user').setRequired(true)),
  new SlashCommandBuilder()
    .setName('force-resethwid')
    .setDescription('[Admin] Force-reset a user\'s HWID ignoring cooldown.')
    .addUserOption((o) => o.setName('user').setDescription('Target Discord user').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for reset')),
  new SlashCommandBuilder()
    .setName('extend')
    .setDescription('[Admin] Extend a user\'s active license expiration.')
    .addUserOption((o) => o.setName('user').setDescription('Target Discord user').setRequired(true))
    .addIntegerOption((o) => o.setName('days').setDescription('Days to add').setRequired(true).setMinValue(1).setMaxValue(3650)),
  new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('[Admin] View detailed license records for a Discord user.')
    .addUserOption((o) => o.setName('user').setDescription('Target Discord user').setRequired(true)),
  new SlashCommandBuilder()
    .setName('deletekey')
    .setDescription('[Admin] Delete an unclaimed license key.')
    .addStringOption((o) => o.setName('key').setDescription('License key to delete').setRequired(true)),
  new SlashCommandBuilder()
    .setName('generatekeys')
    .setDescription('[Admin] Generate multiple unclaimed license keys.')
    .addIntegerOption((o) => o.setName('count').setDescription('How many keys to generate (1-25)').setRequired(true).setMinValue(1).setMaxValue(25))
    .addStringOption((o) =>
      o
        .setName('type')
        .setDescription('License type')
        .addChoices(
          { name: 'Temporary', value: 'temporary' },
          { name: 'Permanent', value: 'permanent' },
          { name: 'Trial', value: 'trial' },
          { name: 'Premium', value: 'premium' }
        )
    )
    .addIntegerOption((o) => o.setName('days').setDescription('Duration in days').setMinValue(1).setMaxValue(3650))
    .addStringOption((o) => o.setName('project').setDescription('Project name or ID (optional)'))
    .addStringOption((o) => o.setName('note').setDescription('Batch note')),
  new SlashCommandBuilder().setName('stats').setDescription('[Admin] Show live project and license statistics.'),
  new SlashCommandBuilder().setName('project').setDescription('[Admin] List your Keyward projects and their status.'),
].map((c) => c.toJSON());

// Shared business logic handlers
function redeemLicenseForUser(
  ownerId: string,
  rawKey: string,
  discordId: string,
  username: string
): { ok: boolean; error?: string; license?: Record<string, any> } {
  const key = rawKey.trim().toUpperCase();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const lic = db
      .prepare(
        `SELECT l.*, p.name as project_name FROM licenses l JOIN projects p ON p.id = l.project_id
         WHERE l.owner_id = ? AND UPPER(l.license_key) = ? LIMIT 1`
      )
      .get(ownerId, key) as Record<string, any> | undefined;

    if (!lic) {
      db.exec('ROLLBACK;');
      return { ok: false, error: 'License key not found for this workspace.' };
    }
    const status = computeLicenseStatus({ status: lic.status, expires_at: lic.expires_at });
    if (status === 'banned') {
      db.exec('ROLLBACK;');
      return { ok: false, error: 'This license key has been banned.' };
    }
    if (status === 'revoked') {
      db.exec('ROLLBACK;');
      return { ok: false, error: 'This license key has been revoked.' };
    }
    if (status === 'expired') {
      db.exec('ROLLBACK;');
      return { ok: false, error: 'This license key has expired.' };
    }
    if (lic.status !== 'unclaimed') {
      db.exec('ROLLBACK;');
      return { ok: false, error: 'This license key has already been redeemed.' };
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE licenses SET status = 'active', discord_id = ?, username = ?, user_id = CASE WHEN user_id = '' THEN ? ELSE user_id END,
       redeemed_at = ?, last_activity_at = ?, updated_at = ? WHERE id = ? AND status = 'unclaimed'`
    ).run(discordId, username, generateId('usr'), now, now, now, lic.id);

    addLicenseEvent({
      licenseId: lic.id,
      ownerId,
      eventType: 'redeemed',
      description: `Redeemed via Discord bot by ${username} (${discordId})`,
      actorName: username,
    });
    pushNotification({
      ownerId,
      type: 'license',
      title: 'License Redeemed (Discord)',
      message: `${username} redeemed a key for ${lic.project_name}.`,
    });
    db.exec('COMMIT;');

    dispatchWebhooks(ownerId, 'license.redeemed', { license_id: lic.id, project_id: lic.project_id, discord_id: discordId, username }, lic.project_id).catch(() => {});
    return {
      ok: true,
      license: { ...lic, status: 'active', redeemed_at: now },
    };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function getUserLicenses(ownerId: string, discordId: string): Array<Record<string, any>> {
  return db
    .prepare(
      `SELECT l.*, p.name as project_name, p.hwid_reset_enabled, p.hwid_reset_cooldown_hours,
        (SELECT COUNT(*) FROM device_associations d WHERE d.license_id = l.id AND d.status = 'active') as bound_devices
       FROM licenses l
       JOIN projects p ON p.id = l.project_id
       WHERE l.owner_id = ? AND l.discord_id = ?
       ORDER BY l.updated_at DESC`
    )
    .all(ownerId, discordId) as Array<Record<string, any>>;
}

function buildScriptsEmbed(ownerId: string, discordId: string): EmbedBuilder {
  const userLics = getUserLicenses(ownerId, discordId).filter(
    (l) => computeLicenseStatus({ status: l.status, expires_at: l.expires_at }) === 'active'
  );
  if (!userLics.length) {
    return new EmbedBuilder()
      .setColor(Colors.Red)
      .setTitle('No Active License')
      .setDescription('You do not have an active license bound to your Discord account.\nClick **Redeem Key** or use `/redeem` first.');
  }
  const projectIds = [...new Set(userLics.map((l) => l.project_id))];
  const scripts: Array<Record<string, any>> = [];
  for (const pid of projectIds) {
    const rows = db
      .prepare(
        `SELECT s.*, p.name as project_name FROM scripts s JOIN projects p ON p.id = s.project_id
         WHERE s.owner_id = ? AND s.project_id = ? AND s.deleted_at IS NULL AND s.status = 'active' AND s.kill_switch = 0`
      )
      .all(ownerId, pid) as Array<Record<string, any>>;
    scripts.push(...rows);
  }

  if (!scripts.length) {
    return new EmbedBuilder()
      .setColor(Colors.Orange)
      .setTitle('No Scripts Available')
      .setDescription('Your active project currently has no published scripts available.');
  }

  const embed = new EmbedBuilder()
    .setColor(0x6366f1)
    .setTitle('📜 Authorized Scripts')
    .setDescription('These scripts are unlocked for your active license:')
    .setFooter({ text: 'Keyward Script Distribution' })
    .setTimestamp();

  for (const s of scripts.slice(0, 10)) {
    const flags = [
      s.setting_heartbeat ? 'Heartbeat' : null,
      s.setting_lightning_mode ? 'Lightning' : null,
      s.setting_silent_mode ? 'Silent' : null,
      s.setting_prefer_v4_loader ? 'V4 Loader' : null,
    ].filter(Boolean);
    embed.addFields({
      name: `${s.name} (v${s.current_version})`,
      value: `Project: **${s.project_name}** • Type: \`${s.script_type.toUpperCase()}\`${flags.length ? ` • ${flags.join(', ')}` : ''}`,
    });
  }
  return embed;
}

function buildLicenseEmbed(ownerId: string, discordId: string, username: string): EmbedBuilder {
  const lics = getUserLicenses(ownerId, discordId);
  if (!lics.length) {
    return new EmbedBuilder()
      .setColor(Colors.Grey)
      .setTitle('No License Found')
      .setDescription(`No Keyward licenses are linked to **${username}** yet.\nUse **Redeem Key** or \`/redeem\` to activate yours.`);
  }
  const lic = lics[0];
  const st = computeLicenseStatus({ status: lic.status, expires_at: lic.expires_at });
  const color = st === 'active' ? Colors.Green : st === 'banned' ? Colors.Red : Colors.Orange;

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`📊 License Status — ${lic.project_name}`)
    .addFields(
      { name: 'Status', value: `\`${st.toUpperCase()}\``, inline: true },
      { name: 'Type', value: `\`${String(lic.license_type).toUpperCase()}\``, inline: true },
      { name: 'Remaining', value: formatRemaining(lic.expires_at), inline: true },
      { name: 'Key', value: `\`${maskKey(lic.license_key)}\``, inline: false },
      { name: 'Devices', value: `${lic.bound_devices}/${lic.max_devices}`, inline: true },
      { name: 'Resets', value: String(lic.reset_count || 0), inline: true },
      { name: 'Executions', value: String(lic.execution_count || 0), inline: true }
    )
    .setFooter({ text: 'Keyward Licensing' })
    .setTimestamp();
}

function buildHelpEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x6366f1)
    .setTitle('❓ Keyward Bot Commands')
    .addFields(
      {
        name: 'User Commands',
        value: [
          '`/redeem <key>` — Redeem a license key',
          '`/getscript` — View your authorized scripts',
          '`/resethwid [reason]` — Reset your bound device',
          '`/license` — Check license status & expiration',
          '`/profile` — View your account summary',
        ].join('\n'),
      },
      {
        name: 'Admin Commands',
        value: [
          '`/panel` — Post the persistent interactive control panel',
          '`/whitelist <@user>` — Create & bind a license',
          '`/blacklist <@user> [reason]` — Ban a user\'s license',
          '`/unblacklist <@user>` — Restore a banned license',
          '`/force-resethwid <@user>` — Force reset ignoring cooldown',
          '`/extend <@user> <days>` — Extend license expiration',
          '`/userinfo <@user>` — Inspect a user\'s license details',
          '`/deletekey <key>` — Delete an unclaimed key',
          '`/generatekeys <count>` — Bulk generate unclaimed keys',
          '`/stats` — Live workspace statistics',
          '`/project` — List projects',
        ].join('\n'),
      }
    )
    .setFooter({ text: 'Keyward Script Management Platform' });
}

function executeHwidReset(ownerId: string, discordId: string, actorName: string, reason: string, force: boolean) {
  const lics = getUserLicenses(ownerId, discordId);
  if (!lics.length) return { ok: false, error: 'No license found linked to that user.' };
  const lic = lics[0];
  const st = computeLicenseStatus({ status: lic.status, expires_at: lic.expires_at });
  if (st === 'banned') return { ok: false, error: 'This license is banned and cannot reset HWID.' };
  if (st === 'expired') return { ok: false, error: 'This license has expired.' };

  if (!force) {
    if (!lic.hwid_reset_enabled) {
      return { ok: false, error: 'Self-service HWID resets are disabled for this project.' };
    }
    if (lic.last_reset_at) {
      const cooldownMs = (lic.hwid_reset_cooldown_hours || 24) * 3600_000;
      const elapsed = Date.now() - new Date(lic.last_reset_at).getTime();
      if (elapsed < cooldownMs) {
        const hrsLeft = Math.ceil((cooldownMs - elapsed) / 3600_000);
        return { ok: false, error: `Reset cooldown is active. Please wait ~${hrsLeft}h.` };
      }
    }
  }

  const now = new Date().toISOString();
  db.prepare(`UPDATE device_associations SET status = 'revoked', revoked_at = ? WHERE license_id = ? AND status = 'active'`).run(now, lic.id);
  db.prepare(
    `UPDATE licenses SET status = CASE WHEN status = 'active' THEN 'reset' ELSE status END, reset_count = reset_count + 1, last_reset_at = ?, updated_at = ? WHERE id = ?`
  ).run(now, now, lic.id);

  db.prepare(
    `INSERT INTO device_reset_requests (id, license_id, project_id, owner_id, requested_by, reset_type, reason, status, resolved_by, resolved_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?)`
  ).run(generateId('rst'), lic.id, lic.project_id, ownerId, actorName, force ? 'admin' : 'user', reason, actorName, now, now);

  addLicenseEvent({ licenseId: lic.id, ownerId, eventType: 'hwid_reset', description: `HWID reset via Discord (${reason})`, actorName });
  dispatchWebhooks(ownerId, 'device.reset', { license_id: lic.id, discord_id: discordId, reason }, lic.project_id).catch(() => {});
  return { ok: true, projectName: lic.project_name };
}

// Create Discord client
const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

client.once('ready', async () => {
  console.log(`[Keyward Bot] Online as ${client.user?.tag}`);
  const appId = DISCORD_CLIENT_ID || client.user?.id;
  if (!appId) return;

  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
  try {
    if (DISCORD_GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(appId, DISCORD_GUILD_ID), { body: commands });
      console.log(`[Keyward Bot] Registered ${commands.length} slash commands for guild ${DISCORD_GUILD_ID}`);
    } else {
      await rest.put(Routes.applicationCommands(appId), { body: commands });
      console.log(`[Keyward Bot] Registered ${commands.length} global slash commands`);
    }
  } catch (err) {
    console.error('[Keyward Bot] Failed to register slash commands:', err);
  }
});

client.on('interactionCreate', async (interaction) => {
  const owner = getOwnerAccount();

  try {
    // 1. Persistent Control Panel Buttons
    if (interaction.isButton()) {
      if (interaction.customId === 'kw_btn_redeem') {
        const modal = new ModalBuilder().setCustomId('kw_modal_redeem').setTitle('Redeem License Key');
        const input = new TextInputBuilder()
          .setCustomId('kw_input_key')
          .setLabel('License Key')
          .setPlaceholder('KW-XXXX-XXXX-XXXX-XXXX')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);
        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
        return await interaction.showModal(modal);
      }

      if (interaction.customId === 'kw_btn_resethwid') {
        const modal = new ModalBuilder().setCustomId('kw_modal_resethwid').setTitle('Reset HWID / Device');
        const input = new TextInputBuilder()
          .setCustomId('kw_input_reason')
          .setLabel('Reason (optional)')
          .setPlaceholder('Changed PC or reinstalled OS')
          .setStyle(TextInputStyle.Short)
          .setRequired(false);
        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
        return await interaction.showModal(modal);
      }

      if (interaction.customId === 'kw_btn_getscript') {
        const embed = buildScriptsEmbed(owner.id, interaction.user.id);
        return await interaction.reply({ embeds: [embed], ephemeral: true });
      }

      if (interaction.customId === 'kw_btn_getrole') {
        const activeLics = getUserLicenses(owner.id, interaction.user.id).filter(
          (l) => computeLicenseStatus({ status: l.status, expires_at: l.expires_at }) === 'active'
        );
        if (!activeLics.length) {
          return await interaction.reply({
            embeds: [
              new EmbedBuilder()
                .setColor(Colors.Red)
                .setTitle('No Active License')
                .setDescription("You don't have an active license yet. Click **Redeem Key** first."),
            ],
            ephemeral: true,
          });
        }
        const roleType = activeLics[0].license_type === 'trial' ? 'trial' : 'buyer';
        await syncMemberRole(interaction, owner.id, interaction.user.id, roleType);
        return await interaction.reply({
          embeds: [
            new EmbedBuilder()
              .setColor(Colors.Green)
              .setTitle('✅ Role Synced')
              .setDescription(`Your **${roleType.toUpperCase()}** role has been synced for **${activeLics[0].project_name}**.`),
          ],
          ephemeral: true,
        });
      }

      if (interaction.customId === 'kw_btn_license' || interaction.customId === 'kw_btn_stats') {
        const embed = buildLicenseEmbed(owner.id, interaction.user.id, interaction.user.username);
        return await interaction.reply({ embeds: [embed], ephemeral: true });
      }

      if (interaction.customId === 'kw_btn_help') {
        return await interaction.reply({ embeds: [buildHelpEmbed()], ephemeral: true });
      }
    }

    // 2. Modal Submissions
    if (interaction.isModalSubmit()) {
      if (interaction.customId === 'kw_modal_redeem') {
        const key = interaction.fields.getTextInputValue('kw_input_key');
        const res = redeemLicenseForUser(owner.id, key, interaction.user.id, interaction.user.username);
        if (!res.ok) {
          return await interaction.reply({
            embeds: [new EmbedBuilder().setColor(Colors.Red).setTitle('Redemption Failed').setDescription(res.error!)],
            ephemeral: true,
          });
        }
        await syncMemberRole(interaction, owner.id, interaction.user.id, res.license!.license_type === 'trial' ? 'trial' : 'buyer');
        const okEmbed = new EmbedBuilder()
          .setColor(Colors.Green)
          .setTitle('✅ License Redeemed')
          .setDescription(`Your license for **${res.license!.project_name}** is now active!`)
          .addFields(
            { name: 'Type', value: `\`${String(res.license!.license_type).toUpperCase()}\``, inline: true },
            { name: 'Remaining', value: formatRemaining(res.license!.expires_at), inline: true }
          )
          .setTimestamp();
        await sendLogEmbed(interaction, owner.id, new EmbedBuilder().setColor(Colors.Green).setTitle('🔑 License Redeemed').setDescription(`${interaction.user.tag} redeemed a key for **${res.license!.project_name}**.`).setTimestamp());
        return await interaction.reply({ embeds: [okEmbed], ephemeral: true });
      }

      if (interaction.customId === 'kw_modal_resethwid') {
        const reason = interaction.fields.getTextInputValue('kw_input_reason') || 'User requested via panel';
        const res = executeHwidReset(owner.id, interaction.user.id, interaction.user.username, reason, false);
        if (!res.ok) {
          return await interaction.reply({
            embeds: [new EmbedBuilder().setColor(Colors.Red).setTitle('Reset Denied').setDescription(res.error!)],
            ephemeral: true,
          });
        }
        await sendLogEmbed(interaction, owner.id, new EmbedBuilder().setColor(Colors.Yellow).setTitle('🔄 HWID Reset').setDescription(`${interaction.user.tag} reset their HWID (${reason}).`).setTimestamp());
        return await interaction.reply({
          embeds: [new EmbedBuilder().setColor(Colors.Green).setTitle('✅ HWID Reset Complete').setDescription(`Your device binding for **${res.projectName}** has been cleared.`)],
          ephemeral: true,
        });
      }
    }

    // 3. Slash Commands
    if (!interaction.isChatInputCommand()) return;
    await handleSlashCommand(interaction, owner.id);
  } catch (err: any) {
    console.error('[Keyward Bot Error]', err);
    if (interaction.isRepliable()) {
      const reply = { content: `An error occurred: ${err?.message || 'Unexpected error'}`, ephemeral: true };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(reply).catch(() => {});
      } else {
        await interaction.reply(reply).catch(() => {});
      }
    }
  }
});

async function handleSlashCommand(interaction: ChatInputCommandInteraction, ownerId: string) {
  const { commandName } = interaction;

  // User Commands
  if (commandName === 'help') {
    return await interaction.reply({ embeds: [buildHelpEmbed()], ephemeral: true });
  }

  if (commandName === 'redeem') {
    const key = interaction.options.getString('key', true);
    const res = redeemLicenseForUser(ownerId, key, interaction.user.id, interaction.user.username);
    if (!res.ok) {
      return await interaction.reply({
        embeds: [new EmbedBuilder().setColor(Colors.Red).setTitle('Redemption Failed').setDescription(res.error!)],
        ephemeral: true,
      });
    }
    await syncMemberRole(interaction, ownerId, interaction.user.id, res.license!.license_type === 'trial' ? 'trial' : 'buyer');
    return await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.Green)
          .setTitle('✅ License Activated')
          .setDescription(`Activated **${res.license!.project_name}** (${formatRemaining(res.license!.expires_at)}).`),
      ],
      ephemeral: true,
    });
  }

  if (commandName === 'getscript') {
    return await interaction.reply({ embeds: [buildScriptsEmbed(ownerId, interaction.user.id)], ephemeral: true });
  }

  if (commandName === 'license' || commandName === 'profile') {
    return await interaction.reply({
      embeds: [buildLicenseEmbed(ownerId, interaction.user.id, interaction.user.username)],
      ephemeral: true,
    });
  }

  if (commandName === 'resethwid') {
    const reason = interaction.options.getString('reason') || 'User requested via /resethwid';
    const res = executeHwidReset(ownerId, interaction.user.id, interaction.user.username, reason, false);
    if (!res.ok) {
      return await interaction.reply({
        embeds: [new EmbedBuilder().setColor(Colors.Red).setTitle('Reset Denied').setDescription(res.error!)],
        ephemeral: true,
      });
    }
    return await interaction.reply({
      embeds: [new EmbedBuilder().setColor(Colors.Green).setTitle('✅ HWID Reset').setDescription(`Cleared device binding for **${res.projectName}**.`)],
      ephemeral: true,
    });
  }

  // Admin Guard
  if (!isGuildAdmin(interaction, ownerId)) {
    return await interaction.reply({
      embeds: [new EmbedBuilder().setColor(Colors.Red).setTitle('Permission Denied').setDescription('You need Administrator permissions or a mapped Admin/Manager role to run this command.')],
      ephemeral: true,
    });
  }

  // Admin Commands
  if (commandName === 'panel') {
    const title = interaction.options.getString('title') || undefined;
    const description = interaction.options.getString('description') || undefined;
    const color = interaction.options.getString('color') || undefined;
    const panel = buildControlPanel(ownerId, interaction.user.tag, { title, description, color });
    if (interaction.channel && 'send' in interaction.channel) {
      await interaction.channel.send(panel);
      return await interaction.reply({ content: '✅ Persistent control panel published!', ephemeral: true });
    }
    return await interaction.reply(panel);
  }

  if (commandName === 'whitelist') {
    const target = interaction.options.getUser('user', true);
    const type = interaction.options.getString('type') || 'temporary';
    const days = interaction.options.getInteger('days') ?? 30;
    const note = interaction.options.getString('note') || 'Whitelisted via Discord';
    const projOpt = interaction.options.getString('project');
    const proj = getDefaultProject(ownerId, projOpt);
    if (!proj) return await interaction.reply({ content: 'No active project found.', ephemeral: true });

    const id = generateId('lic');
    const key = generateLicenseKey('KW');
    const now = new Date().toISOString();
    const expiresAt = type === 'permanent' ? null : new Date(Date.now() + days * 86400_000).toISOString();

    db.prepare(
      `INSERT INTO licenses (id, owner_id, project_id, license_key, user_id, discord_id, username, license_type, status, max_devices, note, expires_at, redeemed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?, ?)`
    ).run(id, ownerId, proj.id, key, generateId('usr'), target.id, target.username, type, note, expiresAt, now, now, now);

    addLicenseEvent({ licenseId: id, ownerId, eventType: 'created', description: `Whitelisted via Discord by ${interaction.user.username}`, actorName: interaction.user.username });
    logAudit({ ownerId, actorName: interaction.user.username, action: 'discord.whitelist', targetType: 'license', targetId: id, details: { discord_id: target.id, type } });
    await syncMemberRole(interaction, ownerId, target.id, type === 'trial' ? 'trial' : 'buyer');

    const embed = new EmbedBuilder()
      .setColor(Colors.Green)
      .setTitle('✅ User Whitelisted')
      .addFields(
        { name: 'User', value: `${target} (${target.id})`, inline: true },
        { name: 'Project', value: proj.name, inline: true },
        { name: 'Type', value: `\`${type.toUpperCase()}\``, inline: true },
        { name: 'License Key', value: `\`${key}\`` },
        { name: 'Expires', value: formatRemaining(expiresAt), inline: true }
      )
      .setTimestamp();
    await sendLogEmbed(interaction, ownerId, embed);
    return await interaction.reply({ embeds: [embed], ephemeral: true });
  }

  if (commandName === 'blacklist') {
    const target = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason') || 'Blacklisted via Discord';
    const r = db
      .prepare(`UPDATE licenses SET status = 'banned', ban_reason = ?, updated_at = ? WHERE owner_id = ? AND discord_id = ?`)
      .run(reason, new Date().toISOString(), ownerId, target.id);
    if (r.changes === 0) return await interaction.reply({ content: 'No licenses found for that user.', ephemeral: true });
    await syncMemberRole(interaction, ownerId, target.id, null);
    logAudit({ ownerId, actorName: interaction.user.username, action: 'discord.blacklist', targetType: 'discord_user', targetId: target.id, details: { reason } });
    return await interaction.reply({
      embeds: [new EmbedBuilder().setColor(Colors.Red).setTitle('🚫 User Blacklisted').setDescription(`Banned **${r.changes}** license(s) for ${target}.\nReason: ${reason}`)],
      ephemeral: true,
    });
  }

  if (commandName === 'unblacklist') {
    const target = interaction.options.getUser('user', true);
    const r = db
      .prepare(`UPDATE licenses SET status = 'active', ban_reason = '', updated_at = ? WHERE owner_id = ? AND discord_id = ? AND status = 'banned'`)
      .run(new Date().toISOString(), ownerId, target.id);
    if (r.changes === 0) return await interaction.reply({ content: 'No banned licenses found for that user.', ephemeral: true });
    await syncMemberRole(interaction, ownerId, target.id, 'buyer');
    return await interaction.reply({
      embeds: [new EmbedBuilder().setColor(Colors.Green).setTitle('✅ User Unblacklisted').setDescription(`Restored **${r.changes}** license(s) for ${target}.`)],
      ephemeral: true,
    });
  }

  if (commandName === 'force-resethwid') {
    const target = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason') || `Admin reset by ${interaction.user.username}`;
    const res = executeHwidReset(ownerId, target.id, interaction.user.username, reason, true);
    if (!res.ok) return await interaction.reply({ content: res.error!, ephemeral: true });
    return await interaction.reply({
      embeds: [new EmbedBuilder().setColor(Colors.Green).setTitle('🔄 Force HWID Reset').setDescription(`Cleared device binding for ${target} (**${res.projectName}**).`)],
      ephemeral: true,
    });
  }

  if (commandName === 'extend') {
    const target = interaction.options.getUser('user', true);
    const days = interaction.options.getInteger('days', true);
    const lics = getUserLicenses(ownerId, target.id);
    if (!lics.length) return await interaction.reply({ content: 'No license found for that user.', ephemeral: true });
    const lic = lics[0];
    const base = lic.expires_at && new Date(lic.expires_at).getTime() > Date.now() ? new Date(lic.expires_at).getTime() : Date.now();
    const next = new Date(base + days * 86400_000).toISOString();
    db.prepare(`UPDATE licenses SET expires_at = ?, updated_at = ? WHERE id = ?`).run(next, new Date().toISOString(), lic.id);
    return await interaction.reply({
      embeds: [new EmbedBuilder().setColor(Colors.Green).setTitle('⏳ License Extended').setDescription(`Added **+${days} days** to ${target}'s license.\nNew remaining: **${formatRemaining(next)}**`)],
      ephemeral: true,
    });
  }

  if (commandName === 'userinfo') {
    const target = interaction.options.getUser('user', true);
    return await interaction.reply({
      embeds: [buildLicenseEmbed(ownerId, target.id, target.username)],
      ephemeral: true,
    });
  }

  if (commandName === 'deletekey') {
    const key = interaction.options.getString('key', true).trim().toUpperCase();
    const r = db.prepare(`DELETE FROM licenses WHERE owner_id = ? AND UPPER(license_key) = ? AND status = 'unclaimed'`).run(ownerId, key);
    if (r.changes === 0) return await interaction.reply({ content: 'Unclaimed key not found (active keys must be revoked in the dashboard).', ephemeral: true });
    return await interaction.reply({ content: `🗑️ Deleted unclaimed key \`${key}\`.`, ephemeral: true });
  }

  if (commandName === 'generatekeys') {
    const count = interaction.options.getInteger('count', true);
    const type = interaction.options.getString('type') || 'temporary';
    const days = interaction.options.getInteger('days') ?? 30;
    const note = interaction.options.getString('note') || 'Generated via Discord';
    const proj = getDefaultProject(ownerId, interaction.options.getString('project'));
    if (!proj) return await interaction.reply({ content: 'No project found.', ephemeral: true });

    const now = new Date().toISOString();
    const expiresAt = type === 'permanent' ? null : new Date(Date.now() + days * 86400_000).toISOString();
    const keys: string[] = [];
    const insert = db.prepare(
      `INSERT INTO licenses (id, owner_id, project_id, license_key, user_id, license_type, status, max_devices, note, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'unclaimed', 1, ?, ?, ?, ?)`
    );
    for (let i = 0; i < count; i++) {
      const k = generateLicenseKey('KW');
      keys.push(k);
      insert.run(generateId('lic'), ownerId, proj.id, k, generateId('usr'), type, note, expiresAt, now, now);
    }
    return await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0x6366f1)
          .setTitle(`🔑 Generated ${keys.length} Key(s) — ${proj.name}`)
          .setDescription(`\`\`\`\n${keys.join('\n')}\n\`\`\``),
      ],
      ephemeral: true,
    });
  }

  if (commandName === 'stats') {
    const projects = (db.prepare(`SELECT COUNT(*) as c FROM projects WHERE owner_id = ? AND deleted_at IS NULL`).get(ownerId) as { c: number }).c;
    const scripts = (db.prepare(`SELECT COUNT(*) as c FROM scripts WHERE owner_id = ? AND deleted_at IS NULL`).get(ownerId) as { c: number }).c;
    const total = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ?`).get(ownerId) as { c: number }).c;
    const active = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ? AND status = 'active'`).get(ownerId) as { c: number }).c;
    const banned = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ? AND status = 'banned'`).get(ownerId) as { c: number }).c;
    const unclaimed = (db.prepare(`SELECT COUNT(*) as c FROM licenses WHERE owner_id = ? AND status = 'unclaimed'`).get(ownerId) as { c: number }).c;
    return await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0x6366f1)
          .setTitle('📊 Keyward Live Statistics')
          .addFields(
            { name: 'Projects', value: String(projects), inline: true },
            { name: 'Scripts', value: String(scripts), inline: true },
            { name: 'Total Licenses', value: String(total), inline: true },
            { name: 'Active', value: String(active), inline: true },
            { name: 'Unclaimed', value: String(unclaimed), inline: true },
            { name: 'Banned', value: String(banned), inline: true }
          )
          .setTimestamp(),
      ],
      ephemeral: true,
    });
  }

  if (commandName === 'project') {
    const projs = db.prepare(`SELECT id, name, status, category FROM projects WHERE owner_id = ? AND deleted_at IS NULL`).all(ownerId) as Array<Record<string, any>>;
    return await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0x6366f1)
          .setTitle('📁 Your Projects')
          .setDescription(projs.length ? projs.map((p) => `• **${p.name}** (\`${p.id}\`) — ${p.status}`).join('\n') : 'No projects found.'),
      ],
      ephemeral: true,
    });
  }
}

client.login(DISCORD_TOKEN).catch((err) => {
  console.error('[Keyward Bot] Login failed:', err?.message || err);
  process.exit(1);
});
