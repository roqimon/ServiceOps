export type ID = string

export interface Customer {
  id: ID
  name: string
  code: string
  contact?: string
  phone?: string
  location?: string // Lokasi spesifik / alamat site operasional
  areaZone?: string // Zona wilayah / rute operasi
  branch?: string // Cabang / Plant (e.g. PLB, BJM, SDP, TBT, BLP)
  isManual?: boolean // true bila diinput manual oleh user — tidak bisa dihapus oleh clear data / import ulang, HANYA bisa dihapus manual
  importedFrom?: 'manual' | 'import' | 'excel' | string
}

export type UnitStatus = 'active' | 'breakdown' | 'standby' | 'maintenance'

export interface Unit {
  id: ID
  customerId: ID
  model: string
  serial: string
  productFamily: string
  deliveryDate: string // YYYY-MM-DD
  warrantyStartDate?: string // YYYY-MM-DD Equipment Warranty Start dari SAP
  warrantyEndDate?: string // YYYY-MM-DD Equipment Warranty End dari SAP
  hm: number // current hours meter
  hmUpdatedAt: string // last HM update date
  location?: string // lokasi spesifik / alamat unit
  locationManual?: boolean // true = lokasi site diubah manual dari form unit (menang atas peta lokasi customer)
  areaZone?: string // Zona wilayah / cluster rute (e.g. "Zona Muara Enim", "Zona Palembang", "Zona Lahat")
  status?: UnitStatus | string // Status unit operasional: active, breakdown, standby, maintenance
  notes?: string // Catatan tambahan unit
  importedFrom?: string // 'sap' bila unit dibuat dari import file SAP
  branch?: string // Cabang / Plant (e.g. PLB, BJM, SDP, TBT)
  serviceBasis?: PlanBasis // Basis perhitungan servis unit: 'time' | 'hm' | 'manual'
  hoursPerDay?: number // basis 'hm': laju proyeksi jam kerja per hari milik unit (default 7) — dipakai plan yang belum punya nilai sendiri
  daysPerWeek?: number // basis 'hm': jumlah hari kerja per minggu milik unit (default 6, rentang 1-7)
}

export type PlanBasis = 'time' | 'hm' | 'manual'
export type PlanStatus = 'planned' | 'in-progress' | 'done'
export type PartStatus = 'ready' | 'partial' | 'not-ready' | 'by-customer'

export interface ServicePlan {
  id: ID
  unitId?: ID // opsional — bisa diisi manual tanpa pilih unit
  job: string // nama pekerjaan — teks bebas: 'FGC', 'PS2', "perbaikan oil leak", …
  basis: PlanBasis // 'time' | 'hm' | 'manual' — dipakai untuk hitung tanggal
  basisLabel?: string // teks bebas alasan pekerjaan: 'PS2+6 Bulan', 'HM', 'Request Cust', …
  baseDate: string
  plannedDate: string
  plannedDateManual?: boolean // true = user override tanggal manual; effDate hormati plannedDate
  intervalMonths?: number // basis 'time': plannedDate = baseDate + N bulan
  hmInterval?: number // basis 'hm': target HM point
  hoursPerDay?: number // basis 'hm': laju proyeksi jam kerja per hari (default 7 atau 8)
  daysPerWeek?: number // basis 'hm': jumlah hari kerja per minggu (default 6, rentang 1-7)
  customerName?: string // manual — dipakai bila unitId kosong
  unitModel?: string // manual model unit — dipakai bila unitId kosong
  serial?: string // manual SN — dipakai bila unitId kosong
  location?: string // manual lokasi unit — dipakai bila unitId kosong
  areaZone?: string // Zona wilayah rute servis (mewarisi unit atau manual)
  routeBatchId?: string // ID batch rute bersama unit lain
  serviceType?: string // alias for job
  mechanicId?: ID // backward compat
  mechanicIds?: ID[] // bisa lebih dari 1 mekanik
  partReady?: boolean // backward compat
  partStatus?: PartStatus // 'ready' | 'partial' | 'not-ready' | 'by-customer'
  status: PlanStatus
  currentHm?: number // HM aktual unit saat planning dibuat
  workOrderNo?: string // Nomor WO / Notifikasi SAP
  overrideNote?: string // reason when user overrides defaults manually
  notes?: string
    createdAt: string
    updatedAt: string
    importedFrom?: string // 'sap' bila plan dibuat dari import file SAP
    autoFilled?: boolean // true bila plan diisi otomatis oleh ensureFullChain (bukan dari data asli)
    branch?: string // Cabang / Plant (e.g. PLB, BJM, SDP, TBT)
  }

