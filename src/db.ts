// Single localStorage-backed store — one source of truth for every menu.
import type { DB, ID, PartRequirement, PartStatus, PlanStatus, ServicePlan, ServiceExecution, PendingPart, Unit, Customer, Mechanic, PlanBasis, ServiceMatrixEntry, StockItem, InTransitSnapshot } from './types'
export type { StockItem } from './types'
import { DB_VERSION } from './types'
import { seedDB, SEED_EMPLOYEES } from './seed'
import { demoToday, subscribeDemoChange } from './demo'
import { inferProductFamily, getMatrixPartsForPlan, matrixFor, JOB_SEQUENCE, cleanZoneName, standardJobKey, getCustomerSiteGeo, normalizeAreaZone, detectActualSiteLocation, HO_JAKARTA_REGEX, LONG_ADDRESS_REGEX, simplifyLocation, SOUTH_SUMATRA_LOCATIONS, NON_SULAWESI_LOCATIONS, getCustomerBranch, normalizeBranchCode, BRANCH_HUB_MAP, computePlannedDate, resolveHmRate, resolveMatrixHmInterval } from './rules'
import rentalMatrixData from './rentalMatrixFamily.json'
import { notify } from './notify'
import { WA_ADMIN } from './waAdmin'
import { addMonths, getNextWorkingDay, addDays, diffDays } from './dates'
import { getCustomerCode } from './customerColors'
import { findCustomer, isMechanic } from './selectors'
import { getEquipmentWarrantyEnd, getEquipmentWarrantyStart, getEquipmentDeliveryDate } from './warrantyData'
import { supabase, isSupabaseConfigured, loadBranchDbFromSupabase, saveBranchDbToSupabase, loadAllBranchDatabasesFromSupabase, lastSavedCloudTimestamp, syncBroadcastChannel, CLIENT_SESSION_ID, getBranchRemoteUpdatedAt, getBranchRemoteMeta, loadAllBranchMetaFromSupabase, subscribeBranchRealtime, ensurePocketBaseAuth } from './pocketbase'
import { mergeBranchData } from './cloudMerge'
import { safeStorage, safeGetItem, safeSetItem, safeRemoveItem } from './utils/storage'
import { idbGet, idbSet } from './utils/idbStorage'
import { ensurePalembangRentalFleet, parseRentalWorksheet, applyRentalData, type RentalImportResult, PALEMBANG_RENTAL_RAW_DATA, buildRentalEntities, RENTAL_CUSTOMER_ID } from './rentalImport'
import { reallocatePplbStockToAllPlans } from './partsCalc'
export { reallocatePplbStockToAllPlans } from './partsCalc'
import { isEditAllowed } from './utils/authCheck'
export { isEditAllowed } from './utils/authCheck'
import { useEffect } from 'react'
import { pb, getBranchSession } from './pocketbase'

function getAuthHeader(): Record<string, string> {
  try {
    if (pb?.authStore?.token) return { 'Authorization': `Bearer ${pb.authStore.token}` }
  } catch {}
  return {}
}

/**
 * Header auth untuk endpoint server yang dilindungi JWT.
 * Pastikan login cloud aktif SEBELUM request — tanpa ini endpoint balas 401
 * dan app jatuh ke cache lokal yang bisa usang.
 */
async function authHeaderAsync(): Promise<Record<string, string>> {
  const h = getAuthHeader()
  if (h.Authorization) return h
  try {
    await ensurePocketBaseAuth()
  } catch { /* offline: lanjut tanpa token */ }
  return getAuthHeader()
}

/**
 * Header auth untuk komponen UI yang memanggil endpoint server terproteksi
 * (audit trail, backups, metrics). Diekspor agar tidak ada lagi pemanggil yang
 * lupa menyertakan token lalu salah menafsirkan 401 sebagai "tidak ada data".
 */
export async function authHeadersForApi(): Promise<Record<string, string>> {
  return authHeaderAsync()
}

/**
 * Header identitas user untuk audit trail.
 * KENAPA: server mencatat `req.headers['x-user-name'] || 'operator'`, tetapi client
 * tidak pernah mengirimnya — sehingga seluruh jejak audit tampak berasal dari
 * "operator" dan pertanyaan "siapa mengubah data ini" tidak bisa dijawab.
 */
function getUserHeader(): Record<string, string> {
  try {
    const user = safeGetItem('serviceops:auth_user', '').trim()
    if (user) return { 'x-user-name': user }
  } catch { /* storage tidak tersedia */ }
  return {}
}

/**
 * Header sesi cabang — WAJIB ada di setiap jalur TULIS.
 * KENAPA: server hanya mengizinkan penulisan bila sesi cabang sah (terbit setelah
 * PIN diverifikasi). Token PocketBase saja tidak cukup karena bisa didapat siapa pun
 * dari endpoint bootstrap publik.
 */
function getBranchSessionHeader(): Record<string, string> {
  const bs = getBranchSession()
  return bs ? { 'x-branch-session': bs } : {}
}

/**
 * Interval standar (bulan) antar tahap servis berantai untuk unit NON-RENTAL:
 * - FGC = Delivery (0 bulan dari delivery)
 * - PS1 = +1 bulan dari pekerjaan sebelumnya (FGC)
 * - PS2 = +3 bulan dari pekerjaan sebelumnya (PS1)
 * - PS3 = +6 bulan dari pekerjaan sebelumnya (PS2)
 * Satu sumber kebenaran: dipakai cascade rantai DAN generator plan.
 */
const STD_INTERVAL_MONTHS: Record<string, number> = { FGC: 0, PS1: 1, PS2: 3, PS3: 6 }

/**
 * Ritme servis unit RENTAL — 12 pekerjaan per tahun, tiap bulan ada pekerjaan.
 * Bulan ke-3/6/9 memakai PS (servis berkala), bulan lainnya PM (perawatan bulanan).
 * Contoh mulai dari PM:  PM PM PS1 PM PM PS2 PM PM PS3 PM PM PM
 * Rental punya perhitungan SENDIRI dan tidak memakai STD_INTERVAL_MONTHS milik unit biasa.
 */
const RENTAL_MONTHLY_RHYTHM: readonly string[] = [
  'PM', 'PM', 'PS1', 'PM', 'PM', 'PS2', 'PM', 'PM', 'PS3', 'PM', 'PM', 'PM',
]

/** True bila unit milik fleet RENTAL (customer khusus RENTAL) — hitungannya terpisah. */
function isRentalUnit(d: DB, unit: Unit): boolean {
  if (unit.customerId === RENTAL_CUSTOMER_ID) return true
  if (unit.id?.startsWith('u-rtl-')) return true
  return false
}

/** Hook: reseed otomatis ketika demo date bergeser (sidebar). */
export function useDemoReseed(): void {
  useEffect(() => reseedOnDemoChange(), [])
}

const KEY = `serviceops:data` // key TETAP (tidak bergantung DB_VERSION) agar data user tidak hilang saat versi berubah
const ANCHOR_KEY = `serviceops:seedAnchor:v${DB_VERSION}`
export const EMERGENCY_SNAPSHOT_KEY = 'serviceops:emergency_snapshot'

