import React, { useState, useRef } from 'react'
import type { BranchSummary } from '../../types/stock'
import { parseSapStockFile } from '../../services/stockSapParser'
import { clearStockSnapshots, deleteStockSnapshot, saveStockSnapshot } from '../../services/stockSnapshotSync'
import { fmtNumber } from '../../utils/stockNormalizer'
import { syncBatchBranchStockToLocal, reEvaluateAllProjects, dispatchStockUpdatedEvent } from '../../services/stockSyncService'
import { clearStockPplb } from '../../db'
import { Modal } from '../../ui/Modal'
import { notify } from '../../notify'
import { useIsMobile } from '../../utils/useIsMobile'

const STALE_MS = 24 * 60 * 60 * 1000
const isStale = (t: string) => Date.now() - new Date(t).getTime() > STALE_MS

const formatFileSize = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export interface BatchFileItem {
  id: string
  name: string
  size: number
  status: 'pending' | 'processing' | 'done' | 'error'
  plant?: string
  skuCount?: number
  totalQty?: number
  binsCount?: number
  errorMessage?: string
}

interface StockUploaderProps {
  branches: BranchSummary[]
  onRefreshBranches: () => Promise<unknown>
  originBranch?: string
  canEdit?: boolean
  canClearAll?: boolean
}

interface DeleteConfirmation {
  plants: string[]
  includePlb: boolean
  clearLocalStock: boolean
  clearRpl: boolean
}

