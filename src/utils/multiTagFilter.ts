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
  | 'year'
  | 'month'
  | 'status'
  | 'readiness'
  | 'support'
  | 'priority'
  | 'job'
  | 'customer'
  | 'model'
  | 'location'
  | 'mechanic'
  | 'unit'
  | 'warranty'
  | 'general'

export interface FilterAtom {
  raw: string
  category: FilterTokenCategory
  dateValue?: string // YYYY-MM-DD or YYYY-MM
  year?: string
  month?: number // 1..12
  day?: number // 1..31
  status?: string // 'overdue' | 'planned' | 'in-progress' | 'done' | 'active' | 'breakdown' | 'standby' | 'maintenance'
  readiness?: string // 'ready' | 'partial' | 'not-ready' | 'by-customer'
  supportValue?: 'bp' | 'customer'
  isPrior?: boolean
  job?: string
  customerValues?: string[]
  model?: string
  cleanModel?: string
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
  status?: string | null
  readiness?: string | null
  job?: string | null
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
  return /^(PS\s*\d+|FGC|PERIODIC\s*SERVICE|OVERHAUL|GENERAL\s*CHECK)/i.test(up)
}

export function isLikelyModelString(text: string): boolean {
  const up = text.trim().toUpperCase()
  return /^(PC|WA|D\d|GD|HD|HM|FD|SK|CAT|ZX|EX|ZW)\s*\d+/i.test(up)
}

export function matchCustomerTokenValues(text: string, customers: Customer[] = []): string[] | null {
  const q = text.trim().toLowerCase()
  if (!q) return null

  // 1. Cek KNOWN_CUSTOMER_ALIASES & KNOWN_CUSTOMER_CODES
  for (const [fullName, aliases] of Object.entries(KNOWN_CUSTOMER_ALIASES)) {
    const code = KNOWN_CUSTOMER_CODES[fullName] || aliases[0]
    const allMatches = [fullName, code, ...aliases].filter(Boolean)
    if (allMatches.some((m) => m.toLowerCase() === q || m.toLowerCase().includes(q) || q.includes(m.toLowerCase()))) {
      return Array.from(new Set(allMatches.map((m) => m.toLowerCase())))
    }
  }

  // 2. Cek customer database
  for (const c of customers) {
    if (!c) continue
    const names = [c.name, c.code, c.id].filter(Boolean)
    const aliases = getCustomerAliases(c.name)
    const combined = [...names, ...aliases]
    if (combined.some((m) => m.toLowerCase() === q || m.toLowerCase().includes(q))) {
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

/**
 * Mengklasifikasikan 1 atom (kata tunggal dalam OR atau clause tunggal)
 */
export function classifyAtom(rawAtom: string, customers: Customer[] = []): FilterAtom {
  const trimmed = cleanQuote(rawAtom).trim()
  const lower = trimmed.toLowerCase()

  // 1. Tanggal Manual (D-M-YY, D/M/YYYY, 1 Jan 2026, 09/2026, dll.)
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

  // 3. Bulan (Nama bulan Indonesia / Inggris / singkatan)
  if (MONTH_TO_NUMBER[lower] !== undefined) {
    return { raw: trimmed, category: 'month', month: MONTH_TO_NUMBER[lower] }
  }

  // 4. Prioritas / Pusat Alert (Prior, Urgent, Mendesak, Prioritas)
  if (['prior', 'urgent', 'mendesak', 'prioritas', 'alert'].includes(lower)) {
    return { raw: trimmed, category: 'priority', isPrior: true }
  }

  // 5. Dukungan Part (Support: By BP / Principal)
  // Aturan: By Principal = By Bina Pertiwi (Internal)
  if (
    ['bp', 'bina pertiwi', 'by bp', 'by bina pertiwi', 'principal', 'pricipal', 'prinsipal', 'by principal', 'by pricipal', 'by prinsipal'].includes(lower)
  ) {
    return { raw: trimmed, category: 'support', supportValue: 'bp' }
  }

  // 6. Status Rencana & Status Unit
  const normStatus = lower.replace(/\s+/g, '-')
  if (['overdue', 'terlambat', 'telat', 'lewat', 'jatuh-tempo'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'overdue' }
  }
  if (['planned', 'plan', 'terjadwal', 'rencana'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'planned' }
  }
  if (['in-progress', 'berjalan', 'proses', 'berlangsung'].includes(normStatus) || lower === 'in progress') {
    return { raw: trimmed, category: 'status', status: 'in-progress' }
  }
  if (['done', 'selesai', 'tuntas'].includes(normStatus)) {
    return { raw: trimmed, category: 'status', status: 'done' }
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

  // 7. Kesiapan Part (Readiness)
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

  // 5. Garansi (Warranty)
  if (['warranty', 'garansi'].includes(normStatus)) {
    return { raw: trimmed, category: 'warranty', warranty: true }
  }
  if (['not-warranty', 'non-warranty', 'habis-garansi', 'habis'].includes(normStatus) || lower === 'not warranty' || lower === 'tidak garansi') {
    return { raw: trimmed, category: 'warranty', warranty: false }
  }

  // 6. Pekerjaan Servis (Job)
  if (isKnownJobString(trimmed)) {
    return { raw: trimmed, category: 'job', job: standardJobKey(trimmed) }
  }

  // 7. Pelanggan & Singkatan
  const custMatches = matchCustomerTokenValues(trimmed, customers)
  if (custMatches && custMatches.length > 0) {
    return { raw: trimmed, category: 'customer', customerValues: custMatches }
  }

  // 8. Model Unit
  if (isLikelyModelString(trimmed)) {
    return {
      raw: trimmed,
      category: 'model',
      model: trimmed,
      cleanModel: cleanModel(trimmed),
    }
  }

  // 9. Lokasi & Area Zone
  if (KNOWN_LOCATIONS_SET.has(lower)) {
    return { raw: trimmed, category: 'location', location: trimmed }
  }

  // 10. Fallback / General Free-text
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
 * Mem-parse string query (dengan koma atau 'or') menjadi FilterToken[]
 */
export function parseQueryString(input: string, customers: Customer[] = []): FilterToken[] {
  if (!input || !input.trim()) return []

  const clauses: string[] = []
  let current = ''
  let inQuote: string | null = null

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

  const tokens: FilterToken[] = []

  for (const clause of clauses) {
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
    case 'date': {
      if (!item.date) return false
      return item.date.startsWith(atom.dateValue!)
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
      if (item.customerId && targetValues.includes(item.customerId.toLowerCase())) return true
      if (item.customerCodes && item.customerCodes.some((c) => targetValues.some((tv) => c.toLowerCase().includes(tv) || tv.includes(c.toLowerCase())))) return true
      if (item.customerName && targetValues.some((tv) => item.customerName?.toLowerCase().includes(tv) || tv.includes(item.customerName?.toLowerCase() || ''))) return true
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
 * - Antar token: AND (setiap token wajib cocok)
 * - Di dalam token (jika ada 'or'): OR (salah satu sub-token cukup cocok)
 */
export function matchesFilterTokens(item: FilterableItem | string, tokens: FilterToken[]): boolean {
  if (!tokens || tokens.length === 0) return true

  if (typeof item === 'object' && item !== null) {
    return tokens.every((token) => matchTokenAgainstItem(item, token))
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
