import type { DB } from '../types'
type ReadinessPlan = { status: string; partStatus?: string; partReady?: boolean }
type MaterialPlan = { plan: { id: string }; customerDisplayName: string; parts: { material: string; description: string; qty: number; uom?: string }[] }
export type DashboardMaterial = { material: string; description: string; qty: number; uom: string; planCount: number; customerCount: number }

export function dashboardLinkParams(timeframe: 'month' | 'year' | 'all', year: number, month: number, branch?: string): URLSearchParams {
  const params = new URLSearchParams({ from: 'dashboard' })
  if (timeframe === 'month') params.set('month', `${year}-${String(month + 1).padStart(2, '0')}`)
  if (timeframe === 'year') params.set('year', String(year))
  if (branch) params.set('dashboardBranch', branch)
  return params
}

export function scopeDashboardData(db: DB, branch: string | null): DB {
  if (!branch) return db
  // Preserve relational lookups; only the selected plans enter dashboard drilldowns.
  return { ...db, servicePlans: db.servicePlans.filter(plan => (plan.branch || '').toUpperCase() === branch.toUpperCase()) }
}

export function summarizeReadiness(plans: ReadinessPlan[]) {
  const counts = { total: 0, ready: 0, partial: 0, 'not-ready': 0, 'by-customer': 0 }
  for (const plan of plans) {
    if (plan.status === 'done') continue
    counts.total++
    const key = plan.partStatus || (plan.partReady === true ? 'ready' : 'not-ready')
    if (key === 'ready' || key === 'partial' || key === 'by-customer') counts[key]++
    else counts['not-ready']++
  }
  return counts
}

export function summarizeMaterials(plans: MaterialPlan[]): DashboardMaterial[] {
  const grouped = new Map<string, DashboardMaterial & { plans: Set<string>; customers: Set<string> }>()
  for (const plan of plans) {
    for (const part of plan.parts) {
      const material = part.material.trim().toUpperCase()
      if (!material || material === '—' || !Number.isFinite(part.qty) || part.qty <= 0) continue
      const uom = (part.uom || 'PC').trim().toUpperCase()
      const key = `${material}\u0000${uom}`
      const item = grouped.get(key) || { material, description: part.description, uom, qty: 0, planCount: 0, customerCount: 0, plans: new Set<string>(), customers: new Set<string>() }
      item.qty += part.qty
      item.plans.add(plan.plan.id)
      if (plan.customerDisplayName) item.customers.add(plan.customerDisplayName)
      grouped.set(key, item)
    }
  }
  return [...grouped.values()].map(({ plans, customers, ...item }) => ({ ...item, planCount: plans.size, customerCount: customers.size }))
}
