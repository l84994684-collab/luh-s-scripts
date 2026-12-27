import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

let dbInstance: DatabaseSync | null = null;

export function getDbPath(): string {
  if (process.env.KEYWARD_DB_PATH) return process.env.KEYWARD_DB_PATH;
  return path.join(process.cwd(), 'data', 'keyward.db');
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = getDbPath();
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  runMigrations(db);
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<string>(
    (db.prepare('SELECT name FROM schema_migrations').all() as Array<{ name: string }>).map(
      (r) => r.name
    )
  );

  const migrations: Array<{ name: string; sql: string }> = [
    {
      name: '001_initial_schema',
      sql: `
        CREATE TABLE IF NOT EXISTS plans (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          price_monthly_cents INTEGER NOT NULL DEFAULT 0,
          price_yearly_cents INTEGER NOT NULL DEFAULT 0,
          max_projects INTEGER NOT NULL DEFAULT 1,
          max_scripts_per_project INTEGER NOT NULL DEFAULT 5,
          max_active_licenses INTEGER NOT NULL DEFAULT 100,
          max_api_requests_monthly INTEGER NOT NULL DEFAULT 10000,
          max_webhooks INTEGER NOT NULL DEFAULT 2,
          allow_monetization INTEGER NOT NULL DEFAULT 0,
          allow_advanced_analytics INTEGER NOT NULL DEFAULT 0,
          allow_source_locker INTEGER NOT NULL DEFAULT 1,
          allow_custom_branding INTEGER NOT NULL DEFAULT 0,
          features_json TEXT NOT NULL DEFAULT '[]',
          is_active INTEGER NOT NULL DEFAULT 1,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'developer',
          status TEXT NOT NULL DEFAULT 'active',
          email_verified INTEGER NOT NULL DEFAULT 0,
          email_verification_token TEXT,
          password_reset_token TEXT,
          password_reset_expires TEXT,
          two_factor_enabled INTEGER NOT NULL DEFAULT 0,
          two_factor_secret TEXT,
          failed_login_attempts INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT,
          avatar_color TEXT NOT NULL DEFAULT '#6366f1',
          bio TEXT NOT NULL DEFAULT '',
          discord_id TEXT,
          notification_prefs_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS account_sessions (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          user_agent TEXT NOT NULL DEFAULT '',
          ip_address TEXT NOT NULL DEFAULT '',
          device_label TEXT NOT NULL DEFAULT 'Web Browser',
          expires_at TEXT NOT NULL,
          revoked_at TEXT,
          created_at TEXT NOT NULL,
          last_used_at TEXT NOT NULL,
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_account ON account_sessions(account_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_token ON account_sessions(token_hash);

        CREATE TABLE IF NOT EXISTS invitations (
          id TEXT PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          created_by TEXT NOT NULL,
          max_uses INTEGER NOT NULL DEFAULT 1,
          uses_count INTEGER NOT NULL DEFAULT 0,
          expires_at TEXT,
          revoked INTEGER NOT NULL DEFAULT 0,
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          FOREIGN KEY (created_by) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS invitation_redemptions (
          id TEXT PRIMARY KEY,
          invitation_id TEXT NOT NULL,
          account_id TEXT NOT NULL,
          redeemed_at TEXT NOT NULL,
          FOREIGN KEY (invitation_id) REFERENCES invitations(id) ON DELETE CASCADE,
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS subscriptions (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL UNIQUE,
          plan_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          billing_cycle TEXT NOT NULL DEFAULT 'monthly',
          current_period_start TEXT NOT NULL,
          current_period_end TEXT NOT NULL,
          cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
          grace_period_end TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
          FOREIGN KEY (plan_id) REFERENCES plans(id)
        );

        CREATE TABLE IF NOT EXISTS billing_records (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          subscription_id TEXT,
          invoice_number TEXT NOT NULL UNIQUE,
          plan_name TEXT NOT NULL,
          amount_cents INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'USD',
          status TEXT NOT NULL DEFAULT 'paid',
          description TEXT NOT NULL DEFAULT '',
          paid_at TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_billing_account ON billing_records(account_id);

        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          name TEXT NOT NULL,
          slug TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          icon TEXT NOT NULL DEFAULT 'layers',
          category TEXT NOT NULL DEFAULT 'Software',
          logs_webhook TEXT NOT NULL DEFAULT '',
          alerts_webhook TEXT NOT NULL DEFAULT '',
          hwid_reset_enabled INTEGER NOT NULL DEFAULT 1,
          hwid_reset_cooldown_hours INTEGER NOT NULL DEFAULT 24,
          default_license_duration_days INTEGER NOT NULL DEFAULT 30,
          default_user_role TEXT NOT NULL DEFAULT 'buyer',
          visibility TEXT NOT NULL DEFAULT 'private',
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id);

        CREATE TABLE IF NOT EXISTS scripts (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          icon TEXT NOT NULL DEFAULT 'code',
          current_version TEXT NOT NULL DEFAULT '1.0.0',
          script_type TEXT NOT NULL DEFAULT 'luau',
          visibility TEXT NOT NULL DEFAULT 'licensed',
          access_requirements TEXT NOT NULL DEFAULT 'active_license',
          status TEXT NOT NULL DEFAULT 'active',
          kill_switch INTEGER NOT NULL DEFAULT 0,
          setting_ffa INTEGER NOT NULL DEFAULT 0,
          setting_silent_mode INTEGER NOT NULL DEFAULT 0,
          setting_heartbeat INTEGER NOT NULL DEFAULT 1,
          setting_lightning_mode INTEGER NOT NULL DEFAULT 0,
          setting_prefer_v4_loader INTEGER NOT NULL DEFAULT 1,
          execution_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_scripts_project ON scripts(project_id);
        CREATE INDEX IF NOT EXISTS idx_scripts_owner ON scripts(owner_id);

        CREATE TABLE IF NOT EXISTS script_versions (
          id TEXT PRIMARY KEY,
          script_id TEXT NOT NULL,
          version TEXT NOT NULL,
          filename TEXT NOT NULL,
          content TEXT NOT NULL,
          file_size INTEGER NOT NULL,
          changelog TEXT NOT NULL DEFAULT '',
          dev_notes TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'published',
          author_id TEXT NOT NULL,
          author_name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (script_id) REFERENCES scripts(id) ON DELETE CASCADE,
          FOREIGN KEY (author_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_script_versions_script ON script_versions(script_id);

        CREATE TABLE IF NOT EXISTS licenses (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          license_key TEXT NOT NULL UNIQUE,
          user_id TEXT NOT NULL DEFAULT '',
          discord_id TEXT NOT NULL DEFAULT '',
          username TEXT NOT NULL DEFAULT '',
          license_type TEXT NOT NULL DEFAULT 'temporary',
          status TEXT NOT NULL DEFAULT 'unclaimed',
          max_devices INTEGER NOT NULL DEFAULT 1,
          execution_count INTEGER NOT NULL DEFAULT 0,
          reset_count INTEGER NOT NULL DEFAULT 0,
          note TEXT NOT NULL DEFAULT '',
          permissions_json TEXT NOT NULL DEFAULT '["execute"]',
          expires_at TEXT,
          redeemed_at TEXT,
          last_activity_at TEXT,
          last_reset_at TEXT,
          ban_reason TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_licenses_owner ON licenses(owner_id);
        CREATE INDEX IF NOT EXISTS idx_licenses_project ON licenses(project_id);
        CREATE INDEX IF NOT EXISTS idx_licenses_status ON licenses(status);
        CREATE INDEX IF NOT EXISTS idx_licenses_key ON licenses(license_key);

        CREATE TABLE IF NOT EXISTS license_events (
          id TEXT PRIMARY KEY,
          license_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          description TEXT NOT NULL,
          actor_id TEXT,
          actor_name TEXT NOT NULL DEFAULT 'System',
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          FOREIGN KEY (license_id) REFERENCES licenses(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_license_events_license ON license_events(license_id);

        CREATE TABLE IF NOT EXISTS device_associations (
          id TEXT PRIMARY KEY,
          license_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          device_token TEXT NOT NULL,
          device_label TEXT NOT NULL DEFAULT 'Authorized Client',
          status TEXT NOT NULL DEFAULT 'active',
          first_seen_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          revoked_at TEXT,
          FOREIGN KEY (license_id) REFERENCES licenses(id) ON DELETE CASCADE,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_devices_license ON device_associations(license_id);
        CREATE INDEX IF NOT EXISTS idx_devices_owner ON device_associations(owner_id);

        CREATE TABLE IF NOT EXISTS device_reset_requests (
          id TEXT PRIMARY KEY,
          license_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          requested_by TEXT NOT NULL,
          reset_type TEXT NOT NULL DEFAULT 'user',
          reason TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'approved',
          resolved_by TEXT,
          resolved_at TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (license_id) REFERENCES licenses(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_reset_req_owner ON device_reset_requests(owner_id);

        CREATE TABLE IF NOT EXISTS discord_servers (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          project_id TEXT,
          guild_id TEXT NOT NULL,
          guild_name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'connected',
          log_channel_id TEXT NOT NULL DEFAULT '',
          notification_channel_id TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS discord_roles (
          id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          role_type TEXT NOT NULL,
          role_id TEXT NOT NULL DEFAULT '',
          role_name TEXT NOT NULL,
          auto_sync INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (server_id) REFERENCES discord_servers(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS discord_configurations (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL UNIQUE,
          bot_connected INTEGER NOT NULL DEFAULT 0,
          wizard_step INTEGER NOT NULL DEFAULT 1,
          panel_title TEXT NOT NULL DEFAULT 'Keyward License Control Panel',
          panel_description TEXT NOT NULL DEFAULT 'Redeem your license key, manage your authorized device, or view available scripts.',
          panel_thumbnail TEXT NOT NULL DEFAULT '',
          panel_banner TEXT NOT NULL DEFAULT '',
          panel_footer TEXT NOT NULL DEFAULT 'Powered by Keyward Licensing',
          panel_color TEXT NOT NULL DEFAULT '#6366f1',
          panel_buttons_json TEXT NOT NULL DEFAULT '["GET SCRIPT","REDEEM KEY","RESET HWID","MY LICENSE","HELP"]',
          notifications_json TEXT NOT NULL DEFAULT '{"new_license":true,"redemption":true,"expiration":true,"ban":true,"restoration":true,"hwid_reset":true,"script_update":true,"security":true,"admin_action":true}',
          updated_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS discord_members (
          id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          discord_id TEXT NOT NULL,
          username TEXT NOT NULL,
          synced_role TEXT NOT NULL DEFAULT 'buyer',
          last_command TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL,
          FOREIGN KEY (server_id) REFERENCES discord_servers(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS api_keys (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          name TEXT NOT NULL,
          key_prefix TEXT NOT NULL,
          key_hash TEXT NOT NULL UNIQUE,
          scopes_json TEXT NOT NULL DEFAULT '["read","write"]',
          status TEXT NOT NULL DEFAULT 'active',
          rate_limit_per_min INTEGER NOT NULL DEFAULT 120,
          last_used_at TEXT,
          expires_at TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_api_keys_owner ON api_keys(owner_id);
        CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);

        CREATE TABLE IF NOT EXISTS api_requests (
          id TEXT PRIMARY KEY,
          owner_id TEXT,
          api_key_id TEXT,
          method TEXT NOT NULL,
          path TEXT NOT NULL,
          status_code INTEGER NOT NULL,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          ip_address TEXT NOT NULL DEFAULT '',
          request_id TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_api_requests_owner ON api_requests(owner_id);
        CREATE INDEX IF NOT EXISTS idx_api_requests_created ON api_requests(created_at);

        CREATE TABLE IF NOT EXISTS execution_logs (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          script_id TEXT,
          license_id TEXT,
          status TEXT NOT NULL DEFAULT 'success',
          error_code TEXT NOT NULL DEFAULT '',
          client_version TEXT NOT NULL DEFAULT 'v4.1.0',
          created_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_exec_owner_date ON execution_logs(owner_id, created_at);

        CREATE TABLE IF NOT EXISTS webhooks (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          project_id TEXT,
          name TEXT NOT NULL,
          url TEXT NOT NULL,
          secret TEXT NOT NULL,
          events_json TEXT NOT NULL DEFAULT '[]',
          template_json TEXT NOT NULL DEFAULT '{}',
          enabled INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_webhooks_owner ON webhooks(owner_id);

        CREATE TABLE IF NOT EXISTS webhook_deliveries (
          id TEXT PRIMARY KEY,
          webhook_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'delivered',
          response_status INTEGER,
          response_body TEXT NOT NULL DEFAULT '',
          attempts INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          FOREIGN KEY (webhook_id) REFERENCES webhooks(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_wh_deliv_owner ON webhook_deliveries(owner_id);

        CREATE TABLE IF NOT EXISTS reward_campaigns (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          name TEXT NOT NULL,
          reward_type TEXT NOT NULL DEFAULT 'temporary_license',
          reward_duration_hours INTEGER NOT NULL DEFAULT 24,
          max_redemptions INTEGER NOT NULL DEFAULT 500,
          redemptions_count INTEGER NOT NULL DEFAULT 0,
          checkpoints_required INTEGER NOT NULL DEFAULT 2,
          provider_name TEXT NOT NULL DEFAULT 'Verified Partner Gateway',
          cooldown_hours INTEGER NOT NULL DEFAULT 12,
          status TEXT NOT NULL DEFAULT 'active',
          expires_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS reward_sessions (
          id TEXT PRIMARY KEY,
          campaign_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          claimer_identifier TEXT NOT NULL,
          checkpoints_completed INTEGER NOT NULL DEFAULT 0,
          checkpoints_required INTEGER NOT NULL DEFAULT 2,
          status TEXT NOT NULL DEFAULT 'in_progress',
          reward_license_key TEXT NOT NULL DEFAULT '',
          verification_token TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          completed_at TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (campaign_id) REFERENCES reward_campaigns(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS source_backups (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          project_id TEXT,
          name TEXT NOT NULL,
          filename TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          parent_backup_id TEXT,
          encrypted_payload TEXT NOT NULL,
          nonce TEXT NOT NULL,
          auth_tag TEXT NOT NULL,
          kdf_salt TEXT NOT NULL,
          uses_custom_passphrase INTEGER NOT NULL DEFAULT 0,
          file_size INTEGER NOT NULL,
          checksum_sha256 TEXT NOT NULL,
          metadata_encrypted TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_backups_owner ON source_backups(owner_id);

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'system',
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_notif_owner ON notifications(owner_id);

        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          owner_id TEXT,
          actor_id TEXT,
          actor_name TEXT NOT NULL DEFAULT 'System',
          action TEXT NOT NULL,
          target_type TEXT NOT NULL DEFAULT '',
          target_id TEXT NOT NULL DEFAULT '',
          details_json TEXT NOT NULL DEFAULT '{}',
          ip_address TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_audit_owner ON audit_logs(owner_id);
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

        CREATE TABLE IF NOT EXISTS security_events (
          id TEXT PRIMARY KEY,
          owner_id TEXT,
          severity TEXT NOT NULL DEFAULT 'info',
          category TEXT NOT NULL DEFAULT 'auth',
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          ip_address TEXT NOT NULL DEFAULT '',
          resolved INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sec_events_owner ON security_events(owner_id);

        CREATE TABLE IF NOT EXISTS platform_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS platform_announcements (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          severity TEXT NOT NULL DEFAULT 'info',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS support_messages (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          subject TEXT NOT NULL,
          message TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS import_history (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          format TEXT NOT NULL,
          total_rows INTEGER NOT NULL,
          imported_rows INTEGER NOT NULL,
          skipped_rows INTEGER NOT NULL,
          errors_json TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES accounts(id) ON DELETE CASCADE
        );
      `,
    },
    {
      name: '002_discord_community_suite',
      sql: `
        CREATE TABLE IF NOT EXISTS bot_guild_settings (
          guild_id TEXT PRIMARY KEY,
          logs_channel_id TEXT NOT NULL DEFAULT '',
          welcome_channel_id TEXT NOT NULL DEFAULT '',
          rules_channel_id TEXT NOT NULL DEFAULT '',
          verify_channel_id TEXT NOT NULL DEFAULT '',
          ticket_category_id TEXT NOT NULL DEFAULT '',
          staff_role_id TEXT NOT NULL DEFAULT '',
          member_role_id TEXT NOT NULL DEFAULT '',
          embed_color TEXT NOT NULL DEFAULT '#f4a7b9',
          banner_url TEXT NOT NULL DEFAULT '',
          antispam_enabled INTEGER NOT NULL DEFAULT 1,
          antispam_max_repeats INTEGER NOT NULL DEFAULT 3,
          antispam_window_seconds INTEGER NOT NULL DEFAULT 15,
          antispam_timeout_minutes INTEGER NOT NULL DEFAULT 10,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS bot_tickets (
          id TEXT PRIMARY KEY,
          guild_id TEXT NOT NULL,
          channel_id TEXT NOT NULL UNIQUE,
          author_id TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'support',
          claimed_by TEXT,
          status TEXT NOT NULL DEFAULT 'open',
          created_at TEXT NOT NULL,
          closed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_bot_tickets_guild_author ON bot_tickets(guild_id, author_id, status);

        CREATE TABLE IF NOT EXISTS bot_giveaways (
          id TEXT PRIMARY KEY,
          guild_id TEXT NOT NULL,
          channel_id TEXT NOT NULL,
          message_id TEXT NOT NULL UNIQUE,
          prize TEXT NOT NULL,
          winners_count INTEGER NOT NULL DEFAULT 1,
          ends_at TEXT NOT NULL,
          ended INTEGER NOT NULL DEFAULT 0,
          created_by TEXT NOT NULL,
          winner_ids_json TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bot_giveaways_active ON bot_giveaways(ended, ends_at);

        CREATE TABLE IF NOT EXISTS bot_giveaway_entries (
          giveaway_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          joined_at TEXT NOT NULL,
          PRIMARY KEY (giveaway_id, user_id),
          FOREIGN KEY (giveaway_id) REFERENCES bot_giveaways(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS bot_webhook_messages (
          message_id TEXT PRIMARY KEY,
          guild_id TEXT NOT NULL,
          channel_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT '#f4a7b9',
          image_url TEXT NOT NULL DEFAULT '',
          translations_json TEXT NOT NULL DEFAULT '{}',
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `,
    },
  ];

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)'
  );

  for (const m of migrations) {
    if (!applied.has(m.name)) {
      db.exec('BEGIN;');
      try {
        db.exec(m.sql);
        insertMigration.run(m.name, new Date().toISOString());
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    }
  }
}
