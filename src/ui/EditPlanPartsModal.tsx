import { useState, useMemo, useRef, useEffect } from 'react'
import type { PartStatus } from '../types'
import { useApp } from '../useApp'
import { savePlanParts, newId } from '../db'
import { fmt } from '../dates'
import { cleanModel, getMatrixPartsForPlan } from '../rules'
import { getCustomerCode, getCustomerTheme } from '../customerColors'
import { notify } from '../export'
import { useAuth } from '../auth'
import { Modal } from './Modal'
import { IconCheckCircle, IconAlertCircle, IconClock, IconBox } from './Icons'

interface PartItemRow {
  id?: string
  material: string
  description: string
  qty: number
  uom?: string
}

interface ReadinessOption {
  key: PartStatus
  label: string
  color: string
  bgSoft: string
  borderSoft: string
  icon: React.ComponentType<{ size?: number; className?: string }>
}

const READINESS_OPTIONS: ReadinessOption[] = [
  {
    key: 'ready',
    label: 'Ready',
    color: '#10b981',
    bgSoft: 'rgba(16, 185, 129, 0.12)',
    borderSoft: 'rgba(16, 185, 129, 0.4)',
    icon: IconCheckCircle,
  },
  {
    key: 'partial',
    label: 'Partial',
    color: '#f59e0b',
    bgSoft: 'rgba(245, 158, 11, 0.12)',
    borderSoft: 'rgba(245, 158, 11, 0.4)',
    icon: IconClock,
  },
  {
    key: 'not-ready',
    label: 'Not Ready',
    color: '#ef4444',
    bgSoft: 'rgba(239, 68, 68, 0.12)',
    borderSoft: 'rgba(239, 68, 68, 0.4)',
    icon: IconAlertCircle,
  },
  {
    key: 'by-customer',
    label: 'By Customer',
    color: '#6366f1',
    bgSoft: 'rgba(99, 102, 241, 0.12)',
    borderSoft: 'rgba(99, 102, 241, 0.4)',
    icon: IconBox,
  },
]

interface SearchResultItem {
  code: string
  description: string
  unitModel?: string
  qty?: number
  uom?: string
  isModelMatch: boolean
  support?: string
  remarks?: string
}

