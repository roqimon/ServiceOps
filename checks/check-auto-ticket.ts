import assert from 'node:assert/strict'
import {
  BITRIX_JOB_CATEGORIES,
  DEFAULT_JOB_CATEGORY_ID,
  buildAutoTicketGroupKey,
  buildKerusakan1,
  buildRowKey,
  computeInvoiceDateFromPlanDate,
  extractSheetIdAndGid,
  mapMaterialGroupToBitrix,
  mapStatusServisToJobCategory,
  mergeReadyAutoTicketGroup,
  normalizeDateToDdMmYyyy,
  parseCsv,
  roundHourMeter,
  validateSubmitItem,
} from '../server/autoTicketService.js'

// 0. Default Job Category adalah Backlog Inspection (20304) & tersedia opsi Maintenance
assert.equal(DEFAULT_JOB_CATEGORY_ID, '20304')
assert.ok(BITRIX_JOB_CATEGORIES.some((jc) => jc.id === '20304' && jc.name === 'Backlog Inspection'))
assert.ok(BITRIX_JOB_CATEGORIES.some((jc) => jc.id === '19017' && jc.name === 'Preventive Maintenance'))

// 1. Pembulatan Hour Meter
assert.equal(roundHourMeter('13055.2'), '13055')
assert.equal(roundHourMeter('18765.8'), '18766')
assert.equal(roundHourMeter('13055,2'), '13055')
assert.equal(roundHourMeter(''), '0000')
assert.equal(roundHourMeter('-'), '0000')

// 2. Mapping Status Servis -> Job Category
assert.equal(mapStatusServisToJobCategory('SVC 1000').id, '19017') // Preventive Maintenance
assert.equal(mapStatusServisToJobCategory('SVC 250 ATLB').id, '19017')
assert.equal(mapStatusServisToJobCategory('Maintenance AFS').id, '19017')
assert.equal(mapStatusServisToJobCategory('INSPECTION').id, '20304') // Backlog Inspection
assert.equal(mapStatusServisToJobCategory('Pengecekan AFS').id, '20304')
assert.equal(mapStatusServisToJobCategory('Fire System Fault').id, '19018') // Trouble Shooting
assert.equal(mapStatusServisToJobCategory('Repair Hose Vogel').id, '19018')
assert.equal(mapStatusServisToJobCategory('SVC 250 + AKTIVASI').id, '19017')

// 3. Mapping Material Group -> Unit Model Bitrix
assert.equal(mapMaterialGroupToBitrix('OPT Autolube').unitModel, 'Autolub (Non First Fit)')
assert.equal(mapMaterialGroupToBitrix('OPT Autofire').unitModel, 'Autofire Sup (Non First Fit)')

// 4. Kerusakan 1 (hindari duplikasi AFS/ATLB)
assert.equal(buildKerusakan1('SVC 1000', 'AFS', 'WT7802'), 'SVC 1000 AFS WT7802')
assert.equal(buildKerusakan1('Pengecekan AFS', 'AFS', 'WT7802'), 'Pengecekan AFS WT7802')
assert.equal(buildKerusakan1('SVC 250 ATLB', 'ATLB', 'HD78304'), 'SVC 250 ATLB HD78304')

// 5. Tanggal & Invoice Date
assert.equal(normalizeDateToDdMmYyyy('2026-12-06'), '06/12/2026')
assert.equal(computeInvoiceDateFromPlanDate('06/12/2026'), '06.12.2025')

// 6. Extract Sheet ID & GID + CSV parsing
const extracted = extractSheetIdAndGid(
  'https://docs.google.com/spreadsheets/d/1ZE7WSf470rmjagkrJaqRbpSaqt7_omxaHsJdPnKNJYM/edit?gid=974520197#gid=974520197',
)
assert.equal(extracted.spreadsheetId, '1ZE7WSf470rmjagkrJaqRbpSaqt7_omxaHsJdPnKNJYM')
assert.equal(extracted.gid, '974520197')
const parsed = parseCsv('\uFEFF"NO","TANGGAL"\r\n"1","06/12/2026"\r\n')
assert.deepEqual(parsed, [
  ['NO', 'TANGGAL'],
  ['1', '06/12/2026'],
])

// 7. Row key stability & validation
const k1 = buildRowKey('974520197', '5147', '06/12/2026', 'WT7802', 'OPT Autofire', 'DICKY')
const k2 = buildRowKey('974520197', '5147', '06/12/2026', 'WT7802', 'OPT Autofire', 'DICKY')
assert.equal(k1, k2)
assert.equal(
  validateSubmitItem({
    branchId: '11',
    jobCategoryId: '19017',
    customerCode: '41328',
    matGroup: 'OPT',
    unitModelBitrix: 'Autofire Sup (Non First Fit)',
    serialNumber: 'WT7802',
    invoiceNumber: '00000',
    invoiceDate: '06.12.2025',
    contact: 'PT PUTRA PERKASA ABADI',
    noHp: '0000000000',
    email: 'test@test',
    lokasi: 'Tanjung Enim',
    hmUnit: '13055',
    kerusakan1: 'SVC 1000 AFS WT7802',
    planDate: '06/12/2026',
  }).length,
  0,
)
assert.ok(validateSubmitItem({ hmUnit: '13055.2' }).some((e) => e.includes('bulat')))

