import { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { upsert, remove, getExecutionForPlan } from '../db'
import type { ServicePlan, PlanBasis, PartStatus, PlanStatus, Mechanic, DB, Unit } from '../types'
import { fmt, todayISO, diffDays, startOfWeek, addDays, addMonths, MONTHS } from '../dates'
import { customerName, mechanicNames, getPlanMechanicIds, resolvePlanUnit, resolvePlanCustomer, normalizeCustomerName, findCustomer, isMechanic } from '../selectors'
import { Badge, type Tone } from '../ui/Badge'
import { IconCalPlus, IconCopy, IconCheckCircle } from '../ui/Icons'
import { useIsMobile } from '../utils/useIsMobile'
import { PlanServiceModal } from './PlansModal'
import { ExecutionTrackingModal } from './ExecutionTrackingModal'
import { ExpandableSearchFilter } from '../ui/ExpandableSearchFilter'
import { parseFilterTokens, parseQueryString, matchesFilterTokens, buildSearchableText, getPlanStatusSynonyms, getReadinessSynonyms, type FilterableItem } from '../utils/multiTagFilter'
import { Modal } from '../ui/Modal'
import { DatePicker } from '../ui/DatePicker'
import { getAreaZoneOfPlan, cleanZoneName, horizonFor, cleanModel, effDate, checkWarrantyWindow, computePlannedDate, resolveChainedBaseDate, resolveMatrixHmInterval, resolveJobTimeInterval, normalizeBranchCode, normalizeAreaZone, isBpOrPrincipalSupport, isCustomerSupport } from '../rules'
import { useRefSettings, setRefSettings, resetRefSettings, type RefSettings } from '../refSettings'
import { notify, copyText } from '../export'
import {
  getRouteSortScore,
  getTechnicianOrigin,
  buildGoogleMapsRouteUrl,
} from '../corridors'
import { getCustomerAliases, getCustomerCode, getCustomerTheme } from '../customerColors'
import { SearchableSelect, type Option } from '../ui/SearchableSelect'
import { PeriodFilterPicker } from '../ui/PeriodFilterPicker'
import { matchPeriodFilter } from '../partsCalc'
import { getReminders } from '../reminders'
import CalendarView from '../ui/CalendarView'
import TimeframeView from '../ui/TimeframeView'
import { PaginationBar } from '../ui/PaginationBar'

/* Filter buckets — bayangan dari codex (weekBucket) diperluas dengan status selesai 'done', w1-w4, m1-m3. */
type Bucket = 'all' | 'overdue' | 'thisWeek' | 'beli' | 'w1' | 'w2' | 'w3' | 'w4' | 'm1' | 'm2' | 'm3' | 'm4' | 'nextmonth' | 'done'

/* Filter status plan — hanya 5 status: Planned, Overdue, In progress, Done, Pending */
type StatusKey = 'planned' | 'overdue' | 'in-progress' | 'done'

/** Tone badge per job — token dikenal (FGC/PSn) dapat warna khusus, sisanya netral. */
function jobTone(t: string): Tone {
  const map: Record<string, Tone> = { FGC: 'fgc', PS1: 'ps1', PS2: 'ps2', PS3: 'ps3' }
  return map[t.trim().toUpperCase()] ?? 'neutral'
}

/** Bucket tanggal & status plan — hanya hitung overdue jika plan belum selesai (bukan 'done') */
function bucketOf(p: ServicePlan, today: string, db?: DB): Exclude<Bucket, 'all'> {
  if (p.status === 'done') return 'done'
  const d = db ? effDate(db, p, today) : (p.plannedDate || today)
  if (d < today) return 'overdue'
  const ws = startOfWeek(today)
  if (d < addDays(ws, 7)) return 'w1'
  if (d < addDays(ws, 14)) return 'w2'
  if (d < addDays(ws, 21)) return 'w3'
  if (d < addDays(ws, 28)) return 'w4'
  if (d < addDays(ws, 56)) return 'm2'
  if (d < addDays(ws, 84)) return 'm3'
  if (d < addDays(ws, 112)) return 'm4'
  return 'nextmonth'
}

const BUCKET_LABEL: Record<Exclude<Bucket, 'all'>, string> = {
  overdue: 'Overdue (Terlewat)',
  thisWeek: 'Minggu 1 (W1)',
  w1: 'Minggu 1 (W1)',
  beli: 'Minggu 1 (W1)',
  w2: 'Minggu 2 (W2)',
  w3: 'Minggu 3 (W3)',
  w4: 'Minggu 4 (W4)',
  m1: 'Bulan Ini (M1: W1-W4)',
  m2: 'Bulan 2 (M2)',
  m3: 'Bulan 3 (M3)',
    m4: 'Bulan 4 (M4)',
    nextmonth: 'Bulan depan+',
  done: 'Sudah Selesai',
}

/** Status operasional plan: Planned, Overdue, In progress, Done, Pending — 100% Warna Unik Tanpa Dobel */
function statusOf(p: ServicePlan, today: string, db?: DB): { key: StatusKey; label: string; tone: Tone; color: string } {
  if (p.status === 'done') return { key: 'done', label: 'Done', tone: 'green', color: 'var(--good)' }
  if (p.status === 'in-progress') return { key: 'in-progress', label: 'In progress', tone: 'amber', color: 'var(--warn)' }
    if ((db ? effDate(db, p, today) : p.plannedDate) < today) return { key: 'overdue', label: 'Overdue', tone: 'red', color: 'var(--danger)' }
  return { key: 'planned', label: 'Planned', tone: 'blue', color: 'var(--accent)' }
}

function richStatus(p: ServicePlan, today: string, db?: DB): { label: string; tone: Tone } {
  const s = statusOf(p, today, db)
  return { label: s.label, tone: s.tone }
}

export function getPlanOnTimeStatus(p: ServicePlan, db?: DB): { isOnTime: boolean; diffDays: number; label: string; tone: Tone; title: string } | null {
  if (p.status !== 'done') return null

  const u = db && p.unitId ? db.units.find((x) => x.id === p.unitId) : undefined
  const exec = db && db.serviceExecutions ? db.serviceExecutions.find((e) => e.servicePlanId === p.id) : undefined
  const actualEnd = (p.completionDate || exec?.actualEndDate || p.plannedDate || '').slice(0, 10)
  const jobKey = (p.serviceType || p.job || 'PS1').trim().toUpperCase()

  let baselinePlanDate = (p.plannedDate || p.baseDate || '').slice(0, 10)
  if (p.completionDate && p.plannedDate && p.completionDate !== p.plannedDate) {
    baselinePlanDate = p.plannedDate.slice(0, 10)
  } else if (u?.deliveryDate) {
    const del = u.deliveryDate.slice(0, 10)
    if (jobKey === 'FGC') {
      baselinePlanDate = del
    } else if (jobKey === 'PS1') {
      baselinePlanDate = addMonths(del, 1)
    } else if (jobKey === 'PS2') {
      baselinePlanDate = addMonths(del, 4)
    } else if (jobKey === 'PS3') {
      baselinePlanDate = addMonths(del, 10)
    }
  }

  if (!actualEnd || !baselinePlanDate) return null

  const pDateObj = new Date(baselinePlanDate)
  const aDateObj = new Date(actualEnd)
  const diffMs = aDateObj.getTime() - pDateObj.getTime()
  const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24))

  // Toleransi 7 hari
  if (diffDays > 7) {
    return {
      isOnTime: false,
      diffDays,
      label: `Telat +${diffDays}h`,
      tone: 'red',
      title: `Plan: ${baselinePlanDate} | Selesai: ${actualEnd} (Lewat toleransi 7 hari: selisih +${diffDays} hari)`
    }
  }

  return {
    isOnTime: true,
    diffDays,
    label: diffDays <= 0 ? 'Tepat Waktu' : `+${diffDays}h (Toleransi)`,
    tone: 'green',
    title: `Plan: ${baselinePlanDate} | Selesai: ${actualEnd} (Selesai tepat waktu / masih dalam toleransi 7 hari)`
  }
}


/** Part readiness (model codex) — 4 state: Ready / Partial / Not Ready / By Customer. */
function partBadge(p: ServicePlan): { label: string; tone: string } {
  switch (p.partStatus) {
    case 'ready': return { label: 'Ready', tone: 'green' }
    case 'partial': return { label: 'Partial', tone: 'amber' }
    case 'not-ready': return { label: 'Not Ready', tone: 'red' }
    case 'by-customer': return { label: 'By Customer', tone: 'blue' }
    default: return { label: 'Planned', tone: 'gray' }
  }
}

const BASIS_LABEL: Record<PlanBasis, string> = {
  time: 'Waktu',
  hm: 'HM',
  manual: 'Kesepakatan',
}

function renderBasisBadge(p: ServicePlan, u?: Unit) {
  if (p.basis === 'hm') {
    const rate = p.hoursPerDay || u?.hoursPerDay || 7
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 2,
          fontSize: '9.5px',
          fontWeight: 600,
          padding: '1px 5px',
          borderRadius: '4px',
          background: 'rgba(56, 189, 248, 0.12)',
          color: 'var(--accent, #0284c7)',
          border: '1px solid rgba(56, 189, 248, 0.25)',
          marginLeft: 4,
          verticalAlign: 'middle',
          whiteSpace: 'nowrap',
        }}
        title={`Basis Service: Jam Kerja (HM). Estimasi: ${rate} jam/hari, ${p.daysPerWeek || u?.daysPerWeek || 6} hari/minggu${p.autoCalibrateHm !== false ? ' (Auto-kalibrasi aktif)' : ''}`}
      >
        ⚙️ HM {rate}j/h
      </span>
    )
  }
  if (p.basis === 'manual') {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 2,
          fontSize: '9.5px',
          fontWeight: 600,
          padding: '1px 5px',
          borderRadius: '4px',
          background: 'rgba(234, 179, 8, 0.12)',
          color: '#ca8a04',
          border: '1px solid rgba(234, 179, 8, 0.25)',
          marginLeft: 4,
          verticalAlign: 'middle',
          whiteSpace: 'nowrap',
        }}
        title="Basis Service: Kesepakatan Customer (Manual)"
      >
        🤝 Manual
      </span>
    )
  }
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        fontSize: '9.5px',
        fontWeight: 600,
        padding: '1px 5px',
        borderRadius: '4px',
        background: 'rgba(148, 163, 184, 0.12)',
        color: 'var(--muted)',
        border: '1px solid rgba(148, 163, 184, 0.25)',
        marginLeft: 4,
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
      }}
      title={`Basis Service: Waktu (${p.intervalMonths ? `+${p.intervalMonths} Bulan` : 'Siklus Berkala'})`}
    >
      ⏱️ Waktu
    </span>
  )
}

