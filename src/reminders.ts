// Reminder Engine: -7 Hari Sebelum Servis, Pekerjaan Hari Ini, Pekerjaan Overdue, MOM Action Items Alert, dan End Warranty H-30
import type { DB, ServicePlan, Unit, Customer, Mechanic, PartRequirement, MOMAction, MOMRecord } from './types'
import { todayISO, addDays, addMonths, diffDays, fmt, currentTimeStr, fmtDateTime } from './dates'
import { cleanModel, cleanZoneName, checkWarrantyWindow } from './rules'
import { getEquipmentWarrantyEnd } from './warrantyData'
import { loadWATemplates, applyWATokens, formatSafeWhatsAppText } from './waTemplates'
import { isMechanic } from './selectors'

export type ReminderCategory = 'overdue' | 'today' | 'upcoming_7d' | 'upcoming_30d' | 'mom' | 'end_warranty'

export interface ReminderItem {
  id: string
  type: 'plan'
  plan: ServicePlan
  unit?: Unit
  customer?: Customer
  mechanics: Mechanic[]
  parts: PartRequirement[]
  category: ReminderCategory
  diffDays: number // < 0 (overdue), === 0 (today), > 0 (upcoming in next 7 or 30 days)
  urgencyLabel: string
  urgencyTone: 'red' | 'amber' | 'blue' | 'green'
}

export interface MOMReminderItem {
  id: string
  type: 'mom'
  action: MOMAction
  mom?: MOMRecord
  customer?: Customer
  picEmployees?: Mechanic[]
  category: 'mom'
  dueDate?: string
  alertDate?: string
  alertTime?: string
  alertNote?: string
  isDue: boolean
  isAlertTriggered: boolean
  diffDaysDue: number
  urgencyLabel: string
  urgencyTone: 'red' | 'amber' | 'blue' | 'green'
}

export interface WarrantyReminderItem {
  id: string
  type: 'warranty'
  unit: Unit
  customer?: Customer
  warrantyEndDate: string
  diffDays: number // diffDays from today to warrantyEndDate
  isExpired: boolean
  category: 'end_warranty'
  urgencyLabel: string
  urgencyTone: 'red' | 'amber' | 'blue' | 'green'
  openPlans: ServicePlan[]
  exceededPlans?: ServicePlan[]
  isExceededWarrantyWindow?: boolean
}

export interface ReminderSummary {
  overdue: ReminderItem[]
  today: ReminderItem[]
  upcoming7d: ReminderItem[]
  upcoming30d: ReminderItem[]
  allPlans: ReminderItem[]
  momAlerts: MOMReminderItem[]
  endWarrantyAlerts: WarrantyReminderItem[]
  all: (ReminderItem | MOMReminderItem | WarrantyReminderItem)[]
  totalCount: number
  planCount: number
  momCount: number
  endWarrantyCount: number
}

