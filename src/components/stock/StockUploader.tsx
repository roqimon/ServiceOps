import React, { useState, useRef } from 'react'
import type { BranchSummary } from '../../types/stock'
import { parseSapStockFile } from '../../services/stockSapParser'
import { saveBranchStock, deleteBranchStock, clearAllStock } from '../../services/stockDb'
import { fmtNumber } from '../../utils/stockNormalizer'
import { syncBranchStockToLocalPplb, reEvaluateAllProjects, dispatchStockUpdatedEvent } from '../../services/stockSyncService'
import { clearStockPplb } from '../../db'
import { Modal } from '../../ui/Modal'
import { notify } from '../../notify'
import { useIsMobile } from '../../utils/useIsMobile'
const STALE_MS = 24 * 60 * 60 * 1000
const isStale = (t: string) => Date.now() - new Date(t).getTime() > STALE_MS

interface StockUploaderProps {
  branches: BranchSummary[]
  onRefreshBranches: () => Promise<void>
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
}) => {
  const isMobile = useIsMobile(768)
  const [isDragging, setIsDragging] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [processStatus, setProcessStatus] = useState<string>('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Multi-select & konfirmasi hapus file cabang
  const [selectedPlants, setSelectedPlants] = useState<Set<string>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<DeleteConfirmation | null>(null)
  const [showResetAllModal, setShowResetAllModal] = useState(false)

  const allSelected = branches.length > 0 && branches.every((b) => selectedPlants.has(b.plant))

  const togglePlant = (plant: string) => {
    setSelectedPlants((prev) => {
      const next = new Set(prev)
      if (next.has(plant)) next.delete(plant)
      else next.add(plant)
      return next
    })
  }

  const toggleAll = () => {
    setSelectedPlants(allSelected ? new Set() : new Set(branches.map((b) => b.plant)))
  }

  const requestDelete = (plants: string[]) => {
    if (plants.length === 0) return
    const includePlb = plants.some(
      (p) => p.toUpperCase() === 'PLB' || p.toUpperCase() === 'PPLB'
    )
    setPendingDelete({ plants, includePlb, clearLocalStock: includePlb, clearRpl: true })
  }

  const executeDelete = async () => {
    if (!pendingDelete) return
    const { plants, clearLocalStock, clearRpl } = pendingDelete
    setPendingDelete(null)
    setSelectedPlants(new Set())
    setSuccessMessage(null)
    setErrorMessage(null)
    try {
      for (const plant of plants) {
        await deleteBranchStock(plant)
      }
      if (clearLocalStock) {
        clearStockPplb(true)
      }
      if (clearRpl) {
        await reEvaluateAllProjects('PLB')
      }
      dispatchStockUpdatedEvent({ branch: plants.join(','), source: 'delete' })
      await onRefreshBranches()
      notify(
        `🗑️ ${plants.length} file stok cabang dihapus` +
          (clearLocalStock ? ' — stok menu Spare Part & Plan Service dikosongkan' : '') +
          (clearRpl ? ', RPL Tracker diperbarui' : ''),
        'ok'
      )
    } catch (err: any) {
      notify('Gagal menghapus file stok: ' + (err?.message || err), 'err')
    }
  }

  const executeResetAll = async () => {
    setShowResetAllModal(false)
    setSelectedPlants(new Set())
    setIsProcessing(true)
    setProcessStatus('Mengosongkan seluruh database stok nasional & lokal...')
    setSuccessMessage(null)
    setErrorMessage(null)
    try {
      await clearAllStock()
      clearStockPplb(true)
      await reEvaluateAllProjects('PLB', {})
      dispatchStockUpdatedEvent({ branch: 'ALL', source: 'reset-all' })
      await onRefreshBranches()
      notify('🗑️ Seluruh database stok part berhasil dikosongkan. Seluruh menu (Cek Stok, RPL Tracker, Spare Part) kini berstatus stok kosong (0 pcs).', 'ok')
    } catch (err: any) {
      notify('Gagal mengosongkan database stok: ' + (err?.message || err), 'err')
    } finally {
      setIsProcessing(false)
      setProcessStatus('')
    }
  }

  const processFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return

    setIsProcessing(true)
    setErrorMessage(null)
    setSuccessMessage(null)

    let successCount = 0
    let totalSkuAdded = 0
    const errors: string[] = []

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      if (!file.name.match(/\.(xlsx|xls)$/i)) {
        errors.push(`"${file.name}" bukan file Excel (.xlsx/.xls)`)
        continue
      }

      setProcessStatus(`Memproses ${file.name}...`)

      try {
        const parsed = await parseSapStockFile(file)
        await saveBranchStock(parsed.plant, parsed.summary, parsed.records)
        // Otomatis sinkronkan ke stok lokal PPLB & Plan Service jika cabang adalah PLB, dan re-evaluasi seluruh proyek RPL
        await syncBranchStockToLocalPplb(parsed.plant, parsed.records, file.name)
        successCount++
        totalSkuAdded += parsed.records.length
      } catch (err: any) {
        errors.push(`Gagal ${file.name}: ${err.message}`)
      }
    }

    await onRefreshBranches()
    setIsProcessing(false)
    setProcessStatus('')

    if (successCount > 0) {
      setSuccessMessage(`✅ Berhasil memperbarui ${successCount} cabang (${fmtNumber(totalSkuAdded)} baris data) & mensinkronkan status plan servis!`)
    }
    if (errors.length > 0) {
      setErrorMessage(errors.join(' | '))
    }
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

        {/* Drag & Drop Area Multi-File */}
        <div
          className={`dropzone ${isDragging ? 'active' : ''}`}
          style={{
            padding: isMobile ? '20px 14px' : '28px 20px',
            textAlign: 'center',
            cursor: 'pointer',
            borderRadius: '10px',
            border: isDragging ? '2px dashed var(--accent)' : '2px dashed var(--border)',
            background: isDragging ? 'rgba(var(--accent-rgb, 59, 130, 246), 0.12)' : 'var(--bg-soft)',
            transition: 'all 0.2s ease',
          }}
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setIsDragging(false)
            if (e.dataTransfer.files) processFiles(e.dataTransfer.files)
          }}
          onClick={() => fileInputRef.current?.click()}
        >
          <input
            type="file"
            ref={fileInputRef}
            onChange={(e) => {
              if (e.target.files) {
                processFiles(e.target.files)
                e.target.value = ''
              }
            }}
            multiple
            accept=".xlsx,.xls"
            style={{ display: 'none' }}
          />
          <div style={{ fontSize: isMobile ? '28px' : '32px', marginBottom: '8px' }}>
            {isProcessing ? '⏳' : isDragging ? '📥' : '📂'}
          </div>
          <div style={{ fontWeight: 800, fontSize: isMobile ? '13px' : '14px', color: 'var(--text)' }}>
            {isDragging
              ? 'Lepaskan File-File Excel Cabang di Sini'
              : isMobile
              ? 'Sentuh / Ketuk untuk Memilih File Excel Cabang'
              : 'Tarik & Jatuhkan File Excel Cabang ke Sini (Multi-File)'}
          </div>
          <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '4px' }}>
            Bisa pilih / drop banyak file Excel cabang sekaligus (.xlsx / .xls) dari SAP MB52 / ZMM01
          </div>
          <button
            type="button"
            className="btn small"
            style={{ marginTop: '10px', pointerEvents: 'none', fontWeight: 700, width: isMobile ? '100%' : 'auto' }}
          >
            {isMobile ? 'Pilih File Excel Cabang' : 'Pilih File dari Komputer'}
          </button>
        </div>

        {isProcessing && (
          <div style={{ marginTop: '10px', fontSize: '12.5px', color: 'var(--accent)', fontWeight: 600 }}>
            ⏳ {processStatus}
          </div>
        )}
        {successMessage && (
          <div style={{ marginTop: '10px', fontSize: '12.5px', color: 'var(--good)', fontWeight: 600 }}>
            {successMessage}
          </div>
        )}
        {errorMessage && (
          <div style={{ marginTop: '10px', fontSize: '12.5px', color: 'var(--danger)', fontWeight: 600 }}>
            ⚠️ {errorMessage}
          </div>
        )}
      </div>

      {/* Database Summary Table Card */}
      <div className="card" style={{ padding: isMobile ? '12px' : '16px' }}>
        <div style={{ fontWeight: 700, fontSize: isMobile ? '13px' : '14px', marginBottom: '12px' }}>
          Cabang Terdaftar ({branches.length})
        </div>

        {branches.length === 0 ? (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--muted)', background: 'var(--bg-soft)', borderRadius: 'var(--radius)' }}>
            Belum ada data cabang. Unggah file Excel cabang untuk memulai.
          </div>
        ) : (
          <>
            {/* Toolbar: Pilih Semua + Hapus Terpilih (multi-select) + Reset Total */}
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

              <button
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
              </button>
            </div>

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
                    <input
                      type="checkbox"
                      checked={selectedPlants.has(b.plant)}
                      onChange={() => togglePlant(b.plant)}
                      style={{ cursor: 'pointer', flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px', flexWrap: 'wrap' }}>
                        <span className="badge badge-blue" style={{ fontWeight: 800 }}>{b.plant}</span>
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
                    <button
                      className="btn small"
                      style={{ color: 'var(--danger)', padding: '6px 10px', minWidth: '36px', minHeight: '36px' }}
                      onClick={() => requestDelete([b.plant])}
                      title="Hapus cabang"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 36, textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={toggleAll}
                          style={{ cursor: 'pointer' }}
                          title="Pilih semua cabang"
                        />
                      </th>
                      <th>Kode Cabang</th>
                      <th>File Terakhir</th>
                      <th style={{ textAlign: 'right' }}>Jumlah SKU</th>
                      <th style={{ textAlign: 'right' }}>Total Stok</th>
                      <th style={{ textAlign: 'center' }}>Rak (Bin)</th>
                      <th style={{ textAlign: 'right' }}>Update</th>
                      <th style={{ textAlign: 'center', width: '60px' }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {branches.map((b) => (
                      <tr key={b.plant}>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={selectedPlants.has(b.plant)}
                            onChange={() => togglePlant(b.plant)}
                            style={{ cursor: 'pointer' }}
                          />
                        </td>
                        <td>
                          <span className="badge badge-blue">{b.plant}</span>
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
                        <td style={{ textAlign: 'center' }}>
                          <button
                            className="btn small"
                            style={{ color: 'var(--danger)', padding: '2px 6px' }}
                            onClick={() => requestDelete([b.plant])}
                            title="Hapus cabang"
                          >
                            ✕
                          </button>
                        </td>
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