import { useCallback, useEffect, useMemo, useState } from 'react'
import { notify } from '../notify'
import { useAuth } from '../auth'
import { getBranchSession } from '../pocketbase'
import { useIsMobile } from '../utils/useIsMobile'
import { ModernDatePicker } from '../ui/ModernDatePicker'
import './AutoTicket.css'

interface BitrixSessionInfo {
  active: boolean
  accountKey: string
  username: string
  hasStCredentials: boolean
  updatedAt: number
  lastVerifiedAt: number
  lastError: string
}

interface BranchOption {
  id: string
  name: string
}

interface JobCategoryOption {
  id: string
  name: string
}

interface AutoTicketConfig {
  sheetUrl: string
  sheetGid: string
  branchId: string
  defaultJobCategoryId: string
  customerCode: string
  customerName: string
  lokasi: string
  contact: string
  noHp: string
  email: string
  invoiceNumber: string
  descriptionUnit: string
  appsScriptUrl: string
  appsScriptSecret: string
}

interface AutoTicketItem {
  rowKey: string
  sheetRowNo: number
  noColumn: string
  tanggal: string
  mekanik: string
  modelUnitSheet: string
  codeUnit: string
  hourMeterRaw: string
  hmUnit: string
  materialGroupSheet: string
  statusWarrantySheet: string
  statusServis: string
  timeBdStart: string
  timeBdEnd: string
  typeOpt: string
  sheetTicketNo: string
  sheetWoNo: string
  branchId: string
  productCategoryId: string
  jobCategoryId: string
  jobCategoryName: string
  customerCode: string
  customerName: string
  matGroup: string
  unitModelBitrix: string
  commodityType: 'Serial Number' | 'Part Number'
  serialNumber: string
  descriptionUnit: string
  invoiceNumber: string
  invoiceDate: string
  contact: string
  noHp: string
  email: string
  lokasi: string
  kerusakan1: string
  kerusakan2: string
  planDate: string
  syncStatus: 'READY' | 'ALREADY_IN_SHEET' | 'SUBMITTED' | 'INVALID'
  warnings: string[]
  errors: string[]
  submittedTicketNo: string
  submittedBitrixId: string
  submittedAt: number
  groupMembers?: Array<{
    rowKey: string
    sheetRowNo: number
    planDate: string
    codeUnit: string
    materialGroupSheet: string
    statusServis: string
    unitModelBitrix: string
    hmUnit: string
    kerusakan1: string
  }>
}

interface HistoryRow {
  row_key: string
  sheet_gid: string
  sheet_row_no: string
  plan_date: string
  code_unit: string
  material_group: string
  unit_model: string
  status_servis: string
  job_category: string
  hm_unit: string
  kerusakan_1: string
  bitrix_id: string
  ticket_number: string
  status: string
  error_message: string
  sheet_write_status: string
  sheet_write_message: string
  submitted_by: string
  updated_at: number
}

type FilterTab = 'ALL' | 'READY' | 'DONE' | 'INVALID'

function todayJakartaIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const y = parts.find((p) => p.type === 'year')?.value || '2026'
  const m = parts.find((p) => p.type === 'month')?.value || '01'
  const d = parts.find((p) => p.type === 'day')?.value || '01'
  return `${y}-${m}-${d}`
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1))
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return dt.toISOString().slice(0, 10)
}

function formatIsoDisplay(iso: string): string {
  const [y, m, d] = iso.split('-')
  return y && m && d ? `${d}/${m}/${y}` : iso
}

function buildAuthHeaders(currentBranch: string, currentUser: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Branch-Code': currentBranch || 'PLB',
  }
  const sess = getBranchSession()
  if (sess) headers['X-Branch-Session'] = sess
  if (currentUser) headers['X-User-Name'] = currentUser
  return headers
}

function formatTs(ts: number): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatHm(raw: string): string {
  const n = Number(raw)
  return Number.isFinite(n) && raw !== '' ? n.toLocaleString('id-ID') : raw || '0000'
}

function buildMergedKerusakan1(statusServis: string, materialGroupSheet: string, joinedSn: string): string {
  const st = (statusServis || '').replace(/\s+/g, ' ').trim()
  const mg = (materialGroupSheet || '').toLowerCase()
  const shortTag = mg.includes('autofire') || mg.includes('fire') ? 'AFS' : mg.includes('autolub') || mg.includes('lube') ? 'ATLB' : mg.includes('als') ? 'ALS' : ''
  const hasTag = /\b(AFS|ATLB|ALS)\b/i.test(st)
  const parts = [st]
  if (shortTag && !hasTag) parts.push(shortTag)
  if (joinedSn) parts.push(joinedSn)
  return parts.filter(Boolean).join(' ')
}

function buildAutoTicketGroupKey(it: AutoTicketItem): string {
  const norm = (v: string) => (v || '').replace(/\s+/g, ' ').trim().toUpperCase()
  const model = norm(it.modelUnitSheet || it.unitModelBitrix)
  return [norm(it.tanggal), norm(it.statusServis), norm(it.typeOpt), model].join('|')
}

function buildDisplayItems(
  rawItems: AutoTicketItem[],
  mergeReady: boolean,
  groupOverrides: Record<string, Partial<AutoTicketItem>>,
): AutoTicketItem[] {
  if (!mergeReady) return rawItems
  const groups = new Map<string, AutoTicketItem[]>()
  const order: Array<{ type: 'single'; item: AutoTicketItem } | { type: 'group'; key: string }> = []

  for (const it of rawItems) {
    if (it.syncStatus !== 'READY') {
      order.push({ type: 'single', item: it })
      continue
    }
    const gKey = buildAutoTicketGroupKey(it)
    const existing = groups.get(gKey)
    if (existing) {
      existing.push(it)
    } else {
      groups.set(gKey, [it])
      order.push({ type: 'group', key: gKey })
    }
  }

  return order.map((entry) => {
    if (entry.type === 'single') return entry.item
    const grp = groups.get(entry.key) || []
    if (grp.length <= 1) return grp[0]
    const first = grp[0]
    const uniqueSns = Array.from(new Set(grp.map((x) => x.codeUnit.trim()).filter(Boolean)))
    const joinedSn = uniqueSns.join(', ')
    const mergedKey = grp.map((x) => x.rowKey).join('+')
    const rowLabels = grp.map((x) => `#${x.sheetRowNo}`).join(', ')
    const mergedWarnings = Array.from(
      new Set([
        `Gabungan ${grp.length} baris Sheet (${rowLabels}) · HM diset 000`,
        ...grp.flatMap((x) => x.warnings).filter((w) => !w.startsWith('Hour Meter ')),
      ]),
    )
    const groupMembers = grp.map((x) => ({
      rowKey: x.rowKey,
      sheetRowNo: x.sheetRowNo,
      planDate: x.planDate,
      codeUnit: x.codeUnit,
      materialGroupSheet: x.materialGroupSheet,
      statusServis: x.statusServis,
      unitModelBitrix: x.unitModelBitrix,
      hmUnit: x.hmUnit,
      kerusakan1: x.kerusakan1,
    }))
    const baseMerged: AutoTicketItem = {
      ...first,
      rowKey: mergedKey,
      codeUnit: joinedSn,
      serialNumber: joinedSn,
      hmUnit: '000',
      kerusakan1: buildMergedKerusakan1(first.statusServis, first.materialGroupSheet, joinedSn),
      warnings: mergedWarnings,
      errors: [],
      groupMembers,
    }
    const ov = groupOverrides[mergedKey]
    return ov ? { ...baseMerged, ...ov } : baseMerged
  })
}

