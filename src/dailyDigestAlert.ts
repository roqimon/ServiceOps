import type { DB, ServicePlan, Unit, Customer } from './types'
import { todayISO, fmtDMY, diffDays } from './dates'
import { effDate, cleanModel } from './rules'
import { getCustomerShortName } from './customerColors'

export interface DailyDigestOptions {
  includeOverdue?: boolean
  includeH7?: boolean
  includeH30?: boolean
  includeWarranty?: boolean
}

export interface DailyDigestGroupItem {
  customerLabel: string
  job: string
  model: string
  serial: string
  diffDays: number // < 0 (overdue), > 0 (upcoming), === 0 (today)
  lineText: string
}

export interface DailyDigestData {
  todayStr: string
  overdue: DailyDigestGroupItem[]
  h7: DailyDigestGroupItem[]
  h30: DailyDigestGroupItem[]
  warranty: DailyDigestGroupItem[]
  totalItems: number
  messageText: string
}

/**
 * Format inisial/nama ringkas customer:
 * Contoh: "PT. BUKIT ASAM" -> "PT. BA" atau "PT. BUKIT ASAM" -> nama ringkas
 */
export function formatCustomerDigestInitial(fullName?: string): string {
  if (!fullName || fullName === '—' || fullName === '?') return 'CUST'
  const trimmed = fullName.trim()

  // Ambil tipe badan usaha jika ada (PT, CV, UD)
  const prefixMatch = trimmed.match(/^(PT|CV|UD|YAYASAN)\.?\s+/i)
  const prefix = prefixMatch ? prefixMatch[1].toUpperCase() + '.' : ''
  const nameWithoutPrefix = trimmed.replace(/^(PT|CV|UD|YAYASAN)\.?\s+/i, '').replace(/\s+TBK\.?$/i, '').trim()

  const words = nameWithoutPrefix.split(/\s+/).filter(Boolean)
  if (words.length === 0) return prefix || 'CUST'

  // Jika 1 kata (misal "HINDOLI"), gunakan kata tersebut jika pendek (<= 7 huruf) atau 3 huruf pertama
  if (words.length === 1) {
    const w = words[0].toUpperCase()
    return prefix ? `${prefix} ${w}` : w
  }

  // Jika multi-kata: ambil huruf depan dari tiap kata (misal: "BUKIT ASAM" -> "BA")
  const initials = words.map((w) => w[0].toUpperCase()).join('')
  return prefix ? `${prefix} ${initials}` : initials
}

/**
 * Susun data dan pesan teks WhatsApp Ringkasan Alert Harian (Daily Digest)
 */