/** Hitung seluruh reminder aktif (Plan Service + MOM Action Items) berdasarkan tanggal acuan (today). */
export function getReminders(db: DB, today: string = todayISO()): ReminderSummary {
  // 1. PLAN SERVICE REMINDERS
  const plans = db.servicePlans.filter((p) => p.status !== 'done')
  const unitsById = new Map(db.units.map((u) => [u.id, u]))
  const custsById = new Map(db.customers.map((c) => [c.id, c]))
  const mechsById = new Map(db.mechanics.map((m) => [m.id, m]))
  const momsById = new Map((db.moms || []).map((m) => [m.id, m]))

  const overdue: ReminderItem[] = []
  const todayList: ReminderItem[] = []
  const upcoming7d: ReminderItem[] = []
  const upcoming30d: ReminderItem[] = []
  const maxUpcoming7d = addDays(today, 7)
  const maxUpcoming30d = addDays(today, 30)

  for (const plan of plans) {
    const unit = plan.unitId ? unitsById.get(plan.unitId) : undefined
    const customer = unit?.customerId
      ? custsById.get(unit.customerId)
      : plan.customerName
        ? db.customers.find((c) => c.name.toLowerCase() === plan.customerName!.toLowerCase())
        : undefined
    const mechanics = (plan.mechanicIds ?? [])
      .map((id) => mechsById.get(id))
      .filter((m): m is Mechanic => !!m && isMechanic(m))
    const parts = db.partRequirements.filter((r) => r.servicePlanId === plan.id)

    const d = plan.plannedDate
    const diff = diffDays(today, d)

    if (d < today) {
      // 1. OVERDUE (Server / Servis Overdue)
      const daysLate = Math.abs(diff)
      overdue.push({
        id: plan.id,
        type: 'plan',
        plan,
        unit,
        customer,
        mechanics,
        parts,
        category: 'overdue',
        diffDays: diff,
        urgencyLabel: `Terlambat ${daysLate} hari (${fmt(d)})`,
        urgencyTone: 'red',
      })
    } else if (d <= maxUpcoming7d) {
      // 2. SERVICE H-7 (Hari ini s/d H-7)
      const isHariIni = d === today
      const item: ReminderItem = {
        id: plan.id,
        type: 'plan',
        plan,
        unit,
        customer,
        mechanics,
        parts,
        category: isHariIni ? 'today' : 'upcoming_7d',
        diffDays: diff,
        urgencyLabel: isHariIni ? `Hari Ini (${fmt(d)})` : `${diff} hari lagi (${fmt(d)})`,
        urgencyTone: isHariIni ? 'blue' : 'amber',
      }
      if (isHariIni) {
        todayList.push(item)
      }
      upcoming7d.push(item)
    } else if (d <= maxUpcoming30d) {
      // 3. SERVICE -30 (8 s/d 30 hari ke depan)
      upcoming30d.push({
        id: plan.id,
        type: 'plan',
        plan,
        unit,
        customer,
        mechanics,
        parts,
        category: 'upcoming_30d',
        diffDays: diff,
        urgencyLabel: `${diff} hari lagi (${fmt(d)})`,
        urgencyTone: 'blue',
      })
    }
  }

  overdue.sort((a, b) => a.plan.plannedDate.localeCompare(b.plan.plannedDate))
  todayList.sort((a, b) => (a.customer?.name ?? '').localeCompare(b.customer?.name ?? ''))
  upcoming7d.sort((a, b) => a.plan.plannedDate.localeCompare(b.plan.plannedDate))
  upcoming30d.sort((a, b) => a.plan.plannedDate.localeCompare(b.plan.plannedDate))

  const allPlans = [...overdue, ...upcoming7d, ...upcoming30d]

  // 2. MOM ACTION ITEMS ALERTS (Custom Alert Date / Due Date / Time)
  const momAlerts: MOMReminderItem[] = []
  const activeMomActions = (db.momActions || []).filter((a) => !a.hidden && a.status === 'open')
  const nowTime = currentTimeStr()

  for (const act of activeMomActions) {
    const mom = momsById.get(act.momId)
    const cust = act.customerId ? custsById.get(act.customerId) : undefined

    const rawAlertDate = act.alertDate ? act.alertDate.split('T')[0] : undefined
    const alertTime = act.alertTime || (act.alertDate && act.alertDate.includes('T') ? act.alertDate.split('T')[1]?.slice(0, 5) : undefined)

    let isAlertDatePassed = false
    if (rawAlertDate) {
      if (rawAlertDate < today) {
        isAlertDatePassed = true
      } else if (rawAlertDate === today) {
        if (alertTime) {
          isAlertDatePassed = alertTime <= nowTime
        } else {
          isAlertDatePassed = true
        }
      }
    }

    const diffDue = act.dueDate ? diffDays(today, act.dueDate) : 999
    const isDuePassed = act.dueDate ? act.dueDate <= today : false

    // Alert dipicu jika:
    // a. Waktu alert manual telah tiba (alertDate <= today dan alertTime <= now), ATAU
    // b. Tanggal due date telah tiba / lewat (dueDate <= today), ATAU
    // c. Mendekati due date (H-1 sebelum dueDate jika belum ada custom alert)
    const hasAlert = !!rawAlertDate
    const isTriggered = isAlertDatePassed || isDuePassed || (!hasAlert && diffDue <= 1)

    const picEmployees = (act.pic || [])
      .map((pName) => findEmployeeByPicName(pName, db.mechanics))
      .filter(Boolean) as Mechanic[]

    if (isTriggered) {
      let urgencyLabel = ''
      let urgencyTone: 'red' | 'amber' | 'blue' | 'green' = 'amber'
      const alertDateTimeLabel = rawAlertDate ? fmtDateTime(rawAlertDate, alertTime) : ''

      if (isDuePassed && diffDue < 0) {
        urgencyLabel = `Lewat Due Date ${Math.abs(diffDue)} hari (${fmt(act.dueDate!)})`
        urgencyTone = 'red'
      } else if (isDuePassed && diffDue === 0) {
        urgencyLabel = `Jatuh Tempo Hari Ini (${fmt(act.dueDate!)})`
        urgencyTone = 'red'
      } else if (isAlertDatePassed) {
        urgencyLabel = `Alert Terpicu (${alertDateTimeLabel})${act.dueDate ? ` · Due: ${fmt(act.dueDate)}` : ''}`
        urgencyTone = 'amber'
      } else {
        urgencyLabel = `Due Besok (${fmt(act.dueDate!)})`
        urgencyTone = 'blue'
      }

      if (act.alertNote) {
        urgencyLabel += ` · 📝 ${act.alertNote}`
      }

      momAlerts.push({
        id: act.id,
        type: 'mom',
        action: act,
        mom,
        customer: cust,
        picEmployees,
        category: 'mom',
        dueDate: act.dueDate,
        alertDate: rawAlertDate,
        alertTime,
        alertNote: act.alertNote,
        isDue: isDuePassed,
        isAlertTriggered: isAlertDatePassed,
        diffDaysDue: diffDue,
        urgencyLabel,
        urgencyTone,
      })
    }
  }

  momAlerts.sort((a, b) => {
    const da = a.action.alertDate || a.action.dueDate || '9999'
    const dbVal = b.action.alertDate || b.action.dueDate || '9999'
    return da.localeCompare(dbVal)
  })

  // 3. END WARRANTY ALERTS (H-30 Masa Garansi Habis - Hanya unit yang masih memiliki pendingan pekerjaan/PS)
  const endWarrantyAlerts: WarrantyReminderItem[] = []
  const plansByUnitId = new Map<string, ServicePlan[]>()
  const plansBySerial = new Map<string, ServicePlan[]>()
  for (const p of db.servicePlans) {
    if (p.status !== 'done') {
      if (p.unitId) {
        const arr = plansByUnitId.get(p.unitId)
        if (arr) arr.push(p)
        else plansByUnitId.set(p.unitId, [p])
      }
      if (p.serial) {
        const snKey = p.serial.trim().toUpperCase()
        const arr = plansBySerial.get(snKey)
        if (arr) arr.push(p)
        else plansBySerial.set(snKey, [p])
      }
    }
  }

  for (const unit of db.units) {
    if (unit.status === 'inactive') continue
    const wEnd =
      unit.warrantyEndDate ||
      getEquipmentWarrantyEnd(unit.serial) ||
      (unit.deliveryDate ? addMonths(unit.deliveryDate, 12) : undefined)

    if (!wEnd) continue

    const diff = diffDays(today, wEnd)
    const snKey = unit.serial?.trim().toUpperCase()
    const openPlansFromUnit = unit.id ? (plansByUnitId.get(unit.id) ?? []) : []
    const openPlansFromSerial = snKey ? (plansBySerial.get(snKey) ?? []) : []
    const openPlansMap = new Map<string, ServicePlan>()
    for (const p of openPlansFromUnit) openPlansMap.set(p.id, p)
    for (const p of openPlansFromSerial) openPlansMap.set(p.id, p)
    const openPlans = Array.from(openPlansMap.values())

    // SYARAT MUTLAK: Hanya unit yang MASIH MEMILIKI PENDINGAN PS / pekerjaan belum selesai yang masuk alert!
    // Jika semua pekerjaan sudah clear (selesai/done), tidak perlu alert atau notifikasi.
    if (openPlans.length === 0) continue

    // Deteksi apakah ada rencana servis yang tanggal rencananya melebihi batas garansi
    const exceededPlans = openPlans.filter((p) => {
      if (p.plannedDate && p.plannedDate > wEnd) return true
      const check = checkWarrantyWindow(unit, p)
      return check.isExceeded
    })
    const hasExceeded = exceededPlans.length > 0
    const isH30 = diff >= 0 && diff <= 30
    const isExpired = diff < 0

    // Unit masuk ke alert End Warranty jika:
    // 1. Ada rencana servis yang tanggalnya melewati batas garansi (hasExceeded)
    // 2. Mendekati batas garansi dalam rentang H-30 (isH30)
    // 3. Garansi telah kadaluarsa namun masih ada servis berjalan (isExpired)
    if (hasExceeded || isH30 || isExpired) {
      const cust = unit.customerId ? custsById.get(unit.customerId) : undefined

      let urgencyLabel = ''
      let urgencyTone: 'red' | 'amber' | 'blue' | 'green' = 'blue'

      if (hasExceeded) {
        urgencyTone = 'red'
        if (exceededPlans.length === 1) {
          urgencyLabel = `⚠️ ${exceededPlans[0].job} Lewat Batas Garansi (${fmt(exceededPlans[0].plannedDate)} > ${fmt(wEnd)})`
        } else {
          urgencyLabel = `⚠️ ${exceededPlans.length} Plan Lewat Batas Garansi (${fmt(wEnd)})`
        }
      } else if (isExpired) {
        urgencyTone = 'red'
        urgencyLabel = `🚨 Garansi Habis (${Math.abs(diff)} hari lalu) - Servis Belum Selesai`
      } else if (diff === 0) {
        urgencyLabel = `Hari Ini Berakhir! (${fmt(wEnd)})`
        urgencyTone = 'red'
      } else if (diff <= 7) {
        urgencyLabel = `H-${diff} Garansi Habis (${fmt(wEnd)})`
        urgencyTone = 'red'
      } else if (diff <= 14) {
        urgencyLabel = `H-${diff} Garansi Habis (${fmt(wEnd)})`
        urgencyTone = 'amber'
      } else {
        urgencyLabel = `H-${diff} Garansi Habis (${fmt(wEnd)})`
        urgencyTone = 'blue'
      }

      endWarrantyAlerts.push({
        id: `w_${unit.id}`,
        type: 'warranty',
        unit,
        customer: cust,
        warrantyEndDate: wEnd,
        diffDays: diff,
        isExpired: diff <= 0,
        category: 'end_warranty',
        urgencyLabel,
        urgencyTone,
        openPlans,
        exceededPlans,
        isExceededWarrantyWindow: hasExceeded,
      })
    }
  }

  endWarrantyAlerts.sort((a, b) => {
    // Prioritas ranking:
    // 1: Unit dengan servis melebihi batas garansi (paling kritis, risiko klaim hangus)
    // 2: Garansi sudah kadaluarsa tapi ada pekerjaan belum selesai
    // 3: H-7 garansi berakhir
    // 4: H-14 garansi berakhir
    // 5: H-30 garansi berakhir
    // 6: Lainnya
    const getRank = (item: WarrantyReminderItem) => {
      if (item.isExceededWarrantyWindow) return 1
      if (item.diffDays < 0) return 2
      if (item.diffDays <= 7) return 3
      if (item.diffDays <= 14) return 4
      if (item.diffDays <= 30) return 5
      return 6
    }
    const rA = getRank(a)
    const rB = getRank(b)
    if (rA !== rB) return rA - rB

    return a.diffDays - b.diffDays || (a.customer?.name ?? '').localeCompare(b.customer?.name ?? '')
  })

  const all = [...allPlans, ...momAlerts, ...endWarrantyAlerts]

  return {
    overdue,
    today: todayList,
    upcoming7d,
    upcoming30d,
    allPlans,
    momAlerts,
    endWarrantyAlerts,
    all,
    totalCount: all.length,
    planCount: allPlans.length,
    momCount: momAlerts.length,
    endWarrantyCount: endWarrantyAlerts.length,
  }
}