export function getEmergencySnapshot(): { timestamp: string; db: DB } | null {
  try {
    const raw = safeStorage.getItem(EMERGENCY_SNAPSHOT_KEY)
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function newId(): ID {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function fnv1a(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

/**
 * Safe wrapper for local persistence.
 * Otomatis mirror ke IndexedDB (kapasitas besar tanpa limit 5MB) dan localStorage sebagai fallback.
 */
export function safeLocalStorageSet(key: string, value: string): boolean {
  try {
    if (typeof window !== 'undefined') {
      try {
        const parsed = JSON.parse(value)
        idbSet(key, parsed?.db || parsed).catch(() => {})
      } catch {
        idbSet(key, value).catch(() => {})
      }
    }
  } catch {
    // non-fatal
  }
  // Free up space by never storing redundant snapshots in localStorage
  if (key === KEY) {
    safeStorage.removeItem(EMERGENCY_SNAPSHOT_KEY)
  }
  try {
    return safeStorage.setItem(key, value)
  } catch {
    return false
  }
}

/** Array tables in DB. */
const TABLES = [
  'customers', 'units', 'servicePlans', 'partRequirements', 'pendingParts',
  'materials', 'mechanics', 'serviceMatrix',
  'serviceExecutions',
] as const
export type Table = (typeof TABLES)[number]

// ---------------------------------------------------------------- store

/**
 * true bila data awal diambil dari seed contoh (localStorage kosong/rusak).
 * Dipakai untuk MENCEGAH seed contoh ikut dikirim ke server dan menimpa data asli.
 */
let loadedFromSeedFallback = false

/**
 * Status penolakan penyimpanan terakhir dari gerbang keselamatan server.
 * UI memakainya untuk memberi tahu pengguna, bukan menyimpan diam-diam.
 */
export interface SaveBlockedInfo {
  reason: string
  quarantine: string
  at: number
  branch: string
  existing: any
  incoming: any
}
let saveBlocked: SaveBlockedInfo | null = null

export function getSaveBlocked(): SaveBlockedInfo | null {
  return saveBlocked
}

export function clearSaveBlocked(): void {
  saveBlocked = null
  notifyListeners()
}

/** Izinkan SATU penyimpanan berikutnya melewati gerbang keselamatan (impor yang disengaja). */
let forceNextSave = false

export function requestForceSave(): void {
  forceNextSave = true
}

export function isForceSavePending(): boolean {
  return forceNextSave
}

function notifyListeners() {
  listeners.forEach((l) => {
    try { l() } catch { /* ignore */ }
  })
}

let db: DB = load()
// PENTING: master data demo (seed) TIDAK lagi ditanam di sini.
// Dulu boot selalu mengisi db.serviceMatrix dari seedDB(), sehingga data contoh bisa
// tampak sebagai data asli dan ikut tersimpan. Data master diisi dari cloud/local server.

/** Jendela garansi efektif sebuah unit (eksplisit → data alat → delivery + 12 bulan). */
function unitWarrantyWindow(unit: Unit): { end: string; active: boolean } {
  const today = demoToday()
  const startWarranty = unit.warrantyStartDate || getEquipmentWarrantyStart(unit.serial) || unit.deliveryDate || ''
  const end = unit.warrantyEndDate || getEquipmentWarrantyEnd(unit.serial) || (startWarranty ? addMonths(startWarranty, 12) : '')
  return { end, active: Boolean(end && end >= today) }
}

/** Lengkapi job FGC → PS1 → PS2 → PS3 yang hilang untuk SATU unit.
 *  Idempotent (guard `jobs.has`). Mengembalikan jumlah plan baru yang dibuat. */
function ensureChainForUnit(
  d: DB,
  unit: Unit,
  unitPlans: ServicePlan[],
  custMap: Map<string, Customer>,
  today: string,
  cutoff: string,
): number {
  const { end: effectiveWarrantyEnd, active: isWarrantyActive } = unitWarrantyWindow(unit)
  const isManual = unit.importedFrom === 'manual'

  // PROTEKSI: Jangan auto-generate jika garansi unit sudah habis di masa lalu (> 6 bulan lalu)
  // KECUALI jika unit diinput secara manual oleh user!
  if (!isManual && !isWarrantyActive && effectiveWarrantyEnd && effectiveWarrantyEnd < cutoff) return 0

  const jobs = new Set(unitPlans.map((p) => standardJobKey(p.job) || (p.job || '').trim().toUpperCase()))
  const cust = unit.customerId ? custMap.get(unit.customerId) : undefined
  let created = 0

  // Pastikan SEMUA job dalam rantai FGC → PS1 → PS2 → PS3 ada (isi yang hilang di tengah/bawah)
  for (let idx = 0; idx < JOB_SEQUENCE.length; idx++) {
    const nextJob = JOB_SEQUENCE[idx]
    if (jobs.has(nextJob)) continue
    if (nextJob === 'FGC' && (jobs.has('PS1') || jobs.has('PS2') || jobs.has('PS3'))) {
      const fgcDate = unit.deliveryDate || unit.warrantyStartDate || today
      const fgcPlan: ServicePlan = {
        id: newId(),
        unitId: unit.id,
        unitModel: unit.model,
        serial: unit.serial,
        customerName: cust?.name || '',
        job: 'FGC',
        basis: 'time',
        basisLabel: 'FGC Plan',
        baseDate: fgcDate,
        plannedDate: fgcDate,
        areaZone: unit.areaZone,
        location: unit.location,
        branch: unit.branch,
        partStatus: 'ready',
        partReady: true,
        status: fgcDate <= today ? 'done' : 'planned',
        importedFrom: isManual ? 'manual' : 'import',
        autoFilled: true,
        createdAt: nowISO(),
        updatedAt: nowISO(),
      }
      d.servicePlans.push(fgcPlan)
      unitPlans.push(fgcPlan)
      jobs.add('FGC')
      created++
      continue
    }
    const months = STD_INTERVAL_MONTHS[nextJob] ?? 0

    // Cari plan acuan sebelumnya yang logis
    const prevJob = idx === 1 ? 'FGC' : idx === 2 ? 'PS1' : 'PS2'
    const prevPlan = unitPlans.find((p) => standardJobKey(p.job) === prevJob)
    const baseDate = prevPlan ? prevPlan.plannedDate : (unitPlans[unitPlans.length - 1]?.plannedDate || unit.deliveryDate || today)
    let plannedDate = addMonths(baseDate, months)

    const family = unit.productFamily || inferProductFamily(unit.model, unit.serial)
    const matrix = matrixFor(d, family)
    let hmTarget: number | undefined = undefined
    if (matrix && matrix.intervals && idx > 0) {
      const psIdx = idx - 1
      if (psIdx < matrix.intervals.length) {
        hmTarget = psIdx === 0 ? matrix.intervals[0] : (matrix.intervals[psIdx] - matrix.intervals[psIdx - 1])
      }
    }

    // Hitung tanggal rencana bila unit berbasis HM dan memiliki target interval
    if (unit.serviceBasis === 'hm' && hmTarget) {
      const hmDate = computePlannedDate(
        { basis: 'hm', baseDate, hmInterval: hmTarget, hoursPerDay: unit.hoursPerDay, daysPerWeek: unit.daysPerWeek },
        unit,
        today,
      )
      if (hmDate) plannedDate = hmDate
    }

    // PROTEKSI KETAT: Plan servis berkala dalam masa garansi tidak boleh melebihi tanggal akhir garansi
    if (isWarrantyActive && effectiveWarrantyEnd && plannedDate > effectiveWarrantyEnd) {
      plannedDate = effectiveWarrantyEnd
    }

    // PROTEKSI: Jangan generate plan jika tanggal jatuh tempo sudah lampau (> 6 bulan lalu),
    // KECUALI jika unit masih dalam masa garansi aktif ATAU unit dibuat manual!
    if (!isManual && !isWarrantyActive && plannedDate < cutoff) continue

    const basis = unit.serviceBasis || 'time'

    const newPlan: ServicePlan = {
      id: newId(),
      unitId: unit.id,
      unitModel: unit.model,
      serial: unit.serial,
      customerName: cust?.name || '',
      job: nextJob,
      basis,
      basisLabel: basis === 'hm' && hmTarget ? `${nextJob} (+${hmTarget} HM)` : `${nextJob} Plan`,
      hmInterval: hmTarget,
      baseDate,
      plannedDate,
      areaZone: unit.areaZone,
      location: unit.location,
      branch: unit.branch,
      partStatus: 'not-ready',
      partReady: false,
      status: 'planned',
      importedFrom: isManual ? 'manual' : 'import',
      autoFilled: true,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    }

    const matrixParts = getMatrixPartsForPlan(d, newPlan, unit)
    if (matrixParts.length > 0) {
      newPlan.partStatus = 'not-ready'
      newPlan.partReady = false
      if (!d.partRequirements) d.partRequirements = []
      for (const pr of matrixParts) {
        d.partRequirements.push({
          id: newId(),
          servicePlanId: newPlan.id,
          requiredDate: newPlan.plannedDate,
          material: pr.material,
          description: pr.description,
          qty: pr.qty,
          uom: pr.uom || 'PC',
          support: pr.support,
          interval: newPlan.job,
          note: pr.remarks,
        })
      }
    } else {
      newPlan.partStatus = 'ready'
      newPlan.partReady = true
    }

    d.servicePlans.push(newPlan)
    unitPlans.push(newPlan)
    jobs.add(nextJob)
    created++
  }
  return created
}

/** Upgrade idempotent: lengkapi rantai plan FGC → PS1 → PS2 → PS3 untuk setiap unit.
 *  Jika sebuah unit punya plan PS2, otomatis buat PS3 (dan seterusnya) yang belum ada.
 *  Aman dipanggil berulang — guard `jobs.has` mencegah duplikat.
 *  `branchCode` opsional membatasi ke unit cabang tsb agar tidak mempolusi cabang lain.
 *  `unitIds` opsional membatasi ke unit tertentu (dipakai saat simpan unit agar hemat: satu pass). */
function ensureFullChain(d: DB, branchCode?: string, unitIds?: Set<ID>): boolean {
  const today = demoToday()
  const cutoff = addMonths(today, -6)
  const scope = branchCode && branchCode !== 'HO'
    ? (normalizeBranchCode(branchCode) || branchCode.trim().toUpperCase())
    : undefined
  // Map plan per unit agar tidak .filter() seluruh plan untuk setiap unit
  const plansByUnit = new Map<string, ServicePlan[]>()
  for (const p of d.servicePlans) {
    if (!p.unitId) continue
    const arr = plansByUnit.get(p.unitId)
    if (arr) arr.push(p)
    else plansByUnit.set(p.unitId, [p])
  }
  const custMap = new Map<string, Customer>()
  for (const c of (d.customers || [])) custMap.set(c.id, c)

  let changed = false
  for (const unit of d.units) {
    if (unitIds && !unitIds.has(unit.id)) continue
    if (scope) {
      const ub = unit.branch ? (normalizeBranchCode(unit.branch) || unit.branch).toUpperCase() : undefined
      if (ub && ub !== scope) continue
    }
    // Unit RENTAL: pakai generator ritme bulanan sendiri (12 pekerjaan/tahun),
    // bukan rantai FGC → PS1 → PS2 → PS3 milik unit biasa.
    if (isRentalUnit(d, unit)) {
      if (ensureRentalYearOfPlans(d, unit)) changed = true
      continue
    }
    if (ensureChainForUnit(d, unit, plansByUnit.get(unit.id) || [], custMap, today, cutoff) > 0) changed = true
  }
  return changed
}

/** Perbaiki rantai plan untuk SATU unit pada `db` aktif — dipakai saat unit baru/berubah
 *  disimpan supaya plan service langsung muncul tanpa perlu reload. Idempotent.
 *  Satu pass atas semua plan (bukan .filter per unit) agar bulk edit tetap cepat. */
export function ensureFullChainForUnit(unitId: ID): boolean {
  if (!db.units.some((u) => u.id === unitId)) return false
  const u = db.units.find((x) => x.id === unitId)!
  // Unit RENTAL memakai generator ritme bulanan sendiri (12 pekerjaan/tahun), bukan
  // rantai FGC→PS3 milik unit biasa.
  return isRentalUnit(db, u) ? ensureRentalYearOfPlans(db, u) : ensureFullChain(db, undefined, new Set([unitId]))
}

/**
 * Generator jadwal unit RENTAL: Rolling 3 Plan Bulanan.
 * - Setiap unit rental mempertahankan tepat 3 plan aktif ke depan (status !== 'done').
 * - Servis berjarak 1 bulan (ritme bulanan: PM -> PM -> PS1 -> PM -> PM -> PS2 -> PM -> PM -> PS3 -> PM -> PM -> PS1...).
 * - Pembersihan (Auto-cleanup): Plan lama di luar jendela 3 plan terdekat yang belum dikerjakan
 *   dan tidak memiliki part dipesan / WO / eksekusi langsung dibersihkan beserta part requirement-nya.
 * - Otomatis Maju: Ketika sebuah plan selesai ('done'), plan berikutnya otomatis dibuat di ujung rantai
 *   sehingga selalu ada 3 plan aktif yang siap dikerjakan.
 * - Plan 'done' hasil pengerjaan nyata TIDAK pernah diubah atau dihapus (fakta historis aman).
 * - RENTAL TIDAK punya FGC — FGC artefak dibuang jika belum dikerjakan.
 * - Idempotent: pemanggilan berulang tidak mengubah ID atau merusak data.
 */
export function ensureRentalYearOfPlans(d: DB, unit: Unit): boolean {
  const cust = d.customers?.find((c) => c.id === unit.customerId)
  let changed = false

  const unitPlans = () => d.servicePlans.filter((p) => p.unitId === unit.id)

  const hasExec = new Set(
    (d.serviceExecutions || []).filter((e) => e.servicePlanId).map((e) => e.servicePlanId!),
  )
  const partReqs = d.partRequirements || []
  const hasCommittedParts = new Set(
    partReqs
      .filter((r) => r.servicePlanId && (r.status === 'ordered' || r.status === 'received'))
      .map((r) => r.servicePlanId!),
  )

  /** Plan yang tidak boleh disentuh/dihapus: selesai, ada WO, ada eksekusi, ada part terpesan, atau dibuat manual */
  const isProtected = (p: ServicePlan) =>
    p.status === 'done' ||
    hasExec.has(p.id) ||
    hasCommittedParts.has(p.id) ||
    Boolean(p.workOrderNo) ||
    p.importedFrom === 'manual' ||
    Boolean(p.mechanicIds && p.mechanicIds.length > 0)

  // 1. Buang FGC artefak (rental tidak mengenal FGC)
  const fgcArtifacts = unitPlans().filter((p) => standardJobKey(p.job) === 'FGC' && !isProtected(p))
  if (fgcArtifacts.length > 0) {
    const drop = new Set(fgcArtifacts.map((p) => p.id))
    d.servicePlans = d.servicePlans.filter((p) => !drop.has(p.id))
    if (d.partRequirements) {
      d.partRequirements = d.partRequirements.filter((pr) => !pr.servicePlanId || !drop.has(pr.servicePlanId))
    }
    changed = true
  }

  // 2. Pilah plan selesai vs plan aktif ke depan
  const allCurrent = unitPlans()
  const donePlans = allCurrent
    .filter((p) => p.status === 'done')
    .sort((a, b) => (a.plannedDate || '').localeCompare(b.plannedDate || '') || a.id.localeCompare(b.id))

  const activePlans = allCurrent
    .filter((p) => p.status !== 'done')
    .sort((a, b) => (a.plannedDate || '').localeCompare(b.plannedDate || '') || a.id.localeCompare(b.id))

  // 3. PEMBERSIHAN: jika active upcoming plans > 3, pangkas plan ke-4 ke atas yang tidak terlindungi
  if (activePlans.length > 3) {
    const toDrop: ServicePlan[] = []
    const keptActive: ServicePlan[] = []

    for (let idx = 0; idx < activePlans.length; idx++) {
      const p = activePlans[idx]
      if (idx < 3) {
        keptActive.push(p)
      } else {
        if (!isProtected(p)) {
          toDrop.push(p)
        } else {
          keptActive.push(p)
        }
      }
    }

    if (toDrop.length > 0) {
      const dropIds = new Set(toDrop.map((p) => p.id))
      d.servicePlans = d.servicePlans.filter((p) => !dropIds.has(p.id))
      if (d.partRequirements) {
        d.partRequirements = d.partRequirements.filter((pr) => !pr.servicePlanId || !dropIds.has(pr.servicePlanId))
      }
      changed = true
      activePlans.length = 0
      activePlans.push(...keptActive)
    }
  }

  // 4. OTOMATIS MAJU: lengkapi hingga tepat 3 plan aktif ke depan
  const targetCount = 3
  while (activePlans.length < targetCount) {
    const allSorted = [...donePlans, ...activePlans].sort((a, b) =>
      (a.plannedDate || '').localeCompare(b.plannedDate || '') || a.id.localeCompare(b.id)
    )

    let nextPlannedDate = ''
    let nextJob = 'PM'

    if (allSorted.length === 0) {
      nextPlannedDate = unit.deliveryDate || unit.warrantyStartDate || demoToday()
      nextJob = 'PM'
    } else {
      const lastPlan = allSorted[allSorted.length - 1]
      const refDate = lastPlan.plannedDate || demoToday()
      nextPlannedDate = addMonths(refDate, 1)

      const lastJob = standardJobKey(lastPlan.job)
      if (lastJob === 'PS1' || lastJob === 'PS2' || lastJob === 'PS3') {
        // Setelah PS selalu mulai 2x PM
        nextJob = 'PM'
      } else {
        // lastJob adalah PM. Hitung berapa streak PM berturut-turut setelah PS terakhir
        let pmStreak = 0
        let lastPsJob = ''
        for (let i = allSorted.length - 1; i >= 0; i--) {
          const j = standardJobKey(allSorted[i].job)
          if (j === 'PM') {
            pmStreak++
          } else if (j === 'PS1' || j === 'PS2' || j === 'PS3') {
            lastPsJob = j
            break
          }
        }

        if (pmStreak < 2) {
          nextJob = 'PM'
        } else {
          if (lastPsJob === 'PS1') nextJob = 'PS2'
          else if (lastPsJob === 'PS2') nextJob = 'PS3'
          else if (lastPsJob === 'PS3') nextJob = 'PS1'
          else nextJob = 'PS1'
        }
      }
    }

    const newRentalPlan: ServicePlan = {
      id: newId(),
      unitId: unit.id,
      unitModel: unit.model,
      serial: unit.serial,
      customerName: cust?.name || 'RENTAL',
      job: nextJob,
      basis: 'time',
      basisLabel: `${nextJob} Rental`,
      baseDate: nextPlannedDate,
      plannedDate: nextPlannedDate,
      areaZone: unit.areaZone,
      location: unit.location,
      branch: unit.branch,
      partStatus: 'not-ready',
      status: 'planned',
      importedFrom: 'import',
      autoFilled: true,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    }

    d.servicePlans.push(newRentalPlan)
    activePlans.push(newRentalPlan)
    changed = true

    const matrixParts = getMatrixPartsForPlan(d, newRentalPlan, unit)
    if (matrixParts.length > 0) {
      if (!d.partRequirements) d.partRequirements = []
      for (const pr of matrixParts) {
        d.partRequirements.push({
          id: newId(),
          servicePlanId: newRentalPlan.id,
          requiredDate: newRentalPlan.plannedDate,
          material: pr.material,
          description: pr.description,
          qty: pr.qty,
          uom: pr.uom || 'PC',
          support: pr.support,
          interval: newRentalPlan.job,
          note: pr.remarks,
        })
      }
    }
  }

  // 5. Sinkronisasi atribut unit yang mungkin berubah
  for (const p of activePlans) {
    if (p.unitModel !== unit.model) { p.unitModel = unit.model; changed = true }
    if (p.serial !== unit.serial) { p.serial = unit.serial; changed = true }
    if (cust?.name && p.customerName !== cust.name) { p.customerName = cust.name; changed = true }
  }

  return changed
}

/** Bersihkan plan auto-filled lama (> 6 bulan lalu) yang masih planned agar tidak membebani daftar Overdue */
function cleanObsoleteAutoFilledPlans(d: DB): boolean {
  const today = demoToday()
  const cutoff = addMonths(today, -6)
  const initialCount = d.servicePlans.length
  const unitMap = new Map<string, Unit>()
  for (const u of d.units) unitMap.set(u.id, u)

  // Jejak apa pun yang menandakan plan ini nyata (bukan artefak kosong) - jangan pernah dihapus.
  const planIdsWithParts = new Set(
    d.partRequirements.filter((pr) => pr.servicePlanId).map((pr) => pr.servicePlanId as string),
  )

  d.servicePlans = d.servicePlans.filter((p) => {
    // FIX: hanya artefak murni (autoFilled tanpa jejak apa pun) yang boleh dibersihkan.
    if (!p.autoFilled) return true
    if (p.status === 'done') return true
    // PROTEKSI: data hasil upload/import user = data nyata, bukan artefak. JANGAN hapus.
    if (p.importedFrom === 'import') return true
    // PROTEKSI: rencana buatan MANUSIA (dibuat lewat form). JANGAN hapus.
    if (p.importedFrom === 'manual') return true
    // PROTEKSI: plan yang sudah punya part / WO = sudah dipesan. JANGAN hapus.
    if (planIdsWithParts.has(p.id)) return true
    if (p.workOrderNo) return true
    const u = p.unitId ? unitMap.get(p.unitId) : undefined
    if (u?.importedFrom === 'manual') return true
    if (u?.importedFrom === 'import') return true
    // PROTEKSI: Jangan hapus plan jika unit masih dalam masa garansi aktif!
    if (u) {
      const startWarranty = u.warrantyStartDate || getEquipmentWarrantyStart(u.serial) || u.deliveryDate || ''
      const effectiveWarrantyEnd = u.warrantyEndDate || getEquipmentWarrantyEnd(u.serial) || (startWarranty ? addMonths(startWarranty, 12) : '')
      if (effectiveWarrantyEnd && effectiveWarrantyEnd >= today) return true
    }
    if (p.plannedDate && p.plannedDate < cutoff) return false
    return true
  })
  return d.servicePlans.length !== initialCount
}

/** Deduplikasi partRequirements jika ada data kembar (misal dari sinkronisasi multi-sesi lama atau auto-link import) */
export function deduplicatePartRequirements(d: DB): boolean {
  if (!d || !Array.isArray(d.partRequirements) || d.partRequirements.length === 0) return false
  const initialCount = d.partRequirements.length
  const bestMap = new Map<string, PartRequirement>()
  const nonKeyed: PartRequirement[] = []

  for (const pr of d.partRequirements) {
    if (!pr || typeof pr !== 'object') continue
    const planId = String(pr.servicePlanId || '').trim()
    const mat = String(pr.material || '').trim().toUpperCase()
    const note = String(pr.note || '').trim().toLowerCase()
    if (!planId || !mat) {
      nonKeyed.push(pr)
      continue
    }
    const key = `${planId}|${mat}|${note}`
    const existing = bestMap.get(key)
    if (!existing) {
      bestMap.set(key, pr)
    } else {
      const scoreCurr = (pr.support ? 4 : 0) + (pr.note ? 2 : 0) + (pr.interval ? 1 : 0)
      const scorePrev = (existing.support ? 4 : 0) + (existing.note ? 2 : 0) + (existing.interval ? 1 : 0)
      if (scoreCurr > scorePrev) {
        bestMap.set(key, pr)
      } else {
        if (!existing.support && pr.support) existing.support = pr.support
        if (!existing.note && pr.note) existing.note = pr.note
        if (!existing.interval && pr.interval) existing.interval = pr.interval
      }
    }
  }

  const cleaned = [...bestMap.values(), ...nonKeyed]
  if (cleaned.length !== initialCount) {
    d.partRequirements = cleaned
    return true
  }
  return false
}

  /** Migrasi: tandai plan yang diisi otomatis oleh ensureFullChain (autoFilled=true).
   *  FIX: acuan 'plan asli' BUKAN seedDB() — seed developer bukan definisi data asli user.
   *  Plan yang punya importedFrom (hasil upload, buatan manusia) = data nyata, JANGAN ditandai.
   *  Hanya plan tanpa importedFrom (lahir dari ensureFullChain) yang ditandai autoFilled.
   *  Idempotent — aman dipanggil berulang. */
  function markAutoFilled(d: DB): boolean {
    let changed = false
    for (const p of d.servicePlans) {
      if (p.autoFilled) continue
      // Plan dengan jejak asal-usul apa pun = data nyata user (upload / manual).
      if (p.importedFrom) continue
      p.autoFilled = true
      changed = true
    }
    return changed
  }

  /** Pastikan ada data realistis untuk mitigasi risiko (garansi) */
  function ensureRiskMitigationSeedData(d: DB): boolean {
    let changed = false
    const today = demoToday()

    // 3. Pastikan kepatuhan masa garansi standar prinsipal 1 tahun (12 bulan).
    // JANGAN pernah meng-overwrite u.warrantyEndDate dengan nilai acak/dummy relatif.
    // Pulihkan dari data resmi SAP (EQUIPMENT_WARRANTY_MAP) atau fallback 12 bulan sejak unit delivery.
    for (const u of (d.units || [])) {
      if (!u.serial) continue
      const rawSn = u.serial.trim().toUpperCase()
      const we = getEquipmentWarrantyEnd(rawSn)
      const ws = getEquipmentWarrantyStart(rawSn)
      if (we && u.warrantyEndDate !== we) {
        u.warrantyEndDate = we
        changed = true
      }
      if (ws && (!u.warrantyStartDate || u.warrantyStartDate !== ws)) {
        u.warrantyStartDate = ws
        changed = true
      }
      if (!u.warrantyEndDate && u.deliveryDate) {
        u.warrantyEndDate = addMonths(u.deliveryDate, 12)
        changed = true
      }
    }

    return changed
  }

/** Daftar nama Sales Employee / BC (Business Consultant) internal PT Bina Pertiwi */
export const KNOWN_SALES_EMPLOYEES = new Set([
  'TRIAZ BANGGA ROMODHON',
  'MUHAMMAD ARIEF RAHMAN ANSHARI',
  'DIPTA PRAHARSA',
  'MUSTOFA',
  'ROSSI JUNIPER MS',
  'CHRYSANTINO PARTOHAP SIANTURI',
  'IRMAN FIRMANSYAH',
  'FIRMAN RAMADHAN',
  'SAMUEL BRYANGO',
  "FIRMAN SYA'RONI",
  'ERICK RINALDI',
  'TRIO PRADITYA',
  'ANDRI TAUFANI',
  'FARIDZI RIDHO NUGRAHA',
  'JEKSON TOMMY GUNAWAN',
  'WAHYU PRIHANTORO',
  'FAJAR SATRIA PRADANA',
  'MUHAMAD IHSAN FAUZI',
  'ELFIN BUDIANTO',
  'PUGUH WIDYA SISWANTO',
  'SIHAR CHANDRA BUDI PUTRA MANULLANG',
  'DINAR AYANG PRASOJO',
  'FRIZKY MARWAN SATYA',
  'RIZKY MAULANA',
  'ANDROMEDA ARDIAN',
  'REVO CHANDRA',
  'ALAM FIRMANSYAH',
  'ROHMAT SLAMET RIYADI',
  'MUHAMAD KADRI',
  'ANDI SUGIARTO',
  'WIDHY PRASETYO',
  'ADITYA WARDANA',
  'ANGGI FIRWANTA',
  'AULIA RAHMAN ABDILAH S.',
  'RISMA TRI UTOMO',
  'RIDHO SAPUTRA',
  'FAJAR KURNIA ROBBY',
  'RENDRI DWIJAYA',
  'RAMARULAN',
  'RICHI RIVAY SITORUS',
  'ALDO YOSADIANO PRAVADITYA',
  'MOHAMAD ELVAN PRAYOGA SUTISNA',
  'EKA RAMADHAN ANASAPUTRA',
  'SANDI WIRANDA',
  'WAHYU WIDIARSO',
  'FACHRI BUSTAMAM',
  'DWI NURCAHYO',
  'MAHENDRA TORO MAULANA',
  'HUSNI RIZQI AFANDA',
  'PRAMUDYA RIKY DWIGANTARA',
  'ANJAS BAKHTIAR WIBISONO',
  'ARIF GUNAWAN',
  'OKI SATRIA WIRA',
  'YAYAN KRISTIAN ARBI',
  'DZULAFKAR NURANGKASA',
  'DAVID GILBERT SIAHAAN',
  'VERDY RAHMAN AZIS',
  'ROMADHONY BAZAR',
  'ANDIKA ALPRIANO SURBAKTI',
  'SADAM HUSEIN',
  'ILHAM',
  'ERNANDA',
  'ARI EFENDI',
  'RADITA RISKI RAMADAN',
  'HARITZ FIRMANDITA P.',
  'KHAIRUL AKBAR',
  'ABDULLAH KHADIQ',
  'EDI SUTOTO',
  'WAKHID SURAHMAN',
  'MUHAMMAD FARID ALFA RIZKI',
  'MUHAMMAD RIFQI ZAIDAN AL-HUDA',
  'S.A. TUAHTA PELAWI',
  'RYAN YUDHISTIRA FITRAH CHANDRA',
  'APRI SULENDRA',
  'WILYARTO HAMZAH',
  'REXA GORZALINO MAREWA',
  'ODYE ALDINO',
  'AHMAD AZHAR BASYIR',
  'LINTANG CHALIFA NAYAKA KWANDA',
  'MUHAMMAD FARHAN GHIFARI',
  'AFFIYAN NUR ROHIIMUS SULTHON',
  'AKBAR KOLINKAEL DWI PUTRA',
  'CHARDINAL TIMOTHY SIMATUPANG',
  'DIOFANO PUTERA',
  'YUDI DERMAWAN',
  'DOVIT PRASETIYONO',
  'IQBAALYANWAR RIZKY ADISAPUTRA',
  'DIMAS DAVA PRATAMA',
  'RIDWAN TAUFIQ MAULANA',
  'SAHAL AKBAR',
  'WINDU NUROHMAN',
  'RAFIF PANDE RAJA',
])

export function isSalesEmployee(name?: string): boolean {
  if (!name) return false
  const up = name.trim().toUpperCase()
  if (KNOWN_SALES_EMPLOYEES.has(up)) return true
  return Array.from(KNOWN_SALES_EMPLOYEES).some((se) => se === up || up.includes(se) || se.includes(up))
}

/**
 * Isolasi Cabang Ketat: Pastikan database cabang tertentu bersih dari data cabang lain.
 * Contoh: Cabang SDP (Sidrap) tidak boleh memuat unit/plan milik Palembang (PLB), Muara Enim, Balikpapan, dsb.
 */
export function sanitizeBranchDatabase(d: DB, branchCode: string): boolean {
  if (!branchCode || branchCode === 'HO' || !d) return false
  const code = normalizeBranchCode(branchCode) || branchCode.trim().toUpperCase()
  let changed = false

  const NON_SDP_FOREIGN_CUST_KEYWORDS = [
    'DINAS PEMADAM KEBAKARAN', 'ARUM MAKMUR', 'MUKTI JAYA', 'GUTHRIE PECCONINA',
    'DHIO WIRA ALANDA', 'BUKIT BINTANG SAWIT', 'BRAHMA BINABAKTI', 'HINDOLI',
    'KARYA SAWITINDO MAS', 'DASA ANUGRAH SEJATI', 'INTI INDOSAWIT SUBUR',
    'SAWIT JUJUHAN ABADI', 'BINA SAINS CEMERLANG',
    'A&T ENGINEERING', 'KUMALA JAMBI PRAKASA', 'DINAMIKA SELARAS JAYA',
    'PUTRA PERKASA ABADI', 'MUSI HUTAN PERSADA', 'KERETA API INDONESIA',
    'REZEKI BERSAMA ENERGY', 'PERTAMINA GEOTHERMAL',
  ]

  const NON_SULAWESI_WORDS = [
    'muara enim', 'tanjung enim', 'balikpapan', 'palembang', 'jambi', 'sungai lilin',
    'lahat', 'batu kajang', 'bengkulu', 'lampung', 'lubuk linggau', 'banyuasin',
    'sekayu', 'prabumulih', 'bangka', 'belitung', 'samarinda', 'banjarmasin',
    'pontianak', 'tarakan', 'surabaya', 'semarang', 'jakarta', 'bandung', 'medan',
    'pekanbaru', 'padang', 'tanjung pinang', 'batam', 'tanjung redieb', 'berau',
    'sangatta', 'bontang', 'pasar kemis',
  ]

  const isMismatchSulawesi = (val?: string) => {
    if (!val) return false
    const lower = val.toLowerCase().trim()
    const upper = val.toUpperCase().trim()
    return (
      NON_SULAWESI_LOCATIONS.has(upper) ||
      SOUTH_SUMATRA_LOCATIONS.has(val) ||
      NON_SULAWESI_WORDS.some((w) => lower === w || lower.includes(w))
    )
  }

  const custMap = new Map((d.customers || []).map((c) => [c.id, c]))

  // 1. Bersihkan unit yang bukan milik cabang ini
  if (Array.isArray(d.units)) {
    const prevUnitsCount = d.units.length
    d.units = d.units.filter((u) => {
      const ub = normalizeBranchCode(u.branch) || (u.branch ? u.branch.trim().toUpperCase() : undefined)
      // Jika unit memiliki cabang eksplisit dan bukan cabang ini, buang!
      if (ub && ub !== code) return false

      const c = u.customerId ? custMap.get(u.customerId) : undefined
      const cName = (c?.name || '').toUpperCase()

      // Khusus Cabang SDP (Sidrap): Tolak unit-unit korporasi luar pulau dari sisa database lama
      if (code === 'SDP') {
        if (NON_SDP_FOREIGN_CUST_KEYWORDS.some((k) => cName.includes(k))) return false
        if (['61528', '61543', '61520', '61069', '362756', '72551', '16469', '16472', '15710', '16486', '16480', '16475'].includes(u.serial)) return false
      }

      // Khusus Cabang JKT (DKI Jakarta, Banten, Jawa Barat, dan Ekspor Honiara):
      // Tolak unit-unit yang site fisiknya berada di cabang daerah lain
      if (code === 'JKT') {
        const loc = (u.location || '').toUpperCase()
        const area = (u.areaZone || '').toUpperCase()
        const isExport = cName.includes('NEW BRITAIN') || loc.includes('HONIARA') || loc.includes('SOLOMON')
        const isJabar = loc.includes('SUMEDANG') || loc.includes('KARAWANG') || loc.includes('PURWAKARTA') || loc.includes('SUBANG') || loc.includes('CIREBON') || loc.includes('BOGOR') || loc.includes('DEPOK') || loc.includes('BEKASI') || loc.includes('BANDUNG') || loc.includes('SUKABUMI') || loc.includes('CIANJUR')
        if (!isExport && !isJabar) {
          const NON_JKT_REGEX = /(^|[^A-Z0-9])(BANJARMASIN|BANJARBARU|TABALONG|SAMARINDA|KUTAI|SANGATTA|BERAU|BALIKPAPAN|PASIR|PENAJAM|MEDAN|DELI\s+SERDANG|TEBING\s+TINGGI|LABURA|PALEMBANG|MUARA\s+ENIM|LAHAT|BANYUASIN|LAMPUNG|PEKANBARU|DUMAI|RIAU|SIDRAP|MAKASSAR|LUWU|WAJO|SURABAYA|GRESIK|JEMBER|CILACAP|SEMARANG|DEMAK|KUDUS|SOLO|BANYUMAS|KARANGANYAR|PURWOKERTO)([^A-Z0-9]|$)/
          if (NON_JKT_REGEX.test(loc) || NON_JKT_REGEX.test(area)) {
            return false
          }
        }
      }

      // Jika unit tidak memiliki cabang (misal seed data Palembang u1 s/d u204):
      // Jika kita berada di cabang selain PLB, jangan izinkan unit seed Palembang masuk!
      if (!ub && code !== 'PLB') {
        if (/^u\d+$/i.test(u.id)) return false
        const loc = (u.location || '').toLowerCase()
        const area = (u.areaZone || '').toLowerCase()
        if (
          loc.includes('palembang') || loc.includes('muara enim') || loc.includes('lahat') ||
          loc.includes('banyuasin') || loc.includes('sekayu') || loc.includes('prabumulih') ||
          loc.includes('bangka') || loc.includes('belitung') || loc.includes('lampung') ||
          area.includes('palembang') || area.includes('sumatera')
        ) {
          return false
        }
      }
      return true
    })
    if (d.units.length !== prevUnitsCount) changed = true

    // Pastikan semua unit yang tersisa di cabang ini disinkronkan lokasinya & diberi branch = code
    for (const u of d.units) {
      if (!u.branch || normalizeBranchCode(u.branch) !== code) {
        u.branch = code
        changed = true
      }
      const c = u.customerId ? custMap.get(u.customerId) : undefined
      const cName = (c?.name || '').toUpperCase()

      if (code === 'SDP') {
        if (cName.includes('BERLIAN SAMUDERA') || cName.includes('UNITED TRACTORS')) {
          if (u.location !== 'Makassar' || u.areaZone !== 'Zona Makassar') {
            u.location = 'Makassar'
            u.areaZone = 'Zona Makassar'
            changed = true
          }
        } else if (cName.includes('PETROSEA')) {
          if (u.location !== 'Sidrap' || u.areaZone !== 'Zona Sidrap') {
            u.location = 'Sidrap'
            u.areaZone = 'Zona Sidrap'
            changed = true
          }
        } else if (isMismatchSulawesi(u.location) || isMismatchSulawesi(u.areaZone)) {
          const detected = detectActualSiteLocation(c?.name, 'SDP', u.location)
          u.location = detected.loc
          u.areaZone = detected.zone
          changed = true
        }
      } else if (code === 'JKT') {
        const isExport = cName.includes('NEW BRITAIN') || (u.location || '').toUpperCase().includes('HONIARA') || (u.location || '').toUpperCase().includes('SOLOMON')
        if (isExport) {
          if (u.location !== 'Honiara, Solomon Islands') {
            u.location = 'Honiara, Solomon Islands'
            u.areaZone = 'Zona Luar Negeri (Ekspor)'
            changed = true
          }
        }
      } else if (code !== 'PLB') {
        const hub = BRANCH_HUB_MAP[code]
        if (hub) {
          const locUpper = (u.location || '').toUpperCase()
          const isInvalid = SOUTH_SUMATRA_LOCATIONS.has(u.location || '') || locUpper.includes('PALEMBANG') || (u.areaZone && u.areaZone.includes('Palembang'))
          if (isInvalid) {
            const detected = detectActualSiteLocation(c?.name, code, u.location)
            u.location = detected.loc
            u.areaZone = detected.zone
            changed = true
          }
        }
      }
    }
  }

  const validUnitIds = new Set(d.units.map((u) => u.id))
  const validSerials = new Set(d.units.map((u) => (u.serial || '').trim().toUpperCase()))
  const validUnitMap = new Map(d.units.map((u) => [u.id, u]))

  // 2. Bersihkan customer yang tidak memiliki unit/plan lagi di cabang ini atau milik cabang asing
  if (Array.isArray(d.customers)) {
    const activeCustIds = new Set(d.units.map((u) => u.customerId).filter(Boolean))
    const prevCustCount = d.customers.length
    d.customers = d.customers.filter((c) => {
      const cb = normalizeBranchCode(c.branch) || (c.branch ? c.branch.trim().toUpperCase() : undefined)
      if (cb && cb !== code && !activeCustIds.has(c.id)) return false
      if (/^c\d+$/i.test(c.id) && code !== 'PLB' && !activeCustIds.has(c.id)) return false

      const cName = (c.name || '').toUpperCase()
      if (code === 'SDP') {
        if (NON_SDP_FOREIGN_CUST_KEYWORDS.some((k) => cName.includes(k))) return false
        if (!activeCustIds.has(c.id)) return false
      }
      if (code === 'JKT') {
        if (!activeCustIds.has(c.id)) return false
      }
      return true
    })
    if (d.customers.length !== prevCustCount) changed = true

    for (const c of d.customers) {
      if (!c.branch || normalizeBranchCode(c.branch) !== code) {
        c.branch = code
        changed = true
      }
      if (!c.phone || !c.phone.trim()) {
        c.phone = WA_ADMIN.display
        changed = true
      }
      const cName = (c.name || '').toUpperCase()
      if (code === 'SDP') {
        if (cName.includes('BERLIAN SAMUDERA') || cName.includes('UNITED TRACTORS')) {
          if (c.location !== 'Makassar' || c.areaZone !== 'Zona Makassar') {
            c.location = 'Makassar'
            c.areaZone = 'Zona Makassar'
            changed = true
          }
        } else if (cName.includes('PETROSEA')) {
          if (c.location !== 'Sidrap' || c.areaZone !== 'Zona Sidrap') {
            c.location = 'Sidrap'
            c.areaZone = 'Zona Sidrap'
            changed = true
          }
        } else if (isMismatchSulawesi(c.location) || isMismatchSulawesi(c.areaZone)) {
          const detected = detectActualSiteLocation(c.name, 'SDP', c.location)
          c.location = detected.loc
          c.areaZone = detected.zone
          changed = true
        }
      } else if (code !== 'PLB') {
        const hub = BRANCH_HUB_MAP[code]
        if (hub) {
          const locUpper = (c.location || '').toUpperCase()
          const isInvalid = SOUTH_SUMATRA_LOCATIONS.has(c.location || '') || locUpper.includes('PALEMBANG') || (c.areaZone && c.areaZone.includes('Palembang'))
          if (isInvalid) {
            const detected = detectActualSiteLocation(c.name, code, c.location)
            c.location = detected.loc
            c.areaZone = detected.zone
            changed = true
          }
        }
      }
    }
  }

  // 3. Bersihkan plan yang unitnya tidak valid atau cabangnya bukan cabang ini
  if (Array.isArray(d.servicePlans)) {
    const prevPlansCount = d.servicePlans.length
    d.servicePlans = d.servicePlans.filter((p) => {
      const pb = normalizeBranchCode(p.branch) || (p.branch ? p.branch.trim().toUpperCase() : undefined)
      if (pb && pb !== code) return false
      const isRplOrNonPs = Boolean(p.id && p.id.startsWith('plan-rpl-')) || ['NON-PS', 'SVC', 'REQ SERVICE', 'REPAIR', 'PROJECT', 'OVERHAUL'].includes((p.serviceType || p.job || '').trim().toUpperCase()) || (p.customerName || '').toUpperCase().includes('REQ SERVICE');
      if (p.unitId && !validUnitIds.has(p.unitId) && !isRplOrNonPs) return false;
      const sn = (p.serial || '').trim().toUpperCase();
      if (sn && sn !== '-' && !validSerials.has(sn) && !isRplOrNonPs) return false
      // Seed plan p1 s/d p204 milik Palembang jika di luar PLB
      if (/^p\d+$/i.test(p.id) && code !== 'PLB') return false

      const cName = (p.customerName || '').toUpperCase()
      if (code === 'SDP' && NON_SDP_FOREIGN_CUST_KEYWORDS.some((k) => cName.includes(k))) return false
      return true
    })
    if (d.servicePlans.length !== prevPlansCount) changed = true

    for (const p of d.servicePlans) {
      if (!p.branch || normalizeBranchCode(p.branch) !== code) {
        p.branch = code
        changed = true
      }
      const u = p.unitId ? validUnitMap.get(p.unitId) : undefined
      if (u) {
        if (p.location !== u.location || p.areaZone !== u.areaZone) {
          p.location = u.location
          p.areaZone = u.areaZone
          changed = true
        }
      } else {
        const cName = (p.customerName || '').toUpperCase()
        if (code === 'SDP') {
          if (cName.includes('BERLIAN SAMUDERA') || cName.includes('UNITED TRACTORS')) {
            p.location = 'Makassar'
            p.areaZone = 'Zona Makassar'
            changed = true
          } else if (cName.includes('PETROSEA')) {
            p.location = 'Sidrap'
            p.areaZone = 'Zona Sidrap'
            changed = true
          } else if (isMismatchSulawesi(p.location) || isMismatchSulawesi(p.areaZone)) {
            const detected = detectActualSiteLocation(p.customerName, 'SDP', p.location)
            p.location = detected.loc
            p.areaZone = detected.zone
            changed = true
          }
        } else if (code !== 'PLB') {
          const hub = BRANCH_HUB_MAP[code]
          if (hub) {
            const locUpper = (p.location || '').toUpperCase()
            const isInvalid = SOUTH_SUMATRA_LOCATIONS.has(p.location || '') || locUpper.includes('PALEMBANG') || (p.areaZone && p.areaZone.includes('Palembang'))
            if (isInvalid) {
              const detected = detectActualSiteLocation(p.customerName, code, p.location)
              p.location = detected.loc
              p.areaZone = detected.zone
              changed = true
            }
          }
        }
      }
    }
  }

  const validPlanIds = new Set(d.servicePlans.map((p) => p.id))

  // 4. Bersihkan part requirements yatim
  if (Array.isArray(d.partRequirements)) {
    const prevPartsCount = d.partRequirements.length
    d.partRequirements = d.partRequirements.filter((pr) => validPlanIds.has(pr.servicePlanId))
    if (d.partRequirements.length !== prevPartsCount) changed = true
  }

  // 5. Bersihkan service executions yatim & sesuaikan catatan
  if (Array.isArray(d.serviceExecutions)) {
    const prevExecCount = d.serviceExecutions.length
    d.serviceExecutions = d.serviceExecutions.filter((ex) => validPlanIds.has(ex.servicePlanId))
    if (d.serviceExecutions.length !== prevExecCount) changed = true

    if (code === 'SDP') {
      for (const ex of d.serviceExecutions) {
        if (ex.additionalCostNote && isMismatchSulawesi(ex.additionalCostNote)) {
          ex.additionalCostNote = 'Transport & Mobilisasi ke Zona Sidrap'
          changed = true
        }
      }
    }
  }

  // 6. Bersihkan, isolasi, dan sinkronkan data mekanik cabang
  if (Array.isArray(d.mechanics)) {
    const prevMechsCount = d.mechanics.length
    d.mechanics = d.mechanics.filter((m) => {
      const mb = normalizeBranchCode(m.branch) || (m.branch ? m.branch.trim().toUpperCase() : undefined)
      // Jika mekanik memiliki cabang eksplisit dan bukan cabang ini, tolak!
      if (mb && mb !== code) return false
      // Jika mekanik tidak memiliki cabang dan kita bukan di PLB, jangan biarkan seed mekanik Palembang bocor ke cabang lain!
      if (!mb && code !== 'PLB') return false
      return true
    })
    if (d.mechanics.length !== prevMechsCount) changed = true

    // Sinkronkan data mekanik cabang dan buang duplikat nama
    const seenMechNames = new Set<string>()
    const dedupedMechs: Mechanic[] = []
    for (const m of d.mechanics) {
      const normName = (m.name || '').trim().toUpperCase()
      if (!normName || seenMechNames.has(normName)) {
        changed = true
        continue
      }
      seenMechNames.add(normName)

      if (code === 'SDP') {
        if (m.location === 'Palembang' || m.areaZone === 'Palembang' || m.areaZone === 'Zona Palembang') {
          m.location = 'Sidrap'
          m.areaZone = 'Zona Sidrap'
          m.branch = 'SDP'
          changed = true
        }
      } else if (code === 'BLP') {
        if (m.location === 'Palembang' || m.areaZone === 'Palembang' || m.areaZone === 'Zona Palembang') {
          m.location = 'Balikpapan'
          m.areaZone = 'Zona Balikpapan'
          m.branch = 'BLP'
          changed = true
        }
      }
      if (!m.branch || normalizeBranchCode(m.branch) !== code) {
        m.branch = code
        changed = true
      }
      dedupedMechs.push(m)
    }
    d.mechanics = dedupedMechs
  }

  // 7. Pengaturan nomor HP tujuan WhatsApp:
  // Nomor HP tujuan / test default diset ke nomor admin: 0821-8968-2825
  const cfgs = [(d as any).waAlertConfig, (d as any).waAlertSettings].filter(Boolean)
  for (const cfg of cfgs) {
    if (!cfg.testPhone || !cfg.testPhone.trim()) {
      cfg.testPhone = WA_ADMIN.display
      changed = true
    }
  }

  return changed
}

/** Urutan tahap servis untuk unit NON-RENTAL. */
const CHAIN_ORDER = ['FGC', 'PS1', 'PS2', 'PS3']

/**
 * Selaraskan rantai plan sebuah unit: tiap plan mengikuti tanggal plan SEBELUMNYA
 * ditambah interval tahapnya. Berlaku maju maupun mundur.
 *
 * Aturan:
 * - Plan berstatus 'done' adalah fakta pengerjaan → tanggalnya TIDAK pernah diubah,
 *   dan menjadi titik acuan baru untuk plan sesudahnya.
 * - Unit RENTAL memakai ritme bulanan sendiri (+1 bulan tiap pekerjaan, 12x setahun),
 *   terpisah dari interval standar unit biasa.
 * - Unit biasa: FGC = Delivery (+0), PS1 +1 bln, PS2 +3 bln, PS3 +6 bln dari pekerjaan sebelumnya (STD_INTERVAL_MONTHS).
 * - Semua basis (time/hm/manual) mengikuti tanggal, sesuai keputusan user.
 * - Tanggal tidak melewati akhir garansi (unit biasa). Rental berjalan terus.
 * - Idempotent: hanya menulis bila tanggal benar-benar berubah.
 */
export function cascadePlanChain(d: DB, unitIds?: Set<ID>, anchorPlanId?: ID): boolean {
  return cascadePlanChainDetailed(d, unitIds, anchorPlanId).changed
}

/**
 * Sama seperti cascadePlanChain, tapi juga melaporkan plan mana yang bergeser
 * (dipakai untuk notifikasi + tombol batal). Lihat cascadePlanChain untuk aturannya.
 *
 * `anchorPlanId` = plan yang baru disimpan/diubah user. Tanggalnya TIDAK dihitung ulang
 * (itu keputusan user), dan justru jadi titik awal perhitungan plan-plan sesudahnya.
 */
export function cascadePlanChainDetailed(
  d: DB,
  unitIds?: Set<ID>,
  anchorPlanId?: ID,
): { changed: boolean; moved: Array<{ planId: ID; job: string; from: string; to: string; serial: string }> } {
  let changed = false
  const moved: Array<{ planId: ID; job: string; from: string; to: string; serial: string }> = []
  const plansByUnit = new Map<string, ServicePlan[]>()
  for (const p of d.servicePlans) {
    if (!p.unitId) continue
    const arr = plansByUnit.get(p.unitId)
    if (arr) arr.push(p)
    else plansByUnit.set(p.unitId, [p])
  }

  for (const u of d.units) {
    if (unitIds && !unitIds.has(u.id)) continue
    const unitPlans = plansByUnit.get(u.id) || []
    if (unitPlans.length < 2) continue

    const rental = isRentalUnit(d, u)

    // Susun urutan rantai: rental urut tanggal (ritme bulanan), non-rental urut tahap.
    let ordered: ServicePlan[]
    if (rental) {
      ordered = [...unitPlans].sort((a, b) => (a.plannedDate || '').localeCompare(b.plannedDate || ''))
    } else {
      ordered = [...unitPlans].sort((a, b) => {
        const ra = CHAIN_ORDER.indexOf(standardJobKey(a.job))
        const rb = CHAIN_ORDER.indexOf(standardJobKey(b.job))
        const ka = ra < 0 ? 99 : ra
        const kb = rb < 0 ? 99 : rb
        if (ka !== kb) return ka - kb
        return (a.plannedDate || '').localeCompare(b.plannedDate || '')
      })
    }

    let prevDate: string | undefined
    for (const p of ordered) {
      const key = standardJobKey(p.job)

      // Non-rental: job di luar rantai FGC→PS1→PS2→PS3 (mis. PM/Repair) BUKAN bagian rantai.
      // Jangan digeser — kalau dipaksa, intervalnya 0 dan tanggalnya menempel ke plan sebelumnya.
      if (!rental && CHAIN_ORDER.indexOf(key) < 0) continue

      // Plan yang baru diubah user = ANCHOR: tanggalnya keputusan user, jangan dihitung ulang.
      // Justru tanggal itu yang jadi acuan plan-plan sesudahnya.
      if (p.id === anchorPlanId) {
        const actualDate = p.status === 'done' ? (p.completionDate || p.plannedDate) : p.plannedDate
        if (actualDate) prevDate = actualDate
        continue
      }

      // Non-rental: FGC selalu mengikuti tanggal delivery unit jika belum berstatus 'done'
      if (!rental && key === 'FGC' && u.deliveryDate && p.status !== 'done') {
        if (p.plannedDate !== u.deliveryDate || p.baseDate !== u.deliveryDate) {
          moved.push({ planId: p.id, job: key, from: p.plannedDate, to: u.deliveryDate, serial: u.serial })
          p.baseDate = u.deliveryDate
          p.plannedDate = u.deliveryDate
          changed = true
        }
      }

      // Plan selesai = fakta aktual. Jangan diubah, tapi jadi acuan berikutnya (Dynamic Rolling).
      if (p.status === 'done') {
        const actualDate = p.completionDate || p.plannedDate
        if (actualDate) prevDate = actualDate
        continue
      }
      if (!p.plannedDate && !prevDate) continue

      // Plan pertama rantai tanpa acuan sebelumnya → tanggalnya jadi titik awal.
      if (!prevDate) {
        p.baseDate = p.baseDate || p.plannedDate
        prevDate = p.plannedDate
        continue
      }

      // Rental: tiap pekerjaan berjarak tepat 1 bulan (ritme bulanan 12x/tahun).
      // Non-rental: pakai interval standar tahapnya.
      const months = rental ? 1 : (STD_INTERVAL_MONTHS[key] ?? 0)

      if (p.baseDate !== prevDate) {
        p.baseDate = prevDate
        changed = true
      }

      let target = addMonths(prevDate, months)

      // Plan berbasis jam kerja (HM) punya jadwal dari proyeksi HM, bukan jarak bulan.
      // Laju HM = nilai plan → setelan unit → pengaturan global.
      // Bila plan belum punya target HM, jatuh kembali ke jarak bulan (perilaku lama).
      if (!rental && p.basis === 'hm' && p.hmInterval) {
        const rate = resolveHmRate(p, u)
        const hmDate = computePlannedDate(
          { basis: 'hm', baseDate: prevDate, hmInterval: p.hmInterval, hoursPerDay: rate.hoursPerDay, daysPerWeek: rate.daysPerWeek },
          u,
        )
        if (hmDate) target = hmDate
      }

      // Unit biasa tidak melewati akhir garansi. Rental berjalan terus (kontrak bulanan).
      if (!rental && u.warrantyEndDate && target > u.warrantyEndDate) {
        target = u.warrantyEndDate
      }

      if (p.plannedDate !== target) {
        moved.push({ planId: p.id, job: key, from: p.plannedDate, to: target, serial: u.serial })
        p.plannedDate = target
        changed = true
      }
      prevDate = p.plannedDate
    }
  }
  return { changed, moved }
}

/**
 * Normalisasi basis perencanaan yang sudah tidak dipakai lagi.
 * Basis 'dual' (Dual-Trigger HM/Waktu) DIHAPUS dari sistem: jadwal servis hanya
 * Waktu / HM / Manual, dan perubahan permintaan customer dirapikan lewat edit plan.
 * Idempotent — aman dipanggil setiap kali DB dimuat dari disk/cloud/localStorage.
 */
export function normalizePlanBasis(d: DB): boolean {
  let changed = false
  for (const p of d.servicePlans || []) {
    if (coercePlanBasis(p)) changed = true
  }
  for (const u of d.units || []) {
    if (coerceUnitBasis(u)) changed = true
  }
  return changed
}

/** Ubah basis plan yang tak lagi valid ('dual') → 'time' + rapikan labelnya. */
export function coercePlanBasis(p: Partial<ServicePlan>): boolean {
  let changed = false
  if ((p.basis as string) === 'dual') {
    p.basis = 'time'
    changed = true
  }
  if (p.basisLabel && /HM\/?3 Bulan|HM\/Waktu|Dual-Trigger/i.test(p.basisLabel)) {
    p.basisLabel = p.basisLabel.replace(/HM\/?3 Bulan/gi, '3 Bulan').replace(/\(HM\/Waktu\)/gi, '(3 Bulan)')
    changed = true
  }
  return changed
}

/** Ubah basis servis unit yang tak lagi valid ('dual') → 'time'. */
export function coerceUnitBasis(u: Partial<Unit>): boolean {
  if ((u.serviceBasis as string) === 'dual') {
    u.serviceBasis = 'time'
    return true
  }
  return false
}

/**
 * Idempotent sync: Pastikan setiap ServicePlan tersinkronisasi sempurna dengan Unit & Customer master data.
 * 1. Plan yang belum punya unitId (misal dibuat manual via form) dicocokkan dengan db.units berdasarkan Serial Number.
 * 2. Customer name pada plan diseragamkan dengan nama kanonikal customer master data (cegah dobel "PT." vs "PT").
 * 3. Unit yang belum punya HM aktual diupdate jika plan manual membawa nilai HM yang lebih baru/tinggi.
 * 4. Jika plan manual membawa SN baru yang belum terdaftar di db.units, unit otomatis didaftarkan ke master unit.
 * 5. Normalisasi basis usang (dual → time) supaya data dari disk/cloud ikut bersih.
 */
export function syncPlansWithUnitsAndCustomers(d: DB): boolean {
  if (!d.servicePlans || !d.units || !d.customers) return false
  let changed = normalizePlanBasis(d)
  const today = demoToday()

  // Map serial/id -> unit
  const unitBySerial = new Map<string, Unit>()
  const unitById = new Map<string, Unit>()
  for (const u of d.units) {
    unitById.set(u.id, u)
    if (u.serial && u.serial.trim()) {
      unitBySerial.set(u.serial.trim().toUpperCase(), u)
    }
  }
  const customerById = new Map(d.customers.map((customer) => [customer.id, customer]))



  for (const p of d.servicePlans) {
    const isRplSourcingPlan = p.id.startsWith('plan-rpl-')
    let u = p.unitId ? unitById.get(p.unitId) : undefined
    if (!u && p.serial && p.serial.trim()) {
      u = unitBySerial.get(p.serial.trim().toUpperCase())
      if (u) {
        p.unitId = u.id
        changed = true
      }
    }

    // Resolusi Customer kanonikal
    let c = isRplSourcingPlan && p.customerName
      ? findCustomer(d, p.customerName)
      : (u?.customerId ? customerById.get(u.customerId) : undefined)
    if (!c && p.customerName) {
      c = findCustomer(d, p.customerName)
    }

    if (c) {
      if (!isRplSourcingPlan && p.customerName !== c.name) {
        p.customerName = c.name
        changed = true
      }
      if (!isRplSourcingPlan && u && (!u.customerId || u.customerId !== c.id)) {
        u.customerId = c.id
        changed = true
      }
    }

    // Jika serial ada tapi unit belum terdaftar sama sekali di db.units -> daftarkan otomatis
    if (!u && p.serial && p.serial.trim()) {
      const rawSerial = p.serial.trim()
      const rawModel = p.unitModel?.trim() || 'Unit'
      const family = inferProductFamily(rawModel, rawSerial)
      const targetCust = c || findCustomer(d, p.customerName) || d.customers[0]
      const newUnitId = newId()
      const newUnit: Unit = {
        id: newUnitId,
        customerId: targetCust ? targetCust.id : '',
        model: rawModel,
        serial: rawSerial,
        productFamily: family,
        deliveryDate: p.baseDate || p.plannedDate || today,
        hm: p.currentHm ? Number(p.currentHm) : 0,
        hmUpdatedAt: today,
        location: p.location || targetCust?.location || 'Palembang',
        areaZone: p.areaZone || targetCust?.areaZone || 'Zona Palembang',
      }
      d.units.push(newUnit)
      unitBySerial.set(rawSerial.toUpperCase(), newUnit)
      p.unitId = newUnitId
      u = newUnit
      changed = true
    }

    // Update HM unit jika plan membawa HM aktual yang lebih baru/tinggi
    if (u && p.currentHm && Number(p.currentHm) > (u.hm || 0)) {
      u.hm = Number(p.currentHm)
      u.hmUpdatedAt = today
      changed = true
    }
  }

  // Bersihkan lokasi unit & plan yang masih tertulis alamat kantor HO Jakarta
  for (const u of d.units) {
    if (u.location && HO_JAKARTA_REGEX.test(u.location)) {
      const c = customerById.get(u.customerId)
      if (c && c.location && !HO_JAKARTA_REGEX.test(c.location)) {
        u.location = c.location
        u.areaZone = c.areaZone
        changed = true
      }
    }
  }
  for (const p of d.servicePlans) {
    if (p.location && HO_JAKARTA_REGEX.test(p.location)) {
      const u = p.unitId ? unitById.get(p.unitId) : undefined
      if (u && u.location && !HO_JAKARTA_REGEX.test(u.location)) {
        p.location = u.location
        p.areaZone = u.areaZone
        changed = true
      }
    }
  }

  // Sinkronisasi data garansi & delivery unit dari katalog warranty jika kosong / belum tepat
  for (const u of d.units) {
    if (!u.serial) continue
    const sn = u.serial.trim().toUpperCase()
    const we = getEquipmentWarrantyEnd(sn)
    const ws = getEquipmentWarrantyStart(sn)
    const deliv = getEquipmentDeliveryDate(sn)
    if (!u.warrantyEndDate && we) {
      u.warrantyEndDate = we
      changed = true
    }
    if (!u.warrantyStartDate && ws) {
      u.warrantyStartDate = ws
      changed = true
    }
    if (deliv && (u.deliveryDate === u.warrantyStartDate || !u.deliveryDate || (ws && u.deliveryDate > ws))) {
      u.deliveryDate = deliv
      changed = true
    }
  }

  // 5. Penyelarasan Rantai Base Date (Chained Rolling Maintenance) — lihat cascadePlanChain()
  if (cascadePlanChain(d)) changed = true

  // 5b. Bersihkan plan 'planned' usang jika sudah ada servis 'done' pada unit & tahap servis yang sama
  const doneStagesByUnit = new Map<string, Set<string>>()
  for (const p of d.servicePlans) {
    if (p.unitId && p.status === 'done') {
      let set = doneStagesByUnit.get(p.unitId)
      if (!set) {
        set = new Set()
        doneStagesByUnit.set(p.unitId, set)
      }
      const st = standardJobKey(p.job)
      if (st) set.add(st)
    }
  }

  const beforeLen = d.servicePlans.length
  d.servicePlans = d.servicePlans.filter((p) => {
    if (!p.unitId || p.status !== 'planned') return true
    const doneSet = doneStagesByUnit.get(p.unitId)
    if (!doneSet) return true
    const st = standardJobKey(p.job)
    return !doneSet.has(st)
  })
  if (d.servicePlans.length !== beforeLen) {
    changed = true
  }

  // 6. Sinkronisasi Satuan (UoM) Suku Cadang:
  // Default satuan seluruh sistem adalah 'PC'.
  // Satuan non-PC (seperti 'Liter') HANYA dipakai jika secara eksplisit tercantum pada file Excel sumber (Matrix Excel).
  // Menghapus semua tebakan heuristik berbasis nama part (misal: 'OIL', '(5 L)' bukan berarti 5 literan, melainkan kemasan jerigen 5L per PC).
  const TOWERLAMP_EXPLICIT_LITERS = new Set([
    'HEO-ISOVG-46-D200',
    'HEO-15W40-CI4-P18',
    'CC2869-P20',
    'SOLAR',
  ])

  const uomLookup = new Map<string, string>()
  if (Array.isArray(d.serviceMatrix)) {
    for (const fam of d.serviceMatrix) {
      if (!Array.isArray(fam.rows)) continue
      const isTowerlamp = (fam.productFamily || '').toLowerCase().includes('towerlamp')
      for (const r of fam.rows) {
        const matKey = (r.material || '').trim().toUpperCase()
        const targetUom = isTowerlamp && TOWERLAMP_EXPLICIT_LITERS.has(matKey) ? 'Liter' : 'PC'
        if (r.uom !== targetUom) {
          r.uom = targetUom
          changed = true
        }
        if (r.material) {
          uomLookup.set(matKey, r.uom)
        }
      }
    }
  }

  if (Array.isArray(d.partRequirements)) {
    for (const pr of d.partRequirements) {
      const matKey = (pr.material || '').trim().toUpperCase()
      const expectedUom = uomLookup.get(matKey) || (TOWERLAMP_EXPLICIT_LITERS.has(matKey) ? 'Liter' : 'PC')
      if (pr.uom !== expectedUom) {
        pr.uom = expectedUom
        changed = true
      }
    }
  }

  if (Array.isArray(d.pendingParts)) {
    for (const pp of d.pendingParts) {
      const matKey = (pp.pn || '').trim().toUpperCase()
      const expectedUom = uomLookup.get(matKey) || (TOWERLAMP_EXPLICIT_LITERS.has(matKey) ? 'Liter' : 'PC')
      if (pp.uom !== expectedUom) {
        pp.uom = expectedUom
        changed = true
      }
    }
  }

  // 7. Sanitasi kredensial WhatsApp untuk cabang selain PLB:
  // 7. Pengaturan nomor HP tujuan WhatsApp:
  // Nomor HP tujuan / test default diset ke nomor admin: 0821-8968-2825
  const cfgs = [(d as any).waAlertConfig, (d as any).waAlertSettings].filter(Boolean)
  for (const cfg of cfgs) {
    if (!cfg.testPhone || !cfg.testPhone.trim()) {
      cfg.testPhone = WA_ADMIN.display
      changed = true
    }
  }

  return changed
}

/**
 * Baris matrix dari data seed (mis. Rental Fleet) tidak memiliki `id`.
 * `undefined` sebagai identitas baris membuat UI memperlakukan SEMUA baris
 * sebagai baris yang sama: hapus 1 baris menghapus seluruh family, edit baris
 * menimpa baris pertama, dan React kehilangan key. Backfill `id` yang stabil
 * (deterministik dari posisi) supaya aman lintas perangkat & idempoten.
 */
export { ensureMatrixRowIds } from './matrixRowIds'
import { ensureMatrixRowIds } from './matrixRowIds'

/** Memastikan Service Matrix untuk unit Rental Fleet terdaftar */
export function ensureRentalMatrix(database: DB = db): boolean {
  if (!database || !Array.isArray(database.serviceMatrix)) return false
  let changed = false
  // Family lama (mis. import Excel) bisa tersimpan tanpa id baris — rapikan semua.
  for (const fam of database.serviceMatrix) {
    if (ensureMatrixRowIds(fam)) changed = true
  }
  const idx = database.serviceMatrix.findIndex(
    (m) => (m.productFamily || '').toLowerCase() === 'rental fleet' || m.id === 'sm_rental_fleet'
  )
  const rentalEntry: ServiceMatrixEntry = {
    id: 'sm_rental_fleet',
    productFamily: 'Rental Fleet',
    label: 'Rental Fleet (250/500/1000H)',
    intervals: rentalMatrixData.intervals,
    months: rentalMatrixData.months,
    labels: rentalMatrixData.labels,
    remarks: 'Standard BOM Matrix untuk Unit Rental Fleet',
    rows: rentalMatrixData.rows as any,
  }

  if (idx >= 0) {
    const existing = database.serviceMatrix[idx]
    if (!existing.rows || existing.rows.length < rentalMatrixData.rows.length) {
      const merged: ServiceMatrixEntry = {
        ...existing,
        ...rentalEntry,
      }
      ensureMatrixRowIds(merged)
      database.serviceMatrix[idx] = merged
      return true
    }
    return changed
  } else {
    ensureMatrixRowIds(rentalEntry)
    database.serviceMatrix.push(rentalEntry)
    return true
  }
}

/**
 * Menyelaraskan seluruh suku cadang pada plan servis terbuka (planned / in-progress)
 * dengan standar suku cadang terbaru dari Service Matrix.
 */

/**
 * Memastikan db.serviceMatrix selalu terisi dengan matrix resmi dari MATRIX_FAMILIES
 * (termasuk update terkini dari Revis_Matrix_Parts_Support_Periodical_Service_Final.xlsx).
 */
export function ensureBaseServiceMatrix(database: DB = db): boolean {
  if (!database) return false
  if (!Array.isArray(database.serviceMatrix) || database.serviceMatrix.length === 0) {
    const seed = seedDB()
    database.serviceMatrix = seed.serviceMatrix
    ensureRentalMatrix(database)
    return true
  }

  // Cek apakah famili standar seperti Kubota sudah memiliki baris lengkap (hitung gabungan seluruh section)
  const kubotaTotalRows = database.serviceMatrix
    .filter(f => (f.productFamily || '').toLowerCase() === 'kubota')
    .reduce((sum, f) => sum + (f.rows?.length || 0), 0)
  if (kubotaTotalRows < 50) {
    const seed = seedDB()
    // Tambahkan family dari seed jika belum ada atau masih kosong
    for (const seedFam of seed.serviceMatrix) {
      const famLow = (seedFam.productFamily || '').toLowerCase()
      const existingFamRows = database.serviceMatrix
        .filter(f => (f.productFamily || '').toLowerCase() === famLow)
        .reduce((sum, f) => sum + (f.rows?.length || 0), 0)
      if (existingFamRows === 0) {
        database.serviceMatrix.push(seedFam)
      } else if (existingFamRows < (seedFam.rows?.length || 0)) {
        const idx = database.serviceMatrix.findIndex(
          f => (f.productFamily || '').toLowerCase() === famLow
        )
        if (idx >= 0) database.serviceMatrix[idx] = seedFam
      }
    }
    ensureRentalMatrix(database)
    return true
  }

  return ensureRentalMatrix(database)
}

export function syncAllOpenPlansWithMatrix(): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menyelaraskan data. Silakan login sebagai Editor.', 'err')
    return 0
  }
  let updatedCount = 0
  if (!db.servicePlans || !db.serviceMatrix) return 0

  for (const plan of db.servicePlans) {
    if (plan.status === 'done') continue
    const unit = db.units.find((u) => u.id === plan.unitId)
    const matrixParts = getMatrixPartsForPlan(db, plan, unit)
    if (matrixParts.length === 0) continue

    const existingParts = (db.partRequirements || []).filter((r) => r.servicePlanId === plan.id)
    if (plan.autoFilled || existingParts.length === 0) {
      if (db.partRequirements) {
        db.partRequirements = db.partRequirements.filter((r) => r.servicePlanId !== plan.id)
        for (const pr of matrixParts) {
          db.partRequirements.push({
            id: newId(),
            servicePlanId: plan.id,
            requiredDate: plan.plannedDate,
            material: pr.material,
            description: pr.description,
            qty: pr.qty,
            uom: pr.uom || 'PC',
            support: pr.support,
            interval: plan.job,
            note: pr.remarks,
          })
        }
        updatedCount++
      }
    }
  }

  if (updatedCount > 0) {
    persist()
    notify(`⚡ Berhasil menyelaraskan suku cadang matrix pada ${updatedCount} plan terbuka!`)
  }
  return updatedCount
}

/** Database kosong (tanpa data demo). Dipakai saat tidak ada sumber data apa pun,
 *  supaya aplikasi tidak pernah menampilkan/menyimpan data contoh seolah data asli. */
function emptyDb(): DB {
  return {
    version: DB_VERSION,
    seededAt: undefined,
    customers: [],
    units: [],
    servicePlans: [],
    partRequirements: [],
    pendingParts: [],
    materials: [],
    mechanics: [],
    serviceMatrix: [],
    serviceExecutions: [],
    stockPplb: {},
    sourcingProjects: [],
    inTransitSnapshot: null,
    waSentMap: {},
  } as unknown as DB
}

/** Reseed + catat anchor demo date — semua tanggal seed relatif terhadap anchor. */
/** Mengembalikan database yang boleh dipakai sebagai isi awal.
 *  PENTING: TIDAK lagi memakai seedDB() (data contoh/demo). Data demo pernah
 *  muncul sebagai data asli dan bisa menimpa data cabang, sehingga dihapus total.
 *  Prioritas: snapshot darurat -> DB kosong. Isi nyata datang dari cloud/local server. */
function seedFresh(): DB {
  const snap = getEmergencySnapshot()
  if (snap?.db && Array.isArray(snap.db.customers) && snap.db.customers.length > 0) {
    ensureRentalMatrix(snap.db)
    return snap.db
  }
  return emptyDb()
}

/** Demo date digeser di sidebar → TIDAK mereset data pengguna. */
export function reseedOnDemoChange(): () => void {
  return () => {}
}

function load(): DB {
  if (true) {
    try {
      safeStorage.removeItem(EMERGENCY_SNAPSHOT_KEY)
      for (let i = safeStorage.length - 1; i >= 0; i--) {
        const k = safeStorage.key(i)
        if (k && k.startsWith('serviceops:db:')) {
          safeStorage.removeItem(k)
        }
      }
    } catch { /* ignore */ }
  }

  try {
    const raw = safeStorage.getItem(KEY)
    if (!raw || raw === 'undefined' || raw === 'null') {
      const snap = getEmergencySnapshot()
      if (snap?.db && Array.isArray(snap.db.customers) && snap.db.customers.length > 0) {
        return snap.db
      }
      // TIDAK diisi data demo: database kosong -> biarkan kosong, cloud/local server yang mengisi.
      loadedFromSeedFallback = true
      return emptyDb()
    }
    const parsed = JSON.parse(raw)
    if (!parsed?.db) {
      const snap = getEmergencySnapshot()
      if (snap?.db && Array.isArray(snap.db.customers) && snap.db.customers.length > 0) {
        return snap.db
      }
      loadedFromSeedFallback = true
      return emptyDb()
    }
    const loadedDb = parsed.db as DB
    // Validasi integritas: pastikan array utama ada
    if (!Array.isArray(loadedDb.customers) || !Array.isArray(loadedDb.units) || !Array.isArray(loadedDb.servicePlans)) {
      const snap = getEmergencySnapshot()
      if (snap?.db && Array.isArray(snap.db.customers) && snap.db.customers.length > 0) {
        return snap.db
      }
      loadedFromSeedFallback = true
      return emptyDb()
    }

    if (!Array.isArray(loadedDb.mechanics)) loadedDb.mechanics = []
    if (!Array.isArray(loadedDb.partRequirements)) loadedDb.partRequirements = []
    if (!Array.isArray(loadedDb.materials)) loadedDb.materials = []
    if (!Array.isArray(loadedDb.serviceExecutions)) loadedDb.serviceExecutions = []
    if (!Array.isArray(loadedDb.pendingParts)) loadedDb.pendingParts = []
    if (!Array.isArray(loadedDb.sourcingProjects)) loadedDb.sourcingProjects = []
    if (!loadedDb.stockPplb || typeof loadedDb.stockPplb !== 'object') loadedDb.stockPplb = {}
    if (!Array.isArray(loadedDb.serviceMatrix) || loadedDb.serviceMatrix.length === 0) {
      loadedDb.serviceMatrix = seedFresh().serviceMatrix
    }
    ensureBaseServiceMatrix(loadedDb)
    // Sinkronkan versi ke DB_VERSION terbaru tanpa menghapus data user
    loadedDb.version = DB_VERSION
    let currentBranch = safeGetItem('serviceops:current_branch', '')
    if (!currentBranch) {
      // Deteksi cabang dominan dari unit pengguna agar data cabang asli tidak terhapus
      const branchCounts = new Map<string, number>()
      for (const u of loadedDb.units) {
        if (u.branch) {
          const b = normalizeBranchCode(u.branch) || u.branch.toUpperCase()
          branchCounts.set(b, (branchCounts.get(b) || 0) + 1)
        }
      }
      let topBranch = 'PLB'
      let maxCount = 0
      for (const [b, count] of branchCounts.entries()) {
        if (count > maxCount) {
          maxCount = count
          topBranch = b
        }
      }
      currentBranch = topBranch
      safeSetItem('serviceops:current_branch', currentBranch)
    }
    if (currentBranch && currentBranch !== 'HO') {
      sanitizeBranchDatabase(loadedDb, currentBranch)
    }
    // Idempotent migration: pastikan unit Rental Palembang terisi jika belum ada
    if (ensurePalembangRentalFleet(loadedDb, currentBranch)) {
      try {
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
      } catch { /* non-fatal */ }
    }
    // Upgrade: lengkapi rantai plan FGC → PS1 → PS2 → PS3 untuk setiap unit (idempotent)
    if (ensureFullChain(loadedDb)) {
      try {
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
      } catch { /* non-fatal */ }
    }
    // Pastikan jika stok gudang fisik kosong, alokasi part plan servis konsisten (not-ready)
    if (!loadedDb.stockPplb || Object.keys(loadedDb.stockPplb).length === 0) {
      if (reallocatePplbStockToAllPlans(loadedDb) > 0) {
        try {
          safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
        } catch { /* non-fatal */ }
      }
    }
    // Migrasi: tandai plan auto-filled (data lama tanpa penanda)
    if (markAutoFilled(loadedDb)) {
      try {
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
      } catch { /* non-fatal */ }
    }
    // Migrasi: bersihkan partRequirements duplikat
    if (deduplicatePartRequirements(loadedDb)) {
      try {
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
      } catch { /* non-fatal */ }
    }
    // FIX: pembersihan plan usang TIDAK lagi dijalankan otomatis di jalur load.
    // Sebelumnya ini berjalan tiap refresh dan menghapus data upload user secara diam-diam
    // (angka dashboard berubah-ubah: 186 -> 119 -> 113). Pembersihan hanya lewat aksi eksplisit user.
    void cleanObsoleteAutoFilledPlans
    // Sinkronisasi otomatis: pastikan setiap plan manual terhubung ke unit & customer
    if (syncPlansWithUnitsAndCustomers(loadedDb)) {
      try {
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
      } catch { /* non-fatal */ }
    }
    // Upgrade: pastikan data dummy mitigasi risiko (overdue part ready, end warranty) tersedia
    if (ensureRiskMitigationSeedData(loadedDb)) {
      try {
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
      } catch { /* non-fatal */ }
    }
    // Migrasi: upgrade kode customer legacy (CUST-01 dll) ke singkatan 3 digit otomatis & pastikan nama uppercase
    let custCodesUpdated = false
    if (loadedDb.customers) {
      for (const c of loadedDb.customers) {
        if (c.name && c.name !== c.name.toUpperCase()) {
          c.name = c.name.toUpperCase()
          custCodesUpdated = true
        }
        if (!c.code || /^CUST-\d+$/i.test(c.code)) {
          c.code = getCustomerCode(c.name)
          custCodesUpdated = true
        }
      }
    }
    if (loadedDb.servicePlans) {
      for (const p of loadedDb.servicePlans) {
        if (p.customerName && p.customerName !== p.customerName.toUpperCase()) {
          p.customerName = p.customerName.toUpperCase()
          custCodesUpdated = true
        }
      }
    }
    if (custCodesUpdated) {
      try {
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
      } catch { /* non-fatal */ }
    }
    // Migrasi: enrich data unit dengan Equipment Warranty Start/End & Delivery Date dari SAP PLB Performance Monitoring
    let unitsWarrantyUpdated = false
    if (loadedDb.units) {
      for (const u of loadedDb.units) {
        if (!u.serial) continue
        const rawSn = u.serial.trim().toUpperCase()
        const we = getEquipmentWarrantyEnd(rawSn)
        const ws = getEquipmentWarrantyStart(rawSn)
        const deliv = getEquipmentDeliveryDate(rawSn)
        if (we && u.warrantyEndDate !== we) {
          u.warrantyEndDate = we
          unitsWarrantyUpdated = true
        } else if (!u.warrantyEndDate && u.deliveryDate) {
          u.warrantyEndDate = addMonths(u.deliveryDate, 12)
          unitsWarrantyUpdated = true
        }
        if (ws && (!u.warrantyStartDate || u.warrantyStartDate !== ws)) {
          u.warrantyStartDate = ws
          unitsWarrantyUpdated = true
        }
        if (deliv && (u.deliveryDate === u.warrantyStartDate || !u.deliveryDate || (ws && u.deliveryDate > ws))) {
          u.deliveryDate = deliv
          unitsWarrantyUpdated = true
        }
      }
    }
    if (unitsWarrantyUpdated) {
      try {
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
      } catch { /* non-fatal */ }
    }
    // PIN tidak lagi dipakai untuk otorisasi (server yang memverifikasi lewat
    // branch_secrets), jadi tidak ada PIN default yang ditanam di bundle.
    if (!loadedDb.editorPin) {
      loadedDb.editorPin = ''
    }
    // Pastikan struktur atribut dasar data mekanik yang ada tetap lengkap tanpa menimpa data yang telah diubah/dihapus pengguna
    if (loadedDb.mechanics && Array.isArray(loadedDb.mechanics)) {
      let mechUpdated = false
      for (const m of loadedDb.mechanics) {
        if (!m.role) {
          m.role = m.specialty || 'Mekanik'
          mechUpdated = true
        }
        if (m.phone === undefined) {
          m.phone = ''
          mechUpdated = true
        }
      }
      if (mechUpdated) {
        try {
          safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
        } catch { /* non-fatal */ }
      }
    }

    // Migrasi: Sanitasi penugasan teknisi/mekanik — hanya bagian Mekanik yang boleh ditugaskan di Service Plan
    let plansCleaned = false
    if (loadedDb.servicePlans && loadedDb.mechanics) {
      const mechById = new Map(loadedDb.mechanics.map((m) => [m.id, m]))
      for (const p of loadedDb.servicePlans) {
        if (p.mechanicIds && p.mechanicIds.length > 0) {
          const validIds = p.mechanicIds.filter((id) => {
            const m = mechById.get(id)
            return m && isMechanic(m)
          })
          if (validIds.length !== p.mechanicIds.length) {
            p.mechanicIds = validIds.length > 0 ? validIds : undefined
            p.mechanicId = validIds[0] || undefined
            plansCleaned = true
          }
        } else if (p.mechanicId) {
          const m = mechById.get(p.mechanicId)
          if (m && !isMechanic(m)) {
            p.mechanicId = undefined
            plansCleaned = true
          }
        }
      }
    }
    if (plansCleaned) {
      try {
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
      } catch { /* non-fatal */ }
    }

    // Set nomor HP customer ke nomor admin: 0821-8968-2825
    if (loadedDb.customers && Array.isArray(loadedDb.customers)) {
      let custUpdated = false
      for (const c of loadedDb.customers) {
        if (!c.contact || c.contact === '-') {
          c.contact = 'Rohim'
          custUpdated = true
        }
        if (c.phone !== WA_ADMIN.display) {
          c.phone = WA_ADMIN.display
          custUpdated = true
        }
      }
      if (custUpdated) {
        try {
          safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
        } catch { /* non-fatal */ }
      }
    }

    // Migrasi: Set Lokasi/Alamat Site seluruh Customer diambil dari zona (mis. 'Zona Palembang' -> 'Palembang')
    if (loadedDb.customers && Array.isArray(loadedDb.customers)) {
      let custLocUpdated = false
      const MIGRATION_CUST_LOC_KEY = 'serviceops:migrated_cust_loc_from_zone_v1'
      const alreadyMigratedLoc = safeStorage.getItem(MIGRATION_CUST_LOC_KEY)
      if (!alreadyMigratedLoc) {
        for (const c of loadedDb.customers) {
          c.location = cleanZoneName(c.areaZone) || 'Palembang'
          custLocUpdated = true
        }
        if (true) {
          try {
            safeStorage.setItem(MIGRATION_CUST_LOC_KEY, 'true')
          } catch { /* non-fatal */ }
        }
      }
      if (custLocUpdated) {
        try {
          safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(JSON.stringify(loadedDb)) }))
        } catch { /* non-fatal */ }
      }
    }

    // Migrasi: Bersihkan sisa alamat HO Jakarta (Sudirman, Gedung Office 8, Senayan, Bekasi, dsb.)
    // dari Customer, Unit, dan Service Plan — gantikan dengan lokasi site aktual dari Master Customer / Zona
    const HO_JAKARTA_REGEX = /(GEDUNG\s+OFFICE|SUDIRMAN\s+KAV|JAKARTA\s+SELATAN|RAYA\s+BEKASI|SENAYAN|DKI\s+JAKARTA)/i
    let hoCleaned = false
    if (loadedDb.customers && Array.isArray(loadedDb.customers)) {
      for (const c of loadedDb.customers) {
        if (c.location && HO_JAKARTA_REGEX.test(c.location)) {
          c.location = cleanZoneName(c.areaZone) || 'Palembang'
          hoCleaned = true
        }
      }
    }
    if (loadedDb.units && Array.isArray(loadedDb.units)) {
      const custMap = new Map((loadedDb.customers || []).map((c) => [c.id, c]))
      for (const u of loadedDb.units) {
        if (u.location && HO_JAKARTA_REGEX.test(u.location)) {
          const c = u.customerId ? custMap.get(u.customerId) : undefined
          u.location = c?.location?.trim() || cleanZoneName(u.areaZone || c?.areaZone) || 'Palembang'
          hoCleaned = true
        }
      }
    }
    if (loadedDb.servicePlans && Array.isArray(loadedDb.servicePlans)) {
      const unitMap = new Map((loadedDb.units || []).map((u) => [u.id, u]))
      const custMap = new Map((loadedDb.customers || []).map((c) => [c.id, c]))
      for (const p of loadedDb.servicePlans) {
        if (p.location && HO_JAKARTA_REGEX.test(p.location)) {
          const u = p.unitId ? unitMap.get(p.unitId) : undefined
          const c = u?.customerId ? custMap.get(u.customerId) : (p.customerName ? loadedDb.customers?.find((cust) => cust.name.toLowerCase() === p.customerName!.toLowerCase()) : undefined)
          p.location = c?.location?.trim() || cleanZoneName(p.areaZone || u?.areaZone || c?.areaZone) || 'Palembang'
          hoCleaned = true
        }
      }
    }
    if (hoCleaned) {
      try {
        const serialized = JSON.stringify(loadedDb)
        safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(serialized) }))
      } catch { /* non-fatal */ }
    }

    // Migrasi: Terapkan lokasi site aktual untuk seluruh customer dari Master Site Geo Map
    if (loadedDb.customers && Array.isArray(loadedDb.customers)) {
      let siteMigrated = false
      const MIGRATION_CUST_SITE_KEY = 'serviceops:migrated_customer_site_locations_v4'
      const alreadyMigratedSite = safeStorage.getItem(MIGRATION_CUST_SITE_KEY)
      if (!alreadyMigratedSite) {
        // Bersihkan customer dummy jika ada (misal baris kosong tanpa nama)
        loadedDb.customers = loadedDb.customers.filter((c) => c.name && c.name.trim())

        const updatedCustMap = new Map<string, { loc: string; zone: string }>()
        for (const c of loadedDb.customers) {
          const geo = getCustomerSiteGeo(c.name)
          if (geo && (c.location !== geo.loc || c.areaZone !== geo.zone)) {
            c.location = geo.loc
            c.areaZone = geo.zone
            updatedCustMap.set(c.id, geo)
            siteMigrated = true
          }
        }

        // Sinkronisasi unit lokasi & zona
        if (loadedDb.units && Array.isArray(loadedDb.units)) {
          for (const u of loadedDb.units) {
            if (u.customerId && updatedCustMap.has(u.customerId)) {
              const geo = updatedCustMap.get(u.customerId)!
              u.location = geo.loc
              u.areaZone = geo.zone
              siteMigrated = true
            }
          }
        }

        // Sinkronisasi service plans lokasi & zona
        if (loadedDb.servicePlans && Array.isArray(loadedDb.servicePlans)) {
          const unitMap = new Map((loadedDb.units || []).map((u) => [u.id, u]))
          const custById = new Map(loadedDb.customers.map((c) => [c.id, c]))
          const custByUpper = new Map(loadedDb.customers.map((c) => [c.name.trim().toUpperCase(), c]))
          for (const p of loadedDb.servicePlans) {
            const u = p.unitId ? unitMap.get(p.unitId) : undefined
            const c = u?.customerId ? custById.get(u.customerId) : (p.customerName ? custByUpper.get(p.customerName.trim().toUpperCase()) : undefined)
            if (c) {
              const loc = c.location || cleanZoneName(c.areaZone) || 'Palembang'
              const zone = c.areaZone || 'Zona Palembang'
              if (p.location !== loc || p.areaZone !== zone) {
                p.location = loc
                p.areaZone = zone
                siteMigrated = true
              }
            }
          }
        }

        if (true) {
          try {
            safeStorage.setItem(MIGRATION_CUST_SITE_KEY, 'true')
          } catch { /* non-fatal */ }
        }
      }

      if (siteMigrated) {
        try {
          const serialized = JSON.stringify(loadedDb)
          safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(serialized) }))
        } catch { /* non-fatal */ }
      }
    }

    // Migrasi otomatis: Bersihkan alamat jalanan panjang di Customer, Unit, dan Service Plan menjadi nama kota/site bersih
    const MIGRATION_CLEAN_LONG_KEY = 'serviceops:migrated_clean_long_addresses_v2'
    const alreadyMigratedLong = safeStorage.getItem(MIGRATION_CLEAN_LONG_KEY)
    if (!alreadyMigratedLong) {
      autoDetectAllCustomerSites(loadedDb)
      if (true) {
        try {
          safeStorage.setItem(MIGRATION_CLEAN_LONG_KEY, 'true')
          const serialized = JSON.stringify(loadedDb)
          safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(serialized) }))
        } catch { /* non-fatal */ }
      }
    }

    // Migrasi: Sinkronisasi wilayah cabang (Branch Territory Consistency v4)
    // Memastikan unit & customer di cabang Balikpapan (BLP) tidak bocor ke lokasi Sumatera Bagian Selatan (Sungai Lilin, Palembang, dsb.)
    // serta memastikan semua unit dan plan memiliki cabang yang valid (tidak ada Tanpa Cabang)
    const MIGRATION_BRANCH_TERRITORY_KEY = 'serviceops:branch_territory_sync_v4'
    const alreadyBranchTerritorySync = safeStorage.getItem(MIGRATION_BRANCH_TERRITORY_KEY)
    if (!alreadyBranchTerritorySync) {
      autoDetectAllCustomerSites(loadedDb)
      if (true) {
        try {
          safeStorage.setItem(MIGRATION_BRANCH_TERRITORY_KEY, 'true')
          const serialized = JSON.stringify(loadedDb)
          safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(serialized) }))
        } catch { /* non-fatal */ }
      }
    }

    // Migrasi: hapus basis 'dual' (Dual-Trigger) — jadwal servis cukup Waktu/HM/Manual,
    // perubahan dari customer dirapikan lewat edit plan. Normalisasi idempotent
    // dijalankan juga setiap kali branch DB dimuat (lihat syncPlansWithUnitsAndCustomers).
    normalizePlanBasis(loadedDb)

    // Migrasi: Selaraskan rantai servis non-rental FGC = Delivery, PS1 = +1 bulan, PS2 = +3 bulan, PS3 = +6 bulan dari pekerjaan sebelumnya
    if (loadedDb.units && loadedDb.servicePlans) {
      let chainFixUpdated = false
      const plansByUnit = new Map<string, ServicePlan[]>()
      for (const p of loadedDb.servicePlans) {
        if (!p.unitId) continue
        const arr = plansByUnit.get(p.unitId)
        if (arr) arr.push(p)
        else plansByUnit.set(p.unitId, [p])
      }

      for (const u of loadedDb.units) {
        if (isRentalUnit(loadedDb, u)) continue
        const uPlans = plansByUnit.get(u.id) || []
        const fgc = uPlans.find((p) => standardJobKey(p.job) === 'FGC')
        const ps1 = uPlans.find((p) => standardJobKey(p.job) === 'PS1')
        const ps2 = uPlans.find((p) => standardJobKey(p.job) === 'PS2')
        const ps3 = uPlans.find((p) => standardJobKey(p.job) === 'PS3')

        // 1. FGC = Delivery jika belum 'done'
        if (fgc && u.deliveryDate && fgc.status !== 'done') {
          if (fgc.plannedDate !== u.deliveryDate || fgc.baseDate !== u.deliveryDate) {
            fgc.baseDate = u.deliveryDate
            fgc.plannedDate = u.deliveryDate
            chainFixUpdated = true
            if (loadedDb.partRequirements) {
              for (const pr of loadedDb.partRequirements) {
                if (pr.servicePlanId === fgc.id) pr.requiredDate = u.deliveryDate
              }
            }
          }
        }

        const fgcDate = (fgc?.status === 'done' ? (fgc.completionDate || fgc.plannedDate) : fgc?.plannedDate) || u.deliveryDate

        // 2. PS1 = +1 bulan dari pekerjaan sebelumnya (FGC)
        let baseForPs2 = ps1?.status === 'done' ? (ps1.completionDate || ps1.plannedDate) : ps1?.plannedDate
        if (fgcDate && ps1 && ps1.status !== 'done' && (!ps1.basis || ps1.basis === 'time') && !ps1.plannedDateManual) {
          const expectedPs1 = addMonths(fgcDate, 1)
          if (ps1.plannedDate !== expectedPs1 || ps1.baseDate !== fgcDate) {
            ps1.baseDate = fgcDate
            ps1.plannedDate = expectedPs1
            chainFixUpdated = true
            if (loadedDb.partRequirements) {
              for (const pr of loadedDb.partRequirements) {
                if (pr.servicePlanId === ps1.id) pr.requiredDate = expectedPs1
              }
            }
          }
          baseForPs2 = ps1.plannedDate
        }

        // 3. PS2 = +3 bulan dari pekerjaan sebelumnya (PS1)
        let baseForPs3 = ps2?.status === 'done' ? (ps2.completionDate || ps2.plannedDate) : ps2?.plannedDate
        if (baseForPs2 && ps2 && ps2.status !== 'done' && (!ps2.basis || ps2.basis === 'time') && !ps2.plannedDateManual) {
          const expectedPs2 = addMonths(baseForPs2, 3)
          if (ps2.plannedDate !== expectedPs2 || ps2.baseDate !== baseForPs2) {
            ps2.baseDate = baseForPs2
            ps2.plannedDate = expectedPs2
            chainFixUpdated = true
            if (loadedDb.partRequirements) {
              for (const pr of loadedDb.partRequirements) {
                if (pr.servicePlanId === ps2.id) pr.requiredDate = expectedPs2
              }
            }
          }
          baseForPs3 = ps2.plannedDate
        }

        // 4. PS3 = +6 bulan dari pekerjaan sebelumnya (PS2)
        if (baseForPs3 && ps3 && ps3.status !== 'done' && (!ps3.basis || ps3.basis === 'time') && !ps3.plannedDateManual) {
          const expectedPs3 = addMonths(baseForPs3, 6)
          if (ps3.plannedDate !== expectedPs3 || ps3.baseDate !== baseForPs3) {
            ps3.baseDate = baseForPs3
            ps3.plannedDate = expectedPs3
            chainFixUpdated = true
            if (loadedDb.partRequirements) {
              for (const pr of loadedDb.partRequirements) {
                if (pr.servicePlanId === ps3.id) pr.requiredDate = expectedPs3
              }
            }
          }
        }
      }

      if (chainFixUpdated) {
        try {
          const serialized = JSON.stringify(loadedDb)
          safeStorage.setItem(KEY, JSON.stringify({ db: loadedDb, crc: fnv1a(serialized) }))
        } catch { /* non-fatal */ }
      }
    }

    return loadedDb
  } catch {
    const snap = getEmergencySnapshot()
    if (snap?.db && Array.isArray(snap.db.customers) && snap.db.customers.length > 0) {
      return snap.db
    }
    loadedFromSeedFallback = true
    return emptyDb()
  }
}

