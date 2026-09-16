import { useState, useMemo, useEffect, useRef } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { Unit, ServicePlan, Customer, PlanBasis } from '../types'
import { upsert, upsertMany, remove, newId, updateUnitsServiceBasis } from '../db'
import { fmt, todayISO, addMonths, diffDays } from '../dates'
import { cleanModel, standardJobKey, getCustomerSiteGeo, cleanZoneName, normalizeAreaZone, normalizeBranchCode, BRANCH_HUB_MAP } from '../rules'
import { getCustomerCode, getCustomerTheme } from '../customerColors'
import { Modal } from '../ui/Modal'
import { copyTsv, copyText, notify, saveWorkbook } from '../export'
import { IconTruck } from '../ui/Icons'
import { getEquipmentWarrantyEnd, getEquipmentWarrantyStart, getEquipmentDeliveryDate } from '../warrantyData'
import { useIsMobile } from '../utils/useIsMobile'
import { buildGoogleMapsRouteUrl } from '../corridors'
import XLSX from 'xlsx-js-style'

type UnitSortField =
  | 'no'
  | 'customer'
  | 'model'
  | 'serial'
  | 'status'
  | 'deliveryDate'
  | 'startWarranty'
  | 'endWarranty'
  | 'fgc'
  | 'ps1'
  | 'ps2'
  | 'ps3'
  | 'location'

type SortDir = 'asc' | 'desc'
type DetailTab = 'plans' | 'executions' | 'parts'

export const UNIT_STATUS_MAP: Record<string, { label: string; color: string; bg: string; border: string; icon: string }> = {
  active: {
    label: 'Beroperasi (Active)',
    color: '#10b981',
    bg: 'rgba(16, 185, 129, 0.12)',
    border: 'rgba(16, 185, 129, 0.3)',
    icon: '🟢',
  },
  standby: {
    label: 'Standby',
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.3)',
    icon: '🟡',
  },
  breakdown: {
    label: 'Breakdown (Rusak)',
    color: '#ef4444',
    bg: 'rgba(239, 68, 68, 0.12)',
    border: 'rgba(239, 68, 68, 0.3)',
    icon: '🔴',
  },
  maintenance: {
    label: 'Maintenance (Perbaikan)',
    color: '#2563eb',
    bg: 'rgba(37, 99, 235, 0.12)',
    border: 'rgba(37, 99, 235, 0.3)',
    icon: '🔧',
  },
}

export function getUnitStatusInfo(status?: string) {
  const key = (status || 'active').toLowerCase()
  return UNIT_STATUS_MAP[key] || {
    label: status || 'Beroperasi (Active)',
    color: '#10b981',
    bg: 'rgba(16, 185, 129, 0.12)',
    border: 'rgba(16, 185, 129, 0.3)',
    icon: '🟢',
  }
}

const HO_JAKARTA_REGEX =
  /(GEDUNG|OFFICE|SUDIRMAN|KAV|JAKARTA|BEKASI|SENAYAN|DKI|KEMAYORAN|TANAH\s+ABANG|KARET\s+TENGSIN|MELAWAI|KEBAYORAN|MATRAMAN|UTAN\s+KAYU|CITRA\s+TOWER|WISMA\s+46|KOTA\s+BNI|JL\.\s+RAYA|JL\s+SUNAN|JL\s+UTAN)/i

/** Mengambil lokasi site operasional aktual unit — mendukung cabang JKT dan menghindari salah deteksi */
export function getActualSiteLocation(unit: Unit, customer?: Customer, currentBranch?: string): string {
  const ub = normalizeBranchCode(unit.branch) || normalizeBranchCode(currentBranch)
  const isJktBranch = ub === 'JKT'

  // 0. Khusus Unit Ekspor (New Britain / Solomon Islands)
  const custUpper = (customer?.name || '').toUpperCase()
  const locUpper = `${unit.location || ''} ${customer?.location || ''}`.toUpperCase()
  if (custUpper.includes('NEW BRITAIN') || locUpper.includes('HONIARA') || locUpper.includes('SOLOMON')) {
    return 'Honiara, Solomon Islands'
  }

  // 1. Cek Master CUSTOMER_SITE_GEO_MAP via nama customer (prioritas tertinggi)
  const geo = getCustomerSiteGeo(customer?.name)
  if (geo?.loc) {
    return geo.loc
  }

  // 2. Cek apakah customer.location ada dan bukan alamat HO Jakarta (kecuali jika cabang JKT)
  if (customer?.location && customer.location.trim() && (isJktBranch || !HO_JAKARTA_REGEX.test(customer.location))) {
    return cleanZoneName(customer.location) || customer.location.trim()
  }

  // 3. Cek apakah unit.location ada dan bukan alamat HO Jakarta (kecuali jika cabang JKT)
  if (unit.location && unit.location.trim() && (isJktBranch || !HO_JAKARTA_REGEX.test(unit.location))) {
    return cleanZoneName(unit.location) || unit.location.trim()
  }

  // 4. Cek zona wilayah (unit.areaZone atau customer.areaZone)
  const zone = cleanZoneName(unit.areaZone) || cleanZoneName(customer?.areaZone)
  if (zone && (isJktBranch || !HO_JAKARTA_REGEX.test(zone))) {
    return zone
  }

  // 5. Coba detect zona dari raw text location jika ada
  const rawLoc = unit.location || customer?.location || ''
  const detected = normalizeAreaZone(rawLoc, ub)
  if (detected) {
    const cleaned = cleanZoneName(detected, ub)
    if (cleaned && (isJktBranch || !HO_JAKARTA_REGEX.test(cleaned))) return cleaned
  }

  if (isJktBranch) return 'Jakarta'
  if (ub && ub !== 'PLB') return BRANCH_HUB_MAP[ub]?.city || ub
  return 'Palembang'
}

