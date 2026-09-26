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
  let isAlreadyDoneRevision = false

  if (jobName && Array.isArray(db.servicePlans)) {
    const normJob = normalizeJobString(jobName)
    const isGenericJob = /^(SERVIS|SERVICE|DONE|SELESAI|MAINTENANCE|BERKALA)$/i.test(normJob)

    // Cari plan aktif untuk unit ini yang belum done
    const activePlans = db.servicePlans.filter(
      (p: any) => p.unitId === unit.id && p.status !== 'done'
    )

    // Prioritas 1: Cocokkan nama job yang sama di antara plan aktif
    completedPlan = activePlans.find((p: any) => {
      const pJob = normalizeJobString(p.job)
      return pJob.includes(normJob) || normJob.includes(pJob)
    })

    // Prioritas 2: Jika nama job spesifik tidak ada di plan aktif,
    // periksa apakah sudah pernah ada plan dengan nama ini yang statusnya 'done' (kasus input ulang / revisi)
    if (!completedPlan && !isGenericJob) {
      const donePlans = db.servicePlans.filter(
        (p: any) => p.unitId === unit.id && p.status === 'done'
      )
      const existingDone = donePlans.find((p: any) => {
        const pJob = normalizeJobString(p.job)
        return pJob.includes(normJob) || normJob.includes(pJob)
      })
      if (existingDone) {
        completedPlan = existingDone
        isAlreadyDoneRevision = true
      }
    }

    // Prioritas 3: Hanya jika kata kunci generik ('servis', 'done'), ambil plan terdekat yang masih terbuka
    if (!completedPlan && isGenericJob && activePlans.length > 0) {
      activePlans.sort((a: any, b: any) =>
        String(a.plannedDate || '').localeCompare(String(b.plannedDate || ''))
      )
      completedPlan = activePlans[0]
    }

    if (completedPlan) {
      completedPlan.status = 'done'
      completedPlan.completionDate = serviceDate
      completedPlan.completionHm = newHm
      completedPlan.mechanicName = reporterName

      const noteEntry = isAlreadyDoneRevision
        ? `[WA Bot] Revisi data oleh ${reporterName} pada ${new Date().toLocaleString('id-ID')} (HM: ${newHm})`
        : `[WA Bot] Diselesaikan oleh ${reporterName} pada ${new Date().toLocaleString('id-ID')}`
      completedPlan.notes = completedPlan.notes
        ? `${completedPlan.notes}\n${noteEntry}`
        : noteEntry

      const CHAIN_ORDER = ['FGC', 'PS1', 'PS2', 'PS3']
      const normCompletedJob = normalizeJobString(completedPlan.job)

      // Multi-Step Continuous Auto-Kalibrasi Laju Kerja Riil (FGC -> PS1, PS1 -> PS2, PS2 -> PS3)
      const currentIdx = CHAIN_ORDER.findIndex((k) => normCompletedJob.includes(k) || k.includes(normCompletedJob))

      if (currentIdx > 0 && unit.autoCalibrateHm !== false) {
        const prevJobKey = CHAIN_ORDER[currentIdx - 1]
        const prevPlan = db.servicePlans.find(
          (p: any) => p.unitId === unit.id && normalizeJobString(p.job).includes(prevJobKey)
        )
        const prevDate = prevPlan?.completionDate || prevPlan?.plannedDate || (prevJobKey === 'FGC' ? unit.deliveryDate : undefined)
        const prevHm = prevPlan?.completionHm !== undefined ? Number(prevPlan.completionHm) : (prevJobKey === 'FGC' ? 0 : undefined)

        if (prevDate && serviceDate && serviceDate > prevDate && prevHm !== undefined && newHm > prevHm) {
          const diffMs = new Date(serviceDate).getTime() - new Date(prevDate).getTime()
          const diffDays = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)))
          const diffHm = newHm - prevHm
          const periodRate = Number((diffHm / diffDays).toFixed(1))

          // Safety Guard: Validasi batas fisik operasional harian (0.5 - 24.0 jam/hari)
          // Mendukung operasional tambang batubara (20 - 22 jam/hari) dan genset continuous (24 jam)
          if (periodRate < 0.5 || periodRate > 24.0) {
            const warnMsg = `⚠️ [Peringatan Kalibrasi] Laju terhitung (${periodRate} j/hari dari ${prevJobKey}→${normCompletedJob}) di luar batas fisik 24 jam sehari (atau < 0.5 j/hari). Laju unit (${unit.hoursPerDay || 7} j/hari) dipertahankan demi keamanan data.`
            completedPlan.notes = completedPlan.notes ? `${completedPlan.notes}\n${warnMsg}` : warnMsg
          } else {
            const oldRate = Number(unit.hoursPerDay) || 7
            // Jika PS1, gunakan langsung laju aktual periode pertama.
            // Jika PS2 atau PS3, gunakan pembobotan moving average 50:50 agar transisi adaptif tapi tetap stabil
            const newRate = currentIdx === 1 ? periodRate : Number((0.5 * oldRate + 0.5 * periodRate).toFixed(1))
            unit.hoursPerDay = newRate

            const isHighDuty = periodRate >= 18.0
            const prefix = isHighDuty ? '🔥 [High-Duty / Tambang]' : '[Auto-Kalibrasi]'
            const calibMsg = `${prefix} Laju kerja ${prevJobKey}→${normCompletedJob}: ${periodRate} j/hari (${diffHm} HM / ${diffDays} hari). Laju unit: ${oldRate} → ${newRate} Jam/Hari.`
            completedPlan.notes = completedPlan.notes ? `${completedPlan.notes}\n${calibMsg}` : calibMsg
          }
        }
      }

      // Dynamic Rolling: Perbarui baseDate dan plannedDate pada jadwal servis berikutnya berdasarkan tanggal aktual
      if (currentIdx >= 0 && currentIdx < CHAIN_ORDER.length - 1) {
        const nextJobKey = CHAIN_ORDER[currentIdx + 1]
        const unitPlans = db.servicePlans.filter((p: any) => p.unitId === unit.id)
        const nextPlan = unitPlans.find((p: any) => {
          const pJob = normalizeJobString(p.job)
          return (pJob.includes(nextJobKey) || nextJobKey.includes(pJob)) && p.status !== 'done'
        })

        if (nextPlan) {
          nextPlan.baseDate = serviceDate

          if (nextPlan.basis === 'hm' && nextPlan.hmInterval) {
            const hoursPerDay = Number(unit.hoursPerDay) || 2
            const daysPerWeek = Number(unit.daysPerWeek) || 6
            const hoursPerWeek = Math.max(1, hoursPerDay * daysPerWeek)
            const gapDays = Math.ceil((nextPlan.hmInterval / hoursPerWeek) * 7)

            const nextDate = new Date(serviceDate)
            nextDate.setDate(nextDate.getDate() + gapDays)
            nextPlan.plannedDate = nextDate.toISOString().split('T')[0]
          } else {
            const monthsMap: Record<string, number> = { FGC: 0, PS1: 1, PS2: 3, PS3: 6 }
            const m = monthsMap[nextJobKey] ?? 1
            const nextDate = new Date(serviceDate)
            nextDate.setMonth(nextDate.getMonth() + m)
            nextPlan.plannedDate = nextDate.toISOString().split('T')[0]
          }

          if (unit.warrantyEndDate && nextPlan.plannedDate > unit.warrantyEndDate) {
            nextPlan.plannedDate = unit.warrantyEndDate
          }

          // Sinkronisasi Kesiapan Spare Part pada Jadwal yang Bergeser (Rolling Parts Warning)
          if (nextPlan.partStatus !== 'ready' && nextPlan.plannedDate) {
            const diffDaysNext = Math.round((new Date(nextPlan.plannedDate).getTime() - new Date(serviceDate).getTime()) / (1000 * 60 * 60 * 24))
            if (diffDaysNext <= 14) {
              const partNotice = `📦 [Perhatian Part] Jadwal ${nextJobKey} jatuh tempo dalam ${diffDaysNext} hari (${nextPlan.plannedDate}), pastikan suku cadang segera disiapkan!`
              nextPlan.notes = nextPlan.notes ? `${nextPlan.notes}\n${partNotice}` : partNotice
            }
          }
        }
      }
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
