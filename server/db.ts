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

// Skema tabel Monitor WO (Master Type WO Resolution, Prefix Mapping, Assignment Mekanik, & Config WA Digest 08:00)
sysDb.exec(`
CREATE TABLE IF NOT EXISTS wo_resolution_types (
  type_wo TEXT PRIMARY KEY,
  desc TEXT NOT NULL,
  jenis_wo TEXT NOT NULL,
  max_days INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wo_prefix_mappings (
  prefix TEXT PRIMARY KEY,
  type_wo TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wo_overrides (
  wo_number TEXT PRIMARY KEY,
  mechanic TEXT NOT NULL DEFAULT '',
  type_wo TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  manual_status TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wo_overrides_mech ON wo_overrides(mechanic);

CREATE TABLE IF NOT EXISTS wo_wa_digest_config (
  id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  send_time TEXT NOT NULL DEFAULT '08:00',
  target_phone TEXT NOT NULL DEFAULT '082189682825',
  target_name TEXT NOT NULL DEFAULT 'Rohim',
  scope TEXT NOT NULL DEFAULT 'PILOT_3',
  sla_filter TEXT NOT NULL DEFAULT 'ACTIVE_ALL',
  workdays_only INTEGER NOT NULL DEFAULT 1,
  last_sent_date TEXT NOT NULL DEFAULT '',
  last_sent_at INTEGER NOT NULL DEFAULT 0,
  last_status TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS bitrix_wo_cache (
  wo_number TEXT PRIMARY KEY,
  task_id TEXT NOT NULL DEFAULT '',
  detail_path TEXT NOT NULL DEFAULT '',
  customer TEXT NOT NULL DEFAULT '',
  customer_id TEXT NOT NULL DEFAULT '',
  unit_model TEXT NOT NULL DEFAULT '',
  serial_number TEXT NOT NULL DEFAULT '',
  job_description TEXT NOT NULL DEFAULT '',
  responsible_name TEXT NOT NULL DEFAULT '',
  bitrix_status TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  workflow_status TEXT NOT NULL DEFAULT '',
  order_type TEXT NOT NULL DEFAULT '',
  bp_created_at TEXT NOT NULL DEFAULT '',
  detail_fetched_at INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bitrix_wo_status ON bitrix_wo_cache(bitrix_status, responsible_name);

-- Skema Auto Input Tiket Customer Care Bitrix & Manajemen Cookie Sesi
CREATE TABLE IF NOT EXISTS bitrix_sessions (
  account_key TEXT PRIMARY KEY,
  username TEXT NOT NULL DEFAULT '',
  cookies TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0,
  last_verified_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS auto_ticket_settings (
  id TEXT PRIMARY KEY,
  sheet_url TEXT NOT NULL,
  sheet_gid TEXT NOT NULL,
  branch_id TEXT NOT NULL DEFAULT '11',
  customer_code TEXT NOT NULL DEFAULT '41328',
  customer_name TEXT NOT NULL DEFAULT 'PT PUTRA PERKASA ABADI',
  lokasi TEXT NOT NULL DEFAULT 'Tanjung Enim',
  contact TEXT NOT NULL DEFAULT 'PT PUTRA PERKASA ABADI',
  no_hp TEXT NOT NULL DEFAULT '0000000000',
  email TEXT NOT NULL DEFAULT 'test@test',
  invoice_number TEXT NOT NULL DEFAULT '00000',
  description_unit TEXT NOT NULL DEFAULT 'COMMODITY OPTIONAL',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auto_ticket_submissions (
  row_key TEXT PRIMARY KEY,
  sheet_gid TEXT NOT NULL DEFAULT '',
  sheet_row_no TEXT NOT NULL DEFAULT '',
  plan_date TEXT NOT NULL DEFAULT '',
  code_unit TEXT NOT NULL DEFAULT '',
  material_group TEXT NOT NULL DEFAULT '',
  unit_model TEXT NOT NULL DEFAULT '',
  status_servis TEXT NOT NULL DEFAULT '',
  job_category TEXT NOT NULL DEFAULT '',
  hm_unit TEXT NOT NULL DEFAULT '',
  kerusakan_1 TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  bitrix_id TEXT NOT NULL DEFAULT '',
  ticket_number TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING',
  error_message TEXT NOT NULL DEFAULT '',
  submitted_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auto_ticket_date ON auto_ticket_submissions(plan_date, status);
`)

// Migrasi kolom Apps Script pada tabel auto_ticket (untuk DB yang sudah terlanjur dibuat)
try { sysDb.exec("ALTER TABLE auto_ticket_settings ADD COLUMN apps_script_url TEXT NOT NULL DEFAULT '';") } catch {}
try { sysDb.exec("ALTER TABLE auto_ticket_settings ADD COLUMN apps_script_secret TEXT NOT NULL DEFAULT '';") } catch {}
try { sysDb.exec("ALTER TABLE auto_ticket_settings ADD COLUMN default_job_category_id TEXT NOT NULL DEFAULT '20304';") } catch {}
try { sysDb.exec("ALTER TABLE auto_ticket_submissions ADD COLUMN sheet_write_status TEXT NOT NULL DEFAULT '';") } catch {}
try { sysDb.exec("ALTER TABLE auto_ticket_submissions ADD COLUMN sheet_write_message TEXT NOT NULL DEFAULT '';") } catch {}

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
