import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { Customer, Mechanic, ServiceMatrixEntry, MatrixRowItem } from '../types'
import {
  newId,
  upsert,
  remove,
  clearAllPlans,
  clearImportedData,
  exportDBJson,
  importDBJson,
  parseBackupFile,
  getEmergencySnapshot,
  rollbackEmergencySnapshot,
  autoDetectAllCustomerSites,
  type BackupPreviewSummary,
} from '../db'
import { normalizeAreaZone, cleanModel, cleanZoneName, detectActualSiteLocation, getCustomerBranch, HO_JAKARTA_REGEX } from '../rules'
import { Badge } from '../ui/Badge'
import { Modal, Field } from '../ui'
import { UploadDataView } from './UploadDataView'
import { copyTsv, notify, saveWorkbook } from '../export'
import { getCustomerCode, getCustomerTheme } from '../customerColors'
import { cleanWhatsAppNumber } from '../reminders'

type Tab = 'import' | 'customers' | 'mechanics' | 'matrix'
type CustSortField = 'code' | 'name' | 'areaZone' | 'location' | 'contact' | 'phone'
type SortDir = 'asc' | 'desc'

interface MatrixGroup {
  unitModel: string
  familyName: string
  familyId: string
  intervals: number[]
  labels?: string[]
  items: (MatrixRowItem & { familyName: string; familyId: string })[]
}