export interface PartRequirement {
  id: ID
  servicePlanId: ID
  requiredDate?: string
  material: string // material code
  itc?: string
  category?: string
  description: string
  qty: number
  uom?: string // Satuan / Unit of Measure: 'PC', 'Liter', 'Pail', 'Drum', 'Can', 'Set'
  support?: string
  interval?: string
  note?: string
  status?: 'pending' | 'ordered' | 'received' | 'cancelled'
  pic?: string
  eta?: string
}

/** Pending Part — monitoring manual spare part yang tidak ada stock.
 *  Diisi manual oleh user, tidak auto-fill dari partRequirements. */
export interface PendingPart {
  id: ID
  customer: string
  modelSn: string
  pn: string
  description: string
  qty: number
  uom?: string
  status: 'pending' | 'ordered' | 'received' | 'cancelled'
  pic?: string
  eta?: string
  createdAt: string
  updatedAt: string
}

export interface Material {
  id: ID
  code: string
  material?: string
  description: string
  uom?: string
}

export interface Mechanic {
  id: ID
  name: string
  role?: string // Bagian / Jabatan (e.g. Mekanik, Supervisor, Driver, Teknisi, dll.)
  phone?: string // Nomor HP
  location?: string // Lokasi / Alamat Site (Nama Zona saja, misal 'Palembang', 'Sekayu')
  areaZone?: string // Zona wilayah (Nama Zona saja)
  specialty?: string // Spesialisasi / Catatan (kompatibilitas lama)
  active: boolean
  branch?: string // Cabang / Plant (e.g. PLB, BJM, SDP, TBT, BLP)
}

export type Employee = Mechanic

export interface MatrixRowItem {
  id: ID
  unitModel?: string
  material: string
  itc?: string
  description: string
  qty: number
  uom?: string // Satuan / Unit of Measure (PC, Liter, Pail, Drum, etc.)
  intervals: number[] // intervals at which part is used, e.g. [50, 200, 400]
  support?: string // e.g. "Provide By Customer" | "PS1-PS3 Support By Bina Pertiwi"
  remarks?: string
}

export interface ServiceMatrixEntry {
  id: ID
  productFamily: string
  label?: string // e.g. "Kubota 50/200/400/800/1000/2000H"
  intervals: number[]
  months?: number[] // Masa bulan per interval, e.g. [1, 3, 6, 12, 15, 24]
  labels?: string[] // optional per-interval label, e.g. ['Initial (PS1)','PS2','PS3']
  remarks?: string
  rows?: MatrixRowItem[]
}

export interface MOMAttendanceItem {
  name: string
  status: 'present' | 'online' | 'out_office' | 'absent'
  note?: string
}

export interface MOMRecord {
  id: ID
  date: string
  title: string
  participants: string
  discussion: string
  branch?: string
  hidden?: boolean // meeting dimmed (ala referensi serviceops.html)
  organizer?: string // Penyelenggara (misal: PSED)
  venue?: string // Lokasi (misal: BP Palembang)
  time?: string // Waktu rapat (misal: 13:30 WIB)
  agendaPeriod?: string // Agenda Periode (misal: Agenda W2 - September)
  attendance?: MOMAttendanceItem[]
}

export interface MOMProgressLog {
  id: ID
  date: string // YYYY-MM-DD
  time?: string // HH:mm
  note: string
  rescheduledAlert?: string
  rescheduledTime?: string
  newDueDate?: string
  createdAt?: string
}

