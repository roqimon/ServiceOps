import { useState, useMemo } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { ServicePlan, Unit } from '../types'
import { upsert, remove } from '../db'
import { addDays, fmtMonthLong, parseISO, startOfWeek, todayISO, toISO, fmt, diffDays } from '../dates'
import { customerName, mechanicNames, resolvePlanUnit, resolvePlanCustomer, normalizeCustomerName } from '../selectors'
import { cleanModel, effDate } from '../rules'
import { useRefSettings } from '../refSettings'
import { useTheme } from '../theme'
import { PlanServiceModal } from './PlansModal'
import { getCustomerTheme, getCustomerInitials, getCustomerShortName, type CustomerTheme } from '../customerColors'
import { Badge, type Tone } from '../ui/Badge'
import { Modal } from '../ui/Modal'
import { IconCalPlus, IconWrench } from '../ui/Icons'
import { useIsMobile } from '../utils/useIsMobile'

const WEEK_DAYS = [
  { key: 'Sen', label: 'Sen' },
  { key: 'Sel', label: 'Sel' },
  { key: 'Rab', label: 'Rab' },
  { key: 'Kam', label: 'Kam' },
  { key: 'Jum', label: 'Jum' },
  { key: 'Sab', label: 'Sab', weekend: true },
  { key: 'Min', label: 'Min', weekend: true },
]

/** Tone badge per job type */
function getJobTone(job: string): Tone {
  const j = job.trim().toUpperCase()
  if (j === 'FGC') return 'fgc'
  if (j === 'PS1') return 'ps1'
  if (j === 'PS2') return 'ps2'
  if (j === 'PS3') return 'ps3'
  return 'neutral'
}

/** Format Date to full Indonesian (e.g. 'Rabu, 2 September 2026') */
function fmtDateIndo(d: string): string {
  try {
    const dt = parseISO(d)
    return dt.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  } catch {
    return fmt(d)
  }
}

/** Helper interface for grouping plans by customer */
interface CustomerDayGroup {
  customerId: string
  customerName: string
  theme: CustomerTheme
  plans: ServicePlan[]
  units: Unit[]
}