/** Ekstrak nama depan / panggilan karyawan yang rapi dan ringkas (mis. 'WIRA ADMAJAYA' -> 'Wira') */
export function getEmployeeShortName(fullName: string): string {
  if (!fullName) return ''
  const trimmed = fullName.trim()
  const parts = trimmed.split(/\s+/)
  if (parts.length === 0) return ''
  // Penanganan awalan M. / M / Muhammad
  if (
    (parts[0].toUpperCase() === 'M' ||
      parts[0].toUpperCase() === 'M.' ||
      parts[0].toUpperCase() === 'MUHAMMAD') &&
    parts.length > 1
  ) {
    return capitalizeWord(parts[1])
  }
  return capitalizeWord(parts[0])
}

function capitalizeWord(s: string): string {
  if (!s) return ''
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
}

/** Format nama tampilan PIC yang ringkas dan bersih untuk UI & pesan */
export function getPicDisplayName(picName: string, employees: Mechanic[] = []): string {
  if (!picName) return ''
  const emp = findEmployeeByPicName(picName, employees)
  if (emp) return getEmployeeShortName(emp.name)
  const trimmed = picName.trim()
  if (trimmed.length <= 14) return capitalizeWord(trimmed)
  return getEmployeeShortName(trimmed)
}

/** Cari data karyawan (nama, role, no hp) berdasarkan teks nama PIC */
export function findEmployeeByPicName(picName: string, employees: Mechanic[]): Mechanic | undefined {
  const q = picName.trim().toLowerCase()
  if (!q) return undefined

  // 1. Exact match pada nama lengkap
  const exact = employees.find((m) => m.name.toLowerCase().trim() === q)
  if (exact) return exact

  // 2. Exact match pada nama depan / panggilan (mis. 'wira' -> 'WIRA ADMAJAYA')
  const shortMatch = employees.find((m) => getEmployeeShortName(m.name).toLowerCase() === q)
  if (shortMatch) return shortMatch

  // 3. Name starts with query (mis. 'Budi' -> 'BUDI SETIAWAN')
  const starts = employees.find((m) => m.name.toLowerCase().trim().startsWith(q))
  if (starts) return starts

  // 4. Word starts with query (mis. 'Wira' -> 'WIRA ADMAJAYA', 'Malik' -> 'MUHAMMAD MALIK')
  const wordMatch = employees.find((m) =>
    m.name.toLowerCase().trim().split(/\s+/).some((p) => p === q || p.startsWith(q))
  )
  if (wordMatch) return wordMatch

  // 5. Substring
  return employees.find((m) => m.name.toLowerCase().includes(q))
}

