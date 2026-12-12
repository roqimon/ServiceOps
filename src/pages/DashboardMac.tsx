import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import type { DB, ServicePlan } from '../types'
import type { PlanWithParts } from '../partsCalc'
import type { ReminderSummary } from '../reminders'
import type { ReminderTab } from '../ui/ReminderModal'
import { IconGrid, IconCal, IconCheckCircle, IconAlertCircle, IconClock, IconBox } from '../ui/Icons'
import { MONTH_NAMES_ID, fmt } from '../dates'
import { cleanModel, effDate, evaluatePlanOnTime } from '../rules'
import { summarizeReadiness, summarizeMaterials, dashboardLinkParams } from '../utils/dashboardSummary'
import { copyText } from '../notify'
import { useAuth } from '../auth'
import './DashboardMac.css'

interface Props {
  db: DB
  plans: ServicePlan[]
  partPlans: PlanWithParts[]
  stats: { totalPlans: number; totalDone: number; onTimeCount: number; lateCount: number; doneLateCount: number; overdueCount: number; pendingCount: number; evaluatedPlansCount: number; avgDelayDays: string; jobBreakdown: Record<string, { totalDone: number; onTime: number; late: number }> }
  trend: { months: { monthIdx: number; monthName: string; fullName: string; total: number; onTime: number; late: number; pending: number }[]; maxTotal: number }
  reminders: ReminderSummary
  timeframe: 'month' | 'year' | 'all'
  year: number
  month: number
  today: string
  onTimeframe: (v: 'month' | 'year' | 'all') => void
  onYear: (v: number) => void
  onMonth: (v: number) => void
  onMonthPick: (v: number) => void
  onTV: () => void
  onLegacy: () => void
  onReminder: (tab: ReminderTab) => void
  onEdit: (plan: ServicePlan) => void
  branchControls?: ReactNode
  scopedBranch?: string
}

const number = (value: number) => value.toLocaleString('id-ID', { maximumFractionDigits: 2 })
const readiness = [
  { key: 'ready', label: 'Ready', tone: 'green' },
  { key: 'partial', label: 'Partial', tone: 'amber' },
  { key: 'not-ready', label: 'Not ready', tone: 'red' },
  { key: 'by-customer', label: 'By customer', tone: 'gray' },
] as const
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(s => s[0]).join('')

function Empty({ children }: { children: ReactNode }) { return <div className="md-empty"><IconGrid size={25} /><span>{children}</span></div> }
function Dot({ tone }: { tone: string }) { return <span className={`md-dot md-${tone}`} aria-hidden /> }

