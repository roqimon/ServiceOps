import { useState, useMemo, useEffect } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { Unit, ServicePlan, Customer } from '../types'
import { upsert, remove, newId } from '../db'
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
  })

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
    })
    setEditingUnit('new')
  }

  // Save Unit (Modal 2)
  const handleSaveUnit = () => {
    if (!unitForm.model.trim()) {
      notify('Mohon isi Model Unit', 'err')
      return
    }
    if (!unitForm.serial.trim()) {
      notify('Mohon isi Serial Number Unit', 'err')
      return
    }

    const activeBranch = currentBranch && currentBranch !== 'HO' ? currentBranch : 'PLB'

    if (editingUnit === 'new') {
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
        importedFrom: 'manual',
        branch: activeBranch,
      }
      upsert('units', newUnit)
      notify(`✅ Unit baru ${newUnit.model} (${newUnit.serial}) berhasil ditambahkan!`)
    } else if (editingUnit) {
      const updated: Unit = {
        ...editingUnit,
        customerId: unitForm.customerId,
        model: cleanModel(unitForm.model),
        serial: unitForm.serial.trim().toUpperCase(),
        productFamily: unitForm.productFamily.trim(),
        deliveryDate: unitForm.deliveryDate,
        warrantyStartDate: unitForm.warrantyStartDate || undefined,
        warrantyEndDate: unitForm.warrantyEndDate || undefined,
        hm: Number(unitForm.hm) || 0,
        hmUpdatedAt: unitForm.hmUpdatedAt,
        location: unitForm.location.trim(),
        areaZone: unitForm.areaZone.trim(),
        status: unitForm.status || 'active',
        notes: unitForm.notes.trim(),
        branch: editingUnit.branch || activeBranch,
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
      notify(`🗑️ Unit ${unit.model} (${unit.serial}) berhasil dihapus`)
    }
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
          {!isMobile && <span>✓</span>} {fmt(plan.plannedDate)}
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
          {!isMobile && <span>⚠️</span>} {fmt(plan.plannedDate)}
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
        {!isMobile && <span>📅</span>} {fmt(plan.plannedDate)}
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
                Total Armada: {db.units.length} Unit
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {canEdit && (
              <button
                type="button"
                className="btn primary small"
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
              className="btn ghost small"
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

              return (
                <div
                  key={u.id}
                  className="mobile-unit-card"
                  onClick={() => handleOpenUnitDetail(u)}
                >
                  {/* Top Bar: Customer & Row No & Warranty */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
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
                      <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text)' }}>
                        {u.model || '-'}
                      </div>
                      <div style={{ fontSize: 11, fontFamily: 'var(--mono, monospace)', color: 'var(--muted)', marginTop: 1 }}>
                        SN: <strong style={{ color: 'var(--text)' }}>{u.serial || '-'}</strong>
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
                <td colSpan={14} style={{ textAlign: 'center', padding: '36px 12px', color: 'var(--muted)' }}>
                  Tidak ada data unit yang sesuai dengan pencarian.
                </td>
              </tr>
            ) : (
              visibleUnits.map((item, idx) => {
                const u = item.unit
                const isWarrantyExpired = item.endWarranty && item.endWarranty < today
                const rowNo = pageSize === 0 ? idx + 1 : (page - 1) * pageSize + idx + 1

                return (
                  <tr
                    key={u.id}
                    onClick={() => handleOpenUnitDetail(u)}
                    style={{
                      cursor: 'pointer',
                      transition: 'background 0.12s ease',
                      borderBottom: '1px solid var(--border)',
                    }}
                    className="hover-row"
                    title="Klik baris untuk membuka Detail Data Unit"
                  >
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
                      {u.model || '-'}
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
                  <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>✏️ Form Edit Data Unit:</span>
                    <span style={{ color: 'var(--accent, #2563eb)' }}>
                      {selectedUnit.model} ({selectedUnit.serial})
                    </span>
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

                {/* Edit Form Fields Grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: 12,
                  }}
                >
                  {/* Customer */}
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Customer Pemilik *
                    </label>
                    <select
                      className="select small"
                      style={{ width: '100%' }}
                      value={modalEditForm.customerId}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, customerId: e.target.value })}
                    >
                      {db.customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({getCustomerCode(c.name, c.code)})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Model Unit */}
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Model Unit *
                    </label>
                    <input
                      type="text"
                      className="input small"
                      style={{ width: '100%' }}
                      placeholder="e.g. M8540, L4018, U50"
                      value={modalEditForm.model}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, model: e.target.value })}
                    />
                  </div>

                  {/* Serial Number */}
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Serial Number (SN) *
                    </label>
                    <input
                      type="text"
                      className="input small"
                      style={{ width: '100%', fontFamily: 'var(--mono, monospace)' }}
                      placeholder="e.g. 52189"
                      value={modalEditForm.serial}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, serial: e.target.value })}
                    />
                  </div>

                  {/* Product Family */}
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Product Family / Kategori
                    </label>
                    <input
                      type="text"
                      className="input small"
                      style={{ width: '100%' }}
                      placeholder="e.g. TRAKTOR, EXCAVATOR, COMBINE"
                      value={modalEditForm.productFamily}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, productFamily: e.target.value })}
                    />
                  </div>

                  {/* Hour Meter (HM) */}
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Hour Meter (HM Aktual)
                    </label>
                    <input
                      type="number"
                      className="input small"
                      style={{ width: '100%' }}
                      placeholder="0"
                      value={modalEditForm.hm}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, hm: Number(e.target.value) || 0 })}
                    />
                  </div>

                  {/* Tanggal Update HM */}
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Tanggal Update HM
                    </label>
                    <input
                      type="date"
                      className="input small"
                      style={{ width: '100%' }}
                      value={modalEditForm.hmUpdatedAt}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, hmUpdatedAt: e.target.value })}
                    />
                  </div>

                  {/* Tanggal Delivery */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <label style={{ fontSize: 12, fontWeight: 600 }}>Tanggal Delivery (Kirim)</label>
                      {getEquipmentDeliveryDate(modalEditForm.serial) && (
                        <button
                          type="button"
                          className="btn ghost small"
                          style={{ fontSize: 10, padding: '1px 5px', color: 'var(--accent, #2563eb)' }}
                          onClick={() => {
                            const d = getEquipmentDeliveryDate(modalEditForm.serial)
                            if (d) setModalEditForm({ ...modalEditForm, deliveryDate: d })
                          }}
                          title="Isi otomatis dari data Excel SAP Delivery"
                        >
                          🔄 Ambil dari SAP
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      className="input small"
                      style={{ width: '100%' }}
                      value={modalEditForm.deliveryDate}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, deliveryDate: e.target.value })}
                    />
                  </div>

                  {/* Tanggal Start Warranty */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <label style={{ fontSize: 12, fontWeight: 600 }}>Tanggal Start Warranty</label>
                      {getEquipmentWarrantyStart(modalEditForm.serial) && (
                        <button
                          type="button"
                          className="btn ghost small"
                          style={{ fontSize: 10, padding: '1px 5px', color: 'var(--accent, #2563eb)' }}
                          onClick={() => {
                            const ws = getEquipmentWarrantyStart(modalEditForm.serial)
                            if (ws) setModalEditForm({ ...modalEditForm, warrantyStartDate: ws })
                          }}
                          title="Isi otomatis dari data Excel SAP Warranty Start"
                        >
                          🔄 Ambil dari SAP
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      className="input small"
                      style={{ width: '100%' }}
                      value={modalEditForm.warrantyStartDate}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, warrantyStartDate: e.target.value })}
                    />
                  </div>

                  {/* Tanggal End Warranty */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <label style={{ fontSize: 12, fontWeight: 600 }}>Tanggal End Warranty</label>
                      {getEquipmentWarrantyEnd(modalEditForm.serial) && (
                        <button
                          type="button"
                          className="btn ghost small"
                          style={{ fontSize: 10, padding: '1px 5px', color: 'var(--accent, #2563eb)' }}
                          onClick={() => {
                            const we = getEquipmentWarrantyEnd(modalEditForm.serial)
                            if (we) setModalEditForm({ ...modalEditForm, warrantyEndDate: we })
                          }}
                          title="Isi otomatis dari data Excel SAP Warranty"
                        >
                          🔄 Ambil dari SAP
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      className="input small"
                      style={{ width: '100%' }}
                      value={modalEditForm.warrantyEndDate}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, warrantyEndDate: e.target.value })}
                    />
                  </div>

                  {/* Lokasi Site */}
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Lokasi Site Operasional
                    </label>
                    <input
                      type="text"
                      className="input small"
                      style={{ width: '100%' }}
                      placeholder="e.g. Muara Enim, Sekayu, Lahat"
                      value={modalEditForm.location}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, location: e.target.value })}
                    />
                  </div>

                  {/* Zona Wilayah */}
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Zona Wilayah / Cluster Rute
                    </label>
                    <input
                      type="text"
                      className="input small"
                      style={{ width: '100%' }}
                      placeholder="e.g. Zona Muara Enim, Zona Palembang"
                      value={modalEditForm.areaZone}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, areaZone: e.target.value })}
                    />
                  </div>

                  {/* Catatan */}
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Catatan Tambahan Unit
                    </label>
                    <textarea
                      className="input small"
                      style={{ width: '100%', minHeight: 54, fontFamily: 'inherit' }}
                      placeholder="Catatan kondisi unit, histori khusus, dsb."
                      value={modalEditForm.notes}
                      onChange={(e) => setModalEditForm({ ...modalEditForm, notes: e.target.value })}
                    />
                  </div>
                </div>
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
      {/* MODAL 2: TAMBAH / EDIT DATA UNIT                                          */}
      {/* ========================================================================= */}
      {editingUnit && (
        <Modal
          title={editingUnit === 'new' ? '＋ Tambah Unit Baru' : `✏️ Edit Unit ${unitForm.model}`}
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
              <select
                className="select small"
                style={{ width: '100%' }}
                value={unitForm.customerId}
                onChange={(e) => setUnitForm({ ...unitForm, customerId: e.target.value })}
              >
                {db.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({getCustomerCode(c.name, c.code)})
                  </option>
                ))}
              </select>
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
                  onChange={(e) => setUnitForm({ ...unitForm, model: e.target.value })}
                />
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
                  onChange={(e) => setUnitForm({ ...unitForm, serial: e.target.value })}
                />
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
                  onChange={(e) => setUnitForm({ ...unitForm, productFamily: e.target.value })}
                />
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
                <input
                  type="text"
                  className="input small"
                  style={{ width: '100%' }}
                  placeholder="e.g. Muara Enim, Sekayu, Sungai Lilin, Bayung Lencir"
                  value={unitForm.location}
                  onChange={(e) => setUnitForm({ ...unitForm, location: e.target.value })}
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
                  onChange={(e) => setUnitForm({ ...unitForm, areaZone: e.target.value })}
                />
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
    </div>
  )
}
