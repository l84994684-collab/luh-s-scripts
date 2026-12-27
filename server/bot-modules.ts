import fs from 'node:fs';
import path from 'node:path';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  Colors,
  EmbedBuilder,
  GuildMember,
  Message,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextChannel,
  type ChatInputCommandInteraction,
  type Interaction,
  type PartialGuildMember,
  type PartialMessage,
  type Webhook,
} from 'discord.js';
import { getDb } from './db.js';
import { generateId } from './crypto.js';

export interface GuildBotSettings {
  guild_id: string;
  logs_channel_id: string;
  welcome_channel_id: string;
  rules_channel_id: string;
  verify_channel_id: string;
  ticket_category_id: string;
  staff_role_id: string;
  member_role_id: string;
  embed_color: string;
  banner_url: string;
  antispam_enabled: number;
  antispam_max_repeats: number;
  antispam_window_seconds: number;
  antispam_timeout_minutes: number;
  updated_at: string;
}

export interface LocalePack {
  code: string;
  label: string;
  flag: string;
  select_placeholder: string;
  default_title: string;
  default_description: string;
  ephemeral_footer: string;
  welcome_title: string;
  welcome_body: string;
  verify_title: string;
  verify_desc: string;
  verify_btn: string;
  ticket_title: string;
  ticket_desc: string;
}

const SUPPORTED_LOCALES = ['pt-BR', 'en', 'es', 'fr', 'ko', 'ja'] as const;
const localeCache = new Map<string, LocalePack>();

export function loadLocales(): Map<string, LocalePack> {
  if (localeCache.size > 0) return localeCache;
  const dir = path.join(process.cwd(), 'locales');
  for (const code of SUPPORTED_LOCALES) {
    const file = path.join(dir, `${code}.json`);
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as LocalePack;
      localeCache.set(code, parsed);
    }
  }
  return localeCache;
}

export function getLocale(code: string): LocalePack {
  const map = loadLocales();
  return map.get(code) || map.get('pt-BR') || Array.from(map.values())[0];
}

export function sanitizeNoEveryone(text: string): string {
  return text.replace(/@everyone/gi, '@\u200beveryone').replace(/@here/gi, '@\u200bhere');
}

export function parseColor(hex?: string | null, fallback = 0xf4a7b9): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
  return parseInt(hex.slice(1), 16);
}