export const isLocalServer = typeof window !== 'undefined' && (
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1' ||
  window.location.hostname.startsWith('192.168.') ||
  window.location.hostname.startsWith('10.') ||
  window.location.hostname.startsWith('172.') ||
  window.location.protocol.startsWith('http')
)

let diskSyncTimer: ReturnType<typeof setTimeout> | null = null
let lastLocalMutationAt = 0
let lastCloudPersistedMutationAt = 0
/** Versi disk (server) yang terakhir dilihat device ini — untuk optimistic lock. */
let diskVersion: number | null = null
/** Versi server yang sudah pernah kita retry setelah konflik — cegah loop tanpa batas. */
let staleRetriedVersion: number | null = null

/**
 * Hash isi payload (FNV-1a 32-bit, sinkron & murah) untuk kunci idempotency.
 * KENAPA bukan UUID acak: kunci harus STABIL untuk state yang sama, sehingga retry
 * atau double-submit akibat jaringan lambat dibalas respon cache, bukan ditulis ulang.
 */
function contentHash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0
  }
  return h.toString(36) + '-' + s.length.toString(36)
}

/**
 * Daftar ID record yang telah dihapus (tombstone) — DURABLE, disimpan di localStorage
 * supaya tetap dikenal setelah refresh browser / di perangkat lain. Digunakan agar
 * sinkronisasi cloud (mergeBranchData) dan restore dari disk TIDAK menghidupkan kembali
 * data yang sengaja dihapus user (contoh: Clear Data Operasional lalu upload karyawan
 * -> unit/customer lama datang lagi dari cloud/disk).
 */
const DELETED_IDS_KEY = 'serviceops:deleted_ids:v2'

function loadPersistedDeletedIds(): Set<string> {
  const s = new Set<string>()
  try {
    const raw = safeStorage.getItem(DELETED_IDS_KEY)
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) {
        for (const id of arr) {
          if (id) s.add(String(id))
        }
      }
    }
  } catch { /* ignore */ }
  return s
}

function persistDeletedIds(ids: Set<string>): void {
  try {
    // Batas 20.000 id: satu aksi Clear Data (hapus semua) dapat menghasilkan
    // ~5.000 tombstone sekaligus. Batas lama (4.000) memotong id tertua sehingga
    // record yang sengaja dihapus bisa dihidupkan kembali oleh merge cloud.
    const arr = Array.from(ids).slice(-20000)
    safeStorage.setItem(DELETED_IDS_KEY, JSON.stringify(arr))
  } catch { /* non-fatal */ }
}

export const sessionDeletedIds = loadPersistedDeletedIds()

export function markDeletedIds(ids: string[] | Set<string>): void {
  for (const id of ids) {
    if (id) {
      sessionDeletedIds.add(id)
      sessionMutatedIds.delete(id)
    }
  }
  persistDeletedIds(sessionDeletedIds)
}

/**
 * Buang semua record yang sudah di-tombstone dari sebuah DB yang baru dimuat
 * (dari disk / cloud / cabang lain). WAJIB dipanggil setiap kali db ditimpa dari
 * sumber eksternal: tanpa ini data yang sengaja dikosongkan user akan MUNCUL LAGI
 * saat sync berikutnya (gejala: Clear Data -> upload karyawan -> unit kembali).
 */
export function purgeDeletedFromDb(d: DB): number {
  if (!d || sessionDeletedIds.size === 0) return 0
  let removed = 0
  const del = sessionDeletedIds
  const tables: Array<keyof DB> = [
    'customers', 'units', 'servicePlans', 'partRequirements', 'pendingParts',
    'materials', 'mechanics', 'serviceMatrix', 'serviceExecutions', 'sourcingProjects',
  ]
  for (const t of tables) {
    const arr = (d as any)[t]
    if (!Array.isArray(arr) || arr.length === 0) continue
    const kept = arr.filter((r: any) => !(r && r.id && del.has(String(r.id))))
    if (kept.length !== arr.length) {
      removed += arr.length - kept.length
      ;(d as any)[t] = kept
    }
  }
  // Part/eksekusi yatim: plan-nya sudah dihapus, jadi record ini tidak boleh hidup sendiri
  if (Array.isArray(d.partRequirements) && Array.isArray(d.servicePlans)) {
    const livePlanIds = new Set(d.servicePlans.map((p) => p.id))
    const kept = d.partRequirements.filter((pr) => !pr?.servicePlanId || livePlanIds.has(pr.servicePlanId))
    if (kept.length !== d.partRequirements.length) {
      removed += d.partRequirements.length - kept.length
      d.partRequirements = kept
    }
  }
  if (Array.isArray(d.serviceExecutions) && Array.isArray(d.servicePlans)) {
    const livePlanIds = new Set(d.servicePlans.map((p) => p.id))
    const kept = d.serviceExecutions.filter((ex) => !ex?.servicePlanId || livePlanIds.has(ex.servicePlanId))
    if (kept.length !== d.serviceExecutions.length) {
      removed += d.serviceExecutions.length - kept.length
      d.serviceExecutions = kept
    }
  }
  return removed
}

/**
 * Daftar ID record yang telah diubah secara aktif oleh user dalam sesi browser ini.
 * Digunakan agar sinkronisasi cloud mengutamakan perubahan yang baru diedit di tab ini (LWW),
 * dan membiarkan data cloud menang untuk record yang tidak pernah disentuh di sesi ini.
 */
export const sessionMutatedIds = new Set<string>()

export function markMutatedIds(ids: string[] | Set<string>): void {
  let changed = false
  for (const id of ids) {
    if (id) {
      sessionMutatedIds.add(id)
      if (sessionDeletedIds.delete(id)) {
        changed = true
      }
    }
  }
  if (changed) {
    persistDeletedIds(sessionDeletedIds)
  }
}

/**
 * Mengirim mutasi delta (~300 bytes) secara instan ke server Fastify.
 * Menghilangkan overhead 2.8 MB, memproses dalam < 5ms, dan membroadcast SSE ke seluruh user < 1ms.
 */
export async function pushDeltaMutation(params: {
  branch?: string
  table: string
  op: 'upsert' | 'upsertMany' | 'delete' | 'savePlanParts' | 'updatePlansPartStatus' | 'updatePlansPartStatusMap' | 'saveExecution' | 'saveSourcingProjects' | 'saveDemandSimulations'
  item?: any
  items?: any[]
  ids?: string[]
  planId?: string
  planIds?: string[]
  partStatus?: string
  parts?: any[]
  planStatusMap?: Record<string, string>
  plan?: any
}): Promise<boolean> {
  if (typeof window === 'undefined') return false
  if (!isEditAllowed()) return false

  const currentBranch = (params.branch || safeGetItem('serviceops:current_branch', 'PLB')).trim().toUpperCase()

  const payload = {
    ...params,
    branch: currentBranch,
    clientSessionId: CLIENT_SESSION_ID,
  }

  try {
    const res = await fetch('/api/mutate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-branch-code': currentBranch,
        ...await authHeaderAsync(),
        ...getUserHeader(),
        ...getBranchSessionHeader(),
      },
      body: JSON.stringify(payload),
    })

    if (res.ok) {
      const data = await res.json().catch(() => null)
      if (typeof data?.dbVersion === 'number') {
        diskVersion = data.dbVersion
      }
      return true
    }
  } catch (err) {
    console.warn('[DeltaMutation] Error pushing mutation delta:', err)
  }
  return false
}

/**
 * Menerapkan mutasi delta dari pengguna lain secara instan langsung ke in-memory `db` (< 1ms).
 * Komponen React langsung merender ulang secara real-time tanpa perlu download 2.8 MB.
 */