export default function DashboardMac(p: Props) {
  const nav = useNavigate()
  const { branchName, canEdit, currentBranch } = useAuth()
  const [tab, setTab] = useState<'overview' | 'performance' | 'parts'>('overview')
  const [priority, setPriority] = useState<ReminderTab>('overdue')
  const [query, setQuery] = useState('')
  const [priorityPage, setPriorityPage] = useState(1)
  const [materialQuery, setMaterialQuery] = useState('')
  const [materialPage, setMaterialPage] = useState(1)
  const [partFilter, setPartFilter] = useState('')
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    document.body.classList.add('mac-dashboard-scope')
    return () => document.body.classList.remove('mac-dashboard-scope')
  }, [])
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  const counts = useMemo(() => summarizeReadiness(p.plans), [p.plans])
  const materials = useMemo(() => summarizeMaterials(p.partPlans.filter(item => !partFilter || item.readinessKey === partFilter)), [p.partPlans, partFilter])
  const visibleMaterials = useMemo(() => materials.filter(item => `${item.material} ${item.description}`.toLowerCase().includes(materialQuery.toLowerCase())), [materials, materialQuery])
  const sourceRows = priority === 'overdue' ? p.reminders.overdue : priority === 'upcoming_7d' ? p.reminders.upcoming7d : p.reminders.upcoming30d
  const rows = sourceRows.filter(item => [item.customer?.name, item.plan.customerName, item.unit?.model, item.unit?.serial, item.plan.serial, item.plan.job, ...item.mechanics.map(m => m.name)].join(' ').toLowerCase().includes(query.toLowerCase()))
  const pageCount = Math.max(1, Math.ceil(rows.length / 5))
  const currentPriorityPage = Math.min(priorityPage, pageCount)
  const materialPages = Math.max(1, Math.ceil(visibleMaterials.length / 5))
  const currentMaterialPage = Math.min(materialPage, materialPages)
  const scope = p.timeframe === 'month' ? `${MONTH_NAMES_ID[p.month]} ${p.year}` : p.timeframe === 'year' ? `Jan–Des ${p.year}` : 'Seluruh periode'
  const years = [...new Set([Number(p.today.slice(0, 4)), p.year, ...p.db.servicePlans.map(plan => Number(plan.plannedDate?.slice(0, 4))).filter(y => y >= 2000 && y <= 2100)])].sort((a, b) => b - a)
  const periodParams = () => dashboardLinkParams(p.timeframe, p.year, p.month, p.scopedBranch)
  const openPerformance = (status?: string) => {
    const params = periodParams()
    if (status) params.set('status', status)
    nav(`/performance?${params}`)
  }
  const openPlans = (selected: ServicePlan[]) => {
    // Explicit IDs preserve the dashboard selection, including HO branch filters.
    const params = new URLSearchParams()
    if (!selected.length) return
    params.set('planIds', selected.map(plan => plan.id).join(','))
    nav(`/plans?${params}`)
  }
  const openParts = (key?: string) => {
    const params = periodParams()
    if (key) params.set('readiness', key)
    nav(`/parts?${params}`)
  }
  const metrics = [
    { label: 'Target servis', value: number(p.stats.totalPlans), caption: `${number(p.stats.totalDone)} selesai · ${number(p.stats.totalPlans - p.stats.totalDone)} belum selesai`, tone: 'blue', Icon: IconCal, action: () => openPerformance() },
    { label: 'Ketepatan waktu', value: p.stats.evaluatedPlansCount ? `${number(p.stats.onTimeCount / p.stats.evaluatedPlansCount * 100)}%` : '—', caption: `${number(p.stats.onTimeCount)} tepat waktu / ${number(p.stats.evaluatedPlansCount)} dievaluasi`, tone: 'green', Icon: IconCheckCircle, action: () => openPerformance('ontime') },
    { label: 'Selesai terlambat', value: number(p.stats.doneLateCount), caption: 'Aktual selesai > toleransi 7 hari', tone: 'red', Icon: IconClock, action: () => openPlans(p.plans.filter(plan => evaluatePlanOnTime(plan, p.db, p.today).category === 'done_late')) },
    { label: 'Overdue aktif', value: number(p.stats.overdueCount), caption: 'Belum selesai melewati jadwal', tone: 'red', Icon: IconAlertCircle, action: () => openPlans(p.plans.filter(plan => plan.status !== 'done' && effDate(p.db, plan, p.today) < p.today)) },
    { label: 'Jadwal mendatang', value: number(p.stats.pendingCount), caption: 'Belum melewati jadwal operasional', tone: 'gray', Icon: IconCal, action: () => openPlans(p.plans.filter(plan => plan.status !== 'done' && effDate(p.db, plan, p.today) >= p.today)) },
  ]
  const quarter = [0, 1, 2, 3].map(index => {
    const months = p.trend.months.slice(index * 3, index * 3 + 3)
    const ontime = months.reduce((sum, m) => sum + m.onTime, 0)
    const evaluated = months.reduce((sum, m) => sum + m.onTime + m.late, 0)
    return { index, ontime, evaluated }
  })
  const tabs = [
    { key: 'overdue', label: 'Overdue', count: p.reminders.overdue.length },
    { key: 'upcoming_7d', label: 'H-7', count: p.reminders.upcoming7d.length },
    { key: 'upcoming_30d', label: 'H-30', count: p.reminders.upcoming30d.length },
    { key: 'end_warranty', label: 'Garansi', count: p.reminders.endWarrantyCount },
  ] as const
  const updated = p.db.updatedAt || p.db.exportedAt
  const updatedDate = updated ? new Date(updated) : null
  return <div className="md-dashboard" data-dashboard-version="macos-v1">
    <div className="md-breadcrumb"><span><IconGrid size={15} /> Operasional <span aria-hidden> / </span><strong>Dashboard</strong></span><span className="md-connection"><Dot tone={online ? 'green' : 'amber'} />{online ? 'Jaringan online' : 'Offline · data perangkat'}<span className="md-branch">{branchName}</span></span></div>
    <header className="md-header"><div><h1>Dashboard Operasional</h1><p>Kinerja servis, kesiapan part, dan prioritas pekerjaan.</p></div><div className="md-controls">
      {p.branchControls}
      <div className="md-segment" aria-label="Periode dashboard">{([['month', 'Bulan'], ['year', 'Tahun'], ['all', 'Semua']] as const).map(([key, label]) => <button key={key} aria-pressed={p.timeframe === key} onClick={() => p.onTimeframe(key)}>{label}</button>)}</div>
      {p.timeframe !== 'all' && <select aria-label="Tahun dashboard" value={p.year} onChange={e => p.onYear(Number(e.target.value))}>{years.map(year => <option key={year}>{year}</option>)}</select>}
      {p.timeframe === 'month' && <select aria-label="Bulan dashboard" value={p.month} onChange={e => p.onMonth(Number(e.target.value))}>{MONTH_NAMES_ID.map((name, index) => <option key={name} value={index}>{name}</option>)}</select>}
      <button className="md-button" onClick={p.onTV}><span aria-hidden>▣</span> Mode TV</button>
    </div></header>
    <div className="md-context"><span>{scope} <span aria-hidden>·</span> Basis KPI: jadwal operasional</span><span title="Tanggal data lokal, bukan bukti seluruh integrasi selesai tersinkron.">Data: {updatedDate && !Number.isNaN(updatedDate.getTime()) ? updatedDate.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : 'waktu pembaruan belum tersedia'}</span></div>
    <nav className="md-tabs" aria-label="Bagian dashboard">{([['overview', 'Ringkasan'], ['performance', 'Kinerja'], ['parts', 'Kesiapan Part']] as const).map(([key, label]) => <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)}>{label}</button>)}<button className="md-legacy-link" onClick={p.onLegacy}>Analitik lengkap ↗</button></nav>
    <section className="md-metrics" aria-label="Ringkasan kinerja">{metrics.map(({ Icon, ...metric }) => <button key={metric.label} className="md-metric" onClick={metric.action}><span className={`md-icon md-text-${metric.tone}`}><Icon size={20} /></span><span><span className="md-metric-label">{metric.label}</span><strong>{metric.value}</strong><small>{metric.caption}</small></span></button>)}</section>
    {tab !== 'parts' && <div className="md-performance-grid">
      <section className="md-panel md-trend"><div className="md-section-head"><div><h2>Kinerja servis bulanan</h2><p>Jumlah plan · {p.year} · acuan deadline SAP bila tersedia</p></div><button className="md-link" onClick={() => openPerformance()}>Detail kinerja ↗</button></div>
        {p.trend.months.some(m => m.total) ? <div className="md-chart" aria-label={`Grafik servis tahun ${p.year}`}><div className="md-grid-lines" aria-hidden>{[1, .75, .5, .25, 0].map(n => <span key={n} style={{ top: `${(1 - n) * 100}%` }}>{Math.ceil(p.trend.maxTotal * n)}</span>)}</div><div className="md-columns">{p.trend.months.map(m => <button className={`md-column ${p.timeframe === 'month' && p.month === m.monthIdx ? 'is-selected' : ''}`} key={m.monthIdx} onClick={() => p.onMonthPick(m.monthIdx)} aria-label={`${m.fullName}: ${m.total} plan, ${m.onTime} tepat waktu, ${m.late} terlambat, ${m.pending} belum dievaluasi`} title={`${m.fullName}: ${m.onTime} tepat waktu · ${m.late} terlambat · ${m.pending} belum dievaluasi`}><span className="md-stack" style={{ height: `${Math.max(0, m.total / p.trend.maxTotal * 100)}%` }}><b className="md-bar-total">{m.total || ''}</b>{m.pending > 0 && <span className="md-bar md-pending" style={{ flex: m.pending }} />}{m.late > 0 && <span className="md-bar md-late" style={{ flex: m.late }} />}{m.onTime > 0 && <span className="md-bar md-ontime" style={{ flex: m.onTime }} />}</span><span className="md-month-label">{m.monthName}</span></button>)}</div></div> : <Empty>Belum ada jadwal servis pada tahun {p.year}.</Empty>}
        <div className="md-legend"><span><Dot tone="green" />Tepat waktu</span><span><Dot tone="red" />Terlambat</span><span><Dot tone="gray" />Belum dievaluasi</span></div>
        <div className="md-quarters"><div><strong>Kinerja per kuartal</strong><small>Tepat waktu / dievaluasi</small></div>{quarter.map(q => <button key={q.index} onClick={() => nav(`/performance?${dashboardLinkParams('year', p.year, p.month, p.scopedBranch)}&quarter=Q${q.index + 1}`)}><b>Q{q.index + 1}</b><span>{q.ontime} / {q.evaluated} <small>· {q.evaluated ? `${Math.round(q.ontime / q.evaluated * 100)}%` : '—'}</small></span></button>)}</div>
      </section>
      <section className="md-panel"><div className="md-section-head"><h2>Kinerja per pekerjaan</h2><button className="md-link" onClick={() => openPerformance()}>Lihat rincian ↗</button></div><div className="md-table-scroll"><table className="md-job-table"><thead><tr><th>Job</th><th>Dievaluasi</th><th>Tepat</th><th>Telat</th><th>On-time</th></tr></thead><tbody>{Object.entries(p.stats.jobBreakdown).filter(([, s]) => s.onTime + s.late > 0).map(([job, s]) => { const evaluated = s.onTime + s.late; const rate = Math.round(s.onTime / evaluated * 100); return <tr key={job}><th>{job}</th><td>{number(evaluated)}</td><td>{number(s.onTime)}</td><td>{number(s.late)}</td><td><span className="md-job-rate">{rate}%<span className="md-mini-track"><i style={{ width: `${rate}%` }} /></span></span></td></tr> })}</tbody></table></div>{!p.stats.evaluatedPlansCount && <Empty>Belum ada plan yang dievaluasi pada periode ini.</Empty>}
        <div className="md-deviation"><div><small>Deviasi rata-rata</small><strong className={p.stats.lateCount ? 'md-text-red' : ''}>+{p.stats.avgDelayDays.replace('.', ',')} hari</strong></div><div><strong>{p.stats.doneLateCount}</strong><small>selesai telat</small></div><div><strong className="md-text-red">{p.stats.overdueCount}</strong><small>overdue aktif</small></div></div><p className="md-note">Dari {p.stats.lateCount} plan terlambat, termasuk yang belum selesai. Plan mendatang tidak masuk pembagi ketepatan waktu.</p>
      </section>
    </div>}
    {tab === 'overview' && <section className="md-panel md-priority"><div className="md-section-head"><div><h2>Prioritas tindak lanjut</h2><p>Semua jadwal cabang · termasuk di luar periode KPI</p></div><button className="md-link" onClick={() => p.onReminder(priority)}>Lihat semua ↗</button></div><div className="md-priority-toolbar"><div className="md-pills">{tabs.map(t => <button key={t.key} aria-pressed={priority === t.key} className={t.key === 'overdue' ? 'md-danger-tab' : ''} onClick={() => { setPriority(t.key); setPriorityPage(1) }}>{t.label}<b>{t.count}</b></button>)}</div><input aria-label="Cari prioritas servis" placeholder="Cari customer, unit, atau mekanik…" value={query} onChange={e => { setQuery(e.target.value); setPriorityPage(1) }} /></div>
      {priority === 'end_warranty' ? <div className="md-warranty-list">{p.reminders.endWarrantyAlerts.filter(item => [item.customer?.name, item.unit.model, item.unit.serial].join(' ').toLowerCase().includes(query.toLowerCase())).slice(0, 5).map(item => <button key={item.id} onClick={() => p.onReminder('end_warranty')}><span><strong>{item.customer?.name || 'Customer belum terhubung'}</strong><small>{cleanModel(item.unit.model)} · {item.unit.serial}</small></span><span>{fmt(item.warrantyEndDate)}</span><span className="md-text-red">{item.urgencyLabel}</span><span>Detail ↗</span></button>)}{!p.reminders.endWarrantyAlerts.length && <Empty>Tidak ada pengingat akhir garansi.</Empty>}</div> : <>
        <div className="md-table-scroll"><table className="md-priority-table"><thead><tr><th>Customer / Unit</th><th>Job</th><th>Jadwal</th><th>Waktu</th><th>Mekanik</th><th>Part</th><th><span className="md-sr-only">Aksi</span></th></tr></thead><tbody>{rows.slice((currentPriorityPage - 1) * 5, currentPriorityPage * 5).map(item => { const status = readiness.find(r => r.key === (item.plan.partStatus || (item.plan.partReady ? 'ready' : 'not-ready'))) || readiness[2]; return <tr key={item.id}><td><strong>{item.customer?.name || item.plan.customerName || 'Customer belum terhubung'}</strong><small>{cleanModel(item.unit?.model || item.plan.unitModel || '')} · {item.unit?.serial || item.plan.serial || 'SN belum diisi'}</small></td><td>{item.plan.job}</td><td className="md-nowrap">{fmt(item.plan.plannedDate)}</td><td className={item.diffDays < 0 ? 'md-text-red md-nowrap' : 'md-nowrap'}>{item.urgencyLabel}</td><td>{item.mechanics.length ? <span className="md-person"><span className="md-avatar">{initials(item.mechanics[0].name)}</span><span title={item.mechanics.map(m => m.name).join(', ')}>{item.mechanics[0].name}{item.mechanics.length > 1 && ` +${item.mechanics.length - 1}`}</span></span> : <span className="md-muted">Belum ditugaskan</span>}</td><td><span className={`md-status md-status-${status.tone}`}><Dot tone={status.tone} />{status.label}</span></td><td><button className="md-row-action" onClick={() => canEdit ? p.onEdit(item.plan) : openPlans([item.plan])} aria-label={`Lihat plan ${item.customer?.name || item.plan.customerName || item.plan.job}`}>Detail ↗</button></td></tr> })}</tbody></table></div>
        {!rows.length && <Empty>{query ? 'Tidak ada pekerjaan yang cocok dengan pencarian.' : 'Tidak ada pekerjaan pada kategori ini.'}</Empty>}
        <div className="md-pagination"><span>{rows.length ? `${(currentPriorityPage - 1) * 5 + 1}–${Math.min(currentPriorityPage * 5, rows.length)}` : '0'} dari {number(rows.length)} plan</span><div><button aria-label="Prioritas sebelumnya" disabled={currentPriorityPage === 1} onClick={() => setPriorityPage(currentPriorityPage - 1)}>‹</button><span>{currentPriorityPage} / {pageCount}</span><button aria-label="Prioritas berikutnya" disabled={currentPriorityPage === pageCount} onClick={() => setPriorityPage(currentPriorityPage + 1)}>›</button></div></div>
      </>}
    </section>}
    {tab !== 'performance' && <div className="md-parts-grid"><section className="md-panel"><div className="md-section-head"><div><h2>Kesiapan part servis</h2><p>{counts.total} plan belum selesai · {scope}</p></div><IconBox size={18} /></div><div className="md-readiness-track" aria-hidden>{readiness.map(r => <span key={r.key} className={`md-${r.tone}`} style={{ flex: counts[r.key] }} />)}</div><div className="md-readiness-list">{readiness.map(r => <button key={r.key} aria-pressed={partFilter === r.key} onClick={() => setPartFilter(partFilter === r.key ? '' : r.key)}><span><Dot tone={r.tone} />{r.label}</span><b>{number(counts[r.key])}</b><small>{counts.total ? Math.round(counts[r.key] / counts.total * 100) : 0}%</small></button>)}</div><button className="md-link" onClick={() => openParts(partFilter)}>Lihat kebutuhan part ↗</button><p className="md-note">Status kesiapan plan, bukan bukti reservasi stok. Klik status untuk menyaring material.</p></section>
      <section className="md-panel"><div className="md-section-head"><div><h2>Material yang perlu disiapkan</h2><p>Kebutuhan plan belum selesai · {materials.length} material/satuan{partFilter ? ` · ${readiness.find(r => r.key === partFilter)?.label}` : ''}</p></div><button className="md-link" onClick={() => openParts(partFilter)}>Buka Spare Part ↗</button></div><div className="md-material-controls"><input aria-label="Cari kebutuhan material" placeholder="Cari part number atau deskripsi…" value={materialQuery} onChange={e => setMaterialQuery(e.target.value)} /><button className="md-button" disabled={!visibleMaterials.length} onClick={() => copyText(['PN\tDeskripsi\tKebutuhan\tSatuan\tPlan\tCustomer', ...visibleMaterials.map(item => [item.material, item.description, item.qty, item.uom, item.planCount, item.customerCount].join('\t'))].join('\n'), 'Kebutuhan material disalin')}>Salin</button>{partFilter && <button className="md-link" onClick={() => setPartFilter('')}>Reset</button>}</div><div className="md-table-scroll"><table className="md-material-table"><thead><tr><th>Part number / Deskripsi</th><th>Kebutuhan</th><th>Satuan</th><th>Plan</th><th>Customer</th></tr></thead><tbody>{visibleMaterials.slice((currentMaterialPage - 1) * 5, currentMaterialPage * 5).map(item => <tr key={`${item.material}:${item.uom}`}><td><strong>{item.material}</strong><small>{item.description || 'Deskripsi belum tersedia'}</small></td><td>{number(item.qty)}</td><td>{item.uom}</td><td>{item.planCount}</td><td>{item.customerCount}</td></tr>)}</tbody></table></div>{!visibleMaterials.length && <Empty>Belum ada kebutuhan material yang cocok.</Empty>}<div className="md-pagination"><span>{number(visibleMaterials.length)} material/satuan</span><div><button aria-label="Material sebelumnya" disabled={currentMaterialPage === 1} onClick={() => setMaterialPage(currentMaterialPage - 1)}>‹</button><span>{currentMaterialPage} / {materialPages}</span><button aria-label="Material berikutnya" disabled={currentMaterialPage === materialPages} onClick={() => setMaterialPage(currentMaterialPage + 1)}>›</button></div></div><p className="md-note">Qty dikelompokkan per PN dan satuan. Kebutuhan tidak sama dengan kekurangan stok; detail stok dan in transit tersedia di Spare Part.</p></section></div>}
    <footer className="md-footer"><span>ServiceOps <span aria-hidden>·</span> {currentBranch} <span aria-hidden>·</span> Data operasional</span><span>{fmt(p.today)}</span></footer>
  </div>
}
