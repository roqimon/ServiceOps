import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { KNOWN_BRANCHES } from '../pocketbase'
import { getReminders, type ReminderItem } from '../reminders'
import { getPlansWithCalculatedParts } from '../partsCalc'
import { getPlanOnTimeStatus } from '../utils/planOnTimeStatus'
import { effDate, cleanModel } from '../rules'
import { todayISO, parseISO, MONTHS, MONTH_NAMES_ID } from '../dates'
import { summarizeReadiness, summarizeMaterials } from '../utils/dashboardSummary'
import { buildStockAliasMap, poolKeyFor } from '../utils/stockAlias'
import {
  IconAlertCircle,
  IconBell,
  IconBox,
  IconCal,
  IconChart,
  IconCheckCircle,
  IconGrid,
  IconMessageSquare,
  IconSettings,
  IconTruck,
  IconWrench,
  IconZap,
  IconBook,
} from '../ui/Icons'
import './dashboard-operational.css'

const routePrefetch: Record<string, () => Promise<unknown>> = {
  '/': () => import('./DashboardWrapper'),
  '/plans': () => import('./Plans'),
  '/units': () => import('./Units'),
  '/parts': () => import('./Parts'),
  '/sourcing': () => import('./Sourcing'),
  '/monitor-wo': () => import('./MonitorWo'),
  '/auto-ticket': () => import('./AutoTicket'),
  '/master?tab=matrix': () => import('./Master'),
  '/settings': () => import('./Settings'),
  '/settings?tab=feedback': () => import('./Settings'),
}
const prefetched = new Set<string>()
function prefetchRoute(href: string) {
  const key = href.split('?')[0]
  const fn = routePrefetch[href] || routePrefetch[key]
  if (!fn || prefetched.has(href)) return
  prefetched.add(href)
  void fn().catch(() => prefetched.delete(href))
}

type Timeframe = 'month' | 'year' | 'all'
type PrioTab = 'overdue' | 'upcoming_7d' | 'upcoming_30d' | 'end_warranty'
type ViewTab = 'overview' | 'performance' | 'parts'

const number = (value: number) => value.toLocaleString('id-ID')
const pctOf = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0)
const pct1 = (part: number, total: number) =>
  total > 0 ? (part / total * 100).toFixed(1).replace('.', ',') : '—'
const fmtDayMonthYear = (iso: string) => {
  const [y, m, day] = (iso || '').slice(0, 10).split('-').map(Number)
  if (!y || !m || !day) return iso || '—'
  return `${String(day).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`
}
const fmtLongDate = (iso: string) => {
  const [y, m, day] = (iso || '').slice(0, 10).split('-').map(Number)
  if (!y || !m || !day) return iso || '—'
  return `${day} ${MONTH_NAMES_ID[m - 1]} ${y}`
}
const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(s => s[0]).join('').toUpperCase()

function InfoDot({ title }: { title: string }) {
  return <span className="dv2-info" title={title} aria-hidden>i</span>
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="dv2-empty">{children}</div>
}

function niceStep(max: number) {
  const raw = Math.max(1, max) / 6
  return [1, 2, 5, 10, 20, 50, 100].find(s => s >= raw) || 100
}