export function EditPlanPartsModal({
  planId,
  onClose,
}: {
  planId: string
  onClose: () => void
}) {
  const { db } = useApp()
  const { canEdit } = useAuth()

  const plan = useMemo(() => db.servicePlans.find((p) => p.id === planId), [db.servicePlans, planId])
  const unit = useMemo(() => (plan && plan.unitId ? db.units.find((u) => u.id === plan.unitId) : undefined), [db.units, plan])
  const customer = useMemo(() => (unit ? db.customers.find((c) => c.id === unit.customerId) : undefined), [db.customers, unit])

  const initialParts = useMemo(() => {
    const existing = db.partRequirements.filter((r) => r.servicePlanId === planId)
    return existing.map((r) => ({
      id: r.id,
      material: r.material,
      description: r.description,
      qty: r.qty,
      uom: r.uom || 'PC',
    }))
  }, [db.partRequirements, planId])

  const [partStatus, setPartStatus] = useState<PartStatus>(
    (plan?.partStatus as PartStatus) || 'not-ready'
  )
  const [parts, setParts] = useState<PartItemRow[]>(initialParts)
  const [quickSearch, setQuickSearch] = useState('')
  const [showQuickResults, setShowQuickResults] = useState(false)
  const searchContainerRef = useRef<HTMLDivElement>(null)

  // Klik di luar hasil pencarian katalog untuk menutup dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setShowQuickResults(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const uModel = cleanModel(unit?.model || plan?.unitModel) || ''
  const uSerial = unit?.serial || plan?.serial || '—'

  // Suku cadang standar dari Service Matrix untuk model & job unit ini
  const matchingMatrixParts = useMemo(() => {
    if (!plan) return []
    return getMatrixPartsForPlan(db, plan, unit)
  }, [db, plan, unit])

  // Kumpulan seluruh suku cadang di Service Matrix yang cocok dengan model unit ini
  const modelSpecificMatrixParts = useMemo(() => {
    if (!uModel) return []
    const target = uModel.trim().toUpperCase()
    const allRows: SearchResultItem[] = []
    const seen = new Set<string>()

    for (const matrix of db.serviceMatrix) {
      if (!matrix.rows) continue
      for (const r of matrix.rows) {
        const rModel = (r.unitModel || '').trim().toUpperCase()
        const matCode = (r.material || '').trim()
        if (!matCode || matCode.toUpperCase() === 'MATERIAL') continue

        // Cocokkan apakah baris matrix ini milik model unit yang sedang diedit (misal M9540)
        const isMatch =
          rModel &&
          (rModel === target ||
            rModel.includes(target) ||
            target.includes(rModel) ||
            (target.startsWith(rModel) && rModel.length >= 3))

        if (isMatch) {
          const key = matCode.toUpperCase()
          if (!seen.has(key)) {
            seen.add(key)
            allRows.push({
              code: matCode,
              description: r.description || matCode,
              unitModel: r.unitModel || uModel,
              qty: Number(r.qty) > 0 ? Number(r.qty) : 1,
              isModelMatch: true,
              support: r.support,
              remarks: r.remarks,
            })
          }
        }
      }
    }

    return allRows
  }, [db.serviceMatrix, uModel])

  // Total quantity suku cadang yang dibutuhkan
  const totalQty = useMemo(() => {
    return parts.reduce((sum, p) => sum + (Number(p.qty) || 0), 0)
  }, [parts])

  // Search through Master Materials & Service Matrix dengan PRIORITAS MODEL YANG SAMA
  const searchResults = useMemo(() => {
    const q = quickSearch.trim().toLowerCase()

    // 1. Prioritas Utama: Part yang memiliki MODEL YANG SAMA dari Service Matrix
    const modelMatches: SearchResultItem[] = []
    const modelCodes = new Set<string>()

    for (const item of modelSpecificMatrixParts) {
      const codeMatch = item.code.toLowerCase().includes(q)
      const descMatch = item.description.toLowerCase().includes(q)
      const remarkMatch = (item.remarks || '').toLowerCase().includes(q)
      if (!q || codeMatch || descMatch || remarkMatch) {
        modelMatches.push(item)
        modelCodes.add(item.code.trim().toUpperCase())
      }
    }

    // 2. Prioritas Kedua: Part umum dari db.materials dan matriks model lain
    const otherMatches: SearchResultItem[] = []
    const otherCodes = new Set<string>()

    if (q.length >= 1) {
      // Dari Material Master
      for (const m of db.materials) {
        const codeUpper = m.code.trim().toUpperCase()
        if (modelCodes.has(codeUpper) || otherCodes.has(codeUpper)) continue

        if (m.code.toLowerCase().includes(q) || m.description.toLowerCase().includes(q)) {
          otherCodes.add(codeUpper)
          otherMatches.push({
            code: m.code,
            description: m.description,
            isModelMatch: false,
          })
          if (otherMatches.length >= 15) break
        }
      }

      // Dari Service Matrix model lainnya
      for (const matrix of db.serviceMatrix) {
        if (!matrix.rows) continue
        for (const r of matrix.rows) {
          const matCode = (r.material || '').trim()
          if (!matCode || matCode.toUpperCase() === 'MATERIAL') continue
          const codeUpper = matCode.toUpperCase()
          if (modelCodes.has(codeUpper) || otherCodes.has(codeUpper)) continue

          if (matCode.toLowerCase().includes(q) || (r.description && r.description.toLowerCase().includes(q))) {
            otherCodes.add(codeUpper)
            otherMatches.push({
              code: matCode,
              description: r.description || matCode,
              unitModel: r.unitModel,
              qty: Number(r.qty) > 0 ? Number(r.qty) : 1,
              isModelMatch: false,
              support: r.support,
              remarks: r.remarks,
            })
            if (otherMatches.length >= 25) break
          }
        }
      }
    }

    return {
      modelMatches,
      otherMatches: otherMatches.slice(0, 15),
      totalCount: modelMatches.length + otherMatches.length,
    }
  }, [quickSearch, modelSpecificMatrixParts, db.materials, db.serviceMatrix])

  // Tambah material dari catalog master / matrix search
  const addFromCatalog = (mat: { code: string; description: string; qty?: number }) => {
    const existingIndex = parts.findIndex(
      (p) => p.material.trim().toLowerCase() === mat.code.trim().toLowerCase()
    )
    if (existingIndex >= 0) {
      setParts((prev) => {
        const next = [...prev]
        next[existingIndex] = { ...next[existingIndex], qty: (Number(next[existingIndex].qty) || 0) + 1 }
        return next
      })
      notify(`Jumlah part ${mat.code} ditambah (+1)`)
    } else {
      setParts((prev) => [
        ...prev,
        {
          id: newId(),
          material: mat.code,
          description: mat.description,
          qty: mat.qty && Number(mat.qty) > 0 ? Number(mat.qty) : 1,
        },
      ])
      notify(`Part ${mat.code} ditambahkan ke daftar`)
    }
    setQuickSearch('')
    setShowQuickResults(false)
  }

  // Tambah baris kosong manual
  const addBlankRow = (defaultMaterial = '') => {
    setParts((prev) => [
      ...prev,
      {
        id: newId(),
        material: defaultMaterial,
        description: '',
        qty: 1,
      },
    ])
  }

  // Tarik suku cadang dari Service Matrix
  const handlePullMatrixParts = () => {
    if (matchingMatrixParts.length === 0) {
      notify(`Tidak ditemukan suku cadang di Service Matrix untuk model / job ini`, 'err')
      return
    }

    if (parts.length > 0) {
      const doReplace = window.confirm(
        `Ganti ${parts.length} item part saat ini dengan ${matchingMatrixParts.length} item standar Service Matrix untuk ${plan?.job} (${uModel})?\n\n• Klik "OK" untuk mengganti seluruhnya dengan standar Matrix.\n• Klik "Batal" jika tidak ingin mengganti.`
      )
      if (!doReplace) return
    }

    setParts(
      matchingMatrixParts.map((m) => ({
        id: newId(),
        material: m.material,
        description: m.description,
        qty: m.qty || 1,
      }))
    )
    notify(`Berhasil menarik ${matchingMatrixParts.length} suku cadang dari Service Matrix!`)
  }

  // Bersihkan semua baris
  const clearAllRows = () => {
    if (parts.length === 0) return
    if (window.confirm(`Hapus semua ${parts.length} baris suku cadang dari daftar?`)) {
      setParts([])
    }
  }

  // Update specific field in row
  const updateRow = (index: number, patch: Partial<PartItemRow>) => {
    setParts((prev) => {
      const next = [...prev]
      next[index] = { ...next[index], ...patch }
      return next
    })
  }

  // Remove row
  const removeRow = (index: number) => {
    setParts((prev) => prev.filter((_, i) => i !== index))
  }

  // Save changes
  const handleSave = () => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah kebutuhan part.', 'err')
      return
    }
    const cleanParts = parts
      .map((p) => ({
        ...p,
        material: p.material.trim(),
        description: p.description.trim() || p.material.trim(),
        qty: Math.max(1, Number(p.qty) || 1),
        uom: (p.uom || 'PC').trim(),
      }))
      .filter((p) => p.material.length > 0)

    savePlanParts(planId, partStatus, cleanParts)
    notify('Kebutuhan suku cadang & status kesiapan berhasil disimpan!')
    onClose()
  }

  if (!plan) return null

  const cName = customer?.name || plan.customerName || '—'
  const custTheme = getCustomerTheme(cName)
  const custCode = getCustomerCode(cName)
  const activeOption = READINESS_OPTIONS.find((o) => o.key === partStatus) || READINESS_OPTIONS[2]

  return (
    <Modal
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 18 }}>📦</span>
          <span>Edit Kebutuhan Spare Part & Status</span>
        </div>
      }
      onClose={onClose}
      width="min(960px, calc(100vw - 32px))"
      height="calc(100vh - 40px)"
      footer={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5 }}>
            <span style={{ color: 'var(--muted)' }}>
              Total:{' '}
              <strong style={{ color: 'var(--text)' }}>
                {parts.length} Part ({totalQty} pcs)
              </strong>
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '3px 10px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 750,
                background: activeOption.bgSoft,
                color: activeOption.color,
                border: `1px solid ${activeOption.borderSoft}`,
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: activeOption.color }} />
              {activeOption.label}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button type="button" className="btn ghost" onClick={onClose}>
              {canEdit ? 'Batal' : 'Tutup'}
            </button>
            {canEdit ? (
              <button type="button" className="btn primary" onClick={handleSave}>
                ✓ Simpan Kebutuhan Part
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
      <fieldset disabled={!canEdit} style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* =========================================================================
            1. TOP INFORMATION BANNER (CLEAN: TANPA LOKASI / AREA)
            ========================================================================= */}
        <div
          style={{
            background: 'var(--panel-2)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: '12px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {/* Header Customer & Job */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span
                style={{
                  background: custTheme.accent,
                  color: '#ffffff',
                  padding: '3px 8px',
                  borderRadius: 6,
                  fontWeight: 800,
                  fontSize: 11.5,
                  letterSpacing: '0.5px',
                }}
              >
                {custCode}
              </span>
              <span style={{ fontWeight: 750, fontSize: 14, color: 'var(--text)' }}>{cName}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  padding: '3px 10px',
                  borderRadius: 6,
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  border: '1px solid var(--accent)',
                }}
              >
                {plan.job || 'Servis'}
              </span>
              {plan.status && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: plan.status === 'done' ? '#10b981' : plan.status === 'in-progress' ? '#3b82f6' : 'var(--muted)',
                  }}
                >
                  ● {plan.status}
                </span>
              )}
            </div>
          </div>

          {/* Unit & Plan Meta Grid (4 Kolom Bersih, Lokasi Dihapus) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 10,
              paddingTop: 8,
              borderTop: '1px solid var(--border)',
              fontSize: 12,
            }}
          >
            <div>
              <span style={{ color: 'var(--muted)', display: 'block', fontSize: 11 }}>Model Unit</span>
              <strong style={{ color: 'var(--text)' }}>🚜 {uModel || '—'}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--muted)', display: 'block', fontSize: 11 }}>Serial Number</span>
              <strong style={{ color: 'var(--text)' }}>🔢 {uSerial}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--muted)', display: 'block', fontSize: 11 }}>Planned Date</span>
              <strong style={{ color: 'var(--text)' }}>📅 {fmt(plan.plannedDate)}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--muted)', display: 'block', fontSize: 11 }}>Hour Meter</span>
              <strong style={{ color: 'var(--text)' }}>
                ⏱️ {unit?.hm ? `${unit.hm.toLocaleString()} HM` : '—'}
              </strong>
            </div>
          </div>
        </div>

        {/* =========================================================================
            2. PART READINESS BUTTONS (SIMPLE, TANPA KETERANGAN)
            ========================================================================= */}
        <div>
          <label
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: 'var(--text)',
              marginBottom: 6,
              display: 'block',
            }}
          >
            Status Kesiapan Part (Part Readiness):
          </label>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 8,
            }}
          >
            {READINESS_OPTIONS.map((opt) => {
              const isActive = partStatus === opt.key
              const IconComp = opt.icon
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPartStatus(opt.key)}
                  style={{
                    height: 36,
                    padding: '0 10px',
                    borderRadius: 8,
                    cursor: 'pointer',
                    transition: 'all 0.12s ease',
                    background: isActive ? opt.bgSoft : 'var(--panel)',
                    border: isActive ? `2px solid ${opt.color}` : '1.5px solid var(--border)',
                    boxShadow: isActive ? `0 2px 8px ${opt.color}25` : 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                    fontWeight: isActive ? 750 : 600,
                    fontSize: 12.5,
                    color: isActive ? opt.color : 'var(--text)',
                  }}
                >
                  <IconComp size={15} />
                  <span>{opt.label}</span>
                  {isActive && (
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: opt.color,
                      }}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* =========================================================================
            3. SEARCH BAR DENGAN PRIORITAS MODEL SAMA (MISAL M9540)
            ========================================================================= */}
        <div ref={searchContainerRef}>
          <label
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: 'var(--text)',
              marginBottom: 6,
              display: 'block',
            }}
          >
            Cari & Tambah dari Master Part (Katalog OEM):
          </label>

          <div style={{ position: 'relative' }}>
            <div
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                fontSize: 13,
                color: 'var(--muted)',
                pointerEvents: 'none',
              }}
            >
              🔍
            </div>
            <input
              type="text"
              style={{
                width: '100%',
                paddingLeft: 34,
                paddingRight: quickSearch ? 32 : 12,
                height: 36,
                borderRadius: 7,
                fontSize: 12.5,
                background: 'var(--panel)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text)',
              }}
              placeholder={
                uModel
                  ? `Ketik kode / nama part (prioritas rekomendasi model ${uModel})...`
                  : 'Ketik kode part / nama suku cadang...'
              }
              value={quickSearch}
              onFocus={() => setShowQuickResults(true)}
              onChange={(e) => {
                setQuickSearch(e.target.value)
                setShowQuickResults(true)
              }}
            />
            {quickSearch && (
              <button
                type="button"
                onClick={() => {
                  setQuickSearch('')
                  setShowQuickResults(false)
                }}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--muted)',
                  cursor: 'pointer',
                  padding: 4,
                  fontSize: 12,
                }}
                title="Hapus pencarian"
              >
                ✕
              </button>
            )}

            {/* Dropdown Suggestions dengan Prioritas Model */}
            {showQuickResults && (searchResults.totalCount > 0 || quickSearch.trim().length > 0) && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  maxHeight: 280,
                  overflowY: 'auto',
                  background: 'var(--panel)',
                  border: '1.5px solid var(--border-strong)',
                  borderRadius: 8,
                  boxShadow: '0 12px 28px rgba(0, 0, 0, 0.35)',
                  zIndex: 100,
                  marginTop: 4,
                }}
              >
                {/* GRUP 1: PRIORITAS MODEL YANG SAMA (MISAL M9540) */}
                {searchResults.modelMatches.length > 0 && (
                  <div>
                    <div
                      style={{
                        padding: '6px 12px',
                        fontSize: 11,
                        fontWeight: 800,
                        color: 'var(--accent)',
                        background: 'var(--accent-soft)',
                        borderBottom: '1px solid var(--border)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        position: 'sticky',
                        top: 0,
                        zIndex: 2,
                      }}
                    >
                      <span>⭐ PRIORITAS MODEL {uModel.toUpperCase()} ({searchResults.modelMatches.length} part)</span>
                      <span style={{ fontSize: 10, fontWeight: 600 }}>Sesuai Unit</span>
                    </div>

                    {searchResults.modelMatches.map((mat) => {
                      const alreadyInList = parts.some(
                        (p) => p.material.trim().toLowerCase() === mat.code.trim().toLowerCase()
                      )
                      return (
                        <div
                          key={`model-${mat.code}`}
                          onClick={() => addFromCatalog(mat)}
                          style={{
                            padding: '8px 12px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 12,
                            borderBottom: '1px solid var(--border)',
                            fontSize: 12,
                            transition: 'background 0.1s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--panel-2)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span
                                style={{
                                  fontWeight: 750,
                                  fontFamily: 'var(--font-mono)',
                                  color: 'var(--accent)',
                                  fontSize: 12.5,
                                }}
                              >
                                {mat.code}
                              </span>
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 700,
                                  padding: '1px 5px',
                                  borderRadius: 4,
                                  background: 'var(--accent-soft)',
                                  color: 'var(--accent)',
                                }}
                              >
                                {uModel}
                              </span>
                              {mat.qty && mat.qty > 1 && (
                                <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                                  ({mat.qty} pcs)
                                </span>
                              )}
                            </div>
                            <span style={{ color: 'var(--text)', fontSize: 11.5 }}>
                              {mat.description}
                              {mat.remarks && <span style={{ color: 'var(--muted)', marginLeft: 6 }}>· {mat.remarks}</span>}
                            </span>
                          </div>

                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 5,
                              background: alreadyInList ? 'var(--accent-soft)' : 'var(--panel-2)',
                              color: alreadyInList ? 'var(--accent)' : 'var(--muted)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {alreadyInList ? '✓ Sudah ada (+1)' : '＋ Tambah'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* GRUP 2: KATALOG UMUM / MODEL LAINNYA */}
                {searchResults.otherMatches.length > 0 && (
                  <div>
                    <div
                      style={{
                        padding: '6px 12px',
                        fontSize: 11,
                        fontWeight: 700,
                        color: 'var(--muted)',
                        background: 'var(--panel-2)',
                        borderBottom: '1px solid var(--border)',
                        borderTop: searchResults.modelMatches.length > 0 ? '1px solid var(--border)' : 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        position: 'sticky',
                        top: 0,
                        zIndex: 2,
                      }}
                    >
                      <span>KATALOG MASTER / MODEL LAINNYA ({searchResults.otherMatches.length} part)</span>
                    </div>

                    {searchResults.otherMatches.map((mat) => {
                      const alreadyInList = parts.some(
                        (p) => p.material.trim().toLowerCase() === mat.code.trim().toLowerCase()
                      )
                      return (
                        <div
                          key={`other-${mat.code}`}
                          onClick={() => addFromCatalog(mat)}
                          style={{
                            padding: '8px 12px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 12,
                            borderBottom: '1px solid var(--border)',
                            fontSize: 12,
                            transition: 'background 0.1s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--panel-2)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span
                                style={{
                                  fontWeight: 750,
                                  fontFamily: 'var(--font-mono)',
                                  color: 'var(--text)',
                                  fontSize: 12.5,
                                }}
                              >
                                {mat.code}
                              </span>
                              {mat.unitModel && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 600,
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                    background: 'var(--panel-2)',
                                    color: 'var(--muted)',
                                  }}
                                >
                                  {mat.unitModel}
                                </span>
                              )}
                            </div>
                            <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>{mat.description}</span>
                          </div>

                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 5,
                              background: alreadyInList ? 'var(--accent-soft)' : 'var(--panel-2)',
                              color: alreadyInList ? 'var(--accent)' : 'var(--muted)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {alreadyInList ? '✓ Sudah ada (+1)' : '＋ Tambah'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* HASIL KOSONG: OPSIONAL TAMBAH MANUAL */}
                {searchResults.totalCount === 0 && quickSearch.trim().length > 0 && (
                  <div style={{ padding: '16px', textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                    <div>
                      Part <strong>"{quickSearch}"</strong> tidak ditemukan di katalog.
                    </div>
                    <button
                      type="button"
                      className="btn small secondary"
                      style={{ marginTop: 8 }}
                      onClick={() => {
                        addBlankRow(quickSearch.trim().toUpperCase())
                        setQuickSearch('')
                        setShowQuickResults(false)
                      }}
                    >
                      ＋ Tambah "{quickSearch.trim().toUpperCase()}" sebagai Baris Manual
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* =========================================================================
            4. PARTS TABLE & ACTIONS TOOLBAR
            ========================================================================= */}
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 750, color: 'var(--text)' }}>
                Daftar Kebutuhan Part
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: 'var(--panel-2)',
                  color: 'var(--muted)',
                  border: '1px solid var(--border)',
                }}
              >
                {parts.length} item · {totalQty} pcs
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {matchingMatrixParts.length > 0 && (
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={handlePullMatrixParts}
                  title="Tarik seluruh part matrix standar untuk unit & job ini"
                  style={{
                    fontSize: 11.5,
                    color: 'var(--accent)',
                    fontWeight: 700,
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  ⚡ Tarik dari Matrix ({matchingMatrixParts.length} item)
                </button>
              )}

              <button
                type="button"
                className="btn small secondary"
                onClick={() => addBlankRow()}
                style={{ fontSize: 11.5 }}
              >
                ＋ Tambah Baris Manual
              </button>

              {parts.length > 0 && (
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={clearAllRows}
                  style={{ fontSize: 11.5, color: 'var(--muted)' }}
                  title="Kosongkan seluruh tabel part"
                >
                  Kosongkan
                </button>
              )}
            </div>
          </div>

          {parts.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '32px 16px',
                background: 'var(--panel)',
                borderRadius: 10,
                border: '1.5px dashed var(--border-strong)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: '50%',
                  background: 'var(--panel-2)',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 22,
                }}
              >
                📦
              </div>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text)' }}>
                Belum ada suku cadang untuk jadwal servis ini
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', maxWidth: 460 }}>
                Klik <strong>"Tarik dari Matrix"</strong> untuk memuat part standar OEM otomatis, cari dari master part di atas, atau klik <strong>"Tambah Baris Manual"</strong>.
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                {matchingMatrixParts.length > 0 && (
                  <button type="button" className="btn small primary" onClick={handlePullMatrixParts}>
                    ⚡ Tarik {matchingMatrixParts.length} Part dari Matrix
                  </button>
                )}
                <button type="button" className="btn small secondary" onClick={() => addBlankRow()}>
                  ＋ Tambah Baris Manual
                </button>
              </div>
            </div>
          ) : (
            <div
              style={{
                border: '1px solid var(--border-strong)',
                borderRadius: 9,
                overflow: 'hidden',
                background: 'var(--panel)',
              }}
            >
              <div style={{ maxHeight: 340, overflowY: 'auto' }}>
                <table className="part-edit-table">
                  <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                    <tr>
                      <th style={{ width: 44, textAlign: 'center' }}>#</th>
                      <th style={{ width: '36%' }}>Material / Part Number (PN)</th>
                      <th style={{ width: '42%' }}>Material Description</th>
                      <th style={{ width: 155, textAlign: 'center' }}>Qty & Satuan</th>
                      <th style={{ width: 48, textAlign: 'center' }}>Hapus</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parts.map((p, idx) => (
                      <tr key={p.id || idx}>
                        <td
                          style={{
                            textAlign: 'center',
                            color: 'var(--muted)',
                            fontSize: 11,
                            fontWeight: 650,
                          }}
                        >
                          {idx + 1}
                        </td>
                        <td>
                          <input
                            type="text"
                            placeholder="Kode / Part Number..."
                            value={p.material}
                            onChange={(e) => updateRow(idx, { material: e.target.value })}
                            style={{
                              fontFamily: 'var(--font-mono)',
                              fontWeight: 700,
                              color: 'var(--accent)',
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            placeholder="Nama / deskripsi suku cadang..."
                            value={p.description}
                            onChange={(e) => updateRow(idx, { description: e.target.value })}
                          />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                            <div className="qty-stepper">
                              <button
                                type="button"
                                onClick={() => updateRow(idx, { qty: Math.max(1, (Number(p.qty) || 1) - 1) })}
                                title="Kurangi 1"
                              >
                                −
                              </button>
                              <input
                                type="number"
                                min="1"
                                value={p.qty}
                                onChange={(e) => updateRow(idx, { qty: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                              />
                              <button
                                type="button"
                                onClick={() => updateRow(idx, { qty: (Number(p.qty) || 0) + 1 })}
                                title="Tambah 1"
                              >
                                ＋
                              </button>
                            </div>
                            <input
                              type="text"
                              value={p.uom || 'PC'}
                              onChange={(e) => updateRow(idx, { uom: e.target.value })}
                              placeholder="Satuan"
                              style={{
                                width: 50,
                                padding: '3px 4px',
                                fontSize: 11,
                                fontWeight: 700,
                                textAlign: 'center',
                                borderRadius: 4,
                                border: '1px solid var(--border)',
                                background: (p.uom || '').toLowerCase() === 'liter' ? 'rgba(2,132,199,0.1)' : 'var(--panel)',
                                color: (p.uom || '').toLowerCase() === 'liter' ? '#0284c7' : 'inherit',
                              }}
                              title="Satuan: PC, Liter, Pail, Drum, Set, dll."
                            />
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className="btn-del-row"
                            onClick={() => removeRow(idx)}
                            title="Hapus baris part ini"
                          >
                            🗑️
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </fieldset>
    </Modal>
  )
}
