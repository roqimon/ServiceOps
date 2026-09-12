import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { getSUBranchSummaries, refreshSUAggregatedData } from '../db'
import { KNOWN_BRANCHES } from '../supabase'
import { useApp } from '../useApp'
import { serviceStats, effDate, cleanModel } from '../rules'
import { fmt, todayISO, diffDays, MONTHS, MONTH_NAMES_ID, parseISO } from '../dates'
import { customerName, mechanicName, getPlanMechanicIds, isMechanic } from '../selectors'
import { safeGetItem, safeSetItem } from '../utils/storage'
import {
  IconWrench,
  IconChart,
  IconCal,
  IconNote,
  IconGrid,
} from '../ui/Icons'
import { getReminders } from '../reminders'
import { ReminderModal, type ReminderTab } from '../ui/ReminderModal'
import { PartsDashboardCharts } from '../ui/PartsDashboardCharts'
import { getPlansWithCalculatedParts } from '../partsCalc'

type TimeframeType = 'month' | 'year' | 'all'
type AlertBoardTab = 'overdue' | 'upcoming_7d' | 'upcoming_30d' | 'end_warranty' | 'mom' | 'today'

const TYPE_TONE: Record<string, string> = { FGC: 'fgc', PS1: 'ps1', PS2: 'ps2', PS3: 'ps3' }
const TYPE_COLOR: Record<string, string> = {
  FGC: 'var(--ps-fgc)',
  PS1: 'var(--ps1)',
  PS2: 'var(--ps2)',
  PS3: 'var(--ps3)',
}

function daysLabel(d: string, today: string): { text: string; isLate: boolean; isToday: boolean } {
  const n = diffDays(today, d)
  if (n < 0) return { text: `${-n} hari lewat`, isLate: true, isToday: false }
  if (n === 0) return { text: 'Hari ini', isLate: false, isToday: true }
  if (n === 1) return { text: 'Besok', isLate: false, isToday: false }
  return { text: `+${n} hari`, isLate: false, isToday: false }
}

function ringFill(rate: number): string {
  const c = 2 * Math.PI * 60
  const sw = 13
  const pct = Math.max(0, Math.min(100, rate)) / 100
  const dash = Math.max(0, c * pct - sw)
  const gap = c - dash
  return `${dash.toFixed(1)} ${gap.toFixed(1)}`
}

interface DashboardV2Props {
  onSwitchToClassic?: () => void
}