export default function Units() {
  const isMobile = useIsMobile(768)
  const { db } = useApp()
  const { canEdit, currentBranch, isSuperAdmin } = useAuth()
  const today = todayISO()

  // Search Query
  const [search, setSearch] = useState('')

  // Status Filter State
  const [statusFilter, setStatusFilter] = useState<string>('all')

  // Pagination & Page Size State (Batasan jumlah baris yang ditampilkan)
  const [pageSize, setPageSize] = useState<number>(50)
  const [page, setPage] = useState<number>(1)

  // Sorting State
  const [sortField, setSortField] = useState<UnitSortField>('customer')
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  // Multiple Choice / Selection State
  const [selectedUnitIds, setSelectedUnitIds] = useState<Set<string>>(new Set())

  // Bulk / Multi-Unit Edit Modal State
  const [showBulkEditModal, setShowBulkEditModal] = useState(false)
  const [bulkEditForm, setBulkEditForm] = useState<{
    deliveryDate: string
    warrantyStartDate: string
    warrantyEndDate: string
    location: string
    serviceBasis: PlanBasis | ''
  }>({
    deliveryDate: '',
    warrantyStartDate: '',
    warrantyEndDate: '',
    location: '',
    serviceBasis: '',
  })

  // Multi-Edit Service Basis Modal State
  const [showBasisModal, setShowBasisModal] = useState(false)
  const [batchServiceBasis, setBatchServiceBasis] = useState<PlanBasis>('dual')
  const [syncFuturePlans, setSyncFuturePlans] = useState(true)

  // Detail Modal State
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(null)
  const [detailTab, setDetailTab] = useState<DetailTab>('plans')
  const [isEditingInModal, setIsEditingInModal] = useState(false)
  const [modalEditForm, setModalEditForm] = useState<{
    customerId: string
    model: string
    serial: string
    productFamily: string
    deliveryDate: string
    warrantyStartDate: string
    warrantyEndDate: string
    hm: number
    hmUpdatedAt: string
    location: string
    areaZone: string
    status: string
    notes: string
    serviceBasis: PlanBasis | ''
  }>({
    customerId: '',
    model: '',
    serial: '',
    productFamily: '',
    deliveryDate: '',
    warrantyStartDate: '',
    warrantyEndDate: '',
    hm: 0,
    hmUpdatedAt: today,
    location: '',
    areaZone: '',
    status: 'active',
    notes: '',
    serviceBasis: '',
  })

  // Add / Edit Modal State (Modal 2 terpisah)
  const [editingUnit, setEditingUnit] = useState<Unit | 'new' | null>(null)
  const [unitForm, setUnitForm] = useState<{
    customerId: string
    model: string
    serial: string
    productFamily: string
    deliveryDate: string
    warrantyStartDate: string
    warrantyEndDate: string
    hm: number
    hmUpdatedAt: string
    location: string
    areaZone: string
    status: string
    notes: string
    serviceBasis: PlanBasis | ''
  }>({
    customerId: '',
    model: '',
    serial: '',
    productFamily: '',
    deliveryDate: '',
    warrantyStartDate: '',
    warrantyEndDate: '',
    hm: 0,
    hmUpdatedAt: today,
    location: '',
    areaZone: '',
    status: 'active',
    notes: '',
    serviceBasis: '',
  })

  // Customer search text untuk autocomplete di Tambah Unit Baru
  const [customerSearchText, setCustomerSearchText] = useState('')
  const [customerSuggestOpen, setCustomerSuggestOpen] = useState(false)

  // Suggestions for autocomplete fields
  const modelSuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const u of db.units) if (u.model?.trim()) set.add(u.model.trim())
    return Array.from(set).sort()
  }, [db.units])

  const productFamilySuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const u of db.units) if (u.productFamily?.trim()) set.add(u.productFamily.trim())
    return Array.from(set).sort()
  }, [db.units])

  const areaZoneSuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const u of db.units) if (u.areaZone?.trim()) set.add(u.areaZone.trim())
    for (const c of db.customers) if (c.areaZone?.trim()) set.add(c.areaZone.trim())
    return Array.from(set).sort()
  }, [db.units, db.customers])

  const serialSuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const u of db.units) if (u.serial?.trim()) set.add(u.serial.trim())
    return Array.from(set).sort()
  }, [db.units])
  // Quick Plan Creation from Detail Modal
  const [showAddPlanModal, setShowAddPlanModal] = useState(false)
  const [newPlanJob, setNewPlanJob] = useState('PS1')
  const [newPlanDate, setNewPlanDate] = useState(today)
  const [newPlanBasis, setNewPlanBasis] = useState<'time' | 'hm' | 'manual'>('time')
  const [newPlanHmTarget, setNewPlanHmTarget] = useState<number>(250)
  const [newPlanWo, setNewPlanWo] = useState('')
  const [newPlanNotes, setNewPlanNotes] = useState('')

  // Map Customer by ID for fast lookup
  const customersById = useMemo(() => {
    const map = new Map<string, Customer>()
    for (const c of db.customers) map.set(c.id, c)
    return map
  }, [db.customers])

  // Map Plans by Unit ID & Serial Number
  const plansByUnitKey = useMemo(() => {
    const map = new Map<string, ServicePlan[]>()
    for (const p of db.servicePlans) {
      if (p.unitId) {
        const arr = map.get(`id:${p.unitId}`) || []
        arr.push(p)
        map.set(`id:${p.unitId}`, arr)
      }
      if (p.serial) {
        const snKey = `sn:${p.serial.trim().toUpperCase()}`
        const arr = map.get(snKey) || []
        arr.push(p)
        map.set(snKey, arr)
      }
    }
    return map
  }, [db.servicePlans])

  // Unique location suggestions for autocomplete
  const locationSuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const u of db.units) {
      if (u.location && u.location.trim()) set.add(u.location.trim())
    }
    for (const c of db.customers) {
      if (c.location && c.location.trim()) set.add(c.location.trim())
    }
    const COMMON_SITES = [
      'Muara Enim',
      'Tanjung Enim',
      'Sekayu',
      'Sungai Lilin',
      'Lahat',
      'Palembang',
      'Banyuasin',
      'Prabumulih',
      'Bayung Lencir',
      'Lubuk Linggau',
      'Batu Kajang',
      'Banjarmasin',
      'Sidrap',
      'Jambi',
      'Lampung',
      'Honiara, Solomon Islands',
    ]
    for (const s of COMMON_SITES) set.add(s)
    return Array.from(set).sort()
  }, [db.units, db.customers])

  // Helper to retrieve plans for a unit
  const getPlansForUnit = (unit: Unit): ServicePlan[] => {
    const byId = plansByUnitKey.get(`id:${unit.id}`) || []
    const bySn = unit.serial ? plansByUnitKey.get(`sn:${unit.serial.trim().toUpperCase()}`) || [] : []
    const combined = new Map<string, ServicePlan>()
    for (const p of byId) combined.set(p.id, p)
    for (const p of bySn) combined.set(p.id, p)
    return Array.from(combined.values()).sort((a, b) => (a.plannedDate > b.plannedDate ? 1 : -1))
  }

  // Find specific job plan for a unit (FGC, PS1, PS2, PS3)
  const getJobPlan = (plans: ServicePlan[], targetJob: 'FGC' | 'PS1' | 'PS2' | 'PS3'): ServicePlan | undefined => {
    const matching = plans.filter((p) => standardJobKey(p.job) === targetJob)
    if (matching.length === 0) return undefined
    return matching.find((p) => p.status !== 'done') || matching[matching.length - 1]
  }

  // Handle Sort Toggle
  const handleSort = (field: UnitSortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir('asc')
    }
    setPage(1)
  }

  // Processed, Filtered & Sorted Units
  const processedUnits = useMemo(() => {
    let sourceUnits = db.units
    if (!isSuperAdmin && currentBranch && currentBranch !== 'HO') {
      const curUpper = (normalizeBranchCode(currentBranch) || currentBranch).toUpperCase()
      sourceUnits = db.units.filter((u) => {
        const ub = u.branch ? (normalizeBranchCode(u.branch) || u.branch).toUpperCase() : undefined
        if (ub && ub !== curUpper) return false
        if (!ub && curUpper !== 'PLB') return false
        return true
      })
    }

    let list = sourceUnits.map((unit, originalIndex) => {
      const cust = customersById.get(unit.customerId)
      const custName = cust?.name || ''
      const custCode = cust ? getCustomerCode(cust.name, cust.code) : ''
      const custTheme = getCustomerTheme(custName)
      const plans = getPlansForUnit(unit)

      const fgcPlan = getJobPlan(plans, 'FGC')
      const ps1Plan = getJobPlan(plans, 'PS1')
      const ps2Plan = getJobPlan(plans, 'PS2')
      const ps3Plan = getJobPlan(plans, 'PS3')

      const startWarranty =
        unit.warrantyStartDate ||
        getEquipmentWarrantyStart(unit.serial) ||
        unit.deliveryDate ||
        ''
      const endWarranty =
        unit.warrantyEndDate ||
        getEquipmentWarrantyEnd(unit.serial) ||
        (startWarranty ? addMonths(startWarranty, 12) : '')

      // Lokasi site aktual
      const location = getActualSiteLocation(unit, cust, currentBranch)

      return {
        unit,
        cust,
        custName,
        custCode,
        custTheme,
        plans,
        fgcPlan,
        ps1Plan,
        ps2Plan,
        ps3Plan,
        startWarranty,
        endWarranty,
        location,
        originalIndex,
      }
    })

    // Status Filter (filter status garansi)
    if (statusFilter === 'warranty') {
      list = list.filter((item) => Boolean(item.endWarranty && item.endWarranty >= today))
    } else if (statusFilter === 'no-warranty') {
      list = list.filter((item) => !item.endWarranty || item.endWarranty < today)
    }

    // Search Query Filter
    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter((item) => {
        const isUnderWarranty = Boolean(item.endWarranty && item.endWarranty >= today)
        const warrantyKeyword = isUnderWarranty ? 'warranty garansi' : 'tidak warranty non-warranty habis'
        return (
          item.custName.toLowerCase().includes(q) ||
          item.custCode.toLowerCase().includes(q) ||
          (item.unit.model || '').toLowerCase().includes(q) ||
          (item.unit.serial || '').toLowerCase().includes(q) ||
          item.location.toLowerCase().includes(q) ||
          (item.unit.deliveryDate || '').toLowerCase().includes(q) ||
          (item.startWarranty || '').toLowerCase().includes(q) ||
          (item.endWarranty || '').toLowerCase().includes(q) ||
          warrantyKeyword.includes(q)
        )
      })
    }

    // Sort list
    list.sort((a, b) => {
      let cmp = 0
      switch (sortField) {
        case 'no':
          cmp = a.originalIndex - b.originalIndex
          break
        case 'customer':
          cmp = a.custName.localeCompare(b.custName)
          break
        case 'model':
          cmp = (a.unit.model || '').localeCompare(b.unit.model || '')
          break
        case 'serial':
          cmp = (a.unit.serial || '').localeCompare(b.unit.serial || '')
          break
        case 'status': {
          const isA = Boolean(a.endWarranty && a.endWarranty >= today) ? 1 : 0
          const isB = Boolean(b.endWarranty && b.endWarranty >= today) ? 1 : 0
          if (isA !== isB) {
            cmp = isB - isA // Unit dengan status Warranty didahulukan
          } else {
            cmp = (a.endWarranty || '').localeCompare(b.endWarranty || '')
          }
          break
        }
        case 'deliveryDate':
          cmp = (a.unit.deliveryDate || '').localeCompare(b.unit.deliveryDate || '')
          break
        case 'startWarranty':
          cmp = (a.startWarranty || '').localeCompare(b.startWarranty || '')
          break
        case 'endWarranty':
          cmp = (a.endWarranty || '').localeCompare(b.endWarranty || '')
          break
        case 'fgc': {
          const dateA = a.fgcPlan?.plannedDate || '9999-99-99'
          const dateB = b.fgcPlan?.plannedDate || '9999-99-99'
          cmp = dateA.localeCompare(dateB)
          break
        }
        case 'ps1': {
          const dateA = a.ps1Plan?.plannedDate || '9999-99-99'
          const dateB = b.ps1Plan?.plannedDate || '9999-99-99'
          cmp = dateA.localeCompare(dateB)
          break
        }
        case 'ps2': {
          const dateA = a.ps2Plan?.plannedDate || '9999-99-99'
          const dateB = b.ps2Plan?.plannedDate || '9999-99-99'
          cmp = dateA.localeCompare(dateB)
          break
        }
        case 'ps3': {
          const dateA = a.ps3Plan?.plannedDate || '9999-99-99'
          const dateB = b.ps3Plan?.plannedDate || '9999-99-99'
          cmp = dateA.localeCompare(dateB)
          break
        }
        case 'location':
          cmp = a.location.localeCompare(b.location)
          break
      }
      return sortDir === 'asc' ? cmp : -cmp
    })

    return list
  }, [db.units, customersById, plansByUnitKey, search, statusFilter, sortField, sortDir, currentBranch, isSuperAdmin])

  // Reset page when search or filters change
  useEffect(() => {
    setPage(1)
  }, [search, statusFilter, pageSize])

  // Total pages calculation
  const totalPages = useMemo(() => {
    if (pageSize === 0) return 1
    return Math.ceil(processedUnits.length / pageSize) || 1
  }, [processedUnits.length, pageSize])

  // Sliced Visible Units (agar render DOM sangat ringan dan cepat)
  const visibleUnits = useMemo(() => {
    if (pageSize === 0) return processedUnits
    const start = (page - 1) * pageSize
    return processedUnits.slice(start, start + pageSize)
  }, [processedUnits, page, pageSize])

  // Multiple Choice / Selection Helpers
  const isAllVisibleSelected =
    visibleUnits.length > 0 && visibleUnits.every((item) => selectedUnitIds.has(item.unit.id))
  const isSomeVisibleSelected =
    visibleUnits.some((item) => selectedUnitIds.has(item.unit.id))

  const toggleSelectOne = (id: string, e?: React.MouseEvent | React.ChangeEvent) => {
    if (e) e.stopPropagation()
    setSelectedUnitIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectAllVisible = () => {
    if (isAllVisibleSelected) {
      setSelectedUnitIds((prev) => {
        const next = new Set(prev)
        for (const item of visibleUnits) next.delete(item.unit.id)
        return next
      })
    } else {
      setSelectedUnitIds((prev) => {
        const next = new Set(prev)
        for (const item of visibleUnits) next.add(item.unit.id)
        return next
      })
    }
  }

  const selectAllFiltered = () => {
    setSelectedUnitIds(new Set(processedUnits.map((item) => item.unit.id)))
  }

  const clearSelection = () => {
    setSelectedUnitIds(new Set())
  }

  // Open Unit Detail Modal (Modal 1)
  const handleOpenUnitDetail = (unit: Unit) => {
    const cust = customersById.get(unit.customerId)
    setSelectedUnit(unit)
    setIsEditingInModal(false)
    setModalEditForm({
      customerId: unit.customerId || '',
      model: unit.model || '',
      serial: unit.serial || '',
      productFamily: unit.productFamily || '',
      deliveryDate: unit.deliveryDate || '',
      warrantyStartDate:
        unit.warrantyStartDate ||
        getEquipmentWarrantyStart(unit.serial) ||
        unit.deliveryDate ||
        '',
      warrantyEndDate:
        unit.warrantyEndDate ||
        getEquipmentWarrantyEnd(unit.serial) ||
        (unit.warrantyStartDate
          ? addMonths(unit.warrantyStartDate, 12)
          : unit.deliveryDate
            ? addMonths(unit.deliveryDate, 12)
            : ''),
      hm: unit.hm || 0,
      hmUpdatedAt: unit.hmUpdatedAt || today,
      location: getActualSiteLocation(unit, cust),
      areaZone: unit.areaZone || '',
      status: unit.status || 'active',
      notes: unit.notes || '',
      serviceBasis: unit.serviceBasis || '',
    })
  }

  // Start Editing inside Detail Modal (Modal 1)
  const handleStartEditInModal = (unit?: Unit) => {
    const target = unit || selectedUnit
    if (!target) return
    const cust = customersById.get(target.customerId)
    setModalEditForm({
      customerId: target.customerId || '',
      model: target.model || '',
      serial: target.serial || '',
      productFamily: target.productFamily || '',
      deliveryDate: target.deliveryDate || '',
      warrantyStartDate:
        target.warrantyStartDate ||
        getEquipmentWarrantyStart(target.serial) ||
        target.deliveryDate ||
        '',
      warrantyEndDate:
        target.warrantyEndDate ||
        getEquipmentWarrantyEnd(target.serial) ||
        (target.warrantyStartDate
          ? addMonths(target.warrantyStartDate, 12)
          : target.deliveryDate
            ? addMonths(target.deliveryDate, 12)
            : ''),
      hm: target.hm || 0,
      hmUpdatedAt: target.hmUpdatedAt || today,
      location: getActualSiteLocation(target, cust),
      areaZone: target.areaZone || '',
      status: target.status || 'active',
      notes: target.notes || '',
      serviceBasis: target.serviceBasis || '',
    })
    setIsEditingInModal(true)
  }

  // Save changes from inside Detail Modal (Modal 1)
  const handleSaveInModal = () => {
    if (!selectedUnit) return
    if (!modalEditForm.model.trim()) {
      notify('Mohon isi Model Unit', 'err')
      return
    }
    if (!modalEditForm.serial.trim()) {
      notify('Mohon isi Serial Number Unit', 'err')
      return
    }

    const updated: Unit = {
      ...selectedUnit,
      customerId: modalEditForm.customerId,
      model: cleanModel(modalEditForm.model),
      serial: modalEditForm.serial.trim().toUpperCase(),
      productFamily: modalEditForm.productFamily.trim(),
      deliveryDate: modalEditForm.deliveryDate,
      warrantyStartDate: modalEditForm.warrantyStartDate || undefined,
      warrantyEndDate: modalEditForm.warrantyEndDate || undefined,
      hm: Number(modalEditForm.hm) || 0,
      hmUpdatedAt: modalEditForm.hmUpdatedAt || today,
      location: modalEditForm.location.trim(),
      areaZone: modalEditForm.areaZone.trim(),
      status: modalEditForm.status || 'active',
      notes: modalEditForm.notes.trim(),
      serviceBasis: (modalEditForm.serviceBasis as PlanBasis) || undefined,
      branch: selectedUnit.branch || (currentBranch && currentBranch !== 'HO' ? currentBranch : 'PLB'),
    }

    upsert('units', updated)
    setSelectedUnit(updated)
    setIsEditingInModal(false)
    notify(`✅ Data unit ${updated.model} (${updated.serial}) berhasil diperbarui!`)
  }

  // Open Edit Unit (Modal 2 terpisah)
  const handleStartEdit = (unit: Unit) => {
    const cust = customersById.get(unit.customerId)
    setUnitForm({
      customerId: unit.customerId || '',
      model: unit.model || '',
      serial: unit.serial || '',
      productFamily: unit.productFamily || '',
      deliveryDate: unit.deliveryDate || '',
      warrantyStartDate:
        unit.warrantyStartDate ||
        getEquipmentWarrantyStart(unit.serial) ||
        unit.deliveryDate ||
        '',
      warrantyEndDate:
        unit.warrantyEndDate ||
        getEquipmentWarrantyEnd(unit.serial) ||
        (unit.warrantyStartDate
          ? addMonths(unit.warrantyStartDate, 12)
          : unit.deliveryDate
            ? addMonths(unit.deliveryDate, 12)
            : ''),
      hm: unit.hm || 0,
      hmUpdatedAt: unit.hmUpdatedAt || today,
      location: getActualSiteLocation(unit, cust),
      areaZone: unit.areaZone || '',
      status: unit.status || 'active',
      notes: unit.notes || '',
      serviceBasis: unit.serviceBasis || '',
    })
    setEditingUnit(unit)
  }

  // Open Add New Unit (Modal 2)
  const handleStartNew = () => {
    const defaultLoc = currentBranch && currentBranch !== 'HO' ? (BRANCH_HUB_MAP[currentBranch]?.city || currentBranch) : ''
    const defaultZone = currentBranch && currentBranch !== 'HO' ? (BRANCH_HUB_MAP[currentBranch]?.zone || `Zona ${currentBranch}`) : ''
    setUnitForm({
      customerId: db.customers[0]?.id || '',
      model: '',
      serial: '',
      productFamily: '',
      deliveryDate: today,
      warrantyStartDate: today,
      warrantyEndDate: addMonths(today, 12),
      hm: 0,
      hmUpdatedAt: today,
      location: defaultLoc,
      areaZone: defaultZone,
      status: 'active',
      notes: '',
      serviceBasis: 'dual',
    })
    setEditingUnit('new')
    setCustomerSearchText('')
    setCustomerSearchText('')
  }

  // Save Unit (Modal 2)
  const handleSaveUnit = () => {
    const activeBranch = currentBranch && currentBranch !== 'HO' ? currentBranch : 'PLB'

    if (editingUnit === 'new') {
      if (!unitForm.model.trim()) {
        notify('Mohon isi Model Unit', 'err')
        return
      }
      if (!unitForm.serial.trim()) {
        notify('Mohon isi Serial Number Unit', 'err')
        return
      }

      const newUnit: Unit = {
        id: newId(),
        customerId: unitForm.customerId,
        model: cleanModel(unitForm.model),
        serial: unitForm.serial.trim().toUpperCase(),
        productFamily: unitForm.productFamily.trim(),
        deliveryDate: unitForm.deliveryDate || today,
        warrantyStartDate: unitForm.warrantyStartDate || undefined,
        warrantyEndDate: unitForm.warrantyEndDate || undefined,
        hm: Number(unitForm.hm) || 0,
        hmUpdatedAt: unitForm.hmUpdatedAt || today,
        location: unitForm.location.trim(),
        areaZone: unitForm.areaZone.trim(),
        status: unitForm.status || 'active',
        notes: unitForm.notes.trim(),
        serviceBasis: (unitForm.serviceBasis as PlanBasis) || undefined,
        importedFrom: 'manual',
        branch: activeBranch,
      }
      upsert('units', newUnit)
      notify(`✅ Unit baru ${newUnit.model} (${newUnit.serial}) berhasil ditambahkan!`)
    } else if (editingUnit) {
      const updated: Unit = {
        ...editingUnit,
        deliveryDate: unitForm.deliveryDate,
        warrantyStartDate: unitForm.warrantyStartDate || undefined,
        warrantyEndDate: unitForm.warrantyEndDate || undefined,
        location: unitForm.location.trim(),
        serviceBasis: (unitForm.serviceBasis as PlanBasis) || undefined,
      }
      upsert('units', updated)
      if (selectedUnit && selectedUnit.id === updated.id) {
        setSelectedUnit(updated)
      }
      notify(`✅ Data unit ${updated.model} (${updated.serial}) berhasil disimpan!`)
    }
    setEditingUnit(null)
  }

  // Delete Unit
  const handleDeleteUnit = (unit: Unit) => {
    if (confirm(`Apakah Anda yakin ingin menghapus unit ${unit.model} (SN: ${unit.serial})?`)) {
      remove('units', unit.id)
      if (selectedUnit && selectedUnit.id === unit.id) {
        setSelectedUnit(null)
      }
      setSelectedUnitIds((prev) => {
        if (!prev.has(unit.id)) return prev
        const next = new Set(prev)
        next.delete(unit.id)
        return next
      })
      notify(`🗑️ Unit ${unit.model} (${unit.serial}) berhasil dihapus`)
    }
  }

  // List of selected units for bulk operations
  const selectedUnits = useMemo(() => {
    return db.units.filter((u) => selectedUnitIds.has(u.id))
  }, [db.units, selectedUnitIds])

  // Open Bulk Edit Modal for Selected Units (Hanya 4 kolom: Delivery, Start Warranty, End Warranty, Lokasi)
  const handleOpenBulkEdit = () => {
    if (selectedUnitIds.size === 0) {
      notify('Pilih minimal 1 unit untuk diedit', 'err')
      return
    }
    if (selectedUnits.length === 1) {
      const u = selectedUnits[0]
      setBulkEditForm({
        deliveryDate: u.deliveryDate || '',
        warrantyStartDate: u.warrantyStartDate || '',
        warrantyEndDate: u.warrantyEndDate || '',
        location: u.location || '',
        serviceBasis: u.serviceBasis || '',
      })
    } else {
      setBulkEditForm({
        deliveryDate: '',
        warrantyStartDate: '',
        warrantyEndDate: '',
        location: '',
        serviceBasis: '',
      })
    }
    setShowBulkEditModal(true)
  }

  // Submit Edit for Selected Units
  const handleBulkEditSubmit = () => {
    if (selectedUnits.length === 0) {
      notify('Tidak ada unit yang dipilih', 'err')
      return
    }

    if (selectedUnits.length === 1) {
      const target = selectedUnits[0]
      const updated: Unit = {
        ...target,
        deliveryDate: bulkEditForm.deliveryDate || target.deliveryDate,
        warrantyStartDate: bulkEditForm.warrantyStartDate || undefined,
        warrantyEndDate: bulkEditForm.warrantyEndDate || undefined,
        location: bulkEditForm.location.trim(),
        serviceBasis: (bulkEditForm.serviceBasis as PlanBasis) || target.serviceBasis,
      }
      upsert('units', updated)
      if (bulkEditForm.serviceBasis) {
        updateUnitsServiceBasis([target.id], bulkEditForm.serviceBasis as PlanBasis, true)
      }
      if (selectedUnit && selectedUnit.id === updated.id) {
        setSelectedUnit(updated)
      }
      notify(`✅ Data unit ${updated.model} (${updated.serial}) berhasil disimpan!`)
      setShowBulkEditModal(false)
      clearSelection()
      return
    }

    // Multi-unit edit: only update fields that were filled
    const hasAnyValue =
      Boolean(bulkEditForm.deliveryDate) ||
      Boolean(bulkEditForm.warrantyStartDate) ||
      Boolean(bulkEditForm.warrantyEndDate) ||
      Boolean(bulkEditForm.location.trim()) ||
      Boolean(bulkEditForm.serviceBasis)

    if (!hasAnyValue) {
      notify('Mohon isi minimal satu kolom (Delivery, Warranty, Lokasi, atau Basis Servis) untuk diterapkan', 'err')
      return
    }

    const updatedUnits: Unit[] = selectedUnits.map((u) => {
      const updated: Unit = { ...u }
      if (bulkEditForm.deliveryDate) {
        updated.deliveryDate = bulkEditForm.deliveryDate
      }
      if (bulkEditForm.warrantyStartDate) {
        updated.warrantyStartDate = bulkEditForm.warrantyStartDate
      }
      if (bulkEditForm.warrantyEndDate) {
        updated.warrantyEndDate = bulkEditForm.warrantyEndDate
      }
      if (bulkEditForm.location.trim()) {
        updated.location = bulkEditForm.location.trim()
      }
      if (bulkEditForm.serviceBasis) {
        updated.serviceBasis = bulkEditForm.serviceBasis as PlanBasis
      }
      return updated
    })

    upsertMany('units', updatedUnits)
    if (bulkEditForm.serviceBasis) {
      updateUnitsServiceBasis(selectedUnits.map((u) => u.id), bulkEditForm.serviceBasis as PlanBasis, true)
    }
    notify(`✅ Berhasil memperbarui ${updatedUnits.length} unit terpilih!`)
    setShowBulkEditModal(false)
    clearSelection()
  }

  // Add Plan for Unit from Detail Modal
  const handleCreatePlanForUnit = () => {
    if (!selectedUnit) return
    if (!newPlanDate) {
      notify('Mohon tentukan tanggal rencana servis', 'err')
      return
    }

    const cust = customersById.get(selectedUnit.customerId)
    const siteLoc = getActualSiteLocation(selectedUnit, cust)

    const newPlan: ServicePlan = {
      id: newId(),
      unitId: selectedUnit.id,
      job: newPlanJob,
      basis: newPlanBasis,
      baseDate: selectedUnit.deliveryDate || today,
      plannedDate: newPlanDate,
      status: 'planned',
      currentHm: selectedUnit.hm || 0,
      hmInterval: newPlanBasis === 'hm' ? newPlanHmTarget : undefined,
      workOrderNo: newPlanWo.trim() || undefined,
      notes: newPlanNotes.trim() || undefined,
      customerName: cust?.name,
      unitModel: selectedUnit.model,
      serial: selectedUnit.serial,
      location: siteLoc,
      areaZone: selectedUnit.areaZone || cust?.areaZone,
      createdAt: today,
      updatedAt: today,
    }

    upsert('servicePlans', newPlan)
    notify(`✅ Plan ${newPlanJob} untuk unit ${selectedUnit.model} berhasil dibuat!`)
    setShowAddPlanModal(false)
    setNewPlanWo('')
    setNewPlanNotes('')
  }

  // Copy Visible Units to TSV
  const handleCopyTsv = () => {
    if (processedUnits.length === 0) {
      notify('Tidak ada data unit untuk disalin', 'err')
      return
    }

    const headers = [
      'No',
      'Customer',
      'Model',
      'SN',
      'Tanggal Delivery',
      'Start Warranty',
      'End Warranty',
      'Status Garansi',
      'FGC',
      'PS1',
      'PS2',
      'PS3',
      'Lokasi',
    ]

    const getPlanStatusText = (p?: ServicePlan) => {
      if (!p || !p.plannedDate) return '-'
      if (p.status === 'done') return `${fmt(p.plannedDate)} (Done)`
      if (p.plannedDate < today) return `${fmt(p.plannedDate)} (Overdue)`
      return `${fmt(p.plannedDate)} (Planned)`
    }

    const rows = processedUnits.map((item, idx) => {
      const isUnderWarranty = Boolean(item.endWarranty && item.endWarranty >= today)
      return [
        String(idx + 1),
        item.custName,
        item.unit.model || '',
        item.unit.serial || '',
        item.unit.deliveryDate ? fmt(item.unit.deliveryDate) : '-',
        item.startWarranty ? fmt(item.startWarranty) : '-',
        item.endWarranty ? fmt(item.endWarranty) : '-',
        isUnderWarranty ? 'Warranty' : 'Tidak Warranty',
        getPlanStatusText(item.fgcPlan),
        getPlanStatusText(item.ps1Plan),
        getPlanStatusText(item.ps2Plan),
        getPlanStatusText(item.ps3Plan),
        item.location || '-',
      ]
    })

    copyTsv(headers, rows, `📋 Data ${rows.length} unit berhasil disalin ke clipboard!`)
  }

  // Export to Excel Workbook (.xlsx)
  const handleExportExcel = async () => {
    if (processedUnits.length === 0) {
      notify('Tidak ada data unit untuk diekspor', 'err')
      return
    }

    const headers = [
      'No',
      'Customer',
      'Model',
      'Serial Number (SN)',
      'Tanggal Delivery',
      'Start Warranty',
      'End Warranty',
      'Status Garansi',
      'FGC',
      'PS1',
      'PS2',
      'PS3',
      'Lokasi',
    ]

    const getPlanStatusText = (p?: ServicePlan) => {
      if (!p || !p.plannedDate) return '-'
      if (p.status === 'done') return `${fmt(p.plannedDate)} [DONE]`
      if (p.plannedDate < today) return `${fmt(p.plannedDate)} [OVERDUE]`
      return `${fmt(p.plannedDate)} [PLANNED]`
    }

    const dataRows = processedUnits.map((item, idx) => {
      const isUnderWarranty = Boolean(item.endWarranty && item.endWarranty >= today)
      return [
        idx + 1,
        item.custName,
        item.unit.model || '',
        item.unit.serial || '',
        item.unit.deliveryDate ? fmt(item.unit.deliveryDate) : '-',
        item.startWarranty ? fmt(item.startWarranty) : '-',
        item.endWarranty ? fmt(item.endWarranty) : '-',
        isUnderWarranty ? 'Warranty' : 'Tidak Warranty',
        getPlanStatusText(item.fgcPlan),
        getPlanStatusText(item.ps1Plan),
        getPlanStatusText(item.ps2Plan),
        getPlanStatusText(item.ps3Plan),
        item.location || '-',
      ]
    })

    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows])

    const headerStyle = {
      font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 11 },
      fill: { fgColor: { rgb: '1E3A8A' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    }
    const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:M1')
    for (let col = range.s.c; col <= range.e.c; col++) {
      const cellAddress = XLSX.utils.encode_cell({ r: 0, c: col })
      if (ws[cellAddress]) ws[cellAddress].s = headerStyle
    }

    ws['!cols'] = [
      { wch: 6 }, // No
      { wch: 28 }, // Customer
      { wch: 16 }, // Model
      { wch: 18 }, // SN
      { wch: 15 }, // Delivery
      { wch: 15 }, // Start Warranty
      { wch: 15 }, // End Warranty
      { wch: 16 }, // Status Garansi
      { wch: 18 }, // FGC
      { wch: 18 }, // PS1
      { wch: 18 }, // PS2
      { wch: 18 }, // PS3
      { wch: 22 }, // Lokasi
    ]

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Data Unit')

    await saveWorkbook(XLSX, wb, `Data_Unit_${today}.xlsx`)
    notify(`📊 File Excel ${processedUnits.length} unit berhasil diunduh!`)
  }



  // Render Service Cell (FGC, PS1, PS2, PS3)
  // "Jika sudah dikerjakan warna hijau, planned biru, lewat merah"
  const renderServiceCell = (plan?: ServicePlan) => {
    if (!plan || !plan.plannedDate) {
      return <span style={{ color: 'var(--muted)', fontSize: 11 }}>-</span>
    }

    const isDone = plan.status === 'done'
    const isOverdue = !isDone && plan.plannedDate < today

    if (isDone) {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '2px 7px',
            borderRadius: 4,
            fontSize: 11,
            background: 'rgba(34, 197, 94, 0.12)',
            color: 'var(--good, #10b981)',
            border: '1px solid rgba(34, 197, 94, 0.25)',
            whiteSpace: 'nowrap',
          }}
          title={`Sudah dikerjakan (Done)\nTanggal: ${fmt(plan.plannedDate)}${plan.workOrderNo ? `\nWO: ${plan.workOrderNo}` : ''}`}
        >
          {!isMobile && <span className="desktop-only">✓</span>} {fmt(plan.plannedDate)}
        </span>
      )
    }

    if (isOverdue) {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '2px 7px',
            borderRadius: 4,
            fontSize: 11,
            background: 'rgba(239, 68, 68, 0.12)',
            color: 'var(--danger, #ef4444)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            whiteSpace: 'nowrap',
          }}
          title={`Lewat / Overdue!\nTarget: ${fmt(plan.plannedDate)}${plan.workOrderNo ? `\nWO: ${plan.workOrderNo}` : ''}`}
        >
          {!isMobile && <span className="desktop-only">⚠️</span>} {fmt(plan.plannedDate)}
        </span>
      )
    }

    // Planned (Biru)
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: '2px 7px',
          borderRadius: 4,
          fontSize: 11,
          background: 'rgba(37, 99, 235, 0.1)',
          color: 'var(--accent, #2563eb)',
          border: '1px solid rgba(37, 99, 235, 0.22)',
          whiteSpace: 'nowrap',
        }}
        title={`Rencana (Planned)\nTanggal: ${fmt(plan.plannedDate)}${plan.workOrderNo ? `\nWO: ${plan.workOrderNo}` : ''}`}
      >
        {!isMobile && <span className="desktop-only">📅</span>} {fmt(plan.plannedDate)}
      </span>
    )
  }

  // Selected Unit Details for Modal
  const selectedUnitDetails = useMemo(() => {
    if (!selectedUnit) return null
    const cust = customersById.get(selectedUnit.customerId)
    const plans = getPlansForUnit(selectedUnit)
    const planIds = new Set(plans.map((p) => p.id))

    const executions = db.serviceExecutions.filter((e) => planIds.has(e.servicePlanId))
    const parts = db.partRequirements.filter((pr) => planIds.has(pr.servicePlanId))

    const startWarranty =
      selectedUnit.warrantyStartDate ||
      getEquipmentWarrantyStart(selectedUnit.serial) ||
      selectedUnit.deliveryDate ||
      ''
    const endWarranty =
      selectedUnit.warrantyEndDate ||
      getEquipmentWarrantyEnd(selectedUnit.serial) ||
      (startWarranty ? addMonths(startWarranty, 12) : '')

    const siteLocation = getActualSiteLocation(selectedUnit, cust)

    return {
      cust,
      plans,
      executions,
      parts,
      startWarranty,
      endWarranty,
      siteLocation,
    }
  }, [selectedUnit, customersById, plansByUnitKey, db.serviceExecutions, db.partRequirements])

  // Helper to render sort header cell (autofit, no wrap)
  const renderSortTh = (
    field: UnitSortField,
    label: string,
    align: 'left' | 'center' | 'right' = 'left',
  ) => {
    const isSorted = sortField === field
    return (
      <th
        style={{
          cursor: 'pointer',
          userSelect: 'none',
          textAlign: align,
          fontWeight: 700,
          whiteSpace: 'nowrap',
          padding: '8px 12px',
          background: 'color-mix(in srgb, var(--accent, #2563eb) 14%, var(--panel))',
          color: 'var(--text)',
          borderBottom: '2px solid color-mix(in srgb, var(--accent, #2563eb) 35%, var(--border))',
        }}
        onClick={() => handleSort(field)}
        title={`Klik untuk mengurutkan berdasarkan ${label} (${isSorted && sortDir === 'asc' ? 'Z-A / Terbaru' : 'A-Z / Terlama'})`}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <span>{label}</span>
          <span
            style={{
              fontSize: 11,
              color: isSorted ? 'var(--accent, #2563eb)' : 'inherit',
              opacity: isSorted ? 1 : 0.45,
              fontWeight: 700,
            }}
          >
            {isSorted ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
          </span>
        </div>
      </th>
    )
  }

  // =========================================================================
  // SUBKOMPONEN: SMART LOCATION AUTOCOMPLETE PICKER
  // =========================================================================
  const SmartLocationPicker = ({
    value,
    onChange,
    customerLocation,
    geoSiteLocation,
    allSuggestions,
    placeholder = 'Pilih atau ketik lokasi operasional...',
  }: {
    value: string
    onChange: (val: string) => void
    customerLocation?: string
    geoSiteLocation?: string
    allSuggestions: string[]
    placeholder?: string
  }) => {
    const [open, setOpen] = useState(false)
    const [search, setSearch] = useState(value || '')
    const containerRef = useRef<HTMLDivElement>(null)
    const inputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
      if (!open) setSearch(value || '')
    }, [value, open])

    useEffect(() => {
      function handleClickOutside(e: MouseEvent) {
        if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
          setOpen(false)
          setSearch(value || '')
        }
      }
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [value])

    const MINING_SITES = useMemo(
      () => [
        'Muara Enim',
        'Tanjung Enim',
        'Sekayu',
        'Sungai Lilin',
        'Lahat',
        'Baturaja',
        'Tanjung Api-Api',
        'Palembang',
        'Lubuklinggau',
        'Prabumulih',
        'Pendopo / Talang Ubi',
      ],
      [],
    )

    const WORKSHOP_SITES = useMemo(
      () => [
        'Workshop Palembang',
        'Pool Kertapati',
        'Pool Tanjung Enim',
        'Pool Muara Enim',
        'Palembang Head Office',
      ],
      [],
    )

    const query = search.trim().toLowerCase()

    // 1. Unit Specific
    const unitSpecific = useMemo(() => {
      const list: Array<{ label: string; tag: string; type: 'cust' | 'geo' }> = []
      if (customerLocation && customerLocation.trim()) {
        list.push({ label: customerLocation.trim(), tag: 'Site Customer', type: 'cust' })
      }
      if (geoSiteLocation && geoSiteLocation.trim() && geoSiteLocation.trim().toLowerCase() !== customerLocation?.trim().toLowerCase()) {
        list.push({ label: geoSiteLocation.trim(), tag: 'Zona Geo Site', type: 'geo' })
      }
      return list.filter((i) => !query || i.label.toLowerCase().includes(query))
    }, [customerLocation, geoSiteLocation, query])

    // 2. Mining Sites
    const filteredMining = useMemo(() => {
      return MINING_SITES.filter(
        (s) =>
          (!query || s.toLowerCase().includes(query)) &&
          !unitSpecific.some((u) => u.label.toLowerCase() === s.toLowerCase()),
      )
    }, [MINING_SITES, query, unitSpecific])

    // 3. Workshops
    const filteredWorkshops = useMemo(() => {
      return WORKSHOP_SITES.filter(
        (w) =>
          (!query || w.toLowerCase().includes(query)) &&
          !unitSpecific.some((u) => u.label.toLowerCase() === w.toLowerCase()) &&
          !filteredMining.some((m) => m.toLowerCase() === w.toLowerCase()),
      )
    }, [WORKSHOP_SITES, query, unitSpecific, filteredMining])

    // 4. Other Suggestions from DB
    const filteredOther = useMemo(() => {
      const excluded = new Set([
        ...unitSpecific.map((u) => u.label.toLowerCase()),
        ...filteredMining.map((m) => m.toLowerCase()),
        ...filteredWorkshops.map((w) => w.toLowerCase()),
      ])
      return allSuggestions
        .filter((s) => s.trim() && !excluded.has(s.toLowerCase()) && (!query || s.toLowerCase().includes(query)))
        .slice(0, 12)
    }, [allSuggestions, query, unitSpecific, filteredMining, filteredWorkshops])

    const selectSite = (site: string) => {
      onChange(site)
      setSearch(site)
      setOpen(false)
    }

    const highlightMatch = (text: string) => {
      if (!query) return text
      const idx = text.toLowerCase().indexOf(query)
      if (idx === -1) return text
      return (
        <>
          {text.slice(0, idx)}
          <mark
            style={{
              background: 'var(--accent-soft, rgba(37, 99, 235, 0.2))',
              color: 'var(--accent, #2563eb)',
              borderRadius: 2,
              padding: '0 2px',
              fontWeight: 800,
            }}
          >
            {text.slice(idx, idx + query.length)}
          </mark>
          {text.slice(idx + query.length)}
        </>
      )
    }

    return (
      <div
        style={{
          padding: '12px 14px',
          borderRadius: 10,
          border: '1px solid var(--border)',
          background: 'var(--panel)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        {/* Field Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>📍</span>
            <span>Lokasi Site Operasional</span>
          </label>
          {value && (
            <button
              type="button"
              className="btn ghost small"
              style={{
                fontSize: 10.5,
                padding: '2px 7px',
                height: 22,
                color: 'var(--danger, #ef4444)',
                background: 'var(--danger-soft, rgba(239, 68, 68, 0.08))',
                border: '1px solid var(--danger-border, rgba(239, 68, 68, 0.2))',
                borderRadius: 4,
              }}
              onClick={() => {
                onChange('')
                setSearch('')
              }}
              title="Kosongkan lokasi"
            >
              ✕ Kosongkan
            </button>
          )}
        </div>

        {/* Input Combobox Wrapper */}
        <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              borderRadius: 7,
              border: open ? '1.5px solid var(--accent, #2563eb)' : '1px solid var(--border)',
              background: 'var(--panel-2)',
              boxShadow: open ? '0 0 0 3px var(--accent-soft, rgba(37, 99, 235, 0.15))' : 'none',
              transition: 'all 0.15s ease',
              height: 38,
            }}
          >
            <span style={{ paddingLeft: 10, fontSize: 13, color: 'var(--muted)', userSelect: 'none' }}>
              🔍
            </span>
            <input
              ref={inputRef}
              type="text"
              value={search}
              placeholder={placeholder}
              onChange={(e) => {
                setSearch(e.target.value)
                onChange(e.target.value)
                if (!open) setOpen(true)
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setOpen(false)
                  setSearch(value || '')
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  if (search.trim()) selectSite(search.trim())
                }
              }}
              style={{
                width: '100%',
                padding: '7px 10px',
                fontSize: 13,
                fontWeight: 600,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: 'var(--text)',
              }}
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  onChange('')
                  setSearch('')
                  inputRef.current?.focus()
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '4px 8px',
                  cursor: 'pointer',
                  color: 'var(--muted)',
                  fontSize: 12,
                }}
                title="Hapus pencarian"
              >
                ✕
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen((p) => !p)}
              style={{
                background: 'none',
                border: 'none',
                padding: '4px 10px 4px 4px',
                cursor: 'pointer',
                color: 'var(--muted)',
                fontSize: 11,
              }}
              title="Buka daftar pilihan"
            >
              {open ? '▲' : '▼'}
            </button>
          </div>

          {/* Autocomplete Dropdown Popover */}
          {open && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 5px)',
                left: 0,
                right: 0,
                zIndex: 150,
                background: 'var(--panel)',
                border: '1px solid var(--border-strong, var(--border))',
                borderRadius: 10,
                boxShadow: '0 12px 28px -4px rgba(0, 0, 0, 0.28), 0 4px 12px rgba(0, 0, 0, 0.1)',
                maxHeight: 260,
                overflowY: 'auto',
                padding: '6px 0',
              }}
            >
              {/* Custom Typed Option */}
              {query && !allSuggestions.some((s) => s.toLowerCase() === query) && (
                <div
                  onClick={() => selectSite(search.trim())}
                  style={{
                    padding: '8px 12px',
                    cursor: 'pointer',
                    background: 'var(--panel-2)',
                    borderBottom: '1px solid var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>➕</span>
                    <span>Gunakan lokasi baru: <strong>"{search.trim()}"</strong></span>
                  </div>
                  <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: 'var(--accent-soft, rgba(37,99,235,0.12))', color: 'var(--accent, #2563eb)' }}>
                    Custom
                  </span>
                </div>
              )}

              {/* 1. Unit Specific Options */}
              {unitSpecific.length > 0 && (
                <div>
                  <div style={{ padding: '6px 12px 3px', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: 0.5 }}>
                    ⭐ Rekomendasi Unit Ini
                  </div>
                  {unitSpecific.map((opt) => {
                    const isSelected = value.toLowerCase() === opt.label.toLowerCase()
                    return (
                      <div
                        key={opt.label}
                        onClick={() => selectSite(opt.label)}
                        style={{
                          padding: '7px 12px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 12.5,
                          background: isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : undefined,
                          fontWeight: isSelected ? 700 : 500,
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--panel-2)')}
                        onMouseLeave={(e) => (e.currentTarget.style.background = isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : 'transparent')}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span>{opt.type === 'cust' ? '🏢' : '📍'}</span>
                          <span style={{ color: 'var(--text)' }}>{highlightMatch(opt.label)}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: 4,
                              background: opt.type === 'cust' ? 'rgba(37, 99, 235, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                              color: opt.type === 'cust' ? 'var(--accent, #2563eb)' : 'var(--good, #10b981)',
                            }}
                          >
                            {opt.tag}
                          </span>
                          {isSelected && <span style={{ color: 'var(--accent, #2563eb)', fontWeight: 800 }}>✓</span>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* 2. Mining Sites */}
              {filteredMining.length > 0 && (
                <div>
                  <div style={{ padding: '8px 12px 3px', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: 0.5 }}>
                    ⛏️ Site Operasional Tambang & Kebun
                  </div>
                  {filteredMining.map((site) => {
                    const isSelected = value.toLowerCase() === site.toLowerCase()
                    return (
                      <div
                        key={site}
                        onClick={() => selectSite(site)}
                        style={{
                          padding: '7px 12px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 12.5,
                          background: isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : undefined,
                          fontWeight: isSelected ? 700 : 500,
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--panel-2)')}
                        onMouseLeave={(e) => (e.currentTarget.style.background = isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : 'transparent')}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ opacity: 0.8 }}>📍</span>
                          <span style={{ color: 'var(--text)' }}>{highlightMatch(site)}</span>
                        </div>
                        {isSelected && <span style={{ color: 'var(--accent, #2563eb)', fontWeight: 800 }}>✓</span>}
                      </div>
                    )
                  })}
                </div>
              )}

              {/* 3. Workshops */}
              {filteredWorkshops.length > 0 && (
                <div>
                  <div style={{ padding: '8px 12px 3px', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: 0.5 }}>
                    🏭 Workshop & Pool
                  </div>
                  {filteredWorkshops.map((ws) => {
                    const isSelected = value.toLowerCase() === ws.toLowerCase()
                    return (
                      <div
                        key={ws}
                        onClick={() => selectSite(ws)}
                        style={{
                          padding: '7px 12px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 12.5,
                          background: isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : undefined,
                          fontWeight: isSelected ? 700 : 500,
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--panel-2)')}
                        onMouseLeave={(e) => (e.currentTarget.style.background = isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : 'transparent')}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ opacity: 0.8 }}>🔧</span>
                          <span style={{ color: 'var(--text)' }}>{highlightMatch(ws)}</span>
                        </div>
                        {isSelected && <span style={{ color: 'var(--accent, #2563eb)', fontWeight: 800 }}>✓</span>}
                      </div>
                    )
                  })}
                </div>
              )}

              {/* 4. Other Database Sites */}
              {filteredOther.length > 0 && (
                <div>
                  <div style={{ padding: '8px 12px 3px', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: 0.5 }}>
                    📂 Lokasi Lainnya dari Database
                  </div>
                  {filteredOther.map((site) => {
                    const isSelected = value.toLowerCase() === site.toLowerCase()
                    return (
                      <div
                        key={site}
                        onClick={() => selectSite(site)}
                        style={{
                          padding: '7px 12px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 12.5,
                          background: isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : undefined,
                          fontWeight: isSelected ? 700 : 500,
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--panel-2)')}
                        onMouseLeave={(e) => (e.currentTarget.style.background = isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : 'transparent')}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ opacity: 0.6 }}>📌</span>
                          <span style={{ color: 'var(--text)' }}>{highlightMatch(site)}</span>
                        </div>
                        {isSelected && <span style={{ color: 'var(--accent, #2563eb)', fontWeight: 800 }}>✓</span>}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quick Select Chips */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
          <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)' }}>Akses Cepat:</span>
          {['Muara Enim', 'Tanjung Enim', 'Sekayu', 'Lahat', 'Palembang'].map((site) => {
            const isActive = value.toLowerCase() === site.toLowerCase()
            return (
              <button
                key={site}
                type="button"
                onClick={() => selectSite(site)}
                style={{
                  fontSize: 11,
                  padding: '3px 9px',
                  borderRadius: 14,
                  border: isActive ? '1.5px solid var(--accent, #2563eb)' : '1px solid var(--border)',
                  background: isActive ? 'var(--accent, #2563eb)' : 'var(--panel-2)',
                  color: isActive ? '#ffffff' : 'var(--text)',
                  fontWeight: isActive ? 700 : 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <span>📍</span> {site}
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  // =========================================================================
  // SUBKOMPONEN: SMART DATE FIELD WITH RECOMMENDATION CARDS
  // =========================================================================
  interface DateRecCardItem {
    id: string
    title: string
    date: string
    badge: string
    icon: string
    subtext?: string
  }

  const SmartDateEditor = ({
    label,
    icon,
    value,
    onChange,
    recommendations,
    statusBadge,
    helpText,
  }: {
    label: string
    icon: string
    value: string
    onChange: (val: string) => void
    recommendations: DateRecCardItem[]
    statusBadge?: React.ReactNode
    helpText?: string
  }) => {
    return (
      <div
        style={{
          padding: '12px 14px',
          borderRadius: 10,
          border: '1px solid var(--border)',
          background: 'var(--panel)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          transition: 'all 0.15s ease',
        }}
      >
        {/* Header with Label and Clear button */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>{icon}</span>
            <span>{label}</span>
          </label>
          {value && (
            <button
              type="button"
              className="btn ghost small"
              style={{
                fontSize: 10.5,
                padding: '2px 7px',
                height: 22,
                color: 'var(--danger, #ef4444)',
                background: 'var(--danger-soft, rgba(239, 68, 68, 0.08))',
                border: '1px solid var(--danger-border, rgba(239, 68, 68, 0.2))',
                borderRadius: 4,
              }}
              onClick={() => onChange('')}
              title="Kosongkan tanggal"
            >
              ✕ Kosongkan
            </button>
          )}
        </div>

        {/* Input row */}
        <div style={{ position: 'relative' }}>
          <input
            type="date"
            className="input small"
            style={{
              width: '100%',
              height: 38,
              fontSize: 13,
              fontWeight: 600,
              padding: '7px 10px',
              background: 'var(--panel-2)',
              border: '1px solid var(--border)',
              borderRadius: 7,
            }}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>

        {/* Status widget / Help text */}
        {statusBadge && <div>{statusBadge}</div>}
        {helpText && <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: -2 }}>{helpText}</div>}

        {/* Smart Recommendation Cards */}
        {recommendations.length > 0 && (
          <div style={{ marginTop: 2 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 5 }}>
              💡 Rekomendasi Cerdas:
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: 6,
              }}
            >
              {recommendations.map((rec) => {
                const isSelected = value === rec.date
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => onChange(rec.date)}
                    style={{
                      padding: '6px 9px',
                      borderRadius: 8,
                      border: isSelected ? '1.5px solid var(--accent, #2563eb)' : '1px solid var(--border)',
                      background: isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : 'var(--panel-2)',
                      color: isSelected ? 'var(--accent, #2563eb)' : 'var(--text)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                      transition: 'all 0.15s ease',
                    }}
                    title={`Gunakan ${rec.title}`}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          padding: '1px 5px',
                          borderRadius: 4,
                          background: isSelected ? 'var(--accent, #2563eb)' : 'var(--panel)',
                          color: isSelected ? '#ffffff' : 'var(--muted)',
                        }}
                      >
                        {rec.icon} {rec.badge}
                      </span>
                      {isSelected && (
                        <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--accent, #2563eb)' }}>
                          ✓
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, fontFamily: 'var(--mono, monospace)' }}>
                      {fmt(rec.date)}
                    </div>
                    {rec.subtext && (
                      <div
                        style={{
                          fontSize: 10,
                          color: 'var(--muted)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          maxWidth: '100%',
                        }}
                      >
                        {rec.subtext}
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    )
  }

  // =========================================================================
  // RENDER FORM EDIT BERSIH, SIMPLE & REKOMENDASI TINGKAT TINGGI (4 KOLOM)
  // =========================================================================
  const renderCleanUnitEditForm = (
    formValues: {
      deliveryDate: string
      warrantyStartDate: string
      warrantyEndDate: string
      location: string
      serviceBasis?: PlanBasis | string
    },
    setFormValue: (field: string, val: string) => void,
    unitModel: string,
    unitSerial: string,
    customerId?: string,
    originalUnit?: Unit,
  ) => {
    const cust = customerId ? customersById.get(customerId) : undefined
    const custTheme = cust ? getCustomerTheme(cust.name) : { accent: '#2563eb', bgLight: 'var(--panel-2)', borderLight: 'var(--border)' }
    const custCode = cust ? getCustomerCode(cust.name, cust.code) : ''
    const custLocation = cust?.location?.trim()
    const siteGeoLoc = getCustomerSiteGeo(cust?.name)?.loc
    const sapDelivery = getEquipmentDeliveryDate(unitSerial)
    const sapStartWarranty = getEquipmentWarrantyStart(unitSerial)
    const sapEndWarranty = getEquipmentWarrantyEnd(unitSerial)

    const baseForEnd = formValues.warrantyStartDate || formValues.deliveryDate
    const calc1YrEnd = baseForEnd ? addMonths(baseForEnd, 12) : ''
    const calc2YrEnd = baseForEnd ? addMonths(baseForEnd, 24) : ''

    const isWarrantyActive = Boolean(formValues.warrantyEndDate && formValues.warrantyEndDate >= today)

    // 1. Delivery recommendations
    const deliveryRecs: DateRecCardItem[] = []
    if (sapDelivery) {
      deliveryRecs.push({
        id: 'sap-del',
        title: 'SAP Master Delivery',
        date: sapDelivery,
        badge: 'Resmi SAP',
        icon: '🔄',
        subtext: 'Data serah terima SAP',
      })
    }
    deliveryRecs.push({
      id: 'today-del',
      title: 'Hari Ini',
      date: today,
      badge: 'Hari Ini',
      icon: '📅',
      subtext: 'Tanggal sistem saat ini',
    })

    // 2. Start Warranty recommendations
    const startWarrantyRecs: DateRecCardItem[] = []
    if (formValues.deliveryDate) {
      startWarrantyRecs.push({
        id: 'sync-del',
        title: 'Ikuti Delivery',
        date: formValues.deliveryDate,
        badge: 'Ikuti Delivery',
        icon: '🚚',
        subtext: 'Mulai saat serah terima',
      })
    }
    if (sapStartWarranty) {
      startWarrantyRecs.push({
        id: 'sap-start',
        title: 'SAP Start Warranty',
        date: sapStartWarranty,
        badge: 'Resmi SAP',
        icon: '🔄',
        subtext: 'Start warranty SAP',
      })
    }
    startWarrantyRecs.push({
      id: 'today-start',
      title: 'Hari Ini',
      date: today,
      badge: 'Hari Ini',
      icon: '📅',
      subtext: 'Mulai per hari ini',
    })

    // 3. End Warranty recommendations
    const endWarrantyRecs: DateRecCardItem[] = []
    if (calc1YrEnd) {
      endWarrantyRecs.push({
        id: 'calc-1yr',
        title: '+1 Tahun (Standar 12 Bulan)',
        date: calc1YrEnd,
        badge: '+1 Thn (Standar)',
        icon: '⏱️',
        subtext: '12 Bulan garansi pabrik',
      })
    }
    if (calc2YrEnd) {
      endWarrantyRecs.push({
        id: 'calc-2yr',
        title: '+2 Tahun (Extended 24 Bulan)',
        date: calc2YrEnd,
        badge: '+2 Thn (Extended)',
        icon: '⏱️',
        subtext: '24 Bulan garansi extended',
      })
    }
    if (sapEndWarranty) {
      endWarrantyRecs.push({
        id: 'sap-end',
        title: 'SAP End Warranty',
        date: sapEndWarranty,
        badge: 'Resmi SAP',
        icon: '🔄',
        subtext: 'Batas garansi dari SAP',
      })
    }

    // End Warranty live status badge
    const endWarrantyStatusBadge = (() => {
      if (!formValues.warrantyEndDate) {
        return (
          <div style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
            <span>⚪</span> <em>Tanggal garansi belum ditentukan</em>
          </div>
        )
      }
      const days = diffDays(today, formValues.warrantyEndDate)
      const isCovered = days >= 0
      const durationMonths = formValues.warrantyStartDate
        ? Math.round(diffDays(formValues.warrantyStartDate, formValues.warrantyEndDate) / 30.4)
        : null

      return (
        <div
          style={{
            marginTop: 2,
            padding: '6px 10px',
            borderRadius: 6,
            background: isCovered ? 'rgba(16, 185, 129, 0.08)' : 'rgba(100, 116, 139, 0.08)',
            border: `1px solid ${isCovered ? 'rgba(16, 185, 129, 0.28)' : 'rgba(100, 116, 139, 0.2)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>{isCovered ? '🟢' : '⚪'}</span>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: isCovered ? 'var(--good, #10b981)' : 'var(--muted)' }}>
              {isCovered ? `Garansi Aktif (Tersisa ${days} hari lagi)` : `Garansi Berakhir (${Math.abs(days)} hari lalu)`}
            </span>
          </div>
          {durationMonths && (
            <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
              ⏱️ Periode: ~{durationMonths} Bln
            </span>
          )}
        </div>
      )
    })()

    // Delivery Help Text
    const deliveryHelpText = formValues.deliveryDate
      ? `📅 Usia unit sejak delivery: ${(() => {
          const days = diffDays(formValues.deliveryDate, today)
          if (days < 0) return 'Belum dikirim'
          const yrs = Math.floor(days / 365)
          const remDays = days % 365
          const mos = Math.floor(remDays / 30.4)
          if (yrs === 0) return `${mos} bulan (${days} hari)`
          return `${yrs} tahun ${mos} bulan (${days} hari)`
        })()}`
      : undefined

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Read-Only Context Header */}
        <div
          style={{
            padding: '12px 14px',
            background: 'var(--panel-2)',
            borderRadius: 10,
            border: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 8,
                background: 'var(--panel)',
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 22,
              }}
            >
              🚜
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)' }}>
                  {unitModel || '-'}
                </span>
                <span
                  style={{
                    fontFamily: 'var(--mono, monospace)',
                    fontSize: 12,
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: 5,
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    color: 'var(--muted)',
                  }}
                >
                  SN: {unitSerial || '-'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    copyText(unitSerial)
                    notify(`SN ${unitSerial} disalin ke clipboard!`)
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12,
                    padding: 0,
                    color: 'var(--muted)',
                  }}
                  title="Salin Serial Number"
                >
                  📋
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                {cust && (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      padding: '1px 7px',
                      borderRadius: 4,
                      background: custTheme.accent,
                      color: '#ffffff',
                    }}
                  >
                    {custCode}
                  </span>
                )}
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
                  {cust?.name || 'Tanpa Customer'}
                </span>
                {originalUnit?.location && (
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                    • 📍 Lokasi Saat Ini: <strong style={{ color: 'var(--text)' }}>{originalUnit.location}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div>
            {isWarrantyActive ? (
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: 16,
                  background: 'rgba(16, 185, 129, 0.12)',
                  color: 'var(--good, #10b981)',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <span>🛡️</span> Garansi Aktif
              </span>
            ) : (
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: 16,
                  background: 'rgba(100, 116, 139, 0.12)',
                  color: 'var(--muted)',
                  border: '1px solid rgba(100, 116, 139, 0.25)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <span>⚪</span> Tidak Warranty
              </span>
            )}
          </div>
        </div>

        {/* 4 Clean Editable Fields in 2x2 Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
            gap: 12,
          }}
        >
          {/* 1. Tanggal Delivery */}
          <SmartDateEditor
            label="Tanggal Delivery"
            icon="🚚"
            value={formValues.deliveryDate}
            onChange={(val) => setFormValue('deliveryDate', val)}
            recommendations={deliveryRecs}
            helpText={deliveryHelpText}
          />

          {/* 2. Start Warranty */}
          <SmartDateEditor
            label="Start Warranty"
            icon="🛡️"
            value={formValues.warrantyStartDate}
            onChange={(val) => setFormValue('warrantyStartDate', val)}
            recommendations={startWarrantyRecs}
            helpText="Tanggal awal dimulainya perlindungan garansi resmi"
          />

          {/* 3. End Warranty */}
          <SmartDateEditor
            label="End Warranty"
            icon="🛡️"
            value={formValues.warrantyEndDate}
            onChange={(val) => setFormValue('warrantyEndDate', val)}
            recommendations={endWarrantyRecs}
            statusBadge={endWarrantyStatusBadge}
          />

          {/* 4. Lokasi Site Operasional */}
          <SmartLocationPicker
            value={formValues.location}
            onChange={(val) => setFormValue('location', val)}
            customerLocation={custLocation}
            geoSiteLocation={siteGeoLoc}
            allSuggestions={locationSuggestions}
            placeholder="Cari atau ketik site operasional..."
          />

          {/* 5. Basis Perhitungan Servis */}
          <div style={{ gridColumn: isMobile ? 'span 1' : 'span 2', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>⚙️</span> Basis Perhitungan Servis Unit
            </label>
            <select
              className="select small"
              style={{ width: '100%' }}
              value={formValues.serviceBasis || 'dual'}
              onChange={(e) => setFormValue('serviceBasis', e.target.value)}
            >
              <option value="dual">⚡ Dual-Trigger (HM atau Batas Waktu 3 Bulan - Rental)</option>
              <option value="time">⏱️ Waktu Kalender (1/3/6 Bulan)</option>
              <option value="hm">⚙️ Hour Meter (HM Konsumsi)</option>
              <option value="manual">🖐️ Manual</option>
            </select>
          </div>
        </div>

        {/* Live Comparison & Change Summary Bar */}
        {(() => {
          if (!originalUnit) return null
          const changes: Array<{ label: string; oldVal: string; newVal: string; icon: string }> = []
          if ((formValues.deliveryDate || '') !== (originalUnit.deliveryDate || '')) {
            changes.push({
              label: 'Tanggal Delivery',
              oldVal: originalUnit.deliveryDate ? fmt(originalUnit.deliveryDate) : '(Kosong)',
              newVal: formValues.deliveryDate ? fmt(formValues.deliveryDate) : '(Dikosongkan)',
              icon: '🚚',
            })
          }
          if ((formValues.warrantyStartDate || '') !== (originalUnit.warrantyStartDate || '')) {
            changes.push({
              label: 'Start Warranty',
              oldVal: originalUnit.warrantyStartDate ? fmt(originalUnit.warrantyStartDate) : '(Kosong)',
              newVal: formValues.warrantyStartDate ? fmt(formValues.warrantyStartDate) : '(Dikosongkan)',
              icon: '🛡️',
            })
          }
          if ((formValues.warrantyEndDate || '') !== (originalUnit.warrantyEndDate || '')) {
            changes.push({
              label: 'End Warranty',
              oldVal: originalUnit.warrantyEndDate ? fmt(originalUnit.warrantyEndDate) : '(Kosong)',
              newVal: formValues.warrantyEndDate ? fmt(formValues.warrantyEndDate) : '(Dikosongkan)',
              icon: '🛡️',
            })
          }
          if ((formValues.location || '').trim() !== (originalUnit.location || '').trim()) {
            changes.push({
              label: 'Lokasi Site',
              oldVal: originalUnit.location?.trim() || '(Kosong)',
              newVal: formValues.location.trim() || '(Dikosongkan)',
              icon: '📍',
            })
          }

          if (changes.length === 0) {
            return (
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: 'var(--panel-2)',
                  border: '1px solid var(--border)',
                  fontSize: 11.5,
                  color: 'var(--muted)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span>💡</span>
                <span>Belum ada data yang diubah. Klik salah satu kartu rekomendasi atau ketik di atas untuk memperbarui data unit.</span>
              </div>
            )
          }

          return (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'rgba(37, 99, 235, 0.05)',
                border: '1px solid rgba(37, 99, 235, 0.2)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent, #2563eb)', textTransform: 'uppercase', letterSpacing: 0.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>📋</span>
                <span>Pratinjau Perubahan ({changes.length} Kolom Diubah):</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 6 }}>
                {changes.map((c) => (
                  <div
                    key={c.label}
                    style={{
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ color: 'var(--muted)', fontSize: 10.5, fontWeight: 600 }}>
                      {c.icon} {c.label}:
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                      <span style={{ textDecoration: 'line-through', color: 'var(--muted)', fontSize: 11 }}>
                        {c.oldVal}
                      </span>
                      <span>➔</span>
                      <strong style={{ color: 'var(--good, #10b981)', fontSize: 11.5 }}>
                        {c.newVal}
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        })()}
      </div>
    )
  }

  return (
    <div
      className="content"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: isMobile ? 'auto' : '100%',
        minHeight: 0,
        boxSizing: 'border-box',
        padding: isMobile ? '10px 8px 84px' : '12px 16px 10px',
        overflow: isMobile ? 'visible' : 'hidden',
      }}
    >
      {/* Clean Single-Row Page Header (Desktop Only) */}
      {!isMobile && (
        <div
          className="page-header desktop-only"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
            flexWrap: 'wrap',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                background: 'var(--accent-soft, rgba(37, 99, 235, 0.12))',
                color: 'var(--accent, #2563eb)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <IconTruck size={20} />
            </div>
            <div>
              <h1 className="page-title" style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
                Data Unit
              </h1>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Total Unit: {db.units.length} Unit
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {canEdit && (
              <button
                type="button"
                className="btn primary small desktop-only"
                onClick={handleStartNew}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <span>＋</span> Tambah Unit
              </button>
            )}
            <button
              type="button"
              className="btn ghost small desktop-only"
              onClick={handleCopyTsv}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              title="Salin tabel (TSV) untuk dipaste langsung ke Microsoft Excel"
            >
              <span>📋</span> Salin Tabel (TSV)
            </button>
            <button
              type="button"
              className="btn ghost small desktop-only"
              onClick={handleExportExcel}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              title="Download file Excel .xlsx"
            >
              <span>📥</span> Export Excel
            </button>
          </div>
        </div>
      )}

      {/* Clean Compact Filter, Legend & Pagination Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          marginBottom: 8,
          padding: '6px 12px',
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: 8,
          flexShrink: 0,
        }}
      >
        {/* Search Input */}
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
          <input
            type="text"
            className="input small"
            style={{ width: '100%', paddingLeft: 28 }}
            placeholder="Cari Customer, Model, SN, Lokasi..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span
            style={{
              position: 'absolute',
              left: 8,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--muted)',
              fontSize: 13,
            }}
          >
            🔍
          </span>
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              style={{
                position: 'absolute',
                right: 8,
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--muted)',
                fontSize: 12,
              }}
              title="Hapus pencarian"
            >
              ✕
            </button>
          )}
        </div>

        {/* Mobile Action Buttons: Copy TSV & Export */}
        {isMobile && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="btn small ghost"
              onClick={handleCopyTsv}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                height: 32,
                padding: '0 8px',
                fontSize: 11,
                fontWeight: 700,
              }}
              title="Salin tabel data unit ke clipboard"
            >
              <span>📋</span>
              <span>Salin</span>
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={handleExportExcel}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                height: 32,
                padding: '0 8px',
                fontSize: 11,
                fontWeight: 700,
              }}
              title="Download file Excel .xlsx"
            >
              <span>📥</span>
              <span>Excel</span>
            </button>
          </div>
        )}

        {/* Visual Color Status Legend */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 11.5, flexWrap: 'wrap' }}>
          {/* Status Servis */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--good, #10b981)', display: 'inline-block' }} />
            <span style={{ color: 'var(--good, #10b981)' }}>Done</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent, #2563eb)', display: 'inline-block' }} />
            <span style={{ color: 'var(--accent, #2563eb)' }}>Planned</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--danger, #ef4444)', display: 'inline-block' }} />
            <span style={{ color: 'var(--danger, #ef4444)' }}>Overdue</span>
          </div>
        </div>

        {/* Status Garansi Filter Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span style={{ color: 'var(--muted)' }}>Status Garansi:</span>
          <select
            className="select small"
            style={{ fontWeight: 500, minWidth: 155 }}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setPage(1)
            }}
          >
            <option value="all">Semua Garansi ({db.units.length})</option>
            <option value="warranty">🛡️ Warranty</option>
            <option value="no-warranty">⚪ Tidak Warranty</option>
          </select>
        </div>

        {/* Limit & Page Size Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span style={{ color: 'var(--muted)' }}>Tampilkan:</span>
          <select
            className="select small"
            style={{ fontWeight: 500, minWidth: 90 }}
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value))
              setPage(1)
            }}
          >
            <option value={25}>25 baris</option>
            <option value={50}>50 baris</option>
            <option value={100}>100 baris</option>
            <option value={200}>200 baris</option>
            <option value={0}>Semua ({processedUnits.length})</option>
          </select>
        </div>

        {/* Selected Units Summary & Quick Action */}
        {selectedUnitIds.size > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: 'var(--accent, #2563eb)',
                background: 'var(--accent-soft, rgba(37, 99, 235, 0.12))',
                padding: '3px 8px',
                borderRadius: 12,
              }}
            >
              📌 {selectedUnitIds.size} dipilih
            </span>
            {canEdit && (
              <>
                <button
                  type="button"
                  className="btn primary small"
                  onClick={handleOpenBulkEdit}
                  style={{ padding: '3px 9px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <span>✏️</span> Edit Unit Terpilih
                </button>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => setShowBasisModal(true)}
                  style={{
                    padding: '3px 10px',
                    fontSize: 11.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    background: 'var(--panel-elevated)',
                    border: '1px solid var(--accent-border, rgba(37, 99, 235, 0.4))',
                    color: 'var(--accent, #2563eb)',
                    fontWeight: 600,
                  }}
                  title="Multi-edit basis perhitungan servis (Waktu / HM / Dual Trigger)"
                >
                  <span>⚙️</span> Basis Servis
                </button>
              </>
            )}
            <button
              type="button"
              className="btn ghost small"
              onClick={clearSelection}
              style={{ padding: '3px 7px', fontSize: 11 }}
              title="Batal pilih semua unit"
            >
              ✕ Batal
            </button>
          </div>
        )}
      </div>

      {/* Main Content: Mobile Cards or Desktop Sortable Table */}
      {isMobile ? (
        <div className="mobile-units-list" style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: '1 1 auto' }}>
          {visibleUnits.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '36px 16px',
                color: 'var(--muted)',
                background: 'var(--panel)',
                borderRadius: 8,
                border: '1px solid var(--border)',
              }}
            >
              Tidak ada data unit yang sesuai filter.
            </div>
          ) : (
            visibleUnits.map((item, idx) => {
              const u = item.unit
              const isUnderWarranty = Boolean(item.endWarranty && item.endWarranty >= today)
              const rowNo = pageSize === 0 ? idx + 1 : (page - 1) * pageSize + idx + 1
              const gmapsUrl = item.location ? buildGoogleMapsRouteUrl({ destination: item.location }) : ''
              const isSelected = selectedUnitIds.has(u.id)

              return (
                <div
                  key={u.id}
                  className="mobile-unit-card"
                  onClick={() => handleOpenUnitDetail(u)}
                  style={{
                    border: isSelected ? '1.5px solid var(--accent, #2563eb)' : undefined,
                    background: isSelected ? 'color-mix(in srgb, var(--accent, #2563eb) 6%, var(--panel))' : undefined,
                    boxShadow: isSelected ? '0 0 0 1px var(--accent, #2563eb)' : undefined,
                  }}
                >
                  {/* Top Bar: Customer & Row No & Warranty */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      {/* Selection Checkbox */}
                      <div
                        style={{ display: 'flex', alignItems: 'center', paddingRight: 2 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => toggleSelectOne(u.id, e)}
                          style={{
                            width: 17,
                            height: 17,
                            cursor: 'pointer',
                            accentColor: 'var(--accent, #2563eb)',
                            margin: 0,
                          }}
                          title={isSelected ? 'Batal pilih unit ini' : 'Pilih unit ini'}
                        />
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>#{rowNo}</span>
                      {item.custCode && (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 800,
                            fontFamily: 'var(--mono, monospace)',
                            padding: '2px 6px',
                            borderRadius: 4,
                            background: item.custTheme.bgLight,
                            color: item.custTheme.accent,
                            border: `1px solid ${item.custTheme.borderLight}`,
                            flexShrink: 0,
                          }}
                        >
                          {item.custCode}
                        </span>
                      )}
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: 'var(--text)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.custName || '-'}
                      </span>
                    </div>

                    {/* Warranty pill */}
                    <div style={{ flexShrink: 0 }}>
                      {isUnderWarranty ? (
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 12,
                            background: 'color-mix(in srgb, var(--good, #10b981) 14%, var(--panel, #ffffff))',
                            color: 'var(--good, #10b981)',
                            border: '1px solid color-mix(in srgb, var(--good, #10b981) 32%, transparent)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                          }}
                        >
                          🛡️ War
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 500,
                            padding: '2px 8px',
                            borderRadius: 12,
                            background: 'color-mix(in srgb, var(--muted, #64748b) 12%, var(--panel, #ffffff))',
                            color: 'var(--muted, #64748b)',
                            border: '1px solid color-mix(in srgb, var(--muted, #64748b) 25%, transparent)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                          }}
                        >
                          ⚪ Non
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Unit Model & SN */}
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginTop: 2 }}>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text)', display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{u.model || '-'}</span>
                      </div>
                      <div style={{ fontSize: 11, fontFamily: 'var(--mono, monospace)', color: 'var(--muted)', marginTop: 1, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span>SN: <strong style={{ color: 'var(--text)' }}>{u.serial || '-'}</strong></span>
                        {u.serial && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              copyText(u.serial, `SN ${u.serial} disalin ke clipboard`)
                            }}
                            title="Salin Serial Number"
                            style={{
                              border: 'none',
                              background: 'color-mix(in srgb, var(--accent, #2563eb) 12%, transparent)',
                              color: 'var(--accent, #2563eb)',
                              borderRadius: 4,
                              padding: '1px 6px',
                              fontSize: 10,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 2,
                              fontWeight: 600,
                              lineHeight: 1.4,
                            }}
                          >
                            📋 Salin
                          </button>
                        )}
                      </div>
                    </div>
                    {u.deliveryDate && (
                      <div style={{ textAlign: 'right', fontSize: 10.5, color: 'var(--muted)' }}>
                        Deliv: {fmt(u.deliveryDate)}
                      </div>
                    )}
                  </div>

                  {/* Service Timeline Badges (FGC, PS1, PS2, PS3) */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, 1fr)',
                      gap: 4,
                      background: 'var(--panel-2)',
                      padding: '6px 8px',
                      borderRadius: 6,
                      fontSize: 11,
                      marginTop: 2,
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                      <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--muted)' }}>FGC</span>
                      {renderServiceCell(item.fgcPlan)}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                      <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--muted)' }}>PS1</span>
                      {renderServiceCell(item.ps1Plan)}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                      <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--muted)' }}>PS2</span>
                      {renderServiceCell(item.ps2Plan)}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                      <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--muted)' }}>PS3</span>
                      {renderServiceCell(item.ps3Plan)}
                    </div>
                  </div>

                  {/* Location & Quick Actions */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4, paddingTop: 4, borderTop: '1px dashed var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--muted)', minWidth: 0, flex: 1 }}>
                      <span>📍</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.location}>
                        {item.location || 'Lokasi belum diatur'}
                      </span>
                      {gmapsUrl && (
                        <a
                          href={gmapsUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            fontSize: 10,
                            padding: '1px 5px',
                            background: 'rgba(59, 130, 246, 0.1)',
                            color: 'var(--accent)',
                            borderRadius: 4,
                            textDecoration: 'none',
                            fontWeight: 600,
                            flexShrink: 0,
                          }}
                          title="Buka rute di Google Maps"
                        >
                          🗺️ Maps
                        </a>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => handleOpenUnitDetail(u)}
                        style={{ padding: '3px 8px', fontSize: 11 }}
                      >
                        🔍 Detail
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          className="btn small ghost"
                          onClick={() => handleStartEdit(u)}
                          style={{ padding: '3px 7px', fontSize: 11 }}
                        >
                          ✏️
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      ) : (
        <div
          className="table-wrap"
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          background: 'var(--panel)',
          borderRadius: 8,
          border: '1px solid var(--border)',
          overflowX: 'auto',
          overflowY: 'auto',
          boxShadow: 'var(--shadow-sm, 0 1px 2px rgba(0,0,0,0.05))',
        }}
      >
        <table
          className="table"
          style={{
            width: 'max-content',
            minWidth: '100%',
            fontSize: 12,
            borderCollapse: 'collapse',
            whiteSpace: 'nowrap',
          }}
        >
          <thead style={{ position: 'sticky', top: 0, zIndex: 3 }}>
            <tr>
              {/* Checkbox Header */}
              <th
                style={{
                  width: 38,
                  textAlign: 'center',
                  padding: '8px 8px',
                  background: 'color-mix(in srgb, var(--accent, #2563eb) 14%, var(--panel))',
                  borderBottom: '2px solid color-mix(in srgb, var(--accent, #2563eb) 35%, var(--border))',
                }}
              >
                <input
                  type="checkbox"
                  checked={isAllVisibleSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = !isAllVisibleSelected && isSomeVisibleSelected
                  }}
                  onChange={toggleSelectAllVisible}
                  style={{
                    cursor: 'pointer',
                    width: 16,
                    height: 16,
                    verticalAlign: 'middle',
                    accentColor: 'var(--accent, #2563eb)',
                  }}
                  title={
                    isAllVisibleSelected
                      ? 'Batal pilih semua unit di halaman ini'
                      : 'Pilih semua unit di halaman ini'
                  }
                />
              </th>
              {renderSortTh('no', '#', 'center')}
              {renderSortTh('customer', 'Customer')}
              {renderSortTh('model', 'Model')}
              {renderSortTh('serial', 'SN')}
              {renderSortTh('deliveryDate', 'Tanggal Delivery', 'center')}
              {renderSortTh('startWarranty', 'Start Warranty', 'center')}
              {renderSortTh('endWarranty', 'End Warranty', 'center')}
              {renderSortTh('status', 'Status Garansi', 'center')}
              {renderSortTh('fgc', 'FGC', 'center')}
              {renderSortTh('ps1', 'PS1', 'center')}
              {renderSortTh('ps2', 'PS2', 'center')}
              {renderSortTh('ps3', 'PS3', 'center')}
              {renderSortTh('location', 'Lokasi')}
              <th
                style={{
                  textAlign: 'center',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  padding: '8px 12px',
                  background: 'color-mix(in srgb, var(--accent, #2563eb) 14%, var(--panel))',
                  color: 'var(--text)',
                  borderBottom: '2px solid color-mix(in srgb, var(--accent, #2563eb) 35%, var(--border))',
                }}
              >
                Aksi
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleUnits.length === 0 ? (
              <tr>
                <td colSpan={15} style={{ textAlign: 'center', padding: '36px 12px', color: 'var(--muted)' }}>
                  Tidak ada data unit yang sesuai dengan pencarian.
                </td>
              </tr>
            ) : (
              visibleUnits.map((item, idx) => {
                const u = item.unit
                const isWarrantyExpired = item.endWarranty && item.endWarranty < today
                const rowNo = pageSize === 0 ? idx + 1 : (page - 1) * pageSize + idx + 1
                const isSelected = selectedUnitIds.has(u.id)

                return (
                  <tr
                    key={u.id}
                    onClick={() => handleOpenUnitDetail(u)}
                    style={{
                      cursor: 'pointer',
                      transition: 'background 0.12s ease',
                      borderBottom: '1px solid var(--border)',
                      background: isSelected
                        ? 'var(--accent-soft, rgba(37, 99, 235, 0.09))'
                        : undefined,
                    }}
                    className="hover-row"
                    title="Klik baris untuk membuka Detail Data Unit"
                  >
                    {/* Checkbox Row */}
                    <td
                      style={{ textAlign: 'center', padding: '7px 8px' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => toggleSelectOne(u.id, e)}
                        style={{
                          cursor: 'pointer',
                          width: 16,
                          height: 16,
                          verticalAlign: 'middle',
                          accentColor: 'var(--accent, #2563eb)',
                        }}
                        title={isSelected ? 'Batal pilih unit ini' : 'Pilih unit ini'}
                      />
                    </td>

                    {/* # No */}
                    <td style={{ textAlign: 'center', color: 'var(--muted)', whiteSpace: 'nowrap', padding: '7px 10px' }}>
                      {rowNo}
                    </td>

                    {/* Customer */}
                    <td style={{ whiteSpace: 'nowrap', padding: '7px 12px' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                        {item.custCode && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 11,
                              fontWeight: 800,
                              fontFamily: 'var(--mono, monospace)',
                              padding: '2px 7px',
                              borderRadius: 4,
                              background: item.custTheme.bgLight,
                              color: item.custTheme.accent,
                              border: `1.5px solid ${item.custTheme.borderLight}`,
                              lineHeight: 1.2,
                              flexShrink: 0,
                              letterSpacing: '0.5px',
                              boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                            }}
                            title={`Customer: ${item.custName}`}
                          >
                            {item.custCode}
                          </span>
                        )}
                        <span style={{ color: 'var(--text)' }}>{item.custName || '-'}</span>
                      </div>
                    </td>

                    {/* Model */}
                    <td style={{ color: 'var(--text)', whiteSpace: 'nowrap', padding: '7px 12px' }}>
                                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                            <span>{u.model || '-'}</span>
                                          </div>
                                        </td>

                    {/* SN */}
                    <td
                      style={{
                        fontFamily: 'var(--mono, monospace)',
                        color: 'var(--text)',
                        whiteSpace: 'nowrap',
                        padding: '7px 12px',
                      }}
                    >
                      {u.serial || '-'}
                    </td>

                    {/* Tanggal Delivery */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '7px 12px' }}>
                      {u.deliveryDate ? fmt(u.deliveryDate) : '-'}
                    </td>

                    {/* Start Warranty */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '7px 12px' }}>
                      {item.startWarranty ? fmt(item.startWarranty) : '-'}
                    </td>

                    {/* End Warranty */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '7px 12px' }}>
                      {item.endWarranty ? fmt(item.endWarranty) : '-'}
                    </td>

                    {/* Status Garansi (Warranty / Tidak Warranty) */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '7px 10px' }}>
                      {(() => {
                        const isUnderWarranty = Boolean(item.endWarranty && item.endWarranty >= today)
                        return isUnderWarranty ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 11,
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: 12,
                              background: 'color-mix(in srgb, var(--good, #10b981) 14%, var(--panel, #ffffff))',
                              color: 'var(--good, #10b981)',
                              border: '1px solid color-mix(in srgb, var(--good, #10b981) 32%, transparent)',
                              lineHeight: 1.2,
                            }}
                            title={item.endWarranty ? `Masa garansi aktif sampai ${fmt(item.endWarranty)}` : 'Garansi Aktif'}
                          >
                            <span>🛡️</span>
                            <span>Warranty</span>
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 11,
                              fontWeight: 500,
                              padding: '2px 8px',
                              borderRadius: 12,
                              background: 'color-mix(in srgb, var(--muted, #64748b) 12%, var(--panel, #ffffff))',
                              color: 'var(--muted, #64748b)',
                              border: '1px solid color-mix(in srgb, var(--muted, #64748b) 25%, transparent)',
                              lineHeight: 1.2,
                            }}
                            title={
                              item.endWarranty
                                ? `Garansi telah berakhir pada ${fmt(item.endWarranty)} (Tidak Warranty)`
                                : 'Tidak ada data garansi'
                            }
                          >
                            <span>⚪</span>
                            <span>Tidak Warranty</span>
                          </span>
                        )
                      })()}
                    </td>

                    {/* FGC */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '7px 10px' }}>
                      {renderServiceCell(item.fgcPlan)}
                    </td>

                    {/* PS1 */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '7px 10px' }}>
                      {renderServiceCell(item.ps1Plan)}
                    </td>

                    {/* PS2 */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '7px 10px' }}>
                      {renderServiceCell(item.ps2Plan)}
                    </td>

                    {/* PS3 */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '7px 10px' }}>
                      {renderServiceCell(item.ps3Plan)}
                    </td>

                    {/* Lokasi (Site Aktual Unit - Bebas Alamat HO Jakarta) */}
                    <td style={{ whiteSpace: 'nowrap', padding: '7px 14px' }}>
                      <span>{item.location || '-'}</span>
                    </td>

                    {/* Aksi */}
                    <td
                      style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '7px 10px' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => handleOpenUnitDetail(u)}
                        style={{ padding: '2px 8px', marginRight: 4 }}
                        title="Lihat detail lengkap unit"
                      >
                        🔍 Detail
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          className="btn small ghost"
                          onClick={() => handleStartEdit(u)}
                          style={{ padding: '2px 6px' }}
                          title="Edit unit"
                        >
                          ✏️
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      )}

      {/* Pagination Footer Toolbar */}
      {processedUnits.length > 0 && (
        <div
          style={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            marginTop: 8,
            padding: '6px 12px',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            fontSize: 12,
          }}
        >
          {/* Info range */}
          <div style={{ color: 'var(--muted)' }}>
            Menampilkan{' '}
            <strong>
              {pageSize === 0 ? 1 : (page - 1) * pageSize + 1} -{' '}
              {pageSize === 0 ? processedUnits.length : Math.min(page * pageSize, processedUnits.length)}
            </strong>{' '}
            dari <strong>{processedUnits.length}</strong> Unit
          </div>

          {/* Navigation buttons */}
          {pageSize > 0 && totalPages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="btn small ghost"
                disabled={page <= 1}
                onClick={() => setPage(1)}
                style={{ padding: '2px 8px' }}
                title="Halaman pertama"
              >
                « Awal
              </button>
              <button
                type="button"
                className="btn small ghost"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{ padding: '2px 8px' }}
                title="Halaman sebelumnya"
              >
                ‹ Prev
              </button>

              <span style={{ margin: '0 6px', color: 'var(--text)' }}>
                Halaman <strong>{page}</strong> dari <strong>{totalPages}</strong>
              </span>

              <button
                type="button"
                className="btn small ghost"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={{ padding: '2px 8px' }}
                title="Halaman berikutnya"
              >
                Next ›
              </button>
              <button
                type="button"
                className="btn small ghost"
                disabled={page >= totalPages}
                onClick={() => setPage(totalPages)}
                style={{ padding: '2px 8px' }}
                title="Halaman terakhir"
              >
                Akhir »
              </button>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: DATA DETAIL UNIT LENGKAP                                         */}
      {/* ========================================================================= */}
      {selectedUnit && selectedUnitDetails && (
        <Modal
          title={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingRight: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 20 }}>🚜</span>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 16, fontWeight: 600 }}>{selectedUnit.model}</span>
                    <span
                      style={{
                        fontSize: 12,
                        fontFamily: 'var(--mono, monospace)',
                        padding: '2px 8px',
                        borderRadius: 4,
                        background: 'var(--panel-2)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      SN: {selectedUnit.serial}
                    </span>
                    <button
                      type="button"
                      className="btn ghost small"
                      style={{ padding: '1px 6px', fontSize: 11 }}
                      onClick={() => copyText(selectedUnit.serial, 'Serial number disalin ke clipboard')}
                      title="Salin Serial Number"
                    >
                      📋 Salin SN
                    </button>
                    {/* Status Garansi Badge */}
                    {(() => {
                      const isUnderWarranty = Boolean(selectedUnitDetails.endWarranty && selectedUnitDetails.endWarranty >= today)
                      return isUnderWarranty ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: 12,
                            background: 'color-mix(in srgb, var(--good, #10b981) 14%, var(--panel, #ffffff))',
                            color: 'var(--good, #10b981)',
                            border: '1px solid color-mix(in srgb, var(--good, #10b981) 32%, transparent)',
                            lineHeight: 1.2,
                          }}
                          title={selectedUnitDetails.endWarranty ? `Masa garansi aktif sampai ${fmt(selectedUnitDetails.endWarranty)}` : 'Garansi Aktif'}
                        >
                          <span>🛡️</span>
                          <span>Warranty</span>
                        </span>
                      ) : (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            fontWeight: 500,
                            padding: '2px 8px',
                            borderRadius: 12,
                            background: 'color-mix(in srgb, var(--muted, #64748b) 12%, var(--panel, #ffffff))',
                            color: 'var(--muted, #64748b)',
                            border: '1px solid color-mix(in srgb, var(--muted, #64748b) 25%, transparent)',
                            lineHeight: 1.2,
                          }}
                        >
                          <span>⚪</span>
                          <span>Tidak Warranty</span>
                        </span>
                      )
                    })()}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                    {selectedUnitDetails.cust && (() => {
                      const code = getCustomerCode(selectedUnitDetails.cust.name, selectedUnitDetails.cust.code)
                      const theme = getCustomerTheme(selectedUnitDetails.cust.name)
                      return (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 11,
                            fontWeight: 800,
                            fontFamily: 'var(--mono, monospace)',
                            padding: '2px 7px',
                            borderRadius: 4,
                            background: theme.bgLight,
                            color: theme.accent,
                            border: `1.5px solid ${theme.borderLight}`,
                            lineHeight: 1.2,
                            letterSpacing: '0.5px',
                            boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                          }}
                        >
                          {code}
                        </span>
                      )
                    })()}
                    <span style={{ color: 'var(--text)', fontWeight: 600 }}>{selectedUnitDetails.cust?.name || 'Customer tidak terhubung'}</span>
                  </div>
                </div>
              </div>
              {/* Header Right Action Button */}
              {canEdit && (
                <div>
                  {isEditingInModal ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => setIsEditingInModal(false)}
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        className="btn primary small"
                        onClick={handleSaveInModal}
                      >
                        💾 Simpan
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn small primary"
                      onClick={() => handleStartEditInModal(selectedUnit)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      title="Edit data unit ini langsung di sini"
                    >
                      <span>✏️</span> Edit Data Unit
                    </button>
                  )}
                </div>
              )}
            </div>
          }
          width={880}
          onClose={() => setSelectedUnit(null)}
          footer={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                {!isEditingInModal && (
                  <>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => {
                        const isUnderWarranty = Boolean(selectedUnitDetails.endWarranty && selectedUnitDetails.endWarranty >= today)
                        const info = `*DATA DETAIL UNIT - SERVICE OPS*\nModel: ${selectedUnit.model}\nSerial Number: ${selectedUnit.serial}\nStatus Garansi: ${isUnderWarranty ? 'Warranty' : 'Tidak Warranty'}\nCustomer: ${selectedUnitDetails.cust?.name || '-'}\nDelivery Date: ${selectedUnit.deliveryDate ? fmt(selectedUnit.deliveryDate) : '-'}\nStart Warranty: ${selectedUnitDetails.startWarranty ? fmt(selectedUnitDetails.startWarranty) : '-'}\nEnd Warranty: ${selectedUnitDetails.endWarranty ? fmt(selectedUnitDetails.endWarranty) : '-'}\nCurrent HM: ${selectedUnit.hm || 0} HM\nLokasi Site: ${selectedUnitDetails.siteLocation}\nTotal Service Plan: ${selectedUnitDetails.plans.length} plan`
                        copyText(info, 'Ringkasan info unit disalin ke clipboard')
                      }}
                    >
                      📋 Salin Ringkasan Unit
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => handleDeleteUnit(selectedUnit)}
                        style={{ color: 'var(--danger, #ef4444)' }}
                      >
                        🗑️ Hapus Unit
                      </button>
                    )}
                  </>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {isEditingInModal ? (
                  <>
                    <button type="button" className="btn ghost small" onClick={() => setIsEditingInModal(false)}>
                      Batal
                    </button>
                    <button type="button" className="btn primary small" onClick={handleSaveInModal}>
                      💾 Simpan Perubahan
                    </button>
                  </>
                ) : (
                  <>
                    {canEdit && (
                      <button
                        type="button"
                        className="btn primary small"
                        onClick={() => handleStartEditInModal(selectedUnit)}
                      >
                        ✏️ Edit Data Unit
                      </button>
                    )}
                    <button type="button" className="btn ghost small" onClick={() => setSelectedUnit(null)}>
                      Tutup
                    </button>
                  </>
                )}
              </div>
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Mode Edit Form OR View Cards */}
            {isEditingInModal ? (
              <div
                style={{
                  padding: '16px 18px',
                  background: 'var(--panel-2)',
                  border: '1px solid var(--accent, #2563eb)',
                  borderRadius: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    borderBottom: '1px solid var(--border)',
                    paddingBottom: 10,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>✏️ Edit Manual Data Unit</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => setIsEditingInModal(false)}
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      className="btn primary small"
                      onClick={handleSaveInModal}
                    >
                      💾 Simpan Perubahan
                    </button>
                  </div>
                </div>

                {renderCleanUnitEditForm(
                  modalEditForm,
                  (field, val) => setModalEditForm((prev) => ({ ...prev, [field]: val })),
                  selectedUnit.model,
                  selectedUnit.serial,
                  selectedUnit.customerId,
                  selectedUnit,
                )}
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: 12,
                }}
              >
                {/* Card 1: Spesifikasi Unit & Jam Kerja */}
                <div
                  style={{
                    padding: '12px 14px',
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                  }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      marginBottom: 8,
                      color: 'var(--accent, #2563eb)',
                      borderBottom: '1px solid var(--border)',
                      paddingBottom: 4,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span>⚙️ Informasi Mesin &amp; Garansi</span>
                    {canEdit && (
                      <button
                        type="button"
                        className="btn ghost small"
                        style={{ fontSize: 11, padding: '1px 6px', color: 'var(--accent, #2563eb)' }}
                        onClick={() => handleStartEditInModal(selectedUnit)}
                        title="Edit data ini"
                      >
                        ✏️ Edit
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--muted)' }}>Model Unit:</span>
                      <span style={{ color: 'var(--text)', fontWeight: 600 }}>{selectedUnit.model}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--muted)' }}>Serial Number:</span>
                      <span style={{ fontFamily: 'var(--mono, monospace)', fontWeight: 600 }}>{selectedUnit.serial}</span>
                    </div>
                    {selectedUnit.productFamily && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--muted)' }}>Product Family:</span>
                        <span style={{ color: 'var(--text)' }}>{selectedUnit.productFamily}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--muted)' }}>Tanggal Delivery:</span>
                      <span>{selectedUnit.deliveryDate ? fmt(selectedUnit.deliveryDate) : '-'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--muted)' }}>Start Warranty:</span>
                      <span>{selectedUnitDetails.startWarranty ? fmt(selectedUnitDetails.startWarranty) : '-'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--muted)' }}>End Warranty:</span>
                      <span>{selectedUnitDetails.endWarranty ? fmt(selectedUnitDetails.endWarranty) : '-'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--muted)' }}>Status Garansi:</span>
                      {Boolean(selectedUnitDetails.endWarranty && selectedUnitDetails.endWarranty >= today) ? (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '1px 8px',
                            borderRadius: 12,
                            background: 'color-mix(in srgb, var(--good, #10b981) 14%, var(--panel, #ffffff))',
                            color: 'var(--good, #10b981)',
                            border: '1px solid color-mix(in srgb, var(--good, #10b981) 32%, transparent)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          🛡️ Warranty
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 500,
                            padding: '1px 8px',
                            borderRadius: 12,
                            background: 'color-mix(in srgb, var(--muted, #64748b) 12%, var(--panel, #ffffff))',
                            color: 'var(--muted, #64748b)',
                            border: '1px solid color-mix(in srgb, var(--muted, #64748b) 25%, transparent)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          ⚪ Tidak Warranty
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--muted)' }}>Hour Meter (HM):</span>
                      <span>
                        <strong>{selectedUnit.hm ? selectedUnit.hm.toLocaleString('id-ID') : 0} HM</strong>
                        {selectedUnit.hmUpdatedAt && (
                          <span style={{ color: 'var(--muted)', fontSize: 11, marginLeft: 5 }}>
                            ({fmt(selectedUnit.hmUpdatedAt)})
                          </span>
                        )}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--muted)' }}>Basis Servis:</span>
                      <span style={{ fontWeight: 600, color: 'var(--text)' }}>
                        {selectedUnit.serviceBasis === 'dual'
                          ? '⚡ Dual-Trigger (HM/Waktu)'
                          : selectedUnit.serviceBasis === 'hm'
                            ? '⚙️ Hour Meter (HM)'
                            : selectedUnit.serviceBasis === 'time'
                              ? '⏱️ Waktu Kalender'
                              : '🖐️ Manual'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card 2: Informasi Customer & Lokasi */}
                <div
                  style={{
                    padding: '12px 14px',
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                  }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      marginBottom: 8,
                      color: 'var(--accent, #2563eb)',
                      borderBottom: '1px solid var(--border)',
                      paddingBottom: 4,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span>🏢 Informasi Customer &amp; Lokasi Site</span>
                    {canEdit && (
                      <button
                        type="button"
                        className="btn ghost small"
                        style={{ fontSize: 11, padding: '1px 6px', color: 'var(--accent, #2563eb)' }}
                        onClick={() => handleStartEditInModal(selectedUnit)}
                        title="Edit data ini"
                      >
                        ✏️ Edit
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--muted)' }}>Customer:</span>
                      <span style={{ color: 'var(--text)' }}>{selectedUnitDetails.cust?.name || '-'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--muted)' }}>Kode / Alias Customer:</span>
                      {selectedUnitDetails.cust ? (() => {
                        const code = getCustomerCode(selectedUnitDetails.cust.name, selectedUnitDetails.cust.code)
                        const theme = getCustomerTheme(selectedUnitDetails.cust.name)
                        return (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 11,
                              fontWeight: 800,
                              fontFamily: 'var(--mono, monospace)',
                              padding: '2px 8px',
                              borderRadius: 4,
                              background: theme.bgLight,
                              color: theme.accent,
                              border: `1.5px solid ${theme.borderLight}`,
                              lineHeight: 1.2,
                              letterSpacing: '0.5px',
                              boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                            }}
                          >
                            {code}
                          </span>
                        )
                      })() : (
                        <span>-</span>
                      )}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--muted)' }}>Contact PIC:</span>
                      <span>{selectedUnitDetails.cust?.contact || '-'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--muted)' }}>Telepon:</span>
                      <div>
                        {selectedUnitDetails.cust?.phone ? (
                          <a
                            href={`https://wa.me/${selectedUnitDetails.cust.phone.replace(/[^0-9]/g, '')}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{
                              color: 'var(--good, #10b981)',
                              textDecoration: 'none',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                            title="Buka Chat WhatsApp"
                          >
                            <span>💬</span> {selectedUnitDetails.cust.phone}
                          </a>
                        ) : (
                          '-'
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--muted)' }}>Lokasi Site Aktual:</span>
                      <span style={{ textAlign: 'right', maxWidth: 180, color: 'var(--text)' }}>
                        {selectedUnitDetails.siteLocation}
                      </span>
                    </div>
                    {selectedUnit.areaZone && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--muted)' }}>Zona Wilayah:</span>
                        <span style={{ textAlign: 'right', color: 'var(--text)' }}>{selectedUnit.areaZone}</span>
                      </div>
                    )}
                    {selectedUnit.notes && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--muted)' }}>Catatan:</span>
                        <span style={{ fontStyle: 'italic', maxWidth: 180, textAlign: 'right', color: 'var(--text)' }}>
                          {selectedUnit.notes}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Tabs Selector */}
            <div
              style={{
                display: 'flex',
                borderBottom: '1px solid var(--border)',
                gap: 8,
                marginTop: 4,
              }}
            >
              <button
                type="button"
                className={`tab-btn ${detailTab === 'plans' ? 'active' : ''}`}
                onClick={() => setDetailTab('plans')}
                style={{
                  padding: '8px 14px',
                  border: 'none',
                  background: 'none',
                  borderBottom: detailTab === 'plans' ? '2px solid var(--accent, #2563eb)' : '2px solid transparent',
                  color: detailTab === 'plans' ? 'var(--accent, #2563eb)' : 'var(--muted)',
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                🛠️ Rencana Servis ({selectedUnitDetails.plans.length})
              </button>
              <button
                type="button"
                className={`tab-btn ${detailTab === 'executions' ? 'active' : ''}`}
                onClick={() => setDetailTab('executions')}
                style={{
                  padding: '8px 14px',
                  border: 'none',
                  background: 'none',
                  borderBottom: detailTab === 'executions' ? '2px solid var(--accent, #2563eb)' : '2px solid transparent',
                  color: detailTab === 'executions' ? 'var(--accent, #2563eb)' : 'var(--muted)',
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                📋 Riwayat Eksekusi ({selectedUnitDetails.executions.length})
              </button>
              <button
                type="button"
                className={`tab-btn ${detailTab === 'parts' ? 'active' : ''}`}
                onClick={() => setDetailTab('parts')}
                style={{
                  padding: '8px 14px',
                  border: 'none',
                  background: 'none',
                  borderBottom: detailTab === 'parts' ? '2px solid var(--accent, #2563eb)' : '2px solid transparent',
                  color: detailTab === 'parts' ? 'var(--accent, #2563eb)' : 'var(--muted)',
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                📦 Kebutuhan Sparepart ({selectedUnitDetails.parts.length})
              </button>

              {/* Action Button on Tab Bar */}
              {canEdit && detailTab === 'plans' && (
                <button
                  type="button"
                  className="btn primary small"
                  onClick={() => setShowAddPlanModal(true)}
                  style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <span>＋</span> Buat Plan Servis
                </button>
              )}
            </div>

            {/* TAB CONTENT 1: SERVICE PLANS */}
            {detailTab === 'plans' && (
              <div>
                {selectedUnitDetails.plans.length === 0 ? (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: '30px 16px',
                      background: 'var(--panel-2)',
                      borderRadius: 8,
                      border: '1px dashed var(--border)',
                      color: 'var(--muted)',
                    }}
                  >
                    <p style={{ margin: 0 }}>Belum ada Rencana Servis untuk unit ini.</p>
                    {canEdit && (
                      <button
                        type="button"
                        className="btn primary small"
                        onClick={() => setShowAddPlanModal(true)}
                        style={{ marginTop: 8 }}
                      >
                        ＋ Buat Rencana Servis Pertama
                      </button>
                    )}
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table className="table" style={{ width: '100%', fontSize: 12, whiteSpace: 'nowrap' }}>
                      <thead>
                        <tr>
                          <th style={{ width: 40, textAlign: 'center' }}>#</th>
                          <th>Pekerjaan (Job)</th>
                          <th style={{ width: 110 }}>Tgl Rencana</th>
                          <th style={{ width: 90 }}>Basis</th>
                          <th style={{ width: 90, textAlign: 'right' }}>Target HM</th>
                          <th style={{ width: 110, textAlign: 'center' }}>Status</th>
                          <th style={{ width: 130 }}>No. Work Order</th>
                          <th>Catatan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedUnitDetails.plans.map((p, idx) => {
                          const isOver = p.status !== 'done' && p.plannedDate < today
                          return (
                            <tr key={p.id}>
                              <td style={{ textAlign: 'center', color: 'var(--muted)' }}>{idx + 1}</td>
                              <td style={{ color: 'var(--text)' }}>
                                <span
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: 4,
                                    background: 'var(--accent-soft, rgba(37, 99, 235, 0.12))',
                                    color: 'var(--accent, #2563eb)',
                                  }}
                                >
                                  {p.job}
                                </span>
                              </td>
                              <td
                                style={{
                                  color: isOver ? 'var(--danger, #ef4444)' : 'inherit',
                                }}
                              >
                                {fmt(p.plannedDate)}
                                {isOver && <span style={{ marginLeft: 4 }}>⚠️</span>}
                              </td>
                              <td style={{ textTransform: 'capitalize', color: 'var(--muted)' }}>
                                {p.basis === 'time' ? 'Bulan' : p.basis === 'hm' ? 'Jam (HM)' : 'Manual'}
                              </td>
                              <td style={{ textAlign: 'right', fontFamily: 'var(--mono, monospace)' }}>
                                {p.hmInterval ? `${p.hmInterval} HM` : '-'}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <span
                                  style={{
                                    fontSize: 10,
                                    padding: '2px 6px',
                                    borderRadius: 4,
                                    background:
                                      p.status === 'done'
                                        ? 'rgba(34, 197, 94, 0.15)'
                                        : p.status === 'in-progress'
                                        ? 'rgba(245, 158, 11, 0.15)'
                                        : isOver
                                        ? 'rgba(239, 68, 68, 0.15)'
                                        : 'rgba(37, 99, 235, 0.15)',
                                    color:
                                      p.status === 'done'
                                        ? 'var(--good, #10b981)'
                                        : p.status === 'in-progress'
                                        ? 'var(--warn, #f59e0b)'
                                        : isOver
                                        ? 'var(--danger, #ef4444)'
                                        : 'var(--accent, #2563eb)',
                                  }}
                                >
                                  {p.status === 'done'
                                    ? 'DONE'
                                    : p.status === 'in-progress'
                                    ? 'IN PROGRESS'
                                    : isOver
                                    ? 'OVERDUE'
                                    : 'PLANNED'}
                                </span>
                              </td>
                              <td style={{ fontFamily: 'var(--mono, monospace)', fontSize: 11 }}>
                                {p.workOrderNo || '-'}
                              </td>
                              <td style={{ color: 'var(--muted)', fontSize: 11 }}>{p.notes || '-'}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB CONTENT 2: SERVICE EXECUTIONS */}
            {detailTab === 'executions' && (
              <div>
                {selectedUnitDetails.executions.length === 0 ? (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: '30px 16px',
                      background: 'var(--panel-2)',
                      borderRadius: 8,
                      border: '1px dashed var(--border)',
                      color: 'var(--muted)',
                    }}
                  >
                    Belum ada riwayat eksekusi tracking servis untuk unit ini.
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table className="table" style={{ width: '100%', fontSize: 12, whiteSpace: 'nowrap' }}>
                      <thead>
                        <tr>
                          <th style={{ width: 40, textAlign: 'center' }}>#</th>
                          <th style={{ width: 120 }}>Tahapan (Stage)</th>
                          <th style={{ width: 110 }}>Tgl Mulai</th>
                          <th style={{ width: 110 }}>Tgl Selesai</th>
                          <th style={{ width: 100, textAlign: 'right' }}>Durasi (Jam)</th>
                          <th>Catatan / Hambatan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedUnitDetails.executions.map((e, idx) => (
                          <tr key={e.id}>
                            <td style={{ textAlign: 'center', color: 'var(--muted)' }}>{idx + 1}</td>
                            <td style={{ textTransform: 'capitalize' }}>{e.stage}</td>
                            <td>{e.actualStartDate ? fmt(e.actualStartDate) : '-'}</td>
                            <td>{e.actualEndDate ? fmt(e.actualEndDate) : '-'}</td>
                            <td style={{ textAlign: 'right', fontFamily: 'var(--mono, monospace)' }}>
                              {e.actualDurationHours ? `${e.actualDurationHours} jam` : '-'}
                            </td>
                            <td style={{ color: 'var(--muted)', fontSize: 11 }}>{e.notes || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB CONTENT 3: PARTS REQUIRED */}
            {detailTab === 'parts' && (
              <div>
                {selectedUnitDetails.parts.length === 0 ? (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: '30px 16px',
                      background: 'var(--panel-2)',
                      borderRadius: 8,
                      border: '1px dashed var(--border)',
                      color: 'var(--muted)',
                    }}
                  >
                    Tidak ada kebutuhan sparepart yang terdata untuk servis unit ini.
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table className="table" style={{ width: '100%', fontSize: 12, whiteSpace: 'nowrap' }}>
                      <thead>
                        <tr>
                          <th style={{ width: 40, textAlign: 'center' }}>#</th>
                          <th style={{ width: 140 }}>Kode Material</th>
                          <th>Deskripsi Part</th>
                          <th style={{ width: 80, textAlign: 'right' }}>Qty</th>
                          <th style={{ width: 80 }}>Satuan</th>
                          <th style={{ width: 140 }}>Dukungan</th>
                          <th style={{ width: 100, textAlign: 'center' }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedUnitDetails.parts.map((p, idx) => (
                          <tr key={p.id}>
                            <td style={{ textAlign: 'center', color: 'var(--muted)' }}>{idx + 1}</td>
                            <td style={{ fontFamily: 'var(--mono, monospace)' }}>
                              {p.material}
                            </td>
                            <td>{p.description}</td>
                            <td style={{ textAlign: 'right' }}>{p.qty}</td>
                            <td>{p.uom || 'PC'}</td>
                            <td style={{ color: 'var(--muted)', fontSize: 11 }}>{p.support || '-'}</td>
                            <td style={{ textAlign: 'center' }}>
                              <span
                                style={{
                                  fontSize: 10,
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  background:
                                    p.status === 'received'
                                      ? 'rgba(34, 197, 94, 0.12)'
                                      : p.status === 'ordered'
                                      ? 'rgba(37, 99, 235, 0.12)'
                                      : 'rgba(245, 158, 11, 0.12)',
                                  color:
                                    p.status === 'received'
                                      ? 'var(--good, #10b981)'
                                      : p.status === 'ordered'
                                      ? 'var(--accent, #2563eb)'
                                      : 'var(--warn, #f59e0b)',
                                }}
                              >
                                {p.status ? p.status.toUpperCase() : 'PENDING'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2A: EDIT DATA UNIT (MANUAL EDIT - CLEAN & SIMPLE)                     */}
      {/* ========================================================================= */}
      {editingUnit && editingUnit !== 'new' && (
        <Modal
          title={`✏️ Edit Unit ${unitForm.model} (${unitForm.serial})`}
          width={640}
          onClose={() => setEditingUnit(null)}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn ghost small" onClick={() => setEditingUnit(null)}>
                Batal
              </button>
              <button type="button" className="btn primary small" onClick={handleSaveUnit}>
                💾 Simpan Perubahan
              </button>
            </div>
          }
        >
          {renderCleanUnitEditForm(
            unitForm,
            (field, val) => setUnitForm((prev) => ({ ...prev, [field]: val })),
            unitForm.model,
            unitForm.serial,
            unitForm.customerId,
            typeof editingUnit === 'object' && editingUnit !== null ? editingUnit : undefined,
          )}
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2B: TAMBAH UNIT BARU                                                */}
      {/* ========================================================================= */}
      {editingUnit === 'new' && (
        <Modal
          title="＋ Tambah Unit Baru"
          width={620}
          onClose={() => setEditingUnit(null)}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn ghost small" onClick={() => setEditingUnit(null)}>
                Batal
              </button>
              <button type="button" className="btn primary small" onClick={handleSaveUnit}>
                💾 Simpan Data Unit
              </button>
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                Customer Pemilik Unit *
              </label>
                            <div style={{ position: 'relative' }}>
                <input
                  type="text"
                  className="input small"
                  style={{ width: '100%' }}
                  placeholder="Ketik nama customer"
                  value={customerSearchText}
                  onChange={(e) => {
                    const txt = e.target.value
                    setCustomerSearchText(txt)
                    const match = db.customers.find((c) =>
                      c.name.toLowerCase().includes(txt.toLowerCase()) ||
                      getCustomerCode(c.name, c.code).toLowerCase().includes(txt.toLowerCase())
                    )
                    setUnitForm((prev) => ({ ...prev, customerId: match ? match.id : "" }))
                  }}
                  onFocus={() => setCustomerSuggestOpen(true)}
                  onBlur={() => setTimeout(() => setCustomerSuggestOpen(false), 200)}
                />
                {customerSuggestOpen && customerSearchText && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      maxHeight: 200,
                      overflowY: 'auto',
                      background: 'var(--card, #fff)',
                      border: '1px solid var(--border, #ddd)',
                      borderRadius: 6,
                      zIndex: 100,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
                    }}
                  >
                    {db.customers
                      .filter(
                        (c) =>
                          c.name.toLowerCase().includes(customerSearchText.toLowerCase()) ||
                          getCustomerCode(c.name, c.code).toLowerCase().includes(customerSearchText.toLowerCase()),
                      )
                      .slice(0, 15)
                      .map((c) => (
                        <div
                          key={c.id}
                          style={{
                            padding: '6px 10px',
                            cursor: 'pointer',
                            fontSize: 13,
                            background: unitForm.customerId === c.id ? 'var(--accent-bg, #eef2ff)' : 'transparent',
                          }}
                          onMouseDown={() => {
                            setCustomerSearchText(c.name)
                            setUnitForm((prev) => ({ ...prev, customerId: c.id }))
                          }}
                        >
                          {c.name} <span style={{ color: 'var(--muted, #888)', fontSize: 11 }}>({getCustomerCode(c.name, c.code)})</span>
                        </div>
                      ))}
                    {db.customers.filter(
                      (c) =>
                        c.name.toLowerCase().includes(customerSearchText.toLowerCase()) ||
                        getCustomerCode(c.name, c.code).toLowerCase().includes(customerSearchText.toLowerCase()),
                    ).length === 0 && (
                      <div style={{ padding: '6px 10px', color: 'var(--muted, #888)', fontSize: 12 }}>Customer tidak ditemukan</div>
                    )}
                  </div>
                )}
              </div>
              {unitForm.customerId && (
                <div style={{ fontSize: 11, color: 'var(--accent, #2563eb)', marginTop: 4 }}>
                  {(db.customers.find((c) => c.id === unitForm.customerId)?.name || '') + ' (' + (db.customers.find((c) => c.id === unitForm.customerId)?.code || '') + ')'}
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Model Unit *
                </label>
                <input
                  type="text"
                  className="input small"
                  style={{ width: '100%' }}
                  placeholder="e.g. M8540, L4018, U50"
                  value={unitForm.model}
                  list="model-suggestions"
                  onChange={(e) => setUnitForm({ ...unitForm, model: e.target.value })}
                />
                <datalist id="model-suggestions">
                  {modelSuggestions.map((m) => (<option key={m} value={m} />))}
                </datalist>
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Serial Number (SN) *
                </label>
                <input
                  type="text"
                  className="input small"
                  style={{ width: '100%', fontFamily: 'var(--mono, monospace)' }}
                  placeholder="e.g. 52189, M8540-1092"
                  value={unitForm.serial}
                  list="serial-suggestions"
                  onChange={(e) => setUnitForm({ ...unitForm, serial: e.target.value })}
                />
                <datalist id="serial-suggestions">
                  {serialSuggestions.map((s) => (<option key={s} value={s} />))}
                </datalist>
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Product Family
                </label>
                <input
                  type="text"
                  className="input small"
                  style={{ width: '100%' }}
                  placeholder="e.g. TRAKTOR, EXCAVATOR"
                  value={unitForm.productFamily}
                  list="pf-suggestions"
                  onChange={(e) => setUnitForm({ ...unitForm, productFamily: e.target.value })}
                />
                <datalist id="pf-suggestions">
                  {productFamilySuggestions.map((p) => (<option key={p} value={p} />))}
                </datalist>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Hour Meter (HM Aktual)
                </label>
                <input
                  type="number"
                  className="input small"
                  style={{ width: '100%' }}
                  placeholder="0"
                  value={unitForm.hm}
                  onChange={(e) => setUnitForm({ ...unitForm, hm: Number(e.target.value) || 0 })}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Tanggal Update HM
                </label>
                <input
                  type="date"
                  className="input small"
                  style={{ width: '100%' }}
                  value={unitForm.hmUpdatedAt}
                  onChange={(e) => setUnitForm({ ...unitForm, hmUpdatedAt: e.target.value })}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label style={{ fontSize: 12, fontWeight: 600 }}>Delivery</label>
                  {getEquipmentDeliveryDate(unitForm.serial) && (
                    <button
                      type="button"
                      className="btn ghost small"
                      style={{ fontSize: 10, padding: '1px 5px', color: 'var(--accent, #2563eb)' }}
                      onClick={() => {
                        const d = getEquipmentDeliveryDate(unitForm.serial)
                        if (d) setUnitForm({ ...unitForm, deliveryDate: d })
                      }}
                      title="Isi otomatis dari data Excel SAP Delivery"
                    >
                      🔄 SAP
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  className="input small"
                  style={{ width: '100%' }}
                  value={unitForm.deliveryDate}
                  onChange={(e) => setUnitForm({ ...unitForm, deliveryDate: e.target.value })}
                />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label style={{ fontSize: 12, fontWeight: 600 }}>Start Warranty</label>
                  {getEquipmentWarrantyStart(unitForm.serial) && (
                    <button
                      type="button"
                      className="btn ghost small"
                      style={{ fontSize: 10, padding: '1px 5px', color: 'var(--accent, #2563eb)' }}
                      onClick={() => {
                        const ws = getEquipmentWarrantyStart(unitForm.serial)
                        if (ws) setUnitForm({ ...unitForm, warrantyStartDate: ws })
                      }}
                      title="Isi otomatis dari data Excel SAP Warranty Start"
                    >
                      🔄 SAP
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  className="input small"
                  style={{ width: '100%' }}
                  value={unitForm.warrantyStartDate}
                  onChange={(e) => setUnitForm({ ...unitForm, warrantyStartDate: e.target.value })}
                />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label style={{ fontSize: 12, fontWeight: 600 }}>End Warranty</label>
                  {getEquipmentWarrantyEnd(unitForm.serial) && (
                    <button
                      type="button"
                      className="btn ghost small"
                      style={{ fontSize: 10, padding: '1px 5px', color: 'var(--accent, #2563eb)' }}
                      onClick={() => {
                        const we = getEquipmentWarrantyEnd(unitForm.serial)
                        if (we) setUnitForm({ ...unitForm, warrantyEndDate: we })
                      }}
                      title="Isi otomatis dari data Excel SAP Warranty"
                    >
                      🔄 SAP
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  className="input small"
                  style={{ width: '100%' }}
                  value={unitForm.warrantyEndDate}
                  onChange={(e) => setUnitForm({ ...unitForm, warrantyEndDate: e.target.value })}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                                Lokasi Site Operasional
                              </label>
                              <SmartLocationPicker
                                value={unitForm.location}
                                onChange={(val) => setUnitForm((prev) => ({ ...prev, location: val }))}
                                customerLocation={undefined}
                                geoSiteLocation={undefined}
                                allSuggestions={locationSuggestions}
                                placeholder="Pilih atau ketik site operasional..."
                              />
                            </div>
                            <div>
                              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                                Zona Wilayah / Cluster Rute
                </label>
                <input
                  type="text"
                  className="input small"
                  style={{ width: '100%' }}
                  placeholder="e.g. Zona Muara Enim, Zona Palembang"
                  value={unitForm.areaZone}
                  list="zone-suggestions"
                  onChange={(e) => setUnitForm({ ...unitForm, areaZone: e.target.value })}
                />
                <datalist id="zone-suggestions">
                  {areaZoneSuggestions.map((z) => (<option key={z} value={z} />))}
                </datalist>
              </div>
            </div>

            <div>
              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                Catatan Tambahan Unit
              </label>
              <textarea
                className="input small"
                style={{ width: '100%', minHeight: 54, fontFamily: 'inherit' }}
                placeholder="Catatan kondisi unit, histori khusus, dsb."
                value={unitForm.notes}
                onChange={(e) => setUnitForm({ ...unitForm, notes: e.target.value })}
              />
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: TAMBAH PLAN SERVIS DARI DETAIL UNIT                              */}
      {/* ========================================================================= */}
      {showAddPlanModal && selectedUnit && (
        <Modal
          title={`＋ Buat Plan Servis untuk ${selectedUnit.model} (${selectedUnit.serial})`}
          width={480}
          onClose={() => setShowAddPlanModal(false)}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn ghost small" onClick={() => setShowAddPlanModal(false)}>
                Batal
              </button>
              <button
                type="button"
                className="btn primary small"
                onClick={handleCreatePlanForUnit}
              >
                Simpan Plan Servis
              </button>
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 500, display: 'block', marginBottom: 4 }}>
                  Jenis Pekerjaan (Job) *
                </label>
                <input
                  type="text"
                  className="input small"
                  style={{ width: '100%' }}
                  placeholder="FGC, PS1, PS2, PS3..."
                  value={newPlanJob}
                  onChange={(e) => setNewPlanJob(e.target.value)}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 500, display: 'block', marginBottom: 4 }}>
                  Basis Perhitungan
                </label>
                <select
                  className="select small"
                  style={{ width: '100%' }}
                  value={newPlanBasis}
                  onChange={(e) => setNewPlanBasis(e.target.value as any)}
                >
                  <option value="time">Berdasarkan Waktu / Bulan</option>
                  <option value="hm">Berdasarkan Jam Kerja (HM)</option>
                  <option value="manual">Manual / Kesepakatan</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 500, display: 'block', marginBottom: 4 }}>
                  Tanggal Rencana Servis *
                </label>
                <input
                  type="date"
                  className="input small"
                  style={{ width: '100%' }}
                  value={newPlanDate}
                  onChange={(e) => setNewPlanDate(e.target.value)}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 500, display: 'block', marginBottom: 4 }}>
                  Target Hour Meter (HM)
                </label>
                <input
                  type="number"
                  className="input small"
                  style={{ width: '100%' }}
                  value={newPlanHmTarget}
                  onChange={(e) => setNewPlanHmTarget(Number(e.target.value) || 0)}
                />
              </div>
            </div>

            <div>
              <label style={{ fontSize: 12, fontWeight: 500, display: 'block', marginBottom: 4 }}>
                Nomor Notifikasi / Work Order (WO)
              </label>
              <input
                type="text"
                className="input small"
                style={{ width: '100%', fontFamily: 'var(--mono, monospace)' }}
                placeholder="misal: 400123456"
                value={newPlanWo}
                onChange={(e) => setNewPlanWo(e.target.value)}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, fontWeight: 500, display: 'block', marginBottom: 4 }}>
                Catatan Rencana Servis
              </label>
              <textarea
                className="input small"
                style={{ width: '100%', minHeight: 60 }}
                placeholder="Catatan tambahan untuk tim mekanik..."
                value={newPlanNotes}
                onChange={(e) => setNewPlanNotes(e.target.value)}
              />
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* FLOATING BULK ACTION BAR (Muncul saat ada unit yang dicentang)             */}
      {/* ========================================================================= */}
      {selectedUnitIds.size > 0 && (
        <div
          style={{
            position: 'fixed',
            bottom: isMobile ? 68 : 24,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 99,
            display: 'flex',
            alignItems: 'center',
            gap: isMobile ? 8 : 12,
            padding: isMobile ? '8px 12px' : '10px 18px',
            background: 'color-mix(in srgb, var(--panel) 94%, black)',
            border: '1px solid var(--border)',
            borderRadius: 30,
            boxShadow: '0 8px 32px rgba(0,0,0,0.25)',
            backdropFilter: 'blur(8px)',
            maxWidth: 'calc(100vw - 24px)',
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: isMobile ? 12 : 13 }}>
            <span style={{ fontWeight: 700, color: 'var(--text)' }}>
              📌 <strong>{selectedUnitIds.size}</strong> unit dipilih
            </span>
          </div>

          {selectedUnitIds.size < processedUnits.length && (
            <button
              type="button"
              className="btn ghost small"
              onClick={selectAllFiltered}
              style={{ padding: '3px 9px', fontSize: 11.5, borderRadius: 16 }}
              title={`Pilih semua ${processedUnits.length} unit yang ada pada hasil filter`}
            >
              Pilih Semua ({processedUnits.length})
            </button>
          )}

          {canEdit && (
            <>
              <button
                type="button"
                className="btn primary small"
                onClick={handleOpenBulkEdit}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  borderRadius: 20,
                  padding: isMobile ? '4px 10px' : '5px 14px',
                  fontSize: isMobile ? 12 : 12.5,
                }}
              >
                <span>✏️</span> Edit Unit Terpilih
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() => setShowBasisModal(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  borderRadius: 20,
                  padding: isMobile ? '4px 10px' : '5px 14px',
                  fontSize: isMobile ? 12 : 12.5,
                  background: 'var(--panel-elevated)',
                  border: '1px solid var(--accent-border, rgba(37, 99, 235, 0.4))',
                  color: 'var(--accent, #2563eb)',
                  fontWeight: 600,
                }}
              >
                <span>⚙️</span> Basis Servis
              </button>
            </>
          )}

          <button
            type="button"
            className="btn ghost small"
            onClick={clearSelection}
            style={{ borderRadius: 20, fontSize: 11.5, padding: '3px 8px' }}
            title="Batalkan semua pilihan"
          >
            ✕ Batal
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: EDIT DATA UNIT TERPILIH (Delivery, Start/End Warranty, Lokasi)    */}
      {/* ========================================================================= */}
      {showBulkEditModal && (
        <Modal
          title={`✏️ Edit Unit Terpilih (${selectedUnits.length} Unit)`}
          width={selectedUnits.length === 1 ? 640 : 680}
          onClose={() => setShowBulkEditModal(false)}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => setShowBulkEditModal(false)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn primary small"
                onClick={handleBulkEditSubmit}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <span>💾</span> {selectedUnits.length === 1 ? 'Simpan Perubahan' : `Terapkan ke ${selectedUnits.length} Unit`}
              </button>
            </div>
          }
        >
          {selectedUnits.length === 1 ? (
            // Single Unit Edit Form
            renderCleanUnitEditForm(
              bulkEditForm,
              (field, val) => setBulkEditForm((prev) => ({ ...prev, [field]: val })),
              selectedUnits[0].model,
              selectedUnits[0].serial,
              selectedUnits[0].customerId,
              selectedUnits[0],
            )
          ) : (
            // Multi-Unit Edit Form (Hanya 4 kolom: Delivery, Start Warranty, End Warranty, Lokasi)
            (() => {
              const multiDeliveryRecs: DateRecCardItem[] = [
                {
                  id: 'bulk-today-del',
                  title: 'Hari Ini',
                  date: today,
                  badge: 'Today',
                  icon: '📅',
                  subtext: 'Tanggal sistem saat ini',
                },
              ]

              const multiStartWarrantyRecs: DateRecCardItem[] = []
              if (bulkEditForm.deliveryDate) {
                multiStartWarrantyRecs.push({
                  id: 'bulk-sync-del',
                  title: 'Ikuti Delivery',
                  date: bulkEditForm.deliveryDate,
                  badge: 'Ikuti Delivery',
                  icon: '🚚',
                  subtext: 'Mulai saat serah terima',
                })
              }
              multiStartWarrantyRecs.push({
                id: 'bulk-today-start',
                title: 'Hari Ini',
                date: today,
                badge: 'Today',
                icon: '📅',
                subtext: 'Mulai per hari ini',
              })

              const baseDate = bulkEditForm.warrantyStartDate || bulkEditForm.deliveryDate
              const end1Yr = baseDate ? addMonths(baseDate, 12) : ''
              const end2Yr = baseDate ? addMonths(baseDate, 24) : ''

              const multiEndWarrantyRecs: DateRecCardItem[] = []
              if (end1Yr) {
                multiEndWarrantyRecs.push({
                  id: 'bulk-calc-1yr',
                  title: '+1 Tahun (Standar 12 Bulan)',
                  date: end1Yr,
                  badge: '+1 Thn (Standar)',
                  icon: '⏱️',
                  subtext: '12 Bulan garansi standar',
                })
              }
              if (end2Yr) {
                multiEndWarrantyRecs.push({
                  id: 'bulk-calc-2yr',
                  title: '+2 Tahun (Extended 24 Bulan)',
                  date: end2Yr,
                  badge: '+2 Thn (Extended)',
                  icon: '⏱️',
                  subtext: '24 Bulan garansi extended',
                })
              }

              // Model counts
              const modelCounts = new Map<string, number>()
              for (const u of selectedUnits) {
                modelCounts.set(u.model, (modelCounts.get(u.model) || 0) + 1)
              }
              const modelSummary = Array.from(modelCounts.entries())
                .map(([m, cnt]) => `${cnt}x ${m}`)
                .join(', ')

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {/* Multi-Unit Overview Banner */}
                  <div
                    style={{
                      padding: '12px 14px',
                      background: 'var(--panel-2)',
                      borderRadius: 10,
                      border: '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 20 }}>📦</span>
                        <div>
                          <strong style={{ fontSize: 13.5, color: 'var(--text)' }}>
                            Mengedit {selectedUnits.length} Unit Terpilih Secara Massal
                          </strong>
                          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                            Unit: {modelSummary}
                          </div>
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '3px 9px',
                          borderRadius: 12,
                          background: 'var(--accent-soft, rgba(37, 99, 235, 0.12))',
                          color: 'var(--accent, #2563eb)',
                          border: '1px solid var(--accent-border, rgba(37, 99, 235, 0.3))',
                        }}
                      >
                        {selectedUnits.length} Unit
                      </span>
                    </div>

                    <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.5, background: 'var(--panel)', padding: '6px 10px', borderRadius: 6, border: '1px solid var(--border)' }}>
                      💡 <strong>Petunjuk:</strong> Cukup isi kolom yang ingin diperbarui (Delivery, Warranty, atau Lokasi). Kolom yang dibiarkan kosong akan tetap mempertahankan nilai asli pada masing-masing unit.
                    </div>
                  </div>

                  {/* 2x2 Grid Form with SmartDateEditor & SmartLocationPicker */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
                      gap: 12,
                    }}
                  >
                    {/* 1. Tanggal Delivery */}
                    <SmartDateEditor
                      label="Tanggal Delivery"
                      icon="🚚"
                      value={bulkEditForm.deliveryDate}
                      onChange={(val) => setBulkEditForm((p) => ({ ...p, deliveryDate: val }))}
                      recommendations={multiDeliveryRecs}
                      helpText="Terapkan tanggal delivery serentak ke unit terpilih"
                    />

                    {/* 2. Start Warranty */}
                    <SmartDateEditor
                      label="Start Warranty"
                      icon="🛡️"
                      value={bulkEditForm.warrantyStartDate}
                      onChange={(val) => setBulkEditForm((p) => ({ ...p, warrantyStartDate: val }))}
                      recommendations={multiStartWarrantyRecs}
                      helpText="Terapkan awal periode garansi resmi"
                    />

                    {/* 3. End Warranty */}
                    <SmartDateEditor
                      label="End Warranty"
                      icon="🛡️"
                      value={bulkEditForm.warrantyEndDate}
                      onChange={(val) => setBulkEditForm((p) => ({ ...p, warrantyEndDate: val }))}
                      recommendations={multiEndWarrantyRecs}
                      helpText="Terapkan batas akhir garansi resmi"
                    />

                    {/* 4. Lokasi Site Operasional */}
                    <SmartLocationPicker
                      value={bulkEditForm.location}
                      onChange={(val) => setBulkEditForm((p) => ({ ...p, location: val }))}
                      allSuggestions={locationSuggestions}
                      placeholder="Cari atau ketik site operasional..."
                    />
                  </div>

                  {/* 5. Basis Perhitungan Servis */}
                  <div
                    style={{
                      padding: '10px 12px',
                      background: 'var(--panel)',
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>⚙️</span>
                      <span>Basis Perhitungan Servis (Opsional)</span>
                    </label>
                    <select
                      className="select"
                      style={{ fontSize: 12 }}
                      value={bulkEditForm.serviceBasis}
                      onChange={(e) => setBulkEditForm((p) => ({ ...p, serviceBasis: e.target.value as PlanBasis | '' }))}
                    >
                      <option value="">-- Pertahankan Basis Masing-Masing Unit --</option>
                      <option value="dual">⚡ Dual-Trigger (HM atau Batas Waktu 3 Bulan - Rekomendasi Rental)</option>
                      <option value="time">⏱️ Waktu Kalender (1/3/6 Bulan)</option>
                      <option value="hm">⚙️ Hour Meter (HM Konsumsi Jam Kerja)</option>
                      <option value="manual">🖐️ Manual</option>
                    </select>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      Jika dipilih, seluruh unit terpilih dan rencana servis mendatangnya akan otomatis diselaraskan.
                    </div>
                  </div>

                  {/* Preview of selected units */}
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 6,
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)' }}>
                        Daftar Unit Terpilih ({selectedUnits.length}):
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                        Model (Serial Number) • Lokasi Saat Ini
                      </span>
                    </div>
                    <div
                      style={{
                        maxHeight: 120,
                        overflowY: 'auto',
                        background: 'var(--panel)',
                        border: '1px solid var(--border)',
                        borderRadius: 8,
                        padding: '8px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 6,
                      }}
                    >
                      {selectedUnits.map((u) => {
                        const currentCust = customersById.get(u.customerId)
                        return (
                          <span
                            key={u.id}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: 11,
                              padding: '4px 9px',
                              borderRadius: 6,
                              background: 'var(--panel-2)',
                              border: '1px solid var(--border)',
                            }}
                          >
                            <strong style={{ color: 'var(--text)' }}>{u.model}</strong>
                            <span style={{ fontFamily: 'var(--mono, monospace)', color: 'var(--muted)' }}>
                              ({u.serial})
                            </span>
                            {currentCust && (
                              <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                                • {getCustomerCode(currentCust.name, currentCust.code)}
                              </span>
                            )}
                            {u.location && (
                              <span style={{ fontSize: 10, color: 'var(--accent, #2563eb)', fontWeight: 600 }}>
                                • 📍 {u.location}
                              </span>
                            )}
                          </span>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )
            })()
          )}
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: MULTI-EDIT BASIS SERVIS                                          */}
      {/* ========================================================================= */}
      {showBasisModal && (
        <Modal
          title={`⚙️ Atur Basis Perhitungan Servis (${selectedUnits.length} Unit Terpilih)`}
          width={560}
          onClose={() => setShowBasisModal(false)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                background: 'var(--accent-soft, rgba(37, 99, 235, 0.08))',
                border: '1px solid var(--accent-border, rgba(37, 99, 235, 0.25))',
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              <strong>Metode Perhitungan Jadwal Servis:</strong>
              <div style={{ color: 'var(--muted)', marginTop: 2 }}>
                Pilih logika yang digunakan sistem untuk menentukan tanggal rencana servis berkala pada {selectedUnits.length} unit yang dipilih.
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* Option 1: Dual Trigger */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 12,
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: `1.5px solid ${batchServiceBasis === 'dual' ? 'var(--accent, #2563eb)' : 'var(--border)'}`,
                  background: batchServiceBasis === 'dual' ? 'var(--accent-soft, rgba(37, 99, 235, 0.06))' : 'var(--panel)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <input
                  type="radio"
                  name="batchServiceBasis"
                  checked={batchServiceBasis === 'dual'}
                  onChange={() => setBatchServiceBasis('dual')}
                  style={{ marginTop: 3, accentColor: 'var(--accent, #2563eb)' }}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>⚡ Dual-Trigger (HM / Waktu — Mana yang Lebih Cepat)</span>
                    <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: 'var(--good-soft, rgba(16, 185, 129, 0.15))', color: 'var(--good, #10b981)', fontWeight: 700 }}>
                      Rekomendasi Rental
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4, lineHeight: 1.4 }}>
                    Sistem memproyeksikan tanggal servis berdasarkan jam kerja (HM). Namun jika HM belum tercapai tetapi sudah lewat batas waktu (misal 3 bulan), servis (PS) tetap dilaksanakan.
                  </div>
                </div>
              </label>

              {/* Option 2: Time */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 12,
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: `1.5px solid ${batchServiceBasis === 'time' ? 'var(--accent, #2563eb)' : 'var(--border)'}`,
                  background: batchServiceBasis === 'time' ? 'var(--accent-soft, rgba(37, 99, 235, 0.06))' : 'var(--panel)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <input
                  type="radio"
                  name="batchServiceBasis"
                  checked={batchServiceBasis === 'time'}
                  onChange={() => setBatchServiceBasis('time')}
                  style={{ marginTop: 3, accentColor: 'var(--accent, #2563eb)' }}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)' }}>
                    ⏱️ Berdasarkan Waktu Kalender Saja
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4, lineHeight: 1.4 }}>
                    Servis dijadwalkan secara periodik berurutan (misal tiap 1, 3, atau 6 bulan) tanpa terpengaruh jam kerja (HM).
                  </div>
                </div>
              </label>

              {/* Option 3: HM */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 12,
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: `1.5px solid ${batchServiceBasis === 'hm' ? 'var(--accent, #2563eb)' : 'var(--border)'}`,
                  background: batchServiceBasis === 'hm' ? 'var(--accent-soft, rgba(37, 99, 235, 0.06))' : 'var(--panel)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <input
                  type="radio"
                  name="batchServiceBasis"
                  checked={batchServiceBasis === 'hm'}
                  onChange={() => setBatchServiceBasis('hm')}
                  style={{ marginTop: 3, accentColor: 'var(--accent, #2563eb)' }}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)' }}>
                    ⚙️ Berdasarkan Jam Kerja (Hour Meter / HM) Saja
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4, lineHeight: 1.4 }}>
                    Servis dihitung murni dari estimasi pemakaian jam kerja per hari (misal 250H, 500H, 1000H).
                  </div>
                </div>
              </label>

              {/* Option 4: Manual */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 12,
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: `1.5px solid ${batchServiceBasis === 'manual' ? 'var(--accent, #2563eb)' : 'var(--border)'}`,
                  background: batchServiceBasis === 'manual' ? 'var(--accent-soft, rgba(37, 99, 235, 0.06))' : 'var(--panel)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <input
                  type="radio"
                  name="batchServiceBasis"
                  checked={batchServiceBasis === 'manual'}
                  onChange={() => setBatchServiceBasis('manual')}
                  style={{ marginTop: 3, accentColor: 'var(--accent, #2563eb)' }}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)' }}>
                    🖐️ Manual (Tanggal Diisi Bebas)
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4, lineHeight: 1.4 }}>
                    Tanggal rencana servis ditentukan secara bebas oleh perencana tanpa perhitungan otomatis.
                  </div>
                </div>
              </label>
            </div>

            {/* Checkbox auto-sync future plans */}
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={syncFuturePlans}
                onChange={(e) => setSyncFuturePlans(e.target.checked)}
                style={{ accentColor: 'var(--accent, #2563eb)' }}
              />
              <span>Hitung ulang dan selaraskan otomatis tanggal rencana servis mendatang (Planned)</span>
            </label>

            {/* Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setShowBasisModal(false)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  updateUnitsServiceBasis(Array.from(selectedUnitIds), batchServiceBasis, syncFuturePlans)
                  const labelMap: Record<PlanBasis, string> = {
                    dual: 'Dual-Trigger (HM/Waktu)',
                    time: 'Waktu Kalender',
                    hm: 'Hour Meter (HM)',
                    manual: 'Manual',
                  }
                  notify(`✅ Berhasil memperbarui basis servis ${selectedUnits.length} unit ke "${labelMap[batchServiceBasis]}"!`)
                  setShowBasisModal(false)
                  clearSelection()
                }}
              >
                Terapkan ke {selectedUnits.length} Unit
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
