// Business rules per PRD: FGC/PS scheduling, horizon buckets, readiness, aggregation.
import type { DB, PartRequirement, ServiceMatrixEntry, ServicePlan, Unit, Customer } from './types'
import { addDays, addMonths, diffDays, startOfWeek, todayISO } from './dates'
import { getRefSettings } from './refSettings'
import { getFastLookupCache } from './selectors'
import { getEquipmentWarrantyEnd } from './warrantyData'
import { getBpNetRefForUnit } from './bpNetRefs'

// ---------------------------------------------------------------- scheduling

/** Bersihkan model unit: buang suffix setelah "/" (mis. "MX5100/S2" -> "MX5100") dan awalan deskripsi (mis. "KUBOTA FARM TRACTOR MX5100" -> "MX5100"). */
export function cleanModel(m?: string | null): string {
  if (!m) return ''
  // Hapus varian di belakang "/" hanya bila varian tanpa spasi (mis. /S1, /ST), bukan deskripsi (mis. W/ CTRL)
  let s = m.trim()
  const slashIdx = s.indexOf('/')
  if (slashIdx > 0) {
    const after = s.slice(slashIdx + 1).trim()
    if (!/\s/.test(after)) s = s.slice(0, slashIdx).trim()
  }
  // Buang spesifikasi teknis di belakang koma (generik: model murni tidak mengandung koma)
  s = s.replace(/,.*$/, '')
  // Model ATEX Crawler Transporter (BP521LADE-MOD / BP521 / ATEX / ATX -> "ATEX")
  if (/BP521|BP511|ATEX|ATX/i.test(s)) return 'ATEX'
  s = s.replace(/^(KUBOTA|KOMATSU|ALLMAKES|WECHAI|KIRLOSKAR|KIRLOS)\s*/i, '')
  // Hapus tipe kendaraan/peralatan — hanya jika masih ada teks setelahnya
  const typeStripped = s.replace(/^(FARM TRACTOR|TRACTOR|TRAKTOR|FORKLIFT DIESEL|FORKLIFT BATTERY|FORKLIFT|CRAWLER TRANSPORTER|LIGHT TOWER|COMBINE HARVESTER|GENSET CAP|GENSET)\s+/i, '')
  if (typeStripped.trim()) s = typeStripped
  // Buang varian/aksesoris di belakang model
  s = s.replace(/\s*\+\s*2CV$/i, '')
  s = s.replace(/\s+W\/\s*.*$/i, '')
  s = s.replace(/\s+WITH\s+.*$/i, '')
  s = s.replace(/\s+\+\s+.*$/, '')
  s = s.replace(/\s+STANDARD$/i, '')
    // Normalisasi spasi antara huruf dan angka (mis. "DC 35" -> "DC35")
    s = s.replace(/([A-Za-z])\s+(\d)/g, '$1$2')
    return s.trim() || m.trim()
}

/** Urutan job default untuk template (nama saja — bukan tipe enum). */
export const JOB_SEQUENCE = ['FGC', 'PS1', 'PS2', 'PS3']

/**
 * Normalisasi kode job baku:
 * 'PS1 (200 HM)' -> 'PS1', 'PS 1' -> 'PS1', 'FGC (50H)' -> 'FGC', 'PS2' -> 'PS2'
 */
export function standardJobKey(job?: string | null): string {
  if (!job) return ''
  const up = job.trim().toUpperCase()
  if (/^(NON-PS|NON\s*PS|REQ\s*SERVICE|SVC)/i.test(up)) return 'Non-PS'
  const m = up.match(/^(FGC|PS\s*\d+)/)
  if (m) return m[1].replace(/\s+/g, '')
  return up
}

/**
 * Laju HM efektif sebuah plan: nilai milik plan menang; bila plan belum punya,
 * pakai setelan unit (jam/hari & hari/minggu); bila unit juga belum punya, pakai
 * pengaturan global. Dipakai semua jalur proyeksi HM agar konsisten.
 */
export function resolveHmRate(
  plan?: Partial<Pick<ServicePlan, 'hoursPerDay' | 'daysPerWeek'>> | null,
  unit?: Pick<Unit, 'hoursPerDay' | 'daysPerWeek'> | null,
): { hoursPerDay: number; daysPerWeek: number } {
  const ref = getRefSettings()
  const planHours = Number(plan?.hoursPerDay)
  const planDays = Number(plan?.daysPerWeek)
  const unitHours = Number(unit?.hoursPerDay)
  const unitDays = Number(unit?.daysPerWeek)
  const hoursPerDay = planHours > 0 ? planHours : unitHours > 0 ? unitHours : ref.hoursPerDay
  const daysPerWeek = planDays > 0 ? Math.min(7, planDays) : unitDays > 0 ? Math.min(7, unitDays) : ref.daysPerWeek
  return {
    hoursPerDay: hoursPerDay > 0 ? Math.min(24, hoursPerDay) : 6,
    daysPerWeek: daysPerWeek > 0 ? daysPerWeek : 6,
  }
}

/**
 * Hitung plannedDate dari basis.
 * - 'time': baseDate + intervalMonths bulan (undefined bila tidak ada interval → pakai tanggal snapshot)
 * - 'hm':   today + ceil((hmInterval - unit.hm) / hoursPerDay)
 * - 'manual': undefined — tanggal diisi user
 */
export function computePlannedDate(
  p: Pick<ServicePlan, 'basis' | 'baseDate' | 'intervalMonths' | 'hmInterval' | 'hoursPerDay' | 'daysPerWeek'>,
  unit: Unit,
  today: string = todayISO(),
): string | undefined {
  const rate = resolveHmRate(p, unit)
  if (p.basis === 'time') {
    if (p.intervalMonths && p.intervalMonths > 0) return addMonths(p.baseDate, p.intervalMonths)
    return undefined
  }
  if (p.basis === 'hm') {
    const hoursPerDay = rate.hoursPerDay
    if (!p.hmInterval || hoursPerDay <= 0) return undefined
    // Hari kerja per minggu (default 6 hari/minggu bila tidak diset, rentang 1 - 7)
    const daysPerWeek = rate.daysPerWeek
    const hoursPerWeek = hoursPerDay * daysPerWeek
    // Logika Pintar +Hour Meter:
    // - Bila ada p.baseDate atau nilai merupakan penambahan (+Hour Meter dari pekerjaan sebelumnya, misal +150 HM, +200 HM, +250 HM):
    //   durasi dihitung langsung dari interval penambahan jam kerja tersebut dari baseDate.
    // - Bila tanpa baseDate dan hmInterval > unit.hm (legacy odometer target):
    //   selisih sisa hm = hmInterval - unit.hm.
    const unitHm = unit.hm || 0
    const deltaHm = (!p.baseDate && p.hmInterval > unitHm) || (p.hmInterval > unitHm && unitHm > 0 && p.hmInterval >= 800)
      ? p.hmInterval - unitHm
      : p.hmInterval
    const weeks = deltaHm / hoursPerWeek
    const gapDays = Math.ceil(weeks * 7)
    // Titik awal = baseDate (tanggal acuan dari pekerjaan sebelumnya), bukan today.
    return addDays(p.baseDate || today, gapDays)
  }
  return undefined
}

/** Default next-plan template: FGC = Delivery, PS1 +1 bln, PS2 +3 bln, PS3 +6 bln dari pekerjaan sebelumnya. */
export function nextPlanTemplate(db: DB, unit: Unit): Partial<ServicePlan> {
  const plans = db.servicePlans
    .filter((p) => p.unitId === unit.id)
    .sort((a, b) => a.plannedDate.localeCompare(b.plannedDate))
  const last = plans[plans.length - 1]

  if (!last) {
    return {
      job: 'FGC',
      basis: 'time',
      baseDate: unit.deliveryDate,
      plannedDate: unit.deliveryDate,
    }
  }
  const i = JOB_SEQUENCE.indexOf(standardJobKey(last.job))
  const nextJob = i < 0 ? 'PS1' : JOB_SEQUENCE[(i + 1) % JOB_SEQUENCE.length]
  const intervalMap: Record<string, number> = { FGC: 0, PS1: 1, PS2: 3, PS3: 6 }
  const months = intervalMap[nextJob] ?? 1
  // Lanjutkan basis pekerjaan terakhir: hm → +Hour Meter delta dari matrix (PS1→intervals[0], PS2→intervals[1]-intervals[0], dst), Jam/Hari 7, baseDate dari plannedDate terakhir.
  if (last.basis === 'hm') {
    const family = inferProductFamily(unit.model, unit.serial)
    const matrix = matrixFor(db, family)
    const jobIdx = JOB_SEQUENCE.indexOf(nextJob)
    let hmDelta: number | undefined = undefined
    if (matrix && jobIdx >= 0) {
      hmDelta = jobIdx === 0 ? matrix.intervals[0] : (matrix.intervals[jobIdx] - (matrix.intervals[jobIdx - 1] ?? 0))
    }
    return {
      job: nextJob,
      basis: 'hm',
      baseDate: last.plannedDate,
      hmInterval: hmDelta ?? 200,
      hoursPerDay: unit.hoursPerDay,
      daysPerWeek: unit.daysPerWeek,
      plannedDate: addMonths(last.plannedDate, months),
    }
  }
  return { job: nextJob, basis: 'time', baseDate: last.plannedDate, intervalMonths: months, plannedDate: addMonths(last.plannedDate, months) }
}

/**
 * Mengecek apakah tanggal rencana servis melewati batas masa garansi pabrik / prinsipal.
 * Standar garansi free service (FGC, PS1, PS2, PS3) = 12 bulan (365 hari) sejak Delivery Date.
 */
/**
 * Mendapatkan batas akhir resmi SLA SAP untuk sebuah paket service plan.
 * Prioritas:
 * 1. plan.sapPlanDate (resmi dari Excel SAP)
 * 2. Formula baku garansi pabrikan berdasarkan deliveryDate unit:
 *    - FGC: deliveryDate
 *    - PS1: deliveryDate + 1 bulan
 *    - PS2: deliveryDate + 4 bulan
 *    - PS3: deliveryDate + 10 bulan
 * 3. Fallback: plan.baseDate || plan.plannedDate
 */
export function getSapDeadline(plan: Partial<ServicePlan>, unit?: Partial<Unit> | null): string {
  if (plan.sapPlanDate && plan.sapPlanDate.trim()) return plan.sapPlanDate.trim().slice(0, 10);
  // Prioritaskan tanggal rencana resmi yang terjadwal di plan
  if (plan.plannedDate && plan.plannedDate.trim()) return plan.plannedDate.trim().slice(0, 10);
  if (plan.baseDate && plan.baseDate.trim()) return plan.baseDate.trim().slice(0, 10);
  const jobKey = (plan.job || plan.serviceType || '').trim().toUpperCase();
  if (unit?.deliveryDate) {
    const del = unit.deliveryDate.slice(0, 10);
    if (jobKey === 'FGC') return del;
    if (jobKey === 'PS1') return addMonths(del, 1);
    if (jobKey === 'PS2') return addMonths(del, 4);
    if (jobKey === 'PS3') return addMonths(del, 10);
  }
  return '';
}

export function checkWarrantyWindow(unit?: Unit | null, plan?: Partial<ServicePlan> | null): {
  isWarrantyJob: boolean
  isExceeded: boolean
  daysRemaining?: number
  deadlineDate?: string
  deadlineSource?: 'SAP' | 'BP'
  hmExceeded?: boolean
  warrantyHmLimit?: number | null
  unitHm?: number
  periodLabel?: string
  sourceDocKeys?: string[]
  bpMonths?: number | null
  bpEndDate?: string
  sapVsBpDays?: number
  sapVsBpMismatch?: boolean
} {
  if (!unit || (!unit.deliveryDate && !unit.warrantyEndDate) || !plan) {
    return { isWarrantyJob: false, isExceeded: false }
  }

  const jobUpper = (plan.job || '').toUpperCase().trim()
  const isWarrantyJob = /^(FGC|PS1|PS2|PS3)\b/i.test(jobUpper)
  if (!isWarrantyJob) {
    return { isWarrantyJob: false, isExceeded: false }
  }

  // Ketentuan garansi BP Net (bulan + batas HM, mana yang lebih dulu tercapai)
  const ref = getBpNetRefForUnit(unit.productFamily, unit.model, unit.serial)
  const warranty = ref.warranty
  const bpMonths = warranty?.months ?? null
  const warrantyStart = unit.warrantyStartDate || unit.deliveryDate

  // Batas akhir garansi: data SAP (warrantyEndDate) adalah acuan utama; fallback ke ketentuan BP lalu 12 bulan
  const sapDeadline = unit.warrantyEndDate || getEquipmentWarrantyEnd(unit.serial)
  const deadlineDate = sapDeadline || (warrantyStart ? addMonths(warrantyStart, bpMonths || 12) : '')
  const deadlineSource: 'SAP' | 'BP' = sapDeadline ? 'SAP' : 'BP'

  const targetDate = plan.plannedDate || todayISO()
  const dateExceeded = deadlineDate ? targetDate > deadlineDate : false
  const daysRemaining = deadlineDate ? diffDays(targetDate, deadlineDate) : undefined

  const bpEndDate = warrantyStart && bpMonths ? addMonths(warrantyStart, bpMonths) : undefined
  const sapVsBpDays = sapDeadline && bpEndDate ? diffDays(bpEndDate, sapDeadline) : undefined
  const sapVsBpMismatch = Boolean(sapVsBpDays !== undefined && Math.abs(sapVsBpDays) > 10)

  const hmLimit = warranty?.hmLimit ?? null
  const unitHm = Number(unit.hm) || 0
  const hmExceeded = Boolean(hmLimit !== null && hmLimit !== undefined && unitHm > 0 && unitHm >= hmLimit)
  const isExceeded = dateExceeded || hmExceeded

  return {
    isWarrantyJob,
    isExceeded,
    daysRemaining,
    deadlineDate,
    deadlineSource,
    hmExceeded,
    warrantyHmLimit: hmLimit,
    unitHm,
    periodLabel: warranty?.periodLabel,
    sourceDocKeys: warranty?.docKeys,
    bpMonths,
    bpEndDate,
    sapVsBpDays,
    sapVsBpMismatch,
  }
}

// ---------------------------------------------------------------- service matrix

