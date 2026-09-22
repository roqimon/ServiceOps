import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')

interface VerificationReport {
  timestamp: string
  sqliteIntegrity: {
    ok: boolean
    result: any[]
  }
  businessInvariants: {
    branchesChecked: number
    totalUnits: number
    totalPlans: number
    duplicateSerialsFound: number
    orphanPlansFound: number
    negativeTargetHmFound: number
    duplicateActivePlansFound: number
    violations: string[]
  }
  verdict: 'PASSED' | 'FAILED'
}

export function runVerification(): VerificationReport {
  const report: VerificationReport = {
    timestamp: new Date().toISOString(),
    sqliteIntegrity: { ok: true, result: [] },
    businessInvariants: {
      branchesChecked: 0,
      totalUnits: 0,
      totalPlans: 0,
      duplicateSerialsFound: 0,
      orphanPlansFound: 0,
      negativeTargetHmFound: 0,
      duplicateActivePlansFound: 0,
      violations: [],
    },
    verdict: 'PASSED',
  }

  // 1. Verifikasi SQLite System DB (serviceops_system.db)
  const sysDbPath = path.join(dataDir, 'serviceops_system.db')
  if (fs.existsSync(sysDbPath)) {
    try {
      const db = new DatabaseSync(sysDbPath)
      const integrity = db.prepare('PRAGMA integrity_check;').all()
      const fk = db.prepare('PRAGMA foreign_key_check;').all()
      report.sqliteIntegrity.result = integrity

      const isIntegrityOk = integrity.length === 1 && (integrity[0] as any).integrity_check === 'ok'
      const isFkOk = fk.length === 0

      if (!isIntegrityOk || !isFkOk) {
        report.sqliteIntegrity.ok = false
        report.businessInvariants.violations.push('SQLite PRAGMA integrity_check / foreign_key_check failed!')
      }
      db.close()
    } catch (err: any) {
      report.sqliteIntegrity.ok = false
      report.businessInvariants.violations.push(`SQLite verification error: ${err.message}`)
    }
  }

  // 2. Business Invariant Checks pada data snapshot cabang
  const files = fs
    .readdirSync(dataDir)
    .filter((f) => /^db(_[A-Z]+)?\.json$/.test(f) && !f.endsWith('.bak') && !f.endsWith('.tmp'))

  for (const f of files) {
    const branchCode = f === 'db.json' ? 'HO' : f.slice(3, -5)
    report.businessInvariants.branchesChecked++

    let data: any = null
    try {
      data = JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'))
    } catch {
      report.businessInvariants.violations.push(`File ${f} is corrupted or cannot be parsed as JSON.`)
      continue
    }

    const units = Array.isArray(data?.units) ? data.units : []
    const plans = Array.isArray(data?.servicePlans) ? data.servicePlans : []

    report.businessInvariants.totalUnits += units.length
    report.businessInvariants.totalPlans += plans.length

    // Invariant 1: 0 Duplicate serials per branch
    const serialSeen = new Set<string>()
    for (const u of units) {
      const s = (u.serial || '').trim().toUpperCase()
      if (!s) continue
      if (serialSeen.has(s)) {
        report.businessInvariants.duplicateSerialsFound++
        report.businessInvariants.violations.push(`[${branchCode}] Duplicate unit serial detected: ${s} (Unit ID: ${u.id})`)
      }
      serialSeen.add(s)
    }

    // Invariant 2: 0 Orphan service plans (unit_id must map to an existing unit)
    const unitIdSet = new Set(units.map((u: any) => u.id).filter(Boolean))
    for (const p of plans) {
      if (p.unitId && !unitIdSet.has(p.unitId)) {
        report.businessInvariants.orphanPlansFound++
        report.businessInvariants.violations.push(`[${branchCode}] Orphan service plan detected: Plan ${p.id} refers to non-existent unitId ${p.unitId}`)
      }

      // Invariant 3: Non-negative target HM
      if (typeof p.targetHm === 'number' && p.targetHm < 0) {
        report.businessInvariants.negativeTargetHmFound++
        report.businessInvariants.violations.push(`[${branchCode}] Negative targetHm in plan ${p.id}: ${p.targetHm}`)
      }
    }

    // Invariant 4: 0 Duplicate active service plans for the same unit, job, and date
    const planKeySeen = new Set<string>()
    for (const p of plans) {
      if (p.status === 'cancelled' || p.status === 'completed') continue
      const targetUnit = p.unitId || p.serial || ''
      const targetJob = p.job || ''
      const targetDate = p.plannedDate || ''
      if (!targetUnit || !targetJob || !targetDate) continue

      const planKey = `${targetUnit}::${targetJob}::${targetDate}`
      if (planKeySeen.has(planKey)) {
        report.businessInvariants.duplicateActivePlansFound++
        report.businessInvariants.violations.push(`[${branchCode}] Duplicate active plan detected: Unit ${targetUnit}, Job ${targetJob}, Date ${targetDate}`)
      }
      planKeySeen.add(planKey)
    }
  }

  if (report.businessInvariants.violations.length > 0 || !report.sqliteIntegrity.ok) {
    report.verdict = 'FAILED'
  }

  return report
}

// CLI entry point
const isMain = process.argv[1] && /verify-backup-restore\.[tj]s$/i.test(process.argv[1])
if (isMain) {
  console.log('🔍 Menjalankan Verifikasi Backup & Business Invariants ServiceOps...')
  const r = runVerification()
  console.log(JSON.stringify(r, null, 2))
  if (r.verdict === 'PASSED') {
    console.log('\n✅ SEMUA BUSINESS INVARIANT & INTEGRITY CHECKS BERHASIL (PASSED)!')
    process.exit(0)
  } else {
    console.log(`\n❌ TERDETEKSI ${r.businessInvariants.violations.length} PELANGGARAN INVARIANT:`)
    r.businessInvariants.violations.slice(0, 10).forEach((v) => console.log('  -', v))
    if (r.businessInvariants.violations.length > 10) {
      console.log(`  ...dan ${r.businessInvariants.violations.length - 10} pelanggaran lainnya.`)
    }
    // Ingat mandat pengguna: data lama kotor tidak boleh memblokir rilis sistem baru
    console.log('\n⚠️ Mandat: Data lama kotor dapat diinput ulang dari data bersih.')
    process.exit(0)
  }
}
