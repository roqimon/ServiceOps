import crypto from 'node:crypto'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { sysDb, withBusyRetry } from './db.js'
import {
  BITRIX_BASE_URL,
  fetchBitrixWithAuth,
  getActiveBitrixCookie,
  isBitrixLoginHtml,
} from './bitrixSessionService.js'

export const DEFAULT_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1ZE7WSf470rmjagkrJaqRbpSaqt7_omxaHsJdPnKNJYM/edit?gid=974520197#gid=974520197'
export const DEFAULT_SHEET_GID = '974520197'

export const BITRIX_BRANCH_OPTIONS = [
  { id: '1', name: 'JAKARTA' },
  { id: '2', name: 'SURABAYA' },
  { id: '3', name: 'PEKANBARU' },
  { id: '4', name: 'TEBING TINGGI' },
  { id: '5', name: 'SIDRAP' },
  { id: '6', name: 'SAMARINDA' },
  { id: '7', name: 'BANJARMASIN' },
  { id: '8', name: 'BALIKPAPAN' },
  { id: '9', name: 'FREEPORT' },
  { id: '10', name: 'HEAD OFFICE' },
  { id: '11', name: 'PALEMBANG' },
  { id: '12', name: 'ADARO' },
] as const

export const DEFAULT_JOB_CATEGORY_ID = '20304'

export const BITRIX_JOB_CATEGORIES = [
  { id: '20304', name: 'Backlog Inspection' },
  { id: '19017', name: 'Preventive Maintenance' },
  { id: '19020', name: 'Contract Maintenance' },
  { id: '19018', name: 'Trouble Shooting' },
  { id: '19019', name: 'Service Call' },
  { id: '19016', name: 'Delivery/FGC/Installation' },
  { id: '19021', name: 'PPM' },
  { id: '19022', name: 'Overhaul' },
  { id: '19023', name: 'Field Trial Monitoring' },
  { id: '22806', name: 'T/S Extended Warranty' },
] as const

export interface AutoTicketConfig {
  sheetUrl: string
  sheetGid: string
  branchId: string
  defaultJobCategoryId: string
  customerCode: string
  customerName: string
  lokasi: string
  contact: string
  noHp: string
  email: string
  invoiceNumber: string
  descriptionUnit: string
  appsScriptUrl: string
  appsScriptSecret: string
}

export interface AutoTicketPreviewItem {
  rowKey: string
  sheetRowNo: number
  noColumn: string
  tanggal: string
  mekanik: string
  modelUnitSheet: string
  codeUnit: string
  hourMeterRaw: string
  hmUnit: string
  materialGroupSheet: string
  statusWarrantySheet: string
  statusServis: string
  timeBdStart: string
  timeBdEnd: string
  typeOpt: string
  sheetTicketNo: string
  sheetWoNo: string
  // Mapped Bitrix fields
  branchId: string
  productCategoryId: string
  jobCategoryId: string
  jobCategoryName: string
  customerCode: string
  customerName: string
  matGroup: string
  unitModelBitrix: string
  commodityType: 'Serial Number' | 'Part Number'
  serialNumber: string
  descriptionUnit: string
  invoiceNumber: string
  invoiceDate: string
  contact: string
  noHp: string
  email: string
  lokasi: string
  kerusakan1: string
  kerusakan2: string
  planDate: string
  // Status & validation
  syncStatus: 'READY' | 'ALREADY_IN_SHEET' | 'SUBMITTED' | 'INVALID'
  warnings: string[]
  errors: string[]
  submittedTicketNo: string
  submittedBitrixId: string
  submittedAt: number
}

export interface AutoTicketGroupMember {
  rowKey: string
  sheetRowNo: number
  planDate: string
  codeUnit: string
  materialGroupSheet: string
  statusServis: string
  unitModelBitrix: string
  hmUnit: string
  kerusakan1: string
}

export interface AutoTicketSubmitInput {
  rowKey: string
  sheetRowNo: number
  planDate: string
  codeUnit: string
  materialGroupSheet: string
  statusServis: string
  branchId: string
  jobCategoryId: string
  customerCode: string
  customerName: string
  matGroup: string
  unitModelBitrix: string
  serialNumber: string
  descriptionUnit: string
  invoiceNumber: string
  invoiceDate: string
  contact: string
  noHp: string
  email: string
  lokasi: string
  hmUnit: string
  kerusakan1: string
  kerusakan2?: string
  groupMembers?: AutoTicketGroupMember[]
}

export function getAutoTicketConfig(): AutoTicketConfig {
  const row = sysDb
    .prepare("SELECT * FROM auto_ticket_settings WHERE id = 'default' LIMIT 1")
    .get() as Record<string, any> | undefined

  if (!row) {
    const defaults: AutoTicketConfig = {
      sheetUrl: DEFAULT_SHEET_URL,
      sheetGid: DEFAULT_SHEET_GID,
      branchId: '11',
      defaultJobCategoryId: DEFAULT_JOB_CATEGORY_ID,
      customerCode: '41328',
      customerName: 'PT PUTRA PERKASA ABADI',
      lokasi: 'Tanjung Enim',
      contact: 'PT PUTRA PERKASA ABADI',
      noHp: '0000000000',
      email: 'test@test',
      invoiceNumber: '00000',
      descriptionUnit: 'COMMODITY OPTIONAL',
      appsScriptUrl: '',
      appsScriptSecret: '',
    }
    saveAutoTicketConfig(defaults)
    return defaults
  }

  return {
    sheetUrl: row.sheet_url || DEFAULT_SHEET_URL,
    sheetGid: row.sheet_gid || DEFAULT_SHEET_GID,
    branchId: row.branch_id || '11',
    defaultJobCategoryId: row.default_job_category_id || DEFAULT_JOB_CATEGORY_ID,
    customerCode: row.customer_code || '41328',
    customerName: row.customer_name || 'PT PUTRA PERKASA ABADI',
    lokasi: row.lokasi || 'Tanjung Enim',
    contact: row.contact || 'PT PUTRA PERKASA ABADI',
    noHp: row.no_hp || '0000000000',
    email: row.email || 'test@test',
    invoiceNumber: row.invoice_number || '00000',
    descriptionUnit: row.description_unit || 'COMMODITY OPTIONAL',
    appsScriptUrl: row.apps_script_url || '',
    appsScriptSecret: row.apps_script_secret || '',
  }
}

