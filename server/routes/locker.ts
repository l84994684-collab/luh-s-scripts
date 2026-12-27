import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { decryptAesGcm, encryptAesGcm, generateId, sha256 } from '../crypto.js';
import { logAudit } from '../helpers.js';
import { handleZodError, requireAuth, type AuthenticatedRequest } from '../middleware.js';

export const lockerRouter = Router();
lockerRouter.use(requireAuth);

lockerRouter.get('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const search = String(req.query.search || '').trim().toLowerCase();
  let sql = `
    SELECT b.id, b.project_id, p.name as project_name, b.name, b.filename, b.version,
           b.uses_custom_passphrase, b.file_size, b.checksum_sha256, b.created_at
    FROM source_backups b
    LEFT JOIN projects p ON p.id = b.project_id
    WHERE b.owner_id = ?
  `;
  const params: any[] = [req.account!.id];
  if (search) {
    sql += ` AND (LOWER(b.name) LIKE ? OR LOWER(b.filename) LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`);
  }
  sql += ` ORDER BY b.created_at DESC`;
  res.json({ backups: db.prepare(sql).all(...params) });
});

lockerRouter.post('/', (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(100),
      filename: z.string().min(2).max(120),
      project_id: z.string().optional().nullable(),
      content: z.string().min(1).max(2_000_000),
      passphrase: z.string().max(128).optional().default(''),
      note: z.string().max(300).optional().default(''),
    });
    const data = schema.parse(req.body);
    const db = getDb();
    const id = generateId('bak');
    const customPass = data.passphrase.trim() || undefined;
    const enc = encryptAesGcm(data.content, customPass);
    const metaEnc = encryptAesGcm(JSON.stringify({ note: data.note, uploaded_by: req.account!.username }), customPass);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO source_backups (
        id, owner_id, project_id, name, filename, version, encrypted_payload,
        nonce, auth_tag, kdf_salt, uses_custom_passphrase, file_size, checksum_sha256, metadata_encrypted, created_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, req.account!.id, data.project_id || null, data.name, data.filename,
      enc.ciphertext, enc.nonce, enc.authTag, enc.salt,
      customPass ? 1 : 0, Buffer.byteLength(data.content, 'utf8'), sha256(data.content),
      JSON.stringify(metaEnc), now
    );

    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'locker.backup_created', targetType: 'backup', targetId: id, details: { filename: data.filename, custom_passphrase: !!customPass }, ipAddress: req.ip });
    res.status(201).json({
      backup: { id, name: data.name, filename: data.filename, version: 1, uses_custom_passphrase: !!customPass, file_size: Buffer.byteLength(data.content, 'utf8'), checksum_sha256: sha256(data.content), created_at: now },
      recovery_notice: customPass ? 'This backup uses your custom passphrase. Keyward cannot recover it if lost.' : 'Encrypted with AES-256-GCM authenticated vault encryption.',
    });
  } catch (err) {
    if (!handleZodError(err, res, req.requestId)) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to encrypt backup.' } });
    }
  }
});

lockerRouter.post('/:id/decrypt', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM source_backups WHERE id = ? AND owner_id = ?`).get(String(req.params.id), req.account!.id) as Record<string, any> | undefined;
  if (!row) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Backup not found.' } });

  const passphrase = row.uses_custom_passphrase ? String(req.body?.passphrase || '') : undefined;
  if (row.uses_custom_passphrase && !passphrase) {
    return res.status(400).json({ error: { code: 'PASSPHRASE_REQUIRED', message: 'Enter the custom passphrase used to encrypt this backup.' } });
  }
  try {
    const content = decryptAesGcm(
      { ciphertext: row.encrypted_payload, nonce: row.nonce, authTag: row.auth_tag, salt: row.kdf_salt },
      passphrase
    );
    logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'locker.backup_decrypted', targetType: 'backup', targetId: row.id, ipAddress: req.ip });
    res.json({ id: row.id, filename: row.filename, checksum_sha256: row.checksum_sha256, content });
  } catch {
    res.status(403).json({ error: { code: 'DECRYPTION_FAILED', message: 'Invalid passphrase or corrupted encrypted payload.' } });
  }
});

lockerRouter.delete('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`DELETE FROM source_backups WHERE id = ? AND owner_id = ?`).run(String(req.params.id), req.account!.id);
  logAudit({ ownerId: req.account!.id, actorId: req.account!.id, actorName: req.account!.username, action: 'locker.backup_deleted', targetType: 'backup', targetId: String(req.params.id), ipAddress: req.ip });
  res.json({ ok: true });
});