export function inferProductFamily(model: string, serial: string = '', customerName: string = ''): string {
  if (customerName && (customerName.toLowerCase() === 'rental' || customerName.toLowerCase().startsWith('rental'))) {
    return 'Rental Fleet'
  }
  const m = (model || '').toUpperCase()
  const s = (serial || '').toUpperCase()
  if (m.includes('FD') || m.includes('FB') || m.includes('FORKLIFT') || m.includes('FH') || s.includes('FD') || s.includes('FB')) return 'Komatsu Forklift'
    if (m.includes('MX') || m.includes('MU') || m.includes('M95') || m.includes('M85') || m.includes('M10') || m.includes('M60') || m.includes('M70') || m.includes('B24') || m.includes('L32') || m.includes('L36') || m.includes('L38') || m.includes('L40') || m.includes('L44') || m.includes('L50') || m.includes('DC') || m.includes('KUBOTA') || m.includes('TRACTOR') || m.includes('HARVESTER') || s.includes('B24') || s.includes('MX') || s.includes('L40')) return 'Kubota'
    if (m.includes('WPG') || m.includes('EGS') || m.includes('KOMGENS') || s.includes('EGS') || s.includes('WPG')) return 'Komatsu Genset'
    if (m.includes('WS') || m.includes('KG') || m.includes('KIRLOS') || s.includes('KG')) return 'Kirloskar Genset'
    if (m.includes('LTFH') || m.includes('TOWER') || m.includes('LTM') || m.includes('AM-LT') || s.includes('LT')) return 'Towerlamp'
    if (m.includes('BP') || m.includes('ATEX') || m.includes('ATX') || m.includes('TRANSPORTER') || s.includes('BP') || s.includes('ATEX') || s.includes('ATX')) return 'ATEX Transporter'
    if (m.includes('AUTOLUBE') || m.includes('AUTOFIRE') || m.includes('HIAB') || m.includes('JG')) return 'Non-Periodic'
    return 'Komatsu Forklift'
}

export interface FamilyWorkProfile {
  hoursPerDay: number
  daysPerWeek: number
  description: string
  typicalInterval: string
}

export const FAMILY_WORK_PROFILES: Record<string, FamilyWorkProfile> = {
  'Komatsu Forklift': {
    hoursPerDay: 7,
    daysPerWeek: 6,
    description: 'Operasi Pergudangan & Pabrik (1-2 Shift)',
    typicalInterval: '200H / 600H / 1200H',
  },
  'Kubota': {
    hoursPerDay: 8,
    daysPerWeek: 6,
    description: 'Traktor & Harvester Pertanian/Perkebunan',
    typicalInterval: '50H / 200H / 400H / 800H',
  },
  'Komatsu Genset': {
    hoursPerDay: 16,
    daysPerWeek: 7,
    description: 'Pembangkit Listrik Kontinyu / Heavy Duty',
    typicalInterval: '250H / 500H / 1000H',
  },
  'Kirloskar Genset': {
    hoursPerDay: 16,
    daysPerWeek: 7,
    description: 'Pembangkit Listrik Diesel Kontinyu',
    typicalInterval: '250H / 500H / 1000H',
  },
  'Towerlamp': {
    hoursPerDay: 10,
    daysPerWeek: 7,
    description: 'Penerangan Site Proyek Malam Hari',
    typicalInterval: '250H / 500H',
  },
  'ATEX Transporter': {
    hoursPerDay: 6,
    daysPerWeek: 5,
    description: 'Kendaraan Angkut Khusus Industri',
    typicalInterval: '250H / 500H',
  },
  'Rental Fleet': {
    hoursPerDay: 8,
    daysPerWeek: 6,
    description: 'Armada Rental Rutin Operasional',
    typicalInterval: '250H / 500H',
  },
}

export function getFamilyWorkProfile(family?: string): FamilyWorkProfile {
  if (family && FAMILY_WORK_PROFILES[family]) {
    return FAMILY_WORK_PROFILES[family]
  }
  return {
    hoursPerDay: 7,
    daysPerWeek: 6,
    description: 'Profil Operasional Standar',
    typicalInterval: '250H / 500H',
  }
}

export function matrixFor(db: DB, family: string): ServiceMatrixEntry | undefined {
  const f = family.trim().toLowerCase()
  return db.serviceMatrix.find((m) => m.productFamily.toLowerCase() === f)
}

/** Next HM service point: smallest matrix interval strictly greater than current HM. */
export function nextHmTarget(matrix: ServiceMatrixEntry, currentHm: number): { interval: number; index: number } | undefined {
  const i = matrix.intervals.findIndex((h) => h > currentHm)
  return i < 0 ? undefined : { interval: matrix.intervals[i], index: i }
}

export function serviceTypeLabelForHmIndex(matrix: ServiceMatrixEntry, index: number): string {
  return matrix.labels?.[index] ?? `PS${index + 1}`
}

/**
 * Mencari Tanggal Acuan (Base Date) secara rolling / berantai (Chained Service)
 * berdasarkan pekerjaan servis sebelumnya dari unit yang bersangkutan.
 * - PS3 mengacu pada tanggal PS2 (atau PS1/FGC/deliveryDate).
 * - PS2 mengacu pada tanggal PS1 (atau FGC/deliveryDate).
 * - PS1 mengacu pada tanggal FGC atau deliveryDate.
 * - FGC mengacu pada deliveryDate.
 */
export function resolveChainedBaseDate(
  db: DB,
  plan: ServicePlan,
  unit?: Unit,
): { date: string; sourceLabel: string } {
  const existingPlans = db.servicePlans
    .filter(
      (p) =>
        p.id !== plan.id &&
        ((unit && p.unitId === unit.id) ||
          (plan.serial && p.serial && p.serial.toUpperCase() === plan.serial.toUpperCase())),
    )
    .sort((a, b) => a.plannedDate.localeCompare(b.plannedDate))

  const j = (plan.job || '').toUpperCase().trim()

  if (j.includes('PS3')) {
    const prev =
      existingPlans.filter((p) => p.job.toUpperCase().includes('PS2')).pop() ||
      existingPlans.filter((p) => p.job.toUpperCase().includes('PS1')).pop() ||
      existingPlans.filter((p) => p.job.toUpperCase().includes('FGC')).pop()
    if (prev?.plannedDate) return { date: prev.plannedDate, sourceLabel: `Servis ${prev.job}` }
  } else if (j.includes('PS2')) {
    const prev =
      existingPlans.filter((p) => p.job.toUpperCase().includes('PS1')).pop() ||
      existingPlans.filter((p) => p.job.toUpperCase().includes('FGC')).pop()
    if (prev?.plannedDate) return { date: prev.plannedDate, sourceLabel: `Servis ${prev.job}` }
  } else if (j.includes('PS1')) {
    const prev = existingPlans.filter((p) => p.job.toUpperCase().includes('FGC')).pop()
    if (prev?.plannedDate) return { date: prev.plannedDate, sourceLabel: `Servis ${prev.job}` }
    if (unit?.deliveryDate) return { date: unit.deliveryDate, sourceLabel: 'Delivery Date Unit' }
  } else if (j.includes('FGC')) {
    if (unit?.deliveryDate) return { date: unit.deliveryDate, sourceLabel: 'Delivery Date Unit' }
  } else {
    const prev =
      existingPlans.filter((p) => p.plannedDate <= plan.plannedDate).pop() ||
      existingPlans[existingPlans.length - 1]
    if (prev?.plannedDate) return { date: prev.plannedDate, sourceLabel: `Servis ${prev.job}` }
  }

  if (unit?.deliveryDate) return { date: unit.deliveryDate, sourceLabel: 'Delivery Date Unit' }
  if (plan.baseDate) return { date: plan.baseDate, sourceLabel: 'Base Date Plan' }
  return { date: plan.plannedDate, sourceLabel: 'Planned Date Saat Ini' }
}

/**
 * Mendapatkan interval delta Hour Meter (HM) secara dinamis sesuai matriks servis pabrik
 * dan jenis pekerjaan (job) unit tersebut.
 */
export function resolveMatrixHmInterval(
  db: DB,
  plan: ServicePlan,
  unit?: Unit,
): { interval: number; jobLabel: string } {
  const model = unit?.model || plan.unitModel || ''
  const serial = unit?.serial || plan.serial || ''
  const inferred = inferProductFamily(model, serial)
  let family = unit?.productFamily || inferred
  let matrix = matrixFor(db, family)
  if ((!matrix || !matrix.intervals || matrix.intervals.length === 0) && inferred && inferred !== family) {
    matrix = matrixFor(db, inferred)
    family = inferred
  }
  const j = (plan.job || '').toUpperCase().trim()

  let jobIdx = -1
  const psMatch = j.match(/\bPS(\d+)\b/i)
  if (psMatch) {
    jobIdx = parseInt(psMatch[1], 10) - 1
  } else if (j.includes('FGC') || j.includes('INITIAL')) {
    jobIdx = 0
  }

  let interval = 250
  if (matrix && matrix.intervals && matrix.intervals.length > 0 && jobIdx >= 0) {
    const clampedIdx = Math.min(jobIdx, matrix.intervals.length - 1)
    const val =
      clampedIdx === 0
        ? matrix.intervals[0]
        : matrix.intervals[clampedIdx] - matrix.intervals[clampedIdx - 1]
    if (val && val > 0) interval = val
  } else {
    const matchHm = j.match(/\b(\d+)\s*HM\b/i)
    if (matchHm) interval = Number(matchHm[1])
  }

  const jobLabel = psMatch
    ? `PS${psMatch[1]} (+${interval} HM)`
    : j
    ? `${j} (+${interval} HM)`
    : `+${interval} HM`
  return { interval, jobLabel }
}

/**
 * Mendapatkan interval waktu servis (bulan / hari) secara dinamis sesuai siklus servis berkala:
 * - FGC = Delivery
 * - PS1 = +1 bulan dari pekerjaan sebelumnya (FGC)
 * - PS2 = +3 bulan dari pekerjaan sebelumnya (PS1)
 * - PS3 = +6 bulan dari pekerjaan sebelumnya (PS2)
 */
export function resolveJobTimeInterval(
  plan: ServicePlan,
  _baseMode: 'chained' | 'keep' | 'today' | 'custom' = 'chained',
): { months: number; days?: number; label: string } {
  const j = (plan.job || '').toUpperCase().trim()

  if (j.includes('PS3')) {
    return { months: 6, label: '+6 Bulan' }
  }
  if (j.includes('PS2')) {
    return { months: 3, label: '+3 Bulan' }
  }
  if (j.includes('PS1')) {
    return { months: 1, label: '+1 Bulan' }
  }
  if (j.includes('FGC') || j.includes('INITIAL')) {
    return { months: 0, days: 0, label: 'Delivery' }
  }

  // Coba cari pola angka bulan dari nama job jika ada (misal: "6 MONTH", "3 BULAN")
  const mMatch = j.match(/(\d+)\s*(MONTH|BLN|BULAN)/i)
  if (mMatch) {
    const m = parseInt(mMatch[1], 10)
    if (m > 0) return { months: m, label: `+${m} Bulan` }
  }

  return { months: 1, label: '+1 Bulan' }
}

/**
 * Mengambil daftar suku cadang dan kuantiti eksak dari Service Matrix (Revis_Matrix_Parts...)
 * berdasarkan model unit dan interval/tipe pekerjaan (PS1, PS2, PS3, FGC, dll).
 */