export const StockUploader: React.FC<StockUploaderProps> = ({
  branches,
  onRefreshBranches,
  originBranch = 'PLB',
  canEdit = true,
  canClearAll = false,
}) => {
  const isMobile = useIsMobile(768)
  const [isDragging, setIsDragging] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [processStatus, setProcessStatus] = useState<string>('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [batchItems, setBatchItems] = useState<BatchFileItem[]>([])
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null)
  const dragCounter = useRef(0)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Multi-select & konfirmasi hapus file cabang
  const [selectedPlants, setSelectedPlants] = useState<Set<string>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<DeleteConfirmation | null>(null)
  const [showResetAllModal, setShowResetAllModal] = useState(false)

  const canManagePlant = (plant: string) =>
    canEdit && (canClearAll || String(plant).trim().toUpperCase() === String(originBranch).trim().toUpperCase())
  const manageablePlants = branches.filter((branch) => canManagePlant(branch.plant)).map((branch) => branch.plant)
  const allSelected = manageablePlants.length > 0 && manageablePlants.every((plant) => selectedPlants.has(plant))

  const togglePlant = (plant: string) => {
    setSelectedPlants((prev) => {
      const next = new Set(prev)
      if (next.has(plant)) next.delete(plant)
      else next.add(plant)
      return next
    })
  }

  const toggleAll = () => {
    setSelectedPlants(allSelected ? new Set() : new Set(manageablePlants))
  }

  const requestDelete = (plants: string[]) => {
    if (!canEdit) {
      notify('Mode hanya baca: Anda tidak memiliki izin untuk menghapus file stok cabang.', 'err')
      return
    }
    const permittedPlants = plants.filter(canManagePlant)
    if (permittedPlants.length === 0) {
      notify('Editor hanya dapat menghapus snapshot cabangnya sendiri.', 'err')
      return
    }
    const includePlb = plants.some(
      (p) => p.toUpperCase() === 'PLB' || p.toUpperCase() === 'PPLB'
    )
    setPendingDelete({ plants: permittedPlants, includePlb, clearLocalStock: includePlb, clearRpl: true })
  }

  const executeDelete = async () => {
    if (!canEdit) {
      notify('Mode hanya baca: Anda tidak memiliki izin untuk menghapus file stok cabang.', 'err')
      return
    }
    if (!pendingDelete) return
    const { plants, clearRpl } = pendingDelete
    setPendingDelete(null)
    setSelectedPlants(new Set())
    setSuccessMessage(null)
    setErrorMessage(null)
    const deletedPlants: string[] = []
    const errors: string[] = []
    let cacheWarning = false
    for (const plant of plants) {
      try {
        const result = await deleteStockSnapshot(plant)
        deletedPlants.push(plant)
        if (!result.cacheUpdated) cacheWarning = true
      } catch (err: any) {
        errors.push(`${plant}: ${err?.message || err}`)
      }
    }

    if (deletedPlants.length > 0) {
      const clearLocalStock = deletedPlants.some((plant) => ['PLB', 'PPLB'].includes(plant.toUpperCase()))
      if (clearLocalStock) clearStockPplb(true)
      if (clearRpl) await reEvaluateAllProjects('PLB')
      dispatchStockUpdatedEvent({ branch: deletedPlants.join(','), source: 'delete' })
      await onRefreshBranches()
      notify(
        `🗑️ ${deletedPlants.length} snapshot stok berhasil dihapus` +
          (clearLocalStock ? ' — stok menu Spare Part & Plan Service dikosongkan' : '') +
          (clearRpl ? ', RPL Tracker diperbarui' : '') +
          (cacheWarning ? '. Cache lokal akan diselaraskan kembali.' : ''),
        'ok',
      )
    }
    if (errors.length > 0) notify(`Sebagian penghapusan gagal: ${errors.slice(0, 3).join(' | ')}`, 'err')
  }

  const executeResetAll = async () => {
    if (!canEdit) {
      notify('Mode hanya baca: Anda tidak memiliki izin untuk mengosongkan database stok.', 'err')
      return
    }
    setShowResetAllModal(false)
    setSelectedPlants(new Set())
    setIsProcessing(true)
    setProcessStatus('Mengosongkan seluruh database stok nasional & lokal...')
    setSuccessMessage(null)
    setErrorMessage(null)
    try {
      const result = await clearStockSnapshots()
      clearStockPplb(true)
      await reEvaluateAllProjects('PLB', {})
      dispatchStockUpdatedEvent({ branch: 'ALL', source: 'reset-all' })
      await onRefreshBranches()
      notify(
        '🗑️ Seluruh snapshot stok bersama berhasil dikosongkan.' +
          (result.cacheUpdated ? '' : ' Cache lokal akan diselaraskan kembali.'),
        'ok',
      )
    } catch (err: any) {
      notify('Gagal mengosongkan database stok: ' + (err?.message || err), 'err')
    } finally {
      setIsProcessing(false)
      setProcessStatus('')
    }
  }

  const processFiles = async (fileList: FileList | File[]) => {
    if (!canEdit) {
      notify('Mode hanya baca: Hanya Editor yang dapat mengunggah file stok cabang.', 'err')
      return
    }
    if (!fileList || fileList.length === 0) return

    const files = Array.from(fileList)
    setIsProcessing(true)
    setErrorMessage(null)
    setSuccessMessage(null)

    const initialItems: BatchFileItem[] = files.map((f, idx) => ({
      id: `${f.name}_${f.size}_${idx}_${Date.now()}`,
      name: f.name,
      size: f.size,
      status: 'pending',
    }))

    setBatchItems(initialItems)
    setBatchProgress({ current: 0, total: files.length })

    let successCount = 0
    let totalSkuAdded = 0
    let totalQtyAdded = 0
    let cacheWarningCount = 0
    const successfulBatches: { plant: string; records: any[]; fileName: string }[] = []
    const errors: string[] = []

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const itemId = initialItems[i].id

      setBatchProgress({ current: i + 1, total: files.length })
      setProcessStatus(`Memproses file ${i + 1} dari ${files.length}: ${file.name}...`)

      setBatchItems((prev) =>
        prev.map((it) => (it.id === itemId ? { ...it, status: 'processing' } : it))
      )

      if (!file.name.match(/\.(xlsx|xls)$/i)) {
        const err = 'Bukan file Excel (.xlsx / .xls)'
        errors.push(`${file.name}: ${err}`)
        setBatchItems((prev) =>
          prev.map((it) => (it.id === itemId ? { ...it, status: 'error', errorMessage: err } : it))
        )
        continue
      }

      try {
        const parsed = await parseSapStockFile(file)
        const saved = await saveStockSnapshot(parsed.plant, parsed.summary, parsed.records)
        if (!saved.cacheUpdated) cacheWarningCount++

        successfulBatches.push({
          plant: parsed.plant,
          records: parsed.records,
          fileName: file.name,
        })

        successCount++
        totalSkuAdded += parsed.summary.skuCount
        totalQtyAdded += parsed.summary.totalQty || 0

        setBatchItems((prev) =>
          prev.map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  status: 'done',
                  plant: parsed.plant,
                  skuCount: parsed.records.length,
                  totalQty: parsed.summary.totalQty,
                  binsCount: parsed.summary.binsCount,
                }
              : it
          )
        )
      } catch (err: any) {
        const msg = err?.message || String(err)
        errors.push(`${file.name}: ${msg}`)
        setBatchItems((prev) =>
          prev.map((it) => (it.id === itemId ? { ...it, status: 'error', errorMessage: msg } : it))
        )
      }
    }

    if (successfulBatches.length > 0) {
      setProcessStatus('Menyinkronkan status plan servis & RPL Tracker...')
      try {
        await syncBatchBranchStockToLocal(successfulBatches, originBranch)
      } catch (err) {
        console.warn('Batch sync post-process warning:', err)
      }
      await onRefreshBranches()

      const distinctPlants = Array.from(new Set(successfulBatches.map((b) => b.plant))).join(', ')
      setSuccessMessage(
        `✅ ${successCount} dari ${files.length} file cabang [${distinctPlants}] tersimpan di server (${fmtNumber(totalSkuAdded)} SKU, ${fmtNumber(totalQtyAdded)} total stok fisik).` +
          (cacheWarningCount ? ` Cache lokal ${cacheWarningCount} cabang belum tersinkron; muat ulang data saat online.` : '')
      )
    }

    if (errors.length > 0) {
      setErrorMessage(
        `${errors.length} file gagal diproses: ` +
          errors.slice(0, 3).join(' | ') +
          (errors.length > 3 ? ` (+${errors.length - 3} file lainnya)` : '')
      )
    }

    setIsProcessing(false)
    setProcessStatus('')
  }

  const deleteSummary =
    pendingDelete &&
    pendingDelete.plants
      .map((p) => {
        const b = branches.find((x) => x.plant === p)
        return b ? `${b.plant} (${fmtNumber(b.skuCount)} SKU)` : p
      })
      .join(', ')

  return (
    <div>
      {/* Upload Zone Card */}
      <div className="card" style={{ padding: isMobile ? '12px' : '16px', marginBottom: '18px' }}>
        <div
          style={{
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
            justifyContent: 'space-between',
            alignItems: isMobile ? 'stretch' : 'center',
            marginBottom: '12px',
            gap: '10px',
          }}
        >
          <div>
            <div style={{ fontWeight: 800, fontSize: isMobile ? '14px' : '15px', color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>🏢</span> Central Olah Data Stok Part Cabang (Master Snapshot)
            </div>
            <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
              Pusat snapshot data stok nasional. Mengunggah file Excel cabang di sini akan menggantikan snapshot cabang tersebut secara penuh (Full Replace per Plant).
            </div>
          </div>
        </div>

        {/* Drag & Drop Area Multi-File (Editor Only) / Banner Read-Only */}
        {canEdit ? (
          <div
            className={`dropzone ${isDragging ? 'active' : ''}`}
            style={{
              padding: isMobile ? '24px 14px' : '32px 20px',
              textAlign: 'center',
              cursor: isProcessing ? 'wait' : 'pointer',
              borderRadius: '12px',
              border: isDragging
                ? '2.5px dashed var(--accent)'
                : '2px dashed var(--border)',
              background: isDragging
                ? 'rgba(59, 130, 246, 0.12)'
                : 'var(--bg-soft)',
              boxShadow: isDragging ? '0 0 20px rgba(59, 130, 246, 0.25)' : 'none',
              transition: 'all 0.2s ease',
              position: 'relative',
            }}
            onDragEnter={(e) => {
              e.preventDefault()
              e.stopPropagation()
              dragCounter.current += 1
              if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
                setIsDragging(true)
              }
            }}
            onDragOver={(e) => {
              e.preventDefault()
              e.stopPropagation()
              e.dataTransfer.dropEffect = 'copy'
              if (!isDragging) setIsDragging(true)
            }}
            onDragLeave={(e) => {
              e.preventDefault()
              e.stopPropagation()
              dragCounter.current -= 1
              if (dragCounter.current <= 0) {
                dragCounter.current = 0
                setIsDragging(false)
              }
            }}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              dragCounter.current = 0
              setIsDragging(false)
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                processFiles(e.dataTransfer.files)
              }
            }}
            onClick={() => {
              if (!isProcessing) fileInputRef.current?.click()
            }}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  processFiles(e.target.files)
                  e.target.value = ''
                }
              }}
              multiple
              accept=".xlsx,.xls"
              style={{ display: 'none' }}
            />

            <div style={{ pointerEvents: 'none', userSelect: 'none' }}>
              <div
                style={{
                  fontSize: isMobile ? '36px' : '44px',
                  marginBottom: '10px',
                  display: 'inline-block',
                  transform: isDragging ? 'scale(1.15)' : 'scale(1)',
                  transition: 'transform 0.2s ease',
                }}
              >
                {isProcessing ? '⏳' : isDragging ? '📥' : '📂'}
              </div>

              <div
                style={{
                  fontWeight: 800,
                  fontSize: isMobile ? '14px' : '16px',
                  color: isDragging ? 'var(--accent)' : 'var(--text)',
                  letterSpacing: '-0.01em',
                }}
              >
                {isDragging
                  ? 'Lepaskan File-File Excel Cabang di Sini (Multi-File Drop)'
                  : isMobile
                  ? 'Sentuh / Ketuk untuk Memilih Banyak File Excel Cabang'
                  : 'Tarik & Jatuhkan Beberapa File Excel Cabang ke Sini (Multi-File)'}
              </div>

              <div
                style={{
                  fontSize: '12px',
                  color: 'var(--muted)',
                  marginTop: '6px',
                  maxWidth: '620px',
                  marginInline: 'auto',
                  lineHeight: 1.5,
                }}
              >
                Bisa pilih / drop banyak file Excel cabang sekaligus (.xlsx / .xls) dari SAP MB52 / ZMM01.
                Cabang terdeteksi otomatis (misal: <code>Stock_PLB.xlsx</code>, <code>Stock_TKG.xlsx</code>, <code>MB52_SBY.xlsx</code>).
              </div>

              <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn primary"
                  disabled={isProcessing}
                  style={{
                    fontWeight: 700,
                    fontSize: '12.5px',
                    padding: '7px 18px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    borderRadius: '6px',
                  }}
                >
                  <span>📂</span>
                  <span>{isMobile ? 'Pilih File Excel' : 'Pilih File dari Komputer (Multi-Select)'}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: isMobile ? '16px 14px' : '20px 24px',
              borderRadius: '12px',
              border: '1px solid rgba(249, 115, 22, 0.3)',
              background: 'rgba(249, 115, 22, 0.08)',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
            }}
          >
            <span style={{ fontSize: isMobile ? '26px' : '32px', flexShrink: 0 }}>🔒</span>
            <div style={{ fontSize: '13px', color: 'var(--text)', lineHeight: 1.5 }}>
              <div style={{ fontWeight: 800, color: '#ea580c', fontSize: isMobile ? '13px' : '14px', marginBottom: '2px' }}>
                Mode Baca Saja (Read-Only)
              </div>
              <div style={{ color: 'var(--muted)', fontSize: '12px' }}>
                Anda dapat melihat ringkasan database stok cabang di bawah ini. Pengunggahan file Excel SAP, penghapusan data cabang, dan reset database stok hanya dapat dilakukan oleh akun <strong>Editor</strong> atau Administrator.
              </div>
            </div>
          </div>
        )}

        {/* Progress Bar Batch Pemrosesan */}
        {isProcessing && batchProgress && (
          <div
            style={{
              marginTop: '16px',
              padding: '12px 16px',
              borderRadius: '8px',
              background: 'var(--bg-soft)',
              border: '1px solid var(--border)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '12.5px',
                fontWeight: 700,
                color: 'var(--text)',
                marginBottom: '8px',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    display: 'inline-block',
                    width: '12px',
                    height: '12px',
                    border: '2px solid var(--accent)',
                    borderTopColor: 'transparent',
                    borderRadius: '50%',
                    animation: 'spin 0.8s linear infinite',
                  }}
                />
                <span>{processStatus || 'Memproses file...'}</span>
              </span>
              <span style={{ color: 'var(--accent)', fontFamily: 'var(--font-mono)' }}>
                {batchProgress.current} / {batchProgress.total} file ({Math.round((batchProgress.current / batchProgress.total) * 100)}%)
              </span>
            </div>
            <div
              style={{
                width: '100%',
                height: '7px',
                background: 'var(--border)',
                borderRadius: '10px',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${(batchProgress.current / batchProgress.total) * 100}%`,
                  background: 'var(--accent)',
                  borderRadius: '10px',
                  transition: 'width 0.3s ease',
                }}
              />
            </div>
          </div>
        )}

        {/* Notifikasi Global Success / Error */}
        {successMessage && (
          <div
            style={{
              marginTop: '12px',
              padding: '10px 14px',
              borderRadius: '8px',
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              fontSize: '12.5px',
              color: 'var(--good)',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <span>{successMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div
            style={{
              marginTop: '12px',
              padding: '10px 14px',
              borderRadius: '8px',
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              fontSize: '12.5px',
              color: 'var(--danger)',
              fontWeight: 600,
            }}
          >
            ⚠️ {errorMessage}
          </div>
        )}

        {/* Live File Items Queue / Results List */}
        {batchItems.length > 0 && (
          <div
            style={{
              marginTop: '16px',
              padding: '12px',
              borderRadius: '8px',
              background: 'var(--panel)',
              border: '1px solid var(--border)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '10px',
                paddingBottom: '8px',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>📋</span> Rincian Status Upload Batch ({batchItems.length} file)
              </div>
              {!isProcessing && (
                <button
                  type="button"
                  className="btn small"
                  style={{ fontSize: '11px', padding: '3px 8px' }}
                  onClick={() => {
                    setBatchItems([])
                    setBatchProgress(null)
                    setSuccessMessage(null)
                    setErrorMessage(null)
                  }}
                  title="Sembunyikan riwayat upload batch"
                >
                  ✕ Tutup Riwayat
                </button>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '280px', overflowY: 'auto' }}>
              {batchItems.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    background: 'var(--bg-soft)',
                    border: '1px solid var(--border)',
                    fontSize: '12px',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                    <span style={{ fontSize: '15px' }}>
                      {item.status === 'done' ? '📄' : item.status === 'error' ? '⚠️' : item.status === 'processing' ? '🔄' : '⏳'}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.name}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
                        {formatFileSize(item.size)}
                        {item.binsCount ? ` · 📍 ${fmtNumber(item.binsCount)} Bin` : ''}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    {item.plant && (
                      <span className="badge badge-blue" style={{ fontWeight: 800, fontSize: '11px' }}>
                        {item.plant}
                      </span>
                    )}

                    {item.status === 'pending' && (
                      <span style={{ color: 'var(--muted)', fontSize: '11.5px' }}>Menunggu...</span>
                    )}

                    {item.status === 'processing' && (
                      <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '11.5px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        Sedang Diproses...
                      </span>
                    )}

                    {item.status === 'done' && (
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ color: 'var(--good)', fontWeight: 800, fontSize: '12px' }}>
                          ✓ {fmtNumber(item.skuCount || 0)} SKU
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
                          {fmtNumber(item.totalQty || 0)} pcs
                        </div>
                      </div>
                    )}

                    {item.status === 'error' && (
                      <span
                        style={{
                          color: 'var(--danger)',
                          fontWeight: 600,
                          fontSize: '11px',
                          background: 'rgba(239, 68, 68, 0.1)',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          maxWidth: '180px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={item.errorMessage}
                      >
                        ✕ {item.errorMessage || 'Gagal'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Database Summary Table Card */}
      <div className="card" style={{ padding: isMobile ? '12px' : '16px' }}>
        <div style={{ fontWeight: 700, fontSize: isMobile ? '13px' : '14px', marginBottom: '12px' }}>
          Cabang Terdaftar ({branches.length})
          {branches.some((branch) => branch.isLocalOnlySnapshot) && (
            <span style={{ marginLeft: '8px', fontSize: '11px', color: 'var(--muted)', fontWeight: 400 }}>
              termasuk cache lokal perangkat
            </span>
          )}
        </div>

        {branches.length === 0 ? (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--muted)', background: 'var(--bg-soft)', borderRadius: 'var(--radius)' }}>
            Belum ada data cabang. Unggah file Excel cabang untuk memulai.
          </div>
        ) : (
          <>
            {/* Toolbar: Pilih Semua + Hapus Terpilih (multi-select) + Reset Total (Editor Only) */}
            {canEdit && manageablePlants.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  marginBottom: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--text)', cursor: 'pointer' }}>
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} style={{ cursor: 'pointer' }} />
                    Pilih Semua
                  </label>
                  {selectedPlants.size > 0 && (
                    <button
                      type="button"
                      className="btn small"
                      style={{ color: 'var(--danger)', fontWeight: 700 }}
                      onClick={() => requestDelete([...selectedPlants])}
                      title="Hapus file stok cabang yang dipilih"
                    >
                      🗑️ Hapus Terpilih ({selectedPlants.size})
                    </button>
                  )}
                </div>

                {canClearAll && <button
                  type="button"
                  className="btn small"
                  style={{
                    color: 'var(--danger)',
                    borderColor: 'rgba(239, 68, 68, 0.4)',
                    background: 'rgba(239, 68, 68, 0.06)',
                    fontWeight: 700,
                    fontSize: '11.5px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                  onClick={() => setShowResetAllModal(true)}
                  title="Hapus seluruh database stok dan kosongkan semua part di semua menu"
                >
                  <span>⚠️</span> Kosongkan Seluruh Database Stok
                </button>}
              </div>
            )}

            {isMobile ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {branches.map((b) => (
                  <div
                    key={b.plant}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: 'var(--bg-soft)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    {canManagePlant(b.plant) && (
                      <input
                        type="checkbox"
                        checked={selectedPlants.has(b.plant)}
                        onChange={() => togglePlant(b.plant)}
                        style={{ cursor: 'pointer', flexShrink: 0 }}
                      />
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px', flexWrap: 'wrap' }}>
                        <span className="badge badge-blue" style={{ fontWeight: 800 }}>{b.plant}</span>
                        {b.isLocalOnlySnapshot && <span className="badge" style={{ color: '#b45309', fontSize: '10px' }}>Lokal perangkat</span>}
                        <span style={{ fontSize: '12px', color: 'var(--good)', fontWeight: 800 }}>
                          {fmtNumber(b.totalQty)} qty
                        </span>
                        <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                          ({fmtNumber(b.skuCount)} SKU)
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <code>{b.fileName}</code>
                      </div>
                      <div style={{ fontSize: '10.5px', marginTop: '2px', color: isStale(b.uploadedAt) ? 'var(--danger)' : 'var(--muted)', fontWeight: isStale(b.uploadedAt) ? 800 : 400 }}>
                        📍 {fmtNumber(b.binsCount)} Bin · {new Date(b.uploadedAt).toLocaleDateString('id-ID', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    {canManagePlant(b.plant) && (
                      <button
                        className="btn small"
                        style={{ color: 'var(--danger)', padding: '6px 10px', minWidth: '36px', minHeight: '36px' }}
                        onClick={() => requestDelete([b.plant])}
                        title="Hapus cabang"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      {manageablePlants.length > 0 && (
                        <th style={{ width: 36, textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={toggleAll}
                            style={{ cursor: 'pointer' }}
                            title="Pilih semua cabang"
                          />
                        </th>
                      )}
                      <th>Kode Cabang</th>
                      <th>File Terakhir</th>
                      <th style={{ textAlign: 'right' }}>Jumlah SKU</th>
                      <th style={{ textAlign: 'right' }}>Total Stok</th>
                      <th style={{ textAlign: 'center' }}>Rak (Bin)</th>
                      <th style={{ textAlign: 'right' }}>Update</th>
                      {manageablePlants.length > 0 && <th style={{ textAlign: 'center', width: '60px' }}>Aksi</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {branches.map((b) => (
                      <tr key={b.plant}>
                        {manageablePlants.length > 0 && (
                          <td style={{ textAlign: 'center' }}>
                            {canManagePlant(b.plant) && <input
                                type="checkbox"
                                checked={selectedPlants.has(b.plant)}
                                onChange={() => togglePlant(b.plant)}
                                style={{ cursor: 'pointer' }}
                              />}
                          </td>
                        )}
                        <td>
                          <span className="badge badge-blue">{b.plant}</span>
                          {b.isLocalOnlySnapshot && <span style={{ marginLeft: '6px', color: '#b45309', fontSize: '10px' }}>Lokal perangkat</span>}
                        </td>
                        <td>
                          <code style={{ fontSize: '12px' }}>{b.fileName}</code>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <strong>{fmtNumber(b.skuCount)}</strong>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <strong style={{ color: 'var(--good)', fontFamily: 'var(--font-mono)' }}>
                            {fmtNumber(b.totalQty)}
                          </strong>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="bin-badge">📍 {fmtNumber(b.binsCount)}</span>
                        </td>
                        <td style={{ textAlign: 'right', fontSize: '12px', color: isStale(b.uploadedAt) ? 'var(--danger)' : 'var(--muted)', fontWeight: isStale(b.uploadedAt) ? 800 : 400 }}>
                          {new Date(b.uploadedAt).toLocaleDateString('id-ID', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </td>
                        {manageablePlants.length > 0 && (
                          <td style={{ textAlign: 'center' }}>
                            {canManagePlant(b.plant) && <button
                                className="btn small"
                                style={{ color: 'var(--danger)', padding: '2px 6px' }}
                                onClick={() => requestDelete([b.plant])}
                                title="Hapus cabang"
                              >
                                ✕
                              </button>}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {/* Popup Konfirmasi Hapus (multi-file + opsi cascade) */}
      {pendingDelete && (
        <Modal
          title={`🗑️ Hapus ${pendingDelete.plants.length} File Stok Cabang`}
          onClose={() => setPendingDelete(null)}
          width={480}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setPendingDelete(null)}>
                Batal
              </button>
              <button type="button" className="btn danger" onClick={executeDelete}>
                {pendingDelete.clearLocalStock || pendingDelete.clearRpl ? 'Hapus & Proses' : 'Hapus File'}
              </button>
            </>
          }
        >
          <div style={{ fontSize: '13px', color: 'var(--text)', lineHeight: 1.6 }}>
            <p style={{ margin: '0 0 12px' }}>
              Anda akan menghapus file stok berikut:
            </p>
            <div style={{ marginBottom: '14px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {pendingDelete.plants.map((p) => {
                const b = branches.find((x) => x.plant === p)
                return (
                  <span key={p} className="badge badge-blue" style={{ fontWeight: 700 }}>
                    {p}
                    {b ? ` · ${fmtNumber(b.skuCount)} SKU · ${fmtNumber(b.totalQty)} qty` : ''}
                  </span>
                )
              })}
            </div>
            <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: 'var(--danger)', fontWeight: 600 }}>
              ⚠️ Setelah dihapus, stok dari file ini tidak bisa dikembalikan kecuali diunggah ulang.
            </p>

            <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', cursor: pendingDelete.includePlb ? 'pointer' : 'not-allowed', marginBottom: '14px', opacity: pendingDelete.includePlb ? 1 : 0.55 }}>
              <input
                type="checkbox"
                disabled={!pendingDelete.includePlb}
                checked={pendingDelete.clearLocalStock}
                onChange={(e) => setPendingDelete({ ...pendingDelete, clearLocalStock: e.target.checked })}
                style={{ marginTop: '2px', cursor: pendingDelete.includePlb ? 'pointer' : 'not-allowed' }}
              />
              <div>
                <div style={{ fontWeight: 700, fontSize: '13px' }}>
                  Kosongkan perhitungan stok di menu Spare Part & Plan Service
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                  {pendingDelete.includePlb
                    ? 'Semua part PPLB dihitung stok 0 / not-ready di /parts dan /plans.'
                    : 'Tidak berlaku: tidak ada file PLB yang dipilih.'}
                </div>
              </div>
            </label>

            <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={pendingDelete.clearRpl}
                onChange={(e) => setPendingDelete({ ...pendingDelete, clearRpl: e.target.checked })}
                style={{ marginTop: '2px', cursor: 'pointer' }}
              />
              <div>
                <div style={{ fontWeight: 700, fontSize: '13px' }}>
                  Perbarui status RPL Tracker / Project Sourcing
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                  Proyek di-re-evaluasi terhadap stok terbaru (kosong saat file PLB dihapus).
                </div>
              </div>
            </label>

            {deleteSummary && (
              <div style={{ marginTop: '14px', padding: '10px 12px', borderRadius: '8px', background: 'var(--bg-soft)', border: '1px solid var(--border)', fontSize: '12px', color: 'var(--muted)' }}>
                Ringkasan: <strong>{deleteSummary}</strong>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Modal Konfirmasi Kosongkan Seluruh Database Stok */}
      {showResetAllModal && (
        <Modal
          title="⚠️ Kosongkan Seluruh Database Stok Part?"
          onClose={() => setShowResetAllModal(false)}
          width={480}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setShowResetAllModal(false)}>
                Batal
              </button>
              <button type="button" className="btn danger" onClick={executeResetAll} style={{ fontWeight: 800 }}>
                Ya, Kosongkan Semua
              </button>
            </>
          }
        >
          <div style={{ fontSize: '13px', color: 'var(--text)', lineHeight: 1.6 }}>
            <p style={{ margin: '0 0 12px' }}>
              Tindakan ini akan <b>menghapus seluruh data stok fisik di semua cabang ({branches.length} cabang terdaftar)</b> dari Central Stock Database:
            </p>
            <ul style={{ margin: '0 0 14px', paddingLeft: '20px', color: 'var(--danger)', fontWeight: 600, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <li>Seluruh stok di menu <b>Sourcing → Cek Stok</b> akan menjadi 0 pcs (Kosong Se-IW).</li>
              <li>Status seluruh proyek di <b>Project & RPL Tracker</b> akan dievaluasi ulang menjadi Kosong.</li>
              <li>Seluruh alokasi part servis di menu <b>Spare Part & Plan Service</b> akan menjadi Not-Ready (0 stok).</li>
            </ul>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--muted)' }}>
              Data hanya dapat dipulihkan dengan mengunggah kembali file Excel stok cabang. Apakah Anda yakin ingin melanjutkan?
            </p>
          </div>
        </Modal>
      )}
    </div>
  )
}
