import { useMemo, useState, useRef, useEffect, Fragment, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../useApp'
import type { PartRequirement, ServicePlan, Unit, Customer, PartStatus, DB } from '../types'
import { horizonFor, aggregateLines, getAreaZoneOfPlan, getMatrixPartsForPlan, cleanModel, matrixFor, inferProductFamily, JOB_SEQUENCE, effDate, standardJobKey } from '../rules'
import { fmt, todayISO, diffDays, addDays, startOfWeek } from '../dates'
import { customerName, resolvePlanUnit, resolvePlanCustomer } from '../selectors'
import { updatePlansPartStatus, updatePlansPartStatusMap, saveStockPplb, type StockItem } from '../db'
import { useAuth } from '../auth'
import { Badge, type Tone } from '../ui/Badge'
import { getCustomerTheme, getCustomerInitials, getCustomerAliases } from '../customerColors'
import { getRouteSortScore } from '../corridors'
import { EditPlanPartsModal } from '../ui/EditPlanPartsModal'
import { PartsCopyDropdown, readinessLabel } from '../ui/PartsCopyDropdown'
import { PartsDownloadDropdown } from '../ui/PartsDownloadDropdown'
import { PartsFormatPreview, type AggregatedPartItem } from '../ui/PartsFormatPreview'
import { PaginationBar } from '../ui/PaginationBar'
import { Modal } from '../ui/Modal'
import { notify } from '../export'
import { getPlansWithCalculatedParts, type PlanWithParts, matchPeriodFilter } from '../partsCalc'
import { getReminders } from '../reminders'
import { PartsDashboardCharts } from '../ui/PartsDashboardCharts'
import { PeriodFilterPicker } from '../ui/PeriodFilterPicker'
import { useIsMobile } from '../utils/useIsMobile'
import * as XLSX from 'xlsx'
import { IconUpload } from '../ui/Icons'
import { PartsStockUploadModal, type SimulationSummary, type SimulationPlanResult, type SimulationShortage } from '../ui/PartsStockUploadModal'


type SortField = 'customer' | 'date' | 'route' | 'model' | 'qty' | 'readiness'
type SortDir = 'asc' | 'desc'

interface DropdownOption {
  value: string
  label: string
  sublabel?: string
  keywords?: string
}

/* Filter buckets — konsisten dengan halaman Plans (weekBucket) diperluas status 'done', w1-w4, m1-m3. */
type PeriodBucket = 'all' | 'overdue' | 'thisWeek' | 'beli' | 'w1' | 'w2' | 'w3' | 'w4' | 'm1' | 'm2' | 'm3' | 'm4' | 'nextmonth' | 'done'

function periodBucketOf(d: string, today: string, status?: string): Exclude<PeriodBucket, 'all'> {
  if (status === 'done') return 'done'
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

const PERIOD_BUCKET_LABEL: Record<Exclude<PeriodBucket, 'all'>, string> = {
  overdue: 'Overdue',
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
  nextmonth: 'Bulan Depan+',
  done: 'Sudah Selesai',
}

type PlanStatusKey = 'overdue' | 'planned' | 'in-progress' | 'done'
function planStatusKey(p: ServicePlan, today: string, db?: DB): PlanStatusKey {
  if (p.status === 'done') return 'done'
  if (p.status === 'in-progress') return 'in-progress'
  if ((db ? effDate(db, p, today) : p.plannedDate) < today) return 'overdue'
  return 'planned'
}
const STATUS_LABEL: Record<PlanStatusKey, string> = {
  overdue: 'Overdue',
  planned: 'Planned',
  'in-progress': 'In Progress',
  done: 'Done',
}

function jobTone(t: string): Tone {
  const map: Record<string, Tone> = { FGC: 'fgc', PS1: 'ps1', PS2: 'ps2', PS3: 'ps3' }
  return map[t.trim().toUpperCase()] ?? 'neutral'
}

/** Checkbox pemilih plan untuk edit massal status spare part — dipakai di semua sub-tampilan Struktur. */
function PlanSelectCheckbox({
  checked,
  onToggle,
}: {
  checked: boolean
  onToggle: () => void
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={onToggle}
      onClick={(e) => e.stopPropagation()}
      title="Pilih plan ini untuk edit massal status spare part"
      style={{ width: '13px', height: '13px', cursor: 'pointer', accentColor: 'var(--accent)', flexShrink: 0, margin: 0 }}
    />
  )
}

function readinessBadge(status?: PartStatus | string): { label: string; tone: Tone; color: string } {
  switch (status) {
    case 'ready':
      return { label: 'Ready', tone: 'green', color: 'var(--good)' }
    case 'partial':
      return { label: 'Partial', tone: 'amber', color: 'var(--warn)' }
    case 'by-customer':
      return { label: 'By Customer', tone: 'blue', color: 'var(--accent)' }
    case 'not-ready':
    default:
      return { label: 'Not Ready', tone: 'red', color: 'var(--danger)' }
  }
}

const INDO_MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
]
const INDO_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']

function formatIndoFullDate(dateStr: string): string {
  if (!dateStr || !dateStr.includes('-')) return dateStr || '—'
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  const dt = new Date(y, m - 1, d)
  const dayName = INDO_DAYS[dt.getDay()]
  const monthName = INDO_MONTHS[m - 1]
  return `${dayName}, ${d} ${monthName} ${y}`
}

function renderQtyBadge(qty: number, uom?: string) {
  const isLiter = (uom || '').toLowerCase() === 'liter'
  const isPail = (uom || '').toLowerCase() === 'pail'
  const isDrum = (uom || '').toLowerCase() === 'drum'
  const unit = uom || 'PC'

  if (isLiter) {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          background: 'rgba(2, 132, 199, 0.12)',
          color: '#0284c7',
          border: '1px solid rgba(2, 132, 199, 0.3)',
          padding: '1px 6px',
          borderRadius: '4px',
          fontWeight: 800,
          fontSize: '11px',
          whiteSpace: 'nowrap',
        }}
        title="Satuan Volume Takaran (Cairan / Fluida)"
      >
        <span>💧</span> {qty} {unit}
      </span>
    )
  }

  if (isPail || isDrum) {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          background: 'rgba(217, 119, 6, 0.12)',
          color: '#d97706',
          border: '1px solid rgba(217, 119, 6, 0.3)',
          padding: '1px 6px',
          borderRadius: '4px',
          fontWeight: 800,
          fontSize: '11px',
          whiteSpace: 'nowrap',
        }}
      >
        <span>🛢️</span> {qty} {unit}
      </span>
    )
  }

  return (
    <span style={{ fontWeight: 800, color: 'var(--text)', whiteSpace: 'nowrap' }}>
      {qty} {unit}
    </span>
  )
}

