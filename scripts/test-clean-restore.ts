import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')
const testDbPath = path.join(dataDir, 'temp_clean_restore_test.db')

export interface CleanRestoreResult {
  step: string
  status: 'PASSED' | 'FAILED'
  details?: any
}

export function testCleanRestore(): {
  allPassed: boolean
  results: CleanRestoreResult[]
} {
  const results: CleanRestoreResult[] = []

  // Pastikan file temp lama dibersihkan jika ada
  if (fs.existsSync(testDbPath)) {
    try { fs.unlinkSync(testDbPath) } catch {}
  }

  let db: DatabaseSync | null = null

  try {
    // 1. Inisialisasi Empty Database dari Nol
    db = new DatabaseSync(testDbPath)
    results.push({ step: '1. Create Empty Database', status: 'PASSED' })

    // 2. Terapkan PRAGMA Production-grade
    db.exec('PRAGMA journal_mode = WAL;')
    db.exec('PRAGMA synchronous = NORMAL;')
    db.exec('PRAGMA foreign_keys = ON;')
    db.exec('PRAGMA busy_timeout = 5000;')
    results.push({ step: '2. Apply WAL & Safety PRAGMAs', status: 'PASSED' })

    // 3. Eksekusi Skema DDL Lengkap (Idempotency, Audit, WA Outbox, WA History, Entities)
    db.exec(`
      CREATE TABLE idempotency_keys (
        key TEXT PRIMARY KEY,
        branch TEXT NOT NULL,
        action TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('processing', 'completed', 'failed')),
        lease_expires_at INTEGER NOT NULL,
        response_status INTEGER,
        response_body TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_idempotency_lease ON idempotency_keys(lease_expires_at);

      CREATE TABLE audit_logs (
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
      CREATE INDEX idx_audit_branch_entity ON audit_logs(branch, entity, entity_id);
      CREATE INDEX idx_audit_created_at ON audit_logs(created_at);

      CREATE TABLE wa_outbox (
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
      CREATE INDEX idx_outbox_claim ON wa_outbox(status, lease_expires_at);
      CREATE INDEX idx_outbox_dedup ON wa_outbox(recipient_phone, text_hash, created_at);
      CREATE INDEX idx_outbox_provider_id ON wa_outbox(provider_msg_id);

      CREATE TABLE wa_history_records (
        id TEXT PRIMARY KEY,
        branch TEXT NOT NULL,
        recipient_phone TEXT NOT NULL,
        recipient_name TEXT,
        text TEXT NOT NULL,
        text_hash TEXT NOT NULL,
        provider_msg_id TEXT,
        status TEXT NOT NULL,
        error TEXT,
        task_id TEXT,
        task_title TEXT,
        correlation_id TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_wa_history_dedup ON wa_history_records(recipient_phone, text_hash, created_at);

      CREATE TABLE units (
        id TEXT PRIMARY KEY,
        branch TEXT NOT NULL,
        serial TEXT NOT NULL,
        model TEXT NOT NULL,
        customer_id TEXT,
        current_hm REAL DEFAULT 0,
        created_at INTEGER NOT NULL,
        UNIQUE(branch, serial)
      );
      CREATE INDEX idx_units_branch_serial ON units(branch, serial);

      CREATE TABLE service_plans (
        id TEXT PRIMARY KEY,
        branch TEXT NOT NULL,
        unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
        job TEXT NOT NULL,
        target_hm REAL NOT NULL CHECK(target_hm >= 0),
        planned_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_service_plans_unit ON service_plans(unit_id);
    `)
    results.push({ step: '3. Execute Complete DDL Schema', status: 'PASSED' })

    // 4. Injeksi Dataset Bersih (Baseline Invariants Dataset)
    const insertUnit = db.prepare(`
      INSERT INTO units (id, branch, serial, model, customer_id, current_hm, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    const insertPlan = db.prepare(`
      INSERT INTO service_plans (id, branch, unit_id, job, target_hm, planned_date, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)

    const now = Date.now()
    const baselineUnits = [
      { id: 'u_plb_01', branch: 'PLB', serial: 'EX200-001', model: 'ZX200-5G', cust: 'cust_01', hm: 1250 },
      { id: 'u_plb_02', branch: 'PLB', serial: 'EX200-002', model: 'ZX200-5G', cust: 'cust_01', hm: 2450 },
      { id: 'u_jkt_01', branch: 'JKT', serial: 'PC200-001', model: 'PC200-8', cust: 'cust_02', hm: 3800 },
      { id: 'u_sby_01', branch: 'SBY', serial: 'CAT320-001', model: 'CAT320D', cust: 'cust_03', hm: 5100 },
    ]

    for (const u of baselineUnits) {
      insertUnit.run(u.id, u.branch, u.serial, u.model, u.cust, u.hm, now)
    }

    const baselinePlans = [
      { id: 'p_01', branch: 'PLB', unitId: 'u_plb_01', job: 'PS 250', hm: 1500, date: '2026-10-01' },
      { id: 'p_02', branch: 'PLB', unitId: 'u_plb_02', job: 'PS 500', hm: 2500, date: '2026-10-05' },
      { id: 'p_03', branch: 'JKT', unitId: 'u_jkt_01', job: 'PS 1000', hm: 4000, date: '2026-10-10' },
      { id: 'p_04', branch: 'SBY', unitId: 'u_sby_01', job: 'PS 2000', hm: 6000, date: '2026-10-15' },
    ]

    for (const p of baselinePlans) {
      insertPlan.run(p.id, p.branch, p.unitId, p.job, p.hm, p.date, 'open', now)
    }
    results.push({ step: '4. Populate Clean Baseline Dataset', status: 'PASSED' })

    // 5. PRAGMA integrity_check & foreign_key_check
    const integrity = db.prepare('PRAGMA integrity_check;').all()
    const fkCheck = db.prepare('PRAGMA foreign_key_check;').all()

    const integrityOk = integrity.length === 1 && (integrity[0] as any).integrity_check === 'ok'
    const fkOk = fkCheck.length === 0

    if (integrityOk && fkOk) {
      results.push({ step: '5. PRAGMA integrity_check & foreign_key_check', status: 'PASSED' })
    } else {
      results.push({
        step: '5. PRAGMA integrity_check & foreign_key_check',
        status: 'FAILED',
        details: { integrity, fkCheck },
      })
    }

    // 6. Business Invariant 1: 0 Duplicate serials per branch
    const duplicateSerials = db.prepare(`
      SELECT branch, serial, COUNT(*) as cnt
      FROM units
      GROUP BY branch, serial
      HAVING cnt > 1
    `).all()

    if (duplicateSerials.length === 0) {
      results.push({ step: '6. Invariant 1: 0 Duplicate Serials Per Branch', status: 'PASSED' })
    } else {
      results.push({
        step: '6. Invariant 1: 0 Duplicate Serials Per Branch',
        status: 'FAILED',
        details: duplicateSerials,
      })
    }

    // 7. Business Invariant 2: 0 Orphan service plans (unit_id must exist in units)
    const orphanPlans = db.prepare(`
      SELECT sp.id, sp.unit_id
      FROM service_plans sp
      LEFT JOIN units u ON sp.unit_id = u.id
      WHERE u.id IS NULL
    `).all()

    if (orphanPlans.length === 0) {
      results.push({ step: '7. Invariant 2: 0 Orphan Service Plans', status: 'PASSED' })
    } else {
      results.push({
        step: '7. Invariant 2: 0 Orphan Service Plans',
        status: 'FAILED',
        details: orphanPlans,
      })
    }

    // 8. Business Invariant 3: 0 Negative Target HM
    const negativeHm = db.prepare(`
      SELECT id, unit_id, target_hm
      FROM service_plans
      WHERE target_hm < 0
    `).all()

    if (negativeHm.length === 0) {
      results.push({ step: '8. Invariant 3: 0 Negative Target HM', status: 'PASSED' })
    } else {
      results.push({
        step: '8. Invariant 3: 0 Negative Target HM',
        status: 'FAILED',
        details: negativeHm,
      })
    }

    // 9. Constraint Validation: Pastikan Foreign Key Constraint Aktif (mencegah penambahan orphan)
    let fkBlockedAsExpected = false
    try {
      insertPlan.run('orphan_test', 'PLB', 'non_existent_unit', 'PS 250', 500, '2026-10-01', 'open', now)
    } catch (err: any) {
      if (err.message && err.message.toLowerCase().includes('foreign key')) {
        fkBlockedAsExpected = true
      }
    }

    if (fkBlockedAsExpected) {
      results.push({ step: '9. Foreign Key Constraint Enforced (Orphan Rejected)', status: 'PASSED' })
    } else {
      results.push({ step: '9. Foreign Key Constraint Enforced', status: 'FAILED', details: 'Foreign key was not enforced' })
    }

    // 10. Constraint Validation: Pastikan Unique Constraint Aktif (mencegah serial ganda pada branch sama)
    let uniqueBlockedAsExpected = false
    try {
      insertUnit.run('u_dup', 'PLB', 'EX200-001', 'ZX200-5G', 'cust_01', 1250, now)
    } catch (err: any) {
      if (err.message && (err.message.toLowerCase().includes('unique') || err.message.toLowerCase().includes('constraint'))) {
        uniqueBlockedAsExpected = true
      }
    }

    if (uniqueBlockedAsExpected) {
      results.push({ step: '10. Unique Constraint Enforced (Duplicate Serial Rejected)', status: 'PASSED' })
    } else {
      results.push({ step: '10. Unique Constraint Enforced', status: 'FAILED', details: 'Unique constraint was not enforced' })
    }
  } catch (err: any) {
    results.push({ step: 'Execution Error', status: 'FAILED', details: err.message })
  } finally {
    if (db) {
      try { db.close() } catch {}
    }
    // Hapus temporary test DB
    if (fs.existsSync(testDbPath)) {
      try { fs.unlinkSync(testDbPath) } catch {}
    }
    const walFile = `${testDbPath}-wal`
    if (fs.existsSync(walFile)) {
      try { fs.unlinkSync(walFile) } catch {}
    }
    const shmFile = `${testDbPath}-shm`
    if (fs.existsSync(shmFile)) {
      try { fs.unlinkSync(shmFile) } catch {}
    }
  }

  const allPassed = results.every((r) => r.status === 'PASSED')
  return { allPassed, results }
}

// CLI Runner
const isMain = process.argv[1] && /test-clean-restore\.[tj]s$/i.test(process.argv[1])
if (isMain) {
  console.log('🧪 Menjalankan Clean Environment Restore & Business Invariants Test...')
  const { allPassed, results } = testCleanRestore()

  console.table(
    results.map((r) => ({
      Langkah: r.step,
      Status: r.status === 'PASSED' ? '✅ PASSED' : '❌ FAILED',
      Catatan: r.details ? JSON.stringify(r.details) : 'OK',
    }))
  )

  if (allPassed) {
    console.log(`\n🎉 SEMUA 10/10 RESTORE & INVARIANT CHECKS BERHASIL DARI EMPTY DATABASE!`)
    process.exit(0)
  } else {
    console.error(`\n❌ RESTORE TEST GAGAL!`)
    process.exit(1)
  }
}