export function applyDeltaMutationLocally(payload: any): void {
  if (!payload || !payload.table || !payload.op) return
  const { table, op, item, items, ids, planId, planIds, partStatus, parts, planStatusMap, plan, dbVersion } = payload

  if (typeof dbVersion === 'number') {
    diskVersion = dbVersion
  }

  const t = table as keyof DB

  if (op === 'upsert' && item && item.id) {
    sessionDeletedIds.delete(String(item.id))
    const currentArr = Array.isArray(db[t]) ? [...(db[t] as any[])] : []
    const idx = currentArr.findIndex((x: any) => x.id === item.id)
    if (idx >= 0) {
      currentArr[idx] = { ...currentArr[idx], ...item }
    } else {
      currentArr.push(item)
    }
    ;(db as any)[t] = currentArr
  } else if (op === 'upsertMany' && Array.isArray(items)) {
    const currentArr = Array.isArray(db[t]) ? [...(db[t] as any[])] : []
    const map = new Map(items.map((x: any) => [x.id, x]))
    for (const it of items) sessionDeletedIds.delete(String(it.id))
    for (let i = 0; i < currentArr.length; i++) {
      const rep = map.get(currentArr[i].id)
      if (rep) {
        currentArr[i] = { ...currentArr[i], ...rep }
        map.delete(currentArr[i].id)
      }
    }
    for (const rem of map.values()) {
      if (rem && rem.id) currentArr.push(rem)
    }
    ;(db as any)[t] = currentArr
  } else if (op === 'delete' && Array.isArray(ids)) {
    markDeletedIds(ids)
    const currentArr = Array.isArray(db[t]) ? [...(db[t] as any[])] : []
    const idSet = new Set(ids)
    ;(db as any)[t] = currentArr.filter((x: any) => !idSet.has(x.id))
  } else if (op === 'saveSourcingProjects' && Array.isArray(items)) {
    db.sourcingProjects = items
  } else if (op === 'savePlanParts' && planId) {
    if (Array.isArray(db.servicePlans)) {
      const plans = [...db.servicePlans]
      const pIdx = plans.findIndex((p) => p.id === planId)
      if (pIdx >= 0) {
        plans[pIdx] = {
          ...plans[pIdx],
          partStatus: partStatus || plans[pIdx].partStatus,
          partReady: partStatus === 'ready',
        }
        db.servicePlans = plans
      }
    }
    if (Array.isArray(parts)) {
      const reqs = Array.isArray(db.partRequirements) ? db.partRequirements.filter((r) => r.servicePlanId !== planId) : []
      for (const p of parts) {
        if (p.material) {
          reqs.push({
            id: p.id || newId(),
            servicePlanId: planId,
            requiredDate: p.requiredDate || new Date().toISOString().split('T')[0],
            material: String(p.material).trim(),
            description: String(p.description || p.material).trim(),
            qty: Math.max(1, Number(p.qty) || 1),
            uom: p.uom || 'PC',
          })
        }
      }
      db.partRequirements = reqs
    }
  } else if (op === 'updatePlansPartStatus' && Array.isArray(planIds) && partStatus) {
    if (Array.isArray(db.servicePlans)) {
      const idSet = new Set(planIds)
      db.servicePlans = db.servicePlans.map((p) => {
        if (idSet.has(p.id)) {
          return { ...p, partStatus, partReady: partStatus === 'ready' }
        }
        return p
      })
    }
  } else if (op === 'updatePlansPartStatusMap' && planStatusMap) {
    if (Array.isArray(db.servicePlans)) {
      db.servicePlans = db.servicePlans.map((p) => {
        const st = planStatusMap[p.id]
        if (st && st !== p.partStatus) {
          return { ...p, partStatus: st, partReady: st === 'ready' }
        }
        return p
      })
    }
  } else if (op === 'saveExecution' && item) {
    if (!Array.isArray(db.serviceExecutions)) db.serviceExecutions = []
    const execs = [...db.serviceExecutions]
    const idx = execs.findIndex((x) => x.id === item.id || (item.servicePlanId && x.servicePlanId === item.servicePlanId))
    if (idx >= 0) execs[idx] = { ...execs[idx], ...item }
    else execs.push(item)
    db.serviceExecutions = execs

    if (plan && plan.id && Array.isArray(db.servicePlans)) {
      const plans = [...db.servicePlans]
      const pIdx = plans.findIndex((p) => p.id === plan.id)
      if (pIdx >= 0) {
        plans[pIdx] = { ...plans[pIdx], status: plan.status }
        db.servicePlans = plans
      }
    }
  }

  // Clone immutable agar React hooks (useSyncExternalStore) mendeteksi pembaruan
  db = {
    ...db,
    updatedAt: payload.timestamp || new Date().toISOString(),
    customers: [...db.customers],
    units: [...db.units],
    servicePlans: [...db.servicePlans],
    partRequirements: [...db.partRequirements],
    pendingParts: [...(db.pendingParts || [])],
    materials: [...db.materials],
    mechanics: [...db.mechanics],
    serviceMatrix: [...db.serviceMatrix],
    serviceExecutions: [...(db.serviceExecutions || [])],
    sourcingProjects: Array.isArray(db.sourcingProjects) ? [...db.sourcingProjects] : [],
  }

  try {
    const serialized = JSON.stringify(db)
    safeLocalStorageSet(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
  } catch {}

  // Panggil semua subscriber UI
  listeners.forEach((l) => {
    try { l() } catch {}
  })
}

export function scheduleDiskSync(
  currentDb: DB,
  immediate = false,
  options?: { forceOverwrite?: boolean; skipCloud?: boolean }
): void {
  if (typeof window === 'undefined') return
  if (!isEditAllowed()) return
  if (diskSyncTimer) {
    clearTimeout(diskSyncTimer)
    diskSyncTimer = null
  }

  const syncFn = async () => {
    try {
      const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')
      const snapshotMutationAt = lastLocalMutationAt
      // LINDUNGAN: data contoh dari seed fallback TIDAK BOLEH dikirim ke server.
      // Kalau tidak, browser dengan localStorage kosong akan menimpa data cabang asli.
      const seedFallbackBelumAdaAksi = loadedFromSeedFallback && lastLocalMutationAt === 0
      if (isLocalServer && !seedFallbackBelumAdaAksi) {
        try {
          const sendForce = forceNextSave
          const payloadStr = JSON.stringify(currentDb)
          const res = await fetch(`/api/save-db?branch=${encodeURIComponent(currentBranch)}${sendForce ? '&force=true' : ''}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-branch-code': currentBranch,
              'x-client-session-id': CLIENT_SESSION_ID,
              // Idempotency: kunci diturunkan dari ISI payload + VERSI disk.
              // KENAPA versi ikut: bila hanya hash payload, perubahan X -> Y -> X
              // akan dibalas HIT (dianggap duplikat X yang lama) padahal data saat
              // ini Y dan X justru harus ditulis. Menyertakan versi membuat kunci
              // berbeda setiap kali basis data berubah, sementara retry dari save
              // yang gagal (versi tidak naik) tetap memakai kunci sama.
              'x-idempotency-key': `save-${currentBranch}-v${diskVersion ?? 0}-${contentHash(payloadStr)}`,
              // Optimistic lock: versi disk yang terakhir dilihat device ini.
              ...(diskVersion != null ? { 'x-db-version': String(diskVersion) } : {}),
              ...getAuthHeader(),
              ...getUserHeader(),
              ...getBranchSessionHeader(),
              ...(sendForce ? { 'x-force-save': 'true' } : {}),
            },
            body: payloadStr,
          })
          if (res.ok) {
            forceNextSave = false
            if (saveBlocked) { saveBlocked = null; notifyListeners() }
            try {
              const meta = await res.json()
              if (typeof meta?.dbVersion === 'number') diskVersion = meta.dbVersion
              if (meta?.lastSaved) {
                lastSyncTimestamp = meta.lastSaved
              } else {
                lastSyncTimestamp = Date.now()
              }
            } catch {
              lastSyncTimestamp = Date.now()
            }
            lastCloudSyncTimestamp = Date.now()
            lastCloudPersistedMutationAt = snapshotMutationAt
            // Prune tombstones yang sudah sukses tersimpan di server
            if (sessionDeletedIds.size > 500) {
              const keep = new Set(Array.from(sessionDeletedIds).slice(-500))
              sessionDeletedIds.clear()
              for (const id of keep) sessionDeletedIds.add(id)
              persistDeletedIds(sessionDeletedIds)
            }
            return
          } else if (res.status === 409) {
            let body: any = null
            try { body = await res.json() } catch { /* body kosong */ }

            // Konflik versi (bukan safety gate): user lain menyimpan lebih dulu.
            // Selamatkan perubahan mereka dengan merge, lalu coba sekali lagi.
            if (body?.code === 'STALE_WRITE') {
              if (typeof body.serverVersion === 'number') diskVersion = body.serverVersion
              if (staleRetriedVersion !== body.serverVersion) {
                staleRetriedVersion = body.serverVersion ?? null
                try {
                  const fresh = await fetch(`/api/load-db?branch=${encodeURIComponent(currentBranch)}`, {
                    headers: await authHeaderAsync(),
                  })
                  if (fresh.ok) {
                    const freshData = await fresh.json()
                    const merged = mergeBranchData(freshData, db, sessionDeletedIds, sessionMutatedIds)
                    if (merged?.merged) {
                      db = normalizeLoadedBranchDb(merged.merged)
                      purgeDeletedFromDb(db)
                      persist()
                    }
                  }
                } catch { /* merge gagal -> laporkan konflik saja */ }
                scheduleDiskSync(db)
                return
              }
              notify(
                'Data cabang ini baru saja diubah pengguna lain. Halaman dimuat ulang agar perubahan terbaru terlihat.',
                'err',
              )
              saveBlocked = {
                reason: body.reason || 'Data sudah diubah pengguna lain. Muat ulang halaman.',
                quarantine: '',
                at: Date.now(),
                branch: currentBranch,
                existing: null,
                incoming: null,
              }
              notifyListeners()
              return
            }

            // Gerbang keselamatan server menolak: data yang ada lebih lengkap.
            saveBlocked = {
              reason: body?.reason || 'Penyimpanan ditolak oleh gerbang keselamatan.',
              quarantine: body?.quarantine || '',
              at: Date.now(),
              branch: currentBranch,
              existing: body?.existing,
              incoming: body?.incoming,
            }
            notifyListeners()
          }
        } catch {
          // non-fatal
        }
      }

      // Sinkronisasi otomatis ke cloud database PocketBase per cabang (dengan smart diff & baseUpdatedAt)
      if (isSupabaseConfigured && !options?.skipCloud) {
        const currentMutatedIds = new Set(sessionMutatedIds)
        let outcome = { ok: false, mergedFromCloud: false, diselamatkan: 0, blockedStale: false }
        let attempts = 0
        const maxAttempts = 3

        while (attempts < maxAttempts) {
          attempts++
          try {
            outcome = await saveBranchDbToSupabase(currentBranch, currentDb, {
              forceOverwrite: options?.forceOverwrite,
              deletedIds: sessionDeletedIds,
              mutatedIds: currentMutatedIds,
              baseUpdatedAt: lastKnownCloudUpdatedAt || (currentDb as any)?._cloudUpdatedAt,
            })
            if (outcome.ok) break
          } catch (err) {
            console.warn(`[Supabase Sync Attempt ${attempts}] Gagal:`, err)
          }
          if (attempts < maxAttempts) {
            await new Promise((r) => setTimeout(r, 1000 * attempts))
          }
        }

        if (outcome.ok) {
          lastCloudSyncTimestamp = Date.now()
          lastCloudPersistedMutationAt = snapshotMutationAt
          if (lastSavedCloudTimestamp) {
            lastKnownCloudUpdatedAt = lastSavedCloudTimestamp
          }
          // Hapus id-id yang sudah sukses tersimpan dari sessionMutatedIds
          for (const id of currentMutatedIds) {
            sessionMutatedIds.delete(id)
          }
          // PRUNE TOMBSTONE: id-id yang sengaja dihapus DAN sudah sukses tersimpan
          // ke cloud harus dikeluarkan dari sessionDeletedIds. Tanpa ini, tombstone
          // hidup selamanya di localStorage dan setiap sync berikutnya (mis. saat
          // upload file) cloud tetap membuang record-record yang id-nya di-tombstone
          // lama → cloud bisa terkikis hingga hampir kosong.
          // Record yang dihapus TIDAK akan kembali, karena cloud sudah tidak memuatnya
          // lagi (mergeBranchData membuangnya saat tombstone diterapkan + purgeDeletedFromDb).
          if (sessionDeletedIds.size > 0) {
            const before = sessionDeletedIds.size
            // Batas aman: sisakan maksimal 500 tombstone termuda sebagai jaring pengaman
            // terhadap delayed-sync antar perangkat, sisanya di-angkut.
            const keep = new Set(Array.from(sessionDeletedIds).slice(-500))
            sessionDeletedIds.clear()
            for (const id of keep) sessionDeletedIds.add(id)
            persistDeletedIds(sessionDeletedIds)
            if (before > 500) {
              console.info(`[Sync] ${before - 500} tombstone tua dibersihkan (sisa ${keep.size}).`)
            } else {
              console.info(`[Sync] ${before} tombstone ter-apply; dipertahankan sebagai jaring pengaman.`)
            }
          }

          if (outcome.blockedStale) {
            console.warn('[Sync] Data cloud lebih baru dari sesi ini — memuat ulang dari server.')
            pullBranchFromCloud(currentBranch, true).catch(() => {})
          } else if (outcome.mergedFromCloud) {
            notify(
              `Data dari pengguna lain digabungkan (${outcome.diselamatkan} record) agar tidak hilang.`,
              'ok',
            )
          }
        } else {
          console.error('[Sync] Gagal menyimpan perubahan ke cloud database setelah beberapa percobaan.')
          notify('Gagal menyinkronkan perubahan ke cloud database. Periksa koneksi internet Anda.', 'err')
        }
      }
    } finally {
      diskSyncTimer = null
    }
  }

  if (immediate) {
    syncFn()
  } else {
    // Debounce super kilat 200ms (sebelumnya 1200ms) untuk sinkronisasi instan ke cloud
    diskSyncTimer = setTimeout(syncFn, 200)
  }
}

// Pastikan antrian sinkronisasi segera ditulis sebelum tab ditutup/di-refresh
if (typeof window !== 'undefined') {
  const flushOnExit = () => {
      if (!diskSyncTimer) return
      clearTimeout(diskSyncTimer)
      diskSyncTimer = null
      const currentBranch = safeStorage.getItem('serviceops:current_branch') || 'PLB'
      const payload = JSON.stringify(db)
      // Idempotency + optimistic lock juga berlaku di jalur beacon, supaya
      // flush saat tab ditutup tidak menulis dua kali (beforeunload + pagehide
      // sama-sama memanggil fungsi ini) dan tidak menimpa versi yang lebih baru.
      const idemKey = `save-${currentBranch}-v${diskVersion ?? 0}-${contentHash(payload)}`
      const authHeaders = getAuthHeader()

      try {
        // sendBeacon tidak bisa mengirim header Authorization, jadi token dikirim di body
        // dan server memakai /api/save-db-beacon. Fallback fetch(keepalive) untuk browser lama.
        if (navigator.sendBeacon) {
          const envelope = JSON.stringify({
            __auth: authHeaders.Authorization || '',
            __branch: currentBranch,
            __payload: payload,
            __idempotencyKey: idemKey,
            __dbVersion: diskVersion,
            __user: safeGetItem('serviceops:auth_user', ''),
            __branchSession: getBranchSession(),
          })
          const blob = new Blob([envelope], { type: 'application/json' })
          const ok = navigator.sendBeacon(`/api/save-db-beacon?branch=${encodeURIComponent(currentBranch)}`, blob)
          if (!ok) throw new Error('beacon ditolak')
        } else {
          fetch(`/api/save-db?branch=${encodeURIComponent(currentBranch)}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-branch-code': currentBranch,
              'x-idempotency-key': idemKey,
              ...(diskVersion != null ? { 'x-db-version': String(diskVersion) } : {}),
              ...authHeaders,
              ...getBranchSessionHeader(),
            },
            body: payload,
            keepalive: true,
          })
        }
      } catch {
        // Beacon gagal (mis. header belum siap) -> jalur terakhir: fetch keepalive.
        try {
          fetch(`/api/save-db?branch=${encodeURIComponent(currentBranch)}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-branch-code': currentBranch,
              'x-idempotency-key': idemKey,
              ...(diskVersion != null ? { 'x-db-version': String(diskVersion) } : {}),
              ...authHeaders,
              ...getBranchSessionHeader(),
            },
            body: payload,
            keepalive: true,
          })
        } catch { /* ignore */ }
      }
    }

  window.addEventListener('beforeunload', flushOnExit)
  window.addEventListener('pagehide', flushOnExit)
}

let lastSyncTimestamp = Date.now()
let lastCloudSyncTimestamp = Date.now()
export let lastKnownCloudUpdatedAt: string | null = null
let isPullingFromCloud = false

function normalizeLoadedBranchDb(data: any): DB {
  const norm: DB = {
    ...data,
    customers: Array.isArray(data.customers) ? data.customers : [],
    units: Array.isArray(data.units) ? data.units : [],
    servicePlans: Array.isArray(data.servicePlans) ? data.servicePlans : [],
    partRequirements: Array.isArray(data.partRequirements) ? data.partRequirements : [],
    materials: Array.isArray(data.materials) ? data.materials : [],
    mechanics: Array.isArray(data.mechanics) ? data.mechanics : [],
    serviceMatrix: Array.isArray(data.serviceMatrix) && data.serviceMatrix.length > 0 ? data.serviceMatrix : seedFresh().serviceMatrix,
    serviceExecutions: Array.isArray(data.serviceExecutions) ? data.serviceExecutions : [],
    pendingParts: Array.isArray(data.pendingParts) ? data.pendingParts : [],
    stockPplb: data.stockPplb && typeof data.stockPplb === 'object' ? data.stockPplb : {},
    sourcingProjects: Array.isArray(data.sourcingProjects) ? data.sourcingProjects : [],
    inTransitSnapshot: data.inTransitSnapshot && typeof data.inTransitSnapshot === 'object' ? data.inTransitSnapshot : null,
  }
  deduplicatePartRequirements(norm)
  ensureBaseServiceMatrix(norm)
  return norm
}

/** Memuat pembaruan database cabang dari cloud PocketBase secara real-time (dengan smart check) */
export function applyRemoteBranchData(currentBranch: string, remoteData: any): boolean {
  if (!remoteData || typeof remoteData !== 'object' || !Array.isArray(remoteData.units)) return false

  // JIKA ADA MUTASI LOKAL YANG BELUM TER-PERSIST KE CLOUD ATAU SEDANG BERJALAN:
  // Gabungkan data cloud dengan lokal menggunakan mergeBranchData (CRDT LWW)
  // agar editan aktif user di tab ini tidak tertimpa oleh remote SSE/polling!
  const hasPendingMutations = (lastLocalMutationAt > lastCloudPersistedMutationAt) || sessionMutatedIds.size > 0
  if (hasPendingMutations && db && Array.isArray(db.units) && db.units.length > 0) {
    const r = mergeBranchData(remoteData, db, sessionDeletedIds, sessionMutatedIds)
    db = normalizeLoadedBranchDb(r.merged)
  } else {
    db = normalizeLoadedBranchDb(remoteData)
  }

  // WAJIB: buang record yang sudah di-tombstone. Tanpa ini data yang sengaja
  // dikosongkan user (Clear Data) akan dihidupkan kembali oleh data cloud.
  purgeDeletedFromDb(db)

  if (currentBranch !== 'HO') {
    sanitizeBranchDatabase(db, currentBranch)
  }
  // FIX: pembersihan destruktif tidak lagi otomatis (lihat cleanObsoleteAutoFilledPlans).
  syncPlansWithUnitsAndCustomers(db)
  // Pastikan alokasi stok part plan service selalu sinkron dengan db.stockPplb
  reallocatePplbStockToAllPlans(db)
  // Sembuhkan rantai plan jika perlu dan simpan balik LOKAL saja (JANGAN kirim balik ke cloud!)
  if (ensureFullChain(db, currentBranch)) scheduleDiskSync(db, false, { skipCloud: true })

  try {
    const serialized = JSON.stringify(db)
    safeLocalStorageSet(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
    safeStorage.removeItem(EMERGENCY_SNAPSHOT_KEY)
    idbSet(EMERGENCY_SNAPSHOT_KEY, {
      timestamp: new Date().toISOString(),
      db,
    }).catch(() => {})
    // FIX: cache IndexedDB WAJIB ikut ditulis. Sebelumnya hanya localStorage yang diperbarui,
    // sehingga boot berikutnya memuat cache IDB lama (db.ts load path memprioritaskan IDB)
    // dan mengembalikan angka usang -> dua device menampilkan data berbeda.
    idbSet(KEY, db).catch(() => {})
  } catch { /* non-fatal */ }

  if (remoteData._cloudUpdatedAt) {
    lastKnownCloudUpdatedAt = remoteData._cloudUpdatedAt
  } else if (remoteData.updatedAt) {
    lastKnownCloudUpdatedAt = remoteData.updatedAt
  }

  // Jika di server lokal, perbarui juga file disk fisik (data/db_CABANG.json)
  if (isLocalServer) {
    try {
      // Optimistic lock + idempotency: jalur ini menerapkan data dari device lain,
      // jadi wajib memakai versi terkini dan kunci idempoten yang sama polanya.
      const payloadStr = JSON.stringify(db)
      fetch(`/api/save-db?branch=${encodeURIComponent(currentBranch)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-branch-code': currentBranch,
          'x-idempotency-key': `apply-${currentBranch}-v${diskVersion ?? 0}-${contentHash(payloadStr)}`,
          ...(diskVersion != null ? { 'x-db-version': String(diskVersion) } : {}),
          ...getAuthHeader(),
          ...getUserHeader(),
          ...getBranchSessionHeader(),
        },
        body: payloadStr,
      }).then(async (res) => {
        if (res.ok) {
          try {
            const meta = await res.json()
            if (typeof meta?.dbVersion === 'number') diskVersion = meta.dbVersion
          } catch { /* respons tanpa body */ }
        }
      }).catch(() => {})
    } catch { /* non-fatal */ }
  }

  listeners.forEach((l) => {
    try { l() } catch { /* ignore */ }
  })
  console.info(`[ServiceOps Cloud Realtime] Data cabang ${currentBranch} berhasil diperbarui dari cloud secara instan.`)
  return true
}

export async function pullBranchFromCloud(branchCode?: string, force = false): Promise<boolean> {
  if (isPullingFromCloud || typeof window === 'undefined') return false
  if (diskSyncTimer !== null && !force) return false // Jangan timpa jika user sedang mengetik atau mengedit lokal

  const currentBranch = (branchCode || safeGetItem('serviceops:current_branch', 'PLB')).trim().toUpperCase()
  if (currentBranch === 'HO') {
    const ok = await loadAggregatedBranchesForSU()
    return ok
  }

  // HEMAT EGRESS / DETEKSI CEPAT: Cek meta server sebelum mengunduh blob utuh bila bukan forced event.
  if (!force) {
    try {
      const metaRes = await fetch(`/api/db-meta?branch=${encodeURIComponent(currentBranch)}`, {
        headers: await authHeaderAsync(),
        cache: 'no-store',
      })
      if (metaRes.ok) {
        const meta = await metaRes.json()
        const remoteVersion = meta?.dbVersion
        const remoteLastSaved = meta?.lastSaved
        if (
          remoteVersion != null &&
          diskVersion != null &&
          remoteVersion <= diskVersion &&
          (!remoteLastSaved || (lastSyncTimestamp && remoteLastSaved <= lastSyncTimestamp))
        ) {
          return false
        }
      } else {
        const meta = await getBranchRemoteMeta(currentBranch)
        const remoteUpdatedAt = meta?.updatedAt || null
        const localTime = lastKnownCloudUpdatedAt || (db as any)?._cloudUpdatedAt
        const localPlans = Array.isArray(db?.servicePlans) ? db.servicePlans.length : -1
        const contentDiverged =
          meta?.totalPlans !== null && meta?.totalPlans !== undefined && meta.totalPlans !== localPlans
        if (!contentDiverged && remoteUpdatedAt && localTime && remoteUpdatedAt <= localTime) {
          return false
        }
      }
    } catch {}
  }

  isPullingFromCloud = true
  try {
    // 1. Coba jalur cepat server fisik (/api/load-db) — terkompresi gzip oleh Nginx, respon instan < 300ms
    try {
      const loadRes = await fetch(`/api/load-db?branch=${encodeURIComponent(currentBranch)}`, {
        headers: await authHeaderAsync(),
        cache: 'no-store',
      })
      if (loadRes.ok) {
        const diskData = await loadRes.json()
        if (diskData && typeof diskData === 'object' && Array.isArray(diskData.customers)) {
          const vHeader = loadRes.headers.get('x-db-version')
          if (vHeader) diskVersion = Number(vHeader)
          const sHeader = loadRes.headers.get('x-last-saved')
          if (sHeader) lastSyncTimestamp = Number(sHeader)
          return applyRemoteBranchData(currentBranch, diskData)
        }
      }
    } catch {
      // Fallback ke PocketBase SDK jika jalur /api/load-db tidak merespon
    }

    // 2. Fallback PocketBase SDK langsung
    const remoteData = await loadBranchDbFromSupabase(currentBranch)
    return applyRemoteBranchData(currentBranch, remoteData)
  } catch (err) {
    console.warn('[ServiceOps Cloud Realtime] Gagal memuat data dari cloud:', err)
  } finally {
    isPullingFromCloud = false
  }
  return false
}

/**
 * Sinkronisasi otomatis antar-perangkat secara real-time:
 * 1. Mode Lokal: Melalui WiFi kantor via /api/db-meta (saat offline / dev server)
 * 2. Mode Cloud / VPS: Melalui PocketBase Realtime (Server-Sent Events) instan tanpa reload browser
 */
