import type { DB, ServicePlan, Unit, Customer, PartRequirement, PartStatus } from './types'
import { resolvePlanUnit, resolvePlanCustomer, customerName } from './selectors'
import { getAreaZoneOfPlan, getMatrixPartsForPlan, cleanModel, effDate } from './rules'
import { addDays, startOfWeek } from './dates'

export type PeriodBucket = 'all' | 'overdue' | 'thisWeek' | 'beli' | 'w2' | 'w3' | 'w4' | 'nextmonth' | 'done'

export function periodBucketOf(d: string, today: string, status?: string): Exclude<PeriodBucket, 'all'> {
  if (status === 'done') return 'done'
  if (d < today) return 'overdue'
  const ws = startOfWeek(today)
  if (d < addDays(ws, 7)) return 'thisWeek'
  if (d < addDays(ws, 14)) return 'w2'
  if (d < addDays(ws, 21)) return 'w3'
  if (d < addDays(ws, 28)) return 'w4'
  return 'nextmonth'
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
  for (const r of db.partRequirements) {
    const list = partsByPlanId.get(r.servicePlanId)
    if (list) {
      list.push(r)
    } else {
      partsByPlanId.set(r.servicePlanId, [r])
    }
  }

  // Lookup data Matrix Part global berdasarkan Material (PN) untuk fallback Support, Remarks & UoM
  const matrixLookupByMaterial = new Map<string, { support?: string; remarks?: string; uom?: string }>()
  for (const entry of db.serviceMatrix) {
    if (!entry.rows) continue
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

  return db.servicePlans
    .filter((plan) => plan.status !== 'done')
    .map((plan) => {
      const unit = resolvePlanUnit(db, plan)
      const customer = resolvePlanCustomer(db, plan)
      const custDisplayName = customer?.name || (unit ? customerName(db, unit.customerId) : (plan.customerName || 'Customer Umum'))
      const zone = getAreaZoneOfPlan(db, plan)

      const explicitParts = partsByPlanId.get(plan.id) || []
      const matrixParts = getMatrixPartsForPlan(db, plan, unit)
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
