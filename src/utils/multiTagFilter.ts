/**
 * Utility Multi-Tag Semantic Filter Engine
 * Mengintegrasikan pencocokan semantik berbasis entitas terstruktur (Year, Month, Status, Readiness, Job, Customer, Model, Location)
 * serta pencarian teks bebas (Free-text full text search untuk parts, work orders, notes, dll.).
 */
import { cleanModel, standardJobKey } from '../rules'
import { getCustomerAliases, KNOWN_CUSTOMER_ALIASES, KNOWN_CUSTOMER_CODES } from '../customerColors'
import type { Customer } from '../types'

export type FilterTokenCategory =
  | 'date'
  | 'date-range'
  | 'year'
  | 'month'
  | 'quarter'
  | 'period'
  | 'status'
  | 'readiness'
  | 'support'
  | 'priority'
  | 'job'
  | 'basis'
  | 'customer'
  | 'model'
  | 'productFamily'
  | 'location'
  | 'mechanic'
  | 'unit'
  | 'warranty'
  | 'general'

export interface FilterAtom {
  raw: string
  category: FilterTokenCategory
  dateValue?: string // YYYY-MM-DD or YYYY-MM
  startDate?: string // YYYY-MM-DD (untuk rentang tanggal)
  endDate?: string // YYYY-MM-DD (untuk rentang tanggal)
  year?: string
  month?: number // 1..12
  day?: number // 1..31
  quarterValue?: 'Q1' | 'Q2' | 'Q3' | 'Q4'
  periodBucket?: string // 'w1' | 'w2' | 'w3' | 'w4' | 'm1' | 'm2' | 'm3' | 'm4' | 'overdue' | 'done' | 'nextmonth'
  status?: string // 'overdue' | 'planned' | 'in-progress' | 'done' | 'pending' | 'canceled' | 'active' | 'breakdown' | 'standby' | 'maintenance'
  readiness?: string // 'ready' | 'partial' | 'not-ready' | 'by-customer'
  supportValue?: 'bp' | 'customer'
  isPrior?: boolean
  job?: string
  basisValue?: 'hm' | 'calendar' | 'manual'
  customerValues?: string[]
  model?: string
  cleanModel?: string
  productFamily?: string
  location?: string
  mechanic?: string
  serial?: string
  warranty?: boolean
  generalKeyword?: string
}

export interface FilterToken {
  raw: string
  subTokens: string[]
  atoms: FilterAtom[]
  category?: FilterTokenCategory
  dateValue?: string
  startDate?: string
  endDate?: string
  year?: string
  month?: number // 1..12
  status?: string
  readiness?: string
  jobs?: string[]
  customerValues?: string[]
  models?: string[]
  locations?: string[]
  mechanics?: string[]
  unitSerials?: string[]
}

export interface FilterableItem {
  id?: string
  date?: string | null
  year?: string | null
  month?: number | null
  quarter?: string | null
  periodBucket?: string | null
  status?: string | null
  readiness?: string | null
  job?: string | null
  basis?: string | null
  customerId?: string | null
  customerCodes?: string[]
  customerName?: string | null
  model?: string | null
  cleanModel?: string | null
  productFamily?: string | null
  serial?: string | null
  location?: string | null
  areaZone?: string | null
  mechanics?: string[] | string
  isWarranty?: boolean | null
  support?: string | null
  hasBpSupport?: boolean
  hasCustSupport?: boolean
  isPrior?: boolean
  isUrgent?: boolean
  fullText: string
}

export type SearchableField =
  | string
  | number
  | boolean
  | null
  | undefined
  | SearchableField[]

export const MONTH_TO_NUMBER: Record<string, number> = {
  januari: 1, jan: 1, january: 1, '01': 1, '1': 1,
  februari: 2, feb: 2, february: 2, '02': 2, '2': 2,
  maret: 3, mar: 3, march: 3, '03': 3, '3': 3,
  april: 4, apr: 4, '04': 4, '4': 4,
  mei: 5, may: 5, '05': 5, '5': 5,
  juni: 6, jun: 6, june: 6, '06': 6, '6': 6,
  juli: 7, jul: 7, july: 7, '07': 7, '7': 7,
  agustus: 8, agu: 8, aug: 8, august: 8, '08': 8, '8': 8,
  september: 9, sep: 9, '09': 9, '9': 9,
  oktober: 10, okt: 10, oct: 10, october: 10, '10': 10,
  november: 11, nov: 11, '11': 11,
  desember: 12, des: 12, dec: 12, december: 12, '12': 12,
}

const KNOWN_LOCATIONS_SET = new Set([
  'belitung', 'kelapa kampit', 'tanjung pandan', 'manggar',
  'palembang', 'lahat', 'muara enim', 'bangka', 'pangkal pinang',
  'plb', 'bjm', 'sdp', 'tbt', 'blp'
])

