import type { DB, ServicePlan, Unit, Customer, Mechanic, MOMAction, MOMRecord } from './types'
import { effDate, getMatrixPartsForPlan, formatMatrixPartsForWhatsApp } from './rules'
import { startOfWeek, addDays, todayISO, diffDays } from './dates'
import {
  DEFAULT_WA_TEMPLATES,
  loadWATemplates,
  applyWATokens,
  detectSalutationTitle,
  formatContactPic,
  type WATokenData,
  type WATemplatesStore,
} from './waTemplates'

export type AlertMode = 'test' | 'trial' | 'active'
export type TargetRouting = 'test' | 'real'
export type AlertCategoryKey = 'overdue' | 'h7' | 'h30' | 'warranty30' | 'mom'

export interface WaQueueItem {
  id: string
  category: AlertCategoryKey
  categoryLabel: string
  categoryIcon: string
  targetName: string
  targetPhone: string
  realRecipientName: string
  realRecipientPhone: string
  isRedirected: boolean
  messageText: string
  taskTitle: string
  details: {
    unitModel?: string
    serial?: string
    customerName?: string
    taskDesc?: string
    effectiveDate?: string
    overdueDays?: number
    warrantyEnd?: string
  }
}

export interface CategoryMeta {
  key: AlertCategoryKey
  name: string
  shortLabel: string
  icon: string
  badgeBg: string
  badgeColor: string
  badgeBorder: string
  description: string
  targetRecipient: string
}

export const ALERT_CATEGORIES: CategoryMeta[] = [
  {
    key: 'overdue',
    name: 'Service Overdue (Jatuh Tempo)',
    shortLabel: 'Overdue',
    icon: '🔴',
    badgeBg: 'rgba(239, 68, 68, 0.12)',
    badgeColor: '#ef4444',
    badgeBorder: 'rgba(239, 68, 68, 0.3)',
    description: 'Unit alat yang servis berkala (PS1, PS2, PS3, FGC) sudah melewati tanggal jatuh tempo.',
    targetRecipient: 'Customer / PIC Unit',
  },
  {
    key: 'h7',
    name: 'Service H-7 (Mendekati Jadwal)',
    shortLabel: 'H-7',
    icon: '🟡',
    badgeBg: 'rgba(245, 158, 11, 0.12)',
    badgeColor: '#f59e0b',
    badgeBorder: 'rgba(245, 158, 11, 0.3)',
    description: 'Pengingat 7 hari sebelum jadwal servis berkala jatuh tempo agar unit dan customer siap.',
    targetRecipient: 'Customer / PIC Unit',
  },
  {
    key: 'h30',
    name: 'Service H-30 (Perencanaan Bulanan)',
    shortLabel: 'H-30',
    icon: '🟢',
    badgeBg: 'rgba(16, 185, 129, 0.12)',
    badgeColor: '#10b981',
    badgeBorder: 'rgba(16, 185, 129, 0.3)',
    description: 'Perencanaan servis 30 hari ke depan untuk alokasi pengadaan suku cadang resmi dan jadwal.',
    targetRecipient: 'PIC Service Cabang / Customer',
  },
  {
    key: 'warranty30',
    name: 'Garansi Unit H-30 (Masa Garansi Berakhir)',
    shortLabel: 'Garansi H-30',
    icon: '🔵',
    badgeBg: 'rgba(59, 130, 246, 0.12)',
    badgeColor: '#3b82f6',
    badgeBorder: 'rgba(59, 130, 246, 0.3)',
    description: 'Peringatan 30 hari sebelum masa garansi unit berakhir agar menjadwalkan inspeksi akhir.',
    targetRecipient: 'Customer / Owner Unit',
  },
  {
    key: 'mom',
    name: 'MOM Action Items (Tindak Lanjut Rapat)',
    shortLabel: 'Follow-up MOM',
    icon: '📋',
    badgeBg: 'rgba(139, 92, 246, 0.12)',
    badgeColor: '#8b5cf6',
    badgeBorder: 'rgba(139, 92, 246, 0.3)',
    description: 'Pengingat notulen rapat (MOM) yang berstatus Open langsung ke nomor WhatsApp PIC terkait.',
    targetRecipient: 'Mekanik / PIC yang Ditugaskan',
  },
]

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

function bucketOfDate(dStr: string, today: string): string {
  if (!dStr) return 'none'
  if (dStr < today) return 'overdue'
  const ws = startOfWeek(today)
  if (dStr < addDays(ws, 7)) return 'w1'
  if (dStr < addDays(ws, 14)) return 'w2'
  if (dStr < addDays(ws, 21)) return 'w3'
  if (dStr < addDays(ws, 28)) return 'w4'
  if (dStr < addDays(ws, 56)) return 'm2'
  if (dStr < addDays(ws, 84)) return 'm3'
  if (dStr < addDays(ws, 112)) return 'm4'
  return 'nextmonth'
}

