import { seedDB } from '../src/seed.ts'
import { demoToday } from '../src/demo.ts'
import { addMonths } from '../src/dates.ts'

const db = seedDB()
const today = demoToday()

// Replicate ensureFullChain
const JOB_SEQUENCE = ['FGC', 'PS1', 'PS2', 'PS3']
function ensureFullChain(d: any): boolean {
  let changed = false
  for (const unit of d.units) {
    const unitPlans = d.servicePlans.filter((p: any) => p.unitId === unit.id)
    const jobs = new Set(unitPlans.map((p: any) => (p.job || '').trim().toUpperCase()))
    for (let idx = 0; idx < JOB_SEQUENCE.length; idx++) {
      const nextJob = JOB_SEQUENCE[idx]
      if (jobs.has(nextJob)) continue
      const months = nextJob === 'FGC' ? 0 : nextJob === 'PS1' ? 1 : nextJob === 'PS2' ? 3 : 6
      const lastPlan = unitPlans[unitPlans.length - 1]
      const baseDate = lastPlan ? lastPlan.plannedDate : unit.deliveryDate || today
      d.servicePlans.push({
        id: 'auto-' + Math.random(), unitId: unit.id, job: nextJob, basis: 'time',
        basisLabel: `${nextJob} Plan`, baseDate, plannedDate: addMonths(baseDate, months),
        areaZone: unit.areaZone, location: unit.location, partStatus: 'not-ready',
        status: 'planned', importedFrom: 'import', autoFilled: true,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      })
      unitPlans.push(d.servicePlans[d.servicePlans.length - 1])
      jobs.add(nextJob)
      changed = true
    }
  }
  return changed
}

ensureFullChain(db)
const statuses: Record<string, number> = {}
for (const p of db.servicePlans) statuses[p.status] = (statuses[p.status] || 0) + 1
console.log('total plans:', db.servicePlans.length)
console.log('statuses:', statuses)
console.log('in-progress:', statuses['in-progress'] || 0)