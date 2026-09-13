import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { getSUBranchSummaries, refreshSUAggregatedData } from '../db'
import { KNOWN_BRANCHES } from '../supabase'
import { useApp } from '../useApp'
import { serviceStats, HORIZON_ORDER, horizonFor, effDate } from '../rules'
import type { HorizonKey } from '../rules'
import { useRefSettings } from '../refSettings'
import { fmt, todayISO, addDays, startOfWeek, diffDays } from '../dates'
import { horizonLabel, customerName, unitLabel, mechanicName } from '../selectors'
import type { ServicePlan } from '../types'
import { IconWrench, IconBox, IconNote, IconChart, IconCalPlus, IconCal } from '../ui/Icons'

// ------------------------------------------------------------------ data pendukung
const HORIZON_META: Record<HorizonKey, { color: string; icon: string; range: string }> = {
  overdue: { color: 'var(--danger)', icon: '⚡', range: 'Lewat jadwal' },
  thisWeek: { color: 'var(--accent)', icon: '●', range: 'Sampai akhir pekan' },
  week2: { color: '#0ea5e9', icon: '●', range: '+7 – 13 hari' },
  week3: { color: '#8b8cf7', icon: '●', range: '+14 – 20 hari' },
  week4: { color: '#a5b4fc', icon: '●', range: '+21 – 27 hari' },
  later: { color: 'var(--faint)', icon: '●', range: '+28 hari ke depan' },
}

const TYPE_TONE: Record<string, string> = { FGC: 'fgc', PS1: 'ps1', PS2: 'ps2', PS3: 'ps3' }
const TYPE_ICON: Record<string, string> = { FGC: 'F', PS1: '1', PS2: '2', PS3: '3' }

function daysLabel(d: string, today: string): string {
  const n = diffDays(today, d)
  if (n < 0) return `${-n} hr lewat`
  if (n === 0) return 'Hari ini'
  if (n === 1) return 'Besok'
  return `+${n} hr`
}

/** Derajat untuk donut ring. */
function ringFill(rate: number): string {
  const c = 2 * Math.PI * 60
  const sw = 13 // stroke-width — linecap round menambah sw di total visual
  const pct = Math.max(0, Math.min(100, rate)) / 100
  // Kurangi sw agar panjang visual (dash + caps) = c × pct, bukan melingkar penuh
  const dash = Math.max(0, c * pct - sw)
  const gap = c - dash
  return `${dash.toFixed(1)} ${gap.toFixed(1)}`
}

