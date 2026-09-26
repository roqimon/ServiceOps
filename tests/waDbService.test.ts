import fs from 'node:fs'
import path from 'node:path'
import { executeWaUpdate } from '../server/waDbService.ts'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

const testBranch = 'TEST_BRANCH'
const testDataDir = path.resolve('data')
const testDbFile = path.resolve(testDataDir, `db_${testBranch}.json`)

// Buat mock data untuk pengujian
if (!fs.existsSync(testDataDir)) {
  fs.mkdirSync(testDataDir, { recursive: true })
}

const initialDb = {
  units: [
    {
      id: 'u1',
      customerId: 'c1',
      model: 'PC200-8',
      serial: 'KBUMAEDRHT8BA0816',
      hm: 180,
      hmUpdatedAt: '2026-09-01',
    },
    {
      id: 'u2',
      customerId: 'c1',
      model: 'MX5100',
      serial: 'KBUL7BDRHT8A74585',
      deliveryDate: '2026-09-01',
      hm: 0,
      hmUpdatedAt: '2026-09-01',
      hoursPerDay: 2,
      daysPerWeek: 6,
    },
  ],
  customers: [
    { id: 'c1', name: 'PT Bukit Asam' },
  ],
  servicePlans: [
    {
      id: 'p1',
      unitId: 'u1',
      job: 'PS 2',
      status: 'planned',
      plannedDate: '2026-09-25',
    },
    {
      id: 'p2',
      unitId: 'u1',
      job: 'PS 3',
      status: 'planned',
      plannedDate: '2026-12-25',
    },
    {
      id: 'p_fgc',
      unitId: 'u2',
      job: 'FGC',
      status: 'done',
      completionDate: '2026-09-01',
      completionHm: 0,
    },
    {
      id: 'p_ps1',
      unitId: 'u2',
      job: 'PS 1',
      status: 'planned',
      plannedDate: '2026-09-21',
      hmInterval: 50,
      basis: 'hm',
    },
    {
      id: 'p_ps2',
      unitId: 'u2',
      job: 'PS 2',
      status: 'planned',
      plannedDate: '2026-12-01',
      hmInterval: 150,
      basis: 'hm',
    },
  ],
}

fs.writeFileSync(testDbFile, JSON.stringify(initialDb, null, 2))

