import React, { useState, useRef } from 'react'
import type { BranchSummary } from '../../types/stock'
import { parseSapStockFile } from '../../services/stockSapParser'
import { saveBranchStock, deleteBranchStock, clearAllStock, loadServiceOpsSimulatedBranches, getBranchStockRecords } from '../../services/stockDb'
import { fmtNumber } from '../../utils/stockNormalizer'
import { syncBranchStockToLocalPplb, reEvaluateAllProjects } from '../../services/stockSyncService'

interface StockUploaderProps {
  branches: BranchSummary[]
  onRefreshBranches: () => Promise<void>
}

export const StockUploader: React.FC<StockUploaderProps> = ({
  branches,
  onRefreshBranches,
}) => {
  const [isDragging, setIsDragging] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [processStatus, setProcessStatus] = useState<string>('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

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

  const handleLoadSamplePlb = async () => {
    setIsProcessing(true)
    setErrorMessage(null)
    setSuccessMessage(null)
    setProcessStatus('Memuat data Stock PLB.xlsx...')

    try {
      const response = await fetch('/sample_stock_plb.xlsx')
      if (!response.ok) throw new Error('File sampel tidak ditemukan.')
      const blob = await response.blob()
      const sampleFile = new File([blob], 'Stock PLB.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const parsed = await parseSapStockFile(sampleFile)
      await saveBranchStock(parsed.plant, parsed.summary, parsed.records)
      await syncBranchStockToLocalPplb('PLB', parsed.records, 'Stock PLB.xlsx')
      await onRefreshBranches()
      setSuccessMessage(`✅ Cabang PLB berhasil dimuat (${fmtNumber(parsed.records.length)} baris) & disinkronkan ke Plan Service!`)
    } catch (err: any) {
      setErrorMessage(err.message)
    } finally {
      setIsProcessing(false)
      setProcessStatus('')
    }
  }

  const handleLoadServiceOpsBranches = async () => {
    setIsProcessing(true)
    setErrorMessage(null)
    setSuccessMessage(null)
    setProcessStatus('Memuat 12 Cabang ServiceOps...')

    try {
      const count = await loadServiceOpsSimulatedBranches()
      // Ambil data PLB jika ada dan sinkronkan ke stok lokal PPLB
      const plbRecords = await getBranchStockRecords('PLB')
      if (plbRecords && plbRecords.length > 0) {
        await syncBranchStockToLocalPplb('PLB', plbRecords, 'Simulated ServiceOps PLB')
      }
      await reEvaluateAllProjects('PLB')
      await onRefreshBranches()
      setSuccessMessage(`✅ 12 Cabang ServiceOps se-IW berhasil dimuat & disinkronkan ke seluruh modul!`)
    } catch (err: any) {
      setErrorMessage(err.message)
    } finally {
      setIsProcessing(false)
      setProcessStatus('')
    }
  }

  const handleDeleteBranch = async (plant: string) => {
    if (window.confirm(`Hapus data stok cabang ${plant}?`)) {
      await deleteBranchStock(plant)
      await reEvaluateAllProjects('PLB')
      await onRefreshBranches()
    }
  }

  const handleClearAll = async () => {
    if (window.confirm('Hapus seluruh database stok semua cabang?')) {
      await clearAllStock()
      await reEvaluateAllProjects('PLB')
      await onRefreshBranches()
    }
  }

  return (
    <div>
      {/* Upload Zone Card */}
      <div className="card" style={{ padding: '16px', marginBottom: '18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text)' }}>
            Unggah Database Stok Cabang
          </div>

          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              className="btn btn-good btn-sm"
              onClick={handleLoadServiceOpsBranches}
              disabled={isProcessing}
              title="Muat dataset lengkap 12 cabang resmi Bina Pertiwi se-Indonesia untuk simulasi STO nasional"
            >
              ⚡ Muat 12 Cabang ServiceOps
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={handleLoadSamplePlb}
              disabled={isProcessing}
              title="Muat sampel stok lokal gudang Palembang saja untuk simulasi stok lokal & Plan Service"
            >
              Hanya PLB
            </button>
            {branches.length > 0 && (
              <button
                className="btn btn-danger btn-sm"
                onClick={handleClearAll}
                disabled={isProcessing}
                title="Hapus seluruh database stok lokal di browser sebelum upload file SAP aktual"
              >
                Reset DB
              </button>
            )}
          </div>
        </div>

        {/* Panduan 3 Aksi Cepat Database Stok */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '10px',
            marginBottom: '16px',
            padding: '12px',
            background: 'var(--bg-soft)',
            borderRadius: '8px',
            border: '1px solid var(--border)',
          }}
        >
          <div style={{ fontSize: '12px', lineHeight: 1.4 }}>
            <div style={{ fontWeight: 800, color: 'var(--good)', display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px' }}>
              <span>⚡</span> Muat 12 Cabang ServiceOps
            </div>
            <div style={{ color: 'var(--muted)', fontSize: '11.5px' }}>
              Memuat data simulasi 12 cabang resmi Bina Pertiwi se-Indonesia (PLB, JKT, PKB, TBT, SBY, BJM, BLP, FRP, dll.). Cocok untuk demo & testing menyeluruh ketersediaan nasional se-IW.
            </div>
          </div>

          <div style={{ fontSize: '12px', lineHeight: 1.4 }}>
            <div style={{ fontWeight: 800, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px' }}>
              <span>🏢</span> Hanya PLB
            </div>
            <div style={{ color: 'var(--muted)', fontSize: '11.5px' }}>
              Memuat file sampel stok lokal gudang Palembang (<code>Stock PLB.xlsx</code>) saja. Digunakan untuk menguji skenario ketersediaan gudang lokal mandiri & sinkronisasi otomatis Plan Service.
            </div>
          </div>

          <div style={{ fontSize: '12px', lineHeight: 1.4 }}>
            <div style={{ fontWeight: 800, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px' }}>
              <span>🗑️</span> Reset DB
            </div>
            <div style={{ color: 'var(--muted)', fontSize: '11.5px' }}>
              Mengosongkan seluruh database stok di IndexedDB browser lokal. Gunakan saat ingin menghapus data simulasi/sampel agar bersih sebelum mengunggah file stok asli dari SAP MB52/ZMM01.
            </div>
          </div>
        </div>

        {/* Drag & Drop Area Multi-File */}
        <div
          className={`dropzone ${isDragging ? 'active' : ''}`}
          style={{
            padding: '28px 20px',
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
          <div style={{ fontSize: '32px', marginBottom: '8px' }}>
            {isProcessing ? '⏳' : isDragging ? '📥' : '📂'}
          </div>
          <div style={{ fontWeight: 800, fontSize: '14px', color: 'var(--text)' }}>
            {isDragging
              ? 'Lepaskan File-File Excel Cabang di Sini'
              : 'Tarik & Jatuhkan File Excel Cabang ke Sini (Multi-File)'}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '4px' }}>
            Bisa pilih / drop banyak file Excel cabang sekaligus (.xlsx / .xls) dari SAP MB52 / ZMM01
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ marginTop: '10px', pointerEvents: 'none', fontWeight: 700 }}
          >
            Pilih File dari Komputer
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
      <div className="card" style={{ padding: '16px' }}>
        <div style={{ fontWeight: 700, fontSize: '14px', marginBottom: '12px' }}>
          Cabang Terdaftar ({branches.length})
        </div>

        {branches.length === 0 ? (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--muted)', background: 'var(--bg-soft)', borderRadius: 'var(--radius)' }}>
            Belum ada data cabang. Klik <strong>"Muat 12 Cabang ServiceOps"</strong> atau unggah file Excel.
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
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
                    <td style={{ textAlign: 'right', fontSize: '12px', color: 'var(--muted)' }}>
                      {new Date(b.uploadedAt).toLocaleDateString('id-ID', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        style={{ color: 'var(--danger)', padding: '2px 6px' }}
                        onClick={() => handleDeleteBranch(b.plant)}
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
      </div>
    </div>
  )
}