export default function DashboardOperational() {
  const { db } = useApp()
  const nav = useNavigate()
  const { currentBranch, canEdit, branchName } = useAuth()
  const today = todayISO()
  const todayDate = parseISO(today)
  const currentYear = todayDate.getFullYear()
  const currentMonthIdx = todayDate.getMonth()

  const [timeframe, setTimeframe] = useState<Timeframe>('year')
  const [year, setYear] = useState(currentYear)
  const [month, setMonth] = useState(currentMonthIdx)
  const [tab, setTab] = useState<ViewTab>('overview')
  const [prioTab, setPrioTab] = useState<PrioTab>('overdue')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [readyFilter, setReadyFilter] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)

  useEffect(() => { setPage(1) }, [prioTab, query, readyFilter, timeframe, year, month])

  const years = useMemo(() => {
    const set = new Set<number>([currentYear, year])
    for (const plan of db.servicePlans) {
      const y = Number((plan.plannedDate || '').slice(0, 4))
      if (y >= 2000 && y <= 2100) set.add(y)
    }
    return [...set].sort((a, b) => b - a)
  }, [db.servicePlans, currentYear, year])

  const inScopeDate = useMemo(() => {
    const yPrefix = String(year)
    const mPrefix = `${year}-${String(month + 1).padStart(2, '0')}`
    return (iso: string) => {
      if (timeframe === 'all') return true
      if (timeframe === 'month') return (iso || '').startsWith(mPrefix)
      return (iso || '').startsWith(yPrefix)
    }
  }, [timeframe, year, month])

  const scopeLabel = timeframe === 'month'
    ? `${MONTH_NAMES_ID[month]} ${year}`
    : timeframe === 'year'
      ? `Jan–Des ${year}`
      : 'Seluruh periode'

  const plansInScope = useMemo(
    () => db.servicePlans.filter(p => inScopeDate(effDate(db, p, today))),
    [db, inScopeDate, today],
  )

  const stats = useMemo(() => {
    const execMap = new Map<string, string>()
    for (const e of db.serviceExecutions || []) {
      if (e.servicePlanId && e.actualEndDate) execMap.set(e.servicePlanId, e.actualEndDate.slice(0, 10))
    }
    const unitMap = new Map(db.units.map(u => [u.id, u]))
    let onTimeCount = 0
    let lateCount = 0
    let doneLateCount = 0
    let overdueCount = 0
    let pendingCount = 0
    let totalDelayDays = 0
    const jobBreakdown: Record<string, { totalDone: number; onTime: number; late: number }> = {
      FGC: { totalDone: 0, onTime: 0, late: 0 },
      PS1: { totalDone: 0, onTime: 0, late: 0 },
      PS2: { totalDone: 0, onTime: 0, late: 0 },
      PS3: { totalDone: 0, onTime: 0, late: 0 },
    }

    for (const p of plansInScope) {
      const jobKey = (p.serviceType || p.job || 'PS1').trim().toUpperCase()
      if (!jobBreakdown[jobKey]) jobBreakdown[jobKey] = { totalDone: 0, onTime: 0, late: 0 }
      const baselinePlanDate = (p.plannedDate || p.baseDate || '').slice(0, 10)
      if (p.status === 'done') {
        jobBreakdown[jobKey].totalDone += 1
        const actualEnd = (p.completionDate || execMap.get(p.id) || p.plannedDate || '').slice(0, 10)
        let diffDays = 0
        if (actualEnd && baselinePlanDate) {
          diffDays = Math.round((new Date(actualEnd).getTime() - new Date(baselinePlanDate).getTime()) / 86400000)
        }
        if (diffDays > 7) {
          lateCount += 1
          doneLateCount += 1
          jobBreakdown[jobKey].late += 1
          totalDelayDays += Math.max(1, diffDays)
        } else {
          onTimeCount += 1
          jobBreakdown[jobKey].onTime += 1
        }
      } else {
        const pEff = effDate(db, p, today)
        if (pEff < today) {
          lateCount += 1
          overdueCount += 1
          jobBreakdown[jobKey].late += 1
          const base = baselinePlanDate || pEff
          totalDelayDays += Math.max(1, Math.round((new Date(today).getTime() - new Date(base).getTime()) / 86400000))
        } else {
          pendingCount += 1
        }
      }
    }

    const totalPlans = plansInScope.length
    const totalDone = onTimeCount + doneLateCount
    const evaluatedPlansCount = onTimeCount + lateCount
    return {
      totalPlans,
      totalDone,
      onTimeCount,
      lateCount,
      doneLateCount,
      overdueCount,
      pendingCount,
      evaluatedPlansCount,
      avgDelayDays: lateCount > 0 ? (totalDelayDays / lateCount).toFixed(1) : '0',
      jobBreakdown,
    }
  }, [plansInScope, db, today])

  const trend = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, i) => {
      const prefix = `${year}-${String(i + 1).padStart(2, '0')}`
      const mPlans = db.servicePlans.filter(p => effDate(db, p, today).startsWith(prefix))
      const total = mPlans.length
      const isPastMonth = year < currentYear || (year === currentYear && i < currentMonthIdx)
      let onTime = 0
      let late = 0
      let pending = 0
      for (const p of mPlans) {
        const ots = getPlanOnTimeStatus(p, db, today)
        if (ots) {
          if (ots.isOnTime) onTime += 1
          else late += 1
        } else if (p.status === 'done') {
          onTime += 1
        } else if (isPastMonth) {
          late += 1
        } else {
          pending += 1
        }
      }
      return {
        monthIdx: i,
        monthName: MONTHS[i],
        fullName: MONTH_NAMES_ID[i],
        total,
        onTime,
        late,
        pending,
      }
    })
    return { months, maxTotal: Math.max(1, ...months.map(m => m.total)) }
  }, [db, year, today, currentYear, currentMonthIdx])

  const quarters = useMemo(() => [0, 1, 2, 3].map(index => {
    const months = trend.months.slice(index * 3, index * 3 + 3)
    const ontime = months.reduce((sum, m) => sum + m.onTime, 0)
    const evaluated = months.reduce((sum, m) => sum + m.onTime + m.late, 0)
    return { index, ontime, evaluated }
  }), [trend])

  const reminders = useMemo(() => getReminders(db, today), [db, today])

  const readiness = useMemo(() => summarizeReadiness(plansInScope), [plansInScope])

  const materials = useMemo(() => {
    const stock = db.stockPplb || {}
    const alias = buildStockAliasMap(stock)
    const norm = (s: string) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    const transit = new Map<string, number>()
    for (const rec of db.inTransitSnapshot?.records || []) {
      const key = norm(rec.normalizedMaterial || rec.material || '')
      const qty = (rec.deliveries || []).reduce((sum, d) => sum + (d.qty || 0), 0) || rec.totalQty || 0
      transit.set(key, (transit.get(key) || 0) + qty)
    }
    const partPlans = getPlansWithCalculatedParts(db, today)
      .filter(item => item.plan.status !== 'done' && inScopeDate(item.effectiveDate))
    const grouped = summarizeMaterials(partPlans as any)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 3)
    return grouped.map(item => {
      const key = poolKeyFor(stock, alias, item.material)
      const stockQty = Math.max(0, Number(stock[key]?.qty) || 0)
      const allocated = Math.min(item.qty, stockQty)
      return {
        ...item,
        allocated,
        short: Math.max(0, item.qty - stockQty),
        inTransit: transit.get(norm(item.material)) || 0,
      }
    })
  }, [db, today, inScopeDate])

  const readinessRows = [
    { key: 'ready', label: 'Ready', tone: 'green' },
    { key: 'partial', label: 'Partial', tone: 'amber' },
    { key: 'not-ready', label: 'Not ready', tone: 'red' },
  ] as const

  const prioTabs: { key: PrioTab; label: string; count: number }[] = [
    { key: 'overdue', label: 'Overdue', count: reminders.overdue.length },
    { key: 'upcoming_7d', label: 'H-7', count: reminders.upcoming7d.length },
    { key: 'upcoming_30d', label: 'H-30', count: reminders.upcoming30d.length },
    { key: 'end_warranty', label: 'Garansi', count: reminders.endWarrantyCount },
  ]
  const prioLabel = prioTabs.find(t => t.key === prioTab)?.label || 'Overdue'
  const prioNoun = prioLabel === 'Overdue' ? 'overdue' : prioLabel === 'Garansi' ? 'akhir garansi' : prioLabel

  const sourceRows: ReminderItem[] = prioTab === 'overdue'
    ? reminders.overdue
    : prioTab === 'upcoming_7d'
      ? reminders.upcoming7d
      : prioTab === 'upcoming_30d'
        ? reminders.upcoming30d
        : []
  const prioRows = sourceRows.filter(item => {
    const text = [
      item.customer?.name, item.plan.customerName, item.plan.location, item.unit?.location,
      item.unit?.model, item.plan.unitModel, item.unit?.serial, item.plan.serial, item.plan.job,
      ...item.mechanics.map(m => m.name),
    ].join(' ').toLowerCase()
    if (query && !text.includes(query.toLowerCase())) return false
    if (readyFilter) {
      const st = item.plan.partStatus || (item.plan.partReady ? 'ready' : 'not-ready')
      if (st !== readyFilter) return false
    }
    return true
  })
  const warrantyRows = reminders.endWarrantyAlerts.filter(item =>
    !query || [item.customer?.name, item.unit?.model, item.unit?.serial].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  const totalPrioRows = prioTab === 'end_warranty' ? warrantyRows.length : prioRows.length
  const pageCount = Math.max(1, Math.ceil(totalPrioRows / 5))
  const currentPage = Math.min(page, pageCount)
  const visiblePrioRows = prioRows.slice((currentPage - 1) * 5, currentPage * 5)
  const visibleWarrantyRows = warrantyRows.slice((currentPage - 1) * 5, currentPage * 5)

  const updated = db.updatedAt || db.exportedAt
  const syncLabel = useMemo(() => {
    if (!updated) return '—'
    const d = new Date(updated)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
  }, [updated])

  const branchLabel = (name: string) => name.replace(/^Cabang\s+/i, '')
  const branchShort = currentBranch || 'PLB'
  const avatarText = (branchShort.slice(0, 2) || 'PL').toUpperCase()

  const openPerformance = () => nav(`/performance?from=dashboard&year=${year}`)
  const openPlans = (list: typeof plansInScope, extra?: Record<string, string>) => {
    const params = new URLSearchParams(extra)
    if (list.length) params.set('planIds', list.slice(0, 600).map(p => p.id).join(','))
    nav(`/plans?${params.toString()}`)
  }
  const openParts = () => nav(`/parts?year=${year}`)

  const toggleTv = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else document.documentElement.requestFullscreen?.().catch(() => {})
  }


  const metrics = [
    {
      label: 'Target servis',
      value: number(stats.totalPlans),
      caption: `${number(stats.totalDone)} selesai · ${number(stats.totalPlans - stats.totalDone)} belum selesai`,
      icon: <IconCal size={17} />,
      tone: 'gray',
      action: () => openPerformance(),
    },
    {
      label: 'Ketepatan waktu',
      value: stats.evaluatedPlansCount ? `${pct1(stats.onTimeCount, stats.evaluatedPlansCount)}%` : '—',
      caption: `${number(stats.onTimeCount)} tepat waktu / ${number(stats.evaluatedPlansCount)} dievaluasi`,
      icon: <IconCheckCircle size={18} />,
      tone: 'green',
      action: () => nav(`/performance?from=dashboard&year=${year}&status=ontime`),
    },
    {
      label: 'Selesai terlambat',
      value: number(stats.doneLateCount),
      caption: 'Aktual selesai > toleransi 7 hari',
      icon: <IconAlertCircle size={18} />,
      tone: 'red',
      action: () => openPlans(plansInScope.filter(p => p.status === 'done' && getPlanOnTimeStatus(p, db, today)?.isOnTime === false)),
    },
    {
      label: 'Overdue aktif',
      value: number(stats.overdueCount),
      caption: 'Belum selesai melewati jadwal',
      icon: <IconAlertCircle size={18} />,
      tone: 'red',
      action: () => openPlans(plansInScope.filter(p => p.status !== 'done' && effDate(db, p, today) < today)),
    },
    {
      label: 'Jadwal mendatang',
      value: number(stats.pendingCount),
      caption: 'Belum jatuh tempo',
      icon: <IconCal size={17} />,
      tone: 'gray',
      action: () => openPlans(plansInScope.filter(p => p.status !== 'done' && effDate(db, p, today) >= today)),
    },
  ]

  const tickStep = niceStep(trend.maxTotal)
  const tickTop = Math.max(tickStep, Math.ceil(trend.maxTotal / tickStep) * tickStep)
  const ticks: number[] = []
  for (let v = tickTop; v >= 0; v -= tickStep) ticks.push(v)

  const jobRows = Object.entries(stats.jobBreakdown)
    .filter(([, s]) => s.onTime + s.late > 0)
    .sort((a, b) => {
      const order = ['FGC', 'PS1', 'PS2', 'PS3']
      const ia = order.indexOf(a[0])
      const ib = order.indexOf(b[0])
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })

  const navItems = [
    { to: '/', label: 'Dashboard', icon: <IconChart size={15} />, active: true },
    { to: '/units', label: 'Data Unit', icon: <IconTruck size={15} /> },
    { to: '/plans', label: 'Plan Service', icon: <IconCal size={15} />, badge: db.servicePlans.filter(p => p.status !== 'done').length },
    { to: '/parts', label: 'Spare Part', icon: <IconBox size={15} /> },
    { to: '/sourcing', label: 'Project', icon: <IconGrid size={15} /> },
    { to: '/monitor-wo', label: 'Monitor WO', icon: <IconBook size={15} /> },
    { to: '/auto-ticket', label: 'Auto Tiket', icon: <IconZap size={15} /> },
    { to: '/master?tab=matrix', label: 'Matrix Part', icon: <IconGrid size={15} /> },
  ]

  return (
    <div className="dv2">
      <aside className="dv2-side">
        <div className="dv2-dots" aria-hidden><i /><i /><i /></div>
        <div className="dv2-brand">
          <span className="dv2-logo"><IconWrench size={17} /></span>
          <span className="dv2-brand-text">
            <strong>Plan Service</strong>
            <small>{branchName} <span aria-hidden>▾</span></small>
          </span>
        </div>

        <div className="dv2-navgroup">OPERASIONAL</div>
        <nav className="dv2-nav" aria-label="Navigasi operasional">
          {navItems.map(item => (
            <Link
              key={item.label}
              className={`dv2-navitem${item.active ? ' is-active' : ''}`}
              to={item.to}
              onMouseEnter={() => prefetchRoute(item.to)}
              onFocus={() => prefetchRoute(item.to)}
              onTouchStart={() => prefetchRoute(item.to)}
            >
              {item.icon}<span>{item.label}</span>
              {item.badge ? <b className="dv2-badge">{item.badge}</b> : null}
            </Link>
          ))}
        </nav>

        <div className="dv2-sep" />
        <div className="dv2-navgroup">REFERENSI</div>
        <nav className="dv2-nav" aria-label="Navigasi referensi">
          <Link className="dv2-navitem" to="/plans" onMouseEnter={() => prefetchRoute('/plans')} onFocus={() => prefetchRoute('/plans')} onTouchStart={() => prefetchRoute('/plans')}>
            <IconBell size={15} /><span>Pengingat</span>
            {reminders.totalCount > 0 && <b className="dv2-badge dv2-badge-red">{reminders.totalCount}</b>}
          </Link>
          <Link className="dv2-navitem" to="/settings?tab=feedback" onMouseEnter={() => prefetchRoute('/settings?tab=feedback')} onFocus={() => prefetchRoute('/settings?tab=feedback')} onTouchStart={() => prefetchRoute('/settings?tab=feedback')}>
            <IconMessageSquare size={15} /><span>Kotak Saran</span>
          </Link>
          <Link className="dv2-navitem" to="/settings" onMouseEnter={() => prefetchRoute('/settings')} onFocus={() => prefetchRoute('/settings')} onTouchStart={() => prefetchRoute('/settings')}>
            <IconSettings size={15} /><span>Pengaturan</span>
          </Link>
        </nav>

        <div className="dv2-profile">
          <span className="dv2-profile-avatar">{branchShort.slice(0, 3).toUpperCase()}</span>
          <span className="dv2-profile-text">
            <strong>{branchShort}</strong>
            <small>{canEdit ? 'Mode Editor' : 'Mode Peninjau'}</small>
          </span>
          <span className="dv2-chevron" aria-hidden>⌄</span>
        </div>
      </aside>

      <div className="dv2-main">
        <header className="dv2-topbar">
          <span className="dv2-crumb">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /></svg>
            <span aria-hidden>/</span>
            <span>Operasional</span>
            <span aria-hidden>/</span>
            <strong>Dashboard</strong>
          </span>
          <span className="dv2-topright">
            <span className="dv2-sync"><i className="dv2-dot dv2-dot-green" />Tersinkron {syncLabel}</span>
            <span className="dv2-vsep" />
            <span className="dv2-branchwrap">
              <span className="dv2-branchpill">{branchLabel(branchName)} <span aria-hidden>▾</span></span>
              <select
                className="dv2-branchselect"
                aria-label="Pilih cabang"
                value={currentBranch}
                onChange={e => {
                  const code = e.target.value
                  if (code === currentBranch) return
                  nav(`/?branch=${code}`)
                }}
              >
                {KNOWN_BRANCHES.map(b => <option key={b.code} value={b.code}>{branchLabel(b.name)}</option>)}
              </select>
            </span>
            <span className="dv2-topavatar" title={currentBranch}>{avatarText}</span>
          </span>
        </header>

        <div className="dv2-body">
          <div className="dv2-head">
            <div>
              <h1>Dashboard Operasional</h1>
              <p>Kinerja servis, kesiapan part, dan prioritas pekerjaan.</p>
            </div>
            <div className="dv2-controls">
              <div className="dv2-segment" role="group" aria-label="Periode dashboard">
                {([['month', 'Bulan'], ['year', 'Tahun'], ['all', 'Semua']] as const).map(([key, label]) => (
                  <button key={key} aria-pressed={timeframe === key} onClick={() => setTimeframe(key)}>{label}</button>
                ))}
              </div>
              {timeframe !== 'all' && (
                <select className="dv2-select" aria-label="Tahun dashboard" value={year} onChange={e => setYear(Number(e.target.value))}>
                  {years.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              )}
              {timeframe === 'month' && (
                <select className="dv2-select" aria-label="Bulan dashboard" value={month} onChange={e => setMonth(Number(e.target.value))}>
                  {MONTH_NAMES_ID.map((name, idx) => <option key={name} value={idx}>{name}</option>)}
                </select>
              )}
              <button className="dv2-tvbtn" onClick={toggleTv}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>
                Mode TV
              </button>
            </div>
          </div>

          <div className="dv2-context">
            <span>{scopeLabel} <span aria-hidden>·</span> {branchName} <span aria-hidden>·</span> Basis jadwal operasional</span>
            <span className="dv2-context-right">
              <InfoDot title="Angka dihitung langsung dari data operasional cabang (bukan simulasi)." />
              <span className="dv2-chip">DATA OPERASIONAL</span>
            </span>
          </div>

          <div className="dv2-tabs" role="tablist">
            {([['overview', 'Ringkasan'], ['performance', 'Kinerja'], ['parts', 'Kesiapan Part']] as const).map(([key, label]) => (
              <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>
            ))}
            <button className="dv2-oldlink" onMouseEnter={() => prefetchRoute('/')} onClick={() => { prefetchRoute('/'); nav('/') }}>Dashboard lengkap ↗</button>
          </div>

          <section className="dv2-metrics" aria-label="Ringkasan kinerja">
            {metrics.map(m => (
              <button key={m.label} className="dv2-metric" onClick={m.action}>
                <span className={`dv2-metric-icon dv2-text-${m.tone}`}>{m.icon}</span>
                <span className="dv2-metric-body">
                  <span className="dv2-metric-label">{m.label}</span>
                  <strong>{m.value}</strong>
                  <small>{m.caption}</small>
                </span>
              </button>
            ))}
          </section>

          {tab !== 'parts' && (
            <div className="dv2-grid-mid">
              <section className="dv2-panel dv2-trend">
                <div className="dv2-panel-head">
                  <div>
                    <h2>Kinerja servis bulanan</h2>
                    <p>Jumlah plan · {scopeLabel}</p>
                  </div>
                  <button className="dv2-link" onClick={openPerformance}>Detail kinerja ↗</button>
                </div>
                {trend.months.some(m => m.total) ? (
                  <div className="dv2-chart">
                    <div className="dv2-gridlines" aria-hidden>
                      {ticks.map(v => (
                        <span key={v} style={{ top: `${(1 - v / tickTop) * 100}%` }}>{v}</span>
                      ))}
                    </div>
                    <div className="dv2-columns">
                      {trend.months.map(m => (
                        <div
                          key={m.monthIdx}
                          className="dv2-column"
                          title={`${m.fullName}: ${m.onTime} tepat waktu · ${m.late} terlambat · ${m.pending} belum dievaluasi`}
                        >
                          <span className="dv2-stack" style={{ height: `${Math.max(0, m.total / tickTop * 100)}%` }}>
                            {m.total > 0 && <b className="dv2-bar-total">{m.total}</b>}
                            {m.pending > 0 && <i className="dv2-bar dv2-pending" style={{ flex: m.pending }} />}
                            {m.late > 0 && <i className="dv2-bar dv2-late" style={{ flex: m.late }} />}
                            {m.onTime > 0 && <i className="dv2-bar dv2-ontime" style={{ flex: m.onTime }} />}
                          </span>
                          <span className="dv2-month-label">{m.monthName}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : <Empty>Belum ada jadwal servis pada tahun {year}.</Empty>}
                <div className="dv2-legend">
                  <span><i className="dv2-dot dv2-dot-green" />Tepat waktu ({number(stats.onTimeCount)})</span>
                  <span><i className="dv2-dot dv2-red" />Terlambat ({number(stats.lateCount)})</span>
                  <span><i className="dv2-dot dv2-gray" />Belum dievaluasi ({number(stats.pendingCount)})</span>
                </div>
                <div className="dv2-quarters">
                  <div><strong>Kinerja per kuartal</strong><small>Tepat waktu / plan dievaluasi</small></div>
                  {quarters.map(q => (
                    <button key={q.index} onClick={() => nav(`/performance?from=dashboard&year=${year}&quarter=Q${q.index + 1}`)}>
                      <b>Q{q.index + 1}</b>
                      <span>{q.ontime}/{q.evaluated} <small>· {q.evaluated ? `${pctOf(q.ontime, q.evaluated)}%` : '—'}</small></span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="dv2-panel dv2-jobs">
                <div className="dv2-panel-head">
                  <h2>Kinerja per pekerjaan</h2>
                  <button className="dv2-link" onClick={openPerformance}>Lihat rincian ↗</button>
                </div>
                {jobRows.length ? (
                  <table className="dv2-jobtable">
                    <thead>
                      <tr><th>Job</th><th>Dievaluasi</th><th>Tepat</th><th>Telat</th><th>On-time</th></tr>
                    </thead>
                    <tbody>
                      {jobRows.map(([job, s]) => {
                        const evaluated = s.onTime + s.late
                        const rate = pctOf(s.onTime, evaluated)
                        return (
                          <tr key={job}>
                            <th><span className="dv2-jobpill">{job}</span></th>
                            <td>{evaluated}</td>
                            <td>{s.onTime}</td>
                            <td>{s.late}</td>
                            <td>
                              <span className="dv2-rate">
                                {rate}%
                                <span className="dv2-minitrack"><i style={{ width: `${rate}%` }} /></span>
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                ) : <Empty>Belum ada plan yang dievaluasi pada periode ini.</Empty>}
                <div className="dv2-deviation">
                  <div>
                    <strong>Deviasi rata-rata</strong>
                    <b className={stats.lateCount ? 'dv2-txt-red' : ''}>+{stats.avgDelayDays.replace('.', ',')} hari</b>
                    <small>Pada {number(stats.lateCount)} plan terlambat, termasuk overdue.</small>
                  </div>
                  <div>
                    <strong>{number(stats.doneLateCount)}</strong>
                    <small>selesai telat</small>
                  </div>
                  <div>
                    <strong className="dv2-txt-red">{number(stats.overdueCount)}</strong>
                    <small>belum selesai</small>
                  </div>
                </div>
                <p className="dv2-note"><InfoDot title="Plan yang belum jatuh tempo tidak dihitung dalam rasio ketepatan waktu." /> Plan mendatang tidak masuk pembagi.</p>
              </section>
            </div>
          )}

          {tab === 'overview' && (
            <section className="dv2-panel dv2-priority">
              <div className="dv2-panel-head">
                <div>
                  <h2>Prioritas tindak lanjut</h2>
                  <p>{number(totalPrioRows)} plan {prioNoun} · tampilkan pekerjaan paling mendesak</p>
                </div>
                <button className="dv2-link" onClick={() => nav('/plans')}>Buka Plan Service ↗</button>
              </div>
              <div className="dv2-prio-toolbar">
                <div className="dv2-pills">
                  {prioTabs.map(t => (
                    <button
                      key={t.key}
                      aria-pressed={prioTab === t.key}
                      className={t.key === 'overdue' ? 'dv2-danger-pill' : ''}
                      onClick={() => setPrioTab(t.key)}
                    >
                      {t.label}{t.count > 0 || t.key !== 'end_warranty' ? <b>{t.count}</b> : null}
                    </button>
                  ))}
                </div>
                <div className="dv2-searchwrap">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                  <input
                    aria-label="Cari prioritas servis"
                    placeholder="Cari customer, unit, atau mekanik..."
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                  />
                </div>
                <div className="dv2-filterwrap">
                  <button className="dv2-filterbtn" onClick={() => setFilterOpen(v => !v)} aria-expanded={filterOpen}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 5h18l-7 8v6l-4-2v-4z" /></svg>
                    Filter
                  </button>
                  {filterOpen && (
                    <div className="dv2-filtermenu" role="menu">
                      {[['', 'Semua'], ['ready', 'Ready'], ['partial', 'Partial'], ['not-ready', 'Not ready']].map(([val, label]) => (
                        <button
                          key={label}
                          className={readyFilter === val ? 'is-active' : ''}
                          onClick={() => { setReadyFilter(val); setFilterOpen(false) }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {prioTab === 'end_warranty' ? (
                warrantyRows.length ? (
                  <table className="dv2-table dv2-prio-table">
                    <thead>
                      <tr><th>Customer / Unit</th><th>Jadwal</th><th>Status</th><th><span className="dv2-sr">Aksi</span></th></tr>
                    </thead>
                    <tbody>
                      {visibleWarrantyRows.map(item => (
                        <tr key={item.id}>
                          <td>
                            <strong>{item.customer?.name || 'Customer belum terhubung'}</strong>
                            <small>{cleanModel(item.unit.model)} · {item.unit.serial}</small>
                          </td>
                          <td className="dv2-nowrap">{fmtDayMonthYear(item.warrantyEndDate)}</td>
                          <td className="dv2-txt-red">{item.urgencyLabel}</td>
                          <td><button className="dv2-rowlink" onClick={() => nav('/plans')}>Detail ›</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <Empty>Tidak ada pengingat akhir garansi.</Empty>
              ) : (
                prioRows.length ? (
                  <table className="dv2-table dv2-prio-table">
                    <thead>
                      <tr>
                        <th>Customer / Unit</th>
                        <th>Pekerjaan</th>
                        <th>Lokasi</th>
                        <th>Jadwal</th>
                        <th>Deviasi</th>
                        <th>Mekanik</th>
                        <th>Kesiapan Part</th>
                        <th><span className="dv2-sr">Aksi</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {visiblePrioRows.map(item => {
                        const statusKey = item.plan.partStatus || (item.plan.partReady ? 'ready' : 'not-ready')
                        const status = readinessRows.find(r => r.key === statusKey)
                          || { key: 'not-ready', label: 'Not ready', tone: 'red' as const }
                        const mech = item.mechanics[0]
                        const loc = item.plan.location || item.unit?.location || item.customer?.location || '—'
                        const devText = item.diffDays < 0
                          ? `+${Math.abs(item.diffDays)} hari`
                          : item.diffDays === 0 ? 'Hari ini' : `${item.diffDays} hari lagi`
                        return (
                          <tr key={item.id} onClick={() => nav(`/plans?planIds=${item.plan.id}`)}>
                            <td className="dv2-cust">
                              <strong>{item.customer?.name || item.plan.customerName || 'Customer belum terhubung'}</strong>
                              <small>{cleanModel(item.unit?.model || item.plan.unitModel || '')} · {item.unit?.serial || item.plan.serial || 'SN belum diisi'}</small>
                            </td>
                            <td><span className="dv2-jobpill">{item.plan.job}</span></td>
                            <td className="dv2-nowrap">{loc}</td>
                            <td className="dv2-nowrap">{fmtDayMonthYear(item.plan.plannedDate)}</td>
                            <td className={`dv2-nowrap ${item.diffDays < 0 ? 'dv2-txt-red' : ''}`}>{devText}</td>
                            <td>
                              {mech ? (
                                <span className="dv2-person">
                                  <span className="dv2-avatar">{initials(mech.name)}</span>
                                  <span title={item.mechanics.map(m => m.name).join(', ')}>{mech.name}</span>
                                </span>
                              ) : <span className="dv2-txt-muted">Belum ditugaskan</span>}
                            </td>
                            <td>
                              <span className={`dv2-status dv2-status-${status.tone}`}>
                                <i className={`dv2-dot dv2-dot-${status.tone}`} />{status.label}
                              </span>
                            </td>
                            <td className="dv2-arrowcell">›</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                ) : <Empty>Tidak ada pekerjaan pada kategori ini.</Empty>
              )}

              <div className="dv2-pagination">
                <span>Menampilkan {Math.min(5, Math.max(0, totalPrioRows - (currentPage - 1) * 5))} dari {number(totalPrioRows)} plan {prioNoun}</span>
                <div className="dv2-pagenums">
                  <button aria-label="Sebelumnya" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>‹</button>
                  {Array.from({ length: pageCount }, (_, i) => i + 1).slice(0, 7).map(n => (
                    <button key={n} className={n === currentPage ? 'is-active' : ''} onClick={() => setPage(n)}>{n}</button>
                  ))}
                  <button aria-label="Berikutnya" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>›</button>
                </div>
              </div>
            </section>
          )}

          {tab !== 'performance' && (
            <div className="dv2-grid-bottom">
              <section className="dv2-panel dv2-readiness">
                <div className="dv2-panel-head">
                  <div>
                    <h2>Kesiapan part servis</h2>
                    <p>{number(readiness.total)} plan belum selesai · periode terpilih</p>
                  </div>
                  <button className="dv2-link" onClick={openParts}>Lihat alokasi →</button>
                </div>
                <div className="dv2-readtrack" aria-hidden>
                  {readinessRows.map(r => (
                    <span key={r.key} className={`dv2-bg-${r.tone}`} style={{ flex: Math.max(0, readiness[r.key]) }} />
                  ))}
                </div>
                <div className="dv2-readlist">
                  {readinessRows.map(r => (
                    <div key={r.key}>
                      <span><i className={`dv2-dot dv2-dot-${r.tone}`} />{r.label}</span>
                      <b>{number(readiness[r.key])}</b>
                      <small>{pctOf(readiness[r.key], readiness.total)}%</small>
                    </div>
                  ))}
                </div>
                <p className="dv2-note"><InfoDot title="Status kesiapan plan dari data alokasi stok cabang." /> Status kesiapan plan · bukan reservasi stok.</p>
              </section>

              <section className="dv2-panel dv2-materials">
                <div className="dv2-panel-head">
                  <div>
                    <h2>Material yang perlu disiapkan</h2>
                    <p>Kebutuhan terdekat · satuan {(materials[0]?.uom || 'PC').toLowerCase() === 'pc' ? 'pcs' : (materials[0]?.uom || 'pcs').toLowerCase()}</p>
                  </div>
                  <button className="dv2-link" onClick={openParts}>Buka Spare Part ↗</button>
                </div>
                {materials.length ? (
                  <table className="dv2-table dv2-mattable">
                    <thead>
                      <tr>
                        <th>Part number / Deskripsi</th>
                        <th>Kebutuhan</th>
                        <th>Alokasi</th>
                        <th>Kurang</th>
                        <th>In transit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {materials.map(m => (
                        <tr key={m.material}>
                          <td className="dv2-matdesc"><strong>{m.material}</strong> / {m.description || 'Deskripsi belum tersedia'}</td>
                          <td>{number(m.qty)}</td>
                          <td>{number(m.allocated)}</td>
                          <td className={m.short > 0 ? 'dv2-txt-red' : ''}>{number(m.short)}</td>
                          <td className={m.inTransit > 0 ? 'dv2-txt-blue' : 'dv2-txt-muted'}>{number(m.inTransit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <Empty>Belum ada kebutuhan material pada periode ini.</Empty>}
                <p className="dv2-note"><InfoDot title="In transit diambil dari snapshot pengiriman dan belum dihitung sebagai stok gudang." /> In transit belum dihitung sebagai stok diterima.</p>
              </section>
            </div>
          )}

          <footer className="dv2-footer">
            <span>ServiceOps <span aria-hidden>·</span> {branchShort} <span aria-hidden>·</span> Data operasional</span>
            <span>{fmtLongDate(today)}</span>
          </footer>
        </div>
      </div>
    </div>
  )
}