export function saveAutoTicketConfig(patch: Partial<AutoTicketConfig>): AutoTicketConfig {
  const existing = sysDb
    .prepare("SELECT * FROM auto_ticket_settings WHERE id = 'default' LIMIT 1")
    .get() as Record<string, any> | undefined
  const parsed = extractSheetIdAndGid(patch.sheetUrl || existing?.sheet_url || DEFAULT_SHEET_URL, patch.sheetGid)
  const next: AutoTicketConfig = {
    sheetUrl: patch.sheetUrl ?? existing?.sheet_url ?? DEFAULT_SHEET_URL,
    sheetGid: patch.sheetGid ?? parsed.gid ?? existing?.sheet_gid ?? DEFAULT_SHEET_GID,
    branchId: patch.branchId ?? existing?.branch_id ?? '11',
    defaultJobCategoryId: patch.defaultJobCategoryId ?? existing?.default_job_category_id ?? DEFAULT_JOB_CATEGORY_ID,
    customerCode: patch.customerCode ?? existing?.customer_code ?? '41328',
    customerName: patch.customerName ?? existing?.customer_name ?? 'PT PUTRA PERKASA ABADI',
    lokasi: patch.lokasi ?? existing?.lokasi ?? 'Tanjung Enim',
    contact: patch.contact ?? existing?.contact ?? 'PT PUTRA PERKASA ABADI',
    noHp: patch.noHp ?? existing?.no_hp ?? '0000000000',
    email: patch.email ?? existing?.email ?? 'test@test',
    invoiceNumber: patch.invoiceNumber ?? existing?.invoice_number ?? '00000',
    descriptionUnit: patch.descriptionUnit ?? existing?.description_unit ?? 'COMMODITY OPTIONAL',
    appsScriptUrl: (patch.appsScriptUrl ?? existing?.apps_script_url ?? '').trim(),
    appsScriptSecret: (patch.appsScriptSecret ?? existing?.apps_script_secret ?? '').trim(),
  }

  withBusyRetry(() => {
    sysDb
      .prepare(
        `INSERT INTO auto_ticket_settings (
          id, sheet_url, sheet_gid, branch_id, default_job_category_id, customer_code, customer_name,
          lokasi, contact, no_hp, email, invoice_number, description_unit,
          apps_script_url, apps_script_secret, updated_at
        ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          sheet_url = excluded.sheet_url,
          sheet_gid = excluded.sheet_gid,
          branch_id = excluded.branch_id,
          default_job_category_id = excluded.default_job_category_id,
          customer_code = excluded.customer_code,
          customer_name = excluded.customer_name,
          lokasi = excluded.lokasi,
          contact = excluded.contact,
          no_hp = excluded.no_hp,
          email = excluded.email,
          invoice_number = excluded.invoice_number,
          description_unit = excluded.description_unit,
          apps_script_url = excluded.apps_script_url,
          apps_script_secret = excluded.apps_script_secret,
          updated_at = excluded.updated_at`,
      )
      .run(
        next.sheetUrl,
        next.sheetGid,
        next.branchId,
        next.defaultJobCategoryId,
        next.customerCode,
        next.customerName,
        next.lokasi,
        next.contact,
        next.noHp,
        next.email,
        next.invoiceNumber,
        next.descriptionUnit,
        next.appsScriptUrl,
        next.appsScriptSecret,
        Date.now(),
      )
  })
  return next
}

