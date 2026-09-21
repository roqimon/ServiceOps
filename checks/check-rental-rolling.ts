import { addMonths } from '../src/dates.ts'
import {
  getDB,
  ensureRentalYearOfPlans,
  upsert,
  type ServicePlan,
  type Unit,
} from '../src/db.ts'
import {
  PALEMBANG_RENTAL_RAW_DATA,
  buildRentalEntities,
  applyRentalData,
  RENTAL_CUSTOMER_ID,
} from '../src/rentalImport.ts'

const assert = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error('❌ FAIL:', msg)
    process.exit(1)
  }
}

console.log('--- Testing Rental Rolling 3 Plans & Auto-Cleanup ---')

const db = getDB()

// 1. Initial build & apply
const generated = buildRentalEntities(PALEMBANG_RENTAL_RAW_DATA, 'PLB')
assert(generated.units.length === 13, `Generated 13 units (got ${generated.units.length})`)
assert(generated.plans.length === 39, `Generated 39 plans (got ${generated.plans.length})`)

applyRentalData(db, generated)

const rentalUnits = db.units.filter((u) => u.customerId === RENTAL_CUSTOMER_ID)
assert(rentalUnits.length === 13, `13 rental units in DB (got ${rentalUnits.length})`)

const rentalPlans = db.servicePlans.filter((p) => p.customerName === 'RENTAL')
assert(rentalPlans.length === 39, `39 rental plans in DB (got ${rentalPlans.length})`)

// 2. Interval 1 month check
for (const u of rentalUnits) {
  const plans = db.servicePlans
    .filter((p) => p.unitId === u.id)
    .sort((a, b) => (a.plannedDate || '').localeCompare(b.plannedDate || ''))
  assert(plans.length === 3, `Unit ${u.serial} has 3 plans`)
  assert(plans[1].plannedDate === addMonths(plans[0].plannedDate, 1), `Unit ${u.serial} plan 2 is +1 month`)
  assert(plans[2].plannedDate === addMonths(plans[1].plannedDate, 1), `Unit ${u.serial} plan 3 is +1 month`)
}
console.log('✅ Initial 39 plans & 1-month intervals verified')

// 3. Test Auto-cleanup of excess plans (simulating old 12-month data)
const targetUnit = rentalUnits[0]
const baseDate = targetUnit.deliveryDate || '2026-09-15'
// Add 9 more artificial future plans (total 12)
for (let i = 4; i <= 12; i++) {
  const pId = `plan-fake-${targetUnit.serial}-${i}`
  const pDate = addMonths(baseDate, i - 1)
  db.servicePlans.push({
    id: pId,
    unitId: targetUnit.id,
    serial: targetUnit.serial,
    customerName: 'RENTAL',
    job: i % 3 === 0 ? 'PS2' : 'PM',
    basis: 'time',
    baseDate: pDate,
    plannedDate: pDate,
    status: 'planned',
    partStatus: 'not-ready',
    importedFrom: 'import',
    autoFilled: true,
  })
  db.partRequirements.push({
    id: `req-fake-${i}`,
    servicePlanId: pId,
    material: 'TEST-PART',
    description: 'Test Part',
    qty: 1,
  })
}

const beforeCleanupCount = db.servicePlans.filter((p) => p.unitId === targetUnit.id).length
assert(beforeCleanupCount === 12, `Target unit has 12 plans before cleanup`)

// Run cleanup
const cleaned = ensureRentalYearOfPlans(db, targetUnit)
assert(cleaned === true, `ensureRentalYearOfPlans returned true on cleanup`)

const afterCleanupPlans = db.servicePlans.filter((p) => p.unitId === targetUnit.id)
assert(afterCleanupPlans.length === 3, `Target unit cleaned down to 3 plans (got ${afterCleanupPlans.length})`)

// Check part requirements of cleaned plans are removed
const remainingFakeParts = db.partRequirements.filter((pr) => pr.material === 'TEST-PART')
assert(remainingFakeParts.length === 0, `Orphan part requirements cleanly removed`)
console.log('✅ Auto-cleanup of excess 12-plan data verified')

// 4. Test Auto-Advance when a plan completes ('done')
const plan1 = afterCleanupPlans[0]
plan1.status = 'done'

// Trigger upsert on the completed plan
upsert('servicePlans', plan1)

const afterCompletePlans = db.servicePlans.filter((p) => p.unitId === targetUnit.id)
const activeUpcoming = afterCompletePlans.filter((p) => p.status !== 'done')
const doneCount = afterCompletePlans.filter((p) => p.status === 'done').length

assert(doneCount === 1, `1 plan is marked done`)
assert(activeUpcoming.length === 3, `Still has 3 active upcoming plans after 1 is done (got ${activeUpcoming.length})`)
assert(afterCompletePlans.length === 4, `Total plans for unit is now 4 (1 done + 3 active)`)

// Verify the newly generated plan date is +1 month from the previous 3rd plan
activeUpcoming.sort((a, b) => (a.plannedDate || '').localeCompare(b.plannedDate || ''))
assert(
  activeUpcoming[2].plannedDate === addMonths(activeUpcoming[1].plannedDate, 1),
  `Newly generated plan date is +1 month from previous 3rd plan`,
)
console.log('✅ Auto-advance rolling window upon completion verified')

// 5. Test Idempotency
const idempotencyRun = ensureRentalYearOfPlans(db, targetUnit)
assert(idempotencyRun === false, `Calling again when 3 upcoming plans exist makes no changes (idempotent)`)
const finalCount = db.servicePlans.filter((p) => p.unitId === targetUnit.id).length
assert(finalCount === 4, `Plan count remained stable at 4`)
console.log('✅ Idempotency verified')

console.log('🎉 ALL RENTAL ROLLING TESTS PASSED SUCCESSFULLY!')
