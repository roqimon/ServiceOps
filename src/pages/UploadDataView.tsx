import { useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import { useApp } from '../useApp'
import { importBulkData, type BulkImportItem } from '../db'
import { todayISO, fmtDMY, addMonths } from '../dates'
import { Badge } from '../ui/Badge'
import { Modal } from '../ui/Modal'
import { SearchableSelect, type Option } from '../ui/SearchableSelect'
import { useNavigate } from 'react-router-dom'
import { getCustomerCode, getCustomerTheme } from '../customerColors'
import { cleanModel, cleanZoneName, detectActualSiteLocation, HO_JAKARTA_REGEX, LONG_ADDRESS_REGEX, simplifyLocation, SOUTH_SUMATRA_LOCATIONS, NON_SULAWESI_LOCATIONS, getCustomerBranch, normalizeBranchCode } from '../rules'
import { getEquipmentWarrantyEnd, getEquipmentWarrantyStart, getEquipmentDeliveryDate } from '../warrantyData'
import { getRentalPartsForPlan } from '../rentalBom'
import { spreadRentalDates, isPalembangBranch } from '../rentalScheduler'
import { useAuth } from '../auth'
import { notify } from '../notify'
import type { Customer, Unit } from '../types'

/**
 * Deteksi cabang aktual secara cerdas saat upload data:
 * 1. Menggunakan kode cabang/plant dari baris data jika ada
 * 2. Menggunakan cabang dari Master Unit jika SN sudah terdaftar
 * 3. Menggunakan cabang dari Master Customer jika customer sudah terdaftar
 * 4. Menggunakan cabang dari deteksi lokasi geografis site
 * 5. Menggunakan cabang aktif user yang sedang login (jika bukan HO)
 * 6. Fallback default ke 'PLB' (tidak akan pernah menjadi 'undefined' atau '(Tanpa Cabang)')
 */
function resolveItemBranch(
  rawBranch: string | undefined,
  serial: string,
  customerName: string,
  location: string | undefined,
  currentBranch: string | undefined,
  dbCustomers: Customer[],
  dbUnits: Unit[]
): string {
  const normRaw = normalizeBranchCode(rawBranch)
  const normCurBranch = currentBranch && currentBranch !== 'HO' ? normalizeBranchCode(currentBranch) : undefined
  const custUpper = customerName.toUpperCase()
  const locUpper = (location || '').toUpperCase()
  const isExportOrHoniara = custUpper.includes('NEW BRITAIN') || locUpper.includes('HONIARA') || locUpper.includes('SOLOMON')

  // Khusus jika rawBranch adalah JKT (atau tidak ada) dan bukan unit ekspor:
  // Cek apakah lokasi fisik unit sebenarnya berada di cabang daerah lain
  if (normRaw === 'JKT' && !isExportOrHoniara) {
    if (locUpper.includes('SAMARINDA') || locUpper.includes('KUTAI') || locUpper.includes('SANGATTA') || locUpper.includes('BERAU')) return 'SMD'
    if (locUpper.includes('BANJARMASIN') || locUpper.includes('BANJARBARU') || locUpper.includes('TABALONG')) return 'BJM'
    if (locUpper.includes('BALIKPAPAN') || locUpper.includes('PASIR') || locUpper.includes('PENAJAM')) return 'BLP'
    if (locUpper.includes('MEDAN') || locUpper.includes('DELI SERDANG') || locUpper.includes('TEBING TINGGI') || locUpper.includes('LABURA')) return 'TBT'
    if (locUpper.includes('PALEMBANG') || locUpper.includes('MUARA ENIM') || locUpper.includes('LAHAT') || locUpper.includes('BANYUASIN') || locUpper.includes('LAMPUNG')) return 'PLB'
    if (locUpper.includes('PEKANBARU') || locUpper.includes('DUMAI') || locUpper.includes('RIAU')) return 'PKB'
    if (locUpper.includes('SIDRAP') || locUpper.includes('MAKASSAR') || locUpper.includes('LUWU') || locUpper.includes('WAJO')) return 'SDP'
    if (locUpper.includes('SURABAYA') || locUpper.includes('GRESIK') || locUpper.includes('JEMBER')) return 'SBY'
    if (locUpper.includes('SEMARANG') || locUpper.includes('DEMAK') || locUpper.includes('KUDUS') || locUpper.includes('SOLO')) return 'SMG'
    if (normCurBranch) return normCurBranch
  }

  // 1. Dari kolom cabang/plant di baris data
  if (normRaw) return normRaw

  // 2. Dari Master Unit jika unit sudah terdaftar
  const existingUnit = dbUnits.find((u) => u.serial.trim().toUpperCase() === serial.trim().toUpperCase())
  if (existingUnit?.branch) {
    const b = normalizeBranchCode(existingUnit.branch)
    if (b) return b
  }

  // 3. Dari Master Customer jika customer sudah terdaftar
  const existingCust = dbCustomers.find((c) => c.name.trim().toLowerCase() === customerName.trim().toLowerCase())
  if (existingCust) {
    const b = getCustomerBranch(existingCust, dbUnits.filter((u) => u.customerId === existingCust.id), normCurBranch || 'PLB')
    if (b) return b
  }

  // 4. Jika user sedang aktif di cabang tertentu (non-HO), prioritaskan cabang aktif tersebut!
  if (normCurBranch) {
    return normCurBranch
  }

  // 5. Dari deteksi lokasi geografis aktual customer/unit
  if (location) {
    const b = getCustomerBranch({ name: customerName, location }, undefined, normCurBranch || 'PLB')
    if (b) return b
  }

  // 6. Default fallback aman
  return 'PLB'
}


interface ColumnMapping {
  serial: string
  model: string
  customer: string
  customerContact: string
  customerPhone: string
  job: string
  planDate: string
  completionDate: string
  deliveryDate: string
  woStatus: string
  hm: string
  mechanic: string
  branch: string
  address: string
}

const FIELD_LABELS: Record<keyof ColumnMapping, { label: string; icon: string; required?: boolean }> = {
  serial: { label: 'Serial Number (SN)', icon: '🔢', required: true },
  model: { label: 'Model / Tipe Unit', icon: '🚜', required: true },
  customer: { label: 'Nama Customer', icon: '🏢', required: true },
  customerContact: { label: 'PIC Customer', icon: '👤' },
  customerPhone: { label: 'No HP Customer', icon: '📱' },
  branch: { label: 'Cabang', icon: '🏢' },
  job: { label: 'Jenis Servis / Job', icon: '🔧' },
  planDate: { label: 'Tanggal Plan Servis', icon: '📅' },
  completionDate: { label: 'Tanggal Selesai / Aktual', icon: '✅' },
  deliveryDate: { label: 'Tanggal Delivery', icon: '🚚' },
  woStatus: { label: 'Status WO / No WO', icon: '📋' },
  hm: { label: 'Hour Meter (HM)', icon: '⏱️' },
  mechanic: { label: 'PIC Mekanik', icon: '👨‍🔧' },
  address: { label: 'Alamat / Lokasi Site', icon: '📍' },
}

const ALIASES: Record<keyof ColumnMapping, string[]> = {
  serial: ['serial number', 'serial', 'sn', 's/n', 'no seri', 'nomor seri', 'equipment', 'equip', 'no unit', 'asset', 'serial no', 'equipment number'],
  model: ['material', 'material description', 'description unit', 'unit description', 'deskripsi unit', 'model', 'model unit', 'unit model', 'tipe unit', 'tipe', 'type', 'product', 'item', 'unit'],
  customer: ['customer name', 'customer', 'pelanggan', 'nama cust', 'nama customer', 'nama pelanggan', 'sold-to party', 'sold to', 'client', 'perusahaan', 'name 1'],
  customerContact: ['pic customer', 'pic cust', 'nama pic customer', 'kontak customer', 'contact person', 'pic client', 'kontak cust', 'pic pelanggan', 'nama pic', 'nama contact person', 'pic perwakilan', 'sales employee', 'sales 1', 'sales 2'],
  customerPhone: ['no hp customer', 'no hp pic', 'hp customer', 'no wa customer', 'whatsapp customer', 'no whatsapp', 'no hp', 'handphone', 'telepon customer', 'phone customer', 'tel number', 'telephone', 'telepon', 'telp', 'phone', 'contact number'],
  branch: ['plant', 'cabang', 'branch', 'kode cabang', 'lokasi cabang', 'depo', 'site', 'lokasi plant'],
  address: ['address', 'alamat', 'street', 'street 2', 'street 3', 'lokasi', 'site', 'lokasi unit', 'site project', 'kota', 'kabupaten'],
  job: ['job', 'pending', 'pekerjaan', 'activity', 'servis', 'service', 'service type', 'order description', 'jenis servis', 'ps', 'fgc', 'pm', 'keterangan'],
  planDate: ['plan ps', 'plan date', 'tanggal plan', 'tgl plan', 'planned date', 'tanggal servis', 'jadwal', 'plan', 'target date', 'tgl servis', 'schedule date'],
  completionDate: ['completion date', 'actual date', 'tanggal aktual', 'tgl aktual', 'tanggal selesai', 'tgl selesai', 'completion', 'act date', 'actual completion', 'closed date'],
  deliveryDate: ['delivery date', 'tgl delivery', 'tanggal delivery', 'tgl kirim', 'good issue date', 'goods issue date', 'gi date', 'actual gi date', 'shipment start', 'last goods mov', 'last goods movement', 'invoice date', 'tgl faktur', 'delivery', 'kirim', 'fgc date'],
  woStatus: ['pending wo', 'wo status', 'order status', 'status wo', 'wo', 'no wo', 'order', 'notif', 'notification', 'work order', 'status wo ps1', 'status wo ps2', 'status wo ps3'],
  hm: ['hm', 'hour meter', 'hourmeter', 'running hours', 'jam kerja', 'hm saat ini', 'current hm'],
  mechanic: ['mechanic', 'mekanik', 'pic mekanik', 'teknisi', 'assigned to', 'teknisi lapangan'],
}

/** Helper untuk membersihkan serial number dari prefix umum seperti S/N:, SN:, Serial: */
function cleanSerial(val: unknown): string {
  if (!val && val !== 0) return ''
  let s = String(val).trim()
  s = s.replace(/^(s\/?n\s*[:#-]?\s*|serial\s*(no|number)?\s*[:#-]?\s*)/i, '').trim()
  return s.toUpperCase()
}

/** Helper parsing tanggal super-fleksibel:
 * Mendukung angka serial Excel (46218), teks angka ("46218"), objek Date,
 * format YYYY-MM-DD, DD-MM-YYYY, teks bulan Indonesia (13 Juli 2026, 13-Agu-2026) dan Inggris.
 */
function parseDateFlexible(val: unknown): string {
  if (!val && val !== 0) return ''
  if (val instanceof Date) {
    if (!isNaN(val.getTime())) {
      return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`
    }
    return ''
  }
  let numVal = typeof val === 'number' ? val : null
  if (typeof val === 'string') {
    const trimmed = val.trim()
    if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
      numVal = parseFloat(trimmed)
    }
  }
  if (numVal !== null && !isNaN(numVal) && numVal > 20000 && numVal < 80000) {
    const utcDays = Math.floor(numVal - 25569)
    const d = new Date(utcDays * 86400 * 1000)
    if (!isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    }
  }
  const s = String(val).trim()
  if (!s) return ''
  const ymd = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`
  }
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/)
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
  }
  const monthMap: Record<string, string> = {
    jan: '01', januari: '01', january: '01',
    feb: '02', februari: '02', february: '02',
    mar: '03', maret: '03', march: '03',
    apr: '04', april: '04',
    may: '05', mei: '05',
    jun: '06', juni: '06', june: '06',
    jul: '07', juli: '07', july: '07',
    aug: '08', agu: '08', agustus: '08', august: '08',
    sep: '09', september: '09',
    okt: '10', oct: '10', oktober: '10', october: '10',
    nov: '11', november: '11',
    des: '12', dec: '12', desember: '12', december: '12',
  }
  const textMatch = s.match(/^(\d{1,2})[\s./-]+([A-Za-z]+)[\s./-]+(\d{4})/)
  if (textMatch) {
    const day = textMatch[1].padStart(2, '0')
    const monStr = textMatch[2].toLowerCase()
    const year = textMatch[3]
    const mon = monthMap[monStr] || monthMap[monStr.substring(0, 3)]
    if (mon) {
      return `${year}-${mon}-${day}`
    }
  }
  return ''
}

/** Batasi dan amankan dimensi worksheet agar tidak membaca jutaan baris kosong (A1:C1048576) */
function clampWorksheetRange(ws: XLSX.WorkSheet | undefined, maxRows = 5000): void {
  if (!ws || !ws['!ref']) return
  try {
    let maxR = 0
    let maxC = 0
    for (const key of Object.keys(ws)) {
      if (key.charCodeAt(0) === 33) continue
      const cell = XLSX.utils.decode_cell(key)
      if (cell.r > maxR) maxR = cell.r
      if (cell.c > maxC) maxC = cell.c
    }
    const range = XLSX.utils.decode_range(ws['!ref'])
    range.s.r = 0
    range.s.c = 0
    range.e.r = Math.min(Math.max(maxR, 0), maxRows)
    range.e.c = Math.max(maxC, range.e.c)
    ws['!ref'] = XLSX.utils.encode_range(range)
  } catch {
    // Non-fatal jika perhitungan range gagal
  }
}

export function UploadDataView({
  onSwitchTab,
}: {
  onSwitchTab?: (tab: 'import' | 'customers' | 'mechanics' | 'matrix') => void
} = {}) {
  const { db } = useApp()
  const { canEdit, currentBranch, branchName, isSuperAdmin } = useAuth()
  const navigate = useNavigate()

  const [inputMode, setInputMode] = useState<'file' | 'text'>('file')
  const [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null)
  const [sheetNames, setSheetNames] = useState<string[]>([])
  const [activeSheet, setActiveSheet] = useState<string>('')
  const [fileName, setFileName] = useState<string>('')
  const [pastedText, setPastedText] = useState<string>('')
  const [detectedSpecialType, setDetectedSpecialType] = useState<'employee' | 'customer' | null>(null)

  // Raw data & Column mapping state
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([])
  const [sapItems, setSapItems] = useState<BulkImportItem[] | null>(null)
    const [availableColumns, setAvailableColumns] = useState<string[]>([])
    // Multi-sheet: data per sheet + pilihan sheet mana yang di-input
    const [sheetItems, setSheetItems] = useState<Record<string, BulkImportItem[]>>({})
    const [sheetSelections, setSheetSelections] = useState<Record<string, boolean>>({})
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({
    serial: '',
    model: '',
    customer: '',
    customerContact: '',
    customerPhone: '',
    job: '',
    planDate: '',
    completionDate: '',
    deliveryDate: '',
    woStatus: '',
    hm: '',
    mechanic: '',
    branch: '',
    address: '',
  })
  const [showMappingPanel, setShowMappingPanel] = useState<boolean>(false)

  const [previewSearch, setPreviewSearch] = useState<string>('')
    // Filter per kolom (multi-choice): pilih nilai mana yang di-input/di-hapus (branch, job, model, customer, status)
    const [colFilters, setColFilters] = useState<Record<string, string[]>>({})
  const [isParsing, setIsParsing] = useState<boolean>(false)
  const [isDragging, setIsDragging] = useState<boolean>(false)
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge')
  const [autoLinkParts, setAutoLinkParts] = useState<boolean>(true)
  // Default: import hanya data cabang aktif user (mis. PLB) meskipun file berisi semua cabang (HO).
  // Khusus Super Admin yang bisa menyalakannya untuk import penuh seluruh Indonesia.
  const [importAllBranches, setImportAllBranches] = useState<boolean>(false)

  // Confirmation modal & results
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false)
  // Modal lebar untuk filter & preview data setelah upload
  const [showFilterModal, setShowFilterModal] = useState<boolean>(false)
  const [importResult, setImportResult] = useState<{
    plansCount: number
    unitsCount: number
    customersCount: number
    partsCount: number
  } | null>(null)
  const [errorMsg, setErrorMsg] = useState<string>('')

  // Helper date parser
  const parseDateStr = (val: unknown): string => parseDateFlexible(val)

      // Label status untuk filter & tabel: default (bukan done/planned/in-progress) = Overdue
            const statusLabel = (s?: string): string => {
        if (s === 'done') return 'Done'
        if (s === 'planned') return 'Planned'
        if (s === 'in-progress') return 'In-Progress'
        return 'Overdue'
      }

      // Smart Auto-Detector for Column Headers (Fuzzy matching + Value Inspection)
  const autoDetectMapping = (columns: string[], sampleRows: Record<string, unknown>[]): ColumnMapping => {
    const mapping: ColumnMapping = {
      serial: '',
      model: '',
      customer: '',
      customerContact: '',
      customerPhone: '',
      branch: '',
      address: '',
      job: '',
      planDate: '',
      completionDate: '',
      deliveryDate: '',
      woStatus: '',
      hm: '',
      mechanic: '',
    }

    const usedCols = new Set<string>()

    // Phase 1: Match by Aliases
    for (const [field, aliases] of Object.entries(ALIASES) as [keyof ColumnMapping, string[]][]) {
      for (const alias of aliases) {
        const found = columns.find((col) => {
          if (usedCols.has(col)) return false
          const cNorm = col.toLowerCase().trim()
          // Hindari false positive: nomor dokumen Maintenance Plan / Standard PS / Plan Date bukan nama pekerjaan/job
          if (field === 'job' && (cNorm.includes('maintenance plan') || cNorm.includes('plan date') || cNorm.includes('standard'))) {
            return false
          }
          // Hindari false positive: kolom completion / aktual / selesai jangan terpilih sebagai planDate
          if (field === 'planDate' && (cNorm.includes('completion') || cNorm.includes('aktual') || cNorm.includes('selesai'))) {
            return false
          }
          if (alias.length <= 3) {
            return cNorm === alias || new RegExp(`\\b${alias}\\b`, 'i').test(cNorm)
          }
          return cNorm === alias || cNorm.includes(alias) || alias.includes(cNorm)
        })
        if (found) {
          mapping[field] = found
          usedCols.add(found)
          break
        }
      }
    }

    // Phase 2: Value-based fallback if critical fields remain unmapped
    if (!mapping.serial) {
      const serialCol = columns.find((col) => {
        if (usedCols.has(col)) return false
        return sampleRows.some((r) => {
          const val = String(r[col] || '').trim()
          return val.length >= 4 && /[A-Z0-9-]/i.test(val) && !val.includes(' ')
        })
      })
      if (serialCol) {
        mapping.serial = serialCol
        usedCols.add(serialCol)
      }
    }

    if (!mapping.customer) {
      const custCol = columns.find((col) => {
        if (usedCols.has(col)) return false
        return sampleRows.some((r) => {
          const val = String(r[col] || '').toUpperCase()
          return val.includes('PT') || val.includes('CV') || val.includes('TBK') || val.includes(' ')
        })
      })
      if (custCol) {
        mapping.customer = custCol
        usedCols.add(custCol)
      }
    }

    return mapping
  }

  // Parse raw rows using active column mapping
    const parsedItems = useMemo<BulkImportItem[]>(() => {
        // File SAP khusus / multi-sheet: gunakan data dari sheet yang DIPILIH user
        if (sapItems && sapItems.length > 0) {
          // Jika multi-sheet aktif, filter berdasarkan sheetSelections
          let baseList = sapItems
          if (Object.keys(sheetItems).length > 0) {
            const selected = Object.keys(sheetItems).filter((s) => sheetSelections[s])
            baseList = selected.flatMap((s) => sheetItems[s] || [])
          }
          if (!importAllBranches && currentBranch && currentBranch !== 'HO') {
            const curUpper = (normalizeBranchCode(currentBranch) || currentBranch).toUpperCase()
            return baseList.filter((it) => {
              const b = (normalizeBranchCode(it.branch) || it.branch || '').toUpperCase()
              return b === curUpper
            })
          }
          return baseList
        }
        if (rawRows.length === 0) return []
    const items: BulkImportItem[] = []
    const today = todayISO()

    for (const r of rawRows) {
      const serialCol = columnMapping.serial
      const serial = serialCol ? cleanSerial(r[serialCol]) : ''

      if (!serial || ['SERIAL', 'SERIAL NUMBER', 'SN', 'NULL', 'UNDEFINED', '-', 'TOTAL', 'GRAND TOTAL'].includes(serial) || serial.length < 3) continue

      const modelCol = columnMapping.model
      const rawModel = modelCol ? String(r[modelCol] ?? 'Unit').trim() : 'Unit'
      const model = cleanModel(rawModel) || rawModel || 'Unit'

      const custCol = columnMapping.customer
      const customerName = custCol ? String(r[custCol] ?? 'Customer Umum').trim() : 'Customer Umum'

      const jobCol = columnMapping.job
      const job = jobCol ? String(r[jobCol] ?? 'FGC').trim() || 'FGC' : 'FGC'

      const planCol = columnMapping.planDate
      const delCol = columnMapping.deliveryDate
      const compCol = columnMapping.completionDate
      const rawPlan = planCol ? r[planCol] : undefined
      const rawDel = delCol ? r[delCol] : undefined
      const rawComp = compCol ? r[compCol] : undefined

      const parsedPlan = parseDateStr(rawPlan)
      const parsedDel = parseDateStr(rawDel)
      const parsedComp = parseDateStr(rawComp)
      const deliveryDate = parsedDel || parsedPlan || today

      const woCol = columnMapping.woStatus
      const woStatus = woCol ? String(r[woCol] ?? '').trim() : ''
      const woUp = woStatus.toUpperCase()
      const isDone = woUp === 'TECO' || woUp === 'DONE' || woUp === 'COMPLETED' || !!parsedComp
      // Saat status done dan tanggal aktual completion tersedia, pakai tanggal aktual pengerjaan
      const planDate = (isDone && parsedComp) ? parsedComp : (parsedPlan || parsedDel || today)

      const branchCol = columnMapping.branch
      const rawBranch = branchCol ? String(r[branchCol] ?? '').trim() : ''

      const addrCol = columnMapping.address
      const rawAddr = addrCol ? String(r[addrCol] ?? '').trim() : ''

      // Prioritas Lokasi Aktual:
      // 1. Dari Master Customer yang tersimpan (asalkan bukan HO Jakarta)
      // 2. Dari Master Unit yang tersimpan (asalkan bukan HO Jakarta)
      // 3. Deteksi otomatis lokasi site aktual se-Indonesia (menolak alamat HO Jakarta)
      const branchNorm = normalizeBranchCode(rawBranch) || (rawBranch || '').toUpperCase().trim()
      const isNonPlb = branchNorm && branchNorm !== 'PLB'
      const isInvalidLoc = (loc?: string | null) => {
        if (!loc || HO_JAKARTA_REGEX.test(loc)) return true
        const up = loc.toUpperCase()
        if (isNonPlb && (SOUTH_SUMATRA_LOCATIONS.has(loc) || up.includes('PALEMBANG') || Array.from(SOUTH_SUMATRA_LOCATIONS).some((s) => s.toUpperCase() === up))) return true
        if (branchNorm === 'SDP' && NON_SULAWESI_LOCATIONS.has(up)) return true
        return false
      }

      const rawCust = db.customers.find((c) => c.name.trim().toLowerCase() === (customerName || '').trim().toLowerCase())
      const rawUnit = db.units.find((u) => u.serial.trim().toUpperCase() === serial.toUpperCase())
      let location = rawCust?.location && !isInvalidLoc(rawCust.location) ? simplifyLocation(rawCust.location, rawBranch, customerName) : undefined
      if (!location && rawUnit?.location && !isInvalidLoc(rawUnit.location)) {
        location = simplifyLocation(rawUnit.location, rawBranch, customerName)
      }
      if (!location || LONG_ADDRESS_REGEX.test(location) || location.length > 25 || isInvalidLoc(location)) {
        const detected = detectActualSiteLocation(customerName, rawBranch, rawAddr)
        location = detected.loc
      }

      // Deteksi cabang cerdas: tidak akan pernah 'Tanpa Cabang'
      const finalBranch = resolveItemBranch(rawBranch, serial, customerName, location, currentBranch, db.customers, db.units)

      // Multi-Cabang: jika bukan Super Admin (JKT), lewati data milik cabang lain
      if (!importAllBranches && currentBranch && currentBranch !== 'HO') {
        const curUpper = (normalizeBranchCode(currentBranch) || currentBranch).toUpperCase()
        const bUpper = (normalizeBranchCode(finalBranch) || finalBranch).toUpperCase()
        if (bUpper !== curUpper) {
          continue
        }
      }

      const hmCol = columnMapping.hm
      const hmVal = hmCol ? Number(r[hmCol]) || 0 : 0

      const mecCol = columnMapping.mechanic
      const mechanicName = mecCol ? String(r[mecCol] ?? '').trim() : ''

      items.push({
        serial,
        model: model || 'Unit',
        customerName: customerName || 'Customer Umum',
        branch: finalBranch,
        job: job || 'FGC',
        deliveryDate,
        planDate,
        woStatus: woStatus || undefined,
        status: isDone ? 'done' : 'planned',
        location: location || undefined,
        hm: hmVal,
        mechanicName: mechanicName || undefined,
      })
    }
    return items
  }, [rawRows, columnMapping, sapItems, sheetItems, sheetSelections, db.customers, db.units, currentBranch, isSuperAdmin, importAllBranches])

  // Setup sheet data
    const loadSheetData = (ws: XLSX.WorkSheet) => {
      clampWorksheetRange(ws)
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', blankrows: false })
      if (rows.length === 0) {
        setRawRows([])
        setAvailableColumns([])
        setErrorMsg('Sheet ini kosong atau tidak memiliki data baris.')
        return
      }

      // Extract all column keys
      const allKeys = new Set<string>()
      rows.slice(0, 10).forEach((r) => Object.keys(r).forEach((k) => allKeys.add(k)))
      const cols = Array.from(allKeys).filter((c) => c && !c.startsWith('__EMPTY'))

      setAvailableColumns(cols)
      setRawRows(rows)

      // Auto-detect mapping
      const detected = autoDetectMapping(cols, rows.slice(0, 5))
      setColumnMapping(detected)
      setErrorMsg('')
    }

    // Parse rows dengan mapping yang diberikan (dipakai multi-sheet autodetect)
    const parseRowsWithMapping = (rows: Record<string, unknown>[], mapping: ColumnMapping): BulkImportItem[] => {
      const items: BulkImportItem[] = []
      const today = todayISO()
      for (const r of rows) {
        const serialCol = mapping.serial
        const serial = serialCol ? cleanSerial(r[serialCol]) : ''
        if (!serial || ['SERIAL', 'SERIAL NUMBER', 'SN', 'NULL', 'UNDEFINED', '-', 'TOTAL', 'GRAND TOTAL'].includes(serial) || serial.length < 3) continue
        const modelCol = mapping.model
        const rawModel = modelCol ? String(r[modelCol] ?? 'Unit').trim() : 'Unit'
        const model = cleanModel(rawModel) || rawModel || 'Unit'
        const custCol = mapping.customer
        const customerName = custCol ? String(r[custCol] ?? 'Customer Umum').trim() : 'Customer Umum'
        const jobCol = mapping.job
        const job = jobCol ? String(r[jobCol] ?? 'FGC').trim() || 'FGC' : 'FGC'
        const planCol = mapping.planDate
        const delCol = mapping.deliveryDate
        const compCol = mapping.completionDate
        const rawPlan = planCol ? r[planCol] : undefined
        const rawDel = delCol ? r[delCol] : undefined
        const rawComp = compCol ? r[compCol] : undefined
        const parsedPlan = parseDateStr(rawPlan)
        const parsedDel = parseDateStr(rawDel)
        const parsedComp = parseDateStr(rawComp)
        const eqDeliv = getEquipmentDeliveryDate(serial)
        const eqWStart = getEquipmentWarrantyStart(serial)
        const eqWEnd = getEquipmentWarrantyEnd(serial)
        const deliveryDate = parsedDel || eqDeliv || parsedPlan || today
        const woCol = mapping.woStatus
        const woStatus = woCol ? String(r[woCol] ?? '').trim() : ''
        const branchCol = mapping.branch
        const rawBranch = branchCol ? String(r[branchCol] ?? '').trim() : ''

        const addrCol = mapping.address
        const rawAddr = addrCol ? String(r[addrCol] ?? '').trim() : ''

        // Prioritas Lokasi Aktual:
        // 1. Dari Master Customer yang tersimpan (asalkan bukan HO Jakarta)
        // 2. Dari Master Unit yang tersimpan (asalkan bukan HO Jakarta)
        // 3. Deteksi otomatis lokasi site aktual se-Indonesia (menolak alamat HO Jakarta)
        const branchNorm = normalizeBranchCode(rawBranch) || (rawBranch || '').toUpperCase().trim()
        const isNonPlb = branchNorm && branchNorm !== 'PLB'
        const isInvalidLoc = (loc?: string | null) => {
          if (!loc || HO_JAKARTA_REGEX.test(loc)) return true
          const up = loc.toUpperCase()
          if (isNonPlb && (SOUTH_SUMATRA_LOCATIONS.has(loc) || up.includes('PALEMBANG') || Array.from(SOUTH_SUMATRA_LOCATIONS).some((s) => s.toUpperCase() === up))) return true
          if (branchNorm === 'SDP' && NON_SULAWESI_LOCATIONS.has(up)) return true
          return false
        }

        const rawCust = db.customers.find((c) => c.name.trim().toLowerCase() === customerName.trim().toLowerCase())
        const rawUnit = db.units.find((u) => u.serial.trim().toUpperCase() === serial.toUpperCase())
        let location = rawCust?.location && !isInvalidLoc(rawCust.location) ? simplifyLocation(rawCust.location, rawBranch, customerName) : undefined
        if (!location && rawUnit?.location && !isInvalidLoc(rawUnit.location)) {
          location = simplifyLocation(rawUnit.location, rawBranch, customerName)
        }
        if (!location || LONG_ADDRESS_REGEX.test(location) || location.length > 25 || isInvalidLoc(location)) {
          const detected = detectActualSiteLocation(customerName, rawBranch, rawAddr)
          location = detected.loc
        }

        // Deteksi cabang cerdas: tidak akan pernah 'Tanpa Cabang'
        const finalBranch = resolveItemBranch(rawBranch, serial, customerName, location, currentBranch, db.customers, db.units)

        // Multi-Cabang: jika bukan Super Admin (JKT), lewati data milik cabang lain
        if (!importAllBranches && currentBranch && currentBranch !== 'HO') {
          const curUpper = (normalizeBranchCode(currentBranch) || currentBranch).toUpperCase()
          const bUpper = (normalizeBranchCode(finalBranch) || finalBranch).toUpperCase()
          if (bUpper !== curUpper) {
            continue
          }
        }

        const hmCol = mapping.hm
        const hmVal = hmCol ? Number(r[hmCol]) || 0 : 0
        const mecCol = mapping.mechanic
        const mechanicName = mecCol ? String(r[mecCol] ?? '').trim() : ''
        const picCol = mapping.customerContact
        const rawPic = picCol ? String(r[picCol] ?? '').trim() : ''
        const phoneCol = mapping.customerPhone
        const rawPhone = phoneCol ? String(r[phoneCol] ?? '').trim() : ''
        // Hitung status: done (TECO/completion), planned (overdue dihitung dinamis dari tanggal)
        let status: BulkImportItem['status']
        const woUp = woStatus.toUpperCase()
        if (woUp === 'TECO' || woUp === 'DONE' || woUp === 'COMPLETED' || parsedComp) {
          status = 'done'
        } else {
          status = 'planned'
        }
        // Tanggal rencana tetap parsedPlan || parsedDel || today. Completion date disimpan terpisah.
        const planDate = parsedPlan || parsedDel || (status === 'done' && parsedComp ? parsedComp : today)
        items.push({
          serial,
          model: model || 'Unit',
          customerName: customerName || 'Customer Umum',
          customerContact: rawPic || undefined,
          customerPhone: rawPhone || undefined,
          branch: finalBranch,
          job: job || 'FGC',
          deliveryDate,
          warrantyStartDate: eqWStart || undefined,
          warrantyEndDate: eqWEnd || undefined,
          planDate,
          completionDate: parsedComp || undefined,
          woStatus: woStatus || undefined,
          status,
          location: location || undefined,
          hm: hmVal,
          mechanicName: mechanicName || undefined,
        })
      }
      return items
    }

  // Deteksi apakah sebuah sheet adalah format Plan PS Rental (misal "PLAN PS Rental 2026")
  const isRentalPlanSheet = (ws: XLSX.WorkSheet, sheetName: string): boolean => {
    const sNameLower = sheetName.toLowerCase()
    if (
      sNameLower.includes('reason') ||
      sNameLower.includes('achiev') ||
      sNameLower.includes('summary') ||
      sNameLower.includes('ringkasan') ||
      sNameLower.includes('grafik') ||
      sNameLower.includes('chart') ||
      sNameLower.includes('pivot') ||
      sNameLower.includes('populasi') ||
      sNameLower.includes('olah data') ||
      sNameLower.includes('zrwos') ||
      sNameLower.includes('mtc user') ||
      sNameLower.includes('mtc otif')
    ) {
      return false
    }
    if (sNameLower.includes('rental') && sNameLower.includes('plan')) return true
    clampWorksheetRange(ws)
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: false })
    for (let r = 0; r < Math.min(25, aoa.length); r++) {
      const row = aoa[r]
      if (!row || !Array.isArray(row)) continue
      const rowStr = row.map((c) => String(c).toLowerCase().trim())
      const hasPlanPs = rowStr.some((c) => c === 'plan ps' || c.includes('plan ps'))
      const hasSerial = rowStr.some((c) => c === 's/n2' || c === 's/n' || c === 'sn' || c.includes('serial'))
      const hasModel = rowStr.some((c) => c === 'model' || c.includes('kode unit'))
      if (hasPlanPs && (hasSerial || hasModel)) return true
    }
    return false
  }

  // Zona tampilan dari lokasi asli (trip grouping), tanpa customer di suku kata
  const flatZone = (s: string): string => `${(s || '').trim().replace(/\s+/g, ' ').toUpperCase() || 'PALEMBANG'}`

  // Parser khusus sheet Plan PS Rental
  // Mendukung header dinamis (misal baris 13), customer "Rental", dan auto part BOM / Air Demineral
  const parseRentalPlanSheet = (ws: XLSX.WorkSheet): BulkImportItem[] => {
    clampWorksheetRange(ws)
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: false })
    const items: BulkImportItem[] = []
    const today = todayISO()

    const cell = (row: unknown[], idx: number): string => {
      if (idx < 0 || !row) return ''
      const v = row[idx]
      if (v === null || v === undefined || v === '') return ''
      return String(v).trim()
    }

    const cellDate = (row: unknown[], idx: number): string => {
      if (idx < 0 || !row) return ''
      return parseDateFlexible(row[idx])
    }

    let headerRow = -1
    let planPsIdx = -1
    let snIdx = -1
    let modelIdx = -1
    let cabangIdx = -1
    let typeUnitIdx = -1
    let unitIdx = -1
    let customerIdx = -1
    let lokasiIdx = -1
    let statusUnitIdx = -1
    let dateIdx = -1
    let partKitIdx = -1
    let woIdx = -1
    let tecoWoIdx = -1

    for (let r = 0; r < Math.min(25, aoa.length); r++) {
      const row = aoa[r]
      if (!row || !Array.isArray(row)) continue
      const strRow = row.map((c) => String(c).toLowerCase().trim())
      const pIdx = strRow.findIndex((c) => c === 'plan ps' || c.includes('plan ps'))
      const sIdx = strRow.findIndex((c) => c === 's/n2' || c === 's/n' || c === 'sn' || c.includes('serial'))
      if (pIdx >= 0 && (sIdx >= 0 || strRow.includes('kode unit'))) {
        headerRow = r
        planPsIdx = pIdx
        if (sIdx >= 0) snIdx = sIdx
        const findCol = (names: string[]) => strRow.findIndex((c) => names.some((n) => c === n || c.includes(n)))
        const findExact = (names: string[]) => strRow.findIndex((c) => names.some((n) => c === n))

        if (snIdx < 0) snIdx = findCol(['s/n2', 's/n', 'sn', 'serial'])
        cabangIdx = findCol(['cabang', 'branch', 'plant'])
        typeUnitIdx = findCol(['type unit', 'tipe unit', 'jenis unit'])
        unitIdx = findExact(['unit', 'kategori unit'])
        modelIdx = findCol(['model', 'model unit', 'unit model'])
        customerIdx = findCol(['customer', 'nama customer', 'pelanggan'])
        lokasiIdx = findCol(['lokasi', 'site', 'alamat'])
        statusUnitIdx = findCol(['status unit', 'status'])
        dateIdx = findCol(['plan date', 'tgl plan', 'tanggal plan', 'date'])
        partKitIdx = findCol(['part number 1x', 'part number', 'pn kit', 'kit'])
        woIdx = findCol(['no wo', 'wo', 'work order'])
        tecoWoIdx = findCol(['teco wo', 'teco', 'status wo'])
        break
      }
    }

    if (headerRow < 0) return items

    for (let r = headerRow + 1; r < aoa.length; r++) {
      const row = aoa[r]
      if (!row || !Array.isArray(row)) continue

      const serial = snIdx >= 0 ? cleanSerial(cell(row, snIdx)) : ''
      if (!serial || ['SERIAL', 'SN', 'TOTAL', 'GRAND TOTAL', 'NULL', 'UNDEFINED', '-'].includes(serial) || serial.length < 3) continue

      const rawModel = modelIdx >= 0 ? cell(row, modelIdx) : ''
      const model = cleanModel(rawModel) || rawModel || 'Unit'
      const unitSub = unitIdx >= 0 ? cell(row, unitIdx) : (typeUnitIdx >= 0 ? cell(row, typeUnitIdx) : '')
      const typeUnit = typeUnitIdx >= 0 ? cell(row, typeUnitIdx) : ''
      const rawBranch = cabangIdx >= 0 ? cell(row, cabangIdx) : ''
      const finalBranch = normalizeBranchCode(rawBranch) || resolveItemBranch(rawBranch, serial, 'Rental', undefined, currentBranch, db.customers, db.units)

      // AUTO-FILTER CABANG: file HO bisa berisi semua cabang. Untuk sheet rental
      // khusus Palembang, hanya data cabang PLB (Palembang) yang diproses.
      if (!isPalembangBranch(finalBranch)) continue

      // Multi-Cabang isolation
      if (!importAllBranches && currentBranch && currentBranch !== 'HO') {
        const curUpper = (normalizeBranchCode(currentBranch) || currentBranch).toUpperCase()
        const bUpper = (normalizeBranchCode(finalBranch) || finalBranch).toUpperCase()
        if (bUpper !== curUpper) continue
      }

      const rawJob = planPsIdx >= 0 ? cell(row, planPsIdx) : 'PM'
      const job = rawJob.trim() || 'PM'
      if (job.toLowerCase() === 'no plan') continue

      const planDate = (dateIdx >= 0 ? cellDate(row, dateIdx) : '') || today
      const endCustomer = customerIdx >= 0 ? cell(row, customerIdx) : ''
      const lokasi = lokasiIdx >= 0 ? cell(row, lokasiIdx) : ''
      const statusUnit = statusUnitIdx >= 0 ? cell(row, statusUnitIdx) : ''
      const kitPn = partKitIdx >= 0 ? cell(row, partKitIdx) : ''
      const wo = woIdx >= 0 ? cell(row, woIdx) : ''
      const teco = tecoWoIdx >= 0 ? cell(row, tecoWoIdx) : ''

      const isDone = teco.toUpperCase() === 'TECO' || teco.toUpperCase() === 'DONE'
      const parts = getRentalPartsForPlan({ job, model, unitSub, kitPn })

      const siteLocation = [lokasi, endCustomer].filter(Boolean).join(' - ')

      items.push({
        serial,
        model,
        customerName: 'Rental',
        customerContact: '',
        customerPhone: '',
        branch: finalBranch,
        job,
        deliveryDate: planDate,
        planDate,
        woStatus: wo || undefined,
        status: isDone ? 'done' : 'planned',
        location: siteLocation || undefined,
        // Zona rental dari lokasi asli (bukan hub) — Plan By Area akan mengelompokkan per lokasi/customer
        rentalAreaZone: `Zona ${flatZone(lokasi)}`,
        notes: `Unit: ${unitSub || typeUnit} | Status: ${statusUnit || 'RFU'} | Penyewa: ${endCustomer || 'Rental'}${kitPn && kitPn !== 'No Part' ? ` | Kit: ${kitPn}` : ''}`,
        skipMasterUnit: true,
        parts,
        partStatus: parts.length > 0 ? 'not-ready' : 'ready',
        // Simpan lokasi & customer asli untuk grouping trip "1 kali jalan"
        _rawLocation: lokasi,
        _rawCustomer: endCustomer,
      })
    }

    // Sebar tanggal plan rental sesuai aturan W4 & trip (idempoten, deterministik)
    const spread = spreadRentalDates(
      items
        .filter((it) => it.status !== 'done')
        .map((it) => ({
          serial: it.serial,
          customer: it._rawCustomer || '',
          location: (it._rawLocation || '').trim(),
          job: it.job || 'PM',
          planDate: it.planDate || today,
          branch: it.branch || 'PLB',
        })),
    )
    const dateBySn = new Map<string, string>()
    for (const s of spread) dateBySn.set(s.serial.toUpperCase(), s.planDate)
    for (const it of items) {
      const d = dateBySn.get(it.serial.toUpperCase())
      if (d && it.status !== 'done') it.planDate = d
    }

    return items
  }

  // Deteksi apakah sebuah sheet adalah format SAP Performance Monitoring
  const isSapMonitoringSheet = (ws: XLSX.WorkSheet, sheetName: string): boolean => {
    const sNameLower = sheetName.toLowerCase()
    // Abaikan sheet ringkasan/analisa/alasan pending/chart/pivot dsb.
    if (
      sNameLower.includes('reason') ||
      sNameLower.includes('achiev') ||
      sNameLower.includes('pending plan') ||
      sNameLower.includes('pending fgc') ||
      sNameLower.includes('summary') ||
      sNameLower.includes('ringkasan') ||
      sNameLower.includes('grafik') ||
      sNameLower.includes('chart') ||
      sNameLower.includes('pivot')
    ) {
      return false
    }
    if (sNameLower.includes('fgc_ps')) return true
    clampWorksheetRange(ws)
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: false })
    for (let r = 0; r < Math.min(25, aoa.length); r++) {
      const row = aoa[r]
      if (!row || !Array.isArray(row)) continue
      const rowStr = row.map((c) => String(c).toLowerCase().trim())
      const hasPs = rowStr.some((c) => c.includes('ps1 plan') || c.includes('ps 1 plan') || c.includes('plan ps 1') || c.includes('plan ps1') || c.includes('ps1 completion') || c.includes('ps 1 completion') || c.includes('actual ps1') || c.includes('standard ps') || c.includes('standar ps'))
      const hasSerial = rowStr.some((c) => c.includes('serial') || c === 'sn' || c === 'equipment')
      if (hasPs && hasSerial) return true
      if (rowStr.some((c) => c.includes('maintenance plan ps') || c.includes('standard ps') || c.includes('standar ps'))) return true
    }
    return false
  }

  // Parser khusus file SAP "PLB Performance Monitoring" (multi-PS: PS1, PS2, PS3, dst.)
  // Mendukung letak header dinamis (baik baris 0 maupun baris 13), serial genset (- / .),
  // dan menghasilkan nama job baku ('PS1', 'PS2', 'PS3').
  const parseSapSheet = (ws: XLSX.WorkSheet, allowAutoSchedule = false): BulkImportItem[] => {
    clampWorksheetRange(ws)
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: false })
    const items: BulkImportItem[] = []
    const today = todayISO()

    const cell = (row: unknown[], idx: number): string => {
      if (idx < 0 || !row) return ''
      const v = row[idx]
      if (v === null || v === undefined || v === '') return ''
      return String(v).trim()
    }
    const cellDate = (row: unknown[], idx: number): string => {
      if (idx < 0 || !row) return ''
      return parseDateFlexible(row[idx])
    }

    // Deteksi letak baris header secara dinamis (misal baris 0 pada EXPORT.XLSX atau baris 12 pada SAP klasik)
    let headerRow = -1
    let serialIdx = 24
    let equipIdx = -1
    let delivIdx = 5
    let giIdx = -1
    let shipStartIdx = -1
    let lastMovIdx = -1
    let invDateIdx = -1
    let wsIdx = 22
    let weIdx = 23
    let fgcIdx = -1
    let summFgcIdx = -1
    let custIdx = 9
    let matIdx = 19
    let mDescIdx = 17
    let matGroupIdx = -1
    let plantIdx = 15
    let routeIdx = -1
    let picIdx = 14
    let phoneIdx = 13
    let addrIndices: number[] = []

    let psConfigs = [
      { planIdx: 29, compIdx: 30, woIdx: 33, psNum: 1 },
      { planIdx: 36, compIdx: 37, woIdx: 40, psNum: 2 },
      { planIdx: 43, compIdx: 44, woIdx: 47, psNum: 3 },
    ]

    for (let r = 0; r < Math.min(25, aoa.length); r++) {
      const row = aoa[r]
      if (!row || !Array.isArray(row)) continue
      const strRow = row.map((c) => String(c).toLowerCase().trim())
      const sIdx = strRow.findIndex((c) => c === 'serial number' || c === 'serial' || c === 'sn' || c === 'equipment')
      if (sIdx >= 0 && strRow.some((c) => c.includes('customer') || c.includes('delivery') || c.includes('ps') || c.includes('material') || c.includes('plant') || c.includes('branch'))) {
        headerRow = r
        // Prioritaskan 'serial number', 'serial', 'sn' jika ada daripada 'equipment'
        const exactSerial = strRow.findIndex((c) => c === 'serial number' || c === 'serial' || c === 'sn' || c === 's/n')
        serialIdx = exactSerial >= 0 ? exactSerial : sIdx

        const findCol = (names: string[]) => strRow.findIndex((c) => names.some((n) => c === n || c.includes(n)))
        const findExactCol = (names: string[]) => strRow.findIndex((c) => names.some((n) => c === n))

        // Deteksi dinamis kolom alamat / site
        addrIndices = []
        strRow.forEach((c, idx) => {
          if (
            (c === 'address' || c === 'alamat' || c.includes('street') || c.includes('lokasi') || c.includes('site') || c.includes('kabupaten') || c.includes('kota')) &&
            !c.includes('ip') && !c.includes('email') && !c.includes('status')
          ) {
            addrIndices.push(idx)
          }
        })

        // PENTING: Prioritaskan pencocokan 'delivery date' agar tidak tertukar dengan nomor dokumen SAP 'delivery' (kolom 3)
        const exactDelivDate = findCol(['delivery date', 'tgl delivery', 'tanggal delivery', 'tgl kirim', 'tanggal kirim'])
        if (exactDelivDate >= 0) {
          delivIdx = exactDelivDate
        } else {
          const dIdx = strRow.findIndex((c) => (c === 'delivery' || c.includes('delivery')) && !c.includes('item') && !c.includes('status') && !c.includes('pica') && !c.includes('guidance'))
          if (dIdx >= 0) delivIdx = dIdx
        }

        giIdx = findCol(['good issue date', 'goods issue date', 'actual gi date', 'gi date', 'tgl gi'])
        shipStartIdx = findCol(['shipment start', 'shipping start', 'shipment date', 'tgl pengiriman'])
        lastMovIdx = findCol(['last goods mov', 'last goods movement', 'last movement date', 'last movement'])
        invDateIdx = findCol(['tanggal invoice', 'invoice date', 'tgl invoice', 'tgl faktur', 'faktur date'])
        equipIdx = findCol(['equipment', 'equip', 'no equipment', 'equipment no'])
        matGroupIdx = findCol(['material group', 'matgroup', 'mat group', 'kelompok material', 'grup material'])

        const cIdx = findCol(['customer name', 'customer', 'pelanggan'])
        if (cIdx >= 0) custIdx = cIdx
        const pIdx = findCol(['plant', 'cabang', 'branch', 'kode cabang', 'lokasi cabang'])
        if (pIdx >= 0) plantIdx = pIdx
        const rIdx = findCol(['shipment route', 'shipping route', 'route', 'rute pengiriman', 'rute'])
        if (rIdx >= 0) routeIdx = rIdx
        const picCol = findCol([
          'pic customer', 'pic cust', 'nama pic customer', 'kontak customer', 'contact person', 'pic client', 'kontak cust', 'pic pelanggan', 'sales employee', 'sales 1', 'sales 2',
        ])
        if (picCol >= 0) picIdx = picCol
        const phoneCol = findCol([
          'no hp customer', 'no hp pic', 'hp customer', 'no wa customer', 'no whatsapp customer', 'no whatsapp', 'telepon customer', 'tel number', 'telephone', 'telepon', 'telp', 'phone',
        ])
        if (phoneCol >= 0) phoneIdx = phoneCol
        const exactMat = findExactCol(['material', 'kode material'])
        if (exactMat >= 0) matIdx = exactMat
        const descCol = findCol(['material description', 'deskripsi unit', 'description unit', 'unit description', 'model unit', 'tipe unit', 'model'])
        if (descCol >= 0) mDescIdx = descCol

        const wStartCol = findCol(['equipment warranty start', 'warranty start', 'start warranty', 'awal warranty', 'mulai garansi'])
        if (wStartCol >= 0) wsIdx = wStartCol

        const wEndCol = findCol(['equipment warranty end', 'warranty end', 'akhir warranty', 'selesai garansi'])
        if (wEndCol >= 0) weIdx = wEndCol

        // FGC:
        // 1. Teks status 'fgc'
        const exactFgc = strRow.findIndex((c) => c === 'fgc')
        if (exactFgc >= 0) {
          fgcIdx = exactFgc
        }
        // 2. Summary/akumulasi 'summ fgc' atau 'summ dfg' (seperti di Copy of Performance Monitoring col 62)
        const summCol = strRow.findIndex((c) => c === 'summ fgc' || c === 'summ dfg' || c === 'summ delivery field guidance' || c === 'dfg')
        if (summCol >= 0) {
          summFgcIdx = summCol
        }
        // 3. Kolom delivery field guidance (seperti di EXPORTPS.XLSX col 21), abaikan kolom kendala (PICA / Reason)
        if (fgcIdx < 0) {
          const dfgCol = strRow.findIndex((c) =>
            (c === 'delivery field guidance' || c === 'field guidance' || c === 'fgc date' || c === 'tgl fgc' || c === 'commissioning' || c === 'comm date' || c === 'bast date' || c === 'tgl bast' || c === 'serah terima') &&
            !c.includes('pica') && !c.includes('reason') && !c.includes('alasan') && !c.includes('group')
          )
          if (dfgCol >= 0) {
            fgcIdx = dfgCol
          }
        }

        const p1Plan = findCol(['ps1 plan date', 'ps 1 plan date', 'plan ps 1', 'plan ps1 date'])
        const p1Comp = findCol(['ps1 completion date', 'ps 1 completion date', 'actual ps1 date', 'actual ps 1 date'])
        const p1Wo = findCol(['ps1 wo status', 'ps 1 wo status', 'status wo ps1', 'status wo ps 1'])
        const p2Plan = findCol(['ps2 plan date', 'ps 2 plan date', 'plan ps 2', 'plan ps2 date'])
        const p2Comp = findCol(['ps2 completion date', 'ps 2 completion date', 'actual ps2 date', 'actual ps 2 date'])
        const p2Wo = findCol(['ps2 wo status', 'ps 2 wo status', 'status wo ps2', 'status wo ps 2'])
        const p3Plan = findCol(['ps3 plan date', 'ps 3 plan date', 'plan ps 3', 'plan ps3 date'])
        const p3Comp = findCol(['ps3 completion date', 'ps 3 completion date', 'actual ps3 date', 'actual ps 3 date'])
        const p3Wo = findCol(['ps3 wo status', 'ps 3 wo status', 'status wo ps3', 'status wo ps 3'])

        if (p1Plan >= 0 || p2Plan >= 0 || p3Plan >= 0) {
          // Fallback hanya dipakai bila header tidak ketemu sama sekali.
          // Offset antar blok PS dihitung dari kolom PS1 yang berhasil dideteksi + 8 (Plan,HM,Actual,HM,NoWO,Status,PlanCost,ActCost).
          const base1 = p1Plan >= 0 ? p1Plan : 29
          const base2 = p2Plan >= 0 ? p2Plan : base1 + 8
          const base3 = p3Plan >= 0 ? p3Plan : base2 + 8
          psConfigs = [
            { planIdx: base1, compIdx: p1Comp >= 0 ? p1Comp : base1 + 2, woIdx: p1Wo >= 0 ? p1Wo : base1 + 4, psNum: 1 },
            { planIdx: base2, compIdx: p2Comp >= 0 ? p2Comp : base2 + 2, woIdx: p2Wo >= 0 ? p2Wo : base2 + 4, psNum: 2 },
            { planIdx: base3, compIdx: p3Comp >= 0 ? p3Comp : base3 + 2, woIdx: p3Wo >= 0 ? p3Wo : base3 + 4, psNum: 3 },
          ]
        }
        break
      }
    }

    const startRow = headerRow >= 0 ? headerRow + 1 : 13

    // Cache PIC & No HP per customer dari seluruh baris sheet ini
    const sheetCustContactMap = new Map<string, { pic?: string; phone?: string }>()
    if (picIdx >= 0 || phoneIdx >= 0) {
      for (let r = startRow; r < aoa.length; r++) {
        const row = aoa[r]
        if (!row || !Array.isArray(row)) continue
        const cName = cell(row, custIdx).trim().toUpperCase()
        if (!cName) continue
        const p = picIdx >= 0 ? cell(row, picIdx) : ''
        const ph = phoneIdx >= 0 ? cell(row, phoneIdx) : ''
        const cur = sheetCustContactMap.get(cName) || {}
        if (!cur.pic && p) cur.pic = p
        if (!cur.phone && ph) cur.phone = ph
        sheetCustContactMap.set(cName, cur)
      }
    }

    for (let r = startRow; r < aoa.length; r++) {
      const row = aoa[r]
      if (!row) continue
      let serial = cell(row, serialIdx)
      serial = cleanSerial(serial)
      if (!serial && equipIdx >= 0) {
        serial = cleanSerial(cell(row, equipIdx))
      }
      // Validasi serial: alfanumerik beserta karakter umum serial seperti -, ., /
      if (!serial || ['SERIAL', 'SERIAL NUMBER', 'SN', 'TOTAL', 'GRAND TOTAL', 'NULL', 'UNDEFINED', '-'].includes(serial) || serial.length < 3) continue

      const delivery = (delivIdx >= 0 ? cellDate(row, delivIdx) : '') ||
        (giIdx >= 0 ? cellDate(row, giIdx) : '') ||
        (shipStartIdx >= 0 ? cellDate(row, shipStartIdx) : '') ||
        (lastMovIdx >= 0 ? cellDate(row, lastMovIdx) : '') ||
        (invDateIdx >= 0 ? cellDate(row, invDateIdx) : '') ||
        (wsIdx >= 0 ? cellDate(row, wsIdx) : '') ||
        getEquipmentDeliveryDate(serial)

      const customerName = cell(row, custIdx) || 'Customer Umum'
      let rawBranch = (plantIdx >= 0 ? cell(row, plantIdx) : '').trim().toUpperCase()
      const shipmentRoute = (routeIdx >= 0 ? cell(row, routeIdx) : '').trim().toUpperCase()
      const rawAddr = addrIndices.length > 0
        ? addrIndices.map((idx) => cell(row, idx)).filter(Boolean).join(' ')
        : [cell(row, 10), cell(row, 11), cell(row, 12)].filter(Boolean).join(' ')
      const upperAddr = rawAddr.toUpperCase()
      const upperCust = customerName.toUpperCase()
      const isExportOrHoniara = upperCust.includes('NEW BRITAIN') || upperAddr.includes('HONIARA') || upperAddr.includes('SOLOMON')

      // Jika plant JKT atau kosong, cek apakah rute tujuan atau site fisik mengarah ke cabang daerah lain
      if (rawBranch === 'JKT' || !rawBranch) {
        let routedBranch = ''
        if (!isExportOrHoniara) {
          if (shipmentRoute.startsWith('JKT') || shipmentRoute.startsWith('JAK')) {
            if (shipmentRoute.includes('SPT') || shipmentRoute.endsWith('SPT')) routedBranch = 'SPT'
            else if (shipmentRoute.includes('TBT') || shipmentRoute.endsWith('TBT') || shipmentRoute.endsWith('MDN')) routedBranch = 'TBT'
            else if (shipmentRoute.includes('PLB') || shipmentRoute.endsWith('PLB')) routedBranch = 'PLB'
            else if (shipmentRoute.includes('SBY') || shipmentRoute.endsWith('SBY')) routedBranch = 'SBY'
            else if (shipmentRoute.includes('SMG') || shipmentRoute.endsWith('SMG')) routedBranch = 'SMG'
            else if (shipmentRoute.includes('BJM') || shipmentRoute.endsWith('BJM')) routedBranch = 'BJM'
            else if (shipmentRoute.includes('PKB') || shipmentRoute.endsWith('PKB') || shipmentRoute.endsWith('PDG')) routedBranch = 'PKB'
            else if (shipmentRoute.includes('SMD') || shipmentRoute.endsWith('SMD') || shipmentRoute.endsWith('TJR')) routedBranch = 'SMD'
            else if (shipmentRoute.includes('BLP') || shipmentRoute.endsWith('BLP')) routedBranch = 'BLP'
            else if (shipmentRoute.includes('SDP') || shipmentRoute.endsWith('SDP') || shipmentRoute.endsWith('MKS')) routedBranch = 'SDP'
            else if (shipmentRoute.includes('FRP') || shipmentRoute.endsWith('FRP') || shipmentRoute.endsWith('TIM')) routedBranch = 'FRP'
          } else if (shipmentRoute === 'CBPTJR') {
            routedBranch = 'SMD'
          }

          // Cek alamat site fisik jika rute belum mengarahkan ke cabang lain
          if (!routedBranch) {
            if (upperAddr.includes('SAMARINDA') || upperAddr.includes('KUTAI') || upperAddr.includes('SANGATTA') || upperAddr.includes('BERAU')) routedBranch = 'SMD'
            else if (upperAddr.includes('BANJARMASIN') || upperAddr.includes('BANJARBARU') || upperAddr.includes('TABALONG')) routedBranch = 'BJM'
            else if (upperAddr.includes('BALIKPAPAN') || upperAddr.includes('PASIR') || upperAddr.includes('PENAJAM')) routedBranch = 'BLP'
            else if (upperAddr.includes('MEDAN') || upperAddr.includes('DELI SERDANG') || upperAddr.includes('TEBING TINGGI') || upperAddr.includes('LABURA')) routedBranch = 'TBT'
            else if (upperAddr.includes('PALEMBANG') || upperAddr.includes('MUARA ENIM') || upperAddr.includes('LAHAT') || upperAddr.includes('BANYUASIN') || upperAddr.includes('LAMPUNG')) routedBranch = 'PLB'
            else if (upperAddr.includes('PEKANBARU') || upperAddr.includes('DUMAI') || upperAddr.includes('RIAU')) routedBranch = 'PKB'
            else if (upperAddr.includes('SIDRAP') || upperAddr.includes('MAKASSAR') || upperAddr.includes('LUWU') || upperAddr.includes('WAJO')) routedBranch = 'SDP'
            else if (upperAddr.includes('SURABAYA') || upperAddr.includes('GRESIK') || upperAddr.includes('JEMBER')) routedBranch = 'SBY'
            else if (upperAddr.includes('SEMARANG') || upperAddr.includes('DEMAK') || upperAddr.includes('KUDUS') || upperAddr.includes('SOLO')) routedBranch = 'SMG'
          }
        }

        if (routedBranch) {
          rawBranch = routedBranch
        } else if (!rawBranch) {
          rawBranch = 'JKT'
        }
      } else if (!rawBranch && shipmentRoute) {
        if (shipmentRoute.includes('SDP') || shipmentRoute.includes('SIDRAP')) rawBranch = 'SDP'
        else if (shipmentRoute.includes('PLB') || shipmentRoute.includes('PALEMBANG')) rawBranch = 'PLB'
        else if (shipmentRoute.includes('PKB') || shipmentRoute.includes('PEKANBARU')) rawBranch = 'PKB'
        else if (shipmentRoute.includes('SMG') || shipmentRoute.includes('SEMARANG')) rawBranch = 'SMG'
        else if (shipmentRoute.includes('SUB') || shipmentRoute.includes('SBY') || shipmentRoute.includes('SURABAYA')) rawBranch = 'SUB'
        else if (shipmentRoute.includes('BPN') || shipmentRoute.includes('BALIKPAPAN')) rawBranch = 'BPN'
        else if (shipmentRoute.includes('MKS') || shipmentRoute.includes('MAKASSAR')) rawBranch = 'MKS'
        else if (shipmentRoute.includes('BJM') || shipmentRoute.includes('BANJARMASIN')) rawBranch = 'BJM'
        else if (shipmentRoute.includes('SPT') || shipmentRoute.includes('SAMPIT')) rawBranch = 'SPT'
      }

      const rawCust = db.customers.find((c) => c.name.trim().toLowerCase() === customerName.trim().toLowerCase())
      const rawUnit = db.units.find((u) => u.serial.trim().toUpperCase() === serial.toUpperCase())

      const rawMat = matIdx >= 0 ? cell(row, matIdx) : ''
      const rawDesc = mDescIdx >= 0 ? cell(row, mDescIdx) : ''
      const rawMatGroup = matGroupIdx >= 0 ? cell(row, matGroupIdx) : ''
      // OPT (autolube/optical equipment) dan IMPTRAC tidak memiliki service berkala.
      // Abaikan seluruh baris sebelum membuat FGC/PS atau auto-schedule.
      if (['OPT', 'IMPTRAC'].includes(rawMatGroup.trim().toUpperCase())) {
        continue
      }
      const model = cleanModel(rawMat) || cleanModel(rawDesc) || cleanModel(rawMatGroup) || cleanModel(cell(row, 19)) || cleanModel(cell(row, 17)) || rawUnit?.model || 'Unit'

      // Lokasi: jika customer di db.customers sudah ada dan valid (bukan HO Jakarta jika di luar JKT), gunakan.
      const branchNorm = normalizeBranchCode(rawBranch) || (rawBranch || '').toUpperCase().trim()
      const isNonPlb = branchNorm && branchNorm !== 'PLB'
      const isInvalidLoc = (loc?: string | null) => {
        if (!loc) return true
        if (branchNorm !== 'JKT' && HO_JAKARTA_REGEX.test(loc)) return true
        const up = loc.toUpperCase()
        if (isNonPlb && (SOUTH_SUMATRA_LOCATIONS.has(loc) || up.includes('PALEMBANG') || Array.from(SOUTH_SUMATRA_LOCATIONS).some((s) => s.toUpperCase() === up))) return true
        if (branchNorm === 'SDP' && NON_SULAWESI_LOCATIONS.has(up)) return true
        return false
      }

      let location = isExportOrHoniara ? 'Honiara, Solomon Islands' : rawCust?.location && !isInvalidLoc(rawCust.location) ? simplifyLocation(rawCust.location, rawBranch, customerName) : undefined
      if (!location && rawUnit?.location && !isInvalidLoc(rawUnit.location)) {
        location = simplifyLocation(rawUnit.location, rawBranch, customerName)
      }
      if (!location || LONG_ADDRESS_REGEX.test(location) || location.length > 25 || isInvalidLoc(location)) {
        const detected = detectActualSiteLocation(customerName, rawBranch, rawAddr)
        location = isExportOrHoniara ? 'Honiara, Solomon Islands' : detected.loc
      }

      // Deteksi cabang cerdas: tidak akan pernah 'Tanpa Cabang'
      const finalBranch = resolveItemBranch(rawBranch, serial, customerName, location, currentBranch, db.customers, db.units)

      // Multi-Cabang Isolation: jika bukan Super Admin (JKT), saring hanya unit untuk cabang aktif
      if (!importAllBranches && currentBranch && currentBranch !== 'HO') {
        const curUpper = (normalizeBranchCode(currentBranch) || currentBranch).toUpperCase()
        const bUpper = (normalizeBranchCode(finalBranch) || finalBranch).toUpperCase()
        if (bUpper !== curUpper) {
          continue
        }
      }

      const warrantyStartDate = (wsIdx >= 0 ? cellDate(row, wsIdx) : '') || getEquipmentWarrantyStart(serial) || rawUnit?.warrantyStartDate || delivery
      let warrantyEndDate = (weIdx >= 0 ? cellDate(row, weIdx) : '') || getEquipmentWarrantyEnd(serial) || rawUnit?.warrantyEndDate
      // Estimasi masa garansi standar 1 tahun jika belum tercantum
      if (!warrantyEndDate && (delivery || warrantyStartDate)) {
        warrantyEndDate = addMonths(delivery || warrantyStartDate, 12)
      }
      const cachedContact = sheetCustContactMap.get(customerName.trim().toUpperCase())
      const customerContact = (picIdx >= 0 ? cell(row, picIdx) : '') || cachedContact?.pic || undefined
      const customerPhone = (phoneIdx >= 0 ? cell(row, phoneIdx) : '') || cachedContact?.phone || undefined

      // Cek FGC (Field Guidance & Commissioning)
      let isFgcDone = false
      let fgcDate = delivery || warrantyStartDate || today
      const hasFgcCol = (fgcIdx >= 0 || summFgcIdx >= 0)

      // A. Cek kolom akumulasi / summary (Summ FGC / Summ DFG)
      if (summFgcIdx >= 0) {
        const sVal = cell(row, summFgcIdx).trim()
        if (sVal === '1' || sVal.toUpperCase() === 'DONE' || sVal.toUpperCase() === 'TECO' || sVal.toUpperCase() === 'FGC') {
          isFgcDone = true
        }
      }

      // B. Cek kolom FGC / Delivery Field Guidance
      if (fgcIdx >= 0) {
        const fgcVal = cell(row, fgcIdx).trim()
        const fgcUp = fgcVal.toUpperCase()
        if (fgcUp === 'FGC' || fgcUp === 'DONE' || fgcUp === 'TECO' || fgcUp === '1' || fgcUp === 'V' || fgcUp === 'TRUE' || fgcUp === 'YA') {
          isFgcDone = true
        } else {
          // Tanggal serial Excel atau teks tanggal pada Delivery Field Guidance (misal EXPORTPS.XLSX col 21)
          const parsedFgcDate = cellDate(row, fgcIdx)
          if (parsedFgcDate) {
            isFgcDone = true
            fgcDate = parsedFgcDate
          }
        }
      }

      let ps1Item: BulkImportItem | undefined
      let ps2Item: BulkImportItem | undefined
      let ps3Item: BulkImportItem | undefined
      const rowPsItems: BulkImportItem[] = []

      for (const { planIdx, compIdx, woIdx, psNum } of psConfigs) {
        const rawPlanDate = cellDate(row, planIdx)
        const completion = cellDate(row, compIdx)
        if (!rawPlanDate && !completion) continue
        const woStatus = cell(row, woIdx)

        let status: BulkImportItem['status']
        const woUp = woStatus.toUpperCase()
        if (woUp === 'TECO' || woUp === 'DONE' || woUp === 'COMPLETED' || completion) {
          status = 'done'
        } else {
          status = 'planned'
        }

        // Tanggal rencana adalah rawPlanDate. Completion date disimpan terpisah sebagai tanggal aktual selesai.
        const planDate = rawPlanDate || completion

        const item: BulkImportItem = {
                  serial,
                  model,
                  customerName,
                  customerContact: customerContact || undefined,
                  customerPhone: customerPhone || undefined,
                  branch: finalBranch,
                  job: `PS${psNum}`,
                  deliveryDate: delivery || undefined,
                  warrantyStartDate: warrantyStartDate || undefined,
                  warrantyEndDate: warrantyEndDate || undefined,
                  planDate,
                  sapPlanDate: rawPlanDate || undefined,
                  completionDate: completion || undefined,
                  woStatus: woStatus || undefined,
                  status,
                  location,
                  fromSapImport: true,
                }
        rowPsItems.push(item)
        if (psNum === 1) ps1Item = item
        if (psNum === 2) ps2Item = item
        if (psNum === 3) ps3Item = item
      }

      // MITIGASI: Jika TIDAK ADA kolom FGC di sheet sama sekali:
      // Jika PS1 sudah selesai (done), maka FGC pasti sudah selesai di waktu delivery.
      if (!hasFgcCol && ps1Item && ps1Item.status === 'done') {
        isFgcDone = true
        fgcDate = delivery || warrantyStartDate || today
      }

      // Cek FGC (Field Guidance & Commissioning):
      // 1. Jika FGC selesai -> buat item FGC (status: 'done')
      // 2. Jika FGC belum selesai dan PS1 belum selesai (atau belum ada PS sama sekali):
      //    Unit baru delivered yang belum FGC adalah unit PENDING FGC (status: 'planned')!
      //    Ini memastikan seluruh unit delivered (misal KBUMAEDRHT8BA0816) selalu terdaftar di sistem.
      if (isFgcDone) {
        items.push({
          serial,
          model,
          customerName,
          customerContact: customerContact || undefined,
          customerPhone: customerPhone || undefined,
          branch: finalBranch,
          job: 'FGC',
          deliveryDate: delivery || undefined,
          warrantyStartDate: warrantyStartDate || undefined,
          warrantyEndDate: warrantyEndDate || undefined,
          planDate: fgcDate,
          sapPlanDate: fgcDate,
          woStatus: 'DONE',
          status: 'done',
          location,
          fromSapImport: true,
        })
      } else if (!ps1Item || ps1Item.status !== 'done') {
        const isPastDelivery = Boolean(delivery && delivery < today)
        items.push({
          serial,
          model,
          customerName,
          customerContact: customerContact || undefined,
          customerPhone: customerPhone || undefined,
          branch: finalBranch,
          job: 'FGC',
          deliveryDate: delivery || undefined,
          warrantyStartDate: warrantyStartDate || undefined,
          warrantyEndDate: warrantyEndDate || undefined,
          planDate: delivery || warrantyStartDate || today,
          status: isPastDelivery ? 'done' : 'planned',
          woStatus: isPastDelivery ? 'DONE' : undefined,
          location,
          fromSapImport: true,
        })
      }

      // Masukkan item PS
      items.push(...rowPsItems)

      // Auto-schedule missing warranty maintenance plans (PS1, PS2, PS3) for units within warranty
            // Memastikan unit baru yang belum dibuatkan maintenance plan di SAP (misal KBUMAEDRHT8BA0816)
            // langsung memiliki estimasi jadwal servis 1 tahun lengkap.
            // LEWATI auto-schedule untuk data dari SAP monitoring — file SAP adalah sumber data aktual,
            // kolom kosong berarti belum ada jadwal, bukan perintah membuat jadwal baru.
            const eighteenMonthsAgo = addMonths(today, -18)
            const isUnitWarrantyExpired = Boolean(warrantyEndDate && warrantyEndDate < today)

            if (!isUnitWarrantyExpired || (delivery && delivery >= eighteenMonthsAgo)) {
                          // 1. Jika PS1 belum ada dalam file tapi unit sudah delivered / garansi berjalan
                          if (!ps1Item && (delivery || warrantyStartDate)) {
                            // Jangan auto-schedule untuk data SAP — file SAP adalah sumber data aktual
                            if (allowAutoSchedule) {
                              const ps1Date = addMonths(delivery || warrantyStartDate, 1)
                              ps1Item = {
                                serial,
                                model,
                                customerName,
                                customerContact: customerContact || undefined,
                                customerPhone: customerPhone || undefined,
                                branch: finalBranch,
                                job: 'PS1',
                                deliveryDate: delivery || undefined,
                                warrantyStartDate: warrantyStartDate || undefined,
                                warrantyEndDate: warrantyEndDate || undefined,
                                planDate: ps1Date,
                                status: 'planned',
                                location,
                              }
                              items.push(ps1Item)
                            }
                          }

                          // 2. Jika PS2 belum ada dalam file
                          if (!ps2Item && ps1Item) {
                            // Jangan auto-schedule untuk data SAP
                            if (allowAutoSchedule) {
                              let ps2Date = addMonths(ps1Item.planDate, 3)
                              if (warrantyEndDate && ps2Date > warrantyEndDate) {
                                ps2Date = warrantyEndDate
                              }
                              if (ps2Date >= eighteenMonthsAgo) {
                                ps2Item = {
                                  serial,
                                  model,
                                  customerName,
                                  customerContact: customerContact || undefined,
                                  customerPhone: customerPhone || undefined,
                                  branch: finalBranch,
                                  job: 'PS2',
                                  deliveryDate: delivery || undefined,
                                  warrantyStartDate: warrantyStartDate || undefined,
                                  warrantyEndDate: warrantyEndDate || undefined,
                                  planDate: ps2Date,
                                  status: 'planned',
                                  location,
                                }
                                items.push(ps2Item)
                              }
                            }
                          }

                          // 3. Jika PS3 belum ada dalam file
                          if (!ps3Item && ps2Item) {
                            // Jangan auto-schedule untuk data SAP
                            if (allowAutoSchedule) {
                              let ps3Date = addMonths(ps2Item.planDate, 6)
                              if (warrantyEndDate && ps3Date > warrantyEndDate) {
                                ps3Date = warrantyEndDate
                              }
                              if (ps3Date >= eighteenMonthsAgo && (!warrantyEndDate || ps2Item.planDate <= warrantyEndDate)) {
                                ps3Item = {
                                  serial,
                                  model,
                                  customerName,
                                  customerContact: customerContact || undefined,
                                  customerPhone: customerPhone || undefined,
                                  branch: finalBranch,
                                  job: 'PS3',
                                  deliveryDate: delivery || undefined,
                                  warrantyStartDate: warrantyStartDate || undefined,
                                  warrantyEndDate: warrantyEndDate || undefined,
                                  planDate: ps3Date,
                                  status: 'planned',
                                  location,
                                }
                                items.push(ps3Item)
                  }
                }
              }
            }
    }

    // Anti-duplikasi di dalam satu sheet (misal baris invoice ganda untuk serial yang sama)
    const seenJobKey = new Set<string>()
    const dedupedItems: BulkImportItem[] = []
    for (const item of items) {
      const key = `${item.serial}_${item.job}`
      if (seenJobKey.has(key)) continue
      seenJobKey.add(key)
      dedupedItems.push(item)
    }
    return dedupedItems
  }

  // Handle uploaded binary file
  const processFile = async (file: File) => {
    if (file.name && !file.name.match(/\.(xlsx|xls|csv|tsv|txt)$/i)) {
      setErrorMsg('Format file tidak didukung. Harap pilih file Excel (.xlsx, .xls) atau teks (.csv, .tsv, .txt).')
      return
    }
    setIsParsing(true)
    setErrorMsg('')
    setImportResult(null)
    setFileName(file.name)

    try {
      const buffer = await file.arrayBuffer()
      const wb = XLSX.read(buffer, { type: 'array' })
      setWorkbook(wb)
      setSheetNames(wb.SheetNames)

      // MULTI-SHEET AUTODETECT: scan semua sheet, deteksi mana yang relevan (punya data plan service),
      // gabungkan data dari semua sheet relevan, dan tampilkan pilihan sheet untuk user.
      const perSheet: Record<string, BulkImportItem[]> = {}
      const selections: Record<string, boolean> = {}
      let totalItems = 0

      for (const s of wb.SheetNames) {
        const ws = wb.Sheets[s]
        if (!ws) continue
        const lower = s.toLowerCase()

        // Sheet SAP 'FGC_PS' atau file export SAP monitoring → parser khusus SAP
        if (isSapMonitoringSheet(ws, lower)) {
          const items = parseSapSheet(ws)
          if (items.length > 0) {
            perSheet[s] = items
            selections[s] = true
            totalItems += items.length
          }
          continue
        }

        // Sheet Rental Plan PS → parser khusus rental
        if (isRentalPlanSheet(ws, s)) {
          const items = parseRentalPlanSheet(ws)
          if (items.length > 0) {
            perSheet[s] = items
            selections[s] = true
            totalItems += items.length
          }
          continue
        }

        // Sheet lain → cek apakah relevan (punya kolom serial + model + customer)
        clampWorksheetRange(ws)
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', blankrows: false })
        if (rows.length === 0) continue
        const allKeys = new Set<string>()
        rows.slice(0, 10).forEach((r) => Object.keys(r).forEach((k) => allKeys.add(k)))
        const cols = Array.from(allKeys).filter((c) => c && !c.startsWith('__EMPTY'))
        const detected = autoDetectMapping(cols, rows.slice(0, 5))
        // Relevan jika kolom serial + model + customer terdeteksi (bukan hanya serial — hindari sheet summary)
        if (detected.serial && detected.model && detected.customer) {
          const items = parseRowsWithMapping(rows, detected)
          if (items.length > 0) {
            perSheet[s] = items
            selections[s] = true
            totalItems += items.length
          }
        } else {
          // Deteksi apakah file ini berisi kolom data karyawan
          const lowerCols = cols.map((c) => c.toLowerCase().replace(/[^a-z0-9]/g, ''))
          const hasEmployeeKeyword = lowerCols.some((c) => ['namakaryawan', 'namamekanik', 'employee', 'karyawan', 'mekanik', 'bagian', 'jabatan'].some((k) => c.includes(k)))
          const hasSerialKeyword = lowerCols.some((c) => ['serial', 'sn', 'equipment', 'chassis'].some((k) => c.includes(k)))
          if (hasEmployeeKeyword && !hasSerialKeyword) {
            setDetectedSpecialType('employee')
          }
        }
      }

      // Jika ada sheet relevan → tampilkan multi-sheet
      if (Object.keys(perSheet).length > 0) {
        const sheetKeys = Object.keys(perSheet)
        // PERLINDUNGAN ANTI-DUPLIKASI: Jika sheet utama FGC_PS (data komprehensif 2020 s/d 2026) ada,
        // jangan centang sheet 'Pending' secara default, karena sheet Pending adalah subset dari FGC_PS.
        const hasMasterSheet = sheetKeys.some((s) => s.toLowerCase().includes('fgc_ps') || s.toLowerCase().includes('2020sd2026'))
        if (hasMasterSheet) {
          for (const s of sheetKeys) {
            if (s.toLowerCase().includes('pending')) {
              selections[s] = false
            }
          }
        }
        // Smart default: jika ada sheet rental, HANYA sheet rental yang terseleksi.
        // Sheet lain (mis. "Olah Data", "ZRWOS") sering berisi semua cabang & tanpa
        // kolom cabang yang andal, sehingga tanpa ini file HO langsung meledak jadi
        // ribuan plan lintas cabang. Sheet lain tetap tersedia via checkbox.
        if (!importAllBranches) {
          const hasRentalSheet = sheetKeys.some((s) => s.toLowerCase().includes('rental'))
          if (hasRentalSheet) {
            for (const s of sheetKeys) {
              if (!s.toLowerCase().includes('rental')) selections[s] = false
            }
          }
        }
        setSheetItems(perSheet)
        setSheetSelections(selections)
        // Gabungkan data dari sheet yang terpilih untuk preview & import
        const selected = Object.keys(perSheet).filter((s) => selections[s])
        const all = (selected.length > 0 ? selected : sheetKeys).flatMap((s) => perSheet[s] || [])
        setSapItems(all)
        setActiveSheet(selected[0] || sheetKeys[0])
        setErrorMsg('')
        setIsParsing(false)
        // Buka modal lebar untuk filter & preview data
        setShowFilterModal(true)
        return
      }

            // Fallback: sheet pertama (tidak ada sheet relevan terdeteksi)
            const prefSheet = wb.SheetNames[0]
            setActiveSheet(prefSheet)
            loadSheetData(wb.Sheets[prefSheet])
          } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        setErrorMsg('Gagal membaca file Excel/CSV: ' + msg)
      } finally {
        setIsParsing(false)
      }
    }

  // Handle Sheet Switch
  const handleSheetChange = (sheetName: string) => {
    setActiveSheet(sheetName)
    if (!workbook) return
    const ws = workbook.Sheets[sheetName]
    if (ws) loadSheetData(ws)
  }

  // Handle Pasted Text Parsing
  const processPastedText = () => {
    if (!pastedText.trim()) {
      setErrorMsg('Silakan tempel teks tabel terlebih dahulu.')
      return
    }
    setIsParsing(true)
    setErrorMsg('')
    setImportResult(null)
    try {
      const wb = XLSX.read(pastedText, { type: 'string' })
      const sheetName = wb.SheetNames[0]
      const ws = wb.Sheets[sheetName]
      setWorkbook(wb)
      setSheetNames(wb.SheetNames)
      setActiveSheet(sheetName)
      setFileName('Pasted-Table-Data.tsv')
      loadSheetData(ws)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      setErrorMsg('Gagal memproses teks: ' + msg)
    } finally {
      setIsParsing(false)
    }
  }

  // Filtered preview items
      const filteredPreview = useMemo(() => {
        let items = parsedItems
        // Filter per kolom (multi-choice): hanya baris yang nilainya ada di salah satu pilihan
        for (const [field, vals] of Object.entries(colFilters)) {
                  if (!vals || vals.length === 0) continue
                  items = items.filter((it) => {
                    const v =
                      field === 'branch'
                        ? it.branch
                        : field === 'job'
                        ? it.job
                        : field === 'model'
                        ? it.model
                        : field === 'customer'
                        ? it.customerName
                        : statusLabel(it.status)
                    return vals.some((val) => String(v ?? '').toLowerCase() === val.toLowerCase())
                  })
                }
        if (!previewSearch.trim()) return items
        const q = previewSearch.toLowerCase().trim()
        return items.filter(
          (it) =>
            it.serial.toLowerCase().includes(q) ||
            (it.branch?.toLowerCase().includes(q) ?? false) ||
            it.model.toLowerCase().includes(q) ||
            it.customerName.toLowerCase().includes(q) ||
            (it.job?.toLowerCase().includes(q) ?? false) ||
            (it.location?.toLowerCase().includes(q) ?? false),
        )
      }, [parsedItems, previewSearch, colFilters])

        // Check stats against existing DB — dihitung dari data yang TAMPIL (hasil filter)
          const stats = useMemo(() => {
            const existingSns = new Set(db.units.map((u) => u.serial.toLowerCase().trim()))
            const existingCusts = new Set(db.customers.map((c) => c.name.toLowerCase().trim()))

            let newUnitsCount = 0
            let newCustsCount = 0
            const uniqueSns = new Set<string>()
            const uniqueCusts = new Set<string>()

            for (const item of filteredPreview) {
              const snKey = item.serial.toLowerCase().trim()
              const cKey = item.customerName.toLowerCase().trim()

              if (snKey && !uniqueSns.has(snKey)) {
                uniqueSns.add(snKey)
                if (!existingSns.has(snKey)) newUnitsCount++
              }

              if (cKey && !uniqueCusts.has(cKey)) {
                uniqueCusts.add(cKey)
                if (!existingCusts.has(cKey)) newCustsCount++
              }
            }

            return {
              totalRows: filteredPreview.length,
              totalUnits: uniqueSns.size,
              newUnits: newUnitsCount,
              totalCustomers: uniqueCusts.size,
              newCustomers: newCustsCount,
            }
          }, [filteredPreview, db.units, db.customers])

        // Execute Final Import after Confirmation — hanya data yang TAMPIL (hasil filter) yang masuk
    const handleConfirmAndSave = () => {
      if (!canEdit) {
        notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengimpor data.', 'err')
        return
      }
      if (filteredPreview.length === 0) return
      const res = importBulkData(filteredPreview, importMode, autoLinkParts, currentBranch)
      setShowConfirmModal(false)
      setImportResult(res)
    }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Read-Only Mode Banner */}
      {!canEdit && (
        <div
          style={{
            background: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid var(--danger, #ef4444)',
            borderRadius: 'var(--radius, 12px)',
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            color: 'var(--danger, #ef4444)',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <span style={{ fontSize: 20 }}>🔒</span>
          <div>
            <strong>Mode Lihat (Read-Only) Terkunci:</strong> Anda sedang dalam mode tinjau baca. Fitur import dan modifikasi data dinonaktifkan. Silakan login sebagai <strong>Editor</strong> untuk mengunggah file.
          </div>
        </div>
      )}

      {/* Intro Banner */}
      <div
        style={{
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius, 12px)',
          padding: '16px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>📤</span>
            <span>Import &amp; Sinkronisasi Data Plan Service</span>
          </div>
        </div>

        {/* Toggle Mode File / Text */}
        <div className="seg" style={{ display: 'flex', gap: 4 }}>
          <button
            className={inputMode === 'file' ? 'on' : ''}
            onClick={() => setInputMode('file')}
            style={{ fontSize: 13 }}
          >
            📁 Unggah File Excel / CSV
          </button>
          <button
            className={inputMode === 'text' ? 'on' : ''}
            onClick={() => setInputMode('text')}
            style={{ fontSize: 13 }}
          >
            📋 Tempel Teks (Copy-Paste)
          </button>
        </div>
      </div>

      {/* Success Banner */}
      {importResult && (
        <div
          style={{
            background: 'var(--good-soft)',
            border: '1px solid var(--good)',
            borderRadius: 'var(--radius, 12px)',
            padding: '18px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--good)', fontWeight: 700, fontSize: 16 }}>
            <span style={{ fontSize: 22 }}>✅</span>
            <span>Data Berhasil Disimpan &amp; Diperbarui ke Sistem!</span>
          </div>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 13 }}>
            <div><strong>🚜 {importResult.plansCount}</strong> Plan Service Berhasil Dibuat/Diperbarui</div>
            <div><strong>🚜 {importResult.unitsCount}</strong> Unit Baru Didaftarkan</div>
            <div><strong>🏢 {importResult.customersCount}</strong> Customer Baru Ditambahkan</div>
            {autoLinkParts && <div><strong>📦 {importResult.partsCount}</strong> Item Spare Part Terhubung Otomatis</div>}
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
            <button className="btn primary small" onClick={() => navigate('/plans')}>
              🚜 Buka Menu Plan Service →
            </button>
            <button className="btn small ghost" onClick={() => navigate('/parts')}>
              📦 Buka Kebutuhan Spare Parts →
            </button>
            <button
              className="btn small ghost"
              onClick={() => {
                setImportResult(null)
                setRawRows([])
                setWorkbook(null)
                setFileName('')
                setPastedText('')
              }}
            >
              ↺ Upload Data Baru
            </button>
          </div>
        </div>
      )}

      {/* Error Banner */}
      {errorMsg && (
        <div
          style={{
            background: 'var(--bad-soft)',
            border: '1px solid var(--bad)',
            borderRadius: 'var(--radius, 12px)',
            padding: '14px 18px',
            color: 'var(--bad)',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          ⚠️ {errorMsg}
        </div>
      )}


      {/* Upload Box / Input Area */}
            {!importResult && rawRows.length === 0 && !sapItems && (
        <div>
          {inputMode === 'file' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault()
                if (canEdit) setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setIsDragging(false)
                if (!canEdit) {
                  notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengunggah file.', 'err')
                  return
                }
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                  processFile(e.dataTransfer.files[0])
                }
              }}
              style={{ display: 'block' }}
            >
              <input
                id="file-upload-input"
                type="file"
                disabled={!canEdit}
                style={{ display: 'none' }}
                onClick={(e) => {
                  (e.target as HTMLInputElement).value = ''
                }}
                onChange={(e) => {
                  if (!canEdit) return
                  const file = e.target.files?.[0]
                  if (file) {
                    setTimeout(() => processFile(file), 50)
                  }
                }}
              />
              <label
                htmlFor={canEdit ? "file-upload-input" : undefined}
                style={{
                  display: 'block',
                  border: isDragging ? '2px dashed var(--accent)' : '2px dashed var(--border-strong)',
                  background: isDragging ? 'var(--accent-soft)' : 'var(--panel)',
                  borderRadius: 'var(--radius-lg, 16px)',
                  padding: '40px 20px',
                  textAlign: 'center',
                  cursor: canEdit ? 'pointer' : 'not-allowed',
                  opacity: canEdit ? 1 : 0.65,
                  transition: 'all 0.2s ease',
                }}
              >
                <div style={{ fontSize: 40, marginBottom: 8 }}>{canEdit ? '📁' : '🔒'}</div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>
                  {!canEdit
                    ? 'Upload dinonaktifkan dalam Mode Lihat (Read-Only)'
                    : (fileName ? `File Terpilih: ${fileName}` : 'Klik untuk memilih file atau seret file ke area ini')}
                </div>
                <div className="faint" style={{ fontSize: 13, marginTop: 4 }}>
                  Mendukung file Excel (<strong>.xlsx</strong>, <strong>.xls</strong>), CSV, atau TXT dengan susunan kolom bebas.
                </div>
                {isParsing && <div style={{ marginTop: 12, fontWeight: 600, color: 'var(--accent)' }}>Sedang membaca file...</div>}
              </label>
            </div>
          ) : (
            <div style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius, 12px)', padding: 18 }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Tempel Data Tabel (TSV / CSV dari Excel atau Notepad):</div>
              <textarea
                className="input"
                rows={7}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={`Serial Number\tMaterial Description\tCustomer Name\tPending\tPlan PS\n2026-A060105\tBP521LADE-MOD\tPT HINDOLI\tFGC\t02.06.2026\n2026-A060106\tBP521LADE-MOD\tPT HINDOLI\tPS1\t02.06.2026`}
                style={{ fontFamily: 'var(--mono, monospace)', fontSize: 12, width: '100%', marginBottom: 10 }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button className="btn ghost" onClick={() => setPastedText('')}>Bersihkan</button>
                <button className="btn primary" onClick={processPastedText}>
                  🔍 Baca &amp; Analisa Data
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SAP Review Area — file "PLB Performance Monitoring" — dalam modal lebar untuk filter & preview */}
            {sapItems && sapItems.length > 0 && !importResult && showFilterModal && (
              <Modal
                title={`📄 ${fileName} — ${sapItems.length} Plan Service`}
                onClose={() => setShowFilterModal(false)}
                width="min(1200px, 96vw)"
                height="90vh"
              >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

                        {/* Preview table */}
          <div
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              position: 'relative',
            }}
          >
            <div
              style={{
                padding: '10px 18px',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                gap: 8,
                flexWrap: 'nowrap',
                alignItems: 'center',
                position: 'relative',
                zIndex: 40,
              }}
            >
              {/* Filter per kolom (multi-choice + autocomplete): pilih nilai mana yang di-input/di-hapus */}
              {(['branch', 'customer', 'model', 'job', 'status'] as const).map((f) => {
                // Hitung opsi secara cascading berdasarkan filter kolom aktif lainnya (misal pilih Cabang BLP -> Customer hanya yang ada di BLP)
                let contextualItems = parsedItems
                for (const [field, vals] of Object.entries(colFilters)) {
                  if (field === f || !vals || vals.length === 0) continue
                  contextualItems = contextualItems.filter((it) => {
                    const v =
                      field === 'branch'
                        ? it.branch
                        : field === 'job'
                        ? it.job
                        : field === 'model'
                        ? it.model
                        : field === 'customer'
                        ? it.customerName
                        : statusLabel(it.status)
                    return vals.some((val) => String(v ?? '').toLowerCase() === val.toLowerCase())
                  })
                }

                const opts: Option[] = Array.from(
                  new Set(
                    contextualItems
                      .map((it) =>
                        String(
                          f === 'branch'
                            ? it.branch
                            : f === 'job'
                            ? it.job
                            : f === 'model'
                            ? it.model
                            : f === 'customer'
                            ? it.customerName
                            : statusLabel(it.status)
                        ).trim()
                      )
                      .filter((o) => Boolean(o) && o !== '(Tanpa Cabang)')
                  )
                )
                  .sort()
                  .map((o) => ({ value: o, label: o }))
                return (
                  <div key={f} style={{ flex: '1 1 125px', minWidth: 110, maxWidth: 160 }}>
                    <SearchableSelect
                      label={
                        f === 'branch'
                          ? 'Cabang'
                          : f === 'job'
                          ? 'Job'
                          : f === 'model'
                          ? 'Model'
                          : f === 'customer'
                          ? 'Customer'
                          : 'Status'
                      }
                      placeholder={
                        f === 'branch'
                          ? 'Semua Cabang'
                          : f === 'job'
                          ? 'Semua Job'
                          : f === 'model'
                          ? 'Semua Model'
                          : f === 'customer'
                          ? 'Semua Customer'
                          : 'Semua Status'
                      }
                      value={colFilters[f] ?? []}
                      onChange={(vals) => setColFilters((prev) => ({ ...prev, [f]: vals }))}
                      options={opts}
                    />
                  </div>
                )
              })}
              {(Object.keys(colFilters).some((k) => (colFilters[k] ?? []).length > 0) || previewSearch) && (
                <button
                  className="btn ghost small"
                  style={{ flex: '0 0 auto', whiteSpace: 'nowrap' }}
                  onClick={() => { setColFilters({}); setPreviewSearch('') }}
                >
                  ✕ Reset
                </button>
              )}
              {/* Import Mode: dropdown merge/replace */}
              <select
                className="select small"
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                style={{ flex: '0 0 auto', width: 'auto', fontWeight: 600 }}
                title="Mode penyimpanan saat import (Master Data tetap aman)"
              >
                <option value="merge">Gabung Plan</option>
                <option value="replace">Reset Plan</option>
              </select>
              <span className="grow" style={{ flex: 1 }} />
              <button
                className="btn primary"
                style={{ flex: '0 0 auto', whiteSpace: 'nowrap', fontWeight: 700 }}
                onClick={() => setShowConfirmModal(true)}
              >
                ✅ Import {filteredPreview.length} Data
              </button>
            </div>
            <div style={{ overflowX: 'auto', maxHeight: 420, overflowY: 'auto', position: 'relative', zIndex: 1, borderBottomLeftRadius: 12, borderBottomRightRadius: 12 }}>
              <table className="table" style={{ fontSize: 12, minWidth: 720 }}>
                <thead>
                  <tr>
                    <th>Serial</th>
                    <th>Cabang</th>
                    <th>Model</th>
                    <th>Customer</th>
                    <th>Job</th>
                    <th>Plan Date</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPreview.slice(0, 200).map((it, i) => (
                    <tr key={i}>
                      <td>{it.serial}</td>
                      <td>
                        {it.branch ? (
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: 6,
                              fontSize: 11,
                              fontWeight: 700,
                              background: 'var(--panel-2, #f1f5f9)',
                              color: 'var(--accent, #2563eb)',
                              border: '1px solid var(--border)',
                              display: 'inline-block',
                            }}
                          >
                            {it.branch}
                          </span>
                        ) : (
                          <span className="faint" style={{ fontSize: 11 }}>-</span>
                        )}
                      </td>
                      <td>{it.model}</td>
                      <td>{it.customerName}</td>
                      <td>{it.job}</td>
                      <td>{fmtDMY(it.planDate)}</td>
                      <td>
                        <span
                          style={{
                            padding: '2px 8px',
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 600,
                            background:
                              it.status === 'done'
                                ? 'var(--good-soft)'
                                : it.status === 'planned'
                                  ? 'var(--accent-soft)'
                                  : it.status === 'in-progress'
                                    ? 'var(--warn-soft)'
                                    : 'var(--danger-soft)',
                            color:
                              it.status === 'done'
                                ? 'var(--good)'
                                : it.status === 'planned'
                                  ? 'var(--accent)'
                                  : it.status === 'in-progress'
                                    ? 'var(--warn)'
                                    : 'var(--danger)',
                          }}
                        >
                          {it.status === 'done'
                            ? 'Done'
                            : it.status === 'planned'
                              ? 'Planned'
                              : it.status === 'in-progress'
                                ? 'In-Progress'
                                : 'Overdue'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredPreview.length > 200 && (
                <div className="faint" style={{ padding: '8px 18px', fontSize: 12 }}>
                  Menampilkan 200 dari {filteredPreview.length} baris.
                </div>
              )}
                          </div>
                        </div>
                      </div>
                      </Modal>
                    )}

      {/* Main Review & Preview Area */}
      {(rawRows.length > 0 || (sapItems && sapItems.length > 0)) && !importResult && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {detectedSpecialType === 'employee' && (
            <div
              style={{
                background: 'var(--accent-soft, #eff6ff)',
                border: '1px solid var(--accent, #3b82f6)',
                borderRadius: 12,
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontWeight: 750, color: 'var(--accent)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>💡</span> File ini Terdeteksi Sebagai Data Karyawan / Mekanik
                </div>
                <div style={{ fontSize: 12, color: 'var(--text)', marginTop: 2 }}>
                  File ini berisi profil karyawan (Nama, Bagian, No HP), bukan data jadwal servis SAP. Anda dapat langsung mengimpornya ke Master Data Karyawan.
                </div>
              </div>
              {onSwitchTab && (
                <button
                  type="button"
                  className="btn primary small"
                  onClick={() => onSwitchTab('mechanics')}
                  style={{ fontWeight: 700, whiteSpace: 'nowrap' }}
                >
                  👉 Buka Tab Data Karyawan
                </button>
              )}
            </div>
          )}

          {/* File & Sheet Toolbar */}
          <div
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: '12px 18px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700 }}>📄 Sumber: {fileName}</span>
              {sheetNames.length > 1 && (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <span className="faint" style={{ fontSize: 12 }}>Sheet:</span>
                                <select
                                  className="select small"
                                  value={activeSheet}
                                  onChange={(e) => handleSheetChange(e.target.value)}
                                  style={{ fontWeight: 600 }}
                                >
                                  {sheetNames.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                            {/* Multi-sheet: pilihan sheet mana yang di-input */}
                            {Object.keys(sheetItems).length > 0 && (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span className="faint" style={{ fontSize: 12 }}>Pilih Sheet:</span>
                                {Object.keys(sheetItems).map((s) => (
                                  <label
                                    key={s}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      fontSize: 12,
                                      cursor: 'pointer',
                                      padding: '2px 8px',
                                      borderRadius: 999,
                                      background: sheetSelections[s] ? 'var(--accent-soft)' : 'var(--panel-2)',
                                      border: '1px solid ' + (sheetSelections[s] ? 'var(--accent)' : 'var(--border)'),
                                      fontWeight: sheetSelections[s] ? 700 : 400,
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={!!sheetSelections[s]}
                                      onChange={(e) =>
                                        setSheetSelections((prev) => ({ ...prev, [s]: e.target.checked }))
                                      }
                                      style={{ accentColor: 'var(--accent)' }}
                                    />
                                    {s} ({sheetItems[s].length})
                                  </label>
                                ))}
                              </div>
                            )}
                          </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {sapItems && sapItems.length > 0 && (
                <button
                  className="btn small primary"
                  onClick={() => setShowFilterModal(true)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                >
                  <span>👁️</span>
                  <span>Buka Modal Filter ({filteredPreview.length} Data)</span>
                </button>
              )}
              {rawRows.length > 0 && (
                <button
                  className="btn small ghost"
                  onClick={() => setShowMappingPanel((prev) => !prev)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <span>⚙️</span>
                  <span>{showMappingPanel ? 'Sembunyikan Pemetaan Kolom' : 'Sesuaikan Pemetaan Kolom'}</span>
                </button>
              )}
              <button
                className="btn small ghost danger"
                onClick={() => {
                  setRawRows([])
                  setSapItems(null)
                  setSheetItems({})
                  setSheetSelections({})
                  setWorkbook(null)
                  setFileName('')
                  setPastedText('')
                }}
              >
                Ganti File
              </button>
            </div>
          </div>

          {/* Auto Column Mapping Status Bar (hanya untuk file tabular bebas) */}
          {rawRows.length > 0 && (
          <div
            style={{
              background: 'var(--panel-2, var(--bg-soft))',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: '14px 18px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>🎯</span>
                <span>Hasil Pemetaan Kolom Otomatis:</span>
              </div>
              <button
                className="btn small ghost"
                onClick={() => setShowMappingPanel((prev) => !prev)}
                style={{ fontSize: 12 }}
              >
                {showMappingPanel ? 'Tutup Pengaturan' : 'Ubah Kolom...'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(Object.keys(FIELD_LABELS) as (keyof ColumnMapping)[]).map((k) => {
                const mapped = columnMapping[k]
                const meta = FIELD_LABELS[k]
                return (
                  <div
                    key={k}
                    style={{
                      background: mapped ? 'var(--panel)' : 'transparent',
                      border: mapped ? '1px solid var(--border-strong)' : '1px dashed var(--border)',
                      borderRadius: 8,
                      padding: '4px 10px',
                      fontSize: 12,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <span>{meta.icon}</span>
                    <span className="faint">{meta.label}:</span>
                    <strong style={{ color: mapped ? 'var(--accent)' : 'var(--faint)' }}>
                      {mapped || '(Kosong)'}
                    </strong>
                  </div>
                )
              })}
            </div>

            {/* Collapsible Manual Column Mapping Overrides */}
            {showMappingPanel && (
              <div
                style={{
                  marginTop: 14,
                  paddingTop: 14,
                  borderTop: '1px solid var(--border)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: 12,
                }}
              >
                {(Object.keys(FIELD_LABELS) as (keyof ColumnMapping)[]).map((k) => {
                  const meta = FIELD_LABELS[k]
                  return (
                    <div key={k} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 11, fontWeight: 700 }}>
                        {meta.icon} {meta.label} {meta.required && <span style={{ color: 'var(--danger)' }}>*</span>}
                      </label>
                      <select
                        className="select small"
                        value={columnMapping[k] || ''}
                        onChange={(e) =>
                          setColumnMapping((prev) => ({
                            ...prev,
                            [k]: e.target.value,
                          }))
                        }
                      >
                        <option value="">-- Tidak Dipetakan / Default --</option>
                        {availableColumns.map((col) => (
                          <option key={col} value={col}>
                            {col}
                          </option>
                        ))}
                      </select>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          )}

          {/* Summary KPI Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <div style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 14 }}>
              <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>Total Baris Valid</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--accent)' }}>{stats.totalRows}</div>
              <div className="faint" style={{ fontSize: 11, marginTop: 2 }}>Plan service siap diproses</div>
            </div>
            <div style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 14 }}>
              <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>Unit Terdeteksi</div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.totalUnits}</div>
              <div style={{ fontSize: 11, marginTop: 2, color: stats.newUnits > 0 ? 'var(--good)' : 'var(--faint)' }}>
                {stats.newUnits > 0 ? `+ ${stats.newUnits} Unit Baru` : 'Semua unit sudah terdaftar'}
              </div>
            </div>
            <div style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 14 }}>
              <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>Customer Terdeteksi</div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.totalCustomers}</div>
              <div style={{ fontSize: 11, marginTop: 2, color: stats.newCustomers > 0 ? `+ ${stats.newCustomers} Customer Baru` : 'var(--faint)' }}>
                {stats.newCustomers > 0 ? `+ ${stats.newCustomers} Customer Baru` : 'Semua customer sudah terdaftar'}
              </div>
            </div>
          </div>

          {/* Settings & Primary Action Bar */}
          <div
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--border-strong)',
              borderRadius: 12,
              padding: '16px 20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
              {/* Import Mode */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Mode:</span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontSize: 13 }}>
                  <input
                    type="radio"
                    name="importMode"
                    value="merge"
                    checked={importMode === 'merge'}
                    onChange={() => setImportMode('merge')}
                  />
                  <span>🔄 Gabung &amp; Update (Aman)</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontSize: 13 }}>
                  <input
                    type="radio"
                    name="importMode"
                    value="replace"
                    checked={importMode === 'replace'}
                    onChange={() => setImportMode('replace')}
                  />
                  <span>⚠️ Reset Plan &amp; Unit Import (Master Data Tetap Aman)</span>
                </label>
              </div>

              {/* Auto Link Parts Checkbox */}
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={autoLinkParts}
                  onChange={(e) => setAutoLinkParts(e.target.checked)}
                />
                <span>📦 Otomatis hubungkan Spare Part dari Service Matrix</span>
              </label>

              {/* Import Semua Cabang (khusus Super Admin) — default OFF → hanya cabang aktif */}
              {isSuperAdmin && (
                <label title="Matikan untuk hanya mengimpor data cabang aktif (mis. PLB). Nyalakan bila file HO ingin diimpor penuh seluruh Indonesia."
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={importAllBranches}
                    onChange={(e) => setImportAllBranches(e.target.checked)}
                  />
                  <span>🏢 Import Semua Cabang (Multi-Branch HO)</span>
                </label>
              )}
            </div>

            {/* Peringatan bila non-rental & bukan semua cabang */}
            {isSuperAdmin && !importAllBranches && (
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
                ℹ️ Default: hanya data cabang <strong>{currentBranch}</strong> yang diimpor (file HO multi-cabang akan tersaring).
              </div>
            )}

            {/* Execute Button triggers Confirmation Preview Modal */}
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                className="btn primary"
                onClick={() => setShowConfirmModal(true)}
                disabled={filteredPreview.length === 0}
                style={{ fontWeight: 700, padding: '9px 24px', fontSize: 14 }}
              >
                🚀 Simpan &amp; Perbarui Plan Service ({filteredPreview.length} Data)
              </button>
            </div>
          </div>

          {/* Preview Table */}
          <div className="table-card">
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 14 }}>
                Preview Hasil Pemetaan Data ({filteredPreview.length} dari {parsedItems.length} baris):
              </div>
              <div className="search" style={{ width: 280 }}>
                <span className="mag">🔍</span>
                <input
                  className="input small"
                  value={previewSearch}
                  onChange={(e) => setPreviewSearch(e.target.value)}
                  placeholder="Cari serial, model, customer, cabang..."
                />
              </div>
            </div>

            {/* Filter toolbar multi-choice per cabang, customer, model, job, status */}
            <div
              style={{
                padding: '10px 16px',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                gap: 8,
                flexWrap: 'wrap',
                alignItems: 'center',
                background: 'var(--panel-2, var(--bg-soft))',
              }}
            >
              {(['branch', 'customer', 'model', 'job', 'status'] as const).map((f) => {
                // Hitung opsi secara cascading berdasarkan filter kolom aktif lainnya (misal pilih Cabang BLP -> Customer hanya yang ada di BLP)
                let contextualItems = parsedItems
                for (const [field, vals] of Object.entries(colFilters)) {
                  if (field === f || !vals || vals.length === 0) continue
                  contextualItems = contextualItems.filter((it) => {
                    const v =
                      field === 'branch'
                        ? it.branch
                        : field === 'job'
                        ? it.job
                        : field === 'model'
                        ? it.model
                        : field === 'customer'
                        ? it.customerName
                        : statusLabel(it.status)
                    return vals.some((val) => String(v ?? '').toLowerCase() === val.toLowerCase())
                  })
                }

                const opts: Option[] = Array.from(
                  new Set(
                    contextualItems
                      .map((it) =>
                        String(
                          f === 'branch'
                            ? it.branch
                            : f === 'job'
                            ? it.job
                            : f === 'model'
                            ? it.model
                            : f === 'customer'
                            ? it.customerName
                            : statusLabel(it.status)
                        ).trim()
                      )
                      .filter((o) => Boolean(o) && o !== '(Tanpa Cabang)')
                  )
                )
                  .sort()
                  .map((o) => ({ value: o, label: o }))
                return (
                  <div key={f} style={{ flex: '1 1 125px', minWidth: 110, maxWidth: 160 }}>
                    <SearchableSelect
                      label={
                        f === 'branch'
                          ? 'Cabang'
                          : f === 'job'
                          ? 'Job'
                          : f === 'model'
                          ? 'Model'
                          : f === 'customer'
                          ? 'Customer'
                          : 'Status'
                      }
                      placeholder={
                        f === 'branch'
                          ? 'Semua Cabang'
                          : f === 'job'
                          ? 'Semua Job'
                          : f === 'model'
                          ? 'Semua Model'
                          : f === 'customer'
                          ? 'Semua Customer'
                          : 'Semua Status'
                      }
                      value={colFilters[f] ?? []}
                      onChange={(vals) => setColFilters((prev) => ({ ...prev, [f]: vals }))}
                      options={opts}
                    />
                  </div>
                )
              })}
              {(Object.keys(colFilters).some((k) => (colFilters[k] ?? []).length > 0) || previewSearch) && (
                <button
                  className="btn ghost small"
                  style={{ flex: '0 0 auto', whiteSpace: 'nowrap' }}
                  onClick={() => { setColFilters({}); setPreviewSearch('') }}
                >
                  ✕ Reset
                </button>
              )}
            </div>

            <div className="table-wrap" style={{ maxHeight: 440 }}>
              <table className="data" style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={{ width: 40 }}>No</th>
                    <th>Serial Number</th>
                    <th>Cabang</th>
                    <th>Model Unit</th>
                    <th>Customer</th>
                    <th>Jenis Servis (Job)</th>
                    <th>Tgl Plan</th>
                    <th>Tgl Delivery</th>
                    <th>Status WO</th>
                    <th>Lokasi (Master Data)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPreview.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="empty">
                        Tidak ada data yang cocok dengan pencarian atau pemetaan kolom belum valid.
                      </td>
                    </tr>
                  ) : (
                    filteredPreview.slice(0, 100).map((it, idx) => {
                      const existingUnit = db.units.some(
                        (u) => u.serial.toLowerCase().trim() === it.serial.toLowerCase().trim(),
                      )
                      const existingCust = db.customers.some(
                        (c) => c.name.toLowerCase().trim() === it.customerName.toLowerCase().trim(),
                      )
                      return (
                        <tr key={idx}>
                          <td className="faint" style={{ textAlign: 'center' }}>
                            {idx + 1}
                          </td>
                          <td style={{ fontFamily: 'var(--mono, monospace)', fontWeight: 700 }}>
                            {it.serial}
                            {!existingUnit && (
                              <span style={{ marginLeft: 6 }}>
                                <Badge tone="green">Unit Baru</Badge>
                              </span>
                            )}
                          </td>
                          <td>
                            {it.branch ? (
                              <span
                                style={{
                                  padding: '2px 7px',
                                  borderRadius: 6,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  background: 'var(--panel-2, #f1f5f9)',
                                  color: 'var(--accent, #2563eb)',
                                  border: '1px solid var(--border)',
                                  display: 'inline-block',
                                }}
                              >
                                {it.branch}
                              </span>
                            ) : (
                              <span className="faint" style={{ fontSize: 11 }}>-</span>
                            )}
                          </td>
                          <td>{it.model}</td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              {(() => {
                                const code = getCustomerCode(it.customerName)
                                const cTheme = getCustomerTheme(it.customerName)
                                return (
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      padding: '1px 5px',
                                      borderRadius: '4px',
                                      fontSize: '9.5px',
                                      fontWeight: 800,
                                      letterSpacing: '0.4px',
                                      background: cTheme.bgLight,
                                      color: cTheme.accent,
                                      border: `1px solid ${cTheme.borderLight}`,
                                      flexShrink: 0,
                                      lineHeight: 1.2,
                                    }}
                                  >
                                    {code}
                                  </span>
                                )
                              })()}
                              <span>{it.customerName}</span>
                              {!existingCust && (
                                <span style={{ marginLeft: 4 }}>
                                  <Badge tone="amber">Baru</Badge>
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <Badge tone="blue">{it.job || 'FGC'}</Badge>
                          </td>
                          <td style={{ fontWeight: 600 }}>{fmtDMY(it.planDate || todayISO())}</td>
                                                    <td className="faint">{fmtDMY(it.deliveryDate || todayISO())}</td>
                          <td>{it.woStatus || '—'}</td>
                          <td style={{ fontSize: 11 }}>
                            {it.location ? (
                              <Badge tone="blue">📍 {it.location}</Badge>
                            ) : (
                              <span className="faint" title="Lokasi hanya bisa diisi manual di menu Master Customer (/master)">
                                ✎ Isi di Master
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
            {filteredPreview.length > 100 && (
              <div
                className="faint"
                style={{
                  padding: '8px 16px',
                  fontSize: 11,
                  textAlign: 'center',
                  borderTop: '1px solid var(--border)',
                }}
              >
                Menampilkan 100 baris pertama dari total {filteredPreview.length} data.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Interactive Confirmation Modal ("Apakah Data Sudah Sesuai?") */}
      {showConfirmModal && (
        <Modal
          title="Konfirmasi Pembaruan Plan Service"
          onClose={() => setShowConfirmModal(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setShowConfirmModal(false)}>
                ✕ Batal
              </button>
              <button
                              className="btn ghost"
                              onClick={() => {
                                setShowConfirmModal(false)
                                setShowMappingPanel(true)
                              }}
                              style={sapItems ? { display: 'none' } : undefined}
                            >
                              ✏️ Periksa &amp; Ubah Kolom
                            </button>
              <span className="grow" />
              <button
                className="btn primary"
                disabled={!canEdit}
                onClick={handleConfirmAndSave}
                style={{ fontWeight: 700, padding: '8px 24px', opacity: !canEdit ? 0.6 : 1, cursor: !canEdit ? 'not-allowed' : 'pointer' }}
              >
                {canEdit ? '✅ Ya, Sudah Sesuai — Simpan Sekarang' : '🔒 Terkunci (Mode Lihat)'}
              </button>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                background: 'var(--accent-soft)',
                border: '1px solid var(--accent-border)',
                borderRadius: 10,
                padding: '14px 18px',
                fontSize: 14,
                fontWeight: 600,
                color: 'var(--text)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <span style={{ fontSize: 24 }}>❓</span>
              <span>
                Apakah data hasil pemetaan di bawah sudah sesuai untuk dimasukkan ke sistem?
              </span>
            </div>

            {/* Proteksi Master Customer Badge */}
            <div
              style={{
                background: 'var(--panel)',
                border: '1px solid var(--good)',
                borderRadius: 8,
                padding: '10px 14px',
                fontSize: 12.5,
                lineHeight: 1.5,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
              }}
            >
              <span style={{ fontSize: 18 }}>🛡️</span>
              <div>
                <strong style={{ color: 'var(--good)' }}>Proteksi Master Data Terjamin:</strong>
                <div style={{ color: 'var(--muted)', marginTop: 2 }}>
                  Alamat kantor HO Jakarta atau kontak di file Excel <u>tidak akan mengubah data Master Customer</u> Anda. Seluruh PIC, kontak HP, dan lokasi site aktual di Master Data terlindungi 100% dan hanya dapat diubah secara manual di menu Master Data.
                </div>
              </div>
            </div>

            {/* Summary Breakdown */}
            <div
              style={{
                background: 'var(--panel)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '14px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                fontSize: 13,
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 4 }}>📋 Ringkasan Perubahan:</div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="faint">Total Jadwal Plan Service:</span>
                <strong>{stats.totalRows} rencana servis</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="faint">Unit yang Terlibat:</span>
                <span>
                  <strong>{stats.totalUnits} unit</strong>{' '}
                  {stats.newUnits > 0 && <span style={{ color: 'var(--good)' }}>({stats.newUnits} baru)</span>}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="faint">Customer:</span>
                <span>
                  <strong>{stats.totalCustomers} customer</strong>{' '}
                  {stats.newCustomers > 0 && <span style={{ color: 'var(--good)' }}>({stats.newCustomers} baru)</span>}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="faint">Mode Penyimpanan:</span>
                <strong>{importMode === 'merge' ? '🔄 Gabungkan & Perbarui Plan' : '⚠️ Reset Plan & Unit Import (Master Data Tetap Aman)'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="faint">Spare Part Auto-Link:</span>
                <strong>{autoLinkParts ? '✅ Ya (Sesuai Service Matrix)' : '❌ Tidak'}</strong>
              </div>
            </div>

            {/* Quick Preview Table (Top 3 items) */}
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }} className="faint">
                Contoh 3 Baris Teratas yang Akan Disimpan:
              </div>
              <table className="data" style={{ fontSize: 11 }}>
                <thead>
                  <tr>
                    <th>Serial Number</th>
                    <th>Model</th>
                    <th>Customer</th>
                    <th>Job</th>
                    <th>Tanggal Plan</th>
                  </tr>
                </thead>
                <tbody>
                  {parsedItems.slice(0, 3).map((it, idx) => (
                    <tr key={idx}>
                      <td style={{ fontFamily: 'var(--mono, monospace)', fontWeight: 700 }}>{it.serial}</td>
                      <td>{it.model}</td>
                      <td>{it.customerName}</td>
                      <td><Badge tone="blue">{it.job}</Badge></td>
                      <td>{fmtDMY(it.planDate || todayISO())}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
            </div>

            <div className="small faint">
              Setelah dikonfirmasi, data akan langsung tersimpan dan seluruh menu (Dashboard, Plan Service, Spare Parts, Calendar) akan ter-update otomatis secara real-time.
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}