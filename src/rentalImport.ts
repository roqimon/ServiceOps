/**
 * Rental Fleet Import Engine & Synchronization
 * Single Source of Truth for Rental Fleet Maintenance across all branches:
 * - Customer: 'RENTAL' (ID: 'cust-rental')
 * - Basis: 'time' (Waktu 3 Bulan — jadwal dirapikan lagi lewat edit plan bila ada perubahan dari customer)
 * - Service Window: 3 clean plans per unit
 * - Parts: Physical exploded items (NO 'KIT' naming), 12 pcs Air Demineral for Battery PM
 */

import type { DB, Unit, Customer, ServicePlan, PartRequirement } from './types'
import { getRentalPartsForPlan, isBatteryUnit } from './rentalBom'
import { addMonths, todayISO } from './dates'
import { normalizeBranchCode, cleanZoneName, inferProductFamily } from './rules'

const nowISO = (): string => new Date().toISOString()
const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

export const RENTAL_CUSTOMER_ID = 'cust-rental'

export const RENTAL_CUSTOMER: Customer = {
  id: RENTAL_CUSTOMER_ID,
  name: 'RENTAL',
  code: 'RNT',
  location: 'Palembang & Sekitarnya',
  areaZone: 'Sumatera Selatan',
  phone: '0811-7890-1234',
  contact: 'Koordinator Fleet Rental',
  branch: 'PLB',
}

export const PALEMBANG_RENTAL_RAW_DATA = [
  {
    kodeUnit: 'FR0585',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Diesel',
    model: 'FD50AYT-10',
    serial: '138268',
    customer: 'PT United Tractors Tbk',
    lokasi: 'Tanjung Enim',
    planDate1: '2026-09-15',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0654',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Diesel',
    model: 'FD30C-17',
    serial: '347856',
    customer: 'PT Konverta Mitra Abadi',
    lokasi: 'Lampung',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0685',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Diesel',
    model: 'FD50AYT-10',
    serial: '138894',
    customer: 'PT United Tractors Tbk',
    lokasi: 'Tanjung Enim',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0702',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Diesel',
    model: 'FD35YT-10',
    serial: '138960',
    customer: 'PT Konverta Mitra Abadi',
    lokasi: 'Lampung',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0752',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Diesel',
    model: 'FD30T-17',
    serial: '353108',
    customer: 'PT United Tractors Tbk',
    lokasi: 'Palembang',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0828',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Battery',
    model: 'FB25-12',
    serial: '103219',
    customer: 'PT Komatsu Marketing And Support',
    lokasi: 'Palembang',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0830',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Diesel',
    model: 'FD35YT-10',
    serial: '139842',
    customer: 'PT Komatsu Marketing And Support',
    lokasi: 'Palembang',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0832',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Battery',
    model: 'OME100H',
    serial: '6763364',
    customer: 'PT Komatsu Marketing And Support',
    lokasi: 'Palembang',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0833',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Battery',
    model: 'OME100H',
    serial: '6763054',
    customer: 'PT Komatsu Marketing And Support',
    lokasi: 'Palembang',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0834',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Battery',
    model: 'VCE150A',
    serial: '6764246',
    customer: 'PT Komatsu Marketing And Support',
    lokasi: 'Palembang',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR0869',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Gasoline',
    model: 'FG30T-17',
    serial: '360773',
    customer: 'PT Sumber Indah Perkasa',
    lokasi: 'Lampung',
    planDate1: '2026-09-26',
    job1: 'PS2',
    kitPn1: 'RTL-FG25/30T-17-MD2',
  },
  {
    kodeUnit: 'FR1058',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Battery',
    model: 'FB18RL-15',
    serial: '162215',
    customer: 'PT Komatsu Marketing And Support',
    lokasi: 'Palembang',
    planDate1: '2026-09-26',
    job1: 'PM',
    kitPn1: 'No Part',
  },
  {
    kodeUnit: 'FR1152',
    cabang: 'Palembang',
    typeUnit: 'Forklift',
    unitSub: 'Forklift Diesel',
    model: 'FD30C-17',
    serial: '369776',
    customer: 'PT Sumber Indah Perkasa',
    lokasi: 'Lampung',
    planDate1: '2026-09-26',
    job1: 'PS2',
    kitPn1: 'RTL-FD30C-17-MD2',
  },
]