/** Bersihkan dan konversi nomor telepon ke format internasional WhatsApp (62...)
 *  Mendukung berbagai macam format nomor HP (ber-strip, spasi, awalan 0, 62, +62, +620, dll):
 *  - '0898-5688-301' -> '628985688301'
 *  - '08985688301'   -> '628985688301'
 *  - '628985688301'  -> '628985688301'
 *  - '+628985688301' -> '628985688301'
 *  - '+62 0898-5688-301' -> '628985688301'
 *  - '8985688301'    -> '628985688301'
 */
export function cleanWhatsAppNumber(phone?: string): string {
  if (!phone) return ''
  let cleaned = String(phone).replace(/\D/g, '') // Hapus semua karakter non-digit (+, -, spasi, tanda kurung, titik)
  if (!cleaned) return ''

  // Tangani awalan 00 (misal: 0062...)
  if (cleaned.startsWith('00')) {
    cleaned = cleaned.slice(2)
  }

  // Tangani awalan 620 (misal: +62 0898...)
  if (cleaned.startsWith('620')) {
    cleaned = '62' + cleaned.slice(3)
  } else if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.slice(1)
  } else if (cleaned.startsWith('8')) {
    cleaned = '62' + cleaned
  }

  return cleaned
}

// Daftar nama umum wanita Indonesia untuk auto-detect panggilan 'Ibu'
const FEMALE_NAMES = new Set([
  'maya', 'ratna', 'sari', 'dewi', 'putri', 'ayu', 'dian', 'siti', 'nur', 'rini', 'rina',
  'wati', 'fitri', 'ani', 'indah', 'lestari', 'novi', 'novita', 'linda', 'mega', 'wulandari',
  'rahayu', 'agustina', 'nurul', 'yuni', 'yunita', 'tia', 'lia', 'nia', 'widya', 'retno',
  'astuti', 'rahma', 'susanti', 'dina', 'mutia', 'hana', 'clara', 'nadia', 'amalia',
  'intan', 'desi', 'desy', 'shinta', 'sinta', 'nita', 'tika', 'vera', 'anggun', 'silvia',
  'rachel', 'maria', 'anisa', 'annisa', 'safitri', 'nurhayati', 'kartika', 'utami',
  'kusuma', 'fatimah', 'aisyah', 'zahrana', 'zahra', 'tiara', 'mira', 'nadira', 'marina',
  'selvi', 'sheila', 'sherly', 'tari', 'cahya', 'yulia', 'yuliana', 'fani', 'fanny',
  'marlina', 'triana', 'suci', 'dwi', 'pratiwi', 'anggraini', 'kusumawati', 'handayani'
])