function MechanicMultiSelectDropdown({
  selectedIds,
  partialIds,
  mechanics,
  onToggle,
  labelPrefix,
  placeholder = 'Mekanik',
  align = 'left',
  compact = false,
  triggerLabel,
}: {
  selectedIds: string[]
  partialIds?: string[]
  mechanics: Mechanic[]
  onToggle: (mechanicId: string) => void
  labelPrefix?: string
  placeholder?: string
  align?: 'left' | 'right'
  compact?: boolean
  triggerLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; maxH: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function handleDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        const menuEl = document.getElementById('mech-ms-portal')
        if (menuEl && menuEl.contains(e.target as Node)) return
        setOpen(false)
      }
    }
    const timer = setTimeout(() => {
      document.addEventListener('click', handleDocClick)
    }, 50)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('click', handleDocClick)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    /* Posisi menu: default di bawah trigger. Kalau tinggi menu (perkiraan dari jumlah
       mekanik) TIDAK MUAT ke bawah, baru flip ke atas — dan ditempel rapat ke trigger
       (anchor 'bottom'), bukan diangkat sejauh tinggi maksimum. */
    const compute = () => {
      const btn = btnRef.current
      if (!btn) return
      const r = btn.getBoundingClientRect()
      const menuW = 220
      const viewportW = window.innerWidth
      const viewportH = window.innerHeight
      let left = align === 'right' ? r.right - menuW : r.left
      if (left + menuW > viewportW - 8) left = Math.max(8, viewportW - menuW - 8)
      if (left < 8) left = 8

      const CHROME = 64 // header + footer + padding menu
      const ITEM_H = 32 // tinggi 1 baris mekanik
      const estH = Math.min(420, CHROME + mechanics.length * ITEM_H)
      const spaceBelow = viewportH - r.bottom - 10
      const spaceAbove = r.top - 10
      const openUp = estH > spaceBelow && spaceAbove > spaceBelow
      const maxH = Math.max(120, Math.min(420, openUp ? spaceAbove : spaceBelow, viewportH - 16))

      if (openUp) {
        setPos({ bottom: Math.max(8, viewportH - r.top + 4), left, maxH })
      } else {
        setPos({ top: Math.min(r.bottom + 4, Math.max(8, viewportH - 8 - maxH)), left, maxH })
      }
    }
    compute()
    window.addEventListener('resize', compute)
    window.addEventListener('scroll', compute, true)
    return () => {
      window.removeEventListener('resize', compute)
      window.removeEventListener('scroll', compute, true)
    }
  }, [open, align, mechanics.length])

  const allAssignedIds = useMemo(() => Array.from(new Set([...selectedIds, ...(partialIds || [])])), [selectedIds, partialIds])
  const selectedMechs = mechanics.filter((m) => allAssignedIds.includes(m.id))
  const displayLabel = useMemo(() => {
    if (triggerLabel !== undefined) return triggerLabel
    if (selectedMechs.length === 0) return placeholder
    if (selectedMechs.length === 1) return (labelPrefix ? `${labelPrefix} ` : '') + selectedMechs[0].name
    return `${labelPrefix ? `${labelPrefix} ` : ''}${selectedMechs[0].name} +${selectedMechs.length - 1}`
  }, [selectedMechs, placeholder, labelPrefix, triggerLabel])

  return (
    <div
      ref={ref}
      style={{ position: 'relative', display: 'inline-block' }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <button
              ref={btnRef}
              type="button"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setOpen((prev) => !prev)
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: compact ? '2px 7px' : '3px 8px',
                fontSize: compact ? '11px' : '11.5px',
                fontWeight: selectedMechs.length > 0 ? 700 : 500,
                borderRadius: '4px',
                border: selectedMechs.length > 0 ? '1px solid var(--accent)' : '1px solid var(--border)',
                background: selectedMechs.length > 0 ? 'rgba(59, 130, 246, 0.12)' : 'var(--panel)',
                color: selectedMechs.length > 0 ? 'var(--accent)' : 'var(--muted)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              }}
              title="Klik untuk memilih mekanik (bisa lebih dari 1)"
            >
              <span>👨‍🔧</span>
              <span>{displayLabel}</span>
              <span style={{ fontSize: '8.5px', opacity: 0.7 }}>{open ? '▲' : '▼'}</span>
            </button>

            {open && pos && createPortal(
              <div
                id="mech-ms-portal"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  ...(pos.bottom != null ? { bottom: pos.bottom } : { top: pos.top }),
                  left: pos.left,
                  zIndex: 2147483000,
                  minWidth: '220px',
                  maxWidth: 'min(320px, calc(100vw - 16px))',
                  maxHeight: pos.maxH,
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  boxShadow: '0 10px 25px rgba(0, 0, 0, 0.22)',
                  padding: '6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
          <div
            style={{
              fontSize: '10.5px',
              color: 'var(--muted)',
              fontWeight: 700,
              padding: '3px 6px',
              borderBottom: '1px solid var(--border)',
              marginBottom: '2px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>Pilih Mekanik</span>
            <span>{selectedMechs.length}/{mechanics.length}</span>
          </div>

          {mechanics.map((m, idx) => {
            const isFullyChecked = selectedIds.includes(m.id)
            const isPartial = Boolean(partialIds?.includes(m.id) && !isFullyChecked)
            const isAssigned = isFullyChecked || isPartial

            return (
              <div
                key={m.id}
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  onToggle(m.id)
                }}
                onMouseDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '6px 8px',
                  borderRadius: '5px',
                  cursor: 'pointer',
                  background: isAssigned ? 'rgba(59, 130, 246, 0.12)' : 'transparent',
                  color: isAssigned ? 'var(--text)' : 'var(--muted)',
                  fontSize: '11.5px',
                  userSelect: 'none',
                }}
              >
                <div
                                  style={{
                                    width: '14px',
                                    height: '14px',
                                    borderRadius: '3px',
                                    border: isAssigned ? '1.5px solid var(--accent)' : '1.5px solid var(--border)',
                                    background: isAssigned ? 'var(--accent)' : 'transparent',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: '#fff',
                                    fontSize: '9.5px',
                                    fontWeight: 900,
                                    lineHeight: 1,
                                    flexShrink: 0,
                                  }}
                                >
                                  {isAssigned ? '✓' : ''}
                                </div>
                                <span style={{ fontWeight: isAssigned ? 700 : 500, color: isAssigned ? 'var(--accent)' : 'inherit', flex: 1 }}>
                                  {idx + 1}. {m.name}
                                </span>
                              </div>
            )
          })}

          <div style={{ marginTop: '4px', paddingTop: '4px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn small ghost"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setOpen(false)
              }}
              style={{ fontSize: '10.5px', padding: '1px 8px', borderRadius: '4px' }}
            >
              Tutup
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}


export default function Plans() {
  const { db } = useApp()
  const { canEdit, currentBranch, isSuperAdmin } = useAuth()
  const [viewMode, setViewMode] = useState<'timeline' | 'area' | 'calendar' | 'timeframe'>('timeline')

  // Screen size detection: unmount mobile DOM on desktop, unmount desktop DOM on mobile
  const isMobile = useIsMobile(768)

  // Pagination states
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number | 'all'>(25)
  const [searchParams, setSearchParams] = useSearchParams()
  const [isCopied, setIsCopied] = useState(false)
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)
  const [expandedCustPlanIds, setExpandedCustPlanIds] = useState<Record<string, boolean>>({})
  const [periodFilter, setPeriodFilter] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('period')
      return p ? [p] : []
    }
    return []
  })
  const [customerFilter, setCustomerFilter] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      const c = new URLSearchParams(window.location.search).get('customer')
      return c ? [c] : []
    }
    return []
  })
  const [unitFilter, setUnitFilter] = useState<string[]>([])
  const [snFilter, setSnFilter] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      const s = new URLSearchParams(window.location.search).get('sn')
      return s ? [s] : []
    }
    return []
  })
  const [jobFilter, setJobFilter] = useState<string[]>([])
  const [areaFilter, setAreaFilter] = useState<string[]>([])
  const [readinessFilter, setReadinessFilter] = useState<string[]>([])
  const [mechanicFilter, setMechanicFilter] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      const m = new URLSearchParams(window.location.search).get('mechanic')
      return m ? [m] : []
    }
    return []
  })
  const [statusFilter, setStatusFilter] = useState<string[]>(() => {
      if (typeof window !== 'undefined') {
        const s = new URLSearchParams(window.location.search).get('status')
        return s ? [s] : []
      }
      return []
    })
    const [scheduledFilter, setScheduledFilter] = useState<boolean>(() => {
      if (typeof window !== 'undefined') return new URLSearchParams(window.location.search).get('scheduled') === '1'
      return false
    })
    const [yearFilter, setYearFilter] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('year')
    }
    return null
  })
  const [quarterFilter, setQuarterFilter] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('quarter')
    }
    return null
  })
  const [monthFilter, setMonthFilter] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('month')
    }
    return null
  })
  const [planIdsFilter, setPlanIdsFilter] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      const pIds = new URLSearchParams(window.location.search).get('planIds')
      return pIds ? pIds.split(',').map((id) => id.trim()).filter(Boolean) : []
    }
    return []
  })
  // Multi-Tag Quick Search Filter (Koma = AND, "or" = OR)
  const [searchChips, setSearchChips] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('q') || new URLSearchParams(window.location.search).get('search')
      return q ? parseQueryString(q).map((t) => t.raw) : []
    }
    return []
  })
  const [searchPending, setSearchPending] = useState<string>('')
  const filterTokens = useMemo(() => parseFilterTokens(searchChips, searchPending), [searchChips, searchPending])

  useEffect(() => {
    const mechParam = searchParams.get('mechanic')
        if (mechParam) {
          setMechanicFilter([mechParam])
        } else {
          setMechanicFilter([])
        }
        setScheduledFilter(searchParams.get('scheduled') === '1')
        const statusParam = searchParams.get('status')
        if (statusParam) {
          if (statusParam === 'done') {
            setStatusFilter(['done'])
          } else if (statusParam === 'overdue') {
            setStatusFilter(['overdue'])
          } else {
            setStatusFilter([statusParam])
          }
        } else {
          setStatusFilter([])
        }
        const periodParam = searchParams.get('period')
        if (periodParam) {
          setPeriodFilter(periodParam.split(',').map((x) => x.trim()).filter(Boolean))
        } else {
          setPeriodFilter([])
        }
    const createParam = searchParams.get('create')
    if (createParam === '1') {
      setModal('new')
    }
    const customerParam = searchParams.get('customer')
        if (customerParam) {
          setCustomerFilter([customerParam])
        } else {
          setCustomerFilter([])
        }
        const snParam = searchParams.get('sn')
        if (snParam) {
          setSnFilter([snParam])
        } else {
          setSnFilter([])
        }
        const jobParam = searchParams.get('job')
        if (jobParam) {
          setJobFilter([jobParam])
        } else {
          setJobFilter([])
        }
        const partStatusParam = searchParams.get('partStatus')
            const readinessParam = searchParams.get('readiness')
            const rp = partStatusParam || readinessParam
            if (rp) {
              setReadinessFilter(rp.split(','))
            } else {
              setReadinessFilter([])
            }
    const yearParam = searchParams.get('year')
    setYearFilter(yearParam || null)

    const quarterParam = searchParams.get('quarter')
    setQuarterFilter(quarterParam || null)

    const monthParam = searchParams.get('month')
    setMonthFilter(monthParam || null)

    const planIdsParam = searchParams.get('planIds')
    if (planIdsParam) {
      setPlanIdsFilter(planIdsParam.split(',').map((id) => id.trim()).filter(Boolean))
    } else {
      setPlanIdsFilter([])
    }
  }, [searchParams])

  /* Deep-link planId dibuka terpisah agar perubahan db tidak mereset filter yang dipilih user. */
  useEffect(() => {
    const planIdParam = searchParams.get('planId')
    if (planIdParam) {
      const foundPlan = db.servicePlans.find((p) => p.id === planIdParam)
      if (foundPlan) {
        setModal(foundPlan)
      }
    }
  }, [searchParams, db.servicePlans])
  const [sortBy, setSortBy] = useState<'default' | 'date' | 'route' | 'customer' | 'status' | 'job' | 'model' | 'location' | 'mechanic' | 'partready'>('default')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const handleHeaderSort = (col: 'date' | 'customer' | 'job' | 'model' | 'location' | 'mechanic' | 'status' | 'partready') => {
    if (sortBy === col) {
      if (sortDir === 'asc') {
        setSortDir('desc')
      } else {
        setSortBy('default')
        setSortDir('asc')
      }
    } else {
      setSortBy(col)
      setSortDir('asc')
    }
  }
  const sortArrow = (col: 'date' | 'customer' | 'job' | 'model' | 'location' | 'mechanic' | 'status' | 'partready') =>
    sortBy === col ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ''
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>([])
  const [batchModal, setBatchModal] = useState<'mechanics' | 'readiness' | 'status' | 'reference' | null>(null)
  const [targetStatusToConfirm, setTargetStatusToConfirm] = useState<PlanStatus | null>(null)
  const [targetReadinessToConfirm, setTargetReadinessToConfirm] = useState<PartStatus | null>(null)
  const [confirmBatchMechanics, setConfirmBatchMechanics] = useState(false)
  const [mechanicSearchQuery, setMechanicSearchQuery] = useState('')
  const [batchMechanicIds, setBatchMechanicIds] = useState<string[]>([])

  // Batch Referensi Perhitungan States
  const [batchRefBasis, setBatchRefBasis] = useState<'time' | 'hm' | 'manual'>('hm')
  const [batchRefHmMode, setBatchRefHmMode] = useState<'matrix' | 'manual'>('matrix')
  const [batchRefTimeMode, setBatchRefTimeMode] = useState<'cycle' | 'manual'>('cycle')
  const [batchRefIntervalMonths, setBatchRefIntervalMonths] = useState('1')
  const [batchRefHmInterval, setBatchRefHmInterval] = useState('250')
  const [batchRefHoursPerDay, setBatchRefHoursPerDay] = useState('7')
  const [batchRefDaysPerWeek, setBatchRefDaysPerWeek] = useState('6')
  const [batchRefAutoCalibrate, setBatchRefAutoCalibrate] = useState(true)
  const [batchRefBaseDateMode, setBatchRefBaseDateMode] = useState<'chained' | 'keep' | 'today' | 'custom'>('chained')
  const [batchRefCustomBaseDate, setBatchRefCustomBaseDate] = useState(todayISO())
  const [batchRefManualDate, setBatchRefManualDate] = useState(todayISO())
  const [confirmBatchReference, setConfirmBatchReference] = useState(false)

  // Posisi & Dragging untuk Floating Multi-Choice Action Bar (Default: Middle Align)
  const [batchDock, setBatchDock] = useState<'middle' | 'bottom' | 'top' | 'custom'>(() => {
    return (localStorage.getItem('serviceops:batch_dock') as 'middle' | 'bottom' | 'top' | 'custom') || 'middle'
  })
  const [batchPos, setBatchPos] = useState<{ x: number; y: number } | null>(() => {
    const saved = localStorage.getItem('serviceops:batch_pos')
    if (saved) {
      try { return JSON.parse(saved) } catch { return null }
    }
    return null
  })
  const [isBatchDragging, setIsBatchDragging] = useState(false)
  const batchBarRef = useRef<HTMLDivElement>(null)
  const batchDragRef = useRef<{ isDragging: boolean; startX: number; startY: number; barStartX: number; barStartY: number }>({
    isDragging: false,
    startX: 0,
    startY: 0,
    barStartX: 0,
    barStartY: 0,
  })

  // Keyboard shortcut: tombol Esc membatalkan multi-pilihan
  useEffect(() => {
    if (selectedPlanIds.length === 0 || batchModal !== null) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedPlanIds([])
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedPlanIds.length, batchModal])

  const handleBatchPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    if (!batchBarRef.current) return
    const rect = batchBarRef.current.getBoundingClientRect()
    batchDragRef.current = {
      isDragging: true,
      startX: e.clientX,
      startY: e.clientY,
      barStartX: rect.left,
      barStartY: rect.top,
    }
    setIsBatchDragging(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleBatchPointerMove = (e: React.PointerEvent) => {
    if (!batchDragRef.current.isDragging || !batchBarRef.current) return
    const dx = e.clientX - batchDragRef.current.startX
    const dy = e.clientY - batchDragRef.current.startY

    const rect = batchBarRef.current.getBoundingClientRect()
    const maxX = Math.max(10, window.innerWidth - rect.width - 10)
    const maxY = Math.max(10, window.innerHeight - rect.height - 10)

    const newX = Math.max(10, Math.min(maxX, batchDragRef.current.barStartX + dx))
    const newY = Math.max(10, Math.min(maxY, batchDragRef.current.barStartY + dy))

    setBatchPos({ x: newX, y: newY })
    setBatchDock('custom')
  }

  const handleBatchPointerUp = (e: React.PointerEvent) => {
    if (batchDragRef.current.isDragging) {
      batchDragRef.current.isDragging = false
      setIsBatchDragging(false)
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {}
      if (batchBarRef.current) {
        const rect = batchBarRef.current.getBoundingClientRect()
        const finalPos = { x: rect.left, y: rect.top }
        localStorage.setItem('serviceops:batch_pos', JSON.stringify(finalPos))
        localStorage.setItem('serviceops:batch_dock', 'custom')
      }
    }
  }

  const dockBatchToTop = () => {
    setBatchDock('top')
    setBatchPos(null)
    localStorage.setItem('serviceops:batch_dock', 'top')
    localStorage.removeItem('serviceops:batch_pos')
  }

  const dockBatchToMiddle = () => {
    setBatchDock('middle')
    setBatchPos(null)
    localStorage.setItem('serviceops:batch_dock', 'middle')
    localStorage.removeItem('serviceops:batch_pos')
  }

  const dockBatchToBottom = () => {
    setBatchDock('bottom')
    setBatchPos(null)
    localStorage.setItem('serviceops:batch_dock', 'bottom')
    localStorage.removeItem('serviceops:batch_pos')
  }

  const getBatchBarStyle = (): React.CSSProperties => {
    if (batchDock === 'custom' && batchPos) {
      return {
        left: `${batchPos.x}px`,
        top: `${batchPos.y}px`,
        bottom: 'auto',
        right: 'auto',
        transform: 'none',
      }
    }
    if (batchDock === 'top') {
      return {
        top: '68px',
        bottom: 'auto',
        left: '50%',
        right: 'auto',
        transform: 'translateX(-50%)',
      }
    }
    if (batchDock === 'bottom') {
      return {
        bottom: '76px',
        top: 'auto',
        left: '50%',
        right: 'auto',
        transform: 'translateX(-50%)',
      }
    }
    // Default 'middle': Middle align di tengah layar (vertikal & horizontal)
    return {
      top: '50%',
      left: '50%',
      bottom: 'auto',
      right: 'auto',
      transform: 'translate(-50%, -50%)',
    }
  }
  const [modal, setModal] = useState<ServicePlan | 'new' | null>(null)
  const [trackingModalPlan, setTrackingModalPlan] = useState<ServicePlan | null>(null)
  const [quickViewPlan, setQuickViewPlan] = useState<ServicePlan | null>(null)
  const [refModalOpen, setRefModalOpen] = useState(false)
  const refSettings = useRefSettings()
  const [draftRefSettings, setDraftRefSettings] = useState<RefSettings>(refSettings)
  const [expandedZoneNames, setExpandedZoneNames] = useState<Set<string>>(new Set())
  const [expandedCustKeys, setExpandedCustKeys] = useState<Set<string>>(new Set())
  const [selectedCorridorId, setSelectedCorridorId] = useState<string>('ALL')
  const [selectedCorridorStopId, setSelectedCorridorStopId] = useState<string | null>(null)
  const [mapCorridorId, setMapCorridorId] = useState<string | null>(null)
  const today = todayISO()

  const urgentReminders = useMemo(() => getReminders(db, today), [db, today])
  /** Filter Urgent: plan yang masuk Pusat Alert (overdue + H-7 + H-30 + End Warranty). */
  const urgentPlanIds = useMemo(() => {
    const ids = new Set<string>()
    for (const it of urgentReminders.overdue) ids.add(it.plan.id)
    for (const it of urgentReminders.upcoming7d) ids.add(it.plan.id)
    for (const it of urgentReminders.upcoming30d) ids.add(it.plan.id)
    for (const it of urgentReminders.endWarrantyAlerts) {
      for (const p of it.openPlans) ids.add(p.id)
      for (const p of it.exceededPlans ?? []) ids.add(p.id)
    }
    return ids
  }, [urgentReminders])
  /** Unit yang masuk End Warranty alert — untuk tanda peringatan di kolom Periode. */
  const endWarrantyByUnitId = useMemo(() => {
    const result = new Map<string, string>()
    for (const item of urgentReminders.endWarrantyAlerts) {
      result.set(item.unit.id, item.warrantyEndDate)
    }
    return result
  }, [urgentReminders])

  const toggleZoneExpand = (zoneName: string) => {
    setExpandedZoneNames((prev) => {
      const next = new Set(prev)
      if (next.has(zoneName)) next.delete(zoneName)
      else next.add(zoneName)
      return next
    })
  }

  const toggleCustExpand = (custKey: string) => {
    setExpandedCustKeys((prev) => {
      const next = new Set(prev)
      if (next.has(custKey)) next.delete(custKey)
      else next.add(custKey)
      return next
    })
  }


  const plans = useMemo(() => {
      return db.servicePlans
        .filter((p) => {
          if (!isSuperAdmin && currentBranch && currentBranch !== 'HO') {
            const curUpper = (normalizeBranchCode(currentBranch) || currentBranch).toUpperCase()
            const pb = p.branch ? (normalizeBranchCode(p.branch) || p.branch).toUpperCase() : undefined
            if (pb && pb !== curUpper) return false
            const u = resolvePlanUnit(db, p)
            const ub = u?.branch ? (normalizeBranchCode(u.branch) || u.branch).toUpperCase() : undefined
            if (ub && ub !== curUpper) return false
            if (!pb && !ub) {
              if (curUpper !== 'PLB') return false
            }
          }
          return true
        })
        .filter((p) => {
          if (planIdsFilter.length > 0 && !planIdsFilter.includes(p.id)) return false
          if (yearFilter) {
            const d = effDate(db, p, today)
            if (!d.startsWith(yearFilter)) return false
          }
          if (monthFilter) {
            const d = effDate(db, p, today)
            if (monthFilter.includes('-')) {
              if (!d.startsWith(monthFilter)) return false
            } else {
              const mPart = d.split('-')[1]
              if (mPart !== monthFilter.padStart(2, '0')) return false
            }
          }
          if (quarterFilter) {
            const d = effDate(db, p, today)
            const mStr = d.split('-')[1]
            const mNum = parseInt(mStr, 10)
            const qMap: Record<string, number[]> = {
              Q1: [1, 2, 3],
              Q2: [4, 5, 6],
              Q3: [7, 8, 9],
              Q4: [10, 11, 12],
            }
            const validMonths = qMap[quarterFilter.toUpperCase()]
            if (validMonths && !validMonths.includes(mNum)) return false
          }
          return true
        })
        .filter((p) => {
                  if (scheduledFilter) {
                    if (p.status === 'done') return false
                    if (effDate(db, p, today) < today) return false
                  }
                  return true
                })
                .filter((p) => {
                  if (periodFilter.length === 0 || periodFilter.includes('all')) return true
                  const d = effDate(db, p, today)
                  return matchPeriodFilter(d, periodFilter, today, p.status, urgentPlanIds, p.id)
                })
      .filter((p) => {
        if (jobFilter.length === 0 || jobFilter.includes('all')) return true
        const k = (p.job || p.serviceType || '').trim().toUpperCase()
        return jobFilter.some((jf) => k === jf.toUpperCase())
      })
      .filter((p) => {
        if (unitFilter.length === 0 || unitFilter.includes('all')) return true
        const u = resolvePlanUnit(db, p)
        const m = cleanModel(u?.model ?? p.unitModel)
        return m ? unitFilter.includes(m) : false
      })
      .filter((p) => {
        if (customerFilter.length === 0 || customerFilter.includes('all')) return true
        const u = resolvePlanUnit(db, p)
        const c = resolvePlanCustomer(db, p)
        const cid = c?.id || u?.customerId
        const uCust = u?.customerId ? customerName(db, u.customerId) : ''
        const cName = c?.name || (uCust && uCust !== '?' && uCust !== '—' ? uCust : p.customerName)
        const norm = normalizeCustomerName(cName)
        return customerFilter.some((cf) => cf === cid || (cName && (cf === cName || cf.toUpperCase() === cName.toUpperCase())) || (norm && normalizeCustomerName(cf) === norm))
      })
      .filter((p) => {
        if (readinessFilter.length === 0 || readinessFilter.includes('all')) return true
        return readinessFilter.includes(p.partStatus ?? '')
      })
      .filter((p) => {
        if (areaFilter.length === 0 || areaFilter.includes('all')) return true
        const z = getAreaZoneOfPlan(db, p)
        const cz = cleanZoneName(z)
        return areaFilter.includes(z) || areaFilter.includes(cz)
      })
      .filter((p) => {
        if (snFilter.length === 0 || snFilter.includes('all')) return true
        const u = resolvePlanUnit(db, p)
        const sn = (u?.serial || p.serial || '').trim()
        return sn ? snFilter.includes(sn) : false
      })
      .filter((p) => {
        if (statusFilter.length === 0 || statusFilter.includes('all')) return true
        if (statusFilter.includes('active') && p.status === 'done') return false
        if (statusFilter.includes('done') && p.status !== 'done') return false
        if (statusFilter.includes('in-progress') && p.status !== 'in-progress') return false
        if (statusFilter.includes('overdue')) {
          const b = bucketOf(p, today, db)
          if (b !== 'overdue') return false
        }
        if (statusFilter.includes('ontime')) {
          if (p.status !== 'done') return false
          const ots = getPlanOnTimeStatus(p, db)
          if (!ots || !ots.isOnTime) return false
        }
        if (statusFilter.includes('late')) {
          if (p.status !== 'done') return false
          const ots = getPlanOnTimeStatus(p, db)
          if (!ots || ots.isOnTime) return false
        }
        return true
      })
      .filter((p) => {
        if (mechanicFilter.length === 0 || mechanicFilter.includes('all')) return true
        const pMechIds = getPlanMechanicIds(p)
        const validMechIds = pMechIds.filter((id) => {
          const m = db.mechanics.find((x) => x.id === id)
          return m && isMechanic(m)
        })
        const isUnassigned = validMechIds.length === 0
        const matchUnassigned = mechanicFilter.includes('unassigned') && isUnassigned
        const matchMech = validMechIds.some((id) => mechanicFilter.includes(id))
        return matchUnassigned || matchMech
      })
      .filter((p) => {
        if (filterTokens.length === 0) return true
        const u = resolvePlanUnit(db, p)
        const c = resolvePlanCustomer(db, p)
        const cid = c?.id || u?.customerId || ''
        const cName = c?.name || (u?.customerId ? customerName(db, u.customerId) : '') || p.customerName || ''
        const cCode = c?.code || ''
        const custAliases = getCustomerAliases(cName)
        const pMechIds = getPlanMechanicIds(p)
        const pMechs = pMechIds
          .map((id) => {
            const m = db.mechanics.find((x) => x.id === id)
            return m ? `${m.id} ${m.name}` : id
          })
          .join(' ')
        const isUrgent = urgentPlanIds.has(p.id)
        const z = getAreaZoneOfPlan(db, p)
        const cz = cleanZoneName(z)
        const d = effDate(db, p, today)
        const stObj = statusOf(p, today, db)
        const st = stObj.label
        const pBucket = bucketOf(p, today, db)
        const pBucketLabel = BUCKET_LABEL[pBucket] || ''
        const isUnderWarranty = Boolean(u?.warrantyEndDate && u.warrantyEndDate >= today)
        const warrantyKeyword = isUnderWarranty ? 'warranty garansi' : 'not warranty non-warranty habis'
        const planParts = (db.partRequirements || []).filter((pr) => pr.servicePlanId === p.id)
        const hasBpPlan = planParts.length === 0 || planParts.some((pr) => isBpOrPrincipalSupport(pr.support))
        const hasCustPlan = planParts.some((pr) => isCustomerSupport(pr.support))
        const partsText = planParts
          .map((pr) => `${pr.material || ''} ${pr.description || ''} ${pr.note || ''} ${pr.support || ''} ${pr.uom || ''}`)
          .join(' ')

        const searchable = buildSearchableText(
          p.id,
          p.unitId,
          p.workOrderNo,
          cid,
          cCode,
          cName,
          custAliases,
          c?.contact,
          c?.phone,
          c?.location,
          c?.branch,
          u?.id,
          u?.model,
          p.unitModel,
          cleanModel(u?.model || p.unitModel || ''),
          u?.productFamily,
          u?.serial,
          p.serial,
          u?.location,
          u?.branch,
          u?.areaZone,
          p.job,
          p.serviceType,
          p.basis,
          p.basisLabel,
          p.currentHm,
          u?.hm,
          (p.currentHm || u?.hm) ? `${p.currentHm || u?.hm} hm` : '',
          st,
          stObj.key,
          p.partStatus,
          partBadge(p).label,
          pMechs,
          d,
          pBucket,
          pBucketLabel,
          z,
          cz,
          p.location,
          p.branch,
          p.notes,
          p.overrideNote,
          u?.notes,
          u?.deliveryDate,
          u?.warrantyStartDate,
          u?.warrantyEndDate,
          warrantyKeyword,
          isUrgent ? 'urgent mendesak prioritas prior' : '',
          partsText
        )

        const mNum = d ? parseInt(d.slice(5, 7), 10) : null
        const itemTarget: FilterableItem = {
          id: p.id,
          date: d,
          year: d ? d.slice(0, 4) : null,
          month: mNum,
          quarter: mNum ? (`Q${Math.ceil(mNum / 3)}` as 'Q1' | 'Q2' | 'Q3' | 'Q4') : null,
          periodBucket: pBucket,
          status: stObj.key,
          readiness: p.partStatus,
          job: p.job,
          basis: p.basis,
          customerId: cid,
          customerCodes: [cCode].filter(Boolean) as string[],
          customerName: cName,
          model: u?.model || p.unitModel,
          cleanModel: cleanModel(u?.model || p.unitModel || ''),
          productFamily: u?.productFamily,
          serial: u?.serial || p.serial,
          location: p.location || u?.location || c?.location,
          areaZone: z || cz || p.areaZone || u?.areaZone,
          mechanics: pMechs,
          isWarranty: isUnderWarranty,
          hasBpSupport: hasBpPlan,
          hasCustSupport: hasCustPlan,
          isPrior: isUrgent,
          isUrgent: isUrgent,
          fullText: searchable,
        }

        return matchesFilterTokens(itemTarget, filterTokens)
      })
      .sort((a, b) => {
        let cmp = 0
        const uA = resolvePlanUnit(db, a)
        const uB = resolvePlanUnit(db, b)
        const cA = resolvePlanCustomer(db, a)
        const cB = resolvePlanCustomer(db, b)
        const uCustA = uA?.customerId ? customerName(db, uA.customerId) : ''
        const cNameA = cA?.name || (uCustA && uCustA !== '?' && uCustA !== '—' ? uCustA : (a.customerName || ''))
        const uCustB = uB?.customerId ? customerName(db, uB.customerId) : ''
        const cNameB = cB?.name || (uCustB && uCustB !== '?' && uCustB !== '—' ? uCustB : (b.customerName || ''))
        if (sortBy === 'date') {
          const dateA = effDate(db, a, today)
          const dateB = effDate(db, b, today)
          cmp = dateA.localeCompare(dateB)
          if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
          return sortDir === 'asc' ? cNameA.localeCompare(cNameB) : cNameB.localeCompare(cNameA)
        } else if (sortBy === 'route') {
          const zA = getAreaZoneOfPlan(db, a)
          const zB = getAreaZoneOfPlan(db, b)
          const scoreA = getRouteSortScore(zA || cNameA)
          const scoreB = getRouteSortScore(zB || cNameB)
          if (scoreA !== scoreB) cmp = scoreA - scoreB
          else cmp = effDate(db, a, today).localeCompare(effDate(db, b, today))
          return sortDir === 'asc' ? cmp : -cmp
        } else if (sortBy === 'customer') {
          cmp = cNameA.localeCompare(cNameB)
          if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
          cmp = effDate(db, a, today).localeCompare(effDate(db, b, today))
          return sortDir === 'asc' ? cmp : -cmp
        } else if (sortBy === 'status') {
          const sA = statusOf(a, today, db).label
          const sB = statusOf(b, today, db).label
          cmp = sA.localeCompare(sB)
          if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
          cmp = effDate(db, a, today).localeCompare(effDate(db, b, today))
          return sortDir === 'asc' ? cmp : -cmp
        } else if (sortBy === 'job') {
          cmp = (a.job || a.serviceType || '').localeCompare(b.job || b.serviceType || '')
          if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
          cmp = effDate(db, a, today).localeCompare(effDate(db, b, today))
          return sortDir === 'asc' ? cmp : -cmp
        } else if (sortBy === 'model') {
          const mA = cleanModel(uA?.model ?? a.unitModel) || ''
          const mB = cleanModel(uB?.model ?? b.unitModel) || ''
          cmp = mA.localeCompare(mB)
          if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
          cmp = (uA?.serial ?? a.serial ?? '').localeCompare(uB?.serial ?? b.serial ?? '')
          if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
          cmp = effDate(db, a, today).localeCompare(effDate(db, b, today))
          return sortDir === 'asc' ? cmp : -cmp
        } else if (sortBy === 'location') {
          const lA = cleanZoneName(getAreaZoneOfPlan(db, a) || a.location || '')
          const lB = cleanZoneName(getAreaZoneOfPlan(db, b) || b.location || '')
          cmp = lA.localeCompare(lB)
          if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
          cmp = effDate(db, a, today).localeCompare(effDate(db, b, today))
          return sortDir === 'asc' ? cmp : -cmp
        } else if (sortBy === 'mechanic') {
          const mA = mechanicNames(db, getPlanMechanicIds(a))
          const mB = mechanicNames(db, getPlanMechanicIds(b))
          cmp = mA.localeCompare(mB)
          if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
          cmp = effDate(db, a, today).localeCompare(effDate(db, b, today))
          return sortDir === 'asc' ? cmp : -cmp
        } else if (sortBy === 'partready') {
          const pA = partBadge(a).label
          const pB = partBadge(b).label
          cmp = pA.localeCompare(pB)
          if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
          cmp = effDate(db, a, today).localeCompare(effDate(db, b, today))
          return sortDir === 'asc' ? cmp : -cmp
        } else {
          // Default operasional: overdue aktif belum selesai di atas (0), lalu terjadwal masa depan (1), selesai di bawah (2)
          const rankA = a.status === 'done' ? 2 : (effDate(db, a, today) < today ? 0 : 1)
          const rankB = b.status === 'done' ? 2 : (effDate(db, b, today) < today ? 0 : 1)
          if (rankA !== rankB) return rankA - rankB
          return effDate(db, a, today).localeCompare(effDate(db, b, today))
        }
      })
  }, [db.servicePlans, db.units, db.customers, db.mechanics, today, filterTokens, periodFilter, jobFilter, unitFilter, snFilter, customerFilter, readinessFilter, areaFilter, mechanicFilter, statusFilter, scheduledFilter, sortBy, sortDir, refSettings, currentBranch, isSuperAdmin, yearFilter, quarterFilter, monthFilter, planIdsFilter, urgentPlanIds])

  // Reset page to 1 whenever filters or sorting changes
  useEffect(() => {
      setPage(1)
    }, [filterTokens, periodFilter, customerFilter, unitFilter, snFilter, jobFilter, areaFilter, readinessFilter, mechanicFilter, statusFilter, scheduledFilter, sortBy, sortDir, yearFilter, quarterFilter, monthFilter, planIdsFilter])

  const paginatedPlans = useMemo(() => {
    if (pageSize === 'all') return plans
    const totalPages = Math.max(1, Math.ceil(plans.length / pageSize))
    const validPage = Math.min(page, totalPages)
    const start = (validPage - 1) * pageSize
    return plans.slice(start, start + pageSize)
  }, [plans, page, pageSize])

  // Group plans by Area Zone for Area View Mode
  // 3-Tier Tree Hierarchy: Zona -> Customer (PT) -> Unit Service Plans
  const plansHierarchy = useMemo(() => {
    const zoneMap = new Map<string, Map<string, { customerId?: string; customerName: string; location: string; plans: ServicePlan[] }>>()

    for (const p of plans) {
      const u = resolvePlanUnit(db, p)
      const c = u ? db.customers.find((cust) => cust.id === u.customerId) : undefined
      const z = normalizeAreaZone(p.areaZone || u?.areaZone || c?.areaZone || getAreaZoneOfPlan(db, p))
      const cId = c?.id || u?.customerId
      const cName = (c?.name || (u ? customerName(db, u.customerId) : (p.customerName || 'CUSTOMER LAINNYA'))).toUpperCase()
      const loc = p.location || u?.location || c?.location || '—'

      if (!zoneMap.has(z)) {
        zoneMap.set(z, new Map())
      }
      const custMap = zoneMap.get(z)!
      const key = cId || normalizeCustomerName(cName) || cName
      let entry = custMap.get(key)
      if (!entry) {
        entry = { customerId: cId, customerName: cName, location: loc, plans: [] }
        custMap.set(key, entry)
      }
      entry.plans.push(p)
    }

    return Array.from(zoneMap.entries())
      .map(([zoneName, custMap]) => {
        const customers = Array.from(custMap.values()).sort(
          (a, b) => b.plans.length - a.plans.length || a.customerName.localeCompare(b.customerName)
        )
        const allZonePlans = customers.flatMap((c) => c.plans)
        const totalZonePlans = allZonePlans.length
        const readyPartsCount = allZonePlans.filter((p) => p.partStatus === 'ready').length
        const overdueCount = allZonePlans.filter((p) => p.status !== 'done' && (effDate(db, p, today) < today || diffDays(today, effDate(db, p, today)) < 0)).length
        const h7Count = allZonePlans.filter((p) => {
          if (p.status === 'done') return false
          const diff = diffDays(today, effDate(db, p, today))
          return diff >= 0 && diff <= 7
        }).length
        const h30Count = allZonePlans.filter((p) => {
          if (p.status === 'done') return false
          const diff = diffDays(today, effDate(db, p, today))
          return diff > 7 && diff <= 30
        }).length
        const laterCount = allZonePlans.filter((p) => {
          if (p.status === 'done') return false
          const diff = diffDays(today, effDate(db, p, today))
          return diff > 30
        }).length
        const doneCount = allZonePlans.filter((p) => p.status === 'done').length

        return {
          zoneName,
          totalZonePlans,
          readyPartsCount,
          overdueCount,
          h7Count,
          h30Count,
          laterCount,
          doneCount,
          allZonePlans,
          customers,
          routeScore: getRouteSortScore(zoneName),
        }
      })
      .sort((a, b) => {
        if (sortBy === 'route') {
          return a.routeScore - b.routeScore
        }
        return b.totalZonePlans - a.totalZonePlans || a.zoneName.localeCompare(b.zoneName)
      })
  }, [plans, db, today, sortBy])

  // Hierarki Zonasi Wilayah -> Customer -> Unit
  const displayedHierarchy = plansHierarchy

  // Auto buka semua zona di mobile saat pertama kali masuk mode By Area agar langsung tampil
  useEffect(() => {
    if (viewMode === 'area' && isMobile && displayedHierarchy.length > 0 && expandedZoneNames.size === 0) {
      setExpandedZoneNames(new Set(displayedHierarchy.map((zg) => zg.zoneName)))
    }
  }, [viewMode, isMobile, displayedHierarchy.length])

  // Buka Semua bertahap pada hierarki yang sedang tampil:
  // Pada mobile: Buka semua Zona DAN semua Customer sekaligus agar data langsung tampil utuh
  // Pada desktop: Tahap 1: Buka semua Zona. Tahap 2: Buka semua Customer
  const handleExpandAll = () => {
    const allZoneNames = displayedHierarchy.map((zg) => zg.zoneName)
    const allCustKeys: string[] = []
    for (const zg of displayedHierarchy) {
      for (const cg of zg.customers) {
        allCustKeys.push(`${zg.zoneName}__${cg.customerName}`)
      }
    }

    if (isMobile) {
      setExpandedZoneNames(new Set(allZoneNames))
      setExpandedCustKeys(new Set(allCustKeys))
      return
    }

    const allZonesOpen = allZoneNames.length > 0 && allZoneNames.every((z) => expandedZoneNames.has(z))
    if (!allZonesOpen) {
      setExpandedZoneNames(new Set([...expandedZoneNames, ...allZoneNames]))
      return
    }

    setExpandedCustKeys(new Set([...expandedCustKeys, ...allCustKeys]))
  }

  // Tutup Semua bertahap (naik 1 tingkat):
  // Jika list SN (Customer) terbuka -> tutup semua customer (kembali ke Zona terbuka)
  // Jika list SN sudah tertutup -> tutup semua Zona (kembali ke default tertutup)
  const handleCollapseAll = () => {
    if (isMobile) {
      setExpandedCustKeys(new Set())
      setExpandedZoneNames(new Set())
      return
    }
    if (expandedCustKeys.size > 0) {
      setExpandedCustKeys(new Set())
      return
    }
    if (expandedZoneNames.size > 0) {
      setExpandedZoneNames(new Set())
    }
  }

  // Toggle individual mechanic assignment for a single plan
  const handleTogglePlanMechanic = (plan: ServicePlan, mechanicId: string) => {
    if (!canEdit) return
    const targetM = db.mechanics.find((m) => m.id === mechanicId)
    if (targetM && !isMechanic(targetM)) return // Syarat mutlak: hanya bagian Mekanik yang boleh ditugaskan
    const current = getPlanMechanicIds(plan)
    const next = current.includes(mechanicId)
      ? current.filter((id) => id !== mechanicId)
      : [...current, mechanicId]

    upsert<ServicePlan>('servicePlans', {
      ...plan,
      mechanicIds: next,
      mechanicId: next[0] || undefined,
      updatedAt: new Date().toISOString(),
    })
  }

  // Toggle mechanic for ALL units of a customer
  const handleBatchCustomerMechanic = (customerPlans: ServicePlan[], mechanicId: string) => {
    if (!canEdit) return
    const targetM = db.mechanics.find((m) => m.id === mechanicId)
    if (targetM && !isMechanic(targetM)) return // Syarat mutlak: hanya bagian Mekanik yang boleh ditugaskan
    const anyHave = customerPlans.some((p) => getPlanMechanicIds(p).includes(mechanicId))
    for (const p of customerPlans) {
      const current = getPlanMechanicIds(p)
      const next = anyHave ? current.filter((id) => id !== mechanicId) : Array.from(new Set([...current, mechanicId]))
      upsert<ServicePlan>('servicePlans', {
        ...p,
        mechanicIds: next,
        mechanicId: next[0] || undefined,
        updatedAt: new Date().toISOString(),
      })
    }
  }

  // Toggle mechanic for ALL units of a zone
  const handleBatchZoneMechanic = (zonePlans: ServicePlan[], mechanicId: string) => {
    if (!canEdit) return
    const targetM = db.mechanics.find((m) => m.id === mechanicId)
    if (targetM && !isMechanic(targetM)) return // Syarat mutlak: hanya bagian Mekanik yang boleh ditugaskan
    const anyHave = zonePlans.some((p) => getPlanMechanicIds(p).includes(mechanicId))
    for (const p of zonePlans) {
      const current = getPlanMechanicIds(p)
      const next = anyHave ? current.filter((id) => id !== mechanicId) : Array.from(new Set([...current, mechanicId]))
      upsert<ServicePlan>('servicePlans', {
        ...p,
        mechanicIds: next,
        mechanicId: next[0] || undefined,
        updatedAt: new Date().toISOString(),
      })
    }
  }

  // --- FILTER SALING TERINTEGRASI (cascading) ---
  function plansExcluding(exclude: 'bucket' | 'job' | 'unit' | 'sn' | 'customer' | 'readiness' | 'area' | 'mechanic'): ServicePlan[] {
      return db.servicePlans.filter((p) => {
        if (!isSuperAdmin && currentBranch && currentBranch !== 'HO') {
          const curUpper = (normalizeBranchCode(currentBranch) || currentBranch).toUpperCase()
          const pb = p.branch ? (normalizeBranchCode(p.branch) || p.branch).toUpperCase() : undefined
          if (pb && pb !== curUpper) return false
          const u = resolvePlanUnit(db, p)
          const ub = u?.branch ? (normalizeBranchCode(u.branch) || u.branch).toUpperCase() : undefined
          if (ub && ub !== curUpper) return false
          if (!pb && !ub) {
            if (curUpper !== 'PLB') return false
          }
        }
        if (statusFilter.length > 0 && !statusFilter.includes('all')) {
          if (statusFilter.includes('active') && p.status === 'done') return false
          if (statusFilter.includes('done') && p.status !== 'done') return false
          if (statusFilter.includes('in-progress') && p.status !== 'in-progress') return false
          if (statusFilter.includes('overdue')) {
            const b = bucketOf(p, today, db)
            if (b !== 'overdue') return false
          }
        }
        if (exclude !== 'bucket' && scheduledFilter) {
          if (p.status === 'done' || effDate(db, p, today) < today) return false
        }
        if (exclude !== 'bucket' && periodFilter.length > 0 && !periodFilter.includes('all')) {
          const d = effDate(db, p, today)
          if (!matchPeriodFilter(d, periodFilter, today, p.status, urgentPlanIds, p.id)) return false
        }
        if (exclude !== 'customer' && customerFilter.length > 0 && !customerFilter.includes('all')) {
          const u = resolvePlanUnit(db, p)
          const c = resolvePlanCustomer(db, p)
          const cid = c?.id || u?.customerId
          const uCust = u?.customerId ? customerName(db, u.customerId) : ''
          const cName = c?.name || (uCust && uCust !== '?' && uCust !== '—' ? uCust : p.customerName)
          const norm = normalizeCustomerName(cName)
          if (!customerFilter.some((cf) => cf === cid || (cName && (cf === cName || cf.toUpperCase() === cName.toUpperCase())) || (norm && normalizeCustomerName(cf) === norm))) return false
        }
        if (exclude !== 'unit' && unitFilter.length > 0 && !unitFilter.includes('all')) {
          const u = resolvePlanUnit(db, p)
          const m = cleanModel(u?.model ?? p.unitModel)
          if (!m || !unitFilter.includes(m)) return false
        }
        if (exclude !== 'sn' && snFilter.length > 0 && !snFilter.includes('all')) {
          const u = resolvePlanUnit(db, p)
          const sn = (u?.serial || p.serial || '').trim()
          if (!sn || !snFilter.includes(sn)) return false
        }
        if (exclude !== 'job' && jobFilter.length > 0 && !jobFilter.includes('all')) {
          const k = (p.job || p.serviceType || '').trim().toUpperCase()
          if (!jobFilter.some((jf) => k === jf.toUpperCase())) return false
        }
        if (exclude !== 'area' && areaFilter.length > 0 && !areaFilter.includes('all')) {
          const z = getAreaZoneOfPlan(db, p)
          const cz = cleanZoneName(z)
          if (!areaFilter.includes(z) && !areaFilter.includes(cz)) return false
        }
        if (exclude !== 'readiness' && readinessFilter.length > 0 && !readinessFilter.includes('all')) {
          if (!readinessFilter.includes(p.partStatus ?? '')) return false
        }
        if (exclude !== 'mechanic' && mechanicFilter.length > 0 && !mechanicFilter.includes('all')) {
          const pMechIds = getPlanMechanicIds(p)
          const validMechIds = pMechIds.filter((id) => {
            const m = db.mechanics.find((x) => x.id === id)
            return m && isMechanic(m)
          })
          const isUnassigned = validMechIds.length === 0
          const matchUnassigned = mechanicFilter.includes('unassigned') && isUnassigned
          const matchMech = validMechIds.some((id) => mechanicFilter.includes(id))
          if (!matchUnassigned && !matchMech) return false
        }
        return true
      })
  }

  // Multi-plan batch actions
  function toggleSelectAll() {
    if (selectedPlanIds.length === plans.length) {
      setSelectedPlanIds([])
    } else {
      setSelectedPlanIds(plans.map((p) => p.id))
    }
  }

  function toggleSelectPlan(id: string) {
    setSelectedPlanIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function applyBatchMechanics() {
    if (!canEdit) return
    const count = selectedPlanIds.length
    const validBatchMechIds = batchMechanicIds.filter((id) => {
      const m = db.mechanics.find((x) => x.id === id)
      return m && isMechanic(m)
    })
    for (const pid of selectedPlanIds) {
      const plan = db.servicePlans.find((p) => p.id === pid)
      if (plan) {
        upsert('servicePlans', {
          ...plan,
          mechanicIds: validBatchMechIds.length ? validBatchMechIds : undefined,
          mechanicId: validBatchMechIds[0] || undefined,
          updatedAt: new Date().toISOString(),
        })
      }
    }
    const mechNames = validBatchMechIds
      .map((id) => db.mechanics.find((m) => m.id === id)?.name)
      .filter(Boolean)
      .join(', ')
    notify(
      validBatchMechIds.length > 0
        ? `Berhasil menugaskan ${validBatchMechIds.length} mekanik (${mechNames}) ke ${count} plan`
        : `Berhasil mengosongkan penugasan mekanik untuk ${count} plan`
    )
    setBatchModal(null)
    setConfirmBatchMechanics(false)
    setMechanicSearchQuery('')
    setBatchMechanicIds([])
    setSelectedPlanIds([])
  }

  function applyBatchReadiness(partStatus: PartStatus) {
    if (!canEdit) return
    const count = selectedPlanIds.length
    for (const pid of selectedPlanIds) {
      const plan = db.servicePlans.find((p) => p.id === pid)
      if (plan) {
        upsert('servicePlans', {
          ...plan,
          partStatus,
          partReady: partStatus === 'ready',
          updatedAt: new Date().toISOString(),
        })
      }
    }
    const labels: Record<PartStatus, string> = {
      ready: 'Ready',
      partial: 'Partial',
      'not-ready': 'Not Ready',
      'by-customer': 'By Customer',
    }
    notify(`Berhasil mengubah Part Readiness ${count} plan menjadi "${labels[partStatus]}"`)
    setBatchModal(null)
    setTargetReadinessToConfirm(null)
    setSelectedPlanIds([])
  }

  function applyBatchStatus(status: PlanStatus) {
    if (!canEdit) return
    const count = selectedPlanIds.length
    for (const pid of selectedPlanIds) {
      const plan = db.servicePlans.find((p) => p.id === pid)
      if (plan) {
        upsert('servicePlans', {
          ...plan,
          status,
          updatedAt: new Date().toISOString(),
        })
      }
    }
    const statusLabels: Record<PlanStatus, string> = {
      planned: 'Planned',
      'in-progress': 'In progress',
      done: 'Done',
    }
    notify(`Berhasil mengubah status ${count} plan menjadi "${statusLabels[status]}"`)
    setBatchModal(null)
    setTargetStatusToConfirm(null)
    setSelectedPlanIds([])
  }

  const batchPreviewPlans = useMemo(() => {
    return selectedPlanIds.map((pid) => {
      const plan = db.servicePlans.find((p) => p.id === pid)
      if (!plan) return null
      const unit = plan.unitId
        ? db.units.find((u) => u.id === plan.unitId)
        : db.units.find((u) => u.serial && u.serial.toUpperCase() === (plan.serial || '').toUpperCase())

      let previewBaseDate = plan.baseDate || plan.plannedDate
      let previewBaseSource = 'Base Date Plan'

      if (batchRefBaseDateMode === 'chained') {
        const chained = resolveChainedBaseDate(db, plan, unit)
        previewBaseDate = chained.date
        previewBaseSource = chained.sourceLabel
      } else if (batchRefBaseDateMode === 'today') {
        previewBaseDate = today
        previewBaseSource = 'Hari Ini'
      } else if (batchRefBaseDateMode === 'custom' && batchRefCustomBaseDate) {
        previewBaseDate = batchRefCustomBaseDate
        previewBaseSource = 'Kustom'
      }

      let previewPlannedDate = plan.plannedDate
      let previewRule = ''
      let finalHmInt = 250

      if (batchRefBasis === 'manual') {
        previewPlannedDate = batchRefManualDate || plan.plannedDate
        previewRule = 'Kesepakatan Langsung'
      } else if (batchRefBasis === 'time') {
        if (batchRefTimeMode === 'cycle') {
          const tInfo = resolveJobTimeInterval(plan, batchRefBaseDateMode)
          if (tInfo.days) {
            previewPlannedDate = addDays(previewBaseDate, tInfo.days)
          } else {
            previewPlannedDate = addMonths(previewBaseDate, tInfo.months)
          }
          previewRule = tInfo.label
        } else {
          const months = Math.max(1, Number(batchRefIntervalMonths) || 1)
          previewPlannedDate = addMonths(previewBaseDate, months)
          previewRule = `+${months} Bulan`
        }
      } else if (batchRefBasis === 'hm') {
        let hmInt = Math.max(1, Number(batchRefHmInterval) || 250)
        let hmLabel = `+${hmInt} HM`

        if (batchRefHmMode === 'matrix') {
          const mInfo = resolveMatrixHmInterval(db, plan, unit)
          hmInt = mInfo.interval
          hmLabel = mInfo.jobLabel
        }
        finalHmInt = hmInt

        const hDay = Math.max(1, Math.min(24, Number(batchRefHoursPerDay) || 7))
        const dWeek = Math.max(1, Math.min(7, Number(batchRefDaysPerWeek) || 6))

        const dummyUnit: Unit = unit || {
          id: 'temp',
          customerId: '',
          productFamily: 'other',
          model: plan.unitModel || '',
          serial: plan.serial || '',
          deliveryDate: previewBaseDate,
          hm: 0,
          hmUpdatedAt: today,
        }

        const computed = computePlannedDate(
          {
            basis: 'hm',
            baseDate: previewBaseDate,
            hmInterval: hmInt,
            hoursPerDay: hDay,
            daysPerWeek: dWeek,
          },
          dummyUnit,
          today,
        )
        if (computed) previewPlannedDate = computed
        previewRule = `${hmLabel} (@${hDay}j/${dWeek}h)`
      }

      return {
        plan,
        unit,
        previewBaseDate,
        previewBaseSource,
        previewPlannedDate,
        previewRule,
        finalHmInt,
      }
    }).filter(Boolean) as Array<{
      plan: ServicePlan
      unit: Unit | undefined
      previewBaseDate: string
      previewBaseSource: string
      previewPlannedDate: string
      previewRule: string
      finalHmInt: number
    }>
  }, [selectedPlanIds, db.servicePlans, db.units, batchRefBasis, batchRefHmMode, batchRefTimeMode, batchRefHmInterval, batchRefIntervalMonths, batchRefHoursPerDay, batchRefDaysPerWeek, batchRefBaseDateMode, batchRefCustomBaseDate, batchRefManualDate, today])

  function applyBatchReference() {
    if (!canEdit) return
    const count = selectedPlanIds.length
    for (const item of batchPreviewPlans) {
      const plan = item.plan
      const newBaseDate = item.previewBaseDate
      const newPlannedDate = item.previewPlannedDate
      let basisLabel: string | undefined = undefined

      if (batchRefBasis === 'manual') {
        basisLabel = 'Kesepakatan Customer'
      } else if (batchRefBasis === 'time') {
        basisLabel = `Waktu (${item.previewRule})`
      } else if (batchRefBasis === 'hm') {
        basisLabel = `HM (${item.previewRule})`
      }

      const updated: ServicePlan = {
        ...plan,
        basis: batchRefBasis,
        basisLabel,
        baseDate: newBaseDate,
        plannedDate: newPlannedDate,
        plannedDateManual: batchRefBasis === 'manual',
        intervalMonths: batchRefBasis === 'time' ? (batchRefTimeMode === 'cycle' ? resolveJobTimeInterval(plan, batchRefBaseDateMode).months : Number(batchRefIntervalMonths) || 1) : plan.intervalMonths,
        hmInterval: batchRefBasis === 'hm' ? item.finalHmInt : plan.hmInterval,
        hoursPerDay: batchRefBasis === 'hm' ? Number(batchRefHoursPerDay) || 7 : plan.hoursPerDay,
        daysPerWeek: batchRefBasis === 'hm' ? Number(batchRefDaysPerWeek) || 6 : plan.daysPerWeek,
        autoCalibrateHm: batchRefBasis === 'hm' ? batchRefAutoCalibrate : plan.autoCalibrateHm,
        updatedAt: new Date().toISOString(),
      }

      upsert('servicePlans', updated)

      if (plan.unitId && batchRefBasis === 'hm') {
        const u = db.units.find((x) => x.id === plan.unitId)
        if (u) {
          upsert('units', {
            ...u,
            serviceBasis: 'hm',
            hoursPerDay: Number(batchRefHoursPerDay) || 7,
            daysPerWeek: Number(batchRefDaysPerWeek) || 6,
            autoCalibrateHm: batchRefAutoCalibrate,
            updatedAt: new Date().toISOString(),
          })
        }
      }
    }

    const modeLabels: Record<string, string> = {
      time: batchRefTimeMode === 'cycle' ? 'Waktu (Smart Auto Siklus Job)' : `Waktu (+${batchRefIntervalMonths} Bulan)`,
      hm: batchRefHmMode === 'matrix' ? 'Hour Meter (Smart Auto Matriks Job)' : `Hour Meter (+${batchRefHmInterval} HM)`,
      manual: `Kesepakatan Customer (${batchRefManualDate})`,
    }

    notify(`Berhasil memperbarui basis service ${count} plan menjadi "${modeLabels[batchRefBasis]}"`)
    setBatchModal(null)
    setConfirmBatchReference(false)
    setSelectedPlanIds([])
  }

  function batchDelete() {
    if (!canEdit) return
    if (confirm(`Yakin ingin menghapus ${selectedPlanIds.length} plan terpilih beserta kebutuhan part-nya?`)) {
      for (const pid of selectedPlanIds) {
        ;(db.partRequirements || []).filter((r) => r.servicePlanId === pid).forEach((r) => remove('partRequirements', r.id))
        remove('servicePlans', pid)
      }
      setSelectedPlanIds([])
    }
  }

  const periodCounts = useMemo(() => {
    const base = plansExcluding('bucket')
    const counts: Record<string, number> = {
      all: base.length,
      urgent: 0,
      prior: 0,
      'in-progress': 0,
      overdue: 0,
      w1: 0,
      w2: 0,
      w3: 0,
      w4: 0,
      m1: 0,
      m2: 0,
      m3: 0,
      m4: 0,
      done: 0,
    }
    for (const p of base) {
      if (p.status === 'done') counts.done++
      if (p.status === 'in-progress') counts['in-progress']++
      if (urgentPlanIds.has(p.id) && p.status !== 'done') {
        counts.urgent++
        counts.prior++
      }
      const b = bucketOf(p, today, db)
      if (b === 'overdue') counts.overdue++
      else if (b === 'w1' || b === 'thisWeek' || b === 'beli') counts.w1++
      else if (b === 'w2') counts.w2++
      else if (b === 'w3') counts.w3++
      else if (b === 'w4') counts.w4++
      else if (b === 'm2') counts.m2++
      else if (b === 'm3') counts.m3++
      else if (b === 'm4') counts.m4++
    }
    // M1 = Bulan ini = jumlah dari W1 sampai W4
    counts.m1 = counts.w1 + counts.w2 + counts.w3 + counts.w4
    return counts
  }, [plansExcluding, today, db, urgentPlanIds])

  // Opsi Periode — format ringkas sederhana sesuai urutan: Semua, Overdue, W1, W2, W3, W4, M1, M2, M3, Done
  const periodOptions: Option[] = useMemo(() => {
    const base = plansExcluding('bucket')
    const orderedBuckets: { key: string; label: string }[] = [
      { key: 'done', label: 'Done' },
      { key: 'in-progress', label: 'In Progress' },
      { key: 'overdue', label: 'Overdue' },
      { key: 'urgent', label: 'Prior' },
      { key: 'w1', label: 'W1 (Minggu 1)' },
      { key: 'w2', label: 'W2 (Minggu 2)' },
      { key: 'w3', label: 'W3 (Minggu 3)' },
      { key: 'w4', label: 'W4 (Minggu 4)' },
      { key: 'm1', label: 'M1 (Bulan ini: W1-W4)' },
      { key: 'm2', label: 'M2 (Bulan 2)' },
      { key: 'm3', label: 'M3 (Bulan 3)' },
      { key: 'm4', label: 'M4 (Bulan 4)' },
    ]
    return [
      { value: 'all', label: `Semua (${base.length} Plan)` },
      ...orderedBuckets.map((b) => ({
        value: b.key,
        label: `${b.label} (${periodCounts[b.key] ?? 0} Plan)`,
      })),
    ]
  }, [plansExcluding, periodCounts])

  // Opsi Customer — dibatasi filter periode/job/unit/sn/readiness/area (mendukung pencarian alias SWP, AKS, AMM, UTT, dll)
  const customerOptions: Option[] = useMemo(() => {
    const base = plansExcluding('customer')
    const counts = new Map<string, { label: string; count: number }>()
    const codeMap = new Map<string, string>()
    for (const p of base) {
      const u = resolvePlanUnit(db, p)
      const c = resolvePlanCustomer(db, p)
      const id = c?.id || u?.customerId
      if (id) {
        const rawLabel = c?.name || customerName(db, id)
        const label = (rawLabel && rawLabel !== '?' && rawLabel !== '—' ? rawLabel : (p.customerName || 'CUSTOMER LAINNYA')).toUpperCase()
        const cur = counts.get(id) ?? { label, count: 0 }
        counts.set(id, { label, count: cur.count + 1 })
        if (c?.code && !codeMap.has(id)) codeMap.set(id, c.code)
      } else if (p.customerName) {
        const norm = normalizeCustomerName(p.customerName)
        const name = p.customerName.toUpperCase()
        const key = norm || name
        const cur = counts.get(key) ?? { label: name, count: 0 }
        counts.set(key, { label: name, count: cur.count + 1 })
      }
    }
    return [
      { value: 'all', label: 'Semua customer', sublabel: `${counts.size} customer`, keywords: 'all semua' },
      ...[...counts.entries()].sort((a, b) => b[1].count - a[1].count).map(([key, item]) => {
        const aliases = getCustomerAliases(item.label)
        const code = codeMap.get(key) || getCustomerCode(item.label)
        return {
          value: key,
          label: item.label.toUpperCase(),
          sublabel: `[${code}] · ${item.count} plan`,
          keywords: `${code} ${aliases.join(' ')} ${item.label}`,
        }
      }),
    ]
  }, [db.servicePlans, db.units, db.customers, periodFilter, jobFilter, unitFilter, snFilter, readinessFilter, areaFilter, mechanicFilter, statusFilter, scheduledFilter, yearFilter, quarterFilter, monthFilter, planIdsFilter, currentBranch, isSuperAdmin])

  // Opsi Model Unit — dibatasi filter periode/job/customer/sn/readiness/area
  const unitOptions: Option[] = useMemo(() => {
    const base = plansExcluding('unit')
    const counts = new Map<string, number>()
    for (const p of base) {
      const u = resolvePlanUnit(db, p)
      const m = cleanModel(u?.model ?? p.unitModel)
      if (m) counts.set(m, (counts.get(m) ?? 0) + 1)
    }
    return [
      { value: 'all', label: 'Semua model', sublabel: `${counts.size} model` },
      ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({
        value: k,
        label: k,
        sublabel: `${n} plan`,
      })),
    ]
  }, [db.servicePlans, db.units, periodFilter, jobFilter, customerFilter, snFilter, readinessFilter, areaFilter, mechanicFilter, statusFilter, scheduledFilter, yearFilter, quarterFilter, monthFilter, planIdsFilter, currentBranch, isSuperAdmin])

  // Opsi Serial Number (SN) — dibatasi filter periode/job/customer/unit/readiness/area
  const snOptions: Option[] = useMemo(() => {
    const base = plansExcluding('sn')
    const counts = new Map<string, number>()
    for (const p of base) {
      const u = resolvePlanUnit(db, p)
      const sn = (u?.serial || p.serial || '').trim()
      if (sn) counts.set(sn, (counts.get(sn) ?? 0) + 1)
    }
    return [
      { value: 'all', label: 'Semua SN', sublabel: `${counts.size} SN` },
      ...[...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([sn, n]) => ({
        value: sn,
        label: sn,
        sublabel: `${n} plan`,
      })),
    ]
  }, [db.servicePlans, db.units, periodFilter, jobFilter, unitFilter, customerFilter, readinessFilter, areaFilter, mechanicFilter, statusFilter, scheduledFilter, yearFilter, quarterFilter, monthFilter, planIdsFilter, currentBranch, isSuperAdmin])

  // Opsi Pekerjaan — dibatasi filter periode/unit/sn/customer/readiness/area
  const jobOptions: Option[] = useMemo(() => {
    const base = plansExcluding('job')
    const counts = new Map<string, number>()
    for (const p of base) {
      const k = (p.job || p.serviceType || '').trim().toUpperCase()
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    return [
      { value: 'all', label: 'Semua pekerjaan', sublabel: `${base.length} plan` },
      ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({
        value: k,
        label: k,
        sublabel: `${n} plan`,
      })),
    ]
  }, [db.servicePlans, db.units, periodFilter, unitFilter, snFilter, customerFilter, readinessFilter, areaFilter, mechanicFilter, statusFilter, scheduledFilter, yearFilter, quarterFilter, monthFilter, planIdsFilter, currentBranch, isSuperAdmin])

  // Opsi Lokasi — dibatasi filter periode/job/unit/sn/customer/readiness
  const areaOptions: Option[] = useMemo(() => {
    const base = plansExcluding('area')
    const counts = new Map<string, number>()
    for (const p of base) {
      const z = getAreaZoneOfPlan(db, p)
      counts.set(z, (counts.get(z) ?? 0) + 1)
    }
    return [
      { value: 'all', label: 'Semua lokasi', sublabel: `${counts.size} lokasi` },
      ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([z, n]) => ({
        value: z,
        label: cleanZoneName(z) || z,
        sublabel: `${n} plan`,
      })),
    ]
  }, [db.servicePlans, db.units, periodFilter, jobFilter, unitFilter, snFilter, customerFilter, readinessFilter, mechanicFilter, statusFilter, scheduledFilter, yearFilter, quarterFilter, monthFilter, planIdsFilter, currentBranch, isSuperAdmin])

  // Opsi Readiness — dibatasi filter periode/job/unit/sn/customer/area
  const readinessOptions: Option[] = useMemo(() => {
    const base = plansExcluding('readiness')
    const states: { v: string; l: string }[] = [
      { v: 'ready', l: 'Ready' },
      { v: 'partial', l: 'Partial' },
      { v: 'not-ready', l: 'Not Ready' },
      { v: 'by-customer', l: 'By Customer' },
    ]
    const counts = new Map<string, number>()
    for (const p of base) {
      const k = p.partStatus ?? ''
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    return [
      { value: 'all', label: 'Semua readiness', sublabel: `${base.length} plan` },
      ...states
        .filter((s) => (counts.get(s.v) ?? 0) > 0)
        .map((s) => ({
          value: s.v,
          label: s.l,
          sublabel: `${counts.get(s.v) ?? 0} plan`,
        })),
    ]
  }, [db.servicePlans, db.units, periodFilter, jobFilter, unitFilter, snFilter, customerFilter, areaFilter, mechanicFilter, statusFilter, scheduledFilter, yearFilter, quarterFilter, monthFilter, planIdsFilter, currentBranch, isSuperAdmin])

  const hasActiveFilters =
    periodFilter.length > 0 ||
    customerFilter.length > 0 ||
    unitFilter.length > 0 ||
    snFilter.length > 0 ||
    jobFilter.length > 0 ||
    areaFilter.length > 0 ||
    readinessFilter.length > 0 ||
    mechanicFilter.length > 0 ||
    statusFilter.length > 0 ||
    !!yearFilter ||
    !!quarterFilter ||
    !!monthFilter ||
        planIdsFilter.length > 0 ||
        scheduledFilter

  const activeFilterCount =
    periodFilter.length +
    customerFilter.length +
    unitFilter.length +
    snFilter.length +
    jobFilter.length +
    areaFilter.length +
    readinessFilter.length +
    mechanicFilter.length +
    statusFilter.length +
    (yearFilter ? 1 : 0) +
    (quarterFilter ? 1 : 0) +
    (monthFilter ? 1 : 0) +
    planIdsFilter.length +
    (scheduledFilter ? 1 : 0) +
    searchChips.length +
    (searchPending.trim() ? 1 : 0)

  const resetFilters = () => {
    setSearchChips([])
    setSearchPending('')
    setPeriodFilter([])
    setCustomerFilter([])
    setUnitFilter([])
    setSnFilter([])
    setJobFilter([])
    setAreaFilter([])
    setReadinessFilter([])
    setMechanicFilter([])
    setStatusFilter([])
    setYearFilter(null)
    setQuarterFilter(null)
    setMonthFilter(null)
    setPlanIdsFilter([])
    setScheduledFilter(false)
    setPage(1)
    if (searchParams.toString()) {
      setSearchParams({}, { replace: true })
    }
  }

  function exportPlanSummary() {
    const t = plans.map((p) => {
      const u = resolvePlanUnit(db, p)
      const c = resolvePlanCustomer(db, p)
      const st = richStatus(p, today, db)
      const rp = partBadge(p)
      const uCust = u?.customerId ? customerName(db, u.customerId) : ''
      const validUCust = uCust && uCust !== '?' && uCust !== '—' ? uCust : undefined
      const rawCust = c?.name || validUCust || p.customerName || '—'
      const cName = rawCust === '—' || rawCust === '?' ? rawCust : rawCust.toUpperCase()
      const z = getAreaZoneOfPlan(db, p)
      const locClean = cleanZoneName(z) || z
      return `${fmt(effDate(db, p, today))} | ${cName} | ${p.job} | ${p.basisLabel ?? BASIS_LABEL[p.basis]} | ${cleanModel(u?.model ?? p.unitModel) || '—'} | ${u?.serial ?? p.serial ?? '—'} | ${mechanicNames(db, getPlanMechanicIds(p))} | ${st.label} | ${rp.label} | ${locClean}`
    }).join('\n')
    copyText(t, `${plans.length} ringkasan plan disalin ke clipboard`)
  }

  const isAllSelected = plans.length > 0 && selectedPlanIds.length === plans.length

  const toggleBatchMechanic = (id: string) => {
    setBatchMechanicIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const plansByArea = useMemo(() => {
    const map = new Map<string, ServicePlan[]>()
    for (const p of plans) {
      const z = getAreaZoneOfPlan(db, p)
      const list = map.get(z) || []
      list.push(p)
      map.set(z, list)
    }
    return map
  }, [plans, db])

  const totalZoneCost = useMemo(() => {
    return plans.reduce((sum, p) => {
      const exec = db.serviceExecutions?.find((x) => x.servicePlanId === p.id)
      return sum + (exec?.additionalCost || 350000)
    }, 0)
  }, [plans, db.serviceExecutions])

  const batchAssignMechanicToArea = (zoneName: string, mechanicIds: string[]) => {
    const validMechIds = mechanicIds.filter((id) => {
      const m = db.mechanics.find((x) => x.id === id)
      return m && isMechanic(m)
    })
    const zonePlans = plansByArea.get(zoneName) || []
    for (const p of zonePlans) {
      upsert<ServicePlan>('servicePlans', {
        ...p,
        mechanicIds: validMechIds,
        mechanicId: validMechIds[0],
        updatedAt: new Date().toISOString(),
      })
    }
  }

  const allActiveMechs = useMemo(() => {
    const raw = (db.mechanics || []).filter((m) => m && m.active && isMechanic(m))
    const bFiltered = currentBranch && currentBranch !== 'HO'
      ? raw.filter((m) => {
          const mb = normalizeBranchCode(m.branch)
          if (mb) return mb === currentBranch
          return currentBranch === 'PLB'
        })
      : raw
    const seen = new Set<string>()
    const deduped: Mechanic[] = []
    for (const m of bFiltered) {
      const key = (m.name || '').trim().toUpperCase()
      if (!key || seen.has(key)) continue
      seen.add(key)
      deduped.push(m)
    }
    return deduped.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  }, [db.mechanics, currentBranch])

  const filteredActiveMechs = useMemo(() => {
    const q = mechanicSearchQuery.trim().toLowerCase()
    if (!q) return allActiveMechs
    return allActiveMechs.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        (m.location && m.location.toLowerCase().includes(q)) ||
        (m.areaZone && m.areaZone.toLowerCase().includes(q)) ||
        (m.role && m.role.toLowerCase().includes(q))
    )
  }, [allActiveMechs, mechanicSearchQuery])

  // Opsi Mekanik — dibatasi filter lain, mendukung Belum Ditugaskan & per personil teknisi mekanik
  const mechanicOptions: Option[] = useMemo(() => {
    const base = plansExcluding('mechanic')
    let unassignedCount = 0
    const mechCounts = new Map<string, number>()

    for (const p of base) {
      const pMechIds = getPlanMechanicIds(p)
      const validMechIds = pMechIds.filter((id) => {
        const m = db.mechanics.find((x) => x.id === id)
        return m && isMechanic(m)
      })

      if (validMechIds.length === 0) {
        unassignedCount++
      } else {
        for (const mId of validMechIds) {
          mechCounts.set(mId, (mechCounts.get(mId) || 0) + 1)
        }
      }
    }

    return [
      { value: 'all', label: 'Semua mekanik', sublabel: `${base.length} plan`, keywords: 'all semua' },
      {
        value: 'unassigned',
        label: '⚠️ Belum Ditugaskan',
        sublabel: `${unassignedCount} plan`,
        keywords: 'unassigned belum ditugaskan kosong none',
      },
      ...allActiveMechs.map((m) => ({
        value: m.id,
        label: m.name,
        sublabel: `${mechCounts.get(m.id) || 0} plan · ${m.location || m.areaZone || 'PLB'}`,
        keywords: `${m.name} ${m.areaZone || ''} ${m.location || ''} mekanik teknisi`,
      })),
    ]
  }, [plansExcluding, allActiveMechs, db.mechanics])

  return (
    <div>
      <header
        className="topbar plans-topbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: isMobile ? 'nowrap' : 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 6 : '14px', flexWrap: 'nowrap', flexShrink: 0 }}>
          {!isMobile && (
            <h1
              className="desktop-only"
              style={{
                margin: 0,
                fontSize: '18px',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: 'var(--text)',
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                lineHeight: 1,
              }}
            >
              Plan Service
            </h1>
          )}
          {/* Multi-View Mode Switcher: By Timeline vs By Area/Rute */}
          <div style={{ display: 'inline-flex', alignItems: 'center', background: 'var(--bg-soft)', padding: '3px', borderRadius: '8px', border: '1px solid var(--border)', flexWrap: 'nowrap', gap: '3px', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              title="By Timeline"
              style={{
                padding: isMobile ? '6px 11px' : '6px 14px',
                fontSize: '12.5px',
                fontWeight: viewMode === 'timeline' ? 800 : 600,
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'timeline' ? 'var(--panel)' : 'transparent',
                color: viewMode === 'timeline' ? 'var(--accent)' : 'var(--muted)',
                boxShadow: viewMode === 'timeline' ? 'var(--shadow-xs)' : 'none',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              }}
            >
              <span>⏱️</span>
              {!isMobile && <span className="desktop-only">By Timeline</span>}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('area')}
              title="By Area"
              style={{
                padding: isMobile ? '6px 11px' : '6px 14px',
                fontSize: '12.5px',
                fontWeight: viewMode === 'area' ? 800 : 600,
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'area' ? 'var(--panel)' : 'transparent',
                color: viewMode === 'area' ? 'var(--accent)' : 'var(--muted)',
                boxShadow: viewMode === 'area' ? 'var(--shadow-xs)' : 'none',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              }}
            >
              <span>📍</span>
              {!isMobile && <span className="desktop-only">By Area</span>}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              title="Calendar"
              style={{
                padding: isMobile ? '6px 11px' : '6px 14px',
                fontSize: '12.5px',
                fontWeight: viewMode === 'calendar' ? 800 : 600,
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'calendar' ? 'var(--panel)' : 'transparent',
                color: viewMode === 'calendar' ? 'var(--accent)' : 'var(--muted)',
                boxShadow: viewMode === 'calendar' ? 'var(--shadow-xs)' : 'none',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              }}
            >
              <span>📅</span>
              {!isMobile && <span className="desktop-only">Calendar</span>}
            </button>
            {/* Sub-menu Timeframe disimpan sementara (tahap pengumpulan data) */}
            {/*
            <button
              type="button"
              onClick={() => setViewMode('timeframe')}
              title="Timeframe"
              style={{
                padding: isMobile ? '6px 11px' : '6px 14px',
                fontSize: '12.5px',
                fontWeight: viewMode === 'timeframe' ? 800 : 600,
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'timeframe' ? 'var(--panel)' : 'transparent',
                color: viewMode === 'timeframe' ? 'var(--accent)' : 'var(--muted)',
                boxShadow: viewMode === 'timeframe' ? 'var(--shadow-xs)' : 'none',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              }}
            >
              <span>⏳</span>
              {!isMobile && <span className="desktop-only">Timeframe</span>}
            </button>
            */}
          </div>

          {/* Tombol Toggle Filter Mobile (sejajar dengan sub-menu switcher) */}
          {isMobile && viewMode !== 'calendar' && (
            <button
              type="button"
              className={`btn small ${mobileFilterOpen || activeFilterCount > 0 ? 'primary' : 'ghost'}`}
              onClick={() => setMobileFilterOpen((o) => !o)}
              style={{
                height: 32,
                padding: '4px 9px',
                fontSize: 12,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                borderRadius: 8,
                flexShrink: 0,
                whiteSpace: 'nowrap',
              }}
              title="Buka / Tutup Filter"
            >
              <span>🌪️ Filter</span>
              {activeFilterCount > 0 && (
                <span
                  style={{
                    background: mobileFilterOpen || activeFilterCount > 0 ? '#fff' : 'var(--accent)',
                    color: mobileFilterOpen || activeFilterCount > 0 ? 'var(--accent)' : '#fff',
                    padding: '0 5px',
                    borderRadius: 10,
                    fontSize: 10,
                    fontWeight: 800,
                    minWidth: 16,
                    textAlign: 'center',
                    lineHeight: '16px',
                  }}
                >
                  {activeFilterCount}
                </span>
              )}
            </button>
          )}
        </div>
        <div className="flex" style={{ gap: 8, alignItems: 'center', flexShrink: 0 }}>
          {viewMode === 'area' && (
            <div
              className="desktop-only"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                background: 'var(--panel)',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                padding: '3px 4px',
                gap: '2px',
                boxShadow: 'var(--shadow-xs, 0 1px 2px rgba(0,0,0,0.04))',
              }}
            >
              <button
                type="button"
                className="btn ghost"
                onClick={handleExpandAll}
                title="Buka Semua (Klik 1x: Buka semua Zona. Klik 2x: Buka semua list SN)"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontWeight: 600,
                  fontSize: '12px',
                  padding: '3px 8px',
                  borderRadius: '6px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <span style={{ fontSize: '13px' }}>📂</span>
                <span>Buka</span>
              </button>
              <div style={{ width: '1px', height: '14px', background: 'var(--border)' }} />
              <button
                type="button"
                className="btn ghost"
                onClick={handleCollapseAll}
                title="Tutup Semua (Klik untuk menutup bertahap 1 tingkat)"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontWeight: 600,
                  fontSize: '12px',
                  padding: '3px 8px',
                  borderRadius: '6px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <span style={{ fontSize: '13px' }}>📁</span>
                <span>Tutup</span>
              </button>
            </div>
          )}
          <ExpandableSearchFilter
            chips={searchChips}
            onChipsChange={setSearchChips}
            pendingText={searchPending}
            onPendingTextChange={setSearchPending}
            placeholder='Filter: "SWP, plan, PS2 or PS3"...'
            customers={db.customers}
            db={db}
          />
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              exportPlanSummary()
              setIsCopied(true)
              setTimeout(() => setIsCopied(false), 2000)
            }}
            title="Salin ringkasan data plan yang tampil ke clipboard"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: isMobile ? 5 : 7,
              fontWeight: 600,
              fontSize: isMobile ? '12px' : '12.5px',
              padding: isMobile ? '6px 10px' : '6px 13px',
              borderRadius: '8px',
              border: isCopied
                ? '1px solid var(--good, #10b981)'
                : '1px solid var(--border)',
              background: isCopied
                ? 'color-mix(in srgb, var(--good, #10b981) 12%, var(--panel, #ffffff))'
                : 'var(--panel)',
              color: isCopied ? 'var(--good, #10b981)' : 'var(--text)',
              boxShadow: 'var(--shadow-xs, 0 1px 2px rgba(0,0,0,0.04))',
              transition: 'all 0.18s ease',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {isCopied ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--good, #10b981)' }}>
                <IconCheckCircle size={15} />
              </span>
            ) : (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  background: 'color-mix(in srgb, var(--accent, #2563eb) 12%, transparent)',
                  color: 'var(--accent, #2563eb)',
                }}
              >
                <IconCopy size={13} />
              </span>
            )}
            <span>{isCopied ? 'Tersalin!' : 'Copy'}</span>
          </button>
          {canEdit && (
            <button
              className="btn ghost"
              onClick={() => {
                if (selectedPlanIds.length > 0) {
                  setConfirmBatchReference(false)
                  setBatchModal('reference')
                } else {
                  setDraftRefSettings(refSettings)
                  setRefModalOpen(true)
                }
              }}
              title={selectedPlanIds.length > 0 ? `Atur Basis Service untuk ${selectedPlanIds.length} plan terpilih` : 'Pengaturan Basis Service'}
              style={{
                padding: isMobile ? '6px 8px' : undefined,
                fontSize: isMobile ? 12 : undefined,
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <span>⚙️</span> <span>Basis Service</span>
              {selectedPlanIds.length > 0 && (
                <span className="badge small" style={{ fontSize: 10, padding: '1px 5px', background: 'var(--accent)', color: '#fff', borderRadius: 10 }}>
                  {selectedPlanIds.length}
                </span>
              )}
            </button>
          )}
          {canEdit && (
            <button
              className="btn primary"
              onClick={() => setModal('new')}
              style={{
                padding: isMobile ? '6px 10px' : undefined,
                fontSize: isMobile ? 12 : undefined,
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              <IconCalPlus /> <span>{isMobile ? 'Plan' : 'Buat Plan'}</span>
            </button>
          )}
        </div>
      </header>

      <div className="content">
        <div className="panel">
          {/* Filter Row: Hanya muncul pada By Timeline dan By Area, disembunyikan pada Calendar & Timeframe */}
          {viewMode !== 'calendar' && viewMode !== 'timeframe' && (
            <>
              {(!isMobile || mobileFilterOpen) && (
                <div className={isMobile ? 'mobile-filter-drawer' : 'part-filter-row'}>
                  {isMobile && hasActiveFilters && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', width: '100%', paddingBottom: 4 }}>
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={resetFilters}
                        style={{ fontSize: 11, padding: '3px 8px' }}
                      >
                        ↺ Reset Semua Filter ({activeFilterCount})
                      </button>
                    </div>
                  )}
                  <PeriodFilterPicker
                    label="📅 Periode"
                    placeholder="📅 Periode"
                    value={periodFilter}
                    onChange={setPeriodFilter}
                    counts={periodCounts}
                  />
                  <SearchableSelect
                    label="🏢 Customer"
                    placeholder="🏢 Customer"
                    value={customerFilter}
                    onChange={setCustomerFilter}
                    options={customerOptions}
                  />
                  <SearchableSelect
                    label="🚜 Model"
                    placeholder="🚜 Model Unit"
                    value={unitFilter}
                    onChange={setUnitFilter}
                    options={unitOptions}
                  />
                  <SearchableSelect
                    label="🔢 SN"
                    placeholder="🔢 Serial Number"
                    value={snFilter}
                    onChange={setSnFilter}
                    options={snOptions}
                  />
                  <SearchableSelect
                    label="🔧 Job"
                    placeholder="🔧 Job / PS"
                    value={jobFilter}
                    onChange={setJobFilter}
                    options={jobOptions}
                  />
                  <SearchableSelect
                    label="📍 Lokasi"
                    placeholder="📍 Lokasi"
                    value={areaFilter}
                    onChange={setAreaFilter}
                    options={areaOptions}
                  />
                  <SearchableSelect
                    label="🚦 Readiness"
                    placeholder="🚦 Part Readiness"
                    value={readinessFilter}
                    onChange={setReadinessFilter}
                    options={readinessOptions}
                  />
                  <SearchableSelect
                    label="👨‍🔧 Mekanik"
                    placeholder="👨‍🔧 Mekanik"
                    value={mechanicFilter}
                    onChange={setMechanicFilter}
                    options={mechanicOptions}
                  />
                  {hasActiveFilters && !isMobile && (
                    <div className="filter-col filter-col-action">
                      <button className="btn small ghost" onClick={resetFilters} title="Reset semua filter">
                        ↺ Reset
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Active Filter Notification Banner */}
          {mechanicFilter.includes('unassigned') && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                background: 'rgba(239, 68, 68, 0.08)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: '8px',
                marginBottom: '14px',
                fontSize: '13px',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '18px' }}>⚠️</span>
                <div>
                  <span style={{ color: 'var(--danger)', fontWeight: 800 }}>
                    Filter Aktif: Belum Ditugaskan ke Mekanik
                  </span>
                  <span style={{ color: 'var(--muted)', fontSize: '12px', marginLeft: '6px' }}>
                    Menampilkan <strong>{plans.length} plan</strong> servis aktif yang belum memiliki penugasan teknisi.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  setMechanicFilter([])
                  setStatusFilter((prev) => prev.filter((s) => s !== 'active'))
                  const nextParams = new URLSearchParams(searchParams)
                  nextParams.delete('mechanic')
                  if (nextParams.get('status') === 'active') nextParams.delete('status')
                  setSearchParams(nextParams, { replace: true })
                }}
                style={{
                  color: 'var(--danger)',
                  borderColor: 'rgba(239, 68, 68, 0.4)',
                  fontWeight: 700,
                  fontSize: '12px',
                  padding: '4px 10px',
                }}
              >
                ✕ Hapus Filter (Tampilkan Semua)
              </button>
            </div>
          )}

          {mechanicFilter.length > 0 && !mechanicFilter.includes('unassigned') && !mechanicFilter.includes('all') && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                background: 'rgba(59, 130, 246, 0.08)',
                border: '1px solid rgba(59, 130, 246, 0.3)',
                borderRadius: '8px',
                marginBottom: '14px',
                fontSize: '13px',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '18px' }}>👨‍🔧</span>
                <div>
                  <span style={{ color: 'var(--accent)', fontWeight: 800 }}>
                    Filter Mekanik: {mechanicFilter.map((mId) => db.mechanics.find((m) => m.id === mId)?.name || mId).join(', ')}
                  </span>
                  <span style={{ color: 'var(--muted)', fontSize: '12px', marginLeft: '6px' }}>
                    Menampilkan <strong>{plans.length} plan</strong> servis yang ditugaskan.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  setMechanicFilter([])
                  setStatusFilter((prev) => prev.filter((s) => s !== 'active'))
                  const nextParams = new URLSearchParams(searchParams)
                  nextParams.delete('mechanic')
                  if (nextParams.get('status') === 'active') nextParams.delete('status')
                  setSearchParams(nextParams, { replace: true })
                }}
                style={{
                  color: 'var(--accent)',
                  borderColor: 'rgba(59, 130, 246, 0.4)',
                  fontWeight: 700,
                  fontSize: '12px',
                  padding: '4px 10px',
                }}
              >
                ✕ Hapus Filter (Tampilkan Semua)
              </button>
            </div>
          )}

          {/* Active Filter Notification Banner for Quarter / Year / Month / PlanIds (sembunyikan saat scheduledFilter aktif — sudah tercakup di banner Terjadwal) */}
                    {!scheduledFilter && (quarterFilter || yearFilter || monthFilter || planIdsFilter.length > 0) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                background: 'rgba(37, 99, 235, 0.08)',
                border: '1px solid rgba(37, 99, 235, 0.3)',
                borderRadius: '8px',
                marginBottom: '14px',
                fontSize: '13px',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '18px' }}>📊</span>
                <div>
                  <span style={{ color: 'var(--accent)', fontWeight: 800 }}>
                    Filter Aktif:{' '}
                    {quarterFilter
                      ? `Rekap Kuartal ${quarterFilter}${yearFilter ? ` (${yearFilter})` : ''}`
                      : monthFilter
                      ? `Bulan ${monthFilter}`
                      : yearFilter
                      ? `Tahun ${yearFilter}`
                      : 'Koleksi Plan Pilihan'}
                  </span>
                  <span style={{ color: 'var(--muted)', fontSize: '12px', marginLeft: '6px' }}>
                    Menampilkan <strong>{plans.length} plan</strong> servis.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  setQuarterFilter(null)
                  setYearFilter(null)
                  setMonthFilter(null)
                  setPlanIdsFilter([])
                  const nextParams = new URLSearchParams(searchParams)
                  nextParams.delete('quarter')
                  nextParams.delete('year')
                  nextParams.delete('month')
                  nextParams.delete('planIds')
                  setSearchParams(nextParams, { replace: true })
                }}
                style={{
                  color: 'var(--accent)',
                  borderColor: 'rgba(37, 99, 235, 0.4)',
                  fontWeight: 700,
                  fontSize: '12px',
                  padding: '4px 10px',
                }}
              >
                ✕ Hapus Filter (Tampilkan Semua)
              </button>
            </div>
          )}

          {/* Banner Filter Ketepatan Waktu (On-Time / Selesai Telat) */}
          {(statusFilter.includes('ontime') || statusFilter.includes('late')) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                background: statusFilter.includes('ontime') ? 'rgba(16, 185, 129, 0.08)' : 'rgba(239, 68, 68, 0.08)',
                border: `1px solid ${statusFilter.includes('ontime') ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                borderRadius: '8px',
                marginBottom: '14px',
                fontSize: '13px',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '18px' }}>{statusFilter.includes('ontime') ? '🟢' : '🔴'}</span>
                <div>
                  <span style={{ color: statusFilter.includes('ontime') ? 'var(--good)' : 'var(--danger)', fontWeight: 800 }}>
                    Filter Aktif: {statusFilter.includes('ontime') ? 'Pengerjaan Tepat Waktu (Toleransi 7 Hari)' : 'Pengerjaan Selesai Telat'}
                    {monthFilter ? ` · Bulan ${monthFilter}` : yearFilter ? ` · Tahun ${yearFilter}` : ''}
                  </span>
                  <span style={{ color: 'var(--muted)', fontSize: '12px', marginLeft: '6px' }}>
                    Menampilkan <strong>{plans.length} unit plan</strong> yang dikerjakan {statusFilter.includes('ontime') ? 'sesuai jadwal / toleransi' : 'melewati batas toleransi 7 hari'}.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  setStatusFilter((prev) => prev.filter((s) => s !== 'ontime' && s !== 'late'))
                  const nextParams = new URLSearchParams(searchParams)
                  nextParams.delete('status')
                  setSearchParams(nextParams, { replace: true })
                }}
                style={{
                  color: statusFilter.includes('ontime') ? 'var(--good)' : 'var(--danger)',
                  borderColor: statusFilter.includes('ontime') ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)',
                  fontWeight: 700,
                  fontSize: '12px',
                  padding: '4px 10px',
                }}
              >
                ✕ Hapus Filter Ketepatan
              </button>
            </div>
          )}

          {scheduledFilter && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                background: 'rgba(217, 119, 6, 0.08)',
                border: '1px solid rgba(217, 119, 6, 0.3)',
                borderRadius: '8px',
                marginBottom: '14px',
                fontSize: '13px',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '18px' }}>📅</span>
                <div>
                  <span style={{ color: 'var(--warn)', fontWeight: 800 }}>
                    Filter Aktif: Terjadwal{yearFilter ? ` · Tahun ${yearFilter}` : monthFilter ? ` · Bulan ${monthFilter}` : ''}
                  </span>
                  <span style={{ color: 'var(--muted)', fontSize: '12px', marginLeft: '6px' }}>
                    Menampilkan <strong>{plans.length} plan</strong> yang belum selesai dan belum jatuh tempo.
                  </span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  className="btn small ghost"
                                  onClick={() => {
                                    setScheduledFilter(false)
                                    const nextParams = new URLSearchParams(searchParams)
                                    nextParams.delete('scheduled')
                                    setSearchParams(nextParams, { replace: true })
                                  }}
                                  style={{
                                    color: 'var(--warn)',
                                    borderColor: 'rgba(217, 119, 6, 0.4)',
                                    fontWeight: 700,
                                    fontSize: '12px',
                                    padding: '4px 10px',
                                  }}
                                >
                                  ✕ Hapus Filter (Tampilkan Semua)
                                </button>
                              </div>
                            )}

                            {/* VIEW 1: 3-TIER HIERARCHY BY AREA / RUTE (ZONA -> PT CUSTOMER -> UNIT SERVICE PLANS) */}
          {viewMode === 'area' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '12px', width: '100%', boxSizing: 'border-box' }}>
              {isMobile && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '2px 4px', width: '100%', boxSizing: 'border-box' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--muted)' }}>
                    📍 {displayedHierarchy.length} Zona Wilayah
                  </span>
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={handleExpandAll}
                      style={{ fontSize: '11px', padding: '2px 8px', height: '26px' }}
                    >
                      📂 Buka
                    </button>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={handleCollapseAll}
                      style={{ fontSize: '11px', padding: '2px 8px', height: '26px' }}
                    >
                      📁 Tutup
                    </button>
                  </div>
                </div>
              )}

              {displayedHierarchy.length === 0 && (
                <div
                  style={{
                    padding: '32px 20px',
                    textAlign: 'center',
                    background: 'var(--panel)',
                    border: '1px dashed var(--border)',
                    borderRadius: '8px',
                    color: 'var(--muted)',
                    fontSize: '13px',
                  }}
                >
                  Tidak ada unit rencana servis yang cocok dengan filter yang dipilih.
                </div>
              )}

              {displayedHierarchy.map((zg) => {
                const isZoneExpanded = expandedZoneNames.has(zg.zoneName)

                return (
                  <div
                    key={zg.zoneName}
                    id={`zone-card-${encodeURIComponent(zg.zoneName)}`}
                    style={{
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      borderRadius: '8px',
                      overflow: 'hidden',
                      boxShadow: 'var(--shadow-xs)',
                      transition: 'all 0.25s ease',
                      width: '100%',
                      boxSizing: 'border-box',
                    }}
                  >
                    {/* LEVEL 1: ZONA HEADER BANNER (CLICKABLE ACCORDION) */}
                    <div
                      onClick={() => toggleZoneExpand(zg.zoneName)}
                      style={{
                        padding: '8px 12px',
                        background: 'var(--panel-2)',
                        borderBottom: isZoneExpanded ? '1px solid var(--border)' : 'none',
                        borderRadius: isZoneExpanded ? '7px 7px 0 0' : '7px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                        cursor: 'pointer',
                        userSelect: 'none',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '10px', color: 'var(--accent)', fontWeight: 800, width: '12px', textAlign: 'center' }}>
                          {isZoneExpanded ? '▼' : '▶'}
                        </span>
                        <span style={{ fontSize: '16px' }}>📍</span>
                        <span style={{ fontWeight: 800, fontSize: '14px', color: 'var(--text)' }}>
                                                  {cleanZoneName(zg.zoneName) || zg.zoneName}
                                                </span>
                        <span style={{ fontSize: '11.5px', color: 'var(--muted)' }}>•</span>
                        <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--accent)' }}>
                          {zg.totalZonePlans} Job ({zg.customers.length} Customers)
                        </span>

                        {/* Breakdown info: Overdue, -7 hari, -30 Hari, Bulan Depan+, Selesai, Part Ready */}
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                          {zg.overdueCount > 0 && (
                            <span style={{ fontSize: '10.5px', color: 'var(--danger)', fontWeight: 700, background: 'var(--danger-soft)', padding: '1.5px 6px', borderRadius: '4px', border: '1px solid var(--danger-border)' }}>
                              🚨 Overdue: {zg.overdueCount}
                            </span>
                          )}
                          {zg.h7Count > 0 && (
                            <span style={{ fontSize: '10.5px', color: 'var(--warn)', fontWeight: 600, background: 'var(--warn-soft)', padding: '1.5px 6px', borderRadius: '4px', border: '1px solid var(--warn-border)' }}>
                              🕒  -7 hari : {zg.h7Count}
                            </span>
                          )}
                          {zg.h30Count > 0 && (
                            <span style={{ fontSize: '10.5px', color: 'var(--accent)', fontWeight: 600, background: 'var(--accent-soft)', padding: '1.5px 6px', borderRadius: '4px', border: '1px solid var(--accent-border)' }}>
                              📆 -30 Hari : {zg.h30Count}
                            </span>
                          )}
                          {zg.laterCount > 0 && (
                            <span style={{ fontSize: '10.5px', color: 'var(--muted)', fontWeight: 500, background: 'var(--panel)', padding: '1.5px 6px', borderRadius: '4px', border: '1px solid var(--border)' }}>
                              📆 Bulan Depan+ : {zg.laterCount}
                            </span>
                          )}
                          {zg.doneCount > 0 && (
                            <span style={{ fontSize: '10.5px', color: 'var(--good)', fontWeight: 600, background: 'var(--good-soft)', padding: '1.5px 6px', borderRadius: '4px', border: '1px solid var(--good-border)' }}>
                              ✓ Selesai: {zg.doneCount}
                            </span>
                          )}
                          <span style={{ fontSize: '10.5px', color: 'var(--good)', background: 'var(--panel)', padding: '1.5px 6px', borderRadius: '4px', border: '1px solid var(--border)' }}>
                            📦 {zg.readyPartsCount} Part Ready
                          </span>
                        </div>
                      </div>

                      {/* Quick Zone-Level Actions: Batch Mechanic Dispatch */}
                      {canEdit && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                          <MechanicMultiSelectDropdown
                            selectedIds={allActiveMechs.filter((m) => zg.allZonePlans.every((p) => getPlanMechanicIds(p).includes(m.id))).map((m) => m.id)}
                            partialIds={allActiveMechs.filter((m) => zg.allZonePlans.some((p) => getPlanMechanicIds(p).includes(m.id))).map((m) => m.id)}
                            mechanics={allActiveMechs}
                            onToggle={(mId) => handleBatchZoneMechanic(zg.allZonePlans, mId)}
                            placeholder="Mekanik"
                            labelPrefix="Zona:"
                            align="right"
                            compact
                          />
                        </div>
                      )}
                    </div>

                    {/* LEVEL 2: LIST CUSTOMER / PT DALAM ZONA INI */}
                    {isZoneExpanded && (
                      <div style={{ padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {zg.customers.map((cg) => {
                        const custKey = `${zg.zoneName}__${cg.customerName}`
                        const isExpanded = expandedCustKeys.has(custKey)
                        const totalCustomerUnits = cg.plans.length
                        const overdueUnits = cg.plans.filter((p) => p.status !== 'done' && (effDate(db, p, today) < today || diffDays(today, effDate(db, p, today)) < 0)).length
                        const h7Units = cg.plans.filter((p) => {
                          if (p.status === 'done') return false
                          const diff = diffDays(today, effDate(db, p, today))
                          return diff >= 0 && diff <= 7
                        }).length
                        const h30Units = cg.plans.filter((p) => {
                          if (p.status === 'done') return false
                          const diff = diffDays(today, effDate(db, p, today))
                          return diff > 7 && diff <= 30
                        }).length
                        const laterUnits = cg.plans.filter((p) => {
                          if (p.status === 'done') return false
                          const diff = diffDays(today, effDate(db, p, today))
                          return diff > 30
                        }).length
                        const doneUnits = cg.plans.filter((p) => p.status === 'done').length

                        return (
                          <div
                            key={cg.customerName}
                            style={{
                              marginLeft: isMobile ? '4px' : '20px',
                              background: 'var(--panel)',
                              border: '1px solid var(--border)',
                              borderLeft: '3px solid var(--accent)',
                              borderRadius: '6px',
                              overflow: 'hidden',
                              transition: 'all 0.15s ease',
                              boxSizing: 'border-box',
                            }}
                          >
                            {/* PT / Customer Sub-Header (CLICKABLE TO EXPAND / COLLAPSE) */}
                            <div
                              onClick={() => toggleCustExpand(custKey)}
                              style={{
                                padding: isMobile ? '7px 8px' : '5px 10px',
                                background: isExpanded ? 'rgba(0, 0, 0, 0.04)' : 'transparent',
                                borderBottom: isExpanded ? '1px solid var(--border)' : 'none',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: isMobile ? 'wrap' : 'nowrap',
                                gap: isMobile ? '4px' : '8px',
                                cursor: 'pointer',
                                userSelect: 'none',
                                boxSizing: 'border-box',
                                width: '100%',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: isMobile ? 'wrap' : 'nowrap', whiteSpace: isMobile ? 'normal' : 'nowrap', minWidth: 0, flex: 1 }}>
                                <span style={{ fontSize: '9px', color: 'var(--muted)', userSelect: 'none', flexShrink: 0 }}>
                                  {isExpanded ? '▼' : '▶'}
                                </span>
                                {(() => {
                                  const cust = cg.customerId ? db.customers.find((c) => c.id === cg.customerId) : undefined
                                  const cCode = getCustomerCode(cg.customerName, cust?.code)
                                  const cTheme = getCustomerTheme(cg.customerName)
                                  return (
                                    <span
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        padding: '1px 5px',
                                        borderRadius: '4px',
                                        fontSize: '9.5px',
                                        fontWeight: 800,
                                        letterSpacing: '0.4px',
                                        background: cTheme.bgLight,
                                        color: cTheme.accent,
                                        border: `1px solid ${cTheme.borderLight}`,
                                        flexShrink: 0,
                                        lineHeight: 1.2,
                                      }}
                                    >
                                      {cCode}
                                    </span>
                                  )
                                })()}
                                <span style={{ fontWeight: 700, fontSize: '11px', color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: isMobile ? '160px' : 'none', flexShrink: 0, textTransform: 'uppercase' }}>
                                  {cg.customerName.toUpperCase()}
                                </span>
                                <div style={{ fontSize: '9.5px', color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', whiteSpace: isMobile ? 'normal' : 'nowrap', flexShrink: 0 }}>
                                  <span>(Total: <strong>{totalCustomerUnits} Job</strong></span>
                                  {overdueUnits > 0 && (
                                    <>
                                      <span>•</span>
                                      <span style={{ color: 'var(--danger)', fontWeight: 700 }}>🚨 Overdue: {overdueUnits}</span>
                                    </>
                                  )}
                                  {h7Units > 0 && (
                                    <>
                                      <span>•</span>
                                      <span style={{ color: 'var(--warn)', fontWeight: 600 }}>🕒 -7 hari: {h7Units}</span>
                                    </>
                                  )}
                                  {h30Units > 0 && (
                                    <>
                                      <span>•</span>
                                      <span style={{ color: 'var(--accent)', fontWeight: 600 }}>📆 -30 Hari: {h30Units}</span>
                                    </>
                                  )}
                                  {laterUnits > 0 && (
                                    <>
                                      <span>•</span>
                                      <span>📆 Bulan Depan+: {laterUnits}</span>
                                    </>
                                  )}
                                  {doneUnits > 0 && (
                                    <>
                                      <span>•</span>
                                      <span style={{ color: 'var(--good)' }}>✓ Selesai: {doneUnits}</span>
                                    </>
                                  )}
                                  <span>)</span>
                                </div>
                              </div>

                              {/* PT Level Quick Mechanic Multi-Select Dropdown & Expand Button */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', whiteSpace: 'nowrap', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                                {allActiveMechs.filter((m) => cg.plans.some((p) => getPlanMechanicIds(p).includes(m.id))).map((m) => {
                                  if (!canEdit) {
                                    return (
                                      <span
                                        key={m.id}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '3px',
                                          padding: '2px 6px',
                                          fontSize: '9.5px',
                                          fontWeight: 600,
                                          borderRadius: '4px',
                                          background: 'var(--accent)',
                                          color: '#fff',
                                          border: '1px solid var(--accent)',
                                          whiteSpace: 'nowrap',
                                        }}
                                      >
                                        👨‍🔧 {m.name}
                                      </span>
                                    )
                                  }
                                  return (
                                    <button
                                      key={m.id}
                                      type="button"
                                      className="mech-chip-btn"
                                      onClick={(e) => {
                                        e.preventDefault()
                                        e.stopPropagation()
                                        handleBatchCustomerMechanic(cg.plans, m.id)
                                      }}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '3px',
                                        padding: '2px 6px',
                                        fontSize: '9.5px',
                                        fontWeight: 600,
                                        borderRadius: '4px',
                                        background: 'var(--accent)',
                                        color: '#fff',
                                        border: '1px solid var(--accent)',
                                        whiteSpace: 'nowrap',
                                        cursor: 'pointer',
                                      }}
                                      title={`Klik nama ${m.name} untuk melepas dari PT ini`}
                                    >
                                      <span>👨‍🔧 {m.name}</span>
                                      <span style={{ fontSize: '9px', opacity: 0.8, marginLeft: '2px' }}>✕</span>
                                    </button>
                                  )
                                })}

                                {canEdit && (
                                  <MechanicMultiSelectDropdown
                                    selectedIds={allActiveMechs.filter((m) => cg.plans.every((p) => getPlanMechanicIds(p).includes(m.id))).map((m) => m.id)}
                                    partialIds={allActiveMechs.filter((m) => cg.plans.some((p) => getPlanMechanicIds(p).includes(m.id))).map((m) => m.id)}
                                    mechanics={allActiveMechs}
                                    onToggle={(mId) => handleBatchCustomerMechanic(cg.plans, mId)}
                                    placeholder="+ Mekanik"
                                    labelPrefix="PT:"
                                    align="right"
                                    compact
                                  />
                                )}
                              </div>
                            </div>

                            {/* LEVEL 3: UNIT SERVICE PLANS TABLE (COLLAPSIBLE DROPDOWN) */}
                            {isExpanded && (
                              isMobile ? (
                                <div style={{ padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 6, background: 'var(--panel-2)', width: '100%', boxSizing: 'border-box' }}>
                                  {(() => {
                                    const custKey = cg.customerId || cg.customerName
                                    const isCustPlansExpanded = !!expandedCustPlanIds[custKey]
                                    const displayPlans = (cg.plans.length > 25 && !isCustPlansExpanded) ? cg.plans.slice(0, 25) : cg.plans
                                    return (
                                      <>
                                        {displayPlans.map((p) => {
                                          const u = resolvePlanUnit(db, p)
                                          const rp = partBadge(p)
                                          const rs = richStatus(p, today, db)
                                          const planMechIds = getPlanMechanicIds(p)
                                          const mechs = mechanicNames(db, planMechIds)
                                          return (
                                            <div
                                              key={p.id}
                                              onClick={() => setModal(p)}
                                              style={{
                                                background: 'var(--panel)',
                                                border: '1px solid var(--border)',
                                                borderRadius: 6,
                                                padding: '8px 10px',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: 5,
                                                cursor: 'pointer',
                                                width: '100%',
                                                boxSizing: 'border-box',
                                              }}
                                            >
                                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flex: 1 }}>
                                                  <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: 11, flexShrink: 0 }}>🚜</span>
                                                  <strong style={{ fontSize: 12, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                    {cleanModel(u?.model ?? p.unitModel) || '—'}
                                                  </strong>
                                                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', flexShrink: 0 }}>
                                                    ({u?.serial ?? p.serial ?? '—'})
                                                  </span>
                                                </div>
                                                <Badge tone={jobTone(p.job)}>{p.job}</Badge>
                                              </div>

                                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 11, flexWrap: 'wrap' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                                  <span style={{ fontWeight: 700 }}>📅 {fmt(effDate(db, p, today))}</span>
                                                  {renderBasisBadge(p, u)}
                                                </div>
                                                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                                  <Badge tone={rs.tone} dot>{rs.label}</Badge>
                                                  <Badge tone={rp.tone as Tone} dot>{rp.label}</Badge>
                                                </div>
                                              </div>

                                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--muted)', paddingTop: 4, borderTop: '1px dashed var(--border)' }}>
                                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                                                  👨‍🔧 {mechs !== '—' ? mechs : 'Belum ditugaskan'}
                                                </span>
                                                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                                                  <button
                                                    type="button"
                                                    className="btn small"
                                                    onClick={() => setTrackingModalPlan(p)}
                                                    style={{ fontSize: 10, padding: '1px 6px' }}
                                                  >
                                                    ⚡ Progres
                                                  </button>
                                                  <button
                                                    type="button"
                                                    className="btn small ghost"
                                                    onClick={() => setModal(p)}
                                                    style={{ fontSize: 10, padding: '1px 6px' }}
                                                  >
                                                    ✏️ Edit
                                                  </button>
                                                </div>
                                              </div>
                                            </div>
                                          )
                                        })}
                                        {cg.plans.length > 25 && (
                                          <button
                                            type="button"
                                            className="btn small ghost"
                                            onClick={(e) => {
                                              e.stopPropagation()
                                              const k = cg.customerId || cg.customerName
                                              setExpandedCustPlanIds((prev) => ({ ...prev, [k]: !prev[k] }))
                                            }}
                                            style={{ fontSize: 11, padding: '4px 8px', alignSelf: 'center', marginTop: 4 }}
                                          >
                                            {expandedCustPlanIds[cg.customerId || cg.customerName]
                                              ? '▲ Batasi 25 plan'
                                              : `▼ Tampilkan semua (${cg.plans.length}) plan`}
                                          </button>
                                        )}
                                      </>
                                    )
                                  })()}
                                </div>
                              ) : (
                              <div className="table-wrap desktop-only" style={{ margin: 0, border: 'none', borderRadius: 0 }}>
                                <table className="data compact" style={{ margin: 0 }}>
                                  <thead>
                                    <tr>
                                      {canEdit && (
                                        <th style={{ width: 34, textAlign: 'center' }}>
                                          <input
                                            type="checkbox"
                                            checked={cg.plans.length > 0 && cg.plans.every((p) => selectedPlanIds.includes(p.id))}
                                            onChange={() => {
                                              const allCgSelected = cg.plans.every((p) => selectedPlanIds.includes(p.id))
                                              if (allCgSelected) {
                                                setSelectedPlanIds((prev) => prev.filter((id) => !cg.plans.some((p) => p.id === id)))
                                              } else {
                                                const newIds = cg.plans.map((p) => p.id)
                                                setSelectedPlanIds((prev) => Array.from(new Set([...prev, ...newIds])))
                                              }
                                            }}
                                            title="Pilih semua plan customer ini"
                                            style={{ cursor: 'pointer' }}
                                          />
                                        </th>
                                      )}
                                      <th style={{ minWidth: 150 }}>Model Unit & SN</th>
                                      <th style={{ width: 70 }}>Pekerjaan</th>
                                      <th style={{ minWidth: 130 }}>Plan Pengerjaan</th>
                                      <th style={{ width: 85 }}>Status</th>
                                      <th style={{ width: 90 }}>Part Readiness</th>
                                      <th style={{ minWidth: 180, whiteSpace: 'nowrap' }}>
                                        <span>👨‍🔧 Mekanik</span>
                                      </th>
                                      <th style={{ textAlign: 'center', width: 75 }}>Aksi</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(() => {
                                      const custKey = cg.customerId || cg.customerName
                                      const isCustPlansExpanded = !!expandedCustPlanIds[custKey]
                                      const displayPlans = (cg.plans.length > 25 && !isCustPlansExpanded) ? cg.plans.slice(0, 25) : cg.plans
                                      return displayPlans.map((p) => {
                                      const u = resolvePlanUnit(db, p)
                                      const rp = partBadge(p)
                                      const rs = richStatus(p, today, db)
                                      const planMechIds = getPlanMechanicIds(p)
                                      const exec = getExecutionForPlan(p.id)
                                      const hasDelays = exec?.delays && exec.delays.some((d) => !d.resolvedDate)

                                      return (
                                        <tr
                                          key={p.id}
                                          onClick={() => setModal(p)}
                                          style={{
                                            cursor: 'pointer',
                                            background: selectedPlanIds.includes(p.id) ? 'var(--accent-subtle, rgba(26, 115, 232, 0.08))' : undefined,
                                          }}
                                        >
                                          {canEdit && (
                                            <td style={{ width: 34, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                                              <input
                                                type="checkbox"
                                                checked={selectedPlanIds.includes(p.id)}
                                                onChange={() => toggleSelectPlan(p.id)}
                                                style={{ cursor: 'pointer' }}
                                              />
                                            </td>
                                          )}
                                          <td>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                              <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '11px' }}>└─ 🚜</span>
                                              <span style={{ fontWeight: 800, fontSize: '12px', color: 'var(--text)' }}>
                                                {cleanModel(u?.model ?? p.unitModel) || '—'}
                                              </span>
                                              <span className="mono" style={{ fontSize: '10px', color: 'var(--muted)' }}>
                                                ({u?.serial ?? p.serial ?? '—'})
                                              </span>
                                            </div>
                                          </td>
                                          <td className="nowrap">
                                            <span style={{ fontWeight: 700, fontSize: '11.5px' }}>{fmt(effDate(db, p, today))}</span>
                                            {renderBasisBadge(p, u)}
                                          </td>
                                          <td><Badge tone={rs.tone} dot>{rs.label}</Badge></td>
                                          <td><Badge tone={rp.tone as Tone} dot>{rp.label}</Badge></td>

                                          {/* INLINE MANUAL MECHANIC MULTI-SELECT (SEJAJAR / TIDAK KE BAWAH) */}
                                          <td onClick={(e) => e.stopPropagation()} style={{ verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                                              {planMechIds.length > 0 ? (
                                                !canEdit ? (
                                                  planMechIds.map((mId) => {
                                                    const m = db.mechanics.find((x) => x.id === mId)
                                                    if (!m) return null
                                                    return (
                                                      <span
                                                        key={mId}
                                                        style={{
                                                          display: 'inline-flex',
                                                          alignItems: 'center',
                                                          gap: '4px',
                                                          padding: '2px 7px',
                                                          fontSize: '11px',
                                                          fontWeight: 500,
                                                          borderRadius: '4px',
                                                          background: 'var(--accent)',
                                                          color: '#fff',
                                                          border: '1px solid var(--accent)',
                                                          whiteSpace: 'nowrap',
                                                        }}
                                                      >
                                                        {m.name}
                                                      </span>
                                                    )
                                                  })
                                                ) : (
                                                  <>
                                                    {planMechIds.map((mId) => {
                                                      const m = db.mechanics.find((x) => x.id === mId)
                                                      if (!m) return null
                                                      return (
                                                        <button
                                                          key={mId}
                                                          type="button"
                                                          className="mech-chip-btn"
                                                          onClick={(e) => {
                                                            e.preventDefault()
                                                            e.stopPropagation()
                                                            handleTogglePlanMechanic(p, mId)
                                                          }}
                                                          style={{
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            gap: '4px',
                                                            padding: '2px 7px',
                                                            fontSize: '11px',
                                                            fontWeight: 500,
                                                            borderRadius: '4px',
                                                            background: 'var(--accent)',
                                                            color: '#fff',
                                                            border: '1px solid var(--accent)',
                                                            whiteSpace: 'nowrap',
                                                            cursor: 'pointer',
                                                          }}
                                                          title={`Klik nama ${m.name} untuk menghapus penugasan`}
                                                        >
                                                          <span>{m.name}</span>
                                                          <span style={{ fontSize: '10px', opacity: 0.8, marginLeft: '2px' }}>✕</span>
                                                        </button>
                                                      )
                                                    })}
                                                    <MechanicMultiSelectDropdown
                                                      selectedIds={planMechIds}
                                                      mechanics={allActiveMechs}
                                                      onToggle={(mId) => handleTogglePlanMechanic(p, mId)}
                                                      placeholder="+"
                                                      triggerLabel="+"
                                                      align="left"
                                                      compact
                                                    />
                                                  </>
                                                )
                                              ) : canEdit ? (
                                                <MechanicMultiSelectDropdown
                                                  selectedIds={planMechIds}
                                                  mechanics={allActiveMechs}
                                                  onToggle={(mId) => handleTogglePlanMechanic(p, mId)}
                                                  placeholder="+ Mekanik"
                                                  align="left"
                                                  compact
                                                />
                                              ) : (
                                                <span style={{ color: 'var(--muted)', fontSize: '11px' }}>—</span>
                                              )}
                                            </div>
                                          </td>
                                           <td onClick={(e) => e.stopPropagation()} style={{ textAlign: 'center' }}>
                                             <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
                                               <button
                                                 type="button"
                                                 className="btn small"
                                                 onClick={() => setTrackingModalPlan(p)}
                                                 style={{ fontSize: '10px', padding: '1px 5px', fontWeight: 500 }}
                                                 title="Progres Pengerjaan"
                                               >
                                                 ⚡ Progres
                                               </button>
                                               <button
                                                 type="button"
                                                 className="btn small ghost"
                                                 onClick={() => setModal(p)}
                                                 style={{ fontSize: '10px', padding: '1px 5px' }}
                                                 title="Edit Plan"
                                               >
                                                 ✏️
                                               </button>
                                             </div>
                                           </td>
                                          </tr>
                                        )
                                      })
                                    })()}
                                  </tbody>
                                </table>
                                {cg.plans.length > 25 && (
                                  <div
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      padding: '6px 14px',
                                      background: 'var(--panel-2)',
                                      borderTop: '1px solid var(--border)',
                                      fontSize: '11.5px',
                                    }}
                                  >
                                    <span style={{ color: 'var(--muted)' }}>
                                      {expandedCustPlanIds[cg.customerId || cg.customerName]
                                        ? `Menampilkan seluruh ${cg.plans.length} plan untuk customer ini`
                                        : `Menampilkan 25 dari ${cg.plans.length} plan`}
                                    </span>
                                    <button
                                      type="button"
                                      className="btn small ghost"
                                      onClick={() => {
                                        const k = cg.customerId || cg.customerName
                                        setExpandedCustPlanIds((prev) => ({ ...prev, [k]: !prev[k] }))
                                      }}
                                      style={{ fontSize: '11px', padding: '2px 8px' }}
                                    >
                                      {expandedCustPlanIds[cg.customerId || cg.customerName] ? '▲ Batasi 25 plan' : `▼ Tampilkan semua (${cg.plans.length}) plan`}
                                    </button>
                                  </div>
                                )}
                              </div>
                              )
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
          )}

            {/* VIEW 3: CALENDAR */}
            {viewMode === 'calendar' && (
              <div style={{ marginTop: '0px' }}>
                <CalendarView plans={plans} />
              </div>
            )}

            {/* VIEW 4: TIMEFRAME */}
            {viewMode === 'timeframe' && (
              <div style={{ marginTop: '0px' }}>
                <TimeframeView plans={plans} />
              </div>
            )}


                        {/* VIEW 2: FLAT TIMELINE TABLE */}
                        {viewMode === 'timeline' && !isMobile && (
              <div className="table-card desktop-only">
                <div className="table-wrap" style={{ overflowX: 'auto', width: '100%' }}>
                  <table className="data compact table-timeline" style={{ width: '100%', minWidth: '820px' }}>
                    <thead>
                      <tr>
                        {canEdit && (
                          <th style={{ width: 34, textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={isAllSelected}
                              onChange={toggleSelectAll}
                              title={isAllSelected ? "Batal pilih semua" : "Pilih semua plan"}
                              style={{ cursor: 'pointer' }}
                            />
                          </th>
                        )}
                        <th
                          style={{ width: 95, cursor: 'pointer', userSelect: 'none' }}
                          onClick={() => handleHeaderSort('date')}
                          title="Klik untuk sortir Periode: Terlama (▲) ➔ Terbaru (▼) ➔ Default"
                        >
                          Periode{sortArrow('date')}
                        </th>
                        <th style={{ minWidth: 160, maxWidth: 220, cursor: 'pointer', userSelect: 'none' }} onClick={() => handleHeaderSort('customer')}>Customer{sortArrow('customer')}</th>
                        <th style={{ width: 65, cursor: 'pointer', userSelect: 'none' }} onClick={() => handleHeaderSort('job')}>Pekerjaan{sortArrow('job')}</th>
                        <th style={{ minWidth: 130, maxWidth: 165, cursor: 'pointer', userSelect: 'none' }} onClick={() => handleHeaderSort('model')}>Model & SN{sortArrow('model')}</th>
                        <th style={{ width: 85, cursor: 'pointer', userSelect: 'none' }} onClick={() => handleHeaderSort('location')}>Lokasi{sortArrow('location')}</th>
                        <th style={{ minWidth: 105, maxWidth: 135, cursor: 'pointer', userSelect: 'none' }} onClick={() => handleHeaderSort('mechanic')}>Mekanik{sortArrow('mechanic')}</th>
                        <th style={{ width: 75, cursor: 'pointer', userSelect: 'none' }} onClick={() => handleHeaderSort('status')}>Status{sortArrow('status')}</th>
                        <th style={{ width: 80, cursor: 'pointer', userSelect: 'none' }} onClick={() => handleHeaderSort('partready')}>Part Ready{sortArrow('partready')}</th>
                        <th style={{ width: 80, textAlign: 'center' }}>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedPlans.map((p) => {
                        const u = resolvePlanUnit(db, p)
                        const cust = resolvePlanCustomer(db, p)
                        const rp = partBadge(p)
                        const rs = richStatus(p, today, db)
                        const exec = getExecutionForPlan(p.id)
                        const hasDelays = exec?.delays && exec.delays.some((d) => !d.resolvedDate)
                        const z = getAreaZoneOfPlan(db, p)
                        const unitModel = cleanModel(u?.model ?? p.unitModel) || '—'
                        const unitSerial = u?.serial ?? p.serial

                        return (
                          <tr
                            key={p.id}
                            onClick={() => setModal(p)}
                            style={{
                              cursor: 'pointer',
                              background: selectedPlanIds.includes(p.id) ? 'var(--accent-subtle, rgba(26, 115, 232, 0.08))' : undefined,
                            }}
                          >
                            {canEdit && (
                              <td style={{ width: 34, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={selectedPlanIds.includes(p.id)}
                                  onChange={() => toggleSelectPlan(p.id)}
                                  style={{ cursor: 'pointer' }}
                                />
                              </td>
                            )}
                            <td className="nowrap">
                                                          {(() => {
                                                            const dStr = effDate(db, p, today)
                                                            const isEndWarrantyAlert = endWarrantyByUnitId.has(u?.id ?? '') && p.status !== 'done'
                                                            const isPostWarranty = !isEndWarrantyAlert && u?.warrantyEndDate && p.status !== 'done' && dStr > u.warrantyEndDate
                                                            const postWarrantyDays = isPostWarranty ? Math.round((new Date(dStr).getTime() - new Date(u.warrantyEndDate).getTime()) / 86400000) : 0
                                                            let fullDateHint = dStr
                                                            if (dStr && dStr.includes('-')) {
                                                              const [y, m, d] = dStr.split('-').map(Number)
                                                              if (y && m && d) {
                                                                fullDateHint = `${d} ${MONTHS[m - 1] || m} ${y}`
                                                              }
                                                            }
                                                            return (
                                                              <span
                                                                style={{
                                                                  fontWeight: isEndWarrantyAlert ? 750 : 450,
                                                                  fontSize: '11.5px',
                                                                  color: isEndWarrantyAlert ? '#be185d' : undefined,
                                                                }}
                                                                title={isEndWarrantyAlert
                                                                  ? `End Warranty: masa garansi berakhir ${fmt(endWarrantyByUnitId.get(u?.id ?? ''))}. Jadwal servis: ${fullDateHint}.`
                                                                  : `Periode Servis: ${fullDateHint} (Format: DD/MM/YYYY)`}
                                                              >
                                                                {fmt(dStr)}{isEndWarrantyAlert && ' ⚠️'}{isPostWarranty && ' 🛡️⚠️'}
                                                              </span>
                                                            )
                                                          })()}
                                                          {checkWarrantyWindow(u, p).isExceeded && p.status !== 'done' && !endWarrantyByUnitId.has(u?.id ?? '') && (
                                                            <span
                                                              style={{ marginLeft: 4, fontSize: '11px', cursor: 'help' }}
                                                              title={`Perhatian Garansi: Tanggal rencana servis melewati 1 tahun sejak serah terima unit (${fmt(u?.deliveryDate)})`}
                                                            >
                                                              ⚠️
                                                            </span>
                                                          )}
                                                          {renderBasisBadge(p, u)}
                                                        </td>
                            <td>
                              {(() => {
                                const uCust = u?.customerId ? customerName(db, u.customerId) : ''
                                const validUCust = uCust && uCust !== '?' && uCust !== '—' ? uCust : undefined
                                const rawCust = cust?.name || validUCust || p.customerName || '—'
                                const cName = rawCust === '—' || rawCust === '?' ? rawCust : rawCust.toUpperCase()
                                const code = getCustomerCode(cName, cust?.code)
                                const cTheme = getCustomerTheme(cName)
                                return (
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '6px',
                                      maxWidth: '210px',
                                      minWidth: 0,
                                    }}
                                    title={cName}
                                  >
                                    <span
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        padding: '1.5px 5px',
                                        borderRadius: '4px',
                                        fontSize: '10px',
                                        fontWeight: 800,
                                        letterSpacing: '0.4px',
                                        background: cTheme.bgLight,
                                        color: cTheme.accent,
                                        border: `1px solid ${cTheme.borderLight}`,
                                        flexShrink: 0,
                                        lineHeight: 1.2,
                                        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                                      }}
                                    >
                                      {code}
                                    </span>
                                    <span
                                      style={{
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                        fontWeight: 500,
                                        fontSize: '11.5px',
                                        color: 'var(--text)',
                                        minWidth: 0,
                                        flex: 1,
                                        textTransform: 'uppercase',
                                      }}
                                    >
                                      {cName}
                                    </span>
                                    {(p.branch || u?.branch) && (
                                      <span
                                        style={{
                                          fontSize: '10px',
                                          fontWeight: 800,
                                          padding: '1px 5px',
                                          borderRadius: '4px',
                                          background: 'rgba(37, 99, 235, 0.12)',
                                          color: 'var(--accent)',
                                          fontFamily: 'var(--font-mono)',
                                          marginLeft: '4px',
                                          flexShrink: 0,
                                        }}
                                        title={`Cabang ${(p.branch || u?.branch)?.toUpperCase()}`}
                                      >
                                        {(p.branch || u?.branch)?.toUpperCase()}
                                      </span>
                                    )}
                                  </div>
                                )
                              })()}
                            </td>
                            <td><Badge tone={jobTone(p.job)}>{p.job}</Badge></td>
                            <td className="nowrap">
                              <span style={{ fontWeight: 450, fontSize: '11.5px' }}>{unitModel}</span>
                              {unitSerial && (
                                <>
                                  <span style={{ color: 'var(--muted)', margin: '0 3px', fontWeight: 400 }}>|</span>
                                  <span className="mono" style={{ fontSize: '11px', color: 'var(--text-soft)', fontWeight: 400 }}>
                                    {unitSerial}
                                  </span>
                                </>
                              )}
                            </td>
                            <td className="nowrap">
                              <span style={{ fontWeight: 450, fontSize: '11px', color: 'var(--accent)' }}>📍 {cleanZoneName(z) || z}</span>
                            </td>
                            <td>
                              <div
                                style={{ maxWidth: '130px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '11px', fontWeight: 400 }}
                                title={mechanicNames(db, getPlanMechanicIds(p))}
                              >
                                {mechanicNames(db, getPlanMechanicIds(p))}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start' }}>
                                <Badge tone={rs.tone} dot>{rs.label}</Badge>
                                {(() => {
                                  const ots = getPlanOnTimeStatus(p, db)
                                  if (!ots) return null
                                  return (
                                    <span
                                      style={{
                                        fontSize: '9.5px',
                                        fontWeight: 700,
                                        padding: '1px 5px',
                                        borderRadius: '3px',
                                        background: ots.isOnTime ? 'rgba(34, 197, 94, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                                        color: ots.isOnTime ? 'var(--good)' : 'var(--danger)',
                                        border: `1px solid ${ots.isOnTime ? 'rgba(34, 197, 94, 0.25)' : 'rgba(239, 68, 68, 0.25)'}`,
                                        whiteSpace: 'nowrap',
                                        cursor: 'help',
                                      }}
                                      title={ots.title}
                                    >
                                      {ots.isOnTime ? '🟢 ' : '🔴 '}{ots.label}
                                    </span>
                                  )
                                })()}
                              </div>
                            </td>
                            <td><Badge tone={rp.tone as Tone} dot>{rp.label}</Badge></td>
                            <td style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                              <div style={{ display: 'flex', gap: '4px', justifyContent: 'center', alignItems: 'center' }}>
                                <button
                                  type="button"
                                  className="btn small"
                                  onClick={() => setTrackingModalPlan(p)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '2px 6px',
                                    fontSize: '10px',
                                    fontWeight: 500,
                                    borderRadius: '4px',
                                  }}
                                  title="Buka pelacakan progres pengerjaan, delay kendala & dokumentasi"
                                >
                                  <span>⚡ Progres</span>
                                  {hasDelays && (
                                    <span style={{ color: 'var(--danger)' }} title="Ada delay aktif">⚠️</span>
                                  )}
                                </button>
                                {canEdit && (
                                  <button
                                    type="button"
                                    className="btn small ghost"
                                    onClick={() => setModal(p)}
                                    style={{ fontSize: '10px', padding: '1px 5px' }}
                                    title="Edit Plan"
                                  >
                                    ✏️
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                      {plans.length === 0 && (
                        <tr><td colSpan={canEdit ? 10 : 9}><div className="empty">Tidak ada plan sesuai filter.</div></td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  page={page}
                  pageSize={pageSize}
                  totalCount={plans.length}
                  itemLabel="plan"
                  pageSizeOptions={[25, 50, 100, 'all']}
                  onPageChange={setPage}
                  onPageSizeChange={(s) => {
                    setPageSize(s)
                    setPage(1)
                  }}
                />
              </div>
            )}

          {/* MOBILE MONITORING CARDS (< 768px): Mode Monitoring Ringan & Bersih */}
          {viewMode === 'timeline' && isMobile && (
            <div className="mobile-only" style={{ marginTop: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--muted)' }}>
                  📋 {plans.length} Plan Servis
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Limit:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      const val = e.target.value === 'all' ? 'all' : Number(e.target.value)
                      setPageSize(val)
                      setPage(1)
                    }}
                    className="select small"
                    style={{ fontSize: '11px', padding: '1px 6px', height: '24px' }}
                  >
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                    <option value="all">Semua</option>
                  </select>
                </div>
              </div>

              {plans.length === 0 ? (
                <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--muted)', background: 'var(--panel)', borderRadius: '8px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '24px', marginBottom: '8px' }}>🔍</div>
                  <div style={{ fontWeight: 600, fontSize: '13px' }}>Tidak ada plan yang cocok dengan filter</div>
                </div>
              ) : (
                paginatedPlans.map((p) => {
                  const u = resolvePlanUnit(db, p)
                  const cust = resolvePlanCustomer(db, p)
                  const uCust = u?.customerId ? customerName(db, u.customerId) : ''
                  const validUCust = uCust && uCust !== '?' && uCust !== '—' ? uCust : undefined
                  const rawCust = cust?.name || validUCust || p.customerName || '—'
                  const cName = rawCust === '—' || rawCust === '?' ? rawCust : rawCust.toUpperCase()
                  const code = getCustomerCode(cName, cust?.code)
                  const cTheme = getCustomerTheme(cName)
                  const z = getAreaZoneOfPlan(db, p)
                  const planDate = effDate(db, p, today)
                  const rs = richStatus(p, today, db)
                  const rp = partBadge(p)
                  const planMechIds = getPlanMechanicIds(p)
                  const mechs = mechanicNames(db, planMechIds)
                  const targetLoc = cust?.location || u?.location || p.location || cName
                  const mechOrigin = getTechnicianOrigin(planMechIds.length > 0 ? planMechIds[0] : mechs)
                  const mapsUrl = buildGoogleMapsRouteUrl({
                    origin: mechOrigin.address,
                    destination: targetLoc !== '—' ? targetLoc : 'Palembang',
                  })

                  return (
                    <div
                      key={p.id}
                      className="mobile-plan-card"
                      onClick={() => setQuickViewPlan(p)}
                      style={{ cursor: 'pointer' }}
                    >
                      <div className="mobile-card-top">
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="mobile-card-title" style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            <span>🚜 {cleanModel(u?.model ?? p.unitModel) || '—'}</span>
                            <span style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 500 }}>
                              ({u?.serial ?? p.serial ?? '—'})
                            </span>
                          </div>
                          <div className="mobile-card-sub" style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                            <span
                              style={{
                                padding: '1px 5px',
                                borderRadius: '3px',
                                fontSize: '9.5px',
                                fontWeight: 800,
                                letterSpacing: '0.4px',
                                background: cTheme.bgLight,
                                color: cTheme.accent,
                                border: `1px solid ${cTheme.borderLight}`,
                              }}
                            >
                              {code}
                            </span>
                            <span style={{ fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {cName}
                            </span>
                          </div>
                        </div>
                        <Badge tone={jobTone(p.job)}>{p.job}</Badge>
                      </div>

                      <div className="mobile-card-row">
                        <div className="mobile-card-meta">
                          <span>📅 {fmt(planDate)}</span>
                          <span>•</span>
                          <span>📍 {cleanZoneName(z || targetLoc) || z || targetLoc}</span>
                        </div>
                        {targetLoc && targetLoc !== '—' && (
                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mobile-maps-btn"
                            onClick={(e) => e.stopPropagation()}
                            title="Buka rute Google Maps"
                          >
                            🗺️ Maps
                          </a>
                        )}
                      </div>

                      <div className="mobile-card-row" style={{ paddingTop: '6px', borderTop: '1px dashed var(--border)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <Badge tone={rs.tone} dot>{rs.label}</Badge>
                          <Badge tone={rp.tone as Tone} dot>{rp.label}</Badge>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span>👨‍🔧</span>
                          <span style={{ fontWeight: mechs !== '—' ? 600 : 400, color: mechs !== '—' ? 'var(--text)' : 'var(--muted)' }}>
                            {mechs !== '—' ? mechs : 'Belum ditugaskan'}
                          </span>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
              <PaginationBar
                page={page}
                pageSize={pageSize}
                totalCount={plans.length}
                itemLabel="plan"
                pageSizeOptions={[25, 50, 100, 'all']}
                onPageChange={setPage}
                onPageSizeChange={(s) => {
                  setPageSize(s)
                  setPage(1)
                }}
              />
            </div>
          )}

        </div>
      </div>

      {/* Floating Batch Action Bar (Middle Aligned & Close Icon di Kanan Atas) */}
      {canEdit && selectedPlanIds.length > 0 && (
        <div
          ref={batchBarRef}
          className={`floating-batch-bar ${isBatchDragging ? 'is-dragging' : ''}`}
          style={getBatchBarStyle()}
        >
          {/* Tombol Batal: Icon Silang (✕) pada Kanan Atas Modal / Pop Up */}
          <button
            type="button"
            className="batch-close-icon-btn"
            onClick={() => setSelectedPlanIds([])}
            title="Batal pilihan & tutup (Esc)"
            aria-label="Batal pilihan"
          >
            ✕
          </button>

          {/* Baris Atas (Middle Aligned): Drag Handle, Docking & Badge Jumlah Plan */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', width: '100%', paddingRight: '22px' }}>
            {/* Drag Handle: Tahan & Geser untuk memindahkan posisi */}
            <div
              className="batch-drag-handle"
              onPointerDown={handleBatchPointerDown}
              onPointerMove={handleBatchPointerMove}
              onPointerUp={handleBatchPointerUp}
              onPointerCancel={handleBatchPointerUp}
              title="Tahan & geser untuk memindahkan posisi"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="9" cy="5" r="2.2" />
                <circle cx="9" cy="12" r="2.2" />
                <circle cx="9" cy="19" r="2.2" />
                <circle cx="15" cy="5" r="2.2" />
                <circle cx="15" cy="12" r="2.2" />
                <circle cx="15" cy="19" r="2.2" />
              </svg>
            </div>

            {/* Tombol Docking Cepat: Pindah ke Atas / Tengah / Bawah */}
            <div style={{ display: 'inline-flex', gap: '3px', alignItems: 'center' }}>
              {batchDock !== 'top' && (
                <button
                  type="button"
                  className="batch-dock-btn"
                  onClick={dockBatchToTop}
                  title="Pindahkan ke atas layar"
                >
                  ⬆️
                </button>
              )}
              {batchDock !== 'middle' && (
                <button
                  type="button"
                  className="batch-dock-btn"
                  onClick={dockBatchToMiddle}
                  title="Posisikan di tengah layar (Middle Align)"
                >
                  ↕️
                </button>
              )}
              {batchDock !== 'bottom' && (
                <button
                  type="button"
                  className="batch-dock-btn"
                  onClick={dockBatchToBottom}
                  title="Pindahkan ke bawah layar (atas navigasi bar)"
                >
                  ⬇️
                </button>
              )}
              {batchDock === 'custom' && (
                <button
                  type="button"
                  className="batch-dock-btn"
                  onClick={dockBatchToMiddle}
                  title="Kembalikan posisi ke tengah (Reset)"
                  style={{ fontSize: '13px' }}
                >
                  ↺
                </button>
              )}
            </div>

            <span className="batch-count-badge">⚡ {selectedPlanIds.length} Plan Dipilih</span>
          </div>

          {/* Baris Tombol Aksi: Middle Aligned (Tanpa Tombol Batal Teks Karena Sudah Diganti Icon Kanan Atas) */}
          <div className="batch-actions">
            <button
              className="btn small"
              onClick={() => {
                setBatchMechanicIds([])
                setConfirmBatchMechanics(false)
                setMechanicSearchQuery('')
                setBatchModal('mechanics')
              }}
            >
              👨‍🔧 Mekanik
            </button>
            <button
              className="btn small"
              onClick={() => {
                setConfirmBatchReference(false)
                setBatchModal('reference')
              }}
            >
              ⚙️ Basis Service
            </button>
            <button
              className="btn small"
              onClick={() => {
                setTargetReadinessToConfirm(null)
                setBatchModal('readiness')
              }}
            >
              📦 Set Part Readiness
            </button>
            <button
              className="btn small"
              onClick={() => {
                setTargetStatusToConfirm(null)
                setBatchModal('status')
              }}
            >
              🎯 Set Status
            </button>
            <button className="btn small danger" onClick={batchDelete}>🗑️ Hapus</button>
          </div>
        </div>
      )}

      {/* Modal: Batch Assign Mechanics */}
      {batchModal === 'mechanics' && (
        <Modal
          title={`👨‍🔧 Tugaskan Mekanik (${selectedPlanIds.length} Plan)`}
          onClose={() => {
            setBatchModal(null)
            setConfirmBatchMechanics(false)
            setMechanicSearchQuery('')
          }}
          width={580}
          footer={
            !confirmBatchMechanics ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                  <strong>{batchMechanicIds.length}</strong> mekanik dipilih
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    className="btn ghost"
                    onClick={() => {
                      setBatchModal(null)
                      setConfirmBatchMechanics(false)
                      setMechanicSearchQuery('')
                    }}
                  >
                    Batal
                  </button>
                  <button
                    className="btn primary"
                    onClick={() => setConfirmBatchMechanics(true)}
                  >
                    Lanjut Penugasan →
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                <button className="btn ghost" onClick={() => setConfirmBatchMechanics(false)}>
                  ← Kembali
                </button>
                <button className="btn primary" onClick={applyBatchMechanics}>
                  Ya, Tugaskan {selectedPlanIds.length} Plan
                </button>
              </div>
            )
          }
        >
          {!confirmBatchMechanics ? (
            <div>
              {/* Search bar & quick select controls */}
              <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <input
                    type="text"
                    className="input"
                    placeholder="🔍 Cari nama mekanik, area, atau posisi..."
                    value={mechanicSearchQuery}
                    onChange={(e) => setMechanicSearchQuery(e.target.value)}
                    style={{ width: '100%', paddingLeft: '12px', fontSize: '12.5px', height: '36px' }}
                  />
                  {mechanicSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setMechanicSearchQuery('')}
                      style={{
                        position: 'absolute',
                        right: '8px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '12px',
                        color: 'var(--muted)',
                      }}
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => {
                    const allIds = Array.from(new Set([...batchMechanicIds, ...filteredActiveMechs.map((m) => m.id)]))
                    setBatchMechanicIds(allIds)
                  }}
                  title="Pilih semua mekanik yang tampil"
                  style={{ fontSize: '11.5px', whiteSpace: 'nowrap' }}
                >
                  Pilih Semua
                </button>
                {batchMechanicIds.length > 0 && (
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => setBatchMechanicIds([])}
                    title="Kosongkan pilihan mekanik"
                    style={{ fontSize: '11.5px', whiteSpace: 'nowrap', color: 'var(--danger)' }}
                  >
                    Reset
                  </button>
                )}
              </div>

              {/* Modern Cards Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                  gap: '8px',
                  maxHeight: '340px',
                  overflowY: 'auto',
                  padding: '2px',
                }}
              >
                {filteredActiveMechs.length === 0 ? (
                  <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '28px 16px', color: 'var(--muted)', fontSize: '13px' }}>
                    🔍 Tidak ada mekanik yang cocok dengan pencarian <em>"{mechanicSearchQuery}"</em>.
                  </div>
                ) : (
                  filteredActiveMechs.map((m) => {
                    const active = batchMechanicIds.includes(m.id)
                    const initials = m.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
                    const locOrZone = m.location || m.areaZone || ''
                    return (
                      <div
                        key={m.id}
                        onClick={() => toggleBatchMechanic(m.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          border: active ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                          background: active ? 'var(--accent-subtle, rgba(26, 115, 232, 0.08))' : 'var(--panel)',
                          cursor: 'pointer',
                          transition: 'all 0.12s ease',
                          boxShadow: active ? '0 2px 8px rgba(26, 115, 232, 0.15)' : 'none',
                          userSelect: 'none',
                        }}
                      >
                        {/* Checkbox badge */}
                        <div
                          style={{
                            width: '18px',
                            height: '18px',
                            borderRadius: '5px',
                            border: active ? 'none' : '1.5px solid var(--border-strong, #888)',
                            background: active ? 'var(--accent)' : 'transparent',
                            color: '#fff',
                            display: 'grid',
                            placeItems: 'center',
                            fontSize: '11px',
                            fontWeight: 800,
                            flexShrink: 0,
                          }}
                        >
                          {active ? '✓' : ''}
                        </div>

                        {/* Avatar */}
                        <div
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '50%',
                            background: active ? 'var(--accent)' : 'var(--bg-subtle, rgba(0,0,0,0.05))',
                            color: active ? '#fff' : 'var(--text)',
                            fontWeight: 750,
                            fontSize: '11px',
                            display: 'grid',
                            placeItems: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {initials}
                        </div>

                        {/* Info details */}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontWeight: 650,
                              fontSize: '12.5px',
                              color: 'var(--text)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={m.name}
                          >
                            {m.name}
                          </div>
                          <div
                            style={{
                              fontSize: '11px',
                              color: 'var(--muted)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <span>📍</span>
                            <span>{locOrZone || m.role || 'Mekanik'}</span>
                          </div>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          ) : (
            /* Confirmation Step for Mechanics */
            <div style={{ textAlign: 'center', padding: '16px 8px' }}>
              <div style={{ fontSize: '36px', marginBottom: '8px' }}>⚠️</div>
              <h4 style={{ margin: '0 0 8px 0', fontSize: '16px', fontWeight: 700 }}>
                Konfirmasi Penugasan Mekanik
              </h4>
              <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: 'var(--muted)', lineHeight: 1.5 }}>
                Anda akan menugaskan{' '}
                {batchMechanicIds.length === 0 ? (
                  <strong style={{ color: 'var(--danger)' }}>0 mekanik (kosongkan penugasan)</strong>
                ) : (
                  <strong style={{ color: 'var(--accent)' }}>{batchMechanicIds.length} mekanik</strong>
                )}{' '}
                untuk <strong style={{ color: 'var(--text)' }}>{selectedPlanIds.length} plan terpilih</strong>:
              </p>

              {batchMechanicIds.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center', marginBottom: '16px', maxHeight: '120px', overflowY: 'auto' }}>
                  {batchMechanicIds.map((id) => {
                    const mech = db.mechanics.find((m) => m.id === id)
                    return (
                      <span
                        key={id}
                        style={{
                          background: 'var(--accent-subtle, rgba(26,115,232,0.1))',
                          color: 'var(--accent)',
                          border: '1px solid var(--accent)',
                          padding: '4px 10px',
                          borderRadius: '20px',
                          fontSize: '12px',
                          fontWeight: 650,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        👨‍🔧 {mech?.name || id}
                      </span>
                    )
                  })}
                </div>
              ) : (
                <div style={{ background: 'rgba(234, 67, 53, 0.08)', color: 'var(--danger)', padding: '10px 14px', borderRadius: '8px', marginBottom: '16px', fontSize: '12px' }}>
                  Semua penugasan mekanik yang ada pada {selectedPlanIds.length} plan terpilih akan dihapus / dikosongkan.
                </div>
              )}

              <div style={{ fontSize: '12px', color: 'var(--muted)', background: 'var(--bg-subtle, rgba(0,0,0,0.03))', padding: '10px 14px', borderRadius: '6px', border: '1px solid var(--border)', textAlign: 'left' }}>
                💡 <em>Penugasan mekanik akan diperbarui untuk seluruh {selectedPlanIds.length} plan yang dipilih.</em>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* Modal: Batch Set Readiness dengan Konfirmasi */}
      {batchModal === 'readiness' && (
        <Modal
          title={`📦 Set Part Readiness (${selectedPlanIds.length} Plan)`}
          onClose={() => {
            setBatchModal(null)
            setTargetReadinessToConfirm(null)
          }}
          width={480}
          footer={
            targetReadinessToConfirm === null ? (
              <button className="btn ghost" onClick={() => setBatchModal(null)}>Batal</button>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                <button className="btn ghost" onClick={() => setTargetReadinessToConfirm(null)}>
                  ← Kembali
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    applyBatchReadiness(targetReadinessToConfirm)
                    setTargetReadinessToConfirm(null)
                  }}
                >
                  Ya, Ubah {selectedPlanIds.length} Plan
                </button>
              </div>
            )
          }
        >
          {targetReadinessToConfirm === null ? (
            <div>
              <div className="small muted mb" style={{ textAlign: 'center' }}>
                Pilih status kesiapan sparepart baru untuk diterapkan pada <strong>{selectedPlanIds.length} plan</strong> terpilih:
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
                  gap: '10px',
                  padding: '8px 0',
                }}
              >
                {[
                  { key: 'ready' as PartStatus, label: 'Ready', desc: 'Sparepart lengkap siap pasang', tone: 'ready' },
                  { key: 'partial' as PartStatus, label: 'Partial', desc: 'Sebagian part sudah siap', tone: 'partial' },
                  { key: 'not-ready' as PartStatus, label: 'Not Ready', desc: 'Part belum ada / indent', tone: 'not-ready' },
                  { key: 'by-customer' as PartStatus, label: 'By Customer', desc: 'Part disediakan customer', tone: 'by-customer' },
                ].map((opt) => (
                  <div
                    key={opt.key}
                    className={`readiness-card tone-${opt.tone}`}
                    onClick={() => setTargetReadinessToConfirm(opt.key)}
                    style={{
                      cursor: 'pointer',
                      padding: '12px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      borderRadius: '10px',
                      transition: 'transform 0.1s ease, box-shadow 0.1s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className={`rc-dot tone-${opt.tone}`} />
                      <span className="rc-title" style={{ fontWeight: 700, fontSize: '13px' }}>{opt.label}</span>
                    </div>
                    <span style={{ fontSize: '11px', color: 'var(--muted)' }}>{opt.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /* Confirmation Step for Readiness */
            <div style={{ textAlign: 'center', padding: '16px 8px' }}>
              <div style={{ fontSize: '36px', marginBottom: '8px' }}>⚠️</div>
              <h4 style={{ margin: '0 0 8px 0', fontSize: '16px', fontWeight: 700 }}>
                Konfirmasi Update Part Readiness
              </h4>
              <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: 'var(--muted)', lineHeight: 1.5 }}>
                Anda akan mengubah Part Readiness untuk <strong style={{ color: 'var(--text)' }}>{selectedPlanIds.length} plan terpilih</strong> menjadi:
              </p>
              <div style={{ marginBottom: '16px' }}>
                {(() => {
                  const meta: Record<PartStatus, { label: string; tone: string }> = {
                    ready: { label: 'Ready (Lengkap)', tone: 'ready' },
                    partial: { label: 'Partial (Sebagian)', tone: 'partial' },
                    'not-ready': { label: 'Not Ready (Belum Siap)', tone: 'not-ready' },
                    'by-customer': { label: 'By Customer (Milik Customer)', tone: 'by-customer' },
                  }
                  const m = meta[targetReadinessToConfirm]
                  return (
                    <span
                      className={`readiness-card tone-${m.tone}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 20px',
                        borderRadius: '8px',
                        fontWeight: 700,
                        fontSize: '14px',
                      }}
                    >
                      <span className={`rc-dot tone-${m.tone}`} />
                      <span>{m.label}</span>
                    </span>
                  )
                })()}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--muted)', background: 'var(--bg-subtle, rgba(0,0,0,0.03))', padding: '10px 14px', borderRadius: '6px', border: '1px solid var(--border)', textAlign: 'left' }}>
                💡 <em>Status ketersediaan part akan diperbarui untuk seluruh unit yang dipilih.</em>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* Modal: Batch Set Status dengan Konfirmasi */}
      {batchModal === 'status' && (
        <Modal
          title={`🎯 Set Status Operasional (${selectedPlanIds.length} Plan)`}
          onClose={() => {
            setBatchModal(null)
            setTargetStatusToConfirm(null)
          }}
          width={460}
          footer={
            targetStatusToConfirm === null ? (
              <button className="btn ghost" onClick={() => setBatchModal(null)}>Batal</button>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                <button className="btn ghost" onClick={() => setTargetStatusToConfirm(null)}>
                  ← Kembali
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    applyBatchStatus(targetStatusToConfirm)
                    setTargetStatusToConfirm(null)
                  }}
                >
                  Ya, Ubah {selectedPlanIds.length} Plan
                </button>
              </div>
            )
          }
        >
          {targetStatusToConfirm === null ? (
            <div>
              <div className="small muted mb" style={{ textAlign: 'center' }}>
                Pilih status operasional baru untuk diterapkan serentak pada <strong>{selectedPlanIds.length} plan</strong> terpilih:
              </div>
              <div className="status-pill-group" style={{ justifyContent: 'center', padding: '16px 0', gap: '10px' }}>
                {[
                  { key: 'planned' as PlanStatus, label: 'Planned', tone: 'blue' },
                  { key: 'in-progress' as PlanStatus, label: 'In progress', tone: 'amber' },
                  { key: 'done' as PlanStatus, label: 'Done', tone: 'green' },
                ].map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    className={`status-chip tone-${s.tone}`}
                    style={{ fontSize: 13, padding: '10px 18px', cursor: 'pointer' }}
                    onClick={() => setTargetStatusToConfirm(s.key)}
                  >
                    <span className={`status-dot tone-${s.tone}`} />
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Confirmation Step for Status */
            <div style={{ textAlign: 'center', padding: '10px 8px' }}>
              <div style={{ fontSize: '36px', marginBottom: '8px' }}>⚠️</div>
              <h4 style={{ margin: '0 0 8px 0', fontSize: '16px', fontWeight: 700 }}>Konfirmasi Ubah Status</h4>
              <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: 'var(--muted)', lineHeight: 1.5 }}>
                Anda akan mengubah status <strong style={{ color: 'var(--text)' }}>{selectedPlanIds.length} plan terpilih</strong> menjadi:
              </p>
              <div style={{ marginBottom: '16px' }}>
                {(() => {
                  const meta = {
                    planned: { label: 'Planned', tone: 'blue' },
                    'in-progress': { label: 'In progress', tone: 'amber' },
                    done: { label: 'Done (Selesai)', tone: 'green' },
                  }[targetStatusToConfirm]
                  return (
                    <span className={`status-chip tone-${meta.tone}`} style={{ fontSize: '14px', padding: '8px 20px', fontWeight: 700 }}>
                      <span className={`status-dot tone-${meta.tone}`} />
                      <span>{meta.label}</span>
                    </span>
                  )
                })()}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--muted)', background: 'var(--bg-subtle, rgba(0,0,0,0.03))', padding: '10px 14px', borderRadius: '6px', border: '1px solid var(--border)', textAlign: 'left' }}>
                💡 <em>Tindakan ini akan memperbarui status operasional unit di database secara serentak.</em>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* Modal: Batch Referensi Perhitungan Waktu Service dengan Konfirmasi */}
      {batchModal === 'reference' && (
        <Modal
          title={`⚙️ Basis Service (${selectedPlanIds.length} Plan)`}
          onClose={() => {
            setBatchModal(null)
            setConfirmBatchReference(false)
          }}
          width={680}
          footer={
            !confirmBatchReference ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    setBatchModal(null)
                    setConfirmBatchReference(false)
                  }}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setConfirmBatchReference(true)}
                  style={{ fontWeight: 700 }}
                >
                  Lanjut Konfirmasi ({selectedPlanIds.length} Plan) →
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setConfirmBatchReference(false)}
                >
                  ← Kembali Edit Aturan
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={applyBatchReference}
                  style={{ fontWeight: 700 }}
                >
                  Ya, Terapkan ke {selectedPlanIds.length} Plan
                </button>
              </div>
            )
          }
        >
          {!confirmBatchReference ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontSize: '12.5px', color: 'var(--muted)', lineHeight: 1.5 }}>
                Pilih basis service untuk menghitung atau menentukan jadwal servis berikutnya secara serentak pada{' '}
                <strong style={{ color: 'var(--text)' }}>{selectedPlanIds.length} plan terpilih</strong>:
              </div>

              {/* 3 Basis Cards: Waktu, HM, Kesepakatan */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setBatchRefBasis('time')}
                  style={{
                    padding: '10px 10px',
                    borderRadius: '8px',
                    border: batchRefBasis === 'time' ? '2px solid var(--accent)' : '1px solid var(--border)',
                    background: batchRefBasis === 'time' ? 'var(--accent-soft)' : 'var(--panel)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: '12.5px', color: 'var(--text)' }}>⏱️ Waktu</div>
                  <div style={{ fontSize: '10.5px', color: 'var(--muted)', lineHeight: 1.3 }}>
                    Hitung berkala per interval bulan dari tanggal acuan.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setBatchRefBasis('hm')}
                  style={{
                    padding: '10px 10px',
                    borderRadius: '8px',
                    border: batchRefBasis === 'hm' ? '2px solid var(--accent)' : '1px solid var(--border)',
                    background: batchRefBasis === 'hm' ? 'var(--accent-soft)' : 'var(--panel)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontWeight: 800, fontSize: '12.5px', color: 'var(--text)' }}>⚙️ Hour Meter</span>
                    <span style={{ fontSize: '9.5px', fontWeight: 800, background: 'var(--accent)', color: '#fff', padding: '1px 5px', borderRadius: '4px' }}>POPULER</span>
                  </div>
                  <div style={{ fontSize: '10.5px', color: 'var(--muted)', lineHeight: 1.3 }}>
                    Hitung dinamis dari interval HM job & estimasi jam kerja.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setBatchRefBasis('manual')}
                  style={{
                    padding: '10px 10px',
                    borderRadius: '8px',
                    border: batchRefBasis === 'manual' ? '2px solid var(--accent)' : '1px solid var(--border)',
                    background: batchRefBasis === 'manual' ? 'var(--accent-soft)' : 'var(--panel)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: '12.5px', color: 'var(--text)' }}>🤝 Kesepakatan</div>
                  <div style={{ fontSize: '10.5px', color: 'var(--muted)', lineHeight: 1.3 }}>
                    Tentukan tanggal langsung disepakati bersama customer.
                  </div>
                </button>
              </div>

              {/* Parameter Perhitungan Sesuai Basis */}
              {batchRefBasis === 'time' && (
                <div style={{ padding: '12px 14px', background: 'var(--panel-2)', borderRadius: '8px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>⏱️ Aturan Perhitungan Berbasis Waktu (Bulan)</span>
                  </div>

                  {/* Mode Penentuan Interval Waktu */}
                  <div>
                    <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: '6px' }}>
                      Metode Interval Waktu:
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div
                        onClick={() => setBatchRefTimeMode('cycle')}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: batchRefTimeMode === 'cycle' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                          background: batchRefTimeMode === 'cycle' ? 'var(--accent-soft)' : 'var(--panel)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '12px', fontWeight: 750, color: 'var(--text)' }}>🤖 Smart Auto (Siklus Servis)</span>
                          <span style={{ fontSize: '9px', fontWeight: 800, background: 'var(--good)', color: '#fff', padding: '1px 4px', borderRadius: '3px' }}>REKOMENDASI</span>
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: '3px', lineHeight: 1.3 }}>
                          Otomatis sesuai siklus: FGC (Delivery), PS1 (+1 bln), PS2 (+3 bln), PS3 (+6 bln).
                        </div>
                      </div>

                      <div
                        onClick={() => setBatchRefTimeMode('manual')}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: batchRefTimeMode === 'manual' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                          background: batchRefTimeMode === 'manual' ? 'var(--accent-soft)' : 'var(--panel)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontSize: '12px', fontWeight: 750, color: 'var(--text)' }}>✏️ Manual Seragam (+X Bulan)</div>
                        <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: '3px', lineHeight: 1.3 }}>
                          Pakai penambahan jumlah bulan yang sama persis untuk seluruh plan terpilih.
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: batchRefTimeMode === 'manual' ? '1.4fr 1fr' : '1fr', gap: '10px', alignItems: 'flex-start' }}>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>
                        Tanggal Acuan (Base Date)
                      </label>
                      <select
                        className="select"
                        value={batchRefBaseDateMode}
                        onChange={(e) => setBatchRefBaseDateMode(e.target.value as 'chained' | 'keep' | 'today' | 'custom')}
                        style={{ fontSize: '12px' }}
                      >
                        <option value="chained">🔗 Rolling dari Servis Terakhir (Chained Base Date) — Rekomendasi</option>
                        <option value="keep">📌 Tetap (Base Date masing-masing plan)</option>
                        <option value="today">📅 Hari Ini ({fmt(today)})</option>
                        <option value="custom">🗓️ Tentukan Tanggal Acuan Baru</option>
                      </select>
                      {batchRefBaseDateMode === 'chained' && (
                        <div style={{ fontSize: '10.5px', color: 'var(--accent)', marginTop: '4px' }}>
                          💡 <em>PS3 dihitung dari tanggal PS2, PS2 dari PS1, PS1 dari FGC/Delivery unit.</em>
                        </div>
                      )}
                      {batchRefBaseDateMode === 'custom' && (
                        <div style={{ marginTop: '8px' }}>
                          <DatePicker
                            value={batchRefCustomBaseDate}
                            onChange={(v) => setBatchRefCustomBaseDate(v)}
                          />
                        </div>
                      )}
                    </div>

                    {batchRefTimeMode === 'manual' && (
                      <div>
                        <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>
                          Interval Penambahan (Bulan)
                        </label>
                        <input
                          type="number"
                          min={1}
                          className="input"
                          value={batchRefIntervalMonths}
                          onChange={(e) => setBatchRefIntervalMonths(e.target.value)}
                          placeholder="cth: 1, 3, 6"
                          style={{ fontSize: '12px' }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {batchRefBasis === 'hm' && (
                <div style={{ padding: '12px 14px', background: 'var(--panel-2)', borderRadius: '8px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>⚙️ Aturan Perhitungan Hour Meter (HM)</span>
                  </div>

                  {/* Mode Penentuan Interval HM */}
                  <div>
                    <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: '6px' }}>
                      Metode Interval +HM:
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div
                        onClick={() => setBatchRefHmMode('matrix')}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: batchRefHmMode === 'matrix' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                          background: batchRefHmMode === 'matrix' ? 'var(--accent-soft)' : 'var(--panel)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '12px', fontWeight: 750, color: 'var(--text)' }}>🤖 Smart Auto (Matriks Job)</span>
                          <span style={{ fontSize: '9px', fontWeight: 800, background: 'var(--good)', color: '#fff', padding: '1px 4px', borderRadius: '3px' }}>REKOMENDASI</span>
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: '3px', lineHeight: 1.3 }}>
                          Otomatis sesuaikan interval dengan jenis job (PS1 +250 HM, PS2 +250 HM, PS3 +500 HM, dsb).
                        </div>
                      </div>

                      <div
                        onClick={() => setBatchRefHmMode('manual')}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: batchRefHmMode === 'manual' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                          background: batchRefHmMode === 'manual' ? 'var(--accent-soft)' : 'var(--panel)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontSize: '12px', fontWeight: 750, color: 'var(--text)' }}>✏️ Manual Seragam (+X HM)</div>
                        <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: '3px', lineHeight: 1.3 }}>
                          Pakai angka interval HM yang sama persis untuk seluruh plan yang dipilih.
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: batchRefHmMode === 'manual' ? '1.3fr 1fr' : '1fr', gap: '10px', alignItems: 'flex-start' }}>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>
                        Tanggal Acuan (Base Date)
                      </label>
                      <select
                        className="select"
                        value={batchRefBaseDateMode}
                        onChange={(e) => setBatchRefBaseDateMode(e.target.value as 'chained' | 'keep' | 'today' | 'custom')}
                        style={{ fontSize: '12px' }}
                      >
                        <option value="chained">🔗 Rolling dari Servis Terakhir (Chained Base Date) — Rekomendasi</option>
                        <option value="keep">📌 Tetap (Base Date masing-masing plan)</option>
                        <option value="today">📅 Hari Ini ({fmt(today)})</option>
                        <option value="custom">🗓️ Tentukan Tanggal Acuan Baru</option>
                      </select>
                      {batchRefBaseDateMode === 'chained' && (
                        <div style={{ fontSize: '10.5px', color: 'var(--accent)', marginTop: '4px' }}>
                          💡 <em>PS3 dihitung dari tanggal PS2, PS2 dari PS1, PS1 dari FGC/Delivery unit.</em>
                        </div>
                      )}
                      {batchRefBaseDateMode === 'custom' && (
                        <div style={{ marginTop: '8px' }}>
                          <DatePicker
                            value={batchRefCustomBaseDate}
                            onChange={(v) => setBatchRefCustomBaseDate(v)}
                          />
                        </div>
                      )}
                    </div>

                    {batchRefHmMode === 'manual' && (
                      <div>
                        <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>
                          +Hour Meter (Interval HM)
                        </label>
                        <input
                          type="number"
                          min={1}
                          className="input"
                          value={batchRefHmInterval}
                          onChange={(e) => setBatchRefHmInterval(e.target.value)}
                          placeholder="cth: 250"
                          style={{ fontSize: '12px' }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Kecepatan Operasi Unit */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', paddingTop: '6px', borderTop: '1px dashed var(--border)' }}>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>
                        Jam Kerja / Hari
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        className="input"
                        value={batchRefHoursPerDay}
                        onChange={(e) => setBatchRefHoursPerDay(e.target.value)}
                        placeholder="default: 7"
                        style={{ fontSize: '12px' }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>
                        Hari Kerja / Minggu
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={7}
                        className="input"
                        value={batchRefDaysPerWeek}
                        onChange={(e) => setBatchRefDaysPerWeek(e.target.value)}
                        placeholder="default: 6"
                        style={{ fontSize: '12px' }}
                      />
                    </div>
                  </div>

                  {/* Auto-kalibrasi laju setelah PS1 selesai (FGC -> PS1) */}
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: '12px',
                      cursor: 'pointer',
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: batchRefAutoCalibrate ? 'rgba(56, 189, 248, 0.08)' : 'var(--panel)',
                      border: '1px solid ' + (batchRefAutoCalibrate ? 'var(--accent)' : 'var(--border)'),
                      userSelect: 'none',
                      marginTop: 2,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={batchRefAutoCalibrate}
                      onChange={(e) => setBatchRefAutoCalibrate(e.target.checked)}
                      style={{ cursor: 'pointer', width: 16, height: 16 }}
                    />
                    <div>
                      <span style={{ fontWeight: 600, color: 'var(--text)' }}>
                        Auto-kalibrasi laju setelah PS1 selesai (FGC → PS1)
                      </span>
                      <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: 2 }}>
                        Jam kerja/hari riil otomatis disesuaikan dari durasi aktual dan delta HM antara FGC dan PS1 selesai.
                      </div>
                    </div>
                  </label>
                </div>
              )}

              {batchRefBasis === 'manual' && (
                <div style={{ padding: '12px 14px', background: 'var(--panel-2)', borderRadius: '8px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text)' }}>
                    🤝 Kesepakatan Jadwal dengan Customer
                  </div>
                  <div>
                    <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>
                      Tanggal Target Servis (Disepakati) *
                    </label>
                    <DatePicker
                      value={batchRefManualDate}
                      onChange={(v) => setBatchRefManualDate(v)}
                      inputStyle={{ fontWeight: 750, color: 'var(--accent)' }}
                    />
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)', lineHeight: 1.4 }}>
                    💡 Seluruh {selectedPlanIds.length} plan yang dipilih akan langsung dijadwalkan pada tanggal di atas sesuai hasil kesepakatan langsung dengan customer.
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Confirmation Step: Preview Table of Plans */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '24px' }}>⚠️</span>
                <div>
                  <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 750 }}>
                    Konfirmasi Perhitungan Jadwal ({selectedPlanIds.length} Plan)
                  </h4>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                    Periksa hasil simulasi tanggal servis baru di bawah sebelum diterapkan ke database:
                  </div>
                </div>
              </div>

              {/* Rincian Aturan Aktif */}
              <div
                style={{
                  padding: '10px 14px',
                  background: 'var(--panel-2)',
                  borderRadius: '6px',
                  border: '1px solid var(--border)',
                  fontSize: '12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <div>
                  <span style={{ color: 'var(--muted)' }}>Basis: </span>
                  <strong style={{ color: 'var(--accent)' }}>
                    {batchRefBasis === 'time'
                      ? `⏱️ Waktu (${batchRefTimeMode === 'cycle' ? 'Smart Auto Siklus' : `+${batchRefIntervalMonths} Bln`})`
                      : batchRefBasis === 'hm'
                      ? `⚙️ Hour Meter (${batchRefHmMode === 'matrix' ? 'Smart Auto Matriks' : `+${batchRefHmInterval} HM`})`
                      : '🤝 Kesepakatan Customer'}
                  </strong>
                </div>
                {batchRefBasis === 'hm' && (
                  <div style={{ color: 'var(--muted)' }}>
                    Laju: <strong>{batchRefHoursPerDay}j/hari • {batchRefDaysPerWeek}h/minggu</strong>
                  </div>
                )}
                <div>
                  <span style={{ color: 'var(--muted)' }}>Acuan: </span>
                  <strong>
                    {batchRefBaseDateMode === 'chained'
                      ? 'Rolling Servis Terakhir'
                      : batchRefBaseDateMode === 'today'
                      ? `Hari ini (${fmt(today)})`
                      : batchRefBaseDateMode === 'custom'
                      ? fmt(batchRefCustomBaseDate)
                      : 'Base Date Masing-Masing'}
                  </strong>
                </div>
              </div>

              {/* Live Preview Table */}
              <div
                style={{
                  maxHeight: '260px',
                  overflowY: 'auto',
                  border: '1px solid var(--border)',
                  borderRadius: '6px',
                  background: 'var(--panel)',
                }}
              >
                <table className="table" style={{ width: '100%', fontSize: '11.5px', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: 'var(--panel-2)', textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                      <th style={{ padding: '6px 8px' }}>Unit & SN</th>
                      <th style={{ padding: '6px 8px' }}>Job</th>
                      <th style={{ padding: '6px 8px' }}>Tanggal Acuan</th>
                      <th style={{ padding: '6px 8px' }}>Aturan / HM</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>Target Servis Baru</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batchPreviewPlans.map((item) => (
                      <tr key={item.plan.id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '6px 8px' }}>
                          <div style={{ fontWeight: 700, color: 'var(--text)' }}>
                            {cleanModel(item.unit?.model ?? item.plan.unitModel) || '—'}
                          </div>
                          <div className="mono" style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
                            {item.unit?.serial ?? item.plan.serial ?? '—'}
                          </div>
                        </td>
                        <td style={{ padding: '6px 8px' }}>
                          <Badge tone={jobTone(item.plan.job)}>{item.plan.job}</Badge>
                        </td>
                        <td style={{ padding: '6px 8px' }}>
                          <div style={{ fontWeight: 600 }}>{fmt(item.previewBaseDate)}</div>
                          <div style={{ fontSize: '10px', color: 'var(--muted)' }}>{item.previewBaseSource}</div>
                        </td>
                        <td style={{ padding: '6px 8px', fontSize: '11px', color: 'var(--muted)' }}>
                          {item.previewRule}
                        </td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                          <div style={{ fontWeight: 800, color: 'var(--accent)', fontSize: '12px' }}>
                            {fmt(item.previewPlannedDate)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div
                style={{
                  fontSize: '11.5px',
                  color: 'var(--muted)',
                  background: 'var(--bg-subtle, rgba(0,0,0,0.03))',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border)',
                }}
              >
                💡 <em>Mengklik tombol konfirmasi akan memperbarui tanggal target servis (plannedDate) seluruh {selectedPlanIds.length} plan terpilih di database.</em>
              </div>
            </div>
          )}
        </Modal>
      )}

      {modal && <PlanServiceModal plan={modal === 'new' ? undefined : modal} onClose={() => setModal(null)} />}
      {trackingModalPlan && (
        <ExecutionTrackingModal
          plan={trackingModalPlan}
          onClose={() => setTrackingModalPlan(null)}
        />
      )}

      {/* Modal: Detail Monitoring Plan (Read-Only HP) */}
      {quickViewPlan && (() => {
        const p = quickViewPlan
        const u = resolvePlanUnit(db, p)
        const cust = resolvePlanCustomer(db, p)
        const uCust = u?.customerId ? customerName(db, u.customerId) : ''
        const validUCust = uCust && uCust !== '?' && uCust !== '—' ? uCust : undefined
        const rawCust = cust?.name || validUCust || p.customerName || '—'
        const cName = rawCust === '—' || rawCust === '?' ? rawCust : rawCust.toUpperCase()
        const code = getCustomerCode(cName, cust?.code)
        const cTheme = getCustomerTheme(cName)
        const z = getAreaZoneOfPlan(db, p)
        const planDate = effDate(db, p, today)
        const rs = richStatus(p, today, db)
        const rp = partBadge(p)
        const planMechIds = getPlanMechanicIds(p)
        const assignedMechs = planMechIds.map((id) => db.mechanics.find((m) => m.id === id)).filter(Boolean) as Mechanic[]
        const mechNames = assignedMechs.map((m) => m.name).join(' ')
        const mechOrigin = getTechnicianOrigin(planMechIds.length > 0 ? planMechIds[0] : mechNames)
        const targetLoc = cust?.location || u?.location || p.location || cName
        const mapsUrl = buildGoogleMapsRouteUrl({
          origin: mechOrigin.address,
          destination: targetLoc !== '—' ? targetLoc : 'Palembang',
        })
        const parts = db.partRequirements.filter((r) => r.servicePlanId === p.id)

        return (
          <Modal
            title="📱 Detail Monitoring Plan"
            onClose={() => setQuickViewPlan(null)}
            style={{ maxWidth: '520px' }}
            footer={
              <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', color: 'var(--muted)' }}>🔒 Mode Monitoring (Baca Saja)</span>
                <button type="button" className="btn ghost" onClick={() => setQuickViewPlan(null)}>
                  Tutup
                </button>
              </div>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Banner Unit & Job */}
              <div
                style={{
                  padding: '12px 14px',
                  background: 'var(--panel-2)',
                  borderRadius: '8px',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text)' }}>
                    🚜 {cleanModel(u?.model ?? p.unitModel) || '—'}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                    SN: <span className="mono" style={{ fontWeight: 600 }}>{u?.serial ?? p.serial ?? '—'}</span>
                    {u?.hm !== undefined && (
                      <span style={{ marginLeft: 8 }}>• Current HM: <strong>{u.hm}</strong></span>
                    )}
                  </div>
                </div>
                <Badge tone={jobTone(p.job)}>{p.job}</Badge>
              </div>

              {/* Customer & Location */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 750, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  Pelanggan & Lokasi
                </div>
                <div style={{ padding: '10px 12px', background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        padding: '1.5px 6px',
                        borderRadius: '4px',
                        fontSize: '10px',
                        fontWeight: 800,
                        background: cTheme.bgLight,
                        color: cTheme.accent,
                        border: `1px solid ${cTheme.borderLight}`,
                      }}
                    >
                      {code}
                    </span>
                    <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text)' }}>{cName}</span>
                  </div>

                  <div style={{ fontSize: '12px', color: 'var(--text)' }}>
                    📍 <strong>Lokasi:</strong> {(() => {
                      const cleanZ = cleanZoneName(z)
                      if (targetLoc && targetLoc !== '—') {
                        return cleanZ && targetLoc.toLowerCase() !== cleanZ.toLowerCase() ? `${cleanZ} — ${targetLoc}` : (cleanZ || targetLoc)
                      }
                      return cleanZ || 'Belum diatur'
                    })()}
                  </div>

                  {cust?.contact && (
                    <div style={{ fontSize: '12px', color: 'var(--text)' }}>
                      👤 <strong>Kontak PIC:</strong> {cust.contact}
                    </div>
                  )}

                  {cust?.phone && (
                    <div style={{ fontSize: '12px' }}>
                      📞 <strong>Telepon PIC:</strong>{' '}
                      <a href={`tel:${cust.phone}`} style={{ color: 'var(--accent)', fontWeight: 700, textDecoration: 'underline' }}>
                        {cust.phone}
                      </a>
                    </div>
                  )}

                  {targetLoc && targetLoc !== '—' && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn primary"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        marginTop: '4px',
                        textDecoration: 'none',
                        fontWeight: 700,
                        padding: '8px 12px',
                      }}
                    >
                      🗺️ Navigasi Google Maps (dari SDP Palembang)
                    </a>
                  )}
                </div>
              </div>

              {/* Schedule & Status */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 750, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  Jadwal & Status
                </div>
                <div style={{ padding: '10px 12px', background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '12px', color: 'var(--muted)' }}>Tanggal Plan:</span>
                    <span style={{ fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>
                      {fmt(planDate)}
                      {renderBasisBadge(p, u)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '12px', color: 'var(--muted)' }}>Status Pengerjaan:</span>
                    <Badge tone={rs.tone} dot>{rs.label}</Badge>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '12px', color: 'var(--muted)' }}>Kesiapan Part:</span>
                    <Badge tone={rp.tone as Tone} dot>{rp.label}</Badge>
                  </div>
                  {p.workOrderNo && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '12px', color: 'var(--muted)' }}>WO / Notifikasi:</span>
                      <span className="mono" style={{ fontSize: '11.5px', fontWeight: 600 }}>{p.workOrderNo}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Mekanik Bertugas */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 750, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  👨‍🔧 Mekanik Ditugaskan
                </div>
                <div style={{ padding: '10px 12px', background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '8px' }}>
                  {assignedMechs.length > 0 ? (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {assignedMechs.map((m) => (
                        <span
                          key={m.id}
                          style={{
                            padding: '3px 8px',
                            borderRadius: '5px',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            background: 'var(--accent-soft)',
                            color: 'var(--accent)',
                            border: '1px solid var(--accent-border)',
                          }}
                        >
                          👨‍🔧 {m.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span style={{ fontSize: '12px', color: 'var(--muted)', fontStyle: 'italic' }}>
                      Belum ada mekanik yang ditugaskan.
                    </span>
                  )}
                </div>
              </div>

              {/* Kebutuhan Spare Part */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 750, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>📦 Kebutuhan Spare Part</span>
                  <span style={{ fontSize: '11px', fontWeight: 600 }}>({parts.length} item)</span>
                </div>
                <div style={{ padding: '10px 12px', background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '8px' }}>
                  {parts.length === 0 ? (
                    <span style={{ fontSize: '12px', color: 'var(--muted)', fontStyle: 'italic' }}>
                      Tidak ada kebutuhan part khusus tercatat.
                    </span>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {parts.map((pt) => (
                        <div
                          key={pt.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '6px 8px',
                            background: 'var(--panel-2)',
                            borderRadius: '6px',
                            border: '1px solid var(--border)',
                            fontSize: '12px',
                          }}
                        >
                          <div style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
                            <div className="mono" style={{ fontWeight: 700, fontSize: '11.5px' }}>{pt.material}</div>
                            <div style={{ fontSize: '11px', color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {pt.description}
                            </div>
                          </div>
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <span style={{ fontWeight: 800, fontSize: '12px', color: 'var(--text)' }}>{pt.qty} Qty</span>
                            {pt.status && (
                              <div style={{ fontSize: '10px', color: pt.status === 'received' ? 'var(--good)' : 'var(--warn)', textTransform: 'capitalize' }}>
                                {pt.status}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Catatan Tambahan */}
              {p.notes && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 750, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    📝 Catatan
                  </div>
                  <div style={{ padding: '8px 12px', background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '8px', fontSize: '12px', color: 'var(--text)', whiteSpace: 'pre-wrap' }}>
                    {p.notes}
                  </div>
                </div>
              )}
            </div>
          </Modal>
        )
      })()}
            {/* Modal: Pengaturan Basis Service */}
            {refModalOpen && (
              <Modal title="⚙️ Pengaturan Basis Service" onClose={() => setRefModalOpen(false)}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', lineHeight: 1.5 }}>
                    Pilih basis perhitungan jadwal service. Perubahan berlaku untuk semua output (Plan Service, Spare Part, Calendar, Dashboard, Reports).
                  </div>

                  {/* Pilih Basis */}
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setDraftRefSettings({ ...draftRefSettings, basis: 'time' })}
                      style={{
                        flex: 1,
                        padding: '10px 12px',
                        borderRadius: '8px',
                        border: draftRefSettings.basis === 'time' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                        background: draftRefSettings.basis === 'time' ? 'var(--accent-soft)' : 'var(--panel)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '12.5px', color: 'var(--text)' }}>⏱️ Waktu</div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '3px' }}>
                        Jadwal dari pekerjaan sebelumnya: FGC (Delivery), PS1 +1 bulan, PS2 +3 bulan, PS3 +6 bulan.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftRefSettings({ ...draftRefSettings, basis: 'hm' })}
                      style={{
                        flex: 1,
                        padding: '10px 12px',
                        borderRadius: '8px',
                        border: draftRefSettings.basis === 'hm' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                        background: draftRefSettings.basis === 'hm' ? 'var(--accent-soft)' : 'var(--panel)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '12.5px', color: 'var(--text)' }}>⚙️ HM (Jam Meter)</div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '3px' }}>
                        Jadwal dihitung dari jam kerja unit per hari × hari per minggu.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftRefSettings({ ...draftRefSettings, basis: 'manual' })}
                      style={{
                        flex: 1,
                        padding: '10px 12px',
                        borderRadius: '8px',
                        border: draftRefSettings.basis === 'manual' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                        background: draftRefSettings.basis === 'manual' ? 'var(--accent-soft)' : 'var(--panel)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '12.5px', color: 'var(--text)' }}>🤝 Kesepakatan</div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '3px' }}>
                        Jadwal mengacu pada tanggal yang disepakati langsung dengan customer pada tiap plan.
                      </div>
                    </button>
                  </div>

                  {draftRefSettings.basis === 'manual' && (
                    <div style={{ padding: '10px 12px', background: 'var(--panel)', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '12px', color: 'var(--muted)' }}>
                      💡 Mode Kesepakatan (Manual) akan menjaga tanggal rencana servis (Planned Date) tetap sesuai input kesepakatan tanpa perhitungan otomatis HM atau interval bulan.
                    </div>
                  )}

                  {/* Input Jam Kerja (hanya saat basis HM) */}
                  {draftRefSettings.basis === 'hm' && (
                    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)' }}>Jam Kerja / Hari</label>
                        <input
                          type="number"
                          min={1}
                          max={24}
                          value={draftRefSettings.hoursPerDay}
                          onChange={(e) => setDraftRefSettings({ ...draftRefSettings, hoursPerDay: Math.max(1, Math.min(24, Number(e.target.value) || 1)) })}
                          style={{
                            padding: '6px 10px',
                            fontSize: '12px',
                            borderRadius: '6px',
                            border: '1px solid var(--border)',
                            background: 'var(--panel)',
                            color: 'var(--text)',
                            width: '90px',
                          }}
                        />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)' }}>Hari Kerja / Minggu</label>
                        <input
                          type="number"
                          min={1}
                          max={7}
                          value={draftRefSettings.daysPerWeek}
                          onChange={(e) => setDraftRefSettings({ ...draftRefSettings, daysPerWeek: Math.max(1, Math.min(7, Number(e.target.value) || 1)) })}
                          style={{
                            padding: '6px 10px',
                            fontSize: '12px',
                            borderRadius: '6px',
                            border: '1px solid var(--border)',
                            background: 'var(--panel)',
                            color: 'var(--text)',
                            width: '90px',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Action Buttons: Reset ke default & Tombol Kirim */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
                    {!canEdit ? (
                      <>
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>🔒 Mode Lihat (Pengaturan hanya bisa diubah di Mode Editor)</span>
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => setRefModalOpen(false)}
                        >
                          Tutup
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn small ghost"
                          onClick={() => {
                            resetRefSettings()
                            setDraftRefSettings({ basis: 'time', hoursPerDay: 7, daysPerWeek: 6 })
                            notify('Reset referensi ke default (Waktu)')
                            setRefModalOpen(false)
                          }}
                          style={{ color: 'var(--danger)', borderColor: 'var(--danger-border)', fontSize: '11px' }}
                        >
                          ↺ Reset ke Default (Waktu)
                        </button>

                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => setRefModalOpen(false)}
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            className="btn primary"
                            onClick={() => {
                              setRefSettings(draftRefSettings)
                              notify(`Referensi waktu service dikonfirmasi (${draftRefSettings.basis === 'hm' ? 'HM' : draftRefSettings.basis === 'manual' ? 'Kesepakatan' : 'Waktu'})`)
                              setRefModalOpen(false)
                            }}
                            style={{ padding: '6px 18px', fontWeight: 700 }}
                          >
                            Kirim
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </Modal>
            )}

          </div>
        )
      }