export const BRANCH_NAME_TO_CODE: Record<string, string> = {
  palembang: 'PLB',
  sidrap: 'SDP',
  balikpapan: 'BLP',
  surabaya: 'SBY',
  jakarta: 'JKT',
  samarinda: 'SMD',
  'tebing tinggi': 'TBT',
  tebingtinggi: 'TBT',
  banjarmasin: 'BJM',
  adaro: 'BJM',
  freeport: 'FRP',
  pekanbaru: 'PKB',
  semarang: 'SMG',
}

export interface ParsedRentalRow {
  kodeUnit: string
  cabang: string
  typeUnit: string
  unitSub: string
  model: string
  serial: string
  customer: string
  lokasi: string
  planDate1: string
  job1: string
  kitPn1?: string
  hm?: number
}

export interface RentalImportResult {
  units: Unit[]
  plans: ServicePlan[]
  parts: PartRequirement[]
  customer: Customer
  branch: string
  totalRows: number
  /** Isikan bila file/baris tidak berhasil dibaca — hasilnya KOSONG dan TIDAK boleh ditulis. */
  warning?: string
}

/**
 * Membentuk Entity Unit, 3 Plan Window, dan Part Requirements dari data row rental
 */
export function buildRentalEntities(
  rows: Array<ParsedRentalRow | (typeof PALEMBANG_RENTAL_RAW_DATA)[number]>,
  targetBranch: string
): RentalImportResult {
  const units: Unit[] = []
  const plans: ServicePlan[] = []
  const parts: PartRequirement[] = []
  const now = nowISO()

  for (const r of rows) {
    const serial = String(r.serial).trim()
    const model = r.model.trim()
    const unitId = `u-rtl-${serial}`
    const lokasi = r.lokasi.trim() || 'Palembang'
    const customerSite = r.customer.trim() || 'RENTAL'
    const areaZone = cleanZoneName(lokasi) || cleanZoneName(targetBranch) || 'Sumatera Selatan'

    // Buat Master Unit Rental
    const unit: Unit = {
      id: unitId,
      serial,
      model,
      productFamily: inferProductFamily(model),
      customerId: RENTAL_CUSTOMER_ID,
      branch: targetBranch,
      location: lokasi,
      notes: customerSite,
      areaZone,
      deliveryDate: r.planDate1,
      warrantyStartDate: r.planDate1,
      warrantyEndDate: addMonths(r.planDate1, 12),
      status: 'active',
      serviceBasis: 'time',
      hm: ('hm' in r && typeof r.hm === 'number') ? r.hm : 0,
      hmUpdatedAt: todayISO(),
    }
    units.push(unit)

    // Sequence 3 Plan Window — Rolling Bulanan (+1 bulan antar jadwal)
    // Ritme: PM -> PM -> PS1 -> PM -> PM -> PS2 -> PM -> PM -> PS3 -> PM -> PM -> PS1...
    const job1 = (r.job1 || 'PM').toUpperCase()
    let job2 = 'PM'
    let job3 = 'PS1'

    if (job1 === 'PM') {
      job2 = 'PM'
      job3 = 'PS1'
    } else if (job1 === 'PS2') {
      job2 = 'PM'
      job3 = 'PM' // saat rolling nanti plan ke-4 menjadi PS3
    } else if (job1 === 'PS1') {
      job2 = 'PM'
      job3 = 'PM' // saat rolling nanti plan ke-4 menjadi PS2
    } else if (job1 === 'PS3') {
      job2 = 'PM'
      job3 = 'PM' // saat rolling nanti plan ke-4 menjadi PS1
    }

    const date1 = r.planDate1 || todayISO()
    const date2 = addMonths(date1, 1)
    const date3 = addMonths(date1, 2)

    const unitPlansData = [
      { job: job1, date: date1, kitPn: ('kitPn1' in r ? r.kitPn1 : undefined) },
      { job: job2, date: date2, kitPn: undefined },
      { job: job3, date: date3, kitPn: undefined },
    ]

    unitPlansData.forEach((pd, idx) => {
      const planId = `plan-rtl-${serial}-${idx + 1}`
      const newPlan: ServicePlan = {
        id: planId,
        unitId,
        serial,
        customerName: 'RENTAL',
        job: pd.job,
        basis: 'time',
        basisLabel: `${pd.job} Rental (Bulanan)`,
        baseDate: date1,
        plannedDate: pd.date,
        areaZone,
        location: lokasi,
        branch: targetBranch,
        partStatus: 'not-ready',
        status: 'planned',
        importedFrom: 'import',
        autoFilled: false,
        createdAt: now,
        updatedAt: now,
      }
      plans.push(newPlan)

      // Part Requirements
      const reqParts = getRentalPartsForPlan({
        job: pd.job,
        model,
        unitSub: r.unitSub,
        kitPn: pd.kitPn,
      })

      reqParts.forEach((rp, partIdx) => {
        parts.push({
          id: `req-rtl-${serial}-${idx + 1}-${partIdx + 1}`,
          servicePlanId: planId,
          material: rp.material,
          description: rp.description,
          qty: rp.qty,
          uom: rp.uom || 'PC',
          status: 'pending',
          itc: rp.itc,
        })
      })
    })
  }

  return {
    units,
    plans,
    parts,
    customer: RENTAL_CUSTOMER,
    branch: targetBranch,
    totalRows: rows.length,
  }
}

