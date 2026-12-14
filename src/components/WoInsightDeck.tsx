import { useEffect, useMemo, useState } from 'react'

/* Insight deck Monitor WO — diagram SVG tanpa dependency.
   Semua angka dihitung dari baris WO yang sudah difilter di halaman. */

export interface DeckRow {
  wo_date: string
  status: string
  sla_status: string
  workflow_status?: string
  mechanic: string
  mechanic_display: string
  age_days: number
  diff_days: number
}

export interface DeckMechanic {
  canonical: string
  label: string
  total: number
  overdue: number
}

interface Props {
  rows: DeckRow[]
  mechanics: DeckMechanic[]
  slaFilter: string
  workflowFilter: string
  onSla: (key: 'OVERDUE' | 'WARNING' | 'OK') => void
  onStage: (stage: string) => void
  onMechanic: (canonical: string) => void
  stageColors: Record<string, string>
}

const SOURCE_LABEL: Record<string, string> = {
  OVERDUE: 'Overdue',
  WARNING: 'Warning',
  OK: 'Aman',
}

function useMounted() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setOn(true), 60)
    return () => window.clearTimeout(t)
  }, [])
  return on
}

/* ── Ring SLA ─────────────────────────────────────────────── */
function SlaRing({
  overdue,
  warning,
  ok,
  total,
  slaFilter,
  onSla,
}: {
  overdue: number
  warning: number
  ok: number
  total: number
  slaFilter: string
  onSla: (k: 'OVERDUE' | 'WARNING' | 'OK') => void
}) {
  const mounted = useMounted()
  const [hover, setHover] = useState<string | null>(null)
  const R = 46
  const C = 2 * Math.PI * R
  const parts = [
    { key: 'OVERDUE' as const, value: overdue, cls: 'red' },
    { key: 'WARNING' as const, value: warning, cls: 'amber' },
    { key: 'OK' as const, value: ok, cls: 'green' },
  ]
  let acc = 0
  const pct = total > 0 ? Math.round((overdue / total) * 100) : 0

  return (
    <div className="wo-ring">
      <div className="wo-ring-plot">
        <svg viewBox="0 0 120 120" role="img" aria-label={`${pct}% WO melewati resolution`}>
          <circle cx="60" cy="60" r={R} className="wo-ring-track" />
          {parts.map((p) => {
            const len = total > 0 ? (p.value / total) * C : 0
            const dash = mounted ? len : 0
            const offset = -acc
            acc += len
            const active = slaFilter === p.key || hover === p.key
            return (
              <circle
                key={p.key}
                cx="60"
                cy="60"
                r={R}
                className={`wo-ring-seg ${p.cls}${active ? ' is-active' : ''}`}
                strokeDasharray={`${dash} ${C - dash}`}
                strokeDashoffset={offset}
                onMouseEnter={() => setHover(p.key)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onSla(p.key)}
              />
            )
          })}
        </svg>
        <div className="wo-ring-center">
          {hover ? (
            <>
              <strong>{parts.find((p) => p.key === hover)?.value ?? 0}</strong>
              <span>{SOURCE_LABEL[hover]}</span>
            </>
          ) : (
            <>
              <strong>{pct}%</strong>
              <span>overdue</span>
            </>
          )}
        </div>
      </div>
      <div className="wo-ring-legend">
        {parts.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`wo-legend-item${slaFilter === p.key ? ' is-on' : ''}`}
            onClick={() => onSla(p.key)}
            onMouseEnter={() => setHover(p.key)}
            onMouseLeave={() => setHover(null)}
          >
            <i className={`wo-dot ${p.cls === 'red' ? 'red' : p.cls === 'amber' ? 'amber' : 'green'}`} />
            {SOURCE_LABEL[p.key]}
            <strong>{p.value}</strong>
          </button>
        ))}
      </div>
    </div>
  )
}

