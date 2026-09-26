/**
 * Service Pembaruan Database Cabang untuk Two-Way WhatsApp Bot
 * Menangani pembaruan HM unit, penyelesaian status Service Plan (done),
 * serta penyimpanan aman (atomic & safe persistence) pada disk VPS.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')
const backupsDir = path.resolve(projectRoot, 'backups', 'wa_updates')

export interface UpdateHmOptions {
  branchCode: string
  unitId: string
  newHm: number
  jobName?: string
  serviceDate?: string
  reporterName: string
  forceSmallerHm?: boolean
}

export interface UpdateHmResult {
  success: boolean
  oldHm?: number
  newHm?: number
  unit?: any
  customerName?: string
  completedPlan?: any
  warning?: 'HM_SMALLER' | string
  error?: string
}

function getBranchDbFile(branchCodeInput: string): string {
  const code = (branchCodeInput || 'PLB').trim().toUpperCase()
  return path.resolve(dataDir, code === 'HO' ? 'db.json' : `db_${code}.json`)
}

function normalizeJobString(job?: string): string {
  if (!job) return ''
  return job.toUpperCase().replace(/[\s\-_]+/g, '')
}

/**
 * Eksekusi pembaruan HM dan status servis unit dari pesan WhatsApp
 */
export async function executeWaUpdate(opts: UpdateHmOptions): Promise<UpdateHmResult> {
  const {
    branchCode,
    unitId,
    newHm,
    jobName,
    serviceDate = new Date().toISOString().split('T')[0],
    reporterName,
    forceSmallerHm = false,
  } = opts

  const dbFile = getBranchDbFile(branchCode)

  if (!fs.existsSync(dbFile)) {
    return {
      success: false,
      error: `File database cabang ${branchCode} tidak ditemukan di server.`,
    }
  }

  let db: any
  try {
    const raw = fs.readFileSync(dbFile, 'utf8')
    db = JSON.parse(raw)
  } catch (err: any) {
    return {
      success: false,
      error: `Gagal membaca database cabang: ${err?.message || err}`,
    }
  }

  if (!Array.isArray(db.units)) {
    return {
      success: false,
      error: 'Struktur data units tidak valid di database cabang.',
    }
  }

  // 1. Cari Unit berdasarkan ID
  const unit = db.units.find((u: any) => u.id === unitId)
  if (!unit) {
    return {
      success: false,
      error: `Unit dengan ID ${unitId} tidak ditemukan di database cabang.`,
    }
  }

  const oldHm = Number(unit.hm) || 0

  // 2. Proteksi HM baru lebih kecil dari HM lama
  if (newHm < oldHm && !forceSmallerHm) {
    return {
      success: false,
      warning: 'HM_SMALLER',
      oldHm,
      newHm,
      unit,
    }
  }

  // Cari nama customer untuk laporan balasan yang ramah
  let customerName = 'Customer'
  if (Array.isArray(db.customers)) {
    const cust = db.customers.find((c: any) => c.id === unit.customerId)
    if (cust?.name) customerName = cust.name
  }

  // 3. Perbarui Data Unit
  unit.hm = newHm
  unit.hmUpdatedAt = serviceDate

  // 4. Jika ada Job Servis (Format B), cari ServicePlan yang cocok dan tandai DONE
  let completedPlan: any = null
  if (jobName && Array.isArray(db.servicePlans)) {
    const normJob = normalizeJobString(jobName)

    // Cari plan aktif untuk unit ini
    const unitPlans = db.servicePlans.filter(
      (p: any) => p.unitId === unit.id && p.status !== 'done'
    )

    // Prioritas 1: Cocokkan nama job yang sama
    completedPlan = unitPlans.find((p: any) => {
      const pJob = normalizeJobString(p.job)
      return pJob.includes(normJob) || normJob.includes(pJob)
    })

    // Prioritas 2: Jika tidak ada nama yang mirip, ambil plan terdekat yang masih terbuka
    if (!completedPlan && unitPlans.length > 0) {
      unitPlans.sort((a: any, b: any) =>
        String(a.plannedDate || '').localeCompare(String(b.plannedDate || ''))
      )
      completedPlan = unitPlans[0]
    }

    if (completedPlan) {
      completedPlan.status = 'done'
      completedPlan.completionDate = serviceDate
      completedPlan.completionHm = newHm
      completedPlan.mechanicName = reporterName

      const noteEntry = `[WA Bot] Diselesaikan oleh ${reporterName} pada ${new Date().toLocaleString('id-ID')}`
      completedPlan.notes = completedPlan.notes
        ? `${completedPlan.notes}\n${noteEntry}`
        : noteEntry
    }
  }

  // 5. Simpan Perubahan ke Disk secara Aman (Atomic Safe Write)
  try {
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true })
    }

    // Buat safe backup cepat
    const backupFile = path.resolve(
      backupsDir,
      `db_${branchCode}_pre_wa_${Date.now()}.json`
    )
    fs.copyFileSync(dbFile, backupFile)

    // Tulis ke temp file terlebih dahulu, lalu rename secara atomik
    const tempFile = `${dbFile}.tmp_${Date.now()}`
    fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf8')
    fs.renameSync(tempFile, dbFile)

    // 6. Broadcast Realtime SSE & Update Version agar browser langsung update instan (< 1 detik)
    try {
      const { bumpDbVersion, broadcastRealtimeEvent } = await import('./api.js')
      const newVersion = bumpDbVersion(branchCode)
      broadcastRealtimeEvent({
        type: 'db_updated',
        branch: branchCode,
        payload: {
          via: 'wa-bot',
          unitId: unit.id,
          hm: newHm,
          planId: completedPlan?.id,
          timestamp: new Date().toISOString(),
          dbVersion: newVersion,
        },
      })
      broadcastRealtimeEvent({
        type: 'delta_mutation',
        branch: branchCode,
        payload: {
          table: 'units',
          op: 'update',
          item: unit,
          plan: completedPlan,
          timestamp: new Date().toISOString(),
          dbVersion: newVersion,
        },
      })
    } catch (realtimeErr) {
      console.warn(`[WA-BOT-${branchCode}] Gagal broadcast realtime SSE:`, realtimeErr)
    }
  } catch (err: any) {
    return {
      success: false,
      error: `Gagal menyimpan pembaruan ke disk server: ${err?.message || err}`,
    }
  }

  return {
    success: true,
    oldHm,
    newHm,
    unit,
    customerName,
    completedPlan,
  }
}