/** Dropdown filter dengan kotak pencarian terintegrasi untuk pencarian instan */
function SearchableDropdown({
  label,
  value,
  onChange,
  options,
  placeholder = 'Pilih...',
  minWidth = '130px',
  multi = true,
}: {
  label: string
  value: string[] | string
  onChange: (vals: string[] | string) => void
  options: DropdownOption[]
  placeholder?: string
  minWidth?: string
  multi?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  const selectedCount = Array.isArray(value) ? value.length : value === 'all' ? 0 : 1
  const isAll = selectedCount === 0
  const selectedOption = !Array.isArray(value)
    ? options.find((o) => o.value === value)
    : selectedCount === 1
      ? options.find((o) => value.includes(o.value))
      : undefined
  const displayLabel = isAll
    ? (placeholder || label)
    : selectedOption
      ? selectedOption.label
      : multi
        ? `${label}: ${selectedCount} dipilih`
        : placeholder || label

  useEffect(() => {
    function handleDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', handleDocClick)
    return () => document.removeEventListener('mousedown', handleDocClick)
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q)) ||
        (o.keywords && o.keywords.toLowerCase().includes(q)) ||
        o.value.toLowerCase().includes(q),
    )
  }, [options, query])

  const toggle = (v: string) => {
    if (!multi) {
      onChange(v)
      setOpen(false)
      setQuery('')
      return
    }
    const arr = value as string[]
    if (arr.includes(v)) {
      onChange(arr.filter((x) => x !== v))
    } else {
      onChange([...arr, v])
    }
  }

  return (
    <div ref={ref} style={{ position: 'relative', flex: `1 1 ${minWidth}`, minWidth }}>
      <div
        onClick={() => setOpen(!open)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '4px 8px',
          background: !isAll ? 'var(--accent-soft)' : 'var(--panel)',
          border: !isAll ? '1px solid var(--accent)' : '1px solid var(--border)',
          borderRadius: '6px',
          cursor: 'pointer',
          fontSize: '11.5px',
          height: '29px',
          userSelect: 'none',
          transition: 'all 0.15s ease',
        }}
      >
        <span
          style={{
            fontWeight: !isAll ? 800 : 550,
            color: !isAll ? 'var(--accent)' : 'var(--text)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            marginRight: '4px',
          }}
        >
          {displayLabel}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '3px', flexShrink: 0 }}>
          {!isAll && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onChange((multi ? [] : 'all') as string[] | string)
                setQuery('')
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--muted)',
                cursor: 'pointer',
                fontSize: '11px',
                padding: '0 2px',
                lineHeight: 1,
              }}
              title="Hapus filter"
            >
              ✕
            </button>
          )}
          <span style={{ fontSize: '8.5px', color: 'var(--muted)' }}>{open ? '▲' : '▼'}</span>
        </div>
      </div>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            zIndex: 9999,
            minWidth: '220px',
            maxWidth: '340px',
            width: '100%',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '7px',
            boxShadow: 'var(--shadow-lg)',
            padding: '6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          {/* Kotak Pencarian di Dalam Dropdown */}
          <div style={{ position: 'relative' }}>
            <input
              type="text"
              autoFocus
              placeholder="Ketik untuk cari..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '4px 6px',
                fontSize: '11.5px',
                borderRadius: '4px',
                border: '1px solid var(--border)',
                background: 'var(--bg-soft)',
                color: 'var(--text)',
                outline: 'none',
              }}
            />
          </div>

          {/* Tombol Semua / Reset */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '2px 4px' }}>
            <button
              type="button"
              onClick={() => {
                onChange((multi ? [] : 'all') as string[] | string)
                setQuery('')
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--muted)',
                cursor: 'pointer',
                fontSize: '10.5px',
                fontWeight: 600,
                padding: '2px 4px',
              }}
            >
              ↺ Semua
            </button>
            <span style={{ fontSize: '10px', color: 'var(--muted)' }}>{selectedCount} dipilih</span>
          </div>

          {/* Daftar Pilihan */}
          <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1px' }}>
            {filtered.length === 0 ? (
              <div style={{ padding: '8px', fontSize: '11px', color: 'var(--muted)', textAlign: 'center' }}>
                Tidak ditemukan hasil yang cocok
              </div>
            ) : (
              filtered.map((opt) => {
                const isSelected = Array.isArray(value) ? value.includes(opt.value) : value === opt.value
                return (
                  <div
                    key={opt.value}
                    onClick={() => toggle(opt.value)}
                    style={{
                      padding: '5px 8px',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      fontSize: '11.5px',
                      background: isSelected ? 'var(--accent-soft)' : 'transparent',
                      color: isSelected ? 'var(--accent)' : 'var(--text)',
                      fontWeight: isSelected ? 800 : 500,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '6px',
                    }}
                  >
                    <div>
                      <div>{opt.label}</div>
                      {opt.sublabel && (
                        <div style={{ fontSize: '10px', color: 'var(--muted)', fontWeight: 400 }}>
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    {isSelected && <span style={{ fontSize: '11px', color: 'var(--accent)', fontWeight: 900 }}>✓</span>}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
export type { PlanWithParts } from '../partsCalc'

export default function Parts() {
  const isMobile = useIsMobile(768)
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)
  const { db } = useApp()
  const { canEdit } = useAuth()
  const today = todayISO()

  const [searchParams] = useSearchParams()

  // 1 Baris Filter dengan Searchable Dropdown (multi-select: array kosong = semua)
  const [periodFilter, setPeriodFilter] = useState<string[]>(() => {
    const p = searchParams.get('period')
    return p ? p.split(',').map((x) => x.trim()).filter(Boolean) : []
  })
  const [customerFilter, setCustomerFilter] = useState<string[]>(() => {
    const c = searchParams.get('customer')
    if (!c) return []
    const tokens = c.split(',').map((x) => x.trim()).filter(Boolean)
    const result: string[] = []
    for (const t of tokens) {
      result.push(t)
      const match = db.customers.find(
        (cust) => cust.id === t || cust.name.toLowerCase() === t.toLowerCase() || cust.code.toLowerCase() === t.toLowerCase()
      )
      if (match) {
        if (!result.includes(match.id)) result.push(match.id)
        if (!result.includes(match.name)) result.push(match.name)
      }
    }
    return result
  })
  const [unitModelFilter, setUnitModelFilter] = useState<string[]>(() => {
    const m = searchParams.get('model') || searchParams.get('unitModel')
    return m ? m.split(',').map((x) => x.trim()).filter(Boolean) : []
  })
  const [jobFilter, setJobFilter] = useState<string[]>(() => {
    const j = searchParams.get('job') || searchParams.get('serviceType')
    return j ? j.split(',').map((x) => x.trim()).filter(Boolean) : []
  })
  const [readinessFilter, setReadinessFilter] = useState<string[]>(() => {
    const r = searchParams.get('readiness') || searchParams.get('partStatus')
    return r ? r.split(',').map((x) => x.trim()).filter(Boolean) : []
  })
  const [statusFilter, setStatusFilter] = useState<string[]>(() => {
    const s = searchParams.get('status')
    return s ? s.split(',').map((x) => x.trim()).filter(Boolean) : []
  })
  const [supportFilter, setSupportFilter] = useState<string[]>(() => {
    const sp = searchParams.get('support')
    if (sp === null) return ['bp'] // Default tampilan: By BP (tanggung jawab internal)
    if (sp === 'all' || !sp) return []
    return sp.split(',').map((x) => x.trim()).filter(Boolean)
  })
  const [searchQuery, setSearchQuery] = useState<string>(() => searchParams.get('search') || searchParams.get('q') || '')
  const [monthFilter, setMonthFilter] = useState<string>(() => searchParams.get('month') || '')
  const [yearFilter, setYearFilter] = useState<string>(() => searchParams.get('year') || '')

  // State untuk Fitur Upload & Alokasi Stok SAP (PPLB)
  const [stockUploadModalOpen, setStockUploadModalOpen] = useState(false)
  const [stockUploadFileName, setStockUploadFileName] = useState('')
  const [isProcessingStockFile, setIsProcessingStockFile] = useState(false)
  const [stockSimulationSummary, setStockSimulationSummary] = useState<SimulationSummary | null>(null)
  const stockFileInputRef = useRef<HTMLInputElement>(null)

  // Toggle Tampilan Dashboard Visual (default tampil, bisa ditutup manual)
  const [showDashboard, setShowDashboard] = useState<boolean>(true)

  // Sync state if URL query params change dynamically
  useEffect(() => {
    const p = searchParams.get('period')
    if (p !== null) {
      setPeriodFilter(p ? p.split(',').map((x) => x.trim()).filter(Boolean) : [])
    }
    const c = searchParams.get('customer')
    if (c !== null) {
      const tokens = c ? c.split(',').map((x) => x.trim()).filter(Boolean) : []
      const result: string[] = []
      for (const t of tokens) {
        result.push(t)
        const match = db.customers.find(
          (cust) => cust.id === t || cust.name.toLowerCase() === t.toLowerCase() || cust.code.toLowerCase() === t.toLowerCase()
        )
        if (match) {
          if (!result.includes(match.id)) result.push(match.id)
          if (!result.includes(match.name)) result.push(match.name)
        }
      }
      setCustomerFilter(result)
    }
    const m = searchParams.get('model') || searchParams.get('unitModel')
    if (m !== null) {
      setUnitModelFilter(m ? m.split(',').map((x) => x.trim()).filter(Boolean) : [])
    }
    const j = searchParams.get('job') || searchParams.get('serviceType')
    if (j !== null) {
      setJobFilter(j ? j.split(',').map((x) => x.trim()).filter(Boolean) : [])
    }
    const r = searchParams.get('readiness') || searchParams.get('partStatus')
    if (r !== null) {
      setReadinessFilter(r ? r.split(',').map((x) => x.trim()).filter(Boolean) : [])
    }
    const s = searchParams.get('status')
    if (s !== null) {
      setStatusFilter(s ? s.split(',').map((x) => x.trim()).filter(Boolean) : [])
    }
    const sp = searchParams.get('support')
    if (sp !== null) {
      if (sp === 'all' || !sp) {
        setSupportFilter([])
      } else {
        setSupportFilter(sp.split(',').map((x) => x.trim()).filter(Boolean))
      }
    }
    const q = searchParams.get('search') || searchParams.get('q')
    if (q !== null) {
      setSearchQuery(q)
    }
    const mth = searchParams.get('month')
    if (mth !== null) {
      setMonthFilter(mth)
    }
    const yr = searchParams.get('year')
    if (yr !== null) {
      setYearFilter(yr)
    }
  }, [searchParams, db.customers])

  // Grouping & Sorting: customer | date | route | model | qty | readiness
  const [sortBy, setSortBy] = useState<SortField>('customer')
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  // Accordion state: Grup header default terbuka, list part per unit (plan_*) default tertutup
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<string>>(new Set())
  const [expandedPlanIds, setExpandedPlanIds] = useState<Set<string>>(new Set())

  // Modal edit parts per plan
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null)

  // Bulk edit status kesiapan part (partStatus) — pilih beberapa plan lalu ubah status sekaligus
  const [selectedPlanIds, setSelectedPlanIds] = useState<Set<string>>(new Set())
  const [bulkStatus, setBulkStatus] = useState<PartStatus | ''>('')

  const togglePlanSelection = useCallback((planId: string) => {
    setSelectedPlanIds((prev) => {
      const next = new Set(prev)
      if (next.has(planId)) next.delete(planId)
      else next.add(planId)
      return next
    })
  }, [])

  const clearPlanSelection = useCallback(() => {
    setSelectedPlanIds(new Set())
    setBulkStatus('')
  }, [])

  /** Terapkan status part terpilih ke semua plan yang dicentang — satu kali persist. */
  const applyBulkStatus = useCallback(
    (status: PartStatus) => {
      const ids = [...selectedPlanIds]
      if (ids.length === 0) return
      if (canEdit === false) {
        notify('Mode hanya baca: tidak memiliki izin untuk mengubah data.', 'err')
        return
      }
      const n = updatePlansPartStatus(ids, status)
      notify(`${n} plan diubah ke status ${readinessLabel(status)}`, 'ok')
      clearPlanSelection()
    },
    [selectedPlanIds, clearPlanSelection, canEdit],
  )

  // Mode tampilan: 'customer' (list per cust) | 'pn' (list per PN) | 'struktur' (tree)
  const [viewMode, setViewMode] = useState<'customer' | 'pn' | 'struktur'>('customer')

  // Sorted items from PartsFormatPreview to keep copy/download aligned with screen order
  const [sortedAggPn, setSortedAggPn] = useState<AggregatedPartItem[] | null>(null)
  const [sortedCustomerPlans, setSortedCustomerPlans] = useState<PlanWithParts[] | null>(null)

  const customersById = useMemo(() => new Map(db.customers.map((c) => [c.id, c])), [db.customers])

  // 1. Kalkulasi Kebutuhan Spare Part dari Service Plans yang belum selesai (plan.status !== 'done')
  const plansWithCalculatedParts = useMemo<PlanWithParts[]>(() => {
    return getPlansWithCalculatedParts(db, today)
  }, [db, today])

  // Filter Urgent: plan yang masuk Pusat Alert (overdue + H-7 + H-30 + End Warranty)
  const urgentPlanIds = useMemo(() => {
    const ids = new Set<string>()
    const rem = getReminders(db, today)
    for (const it of rem.overdue) ids.add(it.plan.id)
    for (const it of rem.upcoming7d) ids.add(it.plan.id)
    for (const it of rem.upcoming30d) ids.add(it.plan.id)
    for (const it of rem.endWarrantyAlerts) {
      for (const p of it.openPlans) ids.add(p.id)
      for (const p of it.exceededPlans ?? []) ids.add(p.id)
    }
    return ids
  }, [db, today])

  // 2. Filter Kebutuhan Part — helper yang menerapkan semua filter kecuali satu (untuk cross-filtering options)
  const plansExcluding = useCallback((exclude: 'none' | 'period' | 'customer' | 'model' | 'readiness' | 'status' | 'job' | 'support') => {
    return plansWithCalculatedParts.filter((item) => {
      const { unit, customerDisplayName } = item

      if (exclude !== 'period' && periodFilter.length > 0) {
        if (!matchPeriodFilter(item.effectiveDate, periodFilter, today, item.plan.status, urgentPlanIds, item.plan.id)) return false
      }

      if (exclude !== 'customer' && customerFilter.length > 0) {
        const cid = unit?.customerId
        if (!customerFilter.includes(cid ?? '') && !customerFilter.includes(customerDisplayName)) return false
      }

      if (exclude !== 'model' && unitModelFilter.length > 0) {
        if (!unitModelFilter.includes(item.cleanedModel)) return false
      }

      if (exclude !== 'job' && jobFilter.length > 0) {
        const j = (item.plan.serviceType || item.plan.job || 'PS').trim().toUpperCase()
        if (!jobFilter.includes(j)) return false
      }

      if (exclude !== 'readiness' && readinessFilter.length > 0) {
        if (!readinessFilter.includes(item.readinessKey)) return false
      }

      if (exclude !== 'status' && statusFilter.length > 0) {
        if (!statusFilter.includes(item.statusKey)) return false
      }

      if (exclude !== 'support' && supportFilter.length > 0) {
        const isBp = supportFilter.includes('bp')
        const isCust = supportFilter.includes('customer')
        if (isBp && !isCust) {
          const hasBp = item.parts.length === 0 || item.parts.some((p) => {
            const s = (p.support || '').toLowerCase()
            return !s.includes('customer') || s.includes('bina pertiwi') || s.includes('bp')
          })
          if (!hasBp) return false
        } else if (isCust && !isBp) {
          const hasCust = item.parts.some((p) => (p.support || '').toLowerCase().includes('customer'))
          if (!hasCust) return false
        }
      }

      if (monthFilter && !item.effectiveDate.startsWith(monthFilter)) return false
      if (!monthFilter && yearFilter && !item.effectiveDate.startsWith(yearFilter)) return false

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim()
        const matchCust = (item.customerDisplayName || '').toLowerCase().includes(q)
        const matchModel = (item.unit?.model || item.plan.unitModel || '').toLowerCase().includes(q)
        const matchSerial = (item.unit?.serial || item.plan.serial || '').toLowerCase().includes(q)
        const matchParts = item.parts.some(
          (pt) => (pt.material || '').toLowerCase().includes(q) || (pt.description || '').toLowerCase().includes(q)
        )
        if (!matchCust && !matchModel && !matchSerial && !matchParts) return false
      }

      return true
    })
  }, [plansWithCalculatedParts, periodFilter, customerFilter, unitModelFilter, jobFilter, readinessFilter, statusFilter, supportFilter, searchQuery, monthFilter, yearFilter, urgentPlanIds])

  const filteredPlans = useMemo(() => {
    const base = plansExcluding('none')
    if (supportFilter.length === 0) return base
    const isBp = supportFilter.includes('bp')
    const isCust = supportFilter.includes('customer')
    if (isBp && isCust) return base

    return base
      .map((item) => {
        const filteredParts = item.parts.filter((pt) => {
          const s = (pt.support || '').toLowerCase()
          if (isBp && !isCust) {
            return !s.includes('customer') || s.includes('bina pertiwi') || s.includes('bp')
          }
          if (isCust && !isBp) {
            return s.includes('customer')
          }
          return true
        })
        const totalQty = filteredParts.reduce((sum, p) => sum + p.qty, 0)
        const uniqueSkuCount = new Set(filteredParts.map((p) => p.material)).size
        return {
          ...item,
          parts: filteredParts,
          totalQty,
          uniqueSkuCount,
        }
      })
      .filter((item) => item.parts.length > 0)
  }, [plansExcluding, supportFilter])

  // Total Summary
  const totalFilteredQty = useMemo(() => {
    return filteredPlans.reduce((s, p) => s + p.totalQty, 0)
  }, [filteredPlans])

  const totalFilteredPlans = filteredPlans.length

  const stockPplbEntries = useMemo(() => Object.values(db.stockPplb || {}), [db.stockPplb])
  const totalStockPplbSkus = stockPplbEntries.length
  const totalStockPplbQty = useMemo(() => {
    return stockPplbEntries.reduce((sum, item) => sum + (Number(item.qty) || 0), 0)
  }, [stockPplbEntries])

  const periodCounts = useMemo(() => {
    const base = plansExcluding('period')
    const counts: Record<string, number> = {
      all: base.length,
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
      urgent: 0,
    }
    for (const p of base) {
      if (p.plan.status === 'done') counts.done++
      if (urgentPlanIds.has(p.plan.id)) counts.urgent++
      const b = p.periodBucket === 'beli' ? 'w1' : p.periodBucket
      if (b === 'overdue') counts.overdue++
      else if (b === 'w1' || b === 'thisWeek') counts.w1++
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
  }, [plansExcluding, urgentPlanIds])

  // Opsi Periode Waktu — Overdue, W1, W2, W3, W4, M1, M2, M3
  const periodOptions = useMemo<DropdownOption[]>(() => {
    const buckets: Exclude<PeriodBucket, 'all' | 'beli'>[] = ['done', 'overdue', 'w1', 'w2', 'w3', 'w4', 'm1', 'm2', 'm3', 'm4', 'nextmonth']
    const keywordsMap: Record<string, string> = {
      overdue: 'overdue lewat terlambat past',
      w1: 'minggu 1 m1 minggu ini this week w1',
      thisWeek: 'minggu 1 m1 minggu ini this week w1',
      w2: 'minggu 2 m2 week 2 w2',
      w3: 'minggu 3 m3 week 3 w3',
      w4: 'minggu 4 m4 week 4 w4',
      m1: 'bulan 1 m1 next month',
      m2: 'bulan 2 m2',
      m3: 'bulan 3 m3',
      nextmonth: 'bulan depan bulan depan+ next month nextmonth',
    }
    return buckets.map((b) => ({
      value: b,
      label: PERIOD_BUCKET_LABEL[b],
      sublabel: `${periodCounts[b] ?? 0} plan`,
      keywords: keywordsMap[b],
    }))
  }, [periodCounts])

  // Pre-cache metadata customer agar pencarian alias/inisial instan tanpa kalkulasi ulang berulang
  const customerMetaMap = useMemo(() => {
    return new Map(
      db.customers.map((c) => {
        const aliases = getCustomerAliases(c.name)
        const initials = getCustomerInitials(c.name)
        const aliasStr = aliases.join(' ')
        return [
          c.id,
          {
            value: c.id,
            label: c.name,
            sublabel: `${initials} · ${c.location || c.areaZone || ''}`,
            keywords: `${aliasStr} ${c.code} ${c.name} ${c.areaZone || ''} ${c.location || ''}`,
          },
        ]
      })
    )
  }, [db.customers])

  // Options for SearchableDropdowns (mendukung pencarian nama lengkap, inisial 3 huruf, maupun alias seperti SWP, AKS, AMM, UTT, dll.)
  const customerOptions = useMemo<DropdownOption[]>(() => {
    const list: DropdownOption[] = []
    const base = plansExcluding('customer')
    const custIds = new Set(base.map((p) => p.unit?.customerId).filter(Boolean))
    ;(db.customers || []).forEach((c) => {
      if (custIds.size > 0 && !custIds.has(c.id)) return
      const meta = customerMetaMap.get(c.id)
      if (meta) list.push(meta)
    })
    return list
  }, [db.customers, plansExcluding, customerMetaMap])

  const modelOptions = useMemo<DropdownOption[]>(() => {
    const set = new Set<string>()
    for (const p of plansExcluding('model')) {
      if (p.cleanedModel) set.add(p.cleanedModel)
    }
    const list: DropdownOption[] = []
    Array.from(set)
      .sort()
      .forEach((m) => {
        const clean = m.replace(/[^A-Za-z0-9]/g, ' ')
        list.push({
          value: m,
          label: m,
          keywords: `${clean} ${m}`,
        })
      })
    return list
  }, [plansExcluding])

  const readinessOptions = useMemo<DropdownOption[]>(() => {
    const counts = new Map<string, number>()
    for (const p of plansExcluding('readiness')) {
      const r = p.readinessKey
      counts.set(r, (counts.get(r) ?? 0) + 1)
    }
    const states: { v: string; l: string; kw: string }[] = [
      { v: 'ready', l: '🟢 Ready (Siap)', kw: 'ready siap ok 100%' },
      { v: 'partial', l: '🟡 Partial (Sebagian)', kw: 'partial sebagian' },
      { v: 'not-ready', l: '🔴 Not Ready (Belum Siap)', kw: 'not ready belum siap pending' },
      { v: 'by-customer', l: '🔵 By Customer (Disediakan Cust)', kw: 'by customer cust sediakan sendiri' },
    ]
    return states
      .filter((s) => (counts.get(s.v) ?? 0) > 0)
      .map((s) => ({
        value: s.v,
        label: s.l,
        sublabel: `${counts.get(s.v) ?? 0} plan`,
        keywords: s.kw,
      }))
  }, [plansExcluding])

  const jobOptions = useMemo<DropdownOption[]>(() => {
    const counts = new Map<string, number>()
    for (const p of plansExcluding('job')) {
      const j = (p.plan.serviceType || p.plan.job || 'PS').trim().toUpperCase()
      counts.set(j, (counts.get(j) ?? 0) + 1)
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([job, count]) => ({
        value: job,
        label: `🛠️ ${job}`,
        sublabel: `${count} plan`,
        keywords: job,
      }))
  }, [plansExcluding])

  const statusOptions = useMemo<DropdownOption[]>(() => {
    const counts = new Map<string, number>()
    for (const p of plansExcluding('status')) {
      const k = p.statusKey
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    const keys: PlanStatusKey[] = ['overdue', 'planned', 'in-progress', 'done']
    return keys
      .filter((k) => (counts.get(k) ?? 0) > 0)
      .map((k) => ({
        value: k,
        label: STATUS_LABEL[k],
        sublabel: `${counts.get(k) ?? 0} plan`,
        keywords: STATUS_LABEL[k],
      }))
  }, [plansExcluding])

  const supportOptions = useMemo<DropdownOption[]>(() => {
    const plans = plansExcluding('support')
    let bpCount = 0
    let custCount = 0
    for (const p of plans) {
      const hasBp = p.parts.length === 0 || p.parts.some((pt) => {
        const s = (pt.support || '').toLowerCase()
        return !s.includes('customer') || s.includes('bina pertiwi') || s.includes('bp')
      })
      if (hasBp) bpCount++
      const hasCust = p.parts.some((pt) => (pt.support || '').toLowerCase().includes('customer'))
      if (hasCust) custCount++
    }
    return [
      { value: 'bp', label: '🛡️ Support By BP', sublabel: `${bpCount} plan`, keywords: 'bina pertiwi bp' },
      { value: 'customer', label: '🤝 By Customer', sublabel: `${custCount} plan`, keywords: 'customer cust' },
    ]
  }, [plansExcluding])

  const activePeriodLabel = useMemo(() => {
    if (periodFilter.length === 0 || periodFilter.includes('all')) return 'Semua Periode'
    return periodFilter
      .map((p) => {
        if (p.startsWith('range:') || p.includes('..')) {
          const clean = p.replace(/^range:/, '')
          const [start, end] = clean.split('..')
          return `${fmt(start)} s/d ${fmt(end)}`
        }
        return PERIOD_BUCKET_LABEL[p as keyof typeof PERIOD_BUCKET_LABEL] || p
      })
      .join(', ')
  }, [periodFilter])

  const activeSupportLabel = useMemo(() => {
    if (supportFilter.length === 0) return 'Semua Support'
    if (supportFilter.includes('bp') && !supportFilter.includes('customer')) return 'Support By BP Saja'
    if (supportFilter.includes('customer') && !supportFilter.includes('bp')) return 'By Customer Saja'
    return 'BP & Customer'
  }, [supportFilter])

  // Handler Alokasi Stok SAP (PPLB) ke Plan Servis Terdekat
  const handleStockFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengunggah stok.', 'err')
      return
    }
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''

    if (!file.name.match(/\.(xlsx|xls)$/i)) {
      notify('Format file tidak didukung. Harap pilih file Excel (.xlsx atau .xls).', 'err')
      return
    }

    setIsProcessingStockFile(true)
    try {
      const buffer = await file.arrayBuffer()
      const wb = XLSX.read(buffer, { type: 'array' })
      if (!wb.SheetNames || wb.SheetNames.length === 0) {
        notify('File Excel kosong atau tidak memiliki lembar kerja.', 'err')
        return
      }

      const sheet = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' })
      if (rows.length === 0) {
        notify('Tidak ada baris data dalam file Excel.', 'err')
        return
      }

      // 1. Ekstrak stok PPLB
      const stockMap = new Map<string, { qty: number; description: string; uom: string }>()
      let totalPplbStockQty = 0

      for (const r of rows) {
        const sLoc = String(r['Storage location'] || r['Storage Location'] || r['SLoc'] || r['sloc'] || '').trim().toUpperCase()
        // Kunci operasional Palembang: HANYA PPLB yang dihitung stoknya!
        if (sLoc !== 'PPLB') continue

        const mat = String(r['Material'] || r['Part Number'] || r['Material Number'] || '').trim().toUpperCase()
        if (!mat) continue

        const desc = String(r['Material Description'] || r['Description'] || '').trim()
        const qtyRaw = Number(r['Quantity'] || r['Qty'] || 0)
        const qty = isNaN(qtyRaw) ? 0 : qtyRaw
        const uom = String(r['UoM'] || r['Unit'] || 'PC').trim()

        if (stockMap.has(mat)) {
          const prev = stockMap.get(mat)!
          prev.qty += qty
          if (!prev.description && desc) prev.description = desc
        } else {
          stockMap.set(mat, { qty, description: desc, uom })
        }
        totalPplbStockQty += qty
      }

      if (stockMap.size === 0) {
        notify('Tidak ditemukan data stok untuk Storage Location "PPLB" dalam file ini.', 'err')
        return
      }

      // 2. Target plans: ambil dari filteredPlans (sudah tersaring periode & filter aktif)
      // Urutkan berdasarkan tanggal terdekat (FIFO / chronological)
      const targetPlans = [...filteredPlans].sort((a, b) => {
        const da = a.effectiveDate || a.plan.plannedDate || ''
        const db = b.effectiveDate || b.plan.plannedDate || ''
        return da.localeCompare(db)
      })

      if (targetPlans.length === 0) {
        notify('Tidak ada Service Plan yang masuk dalam filter periode aktif saat ini.', 'err')
        return
      }

      // 3. Simulasi alokasi stok ke plan
      const virtualStock = new Map<string, number>()
      for (const [mat, data] of stockMap.entries()) {
        virtualStock.set(mat, data.qty)
      }

      const totalNeededPerMaterial = new Map<string, { needed: number; description: string; uom: string }>()
      const simulationPlans: SimulationPlanResult[] = []
      let readyCount = 0
      let partialCount = 0
      let notReadyCount = 0
      let unchangedCount = 0

      for (const item of targetPlans) {
        const { plan, parts } = item
        // Filter part: Part yang bersumber dari Bina Pertiwi (bukan By Customer)
        const relevantParts = parts.filter((pt) => {
          const sup = (pt.support || '').toLowerCase()
          if (sup.includes('customer')) return false
          return true
        })

        const stKey = standardJobKey(plan.serviceType || plan.job)
        const isStandardPeriodic = ['FGC', 'PS1', 'PS2', 'PS3'].includes(stKey)

        // PROTEKSI PLAN MANUAL NON-PERIODIK (BUKAN FGC-PS3):
        // Jika plan adalah pekerjaan di luar servis berkala standar dan statusnya sudah diatur manual,
        // pertahankan status manual dari user (jangan ditimpa).
        if (!isStandardPeriodic && plan.partStatus) {
          const manualSt = plan.partStatus as PartStatus
          if (manualSt === 'ready' || manualSt === 'by-customer') readyCount++
          else if (manualSt === 'partial') partialCount++
          else notReadyCount++

          unchangedCount++

          // Deduct virtualStock if any parts match
          for (const pt of relevantParts) {
            const matKey = pt.material.trim().toUpperCase()
            const needed = pt.qty || 1
            const currentAvail = virtualStock.get(matKey) || 0
            if (currentAvail >= needed) {
              virtualStock.set(matKey, currentAvail - needed)
            } else if (currentAvail > 0) {
              virtualStock.set(matKey, 0)
            }
          }

          simulationPlans.push({
            planId: plan.id,
            customer: item.customerDisplayName,
            model: item.cleanedModel,
            serial: item.unit?.serial || plan.serial || '—',
            date: item.effectiveDate || plan.plannedDate,
            job: plan.serviceType || plan.job || 'Servis',
            oldStatus: manualSt,
            newStatus: manualSt,
            totalPartsNeeded: relevantParts.length,
            partsFulfilled: relevantParts.length,
            missingParts: [],
          })
          continue
        }

        if (relevantParts.length === 0) {
          const oldSt = (plan.partStatus as PartStatus) || 'not-ready'
          const newSt: PartStatus = parts.length === 0 ? 'ready' : 'by-customer'
          if (newSt === 'ready' || newSt === 'by-customer') readyCount++
          if (newSt === oldSt) unchangedCount++

          simulationPlans.push({
            planId: plan.id,
            customer: item.customerDisplayName,
            model: item.cleanedModel,
            serial: item.unit?.serial || plan.serial || '—',
            date: item.effectiveDate || plan.plannedDate,
            job: plan.serviceType || plan.job || 'Servis',
            oldStatus: oldSt,
            newStatus: newSt,
            totalPartsNeeded: 0,
            partsFulfilled: 0,
            missingParts: [],
          })
          continue
        }

        let fulfilledCount = 0
        const missing: { material: string; description: string; needed: number; allocated: number }[] = []

        for (const pt of relevantParts) {
          const matKey = pt.material.trim().toUpperCase()
          const needed = pt.qty || 1
          const uom = pt.uom || 'PC'

          const globalRec = totalNeededPerMaterial.get(matKey) || { needed: 0, description: pt.description, uom }
          globalRec.needed += needed
          totalNeededPerMaterial.set(matKey, globalRec)

          const currentAvail = virtualStock.get(matKey) || 0
          if (currentAvail >= needed) {
            virtualStock.set(matKey, currentAvail - needed)
            fulfilledCount++
          } else if (currentAvail > 0) {
            virtualStock.set(matKey, 0)
            missing.push({
              material: pt.material,
              description: pt.description,
              needed,
              allocated: currentAvail,
            })
          } else {
            missing.push({
              material: pt.material,
              description: pt.description,
              needed,
              allocated: 0,
            })
          }
        }

        let newStatus: PartStatus = 'not-ready'
        if (fulfilledCount === relevantParts.length) {
          newStatus = 'ready'
          readyCount++
        } else if (fulfilledCount > 0 || missing.some((m) => m.allocated > 0)) {
          newStatus = 'partial'
          partialCount++
        } else {
          newStatus = 'not-ready'
          notReadyCount++
        }

        const oldStatus = (plan.partStatus as PartStatus) || 'not-ready'
        if (oldStatus === newStatus) unchangedCount++

        simulationPlans.push({
          planId: plan.id,
          customer: item.customerDisplayName,
          model: item.cleanedModel,
          serial: item.unit?.serial || plan.serial || '—',
          date: item.effectiveDate || plan.plannedDate,
          job: plan.serviceType || plan.job || 'Servis',
          oldStatus,
          newStatus,
          totalPartsNeeded: relevantParts.length,
          partsFulfilled: fulfilledCount,
          missingParts: missing,
        })
      }

      // Hitung defisit (Shortage)
      const shortages: SimulationShortage[] = []
      for (const [mat, rec] of totalNeededPerMaterial.entries()) {
        const stockInfo = stockMap.get(mat)
        const stockPplb = stockInfo?.qty || 0
        if (stockPplb < rec.needed) {
          shortages.push({
            material: mat,
            description: rec.description || stockInfo?.description || '',
            totalNeeded: rec.needed,
            stockPplb,
            deficit: rec.needed - stockPplb,
            uom: rec.uom || stockInfo?.uom || 'PC',
          })
        }
      }
      shortages.sort((a, b) => b.deficit - a.deficit)

      const matchedSkus = new Set<string>()
      for (const [mat] of stockMap.entries()) {
        if (totalNeededPerMaterial.has(mat)) matchedSkus.add(mat)
      }

      // 1. Simpan seluruh data stok fisik PPLB ke database secara permanen
      const stockRecords: Record<string, StockItem> = {}
      for (const [mat, data] of stockMap.entries()) {
        stockRecords[mat] = {
          material: mat,
          description: data.description,
          qty: data.qty,
          uom: data.uom,
          storageLocation: 'PPLB',
          plant: 'PLB',
          sourceFile: file.name,
        }
      }
      saveStockPplb(stockRecords, file.name)

      // 2. Terapkan otomatis status part readiness ke service plans di database
      let updatedPlanCount = 0
      if (simulationPlans.length > 0) {
        const statusMapToApply: Record<string, PartStatus> = {}
        for (const sp of simulationPlans) {
          statusMapToApply[sp.planId] = sp.newStatus
        }
        updatedPlanCount = updatePlansPartStatusMap(statusMapToApply)
      }

      setStockUploadFileName(file.name)
      setStockSimulationSummary({
        totalTargetPlans: targetPlans.length,
        readyCount,
        partialCount,
        notReadyCount,
        unchangedCount,
        totalMatchedSku: matchedSkus.size,
        totalPplbStockQty,
        plans: simulationPlans,
        shortages,
      })
      setStockUploadModalOpen(true)

      notify(
        `✅ Berhasil mengupdate data stok PPLB (${stockMap.size} SKU, ${totalPplbStockQty} pcs) & status kesiapan ${updatedPlanCount} plan!`,
        'ok'
      )
    } catch (err: any) {
      notify(`Gagal memproses file Excel: ${err.message}`, 'err')
    } finally {
      setIsProcessingStockFile(false)
    }
  }

  const handleApplyStockStatus = (statusMap: Record<string, PartStatus>) => {
    if (canEdit === false) {
      notify('Mode hanya baca: tidak memiliki izin untuk mengubah data.', 'err')
      return
    }
    const count = updatePlansPartStatusMap(statusMap)
    notify(`Berhasil memperbarui status kesiapan part pada ${count} Service Plan berdasarkan stok PPLB!`, 'ok')
  }

  const sortOptions = useMemo<DropdownOption[]>(() => [
    { value: 'customer', label: '🏢 Nama Customer' },
    { value: 'date', label: '📅 Tanggal Plan' },
    { value: 'route', label: '🛣️ Rute / Zona Wilayah' },
    { value: 'model', label: '🚜 Model Unit' },
    { value: 'qty', label: '📦 Total Qty Terbanyak' },
    { value: 'readiness', label: '🚦 Kesiapan Part' },
  ], [])

  const activeFiltersCount = [
    periodFilter.length > 0,
    customerFilter.length > 0,
    unitModelFilter.length > 0,
    jobFilter.length > 0,
    readinessFilter.length > 0,
    supportFilter.length > 0,
    searchQuery.trim().length > 0,
    Boolean(monthFilter),
    Boolean(yearFilter),
    statusFilter.length > 0,
  ].filter(Boolean).length

  const resetAllFilters = () => {
    setPeriodFilter([])
    setCustomerFilter([])
    setUnitModelFilter([])
    setJobFilter([])
    setReadinessFilter([])
    setSupportFilter([])
    setSearchQuery('')
    setStatusFilter([])
    setMonthFilter('')
    setYearFilter('')
  }

  // Accordion toggle helpers:
  // - List part per unit (plan_*) default TERTUTUP, terbuka saat ada di expandedPlanIds
  // - Grup header (cust_*, date_*, zone_*, model_*) default TERBUKA, tertutup saat ada di collapsedGroupIds
  const isCollapsed = (id: string): boolean => {
    if (id.startsWith('plan_')) {
      return !expandedPlanIds.has(id)
    }
    return collapsedGroupIds.has(id)
  }

  const toggleCollapse = (id: string) => {
    if (id.startsWith('plan_')) {
      setExpandedPlanIds((prev) => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
    } else {
      setCollapsedGroupIds((prev) => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
    }
  }


  // Generator nama file Excel yang dinamis & informatif sesuai filter yang sedang aktif
  const getDownloadFilename = useCallback(
    (type: 'By_Customer' | 'By_PartNumber') => {
      const parts: string[] = ['Kebutuhan_Part']

      // 1. Filter Customer
      if (customerFilter.length === 1) {
        const custId = customerFilter[0]
        const c = customersById.get(custId)
        const raw = c?.name || custId
        const clean = raw
          .replace(/^(PT|CV|UD|TBK|KSU|KUD)\.?\s+/i, '')
          .replace(/[\\/:*?"<>|.]/g, '')
          .trim()
          .replace(/\s+/g, '_')
        if (clean) parts.push(clean)
      } else if (customerFilter.length > 1) {
        parts.push(`${customerFilter.length}_Customer`)
      }

      // 2. Filter Model Unit
      if (unitModelFilter.length === 1) {
        const clean = unitModelFilter[0]
          .replace(/[\\/:*?"<>|.]/g, '')
          .trim()
          .replace(/\s+/g, '_')
        if (clean) parts.push(clean)
      } else if (unitModelFilter.length > 1 && unitModelFilter.length <= 2) {
        parts.push(unitModelFilter.map((m) => m.replace(/[^A-Za-z0-9]/g, '')).join('_'))
      } else if (unitModelFilter.length > 2) {
        parts.push(`${unitModelFilter.length}_Model`)
      }

      // 3. Filter Periode
      if (periodFilter.length === 1) {
        const p = periodFilter[0]
        const pMap: Record<string, string> = {
          overdue: 'Overdue',
          beli: 'Minggu_1',
          thisWeek: 'Minggu_1',
          w2: 'Minggu_2',
          w3: 'Minggu_3',
          w4: 'Minggu_4',
          nextmonth: 'Bulan_Depan',
          later: 'Nanti',
        }
        parts.push(pMap[p] || p)
      } else if (periodFilter.length > 1) {
        parts.push(`${periodFilter.length}_Periode`)
      }

      // 4. Filter Kesiapan (Readiness)
      if (readinessFilter.length === 1) {
        const r = readinessFilter[0]
        const rMap: Record<string, string> = {
          ready: 'Ready',
          partial: 'Partial',
          'not-ready': 'Not_Ready',
          'by-customer': 'By_Customer_Status',
        }
        parts.push(rMap[r] || r)
      } else if (readinessFilter.length > 1) {
        parts.push(`${readinessFilter.length}_Readiness`)
      }

      // 5. Filter Status Servis
      if (statusFilter.length === 1) {
        const s = statusFilter[0]
        const sMap: Record<string, string> = {
          planned: 'Planned',
          done: 'Done',
          'in-progress': 'In_Progress',
          overdue: 'Overdue',
        }
        parts.push(sMap[s] || s)
      } else if (statusFilter.length > 1) {
        parts.push(`${statusFilter.length}_Status`)
      }

      // 6. Format tipe download (By_Customer / By_PartNumber)
      parts.push(type)

      // 7. Tanggal ekspor
      parts.push(today)

      return `${parts.join('_')}.xlsx`
    },
    [customerFilter, customersById, unitModelFilter, periodFilter, readinessFilter, statusFilter, today]
  )
  // GROUPING COMPUTATIONS SESUAI SORT BY
  // -------------------------------------------------------------

  // 1. DATE GROUPING (Tanggal Plan ➔ Customer ➔ Model Unit ➔ PN List)
  const dateGroups = useMemo(() => {
    if (sortBy !== 'date') return []
    const map = new Map<string, PlanWithParts[]>()
    for (const p of filteredPlans) {
      const d = p.effectiveDate
      const list = map.get(d) ?? []
      list.push(p)
      map.set(d, list)
    }
    const dates = Array.from(map.keys()).sort((a, b) => (sortDir === 'asc' ? a.localeCompare(b) : b.localeCompare(a)))
    return dates.map((d) => {
      const items = map.get(d) || []
      const totalQty = items.reduce((s, p) => s + p.totalQty, 0)
      const uniqueSkus = new Set(items.flatMap((p) => p.parts.map((pt) => pt.material))).size
      // Sub-group by customer
      const custMap = new Map<string, PlanWithParts[]>()
      for (const it of items) {
        const cKey = it.customerDisplayName
        const cList = custMap.get(cKey) ?? []
        cList.push(it)
        custMap.set(cKey, cList)
      }
      const customers = Array.from(custMap.entries()).map(([cName, cPlans]) => ({
        customerName: cName,
        plans: cPlans,
        totalQty: cPlans.reduce((s, p) => s + p.totalQty, 0),
        zone: cPlans[0]?.zone || '—',
      }))
      return {
        date: d,
        formattedDate: formatIndoFullDate(d),
        horizon: horizonFor(d, today),
        plans: items,
        customers,
        totalQty,
        uniqueSkus,
      }
    })
  }, [filteredPlans, sortBy, sortDir, today])

  // 2. ROUTE / ZONE GROUPING (Zona Wilayah ➔ Customer ➔ Model Unit ➔ PN List)
  const routeGroups = useMemo(() => {
    if (sortBy !== 'route') return []
    const map = new Map<string, PlanWithParts[]>()
    for (const p of filteredPlans) {
      const z = p.zone
      const list = map.get(z) ?? []
      list.push(p)
      map.set(z, list)
    }
    const zones = Array.from(map.keys()).sort((a, b) => {
      const sA = getRouteSortScore(a)
      const sB = getRouteSortScore(b)
      const cmp = sA - sB || a.localeCompare(b)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return zones.map((z) => {
      const items = map.get(z) || []
      const totalQty = items.reduce((s, p) => s + p.totalQty, 0)
      const uniqueSkus = new Set(items.flatMap((p) => p.parts.map((pt) => pt.material))).size
      const custMap = new Map<string, PlanWithParts[]>()
      for (const it of items) {
        const cKey = it.customerDisplayName
        const cList = custMap.get(cKey) ?? []
        cList.push(it)
        custMap.set(cKey, cList)
      }
      const customers = Array.from(custMap.entries()).map(([cName, cPlans]) => ({
        customerName: cName,
        plans: cPlans,
        totalQty: cPlans.reduce((s, p) => s + p.totalQty, 0),
        zone: z,
      }))
      return {
        zoneName: z,
        plans: items,
        customers,
        totalQty,
        uniqueSkus,
      }
    })
  }, [filteredPlans, sortBy, sortDir])

  // 3. MODEL GROUPING (Model Unit ➔ Customer & SN ➔ PN List)
  const modelGroups = useMemo(() => {
    if (sortBy !== 'model') return []
    const map = new Map<string, PlanWithParts[]>()
    for (const p of filteredPlans) {
      const m = cleanModel(p.unit?.model || p.plan.unitModel) || 'Unit Umum'
      const list = map.get(m) ?? []
      list.push(p)
      map.set(m, list)
    }
    const models = Array.from(map.keys()).sort((a, b) => (sortDir === 'asc' ? a.localeCompare(b) : b.localeCompare(a)))
    return models.map((m) => {
      const items = map.get(m) || []
      const totalQty = items.reduce((s, p) => s + p.totalQty, 0)
      const uniqueSkus = new Set(items.flatMap((p) => p.parts.map((pt) => pt.material))).size
      return {
        modelName: m,
        plans: items,
        totalQty,
        uniqueSkus,
      }
    })
  }, [filteredPlans, sortBy, sortDir])

  // 4. CUSTOMER GROUPING (Customer ➔ Model Unit | Serial Number ➔ PN List)
  const customerGroups = useMemo(() => {
    if (sortBy === 'date' || sortBy === 'route' || sortBy === 'model') return []
    const map = new Map<string, PlanWithParts[]>()
    for (const p of filteredPlans) {
      const c = p.customerDisplayName
      const list = map.get(c) ?? []
      list.push(p)
      map.set(c, list)
    }
    const list = Array.from(map.entries()).map(([custName, items]) => {
      const first = items[0]
      const custId = first.customer?.id || custName
      const location = first.customer?.location || first.unit?.location || first.plan.location || '—'
      const zone = first.zone
      const rawParts = items.flatMap((it) =>
        it.parts.map((p) => ({
          ...p,
          id: p.id || '',
          servicePlanId: it.plan.id,
          requiredDate: it.effectiveDate,
        } as PartRequirement)),
      )
      const aggregated = aggregateLines(rawParts)
      const totalQty = aggregated.reduce((s, p) => s + p.qty, 0)
      const uniqueSkuCount = aggregated.length
      let readyCount = 0
      let partialCount = 0
      let notReadyCount = 0
      items.forEach((it) => {
        const s = it.plan.partStatus
        if (s === 'ready') readyCount++
        else if (s === 'partial') partialCount++
        else notReadyCount++
      })
      return {
        customerId: custId,
        customerName: custName,
        zone,
        location,
        plans: items,
        allParts: aggregated,
        totalQty,
        uniqueSkuCount,
        readyCount,
        partialCount,
        notReadyCount,
      }
    })

    list.sort((a, b) => {
      let cmp = 0
      if (sortBy === 'customer') {
        cmp = a.customerName.localeCompare(b.customerName)
      } else if (sortBy === 'qty') {
        cmp = b.totalQty - a.totalQty
      } else if (sortBy === 'readiness') {
        cmp = b.readyCount - a.readyCount
      }
      return sortDir === 'asc' ? cmp : -cmp
    })
    return list
  }, [filteredPlans, sortBy, sortDir])

  // -------------------------------------------------------------
  // PAGINATION & VIEWPORT OPTIMIZATION
  // -------------------------------------------------------------
  const [page, setPage] = useState<number>(1)
  const [pageSize, setPageSize] = useState<number | 'all'>(25)

  // Reset pagination ke halaman 1 saat filter atau sort berubah
  useEffect(() => {
    setPage(1)
  }, [periodFilter, customerFilter, unitModelFilter, jobFilter, readinessFilter, statusFilter, searchQuery, sortBy, sortDir, viewMode])

  const paginatedDateGroups = useMemo(() => {
    if (pageSize === 'all') return dateGroups
    const start = (page - 1) * pageSize
    return dateGroups.slice(start, start + pageSize)
  }, [dateGroups, page, pageSize])

  const paginatedRouteGroups = useMemo(() => {
    if (pageSize === 'all') return routeGroups
    const start = (page - 1) * pageSize
    return routeGroups.slice(start, start + pageSize)
  }, [routeGroups, page, pageSize])

  const paginatedModelGroups = useMemo(() => {
    if (pageSize === 'all') return modelGroups
    const start = (page - 1) * pageSize
    return modelGroups.slice(start, start + pageSize)
  }, [modelGroups, page, pageSize])

  const paginatedCustomerGroups = useMemo(() => {
    if (pageSize === 'all') return customerGroups
    const start = (page - 1) * pageSize
    return customerGroups.slice(start, start + pageSize)
  }, [customerGroups, page, pageSize])

  const { activeTotalCount, activeItemLabel, activeSubLabel } = useMemo(() => {
    if (sortBy === 'date') {
      const visiblePlans = paginatedDateGroups.reduce((s, g) => s + g.plans.length, 0)
      return {
        activeTotalCount: dateGroups.length,
        activeItemLabel: 'Tanggal Plan',
        activeSubLabel: `(${visiblePlans} Unit di halaman ini)`,
      }
    }
    if (sortBy === 'route') {
      const visiblePlans = paginatedRouteGroups.reduce((s, g) => s + g.plans.length, 0)
      return {
        activeTotalCount: routeGroups.length,
        activeItemLabel: 'Zona Wilayah',
        activeSubLabel: `(${visiblePlans} Unit di halaman ini)`,
      }
    }
    if (sortBy === 'model') {
      const visiblePlans = paginatedModelGroups.reduce((s, g) => s + g.plans.length, 0)
      return {
        activeTotalCount: modelGroups.length,
        activeItemLabel: 'Model Unit',
        activeSubLabel: `(${visiblePlans} Unit di halaman ini)`,
      }
    }
    const visiblePlans = paginatedCustomerGroups.reduce((s, g) => s + g.plans.length, 0)
    return {
      activeTotalCount: customerGroups.length,
      activeItemLabel: 'Customer',
      activeSubLabel: `(${visiblePlans} Unit di halaman ini)`,
    }
  }, [sortBy, dateGroups.length, routeGroups.length, modelGroups.length, customerGroups.length, paginatedDateGroups, paginatedRouteGroups, paginatedModelGroups, paginatedCustomerGroups])

  const expandAll = () => {
    setCollapsedGroupIds(new Set())
    const allPlans = new Set<string>()
    // Buka hanya plan pada halaman aktif agar browser tetap ringan dan tidak freeze
    if (sortBy === 'date') {
      ;(paginatedDateGroups || []).forEach((d) => (d.plans || []).forEach((p) => allPlans.add(`plan_${p.plan.id}`)))
    } else if (sortBy === 'route') {
      ;(paginatedRouteGroups || []).forEach((r) => (r.plans || []).forEach((p) => allPlans.add(`plan_${p.plan.id}`)))
    } else if (sortBy === 'model') {
      ;(paginatedModelGroups || []).forEach((m) => (m.plans || []).forEach((p) => allPlans.add(`plan_${p.plan.id}`)))
    } else {
      ;(paginatedCustomerGroups || []).forEach((c) => (c.plans || []).forEach((p) => allPlans.add(`plan_${p.plan.id}`)))
    }
    setExpandedPlanIds(allPlans)
  }

  const collapseAll = () => {
    const allGroups = new Set<string>()
    filteredPlans.forEach((p) => {
      allGroups.add(`cust_${p.customerDisplayName}`)
      allGroups.add(`date_${p.effectiveDate}`)
      allGroups.add(`date_${p.effectiveDate}__cust_${p.customerDisplayName}`)
      allGroups.add(`zone_${p.zone}`)
      allGroups.add(`zone_${p.zone}__cust_${p.customerDisplayName}`)
      allGroups.add(`model_${p.cleanedModel}`)
    })
    setCollapsedGroupIds(allGroups)
    setExpandedPlanIds(new Set())
  }

  return (
    <div>
      {/* 1. TOPBAR & EXPORT TOOLS */}
      <header
        className="topbar"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          padding: isMobile ? '8px 12px' : '10px 24px',
          alignItems: 'stretch',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            width: '100%',
          }}
        >
          {!isMobile && (
            <div>
              <h1 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0, fontSize: '18px' }}>
                <span>📦</span> Spare Part
              </h1>
            </div>
          )}

          {/* 1 BARIS TERPADU: Sub Menu, Toggle Diagram, Upload Stok, Salin, Download */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
              marginLeft: isMobile ? undefined : 'auto',
            }}
          >
            {/* 3-Way View Mode Switcher: List per Cust vs 📦 List per PN vs 🌳 Struktur */}
            <div
              style={{
                display: 'inline-flex',
                background: 'var(--bg-soft)',
                padding: '3px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                flexWrap: 'nowrap',
                gap: '2px',
              }}
            >
              <button
                type="button"
                onClick={() => setViewMode('customer')}
                style={{
                  padding: isMobile ? '5px 9px' : '5px 12px',
                  minWidth: isMobile ? undefined : '96px',
                  justifyContent: 'center',
                  fontSize: '12px',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  background: viewMode === 'customer' ? 'var(--panel)' : 'transparent',
                  color: viewMode === 'customer' ? 'var(--accent)' : 'var(--muted)',
                  boxShadow: viewMode === 'customer' ? 'var(--shadow-xs)' : 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
                title="Tampilan daftar kebutuhan per Customer & Unit (List per Cust)"
              >
                <span>List per Cust</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode('pn')}
                style={{
                  padding: isMobile ? '5px 9px' : '5px 12px',
                  minWidth: isMobile ? undefined : '96px',
                  justifyContent: 'center',
                  fontSize: '12px',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  background: viewMode === 'pn' ? 'var(--panel)' : 'transparent',
                  color: viewMode === 'pn' ? 'var(--accent)' : 'var(--muted)',
                  boxShadow: viewMode === 'pn' ? 'var(--shadow-xs)' : 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
                title="Tampilan rekap agregat per SKU / Part Number (List per PN)"
              >
                <span>📦</span>
                <span>List per PN</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode('struktur')}
                style={{
                  padding: isMobile ? '5px 9px' : '5px 12px',
                  minWidth: isMobile ? undefined : '96px',
                  justifyContent: 'center',
                  fontSize: '12px',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  background: viewMode === 'struktur' ? 'var(--panel)' : 'transparent',
                  color: viewMode === 'struktur' ? 'var(--accent)' : 'var(--muted)',
                  boxShadow: viewMode === 'struktur' ? 'var(--shadow-xs)' : 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
                title="Tampilan navigasi hierarki pohon (Customer/Tanggal/Zona/Model)"
              >
                <span>🌳</span>
                <span>Struktur</span>
              </button>
            </div>

            {/* Toggle Button Dashboard Diagram */}
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setShowDashboard((prev) => !prev)}
              style={{
                fontSize: '12px',
                padding: '5px 10px',
                minWidth: isMobile ? undefined : '165px',
                justifyContent: 'center',
                fontWeight: 700,
                gap: '5px',
                borderRadius: '7px',
                borderColor: showDashboard ? 'var(--accent)' : 'var(--border)',
                color: showDashboard ? 'var(--accent)' : 'var(--muted)',
                background: showDashboard ? 'var(--accent-soft)' : 'transparent',
                display: 'inline-flex',
                alignItems: 'center',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
              title={showDashboard ? 'Sembunyikan Diagram Visual' : 'Tampilkan Diagram Visual'}
            >
              <span>{showDashboard ? (isMobile ? '📊' : '📊 Sembunyikan Diagram') : (isMobile ? '📈' : '📈 Tampilkan Diagram')}</span>
            </button>

            {/* Tombol Upload File Excel Stok SAP (PPLB) */}
            {canEdit && (
              <>
                <input
                  ref={stockFileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  style={{ display: 'none' }}
                  onChange={handleStockFileUpload}
                />
                <button
                  type="button"
                  className="btn small ghost"
                  disabled={isProcessingStockFile}
                  onClick={() => stockFileInputRef.current?.click()}
                  style={{
                    padding: '5px 9px',
                    fontSize: '12px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    fontWeight: 700,
                    color: 'var(--accent)',
                    borderColor: 'var(--accent)',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                  }}
                  title="Upload file stok SAP (PartSer.XLSX) untuk otomatis mengupdate data stok gudang PPLB dan kesiapan part"
                >
                  <IconUpload size={13} />
                  <span>{isProcessingStockFile ? 'Memproses…' : (isMobile ? 'Upload' : 'Upload Stok')}</span>
                </button>
              </>
            )}


            {/* Tombol Salin (Copy) & Download (Excel) — Selalu tampil fix di semua mode */}
            <PartsCopyDropdown
              plans={filteredPlans}
              sortedAggPn={sortedAggPn}
              sortedCustomerPlans={sortedCustomerPlans}
              label="Salin"
              buttonClassName="btn small"
              buttonStyle={{
                padding: '5px 9px',
                fontSize: '12px',
                fontWeight: 700,
              }}
              align="right"
              formatMode={viewMode === 'pn' ? 'pn' : 'customer'}
            />
            <PartsDownloadDropdown
              plans={filteredPlans}
              sortedAggPn={sortedAggPn}
              sortedCustomerPlans={sortedCustomerPlans}
              today={today}
              label={isMobile ? 'Excel' : 'Download'}
              getFilename={getDownloadFilename}
              disabled={filteredPlans.length === 0}
              buttonClassName="btn small primary"
              buttonStyle={{
                padding: '5px 11px',
                fontSize: '12px',
                fontWeight: 700,
              }}
              align="right"
              formatMode={viewMode === 'pn' ? 'pn' : 'customer'}
            />
          </div>
        </div>

        {/* Bulk Edit Status Spare Part — muncul saat ada plan terpilih (multiple choice) */}
        {selectedPlanIds.size > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: isMobile ? '6px' : '10px',
              flexWrap: 'wrap',
              width: '100%',
              padding: '7px 10px',
              borderRadius: '8px',
              border: '1px solid var(--accent)',
              background: 'var(--accent-soft)',
              boxSizing: 'border-box',
            }}
          >
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--accent)' }}>
              ✅ {selectedPlanIds.size} plan dipilih
            </span>
            <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
              Ubah status spare part sekaligus:
            </span>
            <select
              className="select"
              value={bulkStatus}
              onChange={(e) => {
                const v = e.target.value as PartStatus | ''
                setBulkStatus(v)
                if (v) applyBulkStatus(v)
              }}
              style={{ fontSize: '11.5px', height: '28px', minWidth: '160px', fontWeight: 700 }}
              title="Pilih status lalu langsung diterapkan ke semua plan terpilih"
            >
              <option value="">— Pilih status —</option>
              <option value="ready">🟢 Ready (Siap)</option>
              <option value="partial">🟡 Partial (Sebagian)</option>
              <option value="not-ready">🔴 Not Ready (Belum Siap)</option>
              <option value="by-customer">🔵 By Customer (Disediakan Cust)</option>
            </select>
            <button
              type="button"
              className="btn small ghost"
              style={{ fontSize: '11px', color: 'var(--danger)', borderColor: 'var(--danger-border)', padding: '3px 8px' }}
              onClick={clearPlanSelection}
            >
              ✕ Batal
            </button>
          </div>
        )}
      </header>

      <div className="content">
        {/* 2. SATU BARIS FILTER & SEARCH DENGAN MULTI-PARAMETER */}
        {isMobile ? (
          <div style={{ marginBottom: '12px' }}>
            <div className="mobile-filter-bar" style={{ gap: 6 }}>
              <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                <input
                  type="text"
                  placeholder="Cari PN, Deskripsi..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '4px 22px 4px 10px',
                    fontSize: '11.5px',
                    borderRadius: '8px',
                    border: searchQuery ? '1px solid var(--accent)' : '1px solid var(--border)',
                    background: searchQuery ? 'var(--accent-soft)' : 'var(--panel)',
                    color: 'var(--text)',
                    height: '34px',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    style={{
                      position: 'absolute',
                      right: '6px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: 'var(--muted)',
                      cursor: 'pointer',
                      fontSize: '11px',
                      padding: '2px',
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>

              <button
                type="button"
                className={`mobile-filter-toggle ${mobileFilterOpen || activeFiltersCount > 0 ? 'active' : ''}`}
                onClick={() => setMobileFilterOpen((o) => !o)}
                style={{ height: '34px' }}
              >
                <span>🌪️ Filter</span>
                {activeFiltersCount > 0 && (
                  <span
                    style={{
                      background: 'var(--accent)',
                      color: '#fff',
                      padding: '1px 5px',
                      borderRadius: 10,
                      fontSize: 10,
                      fontWeight: 800,
                    }}
                  >
                    {activeFiltersCount}
                  </span>
                )}
              </button>

              {activeFiltersCount > 0 && (
                <button
                  type="button"
                  className="btn small ghost"
                  style={{
                    color: 'var(--danger)',
                    borderColor: 'var(--danger-border)',
                    fontSize: '11px',
                    height: '34px',
                    padding: '0 6px',
                    flexShrink: 0,
                  }}
                  onClick={resetAllFilters}
                  title="Reset semua filter"
                >
                  ↺
                </button>
              )}
            </div>

            {mobileFilterOpen && (
              <div className="mobile-filter-drawer">
                <PeriodFilterPicker
                  label="📅 Periode"
                  placeholder="📅 Periode"
                  value={periodFilter}
                  onChange={(vals) => setPeriodFilter(vals)}
                  counts={periodCounts}
                  style={{ width: '100%' }}
                />
                <SearchableDropdown
                  label="🏢 Customer"
                  value={customerFilter}
                  onChange={(vals) => setCustomerFilter(vals as string[])}
                  options={customerOptions}
                  placeholder="🏢 Customer"
                  minWidth="100%"
                />
                <SearchableDropdown
                  label="🚜 Unit"
                  value={unitModelFilter}
                  onChange={(vals) => setUnitModelFilter(vals as string[])}
                  options={modelOptions}
                  placeholder="🚜 Unit"
                  minWidth="100%"
                />
                <SearchableDropdown
                  label="🛠️ Pekerjaan"
                  value={jobFilter}
                  onChange={(vals) => setJobFilter(vals as string[])}
                  options={jobOptions}
                  placeholder="🛠️ Pekerjaan"
                  minWidth="100%"
                />
                <SearchableDropdown
                  label="🚦 Readiness"
                  value={readinessFilter}
                  onChange={(vals) => setReadinessFilter(vals as string[])}
                  options={readinessOptions}
                  placeholder="🚦 Readiness"
                  minWidth="100%"
                />
                <SearchableDropdown
                  label="🎯 Status"
                  value={statusFilter}
                  onChange={(vals) => setStatusFilter(vals as string[])}
                  options={statusOptions}
                  placeholder="🎯 Status"
                  minWidth="100%"
                />
                <SearchableDropdown
                  label="🛡️ Support"
                  value={supportFilter}
                  onChange={(vals) => setSupportFilter(vals as string[])}
                  options={supportOptions}
                  placeholder="🛡️ Support"
                  minWidth="100%"
                />
              </div>
            )}
          </div>
        ) : (
          <div className="panel" style={{ padding: '7px 10px', marginBottom: '14px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                flexWrap: 'wrap',
              }}
            >
              {/* Quick Text Search Bar */}
              <div style={{ position: 'relative', flex: '1 1 120px', minWidth: '100px' }}>
                <input
                  type="text"
                  placeholder="Cari PN, Cust, Unit..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '4px 8px',
                    fontSize: '11.5px',
                    borderRadius: '6px',
                    border: searchQuery ? '1px solid var(--accent)' : '1px solid var(--border)',
                    background: searchQuery ? 'var(--accent-soft)' : 'var(--bg-soft)',
                    color: 'var(--text)',
                    height: '29px',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    style={{
                      position: 'absolute',
                      right: '6px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: 'var(--muted)',
                      cursor: 'pointer',
                      fontSize: '11px',
                      padding: '2px',
                    }}
                    title="Hapus pencarian"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Filter: 📅 Periode */}
              <PeriodFilterPicker
                label="📅 Periode"
                placeholder="📅 Periode"
                value={periodFilter}
                onChange={(vals) => setPeriodFilter(vals)}
                counts={periodCounts}
                style={{ flex: '1 1 95px', minWidth: '90px' }}
              />

              {/* Filter: 🏢 Customer */}
              <SearchableDropdown
                label="🏢 Customer"
                value={customerFilter}
                onChange={(vals) => setCustomerFilter(vals as string[])}
                options={customerOptions}
                placeholder="🏢 Customer"
                minWidth="105px"
              />

              {/* Filter: 🚜 Unit */}
              <SearchableDropdown
                label="🚜 Unit"
                value={unitModelFilter}
                onChange={(vals) => setUnitModelFilter(vals as string[])}
                options={modelOptions}
                placeholder="🚜 Unit"
                minWidth="85px"
              />

              {/* Filter: 🛠️ Pekerjaan */}
              <SearchableDropdown
                label="🛠️ Pekerjaan"
                value={jobFilter}
                onChange={(vals) => setJobFilter(vals as string[])}
                options={jobOptions}
                placeholder="🛠️ Pekerjaan"
                minWidth="90px"
              />

              {/* Filter: 🚦 Readiness */}
              <SearchableDropdown
                label="🚦 Readiness"
                value={readinessFilter}
                onChange={(vals) => setReadinessFilter(vals as string[])}
                options={readinessOptions}
                placeholder="🚦 Readiness"
                minWidth="90px"
              />

              {/* Filter: 🎯 Status */}
              <SearchableDropdown
                label="🎯 Status"
                value={statusFilter}
                onChange={(vals) => setStatusFilter(vals as string[])}
                options={statusOptions}
                placeholder="🎯 Status"
                minWidth="80px"
              />

              {/* Filter: 🛡️ Support */}
              <SearchableDropdown
                label="🛡️ Support"
                value={supportFilter}
                onChange={(vals) => setSupportFilter(vals as string[])}
                options={supportOptions}
                placeholder="🛡️ Support"
                minWidth="85px"
              />

              {/* Filter Waktu Aktif dari Dashboard */}
              {(monthFilter || yearFilter) && (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: 'var(--accent-soft)',
                    border: '1px solid var(--accent)',
                    borderRadius: '6px',
                    padding: '2px 7px',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--accent)',
                    height: '29px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  <span>📅 {monthFilter ? `Bln ${monthFilter}` : `Thn ${yearFilter}`}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMonthFilter('')
                      setYearFilter('')
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--accent)',
                      cursor: 'pointer',
                      fontSize: '11px',
                      padding: 0,
                      lineHeight: 1,
                    }}
                    title="Hapus filter waktu"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Reset Filter Button */}
              {activeFiltersCount > 0 && (
                <div style={{ flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn small ghost"
                    style={{
                      color: 'var(--danger)',
                      borderColor: 'var(--danger-border)',
                      fontSize: '11px',
                      height: '29px',
                      padding: '0 8px',
                      whiteSpace: 'nowrap',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      fontWeight: 700,
                    }}
                    onClick={resetAllFilters}
                    title="Kembalikan semua filter ke awal"
                  >
                    ↺ Reset ({activeFiltersCount})
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. DASHBOARD DIAGRAMS (KESIAPAN PART & BREAKDOWN) */}
        {showDashboard && (
          <PartsDashboardCharts
            plans={filteredPlans}
            allPlansCount={plansWithCalculatedParts.length}
            readinessFilter={readinessFilter}
            onReadinessFilterChange={setReadinessFilter}
            customerFilter={customerFilter}
            onCustomerFilterChange={setCustomerFilter}
            periodFilter={periodFilter}
            onPeriodFilterChange={setPeriodFilter}
            jobFilter={jobFilter}
            onJobFilterChange={setJobFilter}
            onResetFilters={resetAllFilters}
            hasActiveFilters={activeFiltersCount > 0}
            today={today}
            urgentPlanIds={urgentPlanIds}
          />
        )}

        {/* 3. HIERARKI MULTI-LEVEL DINAMIS (MODE STRUKTUR) */}
        {viewMode === 'struktur' && (
        <div className="table-card" style={{ borderRadius: '8px', overflow: 'hidden' }}>
          {/* Header Summary & Expand/Collapse All */}
          <div
            style={{
              padding: '8px 14px',
              background: 'var(--panel-2)',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text)' }}>
              🌳 Struktur Kebutuhan Part · Mode Urutan: <b>{sortOptions.find((o) => o.value === sortBy)?.label}</b> ({totalFilteredPlans} Unit ·{' '}
              <span style={{ color: 'var(--accent)', fontWeight: 800 }}>{totalFilteredQty.toLocaleString()} pcs Total Part</span>)
            </div>

            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  const isAll = filteredPlans.length > 0 && filteredPlans.every((p) => selectedPlanIds.has(p.plan.id))
                  if (isAll) {
                    setSelectedPlanIds(new Set())
                  } else {
                    setSelectedPlanIds(new Set(filteredPlans.map((p) => p.plan.id)))
                  }
                }}
                style={{ fontSize: '11px', padding: '2px 8px' }}
                title={
                  filteredPlans.length > 0 && filteredPlans.every((p) => selectedPlanIds.has(p.plan.id))
                    ? 'Batalkan semua pilihan'
                    : `Pilih semua ${filteredPlans.length} plan untuk bulk edit`
                }
              >
                {filteredPlans.length > 0 && filteredPlans.every((p) => selectedPlanIds.has(p.plan.id))
                  ? '☑️ Batal Pilih'
                  : `☑️ Pilih Semua (${filteredPlans.length})`}
              </button>
              <button
                type="button"
                className="btn small ghost"
                onClick={expandAll}
                style={{ fontSize: '11px', padding: '2px 8px' }}
              >
                📂 Buka Semua
              </button>
              <button
                type="button"
                className="btn small ghost"
                onClick={collapseAll}
                style={{ fontSize: '11px', padding: '2px 8px' }}
              >
                📁 Tutup Semua
              </button>
            </div>
          </div>

          {/* Tree Container */}
          <div style={{ padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {filteredPlans.length === 0 ? (
              <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--muted)', fontSize: '12.5px' }}>
                Tidak ada data kebutuhan spare part yang sesuai dengan filter.
              </div>
            ) : sortBy === 'date' ? (
              /* ============================================================== */
              /* 1. TAMPILAN BERDASARKAN TANGGAL PLAN (Tanggal -> Customer -> Model Unit -> PN) */
              /* ============================================================== */
              paginatedDateGroups.map((dateGrp) => {
                const dateKey = `date_${dateGrp.date}`
                const isDateCollapsed = isCollapsed(dateKey)

                return (
                  <div
                    key={dateKey}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: '6px',
                      background: 'var(--panel)',
                      overflow: 'hidden',
                    }}
                  >
                    {/* LEVEL 1: TANGGAL PLAN */}
                    <div
                      onClick={() => toggleCollapse(dateKey)}
                      style={{
                        padding: '7px 10px',
                        background: 'var(--bg-soft)',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '6px',
                        userSelect: 'none',
                        borderBottom: isDateCollapsed ? 'none' : '1px solid var(--border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '10px', color: 'var(--accent)', width: '14px', textAlign: 'center', fontWeight: 800 }}>
                          {isDateCollapsed ? '▶' : '▼'}
                        </span>
                        <span style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text)' }}>
                          📅 {dateGrp.formattedDate}
                        </span>
                        <span style={{ fontSize: '11px', color: 'var(--muted)', background: 'var(--panel)', padding: '1px 5px', borderRadius: '3px', border: '1px solid var(--border)' }}>
                          {dateGrp.horizon}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} onClick={(e) => e.stopPropagation()}>
                        <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text)' }}>
                          🏢 {dateGrp.customers.length} Customer · 🚜 {dateGrp.plans.length} Unit
                        </span>
                        <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--accent)' }}>
                          📦 {dateGrp.totalQty} pcs ({dateGrp.uniqueSkus} SKU)
                        </span>
                        <PartsCopyDropdown
                          plans={dateGrp.plans}
                          title={`Tanggal: ${dateGrp.formattedDate}`}
                          label="Salin"
                          buttonClassName="btn small ghost"
                          buttonStyle={{ fontSize: '10.5px', padding: '1px 6px' }}
                          align="right"
                          formatMode="pn"
                        />
                      </div>
                    </div>

                    {/* LEVEL 2: DAFTAR CUSTOMER PADA TANGGAL TERSEBUT */}
                    {!isDateCollapsed && (
                      <div style={{ margin: '4px 6px 6px 16px', padding: '4px 0 4px 12px', display: 'flex', flexDirection: 'column', gap: '6px', borderLeft: '2.5px solid var(--accent)' }}>
                        {dateGrp.customers.map((cItem) => {
                          const custKey = `date_${dateGrp.date}__cust_${cItem.customerName}`
                          const isCustCollapsed = isCollapsed(custKey)
                          const theme = getCustomerTheme(cItem.customerName)
                          const initials = getCustomerInitials(cItem.customerName)

                          return (
                            <div
                              key={custKey}
                              style={{
                                border: '1px solid var(--border)',
                                borderRadius: '5px',
                                background: 'var(--panel-2)',
                                overflow: 'hidden',
                              }}
                            >
                              {/* LEVEL 2 HEADER: NAMA CUSTOMER */}
                              <div
                                onClick={() => toggleCollapse(custKey)}
                                style={{
                                  padding: '5px 8px',
                                  background: theme.bgLight,
                                  cursor: 'pointer',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: '6px',
                                  borderBottom: isCustCollapsed ? 'none' : '1px solid var(--border)',
                                  userSelect: 'none',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '9.5px', color: theme.accent, width: '12px', textAlign: 'center', fontWeight: 800 }}>
                                    {isCustCollapsed ? '▶' : '▼'}
                                  </span>
                                  <span
                                    style={{
                                      minWidth: '24px',
                                      height: '18px',
                                      padding: '0 3px',
                                      borderRadius: '3px',
                                      background: theme.accent,
                                      color: '#fff',
                                      fontSize: '8.5px',
                                      fontWeight: 800,
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                  >
                                    {initials}
                                  </span>
                                  <span style={{ fontWeight: 800, fontSize: '12.5px', color: theme.textLight }}>
                                    {cItem.customerName}
                                  </span>
                                  <span style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
                                    📍 {cItem.zone}
                                  </span>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text)' }}>
                                    🚜 {cItem.plans.length} Unit
                                  </span>
                                  <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)' }}>
                                    📦 {cItem.totalQty} pcs
                                  </span>
                                </div>
                              </div>

                              {/* LEVEL 3 & 4: MODEL UNIT & DAFTAR PART */}
                              {!isCustCollapsed && (
                                <div style={{ margin: '6px 8px 8px 38px', padding: '4px 0 4px 12px', display: 'flex', flexDirection: 'column', gap: '6px', borderLeft: `2px solid ${theme.accent}` }}>
                                  {cItem.plans.map((pItem) => {
                                    const planKey = `plan_${pItem.plan.id}`
                                    const isPlanCollapsed = isCollapsed(planKey)
                                    const rBadge = readinessBadge(pItem.plan.partStatus)
                                    const jTone = jobTone(pItem.plan.serviceType || pItem.plan.job)
                                    const modelUnit = cleanModel(pItem.unit?.model || pItem.plan.unitModel) || 'Unit'
                                    const serialNumber = pItem.unit?.serial || pItem.plan.serial || 'SN'

                                    return (
                                      <div key={pItem.plan.id} style={{ border: '1px solid var(--border)', borderRadius: '4px', background: 'var(--panel)', overflow: 'hidden' }}>
                                        {/* LEVEL 3: MODEL UNIT | SERIAL NUMBER */}
                                        <div
                                          onClick={() => toggleCollapse(planKey)}
                                          style={{
                                            padding: '4px 6px',
                                            background: 'var(--bg-soft)',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            flexWrap: 'wrap',
                                            gap: '4px',
                                            borderBottom: isPlanCollapsed ? 'none' : '1px solid var(--border)',
                                            userSelect: 'none',
                                          }}
                                        >
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                            <PlanSelectCheckbox
                                              checked={selectedPlanIds.has(pItem.plan.id)}
                                              onToggle={() => togglePlanSelection(pItem.plan.id)}
                                            />
                                            <span style={{ fontSize: '9px', color: 'var(--muted)', width: '10px', textAlign: 'center' }}>
                                              {isPlanCollapsed ? '▶' : '▼'}
                                            </span>
                                            <span style={{ fontWeight: 800, fontSize: '12px', color: 'var(--text)' }}>
                                              🚜 {modelUnit} <span style={{ color: 'var(--muted)' }}>|</span> {serialNumber}
                                            </span>
                                            <Badge tone={jTone}>{pItem.plan.serviceType || pItem.plan.job}</Badge>
                                          </div>

                                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                                            <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--accent)' }}>
                                              {pItem.parts.length} PN ({pItem.totalQty} pcs)
                                            </span>
                                            <span
                                              style={{
                                                fontSize: '9.5px',
                                                fontWeight: 700,
                                                padding: '1px 4px',
                                                borderRadius: '3px',
                                                background: pItem.plan.partStatus === 'ready' ? 'var(--good-soft)' : pItem.plan.partStatus === 'partial' ? 'var(--warn-soft)' : 'var(--danger-soft)',
                                                color: rBadge.color,
                                              }}
                                            >
                                              ● {rBadge.label}
                                            </span>
                                            <PartsCopyDropdown
                                              plans={[pItem]}
                                              mode="unit"
                                              unitInfo={{
                                                model: modelUnit,
                                                serial: serialNumber,
                                                job: pItem.plan.serviceType || pItem.plan.job || 'Servis',
                                                date: fmt(pItem.effectiveDate),
                                                customer: pItem.customerDisplayName,
                                              }}
                                              label="Salin"
                                              buttonClassName="btn small ghost"
                                              buttonStyle={{ fontSize: '9.5px', padding: '1px 4px' }}
                                              align="right"
                                              formatMode="pn"
                                            />
                                            <button
                                              type="button"
                                              className="btn small ghost"
                                              style={{ fontSize: '9.5px', padding: '1px 4px' }}
                                              onClick={() => setEditingPlanId(pItem.plan.id)}
                                            >
                                              ✏️ Edit
                                            </button>
                                          </div>
                                        </div>

                                        {/* LEVEL 4: PN LIST */}
                                        {!isPlanCollapsed && (
                                          <div style={{ padding: '4px 6px 4px 16px', background: 'var(--panel)', borderLeft: '2px dashed var(--border)' }}>
                                            <table className="data" style={{ width: 'auto', maxWidth: '100%', fontSize: '11px', border: 'none' }}>
                                              <thead>
                                                <tr style={{ background: 'var(--bg-soft)' }}>
                                                  <th style={{ width: 'auto', whiteSpace: 'nowrap', textAlign: 'center', padding: '2px 4px' }}>No</th>
                                                  <th style={{ width: 'auto', whiteSpace: 'nowrap', padding: '2px 14px' }}>Part Number (PN)</th>
                                                  <th style={{ width: 'auto', whiteSpace: 'nowrap', padding: '2px 14px' }}>Description</th>
                                                  <th style={{ width: 'auto', whiteSpace: 'nowrap', textAlign: 'center', padding: '2px 4px' }}>Qty Required</th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                {pItem.parts.length === 0 ? (
                                                  <tr>
                                                    <td colSpan={4} style={{ padding: '8px 14px', fontSize: '11px', color: 'var(--muted)', fontStyle: 'italic' }}>
                                                      ⚠️ PN belum tersedia untuk model ini di Service Matrix.
                                                    </td>
                                                  </tr>
                                                ) : (
                                                pItem.parts.map((p, pIdx) => (
                                                  <tr key={`${pItem.plan.id}-${p.material}-${pIdx}`}>
                                                    <td style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '10px', padding: '3px 4px', whiteSpace: 'nowrap' }}>{pIdx + 1}</td>
                                                    <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--accent)', padding: '3px 14px', whiteSpace: 'nowrap' }}>{p.material}</td>
                                                    <td style={{ padding: '3px 14px', whiteSpace: 'nowrap' }}>{p.description}</td>
                                                    <td style={{ textAlign: 'center', padding: '3px 4px', whiteSpace: 'nowrap' }}>{renderQtyBadge(p.qty, p.uom)}</td>
                                                  </tr>
                                                ))
                                                )}
                                              </tbody>
                                            </table>
                                          </div>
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
                  </div>
                )
              })
            ) : sortBy === 'route' ? (
              /* ============================================================== */
              /* 2. TAMPILAN BERDASARKAN RUTE / ZONA WILAYAH (Zona -> Customer -> Model Unit -> PN) */
              /* ============================================================== */
              paginatedRouteGroups.map((zoneGrp) => {
                const zoneKey = `zone_${zoneGrp.zoneName}`
                const isZoneCollapsed = isCollapsed(zoneKey)

                return (
                  <div key={zoneKey} style={{ border: '1px solid var(--border)', borderRadius: '6px', background: 'var(--panel)', overflow: 'hidden' }}>
                    {/* LEVEL 1: ZONA WILAYAH */}
                    <div
                      onClick={() => toggleCollapse(zoneKey)}
                      style={{
                        padding: '7px 10px',
                        background: 'var(--bg-soft)',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '6px',
                        userSelect: 'none',
                        borderBottom: isZoneCollapsed ? 'none' : '1px solid var(--border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '10px', color: 'var(--accent)', width: '14px', textAlign: 'center', fontWeight: 800 }}>
                          {isZoneCollapsed ? '▶' : '▼'}
                        </span>
                        <span style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text)' }}>
                          📍 {zoneGrp.zoneName}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} onClick={(e) => e.stopPropagation()}>
                        <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text)' }}>
                          🏢 {zoneGrp.customers.length} Customer · 🚜 {zoneGrp.plans.length} Unit
                        </span>
                        <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--accent)' }}>
                          📦 {zoneGrp.totalQty} pcs ({zoneGrp.uniqueSkus} SKU)
                        </span>
                        <PartsCopyDropdown
                          plans={zoneGrp.plans}
                          title={`Zona: ${zoneGrp.zoneName}`}
                          label="Salin"
                          buttonClassName="btn small ghost"
                          buttonStyle={{ fontSize: '10.5px', padding: '1px 6px' }}
                          align="right"
                          formatMode="pn"
                        />
                      </div>
                    </div>

                    {/* LEVEL 2: CUSTOMER DI ZONA TERSEBUT */}
                    {!isZoneCollapsed && (
                      <div style={{ margin: '4px 6px 6px 16px', padding: '4px 0 4px 12px', display: 'flex', flexDirection: 'column', gap: '6px', borderLeft: '2.5px solid var(--accent)' }}>
                        {zoneGrp.customers.map((cItem) => {
                          const custKey = `zone_${zoneGrp.zoneName}__cust_${cItem.customerName}`
                          const isCustCollapsed = isCollapsed(custKey)
                          const theme = getCustomerTheme(cItem.customerName)
                          const initials = getCustomerInitials(cItem.customerName)

                          return (
                            <div key={custKey} style={{ border: '1px solid var(--border)', borderRadius: '5px', background: 'var(--panel-2)', overflow: 'hidden' }}>
                              <div
                                onClick={() => toggleCollapse(custKey)}
                                style={{
                                  padding: '5px 8px',
                                  background: theme.bgLight,
                                  cursor: 'pointer',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: '6px',
                                  borderBottom: isCustCollapsed ? 'none' : '1px solid var(--border)',
                                  userSelect: 'none',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <span style={{ fontSize: '9.5px', color: theme.accent, width: '12px', textAlign: 'center', fontWeight: 800 }}>
                                    {isCustCollapsed ? '▶' : '▼'}
                                  </span>
                                  <span style={{ minWidth: '24px', height: '18px', padding: '0 3px', borderRadius: '3px', background: theme.accent, color: '#fff', fontSize: '8.5px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    {initials}
                                  </span>
                                  <span style={{ fontWeight: 800, fontSize: '12.5px', color: theme.textLight }}>
                                    {cItem.customerName}
                                  </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text)' }}>
                                    🚜 {cItem.plans.length} Unit
                                  </span>
                                  <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)' }}>
                                    📦 {cItem.totalQty} pcs
                                  </span>
                                </div>
                              </div>

                              {!isCustCollapsed && (
                                <div style={{ margin: '6px 8px 8px 38px', padding: '4px 0 4px 12px', display: 'flex', flexDirection: 'column', gap: '6px', borderLeft: `2px solid ${theme.accent}` }}>
                                  {cItem.plans.map((pItem) => {
                                    const planKey = `plan_${pItem.plan.id}`
                                    const isPlanCollapsed = isCollapsed(planKey)
                                    const rBadge = readinessBadge(pItem.plan.partStatus)
                                    const jTone = jobTone(pItem.plan.serviceType || pItem.plan.job)
                                    const modelUnit = cleanModel(pItem.unit?.model || pItem.plan.unitModel) || 'Unit'
                                    const serialNumber = pItem.unit?.serial || pItem.plan.serial || 'SN'

                                    return (
                                      <div key={pItem.plan.id} style={{ border: '1px solid var(--border)', borderRadius: '4px', background: 'var(--panel)', overflow: 'hidden' }}>
                                        <div
                                          onClick={() => toggleCollapse(planKey)}
                                          style={{
                                            padding: '4px 6px',
                                            background: 'var(--bg-soft)',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            flexWrap: 'wrap',
                                            gap: '4px',
                                            borderBottom: isPlanCollapsed ? 'none' : '1px solid var(--border)',
                                            userSelect: 'none',
                                          }}
                                        >
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                            <PlanSelectCheckbox
                                              checked={selectedPlanIds.has(pItem.plan.id)}
                                              onToggle={() => togglePlanSelection(pItem.plan.id)}
                                            />
                                            <span style={{ fontSize: '9px', color: 'var(--muted)', width: '10px', textAlign: 'center' }}>
                                              {isPlanCollapsed ? '▶' : '▼'}
                                            </span>
                                            <span style={{ fontWeight: 800, fontSize: '12px', color: 'var(--text)' }}>
                                              🚜 {modelUnit} <span style={{ color: 'var(--muted)' }}>|</span> {serialNumber}
                                            </span>
                                            <Badge tone={jTone}>{pItem.plan.serviceType || pItem.plan.job}</Badge>
                                            <span style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
                                              📅 {fmt(pItem.effectiveDate)}
                                            </span>
                                          </div>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                                            <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--accent)' }}>
                                              {pItem.parts.length} PN ({pItem.totalQty} pcs)
                                            </span>
                                            <PartsCopyDropdown
                                              plans={[pItem]}
                                              mode="unit"
                                              unitInfo={{
                                                model: modelUnit,
                                                serial: serialNumber,
                                                job: pItem.plan.serviceType || pItem.plan.job || 'Servis',
                                                date: fmt(pItem.effectiveDate),
                                                customer: pItem.customerDisplayName,
                                              }}
                                              label="Salin"
                                              buttonClassName="btn small ghost"
                                              buttonStyle={{ fontSize: '9.5px', padding: '1px 4px' }}
                                              align="right"
                                              formatMode="pn"
                                            />
                                            <button
                                              type="button"
                                              className="btn small ghost"
                                              style={{ fontSize: '9.5px', padding: '1px 4px' }}
                                              onClick={() => setEditingPlanId(pItem.plan.id)}
                                            >
                                              ✏️ Edit
                                            </button>
                                          </div>
                                        </div>

                                        {!isPlanCollapsed && (
                                          <div style={{ padding: '4px 6px 4px 16px', background: 'var(--panel)', borderLeft: '2px dashed var(--border)' }}>
                                            <table className="data" style={{ width: 'auto', maxWidth: '100%', fontSize: '11px', border: 'none' }}>
                                              <thead>
                                                <tr style={{ background: 'var(--bg-soft)' }}>
                                                  <th style={{ width: 'auto', whiteSpace: 'nowrap', textAlign: 'center', padding: '2px 4px' }}>No</th>
                                                  <th style={{ width: 'auto', whiteSpace: 'nowrap', padding: '2px 14px' }}>Part Number (PN)</th>
                                                  <th style={{ width: 'auto', whiteSpace: 'nowrap', padding: '2px 14px' }}>Description</th>
                                                  <th style={{ width: 'auto', whiteSpace: 'nowrap', textAlign: 'center', padding: '2px 4px' }}>Qty Required</th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                {pItem.parts.length === 0 ? (
                                                  <tr>
                                                    <td colSpan={4} style={{ padding: '8px 14px', fontSize: '11px', color: 'var(--muted)', fontStyle: 'italic' }}>
                                                      ⚠️ PN belum tersedia untuk model ini di Service Matrix.
                                                    </td>
                                                  </tr>
                                                ) : (
                                                pItem.parts.map((p, pIdx) => (
                                                  <tr key={`${pItem.plan.id}-${p.material}-${pIdx}`}>
                                                    <td style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '10px', padding: '3px 4px', whiteSpace: 'nowrap' }}>{pIdx + 1}</td>
                                                    <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--accent)', padding: '3px 14px', whiteSpace: 'nowrap' }}>{p.material}</td>
                                                    <td style={{ padding: '3px 14px', whiteSpace: 'nowrap' }}>{p.description}</td>
                                                    <td style={{ textAlign: 'center', padding: '3px 4px', whiteSpace: 'nowrap' }}>{renderQtyBadge(p.qty, p.uom)}</td>
                                                  </tr>
                                                ))
                                                )}
                                              </tbody>
                                            </table>
                                          </div>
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
                  </div>
                )
              })
            ) : sortBy === 'model' ? (
              /* ============================================================== */
              /* 3. TAMPILAN BERDASARKAN MODEL UNIT (Model -> Customer & SN -> PN) */
              /* ============================================================== */
              paginatedModelGroups.map((modGrp) => {
                const modKey = `model_${modGrp.modelName}`
                const isModCollapsed = isCollapsed(modKey)

                return (
                  <div key={modKey} style={{ border: '1px solid var(--border)', borderRadius: '6px', background: 'var(--panel)', overflow: 'hidden' }}>
                    <div
                      onClick={() => toggleCollapse(modKey)}
                      style={{
                        padding: '7px 10px',
                        background: 'var(--bg-soft)',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '6px',
                        userSelect: 'none',
                        borderBottom: isModCollapsed ? 'none' : '1px solid var(--border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '10px', color: 'var(--accent)', width: '14px', textAlign: 'center', fontWeight: 800 }}>
                          {isModCollapsed ? '▶' : '▼'}
                        </span>
                        <span style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text)' }}>
                          🚜 {modGrp.modelName}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} onClick={(e) => e.stopPropagation()}>
                        <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text)' }}>
                          {modGrp.plans.length} Unit Terencana
                        </span>
                        <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--accent)' }}>
                          📦 {modGrp.totalQty} pcs ({modGrp.uniqueSkus} SKU)
                        </span>
                        <PartsCopyDropdown
                          plans={modGrp.plans}
                          title={`Model: ${modGrp.modelName}`}
                          label="Salin"
                          buttonClassName="btn small ghost"
                          buttonStyle={{ fontSize: '10.5px', padding: '1px 6px' }}
                          align="right"
                          formatMode="pn"
                        />
                      </div>
                    </div>

                    {!isModCollapsed && (
                      <div style={{ padding: '6px 8px 6px 18px', display: 'flex', flexDirection: 'column', gap: '6px', borderLeft: '3px solid var(--accent)' }}>
                        {modGrp.plans.map((pItem) => {
                          const planKey = `plan_${pItem.plan.id}`
                          const isPlanCollapsed = isCollapsed(planKey)
                          const rBadge = readinessBadge(pItem.plan.partStatus)
                          const jTone = jobTone(pItem.plan.serviceType || pItem.plan.job)
                          const serialNumber = pItem.unit?.serial || pItem.plan.serial || 'SN'
                          const theme = getCustomerTheme(pItem.customerDisplayName)

                          return (
                            <div key={pItem.plan.id} style={{ border: '1px solid var(--border)', borderRadius: '4px', background: 'var(--panel)', overflow: 'hidden' }}>
                              <div
                                onClick={() => toggleCollapse(planKey)}
                                style={{
                                  padding: '4px 6px',
                                  background: 'var(--bg-soft)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: '4px',
                                  borderBottom: isPlanCollapsed ? 'none' : '1px solid var(--border)',
                                  userSelect: 'none',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <PlanSelectCheckbox
                                    checked={selectedPlanIds.has(pItem.plan.id)}
                                    onToggle={() => togglePlanSelection(pItem.plan.id)}
                                  />
                                  <span style={{ fontSize: '9px', color: 'var(--muted)', width: '10px', textAlign: 'center' }}>
                                    {isPlanCollapsed ? '▶' : '▼'}
                                  </span>
                                  <span style={{ fontWeight: 800, fontSize: '12px', color: theme.accent }}>
                                    🏢 {pItem.customerDisplayName}
                                  </span>
                                  <span style={{ fontSize: '11.5px', color: 'var(--text)', fontWeight: 700 }}>
                                    SN: {serialNumber}
                                  </span>
                                  <Badge tone={jTone}>{pItem.plan.serviceType || pItem.plan.job}</Badge>
                                  <span style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
                                    📅 {fmt(pItem.effectiveDate)}
                                  </span>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                                  <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--accent)' }}>
                                    {pItem.parts.length} PN ({pItem.totalQty} pcs)
                                  </span>
                                  <span
                                    style={{
                                      fontSize: '9.5px',
                                      fontWeight: 700,
                                      padding: '1px 4px',
                                      borderRadius: '3px',
                                      background: pItem.plan.partStatus === 'ready' ? 'var(--good-soft)' : pItem.plan.partStatus === 'partial' ? 'var(--warn-soft)' : 'var(--danger-soft)',
                                      color: rBadge.color,
                                    }}
                                  >
                                    ● {rBadge.label}
                                  </span>
                                  <PartsCopyDropdown
                                    plans={[pItem]}
                                    mode="unit"
                                    unitInfo={{
                                      model: modGrp.modelName,
                                      serial: serialNumber,
                                      job: pItem.plan.serviceType || pItem.plan.job || 'Servis',
                                      date: fmt(pItem.effectiveDate),
                                      customer: pItem.customerDisplayName,
                                    }}
                                    label="Salin"
                                    buttonClassName="btn small ghost"
                                    buttonStyle={{ fontSize: '9.5px', padding: '1px 4px' }}
                                    align="right"
                                    formatMode="pn"
                                  />
                                  <button
                                    type="button"
                                    className="btn small ghost"
                                    style={{ fontSize: '9.5px', padding: '1px 4px' }}
                                    onClick={() => setEditingPlanId(pItem.plan.id)}
                                  >
                                    ✏️ Edit
                                  </button>
                                </div>
                              </div>

                              {!isPlanCollapsed && (
                                <div style={{ padding: '4px 6px 4px 16px', background: 'var(--panel)', borderLeft: '2px dashed var(--border)' }}>
                                  <table className="data" style={{ width: 'auto', maxWidth: '100%', fontSize: '11px', border: 'none' }}>
                                    <thead>
                                      <tr style={{ background: 'var(--bg-soft)' }}>
                                        <th style={{ width: 'auto', whiteSpace: 'nowrap', textAlign: 'center', padding: '2px 4px' }}>No</th>
                                        <th style={{ width: 'auto', whiteSpace: 'nowrap', padding: '2px 14px' }}>Part Number (PN)</th>
                                        <th style={{ width: 'auto', whiteSpace: 'nowrap', padding: '2px 14px' }}>Description</th>
                                        <th style={{ width: 'auto', whiteSpace: 'nowrap', textAlign: 'center', padding: '2px 4px' }}>Qty Required</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {pItem.parts.length === 0 ? (
                                        <tr>
                                          <td colSpan={4} style={{ padding: '8px 14px', fontSize: '11px', color: 'var(--muted)', fontStyle: 'italic' }}>
                                            ⚠️ PN belum tersedia untuk model ini di Service Matrix.
                                          </td>
                                        </tr>
                                      ) : (
                                      pItem.parts.map((p, pIdx) => (
                                        <tr key={`${pItem.plan.id}-${p.material}-${pIdx}`}>
                                          <td style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '10px', padding: '3px 4px', whiteSpace: 'nowrap' }}>{pIdx + 1}</td>
                                          <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--accent)', padding: '3px 14px', whiteSpace: 'nowrap' }}>{p.material}</td>
                                          <td style={{ padding: '3px 14px', whiteSpace: 'nowrap' }}>{p.description}</td>
                                          <td style={{ textAlign: 'center', padding: '3px 4px', whiteSpace: 'nowrap' }}>{renderQtyBadge(p.qty, p.uom)}</td>
                                        </tr>
                                      ))
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })
            ) : (
              /* ============================================================== */
              /* 4. TAMPILAN BERDASARKAN CUSTOMER (Customer -> Model Unit -> PN) */
              /* ============================================================== */
              paginatedCustomerGroups.map((group) => {
                const custKey = `cust_${group.customerId}`
                const isCustCollapsed = isCollapsed(custKey)
                const theme = getCustomerTheme(group.customerName)
                const initials = getCustomerInitials(group.customerName)

                return (
                  <div
                    key={group.customerId}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: '6px',
                      background: 'var(--panel)',
                      overflow: 'hidden',
                    }}
                  >
                    {/* LEVEL 1: NAMA CUST */}
                    <div
                      onClick={() => toggleCollapse(custKey)}
                      style={{
                        padding: '7px 10px',
                        background: 'var(--bg-soft)',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '6px',
                        userSelect: 'none',
                        borderBottom: isCustCollapsed ? 'none' : '1px solid var(--border)',
                      }}
                    >
                      {/* Left: Chevron + Customer Icon + Name */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '10px', color: 'var(--accent)', display: 'inline-block', width: '14px', textAlign: 'center', fontWeight: 800 }}>
                          {isCustCollapsed ? '▶' : '▼'}
                        </span>

                        <span
                          style={{
                            minWidth: '26px',
                            height: '19px',
                            padding: '0 3px',
                            borderRadius: '4px',
                            background: theme.accent,
                            color: '#fff',
                            fontSize: '9px',
                            fontWeight: 800,
                            letterSpacing: '0.3px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {initials}
                        </span>

                        <span style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text)' }}>
                          {group.customerName}
                        </span>

                        <span
                          style={{
                            fontSize: '10.5px',
                            color: 'var(--muted)',
                            background: 'var(--panel)',
                            padding: '1px 5px',
                            borderRadius: '3px',
                            border: '1px solid var(--border)',
                          }}
                        >
                          📍 {group.zone}
                        </span>
                      </div>

                      {/* Right: Quick Unit & Part Count + Action */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} onClick={(e) => e.stopPropagation()}>
                        <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text)' }}>
                          🚜 {group.plans.length} Unit
                        </span>

                        <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--accent)' }}>
                          📦 {group.totalQty} pcs ({group.uniqueSkuCount} SKU)
                        </span>

                        {group.notReadyCount === 0 && group.partialCount === 0 ? (
                          <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--good)', background: 'var(--good-soft)', padding: '1px 5px', borderRadius: '3px' }}>
                            ✓ Ready (100%)
                          </span>
                        ) : (
                          <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--danger)', background: 'var(--danger-soft)', padding: '1px 5px', borderRadius: '3px' }}>
                            ⚠️ {group.notReadyCount} Not Ready
                          </span>
                        )}

                        <PartsCopyDropdown
                          plans={group.plans}
                          title={`Customer: ${group.customerName}`}
                          label="Salin"
                          buttonClassName="btn small ghost"
                          buttonStyle={{ fontSize: '10.5px', padding: '1px 6px' }}
                          align="right"
                          formatMode="pn"
                        />
                      </div>
                    </div>

                    {/* LEVEL 2 & 3: UNIT LIST & PN LIST (INDENTED) */}
                    {!isCustCollapsed && (
                      <div style={{ margin: '8px 12px 10px 40px', padding: '4px 0 4px 14px', display: 'flex', flexDirection: 'column', gap: '6px', borderLeft: `2.5px solid ${theme.accent}` }}>
                        {group.plans.map((pItem) => {
                          const planKey = `plan_${pItem.plan.id}`
                          const isPlanCollapsed = isCollapsed(planKey)
                          const rBadge = readinessBadge(pItem.plan.partStatus)
                          const jTone = jobTone(pItem.plan.serviceType || pItem.plan.job)
                          const modelUnit = cleanModel(pItem.unit?.model || pItem.plan.unitModel) || 'Unit'
                          const serialNumber = pItem.unit?.serial || pItem.plan.serial || 'SN'

                          return (
                            <div
                              key={pItem.plan.id}
                              style={{
                                border: '1px solid var(--border)',
                                borderRadius: '5px',
                                background: 'var(--panel)',
                                overflow: 'hidden',
                              }}
                            >
                              {/* LEVEL 2: MODEL UNIT | SERIAL NUMBER */}
                              <div
                                onClick={() => toggleCollapse(planKey)}
                                style={{
                                  padding: '5px 8px',
                                  background: 'var(--panel-2)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: '6px',
                                  borderBottom: isPlanCollapsed ? 'none' : '1px solid var(--border)',
                                  userSelect: 'none',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <PlanSelectCheckbox
                                    checked={selectedPlanIds.has(pItem.plan.id)}
                                    onToggle={() => togglePlanSelection(pItem.plan.id)}
                                  />
                                  <span style={{ fontSize: '9.5px', color: 'var(--muted)', width: '12px', textAlign: 'center' }}>
                                    {isPlanCollapsed ? '▶' : '▼'}
                                  </span>

                                  <span style={{ fontWeight: 800, fontSize: '12px', color: 'var(--text)' }}>
                                    🚜 {modelUnit} <span style={{ color: 'var(--muted)', fontWeight: 600 }}>|</span> {serialNumber}
                                  </span>

                                  <Badge tone={jTone}>{pItem.plan.serviceType || pItem.plan.job}</Badge>

                                  <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                                    📅 {fmt(pItem.effectiveDate)} ({horizonFor(pItem.effectiveDate, today)})
                                  </span>

                                  {pItem.unit?.hm !== undefined && (
                                    <span style={{ fontSize: '10px', color: 'var(--muted)', background: 'var(--panel)', padding: '1px 4px', borderRadius: '3px', border: '1px solid var(--border)' }}>
                                      ⏱️ HM: {pItem.unit.hm}
                                    </span>
                                  )}
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                                  <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--accent)' }}>
                                    {pItem.parts.length} PN ({pItem.totalQty} pcs)
                                  </span>

                                  <span
                                    style={{
                                      fontSize: '10px',
                                      fontWeight: 700,
                                      padding: '1px 5px',
                                      borderRadius: '3px',
                                      background: pItem.plan.partStatus === 'ready' ? 'var(--good-soft)' : pItem.plan.partStatus === 'partial' ? 'var(--warn-soft)' : 'var(--danger-soft)',
                                      color: rBadge.color,
                                    }}
                                  >
                                    ● {rBadge.label}
                                  </span>

                                  <PartsCopyDropdown
                                    plans={[pItem]}
                                    mode="unit"
                                    unitInfo={{
                                      model: modelUnit,
                                      serial: serialNumber,
                                      job: pItem.plan.serviceType || pItem.plan.job || 'Servis',
                                      date: fmt(pItem.effectiveDate),
                                      customer: group.customerName,
                                    }}
                                    label="Salin"
                                    buttonClassName="btn small ghost"
                                    buttonStyle={{ fontSize: '10px', padding: '1px 5px' }}
                                    align="right"
                                    formatMode="pn"
                                  />
                                  <button
                                    type="button"
                                    className="btn small ghost"
                                    style={{ fontSize: '10px', padding: '1px 5px' }}
                                    onClick={() => setEditingPlanId(pItem.plan.id)}
                                    title="Edit part requirement & status kesiapan"
                                  >
                                    ✏️ Edit
                                  </button>
                                </div>
                              </div>

                              {/* LEVEL 3: PN LIST (INDENTED PART LIST) */}
                              {!isPlanCollapsed && (
                                <div style={{ padding: '4px 6px 4px 20px', background: 'var(--panel)', borderLeft: '2px dashed var(--border)' }}>
                                  {pItem.parts.length === 0 ? (
                                    <div style={{ padding: '6px', fontSize: '11px', color: 'var(--muted)', fontStyle: 'italic' }}>
                                      ⚠️ PN belum tersedia untuk model ini di Service Matrix. Klik <strong>"✏️ Edit"</strong> untuk menambahkan manual.
                                    </div>
                                  ) : (
                                    <table className="data" style={{ width: 'auto', maxWidth: '100%', fontSize: '11.5px', border: 'none' }}>
                                      <thead>
                                        <tr style={{ background: 'var(--bg-soft)' }}>
                                          <th style={{ width: 'auto', whiteSpace: 'nowrap', textAlign: 'center', padding: '3px 6px' }}>No</th>
                                          <th style={{ width: 'auto', whiteSpace: 'nowrap', padding: '3px 14px' }}>Part Number (PN)</th>
                                          <th style={{ width: 'auto', whiteSpace: 'nowrap', padding: '3px 14px' }}>Description</th>
                                          <th style={{ width: 'auto', whiteSpace: 'nowrap', textAlign: 'center', padding: '3px 6px' }}>Qty Required</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {pItem.parts.map((p, pIdx) => (
                                          <tr key={`${pItem.plan.id}-${p.material}-${pIdx}`}>
                                            <td style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '10px', padding: '4px 6px', whiteSpace: 'nowrap' }}>
                                              {pIdx + 1}
                                            </td>
                                            <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--accent)', padding: '4px 14px', whiteSpace: 'nowrap' }}>
                                              {p.material}
                                            </td>
                                            <td style={{ padding: '4px 14px', whiteSpace: 'nowrap' }}>{p.description}</td>
                                            <td style={{ textAlign: 'center', padding: '4px 6px', color: 'var(--text)', whiteSpace: 'nowrap' }}>
                                               {renderQtyBadge(p.qty, p.uom)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>

          {/* Pagination Bar untuk Mode Struktur */}
          {activeTotalCount > 0 && (
            <PaginationBar
              page={page}
              pageSize={pageSize}
              totalCount={activeTotalCount}
              itemLabel={activeItemLabel}
              subLabel={activeSubLabel}
              pageSizeOptions={[25, 50, 100, 'all']}
              onPageChange={(p) => {
                setPage(p)
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
              onPageSizeChange={(s) => {
                setPageSize(s)
                setPage(1)
              }}
            />
          )}
        </div>
        )}

        {/* 4. TAMPILAN LIST: PER CUSTOMER */}
        {viewMode === 'customer' && (
          <div className="table-card" style={{ borderRadius: '8px', overflow: 'visible' }}>
            <div style={{ padding: '10px 12px' }}>
              <PartsFormatPreview
                plans={filteredPlans}
                formatView="customer"
                onFormatViewChange={(v) => setViewMode(v === 'pn' ? 'pn' : 'customer')}
                onSortedCustomerPlansChange={setSortedCustomerPlans}
                onSortedAggPnChange={setSortedAggPn}
              />
            </div>
          </div>
        )}

        {/* 5. TAMPILAN LIST: PER PART NUMBER (PN) */}
        {viewMode === 'pn' && (
          <div className="table-card" style={{ borderRadius: '8px', overflow: 'visible' }}>
            <div style={{ padding: '10px 12px' }}>
              <PartsFormatPreview
                plans={filteredPlans}
                formatView="pn"
                onFormatViewChange={(v) => setViewMode(v === 'pn' ? 'pn' : 'customer')}
                onSortedCustomerPlansChange={setSortedCustomerPlans}
                onSortedAggPnChange={setSortedAggPn}
              />
            </div>
          </div>
        )}
      </div>

      {/* 4. MODAL EDIT PLAN PARTS */}
      {editingPlanId && (
        <EditPlanPartsModal
          planId={editingPlanId}
          onClose={() => setEditingPlanId(null)}
        />
      )}

      {/* 5. MODAL HASIL UPLOAD STOK SAP PPLB */}
      {stockUploadModalOpen && stockSimulationSummary && (
        <PartsStockUploadModal
          open={stockUploadModalOpen}
          onClose={() => setStockUploadModalOpen(false)}
          fileName={stockUploadFileName}
          periodLabel={activePeriodLabel}
          supportLabel={activeSupportLabel}
          summary={stockSimulationSummary}
          onApply={handleApplyStockStatus}
          canEdit={canEdit}
        />
      )}
    </div>
  )
}