export function cleanQuote(str: string): string {
  const trimmed = str.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

export function isOrOperator(word: string): boolean {
  const w = word.trim().toLowerCase()
  return w === 'or' || w === '|' || w === '||'
}

export function isKnownJobString(text: string): boolean {
  const up = text.trim().toUpperCase()
  return /^(PS\s*\d+|FGC|PERIODIC\s*SERVICE|OVERHAUL|GENERAL\s*CHECK|NON-PS|NON\s*PS|SVC|REQ\s*SERVICE|SERVICE\s*REQUEST|REPAIR|PROJECT)/i.test(up)
}

export function isLikelyModelString(text: string): boolean {
  const up = text.trim().toUpperCase()
  return /^(PC|WA|D\d|GD|HD|HM|FD|SK|CAT|ZX|EX|ZW)\s*\d+/i.test(up)
}

export function matchCustomerTokenValues(text: string, customers: Customer[] = []): string[] | null {
  const q = text.trim().toLowerCase()
  if (!q) return null

  const isWordMatch = (source: string, target: string): boolean => {
    const s = source.toLowerCase()
    const t = target.toLowerCase()
    if (s === t) return true
    if (t.length <= 3) {
      // Alias pendek (<= 3 huruf seperti UT, UTT, AMM, SWP): hanya boleh cocok jika exact word
      const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(s)
    }
    return s.includes(t)
  }

  // 1. Cek KNOWN_CUSTOMER_ALIASES & KNOWN_CUSTOMER_CODES
  for (const [fullName, aliases] of Object.entries(KNOWN_CUSTOMER_ALIASES)) {
    const code = KNOWN_CUSTOMER_CODES[fullName] || aliases[0]
    const allMatches = [fullName, code, ...aliases].filter(Boolean)
    if (allMatches.some((m) => isWordMatch(m, q) || isWordMatch(q, m))) {
      return Array.from(new Set(allMatches.map((m) => m.toLowerCase())))
    }
  }

  // 2. Cek customer database
  for (const c of customers) {
    if (!c) continue
    const names = [c.name, c.code, c.id].filter(Boolean)
    const aliases = getCustomerAliases(c.name)
    const combined = [...names, ...aliases]
    if (combined.some((m) => isWordMatch(m, q) || isWordMatch(q, m))) {
      return Array.from(new Set(combined.map((m) => m.toLowerCase())))
    }
  }

  return null
}

export interface ParsedFlexibleDate {
  dateISO: string // 'YYYY-MM-DD' or 'YYYY-MM'
  year: string
  month: number
  day?: number
  display: string
  isMonthYearOnly?: boolean
}

/**
 * Mem-parse string tanggal dalam berbagai format fleksibel:
 * - 1-1-26, 1/1/26, 1.1.26
 * - 1-1-2026, 1/1/2026, 01/01/2026, 25-09-2026
 * - 2026-01-01, 2026/1/1
 * - 1 Jan 2026, 25 September 2026
 * - 09/2026, 9-26 (Bulan-Tahun)
 */
export function parseFlexibleDateString(input: string): ParsedFlexibleDate | null {
  if (!input) return null
  const s = input.trim()

  // 1. D-M-YYYY atau D/M/YYYY atau D.M.YYYY (e.g. 1-1-2026, 01/01/2026, 25.09.2026)
  const dmy4 = /^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{4})$/.exec(s)
  if (dmy4) {
    const day = parseInt(dmy4[1], 10)
    const month = parseInt(dmy4[2], 10)
    const year = parseInt(dmy4[3], 10)
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 2000 && year <= 2099) {
      const dd = String(day).padStart(2, '0')
      const mm = String(month).padStart(2, '0')
      const yyyy = String(year)
      return { dateISO: `${yyyy}-${mm}-${dd}`, year: yyyy, month, day, display: `${dd}/${mm}/${yyyy}` }
    }
  }

  // 2. D-M-YY atau D/M/YY atau D.M.YY (e.g. 1-1-26, 1/1/26, 25/9/26)
  const dmy2 = /^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{2})$/.exec(s)
  if (dmy2) {
    const day = parseInt(dmy2[1], 10)
    const month = parseInt(dmy2[2], 10)
    const y2 = parseInt(dmy2[3], 10)
    const year = 2000 + y2
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 2000 && year <= 2099) {
      const dd = String(day).padStart(2, '0')
      const mm = String(month).padStart(2, '0')
      const yyyy = String(year)
      return { dateISO: `${yyyy}-${mm}-${dd}`, year: yyyy, month, day, display: `${dd}/${mm}/${yyyy}` }
    }
  }

  // 3. YYYY-M-D atau YYYY/M/D atau YYYY.M.D (e.g. 2026-01-01, 2026/1/1)
  const ymd = /^(\d{4})[-\/\.](\d{1,2})[-\/\.](\d{1,2})$/.exec(s)
  if (ymd) {
    const year = parseInt(ymd[1], 10)
    const month = parseInt(ymd[2], 10)
    const day = parseInt(ymd[3], 10)
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 2000 && year <= 2099) {
      const dd = String(day).padStart(2, '0')
      const mm = String(month).padStart(2, '0')
      const yyyy = String(year)
      return { dateISO: `${yyyy}-${mm}-${dd}`, year: yyyy, month, day, display: `${dd}/${mm}/${yyyy}` }
    }
  }

  // 4. Tanggal dengan nama bulan: '1 Jan 2026', '1 Januari 2026', '25 Sep 26'
  const named = /^(\d{1,2})\s+([a-zA-Z]+)\s+(\d{2,4})$/.exec(s)
  if (named) {
    const day = parseInt(named[1], 10)
    const mStr = named[2].toLowerCase()
    const mNum = MONTH_TO_NUMBER[mStr]
    let year = parseInt(named[3], 10)
    if (year < 100) year += 2000
    if (mNum && day >= 1 && day <= 31 && year >= 2000 && year <= 2099) {
      const dd = String(day).padStart(2, '0')
      const mm = String(mNum).padStart(2, '0')
      const yyyy = String(year)
      return { dateISO: `${yyyy}-${mm}-${dd}`, year: yyyy, month: mNum, day, display: `${dd}/${mm}/${yyyy}` }
    }
  }

  // 5. Bulan-Tahun tanpa hari: e.g. '09/2026', '9-2026', '09-26', '9/26'
  const myNum = /^(\d{1,2})[-\/\.](\d{2,4})$/.exec(s)
  if (myNum) {
    const month = parseInt(myNum[1], 10)
    let year = parseInt(myNum[2], 10)
    if (year < 100) year += 2000
    if (month >= 1 && month <= 12 && year >= 2000 && year <= 2099) {
      const mm = String(month).padStart(2, '0')
      const yyyy = String(year)
      return { dateISO: `${yyyy}-${mm}`, year: yyyy, month, isMonthYearOnly: true, display: `${mm}/${yyyy}` }
    }
  }

  return null
}

