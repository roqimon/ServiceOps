import React, { useState, useMemo, useRef, useEffect } from 'react'

import { useApp } from '../useApp'

import { Unit, ServicePlan, DemandSimulation } from '../types'

import { getMatrixPartsForPlan } from '../rules'

import { copyText, notify } from '../export'

import { saveDemandSimulations } from '../db'

import { buildStockAliasMap, stockQtyFor } from '../utils/stockAlias'

import { getPartPrice } from '../utils/priceList'

export default function DemandFinder() {

  const { db } = useApp()

  // 1. Filter Multi-Variable State

  const [filterCustomer, setFilterCustomer] = useState<string>('ALL')

  const [filterSN, setFilterSN] = useState<string>('')

  const [filterModel, setFilterModel] = useState<string>('ALL')

  const [filterLocation, setFilterLocation] = useState<string>('ALL')

  const [filterZone, setFilterZone] = useState<string>('ALL')

  const [horizonDays, setHorizonDays] = useState<number>(60)

  const [activeTab, setActiveTab] = useState<'simulator' | 'saved-simulations'>('simulator')

  // Smart Search & Autocomplete State

  const [searchQuery, setSearchQuery] = useState<string>('')

  const [isSearchFocused, setIsSearchFocused] = useState<boolean>(false)

  const [selectedSuggestIndex, setSelectedSuggestIndex] = useState<number>(-1)

  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // View Mode: 'by-customer' (List per Customer dengan unit & part) atau 'by-sn' (List per SN unit)

  const [viewMode, setViewMode] = useState<'by-customer' | 'by-sn' | 'accordion'>('by-customer')

  // Filter Tambahan (Garansi, Delivery No, Pekerjaan)

  const [filterWarranty, setFilterWarranty] = useState<'ALL' | 'warranty' | 'non-warranty'>('ALL')

  const [filterJob, setFilterJob] = useState<string>('ALL')

  const [filterPartType, setFilterPartType] = useState<'ALL' | 'free' | 'paid'>('ALL')

  // Sorting State

  const [sortCol, setSortCol] = useState<'customer' | 'serial' | 'model' | 'location' | 'job' | 'date' | 'cost'>('customer')

  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  // Expanded Zones & Customer Groups (Mirip /plans by area)

  const [expandedZones, setExpandedZones] = useState<Record<string, boolean>>({})

  const [expandedCustKeys, setExpandedCustKeys] = useState<Record<string, boolean>>({})

  // Auto-fill context saat SN spesifik dicari

  const [snFleetContext, setSnFleetContext] = useState<boolean>(false)

  // 2. Accordion State per Unit (Unit ID -> boolean, DEFAULT TERTUTUP SEMUA)

  const [expandedUnitIds, setExpandedUnitIds] = useState<Record<string, boolean>>({})

  const toggleUnitAccordion = (unitId: string) => {

    setExpandedUnitIds(prev => ({

      ...prev,

      [unitId]: !prev[unitId]

    }))

  }

  const toggleAllAccordions = (expand: boolean) => {

    const newState: Record<string, boolean> = {}

    filteredUnits.forEach(u => {

      newState[u.id] = expand

    })

    setExpandedUnitIds(newState)

  }

  // 3. Commercial Simulator Parameters

  const [serviceScope, setServiceScope] = useState<'part_only' | 'part_and_service'>('part_only')

  const [discountPercent, setDiscountPercent] = useState<number>(0)

  const [laborRatePerJob, setLaborRatePerJob] = useState<number>(750000)

  // Mode Distribusi Simulasi Job untuk unit tanpa plan aktif
  // 'auto': Ikuti riwayat servis terakhir (FGC->PS1, PS1->PS2, PS2->PS3, PS3->PS1)
  // 'proportional': Bagi rata 33.33% (1/3 PS1, 1/3 PS2, 1/3 PS3)
  // 'all_ps1': Paksa semua PS1
  // 'all_ps2': Paksa semua PS2
  // 'all_ps3': Paksa semua PS3
  const [simulationJobMode, setSimulationJobMode] = useState<'proportional' | 'auto' | 'all_ps1' | 'all_ps2' | 'all_ps3'>('proportional')

  // Default Rates per Model & Job

  const [rateSettings] = useState<Record<string, Record<string, number>>>({

    'L4400': { 'PS1': 1450000, 'PS2': 2850000, 'PS3': 5400000 },

    'M9540': { 'PS1': 1950000, 'PS2': 3850000, 'PS3': 7200000 },

    'MX5100': { 'PS1': 1750000, 'PS2': 3450000, 'PS3': 6600000 },

    'L4018': { 'PS1': 1350000, 'PS2': 2650000, 'PS3': 4900000 },

    'FD30T-17': { 'PS1': 1600000, 'PS2': 3200000, 'PS3': 5900000 },

    'FD50AYT-10': { 'PS1': 2400000, 'PS2': 4800000, 'PS3': 8900000 },

    'ATEX': { 'PS1': 1200000, 'PS2': 2300000, 'PS3': 4200000 },

    'DEFAULT': { 'PS1': 1500000, 'PS2': 3000000, 'PS3': 6000000 }

  })

  // Unit-level manual override

  const [customUnitRates, setCustomUnitRates] = useState<Record<string, number>>({})

  // Helper resolusi tarif paket

  const getPackageRate = (model: string, jobStr: string, unitId: string, calculatedPartSum = 0): number => {

    if (customUnitRates[unitId] !== undefined) {

      return customUnitRates[unitId]

    }

    // Jika ada kalkulasi harga part dinamis dari price list resmi, prioritaskan harga tersebut

    if (calculatedPartSum > 0) {

      return calculatedPartSum

    }

    const cleanMod = model.toUpperCase().trim()

    const jUpper = jobStr.toUpperCase()

    let jobKey = 'PS2'

    if (jUpper.includes('PS1') || jUpper.includes('250') || jUpper.includes('200')) jobKey = 'PS1'

    else if (jUpper.includes('PS3') || jUpper.includes('1000') || jUpper.includes('1200')) jobKey = 'PS3'

    const modelRates = rateSettings[cleanMod] || rateSettings['DEFAULT']

    return modelRates[jobKey] || 3000000

  }

  // Mapping Customer ID -> Customer Object

  const customerMap = useMemo(() => {

    const map = new Map<string, { name: string; contact?: string; phone?: string; location?: string; code?: string }>()

    ;(db.customers || []).forEach(c => {

      map.set(c.id, {

        name: c.name,

        contact: c.contact,

        phone: c.phone,

        location: c.location,

        code: c.code

      })

    })

    return map

  }, [db.customers])

  // Mapping Unit ID -> Customer Name dari ServicePlan

  const unitToPlanCustomer = useMemo(() => {

    const map = new Map<string, string>()

    ;(db.servicePlans || []).forEach(p => {

      if (p.unitId && p.customerName) {

        map.set(p.unitId, p.customerName)

      }

    })

    return map

  }, [db.servicePlans])

  // Helper resolusi nama customer

  const resolveCustomerName = (u: Unit): string => {

    let name = customerMap.get(u.customerId || '')?.name || unitToPlanCustomer.get(u.id) || u.notes || 'Unknown'

    if (name.startsWith('PT ')) {

      name = name.replace('PT ', 'PT. ')

    }

    return name.trim().toUpperCase()

  }

  // Helper penentu masa garansi unit aktif vs habis

  const checkIsWarrantyActive = (unit: Unit): boolean => {

    const dlv = unit.warrantyEndDate || unit.deliveryDate

    if (!dlv) return false

    if (unit.warrantyEndDate) {

      const today = new Date().toISOString().slice(0, 10)

      return unit.warrantyEndDate >= today

    }

    const dlvDate = new Date(unit.deliveryDate!)

    const end = new Date(dlvDate)

    end.setFullYear(end.getFullYear() + 1)

    const today = new Date().toISOString().slice(0, 10)

    return end.toISOString().slice(0, 10) >= today

  }

  // Helper penentu apakah sebuah part Free vs Berbayar

  // ATURAN BAKU: Jika garansi habis (out of warranty) -> SEMUA PART BERBAYAR (tidak ada yang Free)

  const checkPartIsFree = (support?: string, job?: string, desc?: string, isWarrantyActive?: boolean): boolean => {

    if (!isWarrantyActive) return false

    const s = (support || '').toLowerCase()

    const j = (job || '').toUpperCase()

    const d = (desc || '').toLowerCase()

    if (

      s.includes('support by') ||

      s.includes('free') ||

      s.includes('bina pertiwi') ||

      s.includes('principal') ||

      s.includes('pricipal') ||

      s.includes('prinsipal') ||

      s.includes('komatsu') ||

      s.includes('kirloskar')

    ) {

      if (s.includes('ps1') && !s.includes('ps2') && !s.includes('ps3')) {

        return j.includes('PS1') || j.includes('INITIAL')

      }

      if (s.includes('ps1-ps3')) {

        return j.includes('PS1') || j.includes('PS2') || j.includes('PS3') || j.includes('INITIAL')

      }

      return true

    }

    if (s.includes('customer') || s.includes('user') || s.includes('provide by')) {

      return false

    }

    const isWarrantyPS = j.includes('PS1') || j.includes('PS2') || j.includes('PS3') || j.includes('INITIAL')

    if (isWarrantyPS && (d.includes('filter') || d.includes('element') || d.includes('cartridge'))) {

      return true

    }

    return false

  }

  // Stock lookup & Alias Map untuk evaluasi real stock cabang (PPLB)

  const stockAliasMap = useMemo(() => {

    return db.stockPplb ? buildStockAliasMap(db.stockPplb) : new Map<string, string>()

  }, [db.stockPplb])

  const getMaterialStockQty = (mat: string): number => {

    if (!mat || mat === '—' || mat === '-') return 0

    return stockQtyFor(db.stockPplb, stockAliasMap, mat)

  }

  // Handler memilih saran autocomplete

  const handleSelectSuggestion = (item: (typeof autocompleteSuggestions)[0]) => {

    if (item.payload.sn !== undefined) setFilterSN(item.payload.sn)

    if (item.payload.customer !== undefined) setFilterCustomer(item.payload.customer)

    if (item.payload.model !== undefined) setFilterModel(item.payload.model)

    if (item.payload.location !== undefined) setFilterLocation(item.payload.location)

    if (item.payload.zone !== undefined) setFilterZone(item.payload.zone)

    if (item.payload.fleetContext !== undefined) setSnFleetContext(item.payload.fleetContext)

    setSearchQuery(item.title)

    setIsSearchFocused(false)

    setSelectedSuggestIndex(-1)

  }

  // Handler Keyboard Navigation (Arrow Down, Arrow Up, Enter) pada Search Input

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {

    if (!isSearchFocused || autocompleteSuggestions.length === 0) return

    if (e.key === 'ArrowDown') {

      e.preventDefault()

      setSelectedSuggestIndex(prev => (prev < autocompleteSuggestions.length - 1 ? prev + 1 : 0))

    } else if (e.key === 'ArrowUp') {

      e.preventDefault()

      setSelectedSuggestIndex(prev => (prev > 0 ? prev - 1 : autocompleteSuggestions.length - 1))

    } else if (e.key === 'Enter') {

      e.preventDefault()

      if (selectedSuggestIndex >= 0 && selectedSuggestIndex < autocompleteSuggestions.length) {

        handleSelectSuggestion(autocompleteSuggestions[selectedSuggestIndex])

      }

    } else if (e.key === 'Escape') {

      setIsSearchFocused(false)

      setSelectedSuggestIndex(-1)

    }

  }

  // Master List untuk Dropdown Filter

  const customerList = useMemo(() => {

    const counts = new Map<string, number>()

    ;(db.units || []).forEach(u => {

      const c = resolveCustomerName(u)

      counts.set(c, (counts.get(c) || 0) + 1)

    })

    return Array.from(counts.entries())

      .map(([name, count]) => ({ name, count }))

      .sort((a, b) => b.count - a.count)

  }, [db.units, customerMap, unitToPlanCustomer])

  const modelList = useMemo(() => {

    const set = new Set<string>()

    ;(db.units || []).forEach(u => {

      if (u.model) set.add(u.model.trim())

    })

    return Array.from(set).sort()

  }, [db.units])

  const locationList = useMemo(() => {

    const set = new Set<string>()

    ;(db.units || []).forEach(u => {

      if (u.location) set.add(u.location.trim())

    })

    return Array.from(set).sort()

  }, [db.units])

  const zoneList = useMemo(() => {

    const set = new Set<string>()

    ;(db.units || []).forEach(u => {

      if (u.areaZone) set.add(u.areaZone.trim())

    })

    return Array.from(set).sort()

  }, [db.units])

  // Autocomplete Suggestions Engine

  const autocompleteSuggestions = useMemo(() => {

    const q = searchQuery.trim().toLowerCase()

    if (!q) return []

    const results: Array<{

      type: 'sn' | 'customer' | 'model' | 'location' | 'zone'

      title: string

      subtitle: string

      badge: string

      badgeColor: string

      payload: {

        customer?: string

        sn?: string

        model?: string

        location?: string

        zone?: string

        fleetContext?: boolean

      }

    }> = []

    // 1. Match SN (Priority 1)

    ;(db.units || []).forEach(u => {

      const serial = u.serial || ''

      if (serial.toLowerCase().includes(q)) {

        const cust = resolveCustomerName(u)

        results.push({

          type: 'sn',

          title: serial,

          subtitle: `${u.model || 'Unit'} • ${cust} • ${u.location || u.areaZone || 'Site'}`,

          badge: 'SN UNIT',

          badgeColor: '#0284c7',

          payload: {

            sn: serial,

            customer: 'ALL',

            model: 'ALL',

            location: 'ALL',

            zone: 'ALL',

            fleetContext: false

          }

        })

      }

    })

    // 2. Match Customer (Priority 2)

    customerList.forEach(c => {

      if (c.name.toLowerCase().includes(q)) {

        results.push({

          type: 'customer',

          title: c.name,

          subtitle: `Populasi Terdaftar: ${c.count} Unit`,

          badge: 'CUSTOMER',

          badgeColor: '#059669',

          payload: {

            customer: c.name,

            sn: '',

            model: 'ALL',

            location: 'ALL',

            zone: 'ALL'

          }

        })

      }

    })

    // 3. Match Model (Priority 3)

    modelList.forEach(m => {

      if (m.toLowerCase().includes(q)) {

        const count = (db.units || []).filter(u => (u.model || '').trim() === m).length

        results.push({

          type: 'model',

          title: m,

          subtitle: `Total Populasi Model: ${count} Unit`,

          badge: 'MODEL',

          badgeColor: '#7c3aed',

          payload: {

            model: m,

            customer: filterCustomer !== 'ALL' ? filterCustomer : 'ALL',

            sn: ''

          }

        })

      }

    })

    // 4. Match Location / Site

    locationList.forEach(loc => {

      if (loc.toLowerCase().includes(q)) {

        const count = (db.units || []).filter(u => (u.location || '').trim() === loc).length

        results.push({

          type: 'location',

          title: loc,

          subtitle: `Lokasi Operasional (${count} Unit)`,

          badge: 'LOKASI',

          badgeColor: '#d97706',

          payload: {

            location: loc,

            customer: filterCustomer !== 'ALL' ? filterCustomer : 'ALL',

            sn: ''

          }

        })

      }

    })

    // 5. Match Zone

    zoneList.forEach(z => {

      if (z.toLowerCase().includes(q)) {

        const count = (db.units || []).filter(u => (u.areaZone || '').trim() === z).length

        results.push({

          type: 'zone',

          title: z,

          subtitle: `Area Zona Pelayanan (${count} Unit)`,

          badge: 'ZONA',

          badgeColor: '#dc2626',

          payload: {

            zone: z,

            customer: filterCustomer !== 'ALL' ? filterCustomer : 'ALL',

            sn: ''

          }

        })

      }

    })

    // Batasi 8 saran paling relevan

    return results.slice(0, 8)

  }, [searchQuery, db.units, customerList, modelList, locationList, zoneList, filterCustomer, resolveCustomerName])

  // Deteksi jika user mengetik SN spesifik: dapatkan unit dan customernya

  const matchedUnitBySN = useMemo(() => {

    if (!filterSN.trim()) return null

    const q = filterSN.trim().toLowerCase()

    return (db.units || []).find(u => (u.serial || '').toLowerCase().includes(q)) || null

  }, [filterSN, db.units])

  // Filter Utama Armada Unit

  const filteredUnits = useMemo(() => {

    // Jika ada SN spesifik dan opsi 'snFleetContext' aktif: tampilkan seluruh armada customer pemilik SN tersebut

    if (matchedUnitBySN && snFleetContext) {

      const ownerCust = resolveCustomerName(matchedUnitBySN)

      return (db.units || []).filter(u => resolveCustomerName(u) === ownerCust)

    }

    return (db.units || []).filter(u => {

      const custName = resolveCustomerName(u)

      // 1. Filter Customer

      if (filterCustomer !== 'ALL' && custName !== filterCustomer) return false

      // 2. Filter Serial Number (SN)

      if (filterSN.trim()) {

        const qSn = filterSN.trim().toLowerCase()

        if (!(u.serial || '').toLowerCase().includes(qSn)) return false

      }

      // 3. Filter Model

      if (filterModel !== 'ALL' && (u.model || '').trim() !== filterModel) return false

      // 4. Filter Lokasi

      if (filterLocation !== 'ALL' && (u.location || '').trim() !== filterLocation) return false

      // 5. Filter Zona

      if (filterZone !== 'ALL' && (u.areaZone || '').trim() !== filterZone) return false

      return true

    })

  }, [db.units, filterCustomer, filterSN, filterModel, filterLocation, filterZone, matchedUnitBySN, snFleetContext, customerMap, unitToPlanCustomer])

  // Dapatkan 1 Next Scheduled Plan terdekat yang relevan untuk setiap unit (Deduplikasi per unit)

  const simulatedUnitItems = useMemo(() => {

    const list: Array<{

      unit: Unit

      customerName: string

      job: string

      jobLabel: string

      planDate: string

      isWarrantyActive: boolean

      partCostNominal: number

      laborCostNominal: number

      parts: Array<{

        material: string

        description: string

        qty: number

        uom: string

        stockQty: number

        unitPrice: number

        subtotalPrice: number

        isReady: boolean

        readyStock: boolean

        isFree: boolean

        support?: string

      }>

    }> = []

    filteredUnits.forEach((unit, unitIdx) => {

      // 1. Cari seluruh plan aktif unit yang belum done
      const unitPlans = (db.servicePlans || []).filter(p => p.unitId === unit.id && p.status !== 'done')
      unitPlans.sort((a, b) => (a.plannedDate || '').localeCompare(b.plannedDate || ''))

      // Cek apakah ada plan aktif selain FGC
      const realActivePlan = unitPlans.find(p => !p.job.toUpperCase().includes('FGC'))

      const inferredFam = (unit.productFamily || '').toLowerCase()
      const isForklift = inferredFam.includes('forklift')
      const isKubota = inferredFam.includes('kubota')

      // Pemetaan format label PS per keluarga mesin
      const getJobString = (psType: 'PS1' | 'PS2' | 'PS3'): string => {
        if (isForklift) {
          return psType === 'PS1' ? 'PS1 (200H)' : (psType === 'PS2' ? 'PS2 (600H)' : 'PS3 (1200H)')
        }
        if (isKubota) {
          return psType === 'PS1' ? 'PS1 (50H)' : (psType === 'PS2' ? 'PS2 (200H)' : 'PS3 (400H)')
        }
        return psType === 'PS1' ? 'PS1 (250H)' : (psType === 'PS2' ? 'PS2 (500H)' : 'PS3 (1000H)')
      }

      // Tentukan job yang disimulasikan sesuai mode simulasi yang dipilih user:
      let simulatedJob = getJobString('PS2')

      if (simulationJobMode === 'proportional') {
        // Distribusi proporsional 33.33% merata (1/3 PS1, 1/3 PS2, 1/3 PS3) berbasis urutan unit
        const mod = unitIdx % 3
        if (mod === 0) simulatedJob = getJobString('PS1')
        else if (mod === 1) simulatedJob = getJobString('PS2')
        else simulatedJob = getJobString('PS3')
      } else if (simulationJobMode === 'all_ps1') {
        simulatedJob = getJobString('PS1')
      } else if (simulationJobMode === 'all_ps2') {
        simulatedJob = getJobString('PS2')
      } else if (simulationJobMode === 'all_ps3') {
        simulatedJob = getJobString('PS3')
      } else if (simulationJobMode === 'auto') {
        // Mode Otomatis: ikuti siklus servis riil unit dari histori sebelumnya
        const allUnitPlans = (db.servicePlans || []).filter(p => p.unitId === unit.id)
        allUnitPlans.sort((a, b) => (b.plannedDate || '').localeCompare(a.plannedDate || ''))
        const lastPlan = allUnitPlans[0]
        const lastJob = (lastPlan?.job || '').toUpperCase()
        if (lastJob.includes('FGC') || lastJob.includes('INITIAL')) simulatedJob = getJobString('PS1')
        else if (lastJob.includes('PS1')) simulatedJob = getJobString('PS2')
        else if (lastJob.includes('PS2')) simulatedJob = getJobString('PS3')
        else simulatedJob = getJobString('PS1') // Setelah PS3 kembali ke siklus berikutnya
      }

      const isWarrantyActive = checkIsWarrantyActive(unit)
      const nowISO = new Date().toISOString()

      // Jika user memilih mode 'proportional', 'all_ps1', 'all_ps2', atau 'all_ps3',
      // prioritaskan job simulasi tersebut agar proyeksi komersial dapat dievaluasi sesuai skenario!
      let effectiveJob = simulatedJob
      if (simulationJobMode === 'auto' && realActivePlan) {
        effectiveJob = realActivePlan.job || simulatedJob
      }

      const activePlan: ServicePlan = {
        id: realActivePlan?.id || `est-${unit.id}`,
        unitId: unit.id,
        unitModel: unit.model,
        customerName: resolveCustomerName(unit),
        status: 'planned',
        job: effectiveJob,

        basis: 'hm',

        branch: unit.branch || 'PLB',

        baseDate: nowISO.split('T')[0],

        plannedDate: nowISO.split('T')[0],

        createdAt: nowISO,

        updatedAt: nowISO

      }

      const matrixParts = getMatrixPartsForPlan(db, activePlan, unit)

      const jobName = activePlan.job || 'PS2 (500H)'

      const laborCost = serviceScope === 'part_and_service' ? laborRatePerJob : 0

      // Evaluasi parts dengan harga resmi & flag isFree

      let calculatedPartSum = 0

      const resolvedParts = matrixParts.map(p => {

        const mat = p.material || '-'

        const needed = p.qty || 1

        const stock = getMaterialStockQty(mat)

        const isReady = stock >= needed

        const isFree = checkPartIsFree(p.support, jobName, p.description, isWarrantyActive)

        const unitPrice = getPartPrice(mat, p.itc)

        const subtotalPrice = unitPrice * needed

        // Hanya akumulasikan part berbayar (bukan garansi free)

        if (!isFree) {

          calculatedPartSum += subtotalPrice

        }

        return {

          material: mat,

          description: p.description || 'Komponen Asli',

          qty: needed,

          uom: p.uom || 'PC',

          stockQty: stock,

          unitPrice,

          subtotalPrice,

          isReady,

          readyStock: isReady,

          isFree,

          support: p.support

        }

      })

      const partCost = getPackageRate(unit.model, jobName, unit.id, calculatedPartSum)

      list.push({

        unit,

        customerName: resolveCustomerName(unit),

        job: jobName,

        jobLabel: realActivePlan ? (realActivePlan.job || 'Servis Berkala Terjadwal') : `Simulasi Berkala (${effectiveJob})`,

        planDate: realActivePlan?.plannedDate || `Est. ${horizonDays} hari`,

        isWarrantyActive,

        partCostNominal: partCost,

        laborCostNominal: laborCost,

        parts: resolvedParts

      })

    })

    return list

  }, [filteredUnits, db, serviceScope, laborRatePerJob, horizonDays, rateSettings, customUnitRates, simulationJobMode])

  // Filter Tambahan (Warranty, Part Type Free vs Berbayar, Job) dan Sorting

  const processedSimulatedItems = useMemo(() => {

    let result = simulatedUnitItems.slice()

    // 1. Filter Warranty / Non-Warranty presisi

    if (filterWarranty !== 'ALL') {

      result = result.filter(item => {

        return filterWarranty === 'warranty' ? item.isWarrantyActive : !item.isWarrantyActive

      })

    }

    // 2. Filter Part Type: 'free' (Part Garansi BP) vs 'paid' (Berbayar / Disediakan User)

    if (filterPartType !== 'ALL') {

      result = result

        .map(item => {

          const matchingParts = item.parts.filter(p => (filterPartType === 'free' ? p.isFree : !p.isFree))

          return {

            ...item,

            parts: matchingParts

          }

        })

        .filter(item => item.parts.length > 0)

    }

    // 3. Filter Job

    if (filterJob !== 'ALL') {

      result = result.filter(item => (item.job || '').toUpperCase().includes(filterJob.toUpperCase()))

    }

    // 3. Sorting

    result.sort((a, b) => {

      let cmp = 0

      if (sortCol === 'customer') {

        cmp = a.customerName.localeCompare(b.customerName)

      } else if (sortCol === 'serial') {

        cmp = (a.unit.serial || '').localeCompare(b.unit.serial || '')

      } else if (sortCol === 'model') {

        cmp = (a.unit.model || '').localeCompare(b.unit.model || '')

      } else if (sortCol === 'location') {

        const locA = a.unit.location || a.unit.areaZone || ''

        const locB = b.unit.location || b.unit.areaZone || ''

        cmp = locA.localeCompare(locB)

      } else if (sortCol === 'job') {

        cmp = (a.job || '').localeCompare(b.job || '')

      } else if (sortCol === 'date') {

        cmp = (a.planDate || '').localeCompare(b.planDate || '')

      } else if (sortCol === 'cost') {

        cmp = a.partCostNominal - b.partCostNominal

      }

      return sortDir === 'asc' ? cmp : -cmp

    })

    return result

  }, [simulatedUnitItems, filterWarranty, filterPartType, filterJob, sortCol, sortDir])

  // Grouping by Zone & Customer (Sesuai Struktur Visual & Desain /plans by area)

  const zoneGroups = useMemo(() => {

    const zoneMap = new Map<string, Map<string, typeof processedSimulatedItems>>()

    processedSimulatedItems.forEach(item => {

      const zoneName = item.unit?.areaZone || 'Wilayah Lainnya'

      const custName = item.customerName || 'Customer Lainnya'

      if (!zoneMap.has(zoneName)) {

        zoneMap.set(zoneName, new Map())

      }

      const custMap = zoneMap.get(zoneName)!

      if (!custMap.has(custName)) {

        custMap.set(custName, [])

      }

      custMap.get(custName)!.push(item)

    })

    return Array.from(zoneMap.entries()).map(([zoneName, custMap]) => {

      const customers = Array.from(custMap.entries()).map(([customerName, items]) => {

        const safeItems = items || []

        const readyPartsCount = safeItems.reduce((s, it) => s + (it.parts || []).filter(p => p.isReady).length, 0)

        const totalPartsCount = safeItems.reduce((s, it) => s + (it.parts || []).length, 0)

        return {

          customerName,

          items: safeItems,

          totalItems: safeItems.length,

          totalCost: safeItems.reduce((s, it) => s + (it.partCostNominal || 0), 0),

          readyPartsCount,

          totalPartsCount

        }

      })

      const totalZoneUnits = customers.reduce((s, c) => s + (c.totalItems || 0), 0)

      const totalZoneCost = customers.reduce((s, c) => s + (c.totalCost || 0), 0)

      const totalReadyParts = customers.reduce((s, c) => s + (c.readyPartsCount || 0), 0)

      return {

        zoneName,

        customers,

        totalZoneUnits,

        totalZoneCost,

        totalReadyParts

      }

    }).sort((a, b) => b.totalZoneUnits - a.totalZoneUnits)

  }, [processedSimulatedItems])

  // Flat Parts by SN (List per Part / SN untuk View Mode By SN)

  const flattenedPartsBySN = useMemo(() => {

    const list: Array<{

      serial: string

      model: string

      customerName: string

      location: string

      job: string

      planDate: string

      material: string

      description: string

      qty: number

      uom: string

      stockQty: number

      unitPrice: number

      subtotalPrice: number

      isReady: boolean

      isFree?: boolean

      isWarrantyActive?: boolean

      partCostNominal: number

    }> = []

    processedSimulatedItems.forEach(item => {

      const parts = item.parts.length > 0 ? item.parts : [{

        material: '—',

        description: 'Belum ada mapping part',

        qty: 0,

        uom: 'PC',

        stockQty: 0,

        unitPrice: 0,

        subtotalPrice: 0,

        isReady: false

      }]

      parts.forEach(p => {

        list.push({

          serial: item.unit.serial || '—',

          model: item.unit.model || '—',

          customerName: item.customerName,

          location: item.unit.location || item.unit.areaZone || '-',

          job: item.job,

          planDate: item.planDate,

          material: p.material,

          description: p.description,

          qty: p.qty,

          uom: p.uom,

          stockQty: p.stockQty,

          unitPrice: (p as any).unitPrice || 0,

          subtotalPrice: (p as any).subtotalPrice || 0,

          isReady: p.isReady,

          isFree: (p as any).isFree,

          isWarrantyActive: item.isWarrantyActive,

          partCostNominal: item.partCostNominal

        })

      })

    })

    return list

  }, [processedSimulatedItems])

  // Total Finansial

  const totalPartCost = useMemo(() => {

    return processedSimulatedItems.reduce((acc, it) => acc + it.partCostNominal, 0)

  }, [processedSimulatedItems])

  const totalLaborCost = useMemo(() => {

    return processedSimulatedItems.reduce((acc, it) => acc + it.laborCostNominal, 0)

  }, [processedSimulatedItems])

  const grossTotal = totalPartCost + totalLaborCost

  const discountAmount = Math.round(grossTotal * (discountPercent / 100))

  const netGrandTotal = grossTotal - discountAmount

  // List simulasi tersimpan dari database

  const savedSimulations: DemandSimulation[] = useMemo(() => {

    return (db.demandSimulations || []).slice().reverse()

  }, [db.demandSimulations])

  // Handler Simpan Simulasi

  const handleSaveToDatabase = () => {

    if (simulatedUnitItems.length === 0) {

      notify('Tidak ada armada unit untuk disimpan dalam simulasi', 'err')

      return

    }

    const targetCustomerName = matchedUnitBySN ? resolveCustomerName(matchedUnitBySN) : (filterCustomer !== 'ALL' ? filterCustomer : 'Customer Target')

    const newSim: DemandSimulation = {

      id: `sim-${Date.now()}`,

      branch: 'PLB',

      customerName: targetCustomerName,

      title: `Simulasi Paket Pemeliharaan (${serviceScope === 'part_only' ? 'Part Only' : 'Part + Jasa'}) - ${simulatedUnitItems.length} Unit`,

      serviceScope,

      discountPercent,

      targetHorizonDays: horizonDays,

      totalPartNominal: totalPartCost,

      totalLaborNominal: totalLaborCost,

      grandTotal: netGrandTotal,

      createdAt: new Date().toISOString(),

      updatedAt: new Date().toISOString(),

      createdBy: 'Planner / Service Team',

      units: simulatedUnitItems.map(it => ({

        unitId: it.unit.id,

        model: it.unit.model,

        serial: it.unit.serial,

        job: it.job,

        partCostNominal: it.partCostNominal,

        laborCostNominal: it.laborCostNominal,

        parts: it.parts.map(p => ({

          material: p.material,

          description: p.description,

          qty: p.qty,

          uom: p.uom

        }))

      }))

    }

    const currentList = db.demandSimulations || []

    saveDemandSimulations([...currentList, newSim])

    notify(`Simulasi penawaran untuk ${newSim.customerName} berhasil disimpan ke database!`, 'ok')

  }

  // Format Salin ke WhatsApp Penawaran Cepat

  const handleExportWhatsApp = () => {

    if (simulatedUnitItems.length === 0) {

      notify('Tidak ada unit untuk dibuatkan draft penawaran', 'err')

      return

    }

    const targetName = matchedUnitBySN ? resolveCustomerName(matchedUnitBySN) : (filterCustomer !== 'ALL' ? filterCustomer : 'Pelanggan')

    let text = `*PENAWARAN PAKET SPARE PART & SERVIS BERKALA*\n`

    text += `*PT BINA PERTIWI - CABANG PALEMBANG*\n`

    text += `---------------------------------------\n`

    text += `Kepada: *${targetName}*\n`

    text += `Skema Layanan: *${serviceScope === 'part_only' ? 'Spare Part Resmi Saja (Part Only)' : 'Spare Part Resmi + Jasa Mekanik Bersertifikat'}*\n`

    text += `Jumlah Armada: *${simulatedUnitItems.length} Unit*\n`

    text += `Jangka Waktu: *${horizonDays} Hari ke Depan*\n\n`

    text += `*KEUNGGULAN UTAMA:* \n`

    text += `🛡️ *100% Guaranteed Genuine*: Melindungi sistem mesin & hidrolik dari risiko part non-resmi.\n`

    text += `⚡ *Fast Response*: Ready Stock di Gudang Cabang Palembang (Siap Dispatch Segera).\n\n`

    text += `*RINCIAN ARMADA UNIT:*\n`

    simulatedUnitItems.slice(0, 10).forEach((it, idx) => {

      text += `${idx + 1}. ${it.unit.model} (SN: ${it.unit.serial}) - ${it.job}\n`

      text += `   Est. Paket: Rp ${it.partCostNominal.toLocaleString('id-ID')}\n`

    })

    if (simulatedUnitItems.length > 10) {

      text += `... dan ${simulatedUnitItems.length - 10} unit armada lainnya.\n`

    }

    text += `\n---------------------------------------\n`

    text += `Subtotal Paket: Rp ${grossTotal.toLocaleString('id-ID')}\n`

    if (discountPercent > 0) {

      text += `Diskon Borongan (${discountPercent}%): -Rp ${discountAmount.toLocaleString('id-ID')}\n`

    }

    text += `*TOTAL ESTIMASI INVESTASI: Rp ${netGrandTotal.toLocaleString('id-ID')}*\n`

    text += `---------------------------------------\n`

    text += `_Dibuat via ServiceOps PT Bina Pertiwi. Hubungi PSSR kami untuk booking pengiriman & ketersediaan stok._`

    copyText(text)

    notify('Draft Penawaran WhatsApp berhasil disalin! Silakan kirim ke PIC Customer.', 'ok')

  }

  // Reset Semua Filter

  const handleResetFilters = () => {

    setFilterCustomer('ALL')

    setFilterSN('')

    setFilterModel('ALL')

    setFilterLocation('ALL')

    setFilterZone('ALL')

    setFilterWarranty('ALL')

    setFilterPartType('ALL')

    setFilterJob('ALL')

    setSnFleetContext(false)

    setSearchQuery('')

  }

  return (
    <div style={{ maxWidth: 1320, margin: '0 auto', padding: '24px 20px', fontFamily: 'inherit', color: 'var(--text-main, #0f172a)' }}>
      {/* 1. HERO HEADER */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 16,
        marginBottom: 20,
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: 16,
        padding: '20px 24px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '1.4rem',
            boxShadow: '0 4px 10px rgba(2, 132, 199, 0.25)',
            color: '#fff'
          }}>
            🎯
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0, letterSpacing: '-0.02em', color: '#0f172a' }}>
                Demand Finder & Fleet Intelligence
              </h1>
              <span style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                padding: '2px 9px',
                borderRadius: 20,
                backgroundColor: '#eff6ff',
                color: '#0284c7',
                border: '1px solid #bfdbfe'
              }}>
                PLB Database (385 Unit)
              </span>
            </div>
            <p style={{ margin: '3px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
              Analisis kebutuhan spare part armada, kalkulasi nilai penawaran komersial, & ketersediaan stok cabang Palembang.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            onClick={() => setActiveTab(activeTab === 'simulator' ? 'saved-simulations' : 'simulator')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '9px 14px',
              borderRadius: 10,
              border: '1px solid #cbd5e1',
              backgroundColor: activeTab === 'saved-simulations' ? '#eff6ff' : '#ffffff',
              color: activeTab === 'saved-simulations' ? '#0284c7' : '#334155',
              fontWeight: 600,
              fontSize: '0.82rem',
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            <span>📂</span> Riwayat Tersimpan ({savedSimulations.length})
          </button>
          <button
            onClick={handleSaveToDatabase}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              backgroundColor: '#0284c7',
              color: '#ffffff',
              border: 'none',
              padding: '9px 15px',
              borderRadius: 10,
              fontWeight: 600,
              fontSize: '0.82rem',
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(2, 132, 199, 0.25)',
              transition: 'all 0.15s ease'
            }}
          >
            <span>💾</span> Simpan Simulasi
          </button>
          <button
            onClick={handleExportWhatsApp}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              backgroundColor: '#059669',
              color: '#ffffff',
              border: 'none',
              padding: '9px 15px',
              borderRadius: 10,
              fontWeight: 600,
              fontSize: '0.82rem',
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(5, 150, 105, 0.25)',
              transition: 'all 0.15s ease'
            }}
          >
            <span>📋</span> Salin Draft WA
          </button>
        </div>
      </div>

      {activeTab === 'saved-simulations' ? (
        /* TAB RIWAYAT TERSIMPAN */
        <div style={{
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 16,
          padding: 24,
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#0f172a' }}>
              📂 Daftar Simulasi Penawaran Tersimpan
            </h3>
            <button
              onClick={() => setActiveTab('simulator')}
              style={{
                fontSize: '0.8rem',
                color: '#0284c7',
                background: 'none',
                border: 'none',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              ← Kembali ke Simulator
            </button>
          </div>

          {savedSimulations.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94a3b8' }}>
              <div style={{ fontSize: '2rem', marginBottom: 8 }}>📭</div>
              <p style={{ margin: 0, fontSize: '0.9rem' }}>Belum ada simulasi yang disimpan. Buat simulasi baru di tab Simulator.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {savedSimulations.map(sim => (
                <div
                  key={sim.id}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: 12,
                    padding: '16px 20px',
                    backgroundColor: '#f8fafc',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 12,
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#0f172a' }}>
                      {sim.customerName}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 2 }}>
                      {sim.title} • {new Date(sim.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '0.72rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 700 }}>
                        Total Nilai Penawaran
                      </div>
                      <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#059669' }}>
                        Rp {sim.grandTotal.toLocaleString('id-ID')}
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setFilterCustomer(sim.customerName)
                        setServiceScope(sim.serviceScope)
                        setDiscountPercent(sim.discountPercent)
                        setActiveTab('simulator')
                        notify(`Memuat data simulasi ${sim.customerName}`, 'ok')
                      }}
                      style={{
                        padding: '8px 14px',
                        borderRadius: 8,
                        border: '1px solid #0284c7',
                        backgroundColor: '#f0f9ff',
                        color: '#0284c7',
                        fontWeight: 600,
                        fontSize: '0.82rem',
                        cursor: 'pointer'
                      }}
                    >
                      Buka di Simulator
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* TAB UTAMA SIMULATOR */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* 2. STATS OVERVIEW CARDS */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: 14
          }}>
            {/* Card 1: Total Populasi Unit */}
            <div style={{
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: 14,
              padding: '16px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
            }}>
              <div>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Armada Terfilter
                </span>
                <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: 2 }}>
                  {processedSimulatedItems.length} <span style={{ fontSize: '0.85rem', fontWeight: 500, color: '#64748b' }}>Unit</span>
                </div>
                <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: 2 }}>
                  Dari {customerList.length} customer aktif
                </div>
              </div>
              <div style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: '#eff6ff',
                color: '#0284c7',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.3rem'
              }}>
                🚜
              </div>
            </div>

            {/* Card 2: Part Requirement & Readiness */}
            <div style={{
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: 14,
              padding: '16px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
            }}>
              <div>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Kesiapan Stok Cabang
                </span>
                <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#059669', marginTop: 2 }}>
                  {processedSimulatedItems.reduce((acc, it) => acc + it.parts.filter(p => p.isReady).length, 0)}
                  <span style={{ fontSize: '0.85rem', fontWeight: 500, color: '#64748b' }}>
                    /{processedSimulatedItems.reduce((acc, it) => acc + it.parts.length, 0)} Part Ready
                  </span>
                </div>
                <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: 2 }}>
                  {flattenedPartsBySN.length} total baris spare part
                </div>
              </div>
              <div style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: '#ecfdf5',
                color: '#059669',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.3rem'
              }}>
                📦
              </div>
            </div>

            {/* Card 3: Total Nilai Estimasi */}
            <div style={{
              background: '#ffffff',
              border: '1px solid #bbf7d0',
              borderRadius: 14,
              padding: '16px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              boxShadow: '0 2px 4px rgba(5, 150, 105, 0.05)'
            }}>
              <div>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#166534', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Total Nilai Estimasi ({serviceScope === 'part_only' ? 'Part Only' : 'Part + Jasa'})
                </span>
                <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#15803d', marginTop: 2 }}>
                  Rp {netGrandTotal.toLocaleString('id-ID')}
                </div>
                <div style={{ fontSize: '0.74rem', color: '#166534', marginTop: 2 }}>
                  {discountPercent > 0 ? `Termasuk diskon ${discountPercent}%` : 'Harga standar katalog resmi'}
                </div>
              </div>
              <div style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: '#dcfce7',
                color: '#15803d',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.3rem'
              }}>
                💰
              </div>
            </div>
          </div>

          {/* 3. FILTER & SEARCH CONTROLS */}
          <div style={{
            backgroundColor: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 14,
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            position: 'relative'
          }}>
            {/* Search Bar with Autocomplete */}
            <div style={{ position: 'relative', marginBottom: 14 }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                backgroundColor: isSearchFocused ? '#ffffff' : '#f8fafc',
                border: isSearchFocused ? '1.5px solid #0284c7' : '1px solid #cbd5e1',
                borderRadius: 10,
                padding: '8px 14px',
                transition: 'all 0.15s ease',
                boxShadow: isSearchFocused ? '0 0 0 3px rgba(2, 132, 199, 0.12)' : 'none'
              }}>
                <span style={{ fontSize: '1rem', marginRight: 10, opacity: 0.6 }}>🔍</span>
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Ketik Serial Number (SN), Nama Customer, Model unit, atau Lokasi... (Tekan panah ↓ / ↑ lalu Enter)"
                  value={searchQuery}
                  onChange={e => {
                    const val = e.target.value
                    setSearchQuery(val)
                    if (val === '') {
                      setFilterSN('')
                      setFilterCustomer('ALL')
                      setFilterModel('ALL')
                      setFilterLocation('ALL')
                      setFilterZone('ALL')
                      setSnFleetContext(false)
                    }
                  }}
                  onKeyDown={handleSearchKeyDown}
                  onFocus={() => setIsSearchFocused(true)}
                  style={{
                    width: '100%',
                    padding: '2px 0',
                    border: 'none',
                    outline: 'none',
                    backgroundColor: 'transparent',
                    fontSize: '0.88rem',
                    fontWeight: 500,
                    color: '#0f172a'
                  }}
                />
                {searchQuery && (
                  <button
                    onClick={() => {
                      setSearchQuery('')
                      handleResetFilters()
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      fontSize: '0.9rem',
                      padding: '2px 8px'
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Autocomplete Dropdown */}
              {isSearchFocused && autocompleteSuggestions.length > 0 && (
                <div
                  onMouseDown={e => e.preventDefault()}
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    zIndex: 50,
                    marginTop: 6,
                    backgroundColor: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: 12,
                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                    overflow: 'hidden'
                  }}
                >
                  <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                    {autocompleteSuggestions.map((item, idx) => {
                      const isSelected = selectedSuggestIndex === idx
                      return (
                        <div
                          key={idx}
                          onClick={() => handleSelectSuggestion(item)}
                          style={{
                            padding: '10px 14px',
                            borderBottom: '1px solid #f1f5f9',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            backgroundColor: isSelected ? '#f0f9ff' : 'transparent',
                            transition: 'background-color 0.1s ease'
                          }}
                          onMouseEnter={e => {
                            setSelectedSuggestIndex(idx)
                            e.currentTarget.style.backgroundColor = '#f0f9ff'
                          }}
                          onMouseLeave={e => {
                            if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span style={{
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              color: '#fff',
                              backgroundColor: item.badgeColor,
                              padding: '2px 7px',
                              borderRadius: 4
                            }}>
                              {item.badge}
                            </span>
                            <span style={{ fontWeight: 600, fontSize: '0.85rem', color: '#0f172a' }}>
                              {item.title}
                            </span>
                            <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                              {item.subtitle}
                            </span>
                          </div>
                          <span style={{ fontSize: '0.72rem', color: '#0284c7', fontWeight: 600 }}>
                            {isSelected ? 'Enter ↵' : 'Pilih ➔'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Filter Selector Grid */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 10,
              alignItems: 'center'
            }}>
              {/* Customer */}
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 4, textTransform: 'uppercase' }}>
                  Customer
                </label>
                <select
                  value={filterCustomer}
                  onChange={e => setFilterCustomer(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    color: '#0f172a',
                    outline: 'none'
                  }}
                >
                  <option value="ALL">Semua Customer ({customerList.length})</option>
                  {customerList.map(c => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.count} Unit)
                    </option>
                  ))}
                </select>
              </div>

              {/* Model */}
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 4, textTransform: 'uppercase' }}>
                  Model Unit
                </label>
                <select
                  value={filterModel}
                  onChange={e => setFilterModel(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    color: '#0f172a',
                    outline: 'none'
                  }}
                >
                  <option value="ALL">Semua Model ({modelList.length})</option>
                  {modelList.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>

              {/* Lokasi */}
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 4, textTransform: 'uppercase' }}>
                  Lokasi / Site
                </label>
                <select
                  value={filterLocation}
                  onChange={e => setFilterLocation(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    color: '#0f172a',
                    outline: 'none'
                  }}
                >
                  <option value="ALL">Semua Lokasi ({locationList.length})</option>
                  {locationList.map(loc => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>
              </div>

              {/* Zona */}
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 4, textTransform: 'uppercase' }}>
                  Zona Wilayah
                </label>
                <select
                  value={filterZone}
                  onChange={e => setFilterZone(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    color: '#0f172a',
                    outline: 'none'
                  }}
                >
                  <option value="ALL">Semua Zona ({zoneList.length})</option>
                  {zoneList.map(z => (
                    <option key={z} value={z}>{z}</option>
                  ))}
                </select>
              </div>

              {/* Garansi */}
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 4, textTransform: 'uppercase' }}>
                  Status Garansi
                </label>
                <select
                  value={filterWarranty}
                  onChange={e => setFilterWarranty(e.target.value as any)}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    color: '#0f172a',
                    outline: 'none'
                  }}
                >
                  <option value="ALL">Semua Garansi</option>
                  <option value="warranty">🛡️ Dalam Garansi (&lt; 1 Thn)</option>
                  <option value="non-warranty">⚙️ Garansi Habis (&gt; 1 Thn)</option>
                </select>
              </div>

              {/* Tipe Part: Free vs Berbayar */}
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 4, textTransform: 'uppercase' }}>
                  Tipe Part
                </label>
                <select
                  value={filterPartType}
                  onChange={e => setFilterPartType(e.target.value as any)}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: filterPartType === 'free' ? '1.5px solid #16a34a' : filterPartType === 'paid' ? '1.5px solid #d97706' : '1px solid #cbd5e1',
                    backgroundColor: filterPartType === 'free' ? '#f0fdf4' : filterPartType === 'paid' ? '#fffbeb' : '#f8fafc',
                    color: filterPartType === 'free' ? '#166534' : filterPartType === 'paid' ? '#92400e' : '#0f172a',
                    fontWeight: filterPartType !== 'ALL' ? 700 : 500,
                    fontSize: '0.8rem',
                    outline: 'none'
                  }}
                >
                  <option value="ALL">Semua Tipe Part</option>
                  <option value="free">🆓 Free (Garansi BP)</option>
                  <option value="paid">💰 Part Berbayar</option>
                </select>
              </div>
            </div>

            {/* Active Filter Indicators & Reset Action */}
            {(filterCustomer !== 'ALL' || filterSN || filterModel !== 'ALL' || filterLocation !== 'ALL' || filterZone !== 'ALL' || filterWarranty !== 'ALL' || filterPartType !== 'ALL' || filterJob !== 'ALL' || searchQuery) && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, paddingTop: 12, borderTop: '1px solid #f1f5f9' }}>
                <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                  Filter aktif menyaring armada menjadi <strong>{processedSimulatedItems.length} unit</strong>.
                </span>
                <button
                  onClick={handleResetFilters}
                  style={{
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#dc2626',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '4px 10px',
                    borderRadius: 6,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4
                  }}
                >
                  ✕ Reset Filter
                </button>
              </div>
            )}

            {/* Banner Otomatis Jika SN Tertentu Ditemukan */}
            {matchedUnitBySN && (
              <div style={{
                marginTop: 12,
                backgroundColor: '#eff6ff',
                border: '1px solid #bfdbfe',
                borderRadius: 8,
                padding: '9px 14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8
              }}>
                <div style={{ fontSize: '0.8rem', color: '#1e40af' }}>
                  <strong>{matchedUnitBySN.model}</strong> (SN: {matchedUnitBySN.serial}) • {resolveCustomerName(matchedUnitBySN)} • {matchedUnitBySN.location || '-'}
                </div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#0284c7', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={snFleetContext}
                    onChange={e => setSnFleetContext(e.target.checked)}
                  />
                  Tampilkan seluruh armada customer ini
                </label>
              </div>
            )}
          </div>

          {/* 4. COMMERCIAL SCENARIO & PRICING PARAMETERS */}
          <div style={{
            backgroundColor: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 14,
            padding: '16px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              {/* Scope switch */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#334155' }}>
                  Skema Penawaran:
                </span>
                <div style={{ display: 'inline-flex', backgroundColor: '#f1f5f9', borderRadius: 8, padding: 3 }}>
                  <button
                    onClick={() => setServiceScope('part_only')}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 6,
                      border: 'none',
                      backgroundColor: serviceScope === 'part_only' ? '#0284c7' : 'transparent',
                      color: serviceScope === 'part_only' ? '#ffffff' : '#64748b',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    📦 Part Only
                  </button>
                  <button
                    onClick={() => setServiceScope('part_and_service')}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 6,
                      border: 'none',
                      backgroundColor: serviceScope === 'part_and_service' ? '#0284c7' : 'transparent',
                      color: serviceScope === 'part_and_service' ? '#ffffff' : '#64748b',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    🛠️ Part + Jasa Mekanik
                  </button>
                </div>
              </div>

              {/* Scenario Job selector & Badges */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, backgroundColor: '#f8fafc', padding: '4px 10px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
                    Skenario Servis:
                  </span>
                  <select
                    value={simulationJobMode}
                    onChange={e => setSimulationJobMode(e.target.value as any)}
                    style={{
                      fontSize: '0.76rem',
                      fontWeight: 600,
                      color: '#0284c7',
                      backgroundColor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      borderRadius: 6,
                      padding: '3px 8px',
                      cursor: 'pointer',
                      outline: 'none'
                    }}
                  >
                    <option value="proportional">Proporsional 33.33% (PS1, PS2, PS3)</option>
                    <option value="auto">Otomatis (Histori Servis Terakhir Unit)</option>
                    <option value="all_ps1">Paksa Semua PS1</option>
                    <option value="all_ps2">Paksa Semua PS2</option>
                    <option value="all_ps3">Paksa Semua PS3</option>
                  </select>
                </div>

                {serviceScope === 'part_and_service' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>Rate Jasa:</span>
                    <input
                      type="number"
                      step="50000"
                      value={laborRatePerJob}
                      onChange={e => setLaborRatePerJob(Number(e.target.value))}
                      style={{
                        width: 100,
                        padding: '4px 8px',
                        borderRadius: 6,
                        border: '1px solid #cbd5e1',
                        fontSize: '0.78rem',
                        fontWeight: 600
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 5. DATA POPULATION & SPARE PART MATRIX TABLE */}
          <div style={{
            backgroundColor: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 14,
            overflow: 'hidden',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            {/* View Bar Header */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              backgroundColor: '#f8fafc',
              padding: '12px 18px',
              borderBottom: '1px solid #e2e8f0',
              flexWrap: 'wrap',
              gap: 10
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0f172a' }}>
                  Populasi Unit & Kebutuhan Spare Part
                </span>
                <span style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  backgroundColor: '#f1f5f9',
                  color: '#475569',
                  padding: '2px 8px',
                  borderRadius: 12
                }}>
                  {processedSimulatedItems.length} Unit • {flattenedPartsBySN.length} Baris Part
                </span>
              </div>

              {/* View Mode Toggle */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', backgroundColor: '#e2e8f0', borderRadius: 8, padding: 3 }}>
                  <button
                    onClick={() => setViewMode('by-customer')}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 6,
                      border: 'none',
                      backgroundColor: viewMode === 'by-customer' ? '#ffffff' : 'transparent',
                      color: viewMode === 'by-customer' ? '#0284c7' : '#64748b',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: viewMode === 'by-customer' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    🏢 Mode Customer
                  </button>
                  <button
                    onClick={() => setViewMode('by-sn')}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 6,
                      border: 'none',
                      backgroundColor: viewMode === 'by-sn' ? '#ffffff' : 'transparent',
                      color: viewMode === 'by-sn' ? '#0284c7' : '#64748b',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: viewMode === 'by-sn' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    🔢 Mode Part Detail (SN)
                  </button>
                  <button
                    onClick={() => setViewMode('accordion')}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 6,
                      border: 'none',
                      backgroundColor: viewMode === 'accordion' ? '#ffffff' : 'transparent',
                      color: viewMode === 'accordion' ? '#0284c7' : '#64748b',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: viewMode === 'accordion' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    📑 Mode Ringkas
                  </button>
                </div>

                {viewMode === 'accordion' && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      onClick={() => toggleAllAccordions(true)}
                      style={{
                        background: '#ffffff',
                        border: '1px solid #cbd5e1',
                        borderRadius: 6,
                        padding: '4px 9px',
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                        fontWeight: 600,
                        color: '#334155'
                      }}
                    >
                      Buka Semua
                    </button>
                    <button
                      onClick={() => toggleAllAccordions(false)}
                      style={{
                        background: '#ffffff',
                        border: '1px solid #cbd5e1',
                        borderRadius: 6,
                        padding: '4px 9px',
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                        fontWeight: 600,
                        color: '#334155'
                      }}
                    >
                      Tutup Semua
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* TABEL AREA HIERARKI KETIKA FILTER LOKASI / ZONA DIPILIH */}
            {(filterLocation !== 'ALL' || filterZone !== 'ALL') && (zoneGroups || []).length > 0 && (
              <div style={{ padding: '14px 18px', backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {(zoneGroups || []).map(zg => {
                    const isZoneOpen = expandedZones[zg.zoneName] !== false
                    return (
                      <div
                        key={zg.zoneName}
                        style={{
                          border: '1px solid #e2e8f0',
                          borderRadius: 10,
                          overflow: 'hidden',
                          background: '#ffffff',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
                        }}
                      >
                        <div
                          onClick={() => setExpandedZones(prev => ({ ...prev, [zg.zoneName]: !isZoneOpen }))}
                          style={{
                            padding: '10px 14px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            cursor: 'pointer',
                            backgroundColor: isZoneOpen ? '#f1f5f9' : '#ffffff',
                            borderBottom: isZoneOpen ? '1px solid #e2e8f0' : 'none',
                            userSelect: 'none'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{isZoneOpen ? '▼' : '▶'}</span>
                            <span style={{ fontWeight: 800, fontSize: '0.86rem', color: '#0f172a' }}>
                              📍 {zg.zoneName}
                            </span>
                            <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                              ({zg.totalZoneUnits} Unit, {zg.customers?.length || 0} Customer)
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Estimasi Wilayah:</span>
                            <span style={{ fontWeight: 800, fontSize: '0.86rem', color: '#059669' }}>
                              Rp {(zg.totalZoneCost || 0).toLocaleString('id-ID')}
                            </span>
                          </div>
                        </div>

                        {isZoneOpen && (
                          <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8, background: '#fafafa' }}>
                            {(zg.customers || []).map(cg => {
                              const custKey = `${zg.zoneName}__${cg.customerName}`
                              const isCustOpen = expandedCustKeys[custKey] !== false
                              return (
                                <div
                                  key={cg.customerName}
                                  style={{
                                    background: '#ffffff',
                                    border: '1px solid #e2e8f0',
                                    borderLeft: '4px solid #0284c7',
                                    borderRadius: 8,
                                    overflow: 'hidden'
                                  }}
                                >
                                  <div
                                    onClick={() => setExpandedCustKeys(prev => ({ ...prev, [custKey]: !isCustOpen }))}
                                    style={{
                                      padding: '8px 12px',
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      cursor: 'pointer',
                                      backgroundColor: isCustOpen ? '#f8fafc' : '#ffffff',
                                      borderBottom: isCustOpen ? '1px solid #f1f5f9' : 'none'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                      <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>{isCustOpen ? '▼' : '▶'}</span>
                                      <span style={{
                                        fontWeight: 700,
                                        fontSize: '0.82rem',
                                        backgroundColor: '#eff6ff',
                                        color: '#1d4ed8',
                                        padding: '2px 8px',
                                        borderRadius: 4
                                      }}>
                                        {cg.customerName}
                                      </span>
                                      <span style={{ fontSize: '0.74rem', color: '#64748b' }}>({cg.totalItems} Unit)</span>
                                      <span style={{ fontSize: '0.72rem', color: '#059669', background: '#ecfdf5', padding: '1px 6px', borderRadius: 4, fontWeight: 600 }}>
                                        {cg.readyPartsCount}/{cg.totalPartsCount} Ready
                                      </span>
                                    </div>
                                    <span style={{ fontWeight: 700, fontSize: '0.82rem', color: '#059669' }}>
                                      Rp {(cg.totalCost || 0).toLocaleString('id-ID')}
                                    </span>
                                  </div>

                                  {isCustOpen && (
                                    <div style={{ padding: '8px 12px', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                      {(cg.items || []).map(it => (
                                        <div
                                          key={it.unit?.id || Math.random()}
                                          style={{
                                            border: '1px solid #e2e8f0',
                                            borderRadius: 6,
                                            padding: '4px 8px',
                                            backgroundColor: '#ffffff',
                                            fontSize: '0.74rem',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 6
                                          }}
                                        >
                                          <span style={{ fontWeight: 700, color: '#1e40af' }}>{it.unit?.model || 'Unit'}</span>
                                          <span style={{ fontFamily: 'monospace', color: '#0284c7', fontWeight: 600 }}>({it.unit?.serial || '—'})</span>
                                          <span style={{ color: '#64748b' }}>• {it.job || '-'}</span>
                                          <span style={{ fontWeight: 700, color: '#059669' }}>Rp {(it.partCostNominal || 0).toLocaleString('id-ID')}</span>
                                        </div>
                                      ))}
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
              </div>
            )}

            {processedSimulatedItems.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8', fontSize: '0.88rem' }}>
                <div style={{ fontSize: '2rem', marginBottom: 8 }}>🔍</div>
                Tidak ada armada unit yang cocok dengan filter yang dipilih.
              </div>
            ) : viewMode === 'by-customer' ? (
              /* 1. TAMPILAN LIST PER CUSTOMER (CLEAN MODERN TABLE) */
              <div style={{ overflowX: 'auto', maxHeight: 'calc(100vh - 280px)' }}>
                <table style={{
                  width: '100%',
                  minWidth: '940px',
                  borderCollapse: 'collapse',
                  fontSize: '0.78rem',
                  fontFamily: 'inherit'
                }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', color: '#475569', position: 'sticky', top: 0, zIndex: 10, borderBottom: '1.5px solid #e2e8f0' }}>
                      <th style={{ padding: '10px 8px', textAlign: 'center', width: 36, fontWeight: 700 }}>No</th>
                      <th
                        onClick={() => {
                          setSortCol('customer')
                          setSortDir(sortCol === 'customer' && sortDir === 'asc' ? 'desc' : 'asc')
                        }}
                        style={{ padding: '10px 12px', textAlign: 'left', cursor: 'pointer', userSelect: 'none', fontWeight: 700 }}
                      >
                        Customer & Lokasi {sortCol === 'customer' ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                      <th
                        onClick={() => {
                          setSortCol('model')
                          setSortDir(sortCol === 'model' && sortDir === 'asc' ? 'desc' : 'asc')
                        }}
                        style={{ padding: '10px 10px', textAlign: 'center', cursor: 'pointer', userSelect: 'none', fontWeight: 700 }}
                      >
                        Model Unit {sortCol === 'model' ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                      <th
                        onClick={() => {
                          setSortCol('serial')
                          setSortDir(sortCol === 'serial' && sortDir === 'asc' ? 'desc' : 'asc')
                        }}
                        style={{ padding: '10px 10px', textAlign: 'center', cursor: 'pointer', userSelect: 'none', fontWeight: 700 }}
                      >
                        Serial Number {sortCol === 'serial' ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                      <th
                        onClick={() => {
                          setSortCol('job')
                          setSortDir(sortCol === 'job' && sortDir === 'asc' ? 'desc' : 'asc')
                        }}
                        style={{ padding: '10px 8px', textAlign: 'center', cursor: 'pointer', userSelect: 'none', fontWeight: 700 }}
                      >
                        Pekerjaan {sortCol === 'job' ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                      <th style={{ padding: '10px 10px', textAlign: 'center', fontWeight: 700 }}>Part Number</th>
                      <th style={{ padding: '10px 12px', textAlign: 'left', fontWeight: 700 }}>Deskripsi Spare Part Resmi</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center', width: 50, fontWeight: 700 }}>Qty</th>
                      <th style={{ padding: '10px 10px', textAlign: 'right', width: 95, fontWeight: 700 }}>Harga Satuan</th>
                      <th style={{ padding: '10px 10px', textAlign: 'right', width: 100, fontWeight: 700 }}>Subtotal Part</th>
                      <th style={{ padding: '10px 10px', textAlign: 'center', width: 110, fontWeight: 700 }}>Kesiapan Stok</th>
                      <th
                        onClick={() => {
                          setSortCol('cost')
                          setSortDir(sortCol === 'cost' && sortDir === 'asc' ? 'desc' : 'asc')
                        }}
                        style={{ padding: '10px 12px', textAlign: 'right', width: 120, cursor: 'pointer', userSelect: 'none', fontWeight: 700 }}
                      >
                        Estimasi Paket {sortCol === 'cost' ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {processedSimulatedItems.map((item, uIdx) => {
                      const parts = item.parts.length > 0 ? item.parts : [{
                        material: '—',
                        description: 'Belum ada mapping part matriks',
                        qty: 0,
                        uom: 'PC',
                        readyStock: false
                      }]
                      const rowSpan = parts.length
                      const isEven = uIdx % 2 === 0

                      return parts.map((p, pIdx) => (
                        <tr
                          key={`${item.unit.id}-${p.material}-${pIdx}`}
                          style={{
                            background: isEven ? '#ffffff' : '#fcfcfd',
                            borderBottom: pIdx === rowSpan - 1 ? '1px solid #e2e8f0' : '1px solid #f1f5f9'
                          }}
                        >
                          {/* 1. No Urut */}
                          {pIdx === 0 && (
                            <td rowSpan={rowSpan} style={{ borderRight: '1px solid #f1f5f9', textAlign: 'center', color: '#94a3b8', fontWeight: 600, padding: '8px 6px', verticalAlign: 'top' }}>
                              {uIdx + 1}
                            </td>
                          )}

                          {/* 2. Customer */}
                          {pIdx === 0 && (
                            <td rowSpan={rowSpan} style={{ borderRight: '1px solid #f1f5f9', textAlign: 'left', fontWeight: 700, padding: '8px 12px', color: '#0f172a', verticalAlign: 'top' }}>
                              <div style={{ fontWeight: 700 }}>{item.customerName}</div>
                              <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 500, marginTop: 2 }}>
                                📍 {item.unit.location || item.unit.areaZone || 'Site'}
                              </div>
                            </td>
                          )}

                          {/* 3. Model Unit */}
                          {pIdx === 0 && (
                            <td rowSpan={rowSpan} style={{ borderRight: '1px solid #f1f5f9', textAlign: 'center', fontWeight: 700, color: '#1e40af', padding: '8px 8px', verticalAlign: 'top' }}>
                              <span style={{ backgroundColor: '#eff6ff', padding: '2px 8px', borderRadius: 4, display: 'inline-block' }}>
                                {item.unit.model}
                              </span>
                            </td>
                          )}

                          {/* 4. Serial Number */}
                          {pIdx === 0 && (
                            <td rowSpan={rowSpan} style={{ borderRight: '1px solid #f1f5f9', textAlign: 'center', fontFamily: 'monospace', fontWeight: 700, color: '#0284c7', padding: '8px 8px', verticalAlign: 'top' }}>
                              {item.unit.serial}
                            </td>
                          )}

                          {/* 5. Pekerjaan */}
                          {pIdx === 0 && (
                            <td rowSpan={rowSpan} style={{ borderRight: '1px solid #f1f5f9', textAlign: 'center', padding: '8px 6px', verticalAlign: 'top' }}>
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: 6,
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                background: '#f1f5f9',
                                color: '#334155',
                                border: '1px solid #cbd5e1'
                              }}>
                                {item.job}
                              </span>
                            </td>
                          )}

                          {/* 6. Part Number */}
                          <td style={{ textAlign: 'center', fontFamily: 'monospace', fontWeight: 700, color: p.material !== '—' ? '#0369a1' : '#94a3b8', padding: '8px 10px' }}>
                            {p.material}
                          </td>

                          {/* 7. Deskripsi Spare Part */}
                          <td style={{ textAlign: 'left', padding: '8px 12px', color: '#334155' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                              <span style={{ fontWeight: 500 }}>{p.description}</span>
                              {(p as any).isFree ? (
                                <span
                                  style={{
                                    fontSize: '0.68rem',
                                    fontWeight: 700,
                                    padding: '1px 6px',
                                    borderRadius: 4,
                                    backgroundColor: '#dcfce7',
                                    color: '#15803d',
                                    border: '1px solid #86efac',
                                    whiteSpace: 'nowrap'
                                  }}
                                  title="Part dijamin Free selama garansi"
                                >
                                  FREE
                                </span>
                              ) : null}
                            </div>
                          </td>

                          {/* 8. Qty */}
                          <td style={{ textAlign: 'center', fontWeight: 700, padding: '8px 6px', color: '#0f172a' }}>
                            {p.qty} <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 500 }}>{p.uom}</span>
                          </td>

                          {/* 8b. Harga Satuan Resmi */}
                          <td style={{ textAlign: 'right', padding: '8px 10px', fontFamily: 'monospace', fontSize: '0.75rem', color: (p as any).unitPrice > 0 ? '#334155' : '#94a3b8' }}>
                            {(p as any).unitPrice > 0 ? `Rp ${(p as any).unitPrice.toLocaleString('id-ID')}` : '—'}
                          </td>

                          {/* 8c. Subtotal Harga Part */}
                          <td style={{ textAlign: 'right', padding: '8px 10px', fontFamily: 'monospace', fontWeight: 700, fontSize: '0.75rem', color: (p as any).isFree ? '#15803d' : ((p as any).subtotalPrice > 0 ? '#0f172a' : '#94a3b8') }}>
                            {(p as any).isFree ? (
                              <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#15803d' }}>Rp 0 (Free)</span>
                            ) : (p as any).subtotalPrice > 0 ? (
                              `Rp ${(p as any).subtotalPrice.toLocaleString('id-ID')}`
                            ) : (
                              '—'
                            )}
                          </td>

                          {/* 9. Kesiapan Stok */}
                          <td style={{ textAlign: 'center', padding: '8px 10px', whiteSpace: 'nowrap' }}>
                            {p.isReady ? (
                              <span style={{
                                fontSize: '0.72rem',
                                color: '#166534',
                                background: '#dcfce7',
                                border: '1px solid #86efac',
                                padding: '2px 8px',
                                borderRadius: 6,
                                fontWeight: 700
                              }}>
                                Ready ({p.stockQty} {p.uom})
                              </span>
                            ) : p.stockQty > 0 ? (
                              <span style={{
                                fontSize: '0.72rem',
                                color: '#92400e',
                                background: '#fef3c7',
                                border: '1px solid #fde68a',
                                padding: '2px 8px',
                                borderRadius: 6,
                                fontWeight: 700
                              }}>
                                Parsial ({p.stockQty}/{p.qty})
                              </span>
                            ) : (
                              <span style={{
                                fontSize: '0.72rem',
                                color: '#991b1b',
                                background: '#fee2e2',
                                border: '1px solid #fca5a5',
                                padding: '2px 8px',
                                borderRadius: 6,
                                fontWeight: 700
                              }}>
                                Kosong (0 {p.uom})
                              </span>
                            )}
                          </td>

                          {/* 10. Estimasi Nilai Paket */}
                          {pIdx === 0 && (
                            <td rowSpan={rowSpan} style={{ borderLeft: '1px solid #f1f5f9', textAlign: 'right', fontWeight: 800, padding: '8px 12px', color: '#059669', fontSize: '0.82rem', verticalAlign: 'top' }}>
                              Rp {item.partCostNominal.toLocaleString('id-ID')}
                            </td>
                          )}
                        </tr>
                      ))
                    })}
                  </tbody>
                </table>
              </div>
            ) : viewMode === 'by-sn' ? (
              /* 2. TAMPILAN LIST PER SN (PART DETAIL CLEAN MODERN TABLE) */
              <div style={{ overflowX: 'auto', maxHeight: 'calc(100vh - 280px)' }}>
                <table style={{
                  width: '100%',
                  minWidth: '940px',
                  borderCollapse: 'collapse',
                  fontSize: '0.78rem',
                  fontFamily: 'inherit'
                }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', color: '#475569', position: 'sticky', top: 0, zIndex: 10, borderBottom: '1.5px solid #e2e8f0' }}>
                      <th style={{ padding: '10px 8px', textAlign: 'center', width: 36, fontWeight: 700 }}>No</th>
                      <th style={{ padding: '10px 10px', textAlign: 'center', fontWeight: 700 }}>Serial Number</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center', fontWeight: 700 }}>Model</th>
                      <th style={{ padding: '10px 12px', textAlign: 'left', fontWeight: 700 }}>Customer</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center', fontWeight: 700 }}>Lokasi</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center', fontWeight: 700 }}>Pekerjaan</th>
                      <th style={{ padding: '10px 10px', textAlign: 'center', fontWeight: 700 }}>Part Number</th>
                      <th style={{ padding: '10px 12px', textAlign: 'left', fontWeight: 700 }}>Deskripsi Spare Part Resmi</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center', width: 50, fontWeight: 700 }}>Qty</th>
                      <th style={{ padding: '10px 10px', textAlign: 'right', width: 95, fontWeight: 700 }}>Harga Satuan</th>
                      <th style={{ padding: '10px 10px', textAlign: 'right', width: 100, fontWeight: 700 }}>Subtotal Part</th>
                      <th style={{ padding: '10px 10px', textAlign: 'center', width: 110, fontWeight: 700 }}>Stok Cabang</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flattenedPartsBySN.map((row, idx) => (
                      <tr key={idx} style={{ background: idx % 2 === 0 ? '#ffffff' : '#f8fafc', borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ textAlign: 'center', color: '#94a3b8', padding: '7px 6px' }}>{idx + 1}</td>
                        <td style={{ textAlign: 'center', fontFamily: 'monospace', fontWeight: 700, color: '#0284c7', padding: '7px 8px' }}>{row.serial}</td>
                        <td style={{ textAlign: 'center', fontWeight: 700, color: '#1e40af', padding: '7px 8px' }}>
                          <span style={{ backgroundColor: '#eff6ff', padding: '2px 7px', borderRadius: 4 }}>
                            {row.model}
                          </span>
                        </td>
                        <td style={{ textAlign: 'left', fontWeight: 600, padding: '7px 12px', color: '#0f172a' }}>{row.customerName}</td>
                        <td style={{ textAlign: 'center', padding: '7px 8px', color: '#64748b' }}>{row.location}</td>
                        <td style={{ textAlign: 'center', padding: '7px 8px' }}>
                          <span style={{ padding: '2px 7px', borderRadius: 4, fontSize: '0.72rem', fontWeight: 700, background: '#f1f5f9', color: '#334155' }}>
                            {row.job}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center', fontFamily: 'monospace', fontWeight: 700, color: '#0369a1', padding: '7px 8px' }}>{row.material}</td>
                        <td style={{ textAlign: 'left', padding: '7px 12px', color: '#334155' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span style={{ fontWeight: 500 }}>{row.description}</span>
                            {(row as any).isFree ? (
                              <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 6px', borderRadius: 4, backgroundColor: '#dcfce7', color: '#15803d', border: '1px solid #86efac', whiteSpace: 'nowrap' }}>
                                FREE
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center', fontWeight: 700, padding: '7px 6px', color: '#0f172a' }}>
                          {row.qty} <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 500 }}>{row.uom}</span>
                        </td>
                        <td style={{ textAlign: 'right', padding: '7px 10px', fontFamily: 'monospace', fontSize: '0.75rem', color: (row as any).unitPrice > 0 ? '#334155' : '#94a3b8' }}>
                          {(row as any).unitPrice > 0 ? `Rp ${(row as any).unitPrice.toLocaleString('id-ID')}` : '—'}
                        </td>
                        <td style={{ textAlign: 'right', padding: '7px 10px', fontFamily: 'monospace', fontWeight: 700, fontSize: '0.75rem', color: (row as any).isFree ? '#15803d' : ((row as any).subtotalPrice > 0 ? '#0f172a' : '#94a3b8') }}>
                          {(row as any).isFree ? (
                            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#15803d' }}>Rp 0 (Free)</span>
                          ) : (row as any).subtotalPrice > 0 ? (
                            `Rp ${(row as any).subtotalPrice.toLocaleString('id-ID')}`
                          ) : (
                            '—'
                          )}
                        </td>
                        <td style={{ textAlign: 'center', padding: '7px 10px', whiteSpace: 'nowrap' }}>
                          {row.isReady ? (
                            <span style={{ fontSize: '0.72rem', color: '#166534', background: '#dcfce7', border: '1px solid #86efac', padding: '2px 8px', borderRadius: 6, fontWeight: 700 }}>
                              Ready ({row.stockQty} {row.uom})
                            </span>
                          ) : row.stockQty > 0 ? (
                            <span style={{ fontSize: '0.72rem', color: '#92400e', background: '#fef3c7', border: '1px solid #fde68a', padding: '2px 8px', borderRadius: 6, fontWeight: 700 }}>
                              Parsial ({row.stockQty}/{row.qty})
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.72rem', color: '#991b1b', background: '#fee2e2', border: '1px solid #fca5a5', padding: '2px 8px', borderRadius: 6, fontWeight: 700 }}>
                              Kosong (0 {row.uom})
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              /* 3. TAMPILAN ACCORDION RINGKAS */
              <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {processedSimulatedItems.map((item, idx) => {
                  const isExpanded = !!expandedUnitIds[item.unit.id]
                  return (
                    <div
                      key={item.unit.id + idx}
                      style={{
                        border: '1px solid #e2e8f0',
                        borderRadius: 10,
                        overflow: 'hidden',
                        backgroundColor: '#ffffff',
                        transition: 'box-shadow 0.15s ease'
                      }}
                    >
                      <div
                        onClick={() => toggleUnitAccordion(item.unit.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '12px 16px',
                          cursor: 'pointer',
                          backgroundColor: isExpanded ? '#f8fafc' : '#ffffff',
                          borderBottom: isExpanded ? '1px solid #e2e8f0' : 'none',
                          userSelect: 'none',
                          flexWrap: 'wrap',
                          gap: 8
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ fontSize: '0.75rem', color: '#0284c7', fontWeight: 800 }}>
                            {isExpanded ? '▼' : '▶'}
                          </span>
                          <span style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a' }}>
                            {item.unit.model}
                          </span>
                          <span style={{ fontFamily: 'monospace', color: '#0284c7', fontWeight: 700, fontSize: '0.82rem' }}>
                            SN: {item.unit.serial}
                          </span>
                          <span style={{ fontSize: '0.74rem', backgroundColor: '#f1f5f9', color: '#475569', padding: '2px 7px', borderRadius: 4 }}>
                            {item.customerName}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <span style={{ fontSize: '0.74rem', fontWeight: 600, color: '#059669', backgroundColor: '#ecfdf5', padding: '2px 8px', borderRadius: 6 }}>
                            {item.job} ({item.parts.length} Part)
                          </span>
                          <span style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0f172a' }}>
                            Rp {item.partCostNominal.toLocaleString('id-ID')}
                          </span>
                        </div>
                      </div>

                      {isExpanded && (
                        <div style={{ padding: 14, backgroundColor: '#f8fafc' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem', backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 8, overflow: 'hidden' }}>
                            <thead>
                              <tr style={{ backgroundColor: '#f1f5f9', color: '#475569', textAlign: 'left' }}>
                                <th style={{ padding: '8px 10px', fontWeight: 700 }}>Part Number</th>
                                <th style={{ padding: '8px 10px', fontWeight: 700 }}>Deskripsi Spare Part Resmi</th>
                                <th style={{ padding: '8px 8px', textAlign: 'center', width: 50, fontWeight: 700 }}>Qty</th>
                                <th style={{ padding: '8px 8px', width: 50, fontWeight: 700 }}>Satuan</th>
                                <th style={{ padding: '8px 10px', textAlign: 'right', width: 90, fontWeight: 700 }}>Harga Satuan</th>
                                <th style={{ padding: '8px 10px', textAlign: 'right', width: 95, fontWeight: 700 }}>Subtotal</th>
                                <th style={{ padding: '8px 10px', width: 110, textAlign: 'center', fontWeight: 700 }}>Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {item.parts.map((p, pIdx) => (
                                <tr key={p.material + pIdx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                  <td style={{ padding: '7px 10px', fontFamily: 'monospace', fontWeight: 700, color: '#0284c7' }}>
                                    {p.material}
                                  </td>
                                  <td style={{ padding: '7px 10px', color: '#334155' }}>{p.description}</td>
                                  <td style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 700, color: '#0f172a' }}>{p.qty}</td>
                                  <td style={{ padding: '7px 8px', color: '#64748b' }}>{p.uom}</td>
                                  <td style={{ padding: '7px 10px', textAlign: 'right', fontFamily: 'monospace', fontSize: '0.74rem', color: (p as any).unitPrice > 0 ? '#334155' : '#94a3b8' }}>
                                    {(p as any).unitPrice > 0 ? `Rp ${(p as any).unitPrice.toLocaleString('id-ID')}` : '—'}
                                  </td>
                                  <td style={{ padding: '7px 10px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, fontSize: '0.74rem', color: (p as any).isFree ? '#15803d' : '#0f172a' }}>
                                    {(p as any).isFree ? 'Rp 0 (Free)' : ((p as any).subtotalPrice > 0 ? `Rp ${(p as any).subtotalPrice.toLocaleString('id-ID')}` : '—')}
                                  </td>
                                  <td style={{ padding: '7px 10px', textAlign: 'center' }}>
                                    <span style={{ fontSize: '0.7rem', color: p.isReady ? '#166534' : '#991b1b', background: p.isReady ? '#dcfce7' : '#fee2e2', padding: '2px 8px', borderRadius: 4, fontWeight: 700 }}>
                                      {p.isReady ? 'Ready' : 'Kosong'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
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
        </div>
      )}
    </div>
  )
}