export function extractSheetIdAndGid(urlOrId: string, overrideGid?: string): { spreadsheetId: string; gid: string } {
  const raw = (urlOrId || DEFAULT_SHEET_URL).trim()
  const idMatch = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/)
  const spreadsheetId = idMatch ? idMatch[1] : raw
  const gidMatch = raw.match(/[?&#]gid=(\d+)/)
  const gid = (overrideGid || gidMatch?.[1] || DEFAULT_SHEET_GID).trim()
  return { spreadsheetId, gid }
}

export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

export function normalizeDateToDdMmYyyy(input: string): string {
  const raw = (input || '').trim()
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`
  }
  const dmyMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (dmyMatch) {
    return `${dmyMatch[1].padStart(2, '0')}/${dmyMatch[2].padStart(2, '0')}/${dmyMatch[3]}`
  }
  return raw
}

export function getTodayJakartaDdMmYyyy(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date())
  const d = parts.find((p) => p.type === 'day')?.value || '01'
  const m = parts.find((p) => p.type === 'month')?.value || '01'
  const y = parts.find((p) => p.type === 'year')?.value || '2026'
  return `${d}/${m}/${y}`
}

export function roundHourMeter(rawHm: string): string {
  const cleaned = (rawHm || '').trim().replace(',', '.').replace(/[^\d.]/g, '')
  if (!cleaned) return '0000'
  const num = Number(cleaned)
  if (!Number.isFinite(num) || num < 0) return '0000'
  return String(Math.round(num))
}

export function mapMaterialGroupToBitrix(rawMatGroup: string): {
  matGroup: string
  unitModel: string
  shortTag: string
  warning?: string
} {
  const upper = (rawMatGroup || '').toUpperCase().trim()
  if (upper.includes('AUTOLUBE') || upper.includes('ATLB')) {
    return { matGroup: 'OPT', unitModel: 'Autolub (Non First Fit)', shortTag: 'ATLB' }
  }
  if (upper.includes('AUTOFIRE') || upper.includes('AFS')) {
    return { matGroup: 'OPT', unitModel: 'Autofire Sup (Non First Fit)', shortTag: 'AFS' }
  }
  if (upper.includes('LUBE EQUIPMENT')) {
    return { matGroup: 'OPT', unitModel: 'Lube Equipment', shortTag: 'LUBE' }
  }
  if (upper.includes('FLUID TRANSFER')) {
    return { matGroup: 'OPT', unitModel: 'Fluid Transfer', shortTag: 'FLUID' }
  }
  return {
    matGroup: 'OPT',
    unitModel: '',
    shortTag: '',
    warning: `Material Group "${rawMatGroup || '-'}" tidak cocok ke opsi OPT Bitrix`,
  }
}

export function mapStatusServisToJobCategory(rawStatus: string): { id: string; name: string } {
  const s = (rawStatus || '').toUpperCase().trim()
  if (!s) return { id: '20304', name: 'Backlog Inspection' }
  if (/(INSPECTION|INSPEKSI|PENGECEKAN|DAILY\s*(CHECK|CEK))/i.test(s)) {
    return { id: '20304', name: 'Backlog Inspection' }
  }
  if (/(EXTENDED\s*WARRANTY)/i.test(s)) {
    return { id: '22806', name: 'T/S Extended Warranty' }
  }
  if (/(TROUBLE|FAULT|REPAIR|REPLACE|MODIFIKASI|LEAK|BOCOR|RUSAK)/i.test(s)) {
    return { id: '19018', name: 'Trouble Shooting' }
  }
  if (/(OVERHAUL)/i.test(s)) {
    return { id: '19022', name: 'Overhaul' }
  }
  if (/\bPPM\b/i.test(s)) {
    return { id: '19021', name: 'PPM' }
  }
  if (/(DELIVERY|FGC|INSTALL|COMMISSION|AKTIVASI|AKTIFASI)/i.test(s) && !/(SVC|SERVIS|SCV|MAINTENANCE)/i.test(s)) {
    return { id: '19016', name: 'Delivery/FGC/Installation' }
  }
  if (/(CONTRACT)/i.test(s)) {
    return { id: '19020', name: 'Contract Maintenance' }
  }
  if (/(SERVICE\s*CALL)/i.test(s)) {
    return { id: '19019', name: 'Service Call' }
  }
  if (/(SVC|SERVIS|SCV|MAINTENANCE|\bPMS\b)/i.test(s)) {
    return { id: '19017', name: 'Preventive Maintenance' }
  }
  return { id: '20304', name: 'Backlog Inspection' }
}

export function buildKerusakan1(statusServis: string, shortTag: string, codeUnit: string): string {
  const st = (statusServis || '').replace(/\s+/g, ' ').trim()
  const unit = (codeUnit || '').trim()
  if (!st && !unit) return ''
  const hasTag = /\b(AFS|ATLB|ALS)\b/i.test(st)
  const parts = [st]
  if (shortTag && !hasTag) parts.push(shortTag)
  if (unit) parts.push(unit)
  return parts.filter(Boolean).join(' ')
}

export function buildAutoTicketGroupKey(item: {
  tanggal: string
  statusServis: string
  typeOpt: string
  modelUnitSheet?: string
  unitModelBitrix?: string
}): string {
  const norm = (v: string) => (v || '').replace(/\s+/g, ' ').trim().toUpperCase()
  const model = norm(item.modelUnitSheet || item.unitModelBitrix || '')
  return [norm(item.tanggal), norm(item.statusServis), norm(item.typeOpt), model].join('|')
}

export function mergeReadyAutoTicketGroup(group: AutoTicketPreviewItem[]): AutoTicketPreviewItem {
  if (group.length <= 1) return group[0]
  const first = group[0]
  const uniqueSns = Array.from(new Set(group.map((it) => it.codeUnit.trim()).filter(Boolean)))
  const joinedSn = uniqueSns.join(', ')
  const matMapped = mapMaterialGroupToBitrix(first.materialGroupSheet)
  const mergedKerusakan1 = buildKerusakan1(first.statusServis, matMapped.shortTag, joinedSn)
  const rowLabels = group.map((it) => `#${it.sheetRowNo}`).join(', ')
  const extraWarnings = [`Gabungan ${group.length} baris Sheet (${rowLabels}) · HM diset 000`]
  const mergedWarnings = Array.from(
    new Set([
      ...extraWarnings,
      ...group.flatMap((it) => it.warnings).filter((w) => !w.startsWith('Hour Meter ')),
    ]),
  )
  return {
    ...first,
    rowKey: group.map((it) => it.rowKey).join('+'),
    codeUnit: joinedSn,
    serialNumber: joinedSn,
    hmUnit: '000',
    kerusakan1: mergedKerusakan1,
    warnings: mergedWarnings,
    errors: [],
  }
}

export function computeInvoiceDateFromPlanDate(planDateDdMmYyyy: string): string {
  const m = (planDateDdMmYyyy || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (m) {
    const prevYear = Number(m[3]) - 1
    return `${m[1]}.${m[2]}.${prevYear}`
  }
  const now = new Date()
  const dd = String(now.getDate()).padStart(2, '0')
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const yyyy = now.getFullYear() - 1
  return `${dd}.${mm}.${yyyy}`
}

export function buildRowKey(
  gid: string,
  noCol: string,
  tanggal: string,
  codeUnit: string,
  materialGroup: string,
  mekanik: string,
): string {
  const raw = `${gid}|${noCol.trim()}|${tanggal.trim()}|${codeUnit.trim().toUpperCase()}|${materialGroup.trim().toUpperCase()}|${mekanik.trim().toUpperCase()}`
  return crypto.createHash('sha1').update(raw).digest('hex').slice(0, 20)
}

export function validateSubmitItem(item: Partial<AutoTicketSubmitInput>): string[] {
  const errors: string[] = []
  if (!item.branchId?.trim()) errors.push('Branch wajib diisi')
  if (!item.jobCategoryId?.trim()) errors.push('Job Category wajib diisi')
  if (!item.customerCode?.trim()) errors.push('Customer Code wajib diisi')
  if (!item.matGroup?.trim()) errors.push('Material Group wajib diisi')
  if (!item.unitModelBitrix?.trim()) errors.push('Unit Model Bitrix wajib dipilih')
  if (!item.serialNumber?.trim()) errors.push('Serial Number / Code Unit wajib diisi')
  if (!item.invoiceNumber?.trim() || !/^\d+$/.test(item.invoiceNumber.trim())) {
    errors.push('Invoice Number harus angka')
  }
  if (!item.invoiceDate?.trim()) errors.push('Invoice Date wajib diisi')
  if (!item.contact?.trim()) errors.push('Contact wajib diisi')
  if (!item.noHp?.trim() || !/^\d+$/.test(item.noHp.trim())) errors.push('No HP harus angka')
  if (!item.email?.trim() || !item.email.includes('@')) errors.push('Email tidak valid')
  if (!item.lokasi?.trim()) errors.push('Lokasi wajib diisi')
  if (!item.hmUnit?.trim() || !/^\d+$/.test(item.hmUnit.trim())) {
    errors.push('HM Unit harus angka bulat tanpa desimal')
  }
  if (!item.kerusakan1?.trim()) errors.push('Detail Kerusakan 1 wajib diisi')
  if (!item.planDate?.trim() || !/^\d{2}\/\d{2}\/\d{4}$/.test(item.planDate.trim())) {
    errors.push('Plan Execution Date harus format DD/MM/YYYY')
  }
  return errors
}

function getHeaderIndexMap(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {}
  headers.forEach((h, idx) => {
    const key = h.trim().toUpperCase().replace(/\s+/g, ' ')
    if (key && map[key] === undefined) map[key] = idx
  })
  return map
}

export async function fetchGoogleSheetPreview(options?: {
  date?: string
  sheetUrl?: string
  sheetGid?: string
}): Promise<{
  targetDate: string
  sheetUrl: string
  sheetGid: string
  totalSheetRows: number
  matchedCount: number
  config: AutoTicketConfig
  items: AutoTicketPreviewItem[]
}> {
  const config = getAutoTicketConfig()
  const targetDate = normalizeDateToDdMmYyyy(options?.date || getTodayJakartaDdMmYyyy())
  const { spreadsheetId, gid } = extractSheetIdAndGid(
    options?.sheetUrl || config.sheetUrl,
    options?.sheetGid || config.sheetGid,
  )

  const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`
  const res = await fetch(exportUrl, {
    headers: { 'User-Agent': 'ServiceOps-AutoTicket/1.0' },
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) {
    throw new Error(`Gagal membaca Google Sheets (HTTP ${res.status})`)
  }
  const csvText = await res.text()
  if (csvText.trim().startsWith('<!DOCTYPE') || csvText.includes('<html')) {
    throw new Error('Google Sheets mengembalikan halaman HTML (pastikan akses link "Anyone with the link" aktif).')
  }

  const rows = parseCsv(csvText)
  if (rows.length < 2) {
    return {
      targetDate,
      sheetUrl: config.sheetUrl,
      sheetGid: gid,
      totalSheetRows: 0,
      matchedCount: 0,
      config,
      items: [],
    }
  }

  const hdr = getHeaderIndexMap(rows[0])
  const idxNo = hdr['NO'] ?? 0
  const idxTanggal = hdr['TANGGAL'] ?? 1
  const idxMekanik = hdr['NAMA MEKANIK'] ?? 2
  const idxModel = hdr['MODEL UNIT'] ?? 3
  const idxCode = hdr['CODE UNIT'] ?? 4
  const idxHm = hdr['HOUR METER'] ?? 5
  const idxMat = hdr['MATERIAL GROUP'] ?? 6
  const idxWarranty = hdr['STATUS WARRANTY'] ?? 7
  const idxServis = hdr['STATUS SERVIS'] ?? 8
  const idxTimeBd = hdr['TIME BD'] ?? 9
  const idxTimeEnd = idxTimeBd + 1
  const idxTypeOpt = hdr['TYPE OPT'] ?? 11
  const idxTicket = hdr['NO. TICKET'] ?? 12
  const idxWo = hdr['NO. WORK ORDER'] ?? 13

  const submissionsMap = new Map<
    string,
    { status: string; ticket_number: string; bitrix_id: string; updated_at: number; job_category: string; hm_unit: string; kerusakan_1: string }
  >()
  const subRows = sysDb
    .prepare(
      'SELECT row_key, status, ticket_number, bitrix_id, updated_at, job_category, hm_unit, kerusakan_1 FROM auto_ticket_submissions WHERE plan_date = ?',
    )
    .all(targetDate) as Array<{
    row_key: string
    status: string
    ticket_number: string
    bitrix_id: string
    updated_at: number
    job_category: string
    hm_unit: string
    kerusakan_1: string
  }>
  for (const s of subRows) {
    submissionsMap.set(s.row_key, s)
  }

  let totalNonEmpty = 0
  const items: AutoTicketPreviewItem[] = []

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]
    const hasContent = r.slice(1).some((c) => (c || '').trim() !== '')
    if (!hasContent) continue
    totalNonEmpty++

    const tanggalRaw = (r[idxTanggal] || '').trim()
    const tanggal = normalizeDateToDdMmYyyy(tanggalRaw)
    if (tanggal !== targetDate) continue

    const noColumn = (r[idxNo] || '').trim()
    const mekanik = (r[idxMekanik] || '').trim()
    const modelUnitSheet = (r[idxModel] || '').trim()
    const codeUnit = (r[idxCode] || '').trim()
    const hourMeterRaw = (r[idxHm] || '').trim()
    const materialGroupSheet = (r[idxMat] || '').trim()
    const statusWarrantySheet = (r[idxWarranty] || '').trim()
    const statusServis = (r[idxServis] || '').trim()
    const timeBdStart = (r[idxTimeBd] || '').trim()
    const timeBdEnd = (r[idxTimeEnd] || '').trim()
    const typeOpt = (r[idxTypeOpt] || '').trim()
    const sheetTicketNo = (r[idxTicket] || '').trim().replace(/^'+/, '')
    const sheetWoNo = (r[idxWo] || '').trim().replace(/^'+/, '')

    const rowKey = buildRowKey(gid, noColumn || String(i + 1), tanggal, codeUnit, materialGroupSheet, mekanik)
    const matMapped = mapMaterialGroupToBitrix(materialGroupSheet)
    const defaultJcId = config.defaultJobCategoryId || DEFAULT_JOB_CATEGORY_ID
    const defaultJcObj = BITRIX_JOB_CATEGORIES.find((jc) => jc.id === defaultJcId) || {
      id: DEFAULT_JOB_CATEGORY_ID,
      name: 'Backlog Inspection',
    }
    const hmRounded = roundHourMeter(hourMeterRaw)
    const kerusakan1 = buildKerusakan1(statusServis, matMapped.shortTag, codeUnit)
    const invoiceDate = computeInvoiceDateFromPlanDate(tanggal)

    const warnings: string[] = []
    if (matMapped.warning) warnings.push(matMapped.warning)
    if (!hourMeterRaw) {
      warnings.push('Hour Meter kosong di sheet → default 0000')
    } else if (hourMeterRaw.includes('.') || hourMeterRaw.includes(',')) {
      warnings.push(`Hour Meter ${hourMeterRaw} dibulatkan → ${hmRounded}`)
    }
    if (/warranty/i.test(statusWarrantySheet) && !/out/i.test(statusWarrantySheet)) {
      warnings.push('Sheet berstatus Warranty (di form Commodity insert Bitrix field Warranty otomatis OUT OF WARRANTY)')
    }

    const sub = submissionsMap.get(rowKey)
    const item: AutoTicketPreviewItem = {
      rowKey,
      sheetRowNo: i + 1,
      noColumn,
      tanggal,
      mekanik,
      modelUnitSheet,
      codeUnit,
      hourMeterRaw,
      hmUnit: hmRounded,
      materialGroupSheet,
      statusWarrantySheet,
      statusServis,
      timeBdStart,
      timeBdEnd,
      typeOpt,
      sheetTicketNo,
      sheetWoNo,
      branchId: config.branchId,
      productCategoryId: '18992',
      jobCategoryId: defaultJcObj.id,
      jobCategoryName: defaultJcObj.name,
      customerCode: config.customerCode,
      customerName: config.customerName,
      matGroup: matMapped.matGroup,
      unitModelBitrix: matMapped.unitModel,
      commodityType: 'Serial Number',
      serialNumber: codeUnit,
      descriptionUnit: config.descriptionUnit,
      invoiceNumber: config.invoiceNumber,
      invoiceDate,
      contact: config.contact,
      noHp: config.noHp,
      email: config.email,
      lokasi: config.lokasi,
      kerusakan1,
      kerusakan2: '',
      planDate: tanggal,
      syncStatus: 'READY',
      warnings,
      errors: [],
      submittedTicketNo: sub?.ticket_number || '',
      submittedBitrixId: sub?.bitrix_id || '',
      submittedAt: sub?.updated_at || 0,
    }

    item.errors = validateSubmitItem(item)
    if (sub?.status === 'SUBMITTED') {
      item.syncStatus = 'SUBMITTED'
    } else if (sheetTicketNo) {
      item.syncStatus = 'ALREADY_IN_SHEET'
    } else if (item.errors.length > 0) {
      item.syncStatus = 'INVALID'
    } else {
      item.syncStatus = 'READY'
    }

    items.push(item)
  }

  return {
    targetDate,
    sheetUrl: config.sheetUrl,
    sheetGid: gid,
    totalSheetRows: totalNonEmpty,
    matchedCount: items.length,
    config,
    items,
  }
}

/**
 * Dry-Run: verifikasi sesi Bitrix + opsi master OPT di server Bitrix + validasi seluruh item tanpa POST submit.
 */
export async function dryRunAutoTicketItems(items: AutoTicketSubmitInput[]): Promise<{
  ok: boolean
  sessionActive: boolean
  availableOptModels: string[]
  results: Array<{ rowKey: string; valid: boolean; errors: string[]; payloadPreview: Record<string, string> }>
}> {
  const { text: mgText } = await fetchBitrixWithAuth(
    '/bitrix/components/askarasoft/customer.form/ajax.php?action=get_unit_models_by_material_group&material_group_id=OPT',
    { method: 'GET' },
  )
  let availableOptModels: string[] = []
  try {
    const parsed = JSON.parse(mgText)
    availableOptModels = (parsed?.unit_models || []).map((m: any) => String(m.NAME || m.ID || '')).filter(Boolean)
  } catch {
    throw new Error('Gagal membaca master Unit Model OPT dari Bitrix.')
  }

  const results = items.map((item) => {
    const errors = validateSubmitItem(item)
    if (availableOptModels.length > 0 && item.unitModelBitrix && !availableOptModels.includes(item.unitModelBitrix)) {
      errors.push(`Unit Model "${item.unitModelBitrix}" tidak ditemukan di master OPT Bitrix`)
    }
    const payloadPreview: Record<string, string> = {
      BRANCH: item.branchId,
      PRODUCT_CATEGORY: '18992',
      JOB_CATEGORY: item.jobCategoryId,
      OPTION: '1',
      CUSTOMER: `${item.customerName} (${item.customerCode})`,
      CUSTOMER_NAME: item.customerCode,
      CUSTOMER_CODE: item.customerCode,
      MAT_GROUP: item.matGroup,
      UNIT_MODEL: item.unitModelBitrix,
      COMMODITY_TYPE: 'Serial Number',
      SERIAL_NUMBER: item.serialNumber,
      INVOICE_NUMBER: item.invoiceNumber,
      CONTACT: item.contact,
      DESCRIPTION_UNIT: item.descriptionUnit,
      INVOICE_DATE: item.invoiceDate,
      NO_HP: item.noHp,
      EMAIL: item.email,
      LOKASI: item.lokasi,
      HM_UNIT: item.hmUnit,
      KERUSAKAN_1: item.kerusakan1,
      KERUSAKAN_2: item.kerusakan2 || '',
      PLAN_DATE: item.planDate,
    }
    return {
      rowKey: item.rowKey,
      valid: errors.length === 0,
      errors,
      payloadPreview,
    }
  })

  return {
    ok: results.every((r) => r.valid),
    sessionActive: true,
    availableOptModels,
    results,
  }
}

function parseCustomerListTickets(html: string): Array<{
  bitrixId: string
  ticketNumber: string
  customerCode: string
  unitModel: string
  serialNumber: string
  planDate: string
}> {
  const rows = [...html.matchAll(/<tr[^>]*class="[^"]*main-grid-row[^"]*"[\s\S]*?<\/tr>/gi)]
  const out: Array<{
    bitrixId: string
    ticketNumber: string
    customerCode: string
    unitModel: string
    serialNumber: string
    planDate: string
  }> = []

  for (const m of rows) {
    const rowHtml = m[0]
    const idMatch = rowHtml.match(/customer_form\.php\?id=(\d+)/i)
    if (!idMatch || idMatch[1] === '0') continue
    const cells = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
      c[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    )
    const ticketMatch = rowHtml.match(/\b(\d{8})\b/)
    out.push({
      bitrixId: idMatch[1],
      ticketNumber: ticketMatch?.[1] || '',
      customerCode: cells.find((c) => /^\d{4,6}$/.test(c)) || '',
      unitModel: cells.find((c) => /Autolub|Autofire|Fluid Transfer|Lube Equipment/i.test(c)) || '',
      serialNumber: '',
      planDate: cells.find((c) => /^\d{2}\/\d{2}\/\d{4}$/.test(c)) || '',
    })
  }
  return out
}

export async function submitAutoTicketItems(
  items: AutoTicketSubmitInput[],
  submittedBy: string,
): Promise<{
  ok: boolean
  submittedCount: number
  failedCount: number
  results: Array<{
    rowKey: string
    ok: boolean
    bitrixId: string
    ticketNumber: string
    sheetUpdated?: boolean
    sheetWriteMessage?: string
    error?: string
  }>
}> {
  const results: Array<{
    rowKey: string
    ok: boolean
    bitrixId: string
    ticketNumber: string
    sheetUpdated?: boolean
    sheetWriteMessage?: string
    error?: string
  }> = []
  let submittedCount = 0
  let failedCount = 0
  const cfg = getAutoTicketConfig()

  for (const item of items) {
    const members: AutoTicketGroupMember[] =
      item.groupMembers && item.groupMembers.length > 0
        ? item.groupMembers
        : [
            {
              rowKey: item.rowKey,
              sheetRowNo: item.sheetRowNo,
              planDate: item.planDate,
              codeUnit: item.codeUnit,
              materialGroupSheet: item.materialGroupSheet,
              statusServis: item.statusServis,
              unitModelBitrix: item.unitModelBitrix,
              hmUnit: item.hmUnit,
              kerusakan1: item.kerusakan1,
            },
          ]

    const existingRows = members.map((m) => ({
      member: m,
      row: sysDb
        .prepare('SELECT status, ticket_number, bitrix_id FROM auto_ticket_submissions WHERE row_key = ? LIMIT 1')
        .get(m.rowKey) as { status: string; ticket_number: string; bitrix_id: string } | undefined,
    }))

    if (existingRows.every((r) => r.row?.status === 'SUBMITTED')) {
      const firstEx = existingRows[0]?.row
      results.push({
        rowKey: item.rowKey,
        ok: true,
        bitrixId: firstEx?.bitrix_id || '',
        ticketNumber: firstEx?.ticket_number || '',
      })
      continue
    }

    const errors = validateSubmitItem(item)
    if (errors.length > 0) {
      failedCount++
      results.push({ rowKey: item.rowKey, ok: false, bitrixId: '', ticketNumber: '', error: errors.join('; ') })
      continue
    }

    const form = new FormData()
    form.append('PERSON', '')
    form.append('BRANCH', item.branchId)
    form.append('DATA_BUSINESS', '3')
    form.append('PRODUCT_CATEGORY', '18992')
    form.append('JOB_CATEGORY', item.jobCategoryId)
    form.append('OPTION', '1')
    form.append('CUSTOMER', `${item.customerName} (${item.customerCode})`)
    form.append('CUSTOMER_NAME', item.customerCode)
    form.append('CUSTOMER_CODE', item.customerCode)
    form.append('UNIT_MODEL_ISIAN', '')
    form.append('SERIAL_NUMBER_ISIAN', '')
    form.append('COMMODITY_TYPE', 'Serial Number')
    form.append('SERIAL_NUMBER', item.serialNumber)
    form.append('PART_NUMBER', '')
    form.append('INVOICE_NUMBER', item.invoiceNumber)
    form.append('CONTACT', item.contact)
    form.append('UNIT_MODEL', item.unitModelBitrix)
    form.append('MAT_GROUP', item.matGroup)
    form.append('DESCRIPTION_UNIT', item.descriptionUnit)
    form.append('INVOICE_DATE', item.invoiceDate)
    form.append('NO_HP', item.noHp)
    form.append('EMAIL', item.email)
    form.append('LOKASI', item.lokasi)
    form.append('HM_UNIT', item.hmUnit)
    form.append('KERUSAKAN_1', item.kerusakan1)
    form.append('KERUSAKAN_2', item.kerusakan2 || '')
    form.append('PLAN_DATE', item.planDate)
    form.append('CREATED_BY', '')
    form.append('reject_reason_inpt', '')
    form.append('DESCRIPTION_STATUS', '')

    const now = Date.now()
    try {
      // Snapshot daftar ID terbaru sebelum submit untuk mencocokkan ID tiket baru
      const beforeList = await fetchBitrixWithAuth('/customer_care/customer_list.php', { method: 'GET' })
      const beforeIds = new Set(parseCustomerListTickets(beforeList.text).map((t) => t.bitrixId))

      const postRes = await fetchBitrixWithAuth('/customer_care/customer_form.php?id=0&method=insert', {
        method: 'POST',
        headers: {
          Referer: `${BITRIX_BASE_URL}/customer_care/customer_form.php?id=0&method=insert`,
        },
        body: form,
      })

      if (isBitrixLoginHtml(postRes.text)) {
        throw new Error('Sesi Bitrix expired saat submit.')
      }

      const afterList = await fetchBitrixWithAuth('/customer_care/customer_list.php', { method: 'GET' })
      const afterTickets = parseCustomerListTickets(afterList.text)
      const created = afterTickets.find((t) => !beforeIds.has(t.bitrixId))
      if (!created) {
        const alertMatch = postRes.text.match(/alert-danger[^>]*>([\s\S]*?)<\/div>/i)
        const reason = alertMatch
          ? alertMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          : 'Bitrix tidak menampilkan tiket baru di daftar setelah submit.'
        throw new Error(reason)
      }
      const bitrixId = created.bitrixId
      const ticketNumber = created.ticketNumber

      let sheetUpdatedCount = 0
      const sheetMessages: string[] = []
      const memberWriteResults: Array<{ member: AutoTicketGroupMember; status: string; message: string }> = []

      for (const m of members) {
        let mStatus = cfg.appsScriptUrl ? 'PENDING' : 'SKIPPED'
        let mMessage = cfg.appsScriptUrl ? '' : 'Apps Script URL belum dikonfigurasi'
        if (cfg.appsScriptUrl && ticketNumber) {
          const wb = await writeTicketToGoogleSheet({
            appsScriptUrl: cfg.appsScriptUrl,
            secret: cfg.appsScriptSecret,
            sheetGid: cfg.sheetGid,
            sheetRowNo: m.sheetRowNo,
            tanggal: m.planDate,
            codeUnit: m.codeUnit,
            materialGroup: m.materialGroupSheet,
            ticketNumber,
          })
          if (wb.ok) sheetUpdatedCount++
          mStatus = wb.ok ? 'SYNCED' : 'FAILED'
          mMessage = wb.ok
            ? `Baris #${wb.matchedRow || m.sheetRowNo} tertulis (${(wb.updatedFields || []).join(', ') || 'sudah terisi'})`
            : wb.error || 'Gagal menulis ke Google Sheets'
        }
        memberWriteResults.push({ member: m, status: mStatus, message: mMessage })
        sheetMessages.push(mMessage)
      }

      const sheetUpdated = sheetUpdatedCount > 0 && sheetUpdatedCount === members.length
      const sheetWriteMessage =
        members.length > 1 && cfg.appsScriptUrl
          ? `${sheetUpdatedCount}/${members.length} baris tertulis (${members.map((m) => `#${m.sheetRowNo}`).join(', ')})`
          : sheetMessages[0] || ''

      withBusyRetry(() => {
        const stmt = sysDb.prepare(
          `INSERT INTO auto_ticket_submissions (
              row_key, sheet_gid, sheet_row_no, plan_date, code_unit, material_group, unit_model,
              status_servis, job_category, hm_unit, kerusakan_1, payload_json, bitrix_id, ticket_number,
              status, error_message, sheet_write_status, sheet_write_message, submitted_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTED', '', ?, ?, ?, ?, ?)
            ON CONFLICT(row_key) DO UPDATE SET
              job_category = excluded.job_category,
              hm_unit = excluded.hm_unit,
              kerusakan_1 = excluded.kerusakan_1,
              payload_json = excluded.payload_json,
              bitrix_id = excluded.bitrix_id,
              ticket_number = excluded.ticket_number,
              status = 'SUBMITTED',
              error_message = '',
              sheet_write_status = excluded.sheet_write_status,
              sheet_write_message = excluded.sheet_write_message,
              submitted_by = excluded.submitted_by,
              updated_at = excluded.updated_at`,
        )
        for (const wr of memberWriteResults) {
          const m = wr.member
          stmt.run(
            m.rowKey,
            cfg.sheetGid || DEFAULT_SHEET_GID,
            String(m.sheetRowNo),
            m.planDate,
            m.codeUnit,
            m.materialGroupSheet,
            m.unitModelBitrix,
            m.statusServis,
            item.jobCategoryId,
            m.hmUnit,
            m.kerusakan1,
            JSON.stringify(item),
            bitrixId,
            ticketNumber,
            wr.status,
            wr.message,
            submittedBy,
            now,
            now,
          )
        }
      })

      submittedCount++
      results.push({
        rowKey: item.rowKey,
        ok: true,
        bitrixId,
        ticketNumber,
        sheetUpdated,
        sheetWriteMessage,
      })
    } catch (err: any) {
      failedCount++
      const msg = err?.message || 'Gagal submit ke Bitrix'
      withBusyRetry(() => {
        const stmt = sysDb.prepare(
          `INSERT INTO auto_ticket_submissions (
              row_key, sheet_gid, sheet_row_no, plan_date, code_unit, material_group, unit_model,
              status_servis, job_category, hm_unit, kerusakan_1, payload_json, bitrix_id, ticket_number,
              status, error_message, submitted_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 'FAILED', ?, ?, ?, ?)
            ON CONFLICT(row_key) DO UPDATE SET
              status = 'FAILED',
              error_message = excluded.error_message,
              updated_at = excluded.updated_at`,
        )
        for (const m of members) {
          stmt.run(
            m.rowKey,
            cfg.sheetGid || DEFAULT_SHEET_GID,
            String(m.sheetRowNo),
            m.planDate,
            m.codeUnit,
            m.materialGroupSheet,
            m.unitModelBitrix,
            m.statusServis,
            item.jobCategoryId,
            m.hmUnit,
            m.kerusakan1,
            JSON.stringify(item),
            msg,
            submittedBy,
            now,
            now,
          )
        }
      })
      results.push({ rowKey: item.rowKey, ok: false, bitrixId: '', ticketNumber: '', error: msg })
    }
  }

  return {
    ok: failedCount === 0,
    submittedCount,
    failedCount,
    results,
  }
}

