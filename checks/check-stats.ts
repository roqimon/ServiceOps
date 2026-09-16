import { seedDB } from '../src/seed.ts'
import { serviceStats } from '../src/rules.ts'
import { todayISO } from '../src/dates.ts'

const db = seedDB()
const s = serviceStats(db, todayISO())

// sanity: smoke numbers — 7 units total, some serviced
console.log('totalUnits:', s.totalUnits)
console.log('servicedCount:', s.servicedCount)
console.log('serviceRate%:', s.serviceRate)
console.log('notServiced:', s.notServiced)
console.log('byHorizon:', JSON.stringify(s.byHorizon))
console.log('overduePlans:', s.overduePlans.length)
console.log('readiness:', s.readiness, `(${s.readyOpen.length} ready / ${s.notReadyOpen.length} not)`)
console.log('openMomActions:', s.openMomActions)
console.log('partGapPlans:', s.partGapPlans.length)

const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL:', m); process.exit(1) } }
assert(s.totalUnits === db.units.length, 'total units = seed units')
assert(s.notServiced === s.totalUnits - s.servicedCount, 'not serviced = total - serviced')
// every open plan lands in exactly one horizon bucket
const openCount = db.servicePlans.filter(p => p.status !== 'done').length
const bucketSum = Object.values(s.byHorizon).reduce((a: number, b) => a + (b as number), 0)
console.log('open plans:', openCount, '| bucket sum:', bucketSum)
assert(bucketSum === openCount, 'horizon buckets partition all open plans')
console.log('✅ SERVICE STATS CHECKS PASSED')
process.exit(0)