// Daftar nama umum pria Indonesia untuk auto-detect panggilan 'Pak'
const MALE_NAMES = new Set([
  'hendra', 'dedi', 'andi', 'yanto', 'budi', 'agus', 'anton', 'joko', 'bambang', 'rohim',
  'wira', 'dimas', 'ahmad', 'achmad', 'suratman', 'reza', 'richard', 'sugiono', 'wahidin',
  'ari', 'aris', 'alam', 'andre', 'andri', 'anggi', 'ikhsan', 'malik', 'putra', 'doni',
  'eko', 'fajar', 'gilang', 'hadi', 'indra', 'irwan', 'johan', 'kurniawan', 'lukman',
  'mulyadi', 'nugroho', 'pratama', 'rizki', 'rizky', 'saputra', 'taufik', 'wahyu',
  'yudi', 'zainal', 'adi', 'aditya', 'arif', 'arifin', 'bagus', 'bayu', 'dani',
  'deni', 'deny', 'ferry', 'feri', 'firman', 'gunawan', 'hari', 'haryanto', 'hasan',
  'herman', 'irfan', 'iwan', 'rudy', 'rudi', 'sigit', 'triyono', 'widodo', 'yoga',
  'yusuf', 'zulkifli', 'fadli', 'ridwan', 'suhendra', 'supri', 'supriyadi', 'hidayat',
  'muhammad', 'mohamad', 'muh', 'syamsul', 'umar', 'ali', 'chairul', 'faisal', 'heru'
])

/** Prediksi sapaan Pak / Ibu secara otomatis berdasarkan nama kontak */
export function detectSalutationTitle(name: string): 'Pak' | 'Ibu' | 'Bapak/Ibu' {
  const clean = name.trim().toLowerCase()
  if (!clean) return 'Bapak/Ibu'

  const words = clean.split(/[\s._-]+/).filter(Boolean)
  const first = words[0] || ''

  // 1. Cek suku kata pertama
  if (FEMALE_NAMES.has(first)) return 'Ibu'
  if (MALE_NAMES.has(first)) return 'Pak'

  // 2. Cek seluruh kata dan akhiran umum wanita
  for (const w of words) {
    if (FEMALE_NAMES.has(w)) return 'Ibu'
    if (w.endsWith('wati') || w.endsWith('nita') || w.endsWith('tuti') || w.endsWith('astuti') || w.endsWith('dini')) {
      return 'Ibu'
    }
  }

  // 3. Cek seluruh kata dan akhiran umum pria
  for (const w of words) {
    if (MALE_NAMES.has(w)) return 'Pak'
    if (w.endsWith('yanto') || w.endsWith('yono') || w.endsWith('putro') || w.endsWith('saputra')) {
      return 'Pak'
    }
  }

  return 'Bapak/Ibu'
}

/** Rapikan sapaan customer/kontak dengan auto-detect Ibu/Pak agar natural dan tidak dobel seperti 'Pak/Bu Ibu Maya' */
export function formatCustomerSalutation(contact?: string, customerName?: string): string {
  const cust = (customerName || '').trim()
  const raw = (contact || '').trim()

  if (!raw || raw === '—' || raw === '-') {
    return cust ? `Bapak/Ibu (${cust})` : 'Bapak/Ibu'
  }

  // Bersihkan spasi ganda
  const clean = raw.replace(/\s+/g, ' ')

  // Deteksi bila sudah ada sapaan seperti Pak, Bapak, Bpk, Ibu, Bu, Mbak, Mas, dll.
  const honorificMatch = clean.match(/^(Pak|Bapak|Bpk\.?|Ibu|Bu\.?|Mbak|Mas)\b\s*(.*)$/i)
  if (honorificMatch) {
    const rawHonorific = honorificMatch[1].toLowerCase()
    const personName = honorificMatch[2].trim()

    let normHonorific = 'Pak'
    if (rawHonorific.startsWith('bu') || rawHonorific === 'ibu') {
      normHonorific = 'Ibu'
    } else if (rawHonorific === 'mbak') {
      normHonorific = 'Mbak'
    } else if (rawHonorific === 'mas') {
      normHonorific = 'Mas'
    } else {
      normHonorific = 'Pak' // 'bpk.', 'bpk', 'pak', 'bapak' dinormalisasi jadi 'Pak' yang ramah & sopan
    }

    const displayName = personName ? `${normHonorific} ${personName}` : clean
    return cust ? `${displayName} (${cust})` : displayName
  }

  // Jika nama kontak belum ada awalan honorifik (mis. 'Maya', 'Hendra', 'Ratna', 'Budi'):
  // Lakukan auto-detect Ibu atau Pak secara cerdas
  const detectedTitle = detectSalutationTitle(clean)
  const titleName = `${detectedTitle} ${clean}`

  return cust ? `${titleName} (${cust})` : titleName
}