export default function DashboardV2({ onSwitchToClassic }: DashboardV2Props) {
  const { db } = useApp()
  const nav = useNavigate()
  const { isSuperAdmin } = useAuth()
  const today = todayISO()
  const todayDate = parseISO(today)
  const currentYear = todayDate.getFullYear()
  const currentMonthIdx = todayDate.getMonth()

  const [timeframe, setTimeframe] = useState<TimeframeType>(() => {
    const saved = safeGetItem('serviceops:dashboard_timeframe', 'year')
    return (saved as TimeframeType) || 'year'
  })
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const saved = safeGetItem('serviceops:dashboard_year', '')
    return saved ? parseInt(saved, 10) : currentYear
  })
  const [selectedMonth, setSelectedMonth] = useState<number>(() => {
    const saved = safeGetItem('serviceops:dashboard_month', '')
    return saved ? parseInt(saved, 10) : currentMonthIdx
  })
  const [alertTab, setAlertTab] = useState<AlertBoardTab>(() => {
    const saved = safeGetItem('serviceops:dashboard_alert_tab', 'overdue')
    return (saved as AlertBoardTab) || 'overdue'
  })

  useEffect(() => {
    safeSetItem('serviceops:dashboard_timeframe', timeframe)
  }, [timeframe])

  useEffect(() => {
    safeSetItem('serviceops:dashboard_year', String(selectedYear))
  }, [selectedYear])

  useEffect(() => {
    safeSetItem('serviceops:dashboard_month', String(selectedMonth))
  }, [selectedMonth])

  useEffect(() => {
    safeSetItem('serviceops:dashboard_alert_tab', alertTab)
  }, [alertTab])

  const [syncingAll, setSyncingAll] = useState(false)
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>('ALL')
  const [reminderModalTab, setReminderModalTab] = useState<ReminderTab | null>(null)
  const [partHorizonFilter, setPartHorizonFilter] = useState<'all' | 'overdue' | 'h7' | 'h14' | 'h30'>('all')
  const [partSortBy, setPartSortBy] = useState<'urgency' | 'customer' | 'model'>('urgency')
  const [partStatusFilter, setPartStatusFilter] = useState<'pending' | 'ready' | 'not-ready' | 'partial' | 'all'>('pending')
  const [partSearchQuery, setPartSearchQuery] = useState('')
  // TV / Presentation Mode (Full-screen Snap View)
  const [isTvMode, setIsTvMode] = useState(false)
  const [currentSlide, setCurrentSlide] = useState(0)
  const [isAutoPlay, setIsAutoPlay] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const tvContainerRef = useRef<HTMLDivElement | null>(null)
  const slideRef0 = useRef<HTMLDivElement | null>(null)
  const slideRef1 = useRef<HTMLDivElement | null>(null)
  const slideRef2 = useRef<HTMLDivElement | null>(null)

  const slideRefs = useMemo(
    () => [slideRef0, slideRef1, slideRef2],
    [slideRef0, slideRef1, slideRef2]
  )

  const TV_SLIDES = useMemo(
    () => [
      {
        id: 'health',
        title: 'Status Kesehatan Operasional',
        badge: '1. Kesehatan & KPI',
        icon: '📊',
        subtitle: 'Metrik Kinerja, Target Rasio Servis & Tren 12 Bulan',
      },
      {
        id: 'action',
        title: 'Peringatan Tindakan & Beban Kerja Teknisi',
        badge: '2. Tindakan & Teknisi',
        icon: '👨‍🔧',
        subtitle: 'Peringatan Overdue, Jadwal Mendekat & Beban Kerja Mekanik',
      },
      {
        id: 'capacity',
        title: 'Kesiapan Spare Part Plan Service',
        badge: '3. Spare Part & Pending Unit',
        icon: '📦',
        subtitle: 'Status Ketersediaan Material & Drilldown Unit Pending Kritis',
      },
    ],
    []
  )

  const scrollToSlide = useCallback(
    (index: number) => {
      const targetIdx = Math.max(0, Math.min(TV_SLIDES.length - 1, index))
      setCurrentSlide(targetIdx)
      const targetEl = slideRefs[targetIdx]?.current
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    },
    [TV_SLIDES.length, slideRefs]
  )

  const handleTvScroll = useCallback(() => {
    if (!tvContainerRef.current) return
    const scrollTop = tvContainerRef.current.scrollTop
    const slideHeight = tvContainerRef.current.clientHeight || window.innerHeight
    const activeIdx = Math.round(scrollTop / slideHeight)
    if (activeIdx >= 0 && activeIdx < TV_SLIDES.length && activeIdx !== currentSlide) {
      setCurrentSlide(activeIdx)
    }
  }, [TV_SLIDES.length, currentSlide])

  // Fullscreen helper
  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {})
      setIsFullscreen(true)
    } else {
      document.exitFullscreen?.().catch(() => {})
      setIsFullscreen(false)
    }
  }, [])

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  // Lock body scroll during TV mode
  useEffect(() => {
    if (isTvMode) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => {
      document.body.style.overflow = ''
    }
  }, [isTvMode])

  // Keyboard navigation for TV presentation mode
  useEffect(() => {
    if (!isTvMode) return

    const handleKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement)?.tagName
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(targetTag) || reminderModalTab) {
        return
      }

      if (e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
        e.preventDefault()
        scrollToSlide(currentSlide + 1)
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
        e.preventDefault()
        scrollToSlide(currentSlide - 1)
      } else if (e.key === 'Home') {
        e.preventDefault()
        scrollToSlide(0)
      } else if (e.key === 'End') {
        e.preventDefault()
        scrollToSlide(TV_SLIDES.length - 1)
      } else if (e.key === 'Escape') {
        setIsTvMode(false)
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault()
        toggleFullscreen()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isTvMode, currentSlide, reminderModalTab, scrollToSlide, toggleFullscreen, TV_SLIDES.length])

  // Auto-play interval effect (30s)
  useEffect(() => {
    if (!isTvMode || !isAutoPlay) return

    const timer = setInterval(() => {
      setCurrentSlide((prev) => {
        const next = (prev + 1) % TV_SLIDES.length
        slideRefs[next]?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return next
      })
    }, 30000)

    return () => clearInterval(timer)
  }, [isTvMode, isAutoPlay, slideRefs, TV_SLIDES.length])

  useEffect(() => {
    if (isSuperAdmin) {
      refreshSUAggregatedData().catch(() => {})
    }
  }, [isSuperAdmin])

  const handleSyncAllBranches = async () => {
    setSyncingAll(true)
    try {
      await refreshSUAggregatedData()
    } finally {
      setSyncingAll(false)
    }
  }

  const suSummaries = getSUBranchSummaries()

  const activeDb = useMemo(() => {
    if (!isSuperAdmin || selectedBranchFilter === 'ALL') return db
    const code = selectedBranchFilter.toUpperCase()
    return {
      ...db,
      units: db.units.filter((u) => (u.branch || '').toUpperCase() === code),
      servicePlans: db.servicePlans.filter((p) => (p.branch || '').toUpperCase() === code),
      customers: db.customers.filter((c) => !c.branch || (c.branch || '').toUpperCase() === code),
      mechanics: db.mechanics.filter((m) => !m.branch || (m.branch || '').toUpperCase() === code),
    }
  }, [db, isSuperAdmin, selectedBranchFilter])

  const reminders = useMemo(() => getReminders(activeDb, today), [activeDb, today])

  const targetMonthPrefix = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`
  const targetYearPrefix = `${selectedYear}`
  const timeframePlans = useMemo(() => {
    return activeDb.servicePlans.filter((p) => {
      const d = effDate(activeDb, p, today)
      if (timeframe === 'month') {
        return d.startsWith(targetMonthPrefix)
      }
      if (timeframe === 'year') {
        return d.startsWith(targetYearPrefix)
      }
      return true
    })
  }, [activeDb, timeframe, targetMonthPrefix, targetYearPrefix, today])

  const kpiData = useMemo(() => {
    if (timeframe === 'all') {
      const s = serviceStats(activeDb)
      const kesehatanScore = s.totalPlans > 0 ? Math.round(((s.totalPlans - s.plansOverdue) / s.totalPlans) * 100) : 100
      return {
        total: s.totalPlans,
        done: s.plansDone,
        inProgress: s.plansInProgress,
        overdue: s.plansOverdue,
        terjadwal: s.plansTerjadwal,
        coverage: s.serviceCoverage ?? 0,
        kesehatanScore,
        totalRate: s.serviceRate ?? 0,
      }
    }

    const total = timeframePlans.length
    const done = timeframePlans.filter((p) => p.status === 'done').length
    const inProgress = timeframePlans.filter((p) => p.status === 'in-progress').length
    const overdue = timeframePlans.filter((p) => p.status !== 'done' && effDate(activeDb, p, today) < today).length
    const terjadwal = timeframePlans.filter((p) => p.status !== 'done' && effDate(activeDb, p, today) >= today).length
    // Service Coverage = done / (done + overdue) (konsisten dengan standar rumus ServiceOps)
    const coverage = done + overdue > 0 ? Math.round((done / (done + overdue)) * 100) : done > 0 ? 100 : 0
    // Kesehatan Servis = tingkat kepatuhan jadwal armada (proporsi jadwal yang on-time / tidak overdue)
    const kesehatanScore = total > 0 ? Math.round(((total - overdue) / total) * 100) : 100
    const totalRate = total > 0 ? Math.round((done / total) * 100) : 0

    return { total, done, inProgress, overdue, terjadwal, coverage, kesehatanScore, totalRate }
  }, [timeframe, timeframePlans, activeDb, today])

  const pacingData = useMemo(() => {
    const todayDate = parseISO(today)
    const isThisYear = todayDate.getFullYear() === selectedYear
    const isThisMonth = isThisYear && todayDate.getMonth() === selectedMonth

    if (timeframe === 'month') {
      const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate()
      let dayPassed = daysInMonth
      if (isThisMonth) {
        dayPassed = todayDate.getDate()
      } else if (todayDate.getFullYear() < selectedYear || (isThisYear && todayDate.getMonth() < selectedMonth)) {
        dayPassed = 0
      }

      const daysLeft = Math.max(0, daysInMonth - dayPassed)
      const timeElapsedPct = Math.round((dayPassed / daysInMonth) * 100)
      const diffPct = kpiData.totalRate - timeElapsedPct

      let statusLabel = 'On Track (Aman)'
      let statusTone: 'good' | 'warn' | 'danger' | 'info' = 'good'
      let statusIcon = '🟢'
      let message = `Sisa ${daysLeft} hari menuju rekap akhir bulan`

      if (kpiData.total === 0) {
        statusLabel = 'Belum Ada Target'
        statusTone = 'info'
        statusIcon = '⚪'
        message = 'Tidak ada jadwal plan pada bulan ini'
      } else if (kpiData.done >= kpiData.total) {
        statusLabel = 'Target Tuntas 100%'
        statusTone = 'good'
        statusIcon = '🏆'
        message = 'Seluruh rencana servis bulan ini berhasil diselesaikan'
      } else if (daysLeft === 0) {
        statusLabel = 'Bulan Berakhir'
        statusTone = kpiData.totalRate >= 90 ? 'good' : 'warn'
        statusIcon = kpiData.totalRate >= 90 ? '✓' : '⚠️'
        message = `Bulan telah berakhir · Realisasi akhir: ${kpiData.totalRate}%`
      } else if (diffPct >= -5) {
        statusLabel = 'On Track (Aman)'
        statusTone = 'good'
        statusIcon = '🟢'
        message = `Laju pengerjaan aman · Sisa ${daysLeft} hari menuju rekap bulanan`
      } else if (diffPct >= -20) {
        statusLabel = 'Perlu Percepatan'
        statusTone = 'warn'
        statusIcon = '🟡'
        message = `Tempo sedikit tertinggal · Sisa ${daysLeft} hari kerja`
      } else {
        statusLabel = 'Ketinggalan Tempo'
        statusTone = 'danger'
        statusIcon = '🔴'
        message = `Butuh percepatan · ${daysLeft} hari tersisa (${kpiData.totalRate}% vs ${timeElapsedPct}% waktu)`
      }

      return {
        mode: 'month',
        periodName: `${MONTH_NAMES_ID[selectedMonth]} ${selectedYear}`,
        daysLeft,
        dayPassed,
        daysTotal: daysInMonth,
        timeElapsedPct,
        statusLabel,
        statusTone,
        statusIcon,
        message,
      }
    }

    // mode timeframe === 'year' or 'all'
    const startOfYear = new Date(selectedYear, 0, 1)
    const endOfYear = new Date(selectedYear, 11, 31)
    const totalDaysInYear = Math.round((endOfYear.getTime() - startOfYear.getTime()) / (1000 * 3600 * 24)) + 1
    let dayPassed = totalDaysInYear
    if (isThisYear) {
      dayPassed = Math.max(1, Math.round((todayDate.getTime() - startOfYear.getTime()) / (1000 * 3600 * 24)) + 1)
    } else if (todayDate.getFullYear() < selectedYear) {
      dayPassed = 0
    }

    const daysLeft = Math.max(0, totalDaysInYear - dayPassed)
    const timeElapsedPct = Math.round((dayPassed / totalDaysInYear) * 100)
    const diffPct = kpiData.totalRate - timeElapsedPct

    let statusLabel = 'Pencapaian On Track'
    let statusTone: 'good' | 'warn' | 'danger' | 'info' = 'good'
    let statusIcon = '🟢'
    let message = `Sisa ${daysLeft} hari menuju akhir tahun ${selectedYear}`

    if (kpiData.total === 0) {
      statusLabel = 'Belum Ada Target'
      statusTone = 'info'
      statusIcon = '⚪'
      message = `Tidak ada jadwal plan pada tahun ${selectedYear}`
    } else if (kpiData.done >= kpiData.total) {
      statusLabel = 'Target Tahunan Tuntas 100%'
      statusTone = 'good'
      statusIcon = '🏆'
      message = `Seluruh target ${kpiData.total} plan tahun ${selectedYear} tercapai`
    } else if (diffPct >= -10) {
      statusLabel = 'Pencapaian On Track'
      statusTone = 'good'
      statusIcon = '🟢'
      message = `Laju servis sejalan target tahun ${selectedYear} (${daysLeft} hari tersisa)`
    } else if (diffPct >= -25) {
      statusLabel = 'Perlu Akselerasi'
      statusTone = 'warn'
      statusIcon = '🟡'
      message = `Pencapaian sedikit di bawah target waktu (${daysLeft} hari tersisa)`
    } else {
      statusLabel = 'Ketinggalan Target'
      statusTone = 'danger'
      statusIcon = '🔴'
      message = `Realisasi tertinggal (${kpiData.totalRate}% selesai vs ${timeElapsedPct}% waktu)`
    }

    return {
      mode: 'year',
      periodName: `Tahun ${selectedYear}`,
      daysLeft,
      dayPassed,
      daysTotal: totalDaysInYear,
      timeElapsedPct,
      statusLabel,
      statusTone,
      statusIcon,
      message,
    }
  }, [selectedYear, selectedMonth, timeframe, today, kpiData.total, kpiData.done, kpiData.totalRate])

  const coverageHealth = useMemo(() => {
    const score = kpiData.kesehatanScore
    if (kpiData.total === 0) {
      return {
        label: 'Nihil Plan',
        sublabel: 'Belum ada jadwal servis',
        color: 'var(--muted)',
        badgeBg: 'var(--panel-2)',
        icon: '⚪',
      }
    }
    if (score >= 85) {
      return {
        label: 'Sangat Baik',
        sublabel: kpiData.overdue === 0 ? 'Nihil keterlambatan (100% on-track)' : `${kpiData.overdue} unit terlambat`,
        color: 'var(--good)',
        badgeBg: 'rgba(34, 197, 94, 0.12)',
        icon: '🟢',
      }
    }
    if (score >= 65) {
      return {
        label: 'Perlu Perhatian',
        sublabel: `${kpiData.overdue} unit terlambat (overdue)`,
        color: 'var(--warn)',
        badgeBg: 'rgba(234, 179, 8, 0.12)',
        icon: '🟡',
      }
    }
    return {
      label: 'Kritis / Tertunda',
      sublabel: `${kpiData.overdue} unit overdue butuh aksi segera`,
      color: 'var(--danger)',
      badgeBg: 'rgba(239, 68, 68, 0.12)',
      icon: '🔴',
    }
  }, [kpiData.kesehatanScore, kpiData.total, kpiData.overdue])

  const jobStats = useMemo(() => {
    const counts: Record<string, { total: number; done: number }> = {
      FGC: { total: 0, done: 0 },
      PS1: { total: 0, done: 0 },
      PS2: { total: 0, done: 0 },
      PS3: { total: 0, done: 0 },
    }

    timeframePlans.forEach((p) => {
      const jobKey = (p.serviceType || p.job || 'PS1').trim().toUpperCase()
      if (!counts[jobKey]) counts[jobKey] = { total: 0, done: 0 }
      counts[jobKey].total += 1
      if (p.status === 'done') counts[jobKey].done += 1
    })

    return counts
  }, [timeframePlans])

  // PIPELINE STATUS DISTRIBUTION (Funnel Servis)
  const servicePipeline = useMemo(() => {
    const total = timeframePlans.length
    const done = timeframePlans.filter((p) => p.status === 'done').length
    const inProgress = timeframePlans.filter((p) => p.status === 'in-progress').length
    const partPending = timeframePlans.filter(
      (p) => p.status !== 'done' && (p.partReady === false || p.partStatus === 'not-ready' || p.partStatus === 'partial')
    ).length
    const scheduled = Math.max(0, total - done - inProgress - partPending)

    const donePct = total > 0 ? Math.round((done / total) * 100) : 0
    const inProgressPct = total > 0 ? Math.round((inProgress / total) * 100) : 0
    const partPendingPct = total > 0 ? Math.round((partPending / total) * 100) : 0
    const scheduledPct = total > 0 ? Math.max(0, 100 - donePct - inProgressPct - partPendingPct) : 0

    return {
      total,
      done,
      donePct,
      inProgress,
      inProgressPct,
      partPending,
      partPendingPct,
      scheduled,
      scheduledPct,
    }
  }, [timeframePlans])

  const monthlyTrend = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, i) => {
      const prefix = `${selectedYear}-${String(i + 1).padStart(2, '0')}`
      const mPlans = activeDb.servicePlans.filter((p) => effDate(activeDb, p, today).startsWith(prefix))
      const total = mPlans.length
      const done = mPlans.filter((p) => p.status === 'done').length
      const overdue = mPlans.filter((p) => p.status !== 'done' && effDate(activeDb, p, today) < today).length
      return {
        monthIdx: i,
        monthName: MONTHS[i],
        fullName: MONTH_NAMES_ID[i],
        prefix,
        total,
        done,
        overdue,
      }
    })
    const maxTotal = Math.max(1, ...months.map((m) => m.total))
    return { months, maxTotal }
  }, [activeDb, selectedYear, today])
  const urgentPartGap = useMemo(() => {
    return activeDb.servicePlans
      .filter((p) => {
        if (p.status === 'done') return false
        const d = effDate(activeDb, p, today)
        const diff = diffDays(today, d)
        return diff >= 0 && diff <= 14 && (p.partReady === false || p.partStatus === 'not-ready' || p.partStatus === 'partial')
      })
  }, [activeDb, today])

  const sparePartPlans = useMemo(() => {
    const all = getPlansWithCalculatedParts(activeDb, today)
    if (timeframe === 'all') return all
    return all.filter((p) => {
      const d = p.effectiveDate
      if (timeframe === 'month') {
        return d.startsWith(targetMonthPrefix)
      }
      if (timeframe === 'year') {
        return d.startsWith(targetYearPrefix)
      }
      return true
    })
  }, [activeDb, today, timeframe, targetMonthPrefix, targetYearPrefix])

  const handleNavigateToParts = useCallback(
    (filter: { readiness?: string; customer?: string; period?: string; job?: string }) => {
      const params = new URLSearchParams()
      if (filter.readiness) params.set('readiness', filter.readiness)
      if (filter.customer) params.set('customer', filter.customer)
      if (filter.period) params.set('period', filter.period)
      if (filter.job) params.set('job', filter.job)
      const qs = params.toString()
      nav(qs ? `/parts?${qs}` : '/parts')
    },
    [nav]
  )

  // Statistik ketersediaan suku cadang dan horizon waktu untuk seluruh sparePartPlans
  const partStats = useMemo(() => {
    let overdue = 0
    let h7 = 0
    let h14 = 0
    let h30 = 0
    let ready = 0
    let notReady = 0
    let partial = 0

    for (const p of sparePartPlans) {
      const diff = diffDays(today, p.effectiveDate)
      const isReady = p.readinessKey === 'ready'
      const isPartial = p.readinessKey === 'partial'

      if (isReady) {
        ready++
      } else if (isPartial) {
        partial++
      } else {
        notReady++
      }

      // Hitung horizon waktu berdasarkan filter status yang sedang aktif
      const matchesStatus =
        partStatusFilter === 'ready'
          ? isReady
          : partStatusFilter === 'not-ready'
          ? (!isReady && !isPartial)
          : partStatusFilter === 'partial'
          ? isPartial
          : partStatusFilter === 'all'
          ? true
          : !isReady // 'pending' (default)

      if (matchesStatus) {
        if (diff < 0) overdue++
        if (diff >= 0 && diff <= 7) h7++
        if (diff >= 0 && diff <= 14) h14++
        if (diff >= 0 && diff <= 30) h30++
      }
    }

    const pending = notReady + partial
    const currentStatusTotal =
      partStatusFilter === 'ready'
        ? ready
        : partStatusFilter === 'not-ready'
        ? notReady
        : partStatusFilter === 'partial'
        ? partial
        : partStatusFilter === 'all'
        ? sparePartPlans.length
        : pending

    return {
      overdue,
      h7,
      h14,
      h30,
      ready,
      notReady,
      partial,
      pending,
      total: sparePartPlans.length,
      currentStatusTotal,
    }
  }, [sparePartPlans, partStatusFilter, today])

  const filteredPendingParts = useMemo(() => {
    const q = partSearchQuery.trim().toLowerCase()
    return sparePartPlans.filter((p) => {
      const isReady = p.readinessKey === 'ready'
      const isPartial = p.readinessKey === 'partial'

      // Filter status: ready, not-ready, partial, pending (default), atau all
      if (partStatusFilter === 'ready' && !isReady) return false
      if (partStatusFilter === 'not-ready' && (isReady || isPartial)) return false
      if (partStatusFilter === 'partial' && !isPartial) return false
      if (partStatusFilter === 'pending' && isReady) return false

      // Filter horizon
      const diff = diffDays(today, p.effectiveDate)
      if (partHorizonFilter === 'overdue' && diff >= 0) return false
      if (partHorizonFilter === 'h7' && (diff < 0 || diff > 7)) return false
      if (partHorizonFilter === 'h14' && (diff < 0 || diff > 14)) return false
      if (partHorizonFilter === 'h30' && (diff < 0 || diff > 30)) return false

      // Search query filter
      if (q) {
        const m = (p.unit?.model || p.plan.unitModel || '').toLowerCase()
        const sn = (p.unit?.serial || '').toLowerCase()
        const c = p.customerDisplayName.toLowerCase()
        const j = (p.plan.job || p.plan.serviceType || '').toLowerCase()
        const pt = p.parts.some(
          (part) => part.material.toLowerCase().includes(q) || part.description.toLowerCase().includes(q)
        )
        if (!m.includes(q) && !sn.includes(q) && !c.includes(q) && !j.includes(q) && !pt) {
          return false
        }
      }

      return true
    })
  }, [sparePartPlans, partStatusFilter, partHorizonFilter, partSearchQuery, today])

  const sortedPendingParts = useMemo(() => {
    const list = [...filteredPendingParts]
    if (partSortBy === 'customer') {
      list.sort((a, b) => a.customerDisplayName.localeCompare(b.customerDisplayName))
    } else if (partSortBy === 'model') {
      list.sort((a, b) => {
        const mA = a.unit?.model || a.plan.unitModel || ''
        const mB = b.unit?.model || b.plan.unitModel || ''
        return mA.localeCompare(mB)
      })
    } else {
      // 'urgency' -> sort by effective date ascending
      list.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))
    }
    return list
  }, [filteredPendingParts, partSortBy])

  // Personil bagian Mekanik di cabang aktif
  const branchMechanics = useMemo(() => {
    return activeDb.mechanics.filter((m) => m.active !== false && isMechanic(m))
  }, [activeDb.mechanics])

  const mechanicLoad = useMemo(() => {
    const map = new Map<string, number>()
    // Inisialisasi seluruh teknisi mekanik cabang (termasuk yang 0 plan aktif)
    branchMechanics.forEach((m) => {
      map.set(m.id, 0)
    })

    let unassignedCount = 0

    timeframePlans
      .filter((p) => p.status !== 'done')
      .forEach((p) => {
        const mIds = getPlanMechanicIds(p)
        const validMechIds = mIds.filter((id) => {
          const m = activeDb.mechanics.find((x) => x.id === id)
          return m && isMechanic(m)
        })

        if (validMechIds.length === 0) {
          unassignedCount += 1
        } else {
          validMechIds.forEach((mId) => {
            map.set(mId, (map.get(mId) || 0) + 1)
          })
        }
      })

    const mechanics = Array.from(map.entries()).map(([mId, count]) => {
      const name = mechanicName(activeDb, mId)
      return { mId, name, count }
    })
    mechanics.sort((a, b) => b.count - a.count)

    return {
      mechanics,
      unassignedCount,
    }
  }, [timeframePlans, activeDb, branchMechanics])

  // QUARTERLY SUMMARY (Q1 - Q4)
  const quarterlyStats = useMemo(() => {
    const qDef = [
      { name: 'Q1', label: 'Jan - Mar', months: [0, 1, 2] },
      { name: 'Q2', label: 'Apr - Jun', months: [3, 4, 5] },
      { name: 'Q3', label: 'Jul - Sep', months: [6, 7, 8] },
      { name: 'Q4', label: 'Okt - Des', months: [9, 10, 11] },
    ]

    return qDef.map((q) => {
      let total = 0
      let done = 0
      let overdue = 0
      q.months.forEach((mIdx) => {
        const mData = monthlyTrend.months[mIdx]
        if (mData) {
          total += mData.total
          done += mData.done
          overdue += mData.overdue
        }
      })
      const rate = total > 0 ? Math.round((done / total) * 100) : 0
      return {
        ...q,
        total,
        done,
        overdue,
        rate,
      }
    })
  }, [monthlyTrend])

  // RISK PROFILE & MITIGATION RADAR (SLIDE 2)
  const riskProfile = useMemo(() => {
    const criticalOverdue = reminders.overdue.filter((item) => item.diffDays < -14).length
    const overdueWithPartReady = reminders.overdue.filter(
      (item) => item.plan.partReady === true || item.plan.partStatus === 'ready'
    ).length
    const overdueWaitingPart = reminders.overdue.length - overdueWithPartReady

    const custMap = new Map<string, { name: string; count: number }>()
    reminders.overdue.forEach((item) => {
      const cName = item.customer?.name || item.plan.customerName || 'Customer'
      const cur = custMap.get(cName) || { name: cName, count: 0 }
      cur.count += 1
      custMap.set(cName, cur)
    })
    const topImpactedCustomers = Array.from(custMap.values()).sort((a, b) => b.count - a.count).slice(0, 3)

    const picMap = new Map<string, number>()
    reminders.momAlerts.forEach((item) => {
      const rawPic = item.action.pic
      const pics: string[] = Array.isArray(rawPic)
        ? rawPic
        : rawPic
        ? [String(rawPic)]
        : ['Belum diisi']
      pics.forEach((p) => {
        const cleanPic = String(p).trim() || 'Belum diisi'
        picMap.set(cleanPic, (picMap.get(cleanPic) || 0) + 1)
      })
    })
    const topPics = Array.from(picMap.entries())
      .map(([pic, count]) => ({ pic, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)

    return {
      criticalOverdue,
      overdueWithPartReady,
      overdueWaitingPart,
      topImpactedCustomers,
      topPics,
    }
  }, [reminders])

  // CAPACITY & LOGISTICS OVERVIEW (SLIDE 4)
  const capacityOverview = useMemo(() => {
    const totalMechanics = branchMechanics.length
    const activeMechanics = mechanicLoad.mechanics.filter((m) => m.count > 0).length
    const unassignedPlans = mechanicLoad.unassignedCount
    const totalAssignedPlans = mechanicLoad.mechanics.reduce((acc, cur) => acc + cur.count, 0)
    const totalActivePlans = totalAssignedPlans + unassignedPlans
    const avgLoadPerMech = totalMechanics > 0 ? (totalActivePlans / totalMechanics).toFixed(1) : '0'
    const avgAssignedLoad = totalMechanics > 0 ? (totalAssignedPlans / totalMechanics).toFixed(1) : '0'

    const totalUrgentParts = urgentPartGap.length
    const veryUrgentParts = urgentPartGap.filter((p) => {
      const d = effDate(activeDb, p, today)
      return diffDays(today, d) <= 3
    }).length

    return {
      totalMechanics,
      activeMechanics,
      unassignedPlans,
      totalAssignedPlans,
      totalActivePlans,
      avgLoadPerMech,
      avgAssignedLoad,
      totalUrgentParts,
      veryUrgentParts,
    }
  }, [branchMechanics, mechanicLoad, urgentPartGap, activeDb, today])

  const covColor =
    kpiData.kesehatanScore >= 80 ? 'var(--good)' : kpiData.kesehatanScore >= 60 ? 'var(--warn)' : 'var(--danger)'

  const handleDrillDownPeriod = (periodKey: string) => {
    const params = new URLSearchParams()
    if (periodKey && periodKey !== 'all') {
      params.set('period', periodKey)
    }

    if (timeframe === 'month') {
      params.set('month', targetMonthPrefix)
      if (periodKey === 'overdue') {
        const overdueInPeriod = timeframePlans.filter(
          (p) => p.status !== 'done' && effDate(activeDb, p, today) < today
        )
        if (overdueInPeriod.length > 0) {
          params.set('planIds', overdueInPeriod.map((p) => p.id).join(','))
        }
      } else if (periodKey === 'done') {
        const doneInPeriod = timeframePlans.filter((p) => p.status === 'done')
        if (doneInPeriod.length > 0 && doneInPeriod.length <= 15) {
          params.set('planIds', doneInPeriod.map((p) => p.id).join(','))
        }
      }
    } else if (timeframe === 'year') {
      params.set('year', targetYearPrefix)
      if (periodKey === 'overdue') {
        const overdueInPeriod = timeframePlans.filter(
          (p) => p.status !== 'done' && effDate(activeDb, p, today) < today
        )
        if (overdueInPeriod.length > 0 && overdueInPeriod.length <= 15) {
          params.set('planIds', overdueInPeriod.map((p) => p.id).join(','))
        }
      }
    }

    nav(`/plans?${params.toString()}`)
  }

  const handleDrillDownJob = (jobKey: string) => {
    const params = new URLSearchParams()
    params.set('job', jobKey)
    if (timeframe === 'month') {
      params.set('month', targetMonthPrefix)
    } else if (timeframe === 'year') {
      params.set('year', targetYearPrefix)
    }
    nav(`/plans?${params.toString()}`)
  }
  const handleSelectMonthFromTrend = (monthIdx: number) => {
    setSelectedMonth(monthIdx)
    setTimeframe('month')
  }

  // --- LAYAR 1: Status Kesehatan Operasional (Macro KPI & Tren 12 Bulan) ---
  const renderSection1 = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, height: isTvMode ? '100%' : 'auto', flex: isTvMode ? 1 : 'none' }}>
        {/* TIME-AWARE KPI CARDS */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 750, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              📊 Metrik Kinerja ({timeframe === 'month' ? `${MONTH_NAMES_ID[selectedMonth]} ${selectedYear}` : timeframe === 'year' ? `Tahun ${selectedYear}` : 'Seluruh Data'})
            </span>
            <span style={{ fontSize: 11, color: 'var(--faint)' }}>Klik kartu untuk melihat detail data</span>
          </div>

          <div className="kpi-row kpi-row-5">
            <div
              className="kpi-card k-tone-blue has-tip"
              data-tip="Klik untuk membuka semua plan"
              onClick={() => handleDrillDownPeriod('all')}
              style={{ cursor: 'pointer' }}
            >
              <div className="kpi-icon"><IconWrench size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label">Total Plan Periode</div>
                <div className="kpi-value">{kpiData.total}</div>
                <div className="kpi-sub">pekerjaan ditargetkan</div>
              </div>
            </div>

            <div
              className="kpi-card k-tone-green has-tip"
              data-tip={`Klik untuk melihat plan yang sudah selesai (${kpiData.done} dari ${kpiData.total} target, realisasi kuota: ${kpiData.totalRate}%)`}
              onClick={() => handleDrillDownPeriod('done')}
              style={{ cursor: 'pointer' }}
            >
              <div className="kpi-icon"><IconChart size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label">Sudah Servis</div>
                <div className="kpi-value">{kpiData.done}</div>
                <div className="kpi-sub">Realisasi: {kpiData.totalRate}% target</div>
              </div>
            </div>

            <div
              className="kpi-card k-tone-amber has-tip"
              data-tip="Klik untuk melihat plan terjadwal yang aman"
              onClick={() => handleDrillDownPeriod('thisWeek')}
              style={{ cursor: 'pointer' }}
            >
              <div className="kpi-icon"><IconCal size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label">Terjadwal</div>
                <div className="kpi-value">{kpiData.terjadwal}</div>
                <div className="kpi-sub">menunggu hari H</div>
              </div>
            </div>

            <div
              className={`kpi-card ${kpiData.overdue > 0 ? 'k-tone-red' : 'k-tone-green'} has-tip`}
              data-tip="Klik untuk melihat plan yang terlambat (overdue)"
              onClick={() => handleDrillDownPeriod('overdue')}
              style={{ cursor: 'pointer' }}
            >
              <div className="kpi-icon"><IconNote size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label">Terlambat (Overdue)</div>
                <div className="kpi-value">{kpiData.overdue}</div>
                <div className="kpi-sub">{kpiData.overdue > 0 ? 'butuh tindakan segera ⚡' : 'nihil / aman 🎉'}</div>
              </div>
            </div>

            <div
              className="kpi-card k-tone-purple has-tip"
              data-tip="Klik untuk melihat unit yang sedang diservis"
              onClick={() => nav('/plans?status=in-progress')}
              style={{ cursor: 'pointer' }}
            >
              <div className="kpi-icon"><IconWrench size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label">Sedang Dikerjakan</div>
                <div className="kpi-value">{kpiData.inProgress}</div>
                <div className="kpi-sub">teknisi di lapangan</div>
              </div>
            </div>
          </div>
        </div>

        {/* ROW 1: MONTHLY TREND + PROMINENT PERFORMA SERVIS DUAL-GAUGE */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 14 }}>
          {/* Monthly Trend Panel */}
          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 16px' }}>
            <div className="sec-head" style={{ marginBottom: 4 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>
                  📈 Tren Eksekusi Bulanan ({selectedYear})
                </h2>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                  Klik batang bulan untuk memfilter data pada bulan tersebut
                </span>
              </div>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent)' }}>
                Target: {activeDb.servicePlans.filter((p) => effDate(activeDb, p, today).startsWith(targetYearPrefix)).length} Plan
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 7, height: 135, padding: '8px 2px 2px', borderBottom: '1px solid var(--border)' }}>
              {monthlyTrend.months.map((m) => {
                const isSelected = timeframe === 'month' && selectedMonth === m.monthIdx
                const isCurrent = currentYear === selectedYear && currentMonthIdx === m.monthIdx
                const isCompleted = m.total > 0 && m.done === m.total
                const donePct = m.total > 0 ? (m.done / m.total) * 100 : 0
                const overduePct = m.total > 0 ? (m.overdue / m.total) * 100 : 0
                const pendingPct = m.total > 0 ? Math.max(0, 100 - donePct - overduePct) : 0

                const labelColor = isSelected
                  ? 'var(--accent)'
                  : isCompleted
                  ? 'var(--good)'
                  : m.done === 0 && m.overdue > 0
                  ? 'var(--danger)'
                  : m.total > 0
                  ? 'var(--text)'
                  : 'var(--muted)'

                return (
                  <div
                    key={m.prefix}
                    onClick={() => handleSelectMonthFromTrend(m.monthIdx)}
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      height: '100%',
                      cursor: 'pointer',
                      position: 'relative',
                    }}
                    title={`${m.fullName} ${selectedYear}:\n• Total Target: ${m.total} Plan\n• Selesai (Done): ${m.done} (${Math.round(donePct)}%)\n• Terlambat (Overdue): ${m.overdue}\n• Terjadwal: ${m.total - m.done - m.overdue}\nKlik untuk memfilter bulan ini`}
                  >
                    <span
                      style={{
                        fontSize: 9,
                        fontWeight: 800,
                        color: labelColor,
                        marginBottom: 3,
                        whiteSpace: 'nowrap',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 2,
                        lineHeight: 1,
                      }}
                    >
                      {isCompleted && <span style={{ fontSize: 8.5 }}>✓</span>}
                      {m.total > 0 ? `${m.done}/${m.total}` : '-'}
                    </span>

                    <div
                      style={{
                        width: '100%',
                        maxWidth: 22,
                        flex: 1,
                        background: m.total > 0 ? 'var(--panel-2)' : 'transparent',
                        borderRadius: '3px',
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'flex-end',
                        overflow: 'hidden',
                        border: isSelected
                          ? '2px solid var(--accent)'
                          : m.total > 0
                          ? '1px solid var(--border)'
                          : '1px dashed var(--border)',
                        boxShadow: isSelected ? '0 0 0 2px rgba(37, 99, 235, 0.25)' : 'none',
                        transition: 'all 0.2s ease',
                      }}
                    >
                      {m.total > 0 && (
                        <>
                          {overduePct > 0 && (
                            <div
                              style={{
                                height: `${overduePct}%`,
                                width: '100%',
                                background: 'var(--danger)',
                                transition: 'height 0.4s ease',
                              }}
                            />
                          )}
                          {pendingPct > 0 && (
                            <div
                              style={{
                                height: `${pendingPct}%`,
                                width: '100%',
                                background: 'rgba(37, 99, 235, 0.22)',
                                transition: 'height 0.4s ease',
                              }}
                            />
                          )}
                          {donePct > 0 && (
                            <div
                              style={{
                                height: `${donePct}%`,
                                width: '100%',
                                background: 'var(--good)',
                                transition: 'height 0.4s ease',
                              }}
                            />
                          )}
                        </>
                      )}
                    </div>

                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: isSelected || isCurrent ? 800 : 600,
                        color: isSelected ? 'var(--accent)' : isCurrent ? 'var(--text)' : 'var(--muted)',
                        marginTop: 4,
                        textDecoration: isCurrent ? 'underline' : 'none',
                      }}
                    >
                      {m.monthName}
                    </span>
                  </div>
                )
              })}
            </div>

            {/* Monthly Trend Legend */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10.5, color: 'var(--muted)', flexWrap: 'wrap', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--good)' }} /> Selesai
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--danger)' }} /> Overdue
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 2, background: 'rgba(37, 99, 235, 0.35)' }} /> Terjadwal
                </span>
              </div>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => nav('/plans')}
                style={{ fontSize: 10.5, padding: '1px 6px' }}
              >
                Lihat di Plan Service →
              </button>
            </div>

            {/* RINGKASAN KINERJA KUARTAL (Q1 - Q4) */}
            <div style={{ paddingTop: 8, borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                <span style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                  📊 Rekap Kuartal ({selectedYear})
                </span>
                <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                  Pencapaian per 3 bulan
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                {quarterlyStats.map((q) => (
                  <div
                    key={q.name}
                    style={{
                      background: 'var(--panel-2)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '5px 7px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--text)' }}>{q.name}</span>
                      <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>{q.label}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 1 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 850, color: q.rate >= 80 ? 'var(--good)' : q.rate >= 50 ? 'var(--warn)' : 'var(--text)' }}>
                        {q.rate}%
                      </span>
                      <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>
                        {q.done}/{q.total}
                      </span>
                    </div>
                    <div style={{ height: 3, background: 'var(--border)', borderRadius: 2, overflow: 'hidden', marginTop: 2 }}>
                      <div
                        style={{
                          width: `${Math.min(100, q.rate)}%`,
                          height: '100%',
                          background: q.rate >= 80 ? 'var(--good)' : q.rate >= 50 ? 'var(--warn)' : 'var(--accent)',
                          borderRadius: 2,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* PERFORMA SERVIS & REALISASI TARGET (EXECUTIVE DUAL-GAUGE + PIPELINE) */}
          <section
            className="panel"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '14px 16px',
            }}
          >
            <div className="sec-head" style={{ marginBottom: 0 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
                  🎯 Performa Servis &amp; Realisasi Target
                </h2>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                  Kesehatan Eksekusi vs Pemenuhan Kuota {pacingData.periodName}
                </span>
              </div>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: '3px 8px',
                  borderRadius: 12,
                  background: pacingData.statusTone === 'good' ? 'rgba(34, 197, 94, 0.12)' : pacingData.statusTone === 'warn' ? 'rgba(234, 179, 8, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                  color: pacingData.statusTone === 'good' ? 'var(--good)' : pacingData.statusTone === 'warn' ? 'var(--warn)' : 'var(--danger)',
                  border: `1px solid ${pacingData.statusTone === 'good' ? 'rgba(34, 197, 94, 0.3)' : pacingData.statusTone === 'warn' ? 'rgba(234, 179, 8, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  whiteSpace: 'nowrap'
                }}
                title={pacingData.message}
              >
                <span>{pacingData.statusIcon}</span>
                <span>{pacingData.statusLabel}</span>
              </span>
            </div>

            {/* DUAL METRIC CARDS CONTAINER */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {/* METRIC 1: KESEHATAN EKSEKUSI (COVERAGE) */}
              <div
                style={{
                  background: 'var(--panel-2)',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  position: 'relative',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                      🏥 Kesehatan Servis
                    </div>
                    <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>
                      Kepatuhan Jadwal (On-Time Rate)
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: 9.5,
                      fontWeight: 800,
                      color: coverageHealth.color,
                      background: coverageHealth.badgeBg,
                      padding: '2px 6px',
                      borderRadius: 4,
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {coverageHealth.icon} {coverageHealth.label}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 2 }}>
                  <div style={{ position: 'relative', width: 66, height: 66, flexShrink: 0 }}>
                    <svg viewBox="0 0 140 140" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
                      <circle cx="70" cy="70" r="60" fill="none" stroke="var(--border)" strokeWidth="14" />
                      <circle
                        cx="70"
                        cy="70"
                        r="60"
                        fill="none"
                        stroke={covColor}
                        strokeWidth="14"
                        strokeDasharray={ringFill(kpiData.kesehatanScore)}
                        strokeLinecap="round"
                        style={{ transition: 'stroke-dasharray 0.8s ease' }}
                      />
                    </svg>
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <span style={{ fontSize: 16, fontWeight: 900, color: covColor }}>{kpiData.kesehatanScore}%</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--text)' }}>
                      {kpiData.total - kpiData.overdue} <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>dari {kpiData.total} on-track</span>
                    </span>
                    <span style={{ fontSize: 10.5, color: kpiData.overdue > 0 ? 'var(--danger)' : 'var(--good)', fontWeight: 700 }}>
                      {kpiData.overdue > 0 ? `⚠️ ${kpiData.overdue} overdue (telat)` : '✨ 0 overdue (nihil)'}
                    </span>
                    <span style={{ fontSize: 9.5, color: 'var(--muted)', lineHeight: 1.2 }}>
                      Tingkat kepatuhan jadwal armada
                    </span>
                  </div>
                </div>
              </div>

              {/* METRIC 2: REALISASI TARGET (COMPLETION RATE) */}
              <div
                style={{
                  background: 'var(--panel-2)',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  position: 'relative',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                      🏁 Realisasi Target
                    </div>
                    <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>
                      Pemenuhan Kuota (Completion)
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: 9.5,
                      fontWeight: 800,
                      color: 'var(--accent)',
                      background: 'var(--accent-soft)',
                      padding: '2px 6px',
                      borderRadius: 4,
                      whiteSpace: 'nowrap'
                    }}
                  >
                    Target: {kpiData.total} Plan
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span style={{ fontSize: 22, fontWeight: 900, color: 'var(--accent)', lineHeight: 1 }}>
                      {kpiData.totalRate}%
                    </span>
                    <span style={{ fontSize: 11.5, fontWeight: 800 }}>
                      {kpiData.done} <span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--muted)' }}>/ {kpiData.total} unit tuntas</span>
                    </span>
                  </div>

                  {/* MODERN PROGRESS BAR */}
                  <div style={{ height: 6, background: 'var(--border)', borderRadius: 3, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.min(100, kpiData.totalRate)}%`,
                        height: '100%',
                        background: 'var(--accent)',
                        borderRadius: 3,
                        transition: 'width 0.8s ease'
                      }}
                    />
                  </div>

                  <span style={{ fontSize: 9.5, color: 'var(--muted)', lineHeight: 1.2, marginTop: 1 }}>
                    ⏱️ {pacingData.message}
                  </span>
                </div>
              </div>
            </div>

            {/* STATUS PIPELINE ALUR KERJA SERVIS */}
            <div style={{ background: 'var(--panel-2)', borderRadius: 8, border: '1px solid var(--border)', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                  🔄 Distribusi Pipeline Alur Servis
                </span>
                <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text)' }}>
                  Total {servicePipeline.total} Plan
                </span>
              </div>

              {/* Segmented multi-color bar */}
              <div style={{ height: 7, background: 'var(--border)', borderRadius: 4, display: 'flex', overflow: 'hidden' }}>
                {servicePipeline.donePct > 0 && (
                  <div style={{ width: `${servicePipeline.donePct}%`, background: 'var(--good)' }} title={`Selesai: ${servicePipeline.done} unit (${servicePipeline.donePct}%)`} />
                )}
                {servicePipeline.inProgressPct > 0 && (
                  <div style={{ width: `${servicePipeline.inProgressPct}%`, background: '#8b5cf6' }} title={`Sedang Dikerjakan: ${servicePipeline.inProgress} unit (${servicePipeline.inProgressPct}%)`} />
                )}
                {servicePipeline.partPendingPct > 0 && (
                  <div style={{ width: `${servicePipeline.partPendingPct}%`, background: 'var(--warn)' }} title={`Menunggu Part: ${servicePipeline.partPending} unit (${servicePipeline.partPendingPct}%)`} />
                )}
                {servicePipeline.scheduledPct > 0 && (
                  <div style={{ width: `${servicePipeline.scheduledPct}%`, background: 'rgba(37, 99, 235, 0.4)' }} title={`Terjadwal / Siap: ${servicePipeline.scheduled} unit (${servicePipeline.scheduledPct}%)`} />
                )}
              </div>

              {/* Legend chips */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, marginTop: 1, fontSize: 9.5 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 2, background: 'var(--good)' }} />
                  <span style={{ color: 'var(--muted)' }}>Selesai:</span> <strong>{servicePipeline.done}</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 2, background: '#8b5cf6' }} />
                  <span style={{ color: 'var(--muted)' }}>Proses:</span> <strong>{servicePipeline.inProgress}</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 2, background: 'var(--warn)' }} />
                  <span style={{ color: 'var(--muted)' }}>Tunggu Part:</span> <strong>{servicePipeline.partPending}</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 2, background: 'rgba(37, 99, 235, 0.4)' }} />
                  <span style={{ color: 'var(--muted)' }}>Terjadwal:</span> <strong>{servicePipeline.scheduled}</strong>
                </div>
              </div>
            </div>

            {/* BREAKDOWN PAKET PEKERJAAN (2x2 GRID COMPACT) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                  📦 Rincian Paket Servis
                </span>
                <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                  Klik tipe untuk filter
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {['FGC', 'PS1', 'PS2', 'PS3'].map((jobKey) => {
                  const stat = jobStats[jobKey] || { total: 0, done: 0 }
                  const pct = stat.total > 0 ? Math.round((stat.done / stat.total) * 100) : 0
                  return (
                    <div
                      key={jobKey}
                      onClick={() => handleDrillDownJob(jobKey)}
                      style={{
                        padding: '5px 8px',
                        borderRadius: 6,
                        background: 'var(--panel-2)',
                        border: '1px solid var(--border)',
                        cursor: 'pointer',
                        transition: 'all 0.2s',
                      }}
                      className="has-tip"
                      data-tip={`Klik untuk memfilter servis ${jobKey} (${stat.done} selesai dari ${stat.total} target)`}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                        <span style={{ fontSize: 11, fontWeight: 800, color: TYPE_COLOR[jobKey] }}>
                          {jobKey}
                        </span>
                        <span style={{ fontSize: 10.5, fontWeight: 700 }}>
                          {stat.done} <span style={{ color: 'var(--muted)', fontWeight: 500 }}>/ {stat.total}</span>
                          <span style={{ fontSize: 9.5, color: 'var(--muted)', marginLeft: 3 }}>({pct}%)</span>
                        </span>
                      </div>
                      <div style={{ height: 4, background: 'var(--border)', borderRadius: 2, overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            background: TYPE_COLOR[jobKey],
                            borderRadius: 2,
                          }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        </div>
    </div>
  )

  // --- LAYAR 2 (SWAPPED): Action Board & Mitigasi Risiko Mendesak ---
  const renderSection2 = () => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 14 }}>
      {/* PANEL 1 (KIRI): DAFTAR ALERT & AKSI TERDEKAT */}
      <section
        className="panel"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: '14px 16px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>
                📋 Plan Service Terdekat
              </h2>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 750,
                  padding: '2px 7px',
                  borderRadius: 12,
                  background: reminders.overdue.length > 0 ? 'rgba(239, 68, 68, 0.12)' : 'rgba(37, 99, 235, 0.1)',
                  color: reminders.overdue.length > 0 ? 'var(--danger)' : 'var(--accent)',
                }}
              >
                {reminders.totalCount} Plan
              </span>
            </div>
            <span style={{ fontSize: 11, color: 'var(--muted)', display: 'block', marginTop: 1 }}>
              Pusat monitoring jadwal servis terdekat s/d end warranty
            </span>
          </div>

          <button
            type="button"
            className="btn primary small"
            onClick={() => setReminderModalTab(alertTab === 'today' ? 'overdue' : alertTab)}
            style={{ fontSize: 11, padding: '3px 9px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 4 }}
            title="Buka Modal Alert & Notifikasi Lengkap"
          >
            <span>🔔</span>
            <span>Buka Modal Alert →</span>
          </button>
        </div>

        {/* Tab switcher */}
        <div
          style={{
            display: 'flex',
            background: 'var(--panel-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            padding: 2,
            gap: 2,
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            className={`btn small ${alertTab === 'overdue' ? 'primary' : 'ghost'}`}
            onClick={() => setAlertTab('overdue')}
            style={{
              fontSize: 11,
              padding: '3px 8px',
              color: alertTab === 'overdue' ? '#fff' : reminders.overdue.length > 0 ? 'var(--danger)' : undefined,
              fontWeight: 750,
            }}
          >
            ⚡ Overdue ({reminders.overdue.length})
          </button>
          <button
            type="button"
            className={`btn small ${alertTab === 'upcoming_7d' ? 'primary' : 'ghost'}`}
            onClick={() => setAlertTab('upcoming_7d')}
            style={{ fontSize: 11, padding: '3px 8px', fontWeight: 750 }}
          >
            📅 H-7 ({reminders.upcoming7d.length})
          </button>
          <button
            type="button"
            className={`btn small ${alertTab === 'upcoming_30d' ? 'primary' : 'ghost'}`}
            onClick={() => setAlertTab('upcoming_30d')}
            style={{ fontSize: 11, padding: '3px 8px', fontWeight: 750 }}
          >
            📆 H-30 ({reminders.upcoming30d.length})
          </button>
          <button
            type="button"
            className={`btn small ${alertTab === 'end_warranty' ? 'primary' : 'ghost'}`}
            onClick={() => setAlertTab('end_warranty')}
            style={{
              fontSize: 11,
              padding: '3px 8px',
              fontWeight: 750,
              color: alertTab === 'end_warranty' ? '#fff' : reminders.endWarrantyCount > 0 ? 'var(--warn)' : undefined,
            }}
          >
            🛡️ End Warranty ({reminders.endWarrantyCount})
          </button>
        </div>

        {/* Alert Preview List (5 items) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {(() => {
            if (alertTab === 'mom') {
              const list = reminders.momAlerts.slice(0, 5)
              if (list.length === 0) {
                return (
                  <div style={{ padding: '20px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                    🎉 Semua action items MOM berstatus selesai atau tidak ada yang mendesak!
                  </div>
                )
              }
              return list.map((item) => {
                const isLate = item.diffDaysDue < 0
                return (
                  <div
                    key={item.id}
                    onClick={() => setReminderModalTab('mom')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      background: 'var(--panel-2)',
                      border: `1px solid ${isLate ? 'var(--danger)' : 'var(--border)'}`,
                      borderRadius: 6,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      gap: 8,
                    }}
                    title="Klik untuk buka data MOM lengkap di Modal Notifikasi"
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 200, flex: 1 }}>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          padding: '2px 6px',
                          borderRadius: 4,
                          background: isLate ? 'rgba(239, 68, 68, 0.12)' : 'rgba(217, 119, 6, 0.12)',
                          color: isLate ? 'var(--danger)' : 'var(--warn)',
                          flexShrink: 0,
                        }}
                      >
                        {isLate ? '⚡ Terlewat' : '🎯 Action'}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: 12, color: 'var(--text)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.action.description}
                        </strong>
                        <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                          PIC: <strong>{Array.isArray(item.action.pic) ? (item.action.pic.length > 0 ? item.action.pic.join(', ') : 'Belum diisi') : (item.action.pic || 'Belum diisi')}</strong> · {item.customer?.name || item.mom?.title || 'Rapat Servis'}
                        </span>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', minWidth: 100, flexShrink: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 750, color: isLate ? 'var(--danger)' : 'var(--text)' }}>
                        {item.action.dueDate ? fmt(item.action.dueDate) : '—'}
                      </div>
                      <div style={{ fontSize: 10, color: isLate ? 'var(--danger)' : 'var(--muted)', fontWeight: isLate ? 750 : 500 }}>
                        {item.urgencyLabel}
                      </div>
                    </div>
                  </div>
                )
              })
            }

            if (alertTab === 'end_warranty') {
              const list = reminders.endWarrantyAlerts.slice(0, 5)
              if (list.length === 0) {
                return (
                  <div style={{ padding: '20px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                    🛡️ Tidak ada unit yang mendekati masa berakhir garansi dalam waktu dekat.
                  </div>
                )
              }
              return list.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setReminderModalTab('end_warranty')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    background: 'var(--panel-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    gap: 8,
                  }}
                  title="Klik untuk buka data End Warranty di Modal Notifikasi"
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 200, flex: 1 }}>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: '2px 6px',
                        borderRadius: 4,
                        background: 'rgba(217, 119, 6, 0.12)',
                        color: 'var(--warn)',
                        flexShrink: 0,
                      }}
                    >
                      🛡️ Garansi
                    </span>
                    <div>
                      <strong style={{ fontSize: 12, color: 'var(--text)', display: 'block' }}>
                        {item.unit.model} · <span style={{ fontFamily: 'var(--font-mono)' }}>{item.unit.serial}</span>
                      </strong>
                      <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                        {item.customer?.name || 'Customer'} · 📍 {item.unit.location || item.unit.areaZone || 'Site'}
                      </span>
                    </div>
                  </div>

                  <div style={{ textAlign: 'right', minWidth: 100, flexShrink: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 750, color: 'var(--warn)' }}>
                      {fmt(item.warrantyEndDate)}
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--warn)', fontWeight: 700 }}>
                      {item.urgencyLabel}
                    </div>
                  </div>
                </div>
              ))
            }

            // Standard Plan items (overdue, upcoming_7d, upcoming_30d, today)
            const rawList =
              alertTab === 'overdue'
                ? reminders.overdue
                : alertTab === 'today'
                ? reminders.today
                : alertTab === 'upcoming_30d'
                ? reminders.upcoming30d
                : reminders.upcoming7d

            const list = rawList.slice(0, 5)

            if (list.length === 0) {
              return (
                <div style={{ padding: '20px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                  🎉 Tidak ada plan servis dalam kategori ini. Semuanya dalam status aman!
                </div>
              )
            }

            return list.map((item) => {
              const p = item.plan
              const u = item.unit
              const cName = item.customer?.name || p.customerName || 'Customer'
              const mName = item.mechanics.map((m) => m.name).join(', ')
              const jobType = (p.serviceType || p.job || 'PS1').trim()
              const tone = TYPE_TONE[jobType] ?? 'pgray'
              const pDate = p.plannedDate
              const isLate = item.diffDays < 0
              const isPartReady = p.partReady === true || p.partStatus === 'ready'

              return (
                <div
                  key={item.id}
                  onClick={() => setReminderModalTab(alertTab === 'today' ? 'overdue' : alertTab)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    background: 'var(--panel-2)',
                    border: `1px solid ${isLate ? 'var(--danger)' : 'var(--border)'}`,
                    borderRadius: 6,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    gap: 8,
                  }}
                  title="Klik untuk buka detail & aksi di Modal Alert & Notifikasi"
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 190 }}>
                    <span className={`up-badge type-${tone}`} style={{ minWidth: 38, textAlign: 'center', fontSize: 10, padding: '1px 4px' }}>
                      {jobType}
                    </span>
                    <div>
                      <strong style={{ fontSize: 12, color: 'var(--text)', display: 'block' }}>
                        {u ? `${u.model} · ${u.serial}` : p.unitId || 'Unit'}
                      </strong>
                      <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                        {cName} · 📍 {u?.areaZone || u?.location || 'Site'}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, justifyContent: 'center' }}>
                    <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>Teknisi: <strong style={{ color: 'var(--text)' }}>{mName || 'Belum diassign'}</strong></span>
                    {isPartReady ? (
                      <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: 'rgba(16, 185, 129, 0.12)', color: 'var(--good)', fontWeight: 750 }}>
                        🟢 Part Ready
                      </span>
                    ) : (
                      <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: 'rgba(239, 68, 68, 0.12)', color: 'var(--danger)', fontWeight: 750 }}>
                        📦 Part Pending
                      </span>
                    )}
                  </div>

                  <div style={{ textAlign: 'right', minWidth: 85, flexShrink: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 750, color: isLate ? 'var(--danger)' : 'var(--text)' }}>
                      {fmt(pDate)}
                    </div>
                    <div style={{ fontSize: 10, color: isLate ? 'var(--danger)' : 'var(--muted)', fontWeight: isLate ? 750 : 500 }}>
                      {item.urgencyLabel}
                    </div>
                  </div>
                </div>
              )
            })
          })()}
        </div>

        {/* Footer info */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10.5, color: 'var(--muted)', paddingTop: 4, borderTop: '1px solid var(--border)' }}>
          <span>Menampilkan 5 item paling mendesak</span>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => setReminderModalTab(alertTab === 'today' ? 'overdue' : alertTab)}
            style={{ fontSize: 10.5, padding: '1px 6px' }}
          >
            Lihat Seluruh Data di Modal →
          </button>
        </div>
      </section>

      {/* PANEL 2 (KANAN): BEBAN KERJA & KAPASITAS TEKNISI */}
      <section
        className="panel"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          padding: isTvMode ? '20px 22px' : '16px 18px',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          height: '100%',
          flex: 1,
          justifyContent: 'flex-start',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>👨‍🔧</span>
            <div>
              <h3 style={{ margin: 0, fontSize: isTvMode ? 15 : 14, fontWeight: 800, color: 'var(--text)' }}>
                Beban Kerja &amp; Kapasitas Teknisi
              </h3>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                Distribusi alokasi rencana servis aktif per teknisi ({pacingData.periodName})
              </span>
            </div>
          </div>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => nav('/plans')}
            style={{ fontSize: 11, padding: '4px 10px', fontWeight: 750 }}
          >
            Lihat Jadwal →
          </button>
        </div>

        {/* FLEET CAPACITY OVERVIEW STRIP */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
          <div style={{ background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 9.5, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>Total Teknisi</span>
            <strong style={{ fontSize: 15, color: 'var(--text)' }}>{capacityOverview.totalMechanics} Org</strong>
          </div>
          <div style={{ background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 9.5, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>Aktif Lapangan</span>
            <strong style={{ fontSize: 15, color: 'var(--good)' }}>{capacityOverview.activeMechanics} Org</strong>
          </div>
          <div
            style={{ background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 2 }}
            title={`Total beban armada riil: ${capacityOverview.totalActivePlans} plan aktif ÷ ${capacityOverview.totalMechanics} teknisi = ${capacityOverview.avgLoadPerMech} plan/orang (${capacityOverview.avgAssignedLoad} sudah dialokasikan)`}
          >
            <span style={{ fontSize: 9.5, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>Rata Beban Riil</span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 15, color: 'var(--accent)' }}>{capacityOverview.avgLoadPerMech}/org</strong>
              <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>({capacityOverview.avgAssignedLoad} dialokasi)</span>
            </div>
          </div>
          <div
            onClick={() => nav('/plans?mechanic=unassigned&status=active')}
            style={{
              background: capacityOverview.unassignedPlans > 0 ? 'rgba(239, 68, 68, 0.08)' : 'var(--panel-2)',
              border: `1px solid ${capacityOverview.unassignedPlans > 0 ? 'rgba(239, 68, 68, 0.35)' : 'var(--border)'}`,
              borderRadius: 6,
              padding: '6px 8px',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
            title="Klik untuk melihat daftar servis aktif yang belum ditugaskan ke teknisi"
          >
            <span style={{ fontSize: 9.5, color: capacityOverview.unassignedPlans > 0 ? 'var(--danger)' : 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>
              Belum Ditugasi
            </span>
            <strong style={{ fontSize: 15, color: capacityOverview.unassignedPlans > 0 ? 'var(--danger)' : 'var(--good)' }}>
              {capacityOverview.unassignedPlans} Plan ↗
            </strong>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: isTvMode ? 1 : 'none' }}>
          {/* UNASSIGNED WARNING BANNER */}
          {capacityOverview.unassignedPlans > 0 && (
            <div
              onClick={() => nav('/plans?mechanic=unassigned&status=active')}
              style={{
                padding: isTvMode ? '9px 13px' : '7px 11px',
                background: 'rgba(239, 68, 68, 0.08)',
                border: '1px dashed rgba(239, 68, 68, 0.4)',
                borderRadius: 8,
                cursor: 'pointer',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                transition: 'background 0.15s ease',
              }}
              title={`Klik untuk melihat ${capacityOverview.unassignedPlans} pekerjaan aktif yang belum dialokasikan ke teknisi`}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 14 }}>⚠️</span>
                <div>
                  <strong style={{ fontSize: 12, color: 'var(--danger)' }}>
                    Belum Ditugaskan ke Mekanik
                  </strong>
                  <span style={{ fontSize: 10.5, color: 'var(--muted)', display: 'block' }}>
                    Perlu alokasi ke teknisi yang masih memiliki kapasitas
                  </span>
                </div>
              </div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: 10,
                  background: 'rgba(239, 68, 68, 0.18)',
                  color: 'var(--danger)',
                  whiteSpace: 'nowrap',
                }}
              >
                {capacityOverview.unassignedPlans} Plan →
              </span>
            </div>
          )}

          {/* DAFTAR TEKNISI MEKANIK */}
          {(() => {
            const mechanicsToShow = mechanicLoad.mechanics
            const maxCount = Math.max(1, ...mechanicsToShow.map((m) => m.count))
            const totalAssigned = mechanicsToShow.reduce((acc, cur) => acc + cur.count, 0)
            const avgLoad = mechanicsToShow.length > 0 ? totalAssigned / mechanicsToShow.length : 0

            return mechanicsToShow.map((m) => {
              const ratio = avgLoad > 0 ? m.count / avgLoad : 1
              let barColor = 'var(--good)'
              let badgeBg = 'rgba(16, 185, 129, 0.12)'
              let badgeColor = 'var(--good)'
              let statusHint = `Seimbang / mirip rata-rata (${avgLoad.toFixed(1)} plan/org)`

              if (m.count === 0) {
                barColor = 'var(--muted)'
                badgeBg = 'var(--panel)'
                badgeColor = 'var(--muted)'
                statusHint = 'Belum ada plan aktif'
              } else if (ratio > 1.85) {
                barColor = 'var(--danger)'
                badgeBg = 'rgba(239, 68, 68, 0.14)'
                badgeColor = 'var(--danger)'
                statusHint = `Jauh di atas rata-rata (${avgLoad.toFixed(1)} plan/org)`
              } else if (ratio > 1.45) {
                barColor = '#f97316'
                badgeBg = 'rgba(249, 115, 22, 0.14)'
                badgeColor = '#ea580c'
                statusHint = `Di atas rata-rata (${avgLoad.toFixed(1)} plan/org)`
              } else if (ratio > 1.15) {
                barColor = '#eab308'
                badgeBg = 'rgba(234, 179, 8, 0.14)'
                badgeColor = '#ca8a04'
                statusHint = `Sedikit di atas rata-rata (${avgLoad.toFixed(1)} plan/org)`
              }

              const pct = Math.min(100, Math.round((m.count / maxCount) * 100))

              return (
                <div
                  key={m.mId}
                  onClick={() => nav(`/plans?mechanic=${encodeURIComponent(m.mId)}&status=active`)}
                  style={{
                    padding: isTvMode ? '9px 13px' : '8px 12px',
                    background: 'var(--panel-2)',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    transition: 'background 0.15s ease',
                  }}
                  title={`Klik untuk melihat ${m.count} pekerjaan aktif ${m.name} di Plan Service (${statusHint})`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>👤</span>
                      <span style={{ fontSize: 12.5, fontWeight: 750, color: 'var(--text)' }}>
                        {m.name}
                      </span>
                      {m.count === 0 && (
                        <span
                          style={{
                            fontSize: 9.5,
                            fontWeight: 800,
                            padding: '1px 5px',
                            borderRadius: 4,
                            background: 'rgba(34, 197, 94, 0.15)',
                            color: 'var(--good)',
                          }}
                        >
                          Siap Tugas (Standby)
                        </span>
                      )}
                    </div>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        padding: '1px 7px',
                        borderRadius: 10,
                        background: badgeBg,
                        color: badgeColor,
                      }}
                    >
                      {m.count} Plan Aktif
                    </span>
                  </div>

                  {/* Visual Capacity Bar */}
                  <div style={{ height: isTvMode ? 7 : 6, background: 'var(--border)', borderRadius: 3, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${m.count === 0 ? 0 : pct}%`,
                        height: '100%',
                        background: barColor,
                        borderRadius: 3,
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                </div>
              )
            })
          })()}

          {mechanicLoad.mechanics.length === 0 && (
            <div style={{ fontSize: 12, color: 'var(--muted)', padding: '24px 0', textAlign: 'center' }}>
              Tidak ada teknisi dengan servis aktif.
            </div>
          )}
        </div>
      </section>
    </div>
  )

  // --- LAYAR 3: Kesiapan Spare Part Plan Service & Drilldown Unit Pending Kritis ---
  const renderSection3 = () => {
    const partsToShow = sortedPendingParts.slice(0, isTvMode ? 6 : 25)

    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
          gap: 16,
          height: isTvMode ? '100%' : 'auto',
          flex: isTvMode ? 1 : 'none',
        }}
      >
        {/* PANEL 1: DASHBOARD KESIAPAN SPARE PART & DIAGRAM */}
        <section
          className="panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            padding: isTvMode ? '20px 22px' : '16px 18px',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
            height: '100%',
            flex: 1,
            justifyContent: 'flex-start',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 18 }}>📦</span>
              <div>
                <h3 style={{ margin: 0, fontSize: isTvMode ? 15 : 14, fontWeight: 800, color: 'var(--text)' }}>
                  Kesiapan Spare Part Plan Service
                </h3>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                  Dashboard ketersediaan material suku cadang ({sparePartPlans.length} plan aktif terfilter)
                </span>
              </div>
            </div>
            <button
              type="button"
              className="btn primary small"
              onClick={() => nav('/parts')}
              style={{ fontSize: 11, padding: '4px 10px', fontWeight: 750 }}
            >
              Buka Menu Spare Part →
            </button>
          </div>

          {/* DIAGRAM DASHBOARD KESIAPAN SPARE PART INTERAKTIF */}
          <PartsDashboardCharts
            plans={sparePartPlans}
            isCompact={true}
            onNavigate={handleNavigateToParts}
          />
        </section>

        {/* PANEL 2: REDISAIN DAFTAR UNIT PENDING KRITIS (DRILLDOWN KESIAPAN PART) */}
        <section
          className="panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            padding: isTvMode ? '20px 22px' : '16px 18px',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
            height: '100%',
            flex: 1,
            justifyContent: 'flex-start',
          }}
        >
          {/* Header Panel */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 18 }}>🛠️</span>
              <div>
                <h3 style={{ margin: 0, fontSize: isTvMode ? 15 : 14, fontWeight: 800, color: 'var(--text)' }}>
                  {partStatusFilter === 'ready'
                    ? 'Daftar Unit Part Ready (Siap Servis)'
                    : partStatusFilter === 'not-ready'
                    ? 'Daftar Unit Part Belum Siap'
                    : partStatusFilter === 'partial'
                    ? 'Daftar Unit Part Siap Sebagian'
                    : 'Daftar Unit Pending Kritis'}
                </h3>
                <span style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>
                    {filteredPendingParts.length === partStats.currentStatusTotal
                      ? `${partStatusFilter === 'ready' ? 'Rincian unit dengan material 100% siap' : 'Rincian unit dengan material belum siap / parsial'} (${partStats.currentStatusTotal} unit)`
                      : `Menampilkan ${filteredPendingParts.length} dari ${partStats.currentStatusTotal} unit`}
                  </span>
                  {(partHorizonFilter !== 'all' || partStatusFilter !== 'pending' || partSearchQuery.trim() !== '') && (
                    <button
                      type="button"
                      onClick={() => {
                        setPartHorizonFilter('all')
                        setPartStatusFilter('pending')
                        setPartSearchQuery('')
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--danger)',
                        fontSize: 10.5,
                        fontWeight: 750,
                        cursor: 'pointer',
                        padding: 0,
                        textDecoration: 'underline',
                      }}
                    >
                      ✕ Reset Filter
                    </button>
                  )}
                </span>
              </div>
            </div>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 750,
                padding: '2px 8px',
                borderRadius: 12,
                background: partStatusFilter === 'ready' ? 'rgba(34, 197, 94, 0.12)' : partStats.pending > 0 ? 'rgba(239, 68, 68, 0.12)' : 'rgba(34, 197, 94, 0.12)',
                color: partStatusFilter === 'ready' ? 'var(--good)' : partStats.pending > 0 ? 'var(--danger)' : 'var(--good)',
                border: `1px solid ${partStatusFilter === 'ready' ? 'rgba(34, 197, 94, 0.3)' : partStats.pending > 0 ? 'rgba(239, 68, 68, 0.3)' : 'rgba(34, 197, 94, 0.3)'}`,
              }}
            >
              {partStatusFilter === 'ready'
                ? `✨ ${partStats.ready} Unit Part Ready`
                : partStats.pending > 0
                ? `⚠️ ${partStats.pending} Unit Butuh Part`
                : '✨ Seluruh Part Ready'}
            </span>
          </div>

          {/* TOOLBAR FILTER & SEARCH */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--panel-2)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)' }}>
            {/* Search Input */}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <input
                  type="text"
                  placeholder="🔍 Cari unit, serial, customer, atau part number..."
                  value={partSearchQuery}
                  onChange={(e) => setPartSearchQuery(e.target.value)}
                  style={{
                    width: '100%',
                    fontSize: 11,
                    padding: '5px 8px 5px 24px',
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: 'var(--panel)',
                    color: 'var(--text)',
                  }}
                />
                <span style={{ position: 'absolute', left: 7, top: '50%', transform: 'translateY(-50%)', fontSize: 11, color: 'var(--muted)' }}>
                  🔍
                </span>
                {partSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setPartSearchQuery('')}
                    style={{
                      position: 'absolute',
                      right: 6,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'transparent',
                      border: 'none',
                      fontSize: 12,
                      cursor: 'pointer',
                      color: 'var(--muted)',
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Sort Selector */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                <span style={{ fontSize: 10, color: 'var(--muted)', fontWeight: 700 }}>Urut:</span>
                <select
                  value={partSortBy}
                  onChange={(e) => setPartSortBy(e.target.value as any)}
                  style={{
                    fontSize: 11,
                    padding: '4px 6px',
                    borderRadius: 6,
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)',
                    cursor: 'pointer',
                    fontWeight: 650,
                  }}
                >
                  <option value="urgency">⚡ Urgensi / Tanggal</option>
                  <option value="customer">🏢 Pelanggan (A-Z)</option>
                  <option value="model">🚜 Model Unit</option>
                </select>
              </div>
            </div>

            {/* Filter Pills Row */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              {/* Horizon Filter Tabs */}
              <div style={{ display: 'inline-flex', gap: 2, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn small ${partHorizonFilter === 'all' ? 'primary' : 'ghost'}`}
                  onClick={() => setPartHorizonFilter('all')}
                  style={{ fontSize: 10, padding: '2px 7px', fontWeight: 750 }}
                >
                  Semua ({partStats.currentStatusTotal})
                </button>
                <button
                  type="button"
                  className={`btn small ${partHorizonFilter === 'overdue' ? 'primary' : 'ghost'}`}
                  onClick={() => setPartHorizonFilter('overdue')}
                  style={{
                    fontSize: 10,
                    padding: '2px 7px',
                    fontWeight: 750,
                    color: partHorizonFilter === 'overdue' ? '#fff' : partStats.overdue > 0 ? 'var(--danger)' : undefined,
                  }}
                >
                  ⚡ Overdue ({partStats.overdue})
                </button>
                <button
                  type="button"
                  className={`btn small ${partHorizonFilter === 'h7' ? 'primary' : 'ghost'}`}
                  onClick={() => setPartHorizonFilter('h7')}
                  style={{
                    fontSize: 10,
                    padding: '2px 7px',
                    fontWeight: 750,
                    color: partHorizonFilter === 'h7' ? '#fff' : partStats.h7 > 0 ? 'var(--warn)' : undefined,
                  }}
                >
                  ⏰ H-7 ({partStats.h7})
                </button>
                <button
                  type="button"
                  className={`btn small ${partHorizonFilter === 'h14' ? 'primary' : 'ghost'}`}
                  onClick={() => setPartHorizonFilter('h14')}
                  style={{ fontSize: 10, padding: '2px 7px', fontWeight: 750 }}
                >
                  📅 H-14 ({partStats.h14})
                </button>
              </div>

              {/* Status filter pills */}
              <div style={{ display: 'inline-flex', gap: 3, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn small ${partStatusFilter === 'pending' ? 'primary' : 'ghost'}`}
                  onClick={() => setPartStatusFilter('pending')}
                  style={{
                    fontSize: 9.5,
                    padding: '2px 6px',
                    fontWeight: 750,
                  }}
                  title="Tampilkan seluruh unit dengan kebutuhan part belum siap atau parsial"
                >
                  ⚠️ Pending ({partStats.pending})
                </button>
                <button
                  type="button"
                  className={`btn small ${partStatusFilter === 'not-ready' ? 'primary' : 'ghost'}`}
                  onClick={() => setPartStatusFilter(partStatusFilter === 'not-ready' ? 'pending' : 'not-ready')}
                  style={{
                    fontSize: 9.5,
                    padding: '2px 6px',
                    fontWeight: 750,
                    background: partStatusFilter === 'not-ready' ? 'var(--danger)' : undefined,
                    color: partStatusFilter === 'not-ready' ? '#fff' : 'var(--danger)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                  }}
                  title="Filter hanya unit dengan status part Belum Siap (0%)"
                >
                  🔴 Belum Siap ({partStats.notReady})
                </button>
                <button
                  type="button"
                  className={`btn small ${partStatusFilter === 'partial' ? 'primary' : 'ghost'}`}
                  onClick={() => setPartStatusFilter(partStatusFilter === 'partial' ? 'pending' : 'partial')}
                  style={{
                    fontSize: 9.5,
                    padding: '2px 6px',
                    fontWeight: 750,
                    background: partStatusFilter === 'partial' ? '#f59e0b' : undefined,
                    color: partStatusFilter === 'partial' ? '#fff' : '#d97706',
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                  }}
                  title="Filter hanya unit dengan status part Sebagian (Parsial)"
                >
                  🟡 Parsial ({partStats.partial})
                </button>
                <button
                  type="button"
                  className={`btn small ${partStatusFilter === 'ready' ? 'primary' : 'ghost'}`}
                  onClick={() => setPartStatusFilter(partStatusFilter === 'ready' ? 'pending' : 'ready')}
                  style={{
                    fontSize: 9.5,
                    padding: '2px 6px',
                    fontWeight: 750,
                    background: partStatusFilter === 'ready' ? '#10b981' : undefined,
                    color: partStatusFilter === 'ready' ? '#fff' : '#10b981',
                    border: '1px solid rgba(16, 185, 129, 0.35)',
                  }}
                  title="Filter unit dengan status part 100% Ready (Siap Servis)"
                >
                  🟢 Ready ({partStats.ready})
                </button>
              </div>
            </div>
          </div>

          {/* LIST UNIT PENDING KRITIS DETAIL DRILLDOWN */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              flex: 1,
              maxHeight: isTvMode ? 'none' : '520px',
              overflowY: 'auto',
              paddingRight: 4,
            }}
          >
            {partsToShow.map((p) => {
              const u = p.unit
              const cName = p.customerDisplayName
              const d = p.effectiveDate
              const days = diffDays(today, d)
              const isOverdue = days < 0

              const isReady = p.readinessKey === 'ready'
              const isPartial = p.readinessKey === 'partial'

              let statusBadgeText = ''
              let statusBorderColor = isReady ? '#10b981' : 'var(--accent)'
              let statusTextColor = 'var(--text)'

              if (isOverdue) {
                statusBadgeText = `⚡ Overdue ${Math.abs(days)}h`
                statusBorderColor = 'var(--danger)'
                statusTextColor = 'var(--danger)'
              } else if (days === 0) {
                statusBadgeText = '🔔 Hari Ini'
                statusBorderColor = 'var(--danger)'
                statusTextColor = 'var(--danger)'
              } else if (days <= 7) {
                statusBadgeText = `⏰ H-${days}`
                statusBorderColor = 'var(--warn)'
                statusTextColor = 'var(--warn)'
              } else if (days <= 14) {
                statusBadgeText = `📅 H-${days}`
                statusBorderColor = isReady ? '#10b981' : 'var(--accent)'
                statusTextColor = 'var(--accent)'
              } else {
                statusBadgeText = `📆 H-${days}`
                statusBorderColor = isReady ? '#10b981' : 'var(--border)'
                statusTextColor = 'var(--muted)'
              }

              return (
                <div
                  key={p.plan.id}
                  style={{
                    background: 'var(--panel-2)',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    borderLeft: `4px solid ${statusBorderColor}`,
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    transition: 'all 0.15s ease',
                  }}
                >
                  {/* Top Line: Unit Model, Job, Status, Urgency */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 2 }}>
                        <strong style={{ fontSize: 13, color: 'var(--text)' }}>
                          🚜 {u ? `${u.model} · ${u.serial}` : p.plan.unitId}
                        </strong>
                        <span
                          style={{
                            fontSize: 10,
                            padding: '1px 6px',
                            borderRadius: 4,
                            background: 'rgba(37, 99, 235, 0.1)',
                            color: 'var(--accent)',
                            fontWeight: 750,
                          }}
                        >
                          {p.plan.job || p.plan.serviceType || 'PS'}
                        </span>
                        <span
                          style={{
                            fontSize: 9.5,
                            fontWeight: 800,
                            padding: '1px 6px',
                            borderRadius: 4,
                            background: isReady
                              ? 'rgba(16, 185, 129, 0.14)'
                              : isPartial
                              ? 'rgba(245, 158, 11, 0.15)'
                              : 'rgba(239, 68, 68, 0.12)',
                            color: isReady ? '#10b981' : isPartial ? '#d97706' : 'var(--danger)',
                          }}
                        >
                          {isReady ? '🟢 Ready (100% Siap)' : isPartial ? '🟡 Parsial (Sebagian Siap)' : '🔴 Belum Siap (0% Ready)'}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                        🏢 <strong>{cName}</strong> · 📍 {p.zone || u?.areaZone || u?.location || 'Site Pelanggan'}
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <span
                        style={{
                          fontSize: 11,
                          color: statusTextColor,
                          fontWeight: 800,
                          display: 'block',
                        }}
                      >
                        {statusBadgeText}
                      </span>
                      <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                        Target: {fmt(d)}
                      </span>
                    </div>
                  </div>

                  {/* Material / Parts Needed Breakdown Box */}
                  <div
                    style={{
                      background: 'var(--panel)',
                      borderRadius: 6,
                      padding: '6px 8px',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10, color: 'var(--muted)', fontWeight: 700 }}>
                      <span>Kebutuhan Material Part ({p.parts.length} SKU · {p.totalQty} Pcs):</span>
                      <span style={{ fontSize: 9.5 }}>
                        {p.parts.filter((pt) => (pt.support || '').toUpperCase().includes('BP') || (pt.support || '').toUpperCase().includes('BINA')).length} Support BP · {p.parts.filter((pt) => (pt.support || '').toUpperCase().includes('CUST') || (pt.support || '').toUpperCase().includes('PELANGGAN')).length} Support Cust
                      </span>
                    </div>

                    {/* Part list chips */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {p.parts.slice(0, 3).map((pt, idx) => {
                        const isCust = (pt.support || '').toUpperCase().includes('CUST') || (pt.support || '').toUpperCase().includes('PELANGGAN')
                        return (
                          <div
                            key={`${pt.material}-${idx}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              fontSize: 10.5,
                              padding: '2px 4px',
                              background: 'var(--panel-2)',
                              borderRadius: 4,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flex: 1 }}>
                              <span style={{ fontFamily: 'monospace', fontWeight: 800, color: 'var(--text)' }}>
                                {pt.material}
                              </span>
                              <span style={{ color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {pt.description}
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                              <span style={{ fontWeight: 800, color: 'var(--text)' }}>
                                {pt.qty} {pt.uom || 'PC'}
                              </span>
                              <span
                                style={{
                                  fontSize: 9,
                                  fontWeight: 800,
                                  padding: '0 4px',
                                  borderRadius: 3,
                                  background: isCust ? 'rgba(168, 85, 247, 0.15)' : 'rgba(37, 99, 235, 0.12)',
                                  color: isCust ? '#9333ea' : 'var(--accent)',
                                }}
                              >
                                {isCust ? 'Cust' : 'BP'}
                              </span>
                            </div>
                          </div>
                        )
                      })}
                      {p.parts.length > 3 && (
                        <span style={{ fontSize: 9.5, color: 'var(--muted)', fontStyle: 'italic', paddingLeft: 4 }}>
                          + {p.parts.length - 3} material suku cadang lainnya...
                        </span>
                      )}
                      {p.parts.length === 0 && (
                        <span style={{ fontSize: 10, color: 'var(--muted)', fontStyle: 'italic', padding: '2px 4px' }}>
                          Belum ada item matrix parts terasosiasi
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions footer */}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, paddingTop: 2 }}>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => nav(`/plans?unit=${encodeURIComponent(u?.serial || p.plan.unitId)}`)}
                      style={{ fontSize: 10.5, padding: '2px 8px' }}
                    >
                      Buka Plan Jadwal ↗
                    </button>
                    <button
                      type="button"
                      className="btn primary small"
                      onClick={() => {
                        const custParam = cName ? `&customer=${encodeURIComponent(cName)}` : ''
                        nav(`/parts?readiness=${p.readinessKey}${custParam}`)
                      }}
                      style={{ fontSize: 10.5, padding: '2px 10px', fontWeight: 750 }}
                    >
                      Periksa di Spare Part →
                    </button>
                  </div>
                </div>
              )
            })}

            {partsToShow.length === 0 && (
              partStats.currentStatusTotal > 0 ? (
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text)',
                    padding: '28px 16px',
                    textAlign: 'center',
                    background: 'var(--panel-2)',
                    borderRadius: 8,
                    border: '1px dashed var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <span style={{ fontSize: 24 }}>🔍</span>
                  <strong style={{ color: 'var(--text)' }}>
                    {partStatusFilter === 'ready'
                      ? 'Tidak ada unit dengan part Ready pada filter horizon / pencarian ini'
                      : 'Tidak ada unit pending yang cocok dengan filter saat ini'}
                  </strong>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {partStatusFilter === 'ready'
                      ? `Terdapat total ${partStats.ready} unit ready di periode ini dengan rentang waktu / kata kunci lain.`
                      : `Terdapat ${partStats.currentStatusTotal} unit di periode ini dengan kriteria filter lain.`}
                  </span>
                  <button
                    type="button"
                    className="btn primary small"
                    onClick={() => {
                      setPartHorizonFilter('all')
                      setPartStatusFilter('pending')
                      setPartSearchQuery('')
                    }}
                    style={{ fontSize: 11, padding: '5px 14px', marginTop: 4, fontWeight: 750 }}
                  >
                    Reset Filter (Tampilkan Semua Pending: {partStats.pending} Unit) ➔
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--good)',
                    padding: '32px 16px',
                    textAlign: 'center',
                    background: 'rgba(34, 197, 94, 0.05)',
                    borderRadius: 8,
                    border: '1px dashed rgba(34, 197, 94, 0.25)',
                  }}
                >
                  🎉 Seluruh kebutuhan suku cadang untuk periode terfilter telah READY (100% Siap)!
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                    Tidak ada unit yang terhambat ketersediaan material suku cadang.
                  </div>
                </div>
              )
            )}
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="dash" style={{ minHeight: '100%', height: 'auto', paddingBottom: 40 }}>
      {/* TOPBAR & CONTROL PANEL */}
      <header
        className="topbar"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 100,
          background: 'var(--panel)',
          borderBottom: '1px solid var(--border)',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.06)',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 32,
              height: 32,
              borderRadius: 8,
              background: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <IconGrid size={18} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
              Dashboard Interaktif
              <span
                style={{
                  fontSize: 11,
                  padding: '2px 8px',
                  borderRadius: 12,
                  background: 'rgba(37, 99, 235, 0.1)',
                  color: 'var(--accent)',
                  fontWeight: 750,
                }}
              >
                V2 Live
              </span>
            </h1>
            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              Monitoring operasional terintegrasi &amp; peta rute kerja
            </span>
          </div>
        </div>

        {/* Timeframe & Mode Selector Toolbar (Fixed Layout, No Shift) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginLeft: 'auto' }}>
          {isSuperAdmin && (
            <select
              className="input small"
              value={selectedBranchFilter}
              onChange={(e) => setSelectedBranchFilter(e.target.value)}
              style={{ fontWeight: 700, minWidth: 150, height: 32 }}
            >
              <option value="ALL">🌐 Semua Cabang ({db.units.length} Unit)</option>
              {KNOWN_BRANCHES.filter((b) => b.code !== 'HO').map((b) => {
                const matchSum = suSummaries.find((s) => s.branchCode === b.code)
                const countTxt = matchSum ? ` (${matchSum.totalUnits}u)` : ''
                return (
                  <option key={b.code} value={b.code}>
                    {b.code} - {b.name}{countTxt}
                  </option>
                )
              })}
            </select>
          )}

          {/* Timeframe Filter Buttons (Anchored position) */}
          <div
            style={{
              display: 'flex',
              background: 'var(--panel-2)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: 2,
              gap: 2,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              className={`btn small ${timeframe === 'month' ? 'primary' : 'ghost'}`}
              onClick={() => setTimeframe('month')}
              style={{ padding: '4px 10px', fontSize: 12, height: 28 }}
            >
              📅 Bulan
            </button>
            <button
              type="button"
              className={`btn small ${timeframe === 'year' ? 'primary' : 'ghost'}`}
              onClick={() => setTimeframe('year')}
              style={{ padding: '4px 10px', fontSize: 12, height: 28 }}
            >
              📆 Tahun
            </button>
            <button
              type="button"
              className={`btn small ${timeframe === 'all' ? 'primary' : 'ghost'}`}
              onClick={() => setTimeframe('all')}
              style={{ padding: '4px 10px', fontSize: 12, height: 28 }}
            >
              🌐 Semua
            </button>
          </div>

          {/* Dedicated Fixed Container for Sub-selectors (Fixed 225px to avoid any layout shift) */}
          <div
            style={{
              width: 225,
              minWidth: 225,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-start',
              gap: 5,
              flexShrink: 0,
            }}
          >
            {timeframe === 'month' && (
              <>
                <select
                  className="input small"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  style={{ fontWeight: 700, height: 32, padding: '2px 8px', flex: 1.25, minWidth: 110 }}
                >
                  {MONTH_NAMES_ID.map((name, idx) => (
                    <option key={name} value={idx}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  className="input small"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  style={{ fontWeight: 700, height: 32, padding: '2px 8px', flex: 0.75, minWidth: 80 }}
                >
                  {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </>
            )}

            {timeframe === 'year' && (
              <>
                <select
                  className="input small"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  style={{ fontWeight: 700, height: 32, padding: '2px 8px', minWidth: 100 }}
                >
                  {[currentYear - 2, currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                    <option key={yr} value={yr}>
                      Tahun {yr}
                    </option>
                  ))}
                </select>
                <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
                  (12 Bulan Kumulatif)
                </span>
              </>
            )}

            {timeframe === 'all' && (
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--muted)',
                  fontWeight: 650,
                  padding: '4px 8px',
                  borderRadius: 6,
                  background: 'var(--panel-2)',
                  border: '1px dashed var(--border)',
                  whiteSpace: 'nowrap',
                }}
              >
                Seluruh Data Operasional
              </span>
            )}
          </div>

          <div style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 2px', flexShrink: 0 }} />

          {/* TOMBOL TOGGLE MODE PRESENTASI / TV */}
          <button
            type="button"
            className="btn small has-tip"
            data-tip="Mode Presentasi Kiosk Layar Penuh per Section (Laptop & Smart TV 42&quot;)"
            onClick={() => {
              setIsTvMode(true)
              setCurrentSlide(0)
            }}
            style={{
              fontSize: 11.5,
              height: 32,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              flexShrink: 0,
              background: 'linear-gradient(135deg, #1e40af, #2563eb)',
              borderColor: '#3b82f6',
              color: '#ffffff',
              fontWeight: 750,
              boxShadow: '0 2px 6px rgba(37, 99, 235, 0.35)',
            }}
          >
            <span>🖥️ Mode TV / Presentasi</span>
          </button>

          {onSwitchToClassic && (
            <button
              type="button"
              className="btn ghost small has-tip"
              data-tip="Beralih ke tampilan dashboard awal (klasik)"
              onClick={onSwitchToClassic}
              style={{ fontSize: 11.5, height: 32, display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0 }}
            >
              <span>📋 Mode Klasik</span>
            </button>
          )}
        </div>
      </header>

      <div className="content" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {renderSection1()}
        {renderSection2()}
        {renderSection3()}
      </div>

      {/* TV / PRESENTATION FULLSCREEN OVERLAY (100vh SNAP PER SECTION) */}
      {isTvMode && (
        <div
          ref={tvContainerRef}
          className="tv-presentation-overlay"
          onScroll={handleTvScroll}
        >
          {/* FLOATING TOP CONTROL BAR */}
          <div className="tv-floating-bar">
            {/* Left: Indicator of current slide */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 18 }}>{TV_SLIDES[currentSlide]?.icon || '🖥️'}</span>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 13.5, color: 'var(--text)', fontWeight: 800 }}>
                    {TV_SLIDES[currentSlide]?.title}
                  </strong>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 800,
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: 'var(--accent-soft)',
                      color: 'var(--accent)',
                      border: '1px solid var(--accent-border)',
                    }}
                  >
                    Layar {currentSlide + 1} / {TV_SLIDES.length}
                  </span>
                  {isSuperAdmin && (
                    <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 650 }}>
                      • {selectedBranchFilter === 'ALL' ? 'Semua Cabang' : KNOWN_BRANCHES.find(b => b.code === selectedBranchFilter)?.name || selectedBranchFilter}
                    </span>
                  )}
                </div>
                <span style={{ fontSize: 11, color: 'var(--muted)', display: 'block' }}>
                  {TV_SLIDES[currentSlide]?.subtitle}
                </span>
              </div>
            </div>

            {/* Center: Live Timeframe & Period Selector in TV Mode */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: 'var(--panel)',
                padding: '3px 8px',
                borderRadius: 'var(--radius-md, 8px)',
                border: '1px solid var(--border)',
              }}
            >
              {/* Bulan / Tahun / Semua pill */}
              <div
                style={{
                  display: 'flex',
                  background: 'var(--panel-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: 2,
                  gap: 2,
                }}
              >
                <button
                  type="button"
                  className={`btn small ${timeframe === 'month' ? 'primary' : 'ghost'}`}
                  onClick={() => setTimeframe('month')}
                  style={{ padding: '3px 8px', fontSize: 11, height: 26, fontWeight: timeframe === 'month' ? 800 : 650 }}
                >
                  📅 Bulan
                </button>
                <button
                  type="button"
                  className={`btn small ${timeframe === 'year' ? 'primary' : 'ghost'}`}
                  onClick={() => setTimeframe('year')}
                  style={{ padding: '3px 8px', fontSize: 11, height: 26, fontWeight: timeframe === 'year' ? 800 : 650 }}
                >
                  📆 Tahun
                </button>
                <button
                  type="button"
                  className={`btn small ${timeframe === 'all' ? 'primary' : 'ghost'}`}
                  onClick={() => setTimeframe('all')}
                  style={{ padding: '3px 8px', fontSize: 11, height: 26, fontWeight: timeframe === 'all' ? 800 : 650 }}
                >
                  🌐 Semua
                </button>
              </div>

              {/* Sub-selector: Month & Year dropdowns */}
              {timeframe === 'month' && (
                <div style={{ display: 'flex', gap: 4 }}>
                  <select
                    className="input small"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    style={{ fontWeight: 700, height: 26, padding: '1px 6px', fontSize: 11, minWidth: 95 }}
                  >
                    {MONTH_NAMES_ID.map((name, idx) => (
                      <option key={name} value={idx}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="input small"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    style={{ fontWeight: 700, height: 26, padding: '1px 6px', fontSize: 11, minWidth: 70 }}
                  >
                    {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {timeframe === 'year' && (
                <select
                  className="input small"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  style={{ fontWeight: 700, height: 26, padding: '1px 6px', fontSize: 11, minWidth: 95 }}
                >
                  {[currentYear - 2, currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                    <option key={yr} value={yr}>
                      Tahun {yr}
                    </option>
                  ))}
                </select>
              )}

              {/* Super admin branch selector */}
              {isSuperAdmin && (
                <select
                  className="input small"
                  value={selectedBranchFilter}
                  onChange={(e) => setSelectedBranchFilter(e.target.value)}
                  style={{
                    fontWeight: 700,
                    height: 26,
                    padding: '1px 6px',
                    fontSize: 11,
                    minWidth: 110,
                    border: '1px solid var(--accent-border)',
                  }}
                >
                  <option value="ALL">🏢 Semua Cabang</option>
                  {KNOWN_BRANCHES.map((b) => (
                    <option key={b.code} value={b.code}>
                      📍 {b.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Right: Controls (Shortcuts info, Prev/Next, Auto-Play, Fullscreen, Exit) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {/* Keyboard shortcuts helper pill */}
              <div
                className="tv-shortcuts-pill"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: 'var(--muted)',
                  padding: '4px 10px',
                  background: 'var(--panel-2)',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                }}
              >
                <span>Navigasi:</span>
                <kbd style={{ padding: '1px 5px', borderRadius: 4, background: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 10, fontWeight: 700 }}>↓/↑</kbd>
                <kbd style={{ padding: '1px 5px', borderRadius: 4, background: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 10, fontWeight: 700 }}>Space</kbd>
                <kbd style={{ padding: '1px 5px', borderRadius: 4, background: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 10, fontWeight: 700 }}>F</kbd>
                <kbd style={{ padding: '1px 5px', borderRadius: 4, background: 'var(--panel)', border: '1px solid var(--border-strong)', fontSize: 10, fontWeight: 700 }}>Esc</kbd>
              </div>

              {/* Prev / Next buttons */}
              <div style={{ display: 'flex', gap: 3, background: 'var(--panel-2)', padding: 2, borderRadius: 8, border: '1px solid var(--border)' }}>
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={currentSlide === 0}
                  onClick={() => scrollToSlide(currentSlide - 1)}
                  title="Layar Sebelumnya (↑ atau PageUp)"
                  style={{ padding: '3px 8px', fontSize: 11.5, opacity: currentSlide === 0 ? 0.35 : 1 }}
                >
                  ▲ Prev
                </button>
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={currentSlide === TV_SLIDES.length - 1}
                  onClick={() => scrollToSlide(currentSlide + 1)}
                  title="Layar Berikutnya (↓ atau PageDown atau Space)"
                  style={{ padding: '3px 8px', fontSize: 11.5, opacity: currentSlide === TV_SLIDES.length - 1 ? 0.35 : 1 }}
                >
                  ▼ Next
                </button>
              </div>

              {/* Auto-play toggle (30s) */}
              <button
                type="button"
                className={`btn small ${isAutoPlay ? 'primary' : 'ghost'}`}
                onClick={() => setIsAutoPlay(!isAutoPlay)}
                title="Auto-slide per 30 detik untuk kiosk / TV monitoring"
                style={{ fontSize: 11.5, height: 30, display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <span>{isAutoPlay ? '⏸ Auto (30s)' : '▶ Auto-Slide'}</span>
              </button>

              {/* Fullscreen toggle */}
              <button
                type="button"
                className="btn ghost small"
                onClick={toggleFullscreen}
                title="Layar Penuh (F)"
                style={{ fontSize: 11.5, height: 30 }}
              >
                <span>{isFullscreen ? '⊡ Keluar Fullscreen' : '⛶ Fullscreen'}</span>
              </button>

              {/* Exit Presentation */}
              <button
                type="button"
                className="btn danger small"
                onClick={() => {
                  setIsTvMode(false);
                  if (document.fullscreenElement) {
                    document.exitFullscreen?.().catch(() => {});
                  }
                }}
                title="Keluar Mode TV (Esc)"
                style={{ fontSize: 11.5, height: 30, fontWeight: 750 }}
              >
                <span>✕ Keluar Mode TV</span>
              </button>
            </div>
          </div>

          {/* FLOATING SIDE NAV DOTS */}
          <div className="tv-side-nav">
            {TV_SLIDES.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                className={`tv-dot ${currentSlide === idx ? 'active' : ''} has-tip`}
                data-tip={`${slide.badge}: ${slide.title}`}
                onClick={() => scrollToSlide(idx)}
                aria-label={slide.title}
              />
            ))}
          </div>

          {/* 3 TV SLIDES (100vh SNAP) */}
          <div ref={slideRefs[0]} className="tv-slide" id="tv-slide-0">
            {renderSection1()}
          </div>
          <div ref={slideRefs[1]} className="tv-slide" id="tv-slide-1">
            {renderSection2()}
          </div>
          <div ref={slideRefs[2]} className="tv-slide" id="tv-slide-2">
            {renderSection3()}
          </div>
        </div>
      )}

        {/* ALERT & NOTIFICATION MODAL */}
        {reminderModalTab && (
          <ReminderModal
            initialCategory={reminderModalTab}
            onClose={() => setReminderModalTab(null)}
          />
        )}
    </div>
  )
}
