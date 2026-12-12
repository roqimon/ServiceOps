import React, { useState, useEffect, useMemo, useRef, Suspense, lazy } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { upsert, savePlanParts } from '../db'
import type { ServicePlan, PartRequirement } from '../types'
import { useAuth } from '../auth'
import { useApp } from '../useApp'
import { useIsMobile } from '../utils/useIsMobile'
import { SERVICEOPS_BRANCHES } from '../data/branches'
import { NationalStockView } from '../components/stock/NationalStockView'
import { parseRplFile, type ParsedRplResult } from '../services/rplParser'
import {
  getAllProjects,
  saveProject,
  deleteProject,
  createProjectFromRpl,
  evaluateProjectReadiness,
  type SourcingProject,
} from '../services/projectStorage'
import { notify } from '../notify'
import { STOCK_SYNC_EVENT, PROJECTS_SYNC_EVENT, reEvaluateAllProjects } from '../services/stockSyncService'

const DemandFinder = lazy(() => import('./DemandFinder'))

export default function Sourcing() {
  const isMobile = useIsMobile(768)
  const { currentBranch, canEdit, isSuperAdmin } = useAuth()
  const { db } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()

  // Branch asal yang aktif otomatis dari akun login
  const originBranch = currentBranch || 'PLB'

  // URL query prefill jika diarahkan dari Spare Part shortage button
  const initialQuery = useMemo(() => searchParams.get('query') || searchParams.get('q') || '', [searchParams])
  const autoRun = useMemo(() => searchParams.get('auto') === '1' || searchParams.get('auto') === 'true', [searchParams])

  // Sub Tab Switcher: 'projects' (Project & RPL Tracker) | 'checker' (Cek Stok) | 'demand-finder' (Demand Finder) | 'update-stock' (Update Stock)
  const tabParam = searchParams.get('tab')
  const activeTab: 'projects' | 'checker' | 'demand-finder' | 'update-stock' = useMemo(() => {
    if (tabParam === 'checker') return 'checker'
    if (tabParam === 'demand-finder') return 'demand-finder'
    if (tabParam === 'update-stock' || tabParam === 'database') return 'update-stock'
    if (tabParam === 'projects') return 'projects'
    return initialQuery ? 'checker' : 'projects'
  }, [tabParam, initialQuery])

  const handleTabChange = (newTab: 'projects' | 'checker' | 'demand-finder' | 'update-stock') => {
    if (newTab !== 'projects') {
      setSelectedProjectId(null)
    }
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('tab', newTab)
      return next
    })
  }

  // State Proyek
  const [projects, setProjects] = useState<SourcingProject[]>(() => getAllProjects())
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const [projectFilterStatus, setProjectFilterStatus] = useState<string>('all')
  const [projectSearch, setProjectSearch] = useState<string>('')

  // State Upload RPL (Multi-file Drag & Drop)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isParsingRpl, setIsParsingRpl] = useState(false)
  const [isRplDragging, setIsRplDragging] = useState(false)
  const [parsedPreview, setParsedPreview] = useState<ParsedRplResult | null>(null)
  const [customProjectName, setCustomProjectName] = useState('')

  // State Filter Item di Detail Proyek
  const [itemStatusFilter, setItemStatusFilter] = useState<'all' | 'ready-local' | 'sourcing' | 'empty'>('all')
  const [itemSearchQuery, setItemSearchQuery] = useState('')
  const [isEvaluating, setIsEvaluating] = useState(false)
  const [itemSortField, setItemSortField] = useState<'no' | 'partNumber' | 'description' | 'neededQty' | 'status' | 'localQty' | null>(null)
  const [itemSortDirection, setItemSortDirection] = useState<'asc' | 'desc' | null>(null)
  const [projectItemViewMode, setProjectItemViewMode] = useState<'cards' | 'table'>('cards')

  // State Edit Nama Proyek & Panduan Status
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [editingTitleValue, setEditingTitleValue] = useState('')
  const [showStatusGuide, setShowStatusGuide] = useState(false)

  // Refresh list proyek
  const refreshProjects = () => {
    setProjects(getAllProjects())
  }

  // Simpan perubahan nama proyek
  const handleSaveTitle = () => {
    if (!canEdit) {
      notify('Mode hanya baca: Anda tidak memiliki izin untuk mengubah nama proyek.', 'err')
      return
    }
    if (!selectedProject || !editingTitleValue.trim()) return
    const updated = { ...selectedProject, name: editingTitleValue.trim() }
    saveProject(updated)
    refreshProjects()
    setIsEditingTitle(false)
    notify('Nama proyek berhasil diperbarui!', 'ok')
  }

  // Sinkronisasi otomatis dua arah: ketika stok diupdate di menu Spare Part atau Update Stock, refresh project tracker
  useEffect(() => {
    setProjects(getAllProjects())
  }, [db.sourcingProjects])

  useEffect(() => {
    const handleSync = (e: any) => {
      refreshProjects()
      if (e?.type === PROJECTS_SYNC_EVENT && e?.detail?.updatedCount) {
        notify(`🔄 Evaluasi Stok Otomatis: ${e.detail.updatedCount} Proyek diperbarui terhadap data stok terbaru!`, 'ok')
      }
    }

    window.addEventListener(STOCK_SYNC_EVENT, handleSync)
    window.addEventListener(PROJECTS_SYNC_EVENT, handleSync)

    return () => {
      window.removeEventListener(STOCK_SYNC_EVENT, handleSync)
      window.removeEventListener(PROJECTS_SYNC_EVENT, handleSync)
    }
  }, [originBranch])

  // Cegah browser membuka file saat user salah jatuhkan di luar area dropzone
  useEffect(() => {
    const block = (e: DragEvent) => e.preventDefault()
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => {
      window.removeEventListener('dragover', block)
      window.removeEventListener('drop', block)
    }
  }, [])

  const selectedProject = useMemo(() => {
    if (!selectedProjectId) return null
    return projects.find((p) => p.id === selectedProjectId) || null
  }, [selectedProjectId, projects])

  // Rincian kuantitas pieces untuk diagram detail proyek
  const projectPiecesSummary = useMemo(() => {
    if (!selectedProject) return { readyPieces: 0, sourcingPieces: 0, emptyPieces: 0, totalPieces: 0 }
    let r = 0, s = 0, e = 0, tot = 0
    for (const it of selectedProject.items) {
      const q = it.neededQty || 1
      tot += q
      if (it.status === 'ready-local') r += q
      else if (it.status === 'sourcing') s += q
      else e += q
    }
    return { readyPieces: r, sourcingPieces: s, emptyPieces: e, totalPieces: tot }
  }, [selectedProject])

  // Handle proses satu atau banyak file RPL Excel (.xls / .xlsx) dengan Drag & Drop
  const handleProcessRplFiles = async (files: FileList | File[]) => {
    if (!canEdit) {
      notify('Mode hanya baca: Hanya Editor yang dapat mengunggah file RPL.', 'err')
      return
    }
    if (!files || files.length === 0) return

    setIsParsingRpl(true)
    let successCount = 0
    let lastCreatedId: string | null = null
    const errors: string[] = []

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      if (!file.name.match(/\.(xlsx|xls)$/i)) {
        errors.push(`"${file.name}" bukan file Excel (.xls/.xlsx)`)
        continue
      }

      try {
        const parsed = await parseRplFile(file)
        if (!parsed || parsed.items.length === 0) {
          errors.push(`"${file.name}" tidak berisi Part Number yang valid`)
          continue
        }

        const defaultName = [
          parsed.jobType || 'Project',
          parsed.model ? `Unit ${parsed.model}` : '',
          parsed.customerName || '',
        ]
          .filter(Boolean)
          .join(' - ')

        const newProj = createProjectFromRpl(parsed, originBranch, defaultName || file.name)
        const evaluated = await evaluateProjectReadiness(newProj, originBranch, db.stockPplb || {})
        saveProject(evaluated)
        successCount++
        lastCreatedId = evaluated.id
      } catch (err: any) {
        errors.push(`Gagal ${file.name}: ${err?.message || 'Format tidak didukung'}`)
      }
    }

    refreshProjects()
    setIsParsingRpl(false)

    if (successCount > 0) {
      notify(`✅ Berhasil membaca & membuat ${successCount} project dari file RPL!`, 'ok')
      if (successCount === 1 && lastCreatedId) {
        setSelectedProjectId(lastCreatedId)
      }
    }
    if (errors.length > 0) {
      notify(`Sebagian file gagal: ${errors.join(', ')}`, 'err')
    }
  }

  const handleRplFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) {
      notify('Mode hanya baca: Hanya Editor yang dapat mengunggah file RPL.', 'err')
      return
    }
    if (e.target.files) {
      handleProcessRplFiles(e.target.files)
      e.target.value = ''
    }
  }

  // Simpan hasil preview RPL sebagai Proyek baru
  const handleSaveParsedProject = async () => {
    if (!canEdit) {
      notify('Mode hanya baca: Anda tidak memiliki izin untuk membuat proyek baru.', 'err')
      return
    }
    if (!parsedPreview) return

    const newProj = createProjectFromRpl(parsedPreview, originBranch, customProjectName)
    saveProject(newProj)
    refreshProjects()
    setParsedPreview(null)

    // Langsung jalankan evaluasi kesiapan stok pertama kali
    notify('Mengevaluasi kesiapan stok proyek...', 'ok')
    const evaluated = await evaluateProjectReadiness(newProj, originBranch, db.stockPplb || {})
    refreshProjects()
    setSelectedProjectId(evaluated.id)
    handleTabChange('projects')
    notify(`Proyek "${evaluated.name}" berhasil dibuat & dievaluasi!`, 'ok')
  }

  // Jalankan evaluasi ulang kesiapan stok terhadap database
  const handleReevaluateProject = async (proj: SourcingProject) => {
    try {
      setIsEvaluating(true)
      const evaluated = await evaluateProjectReadiness(proj, originBranch, db.stockPplb || {})
      refreshProjects()
      notify('Kesiapan stok proyek berhasil diperbarui!', 'ok')
    } catch (err) {
      notify('Gagal mengevaluasi stok proyek', 'err')
    } finally {
      setIsEvaluating(false)
    }
  }

  // Handler kirim kebutuhan project/RPL ke Spare Part (/parts) sebagai Plan bertipe Non-PS / REQ SERVICE
  const handlePublishToParts = (proj: SourcingProject) => {
    if (!canEdit) {
      notify('Aksi ditolak: Hanya Editor yang dapat menerbitkan kebutuhan ke Spare Part.', 'err')
      return
    }

    const planId = `plan-rpl-${proj.id}`
    const todayStr = new Date().toISOString().slice(0, 10)
    const custName = (proj.customerName || '').trim() || (proj.name || '').trim() || 'PART REQ'

    const existingPlan = (db.servicePlans || []).find((p) => p.id === planId)
    const confirmMsg = existingPlan
      ? `Kebutuhan proyek "${proj.name}" sudah pernah diterbitkan. Apakah ingin memperbarui daftar spare part di menu /parts?`
      : `Terbitkan seluruh kebutuhan part (${proj.items.length} item) dari proyek "${proj.name}" ke menu Spare Part (/parts)?`

    if (!window.confirm(confirmMsg)) return

    // 1. Buat ServicePlan bertipe Non-PS
    const newPlan: ServicePlan = {
      id: planId,
      customerName: custName,
      unitModel: proj.model || 'Fleet Multi-Unit',
      serial: proj.serialNo || '-',
      plannedDate: proj.createdAt ? proj.createdAt.slice(0, 10) : todayStr,
      baseDate: proj.createdAt ? proj.createdAt.slice(0, 10) : todayStr,
      serviceType: 'Non-PS',
      job: 'Non-PS',
      basis: 'manual',
      status: proj.status === 'completed' ? 'done' : 'planned',
      partStatus: proj.status === 'ready' ? 'ready' : (proj.summary?.readyLocalSku ? 'partial' : 'not-ready'),
      partReady: proj.status === 'ready',
      location: proj.originBranch || originBranch,
      branch: proj.originBranch || originBranch,
      workOrderNo: proj.name,
      notes: `Diterbitkan dari RPL Sourcing: ${proj.name}. File: ${proj.fileName || '-'}`,
      createdAt: proj.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    // 2. Buat PartRequirement untuk masing-masing item RPL
    const partReqs: PartRequirement[] = proj.items.map((it, idx) => ({
      id: `pr-${planId}-${idx + 1}`,
      servicePlanId: planId,
      material: it.partNumber.trim().toUpperCase(),
      description: it.description || it.partNumber,
      qty: it.neededQty || 1,
      uom: it.uom || 'PC',
      support: 'Support By Bina Pertiwi',
      note: it.section || it.remarks || ('RPL: ' + proj.name),
      status: 'pending',
    }))

    upsert('servicePlans', newPlan)
    savePlanParts(
      planId,
      newPlan.partStatus as any,
      partReqs.map((it) => ({
        id: it.id,
        material: it.material,
        description: it.description,
        qty: it.qty,
        uom: it.uom,
        support: it.support,
        note: it.note,
      }))
    )

    notify(`✅ Sukses menerbitkan ${partReqs.length} kebutuhan part ke menu Spare Part!`, 'ok')
    if (window.confirm('Buka halaman Spare Part (/parts) sekarang untuk melihat data?')) {
      navigate('/parts?serviceJob=Non-PS')
    }
  }

  // Export Surat Permintaan STO / Rekap Project ke Excel
  const handleExportProjectExcel = async (proj: SourcingProject) => {
    const XLSX = await import('xlsx')
    const rows = proj.items.map((it, idx) => {
      const localQ = it.localQty ?? it.branchStocks?.[originBranch] ?? 0
      let ket = 'Kosong'
      if (localQ >= it.neededQty) {
        ket = 'Full'
      } else {
        const parts: string[] = []
        if (localQ > 0) parts.push(`${originBranch}(${localQ})`)
        if (it.branchStocks) {
          for (const [bCode, bQty] of Object.entries(it.branchStocks)) {
            if (bCode !== originBranch && bQty > 0) {
              parts.push(`${bCode}(${bQty})`)
            }
          }
        }
        if (parts.length > 0) {
          ket = parts.join(' ')
        }
      }

      return {
        No: idx + 1,
        'Part Number': it.partNumber,
        Deskripsi: it.description,
        'Jumlah Dibutuhkan': it.neededQty,
        Satuan: it.uom,
        [`Stok ${originBranch}`]: localQ,
        'Total Se-IW': it.nationalTotalQty || 0,
        'Status Kesiapan':
          it.status === 'ready-local' ? 'Siap Lokal' : it.status === 'sourcing' ? 'Perlu STO' : 'Kosong Nasional',
        Keterangan: ket,
        Remarks: it.remarks || '',
      }
    })

    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'RPL & Sourcing STO')

    const cleanTitle = (proj.name || 'Project_Sourcing').replace(/[^a-zA-Z0-9_-]/g, '_')
    XLSX.writeFile(wb, `${cleanTitle}_STO_Sourcing.xlsx`)
    notify('File Excel STO berhasil di-download', 'ok')
  }

  // Filter daftar project
  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (projectFilterStatus !== 'all' && p.status !== projectFilterStatus) return false
      if (projectSearch.trim()) {
        const q = projectSearch.toLowerCase()
        const matchName = p.name.toLowerCase().includes(q)
        const matchCust = (p.customerName || '').toLowerCase().includes(q)
        const matchModel = (p.model || '').toLowerCase().includes(q)
        if (!matchName && !matchCust && !matchModel) return false
      }
      return true
    })
  }, [projects, projectFilterStatus, projectSearch])

  // Handler sorting item project
  const handleItemSort = (field: 'no' | 'partNumber' | 'description' | 'neededQty' | 'status' | 'localQty') => {
    if (itemSortField === field) {
      if (itemSortDirection === 'asc') setItemSortDirection('desc')
      else if (itemSortDirection === 'desc') {
        setItemSortField(null)
        setItemSortDirection(null)
      }
    } else {
      setItemSortField(field)
      setItemSortDirection('asc')
    }
  }

  const renderItemSortIndicator = (field: 'no' | 'partNumber' | 'description' | 'neededQty' | 'status' | 'localQty') => {
    if (itemSortField !== field || !itemSortDirection) {
      return <span style={{ opacity: 0.35, marginLeft: '4px', fontSize: '10px' }}>↕</span>
    }
    return (
      <span style={{ color: 'var(--accent)', marginLeft: '4px', fontSize: '11px', fontWeight: 800 }}>
        {itemSortDirection === 'asc' ? '▲' : '▼'}
      </span>
    )
  }

  // Filter & Sort part items di dalam detail project terpilih
  const filteredProjectItems = useMemo(() => {
    if (!selectedProject) return []
    const indexed = selectedProject.items.map((it, idx) => ({ ...it, _origIndex: idx }))
    let list = indexed.filter((it) => {
      if (itemStatusFilter !== 'all' && it.status !== itemStatusFilter) return false
      if (itemSearchQuery.trim()) {
        const q = itemSearchQuery.toLowerCase()
        const matchPn = it.partNumber.toLowerCase().includes(q)
        const matchDesc = it.description.toLowerCase().includes(q)
        if (!matchPn && !matchDesc) return false
      }
      return true
    })

    if (!itemSortField || !itemSortDirection) return list

    return [...list].sort((a, b) => {
      let cmp = 0
      if (itemSortField === 'no') {
        cmp = a._origIndex - b._origIndex
      } else if (itemSortField === 'partNumber') {
        cmp = a.partNumber.localeCompare(b.partNumber)
      } else if (itemSortField === 'description') {
        cmp = (a.description || '').localeCompare(b.description || '')
      } else if (itemSortField === 'neededQty') {
        cmp = (a.neededQty || 0) - (b.neededQty || 0)
      } else if (itemSortField === 'status') {
        const aStatus = a.status || ''
        const bStatus = b.status || ''
        cmp = aStatus.localeCompare(bStatus)
      } else if (itemSortField === 'localQty') {
        const aQ = a.localQty ?? a.branchStocks?.[originBranch] ?? 0
        const bQ = b.localQty ?? b.branchStocks?.[originBranch] ?? 0
        cmp = aQ - bQ
      }
      return itemSortDirection === 'asc' ? cmp : -cmp
    })
  }, [selectedProject, itemStatusFilter, itemSearchQuery, itemSortField, itemSortDirection, originBranch])

  // Pagination untuk part item di dalam detail project agar render DOM cepat & aman
  const [projectPageSize, setProjectPageSize] = useState<number>(50)
  const [projectCurrentPage, setProjectCurrentPage] = useState<number>(1)

  useEffect(() => {
    setProjectCurrentPage(1)
  }, [itemStatusFilter, itemSearchQuery, selectedProjectId, itemSortField, itemSortDirection])

  const totalProjectPages = projectPageSize === 0 ? 1 : Math.max(1, Math.ceil(filteredProjectItems.length / projectPageSize))

  const paginatedProjectItems = useMemo(() => {
    if (projectPageSize === 0) return filteredProjectItems
    const start = (projectCurrentPage - 1) * projectPageSize
    return filteredProjectItems.slice(start, start + projectPageSize)
  }, [filteredProjectItems, projectCurrentPage, projectPageSize])

  // Grouping rekomendasi STO per cabang
  const stoSummaryByBranch = useMemo(() => {
    if (!selectedProject) return []
    const branchMap = new Map<string, { branchCode: string; count: number; pieces: number }>()

    for (const it of selectedProject.items) {
      if (it.status === 'sourcing' && it.recommendedBranch && it.recommendedBranch !== originBranch) {
        const code = it.recommendedBranch
        if (!branchMap.has(code)) {
          branchMap.set(code, { branchCode: code, count: 0, pieces: 0 })
        }
        const b = branchMap.get(code)!
        b.count++
        b.pieces += it.neededQty
      }
    }

    return Array.from(branchMap.values()).sort((a, b) => b.count - a.count)
  }, [selectedProject, originBranch])

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--text)' }}>
      {/* 1. STICKY TOPBAR HEADER */}
      <header
        className="topbar"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          padding: isMobile ? '8px 12px' : '10px 24px',
          position: 'sticky',
          top: 0,
          zIndex: 50,
          background: 'color-mix(in srgb, var(--panel) 85%, transparent)',
          backdropFilter: 'blur(16px)',
          borderBottom: '1px solid var(--border)',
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
          {/* Judul Halaman */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h1 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0, fontSize: '18px' }}>
              <span>⚡</span> Sourcing
            </h1>
            {!isMobile && (
              <span style={{ fontSize: '12px', color: 'var(--muted)', fontWeight: 500 }}>
                · Cek Stok Se-IW & Monitoring RPL Project
              </span>
            )}
          </div>

          {/* Navigasi 3 Tab Utama */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginLeft: isMobile ? '0' : 'auto', width: isMobile ? '100%' : 'auto' }}>
            <div
              style={{
                display: 'flex',
                background: 'var(--bg-soft)',
                padding: '3px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                gap: '3px',
                width: isMobile ? '100%' : 'auto',
                justifyContent: isMobile ? 'space-between' : 'flex-start',
              }}
            >
              {/* Tab 1: Project & RPL Tracker */}
              <button
                type="button"
                onClick={() => handleTabChange('projects')}
                style={{
                  flex: isMobile ? '1 1 auto' : 'none',
                  justifyContent: 'center',
                  padding: isMobile ? '6px 6px' : '5px 12px',
                  fontSize: isMobile ? '11.5px' : '12px',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  background: activeTab === 'projects' ? 'var(--panel)' : 'transparent',
                  color: activeTab === 'projects' ? '#ea580c' : 'var(--muted)',
                  boxShadow: activeTab === 'projects' ? 'var(--shadow-xs)' : 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
                title="Monitoring kebutuhan part proyek khusus, overhaul engine, major repair, dan upload RPL"
              >
                <span>📋</span>
                <span>{isMobile ? 'RPL Tracker' : 'Project & RPL Tracker'}</span>
                {projects.length > 0 && (
                  <span
                    style={{
                      background: activeTab === 'projects' ? '#ea580c' : 'var(--border)',
                      color: activeTab === 'projects' ? '#ffffff' : 'var(--text)',
                      fontSize: '10px',
                      padding: '1px 5px',
                      borderRadius: '10px',
                      fontWeight: 800,
                    }}
                  >
                    {projects.length}
                  </span>
                )}
              </button>

              {/* Tab 2: Cek Stok */}
              <button
                type="button"
                onClick={() => handleTabChange('checker')}
                style={{
                  flex: isMobile ? '1 1 auto' : 'none',
                  justifyContent: 'center',
                  padding: isMobile ? '6px 6px' : '5px 12px',
                  fontSize: isMobile ? '11.5px' : '12px',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  background: activeTab === 'checker' ? 'var(--panel)' : 'transparent',
                  color: activeTab === 'checker' ? 'var(--accent)' : 'var(--muted)',
                  boxShadow: activeTab === 'checker' ? 'var(--shadow-xs)' : 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
                title="Pencarian cepat stok part manual atau bulk se-Indonesia (12 cabang)"
              >
                <span>🔍</span>
                <span>Cek Stok</span>
              </button>

              {/* Tab 3: Demand Finder */}
              <button
                type="button"
                onClick={() => handleTabChange('demand-finder')}
                style={{
                  flex: isMobile ? '1 1 auto' : 'none',
                  justifyContent: 'center',
                  padding: isMobile ? '6px 6px' : '5px 12px',
                  fontSize: isMobile ? '11.5px' : '12px',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  background: activeTab === 'demand-finder' ? 'var(--panel)' : 'transparent',
                  color: activeTab === 'demand-finder' ? 'var(--accent)' : 'var(--muted)',
                  boxShadow: activeTab === 'demand-finder' ? 'var(--shadow-xs)' : 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
                title="Demand Finder & Fleet Intelligence"
              >
                <span>🎯</span>
                <span>Demand Finder</span>
              </button>

              {/* Tab 3: Update Stock (Database Cabang) */}
              <button
                type="button"
                onClick={() => handleTabChange('update-stock')}
                style={{
                  flex: isMobile ? '1 1 auto' : 'none',
                  justifyContent: 'center',
                  padding: isMobile ? '6px 6px' : '5px 12px',
                  fontSize: isMobile ? '11.5px' : '12px',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  background: activeTab === 'update-stock' ? 'var(--panel)' : 'transparent',
                  color: activeTab === 'update-stock' ? 'var(--accent)' : 'var(--muted)',
                  boxShadow: activeTab === 'update-stock' ? 'var(--shadow-xs)' : 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
                title="Upload file stok dari berbagai cabang (Database Cabang)"
              >
                <span>🔄</span>
                <span>{isMobile ? 'Update DB' : 'Update Stock'}</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* 2. BODY CONTENT */}
      <main style={{ padding: isMobile ? '12px' : '16px 24px' }}>
        {/* TAB 1: CEK STOK PART SATUAN / BULK */}
        {activeTab === 'checker' && (
          <div>
            <NationalStockView
              forcedSubTab="checker"
              hideSubTabSwitcher={true}
              defaultOriginBranch={originBranch}
              initialSearchQuery={initialQuery}
              autoExecuteOnMount={autoRun}
            />
          </div>
        )}

        {/* TAB 3: DEMAND FINDER */}
        {activeTab === 'demand-finder' && (
          <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)' }}>Memuat Demand Finder...</div>}>
            <DemandFinder />
          </Suspense>
        )}

        {/* TAB 4: UPDATE STOCK CABANG (DATABASE CABANG) */}
        {activeTab === 'update-stock' && (
          <div>
            <NationalStockView
              forcedSubTab="database"
              hideSubTabSwitcher={true}
              defaultOriginBranch={originBranch}
              canEdit={canEdit}
              canClearAll={isSuperAdmin}
            />
          </div>
        )}

        {/* TAB 3: PROJECT & RPL TRACKER */}
        {activeTab === 'projects' && (
          <div>
            {/* Input file tersembunyi untuk upload RPL Excel */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".xls,.xlsx"
              style={{ display: 'none' }}
              onChange={handleRplFileUpload}
            />

            {/* A. DETAIL VIEW JIKA SUDAH PILIH SATU PROYEK */}
            {selectedProject ? (
              <div>
                {/* Header Navigasi Proyek */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: isMobile ? 'column' : 'row',
                    alignItems: isMobile ? 'stretch' : 'center',
                    justifyContent: 'space-between',
                    gap: isMobile ? '10px' : '12px',
                    marginBottom: '16px',
                    paddingBottom: '12px',
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'stretch' : 'center', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => setSelectedProjectId(null)}
                        style={{ fontSize: '12px', padding: '5px 10px', fontWeight: 700 }}
                      >
                        ← Kembali ke Daftar
                      </button>

                      {isMobile && (
                        <select
                          value={selectedProject.status}
                          disabled={!canEdit}
                          onChange={(e) => {
                            if (!canEdit) return
                            const s = e.target.value as any
                            const updated = { ...selectedProject, status: s }
                            saveProject(updated)
                            refreshProjects()
                            notify(`Status proyek diubah ke ${s}`, 'ok')
                          }}
                          className="select"
                          style={{
                            height: '30px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            opacity: !canEdit ? 0.7 : 1,
                            cursor: !canEdit ? 'not-allowed' : 'pointer',
                          }}
                          title={!canEdit ? 'Mode hanya baca: Hanya Editor yang dapat mengubah status proyek' : 'Ubah status proyek'}
                        >
                          <option value="draft">📝 Draft</option>
                          <option value="sourcing">⚡ Sourcing</option>
                          <option value="ready">🟢 Ready</option>
                          <option value="completed">🏁 Selesai</option>
                        </select>
                      )}
                    </div>

                    <div>
                      {isEditingTitle ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <input
                            type="text"
                            className="input"
                            value={editingTitleValue}
                            onChange={(e) => setEditingTitleValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveTitle()
                              if (e.key === 'Escape') setIsEditingTitle(false)
                            }}
                            autoFocus
                            placeholder="Masukkan nama proyek / RPL..."
                            style={{ height: '32px', fontSize: '13px', fontWeight: 800, flex: 1, minWidth: isMobile ? '160px' : '280px' }}
                          />
                          <button
                            type="button"
                            className="btn small primary"
                            onClick={handleSaveTitle}
                            style={{ padding: '4px 10px', fontSize: '11.5px', fontWeight: 800 }}
                          >
                            💾 Simpan
                          </button>
                          <button
                            type="button"
                            className="btn small ghost"
                            onClick={() => setIsEditingTitle(false)}
                            style={{ padding: '4px 8px', fontSize: '11.5px' }}
                          >
                            ✖️
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <h2 style={{ margin: 0, fontSize: isMobile ? '15px' : '16px', fontWeight: 800 }}>{selectedProject.name}</h2>
                          {canEdit && (
                            <button
                              type="button"
                              className="btn small ghost"
                              onClick={() => {
                                setIsEditingTitle(true)
                                setEditingTitleValue(selectedProject.name)
                              }}
                              style={{
                                padding: '2px 7px',
                                fontSize: '11px',
                                color: 'var(--accent)',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                borderRadius: '4px',
                              }}
                              title="Ubah Nama Proyek / RPL agar lebih mudah dipahami"
                            >
                              ✏️ Edit
                            </button>
                          )}
                        </div>
                      )}
                      <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
                        Customer: <b>{selectedProject.customerName || '-'}</b> · Model:{' '}
                        <b>{selectedProject.model || '-'}</b> · Pekerjaan: <b>{selectedProject.jobType || '-'}</b>
                      </div>
                    </div>
                  </div>

                  {/* Aksi Proyek */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
                    {!isMobile && (
                      <select
                        value={selectedProject.status}
                        disabled={!canEdit}
                        onChange={(e) => {
                          if (!canEdit) return
                          const s = e.target.value as any
                          const updated = { ...selectedProject, status: s }
                          saveProject(updated)
                          refreshProjects()
                          notify(`Status proyek diubah ke ${s}`, 'ok')
                        }}
                        className="select"
                        style={{
                          height: '32px',
                          fontSize: '12px',
                          fontWeight: 700,
                          opacity: !canEdit ? 0.7 : 1,
                          cursor: !canEdit ? 'not-allowed' : 'pointer',
                        }}
                        title={!canEdit ? 'Mode hanya baca: Hanya Editor yang dapat mengubah status proyek' : 'Ubah tahapan pengerjaan proyek (Draft -> Sourcing -> Ready -> Completed)'}
                      >
                        <option value="draft">📝 Draft</option>
                        <option value="sourcing">⚡ Sourcing In-Progress</option>
                        <option value="ready">🟢 Ready to Assemble</option>
                        <option value="completed">🏁 Completed</option>
                      </select>
                    )}

                    <button
                      type="button"
                      className="btn small ghost"
                      onClick={() => setShowStatusGuide((prev) => !prev)}
                      style={{
                        flex: isMobile ? '1 1 auto' : 'none',
                        fontSize: '11.5px',
                        padding: '5px 8px',
                        fontWeight: 700,
                        color: showStatusGuide ? 'var(--accent)' : 'var(--muted)',
                        background: showStatusGuide ? 'var(--bg-soft)' : 'transparent',
                        border: '1px solid var(--border)',
                        justifyContent: 'center',
                      }}
                      title="Pelajari tahapan status proyek dan fungsi Evaluasi Stok"
                    >
                      ℹ️ Panduan
                    </button>

                    <button
                      type="button"
                      className="btn small ghost"
                      disabled={isEvaluating}
                      onClick={() => handleReevaluateProject(selectedProject)}
                      style={{
                        flex: isMobile ? '1 1 auto' : 'none',
                        fontSize: '11.5px',
                        padding: '5px 10px',
                        fontWeight: 700,
                        border: '1px solid var(--border)',
                        justifyContent: 'center',
                      }}
                      title="Hitung ulang kesiapan stok terhadap data gudang 12 cabang terbaru"
                    >
                      🔄 {isEvaluating ? 'Evaluasi…' : 'Evaluasi Stok'}
                    </button>

                    <button
                      type="button"
                      className="btn small"
                      onClick={() => handlePublishToParts(selectedProject)}
                      style={{
                        flex: isMobile ? '1 1 100%' : 'none',
                        fontSize: '11.5px',
                        padding: '6px 12px',
                        fontWeight: 800,
                        justifyContent: 'center',
                        background: '#7c3aed',
                        color: '#ffffff',
                        border: 'none',
                      }}
                      title="Kirim dan sinkronkan daftar part RPL ini ke menu Spare Part (/parts) dengan kategori Non-PS / REQ SERVICE"
                    >
                      📦 Kirim ke Spare Part (/parts)
                    </button>
                    <button
                      type="button"
                      className="btn small primary"
                      onClick={() => handleExportProjectExcel(selectedProject)}
                      style={{
                        flex: isMobile ? '1 1 100%' : 'none',
                        fontSize: '11.5px',
                        padding: '6px 12px',
                        fontWeight: 700,
                        justifyContent: 'center',
                      }}
                      title="Download Surat Permintaan STO & Kebutuhan Part Project dalam format Excel"
                    >
                      📥 Download Excel STO
                    </button>
                  </div>
                </div>

                {/* Panduan Alur Status & Evaluasi Stok (Expandable) */}
                {showStatusGuide && (
                  <div
                    className="card"
                    style={{
                      padding: '14px 16px',
                      borderRadius: '8px',
                      background: 'var(--panel)',
                      border: '1px solid var(--accent)',
                      marginBottom: '16px',
                      fontSize: '12.5px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <div style={{ fontWeight: 800, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--accent)' }}>
                        <span>ℹ️</span> Panduan Tahapan Status Proyek & Fungsi Evaluasi Stok
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowStatusGuide(false)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', fontSize: '14px' }}
                      >
                        ✕
                      </button>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(4, 1fr)', gap: '10px', marginBottom: '12px' }}>
                      <div style={{ background: 'var(--bg-soft)', padding: '10px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                        <div style={{ fontWeight: 800, color: 'var(--text)' }}>📝 1. Draft</div>
                        <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '4px' }}>
                          RPL baru diunggah. Daftar kebutuhan part tercatat dan sedang dianalisis kesiapannya.
                        </div>
                      </div>
                      <div style={{ background: 'var(--bg-soft)', padding: '10px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                        <div style={{ fontWeight: 800, color: '#ea580c' }}>⚡ 2. Sourcing In-Progress</div>
                        <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '4px' }}>
                          Sedang proses transfer stok (STO) dari cabang-cabang lain yang memiliki stok ke cabang lokal.
                        </div>
                      </div>
                      <div style={{ background: 'var(--bg-soft)', padding: '10px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                        <div style={{ fontWeight: 800, color: '#10b981' }}>🟢 3. Ready to Assemble</div>
                        <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '4px' }}>
                          Seluruh part telah 100% lengkap di gudang cabang lokal ({originBranch}). Unit siap dieksekusi pekerjaan/overhaul.
                        </div>
                      </div>
                      <div style={{ background: 'var(--bg-soft)', padding: '10px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                        <div style={{ fontWeight: 800, color: '#3b82f6' }}>🏁 4. Completed</div>
                        <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '4px' }}>
                          Pekerjaan overhaul/servis selesai, seluruh part terpasang, dan unit telah siap diserahterimakan.
                        </div>
                      </div>
                    </div>

                    <div style={{ background: 'rgba(59, 130, 246, 0.08)', padding: '9px 12px', borderRadius: '6px', border: '1px solid rgba(59, 130, 246, 0.25)', fontSize: '11.5px', color: 'var(--text)' }}>
                      <b>🔄 Tombol Evaluasi Stok:</b> Klik tombol ini setelah Anda mengunggah database stok cabang baru di tab <i>Update Stock</i> atau saat ada stok baru tiba. Sistem akan mencocokkan ulang seluruh part terhadap database terkini, memperbarui diagram kesiapan, serta memperbarui rincian stok cabang <code>PLB(X) JKT(X)...</code> secara otomatis.
                    </div>
                  </div>
                )}

                {/* 1. DIAGRAM DETAIL STATUS SPARE PART */}
                {selectedProject.summary && (
                  <div
                    className="card"
                    style={{
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      borderRadius: '10px',
                      padding: '16px',
                      marginBottom: '18px',
                      boxShadow: 'var(--shadow-xs)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '18px' }}>📊</span>
                        <span style={{ fontSize: '14px', fontWeight: 800 }}>Diagram Detail Status Spare Part</span>
                        <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                          · {selectedProject.summary.totalSku} SKU ({projectPiecesSummary.totalPieces.toLocaleString()} pcs)
                        </span>
                      </div>
                    </div>

                    {/* Progress Bar 3 Segmen (Ready Lokal, Sourcing STO, Kosong Nasional) */}
                    <div style={{ marginBottom: '14px' }}>
                      <div
                        style={{
                          display: 'flex',
                          height: '22px',
                          width: '100%',
                          borderRadius: '999px',
                          overflow: 'hidden',
                          background: 'var(--bg-soft)',
                          border: '1px solid var(--border)',
                          boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.1)',
                        }}
                      >
                        {selectedProject.summary.readyLocalPercent > 0 && (
                          <div
                            style={{
                              width: `${selectedProject.summary.readyLocalPercent}%`,
                              background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#fff',
                              fontSize: '11px',
                              fontWeight: 800,
                              transition: 'width 0.4s ease',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              padding: '0 4px',
                            }}
                            title={`🟢 Ready Lokal (${originBranch}): ${selectedProject.summary.readyLocalSku} SKU (${selectedProject.summary.readyLocalPercent}%)`}
                          >
                            {selectedProject.summary.readyLocalPercent >= 10 ? `${selectedProject.summary.readyLocalPercent}% Siap (${originBranch})` : ''}
                          </div>
                        )}
                        {selectedProject.summary.sourcingPercent > 0 && (
                          <div
                            style={{
                              width: `${selectedProject.summary.sourcingPercent}%`,
                              background: 'linear-gradient(135deg, #f97316 0%, #ea580c 100%)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#fff',
                              fontSize: '11px',
                              fontWeight: 800,
                              transition: 'width 0.4s ease',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              padding: '0 4px',
                            }}
                            title={`🟡 Sourcing Cabang Lain: ${selectedProject.summary.sourcingSku} SKU (${selectedProject.summary.sourcingPercent}%)`}
                          >
                            {selectedProject.summary.sourcingPercent >= 10 ? `${selectedProject.summary.sourcingPercent}% Sourcing STO` : ''}
                          </div>
                        )}
                        {selectedProject.summary.emptyPercent > 0 && (
                          <div
                            style={{
                              width: `${selectedProject.summary.emptyPercent}%`,
                              background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#fff',
                              fontSize: '11px',
                              fontWeight: 800,
                              transition: 'width 0.4s ease',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              padding: '0 4px',
                            }}
                            title={`🔴 Kosong Nasional: ${selectedProject.summary.emptySku} SKU (${selectedProject.summary.emptyPercent}%)`}
                          >
                            {selectedProject.summary.emptyPercent >= 10 ? `${selectedProject.summary.emptyPercent}% Kosong` : ''}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 4 Interactive KPI Cards */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)',
                        gap: isMobile ? '8px' : '12px',
                      }}
                    >
                      <div
                        className="card"
                        onClick={() => setItemStatusFilter('all')}
                        style={{
                          padding: isMobile ? '8px 10px' : '12px',
                          borderRadius: '8px',
                          background: itemStatusFilter === 'all' ? 'var(--bg-soft)' : 'var(--panel)',
                          border: itemStatusFilter === 'all' ? '2px solid var(--accent)' : '1px solid var(--border)',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ fontSize: isMobile ? '9.5px' : '11px', color: 'var(--muted)', fontWeight: 700 }}>TOTAL KEBUTUHAN</div>
                        <div style={{ fontSize: isMobile ? '16px' : '20px', fontWeight: 900, marginTop: '2px' }}>
                          {selectedProject.summary.totalSku}{' '}
                          <span style={{ fontSize: isMobile ? '10.5px' : '12px', fontWeight: 500, color: 'var(--muted)' }}>
                            SKU ({projectPiecesSummary.totalPieces.toLocaleString()} pcs)
                          </span>
                        </div>
                      </div>

                      <div
                        className="card"
                        onClick={() => setItemStatusFilter('ready-local')}
                        style={{
                          padding: isMobile ? '8px 10px' : '12px',
                          borderRadius: '8px',
                          background: itemStatusFilter === 'ready-local' ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.08)',
                          border: itemStatusFilter === 'ready-local' ? '2px solid #10b981' : '1px solid rgba(16, 185, 129, 0.3)',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ fontSize: isMobile ? '9.5px' : '11px', color: '#10b981', fontWeight: 700 }}>
                          🟢 READY LOKAL ({originBranch})
                        </div>
                        <div style={{ fontSize: isMobile ? '16px' : '20px', fontWeight: 900, color: '#10b981', marginTop: '2px' }}>
                          {selectedProject.summary.readyLocalPercent}%{' '}
                          <span style={{ fontSize: isMobile ? '10.5px' : '12px', fontWeight: 600 }}>
                            ({selectedProject.summary.readyLocalSku} SKU)
                          </span>
                        </div>
                      </div>

                      <div
                        className="card"
                        onClick={() => setItemStatusFilter('sourcing')}
                        style={{
                          padding: isMobile ? '8px 10px' : '12px',
                          borderRadius: '8px',
                          background: itemStatusFilter === 'sourcing' ? 'rgba(234, 88, 12, 0.16)' : 'rgba(234, 88, 12, 0.08)',
                          border: itemStatusFilter === 'sourcing' ? '2px solid #ea580c' : '1px solid rgba(234, 88, 12, 0.3)',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ fontSize: isMobile ? '9.5px' : '11px', color: '#ea580c', fontWeight: 700 }}>
                          🟡 SOURCING CABANG
                        </div>
                        <div style={{ fontSize: isMobile ? '16px' : '20px', fontWeight: 900, color: '#ea580c', marginTop: '2px' }}>
                          {selectedProject.summary.sourcingPercent}%{' '}
                          <span style={{ fontSize: isMobile ? '10.5px' : '12px', fontWeight: 600 }}>
                            ({selectedProject.summary.sourcingSku} SKU)
                          </span>
                        </div>
                      </div>

                      <div
                        className="card"
                        onClick={() => setItemStatusFilter('empty')}
                        style={{
                          padding: isMobile ? '8px 10px' : '12px',
                          borderRadius: '8px',
                          background: itemStatusFilter === 'empty' ? 'rgba(239, 68, 68, 0.16)' : 'rgba(239, 68, 68, 0.08)',
                          border: itemStatusFilter === 'empty' ? '2px solid #ef4444' : '1px solid rgba(239, 68, 68, 0.3)',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ fontSize: isMobile ? '9.5px' : '11px', color: '#ef4444', fontWeight: 700 }}>🔴 KOSONG NASIONAL</div>
                        <div style={{ fontSize: isMobile ? '16px' : '20px', fontWeight: 900, color: '#ef4444', marginTop: '2px' }}>
                          {selectedProject.summary.emptyPercent}%{' '}
                          <span style={{ fontSize: isMobile ? '10.5px' : '12px', fontWeight: 600 }}>
                            ({selectedProject.summary.emptySku} SKU)
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Rekomendasi Sourcing STO per Cabang */}
                    {stoSummaryByBranch.length > 0 && (
                      <div
                        style={{
                          marginTop: '14px',
                          paddingTop: '12px',
                          borderTop: '1px solid var(--border)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ fontSize: '12px', fontWeight: 800, color: '#ea580c' }}>
                          ⚡ Rekomendasi Sumber STO:
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          {stoSummaryByBranch.map((b) => (
                            <span
                              key={b.branchCode}
                              style={{
                                padding: '3px 9px',
                                background: 'var(--bg-soft)',
                                border: '1px solid var(--border)',
                                borderRadius: '6px',
                                fontSize: '11.5px',
                                fontWeight: 700,
                              }}
                            >
                              🏢 <b>{b.branchCode}</b>: {b.count} part ({b.pieces} pcs)
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Filter & Search Part Item */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: isMobile ? 'column' : 'row',
                    alignItems: isMobile ? 'stretch' : 'center',
                    justifyContent: 'space-between',
                    gap: isMobile ? '8px' : '10px',
                    marginBottom: '12px',
                  }}
                >
                  <div className="mobile-chip-scroller" style={{ margin: 0, width: isMobile ? '100%' : 'auto' }}>
                    <button
                      type="button"
                      onClick={() => setItemStatusFilter('all')}
                      style={{
                        padding: '4px 10px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        background: itemStatusFilter === 'all' ? 'var(--panel)' : 'transparent',
                        color: itemStatusFilter === 'all' ? 'var(--accent)' : 'var(--muted)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Semua ({selectedProject.items.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setItemStatusFilter('ready-local')}
                      style={{
                        padding: '4px 10px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        background: itemStatusFilter === 'ready-local' ? 'var(--panel)' : 'transparent',
                        color: itemStatusFilter === 'ready-local' ? '#10b981' : 'var(--muted)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      🟢 Ready Lokal ({selectedProject.summary?.readyLocalSku || 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setItemStatusFilter('sourcing')}
                      style={{
                        padding: '4px 10px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        background: itemStatusFilter === 'sourcing' ? 'var(--panel)' : 'transparent',
                        color: itemStatusFilter === 'sourcing' ? '#ea580c' : 'var(--muted)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      🟡 Sourcing ({selectedProject.summary?.sourcingSku || 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setItemStatusFilter('empty')}
                      style={{
                        padding: '4px 10px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        background: itemStatusFilter === 'empty' ? 'var(--panel)' : 'transparent',
                        color: itemStatusFilter === 'empty' ? '#ef4444' : 'var(--muted)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      🔴 Kosong ({selectedProject.summary?.emptySku || 0})
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', width: isMobile ? '100%' : 'auto' }}>
                    {isMobile && (
                      <div style={{ display: 'inline-flex', background: 'var(--bg-soft)', padding: '2px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${projectItemViewMode === 'cards' ? 'btn-primary' : 'btn-secondary'}`}
                          style={{ padding: '3px 8px', fontSize: '11px', border: 'none', borderRadius: '4px', fontWeight: projectItemViewMode === 'cards' ? 800 : 500 }}
                          onClick={() => setProjectItemViewMode('cards')}
                        >
                          📱 Kartu
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${projectItemViewMode === 'table' ? 'btn-primary' : 'btn-secondary'}`}
                          style={{ padding: '3px 8px', fontSize: '11px', border: 'none', borderRadius: '4px', fontWeight: projectItemViewMode === 'table' ? 800 : 500 }}
                          onClick={() => setProjectItemViewMode('table')}
                        >
                          📄 Tabel
                        </button>
                      </div>
                    )}

                    <input
                      type="text"
                      placeholder="Cari Part Number / Deskripsi..."
                      value={itemSearchQuery}
                      onChange={(e) => setItemSearchQuery(e.target.value)}
                      className="input"
                      style={{ height: '30px', fontSize: '11.5px', flex: isMobile ? 1 : 'none', minWidth: isMobile ? '100px' : '220px' }}
                    />
                  </div>
                </div>

                {/* Kontainer Daftar Part: Mobile Cards atau Tabel Spreadsheet */}
                <div className="table-card" style={{ borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border)' }}>
                  {isMobile && projectItemViewMode === 'cards' ? (
                    <div style={{ padding: '10px' }}>
                      {filteredProjectItems.length === 0 ? (
                        <div style={{ padding: '24px', textAlign: 'center', color: 'var(--muted)' }}>
                          Tidak ada part yang sesuai filter.
                        </div>
                      ) : (
                        paginatedProjectItems.map((it, idx) => {
                          const rowNum = (it as any)._origIndex !== undefined ? (it as any)._origIndex + 1 : idx + 1
                          const localQ = it.localQty ?? it.branchStocks?.[originBranch] ?? 0
                          const isFullLocal = localQ >= it.neededQty

                          // Kumpulkan seluruh cabang yang ada stok
                          const availableBranches: Array<{ code: string; qty: number; isLocal: boolean }> = []
                          if (localQ > 0) {
                            availableBranches.push({ code: originBranch, qty: localQ, isLocal: true })
                          }
                          if (it.branchStocks) {
                            for (const [bCode, bQty] of Object.entries(it.branchStocks)) {
                              if (bCode !== originBranch && bQty > 0) {
                                availableBranches.push({ code: bCode, qty: bQty, isLocal: false })
                              }
                            }
                          }

                          return (
                            <div key={it.id || idx} className="rpl-mobile-item-card">
                              {/* Header Card: No, PN, Section & Status */}
                              <div className="rpl-mobile-item-top">
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 700 }}>
                                    #{rowNum}
                                  </span>
                                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '13px' }}>
                                    {it.partNumber}
                                  </span>
                                  {it.section && (
                                    <span
                                      style={{
                                        fontSize: '10px',
                                        padding: '1px 5px',
                                        background: 'var(--bg)',
                                        borderRadius: '4px',
                                        color: 'var(--muted)',
                                      }}
                                    >
                                      {it.section}
                                    </span>
                                  )}
                                </div>

                                {/* Status */}
                                <div>
                                  {isFullLocal ? (
                                    <span
                                      className="badge badge-green"
                                      style={{
                                        background: 'rgba(16, 185, 129, 0.18)',
                                        color: '#10b981',
                                        border: '1px solid rgba(16, 185, 129, 0.4)',
                                        padding: '2px 8px',
                                        borderRadius: '4px',
                                        fontWeight: 800,
                                        fontSize: '11px',
                                      }}
                                    >
                                      🟢 Full {originBranch}
                                    </span>
                                  ) : availableBranches.length === 0 ? (
                                    <span
                                      className="badge badge-danger"
                                      style={{
                                        background: 'rgba(239, 68, 68, 0.12)',
                                        color: '#ef4444',
                                        border: '1px solid rgba(239, 68, 68, 0.35)',
                                        padding: '2px 8px',
                                        borderRadius: '4px',
                                        fontWeight: 700,
                                        fontSize: '11px',
                                      }}
                                    >
                                      🔴 Kosong
                                    </span>
                                  ) : (
                                    <span
                                      className="badge badge-orange"
                                      style={{
                                        background: 'rgba(234, 88, 12, 0.14)',
                                        color: '#ea580c',
                                        border: '1px solid rgba(234, 88, 12, 0.35)',
                                        padding: '2px 8px',
                                        borderRadius: '4px',
                                        fontWeight: 800,
                                        fontSize: '11px',
                                      }}
                                    >
                                      ⚡ Sourcing STO
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Description */}
                              <div style={{ fontSize: '12px', color: 'var(--text)' }}>
                                {it.description || '-'}
                              </div>

                              {/* Meta Info Grid */}
                              <div
                                style={{
                                  display: 'grid',
                                  gridTemplateColumns: '1fr 1fr',
                                  gap: '8px',
                                  background: 'var(--bg-soft)',
                                  padding: '7px 10px',
                                  borderRadius: '6px',
                                  fontSize: '11.5px',
                                }}
                              >
                                <div>
                                  <span style={{ fontSize: '10px', color: 'var(--muted)', fontWeight: 700, display: 'block' }}>KEBUTUHAN:</span>
                                  <span style={{ fontWeight: 800 }}>{it.neededQty} {it.uom}</span>
                                </div>
                                <div>
                                  <span style={{ fontSize: '10px', color: 'var(--muted)', fontWeight: 700, display: 'block' }}>STOK {originBranch} (LOKAL):</span>
                                  <span
                                    style={{
                                      fontWeight: 800,
                                      fontFamily: 'var(--font-mono)',
                                      color: localQ >= it.neededQty ? '#10b981' : localQ > 0 ? '#ea580c' : '#ef4444',
                                    }}
                                  >
                                    {localQ > 0 ? `🟢 ${localQ}` : '🔴 0'} {it.uom}
                                  </span>
                                </div>
                              </div>

                              {/* Branch stocks chips if sourcing needed */}
                              {!isFullLocal && availableBranches.length > 0 && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', paddingTop: '2px' }}>
                                  <span style={{ fontSize: '10.5px', color: 'var(--muted)', fontWeight: 700 }}>Sumber:</span>
                                  {availableBranches.map((b) => (
                                    <span
                                      key={b.code}
                                      style={{
                                        background: b.isLocal ? 'rgba(16, 185, 129, 0.16)' : 'rgba(234, 88, 12, 0.14)',
                                        color: b.isLocal ? '#10b981' : '#ea580c',
                                        border: b.isLocal ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(234, 88, 12, 0.35)',
                                        padding: '1px 5px',
                                        borderRadius: '4px',
                                        fontWeight: 800,
                                        fontSize: '10.5px',
                                        fontFamily: 'monospace',
                                      }}
                                    >
                                      {b.code}({b.qty})
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )
                        })
                      )}
                    </div>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                      <thead>
                        <tr style={{ background: 'var(--panel-2)', borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                          <th
                            style={{ padding: '8px 10px', width: '40px', cursor: 'pointer', userSelect: 'none' }}
                            onClick={() => handleItemSort('no')}
                            title="Klik untuk mengurutkan Nomor Urut"
                          >
                            No {renderItemSortIndicator('no')}
                          </th>
                          <th
                            style={{ padding: '8px 10px', cursor: 'pointer', userSelect: 'none' }}
                            onClick={() => handleItemSort('partNumber')}
                            title="Klik untuk mengurutkan Part Number"
                          >
                            Part Number {renderItemSortIndicator('partNumber')}
                          </th>
                          <th
                            style={{ padding: '8px 10px', cursor: 'pointer', userSelect: 'none' }}
                            onClick={() => handleItemSort('description')}
                            title="Klik untuk mengurutkan Deskripsi"
                          >
                            Deskripsi {renderItemSortIndicator('description')}
                          </th>
                          <th
                            style={{ padding: '8px 10px', textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}
                            onClick={() => handleItemSort('neededQty')}
                            title="Klik untuk mengurutkan Kebutuhan"
                          >
                            Butuh {renderItemSortIndicator('neededQty')}
                          </th>
                          <th
                            style={{ padding: '8px 10px', textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}
                            onClick={() => handleItemSort('status')}
                            title="Klik untuk mengurutkan Keterangan / Status"
                          >
                            Keterangan {renderItemSortIndicator('status')}
                          </th>
                          <th
                            style={{ padding: '8px 10px', textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}
                            onClick={() => handleItemSort('localQty')}
                            title={`Klik untuk mengurutkan Stok ${originBranch}`}
                          >
                            Stok {originBranch} {renderItemSortIndicator('localQty')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredProjectItems.length === 0 ? (
                          <tr>
                            <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: 'var(--muted)' }}>
                              Tidak ada part yang sesuai filter.
                            </td>
                          </tr>
                        ) : (
                          paginatedProjectItems.map((it, idx) => {
                            const rowNum = (it as any)._origIndex !== undefined ? (it as any)._origIndex + 1 : idx + 1
                            return (
                              <tr
                                key={it.id || idx}
                                style={{
                                  borderBottom: '1px solid var(--border)',
                                  background: idx % 2 === 0 ? 'var(--panel)' : 'var(--bg-soft)',
                                }}
                              >
                                <td style={{ padding: '6px 10px', color: 'var(--muted)', textAlign: 'center' }}>{rowNum}</td>
                                <td style={{ padding: '6px 10px', fontWeight: 800, fontFamily: 'monospace' }}>
                                  {it.partNumber}
                                </td>
                                <td style={{ padding: '6px 10px', color: 'var(--text)' }}>
                                  {it.description || '-'}
                                  {it.section && (
                                    <span
                                      style={{
                                        marginLeft: '6px',
                                        fontSize: '10px',
                                        padding: '1px 5px',
                                        background: 'var(--bg)',
                                        borderRadius: '4px',
                                        color: 'var(--muted)',
                                      }}
                                    >
                                      {it.section}
                                    </span>
                                  )}
                                </td>
                                <td style={{ padding: '6px 10px', textAlign: 'center', fontWeight: 700 }}>
                                  {it.neededQty} {it.uom}
                                </td>
                                {/* Kolom Keterangan: Jika Full -> Hijau Full; Jika Kurang -> Tampilkan Seluruh Stok Cabang yang Ada PLB(X) JKT(X)... */}
                                <td style={{ padding: '6px 10px', textAlign: 'center' }}>
                                  {(() => {
                                    const localQ = it.localQty ?? it.branchStocks?.[originBranch] ?? 0
                                    // 1. Jika stok cabang lokal sudah mencukupi kebutuhan
                                    if (localQ >= it.neededQty) {
                                      return (
                                        <span
                                          className="badge badge-green"
                                          style={{
                                            background: 'rgba(16, 185, 129, 0.18)',
                                            color: '#10b981',
                                            border: '1px solid rgba(16, 185, 129, 0.4)',
                                            padding: '2px 8px',
                                            borderRadius: '4px',
                                            fontWeight: 800,
                                            fontSize: '11.5px',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          🟢 Full
                                        </span>
                                      )
                                    }

                                    // 2. Kumpulkan seluruh cabang yang memiliki stok (Lokal + Cabang-Cabang Lain)
                                    const availableBranches: Array<{ code: string; qty: number; isLocal: boolean }> = []
                                    if (localQ > 0) {
                                      availableBranches.push({ code: originBranch, qty: localQ, isLocal: true })
                                    }
                                    if (it.branchStocks) {
                                      for (const [bCode, bQty] of Object.entries(it.branchStocks)) {
                                        if (bCode !== originBranch && bQty > 0) {
                                          availableBranches.push({ code: bCode, qty: bQty, isLocal: false })
                                        }
                                      }
                                    }

                                    // 3. Jika tidak ada cabang manapun yang memiliki stok
                                    if (availableBranches.length === 0) {
                                      return (
                                        <span
                                          className="badge badge-danger"
                                          style={{
                                            background: 'rgba(239, 68, 68, 0.12)',
                                            color: '#ef4444',
                                            border: '1px solid rgba(239, 68, 68, 0.35)',
                                            padding: '2px 8px',
                                            borderRadius: '4px',
                                            fontWeight: 700,
                                            fontSize: '11px',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          🔴 Kosong
                                        </span>
                                      )
                                    }

                                    // 4. Jika stok lokal kurang, tampilkan seluruh stok cabang yang ada: misal PLB(2) JKT(5) PKB(3)
                                    return (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          gap: '4px',
                                          flexWrap: 'wrap',
                                        }}
                                      >
                                        {availableBranches.map((b) => (
                                          <span
                                            key={b.code}
                                            style={{
                                              background: b.isLocal ? 'rgba(16, 185, 129, 0.16)' : 'rgba(234, 88, 12, 0.14)',
                                              color: b.isLocal ? '#10b981' : '#ea580c',
                                              border: b.isLocal ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(234, 88, 12, 0.35)',
                                              padding: '2px 6px',
                                              borderRadius: '4px',
                                              fontWeight: 800,
                                              fontSize: '11px',
                                              whiteSpace: 'nowrap',
                                              fontFamily: 'monospace',
                                            }}
                                            title={`Stok ${b.code}: ${b.qty} pcs (${b.isLocal ? 'Gudang Lokal' : 'Sourcing STO'})`}
                                          >
                                            {b.code}({b.qty})
                                          </span>
                                        ))}
                                      </div>
                                    )
                                  })()}
                                </td>
                                <td
                                  style={{
                                    padding: '6px 10px',
                                    textAlign: 'center',
                                    fontWeight: 800,
                                    color: (it.localQty || 0) >= it.neededQty ? '#10b981' : (it.localQty || 0) > 0 ? '#ea580c' : '#ef4444',
                                  }}
                                >
                                  {it.localQty || 0}
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                  {/* Pagination Controls untuk Tabel Detail Part Project */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 12px',
                      background: 'var(--panel-2)',
                      borderTop: '1px solid var(--border)',
                      flexWrap: 'wrap',
                      gap: '8px',
                      fontSize: '12px',
                    }}
                  >
                    <div style={{ color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>
                        Menampilkan{' '}
                        <strong style={{ color: 'var(--text)' }}>
                          {filteredProjectItems.length === 0
                            ? 0
                            : `${projectPageSize === 0 ? 1 : (projectCurrentPage - 1) * projectPageSize + 1}–${projectPageSize === 0 ? filteredProjectItems.length : Math.min(projectCurrentPage * projectPageSize, filteredProjectItems.length)}`}
                        </strong>{' '}
                        dari <strong style={{ color: 'var(--text)' }}>{filteredProjectItems.length}</strong> part
                      </span>
                      {filteredProjectItems.length < (selectedProject.items?.length || 0) && (
                        <span style={{ fontSize: '11px', color: 'var(--faint)' }}>
                          (difilter dari {selectedProject.items.length} total)
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--muted)', fontSize: '11.5px' }}>
                        <span>Baris:</span>
                        <select
                          className="select"
                          value={projectPageSize}
                          onChange={(e) => {
                            setProjectPageSize(Number(e.target.value))
                            setProjectCurrentPage(1)
                          }}
                          style={{ height: '26px', padding: '1px 6px', fontSize: '11.5px', borderRadius: '4px' }}
                        >
                          <option value={25}>25</option>
                          <option value={50}>50</option>
                          <option value={100}>100</option>
                          <option value={0}>Semua ({filteredProjectItems.length})</option>
                        </select>
                      </div>

                      {totalProjectPages > 1 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            disabled={projectCurrentPage <= 1}
                            onClick={() => setProjectCurrentPage(1)}
                            style={{ padding: '3px 7px', fontSize: '11px' }}
                            title="Halaman Pertama"
                          >
                            ⏮
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            disabled={projectCurrentPage <= 1}
                            onClick={() => setProjectCurrentPage((p) => Math.max(1, p - 1))}
                            style={{ padding: '3px 8px', fontSize: '11px', fontWeight: 700 }}
                            title="Halaman Sebelumnya"
                          >
                            ◀
                          </button>
                          <span style={{ padding: '0 6px', fontWeight: 700, fontSize: '11.5px', color: 'var(--text)' }}>
                            {projectCurrentPage} / {totalProjectPages}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            disabled={projectCurrentPage >= totalProjectPages}
                            onClick={() => setProjectCurrentPage((p) => Math.min(totalProjectPages, p + 1))}
                            style={{ padding: '3px 8px', fontSize: '11px', fontWeight: 700 }}
                            title="Halaman Berikutnya"
                          >
                            ▶
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            disabled={projectCurrentPage >= totalProjectPages}
                            onClick={() => setProjectCurrentPage(totalProjectPages)}
                            style={{ padding: '3px 7px', fontSize: '11px' }}
                            title="Halaman Terakhir"
                          >
                            ⏭
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* B. LIST PROJECT CARDS */
                            <div>
                              <>
                              {/* Drag & Drop Multi-File Zone untuk RPL (Editor Only) */}
                {canEdit && (
                  <div
                    className={`dropzone ${isRplDragging ? 'active' : ''}`}
                    style={{
                      padding: isMobile ? '16px 12px' : '24px 20px',
                      marginBottom: '16px',
                      background: isRplDragging ? 'rgba(var(--accent-rgb, 59, 130, 246), 0.12)' : 'var(--panel)',
                      border: isRplDragging ? '2px dashed var(--accent)' : '2px dashed var(--border)',
                      borderRadius: '10px',
                      textAlign: 'center',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                    }}
                    onDragOver={(e) => {
                      e.preventDefault()
                      setIsRplDragging(true)
                    }}
                    onDragLeave={() => setIsRplDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault()
                      setIsRplDragging(false)
                      if (e.dataTransfer.files) {
                        handleProcessRplFiles(e.dataTransfer.files)
                      }
                    }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <div style={{ fontSize: isMobile ? '28px' : '32px', marginBottom: '6px' }}>
                      {isParsingRpl ? '⏳' : isRplDragging ? '📥' : '📁'}
                    </div>
                    <div style={{ fontWeight: 800, fontSize: isMobile ? '13px' : '14px', color: 'var(--text)' }}>
                      {isParsingRpl
                        ? 'Sedang Membaca & Mengevaluasi File RPL...'
                        : isRplDragging
                        ? 'Lepaskan File Dokumen RPL di Sini'
                        : isMobile
                        ? 'Sentuh / Ketuk untuk Memilih File Dokumen RPL'
                        : 'Tarik & Jatuhkan Dokumen RPL (.xls / .xlsx) ke Sini'}
                    </div>
                    <button
                      type="button"
                      className="btn primary small"
                      style={{ marginTop: '10px', pointerEvents: 'none', fontWeight: 700, width: isMobile ? '100%' : 'auto' }}
                    >
                      {isMobile ? 'Pilih Dokumen RPL' : 'Pilih File RPL dari Komputer'}
                    </button>
                  </div>
                )}

                {/* Bar Aksi Utama: Tombol Upload & Search */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: isMobile ? 'column' : 'row',
                    alignItems: isMobile ? 'stretch' : 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    marginBottom: '16px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: 'stretch', gap: '8px', width: isMobile ? '100%' : 'auto' }}>
                    <select
                      value={projectFilterStatus}
                      onChange={(e) => setProjectFilterStatus(e.target.value)}
                      className="select"
                      style={{ height: '36px', fontSize: '12px', width: isMobile ? '100%' : 'auto' }}
                    >
                      <option value="all">Semua Status</option>
                      <option value="draft">Draft</option>
                      <option value="sourcing">Sourcing</option>
                      <option value="ready">Ready</option>
                      <option value="completed">Selesai</option>
                    </select>

                    <input
                      type="text"
                      placeholder="Cari Proyek, Customer, Model..."
                      value={projectSearch}
                      onChange={(e) => setProjectSearch(e.target.value)}
                      className="input"
                      style={{ height: '36px', fontSize: '12px', minWidth: isMobile ? '100%' : '220px', width: isMobile ? '100%' : 'auto' }}
                    />
                                      </div>
                                    </div>
                                  </>
                                  {/* Grid Cards Proyek */}
                                  {filteredProjects.length > 0 && (
                                    <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(360px, 1fr))',
                      gap: '14px',
                    }}
                  >
                    {filteredProjects.map((proj) => {
                      const summary = proj.summary
                      const readyPercent = summary?.readyLocalPercent || 0
                      const sourcingPercent = summary?.sourcingPercent || 0
                      const emptyPercent = summary?.emptyPercent || 0

                      return (
                        <div
                          key={proj.id}
                          className="card"
                          style={{
                            padding: '14px',
                            borderRadius: '10px',
                            background: 'var(--panel)',
                            border: '1px solid var(--border)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                            boxShadow: 'var(--shadow-xs)',
                          }}
                        >
                          {/* Header Card */}
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--text)' }}>
                                  {proj.name}
                                </div>
                                <button
                                  type="button"
                                  className="btn small ghost"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    const newName = prompt('Ubah Nama Proyek / RPL:', proj.name)
                                    if (newName && newName.trim() && newName !== proj.name) {
                                      saveProject({ ...proj, name: newName.trim() })
                                      refreshProjects()
                                      notify('Nama proyek berhasil diperbarui', 'ok')
                                    }
                                  }}
                                  style={{ padding: '1px 5px', fontSize: '11px', color: 'var(--muted)', cursor: 'pointer' }}
                                  title="Edit Nama Proyek / RPL"
                                >
                                  ✏️
                                </button>
                              </div>
                              <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
                                Customer: <b>{proj.customerName || '-'}</b> · Model: <b>{proj.model || '-'}</b>
                              </div>
                            </div>
                            <span
                              style={{
                                padding: '2px 8px',
                                borderRadius: '12px',
                                fontSize: '10.5px',
                                fontWeight: 800,
                                textTransform: 'uppercase',
                                background:
                                  proj.status === 'ready'
                                    ? 'rgba(16, 185, 129, 0.15)'
                                    : proj.status === 'sourcing'
                                    ? 'rgba(234, 88, 12, 0.15)'
                                    : 'var(--bg-soft)',
                                color:
                                  proj.status === 'ready'
                                    ? '#10b981'
                                    : proj.status === 'sourcing'
                                    ? '#ea580c'
                                    : 'var(--muted)',
                              }}
                            >
                              {proj.status}
                            </span>
                          </div>

                          {/* Progress Bar 3 Warna */}
                          <div>
                            <div
                              style={{
                                height: '8px',
                                borderRadius: '4px',
                                overflow: 'hidden',
                                display: 'flex',
                                background: 'var(--border)',
                              }}
                            >
                              <div
                                style={{
                                  width: `${readyPercent}%`,
                                  background: '#10b981',
                                }}
                                title={`Ready Lokal: ${readyPercent}%`}
                              />
                              <div
                                style={{
                                  width: `${sourcingPercent}%`,
                                  background: '#ea580c',
                                }}
                                title={`Sourcing Cabang: ${sourcingPercent}%`}
                              />
                              <div
                                style={{
                                  width: `${emptyPercent}%`,
                                  background: '#ef4444',
                                }}
                                title={`Kosong: ${emptyPercent}%`}
                              />
                            </div>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                fontSize: '11px',
                                marginTop: '4px',
                                fontWeight: 700,
                              }}
                            >
                              <span style={{ color: '#10b981' }}>🟢 {readyPercent}% Siap ({originBranch})</span>
                              <span style={{ color: '#ea580c' }}>🟡 {sourcingPercent}% Sourcing</span>
                              <span style={{ color: '#ef4444' }}>🔴 {emptyPercent}% Kosong</span>
                            </div>
                          </div>

                          {/* Metrics Footer & Tombol Aksi */}
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              paddingTop: '8px',
                              borderTop: '1px solid var(--border)',
                              marginTop: 'auto',
                            }}
                          >
                            <span style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                              Total <b>{proj.items.length}</b> SKU Part
                            </span>
                            <div style={{ display: 'flex', gap: '6px' }}>
                              {canEdit && (
                                <button
                                  type="button"
                                  className="btn small ghost"
                                  onClick={() => {
                                    if (!canEdit) return
                                    if (confirm(`Hapus proyek "${proj.name}"?`)) {
                                      deleteProject(proj.id)
                                      refreshProjects()
                                    }
                                  }}
                                  style={{ fontSize: '11px', color: 'var(--danger)', padding: '3px 7px' }}
                                >
                                  Hapus
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn small primary"
                                onClick={() => setSelectedProjectId(proj.id)}
                                style={{ fontSize: '11px', padding: '3px 10px', fontWeight: 700 }}
                              >
                                Buka Detail →
                              </button>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* 3. MODAL PREVIEW SETELAH UPLOAD FILE RPL */}
      {parsedPreview && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.65)',
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: isMobile ? '8px' : '16px',
          }}
        >
          <div
            style={{
              background: 'var(--panel)',
              borderRadius: '12px',
              width: '100%',
              maxWidth: '650px',
              maxHeight: isMobile ? '94dvh' : '90vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: 'var(--shadow-lg)',
              border: '1px solid var(--border)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: isMobile ? '12px 14px' : '14px 18px',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ fontSize: isMobile ? '14px' : '15px', fontWeight: 800 }}>Konfirmasi Import Proyek RPL</div>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setParsedPreview(null)}
                style={{ fontSize: '14px', padding: '2px 8px' }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: isMobile ? '12px 14px' : '16px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px' }}>
                  Nama Proyek:
                </label>
                <input
                  type="text"
                  value={customProjectName}
                  onChange={(e) => setCustomProjectName(e.target.value)}
                  className="input"
                  style={{ width: '100%', height: '36px', fontSize: '12.5px', fontWeight: 700 }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '8px', fontSize: '12px' }}>
                <div style={{ background: 'var(--bg-soft)', padding: '8px 10px', borderRadius: '6px' }}>
                  <div style={{ color: 'var(--muted)', fontSize: '10.5px' }}>CUSTOMER:</div>
                  <div style={{ fontWeight: 700 }}>{parsedPreview.customerName || '-'}</div>
                </div>
                <div style={{ background: 'var(--bg-soft)', padding: '8px 10px', borderRadius: '6px' }}>
                  <div style={{ color: 'var(--muted)', fontSize: '10.5px' }}>MODEL UNIT:</div>
                  <div style={{ fontWeight: 700 }}>{parsedPreview.model || '-'}</div>
                </div>
                <div style={{ background: 'var(--bg-soft)', padding: '8px 10px', borderRadius: '6px' }}>
                  <div style={{ color: 'var(--muted)', fontSize: '10.5px' }}>JENIS PEKERJAAN:</div>
                  <div style={{ fontWeight: 700 }}>{parsedPreview.jobType || '-'}</div>
                </div>
                <div style={{ background: 'var(--bg-soft)', padding: '8px 10px', borderRadius: '6px' }}>
                  <div style={{ color: 'var(--muted)', fontSize: '10.5px' }}>TOTAL KEBUTUHAN PART:</div>
                  <div style={{ fontWeight: 800, color: 'var(--accent)' }}>
                    {parsedPreview.items.length} Item Part
                  </div>
                </div>
              </div>

              {/* Cuplikan part */}
              <div>
                <div style={{ fontSize: '11.5px', fontWeight: 700, marginBottom: '6px' }}>
                  Cuplikan Part (5 pertama dari {parsedPreview.items.length}):
                </div>
                <div style={{ background: 'var(--bg-soft)', borderRadius: '6px', overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', minWidth: '320px' }}>
                    <tbody>
                      {parsedPreview.items.slice(0, 5).map((it, idx) => (
                        <tr key={idx} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '6px 8px', fontWeight: 800 }}>{it.partNumber}</td>
                          <td style={{ padding: '6px 8px' }}>{it.description}</td>
                          <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>
                            {it.neededQty} {it.uom}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div
              style={{
                padding: isMobile ? '10px 14px' : '12px 18px',
                borderTop: '1px solid var(--border)',
                display: 'flex',
                flexDirection: isMobile ? 'column-reverse' : 'row',
                justifyContent: 'flex-end',
                gap: '8px',
              }}
            >
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setParsedPreview(null)}
                style={{ fontSize: '12px', width: isMobile ? '100%' : 'auto', height: isMobile ? '38px' : 'auto' }}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn small primary"
                onClick={handleSaveParsedProject}
                style={{ fontSize: '12.5px', fontWeight: 800, width: isMobile ? '100%' : 'auto', height: isMobile ? '38px' : 'auto' }}
              >
                Simpan &amp; Analisis Kesiapan Stok
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