export function getMatrixPartsForPlan(
  db: DB,
  plan: ServicePlan,
  unit?: Unit,
): { material: string; itc?: string; description: string; qty: number; uom?: string; remarks?: string; support?: string }[] {
  const rawModel = (unit?.model || plan.unitModel || '').toUpperCase().trim()
  const baseModel = rawModel.includes('/') ? rawModel.split('/')[0].trim() : rawModel

  // Alias model unit → model matrix (penamaan unit di lapangan beda dari matrix)
  const MODEL_ALIAS: Record<string, string> = {
    '69WS50': 'KG62.5W',
    '110WS50': 'KG100W',
    '220WS50': 'KG220WS',
    '91WS50': 'KG82.5W',
    'L3228': 'L3218',
    'L4028': 'L3218',
    'B2440S': 'B2440',
    'WPG1400B7': 'EGS1200-6',
    'BP521LADE-MOD': 'BP511',
    'BP521LADE-W': 'BP511',
    'BP521': 'BP511',
    'ATEX': 'BP511',
    'ATX': 'BP511',
    'M8540': 'M9540',
    'DC35-PRO': 'DC70',
    'DC35': 'DC70',
    'FD150E-8': 'FD100-8',
    'AM-LTF76-6D-KSS500': 'AM-LTM-4000KS',
    'EGS120-8': 'EGS120-6',
  }
  let resolvedModel = MODEL_ALIAS[rawModel] || MODEL_ALIAS[baseModel] || baseModel
  if (resolvedModel.includes('ATEX') || resolvedModel.includes('ATX')) {
    resolvedModel = 'BP511'
  }

  const inferred = inferProductFamily(unit?.model || plan.unitModel || '', unit?.serial || plan.serial || '')
  let family = unit?.productFamily || inferred

  // Cari seluruh matriks kandidat (famili unit atau famili inferred)
  const candidateFams = db.serviceMatrix.filter(
    (m) =>
      m.productFamily.toLowerCase() === family.toLowerCase() ||
      (inferred && m.productFamily.toLowerCase() === inferred.toLowerCase())
  )

  // Prioritas 1: Matriks dalam kandidat famili yang memiliki baris untuk model ini
  let matrix = candidateFams.find((m) =>
    m.rows?.some((r) => {
      const uM = (r.unitModel || '').toUpperCase().trim()
      return resolvedModel.includes(uM) || uM.includes(resolvedModel)
    })
  )

  // Prioritas 2: Cari di Rental Fleet jika model ada di Rental Fleet matrix
  if (!matrix) {
    const rentalMatrix = db.serviceMatrix.find((m) => m.productFamily.toLowerCase() === 'rental fleet')
    if (
      rentalMatrix?.rows?.some((r) => {
        const uM = (r.unitModel || '').toUpperCase().trim()
        return resolvedModel.includes(uM) || uM.includes(resolvedModel)
      })
    ) {
      matrix = rentalMatrix
      family = 'Rental Fleet'
    }
  }

  // Prioritas 3: Cari di SELURUH serviceMatrix jika model terdaftar di family lain
  if (!matrix) {
    matrix = db.serviceMatrix.find((m) =>
      m.rows?.some((r) => {
        const uM = (r.unitModel || '').toUpperCase().trim()
        return resolvedModel.includes(uM) || uM.includes(resolvedModel)
      })
    )
  }

  // Prioritas 4: Fallback ke matriks pertama dari famili unit
  if (!matrix) {
    matrix = candidateFams[0] || db.serviceMatrix.find((m) => m.productFamily.toLowerCase() === family.toLowerCase())
  }

  if (!matrix || !matrix.rows || matrix.rows.length === 0) return []

  const jobStr = (plan.serviceType || plan.job || '').toUpperCase().trim()

  // Pekerjaan non-periodik (Call service, FGC, Trouble Warranty) tidak memiliki spare part otomatis dari matrix.
  // Spare part untuk pekerjaan ini hanya ada jika di-input manual oleh pengguna.
  const isExcludedJob =
    jobStr.includes('FGC') ||
    jobStr.includes('FIRST GENERAL CHECK') ||
    jobStr.includes('CALL') ||
    jobStr.includes('PANGGILAN') ||
    jobStr.includes('TROUBLE') ||
    jobStr.includes('CLAIM') ||
    (jobStr.includes('WARRANTY') && !jobStr.includes('PS'))

  if (isExcludedJob) return []

  // 1. Tentukan target interval dari job — PRIORITAS: mapping PS dari matrix (ikuti matrix sebagai acuan)
  let targetInterval: number | undefined = undefined
  if (jobStr.includes('PS1') || jobStr.includes('INITIAL')) {
    targetInterval = matrix.intervals[0]
  } else if (jobStr.includes('PS2')) {
    targetInterval = matrix.intervals[1] || matrix.intervals[0]
  } else if (jobStr.includes('PS3')) {
    targetInterval = matrix.intervals[2] || matrix.intervals[1] || matrix.intervals[0]
  } else if (jobStr.includes('PS4')) {
    targetInterval = matrix.intervals[3] || matrix.intervals[2]
  } else if (jobStr.includes('PS5')) {
    targetInterval = matrix.intervals[4] || matrix.intervals[3]
  } else if (jobStr.includes('PS6')) {
    targetInterval = matrix.intervals[5] || matrix.intervals[4]
  } else if (jobStr.includes('PM')) {
    targetInterval = matrix.intervals.find((i) => [250, 500, 600].includes(i)) || matrix.intervals[0]
  } else if (plan.hmInterval && matrix.intervals.includes(plan.hmInterval)) {
    // Fallback: job bukan PS standar namun hmInterval cocok dengan interval matrix
    targetInterval = plan.hmInterval
  } else {
    const numMatch = jobStr.match(/\b(\d+)\s*(?:HM)?\b/)
    if (numMatch) {
      const num = parseInt(numMatch[1], 10)
      targetInterval = matrix.intervals.find((i) => i === num)
    }
  }

  // Jika bukan servis berkala atau tidak ada interval matrix yang cocok, jangan isi part otomatis!
  if (targetInterval === undefined) {
    return []
  }

  // 2. Filter baris model yang cocok
  let matchedRows = matrix.rows.filter((r) => {
    if (!r.unitModel || r.unitModel === 'All Models') return false
    const uM = r.unitModel.toUpperCase().trim()
    return (
      resolvedModel.includes(uM) ||
      uM.includes(resolvedModel) ||
      (resolvedModel === 'ATEX' && (uM.includes('BP') || uM.includes('ATEX')))
    )
  })

  // Buang baris placeholder/template (material kosong atau "Material" / "Material Description")
  matchedRows = matchedRows.filter((r) => {
    const m = (r.material || '').trim().toUpperCase()
    const d = (r.description || '').trim().toUpperCase()
    if (!m) return false
    if (m === 'MATERIAL' || d === 'MATERIAL DESCRIPTION' || d === 'DESCRIPTION') return false
    return true
  })

  // Jika tidak ada yang cocok model persis, coba match per kata/prefix
  if (matchedRows.length === 0) {
    matchedRows = matrix.rows.filter((r) => {
      if (!r.unitModel || r.unitModel === 'All Models') return true
      const prefix = r.unitModel.split(/[-_\s]/)[0]
      return prefix && resolvedModel.includes(prefix)
    })
  }
  // JANGAN fallback ke semua baris — model yang tidak ada di matrix = PN belum tersedia.
  // (Fallback ke semua baris menghasilkan part dari model lain yang salah/menyesatkan.)

  // 3. Filter baris yang sesuai dengan target interval
  if (targetInterval !== undefined) {
    const intervalMatched = matchedRows.filter(
      (r) => r.intervals && r.intervals.length > 0 && r.intervals.includes(targetInterval!),
    )
    if (intervalMatched.length > 0) {
      matchedRows = intervalMatched
    }
    // Jika tidak ada part yang spesifik untuk interval ini (misal unit elektrik FB hanya di 1200H),
    // gunakan seluruh part model yang tersedia agar list part tidak kosong
    else if (matchedRows.length > 0 && (!intervalMatched || intervalMatched.length === 0)) {
      // pertahankan matchedRows
    }
  }

  // 4. Kembalikan part dengan Qty eksak dari matriks (tanpa modifikasi dummy)
  return matchedRows.map((r) => ({
    material: r.material,
    itc: r.itc,
    description: r.description,
    qty: Number(r.qty) > 0 ? Number(r.qty) : 1,
    uom: r.uom || 'PC',
    remarks: r.remarks,
    support: r.support,
  }))
}

/**
 * Memeriksa apakah support part ditanggung oleh Bina Pertiwi / Principal (termasuk sinonim principal, pricipal, prinsipal, bp, dll).
 * Aturan: By Principal = By Bina Pertiwi (tanggung jawab internal).
 */
export function isBpOrPrincipalSupport(support?: string | null): boolean {
  if (!support) return true
  const s = support.toLowerCase()
  return (
    !s.includes('customer') ||
    s.includes('bina pertiwi') ||
    s.includes('bp') ||
    s.includes('principal') ||
    s.includes('pricipal') ||
    s.includes('prinsipal')
  )
}

/**
 * Memeriksa apakah support part murni disediakan oleh Customer / Pelanggan (bukan BP / Principal).
 */
export function isCustomerSupport(support?: string | null): boolean {
  if (!support) return false
  const s = support.toLowerCase()
  return (
    s.includes('customer') &&
    !s.includes('bina pertiwi') &&
    !s.includes('principal') &&
    !s.includes('pricipal') &&
    !s.includes('prinsipal')
  )
}

/**
 * Menentukan status part: '(Free)' atau '(Disediakan user)' berdasarkan support matrix, jenis pekerjaan (job), dan deskripsi part.
 */
export function getPartSupportTag(support?: string, job?: string, description?: string): string {
  const s = (support || '').toLowerCase()
  const j = (job || '').toUpperCase()
  const d = (description || '').toLowerCase()

  // 1. Cek explicit support string dari Service Matrix
  if (
    s.includes('support by') ||
    s.includes('free') ||
    s.includes('bina pertiwi') ||
    s.includes('principal') ||
    s.includes('pricipal') ||
    s.includes('prinsipal') ||
    s.includes('komatsu') ||
    s.includes('kirloskar')
  ) {
    if (s.includes('ps1') && !s.includes('ps2') && !s.includes('ps3')) {
      return j.includes('PS1') || j.includes('INITIAL') ? '(Free)' : '(Disediakan user)'
    }
    if (s.includes('ps1-ps3')) {
      return j.includes('PS1') || j.includes('PS2') || j.includes('PS3') || j.includes('INITIAL')
        ? '(Free)'
        : '(Disediakan user)'
    }
    return '(Free)'
  }

  if (s.includes('customer') || s.includes('user') || s.includes('provide by')) {
    return '(Disediakan user)'
  }

  // 2. Fallback cerdas jika support tidak ditentukan di matriks:
  // Selama servis garansi / rutin (PS1, PS2, PS3):
  const isWarrantyPS = j.includes('PS1') || j.includes('PS2') || j.includes('PS3') || j.includes('INITIAL')

  // Prioritaskan komponen filter / element / cartridge (termasuk Cartridge Oil Filter, Fuel Filter, Hydraulic Filter, dsb):
  if (d.includes('filter') || d.includes('element') || d.includes('cartridge')) {
    return isWarrantyPS ? '(Free)' : '(Disediakan user)'
  }

  // Cairan pelumas / oli / coolant / solar / grease disediakan oleh customer / user:
  if (d.includes('oil') || d.includes('oli') || d.includes('lubricant') || d.includes('coolant') || d.includes('solar') || d.includes('grease')) {
    return '(Disediakan user)'
  }

  return '(Disediakan user)'
}

/**
 * Format nama part agar rapi dan mudah dibaca di pesan WhatsApp
 */
export function formatCleanPartName(desc: string): string {
  if (!desc) return 'Spare Part'
  let clean = desc
    .replace(/,([^\s])/g, ', $1')
    .replace(/\s+/g, ' ')
    .trim()

  // Rapikan format kapitalisasi jika ALL CAPS
  if (clean === clean.toUpperCase()) {
    clean = clean
      .toLowerCase()
      .replace(/(?:^|\s|\/|\(|\))\S/g, (a) => a.toUpperCase())
      .replace(/\bAssy\b/gi, 'Assy')
      .replace(/\bOil\b/gi, 'Oil')
      .replace(/\bUdt13\b/gi, 'UDT13')
      .replace(/\bKubota\b/gi, 'Kubota')
      .replace(/\bPc\b/gi, 'PC')
  }

  return clean
}

/**
 * Format ringkasan kebutuhan suku cadang untuk pesan WhatsApp dengan penanda (Free) atau (Disediakan user)
 */

// ---------------------------------------------------------------- horizons

export type HorizonKey = 'overdue' | 'thisWeek' | 'week2' | 'week3' | 'week4' | 'later'
export const HORIZON_ORDER: HorizonKey[] = ['overdue', 'thisWeek', 'week2', 'week3', 'week4', 'later']
export const HORIZON_LABEL: Record<HorizonKey, string> = {
  overdue: 'Overdue',
  thisWeek: 'Minggu ini',
  week2: 'Minggu 2',
  week3: 'Minggu 3',
  week4: 'Minggu 4',
  later: 'Bulan depan+',
}

export function horizonFor(date: string, today: string = todayISO()): HorizonKey {
  if (date < today) return 'overdue'
  const ws = startOfWeek(today)
  if (date < addDays(ws, 7)) return 'thisWeek'
  if (date < addDays(ws, 14)) return 'week2'
  if (date < addDays(ws, 21)) return 'week3'
  if (date < addDays(ws, 28)) return 'week4'
  return 'later'
}

// ---------------------------------------------------------------- stats (dashboard/reports)

export function serviceStats(db: DB, today: string = todayISO()) {
  const totalUnits = db.units.length
  const totalPlans = db.servicePlans.length
  const servicedIds = new Set(db.servicePlans.filter((p) => p.status === 'done').map((p) => p.unitId))
  const servicedCount = servicedIds.size

  // Hitungan berbasis PLAN — saling eksklusif & konsisten dengan totalPlans
  // Konsep user (2026-09-06): done = job di bawah plan terkecil asli (sudah dikerjakan) + status done eksplisit.
  // Terjadwal = plan asli future; Overdue = plan asli past (belum dikerjakan); In-progress = sedang dikerjakan.
  const jobRank = (j?: string): number => {
    const up = (j || '').toUpperCase()
    if (up.includes('PS3')) return 3
    if (up.includes('PS2')) return 2
    if (up.includes('PS1')) return 1
    return 0 // FGC / lainnya
  }
  // Plan asli = bukan auto-filled (dari data upload/seed). Auto-filled = diisi ensureFullChain.
  const isOriginal = (p: ServicePlan) => !p.autoFilled
  // Plan yang eksplisit done (dari data upload: TECO/completion, atau user tandai selesai)
  const isExplicitDone = (p: ServicePlan) => p.status === 'done'
  // Per unit: job terkecil dari plan ASLI → semua job di bawahnya = done (implisit, sudah dikerjakan)
  const minOriginalRank = new Map<string, number>()
  for (const p of db.servicePlans) {
    if (!p.unitId || !isOriginal(p)) continue
    const r = jobRank(p.job)
    const cur = minOriginalRank.get(p.unitId) ?? 99
    if (r < cur) minOriginalRank.set(p.unitId, r)
  }
  const isImplicitDone = (p: ServicePlan) => {
    if (!p.unitId) return false
    const min = minOriginalRank.get(p.unitId)
    return min !== undefined && jobRank(p.job) < min
  }
  const isDone = (p: ServicePlan) => isExplicitDone(p) || isImplicitDone(p)

  // Kategori saling eksklusif
  const plansDone = db.servicePlans.filter(isDone).length
  const plansInProgress = db.servicePlans.filter((p) => p.status === 'in-progress').length
  const plansOverdue = db.servicePlans.filter((p) => !isDone(p) && p.status !== 'in-progress' && effDate(db, p, today) < today).length
    const plansTerjadwal = db.servicePlans.filter((p) => !isDone(p) && p.status !== 'in-progress' && effDate(db, p, today) >= today).length
  // Service Coverage = done / (done + overdue) — dari pekerjaan yang sudah masuk waktu service
  const serviceCoverage = plansDone + plansOverdue ? Math.round((plansDone / (plansDone + plansOverdue)) * 100) : null

  // Alias untuk kompatibilitas nama lama
  const plansServiced = plansDone
  const plansBelum = plansTerjadwal + plansOverdue
  const plansPlanned = plansTerjadwal
  const plansPending = plansOverdue

  const openPlans = db.servicePlans.filter((p) => !isDone(p))
  // Horizon hanya hitung plan yang BELUM dikerjakan (Terjadwal + Overdue) — konsisten dengan KPI.
  const horizonPlans = db.servicePlans.filter((p) => !isDone(p) && p.status !== 'in-progress')
  const byHorizon = Object.fromEntries(HORIZON_ORDER.map((h) => [h, 0])) as Record<HorizonKey, number>
  const overduePlans: ServicePlan[] = []
  for (const p of horizonPlans) {
      const h = horizonFor(effDate(db, p, today), today)
      byHorizon[h]++
      if (h === 'overdue') overduePlans.push(p)
    }

  const readyOpen = openPlans.filter((p) => p.partStatus === 'ready')
  const notReadyOpen = openPlans.filter((p) => p.partStatus && p.partStatus !== 'ready')
  const readinessBase = readyOpen.length + notReadyOpen.length
  const readiness = readinessBase ? Math.round((readyOpen.length / readinessBase) * 100) : null

  const partGapPlans = db.servicePlans.filter(
      (p) => p.status !== 'done' && p.partStatus && p.partStatus !== 'ready' && (horizonFor(effDate(db, p, today), today) === 'thisWeek' || horizonFor(effDate(db, p, today), today) === 'week2'),
    )

  return {
    totalUnits,
    totalPlans,
    servicedCount,
    serviceRate: totalPlans ? Math.round((plansServiced / totalPlans) * 100) : 0,
    notServiced: totalUnits - servicedCount,
    serviceCoverage,
    // Hitungan berbasis plan
    plansDone,
    plansPlanned,
    plansPending,
    plansInProgress,
    plansServiced,
    plansOverdue,
    plansBelum,
    plansTerjadwal,
    byHorizon,
    overduePlans,
    readiness,
    readyOpen,
    notReadyOpen,
    partGapPlans,
  }
}

