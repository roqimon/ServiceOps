import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../useApp'
import { serviceStats, horizonFor, HORIZON_ORDER, HORIZON_LABEL, effDate } from '../rules'
import { useRefSettings } from '../refSettings'
import { fmt, fmtHM } from '../dates'
import { customerName, unitLabel, mechanicNames, horizonLabel, PART_STATUS_LABEL } from '../selectors'
import { Badge } from '../ui/Badge'
import type { Tone } from '../ui/Badge'
import { IconChart, IconBox } from '../ui/Icons'

const PART_ORDER = ['ready', 'partial', 'not-ready', 'by-customer'] as const
const PART_TONE: Record<string, Tone> = { ready: 'green', partial: 'amber', 'not-ready': 'red', 'by-customer': 'blue' }
const PART_COLOR: Record<string, string> = {
  ready: 'var(--good)', partial: 'var(--warn)', 'not-ready': 'var(--danger)', 'by-customer': 'var(--accent)',
}
const HORIZON_COLOR: Record<string, string> = {
  overdue: 'var(--danger)', thisWeek: 'var(--accent)', week2: 'var(--info)',
  week3: 'var(--ps3)', week4: 'var(--hz-w4)', later: 'var(--faint)',
}

export default function Reports() {
  const { db } = useApp()
    const nav = useNavigate()
    const s = serviceStats(db)
    const refSettings = useRefSettings()

  const kpis: { l: string; v: string; sub: string; t: Tone; to: string }[] = [
    { l: 'Unit Service Rate', v: `${s.serviceRate}%`, sub: `${s.servicedCount} dari ${s.totalUnits} unit`, t: s.serviceRate >= 80 ? 'green' : s.serviceRate >= 50 ? 'amber' : 'red', to: '/plans' },
    { l: 'Overdue Plans', v: String(s.byHorizon.overdue), sub: 'perlu tindakan segera', t: s.byHorizon.overdue ? 'red' : 'green', to: '/plans' },
    { l: 'Part Readiness', v: s.readiness == null ? '—' : `${s.readiness}%`, sub: `${s.notReadyOpen.length} belum siap`, t: s.notReadyOpen.length ? 'amber' : 'green', to: '/parts' },
    { l: 'Open MOM Actions', v: String(s.openMomActions), sub: 'action item belum tuntas', t: s.openMomActions ? 'amber' : 'green', to: '/mom' },
  ]

  // FIX: readiness hanya dari OPEN plans (satu sumber kebenaran = serviceStats)
  const readinessPlans = useMemo(
    () => db.servicePlans.filter((p) => p.status !== 'done' && p.partStatus != null),
    [db.servicePlans],
  )
  const byPart = useMemo(() => {
    const m: Record<string, number> = { ready: 0, partial: 0, 'not-ready': 0, 'by-customer': 0 }
    for (const p of readinessPlans) if (p.partStatus) m[p.partStatus]++
    return m
  }, [readinessPlans])
  const checkedTotal = readinessPlans.length
  const readyCount = byPart.ready
  const pct = checkedTotal ? Math.round((readyCount / checkedTotal) * 100) : 0

  const overdue = useMemo(
      () => [...s.overduePlans].sort((a, b) => effDate(db, a).localeCompare(effDate(db, b))),
      [s.overduePlans, db, refSettings],
    )
  // gap = open plans part belum ready, horizon thisWeek/week2 (dari rules)
  const gaps = s.partGapPlans

  // forecast part: agregasi kebutuhan dari plan open → material, qty, horizon
  const forecast = useMemo(() => {
    const openIds = new Set(db.servicePlans.filter((p) => p.status !== 'done').map((p) => p.id))
    const rows = db.partRequirements.filter((r) => openIds.has(r.servicePlanId))
    const byMat = new Map<string, { code: string; desc: string; qty: number; plans: number }>()
    for (const r of rows) {
      const cur = byMat.get(r.material) ?? { code: r.material, desc: r.description, qty: 0, plans: 0 }
      cur.qty += r.qty
      cur.plans++
      byMat.set(r.material, cur)
    }
    return [...byMat.values()].sort((a, b) => b.qty - a.qty).slice(0, 10)
  }, [db.servicePlans, db.partRequirements])

  // by product family
  const families = useMemo(() => {
    const m = new Map<string, { units: number; open: number; done: number }>()
    for (const u of db.units) {
      const f = u.productFamily || 'Lainnya'
      const cur = m.get(f) ?? { units: 0, open: 0, done: 0 }
      cur.units++
      m.set(f, cur)
    }
    for (const p of db.servicePlans) {
          const u = db.units.find((x) => x.id === p.unitId) || db.units.find((x) => p.serial && x.serial === p.serial)
          if (!u) continue
      const f = u.productFamily || 'Lainnya'
      const cur = m.get(f)!
      if (p.status === 'done') cur.done++
      else cur.open++
    }
    return [...m.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.units - a.units)
  }, [db.units, db.servicePlans])

  // open plans by horizon — chart
  const horizonBars = HORIZON_ORDER.map((h) => ({ h, n: s.byHorizon[h] }))
  const maxHorizon = Math.max(1, ...horizonBars.map((b) => b.n))

  return (
    <div>
      <header className="topbar">
        <h1>Reports</h1>
      </header>

      <div className="content">
        <div className="kpi-row mb">
          {kpis.map((k) => (
            <div key={k.l} className={`kpi-card k-tone-${k.t}`} data-tone={k.t} onClick={() => nav(k.to)}>
              <div className="kpi-icon">
                {k.t === 'green' || k.t === 'red' ? <IconChart size={19} /> : <IconBox size={19} />}
              </div>
              <div className="kpi-body">
                <div className="kpi-label">{k.l}</div>
                <div className="kpi-value" style={{ color: toneColor(k.t) }}>{k.v}</div>
                <div className="kpi-sub">{k.sub}</div>
              </div>
            </div>
          ))}
        </div>

        {/* ================= PART READINESS — fixed & richer ================= */}
        <div className="panel mb">
          <div className="rep-head">
            <div>
              <h3>Part Readiness</h3>
              <div className="rep-sub">Kesiapan part untuk seluruh plan terbuka · {checkedTotal} plan dinilai</div>
            </div>
            <button className="btn small" onClick={() => nav('/parts')}>Ke Spare Parts →</button>
          </div>

          <div className="readiness-row">
            <div className="donut-wrap">
              <Donut pct={pct} />
            </div>
            <div className="readiness-main">
              <div className="stackbar" title={`${readyCount} ready dari ${checkedTotal} dinilai`}>
                {PART_ORDER.map((k) => {
                  const c = byPart[k] ?? 0
                  return c > 0 && (
                    <span key={k} style={{ width: `${Math.round((c / Math.max(1, checkedTotal)) * 100)}%`, background: PART_COLOR[k] }} />
                  )
                })}
              </div>
              <div className="legend-inline" style={{ marginTop: 8 }}>
                {PART_ORDER.map((k) => (
                  <span key={k} className="flex" style={{ gap: 5, alignItems: 'center' }}>
                    <span className="dot" style={{ background: PART_COLOR[k] }} />
                    {PART_STATUS_LABEL[k]} <b className="num">{byPart[k] ?? 0}</b>
                  </span>
                ))}
              </div>
              <div className="readiness-note">
                <b className={pct >= 80 ? 'ok' : pct >= 50 ? 'warn' : 'bad'}>{pct}%</b> siap dari plan terbuka
                {readyCount === checkedTotal && checkedTotal > 0 ? ' · semua part siap 🎉' : ` · ${checkedTotal - readyCount} plan masih butuh part`}
              </div>
            </div>
          </div>

          {gaps.length > 0 && (
            <div className="gap-block">
              <div className="small muted mb" style={{ fontWeight: 700 }}>Part Gap · 2 minggu ke depan ({gaps.length} plan)</div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Unit</th><th>Pekerjaan</th><th>Part</th><th>Dijadwalkan</th><th>Mechanic</th></tr></thead>
                  <tbody>
                    {gaps.map((p) => (
                      <tr key={p.id}>
                        <td className="link" onClick={() => nav('/plans')}>{unitLabel(db, p.unitId)}</td>
                        <td><Badge tone="blue">{p.job}</Badge></td>
                        <td><Badge tone={PART_TONE[p.partStatus ?? ''] ?? 'gray'}>{PART_STATUS_LABEL[p.partStatus ?? ''] ?? '—'}</Badge></td>
                        <td className="num" style={{ color: 'var(--danger)' }}>{fmt(effDate(db, p))}</td>
                        <td>{mechanicNames(db, p.mechanicIds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="cards grid-2">
          {/* by horizon */}
          <div className="panel">
            <h3>Open Plans per Horizon</h3>
            <div className="hchart">
              {horizonBars.map(({ h, n }) => (
                <div key={h} className="hrow">
                  <span className="hz-label">{horizonLabel(h)}</span>
                  <div className="hbar-track">
                    <div className="hbar" style={{ width: `${Math.max((n / maxHorizon) * 100, n ? 6 : 2)}%`, background: HORIZON_COLOR[h] }} />
                  </div>
                  <span className="hbar-num">{n}</span>
                </div>
              ))}
            </div>
          </div>

          {/* overdue top list */}
          <div className="panel">
            <h3>Overdue Plans ({overdue.length})</h3>
            {overdue.length === 0 ? (
              <div className="empty">Tidak ada plan overdue 🎉</div>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Unit</th><th>Type</th><th>Dijadwalkan</th><th>Mechanic</th></tr></thead>
                  <tbody>
                    {overdue.map((p) => (
                      <tr key={p.id}>
                        <td className="link" onClick={() => nav('/plans')}>{unitLabel(db, p.unitId)}</td>
                        <td><Badge tone="blue">{p.job}</Badge></td>
                        <td className="num" style={{ color: 'var(--danger)' }}>{fmt(effDate(db, p))}</td>
                        <td>{mechanicNames(db, p.mechanicIds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="cards grid-2 mt">
          {/* part forecast */}
          <div className="panel">
            <h3>Part Requirement Forecast</h3>
            {forecast.length === 0 ? (
              <div className="empty">Belum ada kebutuhan part dari plan terbuka.</div>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Material</th><th>Deskripsi</th><th>Qty</th><th>Plan</th></tr></thead>
                  <tbody>
                    {forecast.map((f) => (
                      <tr key={f.code}>
                        <td className="mono" style={{ fontWeight: 700 }}>{f.code}</td>
                        <td>{f.desc}</td>
                        <td className="num"><strong>{f.qty}</strong></td>
                        <td className="num">{f.plans}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* per family */}
          <div className="panel">
            <h3>Per Product Family</h3>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Family</th><th>Unit</th><th>Open</th><th>Done</th><th>Rate</th></tr></thead>
                <tbody>
                  {families.map((f) => (
                    <tr key={f.name}>
                      <td>{f.name}</td>
                      <td className="num">{f.units}</td>
                      <td className="num">{f.open}</td>
                      <td className="num">{f.done}</td>
                      <td className="num">
                        <Badge tone={f.units && f.done / f.units >= 0.8 ? 'green' : f.units && f.done / f.units >= 0.5 ? 'amber' : 'red'}>
                          {f.units ? Math.round((f.done / f.units) * 100) : 0}%
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* ringkasan per unit */}
        <div className="panel mt">
          <h3>Ringkasan Service per Unit ({db.units.length})</h3>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>Unit</th><th>Customer</th><th>HM</th><th>Service rampung</th><th>Plan berikutnya</th><th>Next type</th></tr>
              </thead>
              <tbody>
                {db.units.map((u) => {
                  const plans = db.servicePlans.filter((p) => p.unitId === u.id || (p.serial && u.serial && p.serial === u.serial)).sort((a, b) => effDate(db, a).localeCompare(effDate(db, b)))
                  const done = plans.filter((p) => p.status === 'done').length
                  const next = plans.find((p) => p.status !== 'done')
                  return (
                    <tr key={u.id}>
                      <td className="link" onClick={() => nav('/plans')}>{u.model} · {u.serial}</td>
                      <td>{customerName(db, u.customerId)}</td>
                      <td className="num">{fmtHM(u.hm)}</td>
                      <td><Badge tone={done > 0 ? 'green' : 'gray'}>{done}</Badge></td>
                      <td className="num">{next ? fmt(effDate(db, next)) : '—'}</td>
                      <td>{next ? <Badge tone="blue">{next.job}</Badge> : <span className="faint">—</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Donut ring — proporsional, gap sesuai persentase. */
function Donut({ pct }: { pct: number }) {
  const C = 2 * Math.PI * 52
  const dash = (pct / 100) * C
  return (
    <div className="donut">
      <svg viewBox="0 0 120 120">
        <circle className="donut-track" cx="60" cy="60" r="52" />
        <circle className="donut-fill" cx="60" cy="60" r="52" strokeDasharray={`${dash} ${C - dash}`} />
      </svg>
      <div className="donut-inner">
        <strong>{pct}%</strong>
        <span>Ready</span>
      </div>
    </div>
  )
}

function toneColor(t: Tone): string {
  const map: Record<Tone, string> = {
    green: 'var(--good)', amber: 'var(--warn)', red: 'var(--danger)', blue: 'var(--accent)',
    gray: 'var(--faint)', slate: 'var(--faint)', neutral: 'var(--muted)',
    fgc: 'var(--ps-fgc)', ps1: 'var(--ps1)', ps2: 'var(--ps2)', ps3: 'var(--ps3)',
  }
  return map[t]
}