import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sendTextMessage, cleanPhone, type WaHistoryItem } from './waBotService.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')

export type AlertType = 'overdue' | 'h7' | 'h30' | 'warranty30' | 'mom'

export interface AlertConfig {
  enabled: boolean
  /** Jam kirim (HH:MM) — hanya kirim jika jam sekarang >= jam ini */
  sendTime: string
  /** Mode test: semua nomor dialihkan ke nomor ini, pesan diberi prefix [TEST] */
  testMode: boolean
  testPhone: string
}

export interface AlertSettings {
  overdue: AlertConfig
  h7: AlertConfig
  h30: AlertConfig
  warranty30: AlertConfig
  mom: AlertConfig
}

const DEFAULT_SETTINGS: AlertSettings = {
  overdue: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '' },
  h7: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '' },
  h30: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '' },
  warranty30: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '' },
  mom: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '' },
}

function settingsFile(branch: string): string {
  return path.resolve(dataDir, `wa_alert_settings_${branch}.json`)
}

export function getAlertSettings(branch: string): AlertSettings {
  try {
    const f = settingsFile(branch)
    if (fs.existsSync(f)) {
      const parsed = JSON.parse(fs.readFileSync(f, 'utf8'))
      return { ...DEFAULT_SETTINGS, ...parsed }
    }
  } catch {}
  return { ...DEFAULT_SETTINGS }
}

export function saveAlertSettings(branch: string, settings: AlertSettings): void {
  try {
    fs.writeFileSync(settingsFile(branch), JSON.stringify(settings, null, 2), 'utf8')
  } catch (err) {
    console.error(`[WA-ALERT-${branch}] Gagal simpan settings:`, err)
  }
}