// 8. Penggabungan tiket READY (Tanggal + Status Servis + Type Opt + Model sama)
const gKey1 = buildAutoTicketGroupKey({
  tanggal: '08/12/2026',
  statusServis: 'INSPECTION',
  typeOpt: 'Dyn',
  modelUnitSheet: 'HD785-7',
})
const gKey2 = buildAutoTicketGroupKey({
  tanggal: '08/12/2026',
  statusServis: ' inspection ',
  typeOpt: 'DYN',
  modelUnitSheet: 'HD785-7',
})
const gKeyDiffType = buildAutoTicketGroupKey({
  tanggal: '08/12/2026',
  statusServis: 'INSPECTION',
  typeOpt: 'LOP',
  modelUnitSheet: 'HD785-7',
})
assert.equal(gKey1, gKey2)
assert.notEqual(gKey1, gKeyDiffType)

const mergedSample = mergeReadyAutoTicketGroup([
  {
    rowKey: 'rk1',
    sheetRowNo: 5174,
    noColumn: '5174',
    tanggal: '08/12/2026',
    mekanik: 'A',
    modelUnitSheet: 'HD785-7',
    codeUnit: 'HD78285',
    hourMeterRaw: '20970',
    hmUnit: '20970',
    materialGroupSheet: 'OPT Autolube',
    statusWarrantySheet: '',
    statusServis: 'INSPECTION',
    timeBdStart: '',
    timeBdEnd: '',
    typeOpt: 'Dyn',
    sheetTicketNo: '',
    sheetWoNo: '',
    branchId: '11',
    productCategoryId: '18992',
    jobCategoryId: '20304',
    jobCategoryName: 'Backlog Inspection',
    customerCode: '41328',
    customerName: 'PT PUTRA PERKASA ABADI',
    matGroup: 'OPT',
    unitModelBitrix: 'Autolub (Non First Fit)',
    commodityType: 'Serial Number',
    serialNumber: 'HD78285',
    descriptionUnit: 'COMMODITY OPTIONAL',
    invoiceNumber: '00000',
    invoiceDate: '08.12.2025',
    contact: 'PT PUTRA PERKASA ABADI',
    noHp: '0000000000',
    email: 'test@test',
    lokasi: 'Tanjung Enim',
    kerusakan1: 'INSPECTION ATLB HD78285',
    kerusakan2: '',
    planDate: '08/12/2026',
    syncStatus: 'READY',
    warnings: [],
    errors: [],
    submittedTicketNo: '',
    submittedBitrixId: '',
    submittedAt: 0,
  },
  {
    rowKey: 'rk2',
    sheetRowNo: 5176,
    noColumn: '5176',
    tanggal: '08/12/2026',
    mekanik: 'B',
    modelUnitSheet: 'HD785-7',
    codeUnit: 'HD78286',
    hourMeterRaw: '20642',
    hmUnit: '20642',
    materialGroupSheet: 'OPT Autolube',
    statusWarrantySheet: '',
    statusServis: 'INSPECTION',
    timeBdStart: '',
    timeBdEnd: '',
    typeOpt: 'Dyn',
    sheetTicketNo: '',
    sheetWoNo: '',
    branchId: '11',
    productCategoryId: '18992',
    jobCategoryId: '20304',
    jobCategoryName: 'Backlog Inspection',
    customerCode: '41328',
    customerName: 'PT PUTRA PERKASA ABADI',
    matGroup: 'OPT',
    unitModelBitrix: 'Autolub (Non First Fit)',
    commodityType: 'Serial Number',
    serialNumber: 'HD78286',
    descriptionUnit: 'COMMODITY OPTIONAL',
    invoiceNumber: '00000',
    invoiceDate: '08.12.2025',
    contact: 'PT PUTRA PERKASA ABADI',
    noHp: '0000000000',
    email: 'test@test',
    lokasi: 'Tanjung Enim',
    kerusakan1: 'INSPECTION ATLB HD78286',
    kerusakan2: '',
    planDate: '08/12/2026',
    syncStatus: 'READY',
    warnings: [],
    errors: [],
    submittedTicketNo: '',
    submittedBitrixId: '',
    submittedAt: 0,
  },
])
assert.equal(mergedSample.rowKey, 'rk1+rk2')
assert.equal(mergedSample.serialNumber, 'HD78285, HD78286')
assert.equal(mergedSample.hmUnit, '000')
assert.equal(mergedSample.kerusakan1, 'INSPECTION ATLB HD78285, HD78286')

console.log('ALL AUTO-TICKET UNIT CHECKS PASSED')