/** Plan rental yang TIDAK boleh dihapus/ditimpa saat re-import: fakta historis yang sudah
 *  berkomitmen (selesai, punya WO / execution / part dipesan) atau dibuat manual. */
function isProtectedRentalPlan(
  p: ServicePlan,
  execPlanIds: Set<string>,
  committedPartPlanIds: Set<string>,
): boolean {
  return (
    p.status === 'done' ||
    execPlanIds.has(p.id) ||
    committedPartPlanIds.has(p.id) ||
    Boolean(p.workOrderNo) ||
    p.importedFrom === 'manual' ||
    Boolean(p.mechanicIds && p.mechanicIds.length > 0)
  )
}

/**
 * Terapkan hasil import rental ke dalam database in-memory secara idempotent
 */
export function applyRentalData(
  targetDb: DB,
  imported: { units: Unit[]; plans: ServicePlan[]; parts: PartRequirement[]; customer: Customer }
): { unitsAdded: number; plansAdded: number; partsAdded: number } {
  // 1. Pastikan customer RENTAL ada
  if (!Array.isArray(targetDb.customers)) targetDb.customers = []
  const existingCustIdx = targetDb.customers.findIndex((c) => c.id === RENTAL_CUSTOMER_ID || ['customer rental', 'rental'].includes(c.name.trim().toLowerCase()))
  if (existingCustIdx >= 0) {
    targetDb.customers[existingCustIdx] = { ...targetDb.customers[existingCustIdx], ...imported.customer }
  } else {
    targetDb.customers.push(imported.customer)
  }

  // 2. Upsert Units
  if (!Array.isArray(targetDb.units)) targetDb.units = []
  const importedSerials = new Set(imported.units.map((u) => u.serial.trim().toUpperCase()))
  let unitsAdded = 0

  for (const u of imported.units) {
    const snUpper = u.serial.trim().toUpperCase()
    const idx = targetDb.units.findIndex((eu) => eu.serial.trim().toUpperCase() === snUpper)
    if (idx >= 0) {
      targetDb.units[idx] = {
        ...targetDb.units[idx],
        ...u,
        serviceBasis: 'time',
        customerId: RENTAL_CUSTOMER_ID,
      }
    } else {
      targetDb.units.push(u)
      unitsAdded++
    }
  }

  // 3. Bersihkan plan lama milik unit-unit rental ini dan ganti dengan 3 plan window baru.
  //    JANGAN sentuh plan terlindungi (status done / ada WO / eksekusi / part dipesan / manual):
  //    fakta historis yang sudah dikerjakan TIDAK boleh ditimpa ulang oleh re-import.
  //    Plan import yang id-nya bentrok dengan plan terlindungi di-remap ke id baru supaya
  //    eksekusi & part lama tetap menunjuk ke plan historis yang benar.
  if (!Array.isArray(targetDb.servicePlans)) targetDb.servicePlans = []
  const execPlanIds = new Set(
    (targetDb.serviceExecutions || []).filter((e) => e.servicePlanId).map((e) => e.servicePlanId!),
  )
  const committedPartPlanIds = new Set(
    targetDb.partRequirements
      .filter((pr) => pr.servicePlanId && (pr.status === 'ordered' || pr.status === 'received'))
      .map((pr) => pr.servicePlanId!),
  )
  const existingSerialPlans = targetDb.servicePlans.filter(
    (p) => p.serial && importedSerials.has(p.serial.trim().toUpperCase()),
  )
  const oldPlanIds = new Set(existingSerialPlans.map((p) => p.id))
  const protectedPlanIds = new Set(
    existingSerialPlans.filter((p) => isProtectedRentalPlan(p, execPlanIds, committedPartPlanIds)).map((p) => p.id),
  )

  // Remap id plan import yang bentrok dengan plan terlindungi -> id baru (acak, tidak deterministic)
  const idRemap = new Map<string, string>()
  const finalImportedPlans = imported.plans.map((p) => {
    if (protectedPlanIds.has(p.id)) {
      const newIdStr = newId()
      idRemap.set(p.id, newIdStr)
      return { ...p, id: newIdStr }
    }
    return p
  })

  // Pertahankan plan terlindungi, sisakan plan lama NON-terlindungi (akan diganti window baru)
  const keptProtectedPlans = targetDb.servicePlans.filter((p) => protectedPlanIds.has(p.id))
  const newSerialPlans = [...keptProtectedPlans, ...finalImportedPlans]
  targetDb.servicePlans = [
    ...targetDb.servicePlans.filter((p) => !oldPlanIds.has(p.id)),
    ...newSerialPlans,
  ]

  // 4. Bersihkan part lama milik plan rental yang benar-benar diganti (bukan yang terlindungi),
  //    lalu tambahkan rincian fisik baru. Eksekusi/WO/part lama tetap menunjuk ke plan historis.
  if (!Array.isArray(targetDb.partRequirements)) targetDb.partRequirements = []
  const partsForProtected = targetDb.partRequirements.filter(
    (pr) => pr.servicePlanId && protectedPlanIds.has(pr.servicePlanId),
  )
  const finalImportedParts = imported.parts.map((pr) => {
    if (pr.servicePlanId && idRemap.has(pr.servicePlanId)) {
      return { ...pr, servicePlanId: idRemap.get(pr.servicePlanId)! }
    }
    return pr
  })
  targetDb.partRequirements = [
    ...targetDb.partRequirements.filter(
      (pr) => !pr.servicePlanId || (!oldPlanIds.has(pr.servicePlanId) && !idRemap.has(pr.servicePlanId)),
    ),
    ...partsForProtected,
    ...finalImportedParts,
  ]

  return {
    unitsAdded,
    plansAdded: imported.plans.length,
    partsAdded: imported.parts.length,
  }
}

/**
 * Idempotent Auto-Migration: Pastikan 13 unit rental Palembang selalu ada di DB
 * jika cabang aktif adalah Palembang dan belum memiliki unit rental.
 */
export function ensurePalembangRentalFleet(targetDb: DB, branchCode = 'PLB'): boolean {
  if (!targetDb || !Array.isArray(targetDb.units)) return false
  // JANGAN auto-inject jika database unit sedang kosong (misal setelah Clear Data oleh user)
  if (targetDb.units.length === 0) return false
  const code = normalizeBranchCode(branchCode) || branchCode.toUpperCase()
  if (code !== 'PLB' && code !== 'HO') return false

  const hasRental = targetDb.units.some(
    (u) => u.customerId === RENTAL_CUSTOMER_ID || (u.serial && ['138268', '347856', '138894', '138960', '353108'].includes(u.serial))
  )

  if (hasRental) return false

  const generated = buildRentalEntities(PALEMBANG_RENTAL_RAW_DATA, 'PLB')
  applyRentalData(targetDb, generated)
  return true
}