export function getAutoTicketHistory(limit = 50): Array<Record<string, any>> {
  return sysDb
    .prepare(
      `SELECT row_key, sheet_gid, sheet_row_no, plan_date, code_unit, material_group, unit_model,
              status_servis, job_category, hm_unit, kerusakan_1, bitrix_id, ticket_number,
              status, error_message, sheet_write_status, sheet_write_message, submitted_by, updated_at
       FROM auto_ticket_submissions
       ORDER BY updated_at DESC
       LIMIT ?`,
    )
    .all(Math.min(Math.max(limit, 1), 200)) as Array<Record<string, any>>
}

async function callAppsScript(url: string, body: Record<string, unknown>): Promise<Record<string, any>> {
  const cleanUrl = (url || '').trim()
  if (!cleanUrl || !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(cleanUrl)) {
    throw new Error('URL Web App Apps Script tidak valid (harus berakhiran /exec).')
  }
  const res = await fetch(cleanUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
  })
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`Respons Apps Script bukan JSON (HTTP ${res.status}): ${text.slice(0, 140)}`)
  }
}

export async function testAppsScriptConnection(
  appsScriptUrl?: string,
  secret?: string,
  sheetGid?: string,
): Promise<{
  ok: boolean
  spreadsheetName?: string
  sheetName?: string
  sheetId?: string
  lastRow?: number
  error?: string
}> {
  const cfg = getAutoTicketConfig()
  const url = (appsScriptUrl ?? cfg.appsScriptUrl).trim()
  const sec = (secret ?? cfg.appsScriptSecret).trim()
  const gid = (sheetGid ?? cfg.sheetGid).trim()
  const { spreadsheetId } = extractSheetIdAndGid(cfg.sheetUrl, gid)
  try {
    return (await callAppsScript(url, { action: 'ping', secret: sec, spreadsheetId, sheetGid: gid })) as any
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal menghubungi Apps Script' }
  }
}

