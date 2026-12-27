import crypto from 'node:crypto';

const MASTER_KEY_HEX =
  process.env.KEYWARD_MASTER_KEY ||
  crypto.createHash('sha256').update('keyward-dev-master-key-change-in-prod-v1').digest('hex');

export function getMasterKey(): Buffer {
  return Buffer.from(MASTER_KEY_HEX.slice(0, 64), 'hex');
}

export function generateId(prefix = ''): string {
  const raw = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  return prefix ? `${prefix}_${raw}` : raw;
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateLicenseKey(prefix = 'KW'): string {
  const seg = () => crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${seg()}-${seg()}-${seg()}-${seg()}`;
}

export function generateInviteCode(): string {
  const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `INV-${seg()}-${seg()}-${seg()}`;
}

export function generateApiKey(): { fullKey: string; prefix: string; hash: string } {
  const raw = crypto.randomBytes(24).toString('base64url');
  const fullKey = `kw_live_${raw}`;
  const prefix = fullKey.slice(0, 16);
  const hash = sha256(fullKey);
  return { fullKey, prefix, hash };
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(key, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

// AES-256-GCM authenticated encryption for Source Locker
export interface EncryptedPayload {
  ciphertext: string;
  nonce: string;
  authTag: string;
  salt: string;
}

export function encryptAesGcm(plaintext: string, passphrase?: string): EncryptedPayload {
  const salt = crypto.randomBytes(16);
  const key = passphrase
    ? crypto.scryptSync(passphrase, salt, 32)
    : crypto.scryptSync(getMasterKey().toString('hex'), salt, 32);
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    nonce: nonce.toString('base64'),
    authTag: authTag.toString('base64'),
    salt: salt.toString('base64'),
  };
}

export function decryptAesGcm(payload: EncryptedPayload, passphrase?: string): string {
  const salt = Buffer.from(payload.salt, 'base64');
  const key = passphrase
    ? crypto.scryptSync(passphrase, salt, 32)
    : crypto.scryptSync(getMasterKey().toString('hex'), salt, 32);
  const nonce = Buffer.from(payload.nonce, 'base64');
  const authTag = Buffer.from(payload.authTag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

// HMAC-SHA256 webhook signature with timestamp replay protection
export function signWebhookPayload(secret: string, timestamp: number, body: string): string {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

// Simple RFC 6238-like TOTP code generation (using HMAC-SHA1) for 2FA
export function generateTotpSecret(): string {
  return crypto.randomBytes(20).toString('hex').toUpperCase();
}

export function computeTotpCode(secretHex: string, windowOffset = 0): string {
  const counter = Math.floor(Date.now() / 30000) + windowOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const key = Buffer.from(secretHex, 'hex');
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secretHex: string, code: string): boolean {
  const trimmed = code.trim();
  if (!/^\d{6}$/.test(trimmed)) return false;
  for (const offset of [-1, 0, 1]) {
    if (computeTotpCode(secretHex, offset) === trimmed) return true;
  }
  return false;
}
