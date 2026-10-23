// Label lookups — every page resolves ids to names through DB state.
import type { DB, Customer, ServicePlan, Unit } from './types'
import type { HorizonKey } from './rules'
import { HORIZON_LABEL, HORIZON_ORDER } from './rules'
import { getCustomerAliases, getCustomerCode } from './customerColors'

/**
 * Fast O(1) Lookup Cache keyed by DB object reference.
 * Prevents repeating thousands of linear array searches and regex normalizations per render.
 * Automatically garbage collected when DB reference changes.
 */
export interface FastLookupCache {
  unitById: Map<string, Unit>
  unitBySerial: Map<string, Unit>
  customerById: Map<string, Customer>
  customerByLowerName: Map<string, Customer>
  customerByNormName: Map<string, Customer>
  customerByCode: Map<string, Customer>
  mechanicById: Map<string, { id: string; name: string }>
  materialByCode: Map<string, string>
  planUnitCache: WeakMap<ServicePlan, Unit | undefined>
  planCustomerCache: WeakMap<ServicePlan, Customer | undefined>
}

const dbCache = new WeakMap<DB, FastLookupCache>()

export function getFastLookupCache(db: DB): FastLookupCache {
  let cache = dbCache.get(db)
  if (cache) return cache

  const unitById = new Map<string, Unit>()
  const unitBySerial = new Map<string, Unit>()
  if (db.units) {
    for (const u of db.units) {
      unitById.set(u.id, u)
      if (u.serial && u.serial.trim()) {
        unitBySerial.set(u.serial.trim().toUpperCase(), u)
      }
    }
  }

  const customerById = new Map<string, Customer>()
  const customerByLowerName = new Map<string, Customer>()
  const customerByNormName = new Map<string, Customer>()
  const customerByCode = new Map<string, Customer>()
  if (db.customers) {
    for (const c of db.customers) {
      customerById.set(c.id, c)
      if (c.name) {
        const lower = c.name.trim().toLowerCase()
        customerByLowerName.set(lower, c)
        const norm = normalizeCustomerName(c.name)
        if (norm) customerByNormName.set(norm, c)
      }
      if (c.code && c.code.trim()) {
        customerByCode.set(c.code.trim().toUpperCase(), c)
      }
    }
  }

  const mechanicById = new Map<string, { id: string; name: string }>()
  if (db.mechanics) {
    for (const m of db.mechanics) {
      mechanicById.set(m.id, m)
    }
  }

  const materialByCode = new Map<string, string>()
  if (db.materials) {
    for (const m of db.materials) {
      materialByCode.set(m.code, m.description)
    }
  }

  cache = {
    unitById,
    unitBySerial,
    customerById,
    customerByLowerName,
    customerByNormName,
    customerByCode,
    mechanicById,
    materialByCode,
    planUnitCache: new WeakMap(),
    planCustomerCache: new WeakMap(),
  }

  dbCache.set(db, cache)
  return cache
}

/**
 * Normalisasi nama customer untuk pencarian & grouping tanpa terpecah karena:
 * - "PT." vs "PT" vs "CV"
 * - Tanda baca seperti titik, koma, kurung
 * - Spasi berlebih atau variasi casing
 */
export function normalizeCustomerName(name?: string): string {
  if (!name) return ''
  return name
    .toUpperCase()
    .replace(/^(\(?(PT|CV|UD|PD|KOP|KOPERASI|YAYASAN|PERUM|PERSERO)\.?\)?)\s+/gi, '')
    .replace(/[^A-Z0-9]/g, '')
    .trim()
}

/**
 * Mencari customer di master data db.customers berdasarkan ID, nama lengkap,
 * nama yang dinormalisasi (menghilangkan PT./PT/titik), atau kode/alias.
 */
export function findCustomer(db: DB, nameOrId?: string): Customer | undefined {
  if (!nameOrId) return undefined
  const clean = nameOrId.trim()
  if (!clean) return undefined

  const cache = getFastLookupCache(db)

  // 1. By ID (O(1))
  const byId = cache.customerById.get(clean)
  if (byId) return byId

  // 2. Exact match nama (case-insensitive) (O(1))
  const lower = clean.toLowerCase()
  const byExact = cache.customerByLowerName.get(lower)
  if (byExact) return byExact

  // 3. Normalized match (misal "PT. WAHANA BARA SENTOSA" vs "PT WAHANA BARA SENTOSA") (O(1))
  const norm = normalizeCustomerName(clean)
  if (norm) {
    const byNorm = cache.customerByNormName.get(norm)
    if (byNorm) return byNorm
  }

  // 4. By Customer Code (misal "WBS", "SWP") (O(1))
  const upCode = clean.toUpperCase()
  const byCode = cache.customerByCode.get(upCode)
  if (byCode) return byCode

  // 5. By Known Aliases
  for (const c of db.customers) {
    const aliases = getCustomerAliases(c.name)
    if (aliases.some((a) => a.toUpperCase() === upCode || normalizeCustomerName(a) === norm)) {
      return c
    }
  }

  return undefined
}

/**
 * Mencari unit terkait untuk sebuah ServicePlan:
 * 1. Prioritas unitId jika valid
 * 2. Fallback serial number (mencocokkan serial di db.units)
 * Menggunakan cache O(1).
 */