// ---------------------------------------------------------------- part aggregation (spare parts)

export interface PartLine {
  material: string
  description: string
  qty: number
}

export function aggregateLines(reqs: PartRequirement[]): PartLine[] {
  const map = new Map<string, PartLine>()
  for (const r of reqs) {
    const cur = map.get(r.material)
    if (cur) cur.qty += r.qty
    else map.set(r.material, { material: r.material, description: r.description, qty: r.qty })
  }
  return [...map.values()].sort((a, b) => a.material.localeCompare(b.material))
}

/** Per-plan lines including the plan context. */
export function planLabel(db: DB, plan: ServicePlan): string {
  const unit = db.units.find((u) => u.id === plan.unitId)
  return `${plan.job} · ${unit?.model ?? '?'} · ${plan.plannedDate}`
}

// ---------------------------------------------------------------- area clustering & smart routing

export const HO_JAKARTA_REGEX =
  /(GEDUNG|OFFICE|SUDIRMAN|KAV|JAKARTA|BEKASI|SENAYAN|DKI|KEMAYORAN|TANAH\s+ABANG|KARET\s+TENGSIN|MELAWAI|KEBAYORAN|MATRAMAN|UTAN\s+KAYU|CITRA\s+TOWER|WISMA\s+46|KOTA\s+BNI|JL\.\s+RAYA|JL\s+SUNAN|JL\s+UTAN|SCBD|PULOGADUNG|SLIPI|BINTARO|BSD|TB\s+SIMATUPANG|KUNINGAN|RASUNA\s+SAID)/i

export const LONG_ADDRESS_REGEX =
  /\b(jl\.?|jalan|gang|gg\.?|komplek|blok|rt\.?\s*\d+|rw\.?\s*\d+|kel\.?|kec\.?|no\.\s*\d+)\b/i

export const BRANCH_HUB_MAP: Record<string, { city: string; zone: string; province: string }> = {
  PLB: { city: 'Palembang', zone: 'Zona Palembang', province: 'Sumatera Selatan' },
  SDP: { city: 'Sidrap', zone: 'Zona Sidrap', province: 'Sulawesi Selatan' },
  BJM: { city: 'Banjarmasin', zone: 'Zona Banjarmasin', province: 'Kalimantan Selatan' },
  TBT: { city: 'Tebing Tinggi', zone: 'Zona Tebing Tinggi', province: 'Sumatera Utara' },
  BLP: { city: 'Balikpapan', zone: 'Zona Balikpapan', province: 'Kalimantan Timur' },
  SMD: { city: 'Samarinda', zone: 'Zona Samarinda', province: 'Kalimantan Timur' },
  PKB: { city: 'Pekanbaru', zone: 'Zona Pekanbaru', province: 'Riau' },
  SBY: { city: 'Surabaya', zone: 'Zona Surabaya', province: 'Jawa Timur' },
  JKT: { city: 'Jakarta', zone: 'Zona Jakarta', province: 'DKI Jakarta' },
  FRP: { city: 'Timika', zone: 'Zona Timika', province: 'Papua' },
  ADR: { city: 'Tabalong', zone: 'Zona Tabalong', province: 'Kalimantan Selatan' },
  SPT: { city: 'Sampit', zone: 'Zona Sampit', province: 'Kalimantan Tengah' },
  MDN: { city: 'Medan', zone: 'Zona Medan', province: 'Sumatera Utara' },
  PDG: { city: 'Padang', zone: 'Zona Padang', province: 'Sumatera Barat' },
  LMK: { city: 'Lampung', zone: 'Zona Lampung', province: 'Lampung' },
  JMB: { city: 'Jambi', zone: 'Zona Jambi', province: 'Jambi' },
  BKL: { city: 'Bengkulu', zone: 'Zona Bengkulu', province: 'Bengkulu' },
  PGP: { city: 'Pangkalpinang', zone: 'Zona Bangka', province: 'Bangka Belitung' },
  TJP: { city: 'Tanjung Pandan', zone: 'Zona Belitung', province: 'Bangka Belitung' },
  PTK: { city: 'Pontianak', zone: 'Zona Pontianak', province: 'Kalimantan Barat' },
  PKY: { city: 'Palangkaraya', zone: 'Zona Palangkaraya', province: 'Kalimantan Tengah' },
  MKS: { city: 'Makassar', zone: 'Zona Makassar', province: 'Sulawesi Selatan' },
  MND: { city: 'Manado', zone: 'Zona Manado', province: 'Sulawesi Utara' },
  KDI: { city: 'Kendari', zone: 'Zona Kendari', province: 'Sulawesi Tenggara' },
  PAL: { city: 'Palu', zone: 'Zona Palu', province: 'Sulawesi Tengah' },
  SOQ: { city: 'Sorong', zone: 'Zona Sorong', province: 'Papua Barat' },
  JYP: { city: 'Jayapura', zone: 'Zona Jayapura', province: 'Papua' },
  SMG: { city: 'Semarang', zone: 'Zona Semarang', province: 'Jawa Tengah' },
  BDG: { city: 'Bandung', zone: 'Zona Bandung', province: 'Jawa Barat' },
}

export function cleanLocationTitleCase(name: string): string {
  const parts = name.trim().split(/\s+/)
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(' ')
}

export const SOUTH_SUMATRA_LOCATIONS = new Set([
  'Palembang',
  'Muara Enim',
  'Tanjung Enim',
  'Lahat',
  'Sekayu',
  'Banyuasin',
  'Sungai Lilin',
  'Bayung Lencir',
  'Ogan Ilir',
  'Kayuagung',
  'Baturaja',
  'Pali',
  'Prabumulih',
  'Lampung',
  'Jambi',
  'Bengkulu',
  'Bangka',
  'Belitung',
  'Lubuk Linggau',
])

export const KALIMANTAN_TIMUR_LOCATIONS = new Set([
  'Balikpapan',
  'Samarinda',
  'Kutai Timur',
  'Sangatta',
  'Kutai Kartanegara',
  'Bontang',
  'Berau',
  'Bulungan',
  'Nunukan',
  'Tarakan',
  'Pasir',
  'Penajam',
  'Kutai Barat',
  'Mahakam Ulu',
  'Malinau',
  'Tana Tidung',
])

export interface CitySiteRule {
  pattern: RegExp
  loc: string
  zone: string
}

export const INDONESIA_CITY_SITE_RULES: CitySiteRule[] = [
  // 1. Kalimantan Timur & Kalimantan Utara (BLP / SMD)
  { pattern: /\bbalikpapan\b/i, loc: 'Balikpapan', zone: 'Zona Balikpapan' },
  { pattern: /\b(samarinda|temindung|sungai pinang)\b/i, loc: 'Samarinda', zone: 'Zona Samarinda' },
  { pattern: /\b(sangatta|bengalon|kaliorang|wahau|kombeng|rantau pulung|kutai timur)\b/i, loc: 'Kutai Timur', zone: 'Zona Kutai Timur' },
  { pattern: /\b(tenggarong|samboja|muara badak|loa janan|loa kulu|kota bangun|tabang|marangkayu|sebulu|muara jawa|kutai kartanegara|kukar)\b/i, loc: 'Kutai Kartanegara', zone: 'Zona Kutai Kartanegara' },
  { pattern: /\bbontang\b/i, loc: 'Bontang', zone: 'Zona Bontang' },
  { pattern: /\b(berau|tanjung redeb|derawan)\b/i, loc: 'Berau', zone: 'Zona Berau' },
  { pattern: /\b(bulungan|tanjung selor|sabanar)\b/i, loc: 'Bulungan', zone: 'Zona Bulungan' },
  { pattern: /\b(nunukan|sei menggaris|sungai menggaris|sebatik|sebuku)\b/i, loc: 'Nunukan', zone: 'Zona Nunukan' },
  { pattern: /\btarakan\b/i, loc: 'Tarakan', zone: 'Zona Tarakan' },
  { pattern: /\b(batu kajang|batu sopang|tanah grogot|paser|pasir)\b/i, loc: 'Pasir', zone: 'Zona Pasir' },
  { pattern: /\b(penajam|sepaku|ikn|paser utara)\b/i, loc: 'Penajam', zone: 'Zona Penajam' },
  { pattern: /\b(sendawar|melak|kutai barat|kubar)\b/i, loc: 'Kutai Barat', zone: 'Zona Kutai Barat' },
  { pattern: /\b(mahakam ulu|mahulu)\b/i, loc: 'Mahakam Ulu', zone: 'Zona Mahakam Ulu' },
  { pattern: /\bmalinau\b/i, loc: 'Malinau', zone: 'Zona Malinau' },
  { pattern: /\btana tidung\b/i, loc: 'Tana Tidung', zone: 'Zona Tana Tidung' },

  // 2. Kalimantan Selatan & Kalimantan Tengah (BJM / ADR / SPT)
  { pattern: /\bbanjarmasin\b/i, loc: 'Banjarmasin', zone: 'Zona Banjarmasin' },
  { pattern: /\bbanjarbaru\b/i, loc: 'Banjarbaru', zone: 'Zona Banjarbaru' },
  { pattern: /\b(tabalong|adaro|kelua|murung pudak)\b/i, loc: 'Tabalong', zone: 'Zona Tabalong' },
  { pattern: /\b(batulicin|satui|tanah bumbu|simpang empat|sungai danau)\b/i, loc: 'Tanah Bumbu', zone: 'Zona Tanah Bumbu' },
  { pattern: /\b(kotabaru|pulau laut)\b/i, loc: 'Kotabaru', zone: 'Zona Kotabaru' },
  { pattern: /\b(balangan|paringin)\b/i, loc: 'Balangan', zone: 'Zona Balangan' },
  { pattern: /\b(barito kuala|marabahan)\b/i, loc: 'Barito Kuala', zone: 'Zona Barito Kuala' },
  { pattern: /\b(hulu sungai|kandangan|barabai|amuntai|rantau)\b/i, loc: 'Hulu Sungai', zone: 'Zona Hulu Sungai' },
  { pattern: /\b(sampit|kotawaringin timur|kotim|mentawa baru)\b/i, loc: 'Sampit', zone: 'Zona Sampit' },
  { pattern: /\b(pangkalan bun|kotawaringin barat|kobar|kumai)\b/i, loc: 'Pangkalan Bun', zone: 'Zona Pangkalan Bun' },
  { pattern: /\b(palangka raya|palangkaraya)\b/i, loc: 'Palangka Raya', zone: 'Zona Palangka Raya' },
  { pattern: /\b(seruyan|kuala pembuang)\b/i, loc: 'Seruyan', zone: 'Zona Seruyan' },
  { pattern: /\b(katingan|kasongan)\b/i, loc: 'Katingan', zone: 'Zona Katingan' },
  { pattern: /\b(muara teweh|barito utara)\b/i, loc: 'Barito Utara', zone: 'Zona Barito Utara' },
  { pattern: /\b(buntok|barito selatan)\b/i, loc: 'Barito Selatan', zone: 'Zona Barito Selatan' },
  { pattern: /\b(pontianak|siantan)\b/i, loc: 'Pontianak', zone: 'Zona Pontianak' },
  { pattern: /\b(ketapang|kendawangan)\b/i, loc: 'Ketapang', zone: 'Zona Ketapang' },

  // 3. Sumatera Bagian Selatan (PLB)
  { pattern: /\bpalembang\b/i, loc: 'Palembang', zone: 'Zona Palembang' },
  { pattern: /\b(muara enim|tanjung enim|lawang kidul)\b/i, loc: 'Muara Enim', zone: 'Zona Muara Enim' },
  { pattern: /\b(lahat|merapi)\b/i, loc: 'Lahat', zone: 'Zona Lahat' },
  { pattern: /\b(belitung|tanjung pandan|manggar|gantung)\b/i, loc: 'Belitung', zone: 'Zona Belitung' },
  { pattern: /\b(bangka|pangkalpinang|sungailiat|koba|muntok|toboali|sawindo)\b/i, loc: 'Bangka', zone: 'Zona Bangka' },
  { pattern: /\b(bayung lencir|tungkal jaya)\b/i, loc: 'Bayung Lencir', zone: 'Zona Bayung Lencir' },
  { pattern: /\b(sungai lilin|keluang)\b/i, loc: 'Sungai Lilin', zone: 'Zona Sungai Lilin' },
  { pattern: /\b(sekayu|babat toman|musi banyuasin|muba)\b/i, loc: 'Sekayu', zone: 'Zona Sekayu' },
  { pattern: /\b(banyuasin|pangkalan balai|betung|gasing|tanjung api-api)\b/i, loc: 'Banyuasin', zone: 'Zona Banyuasin' },
  { pattern: /\b(ogan ilir|indralaya)\b/i, loc: 'Ogan Ilir', zone: 'Zona Ogan Ilir' },
  { pattern: /\b(kayuagung|ogan komering ilir|oki)\b/i, loc: 'Kayuagung', zone: 'Zona Kayuagung' },
  { pattern: /\b(baturaja|martapura|muaradua|oku)\b/i, loc: 'Baturaja', zone: 'Zona Baturaja' },
  { pattern: /\b(pali|pendopo|talang ubi)\b/i, loc: 'Pali', zone: 'Zona Pali' },
  { pattern: /\b(lubuk linggau|lubuklinggau|musi rawas|muratara)\b/i, loc: 'Lubuk Linggau', zone: 'Zona Lubuk Linggau' },
  { pattern: /\bprabumulih\b/i, loc: 'Prabumulih', zone: 'Zona Prabumulih' },
  { pattern: /\b(lampung|bandar lampung|tanjungkarang|metro|tulang bawang|mesuji)\b/i, loc: 'Lampung', zone: 'Zona Lampung' },
  { pattern: /\b(jambi|muaro jambi|batanghari|sarolangun|merangin|bungo|tebo)\b/i, loc: 'Jambi', zone: 'Zona Jambi' },
  { pattern: /\b(bengkulu|seluma|mukomuko)\b/i, loc: 'Bengkulu', zone: 'Zona Bengkulu' },

  // 4. Sulawesi (SDP)
  { pattern: /\b(sidrap|sidenreng rappang|panca rijang)\b/i, loc: 'Sidrap', zone: 'Zona Sidrap' },
  { pattern: /\b(makassar|ujung pandang)\b/i, loc: 'Makassar', zone: 'Zona Makassar' },
  { pattern: /\b(maros|pangkep|gowa|barru)\b/i, loc: 'Maros', zone: 'Zona Maros' },
  { pattern: /\b(parepare|pare-pare)\b/i, loc: 'Parepare', zone: 'Zona Parepare' },
  { pattern: /\b(pinrang|enrekang)\b/i, loc: 'Pinrang', zone: 'Zona Pinrang' },
  { pattern: /\b(luwu|palopo|malili|sorowako|masamba)\b/i, loc: 'Luwu', zone: 'Zona Luwu' },
  { pattern: /\b(wajo|sengkang|soppeng|bone|watampone|sinjai|bulukumba)\b/i, loc: 'Wajo', zone: 'Zona Wajo' },
  { pattern: /\b(palu|morowali|luwuk|poso)\b/i, loc: 'Palu', zone: 'Zona Palu' },
  { pattern: /\b(kendari|kolaka|konawe)\b/i, loc: 'Kendari', zone: 'Zona Kendari' },
  { pattern: /\b(manado|bitung|minahasa)\b/i, loc: 'Manado', zone: 'Zona Manado' },

  // 5. Sumatera Utara & Riau (TBT / PKB)
  { pattern: /\b(tebing tinggi|tebingtinggi)\b/i, loc: 'Tebing Tinggi', zone: 'Zona Tebing Tinggi' },
  { pattern: /\b(medan|deli serdang|binjai)\b/i, loc: 'Medan', zone: 'Zona Medan' },
  { pattern: /\b(pematang siantar|siantar|simalungun)\b/i, loc: 'Pematang Siantar', zone: 'Zona Pematang Siantar' },
  { pattern: /\b(kisaran|asahan|batu bara|tanjung balai)\b/i, loc: 'Asahan', zone: 'Zona Asahan' },
  { pattern: /\b(rantau prapat|rantauprapat|labuhan batu|labura|labusel)\b/i, loc: 'Labuhan Batu', zone: 'Zona Labuhan Batu' },
  { pattern: /\bpekanbaru\b/i, loc: 'Pekanbaru', zone: 'Zona Pekanbaru' },
  { pattern: /\bdumai\b/i, loc: 'Dumai', zone: 'Zona Dumai' },
  { pattern: /\b(duri|mandau|bengkalis)\b/i, loc: 'Duri', zone: 'Zona Duri' },
  { pattern: /\b(siak|perawang)\b/i, loc: 'Siak', zone: 'Zona Siak' },
  { pattern: /\b(pelalawan|pangkalan kerinci)\b/i, loc: 'Pelalawan', zone: 'Zona Pelalawan' },
  { pattern: /\b(kampar|bangkinang)\b/i, loc: 'Kampar', zone: 'Zona Kampar' },
  { pattern: /\b(padang|bukittinggi)\b/i, loc: 'Padang', zone: 'Zona Padang' },
  { pattern: /\b(batam|tanjung pinang)\b/i, loc: 'Batam', zone: 'Zona Batam' },
  { pattern: /\b(aceh|banda aceh|lhokseumawe|langsa)\b/i, loc: 'Aceh', zone: 'Zona Aceh' },

  // 6. Jawa & Papua (SBY / JKT / FRP)
  { pattern: /\b(surabaya|sidoarjo|gresik)\b/i, loc: 'Surabaya', zone: 'Zona Surabaya' },
  { pattern: /\b(mojokerto|pasuruan|probolinggo)\b/i, loc: 'Pasuruan', zone: 'Zona Pasuruan' },
  { pattern: /\b(malang|blitar|kediri)\b/i, loc: 'Malang', zone: 'Zona Malang' },
  { pattern: /\b(jember|banyuwangi|lumajang)\b/i, loc: 'Jember', zone: 'Zona Jember' },
  { pattern: /\b(semarang|solo|surakarta|cilacap|kudus)\b/i, loc: 'Semarang', zone: 'Zona Semarang' },
  { pattern: /\b(jakarta|menteng|kebon sirih|kuningan|sudirman|thamrin|senayan|tangerang|bekasi|bogor|depok)\b/i, loc: 'Jakarta', zone: 'Zona Jakarta' },
  { pattern: /\b(bandung|cirebon|karawang)\b/i, loc: 'Bandung', zone: 'Zona Bandung' },
  { pattern: /\b(timika|mimika|tembagapura|freeport)\b/i, loc: 'Timika', zone: 'Zona Timika' },
  { pattern: /\bmerauke\b/i, loc: 'Merauke', zone: 'Zona Merauke' },
  { pattern: /\bsorong\b/i, loc: 'Sorong', zone: 'Zona Sorong' },
  { pattern: /\bjayapura\b/i, loc: 'Jayapura', zone: 'Zona Jayapura' },
]

