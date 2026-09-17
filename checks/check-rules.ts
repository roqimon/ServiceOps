import { addDays, addMonths, startOfWeek } from '../src/dates.ts'
import { horizonFor, aggregateLines, nextPlanTemplate, computePlannedDate } from '../src/rules.ts'
import { seedDB } from '../src/seed.ts'

const assert = (cond: boolean, msg: string) => { if (!cond) { console.error('FAIL:', msg); process.exit(1) } }

// fundamentals
assert(addDays('2026-08-30', 7) === '2026-09-06', 'addDays +7')
assert(addMonths('2026-01-30', 1) === '2026-02-28', 'addMonths clamps Jan->Feb')
assert(addMonths('2026-08-30', 6) === '2027-02-28', 'addMonths +6 clamps')
assert(startOfWeek('2026-08-30') === '2026-08-24', 'startOfWeek Sunday->Monday')

// horizon rules (spec: <today = overdue; then whole-week windows from startOfWeek)
const today = '2026-08-30' // Sunday
const ws = startOfWeek(today) // 2026-08-24
assert(horizonFor(addDays(ws, 0), today) === 'overdue', 'monday of this week (past) = overdue')
assert(horizonFor('2026-08-29', today) === 'overdue', 'yesterday = overdue')
assert(horizonFor(today, today) === 'thisWeek', 'today = thisWeek')
assert(horizonFor(addDays(today, 7), today) === 'week2', 'next sunday (ws+13) = week2')
assert(horizonFor(addDays(ws, 8), today) === 'week2', 'next monday = week2')
assert(horizonFor(addDays(ws, 15), today) === 'week3', 'week3')
assert(horizonFor(addDays(ws, 22), today) === 'week4', 'week4')
assert(horizonFor(addDays(ws, 30), today) === 'later', 'later')

// aggregation
const lines = aggregateLines([
  { material: 'A', description: 'X', qty: 2 },
  { material: 'B', description: 'Y', qty: 1 },
  { material: 'A', description: 'X', qty: 3 },
])
assert(lines.length === 2 && lines.find(l => l.material === 'A')?.qty === 5, 'material A summed')

// seed + template
const db = seedDB()
assert(db.units.length > 0 && db.servicePlans.length > 0 && db.serviceMatrix.length >= 4, 'seed shape')
assert(db.moms.length === 3 && db.momActions.length >= 8, 'seed MOM')
const freshUnit = { id: 'u-new', customerId: 'c1', model: 'MX5100', serial: 'MX-NEW', productFamily: 'Kubota', deliveryDate: '2026-08-25', hm: 0, hmUpdatedAt: '2026-08-25' }
const tpl = nextPlanTemplate(db, freshUnit)
assert(tpl.job === 'FGC' && tpl.plannedDate === '2026-08-25', 'no-plan unit -> FGC = Delivery')
assert(tpl.basis === 'time', 'FGC basis = time')

// Next plan intervals: PS1 +1 bln, PS2 +3 bln, PS3 +6 bln dari pekerjaan sebelumnya
const mockDbWithFgc = { ...db, servicePlans: [...db.servicePlans, { id: 'p-fgc', unitId: 'u-new', job: 'FGC', basis: 'time' as const, plannedDate: '2026-08-25', status: 'planned' as const, partStatus: 'ready' as const }] }
const tplPs1 = nextPlanTemplate(mockDbWithFgc, freshUnit)
assert(tplPs1.job === 'PS1' && tplPs1.plannedDate === '2026-09-25', 'PS1 -> +1 bln dari FGC')

const mockDbWithPs1 = { ...mockDbWithFgc, servicePlans: [...mockDbWithFgc.servicePlans, { id: 'p-ps1', unitId: 'u-new', job: 'PS1', basis: 'time' as const, plannedDate: '2026-09-25', status: 'planned' as const, partStatus: 'ready' as const }] }
const tplPs2 = nextPlanTemplate(mockDbWithPs1, freshUnit)
assert(tplPs2.job === 'PS2' && tplPs2.plannedDate === '2026-12-25', 'PS2 -> +3 bln dari PS1')

const mockDbWithPs2 = { ...mockDbWithPs1, servicePlans: [...mockDbWithPs1.servicePlans, { id: 'p-ps2', unitId: 'u-new', job: 'PS2', basis: 'time' as const, plannedDate: '2026-12-25', status: 'planned' as const, partStatus: 'ready' as const }] }
const tplPs3 = nextPlanTemplate(mockDbWithPs2, freshUnit)
assert(tplPs3.job === 'PS3' && tplPs3.plannedDate === '2027-06-25', 'PS3 -> +6 bln dari PS2')