export function resolvePlanUnit(db: DB, plan: ServicePlan): Unit | undefined {
  const cache = getFastLookupCache(db)
  if (cache.planUnitCache.has(plan)) {
    return cache.planUnitCache.get(plan)
  }

  let unit: Unit | undefined
  if (plan.unitId) {
    unit = cache.unitById.get(plan.unitId)
  }
  if (!unit && plan.serial && plan.serial.trim()) {
    unit = cache.unitBySerial.get(plan.serial.trim().toUpperCase())
  }

  cache.planUnitCache.set(plan, unit)
  return unit
}

/**
 * Menyelesaikan customer resmi (master data) untuk sebuah ServicePlan:
 * - Plan RPL memakai customerName yang eksplisit sebelum customer unit hasil pencocokan serial.
 * - Plan biasa tetap memakai unit.customerId, lalu plan.customerName, lalu unit.customerName.
 * Menggunakan cache O(1).
 */
export function resolvePlanCustomer(db: DB, plan: ServicePlan): Customer | undefined {
  const cache = getFastLookupCache(db)
  if (cache.planCustomerCache.has(plan)) {
    return cache.planCustomerCache.get(plan)
  }

  let cust: Customer | undefined
  const u = resolvePlanUnit(db, plan)
  const isRplSourcingPlan = plan.id.startsWith('plan-rpl-')
  if (isRplSourcingPlan && plan.customerName) {
    cust = findCustomer(db, plan.customerName)
  }
  if (!cust && !isRplSourcingPlan && u?.customerId) {
    cust = cache.customerById.get(u.customerId)
  }
  if (!cust && plan.customerName) {
    cust = findCustomer(db, plan.customerName)
  }
  if (!cust && !isRplSourcingPlan && u && (u as { customerName?: string }).customerName) {
    cust = findCustomer(db, (u as { customerName?: string }).customerName)
  }

  cache.planCustomerCache.set(plan, cust)
  return cust
}

/**
 * Mendapatkan nama customer yang konsisten dan kanonikal untuk ServicePlan
 */
export function getPlanCustomerName(db: DB, plan: ServicePlan): string {
  const c = resolvePlanCustomer(db, plan)
  if (c) return c.name.toUpperCase()
  const u = resolvePlanUnit(db, plan)
  if (u?.customerId) {
    const n = customerName(db, u.customerId)
    if (n && n !== '—' && n !== '?') return n.toUpperCase()
  }
  return (plan.customerName || 'CUSTOMER LAINNYA').toUpperCase()
}

/**
 * Mendapatkan ID customer yang konsisten untuk ServicePlan (digunakan sebagai key grouping)
 */
export function getPlanCustomerKey(db: DB, plan: ServicePlan): string {
  const c = resolvePlanCustomer(db, plan)
  if (c) return c.id
  const u = resolvePlanUnit(db, plan)
  if (u?.customerId) return u.customerId
  const norm = normalizeCustomerName(plan.customerName)
  return norm || (plan.customerName || 'unknown').toUpperCase()
}

export function customerName(db: DB, id?: string): string {
  if (!id) return '—'
  const cache = getFastLookupCache(db)
  const name = cache.customerById.get(id)?.name
  return name ? name.toUpperCase() : '?'
}

export function unitLabel(db: DB, id?: string): string {
  if (!id) return '—'
  const cache = getFastLookupCache(db)
  const u = cache.unitById.get(id)
  return u ? `${u.model} · ${u.serial}` : '?'
}

export function getPlanMechanicIds(p?: { mechanicIds?: string[]; mechanicId?: string } | null): string[] {
  if (!p) return []
  if (p.mechanicIds && p.mechanicIds.length > 0) return p.mechanicIds
  if (p.mechanicId) return [p.mechanicId]
  return []
}

/**
 * Cek apakah karyawan adalah personil Mekanik.
 * Syarat mutlak: Hanya bagian Mekanik yang bisa melakukan service/pekerjaan/penugasan (Teknisi harus mekanik).
 */
export function isMechanic(m?: { role?: string; specialty?: string } | null): boolean {
  if (!m) return false
  const role = (m.role || '').trim().toUpperCase()
  const spec = (m.specialty || '').trim().toUpperCase()
  return role === 'MEKANIK' || role.includes('MEKANIK') || spec === 'MEKANIK' || spec.includes('MEKANIK')
}

export function mechanicName(db: DB, id?: string): string {
  if (!id) return '—'
  const cache = getFastLookupCache(db)
  return cache.mechanicById.get(id)?.name ?? '—'
}

export function mechanicNames(db: DB, ids?: string[]): string {
  if (!ids || ids.length === 0) return '—'
  const cache = getFastLookupCache(db)
  const names: string[] = []
  for (const id of ids) {
    const m = cache.mechanicById.get(id)
    if (m?.name) names.push(m.name)
  }
  return names.length > 0 ? names.join(', ') : '—'
}

export const PART_STATUS_LABEL: Record<string, string> = {
  ready: 'Ready',
  partial: 'Partial',
  'not-ready': 'Not Ready',
  'by-customer': 'By Customer',
}

export function materialName(db: DB, code: string): string {
  const cache = getFastLookupCache(db)
  return cache.materialByCode.get(code) ?? code
}

export function familyFor(db: DB, unitId?: string): string {
  if (!unitId) return ''
  const cache = getFastLookupCache(db)
  return cache.unitById.get(unitId)?.productFamily ?? ''
}

export function horizonLabel(key: HorizonKey): string {
  return HORIZON_LABEL[key]
}

export function horizonList(): HorizonKey[] {
  return HORIZON_ORDER
}