/** Salam otomatis sesuai jam lokal saat ini */
export function getTimeGreeting(now: Date = new Date()): string {
  const hour = now.getHours()
  if (hour >= 5 && hour < 11) return 'Selamat pagi'
  if (hour >= 11 && hour < 15) return 'Selamat siang'
  if (hour >= 15 && hour < 18) return 'Selamat sore'
  return 'Selamat malam'
}

/** Generate format teks pesan WhatsApp siap kirim / broadcast per item reminder (bersih, rapi, minimal bintang) */
export function formatWhatsAppMessage(item: ReminderItem, today: string = todayISO()): string {
  const customTemplates = loadWATemplates()
  const greeting = getTimeGreeting()
  const recipient = formatCustomerSalutation(item.customer?.contact)
  const custName = item.customer?.name || item.plan.customerName || 'Customer'
  const custSuffix = custName ? ` (${custName})` : ''
  const model = cleanModel(item.unit?.model || item.plan.unitModel) || 'Unit'
  const serial = item.unit?.serial || item.plan.serial || ''
  const unitLabel = serial ? `${model} (SN: ${serial})` : model
  const job = item.plan.job || 'Servis Berkala'
  const schedDate = item.plan.plannedDate ? fmt(item.plan.plannedDate) : '-'
  const loc =
    item.customer?.location?.trim() ||
    cleanZoneName(item.customer?.areaZone || item.plan.areaZone || item.unit?.areaZone) ||
    'Site'
  const hmTarget = item.plan.hmInterval ? `${item.plan.hmInterval} HM` : item.unit?.hm ? `${item.unit.hm} HM` : '250 HM'
  const validMechs = item.mechanics.filter(isMechanic)
  const mechs = validMechs.map((m) => m.name).join(', ') || 'Mekanik'
  const partsSummary = item.parts.length > 0
    ? item.parts.map((p) => `${p.description || p.material} (${p.qty}x)`).slice(0, 3).join(', ')
    : 'Paket filter & oli standar'
  const branchName = item.unit?.branch ? `Cabang ${item.unit.branch}` : 'Bina Pertiwi'

  // 1. OVERDUE (Mengingatkan unit sudah melewati waktu servis)
  if (item.category === 'overdue') {
    const overdueDays = Math.abs(item.diffDays)
    const sisaHariStr = overdueDays > 0 ? `Lewat ${overdueDays} hari` : 'Hari ini'
    if (customTemplates.serviceOverdue) {
      return applyWATokens(customTemplates.serviceOverdue, {
        salam: greeting,
        pic: recipient,
        customer: custName,
        model,
        sn: serial,
        job,
        tanggal: schedDate,
        sisaHari: sisaHariStr,
        lokasi: loc,
        hm: hmTarget,
        teknisi: mechs,
        part: partsSummary,
        cabang: branchName,
      })
    }
    const overdueNotice = overdueDays > 0 ? ` (Lewat ${overdueDays} hari)` : ''
    const schedLine = schedDate ? `• Jadwal: ${schedDate}${overdueNotice}\n` : ''

    return formatSafeWhatsAppText(
      `${greeting} ${recipient}${custSuffix}\n\n` +
      `Saya Planner dari PT Bina Pertiwi.\n` +
      `Izin konfirmasi dan koordinasi terkait servis unit:\n\n` +
      `• Unit: ${unitLabel}\n` +
      `• Pekerjaan: Servis Berkala (${job})\n` +
      schedLine +
      `• Status: Sudah melewati jadwal servis rutin\n\n` +
      `Kira-kira kapan unit standby dan bisa kami jadwalkan untuk pengerjaan servisnya?\n\n` +
      `Terima kasih banyak atas perhatian dan kerja samanya.`
    )
  }

  // 2. SERVICE H-7 & HARI INI (Mengingatkan & membuat janjian servis yang fleksibel)
  if (item.category === 'upcoming_7d' || item.category === 'today') {
    const sisaDays = item.diffDays
    const sisaHariStr = sisaDays === 0 ? 'Hari ini' : `H-${sisaDays} hari lagi`
    if (customTemplates.serviceUpcoming) {
      return applyWATokens(customTemplates.serviceUpcoming, {
        salam: greeting,
        pic: recipient,
        customer: custName,
        model,
        sn: serial,
        job,
        tanggal: schedDate,
        sisaHari: sisaHariStr,
        lokasi: loc,
        hm: hmTarget,
        teknisi: mechs,
        part: partsSummary,
        cabang: branchName,
      })
    }
    return formatSafeWhatsAppText(
      `${greeting} ${recipient}${custSuffix}\n\n` +
      `Saya Planner dari PT Bina Pertiwi.\n` +
      `Izin mengingatkan, unit berikut sudah mendekati waktu servis berkala:\n\n` +
      `• Unit: ${unitLabel}\n` +
      `• Pekerjaan: Servis Berkala (${job})\n` +
      `• Rencana: ${schedDate} (${sisaHariStr})\n` +
      `• Lokasi Site: ${loc}\n\n` +
      `Kira-kira kapan unit standby atau ada waktu luang agar bisa kami jadwalkan kunjungan teknisi untuk pengerjaannya?\n\n` +
      `Mohon infonya ya, terima kasih banyak atas kerja samanya.`
    )
  }

  // 3. SERVICE -30 (Konfirmasi kebutuhan part & penawaran oli)
  if (customTemplates.serviceUpcoming30d) {
    return applyWATokens(customTemplates.serviceUpcoming30d, {
      salam: greeting,
      pic: recipient,
      customer: custName,
      model,
      sn: serial,
      job,
      tanggal: schedDate,
      sisaHari: item.diffDays > 0 ? `H-${item.diffDays} hari lagi` : 'Bulan depan',
      lokasi: loc,
      hm: hmTarget,
      teknisi: mechs,
      part: partsSummary,
      cabang: branchName,
    })
  }

  return formatSafeWhatsAppText(
    `${greeting} ${recipient}${custSuffix}\n\n` +
    `Saya Planner dari PT Bina Pertiwi.\n` +
    `Bulan depan unit berikut dijadwalkan masuk servis berkala:\n\n` +
    `• Unit: ${unitLabel}\n` +
    `• Pekerjaan: Servis Berkala (${job})\n` +
    `• Rencana: ${schedDate}\n` +
    `• Lokasi Site: ${loc}\n\n` +
    `• Kebutuhan Part:\n` +
    `- Filter: Free / Disediakan\n` +
    `- Oli: Penawaran Oli Resmi PT Bina Pertiwi\n\n` +
    `Jika berkenan kami ajukan penawaran untuk olinya, sehingga kami bawakan saat tim teknisi meluncur agar operasional Bapak/Ibu lebih praktis.\n\n` +
    `Mohon konfirmasinya ya, terima kasih banyak atas kerja samanya.`
  )
}

