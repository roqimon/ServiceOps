import { useState, useMemo, useEffect, useRef } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { Unit, ServicePlan, Customer, PlanBasis } from '../types'
import { upsert, upsertMany, remove, removeMany, newId, updateUnitsServiceBasis } from '../db'
import { fmt, todayISO, addMonths, diffDays } from '../dates'
import { cleanModel, inferProductFamily, standardJobKey, getSapDeadline, getCustomerSiteGeo, cleanZoneName, normalizeAreaZone, normalizeBranchCode, BRANCH_HUB_MAP, buildLocationSuggestions, FAMILY_WORK_PROFILES, getFamilyWorkProfile, type FamilyWorkProfile } from '../rules'
import { getCustomerCode, getCustomerTheme, getCustomerAliases } from '../customerColors'
import { Modal } from '../ui/Modal'
import { copyTsv, copyText, notify, saveWorkbook } from '../export'
import { IconTruck } from '../ui/Icons'
import { getEquipmentWarrantyEnd, getEquipmentWarrantyStart, getEquipmentDeliveryDate } from '../warrantyData'
import { useIsMobile } from '../utils/useIsMobile'
import { buildGoogleMapsRouteUrl } from '../corridors'
import AutoCompleteInput from '../ui/AutoCompleteInput'
import { PlanServiceModal } from './PlansModal'
import { ExpandableSearchFilter } from '../ui/ExpandableSearchFilter'
import { parseFilterTokens, parseQueryString, matchesFilterTokens, buildSearchableText, getUnitStatusSynonyms, type FilterableItem } from '../utils/multiTagFilter'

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

/**
 * Bentuk nilai form edit unit — dipakai bersama oleh Detail Modal, Edit Unit, dan Edit Unit Terpilih
 * supaya tidak ada lagi kolom yang bisa diedit di satu tempat tetapi tidak di tempat lain.
 */
export interface UnitFormValues {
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
  areaZone?: string
  status: string
  notes: string
  serviceBasis: PlanBasis | ''
  hoursPerDay?: number | string
  daysPerWeek?: number | string
  customerName?: string
  customerCode?: string
  customerContact?: string
  customerPhone?: string
}