export interface ParsedFlexibleDateRange {
  startDate: string // 'YYYY-MM-DD'
  endDate: string // 'YYYY-MM-DD'
  display: string
  raw: string
}

/**
 * Mem-parse rentang tanggal dari string input, misalnya:
 * - 1-1-26 - 31-12-26, 1-1-2026 - 31-12-2026
 * - 01/01/2026 - 31/12/2026, 1/1/26 - 31/12/26
 * - 1-1-26 s/d 31-12-26, 1-1-26 to 31-12-26, 1-1-26 sampai 31-12-26, 1-1-26 ~ 31-12-26
 * - 2026-01-01 - 2026-12-31, 2026-01-01..2026-12-31
 * - 1-1-26-31-12-26, 1/1/26-31/12/26
 */
export function parseFlexibleDateRangeString(input: string): ParsedFlexibleDateRange | null {
  if (!input) return null
  const s = input.trim()

  const cleaned = s.replace(/^range:/i, '').trim()

  let part1: string | null = null
  let part2: string | null = null

  // 1. Separator kata kunci atau dua titik: '..', 's/d', 's.d', 'to', 'sampai', '~'
  const keywordMatch = /^(.*?)\s*(?:\.\.|(?:\s+|^)(?:s\/d|s\.d|to|sampai)(?:\s+|$)|~)\s*(.*?)$/i.exec(cleaned)
  if (keywordMatch && keywordMatch[1] && keywordMatch[2]) {
    part1 = keywordMatch[1].trim()
    part2 = keywordMatch[2].trim()
  }

  // 2. Separator dash/en-dash/em-dash dengan spasi: ' - ', ' – ', ' — '
  if (!part1) {
    const spaceDashMatch = /^(.*?)\s+[-–—]\s+(.*?)$/.exec(cleaned)
    if (spaceDashMatch && spaceDashMatch[1] && spaceDashMatch[2]) {
      part1 = spaceDashMatch[1].trim()
      part2 = spaceDashMatch[2].trim()
    }
  }

  // 3. Tanggal slash atau titik yang dipisahkan dash: '1/1/26-31/12/26' atau '1.1.26-31.12.26'
  if (!part1) {
    const slashDashMatch = /^(\d{1,2}[\/\.]\d{1,2}[\/\.]\d{2,4})\s*[-–—]\s*(\d{1,2}[\/\.]\d{1,2}[\/\.]\d{2,4})$/.exec(cleaned)
    if (slashDashMatch) {
      part1 = slashDashMatch[1].trim()
      part2 = slashDashMatch[2].trim()
    }
  }

  // 4. Tanggal dash dipisahkan dash tanpa spasi: '1-1-26-31-12-26' atau '1-1-2026-31-12-2026'
  if (!part1) {
    const dashDashMatch = /^(\d{1,2}-\d{1,2}-\d{2,4})[-–—](\d{1,2}-\d{1,2}-\d{2,4})$/.exec(cleaned)
    if (dashDashMatch) {
      part1 = dashDashMatch[1].trim()
      part2 = dashDashMatch[2].trim()
    }
  }

  // 5. Tanggal ISO dipisahkan dash: '2026-01-01-2026-12-31'
  if (!part1) {
    const isoIsoMatch = /^(\d{4}-\d{2}-\d{2})\s*[-–—]\s*(\d{4}-\d{2}-\d{2})$/.exec(cleaned)
    if (isoIsoMatch) {
      part1 = isoIsoMatch[1].trim()
      part2 = isoIsoMatch[2].trim()
    }
  }

  if (!part1 || !part2) return null

  const d1 = parseFlexibleDateString(part1)
  const d2 = parseFlexibleDateString(part2)
  if (!d1 || !d2) return null

  const iso1 = d1.dateISO.length === 7 ? `${d1.dateISO}-01` : d1.dateISO
  let iso2 = d2.dateISO
  if (d2.isMonthYearOnly && d2.year && d2.month) {
    const lastDay = new Date(parseInt(d2.year, 10), d2.month, 0).getDate()
    iso2 = `${d2.year}-${String(d2.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  } else if (iso2.length === 7) {
    iso2 = `${iso2}-01`
  }

  let startDate = iso1
  let endDate = iso2
  if (startDate > endDate) {
    const tmp = startDate
    startDate = endDate
    endDate = tmp
  }

  return {
    startDate,
    endDate,
    display: `${d1.display} - ${d2.display}`,
    raw: s,
  }
}

/**
 * Mengklasifikasikan 1 atom (kata tunggal dalam OR atau clause tunggal)
 */
export function classifyAtom(rawAtom: string, customers: Customer[] = []): FilterAtom {
  const trimmed = cleanQuote(rawAtom).trim()
  const lower = trimmed.toLowerCase()

  // 0. Rentang Tanggal Manual (e.g. 1-1-26 - 31-12-26, 1-1-2026 - 31-12-2026, 1/1/26 s/d 31/12/26, 2026-01-01..2026-12-31)
  const parsedRange = parseFlexibleDateRangeString(trimmed)
  if (parsedRange) {
    return {
      raw: trimmed,
      category: 'date-range',
      startDate: parsedRange.startDate,
      endDate: parsedRange.endDate,
    }
  }

  // 1. Tanggal Manual Tunggal (D-M-YY, D/M/YYYY, 1 Jan 2026, 09/2026, dll.)
  const parsedDate = parseFlexibleDateString(trimmed)
  if (parsedDate) {
    return {
      raw: trimmed,
      category: 'date',
      dateValue: parsedDate.dateISO,
      year: parsedDate.year,
      month: parsedDate.month,
      day: parsedDate.day,
    }
  }

  // 2. Tahun (4 digit rentang 2000 - 2099)
  if (/^\d{4}$/.test(trimmed)) {
    const yNum = parseInt(trimmed, 10)
    if (yNum >= 2000 && yNum <= 2099) {
      return { raw: trimmed, category: 'year', year: trimmed }
    }
  }

  // 3. Kuartal (Q1 - Q4, Kuartal 1 - 4, Triwulan 1 - 4, K1 - K4)
  const qMatch = /^(?:q|kuartal\s*|triwulan\s*|k)([1-4])$/i.exec(trimmed)
  if (qMatch) {
    const qNum = qMatch[1]
    return { raw: trimmed, category: 'quarter', quarterValue: `Q${qNum}` as 'Q1' | 'Q2' | 'Q3' | 'Q4' }
  }

  // 4. Bulan (Nama bulan Indonesia / Inggris / singkatan)
  if (MONTH_TO_NUMBER[lower] !== undefined) {
    return { raw: trimmed, category: 'month', month: MONTH_TO_NUMBER[lower] }
  }

  // 5. Bucket Periode Mingguan & Bulanan (W1-W4, M1-M4, Minggu 1-4, Pekan 1-4, Bulan 1-4, Minggu Ini, Bulan Depan)
  const wMatch = /^(?:w|minggu\s*|pekan\s*)([1-4])$/i.exec(trimmed)
  if (wMatch) {
    return { raw: trimmed, category: 'period', periodBucket: `w${wMatch[1]}` }
  }
  if (['this-week', 'this week', 'minggu ini', 'pekan ini', 'minggu-ini'].includes(lower)) {
    return { raw: trimmed, category: 'period', periodBucket: 'w1' }
  }
  const mMatch = /^(?:m|bulan\s*)([1-4])$/i.exec(trimmed)
  if (mMatch) {
    return { raw: trimmed, category: 'period', periodBucket: `m${mMatch[1]}` }
  }
  if (['this-month', 'this month', 'bulan ini', 'bulan-ini'].includes(lower)) {
    return { raw: trimmed, category: 'period', periodBucket: 'm1' }
  }
  if (['next-month', 'next month', 'bulan depan', 'bulan-depan'].includes(lower)) {
    return { raw: trimmed, category: 'period', periodBucket: 'm2' }
  }

  // 6. Prioritas / Pusat Alert (Prior, Urgent, Mendesak, Prioritas, H-7, H-30)
  if (['prior', 'urgent', 'mendesak', 'prioritas', 'alert', 'darurat', 'h-7', 'h7', 'h - 7', 'h-30', 'h30', 'h - 30'].includes(lower)) {
    return { raw: trimmed, category: 'priority', isPrior: true }
  }

  // 7. Dukungan Part (Support: By BP / Principal)
  // Aturan: By Principal = By Bina Pertiwi (Internal)
  if (
    ['bp', 'bina pertiwi', 'by bp', 'by bina pertiwi', 'principal', 'pricipal', 'prinsipal', 'by principal', 'by pricipal', 'by prinsipal'].includes(lower)
  ) {
    return { raw: trimmed, category: 'support', supportValue: 'bp' }
  }

  // 8. Basis Penjadwalan (Basis HM, Basis Kalender, Basis Manual)
  if (['basis-hm', 'basis hm', 'hm', 'hour-meter', 'hour meter', 'hourmeter'].includes(lower)) {
    return { raw: trimmed, category: 'basis', basisValue: 'hm' }
  }
  if (['basis-kalender', 'basis kalender', 'kalender', 'calendar', 'basis calendar'].includes(lower)) {
    return { raw: trimmed, category: 'basis', basisValue: 'calendar' }
  }
  if (['basis-manual', 'basis manual', 'manual'].includes(lower)) {
    return { raw: trimmed, category: 'basis', basisValue: 'manual' }
  }

  // 9. Status Rencana & Status Unit
  const normStatus = lower.replace(/\s+/g, '-')
  if (['overdue', 'terlambat', 'telat', 'lewat', 'jatuh-tempo', 'lewat-tempo'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'overdue' }
  }
  if (['planned', 'plan', 'terjadwal', 'rencana', 'agenda'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'planned' }
  }
  if (
    ['in-progress', 'inprogress', 'progress', 'berjalan', 'sedang-berjalan', 'proses', 'on-progress', 'berlangsung', 'sedang-servis', 'servis-berjalan', 'dikerjakan', 'sedang-dikerjakan'].includes(normStatus) ||
    lower === 'in progress' ||
    lower === 'sedang berjalan' ||
    lower === 'sedang servis'
  ) {
    return { raw: trimmed, category: 'status', status: 'in-progress' }
  }
  if (['done', 'selesai', 'tuntas', 'komplit'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'done' }
  }
  if (['pending', 'tertunda', 'tunda', 'hold', 'menunggu'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'pending' }
  }
  if (['canceled', 'cancelled', 'batal', 'dibatalkan'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'canceled' }
  }
  if (['active', 'aktif', 'operasi'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'active' }
  }
  if (['breakdown', 'rusak', 'bd', 'mati'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'breakdown' }
  }
  if (['standby', 'siaga', 'cadangan'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'standby' }
  }
  if (['maintenance', 'perawatan', 'servis'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'maintenance' }
  }

  // 10. Kategori / Product Family Unit
  if (['forklift', 'komatsu forklift', 'komatsu-forklift'].includes(normStatus)) {
    return { raw: trimmed, category: 'productFamily', productFamily: 'Komatsu Forklift' }
  }
  if (['kubota', 'traktor', 'tractor', 'harvester', 'combine harvester'].includes(normStatus)) {
    return { raw: trimmed, category: 'productFamily', productFamily: 'Kubota' }
  }
  if (['komatsu-genset', 'komatsu genset', 'genset komatsu', 'genset'].includes(normStatus)) {
    return { raw: trimmed, category: 'productFamily', productFamily: 'Komatsu Genset' }
  }
  if (['kirloskar', 'kirloskar-genset', 'kirloskar genset', 'genset kirloskar'].includes(normStatus)) {
    return { raw: trimmed, category: 'productFamily', productFamily: 'Kirloskar Genset' }
  }
  if (['towerlamp', 'light tower', 'tower lamp', 'lampu sorot'].includes(normStatus)) {
    return { raw: trimmed, category: 'productFamily', productFamily: 'Towerlamp' }
  }
  if (['transporter', 'atex', 'atex transporter', 'crawler transporter'].includes(normStatus)) {
    return { raw: trimmed, category: 'productFamily', productFamily: 'ATEX Transporter' }
  }
  if (['rental', 'rental fleet', 'armada rental'].includes(normStatus)) {
    return { raw: trimmed, category: 'productFamily', productFamily: 'Rental Fleet' }
  }

  // 11. Kesiapan Part (Readiness)
  if (['ready', 'siap', 'lengkap'].includes(normStatus)) {
    return { raw: trimmed, category: 'readiness', readiness: 'ready' }
  }
  if (['partial', 'sebagian', 'separuh'].includes(normStatus)) {
    return { raw: trimmed, category: 'readiness', readiness: 'partial' }
  }
  if (['not-ready', 'belum-siap', 'kosong', 'indent'].includes(normStatus) || lower === 'not ready' || lower === 'belum siap') {
    return { raw: trimmed, category: 'readiness', readiness: 'not-ready' }
  }
  if (
    ['by-customer', 'by customer', 'customer', 'pelanggan', 'cust', 'by cust'].includes(normStatus) ||
    ['by-customer', 'by customer', 'customer', 'pelanggan', 'cust', 'by cust'].includes(lower)
  ) {
    return { raw: trimmed, category: 'readiness', readiness: 'by-customer' }
  }

  // 12. Garansi (Warranty)
  if (['warranty', 'garansi'].includes(normStatus)) {
    return { raw: trimmed, category: 'warranty', warranty: true }
  }
  if (['not-warranty', 'non-warranty', 'habis-garansi', 'habis'].includes(normStatus) || lower === 'not warranty' || lower === 'tidak garansi') {
    return { raw: trimmed, category: 'warranty', warranty: false }
  }

  // 13. Pekerjaan Servis (Job)
  if (isKnownJobString(trimmed)) {
    return { raw: trimmed, category: 'job', job: standardJobKey(trimmed) }
  }

  // 14. Pelanggan & Singkatan
  const custMatches = matchCustomerTokenValues(trimmed, customers)
  if (custMatches && custMatches.length > 0) {
    return { raw: trimmed, category: 'customer', customerValues: custMatches }
  }

  // 15. Model Unit
  if (isLikelyModelString(trimmed)) {
    return {
      raw: trimmed,
      category: 'model',
      model: trimmed,
      cleanModel: cleanModel(trimmed),
    }
  }

  // 16. Lokasi & Area Zone
  if (KNOWN_LOCATIONS_SET.has(lower)) {
    return { raw: trimmed, category: 'location', location: trimmed }
  }

  // 17. Fallback / General Free-text
  return { raw: trimmed, category: 'general', generalKeyword: lower }
}

/**
 * Mengklasifikasikan token filter ke dalam kumpulan atom semantik
 */
export function classifyFilterToken(
  token: { raw: string; subTokens: string[] },
  customers: Customer[] = []
): FilterToken {
  const trimmed = cleanQuote(token.raw).trim()

  let rawParts: string[] = []
  if (/\s+(?:or|OR|\||\|\|)\s+/.test(trimmed)) {
    rawParts = trimmed.split(/\s+(?:or|OR|\||\|\|)\s+/).map((p) => p.trim()).filter(Boolean)
  } else if (token.subTokens && token.subTokens.length > 1) {
    rawParts = token.subTokens
  } else {
    rawParts = [trimmed]
  }

  const atoms: FilterAtom[] = rawParts.map((p) => classifyAtom(p, customers))
  const firstCat = atoms[0]?.category || 'general'
  const isUniform = atoms.every((a) => a.category === firstCat)
  const category: FilterTokenCategory = isUniform ? firstCat : 'general'

  const subTokens = atoms.map((a) => a.raw.toLowerCase())
  const dateRanges = atoms.filter((a) => a.category === 'date-range')
  const dateValues = atoms.filter((a) => a.category === 'date').map((a) => a.dateValue!).filter(Boolean)
  const years = atoms.filter((a) => a.category === 'year').map((a) => a.year!).filter(Boolean)
  const months = atoms.filter((a) => a.category === 'month').map((a) => a.month!).filter(Boolean)
  const statuses = atoms.filter((a) => a.category === 'status').map((a) => a.status!).filter(Boolean)
  const readinesses = atoms.filter((a) => a.category === 'readiness').map((a) => a.readiness!).filter(Boolean)
  const jobs = atoms.filter((a) => a.category === 'job').map((a) => a.job || a.raw).filter(Boolean)
  const customerValues = atoms.filter((a) => a.category === 'customer').flatMap((a) => a.customerValues || [])
  const models = atoms.filter((a) => a.category === 'model').flatMap((a) => [a.model, a.cleanModel].filter(Boolean) as string[])
  const locations = atoms.filter((a) => a.category === 'location').map((a) => a.location || a.raw).filter(Boolean)
  const mechanics = atoms.filter((a) => a.category === 'mechanic').map((a) => a.mechanic || a.raw).filter(Boolean)
  const unitSerials = atoms.filter((a) => a.category === 'unit').map((a) => a.serial || a.raw).filter(Boolean)

  return {
    raw: trimmed,
    subTokens,
    atoms,
    category,
    dateValue: dateValues[0],
    startDate: dateRanges[0]?.startDate,
    endDate: dateRanges[0]?.endDate,
    year: years[0],
    month: months[0],
    status: statuses[0],
    readiness: readinesses[0],
    jobs: jobs.length > 0 ? jobs : undefined,
    customerValues: customerValues.length > 0 ? customerValues : undefined,
    models: models.length > 0 ? models : undefined,
    locations: locations.length > 0 ? locations : undefined,
    mechanics: mechanics.length > 0 ? mechanics : undefined,
    unitSerials: unitSerials.length > 0 ? unitSerials : undefined,
  }
}

/**
 * Mem-parse string query (dengan koma, 'and', '&', atau 'or') menjadi FilterToken[]
 */
export function parseQueryString(input: string, customers: Customer[] = []): FilterToken[] {
  if (!input || !input.trim()) return []

  const clauses: string[] = []
  let current = ''
  let inQuote: string | null = null

  // 1. Pecah string berdasarkan koma (di luar tanda kutip)
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if ((c === '"' || c === "'") && (inQuote === null || inQuote === c)) {
      inQuote = inQuote === null ? c : null
      current += c
    } else if (c === ',' && inQuote === null) {
      if (current.trim()) clauses.push(current.trim())
      current = ''
    } else {
      current += c
    }
  }
  if (current.trim()) clauses.push(current.trim())

  // 2. Di setiap clause, dukung pemisah multi-parameter AND: ' and ', ' dan ', ' & ', ' && '
  const subClauses: string[] = []
  for (const clause of clauses) {
    const trimmedClause = clause.trim()
    if (!trimmedClause) continue

    // Jika seluruh clause berada dalam tanda kutip, jangan dipecah oleh AND / &
    if ((trimmedClause.startsWith('"') && trimmedClause.endsWith('"')) || (trimmedClause.startsWith("'") && trimmedClause.endsWith("'"))) {
      subClauses.push(trimmedClause)
      continue
    }

    // Split berdasarkan ' and ', ' dan ', ' & ', ' && ' dengan spasi pembatas
    const andParts = trimmedClause.split(/\s+(?:and|AND|dan|DAN|&{1,2})\s+/).map((p) => p.trim()).filter(Boolean)
    if (andParts.length > 0) {
      subClauses.push(...andParts)
    } else {
      subClauses.push(trimmedClause)
    }
  }

  const tokens: FilterToken[] = []

  for (const clause of subClauses) {
    const trimmedClause = clause.trim()
    if (!trimmedClause) continue

    let parts: string[] = []
    if (/\s+(?:or|OR|\||\|\|)\s+/.test(trimmedClause)) {
      parts = trimmedClause.split(/\s+(?:or|OR|\||\|\|)\s+/).map((p) => cleanQuote(p).trim()).filter(Boolean)
    } else {
      parts = [cleanQuote(trimmedClause).trim()]
    }

    if (parts.length > 0) {
      tokens.push(classifyFilterToken({ raw: trimmedClause, subTokens: parts }, customers))
    }
  }

  return tokens
}

/**
 * Mem-parse daftar chips dan pending text input menjadi struktur FilterToken[]
 */
export function parseFilterTokens(chips: string[] = [], pendingText: string = '', customers: Customer[] = []): FilterToken[] {
  const tokens: FilterToken[] = []

  for (const chip of chips) {
    if (!chip || !chip.trim()) continue
    tokens.push(...parseQueryString(chip, customers))
  }

  if (pendingText && pendingText.trim()) {
    tokens.push(...parseQueryString(pendingText, customers))
  }

  return tokens
}

/**
 * Mencocokkan 1 atom terhadap FilterableItem
 */
export function matchAtomAgainstItem(item: FilterableItem, atom: FilterAtom): boolean {
  switch (atom.category) {
    case 'date-range': {
      if (!item.date) return false
      const d = item.date.slice(0, 10)
      if (atom.startDate && d < atom.startDate) return false
      if (atom.endDate && d > atom.endDate) return false
      return true
    }

    case 'date': {
      if (!item.date) return false
      return item.date.startsWith(atom.dateValue!)
    }

    case 'quarter': {
      if (!atom.quarterValue) return false
      if (item.quarter) return item.quarter.toUpperCase() === atom.quarterValue.toUpperCase()
      const m = item.month ?? (item.date ? parseInt(item.date.slice(5, 7), 10) : null)
      if (m === null || isNaN(m)) return false
      const q = `Q${Math.ceil(m / 3)}`
      return q === atom.quarterValue
    }

    case 'period': {
      if (!atom.periodBucket) return false
      const targetBucket = atom.periodBucket.toLowerCase()
      if (item.periodBucket) {
        const itemBucket = item.periodBucket.toLowerCase()
        if (targetBucket === 'm1') {
          return ['w1', 'w2', 'w3', 'w4', 'm1', 'thisweek', 'beli'].includes(itemBucket)
        }
        if (targetBucket === 'w1') {
          return ['w1', 'thisweek', 'beli'].includes(itemBucket)
        }
        return itemBucket === targetBucket
      }
      return false
    }

    case 'basis': {
      if (!item.basis) return false
      const b = item.basis.toLowerCase()
      if (atom.basisValue === 'hm') return b === 'hm' || b.includes('hour')
      if (atom.basisValue === 'calendar') return b === 'calendar' || b.includes('kalender')
      if (atom.basisValue === 'manual') return b === 'manual'
      return false
    }

    case 'productFamily': {
      if (!item.productFamily) return false
      return item.productFamily.toLowerCase().includes(atom.productFamily!.toLowerCase())
    }

    case 'priority': {
      return Boolean(item.isPrior || item.isUrgent)
    }

    case 'support': {
      if (atom.supportValue === 'bp') {
        return Boolean(item.hasBpSupport)
      }
      if (atom.supportValue === 'customer' || atom.supportValue === 'by-customer') {
        return Boolean(item.hasCustSupport)
      }
      return false
    }

    case 'year': {
      if (item.year) return item.year === atom.year
      if (item.date) return item.date.startsWith(atom.year!)
      return false
    }

    case 'month': {
      if (item.month !== null && item.month !== undefined) return item.month === atom.month
      if (item.date) {
        const m = parseInt(item.date.slice(5, 7), 10)
        return m === atom.month
      }
      return false
    }

    case 'status': {
      if (!item.status) return false
      const itemStatus = item.status.toLowerCase().replace(/\s+/g, '-')
      const atomStatus = atom.status!.toLowerCase().replace(/\s+/g, '-')
      return itemStatus === atomStatus
    }

    case 'readiness': {
      const atomReadiness = atom.readiness!.toLowerCase().replace(/\s+/g, '-')
      if (atomReadiness === 'by-customer') {
        const itemReadiness = (item.readiness || '').toLowerCase().replace(/\s+/g, '-')
        return itemReadiness === 'by-customer' || Boolean(item.hasCustSupport)
      }
      if (!item.readiness) return false
      const itemReadiness = item.readiness.toLowerCase().replace(/\s+/g, '-')
      return itemReadiness === atomReadiness
    }

    case 'warranty': {
      if (item.isWarranty === null || item.isWarranty === undefined) return false
      return item.isWarranty === atom.warranty
    }

    case 'job': {
      if (!item.job) return false
      const itemJobNorm = standardJobKey(item.job).toLowerCase()
      const targetJobNorm = standardJobKey(atom.job || atom.raw).toLowerCase()
      return itemJobNorm === targetJobNorm || item.job.toLowerCase().includes(atom.raw.toLowerCase())
    }

    case 'customer': {
      if (!atom.customerValues || atom.customerValues.length === 0) return false
      const targetValues = atom.customerValues.map((v) => v.toLowerCase())

      // 1. Cocokkan ID customer (persis)
      if (item.customerId && targetValues.includes(item.customerId.toLowerCase())) return true

      // 2. Cocokkan kode customer (misal UTT, AMM, SWP, dll.)
      if (item.customerCodes && item.customerCodes.length > 0) {
        const matchedCode = item.customerCodes.some((c) => {
          if (!c) return false
          const cLower = c.toLowerCase()
          return targetValues.some((tv) => {
            if (tv.length <= 3 || cLower.length <= 3) {
              return cLower === tv
            }
            return cLower.includes(tv) || tv.includes(cLower)
          })
        })
        if (matchedCode) return true
      }

      // 3. Cocokkan nama customer
      if (item.customerName) {
        const nameLower = item.customerName.toLowerCase()
        const matchedName = targetValues.some((tv) => {
          if (tv.length <= 3) {
            // Singkatan pendek (<= 3 huruf seperti UT, UTT, AMM, SWP) hanya boleh cocok jika exact word di nama customer
            const escaped = tv.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(nameLower)
          }
          return nameLower.includes(tv) || tv.includes(nameLower)
        })
        if (matchedName) return true
      }

      return false
    }

    case 'model': {
      const targetM = (atom.cleanModel || atom.model || atom.raw).toLowerCase()
      if (item.cleanModel && (item.cleanModel.toLowerCase().includes(targetM) || targetM.includes(item.cleanModel.toLowerCase()))) return true
      if (item.model && (item.model.toLowerCase().includes(targetM) || targetM.includes(item.model.toLowerCase()))) return true
      return false
    }

    case 'location': {
      const targetLoc = (atom.location || atom.raw).toLowerCase()
      if (item.location && item.location.toLowerCase().includes(targetLoc)) return true
      if (item.areaZone && item.areaZone.toLowerCase().includes(targetLoc)) return true
      return false
    }

    case 'mechanic': {
      if (!item.mechanics) return false
      const targetMech = (atom.mechanic || atom.raw).toLowerCase()
      if (Array.isArray(item.mechanics)) {
        return item.mechanics.some((m) => m.toLowerCase().includes(targetMech))
      }
      return String(item.mechanics).toLowerCase().includes(targetMech)
    }

    case 'unit': {
      if (!item.serial && !item.id) return false
      const targetSn = (atom.serial || atom.raw).toLowerCase()
      return Boolean((item.serial && item.serial.toLowerCase().includes(targetSn)) || (item.id && item.id.toLowerCase().includes(targetSn)))
    }

    case 'general':
    default: {
      const kw = (atom.generalKeyword || atom.raw).toLowerCase()
      return (item.fullText || '').toLowerCase().includes(kw)
    }
  }
}

/**
 * Mencocokkan 1 token filter (kumpulan atom dengan logika OR) terhadap FilterableItem
 */
export function matchTokenAgainstItem(item: FilterableItem, token: FilterToken): boolean {
  if (token.atoms && token.atoms.length > 0) {
    return token.atoms.some((atom) => matchAtomAgainstItem(item, atom))
  }

  if (token.subTokens && token.subTokens.length > 0) {
    const lower = (item.fullText || '').toLowerCase()
    return token.subTokens.some((sub) => lower.includes(sub.toLowerCase()))
  }

  return true
}

/**
 * Mencocokkan entitas (FilterableItem) atau string data dengan kumpulan token filter.
 * - Antar kategori berbeda: AND (setiap kategori wajib cocok)
 * - Di dalam kategori yang sama (misal 2 customer token 'ama' & 'aks', atau 2 model token): OR (salah satu customer/model cukup cocok)
 * - Di dalam token (jika ada 'or'): OR (salah satu sub-token cukup cocok)
 */
export function matchesFilterTokens(item: FilterableItem | string, tokens: FilterToken[]): boolean {
  if (!tokens || tokens.length === 0) return true

  if (typeof item === 'object' && item !== null) {
    // Kelompokkan token berdasarkan kategori semantik
    // Kategori terstruktur spesifik yang bernilai diskrit (customer, model, status, job, area/location, priority)
    // digabungkan secara OR di dalam grupnya, dan di-AND-kan antar grup yang berbeda.
    const groupedByCategory = new Map<string, FilterToken[]>()
    const unconstrainedTokens: FilterToken[] = []

    for (const token of tokens) {
      const cat = token.category || 'general'
      if (cat !== 'general' && cat !== 'date' && cat !== 'date-range') {
        const list = groupedByCategory.get(cat)
        if (list) list.push(token)
        else groupedByCategory.set(cat, [token])
      } else {
        unconstrainedTokens.push(token)
      }
    }

    // 1. Setiap grup kategori semantik wajib lolos (AND antar kategori),
    //    di mana di dalam grup cukup ada minimal SATU token yang cocok (OR intra-kategori).
    for (const [_, tokenGroup] of groupedByCategory.entries()) {
      const anyMatchedInGroup = tokenGroup.some((token) => matchTokenAgainstItem(item, token))
      if (!anyMatchedInGroup) return false
    }

    // 2. Token umum / tanggal (unconstrained) wajib lolos seluruhnya (AND)
    for (const token of unconstrainedTokens) {
      if (!matchTokenAgainstItem(item, token)) return false
    }

    return true
  }

  const lower = String(item).toLowerCase()
  return tokens.every((token) => {
    return token.subTokens.some((sub) => lower.includes(sub.toLowerCase()))
  })
}

const MONTH_NAMES_EXPAND: Record<number, string> = {
  1: 'januari jan january 01',
  2: 'februari feb february 02',
  3: 'maret mar march 03',
  4: 'april apr 04',
  5: 'mei may 05',
  6: 'juni jun june 06',
  7: 'juli jul july 07',
  8: 'agustus agu aug august 08',
  9: 'september sep 09',
  10: 'oktober okt oct october 10',
  11: 'november nov 11',
  12: 'desember des dec december 12',
}

/**
 * Helper untuk menggabungkan berbagai ID, kode, dan field teks menjadi satu string pencarian
 */
export function buildSearchableText(...fields: SearchableField[]): string {
  const parts: string[] = []

  function collect(item: SearchableField) {
    if (item === null || item === undefined || item === false || item === '') return
    if (Array.isArray(item)) {
      for (const sub of item) {
        collect(sub)
      }
    } else {
      const s = String(item)
      parts.push(s)
      const dateMatch = /\b(\d{4})-(\d{2})(?:-\d{2})?\b/.exec(s)
      if (dateMatch) {
        const y = dateMatch[1]
        const m = parseInt(dateMatch[2], 10)
        parts.push(y)
        if (MONTH_NAMES_EXPAND[m]) {
          parts.push(MONTH_NAMES_EXPAND[m])
        }
      }
    }
  }

  for (const field of fields) {
    collect(field)
  }

  return parts.join(' ').toLowerCase()
}

export function getPlanStatusSynonyms(statusKey?: string | null): string {
  if (!statusKey) return ''
  switch (statusKey.toLowerCase()) {
    case 'overdue':
      return 'overdue terlambat lewat jatuh tempo telat'
    case 'planned':
      return 'planned terjadwal rencana'
    case 'in-progress':
    case 'in progress':
      return 'in-progress in progress berjalan proses berlangsung'
    case 'done':
      return 'done selesai tuntas'
    default:
      return statusKey
  }
}

export function getReadinessSynonyms(readinessKey?: string | null): string {
  if (!readinessKey) return ''
  switch (readinessKey.toLowerCase()) {
    case 'ready':
      return 'ready siap lengkap'
    case 'partial':
      return 'partial sebagian separuh'
    case 'not-ready':
    case 'not ready':
      return 'not-ready not ready belum siap kosong indent'
    case 'by-customer':
    case 'by customer':
      return 'by-customer by customer customer pelanggan'
    default:
      return readinessKey
  }
}

export function getUnitStatusSynonyms(status?: string | null): string {
  if (!status) return 'active aktif jalan operasi'
  switch (status.toLowerCase()) {
    case 'active':
      return 'active aktif jalan operasi'
    case 'breakdown':
      return 'breakdown rusak mati bd'
    case 'standby':
      return 'standby siaga cadangan'
    case 'maintenance':
      return 'maintenance perawatan servis'
    default:
      return status
  }
}