export const NON_SULAWESI_LOCATIONS = new Set([
  'BALIKPAPAN', 'SAMARINDA', 'BANJARMASIN', 'BANJARBARU', 'TABALONG', 'SANGATTA', 'BERAU',
  'BULUNGAN', 'PASIR', 'NUNUKAN', 'SAMPIT', 'TANAH BUMBU', 'SEMARANG', 'SOLO', 'CILACAP',
  'JAKARTA', 'TANGERANG', 'PASAR KEMIS', 'BEKASI', 'BOGOR', 'DEPOK', 'BANDUNG', 'SURABAYA',
  'GRESIK', 'JEMBER', 'PADANG', 'MEDAN', 'TEBING TINGGI', 'PEKANBARU', 'DUMAI', 'BATAM',
  'PALEMBANG', 'MUARA ENIM', 'TANJUNG ENIM', 'LAHAT', 'BANYUASIN', 'SEKAYU', 'PRABUMULIH',
  'JAMBI', 'SUNGAI LILIN', 'BAYUNG LENCIR', 'BENGKULU', 'LUBUK LINGGAU', 'BANGKA', 'BELITUNG', 'LAMPUNG'
])

/**
 * Sederhanakan alamat panjang (misal: "JL LETKOL H ASNAWI ARBAIN... BALIKPAPAN SELATAN")
 * menjadi nama kota/site bersih yang ringkas (misal: "Balikpapan").
 */
export function simplifyLocation(raw?: string | null, fallbackBranch?: string | null, customerName?: string | null): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '—' || trimmed === '-') return ''

  const branchNorm = fallbackBranch ? (normalizeBranchCode(fallbackBranch) || fallbackBranch.toUpperCase().trim()) : ''
  const isNonPlb = branchNorm && branchNorm !== 'PLB'

  const isTerritoryMismatch = (name: string) => {
    if (!name) return false
    const upper = name.toUpperCase()
    if (isNonPlb && (SOUTH_SUMATRA_LOCATIONS.has(name) || upper.includes('PALEMBANG') || Array.from(SOUTH_SUMATRA_LOCATIONS).some((s) => s.toUpperCase() === upper))) {
      return true
    }
    if (branchNorm === 'SDP' && NON_SULAWESI_LOCATIONS.has(upper)) {
      return true
    }
    return false
  }

  // 0. Cek nama customer korporasi spesifik jika diberikan
  if (customerName) {
    const cUpper = customerName.toUpperCase()
    if (cUpper.includes('BORNEO JAYA BARU')) return 'Balikpapan'
    if (cUpper.includes('KAYAN PLANTATION')) return 'Bulungan'
    if (cUpper.includes('NATURA PASIFIC') || cUpper.includes('BERAU COAL')) return 'Berau'
    if (cUpper.includes('NUNUKAN JAYA')) return 'Nunukan'
    if (cUpper.includes('SIMS JAYA KALTIM')) return 'Pasir'
    if (cUpper.includes('ETAM BERSAMA')) return 'Samarinda'
    if (cUpper.includes('KARYA BHUMI LESTARI')) return 'Samarinda'
    if (cUpper.includes('PESONA KHATULISTIWA')) return 'Bulungan'
    if (cUpper.includes('UNITED TRACTORS')) {
      if (['SMD', 'BLP'].includes(branchNorm)) return 'Balikpapan'
      if (branchNorm === 'SDP') return 'Makassar'
      if (isNonPlb && BRANCH_HUB_MAP[branchNorm]) return BRANCH_HUB_MAP[branchNorm].city
    }
    if (cUpper.includes('PAMA PERSADA') && ['SMD', 'BLP'].includes(branchNorm)) return 'Sangatta'
    if (cUpper.includes('PETROSEA')) {
      if (['SMD', 'BLP'].includes(branchNorm)) return 'Balikpapan'
      if (branchNorm === 'SDP') return 'Sidrap'
    }
    if (cUpper.includes('BERLIAN SAMUDERA')) {
      if (branchNorm === 'SDP') return 'Makassar'
      return 'Balikpapan'
    }
    if (cUpper.includes('KURNIA KARYA')) {
      if (branchNorm === 'SDP') return 'Makassar'
    }
  }

  // 1. Cek pencocokan dengan daftar kota/site resmi di Indonesia
  for (const rule of INDONESIA_CITY_SITE_RULES) {
    if (rule.pattern.test(trimmed)) {
      if (isTerritoryMismatch(rule.loc)) {
        continue
      }
      return rule.loc
    }
  }

  // 2. Cek ekstraksi pola KABUPATEN / KOTA / KECAMATAN
  const kabKotaMatch = trimmed.match(/(?:KABUPATEN|KAB\.?|KOTA(?:\s+ADM\.)?|KECAMATAN|KEC\.?)\s*([A-Za-z]+(?:\s+[A-Za-z]+)?)/i)
  if (kabKotaMatch) {
    const rawName = kabKotaMatch[1].trim().replace(/\s+(KALIMANTAN|SULAWESI|SUMATERA|JAWA|PAPUA|BARAT|TIMUR|SELATAN|TENGAH|UTARA|KAB|KOTA|RT|RW|KEL|DESA).*$/i, '')
    if (rawName.length >= 3 && !HO_JAKARTA_REGEX.test(rawName)) {
      const clean = cleanLocationTitleCase(rawName)
      if (isTerritoryMismatch(clean)) {
        return branchNorm && BRANCH_HUB_MAP[branchNorm] ? BRANCH_HUB_MAP[branchNorm].city : clean
      }
      return clean
    }
  }

  // 3. Jika alamat mengandung kata-kata jalan/RT/RW panjang, buang bagian jalan dan ambil nama kota dari fallback cabang
  if (LONG_ADDRESS_REGEX.test(trimmed) || trimmed.length > 25) {
    if (branchNorm && BRANCH_HUB_MAP[branchNorm]) {
      return BRANCH_HUB_MAP[branchNorm].city
    }
  }

  // 4. Bersihkan prefiks Zona/Zone jika ada
  const cleaned = trimmed.replace(/^(zona|zone)\s+/i, '').trim()
  if (!cleaned) return ''
  const result = cleanLocationTitleCase(cleaned)

  // Territory protection: pastikan tidak ada kebocoran wilayah non-PLB
  if (isTerritoryMismatch(result)) {
    return branchNorm && BRANCH_HUB_MAP[branchNorm] ? BRANCH_HUB_MAP[branchNorm].city : result
  }
  return result
}

/**
 * Normalisasi penulisan nama zona: 'Palembang', 'Balikpapan',
 * maupun alamat jalan panjang otomatis menghasilkan 'Zona [Kota Bersih]'
 */
export function normalizeAreaZone(raw: string | undefined | null, branch?: string | null): string {
  const branchNorm = branch ? (normalizeBranchCode(branch) || branch.toUpperCase().trim()) : ''
  const fallbackZone = (branchNorm && BRANCH_HUB_MAP[branchNorm]?.zone) || (branchNorm && branchNorm !== 'HO' ? `Zona ${branchNorm}` : 'Zona Palembang')
  if (!raw) return fallbackZone
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '—' || trimmed === '-') return fallbackZone

  const loc = simplifyLocation(trimmed, branch)
  if (loc) return `Zona ${loc}`

  const cleaned = trimmed.replace(/^(zona|zone)\s+/i, '').trim()
  if (!cleaned) return fallbackZone
  return `Zona ${cleanLocationTitleCase(cleaned)}`
}

/**
 * Bersihkan nama lokasi agar murni nama kota/daerah/site ringkas saja tanpa alamat jalan panjang
 * (mis. "JL LETKOL H ASNAWI ARBAIN... BALIKPAPAN SELATAN" -> "Balikpapan", "Zona Palembang" -> "Palembang")
 */
export function cleanZoneName(raw?: string | null, branch?: string | null): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '—' || trimmed === '-') return ''
  return simplifyLocation(trimmed, branch)
}

/**
 * Master Site Geo Map untuk seluruh customer terdaftar di Sumatera Bagian Selatan (Sumbagsel).
 * Memetakan setiap customer ke lokasi operasional / site tambang / perkebunan / pabrik aktualnya.
 */
/**
 * Rekomendasi lokasi untuk autocomplete — HANYA diambil dari data yang sudah ada
 * (units, customers, mechanics, servicePlans: field location & areaZone), ditambah opsi
 * tambahan dari pemanggil. Alamat kantor HO / alamat jalan panjang dibuang. Bila ada
 * variasi kapitalisasi (mis. "PALEMBANG" vs "Palembang") dipakai ejaan yang paling banyak muncul.
 */
export function buildLocationSuggestions(db: DB, extra: Array<string | undefined | null> = []): string[] {
  const variants = new Map<string, Map<string, number>>()
  const normalize = (raw: string) => raw.trim().replace(/^zona\s+/i, '').trim()
  const isJunk = (v: string) =>
    !v || v.length < 3 || v.length > 40 || v.split(/\s+/).length > 4 || /[&/]/.test(v) || HO_JAKARTA_REGEX.test(v) || LONG_ADDRESS_REGEX.test(v)
  const push = (raw?: string | null) => {
    const v = normalize(raw || '')
    if (isJunk(v)) return
    const key = v.toLowerCase()
    const bucket = variants.get(key) || new Map<string, number>()
    bucket.set(v, (bucket.get(v) || 0) + 1)
    variants.set(key, bucket)
  }
  // Hanya customer yang benar-benar punya unit di cabang ini yang dianggap lokasi operasional.
  // Customer tanpa unit = alamat administratif / data milik cabang lain (jangan dipakai sebagai saran lokasi).
  const customerWithUnits = new Set(db.units.map((u) => u.customerId).filter(Boolean))
  const sources: Array<{ location?: string }> = [
    ...db.customers.filter((c) => customerWithUnits.has(c.id)),
    ...db.units,
    ...db.mechanics,
    ...db.servicePlans,
  ]
  for (const rec of sources) push(rec.location)
  for (const e of extra) push(e)
  return [...variants.values()]
    .map((bucket) => [...bucket.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0])
    .sort((a, b) => a.localeCompare(b))
}