/** Form unit kosong — satu sumber untuk semua jalur reset (multi-edit / tambah unit). */
export function emptyUnitForm(overrides: Partial<UnitFormValues> = {}): UnitFormValues {
  return {
    customerId: '',
    model: '',
    serial: '',
    productFamily: '',
    deliveryDate: '',
    warrantyStartDate: '',
    warrantyEndDate: '',
    hm: 0,
    hmUpdatedAt: '',
    location: '',
    areaZone: '',
    status: 'active',
    notes: '',
    serviceBasis: '',
    hoursPerDay: '',
    daysPerWeek: '',
    customerName: '',
    customerCode: '',
    customerContact: '',
    customerPhone: '',
    ...overrides,
  }
}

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

  // 0a. Lokasi yang pernah diubah manual oleh user selalu menang — tanpa ini, hasil edit lokasi
  // bisa tertutup kembali oleh peta lokasi customer dan user merasa editnya tidak tersimpan.
  if (unit.locationManual && unit.location?.trim()) {
    return cleanZoneName(unit.location) || unit.location.trim()
  }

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

  // Multi-Tag Search Filter
  const [searchChips, setSearchChips] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('q') || new URLSearchParams(window.location.search).get('search')
      return q ? parseQueryString(q).map((t) => t.raw) : []
    }
    return []
  })
  const [searchPending, setSearchPending] = useState<string>('')
  const filterTokens = useMemo(() => parseFilterTokens(searchChips, searchPending), [searchChips, searchPending])

  // Status Filter State
  const [statusFilter, setStatusFilter] = useState<string>('all')

  // Pagination & Page Size State (Batasan jumlah baris yang ditampilkan)
  const [pageSize, setPageSize] = useState<number>(50)
  const [page, setPage] = useState<number>(1)

  // Sorting State
  const [sortField, setSortField] = useState<UnitSortField>('status')
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  // Multiple Choice / Selection State
  const [selectedUnitIds, setSelectedUnitIds] = useState<Set<string>>(new Set())

  // Bulk / Multi-Unit Edit Modal State
  const [showBulkEditModal, setShowBulkEditModal] = useState(false)
  const [bulkEditForm, setBulkEditForm] = useState<UnitFormValues>(emptyUnitForm())

  // Multi-Edit Service Basis Modal State
  const [showBasisModal, setShowBasisModal] = useState(false)
  const [batchServiceBasis, setBatchServiceBasis] = useState<'time' | 'hm'>('time')
  const [batchHoursPerDay, setBatchHoursPerDay] = useState('7')
  const [batchDaysPerWeek, setBatchDaysPerWeek] = useState('6')
  const [batchAutoCalibrate, setBatchAutoCalibrate] = useState(true)
  const [syncFuturePlans, setSyncFuturePlans] = useState(true)

  // Detail Modal State
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(null)
  const [detailTab, setDetailTab] = useState<DetailTab>('plans')
  const [isEditingInModal, setIsEditingInModal] = useState(false)
  const [modalEditForm, setModalEditForm] = useState<UnitFormValues>({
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
    hoursPerDay: '',
    daysPerWeek: '',
    customerName: '',
    customerCode: '',
    customerContact: '',
    customerPhone: '',
  })

  // Add / Edit Modal State (Modal 2 terpisah)
  const [editingUnit, setEditingUnit] = useState<Unit | 'new' | null>(null)
  const [unitForm, setUnitForm] = useState<UnitFormValues>({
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
    hoursPerDay: '',
    daysPerWeek: '',
    customerName: '',
    customerCode: '',
    customerContact: '',
    customerPhone: '',
  })

  // Customer terakhir yang dipilih di form Tambah Unit — dipakai sebagai nilai awal berikutnya
  const [lastCustomerId, setLastCustomerId] = useState('')

  // Customer search text untuk autocomplete di Tambah Unit Baru
  const [customerSearchText, setCustomerSearchText] = useState('')
  const [customerSuggestOpen, setCustomerSuggestOpen] = useState(false)
  const [showCustExtra, setShowCustExtra] = useState(false)
  const [modelSuggestOpen, setModelSuggestOpen] = useState(false)
  const [serialSuggestOpen, setSerialSuggestOpen] = useState(false)
  const [pfSuggestOpen, setPfSuggestOpen] = useState(false)

  // Suggestions for autocomplete fields
  const modelSuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const u of db.units) if (u.model?.trim()) set.add(u.model.trim())
    return Array.from(set).sort()
  }, [db.units])

  const productFamilySuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const u of db.units) if (u.productFamily?.trim()) set.add(u.productFamily.trim())
    for (const m of (db.serviceMatrix || [])) if (m.productFamily?.trim()) set.add(m.productFamily.trim())
    return Array.from(set).sort()
  }, [db.units, db.serviceMatrix])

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

  // Rekomendasi lokasi: hanya dari data yang sudah ada (unit, customer, mekanik, plan)
  const locationSuggestions = useMemo(() => buildLocationSuggestions(db), [db])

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

  // Hitung jumlah unit Warranty vs Not Warranty untuk dropdown filter
  const warrantyCounts = useMemo(() => {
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
    let warranty = 0
    let notWarranty = 0
    for (const unit of sourceUnits) {
      const startWarranty =
        unit.warrantyStartDate ||
        getEquipmentWarrantyStart(unit.serial) ||
        unit.deliveryDate ||
        ''
      const endWarranty =
        unit.warrantyEndDate ||
        getEquipmentWarrantyEnd(unit.serial) ||
        (startWarranty ? addMonths(startWarranty, 12) : '')
      if (endWarranty && endWarranty >= today) {
        warranty++
      } else {
        notWarranty++
      }
    }
    return { all: sourceUnits.length, warranty, notWarranty }
  }, [db.units, isSuperAdmin, currentBranch, today])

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

    // Multi-Tag Search Query Filter (Semua ID, nomor, status, garansi, model, dsb.)
    if (filterTokens.length > 0) {
      list = list.filter((item) => {
        const isUnderWarranty = Boolean(item.endWarranty && item.endWarranty >= today)
        const warrantyKeyword = isUnderWarranty ? 'warranty garansi' : 'not warranty tidak warranty non-warranty habis'
        const statusInfo = getUnitStatusInfo(item.unit.status)
        const custAliases = getCustomerAliases(item.custName)
        const plansText = item.plans
          .map((p) => `${p.job} ${p.serviceType || ''} ${p.workOrderNo || ''} ${p.status || ''} ${p.notes || ''} ${p.plannedDate || ''}`)
          .join(' ')
        const cz = cleanZoneName(item.unit.areaZone || item.cust?.areaZone)
        const locClean = cleanZoneName(item.location)

        const searchable = buildSearchableText(
          item.unit.id,
          item.unit.customerId,
          item.custName,
          item.custCode,
          custAliases,
          item.cust?.contact,
          item.cust?.phone,
          item.cust?.location,
          item.cust?.branch,
          item.unit.model,
          cleanModel(item.unit.model || ''),
          item.unit.productFamily,
          item.unit.serial,
          item.unit.hm,
          item.unit.hm ? `${item.unit.hm} hm` : '',
          item.location,
          locClean,
          item.unit.areaZone,
          cz,
          item.unit.status,
          statusInfo.label,
          item.unit.deliveryDate,
          item.startWarranty,
          item.endWarranty,
          item.unit.serviceBasis,
          item.unit.hoursPerDay ? `${item.unit.hoursPerDay} jam` : '',
          item.unit.daysPerWeek ? `${item.unit.daysPerWeek} hari` : '',
          item.unit.branch,
          item.unit.notes,
          warrantyKeyword,
          plansText
        )

        const itemTarget: FilterableItem = {
          id: item.unit.id,
          date: item.unit.deliveryDate,
          year: item.unit.deliveryDate ? item.unit.deliveryDate.slice(0, 4) : null,
          month: item.unit.deliveryDate ? parseInt(item.unit.deliveryDate.slice(5, 7), 10) : null,
          status: item.unit.status,
          customerId: item.unit.customerId,
          customerCodes: item.custCode ? [item.custCode] : [],
          customerName: item.custName,
          model: item.unit.model,
          cleanModel: cleanModel(item.unit.model || ''),
          productFamily: item.unit.productFamily,
          serial: item.unit.serial,
          location: item.location,
          areaZone: item.unit.areaZone || item.cust?.areaZone,
          isWarranty: isUnderWarranty,
          fullText: searchable,
        }

        return matchesFilterTokens(itemTarget, filterTokens)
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
          cmp = cleanModel(a.unit.model || '').localeCompare(cleanModel(b.unit.model || ''))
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
            // Urutkan berdasarkan PS1 terlama (paling lampau / paling awal terlebih dahulu)
            const dateA = a.ps1Plan?.plannedDate || '9999-99-99'
            const dateB = b.ps1Plan?.plannedDate || '9999-99-99'
            if (dateA !== dateB) {
              cmp = dateA.localeCompare(dateB)
            } else {
              cmp = (a.endWarranty || '').localeCompare(b.endWarranty || '') || a.custName.localeCompare(b.custName)
            }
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
  }, [db.units, customersById, plansByUnitKey, filterTokens, statusFilter, sortField, sortDir, currentBranch, isSuperAdmin])

  // Reset page when search or filters change
  useEffect(() => {
    setPage(1)
  }, [filterTokens, statusFilter, pageSize])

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
    setSelectedUnit(unit)
    setIsEditingInModal(false)
    setModalEditForm(buildUnitFormValues(unit))
  }

  // Start Editing inside Detail Modal (Modal 1)
  const handleStartEditInModal = (unit?: Unit) => {
    const target = unit || selectedUnit
    if (!target) return
    setModalEditForm(buildUnitFormValues(target))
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
    const updated = saveUnitEdit(selectedUnit, modalEditForm)
    setSelectedUnit(updated)
    setIsEditingInModal(false)
    notify(`✅ Data unit ${updated.model} (${updated.serial}) berhasil diperbarui!`)
  }

  // Open Edit Unit (Modal 2 terpisah)
  const handleStartEdit = (unit: Unit) => {
    setUnitForm(buildUnitFormValues(unit))
    setEditingUnit(unit)
  }

  // Open Add New Unit (Modal 2)
  const handleStartNew = () => {
    const defaultCust = lastCustomerId ? db.customers.find((c) => c.id === lastCustomerId) : undefined
    setUnitForm(emptyUnitForm({
      customerId: defaultCust ? defaultCust.id : '',
      location: defaultCust?.location || '',
      deliveryDate: today,
      warrantyStartDate: today,
      warrantyEndDate: addMonths(today, 12),
      hmUpdatedAt: today,
      serviceBasis: 'time',
      hoursPerDay: 6,
      daysPerWeek: 6,
    }))
    setCustomerSearchText(defaultCust ? defaultCust.name : '')
    setShowCustExtra(false)
    setEditingUnit('new')
  }

  /** Susun nilai awal form edit unit dari data unit + master customer-nya (satu sumber untuk semua jalur edit). */
  const buildUnitFormValues = (unit: Unit): UnitFormValues => {
    const cust = customersById.get(unit.customerId)
    const fam = unit.productFamily || inferProductFamily(unit.model, unit.serial)
    const defProfile = getFamilyWorkProfile(fam)
    return {
      customerId: unit.customerId || '',
      model: unit.model || '',
      serial: unit.serial || '',
      productFamily: unit.productFamily || fam,
      deliveryDate: unit.deliveryDate || getEquipmentDeliveryDate(unit.serial) || '',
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
      location: unit.locationManual && unit.location ? unit.location : getActualSiteLocation(unit, cust),
      areaZone: unit.areaZone || '',
      status: unit.status || 'active',
      notes: unit.notes || '',
      serviceBasis: (unit.serviceBasis as PlanBasis) || 'time',
      hoursPerDay: unit.hoursPerDay ?? defProfile.hoursPerDay,
      daysPerWeek: unit.daysPerWeek ?? defProfile.daysPerWeek,
      customerName: cust?.name || '',
      customerCode: cust?.code || '',
      customerContact: cust?.contact || '',
      customerPhone: cust?.phone || '',
    }
  }

  /**
   * Simpan perubahan master customer yang diedit dari form unit (nama, kode/alias, PIC, telepon,
   * lokasi site). Field ini milik customer, bukan unit, jadi perubahannya berlaku untuk SEMUA unit
   * milik customer tersebut. Mengembalikan data terbaru bila ada yang berubah.
   */
  const syncCustomerFromForm = (
    cust: Customer | undefined,
    form: UnitFormValues,
    siteLocation?: string,
  ): Customer | undefined => {
    if (!cust) return undefined
    const nameVal = (form.customerName ?? '').trim().toUpperCase() || cust.name
    const codeInput = (form.customerCode ?? '').trim().toUpperCase()
    const contactVal = (form.customerContact ?? '').trim()
    const phoneVal = (form.customerPhone ?? '').trim()
    const locVal = (siteLocation ?? '').trim()
    const updated: Customer = {
      ...cust,
      name: nameVal,
      code: codeInput && !/^CUST-\d+$/i.test(codeInput) ? codeInput : getCustomerCode(nameVal, cust.code),
      contact: contactVal || undefined,
      phone: phoneVal || undefined,
      location: locVal || cust.location,
    }
    const changed =
      updated.name !== cust.name ||
      updated.code !== cust.code ||
      (updated.contact || '') !== (cust.contact || '') ||
      (updated.phone || '') !== (cust.phone || '') ||
      (updated.location || '') !== (cust.location || '')
    if (!changed) return undefined
    upsert('customers', updated)
    return updated
  }

  /**
   * Satu-satunya jalur simpan hasil form edit unit — dipakai Detail Modal, Edit Unit, dan Edit Unit
   * Terpilih (1 unit). Menyimpan SELURUH kolom: spesifikasi mesin, HM, tanggal, status, catatan,
   * lokasi site + zona, basis servis & laju jam kerja, sekaligus master customer terkait. Basis
   * servis yang berubah langsung disinkronkan ke rencana servis mendatang.
   */
  const saveUnitEdit = (target: Unit, form: UnitFormValues): Unit => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah data unit.', 'err')
      return target
    }
    const cust = customersById.get(form.customerId || target.customerId)
    const locVal = form.location.trim()
    const zoneVal = (form.areaZone ?? '').trim()
    const basisVal = (form.serviceBasis as PlanBasis) || undefined

    // Lokasi otomatis (dari master/peta customer) vs lokasi yang benar-benar diubah user:
    // hanya tandai manual bila hasilnya berbeda dari hasil resolusi otomatis.
    const autoLoc = getActualSiteLocation({ ...target, location: '', locationManual: false }, cust)

    const newModel = cleanModel(form.model.trim()) || target.model
    const newSerial = form.serial.trim().toUpperCase() || target.serial
    const inferredFam = inferProductFamily(newModel, newSerial, cust?.name)
    let finalFamily = form.productFamily ? form.productFamily.trim() : ''
    if (!finalFamily || (newModel !== target.model && finalFamily === target.productFamily)) {
      finalFamily = inferredFam
    }

    const updated: Unit = {
      ...target,
      customerId: form.customerId || target.customerId,
      model: newModel,
      serial: newSerial,
      productFamily: finalFamily,
      deliveryDate: form.deliveryDate || target.deliveryDate,
      warrantyStartDate: form.warrantyStartDate || undefined,
      warrantyEndDate: form.warrantyEndDate || undefined,
      hm: Number(form.hm) || 0,
      hmUpdatedAt: form.hmUpdatedAt || today,
      location: locVal,
      locationManual: Boolean(locVal) && locVal.toLowerCase() !== autoLoc.toLowerCase(),
      areaZone: locVal || zoneVal,
      status: form.status || 'active',
      notes: form.notes.trim(),
      serviceBasis: basisVal ?? target.serviceBasis,
    }
    if (form.hoursPerDay !== undefined && String(form.hoursPerDay).trim() !== '') {
      updated.hoursPerDay = Number(form.hoursPerDay) || undefined
    }
    if (form.daysPerWeek !== undefined && String(form.daysPerWeek).trim() !== '') {
      updated.daysPerWeek = Number(form.daysPerWeek) || undefined
    }

    upsert('units', updated)
    if (basisVal) {
      updateUnitsServiceBasis([target.id], basisVal, true, {
        hoursPerDay: updated.hoursPerDay,
        daysPerWeek: updated.daysPerWeek,
      })
    }
    // Lokasi site hanya ikut disinkronkan ke master customer bila user benar-benar mengubahnya
    // di form ini. Tanpa syarat itu, sekadar mengedit HM bisa menimpa lokasi master customer.
    const locationEdited = locVal.toLowerCase() !== buildUnitFormValues(target).location.trim().toLowerCase()
    const custUpdated = syncCustomerFromForm(cust, form, locationEdited ? locVal : undefined)
    if (custUpdated) {
      const affected = db.units.filter((u) => u.customerId === custUpdated.id).length
      if (affected > 1) {
        notify(`ℹ️ Data customer ${custUpdated.name} ikut diperbarui untuk ${affected} unit miliknya.`, 'ok')
      }
    }
    return updated
  }

  // Save Unit (Modal 2)
  const handleSaveUnit = () => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah data unit.', 'err')
      return
    }
    const activeBranch = currentBranch && currentBranch !== 'HO' ? currentBranch : 'PLB'

    if (editingUnit === 'new') {
      const modelVal = cleanModel(unitForm.model.trim())
      const serialVal = unitForm.serial.trim().toUpperCase()

      if (!modelVal) {
        notify('Mohon isi Model Unit', 'err')
        return
      }
      if (!serialVal) {
        notify('Mohon isi Serial Number Unit', 'err')
        return
      }

      // Cek apakah serial number sudah pernah terdaftar
      const existingSameSerial = db.units.find(
        (u) => u.serial.trim().toUpperCase() === serialVal,
      )
      if (existingSameSerial) {
        notify(`⚠️ Serial number "${serialVal}" sudah terdaftar pada unit ${existingSameSerial.model}! Mohon gunakan serial number lain.`, 'err')
        return
      }

      // 1. Resolusi / Pembuatan Otomatis Master Data Customer
      const rawCustName = (customerSearchText || unitForm.customerName || '').trim()
      if (!rawCustName && !unitForm.customerId) {
        notify('Mohon isi Customer Pemilik Unit', 'err')
        return
      }

      let custId = unitForm.customerId
      let cust = db.customers.find((c) => c.id === custId)

      // Bila custId kosong atau tidak cocok, cari berdasarkan nama atau kode
      if (!cust && rawCustName) {
        cust = db.customers.find(
          (c) =>
            c.name.trim().toLowerCase() === rawCustName.toLowerCase() ||
            (c.code && c.code.trim().toLowerCase() === rawCustName.toLowerCase()),
        )
        if (cust) custId = cust.id
      }

      const branchForCust = activeBranch || (cust?.branch || 'PLB')
      let createdNewCust = false

      // Jika customer BELUM terdaftar, otomatis buat record Customer baru!
      if (!cust && rawCustName) {
        const newCustId = newId()
        const cleanName = rawCustName.toUpperCase()
        const code = unitForm.customerCode?.trim().toUpperCase() || getCustomerCode(cleanName)
        const newCust: Customer = {
          id: newCustId,
          code,
          name: cleanName,
          contact: unitForm.customerContact?.trim() || undefined,
          phone: unitForm.customerPhone?.trim() || undefined,
          location: unitForm.location.trim() || undefined,
          areaZone: unitForm.location.trim() || (unitForm.areaZone ?? '').trim() || undefined,
          branch: branchForCust,
          isManual: true,
          importedFrom: 'manual',
        }
        upsert('customers', newCust)
        custId = newCustId
        cust = newCust
        createdNewCust = true
        setLastCustomerId(newCustId)
      } else if (cust) {
        // Customer lama — sinkronkan kontak/telepon/lokasi jika ada masukan baru
        const locVal = unitForm.location.trim()
        const updatedCust = syncCustomerFromForm(cust, unitForm, locVal || undefined)
        if (updatedCust) cust = updatedCust
      }

      // 2. Siapkan Data Unit
      const delivery = unitForm.deliveryDate || today
      const startW = unitForm.warrantyStartDate || delivery
      const endW = unitForm.warrantyEndDate || (startW ? addMonths(startW, 12) : undefined)
      const pf = unitForm.productFamily.trim() || inferProductFamily(modelVal, serialVal, cust?.name || '')

      const newUnit: Unit = {
        id: newId(),
        customerId: custId,
        model: modelVal,
        serial: serialVal,
        productFamily: pf,
        deliveryDate: delivery,
        warrantyStartDate: startW || undefined,
        warrantyEndDate: endW || undefined,
        hm: Number(unitForm.hm) || 0,
        hmUpdatedAt: unitForm.hmUpdatedAt || today,
        location: unitForm.location.trim(),
        areaZone: unitForm.location.trim() || (unitForm.areaZone ?? '').trim(),
        status: unitForm.status || 'active',
        notes: unitForm.notes.trim(),
        serviceBasis: (unitForm.serviceBasis as PlanBasis) || 'time',
        hoursPerDay: unitForm.serviceBasis === 'hm' ? (Number(unitForm.hoursPerDay) || 6) : (unitForm.hoursPerDay ? Number(unitForm.hoursPerDay) || undefined : undefined),
        daysPerWeek: unitForm.serviceBasis === 'hm' ? (Number(unitForm.daysPerWeek) || 6) : (unitForm.daysPerWeek ? Number(unitForm.daysPerWeek) || undefined : undefined),
        importedFrom: 'manual',
        branch: branchForCust,
      }

      // 3. Simpan Unit (otomatis men-trigger ensureFullChainForUnit -> FGC, PS1, PS2, PS3 + partRequirements)
      upsert('units', newUnit)

      // Hitung plan dan kebutuhan sparepart yang terbuat
      const createdPlans = db.servicePlans.filter((p) => p.unitId === newUnit.id)
      const planIds = new Set(createdPlans.map((p) => p.id))
      const createdParts = (db.partRequirements || []).filter((r) => r.servicePlanId && planIds.has(r.servicePlanId))

      const custMsg = createdNewCust ? ` dan customer "${cust?.name}" otomatis didaftarkan` : ''
      notify(
        `✅ Unit ${newUnit.model} (${newUnit.serial}) berhasil ditambahkan${custMsg}! Dibuat ${createdPlans.length} Plan Servis & ${createdParts.length} Kebutuhan Sparepart.`,
        'ok',
      )
      setEditingUnit(null)
      setSelectedUnit(newUnit)
      return
    } else if (editingUnit) {
      const updated = saveUnitEdit(editingUnit, unitForm)
      if (selectedUnit && selectedUnit.id === updated.id) {
        setSelectedUnit(updated)
      }
      notify(`✅ Data unit ${updated.model} (${updated.serial}) berhasil disimpan!`)
    }
    setEditingUnit(null)
  }

  // Delete Unit
  const handleDeleteUnit = (unit: Unit) => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus unit.', 'err')
      return
    }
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

  // Bulk Delete Selected Units
  const handleBulkDeleteUnits = () => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus unit. Silakan login sebagai Editor.', 'err')
      return
    }
    if (selectedUnitIds.size === 0) {
      notify('Pilih minimal 1 unit untuk dihapus', 'err')
      return
    }

    const count = selectedUnitIds.size
    const confirmMsg =
      `Apakah Anda yakin ingin menghapus ${count} unit yang dipilih?\n\n` +
      `⚠️ PERINGATAN: Seluruh rencana servis (FGC/PS) dan kebutuhan sparepart yang tertaut pada unit terpilih juga akan dihapus secara permanen.`

    if (window.confirm(confirmMsg)) {
      const idsToDelete = Array.from(selectedUnitIds)
      const countDeleted = removeMany('units', idsToDelete)
      if (selectedUnit && selectedUnitIds.has(selectedUnit.id)) {
        setSelectedUnit(null)
      }
      clearSelection()
      notify(`🗑️ Berhasil menghapus ${countDeleted} unit beserta rencana servis terkait!`, 'ok')
    }
  }

  // List of selected units for bulk operations
  const selectedUnits = useMemo(() => {
    return db.units.filter((u) => selectedUnitIds.has(u.id))
  }, [db.units, selectedUnitIds])

  // Summary of selected units grouped by detected family
  const selectedUnitsFamilySummary = useMemo(() => {
    const map = new Map<string, { count: number; units: Unit[]; profile: FamilyWorkProfile }>()
    for (const u of selectedUnits) {
      const fam = u.productFamily || inferProductFamily(u.model, u.serial)
      const existing = map.get(fam) || { count: 0, units: [], profile: getFamilyWorkProfile(fam) }
      existing.count += 1
      existing.units.push(u)
      map.set(fam, existing)
    }
    return Array.from(map.entries()).map(([family, data]) => ({ family, ...data }))
  }, [selectedUnits])

  // Count of future planned service plans that will be updated
  const affectedFuturePlansCount = useMemo(() => {
    if (selectedUnitIds.size === 0) return 0
    return db.servicePlans.filter(
      (p) => p.unitId && selectedUnitIds.has(p.unitId) && p.status === 'planned' && !p.plannedDateManual,
    ).length
  }, [db.servicePlans, selectedUnitIds])

  // Open Service Basis Modal with Auto Defaults from Family Unit
  const handleOpenBasisModal = () => {
    if (selectedUnits.length === 0) {
      notify('Pilih minimal 1 unit untuk mengatur basis service', 'err')
      return
    }

    const basisSet = new Set(selectedUnits.map((u) => u.serviceBasis || 'time'))
    const initialBasis = basisSet.size === 1 && basisSet.has('hm') ? 'hm' : 'time'
    setBatchServiceBasis(initialBasis)

    const sortedSummary = [...selectedUnitsFamilySummary].sort((a, b) => b.count - a.count)
    const dominant = sortedSummary[0]
    const defProfile = dominant?.profile || getFamilyWorkProfile('Komatsu Forklift')

    const firstCustomHours = selectedUnits.find((u) => Number(u.hoursPerDay) > 0)?.hoursPerDay
    const firstCustomDays = selectedUnits.find((u) => Number(u.daysPerWeek) > 0)?.daysPerWeek

    setBatchHoursPerDay(String(firstCustomHours || defProfile.hoursPerDay))
    setBatchDaysPerWeek(String(firstCustomDays || defProfile.daysPerWeek))
    setBatchAutoCalibrate(true)
    setSyncFuturePlans(true)
    setShowBasisModal(true)
  }

  // Save Service Basis for Selected Units
  const handleSaveBatchBasis = () => {
    if (selectedUnits.length === 0) return

    const hDay = Math.max(1, Math.min(24, Number(batchHoursPerDay) || 7))
    const dWeek = Math.max(1, Math.min(7, Number(batchDaysPerWeek) || 6))

    updateUnitsServiceBasis(
      Array.from(selectedUnitIds),
      batchServiceBasis,
      syncFuturePlans,
      batchServiceBasis === 'hm'
        ? { hoursPerDay: hDay, daysPerWeek: dWeek, autoCalibrateHm: batchAutoCalibrate }
        : undefined,
    )

    const label = batchServiceBasis === 'hm' ? `Jam Kerja (${hDay}j/hari • ${dWeek}h/mgg)` : 'Waktu (Bulan)'
    notify(`✅ Berhasil memperbarui basis service ${selectedUnits.length} unit ke "${label}"!`)
    setShowBasisModal(false)
    clearSelection()
  }

  // Open Bulk Edit Modal for Selected Units (1 unit = form lengkap; banyak unit = kolom aman massal)
  const handleOpenBulkEdit = () => {
    if (selectedUnitIds.size === 0) {
      notify('Pilih minimal 1 unit untuk diedit', 'err')
      return
    }
    if (selectedUnits.length === 1) {
      setBulkEditForm(buildUnitFormValues(selectedUnits[0]))
    } else {
      setBulkEditForm(emptyUnitForm())
    }
    setShowBulkEditModal(true)
  }

  // Submit Edit for Selected Units
  const handleBulkEditSubmit = () => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah data unit.', 'err')
      return
    }
    if (selectedUnits.length === 0) {
      notify('Tidak ada unit yang dipilih', 'err')
      return
    }

    if (selectedUnits.length === 1) {
      const target = selectedUnits[0]
      const updated = saveUnitEdit(target, bulkEditForm)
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

    const locBulk = bulkEditForm.location.trim()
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
      if (locBulk) {
        updated.location = locBulk
        updated.locationManual = true
        updated.areaZone = locBulk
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
      'Status Garansi',
      'FGC',
      'PS1',
      'PS2',
      'PS3',
      'Tanggal Delivery',
      'Start Warranty',
      'End Warranty',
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
        isUnderWarranty ? 'Warranty' : 'Not Warranty',
        getPlanStatusText(item.fgcPlan),
        getPlanStatusText(item.ps1Plan),
        getPlanStatusText(item.ps2Plan),
        getPlanStatusText(item.ps3Plan),
        item.unit.deliveryDate ? fmt(item.unit.deliveryDate) : '-',
        item.startWarranty ? fmt(item.startWarranty) : '-',
        item.endWarranty ? fmt(item.endWarranty) : '-',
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

    const xlsxMod = await import('xlsx-js-style')
    const XLSX = (xlsxMod as any).default || xlsxMod

    const headers = [
      'No',
      'Customer',
      'Model',
      'Serial Number (SN)',
      'Status Garansi',
      'FGC',
      'PS1',
      'PS2',
      'PS3',
      'Tanggal Delivery',
      'Start Warranty',
      'End Warranty',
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
        isUnderWarranty ? 'Warranty' : 'Not Warranty',
        getPlanStatusText(item.fgcPlan),
        getPlanStatusText(item.ps1Plan),
        getPlanStatusText(item.ps2Plan),
        getPlanStatusText(item.ps3Plan),
        item.unit.deliveryDate ? fmt(item.unit.deliveryDate) : '-',
        item.startWarranty ? fmt(item.startWarranty) : '-',
        item.endWarranty ? fmt(item.endWarranty) : '-',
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
      { wch: 16 }, // Status Garansi
      { wch: 18 }, // FGC
      { wch: 18 }, // PS1
      { wch: 18 }, // PS2
      { wch: 18 }, // PS3
      { wch: 15 }, // Delivery
      { wch: 15 }, // Start Warranty
      { wch: 15 }, // End Warranty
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
                </div>
              )
            }

            // =========================================================================
            // SUBKOMPONEN: INPUT TANGGAL POLOS (langsung isi tanggal, tanpa rekomendasi)
            // =========================================================================
  const DateField = ({
    label,
    icon,
    value,
    onChange,
    statusBadge,
    helpText,
  }: {
    label: string
    icon: string
    value: string
    onChange: (val: string) => void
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
      areaZone?: string
      serviceBasis?: PlanBasis | string
      hoursPerDay?: number | string
      daysPerWeek?: number | string
      model?: string
      serial?: string
      productFamily?: string
      hm?: number | string
      hmUpdatedAt?: string
      status?: string
      notes?: string
      customerName?: string
      customerCode?: string
      customerContact?: string
      customerPhone?: string
    },
    setFormValue: (field: string, val: string) => void,
    unitModel: string,
    unitSerial: string,
    customerId?: string,
    originalUnit?: Unit,
    extras?: { full?: boolean },
  ) => {
    const isFull = Boolean(extras?.full)
    const cust = customerId ? customersById.get(customerId) : undefined
    const unitCountOfCust = cust ? db.units.filter((u) => u.customerId === cust.id).length : 0
    const customerNameSuggestions = db.customers.map((c) => c.name).filter(Boolean).sort()
    const custTheme = cust ? getCustomerTheme(cust.name) : { accent: '#2563eb', bgLight: 'var(--panel-2)', borderLight: 'var(--border)' }
    const custCode = cust ? getCustomerCode(cust.name, cust.code) : ''
    const custLocation = cust?.location?.trim()
    const siteGeoLoc = getCustomerSiteGeo(cust?.name)?.loc
    const isWarrantyActive = Boolean(formValues.warrantyEndDate && formValues.warrantyEndDate >= today)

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



    /**
     * Aturan tanggal: delivery diisi dari file upload SAP, untuk input manual default hari ini.
     * Start Warranty mengikuti delivery, End Warranty = start + 12 bulan. Ketiganya tetap
     * bisa diubah manual; pembatalan hanya mengosongkan tanggal yang masih bernilai turunan.
     */
    const handleDeliveryChange = (val: string) => {
      const prevDelivery = formValues.deliveryDate
      const prevStart = formValues.warrantyStartDate
      const prevEnd = formValues.warrantyEndDate
      setFormValue('deliveryDate', val)
      if (val) {
        setFormValue('warrantyStartDate', val)
        setFormValue('warrantyEndDate', addMonths(val, 12))
        return
      }
      if (prevDelivery && prevStart === prevDelivery) setFormValue('warrantyStartDate', '')
      if (prevDelivery && prevEnd === addMonths(prevDelivery, 12)) setFormValue('warrantyEndDate', '')
    }

    const handleWarrantyStartChange = (val: string) => {
      const prevStart = formValues.warrantyStartDate
      const prevEnd = formValues.warrantyEndDate
      setFormValue('warrantyStartDate', val)
      if (val) {
        setFormValue('warrantyEndDate', addMonths(val, 12))
        return
      }
      if (prevStart && prevEnd === addMonths(prevStart, 12)) setFormValue('warrantyEndDate', '')
    }

    const handleWarrantyStatusChange = (newStatus: 'warranty' | 'out_of_warranty') => {
      if (newStatus === 'warranty') {
        const base = formValues.warrantyStartDate || formValues.deliveryDate || today
        const calcEnd = addMonths(base, 12)
        setFormValue('warrantyEndDate', calcEnd >= today ? calcEnd : addMonths(today, 12))
      } else {
        setFormValue('warrantyEndDate', addMonths(today, -1))
      }
    }

    return (
      <fieldset disabled={!canEdit} style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 14, textTransform: 'uppercase' }}>
        {!canEdit && (
          <div style={{ padding: '8px 12px', borderRadius: 8, background: 'rgba(239, 68, 68, 0.08)', border: '1px solid var(--danger)', color: 'var(--danger)', fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, textTransform: 'none' }}>
            🔒 Mode Lihat (Read-Only): Hanya akun Editor yang dapat mengedit data unit ini.
          </div>
        )}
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
                <span>⚪</span> Not Warranty
              </span>
            )}
          </div>
        </div>

        {/* ========================================================================= */}
        {/* SECTION 1: ⚙️ INFORMASI MESIN & GARANSI                                   */}
        {/* ========================================================================= */}
        <div
          style={{
            padding: '12px 14px',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: 'var(--accent, #2563eb)',
              borderBottom: '1px solid var(--border)',
              paddingBottom: 4,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span>⚙️ Informasi Mesin &amp; Garansi</span>
          </div>

          {/* Baris 1: Model Unit, Serial Number, Product Family (1 baris saja) */}
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr 1fr', gap: 10 }}>
            {/* Model Unit */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Model Unit *</label>
              <AutoCompleteInput
                value={formValues.model ?? unitModel}
                suggestions={modelSuggestions}
                onChange={(val) => {
                  setFormValue('model', val)
                  const inferred = inferProductFamily(val, formValues.serial ?? unitSerial, formValues.customerName)
                  if (inferred) {
                    setFormValue('productFamily', inferred)
                    if (formValues.serviceBasis === 'hm') {
                      const defProfile = getFamilyWorkProfile(inferred)
                      setFormValue('hoursPerDay', String(defProfile.hoursPerDay))
                      setFormValue('daysPerWeek', String(defProfile.daysPerWeek))
                    }
                  }
                }}
                placeholder="e.g. M9540, PC200-8"
                style={{ width: '100%', padding: '6px 10px', fontSize: 13, borderRadius: 6, border: '1px solid #cbd5e1', background: '#ffffff', color: '#1e293b' }}
              />
            </div>

            {/* Serial Number */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Serial Number *</label>
              <AutoCompleteInput
                value={formValues.serial ?? unitSerial}
                suggestions={serialSuggestions}
                onChange={(val) => setFormValue('serial', val)}
                placeholder="e.g. 12345"
                style={{ width: '100%', padding: '6px 10px', fontSize: 13, borderRadius: 6, border: '1px solid #cbd5e1', background: '#ffffff', color: '#1e293b' }}
              />
            </div>

            {/* Product Family */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Product Family</label>
              <AutoCompleteInput
                value={formValues.productFamily ?? ''}
                suggestions={productFamilySuggestions}
                onChange={(val) => setFormValue('productFamily', val)}
                placeholder="e.g. Kubota, Excavator"
                style={{ width: '100%', padding: '6px 10px', fontSize: 13, borderRadius: 6, border: '1px solid #cbd5e1', background: '#ffffff', color: '#1e293b' }}
              />
            </div>
          </div>

          {/* Basis Service */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Basis Service</label>
            <select
              className="select small"
              style={{ width: '100%', height: 36 }}
              value={formValues.serviceBasis || 'time'}
              onChange={(e) => {
                const sb = e.target.value
                setFormValue('serviceBasis', sb)
                if (sb === 'hm') {
                  const fam = formValues.productFamily || inferProductFamily(formValues.model || unitModel, formValues.serial || unitSerial)
                  const defProfile = getFamilyWorkProfile(fam)
                  if (!formValues.hoursPerDay) {
                    setFormValue('hoursPerDay', String(defProfile.hoursPerDay))
                  }
                  if (!formValues.daysPerWeek) {
                    setFormValue('daysPerWeek', String(defProfile.daysPerWeek))
                  }
                }
              }}
            >
              <option value="time">⏱️ Waktu Kalender</option>
              <option value="hm">⚙️ Hour Meter (HM)</option>
              <option value="manual">🖐️ Manual</option>
            </select>
          </div>

          {/* Laju Jam Kerja Unit (Proyeksi Hour Meter) - berada tepat di bawah Basis Servis, HANYA terbuka jika pilih HM, jika Waktu autohide */}
          {formValues.serviceBasis === 'hm' && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--panel-2)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>⏱️</span> Laju Jam Kerja Unit (Proyeksi Hour Meter)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 10 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Jam Kerja / Hari</label>
                  <input
                    type="number"
                    min="1"
                    max="24"
                    className="input small"
                    style={{ width: '100%', height: 36 }}
                    placeholder="default: 7"
                    value={formValues.hoursPerDay ?? ''}
                    onChange={(e) => setFormValue('hoursPerDay', e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Hari Kerja / Minggu</label>
                  <input
                    type="number"
                    min="1"
                    max="7"
                    className="input small"
                    style={{ width: '100%', height: 36 }}
                    placeholder="default: 6"
                    value={formValues.daysPerWeek ?? ''}
                    onChange={(e) => setFormValue('daysPerWeek', e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Kolom Tanggal, Garansi, HM, Status, & Catatan */}
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 10 }}>
            {/* Tanggal Delivery (langsung kolom ganti tanggal) */}
            <DateField
              label="Tanggal Delivery"
              icon="🚚"
              value={formValues.deliveryDate}
              onChange={(val) => handleDeliveryChange(val)}
            />

            {/* Start Warranty (langsung kolom ganti tanggal) */}
            <DateField
              label="Start Warranty"
              icon="🛡️"
              value={formValues.warrantyStartDate}
              onChange={(val) => handleWarrantyStartChange(val)}
            />

            {/* End Warranty (langsung kolom ganti tanggal) */}
            <DateField
              label="End Warranty"
              icon="🛡️"
              value={formValues.warrantyEndDate}
              onChange={(val) => setFormValue('warrantyEndDate', val)}
              statusBadge={endWarrantyStatusBadge}
            />

            {/* Status Garansi */}
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--panel-2)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>🛡️</span> Status Garansi
              </label>
              <select
                className="select small"
                style={{ width: '100%', height: 36 }}
                value={isWarrantyActive ? 'warranty' : 'out_of_warranty'}
                onChange={(e) => handleWarrantyStatusChange(e.target.value as any)}
              >
                <option value="warranty">🛡️ Warranty (Masa Garansi Aktif)</option>
                <option value="out_of_warranty">⚪ Not Warranty (Garansi Berakhir / Non-Garansi)</option>
              </select>
              <div style={{ fontSize: 10.5, color: isWarrantyActive ? 'var(--good, #10b981)' : 'var(--muted)', fontWeight: 600 }}>
                {isWarrantyActive
                  ? `🛡️ Aktif s/d ${formValues.warrantyEndDate ? fmt(formValues.warrantyEndDate) : '-'}`
                  : `⚪ Not Warranty ${formValues.warrantyEndDate ? `(Berakhir ${fmt(formValues.warrantyEndDate)})` : ''}`}
              </div>
            </div>

            {/* Hour Meter (HM) & Tanggal Update HM */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Hour Meter (HM)</label>
                <input
                  type="number"
                  min="0"
                  className="input small"
                  style={{ width: '100%', height: 36 }}
                  placeholder="0"
                  value={formValues.hm ?? ''}
                  onChange={(e) => setFormValue('hm', e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Tanggal Update HM</label>
                <input
                  type="date"
                  className="input small"
                  style={{ width: '100%', height: 36 }}
                  value={formValues.hmUpdatedAt ?? ''}
                  onChange={(e) => setFormValue('hmUpdatedAt', e.target.value)}
                />
              </div>
            </div>

            {/* Status Unit Operasional */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Status Unit Operasional</label>
              <select
                className="select small"
                style={{ width: '100%', height: 36 }}
                value={formValues.status || 'active'}
                onChange={(e) => setFormValue('status', e.target.value)}
              >
                {Object.entries(UNIT_STATUS_MAP).map(([key, info]) => (
                  <option key={key} value={key}>
                    {info.icon} {info.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Catatan Unit */}
            <div style={{ gridColumn: isMobile ? 'span 1' : 'span 2', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Catatan Unit</label>
              <textarea
                className="input small"
                rows={2}
                style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit' }}
                placeholder="Catatan tambahan tentang unit (opsional)"
                value={formValues.notes ?? ''}
                onChange={(e) => setFormValue('notes', e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* SECTION 2: 🏢 INFORMASI CUSTOMER & LOKASI SITE                             */}
        {/* ========================================================================= */}
        <div
          style={{
            padding: '12px 14px',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: 'var(--accent, #2563eb)',
              borderBottom: '1px solid var(--border)',
              paddingBottom: 4,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span>🏢 Informasi Customer &amp; Lokasi Site</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Customer</label>
              <AutoCompleteInput
                value={formValues.customerName ?? ''}
                suggestions={customerNameSuggestions}
                onChange={(val) => setFormValue('customerName', val)}
                placeholder="Nama perusahaan customer"
                style={{ width: '100%', padding: '6px 10px', fontSize: 13, borderRadius: 6, border: '1px solid #cbd5e1', background: '#ffffff', color: '#1e293b' }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Kode / Alias Customer</label>
              <input
                type="text"
                className="input small"
                style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6 }}
                placeholder="e.g. UTR, PPA"
                value={formValues.customerCode ?? ''}
                onChange={(e) => setFormValue('customerCode', e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Contact PIC</label>
              <input
                type="text"
                className="input small"
                style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6 }}
                placeholder="Nama penanggung jawab"
                value={formValues.customerContact ?? ''}
                onChange={(e) => setFormValue('customerContact', e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>Telepon</label>
              <input
                type="text"
                className="input small"
                style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6 }}
                placeholder="e.g. 0821-4315-9596"
                value={formValues.customerPhone ?? ''}
                onChange={(e) => setFormValue('customerPhone', e.target.value)}
              />
            </div>

            {/* Lokasi (Lokasi Aktual & Zona Wilayah digabung jadi 1 dengan Nama = Lokasi) */}
            <div style={{ gridColumn: isMobile ? 'span 1' : 'span 2', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>📍</span> Lokasi
              </label>
              <AutoCompleteInput
                value={formValues.location}
                suggestions={[
                  ...[custLocation, siteGeoLoc].filter((x): x is string => !!x && !locationSuggestions.some((s) => s.toLowerCase() === x.toLowerCase())),
                  ...locationSuggestions,
                  ...areaZoneSuggestions.filter((z) => !locationSuggestions.some((s) => s.toLowerCase() === z.toLowerCase())),
                ]}
                onChange={(val) => {
                  setFormValue('location', val)
                  setFormValue('areaZone', val)
                }}
                placeholder="Ketik lokasi unit (e.g. Bangka)..."
                style={{ width: '100%', padding: '6px 10px', fontSize: 13, borderRadius: 6, border: '1px solid #cbd5e1', background: '#ffffff', color: '#1e293b' }}
              />
            </div>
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
              label: 'Lokasi',
              oldVal: originalUnit.location?.trim() || '(Kosong)',
              newVal: formValues.location.trim() || '(Dikosongkan)',
              icon: '📍',
            })
          }
          if ((formValues.model || '') !== (originalUnit.model || '')) {
            changes.push({
              label: 'Model Unit',
              oldVal: originalUnit.model || '(Kosong)',
              newVal: formValues.model || '(Kosong)',
              icon: '🚜',
            })
          }
          if ((formValues.serial || '').toUpperCase() !== (originalUnit.serial || '').toUpperCase()) {
            changes.push({
              label: 'Serial Number',
              oldVal: originalUnit.serial || '(Kosong)',
              newVal: formValues.serial || '(Kosong)',
              icon: '🔢',
            })
          }
          if ((formValues.productFamily || '').trim() !== (originalUnit.productFamily || '').trim()) {
            changes.push({
              label: 'Product Family',
              oldVal: originalUnit.productFamily?.trim() || '(Kosong)',
              newVal: (formValues.productFamily || '').trim() || '(Dikosongkan)',
              icon: '🏷️',
            })
          }
          if (Number(formValues.hm) !== Number(originalUnit.hm)) {
            changes.push({
              label: 'Hour Meter',
              oldVal: String(originalUnit.hm ?? 0),
              newVal: String(formValues.hm ?? 0),
              icon: '⏱️',
            })
          }
          if ((formValues.hmUpdatedAt || '') !== (originalUnit.hmUpdatedAt || '')) {
            changes.push({
              label: 'Tanggal Update HM',
              oldVal: originalUnit.hmUpdatedAt ? fmt(originalUnit.hmUpdatedAt) : '(Kosong)',
              newVal: formValues.hmUpdatedAt ? fmt(formValues.hmUpdatedAt) : '(Kosong)',
              icon: '📅',
            })
          }
          if ((formValues.status || 'active') !== (originalUnit.status || 'active')) {
            changes.push({
              label: 'Status Unit',
              oldVal: getUnitStatusInfo(originalUnit.status).label,
              newVal: getUnitStatusInfo(formValues.status).label,
              icon: '🚦',
            })
          }
          if ((formValues.notes || '').trim() !== (originalUnit.notes || '').trim()) {
            changes.push({
              label: 'Catatan Unit',
              oldVal: originalUnit.notes?.trim() || '(Kosong)',
              newVal: (formValues.notes || '').trim() || '(Dikosongkan)',
              icon: '📝',
            })
          }
          if ((formValues.serviceBasis || 'time') !== (originalUnit.serviceBasis || 'time')) {
            const basisLabel: Record<string, string> = {
              time: 'Waktu Kalender',
              hm: 'Hour Meter',
              manual: 'Manual',
            }
            changes.push({
              label: 'Basis Service',
              oldVal: basisLabel[originalUnit.serviceBasis || 'time'] || 'Waktu Kalender',
              newVal: basisLabel[formValues.serviceBasis || 'time'] || 'Waktu Kalender',
              icon: '⚙️',
            })
          }
          if (cust) {
            if ((formValues.customerName || '') !== (cust.name || '')) {
              changes.push({
                label: 'Nama Customer',
                oldVal: cust.name || '(Kosong)',
                newVal: (formValues.customerName || '').trim() || cust.name || '(Kosong)',
                icon: '🏢',
              })
            }
            if ((formValues.customerCode || '').toUpperCase() !== (cust.code || '').toUpperCase()) {
              changes.push({
                label: 'Kode Customer',
                oldVal: cust.code || '(Kosong)',
                newVal: (formValues.customerCode || '').toUpperCase() || '(Kosong)',
                icon: '🔖',
              })
            }
            if ((formValues.customerContact || '') !== (cust.contact || '')) {
              changes.push({
                label: 'Contact PIC',
                oldVal: cust.contact || '(Kosong)',
                newVal: (formValues.customerContact || '').trim() || '(Dikosongkan)',
                icon: '👤',
              })
            }
            if ((formValues.customerPhone || '') !== (cust.phone || '')) {
              changes.push({
                label: 'Telepon Customer',
                oldVal: cust.phone || '(Kosong)',
                newVal: (formValues.customerPhone || '').trim() || '(Dikosongkan)',
                icon: '📞',
              })
            }
          }

          if (changes.length === 0) {
            return null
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
      </fieldset>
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
        textTransform: 'uppercase',
      }}
    >
      {/* Clean Single-Row Page Header with Search at the very top */}
      <div
        className="page-header"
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

        {/* Action Buttons & Search Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <ExpandableSearchFilter
            chips={searchChips}
            onChipsChange={setSearchChips}
            pendingText={searchPending}
            onPendingTextChange={setSearchPending}
            placeholder='Filter: "SWP, plan, PS2 or PS3"...'
            customers={db.customers}
            db={db}
          />
          {canEdit && (
            <button
              type="button"
              className="btn primary small"
              onClick={handleStartNew}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <span>＋</span> {isMobile ? 'Unit' : 'Tambah Unit'}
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

        {/* Mobile Action Buttons: Add Unit, Copy TSV & Export */}
        {isMobile && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {canEdit && (
              <button
                type="button"
                className="btn small primary"
                onClick={handleStartNew}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  height: 32,
                  padding: '0 8px',
                  fontSize: 11,
                  fontWeight: 700,
                }}
                title="Tambah Unit Baru"
              >
                <span>＋</span>
                <span>Unit</span>
              </button>
            )}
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
            style={{ fontWeight: 500, minWidth: 175, textTransform: 'uppercase' }}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setPage(1)
            }}
          >
            <option value="all">Semua Garansi ({warrantyCounts.all})</option>
            <option value="warranty">🛡️ Warranty ({warrantyCounts.warranty})</option>
            <option value="no-warranty">⚪ Not Warranty ({warrantyCounts.notWarranty})</option>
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
                  onClick={handleOpenBasisModal}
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
                  title="Multi-edit basis perhitungan servis (Waktu / HM)"
                >
                  <span>⚙️</span> Basis Service
                </button>
                <button
                  type="button"
                  className="btn danger small"
                  onClick={handleBulkDeleteUnits}
                  style={{
                    padding: '3px 9px',
                    fontSize: 11.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontWeight: 600,
                  }}
                  title="Hapus massal unit yang dipilih beserta seluruh jadwal servis terkait"
                >
                  <span>🗑️</span> Hapus ({selectedUnitIds.size}) Unit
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
        <div className="mobile-units-list" style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: '1 1 auto', textTransform: 'uppercase' }}>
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
                      <div
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}
                      >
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
                        <span>{cleanModel(u.model) || '-'}</span>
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
            textTransform: 'uppercase',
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
              {renderSortTh('status', 'Status Garansi', 'center')}
              {renderSortTh('fgc', 'FGC', 'center')}
              {renderSortTh('ps1', 'PS1', 'center')}
              {renderSortTh('ps2', 'PS2', 'center')}
              {renderSortTh('ps3', 'PS3', 'center')}
              {renderSortTh('deliveryDate', 'Tanggal Delivery', 'center')}
              {renderSortTh('startWarranty', 'Start Warranty', 'center')}
              {renderSortTh('endWarranty', 'End Warranty', 'center')}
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
                          >
                            {item.custCode}
                          </span>
                        )}
                        <span style={{ color: 'var(--text)', fontWeight: 600 }}>{item.custName || '-'}</span>
                      </div>
                    </td>

                    {/* Model */}
                    <td style={{ color: 'var(--text)', whiteSpace: 'nowrap', padding: '7px 12px' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span>{cleanModel(u.model) || '-'}</span>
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
                                ? `Garansi telah berakhir pada ${fmt(item.endWarranty)} (Not Warranty)`
                                : 'Tidak ada data garansi'
                            }
                          >
                            <span>⚪</span>
                            <span>Not Warranty</span>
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
      {/* MODAL 1: DATA DETAIL UNIT LENGKAP                     */}
      {/* ========================================================================= */}
      {selectedUnit && selectedUnitDetails && (
        <Modal
          title={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingRight: 16, textTransform: 'uppercase' }}>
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
                          <span>Not Warranty</span>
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
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', textTransform: 'uppercase' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                {!isEditingInModal && (
                  <>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => {
                        const isUnderWarranty = Boolean(selectedUnitDetails.endWarranty && selectedUnitDetails.endWarranty >= today)
                        const info = `*DATA DETAIL UNIT - SERVICE OPS*\nModel: ${selectedUnit.model}\nSerial Number: ${selectedUnit.serial}\nStatus Garansi: ${isUnderWarranty ? 'Warranty' : 'Not Warranty'}\nCustomer: ${selectedUnitDetails.cust?.name || '-'}\nDelivery Date: ${selectedUnit.deliveryDate ? fmt(selectedUnit.deliveryDate) : '-'}\nStart Warranty: ${selectedUnitDetails.startWarranty ? fmt(selectedUnitDetails.startWarranty) : '-'}\nEnd Warranty: ${selectedUnitDetails.endWarranty ? fmt(selectedUnitDetails.endWarranty) : '-'}\nCurrent HM: ${selectedUnit.hm || 0} HM\nLokasi Site: ${selectedUnitDetails.siteLocation}\nTotal Service Plan: ${selectedUnitDetails.plans.length} plan`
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, textTransform: 'uppercase' }}>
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
                  { full: true },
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
                          ⚪ Not Warranty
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
                      <span style={{ color: 'var(--muted)' }}>Basis Service:</span>
                      <span style={{ fontWeight: 600, color: 'var(--text)' }}>
                        {selectedUnit.serviceBasis === 'hm'
                          ? '⚙️ Hour Meter (HM)'
                          : selectedUnit.serviceBasis === 'manual'
                            ? '🖐️ Manual'
                            : '⏱️ Waktu Kalender'}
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
                      <span style={{ color: 'var(--muted)' }}>Lokasi:</span>
                      <span style={{ textAlign: 'right', maxWidth: 180, color: 'var(--text)' }}>
                        {selectedUnitDetails.siteLocation}
                      </span>
                    </div>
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
                          const isPeriodic = /^(FGC|PS1|PS2|PS3)\b/i.test(p.job || '')
                          const sapDeadline = isPeriodic ? getSapDeadline(p, selectedUnit) : ''
                          const actualEnd = (p.completionDate || p.plannedDate || '').slice(0, 10)
                          
                          // Evaluasi warna:
                          // Done -> Hijau jika <= sapDeadline + 7h, Merah jika lewat batas
                          // Planned -> Merah jika target > sapDeadline atau > today, Biru jika aman
                          let isLate = false
                          if (sapDeadline && actualEnd) {
                            const diffDays = Math.round((new Date(actualEnd).getTime() - new Date(sapDeadline).getTime()) / (1000 * 60 * 60 * 24))
                            if (diffDays > 7) isLate = true
                          }
                          const isPlannedExceeded = p.status !== 'done' && ((sapDeadline && p.plannedDate > sapDeadline) || p.plannedDate < today)
                          const isOver = isPlannedExceeded

                          return (
                            <tr key={p.id}>
                              <td style={{ textAlign: 'center', color: 'var(--muted)' }}>{idx + 1}</td>
                              <td style={{ color: 'var(--text)' }}>
                                <span
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: 4,
                                    background: isPeriodic ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : 'rgba(255,255,255,0.06)',
                                    color: isPeriodic ? 'var(--accent, #2563eb)' : 'var(--muted)',
                                    fontWeight: 700
                                  }}
                                >
                                  {p.job}
                                </span>
                              </td>
                              <td>
                                {p.status === 'done' ? (
                                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                                    <span style={{ color: isLate ? 'var(--danger, #ef4444)' : 'var(--good, #22c55e)', fontWeight: 800, fontSize: 13 }}>
                                      {isLate ? '❌ Selesai: ' : '✅ Selesai: '}{fmt(actualEnd)}
                                    </span>
                                    {sapDeadline && (
                                      <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                                        SLA SAP: {fmt(sapDeadline)} {isLate ? '(Telat)' : '(Tepat)'}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                                    <span style={{ color: isPlannedExceeded ? 'var(--danger, #ef4444)' : 'var(--accent, #2563eb)', fontWeight: 700, fontSize: 13 }}>
                                      🎯 {fmt(p.plannedDate)} {isPlannedExceeded && '⚠️'}
                                    </span>
                                    {sapDeadline && (
                                      <span style={{ fontSize: 10.5, color: isPlannedExceeded ? 'var(--danger, #ef4444)' : 'var(--muted)' }}>
                                        Batas SAP: {fmt(sapDeadline)}
                                      </span>
                                    )}
                                  </div>
                                )}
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
              <div>
                {canEdit && typeof editingUnit === 'object' && editingUnit !== null && (
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => {
                      const u = editingUnit as Unit
                      setEditingUnit(null)
                      handleDeleteUnit(u)
                    }}
                    style={{ color: 'var(--danger, #ef4444)' }}
                  >
                    🗑️ Hapus Unit
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button type="button" className="btn ghost small" onClick={() => setEditingUnit(null)}>
                  {canEdit ? 'Batal' : 'Tutup'}
                </button>
                {canEdit ? (
                  <button type="button" className="btn primary small" onClick={handleSaveUnit}>
                    💾 Simpan Perubahan
                  </button>
                ) : (
                  <span style={{ fontSize: 12, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    🔒 Mode Lihat
                  </span>
                )}
              </div>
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
            { full: true },
          )}
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2B: TAMBAH UNIT BARU                            */}
      {/* ========================================================================= */}
      {editingUnit === 'new' && (
        <Modal
          title="＋ Tambah Unit Baru"
          width={660}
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, textTransform: 'uppercase' }}>
            {/* Bagian Customer & Lokasi */}
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1.2fr 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Customer Pemilik Unit *
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type="text"
                    className="input small"
                    style={{
                      width: '100%',
                      background: '#ffffff',
                      color: '#1e293b',
                      border: '1px solid #cbd5e1',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 13,
                    }}
                    placeholder="Ketik nama atau pilih customer..."
                    value={customerSearchText}
                    onChange={(e) => {
                      const txt = e.target.value
                      setCustomerSearchText(txt)
                      const match = db.customers.find(
                        (c) =>
                          c.name.toLowerCase() === txt.toLowerCase() ||
                          getCustomerCode(c.name, c.code).toLowerCase() === txt.toLowerCase() ||
                          c.name.toLowerCase().includes(txt.toLowerCase()),
                      )
                      setUnitForm((prev) => ({
                        ...prev,
                        customerId: match ? match.id : '',
                        location: match?.location ? match.location : prev.location,
                      }))
                    }}
                    onFocus={() => setCustomerSuggestOpen(true)}
                    onClick={() => setCustomerSuggestOpen(true)}
                    onBlur={() => setTimeout(() => setCustomerSuggestOpen(false), 250)}
                  />
                  {customerSuggestOpen && (
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        maxHeight: 220,
                        overflowY: 'auto',
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 6,
                        zIndex: 110,
                        boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
                      }}
                    >
                      {db.customers
                        .filter(
                          (c) =>
                            !customerSearchText ||
                            c.name.toLowerCase().includes(customerSearchText.toLowerCase()) ||
                            getCustomerCode(c.name, c.code).toLowerCase().includes(customerSearchText.toLowerCase()),
                        )
                        .slice(0, 15)
                        .map((c) => {
                          const isSelected = unitForm.customerId === c.id
                          return (
                            <div
                              key={c.id}
                              style={{
                                padding: '7px 10px',
                                cursor: 'pointer',
                                fontSize: 13,
                                borderBottom: '1px solid #f1f5f9',
                                background: isSelected ? '#eff6ff' : '#ffffff',
                                color: '#1e293b',
                              }}
                              onMouseEnter={(e) => {
                                if (!isSelected) e.currentTarget.style.background = '#eff6ff'
                              }}
                              onMouseLeave={(e) => {
                                if (!isSelected) e.currentTarget.style.background = '#ffffff'
                              }}
                              onMouseDown={() => {
                                setCustomerSearchText(c.name)
                                setUnitForm((prev) => ({
                                  ...prev,
                                  customerId: c.id,
                                  location: c.location || prev.location || '',
                                }))
                                setCustomerSuggestOpen(false)
                              }}
                            >
                              <div style={{ fontWeight: 600, color: '#1e293b' }}>{c.name}</div>
                              <div style={{ fontSize: 11, color: '#64748b' }}>
                                Kode: {getCustomerCode(c.name, c.code)} {c.location ? `• 📍 ${c.location}` : ''}
                              </div>
                            </div>
                          )
                        })}
                      {customerSearchText && db.customers.filter(
                        (c) =>
                          c.name.toLowerCase().includes(customerSearchText.toLowerCase()) ||
                          getCustomerCode(c.name, c.code).toLowerCase().includes(customerSearchText.toLowerCase()),
                      ).length === 0 && (
                        <div style={{ padding: '8px 10px', color: '#2563eb', fontSize: 12, fontWeight: 600, background: '#ffffff' }}>
                          ✨ Buat Customer Baru: "{customerSearchText.toUpperCase()}"
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {unitForm.customerId ? (
                  <div style={{ fontSize: 11, color: 'var(--accent, #2563eb)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>👤 Customer Terdaftar: <strong>{db.customers.find((c) => c.id === unitForm.customerId)?.name}</strong> ({getCustomerCode(db.customers.find((c) => c.id === unitForm.customerId)?.name || '', db.customers.find((c) => c.id === unitForm.customerId)?.code)})</span>
                  </div>
                ) : customerSearchText.trim() ? (
                  <div style={{ fontSize: 11, color: 'var(--accent, #2563eb)', marginTop: 4, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>✨ Customer Baru akan dibuat otomatis</span>
                    <button
                      type="button"
                      className="btn ghost small"
                      style={{ fontSize: 10, padding: '1px 6px', color: 'var(--accent, #2563eb)' }}
                      onClick={() => setShowCustExtra(!showCustExtra)}
                    >
                      {showCustExtra ? '▲ Sembunyikan Kontak' : '▼ + Kontak/PIC Customer'}
                    </button>
                  </div>
                ) : null}
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Lokasi Site / Operasional
                </label>
                {(() => {
                  const activeCust = unitForm.customerId
                    ? db.customers.find((c) => c.id === unitForm.customerId)
                    : db.customers.find(
                        (c) =>
                          c.name.toLowerCase() === customerSearchText.trim().toLowerCase() ||
                          getCustomerCode(c.name, c.code).toLowerCase() === customerSearchText.trim().toLowerCase(),
                      )
                  const custLoc = activeCust?.location?.trim() || ''
                  const prioritizedSuggestions = custLoc
                    ? [custLoc, ...locationSuggestions.filter((s) => s.toLowerCase() !== custLoc.toLowerCase())]
                    : locationSuggestions

                  return (
                    <>
                      <AutoCompleteInput
                        value={unitForm.location}
                        suggestions={prioritizedSuggestions}
                        onChange={(val) => setUnitForm((prev) => ({ ...prev, location: val }))}
                        placeholder={custLoc ? `Rekomendasi: ${custLoc}` : 'Pilih atau ketik lokasi / site operasional...'}
                        className="input small"
                        style={{
                          width: '100%',
                          background: '#ffffff',
                          color: '#1e293b',
                          border: '1px solid #cbd5e1',
                          borderRadius: 6,
                          padding: '7px 10px',
                          fontSize: 13,
                        }}
                      />
                      {custLoc ? (
                        <div style={{ fontSize: 11, color: 'var(--accent, #2563eb)', marginTop: 4, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span>📍 Rekomendasi Lokasi Customer: <strong>{custLoc}</strong></span>
                          {unitForm.location.trim().toLowerCase() !== custLoc.toLowerCase() && (
                            <button
                              type="button"
                              className="btn ghost small"
                              style={{ fontSize: 10, padding: '1px 6px', color: 'var(--accent, #2563eb)' }}
                              onClick={() => setUnitForm((prev) => ({ ...prev, location: custLoc }))}
                            >
                              Gunakan
                            </button>
                          )}
                        </div>
                      ) : null}
                    </>
                  )
                })()}
              </div>
            </div>

            {/* Input Opsional Detail Customer Baru */}
            {showCustExtra && !unitForm.customerId && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, padding: '8px 10px', background: '#f8fafc', borderRadius: 6, border: '1px dashed #cbd5e1' }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>Kode / Alias Customer</label>
                  <input
                    type="text"
                    className="input small"
                    style={{
                      width: '100%',
                      background: '#ffffff',
                      color: '#1e293b',
                      border: '1px solid #cbd5e1',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 13,
                    }}
                    placeholder={getCustomerCode(customerSearchText || 'CUST')}
                    value={unitForm.customerCode || ''}
                    onChange={(e) => setUnitForm((prev) => ({ ...prev, customerCode: e.target.value }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>PIC / Kontak Customer</label>
                  <input
                    type="text"
                    className="input small"
                    style={{
                      width: '100%',
                      background: '#ffffff',
                      color: '#1e293b',
                      border: '1px solid #cbd5e1',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 13,
                    }}
                    placeholder="Nama penanggung jawab"
                    value={unitForm.customerContact || ''}
                    onChange={(e) => setUnitForm((prev) => ({ ...prev, customerContact: e.target.value }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>No. Telepon / HP</label>
                  <input
                    type="text"
                    className="input small"
                    style={{
                      width: '100%',
                      background: '#ffffff',
                      color: '#1e293b',
                      border: '1px solid #cbd5e1',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 13,
                    }}
                    placeholder="0812xxxxxxxx"
                    value={unitForm.customerPhone || ''}
                    onChange={(e) => setUnitForm((prev) => ({ ...prev, customerPhone: e.target.value }))}
                  />
                </div>
              </div>
            )}

            {/* Spesifikasi Unit: Model, Serial, Product Family */}
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr 1fr', gap: 10 }}>
              <div style={{ position: 'relative' }}>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Model Unit *
                </label>
                <input
                  type="text"
                  className="input small"
                  style={{
                    width: '100%',
                    background: '#ffffff',
                    color: '#1e293b',
                    border: '1px solid #cbd5e1',
                    borderRadius: 6,
                    padding: '7px 10px',
                    fontSize: 13,
                  }}
                  placeholder="e.g. M8540, L4018, FD30"
                  value={unitForm.model}
                  onFocus={() => setModelSuggestOpen(true)}
                  onClick={() => setModelSuggestOpen(true)}
                  onBlur={() => setTimeout(() => setModelSuggestOpen(false), 250)}
                  onChange={(e) => {
                    const val = e.target.value
                    setUnitForm((prev) => ({
                      ...prev,
                      model: val,
                    }))
                  }}
                />
                {modelSuggestOpen && (() => {
                  const q = (unitForm.model || '').trim().toLowerCase()
                  const filtered = modelSuggestions
                    .filter((m) => !q || m.toLowerCase().includes(q))
                    .slice(0, 15)

                  return (
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        maxHeight: 220,
                        overflowY: 'auto',
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 6,
                        zIndex: 110,
                        boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
                      }}
                    >
                      {filtered.length > 0 ? (
                        filtered.map((m) => {
                          const isSelected = unitForm.model.trim().toLowerCase() === m.toLowerCase()
                          const inferred = inferProductFamily(m, '', '')
                          return (
                            <div
                              key={m}
                              style={{
                                padding: '7px 10px',
                                cursor: 'pointer',
                                fontSize: 13,
                                fontWeight: 600,
                                color: '#1e293b',
                                borderBottom: '1px solid #f1f5f9',
                                background: isSelected ? '#eff6ff' : '#ffffff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                              }}
                              onMouseEnter={(e) => {
                                if (!isSelected) e.currentTarget.style.background = '#eff6ff'
                              }}
                              onMouseLeave={(e) => {
                                if (!isSelected) e.currentTarget.style.background = '#ffffff'
                              }}
                              onMouseDown={() => {
                                setUnitForm((prev) => ({
                                  ...prev,
                                  model: m,
                                  productFamily: prev.productFamily || inferred,
                                }))
                                setModelSuggestOpen(false)
                              }}
                            >
                              <span>{m}</span>
                              {inferred && (
                                <span style={{ fontSize: 10, fontWeight: 500, color: '#64748b', background: '#f1f5f9', padding: '1px 6px', borderRadius: 4 }}>
                                  {inferred}
                                </span>
                              )}
                            </div>
                          )
                        })
                      ) : (
                        <div style={{ padding: '8px 10px', color: '#2563eb', fontSize: 12, fontWeight: 600, background: '#ffffff' }}>
                          ✨ Model Baru: "{unitForm.model.toUpperCase()}"
                        </div>
                      )}
                    </div>
                  )
                })()}
              </div>

              <div style={{ position: 'relative' }}>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Serial Number (SN) *
                </label>
                <input
                  type="text"
                  className="input small"
                  style={{
                    width: '100%',
                    fontFamily: 'var(--mono, monospace)',
                    background: '#ffffff',
                    color: '#1e293b',
                    border: '1px solid #cbd5e1',
                    borderRadius: 6,
                    padding: '7px 10px',
                    fontSize: 13,
                  }}
                  placeholder="e.g. 52189, M8540-1092"
                  value={unitForm.serial}
                  onFocus={() => setSerialSuggestOpen(true)}
                  onClick={() => setSerialSuggestOpen(true)}
                  onBlur={() => setTimeout(() => setSerialSuggestOpen(false), 250)}
                  onChange={(e) => {
                    const sn = e.target.value
                    setUnitForm((prev) => ({
                      ...prev,
                      serial: sn,
                    }))
                  }}
                />
                {serialSuggestOpen && (() => {
                  const q = (unitForm.serial || '').trim().toLowerCase()
                  const filtered = serialSuggestions
                    .filter((s) => !q || s.toLowerCase().includes(q))
                    .slice(0, 15)

                  return (
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        maxHeight: 220,
                        overflowY: 'auto',
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 6,
                        zIndex: 110,
                        boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
                      }}
                    >
                      {filtered.length > 0 ? (
                        filtered.map((s) => {
                          const isSelected = unitForm.serial.trim().toLowerCase() === s.toLowerCase()
                          const matchUnit = db.units.find((u) => u.serial.toLowerCase() === s.toLowerCase())
                          return (
                            <div
                              key={s}
                              style={{
                                padding: '7px 10px',
                                cursor: 'pointer',
                                fontSize: 13,
                                fontWeight: 600,
                                fontFamily: 'var(--mono, monospace)',
                                color: '#1e293b',
                                borderBottom: '1px solid #f1f5f9',
                                background: isSelected ? '#eff6ff' : '#ffffff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                              }}
                              onMouseEnter={(e) => {
                                if (!isSelected) e.currentTarget.style.background = '#eff6ff'
                              }}
                              onMouseLeave={(e) => {
                                if (!isSelected) e.currentTarget.style.background = '#ffffff'
                              }}
                              onMouseDown={() => {
                                setUnitForm((prev) => ({
                                  ...prev,
                                  serial: s,
                                  model: matchUnit?.model || prev.model,
                                  productFamily: matchUnit?.productFamily || prev.productFamily,
                                  location: matchUnit?.location || prev.location,
                                }))
                                setSerialSuggestOpen(false)
                              }}
                            >
                              <span>{s}</span>
                              {matchUnit?.model && (
                                <span style={{ fontSize: 10, fontWeight: 500, color: '#64748b', background: '#f1f5f9', padding: '1px 6px', borderRadius: 4 }}>
                                  {matchUnit.model}
                                </span>
                              )}
                            </div>
                          )
                        })
                      ) : (
                        <div style={{ padding: '8px 10px', color: '#2563eb', fontSize: 12, fontWeight: 600, background: '#ffffff' }}>
                          ✨ Serial Baru: "{unitForm.serial.toUpperCase()}"
                        </div>
                      )}
                    </div>
                  )
                })()}
              </div>

              <div style={{ position: 'relative' }}>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Product Family
                </label>
                <input
                  type="text"
                  className="input small"
                  style={{
                    width: '100%',
                    background: '#ffffff',
                    color: '#1e293b',
                    border: '1px solid #cbd5e1',
                    borderRadius: 6,
                    padding: '7px 10px',
                    fontSize: 13,
                  }}
                  placeholder="Klik untuk pilih rekomendasi..."
                  value={unitForm.productFamily}
                  onFocus={() => setPfSuggestOpen(true)}
                  onClick={() => setPfSuggestOpen(true)}
                  onBlur={() => setTimeout(() => setPfSuggestOpen(false), 250)}
                  onChange={(e) => setUnitForm((prev) => ({ ...prev, productFamily: e.target.value }))}
                />
                {pfSuggestOpen && (() => {
                  const recommendedPf = (unitForm.model || unitForm.serial)
                    ? inferProductFamily(unitForm.model, unitForm.serial, customerSearchText)
                    : ''
                  const q = (unitForm.productFamily || '').trim().toLowerCase()
                  const otherFamilies = productFamilySuggestions.filter(
                    (p) => (!recommendedPf || p.toLowerCase() !== recommendedPf.toLowerCase()) && (!q || p.toLowerCase().includes(q)),
                  )
                  return (
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        maxHeight: 220,
                        overflowY: 'auto',
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 6,
                        zIndex: 110,
                        boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
                      }}
                    >
                      {recommendedPf && (
                        <div
                          style={{
                            padding: '8px 10px',
                            cursor: 'pointer',
                            background: '#eff6ff',
                            borderBottom: '1px solid #bfdbfe',
                          }}
                          onMouseDown={() => {
                            setUnitForm((prev) => ({ ...prev, productFamily: recommendedPf }))
                            setPfSuggestOpen(false)
                          }}
                        >
                          <div style={{ fontSize: 10, fontWeight: 700, color: '#1d4ed8' }}>
                            ⭐ REKOMENDASI {unitForm.model ? `(Model ${unitForm.model})` : ''}
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: '#1e40af' }}>
                            {recommendedPf}
                          </div>
                        </div>
                      )}
                      <div style={{ padding: '5px 10px', fontSize: 10, fontWeight: 700, color: '#64748b', background: '#f8fafc', borderBottom: '1px solid #f1f5f9' }}>
                        PILIH DARI MATRIKS SERVIS:
                      </div>
                      {otherFamilies.map((pf) => {
                        const isSelected = unitForm.productFamily === pf
                        return (
                          <div
                            key={pf}
                            style={{
                              padding: '7px 10px',
                              cursor: 'pointer',
                              fontSize: 12,
                              fontWeight: 600,
                              color: '#1e293b',
                              borderBottom: '1px solid #f1f5f9',
                              background: isSelected ? '#eff6ff' : '#ffffff',
                            }}
                            onMouseEnter={(e) => {
                              if (!isSelected) e.currentTarget.style.background = '#eff6ff'
                            }}
                            onMouseLeave={(e) => {
                              if (!isSelected) e.currentTarget.style.background = '#ffffff'
                            }}
                            onMouseDown={() => {
                              setUnitForm((prev) => ({ ...prev, productFamily: pf }))
                              setPfSuggestOpen(false)
                            }}
                          >
                            {pf}
                          </div>
                        )
                      })}
                    </div>
                  )
                })()}
              </div>
            </div>

            {/* Basis Service & Proyeksi Jam Kerja */}
            <div style={{ display: 'grid', gridTemplateColumns: unitForm.serviceBasis === 'hm' ? '1.2fr 1fr 1fr' : '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Basis Service
                </label>
                <select
                  className="select small"
                  style={{ width: '100%', height: 34, background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6 }}
                  value={unitForm.serviceBasis || 'time'}
                  onChange={(e) => {
                    const sb = e.target.value as PlanBasis
                    setUnitForm((prev) => ({
                      ...prev,
                      serviceBasis: sb,
                      hoursPerDay: prev.hoursPerDay ? Number(prev.hoursPerDay) : 6,
                      daysPerWeek: prev.daysPerWeek ? Number(prev.daysPerWeek) : 6,
                    }))
                  }}
                >
                  <option value="time">⏱️ Waktu Kalender (FGC Delivery, PS1 +1 bln, PS2 +3 bln, PS3 +6 bln)</option>
                  <option value="hm">⚙️ Hour Meter (HM Matriks)</option>
                  <option value="manual">🖐️ Manual</option>
                </select>
              </div>

              {unitForm.serviceBasis === 'hm' ? (
                <>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Jam Kerja / Hari
                    </label>
                    <input
                      type="number"
                      className="input small"
                      style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6, padding: '7px 10px', fontSize: 13 }}
                      placeholder="6"
                      min={1}
                      max={24}
                      value={unitForm.hoursPerDay ?? 6}
                      onChange={(e) => setUnitForm((prev) => ({ ...prev, hoursPerDay: Number(e.target.value) || 6 }))}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Hari Kerja / Minggu
                    </label>
                    <input
                      type="number"
                      className="input small"
                      style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6, padding: '7px 10px', fontSize: 13 }}
                      placeholder="6"
                      min={1}
                      max={7}
                      value={unitForm.daysPerWeek ?? 6}
                      onChange={(e) => setUnitForm((prev) => ({ ...prev, daysPerWeek: Number(e.target.value) || 6 }))}
                    />
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', fontSize: 11, color: 'var(--muted)', paddingTop: 18 }}>
                  💡 Plan dihitung bertahap dari pekerjaan sebelumnya: FGC (Delivery), PS1 (+1 bln), PS2 (+3 bln), PS3 (+6 bln).
                </div>
              )}
            </div>

            {/* Hour Meter Aktual */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Hour Meter (HM Aktual)
                </label>
                <input
                  type="number"
                  className="input small"
                  style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6, padding: '7px 10px', fontSize: 13 }}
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
                  style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6, padding: '7px 10px', fontSize: 13 }}
                  value={unitForm.hmUpdatedAt}
                  onChange={(e) => setUnitForm({ ...unitForm, hmUpdatedAt: e.target.value })}
                />
              </div>
            </div>

            {/* Tanggal Delivery & Garansi */}
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr 1fr', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label style={{ fontSize: 12, fontWeight: 600 }}>Delivery Date</label>
                  {getEquipmentDeliveryDate(unitForm.serial) && (
                    <button
                      type="button"
                      className="btn ghost small"
                      style={{ fontSize: 10, padding: '1px 5px', color: 'var(--accent, #2563eb)' }}
                      onClick={() => {
                        const d = getEquipmentDeliveryDate(unitForm.serial)
                        if (d) {
                          setUnitForm((prev) => ({
                            ...prev,
                            deliveryDate: d,
                            warrantyStartDate: d,
                            warrantyEndDate: addMonths(d, 12),
                          }))
                        }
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
                  style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6, padding: '7px 10px', fontSize: 13 }}
                  value={unitForm.deliveryDate}
                  onChange={(e) => {
                    const val = e.target.value
                    setUnitForm((prev) => ({
                      ...prev,
                      deliveryDate: val,
                      warrantyStartDate: val || prev.warrantyStartDate,
                      warrantyEndDate: val ? addMonths(val, 12) : prev.warrantyEndDate,
                    }))
                  }}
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
                        if (ws) {
                          setUnitForm((prev) => ({
                            ...prev,
                            warrantyStartDate: ws,
                            warrantyEndDate: addMonths(ws, 12),
                          }))
                        }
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
                  style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6, padding: '7px 10px', fontSize: 13 }}
                  value={unitForm.warrantyStartDate}
                  onChange={(e) => {
                    const val = e.target.value
                    setUnitForm((prev) => ({
                      ...prev,
                      warrantyStartDate: val,
                      warrantyEndDate: val ? addMonths(val, 12) : prev.warrantyEndDate,
                    }))
                  }}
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
                  style={{ width: '100%', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6, padding: '7px 10px', fontSize: 13 }}
                  value={unitForm.warrantyEndDate}
                  onChange={(e) => setUnitForm({ ...unitForm, warrantyEndDate: e.target.value })}
                />
              </div>
            </div>

            {/* Catatan Tambahan */}
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                Catatan Tambahan Unit
              </label>
              <textarea
                className="input small"
                style={{ width: '100%', minHeight: 50, fontFamily: 'inherit', background: '#ffffff', color: '#1e293b', border: '1px solid #cbd5e1', borderRadius: 6, padding: '7px 10px', fontSize: 13 }}
                placeholder="Catatan kondisi unit, histori khusus, dsb."
                value={unitForm.notes}
                onChange={(e) => setUnitForm({ ...unitForm, notes: e.target.value })}
              />
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: TAMBAH PLAN SERVIS DARI DETAIL UNIT — pakai PlanServiceModal dari /plans */}
      {/* ========================================================================= */}
      {showAddPlanModal && selectedUnit && (
        <PlanServiceModal
          initialUnitId={selectedUnit.id}
          onClose={() => setShowAddPlanModal(false)}
        />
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
                onClick={handleOpenBasisModal}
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
                <span>⚙️</span> Basis Service
              </button>
              <button
                type="button"
                className="btn danger small"
                onClick={handleBulkDeleteUnits}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  borderRadius: 20,
                  padding: isMobile ? '4px 10px' : '5px 14px',
                  fontSize: isMobile ? 12 : 12.5,
                  fontWeight: 600,
                }}
                title="Hapus massal unit yang dipilih beserta seluruh jadwal servis terkait"
              >
                <span>🗑️</span> Hapus ({selectedUnitIds.size}) Unit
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
              <div>
                {canEdit && (
                  <button
                    type="button"
                    className="btn danger small"
                    onClick={() => {
                      setShowBulkEditModal(false)
                      handleBulkDeleteUnits()
                    }}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}
                    title="Hapus massal unit yang dipilih beserta seluruh jadwal servis terkait"
                  >
                    <span>🗑️</span> Hapus ({selectedUnits.length}) Unit
                  </button>
                )}
              </div>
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
              { full: true },
            )
          ) : (
            // Multi-Unit Edit Form (hanya kolom aman massal: Delivery, Warranty, Lokasi, Basis Servis)
            (() => {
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

                  {/* 2x2 Grid Form */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
                      gap: 12,
                    }}
                  >
                    {/* 1. Tanggal Delivery (start & end warranty ikut menyesuaikan) */}
                    <DateField
                      label="Tanggal Delivery"
                      icon="🚚"
                      value={bulkEditForm.deliveryDate}
                      onChange={(val) =>
                        setBulkEditForm((p) => ({ ...p, deliveryDate: val, warrantyStartDate: val, warrantyEndDate: val ? addMonths(val, 12) : '' }))
                      }
                      helpText="Terapkan serentak ke unit terpilih - start = delivery, end = delivery + 12 bulan"
                    />

                    {/* 2. Start Warranty */}
                    <DateField
                      label="Start Warranty"
                      icon="🛡️"
                      value={bulkEditForm.warrantyStartDate}
                      onChange={(val) =>
                        setBulkEditForm((p) => ({ ...p, warrantyStartDate: val, warrantyEndDate: val ? addMonths(val, 12) : '' }))
                      }
                      helpText="Terapkan awal periode garansi resmi (end otomatis +12 bulan)"
                    />

                    {/* 3. End Warranty */}
                    <DateField
                      label="End Warranty"
                      icon="🛡️"
                      value={bulkEditForm.warrantyEndDate}
                      onChange={(val) => setBulkEditForm((p) => ({ ...p, warrantyEndDate: val }))}
                      helpText="Terapkan batas akhir garansi resmi"
                    />

                    {/* 4. Lokasi (gabungan lokasi aktual + zona wilayah) */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>📍</span> Lokasi
                      </label>
                      <AutoCompleteInput
                        value={bulkEditForm.location}
                        suggestions={[
                          ...locationSuggestions,
                          ...areaZoneSuggestions.filter((z) => !locationSuggestions.some((s) => s.toLowerCase() === z.toLowerCase())),
                        ]}
                        onChange={(val) => setBulkEditForm((p) => ({ ...p, location: val }))}
                        placeholder="Cari atau ketik lokasi / zona operasional..."
                        style={{ width: '100%', padding: '6px 10px', fontSize: 13, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--panel)', color: 'var(--text)' }}
                      />
                    </div>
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
                      <span>Basis Service (Opsional)</span>
                    </label>
                    <select
                      className="select"
                      style={{ fontSize: 12 }}
                      value={bulkEditForm.serviceBasis}
                      onChange={(e) => setBulkEditForm((p) => ({ ...p, serviceBasis: e.target.value as PlanBasis | '' }))}
                    >
                      <option value="">-- Pertahankan Basis Masing-Masing Unit --</option>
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
      {/* MODAL 5: MULTI-EDIT BASIS SERVIS (REDESIGNED & CLEAN)                      */}
      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* MODAL 5: ATUR BASIS PERHITUNGAN SERVIS (SIMPLE & CLEAN)                     */}
      {/* ========================================================================= */}
      {showBasisModal && (
        <Modal
          title={`⚙️ Atur Basis Service (${selectedUnits.length} Unit)`}
          width={500}
          onClose={() => setShowBasisModal(false)}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => setShowBasisModal(false)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn primary small"
                onClick={handleSaveBatchBasis}
                style={{ fontWeight: 700 }}
              >
                💾 Terapkan ke {selectedUnits.length} Unit
              </button>
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* 2 Basis Cards: Waktu & Hour Meter */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                type="button"
                onClick={() => setBatchServiceBasis('time')}
                style={{
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: batchServiceBasis === 'time' ? '2px solid var(--accent, #2563eb)' : '1px solid var(--border)',
                  background: batchServiceBasis === 'time' ? 'var(--accent-soft, rgba(37, 99, 235, 0.08))' : 'var(--panel)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text)' }}>⏱️ Waktu</div>
                <div style={{ fontSize: '11px', color: 'var(--muted)', lineHeight: 1.35 }}>
                  Hitung berkala per interval bulan dari tanggal delivery.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setBatchServiceBasis('hm')}
                style={{
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: batchServiceBasis === 'hm' ? '2px solid var(--accent, #2563eb)' : '1px solid var(--border)',
                  background: batchServiceBasis === 'hm' ? 'var(--accent-soft, rgba(37, 99, 235, 0.08))' : 'var(--panel)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text)' }}>⚙️ Hour Meter</div>
                <div style={{ fontSize: '11px', color: 'var(--muted)', lineHeight: 1.35 }}>
                  Hitung dinamis dari laju jam kerja dan matriks servis.
                </div>
              </button>
            </div>

            {/* Detail Setting HM jika Hour Meter dipilih */}
            {batchServiceBasis === 'hm' && (
              <div
                style={{
                  padding: '12px 14px',
                  background: 'var(--panel-2)',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text)' }}>
                  ⚙️ Pengaturan Kecepatan Operasi Unit
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                      Jam Kerja / Hari
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      className="input"
                      value={batchHoursPerDay}
                      onChange={(e) => setBatchHoursPerDay(e.target.value)}
                      placeholder="Contoh: 7"
                      style={{ fontSize: '12px' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                      Hari Kerja / Minggu
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={7}
                      className="input"
                      value={batchDaysPerWeek}
                      onChange={(e) => setBatchDaysPerWeek(e.target.value)}
                      placeholder="Contoh: 6"
                      style={{ fontSize: '12px' }}
                    />
                  </div>
                </div>

                <div style={{ fontSize: '11px', color: 'var(--muted)', lineHeight: 1.4 }}>
                  💡 Laju: <strong>{batchHoursPerDay || 7} jam/hari • {batchDaysPerWeek || 6} hari/minggu</strong> (~{(Number(batchHoursPerDay) || 7) * (Number(batchDaysPerWeek) || 6)} jam/minggu). Target interval jam kerja otomatis disesuaikan dengan matriks unit.
                </div>

                <div style={{ marginTop: 4, paddingTop: 8, borderTop: '1px dashed var(--border)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: '11.5px', color: 'var(--text)' }}>
                    <input
                      type="checkbox"
                      checked={batchAutoCalibrate}
                      onChange={(e) => setBatchAutoCalibrate(e.target.checked)}
                    />
                    <span style={{ fontWeight: 600 }}>Auto-kalibrasi laju setelah PS1 selesai (FGC → PS1)</span>
                  </label>
                  <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: 2, paddingLeft: 22 }}>
                    Saat PS1 selesai, sistem otomatis menghitung laju jam/hari riil dari tanggal & HM FGC ke PS1 untuk memproyeksikan PS2 & PS3.
                  </div>
                </div>
              </div>
            )}

            {/* Info Waktu jika Waktu dipilih */}
            {batchServiceBasis === 'time' && (
              <div style={{ padding: '10px 12px', background: 'var(--panel-2)', borderRadius: 8, border: '1px solid var(--border)', fontSize: '11.5px', color: 'var(--muted)', lineHeight: 1.45 }}>
                💡 <em>Siklus servis dihitung berkala dari tanggal delivery: FGC saat delivery, PS1 (+1 bulan), PS2 (+3 bulan), dan PS3 (+6 bulan) atau ritme bulanan unit rental.</em>
              </div>
            )}

            {/* Checkbox Penyelarasan Rencana Servis Mendatang */}
            <div style={{ paddingTop: 2 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '12px', cursor: 'pointer', fontWeight: 500, color: 'var(--text)' }}>
                <input
                  type="checkbox"
                  checked={syncFuturePlans}
                  onChange={(e) => setSyncFuturePlans(e.target.checked)}
                  style={{ accentColor: 'var(--accent, #2563eb)' }}
                />
                <span>Hitung ulang dan selaraskan otomatis tanggal rencana servis mendatang (Planned)</span>
              </label>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