export function startNetworkSync(): () => void {
  if (typeof window === 'undefined') return () => {}

  let localInterval: ReturnType<typeof setInterval> | null = null
  let cloudInterval: ReturnType<typeof setInterval> | null = null
  let unsubPocketBase: (() => void) | null = null

  // 1. Realtime Multi-User Engine via Server-Sent Events (SSE)
  // Berjalan di SEMUA lingkungan: lokal (WiFi LAN) maupun cloud VPS (bpservice.biz.id)
  let sseSource: EventSource | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  const connectRealtimeSSE = () => {
    if (typeof EventSource === 'undefined') return
    try {
      if (sseSource) {
        try { sseSource.close() } catch {}
        sseSource = null
      }

      // Hubungkan tanpa filter spesifik agar mendengarkan event untuk cabang aktif
      // dan tetap menerima notifikasi tanpa reconnect saat user berpindah cabang
      sseSource = new EventSource('/api/realtime/events')

      sseSource.onopen = () => {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer)
          reconnectTimer = null
        }
      }

      sseSource.onmessage = async (e) => {
        try {
          const event = JSON.parse(e.data)
          if (event.type === 'delta_mutation') {
            const senderId = event.payload?.senderId || ''
            if (senderId && senderId === CLIENT_SESSION_ID) {
              return
            }

            const b = (event.branch || '').toUpperCase()
            const currentBranch = safeGetItem('serviceops:current_branch', 'PLB').toUpperCase()

            if (currentBranch === 'HO') {
              if (b && b !== 'HO') {
                await updateSingleBranchForSU(b)
              } else {
                await loadAggregatedBranchesForSU()
              }
              return
            }

            if (!b || b === currentBranch) {
              applyDeltaMutationLocally(event.payload)
            }
            return
          }

          if (event.type === 'db_updated') {
            // Hindari refleksi/echo dari mutasi yang dilakukan oleh sesi ini sendiri
            const senderId = event.payload?.senderId || ''
            if (senderId && senderId === CLIENT_SESSION_ID) {
              return
            }

            const b = (event.branch || '').toUpperCase()
            const currentBranch = safeGetItem('serviceops:current_branch', 'PLB').toUpperCase()

            if (currentBranch === 'HO') {
              if (b && b !== 'HO') {
                await updateSingleBranchForSU(b)
              } else {
                await loadAggregatedBranchesForSU()
              }
            } else if (!b || b === currentBranch) {
              // Di SEMUA mode (lokal/cloud), langsung sinkronkan database secara instan (< 1 detik)
              await pullBranchFromCloud(currentBranch, true)
            }
          }
        } catch { /* skip corrupted event */ }
      }

      sseSource.onerror = () => {
        if (!reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null
            if (!sseSource || sseSource.readyState !== EventSource.OPEN) {
              connectRealtimeSSE()
            }
          }, 1000)
        }
      }
    } catch { /* offline fallback */ }
  }

  // Aktifkan SSE di semua lingkungan
  connectRealtimeSSE()

  if (isLocalServer) {
    // Idle fallback lokal: Cek tiap 60 detik untuk menghemat trafik jaringan
    localInterval = setInterval(async () => {
      try {
        const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')
        const res = await fetch('/api/db-meta')
        if (res.ok) {
          const meta = await res.json()
          if (meta?.lastSaved && meta.lastSaved > lastSyncTimestamp) {
            lastSyncTimestamp = meta.lastSaved
            const loadRes = await fetch(`/api/load-db?branch=${encodeURIComponent(currentBranch)}`, { headers: await authHeaderAsync() })
            if (loadRes.ok) {
              const diskData = await loadRes.json()
              if (diskData && Array.isArray(diskData.customers)) {
                db = normalizeLoadedBranchDb(diskData)
                purgeDeletedFromDb(db)
                if (currentBranch !== 'HO') {
                  sanitizeBranchDatabase(db, currentBranch)
                }
                syncPlansWithUnitsAndCustomers(db)
                try {
                  const serialized = JSON.stringify(db)
                  safeStorage.setItem(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
                } catch { /* non-fatal */ }

                listeners.forEach((l) => {
                  try { l() } catch { /* ignore */ }
                })
              }
            }
          }
        }
      } catch { /* offline */ }
    }, 60000)
  }

  // 2. PocketBase Realtime (SSE) sinkronisasi instan (< 1 detik) lintas HP & Laptop
  unsubPocketBase = subscribeBranchRealtime(async (changedBranch, remoteData, remoteUpdatedAt) => {
    const currentBranch = safeGetItem('serviceops:current_branch', 'PLB').toUpperCase()

    if (currentBranch === 'HO') {
      if (remoteUpdatedAt) lastKnownCloudUpdatedAt = remoteUpdatedAt
      await updateSingleBranchForSU(changedBranch, remoteData)
    } else if (changedBranch === currentBranch) {
      if (remoteUpdatedAt) lastKnownCloudUpdatedAt = remoteUpdatedAt
      if (remoteData && Array.isArray(remoteData.units)) {
        applyRemoteBranchData(currentBranch, remoteData)
      } else {
        await pullBranchFromCloud(currentBranch, true)
      }
    }
  })

  // 3. Cloud polling fallback (WAJIB): SSE bisa terlewat — tab tidur, WiFi putus,
  //    proxy menutup stream, atau HP menyimpan tepat saat laptop sedang reconnect.
  //    Cek meta ringan (~40 byte) tiap 3 detik saat tab aktif (memastikan target <= 3 detik selalu tercapai).
  if (!isLocalServer) {
    let isPolling = false
    cloudInterval = setInterval(async () => {
      if (isPolling) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      isPolling = true
      try {
        const currentBranch = safeGetItem('serviceops:current_branch', 'PLB').toUpperCase()
        if (currentBranch === 'HO') {
          await loadAggregatedBranchesForSU()
        } else {
          await pullBranchFromCloud(currentBranch)
        }
      } catch {
        /* non-fatal jika offline */
      } finally {
        isPolling = false
      }
    }, 3000)
  }

  // Cek langsung pembaruan saat user membuka kembali tab browser di HP / PC
  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      const currentBranch = safeGetItem('serviceops:current_branch', 'PLB').toUpperCase()
      if (currentBranch === 'HO') {
        loadAggregatedBranchesForSU().catch(() => {})
      } else {
        pullBranchFromCloud(currentBranch).catch(() => {})
      }
      if (!sseSource || sseSource.readyState === EventSource.CLOSED) {
        connectRealtimeSSE()
      }
    }
  }
  document.addEventListener('visibilitychange', onVisibility)

  return () => {
    if (localInterval) clearInterval(localInterval)
    if (cloudInterval) clearInterval(cloudInterval)
    if (unsubPocketBase) unsubPocketBase()
    if (reconnectTimer) clearTimeout(reconnectTimer)
    if (sseSource) {
      try { sseSource.close() } catch {}
      sseSource = null
    }
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

let isInitializedFromDisk = false

export async function initDiskSync(): Promise<void> {
  if (typeof window === 'undefined' || isInitializedFromDisk) return
  isInitializedFromDisk = true

  // 0. Prioritaskan pembacaan cache dari IndexedDB jika DB memori masih kosong
  try {
    const isMemoryEmpty = !db || !Array.isArray(db.units) || db.units.length === 0
    if (isMemoryEmpty) {
      const idbDb = await idbGet<DB>('serviceops:data')
      if (idbDb && typeof idbDb === 'object' && Array.isArray(idbDb.units) && idbDb.units.length > 0) {
        db = idbDb
        purgeDeletedFromDb(db)
        listeners.forEach((l) => {
          try { l() } catch { /* ignore */ }
        })
        console.info('[ServiceOps IDB] Berhasil memuat data lokal dari IndexedDB.')
      }
    } else if (db && Array.isArray(db.units) && db.units.length > 0) {
      // Migrasikan data awal dari localStorage ke IndexedDB
      idbSet('serviceops:data', db).catch(() => {})
    }
  } catch (err) {
    console.warn('[ServiceOps IDB] Inisialisasi cache IndexedDB:', err)
  }

  const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')

  // Optimistic lock: catat versi disk saat ini supaya save pertama tahu basis yang dipakai.
  try {
    const metaRes = await fetch(`/api/db-meta?branch=${encodeURIComponent(currentBranch)}`, {
      headers: await authHeaderAsync(),
      cache: 'no-store',
    })
    if (metaRes.ok) {
      const meta = await metaRes.json()
      if (typeof meta?.dbVersion === 'number') diskVersion = meta.dbVersion
    }
  } catch { /* non-fatal: tanpa versi, server tidak akan menolak save */ }

  if (currentBranch === 'HO') {
    try {
      if (suBranchSummaries.length === 0) {
        const cachedSummaries = await idbGet<any[]>('serviceops:ho_summaries')
        if (Array.isArray(cachedSummaries) && cachedSummaries.length > 0) {
          suBranchSummaries = cachedSummaries
        }
      }
      await loadAggregatedBranchesForSU()
    } catch (e) {
      console.warn('[ServiceOps Persistence] Gagal memuat agregasi seluruh cabang saat startup:', e)
    }
    return
  }

  // AUTO SYNC DARI EXCEL RESMI SAP (sap_sync_data.json)
  try {
    const sapRes = await fetch('/sap_sync_data.json', { cache: 'no-store' })
    if (sapRes.ok) {
      const sapItems = await sapRes.json()
      if (Array.isArray(sapItems) && sapItems.length > 0 && db && Array.isArray(db.servicePlans)) {
        const lookup = new Map<string, any>()
        sapItems.forEach((it: any) => {
          if (it.sn && it.job) {
            lookup.set(`${it.sn.toUpperCase()}__${it.job.toUpperCase()}`, it)
          }
        })

        let hasUpdates = false
        db.servicePlans.forEach((p) => {
          const u = p.unitId ? db.units.find((x) => x.id === p.unitId) : null
          const sn = String(u ? u.serial : p.serial || '').trim().toUpperCase()
          const job = (p.job || p.serviceType || 'PS1').trim().toUpperCase()
          const key = `${sn}__${job}`
          if (lookup.has(key)) {
            const item = lookup.get(key)
            if (item.planDate && p.plannedDate !== item.planDate) {
              p.plannedDate = item.planDate
              hasUpdates = true
            }
            if (item.compDate && p.completionDate !== item.compDate) {
              p.completionDate = item.compDate
              hasUpdates = true
            }
            if (item.planDate && p.sapPlanDate !== item.planDate) {
              p.sapPlanDate = item.planDate
              hasUpdates = true
            }
          }
        })

        if (hasUpdates) {
          console.info('[ServiceOps SAP Auto-Sync] Berhasil menyinkronkan data Plan & Completion Date dari SAP Excel.')
          safeLocalStorageSet(KEY, JSON.stringify({ db, crc: fnv1a(JSON.stringify(db)) }))
          idbSet(KEY, db).catch(() => {})
          listeners.forEach((l) => {
            try { l() } catch {}
          })
        }
      }
    }
  } catch (err) {
    console.warn('[ServiceOps SAP Auto-Sync] Gagal memeriksa sap_sync_data.json:', err)
  }

  if (isLocalServer) {
    try {
      const res = await fetch(`/api/load-db?branch=${encodeURIComponent(currentBranch)}`, {
        headers: await authHeaderAsync(),
        cache: 'no-store',
      })
      if (res.ok) {
        const diskData = await res.json()
        if (diskData && typeof diskData === 'object' && Array.isArray(diskData.customers)) {
          const vHeader = res.headers.get('x-db-version')
          if (vHeader) diskVersion = Number(vHeader)
          const sHeader = res.headers.get('x-last-saved')
          if (sHeader) lastSyncTimestamp = Number(sHeader)

          console.info(`[ServiceOps Persistence] Sinkronisasi startup database cabang ${currentBranch} dari server...`)
          applyRemoteBranchData(currentBranch, diskData)
        }
      } else if (res.status === 404) {
        // data disk belum ada untuk cabang ini → simpan sekarang
        scheduleDiskSync(db, true)
      }
    } catch (err) {
      console.warn('[ServiceOps Persistence] Sinkronisasi disk startup:', err)
    }
  }

  // Sinkronisasi awal dengan Supabase untuk cabang aktif (dengan smart check hemat egress)
  if (isSupabaseConfigured) {
    try {
      if (currentBranch === 'HO') {
        await loadAggregatedBranchesForSU()
      } else {
        const localCloudTime = (db as any)?._cloudUpdatedAt || db?.updatedAt || ''
        const hasLocalUnits = db && Array.isArray(db.units) && db.units.length > 0

        // HEMAT EGRESS: Jika sudah punya cache lokal, periksa updated_at cloud (~30 bytes)
        let needsDownload = !hasLocalUnits || !localCloudTime
        if (!needsDownload) {
          const meta = await getBranchRemoteMeta(currentBranch)
          const remoteUpdatedAt = meta?.updatedAt || null
          if (remoteUpdatedAt) {
            lastKnownCloudUpdatedAt = remoteUpdatedAt
          }
          // FIX: bandingkan ISI juga — cache lokal bisa bertimestamp sama tapi isi beda.
          const localPlans = Array.isArray(db?.servicePlans) ? db.servicePlans.length : -1
          const contentDiverged =
            meta?.totalPlans !== null && meta?.totalPlans !== undefined && meta.totalPlans !== localPlans
          if (contentDiverged) {
            console.warn(
              `[Supabase Sync Startup] ${currentBranch}: plan lokal ${localPlans} vs cloud ${meta?.totalPlans}. ` +
              `Menarik data cloud (cache lokal tidak sinkron).`,
            )
            needsDownload = true
          } else if (remoteUpdatedAt && remoteUpdatedAt <= localCloudTime) {
            console.info(`[Supabase Sync Startup] Data lokal cabang ${currentBranch} sudah mutakhir (${remoteUpdatedAt}). Melewati download (hemat kuota).`)
            needsDownload = false
          } else if (remoteUpdatedAt) {
            needsDownload = true
          }
        }

        if (needsDownload) {
          const remoteData = await loadBranchDbFromSupabase(currentBranch)
          if (remoteData && typeof remoteData === 'object' && Array.isArray(remoteData.units) && (remoteData.units.length > 0 || remoteData._cloudUpdatedAt)) {
            const cloudTime = remoteData._cloudUpdatedAt || remoteData.updatedAt || ''
            const localTime = db?.updatedAt || ''

            // Gunakan data cloud jika belum ada data lokal atau data cloud lebih baru
            if (!localTime || !cloudTime || cloudTime >= localTime) {
              db = normalizeLoadedBranchDb(remoteData)
              purgeDeletedFromDb(db)
              // Data dari cloud = data asli, bukan seed contoh -> izinkan sinkronisasi disk lagi.
              loadedFromSeedFallback = false
              if (currentBranch !== 'HO') {
                sanitizeBranchDatabase(db, currentBranch)
              }
              // WAJIB: setelah menimpa dari cloud, lengkapi rantai plan unit yang belum ada di cloud
              // (mis. unit baru diinput manual) — kalau tidak, plan service-nya tidak pernah muncul.
              // Sekaligus backfill id baris matrix: data dari cloud bisa berasal dari versi lama.
              const rowIdsDariCloud = ensureRentalMatrix(db)
              // FIX: pembersihan destruktif tidak lagi otomatis.
              syncPlansWithUnitsAndCustomers(db)
              if (ensureFullChain(db, currentBranch) || rowIdsDariCloud) scheduleDiskSync(db, false, { skipCloud: true })
              try {
                const serialized = JSON.stringify(db)
                safeLocalStorageSet(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
              } catch { /* non-fatal */ }
              if (remoteData._cloudUpdatedAt) {
                lastKnownCloudUpdatedAt = remoteData._cloudUpdatedAt
              }
              lastCloudSyncTimestamp = Date.now()
              listeners.forEach((l) => {
                try { l() } catch { /* ignore */ }
              })
            } else {
              // PENTING: Data lokal di perangkat ini LEBIH BARU daripada cloud
              // (ada editan user yang baru disimpan ke localStorage dan belum sempat ter-push ke cloud).
              // JANGAN DITIMPA! Lakukan merge agar editan lokal tidak hilang, lalu push balik ke cloud.
              console.warn(
                `[Supabase Sync Startup] Data lokal (${localTime}) lebih baru dari cloud (${cloudTime}). Mempertahankan editan lokal dan menyinkronkan ke cloud.`
              )
              const r = mergeBranchData(remoteData, db, sessionDeletedIds, sessionMutatedIds)
              db = normalizeLoadedBranchDb(r.merged)
              purgeDeletedFromDb(db)
              loadedFromSeedFallback = false
              try {
                const serialized = JSON.stringify(db)
                safeLocalStorageSet(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
              } catch { /* non-fatal */ }
              scheduleDiskSync(db, true)
              listeners.forEach((l) => {
                try { l() } catch { /* ignore */ }
              })
            }

              // Jika server lokal, perbarui file disk agar sinkron dengan cloud
              if (isLocalServer) {
                try {
                  const payloadStr = JSON.stringify(db)
                  fetch(`/api/save-db?branch=${encodeURIComponent(currentBranch)}`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      'x-branch-code': currentBranch,
                      'x-idempotency-key': `cloud-${currentBranch}-v${diskVersion ?? 0}-${contentHash(payloadStr)}`,
                      ...(diskVersion != null ? { 'x-db-version': String(diskVersion) } : {}),
                      ...getAuthHeader(),
                      ...getUserHeader(),
                      ...getBranchSessionHeader(),
                    },
                    body: payloadStr,
                  }).then(async (res) => {
                    if (res.ok) {
                      try {
                        const meta = await res.json()
                        if (typeof meta?.dbVersion === 'number') diskVersion = meta.dbVersion
                      } catch { /* respons tanpa body */ }
                    }
                  }).catch(() => {})
                } catch { /* non-fatal */ }
              }
            }
          }
        }
      } catch (err) {
      console.warn('[Supabase Sync Startup]', err)
    }
  }

  // Pastikan plan tersinkronisasi dan disk tersinkronisasi dengan versi terkini
  if (currentBranch !== 'HO') {
    sanitizeBranchDatabase(db, currentBranch)
  }
  if (syncPlansWithUnitsAndCustomers(db)) {
    try {
      const serialized = JSON.stringify(db)
      safeStorage.setItem(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
    } catch { /* non-fatal */ }
    scheduleDiskSync(db, false, { skipCloud: true })
  }
}


export let suBranchSummaries: any[] = (() => {
  if (typeof window === 'undefined') return []
  try {
    const raw = safeStorage.getItem('serviceops:ho_summaries')
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {}
  return []
})()

export function getSUBranchSummaries(): any[] {
  return suBranchSummaries
}

/**
 * Memperbarui HANYA 1 cabang ke dalam database agregat SU/HO secara inkremental
 * Menghemat bandwidth hingga 95% karena tidak perlu menarik ulang ke-13 cabang
 */
export async function updateSingleBranchForSU(changedBranch: string, providedData?: any): Promise<boolean> {
  if (!changedBranch || changedBranch === 'HO' || !isSupabaseConfigured) return false
  try {
    const bCode = changedBranch.toUpperCase()
    const remoteData = (providedData && Array.isArray(providedData.units)) ? providedData : await loadBranchDbFromSupabase(bCode)
    if (!remoteData || typeof remoteData !== 'object') return false

    const units = Array.isArray(remoteData.units) ? remoteData.units : []
    const plans = Array.isArray(remoteData.servicePlans) ? remoteData.servicePlans : []
    const customers = Array.isArray(remoteData.customers) ? remoteData.customers : []
    const mechanics = Array.isArray(remoteData.mechanics) ? remoteData.mechanics : []
    const partRequirements = Array.isArray(remoteData.partRequirements) ? remoteData.partRequirements : []

    // 1. Perbarui ringkasan cabang ini di suBranchSummaries
    const newSummary = {
      branchCode: bCode,
      totalUnits: units.length,
      totalPlans: plans.length,
      plansDone: plans.filter((p: any) => p.status === 'done').length,
      plansOverdue: plans.filter((p: any) => p.status !== 'done' && p.plannedDate && p.plannedDate < new Date().toISOString().slice(0, 10)).length,
      totalCustomers: customers.length,
      lastModified: remoteData._cloudUpdatedAt || new Date().toISOString(),
    }
    const idx = suBranchSummaries.findIndex((s) => (s.branchCode || '').toUpperCase() === bCode)
    if (idx >= 0) {
      suBranchSummaries[idx] = newSummary
    } else {
      suBranchSummaries.push(newSummary)
    }
    try {
      safeStorage.setItem('serviceops:ho_summaries', JSON.stringify(suBranchSummaries))
      idbSet('serviceops:ho_summaries', suBranchSummaries).catch(() => {})
    } catch {}

    // 2. Ganti elemen cabang ini di db HO secara presisi
    const otherUnits = db.units.filter((u) => (u.branch || '').toUpperCase() !== bCode)
    const formattedUnits = units.map((u: any) => ({ ...u, id: u.id || `${bCode}_${u.serial}`, branch: bCode }))

    const otherPlans = db.servicePlans.filter((p) => (p.branch || '').toUpperCase() !== bCode)
    const formattedPlans = plans.map((p: any) => ({ ...p, id: p.id || `${bCode}_p_${Math.random()}`, branch: bCode }))

    const otherCustomers = db.customers.filter((c) => (c.branch || '').toUpperCase() !== bCode)
    const formattedCustomers = customers.map((c: any) => ({ ...c, id: c.id || `${bCode}_c_${c.name}`, branch: bCode }))

    const otherMechanics = db.mechanics.filter((m) => (m.branch || '').toUpperCase() !== bCode)
    const formattedMechanics = mechanics.map((m: any) => ({ ...m, branch: bCode }))

    const otherPartReqs = db.partRequirements.filter((pr) => !plans.some((p: any) => p.id === pr.servicePlanId))

    db = {
      ...db,
      units: [...otherUnits, ...formattedUnits],
      servicePlans: [...otherPlans, ...formattedPlans],
      customers: [...otherCustomers, ...formattedCustomers],
      mechanics: [...otherMechanics, ...formattedMechanics],
      partRequirements: [...otherPartReqs, ...partRequirements],
      updatedAt: new Date().toISOString(),
    }

    syncPlansWithUnitsAndCustomers(db)
    purgeDeletedFromDb(db)
    try {
      const serialized = JSON.stringify(db)
      safeStorage.setItem(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
    } catch { /* non-fatal */ }

    lastCloudSyncTimestamp = Date.now()
    listeners.forEach((l) => {
      try { l() } catch { /* ignore */ }
    })
    console.info(`[SU Inkremental] Cabang ${bCode} berhasil diperbarui di memori HO.`)
    return true
  } catch (err) {
    console.warn(`[SU Inkremental] Gagal sinkronisasi cabang ${changedBranch}:`, err)
    return false
  }
}

/**
 * Super User (roqimon/HO) Multi-Branch Auto-Aggregator
 * Otomatis memuat dan menggabungkan seluruh database cabang tanpa perlu upload file manual
 */
export async function loadAggregatedBranchesForSU(): Promise<boolean> {
  try {
    // 1. Coba lewat API backend /api/su/aggregate-all-branches (sumber disk server lokal)
    if (isLocalServer) {
      try {
        const res = await fetch('/api/su/aggregate-all-branches')
        if (res.ok) {
          const json = await res.json()
          if (json.ok && json.aggregatedDb && Array.isArray(json.aggregatedDb.units)) {
            const currentMatrix = (db && Array.isArray(db.serviceMatrix) && db.serviceMatrix.length > 0)
              ? db.serviceMatrix
              : seedFresh().serviceMatrix

            db = {
              ...json.aggregatedDb,
              serviceMatrix: currentMatrix,
            }
            purgeDeletedFromDb(db)
            suBranchSummaries = json.branchSummaries || []
            syncPlansWithUnitsAndCustomers(db)

            if (true) {
              try {
                safeStorage.setItem('serviceops:current_branch', 'HO')
                const serialized = JSON.stringify(db)
                safeLocalStorageSet(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
              } catch { /* ignore */ }
            }
            listeners.forEach((l) => {
              try { l() } catch { /* ignore */ }
            })
            console.info(`[SU Monitoring] Berhasil mengagregasi ${suBranchSummaries.length} cabang (${db.units.length} unit, ${db.servicePlans.length} plan) dari disk.`)
            return true
          }
        }
      } catch (e) {
        console.warn('[SU Monitoring] Gagal memuat dari disk server, mencoba fallback cloud...', e)
      }
    }

    // 2. Fallback cloud: Ambil seluruh cabang dari Supabase dengan smart incremental cache (hemat egress 95%+)
    if (isSupabaseConfigured) {
      try {
        const metaRows = await loadAllBranchMetaFromSupabase()
        if (metaRows && metaRows.length > 0) {
          const currentBranchCodesInDb = new Set((db?.units || []).map((u: any) => (u.branch || '').toUpperCase()))
          const branchesToFetch: string[] = []

          for (const meta of metaRows) {
            const bCode = (meta.branch_code || '').toUpperCase()
            if (bCode === 'HO') continue
            const existingSummary = suBranchSummaries.find((s) => (s.branchCode || '').toUpperCase() === bCode)
            const isKnownAndCurrent = existingSummary && existingSummary.lastModified === meta.updated_at && currentBranchCodesInDb.has(bCode)

            if (!isKnownAndCurrent) {
              branchesToFetch.push(bCode)
            }
          }

          // Kasus 1: Seluruh cabang sudah ada di memori dan tidak ada perubahan di cloud (0 byte data download!)
          if (branchesToFetch.length === 0 && suBranchSummaries.length > 0 && currentBranchCodesInDb.size > 0) {
            console.info(`[SU Monitoring] Seluruh ${metaRows.length} cabang sudah mutakhir di memori. Melewati download (hemat 15-30 MB egress).`)
            listeners.forEach((l) => {
              try { l() } catch { /* ignore */ }
            })
            return true
          }

          // Kasus 2: Hanya sebagian cabang yang berubah — unduh HANYA cabang tersebut secara presisi!
          if (branchesToFetch.length > 0 && branchesToFetch.length < metaRows.length && suBranchSummaries.length > 0 && currentBranchCodesInDb.size > 0) {
            console.info(`[SU Monitoring] Mengunduh pembaruan inkremental untuk ${branchesToFetch.length} cabang: ${branchesToFetch.join(', ')}`)
            for (const bCode of branchesToFetch) {
              await updateSingleBranchForSU(bCode)
            }
            try {
              safeStorage.setItem('serviceops:ho_summaries', JSON.stringify(suBranchSummaries))
            } catch {}
            listeners.forEach((l) => {
              try { l() } catch { /* ignore */ }
            })
            return true
          }
        }
      } catch (e) {
        console.warn('[SU Monitoring] Gagal memeriksa metadata cabang, melanjutkan ke full fetch:', e)
      }

      const allRows = await loadAllBranchDatabasesFromSupabase()
      if (allRows && allRows.length > 0) {
        const combinedUnits: any[] = []
        const combinedPlans: any[] = []
        const combinedCustomers: any[] = []
        const combinedMechanics: any[] = []
        const combinedPartRequirements: any[] = []
        const combinedExecutions: any[] = []
        const combinedPendingParts: any[] = []
        const summaries: any[] = []

        const seenCust = new Set<string>()
        const seenUnit = new Set<string>()
        const seenPlan = new Set<string>()
        const seenMech = new Set<string>()
        const seenPr = new Set<string>()
        const seenExec = new Set<string>()

        for (const row of allRows) {
          const bCode = row.branch_code
          const bData = row.data
          if (!bData || bCode === 'HO') continue

          const units = Array.isArray(bData.units) ? bData.units : []
          const plans = Array.isArray(bData.servicePlans) ? bData.servicePlans : []
          const customers = Array.isArray(bData.customers) ? bData.customers : []
          const mechanics = Array.isArray(bData.mechanics) ? bData.mechanics : []
          const partReqs = Array.isArray(bData.partRequirements) ? bData.partRequirements : []
          const executions = Array.isArray(bData.serviceExecutions) ? bData.serviceExecutions : []
          const pendingParts = Array.isArray(bData.pendingParts) ? bData.pendingParts : []

          summaries.push({
            branchCode: bCode,
            totalUnits: units.length,
            totalPlans: plans.length,
            plansDone: plans.filter((p: any) => p.status === 'done').length,
            plansOverdue: plans.filter((p: any) => p.status !== 'done' && p.plannedDate && p.plannedDate < nowISO().slice(0, 10)).length,
            totalCustomers: customers.length,
            lastModified: row.last_sync || row.updated_at,
          })

          units.forEach((u: any) => {
            const uid = u.id || `${bCode}_${u.serial}`
            if (!seenUnit.has(uid)) {
              seenUnit.add(uid)
              combinedUnits.push({ ...u, id: uid, branch: bCode })
            }
          })
          plans.forEach((p: any) => {
            const pid = p.id || `${bCode}_p_${Math.random()}`
            if (!seenPlan.has(pid)) {
              seenPlan.add(pid)
              combinedPlans.push({ ...p, id: pid, branch: bCode })
            }
          })
          customers.forEach((c: any) => {
            const cid = c.id || `${bCode}_c_${c.name}`
            if (!seenCust.has(cid)) {
              seenCust.add(cid)
              combinedCustomers.push({ ...c, id: cid, branch: bCode })
            }
          })
          mechanics.forEach((m: any) => {
            const normName = (m.name || '').trim().toUpperCase()
            if (!normName) return
            const mechBranch = normalizeBranchCode(m.branch) || bCode
            const mechKey = `${mechBranch}_${normName}`
            if (!seenMech.has(mechKey)) {
              seenMech.add(mechKey)
              combinedMechanics.push({ ...m, id: m.id || `${bCode}_m_${normName}`, branch: mechBranch })
            }
          })
          partReqs.forEach((pr: any) => {
            const prid = pr.id || `${bCode}_pr_${Math.random()}`
            const pKey = `${pr.servicePlanId || ''}_${(pr.material || '').trim().toUpperCase()}`
            if (!seenPr.has(pKey) && !seenPr.has(prid)) {
              seenPr.add(pKey)
              seenPr.add(prid)
              combinedPartRequirements.push({ ...pr, id: prid })
            }
          })
          executions.forEach((ex: any) => {
            const exid = ex.id || `${bCode}_ex_${Math.random()}`
            if (!seenExec.has(exid)) {
              seenExec.add(exid)
              combinedExecutions.push({ ...ex, id: exid })
            }
          })
          pendingParts.forEach((pp: any) => {
            combinedPendingParts.push(pp)
          })
        }

        db = {
          version: 1,
          seededAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          // PIN tidak lagi ditanam di bundle: login diverifikasi server terhadap
          // branch_secrets. Field ini hanya penanda lokal yang tidak dipakai.
          editorPin: '',
          customers: combinedCustomers,
          units: combinedUnits,
          servicePlans: combinedPlans,
          mechanics: combinedMechanics,
          partRequirements: combinedPartRequirements,
          serviceMatrix: seedFresh().serviceMatrix,
          serviceExecutions: combinedExecutions,
          pendingParts: combinedPendingParts,
          materials: [],
        }
        suBranchSummaries = summaries
        try {
          safeStorage.setItem('serviceops:ho_summaries', JSON.stringify(suBranchSummaries))
          idbSet('serviceops:ho_summaries', suBranchSummaries).catch(() => {})
        } catch {}
        syncPlansWithUnitsAndCustomers(db)
        purgeDeletedFromDb(db)
        if (true) {
          try {
            safeStorage.setItem('serviceops:current_branch', 'HO')
            const serialized = JSON.stringify(db)
            safeLocalStorageSet(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
          } catch { /* ignore */ }
        }
        lastCloudSyncTimestamp = Date.now()
        listeners.forEach((l) => {
          try { l() } catch { /* ignore */ }
        })
        console.info(`[SU Monitoring] Berhasil mengagregasi ${suBranchSummaries.length} cabang dari cloud Supabase.`)
        return true
      }
    }
  } catch (err) {
    console.error('[SU Aggregation] Failed:', err)
  }
  return false
}

export async function refreshSUAggregatedData(): Promise<boolean> {
  const ok = await loadAggregatedBranchesForSU()
  if (ok) {
    notify(`✓ Data ${suBranchSummaries.length} cabang berhasil disinkronkan ke akun Super User!`)
  }
  return ok
}

/** Beralih ruang kerja cabang dan memuat database khusus cabang tersebut dari Supabase */
export async function switchBranchDatabase(branchCode: string): Promise<boolean> {
  const code = branchCode.trim().toUpperCase()
  const prevBranch = safeGetItem('serviceops:current_branch', 'PLB')

  // 1. Simpan kondisi DB cabang sebelumnya ke Supabase jika bukan HO dan user adalah editor
  if (isSupabaseConfigured && prevBranch !== 'HO' && isEditAllowed()) {
    await saveBranchDbToSupabase(prevBranch, db)
  }

  // 2. Jika tujuan adalah HO, langsung muat agregasi seluruh cabang!
  if (code === 'HO') {
    const ok = await loadAggregatedBranchesForSU()
    if (ok) {
      try {
        safeStorage.setItem('serviceops:current_branch', 'HO')
      } catch { /* ignore */ }
      return true
    }
  }

  // 2. Muat data cabang tujuan dari Supabase
  let loadedBranchDb: DB | null = null
  if (isSupabaseConfigured) {
    const remoteData = await loadBranchDbFromSupabase(code)
    if (remoteData && typeof remoteData === 'object' && Array.isArray(remoteData.units)) {
      loadedBranchDb = normalizeLoadedBranchDb(remoteData)
      if (remoteData._cloudUpdatedAt) {
        lastKnownCloudUpdatedAt = remoteData._cloudUpdatedAt
      }
    }
  }

  // 3. Fallback A: Cek apakah ada file disk khusus cabang tersebut
  if (!loadedBranchDb && typeof window !== 'undefined') {
    try {
      const diskRes = await fetch(`/api/load-db?branch=${encodeURIComponent(code)}`, { headers: await authHeaderAsync() })
      if (diskRes.ok) {
        const diskJson = await diskRes.json()
        if (diskJson && Array.isArray(diskJson.units)) {
          loadedBranchDb = diskJson as DB
        }
      }
    } catch { /* ignore */ }
  }

  // 4. Fallback B: Cek apakah ada di cache localStorage cabang tersebut
  if (!loadedBranchDb && true) {
    const localRaw = safeStorage.getItem(`serviceops:db:${code}`)
    if (localRaw) {
      try {
        loadedBranchDb = JSON.parse(localRaw)?.db
      } catch { /* ignore */ }
    }
  }

  // 5. Jika cabang baru belum memiliki data di cloud, inisialisasi ruang kerja bersih
  if (!loadedBranchDb) {
    loadedBranchDb = {
      version: 1,
      seededAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      editorPin: '1993',
      customers: [],
      units: [],
      servicePlans: [],
      mechanics: [],
      partRequirements: [],
      serviceMatrix: seedFresh().serviceMatrix,
      serviceExecutions: [],
      pendingParts: [],
      materials: [],
    }
    if (isSupabaseConfigured && isEditAllowed()) {
      await saveBranchDbToSupabase(code, loadedBranchDb)
    }
  }

  // 6. Terapkan database cabang ke memori aktif dan cache lokal dengan isolasi cabang
  db = loadedBranchDb
  // Buang record yang sudah di-tombstone (dihapus user) — ID unik per record,
  // jadi tidak akan menghapus data sah milik cabang ini.
  purgeDeletedFromDb(db)
  if (!Array.isArray(db.serviceMatrix) || db.serviceMatrix.length === 0) {
    db.serviceMatrix = seedFresh().serviceMatrix
  }
  if (code !== 'HO') {
    sanitizeBranchDatabase(db, code)
  }
  // Backfill id baris matrix agar hapus/edit baris aman di cabang ini juga.
  ensureRentalMatrix(db)
  syncPlansWithUnitsAndCustomers(db)

  if (true) {
    try {
      safeStorage.setItem('serviceops:current_branch', code)
    } catch { /* ignore */ }

    // Bersihkan cache usang serviceops:db:* agar tidak memakan kuota 5MB browser
    try {
      for (let i = safeStorage.length - 1; i >= 0; i--) {
        const k = safeStorage.key(i)
        if (k && k.startsWith('serviceops:db:')) {
          safeStorage.removeItem(k)
        }
      }
    } catch { /* ignore */ }

    const serialized = JSON.stringify(db)
    safeLocalStorageSet(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
  }

  // 6. Notifikasi semua komponen UI agar langsung me-render data cabang baru
  listeners.forEach((l) => {
    try { l() } catch { /* ignore */ }
  })

  return true
}

const listeners = new Set<() => void>()

// Real-time broadcast channel for multi-tab / multi-window sync
let syncChannel: BroadcastChannel | null = null
if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  try {
    syncChannel = new BroadcastChannel('serviceops_db_sync')
    syncChannel.onmessage = (msg) => {
      if (msg.data?.type === 'SYNC_DB') {
        db = load()
        listeners.forEach((l) => {
          try {
            l()
          } catch { /* ignore */ }
        })
      }
    }
  } catch { /* non-fatal */ }

  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      db = load()
      listeners.forEach((l) => {
        try {
          l()
        } catch { /* ignore */ }
      })
    }
  })
}

function persist(immediate = false, options?: { forceOverwrite?: boolean; skipCloud?: boolean }) {
  // Catat timestamp mutasi lokal SEBELUM snapshot, agar pull cloud tahu
  // bahwa ada perubahan lokal yang belum ter-persist ke cloud.
  if (!options?.skipCloud) {
    lastLocalMutationAt = Date.now()
  }
  // PENTING: Buat referensi object baru (immutable clone) agar useSyncExternalStore
  // mendeteksi snapshot berubah (Object.is(prevSnapshot, newSnapshot) === false)
  // sehingga seluruh komponen React merender ulang secara REAL-TIME tanpa perlu refresh!
  db = {
    ...db,
    updatedAt: new Date().toISOString(),
    customers: [...db.customers],
    units: [...db.units],
    servicePlans: [...db.servicePlans],
    partRequirements: [...db.partRequirements],
    pendingParts: [...(db.pendingParts || [])],
    materials: [...db.materials],
    mechanics: [...db.mechanics],
    serviceMatrix: [...db.serviceMatrix],
    serviceExecutions: [...(db.serviceExecutions || [])],
    sourcingProjects: Array.isArray(db.sourcingProjects) ? [...db.sourcingProjects] : [],
    stockPplb: db.stockPplb ? { ...db.stockPplb } : {},
  }

  if (true) {
    try {
      const serialized = JSON.stringify(db)
      safeLocalStorageSet(KEY, JSON.stringify({ db, crc: fnv1a(serialized) }))
      safeStorage.removeItem(EMERGENCY_SNAPSHOT_KEY)
      idbSet(EMERGENCY_SNAPSHOT_KEY, {
        timestamp: new Date().toISOString(),
        db,
      }).catch(() => {})
      idbSet(KEY, db).catch(() => {})
    } catch (err) {
      console.error('Failed to save to localStorage:', err)
    }
  }

  // Simpan otomatis ke disk fisik (data/db.json)
  scheduleDiskSync(db, immediate, options)

  // Notifikasi real-time ke tab lain
  if (syncChannel) {
    try {
      syncChannel.postMessage({ type: 'SYNC_DB', timestamp: Date.now() })
    } catch { /* non-fatal */ }
  }

  // Notifikasi semua listener di tab saat ini
  listeners.forEach((l) => {
    try {
      l()
    } catch (e) {
      console.error('Error executing DB listener:', e)
    }
  })
}

export function getDB(): DB {
  return db
}

export function subscribeDB(cb: () => void): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

// ---------------------------------------------------------------- Relational Cascading Helpers

/**
 * Sinkronisasi relasional otomatis saat data Customer disimpan / diperbarui.
 * Merambatkan nama customer, lokasi, zona, dan cabang ke unit-unit dan plan servis terkait.
 */
function cascadeUpdateFromCustomer(cust: Customer): void {
  if (!cust || !cust.id) return
  const custId = cust.id
  const custName = (cust.name || '').trim().toUpperCase()

  // 1. Sinkronkan ke seluruh Unit milik customer ini
  const custUnitIds = new Set<string>()
  for (const u of db.units) {
    if (u.customerId === custId) {
      custUnitIds.add(u.id)
      if (cust.branch && (!u.branch || u.branch === 'PLB')) {
        u.branch = cust.branch
      }
      if (cust.location && (!u.location || u.location.toLowerCase() === 'palembang')) {
        u.location = cust.location
        u.areaZone = cust.areaZone || u.areaZone
      }
    }
  }

  // 2. Sinkronkan ke seluruh ServicePlan yang tertaut pada unit atau nama customer ini
  for (const p of db.servicePlans) {
    const isLinkedByUnit = p.unitId ? custUnitIds.has(p.unitId) : false
    const isLinkedByName = p.customerName && custName && p.customerName.trim().toUpperCase() === custName

    if (isLinkedByUnit || isLinkedByName) {
      if (custName && p.customerName !== custName) {
        p.customerName = custName
      }
      if (cust.branch && (!p.branch || p.branch === 'PLB')) {
        p.branch = cust.branch
      }
      if (cust.location && (!p.location || p.location.toLowerCase() === 'palembang')) {
        p.location = cust.location
        p.areaZone = cust.areaZone || p.areaZone
      }
      p.updatedAt = nowISO()
    }
  }
}

/**
 * Sinkronisasi relasional otomatis saat data Unit disimpan / diperbarui.
 * Menjamin productFamily selalu terisi dan merambatkan model, serial, lokasi, customerName,
 * serta cabang ke seluruh ServicePlan yang memiliki unitId sama.
 */
/**
 * Sinkronisasi relasional otomatis saat Unit diperbarui:
 * Mengalirkan model, serial, nama customer, lokasi, zona, product family, target HM (hmInterval),
 * serta kebutuhan suku cadang ke seluruh ServicePlan yang memiliki unitId sama.
 */
function cascadeUpdateFromUnit(unit: Unit, forceResync?: boolean): void {
  if (!unit || !unit.id) return

  const cust = unit.customerId ? db.customers.find((c) => c.id === unit.customerId) : undefined
  const custName = cust?.name || ''
  const inferredFam = inferProductFamily(unit.model, unit.serial, custName)

  // Pastikan productFamily selalu sinkron jika kosong atau jika ada ketidaksesuaian struktural dengan model
  if (!unit.productFamily || !unit.productFamily.trim()) {
    unit.productFamily = inferredFam
  } else if (inferredFam && inferredFam !== 'Rental Fleet' && unit.productFamily !== inferredFam) {
    const upperModel = (unit.model || '').toUpperCase()
    const isForklift = upperModel.includes('FD') || upperModel.includes('FB') || upperModel.includes('FORKLIFT') || upperModel.includes('FH')
    const isKubota = upperModel.includes('MX') || upperModel.includes('MU') || upperModel.includes('M95') || upperModel.includes('M85') || upperModel.includes('B24') || upperModel.includes('L32') || upperModel.includes('L40') || upperModel.includes('DC')
    const isGenset = upperModel.includes('WPG') || upperModel.includes('EGS') || upperModel.includes('WS') || upperModel.includes('KG')
    if ((isForklift && unit.productFamily !== 'Komatsu Forklift') ||
        (isKubota && unit.productFamily !== 'Kubota') ||
        (isGenset && !unit.productFamily.includes('Genset'))) {
      unit.productFamily = inferredFam
    }
  }

  let modelOrFamilyChanged = Boolean(forceResync)

  for (const p of db.servicePlans) {
    if (p.unitId === unit.id) {
      if (unit.model && p.unitModel !== unit.model) {
        p.unitModel = unit.model
        modelOrFamilyChanged = true
      }
      if (unit.serial && p.serial !== unit.serial) {
        p.serial = unit.serial
      }
      if (custName && p.customerName !== custName) {
        p.customerName = custName
      }
      if (unit.location) {
        p.location = unit.location
      }
      if (unit.areaZone) {
        p.areaZone = unit.areaZone
      }
      if (unit.branch) {
        p.branch = unit.branch
      }
      if (unit.deliveryDate && standardJobKey(p.job) === 'FGC' && p.status !== 'done') {
        p.baseDate = unit.deliveryDate
        p.plannedDate = unit.deliveryDate
      }
      p.updatedAt = nowISO()
    }
  }

  // Hitung ulang target HM (hmInterval) & basisLabel untuk seluruh plan terbuka (belum selesai)
  for (const p of db.servicePlans) {
    if (p.unitId === unit.id && p.status !== 'done') {
      const key = standardJobKey(p.job)
      if (key === 'FGC') {
        p.hmInterval = undefined
        p.basisLabel = 'FGC Plan'
      } else {
        const hmInfo = resolveMatrixHmInterval(db, p, unit)
        if (hmInfo.interval > 0) {
          if (p.hmInterval !== hmInfo.interval) {
            modelOrFamilyChanged = true
          }
          p.hmInterval = hmInfo.interval
          p.basisLabel = p.basis === 'hm' ? hmInfo.jobLabel : `${p.job} Plan`
        }
      }
    }
  }

  // Sinkronisasi part requirements
  if (db.partRequirements) {
    const openPlans = db.servicePlans.filter((p) => p.unitId === unit.id && p.status !== 'done')
    const openPlanIds = new Set(openPlans.map((p) => p.id))

    // Jika model/family/target HM berubah, bersihkan part lama milik plan terbuka agar part usang dari model sebelumnya hilang
    if (modelOrFamilyChanged) {
      db.partRequirements = db.partRequirements.filter((r) => !r.servicePlanId || !openPlanIds.has(r.servicePlanId))
    }

    const existingPartPlanIds = new Set(
      db.partRequirements.filter((r) => r.servicePlanId).map((r) => r.servicePlanId!)
    )

    for (const p of openPlans) {
      if (standardJobKey(p.job) === 'FGC') continue
      if (!existingPartPlanIds.has(p.id)) {
        const parts = getMatrixPartsForPlan(db, p, unit)
        if (parts.length > 0) {
          p.partStatus = 'not-ready'
          p.partReady = false
          for (const pr of parts) {
            db.partRequirements.push({
              id: newId(),
              servicePlanId: p.id,
              requiredDate: p.plannedDate,
              material: pr.material,
              description: pr.description,
              qty: pr.qty,
              uom: pr.uom || 'PC',
              support: pr.support,
              interval: p.job,
              note: pr.remarks,
            })
          }
        } else {
          p.partStatus = 'ready'
          p.partReady = true
        }
      }
    }
  }

  // Jika unit berbasis HM dan model berubah, gulung ulang jadwal rantai tanggal
  if (unit.serviceBasis === 'hm' && modelOrFamilyChanged) {
    cascadePlanChainDetailed(db, new Set([unit.id]))
  }
}

/**
 * Sinkronisasi relasional otomatis saat Plan Service disimpan / diperbarui.
 * Jika tanggal rencana (plannedDate) berubah, sinkronkan requiredDate seluruh part-nya.
 */
function cascadeUpdateFromPlan(plan: ServicePlan): void {
  if (!plan || !plan.id || !plan.plannedDate) return
  if (!db.partRequirements) return
  for (const pr of db.partRequirements) {
    if (pr.servicePlanId === plan.id && pr.requiredDate !== plan.plannedDate) {
      pr.requiredDate = plan.plannedDate
    }
  }
}

/**
 * Pembersihan relasi otomatis saat data dihapus (Cascade Delete & Cleanup).
 * Mencegah adanya ghost plans, orphaned part requirements, atau UUID mekanik mati.
 */
function cascadeDeleteRelational(table: Table, idSet: Set<ID>): void {
  if (idSet.size === 0) return

  if (table === 'units') {
    // 1. Hapus service plans yang tertaut ke unit-unit yang dihapus
    const removedPlanIds = new Set<string>()
    db.servicePlans = db.servicePlans.filter((p) => {
      if (p.unitId && idSet.has(p.unitId)) {
        removedPlanIds.add(p.id)
        sessionDeletedIds.add(p.id)
        return false
      }
      return true
    })

    // 2. Hapus part requirements dan service executions milik plan yang dihapus
    if (removedPlanIds.size > 0) {
      if (db.partRequirements) {
        db.partRequirements = db.partRequirements.filter((pr) => {
          if (removedPlanIds.has(pr.servicePlanId)) {
            if (pr.id) sessionDeletedIds.add(pr.id)
            return false
          }
          return true
        })
      }
      if (db.serviceExecutions) {
        db.serviceExecutions = db.serviceExecutions.filter((se) => {
          if (removedPlanIds.has(se.servicePlanId)) {
            if (se.id) sessionDeletedIds.add(se.id)
            return false
          }
          return true
        })
      }
    }
  } else if (table === 'servicePlans') {
    // Hapus part requirements dan service executions milik plan yang dihapus
    if (db.partRequirements) {
      db.partRequirements = db.partRequirements.filter((pr) => {
        if (idSet.has(pr.servicePlanId)) {
          if (pr.id) sessionDeletedIds.add(pr.id)
          return false
        }
        return true
      })
    }
    if (db.serviceExecutions) {
      db.serviceExecutions = db.serviceExecutions.filter((se) => {
        if (idSet.has(se.servicePlanId)) {
          if (se.id) sessionDeletedIds.add(se.id)
          return false
        }
        return true
      })
    }
  } else if (table === 'mechanics') {
    // Bersihkan referensi ID mekanik dari seluruh plan servis
    for (const p of db.servicePlans) {
      let changed = false
      if (p.mechanicId && idSet.has(p.mechanicId)) {
        p.mechanicId = undefined
        changed = true
      }
      if (p.mechanicIds && p.mechanicIds.some((id) => idSet.has(id))) {
        p.mechanicIds = p.mechanicIds.filter((id) => !idSet.has(id))
        p.mechanicId = p.mechanicIds.length > 0 ? p.mechanicIds[0] : undefined
        changed = true
      }
      if (changed) {
        p.updatedAt = nowISO()
      }
    }
  } else if (table === 'customers') {
    // Lepaskan tautan customer pada unit terkait agar tidak broken reference
    for (const u of db.units) {
      if (u.customerId && idSet.has(u.customerId)) {
        u.customerId = ''
      }
    }
  }
}

/**
 * Memeriksa dan memperbaiki ketidakcocokan antara model unit dan productFamily,
 * serta memastikan rencana servis dan suku cadangnya tersinkronisasi sempurna.
 */
export function healMismatchedUnitFamilies(d: DB = db): boolean {
  if (!d.units || !Array.isArray(d.units)) return false
  let changed = false
  for (const u of d.units) {
    const cust = u.customerId ? d.customers.find((c) => c.id === u.customerId) : undefined
    const inferred = inferProductFamily(u.model, u.serial, cust?.name)
    if (!u.productFamily || !u.productFamily.trim()) {
      u.productFamily = inferred
      changed = true
      cascadeUpdateFromUnit(u, true)
    } else if (inferred && inferred !== 'Rental Fleet' && u.productFamily !== inferred) {
      const upperModel = (u.model || '').toUpperCase()
      const isForklift = upperModel.includes('FD') || upperModel.includes('FB') || upperModel.includes('FORKLIFT') || upperModel.includes('FH')
      const isKubota = upperModel.includes('MX') || upperModel.includes('MU') || upperModel.includes('M95') || upperModel.includes('M85') || upperModel.includes('B24') || upperModel.includes('L32') || upperModel.includes('L40') || upperModel.includes('DC')
      const isGenset = upperModel.includes('WPG') || upperModel.includes('EGS') || upperModel.includes('WS') || upperModel.includes('KG')
      if ((isForklift && u.productFamily !== 'Komatsu Forklift') ||
          (isKubota && u.productFamily !== 'Kubota') ||
          (isGenset && !u.productFamily.includes('Genset'))) {
        u.productFamily = inferred
        changed = true
        cascadeUpdateFromUnit(u, true)
      }
    }
  }
  return changed
}

/**
 * Membersihkan spare part yang terlanjur ter-auto-fill untuk pekerjaan non-periodik
 * (Call service, FGC, Trouble Warranty) seperti pada unit SN 61042.
 */
export function cleanInvalidNonPeriodicParts(d: DB = db): boolean {
  if (!d.servicePlans || !Array.isArray(d.servicePlans)) return false
  let changed = false

  const targetPlanIds = new Set<string>()
  for (const p of d.servicePlans) {
    const j = (p.job || '').toUpperCase().trim()
    const isExcluded =
      j.includes('FGC') ||
      j.includes('FIRST GENERAL CHECK') ||
      j.includes('CALL') ||
      j.includes('PANGGILAN') ||
      j.includes('TROUBLE') ||
      j.includes('CLAIM') ||
      (j.includes('WARRANTY') && !j.includes('PS'))

    if (p.id === '05cd45d6-0ad7-4a60-8fce-07a0bc1e506b' || (p.serial === '61042' && isExcluded)) {
      targetPlanIds.add(p.id)
    }
  }

  if (d.partRequirements && Array.isArray(d.partRequirements) && targetPlanIds.size > 0) {
    const beforeLen = d.partRequirements.length
    d.partRequirements = d.partRequirements.filter((r) => !r.servicePlanId || !targetPlanIds.has(r.servicePlanId))
    if (d.partRequirements.length !== beforeLen) {
      changed = true
      for (const p of d.servicePlans) {
        if (targetPlanIds.has(p.id)) {
          p.partStatus = 'ready'
          p.partReady = true
        }
      }
    }
  }

  return changed
}

// Auto-heal on startup jika ada unit yang model dan family-nya tidak sinkron atau ada part non-periodik yang keliru
try {
  const h1 = healMismatchedUnitFamilies(db)
  const h2 = cleanInvalidNonPeriodicParts(db)
  if (h1 || h2) {
    persist(true)
  }
} catch {
  /* non-fatal */
}

// ---------------------------------------------------------------- mutations

export function upsert<T extends { id: ID }>(table: Table, item: T): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah data. Silakan login sebagai Editor.', 'err')
    return
  }
  if (!(item as any).updatedAt) {
    (item as any).updatedAt = nowISO()
  }
  markMutatedIds([item.id])

  // Pre-process item agar data valid sebelum masuk array
  if (table === 'units') {
    const u = item as unknown as Unit
    if (!u.productFamily || !u.productFamily.trim()) {
      u.productFamily = inferProductFamily(u.model, u.serial)
    }
  }

  const arr = [...(db[table] as unknown as T[])]
  const i = arr.findIndex((x) => x.id === item.id)
  const prevUnit = table === 'units' && i >= 0 ? { ...(arr[i] as unknown as Unit) } : undefined
  // Simpan kondisi SEBELUM ditimpa — dipakai tombol "Batal" agar bisa mengembalikan
  // plan yang diedit sekaligus plan pengikutnya, persis seperti semula.
  const prevPlan = table === 'servicePlans' && i >= 0
    ? { ...(arr[i] as unknown as ServicePlan) }
    : undefined
  if (i >= 0) arr[i] = item
  else arr.push(item)
  ;(db as unknown as Record<string, unknown>)[table] = arr

  // Relational Cascading
  if (table === 'customers') cascadeUpdateFromCustomer(item as unknown as Customer)
  if (table === 'units') {
    const u = item as unknown as Unit
    const modelOrFamilyChanged = prevUnit
      ? prevUnit.model !== u.model || prevUnit.productFamily !== u.productFamily
      : false
    cascadeUpdateFromUnit(u, modelOrFamilyChanged)
    ensureFullChainForUnit(item.id)
  }
  if (table === 'servicePlans') {
    const saved = item as unknown as ServicePlan
    coercePlanBasis(saved)
    cascadeUpdateFromPlan(saved)
    // Auto-generate kebutuhan part dari matrix jika belum ada dan pekerjaan memerlukan part
    if (saved.unitId && standardJobKey(saved.job) !== 'FGC') {
      const hasParts = (db.partRequirements || []).some((r) => r.servicePlanId === saved.id)
      if (!hasParts) {
        const u = db.units.find((x) => x.id === saved.unitId)
        const parts = getMatrixPartsForPlan(db, saved, u)
        if (parts.length > 0) {
          if (!db.partRequirements) db.partRequirements = []
          for (const pr of parts) {
            db.partRequirements.push({
              id: newId(),
              servicePlanId: saved.id,
              requiredDate: saved.plannedDate,
              material: pr.material,
              description: pr.description,
              qty: pr.qty,
              uom: pr.uom || 'PC',
              support: pr.support,
              interval: saved.job,
              note: pr.remarks,
            })
          }
          saved.partStatus = 'not-ready'
          saved.partReady = false
        } else if (!saved.partStatus) {
          saved.partStatus = 'ready'
          saved.partReady = true
        }
      }
    }
    if (saved.unitId) {
      const u = db.units.find((x) => x.id === saved.unitId)
      if (u && isRentalUnit(db, u)) {
        ensureRentalYearOfPlans(db, u)
      }
      applyCascadeWithFeedback(new Set([saved.unitId]), saved.id, prevPlan)
    }
  }
  if (table === 'units') coerceUnitBasis(item as unknown as Unit)

  // Otomatis alokasi ulang stok fisik PPLB secara FIFO jika unit atau plan servis baru/diedit
  if (table === 'units' || table === 'servicePlans') {
    if (db.stockPplb && Object.keys(db.stockPplb).length > 0) {
      reallocatePplbStockToAllPlans(db)
    }
  }

  persist()
  pushDeltaMutation({
    table,
    op: 'upsert',
    item,
  }).catch(() => {})
}

/**
 * Jalankan cascade untuk unit-unit terdampak, lalu beri tahu user plan mana yang bergeser
 * beserta tombol "Batal" (undo). Dipakai jalur simpan plan dari UI.
 */
function applyCascadeWithFeedback(
  unitIds: Set<ID>,
  anchorPlanId?: ID,
  prevPlan?: ServicePlan,
): void {
  // Snapshot SEMUA plan unit terdampak sebelum cascade (termasuk baseDate, karena cascade
  // juga mengubahnya). Plan anchor sudah ditimpa di upsert → nilai aslinya dari prevPlan.
  const before = new Map<ID, { plannedDate?: string; baseDate?: string }>()
  for (const p of db.servicePlans) {
    if (p.unitId && unitIds.has(p.unitId)) before.set(p.id, { plannedDate: p.plannedDate, baseDate: p.baseDate })
  }
  if (prevPlan && anchorPlanId) {
    before.set(anchorPlanId, { plannedDate: prevPlan.plannedDate, baseDate: prevPlan.baseDate })
  }

  const { moved } = cascadePlanChainDetailed(db, unitIds, anchorPlanId)
  if (moved.length === 0) return

  for (const m of moved) {
    markMutatedIds([m.planId])
  }

  lastCascadeUndo = before
  const jobs = moved.map((m) => m.job).join(', ')
  notify(
    `Plan berikutnya ikut menyesuaikan: ${jobs} (${moved.length} plan)`,
    'ok',
    { label: 'Batal', onClick: () => { undoLastCascade() } },
  )
}

/** Snapshot hasil cascade terakhir — dipakai untuk memulihkan bila user keliru. */
let lastCascadeUndo: Map<ID, { plannedDate?: string; baseDate?: string }> | null = null

/**
 * Kembalikan plan ke kondisi sebelum cascade terakhir — termasuk plan yang tadi diedit,
 * supaya rantai tidak tertinggal dalam keadaan pincang. Mengembalikan jumlah plan yang dipulihkan.
 */
export function undoLastCascade(): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah data. Silakan login sebagai Editor.', 'err')
    return 0
  }
  if (!lastCascadeUndo || lastCascadeUndo.size === 0) return 0
  let restored = 0
  for (const p of db.servicePlans) {
    const prev = lastCascadeUndo.get(p.id)
    if (!prev) continue
    if (prev.plannedDate !== undefined && p.plannedDate !== prev.plannedDate) {
      p.plannedDate = prev.plannedDate
      restored++
    }
    if (prev.baseDate !== undefined && p.baseDate !== prev.baseDate) {
      p.baseDate = prev.baseDate
    }
  }
  lastCascadeUndo = null
  if (restored > 0) persist()
  return restored
}

