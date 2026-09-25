import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sendTextMessage, cleanPhone, type WaHistoryItem } from './waBotService.js'
import {
  DEFAULT_WA_TEMPLATES,
  applyWATokens,
  detectSalutationTitle,
  formatContactPic,
  type WATemplatesStore,
  type WATokenData,
} from '../src/waTemplates.ts'
import { formatMatrixPartsForWhatsApp } from '../src/rules.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')

export type AlertType = 'overdue' | 'h7' | 'h30' | 'warranty30'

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
}

const DEFAULT_SETTINGS: AlertSettings = {
  overdue: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '' },
  h7: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '' },
  h30: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '' },
  warranty30: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '' },
}

const BRANCH_CITY_MAP: Record<string, string> = {
  PLB: 'Palembang',
  SDP: 'Sidrap',
  BJM: 'Banjarmasin',
  BLP: 'Balikpapan',
  FRP: 'Freepass',
  JKT: 'Jakarta',
  PKB: 'Pekanbaru',
  SBY: 'Surabaya',
  SMD: 'Samarinda',
  SMG: 'Semarang',
  SPT: 'Sampit',
  TBT: 'Tebing Tinggi',
  HO: 'Kantor Pusat',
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

export function saveAlertSettings(branch: string, settings: any): void {
  try {
    const bCode = (branch || 'PLB').toUpperCase()
    fs.writeFileSync(settingsFile(bCode), JSON.stringify(settings, null, 2), 'utf8')

    // Sinkronkan juga ke data/db_${branch}.json jika file database cabang ada
    const dbFile = path.resolve(dataDir, `db_${bCode}.json`)
    if (fs.existsSync(dbFile)) {
      try {
        const raw = fs.readFileSync(dbFile, 'utf8')
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') {
          const cfg = parsed.waAlertConfig || parsed.waAlertSettings || {}
          const newSendTime = settings?.dailySendTime || settings?.overdue?.sendTime || (settings?.settings && (settings.settings.dailySendTime || settings.settings.overdue?.sendTime))
          if (newSendTime) {
            cfg.dailySendTime = newSendTime
          }
          if (settings?.isLocked !== undefined) {
            cfg.isLocked = settings.isLocked
          }
          parsed.waAlertConfig = { ...cfg, ...settings }
          parsed.waAlertSettings = { ...cfg, ...settings }
          fs.writeFileSync(dbFile, JSON.stringify(parsed, null, 2), 'utf8')
        }
      } catch {}
    }
  } catch (err) {
    console.error(`[WA-ALERT-${branch}] Gagal simpan settings:`, err)
  }
}

export function loadWATemplatesForServer(branch?: string): WATemplatesStore {
  try {
    const bSuffix = branch && branch !== 'HO' ? `_${branch.toUpperCase()}` : ''
    const branchFile = path.resolve(dataDir, `wa_templates${bSuffix}.json`)
    if (bSuffix && fs.existsSync(branchFile)) {
      const parsed = JSON.parse(fs.readFileSync(branchFile, 'utf8'))
      return { ...DEFAULT_WA_TEMPLATES, ...parsed }
    }
    const f = path.resolve(dataDir, 'wa_templates.json')
    if (fs.existsSync(f)) {
      const parsed = JSON.parse(fs.readFileSync(f, 'utf8'))
      return { ...DEFAULT_WA_TEMPLATES, ...parsed }
    }
  } catch {}
  return { ...DEFAULT_WA_TEMPLATES }
}