export interface MOMAction {
  id: ID
  momId: ID
  customerId?: ID
  job?: string
  description: string
  pic?: string[] // multi PIC
  dueDate?: string
  alertDate?: string // Tanggal pengingat manual (misal '2026-09-03' atau ISO string)
  alertTime?: string // Jam pengingat manual (misal '15:30')
  alertNote?: string // Catatan khusus pengingat alert
  progressLogs?: MOMProgressLog[] // Riwayat catatan tindak lanjut & progres
  status: 'open' | 'hold' | 'done' // status open, hold (tertunda), atau done
  holdReason?: string // Alasan spesifik jika pekerjaan di-HOLD / tertunda
  section?: string // Divisi / Seksi terkait (PSED, MMM, SCM, PSE)
  topic?: string // Topik spesifik / No. PO (misal: PO Vendor 5400021192)
  category?: string // Kategori pekerjaan (Part & PO, PS Warranty, Overhaul, dll)
  branch?: string
  hidden?: boolean
  createdAt?: string // Tanggal task dibuat (YYYY-MM-DD)
}

// ---------------------------------------------------------------- execution tracking & delay logging
export type ExecutionStage = 'persiapan' | 'perjalanan' | 'pengerjaan' | 'testing-qc' | 'selesai' | 'scheduled' | 'dispatched' | 'in_progress' | 'pending_part' | 'completed' | 'cancelled'
export type DelayCategory = 'part-pending' | 'weather' | 'site-access' | 'breakdown' | 'permit' | 'other' | 'part_delay' | 'site_access' | 'unit_operational' | 'mechanic_unavailability'
export type AttachmentCategory = 'before' | 'in-progress' | 'after' | 'delay-evidence' | 'document' | 'work_order' | 'berita_acara' | 'part_photo' | 'unit_condition' | 'signature' | 'other'
export type LaborRateType = 'per-hour' | 'per-day' | 'flat' | 'hourly' | 'daily'

export interface PartUsageItem {
  id: ID
  material: string
  description: string
  qtyPlanned?: number
  qtyUsed?: number
  qty?: number
  unitPrice?: number
  pricePerUnit?: number
  support?: string
  note?: string
}

export interface LaborCostItem {
  id: ID
  mechanicId?: ID
  mechanicName: string
  rateType: LaborRateType
  rateValue: number
  duration: number // jam atau hari tergantung rateType (1 jika flat)
  subtotal: number
}

export interface DelayRecord {
  id: ID
  category: DelayCategory
  reason: string
  startDate: string
  resolvedDate?: string
  estimatedDelayDays?: number
  notes?: string
  attachmentName?: string
}

export interface PlanAttachment {
  id: ID
  category: AttachmentCategory
  name: string
  url?: string // data URL / base64 preview
  fileType?: string
  type?: 'image' | 'document'
  fileData?: string
  uploadedAt: string
  size?: string
}

export interface ServiceExecution {
  id: ID
  servicePlanId: ID
  stage: ExecutionStage
  actualStartDate?: string
  actualEndDate?: string
  estimatedDurationHours?: number
  actualDurationHours?: number
  delays: DelayRecord[]
  partsUsed?: PartUsageItem[]
  laborCosts?: LaborCostItem[]
  additionalCost?: number // Transport / mobilisasi / akomodasi
  additionalCostNote?: string
  attachments: PlanAttachment[]
  notes?: string
  updatedAt: string
}

export interface StockItem {
  material: string
  description: string
  qty: number
  uom: string
  plant?: string
  storageLocation?: string
  storageBin?: string
  lastUpdated?: string
  sourceFile?: string
}

export interface DB {
  version: number
  seededAt: string
  updatedAt?: string
  exportedAt?: string
  editorPin?: string
  customers: Customer[]
  units: Unit[]
  servicePlans: ServicePlan[]
  partRequirements: PartRequirement[]
  pendingParts: PendingPart[]
  materials: Material[]
  mechanics: Mechanic[]
  serviceMatrix: ServiceMatrixEntry[]
  moms: MOMRecord[]
  momActions: MOMAction[]
  serviceExecutions: ServiceExecution[]
  stockPplb?: Record<string, StockItem>

  // Pengaturan Terpadu (WhatsApp, Koridor, Sistem)
  waAlertSettings?: any
  waSentMap?: Record<string, { sent: boolean; sentAt?: string }>
  waTemplates?: any
  fonnteToken?: string
  corridorSettings?: any
  systemSettings?: {
    branch?: string
    wifiServerTarget?: string
    theme?: string
  }
}

export const DB_VERSION = 22