export default function Dashboard() {
  const { db } = useApp()
  const nav = useNavigate()
  const { isSuperAdmin, currentBranch } = useAuth()
  const isAllBranchesView = isSuperAdmin || currentBranch === 'HO'
  const [syncingAll, setSyncingAll] = useState(false)
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>('ALL')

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

  const s = serviceStats(activeDb)
  const today = todayISO()
  const refSettings = useRefSettings()
  const ws = startOfWeek(today)

  // KPI cards — Total Plan Pekerjaan; Sudah/Terjadwal/Overdue/InProgress saling eksklusif & konsisten dengan total
  const kpis = [
    { label: 'Total Plan Pekerjaan', value: s.totalPlans, sub: `${s.totalUnits} SN × 4 pekerjaan (FGC-PS3)`, tone: 'blue', to: '/plans', icon: <IconWrench size={19} /> },
    { label: 'Sudah Servis', value: s.plansDone, sub: 'pekerjaan sudah dikerjakan', tone: 'green', to: '/plans?period=done', icon: <IconChart size={19} /> },
    { label: 'Terjadwal', value: s.plansTerjadwal, sub: 'belum service, belum waktunya', tone: 'amber', to: '/plans', icon: <IconCal size={19} /> },
    { label: 'Terlambat', value: s.plansOverdue, sub: s.plansOverdue > 0 ? 'sudah waktunya, belum dikerjakan' : 'tidak ada 🎉', tone: s.plansOverdue ? 'red' : 'green', to: '/plans?period=overdue', icon: <IconNote size={19} /> },
    { label: 'Sedang Dikerjakan', value: s.plansInProgress, sub: 'sedang dikerjakan', tone: 'purple', to: '/plans?status=in-progress', icon: <IconWrench size={19} /> },
  ]

  // horizon (bar per bucket)
  const hTotal = Math.max(1, HORIZON_ORDER.reduce((x, h) => x + s.byHorizon[h], 0))
  const maxH = Math.max(1, ...HORIZON_ORDER.map((h) => s.byHorizon[h]))

  // upcoming service (next 8 open plans)
  const upcoming = [...activeDb.servicePlans]
      .filter((p) => p.status !== 'done' && effDate(db, p, today) >= today)
      .sort((a, b) => effDate(db, a, today).localeCompare(effDate(db, b, today)))
      .slice(0, 8)

  // alerts (part not ready this week/week2 + MOM overdue)
  const partGap = s.partGapPlans.slice(0, 3)
  const momOpen = db.momActions
    .filter((a) => !a.hidden && a.status === 'open')
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
  const momDue = momOpen.slice(0, 5)
  const momLate = momOpen.filter((a) => a.dueDate && a.dueDate < today)

  // ring — Service Coverage = done / (done + overdue)
    const cov = s.serviceCoverage ?? 0
    const rateColor = cov >= 80 ? 'var(--good)' : cov >= 50 ? 'var(--warn)' : 'var(--danger)'

  return (
    <div className="dash">
      <header className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <h1>
            Dashboard{' '}
            {isSuperAdmin ? (
              <span className="sub">/ Monitoring Nasional (Super User: roqimon)</span>
            ) : currentBranch === 'HO' ? (
              <span className="sub">/ Monitoring Nasional (Kantor Pusat)</span>
            ) : null}
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {isAllBranchesView && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>Filter Cabang:</span>
                <select
                  className="input small"
                  value={selectedBranchFilter}
                  onChange={(e) => setSelectedBranchFilter(e.target.value)}
                  style={{ fontWeight: 750, minWidth: 170 }}
                >
                  <option value="ALL">🌐 Semua Cabang ({db.units.length} Unit)</option>
                  {KNOWN_BRANCHES.filter((b) => b.code !== 'HO').map((b) => {
                    const matchSum = suSummaries.find((s) => s.branchCode === b.code)
                    const countTxt = matchSum ? ` (${matchSum.totalUnits} unit)` : ''
                    return (
                      <option key={b.code} value={b.code}>
                        {b.code} - {b.name}{countTxt}
                      </option>
                    )
                  })}
                </select>
              </div>

              <button
                type="button"
                className="btn ghost small"
                onClick={handleSyncAllBranches}
                disabled={syncingAll}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                title="Tarik & sinkronkan data terkini dari seluruh cabang otomatis tanpa upload file"
              >
                <span>{syncingAll ? '⏳ Sinkronisasi...' : '🔄 Sinkronkan Semua Cabang'}</span>
              </button>
            </>
          )}

          <span className="small muted">{fmt(today)}</span>
        </div>
      </header>

      <div className="content">
        {/* ============ NATIONAL MONITORING PANEL (HO & SUPER USER) ============ */}
        {isAllBranchesView && suSummaries.length > 0 && (
          <section
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-lg)',
              padding: '18px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <h2 style={{ fontSize: 15, fontWeight: 800, margin: 0, color: 'var(--text)' }}>
                    📊 Rekapitulasi Operasional Multi-Cabang ({suSummaries.length} Cabang)
                  </h2>
                  <span style={{ fontSize: 11, fontWeight: 750, padding: '2px 8px', borderRadius: 12, background: 'rgba(16, 185, 129, 0.12)', color: '#10b981' }}>
                    ✓ Auto-Sync Aktif
                  </span>
                </div>
                <p style={{ fontSize: 12, color: 'var(--muted)', margin: '3px 0 0' }}>
                  Data dari seluruh cabang terintegrasi secara langsung tanpa upload file manual. Klik tombol filter cabang untuk memfokuskan tampilan.
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                  Total Nasional: <strong>{db.units.length} Unit</strong> · <strong>{db.servicePlans.length} Plan</strong>
                </span>
                {selectedBranchFilter !== 'ALL' && (
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => setSelectedBranchFilter('ALL')}
                    style={{ fontSize: 11.5, padding: '2px 8px' }}
                  >
                    Reset Filter (Semua)
                  </button>
                )}
              </div>
            </div>

            <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table className="table" style={{ fontSize: 12, width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: 80 }}>Cabang</th>
                    <th>Nama Cabang &amp; Wilayah</th>
                    <th style={{ width: 95, textAlign: 'center' }}>Total Unit</th>
                    <th style={{ width: 95, textAlign: 'center' }}>Total Plan</th>
                    <th style={{ width: 105, textAlign: 'center' }}>Sudah Servis</th>
                    <th style={{ width: 95, textAlign: 'center' }}>Overdue</th>
                    <th style={{ width: 130 }}>Coverage Servis</th>
                    <th style={{ width: 110, textAlign: 'right' }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {suSummaries.map((b) => {
                    const known = KNOWN_BRANCHES.find((k) => k.code === b.branchCode)
                    const isSelected = selectedBranchFilter === b.branchCode
                    const covPct = b.totalPlans > 0 ? Math.round((b.plansDone / b.totalPlans) * 100) : 0
                    const covColor = covPct >= 80 ? 'var(--good)' : covPct >= 50 ? 'var(--warn)' : 'var(--danger)'

                    return (
                      <tr
                        key={b.branchCode}
                        style={isSelected ? { background: 'rgba(37, 99, 235, 0.08)' } : undefined}
                      >
                        <td>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '2px 7px',
                              borderRadius: 5,
                              fontSize: 11.5,
                              fontWeight: 800,
                              fontFamily: 'var(--font-mono)',
                              background: isSelected ? 'var(--accent)' : 'var(--panel-2)',
                              color: isSelected ? '#ffffff' : 'var(--text)',
                              border: isSelected ? 'none' : '1px solid var(--border)',
                            }}
                          >
                            {b.branchCode}
                          </span>
                        </td>
                        <td>
                          <strong style={{ color: 'var(--text)', display: 'block' }}>
                            {known?.name || `Cabang ${b.branchCode}`}
                          </strong>
                          <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                            {known?.region || 'Wilayah Regional'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center', fontWeight: 700 }}>{b.totalUnits}</td>
                        <td style={{ textAlign: 'center', fontWeight: 700 }}>{b.totalPlans}</td>
                        <td style={{ textAlign: 'center', fontWeight: 700, color: 'var(--good)' }}>{b.plansDone}</td>
                        <td style={{ textAlign: 'center', fontWeight: 700, color: b.plansOverdue > 0 ? 'var(--danger)' : 'var(--muted)' }}>
                          {b.plansOverdue}
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <div style={{ flex: 1, height: 6, background: 'var(--border)', borderRadius: 3, overflow: 'hidden' }}>
                              <div style={{ width: `${covPct}%`, height: '100%', background: covColor, borderRadius: 3 }} />
                            </div>
                            <span style={{ fontSize: 11, fontWeight: 750, color: covColor, minWidth: 32, textAlign: 'right' }}>
                              {covPct}%
                            </span>
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className={isSelected ? 'btn primary small' : 'btn ghost small'}
                            onClick={() => setSelectedBranchFilter(isSelected ? 'ALL' : b.branchCode)}
                            style={{ fontSize: 11, padding: '2px 8px' }}
                          >
                            {isSelected ? '✓ Aktif' : '🔎 Filter'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ============ KPI ROW ============ */}
        <div className="kpi-row kpi-row-5">
          {kpis.map((k) => (
            <div key={k.label} className={`kpi-card k-tone-${k.tone}`} onClick={() => nav(k.to)}>
              <div className="kpi-icon">{k.icon}</div>
              <div className="kpi-body">
                <div className="kpi-label">{k.label}</div>
                <div className="kpi-value">{k.value}</div>
                <div className="kpi-sub">{k.sub}</div>
              </div>
            </div>
          ))}
        </div>

        {/* ============ ROW: ring + horizon ============ */}
        <div className="dash-row">
          {/* Donut ring service rate */}
          <section className="panel ring-panel">
            <div className="sec-head">
              <h2>Service Coverage</h2>
              <button className="btn small ghost" onClick={() => nav('/plans')}>Lihat plan →</button>
            </div>
            <div className="ring-wrap">
              <div className="ring-box">
                <svg viewBox="0 0 140 140" className="ring-svg">
                  <circle className="ring-track" cx="70" cy="70" r="60" />
                  <circle className="ring-fill" cx="70" cy="70" r="60" stroke={rateColor} strokeDasharray={ringFill(cov)} style={{ transition: 'stroke-dasharray 1s cubic-bezier(.4,0,.2,1)' }} />
                                  </svg>
                                  <div className="ring-center">
                                    <span className="ring-pct" style={{ color: rateColor }}>{cov}%</span>
                                    <span className="ring-cap">sudah servis</span>
                                  </div>
              </div>
              <div className="ring-stats">
                              <div className="ring-stat">
                                                                                                <span className="rs-dot" style={{ background: 'var(--warn)' }} />
                                                                                                <span className="rs-label">Belum di service</span>
                                                                                                <b>{s.plansBelum}</b>
                                                                                              </div>
                                                                                              <div className="ring-stat">
                                                                                                <span className="rs-dot" style={{ background: 'var(--good)' }} />
                                                                                                <span className="rs-label">Sudah di Service</span>
                                                                                                <b>{s.plansDone}</b>
                                                                                              </div>
                                                                              <div className="ring-stat">
                                                                                <span className="rs-dot" style={{ background: 'var(--danger)' }} />
                                                                                <span className="rs-label">Terlambat</span>
                                                                                <b style={s.plansOverdue ? { color: 'var(--danger)' } : undefined}>{s.plansOverdue}</b>
                                                                              </div>
                            </div>
            </div>
          </section>

          {/* Horizon chart */}
          <section className="panel horizon-panel">
            <div className="sec-head">
              <h2>Plan Service — Horizon</h2>
              <button className="btn small ghost" onClick={() => nav('/plans')}>Semua plan →</button>
            </div>
            <div className="hchart">
              {HORIZON_ORDER.map((h) => {
                const n = s.byHorizon[h]
                const meta = HORIZON_META[h]
                const hh = Math.round((n / maxH) * 100)
                const horizonToPeriod: Record<HorizonKey, string> = {
                  overdue: 'overdue',
                  thisWeek: 'thisWeek',
                  week2: 'w2',
                  week3: 'w3',
                  week4: 'w4',
                  later: 'nextmonth',
                }
                const pKey = horizonToPeriod[h]
                return (
                  <div key={h} className="hrow">
                    <button className="hlabel" onClick={() => nav(`/plans?period=${pKey}`)} title={`${meta.range}`}>
                      <span className="hdot" style={{ background: meta.color }} />
                      {horizonLabel(h)}
                    </button>
                    <div className="hbar-track" onClick={() => nav(`/plans?period=${pKey}`)} style={{ cursor: 'pointer' }}>
                      <div className="hbar" style={{ width: `${Math.max(hh, 6)}%`, background: meta.color }} />
                    </div>
                    <span className="hbar-num">{n}</span>
                  </div>
                )
              })}
            </div>
            <div className="sec-foot">
              <span className="count"><b>{s.byHorizon.thisWeek}</b> due minggu ini · <b>{hTotal}</b> plan open</span>
            </div>
          </section>
        </div>

        {/* ============ ROW: upcoming + alerts ============ */}
        <div className="dash-row">
          {/* Upcoming service */}
          <section className="panel">
            <div className="sec-head">
              <h2>Jadwal Service Berikutnya</h2>
              <button className="btn primary small" onClick={() => nav('/plans?create=1')}><IconCalPlus /> Buat Plan</button>
            </div>
            <div className="up-list">
              {upcoming.map((p) => {
                const u = activeDb.units.find((x) => x.id === p.unitId)
                const tone = TYPE_TONE[(p.serviceType || p.job)] ?? 'pgray'
                return (
                  <div key={p.id} className="up-item" onClick={() => nav(`/plans?planId=${p.id}`)} style={{ cursor: 'pointer' }}>
                    <span className={`up-badge type-${tone}`}>{TYPE_ICON[(p.serviceType || p.job)] ?? '?'}{' '}{(p.serviceType || p.job)}</span>
                    <div className="up-main">
                      <div className="up-title">{u ? `${u.model} · ${u.serial}` : '?'}</div>
                      <div className="up-meta">{customerName(db, u?.customerId)} · {mechanicName(db, p.mechanicId)}</div>
                    </div>
                    <div className="up-right">
                      <div className={`up-when${effDate(db, p, today) === today ? ' today' : ''}`}>{fmt(effDate(db, p, today))}</div>
                      <div className="up-days">{daysLabel(effDate(db, p, today), today)}</div>
                    </div>
                  </div>
                )
              })}
              {upcoming.length === 0 && <div className="empty">Tidak ada plan mendatang. Buat rencana service baru →</div>}
            </div>
          </section>

          {/* Perlu perhatian */}
          <section className="panel">
            <div className="sec-head">
              <h2>Perlu Perhatian</h2>
              <button className="btn small ghost" onClick={() => nav('/mom')}>MOM →</button>
            </div>

            {partGap.length > 0 && (
              <div className="alert-block">
                <div className="alert-block-title"><span className="ab-icon">📦</span> Part belum siap</div>
                {partGap.map((p) => {
                  const u = db.units.find((x) => x.id === p.unitId)
                  return (
                    <div key={p.id} className="alert-line" onClick={() => nav('/parts')}>
                      <span className="al-text">{u ? `${u.model} · ${u.serial}` : '?'} <em>{(p.serviceType || p.job)}</em></span>
                      <span className="al-date">{fmt(effDate(db, p, today))}</span>
                    </div>
                  )
                })}
              </div>
            )}

            <div className="alert-block">
              <div className="alert-block-title"><span className="ab-icon">🎯</span> Action items MOM {momLate.length > 0 && <span className="ab-count">+{momLate.length} overdue</span>}</div>
              {momDue.map((a) => {
                const late = a.dueDate && a.dueDate < today
                return (
                  <div key={a.id} className="alert-line" onClick={() => nav('/mom')}>
                    <span className="al-text">{a.description}</span>
                    <span className={`al-date${late ? ' late' : ''}`}>{a.dueDate ? fmt(a.dueDate) : '—'}</span>
                  </div>
                )
              })}
              {momDue.length === 0 && <div className="small faint">Semua beres, tidak ada action open 🎉</div>}
            </div>
          </section>
        </div>

        {/* ============ footer strip ============ */}
        <div className="dash-strip">
          <span className="strip-item"><IconWrench size={14} /> <b>{db.servicePlans.length}</b> total plans</span>
          <span className="strip-item"><span className="dot" style={{ background: 'var(--good)' }} /> <b>{s.readyOpen.length}</b> part ready</span>
          <span className={`strip-item${s.byHorizon.overdue ? ' strip-alert' : ''}`}><span className="dot" style={{ background: 'var(--danger)' }} /> <b>{s.byHorizon.overdue}</b> overdue</span>
          <span className="strip-item faint">Pekan ini: {fmt(ws)} – {fmt(addDays(ws, 6))}</span>
        </div>
      </div>
    </div>
  )
}