/** Generate format teks pesan WhatsApp untuk follow-up MOM Action Item (ke PIC Karyawan) */
export function formatMOMWhatsAppMessage(item: MOMReminderItem, targetEmployee?: Mechanic): string {
  const customTemplates = loadWATemplates()
  const shortName = targetEmployee
    ? getEmployeeShortName(targetEmployee.name)
    : item.action.pic && item.action.pic.length > 0
      ? item.action.pic.map((p) => getPicDisplayName(p, [])).join(', ')
      : 'PIC'
  const greeting = getTimeGreeting()
  const task = item.action.description || 'Task MOM'
  const dueDateStr = item.dueDate ? fmt(item.dueDate) : '-'
  const noteStr = item.alertNote ? item.alertNote : 'Sedang dalam proses follow up'
  const momTitle = item.mom?.title || 'Rapat Operasional'
  const custName = item.customer?.name || 'Customer'

  if (customTemplates.momFollowup) {
    return applyWATokens(customTemplates.momFollowup, {
      salam: greeting,
      pic: shortName,
      customer: custName,
      tugas: task,
      tanggal: dueDateStr,
      sisaHari: item.urgencyLabel || 'Segera',
      catatan: noteStr,
      rapat: momTitle,
      cabang: 'Bina Pertiwi',
    })
  }

  const targetLine = item.dueDate ? `\n• Target: ${dueDateStr}` : ''
  const noteLine = item.alertNote ? `\n• Catatan: ${item.alertNote}` : ''
  const closing = targetEmployee
    ? 'Gimana progresnya, aman? Info ya Mas, makasih!'
    : 'Gimana progresnya, aman? Info ya, makasih!'

  return formatSafeWhatsAppText(
    `Halo Mas ${shortName}\n\n` +
    `Mau follow up task:\n` +
    `• ${task}` +
    targetLine +
    noteLine +
    `\n\n${closing}`
  )
}

/** Generate format teks pesan WhatsApp briefing penugasan servis ke Mekanik / Karyawan - bersih tanpa icon emoji dan tanda bintang (*) */
export function formatMechanicDispatchWhatsAppMessage(item: ReminderItem, mechanic: Mechanic, today: string = todayISO()): string {
  const customTemplates = loadWATemplates()
  const greeting = getTimeGreeting()
  const shortName = getEmployeeShortName(mechanic.name) || mechanic.name
  const model = cleanModel(item.unit?.model || item.plan.unitModel) || 'Unit'
  const serial = item.unit?.serial || item.plan.serial || '—'
  const custName = item.customer?.name || item.plan.customerName || 'Customer'
  // Lokasi diambil dari data customer di Master Data (bukan alamat HO Jakarta di Excel)
  const loc =
    item.customer?.location?.trim() ||
    cleanZoneName(item.customer?.areaZone || item.plan.areaZone || item.unit?.areaZone) ||
    'Site'
  const job = item.plan.job || 'Servis Berkala'
  const dateStr = item.plan.plannedDate === today ? 'Hari Ini' : fmt(item.plan.plannedDate)
  const partsSummary = item.parts.length > 0
    ? `\n• Part (${item.parts.length} line): ` + item.parts.map((p) => `${p.description || p.material} (${p.qty}x)`).slice(0, 3).join(', ') + (item.parts.length > 3 ? '...' : '')
    : ''

  if (customTemplates.mechanicDispatch) {
    return applyWATokens(customTemplates.mechanicDispatch, {
      salam: greeting,
      pic: item.customer?.contact || 'Customer',
      customer: custName,
      model,
      sn: serial,
      job,
      tanggal: dateStr,
      sisaHari: item.diffDays <= 0 ? 'Hari Ini' : `H-${item.diffDays} hari lagi`,
      lokasi: loc,
      teknisi: shortName,
      part: partsSummary.trim() || 'Paket filter & oli standar',
      cabang: item.unit?.branch ? `Cabang ${item.unit.branch}` : 'Bina Pertiwi',
    })
  }

  return formatSafeWhatsAppText(
    `${greeting} Mas ${shortName}\n\n` +
    `Info Penugasan Servis Lapangan:\n` +
    `• Unit: ${model} (SN: ${serial})\n` +
    `• Customer: ${custName}\n` +
    `• Lokasi: ${loc}\n` +
    `• Jadwal: ${dateStr}\n` +
    `• Pekerjaan: ${job}\n` +
    `• Status Part: ${item.plan.partStatus === 'ready' ? 'Siap / Ready' : 'Cek Kesiapan Part'}` +
    partsSummary +
    `\n\nMohon dipersiapkan tools dan koordinasi dengan customer ya Mas. Semangat dan safety first!`
  )
}