// computePlannedDate: time clamps month-end; hm projects by hours/day
assert(computePlannedDate({ basis: 'time', baseDate: '2026-01-31', intervalMonths: 1 }, freshUnit) === '2026-02-28', 'time basis clamps Jan->Feb')
const hmUnit = { ...freshUnit, hm: 800 }
assert(computePlannedDate({ basis: 'hm', baseDate: '', hmInterval: 1000, hoursPerDay: 8 }, hmUnit, '2026-08-30') === '2026-09-29', 'hm projection 200h @ 8/day·6d/wk = 30d')
assert(computePlannedDate({ basis: 'hm', baseDate: '2026-09-01', hmInterval: 1000, hoursPerDay: 8, daysPerWeek: 7 }, hmUnit) === '2026-09-26', 'hm projection 200h @ 8/day·7d/wk = 25d')
assert(computePlannedDate({ basis: 'hm', baseDate: '2026-09-10', hmInterval: 1000, hoursPerDay: 8, daysPerWeek: 7 }, hmUnit) === '2026-10-05', 'hm baseDate edit shifts plannedDate')
const usedUnit = { ...freshUnit, hm: 1232 }
assert(computePlannedDate({ basis: 'hm', baseDate: '2026-08-29', hmInterval: 250, hoursPerDay: 5, daysPerWeek: 5 }, usedUnit) === '2026-11-07', 'smart hm interval: 250h @ 5/day·5d/wk = 70d from 29/08 -> 07/11')
const mxUnit = { ...freshUnit, hm: 50 }
assert(computePlannedDate({ basis: 'hm', baseDate: '2026-09-01', hmInterval: 150, hoursPerDay: 5, daysPerWeek: 5 }, mxUnit) === '2026-10-13', '+Hour Meter: 150h @ 25h/wk = 42d from 01/09 -> 13/10')

// MOM multi-PIC tersimpan sebagai array
assert(db.momActions.some((a) => Array.isArray(a.pic) && a.pic && a.pic.length >= 2), 'mom pic arrays')

// ensure horizon partitions all open plans
import { serviceStats, HORIZON_ORDER } from '../src/rules.ts'
const s = serviceStats(db)
const openCount = db.servicePlans.filter(p => p.status !== 'done').length
const bucketSum = HORIZON_ORDER.reduce((sum, h) => sum + s.byHorizon[h], 0)
assert(bucketSum === openCount, `horizon partitions all open plans (${bucketSum} vs ${openCount})`)

// ensure status hierarchy on importBulkData: higher status always wins (done > in-progress > planned)
import { importBulkData } from '../src/db.ts'
const testUnit = db.units[0]
const planToDone = db.servicePlans.find((p) => p.unitId === testUnit.id)!
planToDone.status = 'done'
const origId = planToDone.id

// 1. Upload row with same SN and job but status 'planned' -> should keep 'done' and preserve ID
importBulkData([
  {
    serial: testUnit.serial,
    model: testUnit.model,
    customerName: 'Test Customer',
    job: planToDone.job,
    status: 'planned',
    planDate: '2026-10-15',
  },
], 'merge', false)
const afterImport1 = db.servicePlans.find((p) => p.unitId === testUnit.id && p.job === planToDone.job)!
assert(afterImport1.id === origId, 'import preserves existing plan ID')
assert(afterImport1.status === 'done', 'import keeps done status when incoming is planned')

// 2. Upload row with higher status 'done' when existing is 'planned' -> should upgrade to 'done'
const planPlanned = db.servicePlans.find((p) => p.unitId === testUnit.id && p.status === 'planned')
if (planPlanned) {
  const planPlannedId = planPlanned.id
  importBulkData([
    {
      serial: testUnit.serial,
      model: testUnit.model,
      customerName: 'Test Customer',
      job: planPlanned.job,
      status: 'done',
      planDate: '2026-10-20',
    },
  ], 'merge', false)
  const afterImport2 = db.servicePlans.find((p) => p.id === planPlannedId)!
  assert(afterImport2.status === 'done', 'import upgrades planned to done when incoming is done')
}

console.log('✅ ALL BUSINESS RULE CHECKS PASSED')
process.exit(0)