export function getGuildSettings(guildId: string): GuildBotSettings {
  const db = getDb();
  let row = db.prepare(`SELECT * FROM bot_guild_settings WHERE guild_id = ?`).get(guildId) as unknown as
    | GuildBotSettings
    | undefined;
  if (!row) {
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO bot_guild_settings (guild_id, updated_at) VALUES (?, ?)`).run(guildId, now);
    row = db.prepare(`SELECT * FROM bot_guild_settings WHERE guild_id = ?`).get(guildId) as unknown as GuildBotSettings;
  }
  return row;
}

export function isStaffMember(member: GuildMember | null, settings: GuildBotSettings): boolean {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageMessages)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  if (settings.staff_role_id && member.roles.cache.has(settings.staff_role_id)) return true;
  return false;
}

function applyBanner(embed: EmbedBuilder, url?: string | null) {
  if (url && /^https?:\/\//i.test(url)) {
    embed.setImage(url);
  }
}

export async function sendGuildLog(
  client: Client,
  guildId: string,
  embed: EmbedBuilder,
  files?: AttachmentBuilder[]
) {
  try {
    const settings = getGuildSettings(guildId);
    if (!settings.logs_channel_id) return;
    const ch = await client.channels.fetch(settings.logs_channel_id).catch(() => null);
    if (ch && ch.type === ChannelType.GuildText) {
      await ch.send({ embeds: [embed], files, allowedMentions: { parse: [] } }).catch(() => {});
    }
  } catch {
    // never crash on log failure
  }
}

// Safely get or create a webhook owned by this bot for a given text channel.
// NEVER logs or returns the webhook URL to users.
async function getOrCreateChannelWebhook(channel: TextChannel, name = 'Keyward Webhook'): Promise<Webhook> {
  const existing = await channel.fetchWebhooks();
  const mine = existing.find((w) => w.owner?.id === channel.client.user?.id && w.token);
  if (mine) return mine;
  return await channel.createWebhook({ name });
}

// Build persistent language select menu
export function buildLanguageSelectRow(): ActionRowBuilder<StringSelectMenuBuilder> {
  const locales = loadLocales();
  const menu = new StringSelectMenuBuilder()
    .setCustomId('kw_lang_select')
    .setPlaceholder('🌐 Language / Idioma (PT-BR, EN, ES, FR, KO, JA)')
    .addOptions(
      Array.from(locales.values()).map((l) => ({
        label: l.label,
        value: l.code,
        emoji: l.flag,
      }))
    );
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

// Temporary in-memory cache for /webhook preview before user clicks Send
const webhookPreviews = new Map<
  string,
  {
    ownerId: string;
    guildId: string;
    channelId: string;
    title: string;
    description: string;
    color: string;
    imageUrl: string;
    createdAt: number;
  }
>();

// Anti-spam sliding window tracker: `${guildId}:${userId}` -> history
const spamTracker = new Map<string, Array<{ content: string; ts: number }>>();

// Giveaway active timers
const giveawayTimers = new Map<string, NodeJS.Timeout>();

function parseDurationMs(input: string): number | null {
  const m = input.trim().toLowerCase().match(/^(\d+)\s*(s|m|h|d)$/);
  if (!m) return null;
  const val = parseInt(m[1], 10);
  const unit = m[2];
  if (unit === 's') return val * 1000;
  if (unit === 'm') return val * 60_000;
  if (unit === 'h') return val * 3600_000;
  if (unit === 'd') return val * 86400_000;
  return null;
}

const TICKET_CATEGORIES: Record<string, { label: string; emoji: string; desc: string }> = {
  support: { label: 'Suporte Geral', emoji: '💬', desc: 'Dúvidas e ajuda geral com o servidor.' },
  purchase: { label: 'Compras / Key', emoji: '🔑', desc: 'Resgate, pagamentos e licenças.' },
  bug: { label: 'Reportar Bug', emoji: '🐛', desc: 'Problemas técnicos ou erros.' },
  partner: { label: 'Parceria', emoji: '🤝', desc: 'Propostas de parceria e mídia.' },
};

// Slash commands added by community suite
export const communityCommands = [
  new SlashCommandBuilder()
    .setName('setup')
    .setDescription('[Admin] Configure canais, cargos, banner rosa e anti-spam do servidor.')
    .addSubcommand((s) =>
      s
        .setName('channels')
        .setDescription('Definir canais do sistema.')
        .addChannelOption((o) => o.setName('logs').setDescription('Canal de logs').addChannelTypes(ChannelType.GuildText))
        .addChannelOption((o) => o.setName('welcome').setDescription('Canal de boas-vindas').addChannelTypes(ChannelType.GuildText))
        .addChannelOption((o) => o.setName('rules').setDescription('Canal de regras').addChannelTypes(ChannelType.GuildText))
        .addChannelOption((o) => o.setName('verify').setDescription('Canal de verify').addChannelTypes(ChannelType.GuildText))
        .addChannelOption((o) =>
          o.setName('ticket_category').setDescription('Categoria onde os tickets serão criados').addChannelTypes(ChannelType.GuildCategory)
        )
    )
    .addSubcommand((s) =>
      s
        .setName('roles')
        .setDescription('Definir cargos de Staff e Membro.')
        .addRoleOption((o) => o.setName('staff').setDescription('Cargo da equipe/staff'))
        .addRoleOption((o) => o.setName('member').setDescription('Cargo concedido no Verify'))
    )
    .addSubcommand((s) =>
      s
        .setName('theme')
        .setDescription('Definir cor e banner padrão dos embeds.')
        .addStringOption((o) => o.setName('color').setDescription('Cor hex (ex: #f4a7b9)'))
        .addStringOption((o) => o.setName('banner').setDescription('URL da imagem de banner (https://...)'))
    )
    .addSubcommand((s) =>
      s
        .setName('antispam')
        .setDescription('Configurar regras do anti-spam.')
        .addBooleanOption((o) => o.setName('enabled').setDescription('Ativar/desativar anti-spam'))
        .addIntegerOption((o) => o.setName('repeats').setDescription('Repetições iguais para punir (padrão 3)').setMinValue(2).setMaxValue(10))
        .addIntegerOption((o) => o.setName('window_seconds').setDescription('Janela em segundos (padrão 15)').setMinValue(5).setMaxValue(120))
        .addIntegerOption((o) => o.setName('timeout_minutes').setDescription('Minutos de timeout (padrão 10)').setMinValue(1).setMaxValue(1440))
    )
    .addSubcommand((s) => s.setName('status').setDescription('Ver a configuração atual deste servidor.')),

  new SlashCommandBuilder()
    .setName('ticket-panel')
    .setDescription('[Admin] Publica o painel de Tickets com menu por categoria neste canal.'),

  new SlashCommandBuilder()
    .setName('verify-panel')
    .setDescription('[Admin] Publica o painel de Verificação com botão Membro neste canal.'),

  new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('[Admin] Gerenciar sorteios persistentes.')
    .addSubcommand((s) =>
      s
        .setName('start')
        .setDescription('Iniciar um novo sorteio.')
        .addStringOption((o) => o.setName('prize').setDescription('Prêmio do sorteio').setRequired(true))
        .addStringOption((o) => o.setName('duration').setDescription('Duração (ex: 30s, 10m, 2h, 1d)').setRequired(true))
        .addIntegerOption((o) => o.setName('winners').setDescription('Número de vencedores').setMinValue(1).setMaxValue(20))
        .addChannelOption((o) => o.setName('channel').setDescription('Canal do sorteio').addChannelTypes(ChannelType.GuildText))
    )
    .addSubcommand((s) =>
      s
        .setName('end')
        .setDescription('Encerrar um sorteio imediatamente.')
        .addStringOption((o) => o.setName('message_id').setDescription('ID da mensagem do sorteio').setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('reroll')
        .setDescription('Sortear novamente os vencedores de um sorteio encerrado.')
        .addStringOption((o) => o.setName('message_id').setDescription('ID da mensagem do sorteio').setRequired(true))
    ),

  new SlashCommandBuilder()
    .setName('webhook')
    .setDescription('[Admin] Enviar embed via webhook com prévia e menu de idiomas (PT/EN/ES/FR/KO/JA).')
    .addChannelOption((o) => o.setName('channel').setDescription('Canal de destino').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addStringOption((o) => o.setName('title').setDescription('Título do embed').setRequired(true))
    .addStringOption((o) => o.setName('description').setDescription('Descrição do embed (use \\n para nova linha)').setRequired(true))
    .addStringOption((o) => o.setName('color').setDescription('Cor hex (padrão #f4a7b9)'))
    .addStringOption((o) => o.setName('image').setDescription('URL da imagem/banner (https://...)')),
];

// Schedule / resume all active giveaways on startup
export function resumeActiveGiveaways(client: Client) {
  const db = getDb();
  const rows = db.prepare(`SELECT * FROM bot_giveaways WHERE ended = 0`).all() as unknown as Array<Record<string, any>>;
  for (const gw of rows) {
    scheduleGiveawayEnd(client, gw.id, gw.ends_at);
  }
  if (rows.length) {
    console.log(`[Keyward Bot] Resumed ${rows.length} active giveaway(s).`);
  }
}

function scheduleGiveawayEnd(client: Client, giveawayId: string, endsAtIso: string) {
  const existing = giveawayTimers.get(giveawayId);
  if (existing) clearTimeout(existing);

  const delay = Math.max(0, new Date(endsAtIso).getTime() - Date.now());
  // Cap single setTimeout to 24h chunks to avoid Node int32 overflow
  const chunk = Math.min(delay, 24 * 3600_000);
  const timer = setTimeout(async () => {
    if (delay > 24 * 3600_000) {
      scheduleGiveawayEnd(client, giveawayId, endsAtIso);
    } else {
      await finalizeGiveaway(client, giveawayId);
    }
  }, chunk);
  giveawayTimers.set(giveawayId, timer);
}

function pickRandomWinners(entries: string[], count: number): string[] {
  const pool = [...entries];
  const winners: string[] = [];
  while (winners.length < count && pool.length > 0) {
    const idx = Math.floor(Math.random() * pool.length);
    winners.push(pool.splice(idx, 1)[0]);
  }
  return winners;
}

export async function finalizeGiveaway(client: Client, giveawayId: string, isReroll = false): Promise<string[]> {
  const db = getDb();
  const gw = db.prepare(`SELECT * FROM bot_giveaways WHERE id = ?`).get(giveawayId) as Record<string, any> | undefined;
  if (!gw) return [];

  const entries = (
    db.prepare(`SELECT user_id FROM bot_giveaway_entries WHERE giveaway_id = ?`).all(giveawayId) as Array<{ user_id: string }>
  ).map((e) => e.user_id);

  const winners = pickRandomWinners(entries, gw.winners_count);
  db.prepare(`UPDATE bot_giveaways SET ended = 1, winner_ids_json = ? WHERE id = ?`).run(JSON.stringify(winners), giveawayId);

  const timer = giveawayTimers.get(giveawayId);
  if (timer) {
    clearTimeout(timer);
    giveawayTimers.delete(giveawayId);
  }

  const settings = getGuildSettings(gw.guild_id);
  const ch = await client.channels.fetch(gw.channel_id).catch(() => null);
  if (ch && ch.type === ChannelType.GuildText) {
    const msg = await ch.messages.fetch(gw.message_id).catch(() => null);
    const winnersText = winners.length ? winners.map((id) => `<@${id}>`).join(', ') : 'Nenhum participante válido.';
    const embed = new EmbedBuilder()
      .setColor(parseColor(settings.embed_color))
      .setTitle(isReroll ? '🎉 Sorteio Re-sorteado!' : '🎉 Sorteio Encerrado!')
      .setDescription(`**Prêmio:** ${sanitizeNoEveryone(gw.prize)}\n**Vencedor(es):** ${winnersText}\n**Inscritos:** ${entries.length}`)
      .setTimestamp();
    applyBanner(embed, settings.banner_url);

    const disabledBtn = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`kw_gw_join:${giveawayId}`)
        .setLabel(`Encerrado (${entries.length})`)
        .setEmoji('🎉')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true)
    );

    if (msg) await msg.edit({ embeds: [embed], components: [disabledBtn] }).catch(() => {});
    if (winners.length) {
      await ch
        .send({
          content: `🎊 Parabéns ${winners.map((id) => `<@${id}>`).join(', ')}! Vocês ganharam **${sanitizeNoEveryone(gw.prize)}**!`,
          allowedMentions: { users: winners },
        })
        .catch(() => {});
    }
  }

  await sendGuildLog(
    client,
    gw.guild_id,
    new EmbedBuilder()
      .setColor(parseColor(settings.embed_color))
      .setTitle(isReroll ? '🎲 Log: Sorteio Re-sorteado' : '🎉 Log: Sorteio Encerrado')
      .addFields(
        { name: 'Prêmio', value: gw.prize, inline: true },
        { name: 'Inscritos', value: String(entries.length), inline: true },
        { name: 'Vencedor(es)', value: winners.length ? winners.map((id) => `<@${id}>`).join(', ') : 'Nenhum' }
      )
      .setTimestamp()
  );

  return winners;
}

// Register message & member event listeners (Logs + Anti-spam + Welcome webhook)
export function attachCommunityListeners(client: Client) {
  // ANTI-SPAM
  client.on('messageCreate', async (message: Message) => {
    try {
      if (!message.guild || message.author.bot || message.webhookId) return;
      const settings = getGuildSettings(message.guild.id);
      if (!settings.antispam_enabled) return;
      if (isStaffMember(message.member, settings)) return;

      const content = message.content.trim().toLowerCase();
      if (!content) return;

      const key = `${message.guild.id}:${message.author.id}`;
      const windowMs = (settings.antispam_window_seconds || 15) * 1000;
      const now = Date.now();
      const history = (spamTracker.get(key) || []).filter((h) => now - h.ts <= windowMs);
      history.push({ content, ts: now });
      spamTracker.set(key, history);

      const repeats = history.filter((h) => h.content === content).length;
      const maxRepeats = settings.antispam_max_repeats || 3;

      if (repeats === maxRepeats) {
        await message.delete().catch(() => {});
        if ('send' in message.channel) {
          const warn = await message.channel
            .send({
              content: `⚠️ <@${message.author.id}>, evite repetir a mesma mensagem. Se continuar, receberá timeout de **${settings.antispam_timeout_minutes} min**.`,
              allowedMentions: { users: [message.author.id] },
            })
            .catch(() => null);
          if (warn) setTimeout(() => warn.delete().catch(() => {}), 6000);
        }
      } else if (repeats > maxRepeats) {
        await message.delete().catch(() => {});
        const timeoutMs = (settings.antispam_timeout_minutes || 10) * 60_000;
        await message.member?.timeout(timeoutMs, 'Anti-spam automático (mensagens repetidas)').catch(() => {});
        spamTracker.delete(key);

        await sendGuildLog(
          client,
          message.guild.id,
          new EmbedBuilder()
            .setColor(Colors.Red)
            .setTitle('🛡️ Log: Punição (Anti-Spam)')
            .addFields(
              { name: 'Usuário', value: `${message.author.tag} (<@${message.author.id}>)`, inline: true },
              { name: 'Ação', value: `Timeout (${settings.antispam_timeout_minutes} min)`, inline: true },
              { name: 'Motivo', value: `Repetiu a mesma mensagem mais de ${maxRepeats}x em ${settings.antispam_window_seconds}s` }
            )
            .setTimestamp()
        );
      }
    } catch {
      // ignore anti-spam errors
    }
  });

  // LOG: Message Deleted
  client.on('messageDelete', async (message: Message | PartialMessage) => {
    if (!message.guild || message.author?.bot) return;
    const settings = getGuildSettings(message.guild.id);
    const embed = new EmbedBuilder()
      .setColor(parseColor(settings.embed_color))
      .setTitle('🗑️ Mensagem Apagada')
      .addFields(
        { name: 'Autor', value: message.author ? `${message.author.tag} (<@${message.author.id}>)` : 'Desconhecido', inline: true },
        { name: 'Canal', value: `<#${message.channelId}>`, inline: true },
        { name: 'Conteúdo', value: message.content ? sanitizeNoEveryone(message.content.slice(0, 1000)) : '*[sem texto / anexo]*' }
      )
      .setTimestamp();
    await sendGuildLog(client, message.guild.id, embed);
  });

  // LOG: Message Edited
  client.on('messageUpdate', async (oldMsg: Message | PartialMessage, newMsg: Message | PartialMessage) => {
    if (!newMsg.guild || newMsg.author?.bot) return;
    if (oldMsg.content === newMsg.content) return;
    const settings = getGuildSettings(newMsg.guild.id);
    const embed = new EmbedBuilder()
      .setColor(parseColor(settings.embed_color))
      .setTitle('✏️ Mensagem Editada')
      .addFields(
        { name: 'Autor', value: newMsg.author ? `${newMsg.author.tag} (<@${newMsg.author.id}>)` : 'Desconhecido', inline: true },
        { name: 'Canal', value: `<#${newMsg.channelId}>`, inline: true },
        { name: 'Antes', value: oldMsg.content ? sanitizeNoEveryone(oldMsg.content.slice(0, 500)) : '*[desconhecido]*' },
        { name: 'Depois', value: newMsg.content ? sanitizeNoEveryone(newMsg.content.slice(0, 500)) : '*[vazio]*' }
      )
      .setTimestamp();
    await sendGuildLog(client, newMsg.guild.id, embed);
  });

  // LOG + WELCOME WEBHOOK: Member Join
  client.on('guildMemberAdd', async (member: GuildMember) => {
    const settings = getGuildSettings(member.guild.id);
    await sendGuildLog(
      client,
      member.guild.id,
      new EmbedBuilder()
        .setColor(Colors.Green)
        .setTitle('📥 Membro Entrou')
        .setThumbnail(member.user.displayAvatarURL())
        .addFields(
          { name: 'Usuário', value: `${member.user.tag} (<@${member.id}>)`, inline: true },
          { name: 'Total de Membros', value: String(member.guild.memberCount), inline: true }
        )
        .setTimestamp()
    );

    if (settings.welcome_channel_id) {
      const ch = await member.guild.channels.fetch(settings.welcome_channel_id).catch(() => null);
      if (ch && ch.type === ChannelType.GuildText) {
        try {
          const wh = await getOrCreateChannelWebhook(ch, 'Keyward Welcome');
          const rulesLink = settings.rules_channel_id ? `<#${settings.rules_channel_id}>` : '**#regras**';
          const verifyLink = settings.verify_channel_id ? `<#${settings.verify_channel_id}>` : '**#verify**';

          const embed = new EmbedBuilder()
            .setColor(parseColor(settings.embed_color))
            .setAuthor({ name: member.user.username, iconURL: member.user.displayAvatarURL() })
            .setTitle(`🌸 Bem-vindo(a), ${member.user.username}!`)
            .setDescription(
              `Olá <@${member.id}>, você é o membro **#${member.guild.memberCount}** do servidor!\n\n` +
                `📜 Leia as regras em ${rulesLink}\n` +
                `✅ Faça sua verificação em ${verifyLink}`
            )
            .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
            .setFooter({ text: `${member.guild.name} • Membro #${member.guild.memberCount}` })
            .setTimestamp();
          applyBanner(embed, settings.banner_url);

          await wh.send({
            username: member.guild.name,
            avatarURL: member.guild.iconURL() || client.user?.displayAvatarURL(),
            embeds: [embed],
            allowedMentions: { users: [member.id] },
          });
        } catch {
          // ignore webhook welcome errors
        }
      }
    }
  });

  // LOG: Member Leave
  client.on('guildMemberRemove', async (member: GuildMember | PartialGuildMember) => {
    const settings = getGuildSettings(member.guild.id);
    await sendGuildLog(
      client,
      member.guild.id,
      new EmbedBuilder()
        .setColor(parseColor(settings.embed_color))
        .setTitle('📤 Membro Saiu')
        .addFields(
          { name: 'Usuário', value: `${member.user?.tag || member.id}`, inline: true },
          { name: 'Total de Membros', value: String(member.guild.memberCount), inline: true }
        )
        .setTimestamp()
    );
  });
}