/** Perbarui atau tambahkan banyak data sekaligus (bulk upsert) dengan satu kali persist */
export function upsertMany<T extends { id: ID }>(table: Table, items: T[]): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah data. Silakan login sebagai Editor.', 'err')
    return
  }
  if (!items || items.length === 0) return
  for (const it of items) {
    if (!(it as any).updatedAt) {
      (it as any).updatedAt = nowISO()
    }
  }
  markMutatedIds(items.map((it) => it.id))

  const itemMap = new Map(items.map((it) => [it.id, it]))
  const arr = [...(db[table] as unknown as T[])]
  for (let i = 0; i < arr.length; i++) {
    if (itemMap.has(arr[i].id)) {
      arr[i] = itemMap.get(arr[i].id)!
      itemMap.delete(arr[i].id)
    }
  }
  for (const remaining of itemMap.values()) {
    arr.push(remaining)
  }
  ;(db as unknown as Record<string, unknown>)[table] = arr

  // Bulk Relational Cascading
  if (table === 'customers' && items.length > 0) {
    for (const it of items) cascadeUpdateFromCustomer(it as unknown as Customer)
  }
  if (table === 'units' && items.length > 0) {
    for (const it of items) {
      const u = it as unknown as Unit
      coerceUnitBasis(u)
      if (!u.productFamily || !u.productFamily.trim()) {
        u.productFamily = inferProductFamily(u.model, u.serial)
      }
      cascadeUpdateFromUnit(u)
    }
  }
  if (table === 'servicePlans' && items.length > 0) {
    for (const it of items) {
      const p = it as unknown as ServicePlan
      coercePlanBasis(p)
      cascadeUpdateFromPlan(p)
    }
  }

  // Bulk unit: satu pass untuk semua unit yang tersimpan (bukan N pass) agar tetap cepat.
  // Unit rental dapat generator ritme bulanan (12 pekerjaan/tahun) alih-alih rantai FGC→PS3.
  if (table === 'units' && items.length > 0) {
    const rentalUnits: Unit[] = []
    const normalIds = new Set<string>()
    for (const it of items) {
      const u = it as unknown as Unit
      if (isRentalUnit(db, u)) rentalUnits.push(u)
      else normalIds.add(u.id)
    }
    if (normalIds.size > 0) ensureFullChain(db, undefined, normalIds)
    for (const u of rentalUnits) ensureRentalYearOfPlans(db, u)
  }
  // Bulk plan (mis. "Kesepakatan"/referensi massal): selaraskan rantai tiap unit terdampak
  // dalam SATU pass, bukan satu pass per plan.
  if (table === 'servicePlans' && items.length > 0) {
    const unitIds = new Set<string>()
    for (const it of items) {
      const uid = (it as unknown as ServicePlan).unitId
      if (uid) unitIds.add(uid)
    }
    if (unitIds.size > 0) {
      for (const uid of unitIds) {
        const u = db.units.find((x) => x.id === uid)
        if (u && isRentalUnit(db, u)) {
          ensureRentalYearOfPlans(db, u)
        }
      }
      cascadePlanChain(db, unitIds)
    }
  }

  // Otomatis alokasi ulang stok fisik PPLB secara FIFO jika unit atau plan servis diubah massal
  if (table === 'units' || table === 'servicePlans') {
    if (db.stockPplb && Object.keys(db.stockPplb).length > 0) {
      reallocatePplbStockToAllPlans(db)
    }
  }

  persist()
  pushDeltaMutation({
    table,
    op: 'upsertMany',
    items,
  }).catch(() => {})
}

export interface UpdateUnitsBasisOptions {
  hoursPerDay?: number
  daysPerWeek?: number
  autoCalibrateHm?: boolean
  perFamilyMap?: Record<string, { hoursPerDay: number; daysPerWeek: number }>
}

/** Memperbarui basis perhitungan servis unit secara massal (Multi-Edit Basis Service: Waktu, HM, Manual) */
export function updateUnitsServiceBasis(
  unitIds: string[],
  basis: PlanBasis,
  updateFuturePlans: boolean = true,
  options?: UpdateUnitsBasisOptions,
): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah data. Silakan login sebagai Editor.', 'err')
    return
  }
  if (!unitIds || unitIds.length === 0) return
  const set = new Set(unitIds)
  const targets = db.units.filter((u) => set.has(u.id))
  for (const u of targets) {
    u.serviceBasis = basis
    if (options?.autoCalibrateHm !== undefined) {
      u.autoCalibrateHm = options.autoCalibrateHm
    }
    const fam = u.productFamily || inferProductFamily(u.model, u.serial)
    const famProfile = options?.perFamilyMap?.[fam]
    if (famProfile) {
      if (famProfile.hoursPerDay > 0) u.hoursPerDay = famProfile.hoursPerDay
      if (famProfile.daysPerWeek > 0) u.daysPerWeek = famProfile.daysPerWeek
    } else {
      if (options?.hoursPerDay !== undefined && options.hoursPerDay > 0) {
        u.hoursPerDay = options.hoursPerDay
      }
      if (options?.daysPerWeek !== undefined && options.daysPerWeek > 0) {
        u.daysPerWeek = options.daysPerWeek
      }
    }
  }
  upsertMany('units', targets)

  if (updateFuturePlans) {
    const plans = getUnitFuturePlanTargets(set)
    const unitMap = new Map(targets.map((u) => [u.id, u]))
    for (const p of plans) {
      p.basis = basis
      if (options?.autoCalibrateHm !== undefined) {
        p.autoCalibrateHm = options.autoCalibrateHm
      }
      const u = p.unitId ? unitMap.get(p.unitId) || db.units.find((unit) => unit.id === p.unitId) : undefined
      if (u) {
        if (u.hoursPerDay && u.hoursPerDay > 0) p.hoursPerDay = u.hoursPerDay
        if (u.daysPerWeek && u.daysPerWeek > 0) p.daysPerWeek = u.daysPerWeek
      }
      const key = standardJobKey(p.job)
      if (key === 'FGC') {
        p.hmInterval = undefined
        p.basisLabel = 'FGC Plan'
      } else {
        const matrix = resolveMatrixHmInterval(db, p, u)
        if (matrix.interval > 0) {
          p.hmInterval = matrix.interval
          p.basisLabel = basis === 'hm' ? matrix.jobLabel : `${p.job} Plan`
        }
      }
    }
    upsertMany('servicePlans', plans)

    // Cascade plan chain detailed to accurately roll dates from delivery / chained previous jobs
    cascadePlanChainDetailed(db, set)

    // Synchronize part requirement dates with newly calculated plan dates
    const planIds = new Set(plans.map((p) => p.id))
    const partsToSync = (db.partRequirements || []).filter((r) => r.servicePlanId && planIds.has(r.servicePlanId))
    let partsChanged = false
    for (const r of partsToSync) {
      const parentPlan = db.servicePlans.find((p) => p.id === r.servicePlanId)
      if (parentPlan && parentPlan.plannedDate && r.requiredDate !== parentPlan.plannedDate) {
        r.requiredDate = parentPlan.plannedDate
        partsChanged = true
      }
    }
    if (partsChanged) {
      upsertMany('partRequirements', partsToSync)
    }
  }
}

/**
 * Rencana mendatang (belum selesai & belum dikunci manual) milik unit-unit tertentu —
 * dipakai saat setelan basis/laju HM unit diubah, agar jadwalnya ikut menyesuaikan.
 */
function getUnitFuturePlanTargets(unitIds: Set<ID>): ServicePlan[] {
  return db.servicePlans.filter(
    (p) => p.unitId && unitIds.has(p.unitId) && p.status === 'planned' && !p.plannedDateManual,
  )
}

/**
 * Terapkan basis perhitungan unit ke rencana mendatangnya. Rencana yang belum punya
 * target HM sendiri mengambil target dari matriks servis (PS1/PS2/PS3) bila tersedia.
 */
export function updateUnitFuturePlans(plans: ServicePlan[], basis: PlanBasis): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah data. Silakan login sebagai Editor.', 'err')
    return
  }
  if (plans.length === 0) return
  const updatedPlans: ServicePlan[] = []
  for (const p of plans) {
    p.basis = basis
    if (basis === 'hm' && !p.hmInterval) {
      const unit = p.unitId ? db.units.find((u) => u.id === p.unitId) : undefined
      const matrix = resolveMatrixHmInterval(db, p, unit)
      if (matrix.interval > 0) p.hmInterval = matrix.interval
    }
    if (!p.unitId) {
      updatedPlans.push(p)
      continue
    }
    const u = db.units.find((unit) => unit.id === p.unitId)
    if (u) {
      const newDate = computePlannedDate(p, u)
      if (newDate) p.plannedDate = newDate
    }
    updatedPlans.push(p)
  }
  upsertMany('servicePlans', updatedPlans)
}

export function insert<T>(table: Table, item: T): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menambah data. Silakan login sebagai Editor.', 'err')
    return
  }
  const arr = [...(db[table] as unknown as T[]), item]
  ;(db as unknown as Record<string, unknown>)[table] = arr
  persist()
}

export function remove(table: Table, id: ID): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus data. Silakan login sebagai Editor.', 'err')
    return
  }
  sessionDeletedIds.add(id)
  cascadeDeleteRelational(table, new Set([id]))
  const arr = (db[table] as unknown as { id: ID }[]).filter((x) => x.id !== id)
  ;(db as unknown as Record<string, unknown>)[table] = arr
  persist(true)
  pushDeltaMutation({
    table,
    op: 'delete',
    ids: [id],
  }).catch(() => {})
}

/** Hapus banyak data sekaligus (bulk delete) dengan satu kali persist */
export function removeMany(table: Table, ids: ID[]): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus data. Silakan login sebagai Editor.', 'err')
    return 0
  }
  if (!ids || ids.length === 0) return 0
  const idSet = new Set(ids)
  const linkedPartIds = table === 'servicePlans'
    ? (db.partRequirements || []).filter((item) => idSet.has(item.servicePlanId)).map((item) => item.id).filter(Boolean)
    : []
  const linkedExecutionIds = table === 'servicePlans'
    ? (db.serviceExecutions || []).filter((item) => idSet.has(item.servicePlanId)).map((item) => item.id).filter(Boolean)
    : []
  for (const id of ids) sessionDeletedIds.add(id)
  cascadeDeleteRelational(table, idSet)
  const prevLen = (db[table] as unknown as { id: ID }[]).length
  const arr = (db[table] as unknown as { id: ID }[]).filter((x) => !idSet.has(x.id))
  ;(db as unknown as Record<string, unknown>)[table] = arr
  persist(true)
  void (async () => {
    await pushDeltaMutation({ table, op: 'delete', ids })
    if (linkedPartIds.length > 0) {
      await pushDeltaMutation({ table: 'partRequirements', op: 'delete', ids: linkedPartIds })
    }
    if (linkedExecutionIds.length > 0) {
      await pushDeltaMutation({ table: 'serviceExecutions', op: 'delete', ids: linkedExecutionIds })
    }
  })().catch(() => {})
  return prevLen - arr.length
}

/** Hapus dari dua tabel sekaligus dalam satu persist atomik. */
export function removeFromTwoTables(tableA: Table, idsA: ID[], tableB: Table, idsB: ID[]): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus data. Silakan login sebagai Editor.', 'err')
    return
  }
  for (const id of idsA) sessionDeletedIds.add(id)
  for (const id of idsB) sessionDeletedIds.add(id)
  const setA = new Set(idsA)
  const setB = new Set(idsB)
  cascadeDeleteRelational(tableA, setA)
  cascadeDeleteRelational(tableB, setB)
  ;(db as unknown as Record<string, unknown>)[tableA] = (db[tableA] as unknown as { id: ID }[]).filter((x) => !setA.has(x.id))
  ;(db as unknown as Record<string, unknown>)[tableB] = (db[tableB] as unknown as { id: ID }[]).filter((x) => !setB.has(x.id))
  persist(true)
  pushDeltaMutation({
    table: tableA,
    op: 'delete',
    ids: idsA,
  }).catch(() => {})
  pushDeltaMutation({
    table: tableB,
    op: 'delete',
    ids: idsB,
  }).catch(() => {})
}

/** Bersihkan dan normalkan format nomor telepon ke standar lokal (awalan 08...) */
export function normalizePhoneNumber(phone?: string): string {
  if (!phone) return ''
  let cleaned = String(phone).replace(/\D/g, '')
  if (!cleaned) return ''
  if (cleaned.startsWith('00')) cleaned = cleaned.slice(2)
  if (cleaned.startsWith('620')) cleaned = '0' + cleaned.slice(3)
  else if (cleaned.startsWith('62')) cleaned = '0' + cleaned.slice(2)
  else if (cleaned.startsWith('8')) cleaned = '0' + cleaned
  return cleaned
}

export interface CustomerImportRow {
  name: string
  contact?: string
  phone?: string
  location?: string
  areaZone?: string
  branch?: string
}

/** Import massal data Customer dari Excel secara fleksibel */
export function bulkImportCustomers(
  items: CustomerImportRow[],
  targetBranch?: string,
): { added: number; updated: number } {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengimpor customer. Silakan login sebagai Editor.', 'err')
    return { added: 0, updated: 0 }
  }
  let added = 0
  let updated = 0
  const branch = targetBranch ? normalizeBranchCode(targetBranch) || targetBranch : undefined
  const custMap = new Map(db.customers.map((c) => [c.name.trim().toLowerCase(), c]))

  for (const it of items) {
    const name = (it.name || '').trim()
    if (!name) continue
    const key = name.toLowerCase()
    const existing = custMap.get(key)
    const cleanPhone = normalizePhoneNumber(it.phone)

    if (existing) {
      let modified = false
      if (it.contact && it.contact.trim() && it.contact.trim() !== existing.contact) {
        existing.contact = it.contact.trim()
        modified = true
      }
      if (cleanPhone && cleanPhone !== existing.phone) {
        existing.phone = cleanPhone
        modified = true
      }
      if (it.location && it.location.trim() && it.location.trim() !== existing.location) {
        existing.location = it.location.trim()
        modified = true
      }
      if (it.areaZone && it.areaZone.trim() && it.areaZone.trim() !== existing.areaZone) {
        existing.areaZone = it.areaZone.trim()
        modified = true
      }
      if (branch && (!existing.branch || existing.branch === 'PLB')) {
        existing.branch = branch
        modified = true
      }
      if (modified) updated++
    } else {
      const isPlb = (branch === 'PLB' || !branch)
      const newCust: Customer = {
        id: newId(),
        name,
        code: getCustomerCode(name),
        contact: it.contact?.trim() || (isPlb ? 'Rohim' : ''),
        phone: cleanPhone || (isPlb ? WA_ADMIN.display : ''),
        location: it.location?.trim() || '',
        areaZone: it.areaZone?.trim() || '',
        branch: branch || 'PLB',
        isManual: true,
        importedFrom: 'manual',
      }
      db.customers.push(newCust)
      custMap.set(key, newCust)
      added++
    }
  }

  persist()
  notify(`Import Customer selesai: ${added} customer baru, ${updated} diperbarui.`)
  return { added, updated }
}

export interface EmployeeImportRow {
  name: string
  role?: string
  phone?: string
  location?: string
  areaZone?: string
  branch?: string
}

/** Import massal data Karyawan / Mekanik dari Excel secara fleksibel */
export function bulkImportEmployees(
  items: EmployeeImportRow[],
  targetBranch?: string,
): { added: number; updated: number } {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengimpor karyawan. Silakan login sebagai Editor.', 'err')
    return { added: 0, updated: 0 }
  }
  let added = 0
  let updated = 0
  const branch = targetBranch ? normalizeBranchCode(targetBranch) || targetBranch : undefined
  const mechMap = new Map(db.mechanics.map((m) => [m.name.trim().toLowerCase(), m]))

  for (const it of items) {
    const name = (it.name || '').trim().toUpperCase()
    if (!name) continue
    const key = name.toLowerCase()
    const existing = mechMap.get(key)
    const cleanPhone = normalizePhoneNumber(it.phone)

    if (existing) {
      let modified = false
      if (it.role && it.role.trim() && it.role.trim().toUpperCase() !== (existing.role || '').toUpperCase()) {
        existing.role = it.role.trim().toUpperCase()
        existing.specialty = existing.role
        modified = true
      }
      if (cleanPhone && cleanPhone !== existing.phone) {
        existing.phone = cleanPhone
        modified = true
      }
      if (it.location && it.location.trim() && it.location.trim() !== existing.location) {
        existing.location = it.location.trim()
        modified = true
      }
      if (it.areaZone && it.areaZone.trim() && it.areaZone.trim() !== existing.areaZone) {
        existing.areaZone = it.areaZone.trim()
        modified = true
      }
      if (branch && !existing.branch) {
        existing.branch = branch
        modified = true
      }
      if (modified) updated++
    } else {
      const role = (it.role?.trim() || 'MEKANIK').toUpperCase()
      const newMech: Mechanic = {
        id: newId(),
        name,
        role,
        specialty: role,
        phone: cleanPhone || '',
        location: it.location?.trim() || (branch === 'PLB' ? 'Palembang' : branch || ''),
        areaZone: it.areaZone?.trim() || (branch === 'PLB' ? 'Palembang' : branch || ''),
        branch: branch || 'PLB',
        active: true,
      }
      db.mechanics.push(newMech)
      mechMap.set(key, newMech)
      added++
    }
  }

  persist()
  notify(`Import Karyawan selesai: ${added} karyawan baru, ${updated} diperbarui.`)
  return { added, updated }
}

/** Touch updatedAt on operational records. */
export function touch(id: ID, table: 'servicePlans'): void {
  if (!isEditAllowed()) return
  const arr = (db[table] as unknown as Array<{ id: ID; updatedAt: string }>).map((r) =>
    r.id === id ? { ...r, updatedAt: new Date().toISOString() } : r
  )
  ;(db as unknown as Record<string, unknown>)[table] = arr
  persist()
}

export function savePlanParts(
  planId: ID,
  partStatus: PartStatus,
  parts: Array<{ id?: ID; material: string; description: string; qty: number; uom?: string }>,
): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah kebutuhan part. Silakan login sebagai Editor.', 'err')
    return
  }
  // 1. Update status pada servicePlans
  db.servicePlans = db.servicePlans.map((p) =>
    p.id === planId
      ? {
          ...p,
          partStatus,
          partReady: partStatus === 'ready',
          updatedAt: new Date().toISOString(),
        }
      : p
  )

  // 2. Filter out part requirements lama untuk plan ini
  const remainingReqs = db.partRequirements.filter((r) => r.servicePlanId !== planId)

  // 3. Masukkan part requirements baru
  const plan = db.servicePlans.find((p) => p.id === planId)
  const reqDate = plan?.plannedDate || demoToday()
  const newReqs = parts
    .map((p) => ({
      id: p.id || newId(),
      servicePlanId: planId,
      requiredDate: reqDate,
      material: (p.material || '').trim(),
      description: (p.description || '').trim() || (p.material || '').trim(),
      qty: Math.max(1, Number(p.qty) || 1),
      uom: p.uom || 'PC',
    }))
    .filter((p) => p.material.length > 0)

  db.partRequirements = [...remainingReqs, ...newReqs]
  markMutatedIds([planId, ...newReqs.map((r) => r.id)])

  persist()
  pushDeltaMutation({
    table: 'servicePlans',
    op: 'savePlanParts',
    planId,
    parts,
    partStatus,
  }).catch(() => {})
}

/** Perbarui status pengerjaan plan (misal done / selesai) untuk banyak plan sekaligus — satu kali persist. */
export function updatePlansStatus(planIds: ID[], status: PlanStatus): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah status plan. Silakan login sebagai Editor.', 'err');
    return 0;
  }
  if (!planIds || planIds.length === 0) return 0;
  const idSet = new Set(planIds);
  const now = new Date().toISOString();
  let count = 0;
  db.servicePlans = db.servicePlans.map((p) => {
    if (idSet.has(p.id)) {
      count++;
      return {
        ...p,
        status,
        completionDate: status === 'done' ? (p.completionDate || now.slice(0, 10)) : p.completionDate,
        updatedAt: now,
      };
    }
    return p;
  });
  if (count > 0) {
    persist();
    pushDeltaMutation({
      table: 'servicePlans',
      op: 'upsertMany',
      items: db.servicePlans.filter((p) => idSet.has(p.id)),
    }).catch(() => {});
  }
  return count;
}

/** Perbarui status kesiapan part (partStatus) untuk banyak plan sekaligus — satu kali persist. */
export function updatePlansPartStatus(planIds: ID[], partStatus: PartStatus): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah status part. Silakan login sebagai Editor.', 'err')
    return 0
  }
  if (!planIds || planIds.length === 0) return 0
  const idSet = new Set(planIds)
  const now = new Date().toISOString()
  let count = 0
  db.servicePlans = db.servicePlans.map((p) => {
    if (idSet.has(p.id)) {
      count++
      return {
        ...p,
        partStatus,
        partReady: partStatus === 'ready',
        updatedAt: now,
      }
    }
    return p
  })
  if (count > 0) {
    persist()
    pushDeltaMutation({
      table: 'servicePlans',
      op: 'updatePlansPartStatus',
      planIds,
      partStatus,
    }).catch(() => {})
  }
  return count
}

/** Perbarui status kesiapan part (partStatus) berdasarkan pemetaan planId -> status target dalam 1 kali simpan. */
export function updatePlansPartStatusMap(planStatusMap: Record<string, PartStatus>): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah status part. Silakan login sebagai Editor.', 'err')
    return 0
  }
  const keys = Object.keys(planStatusMap)
  if (keys.length === 0) return 0
  const now = new Date().toISOString()
  let count = 0
  db.servicePlans = db.servicePlans.map((p) => {
    const targetStatus = planStatusMap[p.id]
    if (targetStatus && targetStatus !== p.partStatus) {
      count++
      return {
        ...p,
        partStatus: targetStatus,
        partReady: targetStatus === 'ready',
        updatedAt: now,
      }
    }
    return p
  })
  if (count > 0) {
    persist()
    pushDeltaMutation({
      table: 'servicePlans',
      op: 'updatePlansPartStatusMap',
      planStatusMap,
    }).catch(() => {})
  }
  return count
}

/**
 * Menyimpan data stok fisik gudang PPLB (hasil upload SAP Excel).
 * Data stok selalu digantikan secara menyeluruh (full replace / overwrite) tanpa di-merge,
 * karena setiap file upload mencerminkan snapshot stok aktual fisik terkini di gudang PPLB.
 */
export function saveStockPplb(
  stocks: Record<string, StockItem>,
  sourceFileName?: string
): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengunggah data stok gudang. Silakan login sebagai Editor.', 'err')
    return 0
  }
  const now = new Date().toISOString()
  let count = 0
  // Snapshot baru menggantikan seluruh data stok sebelumnya (full overwrite, tidak di-merge)
  const updated: Record<string, StockItem> = {}
  for (const [mat, item] of Object.entries(stocks)) {
    updated[mat] = {
      ...item,
      lastUpdated: now,
      sourceFile: sourceFileName || item.sourceFile || 'PartSer.XLSX',
    }
    count++
  }
  db.stockPplb = updated
  reallocatePplbStockToAllPlans(db)
  persist()
  return count
}

/** Mengambil seluruh data stok fisik PPLB yang tersimpan di sistem. */
export function getSourcingProjects(): any[] {
  return Array.isArray(db.sourcingProjects) ? db.sourcingProjects : []
}


export function saveDemandSimulations(simulations: any[]): boolean {
  db.demandSimulations = Array.isArray(simulations) ? simulations : []
  persist()
  pushDeltaMutation({
    table: 'demandSimulations' as any,
    op: 'saveDemandSimulations',
    items: db.demandSimulations,
  }).catch(() => {})
  return true
}

export function saveSourcingProjects(projects: any[]): boolean {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menyimpan proyek. Silakan login sebagai Editor.', 'err')
    return false
  }
  db.sourcingProjects = Array.isArray(projects) ? projects : []
  persist()
  pushDeltaMutation({
    table: 'sourcingProjects',
    op: 'saveSourcingProjects',
    items: db.sourcingProjects,
  }).catch(() => {})
  return true
}

export function getStockPplb(): Record<string, StockItem> {
  return db.stockPplb || {}
}

/** Replaces the complete incoming-transit snapshot without changing physical PLB stock. */
export function saveInTransitSnapshot(snapshot: InTransitSnapshot): boolean {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat memperbarui data In Transit. Silakan login sebagai Editor.', 'err')
    return false
  }
  db.inTransitSnapshot = {
    ...snapshot,
    records: snapshot.records.map((record) => ({
      ...record,
      deliveries: record.deliveries.map((delivery) => ({ ...delivery })),
    })),
  }
  persist()
  return true
}

/**
 * Menghapus SELURUH stok fisik gudang PPLB (db.stockPplb) — dipakai saat file
 * stok PLB dihapus di menu Sourcing -> Update Stock. Stok kosong dievaluasi ulang
 * sehingga seluruh plan servis / menu Spare Part ikut menghitung kosong.
 */
export function clearStockPplb(force: boolean = false): number {
  if (!force && !isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus data stok gudang. Silakan login sebagai Editor.', 'err')
    return 0
  }
  db.stockPplb = {}
  const changed = reallocatePplbStockToAllPlans(db)
  if (isEditAllowed() || force) {
    persist()
  }
  return changed
}

export interface BulkImportItem {
  serial: string
  model: string
  customerName: string
  customerContact?: string
  customerPhone?: string
  job?: string
  deliveryDate?: string
  warrantyStartDate?: string
  warrantyEndDate?: string
  planDate?: string
  sapPlanDate?: string
  completionDate?: string
  woStatus?: string
  location?: string
  hm?: number
  mechanicName?: string
  status?: PlanStatus
  partStatus?: PartStatus
  branch?: string // Cabang / Plant (e.g. PLB, BJM, SDP, TBT)
  skipMasterUnit?: boolean
  /** True for SAP monitoring uploads; missing PS dates must not trigger auto-scheduling. */
  fromSapImport?: boolean
  notes?: string
  parts?: Array<{ material: string; description: string; qty: number; uom?: string; itc?: string }>
  /** Data mentah untuk grouping trip rental (lokasi & customer asli dari file). */
  _rawLocation?: string
  _rawCustomer?: string
  /** Zona khusus rental (dipakai tampilan By Area). */
  rentalAreaZone?: string
}

