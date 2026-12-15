import { MONITOR_WO_CHANGED_EVENT, REALTIME_RECONNECTED_EVENT } from '../db'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { notify } from '../notify'
import { useAuth } from '../auth'
import { getBranchSession } from '../pocketbase'
import { useIsMobile } from '../utils/useIsMobile'
import WoInsightDeck from '../components/WoInsightDeck'
import './monitor-wo.css'
import {
  PILOT_MECHANICS,
  type WoResolutionRule,
  type WoSlaStatus,
  type WoTypeCatalogEntry,
} from '../utils/woResolution'
import { WorkflowStageBadge } from '../components/MonitorWoWidgets'

interface MonitorWoRow {
  id: number
  wo_number: string
  customer: string
  unit_model: string
  serial_number: string
  job_description: string
  status: string
  st_status: string
  manual_status: string
  workflow_status?: string
  order_type?: string
  created_at: string
  wo_date: string
  mechanic: string
  mechanic_display: string
  mechanic_source: 'MANUAL' | 'BITRIX' | 'ST_PLAN' | ''
  override_type_wo: string
  notes: string
  rule: WoResolutionRule
  age_days: number
  sla_status: WoSlaStatus
  diff_days: number
}

interface MechanicOption {
  canonical: string
  label: string
  isPilot: boolean
}

interface WaDigestConfigState {
  enabled: boolean
  sendTime: string
  targetPhone: string
  targetName: string
  scope: 'PILOT_3' | 'ALL'
  slaFilter: 'OVERDUE_WARNING' | 'ACTIVE_ALL'
  workdaysOnly: boolean
  lastSentDate: string
  lastSentAt: number
  lastStatus: string
}

type StatusTab = 'ACTIVE' | 'CLOSED' | 'ALL'
type ViewMode = 'TABLE' | 'BOARD'
type SortField = 'diff_days' | 'wo_date' | 'wo_number' | 'mechanic' | 'workflow_status'
type DataSourceMode = 'BITRIX_LISTS' | 'ST_ARCHIVE'

const PILOT_CANONICALS = PILOT_MECHANICS.map((p) => p.canonical)
const PILOT_SET = new Set(PILOT_CANONICALS)
const PAGE_SIZE = 25

const STAGE_COLORS: Record<string, string> = {
  Accept: '#F59E0B',
  'ETR Approved': '#2563EB',
  'WO Report Submitted': '#10B981',
  'SPB Cust Uploaded': '#8B5CF6',
  'Inspection Approved': '#06B6D4',
  Completed: '#64748B',
  New: '#94A3B8',
  Reject: '#EF4444',
}

type StageTone = 'amber' | 'teal' | 'blue' | 'violet' | 'red' | 'gray'

const STAGE_TONE: Record<string, StageTone> = {
  Accept: 'amber',
  'ETR Approved': 'blue',
  'WO Report Submitted': 'teal',
  'SPB Cust Uploaded': 'violet',
  'Inspection Approved': 'blue',
  Completed: 'gray',
  New: 'gray',
  Reject: 'red',
}

function initialsOf(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

function shortJob(job: string, model: string): string {
  let text = (job || '').trim()
  const m = (model || '').trim()
  if (!text) return '-'
  if (m && m !== 'COM_OPT' && m !== 'COM_FCG') {
    const tokens = m.split(/[\s-]+/).filter((t) => t.length >= 3)
    if (tokens.length) {
      const pattern = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*[- ]?\\s*')
      text = text.replace(new RegExp(pattern, 'ig'), ' ')
    }
  }
  text = text.replace(/\s{2,}/g, ' ').replace(/^[\s\-–·]+|[\s\-–·]+$/g, '').trim()
  return text || (job || '-')
}

function slaInfo(wo: MonitorWoRow): { cls: string; label: string } {
  if (wo.sla_status === 'OVERDUE') return { cls: 'is-overdue', label: `${Math.abs(Math.min(0, wo.diff_days))} hari lewat` }
  if (wo.sla_status === 'WARNING') return { cls: 'is-warning', label: `${Math.max(0, wo.diff_days)} hari tersisa` }
  if (wo.sla_status === 'OK') return { cls: 'is-ok', label: `${Math.max(0, wo.diff_days)} hari tersisa` }
  return { cls: 'is-closed', label: wo.status === 'ACTIVE' ? 'On track' : 'Selesai' }
}

function buildAuthHeaders(currentBranch: string, currentUser: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Branch-Code': currentBranch || 'PLB',
  }
  if (currentUser) headers['X-User-Name'] = currentUser
  const session = getBranchSession()
  if (session) headers['X-Branch-Session'] = session
  return headers
}