// Handle interactions for Tickets, Verify, Giveaways, /setup, and /webhook.
// Returns true if the interaction was handled by this module.
export async function handleCommunityInteraction(
  interaction: Interaction,
  client: Client,
  isAdminCheck: () => boolean
): Promise<boolean> {
  const db = getDb();

  // 1. StringSelectMenus: Ticket Category & Webhook Language Menu
  if (interaction.isStringSelectMenu()) {
    // Persistent multilingual menu below /webhook embed
    if (interaction.customId === 'kw_lang_select') {
      const langCode = interaction.values[0];
      const pack = getLocale(langCode);
      const row = db
        .prepare(`SELECT * FROM bot_webhook_messages WHERE message_id = ?`)
        .get(interaction.message.id) as Record<string, any> | undefined;

      let title = pack.default_title;
      let description = pack.default_description;
      let color = 0xf4a7b9;
      if (row) {
        color = parseColor(row.color);
        let customTrans: Record<string, { title?: string; description?: string }> = {};
        try {
          customTrans = JSON.parse(row.translations_json || '{}');
        } catch {
          customTrans = {};
        }
        if (customTrans[langCode]?.title || customTrans[langCode]?.description) {
          title = customTrans[langCode].title || row.title;
          description = customTrans[langCode].description || row.description;
        } else {
          // Always show localized JSON template header + original text when no per-message translation JSON was supplied
          title = `${pack.flag} ${row.title}`;
          description = `${pack.default_description}\n\n---\n${row.description}`;
        }
      }

      const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(sanitizeNoEveryone(title))
        .setDescription(sanitizeNoEveryone(description))
        .setFooter({ text: pack.ephemeral_footer })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true, allowedMentions: { parse: [] } });
      return true;
    }

    // Ticket creation by category
    if (interaction.customId === 'kw_ticket_category') {
      if (!interaction.guild) return true;
      const category = interaction.values[0];
      const catInfo = TICKET_CATEGORIES[category] || TICKET_CATEGORIES.support;
      const settings = getGuildSettings(interaction.guild.id);

      const existing = db
        .prepare(`SELECT channel_id FROM bot_tickets WHERE guild_id = ? AND author_id = ? AND status = 'open' LIMIT 1`)
        .get(interaction.guild.id, interaction.user.id) as { channel_id: string } | undefined;

      if (existing) {
        await interaction.reply({
          content: `❌ Você já possui um ticket aberto em <#${existing.channel_id}>. Feche-o antes de abrir outro.`,
          ephemeral: true,
        });
        return true;
      }

      await interaction.deferReply({ ephemeral: true });
      const overwrites: any[] = [
        { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        {
          id: interaction.user.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles],
        },
        {
          id: client.user!.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory],
        },
      ];
      if (settings.staff_role_id) {
        overwrites.push({
          id: settings.staff_role_id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles],
        });
      }

      const safeName = interaction.user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 15) || 'user';
      const channel = await interaction.guild.channels.create({
        name: `ticket-${safeName}`,
        type: ChannelType.GuildText,
        parent: settings.ticket_category_id || undefined,
        permissionOverwrites: overwrites,
      });

      const id = generateId('tkt');
      db.prepare(
        `INSERT INTO bot_tickets (id, guild_id, channel_id, author_id, category, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)`
      ).run(id, interaction.guild.id, channel.id, interaction.user.id, category, new Date().toISOString());

      const embed = new EmbedBuilder()
        .setColor(parseColor(settings.embed_color))
        .setTitle(`${catInfo.emoji} Ticket — ${catInfo.label}`)
        .setDescription(`Olá <@${interaction.user.id}>!\nDescreva seu problema ou pedido com detalhes. Um membro da equipe vai atender você em breve.`)
        .addFields(
          { name: 'Autor', value: `<@${interaction.user.id}>`, inline: true },
          { name: 'Categoria', value: catInfo.label, inline: true },
          { name: 'Responsável', value: '*Não assumido*', inline: true }
        )
        .setTimestamp();
      applyBanner(embed, settings.banner_url);

      const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('kw_ticket_claim').setLabel('Assumir').setEmoji('✋').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('kw_ticket_close').setLabel('Fechar').setEmoji('🔒').setStyle(ButtonStyle.Danger)
      );

      await channel.send({
        content: `<@${interaction.user.id}>${settings.staff_role_id ? ` <@&${settings.staff_role_id}>` : ''}`,
        embeds: [embed],
        components: [buttons],
        allowedMentions: { users: [interaction.user.id], roles: settings.staff_role_id ? [settings.staff_role_id] : [] },
      });

      await sendGuildLog(
        client,
        interaction.guild.id,
        new EmbedBuilder()
          .setColor(parseColor(settings.embed_color))
          .setTitle('🎫 Log: Ticket Aberto')
          .addFields(
            { name: 'Canal', value: `<#${channel.id}>`, inline: true },
            { name: 'Autor', value: `${interaction.user.tag} (<@${interaction.user.id}>)`, inline: true },
            { name: 'Categoria', value: catInfo.label, inline: true }
          )
          .setTimestamp()
      );

      await interaction.editReply({ content: `✅ Ticket criado em <#${channel.id}>!` });
      return true;
    }
  }

  // 2. Buttons
  if (interaction.isButton()) {
    // VERIFY button
    if (interaction.customId === 'kw_verify_member') {
      if (!interaction.guild) return true;
      const settings = getGuildSettings(interaction.guild.id);
      if (!settings.member_role_id) {
        await interaction.reply({ content: '⚠️ O cargo Membro ainda não foi configurado por um admin (`/setup roles`).', ephemeral: true });
        return true;
      }
      const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
      if (!member) return true;
      if (member.roles.cache.has(settings.member_role_id)) {
        await interaction.reply({ content: '✅ Você já está verificado!', ephemeral: true });
        return true;
      }
      await member.roles.add(settings.member_role_id).catch(() => {});
      await interaction.reply({ content: `🎉 Verificação concluída! Cargo <@&${settings.member_role_id}> concedido.`, ephemeral: true });
      return true;
    }

    // TICKET: Claim
    if (interaction.customId === 'kw_ticket_claim') {
      if (!interaction.guild || !interaction.channel) return true;
      const settings = getGuildSettings(interaction.guild.id);
      const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
      if (!isStaffMember(member, settings)) {
        await interaction.reply({ content: '❌ Apenas membros da staff podem assumir tickets.', ephemeral: true });
        return true;
      }
      db.prepare(`UPDATE bot_tickets SET claimed_by = ? WHERE channel_id = ?`).run(interaction.user.id, interaction.channel.id);
      await interaction.reply({ content: `✋ Ticket assumido por <@${interaction.user.id}>!` });
      await sendGuildLog(
        client,
        interaction.guild.id,
        new EmbedBuilder()
          .setColor(parseColor(settings.embed_color))
          .setTitle('✋ Log: Ticket Assumido')
          .addFields(
            { name: 'Canal', value: `<#${interaction.channel.id}>`, inline: true },
            { name: 'Staff', value: `${interaction.user.tag}`, inline: true }
          )
          .setTimestamp()
      );
      return true;
    }

    // TICKET: Close -> confirmation prompt
    if (interaction.customId === 'kw_ticket_close') {
      const confirmRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('kw_ticket_close_confirm').setLabel('Confirmar Fechamento').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('kw_ticket_close_cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
      );
      await interaction.reply({
        content: '⚠️ Tem certeza que deseja fechar este ticket? Uma transcrição será enviada ao canal de logs.',
        components: [confirmRow],
        ephemeral: true,
      });
      return true;
    }

    if (interaction.customId === 'kw_ticket_close_cancel') {
      await interaction.update({ content: 'Fechamento cancelado.', components: [] });
      return true;
    }

    if (interaction.customId === 'kw_ticket_close_confirm') {
      if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return true;
      await interaction.update({ content: '🔒 Gerando transcrição e fechando ticket...', components: [] });

      const settings = getGuildSettings(interaction.guild.id);
      const tkt = db.prepare(`SELECT * FROM bot_tickets WHERE channel_id = ?`).get(interaction.channel.id) as Record<string, any> | undefined;
      const msgs = await interaction.channel.messages.fetch({ limit: 100 }).catch(() => null);
      const lines = msgs
        ? [...msgs.values()]
            .reverse()
            .map((m) => `[${new Date(m.createdTimestamp).toISOString()}] ${m.author.tag}: ${m.content || '[embed/anexo]'}`)
        : ['(Sem mensagens)'];
      const transcript = new AttachmentBuilder(Buffer.from(lines.join('\n'), 'utf8'), {
        name: `transcript-${interaction.channel.name}.txt`,
      });

      db.prepare(`UPDATE bot_tickets SET status = 'closed', closed_at = ? WHERE channel_id = ?`).run(
        new Date().toISOString(),
        interaction.channel.id
      );

      await sendGuildLog(
        client,
        interaction.guild.id,
        new EmbedBuilder()
          .setColor(parseColor(settings.embed_color))
          .setTitle('🔒 Log: Ticket Fechado')
          .addFields(
            { name: 'Canal', value: interaction.channel.name, inline: true },
            { name: 'Autor', value: tkt ? `<@${tkt.author_id}>` : 'N/A', inline: true },
            { name: 'Fechado por', value: `${interaction.user.tag}`, inline: true }
          )
          .setTimestamp(),
        [transcript]
      );

      setTimeout(() => interaction.channel?.delete().catch(() => {}), 2500);
      return true;
    }

    // GIVEAWAY: Join / Leave toggle
    if (interaction.customId.startsWith('kw_gw_join:')) {
      const giveawayId = interaction.customId.split(':')[1];
      const gw = db.prepare(`SELECT * FROM bot_giveaways WHERE id = ?`).get(giveawayId) as Record<string, any> | undefined;
      if (!gw || gw.ended) {
        await interaction.reply({ content: 'Este sorteio já foi encerrado.', ephemeral: true });
        return true;
      }

      const already = db
        .prepare(`SELECT 1 FROM bot_giveaway_entries WHERE giveaway_id = ? AND user_id = ?`)
        .get(giveawayId, interaction.user.id);

      if (already) {
        db.prepare(`DELETE FROM bot_giveaway_entries WHERE giveaway_id = ? AND user_id = ?`).run(giveawayId, interaction.user.id);
      } else {
        db.prepare(`INSERT INTO bot_giveaway_entries (giveaway_id, user_id, joined_at) VALUES (?, ?, ?)`).run(
          giveawayId,
          interaction.user.id,
          new Date().toISOString()
        );
      }

      const count = (
        db.prepare(`SELECT COUNT(*) as c FROM bot_giveaway_entries WHERE giveaway_id = ?`).get(giveawayId) as { c: number }
      ).c;

      const updatedRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`kw_gw_join:${giveawayId}`)
          .setLabel(`Participar (${count})`)
          .setEmoji('🎉')
          .setStyle(ButtonStyle.Success)
      );
      await interaction.message.edit({ components: [updatedRow] }).catch(() => {});
      await interaction.reply({
        content: already ? 'Você saiu do sorteio.' : `🎉 Você está participando de **${sanitizeNoEveryone(gw.prize)}**!`,
        ephemeral: true,
      });
      return true;
    }

    // WEBHOOK Preview Send / Cancel
    if (interaction.customId.startsWith('kw_wh_send:')) {
      const previewId = interaction.customId.split(':')[1];
      const p = webhookPreviews.get(previewId);
      if (!p || p.ownerId !== interaction.user.id) {
        await interaction.reply({ content: 'Prévia expirada ou não pertence a você.', ephemeral: true });
        return true;
      }
      webhookPreviews.delete(previewId);
      await interaction.update({ content: '📤 Enviando via webhook...', embeds: [], components: [] });

      const ch = await client.channels.fetch(p.channelId).catch(() => null);
      if (!ch || ch.type !== ChannelType.GuildText) {
        await interaction.editReply({ content: '❌ Canal inválido ou sem permissão.' });
        return true;
      }

      const wh = await getOrCreateChannelWebhook(ch, 'Keyward Announcements');
      const embed = new EmbedBuilder()
        .setColor(parseColor(p.color))
        .setTitle(sanitizeNoEveryone(p.title))
        .setDescription(sanitizeNoEveryone(p.description))
        .setTimestamp();
      applyBanner(embed, p.imageUrl);

      const sent = await wh.send({
        username: ch.guild.name,
        avatarURL: ch.guild.iconURL() || client.user?.displayAvatarURL(),
        embeds: [embed],
        components: [buildLanguageSelectRow()],
        allowedMentions: { parse: [] },
      });

      // Persist for multilingual menu after bot restarts
      db.prepare(
        `INSERT INTO bot_webhook_messages (message_id, guild_id, channel_id, title, description, color, image_url, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(sent.id, p.guildId, p.channelId, p.title, p.description, p.color, p.imageUrl, p.ownerId, new Date().toISOString());

      await interaction.editReply({ content: `✅ Embed enviado via webhook em <#${p.channelId}> com menu de idiomas!` });
      return true;
    }

    if (interaction.customId.startsWith('kw_wh_cancel:')) {
      const previewId = interaction.customId.split(':')[1];
      webhookPreviews.delete(previewId);
      await interaction.update({ content: 'Envio cancelado.', embeds: [], components: [] });
      return true;
    }
  }

  // 3. Slash Commands
  if (!interaction.isChatInputCommand()) return false;
  const { commandName } = interaction;
  if (!['setup', 'ticket-panel', 'verify-panel', 'giveaway', 'webhook'].includes(commandName)) {
    return false;
  }

  if (!isAdminCheck()) {
    await interaction.reply({ content: '❌ Apenas administradores podem usar este comando.', ephemeral: true });
    return true;
  }

  await handleCommunitySlash(interaction, client);
  return true;
}

