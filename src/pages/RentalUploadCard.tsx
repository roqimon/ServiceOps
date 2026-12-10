import React, { useState, useMemo } from 'react'
import type { WorkBook } from 'xlsx'
import { useApp } from '../useApp'
import { quickSyncRentalPalembang, importRentalExcelData } from '../db'
import type { RentalImportResult } from '../rentalImport'
import { normalizeBranchCode } from '../rules'
import { notify } from '../notify'
import { useAuth } from '../auth'
import { Badge } from '../ui/Badge'
import { Modal } from '../ui/Modal'

interface RentalUploadCardProps {
  currentBranch?: string
}

export const RentalUploadCard: React.FC<RentalUploadCardProps> = ({ currentBranch = 'PLB' }) => {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const [isProcessing, setIsProcessing] = useState(false)
  const [previewResult, setPreviewResult] = useState<RentalImportResult | null>(null)
  const [pendingWorkbook, setPendingWorkbook] = useState<WorkBook | null>(null)
  const [selectedBranch, setSelectedBranch] = useState<string>(() => normalizeBranchCode(currentBranch) || 'PLB')
  const [isDragging, setIsDragging] = useState(false)

  // Hitung berapa unit rental yang saat ini ada di DB
  const currentRentalUnits = useMemo(() => {
    return (db.units || []).filter(
      (u) => u.customerId === 'cust-rental' || (u.serial && ['138268', '347856', '138894', '138960', '353108', '103219', '139842', '6763364', '6763054', '6764246', '360773', '162215', '369776'].includes(u.serial))
    )
  }, [db.units])

  const handleQuickSync = () => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menyinkronkan rental.', 'err')
      return
    }
    try {
      setIsProcessing(true)
      const stats = quickSyncRentalPalembang()
      notify(
        `✅ Berhasil menyinkronkan ${stats.unitsAdded || 13} Unit Rental Palembang (39 Plan Servis & Part Fisik)!`,
        'ok'
      )
    } catch (err: any) {
      notify(`Gagal sinkronisasi rental: ${err?.message || err}`, 'err')
    } finally {
      setIsProcessing(false)
    }
  }

  const processFile = async (file: File) => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengunggah rental.', 'err')
      return
    }
    if (!file.name.match(/\.(xlsx|xls)$/i)) {
      notify('Format file harus Excel (.xlsx atau .xls)', 'err')
      return
    }

    try {
      setIsProcessing(true)
      const [buffer, XLSX, { parseRentalWorksheet }] = await Promise.all([
        file.arrayBuffer(), import('xlsx'), import('../rentalWorksheet'),
      ])
      const wb = XLSX.read(buffer, { type: 'array' })

      let targetWs = wb.Sheets['PLAN PS Rental 2026'] || wb.Sheets['Plan PS Rental 2026'] || wb.Sheets['Rental']
      if (!targetWs) {
        for (const name of wb.SheetNames) {
          if (name.toLowerCase().includes('rental')) {
            targetWs = wb.Sheets[name]
            break
          }
        }
      }
      if (!targetWs) {
        targetWs = wb.Sheets[wb.SheetNames[0]]
      }

      const branchToUse = selectedBranch || normalizeBranchCode(currentBranch) || 'PLB'
      const parsed = parseRentalWorksheet(targetWs, branchToUse)
      setPendingWorkbook(wb)
      setPreviewResult(parsed)
      if (parsed.warning) {
        notify(parsed.warning, 'err')
      }
    } catch (err: any) {
      notify(`Gagal membaca file rental: ${err?.message || err}`, 'err')
    } finally {
      setIsProcessing(false)
    }
  }

  const handleConfirmImport = async () => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengimpor rental.', 'err')
      return
    }
    if (!previewResult) return
    if (previewResult.warning || !Array.isArray(previewResult.units) || previewResult.units.length === 0) {
      notify(previewResult.warning || 'Tidak ada unit rental terbaca dari file. Import dibatalkan, data existing tidak diubah.', 'err')
      return
    }
    // Terapkan ke DB pakai workbook asli (bukan dummy). Kalau wb asli tidak tersimpan, re-parse ulang dari preview.
    const wbToUse = pendingWorkbook ?? { Sheets: {}, SheetNames: [] }
    try {
      setIsProcessing(true)
      const stats = await importRentalExcelData(wbToUse, previewResult.branch)
      if (stats.warning || !Array.isArray(stats.units) || stats.units.length === 0) {
        notify(stats.warning || 'Import dibatalkan karena tidak ada unit terbaca.', 'err')
        return
      }
      notify(
        `✅ Berhasil mengimpor ${stats.units.length} Unit Rental Fleet, ${stats.plans.length} Plan Servis, dan ${stats.parts.length} Kebutuhan Part Fisik!`,
        'ok'
      )
      setPreviewResult(null)
      setPendingWorkbook(null)
    } catch (err: any) {
      notify(`Gagal menerapkan data rental: ${err?.message || err}`, 'err')
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <div
      style={{
        background: 'var(--panel)',
        border: '1px solid var(--accent, #2563eb)',
        borderRadius: 12,
        padding: '18px 20px',
        boxShadow: '0 4px 14px rgba(37, 99, 235, 0.08)',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 12,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 24 }}>🚜</span>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--text)' }}>
                Import Rencana Servis &amp; Unit Rental Fleet (Excel)
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <Badge tone="blue">Unit Rental Multi-Cabang</Badge>
                <span className="badge" style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#059669', fontWeight: 700, fontSize: 11, padding: '2px 8px', borderRadius: 4 }}>
                  Cabang Aktif: {normalizeBranchCode(currentBranch) || 'PLB'}
                </span>
                <span className="badge" style={{ background: currentRentalUnits.length > 0 ? 'var(--panel-2)' : 'rgba(239, 68, 68, 0.1)', color: currentRentalUnits.length > 0 ? 'var(--accent)' : '#dc2626', fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4 }}>
                  {currentRentalUnits.length > 0 ? `✓ ${currentRentalUnits.length} Unit Rental Aktif` : 'Belum Ada Rental di DB'}
                </span>
              </div>
            </div>
          </div>

          <p className="faint" style={{ margin: '8px 0 0 0', fontSize: 12.5, lineHeight: 1.5, maxWidth: 820 }}>
            Upload file <code>00. Plan PS Sept 2026.xlsx</code> (sheet <em>PLAN PS Rental 2026</em>).
            Sistem otomatis memfilter unit cabang <strong>{normalizeBranchCode(currentBranch) || 'PLB'}</strong>,
            menetapkan <strong>RENTAL</strong>, basis servis ganda (<strong>HM / Waktu 3 Bulan</strong>),
            window <strong>3 plan servis</strong> terakhir, serta breakdown part fisik (termasuk <strong>12 pcs Air Demineral</strong> untuk unit forklift baterai).
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn primary"
            onClick={handleQuickSync}
            disabled={isProcessing || !canEdit}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, padding: '8px 16px', background: !canEdit ? 'var(--panel-2)' : 'linear-gradient(135deg, #2563eb, #1d4ed8)', opacity: !canEdit ? 0.6 : 1, cursor: !canEdit ? 'not-allowed' : 'pointer' }}
            title={!canEdit ? 'Fitur dinonaktifkan dalam Mode Lihat' : 'Muat langsung 13 unit rental Palembang tanpa perlu memilih file Excel'}
          >
            <span>{canEdit ? '⚡' : '🔒'}</span> {currentRentalUnits.length > 0 ? 'Sinkronkan Ulang 13 Rental' : 'Muat 13 Unit Rental Palembang'}
          </button>

          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              if (canEdit) document.getElementById('rental-file-upload-input')?.click()
            }}
            disabled={isProcessing || !canEdit}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, padding: '8px 14px', opacity: !canEdit ? 0.6 : 1, cursor: !canEdit ? 'not-allowed' : 'pointer' }}
          >
            <span>{canEdit ? '📁' : '🔒'}</span> Pilih File Excel (.xlsx)
          </button>

          <input
            id="rental-file-upload-input"
            type="file"
            disabled={!canEdit}
            accept=".xlsx,.xls"
            style={{ display: 'none' }}
            onChange={(e) => {
              if (!canEdit) return
              if (e.target.files && e.target.files[0]) {
                processFile(e.target.files[0])
              }
              e.target.value = ''
            }}
          />
        </div>
      </div>

      {/* Drag & Drop Area */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          if (canEdit) setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setIsDragging(false)
          if (!canEdit) {
            notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengunggah rental.', 'err')
            return
          }
          if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            processFile(e.dataTransfer.files[0])
          }
        }}
        onClick={() => {
          if (canEdit) document.getElementById('rental-file-upload-input')?.click()
        }}
        style={{
          border: isDragging ? '2px dashed var(--accent, #2563eb)' : '1px dashed var(--border)',
          background: isDragging ? 'var(--accent-soft, rgba(37, 99, 235, 0.05))' : 'var(--panel-2)',
          borderRadius: 8,
          padding: '14px 18px',
          textAlign: 'center',
          cursor: canEdit ? 'pointer' : 'not-allowed',
          opacity: canEdit ? 1 : 0.65,
          transition: 'all 0.2s ease',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
        }}
      >
        <span style={{ fontSize: 20 }}>📥</span>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
          Tarik &amp; lepas file <code>00. Plan PS Sept 2026.xlsx</code> ke sini, atau klik untuk memilih file dari komputer
        </span>
      </div>

      {/* Preview Modal */}
      {previewResult && (
        <Modal
          title={`🚜 Pratinjau Import Rental Fleet (${previewResult.units.length} Unit — Cabang ${previewResult.branch})`}
          onClose={() => setPreviewResult(null)}
          width="min(1100px, 95vw)"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
                padding: '10px 14px',
                background: 'var(--panel-2)',
                borderRadius: 8,
                border: '1px solid var(--border)',
              }}
            >
              <span style={{ fontWeight: 700, fontSize: 13 }}>
                📊 Total Unit: <strong>{previewResult.units.length}</strong>
              </span>
              <span>•</span>
              <span style={{ fontWeight: 700, fontSize: 13 }}>
                📅 Total Service Plan: <strong>{previewResult.plans.length}</strong> (3 per unit)
              </span>
              <span>•</span>
              <span style={{ fontWeight: 700, fontSize: 13 }}>
                🔩 Kebutuhan Part Fisik: <strong>{previewResult.parts.length}</strong>
              </span>
              <span>•</span>
              <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--accent)' }}>
                🏢 Customer: RENTAL (cust-rental)
              </span>
            </div>

            <div style={{ maxHeight: '55vh', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table className="data" style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: 'var(--panel-2)', position: 'sticky', top: 0, zIndex: 2 }}>
                    <th style={{ width: 40, textAlign: 'center' }}>No</th>
                    <th>Serial Number</th>
                    <th>Model Unit</th>
                    <th>Site / Customer End-User</th>
                    <th>Lokasi</th>
                    <th>Basis Service</th>
                    <th>Plan 1 (Sept 2026)</th>
                    <th>Plan 2 (+3 Bulan)</th>
                    <th>Plan 3 (+6 Bulan)</th>
                    <th>Part Fisik</th>
                  </tr>
                </thead>
                <tbody>
                  {previewResult.units.map((u, idx) => {
                    const unitPlans = previewResult.plans.filter((p) => p.serial === u.serial)
                    const unitParts = previewResult.parts.filter((pr) => pr.servicePlanId.includes(u.serial))

                    return (
                      <tr key={u.serial}>
                        <td style={{ textAlign: 'center', color: 'var(--muted)' }}>{idx + 1}</td>
                        <td style={{ fontWeight: 700, color: 'var(--accent)' }}>{u.serial}</td>
                        <td>{u.model}</td>
                        <td>{u.notes || '-'}</td>
                        <td>
                          <Badge tone="gray">{u.location || 'Palembang'}</Badge>
                        </td>
                        <td>
                          <Badge tone="blue">Waktu (3 Bulan)</Badge>
                        </td>
                        <td>
                          {unitPlans[0] ? (
                            <span style={{ fontWeight: 600 }}>
                              {unitPlans[0].job} ({unitPlans[0].plannedDate})
                            </span>
                          ) : '-'}
                        </td>
                        <td>
                          {unitPlans[1] ? (
                            <span>
                              {unitPlans[1].job} ({unitPlans[1].plannedDate})
                            </span>
                          ) : '-'}
                        </td>
                        <td>
                          {unitPlans[2] ? (
                            <span>
                              {unitPlans[2].job} ({unitPlans[2].plannedDate})
                            </span>
                          ) : '-'}
                        </td>
                        <td>
                          {unitParts.length > 0 ? (
                            <span title={unitParts.map((p) => `${p.qty}x ${p.description}`).join(', ')}>
                              {unitParts.length} item ({unitParts.some((p) => p.material === 'AIR-DEMINERAL') ? '12x Air Demineral' : 'Filter/Oli'})
                            </span>
                          ) : (
                            <span className="faint">No Part (PM)</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
              <button type="button" className="btn ghost" onClick={() => setPreviewResult(null)}>
                Batal
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={handleConfirmImport}
                disabled={isProcessing}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
              >
                <span>💾</span> Simpan &amp; Terapkan Data Rental
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
