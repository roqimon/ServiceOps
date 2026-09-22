// check-rental-scheduler.ts
// Verifikasi aturan penjadwalan rental (auto-filter PLB, grouping trip,
// sebaran W4 kapasitas 3PM/1PS, deterministik).

import { spreadRentalDates, isPalembangBranch, isW4Like, capacityPerDay, tripKeyOf } from '../src/rentalScheduler.ts'
import type { RentalSchedItem } from '../src/rentalScheduler.ts'

const assert = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error('FAIL:', msg)
    process.exit(1)
  }
}

// --- isPalembangBranch: auto-filter cabang ---
assert(isPalembangBranch('Palembang') === true, 'Palembang -> PLB (auto-filter)')
assert(isPalembangBranch('PLB') === true, 'PLB -> PLB')
assert(isPalembangBranch('Jakarta') === false, 'Jakarta -> bukan PLB')
assert(isPalembangBranch('Surabaya') === false, 'Surabaya -> bukan PLB')
assert(isPalembangBranch(undefined) === false, 'tanpa cabang -> bukan PLB (dibuang)')

// --- isW4Like ---
assert(isW4Like('2026-09-15') === false, '15 Sep = bukan W4')
assert(isW4Like('2026-09-21') === true, '21 Sep = W4')
assert(isW4Like('2026-09-29') === true, '29 Sep = W4')

// --- capacityPerDay ---
assert(capacityPerDay('PM') === 3, 'PM = 3/hari')
assert(capacityPerDay('PS2') === 1, 'PS2 = 1/hari')

// --- tripKeyOf ---
assert(tripKeyOf('Palembang', 'PT Komatsu') === 'PALEMBANG · PT KOMATSU', 'trip key lokasi+customer')

// --- Skenario: 13 unit Palembang dari file HO Sept 2026 ---
const items: RentalSchedItem[] = [
  // Trip Tanjung Enim / UT (2 PM) — tanggal 15 Sep (W3, ikut file)
  { serial: 'FR0585', customer: 'PT UNITED TRACTORS TBK', location: 'Tanjung Enim', job: 'PM', planDate: '2026-09-15', branch: 'PLB' },
  { serial: 'FR0685', customer: 'PT UNITED TRACTORS TBK', location: 'Tanjung Enim', job: 'PM', planDate: '2026-09-15', branch: 'PLB' },
  // Trip Palembang / Komatsu (6 PM) — 21 Sep (W4, sebar)
  { serial: 'FR0828', customer: 'PT KOMATSU MARKETING AND SUPPORT', location: 'Palembang', job: 'PM', planDate: '2026-09-26', branch: 'PLB' },
  { serial: 'FR0830', customer: 'PT KOMATSU MARKETING AND SUPPORT', location: 'Palembang', job: 'PM', planDate: '2026-09-26', branch: 'PLB' },
  { serial: 'FR0832', customer: 'PT KOMATSU MARKETING AND SUPPORT', location: 'Palembang', job: 'PM', planDate: '2026-09-26', branch: 'PLB' },
  { serial: 'FR0833', customer: 'PT KOMATSU MARKETING AND SUPPORT', location: 'Palembang', job: 'PM', planDate: '2026-09-26', branch: 'PLB' },
  { serial: 'FR0834', customer: 'PT KOMATSU MARKETING AND SUPPORT', location: 'Palembang', job: 'PM', planDate: '2026-09-26', branch: 'PLB' },
  { serial: 'FR1058', customer: 'PT KOMATSU MARKETING AND SUPPORT', location: 'Palembang', job: 'PM', planDate: '2026-09-26', branch: 'PLB' },
  // Trip Palembang / UT (1 PM) — 21 Sep (W4, sebar)
  { serial: 'FR0752', customer: 'PT UNITED TRACTORS TBK', location: 'Palembang', job: 'PM', planDate: '2026-09-21', branch: 'PLB' },
  // Trip Lampung / Konverta (2 PM) — 21 Sep (W4)
  { serial: 'FR0654', customer: 'PT KONVERTA MITRA ABADI', location: 'Lampung', job: 'PM', planDate: '2026-09-21', branch: 'PLB' },
  { serial: 'FR0702', customer: 'PT KONVERTA MITRA ABADI', location: 'Lampung', job: 'PM', planDate: '2026-09-21', branch: 'PLB' },
  // Trip Lampung / Sumber Indah (2 PS2) — 21 Sep (W4, 1/hari)
  { serial: 'FR0869', customer: 'PT SUMBER INDAH PERKASA', location: 'Lampung', job: 'PS2', planDate: '2026-09-21', branch: 'PLB' },
  { serial: 'FR1152', customer: 'PT SUMBER INDAH PERKASA', location: 'Lampung', job: 'PS2', planDate: '2026-09-21', branch: 'PLB' },
]

