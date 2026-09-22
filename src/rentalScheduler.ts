// rentalScheduler.ts
// Penjadwalan plan rental hasil upload file HO ("PLAN PS Rental").
//
// Aturan bisnis (disepakati dengan user):
//  1. Auto-filter cabang PLB (Palembang) saja — file HO bisa berisi semua cabang.
//  2. Group "1 kali jalan" = per Lokasi + Customer (trip independen).
//  3. Tanggal non-W4 (sebelum hari ke-21 bulan) -> ikut tanggal file apa adanya.
//  4. Tanggal W4 (hari ke-21+ bulan) -> disebar deterministik ke hari kerja
//     Senin–Jumat di dalam bulan yang SAMA, mulai hari kerja pertama di jendela W4.
//  5. Kapasitas per hari: maks 3 unit PM atau 1 unit PS.
//  6. Deterministik & murni (pure): hasil identik setiap re-upload (idempoten).

import { addDays, toISO } from './dates'
import { normalizeBranchCode, standardJobKey } from './rules'

/** True jika tanggal jatuh di "minggu terakhir" bulan (hari ke-21 ke atas). */
export function isW4Like(d: string): boolean {
  return Number(d.slice(8, 10)) >= 21
}

/** Kapasitas unit per hari untuk sebuah job: PS* = 1, lainnya (PM, dst) = 3. */
export function capacityPerDay(job: string): number {
  return standardJobKey(job).toUpperCase().startsWith('PS') ? 1 : 3
}

function isWorkingDay(d: string): boolean {
  const day = new Date(d + 'T00:00:00').getDay() // 0 Minggu, 6 Sabtu
  return day >= 1 && day <= 5 // Senin–Jumat
}

/** Hari kerja Senin–Jumat SETELAH d (selalu maju minimal 1 hari). */
function nextWorkingDay(d: string): string {
  let cur = addDays(d, 1)
  while (!isWorkingDay(cur)) cur = addDays(cur, 1)
  return cur
}

/** Hari kerja Senin–Jumat terakhir di bulan yang sama. */
function lastWorkingDayInMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  let d = toISO(new Date(y, m, 0)) // hari terakhir bulan
  while (!isWorkingDay(d)) d = addDays(d, -1)
  return d
}

/** Hari kerja Senin–Jumat pertama pada/setelah hari ke-21 bulan anchor. */
function w4StartDate(anchor: string): string {
  const [y, m] = anchor.split('-').map(Number)
  let d = toISO(new Date(y, m - 1, 21))
  while (!isWorkingDay(d)) d = addDays(d, 1)
  return d
}

/** Normalisasi string untuk key (trim, spasi tunggal, uppercase). */
function flatKey(s: string): string {
  return (s || '').trim().replace(/\s+/g, ' ').toUpperCase()
}

/** Kunci trip = lokasi + customer (independen per kombinasi). */
export function tripKeyOf(location: string, customer: string): string {
  return `${flatKey(location)} · ${flatKey(customer)}`
}

export interface RentalSchedItem {
  serial: string
  customer: string
  location: string
  job: string
  planDate: string // ISO YYYY-MM-DD (tanggal asli dari file)
  branch: string
}

/**
 * Sebarkan tanggal plan rental sesuai aturan W4 & kapasitas.
 * - Non-W4: planDate dipertahankan.
 * - W4: dalam 1 trip, unit mengisi hari kerja berurutan (PM 3/hari, PS 1/hari),
 *   mulai hari kerja pertama jendela W4 bulan yang sama; tidak melewati akhir bulan.
 * Deterministik: input sama -> output sama (trip & baris disortir dulu).
 */
export function spreadRentalDates(items: RentalSchedItem[]): RentalSchedItem[] {
  // 1. Grup per trip, lalu sortir trip & baris secara deterministik
  const tripMap = new Map<string, RentalSchedItem[]>()
  for (const it of items) {
    const key = tripKeyOf(it.location, it.customer)
    if (!tripMap.has(key)) tripMap.set(key, [])
    tripMap.get(key)!.push(it)
  }
  const trips = Array.from(tripMap.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  const out: RentalSchedItem[] = []

  for (const [, list] of trips) {
    const ordered = list
      .slice()
      .sort((a, b) => (a.planDate !== b.planDate ? a.planDate.localeCompare(b.planDate) : a.serial.localeCompare(b.serial)))

    const w4Items = ordered.filter((it) => isW4Like(it.planDate))
    if (w4Items.length === 0) {
      out.push(...ordered)
      continue
    }

    // Mulai jendela W4 bulan pertama item W4 di trip ini
    const anchor = w4Items[0].planDate
    const start = w4StartDate(anchor)
    const monthEnd = lastWorkingDayInMonth(anchor)

    // Alokasi slot hari kerja berurutan dengan kapasitas per job.
    // Satu slot menampung sampai `cap` item berturut; ganti slot bila penuh
    // atau berganti tipe job (PM→PS / PS→PM).
    let cur = start
    let curCap = 0
    let usedInSlot = 0
    const dateBySn = new Map<string, string>()
    let isFirst = true
    for (const it of w4Items) {
      const cap = capacityPerDay(it.job)
      if (isFirst) {
        isFirst = false
      } else if (usedInSlot === curCap || cap !== curCap) {
        cur = nextWorkingDay(cur)
        if (cur > monthEnd) cur = monthEnd
        usedInSlot = 0
      }
      curCap = cap
      usedInSlot++
      dateBySn.set(it.serial.toUpperCase(), cur)
    }

    // Terapkan: non-W4 ikut file, W4 pakai tanggal hasil alokasi per SN
    for (const it of ordered) {
      if (isW4Like(it.planDate)) {
        const d = dateBySn.get(it.serial.toUpperCase())
        out.push({ ...it, planDate: d ?? monthEnd })
      } else {
        out.push(it)
      }
    }
  }

  return out
}

/**
 * Auto-filter cabang untuk file rental HO: kembalikan true hanya untuk data
 * Palembang (PLB). Kosong/kode lain dianggap bukan Palembang agar file yang
 * memuat SEMUA cabang hanya memproses data rental Palembang.
 */
export function isPalembangBranch(branch?: string): boolean {
  if (!branch || !branch.trim()) return false
  return normalizeBranchCode(branch) === 'PLB'
}