export function importBulkData(
  items: BulkImportItem[],
  mode: 'merge' | 'replace' = 'merge',
  autoLinkParts: boolean = true,
  currentBranch?: string,
): {
  plansCount: number
  unitsCount: number
  customersCount: number
  partsCount: number
} {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengimpor data. Silakan login sebagai Editor.', 'err')
    return { plansCount: 0, unitsCount: 0, customersCount: 0, partsCount: 0 }
  }
  let customersCreated = 0
  let unitsCreated = 0
  let plansCreated = 0
  let partsCreated = 0

  const normCurBranch = currentBranch ? normalizeBranchCode(currentBranch) : undefined
  if (normCurBranch && normCurBranch !== 'HO') {
    // Saring ketat: abaikan data milik cabang lain saat mengimpor di cabang tertentu
    items = items.filter((it) => {
      const b = it.branch ? normalizeBranchCode(it.branch) : undefined
      return !b || b === normCurBranch
    })
  }

  if (mode === 'replace') {
    // PENTING: db.customers, db.mechanics, db.serviceMatrix adalah MASTER DATA acuan
    // yang HANYA boleh dihapus atau diedit secara manual oleh user di menu Master Data (/master).
    // Mode replace HANYA mereset service plans & unit hasil import, BUKAN master data!
    if (normCurBranch && normCurBranch !== 'HO') {
      db.servicePlans = db.servicePlans.filter((p) => {
        const pb = p.branch ? normalizeBranchCode(p.branch) : undefined
        if (pb && pb !== normCurBranch) return true
        return p.importedFrom !== 'import'
      })
      const remainingUnitIds = new Set(db.servicePlans.map((p) => p.unitId).filter(Boolean))
      db.units = db.units.filter((u) => {
        const ub = u.branch ? normalizeBranchCode(u.branch) : undefined
        if (ub && ub !== normCurBranch) return true
        return u.importedFrom !== 'import' || remainingUnitIds.has(u.id)
      })
    } else {
      db.servicePlans = db.servicePlans.filter((p) => p.importedFrom !== 'import')
      const remainingUnitIds = new Set(db.servicePlans.map((p) => p.unitId).filter(Boolean))
      db.units = db.units.filter((u) => u.importedFrom !== 'import' || remainingUnitIds.has(u.id))
    }
    const validPlanIds = new Set(db.servicePlans.map((p) => p.id))
    db.partRequirements = db.partRequirements.filter((pr) => validPlanIds.has(pr.servicePlanId))
  }

  const today = demoToday()
  const custMap = new Map(db.customers.map((c) => [c.name.trim().toLowerCase(), c]))
  const unitMap = new Map(db.units.map((u) => [u.serial.trim().toUpperCase(), u]))

  // Urutan prioritas job: FGC < PS1 < PS2 < PS3 < PS4 < PS5 < PS6
  const jobRank = (j: string): number => {
    const up = (j || '').toUpperCase()
    if (up.includes('PS6')) return 6
    if (up.includes('PS5')) return 5
    if (up.includes('PS4')) return 4
    if (up.includes('PS3')) return 3
    if (up.includes('PS2')) return 2
    if (up.includes('PS1')) return 1
    return 0 // FGC / lainnya
  }

  // Urutan hierarki status servis: planned (1) < in-progress (2) < done (3)
  const statusRank = (s?: PlanStatus): number => {
    if (s === 'done') return 3
    if (s === 'in-progress') return 2
    return 1 // 'planned' / undefined
  }

  // Kumpulkan plan yang akan di-import per (SN, job) — job & status lebih tinggi menang
  const planByKey = new Map<string, BulkImportItem>()
  for (const item of items) {
    const sn = (item.serial || '').trim().toUpperCase()
    if (!sn) continue
    const job = (item.job || 'FGC').trim()
    const stJobKey = standardJobKey(job)
    const key = `${sn}::${stJobKey || job.toUpperCase()}`
    const existing = planByKey.get(key)
    if (
      !existing ||
      statusRank(item.status) > statusRank(existing.status) ||
      (statusRank(item.status) === statusRank(existing.status) && jobRank(job) >= jobRank(existing.job || 'FGC'))
    ) {
      planByKey.set(key, item)
    }
  }

  // Kumpulkan mapping PIC dan No HP dari file per customer
  const fileCustContact = new Map<string, string>()
  const fileCustPhone = new Map<string, string>()
  for (const it of items) {
    const ck = (it.customerName || '').trim().toLowerCase()
    if (!ck) continue
    if (!fileCustContact.has(ck) && it.customerContact?.trim()) {
      fileCustContact.set(ck, it.customerContact.trim())
    }
    if (!fileCustPhone.has(ck) && it.customerPhone?.trim()) {
      fileCustPhone.set(ck, it.customerPhone.trim())
    }
  }

  for (const item of planByKey.values()) {
    const rawSn = (item.serial || '').trim()
    const sn = rawSn.toUpperCase()
    if (!sn) continue

    const custName = (item.customerName || 'CUSTOMER UMUM').trim().toUpperCase()
    const custKey = custName.toLowerCase()
    let customer = custMap.get(custKey)

    const rawContact = fileCustContact.get(custKey) || item.customerContact?.trim() || ''
    const rawPhone = fileCustPhone.get(custKey) || item.customerPhone?.trim() || ''
    const validContact = rawContact && !isSalesEmployee(rawContact) ? rawContact : ''
    const validPhone = validContact ? rawPhone : ''

    // 1. Customer — Master data di http://localhost:5174/master adalah Single Source of Truth
    if (!customer) {
      // Prioritaskan deteksi lokasi site aktual untuk seluruh cabang se-Indonesia (menolak alamat HO Jakarta)
      const detectedSite = detectActualSiteLocation(custName, item.branch || normCurBranch, item.location)
      const custBranch = item.branch || normCurBranch || getCustomerBranch({ name: custName, location: detectedSite.loc, areaZone: detectedSite.zone }) || 'PLB'
      const isPlb = custBranch === 'PLB'

      customer = {
        id: newId(),
        name: custName,
        code: getCustomerCode(custName),
        areaZone: detectedSite.zone,
        location: detectedSite.loc,
        branch: custBranch,
        // Aturan:
        // 1. Semua cabang selain PLB: isi PIC & No HP HANYA jika kolom PIC Customer aktual ada di file.
        //    Jika file hanya berisi Sales Employee, PIC & No HP dikosongkan agar diisi kontak resmi customer di Master.
        // 2. Rohim (0821-8968-2825) untuk testing di cabang PLB saja.
        contact: validContact || (isPlb ? 'Rohim' : ''),
        phone: validPhone || (isPlb ? WA_ADMIN.display : ''),
        isManual: false,
        importedFrom: 'excel',
      }
      db.customers.push(customer)
      custMap.set(custKey, customer)
      customersCreated++
    } else {
      // PROTEKSI MUTLAK: Jika customer diinput manual oleh user (isManual: true),
      // JANGAN PERNAH menimpa data kontak, telepon, atau lokasinya dari file Excel!
      if (customer.isManual) {
        if (!customer.branch) customer.branch = item.branch || normCurBranch || 'PLB'
      } else {
        // PROTEKSI KETAT: Jika customer import sudah ada, jangan timpa dengan data Sales Employee
        const isPlb = customer.branch === 'PLB' || (item.branch || normCurBranch) === 'PLB'
        if (!isPlb && customer.contact && isSalesEmployee(customer.contact)) {
          customer.contact = ''
          customer.phone = ''
        }

        if (!customer.contact || !customer.contact.trim()) {
          if (validContact) {
            customer.contact = validContact
          } else if (isPlb) {
            customer.contact = 'Rohim'
          }
        }
        if (!customer.phone || !customer.phone.trim()) {
          if (validPhone) {
            customer.phone = validPhone
          } else if (isPlb) {
            customer.phone = WA_ADMIN.display
          }
        }
        if (!customer.branch) {
          customer.branch = item.branch || normCurBranch || getCustomerBranch(customer) || 'PLB'
        }
      }
    }

    // Khusus data rental (skipMasterUnit: true) — tidak dimasukkan ke Master Unit
    if (item.skipMasterUnit) {
      const uBranch = item.branch || normCurBranch || customer.branch || 'PLB'
      const branchHub = BRANCH_HUB_MAP[uBranch]
      const defaultHubLoc = branchHub ? branchHub.city : 'Palembang'
      const defaultHubZone = branchHub ? branchHub.zone : 'Zona Palembang'
      const actualSiteLocation = item.location || customer.location || defaultHubLoc
      const actualSiteZone = cleanZoneName(customer.areaZone, uBranch) || defaultHubZone
      const job = (item.job || 'PM').trim()
      const plannedDate = item.planDate || today
      const jobKey = job.toUpperCase()
      const stJobKey = standardJobKey(job)

      // Cari existing plan untuk unit rental & tanggal ini
      const existingPlan = db.servicePlans.find(
        (p) => (p.serial || '').toUpperCase() === sn && p.plannedDate === plannedDate && (standardJobKey(p.job) === stJobKey || (p.job || '').toUpperCase() === jobKey)
      )

      if (existingPlan) {
        existingPlan.status = item.status || existingPlan.status || 'planned'
        if (item.location) existingPlan.location = item.location
        if (item.notes) existingPlan.notes = item.notes
        existingPlan.updatedAt = nowISO()
        plansCreated++
        continue
      }

      const planId = newId()
      const mecIds: ID[] = []
      if (item.mechanicName) {
        const mMatch = db.mechanics.find((m) => m.name.toLowerCase().includes(item.mechanicName!.toLowerCase()))
        if (mMatch) mecIds.push(mMatch.id)
      }

      const model = (item.model || 'Unit').trim()
      const plan: ServicePlan = {
        id: planId,
        unitId: undefined,
        customerName: customer.name,
        unitModel: model,
        serial: rawSn,
        job,
        basis: 'time',
        basisLabel: item.woStatus ? `WO ${item.woStatus}` : `${job} Rental Plan`,
        baseDate: plannedDate,
        plannedDate,
        mechanicIds: mecIds.length ? mecIds : undefined,
        // Rental: group trip per lokasi asli (bukan zona default hub), agar
        // Plan By Area otomatis mengelompokkan plan rental berdasarkan lokasi.
        areaZone: item.rentalAreaZone || actualSiteZone,
        location: actualSiteLocation,
        branch: uBranch,
        partStatus: item.partStatus || ((item.parts && item.parts.length > 0) ? 'not-ready' : 'ready'),
        status: item.status || 'planned',
        importedFrom: 'import',
        notes: item.notes,
        createdAt: nowISO(),
        updatedAt: nowISO(),
      }
      db.servicePlans.push(plan)
      plansCreated++

      if (autoLinkParts && item.parts && item.parts.length > 0) {
        for (const pr of item.parts) {
          db.partRequirements.push({
            id: newId(),
            servicePlanId: planId,
            requiredDate: plannedDate,
            material: pr.material,
            description: pr.description,
            qty: pr.qty,
            uom: pr.uom || 'PC',
            itc: pr.itc,
          })
          partsCreated++
        }
      }
      continue
    }

    // 2. Unit
    const model = (item.model || 'Unit').trim()
    const wStart = item.warrantyStartDate || getEquipmentWarrantyStart(rawSn)
    const wEnd = item.warrantyEndDate || getEquipmentWarrantyEnd(rawSn)
    const eqDeliv = getEquipmentDeliveryDate(rawSn)
    const delivery = item.deliveryDate || eqDeliv || wStart || item.planDate || today
    let unit = unitMap.get(sn)
    const uBranch = item.branch || normCurBranch || customer.branch || 'PLB'
    const branchHub = BRANCH_HUB_MAP[uBranch]
    const defaultHubLoc = branchHub ? branchHub.city : 'Palembang'
    const defaultHubZone = branchHub ? branchHub.zone : 'Zona Palembang'

    if (!unit) {
      const family = inferProductFamily(model, sn)
      // Lokasi unit mengacu pada lokasi Master Customer (lokasi site aktual), BUKAN alamat HO Jakarta di file upload
      let unitLoc = customer.location?.trim() || cleanZoneName(customer.areaZone, uBranch) || defaultHubLoc
      let unitZone = customer.areaZone || defaultHubZone
      if (uBranch !== 'PLB' && (SOUTH_SUMATRA_LOCATIONS.has(unitLoc) || unitLoc.toUpperCase().includes('PALEMBANG'))) {
        unitLoc = defaultHubLoc
        unitZone = defaultHubZone
      }
      unit = {
        id: newId(),
        customerId: customer.id,
        model,
        serial: rawSn,
        productFamily: family,
        deliveryDate: delivery,
        warrantyStartDate: wStart,
        warrantyEndDate: wEnd || (wStart ? addMonths(wStart, 12) : undefined),
        hm: Number(item.hm) || 0,
        hmUpdatedAt: today,
        location: unitLoc,
        areaZone: unitZone,
        branch: uBranch,
        importedFrom: 'import',
      }
      db.units.push(unit)
      unitMap.set(sn, unit)
      unitsCreated++
    } else {
      // Unit sudah ada — jika lokasi unit saat ini masih alamat HO Jakarta atau salah wilayah cabang, perbarui
      if (uBranch !== 'PLB' && (SOUTH_SUMATRA_LOCATIONS.has(unit.location || '') || (unit.location || '').toUpperCase().includes('PALEMBANG'))) {
        unit.location = customer.location || defaultHubLoc
        unit.areaZone = customer.areaZone || defaultHubZone
      } else if (unit.location && HO_JAKARTA_REGEX.test(unit.location) && customer.location && !HO_JAKARTA_REGEX.test(customer.location)) {
        unit.location = customer.location
        unit.areaZone = customer.areaZone
      }
      if (!unit.branch) {
        unit.branch = uBranch
      }
      // Pastikan unit selalu terhubung ke customer yang valid (memperbaiki orphaned customerId)
      if (customer && (!unit.customerId || unit.customerId !== customer.id)) {
        unit.customerId = customer.id
      }
      // Pertahankan zona/lokasi Master Data, hanya update HM & delivery jika ada
      if (item.hm) {
        unit.hm = Number(item.hm)
        unit.hmUpdatedAt = today
      }
      if (item.deliveryDate) {
        unit.deliveryDate = item.deliveryDate
      } else if (eqDeliv && (unit.deliveryDate === unit.warrantyStartDate || (wStart && unit.deliveryDate > wStart))) {
        unit.deliveryDate = eqDeliv
      }
      if (wStart && (!unit.warrantyStartDate || unit.warrantyStartDate !== wStart)) {
        unit.warrantyStartDate = wStart
      }
      if (wEnd && (!unit.warrantyEndDate || unit.warrantyEndDate !== wEnd)) {
        unit.warrantyEndDate = wEnd
      }
    }

    // 3. Service Plan — dedupe & proteksi status: jika plan sudah ada di sistem, ambil status yang lebih tinggi
    const job = (item.job || 'FGC').trim()
    // Item SAP tanpa Plan/Actual tidak seharusnya masuk sebagai plan sintetis.
    // Ini penting saat merge EXPORT lalu EXPORTPS: tanggal lama dipertahankan.
    if (item.fromSapImport && !item.planDate) {
      continue
    }
    const plannedDate = item.planDate || delivery || today
    const jobKey = job.toUpperCase()
    const stJobKey = standardJobKey(job)

    // Cari apakah sudah ada plan untuk unit & job yang sama (cocokkan standard job key atau string eksak)
    const existingPlan = db.servicePlans.find(
      (p) => p.unitId === unit.id && (standardJobKey(p.job) === stJobKey || (p.job || '').toUpperCase() === jobKey),
    )

    // Lokasi plan selalu mengacu pada lokasi Master Customer aktual, BUKAN alamat HO Jakarta di Excel
    let actualSiteLocation = customer.location?.trim() || cleanZoneName(customer.areaZone, uBranch) || unit.location || defaultHubLoc
    let actualSiteZone = customer.areaZone || unit.areaZone || defaultHubZone
    if (uBranch !== 'PLB' && (SOUTH_SUMATRA_LOCATIONS.has(actualSiteLocation) || actualSiteLocation.toUpperCase().includes('PALEMBANG'))) {
      actualSiteLocation = defaultHubLoc
      actualSiteZone = defaultHubZone
    }

    if (existingPlan) {
      const incomingStatus = item.status || 'planned'
      const existingRank = statusRank(existingPlan.status)
      const incomingRank = statusRank(incomingStatus)

      // Ambil status yang lebih tinggi (misal: Done vs Planned -> TETAP Done)
      const finalStatus: PlanStatus = incomingRank > existingRank ? incomingStatus : existingPlan.status

      // Update data plan yang ada TANPA mengubah ID (menjaga relasi Execution Tracking & riwayat pengerjaan)
      existingPlan.status = finalStatus
      if (item.woStatus) existingPlan.basisLabel = `WO ${item.woStatus}`
      // Pastikan lokasi mengacu ke lokasi Master Customer aktual (jangan ditimpa alamat HO Jakarta)
      existingPlan.location = actualSiteLocation
      existingPlan.areaZone = actualSiteZone
      if (!existingPlan.branch) existingPlan.branch = uBranch
      if (customer?.name) existingPlan.customerName = customer.name
      // PENTING: Jika status adalah 'done', selalu simpan tanggal plan asli dan completion date!
      if (item.sapPlanDate || item.planDate) {
        existingPlan.sapPlanDate = (item.sapPlanDate || item.planDate)
      }
      if (finalStatus === 'done') {
        // Jangan timpa jika user sudah atur manual atau sudah ada completionDate asli
        if (item.completionDate) existingPlan.completionDate = item.completionDate
        if (!existingPlan.plannedDateManual && existingPlan.basis !== 'hm' && item.planDate) {
          existingPlan.plannedDate = item.planDate
        }
      } else if (existingPlan.status !== 'done') {
        if (item.completionDate) existingPlan.completionDate = item.completionDate
        if (item.partStatus) existingPlan.partStatus = item.partStatus
        if (!existingPlan.plannedDateManual && existingPlan.basis !== 'hm' && item.planDate) {
          existingPlan.plannedDate = item.planDate
        }
      }
      existingPlan.updatedAt = nowISO()
      plansCreated++

      // Bersihkan plan duplikat redundan untuk unit ini yang masih 'planned' pada tahap yang sama
      if (finalStatus === 'done' && stJobKey) {
        db.servicePlans = db.servicePlans.filter(
          (p) => p.id === existingPlan.id || p.unitId !== unit.id || standardJobKey(p.job) !== stJobKey,
        )
      }

      // Jika belum ada part requirements pada plan ini dan autoLinkParts aktif, buatkan part dari matrix
      if (autoLinkParts && !db.partRequirements.some((pr) => pr.servicePlanId === existingPlan.id)) {
        const matrixParts = getMatrixPartsForPlan(db, existingPlan, unit)
        for (const pr of matrixParts) {
          db.partRequirements.push({
            id: newId(),
            servicePlanId: existingPlan.id,
            requiredDate: existingPlan.plannedDate,
            material: pr.material,
            description: pr.description,
            qty: pr.qty,
            uom: pr.uom || 'PC',
            support: pr.support,
            interval: existingPlan.job,
            note: pr.remarks,
          })
          partsCreated++
        }
      }
      continue // Selesai update existing plan, lanjut ke item berikutnya
    }

    // Jika membuat plan baru berstatus 'done', bersihkan plan 'planned' lama yang memiliki tahap yang sama untuk unit ini
    if (item.status === 'done' && stJobKey) {
      db.servicePlans = db.servicePlans.filter(
        (p) => p.unitId !== unit.id || standardJobKey(p.job) !== stJobKey,
      )
    }

    const planId = newId()

    // Find mechanic if specified
    const mecIds: ID[] = []
    if (item.mechanicName) {
      const mMatch = db.mechanics.find((m) => m.name.toLowerCase().includes(item.mechanicName!.toLowerCase()))
      if (mMatch) mecIds.push(mMatch.id)
    }

    const sapPlan = (item.sapPlanDate || item.planDate || '').slice(0, 10)
    const plan: ServicePlan = {
      id: planId,
      unitId: unit.id,
      customerName: customer.name,
      job,
      basis: 'time',
      basisLabel: item.woStatus ? `WO ${item.woStatus}` : `${job} Plan`,
      baseDate: unit.deliveryDate || today,
      plannedDate,
      sapPlanDate: sapPlan || undefined,
      completionDate: item.completionDate,
      mechanicIds: mecIds.length ? mecIds : undefined,
      areaZone: actualSiteZone,
      location: actualSiteLocation,
      branch: uBranch,
      partStatus: item.partStatus || 'not-ready',
      status: item.status || 'planned',
      importedFrom: 'import',
      createdAt: nowISO(),
      updatedAt: nowISO(),
    }
    db.servicePlans.push(plan)
    plansCreated++

    // 4. Auto-link parts from ServiceMatrix (dengan Qty eksak dari Matrix Excel)
    if (autoLinkParts) {
      const matrixParts = getMatrixPartsForPlan(db, plan, unit)
      for (const pr of matrixParts) {
        const prMat = (pr.material || '').trim().toUpperCase()
        const prNote = String(pr.remarks || '').trim().toLowerCase()
        if (!db.partRequirements.some((existing) => existing.servicePlanId === planId && (existing.material || '').trim().toUpperCase() === prMat && String(existing.note || '').trim().toLowerCase() === prNote)) {
          db.partRequirements.push({
            id: newId(),
            servicePlanId: planId,
            requiredDate: plannedDate,
            material: pr.material,
            description: pr.description,
            qty: pr.qty,
            uom: pr.uom || 'PC',
            support: pr.support,
            interval: plan.job,
            note: pr.remarks,
          })
          partsCreated++
        }
      }
    }
  }

    // 5. AUTO-GENERATE plan berikutnya — lengkapi rantai FGC → PS1 → PS2 → PS3 untuk setiap unit
    //    (SN 12345 punya PS2 → otomatis buat PS3, dst) sehingga setiap SN punya rantai lengkap.
    const today2 = demoToday()
    const cutoff2 = addMonths(today2, -6)
    for (const unit of db.units) {
      // PROTEKSI MULTI-CABANG: Jangan auto-generate untuk unit cabang lain jika sedang di cabang spesifik
      if (normCurBranch && normCurBranch !== 'HO') {
        const uBranch = unit.branch ? normalizeBranchCode(unit.branch) : undefined
        if (uBranch && uBranch !== normCurBranch) continue
      }
      // Unit RENTAL memakai ritme bulanan sendiri (12 pekerjaan/tahun) - jangan dibuatkan
      // rantai FGC - PS1 - PS2 - PS3 milik unit biasa.
      if (isRentalUnit(db, unit)) continue


      // PROTEKSI: Jangan auto-generate jika garansi unit sudah habis
      const startWarranty2 = unit.warrantyStartDate || getEquipmentWarrantyStart(unit.serial) || unit.deliveryDate || ''
      const effectiveWarrantyEnd2 = unit.warrantyEndDate || getEquipmentWarrantyEnd(unit.serial) || (startWarranty2 ? addMonths(startWarranty2, 12) : '')
      const isWarrantyActive2 = Boolean(effectiveWarrantyEnd2 && effectiveWarrantyEnd2 >= today2)
      if (!isWarrantyActive2) continue

      const unitPlans = db.servicePlans.filter((p) => p.unitId === unit.id)
      const jobs = new Set(unitPlans.map((p) => standardJobKey(p.job) || (p.job || '').trim().toUpperCase()))
      // Pastikan SEMUA job dalam rantai FGC → PS1 → PS2 → PS3 ada (isi yang hilang di tengah/bawah)
      for (let idx = 0; idx < JOB_SEQUENCE.length; idx++) {
        const nextJob = JOB_SEQUENCE[idx]
        if (jobs.has(nextJob)) continue
        if (nextJob === 'FGC' && (jobs.has('PS1') || jobs.has('PS2') || jobs.has('PS3'))) {
          // Jika unit sudah melewati FGC tapi plan FGC belum tercatat, buat record FGC done
          const fgcDate = unit.deliveryDate || unit.warrantyStartDate || today2
          const plan: ServicePlan = {
            id: newId(),
            unitId: unit.id,
            job: 'FGC',
            basis: 'time',
            basisLabel: 'FGC Completed',
            baseDate: fgcDate,
            plannedDate: fgcDate,
            areaZone: unit.areaZone,
            location: unit.location,
            branch: unit.branch || normCurBranch || undefined,
            partStatus: 'ready',
            status: 'done',
            importedFrom: 'import',
            autoFilled: true,
            createdAt: nowISO(),
            updatedAt: nowISO(),
          }
          db.servicePlans.push(plan)
          plansCreated++
          unitPlans.push(plan)
          jobs.add('FGC')
          continue
        }
        const months = STD_INTERVAL_MONTHS[nextJob] ?? 0
        const prevJob = idx === 1 ? 'FGC' : idx === 2 ? 'PS1' : 'PS2'
        const prevPlan = unitPlans.find((p) => standardJobKey(p.job) === prevJob)
        const baseDate = prevPlan ? prevPlan.plannedDate : (unitPlans[unitPlans.length - 1]?.plannedDate || unit.deliveryDate || today2)
        let plannedDate = addMonths(baseDate, months)

        // PROTEKSI KETAT: Plan servis berkala dalam masa garansi tidak boleh melebihi tanggal akhir garansi
        if (effectiveWarrantyEnd2 && plannedDate > effectiveWarrantyEnd2) {
          plannedDate = effectiveWarrantyEnd2
        }

        // PROTEKSI: Jangan generate jika tanggal jatuh tempo sudah lampau (> 6 bulan lalu) kecuali garansi aktif
        if (!isWarrantyActive2 && plannedDate < cutoff2) continue

        const plan: ServicePlan = {
          id: newId(),
          unitId: unit.id,
          job: nextJob,
          basis: 'time',
          basisLabel: `${nextJob} Plan`,
          baseDate,
          plannedDate,
          areaZone: unit.areaZone,
          location: unit.location,
          branch: unit.branch || normCurBranch || undefined,
          partStatus: 'not-ready',
          status: 'planned',
          importedFrom: 'import',
          autoFilled: true,
          createdAt: nowISO(),
          updatedAt: nowISO(),
        }
        db.servicePlans.push(plan)
        plansCreated++
        unitPlans.push(plan)
        jobs.add(nextJob)
          // Auto-link parts dari matrix
          if (autoLinkParts) {
            const matrixParts = getMatrixPartsForPlan(db, plan, unit)
            for (const pr of matrixParts) {
              const prMat = (pr.material || '').trim().toUpperCase()
              const prNote = String(pr.remarks || '').trim().toLowerCase()
              if (!db.partRequirements.some((existing) => existing.servicePlanId === plan.id && (existing.material || '').trim().toUpperCase() === prMat && String(existing.note || '').trim().toLowerCase() === prNote)) {
                db.partRequirements.push({
                  id: newId(),
                  servicePlanId: plan.id,
                  requiredDate: plan.plannedDate,
                  material: pr.material,
                  description: pr.description,
                  qty: pr.qty,
                  uom: pr.uom || 'PC',
                  support: pr.support,
                  interval: plan.job,
                  note: pr.remarks,
                })
                partsCreated++
              }
            }
          }
        }
      }

    // Otomatis alokasi ulang stok fisik PPLB secara FIFO ke seluruh plan (termasuk plan yang baru diimpor)
    if (db.stockPplb && Object.keys(db.stockPplb).length > 0) {
      reallocatePplbStockToAllPlans(db)
    }

    persist(true, mode === 'replace' ? { forceOverwrite: true } : undefined)
    return {
      plansCount: plansCreated,
      unitsCount: unitsCreated,
      customersCount: customersCreated,
      partsCount: partsCreated,
    }
  }

export function resetDB(): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mereset database. Silakan login sebagai Editor.', 'err')
    return
  }
  db = seedFresh()
  persist(true, { forceOverwrite: true })
  notify('Data di-reset ke seed awal')
}

/** Hapus data hasil import file (plan & unit hasil import).
 *  Master data Customer, Karyawan/Mekanik, dan Service Matrix 100% TERLINDUNGI. */
export function clearImportedData(mode: 'done-only' | 'all' = 'done-only'): { plansRemoved: number; unitsRemoved: number } {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus data. Silakan login sebagai Editor.', 'err')
    return { plansRemoved: 0, unitsRemoved: 0 }
  }
  // WAJIB: buat checkpoint dulu supaya penghapusan besar masih bisa dibatalkan.
  try {
    fetch(`/api/backups/create-checkpoint?branch=${encodeURIComponent(safeGetItem('serviceops:current_branch', 'PLB'))}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: `sebelum clearImportedData(${mode})` }),
    }).catch(() => {})
  } catch { /* non-fatal */ }

  const importedPlans = db.servicePlans.filter((p) => p.importedFrom === 'import')
  const plansToRemove = mode === 'all' ? importedPlans : importedPlans.filter((p) => p.status === 'done')
  const importedPlanIds = new Set(plansToRemove.map((p) => p.id))
  const importedUnitIds = new Set(
    db.units.filter((u) => u.importedFrom === 'import').map((u) => u.id),
  )

  // Hapus part requirement milik plan yang dihapus
  db.partRequirements = db.partRequirements.filter((pr) => !importedPlanIds.has(pr.servicePlanId))
  // Hapus plan yang dipilih
  db.servicePlans = db.servicePlans.filter((p) => !importedPlanIds.has(p.id))

  // Jika mode 'all', hapus semua unit import; jika 'done-only', hapus unit yang sudah tidak punya plan tersisa
  let removedUnitIds: Set<string>
  if (mode === 'all') {
    removedUnitIds = importedUnitIds
  } else {
    const remainingPlanUnitIds = new Set(db.servicePlans.map((p) => p.unitId).filter(Boolean))
    const unitsToRemove = db.units.filter(
      (u) => importedUnitIds.has(u.id) && !remainingPlanUnitIds.has(u.id),
    )
    removedUnitIds = new Set(unitsToRemove.map((u) => u.id))
  }
  db.units = db.units.filter((u) => !removedUnitIds.has(u.id))

  if (db.serviceExecutions) {
    db.serviceExecutions = db.serviceExecutions.filter((ex) => !importedPlanIds.has(ex.servicePlanId))
  }

  // PROTEKSI MASTER DATA: db.customers, db.mechanics, db.serviceMatrix tetap utuh 100%
  // forceNextSave: penghapusan massal yang disengaja user harus sampai ke file disk.
  forceNextSave = true
  persist(true, { forceOverwrite: true })
  notify(`Data import dibersihkan: ${importedPlanIds.size} plan, ${removedUnitIds.size} unit. (Master Customer, Karyawan & Matrix aman)`)
  return { plansRemoved: importedPlanIds.size, unitsRemoved: removedUnitIds.size }
}

/** Bersihkan Customer yang tidak memiliki unit dan plan service di cabang aktif.
 *  Berguna membersihkan data sisa sinkronisasi / customer hantu. */
export function clearOrphanCustomers(branchCode?: string): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus customer. Silakan login sebagai Editor.', 'err')
    return 0
  }
  const normBranch = branchCode ? normalizeBranchCode(branchCode) : undefined
  const isBranchSpecific = normBranch && normBranch !== 'HO'
  const activeUnitCustIds = new Set(db.units.map((u) => u.customerId).filter(Boolean))
  const activePlanCustNames = new Set(db.servicePlans.map((p) => (p.customerName || '').trim().toLowerCase()))

  const prevCount = db.customers.length
  const removedIds = db.customers.filter((c) => {
    // JIKA INPUT MANUAL: 100% DILINDUNGI, HANYA BISA DIHAPUS MANUAL OLEH USER!
    if (c.isManual) return false
    // Pertahankan customer yang memiliki unit atau memiliki plan
    if (activeUnitCustIds.has(c.id) || activePlanCustNames.has(c.name.trim().toLowerCase())) return false
    // Jika branch-spesifik, hanya hapus customer milik cabang ini
    if (isBranchSpecific) {
      const b = c.branch ? normalizeBranchCode(c.branch) : undefined
      if (b && b !== normBranch) return false
    }
    return true
  }).map((c) => c.id)
  if (removedIds.length > 0) {
    markDeletedIds(removedIds)
    forceNextSave = true
  }
  db.customers = db.customers.filter((c) => !removedIds.includes(c.id))
  const removed = prevCount - db.customers.length
  if (removed > 0) {
    persist(true, { forceOverwrite: true })
    notify(`${removed} customer tanpa unit hasil import berhasil dibersihkan. (Customer input manual tetap aman)`)
  }
  return removed
}

/** Hapus SELURUH Plan Service, Kebutuhan Part, Data Unit, dan Customer tanpa unit cabang aktif.
 *  Data Karyawan/Mekanik, Service Matrix, dan Customer Input Manual 100% TERLINDUNGI. */
export function clearAllPlans(branchCode?: string): { plansRemoved: number; unitsRemoved: number; partsRemoved: number; customersRemoved: number } {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat membersihkan data operasional. Silakan login sebagai Editor.', 'err')
    return { plansRemoved: 0, unitsRemoved: 0, partsRemoved: 0, customersRemoved: 0 }
  }
  const normBranch = branchCode ? normalizeBranchCode(branchCode) : undefined
  const isBranchSpecific = normBranch && normBranch !== 'HO'

  let planIds: Set<string>
  const removedUnitIds = new Set<string>()
  const removedCustIds = new Set<string>()
  let removedUnitsCount = 0
  let removedCustsCount = 0

  if (isBranchSpecific) {
    // Hapus plan cabang aktif
    const branchPlans = db.servicePlans.filter((p) => {
      const b = p.branch ? normalizeBranchCode(p.branch) : undefined
      return !b || b === normBranch
    })
    planIds = new Set(branchPlans.map((p) => p.id))
    db.servicePlans = db.servicePlans.filter((p) => !planIds.has(p.id))

    // Hapus unit cabang aktif
    db.units.forEach((u) => {
      const b = u.branch ? normalizeBranchCode(u.branch) : undefined
      if (!b || b === normBranch) removedUnitIds.add(u.id)
    })
    db.units = db.units.filter((u) => {
      const b = u.branch ? normalizeBranchCode(u.branch) : undefined
      return b && b !== normBranch
    })
    removedUnitsCount = removedUnitIds.size

    // Bersihkan juga customer cabang ini yang sudah tidak memiliki unit atau plan,
    // KECUALI CUSTOMER INPUT MANUAL (isManual: true) yang HANYA BISA DIHAPUS MANUAL OLEH USER!
    const remainingUnitCustIds = new Set(db.units.map((u) => u.customerId).filter(Boolean))
    const remainingPlanCustNames = new Set(db.servicePlans.map((p) => (p.customerName || '').trim().toLowerCase()))
    db.customers = db.customers.filter((c) => {
      // CUSTOMER MANUAL TIDAK BISA DIHAPUS OTOMATIS!
      if (c.isManual) return true
      const b = c.branch ? normalizeBranchCode(c.branch) : undefined
      if (b && b !== normBranch) return true
      const keep = remainingUnitCustIds.has(c.id) || remainingPlanCustNames.has(c.name.trim().toLowerCase())
      if (!keep) removedCustIds.add(c.id)
      return keep
    })
    removedCustsCount = removedCustIds.size
  } else {
    // Bersihkan seluruh plan & unit di database aktif
    planIds = new Set(db.servicePlans.map((p) => p.id))
    db.units.forEach((u) => removedUnitIds.add(u.id))
    removedUnitsCount = removedUnitIds.size
    db.servicePlans = []
    db.units = []
    // Tetap lindungi customer manual saat hapus seluruh cabang!
    db.customers.forEach((c) => { if (!c.isManual) removedCustIds.add(c.id) })
    db.customers = db.customers.filter((c) => c.isManual)
    removedCustsCount = removedCustIds.size
  }

  // Hapus part requirement milik plan yang dihapus
  const removedPartIds = new Set<string>()
  db.partRequirements.forEach((pr) => {
    if (planIds.has(pr.servicePlanId)) removedPartIds.add(pr.id)
  })
  const partsRemoved = removedPartIds.size
  db.partRequirements = db.partRequirements.filter((pr) => !planIds.has(pr.servicePlanId))

  const removedExecIds = new Set<string>()
  if (db.serviceExecutions) {
    db.serviceExecutions.forEach((ex) => {
      if (planIds.has(ex.servicePlanId)) removedExecIds.add(ex.id)
    })
    db.serviceExecutions = db.serviceExecutions.filter((ex) => !planIds.has(ex.servicePlanId))
  }

  // WAJIB: catat semua ID yang sengaja dihapus di sesi ini. Tanpa ini, merge cloud
  // (mergeBranchData) menganggap unit/plan/customer lama sebagai "milik sesi lain"
  // lalu MENGHIDUPKAN kembali data yang baru saja dikosongkan user.
  const deletedForMerge = new Set<string>(planIds)
  for (const u of removedUnitIds) deletedForMerge.add(u)
  for (const c of removedCustIds) deletedForMerge.add(c)
  for (const pr of removedPartIds) deletedForMerge.add(pr)
  for (const ex of removedExecIds) deletedForMerge.add(ex)
  if (deletedForMerge.size > 0) markDeletedIds(deletedForMerge)

  // PROTEKSI MASTER DATA: db.mechanics dan db.serviceMatrix tetap utuh 100%
  // forceNextSave: aksi ini disengaja user (konfirmasi ketik "hapus"), jadi gerbang
  // keselamatan server harus dilewati supaya file disk benar-benar ikut kosong.
  forceNextSave = true
  persist(true, { forceOverwrite: true })
  notify(`Data operasional dibersihkan: ${planIds.size} plan, ${removedUnitsCount} unit, ${removedCustsCount} customer, ${partsRemoved} kebutuhan part.`)
  return { plansRemoved: planIds.size, unitsRemoved: removedUnitsCount, partsRemoved, customersRemoved: removedCustsCount }
}

/** Hapus SEMUA data operasional & master cabang aktif: Customer (termasuk input manual),
 *  Karyawan/Mekanik, Unit, Plan Service, Kebutuhan Part, Eksekusi Servis, dan Material Pending.
 *  Data Matrix Part dan Stok Cabang (stockPplb) TETAP dipertahankan.
 *  Semua ID di-tombstone sehingga data yang sudah dihapus TIDAK akan hidup kembali
 *  dari cloud/disk saat sinkronisasi berikutnya (mergeBranchData / purgeDeletedFromDb).
 *  PERMANEN: checkpoint backup dibuat sebelum eksekusi, tidak ada undo. */
export function clearAllData(): { customersRemoved: number; mechanicsRemoved: number; unitsRemoved: number; plansRemoved: number; partsRemoved: number; executionsRemoved: number; materialsRemoved: number; pendingPartsRemoved: number } {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus data. Silakan login sebagai Editor.', 'err')
    return { customersRemoved: 0, mechanicsRemoved: 0, unitsRemoved: 0, plansRemoved: 0, partsRemoved: 0, executionsRemoved: 0, materialsRemoved: 0, pendingPartsRemoved: 0 }
  }
  // WAJIB: buat checkpoint dulu supaya penghapusan besar masih bisa dibatalkan via backup.
  try {
    fetch(`/api/backups/create-checkpoint?branch=${encodeURIComponent(safeGetItem('serviceops:current_branch', 'PLB'))}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'sebelum clearAllData()' }),
    }).catch(() => {})
  } catch { /* non-fatal */ }

  const removed = {
    customersRemoved: db.customers.length,
    mechanicsRemoved: db.mechanics.length,
    unitsRemoved: db.units.length,
    plansRemoved: db.servicePlans.length,
    partsRemoved: db.partRequirements.length,
    executionsRemoved: db.serviceExecutions?.length ?? 0,
    materialsRemoved: db.materials.length,
    pendingPartsRemoved: db.pendingParts?.length ?? 0,
  }

  // Tombstone SEMUA id: mencegah record yang baru saja dihapus dihidupkan kembali
  // oleh merge cloud/disk (mergeBranchData & purgeDeletedFromDb) pada sesi berikutnya.
  const allIds = new Set<string>()
  for (const t of ['customers', 'mechanics', 'units', 'servicePlans', 'partRequirements', 'serviceExecutions', 'materials', 'pendingParts'] as const) {
    const arr = (db as any)[t]
    if (!Array.isArray(arr)) continue
    for (const r of arr) if (r && r.id) allIds.add(r.id)
  }
  if (allIds.size > 0) markDeletedIds(allIds)

  db.customers = []
  db.mechanics = []
  db.units = []
  db.servicePlans = []
  db.partRequirements = []
  db.serviceExecutions = []
  db.pendingParts = []
  db.materials = []

  // PROTEKSI: db.serviceMatrix (acuan part) dan db.stockPplb (stok cabang) tetap utuh.
  // forceNextSave: aksi ini disengaja user (konfirmasi ketik "hapus"), jadi gerbang
  // keselamatan server harus dilewati supaya file disk & cloud benar-benar ikut kosong.
  forceNextSave = true
  persist(true, { forceOverwrite: true })
  notify(`SEMUA data dibersihkan: ${removed.customersRemoved} customer, ${removed.mechanicsRemoved} karyawan, ${removed.unitsRemoved} unit, ${removed.plansRemoved} plan, ${removed.partsRemoved} part. (Matrix Part & Stok aman)`)
  return removed
}

/** Pulihkan data Service Matrix ke standar bawaan pabrik (Komatsu, Kubota, Bomag, dll) */
export function restoreDefaultServiceMatrix(): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat memulihkan Service Matrix. Silakan login sebagai Editor.', 'err')
    return
  }
  const fresh = seedFresh()
  db.serviceMatrix = fresh.serviceMatrix
  persist(true, { forceOverwrite: true })
  notify(`Data Service Matrix berhasil dipulihkan (${db.serviceMatrix.length} Family Part, ${db.serviceMatrix.reduce((n, m) => n + (m.rows?.length ?? 0), 0)} baris item).`)
}

/** Pulihkan master data Karyawan ke standar bawaan pabrik (21 karyawan) */
export function restoreDefaultEmployees(): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat memulihkan data karyawan. Silakan login sebagai Editor.', 'err')
    return 0
  }
  const fresh = seedDB()
  db.mechanics = fresh.mechanics.map((m) => ({ ...m }))
  const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')
  if (currentBranch !== 'HO') {
    sanitizeBranchDatabase(db, currentBranch)
  }
  persist(true, { forceOverwrite: true })
  notify(`Data Karyawan berhasil dipulihkan (${db.mechanics.length} karyawan).`)
  return db.mechanics.length
}

export function nowISO(): string {
  return new Date().toISOString()
}

export interface BackupPreviewSummary {
  customers: number
  units: number
  plans: number
  mechanics: number
  matrix: number
  partRequirements: number
  hasWaSettings?: boolean
  hasWaTemplates?: boolean
  hasWaSentMap?: boolean
  date?: string
}

