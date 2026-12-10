import { useState, useRef, useMemo } from 'react'
import { Modal } from './Modal'
import { Badge } from './Badge'
import type { MatrixParseResult } from '../services/matrixExcelParser'
import { importServiceMatrixData } from '../db'

interface MatrixUploadModalProps {
  onClose: () => void
  onSuccess?: () => void
}

export function MatrixUploadModal({ onClose, onSuccess }: MatrixUploadModalProps) {
  const [fileName, setFileName] = useState<string>('')
  const [isDragging, setIsDragging] = useState(false)
  const [isParsing, setIsParsing] = useState(false)
  const [isApplying, setIsApplying] = useState(false)
  const [parseResult, setParseResult] = useState<MatrixParseResult | null>(null)
  const [autoSyncPlans, setAutoSyncPlans] = useState(true)
  const [selectedFamilyFilter, setSelectedFamilyFilter] = useState('ALL')
  const [searchPreview, setSearchPreview] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFileProcess = async (file: File) => {
    if (!file) return
    setFileName(file.name)
    setIsParsing(true)
    setParseResult(null)

    try {
      const [buffer, XLSX, { parseMatrixWorkbook }] = await Promise.all([
        file.arrayBuffer(), import('xlsx'), import('../services/matrixExcelParser'),
      ])
      const wb = XLSX.read(buffer, { type: 'array' })
      const result = parseMatrixWorkbook(wb)
      setParseResult(result)
    } catch (err: any) {
      setParseResult({
        success: false,
        families: [],
        stats: {
          sheetsProcessed: 0,
          sheetsSkipped: 0,
          totalFamilies: 0,
          totalModels: 0,
          totalParts: 0,
          modelsList: [],
        },
        errors: [err?.message || 'Gagal membaca format file Excel.'],
        previewRows: [],
      })
    } finally {
      setIsParsing(false)
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileProcess(e.dataTransfer.files[0])
    }
  }

  const handleApply = () => {
    if (!parseResult || !parseResult.success || parseResult.families.length === 0) return
    setIsApplying(true)
    try {
      const res = importServiceMatrixData(parseResult.families, autoSyncPlans)
      if (res.success) {
        if (onSuccess) onSuccess()
        onClose()
      }
    } catch (err) {
      console.error('Failed to import matrix:', err)
    } finally {
      setIsApplying(false)
    }
  }

  // Filtered preview rows
  const filteredPreview = useMemo(() => {
    if (!parseResult?.families) return []
    const allRows: Array<{
      family: string
      model: string
      material: string
      description: string
      qty: number
      uom: string
      intervals: number[]
      support?: string
      remarks?: string
    }> = []

    for (const fam of parseResult.families) {
      if (selectedFamilyFilter !== 'ALL' && fam.productFamily !== selectedFamilyFilter) continue
      for (const r of fam.rows || []) {
        allRows.push({
          family: fam.productFamily,
          model: r.unitModel || 'All Models',
          material: r.material,
          description: r.description,
          qty: r.qty,
          uom: r.uom || 'PC',
          intervals: r.intervals || [],
          support: r.support,
          remarks: r.remarks,
        })
      }
    }

    if (!searchPreview.trim()) return allRows.slice(0, 100)

    const q = searchPreview.toLowerCase().trim()
    return allRows
      .filter(
        (r) =>
          r.model.toLowerCase().includes(q) ||
          r.material.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          (r.remarks && r.remarks.toLowerCase().includes(q)) ||
          (r.support && r.support.toLowerCase().includes(q))
      )
      .slice(0, 100)
  }, [parseResult, selectedFamilyFilter, searchPreview])

  const totalFilteredCount = useMemo(() => {
    if (!parseResult?.families) return 0
    let count = 0
    for (const fam of parseResult.families) {
      if (selectedFamilyFilter !== 'ALL' && fam.productFamily !== selectedFamilyFilter) continue
      count += fam.rows?.length || 0
    }
    return count
  }, [parseResult, selectedFamilyFilter])

  return (
    <Modal
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 18 }}>📥</span>
          <span>Upload File Service Matrix (Pembaruan Masal)</span>
        </div>
      }
      onClose={onClose}
      width={980}
      height="85vh"
      footer={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
          <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
            {parseResult?.success && (
              <span>
                💡 Data Service Matrix akan diperbarui secara masal sesuai file Excel yang diunggah.
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn ghost" onClick={onClose} disabled={isApplying}>
              Batal
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={handleApply}
              disabled={!parseResult?.success || isParsing || isApplying}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              {isApplying ? (
                <>
                  <span className="spinner" style={{ width: 14, height: 14 }} />
                  <span>Menyimpan ke Database...</span>
                </>
              ) : (
                <>
                  <span>🚀</span>
                  <span>Terapkan & Ganti Matrix Part</span>
                </>
              )}
            </button>
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Upload Dropzone */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          style={{
            border: isDragging ? '2px dashed var(--accent)' : '2px dashed var(--border)',
            backgroundColor: isDragging ? 'var(--hover-bg, rgba(59, 130, 246, 0.08))' : 'var(--bg-subtle, rgba(0,0,0,0.02))',
            borderRadius: 12,
            padding: '24px 20px',
            textAlign: 'center',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx, .xls"
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                handleFileProcess(e.target.files[0])
              }
            }}
          />
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              backgroundColor: 'var(--card-bg, #fff)',
              boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
              display: 'grid',
              placeItems: 'center',
              fontSize: 24,
            }}
          >
            📊
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
              {fileName ? fileName : 'Pilih atau Seret (Drag & Drop) File Excel Matrix ke sini'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
              Format didukung: <strong>.xlsx</strong> atau <strong>.xls</strong> (Contoh: Revis_Matrix_Parts_Support_Periodical_Service_update26_05_2025.xlsx)
            </div>
          </div>
          <button
            type="button"
            className="btn small ghost"
            style={{ marginTop: 4, pointerEvents: 'none' }}
          >
            {fileName ? 'Ganti File Excel...' : 'Jelajahi File Komputer'}
          </button>
        </div>

        {/* Loading / Parsing State */}
        {isParsing && (
          <div
            style={{
              padding: '20px',
              textAlign: 'center',
              backgroundColor: 'var(--card-bg)',
              borderRadius: 8,
              border: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <div className="spinner" style={{ width: 24, height: 24 }} />
            <div style={{ fontSize: 13, fontWeight: 600 }}>Membaca dan memparsing seluruh sheet matrix...</div>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
              Mendeteksi model unit, kolom interval, spare part, dan kuantitas servis.
            </div>
          </div>
        )}

        {/* Errors State */}
        {parseResult && !parseResult.success && (
          <div
            style={{
              padding: '14px 18px',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              borderRadius: 8,
              color: '#dc2626',
              fontSize: 13,
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Gagal Memproses File Excel:</div>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {parseResult.errors.map((e, idx) => (
                <li key={idx}>{e}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Parsing Summary Cards */}
        {parseResult && parseResult.success && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: 10,
              }}
            >
              <div
                style={{
                  padding: '12px 14px',
                  backgroundColor: 'var(--card-bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                }}
              >
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
                  KATEGORI PRODUCT
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--accent)', marginTop: 4 }}>
                  {parseResult.stats.totalFamilies}{' '}
                  <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted)' }}>Family</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  {parseResult.stats.sheetsProcessed} sheet diproses ({parseResult.stats.sheetsSkipped} dilewati)
                </div>
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  backgroundColor: 'var(--card-bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                }}
              >
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
                  TOTAL MODEL UNIT
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, color: '#10b981', marginTop: 4 }}>
                  {parseResult.stats.totalModels}{' '}
                  <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted)' }}>Model</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  Terpetakan otomatis ke model unit
                </div>
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  backgroundColor: 'var(--card-bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                }}
              >
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
                  TOTAL BARIS PART
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, color: '#6366f1', marginTop: 4 }}>
                  {parseResult.stats.totalParts}{' '}
                  <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted)' }}>Baris Part</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  Lengkap dengan interval & support
                </div>
              </div>
            </div>

            {/* Families Badges List */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                alignItems: 'center',
                padding: '8px 12px',
                backgroundColor: 'var(--bg-subtle, rgba(0,0,0,0.02))',
                borderRadius: 8,
                border: '1px solid var(--border)',
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 700, marginRight: 4 }}>Kategori Terbaca:</span>
              {parseResult.families.map((f) => {
                const modelCount = new Set(f.rows?.map((r) => r.unitModel)).size
                return (
                  <Badge key={f.id} tone="blue">
                    {f.productFamily} ({modelCount} model · {f.rows?.length || 0} part)
                  </Badge>
                )
              })}
            </div>

            {/* Sync option checkbox */}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 14px',
                backgroundColor: 'rgba(59, 130, 246, 0.05)',
                border: '1px solid rgba(59, 130, 246, 0.2)',
                borderRadius: 8,
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              <input
                type="checkbox"
                checked={autoSyncPlans}
                onChange={(e) => setAutoSyncPlans(e.target.checked)}
                style={{ width: 16, height: 16, cursor: 'pointer' }}
              />
              <div>
                <span style={{ fontWeight: 700, color: 'var(--text)' }}>
                  ⚡ Otomatis sinkronkan suku cadang ke seluruh jadwal Plan Servis terbuka
                </span>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  Jika dicentang, plan servis berstatus terjadwal/in-progress akan langsung diperbarui dengan daftar part matrix terbaru.
                </div>
              </div>
            </label>

            {/* Preview Toolbar */}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>
                Pratinjau Data Matrix ({totalFilteredCount} Part):
              </div>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                <select
                  className="input small"
                  value={selectedFamilyFilter}
                  onChange={(e) => setSelectedFamilyFilter(e.target.value)}
                  style={{ width: 170 }}
                >
                  <option value="ALL">Semua Kategori ({parseResult.families.length})</option>
                  {parseResult.families.map((f) => (
                    <option key={f.id} value={f.productFamily}>
                      {f.productFamily}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  className="input small"
                  placeholder="Cari model, part no, deskripsi..."
                  value={searchPreview}
                  onChange={(e) => setSearchPreview(e.target.value)}
                  style={{ width: 220 }}
                />
              </div>
            </div>

            {/* Preview Table */}
            <div
              style={{
                maxHeight: 280,
                overflowY: 'auto',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 12,
              }}
            >
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ position: 'sticky', top: 0, backgroundColor: 'var(--card-bg)', zIndex: 1 }}>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    <th style={{ padding: '8px 10px', fontWeight: 700 }}>Kategori</th>
                    <th style={{ padding: '8px 10px', fontWeight: 700 }}>Model Unit</th>
                    <th style={{ padding: '8px 10px', fontWeight: 700 }}>Part Number</th>
                    <th style={{ padding: '8px 10px', fontWeight: 700 }}>Deskripsi</th>
                    <th style={{ padding: '8px 10px', fontWeight: 700, width: 60 }}>Qty</th>
                    <th style={{ padding: '8px 10px', fontWeight: 700 }}>Interval (HM)</th>
                    <th style={{ padding: '8px 10px', fontWeight: 700 }}>Support</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPreview.map((r, idx) => (
                    <tr
                      key={idx}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        backgroundColor: idx % 2 === 0 ? 'transparent' : 'var(--bg-subtle, rgba(0,0,0,0.015))',
                      }}
                    >
                      <td style={{ padding: '6px 10px', color: 'var(--muted)' }}>{r.family}</td>
                      <td style={{ padding: '6px 10px', fontWeight: 600 }}>{r.model}</td>
                      <td style={{ padding: '6px 10px', fontFamily: 'monospace', fontWeight: 700 }}>
                        {r.material}
                      </td>
                      <td style={{ padding: '6px 10px' }}>{r.description}</td>
                      <td style={{ padding: '6px 10px' }}>
                        {r.qty} {r.uom}
                      </td>
                      <td style={{ padding: '6px 10px' }}>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {r.intervals.length > 0 ? (
                            r.intervals.map((int) => (
                              <span
                                key={int}
                                style={{
                                  backgroundColor: 'rgba(59, 130, 246, 0.1)',
                                  color: 'var(--accent)',
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  fontSize: 11,
                                  fontWeight: 600,
                                }}
                              >
                                {int}H
                              </span>
                            ))
                          ) : (
                            <span style={{ color: 'var(--muted)', fontSize: 11 }}>Semua / Sesuai Kebutuhan</span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '6px 10px', fontSize: 11, color: 'var(--muted)' }}>
                        {r.support || '-'}
                      </td>
                    </tr>
                  ))}
                  {filteredPreview.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ padding: 24, textAlign: 'center', color: 'var(--muted)' }}>
                        Tidak ada data yang cocok dengan pencarian / filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {totalFilteredCount > 100 && (
              <div style={{ fontSize: 11, color: 'var(--muted)', textAlign: 'right' }}>
                * Menampilkan 100 sampel baris pertama dari total {totalFilteredCount} baris part.
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
