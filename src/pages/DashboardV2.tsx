import { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { getSUBranchSummaries, refreshSUAggregatedData } from '../db'
import { KNOWN_BRANCHES } from '../supabase'
import { useApp } from '../useApp'
import { serviceStats, effDate, cleanModel } from '../rules'
import { fmt, todayISO, diffDays, MONTHS, MONTH_NAMES_ID, parseISO, addMonths } from '../dates'
import { customerName, mechanicName, getPlanMechanicIds, isMechanic } from '../selectors'
import { safeGetItem, safeSetItem } from '../utils/storage'
import { getPlanOnTimeStatus } from '../utils/planOnTimeStatus'
import { copyText } from '../notify'
import {
  IconWrench,
  IconChart,
  IconCal,
  IconNote,
  IconGrid,
  IconCheckCircle,
  IconAlertCircle,
  IconClock,
} from '../ui/Icons'
import { getReminders } from '../reminders'
import { ReminderModal, type ReminderTab } from '../ui/ReminderModal'
import { PlanServiceModal } from './PlansModal'
import { PartsDashboardCharts } from '../ui/PartsDashboardCharts'
import { PaginationBar } from '../ui/PaginationBar'
import { getPlansWithCalculatedParts } from '../partsCalc'
import type { ServicePlan } from '../types'
import { useIsMobile } from '../utils/useIsMobile'

type TimeframeType = 'month' | 'year' | 'all'
type AlertBoardTab = 'overdue' | 'upcoming_7d' | 'upcoming_30d' | 'end_warranty' | 'today'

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

export default function DashboardV2() {
  const { db } = useApp()
  const nav = useNavigate()
  const isMobile = useIsMobile(768)
  const { isSuperAdmin, currentBranch } = useAuth()
  const isAllBranchesView = isSuperAdmin || currentBranch === 'HO'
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
  const [alertEditPlan, setAlertEditPlan] = useState<ServicePlan | null>(null)
  const [partViewMode, setPartViewMode] = useState<'units' | 'skus'>('skus')
  const [chartReadinessFilter, setChartReadinessFilter] = useState<string[]>([])
  const [chartCustomerFilter, setChartCustomerFilter] = useState<string[]>([])
  const [chartPeriodFilter, setChartPeriodFilter] = useState<string[]>([])
  const [chartJobFilter, setChartJobFilter] = useState<string[]>([])
  const [performanceViewMode, setPerformanceViewMode] = useState<'default' | 'ontime'>('ontime')
  const [copiedSku, setCopiedSku] = useState<string | null>(null)
  const [copiedAll, setCopiedAll] = useState(false)
  const [skuSortKey, setSkuSortKey] = useState<'pn' | 'qty'>('pn')
  const [skuPage, setSkuPage] = useState<number>(1)
  const [skuPageSize, setSkuPageSize] = useState<number | 'all'>(25)
  const [unitPage, setUnitPage] = useState<number>(1)
  const [unitPageSize, setUnitPageSize] = useState<number | 'all'>(3)

  // Reset pagination ke halaman 1 setiap kali filter berubah
  useEffect(() => {
    setSkuPage(1)
    setUnitPage(1)
  }, [chartReadinessFilter, chartCustomerFilter, chartPeriodFilter, chartJobFilter, timeframe, selectedYear, selectedMonth])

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

  /* Daftar alert (Plan Service Terdekat) — dihitung berapa item yang benar-benar muat
     supaya tidak ada baris terpotong di mode TV. */
  const alertListRef = useRef<HTMLDivElement | null>(null)
  const [tvAlertFit, setTvAlertFit] = useState<number | null>(null)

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
    if (isAllBranchesView) {
      refreshSUAggregatedData().catch(() => {})
    }
  }, [isAllBranchesView])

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
    if (!isAllBranchesView || selectedBranchFilter === 'ALL') return db
    const code = selectedBranchFilter.toUpperCase()
    return {
      ...db,
      units: db.units.filter((u) => (u.branch || '').toUpperCase() === code),
      servicePlans: db.servicePlans.filter((p) => (p.branch || '').toUpperCase() === code),
      customers: db.customers.filter((c) => !c.branch || (c.branch || '').toUpperCase() === code),
      mechanics: db.mechanics.filter((m) => !m.branch || (m.branch || '').toUpperCase() === code),
    }
  }, [db, isAllBranchesView, selectedBranchFilter])

  const reminders = useMemo(() => getReminders(activeDb, today), [activeDb, today])

  // Filter Urgent: plan yang masuk Pusat Alert (overdue + H-7 + H-30 + End Warranty)
  const urgentPlanIds = useMemo(() => {
    const ids = new Set<string>()
    for (const it of reminders.overdue) ids.add(it.plan.id)
    for (const it of reminders.upcoming7d) ids.add(it.plan.id)
    for (const it of reminders.upcoming30d) ids.add(it.plan.id)
    for (const it of reminders.endWarrantyAlerts) {
      for (const p of it.openPlans) ids.add(p.id)
      for (const p of it.exceededPlans ?? []) ids.add(p.id)
    }
    return ids
  }, [reminders])

  /* Hitung jumlah item daftar alert yang muat di mode TV (tinggi area / tinggi baris),
     supaya tidak ada baris terpotong separuh di bagian bawah. */
  useLayoutEffect(() => {
    if (!isTvMode) {
      setTvAlertFit(null)
      return
    }
    const el = alertListRef.current
    if (!el) return
    const measure = () => {
      const items = el.children
      if (items.length === 0) return
      let maxH = 0
      for (let i = 0; i < Math.min(items.length, 4); i++) {
        const h = (items[i] as HTMLElement).getBoundingClientRect().height
        if (h > maxH) maxH = h
      }
      if (maxH <= 0) return
      const gap = 6
      const avail = el.clientHeight
      if (avail <= 0) return
      const n = Math.max(1, Math.floor((avail + gap) / (maxH + gap)))
      setTvAlertFit((prev) => (prev === n ? prev : n))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [isTvMode, alertTab, reminders])

  /* Batas item daftar alert: 6 di mode normal, dinamis mengikuti ruang di mode TV. */
  const alertLimit = isTvMode ? (tvAlertFit ?? 16) : 6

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
      // FIX: kategori saling eksklusif & menjumlah tepat ke total.
      // Sebelumnya in-progress dikecualikan dari overdue/terjadwal (stats) tapi total
      // tidak ikut mengecualikan sehingga angka tidak pernah balance saat ada in-progress.
      const allPlans = activeDb.servicePlans
      const total = allPlans.length
      const done = allPlans.filter((p) => p.status === 'done').length
      const inProgress = allPlans.filter((p) => p.status === 'in-progress').length
      const overdue = allPlans.filter((p) => p.status !== 'done' && p.status !== 'in-progress' && effDate(activeDb, p, today) < today).length
      const terjadwal = allPlans.filter((p) => p.status !== 'done' && p.status !== 'in-progress' && effDate(activeDb, p, today) >= today).length
      const kesehatanScore = total > 0 ? Math.round(((total - overdue) / total) * 100) : 100
      const coverage = done + overdue > 0 ? Math.round((done / (done + overdue)) * 100) : done > 0 ? 100 : 0
      return {
        total,
        done,
        inProgress,
        overdue,
        terjadwal,
        coverage,
        kesehatanScore,
        totalRate: total > 0 ? Math.round((done / total) * 100) : 0,
      }
    }

    const total = timeframePlans.length
    const done = timeframePlans.filter((p) => p.status === 'done').length
    const inProgress = timeframePlans.filter((p) => p.status === 'in-progress').length
    const overdue = timeframePlans.filter((p) => p.status !== 'done' && effDate(activeDb, p, today) < today).length
    const terjadwal = timeframePlans.filter((p) => p.status !== 'done' && effDate(activeDb, p, today) >= today).length
    // Service Coverage = done / (done + overdue) (konsisten dengan standar rumus ServiceOps)
    const coverage = done + overdue > 0 ? Math.round((done / (done + overdue)) * 100) : done > 0 ? 100 : 0
    // Kesehatan Servis = tingkat kepatuhan jadwal unit (proporsi jadwal yang on-time / tidak overdue)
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

    ;(timeframePlans || []).forEach((p) => {
      const jobKey = (p.serviceType || p.job || 'PS1').trim().toUpperCase()
      if (!counts[jobKey]) counts[jobKey] = { total: 0, done: 0 }
      counts[jobKey].total += 1
      if (p.status === 'done') counts[jobKey].done += 1
    })

    return counts
  }, [timeframePlans])

    // ON-TIME VS ACTUAL EXECUTION STATS (Plan vs Aktual Ketepatan Waktu)
  const onTimeStats = useMemo(() => {
    const execMap = new Map<string, string>()
    ;(activeDb.serviceExecutions || []).forEach((e) => {
      if (e.servicePlanId && e.actualEndDate) {
        execMap.set(e.servicePlanId, e.actualEndDate.slice(0, 10))
      }
    })

    const unitMap = new Map<string, any>()
    ;(activeDb.units || []).forEach((u) => {
      unitMap.set(u.id, u)
    })

    const allInScope = timeframePlans || []
    const totalPlans = allInScope.length
    const donePlans = allInScope.filter((p) => p.status === 'done')
    const totalDone = donePlans.length

    let onTimeCount = 0
    let lateCount = 0
    let doneLateCount = 0
    let overdueCount = 0
    let totalDelayDays = 0
    let pendingCount = 0

    const jobBreakdown: Record<string, { totalDone: number; onTime: number; late: number }> = {
      FGC: { totalDone: 0, onTime: 0, late: 0 },
      PS1: { totalDone: 0, onTime: 0, late: 0 },
      PS2: { totalDone: 0, onTime: 0, late: 0 },
      PS3: { totalDone: 0, onTime: 0, late: 0 },
    }

    allInScope.forEach((p) => {
      const u = p.unitId ? unitMap.get(p.unitId) : undefined
      const jobKey = (p.serviceType || p.job || 'PS1').trim().toUpperCase()

      // Prioritaskan tanggal target yang dijadwalkan pada plan
      let baselinePlanDate = (p.plannedDate || p.baseDate || '').slice(0, 10)

      if (!jobBreakdown[jobKey]) {
        jobBreakdown[jobKey] = { totalDone: 0, onTime: 0, late: 0 }
      }

      if (p.status === 'done') {
        jobBreakdown[jobKey].totalDone += 1
        const actualEnd = (p.completionDate || execMap.get(p.id) || p.plannedDate || '').slice(0, 10)
        let isLate = false
        let diffDays = 0
        if (actualEnd && baselinePlanDate) {
          const pDateObj = new Date(baselinePlanDate)
          const aDateObj = new Date(actualEnd)
          const diffMs = aDateObj.getTime() - pDateObj.getTime()
          diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24))
          if (diffDays > 7) {
            isLate = true
          }
        }

        if (isLate) {
          lateCount += 1
          doneLateCount += 1
          jobBreakdown[jobKey].late += 1
          totalDelayDays += Math.max(1, diffDays)
        } else {
          onTimeCount += 1
          jobBreakdown[jobKey].onTime += 1
        }
      } else {
        // Belum selesai: evaluasi apakah tanggal plan sudah lewat dari hari ini
        const pEff = effDate(activeDb, p, today)
        if (pEff < today) {
          // Lewat dari hari ini / bulan lalu -> Terlambat / Gagal SLA
          lateCount += 1
          overdueCount += 1
          jobBreakdown[jobKey].late += 1
          const pDateObj = new Date(baselinePlanDate || pEff)
          const tDateObj = new Date(today)
          const diffMs = tDateObj.getTime() - pDateObj.getTime()
          const diffDays = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)))
          totalDelayDays += diffDays
        } else {
          pendingCount += 1
        }
      }
    })

    // Rasio ketepatan waktu terhadap Total Plan yang sudah jatuh tempo / dievaluasi (SLA Due Date Fulfillment)
    // Plan di masa depan (pendingCount) tidak dimasukkan ke pembagi agar tidak mendistorsi performa
    const evaluatedPlansCount = onTimeCount + lateCount
    const evaluatedRate = totalPlans > 0 ? Math.round((evaluatedPlansCount / totalPlans) * 100) : 0
    const onTimeRate = evaluatedPlansCount > 0 ? Math.round((onTimeCount / evaluatedPlansCount) * 100) : 0
    const lateRate = evaluatedPlansCount > 0 ? Math.round((lateCount / evaluatedPlansCount) * 100) : 0
    const pendingRate = totalPlans > 0 ? Math.round((pendingCount / totalPlans) * 100) : 0
    const avgDelayDays = lateCount > 0 ? (totalDelayDays / lateCount).toFixed(1) : '0'

    return {
      totalPlans,
      evaluatedPlansCount,
      evaluatedRate,
      totalDone,
      onTimeCount,
      lateCount,
      doneLateCount,
      overdueCount,
      pendingCount,
      onTimeRate,
      lateRate,
      pendingRate,
      avgDelayDays,
      jobBreakdown,
    }
  }, [timeframePlans, activeDb, today])

  // PIPELINE STATUS DISTRIBUTION (Funnel Servis) - fokus kesiapan spare part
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

    const isPartPending = (p: { partReady?: boolean; partStatus?: string }) =>
      p.partReady === false || p.partStatus === 'not-ready' || p.partStatus === 'partial'
    const activePlans = timeframePlans.filter((p) => p.status !== 'done')
    const activeTotal = activePlans.length
    const activeOverdue = activePlans.filter((p) => effDate(activeDb, p, today) < today).length
    const activePlanned = activeTotal - activeOverdue
    const activeReady = activePlans.filter((p) => !isPartPending(p)).length
    const activePartPending = activeTotal - activeReady
    const activeReadyPct = activeTotal > 0 ? Math.round((activeReady / activeTotal) * 100) : 0
    const activePartPendingPct = activeTotal > 0 ? Math.round((activePartPending / activeTotal) * 100) : 0
    const activePlannedPct = activeTotal > 0 ? Math.round((activePlanned / activeTotal) * 100) : 0
    const activeOverduePct = activeTotal > 0 ? Math.round((activeOverdue / activeTotal) * 100) : 0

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
      activeTotal,
      activeOverdue,
      activeOverduePct,
      activePlanned,
      activePlannedPct,
      activeReady,
      activeReadyPct,
      activePartPending,
      activePartPendingPct,
    }
  }, [timeframePlans, activeDb, today])

  const monthlyTrend = useMemo(() => {
    const execMap = new Map<string, string>()
    ;(activeDb.serviceExecutions || []).forEach((e) => {
      if (e.servicePlanId && e.actualEndDate) {
        execMap.set(e.servicePlanId, e.actualEndDate.slice(0, 10))
      }
    })

    const unitMap = new Map<string, any>()
    ;(activeDb.units || []).forEach((u) => {
      unitMap.set(u.id, u)
    })

    const months = Array.from({ length: 12 }, (_, i) => {
      const prefix = `${selectedYear}-${String(i + 1).padStart(2, '0')}`
      const mPlans = activeDb.servicePlans.filter((p) => effDate(activeDb, p, today).startsWith(prefix))
      const total = mPlans.length
      const donePlans = mPlans.filter((p) => p.status === 'done')
      const done = donePlans.length
      const overdue = mPlans.filter((p) => p.status !== 'done' && effDate(activeDb, p, today) < today).length

      // Evaluasi apakah bulan ini sudah terlewati (< bulan berjalan saat ini)
      const isPastMonth = selectedYear < currentYear || (selectedYear === currentYear && i < currentMonthIdx)

      let onTime = 0
      let late = 0
      let pending = 0

      mPlans.forEach((p) => {
        const ots = getPlanOnTimeStatus(p, activeDb, today)
        if (ots) {
          if (ots.isOnTime) {
            onTime += 1
          } else {
            late += 1
          }
        } else {
          if (p.status === 'done') {
            onTime += 1
          } else {
            if (isPastMonth) {
              late += 1
            } else {
              pending += 1
            }
          }
        }
      })

      const openPlans = Math.max(0, total - done)

      return {
        monthIdx: i,
        monthName: MONTHS[i],
        fullName: MONTH_NAMES_ID[i],
        prefix,
        total,
        done,
        overdue,
        onTime,
        late,
        pending,
        isPastMonth,
        openPlans,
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
    const all = getPlansWithCalculatedParts(activeDb, today).filter((p) => p.parts.length > 0)
    if (timeframe === 'all') return all
    return all.filter((p) => {
      const d = p.effectiveDate
      if (timeframe === 'month') return d.startsWith(targetMonthPrefix)
      if (timeframe === 'year') return d.startsWith(targetYearPrefix)
      return true
    })
  }, [activeDb, today, timeframe, targetMonthPrefix, targetYearPrefix])

  const handleNavigateToParts = useCallback(
    (filter?: { readiness?: string; customer?: string; period?: string; job?: string }) => {
      const params = new URLSearchParams()
      if (timeframe === 'month') {
        params.set('month', targetMonthPrefix)
      } else if (timeframe === 'year') {
        params.set('year', targetYearPrefix)
      }
      const r = filter?.readiness || (chartReadinessFilter.length > 0 ? chartReadinessFilter.join(',') : '')
      const c = filter?.customer || (chartCustomerFilter.length > 0 ? chartCustomerFilter.join(',') : '')
      const p = filter?.period || (chartPeriodFilter.length > 0 ? chartPeriodFilter.join(',') : '')
      const j = filter?.job || (chartJobFilter.length > 0 ? chartJobFilter.join(',') : '')
      if (r) params.set('readiness', r)
      if (c) params.set('customer', c)
      if (p) params.set('period', p)
      if (j) params.set('serviceJob', j)
      const qs = params.toString()
      nav(qs ? `/parts?${qs}` : '/parts')
    },
    [timeframe, targetMonthPrefix, targetYearPrefix, chartReadinessFilter, chartCustomerFilter, chartPeriodFilter, chartJobFilter, nav]
  )

  const hasActiveChartFilters =
    chartReadinessFilter.length > 0 ||
    chartCustomerFilter.length > 0 ||
    chartPeriodFilter.length > 0 ||
    chartJobFilter.length > 0

  const handleResetChartFilters = useCallback(() => {
    setChartReadinessFilter([])
    setChartCustomerFilter([])
    setChartPeriodFilter([])
    setChartJobFilter([])
  }, [])

  // Data Rencana Servis Terfilter berdasarkan interaksi diagram Kesiapan Spare Part
  const filteredPlansForParts = useMemo(() => {
    return sparePartPlans.filter((p) => {
      // Filter Readiness (dari klik diagram kesiapan part)
      if (chartReadinessFilter.length > 0) {
        if (!chartReadinessFilter.includes(p.readinessKey)) return false
      }

      // Filter Customer (dari diagram customer)
      if (chartCustomerFilter.length > 0) {
        if (!chartCustomerFilter.includes(p.customerDisplayName)) return false
      }

      // Filter Periode (dari diagram periode / horizon)
      if (chartPeriodFilter.length > 0) {
        const matchesPeriod = chartPeriodFilter.some((pf) => {
          if (pf === 'thisWeek') return p.periodBucket === 'thisWeek' || (p.periodBucket as string) === 'beli'
          return p.periodBucket === pf
        })
        if (!matchesPeriod) return false
      }

      // Filter Job / Jenis Pekerjaan (dari tab breakdown "Job" di diagram): nilai = serviceType (PS1/PS2/PS3/FGC)
      if (chartJobFilter.length > 0) {
        const j = (p.plan.job || p.plan.serviceType || 'PS').trim().toUpperCase()
        const match = chartJobFilter.some((jf) => jf.trim().toUpperCase() === j)
        if (!match) return false
      }

      return true
    })
  }, [sparePartPlans, chartReadinessFilter, chartCustomerFilter, chartPeriodFilter, chartJobFilter])

  const sortedPlansForParts = useMemo(() => {
    return [...filteredPlansForParts].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))
  }, [filteredPlansForParts])

  // TAMPILAN 2: DAFTAR SUKU CADANG PALING KRITIS DIBUTUHKAN ARMADA (TERSINKRONISASI DENGAN FILTER DIAGRAM)
  const demandedParts = useMemo(() => {
    const map = new Map<
      string,
      {
        sku: string
        desc: string
        qty: number
        unitIds: Set<string>
        unitModels: Set<string>
        customerNames: Set<string>
        readyQty: number
        pendingQty: number
        uom: string
        supportBpCount: number
        supportCustCount: number
      }
    >()

    ;(filteredPlansForParts || []).forEach((p) => {
      const isPlanReady = p.readinessKey === 'ready'
      ;(p.parts || []).forEach((pt) => {
        if (pt.material && pt.material !== '—') {
          const sku = pt.material.trim().toUpperCase()
          const cur = map.get(sku) || {
            sku,
            desc: pt.description || sku,
            qty: 0,
            unitIds: new Set<string>(),
            unitModels: new Set<string>(),
            customerNames: new Set<string>(),
            readyQty: 0,
            pendingQty: 0,
            uom: pt.uom || 'PC',
            supportBpCount: 0,
            supportCustCount: 0,
          }
          const itemQty = pt.qty || 1
          cur.qty += itemQty
          cur.unitIds.add(p.plan.unitId)
          if (p.unit?.model) cur.unitModels.add(p.unit.model)
          if (p.customerDisplayName) cur.customerNames.add(p.customerDisplayName)
          if (isPlanReady) {
            cur.readyQty += itemQty
          } else {
            cur.pendingQty += itemQty
          }
          const isCust = (pt.support || '').toUpperCase().includes('CUST') || (pt.support || '').toUpperCase().includes('PELANGGAN')
          if (isCust) cur.supportCustCount++
          else cur.supportBpCount++

          map.set(sku, cur)
        }
      })
    })

    return Array.from(map.values())
      .map((item) => ({
        sku: item.sku,
        desc: item.desc,
        qty: item.qty,
        unitCount: item.unitIds.size,
        models: Array.from(item.unitModels).slice(0, 2).join(', '),
        customers: Array.from(item.customerNames).slice(0, 2).join(', '),
        readyQty: item.readyQty,
        pendingQty: item.pendingQty,
        uom: item.uom,
        supportBpCount: item.supportBpCount,
        supportCustCount: item.supportCustCount,
      }))
      .sort((a, b) => {
        // 1. Prioritaskan suku cadang yang disupport BP (warna biru) di atas Customer (hitam)
        const isBpA = a.supportBpCount > 0 ? 1 : 0
        const isBpB = b.supportBpCount > 0 ? 1 : 0
        if (isBpB !== isBpA) return isBpB - isBpA

        // 2. Urutkan berdasarkan PN (Part Number) secara alphanumerik atau Qty terbanyak
        if (skuSortKey === 'qty') {
          return b.qty - a.qty || a.sku.localeCompare(b.sku, undefined, { numeric: true, sensitivity: 'base' })
        }
        const pnCompare = a.sku.localeCompare(b.sku, undefined, { numeric: true, sensitivity: 'base' })
        if (pnCompare !== 0) return pnCompare
        return b.qty - a.qty
      })
  }, [filteredPlansForParts, skuSortKey])

  const totalDemandedSkuCount = demandedParts.length
  const totalDemandedItemQty = useMemo(() => {
    return demandedParts.reduce((acc, item) => acc + (item.qty || 0), 0)
  }, [demandedParts])

  const handleCopySku = useCallback((e: React.MouseEvent, sku: string) => {
    e.stopPropagation()
    copyText(sku, `Part Number ${sku} berhasil disalin!`)
    setCopiedSku(sku)
    setTimeout(() => setCopiedSku(null), 1500)
  }, [])

  const handleCopyAllSkus = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    const header = ['No', 'PN', 'Desc', 'Qty', 'Support'].join('\t')
    const lines = demandedParts.map((item, idx) => {
      const isCust = item.supportCustCount > 0 && item.supportBpCount === 0
      const isBp = item.supportBpCount > 0 && item.supportCustCount === 0
      const support = isCust ? 'Customer' : isBp ? 'BP' : 'BP & Cust'
      return `${idx + 1}\t${item.sku}\t${item.desc || '—'}\t${item.qty} ${item.uom || 'PC'}\t${support}`
    })
    const text = `DAFTAR KEBUTUHAN SPARE PART SESUAI PLAN SERVICE\n\n\n${header}\n${lines.join('\n')}`
    copyText(text, `📋 Data ${demandedParts.length} suku cadang berhasil disalin ke clipboard!`)
    setCopiedAll(true)
    setTimeout(() => setCopiedAll(false), 2000)
  }, [demandedParts])

  // Personil bagian Mekanik di cabang aktif
  const branchMechanics = useMemo(() => {
    return activeDb.mechanics.filter((m) => m.active !== false && isMechanic(m))
  }, [activeDb.mechanics])

  const mechanicLoad = useMemo(() => {
    const map = new Map<string, number>()
    // Inisialisasi seluruh teknisi mekanik cabang (termasuk yang 0 plan aktif)
    ;(branchMechanics || []).forEach((m) => {
      map.set(m.id, 0)
    })

    let unassignedCount = 0

    ;(timeframePlans || [])
      .filter((p) => p.status !== 'done')
      .forEach((p) => {
        const mIds = getPlanMechanicIds(p) || []
        const validMechIds = mIds.filter((id) => {
          const m = (activeDb.mechanics || []).find((x) => x.id === id)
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
      let onTime = 0
      let late = 0
      ;(q.months || []).forEach((mIdx) => {
        const mData = monthlyTrend.months[mIdx]
        if (mData) {
          total += mData.total
          done += mData.done
          overdue += mData.overdue
          onTime += mData.onTime
          late += mData.late
        }
      })
      const defaultRate = total > 0 ? Math.round((done / total) * 100) : 0
      // Evaluasi hanya yang sudah jatuh tempo / dikerjakan di kuartal tersebut
      const evaluated = onTime + late
      const onTimeRate = evaluated > 0 ? Math.round((onTime / evaluated) * 100) : 0
      return {
        ...q,
        total,
        done,
        overdue,
        onTime,
        late,
        evaluated,
        rate: performanceViewMode === 'ontime' ? onTimeRate : defaultRate,
      }
    })
  }, [monthlyTrend, performanceViewMode])

  // RISK PROFILE & MITIGATION RADAR (SLIDE 2)
  const riskProfile = useMemo(() => {
    const criticalOverdue = (reminders?.overdue || []).filter((item) => item.diffDays < -14).length
    const overdueWithPartReady = (reminders?.overdue || []).filter(
      (item) => item.plan.partReady === true || item.plan.partStatus === 'ready'
    ).length
    const overdueWaitingPart = (reminders?.overdue || []).length - overdueWithPartReady

    const custMap = new Map<string, { name: string; count: number }>()
    ;(reminders?.overdue || []).forEach((item) => {
      const cName = item.customer?.name || item.plan.customerName || 'Customer'
      const cur = custMap.get(cName) || { name: cName, count: 0 }
      cur.count += 1
      custMap.set(cName, cur)
    })
    const topImpactedCustomers = Array.from(custMap.values()).sort((a, b) => b.count - a.count).slice(0, 3)

    return {
      criticalOverdue,
      overdueWithPartReady,
      overdueWaitingPart,
      topImpactedCustomers,
    }
  }, [reminders])

  // CAPACITY & LOGISTICS OVERVIEW (SLIDE 4)
  const openUnassignedPlans = () => {
    const params = new URLSearchParams({ mechanic: 'unassigned', status: 'active' })
    if (timeframe === 'year') {
      params.set('year', String(selectedYear))
    } else if (timeframe === 'month') {
      params.set('month', `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`)
    }
    nav(`/plans?${params.toString()}`)
  }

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
    if (periodKey === 'thisWeek') {
      params.set('scheduled', '1')
    } else if (periodKey === 'overdue') {
      params.set('status', 'overdue')
    } else if (periodKey === 'done') {
      params.set('status', 'done')
    } else if (periodKey && periodKey !== 'all') {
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

  const handleDrillDownReadiness = (readiness: 'ready' | 'not-ready') => {
    const params = new URLSearchParams()
    const isPartPending = (p: { partReady?: boolean; partStatus?: string }) =>
      p.partReady === false || p.partStatus === 'not-ready' || p.partStatus === 'partial'
    const target = timeframePlans
      .filter((p) => p.status !== 'done')
      .filter((p) => (readiness === 'ready' ? !isPartPending(p) : isPartPending(p)))
    if (target.length > 0 && target.length <= 15) {
      params.set('planIds', target.map((p) => p.id).join(','))
    }
    if (timeframe === 'month') {
      params.set('month', targetMonthPrefix)
    } else if (timeframe === 'year') {
      params.set('year', targetYearPrefix)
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

          {performanceViewMode === 'default' ? (
          <div className="kpi-row kpi-row-5">
            <div
              className="kpi-card k-tone-blue has-tip"
              data-tip="Klik untuk membuka semua plan"
              onClick={() => {
                const params = new URLSearchParams()
                if (timeframe === 'month') params.set('month', targetMonthPrefix)
                if (timeframe === 'year') params.set('year', targetYearPrefix)
                nav(`/performance?${params.toString()}`)
              }}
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
                <div className="kpi-sub">Plan dijadwalkan {kpiData.total > 0 ? Math.round((kpiData.terjadwal / kpiData.total) * 100) : 0}%</div>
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
                <div className="kpi-label">Terlambat</div>
                <div className="kpi-value">{kpiData.overdue}</div>
                <div className="kpi-sub">Plan Prior {kpiData.total > 0 ? Math.round((kpiData.overdue / kpiData.total) * 100) : 0}%</div>
              </div>
            </div>

            <div
              className="kpi-card k-tone-purple has-tip"
              data-tip="Klik untuk melihat unit yang sedang diservis"
              onClick={() => {
                const params = new URLSearchParams({ status: 'in-progress' })
                if (timeframe === 'month') params.set('month', targetMonthPrefix)
                if (timeframe === 'year') params.set('year', targetYearPrefix)
                nav(`/plans?${params.toString()}`)
              }}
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
        ) : (
          <div className="kpi-row kpi-row-5">
            <div
              className="kpi-card k-tone-blue has-tip"
              data-tip={`Total rencana servis yang sudah jatuh tempo dievaluasi (${onTimeStats.evaluatedPlansCount} dari total ${onTimeStats.totalPlans} plan, ${onTimeStats.evaluatedRate}%)`}
              onClick={() => handleDrillDownPeriod('all')}
              style={{ cursor: 'pointer' }}
            >
              <div className="kpi-icon"><IconWrench size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label">Plan Jatuh Tempo</div>
                <div className="kpi-value">{onTimeStats.evaluatedPlansCount}</div>
                <div className="kpi-sub">{onTimeStats.evaluatedRate}% dari {onTimeStats.totalPlans} total target</div>
              </div>
            </div>

            <div
              className="kpi-card k-tone-green has-tip"
              data-tip={`Klik untuk melihat plan tepat waktu (${onTimeStats.onTimeCount} dari ${onTimeStats.evaluatedPlansCount} jatuh tempo, ${onTimeStats.onTimeRate}%)`}
              onClick={() => {
                const params = new URLSearchParams({ status: 'ontime' })
                if (timeframe === 'month') params.set('month', targetMonthPrefix)
                if (timeframe === 'year') params.set('year', targetYearPrefix)
                nav(`/performance?${params.toString()}`)
              }}
              style={{ cursor: 'pointer' }}
            >
              <div className="kpi-icon"><IconCheckCircle size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label">Tepat Waktu</div>
                <div className="kpi-value">{onTimeStats.onTimeCount}</div>
                <div className="kpi-sub"><strong>{onTimeStats.onTimeRate}%</strong> &bull; tepat jadwal</div>
              </div>
            </div>

            <div
              className={`kpi-card ${onTimeStats.lateCount > 0 ? 'k-tone-red' : 'k-tone-green'} has-tip`}
              data-tip={`Klik untuk melihat rincian unit terlambat: ${onTimeStats.doneLateCount} selesai telat + ${onTimeStats.overdueCount} overdue belum selesai (${onTimeStats.lateRate}%)`}
              onClick={() => {
                const params = new URLSearchParams({ status: 'late' })
                if (timeframe === 'month') params.set('month', targetMonthPrefix)
                if (timeframe === 'year') params.set('year', targetYearPrefix)
                nav(`/performance?${params.toString()}`)
              }}
              style={{ cursor: 'pointer' }}
            >
              <div className="kpi-icon"><IconAlertCircle size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label" title="Deviasi keterlambatan dari target due date: mencakup pekerjaan selesai telat (>H+7) dan unit belum selesai (overdue)">Deviasi Terlambat</div>
                <div className="kpi-value">{onTimeStats.lateCount}</div>
                <div className="kpi-sub" style={{ fontSize: '11px', display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 800 }}>{onTimeStats.lateRate}%</span>
                  <span>&bull;</span>
                  <span style={{ color: 'var(--danger)', fontWeight: 700 }} title="Selesai pengerjaan lapangan lewat batas toleransi 7 hari">{onTimeStats.doneLateCount} Selesai Telat</span>
                  <span>+</span>
                  <span style={{ color: '#b91c1c', fontWeight: 700 }} title="Jadwal sudah terlewati tapi pekerjaan belum selesai di lapangan">{onTimeStats.overdueCount} Overdue</span>
                </div>
              </div>
            </div>

            <div
              className="kpi-card k-tone-amber has-tip"
              data-tip="Rata-rata selisih hari pengerjaan unit yang telat melebihi batas toleransi 7 hari"
              onClick={() => {
                if (onTimeStats.lateCount > 0) {
                  const params = new URLSearchParams({ status: 'late' })
                  if (timeframe === 'month') params.set('month', targetMonthPrefix)
                  if (timeframe === 'year') params.set('year', targetYearPrefix)
                  nav(`/performance?${params.toString()}`)
                }
              }}
              style={{ cursor: onTimeStats.lateCount > 0 ? 'pointer' : 'default' }}
            >
              <div className="kpi-icon"><IconClock size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label">Deviasi Rata-rata</div>
                <div className="kpi-value">{onTimeStats.lateCount > 0 ? `+${onTimeStats.avgDelayDays}h` : '0h'}</div>
                <div className="kpi-sub">{onTimeStats.lateCount > 0 ? `dari ${onTimeStats.lateCount} terlambat` : 'Disiplin 100%'}</div>
              </div>
            </div>

            <div
              className="kpi-card k-tone-purple has-tip"
              data-tip="Unit yang rencana servisnya masih di masa depan (belum masuk jadwal jatuh tempo)"
              onClick={() => {
                const params = new URLSearchParams()
                if (timeframe === 'month') params.set('month', targetMonthPrefix)
                if (timeframe === 'year') params.set('year', targetYearPrefix)
                nav(`/performance?${params.toString()}`)
              }}
              style={{ cursor: 'pointer' }}
            >
              <div className="kpi-icon"><IconCal size={19} /></div>
              <div className="kpi-body">
                <div className="kpi-label">Jadwal Mendatang</div>
                <div className="kpi-value">{onTimeStats.pendingCount}</div>
                <div className="kpi-sub"><strong>{onTimeStats.pendingRate}%</strong> &bull; belum jatuh tempo</div>
              </div>
            </div>
          </div>
        )}
        </div>

        {/* ROW 1: MONTHLY TREND + PROMINENT PERFORMA SERVIS DUAL-GAUGE */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? '1fr' : (isTvMode ? '1.08fr 1fr' : 'repeat(auto-fit, minmax(420px, 1fr))'),
            gap: isTvMode ? 16 : 14,
            flex: isTvMode ? 1 : 'none',
            minHeight: 0,
            height: isTvMode ? '100%' : 'auto',
            width: '100%',
            maxWidth: '100%',
            boxSizing: 'border-box',
          }}
        >
          {/* Monthly Trend Panel */}
          <section
            className="panel"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: isTvMode ? 14 : 10,
              padding: isTvMode ? '16px 20px' : (isMobile ? '12px 14px' : '16px 18px'),
              height: isTvMode ? '100%' : 'auto',
              flex: isTvMode ? 1 : 'none',
              minHeight: 0,
              justifyContent: isTvMode ? 'space-between' : 'flex-start',
              width: '100%',
              maxWidth: '100%',
              boxSizing: 'border-box',
            }}
          >
            <div className="sec-head" style={{ marginBottom: isTvMode ? 6 : 4 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: isTvMode ? 15.5 : 14, fontWeight: 800 }}>
                  {performanceViewMode === 'default' 
                    ? `📈 Tren Eksekusi Bulanan (${selectedYear})` 
                    : `⏱️ Tren Ketepatan Waktu Bulanan (${selectedYear})`}
                </h2>
                <span style={{ fontSize: isTvMode ? 11.5 : 11, color: 'var(--muted)' }}>
                  {performanceViewMode === 'default' 
                    ? 'Klik batang bulan untuk memfilter data pada bulan tersebut' 
                    : 'Perbandingan pengerjaan Tepat Waktu vs Telat per bulan'}
                </span>
              </div>
              <span style={{ fontSize: isTvMode ? 12.5 : 11.5, fontWeight: 700, color: 'var(--accent)' }}>
                Target: {activeDb.servicePlans.filter((p) => effDate(activeDb, p, today).startsWith(targetYearPrefix)).length} Plan
              </span>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: isTvMode ? 9 : (isMobile ? 4 : 7),
                height: isTvMode ? 'auto' : 220,
                flex: isTvMode ? 1 : 'none',
                minHeight: isTvMode ? 280 : 220,
                maxHeight: isTvMode ? 420 : 220,
                padding: isTvMode ? '14px 4px 4px' : '8px 2px 2px',
                borderBottom: '1px solid var(--border)',
                overflowX: isMobile ? 'auto' : 'visible',
              }}
            >
              {monthlyTrend.months.map((m) => {
                const isSelected = timeframe === 'month' && selectedMonth === m.monthIdx
                const isCurrent = currentYear === selectedYear && currentMonthIdx === m.monthIdx
                const isCompleted = m.total > 0 && m.done === m.total
                const donePct = m.total > 0 ? (m.done / m.total) * 100 : 0
                const overduePct = m.total > 0 ? (m.overdue / m.total) * 100 : 0
                const pendingPct = performanceViewMode === 'ontime'
                  ? (m.total > 0 ? (m.pending / m.total) * 100 : 0)
                  : (m.total > 0 ? Math.max(0, 100 - donePct - overduePct) : 0)

                // Mode Ketepatan Waktu Rasio
                const onTimePct = m.total > 0 ? (m.onTime / m.total) * 100 : 0
                const latePct = m.total > 0 ? (m.late / m.total) * 100 : 0
                const evaluatedBase = m.isPastMonth ? m.total : m.done
                const onTimeRateOfDone = evaluatedBase > 0 ? Math.round((m.onTime / evaluatedBase) * 100) : (m.isPastMonth ? 0 : 100)

                const labelColor = isSelected
                  ? 'var(--accent)'
                  : performanceViewMode === 'ontime'
                  ? (m.isPastMonth
                      ? (m.total === 0 ? 'var(--muted)' : m.onTime === m.total ? 'var(--good)' : m.onTime === 0 ? 'var(--danger)' : 'var(--warn)')
                      : (m.done > 0 && m.late > 0 ? 'var(--warn)' : m.done > 0 ? 'var(--good)' : 'var(--muted)'))
                  : isCompleted
                  ? 'var(--good)'
                  : m.done === 0 && m.overdue > 0
                  ? 'var(--danger)'
                  : m.total > 0
                  ? 'var(--text)'
                  : 'var(--muted)'

                const tooltipText = performanceViewMode === 'default'
                  ? `${m.fullName} ${selectedYear}:\n• Total Target: ${m.total} Plan\n• Selesai (Done): ${m.done} (${Math.round(donePct)}%)\n• Terlambat (Overdue): ${m.overdue}\n• Terjadwal: ${m.total - m.done - m.overdue}\nKlik untuk memfilter bulan ini`
                  : m.isPastMonth
                  ? `${m.fullName} ${selectedYear} (Bulan Terlewati):\n• Total Target: ${m.total} Plan\n• 🟢 Tepat Waktu: ${m.onTime} (${onTimeRateOfDone}%)\n• 🔴 Terlambat / Gagal SLA: ${m.late} (${100 - onTimeRateOfDone}%)\nKlik untuk memfilter bulan ini`
                  : `${m.fullName} ${selectedYear} (Ketepatan Waktu):\n• Total Selesai: ${m.done} Plan\n• 🟢 Tepat Waktu: ${m.onTime} (${onTimeRateOfDone}%)\n• 🔴 Selesai Telat: ${m.late}\n• ⚪ Belum Selesai: ${m.total - m.done}\nKlik untuk memfilter bulan ini`

                return (
                  <div
                    key={m.prefix}
                    onClick={() => nav(performanceViewMode === 'ontime' ? `/performance?month=${m.prefix}` : `/plans?month=${m.prefix}`)}
                    style={{
                      flex: isMobile ? '0 0 auto' : 1,
                      minWidth: isMobile ? 24 : 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      height: '100%',
                      cursor: 'pointer',
                      position: 'relative',
                    }}
                    title={tooltipText}
                  >
                    <span
                      style={{
                        fontSize: isTvMode ? 11 : 9,
                        fontWeight: 800,
                        color: labelColor,
                        marginBottom: isTvMode ? 5 : 3,
                        whiteSpace: 'nowrap',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 2,
                        lineHeight: 1,
                      }}
                    >
                      {performanceViewMode === 'ontime' ? (
                        m.total > 0 ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                            <span style={{ color: 'var(--good)' }}>{m.onTime}</span>
                            <span style={{ color: 'var(--muted)', fontSize: isTvMode ? 10 : 8 }}>/</span>
                            <span style={{ color: m.late > 0 ? 'var(--danger)' : 'var(--text)' }}>{m.total}</span>
                          </span>
                        ) : '-'
                      ) : (
                        <>
                          {isCompleted && <span style={{ fontSize: isTvMode ? 10 : 8.5 }}>✓</span>}
                          {m.total > 0 ? `${m.done}/${m.total}` : '-'}
                        </>
                      )}
                    </span>

                    <div
                      style={{
                        width: '100%',
                        maxWidth: isTvMode ? 44 : 34,
                        flex: 1,
                        background: m.total > 0 ? 'var(--panel-2)' : 'transparent',
                        borderRadius: isTvMode ? 5 : 3,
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
                        performanceViewMode === 'default' ? (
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
                        ) : (
                          /* DIAGRAM BATANG MODE KETEPATAN WAKTU: BULAN LALU (HANYA HIJAU & MERAH) VS BULAN BERJALAN/MENDATANG */
                          m.isPastMonth ? (
                            <>
                              {latePct > 0 && (
                                <div
                                  style={{
                                    height: `${latePct}%`,
                                    width: '100%',
                                    background: 'var(--danger)',
                                    transition: 'height 0.4s ease',
                                    cursor: 'pointer',
                                  }}
                                  title={`${m.fullName}: 🔴 Terlambat / Gagal SLA (${m.late} dari ${m.total} unit). Klik untuk melihat detail di Laporan Kinerja!`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    nav(`/performance?month=${m.prefix}&status=late`)
                                  }}
                                />
                              )}
                              {onTimePct > 0 && (
                                <div
                                  style={{
                                    height: `${onTimePct}%`,
                                    width: '100%',
                                    background: 'var(--good)',
                                    transition: 'height 0.4s ease',
                                    cursor: 'pointer',
                                  }}
                                  title={`${m.fullName}: 🟢 Tepat Waktu (${m.onTime} dari ${m.total} unit). Klik untuk melihat detail di Laporan Kinerja!`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    nav(`/performance?month=${m.prefix}&status=ontime`)
                                  }}
                                />
                              )}
                            </>
                          ) : (
                            <>
                              {pendingPct > 0 && (
                                <div
                                  style={{
                                    height: `${pendingPct}%`,
                                    width: '100%',
                                    background: 'rgba(148, 163, 184, 0.25)',
                                    transition: 'height 0.4s ease',
                                    cursor: 'pointer',
                                  }}
                                  title={`${m.fullName}: Menunggu Pengerjaan / Belum Tuntas (${m.pending} unit). Klik untuk melihat detail di Laporan Kinerja!`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    nav(`/performance?month=${m.prefix}`)
                                  }}
                                />
                              )}
                              {latePct > 0 && (
                                <div
                                  style={{
                                    height: `${latePct}%`,
                                    width: '100%',
                                    background: 'var(--danger)',
                                    transition: 'height 0.4s ease',
                                    cursor: 'pointer',
                                  }}
                                  title={`${m.fullName}: 🔴 Selesai Telat (${m.late} unit). Klik untuk melihat detail di Laporan Kinerja!`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    nav(`/performance?month=${m.prefix}&status=late`)
                                  }}
                                />
                              )}
                              {onTimePct > 0 && (
                                <div
                                  style={{
                                    height: `${onTimePct}%`,
                                    width: '100%',
                                    background: 'var(--good)',
                                    transition: 'height 0.4s ease',
                                    cursor: 'pointer',
                                  }}
                                  title={`${m.fullName}: 🟢 Tepat Waktu (${m.onTime} unit). Klik untuk melihat detail di Laporan Kinerja!`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    nav(`/performance?month=${m.prefix}&status=ontime`)
                                  }}
                                />
                              )}
                            </>
                          )
                        )
                      )}
                    </div>

                    <span
                      style={{
                        fontSize: isTvMode ? 11.5 : 9.5,
                        fontWeight: isSelected || isCurrent ? 800 : 600,
                        color: isSelected ? 'var(--accent)' : isCurrent ? 'var(--text)' : 'var(--muted)',
                        marginTop: isTvMode ? 6 : 4,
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: isTvMode ? 11.5 : 10.5, color: 'var(--muted)', flexWrap: 'wrap', gap: 6 }}>
              {performanceViewMode === 'default' ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: isTvMode ? 14 : 10, flexWrap: 'wrap' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: isTvMode ? 9 : 7, height: isTvMode ? 9 : 7, borderRadius: 2, background: 'var(--good)' }} /> Selesai
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: isTvMode ? 9 : 7, height: isTvMode ? 9 : 7, borderRadius: 2, background: 'var(--danger)' }} /> Overdue
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: isTvMode ? 9 : 7, height: isTvMode ? 9 : 7, borderRadius: 2, background: 'rgba(37, 99, 235, 0.35)' }} /> Terjadwal
                  </span>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: isTvMode ? 14 : 10, flexWrap: 'wrap' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: isTvMode ? 9 : 7, height: isTvMode ? 9 : 7, borderRadius: 2, background: 'var(--good)' }} /> Tepat Waktu
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: isTvMode ? 9 : 7, height: isTvMode ? 9 : 7, borderRadius: 2, background: 'var(--danger)' }} /> Selesai Telat
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: isTvMode ? 9 : 7, height: isTvMode ? 9 : 7, borderRadius: 2, background: 'rgba(148, 163, 184, 0.3)' }} /> Belum Selesai
                  </span>
                </div>
              )}
              <button
                type="button"
                className="btn ghost small"
                onClick={() => nav(performanceViewMode === 'ontime' ? (timeframe === 'month' ? `/performance?month=${targetMonthPrefix}` : `/performance?year=${targetYearPrefix}`) : '/plans')}
                style={{ fontSize: isTvMode ? 11 : 10.5, padding: isTvMode ? '2px 8px' : '1px 6px' }}
              >
                {performanceViewMode === 'ontime' ? 'Buka Laporan Performance →' : 'Lihat di Plan Service →'}
              </button>
            </div>

            {/* RINGKASAN KINERJA KUARTAL (Q1 - Q4) */}
            <div style={{ paddingTop: isTvMode ? 10 : 8, borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isTvMode ? 7 : 5 }}>
                <div
                  onClick={() => nav(`/plans?year=${selectedYear}`)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                  title={`Klik untuk membuka seluruh daftar rencana servis tahun ${selectedYear} di Plan Service`}
                >
                  <span style={{ fontSize: isTvMode ? 11.5 : 10.5, fontWeight: 800, color: 'var(--text)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                    📊 Rekap Kuartal ({selectedYear})
                  </span>
                  <span style={{ fontSize: isTvMode ? 10.5 : 9.5, color: 'var(--accent)', fontWeight: 700 }}>
                    Buka List ↗
                  </span>
                </div>
                <span style={{ fontSize: isTvMode ? 10.5 : 10, color: 'var(--muted)' }}>
                  Pencapaian per 3 bulan (Klik kuartal untuk melihat list)
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: isTvMode ? 8 : 6 }}>
                {quarterlyStats.map((q) => (
                  <div
                    key={q.name}
                    onClick={() => nav(performanceViewMode === 'ontime' ? `/performance?quarter=${q.name}&year=${selectedYear}` : `/plans?quarter=${q.name}&year=${selectedYear}`)}
                    style={{
                      background: 'var(--panel-2)',
                      border: '1px solid var(--border)',
                      borderRadius: isTvMode ? 8 : 6,
                      padding: isTvMode ? '7px 9px' : '5px 7px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: isTvMode ? 3 : 2,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                    title={`Klik untuk membuka daftar rencana servis ${q.name} (${q.label}) ${selectedYear} di Plan Service`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: isTvMode ? 11.5 : 10.5, fontWeight: 800, color: 'var(--text)' }}>
                        {q.name} <span style={{ color: 'var(--accent)', fontSize: isTvMode ? 10 : 9.5 }}>↗</span>
                      </span>
                      <span style={{ fontSize: isTvMode ? 10 : 9.5, color: 'var(--muted)' }}>{q.label}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 1 }}>
                      <span style={{ fontSize: isTvMode ? 13 : 11.5, fontWeight: 850, color: q.rate >= 80 ? 'var(--good)' : q.rate >= 50 ? 'var(--warn)' : 'var(--danger)' }}>
                        {q.rate}%
                      </span>
                      <span style={{ fontSize: isTvMode ? 10 : 9.5 }}>
                        {performanceViewMode === 'ontime' ? (
                          <>
                            <span style={{ color: 'var(--good)', fontWeight: 700 }}>{q.onTime}</span>
                            <span style={{ color: 'var(--muted)' }}>/</span>
                            <span style={{ color: q.late > 0 ? 'var(--danger)' : 'var(--muted)', fontWeight: q.late > 0 ? 700 : 400 }} title={`Dari ${q.evaluated} jatuh tempo (total kuartal: ${q.total} plan)`}>{q.evaluated || q.total}</span>
                          </>
                        ) : (
                          <span style={{ color: 'var(--muted)' }}>{q.done}/{q.total}</span>
                        )}
                      </span>
                    </div>
                    <div style={{ height: isTvMode ? 4 : 3, background: 'var(--border)', borderRadius: 2, overflow: 'hidden', marginTop: 2 }}>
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
              gap: isTvMode ? 14 : 10,
              padding: isTvMode ? '16px 20px' : (isMobile ? '12px 14px' : '16px 18px'),
              height: isTvMode ? '100%' : 'auto',
              flex: isTvMode ? 1 : 'none',
              minHeight: 0,
              justifyContent: isTvMode ? 'space-between' : 'flex-start',
              width: '100%',
              maxWidth: '100%',
              boxSizing: 'border-box',
            }}
          >
            <div className="sec-head" style={{ marginBottom: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: isTvMode ? 15.5 : 14, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
                  {performanceViewMode === 'default' ? '🎯 Performa Servis & Realisasi Target' : '⏱️ Ketepatan Waktu (Plan vs Aktual)'}
                </h2>
                <span style={{ fontSize: isTvMode ? 11.5 : 11, color: 'var(--muted)' }}>
                  {performanceViewMode === 'default' 
                    ? `Kesehatan Eksekusi vs Pemenuhan Kuota ${pacingData.periodName}` 
                    : `Analisis On-Time vs Telat Pengerjaan Selesai ${pacingData.periodName}`}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {/* TOGGLE SWITCHER BUTTON GROUP */}
                <div
                  style={{
                    display: 'inline-flex',
                    background: 'var(--panel-2, rgba(255,255,255,0.06))',
                    border: '1px solid var(--border)',
                    borderRadius: 20,
                    padding: 2,
                    gap: 2,
                  }}
                  title="Pindah mode tampilan grafik performa target vs ketepatan waktu pengerjaan"
                >
                  <button
                    type="button"
                    onClick={() => setPerformanceViewMode('default')}
                    style={{
                      border: 'none',
                      background: performanceViewMode === 'default' ? 'var(--accent)' : 'transparent',
                      color: performanceViewMode === 'default' ? '#fff' : 'var(--muted)',
                      fontSize: isTvMode ? 11 : 10,
                      fontWeight: 700,
                      padding: isTvMode ? '3px 10px' : '2px 8px',
                      borderRadius: 16,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>🎯</span>
                    <span>Realisasi Target</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPerformanceViewMode('ontime')}
                    style={{
                      border: 'none',
                      background: performanceViewMode === 'ontime' ? 'var(--accent)' : 'transparent',
                      color: performanceViewMode === 'ontime' ? '#fff' : 'var(--muted)',
                      fontSize: isTvMode ? 11 : 10,
                      fontWeight: 700,
                      padding: isTvMode ? '3px 10px' : '2px 8px',
                      borderRadius: 16,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>⏱️</span>
                    <span>Ketepatan Waktu</span>
                  </button>
                </div>

                <span
                  style={{
                    fontSize: isTvMode ? 11 : 10.5,
                    fontWeight: 700,
                    padding: isTvMode ? '4px 10px' : '3px 8px',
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
            </div>

            {/* DUAL METRIC CARDS CONTAINER (BERUBAH DINAMIS MENGIKUTI TOGGLE) */}
            {performanceViewMode === 'default' ? (
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: isTvMode ? 12 : 10, flex: isTvMode ? 1.15 : 'none' }}>
                {/* METRIC 1: KESEHATAN EKSEKUSI (COVERAGE) */}
                <div
                  style={{
                    background: 'var(--panel-2)',
                    borderRadius: isTvMode ? 10 : 8,
                    border: '1px solid var(--border)',
                    padding: isTvMode ? '14px 16px' : '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    position: 'relative',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: isTvMode ? 11.5 : 11, fontWeight: 800, color: 'var(--text)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                        🏥 Kesehatan Servis
                      </div>
                      <div style={{ fontSize: isTvMode ? 10 : 9.5, color: 'var(--muted)' }}>
                        Kepatuhan Jadwal (On-Time Rate)
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: isTvMode ? 10 : 9.5,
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

                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      gap: isTvMode ? 16 : 10,
                      justifyContent: 'flex-start',
                    }}
                  >
                    {/* DIAGRAM DONAT LEBIH BESAR */}
                    <div style={{ position: 'relative', width: isTvMode ? 122 : 76, height: isTvMode ? 122 : 76, flexShrink: 0 }}>
                      <svg viewBox="0 0 140 140" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
                        <circle cx="70" cy="70" r="60" fill="none" stroke="var(--border)" strokeWidth={isTvMode ? 16 : 14} />
                        <circle
                          cx="70"
                          cy="70"
                          r="60"
                          fill="none"
                          stroke={covColor}
                          strokeWidth={isTvMode ? 16 : 14}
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
                          textAlign: 'center',
                        }}
                      >
                        <span style={{ fontSize: isTvMode ? 28 : 18, fontWeight: 900, color: covColor, lineHeight: 1 }}>
                          {kpiData.kesehatanScore}%
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: isTvMode ? 4 : 2, minWidth: 0, justifyContent: 'center' }}>
                      <span style={{ fontSize: isTvMode ? 13 : 12, fontWeight: 800, color: 'var(--text)' }}>
                        {kpiData.total - kpiData.overdue} <span style={{ fontSize: isTvMode ? 11.5 : 11, fontWeight: 600, color: 'var(--muted)' }}>dari {kpiData.total} on-track</span>
                      </span>
                      <span style={{ fontSize: isTvMode ? 11.5 : 10.5, color: kpiData.overdue > 0 ? 'var(--danger)' : 'var(--good)', fontWeight: 700 }}>
                        {kpiData.overdue > 0 ? `⚠️ ${kpiData.overdue} overdue (telat)` : '✨ 0 overdue (nihil)'}
                      </span>
                      <span style={{ fontSize: isTvMode ? 10 : 9.5, color: 'var(--muted)', lineHeight: 1.2 }}>
                        Tingkat kepatuhan jadwal unit
                      </span>
                    </div>
                  </div>
                </div>

                {/* METRIC 2: REALISASI TARGET (COMPLETION RATE) */}
                <div
                  style={{
                    background: 'var(--panel-2)',
                    borderRadius: isTvMode ? 10 : 8,
                    border: '1px solid var(--border)',
                    padding: isTvMode ? '14px 16px' : '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    position: 'relative',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: isTvMode ? 11.5 : 11, fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                        🏁 Realisasi Target
                      </div>
                      <div style={{ fontSize: isTvMode ? 10 : 9.5, color: 'var(--muted)' }}>
                        Pemenuhan Kuota (Completion)
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: isTvMode ? 10 : 9.5,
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

                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      gap: isTvMode ? 8 : 4,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: isTvMode ? 34 : 22, fontWeight: 900, color: 'var(--accent)', lineHeight: 1 }}>
                        {kpiData.totalRate}%
                      </span>
                      <span style={{ fontSize: isTvMode ? 12.5 : 11.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center' }}>
                        {kpiData.done} <span style={{ fontSize: isTvMode ? 11 : 10.5, fontWeight: 500, color: 'var(--muted)', marginLeft: 3 }}>/ {kpiData.total} unit tuntas</span>
                      </span>
                    </div>

                    {/* MODERN PROGRESS BAR */}
                    <div style={{ height: isTvMode ? 10 : 6, background: 'var(--border)', borderRadius: isTvMode ? 5 : 3, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.min(100, kpiData.totalRate)}%`,
                          height: '100%',
                          background: 'var(--accent)',
                          borderRadius: isTvMode ? 5 : 3,
                          transition: 'width 0.8s ease'
                        }}
                      />
                    </div>

                    <span style={{ fontSize: isTvMode ? 10.5 : 9.5, color: 'var(--muted)', lineHeight: 1.2 }}>
                      ⏱️ {pacingData.message}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              /* ================= MODE TOGGLE: KETEPATAN WAKTU (PLAN VS AKTUAL) ================= */
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: isTvMode ? 12 : 10, flex: isTvMode ? 1.15 : 'none' }}>
                {/* ON-TIME CARD 1: ON-TIME COMPLETION DONUT */}
                <div
                  style={{
                    background: 'var(--panel-2)',
                    borderRadius: isTvMode ? 10 : 8,
                    border: '1px solid var(--border)',
                    padding: isTvMode ? '14px 16px' : '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    position: 'relative',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: isTvMode ? 11.5 : 11, fontWeight: 800, color: 'var(--good)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                        ⏱️ Ketepatan Pengerjaan
                      </div>
                      <div style={{ fontSize: isTvMode ? 10 : 9.5, color: 'var(--muted)' }}>
                        On-Time Execution vs Plan
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: isTvMode ? 10 : 9.5,
                        fontWeight: 800,
                        color: onTimeStats.onTimeRate >= 80 ? 'var(--good)' : onTimeStats.onTimeRate >= 60 ? 'var(--warn)' : 'var(--danger)',
                        background: onTimeStats.onTimeRate >= 80 ? 'rgba(34, 197, 94, 0.12)' : onTimeStats.onTimeRate >= 60 ? 'rgba(234, 179, 8, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                        padding: '2px 6px',
                        borderRadius: 4,
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {onTimeStats.onTimeRate >= 80 ? '✅ Disiplin Tinggi' : onTimeStats.onTimeRate >= 60 ? '⚠️ Terpantau Deviasi' : '🔴 Perlu Evaluasi'}
                    </span>
                  </div>

                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      gap: isTvMode ? 16 : 10,
                      justifyContent: 'flex-start',
                    }}
                  >
                    <div style={{ position: 'relative', width: isTvMode ? 122 : 76, height: isTvMode ? 122 : 76, flexShrink: 0 }}>
                      <svg viewBox="0 0 140 140" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
                        <circle cx="70" cy="70" r="60" fill="none" stroke="var(--border)" strokeWidth={isTvMode ? 16 : 14} />
                        <circle
                          cx="70"
                          cy="70"
                          r="60"
                          fill="none"
                          stroke={onTimeStats.onTimeRate >= 80 ? 'var(--good)' : onTimeStats.onTimeRate >= 60 ? 'var(--warn)' : 'var(--danger)'}
                          strokeWidth={isTvMode ? 16 : 14}
                          strokeDasharray={ringFill(onTimeStats.onTimeRate)}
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
                          textAlign: 'center',
                        }}
                      >
                        <span style={{ fontSize: isTvMode ? 28 : 18, fontWeight: 900, color: onTimeStats.onTimeRate >= 80 ? 'var(--good)' : onTimeStats.onTimeRate >= 60 ? 'var(--warn)' : 'var(--danger)', lineHeight: 1 }}>
                          {onTimeStats.onTimeRate}%
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: isTvMode ? 4 : 2, minWidth: 0, justifyContent: 'center' }}>
                      <span style={{ fontSize: isTvMode ? 13 : 12, fontWeight: 800, color: 'var(--text)' }}>
                        {onTimeStats.onTimeCount} <span style={{ fontSize: isTvMode ? 11.5 : 11, fontWeight: 600, color: 'var(--good)' }}>tepat waktu</span>
                      </span>
                      <span style={{ fontSize: isTvMode ? 11.5 : 10.5, color: onTimeStats.lateCount > 0 ? 'var(--danger)' : 'var(--good)', fontWeight: 700 }}>
                        {onTimeStats.lateCount > 0 ? `⚠️ ${onTimeStats.lateCount} selesai telat (${onTimeStats.lateRate}%)` : '✨ 0 selesai telat (100% disiplin)'}
                      </span>
                      <span style={{ fontSize: isTvMode ? 10 : 9.5, color: 'var(--muted)', lineHeight: 1.2 }}>
                        Dari {onTimeStats.evaluatedPlansCount} plan jatuh tempo dievaluasi
                      </span>
                    </div>
                  </div>
                </div>

                {/* ON-TIME CARD 2: DEVIASI HARI & PERBANDINGAN SELESAI */}
                <div
                  style={{
                    background: 'var(--panel-2)',
                    borderRadius: isTvMode ? 10 : 8,
                    border: '1px solid var(--border)',
                    padding: isTvMode ? '14px 16px' : '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    position: 'relative',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: isTvMode ? 11.5 : 11, fontWeight: 800, color: 'var(--warn)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                        📊 Deviasi Tanggal Pengerjaan
                      </div>
                      <div style={{ fontSize: isTvMode ? 10 : 9.5, color: 'var(--muted)' }}>
                        On-Time vs Plan (Toleransi +7 Hari)
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: isTvMode ? 10 : 9.5,
                        fontWeight: 800,
                        color: 'var(--text)',
                        background: 'rgba(255,255,255,0.08)',
                        padding: '2px 6px',
                        borderRadius: 4,
                        whiteSpace: 'nowrap'
                      }}
                    >
                      Target: {onTimeStats.totalPlans} Unit
                    </span>
                  </div>

                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      gap: isTvMode ? 8 : 4,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: isTvMode ? 26 : 18, fontWeight: 900, color: onTimeStats.lateCount > 0 ? 'var(--warn)' : 'var(--good)', lineHeight: 1 }}>
                        {onTimeStats.lateCount > 0 ? `+${onTimeStats.avgDelayDays} Hari` : '0 Hari'}
                      </span>
                      <span style={{ fontSize: isTvMode ? 12 : 11, fontWeight: 700, color: 'var(--muted)' }}>
                        Rata-rata Keterlambatan
                      </span>
                    </div>

                    {/* DUAL COLOR PROGRESS BAR (ON-TIME HIJAU VS TELAT MERAH) */}
                    <div style={{ height: isTvMode ? 10 : 6, background: 'rgba(239, 68, 68, 0.25)', borderRadius: isTvMode ? 5 : 3, overflow: 'hidden', display: 'flex' }}>
                      <div
                        style={{
                          width: `${onTimeStats.onTimeRate}%`,
                          height: '100%',
                          background: 'var(--good)',
                          borderRadius: onTimeStats.lateCount === 0 ? (isTvMode ? 5 : 3) : '3px 0 0 3px',
                          transition: 'width 0.8s ease'
                        }}
                        title={`Tepat Waktu: ${onTimeStats.onTimeCount} unit (${onTimeStats.onTimeRate}%)`}
                      />
                      <div
                        style={{
                          width: `${onTimeStats.lateRate}%`,
                          height: '100%',
                          background: 'var(--danger)',
                          borderRadius: onTimeStats.onTimeCount === 0 ? (isTvMode ? 5 : 3) : '0 3px 3px 0',
                          transition: 'width 0.8s ease'
                        }}
                        title={`Selesai Telat: ${onTimeStats.lateCount} unit (${onTimeStats.lateRate}%)`}
                      />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: isTvMode ? 10.5 : 9.5, color: 'var(--muted)', lineHeight: 1.2 }}>
                      <span
                        onClick={() => nav(`/performance?status=ontime${timeframe === 'month' ? `&month=${targetMonthPrefix}` : timeframe === 'year' ? `&year=${targetYearPrefix}` : ''}`)}
                        style={{ color: 'var(--good)', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                        title="Klik untuk melihat daftar unit tepat waktu di Plan Service"
                      >
                        🟢 Tepat: {onTimeStats.onTimeCount} ({onTimeStats.onTimeRate}%) ↗
                      </span>
                      <span
                        onClick={() => {
                          if (onTimeStats.lateCount > 0) {
                            nav(`/performance?status=late${timeframe === 'month' ? `&month=${targetMonthPrefix}` : timeframe === 'year' ? `&year=${targetYearPrefix}` : ''}`)
                          }
                        }}
                        style={{ color: onTimeStats.lateCount > 0 ? 'var(--danger)' : 'var(--muted)', fontWeight: 700, cursor: onTimeStats.lateCount > 0 ? 'pointer' : 'default', textDecoration: onTimeStats.lateCount > 0 ? 'underline' : 'none' }}
                        title={onTimeStats.lateCount > 0 ? "Klik untuk melihat daftar unit selesai telat di Plan Service" : ""}
                      >
                        🔴 Telat: {onTimeStats.lateCount} ({onTimeStats.lateRate}%) {onTimeStats.lateCount > 0 ? '↗' : ''}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* BREAKDOWN PEKERJAAN SERVIS (2x2 GRID COMPACT - IKUT MENYESUAIKAN TOGGLE) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: isTvMode ? 7 : 5, paddingTop: isTvMode ? 6 : 4, borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: isTvMode ? 11 : 10.5, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                  {performanceViewMode === 'default' ? '📦 Rincian Pekerjaan Servis' : '⏱️ Rincian Ketepatan Waktu per Tipe Servis'}
                </span>
                <span style={{ fontSize: isTvMode ? 10.5 : 10, color: 'var(--muted)' }}>
                  {performanceViewMode === 'default' ? 'Klik tipe untuk filter' : 'Tepat Waktu vs Selesai Telat'}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isTvMode ? 8 : 6 }}>
                {['FGC', 'PS1', 'PS2', 'PS3'].map((jobKey) => {
                  const stat = jobStats[jobKey] || { total: 0, done: 0 }
                  const onTimeJob = onTimeStats.jobBreakdown[jobKey] || { totalDone: 0, onTime: 0, late: 0 }
                  const pct = stat.total > 0 ? Math.round((stat.done / stat.total) * 100) : 0
                  // Evaluasi SLA: onTime terhadap seluruh yang sudah jatuh tempo (onTime + late)
                  const jobEvaluated = onTimeJob.onTime + onTimeJob.late
                  const onTimePct = jobEvaluated > 0 ? Math.round((onTimeJob.onTime / jobEvaluated) * 100) : 100

                  return (
                    <div
                      key={jobKey}
                      onClick={() => {
                        if (performanceViewMode === 'ontime') {
                          const params = new URLSearchParams({ job: jobKey })
                          if (timeframe === 'month') params.set('month', targetMonthPrefix)
                          if (timeframe === 'year') params.set('year', targetYearPrefix)
                          nav(`/performance?${params.toString()}`)
                        } else {
                          handleDrillDownJob(jobKey)
                        }
                      }}
                      style={{
                        padding: isTvMode ? '7px 10px' : '5px 8px',
                        borderRadius: isTvMode ? 8 : 6,
                        background: 'var(--panel-2)',
                        border: '1px solid var(--border)',
                        cursor: 'pointer',
                        transition: 'all 0.2s',
                      }}
                      className="has-tip"
                      data-tip={performanceViewMode === 'default' 
                        ? `Klik untuk memfilter servis ${jobKey} (${stat.done} selesai dari ${stat.total} target)` 
                        : `${jobKey}: ${onTimeJob.onTime} tepat waktu, ${onTimeJob.late} telat dari ${jobEvaluated} unit jatuh tempo (total target: ${stat.total})`}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isTvMode ? 4 : 3 }}>
                        <span style={{ fontSize: isTvMode ? 12 : 11, fontWeight: 800, color: TYPE_COLOR[jobKey] }}>
                          {jobKey}
                        </span>
                        {performanceViewMode === 'default' ? (
                          <span style={{ fontSize: isTvMode ? 11.5 : 10.5, fontWeight: 700 }}>
                            {stat.done} <span style={{ color: 'var(--muted)', fontWeight: 500 }}>/ {stat.total}</span>
                            <span style={{ fontSize: isTvMode ? 10 : 9.5, color: 'var(--muted)', marginLeft: 3 }}>({pct}%)</span>
                          </span>
                        ) : (
                          <span style={{ fontSize: isTvMode ? 11 : 10, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                            <span style={{ color: 'var(--good)' }}>{onTimeJob.onTime}</span>
                            <span style={{ color: 'var(--muted)' }}>/</span>
                            <span style={{ color: onTimeJob.late > 0 ? 'var(--danger)' : 'var(--text)' }} title={`Dari ${jobEvaluated} jatuh tempo (total target: ${stat.total})`}>{jobEvaluated}</span>
                            <span style={{ fontSize: isTvMode ? 9.5 : 9, color: onTimePct >= 80 ? 'var(--good)' : onTimePct >= 60 ? 'var(--warn)' : 'var(--danger)', marginLeft: 2 }}>
                              ({onTimePct}%)
                            </span>
                          </span>
                        )}
                      </div>
                      <div style={{ height: isTvMode ? 6 : 4, background: 'var(--border)', borderRadius: 3, overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${performanceViewMode === 'default' ? pct : onTimePct}%`,
                            height: '100%',
                            background: performanceViewMode === 'default' ? TYPE_COLOR[jobKey] : (onTimePct >= 80 ? 'var(--good)' : onTimePct >= 60 ? 'var(--warn)' : 'var(--danger)'),
                            borderRadius: 3,
                          }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* KESIAPAN SPARE PART TERHADAP PLAN SERVICE */}
            <div style={{ background: 'var(--panel-2)', borderRadius: 8, border: '1px solid var(--border)', padding: isTvMode ? '11px 13px' : '8px 10px', display: 'flex', flexDirection: 'column', gap: isTvMode ? 7 : 5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: isTvMode ? 11 : 10.5, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                  📦 Kesiapan Spare Part vs Plan Service
                </span>
                <span style={{ fontSize: isTvMode ? 11 : 10, fontWeight: 700, color: 'var(--text)', whiteSpace: 'nowrap' }}>
                  {servicePipeline.activeTotal} Pekerjaan
                </span>
              </div>

              {servicePipeline.activeTotal === 0 ? (
                <span style={{ fontSize: isTvMode ? 10.5 : 9.5, color: 'var(--good)', padding: '4px 0' }}>
                  🎉 Tidak ada pekerjaan tertunda — seluruh plan pada periode ini sudah selesai.
                </span>
              ) : (
                <>
                  {/* Ringkasan utama: % kesiapan part + planned/overdue */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: isTvMode ? 10 : 8, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: isTvMode ? 22 : 19,
                        fontWeight: 850,
                        lineHeight: 1,
                        color: servicePipeline.activeReadyPct >= 70 ? 'var(--good)' : servicePipeline.activeReadyPct >= 40 ? 'var(--warn)' : 'var(--danger)',
                      }}
                      title="Persentase pekerjaan tertunda yang spare part-nya sudah siap"
                    >
                      {servicePipeline.activeReadyPct}%
                    </span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                      <span style={{ fontSize: isTvMode ? 10.5 : 9.5, color: 'var(--muted)', lineHeight: 1.25 }}>
                        Kesiapan material dari <strong style={{ color: 'var(--text)' }}>{servicePipeline.activeTotal}</strong> pekerjaan belum selesai
                      </span>
                      <span style={{ fontSize: isTvMode ? 10 : 9, color: 'var(--muted)', lineHeight: 1.25 }}>
                        {servicePipeline.activePlanned} planned · {servicePipeline.activeOverdue} overdue
                      </span>
                    </div>
                  </div>

                  {/* Stacked bar komposisi pekerjaan tertunda */}
                  <div style={{ display: 'flex', height: isTvMode ? 11 : 7, background: 'var(--border)', borderRadius: isTvMode ? 6 : 4, overflow: 'hidden' }}>
                    {servicePipeline.activeReadyPct > 0 && (
                      <div
                        style={{ width: `${servicePipeline.activeReadyPct}%`, background: 'var(--good)' }}
                        title={`Part Ready: ${servicePipeline.activeReady} pekerjaan (${servicePipeline.activeReadyPct}%)`}
                      />
                    )}
                    {servicePipeline.activePartPendingPct > 0 && (
                      <div
                        style={{ width: `${servicePipeline.activePartPendingPct}%`, background: 'var(--warn)' }}
                        title={`Tunggu Part: ${servicePipeline.activePartPending} pekerjaan (${servicePipeline.activePartPendingPct}%)`}
                      />
                    )}
                  </div>

                  {/* Legend chips kompak */}
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: isMobile ? 6 : 4, marginTop: 1, fontSize: isTvMode ? 10.5 : 9.5 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 3, cursor: 'pointer' }} onClick={() => handleDrillDownReadiness('ready')} title="Lihat daftar pekerjaan dengan part siap">
                      <span style={{ width: isTvMode ? 8 : 6, height: isTvMode ? 8 : 6, borderRadius: 2, background: 'var(--good)' }} />
                      <span style={{ color: 'var(--muted)' }}>Ready:</span> <strong style={{ color: 'var(--good)' }}>{servicePipeline.activeReady}</strong>
                      <span style={{ color: 'var(--muted)' }}>({servicePipeline.activeReadyPct}%)</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 3, cursor: 'pointer' }} onClick={() => handleDrillDownReadiness('not-ready')} title="Lihat daftar pekerjaan yang menunggu part">
                      <span style={{ width: isTvMode ? 8 : 6, height: isTvMode ? 8 : 6, borderRadius: 2, background: 'var(--warn)' }} />
                      <span style={{ color: 'var(--muted)' }}>Tunggu Part:</span> <strong style={{ color: 'var(--warn)' }}>{servicePipeline.activePartPending}</strong>
                      <span style={{ color: 'var(--muted)' }}>({servicePipeline.activePartPendingPct}%)</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                      <span style={{ width: isTvMode ? 8 : 6, height: isTvMode ? 8 : 6, borderRadius: 2, background: 'var(--accent)' }} />
                      <span style={{ color: 'var(--muted)' }}>Planned:</span> <strong>{servicePipeline.activePlanned}</strong>
                      <span style={{ color: 'var(--muted)' }}>({servicePipeline.activePlannedPct}%)</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                      <span style={{ width: isTvMode ? 8 : 6, height: isTvMode ? 8 : 6, borderRadius: 2, background: servicePipeline.activeOverdue > 0 ? 'var(--danger)' : 'var(--border)' }} />
                      <span style={{ color: 'var(--muted)' }}>Overdue:</span> <strong style={{ color: servicePipeline.activeOverdue > 0 ? 'var(--danger)' : 'var(--text)' }}>{servicePipeline.activeOverdue}</strong>
                      <span style={{ color: 'var(--muted)' }}>({servicePipeline.activeOverduePct}%)</span>
                    </div>
                  </div>
                </>
              )}
            </div>

          </section>
        </div>
    </div>
  )

  // --- LAYAR 2 (SWAPPED): Action Board & Mitigasi Risiko Mendesak ---
  const renderSection2 = () => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: isMobile ? '1fr' : (isTvMode ? '1.15fr 1fr' : 'repeat(auto-fit, minmax(420px, 1fr))'),
        gap: 14,
        height: isTvMode ? '100%' : 'auto',
        flex: isTvMode ? 1 : 'none',
        minHeight: 0,
        width: '100%',
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* PANEL 1 (KIRI): DAFTAR ALERT & AKSI TERDEKAT */}
      <section
        className="panel"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: isTvMode ? '14px 16px' : (isMobile ? '12px 14px' : '16px 18px'),
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          height: isTvMode ? '100%' : 'auto',
          flex: isTvMode ? 1 : 'none',
          minHeight: 0,
          justifyContent: 'flex-start',
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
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

        {/* Tab switcher: 1 Baris di semua ukuran layar (Desktop: Icon + Teks + Count; Mobile: Icon + Count) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            background: 'var(--panel-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            padding: 3,
            gap: 3,
            width: '100%',
            boxSizing: 'border-box',
          }}
        >
          <button
            type="button"
            className={`btn small ${alertTab === 'upcoming_30d' ? 'primary' : 'ghost'}`}
            onClick={() => setAlertTab('upcoming_30d')}
            style={{
              fontSize: isMobile ? 11 : 11.5,
              padding: isMobile ? '5px 4px' : '4px 8px',
              fontWeight: 750,
              justifyContent: 'center',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              minWidth: 0,
            }}
            title={`📆 Service H-30 (${reminders.upcoming30d.length})`}
          >
            <span>📆</span>
            {!isMobile && <span className="desktop-only" style={{ marginLeft: 3 }}>H-30</span>}
            <span style={{ marginLeft: 2 }}>({reminders.upcoming30d.length})</span>
          </button>
          <button
            type="button"
            className={`btn small ${alertTab === 'upcoming_7d' ? 'primary' : 'ghost'}`}
            onClick={() => setAlertTab('upcoming_7d')}
            style={{
              fontSize: isMobile ? 11 : 11.5,
              padding: isMobile ? '5px 4px' : '4px 8px',
              fontWeight: 750,
              justifyContent: 'center',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              minWidth: 0,
            }}
            title={`📅 Service H-7 (${reminders.upcoming7d.length})`}
          >
            <span>📅</span>
            {!isMobile && <span className="desktop-only" style={{ marginLeft: 3 }}>H-7</span>}
            <span style={{ marginLeft: 2 }}>({reminders.upcoming7d.length})</span>
          </button>
          <button
            type="button"
            className={`btn small ${alertTab === 'overdue' ? 'primary' : 'ghost'}`}
            onClick={() => setAlertTab('overdue')}
            style={{
              fontSize: isMobile ? 11 : 11.5,
              padding: isMobile ? '5px 4px' : '4px 8px',
              color: alertTab === 'overdue' ? '#fff' : reminders.overdue.length > 0 ? 'var(--danger)' : undefined,
              fontWeight: 750,
              justifyContent: 'center',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              minWidth: 0,
            }}
            title={`⚡ Service Overdue (${reminders.overdue.length})`}
          >
            <span>⚡</span>
            {!isMobile && <span className="desktop-only" style={{ marginLeft: 3 }}>Overdue</span>}
            <span style={{ marginLeft: 2 }}>({reminders.overdue.length})</span>
          </button>
          <button
            type="button"
            className={`btn small ${alertTab === 'end_warranty' ? 'primary' : 'ghost'}`}
            onClick={() => setAlertTab('end_warranty')}
            style={{
              fontSize: isMobile ? 11 : 11.5,
              padding: isMobile ? '5px 4px' : '4px 8px',
              fontWeight: 750,
              color: alertTab === 'end_warranty' ? '#fff' : reminders.endWarrantyCount > 0 ? 'var(--warn)' : undefined,
              justifyContent: 'center',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              minWidth: 0,
            }}
            title={`🛡️ End Warranty (${reminders.endWarrantyCount})`}
          >
            <span>🛡️</span>
            {!isMobile && <span className="desktop-only" style={{ marginLeft: 3 }}>Garansi</span>}
            <span style={{ marginLeft: 2 }}>({reminders.endWarrantyCount})</span>
          </button>
        </div>

        {/* Alert Preview List */}
        <div
          className="alert-preview-list"
          ref={alertListRef}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            flex: isTvMode ? 1 : 'none',
            minHeight: 0,
            overflowY: isTvMode ? 'auto' : 'visible',
            paddingRight: isTvMode ? 4 : 0,
          }}
        >
          {(() => {
            const listLimit = alertLimit

            if (alertTab === 'end_warranty') {
              const list = reminders.endWarrantyAlerts.slice(0, listLimit)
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
                    flexDirection: isMobile ? 'column' : 'row',
                    alignItems: isMobile ? 'stretch' : 'center',
                    justifyContent: 'space-between',
                    padding: isMobile ? '9px 11px' : '8px 10px',
                    background: 'var(--panel-2)',
                    border: '1px solid var(--border)',
                    borderLeft: '4px solid var(--warn)',
                    borderRadius: 8,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    gap: isMobile ? 6 : 8,
                    boxShadow: 'var(--shadow-xs)',
                  }}
                  title="Klik untuk buka data End Warranty di Modal Notifikasi"
                >
                  {isMobile ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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
                          <strong style={{ fontSize: 12.5, color: 'var(--text)', wordBreak: 'break-word' }}>
                            {item.unit.model} · <span style={{ fontFamily: 'var(--font-mono)' }}>{item.unit.serial}</span>
                          </strong>
                        </div>

                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--warn)' }}>
                            {fmt(item.warrantyEndDate)}
                          </div>
                          <div style={{ fontSize: 9.5, color: 'var(--warn)', fontWeight: 750 }}>
                            {item.urgencyLabel}
                          </div>
                        </div>
                      </div>

                      <div style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'baseline', gap: 4, flexWrap: 'wrap', lineHeight: 1.35 }}>
                        <span style={{ color: 'var(--text)', fontWeight: 650 }}>{item.customer?.name || 'Customer'}</span>
                        {(item.unit.location || item.unit.areaZone) && (
                          <span style={{ color: 'var(--muted)' }}>· 📍 {item.unit.location || item.unit.areaZone}</span>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1, overflow: 'hidden' }}>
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
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <strong style={{ fontSize: 12, color: 'var(--text)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.unit.model} · <span style={{ fontFamily: 'var(--font-mono)' }}>{item.unit.serial}</span>
                          </strong>
                          <span style={{ fontSize: 10.5, color: 'var(--muted)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
                    </>
                  )}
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

            const list = rawList.slice(0, listLimit)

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
                    flexDirection: isMobile ? 'column' : 'row',
                    alignItems: isMobile ? 'stretch' : 'center',
                    justifyContent: 'space-between',
                    padding: isMobile ? '9px 11px' : '8px 12px',
                    background: 'var(--panel-2)',
                    border: `1px solid ${isLate ? 'var(--danger)' : 'var(--border)'}`,
                    borderRadius: 8,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    gap: isMobile ? 6 : 10,
                    overflow: 'hidden',
                  }}
                  title="Klik untuk buka detail & aksi di Modal Alert & Notifikasi"
                >
                  {isMobile ? (
                    <>
                      {/* BARIS 1 (MOBILE): Header - Jenis Servis + Unit Model/Serial + Tanggal + Urgensi */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1, minWidth: 0 }}>
                          <span className={`up-badge type-${tone}`} style={{ fontSize: 10, padding: '2px 6px', fontWeight: 800, flexShrink: 0 }}>
                            {jobType}
                          </span>
                          <span style={{ fontSize: 13, color: 'var(--text)', fontWeight: 800, wordBreak: 'break-word', lineHeight: 1.25 }}>
                            {u ? `${u.model} · ${u.serial}` : p.unitId || 'Unit'}
                          </span>
                        </div>

                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 850, color: isLate ? 'var(--danger)' : 'var(--text)', lineHeight: 1.2 }}>
                            {fmt(pDate)}
                          </div>
                          <div
                            style={{
                              fontSize: 9.5,
                              fontWeight: 800,
                              color: isLate ? 'var(--danger)' : 'var(--accent)',
                              marginTop: 2,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {item.urgencyLabel}
                          </div>
                        </div>
                      </div>

                      {/* BARIS 2 (MOBILE): Customer & Site Lokasi (TIDAK terpotong, wrap secara alami) */}
                      <div style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'baseline', gap: 4, flexWrap: 'wrap', lineHeight: 1.35 }}>
                        <span style={{ color: 'var(--text)', fontWeight: 650 }}>🏢 {cName}</span>
                        {(u?.areaZone || u?.location) && (
                          <span style={{ color: 'var(--muted)' }}>· 📍 {u?.areaZone || u?.location}</span>
                        )}
                      </div>

                      {/* BARIS 3 (MOBILE): Teknisi & Status Kesiapan Part (TIDAK terpotong) */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          paddingTop: 5,
                          borderTop: '1px dashed var(--border-subtle, rgba(148, 163, 184, 0.25))',
                          marginTop: 2,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ fontSize: 10.5, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, flex: 1 }}>
                          <span>👨‍🔧</span>
                          <span style={{ color: mName ? 'var(--text)' : 'var(--muted)', fontWeight: mName ? 700 : 500, wordBreak: 'break-word' }}>
                            {mName || 'Belum ditugaskan'}
                          </span>
                        </div>
                        <div style={{ flexShrink: 0 }}>
                          {isPartReady ? (
                            <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 4, background: 'rgba(16, 185, 129, 0.12)', color: 'var(--good)', fontWeight: 750, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <span>🟢</span> <span>Part Ready</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                const serialNum = (u?.serial || p.serial || '').trim()
                                if (serialNum) {
                                  e.stopPropagation()
                                  nav(`/parts?sn=${encodeURIComponent(serialNum)}`)
                                }
                              }}
                              title={u?.serial || p.serial ? `Klik untuk buka Spare Part (Filter SN: ${u?.serial || p.serial})` : undefined}
                              style={{
                                background: 'rgba(239, 68, 68, 0.12)',
                                border: 'none',
                                borderRadius: 4,
                                padding: '2px 7px',
                                color: 'var(--danger)',
                                fontSize: 10,
                                fontWeight: 750,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                cursor: (u?.serial || p.serial) ? 'pointer' : 'default',
                              }}
                            >
                              <span>📦</span> <span>Part Pending</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* DESKTOP KOLOM 1: Badge + Unit Model/Serial + Customer/Site */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1.3, minWidth: 0 }}>
                        <span className={`up-badge type-${tone}`} style={{ minWidth: 38, textAlign: 'center', fontSize: 10, padding: '2px 5px', flexShrink: 0 }}>
                          {jobType}
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <strong style={{ fontSize: 12.5, color: 'var(--text)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {u ? `${u.model} · ${u.serial}` : p.unitId || 'Unit'}
                          </strong>
                          <span style={{ fontSize: 11, color: 'var(--muted)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {cName} · 📍 {u?.areaZone || u?.location || 'Site'}
                          </span>
                        </div>
                      </div>

                      {/* DESKTOP KOLOM 2: Teknisi & Part Status */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, justifyContent: 'flex-start', minWidth: 0 }}>
                        <span style={{ fontSize: 11, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          Teknisi: <strong style={{ color: 'var(--text)' }}>{mName || 'Belum diassign'}</strong>
                        </span>
                        {isPartReady ? (
                          <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 4, background: 'rgba(16, 185, 129, 0.12)', color: 'var(--good)', fontWeight: 750, flexShrink: 0 }}>
                            🟢 Part Ready
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              const serialNum = (u?.serial || p.serial || '').trim()
                              if (serialNum) {
                                e.stopPropagation()
                                nav(`/parts?sn=${encodeURIComponent(serialNum)}`)
                              }
                            }}
                            title={u?.serial || p.serial ? `Klik untuk buka Spare Part (Filter SN: ${u?.serial || p.serial})` : undefined}
                            style={{
                              background: 'rgba(239, 68, 68, 0.12)',
                              border: 'none',
                              borderRadius: 4,
                              padding: '2px 7px',
                              color: 'var(--danger)',
                              fontSize: 10,
                              fontWeight: 750,
                              cursor: (u?.serial || p.serial) ? 'pointer' : 'default',
                              flexShrink: 0,
                            }}
                          >
                            📦 Part Pending
                          </button>
                        )}
                      </div>

                      {/* DESKTOP KOLOM 3: Tanggal (Single Date) & Urgensi */}
                      <div style={{ textAlign: 'right', flexShrink: 0, minWidth: 100 }}>
                        <div style={{ fontSize: 12, fontWeight: 800, color: isLate ? 'var(--danger)' : 'var(--text)' }}>
                          {fmt(pDate)}
                        </div>
                        <div style={{ fontSize: 10.5, color: isLate ? 'var(--danger)' : 'var(--muted)', fontWeight: isLate ? 750 : 600 }}>
                          {item.urgencyLabel}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )
            })
          })()}
        </div>

        {/* Footer info */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 10.5,
            color: 'var(--muted)',
            paddingTop: 4,
            borderTop: '1px solid var(--border)',
            marginTop: isTvMode ? 'auto' : 0,
          }}
        >
          <span>
            {(() => {
              const listLimit = alertLimit
              const total =
                alertTab === 'end_warranty'
                  ? reminders.endWarrantyCount
                  : (alertTab === 'overdue'
                      ? reminders.overdue
                      : alertTab === 'today'
                      ? reminders.today
                      : alertTab === 'upcoming_30d'
                      ? reminders.upcoming30d
                      : reminders.upcoming7d
                    ).length
              const shown = Math.min(listLimit, total)
              return `Menampilkan ${shown} ${total > shown ? `dari ${total} ` : ''}item ${
                alertTab === 'end_warranty' ? 'garansi terdekat' : 'mendesak'
              }`
            })()}
          </span>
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
          padding: isTvMode ? '16px 18px' : (isMobile ? '12px 14px' : '16px 18px'),
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          height: isTvMode ? '100%' : 'auto',
          flex: isTvMode ? 1 : 'none',
          minHeight: 0,
          justifyContent: 'flex-start',
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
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
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: 8 }}>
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
            title={`Total beban unit riil: ${capacityOverview.totalActivePlans} plan aktif ÷ ${capacityOverview.totalMechanics} teknisi = ${capacityOverview.avgLoadPerMech} plan/orang (${capacityOverview.avgAssignedLoad} sudah dialokasikan)`}
          >
            <span style={{ fontSize: 9.5, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>Rata Beban Riil</span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 15, color: 'var(--accent)' }}>{capacityOverview.avgLoadPerMech}/org</strong>
              <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>({capacityOverview.avgAssignedLoad} dialokasi)</span>
            </div>
          </div>
          <div
            onClick={openUnassignedPlans}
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

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            flex: isTvMode ? 1 : 'none',
            minHeight: 0,
            overflowY: isTvMode ? 'auto' : 'visible',
            paddingRight: isTvMode ? 4 : 0,
          }}
        >
          {/* UNASSIGNED WARNING BANNER */}
          {capacityOverview.unassignedPlans > 0 && (
            <div
              onClick={openUnassignedPlans}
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
                  onClick={() => {
                    const params = new URLSearchParams({ mechanic: m.mId, status: 'active' })
                    if (timeframe === 'year') params.set('year', String(selectedYear))
                    else if (timeframe === 'month') params.set('month', `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`)
                    nav(`/plans?${params.toString()}`)
                  }}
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
    const effectiveSkuPageSize = isTvMode && skuPageSize !== 'all' && skuPageSize > 25 ? 20 : skuPageSize
    const totalSkuPages = effectiveSkuPageSize === 'all' ? 1 : Math.max(1, Math.ceil(totalDemandedSkuCount / (effectiveSkuPageSize as number)))
    const validSkuPage = Math.max(1, Math.min(skuPage, totalSkuPages))
    const skusToShow = effectiveSkuPageSize === 'all'
      ? demandedParts
      : demandedParts.slice((validSkuPage - 1) * (effectiveSkuPageSize as number), validSkuPage * (effectiveSkuPageSize as number))

    const effectiveUnitPageSize = isTvMode && unitPageSize !== 'all' && unitPageSize > 25 ? 16 : unitPageSize
    const totalUnitPages = effectiveUnitPageSize === 'all' ? 1 : Math.max(1, Math.ceil(sortedPlansForParts.length / (effectiveUnitPageSize as number)))
    const validUnitPage = Math.max(1, Math.min(unitPage, totalUnitPages))
    const partsToShow = effectiveUnitPageSize === 'all'
      ? sortedPlansForParts
      : sortedPlansForParts.slice((validUnitPage - 1) * (effectiveUnitPageSize as number), validUnitPage * (effectiveUnitPageSize as number))

    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? '1fr' : (isTvMode ? '1.15fr 1fr' : 'repeat(auto-fit, minmax(420px, 1fr))'),
          gap: 14,
          height: isTvMode ? '100%' : 'auto',
          alignItems: 'stretch',
          flex: isTvMode ? 1 : 'none',
          minHeight: 0,
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
        }}
      >
        {/* PANEL 1: DASHBOARD KESIAPAN SPARE PART & DIAGRAM */}
        <section
          className="panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: isTvMode ? '14px 16px' : (isMobile ? '12px 14px' : '16px 18px'),
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
            height: isMobile ? 'auto' : '100%',
            flex: 1,
            minHeight: isTvMode ? 0 : (isMobile ? 'auto' : '620px'),
            justifyContent: 'flex-start',
            width: '100%',
            maxWidth: '100%',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 18 }}>📦</span>
              <div>
                <h3 style={{ margin: 0, fontSize: isTvMode ? 14.5 : 14, fontWeight: 800, color: 'var(--text)' }}>
                  Kesiapan Spare Part Plan Service
                </h3>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                  Dashboard ketersediaan material suku cadang · {timeframe === 'month' ? `${MONTH_NAMES_ID[selectedMonth]} ${selectedYear}` : timeframe === 'year' ? `Tahun ${selectedYear}` : 'Semua Data'} ({hasActiveChartFilters ? `${filteredPlansForParts.length} dari ${sparePartPlans.length} plan terfilter` : `${sparePartPlans.length} plan aktif`})
                </span>
              </div>
            </div>
            <button
              type="button"
              className="btn primary small"
              onClick={() => handleNavigateToParts()}
              style={{ fontSize: 11, padding: '4px 10px', fontWeight: 750, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              title="Buka menu Spare Part lengkap"
            >
              <span>📦</span>
              <span>Buka Menu Spare Part →</span>
            </button>
          </div>

          {/* DIAGRAM DASHBOARD KESIAPAN SPARE PART INTERAKTIF */}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            <PartsDashboardCharts
              plans={sparePartPlans}
              isCompact={true}
              fillHeight={true}
              readinessFilter={chartReadinessFilter}
              onReadinessFilterChange={setChartReadinessFilter}
              customerFilter={chartCustomerFilter}
              onCustomerFilterChange={setChartCustomerFilter}
              periodFilter={chartPeriodFilter}
              onPeriodFilterChange={setChartPeriodFilter}
              jobFilter={[]}
              onJobFilterChange={() => {}}
              serviceJobFilter={chartJobFilter}
              onServiceJobFilterChange={setChartJobFilter}
              onResetFilters={handleResetChartFilters}
              hasActiveFilters={hasActiveChartFilters}
              urgentPlanIds={urgentPlanIds}
            />
          </div>
        </section>

        {/* PANEL 2: REDISAIN DAFTAR UNIT PENDING KRITIS / MATRIKS SUKU CADANG (DRILLDOWN TERSINKRONISASI) */}
        <section
          className="panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: isTvMode ? '14px 16px' : (isMobile ? '12px 14px' : '16px 18px'),
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
            height: isMobile ? 'auto' : '100%',
            flex: 1,
            minHeight: isTvMode ? 0 : (isMobile ? 'auto' : '620px'),
            justifyContent: 'flex-start',
            width: '100%',
            maxWidth: '100%',
            boxSizing: 'border-box',
          }}
        >
          {/* Header Panel with View Switcher */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 18 }}>{partViewMode === 'units' ? '🚜' : '⚙️'}</span>
              <div>
                <h3 style={{ margin: 0, fontSize: isTvMode ? 14.5 : 14, fontWeight: 800, color: 'var(--text)' }}>
                  {partViewMode === 'units'
                    ? chartReadinessFilter.length === 1 && chartReadinessFilter.includes('ready')
                      ? 'Daftar Unit Part Ready (Siap Servis)'
                      : chartReadinessFilter.length === 1 && chartReadinessFilter.includes('not-ready')
                      ? 'Daftar Unit Part Belum Siap (0%)'
                      : chartReadinessFilter.length === 1 && chartReadinessFilter.includes('partial')
                      ? 'Daftar Unit Part Siap Sebagian (Parsial)'
                      : hasActiveChartFilters
                      ? 'Daftar Unit Rencana Servis (Terfilter)'
                      : 'Daftar Unit Rencana Servis'
                    : 'Kebutuhan Spare part sesuai Plan service'}
                </h3>
                <span style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {partViewMode === 'units' ? (
                    <span>
                      Jumlah Unit: <strong style={{ color: 'var(--text)' }}>{sortedPlansForParts.length} unit</strong>
                      {effectiveUnitPageSize !== 'all' && sortedPlansForParts.length > effectiveUnitPageSize && (
                        <span style={{ color: 'var(--muted)' }}> (Hal {validUnitPage}/{totalUnitPages})</span>
                      )}
                    </span>
                  ) : (
                    <span>
                      Jumlah SKU: <strong style={{ color: 'var(--text)' }}>{totalDemandedSkuCount} SKU</strong> &nbsp;·&nbsp;{' '}
                      Jumlah Item Keseluruhan: <strong style={{ color: 'var(--accent)' }}>{totalDemandedItemQty.toLocaleString()} pcs</strong>
                      {effectiveSkuPageSize !== 'all' && totalDemandedSkuCount > effectiveSkuPageSize && (
                        <span style={{ color: 'var(--muted)' }}> (Hal {validSkuPage}/{totalSkuPages})</span>
                      )}
                    </span>
                  )}
                  {hasActiveChartFilters && (
                    <button
                      type="button"
                      onClick={handleResetChartFilters}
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
                      ✕ Reset Filter Diagram
                    </button>
                  )}
                </span>
              </div>
            </div>

            {/* View Mode Toggle Switcher */}
            <div style={{ display: 'inline-flex', padding: 2, background: 'var(--panel-2)', borderRadius: 8, border: '1px solid var(--border)', gap: 2 }}>
              <button
                type="button"
                onClick={() => setPartViewMode('skus')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 8px',
                  borderRadius: 6,
                  border: 'none',
                  background: partViewMode === 'skus' ? 'var(--accent)' : 'transparent',
                  color: partViewMode === 'skus' ? '#fff' : 'var(--muted)',
                  fontSize: 11,
                  fontWeight: 750,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
                title="Tampilkan daftar kebutuhan spare part sesuai plan service (PN, Deskripsi, Qty)"
              >
                <span>⚙️</span>
                <span>Per Suku Cadang</span>
                <span
                  style={{
                    fontSize: 9.5,
                    padding: '0 5px',
                    borderRadius: 10,
                    background: partViewMode === 'skus' ? 'rgba(255, 255, 255, 0.25)' : 'var(--panel)',
                    color: partViewMode === 'skus' ? '#fff' : 'var(--text)',
                  }}
                >
                  {demandedParts.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPartViewMode('units')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 8px',
                  borderRadius: 6,
                  border: 'none',
                  background: partViewMode === 'units' ? 'var(--accent)' : 'transparent',
                  color: partViewMode === 'units' ? '#fff' : 'var(--muted)',
                  fontSize: 11,
                  fontWeight: 750,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
                title="Tampilkan rincian per unit yang butuh suku cadang"
              >
                <span>🚜</span>
                <span>Per Unit</span>
                <span
                  style={{
                    fontSize: 9.5,
                    padding: '0 5px',
                    borderRadius: 10,
                    background: partViewMode === 'units' ? 'rgba(255, 255, 255, 0.25)' : 'var(--panel)',
                    color: partViewMode === 'units' ? '#fff' : 'var(--text)',
                  }}
                >
                  {sortedPlansForParts.length}
                </span>
              </button>
            </div>
          </div>

          {/* Active Filter Synchronization Status Bar */}
          {hasActiveChartFilters && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '5px 10px',
                background: 'rgba(37, 99, 235, 0.08)',
                border: '1px solid rgba(37, 99, 235, 0.22)',
                borderRadius: 6,
                fontSize: 10.5,
                color: 'var(--text)',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 750, color: 'var(--accent)' }}>⚡ Filter Diagram:</span>
                {chartReadinessFilter.map((r) => (
                  <span
                    key={r}
                    style={{
                      padding: '1px 6px',
                      borderRadius: 4,
                      fontSize: 9.5,
                      fontWeight: 700,
                      background: r === 'ready' ? 'rgba(16, 185, 129, 0.15)' : r === 'partial' ? 'rgba(245, 158, 11, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                      color: r === 'ready' ? 'var(--good)' : r === 'partial' ? 'var(--warn)' : 'var(--danger)',
                    }}
                  >
                    {r === 'ready' ? '🟢 100% Ready' : r === 'partial' ? '🟡 Parsial' : '🔴 Belum Siap'}
                  </span>
                ))}
                {chartCustomerFilter.map((c) => (
                  <span
                    key={c}
                    style={{
                      padding: '1px 6px',
                      borderRadius: 4,
                      fontSize: 9.5,
                      fontWeight: 700,
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      color: 'var(--text)',
                    }}
                  >
                    🏢 {c}
                  </span>
                ))}
                {chartPeriodFilter.map((p) => (
                  <span
                    key={p}
                    style={{
                      padding: '1px 6px',
                      borderRadius: 4,
                      fontSize: 9.5,
                      fontWeight: 700,
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      color: 'var(--text)',
                    }}
                  >
                    📅 {p}
                  </span>
                ))}
                {chartJobFilter.map((j) => (
                  <span
                    key={j}
                    style={{
                      padding: '1px 6px',
                      borderRadius: 4,
                      fontSize: 9.5,
                      fontWeight: 700,
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      color: 'var(--text)',
                    }}
                  >
                    🔧 {j}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={handleResetChartFilters}
                className="btn ghost small"
                style={{ fontSize: 9.5, padding: '1px 6px', height: 'auto', color: 'var(--danger)' }}
              >
                ✕ Reset
              </button>
            </div>
          )}

          {/* LIST CONTAINER (VIEW 1: PER UNIT ATAU VIEW 2: PER SUKU CADANG) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              flex: 1,
              minHeight: 0,
            }}
          >
            {/* VIEW 1: PER UNIT */}
            {partViewMode === 'units' && (
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: 8 }}>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: isTvMode ? 6 : 10,
                    flex: 1,
                    minHeight: 0,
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
                      padding: isTvMode ? '6px 10px' : '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: isTvMode ? 4 : 8,
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {/* Top Line: Unit Model, Job, Status, Urgency */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 2 }}>
                          <strong style={{ fontSize: isTvMode ? 12 : 13, color: 'var(--text)' }}>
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
                        <div style={{ fontSize: isTvMode ? 10.5 : 11, color: 'var(--muted)' }}>
                          🏢 <strong>{cName}</strong> · 📍 {p.zone || u?.areaZone || u?.location || 'Site Pelanggan'}
                        </div>
                      </div>

                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <span
                          style={{
                            fontSize: isTvMode ? 10.5 : 11,
                            color: statusTextColor,
                            fontWeight: 800,
                            display: 'block',
                          }}
                        >
                          {statusBadgeText}
                        </span>
                        <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>
                          Target: {fmt(d)}
                        </span>
                      </div>
                    </div>

                    {/* Material / Parts Needed Breakdown Box */}
                    <div
                      style={{
                        background: 'var(--panel)',
                        borderRadius: 6,
                        padding: isTvMode ? '4px 6px' : '6px 8px',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: isTvMode ? 2 : 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 9.5, color: 'var(--muted)', fontWeight: 700 }}>
                        <span>Kebutuhan Material Part ({p.parts.length} SKU · {p.totalQty} Pcs):</span>
                        <span style={{ fontSize: 9 }}>
                          {p.parts.filter((pt) => (pt.support || '').toUpperCase().includes('BP') || (pt.support || '').toUpperCase().includes('BINA')).length} Support BP · {p.parts.filter((pt) => (pt.support || '').toUpperCase().includes('CUST') || (pt.support || '').toUpperCase().includes('PELANGGAN')).length} Support Cust
                        </span>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: isTvMode ? 2 : 3 }}>
                        {p.parts.slice(0, 3).map((pt, idx) => {
                          const isCust = (pt.support || '').toUpperCase().includes('CUST') || (pt.support || '').toUpperCase().includes('PELANGGAN')
                          return (
                            <div
                              key={`${pt.material}-${idx}`}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                fontSize: isTvMode ? 10 : 10.5,
                                padding: isTvMode ? '1px 3px' : '2px 4px',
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
                                    fontSize: 8.5,
                                    fontWeight: 800,
                                    padding: '0 3px',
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
                          <span style={{ fontSize: 9, color: 'var(--muted)', fontStyle: 'italic', paddingLeft: 4 }}>
                            + {p.parts.length - 3} material suku cadang lainnya...
                          </span>
                        )}
                        {p.parts.length === 0 && (
                          <span style={{ fontSize: 9.5, color: 'var(--muted)', fontStyle: 'italic', padding: '2px 4px' }}>
                            Belum ada item matrix parts terasosiasi
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Actions footer */}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6, paddingTop: isTvMode ? 1 : 2 }}>
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => nav(`/plans?unit=${encodeURIComponent(u?.serial || p.plan.unitId)}`)}
                        style={{ fontSize: 10, padding: '1px 6px' }}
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
                        style={{ fontSize: 10, padding: '1px 8px', fontWeight: 750 }}
                      >
                        Periksa di Spare Part →
                      </button>
                    </div>
                  </div>
                )
              })}
                </div>

                {/* PAGINATION BAR UNTUK UNIT */}
                {sortedPlansForParts.length > 0 && (
                  <PaginationBar
                    page={validUnitPage}
                    pageSize={effectiveUnitPageSize}
                    totalCount={sortedPlansForParts.length}
                    itemLabel="unit rencana servis"
                    pageSizeOptions={[3, 10, 16, 25, 50, 'all']}
                    onPageChange={(p) => setUnitPage(p)}
                    onPageSizeChange={(s) => {
                      setUnitPageSize(s)
                      setUnitPage(1)
                    }}
                  />
                )}
              </div>
            )}

            {/* VIEW 2: PER SUKU CADANG (TABEL GAYA EXCEL SPREADSHEET) */}
            {partViewMode === 'skus' && (
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  overflow: 'hidden',
                  background: 'var(--panel)',
                  display: 'flex',
                  flexDirection: 'column',
                  flex: 1,
                  minHeight: 0,
                }}
              >
                <div style={{ overflowX: 'auto', overflowY: 'auto', flex: 1, minHeight: 0 }}>
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      fontSize: isTvMode ? 11 : 12,
                      textAlign: 'left',
                    }}
                  >
                    <thead
                      style={{
                        background: 'var(--panel-2)',
                        borderBottom: '1px solid var(--border)',
                        position: 'sticky',
                        top: 0,
                        zIndex: 2,
                      }}
                    >
                    <tr>
                      <th
                        style={{
                          width: isTvMode ? 28 : 34,
                          padding: isTvMode ? '5px 4px' : '6px 6px',
                          textAlign: 'center',
                          borderRight: '1px solid var(--border)',
                          fontWeight: 800,
                          color: 'var(--muted)',
                          fontSize: 10,
                          userSelect: 'none',
                        }}
                      >
                        #
                      </th>
                      <th
                        onClick={() => setSkuSortKey('pn')}
                        style={{
                          width: isTvMode ? 160 : 190,
                          padding: isTvMode ? '5px 8px' : '6px 10px',
                          borderRight: '1px solid var(--border)',
                          fontWeight: 800,
                          cursor: 'pointer',
                          userSelect: 'none',
                          color: skuSortKey === 'pn' ? 'var(--accent)' : 'inherit',
                        }}
                        title="Klik untuk mengurutkan berdasarkan Part Number (Default: BP Biru dahulu, lalu PN)"
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                          <span>PN {skuSortKey === 'pn' ? '▲' : ''}</span>
                          <span style={{ fontSize: 9, color: 'var(--muted)', fontWeight: 650, textTransform: 'none' }}>
                            (<strong style={{ color: '#2563eb' }}>BP: Biru</strong> · <strong style={{ color: 'var(--text)' }}>Cust: Hitam</strong>)
                          </span>
                        </div>
                      </th>
                      <th
                        style={{
                          padding: isTvMode ? '5px 8px' : '6px 10px',
                          borderRight: '1px solid var(--border)',
                          fontWeight: 800,
                          color: 'var(--muted)',
                          fontSize: isTvMode ? 10 : 10.5,
                          textTransform: 'uppercase',
                          letterSpacing: '0.3px',
                        }}
                      >
                        Deskripsi Part
                      </th>
                      <th
                        style={{
                          width: isTvMode ? 115 : 135,
                          padding: isTvMode ? '5px 8px' : '6px 10px',
                          textAlign: 'right',
                          fontWeight: 800,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                          <span
                            onClick={() => setSkuSortKey('qty')}
                            style={{
                              cursor: 'pointer',
                              userSelect: 'none',
                              color: skuSortKey === 'qty' ? 'var(--accent)' : 'inherit',
                              fontSize: isTvMode ? 10 : 10.5,
                              textTransform: 'uppercase',
                              letterSpacing: '0.3px',
                            }}
                            title="Klik untuk mengurutkan berdasarkan Qty terbanyak"
                          >
                            Qty {skuSortKey === 'qty' ? '▼' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyAllSkus}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              padding: '1px 6px',
                              background: copiedAll ? 'rgba(16, 185, 129, 0.15)' : 'var(--panel)',
                              border: `1px solid ${copiedAll ? 'var(--good)' : 'var(--border)'}`,
                              borderRadius: 4,
                              color: copiedAll ? 'var(--good)' : 'var(--accent)',
                              fontSize: 9.5,
                              fontWeight: 750,
                              cursor: 'pointer',
                              transition: 'all 0.15s ease',
                            }}
                            title="Salin seluruh data daftar suku cadang ke clipboard"
                          >
                            <span>{copiedAll ? '✓' : '📋'}</span>
                            <span>{copiedAll ? 'Tersalin' : 'Salin Semua'}</span>
                          </button>
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {skusToShow.map((item, idx) => {
                      const isBp = item.supportBpCount > 0
                      // PN, Desc, Qty semua berwarna biru jika di support BP, hitam jika di support customer
                      const itemColor = isBp ? '#2563eb' : 'var(--text)'
                      const rowBg = isBp
                        ? idx % 2 === 0 ? 'rgba(37, 99, 235, 0.04)' : 'rgba(37, 99, 235, 0.015)'
                        : idx % 2 === 0 ? 'var(--panel)' : 'var(--panel-2)'

                      return (
                        <tr
                          key={item.sku}
                          onClick={() => nav(`/parts?search=${encodeURIComponent(item.sku)}`)}
                          style={{
                            background: rowBg,
                            borderBottom: '1px solid var(--border)',
                            cursor: 'pointer',
                            transition: 'background 0.12s ease',
                          }}
                          title={`Klik untuk melihat detail SKU ${item.sku} (${isBp ? 'Support BP (Biru)' : 'Support Customer (Hitam)'}) di Menu Suku Cadang`}
                        >
                          {/* Kolom 1: No. Baris Excel */}
                          <td
                            style={{
                              padding: isTvMode ? '4px 2px' : '6px 4px',
                              textAlign: 'center',
                              borderRight: '1px solid var(--border)',
                              color: 'var(--muted)',
                              fontWeight: 700,
                              fontSize: isTvMode ? 10 : 10.5,
                              background: 'rgba(0, 0, 0, 0.02)',
                              userSelect: 'none',
                            }}
                          >
                            {effectiveSkuPageSize === 'all' ? idx + 1 : (validSkuPage - 1) * (effectiveSkuPageSize as number) + idx + 1}
                          </td>

                          {/* Kolom 2: Part Number (PN) */}
                          <td
                            style={{
                              padding: isTvMode ? '4px 8px' : '6px 10px',
                              borderRight: '1px solid var(--border)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                              <span
                                style={{
                                  fontFamily: 'monospace',
                                  fontWeight: 800,
                                  fontSize: isTvMode ? 11.5 : 12.5,
                                  color: itemColor,
                                }}
                              >
                                {item.sku}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => handleCopySku(e, item.sku)}
                                style={{
                                  background: copiedSku === item.sku ? 'rgba(16, 185, 129, 0.18)' : 'transparent',
                                  border: `1px solid ${copiedSku === item.sku ? 'var(--good)' : 'transparent'}`,
                                  color: copiedSku === item.sku ? 'var(--good)' : isBp ? '#2563eb' : 'var(--muted)',
                                  borderRadius: 3,
                                  padding: '1px 4px',
                                  fontSize: 10,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  flexShrink: 0,
                                  transition: 'all 0.15s ease',
                                }}
                                title={`Salin Part Number: ${item.sku}`}
                              >
                                {copiedSku === item.sku ? (
                                  <span style={{ fontSize: 9.5, fontWeight: 800, color: 'var(--good)' }}>✓</span>
                                ) : (
                                  <span style={{ fontSize: 10, opacity: 0.65 }}>📋</span>
                                )}
                              </button>
                            </div>
                          </td>

                          {/* Kolom 3: Deskripsi Part */}
                          <td
                            style={{
                              padding: isTvMode ? '4px 8px' : '6px 10px',
                              borderRight: '1px solid var(--border)',
                              color: itemColor,
                              fontWeight: 650,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: 0,
                            }}
                            title={item.desc}
                          >
                            {item.desc || '—'}
                          </td>

                          {/* Kolom 4: Qty & Status */}
                          <td
                            style={{
                              padding: isTvMode ? '4px 8px' : '6px 10px',
                              textAlign: 'right',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                              <span style={{ fontSize: isTvMode ? 11.5 : 12.5, fontWeight: 800, color: itemColor }}>
                                {item.qty} {item.uom || 'PC'}
                              </span>
                              {item.pendingQty > 0 ? (
                                <span
                                  title="Not Ready (Belum Siap)"
                                  style={{
                                    fontSize: isTvMode ? 11.5 : 12.5,
                                    lineHeight: 1,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    cursor: 'help',
                                  }}
                                >
                                  🔴
                                </span>
                              ) : (
                                <span
                                  title="Ready (Siap)"
                                  style={{
                                    fontSize: isTvMode ? 11.5 : 12.5,
                                    lineHeight: 1,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    cursor: 'help',
                                  }}
                                >
                                  🟢
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                </div>

                {/* PAGINATION BAR UNTUK SKU MATERIAL */}
                {totalDemandedSkuCount > 0 && (
                  <PaginationBar
                    page={validSkuPage}
                    pageSize={effectiveSkuPageSize}
                    totalCount={totalDemandedSkuCount}
                    itemLabel="SKU material"
                    subLabel={`· ${totalDemandedItemQty.toLocaleString()} total item`}
                    pageSizeOptions={[15, 25, 50, 100, 'all']}
                    onPageChange={(p) => setSkuPage(p)}
                    onPageSizeChange={(s) => {
                      setSkuPageSize(s)
                      setSkuPage(1)
                    }}
                  />
                )}
              </div>
            )}

            {/* EMPTY STATE */}
            {((partViewMode === 'units' && partsToShow.length === 0) || (partViewMode === 'skus' && skusToShow.length === 0)) && (
              hasActiveChartFilters ? (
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
                    Tidak ada data {partViewMode === 'units' ? 'unit' : 'suku cadang'} yang cocok dengan kombinasi filter diagram saat ini
                  </strong>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                    Coba pilih kategori kesiapan, pelanggan, periode, atau pekerjaan lain pada diagram di sebelah kiri.
                  </span>
                  <button
                    type="button"
                    className="btn primary small"
                    onClick={handleResetChartFilters}
                    style={{ fontSize: 11, padding: '5px 14px', marginTop: 4, fontWeight: 750 }}
                  >
                    Reset Filter Diagram ➔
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
    <div className="dash" style={{ minHeight: '100%', height: 'auto', paddingBottom: 40, width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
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
        {!isMobile && (
          <div className="desktop-only" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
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
                Dashboard Monitoring Service
              </h1>
            </div>
          </div>
        )}

        {/* Timeframe & Mode Selector Toolbar (Fixed Layout, No Shift) */}
        <div
          style={{
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
            alignItems: isMobile ? 'stretch' : 'center',
            gap: isMobile ? 8 : 10,
            flexWrap: isMobile ? 'nowrap' : 'wrap',
            marginLeft: isMobile ? 0 : 'auto',
            width: isMobile ? '100%' : 'auto',
            maxWidth: '100%',
            boxSizing: 'border-box',
          }}
        >
          {/* Group: Filter Cabang + Periode Bulan/Tahun */}
          {isMobile ? (
            /* TAMPILAN KHUSUS MOBILE: Bersih, Rapi & Sejajar */
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', boxSizing: 'border-box' }}>
              {isAllBranchesView && (
                <select
                  className="input small"
                  value={selectedBranchFilter}
                  onChange={(e) => setSelectedBranchFilter(e.target.value)}
                  style={{
                    fontWeight: 700,
                    width: '100%',
                    height: 34,
                    boxSizing: 'border-box',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  title="Filter Cabang"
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

              {/* Baris Kontrol: Tombol Periode Sejajar dengan Sub-selector */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
                {/* Timeframe Filter Buttons */}
                <div
                  style={{
                    display: 'inline-flex',
                    background: 'var(--panel-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 2,
                    gap: 2,
                    flex: timeframe === 'all' ? 1 : '0 0 auto',
                    height: 34,
                    boxSizing: 'border-box',
                    alignItems: 'center',
                  }}
                >
                  <button
                    type="button"
                    className={`btn small ${timeframe === 'month' ? 'primary' : 'ghost'}`}
                    onClick={() => setTimeframe('month')}
                    style={{ flex: timeframe === 'all' ? 1 : undefined, padding: '4px 10px', fontSize: 12, height: 28, lineHeight: 1, fontWeight: timeframe === 'month' ? 800 : 600, justifyContent: 'center' }}
                  >
                    📅 Bulan
                  </button>
                  <button
                    type="button"
                    className={`btn small ${timeframe === 'year' ? 'primary' : 'ghost'}`}
                    onClick={() => setTimeframe('year')}
                    style={{ flex: timeframe === 'all' ? 1 : undefined, padding: '4px 10px', fontSize: 12, height: 28, lineHeight: 1, fontWeight: timeframe === 'year' ? 800 : 600, justifyContent: 'center' }}
                  >
                    📆 Tahun
                  </button>
                  <button
                    type="button"
                    className={`btn small ${timeframe === 'all' ? 'primary' : 'ghost'}`}
                    onClick={() => setTimeframe('all')}
                    style={{ flex: timeframe === 'all' ? 1 : undefined, padding: '4px 10px', fontSize: 12, height: 28, lineHeight: 1, fontWeight: timeframe === 'all' ? 800 : 600, justifyContent: 'center' }}
                  >
                    🌐 Semua
                  </button>
                </div>

                {/* Sub-selector Khusus Mobile: Hanya Bulan jika pilih bulan, Hanya Tahun jika pilih tahun */}
                {timeframe === 'month' && (
                  <select
                    className="input small"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    style={{
                      fontWeight: 700,
                      height: 34,
                      padding: '2px 8px',
                      flex: 1,
                      minWidth: 0,
                      borderRadius: 8,
                      boxSizing: 'border-box',
                      fontSize: 12,
                    }}
                    title="Pilih Bulan"
                  >
                    {MONTH_NAMES_ID.map((name, idx) => (
                      <option key={name} value={idx}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}

                {timeframe === 'year' && (
                  <select
                    className="input small"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    style={{
                      fontWeight: 700,
                      height: 34,
                      padding: '2px 8px',
                      flex: 1,
                      minWidth: 0,
                      borderRadius: 8,
                      boxSizing: 'border-box',
                      fontSize: 12,
                    }}
                    title="Pilih Tahun"
                  >
                    {[currentYear - 2, currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                      <option key={yr} value={yr}>
                        Tahun {yr}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          ) : (
            /* TAMPILAN DESKTOP (ASLI & KONSISTEN) */
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'nowrap',
                flexShrink: 0,
                maxWidth: '100%',
                boxSizing: 'border-box',
              }}
            >
              {isAllBranchesView && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <select
                    className="input small"
                    value={selectedBranchFilter}
                    onChange={(e) => setSelectedBranchFilter(e.target.value)}
                    style={{
                      fontWeight: 700,
                      minWidth: 165,
                      height: 32,
                      boxSizing: 'border-box',
                      borderRadius: 8,
                    }}
                    title="Filter Cabang"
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
                </div>
              )}

              {/* Timeframe Filter Buttons (Anchored position) */}
              <div
                style={{
                  display: 'inline-flex',
                  background: 'var(--panel-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: 2,
                  gap: 2,
                  flexShrink: 0,
                  height: 32,
                  boxSizing: 'border-box',
                  alignItems: 'center',
                }}
              >
                <button
                  type="button"
                  className={`btn small ${timeframe === 'month' ? 'primary' : 'ghost'}`}
                  onClick={() => setTimeframe('month')}
                  style={{ padding: '4px 10px', fontSize: 12, height: 26, lineHeight: 1 }}
                >
                  📅 Bulan
                </button>
                <button
                  type="button"
                  className={`btn small ${timeframe === 'year' ? 'primary' : 'ghost'}`}
                  onClick={() => setTimeframe('year')}
                  style={{ padding: '4px 10px', fontSize: 12, height: 26, lineHeight: 1 }}
                >
                  📆 Tahun
                </button>
                <button
                  type="button"
                  className={`btn small ${timeframe === 'all' ? 'primary' : 'ghost'}`}
                  onClick={() => setTimeframe('all')}
                  style={{ padding: '4px 10px', fontSize: 12, height: 26, lineHeight: 1 }}
                >
                  🌐 Semua
                </button>
              </div>

              {/* Dedicated Fixed Container for Sub-selectors (Fixed 225px on desktop to avoid layout shift) */}
              <div
                style={{
                  width: 225,
                  minWidth: 225,
                  display: 'inline-flex',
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
                      style={{ fontWeight: 700, height: 32, padding: '2px 8px', flex: 1.25, minWidth: 110, boxSizing: 'border-box' }}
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
                      style={{ fontWeight: 700, height: 32, padding: '2px 8px', flex: 0.75, minWidth: 80, boxSizing: 'border-box' }}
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
                      style={{ fontWeight: 700, height: 32, padding: '2px 8px', minWidth: 100, boxSizing: 'border-box' }}
                    >
                      {[currentYear - 2, currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                        <option key={yr} value={yr}>
                          Tahun {yr}
                        </option>
                      ))}
                    </select>
                    <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>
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
                      height: 32,
                      display: 'inline-flex',
                      alignItems: 'center',
                      boxSizing: 'border-box',
                    }}
                  >
                    Seluruh Data Operasional
                  </span>
                )}
              </div>
            </div>
          )}

          {!isMobile && (
            <>
              <div className="desktop-only" style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 2px', flexShrink: 0 }} />

              {/* TOMBOL TOGGLE MODE PRESENTASI / TV */}
              <button
                type="button"
                className="btn small has-tip desktop-only"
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
            </>
          )}

        </div>
      </header>

      <div className="content" style={{ display: 'flex', flexDirection: 'column', gap: 18, width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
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
                  {isAllBranchesView && (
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

              {/* All branches selector for HO and Super admin */}
              {isAllBranchesView && (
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
                  {KNOWN_BRANCHES.filter((b) => b.code !== 'HO').map((b) => (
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