export default function CalendarPage() {
  const isMobile = useIsMobile(768)
  const { db } = useApp()
  const { canEdit } = useAuth()
  const { theme } = useTheme()
  const isDark = theme === 'dark'
  const today = todayISO()
    const refSettings = useRefSettings()

  // Navigation state (defaults to today's month)
  const [anchor, setAnchor] = useState<string>(today)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null)

  // Modal states
  const [editPlan, setEditPlan] = useState<ServicePlan | null>(null)
  const [createModal, setCreateModal] = useState<{ open: boolean; initialDate?: string; initialUnitId?: string }>({
    open: false,
  })

  // Date calculation for monthly 42-cell grid
  const monthAnchor = parseISO(anchor)
  const [ay, am] = [monthAnchor.getFullYear(), monthAnchor.getMonth()]
  const firstOfMonth = toISO(new Date(ay, am, 1))
  const yearMonth = firstOfMonth.slice(0, 7)
  const gridStart = startOfWeek(firstOfMonth)
  const cells: string[] = []
  for (let i = 0; i < 42; i++) cells.push(addDays(gridStart, i))

  // Active plans
  const activePlans = useMemo(() => {
    return db.servicePlans.filter((p) => p.status !== 'done')
  }, [db.servicePlans])

  // Map plans for each date grouped by customer
  const plansByDate = useMemo(() => {
    const map = new Map<string, CustomerDayGroup[]>()

    cells.forEach((d) => {
      const dayPlans = activePlans.filter((p) => effDate(db, p) === d)
      if (dayPlans.length === 0) {
        map.set(d, [])
        return
      }

      // Group by customer
      const custMap = new Map<string, { customerId: string; customerName: string; plans: ServicePlan[]; units: Unit[] }>()

      dayPlans.forEach((p) => {
        const u = resolvePlanUnit(db, p)
        const c = resolvePlanCustomer(db, p)
        const cId = c?.id || u?.customerId || normalizeCustomerName(p.customerName) || 'unknown'
        const cName = c?.name || (u ? customerName(db, u.customerId) : (p.customerName || 'Customer Lain'))

        if (!custMap.has(cId)) {
          custMap.set(cId, { customerId: cId, customerName: cName, plans: [], units: [] })
        }
        const item = custMap.get(cId)!
        item.plans.push(p)
        if (u && !item.units.some((un) => un.id === u.id)) {
          item.units.push(u)
        }
      })

      const groups: CustomerDayGroup[] = Array.from(custMap.values()).map((g) => ({
        ...g,
        theme: getCustomerTheme(g.customerName || g.customerId),
      }))

      map.set(d, groups)
    })

    return map
      }, [cells, activePlans, db, refSettings])

  // Navigation handlers
  function moveMonth(delta: number) {
    const dt = parseISO(anchor)
    dt.setDate(1)
    dt.setMonth(dt.getMonth() + delta)
    setAnchor(toISO(dt))
  }

  function jumpToToday() {
    setAnchor(today)
  }

  // Quick action: Change status of plan
  function handleToggleStatus(p: ServicePlan, newStatus: ServicePlan['status']) {
    if (!canEdit) return
    upsert('servicePlans', {
      ...p,
      status: newStatus,
      updatedAt: new Date().toISOString(),
    })
  }

  // Quick action: Delete plan
  function handleDeletePlan(p: ServicePlan) {
    if (!canEdit) return
    if (confirm(`Hapus plan pekerjaan ${p.job} untuk unit ini?`)) {
      ;(db.partRequirements || []).filter((r) => r.servicePlanId === p.id).forEach((r) => remove('partRequirements', r.id))
      remove('servicePlans', p.id)
    }
  }

  // Selected date data for Day Overview Modal
  const selectedDateGroups = selectedDate ? plansByDate.get(selectedDate) || [] : []
  const selectedDateTotalPlans = selectedDateGroups.reduce((acc, g) => acc + g.plans.length, 0)
  const selectedDateTotalUnits = selectedDateGroups.reduce((acc, g) => acc + g.units.length, 0)

  return (
    <div className="cal-fullscreen-container">
      {/* Sleek Minimal Navigation Bar: < Bulan > | Hari ini | + Buat Plan */}
      <div className="cal-single-topbar">
        <div className="cal-nav-simple">
          <button className="cal-nav-btn" onClick={() => moveMonth(-1)} title="Bulan Sebelumnya">
            ‹
          </button>
          <span className="cal-month-title">{fmtMonthLong(firstOfMonth)}</span>
          <button className="cal-nav-btn" onClick={() => moveMonth(1)} title="Bulan Berikutnya">
            ›
          </button>
          <button className="cal-nav-btn primary" onClick={jumpToToday} style={{ marginLeft: 6 }}>
            Hari ini
          </button>
        </div>

        <div>
          {canEdit && (
            <button
              className="btn primary small"
              onClick={() => setCreateModal({ open: true, initialDate: today })}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <IconCalPlus size={14} />
              + Buat Plan
            </button>
          )}
        </div>
      </div>

      {/* 1-Screen Full Month Matrix */}
      <div className="cal-fullscreen-grid">
        {/* Weekday Row */}
        <div className="cal-weekdays-bar">
          {WEEK_DAYS.map((wd) => (
            <div key={wd.key} className={`cal-weekday-simple ${wd.weekend ? 'weekend' : ''}`}>
              {wd.label}
            </div>
          ))}
        </div>

        {/* 42 Date Boxes Grid (Fills remaining height evenly) */}
        <div className="cal-month-matrix">
          {cells.map((d) => {
            const isToday = d === today
            const outOfMonth = d.slice(0, 7) !== yearMonth
            const dow = new Date(d + 'T00:00:00').getDay()
            const isWeekend = dow === 0 || dow === 6
            const groups = plansByDate.get(d) || []
            const totalPlans = groups.reduce((acc, g) => acc + g.plans.length, 0)
            const isOverdue = d < today && totalPlans > 0
            const dayNum = Number(d.slice(8, 10))

            return (
              <div
                key={d}
                className={`cal-cell-compact ${outOfMonth ? 'out-month' : ''} ${isToday ? 'is-today' : ''} ${
                  isWeekend ? 'weekend' : ''
                } ${isOverdue ? 'has-overdue' : ''}`}
                onClick={() => {
                  setSelectedDate(d)
                  setSelectedCustomerId(null)
                }}
                title={`Klik tanggal ${fmt(d)} untuk melihat list customer & edit/tambah pekerjaan`}
              >
                {/* Cell Mini Header: Date Number & Hover + */}
                <div className="cal-cell-header-mini">
                  <span className="cal-date-num-mini">
                    {dayNum}
                    {isToday && <span className="cal-today-dot" title="Hari Ini" />}
                  </span>

                  {canEdit && (
                    <button
                      type="button"
                      className="cal-add-mini-btn"
                      onClick={(e) => {
                        e.stopPropagation()
                        setCreateModal({ open: true, initialDate: d })
                      }}
                      title={`+ Tambah plan pada ${fmt(d)}`}
                    >
                      +
                    </button>
                  )}
                </div>

                {/* 1-Line Customer Rows (Scrolls if many customers) */}
                {/* Mobile: Bulatan/Badge Angka Pekerjaan per Customer | Desktop: Full Row */}
                {isMobile ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, justifyContent: 'center', alignItems: 'center', marginTop: 3 }}>
                    {groups.map((g) => (
                      <span
                        key={g.customerId}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 10,
                          fontWeight: 800,
                          borderRadius: 9999,
                          minWidth: 17,
                          height: 17,
                          padding: '0 3px',
                          background: g.theme.accent,
                          color: '#fff',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.3)',
                          lineHeight: 1,
                        }}
                        title={`${g.customerName}: ${g.plans.length} pekerjaan (${g.plans.map((p) => p.job).join(', ')})`}
                      >
                        {g.plans.length}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="cal-items-scroll-list">
                    {groups.map((g) => {
                      const jobsSummary = g.plans.map((p) => p.job).join(', ')
                      const count = g.plans.length
                      return (
                        <div
                          key={g.customerId}
                          className="cal-cust-row-single"
                          style={{
                            background: isDark ? g.theme.bgDark : g.theme.bgLight,
                            borderColor: isDark ? g.theme.borderDark : g.theme.borderLight,
                            color: isDark ? g.theme.textDark : g.theme.textLight,
                          }}
                          onClick={(e) => {
                            e.stopPropagation()
                            setSelectedDate(d)
                            setSelectedCustomerId(g.customerId)
                          }}
                          title={`Customer: ${g.customerName}\nUnit: ${g.units.map((u) => u.model).join(', ')}\nJob: ${jobsSummary}\nKlik untuk detail, edit, atau tambah pekerjaan.`}
                        >
                          <span
                            className="cal-cust-row-dot"
                            style={{ background: g.theme.accent }}
                          />
                          <span className="cal-cust-row-name">
                            {getCustomerShortName(g.customerName)}
                          </span>
                          {count > 1 && (
                            <span
                              className="cal-cust-row-count"
                              style={{ background: isDark ? g.theme.borderDark : g.theme.borderLight, color: isDark ? g.theme.textDark : g.theme.textLight }}
                            >
                              {count}
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* =========================================================================
          DAY OVERVIEW MODAL: Detail List Per Customer & Aksi Edit / Tambah
          ========================================================================= */}
      {selectedDate && (
        <Modal
          title={
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 16, fontWeight: 850 }}>
                📅 Jadwal Servis: {fmtDateIndo(selectedDate)}
              </span>
              {selectedDate === today && <Badge tone="fgc">Hari Ini</Badge>}
              {selectedDate < today && selectedDateTotalPlans > 0 && <Badge tone="red">Overdue ({diffDays(selectedDate, today)} Hari Lalu)</Badge>}
            </div>
          }
          onClose={() => {
            setSelectedDate(null)
            setSelectedCustomerId(null)
          }}
          width={800}
          footer={
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
              {canEdit ? (
                <button
                  className="btn primary small"
                  onClick={() => {
                    setCreateModal({ open: true, initialDate: selectedDate })
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <IconCalPlus size={14} />
                  + Tambah Pekerjaan di Tanggal Ini
                </button>
              ) : (
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>🔒 Mode Lihat (Read-Only)</span>
              )}
              <button className="btn small" onClick={() => setSelectedDate(null)}>
                Tutup
              </button>
            </div>
          }
        >
          <div className="cal-day-modal-body">
            {/* KPI Summary Bar */}
            <div className="cal-day-kpi-bar">
              <div className="cal-day-kpi-item">
                <span className="cal-day-kpi-label">Total Pelanggan</span>
                <span className="cal-day-kpi-val">{selectedDateGroups.length}</span>
              </div>
              <div className="cal-day-kpi-item">
                <span className="cal-day-kpi-label">Total Unit</span>
                <span className="cal-day-kpi-val">{selectedDateTotalUnits}</span>
              </div>
              <div className="cal-day-kpi-item">
                <span className="cal-day-kpi-label">Total Pekerjaan</span>
                <span className="cal-day-kpi-val">{selectedDateTotalPlans}</span>
              </div>
            </div>

            {/* List Grouped by Customer */}
            {selectedDateGroups.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '36px 20px',
                  background: 'var(--bg-soft)',
                  borderRadius: 12,
                  border: '1px dashed var(--border-strong)',
                }}
              >
                <div style={{ fontSize: 28, marginBottom: 8 }}>📋</div>
                <h4 style={{ margin: '0 0 4px 0', fontSize: 15 }}>Belum Ada Rencana Servis</h4>
                <p className="small faint" style={{ margin: '0 0 14px 0' }}>
                  Tidak ada jadwal pekerjaan servis pada tanggal {fmt(selectedDate)}.
                </p>
                {canEdit && (
                  <button
                    className="btn primary small"
                    onClick={() => setCreateModal({ open: true, initialDate: selectedDate })}
                  >
                    + Jadwalkan Servis Baru Pada Tanggal Ini
                  </button>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {selectedDateGroups.map((group) => {
                  const isHighlighted = selectedCustomerId === group.customerId
                  return (
                    <div
                      key={group.customerId}
                      className="cal-day-cust-group"
                      style={
                        isHighlighted
                          ? { borderColor: group.theme.accent, boxShadow: `0 0 0 2px ${group.theme.accent}` }
                          : undefined
                      }
                    >
                      {/* Customer Header */}
                      <div
                        className="cal-day-cust-head"
                        style={{
                          background: isDark ? group.theme.bgDark : group.theme.bgLight,
                          borderColor: isDark ? group.theme.borderDark : group.theme.borderLight,
                        }}
                      >
                        <div className="cal-day-cust-title">
                          <span
                            className="cal-cust-avatar"
                            style={{
                              background: group.theme.accent,
                              width: 24,
                              height: 24,
                              fontSize: 11,
                              borderRadius: 6,
                            }}
                          >
                            {getCustomerInitials(group.customerName)}
                          </span>
                          <div>
                            <div style={{ fontWeight: 800, fontSize: 13.5, color: isDark ? group.theme.textDark : group.theme.textLight }}>
                              {group.customerName}
                            </div>
                            <div className="small" style={{ opacity: 0.8, color: isDark ? group.theme.textDark : group.theme.textLight }}>
                              {group.units.length} Unit Terjadwal · {group.plans.length} Pekerjaan
                            </div>
                          </div>
                        </div>

                        {/* Customer Quick Add Button */}
                        {canEdit && (
                          <button
                            className="btn small"
                            onClick={() => {
                              const firstUnitId = group.units[0]?.id
                              setCreateModal({
                                open: true,
                                initialDate: selectedDate,
                                initialUnitId: firstUnitId,
                              })
                            }}
                            style={{
                              background: group.theme.accent,
                              color: '#ffffff',
                              borderColor: group.theme.accent,
                              fontWeight: 700,
                            }}
                          >
                            + Tambah Plan Customer Ini
                          </button>
                        )}
                      </div>

                      {/* Customer Plans Rows */}
                      <div className="cal-day-plans-list">
                        {group.plans.map((p) => {
                          const u = db.units.find((x) => x.id === p.unitId)
                          const tone = getJobTone(p.job)
                          const mechanic = mechanicNames(db, p.mechanicIds || (p.mechanicId ? [p.mechanicId] : []))

                          return (
                            <div key={p.id} className="cal-day-plan-row">
                              <div className="cal-plan-main-info">
                                <div className="cal-plan-unit-title">
                                  <span className="unit-model-badge">
                                    {cleanModel(u?.model || p.unitModel) || 'Unit'}
                                  </span>
                                  <span style={{ fontWeight: 750, fontSize: 13 }}>
                                    SN: {u?.serial || p.serial || '—'}
                                  </span>
                                  {u?.hm !== undefined && (
                                    <span className="small faint">({u.hm} HM)</span>
                                  )}
                                </div>

                                <div className="cal-plan-meta-row">
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <IconWrench size={13} />
                                    Mekanik: <b>{mechanic || 'Belum Ditugaskan'}</b>
                                  </span>
                                  <span>·</span>
                                  <span>
                                    Basis: <b>{p.basis === 'time' ? 'Waktu (Bulan)' : p.basis === 'hm' ? 'HM Target' : 'Manual'}</b>
                                  </span>
                                  {p.overrideNote && (
                                    <>
                                      <span>·</span>
                                      <span className="small faint" title={p.overrideNote}>
                                        Catatan: <i>{p.overrideNote}</i>
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* Badges Row */}
                              <div className="cal-plan-badges-row">
                                <Badge tone={tone}>{p.job}</Badge>

                                {p.partStatus === 'ready' && <Badge tone="green">Part Ready</Badge>}
                                {p.partStatus === 'partial' && <Badge tone="amber">Part Partial</Badge>}
                                {p.partStatus === 'not-ready' && <Badge tone="red">Part Belum Siap</Badge>}
                                {p.partStatus === 'by-customer' && <Badge tone="blue">By Customer</Badge>}

                                {p.status === 'planned' && <Badge tone="blue">Planned</Badge>}
                                {p.status === 'in-progress' && <Badge tone="amber">In Progress</Badge>}
                                {p.status === 'done' && <Badge tone="green">Done</Badge>}
                              </div>

                              {/* Action Buttons */}
                              <div className="cal-plan-actions-group">
                                <button
                                  className="btn small"
                                  onClick={() => setEditPlan(p)}
                                  title={canEdit ? "Edit data rencana servis ini" : "Lihat data rencana servis ini"}
                                  style={{ fontWeight: 700 }}
                                >
                                  {canEdit ? "✏️ Edit Data" : "👁️ Lihat Detail"}
                                </button>

                                {canEdit && (
                                  <>
                                    {p.status !== 'in-progress' && p.status !== 'done' && (
                                      <button
                                        className="btn small"
                                        onClick={() => handleToggleStatus(p, 'in-progress')}
                                        title="Ubah status menjadi In Progress"
                                      >
                                        ▶ Mulai
                                      </button>
                                    )}

                                    {p.status !== 'done' && (
                                      <button
                                        className="btn small good"
                                        onClick={() => handleToggleStatus(p, 'done')}
                                        title="Tandai selesai (Done)"
                                      >
                                        ✔ Selesai
                                      </button>
                                    )}

                                    <button
                                      className="btn danger small icon-only"
                                      onClick={() => handleDeletePlan(p)}
                                      title="Hapus rencana pekerjaan ini"
                                      style={{ padding: '4px 8px' }}
                                    >
                                      🗑️
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Edit Plan Modal */}
      {editPlan && (
        <PlanServiceModal
          plan={editPlan}
          onClose={() => setEditPlan(null)}
        />
      )}

      {/* Create New Plan Modal */}
      {createModal.open && (
        <PlanServiceModal
          initialDate={createModal.initialDate}
          initialUnitId={createModal.initialUnitId}
          onClose={() => setCreateModal({ open: false })}
        />
      )}
    </div>
  )
}