function toSubmitPayload(it: AutoTicketItem) {
  return {
    rowKey: it.rowKey,
    sheetRowNo: it.sheetRowNo,
    planDate: it.planDate,
    codeUnit: it.codeUnit,
    materialGroupSheet: it.materialGroupSheet,
    statusServis: it.statusServis,
    branchId: it.branchId,
    jobCategoryId: it.jobCategoryId,
    customerCode: it.customerCode,
    customerName: it.customerName,
    matGroup: it.matGroup,
    unitModelBitrix: it.unitModelBitrix,
    serialNumber: it.serialNumber,
    descriptionUnit: it.descriptionUnit,
    invoiceNumber: it.invoiceNumber,
    invoiceDate: it.invoiceDate,
    contact: it.contact,
    noHp: it.noHp,
    email: it.email,
    lokasi: it.lokasi,
    hmUnit: it.hmUnit.replace(/[^\d]/g, '') || '0000',
    kerusakan1: it.kerusakan1,
    kerusakan2: it.kerusakan2,
    ...(it.groupMembers ? { groupMembers: it.groupMembers } : {}),
  }
}

export default function AutoTicket() {
  const isMobile = useIsMobile()
  const { currentBranch, currentUser, canEdit } = useAuth()

  const [targetDate, setTargetDate] = useState<string>(() => todayJakartaIso())
  const [activeView, setActiveView] = useState<'PREVIEW' | 'HISTORY'>('PREVIEW')
  const [filterTab, setFilterTab] = useState<FilterTab>('ALL')
  const [search, setSearch] = useState('')

  const [session, setSession] = useState<BitrixSessionInfo | null>(null)
  const [checkingSession, setCheckingSession] = useState(false)
  const [showReloginModal, setShowReloginModal] = useState(false)
  const [reloginUsername, setReloginUsername] = useState('')
  const [reloginPassword, setReloginPassword] = useState('')
  const [reloggingIn, setReloggingIn] = useState(false)

  const [config, setConfig] = useState<AutoTicketConfig | null>(null)
  const [appsScriptTemplate, setAppsScriptTemplate] = useState('')
  const [testingAppsScript, setTestingAppsScript] = useState(false)
  const [appsScriptTestResult, setAppsScriptTestResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [writingSheetKey, setWritingSheetKey] = useState<string | null>(null)
  const [showConfigModal, setShowConfigModal] = useState(false)
  const [savingConfig, setSavingConfig] = useState(false)

  const [branches, setBranches] = useState<BranchOption[]>([])
  const [jobCategories, setJobCategories] = useState<JobCategoryOption[]>([])

  const [items, setItems] = useState<AutoTicketItem[]>([])
  const [mergeReadyGroups, setMergeReadyGroups] = useState(true)
  const [groupOverrides, setGroupOverrides] = useState<Record<string, Partial<AutoTicketItem>>>({})
  const [totalSheetRows, setTotalSheetRows] = useState(0)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())

  const [inspectedRowKey, setInspectedRowKey] = useState<string | null>(null)

  const [capturingSs, setCapturingSs] = useState(false)
  const [screenshotModal, setScreenshotModal] = useState<{
    unit: string
    valid: boolean
    imageDataUrl: string
  } | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([])

  const fetchSession = useCallback(async () => {
    setCheckingSession(true)
    try {
      const res = await fetch('/api/auto-ticket/session')
      const data = await res.json()
      if (data?.session) setSession(data.session)
    } catch {
      notify('Gagal memeriksa sesi Bitrix', 'err')
    } finally {
      setCheckingSession(false)
    }
  }, [])

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/auto-ticket/history?limit=100')
      const data = await res.json()
      if (data?.ok && Array.isArray(data.rows)) setHistoryRows(data.rows)
    } catch {}
  }, [])

  const fetchPreview = useCallback(async (dateIso: string) => {
    setLoadingPreview(true)
    setPreviewError('')
    try {
      const res = await fetch(`/api/auto-ticket/preview?date=${encodeURIComponent(dateIso)}`)
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        const msg = data?.error || 'Gagal memuat data Google Sheets'
        setPreviewError(msg)
        return
      }
      setItems(data.items || [])
      setGroupOverrides({})
      setTotalSheetRows(data.totalSheetRows || 0)
      if (data.config) setConfig(data.config)
      if (Array.isArray(data.branches)) setBranches(data.branches)
      if (Array.isArray(data.jobCategories)) setJobCategories(data.jobCategories)
      const fetched = (data.items || []) as AutoTicketItem[]
      const shown = buildDisplayItems(fetched, mergeReadyGroups, {})
      const autoSelect = new Set<string>()
      for (const it of shown) {
        if (it.syncStatus === 'READY') autoSelect.add(it.rowKey)
      }
      setSelectedKeys(autoSelect)
    } catch (err: any) {
      setPreviewError(err?.message || 'Gagal mengambil data Google Sheets')
    } finally {
      setLoadingPreview(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const init = async () => {
      try {
        const [sessRes, histRes] = await Promise.all([
          fetch('/api/auto-ticket/session'),
          fetch('/api/auto-ticket/history?limit=100'),
        ])
        if (!active) return
        const sessData = await sessRes.json().catch(() => null)
        const histData = await histRes.json().catch(() => null)
        if (sessData?.session) setSession(sessData.session)
        if (histData?.ok && Array.isArray(histData.rows)) setHistoryRows(histData.rows)
      } catch {}
    }
    void init()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await fetchPreview(targetDate)
    }
    void run()
    return () => {
      active = false
    }
  }, [targetDate, fetchPreview])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (screenshotModal) setScreenshotModal(null)
        else if (showReloginModal) setShowReloginModal(false)
        else if (showConfigModal) setShowConfigModal(false)
        else if (inspectedRowKey) setInspectedRowKey(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [screenshotModal, showReloginModal, showConfigModal, inspectedRowKey])

  const recentDataDates = useMemo(() => {
    const seen = new Set<string>()
    for (const h of historyRows) {
      const raw = String(h.plan_date || '').trim()
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw)
      const iso = m ? `${m[3]}-${m[2]}-${m[1]}` : /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw.slice(0, 10) : ''
      if (iso) seen.add(iso)
    }
    return Array.from(seen)
      .sort()
      .reverse()
      .filter((d) => d !== targetDate)
      .slice(0, 4)
  }, [historyRows, targetDate])

  const displayItems = useMemo(
    () => buildDisplayItems(items, mergeReadyGroups, groupOverrides),
    [items, mergeReadyGroups, groupOverrides],
  )

  const counts = useMemo(() => {
    let ready = 0
    let done = 0
    let invalid = 0
    for (const it of displayItems) {
      if (it.syncStatus === 'READY') ready++
      else if (it.syncStatus === 'ALREADY_IN_SHEET' || it.syncStatus === 'SUBMITTED') done++
      else invalid++
    }
    return { total: displayItems.length, ready, done, invalid }
  }, [displayItems])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return displayItems.filter((it) => {
      if (filterTab === 'READY' && it.syncStatus !== 'READY') return false
      if (filterTab === 'DONE' && it.syncStatus !== 'ALREADY_IN_SHEET' && it.syncStatus !== 'SUBMITTED') return false
      if (filterTab === 'INVALID' && it.syncStatus !== 'INVALID') return false
      if (!q) return true
      return (
        it.codeUnit.toLowerCase().includes(q) ||
        it.mekanik.toLowerCase().includes(q) ||
        it.statusServis.toLowerCase().includes(q) ||
        it.materialGroupSheet.toLowerCase().includes(q) ||
        it.sheetTicketNo.toLowerCase().includes(q) ||
        it.submittedTicketNo.toLowerCase().includes(q)
      )
    })
  }, [displayItems, filterTab, search])

  const selectedItems = useMemo(() => displayItems.filter((it) => selectedKeys.has(it.rowKey)), [displayItems, selectedKeys])
  const readySelectedItems = useMemo(
    () => selectedItems.filter((it) => it.syncStatus === 'READY'),
    [selectedItems],
  )
  const inspectedItem = useMemo(
    () => displayItems.find((it) => it.rowKey === inspectedRowKey) || null,
    [displayItems, inspectedRowKey],
  )

  const updateItemField = (rowKey: string, patch: Partial<AutoTicketItem>) => {
    if (rowKey.includes('+')) {
      const foundJc = patch.jobCategoryId ? jobCategories.find((jc) => jc.id === patch.jobCategoryId) : undefined
      setGroupOverrides((prev) => ({
        ...prev,
        [rowKey]: {
          ...prev[rowKey],
          ...patch,
          ...(foundJc ? { jobCategoryName: foundJc.name } : {}),
        },
      }))
      return
    }
    setItems((prev) =>
      prev.map((it) => {
        if (it.rowKey !== rowKey) return it
        const next = { ...it, ...patch }
        if (patch.jobCategoryId) {
          const found = jobCategories.find((jc) => jc.id === patch.jobCategoryId)
          if (found) next.jobCategoryName = found.name
        }
        return next
      }),
    )
  }

  const bulkSetJobCategory = (jobCategoryId: string) => {
    if (!jobCategoryId) return
    const found = jobCategories.find((jc) => jc.id === jobCategoryId)
    const memberKeys = new Set<string>()
    const groupKeysToUpdate: string[] = []
    for (const k of selectedKeys) {
      if (k.includes('+')) {
        groupKeysToUpdate.push(k)
        k.split('+').forEach((mk) => memberKeys.add(mk))
      } else {
        memberKeys.add(k)
      }
    }
    if (groupKeysToUpdate.length > 0) {
      setGroupOverrides((prev) => {
        const next = { ...prev }
        for (const gk of groupKeysToUpdate) {
          next[gk] = {
            ...next[gk],
            jobCategoryId,
            jobCategoryName: found?.name || next[gk]?.jobCategoryName,
          }
        }
        return next
      })
    }
    setItems((prev) =>
      prev.map((it) => {
        if (!memberKeys.has(it.rowKey)) return it
        return {
          ...it,
          jobCategoryId,
          jobCategoryName: found?.name || it.jobCategoryName,
        }
      }),
    )
    notify(`Job Category ${selectedKeys.size} tiket diubah ke ${found?.name || jobCategoryId}`, 'ok')
  }

  const toggleSelect = (rowKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(rowKey)) next.delete(rowKey)
      else next.add(rowKey)
      return next
    })
  }

  const toggleSelectAllVisible = () => {
    const allSelected = filteredItems.length > 0 && filteredItems.every((it) => selectedKeys.has(it.rowKey))
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (allSelected) filteredItems.forEach((it) => next.delete(it.rowKey))
      else filteredItems.forEach((it) => next.add(it.rowKey))
      return next
    })
  }

  const handleRelogin = async (useSaved: boolean) => {
    if (!canEdit) {
      notify('Aktifkan PIN Editor cabang untuk memperbarui sesi Bitrix', 'err')
      return
    }
    setReloggingIn(true)
    try {
      const payload = useSaved ? {} : { username: reloginUsername.trim(), password: reloginPassword }
      const res = await fetch('/api/auto-ticket/relogin', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        notify(data?.error || 'Login ulang Bitrix gagal', 'err')
        return
      }
      setSession(data.session)
      setShowReloginModal(false)
      setReloginPassword('')
      notify('Sesi Bitrix aktif & Remember Me diperbarui', 'ok')
    } catch (err: any) {
      notify(err?.message || 'Gagal login ulang Bitrix', 'err')
    } finally {
      setReloggingIn(false)
    }
  }

  const handleSaveConfig = async () => {
    if (!config || !canEdit) return
    setSavingConfig(true)
    try {
      const res = await fetch('/api/auto-ticket/config', {
        method: 'PUT',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify(config),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        notify(data?.error || 'Gagal menyimpan pengaturan', 'err')
        return
      }
      setConfig(data.config)
      setShowConfigModal(false)
      notify('Pengaturan default disimpan', 'ok')
      void fetchPreview(targetDate)
    } catch (err: any) {
      notify(err?.message || 'Gagal menyimpan pengaturan', 'err')
    } finally {
      setSavingConfig(false)
    }
  }

  const openConfigModal = async () => {
    setShowConfigModal(true)
    setAppsScriptTestResult(null)
    if (!appsScriptTemplate) {
      try {
        const res = await fetch('/api/auto-ticket/config')
        const data = await res.json()
        if (data?.config) setConfig(data.config)
        if (data?.appsScriptTemplate) setAppsScriptTemplate(data.appsScriptTemplate)
      } catch {}
    }
  }

  const handleTestAppsScript = async () => {
    if (!config) return
    if (!canEdit) {
      notify('Aktifkan PIN Editor cabang untuk menguji koneksi Apps Script', 'err')
      return
    }
    setTestingAppsScript(true)
    setAppsScriptTestResult(null)
    try {
      const res = await fetch('/api/auto-ticket/apps-script/test', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify({
          appsScriptUrl: config.appsScriptUrl,
          appsScriptSecret: config.appsScriptSecret,
          sheetGid: config.sheetGid,
        }),
      })
      const data = await res.json()
      if (data?.ok) {
        setAppsScriptTestResult({
          ok: true,
          msg: `Terhubung ke "${data.spreadsheetName}" → tab "${data.sheetName}" (${data.lastRow} baris)`,
        })
      } else {
        setAppsScriptTestResult({ ok: false, msg: data?.error || 'Gagal menghubungi Apps Script' })
      }
    } catch (err: any) {
      setAppsScriptTestResult({ ok: false, msg: err?.message || 'Gagal menghubungi Apps Script' })
    } finally {
      setTestingAppsScript(false)
    }
  }

  const handleWriteHistoryToSheet = async (h: HistoryRow) => {
    if (!canEdit) {
      notify('Aktifkan PIN Editor cabang untuk menulis ke Google Sheets', 'err')
      return
    }
    setWritingSheetKey(h.row_key)
    try {
      const res = await fetch('/api/auto-ticket/apps-script/write', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify({
          rowKey: h.row_key,
          sheetGid: h.sheet_gid || config?.sheetGid,
          sheetRowNo: Number(h.sheet_row_no || 0),
          tanggal: h.plan_date,
          codeUnit: h.code_unit,
          materialGroup: h.material_group,
          ticketNumber: h.ticket_number,
        }),
      })
      const data = await res.json()
      if (data?.ok) {
        notify(`No. Tiket ${h.ticket_number} ditulis ke baris #${data.matchedRow || h.sheet_row_no}`, 'ok')
        await fetchHistory()
      } else {
        notify(data?.error || 'Gagal menulis ke Google Sheets', 'err')
      }
    } catch (err: any) {
      notify(err?.message || 'Gagal menulis ke Google Sheets', 'err')
    } finally {
      setWritingSheetKey(null)
    }
  }

  const handleScreenshotPreview = async (item: AutoTicketItem) => {
    if (!canEdit) {
      notify('Aktifkan PIN Editor cabang untuk membuat preview screenshot Bitrix', 'err')
      return
    }
    setCapturingSs(true)
    try {
      const res = await fetch('/api/auto-ticket/screenshot', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify({ item: toSubmitPayload(item) }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok || !data?.imageDataUrl) {
        notify(data?.error || 'Gagal mengambil screenshot form Bitrix', 'err')
        return
      }
      setScreenshotModal({
        unit: `${item.codeUnit} · ${item.statusServis}`,
        valid: Boolean(data.valid),
        imageDataUrl: data.imageDataUrl,
      })
    } catch (err: any) {
      notify(err?.message || 'Gagal mengambil screenshot form Bitrix', 'err')
    } finally {
      setCapturingSs(false)
    }
  }

  const handleSubmit = async () => {
    if (!canEdit) {
      notify('Aktifkan PIN Editor terlebih dahulu untuk mengirim tiket', 'err')
      return
    }
    if (selectedItems.length === 0) {
      notify('Pilih minimal 1 baris untuk dikirim', 'err')
      return
    }
    if (readySelectedItems.length === 0) {
      notify('Tidak ada baris berstatus Siap Input yang dipilih — tiket yang sudah tersubmit tidak dikirim ulang', 'err')
      return
    }
    const totalSheetCount = readySelectedItems.reduce((sum, it) => sum + (it.groupMembers?.length || 1), 0)
    const confirmed = window.confirm(
      `Kirim ${readySelectedItems.length} tiket (${totalSheetCount} baris Sheet) ke Bitrix Customer Care (apps.binapertiwi.co.id)?\nPastikan data sudah dicek melalui simulasi.`,
    )
    if (!confirmed) return

    setSubmitting(true)
    try {
      const res = await fetch('/api/auto-ticket/submit', {
        method: 'POST',
        headers: buildAuthHeaders(currentBranch, currentUser),
        body: JSON.stringify({ items: readySelectedItems.map(toSubmitPayload) }),
      })
      const data = await res.json()
      if (!res.ok) {
        notify(data?.error || 'Gagal mengirim tiket ke Bitrix', 'err')
        return
      }
      notify(
        `Selesai: ${data.submittedCount || 0} tiket masuk Bitrix, ${data.failedCount || 0} gagal`,
        data.failedCount ? 'err' : 'ok',
      )
      await fetchPreview(targetDate)
      await fetchHistory()
    } catch (err: any) {
      notify(err?.message || 'Terjadi kesalahan saat kirim tiket', 'err')
    } finally {
      setSubmitting(false)
    }
  }

  const copyText = async (txt: string, e?: React.MouseEvent) => {
    e?.stopPropagation()
    if (!txt) return
    try {
      await navigator.clipboard.writeText(txt)
      notify(`Disalin: ${txt}`, 'ok')
    } catch {
      notify('Gagal menyalin ke clipboard', 'err')
    }
  }

  const todayIso = todayJakartaIso()
  const yesterdayIso = shiftIsoDate(todayIso, -1)

  return (
    <div className={`at-page${activeView === 'PREVIEW' && selectedItems.length > 0 ? ' has-dock' : ''}`}>
      <div className="at-shell">
        <header className="at-head">
          <div className="at-head-top">
            <nav className="at-crumbs" aria-label="Breadcrumb">
              <span>Plan Service</span>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
              <span className="is-current">Auto Tiket</span>
            </nav>
            <span
              className={`at-session ${session?.active ? 'is-on' : 'is-off'}`}
              title={
                session
                  ? `Terverifikasi: ${formatTs(session.lastVerifiedAt)} · Keep-alive 45 mnt`
                  : 'Status sesi Bitrix'
              }
            >
              <i />
              {checkingSession
                ? 'Memeriksa sesi...'
                : session?.active
                  ? `Bitrix Aktif · ${session.username || session.accountKey}`
                  : 'Bitrix Expired'}
            </span>
          </div>
          <div className="at-head-main">
            <div>
              <h1 className="at-title">Auto Input Tiket</h1>
              <p className="at-subtitle">
                Sinkronisasi pekerjaan harian PPA-BA ({totalSheetRows.toLocaleString('id-ID')} baris) ke Customer Care Bitrix
              </p>
            </div>
            <div className="at-head-actions">
              <button
                type="button"
                className="at-btn at-btn-ghost"
                onClick={() => void fetchSession()}
                disabled={checkingSession}
              >
                <IconRefresh />
                <span>Cek Sesi</span>
              </button>
              <button type="button" className="at-btn at-btn-ghost" onClick={() => setShowReloginModal(true)}>
                <IconKey />
                <span>Login Ulang</span>
              </button>
              <button type="button" className="at-btn at-btn-ghost" onClick={() => void openConfigModal()}>
                <IconSliders />
                <span>Pengaturan</span>
              </button>
            </div>
          </div>
        </header>

        {/* Ringkasan status harian */}
        <section className="at-card at-stats" aria-label="Ringkasan Status Harian">
          <button
            type="button"
            className={`at-stat${filterTab === 'ALL' ? ' is-active' : ''}`}
            onClick={() => {
              setActiveView('PREVIEW')
              setFilterTab('ALL')
            }}
          >
            <span className="at-stat-label">
              <i className="at-dot is-gray" />
              Total
              <em>{formatIsoDisplay(targetDate)}</em>
            </span>
            <strong className="at-stat-num">{counts.total}</strong>
          </button>

          <button
            type="button"
            className={`at-stat${filterTab === 'READY' ? ' is-active' : ''}`}
            onClick={() => {
              setActiveView('PREVIEW')
              setFilterTab('READY')
            }}
          >
            <span className="at-stat-label">
              <i className="at-dot is-blue" />
              Siap Input
              <em>Antrean</em>
            </span>
            <strong className="at-stat-num is-blue">{counts.ready}</strong>
          </button>

          <button
            type="button"
            className={`at-stat${filterTab === 'DONE' ? ' is-active' : ''}`}
            onClick={() => {
              setActiveView('PREVIEW')
              setFilterTab('DONE')
            }}
          >
            <span className="at-stat-label">
              <i className="at-dot is-green" />
              Sudah Ada Tiket
              <em>Selesai</em>
            </span>
            <strong className="at-stat-num is-green">{counts.done}</strong>
          </button>

          <button
            type="button"
            className={`at-stat${filterTab === 'INVALID' ? ' is-active' : ''}`}
            onClick={() => {
              setActiveView('PREVIEW')
              setFilterTab('INVALID')
            }}
          >
            <span className="at-stat-label">
              <i className={`at-dot ${counts.invalid > 0 ? 'is-red' : 'is-gray'}`} />
              Perlu Perhatian
              <em>Validasi</em>
            </span>
            <strong className={`at-stat-num${counts.invalid > 0 ? ' is-red' : ''}`}>{counts.invalid}</strong>
          </button>
        </section>

        {/* Toolbar + konten (satu kartu) */}
        <section className="at-card at-board">
          <div className="at-bar">
            <div className="at-tabs" role="tablist" aria-label="Mode Tampilan">
              <button
                type="button"
                role="tab"
                aria-selected={activeView === 'PREVIEW'}
                className={`at-tab${activeView === 'PREVIEW' ? ' is-active' : ''}`}
                onClick={() => setActiveView('PREVIEW')}
              >
                Antrean Sheet
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeView === 'HISTORY'}
                className={`at-tab${activeView === 'HISTORY' ? ' is-active' : ''}`}
                onClick={() => {
                  setActiveView('HISTORY')
                  void fetchHistory()
                }}
              >
                Riwayat <span className="at-tab-n">{historyRows.length}</span>
              </button>
            </div>

            {activeView === 'PREVIEW' && (
              <div className="at-tools">
                <div className="at-search-wrap">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <input
                    type="text"
                    className="at-input at-search"
                    placeholder="Cari unit, mekanik, tiket..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    aria-label="Cari baris pekerjaan"
                  />
                </div>

                <ModernDatePicker
                  value={targetDate}
                  onChange={setTargetDate}
                  valueFormat="iso"
                  align={isMobile ? 'left' : 'right'}
                  ariaLabel="Pilih tanggal pekerjaan"
                />

                {!isMobile && (
                  <>
                    <button
                      type="button"
                      className={`at-chip${targetDate === yesterdayIso ? ' is-on' : ''}`}
                      onClick={() => setTargetDate(yesterdayIso)}
                    >
                      Kemarin
                    </button>
                    <button
                      type="button"
                      className={`at-chip${targetDate === todayIso ? ' is-on' : ''}`}
                      onClick={() => setTargetDate(todayIso)}
                    >
                      Hari Ini
                    </button>
                  </>
                )}

                <button
                  type="button"
                  className={`at-chip at-chip-merge${mergeReadyGroups ? ' is-on' : ''}`}
                  onClick={() => {
                    const nextMerge = !mergeReadyGroups
                    setMergeReadyGroups(nextMerge)
                    setInspectedRowKey(null)
                    const nextShown = buildDisplayItems(items, nextMerge, groupOverrides)
                    const nextSel = new Set<string>()
                    for (const it of nextShown) {
                      if (it.syncStatus === 'READY') nextSel.add(it.rowKey)
                    }
                    setSelectedKeys(nextSel)
                  }}
                  title="Gabungkan baris READY dengan Tanggal + Status Servis + Type Opt + Model sama menjadi 1 tiket"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M8 3H5a2 2 0 0 0-2 2v3" />
                    <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
                    <path d="M3 16v3a2 2 0 0 0 2 2h3" />
                    <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
                  </svg>
                  Gabung Tiket {mergeReadyGroups ? 'ON' : 'OFF'}
                </button>

                <button
                  type="button"
                  className="at-btn at-btn-primary"
                  onClick={() => void fetchPreview(targetDate)}
                  disabled={loadingPreview}
                >
                  <IconRefresh />
                  <span>{loadingPreview ? 'Menarik...' : 'Tarik Data'}</span>
                </button>
              </div>
            )}
          </div>

          {activeView === 'PREVIEW' ? (
            loadingPreview ? (
              <div className="at-skel-wrap">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="at-skel-row">
                    <div className="at-skeleton" style={{ width: 34 }} />
                    <div className="at-skeleton" style={{ width: '22%' }} />
                    <div className="at-skeleton" style={{ width: '11%' }} />
                    <div className="at-skeleton" style={{ width: '20%' }} />
                    <div className="at-skeleton" style={{ width: '16%' }} />
                  </div>
                ))}
              </div>
            ) : previewError ? (
              <div className="at-empty">
                <span className="at-empty-icon is-error">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 9v4" />
                    <path d="M12 17h.01" />
                    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
                  </svg>
                </span>
                <div className="at-empty-title">Gagal Menarik Data Sheet</div>
                <p className="at-empty-desc">{previewError}</p>
                <div className="at-empty-actions">
                  <button type="button" className="at-btn at-btn-primary" onClick={() => void fetchPreview(targetDate)}>
                    Coba Lagi
                  </button>
                </div>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="at-empty">
                <span className="at-empty-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <path d="M16 2v4" />
                    <path d="M8 2v4" />
                    <path d="M3 10h18" />
                    <path d="m10 15 4 4" />
                    <path d="m14 15-4 4" />
                  </svg>
                </span>
                <div className="at-empty-title">
                  {displayItems.length === 0
                    ? `Belum ada baris pekerjaan pada ${formatIsoDisplay(targetDate)}`
                    : 'Tidak ada baris yang cocok dengan filter'}
                </div>
                <p className="at-empty-desc">
                  {displayItems.length === 0
                    ? 'Data pekerjaan di Google Sheets untuk tanggal ini belum masuk. Tarik ulang data atau buka tanggal lain yang sudah tersedia.'
                    : 'Coba bersihkan pencarian atau ganti tab status di atas.'}
                </p>
                <div className="at-empty-actions">
                  {(search || filterTab !== 'ALL') && (
                    <button
                      type="button"
                      className="at-btn at-btn-soft"
                      onClick={() => {
                        setSearch('')
                        setFilterTab('ALL')
                      }}
                    >
                      Reset Filter
                    </button>
                  )}
                  <button type="button" className="at-btn at-btn-soft" onClick={() => void fetchPreview(targetDate)}>
                    <IconRefresh />
                    <span>Tarik Ulang</span>
                  </button>
                  {targetDate !== yesterdayIso && (
                    <button type="button" className="at-btn at-btn-primary" onClick={() => setTargetDate(yesterdayIso)}>
                      Lihat Data Kemarin ({formatIsoDisplay(yesterdayIso)})
                    </button>
                  )}
                </div>
                {recentDataDates.length > 0 && (
                  <div className="at-empty-dates">
                    <span>Tanggal terakhir ada data</span>
                    {recentDataDates.map((d) => (
                      <button key={d} type="button" className="at-chip" onClick={() => setTargetDate(d)}>
                        {formatIsoDisplay(d)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : isMobile ? (
              <div className="at-mcards">
                {filteredItems.map((it) => {
                  const isSelected = selectedKeys.has(it.rowKey)
                  const ticketDisplay = it.submittedTicketNo || it.sheetTicketNo
                  const isLube = /AUTOLUBE|ATLB/i.test(it.materialGroupSheet)
                  return (
                    <div
                      key={it.rowKey}
                      className={`at-mcard${isSelected ? ' is-selected' : ''}`}
                      onClick={() => setInspectedRowKey(it.rowKey)}
                    >
                      <div className="at-mcard-top">
                        <label
                          className="at-mcard-unit"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(it.rowKey)}
                            aria-label={`Pilih ${it.codeUnit}`}
                            title={it.syncStatus === 'SUBMITTED' ? 'Sudah tersubmit — bisa dipilih untuk aksi massal, tidak dikirim ulang' : undefined}
                          />
                          <span className="at-unit-code">{it.codeUnit || '—'}</span>
                          <span className="at-unit-model">{it.modelUnitSheet}</span>
                        </label>
                        <StatusPill status={it.syncStatus} />
                      </div>
                      <div className="at-mcard-line">
                        <span className="at-mekanik">{it.mekanik || '—'}</span>
                        <span className={`at-pill ${isLube ? 'at-pill-info' : 'at-pill-warn'}`}>
                          {isLube ? 'Autolube' : 'Autofire'}
                        </span>
                      </div>
                      <div className="at-mcard-line is-muted">
                        <span>#{it.sheetRowNo}</span>
                        <span>
                          {it.materialGroupSheet} · {it.statusServis}
                        </span>
                        <span>
                          HM <strong>{formatHm(it.hmUnit)}</strong>
                        </span>
                      </div>
                      <div className="at-mcard-damage">{it.kerusakan1}</div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <select
                          className="at-input at-select-sm"
                          aria-label={`Job Category ${it.codeUnit}`}
                          value={it.jobCategoryId}
                          onChange={(e) => updateItemField(it.rowKey, { jobCategoryId: e.target.value })}
                        >
                          {jobCategories.map((jc) => (
                            <option key={jc.id} value={jc.id}>
                              {jc.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="at-mcard-foot">
                        {ticketDisplay ? (
                          <button
                            type="button"
                            className="at-ticket-btn"
                            onClick={(e) => void copyText(ticketDisplay, e)}
                          >
                            Tiket {ticketDisplay} · Copy
                          </button>
                        ) : (
                          <span className="at-dash">Belum ada tiket</span>
                        )}
                        <span className="at-edit-link">Detail ›</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="at-table-scroll">
                <table className="at-table">
                  <colgroup>
                    <col style={{ width: 34 }} />
                    <col style={{ width: 54 }} />
                    <col style={{ width: 154 }} />
                    <col style={{ width: 94 }} />
                    <col style={{ width: 78 }} />
                    <col style={{ width: 146 }} />
                    <col style={{ width: 62 }} />
                    <col />
                    <col style={{ width: 94 }} />
                    <col style={{ width: 96 }} />
                    <col style={{ width: 52 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="at-th-check">
                        <input
                          type="checkbox"
                          aria-label="Pilih semua baris"
                          onChange={toggleSelectAllVisible}
                          title="Pilih / lepas semua baris yang tampil"
                          checked={filteredItems.length > 0 && filteredItems.every((it) => selectedKeys.has(it.rowKey))}
                          ref={(el) => {
                            if (el) {
                              const some = filteredItems.some((it) => selectedKeys.has(it.rowKey))
                              const all = filteredItems.length > 0 && filteredItems.every((it) => selectedKeys.has(it.rowKey))
                              el.indeterminate = some && !all
                            }
                          }}
                        />
                      </th>
                      <th>Baris</th>
                      <th>Mekanik</th>
                      <th>Unit</th>
                      <th>Sistem</th>
                      <th>Job Category</th>
                      <th className="at-th-right">HM</th>
                      <th>Kerusakan 1</th>
                      <th>No. Tiket</th>
                      <th>Status</th>
                      <th className="at-th-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((it) => {
                      const isSelected = selectedKeys.has(it.rowKey)
                      const ticketDisplay = it.submittedTicketNo || it.sheetTicketNo
                      const isLube = /AUTOLUBE|ATLB/i.test(it.materialGroupSheet)
                      return (
                        <tr
                          key={it.rowKey}
                          className={`at-row${isSelected ? ' selected' : ''}`}
                          onClick={() => setInspectedRowKey(it.rowKey)}
                        >
                          <td className="at-td-check" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label={`Pilih ${it.codeUnit}`}
                              checked={isSelected}
                              onChange={() => toggleSelect(it.rowKey)}
                              title={it.syncStatus === 'SUBMITTED' ? 'Sudah tersubmit — bisa dipilih untuk aksi massal, tidak dikirim ulang' : undefined}
                            />
                          </td>
                          <td className="at-td-row">#{it.sheetRowNo}</td>
                          <td className="at-td-mek">
                            <span className="at-mekanik" title={it.mekanik}>{it.mekanik || '—'}</span>
                          </td>
                          <td>
                            <span className="at-unit-code">{it.codeUnit || '—'}</span>
                            <span className="at-unit-model" title={it.modelUnitSheet}>{it.modelUnitSheet}</span>
                          </td>
                          <td>
                            <span className={`at-pill ${isLube ? 'at-pill-info' : 'at-pill-warn'}`}>
                              {isLube ? 'Autolube' : 'Autofire'}
                            </span>
                          </td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <select
                              className="at-input at-select-sm"
                              aria-label={`Job Category ${it.codeUnit}`}
                              value={it.jobCategoryId}
                              onChange={(e) => updateItemField(it.rowKey, { jobCategoryId: e.target.value })}
                            >
                              {jobCategories.map((jc) => (
                                <option key={jc.id} value={jc.id}>
                                  {jc.name}
                                </option>
                              ))}
                            </select>
                            <span className="at-subline" title={it.statusServis}>{it.statusServis}</span>
                          </td>
                          <td className="at-td-hm">
                            <strong>{formatHm(it.hmUnit)}</strong>
                            {it.hourMeterRaw && it.hourMeterRaw !== it.hmUnit && (
                              <span className="at-subline" title={it.hourMeterRaw}>{it.hourMeterRaw}</span>
                            )}
                          </td>
                          <td className="at-td-dmg">
                            <span className="at-damage" title={it.kerusakan1}>{it.kerusakan1}</span>
                            {it.warnings.length > 0 && <span className="at-warnline" title={it.warnings[0]}>{it.warnings[0]}</span>}
                          </td>
                          <td onClick={(e) => e.stopPropagation()}>
                            {ticketDisplay ? (
                              <button
                                type="button"
                                className="at-ticket-btn"
                                onClick={(e) => void copyText(ticketDisplay, e)}
                                title="Salin nomor tiket"
                              >
                                {ticketDisplay}
                              </button>
                            ) : (
                              <span className="at-dash">—</span>
                            )}
                          </td>
                          <td>
                            <StatusPill status={it.syncStatus} />
                          </td>
                          <td className="at-td-action">
                            <span className="at-edit-link">Edit ›</span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            /* Riwayat Submit */
            <div className="at-table-scroll at-history-scroll">
              <table className="at-table">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Tanggal Plan</th>
                    <th>Unit</th>
                    <th>Model Bitrix</th>
                    <th>Kerusakan 1</th>
                    <th>No. Tiket</th>
                    <th>Status</th>
                    <th>Google Sheets</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="at-empty-cell">
                        Belum ada riwayat submit dari ServiceOps.
                      </td>
                    </tr>
                  ) : (
                    historyRows.map((h) => (
                      <tr key={h.row_key}>
                        <td className="at-td-time">{formatTs(h.updated_at)}</td>
                        <td className="at-td-date">{h.plan_date}</td>
                        <td>
                          <span className="at-unit-code">{h.code_unit}</span>
                        </td>
                        <td className="at-hist-model" title={h.unit_model}>{h.unit_model}</td>
                        <td className="at-hist-dmg">
                          <span className="at-damage" title={h.kerusakan_1}>{h.kerusakan_1}</span>
                        </td>
                        <td>
                          {h.ticket_number ? (
                            <button
                              type="button"
                              className="at-ticket-btn"
                              onClick={() => void copyText(h.ticket_number)}
                              title="Salin nomor tiket"
                            >
                              {h.ticket_number}
                            </button>
                          ) : (
                            <span className="at-dash">{h.bitrix_id || '—'}</span>
                          )}
                        </td>
                        <td>
                          <span className={`at-pill ${h.status === 'SUBMITTED' ? 'at-pill-ok' : 'at-pill-err'}`}>
                            {h.status === 'SUBMITTED' ? 'Tersubmit' : 'Gagal'}
                          </span>
                          {h.error_message && (
                            <span className="at-warnline" title={h.error_message}>{h.error_message}</span>
                          )}
                        </td>
                        <td>
                          <div className="at-sheet-cell">
                            {h.sheet_write_status === 'SYNCED' ? (
                              <span className="at-pill at-pill-ok">Tersinkron</span>
                            ) : h.sheet_write_status === 'FAILED' ? (
                              <span className="at-pill at-pill-err">Gagal Sync</span>
                            ) : (
                              <span className="at-pill at-pill-neutral">Belum Sync</span>
                            )}
                            {h.ticket_number && config?.appsScriptUrl && h.sheet_write_status !== 'SYNCED' && (
                              <button
                                type="button"
                                className="at-btn at-btn-soft at-btn-xs"
                                onClick={() => void handleWriteHistoryToSheet(h)}
                                disabled={writingSheetKey === h.row_key}
                              >
                                {writingSheetKey === h.row_key ? 'Menulis...' : 'Tulis ke Sheet'}
                              </button>
                            )}
                          </div>
                          {h.sheet_write_message && (
                            <span className="at-warnline" title={h.sheet_write_message}>{h.sheet_write_message}</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {activeView === 'PREVIEW' &&
          !loadingPreview &&
          !previewError &&
          displayItems.length === 0 &&
          historyRows.length > 0 && (
            <section className="at-card at-recent">
              <div className="at-recent-head">
                <div>
                  <strong>Aktivitas submit terakhir</strong>
                  <span>Riwayat tiket yang sudah masuk ke Bitrix</span>
                </div>
                <button
                  type="button"
                  className="at-link"
                  onClick={() => {
                    setActiveView('HISTORY')
                    void fetchHistory()
                  }}
                >
                  Lihat semua riwayat →
                </button>
              </div>
              <div className="at-recent-cols" aria-hidden="true">
                <span>Waktu</span>
                <span>Unit</span>
                <span>Model</span>
                <span>Pekerjaan</span>
                <span>Tanggal</span>
                <span>Tiket</span>
                <span>Status</span>
              </div>
              <div className="at-recent-list">
                {historyRows.slice(0, 4).map((h) => (
                  <div key={h.row_key} className="at-recent-row">
                    <span className="at-recent-time">{formatTs(h.updated_at)}</span>
                    <span className="at-unit-code">{h.code_unit}</span>
                    <span className="at-recent-model">{h.unit_model}</span>
                    <span className="at-recent-damage" title={h.kerusakan_1}>{h.kerusakan_1}</span>
                    <span>{h.plan_date}</span>
                    {h.ticket_number ? (
                      <button
                        type="button"
                        className="at-ticket-btn"
                        onClick={() => void copyText(h.ticket_number)}
                        title="Salin nomor tiket"
                      >
                        {h.ticket_number}
                      </button>
                    ) : (
                      <span className="at-dash">—</span>
                    )}
                    <span className={`at-pill ${h.status === 'SUBMITTED' ? 'at-pill-ok' : 'at-pill-err'}`}>
                      {h.status === 'SUBMITTED' ? 'Tersubmit' : 'Gagal'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
      </div>

      {/* Floating Selection Dock */}
      {activeView === 'PREVIEW' && selectedItems.length > 0 && (
        <div className="at-dock" role="region" aria-label="Aksi Baris Terpilih">
          <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', padding: '0 4px', fontVariantNumeric: 'tabular-nums' }}>
            {selectedItems.length} baris dipilih
            <span style={{ fontWeight: 500, fontSize: 11.5, color: '#667085', marginLeft: 6 }}>
              · {readySelectedItems.length} siap dikirim
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <select
              className="at-input"
              aria-label="Ubah Job Category terpilih"
              style={{ height: 36, minHeight: 36, fontSize: 12.5, maxWidth: 195 }}
              value=""
              onChange={(e) => {
                bulkSetJobCategory(e.target.value)
              }}
            >
              <option value="">Set Job Category...</option>
              {jobCategories.map((jc) => (
                <option key={jc.id} value={jc.id}>
                  {jc.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="at-btn at-btn-soft"
              onClick={() => void handleScreenshotPreview(selectedItems[0])}
              disabled={capturingSs}
              title="Isi form Bitrix di browser tanpa Save lalu tampilkan screenshot"
            >
              <IconEye />
              {capturingSs ? 'Membuat SS...' : 'Preview SS Form'}
            </button>
            <button
              type="button"
              className="at-btn at-btn-primary"
              onClick={() => void handleSubmit()}
              disabled={submitting || readySelectedItems.length === 0}
            >
              {submitting
                ? 'Mengirim...'
                : readySelectedItems.length === 0
                  ? 'Tidak ada yang siap dikirim'
                  : `Kirim ${readySelectedItems.length} Tiket`}
            </button>
          </div>
        </div>
      )}

      {/* Slide-Over Detail & Edit Drawer */}
      {inspectedItem && (
        <div className="at-backdrop" onClick={() => setInspectedRowKey(null)}>
          <aside className="at-drawer" onClick={(e) => e.stopPropagation()} aria-label="Detail & Edit Tiket">
            <div
              style={{
                padding: '16px 20px',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
                    {inspectedItem.codeUnit} · {inspectedItem.modelUnitSheet}
                  </h2>
                  <StatusPill status={inspectedItem.syncStatus} />
                </div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 3 }}>
                  Baris #{inspectedItem.sheetRowNo} · {inspectedItem.mekanik} · {inspectedItem.tanggal}
                </div>
              </div>
              <button
                type="button"
                className="at-btn at-btn-soft"
                style={{ width: 34, minHeight: 34, height: 34, padding: 0 }}
                onClick={() => setInspectedRowKey(null)}
                aria-label="Tutup detail"
              >
                ✕
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                  Branch Bitrix
                  <select
                    className="at-input"
                    style={{ width: '100%', marginTop: 5 }}
                    value={inspectedItem.branchId}
                    onChange={(e) => updateItemField(inspectedItem.rowKey, { branchId: e.target.value })}
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                  Job Category
                  <select
                    className="at-input"
                    style={{ width: '100%', marginTop: 5 }}
                    value={inspectedItem.jobCategoryId}
                    onChange={(e) => updateItemField(inspectedItem.rowKey, { jobCategoryId: e.target.value })}
                  >
                    {jobCategories.map((jc) => (
                      <option key={jc.id} value={jc.id}>
                        {jc.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                  Serial Number / Code Unit
                  <input
                    className="at-input"
                    style={{ width: '100%', marginTop: 5 }}
                    value={inspectedItem.serialNumber}
                    onChange={(e) => updateItemField(inspectedItem.rowKey, { serialNumber: e.target.value })}
                  />
                </label>

                <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                  HM Unit (Bulat)
                  <input
                    className="at-input"
                    style={{ width: '100%', marginTop: 5, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
                    value={inspectedItem.hmUnit}
                    onChange={(e) =>
                      updateItemField(inspectedItem.rowKey, { hmUnit: e.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </label>
              </div>

              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Detail Kerusakan 1
                <textarea
                  rows={2}
                  className="at-input"
                  style={{ width: '100%', height: 'auto', padding: '8px 11px', marginTop: 5 }}
                  value={inspectedItem.kerusakan1}
                  onChange={(e) => updateItemField(inspectedItem.rowKey, { kerusakan1: e.target.value })}
                />
              </label>

              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Detail Kerusakan 2 (Opsional)
                <textarea
                  rows={2}
                  className="at-input"
                  style={{ width: '100%', height: 'auto', padding: '8px 11px', marginTop: 5 }}
                  value={inspectedItem.kerusakan2}
                  onChange={(e) => updateItemField(inspectedItem.rowKey, { kerusakan2: e.target.value })}
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                  Lokasi Unit
                  <input
                    className="at-input"
                    style={{ width: '100%', marginTop: 5 }}
                    value={inspectedItem.lokasi}
                    onChange={(e) => updateItemField(inspectedItem.rowKey, { lokasi: e.target.value })}
                  />
                </label>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                  Plan Date
                  <div style={{ marginTop: 5 }}>
                    <ModernDatePicker
                      value={inspectedItem.planDate}
                      onChange={(nextDmy) => updateItemField(inspectedItem.rowKey, { planDate: nextDmy })}
                      valueFormat="dmy"
                      align="left"
                      ariaLabel="Plan Execution Date"
                    />
                  </div>
                </div>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                  Invoice Date
                  <input
                    className="at-input"
                    style={{ width: '100%', marginTop: 5, fontVariantNumeric: 'tabular-nums' }}
                    value={inspectedItem.invoiceDate}
                    onChange={(e) => updateItemField(inspectedItem.rowKey, { invoiceDate: e.target.value })}
                  />
                </label>
              </div>

              <div
                style={{
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 10,
                  padding: 12,
                  fontSize: 12,
                  color: '#475569',
                }}
              >
                <div>
                  <strong>Customer:</strong> {inspectedItem.customerName} ({inspectedItem.customerCode})
                </div>
                <div style={{ marginTop: 4 }}>
                  <strong>Model Bitrix:</strong> {inspectedItem.matGroup} → {inspectedItem.unitModelBitrix}
                </div>
                {inspectedItem.sheetTicketNo && (
                  <div style={{ marginTop: 4 }}>
                    <strong>No. Tiket di Sheet:</strong> {inspectedItem.sheetTicketNo} (WO: {inspectedItem.sheetWoNo || '—'})
                  </div>
                )}
              </div>

              <details style={{ fontSize: 12 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#1B2552' }}>
                  Inspeksi JSON Payload
                </summary>
                <pre
                  style={{
                    margin: '8px 0 0',
                    padding: 10,
                    borderRadius: 8,
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    overflowX: 'auto',
                    fontSize: 11,
                  }}
                >
                  {JSON.stringify(toSubmitPayload(inspectedItem), null, 2)}
                </pre>
              </details>
            </div>

            <div
              style={{
                padding: '14px 20px',
                borderTop: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'flex-end',
                alignItems: 'center',
                gap: 10,
                background: '#FFFFFF',
              }}
            >
              <button
                type="button"
                className="at-btn at-btn-primary"
                style={{ width: isMobile ? '100%' : undefined }}
                onClick={() => void handleScreenshotPreview(inspectedItem)}
                disabled={capturingSs}
              >
                <IconEye />
                {capturingSs ? 'Membuat SS...' : 'Preview SS Form'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Modal Screenshot Preview Form Bitrix */}
      {screenshotModal && (
        <div
          className="at-backdrop"
          style={{ alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setScreenshotModal(null)}
        >
          <div
            className="at-surface"
            style={{
              width: '100%',
              maxWidth: 780,
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '14px 18px',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Preview Form Bitrix (Tanpa Save)</h2>
                  <span className={`at-pill ${screenshotModal.valid ? 'at-pill-ok' : 'at-pill-err'}`}>
                    {screenshotModal.valid ? 'Validasi Form Lolos' : 'Ada Field Belum Valid'}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{screenshotModal.unit}</div>
              </div>
              <button type="button" className="at-btn at-btn-soft" onClick={() => setScreenshotModal(null)}>
                Tutup
              </button>
            </div>
            <div style={{ overflowY: 'auto', padding: 16, background: '#F1F5F9', textAlign: 'center' }}>
              <img
                src={screenshotModal.imageDataUrl}
                alt="Screenshot simulasi pengisian form Customer Care Bitrix"
                style={{
                  maxWidth: '100%',
                  borderRadius: 10,
                  border: '1px solid #CBD5E1',
                  boxShadow: '0 4px 18px rgba(15,23,42,0.08)',
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal Pengaturan Default */}
      {showConfigModal && config && (
        <div
          className="at-backdrop"
          style={{ alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setShowConfigModal(false)}
        >
          <div
            className="at-surface"
            style={{ width: '100%', maxWidth: 680, maxHeight: '90vh', overflowY: 'auto', padding: 20 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Pengaturan Sumber Sheet &amp; Default Bitrix</h2>
              <button type="button" className="at-btn at-btn-soft" onClick={() => setShowConfigModal(false)}>
                Tutup
              </button>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, minmax(0, 1fr))',
                gap: 12,
              }}
            >
              <label style={{ gridColumn: isMobile ? 'span 1' : 'span 2', fontSize: 12, fontWeight: 600, color: '#334155' }}>
                URL Google Sheets
                <input
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.sheetUrl}
                  onChange={(e) => setConfig({ ...config, sheetUrl: e.target.value })}
                />
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Sheet GID
                <input
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.sheetGid}
                  onChange={(e) => setConfig({ ...config, sheetGid: e.target.value })}
                />
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Branch Default
                <select
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.branchId}
                  onChange={(e) => setConfig({ ...config, branchId: e.target.value })}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Job Category Default
                <select
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.defaultJobCategoryId || '20304'}
                  onChange={(e) => setConfig({ ...config, defaultJobCategoryId: e.target.value })}
                >
                  {jobCategories.map((jc) => (
                    <option key={jc.id} value={jc.id}>
                      {jc.name}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Customer Code
                <input
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.customerCode}
                  onChange={(e) => setConfig({ ...config, customerCode: e.target.value })}
                />
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Customer Name
                <input
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.customerName}
                  onChange={(e) => setConfig({ ...config, customerName: e.target.value })}
                />
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Lokasi Unit Default
                <input
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.lokasi}
                  onChange={(e) => setConfig({ ...config, lokasi: e.target.value })}
                />
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Contact Name
                <input
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.contact}
                  onChange={(e) => setConfig({ ...config, contact: e.target.value })}
                />
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                No HP Placeholder
                <input
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.noHp}
                  onChange={(e) => setConfig({ ...config, noHp: e.target.value })}
                />
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                Email Placeholder
                <input
                  className="at-input"
                  style={{ width: '100%', marginTop: 4 }}
                  value={config.email}
                  onChange={(e) => setConfig({ ...config, email: e.target.value })}
                />
              </label>

              <div
                style={{
                  gridColumn: isMobile ? 'span 1' : 'span 2',
                  marginTop: 6,
                  padding: 14,
                  borderRadius: 12,
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 4 }}>
                  Auto-Tulis Balik ke Google Sheets (Apps Script)
                </div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 10 }}>
                  Isi URL Web App (`.../exec`) hasil deploy Google Apps Script agar `NO. TICKET` otomatis tertulis ke
                  sheet setelah submit berhasil.
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '2fr 1fr', gap: 10 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                    Apps Script Web App URL
                    <input
                      className="at-input"
                      placeholder="https://script.google.com/macros/s/.../exec"
                      style={{ width: '100%', marginTop: 4 }}
                      value={config.appsScriptUrl}
                      onChange={(e) => setConfig({ ...config, appsScriptUrl: e.target.value })}
                    />
                  </label>
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                    Secret Token (Opsional)
                    <input
                      className="at-input"
                      placeholder="Kosongkan jika tidak diset"
                      style={{ width: '100%', marginTop: 4 }}
                      value={config.appsScriptSecret}
                      onChange={(e) => setConfig({ ...config, appsScriptSecret: e.target.value })}
                    />
                  </label>
                </div>

                <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="at-btn at-btn-soft"
                    onClick={() => void handleTestAppsScript()}
                    disabled={testingAppsScript || !config.appsScriptUrl.trim()}
                  >
                    {testingAppsScript ? 'Menguji...' : 'Test Koneksi Apps Script'}
                  </button>
                  {appsScriptTemplate && (
                    <button
                      type="button"
                      className="at-btn"
                      onClick={() => void copyText(appsScriptTemplate)}
                    >
                      Copy Kode Apps Script
                    </button>
                  )}
                </div>

                {appsScriptTestResult && (
                  <div
                    style={{
                      marginTop: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 600,
                      background: appsScriptTestResult.ok ? '#E3F3E8' : '#FDECEB',
                      color: appsScriptTestResult.ok ? '#1D7745' : '#BB3434',
                    }}
                  >
                    {appsScriptTestResult.msg}
                  </div>
                )}

                {appsScriptTemplate && (
                  <details style={{ marginTop: 10, fontSize: 12 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#1B2552' }}>
                      Lihat Kode Google Apps Script (Code.gs)
                    </summary>
                    <pre
                      style={{
                        margin: '8px 0 0',
                        padding: 10,
                        borderRadius: 8,
                        background: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        maxHeight: 220,
                        overflow: 'auto',
                        fontSize: 11,
                      }}
                    >
                      {appsScriptTemplate}
                    </pre>
                  </details>
                )}
              </div>
            </div>
            <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="at-btn" onClick={() => setShowConfigModal(false)}>
                Batal
              </button>
              <button
                type="button"
                className="at-btn at-btn-primary"
                onClick={() => void handleSaveConfig()}
                disabled={savingConfig || !canEdit}
              >
                {savingConfig ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Login Ulang Bitrix */}
      {showReloginModal && (
        <div
          className="at-backdrop"
          style={{ alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setShowReloginModal(false)}
        >
          <div
            className="at-surface"
            style={{ width: '100%', maxWidth: 420, padding: 20 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Login Ulang Sesi Bitrix</h2>
            <p style={{ margin: '6px 0 14px', fontSize: 12.5, color: '#64748B' }}>
              Mengaktifkan <strong>Remember Me</strong> dan keep-alive otomatis setiap 45 menit agar cookie tidak mudah
              expired.
            </p>

            {session?.hasStCredentials && (
              <button
                type="button"
                className="at-btn at-btn-primary"
                style={{ width: '100%', marginBottom: 14 }}
                onClick={() => void handleRelogin(true)}
                disabled={reloggingIn}
              >
                {reloggingIn ? 'Memproses...' : `1-Klik Login Ulang (${session.username || session.accountKey})`}
              </button>
            )}

            <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 8 }}>
                Atau masukkan kredensial Bitrix baru:
              </div>
              <input
                type="text"
                placeholder="Username / NRP Bitrix"
                className="at-input"
                style={{ width: '100%', marginBottom: 8 }}
                value={reloginUsername}
                onChange={(e) => setReloginUsername(e.target.value)}
              />
              <input
                type="password"
                placeholder="Password Bitrix"
                className="at-input"
                style={{ width: '100%', marginBottom: 14 }}
                value={reloginPassword}
                onChange={(e) => setReloginPassword(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="at-btn" onClick={() => setShowReloginModal(false)}>
                  Batal
                </button>
                <button
                  type="button"
                  className="at-btn at-btn-primary"
                  onClick={() => void handleRelogin(false)}
                  disabled={reloggingIn || !reloginUsername.trim() || !reloginPassword}
                >
                  {reloggingIn ? 'Login...' : 'Login & Simpan Cookie'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function StatusPill({ status }: { status: AutoTicketItem['syncStatus'] }) {
  if (status === 'READY') return <span className="at-pill at-pill-info">Siap Input</span>
  if (status === 'SUBMITTED') return <span className="at-pill at-pill-ok">Tersubmit</span>
  if (status === 'ALREADY_IN_SHEET') return <span className="at-pill at-pill-neutral">Ada di Sheet</span>
  return <span className="at-pill at-pill-err">Invalid</span>
}

function IconRefresh() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </svg>
  )
}

function IconKey() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="7.5" cy="15.5" r="5.5" />
      <path d="m21 2-9.6 9.6" />
      <path d="m15.5 7.5 3 3L22 7l-3-3" />
    </svg>
  )
}

function IconSliders() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  )
}

function IconEye() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}