/* ── Tren 14 hari ─────────────────────────────────────────── */
function TrendChart({ rows }: { rows: DeckRow[] }) {
  const mounted = useMounted()
  const [hover, setHover] = useState<number | null>(null)

  const days = useMemo(() => {
    const out: { key: string; label: string; total: number; overdue: number }[] = []
    const map = new Map<string, { total: number; overdue: number }>()
    let latest = 0
    for (const r of rows) {
      const d = new Date(r.wo_date)
      if (Number.isNaN(d.getTime())) continue
      latest = Math.max(latest, d.getTime())
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const cur = map.get(key) || { total: 0, overdue: 0 }
      cur.total++
      if (r.sla_status === 'OVERDUE') cur.overdue++
      map.set(key, cur)
    }
    const today = new Date(latest || Date.now())
    today.setHours(0, 0, 0, 0)
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(d.getDate() - i)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const v = map.get(key) || { total: 0, overdue: 0 }
      out.push({ key, label: `${d.getDate()}/${d.getMonth() + 1}`, total: v.total, overdue: v.overdue })
    }
    return out
  }, [rows])

  const max = Math.max(1, ...days.map((d) => d.total))
  const sum = days.reduce((a, d) => a + d.total, 0)
  const sumOverdue = days.reduce((a, d) => a + d.overdue, 0)
  const peak = days.reduce((a, d) => (d.total > a.total ? d : a), days[0])

  return (
    <div className="wo-trend">
      <div className="wo-trend-head">
        <span>
          <strong>{sum}</strong> WO masuk
        </span>
        <span className="wo-trend-sub">
          <i className="wo-dot red" /> {sumOverdue} overdue
        </span>
      </div>
      <div className="wo-trend-plot" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => {
          const h = mounted ? (d.total / max) * 100 : 0
          const oh = d.total > 0 ? (d.overdue / d.total) * 100 : 0
          return (
            <button
              key={d.key}
              type="button"
              className={`wo-trend-col${hover === i ? ' is-hover' : ''}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              title={`${d.label} · ${d.total} WO (${d.overdue} overdue)`}
            >
              <span className="wo-trend-bar" style={{ height: `${Math.max(h, d.total > 0 ? 6 : 0)}%` }}>
                <span className="wo-trend-bar-overdue" style={{ height: `${oh}%` }} />
              </span>
            </button>
          )
        })}
        {hover !== null && (
          <div className="wo-tip" style={{ left: `${(hover / 13) * 100}%` }}>
            <strong>{days[hover].total} WO</strong>
            <span>
              {days[hover].label} · {days[hover].overdue} overdue
            </span>
          </div>
        )}
      </div>
      <div className="wo-trend-axis">
        <span>{days[0].label}</span>
        <span className="wo-trend-peak">puncak {peak.label} · {peak.total}</span>
        <span>{days[days.length - 1].label}</span>
      </div>
    </div>
  )
}

/* ── Pipeline stage ───────────────────────────────────────── */
function StageFunnel({
  stages,
  workflowFilter,
  onStage,
  stageColors,
}: {
  stages: { label: string; value: number }[]
  workflowFilter: string
  onStage: (s: string) => void
  stageColors: Record<string, string>
}) {
  const mounted = useMounted()
  const max = Math.max(1, ...stages.map((s) => s.value))
  const total = stages.reduce((a, s) => a + s.value, 0)

  return (
    <div className="wo-funnel">
      {stages.length === 0 && <div className="wo-deck-empty">Tidak ada data stage.</div>}
      {stages.slice(0, 5).map((s) => {
        const pct = total > 0 ? Math.round((s.value / total) * 100) : 0
        const color = stageColors[s.label] || 'var(--wo-blue)'
        return (
          <button
            key={s.label}
            type="button"
            className={`wo-funnel-row${workflowFilter === s.label ? ' is-on' : ''}`}
            onClick={() => onStage(s.label)}
            title={`Filter stage ${s.label}`}
          >
            <span className="wo-funnel-label" title={s.label}>
              {s.label}
            </span>
            <span className="wo-funnel-track">
              <span
                className="wo-funnel-fill"
                style={{ width: mounted ? `${(s.value / max) * 100}%` : 0, background: color }}
              />
            </span>
            <span className="wo-funnel-value">{s.value}</span>
            <span className="wo-funnel-pct">{pct}%</span>
          </button>
        )
      })}
    </div>
  )
}

/* ── Beban mekanik ────────────────────────────────────────── */
function MechanicLoad({
  mechanics,
  onMechanic,
}: {
  mechanics: DeckMechanic[]
  onMechanic: (c: string) => void
}) {
  const mounted = useMounted()
  const top = mechanics.filter((m) => m.total > 0).slice(0, 6)
  const max = Math.max(1, ...top.map((m) => m.total))

  return (
    <div className="wo-load">
      {top.length === 0 && <div className="wo-deck-empty">Belum ada mekanik dengan WO.</div>}
      {top.map((m) => {
        const initials = m.label
          .split(' ')
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0])
          .join('')
          .toUpperCase()
        return (
          <button
            key={m.canonical}
            type="button"
            className="wo-load-row"
            onClick={() => onMechanic(m.canonical)}
            title={`Fokus ke ${m.label}`}
          >
            <span className="wo-load-avatar">{initials}</span>
            <span className="wo-load-name" title={m.label}>
              {m.label.split(' ').slice(0, 2).join(' ')}
            </span>
            <span className="wo-load-track">
              <span className="wo-load-fill" style={{ width: mounted ? `${(m.total / max) * 100}%` : 0 }} />
            </span>
            <span className="wo-load-value">{m.total}</span>
          </button>
        )
      })}
    </div>
  )
}

/* ── Deck ─────────────────────────────────────────────────── */
export default function WoInsightDeck({
  rows,
  mechanics,
  slaFilter,
  workflowFilter,
  onSla,
  onStage,
  onMechanic,
  stageColors,
}: Props) {
  const active = rows.filter((r) => r.status === 'ACTIVE')
  const overdue = active.filter((r) => r.sla_status === 'OVERDUE').length
  const warning = active.filter((r) => r.sla_status === 'WARNING').length
  const ok = active.filter((r) => r.sla_status === 'OK').length
  const avgAge = active.length ? active.reduce((a, r) => a + r.age_days, 0) / active.length : 0
  const oldest = active.reduce((a, r) => Math.max(a, r.age_days), 0)

  const stages = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of rows) {
      if (r.status !== 'ACTIVE') continue
      const st = r.workflow_status || 'In Progress'
      map.set(st, (map.get(st) || 0) + 1)
    }
    return Array.from(map.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
  }, [rows])

  const topLoading = useMemo(
    () => [...mechanics].filter((m) => m.total > 0).sort((a, b) => b.total - a.total),
    [mechanics],
  )

  return (
    <div className="wo-deck">
      <section className="wo-deck-card">
        <header className="wo-deck-head">
          <h3>Kesehatan SLA</h3>
          <span>{active.length} WO aktif</span>
        </header>
        <SlaRing
          overdue={overdue}
          warning={warning}
          ok={ok}
          total={active.length}
          slaFilter={slaFilter}
          onSla={onSla}
        />
        <div className="wo-ring-stats">
          <div>
            <span>Rata-rata umur WO</span>
            <strong>{avgAge.toFixed(1).replace('.', ',')} hari</strong>
          </div>
          <div>
            <span>WO tertua</span>
            <strong>{oldest} hari</strong>
          </div>
        </div>
      </section>

      <section className="wo-deck-card">
        <header className="wo-deck-head">
          <h3>Tren masuk · 14 hari data</h3>
          <span>klik/hover batang</span>
        </header>
        <TrendChart rows={rows} />
      </section>

      <section className="wo-deck-card">
        <header className="wo-deck-head">
          <h3>Pipeline stage</h3>
          <span>klik untuk filter</span>
        </header>
        <StageFunnel stages={stages} workflowFilter={workflowFilter} onStage={onStage} stageColors={stageColors} />
      </section>

      <section className="wo-deck-card">
        <header className="wo-deck-head">
          <h3>Beban mekanik</h3>
          <span>{topLoading.length} orang</span>
        </header>
        <MechanicLoad mechanics={topLoading} onMechanic={onMechanic} />
      </section>
    </div>
  )
}
