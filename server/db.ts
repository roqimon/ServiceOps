import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dataDir = path.resolve(__dirname, '..', 'data')

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true })
}

const dbPath = path.join(dataDir, 'serviceops_system.db')
export const sysDb = new DatabaseSync(dbPath)

// Aktifkan WAL mode untuk konkurensi tinggi & ACID reliability
sysDb.exec('PRAGMA journal_mode = WAL;')
sysDb.exec('PRAGMA synchronous = NORMAL;')
sysDb.exec('PRAGMA foreign_keys = ON;')
// Beri toleransi tunggu hingga 5000ms pada writer konkurensi sebelum SQLITE_BUSY
sysDb.exec('PRAGMA busy_timeout = 5000;')

// Skema tabel idempotency, audit log, wa outbox, dan wa history
sysDb.exec(`
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  branch TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('processing', 'completed', 'failed')),
  lease_expires_at INTEGER NOT NULL,
  response_status INTEGER,
  response_body TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_idempotency_lease ON idempotency_keys(lease_expires_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  branch TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  user TEXT NOT NULL,
  diff TEXT NOT NULL,
  correlation_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_branch_entity ON audit_logs(branch, entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at);

CREATE TABLE IF NOT EXISTS wa_outbox (
  id TEXT PRIMARY KEY,
  branch TEXT NOT NULL,
  recipient_phone TEXT NOT NULL,
  recipient_name TEXT,
  text TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  provider_msg_id TEXT,
  ack_status TEXT,
  metadata TEXT,
  status TEXT NOT NULL CHECK(status IN ('pending', 'claiming', 'sent', 'failed', 'skipped')),
  lease_expires_at INTEGER NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  correlation_id TEXT,
  created_at INTEGER NOT NULL,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_outbox_claim ON wa_outbox(status, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_outbox_dedup ON wa_outbox(recipient_phone, text_hash, created_at);

CREATE TABLE IF NOT EXISTS wa_history_records (
  id TEXT PRIMARY KEY,
  branch TEXT NOT NULL,
  recipient_phone TEXT NOT NULL,
  recipient_name TEXT,
  text TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  task_id TEXT,
  task_title TEXT,
  correlation_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wa_history_dedup ON wa_history_records(recipient_phone, text_hash, created_at);

CREATE TABLE IF NOT EXISTS db_versions (
  branch TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS branch_sessions (
  token TEXT PRIMARY KEY,
  identity TEXT NOT NULL,
  branch_code TEXT NOT NULL,
  is_super_user INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_branch_sessions_expires ON branch_sessions(expires);
`)

// Tambah kolom jika migrasi dari database lama (sebelum index dibuat)
try {
  sysDb.exec('ALTER TABLE wa_outbox ADD COLUMN provider_msg_id TEXT;')
} catch {}
try {
  sysDb.exec('ALTER TABLE wa_outbox ADD COLUMN ack_status TEXT;')
} catch {}
try {
  sysDb.exec('ALTER TABLE wa_history_records ADD COLUMN provider_msg_id TEXT;')
} catch {}

try {
  sysDb.exec('CREATE INDEX IF NOT EXISTS idx_outbox_provider_id ON wa_outbox(provider_msg_id);')
} catch {}

/**
 * Bersihkan idempotency key yang sudah kedaluwarsa.
 * KENAPA: tabel ini tumbuh tanpa batas (setiap payload save menghasilkan key baru),
 * dan baris 'completed' yang lama tidak pernah dibutuhkan lagi karena kunci
 * diturunkan dari hash payload — payload identik setelah berhari-hari tetap aman
 * diproses ulang (versi DB sudah berubah, optimistic lock yang menjaga).
 * Dipanggil berkala dari interval di server; aman dipanggil berulang.
 */
export function cleanupIdempotencyKeys(maxAgeMs = 24 * 60 * 60 * 1000): number {
  const cutoff = Date.now() - maxAgeMs
  try {
    const res = sysDb
      .prepare('DELETE FROM idempotency_keys WHERE created_at < ?')
      .run(cutoff)
    return res.changes
  } catch {
    return 0
  }
}

/**
 * Helper untuk menjalankan operasi tulis dengan proteksi busy retry
 */
export function withBusyRetry<T>(operation: () => T, maxRetries = 5, backoffMs = 50): T {
  let attempt = 0
  while (true) {
    try {
      return operation()
    } catch (err: any) {
      if (err.message && err.message.toLowerCase().includes('busy') && attempt < maxRetries) {
        attempt++
        const sleepMs = backoffMs * Math.pow(2, attempt) + Math.floor(Math.random() * 25)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, sleepMs)
        continue
      }
      throw err
    }
  }
}

/**
 * Simpan sesi otentikasi cabang ke SQLite agar bertahan melintasi restart PM2.
 */
export function saveBranchSessionDb(
  token: string,
  identity: string,
  branchCode: string,
  isSuperUser: boolean,
  expires: number
): void {
  try {
    sysDb.prepare(`
      INSERT INTO branch_sessions (token, identity, branch_code, is_super_user, expires)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(token) DO UPDATE SET
        identity = excluded.identity,
        branch_code = excluded.branch_code,
        is_super_user = excluded.is_super_user,
        expires = excluded.expires
    `).run(token, identity, branchCode, isSuperUser ? 1 : 0, expires)
  } catch (err) {
    console.error('[db] Gagal menyimpan branch session:', err)
  }
}

/**
 * Baca sesi cabang dari SQLite.
 */
export function getBranchSessionDb(token: string): {
  identity: string
  branchCode: string
  isSuperUser: boolean
  expires: number
} | null {
  try {
    const row = sysDb.prepare(`
      SELECT identity, branch_code, is_super_user, expires
      FROM branch_sessions
      WHERE token = ?
    `).get(token) as any
    if (!row) return null
    return {
      identity: row.identity,
      branchCode: row.branch_code,
      isSuperUser: Boolean(row.is_super_user),
      expires: Number(row.expires),
    }
  } catch {
    return null
  }
}

/**
 * Hapus sesi cabang dari SQLite (logout / expired).
 */
export function deleteBranchSessionDb(token: string): void {
  try {
    sysDb.prepare('DELETE FROM branch_sessions WHERE token = ?').run(token)
  } catch {}
}

/**
 * Bersihkan sesi cabang yang sudah kedaluwarsa dari SQLite.
 */
export function cleanupExpiredBranchSessionsDb(): number {
  try {
    const res = sysDb.prepare('DELETE FROM branch_sessions WHERE expires < ?').run(Date.now())
    return res.changes
  } catch {
    return 0
  }
}
