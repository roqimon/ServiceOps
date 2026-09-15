import type { DB, ServicePlan, Unit, Customer, PartRequirement, PartStatus } from './types'
import { resolvePlanUnit, resolvePlanCustomer, customerName } from './selectors'
import { getAreaZoneOfPlan, getMatrixPartsForPlan, cleanModel, effDate } from './rules'
import { addDays, startOfWeek } from './dates'

const RENTAL_CUSTOMER_ID = 'cust-rental'

export type PeriodBucket = 'all' | 'overdue' | 'thisWeek' | 'beli' | 'w1' | 'w2' | 'w3' | 'w4' | 'm1' | 'm2' | 'm3' | 'm4' | 'nextmonth' | 'done'

export function periodBucketOf(d: string, today: string, status?: string): Exclude<PeriodBucket, 'all'> {
  if (status === 'done') return 'done'
  if (d < today) return 'overdue'
  const ws = startOfWeek(today)
  if (d < addDays(ws, 7)) return 'w1'
  if (d < addDays(ws, 14)) return 'w2'
  if (d < addDays(ws, 21)) return 'w3'
  if (d < addDays(ws, 28)) return 'w4'
  if (d < addDays(ws, 56)) return 'm2'
  if (d < addDays(ws, 84)) return 'm3'
  if (d < addDays(ws, 112)) return 'm4'
  return 'nextmonth'
}

/** Evaluasi apakah suatu tanggal/plan memenuhi filter periode aktif (mendukung preset & rentang tanggal A - B) */
export function matchPeriodFilter(d: string, filterValues: string[], today: string, status?: string, urgentPlanIds?: Set<string>, planId?: string): boolean {
  if (!filterValues || filterValues.length === 0 || filterValues.includes('all')) return true

  const isDone = status === 'done'
  const hasDoneFilter = filterValues.includes('done')

  // 1. Plan yang sudah selesai (done) HANYA boleh keluar jika opsi 'done' dipilih (diklik).
  //    Jika 'done' tidak dipilih (misal user hanya pilih 'overdue' atau multi-pilih 'overdue' + 'w1'),
  //    maka plan 'done' WAJIB disembunyikan.
  if (isDone && !hasDoneFilter) {
    return false
  }

  // 2. Jika filter yang dipilih HANYA 'done' (tanpa preset lain),
  //    maka plan yang BUKAN 'done' WAJIB disembunyikan.
  if (!isDone && hasDoneFilter && filterValues.length === 1) {
    return false
  }

  // 3. Jika plan 'done' dan filter 'done' dipilih:
  //    Jika user juga memilih rentang tanggal kustom (range:..), pastikan tanggal plan masuk dalam rentang tersebut.
  if (isDone && hasDoneFilter) {
    const rangeFilters = filterValues.filter((f) => f.includes('..') || f.startsWith('range:'))
    if (rangeFilters.length > 0) {
      return rangeFilters.some((f) => {
        const cleanRange = f.replace(/^range:/, '')
        const [start, end] = cleanRange.split('..')
        if (start && end) return d >= start && d <= end
        if (start) return d >= start
        if (end) return d <= end
        return false
      })
    }
    return true
  }

  // 3b. Jika filter 'urgent' dipilih, cek apakah plan ID ada di set urgent
  if (filterValues.includes('urgent') && planId && urgentPlanIds?.has(planId)) return true

  // 4. Untuk plan aktif (BUKAN 'done'), evaluasi kecocokan dengan filterValues (selain 'done')
  const b = periodBucketOf(d, today, status)
  for (const f of filterValues) {
    if (f === 'done') continue // sudah dievaluasi di atas
    if (f === 'overdue' && b === 'overdue') return true
    if ((f === 'w1' || f === 'thisWeek' || f === 'beli') && (b === 'w1' || b === 'thisWeek' || b === 'beli')) return true
    if (f === 'w2' && b === 'w2') return true
    if (f === 'w3' && b === 'w3') return true
    if (f === 'w4' && b === 'w4') return true
    // M1 = Bulan ini (jumlah dari W1 sampai W4)
    if (f === 'm1' && (b === 'w1' || b === 'w2' || b === 'w3' || b === 'w4' || b === 'm1' || b === 'thisWeek' || b === 'beli')) return true
    if (f === 'm2' && b === 'm2') return true
    if (f === 'm3' && b === 'm3') return true
    if (f === 'm4' && (b === 'm3' || b === 'm4' || b === 'nextmonth')) return true
    if (f === 'nextmonth' && (b === 'nextmonth' || b === 'm2' || b === 'm3' || b === 'm4')) return true

    // Format rentang tanggal: 'range:YYYY-MM-DD..YYYY-MM-DD' atau 'YYYY-MM-DD..YYYY-MM-DD'
    if (f.includes('..') || f.startsWith('range:')) {
      const cleanRange = f.replace(/^range:/, '')
      const [start, end] = cleanRange.split('..')
      if (start && end) {
        if (d >= start && d <= end) return true
      } else if (start && d >= start) {
        return true
      } else if (end && d <= end) {
        return true
      }
    }
  }
  return false
}

export type PlanStatusKey = 'overdue' | 'planned' | 'in-progress' | 'done'
export function planStatusKey(p: ServicePlan, today: string, db?: DB): PlanStatusKey {
  if (p.status === 'done') return 'done'
  if (p.status === 'in-progress') return 'in-progress'
  if ((db ? effDate(db, p, today) : p.plannedDate) < today) return 'overdue'
  return 'planned'
}