async function runTests() {
  console.log('--- Testing executeWaUpdate: Update HM Only ---')
  {
    const res = await executeWaUpdate({
      branchCode: testBranch,
      unitId: 'u1',
      newHm: 200,
      serviceDate: '2026-09-26',
      reporterName: 'Budi Pratama',
    })

    assert(res.success === true, 'expected success true')
    assert(res.oldHm === 180, `expected oldHm 180, got ${res.oldHm}`)
    assert(res.newHm === 200, `expected newHm 200, got ${res.newHm}`)
    assert(res.customerName === 'PT Bukit Asam', `expected PT Bukit Asam, got ${res.customerName}`)

    // Verifikasi file disk benar-benar berubah
    const updatedDb = JSON.parse(fs.readFileSync(testDbFile, 'utf8'))
    const u = updatedDb.units.find((x: any) => x.id === 'u1')
    assert(u.hm === 200, `expected unit.hm 200 in disk, got ${u.hm}`)
  }

  console.log('--- Testing executeWaUpdate: Warning on Smaller HM ---')
  {
    const res = await executeWaUpdate({
      branchCode: testBranch,
      unitId: 'u1',
      newHm: 50, // Lebih kecil dari 200
      reporterName: 'Budi Pratama',
    })

    assert(res.success === false, 'expected success false on smaller HM')
    assert(res.warning === 'HM_SMALLER', `expected warning HM_SMALLER, got ${res.warning}`)
  }

  console.log('--- Testing executeWaUpdate: Service Done (PS2) ---')
  {
    const res = await executeWaUpdate({
      branchCode: testBranch,
      unitId: 'u1',
      newHm: 250,
      jobName: 'PS2',
      serviceDate: '2026-09-24',
      reporterName: 'Budi Pratama',
    })

    assert(res.success === true, 'expected success true')
    assert(res.completedPlan?.id === 'p1', `expected plan p1 completed, got ${res.completedPlan?.id}`)

    const updatedDb = JSON.parse(fs.readFileSync(testDbFile, 'utf8'))
    const p = updatedDb.servicePlans.find((x: any) => x.id === 'p1')
    assert(p.status === 'done', `expected plan status done, got ${p.status}`)
    assert(p.completionDate === '2026-09-24', `expected completionDate 2026-09-24, got ${p.completionDate}`)
    assert(p.completionHm === 250, `expected completionHm 250, got ${p.completionHm}`)
  }

  console.log('--- Testing executeWaUpdate: Resending PS2 with Higher HM (Revision) ---')
  {
    const res = await executeWaUpdate({
      branchCode: testBranch,
      unitId: 'u1',
      newHm: 260,
      jobName: 'PS2',
      serviceDate: '2026-09-26',
      reporterName: 'Budi Pratama',
    })

    assert(res.success === true, 'expected success true')
    assert(res.completedPlan?.id === 'p1', 'expected plan p1 (PS2) to be revised, NOT another plan')

    const updatedDb = JSON.parse(fs.readFileSync(testDbFile, 'utf8'))
    const p1 = updatedDb.servicePlans.find((x: any) => x.id === 'p1')
    assert(p1.completionHm === 260, `expected completionHm 260, got ${p1.completionHm}`)
    assert(p1.notes.includes('Revisi data'), 'notes should record revision')

    // Verifikasi PS3 berstatus planned dan baseDate bergulir dinamis ke tanggal aktual servis PS2 (2026-09-26)
    const p2 = updatedDb.servicePlans.find((x: any) => x.id === 'p2')
    if (p2) {
      assert(p2.status === 'planned', 'expected p2 (PS3) to remain planned')
      assert(p2.baseDate === '2026-09-26', `expected p2 baseDate to be 2026-09-26, got ${p2.baseDate}`)
    }
  }

  console.log('--- Testing executeWaUpdate: Auto-calibration from FGC -> PS1 ---')
  {
    // FGC selesai tgl 2026-09-01 (HM 0).
    // PS1 diselesaikan tgl 2026-09-21 (20 hari kemudian) dengan HM 50.
    // Laju aktual = 50 HM / 20 hari = 2.5 jam/hari.
    const res = await executeWaUpdate({
      branchCode: testBranch,
      unitId: 'u2',
      newHm: 50,
      jobName: 'PS 1',
      serviceDate: '2026-09-21',
      reporterName: 'Mekanik Lapangan',
    })

    assert(res.success === true, 'expected success true for PS1')
    assert(res.completedPlan?.id === 'p_ps1', 'expected plan p_ps1 completed')

    const updatedDb = JSON.parse(fs.readFileSync(testDbFile, 'utf8'))
    const u2 = updatedDb.units.find((x: any) => x.id === 'u2')
    assert(u2.hoursPerDay === 2.5, `expected unit u2 hoursPerDay calibrated to 2.5, got ${u2.hoursPerDay}`)

    const p_ps2 = updatedDb.servicePlans.find((x: any) => x.id === 'p_ps2')
    assert(p_ps2.status === 'planned', 'expected p_ps2 to remain planned')
    assert(p_ps2.baseDate === '2026-09-21', `expected p_ps2 baseDate 2026-09-21, got ${p_ps2.baseDate}`)
  }

  console.log('--- Testing executeWaUpdate: Continuous calibration from PS1 -> PS2 with moving average ---')
  {
    // PS1 selesai tgl 2026-09-21 (HM 50, rate saat ini 2.5).
    // PS2 diselesaikan tgl 2026-10-11 (20 hari kemudian) dengan HM 140.
    // Laju periode = (140 - 50) / 20 = 90 / 20 = 4.5 jam/hari.
    // Moving average 50:50 = (0.5 * 2.5) + (0.5 * 4.5) = 3.5 jam/hari.
    const res = await executeWaUpdate({
      branchCode: testBranch,
      unitId: 'u2',
      newHm: 140,
      jobName: 'PS 2',
      serviceDate: '2026-10-11',
      reporterName: 'Mekanik Lapangan',
    })

    assert(res.success === true, 'expected success true for PS2')
    const updatedDb = JSON.parse(fs.readFileSync(testDbFile, 'utf8'))
    const u2 = updatedDb.units.find((x: any) => x.id === 'u2')
    assert(u2.hoursPerDay === 3.5, `expected unit u2 hoursPerDay smoothed to 3.5, got ${u2.hoursPerDay}`)
  }

  console.log('--- Testing executeWaUpdate: High-Duty Mining Operation (21.0 Jam/Hari) ---')
  {
    // Uji unit tambang batubara: PS1 tgl 2026-09-21 (HM 50).
    // PS2 diselesaikan tgl 2026-10-01 (10 hari kemudian) dengan HM 260.
    // Laju periode = (260 - 50) / 10 = 210 / 10 = 21.0 jam/hari (wajar untuk tambang multi-shift).
    // Moving average 50:50 dengan laju lama (2.5) -> (0.5 * 2.5) + (0.5 * 21.0) = 1.25 + 10.5 = 11.8 jam/hari.
    const res = await executeWaUpdate({
      branchCode: testBranch,
      unitId: 'u2',
      newHm: 260,
      jobName: 'PS 2',
      serviceDate: '2026-10-01',
      reporterName: 'Mekanik Tambang',
    })

    assert(res.success === true, 'expected execution to succeed for mining duty')
    const updatedDb = JSON.parse(fs.readFileSync(testDbFile, 'utf8'))
    const u2 = updatedDb.units.find((x: any) => x.id === 'u2')
    assert(u2.hoursPerDay === 12.3, `expected unit u2 hoursPerDay to reflect high-duty rate 12.3, got ${u2.hoursPerDay}`)
    const p_ps2 = updatedDb.servicePlans.find((x: any) => x.id === 'p_ps2')
    assert(p_ps2.notes.includes('High-Duty / Tambang'), 'expected High-Duty tag in notes')
  }

  console.log('--- Testing executeWaUpdate: Safety guard against unrealistic outlier HM (> 24 jam/hari) ---')
  {
    // Coba kirim revisi dengan angka HM 5000 dalam 1 hari (menghasilkan laju > 24 jam/hari)
    const res = await executeWaUpdate({
      branchCode: testBranch,
      unitId: 'u2',
      newHm: 5000,
      jobName: 'PS 2',
      serviceDate: '2026-10-02',
      reporterName: 'Mekanik Lapangan',
    })

    assert(res.success === true, 'expected execution to record data')
    const updatedDb = JSON.parse(fs.readFileSync(testDbFile, 'utf8'))
    const u2 = updatedDb.units.find((x: any) => x.id === 'u2')
    // Laju unit HARUS tetap dipertahankan pada 12.3 demi integritas data
    assert(u2.hoursPerDay === 12.3, `expected unit u2 hoursPerDay preserved at 12.3, got ${u2.hoursPerDay}`)
    const p_ps2 = updatedDb.servicePlans.find((x: any) => x.id === 'p_ps2')
    assert(p_ps2.notes.includes('Peringatan Kalibrasi'), 'expected warning note for outlier')
  }

  // Bersihkan file pengujian
  if (fs.existsSync(testDbFile)) {
    fs.unlinkSync(testDbFile)
  }

  console.log('✅ ALL DB SERVICE TESTS PASSED SUCCESSFULLY!')
}

runTests().catch((err) => {
  console.error(err)
  if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile)
  process.exit(1)
})
