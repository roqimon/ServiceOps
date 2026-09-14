import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_WA_TEMPLATES,
  applyWATokens,
  formatSafeWhatsAppText,
} from './src/waTemplates.ts'

const db = JSON.parse(fs.readFileSync('data/db_PLB.json', 'utf8'))

function fmtDMY(isoStr) {
  if (!isoStr) return '-'
  const p = isoStr.split('-')
  if (p.length === 3) return `${p[2]}/${p[1]}/${p[0]}`
  return isoStr
}

function getTimeGreeting() {
  const hour = new Date().getHours()
  if (hour >= 5 && hour < 11) return 'Selamat pagi'
  if (hour >= 11 && hour < 15) return 'Selamat siang'
  if (hour >= 15 && hour < 18) return 'Selamat sore'
  return 'Selamat malam'
}

const BRANCH_CITY_MAP = {
  PLB: 'Palembang',
  SDP: 'Sidrap',
  BJM: 'Banjarmasin',
  BLP: 'Balikpapan',
  FRP: 'Freepass',
  JKT: 'Jakarta',
  PKB: 'Pekanbaru',
  SBY: 'Surabaya',
  SMD: 'Samarinda',
  SMG: 'Semarang',
  SPT: 'Sampit',
  TBT: 'Tebing Tinggi',
  HO: 'Kantor Pusat',
}

const today = new Date('2026-09-14')

// 1. OVERDUE
const overduePlans = db.servicePlans.filter(p => p.status !== 'done' && (p.plannedDate || p.effectiveDate) < '2026-09-14')
const plan1 = overduePlans[0]
const unit1 = db.units.find(u => u.id === plan1.unitId)
const cust1 = db.customers.find(c => c.id === (unit1?.customerId || plan1.customerId))
const overdueDays = Math.round((today.getTime() - new Date(plan1.plannedDate || plan1.effectiveDate).getTime()) / 86400000)

const dataOverdue = {
  salam: getTimeGreeting(),
  pic: cust1?.contact || 'Bapak/Ibu',
  customer: cust1?.name || plan1.customerName || 'Customer',
  model: unit1?.model || plan1.unitModel || 'Unit',
  sn: unit1?.serial || plan1.serial || '-',
  job: plan1.job || plan1.serviceType || 'PS',
  tanggal: fmtDMY(plan1.plannedDate || plan1.effectiveDate),
  sisaHari: overdueDays > 0 ? `Lewat ${overdueDays} hari` : 'Hari ini',
  lokasi: cust1?.location || unit1?.location || 'Palembang',
  hm: plan1.hmInterval ? `${plan1.hmInterval} HM` : (unit1?.hm ? `${unit1.hm} HM` : '250 HM'),
  cabang: `Cabang ${BRANCH_CITY_MAP['PLB'] || 'PLB'}`,
}
console.log('--- 1. OVERDUE ---')
console.log(applyWATokens(DEFAULT_WA_TEMPLATES.serviceOverdue, dataOverdue))

// 2. H-7
// Find H-7 plan
const h7Plans = db.servicePlans.filter(p => {
  if (p.status === 'done') return false
  const d = p.plannedDate || p.effectiveDate || ''
  return d >= '2026-09-14' && d <= '2026-09-20'
})
const planH7 = h7Plans[0]
const unitH7 = db.units.find(u => u.id === planH7.unitId)
const custH7 = db.customers.find(c => c.id === (unitH7?.customerId || planH7.customerId))
const h7Days = Math.round((new Date(planH7.plannedDate || planH7.effectiveDate).getTime() - today.getTime()) / 86400000)

const dataH7 = {
  salam: getTimeGreeting(),
  pic: custH7?.contact || 'Bapak/Ibu',
  customer: custH7?.name || planH7.customerName || 'Customer',
  model: unitH7?.model || planH7.unitModel || 'Unit',
  sn: unitH7?.serial || planH7.serial || '-',
  job: planH7.job || planH7.serviceType || 'PS',
  tanggal: fmtDMY(planH7.plannedDate || planH7.effectiveDate),
  sisaHari: h7Days === 0 ? 'Hari ini' : `H-${h7Days} hari lagi`,
  lokasi: custH7?.location || unitH7?.location || 'Palembang',
  hm: planH7.hmInterval ? `${planH7.hmInterval} HM` : (unitH7?.hm ? `${unitH7.hm} HM` : '500 HM'),
  cabang: `Cabang ${BRANCH_CITY_MAP['PLB'] || 'PLB'}`,
}
console.log('\n--- 2. H-7 ---')
console.log(applyWATokens(DEFAULT_WA_TEMPLATES.serviceUpcoming, dataH7))