const spread = spreadRentalDates(items)
const get = (sn: string) => spread.find((x) => x.serial === sn)?.planDate

// 1. Non-W4 ikut file
assert(get('FR0585') === '2026-09-15', 'Tanjung Enim 15 Sep (non-W4) ikut file')
assert(get('FR0685') === '2026-09-15', 'Tanjung Enim 15 Sep (non-W4) ikut file')

// 2. Trip Palembang/Komatsu 6 PM tersebar 3+3 (21 & 22 Sep)
const komatsuDates = ['FR0828', 'FR0830', 'FR0832', 'FR0833', 'FR0834', 'FR1058'].map((sn) => get(sn)!).sort()
assert(komatsuDates[0] === '2026-09-21' && komatsuDates[1] === '2026-09-21' && komatsuDates[2] === '2026-09-21', 'Komatsu 6 PM -> 3 unit 21 Sep')
assert(komatsuDates[3] === '2026-09-22' && komatsuDates[4] === '2026-09-22' && komatsuDates[5] === '2026-09-22', 'Komatsu 6 PM -> 3 unit 22 Sep')

// 3. Palembang/UT 1 PM ikut trip Palembang (21 Sep)
assert(get('FR0752') === '2026-09-21', 'UT Palembang 1 PM -> 21 Sep')

// 4. Lampung/Konverta 2 PM: kapasitas 3, 2 unit muat di hari yang sama
assert(get('FR0654') === '2026-09-21', 'Konverta 2 PM -> 21 Sep')
assert(get('FR0702') === '2026-09-21', 'Konverta 2 PM (kedua) -> 21 Sep (kapasitas 3 PM/hari)')

// 5. Lampung/Sumber Indah 2 PS2: 1 unit/hari -> 21 & 22
assert(get('FR0869') === '2026-09-21', 'Sumber Indah PS2 #1 -> 21 Sep')
assert(get('FR1152') === '2026-09-22', 'Sumber Indah PS2 #2 -> 22 Sep')

// 6. Semua masih di bulan September & bukan weekend
for (const it of spread) {
  const month = it.planDate.slice(0, 7)
  assert(month === '2026-09', `${it.serial} masih di bulan Sept`)
  const day = new Date(it.planDate + 'T00:00:00').getDay()
  assert(day >= 1 && day <= 5, `${it.serial} di hari kerja (Sen–Jum), dapat hari ${day}`)
}

// 7. Deterministik: hasil sama untuk input sama
const spread2 = spreadRentalDates(items)
assert(JSON.stringify(spread) === JSON.stringify(spread2), 'hasil deterministik (re-upload idem)')

// 8. Idempotent waktu re-spread hasil baru (anti-duplikat update plan)
const spread3 = spreadRentalDates([...items].reverse())
assert(JSON.stringify(spread.sort((a,b)=>a.serial.localeCompare(b.serial))) === JSON.stringify(spread3.sort((a,b)=>a.serial.localeCompare(b.serial))), 'urutan input tak memengaruhi hasil')

console.log(`PASS check-rental-scheduler (${spread.length} item)`)
console.log(JSON.stringify(spread.map((i) => ({ sn: i.serial, d: i.planDate })), null, 0))