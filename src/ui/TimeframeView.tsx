import { useState, useMemo } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { ServicePlan, Unit, Mechanic, DB } from '../types'
import { upsert } from '../db'
import {
  fmt,
  todayISO,
  parseISO,
  toISO,
  diffDays,
  addDays,
  fmtMonthLong,
} from '../dates'
import {
  customerName,
  mechanicNames,
  resolvePlanUnit,
  resolvePlanCustomer,
  isMechanic,
} from '../selectors'
import { cleanModel, effDate, getAreaZoneOfPlan } from '../rules'
import {
  ROUTE_CORRIDORS,
  getCorridorForZoneOrCustomer,
  getTechnicianOrigin,
  SDP_PALEMBANG_HUB,
} from '../corridors'
import { Badge, type Tone } from './Badge'
import { useIsMobile } from '../utils/useIsMobile'
import { PlanServiceModal } from '../pages/PlansModal'
import { ExecutionTrackingModal } from '../pages/ExecutionTrackingModal'
import sapDurations from '../data/sapTasklistDurations.json'

/**
 * Standar waktu pengerjaan servis referensi Tasklist di SAP (Sheet 1)
 * Mencakup 97 model alat berat (Forklift, Genset, Tractor Kubota, dll.)
 */
function lookupSapJobHours(model: string, job: string): { hours: number; isExactSap: boolean } {
  const cleanMod = (model || '').replace(/\r\n/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase()
  const cleanJob = (job || '').trim().toUpperCase()

  // 1. Coba exact match di database SAP
  let sapEntry = (sapDurations as Record<string, any>)[cleanMod]

  // 2. Jika tidak ada, coba partial match
  if (!sapEntry) {
    for (const key of Object.keys(sapDurations)) {
      if (cleanMod.includes(key) || key.includes(cleanMod)) {
        sapEntry = (sapDurations as Record<string, any>)[key]
        break
      }
    }
  }

  if (sapEntry) {
    if (cleanJob.includes('FGC') || cleanJob.includes('DFGC')) return { hours: sapEntry.DFGC || 6, isExactSap: true }
    if (cleanJob.includes('PS1')) return { hours: sapEntry.PS1 || 4, isExactSap: true }
    if (cleanJob.includes('PS2')) return { hours: sapEntry.PS2 || 5, isExactSap: true }
    if (cleanJob.includes('PS3')) return { hours: sapEntry.PS3 || 6, isExactSap: true }
  }

  // Fallback standar jika model baru belum ada di tasklist
  if (cleanJob.includes('FGC')) return { hours: 6, isExactSap: false }
  if (cleanJob.includes('PS1')) return { hours: 4, isExactSap: false }
  if (cleanJob.includes('PS2')) return { hours: 5, isExactSap: false }
  if (cleanJob.includes('PS3')) return { hours: 6, isExactSap: false }
  return { hours: 4, isExactSap: false }
}

/**
 * Mendeteksi apakah pekerjaan berlokasi di dalam Kota Palembang (Lokal)
 * atau di Luar Kota (butuh 1 hari berangkat & 1 hari pulang).
 */
function isPalembangLocal(plan: ServicePlan, db: DB): boolean {
  const u = resolvePlanUnit(db, plan)
  const c = resolvePlanCustomer(db, plan)
  const loc = (u?.location || plan.location || '').toLowerCase()
  const zone = (getAreaZoneOfPlan(db, plan) || '').toLowerCase()
  const cName = (c?.name || plan.customerName || '').toLowerCase()

  // Keyword area luar Palembang
  if (
    zone.includes('banyuasin') ||
    zone.includes('sungai lilin') ||
    zone.includes('sekayu') ||
    zone.includes('enim') ||
    zone.includes('lahat') ||
    zone.includes('linggau') ||
    zone.includes('jambi') ||
    zone.includes('lampung') ||
    zone.includes('bangka') ||
    zone.includes('belitung') ||
    loc.includes('banyuasin') ||
    loc.includes('sungai lilin') ||
    loc.includes('sekayu') ||
    loc.includes('muara enim') ||
    loc.includes('tanjung enim') ||
    loc.includes('lahat') ||
    loc.includes('linggau') ||
    loc.includes('jambi') ||
    loc.includes('lampung') ||
    loc.includes('bangka') ||
    loc.includes('belitung')
  ) {
    return false
  }

  // Khusus customer industri lokal Palembang
  if (
    cName.includes('united tractors') ||
    cName.includes('kereta api logistik') ||
    cName.includes('wira wisesa') ||
    cName.includes('sinergi properti') ||
    cName.includes('bank indonesia')
  ) {
    return true
  }

  // Jika eksplisit mengandung Palembang atau Jl. Soekarno-Hatta
  if (zone.includes('palembang') || loc.includes('palembang') || loc.includes('soekarno-hatta')) {
    return true
  }

  // Deteksi koridor rute: jika jarak > 30 km dari hub, bukan lokal
  const corridor = getCorridorForZoneOrCustomer(zone || cName)
  const stop = corridor.stops.find((s) => s.customerMatch?.some((cm) => cName.includes(cm.toLowerCase())))
  if (stop && stop.kmFromHub > 30) return false

  return zone.includes('palembang')
}

/** Format desimal jam ke tampilan jam & menit (misal 3.5 jam -> 3j 30m) */
function fmtHours(h: number): string {
  if (h <= 0) return '0j'
  const fullHours = Math.floor(h)
  const mins = Math.round((h - fullHours) * 60)
  if (mins === 0) return `${fullHours}j`
  if (fullHours === 0) return `${mins}m`
  return `${fullHours}j ${mins}m`
}

/** Format angka jam float ke string waktu HH:MM (misal 8.5 -> "08:30") */
function floatToTime(f: number): string {
  const hours = Math.floor(f)
  const mins = Math.round((f - hours) * 60)
  const hh = String(Math.max(0, Math.min(23, hours))).padStart(2, '0')
  const mm = String(Math.max(0, Math.min(59, mins))).padStart(2, '0')
  return `${hh}:${mm}`
}

/** Mendapatkan jumlah hari dalam satu bulan tertentu (YYYY-MM) */
function getDaysInMonth(yearMonth: string): number {
  const [y, m] = yearMonth.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

/** Tipe status jadwal per hari untuk satu mekanik */
export type DayActivityType =
  | 'berangkat' // 1 Hari Berangkat (Mobilisasi OTW Luar Kota)
  | 'kerja-site' // 1 Hari Kerja di Site Customer (Luar Kota)
  | 'menginap' // Menginap di Site / Mess / Standby
  | 'pindah-lokasi' // Pindah Lokasi Antar Site
  | 'pulang' // 1 Hari Pulang (Mobilisasi Kembali ke Palembang)
  | 'lokal' // Servis Lokal Palembang (PP di hari yang sama)
  | 'standby' // Standby di Workshop Cabang

export interface DayScheduleInfo {
  date: string
  type: DayActivityType
  label: string
  subtitle: string
  color: string
  bg: string
  border: string
  plans: ServicePlan[]
  isOvernight?: boolean
  relatedOutstationPlan?: ServicePlan
  sapHours?: number
}

interface TimeframeViewProps {
  plans?: ServicePlan[]
}

export default function TimeframeView({ plans: filteredPlans }: TimeframeViewProps) {
  const { db } = useApp()
  const { currentBranch } = useAuth()
  const isMobile = useIsMobile(768)
  const today = todayISO()

  // State navigasi & filter
  const [viewMode, setViewMode] = useState<'monthly' | 'daily'>('monthly')
  const [selectedMonth, setSelectedMonth] = useState<string>(() => today.slice(0, 7)) // YYYY-MM
  const [selectedDate, setSelectedDate] = useState<string>(today)
  const [mechanicFilter, setMechanicFilter] = useState<string>('all')
  const [corridorFilter, setCorridorFilter] = useState<string>('all')

  // Modal interaksi edit & tracking
  const [editPlan, setEditPlan] = useState<ServicePlan | null>(null)
  const [trackingPlan, setTrackingPlan] = useState<ServicePlan | null>(null)

  // Sumber rencana servis
  const allPlans = useMemo(() => filteredPlans ?? db.servicePlans, [filteredPlans, db.servicePlans])

  // Daftar mekanik aktif cabang
  const activeMechanics = useMemo(() => {
    const list = (db.mechanics || []).filter((m) => {
      if (!m || m.active === false) return false
      if (!isMechanic(m)) return false
      if (currentBranch && currentBranch !== 'HO') {
        return (m.branch || '').toUpperCase() === currentBranch.toUpperCase()
      }
      return true
    })
    return list.sort((a, b) => a.name.localeCompare(b.name))
  }, [db.mechanics, currentBranch])

  // Hari-hari dalam bulan yang dipilih
  const daysInCurrentMonth = useMemo(() => getDaysInMonth(selectedMonth), [selectedMonth])
  const monthDaysList = useMemo(() => {
    const list: string[] = []
    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const dayStr = String(d).padStart(2, '0')
      list.push(`${selectedMonth}-${dayStr}`)
    }
    return list
  }, [selectedMonth, daysInCurrentMonth])

  // --- MESIN KALKULASI ATURAN PERJALANAN LUAR KOTA & STANDAR SAP ---
  // Aturan: Semua pekerjaan di luar Palembang butuh 1 hari untuk berangkat dan 1 hari untuk pulang
  const mechanicMonthlySchedules = useMemo(() => {
    const result = new Map<string, Map<string, DayScheduleInfo>>()

    // Inisialisasi map untuk seluruh mekanik
    activeMechanics.forEach((m) => {
      result.set(m.id, new Map())
    })
    result.set('unassigned', new Map())

    // 1. Petakan seluruh job per mekanik berdasarkan tanggal efektif
    const plansByMec = new Map<string, Map<string, ServicePlan[]>>()
    activeMechanics.forEach((m) => plansByMec.set(m.id, new Map()))
    plansByMec.set('unassigned', new Map())

    allPlans.forEach((p) => {
      if (!p) return
      const pDate = effDate(db, p, today)
      const mIds = p.mechanicIds && p.mechanicIds.length > 0 ? p.mechanicIds : p.mechanicId ? [p.mechanicId] : []

      if (mIds.length === 0) {
        const uMap = plansByMec.get('unassigned')!
        if (!uMap.has(pDate)) uMap.set(pDate, [])
        uMap.get(pDate)!.push(p)
      } else {
        mIds.forEach((mId) => {
          if (plansByMec.has(mId)) {
            const mMap = plansByMec.get(mId)!
            if (!mMap.has(pDate)) mMap.set(pDate, [])
            mMap.get(pDate)!.push(p)
          }
        })
      }
    })

    // 2. Terapkan aturan 1 Hari Berangkat & 1 Hari Pulang untuk setiap mekanik
    plansByMec.forEach((dateMap, mId) => {
      const scheduleMap = result.get(mId)!

      // Cek setiap tanggal dalam bulan
      monthDaysList.forEach((dStr) => {
        const plansOnDay = dateMap.get(dStr) || []

        if (plansOnDay.length > 0) {
          // Ada pekerjaan di tanggal ini
          const hasOutstation = plansOnDay.some((p) => !isPalembangLocal(p, db))

          if (!hasOutstation) {
            // Semua pekerjaan adalah lokal Palembang (PP hari yang sama)
            const firstPlan = plansOnDay[0]
            const u = resolvePlanUnit(db, firstPlan)
            const c = resolvePlanCustomer(db, firstPlan)
            const cName = c?.name || (u ? customerName(db, u.customerId) : firstPlan.customerName || 'Customer')
            const sap = lookupSapJobHours(u?.model || firstPlan.unitModel || '', firstPlan.job)

            scheduleMap.set(dStr, {
              date: dStr,
              type: 'lokal',
              label: `Lokal: ${cName.slice(0, 10)}`,
              subtitle: `${firstPlan.job} (${sap.hours}j SAP) — PP Hari Ini`,
              color: '#38bdf8',
              bg: 'rgba(56, 189, 248, 0.18)',
              border: '#0284c7',
              plans: plansOnDay,
              isOvernight: false,
              sapHours: sap.hours,
            })
          } else {
            // Pekerjaan di luar Palembang -> Hari Kerja di Site (Standar Jam SAP) + Menginap
            const outPlan = plansOnDay.find((p) => !isPalembangLocal(p, db)) || plansOnDay[0]
            const u = resolvePlanUnit(db, outPlan)
            const c = resolvePlanCustomer(db, outPlan)
            const cName = c?.name || (u ? customerName(db, u.customerId) : outPlan.customerName || 'Customer')
            const zone = getAreaZoneOfPlan(db, outPlan) || cName
            const sap = lookupSapJobHours(u?.model || outPlan.unitModel || '', outPlan.job)

            scheduleMap.set(dStr, {
              date: dStr,
              type: 'kerja-site',
              label: `Kerja: ${cName.slice(0, 10)}`,
              subtitle: `${outPlan.job} (${sap.hours}j SAP) — Site ${zone}`,
              color: '#60a5fa',
              bg: 'rgba(37, 99, 235, 0.25)',
              border: '#3b82f6',
              plans: plansOnDay,
              isOvernight: true,
              relatedOutstationPlan: outPlan,
              sapHours: sap.hours,
            })
          }
        } else {
          // Tidak ada rencana servis di tanggal dStr ini.
          // Cek apakah hari ini menjadi Hari Berangkat (H-1) atau Hari Pulang (H+1)
          const nextDay = addDays(dStr, 1)
          const prevDay = addDays(dStr, -1)

          const nextPlans = dateMap.get(nextDay) || []
          const prevPlans = dateMap.get(prevDay) || []

          const nextHasOutstation = nextPlans.some((p) => !isPalembangLocal(p, db))
          const prevHasOutstation = prevPlans.some((p) => !isPalembangLocal(p, db))

          if (nextHasOutstation && !prevHasOutstation) {
            // BESOK ada pekerjaan di luar Palembang -> HARI INI: 1 HARI BERANGKAT
            const outPlan = nextPlans.find((p) => !isPalembangLocal(p, db))!
            const u = resolvePlanUnit(db, outPlan)
            const c = resolvePlanCustomer(db, outPlan)
            const cName = c?.name || (u ? customerName(db, u.customerId) : outPlan.customerName || 'Site')
            const zone = getAreaZoneOfPlan(db, outPlan) || cName

            scheduleMap.set(dStr, {
              date: dStr,
              type: 'berangkat',
              label: `🚗 1 Hari Berangkat`,
              subtitle: `OTW ke ${zone} (${cName.slice(0, 12)})`,
              color: '#fb923c',
              bg: 'rgba(249, 115, 22, 0.22)',
              border: '#f97316',
              plans: [],
              relatedOutstationPlan: outPlan,
              isOvernight: true,
            })
          } else if (prevHasOutstation && !nextHasOutstation) {
            // KEMARIN ada pekerjaan di luar Palembang -> HARI INI: 1 HARI PULANG
            const outPlan = prevPlans.find((p) => !isPalembangLocal(p, db))!
            const u = resolvePlanUnit(db, outPlan)
            const c = resolvePlanCustomer(db, outPlan)
            const cName = c?.name || (u ? customerName(db, u.customerId) : outPlan.customerName || 'Site')
            const zone = getAreaZoneOfPlan(db, outPlan) || cName

            scheduleMap.set(dStr, {
              date: dStr,
              type: 'pulang',
              label: `🏠 1 Hari Pulang`,
              subtitle: `Kembali ke Hub Palembang dari ${zone}`,
              color: '#4ade80',
              bg: 'rgba(34, 197, 94, 0.22)',
              border: '#22c55e',
              plans: [],
              relatedOutstationPlan: outPlan,
              isOvernight: false,
            })
          } else if (prevHasOutstation && nextHasOutstation) {
            // Diapit dua pekerjaan luar kota -> MENGINAP / PINDAH LOKASI
            const outPlan = nextPlans.find((p) => !isPalembangLocal(p, db))!
            scheduleMap.set(dStr, {
              date: dStr,
              type: 'pindah-lokasi',
              label: `🚙 Pindah Lokasi / Standby`,
              subtitle: `Persiapan servis berikutnya di site`,
              color: '#facc15',
              bg: 'rgba(234, 179, 8, 0.22)',
              border: '#eab308',
              plans: [],
              relatedOutstationPlan: outPlan,
              isOvernight: true,
            })
          } else {
            // Standby di workshop cabang Palembang
            scheduleMap.set(dStr, {
              date: dStr,
              type: 'standby',
              label: '',
              subtitle: 'Standby Workshop Cabang',
              color: 'var(--muted)',
              bg: 'transparent',
              border: 'transparent',
              plans: [],
              isOvernight: false,
            })
          }
        }
      })
    })

    return result
  }, [allPlans, activeMechanics, monthDaysList, db, today])

  // Navigasi bulan
  function handlePrevMonth() {
    const [y, m] = selectedMonth.split('-').map(Number)
    const prevDate = new Date(y, m - 2, 1)
    setSelectedMonth(toISO(prevDate).slice(0, 7))
  }

  function handleNextMonth() {
    const [y, m] = selectedMonth.split('-').map(Number)
    const nextDate = new Date(y, m, 1)
    setSelectedMonth(toISO(nextDate).slice(0, 7))
  }

  function handleJumpToday() {
    setSelectedMonth(today.slice(0, 7))
    setSelectedDate(today)
  }

  // --- KALKULASI KPI BULANAN ---
  const monthlyMetrics = useMemo(() => {
    let totalJobs = 0
    let totalSapHours = 0
    let totalDepartureDays = 0
    let totalReturnDays = 0
    let totalOvernightDays = 0
    let totalKm = 0

    mechanicMonthlySchedules.forEach((scheduleMap) => {
      scheduleMap.forEach((info) => {
        if (info.type === 'kerja-site' || info.type === 'lokal') {
          totalJobs += info.plans.length
          totalSapHours += info.sapHours || 4
        }
        if (info.type === 'berangkat') {
          totalDepartureDays++
          totalKm += 140
        }
        if (info.type === 'pulang') {
          totalReturnDays++
          totalKm += 140
        }
        if (info.isOvernight) {
          totalOvernightDays++
        }
      })
    })

    return {
      totalJobs,
      totalSapHours,
      totalDepartureDays,
      totalReturnDays,
      totalOvernightDays,
      totalMobilizationDays: totalDepartureDays + totalReturnDays,
      totalKm,
    }
  }, [mechanicMonthlySchedules])

  // --- KALKULASI DETAIL HARIAN (DAILY DRILL-DOWN 07:00 - 19:00) ---
  const dailySchedules = useMemo(() => {
    const list: Array<{
      mechanic: Mechanic | { id: string; name: string; role?: string }
      dayInfo: DayScheduleInfo
      itinerary: Array<{
        timeRange: string
        title: string
        desc: string
        icon: string
        color: string
        plan?: ServicePlan
        mapsQuery?: string
      }>
    }> = []

    activeMechanics
      .filter((m) => mechanicFilter === 'all' || m.id === mechanicFilter)
      .forEach((m) => {
        const scheduleMap = mechanicMonthlySchedules.get(m.id)
        if (!scheduleMap) return
        const dayInfo = scheduleMap.get(selectedDate)
        if (!dayInfo || dayInfo.type === 'standby') return

        const origin = getTechnicianOrigin(m.name)
        const itinerary: Array<any> = []

        if (dayInfo.type === 'berangkat') {
          const relPlan = dayInfo.relatedOutstationPlan
          const u = relPlan ? resolvePlanUnit(db, relPlan) : null
          const c = relPlan ? resolvePlanCustomer(db, relPlan) : null
          const cName = c?.name || relPlan?.customerName || 'Customer'
          const zone = relPlan ? getAreaZoneOfPlan(db, relPlan) : 'Luar Kota'

          itinerary.push({
            timeRange: '08:00 - 09:30',
            title: 'Persiapan Tooling, Parts & Safety PPE',
            desc: `Briefing & loading material servis di ${origin.name}`,
            icon: '🧰',
            color: '#f97316',
          })
          itinerary.push({
            timeRange: '09:30 - 12:00',
            title: `Mobilisasi Perjalanan Menuju ${zone}`,
            desc: `Berangkat via jalan lintas Sumatera menuju site ${cName}`,
            icon: '🚗',
            color: '#f97316',
            mapsQuery: relPlan?.location || zone,
          })
          itinerary.push({
            timeRange: '12:00 - 13:00',
            title: 'Ishoma (Istirahat, Sholat, Makan Siang)',
            desc: 'Rest area / transit perjalanan dinas',
            icon: '🍽️',
            color: '#64748b',
          })
          itinerary.push({
            timeRange: '13:00 - 16:30',
            title: `Lanjutan Perjalanan & Tiba di Site ${zone}`,
            desc: 'Check-in mess site, lapor ke security/PIC customer',
            icon: '🏨',
            color: '#a855f7',
            mapsQuery: relPlan?.location || zone,
          })
          itinerary.push({
            timeRange: '16:30 - 17:30',
            title: 'Safety Induction & Verifikasi Unit di Lokasi',
            desc: `Persiapan unit ${cleanModel(u?.model || relPlan?.unitModel)} untuk pengerjaan besok pagi`,
            icon: '📋',
            color: '#3b82f6',
            plan: relPlan,
          })
        } else if (dayInfo.type === 'kerja-site') {
          const mainPlan = dayInfo.plans[0] || dayInfo.relatedOutstationPlan
          const u = mainPlan ? resolvePlanUnit(db, mainPlan) : null
          const c = mainPlan ? resolvePlanCustomer(db, mainPlan) : null
          const cName = c?.name || mainPlan?.customerName || 'Customer'
          const sap = lookupSapJobHours(u?.model || mainPlan?.unitModel || '', mainPlan?.job || '')

          itinerary.push({
            timeRange: '08:00 - 08:30',
            title: 'Toolbox Meeting & JSA (Job Safety Analysis)',
            desc: `Pemeriksaan APD & koordinasi bersama PIC ${cName}`,
            icon: '🦺',
            color: '#f59e0b',
          })
          itinerary.push({
            timeRange: '08:30 - 12:00',
            title: `Eksekusi Servis Sesi 1: ${mainPlan?.job || 'PS'}`,
            desc: `${cleanModel(u?.model || mainPlan?.unitModel)} (SN: ${u?.serial || mainPlan?.serial || '-'})`,
            icon: '🔧',
            color: '#2563eb',
            plan: mainPlan,
          })
          itinerary.push({
            timeRange: '12:00 - 13:00',
            title: 'Ishoma (Istirahat & Makan Siang)',
            desc: 'Kantin site customer / mess',
            icon: '🍽️',
            color: '#64748b',
          })
          itinerary.push({
            timeRange: '13:00 - 16:00',
            title: `Finishing Servis & Testing QC Standar SAP (${sap.hours} Jam)`,
            desc: 'Running test, cek pressure hidrolik/oli & pengecekan akhir',
            icon: '🧪',
            color: '#2563eb',
            plan: mainPlan,
          })
          itinerary.push({
            timeRange: '16:00 - 17:00',
            title: 'Penandatanganan Berita Acara Servis & Menginap di Site',
            desc: 'Serah terima unit kepada customer & istirahat di mess',
            icon: '🏨',
            color: '#a855f7',
          })
        } else if (dayInfo.type === 'pulang') {
          const relPlan = dayInfo.relatedOutstationPlan
          const zone = relPlan ? getAreaZoneOfPlan(db, relPlan) : 'Site Luar Kota'

          itinerary.push({
            timeRange: '08:00 - 09:00',
            title: `Check-out Mess & Pelepasan dari Site ${zone}`,
            desc: 'Loading kembali tools dan sisa material ke mobil servis',
            icon: '📦',
            color: '#22c55e',
          })
          itinerary.push({
            timeRange: '09:00 - 12:00',
            title: 'Mobilisasi Perjalanan Pulang ke Palembang',
            desc: 'Perjalanan kembali melalui rute jalan lintas',
            icon: '🚗',
            color: '#22c55e',
          })
          itinerary.push({
            timeRange: '12:00 - 13:00',
            title: 'Ishoma (Makan Siang & Sholat)',
            desc: 'Rest area lintas Sumatera',
            icon: '🍽️',
            color: '#64748b',
          })
          itinerary.push({
            timeRange: '13:00 - 16:30',
            title: `Tiba di ${origin.name} (Hub Palembang)`,
            desc: 'Unloading peralatan, lapor SPPD & evaluasi hasil servis',
            icon: '🏢',
            color: '#22c55e',
          })
        } else if (dayInfo.type === 'lokal') {
          const firstPlan = dayInfo.plans[0]
          const u = resolvePlanUnit(db, firstPlan)
          const c = resolvePlanCustomer(db, firstPlan)
          const cName = c?.name || firstPlan.customerName || 'Customer'
          const sap = lookupSapJobHours(u?.model || firstPlan.unitModel || '', firstPlan.job)

          itinerary.push({
            timeRange: '08:00 - 08:45',
            title: `Berangkat dari Hub ke ${cName.slice(0, 15)}`,
            desc: `Mobilisasi lokal area Kota Palembang (${firstPlan.location || 'Site Palembang'})`,
            icon: '🚗',
            color: '#0284c7',
            mapsQuery: firstPlan.location || cName,
          })
          itinerary.push({
            timeRange: '08:45 - 12:00',
            title: `Pengerjaan Servis: ${firstPlan.job} (${cleanModel(u?.model || firstPlan.unitModel)})`,
            desc: `Standar waktu SAP: ${sap.hours} Jam (SN: ${u?.serial || firstPlan.serial || '-'})`,
            icon: '🔧',
            color: '#0284c7',
            plan: firstPlan,
          })
          itinerary.push({
            timeRange: '12:00 - 13:00',
            title: 'Ishoma (Istirahat & Makan Siang)',
            desc: 'Jeda operasional',
            icon: '🍽️',
            color: '#64748b',
          })
          itinerary.push({
            timeRange: '13:00 - 15:30',
            title: 'Testing QC & Penyelesaian Berita Acara',
            desc: 'Uji fungsi dan tanda tangan dokumen serah terima',
            icon: '📋',
            color: '#0284c7',
            plan: firstPlan,
          })
          itinerary.push({
            timeRange: '15:30 - 16:30',
            title: `Pulang Kembali ke ${origin.name}`,
            desc: 'Tiba kembali di cabang di hari yang sama (PP Lokal)',
            icon: '🏠',
            color: '#10b981',
          })
        }

        list.push({
          mechanic: m,
          dayInfo,
          itinerary,
        })
      })

    return list
  }, [mechanicMonthlySchedules, activeMechanics, mechanicFilter, selectedDate, db])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
      {/* =========================================================================
          TOP TOOLBAR & FILTER CONTROLS
          ========================================================================= */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          background: 'var(--panel)',
          padding: '12px 16px',
          borderRadius: '10px',
          border: '1px solid var(--border)',
        }}
      >
        {/* Left: View Mode Toggle & Month/Date Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'inline-flex',
              background: 'var(--bg-soft)',
              padding: '3px',
              borderRadius: '8px',
              border: '1px solid var(--border)',
              gap: '3px',
            }}
          >
            <button
              type="button"
              onClick={() => setViewMode('monthly')}
              style={{
                padding: '5px 12px',
                fontSize: '12.5px',
                fontWeight: viewMode === 'monthly' ? 800 : 600,
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'monthly' ? 'var(--panel)' : 'transparent',
                color: viewMode === 'monthly' ? 'var(--accent)' : 'var(--muted)',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              📅 Bulanan (Full Month)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('daily')}
              style={{
                padding: '5px 12px',
                fontSize: '12.5px',
                fontWeight: viewMode === 'daily' ? 800 : 600,
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'daily' ? 'var(--panel)' : 'transparent',
                color: viewMode === 'daily' ? 'var(--accent)' : 'var(--muted)',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              ⏱️ Harian (Detail 07:00-19:00)
            </button>
          </div>

          {viewMode === 'monthly' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                className="btn small ghost"
                onClick={handlePrevMonth}
                title="Bulan Sebelumnya"
                style={{ padding: '4px 8px' }}
              >
                ◀
              </button>
              <span style={{ fontWeight: 800, fontSize: '13.5px', minWidth: '130px', textAlign: 'center' }}>
                {fmtMonthLong(selectedMonth + '-01')}
              </span>
              <button
                type="button"
                className="btn small ghost"
                onClick={handleNextMonth}
                title="Bulan Berikutnya"
                style={{ padding: '4px 8px' }}
              >
                ▶
              </button>
              <button
                type="button"
                className="btn small ghost"
                onClick={handleJumpToday}
                style={{ fontSize: '11px', padding: '3px 8px' }}
              >
                Hari Ini
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setSelectedDate(addDays(selectedDate, -1))}
                style={{ padding: '4px 8px' }}
              >
                ◀ Kemarin
              </button>
              <input
                type="date"
                className="input"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setSelectedDate(e.target.value)
                    setSelectedMonth(e.target.value.slice(0, 7))
                  }
                }}
                style={{ fontSize: '12px', padding: '4px 8px' }}
              />
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setSelectedDate(addDays(selectedDate, 1))}
                style={{ padding: '4px 8px' }}
              >
                Besok ▶
              </button>
              <button
                type="button"
                className="btn small ghost"
                onClick={handleJumpToday}
                style={{ fontSize: '11px', padding: '3px 8px' }}
              >
                Hari Ini
              </button>
            </div>
          )}
        </div>

        {/* Right: Filter Mekanik & Koridor */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <select
            className="select"
            value={mechanicFilter}
            onChange={(e) => setMechanicFilter(e.target.value)}
            style={{ fontSize: '12px', padding: '4px 8px', minWidth: '160px' }}
          >
            <option value="all">👨‍🔧 Semua Mekanik ({activeMechanics.length})</option>
            {activeMechanics.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={corridorFilter}
            onChange={(e) => setCorridorFilter(e.target.value)}
            style={{ fontSize: '12px', padding: '4px 8px', minWidth: '160px' }}
          >
            <option value="all">📍 Semua Koridor Rute</option>
            {ROUTE_CORRIDORS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.shortName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* =========================================================================
          SOP ALERT BANNER & SAP STANDARD REFERENCE
          ========================================================================= */}
      <div
        style={{
          background: 'rgba(37, 99, 235, 0.08)',
          border: '1px solid rgba(37, 99, 235, 0.25)',
          borderRadius: '10px',
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          fontSize: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '18px' }}>📌</span>
          <div>
            <strong style={{ color: 'var(--accent)' }}>SOP Operasional Rute & Waktu Servis SAP:</strong>
            <span style={{ color: 'var(--text)', marginLeft: '6px' }}>
              Semua pekerjaan di luar Palembang dialokasikan <strong>1 hari berangkat</strong> dan <strong>1 hari pulang</strong>.
              Durasi pengerjaan unit dihitung presisi berdasarkan referensi <strong>Tasklist SAP (DFGC, PS1, PS2, PS3)</strong>.
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <span className="badge" style={{ background: 'rgba(249, 115, 22, 0.2)', color: '#f97316', fontWeight: 700, padding: '3px 8px', borderRadius: '4px' }}>
            🚗 +1 Hari OTW
          </span>
          <span className="badge" style={{ background: 'rgba(34, 197, 94, 0.2)', color: '#10b981', fontWeight: 700, padding: '3px 8px', borderRadius: '4px' }}>
            🏠 +1 Hari Pulang
          </span>
        </div>
      </div>

      {/* =========================================================================
          SUMMARY KPI CARDS
          ========================================================================= */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '10px',
        }}
      >
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '24px' }}>📋</div>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 600 }}>Total Servis Selesai / Terjadwal</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--accent)' }}>
              {monthlyMetrics.totalJobs} <span style={{ fontSize: '12px', fontWeight: 600 }}>Job Unit</span>
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '24px' }}>⏱️</div>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 600 }}>Total Jam Kerja Standar SAP</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text)' }}>
              {monthlyMetrics.totalSapHours} <span style={{ fontSize: '12px', fontWeight: 600 }}>Jam Tasklist</span>
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '24px' }}>🚗</div>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 600 }}>Hari Mobilisasi Luar Kota</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#f59e0b' }}>
              {monthlyMetrics.totalMobilizationDays} <span style={{ fontSize: '12px', fontWeight: 600 }}>Hari OTW</span>
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '24px' }}>🏨</div>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 600 }}>Hari Menginap di Site / Mess</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#a855f7' }}>
              {monthlyMetrics.totalOvernightDays} <span style={{ fontSize: '12px', fontWeight: 600 }}>Malam Outstation</span>
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          VIEW MODE 1: BULANAN (MONTHLY GANTT MATRIX 1-30 HARI)
          ========================================================================= */}
      {viewMode === 'monthly' && (
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            overflow: 'hidden',
            boxShadow: 'var(--shadow-xs)',
          }}
        >
          {/* Header Bar & Legenda Warna */}
          <div
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
              background: 'var(--panel-2)',
            }}
          >
            <div style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--text)' }}>
              Matriks Alur Kerja & Perjalanan Mekanik — {fmtMonthLong(selectedMonth + '-01')}
            </div>
            {/* Color Legends */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '11px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: 10, height: 10, borderRadius: '3px', background: '#f97316' }} />
                <span>1 Hari Berangkat</span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: 10, height: 10, borderRadius: '3px', background: '#2563eb' }} />
                <span>Kerja Site (Jam SAP)</span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: 10, height: 10, borderRadius: '3px', background: '#eab308' }} />
                <span>Pindah Site / Transit</span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: 10, height: 10, borderRadius: '3px', background: '#22c55e' }} />
                <span>1 Hari Pulang</span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: 10, height: 10, borderRadius: '3px', background: '#0284c7' }} />
                <span>Lokal Palembang (PP)</span>
              </span>
            </div>
          </div>

          {/* Matrix Table */}
          <div style={{ overflowX: 'auto', width: '100%' }}>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '11px',
                tableLayout: 'fixed',
                minWidth: '1150px',
              }}
            >
              <thead>
                <tr style={{ background: 'var(--bg-soft)', borderBottom: '1px solid var(--border)' }}>
                  <th
                    style={{
                      width: '210px',
                      padding: '10px 12px',
                      textAlign: 'left',
                      fontWeight: 700,
                      position: 'sticky',
                      left: 0,
                      background: 'var(--panel)',
                      zIndex: 2,
                      boxShadow: '2px 0 5px rgba(0,0,0,0.05)',
                    }}
                  >
                    Mekanik & Koridor
                  </th>
                  {monthDaysList.map((dStr, idx) => {
                    const dayNum = idx + 1
                    const dt = parseISO(dStr)
                    const dayOfWeek = dt.getDay()
                    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6
                    const isToday = dStr === today

                    return (
                      <th
                        key={dStr}
                        onClick={() => {
                          setSelectedDate(dStr)
                          setViewMode('daily')
                        }}
                        style={{
                          padding: '6px 2px',
                          textAlign: 'center',
                          fontWeight: isToday ? 800 : 600,
                          cursor: 'pointer',
                          background: isToday
                            ? 'rgba(59, 130, 246, 0.15)'
                            : isWeekend
                            ? 'rgba(255, 255, 255, 0.02)'
                            : 'transparent',
                          color: isToday ? 'var(--accent)' : isWeekend ? 'var(--muted)' : 'var(--text)',
                          borderRight: '1px solid var(--border)',
                          transition: 'background 0.15s ease',
                        }}
                        title={`Klik untuk buka jadwal harian ${dStr}`}
                      >
                        <div>{dayNum}</div>
                        <div style={{ fontSize: '9px', opacity: 0.7 }}>
                          {['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][dayOfWeek]}
                        </div>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {activeMechanics
                  .filter((m) => mechanicFilter === 'all' || m.id === mechanicFilter)
                  .map((m) => {
                    const scheduleMap = mechanicMonthlySchedules.get(m.id) || new Map()

                    // Hitung akumulasi job & jam SAP mekanik
                    let totalJobs = 0
                    let totalSapHours = 0
                    let outstationDays = 0

                    scheduleMap.forEach((info) => {
                      if (info.type === 'kerja-site' || info.type === 'lokal') {
                        totalJobs += info.plans.length
                        totalSapHours += info.sapHours || 4
                      }
                      if (info.isOvernight) outstationDays++
                    })

                    return (
                      <tr
                        key={m.id}
                        style={{
                          borderBottom: '1px solid var(--border)',
                          background: 'var(--panel)',
                          transition: 'background 0.15s ease',
                        }}
                      >
                        {/* Sticky Mechanic Info */}
                        <td
                          style={{
                            padding: '10px 12px',
                            position: 'sticky',
                            left: 0,
                            background: 'var(--panel)',
                            zIndex: 1,
                            boxShadow: '2px 0 5px rgba(0,0,0,0.05)',
                          }}
                        >
                          <div style={{ fontWeight: 800, color: 'var(--text)', fontSize: '12px' }}>
                            {m.name}
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--muted)', marginTop: '2px' }}>
                            {totalJobs} Job · {totalSapHours}j SAP · {outstationDays} hr di Site
                          </div>
                        </td>

                        {/* Month Days 1..N */}
                        {monthDaysList.map((dStr) => {
                          const info = scheduleMap.get(dStr)
                          const isToday = dStr === today
                          const hasContent = info && info.type !== 'standby'

                          return (
                            <td
                              key={dStr}
                              onClick={() => {
                                setSelectedDate(dStr)
                                setViewMode('daily')
                              }}
                              style={{
                                padding: '3px 2px',
                                textAlign: 'center',
                                verticalAlign: 'middle',
                                borderRight: '1px solid var(--border)',
                                cursor: 'pointer',
                                background: isToday ? 'rgba(59, 130, 246, 0.05)' : 'transparent',
                                position: 'relative',
                              }}
                              title={
                                hasContent
                                  ? `${info.label} (${info.subtitle}) - Klik untuk buka detail harian`
                                  : `Standby di Cabang pada ${dStr}`
                              }
                            >
                              {hasContent ? (
                                <div
                                  onClick={(e) => {
                                    if (info.plans.length > 0) {
                                      e.stopPropagation()
                                      setTrackingPlan(info.plans[0])
                                    }
                                  }}
                                  style={{
                                    padding: '4px 3px',
                                    borderRadius: '4px',
                                    background: info.bg,
                                    border: `1px solid ${info.border}`,
                                    color: info.color,
                                    fontWeight: 700,
                                    fontSize: '9.5px',
                                    lineHeight: 1.1,
                                    overflow: 'hidden',
                                    whiteSpace: 'nowrap',
                                    textOverflow: 'ellipsis',
                                    textAlign: 'center',
                                  }}
                                >
                                  {info.type === 'berangkat' && '🚗 OTW'}
                                  {info.type === 'pulang' && '🏠 Pulang'}
                                  {info.type === 'kerja-site' && `🔧 ${info.label.replace('Kerja: ', '')}`}
                                  {info.type === 'lokal' && `🏙️ ${info.label.replace('Lokal: ', '')}`}
                                  {info.type === 'pindah-lokasi' && '🚙 Pindah'}
                                </div>
                              ) : (
                                <div style={{ height: '22px' }} />
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          VIEW MODE 2: DETAIL HARIAN (DAILY HOUR TIMELINE 07:00 - 19:00)
          ========================================================================= */}
      {viewMode === 'daily' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {dailySchedules.length === 0 ? (
            <div
              style={{
                padding: '48px 24px',
                textAlign: 'center',
                background: 'var(--panel)',
                border: '1px dashed var(--border)',
                borderRadius: '10px',
                color: 'var(--muted)',
              }}
            >
              <div style={{ fontSize: '28px', marginBottom: '8px' }}>🏖️</div>
              <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text)' }}>
                Tidak ada agenda penugasan perjalanan / servis pada {fmt(selectedDate)}
              </div>
              <div style={{ fontSize: '12px', marginTop: '4px' }}>
                Seluruh mekanik standby di Workshop Cabang Palembang.
              </div>
            </div>
          ) : (
            dailySchedules.map((item) => {
              const { mechanic: m, dayInfo, itinerary } = item

              return (
                <div
                  key={m.id}
                  style={{
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    borderRadius: '10px',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                    boxShadow: 'var(--shadow-xs)',
                  }}
                >
                  {/* Mechanic Card Header */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                      borderBottom: '1px solid var(--border)',
                      paddingBottom: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div
                        style={{
                          width: '38px',
                          height: '38px',
                          borderRadius: '10px',
                          background: 'rgba(59, 130, 246, 0.15)',
                          color: 'var(--accent)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '18px',
                          fontWeight: 800,
                        }}
                      >
                        👨‍🔧
                      </div>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '14px', color: 'var(--text)' }}>
                          {m.name}
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                          {dayInfo.label} — <strong>{dayInfo.subtitle}</strong>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {dayInfo.isOvernight && (
                        <span className="badge" style={{ background: 'rgba(168, 85, 247, 0.15)', color: '#a855f7', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700 }}>
                          🏨 Menginap di Site
                        </span>
                      )}
                      {dayInfo.sapHours && (
                        <span className="badge" style={{ background: 'rgba(59, 130, 246, 0.15)', color: '#60a5fa', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700 }}>
                          ⏱️ Standar SAP: {dayInfo.sapHours} Jam
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Hourly Itinerary Breakdown Cards */}
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--muted)', marginBottom: '8px' }}>
                      Rincian Alur Waktu & Aktivitas Lapangan (SOP Perjalanan & Servis):
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '8px' }}>
                      {itinerary.map((step, sIdx) => {
                        return (
                          <div
                            key={sIdx}
                            style={{
                              padding: '10px 12px',
                              background: 'var(--panel-2)',
                              border: '1px solid var(--border)',
                              borderRadius: '8px',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '8px',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '20px' }}>{step.icon}</span>
                              <div>
                                <div style={{ fontWeight: 800, fontSize: '12px', color: step.color }}>
                                  {step.title}
                                </div>
                                <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: '2px' }}>
                                  {step.desc}
                                </div>
                                <div style={{ fontSize: '10px', color: 'var(--text)', fontWeight: 700, marginTop: '3px' }}>
                                  🕒 {step.timeRange}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                              {step.mapsQuery && (
                                <a
                                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(step.mapsQuery)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn small ghost"
                                  style={{ padding: '2px 6px', fontSize: '10px', textDecoration: 'none' }}
                                  title="Buka Navigasi Google Maps"
                                >
                                  🗺️ Maps
                                </a>
                              )}
                              {step.plan && (
                                <button
                                  type="button"
                                  className="btn small primary"
                                  onClick={() => setTrackingPlan(step.plan!)}
                                  style={{ padding: '2px 6px', fontSize: '10px' }}
                                  title="Update Tahapan Eksekusi Servis"
                                >
                                  🚀 Tracking
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      )}

      {/* MODAL EDIT PLAN (Sinkronisasi Rencana Servis) */}
      {editPlan && (
        <PlanServiceModal
          plan={editPlan}
          onClose={() => setEditPlan(null)}
        />
      )}

      {/* MODAL EXECUTION TRACKING (Sinkronisasi Tahapan Eksekusi & Delay) */}
      {trackingPlan && (
        <ExecutionTrackingModal
          plan={trackingPlan}
          onClose={() => setTrackingPlan(null)}
        />
      )}
    </div>
  )
}