export function buildDailyDigestMessage(
  db: DB,
  today: string = todayISO(),
  options: DailyDigestOptions = {
    includeOverdue: true,
    includeH7: true,
    includeH30: true,
    includeWarranty: true,
  },
): DailyDigestData {
  const unitsById = new Map<string, Unit>((db.units || []).map((u) => [u.id, u]))
  const custsById = new Map<string, Customer>((db.customers || []).map((c) => [c.id, c]))

  const overdueList: DailyDigestGroupItem[] = []
  const h7List: DailyDigestGroupItem[] = []
  const h30List: DailyDigestGroupItem[] = []
  const warrantyList: DailyDigestGroupItem[] = []

  // 1. Ekstrak Service Plans yang belum done
  const activePlans = (db.servicePlans || []).filter((p) => p && p.status !== 'done')

  for (const plan of activePlans) {
    const unit = plan.unitId ? unitsById.get(plan.unitId) : undefined
    const cust = unit?.customerId ? custsById.get(unit.customerId) : undefined
    const rawCustName = cust?.name || (plan as any).customerName || 'Customer'
    const custInitial = formatCustomerDigestInitial(rawCustName)

    const job = (plan.job || plan.serviceType || 'PS1').toUpperCase()
    const model = cleanModel(unit?.model || plan.unitModel || 'Unit')
    const serial = unit?.serial || plan.serial || '-'

    const planDate = effDate(db, plan, today)
    if (!planDate) continue

    // diff: rencana - hari ini (negatif = sudah lewat/overdue, positif = sekian hari ke depan)
    const diff = diffDays(today, planDate)

    if (diff < 0) {
      // Overdue: misal diff = -8 -> sudah lewat 8 hari -> (+8h)
      const delay = Math.abs(diff)
      overdueList.push({
        customerLabel: custInitial,
        job,
        model,
        serial,
        diffDays: diff,
        lineText: `• ${custInitial} - ${job} - ${model} - ${serial} (+${delay}h)`,
      })
    } else if (diff <= 7) {
      // H-7 (termasuk hari ini H-0 sampai H-7)
      const remaining = diff
      h7List.push({
        customerLabel: custInitial,
        job,
        model,
        serial,
        diffDays: diff,
        lineText: `• ${custInitial} - ${job} - ${model} - ${serial} (-${remaining}h)`,
      })
    } else if (diff <= 30) {
      // H-30 (hari ke-8 sampai ke-30)
      const remaining = diff
      h30List.push({
        customerLabel: custInitial,
        job,
        model,
        serial,
        diffDays: diff,
        lineText: `• ${custInitial} - ${job} - ${model} - ${serial} (-${remaining}h)`,
      })
    }
  }

  // 2. Ekstrak Garansi Habis H-30
  for (const unit of db.units || []) {
    if (!unit.warrantyEndDate) continue
    const wEnd = unit.warrantyEndDate.slice(0, 10)
    const diff = diffDays(today, wEnd)
    // Garansi yang akan berakhir dalam 30 hari ke depan (0 sampai 30)
    if (diff >= 0 && diff <= 30) {
      const cust = unit.customerId ? custsById.get(unit.customerId) : undefined
      const rawCustName = cust?.name || 'Customer'
      const custInitial = formatCustomerDigestInitial(rawCustName)
      const model = cleanModel(unit.model || 'Unit')
      const serial = unit.serial || '-'
      warrantyList.push({
        customerLabel: custInitial,
        job: 'GARANSI',
        model,
        serial,
        diffDays: diff,
        lineText: `• ${custInitial} - GARANSI - ${model} - ${serial} (-${diff}h)`,
      })
    }
  }

  // Urutkan per kategori (yang paling mendesak di atas)
  overdueList.sort((a, b) => a.diffDays - b.diffDays) // paling lama telat di atas
  h7List.sort((a, b) => a.diffDays - b.diffDays)      // paling dekat hari ini di atas
  h30List.sort((a, b) => a.diffDays - b.diffDays)     // paling dekat hari ini di atas
  warrantyList.sort((a, b) => a.diffDays - b.diffDays)

  // Susun Teks Pesan WhatsApp
  const sections: string[] = []
  let totalCount = 0

  const todayFmt = fmtDMY(today)
  sections.push(`📋 *ALERT SERVIS HARIAN (${todayFmt})*`)

  if (options.includeOverdue !== false && overdueList.length > 0) {
    totalCount += overdueList.length
    sections.push(`\n🔴 *OVERDUE (${overdueList.length} Unit)*\n` + overdueList.map((x) => x.lineText).join('\n'))
  }

  if (options.includeH7 !== false && h7List.length > 0) {
    totalCount += h7List.length
    sections.push(`\n🟡 *H-7 (${h7List.length} Unit)*\n` + h7List.map((x) => x.lineText).join('\n'))
  }

  if (options.includeH30 !== false && h30List.length > 0) {
    totalCount += h30List.length
    sections.push(`\n🟢 *H-30 (${h30List.length} Unit)*\n` + h30List.map((x) => x.lineText).join('\n'))
  }

  if (options.includeWarranty !== false && warrantyList.length > 0) {
    totalCount += warrantyList.length
    sections.push(`\n🔵 *WARRANTY HABIS H-30 (${warrantyList.length} Unit)*\n` + warrantyList.map((x) => x.lineText).join('\n'))
  }

  if (totalCount === 0) {
    sections.push('\n✅ _Tidak ada unit yang overdue atau mendekati jadwal servis hari ini._')
  } else {
    sections.push(`\n━━━━━━━━━━━━━━━━━━━━\n_Total: ${totalCount} unit perlu perhatian_`)
  }

  const messageText = sections.join('\n')

  return {
    todayStr: today,
    overdue: overdueList,
    h7: h7List,
    h30: h30List,
    warranty: warrantyList,
    totalItems: totalCount,
    messageText,
  }
}