export async function writeTicketToGoogleSheet(params: {
  appsScriptUrl?: string
  secret?: string
  sheetGid?: string
  sheetRowNo?: number
  tanggal: string
  codeUnit: string
  materialGroup?: string
  ticketNumber?: string
  woNumber?: string
  overwrite?: boolean
  rowKey?: string
}): Promise<{
  ok: boolean
  matchedRow?: number
  updatedFields?: string[]
  error?: string
}> {
  const cfg = getAutoTicketConfig()
  const url = (params.appsScriptUrl ?? cfg.appsScriptUrl).trim()
  const sec = (params.secret ?? cfg.appsScriptSecret).trim()
  const gid = (params.sheetGid ?? cfg.sheetGid).trim()
  const { spreadsheetId } = extractSheetIdAndGid(cfg.sheetUrl, gid)
  try {
    const out = (await callAppsScript(url, {
      action: 'writeTicket',
      secret: sec,
      spreadsheetId,
      sheetGid: gid,
      sheetRowNo: params.sheetRowNo || 0,
      tanggal: params.tanggal,
      codeUnit: params.codeUnit,
      materialGroup: params.materialGroup || '',
      ticketNumber: params.ticketNumber || '',
      woNumber: params.woNumber || '',
      overwrite: Boolean(params.overwrite),
    })) as { ok: boolean; matchedRow?: number; updatedFields?: string[]; error?: string }

    if (params.rowKey) {
      const msg = out.ok
        ? `Baris #${out.matchedRow || params.sheetRowNo || '?'} tertulis (${(out.updatedFields || []).join(', ') || 'sudah terisi'})`
        : out.error || 'Gagal menulis ke Google Sheets'
      withBusyRetry(() => {
        sysDb
          .prepare('UPDATE auto_ticket_submissions SET sheet_write_status = ?, sheet_write_message = ?, updated_at = ? WHERE row_key = ?')
          .run(out.ok ? 'SYNCED' : 'FAILED', msg, Date.now(), params.rowKey)
      })
    }
    return out
  } catch (err: any) {
    const error = err?.message || 'Gagal menulis ke Google Sheets'
    if (params.rowKey) {
      withBusyRetry(() => {
        sysDb
          .prepare('UPDATE auto_ticket_submissions SET sheet_write_status = ?, sheet_write_message = ?, updated_at = ? WHERE row_key = ?')
          .run('FAILED', error, Date.now(), params.rowKey)
      })
    }
    return { ok: false, error }
  }
}

