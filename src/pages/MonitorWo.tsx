import { MONITOR_WO_CHANGED_EVENT, REALTIME_RECONNECTED_EVENT } from '../db'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { notify } from '../notify'
import { useAuth } from '../auth'
import { getBranchSession } from '../pocketbase'
import { useIsMobile } from '../utils/useIsMobile'
import {
  PILOT_MECHANICS,
  type WoResolutionRule,
  type WoSlaStatus,
  type WoTypeCatalogEntry,
} from '../utils/woResolution'
import {
  MechanicAvatar,
  ModernKpiCard,
  SlaBadge,
  ThickDonutSection,
  WorkflowStageBadge,
  type DonutSlice,
} from '../components/MonitorWoWidgets'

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

const cardShell: React.CSSProperties = {
  background: '#FFFFFF',
  border: '1px solid #E2E8F0',
  borderRadius: 18,
  padding: '18px 20px',
  boxShadow: '0 4px 20px -4px rgba(15, 23, 42, 0.04)',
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

  const [showExtraFilters, setShowExtraFilters] = useState<boolean>(false)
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

  const slaSlices = useMemo<DonutSlice[]>(() => {
    if (statusTab === 'CLOSED') {
      return [{ key: 'CLOSED', label: 'Close / Completed', value: counts.closedTotal, color: '#2563EB' }]
    }
    return [
      { key: 'OVERDUE', label: 'Overdue (Melebihi Batas)', value: counts.overdue, color: '#EF4444' },
      { key: 'WARNING', label: 'Warning (Mendekati Batas)', value: counts.warning, color: '#F59E0B' },
      { key: 'OK', label: 'Aman (On-Track)', value: counts.ok, color: '#10B981' },
    ]
  }, [counts, statusTab])

  const stageBreakdown = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of analyticsScopedRows) {
      const st = r.workflow_status || (r.status === 'ACTIVE' ? 'In Progress' : 'Close')
      map.set(st, (map.get(st) || 0) + 1)
    }
    return Array.from(map.entries())
      .map(([label, value]) => ({ label, value, color: STAGE_COLORS[label] || '#2563EB' }))
      .sort((a, b) => b.value - a.value)
  }, [analyticsScopedRows])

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

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((prev) => !prev)
    else {
      setSortField(field)
      setSortAsc(true)
    }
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

  const maxMechTotal = Math.max(1, ...allMechanicsSummary.list.map((m) => m.total))
  const maxStageTotal = Math.max(1, ...stageBreakdown.map((s) => s.value))
  const overdueSharePct = counts.activeTotal > 0 ? Math.round((counts.overdue / counts.activeTotal) * 100) : 0

  return (
    <div
      style={{
        background: 'linear-gradient(180deg, #F3F6FC 0%, #F8FAFC 100%)',
        minHeight: 'calc(100vh - 54px)',
        padding: isMobile ? '14px 12px 32px' : '22px 26px 40px',
      }}
    >
      <div style={{ maxWidth: 1440, margin: '0 auto' }}>
        {/* Header Bar */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            marginBottom: 18,
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: isMobile ? '1.3rem' : '1.55rem', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Monitor WO (In Progress vs Close)
            </h1>
            <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: 3 }}>
              Akun: <strong style={{ color: '#334155' }}>{owner}</strong> ·{' '}
              {dataSource === 'BITRIX_LISTS' ? 'Bitrix In Progress (lists.php)' : 'Arsip Lengkap ST'} · Sync{' '}
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                {lastSyncedAt
                  ? new Date(lastSyncedAt).toLocaleString('id-ID', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '-'}
              </span>
              {dataSource === 'BITRIX_LISTS' ? ' · Auto 5 menit' : ''}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <button type="button" style={pillHeaderBtn} onClick={handleOpenRulesModal}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
              Tabel Resolution ({catalog.length})
            </button>
            <button type="button" style={pillHeaderBtn} onClick={openWaModal}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              Notif WA 08:00
            </button>
            <button
              type="button"
              style={{ ...pillHeaderBtn, opacity: filtered.length === 0 ? 0.5 : 1 }}
              onClick={handleExportExcel}
              disabled={filtered.length === 0}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" x2="12" y1="15" y2="3" />
              </svg>
              Export Excel
            </button>
            <button
              type="button"
              style={{ ...pillHeaderBtn, background: '#EFF6FF', borderColor: '#BFDBFE', color: '#1D4ED8' }}
              onClick={handleRefresh}
              disabled={loading}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
              {loading ? 'Memuat...' : 'Refresh'}
            </button>
            {dataSource === 'BITRIX_LISTS' && canEdit && (
              <button
                type="button"
                onClick={handleSyncBitrix}
                disabled={syncingBitrix || loading}
                style={{
                  ...pillHeaderBtn,
                  background: '#2563EB',
                  borderColor: '#2563EB',
                  color: '#FFFFFF',
                  fontWeight: 700,
                }}
              >
                {syncingBitrix ? 'Syncing...' : 'Sync Bitrix'}
              </button>
            )}
          </div>
        </div>

        {/* 4 Soft-Tinted KPI Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
            gap: 14,
            marginBottom: 16,
          }}
        >
          <ModernKpiCard
            tone="blue"
            label="WO In Progress"
            value={counts.activeTotal}
            sub={mechanicDropdownLabel.replace('Mekanik: ', '')}
            active={statusTab === 'ACTIVE' && slaFilter === 'ALL'}
            onClick={() => {
              setStatusTab('ACTIVE')
              setSlaFilter('ALL')
              setPage(1)
            }}
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" x2="8" y1="13" y2="13" />
                <line x1="16" x2="8" y1="17" y2="17" />
              </svg>
            }
          />

          <ModernKpiCard
            tone="red"
            label="Melebihi Resolution"
            value={counts.overdue}
            sub={`${overdueSharePct}% dari WO aktif`}
            active={statusTab === 'ACTIVE' && slaFilter === 'OVERDUE'}
            onClick={() => {
              setStatusTab('ACTIVE')
              setSlaFilter(slaFilter === 'OVERDUE' ? 'ALL' : 'OVERDUE')
              setPage(1)
            }}
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            }
          />

          <ModernKpiCard
            tone="amber"
            label="Warning / Aman"
            value={counts.warning + counts.ok}
            sub={`${counts.warning} Warning · ${counts.ok} Aman`}
            active={statusTab === 'ACTIVE' && slaFilter === 'OK'}
            onClick={() => {
              setStatusTab('ACTIVE')
              setSlaFilter(slaFilter === 'OK' ? 'ALL' : 'OK')
              setPage(1)
            }}
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
            }
          />

          <ModernKpiCard
            tone="green"
            label="Sudah Close"
            value={counts.closedTotal}
            sub="Completed di Bitrix"
            active={statusTab === 'CLOSED'}
            onClick={() => {
              setStatusTab('CLOSED')
              setSlaFilter('ALL')
              setPage(1)
            }}
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            }
          />
        </div>

        {/* 2-Column Analytics Panels */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
            gap: 16,
            marginBottom: 16,
          }}
        >
          {/* Left Panel: Thick Donut + Stage Bitrix Pill Bars */}
          <div style={cardShell}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#2563EB" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" x2="18" y1="20" y2="10" />
                  <line x1="12" x2="12" y1="20" y2="4" />
                  <line x1="6" x2="6" y1="20" y2="14" />
                </svg>
                <span style={{ fontSize: '0.94rem', fontWeight: 750, color: '#0F172A' }}>
                  Ringkasan SLA & Stage Bitrix
                </span>
              </div>
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  color: '#475569',
                  background: '#F1F5F9',
                  padding: '4px 10px',
                  borderRadius: 999,
                }}
              >
                {statusTab === 'ACTIVE' ? 'In Progress' : statusTab === 'CLOSED' ? 'Close' : 'Semua'} · Klik untuk filter
              </span>
            </div>

            <ThickDonutSection
              centerValue={analyticsScopedRows.length}
              centerCaption="Total WO"
              slices={slaSlices}
              activeKey={slaFilter}
              onSelect={(key) => {
                if (key === 'CLOSED') return
                setSlaFilter((prev) => (prev === key ? 'ALL' : (key as WoSlaStatus)))
                setPage(1)
              }}
            />

            {stageBreakdown.length > 0 && (
              <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid #F1F5F9' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#2563EB" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                  </svg>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>
                    Rincian Stage Bitrix <span style={{ fontWeight: 500, color: '#64748B' }}>(Klik untuk Filter)</span>
                  </span>
                </div>

                <div style={{ display: 'grid', gap: 10 }}>
                  {stageBreakdown.map((st) => {
                    const active = workflowFilter === st.label
                    const pct = Math.max(6, Math.round((st.value / maxStageTotal) * 100))
                    return (
                      <div
                        key={st.label}
                        onClick={() => {
                          setWorkflowFilter((prev) => (prev === st.label ? 'ALL' : st.label))
                          setPage(1)
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          cursor: 'pointer',
                          padding: '3px 6px',
                          borderRadius: 10,
                          background: active ? '#EFF6FF' : 'transparent',
                        }}
                      >
                        <div style={{ width: 175, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ width: 8, height: 8, borderRadius: '50%', background: st.color, flexShrink: 0 }} />
                          <span style={{ fontSize: '0.8rem', fontWeight: active ? 700 : 500, color: active ? '#1D4ED8' : '#334155' }}>
                            {st.label}
                          </span>
                        </div>
                        <div
                          style={{
                            flex: 1,
                            height: 15,
                            background: '#F1F5F9',
                            borderRadius: 999,
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: `${pct}%`,
                              height: '100%',
                              background: st.color,
                              borderRadius: 999,
                              transition: 'width 400ms ease',
                            }}
                          />
                        </div>
                        <span
                          style={{
                            width: 32,
                            textAlign: 'right',
                            fontSize: '0.84rem',
                            fontWeight: 750,
                            color: '#0F172A',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {st.value}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Distribusi Semua Mekanik (Full Vertical Pill Bars) */}
          <div style={cardShell}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#2563EB" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                <span style={{ fontSize: '0.94rem', fontWeight: 750, color: '#0F172A' }}>
                  Distribusi Semua Mekanik ({allMechanicsSummary.list.length})
                </span>
              </div>
              <span style={{ fontSize: '0.73rem', color: '#64748B' }}>Klik nama untuk detail →</span>
            </div>

            <div style={{ display: 'grid', gap: 9 }}>
              {allMechanicsSummary.list.map((m) => {
                const isSelectedSingle =
                  !useAllMechanics && selectedMechanics.size === 1 && selectedMechanics.has(m.canonical)
                const pct = m.total > 0 ? Math.max(4, Math.round((m.total / maxMechTotal) * 100)) : 0
                const barColor = m.overdue > m.total / 2 ? '#EF4444' : '#2563EB'
                return (
                  <div
                    key={m.canonical}
                    onClick={() => selectSingleMechanic(m.canonical)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      cursor: 'pointer',
                      padding: '4px 6px',
                      borderRadius: 10,
                      background: isSelectedSingle ? '#EFF6FF' : 'transparent',
                    }}
                  >
                    <div style={{ width: 185, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 9 }}>
                      <MechanicAvatar name={m.label} />
                      <span style={{ fontSize: '0.82rem', fontWeight: isSelectedSingle ? 700 : 500, color: isSelectedSingle ? '#1D4ED8' : '#1E293B' }}>
                        {m.label}
                      </span>
                    </div>

                    <div
                      style={{
                        flex: 1,
                        height: 15,
                        background: '#F1F5F9',
                        borderRadius: 999,
                        overflow: 'hidden',
                      }}
                    >
                      {m.total > 0 && (
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            background: barColor,
                            borderRadius: 999,
                            transition: 'width 400ms ease',
                          }}
                        />
                      )}
                    </div>

                    <div
                      style={{
                        width: 44,
                        flexShrink: 0,
                        textAlign: 'right',
                        fontSize: '0.84rem',
                        fontWeight: 750,
                        color: '#0F172A',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {m.total}
                    </div>
                  </div>
                )
              })}

              {allMechanicsSummary.unassignedTotal > 0 && (
                <div
                  onClick={() => {
                    setUseAllMechanics(false)
                    setSelectedMechanics(new Set())
                    setIncludeUnassigned(true)
                    setPage(1)
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', padding: '4px 6px', borderRadius: 10 }}
                >
                  <div style={{ width: 185, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 9 }}>
                    <MechanicAvatar name="?" />
                    <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#B45309' }}>Belum Di-assign</span>
                  </div>
                  <div style={{ flex: 1, height: 15, background: '#F1F5F9', borderRadius: 999, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.max(4, Math.round((allMechanicsSummary.unassignedTotal / maxMechTotal) * 100))}%`,
                        height: '100%',
                        background: '#F59E0B',
                        borderRadius: 999,
                      }}
                    />
                  </div>
                  <div style={{ width: 44, flexShrink: 0, textAlign: 'right', fontSize: '0.84rem', fontWeight: 750, fontVariantNumeric: 'tabular-nums' }}>
                    {allMechanicsSummary.unassignedTotal}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Unified Floating Pill Toolbar + Active WO List Directly Below */}
        <div
          style={{
            ...cardShell,
            padding: 0,
            overflow: 'hidden',
          }}
        >
          {/* Toolbar Strip */}
          <div
            style={{
              padding: '12px 18px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              borderBottom: '1px solid #EEF2F6',
              background: '#FFFFFF',
            }}
          >
            {/* Left Pill Switcher + Table/Board */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              {(
                [
                  { key: 'ACTIVE', label: 'In Progress', count: counts.activeTotal },
                  { key: 'CLOSED', label: 'Close', count: counts.closedTotal },
                  { key: 'ALL', label: 'Semua', count: counts.allTotal },
                ] as const
              ).map((t) => {
                const active = statusTab === t.key
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setStatusTab(t.key)
                      if (t.key === 'CLOSED') setSlaFilter('ALL')
                      setPage(1)
                    }}
                    style={{
                      padding: '7px 14px',
                      borderRadius: 999,
                      border: active ? '1px solid #2563EB' : '1px solid #E2E8F0',
                      background: active ? '#2563EB' : '#F8FAFC',
                      color: active ? '#FFFFFF' : '#475569',
                      fontSize: '0.78rem',
                      fontWeight: 650,
                      cursor: 'pointer',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {t.label} ({t.count})
                  </button>
                )
              })}

              <div style={{ width: 1, height: 20, background: '#E2E8F0', margin: '0 4px' }} />

              {(
                [
                  { key: 'TABLE', label: 'Table' },
                  { key: 'BOARD', label: 'Board' },
                ] as const
              ).map((v) => {
                const active = viewMode === v.key
                return (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => setViewMode(v.key)}
                    style={{
                      padding: '7px 13px',
                      borderRadius: 999,
                      border: active ? '1px solid #CBD5E1' : '1px solid transparent',
                      background: active ? '#F1F5F9' : 'transparent',
                      color: active ? '#0F172A' : '#64748B',
                      fontSize: '0.78rem',
                      fontWeight: active ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    {v.label}
                  </button>
                )
              })}
            </div>

            {/* Right Search + Mechanic Checklist Dropdown + Compact Filters */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <div style={{ position: 'relative' }}>
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setPage(1)
                  }}
                  placeholder="Cari WO, Customer, Unit..."
                  style={{
                    padding: '7px 12px 7px 34px',
                    borderRadius: 999,
                    border: '1px solid #E2E8F0',
                    background: '#F8FAFC',
                    fontSize: '0.79rem',
                    color: '#0F172A',
                    width: isMobile ? 165 : 220,
                    outline: 'none',
                  }}
                />
              </div>

              {/* Dropdown Checklist Mekanik */}
              <div ref={mechMenuRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setMechMenuOpen((o) => !o)}
                  style={{
                    ...pillHeaderBtn,
                    background: !useAllMechanics ? '#EFF6FF' : '#FFFFFF',
                    borderColor: !useAllMechanics ? '#BFDBFE' : '#E2E8F0',
                    color: !useAllMechanics ? '#1D4ED8' : '#334155',
                  }}
                >
                  <span>{mechanicDropdownLabel}</span>
                  <span style={{ fontSize: 10 }}>▾</span>
                </button>

                {mechMenuOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: 'calc(100% + 8px)',
                      width: 310,
                      background: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: 14,
                      boxShadow: '0 14px 32px rgba(15, 23, 42, 0.12)',
                      zIndex: 60,
                      padding: 12,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <strong style={{ fontSize: '0.8rem', color: '#0F172A' }}>Pilih Mekanik</strong>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button type="button" className="chip" style={{ fontSize: 11, padding: '2px 8px' }} onClick={selectPilot3}>
                          3 PLB
                        </button>
                        <button type="button" className="chip" style={{ fontSize: 11, padding: '2px 8px' }} onClick={selectAllMechanics}>
                          Semua
                        </button>
                        <button type="button" className="chip" style={{ fontSize: 11, padding: '2px 8px' }} onClick={clearMechanics}>
                          Reset
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      className="input"
                      placeholder="Cari nama mekanik..."
                      value={mechSearch}
                      onChange={(e) => setMechSearch(e.target.value)}
                      style={{ width: '100%', marginBottom: 8, fontSize: '0.78rem' }}
                    />

                    <div style={{ maxHeight: 240, overflowY: 'auto', display: 'grid', gap: 3 }}>
                      {filteredMechanicChecklist.map((m) => {
                        const checked = useAllMechanics || selectedMechanics.has(m.canonical)
                        return (
                          <label
                            key={m.canonical}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                              padding: '5px 7px',
                              borderRadius: 8,
                              cursor: 'pointer',
                              background: checked ? '#F8FAFC' : 'transparent',
                              fontSize: '0.8rem',
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleMechanicInChecklist(m.canonical)}
                              />
                              <MechanicAvatar name={m.label} />
                              <span style={{ color: '#0F172A', fontWeight: checked ? 650 : 500 }}>{m.label}</span>
                            </span>
                            <span style={{ fontSize: '0.74rem', color: '#64748B', fontVariantNumeric: 'tabular-nums' }}>{m.total}</span>
                          </label>
                        )
                      })}

                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 7px 4px',
                          borderTop: '1px dashed #E2E8F0',
                          marginTop: 4,
                          cursor: 'pointer',
                          fontSize: '0.8rem',
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <input
                            type="checkbox"
                            checked={useAllMechanics || includeUnassigned}
                            onChange={() => {
                              setUseAllMechanics(false)
                              setIncludeUnassigned((v) => !v)
                              setPage(1)
                            }}
                          />
                          <span style={{ color: '#B45309', fontWeight: 600 }}>Belum Di-assign</span>
                        </span>
                        <span style={{ fontSize: '0.74rem', color: '#64748B', fontVariantNumeric: 'tabular-nums' }}>
                          {allMechanicsSummary.unassignedTotal}
                        </span>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowExtraFilters((v) => !v)}
                style={{
                  ...pillHeaderBtn,
                  padding: '7px 11px',
                  background: showExtraFilters ? '#EFF6FF' : '#F8FAFC',
                  borderColor: showExtraFilters ? '#BFDBFE' : '#E2E8F0',
                  color: showExtraFilters ? '#1D4ED8' : '#475569',
                }}
                title="Filter Stage, Type WO & Sumber"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="4" x2="20" y1="6" y2="6" />
                  <line x1="7" x2="17" y1="12" y2="12" />
                  <line x1="10" x2="14" y1="18" y2="18" />
                </svg>
              </button>
            </div>
          </div>

          {/* Collapsible Extra Filters */}
          {showExtraFilters && (
            <div
              style={{
                padding: '10px 18px',
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                alignItems: 'center',
                background: '#F8FAFC',
                borderBottom: '1px solid #EEF2F6',
              }}
            >
              {availableWorkflows.length > 0 && (
                <select
                  className="input"
                  value={workflowFilter}
                  onChange={(e) => {
                    setWorkflowFilter(e.target.value)
                    setPage(1)
                  }}
                  style={{ width: 185, fontSize: '0.78rem' }}
                >
                  <option value="ALL">Semua Stage Bitrix</option>
                  {availableWorkflows.map((wf) => (
                    <option key={wf} value={wf}>{wf}</option>
                  ))}
                </select>
              )}
              <select
                className="input"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value)
                  setPage(1)
                }}
                style={{ width: 145, fontSize: '0.78rem' }}
              >
                <option value="ALL">Semua Type WO</option>
                {availableTypes.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <select
                className="input"
                value={dataSource}
                onChange={(e) => handleChangeDataSource(e.target.value as DataSourceMode)}
                style={{ width: 205, fontSize: '0.78rem' }}
              >
                <option value="BITRIX_LISTS">Bitrix In Progress (lists.php)</option>
                <option value="ST_ARCHIVE">Arsip Lengkap ST</option>
              </select>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '0.76rem', padding: '5px 10px' }}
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

          {/* Bulk Assign Bar */}
          {selectedWos.size > 0 && canEdit && (
            <div
              style={{
                padding: '10px 18px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 10,
                background: '#EFF6FF',
                borderBottom: '1px solid #BFDBFE',
                fontSize: '0.8rem',
              }}
            >
              <strong>{selectedWos.size} WO dipilih</strong>
              <select className="input" value={bulkMechanic} onChange={(e) => setBulkMechanic(e.target.value)} style={{ width: 195 }}>
                {mechanics.map((m) => (
                  <option key={m.canonical} value={m.canonical}>{m.label}</option>
                ))}
                <option value="">(Kosongkan Mekanik)</option>
              </select>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={handleBulkAssignMechanic}>
                {saving ? 'Menyimpan...' : 'Assign Mekanik'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setSelectedWos(new Set())}>
                Batal
              </button>
            </div>
          )}

          {syncWarning && (
            <div style={{ padding: '10px 18px', background: '#FFFBEB', color: '#92400E', borderBottom: '1px solid #FDE68A', fontSize: '0.8rem' }}>
              {syncWarning}
            </div>
          )}

          {error && (
            <div style={{ padding: '10px 18px', background: '#FEF2F2', color: '#991B1B', borderBottom: '1px solid #FECACA', fontSize: '0.8rem' }}>
              {error}
            </div>
          )}

          {/* Table / Board / Mobile List inside Unified Card */}
          {viewMode === 'BOARD' ? (
            <div
              style={{
                padding: 16,
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : `repeat(${boardGroups.length}, minmax(250px, 1fr))`,
                gap: 12,
                background: '#F8FAFC',
              }}
            >
              {boardGroups.map((col) => (
                <div key={col.key} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 14, padding: 12 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingBottom: 9,
                      marginBottom: 9,
                      borderBottom: `2px solid ${col.accent}`,
                    }}
                  >
                    <span style={{ fontSize: '0.82rem', fontWeight: 750, color: '#0F172A' }}>{col.title}</span>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748B', fontVariantNumeric: 'tabular-nums' }}>
                      {col.items.length}
                    </span>
                  </div>
                  <div style={{ display: 'grid', gap: 8, maxHeight: 500, overflowY: 'auto' }}>
                    {col.items.slice(0, 50).map((wo) => (
                      <div
                        key={wo.id}
                        onClick={() => openDetailModal(wo)}
                        style={{
                          border: '1px solid #EEF2F6',
                          background: '#F8FAFC',
                          borderRadius: 10,
                          padding: 10,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 750, fontSize: '0.8rem', fontFamily: 'monospace', color: '#0F172A' }}>{wo.wo_number}</span>
                          <WorkflowStageBadge stage={wo.workflow_status} fallbackStatus={wo.status} />
                        </div>
                        <div style={{ fontSize: '0.78rem', fontWeight: 650, color: '#1E293B', marginTop: 6 }}>{wo.customer || '-'}</div>
                        <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: 2 }}>
                          {wo.rule.typeWo} ({wo.rule.maxDays}h) · {wo.unit_model || '-'}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <MechanicAvatar name={wo.mechanic_display} />
                            <span style={{ fontSize: '0.74rem', fontWeight: 600, color: '#334155' }}>{wo.mechanic_display}</span>
                          </div>
                          <SlaBadge slaStatus={wo.sla_status} diffDays={wo.diff_days} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : isMobile ? (
            <div style={{ padding: 12, display: 'grid', gap: 10, background: '#F8FAFC' }}>
              {loading ? (
                <div style={{ padding: 24, textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 12 }}>Memuat data WO...</div>
              ) : pagedRows.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 12 }}>
                  Tidak ada WO yang sesuai filter.
                </div>
              ) : (
                pagedRows.map((wo) => (
                  <div
                    key={wo.id}
                    onClick={() => openDetailModal(wo)}
                    style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 14, padding: 13, cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 800, fontFamily: 'monospace', fontSize: '0.86rem', color: '#0F172A' }}>{wo.wo_number}</span>
                      <WorkflowStageBadge stage={wo.workflow_status} fallbackStatus={wo.status} />
                    </div>
                    <div style={{ fontWeight: 650, fontSize: '0.82rem', color: '#0F172A', marginTop: 7 }}>{wo.customer || '-'}</div>
                    <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: 2 }}>
                      {wo.unit_model || '-'} {wo.serial_number ? `· ${wo.serial_number}` : ''} · {wo.rule.typeWo} ({wo.rule.maxDays}h)
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#334155', marginTop: 5 }}>{wo.job_description || '-'}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingTop: 8, borderTop: '1px solid #F1F5F9' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <MechanicAvatar name={wo.mechanic_display} />
                        <span style={{ fontSize: '0.76rem', fontWeight: 600, color: '#334155' }}>{wo.mechanic_display}</span>
                      </div>
                      <SlaBadge slaStatus={wo.sla_status} diffDays={wo.diff_days} />
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                    {canEdit && (
                      <th style={{ padding: '12px 10px 12px 18px', width: 32 }}>
                        <input
                          type="checkbox"
                          checked={pagedRows.length > 0 && pagedRows.every((r) => selectedWos.has(r.wo_number))}
                          onChange={toggleSelectAllOnPage}
                        />
                      </th>
                    )}
                    <th onClick={() => handleSort('wo_number')} style={{ padding: '12px 12px', textAlign: 'left', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      No WO {sortField === 'wo_number' ? (sortAsc ? '▲' : '▼') : '▾'}
                    </th>
                    <th onClick={() => handleSort('wo_date')} style={{ padding: '12px 12px', textAlign: 'left', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      Tgl WO {sortField === 'wo_date' ? (sortAsc ? '▲' : '▼') : '▾'}
                    </th>
                    <th style={{ padding: '12px 12px', textAlign: 'right', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
                      Type (Max)
                    </th>
                    <th style={{ padding: '12px 12px', textAlign: 'right', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
                      Umur
                    </th>
                    <th onClick={() => handleSort('workflow_status')} style={{ padding: '12px 12px', textAlign: 'left', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      Stage Bitrix {sortField === 'workflow_status' ? (sortAsc ? '▲' : '▼') : '▾'}
                    </th>
                    <th onClick={() => handleSort('diff_days')} style={{ padding: '12px 12px', textAlign: 'left', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      Status SLA {sortField === 'diff_days' ? (sortAsc ? '▲' : '▼') : '▾'}
                    </th>
                    <th onClick={() => handleSort('mechanic')} style={{ padding: '12px 12px', textAlign: 'left', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      Mekanik {sortField === 'mechanic' ? (sortAsc ? '▲' : '▼') : '▾'}
                    </th>
                    <th style={{ padding: '12px 12px', textAlign: 'left', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
                      Customer & Unit
                    </th>
                    <th style={{ padding: '12px 12px', textAlign: 'left', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Pekerjaan
                    </th>
                    <th style={{ padding: '12px 18px 12px 12px', textAlign: 'right', fontSize: '0.71rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={11} style={{ padding: 36, textAlign: 'center', color: '#64748B' }}>Memuat data WO...</td>
                    </tr>
                  ) : pagedRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} style={{ padding: 36, textAlign: 'center', color: '#64748B' }}>
                        Tidak ada WO yang sesuai filter. Klik dropdown <strong>Mekanik</strong> atau panel kanan untuk melihat mekanik lain.
                      </td>
                    </tr>
                  ) : (
                    pagedRows.map((wo) => (
                      <tr
                        key={wo.id}
                        onClick={() => openDetailModal(wo)}
                        style={{ borderBottom: '1px solid #F1F5F9', cursor: 'pointer' }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = '#F8FAFC')}
                        onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                      >
                        {canEdit && (
                          <td
                            style={{ padding: '12px 10px 12px 18px' }}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleSelectWo(wo.wo_number)
                            }}
                          >
                            <input type="checkbox" checked={selectedWos.has(wo.wo_number)} onChange={() => {}} />
                          </td>
                        )}
                        <td style={{ padding: '12px 12px', fontWeight: 750, fontFamily: 'monospace', color: '#0F172A', whiteSpace: 'nowrap' }}>
                          {wo.wo_number}
                        </td>
                        <td style={{ padding: '12px 12px', color: '#475569', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                          {fmtShortDate(wo.wo_date)}
                        </td>
                        <td style={{ padding: '12px 12px', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                          <span style={{ fontWeight: 700, color: '#0F172A' }}>{wo.rule.typeWo}</span>{' '}
                          <span style={{ color: '#94A3B8', fontSize: '0.73rem' }}>({wo.rule.maxDays}h)</span>
                        </td>
                        <td style={{ padding: '12px 12px', textAlign: 'right', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                          {wo.age_days}h
                        </td>
                        <td style={{ padding: '12px 12px' }}>
                          <WorkflowStageBadge stage={wo.workflow_status} fallbackStatus={wo.status} />
                        </td>
                        <td style={{ padding: '12px 12px' }}>
                          <SlaBadge slaStatus={wo.sla_status} diffDays={wo.diff_days} />
                        </td>
                        <td style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <MechanicAvatar name={wo.mechanic_display} />
                            <span style={{ fontWeight: wo.mechanic ? 600 : 500, color: wo.mechanic ? '#0F172A' : '#B45309' }}>
                              {wo.mechanic_display}
                            </span>
                          </div>
                        </td>
                        <td style={{ padding: '12px 12px', minWidth: 185, maxWidth: 235 }}>
                          <div style={{ fontWeight: 650, color: '#0F172A' }}>{wo.customer || '-'}</div>
                          <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: 1 }}>
                            {wo.unit_model || '-'} {wo.serial_number ? `· ${wo.serial_number}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: '12px 12px', minWidth: 180, maxWidth: 260, color: '#334155' }}>
                          {wo.job_description || '-'}
                        </td>
                        <td
                          style={{ padding: '12px 18px 12px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleCopyWa(wo)
                          }}
                        >
                          <button type="button" style={{ ...pillHeaderBtn, padding: '5px 11px', fontSize: '0.73rem' }}>
                            Copy WA
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Footer inside Card */}
          {viewMode === 'TABLE' && totalPages > 1 && (
            <div
              style={{
                padding: '12px 18px',
                borderTop: '1px solid #EEF2F6',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.78rem',
                color: '#64748B',
              }}
            >
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                Menampilkan {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} dari {filtered.length} WO
              </span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button type="button" style={pillHeaderBtn} disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Prev
                </button>
                <span style={{ padding: '4px 10px', fontWeight: 700, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>
                  {safePage} / {totalPages}
                </span>
                <button type="button" style={pillHeaderBtn} disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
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