export function parseBackupFile(json: string): {
  ok: boolean
  error?: string
  data?: DB
  summary?: BackupPreviewSummary
} {
  try {
    const parsed = JSON.parse(json)
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.customers)) {
      return { ok: false, error: 'Format file tidak valid — bukan file backup ServiceOps yang benar.' }
    }
    return {
      ok: true,
      data: parsed,
      summary: {
        customers: parsed.customers?.length || 0,
        units: parsed.units?.length || 0,
        plans: parsed.servicePlans?.length || 0,
        mechanics: parsed.mechanics?.length || 0,
        matrix: parsed.serviceMatrix?.length || 0,
        partRequirements: parsed.partRequirements?.length || 0,
        hasWaSettings: Boolean(parsed.waAlertSettings),
        hasWaTemplates: Boolean(parsed.waTemplates),
        hasWaSentMap: Boolean(parsed.waSentMap && Object.keys(parsed.waSentMap).length > 0),
        date: parsed.seededAt || parsed.exportedAt,
      },
    }
  } catch (e) {
    return { ok: false, error: `Gagal membaca file JSON: ${e instanceof Error ? e.message : String(e)}` }
  }
}

export function rollbackEmergencySnapshot(): { ok: boolean; error?: string } {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat memulihkan snapshot.', 'err')
    return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only).' }
  }
  const snap = getEmergencySnapshot()
  if (!snap || !snap.db) return { ok: false, error: 'Tidak ada snapshot cadangan darurat' }
  db = snap.db
  persist()
  try {
    safeStorage.removeItem(EMERGENCY_SNAPSHOT_KEY)
  } catch { /* ignore */ }
  notify('Database berhasil dikembalikan ke kondisi sebelum restore terakhir')
  return { ok: true }
}

/** Kumpulkan seluruh konfigurasi WhatsApp & pengaturan sistem untuk disertakan dalam backup penuh */
export function bundleCurrentSettingsAndExtras(branchCode?: string): {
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
} {
  const branch = (branchCode || safeGetItem('serviceops:current_branch', 'PLB')).toUpperCase()

  let waAlertSettings: any = null
  try {
    const raw = safeStorage.getItem(`serviceops_wa_alert_settings_${branch}`)
    if (raw) waAlertSettings = JSON.parse(raw)
  } catch {}

  const isAlertLocked = safeStorage.getItem(`serviceops_alert_locked_${branch}`) === 'true'
  if (waAlertSettings && isAlertLocked !== undefined) {
    waAlertSettings.isLocked = isAlertLocked
  }

  let waSentMap: any = null
  try {
    const raw = safeStorage.getItem(`serviceops_wa_sent_${branch}`)
    if (raw) waSentMap = JSON.parse(raw)
  } catch {}

  let waTemplates: any = db.waTemplates || null
  if (!waTemplates) {
    try {
      const raw = (branch && branch !== 'HO')
        ? safeStorage.getItem(`serviceops:custom_wa_templates_${branch}`) || safeStorage.getItem('serviceops_wa_templates') || safeStorage.getItem('serviceops:custom_wa_templates')
        : safeStorage.getItem('serviceops_wa_templates') || safeStorage.getItem('serviceops:custom_wa_templates')
      if (raw) waTemplates = JSON.parse(raw)
    } catch {}
  }

  const fonnteToken = (branch && branch !== 'HO')
    ? safeStorage.getItem(`serviceops_fonnte_token_${branch}`) || safeStorage.getItem('serviceops_fonnte_token') || undefined
    : safeStorage.getItem('serviceops_fonnte_token') || undefined

  let corridorSettings: any = null
  try {
    const raw = safeStorage.getItem(`serviceops:corridors:${branch}`)
    if (raw) corridorSettings = JSON.parse(raw)
  } catch {}

  return {
    waAlertSettings: waAlertSettings || undefined,
    waSentMap: waSentMap || undefined,
    waTemplates: waTemplates || undefined,
    fonnteToken,
    corridorSettings: corridorSettings || undefined,
    systemSettings: {
      branch,
      wifiServerTarget: safeGetItem('serviceops:wifi_server_target', 'local'),
      theme: safeStorage.getItem('serviceops:theme') || 'system',
    },
  }
}

/** Pulihkan seluruh konfigurasi WhatsApp & pengaturan sistem dari file/snapshot backup */
export function restoreSettingsAndExtrasFromBackup(data: any, branchCode?: string): void {
  if (!isEditAllowed()) return
  if (!data || typeof data !== 'object') return
  const branch = (branchCode || safeGetItem('serviceops:current_branch', 'PLB')).toUpperCase()

  // 1. WhatsApp Alert Settings (5 Kategori, Jam Kirim, Delay, Mode, Routing)
  if (data.waAlertSettings) {
    try {
      safeStorage.setItem(`serviceops_wa_alert_settings_${branch}`, JSON.stringify(data.waAlertSettings))
      if (data.waAlertSettings.isLocked !== undefined) {
        safeStorage.setItem(`serviceops_alert_locked_${branch}`, String(data.waAlertSettings.isLocked))
      }
      fetch(`/api/wa/alert-settings?branch=${encodeURIComponent(branch)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: data.waAlertSettings }),
      }).catch(() => {})
    } catch {}
  }

  // 2. Pelacakan Status WhatsApp (Sudah di-WA vs Belum)
  if (data.waSentMap) {
    try {
      safeStorage.setItem(`serviceops_wa_sent_${branch}`, JSON.stringify(data.waSentMap))
    } catch {}
  }

  // 3. WhatsApp Message Templates
  if (data.waTemplates) {
    try {
      if (branch !== 'HO') {
        safeStorage.setItem(`serviceops:custom_wa_templates_${branch}`, JSON.stringify(data.waTemplates))
      }
      safeStorage.setItem('serviceops_wa_templates', JSON.stringify(data.waTemplates))
      safeStorage.setItem('serviceops:custom_wa_templates', JSON.stringify(data.waTemplates))
      db.waTemplates = data.waTemplates
    } catch {}
  }

  // 4. Token Fonnte
  if (data.fonnteToken) {
    try {
      if (branch !== 'HO') {
        safeStorage.setItem(`serviceops_fonnte_token_${branch}`, String(data.fonnteToken).trim())
      }
      safeStorage.setItem('serviceops_fonnte_token', String(data.fonnteToken).trim())
    } catch {}
  }

  // 5. Penugasan Koridor Mekanik
  if (data.corridorSettings) {
    try {
      safeStorage.setItem(`serviceops:corridors:${branch}`, JSON.stringify(data.corridorSettings))
    } catch {}
  }

  // 6. Pengaturan Sistem
  if (data.systemSettings) {
    try {
      if (data.systemSettings.wifiServerTarget) {
        safeSetItem('serviceops:wifi_server_target', data.systemSettings.wifiServerTarget)
      }
      if (data.systemSettings.theme) {
        safeStorage.setItem('serviceops:theme', data.systemSettings.theme)
      }
    } catch {}
  }
}

/** Export seluruh DB & Pengaturan sebagai JSON string (Full Backup Lengkap). */
export function exportDBJson(): string {
  const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')
  const extras = bundleCurrentSettingsAndExtras(currentBranch)
  const payload: DB = {
    ...db,
    ...extras,
    exportedAt: new Date().toISOString(),
  }
  return JSON.stringify(payload, null, 2)
}

/** Import JSON hasil export — mengganti seluruh DB & Pengaturan (restore penuh, data identik). */
export function importDBJson(json: string): { ok: boolean; error?: string } {
  if (!isEditAllowed()) {
    return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only) tidak dapat memulihkan database. Silakan login sebagai Editor.' }
  }
  try {
    const parsed = JSON.parse(json)
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.customers)) {
      return { ok: false, error: 'Format JSON tidak valid — bukan file backup ServiceOps.' }
    }
    // Impor ini tindakan sadar pengguna: tandai data bukan seed fallback dan
    // izinkan satu penyimpanan melewati gerbang keselamatan server.
    loadedFromSeedFallback = false
    forceNextSave = true

    // Buat emergency snapshot dari DB saat ini sebelum ditimpa
    try {
      safeStorage.setItem(EMERGENCY_SNAPSHOT_KEY, JSON.stringify({
        timestamp: new Date().toISOString(),
        db,
      }))
    } catch (err) {
      console.warn('Gagal menyimpan emergency snapshot:', err)
    }

    // Pastikan semua tabel ada
    const fresh: DB = {
      version: DB_VERSION,
      seededAt: parsed.seededAt || new Date().toISOString(),
      customers: parsed.customers || [],
      units: parsed.units || [],
      servicePlans: parsed.servicePlans || [],
      partRequirements: parsed.partRequirements || [],
      pendingParts: parsed.pendingParts || [],
      materials: parsed.materials || [],
      mechanics: parsed.mechanics || [],
      serviceMatrix: parsed.serviceMatrix || [],
      editorPin: parsed.editorPin || db.editorPin || '1993',
      serviceExecutions: parsed.serviceExecutions || [],
      waAlertSettings: parsed.waAlertSettings || db.waAlertSettings,
      waSentMap: parsed.waSentMap || db.waSentMap,
      waTemplates: parsed.waTemplates || db.waTemplates,
      fonnteToken: parsed.fonnteToken || db.fonnteToken,
    }
    db = fresh
    persist()

    const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')
    restoreSettingsAndExtrasFromBackup(parsed, currentBranch)

    notify('Database & seluruh konfigurasi berhasil dipulihkan (Restore Full Backup)')
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export function getEditorPin(): string {
  return db.editorPin || ''
}

/**
 * Ganti PIN editor.
 *
 * KENAPA async & lewat server: PIN yang hanya disimpan di db lokal tidak pernah
 * sampai ke server, sehingga login cabang (yang diverifikasi server) tetap memakai
 * PIN lama — user merasa sudah ganti PIN padahal tidak berpengaruh. Sekarang PIN
 * ditulis ke cloud (branch_secrets + branches) dan ke disk cabang sekaligus.
 */
export async function setEditorPin(newPin: string): Promise<{ ok: boolean; error?: string }> {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah PIN.', 'err')
    return { ok: false, error: 'Mode Lihat (Read-Only).' }
  }
  const pin = newPin.trim()
  if (!pin) return { ok: false, error: 'PIN tidak boleh kosong.' }

  const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (pb?.authStore?.token) headers.Authorization = `Bearer ${pb.authStore.token}`
    const bs = getBranchSession()
    if (bs) headers['x-branch-session'] = bs

    const res = await fetch('/api/branch-pin', {
      method: 'POST',
      headers,
      body: JSON.stringify({ branch: currentBranch, pin }),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.ok) {
      const msg = body?.error || `Gagal menyimpan PIN (${res.status})`
      notify(msg, 'err')
      return { ok: false, error: msg }
    }
  } catch (err: any) {
    const msg = String(err?.message || err)
    notify(`Gagal menyimpan PIN: ${msg}`, 'err')
    return { ok: false, error: msg }
  }

  // Salinan lokal untuk tampilan; sumber kebenaran tetap di server.
  db.editorPin = pin
  persist()
  notify('PIN Editor berhasil diperbarui!')
  return { ok: true }
}

// ---------------------------------------------------------------- Execution & Costing Helpers

export function getExecutionForPlan(planId: ID): ServiceExecution | undefined {
  return db.serviceExecutions?.find((e) => e.servicePlanId === planId)
}

export function saveExecution(exec: ServiceExecution): void {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menyimpan eksekusi. Silakan login sebagai Editor.', 'err')
    return
  }
  if (!db.serviceExecutions) db.serviceExecutions = []
  const idx = db.serviceExecutions.findIndex((e) => e.id === exec.id || e.servicePlanId === exec.servicePlanId)
  const updatedExec: ServiceExecution = {
    ...exec,
    updatedAt: nowISO(),
  }
  if (idx >= 0) {
    db.serviceExecutions[idx] = updatedExec
  } else {
    db.serviceExecutions.push(updatedExec)
  }
  markMutatedIds([exec.id, ...(exec.servicePlanId ? [exec.servicePlanId] : [])])

  // Sinkronisasi status plan jika selesai/in-progress
  const plan = db.servicePlans.find((p) => p.id === exec.servicePlanId)
  if (plan) {
    if (exec.stage === 'selesai' && plan.status !== 'done') {
      plan.status = 'done'
      plan.updatedAt = nowISO()
    } else if (exec.stage !== 'selesai' && plan.status === 'done') {
      plan.status = 'in-progress'
      plan.updatedAt = nowISO()
    }
  }

  persist()
  const updatedPlan = plan ? { id: plan.id, status: plan.status, updatedAt: plan.updatedAt } : undefined
  pushDeltaMutation({
    table: 'serviceExecutions',
    op: 'saveExecution',
    item: updatedExec,
    plan: updatedPlan,
  }).catch(() => {})
}

export function calculateExecutionCosts(exec?: ServiceExecution): {
  totalParts: number
  totalLabor: number
  additionalCost: number
  grandTotal: number
} {
  if (!exec) {
    return { totalParts: 0, totalLabor: 0, additionalCost: 0, grandTotal: 0 }
  }

  const totalParts = (exec.partsUsed || []).reduce((sum, p) => sum + (Number(p.qty) || 0) * (Number(p.unitPrice) || 0), 0)
  const totalLabor = (exec.laborCosts || []).reduce((sum, l) => sum + (Number(l.subtotal) || (Number(l.rateValue) || 0) * (Number(l.duration) || 0)), 0)
  const additionalCost = Number(exec.additionalCost) || 0
  const grandTotal = totalParts + totalLabor + additionalCost

  return { totalParts, totalLabor, additionalCost, grandTotal }
}

/** Assign 1 atau lebih mekanik sekaligus ke seluruh plan di area/zona yang sama */
export function batchAssignMechanicToArea(areaZone: string, mechanicIds: ID[], targetDate?: string): number {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menugaskan teknisi. Silakan login sebagai Editor.', 'err')
    return 0
  }
  if (!areaZone || mechanicIds.length === 0) return 0
  // Proteksi: Teknisi harus mekanik (hanya karyawan dengan role Mekanik yang boleh ditugaskan)
  const validMechanicIds = mechanicIds.filter((id) => {
    const m = db.mechanics.find((x) => x.id === id)
    return m && isMechanic(m)
  })
  if (validMechanicIds.length === 0) return 0
  let count = 0
  const cleanZone = areaZone.trim().toLowerCase()

  db.servicePlans = db.servicePlans.map((plan) => {
    const unit = db.units.find((u) => u.id === plan.unitId)
    const planZone = (plan.areaZone || unit?.areaZone || '').trim().toLowerCase()

    if (planZone === cleanZone && plan.status !== 'done') {
      count++
      return {
        ...plan,
        mechanicIds: validMechanicIds,
        mechanicId: validMechanicIds[0],
        ...(targetDate ? { plannedDate: targetDate } : {}),
        updatedAt: nowISO(),
      }
    }
    return plan
  })

  if (count > 0) {
    persist()
    notify(`Berhasil menugaskan mekanik ke ${count} unit di ${areaZone}`)
  }
  return count
}

// ---------------------------------------------------------------- Auto-Backup System Helpers

export interface BackupEntry {
  name: string
  type: 'daily' | 'intraday'
  size: number
  mtime: string
  summary?: {
    plans?: number
    units?: number
    customers?: number
    mechanics?: number
    partRequirements?: number
    matrix?: number
  }
}

export interface BackupListResponse {
  ok: boolean
  daily: BackupEntry[]
  intraday: BackupEntry[]
  totalDaily: number
  totalIntraday: number
  error?: string
}

interface CloudCheckpointItem {
  name: string
  type: 'intraday'
  size: number
  mtime: string
  summary: {
    plans: number
    units: number
    customers?: number
    mechanics?: number
    matrix?: number
    partRequirements?: number
    hasWaSettings?: boolean
  }
  snapshot: DB
}

const CLOUD_CHECKPOINT_PREFIX = 'serviceops:cloud_checkpoints:'

export function getCloudCheckpoints(branchCode: string): CloudCheckpointItem[] {
  try {
    const raw = safeStorage.getItem(`${CLOUD_CHECKPOINT_PREFIX}${branchCode.toUpperCase()}`)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export function saveCloudCheckpoint(branchCode: string, currentDb: DB): { ok: boolean; message?: string } {
  if (!isEditAllowed()) {
    return { ok: false, message: 'Aksi ditolak: Mode Lihat (Read-Only) tidak dapat membuat snapshot.' }
  }
  try {
    const list = getCloudCheckpoints(branchCode)
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    const ss = String(now.getSeconds()).padStart(2, '0')
    const dateStr = now.toISOString().slice(0, 10)
    const name = `checkpoint_${branchCode.toLowerCase()}_${dateStr}_${hh}${mm}${ss}.json`

    const extras = bundleCurrentSettingsAndExtras(branchCode)
    const snapshotPayload: DB = {
      ...currentDb,
      ...extras,
    }
    const str = JSON.stringify(snapshotPayload)

    const item: CloudCheckpointItem = {
      name,
      type: 'intraday',
      size: str.length,
      mtime: now.toISOString(),
      summary: {
        plans: currentDb.servicePlans?.length || 0,
        units: currentDb.units?.length || 0,
        customers: currentDb.customers?.length || 0,
        mechanics: currentDb.mechanics?.length || 0,
        matrix: currentDb.serviceMatrix?.length || 0,
        partRequirements: currentDb.partRequirements?.length || 0,
        hasWaSettings: Boolean(extras.waAlertSettings),
      },
      snapshot: JSON.parse(str),
    }

    const updated = [item, ...list].slice(0, 10)
    safeStorage.setItem(`${CLOUD_CHECKPOINT_PREFIX}${branchCode.toUpperCase()}`, JSON.stringify(updated))
    return { ok: true, message: `⚡ Checkpoint snapshot cloud (${hh}:${mm} WIB) berhasil dibuat!` }
  } catch (err) {
    return { ok: false, message: `Gagal menyimpan snapshot cloud: ${err instanceof Error ? err.message : String(err)}` }
  }
}

export interface BackupStatusResponse {
  ok: boolean
  lastRun: any
  scheduled: { hourly: number; daily: number; weekly: number; pocketbase: number }
  baselines: Array<{ name: string; size: number; mtime: string; summary: any }>
  branches: Array<{ file: string; code: string; size: number; mtime: string; summary: any }>
  quarantine: Array<{ name: string; size: number; mtime: string }>
}

/** Status backup berkala (cron) + ringkasan data tersimpan + daftar karantina. */
export async function fetchBackupStatus(): Promise<BackupStatusResponse | null> {
  try {
    const res = await fetch('/api/backup-status', { headers: await authHeaderAsync() })
    const ct = res.headers.get('content-type') || ''
    if (res.ok && ct.includes('application/json')) {
      return await res.json()
    }
  } catch { /* server lama / offline */ }
  return null
}

export async function fetchBackupList(): Promise<BackupListResponse> {
  const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')
  const localList = getCloudCheckpoints(currentBranch)

  // 1. Ambil daftar backup resmi langsung dari server VPS / host
  try {
    const res = await fetch(`/api/backups?branch=${encodeURIComponent(currentBranch)}`, {
      headers: await authHeaderAsync(),
    })
    const contentType = res.headers.get('content-type') || ''
    if (res.ok && contentType.includes('application/json')) {
      const data: BackupListResponse = await res.json()
      if (data && data.ok) {
        return data
      }
    }
  } catch (e) {
    console.warn('Gagal memuat daftar backup dari server, menggunakan fallback browser storage:', e)
  }

  // 2. Fallback offline jika server tidak dapat dijangkau (khusus sesi hari ini, maks 10)
  const todayStr = new Date().toISOString().slice(0, 10)
  const entries: BackupEntry[] = localList
    .filter((c) => c.name.includes(todayStr) || (c.mtime && c.mtime.startsWith(todayStr)))
    .slice(0, 10)
    .map((c) => ({
      name: c.name,
      type: 'intraday',
      size: c.size,
      mtime: c.mtime,
      summary: c.summary,
    }))
  return { ok: true, daily: [], intraday: entries, totalDaily: 0, totalIntraday: entries.length }
}

export async function createManualCheckpoint(): Promise<{ ok: boolean; message?: string }> {
  if (!isEditAllowed()) {
    return { ok: false, message: 'Aksi ditolak: Mode Lihat (Read-Only) tidak dapat membuat checkpoint.' }
  }
  const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')

  // 1. Simpan langsung ke disk server VPS
  try {
    const res = await fetch(`/api/backups/create-checkpoint?branch=${encodeURIComponent(currentBranch)}`, {
      method: 'POST',
      headers: {
        ...(await authHeaderAsync()),
        ...getUserHeader(),
        ...getBranchSessionHeader(),
      },
    })
    const contentType = res.headers.get('content-type') || ''
    if (res.ok && contentType.includes('application/json')) {
      const data = await res.json()
      // Simpan juga salinan instan di browser sebagai cadangan ganda
      saveCloudCheckpoint(currentBranch, db)
      return data
    }
  } catch (e) {
    console.warn('Pembuatan checkpoint di server gagal/offline, beralih ke penyimpanan lokal browser:', e)
  }

  // Fallback jika server gagal / offline
  return saveCloudCheckpoint(currentBranch, db)
}

export async function restoreFromServerBackup(
  type: 'daily' | 'intraday',
  filename: string,
): Promise<{ ok: boolean; error?: string; data?: DB }> {
  if (!isEditAllowed()) {
    return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only) tidak dapat memulihkan backup. Silakan login sebagai Editor.' }
  }
  try {
    const currentBranch = safeGetItem('serviceops:current_branch', 'PLB')
    // Simpan emergency snapshot lokal sebelum restore
    try {
      safeStorage.setItem(
        EMERGENCY_SNAPSHOT_KEY,
        JSON.stringify({
          timestamp: new Date().toISOString(),
          db,
        }),
      )
    } catch { /* ignore */ }

    const localList = getCloudCheckpoints(currentBranch)
    const matchLocal = localList.find((c) => c.name === filename)

    // 1. Coba pulihkan dari file arsip di server VPS
    try {
      const res = await fetch(`/api/backups/restore?branch=${encodeURIComponent(currentBranch)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(await authHeaderAsync()),
          ...getUserHeader(),
          ...getBranchSessionHeader(),
        },
        body: JSON.stringify({ type, filename, branch: currentBranch }),
      })

      const contentType = res.headers.get('content-type') || ''
      if (res.ok && contentType.includes('application/json')) {
        const result = await res.json()
        if (result.ok && result.data) {
          const fresh: DB = {
            version: DB_VERSION,
            ...result.data,
          }
          db = fresh
          persist()
          restoreSettingsAndExtrasFromBackup(fresh, currentBranch)
          notify(`Database & seluruh pengaturan berhasil dipulihkan dari Server (${filename})`)
          return { ok: true, data: db }
        }
      }
    } catch (e) {
      console.warn('Gagal memulihkan dari server, mencoba fallback browser checkpoint:', e)
    }

    // 2. Fallback: jika file ada di local checkpoint browser
    if (matchLocal?.snapshot) {
      db = { ...matchLocal.snapshot }
      persist()
      restoreSettingsAndExtrasFromBackup(matchLocal.snapshot, currentBranch)
      notify(`Database & seluruh pengaturan berhasil dipulihkan dari Checkpoint Lokal (${filename})`)
      return { ok: true, data: db }
    }

    const res = await fetch(`/api/backups/restore?branch=${encodeURIComponent(currentBranch)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await authHeaderAsync()),
        ...getUserHeader(),
        ...getBranchSessionHeader(),
      },
      body: JSON.stringify({ type, filename, branch: currentBranch }),
    })

    const contentType = res.headers.get('content-type') || ''
    if (!res.ok || !contentType.includes('application/json')) {
      return { ok: false, error: 'Gagal memulihkan data dari server' }
    }

    const result = await res.json()
    if (result.ok && result.data) {
      const fresh: DB = {
        version: DB_VERSION,
        seededAt: result.data.seededAt || new Date().toISOString(),
        customers: result.data.customers || [],
        units: result.data.units || [],
        servicePlans: result.data.servicePlans || [],
        partRequirements: result.data.partRequirements || [],
        pendingParts: result.data.pendingParts || [],
        materials: result.data.materials || [],
        mechanics: result.data.mechanics || [],
        serviceMatrix: result.data.serviceMatrix || [],
        editorPin: result.data.editorPin || db.editorPin || '1993',
        serviceExecutions: result.data.serviceExecutions || [],
        waAlertSettings: result.data.waAlertSettings || db.waAlertSettings,
        waSentMap: result.data.waSentMap || db.waSentMap,
        waTemplates: result.data.waTemplates || db.waTemplates,
        fonnteToken: result.data.fonnteToken || db.fonnteToken,
      }
      db = fresh
      persist()
      restoreSettingsAndExtrasFromBackup(result.data, currentBranch)
      notify(`Database & seluruh pengaturan berhasil dipulihkan dari ${type === 'daily' ? 'Backup Harian' : 'Checkpoint'} (${filename})`)
      return { ok: true, data: db }
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
  return { ok: false, error: 'Respons tidak valid dari server' }
}

/**
 * Pindai dan deteksi otomatis lokasi site & zona operasional aktual untuk seluruh customer
 * serta sinkronkan ke unit-unit terkait di seluruh Indonesia (menyederhanakan alamat jalan panjang jadi nama kota/site bersih).
 */
export function autoDetectAllCustomerSites(targetDb?: DB): { updatedCustomers: number; updatedUnits: number } {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat memperbarui lokasi site.', 'err')
    return { updatedCustomers: 0, updatedUnits: 0 }
  }
  const d = targetDb || db
  let updatedCustomers = 0
  let updatedUnits = 0

  // 1. Petakan cabang unit/plan ke customer ID
  const custBranchMap = new Map<string, string>()
  for (const u of d.units) {
    if (u.customerId && u.branch && !custBranchMap.has(u.customerId)) {
      custBranchMap.set(u.customerId, u.branch.toUpperCase())
    }
  }
  for (const p of d.servicePlans) {
    if (p.unitId && p.branch) {
      const u = d.units.find((unit) => unit.id === p.unitId)
      if (u?.customerId && !custBranchMap.has(u.customerId)) {
        custBranchMap.set(u.customerId, p.branch.toUpperCase())
      }
    }
  }

  // 2. Perbarui lokasi customer: sederhanakan alamat panjang, deteksi site sesungguhnya, dan pastikan memiliki cabang
  d.customers = d.customers.map((c) => {
    let branch = custBranchMap.get(c.id) || (c.branch ? c.branch.toUpperCase() : '')
    if (!branch) {
      const cUnits = d.units.filter((u) => u.customerId === c.id)
      branch = getCustomerBranch(c, cUnits)
    }
    const isHo = HO_JAKARTA_REGEX.test(c.location || '')
    const isLongAddr = LONG_ADDRESS_REGEX.test(c.location || '') || (c.location && c.location.length > 25)
    const isDefaultPlb = !c.location || c.location.trim().toLowerCase() === 'palembang'
    const isSouthSumatraLoc = SOUTH_SUMATRA_LOCATIONS.has(c.location || '')
    const isCrossBranchMismatch = branch === 'BLP' && isSouthSumatraLoc
    const isEtam = c.name.toUpperCase().includes('ETAM BERSAMA')
    const knownGeo = getCustomerSiteGeo(c.name)
    const simplifiedLoc = simplifyLocation(c.location, branch, c.name)
    const needsSimplification = !!simplifiedLoc && simplifiedLoc !== c.location

    // Deteksi jika HO Jakarta, alamat panjang, default Palembang pada cabang non-PLB, cross branch mismatch, kosong, ada site map khusus, atau bisa disederhanakan
    const shouldDetect =
      isEtam ||
      isCrossBranchMismatch ||
      isHo ||
      isLongAddr ||
      needsSimplification ||
      (isDefaultPlb && branch && branch !== 'PLB') ||
      !c.location ||
      !!knownGeo

    let targetLoc = c.location
    let targetZone = c.areaZone
    const targetBranch = c.branch || branch || 'PLB'

    if (shouldDetect) {
      const detected = detectActualSiteLocation(c.name, branch, c.location)
      targetLoc = detected.loc
      targetZone = detected.zone
    }

    if (targetLoc !== c.location || targetZone !== c.areaZone || targetBranch !== c.branch) {
      updatedCustomers++
      return {
        ...c,
        location: targetLoc,
        areaZone: targetZone,
        branch: targetBranch,
      }
    }
    return c
  })

  const custById = new Map(d.customers.map((c) => [c.id, c]))

  // 3. Sinkronkan ke semua unit: bersihkan alamat HO Jakarta, alamat jalan panjang, cross-branch leak, & isi cabang kosong
  d.units = d.units.map((u) => {
    const cust = u.customerId ? custById.get(u.customerId) : undefined
    let uBranch = (u.branch || '').toUpperCase()
    if (!uBranch) {
      uBranch = cust ? getCustomerBranch(cust, [u]) : 'PLB'
    }

    const unitHasHo = HO_JAKARTA_REGEX.test(u.location || '')
    const unitIsLong = LONG_ADDRESS_REGEX.test(u.location || '') || (u.location && u.location.length > 25)
    const unitIsSouthSumatra = SOUTH_SUMATRA_LOCATIONS.has(u.location || '')
    const isCrossBranchMismatch = uBranch === 'BLP' && (unitIsSouthSumatra || !u.location)
    const isEtam = cust?.name.toUpperCase().includes('ETAM BERSAMA')

    let targetLoc = u.location
    let targetZone = u.areaZone

    if (isCrossBranchMismatch || isEtam || unitHasHo || unitIsLong || !u.location) {
      const detected = detectActualSiteLocation(cust?.name, uBranch || 'BLP', u.location)
      targetLoc = detected.loc
      targetZone = detected.zone
    } else if (cust && cust.location && !SOUTH_SUMATRA_LOCATIONS.has(cust.location) && u.location !== cust.location) {
      targetLoc = cust.location
      targetZone = cust.areaZone || normalizeAreaZone(targetLoc, uBranch)
    }

    if (uBranch !== u.branch || (targetLoc && (targetLoc !== u.location || targetZone !== u.areaZone))) {
      updatedUnits++
      return {
        ...u,
        branch: uBranch,
        location: targetLoc || u.location,
        areaZone: targetZone || u.areaZone,
      }
    }
    return u
  })

  const unitById = new Map(d.units.map((u) => [u.id, u]))

  // 4. Sinkronkan ke servicePlans yang lokasinya HO Jakarta, alamat panjang, cross-branch mismatch, atau cabang kosong
  d.servicePlans = d.servicePlans.map((p) => {
    const u = p.unitId ? unitById.get(p.unitId) : undefined
    const cust = u ? custById.get(u.customerId) : (p.customerName ? d.customers.find((c) => c.name.toUpperCase() === p.customerName!.toUpperCase()) : undefined)
    const pBranch = (p.branch || u?.branch || (cust ? getCustomerBranch(cust) : '') || 'PLB').toUpperCase()

    let targetLoc = u?.location || cust?.location || p.location
    let targetZone = u?.areaZone || cust?.areaZone || p.areaZone

    const planHasHo = HO_JAKARTA_REGEX.test(p.location || '')
    const planIsLong = LONG_ADDRESS_REGEX.test(p.location || '') || (p.location && p.location.length > 25)
    const planIsSouthSumatra = SOUTH_SUMATRA_LOCATIONS.has(p.location || '')
    const isCrossBranchMismatch = pBranch === 'BLP' && (planIsSouthSumatra || !p.location)
    const isEtam = (p.customerName || '').toUpperCase().includes('ETAM BERSAMA') || cust?.name.toUpperCase().includes('ETAM BERSAMA')

    if (isCrossBranchMismatch || isEtam || planHasHo || planIsLong || !p.location) {
      if (u && u.location && !SOUTH_SUMATRA_LOCATIONS.has(u.location)) {
        targetLoc = u.location
        targetZone = u.areaZone
      } else {
        const detected = detectActualSiteLocation(cust?.name || p.customerName, pBranch || 'BLP', p.location)
        targetLoc = detected.loc
        targetZone = detected.zone
      }
    }

    if (pBranch !== p.branch || (targetLoc && (targetLoc !== p.location || targetZone !== p.areaZone))) {
      return {
        ...p,
        branch: pBranch,
        location: targetLoc || p.location,
        areaZone: targetZone || p.areaZone,
      }
    }
    return p
  })

  if (updatedCustomers > 0 || updatedUnits > 0) {
    persist()
  }

  return { updatedCustomers, updatedUnits }
}

/**
 * Sinkronisasi cepat 13 unit rental unit Palembang ke database lokal & cloud
 */
export function quickSyncRentalPalembang(): { unitsAdded: number; plansAdded: number; partsAdded: number } {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menyinkronkan rental.', 'err')
    return { unitsAdded: 0, plansAdded: 0, partsAdded: 0 }
  }
  const generated = buildRentalEntities(PALEMBANG_RENTAL_RAW_DATA, 'PLB')
  const stats = applyRentalData(db, generated)
  persist()
  return stats
}

/**
 * Import file Excel Rental Fleet (misal: 00. Plan PS Sept 2026.xlsx) untuk cabang tertentu
 */
export function importRentalExcelData(workbook: any, targetBranch = 'PLB'): RentalImportResult {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengimpor rental.', 'err')
    return {
      units: [],
      plans: [],
      parts: [],
      customer: { id: '', name: '', code: '' } as any,
      branch: targetBranch,
      totalRows: 0,
    }
  }
  let targetWs = workbook.Sheets['PLAN PS Rental 2026'] || workbook.Sheets['Plan PS Rental 2026'] || workbook.Sheets['Rental']
  if (!targetWs) {
    for (const name of workbook.SheetNames) {
      if (name.toLowerCase().includes('rental')) {
        targetWs = workbook.Sheets[name]
        break
      }
    }
  }
  if (!targetWs) {
    targetWs = workbook.Sheets[workbook.SheetNames[0]]
  }
  const result = parseRentalWorksheet(targetWs, targetBranch)
  // Jaring pengaman: file tidak terbaca (sheet/format salah/kosong) — JANGAN timpa data existing.
  if (result.warning || (Array.isArray(result.units) && result.units.length === 0)) {
    return {
      ...result,
      warning: result.warning || 'Tidak ada unit rental terbaca dari file. Import dibatalkan, data existing tidak diubah.',
    }
  }
  applyRentalData(db, result)
  if (db.stockPplb && Object.keys(db.stockPplb).length > 0) {
    reallocatePplbStockToAllPlans(db)
  }
  persist()
  return result
}

/**
 * Menyimpan data Service Matrix baru ke database (mode Ganti Semua),
 * menjaga master data Rental Fleet tetap utuh, memperbarui master material,
 * dan secara opsional menyelaraskan suku cadang ke plan servis terbuka.
 */
export function importServiceMatrixData(
  newFamilies: ServiceMatrixEntry[],
  autoSyncPlans: boolean = true
): {
  success: boolean
  message: string
  stats: {
    totalFamilies: number
    totalModels: number
    totalParts: number
    newMaterialsCount: number
    syncedPlansCount: number
  }
} {
  if (!isEditAllowed()) {
    notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengimpor Service Matrix. Silakan login sebagai Editor.', 'err')
    return {
      success: false,
      message: 'Aksi ditolak: Mode Read-Only',
      stats: {
        totalFamilies: 0,
        totalModels: 0,
        totalParts: 0,
        newMaterialsCount: 0,
        syncedPlansCount: 0,
      },
    }
  }

  // Backup Rental Fleet jika ada sebelumnya agar tidak hilang
  const existingRentalFleet = (db.serviceMatrix || []).find(
    (m) => (m.productFamily || '').toLowerCase() === 'rental fleet' || m.id === 'sm_rental_fleet'
  )

  const finalFamilies: ServiceMatrixEntry[] = [...newFamilies]

  // Jika di file Excel yang diunggah belum ada Rental Fleet, pertahankan Rental Fleet
  const hasRentalInNew = finalFamilies.some(
    (m) => (m.productFamily || '').toLowerCase() === 'rental fleet' || m.id === 'sm_rental_fleet'
  )
  if (!hasRentalInNew && existingRentalFleet) {
    finalFamilies.push(existingRentalFleet)
  }

  // Terapkan ke db.serviceMatrix (MODE GANTI TOTAL: seluruh matrix diganti dengan data file baru)
  db.serviceMatrix = finalFamilies

  // Catat waktu mutasi aktif agar perbandingan lokal vs cloud memenangkan data ini
  lastLocalMutationAt = Date.now()

  // Pastikan Rental Matrix dan id unik baris terpasang aman
  ensureRentalMatrix(db)
  for (const fam of db.serviceMatrix) {
    ensureMatrixRowIds(fam)
  }

  // Update master data materials jika ada part number baru
  if (!Array.isArray(db.materials)) {
    db.materials = []
  }
  const existingMatMap = new Map(db.materials.map((m) => [m.code || m.material, m]))
  let nextMatId = db.materials.length + 1
  let newMaterialsCount = 0

  for (const fam of db.serviceMatrix) {
    for (const r of fam.rows || []) {
      if (r.material && !existingMatMap.has(r.material)) {
        const item = {
          id: `mat_${nextMatId++}`,
          code: r.material,
          material: r.material,
          description: r.description || r.material,
        }
        existingMatMap.set(r.material, item)
        db.materials.push(item)
        newMaterialsCount++
      }
    }
  }

  // Persist ke storage, disk, dan PocketBase
  persist(true, { forceOverwrite: true })

  // Sinkronisasi suku cadang plan servis terbuka (jika opsi dipilih)
  let syncedPlansCount = 0
  if (autoSyncPlans) {
    try {
      syncedPlansCount = syncAllOpenPlansWithMatrix()
    } catch (e) {
      console.warn('Auto sync plans error:', e)
    }
  }

  const allModels = new Set<string>()
  db.serviceMatrix.forEach((f) => f.rows?.forEach((r) => r.unitModel && allModels.add(r.unitModel)))
  const totalParts = db.serviceMatrix.reduce((acc, f) => acc + (f.rows?.length || 0), 0)

  const msg = `Berhasil memperbarui Service Matrix (${db.serviceMatrix.length} Family, ${allModels.size} Model Unit, ${totalParts} Baris Part).`
  notify(msg)

  return {
    success: true,
    message: msg,
    stats: {
      totalFamilies: db.serviceMatrix.length,
      totalModels: allModels.size,
      totalParts,
      newMaterialsCount,
      syncedPlansCount,
    },
  }
}