export interface PlanWithParts {
  plan: ServicePlan
  unit?: Unit
  customer?: Customer
  customerDisplayName: string
  zone: string
  parts: { material: string; description: string; qty: number; uom?: string; id?: string; support?: string; remarks?: string }[]
  totalQty: number
  uniqueSkuCount: number
  effectiveDate: string
  cleanedModel: string
  periodBucket: Exclude<PeriodBucket, 'all'>
  statusKey: PlanStatusKey
  readinessKey: PartStatus | string
}

export function getPlansWithCalculatedParts(db: DB, today: string): PlanWithParts[] {
  // Pre-index explicit partRequirements by servicePlanId for O(1) instant lookup
  const partsByPlanId = new Map<string, PartRequirement[]>()
  for (const r of (db.partRequirements || [])) {
    const list = partsByPlanId.get(r.servicePlanId)
    if (list) {
      list.push(r)
    } else {
      partsByPlanId.set(r.servicePlanId, [r])
    }
  }

  // Lookup data Matrix Part global berdasarkan Material (PN) untuk fallback Support, Remarks & UoM
  const matrixLookupByMaterial = new Map<string, { support?: string; remarks?: string; uom?: string }>()
  for (const entry of (db.serviceMatrix || [])) {
    if (!entry?.rows) continue
    for (const row of entry.rows) {
      const key = (row.material || '').trim().toUpperCase()
      if (!key) continue
      const existing = matrixLookupByMaterial.get(key)
      if (!existing) {
        matrixLookupByMaterial.set(key, { support: row.support, remarks: row.remarks, uom: row.uom })
      } else {
        if (!existing.support && row.support) existing.support = row.support
        if (!existing.remarks && row.remarks) existing.remarks = row.remarks
        if (!existing.uom && row.uom) existing.uom = row.uom
      }
    }
  }

  return (db.servicePlans || [])
    .filter((plan) => plan && plan.status !== 'done')
    .map((plan) => {
      const unit = resolvePlanUnit(db, plan)
      const customer = resolvePlanCustomer(db, plan)
      const custDisplayName = customer?.name || (unit ? customerName(db, unit.customerId) : (plan.customerName || 'Customer Umum'))
      const zone = getAreaZoneOfPlan(db, plan)
      const isRental = unit?.customerId === RENTAL_CUSTOMER_ID || customer?.id === RENTAL_CUSTOMER_ID
      const partsUnit = isRental && unit ? { ...unit, productFamily: 'Rental Fleet' } : unit

      const explicitParts = partsByPlanId.get(plan.id) || []
      const matrixParts = getMatrixPartsForPlan(db, plan, partsUnit)
      const matrixByMat = new Map(matrixParts.map((mp) => [mp.material.trim().toUpperCase(), mp]))

      let resolvedParts: { material: string; description: string; qty: number; uom?: string; id?: string; support?: string; remarks?: string }[] = []

      if (explicitParts.length > 0) {
        resolvedParts = explicitParts.map((r) => {
          const matKey = (r.material || '').trim().toUpperCase()
          const matched = matrixByMat.get(matKey)
          const fallback = matrixLookupByMaterial.get(matKey)
          return {
            id: r.id,
            material: r.material,
            description: r.description || matched?.description || '',
            qty: r.qty || 1,
            uom: r.uom || (matched as any)?.uom || fallback?.uom || 'PC',
            support: r.support || matched?.support || fallback?.support || '',
            remarks: r.note || matched?.remarks || fallback?.remarks || '',
          }
        })
      } else {
        resolvedParts = matrixParts.map((r, idx) => {
          const matKey = (r.material || '').trim().toUpperCase()
          const fallback = matrixLookupByMaterial.get(matKey)
          return {
            id: `matrix-${plan.id}-${idx}`,
            material: r.material,
            description: r.description,
            qty: r.qty,
            uom: (r as any).uom || fallback?.uom || 'PC',
            support: r.support || fallback?.support || '',
            remarks: r.remarks || fallback?.remarks || '',
          }
        })
      }

      const totalQty = resolvedParts.reduce((s, p) => s + p.qty, 0)
      const uniqueSkuCount = new Set(resolvedParts.map((p) => p.material)).size

      // Rental Fleet: seluruh part service & PM disediakan oleh Bina Pertiwi (tag support seragam).
      // Status kesiapan tetap default 'not-ready' — Ready hanya bila di-update manual oleh user.
      if (isRental) {
        resolvedParts = resolvedParts.map((p) => ({ ...p, support: 'Support By Bina Pertiwi' }))
      }

      const effectiveDate = effDate(db, plan, today)
      const cleanedModel = cleanModel(unit?.model || plan.unitModel || '')
      const periodBucket = periodBucketOf(effectiveDate, today, plan.status)
      const statusKey = planStatusKey(plan, today, db)
      const readinessKey = plan.partStatus || (plan.partReady === true ? 'ready' : 'not-ready')

      return {
        plan,
        unit,
        customer,
        customerDisplayName: custDisplayName,
        zone,
        parts: resolvedParts,
        totalQty,
        uniqueSkuCount,
        effectiveDate,
        cleanedModel,
        periodBucket,
        statusKey,
        readinessKey,
      }
    })
}