async function handleCommunitySlash(interaction: ChatInputCommandInteraction, client: Client) {
  if (!interaction.guild) {
    await interaction.reply({ content: 'Use este comando dentro de um servidor.', ephemeral: true });
    return;
  }
  const db = getDb();
  const settings = getGuildSettings(interaction.guild.id);
  const { commandName } = interaction;

  if (commandName === 'setup') {
    const sub = interaction.options.getSubcommand();
    const now = new Date().toISOString();

    if (sub === 'channels') {
      const logs = interaction.options.getChannel('logs')?.id ?? settings.logs_channel_id;
      const welcome = interaction.options.getChannel('welcome')?.id ?? settings.welcome_channel_id;
      const rules = interaction.options.getChannel('rules')?.id ?? settings.rules_channel_id;
      const verify = interaction.options.getChannel('verify')?.id ?? settings.verify_channel_id;
      const ticketCat = interaction.options.getChannel('ticket_category')?.id ?? settings.ticket_category_id;
      db.prepare(
        `UPDATE bot_guild_settings SET logs_channel_id = ?, welcome_channel_id = ?, rules_channel_id = ?, verify_channel_id = ?, ticket_category_id = ?, updated_at = ? WHERE guild_id = ?`
      ).run(logs, welcome, rules, verify, ticketCat, now, interaction.guild.id);
      await interaction.reply({ content: '✅ Canais atualizados com sucesso!', ephemeral: true });
      return;
    }

    if (sub === 'roles') {
      const staff = interaction.options.getRole('staff')?.id ?? settings.staff_role_id;
      const member = interaction.options.getRole('member')?.id ?? settings.member_role_id;
      db.prepare(`UPDATE bot_guild_settings SET staff_role_id = ?, member_role_id = ?, updated_at = ? WHERE guild_id = ?`).run(
        staff,
        member,
        now,
        interaction.guild.id
      );
      await interaction.reply({ content: '✅ Cargos atualizados com sucesso!', ephemeral: true });
      return;
    }

    if (sub === 'theme') {
      const color = interaction.options.getString('color') ?? settings.embed_color;
      const banner = interaction.options.getString('banner') ?? settings.banner_url;
      db.prepare(`UPDATE bot_guild_settings SET embed_color = ?, banner_url = ?, updated_at = ? WHERE guild_id = ?`).run(
        color,
        banner,
        now,
        interaction.guild.id
      );
      await interaction.reply({ content: '🌸 Tema rosa e banner atualizados!', ephemeral: true });
      return;
    }

    if (sub === 'antispam') {
      const enabled = interaction.options.getBoolean('enabled');
      const repeats = interaction.options.getInteger('repeats') ?? settings.antispam_max_repeats;
      const win = interaction.options.getInteger('window_seconds') ?? settings.antispam_window_seconds;
      const timeout = interaction.options.getInteger('timeout_minutes') ?? settings.antispam_timeout_minutes;
      db.prepare(
        `UPDATE bot_guild_settings SET antispam_enabled = ?, antispam_max_repeats = ?, antispam_window_seconds = ?, antispam_timeout_minutes = ?, updated_at = ? WHERE guild_id = ?`
      ).run(enabled === null ? settings.antispam_enabled : enabled ? 1 : 0, repeats, win, timeout, now, interaction.guild.id);
      await interaction.reply({ content: '🛡️ Anti-spam atualizado!', ephemeral: true });
      return;
    }

    if (sub === 'status') {
      const embed = new EmbedBuilder()
        .setColor(parseColor(settings.embed_color))
        .setTitle('⚙️ Configuração Atual do Servidor')
        .addFields(
          { name: 'Logs', value: settings.logs_channel_id ? `<#${settings.logs_channel_id}>` : '*Não definido*', inline: true },
          { name: 'Boas-Vindas', value: settings.welcome_channel_id ? `<#${settings.welcome_channel_id}>` : '*Não definido*', inline: true },
          { name: 'Regras', value: settings.rules_channel_id ? `<#${settings.rules_channel_id}>` : '*Não definido*', inline: true },
          { name: 'Verify', value: settings.verify_channel_id ? `<#${settings.verify_channel_id}>` : '*Não definido*', inline: true },
          { name: 'Categoria Tickets', value: settings.ticket_category_id ? `<#${settings.ticket_category_id}>` : '*Não definida*', inline: true },
          { name: 'Cargos', value: `Staff: ${settings.staff_role_id ? `<@&${settings.staff_role_id}>` : '-'}\nMembro: ${settings.member_role_id ? `<@&${settings.member_role_id}>` : '-'}`, inline: true },
          { name: 'Anti-Spam', value: `${settings.antispam_enabled ? 'Ativo' : 'Desativado'} (${settings.antispam_max_repeats}x em ${settings.antispam_window_seconds}s → ${settings.antispam_timeout_minutes}m timeout)` },
          { name: 'Cor', value: `\`${settings.embed_color}\``, inline: true }
        );
      applyBanner(embed, settings.banner_url);
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
  }

  if (commandName === 'ticket-panel') {
    const embed = new EmbedBuilder()
      .setColor(parseColor(settings.embed_color))
      .setTitle('🎫 Central de Atendimento')
      .setDescription('Selecione uma categoria abaixo para abrir um ticket privado com nossa equipe.')
      .setFooter({ text: interaction.guild.name });
    applyBanner(embed, settings.banner_url);

    const menu = new StringSelectMenuBuilder()
      .setCustomId('kw_ticket_category')
      .setPlaceholder('Escolha uma categoria de ticket...')
      .addOptions(
        Object.entries(TICKET_CATEGORIES).map(([value, info]) => ({
          value,
          label: info.label,
          emoji: info.emoji,
          description: info.desc,
        }))
      );

    if (interaction.channel && 'send' in interaction.channel) {
      await interaction.channel.send({ embeds: [embed], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)] });
      await interaction.reply({ content: '✅ Painel de tickets publicado!', ephemeral: true });
    }
    return;
  }

  if (commandName === 'verify-panel') {
    const embed = new EmbedBuilder()
      .setColor(parseColor(settings.embed_color))
      .setTitle('✅ Verificação de Membro')
      .setDescription('Clique no botão abaixo para receber o cargo **Membro** e liberar o acesso ao servidor.')
      .setFooter({ text: interaction.guild.name });
    applyBanner(embed, settings.banner_url);

    const btn = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('kw_verify_member').setLabel('Verificar').setEmoji('✅').setStyle(ButtonStyle.Success)
    );

    if (interaction.channel && 'send' in interaction.channel) {
      await interaction.channel.send({ embeds: [embed], components: [btn] });
      await interaction.reply({ content: '✅ Painel de verificação publicado!', ephemeral: true });
    }
    return;
  }

  if (commandName === 'giveaway') {
    const sub = interaction.options.getSubcommand();
    if (sub === 'start') {
      const prize = sanitizeNoEveryone(interaction.options.getString('prize', true));
      const durStr = interaction.options.getString('duration', true);
      const winners = interaction.options.getInteger('winners') ?? 1;
      const targetChannel = (interaction.options.getChannel('channel') || interaction.channel) as TextChannel;
      const durMs = parseDurationMs(durStr);
      if (!durMs) {
        await interaction.reply({ content: 'Formato de duração inválido. Use ex: `30s`, `10m`, `2h`, `1d`.', ephemeral: true });
        return;
      }

      const giveawayId = generateId('gw');
      const endsAt = new Date(Date.now() + durMs);
      const unix = Math.floor(endsAt.getTime() / 1000);

      const embed = new EmbedBuilder()
        .setColor(parseColor(settings.embed_color))
        .setTitle('🎉 SORTEIO')
        .setDescription(`**Prêmio:** ${prize}\n**Vencedores:** ${winners}\n**Encerra:** <t:${unix}:R> (<t:${unix}:f>)\n\nClique em **Participar** abaixo!`)
        .setFooter({ text: `Iniciado por ${interaction.user.username}` })
        .setTimestamp(endsAt);
      applyBanner(embed, settings.banner_url);

      const btn = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`kw_gw_join:${giveawayId}`).setLabel('Participar (0)').setEmoji('🎉').setStyle(ButtonStyle.Success)
      );

      const msg = await targetChannel.send({ embeds: [embed], components: [btn], allowedMentions: { parse: [] } });
      db.prepare(
        `INSERT INTO bot_giveaways (id, guild_id, channel_id, message_id, prize, winners_count, ends_at, ended, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      ).run(giveawayId, interaction.guild.id, targetChannel.id, msg.id, prize, winners, endsAt.toISOString(), interaction.user.id, new Date().toISOString());

      scheduleGiveawayEnd(client, giveawayId, endsAt.toISOString());
      await sendGuildLog(
        client,
        interaction.guild.id,
        new EmbedBuilder()
          .setColor(parseColor(settings.embed_color))
          .setTitle('🎉 Log: Sorteio Criado')
          .addFields({ name: 'Prêmio', value: prize, inline: true }, { name: 'Canal', value: `<#${targetChannel.id}>`, inline: true })
          .setTimestamp()
      );
      await interaction.reply({ content: `✅ Sorteio iniciado em <#${targetChannel.id}>!`, ephemeral: true });
      return;
    }

    if (sub === 'end' || sub === 'reroll') {
      const msgId = interaction.options.getString('message_id', true);
      const gw = db.prepare(`SELECT id FROM bot_giveaways WHERE message_id = ? AND guild_id = ?`).get(msgId, interaction.guild.id) as { id: string } | undefined;
      if (!gw) {
        await interaction.reply({ content: 'Sorteio não encontrado para esse ID de mensagem.', ephemeral: true });
        return;
      }
      const winners = await finalizeGiveaway(client, gw.id, sub === 'reroll');
      await interaction.reply({
        content: `✅ Sorteio ${sub === 'reroll' ? 're-sorteado' : 'encerrado'}! Vencedor(es): ${winners.length ? winners.map((id) => `<@${id}>`).join(', ') : 'Nenhum'}`,
        ephemeral: true,
      });
      return;
    }
  }

  if (commandName === 'webhook') {
    const channel = interaction.options.getChannel('channel', true);
    const title = sanitizeNoEveryone(interaction.options.getString('title', true));
    const description = sanitizeNoEveryone(interaction.options.getString('description', true).replace(/\\n/g, '\n'));
    const color = interaction.options.getString('color') || settings.embed_color || '#f4a7b9';
    const imageUrl = interaction.options.getString('image') || '';

    const previewId = generateId('whp');
    webhookPreviews.set(previewId, {
      ownerId: interaction.user.id,
      guildId: interaction.guild.id,
      channelId: channel.id,
      title,
      description,
      color,
      imageUrl,
      createdAt: Date.now(),
    });

    const previewEmbed = new EmbedBuilder()
      .setColor(parseColor(color))
      .setTitle(title)
      .setDescription(description)
      .setFooter({ text: `Prévia • Destino: #${channel.name}` })
      .setTimestamp();
    applyBanner(previewEmbed, imageUrl);

    const actions = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`kw_wh_send:${previewId}`).setLabel('Enviar via Webhook').setEmoji('📤').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`kw_wh_cancel:${previewId}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
    );

    await interaction.reply({
      content: '👀 **Prévia do embed** (o menu de idiomas será adicionado abaixo automaticamente):',
      embeds: [previewEmbed],
      components: [actions],
      ephemeral: true,
      allowedMentions: { parse: [] },
    });
  }
}