function fmtShortDate(dateStr: string): string {
  const iso = (dateStr || '').slice(0, 10)
  const parts = iso.split('-')
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`
  return iso || '-'
}

const pillHeaderBtn: React.CSSProperties = {
  padding: '7px 13px',
  borderRadius: 999,
  border: '1px solid #E2E8F0',
  background: '#FFFFFF',
  color: '#334155',
  fontSize: '0.78rem',
  fontWeight: 600,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.03)',
}

export default function MonitorWo() {
  const { canEdit, currentBranch, currentUser } = useAuth()
  const isMobile = useIsMobile(768)

  const [rows, setRows] = useState<MonitorWoRow[]>([])
  const [owner, setOwner] = useState<string>('CANDRA KUSUMA')
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [mechanics, setMechanics] = useState<MechanicOption[]>([])
  const [catalog, setCatalog] = useState<WoTypeCatalogEntry[]>([])
  const [prefixMap, setPrefixMap] = useState<Record<string, string>>({})

  const [loading, setLoading] = useState<boolean>(true)
  const [syncingBitrix, setSyncingBitrix] = useState<boolean>(false)
  const [saving, setSaving] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [syncWarning, setSyncWarning] = useState<string | null>(null)

  // View & Filters
  const [dataSource, setDataSource] = useState<DataSourceMode>('BITRIX_LISTS')
  const [statusTab, setStatusTab] = useState<StatusTab>('ACTIVE')
  const [viewMode, setViewMode] = useState<ViewMode>('TABLE')

  // Checklist Filter Mekanik (Default: 3 Percontohan PLB)
  const [useAllMechanics, setUseAllMechanics] = useState<boolean>(false)
  const [selectedMechanics, setSelectedMechanics] = useState<Set<string>>(() => new Set(PILOT_CANONICALS))
  const [includeUnassigned, setIncludeUnassigned] = useState<boolean>(false)
  const [mechMenuOpen, setMechMenuOpen] = useState<boolean>(false)
  const [mechSearch, setMechSearch] = useState<string>('')
  const mechMenuRef = useRef<HTMLDivElement | null>(null)
  const moreMenuRef = useRef<HTMLDivElement | null>(null)

  const [showExtraFilters, setShowExtraFilters] = useState<boolean>(false)
  const [summaryOpen, setSummaryOpen] = useState<boolean>(false)
  const [moreOpen, setMoreOpen] = useState<boolean>(false)
  const [slaFilter, setSlaFilter] = useState<'ALL' | WoSlaStatus>('ALL')
  const [typeFilter, setTypeFilter] = useState<string>('ALL')
  const [workflowFilter, setWorkflowFilter] = useState<string>('ALL')
  const [search, setSearch] = useState<string>('')
  const [sortField, setSortField] = useState<SortField>('diff_days')
  const [sortAsc, setSortAsc] = useState<boolean>(true)
  const [page, setPage] = useState<number>(1)

  // Bulk selection
  const [selectedWos, setSelectedWos] = useState<Set<string>>(new Set())
  const [bulkMechanic, setBulkMechanic] = useState<string>('ROHIM')

  // Detail modal
  const [detailWo, setDetailWo] = useState<MonitorWoRow | null>(null)
  const [editMechanic, setEditMechanic] = useState<string>('')
  const [editTypeWo, setEditTypeWo] = useState<string>('')
  const [editManualStatus, setEditManualStatus] = useState<string>('')
  const [editNotes, setEditNotes] = useState<string>('')

  // Resolution Catalog & Upload Modal
  const [showRulesModal, setShowRulesModal] = useState<boolean>(false)
  const [ruleSearch, setRuleSearch] = useState<string>('')
  const [editingCatalog, setEditingCatalog] = useState<Record<string, number>>({})
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // WA Digest Modal
  const [showWaModal, setShowWaModal] = useState<boolean>(false)
  const [waConfig, setWaConfig] = useState<WaDigestConfigState | null>(null)
  const [waPreview, setWaPreview] = useState<string>('')
  const [waBusy, setWaBusy] = useState<boolean>(false)

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (mechMenuRef.current && !mechMenuRef.current.contains(e.target as Node)) {
        setMechMenuOpen(false)
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  const currentRequest = useRef(0)
  const loadWorkOrders = useCallback(
    async (sourceOverride?: DataSourceMode) => {
      const src = sourceOverride || dataSource
      const request = ++currentRequest.current
      try {
        const res = await fetch(`/api/st/work-orders?source=${src}&status=ALL&limit=5000`)
        const data = await res.json()
        if (request !== currentRequest.current) return
        if (!res.ok || !data?.ok) throw new Error(data?.error || 'Gagal memuat data WO')
        setRows(Array.isArray(data.workOrders) ? data.workOrders : [])
        if (data.owner) setOwner(data.owner)
        setLastSyncedAt(data.lastSyncedAt || null)
        setSyncWarning(data.syncWarning || null)
        setMechanics(Array.isArray(data.mechanics) ? data.mechanics : [])
        setCatalog(Array.isArray(data.catalog) ? data.catalog : [])
        setPrefixMap(data.prefixMap || {})
        setError(null)
      } catch (err: any) {
        if (request === currentRequest.current) setError(err?.message || 'Gagal menghubungi server')
      } finally {
        if (request === currentRequest.current) setLoading(false)
      }
    },
    [dataSource],
  )

  useEffect(() => {
    const refresh = () => { void loadWorkOrders() }
    refresh()
    window.addEventListener(MONITOR_WO_CHANGED_EVENT, refresh)
    window.addEventListener(REALTIME_RECONNECTED_EVENT, refresh)
    window.addEventListener('online', refresh)
    return () => {
      currentRequest.current++
      window.removeEventListener(MONITOR_WO_CHANGED_EVENT, refresh)
      window.removeEventListener(REALTIME_RECONNECTED_EVENT, refresh)
      window.removeEventListener('online', refresh)
    }
  }, [loadWorkOrders])

  const handleRefresh = async () => {
    setLoading(true)
    await loadWorkOrders()
  }

  const handleChangeDataSource = (nextSource: DataSourceMode) => {
    setLoading(true)
    setPage(1)
    setDataSource(nextSource)
  }

  const handleSyncBitrix = async () => {
    if (!canEdit) {
      notify('Login PIN cabang untuk sync langsung ke Bitrix.', 'err')
      return
    }
    setSyncingBitrix(true)
    try {
      const res = await fetch('/api/monitor-wo/sync-bitrix', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify({}),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Gagal sync Bitrix')
      notify(`Sync Bitrix sukses: ${data.inProgressCount} In Progress, ${data.completedCount} Completed`, 'ok')
      setLoading(true)
      await loadWorkOrders()
    } catch (err: any) {
      notify(err?.message || 'Gagal sync Bitrix', 'err')
    } finally {
      setSyncingBitrix(false)
    }
  }

  const openWaModal = async () => {
    setShowWaModal(true)
    try {
      const res = await fetch('/api/monitor-wo/wa-digest')
      const data = await res.json()
      if (data?.ok) {
        setWaConfig(data.config)
        setWaPreview(data.preview?.text || '')
      }
    } catch {
      notify('Gagal memuat pengaturan WA Digest', 'err')
    }
  }

  const statusTabRows = useMemo(() => {
    if (statusTab === 'ALL') return rows
    return rows.filter((r) => r.status === statusTab)
  }, [rows, statusTab])

  // Seluruh mekanik beserta total & overdue
  const allMechanicsSummary = useMemo(() => {
    const map = new Map<
      string,
      { canonical: string; label: string; isPilot: boolean; total: number; overdue: number }
    >()
    for (const m of mechanics) {
      map.set(m.canonical, { canonical: m.canonical, label: m.label, isPilot: m.isPilot, total: 0, overdue: 0 })
    }
    let unassignedTotal = 0
    for (const r of statusTabRows) {
      if (!r.mechanic) {
        unassignedTotal++
        continue
      }
      if (!map.has(r.mechanic)) {
        map.set(r.mechanic, {
          canonical: r.mechanic,
          label: r.mechanic_display,
          isPilot: PILOT_SET.has(r.mechanic),
          total: 0,
          overdue: 0,
        })
      }
      const entry = map.get(r.mechanic)!
      entry.total++
      if (r.sla_status === 'OVERDUE') entry.overdue++
    }
    const list = Array.from(map.values()).sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total
      if (a.isPilot !== b.isPilot) return a.isPilot ? -1 : 1
      return a.label.localeCompare(b.label)
    })
    return { list, unassignedTotal }
  }, [mechanics, statusTabRows])

  const mechanicScopedRows = useMemo(() => {
    if (useAllMechanics) return rows
    return rows.filter((item) => {
      if (!item.mechanic) return includeUnassigned
      return selectedMechanics.has(item.mechanic)
    })
  }, [rows, useAllMechanics, selectedMechanics, includeUnassigned])

  const counts = useMemo(() => {
    let activeTotal = 0
    let closedTotal = 0
    let overdue = 0
    let warning = 0
    let ok = 0
    for (const item of mechanicScopedRows) {
      if (item.status === 'ACTIVE') {
        activeTotal++
        if (item.sla_status === 'OVERDUE') overdue++
        else if (item.sla_status === 'WARNING') warning++
        else if (item.sla_status === 'OK') ok++
      } else {
        closedTotal++
      }
    }
    return { activeTotal, closedTotal, allTotal: mechanicScopedRows.length, overdue, warning, ok }
  }, [mechanicScopedRows])

  const analyticsScopedRows = useMemo(() => {
    if (statusTab === 'ALL') return mechanicScopedRows
    return mechanicScopedRows.filter((r) => r.status === statusTab)
  }, [mechanicScopedRows, statusTab])

  const availableTypes = useMemo(() => {
    const set = new Set<string>()
    for (const item of mechanicScopedRows) if (item.rule?.typeWo) set.add(item.rule.typeWo)
    return Array.from(set).sort()
  }, [mechanicScopedRows])

  const availableWorkflows = useMemo(() => {
    const set = new Set<string>()
    for (const item of mechanicScopedRows) if (item.workflow_status) set.add(item.workflow_status)
    return Array.from(set).sort()
  }, [mechanicScopedRows])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = mechanicScopedRows.filter((item) => {
      if (statusTab !== 'ALL' && item.status !== statusTab) return false
      if (slaFilter !== 'ALL' && item.sla_status !== slaFilter) return false
      if (typeFilter !== 'ALL' && item.rule?.typeWo !== typeFilter) return false
      if (workflowFilter !== 'ALL' && (item.workflow_status || '') !== workflowFilter) return false
      if (!q) return true
      const hay = [
        item.wo_number,
        item.customer,
        item.unit_model,
        item.serial_number,
        item.job_description,
        item.mechanic_display,
        item.workflow_status || '',
        item.rule?.typeWo || '',
        item.rule?.desc || '',
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })

    const dir = sortAsc ? 1 : -1
    return [...list].sort((a, b) => {
      if (sortField === 'wo_date') return a.wo_date.localeCompare(b.wo_date) * dir
      if (sortField === 'wo_number') return a.wo_number.localeCompare(b.wo_number) * dir
      if (sortField === 'mechanic') return a.mechanic_display.localeCompare(b.mechanic_display) * dir
      if (sortField === 'workflow_status') {
        return (a.workflow_status || '').localeCompare(b.workflow_status || '') * dir
      }
      if (a.status !== b.status) return a.status === 'ACTIVE' ? -1 : 1
      return (a.diff_days - b.diff_days) * dir
    })
  }, [mechanicScopedRows, statusTab, slaFilter, typeFilter, workflowFilter, search, sortField, sortAsc])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filtered.slice(start, start + PAGE_SIZE)
  }, [filtered, safePage])

  const mechanicDropdownLabel = useMemo(() => {
    if (useAllMechanics) return 'Mekanik: Semua'
    const isExactPilot3 =
      !includeUnassigned &&
      selectedMechanics.size === PILOT_CANONICALS.length &&
      PILOT_CANONICALS.every((p) => selectedMechanics.has(p))
    if (isExactPilot3) return 'Mekanik: 3 Percontohan PLB'
    const count = selectedMechanics.size + (includeUnassigned ? 1 : 0)
    if (count === 0) return 'Mekanik: Belum dipilih'
    if (count === 1 && !includeUnassigned) {
      const only = Array.from(selectedMechanics)[0]
      const found = allMechanicsSummary.list.find((m) => m.canonical === only)
      return `Mekanik: ${found?.label || only}`
    }
    return `Mekanik: ${count} dipilih`
  }, [useAllMechanics, selectedMechanics, includeUnassigned, allMechanicsSummary.list])

  const handleDeckSla = (key: 'OVERDUE' | 'WARNING' | 'OK') => {
    setStatusTab('ACTIVE')
    setSlaFilter((prev) => (prev === key ? 'ALL' : key))
    setPage(1)
  }

  const handleDeckStage = (stage: string) => {
    setWorkflowFilter((prev) => (prev === stage ? 'ALL' : stage))
    setShowExtraFilters(true)
    setPage(1)
  }

  const focusMechanic = (canonical: string) => {
    setUseAllMechanics(false)
    setIncludeUnassigned(false)
    setSelectedMechanics(new Set([canonical]))
    setPage(1)
  }

  const toggleMechanicInChecklist = (canonical: string) => {
    setUseAllMechanics(false)
    setSelectedMechanics((prev) => {
      const next = new Set(prev)
      if (next.has(canonical)) next.delete(canonical)
      else next.add(canonical)
      return next
    })
    setPage(1)
  }

  const selectSingleMechanic = (canonical: string) => {
    setUseAllMechanics(false)
    setIncludeUnassigned(false)
    setSelectedMechanics(new Set([canonical]))
    setPage(1)
  }

  const selectPilot3 = () => {
    setUseAllMechanics(false)
    setIncludeUnassigned(false)
    setSelectedMechanics(new Set(PILOT_CANONICALS))
    setPage(1)
  }

  const selectAllMechanics = () => {
    setUseAllMechanics(true)
    setIncludeUnassigned(true)
    setSelectedMechanics(new Set(allMechanicsSummary.list.map((m) => m.canonical)))
    setPage(1)
  }

  const clearMechanics = () => {
    setUseAllMechanics(false)
    setIncludeUnassigned(false)
    setSelectedMechanics(new Set())
    setPage(1)
  }

  const saveOverrides = async (
    items: Array<{ woNumber: string; mechanic?: string; typeWo?: string; notes?: string; manualStatus?: string }>,
    successMsg: string,
  ) => {
    if (!canEdit) {
      notify('Mode Lihat (Read-Only). Login PIN cabang untuk mengubah data.', 'err')
      return false
    }
    setSaving(true)
    try {
      const res = await fetch('/api/monitor-wo/overrides', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify({ items }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Gagal menyimpan perubahan')
      notify(successMsg, 'ok')
      await loadWorkOrders()
      return true
    } catch (err: any) {
      notify(err?.message || 'Gagal menyimpan perubahan', 'err')
      return false
    } finally {
      setSaving(false)
    }
  }

  const openDetailModal = (wo: MonitorWoRow) => {
    setDetailWo(wo)
    setEditMechanic(wo.mechanic)
    setEditTypeWo(wo.override_type_wo || wo.rule.typeWo)
    setEditManualStatus(wo.manual_status)
    setEditNotes(wo.notes)
  }

  const handleSaveDetail = async () => {
    if (!detailWo) return
    const ok = await saveOverrides(
      [
        {
          woNumber: detailWo.wo_number,
          mechanic: editMechanic,
          typeWo: editTypeWo === detailWo.rule.typeWo && !detailWo.override_type_wo ? '' : editTypeWo,
          manualStatus: editManualStatus,
          notes: editNotes,
        },
      ],
      `WO ${detailWo.wo_number} berhasil diperbarui`,
    )
    if (ok) setDetailWo(null)
  }

  const handleBulkAssignMechanic = async () => {
    if (selectedWos.size === 0) return
    const items = Array.from(selectedWos).map((woNumber) => ({ woNumber, mechanic: bulkMechanic }))
    const ok = await saveOverrides(items, `${items.length} WO berhasil di-assign`)
    if (ok) setSelectedWos(new Set())
  }

  const toggleSelectWo = (woNumber: string) => {
    setSelectedWos((prev) => {
      const next = new Set(prev)
      if (next.has(woNumber)) next.delete(woNumber)
      else next.add(woNumber)
      return next
    })
  }

  const toggleSelectAllOnPage = () => {
    const pageNums = pagedRows.map((r) => r.wo_number)
    const allSelected = pageNums.length > 0 && pageNums.every((n) => selectedWos.has(n))
    setSelectedWos((prev) => {
      const next = new Set(prev)
      if (allSelected) for (const n of pageNums) next.delete(n)
      else for (const n of pageNums) next.add(n)
      return next
    })
  }

  const handleOpenRulesModal = () => {
    const draft: Record<string, number> = {}
    for (const c of catalog) draft[c.typeWo] = c.maxDays
    setEditingCatalog(draft)
    setShowRulesModal(true)
  }

  const handleSaveCatalog = async () => {
    if (!canEdit) return
    const payload = catalog.map((c) => ({
      ...c,
      maxDays: Math.max(1, Math.min(365, Number(editingCatalog[c.typeWo] ?? c.maxDays) || 7)),
    }))
    setSaving(true)
    try {
      const res = await fetch('/api/monitor-wo/resolutions', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify({ types: payload }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Gagal menyimpan aturan resolution')
      notify('Aturan Resolution Type WO disimpan', 'ok')
      setShowRulesModal(false)
      await loadWorkOrders()
    } catch (err: any) {
      notify(err?.message || 'Gagal menyimpan aturan resolution', 'err')
    } finally {
      setSaving(false)
    }
  }

  const handleExcelUpload = async (file: File | undefined) => {
    if (!file || !canEdit) return
    try {
      const [buf, XLSX] = await Promise.all([file.arrayBuffer(), import('xlsx')])
      const wb = XLSX.read(buf, { type: 'array' })
      const sheet = wb.Sheets[wb.SheetNames[0]]
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' })
      if (jsonRows.length === 0) {
        notify('File Excel kosong', 'err')
        return
      }
      const normKeys = (obj: Record<string, any>) => {
        const map: Record<string, any> = {}
        for (const [k, v] of Object.entries(obj)) map[k.toLowerCase().replace(/[^a-z0-9]/g, '')] = v
        return map
      }
      const first = normKeys(jsonRows[0])
      const hasWoCol = 'nowo' in first || 'wonumber' in first || 'wo' in first
      const hasTypeCol = 'typewo' in first || 'type' in first
      const hasResolutionCol = 'resolution' in first || 'maxdays' in first || 'masaaktif' in first

      if (hasWoCol) {
        const items: Array<{ woNumber: string; mechanic?: string; typeWo?: string; manualStatus?: string }> = []
        for (const r of jsonRows) {
          const m = normKeys(r)
          const woNumber = String(m.nowo || m.wonumber || m.wo || '').trim()
          if (!woNumber) continue
          const mech = m.mekanik ?? m.mechanic ?? m.teknisi
          const typeWo = m.typewo ?? m.type
          const st = m.status
          items.push({
            woNumber,
            mechanic: mech !== undefined && String(mech).trim() !== '' ? String(mech).trim() : undefined,
            typeWo: typeWo !== undefined && String(typeWo).trim() !== '' ? String(typeWo).trim() : undefined,
            manualStatus:
              st !== undefined && ['ACTIVE', 'CLOSED', 'CLOSE'].includes(String(st).trim().toUpperCase())
                ? String(st).trim().toUpperCase() === 'CLOSE'
                  ? 'CLOSED'
                  : String(st).trim().toUpperCase()
                : undefined,
          })
        }
        if (items.length === 0) {
          notify('Tidak ada baris No WO valid di file Excel', 'err')
          return
        }
        await saveOverrides(items, `${items.length} mapping WO diterapkan`)
        setShowRulesModal(false)
      } else if (hasTypeCol && hasResolutionCol) {
        const types: WoTypeCatalogEntry[] = []
        for (const r of jsonRows) {
          const m = normKeys(r)
          const typeWo = String(m.typewo || m.type || '').trim().toUpperCase()
          const maxDays = Number(m.resolution ?? m.maxdays ?? m.masaaktif ?? 0)
          if (!typeWo || !maxDays) continue
          const existing = catalog.find((c) => c.typeWo === typeWo)
          types.push({
            typeWo,
            desc: String(m.desc || m.deskripsi || existing?.desc || typeWo).trim(),
            jenisWo: String(m.jeniswo || m.jenis || existing?.jenisWo || 'Other').trim(),
            maxDays,
          })
        }
        if (types.length === 0) {
          notify('Kolom Type WO / Resolution tidak valid', 'err')
          return
        }
        const res = await fetch('/api/monitor-wo/resolutions', {
          method: 'POST',
          headers: buildAuthHeaders(currentBranch, currentUser),
          body: JSON.stringify({ types }),
        })
        const data = await res.json()
        if (!res.ok || !data?.ok) throw new Error(data?.error || 'Gagal import aturan resolution')
        notify(`${data.updatedTypes} Type WO diperbarui dari Excel`, 'ok')
        await loadWorkOrders()
        setShowRulesModal(false)
      } else {
        notify('Format kolom tidak dikenali', 'err')
      }
    } catch (err: any) {
      notify(err?.message || 'Gagal membaca Excel', 'err')
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleSaveWaConfig = async () => {
    if (!waConfig || !canEdit) return
    setWaBusy(true)
    try {
      const res = await fetch('/api/monitor-wo/wa-digest/config', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify(waConfig),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Gagal menyimpan pengaturan WA')
      setWaConfig(data.config)
      setWaPreview(data.preview?.text || '')
      notify('Pengaturan Notifikasi WA 08:00 tersimpan', 'ok')
    } catch (err: any) {
      notify(err?.message || 'Gagal menyimpan pengaturan WA', 'err')
    } finally {
      setWaBusy(false)
    }
  }

  const handleSendTestWa = async () => {
    if (!waConfig || !canEdit) return
    setWaBusy(true)
    try {
      await fetch('/api/monitor-wo/wa-digest/config', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify(waConfig),
      })
      const res = await fetch('/api/monitor-wo/wa-digest/send', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify({ dryRun: false, targetPhoneOverride: waConfig.targetPhone }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Gagal mengirim WA')
      if (data.preview) setWaPreview(data.preview)
      notify(`Test WA terkirim (${data.includedCount ?? 0} WO)`, 'ok')
    } catch (err: any) {
      notify(err?.message || 'Gagal mengirim WA (cek koneksi WA Bot)', 'err')
    } finally {
      setWaBusy(false)
    }
  }

  const buildWaMessage = (wo: MonitorWoRow) => `${wo.mechanic_display}\n- ${wo.wo_number}`

  const handleCopyWa = async (wo: MonitorWoRow) => {
    try {
      await navigator.clipboard.writeText(buildWaMessage(wo))
      notify('Pesan WA disalin', 'ok')
    } catch {
      notify('Gagal menyalin pesan', 'err')
    }
  }

  const handleExportExcel = async () => {
    const XLSX = await import('xlsx').catch(() => null)
    if (!XLSX) {
      notify('Gagal memuat fitur ekspor Excel.', 'err')
      return
    }
    const exportRows = filtered.map((wo) => ({
      'No WO': wo.wo_number,
      Status: wo.status === 'ACTIVE' ? 'In Progress' : 'Close',
      'Stage Bitrix': wo.workflow_status || '-',
      'Type WO': wo.rule.typeWo,
      'Resolution (Hari)': wo.rule.maxDays,
      'Tgl WO': wo.wo_date.slice(0, 10),
      'Umur (Hari)': wo.age_days,
      'Selisih (Hari)': wo.diff_days,
      Mekanik: wo.mechanic_display,
      Customer: wo.customer || '-',
      'Unit Model': wo.unit_model || '-',
      'Serial Number': wo.serial_number || '-',
      Pekerjaan: wo.job_description || '-',
    }))
    const ws = XLSX.utils.json_to_sheet(exportRows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Monitor WO')
    XLSX.writeFile(wb, `Monitor_WO_${statusTab}_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  const filteredCatalog = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase()
    if (!q) return catalog
    return catalog.filter(
      (c) =>
        c.typeWo.toLowerCase().includes(q) ||
        c.desc.toLowerCase().includes(q) ||
        c.jenisWo.toLowerCase().includes(q),
    )
  }, [catalog, ruleSearch])

  const filteredMechanicChecklist = useMemo(() => {
    const q = mechSearch.trim().toLowerCase()
    if (!q) return allMechanicsSummary.list
    return allMechanicsSummary.list.filter((m) => m.label.toLowerCase().includes(q))
  }, [allMechanicsSummary.list, mechSearch])

  const boardGroups = useMemo(() => {
    return [
      { key: 'OVERDUE', title: 'Overdue (> Batas)', accent: '#EF4444', items: filtered.filter((w) => w.sla_status === 'OVERDUE') },
      { key: 'WARNING', title: 'Warning (Mendekati Batas)', accent: '#F59E0B', items: filtered.filter((w) => w.sla_status === 'WARNING') },
      { key: 'OK', title: 'Aman (On-Track)', accent: '#10B981', items: filtered.filter((w) => w.sla_status === 'OK') },
      { key: 'CLOSED', title: 'Close / Completed', accent: '#2563EB', items: filtered.filter((w) => w.sla_status === 'CLOSED') },
    ].filter((g) => statusTab === 'ALL' || (statusTab === 'CLOSED' ? g.key === 'CLOSED' : g.key !== 'CLOSED'))
  }, [filtered, statusTab])

  const overdueCustomers = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of mechanicScopedRows) {
      if (r.status !== 'ACTIVE' || r.sla_status !== 'OVERDUE') continue
      const name = (r.customer || 'Tanpa customer').trim()
      map.set(name, (map.get(name) || 0) + 1)
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 3)
  }, [mechanicScopedRows])

  const mechanicWorkload = useMemo(() => {
    const map = new Map<string, { canonical: string; name: string; pending: number; progress: number }>()
    for (const r of mechanicScopedRows) {
      if (r.status !== 'ACTIVE') continue
      const key = r.mechanic || '__unassigned__'
      const name = r.mechanic_display || 'Belum di-assign'
      if (!map.has(key)) map.set(key, { canonical: r.mechanic || '', name, pending: 0, progress: 0 })
      const entry = map.get(key)!
      if (r.sla_status === 'OVERDUE') entry.pending++
      else entry.progress++
    }
    return Array.from(map.values()).sort(
      (a, b) => b.pending + b.progress - (a.pending + a.progress) || a.name.localeCompare(b.name),
    )
  }, [mechanicScopedRows])

  const maxWorkload = useMemo(
    () => Math.max(1, ...mechanicWorkload.map((m) => m.pending + m.progress)),
    [mechanicWorkload],
  )

  const statusDonut = useMemo(() => {
    const total = Math.max(1, counts.overdue + counts.warning + counts.ok)
    const items = [
      { key: 'OVERDUE' as const, label: 'Lewat SLA', value: counts.overdue, color: '#ef4444' },
      { key: 'WARNING' as const, label: 'Mendekati batas', value: counts.warning, color: '#f59e0b' },
      { key: 'OK' as const, label: 'Dalam batas', value: counts.ok, color: '#10b981' },
    ]
    const C = 2 * Math.PI * 32
    let acc = 0
    const segs = items
      .filter((i) => i.value > 0)
      .map((i) => {
        const seg = { ...i, dash: (i.value / total) * C, offset: -acc * C }
        acc += i.value / total
        return seg
      })
    return { items, segs, C }
  }, [counts])

  const maxOverdueDays = useMemo(() => {
    let max = 0
    for (const r of mechanicScopedRows) {
      if (r.status !== 'ACTIVE' || r.sla_status !== 'OVERDUE') continue
      max = Math.max(max, Math.abs(Math.min(0, r.diff_days)))
    }
    return max
  }, [mechanicScopedRows])

  const scopePillLabel = useMemo(() => {
    if (useAllMechanics) return 'Semua mekanik'
    const count = selectedMechanics.size + (includeUnassigned ? 1 : 0)
    const isExactPilot3 =
      !includeUnassigned &&
      selectedMechanics.size === PILOT_CANONICALS.length &&
      PILOT_CANONICALS.every((p) => selectedMechanics.has(p))
    if (isExactPilot3) return `3 mekanik percontohan ${currentBranch || 'PLB'}`
    if (count === 0) return 'Pilih mekanik'
    if (count === 1 && !includeUnassigned) {
      const only = Array.from(selectedMechanics)[0]
      return allMechanicsSummary.list.find((m) => m.canonical === only)?.label || only
    }
    return `${count} mekanik dipilih`
  }, [useAllMechanics, selectedMechanics, includeUnassigned, currentBranch, allMechanicsSummary.list])

  const scopeNamesLabel = useMemo(() => {
    if (useAllMechanics) return 'Seluruh mekanik cabang'
    const names = Array.from(selectedMechanics).map(
      (c) => allMechanicsSummary.list.find((m) => m.canonical === c)?.label || c,
    )
    if (includeUnassigned) names.push('Belum di-assign')
    return names.join(', ')
  }, [useAllMechanics, selectedMechanics, includeUnassigned, allMechanicsSummary.list])

  const sortKey = `${sortField}|${sortAsc ? 'asc' : 'desc'}`
  const handleSortSelect = (key: string) => {
    const [field, dir] = key.split('|')
    setSortField(field as SortField)
    setSortAsc(dir === 'asc')
    setPage(1)
  }

  const maxMechTotal = Math.max(1, ...allMechanicsSummary.list.map((m) => m.total))
  const overdueSharePct = counts.activeTotal > 0 ? Math.round((counts.overdue / counts.activeTotal) * 100) : 0

  return (
    <div className="wo-page">
      <div className="wo-shell">
        <header className="wo-head">
          <div className="wo-head-top">
            <nav className="wo-crumbs" aria-label="Breadcrumb">
              <span>Plan Service</span>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
              <span className="is-current">Monitor WO</span>
            </nav>
            <span className="wo-sync" title={`Akun: ${owner}`}>
              <i className={dataSource === 'BITRIX_LISTS' ? 'wo-dot green' : 'wo-dot gray'} />
              <span className="wo-sync-label">{dataSource === 'BITRIX_LISTS' ? 'Bitrix lists.php' : 'Arsip ST'} ·</span>
              <span className="wo-sync-time">
                {lastSyncedAt
                  ? new Date(lastSyncedAt).toLocaleString('id-ID', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'belum sync'}
              </span>
            </span>
          </div>

          <div className="wo-head-main">
            <div className="wo-title-block">
              <h1 className="wo-title">Monitor WO</h1>
              <p className="wo-subtitle">Prioritas tindak lanjut</p>
            </div>

            <div className="wo-head-actions">
              <button type="button" className="wo-icon-btn" onClick={handleRefresh} disabled={loading} title="Muat ulang data">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                  <path d="M16 16h5v5" />
                </svg>
              </button>
              <button
                type="button"
                className="wo-btn-export"
                onClick={() => void handleExportExcel()}
                disabled={filtered.length === 0}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <path d="M14 2v6h6" />
                  <path d="M8 13h8" />
                  <path d="M8 17h5" />
                </svg>
                Export Excel
              </button>
              <div className="wo-menu-wrap" ref={moreMenuRef}>
                <button
                  type="button"
                  className="wo-icon-btn"
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-expanded={moreOpen}
                  title="Aksi lain"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="5" cy="12" r="1.7" />
                    <circle cx="12" cy="12" r="1.7" />
                    <circle cx="19" cy="12" r="1.7" />
                  </svg>
                </button>
                {moreOpen && (
                  <div className="wo-menu">
                    {canEdit && dataSource === 'BITRIX_LISTS' && (
                      <button
                        type="button"
                        disabled={syncingBitrix || loading}
                        onClick={() => {
                          setMoreOpen(false)
                          void handleSyncBitrix()
                        }}
                      >
                        {syncingBitrix ? 'Sync Bitrix…' : 'Sync Bitrix sekarang'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={filtered.length === 0}
                      onClick={() => {
                        setMoreOpen(false)
                        void handleExportExcel()
                      }}
                    >
                      Export Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false)
                        handleOpenRulesModal()
                      }}
                    >
                      Tabel Resolution ({catalog.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false)
                        void openWaModal()
                      }}
                    >
                      Notif WA 08:00
                    </button>
                    <div className="wo-menu-sep" />
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false)
                        setShowExtraFilters((v) => !v)
                      }}
                    >
                      {showExtraFilters ? 'Sembunyikan' : 'Tampilkan'} filter lanjutan
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Cakupan data */}
        <section className="wo-card wo-scope">
          <div className="wo-scope-row">
            <span className="wo-scope-label">Cakupan data</span>
            <div className="wo-menu-wrap" ref={mechMenuRef}>
              <button
                type="button"
                className="wo-scope-pill"
                onClick={() => setMechMenuOpen((o) => !o)}
                aria-expanded={mechMenuOpen}
              >
                {scopePillLabel}
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>

              {mechMenuOpen && (
                <div className="wo-menu is-scope">
                  <div className="wo-scope-menu-head">
                    <strong>Pilih Mekanik</strong>
                    <div className="wo-chip-row">
                      <button type="button" onClick={selectPilot3}>3 PLB</button>
                      <button type="button" onClick={selectAllMechanics}>Semua</button>
                      <button type="button" onClick={clearMechanics}>Reset</button>
                    </div>
                  </div>
                  <input
                    type="text"
                    className="wo-scope-search"
                    placeholder="Cari nama mekanik…"
                    value={mechSearch}
                    onChange={(e) => setMechSearch(e.target.value)}
                  />
                  <div className="wo-scope-list">
                    {filteredMechanicChecklist.map((m) => {
                      const checked = useAllMechanics || selectedMechanics.has(m.canonical)
                      return (
                        <label key={m.canonical} className="wo-scope-item">
                          <span>
                            <input type="checkbox" checked={checked} onChange={() => toggleMechanicInChecklist(m.canonical)} />
                            <span className="wo-avatar sm">{initialsOf(m.label)}</span>
                            <span style={{ fontWeight: checked ? 650 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.label}
                            </span>
                          </span>
                          <span className="n">{m.total}</span>
                        </label>
                      )
                    })}

                    <label className="wo-scope-item is-unassigned">
                      <span>
                        <input
                          type="checkbox"
                          checked={useAllMechanics || includeUnassigned}
                          onChange={() => {
                            setUseAllMechanics(false)
                            setIncludeUnassigned((v) => !v)
                            setPage(1)
                          }}
                        />
                        <span>Belum di-assign</span>
                      </span>
                      <span className="n">{allMechanicsSummary.unassignedTotal}</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
            <span className="wo-scope-names" title={scopeNamesLabel}>{scopeNamesLabel}</span>
            <button type="button" className="wo-link" onClick={selectAllMechanics}>Lihat semua mekanik</button>
          </div>

          {!useAllMechanics && (
            <div className="wo-scope-warn">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 16v-4" />
                <path d="M12 8h.01" />
              </svg>
              <span>Angka berikut belum mewakili seluruh cabang.</span>
            </div>
          )}
        </section>

        {/* Kartu metrik */}
        <section className="wo-card wo-metrics">
          <div className="wo-metric is-overdue">
            <div className="wo-overdue-main">
              <span className="wo-micon red">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 6v6l4 2" />
                </svg>
              </span>
              <div>
                <strong className="wo-metric-red">{counts.overdue} WO lewat SLA</strong>
                <span className="wo-metric-sub">{overdueSharePct}% dari WO aktif</span>
              </div>
            </div>
            <span className="wo-metric-note">Batas waktu berdasarkan Type WO</span>
          </div>

          <div className="wo-metric">
            <span className="wo-micon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <path d="M16 2v4" />
                <path d="M8 2v4" />
                <path d="M3 10h18" />
              </svg>
            </span>
            <strong className="wo-metric-dark">{counts.activeTotal} WO aktif</strong>
          </div>

          <div className="wo-metric">
            <span className="wo-micon amber">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                <path d="M12 9v4" />
                <path d="M12 17h.01" />
              </svg>
            </span>
            <strong className="wo-metric-amber">{counts.warning} mendekati batas</strong>
          </div>

          <div className="wo-metric">
            <span className="wo-micon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <path d="M16 2v4" />
                <path d="M8 2v4" />
                <path d="M3 10h18" />
              </svg>
            </span>
            <div>
              <span className="wo-metric-label">Keterlambatan terlama</span>
              <strong className="wo-metric-big">{maxOverdueDays} hari</strong>
            </div>
          </div>
        </section>

        {/* Customer dengan WO lewat SLA */}
        {overdueCustomers.length > 0 && (
          <section className="wo-card wo-customers">
            <div className="wo-cust-intro">
              <strong>Customer dengan WO lewat SLA</strong>
              <span>Berdasarkan customer pada WO overdue</span>
            </div>
            {overdueCustomers.map((c) => (
              <div key={c.name} className="wo-cust-col">
                <span className="wo-cust-name">{c.name}</span>
                <strong className="wo-cust-count">{c.count} WO</strong>
              </div>
            ))}
          </section>
        )}

        {/* Status WO aktif (donut) + beban mekanik (diagram batang) */}
        <section className="wo-insight-row">
          <div className="wo-card wo-status-card">
            <div className="wo-card-title">Status WO aktif</div>
            <div className="wo-status-body">
              <div
                className="wo-donut"
                title={`${counts.overdue} lewat SLA · ${counts.warning} mendekati batas · ${counts.ok} dalam batas`}
              >
                <svg viewBox="0 0 84 84" aria-hidden="true">
                  <circle className="wo-donut-track" cx="42" cy="42" r="32" />
                  {statusDonut.segs.map((s) => (
                    <circle
                      key={s.key}
                      className="wo-donut-seg"
                      cx="42"
                      cy="42"
                      r="32"
                      stroke={s.color}
                      strokeDasharray={`${s.dash} ${statusDonut.C}`}
                      strokeDashoffset={s.offset}
                      transform="rotate(-90 42 42)"
                    />
                  ))}
                </svg>
                <div className="wo-donut-center">
                  <strong>{counts.activeTotal}</strong>
                  <span>AKTIF</span>
                </div>
              </div>
              <div className="wo-donut-legend">
                {statusDonut.items.map((it) => (
                  <button
                    key={it.key}
                    type="button"
                    className={`wo-dlegend${slaFilter === it.key ? ' is-on' : ''}`}
                    onClick={() => handleDeckSla(it.key)}
                    title={`Filter ${it.label}`}
                  >
                    <i style={{ background: it.color }} />
                    <span>{it.label}</span>
                    <b>{it.value}</b>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="wo-card wo-workload">
            <div className="wo-card-head">
              <div className="wo-card-title">Beban mekanik</div>
              <span className="wo-workload-legend">
                <i className="pend" />
                Pending (lewat SLA)
                <i className="prog" />
                Progress (dalam batas)
              </span>
              <span className="wo-card-count">{mechanicWorkload.length} mekanik</span>
            </div>
            <div className="wo-wtable-head">
              <span>Mekanik</span>
              <span />
              <span>Pending</span>
              <span>Progress</span>
            </div>
            <div className="wo-wrows">
              {mechanicWorkload.map((m) => (
                <button
                  key={m.canonical || m.name}
                  type="button"
                  className="wo-wrow"
                  title={
                    m.canonical
                      ? `${m.name}: ${m.pending} pending, ${m.progress} progress — klik untuk filter mekanik ini`
                      : `${m.name}: ${m.pending} pending, ${m.progress} progress`
                  }
                  onClick={() => {
                    if (m.canonical) focusMechanic(m.canonical)
                  }}
                >
                  <span className="wo-wname">
                    <span className="wo-avatar sm">{initialsOf(m.name)}</span>
                    <span>{m.name}</span>
                  </span>
                  <span className="wo-wbar">
                    {m.pending > 0 && (
                      <i className="pend" style={{ width: `${(m.pending / maxWorkload) * 100}%` }} />
                    )}
                    {m.progress > 0 && (
                      <i className="prog" style={{ width: `${(m.progress / maxWorkload) * 100}%` }} />
                    )}
                  </span>
                  <span className={`wo-wval is-pending${m.pending === 0 ? ' is-zero' : ''}`}>{m.pending}</span>
                  <span className={`wo-wval is-progress${m.progress === 0 ? ' is-zero' : ''}`}>{m.progress}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Tab status + toggle tampilan */}
        <div className="wo-tabs-row">
          <div className="wo-tabs" role="tablist" aria-label="Status WO">
            {(
              [
                { key: 'ACTIVE', label: 'In Progress', count: counts.activeTotal },
                { key: 'CLOSED', label: 'Close', count: counts.closedTotal },
                { key: 'ALL', label: 'Semua', count: counts.allTotal },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={statusTab === t.key}
                className={`wo-tab${statusTab === t.key ? ' is-active' : ''}`}
                onClick={() => {
                  setStatusTab(t.key)
                  if (t.key === 'CLOSED') setSlaFilter('ALL')
                  setPage(1)
                }}
              >
                {t.label}
                <span className="wo-tab-n">{t.count}</span>
              </button>
            ))}
          </div>

          <div className="wo-viewtoggle" aria-label="Mode tampilan">
            {(
              [
                { key: 'TABLE', label: 'Tabel' },
                { key: 'BOARD', label: 'Board' },
              ] as const
            ).map((v) => (
              <button
                key={v.key}
                type="button"
                className={viewMode === v.key ? 'is-active' : undefined}
                aria-pressed={viewMode === v.key}
                onClick={() => setViewMode(v.key)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        {/* Filter */}
        <div className="wo-filters">
          <div className="wo-search-wrap">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              className="wo-search"
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              placeholder="Cari WO, customer, unit..."
              aria-label="Cari WO"
            />
          </div>

          <div className="wo-select-wrap">
            <select
              className="wo-select is-narrow"
              value={slaFilter}
              onChange={(e) => {
                setSlaFilter(e.target.value as 'ALL' | WoSlaStatus)
                setPage(1)
              }}
              aria-label="Filter SLA"
            >
              <option value="ALL">Semua SLA</option>
              <option value="OVERDUE">Lewat SLA</option>
              <option value="WARNING">Mendekati batas</option>
              <option value="OK">Aman</option>
            </select>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </div>

          <div className="wo-select-wrap">
            <select
              className="wo-select is-stage"
              value={workflowFilter}
              onChange={(e) => {
                setWorkflowFilter(e.target.value)
                setPage(1)
              }}
              aria-label="Filter Stage Bitrix"
            >
              <option value="ALL">Semua Stage Bitrix</option>
              {availableWorkflows.map((wf) => (
                <option key={wf} value={wf}>{wf}</option>
              ))}
            </select>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </div>

          <button
            type="button"
            className="wo-btn-filter"
            aria-pressed={showExtraFilters}
            onClick={() => setShowExtraFilters((v) => !v)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="21" x2="14" y1="6" y2="6" />
              <line x1="10" x2="3" y1="6" y2="6" />
              <line x1="21" x2="12" y1="12" y2="12" />
              <line x1="8" x2="3" y1="12" y2="12" />
              <line x1="21" x2="16" y1="18" y2="18" />
              <line x1="12" x2="3" y1="18" y2="18" />
              <circle cx="12" cy="6" r="2" />
              <circle cx="10" cy="12" r="2" />
              <circle cx="14" cy="18" r="2" />
            </svg>
            Filter lainnya
          </button>

          <div className="wo-filters-spacer" />

          <div className="wo-select-wrap is-sort-wrap">
            <select
              className="wo-select is-sort"
              value={sortKey}
              onChange={(e) => handleSortSelect(e.target.value)}
              aria-label="Urutkan"
            >
              <option value="diff_days|asc">Keterlambatan terlama ↓</option>
              <option value="wo_date|desc">Tanggal WO terbaru</option>
              <option value="wo_number|asc">Nomor WO</option>
              <option value="mechanic|asc">Nama mekanik</option>
              <option value="workflow_status|asc">Stage Bitrix</option>
            </select>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </div>
        </div>

        {showExtraFilters && (
          <div className="wo-extra">
            <select
              className="wo-select"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value)
                setPage(1)
              }}
              aria-label="Filter Type WO"
            >
              <option value="ALL">Semua Type WO</option>
              {availableTypes.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <select
              className="wo-select"
              value={dataSource}
              onChange={(e) => handleChangeDataSource(e.target.value as DataSourceMode)}
              aria-label="Sumber data"
            >
              <option value="BITRIX_LISTS">Bitrix In Progress (lists.php)</option>
              <option value="ST_ARCHIVE">Arsip Lengkap ST</option>
            </select>
            <button
              type="button"
              className="wo-btn-ghost"
              onClick={() => {
                setSlaFilter('ALL')
                setTypeFilter('ALL')
                setWorkflowFilter('ALL')
                setSearch('')
                setPage(1)
              }}
            >
              Reset Filter
            </button>
          </div>
        )}

        {selectedWos.size > 0 && canEdit && (
          <div
            className="wo-extra"
            style={{ borderColor: 'var(--wo-blue-line)', background: 'var(--wo-blue-soft)' }}
          >
            <strong style={{ fontSize: '0.8rem' }}>{selectedWos.size} WO dipilih</strong>
            <select className="wo-select" value={bulkMechanic} onChange={(e) => setBulkMechanic(e.target.value)} style={{ minWidth: 195 }}>
              {mechanics.map((m) => (
                <option key={m.canonical} value={m.canonical}>{m.label}</option>
              ))}
              <option value="">(Kosongkan Mekanik)</option>
            </select>
            <button type="button" className="wo-btn-ghost" disabled={saving} onClick={handleBulkAssignMechanic}>
              {saving ? 'Menyimpan...' : 'Assign Mekanik'}
            </button>
            <button type="button" className="wo-btn-ghost" onClick={() => setSelectedWos(new Set())}>
              Batal
            </button>
          </div>
        )}

        {syncWarning && <div className="wo-notice">{syncWarning}</div>}
        {error && <div className="wo-notice is-error">{error}</div>}

        {/* Daftar WO */}
        <section className="wo-card wo-tablecard">
          <div className="wo-table-head">
            <strong>WO yang perlu ditinjau</strong>
            <span>Klik baris untuk detail lengkap</span>
          </div>

          {viewMode === 'BOARD' ? (
            <div className="wo-board">
              {boardGroups.map((col) => (
                <div key={col.key} className="wo-board-col" style={{ borderTop: `2px solid ${col.accent}` }}>
                  <div className="wo-board-head">
                    <span>{col.title}</span>
                    <span className="n">{col.items.length}</span>
                  </div>
                  <div className="wo-board-list">
                    {col.items.slice(0, 50).map((wo) => {
                      const sla = slaInfo(wo)
                      const tone = STAGE_TONE[wo.workflow_status || ''] || 'gray'
                      return (
                        <div key={wo.id} className="wo-board-card" onClick={() => openDetailModal(wo)}>
                          <div className="wo-bc-top">
                            <span className="wo-num">{wo.wo_number}</span>
                            <span className={`wo-stage-pill is-${tone}`}>
                              <i />
                              {wo.workflow_status || (wo.status === 'ACTIVE' ? 'In Progress' : 'Close')}
                            </span>
                          </div>
                          <div className="wo-bc-cust">{wo.customer || '-'}</div>
                          <div className="wo-bc-meta">
                            {wo.unit_model || '-'} · {shortJob(wo.job_description, wo.unit_model)}
                          </div>
                          <div className="wo-bc-foot">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                              <span className="wo-avatar sm">{initialsOf(wo.mechanic_display)}</span>
                              <span className="wo-mech-name">{wo.mechanic_display}</span>
                            </span>
                            <span className={`wo-sla-pill ${sla.cls}`}>{sla.label}</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : isMobile ? (
            <div className="wo-mcards">
              {loading ? (
                <div className="wo-empty-cell" style={{ textAlign: 'center', padding: 20, color: 'var(--wo-muted)' }}>Memuat data WO...</div>
              ) : pagedRows.length === 0 ? (
                <div className="wo-empty-cell" style={{ textAlign: 'center', padding: 20, color: 'var(--wo-muted)' }}>
                  Tidak ada WO yang sesuai filter.
                </div>
              ) : (
                pagedRows.map((wo) => {
                  const sla = slaInfo(wo)
                  const tone = STAGE_TONE[wo.workflow_status || ''] || 'gray'
                  return (
                    <div key={wo.id} className="wo-mcard" onClick={() => openDetailModal(wo)}>
                      <div className="wo-mcard-top">
                        <span className="wo-num">{wo.wo_number}</span>
                        <span className={`wo-stage-pill is-${tone}`}>
                          <i />
                          {wo.workflow_status || (wo.status === 'ACTIVE' ? 'In Progress' : 'Close')}
                        </span>
                      </div>
                      <span className="wo-cust">{wo.customer || '-'}</span>
                      <span className="wo-job">
                        {wo.unit_model || '-'} · {shortJob(wo.job_description, wo.unit_model)}
                      </span>
                      <div className="wo-mcard-foot">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          <span className="wo-avatar sm">{initialsOf(wo.mechanic_display)}</span>
                          <span className="wo-mech-name">{wo.mechanic_display}</span>
                        </span>
                        <span className={`wo-sla-pill ${sla.cls}`}>{sla.label}</span>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          ) : (
            <div className="wo-table-scroll">
              <table className="wo-table">
                <colgroup>
                  {canEdit && <col style={{ width: 34 }} />}
                  <col />
                  <col style={{ width: 136 }} />
                  <col style={{ width: 132 }} />
                  <col style={{ width: 154 }} />
                  <col style={{ width: 140 }} />
                  <col style={{ width: 108 }} />
                </colgroup>
                <thead>
                  <tr>
                    {canEdit && (
                      <th className="wo-th-check">
                        <input
                          type="checkbox"
                          checked={pagedRows.length > 0 && pagedRows.every((r) => selectedWos.has(r.wo_number))}
                          onChange={toggleSelectAllOnPage}
                          aria-label="Pilih semua WO di halaman ini"
                        />
                      </th>
                    )}
                    <th>WO / Customer &amp; Pekerjaan</th>
                    <th>SLA</th>
                    <th>Stage Bitrix</th>
                    <th>PIC Mekanik</th>
                    <th>Catatan Tindak Lanjut</th>
                    <th className="is-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={canEdit ? 7 : 6} className="wo-empty-cell">Memuat data WO...</td>
                    </tr>
                  ) : pagedRows.length === 0 ? (
                    <tr>
                      <td colSpan={canEdit ? 7 : 6} className="wo-empty-cell">
                        Tidak ada WO yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    pagedRows.map((wo) => {
                      const sla = slaInfo(wo)
                      const tone = STAGE_TONE[wo.workflow_status || ''] || 'gray'
                      return (
                        <tr
                          key={wo.id}
                          onClick={() => openDetailModal(wo)}
                          className={selectedWos.has(wo.wo_number) ? 'is-selected' : undefined}
                        >
                          {canEdit && (
                            <td
                              className="wo-td-check"
                              onClick={(e) => {
                                e.stopPropagation()
                                toggleSelectWo(wo.wo_number)
                              }}
                            >
                              <input type="checkbox" checked={selectedWos.has(wo.wo_number)} onChange={() => {}} />
                            </td>
                          )}
                          <td>
                            <div className="wo-c-wo">
                              <span className="wo-num">{wo.wo_number}</span>
                              <div className="wo-wo-meta">
                                <span className="wo-cust">{wo.customer || '-'}</span>
                                <span className="wo-job">
                                  {wo.unit_model || '-'} · {shortJob(wo.job_description, wo.unit_model)}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="wo-c-sla">
                              <span className={`wo-sla-pill ${sla.cls}`}>{sla.label}</span>
                              <span className="wo-sla-sub">Umur {wo.age_days} · Batas {wo.rule.maxDays} hari</span>
                            </div>
                          </td>
                          <td>
                            <span className={`wo-stage-pill is-${tone}`}>
                              <i />
                              {wo.workflow_status || (wo.status === 'ACTIVE' ? 'In Progress' : 'Close')}
                            </span>
                          </td>
                          <td>
                            <div className="wo-c-mech">
                              <span className="wo-avatar">{initialsOf(wo.mechanic_display)}</span>
                              <span className={`wo-mech-name${wo.mechanic ? '' : ' is-unassigned'}`}>
                                {wo.mechanic_display}
                              </span>
                            </div>
                          </td>
                          <td>
                            {wo.notes && wo.notes.trim() ? (
                              <span className="wo-note" title={wo.notes}>{wo.notes}</span>
                            ) : (
                              <span className="wo-note is-empty">Belum ada catatan</span>
                            )}
                          </td>
                          <td
                            className="wo-td-action"
                            onClick={(e) => {
                              e.stopPropagation()
                              void handleCopyWa(wo)
                            }}
                          >
                            <button type="button" className="wo-copy-btn">
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="8" y="8" width="13" height="13" rx="2" />
                                <path d="M4 16V5a2 2 0 0 1 2-2h10" />
                              </svg>
                              Copy WA
                            </button>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {viewMode === 'TABLE' && totalPages > 1 && (
            <div className="wo-list-foot">
              <span>
                Menampilkan {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} dari {filtered.length} WO
              </span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button type="button" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Prev
                </button>
                <span className="wo-page-num">{safePage} / {totalPages}</span>
                <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  Next
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Analitik pendukung */}
        <button
          type="button"
          className="wo-analytics"
          aria-expanded={summaryOpen}
          onClick={() => setSummaryOpen((v) => !v)}
        >
          <svg
            className={summaryOpen ? 'is-open' : undefined}
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
          <strong>Analitik pendukung</strong>
          <span className="wo-analytics-sub">Tren masuk · Pipeline stage · Beban mekanik</span>
          <span className="wo-analytics-note">Stage Bitrix bukan bukti progres fisik pekerjaan.</span>
        </button>

        {summaryOpen && (
          <div className="wo-analytics-body">
            <WoInsightDeck
              rows={mechanicScopedRows}
              mechanics={allMechanicsSummary.list}
              slaFilter={slaFilter}
              workflowFilter={workflowFilter}
              onSla={handleDeckSla}
              onStage={handleDeckStage}
              onMechanic={focusMechanic}
              stageColors={STAGE_COLORS}
            />
          </div>
        )}
      </div>
      {/* Modal Detail & Edit WO */}
      {detailWo && (
        <div
          onClick={() => setDetailWo(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: isMobile ? 'flex-end' : 'center',
            justifyContent: 'center',
            padding: isMobile ? 0 : 16,
            zIndex: 1000,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: isMobile ? '18px 18px 0 0' : 18,
              maxWidth: 560,
              width: '100%',
              padding: 22,
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 40px rgba(15, 23, 42, 0.16)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#0F172A' }}>Detail WO {detailWo.wo_number}</h3>
                <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: 2 }}>{detailWo.customer || '-'}</div>
              </div>
              <button type="button" style={pillHeaderBtn} onClick={() => setDetailWo(null)}>Tutup</button>
            </div>

            <div style={{ display: 'grid', gap: 7, fontSize: '0.82rem', marginBottom: 14, color: '#334155' }}>
              <div><strong>Unit / SN:</strong> {detailWo.unit_model || '-'} / {detailWo.serial_number || '-'}</div>
              <div><strong>Pekerjaan:</strong> {detailWo.job_description || '-'}</div>
              <div><strong>Tanggal WO:</strong> {fmtShortDate(detailWo.wo_date)} · <strong>Umur:</strong> {detailWo.age_days} hari (Batas {detailWo.rule.maxDays} hari)</div>
              <div><strong>Stage Bitrix:</strong> <WorkflowStageBadge stage={detailWo.workflow_status} fallbackStatus={detailWo.status} /></div>
            </div>

            <div style={{ display: 'grid', gap: 10, paddingTop: 12, borderTop: '1px solid #F1F5F9' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Mekanik</label>
                <select className="input" value={editMechanic} disabled={!canEdit} onChange={(e) => setEditMechanic(e.target.value)} style={{ width: '100%' }}>
                  <option value="">-- Belum Di-assign --</option>
                  {mechanics.map((m) => (
                    <option key={m.canonical} value={m.canonical}>{m.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Type WO (Resolution)</label>
                <select className="input" value={editTypeWo} disabled={!canEdit} onChange={(e) => setEditTypeWo(e.target.value)} style={{ width: '100%' }}>
                  {catalog.map((c) => (
                    <option key={c.typeWo} value={c.typeWo}>{c.typeWo} — {c.desc} ({c.maxDays} hari)</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Override Status</label>
                <select className="input" value={editManualStatus} disabled={!canEdit} onChange={(e) => setEditManualStatus(e.target.value)} style={{ width: '100%' }}>
                  <option value="">Ikuti Status Bitrix ({detailWo.st_status})</option>
                  <option value="ACTIVE">Paksa In Progress</option>
                  <option value="CLOSED">Tandai Close</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Catatan</label>
                <input type="text" className="input" value={editNotes} disabled={!canEdit} onChange={(e) => setEditNotes(e.target.value)} placeholder="Catatan progress..." style={{ width: '100%' }} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 16 }}>
              <button type="button" style={pillHeaderBtn} onClick={() => handleCopyWa(detailWo)}>Copy WA</button>
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveDetail}
                  style={{ ...pillHeaderBtn, background: '#2563EB', borderColor: '#2563EB', color: '#FFFFFF', fontWeight: 700 }}
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Tabel Resolution (35 Type WO) + Upload Excel */}
      {showRulesModal && (
        <div
          onClick={() => setShowRulesModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 1000,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 18,
              maxWidth: 780,
              width: '100%',
              padding: 22,
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 20px 40px rgba(15, 23, 42, 0.16)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#0F172A' }}>Master Tabel Type WO & Resolution (Hari)</h3>
                <div style={{ fontSize: '0.76rem', color: '#64748B' }}>
                  35 kode Type WO. Upload Excel untuk memperbarui batas resolution atau mapping WO→Mekanik.
                </div>
              </div>
              <button type="button" style={pillHeaderBtn} onClick={() => setShowRulesModal(false)}>Tutup</button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <input
                type="text"
                className="input"
                placeholder="Cari Type WO / Deskripsi..."
                value={ruleSearch}
                onChange={(e) => setRuleSearch(e.target.value)}
                style={{ flex: '1 1 220px' }}
              />
              {canEdit && (
                <>
                  <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={(e) => handleExcelUpload(e.target.files?.[0])} />
                  <button type="button" style={pillHeaderBtn} onClick={() => fileInputRef.current?.click()}>
                    Upload Excel
                  </button>
                </>
              )}
            </div>

            <div style={{ fontSize: '0.72rem', color: '#64748B', marginBottom: 10 }}>
              Prefix fallback: {Object.entries(prefixMap).map(([p, t]) => `${p}→${t}`).join(' · ')}
            </div>

            <div style={{ overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 12, flex: 1 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', position: 'sticky', top: 0 }}>
                    <th style={{ padding: '9px 12px', textAlign: 'left', color: '#64748B' }}>Type WO</th>
                    <th style={{ padding: '9px 12px', textAlign: 'left', color: '#64748B' }}>Desc</th>
                    <th style={{ padding: '9px 12px', textAlign: 'left', color: '#64748B' }}>Jenis WO</th>
                    <th style={{ padding: '9px 12px', textAlign: 'right', color: '#64748B' }}>Resolution (Hari)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCatalog.map((item) => (
                    <tr key={item.typeWo} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '8px 12px', fontWeight: 750, color: '#0F172A' }}>{item.typeWo}</td>
                      <td style={{ padding: '8px 12px', color: '#334155' }}>{item.desc}</td>
                      <td style={{ padding: '8px 12px', color: '#64748B' }}>{item.jenisWo}</td>
                      <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          disabled={!canEdit}
                          className="input"
                          value={editingCatalog[item.typeWo] ?? item.maxDays}
                          onChange={(e) => setEditingCatalog((prev) => ({ ...prev, [item.typeWo]: Number(e.target.value) || 1 }))}
                          style={{ width: 76, textAlign: 'right', padding: '4px 8px', fontVariantNumeric: 'tabular-nums' }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canEdit && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveCatalog}
                  style={{ ...pillHeaderBtn, background: '#2563EB', borderColor: '#2563EB', color: '#FFFFFF', fontWeight: 700 }}
                >
                  {saving ? 'Menyimpan...' : 'Simpan Resolution'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Notif WA 08:00 */}
      {showWaModal && waConfig && (
        <div
          onClick={() => setShowWaModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 1000,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 18,
              maxWidth: 640,
              width: '100%',
              padding: 22,
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 40px rgba(15, 23, 42, 0.16)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#0F172A' }}>Notifikasi WA Pagi ({waConfig.sendTime} WIB)</h3>
              <button type="button" style={pillHeaderBtn} onClick={() => setShowWaModal(false)}>Tutup</button>
            </div>

            <div style={{ display: 'grid', gap: 12, fontSize: '0.82rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, cursor: 'pointer', color: '#0F172A' }}>
                <input type="checkbox" checked={waConfig.enabled} disabled={!canEdit} onChange={(e) => setWaConfig({ ...waConfig, enabled: e.target.checked })} />
                Aktifkan pengiriman otomatis setiap pagi ({waConfig.sendTime} WIB)
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Jam Kirim (WIB)</label>
                  <input type="time" className="input" value={waConfig.sendTime} disabled={!canEdit} onChange={(e) => setWaConfig({ ...waConfig, sendTime: e.target.value })} style={{ width: '100%' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Nomor WA Tujuan</label>
                  <input type="text" className="input" value={waConfig.targetPhone} disabled={!canEdit} onChange={(e) => setWaConfig({ ...waConfig, targetPhone: e.target.value })} style={{ width: '100%' }} />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Cakupan</label>
                  <select className="input" value={waConfig.scope} disabled={!canEdit} onChange={(e) => setWaConfig({ ...waConfig, scope: e.target.value as 'PILOT_3' | 'ALL' })} style={{ width: '100%' }}>
                    <option value="PILOT_3">3 Mekanik Percontohan PLB</option>
                    <option value="ALL">Semua WO In Progress</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Filter SLA</label>
                  <select className="input" value={waConfig.slaFilter} disabled={!canEdit} onChange={(e) => setWaConfig({ ...waConfig, slaFilter: e.target.value as 'OVERDUE_WARNING' | 'ACTIVE_ALL' })} style={{ width: '100%' }}>
                    <option value="ACTIVE_ALL">Semua WO Aktif</option>
                    <option value="OVERDUE_WARNING">Hanya Overdue & Warning</option>
                  </select>
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: '#334155' }}>
                <input type="checkbox" checked={waConfig.workdaysOnly} disabled={!canEdit} onChange={(e) => setWaConfig({ ...waConfig, workdaysOnly: e.target.checked })} />
                Kirim hanya hari kerja (Senin–Jumat)
              </label>

              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Preview Pesan WA</div>
                <pre style={{ margin: 0, padding: 12, borderRadius: 12, background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '0.76rem', whiteSpace: 'pre-wrap', maxHeight: 210, overflowY: 'auto', fontFamily: 'inherit', color: '#0F172A' }}>
                  {waPreview || '(Memuat preview...)'}
                </pre>
              </div>
            </div>

            {canEdit && (
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginTop: 16 }}>
                <button type="button" style={pillHeaderBtn} disabled={waBusy} onClick={handleSendTestWa}>
                  {waBusy ? 'Mengirim...' : 'Kirim Test WA'}
                </button>
                <button
                  type="button"
                  disabled={waBusy}
                  onClick={handleSaveWaConfig}
                  style={{ ...pillHeaderBtn, background: '#2563EB', borderColor: '#2563EB', color: '#FFFFFF', fontWeight: 700 }}
                >
                  {waBusy ? 'Menyimpan...' : 'Simpan Pengaturan'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