function fmtDMY(isoStr?: string): string {
  if (!isoStr) return '-'
  const parts = isoStr.split('-')
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`
  return isoStr
}

function getTimeGreeting(): string {
  const hour = new Date().getHours()
  if (hour >= 5 && hour < 11) return 'Selamat pagi'
  if (hour >= 11 && hour < 15) return 'Selamat siang'
  if (hour >= 15 && hour < 18) return 'Selamat sore'
  return 'Selamat malam'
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

function getPartsTextForPlan(dbData: any, plan: any): string {
  const planParts = (dbData.partRequirements || []).filter(
    (pr: any) => (plan.id && pr.servicePlanId === plan.id) || pr.planId === plan?.id,
  )
  return formatMatrixPartsForWhatsApp(undefined, planParts, plan?.job || plan?.serviceType)
}

export function typeLabel(type: AlertType): string {
  switch (type) {
    case 'overdue': return '🔴 Reminder Service Overdue'
    case 'h7': return '🟡 Reminder Service H-7'
    case 'h30': return '🟢 Reminder Service H-30'
    case 'warranty30': return '🔵 Reminder Garansi H-30'
  }
}

/**
 * Format pesan menggunakan Template Resmi ServiceOps (Option A)
 */
export function buildOfficialTemplateMessage(
  type: AlertType,
  cfg: AlertConfig,
  branchCode: string,
  item: any,
  dbData: any,
  totalCategoryItems?: number,
): string {
  const templates = loadWATemplatesForServer(branchCode)
  const branchCity = BRANCH_CITY_MAP[branchCode] || branchCode
  const branchName = `Cabang ${branchCity}`
  const salam = getTimeGreeting()

  let text = ''

  if (type === 'overdue' || type === 'h7' || type === 'h30') {
    const plan = item.plan
    const unit = item.unit
    const cust = item.customer
    const today = new Date()
    const effDate = plan.plannedDate || plan.effectiveDate || ''
    const d = effDate ? parseYMD(effDate) : today
    const diffDays = Math.round((d.getTime() - today.getTime()) / 86400000)

    const rawContact = (cust?.contact || '').trim()
    const { pic, honorific } = formatContactPic(rawContact)

    const customerName = cust?.name || plan.customerName || 'Customer'
    const model = unit?.model || plan.unitModel || 'Unit'
    const sn = unit?.serial || plan.serial || '-'
    const job = plan.job || plan.serviceType || 'Servis Berkala'
    const tanggal = fmtDMY(effDate)
    const lokasi = cust?.location || unit?.location || unit?.areaZone || branchCity
    const hm = plan.hmInterval ? `${plan.hmInterval} HM` : (unit?.hm ? `${unit.hm} HM` : '250 HM')

    if (type === 'overdue') {
      const overdueDays = Math.abs(diffDays)
      const sisaHari = overdueDays > 0 ? `Lewat ${overdueDays} hari` : 'Hari ini'
      const data: WATokenData = {
        salam,
        pic,
        panggilan: honorific,
        customer: customerName,
        model,
        sn,
        job,
        tanggal,
        sisaHari,
        lokasi,
        hm,
        cabang: branchName,
      }
      text = applyWATokens(templates.serviceOverdue, data)
    } else if (type === 'h7') {
      const sisaHari = diffDays === 0 ? 'Hari ini' : `H-${diffDays} hari lagi`
      const data: WATokenData = {
        salam,
        pic,
        panggilan: honorific,
        customer: customerName,
        model,
        sn,
        job,
        tanggal,
        sisaHari,
        lokasi,
        hm,
        cabang: branchName,
      }
      text = applyWATokens(templates.serviceUpcoming, data)
    } else if (type === 'h30') {
      const sisaHari = `H-${diffDays} hari lagi`
      const part = getPartsTextForPlan(dbData, plan)
      const data: WATokenData = {
        salam,
        pic,
        panggilan: honorific,
        customer: customerName,
        model,
        sn,
        job,
        tanggal,
        sisaHari,
        lokasi,
        hm,
        part,
        cabang: branchName,
      }
      text = applyWATokens(templates.serviceUpcoming30d, data)
    }
  } else if (type === 'warranty30') {
    const unit = item.unit
    const cust = item.customer
    const rawContact = (cust?.contact || '').trim()
    const { pic, honorific } = formatContactPic(rawContact)

    const customerName = cust?.name || 'Customer'
    const model = unit?.model || 'Unit'
    const sn = unit?.serial || '-'
    const lokasi = cust?.location || unit?.location || unit?.areaZone || branchCity
    const garansi = fmtDMY(unit.warrantyEnd || unit.warrantyEndDate)

    const data: WATokenData = {
      salam,
      pic,
      panggilan: honorific,
      customer: customerName,
      model,
      sn,
      lokasi,
      garansi,
      cabang: branchName,
    }
    text = applyWATokens(templates.warrantyReminder, data)
  }

  return text
}

/**
 * Evaluasi alert service & garansi untuk customer.
 * Menggunakan Template Resmi ServiceOps (Option A).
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
  const grouped: Record<string, { plan: any; unit: any; customer: any; targetPhone: string }[]> = {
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
    const { name: custName, phone: custPhone } = customerPhone(dbData, unit, plan)
    const customer = customers.find((c: any) => c.id === (unit?.customerId || plan?.customerId)) || { name: custName, phone: custPhone }

    let type: string | null = null
    if (bucket === 'overdue') type = 'overdue'
    else if (bucket === 'w1') type = 'h7'
    else if (bucket === 'w2' || bucket === 'w3' || bucket === 'w4') type = 'h30'

    if (!type) continue
    grouped[type].push({ plan, unit, customer, targetPhone: custPhone })
  }

  let sent = 0
  let skipped = 0

  // 1. Dispatch Overdue, H-7, H-30
  for (const [type, items] of Object.entries(grouped)) {
    if (items.length === 0) continue
    const cfg = settings[type as AlertType]
    if (!cfg.enabled) continue
    if (currentHM < cfg.sendTime) continue

    if (cfg.testMode) {
      // In test mode: Kirim 1 sampel pesan menggunakan template resmi ke testPhone
      const key = `${taskIdPrefix}sample:${type}:${todayYMD}`
      if (alreadySentToday(sess, key, todayYMD)) continue

      const targetPhone = cfg.testPhone
      if (!targetPhone) {
        skipped += items.length
        continue
      }

      const sample = items[0]
      const msg = buildOfficialTemplateMessage(type as AlertType, cfg, branchCode, sample, dbData, items.length)
      const res = await sendTextMessage(targetPhone, msg, `Template ${typeLabel(type as AlertType)}`, key, branchCode)
      if (res.ok) sent += 1
      else skipped += 1
    } else {
      // In live mode: Kirim template resmi ke masing-masing customer unit
      for (const item of items) {
        const key = `${taskIdPrefix}plan:${item.plan.id}:${todayYMD}`
        if (alreadySentToday(sess, key, todayYMD)) continue

        const targetPhone = item.targetPhone
        if (!targetPhone) {
          skipped += 1
          continue
        }

        const msg = buildOfficialTemplateMessage(type as AlertType, cfg, branchCode, item, dbData)
        const res = await sendTextMessage(targetPhone, msg, typeLabel(type as AlertType), key, branchCode)
        if (res.ok) sent += 1
        else skipped += 1
      }
    }
  }

  // 2. Dispatch Garansi H-30
  const warrantyCfg = settings.warranty30
  if (warrantyCfg.enabled && currentHM >= warrantyCfg.sendTime) {
    const warrantyItems: { unit: any; customer: any; targetPhone: string }[] = []
    for (const unit of units) {
      const wEnd = unit.warrantyEnd || unit.warrantyEndDate || ''
      if (!wEnd) continue
      const d = parseYMD(wEnd)
      const diff = Math.round((d.getTime() - today.getTime()) / 86400000)
      if (diff < 0 || diff > 30) continue
      const { name: custName, phone: custPhone } = customerPhone(dbData, unit, {})
      const customer = customers.find((c: any) => c.id === unit.customerId) || { name: custName, phone: custPhone }
      warrantyItems.push({ unit, customer, targetPhone: custPhone })
    }

    if (warrantyItems.length > 0) {
      if (warrantyCfg.testMode) {
        const key = `${taskIdPrefix}sample:warranty30:${todayYMD}`
        if (!alreadySentToday(sess, key, todayYMD)) {
          const targetPhone = warrantyCfg.testPhone
          if (targetPhone) {
            const sample = warrantyItems[0]
            const msg = buildOfficialTemplateMessage('warranty30', warrantyCfg, branchCode, sample, dbData, warrantyItems.length)
            const res = await sendTextMessage(targetPhone, msg, 'Template Reminder Garansi H-30', key, branchCode)
            if (res.ok) sent += 1
            else skipped += 1
          } else {
            skipped += 1
          }
        }
      } else {
        for (const item of warrantyItems) {
          const key = `${taskIdPrefix}warranty:${item.unit.id}:${todayYMD}`
          if (alreadySentToday(sess, key, todayYMD)) continue
          if (!item.targetPhone) {
            skipped += 1
            continue
          }
          const msg = buildOfficialTemplateMessage('warranty30', warrantyCfg, branchCode, item, dbData)
          const res = await sendTextMessage(item.targetPhone, msg, 'Reminder Garansi H-30', key, branchCode)
          if (res.ok) sent += 1
          else skipped += 1
        }
      }
    }
  }

  return { sent, skipped }
}