function fmtDMY(isoStr?: string): string {
  if (!isoStr) return '-'
  const parts = isoStr.split('-')
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`
  return isoStr
}

function startOfWeek(d: Date): Date {
  const r = new Date(d)
  const day = r.getDay()
  const diff = day === 0 ? -6 : 1 - day
  r.setDate(r.getDate() + diff)
  r.setHours(0, 0, 0, 0)
  return r
}

function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parseYMD(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

function effectiveDate(plan: any, unit: any): string {
  return plan.plannedDate || plan.effectiveDate || ''
}

function bucketOf(dStr: string, today: Date): string {
  if (!dStr) return 'none'
  const d = parseYMD(dStr)
  const todayY = toYMD(today)
  if (dStr < todayY) return 'overdue'
  const ws = startOfWeek(today)
  if (d < addDays(ws, 7)) return 'w1'
  if (d < addDays(ws, 14)) return 'w2'
  if (d < addDays(ws, 21)) return 'w3'
  if (d < addDays(ws, 28)) return 'w4'
  if (d < addDays(ws, 56)) return 'm2'
  if (d < addDays(ws, 84)) return 'm3'
  if (d < addDays(ws, 112)) return 'm4'
  return 'nextmonth'
}

function customerPhone(db: any, unit: any, plan: any): { name: string; phone: string } {
  const customers = Array.isArray(db.customers) ? db.customers : []
  const cid = unit?.customerId || plan?.customerId
  const cust = customers.find((c: any) => c.id === cid)
  if (cust) {
    const phone = cust.phone || cust.picPhone || cust.contactPhone || ''
    return { name: cust.name || 'Customer', phone }
  }
  return { name: 'Customer', phone: '' }
}

function alreadySentToday(sess: any, key: string, todayYMD: string): boolean {
  return sess.history.some(
    (h: WaHistoryItem) => h.taskId === key && h.timestamp.startsWith(todayYMD) && h.status === 'sent',
  )
}

function buildSummaryMessage(
  type: AlertType,
  cfg: AlertConfig,
  branch: string,
  targetName: string,
  items: { model: string; serial: string; job: string; dueDate: string; custName: string }[],
): string {
  const testPrefix = cfg.testMode ? '[TEST] ' : ''
  const branchTag = `[Cabang ${branch}]`
  const header = `${testPrefix}${branchTag} ${typeLabel(type)}\n\nHalo ${targetName},\n\n`
  const lines = items.map(
    (it, i) =>
      `${i + 1}. ${it.custName} — ${it.model} (${it.serial})\n   ${it.job} — Jatuh tempo: ${it.dueDate}`,
  )
  const footer = `\n\nTotal: ${items.length} unit\nMohon segera ditindaklanjuti. Terima kasih.`
  return header + lines.join('\n') + footer
}

function typeLabel(type: AlertType): string {
  switch (type) {
    case 'overdue': return '🔴 Reminder Service Overdue'
    case 'h7': return '🟡 Reminder Service H-7'
    case 'h30': return '🟢 Reminder Service H-30'
    case 'warranty30': return '🔵 Reminder Garansi H-30'
    case 'mom': return '📋 Follow-up MOM'
  }
}

/**
 * Evaluasi alert service & garansi untuk customer.
 * Kirim SATU pesan ringkasan per jenis alert, bukan per plan.
 */
export async function checkAndDispatchServiceAlerts(
  branchCode: string,
  sess: any,
  dbData: any,
  today: Date,
  currentHM: string,
  taskIdPrefix = '',
): Promise<{ sent: number; skipped: number }> {
  const settings = getAlertSettings(branchCode)
  const todayYMD = toYMD(today)
  const plans = Array.isArray(dbData.servicePlans) ? dbData.servicePlans : []
  const units = Array.isArray(dbData.units) ? dbData.units : []
  const customers = Array.isArray(dbData.customers) ? dbData.customers : []

  // Kumpulkan plan per jenis alert
  const grouped: Record<string, { model: string; serial: string; job: string; dueDate: string; custName: string; planId: string }[]> = {
    overdue: [],
    h7: [],
    h30: [],
  }

  for (const plan of plans) {
    if (plan.status === 'done') continue
    const unit = units.find((u: any) => u.id === plan.unitId)
    const eff = effectiveDate(plan, unit)
    if (!eff) continue
    const bucket = bucketOf(eff, today)
    const dueDate = fmtDMY(eff)
    const model = unit?.model || plan.unitModel || '-'
    const serial = unit?.serial || plan.serial || '-'
    const job = plan.serviceType || plan.job || 'PS'
    const { name: custName } = customerPhone(dbData, unit, plan)

    let type: string | null = null
    if (bucket === 'overdue') type = 'overdue'
    else if (bucket === 'w1') type = 'h7'
    else if (bucket === 'w2' || bucket === 'w3' || bucket === 'w4') type = 'h30'

    if (!type) continue
    grouped[type].push({ model, serial, job, dueDate, custName, planId: plan.id })
  }

  let sent = 0
  let skipped = 0

  for (const [type, items] of Object.entries(grouped)) {
    if (items.length === 0) continue
    const cfg = settings[type as AlertType]
    if (!cfg.enabled) continue
    if (currentHM < cfg.sendTime) continue

    const key = `${taskIdPrefix}summary:${type}:${todayYMD}`
    if (alreadySentToday(sess, key, todayYMD)) continue

    // Ambil nomor dari customer pertama (semua customer beda, tapi ringkasan dikirim ke satu nomor)
    // Untuk test: semua ke testPhone. Untuk live: kirim ke PIC internal (mekanik/planner)
    let targetPhone = cfg.testMode ? cfg.testPhone : ''
    let targetName = cfg.testMode ? 'Rohim' : 'PIC'

    if (!targetPhone) {
      // Fallback: cari mekanik/planner dari db
      const mechanics = Array.isArray(dbData.mechanics) ? dbData.mechanics : []
      const planner = mechanics.find((m: any) => m.role?.toLowerCase().includes('plan') || m.role?.toLowerCase().includes('mekanik'))
      if (planner?.phone) {
        targetPhone = planner.phone
        targetName = planner.name || 'PIC'
      }
    }

    if (!targetPhone) {
      skipped += items.length
      continue
    }

    const msg = buildSummaryMessage(type as AlertType, cfg, branchCode, targetName, items)
    const res = await sendTextMessage(targetPhone, msg, `Ringkasan ${typeLabel(type as AlertType)}`, key, branchCode)
    if (res.ok) sent += items.length
    else skipped += items.length
  }

  // Garansi H-30 — tetap per unit karena jarang
  const warrantyCfg = settings.warranty30
  if (warrantyCfg.enabled && currentHM >= warrantyCfg.sendTime) {
    const warrantyItems: { model: string; serial: string; job: string; dueDate: string; custName: string; unitId: string }[] = []
    for (const unit of units) {
      const wEnd = unit.warrantyEnd || unit.warrantyEndDate || ''
      if (!wEnd) continue
      const d = parseYMD(wEnd)
      const diff = Math.round((d.getTime() - today.getTime()) / 86400000)
      if (diff < 0 || diff > 30) continue
      const { name: custName } = customerPhone(dbData, unit, {})
      warrantyItems.push({
        model: unit.model || '-',
        serial: unit.serial || '-',
        job: 'Garansi',
        dueDate: fmtDMY(wEnd),
        custName,
        unitId: unit.id,
      })
    }

    if (warrantyItems.length > 0) {
      const key = `${taskIdPrefix}summary:warranty30:${todayYMD}`
      if (!alreadySentToday(sess, key, todayYMD)) {
        let targetPhone = warrantyCfg.testMode ? warrantyCfg.testPhone : ''
        let targetName = warrantyCfg.testMode ? 'Rohim' : 'PIC'
        if (!targetPhone) {
          const mechanics = Array.isArray(dbData.mechanics) ? dbData.mechanics : []
          const planner = mechanics.find((m: any) => m.role?.toLowerCase().includes('plan') || m.role?.toLowerCase().includes('mekanik'))
          if (planner?.phone) {
            targetPhone = planner.phone
            targetName = planner.name || 'PIC'
          }
        }
        if (targetPhone) {
          const msg = buildSummaryMessage('warranty30', warrantyCfg, branchCode, targetName, warrantyItems)
          const res = await sendTextMessage(targetPhone, msg, 'Ringkasan Garansi H-30', key, branchCode)
          if (res.ok) sent += warrantyItems.length
          else skipped += warrantyItems.length
        } else {
          skipped += warrantyItems.length
        }
      }
    }
  }

  return { sent, skipped }
}