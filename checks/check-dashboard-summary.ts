import assert from 'node:assert/strict'
import { summarizeReadiness, summarizeMaterials, dashboardLinkParams, scopeDashboardData } from '../src/utils/dashboardSummary.ts'
import type { DB } from '../src/types.ts'

const plans = [
  { id: 'a', status: 'planned', partStatus: 'ready' },
  { id: 'b', status: 'in-progress', partStatus: 'partial' },
  { id: 'c', status: 'planned', partStatus: 'by-customer' },
  { id: 'd', status: 'planned', partReady: false },
  { id: 'e', status: 'done', partStatus: 'ready' },
  { id: 'f', status: 'planned', partReady: true },
]
const before = JSON.stringify(plans)
assert.deepEqual(summarizeReadiness(plans), { total: 5, ready: 2, partial: 1, 'not-ready': 1, 'by-customer': 1 })
assert.equal(JSON.stringify(plans), before, 'summary must not mutate source plans')
assert.equal(summarizeReadiness([]).total, 0)

const materials = summarizeMaterials([
  { plan: { id: 'p1' }, customerDisplayName: 'Customer A', parts: [
    { material: ' oil ', description: 'Oil', qty: 2, uom: 'Liter' },
    { material: 'filter', description: 'Filter', qty: 1, uom: 'PC' },
  ] },
  { plan: { id: 'p2' }, customerDisplayName: 'Customer B', parts: [
    { material: 'OIL', description: 'Oil', qty: 3, uom: 'Liter' },
    { material: 'OIL', description: 'Oil drum', qty: 1, uom: 'Drum' },
  ] },
])
assert.equal(materials.length, 3, 'different units must never be added together')
const oil = materials.find(p => p.material === 'OIL' && p.uom === 'LITER')!
assert.equal(oil.qty, 5)
assert.equal(oil.planCount, 2)
assert.equal(oil.customerCount, 2)
assert.deepEqual(summarizeMaterials([]), [])
const link = dashboardLinkParams('year', 2026, 11, 'BLP')
assert.equal(link.get('from'), 'dashboard')
assert.equal(link.get('dashboardBranch'), 'BLP')
assert.equal(link.get('year'), '2026')
assert.equal(link.has('month'), false)
const branchDb = { servicePlans: [{ id: 'a', branch: 'PLB' }, { id: 'b', branch: 'BLP' }] } as DB
assert.deepEqual(scopeDashboardData(branchDb, 'BLP').servicePlans.map(p => p.id), ['b'])
assert.equal(scopeDashboardData(branchDb, null), branchDb)
assert.equal(branchDb.servicePlans.length, 2)
console.log('Dashboard summary: partition, legacy readiness, empty state, immutable data and mixed-unit aggregation passed.')