export default function Master() {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const [tab, setTab] = useState<Tab>('import')
  const [search, setSearch] = useState('')
  const [selectedModelFilter, setSelectedModelFilter] = useState<string>('ALL')
  const [selectedCustBranchFilter, setSelectedCustBranchFilter] = useState<string>('ALL')



  // Customer Sorting State (Default: Name A-Z)
  const [custSortField, setCustSortField] = useState<CustSortField>('name')
  const [custSortDir, setCustSortDir] = useState<SortDir>('asc')

  const handleSortCustomer = (field: CustSortField) => {
    if (custSortField === field) {
      setCustSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setCustSortField(field)
      setCustSortDir('asc')
    }
  }

  // Inline Customer Editing State
  const [editingCustId, setEditingCustId] = useState<string | null>(null)
  const [draftCust, setDraftCust] = useState<Customer | null>(null)
  const [activeEditField, setActiveEditField] = useState<'code' | 'name' | 'location' | 'contact' | 'phone'>('name')
  const [newlyAddedCustId, setNewlyAddedCustId] = useState<string | null>(null)

  // Auto-focus target field when entering inline edit mode without jumping/scrolling
  useEffect(() => {
    if (editingCustId) {
      const timer = setTimeout(() => {
        const el = document.getElementById(`cust-input-${editingCustId}-${activeEditField}`) as HTMLInputElement | null
        if (el) {
          el.focus({ preventScroll: true })
          if (el.select && (activeEditField === 'name' || activeEditField === 'code' || activeEditField === 'contact' || activeEditField === 'phone')) {
            el.select()
          }
        }
      }, 30)
      return () => clearTimeout(timer)
    }
  }, [editingCustId, activeEditField])

  // Modals state for Mechanics & Matrix
  const [editMechanic, setEditMechanic] = useState<Mechanic | 'new' | null>(null)
  const [editMatrixRow, setEditMatrixRow] = useState<{ familyId?: string; defaultModel?: string; row?: MatrixRowItem } | null>(null)

  // Collapsed model units in Service Matrix tab
  const [collapsedModels, setCollapsedModels] = useState<Set<string>>(new Set())
  const [showClearConfirm, setShowClearConfirm] = useState(false)
    const [clearMode, setClearMode] = useState<'done-only' | 'all'>('done-only')
    const [clearConfirmCode, setClearConfirmCode] = useState('')
    const [clearTargets, setClearTargets] = useState<'all-plans' | 'import-only'>('all-plans')

  // Full Backup & Restore State
  const [pendingRestore, setPendingRestore] = useState<{ rawJson: string; fileName: string; summary: BackupPreviewSummary } | null>(null)
  const [emergencySnapshot, setEmergencySnapshot] = useState<{ timestamp: string } | null>(() => getEmergencySnapshot())

  const toggleModelCollapse = (key: string) => {
    setCollapsedModels((prev) => {
          const next = new Set(prev)
          if (next.has(key)) next.delete(key)
          else next.add(key)
          return next
        })
      }

      // Export semua data (Customer, Mekanik, Unit, Plan, Part Requirement, Matrix Part) ke satu file Excel multi-sheet
            const handleExportAllData = async () => {
              try {
                const XLSX = await import('xlsx')
                const wb = XLSX.utils.book_new()

                const addSheet = (name: string, headers: string[], rows: string[][]) => {
                  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
                  XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31) || 'Sheet1')
                }

                // Ringkasan
                addSheet('Ringkasan', ['Jenis Data', 'Jumlah'], [
                  ['Customer', String(db.customers.length)],
                  ['Karyawan', String(db.mechanics.length)],
                  ['Service Matrix (Family)', String(db.serviceMatrix.length)],
                  ['Matrix Part (Baris)', String(db.serviceMatrix.reduce((n, m) => n + (m.rows?.length ?? 0), 0))],
                  ['Unit', String(db.units.length)],
                  ['Plan Service', String(db.servicePlans.length)],
                  ['Part Requirement', String(db.partRequirements.length)],
                ])

                // Customer
                addSheet('Customer', ['Kode', 'Nama', 'Kontak', 'Telepon', 'Lokasi'], db.customers.map((c) => [
                  c.code ?? '', c.name ?? '', c.contact ?? '', c.phone ?? '', cleanZoneName(c.location || c.areaZone) || c.location || '',
                ]))

                // Karyawan
                addSheet('Karyawan', ['Nama', 'Bagian / Jabatan', 'Lokasi / Site', 'No HP', 'Aktif'], db.mechanics.map((m) => [
                  m.name ?? '', m.role || m.specialty || '', cleanZoneName(m.location || m.areaZone) || 'Palembang', m.phone ?? '', m.active ? 'Ya' : 'Tidak',
                ]))

                // Unit
                addSheet('Unit', ['Model', 'SN', 'Product Family', 'Tanggal Kirim', 'HM', 'Lokasi', 'Zona'], db.units.map((u) => [
                  u.model ?? '', u.serial ?? '', u.productFamily ?? '', u.deliveryDate ?? '', String(u.hm ?? ''), u.location ?? '', u.areaZone ?? '',
                ]))

                // Plan Service
                addSheet('Plan Service', ['Job', 'Basis', 'Tanggal Dasar', 'Tanggal Rencana', 'Interval Bulan', 'HM Interval', 'Customer', 'Model', 'SN', 'Lokasi', 'Zona', 'Mekanik', 'Status Part', 'Status', 'WO'], db.servicePlans.map((p) => [
                  p.job ?? '', p.basis ?? '', p.baseDate ?? '', p.plannedDate ?? '', String(p.intervalMonths ?? ''), String(p.hmInterval ?? ''),
                  p.customerName ?? '', p.unitModel ?? '', p.serial ?? '', p.location ?? '', p.areaZone ?? '',
                  (p.mechanicIds ?? (p.mechanicId ? [p.mechanicId] : [])).map((id) => db.mechanics.find((m) => m.id === id)?.name ?? id).join(', '),
                  p.partStatus ?? '', p.status ?? '', p.workOrderNo ?? '',
                ]))

                // Part Requirement
                addSheet('Part Requirement', ['Plan ID', 'Material', 'Deskripsi', 'Qty', 'Satuan', 'Support', 'Catatan'], db.partRequirements.map((r) => [
                  r.servicePlanId ?? '', r.material ?? '', r.description ?? '', String(r.qty ?? ''), r.uom ?? 'PC', r.support ?? '', r.note ?? '',
                ]))

                // Matrix Part
                addSheet('Matrix Part', ['Product Family', 'Model Unit', 'Material', 'Deskripsi', 'Qty', 'Satuan', 'Interval (HM)', 'Support', 'Remarks'], db.serviceMatrix.flatMap((m) =>
                  (m.rows ?? []).map((r) => [
                    m.productFamily, r.unitModel ?? '', r.material ?? '', r.description ?? '', String(r.qty ?? ''), r.uom ?? 'PC',
                    (r.intervals ?? []).join(', '), r.support ?? '', r.remarks ?? '',
                  ])
                ))

                saveWorkbook(XLSX, wb, 'ServiceOps_Export_All.xlsx')
                notify('Export semua data berhasil (7 sheet)')
              } catch (e) {
                notify(`Export gagal: ${e instanceof Error ? e.message : String(e)}`, 'err')
              }
            }

  // Export Full Backup JSON (100% lossless snapshot seluruh database)
  const handleExportFullBackup = () => {
    try {
      const json = exportDBJson()
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const dateStr = new Date().toISOString().slice(0, 10)
      a.download = `ServiceOps_FullBackup_${dateStr}.json`
      a.click()
      URL.revokeObjectURL(url)
      notify('💾 Export Full Backup (.json) berhasil diunduh. Simpan file ini untuk restore sewaktu-waktu.')
    } catch (e) {
      notify(`Export backup gagal: ${e instanceof Error ? e.message : String(e)}`, 'err')
    }
  }

  // Pilih file backup untuk di-import
  const handleSelectBackupFile = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result)
      const res = parseBackupFile(text)
      if (!res.ok || !res.summary) {
        notify(res.error || 'Format file backup tidak valid', 'err')
        return
      }
      setPendingRestore({
        rawJson: text,
        fileName: file.name,
        summary: res.summary,
      })
    }
    reader.readAsText(file)
  }

  // Konfirmasi & eksekusi Restore Database
  const handleConfirmRestore = () => {
    if (!pendingRestore) return
    const res = importDBJson(pendingRestore.rawJson)
    if (res.ok) {
      setEmergencySnapshot(getEmergencySnapshot())
      setPendingRestore(null)
    } else {
      notify(res.error || 'Gagal memulihkan database', 'err')
    }
  }

  // Kembalikan cadangan darurat jika restore keliru
  const handleRollbackSnapshot = () => {
    if (confirm('Kembalikan database ke kondisi cadangan darurat sebelum restore terakhir?')) {
      const res = rollbackEmergencySnapshot()
      if (res.ok) {
        setEmergencySnapshot(null)
      } else {
        notify(res.error || 'Gagal mengembalikan cadangan darurat', 'err')
      }
    }
  }

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: 'matrix', label: 'Matrix Part', icon: '📊' },
    { key: 'customers', label: 'Data Customer', icon: '🏢' },
    { key: 'mechanics', label: 'Data Karyawan', icon: '👥' },
    { key: 'import', label: 'Import/Export', icon: '📥' },
  ]

  // Group matrix items by Model Unit
  const allModelGroups = useMemo<MatrixGroup[]>(() => {
    const groupsMap = new Map<string, MatrixGroup>()

    for (const m of db.serviceMatrix) {
      for (const r of (m.rows || [])) {
        const model = cleanModel(r.unitModel) || 'All Models'
        const key = `${m.productFamily}__${model}`

        if (!groupsMap.has(key)) {
          groupsMap.set(key, {
            unitModel: model,
            familyName: m.productFamily,
            familyId: m.id,
            intervals: m.intervals,
            labels: m.labels,
            items: [],
          })
        }
        groupsMap.get(key)!.items.push({
          ...r,
          familyName: m.productFamily,
          familyId: m.id,
        })
      }
    }
    return Array.from(groupsMap.values())
  }, [db.serviceMatrix])

  // List of all unique model names for quick filter dropdown
  const uniqueModelNames = useMemo(() => {
    const names = new Set<string>()
    for (const g of allModelGroups) {
      names.add(g.unitModel)
    }
    return Array.from(names).sort()
  }, [allModelGroups])

  // Filtered Matrix Groups based on search query & selected model dropdown
  const q = search.trim().toLowerCase()

  const filteredMatrixGroups = useMemo<MatrixGroup[]>(() => {
    return allModelGroups
      .map((g) => {
        if (selectedModelFilter !== 'ALL' && g.unitModel !== selectedModelFilter) {
          return null
        }

        if (!q) return g

        const matchedItems = g.items.filter(
          (r) =>
            g.unitModel.toLowerCase().includes(q) ||
            r.material.toLowerCase().includes(q) ||
            r.description.toLowerCase().includes(q) ||
            (r.itc?.toLowerCase().includes(q) ?? false) ||
            (r.support?.toLowerCase().includes(q) ?? false) ||
            (r.remarks?.toLowerCase().includes(q) ?? false) ||
            g.familyName.toLowerCase().includes(q)
        )

        if (matchedItems.length === 0) return null

        return {
          ...g,
          items: matchedItems,
        }
      })
      .filter((g): g is MatrixGroup => g !== null)
  }, [allModelGroups, selectedModelFilter, q])

  const totalFilteredMatrixParts = useMemo(() => {
    return filteredMatrixGroups.reduce((acc, g) => acc + g.items.length, 0)
  }, [filteredMatrixGroups])

  // Cabang unik customer dengan jumlahnya
  const uniqueCustBranches = useMemo(() => {
    const counts = new Map<string, number>()
    for (const c of db.customers) {
      const b = getCustomerBranch(c, db.units.filter((u) => u.customerId === c.id))
      counts.set(b, (counts.get(b) || 0) + 1)
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([code, count]) => ({ code, count }))
  }, [db.customers, db.units])

  const filteredCustomers = useMemo(() => {
    const qDigits = q.replace(/\D/g, '')
    const cleanQ = cleanWhatsAppNumber(q)

    // 1. Filter by search query & branch
    const filtered = db.customers.filter((c) => {
      if (selectedCustBranchFilter !== 'ALL') {
        const cUnits = db.units.filter((u) => u.customerId === c.id)
        const hasUnitInBranch = cUnits.some((u) => (u.branch || '').toUpperCase() === selectedCustBranchFilter)
        const b = getCustomerBranch(c, cUnits)
        if (!hasUnitInBranch && b !== selectedCustBranchFilter) return false
      }
      if (!q) return true
      const normZone = normalizeAreaZone(c.areaZone).toLowerCase()
      const rawPhone = c.phone || ''
      const phoneDigits = rawPhone.replace(/\D/g, '')
      const cleanPhone = cleanWhatsAppNumber(rawPhone)
      const phoneMatch =
        rawPhone.toLowerCase().includes(q) ||
        (qDigits.length >= 3 && phoneDigits.includes(qDigits)) ||
        (cleanQ && cleanPhone && (cleanPhone.includes(cleanQ) || cleanQ.includes(cleanPhone)))

      return (
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        normZone.includes(q) ||
        (c.areaZone?.toLowerCase().includes(q) ?? false) ||
        (c.location?.toLowerCase().includes(q) ?? false) ||
        (c.contact?.toLowerCase().includes(q) ?? false) ||
        phoneMatch
      )
    })

    // 2. Sort all customers by selected field & direction (default: name A-Z)
    filtered.sort((a, b) => {
      let valA = ''
      let valB = ''

      if (custSortField === 'code') {
        valA = a.code || ''
        valB = b.code || ''
      } else if (custSortField === 'name') {
        valA = a.name || ''
        valB = b.name || ''
      } else if (custSortField === 'areaZone' || custSortField === 'location') {
        valA = a.location || cleanZoneName(a.areaZone) || ''
        valB = b.location || cleanZoneName(b.areaZone) || ''
      } else if (custSortField === 'contact') {
        valA = a.contact || ''
        valB = b.contact || ''
      } else if (custSortField === 'phone') {
        valA = a.phone || ''
        valB = b.phone || ''
      }

      const cmp = valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' })
      return custSortDir === 'asc' ? cmp : -cmp
    })

    // 3. Hanya jika baru saja menambah customer baru lewat tombol "＋ Tambah Customer",
    // tampilkan baris baru tersebut di paling atas
    if (newlyAddedCustId) {
      const idx = filtered.findIndex((c) => c.id === newlyAddedCustId)
      if (idx > -1) {
        const [newCust] = filtered.splice(idx, 1)
        return [newCust, ...filtered]
      }
    }

    return filtered
  }, [db.customers, db.units, q, selectedCustBranchFilter, custSortField, custSortDir, newlyAddedCustId])

  // Employee Sorting State (Default: Name A-Z)
  // Employee Sorting State (Default: original Excel order, click header to sort)
  const [empSortField, setEmpSortField] = useState<'name' | 'role' | 'location' | 'phone' | null>(null)
  const [empSortDir, setEmpSortDir] = useState<SortDir>('asc')

  const handleSortEmp = (field: 'name' | 'role' | 'location' | 'phone') => {
    if (empSortField === field) {
      if (empSortDir === 'asc') {
        setEmpSortDir('desc')
      } else {
        setEmpSortField(null)
        setEmpSortDir('asc')
      }
    } else {
      setEmpSortField(field)
      setEmpSortDir('asc')
    }
  }

  const filteredMechanics = useMemo(() => {
    const qDigits = q.replace(/\D/g, '')
    const cleanQ = cleanWhatsAppNumber(q)

    const list = db.mechanics.filter((m) => {
      if (!q) return true
      const roleText = (m.role || m.specialty || '').toLowerCase()
      const locText = cleanZoneName(m.location || m.areaZone).toLowerCase()
      const rawPhone = m.phone || ''
      const phoneDigits = rawPhone.replace(/\D/g, '')
      const cleanPhone = cleanWhatsAppNumber(rawPhone)
      const phoneMatch =
        rawPhone.toLowerCase().includes(q) ||
        (qDigits.length >= 3 && phoneDigits.includes(qDigits)) ||
        (cleanQ && cleanPhone && (cleanPhone.includes(cleanQ) || cleanQ.includes(cleanPhone)))

      return (
        m.name.toLowerCase().includes(q) ||
        roleText.includes(q) ||
        locText.includes(q) ||
        phoneMatch
      )
    })

    if (empSortField) {
      list.sort((a, b) => {
        let valA = ''
        let valB = ''
        if (empSortField === 'name') {
          valA = a.name || ''
          valB = b.name || ''
        } else if (empSortField === 'role') {
          valA = a.role || a.specialty || ''
          valB = b.role || b.specialty || ''
        } else if (empSortField === 'location') {
          valA = cleanZoneName(a.location || a.areaZone) || 'Palembang'
          valB = cleanZoneName(b.location || b.areaZone) || 'Palembang'
        } else if (empSortField === 'phone') {
          valA = a.phone || ''
          valB = b.phone || ''
        }
        const cmp = valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' })
        return empSortDir === 'asc' ? cmp : -cmp
      })
    }

    return list
  }, [db.mechanics, q, empSortField, empSortDir])

  // Generate automatic 3-digit customer code
  const generateNextCustCode = (name?: string): string => {
    if (name && name.trim()) {
      return getCustomerCode(name)
    }
    return 'CUS'
  }

  // Deteksi otomatis lokasi site & zona operasional aktual untuk seluruh cabang se-Indonesia
  const handleAutoDetectCustomerSites = () => {
    const res = autoDetectAllCustomerSites()
    if (res.updatedCustomers > 0 || res.updatedUnits > 0) {
      notify(`⚡ Berhasil mendeteksi lokasi aktual: ${res.updatedCustomers} customer & ${res.updatedUnits} unit diperbarui!`)
    } else {
      notify('ℹ️ Semua data customer & unit sudah memiliki lokasi site yang sesuai.')
    }
  }

  // Add New Customer with Auto-Generated Code (Direct Inline Editable, No Popup)
  const handleAddNewCustomer = () => {
    const newIdStr = newId()
    const newCustomer: Customer = {
      id: newIdStr,
      code: '',
      name: '',
      areaZone: 'Zona Palembang',
      location: 'Palembang',
      contact: 'Andre Batubara',
      phone: '0821-4315-9596',
    }
    upsert<Customer>('customers', newCustomer)
    setEditingCustId(newIdStr)
    setDraftCust(newCustomer)
    setNewlyAddedCustId(newIdStr)
    setActiveEditField('name')
  }

  // Start Inline Editing a Customer (stays in-place where clicked)
  const handleStartEditCustomer = (
    c: Customer,
    field: 'code' | 'name' | 'location' | 'contact' | 'phone' = 'name'
  ) => {
    if (editingCustId && draftCust && editingCustId !== c.id) {
      if (draftCust.name.trim()) {
        handleSaveInlineCustomer()
      } else {
        handleCancelInlineCustomer()
      }
    }
    setEditingCustId(c.id)
    setDraftCust({ ...c })
    setActiveEditField(field)
    setNewlyAddedCustId(null)
  }

  // Save Inline Customer Edit
  const handleSaveInlineCustomer = () => {
    if (!draftCust) return
    const nameVal = (draftCust.name.trim() || 'CUSTOMER TANPA NAMA').toUpperCase()
    const codeVal = draftCust.code.trim() && !/^CUST-\d+$/i.test(draftCust.code.trim())
      ? draftCust.code.trim().toUpperCase()
      : getCustomerCode(nameVal)
    const locRaw = draftCust.location?.trim() || cleanZoneName(draftCust.areaZone) || 'Palembang'
    const locClean = cleanZoneName(locRaw) || locRaw
    const normZone = normalizeAreaZone(locRaw)
    const updated: Customer = {
      ...draftCust,
      name: nameVal,
      code: codeVal,
      areaZone: normZone,
      location: locClean,
      contact: draftCust.contact?.trim() || undefined,
      phone: draftCust.phone?.trim() || undefined,
    }
    upsert<Customer>('customers', updated)
    setEditingCustId(null)
    setDraftCust(null)
    setNewlyAddedCustId(null)
  }

  // Cancel Inline Customer Edit
  const handleCancelInlineCustomer = () => {
    if (draftCust && !draftCust.name.trim()) {
      const orig = db.customers.find((c) => c.id === draftCust.id)
      if (orig && !orig.name.trim()) {
        remove('customers', draftCust.id)
      }
    }
    setEditingCustId(null)
    setDraftCust(null)
    setNewlyAddedCustId(null)
  }

  // Delete Customer
  const handleDeleteCustomer = (c: Customer) => {
    if (confirm(`Hapus customer "${c.name || c.code}"?`)) {
      remove('customers', c.id)
      if (editingCustId === c.id) {
        setEditingCustId(null)
        setDraftCust(null)
        setNewlyAddedCustId(null)
      }
    }
  }

  // Delete Matrix Row from its corresponding Family
  const handleDeleteMatrixRow = (familyId: string, rowId: string) => {
    const family = db.serviceMatrix.find((m) => m.id === familyId)
    if (!family) return
    if (confirm('Hapus item part ini dari Service Matrix?')) {
      const updatedRows = (family.rows ?? []).filter((r) => r.id !== rowId)
      upsert<ServiceMatrixEntry>('serviceMatrix', {
        ...family,
        rows: updatedRows,
      })
    }
  }

  // Copy single matrix row
  const handleCopyMatrixRow = (row: MatrixRowItem, unitModel: string) => {
    const text = `${row.material}\t${row.description}\t${row.qty}\t${row.support || ''}\t${row.remarks || ''}`
    navigator.clipboard?.writeText(text).then(() => {
      notify(`📋 Part "${row.material}" (${row.description}) berhasil disalin!`)
    }).catch(() => {
      notify('Gagal menyalin ke clipboard', 'err')
    })
  }

  // Copy single Model Unit Matrix table to TSV (Excel/WhatsApp ready)
  const handleCopyMatrixGroup = (group: MatrixGroup) => {
    const psHeaders = group.intervals.map((hm, idx) => {
      const label = group.labels?.[idx] ?? (idx === 0 && group.familyName === 'Kubota' ? 'Initial' : `PS${idx + 1}`)
      return `${label} (${hm} HM)`
    })
    const headers = ['No', 'Unit Model', 'Material', 'ITC', 'Material Description', 'Qty', ...psHeaders, 'Support', 'Remarks']
    const rows = group.items.map((row, idx) => {
      const psVals = group.intervals.map((hm) => (row.intervals.includes(hm) ? '1' : ''))
      return [
        String(idx + 1),
        group.unitModel,
        row.material,
        row.itc || '',
        row.description,
        String(row.qty),
        ...psVals,
        row.support || '',
        row.remarks || '',
      ]
    })
    copyTsv(headers, rows)
    notify(`📋 Matriks part "${group.unitModel}" (${rows.length} item) disalin ke clipboard!`)
  }

  // Copy all filtered matrix groups to TSV
  const handleCopyAllMatrix = () => {
    if (filteredMatrixGroups.length === 0) return
    const allRows: string[][] = []
    let totalParts = 0
    const maxIntervals = Math.max(...filteredMatrixGroups.map((g) => g.intervals.length), 6)
    const psHeaders: string[] = []
    for (let i = 0; i < maxIntervals; i++) {
      psHeaders.push(`PS${i + 1}`)
    }
    const headers = ['No', 'Family', 'Unit Model', 'Material', 'ITC', 'Material Description', 'Qty', ...psHeaders, 'Support', 'Remarks']

    let globalNo = 1
    for (const group of filteredMatrixGroups) {
      for (const row of group.items) {
        totalParts++
        const psVals: string[] = []
        for (let i = 0; i < maxIntervals; i++) {
          const hm = group.intervals[i]
          if (hm !== undefined) {
            psVals.push(row.intervals.includes(hm) ? '1' : '')
          } else {
            psVals.push('')
          }
        }
        allRows.push([
          String(globalNo++),
          group.familyName,
          group.unitModel,
          row.material,
          row.itc || '',
          row.description,
          String(row.qty),
          ...psVals,
          row.support || '',
          row.remarks || '',
        ])
      }
    }
    copyTsv(headers, allRows)
    notify(`📋 Seluruh matriks (${filteredMatrixGroups.length} model, ${totalParts} part) berhasil disalin ke clipboard!`)
  }

  return (
    <div>
      {/* Zone suggestions datalist (Mendukung input 'Palembang' maupun 'Zona Palembang') */}
      <datalist id="zone-options">
        <option value="Palembang" />
        <option value="Zona Palembang" />
        <option value="Muara Enim" />
        <option value="Zona Muara Enim" />
        <option value="Lahat" />
        <option value="Zona Lahat" />
        <option value="Belitung" />
        <option value="Zona Belitung" />
        <option value="Bayung Lencir" />
        <option value="Zona Bayung Lencir" />
        <option value="Sekayu" />
        <option value="Zona Sekayu" />
        <option value="Sungai Lilin" />
        <option value="Zona Sungai Lilin" />
        <option value="Bangka" />
        <option value="Zona Bangka" />
        <option value="Banyuasin" />
        <option value="Zona Banyuasin" />
        <option value="Ogan Ilir" />
        <option value="Zona Ogan Ilir" />
        <option value="Pali" />
        <option value="Zona Pali" />
        <option value="Lubuk Linggau" />
        <option value="Zona Lubuk Linggau" />
        <option value="Lampung" />
        <option value="Zona Lampung" />
        <option value="Betung" />
        <option value="Zona Betung" />
      </datalist>

      {/* Employee Zone suggestions (Nama zona saja tanpa sebutan 'Zona') */}
      <datalist id="employee-zone-options">
        <option value="Palembang" />
        <option value="Sekayu" />
        <option value="Muara Enim" />
        <option value="Lampung" />
        <option value="Lahat" />
        <option value="Belitung" />
        <option value="Bayung Lencir" />
        <option value="Sungai Lilin" />
        <option value="Bangka" />
        <option value="Banyuasin" />
        <option value="Ogan Ilir" />
        <option value="Pali" />
        <option value="Lubuk Linggau" />
        <option value="Betung" />
      </datalist>

      {/* Support suggestions datalist */}
      <datalist id="support-options">
        <option value="Provide By Customer" />
        <option value="PS1-PS3 Support By Bina Pertiwi" />
        <option value="PS1 Support By Bina Pertiwi" />
        <option value="PS1 Support By Komatsu" />
        <option value="PS1 Support By Kirloskar" />
        <option value="Provide By Bina Pertiwi" />
      </datalist>

      <div className="content">
              {/* Navigation Tabs */}
              <div className="seg mb" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        {tabs.map((t) => (
                    <button
                      key={t.key}
                      className={tab === t.key ? 'on' : ''}
                      onClick={() => {
                        setTab(t.key)
                        setSearch('')
                        setEditingCustId(null)
                        setDraftCust(null)
                        setNewlyAddedCustId(null)
                      }}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      <span>{t.icon}</span>
                      <span>{t.label}</span>
                    </button>
                  ))}
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                    {canEdit && tab === 'customers' && (
                      <>
                        <button
                          className="btn small"
                          style={{ borderColor: 'var(--accent)', color: 'var(--accent)', fontWeight: 650, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                          onClick={handleAutoDetectCustomerSites}
                          title="Deteksi otomatis lokasi site & zona operasional aktual untuk seluruh cabang se-Indonesia (menghilangkan alamat HO Jakarta)"
                        >
                          <span>⚡</span> Deteksi Lokasi Site
                        </button>
                        <button className="btn primary small" onClick={handleAddNewCustomer} title="Tambah Customer Baru">＋ Tambah Customer</button>
                      </>
                    )}
                    {canEdit && tab === 'mechanics' && (
                      <button className="btn primary small" onClick={() => setEditMechanic('new')} title="Tambah Karyawan Baru">＋ Tambah Karyawan</button>
                    )}
                    {canEdit && tab === 'matrix' && (
                      <button className="btn primary small" onClick={() => setEditMatrixRow({ familyId: db.serviceMatrix[0]?.id })} title="Tambah item suku cadang ke dalam Service Matrix">＋ Tambah Item Part</button>
                    )}
                  </div>
                </div>

        {/* Search Toolbar (Hanya untuk Customers, Karyawan, Matrix) */}
        {tab !== 'import' && (
          <div className="toolbar" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <div className="search" style={{ width: 340 }}>
              <span className="mag">🔍</span>
              <input
                className="input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Cari data ${tab === 'customers' ? 'customer (nama, kode, zona)...' : tab === 'mechanics' ? 'karyawan (nama, bagian, lokasi/site, no hp)...' : 'matrix (model, part no, deskripsi, remarks)...'}`}
              />
            </div>

            {tab === 'customers' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="small muted" style={{ fontWeight: 700 }}>Filter Site / Depo:</span>
                <select
                  className="select small"
                  style={{ minWidth: 170, fontWeight: 650 }}
                  value={selectedCustBranchFilter}
                  onChange={(e) => setSelectedCustBranchFilter(e.target.value)}
                >
                  <option value="ALL">Semua Site / Depo ({db.customers.length} Customer)</option>
                  {uniqueCustBranches.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.code === 'HO' ? 'Kantor Pusat' : `Site / Depo ${b.code}`} ({b.count} Customer)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {tab === 'matrix' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="small muted" style={{ fontWeight: 700 }}>Filter Model:</span>
                <select
                  className="select small"
                  style={{ minWidth: 180, fontWeight: 650 }}
                  value={selectedModelFilter}
                  onChange={(e) => setSelectedModelFilter(e.target.value)}
                >
                  <option value="ALL">Semua Model Unit ({uniqueModelNames.length} Model)</option>
                  {uniqueModelNames.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            )}

            {(search || (tab === 'matrix' && selectedModelFilter !== 'ALL') || (tab === 'customers' && selectedCustBranchFilter !== 'ALL')) && (
              <button
                className="btn small ghost"
                onClick={() => {
                  setSearch('')
                  setSelectedModelFilter('ALL')
                  setSelectedCustBranchFilter('ALL')
                }}
              >
                Reset filter
              </button>
            )}

            {tab === 'customers' && (
              <div className="faint small" style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 4 }}>
                <span>💡</span> Klik baris customer atau tombol <strong>Edit</strong> untuk mengedit langsung di tabel.
              </div>
            )}
            {tab === 'matrix' && (
              <div className="small" style={{ marginLeft: 'auto', fontWeight: 700, color: 'var(--accent)' }}>
                Menampilkan: {totalFilteredMatrixParts} Part ({filteredMatrixGroups.length} Model Unit)
              </div>
            )}
          </div>
        )}

        {/* TAB 1: IMPORT & EXPORT (SIMPLE & CLEAN BUTTON TOOLBAR) */}
        {tab === 'import' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
            {/* Simple Clean Action Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                padding: '8px 12px',
                background: 'var(--panel)',
                border: '1px solid var(--border)',
                borderRadius: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn primary small"
                  onClick={handleExportFullBackup}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                  title="Unduh file full backup database (.json)"
                >
                  <span>📤</span> Export Full Backup
                </button>

                {canEdit && (
                  <>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => document.getElementById('json-backup-input')?.click()}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                      title="Restore database dari file backup (.json)"
                    >
                      <span>📥</span> Import / Restore
                    </button>

                    <input
                      id="json-backup-input"
                      type="file"
                      accept=".json"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) handleSelectBackupFile(e.target.files[0])
                        e.target.value = ''
                      }}
                    />
                  </>
                )}

                <span style={{ color: 'var(--border)', margin: '0 2px' }}>|</span>

                <button
                  type="button"
                  className="btn ghost small"
                  onClick={handleExportAllData}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  title="Unduh laporan Excel 7 sheet"
                >
                  <span>📊</span> Download Excel (.xlsx)
                </button>

                {canEdit && emergencySnapshot && (
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={handleRollbackSnapshot}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--warn)', borderColor: 'var(--warn-border)' }}
                    title="Batalkan restore dan kembalikan data sebelum restore"
                  >
                    <span>↩️</span> Urungkan Restore
                  </button>
                )}
              </div>

              <div>
                {canEdit && (
                  <button
                    type="button"
                    className="btn ghost danger small"
                    onClick={() => {
                      setClearConfirmCode('')
                      setShowClearConfirm(true)
                    }}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    title="Hapus data hasil import SAP/Excel"
                  >
                    <span>🧹</span> Clear Data
                  </button>
                )}
              </div>
            </div>



            {canEdit ? (
              <UploadDataView />
            ) : (
              <div style={{ padding: '24px', textAlign: 'center', background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--muted)', fontSize: 13 }}>
                🔒 <strong>Mode Lihat Saja (Viewer)</strong>: Unggah data import SAP/Excel dikunci. Silakan masuk sebagai Editor untuk mengunggah file.
              </div>
            )}
          </div>
        )}

        {/* TAB 2: DATA CUSTOMER (INLINE DIRECT EDITABLE, TANPA POPUP MODAL) */}
        {tab === 'customers' && (
          <div className="table-card">
            <div className="table-wrap">
              <table className="data" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th
                      style={{ width: 130, cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => handleSortCustomer('code')}
                      title="Klik untuk mengurutkan berdasarkan Kode Customer (A-Z / Z-A)"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>Kode Cust</span>
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 11,
                            color: custSortField === 'code' ? 'var(--accent)' : 'inherit',
                            opacity: custSortField === 'code' ? 1 : 0.4,
                            fontWeight: custSortField === 'code' ? 800 : 400,
                          }}
                        >
                          {custSortField === 'code' ? (custSortDir === 'asc' ? '▲ A-Z' : '▼ Z-A') : '⇅'}
                        </span>
                      </div>
                    </th>
                    <th
                      style={{ minWidth: 220, cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => handleSortCustomer('name')}
                      title="Klik untuk mengurutkan berdasarkan Nama Customer / PT (A-Z / Z-A)"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>Nama Customer / PT</span>
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 11,
                            color: custSortField === 'name' ? 'var(--accent)' : 'inherit',
                            opacity: custSortField === 'name' ? 1 : 0.4,
                            fontWeight: custSortField === 'name' ? 800 : 400,
                          }}
                        >
                          {custSortField === 'name' ? (custSortDir === 'asc' ? '▲ A-Z' : '▼ Z-A') : '⇅'}
                        </span>
                      </div>
                    </th>
                    <th style={{ width: 100, textAlign: 'center' }}>Site / Depo</th>
                    <th
                      style={{ minWidth: 170, cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => handleSortCustomer('location')}
                      title="Klik untuk mengurutkan berdasarkan Lokasi (A-Z / Z-A)"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>LOKASI</span>
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 11,
                            color: (custSortField === 'location' || custSortField === 'areaZone') ? 'var(--accent)' : 'inherit',
                            opacity: (custSortField === 'location' || custSortField === 'areaZone') ? 1 : 0.4,
                            fontWeight: (custSortField === 'location' || custSortField === 'areaZone') ? 800 : 400,
                          }}
                        >
                          {(custSortField === 'location' || custSortField === 'areaZone') ? (custSortDir === 'asc' ? '▲ A-Z' : '▼ Z-A') : '⇅'}
                        </span>
                      </div>
                    </th>
                    <th
                      style={{ width: 160, cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => handleSortCustomer('contact')}
                      title="Klik untuk mengurutkan berdasarkan Contact Person (A-Z / Z-A)"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>Contact Person (PIC)</span>
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 11,
                            color: custSortField === 'contact' ? 'var(--accent)' : 'inherit',
                            opacity: custSortField === 'contact' ? 1 : 0.4,
                            fontWeight: custSortField === 'contact' ? 800 : 400,
                          }}
                        >
                          {custSortField === 'contact' ? (custSortDir === 'asc' ? '▲ A-Z' : '▼ Z-A') : '⇅'}
                        </span>
                      </div>
                    </th>
                    <th
                      style={{ width: 150, cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => handleSortCustomer('phone')}
                      title="Klik untuk mengurutkan berdasarkan Nomor Telepon (0-9 / 9-0)"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>Nomor Telepon</span>
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 11,
                            color: custSortField === 'phone' ? 'var(--accent)' : 'inherit',
                            opacity: custSortField === 'phone' ? 1 : 0.4,
                            fontWeight: custSortField === 'phone' ? 800 : 400,
                          }}
                        >
                          {custSortField === 'phone' ? (custSortDir === 'asc' ? '▲ 0-9' : '▼ 9-0') : '⇅'}
                        </span>
                      </div>
                    </th>
                    <th style={{ width: 110, textAlign: 'center' }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="empty">Tidak ada customer sesuai pencarian. Klik <b>＋ Tambah Customer</b> untuk menambah baru.</td>
                    </tr>
                  ) : (
                    filteredCustomers.map((c) => {
                      const isEditing = editingCustId === c.id && draftCust !== null

                      if (isEditing) {
                        return (
                          <tr
                            key={c.id}
                            style={{
                              background: 'var(--accent-soft, rgba(37, 99, 235, 0.08))',
                              boxShadow: 'inset 3px 0 0 var(--accent, #2563eb)',
                            }}
                          >
                            <td>
                              <input
                                id={`cust-input-${c.id}-code`}
                                className="input small"
                                style={{ fontFamily: 'var(--mono, monospace)', fontWeight: 700, width: '100%' }}
                                value={draftCust.code}
                                onChange={(e) => setDraftCust({ ...draftCust, code: e.target.value })}
                                placeholder="SWP"
                                title="Singkatan 3 digit kode customer (otomatis terisi dari nama)"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveInlineCustomer()
                                  if (e.key === 'Escape') handleCancelInlineCustomer()
                                }}
                              />
                            </td>
                            <td>
                              <input
                                id={`cust-input-${c.id}-name`}
                                className="input small"
                                style={{ fontWeight: 650, width: '100%' }}
                                value={draftCust.name}
                                onChange={(e) => {
                                  const val = e.target.value
                                  const auto = getCustomerCode(val)
                                  const shouldSync = !draftCust.code || /^CUST-\d+$/i.test(draftCust.code) || draftCust.code === getCustomerCode(draftCust.name) || draftCust.code === 'CUS'
                                  
                                  // Deteksi lokasi jika lokasi saat ini masih kosong atau default Palembang atau HO Jakarta
                                  let newLoc = draftCust.location
                                  let newZone = draftCust.areaZone
                                  if (!newLoc || newLoc.toLowerCase() === 'palembang' || HO_JAKARTA_REGEX.test(newLoc)) {
                                    const detected = detectActualSiteLocation(val)
                                    if (detected.loc !== 'Palembang' || !newLoc) {
                                      newLoc = detected.loc
                                      newZone = detected.zone
                                    }
                                  }

                                  setDraftCust({
                                    ...draftCust,
                                    name: val,
                                    code: shouldSync ? auto : draftCust.code,
                                    location: newLoc,
                                    areaZone: newZone,
                                  })
                                }}
                                placeholder="Nama Customer / PT..."
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveInlineCustomer()
                                  if (e.key === 'Escape') handleCancelInlineCustomer()
                                }}
                              />
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  padding: '2px 7px',
                                  borderRadius: 4,
                                  fontSize: 11,
                                  fontWeight: 750,
                                  background: 'var(--panel-2)',
                                  border: '1px solid var(--border)',
                                }}
                              >
                                {getCustomerBranch(c, db.units.filter((u) => u.customerId === c.id))}
                              </span>
                            </td>
                            <td>
                              <input
                                id={`cust-input-${c.id}-location`}
                                className="input small"
                                style={{ width: '100%' }}
                                list="employee-zone-options"
                                value={draftCust.location || cleanZoneName(draftCust.areaZone) || ''}
                                onChange={(e) => {
                                  const val = e.target.value
                                  const clean = cleanZoneName(val) || val
                                  const norm = normalizeAreaZone(val)
                                  setDraftCust({
                                    ...draftCust,
                                    location: clean,
                                    areaZone: norm,
                                  })
                                }}
                                placeholder="Pilih / ketik lokasi..."
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveInlineCustomer()
                                  if (e.key === 'Escape') handleCancelInlineCustomer()
                                }}
                              />
                            </td>
                            <td>
                              <input
                                id={`cust-input-${c.id}-contact`}
                                className="input small"
                                style={{ width: '100%' }}
                                value={draftCust.contact || ''}
                                onChange={(e) => setDraftCust({ ...draftCust, contact: e.target.value })}
                                placeholder="Nama PIC..."
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveInlineCustomer()
                                  if (e.key === 'Escape') handleCancelInlineCustomer()
                                }}
                              />
                            </td>
                            <td>
                              <input
                                id={`cust-input-${c.id}-phone`}
                                className="input small"
                                style={{ width: '100%' }}
                                value={draftCust.phone || ''}
                                onChange={(e) => setDraftCust({ ...draftCust, phone: e.target.value })}
                                placeholder="mis. 0821-4315-9596, 62..., +62..."
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveInlineCustomer()
                                  if (e.key === 'Escape') handleCancelInlineCustomer()
                                }}
                              />
                            </td>
                            <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                              <button
                                className="btn small primary"
                                onClick={handleSaveInlineCustomer}
                                style={{ padding: '2px 8px', marginRight: 4, fontWeight: 700 }}
                                title="Simpan perubahan customer ini (Enter)"
                              >
                                ✓ Simpan
                              </button>
                              <button
                                className="btn small ghost"
                                onClick={handleCancelInlineCustomer}
                                style={{ padding: '2px 6px' }}
                                title="Batal edit (Esc)"
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        )
                      }

                      return (
                        <tr
                          key={c.id}
                          onClick={canEdit ? () => handleStartEditCustomer(c, 'name') : undefined}
                          style={{ cursor: canEdit ? 'pointer' : 'default' }}
                          title={canEdit ? 'Klik kolom untuk langsung mengedit customer ini' : 'Detail Customer'}
                        >
                          <td
                            onClick={canEdit ? (e) => { e.stopPropagation(); handleStartEditCustomer(c, 'code') } : undefined}
                            style={{ fontFamily: 'var(--mono, monospace)', fontWeight: 700 }}
                            title={canEdit ? 'Klik untuk langsung edit Kode Customer' : undefined}
                          >
                            {(() => {
                              const custCode = getCustomerCode(c.name, c.code)
                              const custTheme = getCustomerTheme(c.name)
                              return (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    padding: '2px 7px',
                                    borderRadius: '4px',
                                    fontSize: '11px',
                                    fontWeight: 800,
                                    letterSpacing: '0.4px',
                                    background: custTheme.bgLight,
                                    color: custTheme.accent,
                                    border: `1px solid ${custTheme.borderLight}`,
                                    lineHeight: 1.2,
                                  }}
                                >
                                  {custCode}
                                </span>
                              )
                            })()}
                          </td>
                          <td
                            onClick={canEdit ? (e) => { e.stopPropagation(); handleStartEditCustomer(c, 'name') } : undefined}
                            style={{ fontWeight: 650 }}
                            title={canEdit ? 'Klik untuk langsung edit Nama Customer' : undefined}
                          >
                            {c.name || <span className="faint">(Belum ada nama)</span>}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {(() => {
                              const cUnits = db.units.filter((u) => u.customerId === c.id)
                              const branch = selectedCustBranchFilter !== 'ALL' && cUnits.some((u) => (u.branch || '').toUpperCase() === selectedCustBranchFilter)
                                ? selectedCustBranchFilter
                                : getCustomerBranch(c, cUnits)
                              return (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    padding: '2px 8px',
                                    borderRadius: 4,
                                    fontSize: 11,
                                    fontWeight: 750,
                                    background: branch === 'PLB' ? 'rgba(59, 130, 246, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                                    color: branch === 'PLB' ? '#2563eb' : '#059669',
                                    border: `1px solid ${branch === 'PLB' ? 'rgba(59, 130, 246, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
                                  }}
                                >
                                  {branch === 'HO' ? 'Kantor Pusat' : branch}
                                </span>
                              )
                            })()}
                          </td>
                          <td
                            onClick={canEdit ? (e) => { e.stopPropagation(); handleStartEditCustomer(c, 'location') } : undefined}
                            title={canEdit ? 'Klik untuk langsung edit Lokasi' : undefined}
                          >
                            {(() => {
                              const locName = cleanZoneName(c.location || c.areaZone) || c.location || ''
                              return locName ? (
                                <Badge tone="blue">📍 {locName}</Badge>
                              ) : (
                                <span className="faint">—</span>
                              )
                            })()}
                          </td>
                          <td
                            onClick={canEdit ? (e) => { e.stopPropagation(); handleStartEditCustomer(c, 'contact') } : undefined}
                            title={canEdit ? 'Klik untuk langsung edit PIC' : undefined}
                          >
                            {c.contact || '—'}
                          </td>
                          <td
                            onClick={canEdit ? (e) => { e.stopPropagation(); handleStartEditCustomer(c, 'phone') } : undefined}
                            className="faint"
                            title={canEdit ? 'Klik untuk langsung edit Nomor Telepon' : undefined}
                          >
                            {c.phone || '—'}
                          </td>
                          <td onClick={(e) => e.stopPropagation()} style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            {canEdit ? (
                              <>
                                <button
                                  className="btn small ghost"
                                  onClick={() => handleStartEditCustomer(c, 'name')}
                                  title="Edit Customer langsung di baris ini"
                                  style={{ padding: '2px 7px', marginRight: 4 }}
                                >
                                  ✎ Edit
                                </button>
                                <button
                                  className="btn small danger ghost"
                                  onClick={() => handleDeleteCustomer(c)}
                                  title="Hapus Customer"
                                  style={{ padding: '2px 6px' }}
                                >
                                  🗑️
                                </button>
                              </>
                            ) : (
                              <span style={{ color: 'var(--muted)', fontSize: 11 }}>🔒 Lihat</span>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: DATA KARYAWAN */}
        {tab === 'mechanics' && (
          <div className="table-card">
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => handleSortEmp('name')}
                      title="Urutkan berdasarkan Nama Karyawan (A-Z / Z-A)"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>Nama</span>
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 11,
                            color: empSortField === 'name' ? 'var(--accent)' : 'inherit',
                            opacity: empSortField === 'name' ? 1 : 0.4,
                            fontWeight: empSortField === 'name' ? 800 : 400,
                          }}
                        >
                          {empSortField === 'name' ? (empSortDir === 'asc' ? '▲ A-Z' : '▼ Z-A') : '⇅'}
                        </span>
                      </div>
                    </th>
                    <th
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => handleSortEmp('role')}
                      title="Urutkan berdasarkan Bagian / Jabatan (A-Z / Z-A)"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>Bagian / Jabatan</span>
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 11,
                            color: empSortField === 'role' ? 'var(--accent)' : 'inherit',
                            opacity: empSortField === 'role' ? 1 : 0.4,
                            fontWeight: empSortField === 'role' ? 800 : 400,
                          }}
                        >
                          {empSortField === 'role' ? (empSortDir === 'asc' ? '▲ A-Z' : '▼ Z-A') : '⇅'}
                        </span>
                      </div>
                    </th>
                    <th
                      style={{ width: 160, cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => handleSortEmp('location')}
                      title="Urutkan berdasarkan Lokasi / Site (A-Z / Z-A)"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>Lokasi / Site</span>
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 11,
                            color: empSortField === 'location' ? 'var(--accent)' : 'inherit',
                            opacity: empSortField === 'location' ? 1 : 0.4,
                            fontWeight: empSortField === 'location' ? 800 : 400,
                          }}
                        >
                          {empSortField === 'location' ? (empSortDir === 'asc' ? '▲ A-Z' : '▼ Z-A') : '⇅'}
                        </span>
                      </div>
                    </th>
                    <th
                      style={{ width: 170, cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => handleSortEmp('phone')}
                      title="Urutkan berdasarkan Nomor HP (0-9 / 9-0)"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>No HP</span>
                        <span
                          style={{
                            marginLeft: 4,
                            fontSize: 11,
                            color: empSortField === 'phone' ? 'var(--accent)' : 'inherit',
                            opacity: empSortField === 'phone' ? 1 : 0.4,
                            fontWeight: empSortField === 'phone' ? 800 : 400,
                          }}
                        >
                          {empSortField === 'phone' ? (empSortDir === 'asc' ? '▲ 0-9' : '▼ 9-0') : '⇅'}
                        </span>
                      </div>
                    </th>
                    <th style={{ width: 110, textAlign: 'center' }}>Status</th>
                    <th style={{ width: 110, textAlign: 'center' }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMechanics.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty">
                        Tidak ada data karyawan sesuai pencarian. Klik <b>＋ Tambah Karyawan</b> untuk menambah baru.
                      </td>
                    </tr>
                  ) : (
                    filteredMechanics.map((m) => (
                      <tr key={m.id}>
                        <td style={{ fontWeight: 650 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: 16 }}>👤</span>
                            <span>{m.name}</span>
                          </div>
                        </td>
                        <td>
                          {m.role || m.specialty ? (
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 8px',
                                borderRadius: '4px',
                                background: 'var(--panel-2, rgba(255, 255, 255, 0.05))',
                                border: '1px solid var(--border)',
                                fontSize: '12px',
                                fontWeight: 600,
                                color: 'var(--text)',
                              }}
                            >
                              {m.role || m.specialty}
                            </span>
                          ) : (
                            <span className="faint">—</span>
                          )}
                        </td>
                        <td>
                          <Badge tone="blue">
                            📍 {cleanZoneName(m.location || m.areaZone) || 'Palembang'}
                          </Badge>
                        </td>
                        <td style={{ fontFamily: 'var(--mono, monospace)', fontSize: '12.5px' }}>
                          {m.phone ? (
                            <a
                              href={`tel:${m.phone.replace(/[^0-9+]/g, '')}`}
                              style={{
                                color: 'var(--accent, #2563eb)',
                                textDecoration: 'none',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                              title={`Hubungi ${m.name}`}
                            >
                              <span>📞</span>
                              <span>{m.phone}</span>
                            </a>
                          ) : (
                            <span className="faint">—</span>
                          )}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <Badge tone={m.active ? 'green' : 'slate'} dot>
                            {m.active ? 'Aktif' : 'Nonaktif'}
                          </Badge>
                        </td>
                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                          {canEdit ? (
                            <>
                              <button
                                className="btn small ghost"
                                onClick={() => setEditMechanic(m)}
                                title="Edit Karyawan"
                                style={{ padding: '2px 8px', marginRight: 4 }}
                              >
                                ✎ Edit
                              </button>
                              <button
                                className="btn small danger ghost"
                                onClick={() => {
                                  if (confirm(`Hapus data karyawan "${m.name}"?`)) remove('mechanics', m.id)
                                }}
                                title="Hapus Karyawan"
                                style={{ padding: '2px 6px' }}
                              >
                                🗑️
                              </button>
                            </>
                          ) : (
                            <span style={{ color: 'var(--muted)', fontSize: 11 }}>🔒 Lihat</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: SERVICE MATRIX PARTS (DIKELOMPOKKAN BERDASARKAN MODEL UNIT, PERSIS FILE EXCEL) */}
        {tab === 'matrix' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {/* Top Toolbar: Expand/Collapse All + Info */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '4px 8px',
                background: 'var(--panel-2)',
                borderRadius: '6px',
                border: '1px solid var(--border)',
                fontSize: '11.5px',
              }}
            >
              <div style={{ fontWeight: 700, color: 'var(--text)' }}>
                📊 Total <b>{filteredMatrixGroups.length} Model Unit</b> ·{' '}
                <span style={{ color: 'var(--accent)' }}>
                  {filteredMatrixGroups.reduce((s, g) => s + g.items.length, 0)} Baris Part
                </span>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={handleCopyAllMatrix}
                  title="Salin seluruh data matriks part yang sedang tampil ke clipboard (format TSV / Excel)"
                  style={{ fontSize: '10.5px', padding: '1px 8px', height: '22px', color: 'var(--accent)', fontWeight: 650 }}
                >
                  📋 Salin Semua (TSV)
                </button>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => setCollapsedModels(new Set())}
                  style={{ fontSize: '10.5px', padding: '1px 6px', height: '22px' }}
                >
                  📂 Buka Semua
                </button>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => {
                    const all = new Set<string>()
                    filteredMatrixGroups.forEach((g) => all.add(`${g.familyId}_${g.unitModel}`))
                    setCollapsedModels(all)
                  }}
                  style={{ fontSize: '10.5px', padding: '1px 6px', height: '22px' }}
                >
                  📁 Tutup Semua
                </button>
              </div>
            </div>

            {filteredMatrixGroups.length === 0 ? (
              <div className="table-card">
                <div className="empty" style={{ padding: 24, fontSize: '12px' }}>
                  Tidak ada part matrix sesuai pencarian/filter. Klik <b>＋ Tambah Item Part</b> untuk menambahkan part baru.
                </div>
              </div>
            ) : (
              filteredMatrixGroups.map((group) => {
                const groupKey = `${group.familyId}_${group.unitModel}`
                const isCollapsed = collapsedModels.has(groupKey)
                const isKubota = group.familyName === 'Kubota'
                const isForklift = group.familyName === 'Komatsu Forklift'
                const isGenset = group.familyName.includes('Genset')

                return (
                  <div key={groupKey} className="table-card" style={{ overflow: 'hidden', border: '1px solid var(--border)' }}>
                    {/* Model Unit Header Banner (Compact & Clickable) */}
                    <div
                      onClick={() => toggleModelCollapse(groupKey)}
                      style={{
                        background: 'var(--panel-2, rgba(255,255,255,0.03))',
                        borderBottom: isCollapsed ? 'none' : '1px solid var(--border)',
                        padding: '5px 8px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 6,
                        cursor: 'pointer',
                        userSelect: 'none',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: '9.5px', color: 'var(--accent)', width: '12px', textAlign: 'center', fontWeight: 800 }}>
                          {isCollapsed ? '▶' : '▼'}
                        </span>
                        <span style={{ fontSize: 13 }}>🚜</span>
                        <span style={{ fontWeight: 800, fontSize: 12.5, color: 'var(--accent)' }}>
                          {group.unitModel}
                        </span>
                        <Badge tone={isKubota ? 'green' : isForklift ? 'blue' : isGenset ? 'amber' : 'neutral'}>
                          {group.familyName}
                        </Badge>
                        <span className="small faint" style={{ fontSize: '10.5px' }}>
                          ({group.items.length} item part)
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn small ghost"
                          onClick={() => handleCopyMatrixGroup(group)}
                          title={`Salin seluruh tabel matriks ${group.unitModel} ke clipboard (Excel/WhatsApp)`}
                          style={{ fontSize: '10.5px', padding: '1px 6px', height: '22px' }}
                        >
                          📋 Salin Matriks
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            className="btn small ghost"
                            onClick={() => setEditMatrixRow({ familyId: group.familyId, defaultModel: group.unitModel })}
                            title={`Tambah part baru untuk model ${group.unitModel}`}
                            style={{ fontSize: '10.5px', padding: '1px 6px', height: '22px' }}
                          >
                            ＋ Tambah Part
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Matrix Table with Snug & Proportionate Column Widths */}
                    {!isCollapsed && (
                      <div className="table-wrap" style={{ overflowX: 'auto' }}>
                        <table className="data compact" style={{ width: 'max-content', minWidth: '100%', fontSize: '11px', border: 'none', borderCollapse: 'collapse' }}>
                          <thead>
                            {/* Row 1: Header Titles */}
                            <tr style={{ background: 'var(--bg-soft)' }}>
                              <th style={{ width: '28px', textAlign: 'center', padding: '3px 4px', fontSize: '10.5px', whiteSpace: 'nowrap' }}>No</th>
                              <th style={{ width: '115px', padding: '3px 6px', fontSize: '10.5px', whiteSpace: 'nowrap' }}>Material</th>
                              <th style={{ width: '90px', padding: '3px 6px', fontSize: '10.5px', whiteSpace: 'nowrap' }}>ITC</th>
                              <th style={{ width: '220px', maxWidth: '250px', padding: '3px 6px', fontSize: '10.5px', whiteSpace: 'nowrap' }}>Material Description</th>
                              <th className="num" style={{ width: '38px', textAlign: 'center', padding: '3px 4px', fontSize: '10.5px', whiteSpace: 'nowrap' }}>Qty</th>
                              <th style={{ width: '52px', textAlign: 'center', padding: '3px 4px', fontSize: '10.5px', whiteSpace: 'nowrap' }}>Satuan</th>
                              {/* PS Columns */}
                              {group.intervals.map((hmVal, idx) => {
                                const label = group.labels?.[idx] ?? (idx === 0 && isKubota ? 'Initial' : `PS${idx + 1}`)
                                return (
                                  <th
                                    key={idx}
                                    className="num"
                                    style={{ width: '36px', minWidth: '34px', textAlign: 'center', padding: '3px 2px', background: 'var(--panel)', fontSize: '10px', whiteSpace: 'nowrap' }}
                                    title={`${label} (${hmVal} HM)`}
                                  >
                                    {label}
                                  </th>
                                )
                              })}
                              <th style={{ width: '120px', padding: '3px 6px', fontSize: '10.5px', whiteSpace: 'nowrap' }}>Support</th>
                              <th style={{ minWidth: '120px', padding: '3px 6px', fontSize: '10.5px', whiteSpace: 'nowrap' }}>Remarks</th>
                              <th style={{ width: '68px', textAlign: 'center', padding: '3px 4px', fontSize: '10.5px', whiteSpace: 'nowrap' }}>Aksi</th>
                            </tr>
                                                      </thead>
                          <tbody>
                            {group.items.map((row, rIdx) => {
                              return (
                                <tr
                                  key={row.id}
                                  style={{
                                    background: rIdx % 2 === 1 ? 'var(--bg-soft, rgba(0,0,0,0.015))' : 'transparent',
                                    height: '23px',
                                  }}
                                >
                                  <td style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '10px', padding: '2px 4px', whiteSpace: 'nowrap' }}>
                                    {rIdx + 1}
                                  </td>
                                  <td
                                    style={{
                                      fontFamily: 'var(--mono, monospace)',
                                      fontWeight: 700,
                                      color: 'var(--accent)',
                                      padding: '2px 6px',
                                      whiteSpace: 'nowrap',
                                      cursor: 'pointer',
                                    }}
                                    onClick={() => handleCopyMatrixRow(row, group.unitModel)}
                                    title="Klik untuk salin PN & info part ini"
                                  >
                                    {row.material}
                                  </td>
                                  <td className="faint" style={{ fontFamily: 'var(--mono, monospace)', fontSize: '10px', padding: '2px 6px', whiteSpace: 'nowrap' }}>
                                    {row.itc || '—'}
                                  </td>
                                  <td
                                    style={{
                                      width: '220px',
                                      maxWidth: '250px',
                                      padding: '2px 6px',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      fontWeight: 600,
                                    }}
                                    title={row.description}
                                  >
                                    {row.description}
                                  </td>
                                  <td className="num" style={{ width: '38px', fontWeight: 800, textAlign: 'center', padding: '2px 4px', whiteSpace: 'nowrap' }}>
                                    {row.qty}
                                  </td>
                                  <td style={{ width: '52px', textAlign: 'center', padding: '2px 4px', whiteSpace: 'nowrap' }}>
                                    {row.uom === 'Liter' ? (
                                      <span style={{ color: '#0284c7', background: 'rgba(2, 132, 199, 0.12)', border: '1px solid rgba(2, 132, 199, 0.25)', padding: '1px 5px', borderRadius: '4px', fontWeight: 800, fontSize: '10px' }}>
                                        💧 Liter
                                      </span>
                                    ) : (
                                      <span style={{ color: 'var(--muted)', fontSize: '10.5px', fontWeight: 600 }}>{row.uom || 'PC'}</span>
                                    )}
                                  </td>
                                  {/* PS Check / Value Columns matching Excel file */}
                                  {group.intervals.map((hmVal, idx) => {
                                    const isRequired = row.intervals.includes(hmVal)
                                    return (
                                      <td
                                        key={idx}
                                        style={{
                                          width: '36px',
                                          textAlign: 'center',
                                          fontWeight: isRequired ? 800 : 400,
                                          color: isRequired ? 'var(--text)' : 'transparent',
                                          background: isRequired ? 'var(--accent-soft, rgba(37,99,235,0.08))' : 'transparent',
                                          padding: '1px 2px',
                                          fontSize: '10.5px',
                                          whiteSpace: 'nowrap',
                                        }}
                                      >
                                        {isRequired ? '1' : ''}
                                      </td>
                                    )
                                  })}
                                  <td style={{ width: '120px', fontSize: '10.5px', padding: '2px 6px', whiteSpace: 'nowrap' }}>
                                    {row.support ? (
                                      <span
                                        style={{
                                          color: row.support.toLowerCase().includes('customer') ? 'var(--amber, #d97706)' : 'var(--blue, #2563eb)',
                                          fontWeight: 650,
                                        }}
                                      >
                                        {row.support}
                                      </span>
                                    ) : (
                                      <span className="faint">—</span>
                                    )}
                                  </td>
                                  <td className="faint" style={{ minWidth: '120px', fontSize: '10.5px', padding: '2px 6px', whiteSpace: 'nowrap' }}>
                                    {row.remarks || '—'}
                                  </td>
                                  <td style={{ width: '68px', textAlign: 'center', whiteSpace: 'nowrap', padding: '1px 3px' }}>
                                      <button
                                        className="btn small ghost"
                                        onClick={() => handleCopyMatrixRow(row, group.unitModel)}
                                        title="Salin PN & Data Part ini"
                                        style={{ padding: '0 4px', marginRight: 2, fontSize: '10.5px', height: '19px' }}
                                      >
                                        📋
                                      </button>
                                      {canEdit && (
                                        <>
                                          <button
                                            className="btn small ghost"
                                            onClick={() => setEditMatrixRow({ familyId: row.familyId, defaultModel: row.unitModel, row })}
                                            title="Edit Part Matrix"
                                            style={{ padding: '0 4px', marginRight: 2, fontSize: '10.5px', height: '19px' }}
                                          >
                                            ✎
                                          </button>
                                          <button
                                            className="btn small danger ghost"
                                            onClick={() => handleDeleteMatrixRow(row.familyId, row.id)}
                                            title="Hapus Part Matrix"
                                            style={{ padding: '0 4px', fontSize: '10.5px', height: '19px' }}
                                          >
                                            ✕
                                          </button>
                                        </>
                                      )}
                                    </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        )}


      </div>

      {/* Modal Edit / Tambah Karyawan */}
      {editMechanic && (
        <EmployeeModal
          mechanic={editMechanic === 'new' ? undefined : editMechanic}
          onClose={() => setEditMechanic(null)}
        />
      )}

    {/* Modal Konfirmasi Clear Data */}
        {showClearConfirm && (
          <Modal
            title="🧹 Clear Data"
            onClose={() => {
              setShowClearConfirm(false)
              setClearConfirmCode('')
            }}
            footer={
              <>
                <button
                  className="btn ghost"
                  onClick={() => {
                    setShowClearConfirm(false)
                    setClearConfirmCode('')
                  }}
                >
                  ✕ Batal
                </button>
                <span className="grow" />
                <button
                  className="btn danger"
                  disabled={clearConfirmCode.trim().toLowerCase() !== 'hapus'}
                  onClick={() => {
                    if (clearConfirmCode.trim().toLowerCase() !== 'hapus') return
                    if (clearTargets === 'all-plans') {
                      clearAllPlans()
                    } else {
                      clearImportedData(clearMode)
                    }
                    setShowClearConfirm(false)
                    setClearConfirmCode('')
                  }}
                  style={{
                    fontWeight: 700,
                    padding: '8px 24px',
                    opacity: clearConfirmCode.trim().toLowerCase() === 'hapus' ? 1 : 0.45,
                    cursor: clearConfirmCode.trim().toLowerCase() === 'hapus' ? 'pointer' : 'not-allowed',
                  }}
                >
                  🧹 Ya, Hapus
                </button>
              </>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  background: 'var(--danger-soft)',
                  border: '1px solid var(--danger)',
                  borderRadius: 10,
                  padding: '14px 18px',
                  fontSize: 14,
                  fontWeight: 600,
                  color: 'var(--danger)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <span style={{ fontSize: 24 }}>⚠️</span>
                <span>
                  Pilih data yang akan dihapus
                </span>
              </div>

              {/* Daftar pilihan */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                              <label
                                style={{
                                  display: 'flex', alignItems: 'center', gap: 10,
                                  padding: '10px 14px',
                                  background: clearTargets === 'all-plans' ? 'var(--danger-soft)' : 'var(--panel)',
                                  border: `1px solid ${clearTargets === 'all-plans' ? 'var(--danger)' : 'var(--border)'}`,
                                  borderRadius: 8, cursor: 'pointer',
                                }}
                              >
                                <input
                                  type="radio"
                                  name="clearTarget"
                                  checked={clearTargets === 'all-plans'}
                                  onChange={() => setClearTargets('all-plans')}
                                  style={{ width: 18, height: 18, cursor: 'pointer' }}
                                />
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                  <span style={{ fontWeight: 700, fontSize: 14 }}>
                                    🗑️ Hapus Semua Plan Service
                                  </span>
                                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                                    Menghapus seluruh rencana penugasan (service plan) + kebutuhan part terkait.
                                    Part Requirement otomatis terisi ulang saat plan dibuat/diimport.
                                    Data Raw Data (Customer, Karyawan, Unit, Matrix Part) tetap aman.
                                  </span>
                                </div>
                              </label>

                              <label
                                style={{
                                  display: 'flex', alignItems: 'center', gap: 10,
                                  padding: '10px 14px',
                                  background: clearTargets === 'import-only' ? 'var(--danger-soft)' : 'var(--panel)',
                                  border: `1px solid ${clearTargets === 'import-only' ? 'var(--danger)' : 'var(--border)'}`,
                                  borderRadius: 8, cursor: 'pointer',
                                }}
                              >
                                <input
                                  type="radio"
                                  name="clearTarget"
                                  checked={clearTargets === 'import-only'}
                                  onChange={() => setClearTargets('import-only')}
                                  style={{ width: 18, height: 18, cursor: 'pointer' }}
                                />
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                  <span style={{ fontWeight: 700, fontSize: 14 }}>
                                    📄 Hapus Data Import (SAP/Excel) Saja
                                  </span>
                                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                                    Hanya menghapus plan & unit hasil import file. Data manual di Raw Data dipertahankan.
                                  </span>
                                </div>
                              </label>
                            </div>

              {/* Opsi cakupan untuk mode import */}
              {clearTargets === 'import-only' && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
                    Cakupan Hapus
                  </label>
                  <select
                    className="select"
                    value={clearMode}
                    onChange={(e) => setClearMode(e.target.value as 'done-only' | 'all')}
                    style={{ width: '100%' }}
                  >
                    <option value="done-only">
                      Hanya unit yang sudah selesai service (status Done)
                    </option>
                    <option value="all">Semua data import (termasuk yang belum selesai)</option>
                  </select>
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {clearMode === 'done-only'
                      ? 'Hanya menghapus plan & unit import yang statusnya Done. Plan yang masih berjalan/planned dipertahankan.'
                      : 'Menghapus semua plan & unit import. Data manual di Raw Data tetap dipertahankan.'}
                  </span>
                </div>
              )}

              {/* Proteksi Master Data */}
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--good)',
                  borderRadius: 8,
                  padding: '10px 14px',
                  fontSize: 12.5,
                  lineHeight: 1.5,
                }}
              >
                <div style={{ color: 'var(--good)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <span>🛡️</span>
                  <span>Master Data Terlindungi 100% (Tidak Terhapus)</span>
                </div>
                Data <strong>Customer</strong> (PIC, Nomor HP, Lokasi Site), <strong>Karyawan / Mekanik</strong>, <strong>Unit</strong>, dan <strong>Matrix Part</strong> <u>TIDAK AKAN PERNAH TERHAPUS</u> oleh proses ini. Master data adalah acuan utama sistem dan hanya bisa diubah/dihapus secara manual oleh Anda satu per satu di tabel Master.
              </div>

              {/* Konfirmasi Keamanan Ketik "hapus" */}
              <div
                style={{
                  padding: '12px 14px',
                  background: 'var(--panel-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  marginTop: 4,
                }}
              >
                <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)' }}>
                  Ketik kata <span style={{ color: 'var(--danger)', fontFamily: 'monospace', fontSize: 14, background: 'rgba(239, 68, 68, 0.1)', padding: '2px 6px', borderRadius: 4 }}>hapus</span> untuk mengonfirmasi:
                </label>
                <input
                  type="text"
                  className="input"
                  autoFocus
                  placeholder='Ketik "hapus" di sini...'
                  value={clearConfirmCode}
                  onChange={(e) => setClearConfirmCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && clearConfirmCode.trim().toLowerCase() === 'hapus') {
                      if (clearTargets === 'all-plans') {
                        clearAllPlans()
                      } else {
                        clearImportedData(clearMode)
                      }
                      setShowClearConfirm(false)
                      setClearConfirmCode('')
                    }
                  }}
                  style={{
                    borderColor:
                      clearConfirmCode.trim().toLowerCase() === 'hapus'
                        ? 'var(--danger)'
                        : undefined,
                    fontWeight: 650,
                  }}
                />
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {clearConfirmCode.trim().toLowerCase() === 'hapus' ? (
                    <span style={{ color: 'var(--danger)', fontWeight: 650 }}>
                      ✓ Kode sesuai. Tombol hapus sekarang telah aktif.
                    </span>
                  ) : (
                    <span>Untuk mencegah salah pencet, ketik kata <strong>hapus</strong> di atas untuk membuka tombol.</span>
                  )}
                </div>
              </div>
            </div>
          </Modal>
        )}

      {/* Modal Edit / Tambah Part di Service Matrix */}
      {editMatrixRow && (
        <MatrixPartModal
          familyId={editMatrixRow.familyId}
          defaultModel={editMatrixRow.defaultModel}
          row={editMatrixRow.row}
          onClose={() => setEditMatrixRow(null)}
        />
      )}

      {/* Modal Konfirmasi Restore Full Backup */}
      {pendingRestore && (
        <Modal
          title="Konfirmasi Restore Database Penuh"
          onClose={() => setPendingRestore(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: '8px', padding: '12px 14px' }}>
              <div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '10px' }}>
                📁 File Backup: <strong style={{ color: 'var(--text)' }}>{pendingRestore.fileName}</strong>
                {pendingRestore.summary.date && (
                  <span> · Tanggal: <strong>{new Date(pendingRestore.summary.date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</strong></span>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', textAlign: 'center' }}>
                <div style={{ background: 'var(--panel)', padding: '8px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--accent)' }}>{pendingRestore.summary.plans}</div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Plan Service</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: '8px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text)' }}>{pendingRestore.summary.units}</div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Unit</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: '8px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text)' }}>{pendingRestore.summary.customers}</div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Customer</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: '8px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text)' }}>{pendingRestore.summary.mechanics}</div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Karyawan</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: '8px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text)' }}>{pendingRestore.summary.partRequirements}</div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Part Req</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: '8px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text)' }}>{pendingRestore.summary.matrix}</div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Matrix Family</div>
                </div>
              </div>
            </div>

            <div style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger-border)', borderRadius: '8px', padding: '10px 12px', fontSize: '12px', color: 'var(--danger)', lineHeight: 1.5 }}>
              <strong>⚠️ Peringatan:</strong> Proses restore ini akan <strong>menggantikan seluruh database aktif</strong> dengan isi dari file backup ini.
              Sistem akan otomatis mencadangkan data saat ini ke <em>Emergency Snapshot</em> sebagai proteksi tambahan.
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setPendingRestore(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={handleConfirmRestore}
                style={{ background: 'var(--danger)', borderColor: 'var(--danger)', color: '#fff', fontWeight: 700 }}
              >
                Ya, Pulihkan / Restore Seluruh Data
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Modal Karyawan
function EmployeeModal({ mechanic, onClose }: { mechanic?: Mechanic; onClose: () => void }) {
  const create = !mechanic
  const [name, setName] = useState(mechanic?.name ?? '')
  const [role, setRole] = useState(mechanic?.role ?? mechanic?.specialty ?? '')
  const [location, setLocation] = useState(cleanZoneName(mechanic?.location ?? mechanic?.areaZone ?? 'Palembang'))
  const [phone, setPhone] = useState(mechanic?.phone ?? '')
  const [active, setActive] = useState(mechanic?.active ?? true)
  const [err, setErr] = useState('')

  const save = () => {
    if (!name.trim()) return setErr('Nama karyawan wajib diisi')
    const cleanLoc = cleanZoneName(location) || 'Palembang'
    upsert<Mechanic>('mechanics', {
      id: mechanic?.id ?? newId(),
      name: name.trim(),
      role: role.trim() || 'Mekanik',
      specialty: role.trim() || mechanic?.specialty || 'General Service',
      location: cleanLoc,
      areaZone: cleanLoc,
      phone: phone.trim(),
      active,
    })
    onClose()
  }

  return (
    <Modal
      title={`${create ? 'Tambah' : 'Edit'} Data Karyawan`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Batal</button>
          <button className="btn primary" onClick={save}>Simpan</button>
        </>
      }
    >
      {err && <div className="badge red mb">{err}</div>}

      <Field label="Nama Karyawan">
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="mis. Budi Santoso"
          autoFocus
        />
      </Field>
      <div className="field-row">
        <Field label="Bagian / Jabatan">
          <input
            className="input"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="mis. Mekanik, Supervisor, Teknisi, Driver, Admin"
          />
        </Field>
        <Field label="Lokasi / Site (Nama Zona Saja)">
          <input
            className="input"
            list="employee-zone-options"
            value={location}
            onChange={(e) => setLocation(cleanZoneName(e.target.value))}
            placeholder="mis. Palembang, Sekayu, Muara Enim, Lampung"
          />
        </Field>
      </div>
      <div className="field-row">
        <Field label="No HP">
          <input
            className="input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="mis. 0898-5688-301, 08985688301, +62..."
          />
        </Field>
        <Field label="Status">
          <select className="select" value={String(active)} onChange={(e) => setActive(e.target.value === 'true')}>
            <option value="true">Aktif</option>
            <option value="false">Nonaktif</option>
          </select>
        </Field>
      </div>
    </Modal>
  )
}
const MechanicModal = EmployeeModal

// ---------------------------------------------------------------- Modal Item Part Matrix
function MatrixPartModal({
  familyId,
  defaultModel,
  row,
  onClose,
}: {
  familyId?: string
  defaultModel?: string
  row?: MatrixRowItem
  onClose: () => void
}) {
  const { db } = useApp()
  const create = !row

  const initialFamilyId = familyId || db.serviceMatrix[0]?.id || ''
  const initialFamily = db.serviceMatrix.find((m) => m.id === initialFamilyId)

  const [targetFamilyId, setTargetFamilyId] = useState(initialFamilyId)
  const [err, setErr] = useState('')

  // Rekomendasi kategori (product family) + auto-tambah saat isi manual
  const [categorySuggestions, setCategorySuggestions] = useState<string[]>(() =>
    Array.from(new Set(db.serviceMatrix.map((m) => m.productFamily))).filter(Boolean).sort()
  )
  const [categoryOpen, setCategoryOpen] = useState(false)
  const [categoryName, setCategoryName] = useState(() =>
    row ? (db.serviceMatrix.find((m) => m.id === familyId)?.productFamily ?? '') : (db.serviceMatrix.find((m) => m.id === initialFamilyId)?.productFamily ?? '')
  )

  const SUPPORT_SUGGESTIONS = ['By Bina Pertiwi', 'By Customer']
      const PEKERJAAN_SUGGESTIONS = ['FGC', 'PS1', 'PS2', 'PS3']

      // Field umum (satu nilai untuk semua baris part)
      const [unitModel, setUnitModel] = useState(row?.unitModel ?? defaultModel ?? initialFamily?.rows?.[0]?.unitModel ?? '')
      const [pekerjaan, setPekerjaan] = useState(row?.intervals?.length ? row.intervals.map((iv) => (iv === 0 ? 'FGC' : `PS${iv}`)).join(', ') : '')
      const [openDropdown, setOpenDropdown] = useState<'support' | 'pekerjaan' | null>(null)

      // Rekomendasi PN & Description dari matrix (untuk autocomplete)
      const pnSuggestions = useMemo(() => {
        const s = new Set<string>()
        for (const m of db.serviceMatrix) for (const r of (m.rows || [])) if (r.material) s.add(r.material)
        return Array.from(s).sort()
      }, [db.serviceMatrix])
      const descSuggestions = useMemo(() => {
        const s = new Set<string>()
        for (const m of db.serviceMatrix) for (const r of (m.rows || [])) if (r.description) s.add(r.description)
        return Array.from(s).sort()
      }, [db.serviceMatrix])
      const [autoOpen, setAutoOpen] = useState<{ type: 'pn' | 'desc'; id: string } | null>(null)

      interface LocalMatrixItem {
        id: string
        material: string
        itc: string
        description: string
        qty: string
        uom?: string
        support: string
        remarks: string
      }

      const [items, setItems] = useState<LocalMatrixItem[]>(() => {
        if (row) {
          return [{
            id: row.id,
            material: row.material,
            itc: row.itc ?? '',
            description: row.description,
            qty: String(row.qty ?? 1),
            uom: row.uom ?? 'PC',
            support: row.support ?? '',
            remarks: row.remarks ?? '',
          }]
        }
        return [{
          id: newId(),
          material: '',
          itc: '',
          description: '',
          qty: '1',
          uom: 'PC',
          support: '',
          remarks: '',
        }]
      })

      function updateItem(id: string, patch: Partial<LocalMatrixItem>) {
        setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)))
      }

    function addItem() {
        setItems((prev) => [...prev, {
          id: newId(),
          material: '',
          itc: '',
          description: '',
          qty: '1',
          support: '',
          remarks: '',
        }])
      }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((it) => it.id !== id))
  }

  const save = () => {
    const validItems = items.filter((it) => it.material.trim() || it.description.trim())
    if (validItems.length === 0) return setErr('Minimal isi 1 part (PN atau Description)')

    const targetFamily = db.serviceMatrix.find((m) => m.id === targetFamilyId) || db.serviceMatrix[0]
    if (!targetFamily) return setErr('Pilih Kategori matrix')

    // Jika kategori yang diketik bukan family yang ada → buat family baru
    let saveFamily = targetFamily
    const catName = categoryName.trim()
    if (catName && catName.toLowerCase() !== targetFamily.productFamily.toLowerCase()) {
      const existing = db.serviceMatrix.find((m) => m.productFamily.toLowerCase() === catName.toLowerCase())
      if (existing) {
        saveFamily = existing
      } else {
        const newFamilyId = newId()
        saveFamily = {
          id: newFamilyId,
          productFamily: catName,
          intervals: [50, 200, 400, 800, 1000, 2000],
          labels: ['PS1 (50H)', 'PS2 (200H)', 'PS3 (400H)', 'PS4 (800H)', 'PS5 (1000H)', 'PS6 (2000H)'],
          rows: [],
        }
        upsert<ServiceMatrixEntry>('serviceMatrix', saveFamily)
      }
    }

    const existingRows = saveFamily.rows ?? []
    let updatedRows = [...existingRows]

    validItems.forEach((it) => {
          // Parse pekerjaan → intervals (FGC → 0, PS1 → 50, dst). Jika tidak bisa parse, pakai interval family default.
          const pekerjaanParts = pekerjaan.split(/[,;\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean)
          let intervals: number[] = []
          if (pekerjaanParts.length > 0) {
            intervals = pekerjaanParts.map((p) => {
              if (p === 'FGC') return 0
              const m = p.match(/PS(\d+)/)
              if (m) {
                const idx = parseInt(m[1], 10) - 1
                return saveFamily.intervals[idx] ?? saveFamily.intervals[0]
              }
              const num = parseInt(p, 10)
              return Number.isFinite(num) ? num : saveFamily.intervals[0]
            })
          } else {
            intervals = saveFamily.intervals
          }

          const newRow: MatrixRowItem = {
            id: it.id,
            unitModel: unitModel.trim() || 'All Models',
        material: it.material.trim(),
        itc: it.itc.trim() || undefined,
        description: it.description.trim(),
        qty: Number(it.qty) || 1,
        uom: it.uom?.trim() || 'PC',
        intervals,
        support: it.support.trim() || undefined,
        remarks: it.remarks.trim() || undefined,
      }

      const existingIdx = updatedRows.findIndex((r) => r.id === it.id)
      if (existingIdx >= 0) updatedRows[existingIdx] = newRow
      else updatedRows.push(newRow)
    })

    upsert<ServiceMatrixEntry>('serviceMatrix', {
      ...saveFamily,
      rows: updatedRows,
    })

    onClose()
  }

  return (
    <Modal
      title={`${create ? 'Tambah' : 'Edit'} Item Part Service Matrix`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Batal</button>
          <button className="btn primary" onClick={save}>Simpan ke Matrix</button>
        </>
      }
    >
      {err && <div className="badge red mb">{err}</div>}

      <div className="field-row">
              <Field label="Kategori">
                <div style={{ position: 'relative' }}>
                  <input
                    className="input"
                    value={categoryName}
                    onFocus={() => setCategoryOpen(true)}
                    onBlur={() => setTimeout(() => setCategoryOpen(false), 150)}
                    onChange={(e) => {
                      const v = e.target.value
                      setCategoryName(v)
                      const fam = db.serviceMatrix.find((m) => m.productFamily.toLowerCase() === v.trim().toLowerCase())
                      if (fam) setTargetFamilyId(fam.id)
                      const c = v.trim()
                      if (c) setCategorySuggestions((prev) => (prev.includes(c) ? prev : [...prev, c].sort()))
                    }}
                    placeholder="Pilih / ketik kategori"
                  />
                  {categoryOpen && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', maxHeight: 160, overflowY: 'auto', minWidth: 180 }}>
                      {categorySuggestions.map((c) => (
                        <div
                          key={c}
                          onMouseDown={(e) => {
                            e.preventDefault()
                            setCategoryName(c)
                            const fam = db.serviceMatrix.find((m) => m.productFamily === c)
                            if (fam) setTargetFamilyId(fam.id)
                            setCategoryOpen(false)
                          }}
                          style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-soft)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          {c}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Field>
              <Field label="Model Unit">
                <input className="input" value={unitModel} onChange={(e) => setUnitModel(e.target.value)} placeholder="mis. B2420" />
              </Field>
              <Field label="Pekerjaan">
                <div style={{ position: 'relative' }}>
                  <input
                    className="input"
                    value={pekerjaan}
                    onFocus={() => setOpenDropdown('pekerjaan')}
                    onBlur={() => setTimeout(() => setOpenDropdown(null), 150)}
                    onChange={(e) => setPekerjaan(e.target.value)}
                    placeholder="Pilih / ketik pekerjaan"
                  />
                  {openDropdown === 'pekerjaan' && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', minWidth: 90 }}>
                      {PEKERJAAN_SUGGESTIONS.map((s) => (
                        <div
                          key={s}
                          onMouseDown={(e) => { e.preventDefault(); setPekerjaan(s); setOpenDropdown(null) }}
                          style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-soft)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          {s}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Field>
            </div>

            <div style={{ marginTop: 8, marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>Daftar Part ({items.length})</span>
              <button type="button" className="btn small ghost" onClick={addItem}>＋ Tambah Baris</button>
            </div>

            <div style={{ overflowX: 'auto' }}>
                          <table className="data" style={{ fontSize: 12, width: '100%' }}>
                                          <thead>
                                            <tr>
                                              <th style={{ width: 32 }}>#</th>
                                              <th style={{ width: 140 }}>PN</th>
                                              <th>Description</th>
                                              <th style={{ width: 65, textAlign: 'center' }}>Qty</th>
                                              <th style={{ width: 85, textAlign: 'center' }}>Satuan</th>
                                              <th style={{ width: 140 }}>Penyedia</th>
                                              <th style={{ width: 40, textAlign: 'center' }}>Aksi</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {items.map((it, idx) => (
                                              <tr key={it.id}>
                                                <td className="num">{idx + 1}</td>
                                                <td>
                                                  <div style={{ position: 'relative' }}>
                                                    <input className="input small" value={it.material || it.itc} onFocus={() => setAutoOpen({ type: 'pn', id: it.id })} onBlur={() => setTimeout(() => setAutoOpen(null), 150)} onChange={(e) => updateItem(it.id, { material: e.target.value })} placeholder="mis. W52SP-30037" title="PN (atau ITC jika interchange/update part)" style={{ fontFamily: 'var(--mono, monospace)', fontWeight: 700, width: '100%', color: 'var(--muted)' }} />
                                                    {autoOpen?.type === 'pn' && autoOpen.id === it.id && (
                                                      <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', maxHeight: 160, overflowY: 'auto', minWidth: 180 }}>
                                                        {pnSuggestions.filter((s) => s.toLowerCase().includes((it.material || it.itc).toLowerCase())).map((s) => (
                                                          <div key={s} onMouseDown={(e) => { e.preventDefault(); updateItem(it.id, { material: s }); setAutoOpen(null) }} style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }} onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-soft)')} onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}>{s}</div>
                                                        ))}
                                                      </div>
                                                    )}
                                                  </div>
                                                </td>
                                                <td>
                                                  <div style={{ position: 'relative' }}>
                                                    <input className="input small" value={it.description} onFocus={() => setAutoOpen({ type: 'desc', id: it.id })} onBlur={() => setTimeout(() => setAutoOpen(null), 150)} onChange={(e) => updateItem(it.id, { description: e.target.value })} placeholder="mis. KUBOTA ENGINE OIL (5 L)" style={{ width: '100%', color: 'var(--muted)' }} />
                                                    {autoOpen?.type === 'desc' && autoOpen.id === it.id && (
                                                      <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', maxHeight: 160, overflowY: 'auto', minWidth: 220 }}>
                                                        {descSuggestions.filter((s) => s.toLowerCase().includes(it.description.toLowerCase())).map((s) => (
                                                          <div key={s} onMouseDown={(e) => { e.preventDefault(); updateItem(it.id, { description: s }); setAutoOpen(null) }} style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }} onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-soft)')} onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}>{s}</div>
                                                        ))}
                                                      </div>
                                                    )}
                                                  </div>
                                                </td>
                                                <td>
                                                  <input type="number" min="1" className="input small" value={it.qty} onChange={(e) => updateItem(it.id, { qty: e.target.value })} placeholder="1" style={{ textAlign: 'center', fontWeight: 700, width: '100%', color: 'var(--muted)' }} />
                                                </td>
                                                <td>
                                                  <input
                                                    className="input small"
                                                    value={it.uom || 'PC'}
                                                    onChange={(e) => updateItem(it.id, { uom: e.target.value })}
                                                    placeholder="PC/Liter"
                                                    style={{ textAlign: 'center', fontWeight: 700, width: '100%', color: 'var(--text)' }}
                                                    title="Satuan: PC, Liter, Pail, Drum, Set, dll."
                                                  />
                                                </td>
                                                <td>
                                                  <div style={{ position: 'relative' }}>
                                                    <input className="input small" value={it.support} onFocus={() => setOpenDropdown('support')} onBlur={() => setTimeout(() => setOpenDropdown(null), 150)} onChange={(e) => updateItem(it.id, { support: e.target.value })} placeholder="mis. By Bina Pertiwi" style={{ width: '100%', color: 'var(--muted)' }} />
                                                    {openDropdown === 'support' && (
                                                      <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', minWidth: 160 }}>
                                                        {SUPPORT_SUGGESTIONS.filter((s) => s.toLowerCase().includes(it.support.toLowerCase())).map((s) => (
                                                          <div
                                                            key={s}
                                                            onMouseDown={(e) => { e.preventDefault(); updateItem(it.id, { support: s }); setOpenDropdown(null) }}
                                                            style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }}
                                                            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-soft)')}
                                                            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                                                          >
                                                            {s}
                                                          </div>
                                                        ))}
                                                      </div>
                                                    )}
                                                  </div>
                                                </td>
                                    <td style={{ textAlign: 'center' }}>
                                      <button type="button" className="icon-btn" style={{ width: 24, height: 24, color: 'var(--danger)' }} onClick={() => removeItem(it.id)} title="Hapus baris">×</button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
            </div>
          </Modal>
        )
      }
