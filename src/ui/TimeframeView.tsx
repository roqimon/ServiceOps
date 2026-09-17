import { useState, useMemo } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { ServicePlan, Unit, Mechanic, DB } from '../types'
import {
  fmt,
  todayISO,
  parseISO,
  toISO,
  addDays,
  fmtMonthLong,
} from '../dates'
import {
  customerName,
  resolvePlanUnit,
  resolvePlanCustomer,
  isMechanic,
} from '../selectors'
import { cleanModel, effDate, getAreaZoneOfPlan } from '../rules'
import {
  ROUTE_CORRIDORS,
  getCorridorForZoneOrCustomer,
  getTechnicianOrigin,
} from '../corridors'
import { useIsMobile } from '../utils/useIsMobile'
import { PlanServiceModal } from '../pages/PlansModal'
import { ExecutionTrackingModal } from '../pages/ExecutionTrackingModal'
import sapDurations from '../data/sapTasklistDurations.json'

/**
 * Standar jam kerja per unit referensi Tasklist SAP (Sheet 1)
 */
function lookupSapJobHours(model: string, job: string): { hours: number; isExactSap: boolean } {
  const cleanMod = (model || '').replace(/\r\n/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase()
  const cleanJob = (job || '').trim().toUpperCase()

  let sapEntry = (sapDurations as Record<string, any>)[cleanMod]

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

  if (cleanJob.includes('FGC')) return { hours: 6, isExactSap: false }
  if (cleanJob.includes('PS1')) return { hours: 4, isExactSap: false }
  if (cleanJob.includes('PS2')) return { hours: 5, isExactSap: false }
  if (cleanJob.includes('PS3')) return { hours: 6, isExactSap: false }
  return { hours: 4, isExactSap: false }
}

/**
 * Deteksi apakah pekerjaan berada di dalam Kota Palembang (Lokal)
 * atau Luar Palembang (butuh 1 hari berangkat & 1 hari pulang).
 */
function isPalembangLocal(plan: ServicePlan, db: DB): boolean {
  const u = resolvePlanUnit(db, plan)
  const c = resolvePlanCustomer(db, plan)
  const loc = (u?.location || plan.location || '').toLowerCase()
  const zone = (getAreaZoneOfPlan(db, plan) || '').toLowerCase()
  const cName = (c?.name || plan.customerName || '').toLowerCase()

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

  if (
    cName.includes('united tractors') ||
    cName.includes('kereta api logistik') ||
    cName.includes('wira wisesa') ||
    cName.includes('sinergi properti') ||
    cName.includes('bank indonesia')
  ) {
    return true
  }

  if (zone.includes('palembang') || loc.includes('palembang') || loc.includes('soekarno-hatta')) {
    return true
  }

  const corridor = getCorridorForZoneOrCustomer(zone || cName)
  const stop = corridor.stops.find((s) => s.customerMatch?.some((cm) => cName.includes(cm.toLowerCase())))
  if (stop && stop.kmFromHub > 30) return false

  return zone.includes('palembang')
}

function getDaysInMonth(yearMonth: string): number {
  const [y, m] = yearMonth.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

export type CleanDayType = 'berangkat' | 'kerja' | 'pulang' | 'lokal' | 'standby'

export interface CleanCellData {
  date: string
  type: CleanDayType
  title: string
  shortBadge: string
  subtitle: string
  color: string
  bg: string
  border: string
  isOvernight?: boolean
  tripId?: string
  totalUnits?: number
  dayIndex?: number
  totalDays?: number
  plans: ServicePlan[]
  customerName?: string
  zoneName?: string
  totalSapHours?: number
}

interface TimeframeViewProps {
  plans?: ServicePlan[]
}

export default function TimeframeView({ plans: filteredPlans }: TimeframeViewProps) {
  const { db } = useApp()
  const { currentBranch } = useAuth()
  const isMobile = useIsMobile(768)
  const today = todayISO()

  // Navigation state (Fokus Bulanan)
  const [selectedMonth, setSelectedMonth] = useState<string>(() => today.slice(0, 7))
  const [mechanicFilter, setMechanicFilter] = useState<string>('all')
  const [corridorFilter, setCorridorFilter] = useState<string>('all')

  // Modal detail trip / edit / tracking
  const [selectedCell, setSelectedCell] = useState<CleanCellData | null>(null)
  const [editPlan, setEditPlan] = useState<ServicePlan | null>(null)
  const [trackingPlan, setTrackingPlan] = useState<ServicePlan | null>(null)

  const allPlans = useMemo(() => filteredPlans ?? db.servicePlans, [filteredPlans, db.servicePlans])

  // Active mechanics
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

  // Days in month
  const daysInCurrentMonth = useMemo(() => getDaysInMonth(selectedMonth), [selectedMonth])
  const monthDaysList = useMemo(() => {
    const list: string[] = []
    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const dayStr = String(d).padStart(2, '0')
      list.push(`${selectedMonth}-${dayStr}`)
    }
    return list
  }, [selectedMonth, daysInCurrentMonth])

  // --- MESIN KALKULASI MULTI-UNIT, ATURAN JAM KERJA & AMBANG SORE (< 2 JAM) ---
  const scheduleMatrix = useMemo(() => {
    const matrix = new Map<string, Map<string, CleanCellData>>()

    activeMechanics.forEach((m) => matrix.set(m.id, new Map()))
    matrix.set('unassigned', new Map())

    // 1. Kumpulkan seluruh plan untuk tiap mekanik
    const plansByMec = new Map<string, ServicePlan[]>()
    activeMechanics.forEach((m) => plansByMec.set(m.id, []))
    plansByMec.set('unassigned', [])

    allPlans.forEach((p) => {
      if (!p) return
      const mIds = p.mechanicIds && p.mechanicIds.length > 0 ? p.mechanicIds : p.mechanicId ? [p.mechanicId] : []
      if (mIds.length === 0) {
        plansByMec.get('unassigned')!.push(p)
      } else {
        mIds.forEach((mId) => {
          if (plansByMec.has(mId)) {
            plansByMec.get(mId)!.push(p)
          }
        })
      }
    })

    // 2. Simulasi jadwal per customer untuk setiap mekanik
    plansByMec.forEach((mPlans, mId) => {
      const cellMap = matrix.get(mId)!

      // Kelompokkan rencana servis berdasarkan customer & tanggal dasar
      const customerGroups = new Map<string, { customerKey: string; customerName: string; baseDate: string; plans: ServicePlan[] }>()

      mPlans.forEach((p) => {
        const pDate = effDate(db, p, today)
        const u = resolvePlanUnit(db, p)
        const c = resolvePlanCustomer(db, p)
        const cName = c?.name || (u ? customerName(db, u.customerId) : p.customerName || 'Customer')
        const key = `${cName}__${pDate}`

        if (!customerGroups.has(key)) {
          customerGroups.set(key, { customerKey: key, customerName: cName, baseDate: pDate, plans: [] })
        }
        customerGroups.get(key)!.plans.push(p)
      })

      // Proses setiap kunjungan customer
      customerGroups.forEach((group) => {
        const { customerName: cName, baseDate, plans } = group
        const isOutstation = plans.some((p) => !isPalembangLocal(p, db))
        const firstPlan = plans[0]
        const zone = getAreaZoneOfPlan(db, firstPlan) || cName

        // Hitung durasi jam kerja tiap unit dari SAP
        const unitHoursList = plans.map((p) => {
          const un = resolvePlanUnit(db, p)
          const sap = lookupSapJobHours(un?.model || p.unitModel || '', p.job)
          return {
            plan: p,
            model: cleanModel(un?.model || p.unitModel),
            serial: un?.serial || p.serial || '-',
            job: p.job,
            hours: sap.hours,
          }
        })

        const totalSapHours = unitHoursList.reduce((acc, u) => acc + u.hours, 0)

        // --- ATURAN KERJA & AMBANG SORE: 7 Jam/hari, jika sisa < 2 jam lanjut besok ---
        const DAILY_CAPACITY = 7.0
        const MIN_REMAINING_THRESHOLD = 2.0

        const workDays: Array<{ dayIndex: number; units: typeof unitHoursList; totalHours: number }> = []
        let currentDayUnits: typeof unitHoursList = []
        let currentDayHours = 0

        unitHoursList.forEach((unit) => {
          const remainingInDay = DAILY_CAPACITY - currentDayHours

          // Jika sisa waktu hari ini kurang dari 2 jam, atau unit butuh waktu lebih dari sisa yang ada
          if (currentDayUnits.length > 0 && (remainingInDay < MIN_REMAINING_THRESHOLD || remainingInDay < unit.hours)) {
            // Tutup hari ini, unit berikutnya dilanjutkan besok pagi
            workDays.push({
              dayIndex: workDays.length + 1,
              units: currentDayUnits,
              totalHours: currentDayHours,
            })
            currentDayUnits = [unit]
            currentDayHours = unit.hours
          } else {
            currentDayUnits.push(unit)
            currentDayHours += unit.hours
          }
        })

        if (currentDayUnits.length > 0) {
          workDays.push({
            dayIndex: workDays.length + 1,
            units: currentDayUnits,
            totalHours: currentDayHours,
          })
        }

        const totalWorkDays = workDays.length

        // Petakan ke kalender
        // Hari Berangkat (H-1) jika Luar Palembang
        if (isOutstation) {
          const departureDate = addDays(baseDate, -1)
          if (!cellMap.has(departureDate)) {
            cellMap.set(departureDate, {
              date: departureDate,
              type: 'berangkat',
              title: `1 Hari Berangkat ke ${cName}`,
              shortBadge: `🚗 OTW ${cName.slice(0, 10)}`,
              subtitle: `Mobilisasi ke site ${zone}`,
              color: '#f97316',
              bg: 'rgba(249, 115, 22, 0.16)',
              border: 'rgba(249, 115, 22, 0.4)',
              isOvernight: true,
              plans: [],
              customerName: cName,
              zoneName: zone,
            })
          }
        }

        // Hari-Hari Pengerjaan di Site
        workDays.forEach((wd, wIdx) => {
          const workDate = addDays(baseDate, wIdx)
          const isLokal = !isOutstation
          const badgeText = isLokal
            ? `🏙️ ${cName.slice(0, 8)} (${wd.units.length} SN)`
            : `🔧 ${cName.slice(0, 8)} (${wIdx + 1}/${totalWorkDays})`;

          cellMap.set(workDate, {
            date: workDate,
            type: isLokal ? 'lokal' : 'kerja',
            title: `${cName} — Hari ${wIdx + 1} dari ${totalWorkDays}`,
            shortBadge: badgeText,
            subtitle: `${wd.units.length} Unit (${wd.totalHours}j SAP) · ${wd.units.map((u) => u.job).join(', ')}`,
            color: isLokal ? '#38bdf8' : '#3b82f6',
            bg: isLokal ? 'rgba(56, 189, 248, 0.16)' : 'rgba(59, 130, 246, 0.22)',
            border: isLokal ? 'rgba(56, 189, 248, 0.45)' : 'rgba(59, 130, 246, 0.5)',
            isOvernight: isOutstation,
            dayIndex: wIdx + 1,
            totalDays: totalWorkDays,
            totalUnits: plans.length,
            plans: wd.units.map((u) => u.plan),
            customerName: cName,
            zoneName: zone,
            totalSapHours: wd.totalHours,
          })
        })

        // Hari Pulang (H + totalWorkDays) jika Luar Palembang
        if (isOutstation) {
          const returnDate = addDays(baseDate, totalWorkDays)
          if (!cellMap.has(returnDate)) {
            cellMap.set(returnDate, {
              date: returnDate,
              type: 'pulang',
              title: `1 Hari Pulang dari ${cName}`,
              shortBadge: `🏠 Pulang ke Hub`,
              subtitle: `Kembali dari site ${zone}`,
              color: '#10b981',
              bg: 'rgba(16, 185, 129, 0.16)',
              border: 'rgba(16, 185, 129, 0.4)',
              isOvernight: false,
              plans: [],
              customerName: cName,
              zoneName: zone,
            })
          }
        }
      })
    })

    return matrix
  }, [allPlans, activeMechanics, db, today])

  // Navigation handlers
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
  }

  // --- KPI RINGKASAN BULANAN (SUPER CLEAN) ---
  const monthlyMetrics = useMemo(() => {
    let totalJobs = 0
    let totalSapHours = 0
    let totalDepartureDays = 0
    let totalReturnDays = 0
    let totalOvernightDays = 0

    scheduleMatrix.forEach((dateMap) => {
      dateMap.forEach((info) => {
        if (info.date.startsWith(selectedMonth)) {
          if (info.type === 'kerja' || info.type === 'lokal') {
            totalJobs += info.plans.length
            totalSapHours += info.totalSapHours || 0
          }
          if (info.type === 'berangkat') totalDepartureDays++
          if (info.type === 'pulang') totalReturnDays++
          if (info.isOvernight) totalOvernightDays++
        }
      })
    })

    return {
      totalJobs,
      totalSapHours: Math.round(totalSapHours),
      totalMobilizationDays: totalDepartureDays + totalReturnDays,
      totalOvernightDays,
    }
  }, [scheduleMatrix, selectedMonth])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', width: '100%' }}>
      {/* =========================================================================
          1. HEADER CONTROLS (SUPER CLEAN MINIMALIST)
          ========================================================================= */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
          background: 'var(--panel)',
          padding: '8px 14px',
          borderRadius: '8px',
          border: '1px solid var(--border)',
        }}
      >
        {/* Month Navigator: ‹ September 2026 › */}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className="btn small ghost"
            onClick={handlePrevMonth}
            title="Bulan Sebelumnya"
            style={{ padding: '3px 9px', fontSize: '16px', fontWeight: 700, lineHeight: 1 }}
          >
            ‹
          </button>
          <span style={{ fontWeight: 800, fontSize: '14.5px', color: 'var(--text)', minWidth: '140px', textAlign: 'center' }}>
            {fmtMonthLong(selectedMonth + '-01')}
          </span>
          <button
            type="button"
            className="btn small ghost"
            onClick={handleNextMonth}
            title="Bulan Berikutnya"
            style={{ padding: '3px 9px', fontSize: '16px', fontWeight: 700, lineHeight: 1 }}
          >
            ›
          </button>
        </div>

        {/* Clean Filter Mekanik: (Semua Mekanik) */}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
          <select
            className="select"
            value={mechanicFilter}
            onChange={(e) => setMechanicFilter(e.target.value)}
            style={{ fontSize: '12px', padding: '4px 10px', minWidth: '160px', borderRadius: '6px' }}
          >
            <option value="all">(Semua Mekanik)</option>
            {activeMechanics.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* =========================================================================
          2. KPI METRIC SUMMARY (4 CLEAN CARDS)
          ========================================================================= */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '10px',
        }}
      >
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <span style={{ fontSize: '20px' }}>📋</span>
          <div>
            <div style={{ fontSize: '10.5px', color: 'var(--muted)', fontWeight: 600 }}>Total Rencana Servis</div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--accent)' }}>
              {monthlyMetrics.totalJobs} <span style={{ fontSize: '11px', fontWeight: 600 }}>Unit</span>
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <span style={{ fontSize: '20px' }}>⏱️</span>
          <div>
            <div style={{ fontSize: '10.5px', color: 'var(--muted)', fontWeight: 600 }}>Total Jam Tasklist SAP</div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text)' }}>
              {monthlyMetrics.totalSapHours} <span style={{ fontSize: '11px', fontWeight: 600 }}>Jam</span>
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <span style={{ fontSize: '20px' }}>🚗</span>
          <div>
            <div style={{ fontSize: '10.5px', color: 'var(--muted)', fontWeight: 600 }}>Mobilisasi Luar Kota</div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#f97316' }}>
              {monthlyMetrics.totalMobilizationDays} <span style={{ fontSize: '11px', fontWeight: 600 }}>Hari OTW</span>
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <span style={{ fontSize: '20px' }}>🏨</span>
          <div>
            <div style={{ fontSize: '10.5px', color: 'var(--muted)', fontWeight: 600 }}>Menginap di Site / Mess</div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#a855f7' }}>
              {monthlyMetrics.totalOvernightDays} <span style={{ fontSize: '11px', fontWeight: 600 }}>Malam</span>
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          3. SUPER CLEAN MONTHLY MATRIX (1-30/31 HARI)
          ========================================================================= */}
      <div
        style={{
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: '10px',
          overflow: 'hidden',
          boxShadow: 'var(--shadow-xs)',
        }}
      >
        {/* Clean Legend Header */}
        <div
          style={{
            padding: '10px 14px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            background: 'var(--panel-2)',
            fontSize: '11px',
          }}
        >
          <div style={{ fontWeight: 800, color: 'var(--text)' }}>
            Matriks Penugasan Bulanan — {fmtMonthLong(selectedMonth + '-01')}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: 8, height: 8, borderRadius: '2px', background: '#f97316' }} />
              <span>1 Hari Berangkat</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: 8, height: 8, borderRadius: '2px', background: '#3b82f6' }} />
              <span>Kerja di Site (Jam SAP)</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: 8, height: 8, borderRadius: '2px', background: '#10b981' }} />
              <span>1 Hari Pulang</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: 8, height: 8, borderRadius: '2px', background: '#38bdf8' }} />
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
                    width: '190px',
                    padding: '8px 10px',
                    textAlign: 'left',
                    fontWeight: 700,
                    position: 'sticky',
                    left: 0,
                    background: 'var(--panel)',
                    zIndex: 2,
                    boxShadow: '1px 0 3px rgba(0,0,0,0.05)',
                  }}
                >
                  Mekanik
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
                      style={{
                        padding: '5px 2px',
                        textAlign: 'center',
                        fontWeight: isToday ? 800 : 600,
                        background: isToday
                          ? 'rgba(59, 130, 246, 0.12)'
                          : isWeekend
                          ? 'rgba(255, 255, 255, 0.02)'
                          : 'transparent',
                        color: isToday ? 'var(--accent)' : isWeekend ? 'var(--muted)' : 'var(--text)',
                        borderRight: '1px solid var(--border)',
                      }}
                    >
                      <div>{dayNum}</div>
                      <div style={{ fontSize: '8.5px', opacity: 0.65 }}>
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
                  const dateMap = scheduleMatrix.get(m.id) || new Map()

                  // Hitung total unit dan jam kerja SAP mekanik di bulan ini
                  let mJobs = 0
                  let mSapHours = 0
                  dateMap.forEach((c) => {
                    if (c.date.startsWith(selectedMonth)) {
                      mJobs += c.plans.length
                      mSapHours += c.totalSapHours || 0
                    }
                  })

                  return (
                    <tr
                      key={m.id}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        background: 'var(--panel)',
                      }}
                    >
                      {/* Sticky Left Column: Mechanic Name */}
                      <td
                        style={{
                          padding: '8px 10px',
                          position: 'sticky',
                          left: 0,
                          background: 'var(--panel)',
                          zIndex: 1,
                          boxShadow: '1px 0 3px rgba(0,0,0,0.05)',
                        }}
                      >
                        <div style={{ fontWeight: 800, color: 'var(--text)', fontSize: '11.5px' }}>
                          {m.name}
                        </div>
                        <div style={{ fontSize: '9.5px', color: 'var(--muted)', marginTop: '2px' }}>
                          {mJobs} Unit · {Math.round(mSapHours)}j SAP
                        </div>
                      </td>

                      {/* Day Cells 1..N */}
                      {monthDaysList.map((dStr) => {
                        const cell = dateMap.get(dStr)
                        const isToday = dStr === today
                        const hasContent = Boolean(cell)

                        return (
                          <td
                            key={dStr}
                            onClick={() => {
                              if (cell) setSelectedCell(cell)
                            }}
                            style={{
                              padding: '2px 1px',
                              textAlign: 'center',
                              verticalAlign: 'middle',
                              borderRight: '1px solid var(--border)',
                              cursor: hasContent ? 'pointer' : 'default',
                              background: isToday ? 'rgba(59, 130, 246, 0.05)' : 'transparent',
                            }}
                          >
                            {hasContent && cell ? (
                              <div
                                style={{
                                  padding: '3px 2px',
                                  borderRadius: '3px',
                                  background: cell.bg,
                                  border: `1px solid ${cell.border}`,
                                  color: cell.color,
                                  fontWeight: 700,
                                  fontSize: '9px',
                                  lineHeight: 1.1,
                                  overflow: 'hidden',
                                  whiteSpace: 'nowrap',
                                  textOverflow: 'ellipsis',
                                }}
                                title={`${cell.title} (${cell.subtitle})`}
                              >
                                {cell.shortBadge}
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

      {/* =========================================================================
          4. MODAL DETAIL KUNJUNGAN / TRIP (KLIK CELL)
          ========================================================================= */}
      {selectedCell && (
        <div
          onClick={() => setSelectedCell(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(3px)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--border)',
              borderRadius: '12px',
              maxWidth: '520px',
              width: '100%',
              padding: '18px',
              boxShadow: 'var(--shadow-lg)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            {/* Header Modal */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    padding: '3px 8px',
                    borderRadius: '5px',
                    background: selectedCell.bg,
                    border: `1px solid ${selectedCell.border}`,
                    color: selectedCell.color,
                    fontWeight: 800,
                    fontSize: '11px',
                  }}
                >
                  {selectedCell.shortBadge}
                </span>
                <strong style={{ fontSize: '14px', color: 'var(--text)' }}>
                  {fmt(selectedCell.date)}
                </strong>
              </div>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setSelectedCell(null)}
                style={{ padding: '2px 8px', fontSize: '13px' }}
              >
                ✕
              </button>
            </div>

            {/* Description Card */}
            <div style={{ background: 'var(--panel-2)', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)' }}>
              <div style={{ fontWeight: 800, fontSize: '13px', color: selectedCell.color }}>
                {selectedCell.title}
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
                {selectedCell.subtitle}
              </div>
              {selectedCell.isOvernight && (
                <div style={{ marginTop: '6px', fontSize: '11px', color: '#a855f7', fontWeight: 700 }}>
                  🏨 Status: Menginap di Mess Site / Hotel (Luar Kota)
                </div>
              )}
            </div>

            {/* Unit Details List (Jika ada pengerjaan servis) */}
            {selectedCell.plans.length > 0 && (
              <div>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--muted)', marginBottom: '6px' }}>
                  Daftar Unit Dikerjakan (Referensi Tasklist SAP):
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '200px', overflowY: 'auto' }}>
                  {selectedCell.plans.map((p) => {
                    const u = resolvePlanUnit(db, p)
                    const sap = lookupSapJobHours(u?.model || p.unitModel || '', p.job)

                    return (
                      <div
                        key={p.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 10px',
                          background: 'var(--bg-soft)',
                          borderRadius: '6px',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '12px', color: 'var(--text)' }}>
                            {cleanModel(u?.model || p.unitModel)} · SN: {u?.serial || p.serial || '-'}
                          </div>
                          <div style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
                            Pekerjaan: <strong>{p.job}</strong> · Durasi Tasklist SAP: <strong>{sap.hours} Jam</strong>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            className="btn small primary"
                            onClick={() => {
                              setSelectedCell(null)
                              setTrackingPlan(p)
                            }}
                            style={{ padding: '2px 8px', fontSize: '10.5px' }}
                          >
                            🚀 Tracking
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Footer Close Button */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setSelectedCell(null)}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDIT PLAN (Sinkronisasi Rencana Servis) */}
      {editPlan && (
        <PlanServiceModal
          plan={editPlan}
          onClose={() => setEditPlan(null)}
        />
      )}

      {/* MODAL EXECUTION TRACKING (Sinkronisasi Tahapan Eksekusi) */}
      {trackingPlan && (
        <ExecutionTrackingModal
          plan={trackingPlan}
          onClose={() => setTrackingPlan(null)}
        />
      )}
    </div>
  )
}