// 3. H-30
const h30Plans = db.servicePlans.filter(p => {
  if (p.status === 'done') return false
  const d = p.plannedDate || p.effectiveDate || ''
  return d > '2026-09-20' && d <= '2026-10-14'
})
const planH30 = h30Plans[0]
const unitH30 = db.units.find(u => u.id === planH30.unitId)
const custH30 = db.customers.find(c => c.id === (unitH30?.customerId || planH30.customerId))
const h30Days = Math.round((new Date(planH30.plannedDate || planH30.effectiveDate).getTime() - today.getTime()) / 86400000)

// Parts for plan
const partsForPlan = (db.partRequirements || []).filter(pr => pr.servicePlanId === planH30.id || pr.planId === planH30.id)
const partsText = partsForPlan.length > 0
  ? partsForPlan.map(pr => `• ${pr.description || pr.material} (${pr.qty} ${pr.uom || 'pcs'})`).join('\n')
  : '• Filter Oli Mesin (1 pcs)\n• Filter Solar (1 pcs)\n• Oli Mesin Kubota Genuine (10 L)'

const dataH30 = {
  salam: getTimeGreeting(),
  pic: custH30?.contact || 'Bapak/Ibu',
  customer: custH30?.name || planH30.customerName || 'Customer',
  model: unitH30?.model || planH30.unitModel || 'Unit',
  sn: unitH30?.serial || planH30.serial || '-',
  job: planH30.job || planH30.serviceType || 'PS',
  tanggal: fmtDMY(planH30.plannedDate || planH30.effectiveDate),
  sisaHari: `H-${h30Days} hari lagi`,
  lokasi: custH30?.location || unitH30?.location || 'Palembang',
  hm: planH30.hmInterval ? `${planH30.hmInterval} HM` : (unitH30?.hm ? `${unitH30.hm} HM` : '1000 HM'),
  part: partsText,
  cabang: `Cabang ${BRANCH_CITY_MAP['PLB'] || 'PLB'}`,
}
console.log('\n--- 3. H-30 ---')
console.log(applyWATokens(DEFAULT_WA_TEMPLATES.serviceUpcoming30d, dataH30))

// 4. Warranty H-30
const warrantyUnits = db.units.filter(u => {
  const w = u.warrantyEnd || u.warrantyEndDate || ''
  if (!w) return false
  const diff = Math.round((new Date(w).getTime() - today.getTime()) / 86400000)
  return diff >= 0 && diff <= 30
})
const unitW = warrantyUnits[0]
const custW = db.customers.find(c => c.id === unitW.customerId)
const dataW = {
  salam: getTimeGreeting(),
  pic: custW?.contact || 'Bapak/Ibu',
  customer: custW?.name || 'Customer',
  model: unitW.model || 'Unit',
  sn: unitW.serial || '-',
  lokasi: custW?.location || unitW.location || 'Palembang',
  garansi: fmtDMY(unitW.warrantyEnd || unitW.warrantyEndDate),
  cabang: `Cabang ${BRANCH_CITY_MAP['PLB'] || 'PLB'}`,
}
console.log('\n--- 4. WARRANTY ---')
console.log(applyWATokens(DEFAULT_WA_TEMPLATES.warrantyReminder, dataW))

// 5. MOM
const openMoms = (db.momActions || []).filter(a => !a.hidden && a.status === 'open')
const act1 = openMoms[0]
const momObj = (db.moms || []).find(m => m.id === act1.momId)
const custM = db.customers.find(c => c.id === act1.customerId)
const picName = Array.isArray(act1.pic) && act1.pic[0] ? act1.pic[0] : 'PIC'

const dataMOM = {
  salam: getTimeGreeting(),
  pic: picName,
  customer: custM?.name || 'Internal Cabang Palembang',
  tugas: act1.description || 'Task',
  tanggal: fmtDMY(act1.dueDate),
  catatan: 'Sedang dalam koordinasi pengerjaan',
  rapat: momObj?.title || 'Weekly Operation Review',
  cabang: `Cabang ${BRANCH_CITY_MAP['PLB'] || 'PLB'}`,
}
console.log('\n--- 5. MOM ---')
console.log(applyWATokens(DEFAULT_WA_TEMPLATES.momFollowup, dataMOM))