function getPartsTextForPlan(db: DB, plan: ServicePlan, unit?: Unit): string {
  const matrixParts = getMatrixPartsForPlan(db, plan, unit)
  const planParts = (db.partRequirements || []).filter(
    (pr) => (plan.id && pr.servicePlanId === plan.id) || (pr as any).planId === plan.id
  )
  return formatMatrixPartsForWhatsApp(matrixParts, planParts, plan.job)
}

export function buildAlertQueue(
  db: DB,
  branchCode: string,
  selectedCategories: AlertCategoryKey[],
  mode: AlertMode,
  targetRouting: TargetRouting,
  redirectPhone: string,
  redirectName?: string,
  customTemplates?: Partial<WATemplatesStore>,
  categoryLimits?: Partial<Record<AlertCategoryKey, number>>,
  waSentMap?: Record<string, { sent: boolean; sentAt?: string }>,
  onlyPending?: boolean,
  dailyDispatchedCounts?: Record<string, number>
): {
  queue: WaQueueItem[]
  categoryCounts: Record<AlertCategoryKey, number>
  totalPending: number
  allItems: WaQueueItem[]
  grouped: Record<AlertCategoryKey, WaQueueItem[]>
} {
  const savedBranchTemplates = loadWATemplates(branchCode)
  const templates: WATemplatesStore = { ...DEFAULT_WA_TEMPLATES, ...savedBranchTemplates, ...(customTemplates || {}) }
  const branchCity = BRANCH_CITY_MAP[branchCode] || branchCode
  const branchName = `Cabang ${branchCity}`
  const salam = getTimeGreeting()
  const today = todayISO()

  const plans = Array.isArray(db.servicePlans) ? db.servicePlans : []
  const units = Array.isArray(db.units) ? db.units : []
  const customers = Array.isArray(db.customers) ? db.customers : []
  const momActions: MOMAction[] = Array.isArray(db.momActions) ? db.momActions : []
  const moms: MOMRecord[] = Array.isArray(db.moms) ? db.moms : []
  const mechanics = Array.isArray(db.mechanics) ? db.mechanics : []

  // Kumpulkan item per kategori
  const grouped: Record<AlertCategoryKey, WaQueueItem[]> = {
    overdue: [],
    h7: [],
    h30: [],
    warranty30: [],
    mom: [],
  }

  // 1. Service Plans (overdue, h7, h30)
  for (const plan of plans) {
    if (plan.status === 'done') continue
    const unit = units.find((u) => u.id === plan.unitId)
    const effectiveDate = effDate(db, plan, today)
    if (!effectiveDate) continue

    const bucket = bucketOfDate(effectiveDate, today)
    let catKey: AlertCategoryKey | null = null
    if (bucket === 'overdue') catKey = 'overdue'
    else if (bucket === 'w1') catKey = 'h7'
    else if (bucket === 'w2' || bucket === 'w3' || bucket === 'w4') catKey = 'h30'

    if (!catKey) continue

    const cust = customers.find((c) => c.id === (unit?.customerId || (plan as any).customerId))
    const realRecipientName = cust?.contact || cust?.name || plan.customerName || 'Customer'
    const realRecipientPhone = cust?.phone || (cust as any)?.picPhone || (cust as any)?.contactPhone || ''

    const rawContact = (cust?.contact || '').trim()
    const { pic, honorific } = formatContactPic(rawContact)

    const customerName = cust?.name || plan.customerName || 'Customer'
    const model = unit?.model || plan.unitModel || 'Unit'
    const sn = unit?.serial || plan.serial || '-'
    const job = plan.job || plan.serviceType || 'Servis Berkala'
    const tanggal = fmtDMY(effectiveDate)
    const lokasi = cust?.location || unit?.location || unit?.areaZone || branchCity
    const hm = plan.hmInterval ? `${plan.hmInterval} HM` : (unit?.hm ? `${unit.hm} HM` : '250 HM')

    const diff = diffDays(effectiveDate, today)

    let msg = ''
    const catMeta = ALERT_CATEGORIES.find((c) => c.key === catKey)!
    let overdueDays = 0

    if (catKey === 'overdue') {
      overdueDays = Math.abs(diff)
      const sisaHari = overdueDays > 0 ? `Lewat ${overdueDays} hari` : 'Hari ini'
      const data: WATokenData = { salam, pic, panggilan: honorific, customer: customerName, model, sn, job, tanggal, sisaHari, lokasi, hm, cabang: branchName }
      msg = applyWATokens(templates.serviceOverdue, data)
    } else if (catKey === 'h7') {
      const sisaHari = diff === 0 ? 'Hari ini' : `H-${diff} hari lagi`
      const data: WATokenData = { salam, pic, panggilan: honorific, customer: customerName, model, sn, job, tanggal, sisaHari, lokasi, hm, cabang: branchName }
      msg = applyWATokens(templates.serviceUpcoming, data)
    } else if (catKey === 'h30') {
      const sisaHari = `H-${diff} hari lagi`
      const part = getPartsTextForPlan(db, plan, unit)
      const data: WATokenData = { salam, pic, panggilan: honorific, customer: customerName, model, sn, job, tanggal, sisaHari, lokasi, hm, part, cabang: branchName }
      msg = applyWATokens(templates.serviceUpcoming30d, data)
    }

    const isRedirect = targetRouting === 'test'
    const finalPhone = isRedirect ? redirectPhone : realRecipientPhone
    const finalName = isRedirect ? (redirectName || 'Pengalihan Karyawan') : realRecipientName
    const finalMsg = msg

    grouped[catKey].push({
      id: `plan_${plan.id}_${catKey}`,
      category: catKey,
      categoryLabel: catMeta.name,
      categoryIcon: catMeta.icon,
      targetName: finalName,
      targetPhone: finalPhone,
      realRecipientName: customerName,
      realRecipientPhone,
      isRedirected: isRedirect,
      messageText: finalMsg,
      taskTitle: `Reminder ${catMeta.shortLabel} (${model} ${sn})`,
      details: {
        unitModel: model,
        serial: sn,
        customerName,
        effectiveDate,
        overdueDays: catKey === 'overdue' ? overdueDays : undefined,
      },
    })
  }

  // 2. Garansi H-30
  const warrantyMeta = ALERT_CATEGORIES.find((c) => c.key === 'warranty30')!
  for (const unit of units) {
    const wEnd = unit.warrantyEndDate || (unit as any).warrantyEnd || ''
    if (!wEnd) continue
    const diff = diffDays(wEnd, today)
    if (diff < 0 || diff > 30) continue

    const cust = customers.find((c) => c.id === unit.customerId)
    const realRecipientName = cust?.contact || cust?.name || 'Customer'
    const realRecipientPhone = cust?.phone || (cust as any)?.picPhone || (cust as any)?.contactPhone || ''

    const rawContact = (cust?.contact || '').trim()
    const { pic, honorific } = formatContactPic(rawContact)

    const customerName = cust?.name || 'Customer'
    const model = unit.model || 'Unit'
    const sn = unit.serial || '-'
    const lokasi = cust?.location || unit.location || unit.areaZone || branchCity
    const garansi = fmtDMY(wEnd)

    const data: WATokenData = { salam, pic, panggilan: honorific, customer: customerName, model, sn, lokasi, garansi, cabang: branchName }
    const msg = applyWATokens(templates.warrantyReminder, data)

    const isRedirect = targetRouting === 'test'
    const finalPhone = isRedirect ? redirectPhone : realRecipientPhone
    const finalName = isRedirect ? (redirectName || 'Pengalihan Karyawan') : realRecipientName
    const finalMsg = msg

    grouped.warranty30.push({
      id: `warranty_${unit.id}`,
      category: 'warranty30',
      categoryLabel: warrantyMeta.name,
      categoryIcon: warrantyMeta.icon,
      targetName: finalName,
      targetPhone: finalPhone,
      realRecipientName: customerName,
      realRecipientPhone,
      isRedirected: isRedirect,
      messageText: finalMsg,
      taskTitle: `Reminder Garansi (${model} ${sn})`,
      details: {
        unitModel: model,
        serial: sn,
        customerName,
        warrantyEnd: wEnd,
      },
    })
  }

  // 3. MOM Action Items
  const momMeta = ALERT_CATEGORIES.find((c) => c.key === 'mom')!
  const openMoms = momActions.filter((a) => !a.hidden && a.status === 'open')
  for (const act of openMoms) {
    const picName = Array.isArray(act.pic) && act.pic[0] ? act.pic[0] : 'PIC'
    const matchedMech = mechanics.find(
      (m) => m.name && m.name.toLowerCase().trim() === picName.toLowerCase().trim()
    ) || mechanics.find(
      (m) => m.name && m.name.toLowerCase().includes(picName.toLowerCase())
    )

    const realRecipientName = matchedMech ? matchedMech.name : picName
    const { pic, honorific } = formatContactPic(realRecipientName)
    const realRecipientPhone = matchedMech?.phone || ''
    const mom = moms.find((m) => m.id === act.momId)
    const cust = customers.find((c) => c.id === act.customerId)

    const customerName = cust?.name || `Internal ${branchName}`
    const tugas = act.description || 'Task Follow-up MOM'
    const tanggal = fmtDMY(act.dueDate)
    const catatan = (act as any).note || act.alertNote || 'Sedang dalam koordinasi pengerjaan'
    const rapat = mom?.title || 'Weekly Review Rapat Operasional'

    const data: WATokenData = { salam, pic, panggilan: honorific, customer: customerName, tugas, tanggal, catatan, rapat, cabang: branchName }
    const msg = applyWATokens(templates.momFollowup, data)

    const isRedirect = targetRouting === 'test'
    const finalPhone = isRedirect ? redirectPhone : realRecipientPhone
    const finalName = isRedirect ? (redirectName || 'Pengalihan Karyawan') : realRecipientName
    const finalMsg = msg

    grouped.mom.push({
      id: `mom_${act.id}`,
      category: 'mom',
      categoryLabel: momMeta.name,
      categoryIcon: momMeta.icon,
      targetName: finalName,
      targetPhone: finalPhone,
      realRecipientName,
      realRecipientPhone,
      isRedirected: isRedirect,
      messageText: finalMsg,
      taskTitle: `Follow-up MOM (${tugas.slice(0, 30)})`,
      details: {
        taskDesc: tugas,
        effectiveDate: act.dueDate,
        customerName,
      },
    })
  }

  // Hitung total item sebelum slicing
  const categoryCounts: Record<AlertCategoryKey, number> = {
    overdue: grouped.overdue.length,
    h7: grouped.h7.length,
    h30: grouped.h30.length,
    warranty30: grouped.warranty30.length,
    mom: grouped.mom.length,
  }
  const totalPending = Object.values(categoryCounts).reduce((a, b) => a + b, 0)

  // Buat antrean berdasarkan kategori yang dipilih dan batas maks per kategori
  const queue: WaQueueItem[] = []
  for (const catKey of selectedCategories) {
    const items = grouped[catKey] || []
    if (items.length === 0) continue

    // Jika mode Kirim Data Riil dan opsi hanya kirim yang belum di-WA aktif,
    // saring item yang belum terkirim terlebih dahulu SEBELUM dipotong oleh batas limit harian.
    let candidateItems = items
    if (targetRouting === 'real' && onlyPending && waSentMap) {
      const pending = items.filter((it) => !waSentMap[it.id]?.sent)
      if (pending.length > 0) {
        candidateItems = pending
      } else if (items.length > 0) {
        // Rotasi cerdas: jika seluruh unit dalam kategori ini sudah pernah dikirim sebelumnya,
        // gunakan rotasi dari unit yang paling lama dikirim (hindari pengiriman ganda pada hari yang sama)
        candidateItems = [...items]
          .sort((a, b) => {
            const tA = waSentMap[a.id]?.sentAt ? new Date(waSentMap[a.id].sentAt!).getTime() : 0
            const tB = waSentMap[b.id]?.sentAt ? new Date(waSentMap[b.id].sentAt!).getTime() : 0
            return tA - tB
          })
          .filter((it) => {
            const sentAt = waSentMap[it.id]?.sentAt
            return !sentAt || !sentAt.startsWith(today)
          })
      } else {
        candidateItems = []
      }

      // Urutkan item yang memiliki no HP valid di depan agar tidak membuang slot kuota harian
      candidateItems.sort((a, b) => {
        const aHasPhone = Boolean(a.targetPhone && a.targetPhone.replace(/\D/g, '').length >= 8)
        const bHasPhone = Boolean(b.targetPhone && b.targetPhone.replace(/\D/g, '').length >= 8)
        if (aHasPhone === bHasPhone) return 0
        return aHasPhone ? -1 : 1
      })
    }

    let limit = candidateItems.length
    if (categoryLimits && typeof categoryLimits[catKey] === 'number' && categoryLimits[catKey]! > 0) {
      const maxLimit = categoryLimits[catKey]!
      const alreadySent = dailyDispatchedCounts?.[catKey] || 0
      limit = Math.max(0, maxLimit - alreadySent)
    }

    queue.push(...candidateItems.slice(0, limit))
  }

  const allItems: WaQueueItem[] = [
    ...grouped.overdue,
    ...grouped.h7,
    ...grouped.h30,
    ...grouped.warranty30,
    ...grouped.mom,
  ]

  return { queue, categoryCounts, totalPending, allItems, grouped }
}