/** Generate format teks pesan WhatsApp siap kirim untuk notifikasi H-30 masa garansi berakhir */
export function formatWarrantyWhatsAppMessage(item: WarrantyReminderItem, today: string = todayISO()): string {
  const customTemplates = loadWATemplates()
  const greeting = getTimeGreeting()
  const recipient = formatCustomerSalutation(item.customer?.contact)
  const custName = item.customer?.name || 'Customer'
  const custSuffix = custName ? ` (${custName})` : ''
  const model = cleanModel(item.unit.model) || 'Unit'
  const serial = item.unit.serial || ''
  const unitLabel = serial ? `${model} (SN: ${serial})` : model
  const wEnd = fmt(item.warrantyEndDate)
  const daysLeft = item.diffDays

  let daysInfo = ''
  if (item.isExceededWarrantyWindow && item.exceededPlans && item.exceededPlans.length > 0) {
    const jobs = item.exceededPlans.map((p) => `${p.job} (${fmt(p.plannedDate)})`).join(', ')
    daysInfo = `PERHATIAN: Rencana servis ${jobs} terjadwal melebihi batas masa garansi (${wEnd})`
  } else if (daysLeft < 0) {
    daysInfo = `Masa garansi telah berakhir ${Math.abs(daysLeft)} hari yang lalu (${wEnd})`
  } else if (daysLeft === 0) {
    daysInfo = `Hari ini adalah hari terakhir masa garansi (${wEnd})`
  } else if (daysLeft === 1) {
    daysInfo = `Masa garansi akan berakhir BESOK (${wEnd})`
  } else {
    daysInfo = `Masa garansi akan berakhir ${daysLeft} hari lagi (${wEnd})`
  }

  if (customTemplates.warrantyReminder) {
    return applyWATokens(customTemplates.warrantyReminder, {
      salam: greeting,
      pic: recipient,
      customer: custName,
      model,
      sn: serial,
      garansi: wEnd,
      sisaHari: daysInfo,
      lokasi: item.customer?.location || 'Site',
      cabang: item.unit.branch ? `Cabang ${item.unit.branch}` : 'Bina Pertiwi',
    })
  }

  const adviceText =
    item.isExceededWarrantyWindow && item.exceededPlans && item.exceededPlans.length > 0
      ? `Mengingat terdapat rencana servis yang pelaksanaannya melampaui tanggal batas garansi (${wEnd}), kami sangat menyarankan agar jadwal pelaksanaan dapat DIMAJUKAN sebelum masa garansi berakhir agar hak servis berkala gratis dan klaim garansi prinsipal tetap tercover sepenuhnya.\n\n`
      : daysLeft < 0
        ? `Mengingat masa garansi unit telah berakhir namun masih terdapat servis yang belum selesai, mohon koordinasi segera agar penanganan unit dapat dipastikan status garansinya.\n\n`
        : `Mengingat masa garansi unit sudah mendekati batas akhir (-30 Hari), kami menyarankan agar pekerjaan servis berkala / free service garansi segera dijadwalkan dan diselesaikan sebelum masa garansi berakhir agar garansi prinsipal tetap tercover sepenuhnya.\n\n`

  return formatSafeWhatsAppText(
    `${greeting} ${recipient}${custSuffix}\n\n` +
    `Saya Planner dari PT Bina Pertiwi.\n` +
    `Izin menginformasikan terkait masa garansi unit ${unitLabel}:\n\n` +
    `• Batas Garansi: ${wEnd}\n` +
    `• Lokasi Site: ${item.customer?.location || 'Site'}\n\n` +
    `• Status Garansi: ${daysInfo}\n\n` +
    adviceText +
    `Kira-kira kapan unit standby agar teknisi kami dapat dijadwalkan untuk kunjungan servis sebelum masa garansi habis?\n\n` +
    `Terima kasih atas perhatian dan kerja samanya.`
  )
}