export const CUSTOMER_SITE_GEO_MAP: Record<string, { loc: string; zone: string }> = {
  // Muara Enim & Lahat (Tambang Batubara, Pembangkit Listrik, Geothermal)
  'PT ANTAREJA MAHADA MAKMUR': { loc: 'Muara Enim', zone: 'Zona Muara Enim' },
  'PT MUSI HUTAN PERSADA': { loc: 'Muara Enim', zone: 'Zona Muara Enim' },
  'PT PERTAMINA GEOTHERMAL ENERGY': { loc: 'Muara Enim', zone: 'Zona Muara Enim' },
  'PETROSEA TBK': { loc: 'Muara Enim', zone: 'Zona Muara Enim' },
  'PT PUTRA PERKASA ABADI': { loc: 'Muara Enim', zone: 'Zona Muara Enim' },
  'PT REZEKI BERSAMA ENERGY': { loc: 'Muara Enim', zone: 'Zona Muara Enim' },
  'PT KERETA API INDONESIA(PERSERO)': { loc: 'Muara Enim', zone: 'Zona Muara Enim' },
  'PT BUKIT PEMBANGKIT INNOVATIVE': { loc: 'Lahat', zone: 'Zona Lahat' },

  // Musi Banyuasin (Sekayu, Sungai Lilin, Bayung Lencir)
  'PT KIRANA MUSI PERSADA': { loc: 'Sekayu', zone: 'Zona Sekayu' },
  'PT. MUSI BANYUASIN INDAH': { loc: 'Sekayu', zone: 'Zona Sekayu' },
  'PT PINAGO UTAMA TBK.': { loc: 'Sekayu', zone: 'Zona Sekayu' },
  'PT HINDOLI': { loc: 'Sungai Lilin', zone: 'Zona Sungai Lilin' },
  'KOPERASI UNIT DESA MUKTI JAYA': { loc: 'Sungai Lilin', zone: 'Zona Sungai Lilin' },
  'PT. GUTHRIE PECCONINA INDONESIA': { loc: 'Sungai Lilin', zone: 'Zona Sungai Lilin' },
  'PT PINANG WITMAS SEJATI': { loc: 'Bayung Lencir', zone: 'Zona Bayung Lencir' },

  // Banyuasin & Sekitarnya
  'PT BINTANG GASING PERSADA': { loc: 'Banyuasin', zone: 'Zona Banyuasin' },
  'PT ANUGRAH DJAM SAWIT LESTARI': { loc: 'Banyuasin', zone: 'Zona Banyuasin' },
  'KOP SAWIT MANGGAR JAYA': { loc: 'Banyuasin', zone: 'Zona Banyuasin' },
  'PT. TANIA SELATAN': { loc: 'Banyuasin', zone: 'Zona Banyuasin' },
  'PT. BULUH CAWANG PLANTATIONS': { loc: 'Banyuasin', zone: 'Zona Banyuasin' },
  'PT SUMBER TERANG AGRO LESTARI': { loc: 'Banyuasin', zone: 'Zona Banyuasin' },

  // Bangka & Belitung
  'PT ALAM KARYA SEJAHTERA AKS': { loc: 'Belitung', zone: 'Zona Belitung' },
  'PT AGRO MAKMUR ABADI': { loc: 'Belitung', zone: 'Zona Belitung' },
  'PT STEELINDO WAHANA PERKASA': { loc: 'Belitung', zone: 'Zona Belitung' },
  'PT SAHABAT MEWAH DAN MAKMUR': { loc: 'Belitung', zone: 'Zona Belitung' },
  'SAWINDO KENCANA': { loc: 'Bangka', zone: 'Zona Bangka' },
  'PT KENCANA SAWIT INDONESIA': { loc: 'Bangka', zone: 'Zona Bangka' },
  'PT SARIWIGUNA BINASENTOSA': { loc: 'Bangka', zone: 'Zona Bangka' },
  'PT. TIMAH TBK': { loc: 'Bangka', zone: 'Zona Bangka' },
  'PT PRIMA TIMAH UTAMA': { loc: 'Bangka', zone: 'Zona Bangka' },
  'PT. PERLANG SAWITINDO MAS': { loc: 'Bangka', zone: 'Zona Bangka' },

  // Jambi
  'PT ARUM MAKMUR SEJAHTERA': { loc: 'Jambi', zone: 'Zona Jambi' },
  'TN DHIO WIRA ALANDA': { loc: 'Jambi', zone: 'Zona Jambi' },
  'DINAS PEMADAM KEBAKARAN DAN': { loc: 'Jambi', zone: 'Zona Jambi' },
  'PT SAWIT JUJUHAN ABADI': { loc: 'Jambi', zone: 'Zona Jambi' },
  'PT KUMALA JAMBI PRAKASA': { loc: 'Jambi', zone: 'Zona Jambi' },
  'PT. DELIMUDA PERKASA': { loc: 'Jambi', zone: 'Zona Jambi' },
  'CV ALAM CAHAYA CEMERLANG': { loc: 'Jambi', zone: 'Zona Jambi' },
  'PT DASA ANUGRAH SEJATI': { loc: 'Jambi', zone: 'Zona Jambi' },
  'PT INTI INDOSAWIT SUBUR': { loc: 'Jambi', zone: 'Zona Jambi' },
  'PT BRAHMA BINABAKTI': { loc: 'Jambi', zone: 'Zona Jambi' },
  'PT BUKIT BINTANG SAWIT': { loc: 'Jambi', zone: 'Zona Jambi' },
  'PT A&T ENGINEERING': { loc: 'Jambi', zone: 'Zona Jambi' },

  // Lampung
  'AGUNG PRATAMA LAMPUNG': { loc: 'Lampung', zone: 'Zona Lampung' },
  'CV SEJAHTERA KARYA TEBU': { loc: 'Lampung', zone: 'Zona Lampung' },
  'PT KENDI ARINDO': { loc: 'Lampung', zone: 'Zona Lampung' },
  'PT TEGUHWIBAWA BHAKTIPERSADA': { loc: 'Lampung', zone: 'Zona Lampung' },
  'CV BUMI JAYA SEJATI': { loc: 'Lampung', zone: 'Zona Lampung' },
  'PT. BUKIT KENCANA MAS': { loc: 'Lampung', zone: 'Zona Lampung' },
  'PT GUNUNG MADU PLANTATIONS': { loc: 'Lampung', zone: 'Zona Lampung' },

  // Bengkulu
  'PT ASTRA INTERNATIONAL TBK': { loc: 'Bengkulu', zone: 'Zona Bengkulu' },
  'PT DINAMIKA SELARAS JAYA': { loc: 'Bengkulu', zone: 'Zona Bengkulu' },
  'PT SELUMA SAWIT MANDIRI': { loc: 'Bengkulu', zone: 'Zona Bengkulu' },
  'PT SELUMA SAWIT LESTARI': { loc: 'Bengkulu', zone: 'Zona Bengkulu' },
  'PT KARYA SAWITINDO MAS': { loc: 'Bengkulu', zone: 'Zona Bengkulu' },

  // Lubuk Linggau / Musi Rawas
  'PT. BINA SAINS CEMERLANG': { loc: 'Lubuk Linggau', zone: 'Zona Lubuk Linggau' },

  // Palembang (Operasional & Site di Palembang)
  'PT UNITED TRACTORS TBK': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT. KERETA API LOGISTIK': { loc: 'Palembang', zone: 'Zona Palembang' },
  'CV SYAFER': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT HOK TONG': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT BARA PAGMER JAYA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT. SRIWIJAYA NUSANTARA SEJAHTERA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT PALEM BAJA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT. AGRO PALINDO SAKTI': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT HAMPARAN MUTIARA HIJAU': { loc: 'Palembang', zone: 'Zona Palembang' },
  'TN YOSPEN HENDRA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT MUSI NAULI LESTARI': { loc: 'Palembang', zone: 'Zona Palembang' },
  'BANK INDONESIA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT  BINA PERTIWI ENERGI': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT PRIMA LAYANAN NIAGA SUKU CADANG': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT. WAHANA BARA SENTOSA': { loc: 'Palembang', zone: 'Zona Palembang' },
    'PT PRATAMA NUSANTARA SAKTI': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT SUMATERA CANDI KENCANA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT REKSA INTI TEKNOLOGI': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT RIGUNAS AGRI UTAMA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT TRANSPACIFIC AGRO INDUSTRY': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT. SURYA MADISTRINDO': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT DAYA SEMESTA AGRO PERSADA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT INTI AGRO MAKMUR': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT WIRA WISESA PRATAMA INDONESIA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'KALIMANTAN PRIMA PERSADA': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT ANSAF INTI RESOURCES': { loc: 'Palembang', zone: 'Zona Palembang' },
  'ABIPUTRA BINA INTER': { loc: 'Palembang', zone: 'Zona Palembang' },
  'GASIDA INDO TRADE': { loc: 'Palembang', zone: 'Zona Palembang' },
  'TARA BINTANG PERMAI': { loc: 'Palembang', zone: 'Zona Palembang' },
  'PT. SINERGI PROPERTI PRATAMA': { loc: 'Palembang', zone: 'Zona Palembang' },

  // Kalimantan Timur (BLP)
  'PT ETAM BERSAMA LESTARI': { loc: 'Samarinda', zone: 'Zona Samarinda' },
  'PT. BERAU COAL': { loc: 'Berau', zone: 'Zona Berau' },
  'PT BERAU COAL': { loc: 'Berau', zone: 'Zona Berau' },
  'PT. BERAU COAL ENERGY TBK.': { loc: 'Berau', zone: 'Zona Berau' },
}

/** Ambil lokasi site & zona geografis resmi untuk sebuah nama customer */
export function getCustomerSiteGeo(customerName?: string | null): { loc: string; zone: string } | undefined {
  if (!customerName) return undefined
  const upper = customerName.trim().toUpperCase()
  return CUSTOMER_SITE_GEO_MAP[upper]
}

/**
 * Deteksi Lokasi Site & Zona Aktual Unit/Customer untuk seluruh Cabang se-Indonesia.
 * Mengabaikan alamat kantor Head Office (HO) Jakarta dan memetakan lokasi operasional lapangan sesungguhnya.
 */