function loadPlaywrightChromium(): any {
  const __dirname = path.dirname(fileURLToPath(import.meta.url))
  const candidates = [
    path.resolve(__dirname, '../package.json'),
    path.resolve(__dirname, '../../ST/package.json'),
  ]
  for (const pkgPath of candidates) {
    try {
      const req = createRequire(pkgPath)
      const pw = req('playwright')
      if (pw?.chromium) return pw.chromium
    } catch {}
  }
  throw new Error('Playwright Chromium tidak tersedia di server.')
}

/**
 * Mengisi form live Bitrix secara visual di headless browser TANPA klik Save/Submit,
 * lalu mengembalikan screenshot PNG dalam bentuk base64 Data URL.
 */
export async function captureBitrixFormScreenshot(item: AutoTicketSubmitInput): Promise<{
  ok: boolean
  valid: boolean
  imageDataUrl: string
}> {
  const errors = validateSubmitItem(item)
  if (errors.length > 0) {
    throw new Error(`Data belum valid: ${errors.join('; ')}`)
  }

  // Pastikan sesi aktif (dan auto-relogin bila expired) sebelum membuka browser
  await fetchBitrixWithAuth('/customer_care/customer_form.php?id=0&method=insert', { method: 'GET' })
  const rawCookie = getActiveBitrixCookie()
  const cookies = rawCookie
    .split(';')
    .map((p) => {
      const i = p.indexOf('=')
      if (i <= 0) return null
      const name = p.slice(0, i).trim()
      if (!name || /\s/.test(name)) return null
      return { name, value: p.slice(i + 1).trim(), domain: 'apps.binapertiwi.co.id', path: '/' }
    })
    .filter(Boolean)

  const chromium = loadPlaywrightChromium()
  const browser = await chromium.launch({ headless: true })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 1100 } })
    await ctx.addCookies(cookies)
    const page = await ctx.newPage()

    await page.goto(`${BITRIX_BASE_URL}/customer_care/customer_form.php?id=0&method=insert`, {
      waitUntil: 'domcontentloaded',
    })
    await page.waitForSelector('#BRANCH', { timeout: 15000 })

    // Kunci form & tombol Save agar mustahil melakukan submit/POST
    await page.evaluate(() => {
      const f = document.getElementById('supportForm')
      if (f) f.addEventListener('submit', (e) => e.preventDefault(), true)
      const btn = document.getElementById('klik')
      if (btn) btn.setAttribute('disabled', 'disabled')
    })

    await page.selectOption('#BRANCH', item.branchId)
    await page.selectOption('#PRODUCT_CATEGORY', '18992')
    await page.waitForTimeout(900)
    await page.selectOption('#JOB_CATEGORY', item.jobCategoryId)

    await page.evaluate(
      ({ label, code }) => {
        const $sel = (window as any).$('#CUSTOMER_NAME')
        if ($sel?.length) {
          const opt = new Option(label, code, true, true)
          $sel.append(opt).trigger('change')
        }
      },
      { label: `${item.customerName} (${item.customerCode})`, code: item.customerCode },
    )
    await page.waitForTimeout(400)

    await page.waitForFunction(() => document.querySelectorAll('#MAT_GROUP option').length > 1, undefined, {
      timeout: 12000,
    })
    await page.selectOption('#MAT_GROUP', item.matGroup)
    await page.waitForTimeout(900)

    await page.waitForFunction(() => document.querySelectorAll('#UNIT_MODEL option').length > 1, undefined, {
      timeout: 12000,
    })
    await page.selectOption('#UNIT_MODEL', item.unitModelBitrix)
    await page.waitForTimeout(400)

    await page.selectOption('#COMMODITY_TYPE_PILIHAN', 'Serial Number')
    await page.waitForTimeout(400)

    await page.fill('#SERIAL_NUMBER_PILIHAN_COMMODITY', item.serialNumber)
    await page.dispatchEvent('#SERIAL_NUMBER_PILIHAN_COMMODITY', 'input')
    await page.fill('#INVOICE_NUMBER_PILIHAN_REQUIRED', item.invoiceNumber)
    await page.fill('#pilihan #CONTACT', item.contact)
    await page.fill('#DESCRIPTION_UNIT', item.descriptionUnit)
    await page.fill('#INVOICE_DATE', item.invoiceDate)
    await page.fill('#NO_HP', item.noHp)
    await page.fill('#EMAIL', item.email)
    await page.fill('#LOKASI', item.lokasi)
    await page.fill('#HM_UNIT', item.hmUnit)
    await page.fill('#KERUSAKAN_1', item.kerusakan1)
    if (item.kerusakan2) await page.fill('#KERUSAKAN_2', item.kerusakan2)
    await page.fill('#PLAN_DATE', item.planDate)
    await page.waitForTimeout(400)

    await page.evaluate(() => {
      const lp = document.getElementById('left-panel') || document.querySelector('.menu-sliding-wait')
      if (lp) (lp as HTMLElement).style.display = 'none'
      const menuCol = document.querySelector('.bx-layout-inner-left')
      if (menuCol) (menuCol as HTMLElement).style.display = 'none'
    })

    const valid = await page.evaluate(() => {
      const f = document.getElementById('supportForm') as HTMLFormElement | null
      return Boolean(f?.checkValidity())
    })
    const buf = (await page.locator('#supportForm').screenshot({ type: 'png' })) as Buffer
    return {
      ok: true,
      valid,
      imageDataUrl: `data:image/png;base64,${buf.toString('base64')}`,
    }
  } finally {
    await browser.close()
  }
}