export function detectActualSiteLocation(
  customerName?: string | null,
  branchOrPlant?: string | null,
  rawAddress?: string | null
): { loc: string; zone: string } {
  const custUpper = (customerName || '').trim().toUpperCase()
  const branchNorm = branchOrPlant ? (normalizeBranchCode(branchOrPlant) || branchOrPlant.trim().toUpperCase()) : ''
  const branchUpper = branchNorm
  const addr = (rawAddress || '').trim()

  const isTerritoryMismatch = (name: string) => {
    if (!name) return false
    const upper = name.toUpperCase()
    if (branchUpper && branchUpper !== 'PLB' && (SOUTH_SUMATRA_LOCATIONS.has(name) || upper.includes('PALEMBANG') || Array.from(SOUTH_SUMATRA_LOCATIONS).some((s) => s.toUpperCase() === upper))) {
      return true
    }
    if (branchUpper === 'SDP' && NON_SULAWESI_LOCATIONS.has(upper)) {
      return true
    }
    return false
  }

  // 1. Cek Matriks Korporasi Nasional (Perusahaan Tambang/Perkebunan besar yang alamatnya selalu HO Jakarta)
  if (custUpper.includes('PAMA PERSADA')) {
    if (['PLB', 'TBT'].includes(branchUpper)) return { loc: 'Tanjung Enim', zone: 'Zona Muara Enim' }
    if (['BJM', 'ADR'].includes(branchUpper)) return { loc: 'Tabalong', zone: 'Zona Tabalong' }
    if (['SMD', 'BLP'].includes(branchUpper)) return { loc: 'Sangatta', zone: 'Zona Kutai Timur' }
    if (branchUpper === 'SDP') return { loc: 'Sidrap', zone: 'Zona Sidrap' }
    if (branchUpper && branchUpper !== 'PLB' && BRANCH_HUB_MAP[branchUpper]) {
      return { loc: BRANCH_HUB_MAP[branchUpper].city, zone: BRANCH_HUB_MAP[branchUpper].zone }
    }
    return { loc: 'Tanjung Enim', zone: 'Zona Muara Enim' }
  }

  if (custUpper.includes('PETROSEA')) {
    if (branchUpper === 'ADR') return { loc: 'Tabalong', zone: 'Zona Tabalong' }
    if (branchUpper === 'PLB') return { loc: 'Muara Enim', zone: 'Zona Muara Enim' }
    if (['SMD', 'BLP'].includes(branchUpper)) return { loc: 'Balikpapan', zone: 'Zona Balikpapan' }
    if (branchUpper === 'SDP') return { loc: 'Sidrap', zone: 'Zona Sidrap' }
    if (branchUpper && branchUpper !== 'PLB' && BRANCH_HUB_MAP[branchUpper]) {
      return { loc: BRANCH_HUB_MAP[branchUpper].city, zone: BRANCH_HUB_MAP[branchUpper].zone }
    }
    return { loc: 'Muara Enim', zone: 'Zona Muara Enim' }
  }

  if (custUpper.includes('UNITED TRACTORS')) {
    if (['SMD', 'BLP'].includes(branchUpper)) return { loc: 'Balikpapan', zone: 'Zona Balikpapan' }
    if (branchUpper === 'SDP') return { loc: 'Makassar', zone: 'Zona Makassar' }
    if (branchUpper && branchUpper !== 'PLB' && BRANCH_HUB_MAP[branchUpper]) {
      return { loc: BRANCH_HUB_MAP[branchUpper].city, zone: BRANCH_HUB_MAP[branchUpper].zone }
    }
    return { loc: 'Palembang', zone: 'Zona Palembang' }
  }

  if (custUpper.includes('BANK INDONESIA')) {
    if (branchUpper && branchUpper !== 'PLB' && BRANCH_HUB_MAP[branchUpper]) {
      return { loc: BRANCH_HUB_MAP[branchUpper].city, zone: BRANCH_HUB_MAP[branchUpper].zone }
    }
    return { loc: 'Palembang', zone: 'Zona Palembang' }
  }

  if (custUpper.includes('BERLIAN SAMUDERA')) {
    if (branchUpper === 'SDP') return { loc: 'Makassar', zone: 'Zona Makassar' }
    if (['SMD', 'BLP'].includes(branchUpper)) return { loc: 'Balikpapan', zone: 'Zona Balikpapan' }
    if (branchUpper && branchUpper !== 'PLB' && BRANCH_HUB_MAP[branchUpper]) {
      return { loc: BRANCH_HUB_MAP[branchUpper].city, zone: BRANCH_HUB_MAP[branchUpper].zone }
    }
    return { loc: 'Balikpapan', zone: 'Zona Balikpapan' }
  }

  if (custUpper.includes('KURNIA KARYA')) {
    if (branchUpper === 'SDP') return { loc: 'Makassar', zone: 'Zona Makassar' }
    if (branchUpper && branchUpper !== 'PLB' && BRANCH_HUB_MAP[branchUpper]) {
      return { loc: BRANCH_HUB_MAP[branchUpper].city, zone: BRANCH_HUB_MAP[branchUpper].zone }
    }
  }

  if (custUpper.includes('KALIMANTAN PRIMA') || custUpper.includes(' KPP')) {
    if (['BJM', 'ADR'].includes(branchUpper)) return { loc: 'Banjarbaru', zone: 'Zona Banjarbaru' }
    if (['SMD', 'BLP'].includes(branchUpper)) return { loc: 'Kutai Kartanegara', zone: 'Zona Kutai' }
    if (branchUpper === 'SDP') return { loc: 'Sidrap', zone: 'Zona Sidrap' }
    if (branchUpper && branchUpper !== 'PLB' && BRANCH_HUB_MAP[branchUpper]) {
      return { loc: BRANCH_HUB_MAP[branchUpper].city, zone: BRANCH_HUB_MAP[branchUpper].zone }
    }
  }

  if (custUpper.includes('BORNEO JAYA BARU')) {
    return { loc: 'Balikpapan', zone: 'Zona Balikpapan' }
  }

  if (custUpper.includes('KAYAN PLANTATION')) {
    return { loc: 'Bulungan', zone: 'Zona Bulungan' }
  }

  if (custUpper.includes('NATURA PASIFIC') || custUpper.includes('BERAU COAL')) {
    return { loc: 'Berau', zone: 'Zona Berau' }
  }

  if (custUpper.includes('NUNUKAN JAYA')) {
    return { loc: 'Nunukan', zone: 'Zona Nunukan' }
  }

  if (custUpper.includes('SIMS JAYA KALTIM')) {
    return { loc: 'Pasir', zone: 'Zona Pasir' }
  }

  if (custUpper.includes('ETAM BERSAMA')) {
    return { loc: 'Samarinda', zone: 'Zona Samarinda' }
  }

  if (custUpper.includes('HINDOLI')) {
    return { loc: 'Sungai Lilin', zone: 'Zona Sungai Lilin' }
  }

  if (custUpper.includes('BIO INTI AGRINDO') || custUpper.includes('RIMBUN SAWIT')) {
    return { loc: 'Merauke', zone: 'Zona Merauke' }
  }

  if (custUpper.includes('PACIFIC INDOPALM')) {
    return { loc: 'Dumai', zone: 'Zona Dumai' }
  }

  if (custUpper.includes('AMANAH JAYA NUSANTARA')) {
    return { loc: 'Tabalong', zone: 'Zona Tabalong' }
  }

  if (custUpper.includes('PESONA KHATULISTIWA NUSANTARA')) {
    return { loc: 'Bulungan', zone: 'Zona Bulungan' }
  }

  if (custUpper.includes('KARYA BHUMI LESTARI')) {
    return { loc: 'Samarinda', zone: 'Zona Samarinda' }
  }

  if (custUpper.includes('GUNAJAYA KARYA GEMILANG')) {
    return { loc: 'Sampit', zone: 'Zona Sampit' }
  }

  if (custUpper.includes('PINANG WITMAS')) {
    return { loc: 'Bayung Lencir', zone: 'Zona Bayung Lencir' }
  }

  if (custUpper.includes('STEELINDO') || custUpper.includes('AGRO MAKMUR') || custUpper.includes('ALAM KARYA SEJAHTERA')) {
    return { loc: 'Belitung', zone: 'Zona Belitung' }
  }

  if (custUpper.includes('KIRANA MUSI')) {
    return { loc: 'Sekayu', zone: 'Zona Sekayu' }
  }

  // 2. Cek Master CUSTOMER_SITE_GEO_MAP untuk mapping spesifik yang sudah ada
  const knownGeo = CUSTOMER_SITE_GEO_MAP[custUpper]
  if (knownGeo) {
    if (branchUpper && branchUpper !== 'PLB') {
      if (!SOUTH_SUMATRA_LOCATIONS.has(knownGeo.loc) && knownGeo.loc.toUpperCase() !== 'PALEMBANG') {
        if (branchUpper !== 'SDP' || !NON_SULAWESI_LOCATIONS.has(knownGeo.loc.toUpperCase())) {
          return knownGeo
        }
      }
    } else if (!branchUpper || branchUpper === 'PLB' || knownGeo.loc !== 'Palembang') {
      return knownGeo
    }
  }

  // 3. Ekstraksi Geografis Cerdas dari Alamat (Jika alamat BUKAN kantor HO Jakarta)
  if (addr && !HO_JAKARTA_REGEX.test(addr)) {
    const simplified = simplifyLocation(addr, branchUpper, customerName)
    if (simplified && !HO_JAKARTA_REGEX.test(simplified) && !isTerritoryMismatch(simplified)) {
      return { loc: simplified, zone: normalizeAreaZone(simplified, branchUpper) }
    }

    // A. Cari pola "KAB. [NAMA KABUPATEN]" atau "KABUPATEN [NAMA KABUPATEN]" (mendukung tanpa spasi spt KAB.CILACAP)
    const kabMatch = addr.match(/KAB(?:UPATEN|\.)?\s*([A-Za-z]+(?:\s+[A-Za-z]+)?)/i)
    if (kabMatch) {
      const name = kabMatch[1].trim().replace(/\s+(KALIMANTAN|SULAWESI|SUMATERA|JAWA|PAPUA|BARAT|TIMUR|SELATAN|TENGAH|UTARA|KAB|KOTA|RT|RW|KEL|DESA).*$/i, '')
      if (name.length >= 3 && !HO_JAKARTA_REGEX.test(name)) {
        const clean = cleanLocationTitleCase(name)
        if (!isTerritoryMismatch(clean)) {
          return { loc: clean, zone: `Zona ${clean}` }
        }
      }
    }

    // B. Cari pola "KOTA [NAMA KOTA]"
    const kotaMatch = addr.match(/KOTA(?:\s+ADM\.)?\s*([A-Za-z]+(?:\s+[A-Za-z]+)?)/i)
    if (kotaMatch) {
      const name = kotaMatch[1].trim().replace(/\s+(KALIMANTAN|SULAWESI|SUMATERA|JAWA|PAPUA|BARAT|TIMUR|SELATAN|TENGAH|UTARA|KAB|KOTA|RT|RW|KEL|DESA).*$/i, '')
      if (name.length >= 3 && !HO_JAKARTA_REGEX.test(name)) {
        const clean = cleanLocationTitleCase(name)
        if (!isTerritoryMismatch(clean)) {
          return { loc: clean, zone: `Zona ${clean}` }
        }
      }
    }

    // C. Cari pola "KEC. [NAMA KECAMATAN]"
    const kecMatch = addr.match(/KEC(?:AMATAN|\.)?\s*([A-Za-z]+(?:\s+[A-Za-z]+)?)/i)
    if (kecMatch) {
      const name = kecMatch[1].trim().replace(/\s+(KALIMANTAN|SULAWESI|SUMATERA|JAWA|PAPUA|BARAT|TIMUR|SELATAN|TENGAH|UTARA|KAB|KOTA|RT|RW|KEL|DESA).*$/i, '')
      if (name.length >= 3 && !HO_JAKARTA_REGEX.test(name)) {
        const clean = cleanLocationTitleCase(name)
        if (!isTerritoryMismatch(clean)) {
          return { loc: clean, zone: `Zona ${clean}` }
        }
      }
    }

    // D. Deteksi kata kunci zona lokal yang dikenal (normalizeAreaZone)
    const detectedZone = normalizeAreaZone(addr, branchUpper)
    if (detectedZone && detectedZone !== 'Zona Palembang') {
      const clean = cleanZoneName(detectedZone, branchUpper)
      if (clean && !HO_JAKARTA_REGEX.test(clean)) {
        if (!isTerritoryMismatch(clean)) {
          return { loc: clean, zone: detectedZone }
        }
      }
    }
  }

  // 4. Fallback ke Cabang/Plant Hub (Sesuai Ibukota/Hub Cabang Masing-Masing se-Indonesia)
  if (branchUpper && BRANCH_HUB_MAP[branchUpper]) {
    const hub = BRANCH_HUB_MAP[branchUpper]
    return { loc: hub.city, zone: hub.zone }
  }
  if (branchUpper && branchUpper !== 'HO' && branchUpper !== 'PLB') {
    return { loc: cleanLocationTitleCase(branchUpper), zone: `Zona ${cleanLocationTitleCase(branchUpper)}` }
  }

  // 5. Default jika tanpa informasi cabang
  return { loc: 'Palembang', zone: 'Zona Palembang' }
}

/**
 * Normalisasi kode cabang atau input nama cabang menjadi kode standar 3 huruf
 * (PLB, BLP, BJM, SMD, SDP, SPT, TBT, PKB, FRP, SBY, JKT, SMG, BDG, HO)
 */
export function normalizeBranchCode(val?: string): string | undefined {
  if (!val) return undefined
  const v = val.trim().toUpperCase()
  if (!v) return undefined
  if (['PLB', 'BLP', 'BJM', 'SMD', 'SDP', 'SPT', 'TBT', 'PKB', 'FRP', 'SBY', 'JKT', 'SMG', 'BDG', 'HO'].includes(v)) {
    return v
  }
  if (v.includes('BALIKPAPAN')) return 'BLP'
  if (v.includes('BANJARMASIN') || v.includes('BANJARBARU')) return 'BJM'
  if (v.includes('SAMARINDA')) return 'SMD'
  if (v.includes('SIDRAP')) return 'SDP'
  if (v.includes('SAMPIT')) return 'SPT'
  if (v.includes('TEBING')) return 'TBT'
  if (v.includes('PEKANBARU')) return 'PKB'
  if (v.includes('FREEPORT') || v.includes('TIMIKA')) return 'FRP'
  if (v.includes('SURABAYA')) return 'SBY'
  if (v.includes('SEMARANG')) return 'SMG'
  if (v.includes('BANDUNG')) return 'BDG'
  if (v.includes('ADARO') || v === 'ADR') return 'BJM'
  if (v.includes('JAKARTA') || v.includes('JKT')) return 'JKT'
  if (v.includes('HEAD OFFICE') || v.includes('KANTOR PUSAT') || v.includes('SUPER ADMIN')) return 'HO'
  if (v.includes('PALEMBANG')) return 'PLB'
  // Jika sudah berupa kode 2-5 huruf alfanumerik tanpa spasi (misal kode cabang kustom baru)
  if (/^[A-Z0-9]{2,5}$/.test(v)) {
    return v
  }
  return undefined
}

/**
 * Dapatkan kode cabang (PLB, BLP, BJM, SMD, SDP, SPT, TBT, PKB, FRP, SBY, JKT, SMG, dll) dari sebuah customer
 * berdasarkan properti branch, unit yang dimiliki, atau lokasi geografisnya.
 */
export function getCustomerBranch(
  customer: Partial<Customer> | { name?: string; location?: string; areaZone?: string; branch?: string },
  customerUnits?: Unit[],
  fallbackBranch: string = 'PLB'
): string {
  if (customer.branch && customer.branch.trim()) {
    const norm = normalizeBranchCode(customer.branch)
    if (norm) return norm
    return customer.branch.toUpperCase()
  }

  if (customerUnits && customerUnits.length > 0) {
    const uBranch = customerUnits.find((u) => u.branch)?.branch
    if (uBranch) {
      const norm = normalizeBranchCode(uBranch)
      if (norm) return norm
      return uBranch.toUpperCase()
    }
  }

  const nameUpper = (customer.name || '').toUpperCase()
  const loc = `${customer.location || ''} ${customer.areaZone || ''}`.toUpperCase()

  // New Britain Palm Oil Limited (Solomon Islands / Honiara) -> JKT
  if (nameUpper.includes('NEW BRITAIN') || loc.includes('HONIARA') || loc.includes('SOLOMON')) {
    return 'JKT'
  }

  if (
    loc.includes('BALIKPAPAN') ||
    loc.includes('BULUNGAN') ||
    loc.includes('BERAU') ||
    loc.includes('PASIR') ||
    loc.includes('TARAKAN') ||
    loc.includes('NUNUKAN') ||
    loc.includes('SAMARINDA') ||
    loc.includes('KUTAI') ||
    loc.includes('SANGATTA') ||
    loc.includes('BONTANG') ||
    loc.includes('PENAJAM')
  ) {
    if (loc.includes('SAMARINDA') || loc.includes('KUTAI') || loc.includes('SANGATTA') || loc.includes('BONTANG')) return 'SMD'
    return 'BLP'
  }
  if (loc.includes('BANJARMASIN') || loc.includes('BANJARBARU') || loc.includes('TABALONG') || loc.includes('ADARO')) return 'BJM'
  if (loc.includes('SIDRAP') || loc.includes('LUWU') || loc.includes('WAJO') || loc.includes('SINJAI') || loc.includes('MAKASSAR') || loc.includes('SULAWESI')) return 'SDP'
  if (loc.includes('TEBING') || loc.includes('MEDAN') || loc.includes('LABURA') || loc.includes('LABUHAN') || loc.includes('ACEH') || loc.includes('DELI SERDANG') || loc.includes('SUMATERA UTARA')) return 'TBT'
  if (loc.includes('PEKANBARU') || loc.includes('DUMAI') || loc.includes('RIAU') || loc.includes('PADANG')) return 'PKB'
  if (loc.includes('TIMIKA') || loc.includes('MERAUKE') || loc.includes('FREEPORT') || loc.includes('PAPUA')) return 'FRP'
  if (loc.includes('SAMPIT')) return 'SPT'
  if (loc.includes('SURABAYA') || loc.includes('GRESIK') || loc.includes('JEMBER') || loc.includes('CILACAP') || loc.includes('JAWA TIMUR')) return 'SBY'
  if (loc.includes('SEMARANG') || loc.includes('DEMAK') || loc.includes('KUDUS') || loc.includes('SOLO') || loc.includes('JAWA TENGAH')) return 'SMG'
  if (
    loc.includes('JAKARTA') || loc.includes('TANGERANG') || loc.includes('BANTEN') ||
    loc.includes('BEKASI') || loc.includes('BOGOR') || loc.includes('DEPOK') ||
    loc.includes('KARAWANG') || loc.includes('PURWAKARTA') || loc.includes('SUBANG') ||
    loc.includes('CIREBON') || loc.includes('BANDUNG') || loc.includes('JAWA BARAT')
  ) return 'JKT'
  if (
    loc.includes('PALEMBANG') || loc.includes('MUARA ENIM') || loc.includes('LAHAT') ||
    loc.includes('BANYUASIN') || loc.includes('SEKAYU') || loc.includes('PRABUMULIH') ||
    loc.includes('BANGKA') || loc.includes('BELITUNG') || loc.includes('LAMPUNG') ||
    loc.includes('SUMATERA SELATAN')
  ) return 'PLB'

  return fallbackBranch
}

/** Ambil zona/area dari sebuah plan (mewarisi dari unit atau customer jika tidak dispesifikasikan di plan) */
export function getAreaZoneOfPlan(db: DB, plan: ServicePlan): string {
  const cache = getFastLookupCache(db)
  const unit = plan.unitId ? cache.unitById.get(plan.unitId) : undefined
  const planBranch = normalizeBranchCode(plan.branch) || normalizeBranchCode(unit?.branch)
  if (plan.areaZone && plan.areaZone.trim()) return normalizeAreaZone(plan.areaZone, planBranch)
  if (unit?.areaZone && unit.areaZone.trim()) return normalizeAreaZone(unit.areaZone, planBranch)
  if (unit?.customerId) {
    const cust = cache.customerById.get(unit.customerId)
    if (cust?.areaZone && cust.areaZone.trim()) return normalizeAreaZone(cust.areaZone, planBranch)
  }
  if (plan.customerName) {
    const cust = cache.customerByLowerName.get(plan.customerName.trim().toLowerCase())
    if (cust?.areaZone && cust.areaZone.trim()) return normalizeAreaZone(cust.areaZone, planBranch)
  }
  if (unit?.location && unit.location.trim()) {
    const norm = normalizeAreaZone(unit.location, planBranch)
    if (norm) return norm
  }
  if (planBranch && BRANCH_HUB_MAP[planBranch]) {
    return BRANCH_HUB_MAP[planBranch].zone
  }
  return 'Zona Palembang'
}

/** Ambil seluruh daftar zona unik yang terdaftar di database */
export function getAllAreaZones(db: DB): string[] {
  const set = new Set<string>()
  ;(db.customers || []).forEach((c) => {
    const z = normalizeAreaZone(c.areaZone)
    if (z) set.add(z)
  })
  ;(db.units || []).forEach((u) => {
    const z = normalizeAreaZone(u.areaZone)
    if (z) set.add(z)
  })
  ;(db.servicePlans || []).forEach((p) => {
    const z = normalizeAreaZone(p.areaZone)
    if (z) set.add(z)
  })
  if (set.size === 0) {
    return [
      'Zona Bangka',
      'Zona Bayung Lencir',
      'Zona Belitung',
      'Zona Lampung',
      'Zona Lubuk Linggau',
      'Zona Muara Enim',
      'Zona Pali',
      'Zona Palembang',
      'Zona Sekayu',
      'Zona Sungai Lilin',
    ]
  }
  return Array.from(set).sort()
}

/** Cari unit/rencana servis lain di zona yang sama dalam rentang tanggal berdekatan (Smart Proximity Recommender) */
export function getNearbyPlans(db: DB, targetPlan: ServicePlan, dayThreshold: number = 14): ServicePlan[] {
  const targetZone = getAreaZoneOfPlan(db, targetPlan).toLowerCase()
  if (!targetZone) return []

  const targetDate = targetPlan.plannedDate
  return db.servicePlans.filter((p) => {
    if (p.id === targetPlan.id) return false
    if (p.status === 'done') return false

    const pZone = getAreaZoneOfPlan(db, p).toLowerCase()
    if (pZone !== targetZone) return false

    // Cek selisih tanggal
    if (targetDate && p.plannedDate) {
      const d1 = new Date(targetDate).getTime()
      const d2 = new Date(p.plannedDate).getTime()
      const diffDays = Math.abs(d1 - d2) / (1000 * 3600 * 24)
      return diffDays <= dayThreshold
    }
    return true
  })
}

/**
 * Tanggal efektif sebuah plan — satu sumber kebenaran untuk semua output.
 * - Basis plan 'manual' → plannedDate (tanggal diisi user, tidak dihitung ulang).
 * - Basis plan 'hm' → hitung dari HM unit (pakai computePlannedDate).
 * - Basis plan 'time' → plannedDate (nilai tersimpan), KECUALI global refBasis='hm'
 *   dan plan tidak punya basis hm sendiri → hitung ulang dari HM unit.
 * - Global refBasis='hm' → semua plan basis 'time' dihitung ulang dari HM unit
 *   (pakai hmInterval plan atau interval matrix sesuai job).
 */
export function effectivePlanDate(
  db: DB,
  plan: ServicePlan,
  ref: { basis: 'time' | 'hm' | 'manual'; hoursPerDay: number; daysPerWeek: number },
  today: string = todayISO(),
): string {
  // Servis yang sudah selesai ('done') adalah fakta pengerjaan aktual,
  // TIDAK BOLEH dihitung ulang / dimajukan ke masa depan oleh rumus HM atau proyeksi lainnya.
  if (plan.status === 'done') return plan.plannedDate

  // Manual → tanggal user / kesepakatan, tidak dihitung ulang
  if (plan.basis === 'manual' || ref.basis === 'manual') return plan.plannedDate

  // User override tanggal manual → hormati plannedDate tersimpan
  if (plan.plannedDateManual) return plan.plannedDate

  // Plan basis 'hm' → hitung dari HM unit
  if (plan.basis === 'hm') {
    const unit = plan.unitId ? db.units.find((u) => u.id === plan.unitId) : undefined
    if (unit) {
      const computed = computePlannedDate(
        {
          basis: 'hm',
          baseDate: plan.baseDate,
          hmInterval: plan.hmInterval,
          hoursPerDay: plan.hoursPerDay,
          daysPerWeek: plan.daysPerWeek,
        },
        unit,
        today,
      )
      if (computed) return computed
    }
    return plan.plannedDate
  }

  // Plan basis 'time' + global Waktu → plannedDate tersimpan
  if (ref.basis === 'time') return plan.plannedDate

  // Plan basis 'time' + global HM → hitung ulang dari HM unit
  const unit = plan.unitId ? db.units.find((u) => u.id === plan.unitId) : undefined
  if (unit && unit.hm && unit.hm > 0) {
    // Interval HM: pakai hmInterval plan, atau interval matrix sesuai job
    let interval = plan.hmInterval ?? 0
    if (!interval) {
      const fam = inferProductFamily(unit.model, unit.serial)
      const matrix = matrixFor(db, fam)
      const jobIdx = JOB_SEQUENCE.indexOf(standardJobKey(plan.job || plan.serviceType || ''))
      if (matrix && jobIdx >= 0) interval = matrix.intervals[Math.min(jobIdx, matrix.intervals.length - 1)] ?? 0
    }
    if (interval > 0) {
      const computed = computePlannedDate(
        {
          basis: 'hm',
          baseDate: plan.baseDate || plan.plannedDate,
          hmInterval: interval,
          hoursPerDay: plan.hoursPerDay,
          daysPerWeek: plan.daysPerWeek,
        },
        unit,
        today,
      )
      if (computed) return computed
    }
  }
  return plan.plannedDate
}

/** Helper ringkas — baca pengaturan global otomatis. */
export function effDate(db: DB, plan: ServicePlan, today: string = todayISO()): string {
  const ref = getRefSettings()
  return effectivePlanDate(db, plan, ref, today)
}

export interface PlanEvaluationResult {
  category: 'ontime' | 'done_late' | 'overdue' | 'scheduled'
  isLate: boolean
  isOnTime: boolean
  isEvaluated: boolean
  diffDays: number
  baselinePlanDate: string
  actualEnd: string
  label: string
  tone: 'green' | 'red' | 'blue' | 'gray'
  title: string
}

/**
 * Standard Evaluasi Ketepatan Waktu Servis (Single Source of Truth untuk Dashboard, Performance, & Plan Service).
 * Menyelaraskan logika toleransi 7 hari untuk Done, deteksi Overdue lapangan, dan jadwal operasional.
 */
export function evaluatePlanOnTime(
  plan: ServicePlan,
  db: DB,
  today: string = todayISO()
): PlanEvaluationResult {
  const effectiveDate = effDate(db, plan, today)
  const baselinePlanDate = (plan.plannedDate || plan.baseDate || effectiveDate || '').slice(0, 10)
  const exec = db.serviceExecutions ? db.serviceExecutions.find((e) => e.servicePlanId === plan.id) : undefined
  const actualEnd = plan.status === 'done' ? (plan.completionDate || exec?.actualEndDate || plan.plannedDate || '').slice(0, 10) : ''

  if (plan.status === 'done') {
    let diffDays = 0
    if (actualEnd && baselinePlanDate) {
      const pDateObj = new Date(baselinePlanDate)
      const aDateObj = new Date(actualEnd)
      const diffMs = aDateObj.getTime() - pDateObj.getTime()
      diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24))
    }

    if (diffDays > 7) {
      const delay = Math.max(1, diffDays)
      return {
        category: 'done_late',
        isLate: true,
        isOnTime: false,
        isEvaluated: true,
        diffDays: delay,
        baselinePlanDate,
        actualEnd,
        label: `Telat +${delay}h`,
        tone: 'red',
        title: `Plan: ${baselinePlanDate} | Selesai: ${actualEnd} (Lewat toleransi 7 hari: selisih +${delay} hari)`,
      }
    }

    return {
      category: 'ontime',
      isLate: false,
      isOnTime: true,
      isEvaluated: true,
      diffDays,
      baselinePlanDate,
      actualEnd,
      label: diffDays <= 0 ? 'Tepat Waktu' : `+${diffDays}h (Toleransi)`,
      tone: 'green',
      title: `Plan: ${baselinePlanDate} | Selesai: ${actualEnd} (Selesai tepat waktu / masih dalam toleransi 7 hari)`,
    }
  }

  // Belum selesai: cek apakah tanggal rencana sudah lewat dari hari ini
  if (effectiveDate && effectiveDate < today) {
    const pDateObj = new Date(baselinePlanDate || effectiveDate)
    const tDateObj = new Date(today)
    const diffMs = tDateObj.getTime() - pDateObj.getTime()
    const diffDays = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)))
    return {
      category: 'overdue',
      isLate: true,
      isOnTime: false,
      isEvaluated: true,
      diffDays,
      baselinePlanDate,
      actualEnd: '',
      label: `Belum Selesai (Telat +${diffDays}h)`,
      tone: 'red',
      title: `Plan: ${baselinePlanDate} | Hari Ini: ${today} (Belum selesai dikerjakan padahal jadwal sudah terlewati ${diffDays} hari)`,
    }
  }

  // Jadwal di masa depan (belum jatuh tempo)
  return {
    category: 'scheduled',
    isLate: false,
    isOnTime: false,
    isEvaluated: false,
    diffDays: 0,
    baselinePlanDate,
    actualEnd: '',
    label: 'Terjadwal',
    tone: 'blue',
    title: `Plan: ${baselinePlanDate} | Jadwal servis mendatang`,
  }
}

export function formatMatrixPartsForWhatsApp(
  matrixParts?: { material: string; description: string; qty: number; uom?: string; support?: string }[],
  planParts?: { material?: string; description?: string; qty?: number; support?: string; uom?: string }[],
  job: string = 'PS1'
): string {
  // 1. Ambil dari hasil Service Matrix jika tersedia
  if (matrixParts && matrixParts.length > 0) {
    const items = matrixParts.map((p) => {
      const tag = getPartSupportTag(p.support, job, p.description)
      const uom = (p.uom && (p.uom.toLowerCase() === 'liter' || p.uom.toLowerCase() === 'l')) ? 'L' : (p.uom || 'pcs')
      const qtyStr = p.qty > 0 ? ` (${p.qty} ${uom})` : ''
      const name = formatCleanPartName(p.description || p.material)
      return {
        text: `• ${name}${qtyStr} ${tag}`,
        isFree: tag === '(Free)',
      }
    })

    // Kelompokkan part (Free) di urutan awal, disusul (Disediakan user)
    items.sort((a, b) => (a.isFree === b.isFree ? 0 : a.isFree ? -1 : 1))
    return items.map((it) => it.text).join('\n')
  }

  // 2. Fallback jika ada dari database partRequirements
  if (planParts && planParts.length > 0) {
    const items = planParts.map((p) => {
      const tag = getPartSupportTag(p.support, job, p.description)
      const qty = p.qty ?? 0
      const uom = (p as any).uom ? (p as any).uom : 'pcs'
      const qtyStr = qty > 0 ? ` (${qty} ${uom})` : ''
      const name = formatCleanPartName(p.description || p.material || 'Part')
      return {
        text: `• ${name}${qtyStr} ${tag}`,
        isFree: tag === '(Free)',
      }
    })
    items.sort((a, b) => (a.isFree === b.isFree ? 0 : a.isFree ? -1 : 1))
    return items.map((it) => it.text).join('\n')
  }

  // 3. Fallback berbasis jenis pekerjaan (job) jika matriks tidak mencakup model ini
  const j = job.toUpperCase()
  if (j.includes('PS3')) {
    return [
      '• Cartridge Oil Filter (1 pcs) (Free)',
      '• Filter Hydraulic (1 pcs) (Free)',
      '• Cartridge Fuel (1 pcs) (Free)',
      '• Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)',
      '• Kubota Oil UDT13 (18 L) (1 pcs) (Disediakan user)',
    ].join('\n')
  }
  if (j.includes('PS2')) {
    return [
      '• Cartridge Oil Filter (1 pcs) (Free)',
      '• Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)',
    ].join('\n')
  }
  return [
    '• Cartridge Oil Filter (1 pcs) (Free)',
    '• Filter Hydraulic (1 pcs) (Free)',
    '• Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)',
  ].join('\n')
}
