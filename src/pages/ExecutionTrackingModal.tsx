import { useState, useMemo, useRef } from 'react'
import type {
  ServicePlan,
  ServiceExecution,
  DelayRecord,
  PlanAttachment,
  ExecutionStage,
  DelayCategory,
  AttachmentCategory,
} from '../types'
import {
  getExecutionForPlan,
  saveExecution,
  batchAssignMechanicToArea,
  newId,
  nowISO,
} from '../db'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { Modal } from '../ui/Modal'
import { Badge } from '../ui/Badge'
import { DatePicker } from '../ui/DatePicker'
import { getAreaZoneOfPlan, getNearbyPlans, cleanModel } from '../rules'
import { customerName, mechanicNames, isMechanic } from '../selectors'
import { todayISO, fmt } from '../dates'
import { notify, copyText } from '../export'

const STAGE_CONFIG: Array<{ key: ExecutionStage; label: string; icon: string; desc: string; tone: string }> = [
  { key: 'persiapan', label: '1. Persiapan', icon: '🚀', desc: 'Tooling, Part & Safety PPE Siap', tone: 'blue' },
  { key: 'perjalanan', label: '2. Perjalanan (OTW)', icon: '🚗', desc: 'Mobilisasi Menuju Lokasi Site', tone: 'amber' },
  { key: 'pengerjaan', label: '3. Pengerjaan', icon: '🔧', desc: 'Eksekusi Servis di Unit', tone: 'blue' },
  { key: 'testing-qc', label: '4. Testing & QC', icon: '🧪', desc: 'Uji Fungsi & Kelaikan Operasi', tone: 'teal' },
  { key: 'selesai', label: '5. Selesai', icon: '🏁', desc: 'Serah Terima Unit Selesai', tone: 'green' },
]

const DELAY_CATEGORIES: Array<{ key: DelayCategory; label: string; icon: string }> = [
  { key: 'part-pending', label: 'Menunggu Sparepart', icon: '📦' },
  { key: 'weather', label: 'Cuaca Ekstrim / Hujan', icon: '🌧️' },
  { key: 'site-access', label: 'Akses Site / Lokasi Terisolir', icon: '🚧' },
  { key: 'breakdown', label: 'Breakdown / Kerusakan Tambahan', icon: '💥' },
  { key: 'permit', label: 'Izin Kerja / Administrasi Customer', icon: '📋' },
  { key: 'other', label: 'Lainnya / Force Majeure', icon: '⚠️' },
]

interface Props {
  plan: ServicePlan
  onClose: () => void
}

export function ExecutionTrackingModal({ plan, onClose }: Props) {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const today = todayISO()

  const unit = db.units.find((u) => u.id === plan.unitId)
  const cust = customerName(db, unit?.customerId || '') || plan.customerName || 'Customer Umum'
  const planZone = getAreaZoneOfPlan(db, plan)
  const nearbyPlans = useMemo(() => getNearbyPlans(db, plan), [db, plan])

  // Cari execution yang sudah ada atau buat template baru
  const existingExec = useMemo(() => getExecutionForPlan(plan.id), [plan.id, db.serviceExecutions])

  // Inisialisasi state dari DB atau data default
  const [stage, setStage] = useState<ExecutionStage>(existingExec?.stage || (plan.status === 'done' ? 'selesai' : plan.status === 'in-progress' ? 'pengerjaan' : 'persiapan'))
  const [actualStartDate, setActualStartDate] = useState<string>(existingExec?.actualStartDate || plan.plannedDate || today)
  const [actualEndDate, setActualEndDate] = useState<string>(existingExec?.actualEndDate || '')
  const [estimatedHours, setEstimatedHours] = useState<string>(existingExec?.estimatedDurationHours?.toString() || '8')
  const [actualHours, setActualHours] = useState<string>(existingExec?.actualDurationHours?.toString() || '')
  const [notes, setNotes] = useState<string>(existingExec?.notes || '')

  // Delays State
  const [delays, setDelays] = useState<DelayRecord[]>(existingExec?.delays || [])
  const [newDelayCat, setNewDelayCat] = useState<DelayCategory>('weather')
  const [newDelayReason, setNewDelayReason] = useState('')
  const [newDelayEstDays, setNewDelayEstDays] = useState('1')
  const [showAddDelay, setShowAddDelay] = useState(false)

  // Attachments State
  const [attachments, setAttachments] = useState<PlanAttachment[]>(existingExec?.attachments || [])
  const [attCategory, setAttCategory] = useState<AttachmentCategory>('in-progress')
  const [previewImage, setPreviewImage] = useState<string | null>(null)
  const [previewName, setPreviewName] = useState<string>('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Active Tab: progress, route, delays, attachments
  type TabKey = 'progress' | 'route' | 'delays' | 'attachments'
  const [tab, setTab] = useState<TabKey>('progress')

  // --- Handlers: Delays ---
  const handleAddDelay = () => {
    if (!newDelayReason.trim()) return
    const delayItem: DelayRecord = {
      id: newId(),
      category: newDelayCat,
      reason: newDelayReason.trim(),
      startDate: today,
      estimatedDelayDays: Number(newDelayEstDays) || 1,
      notes: 'Dilaporkan langsung dari operasional lapangan',
    }
    setDelays((prev) => [delayItem, ...prev])
    setNewDelayReason('')
    setNewDelayEstDays('1')
    setShowAddDelay(false)
    notify('Catatan delay berhasil ditambahkan!')
  }

  const handleResolveDelay = (delayId: string) => {
    setDelays((prev) =>
      prev.map((d) => (d.id === delayId ? { ...d, resolvedDate: today } : d))
    )
    notify('Status kendala ditandai selesai/teratasi')
  }

  const handleRemoveDelay = (delayId: string) => {
    setDelays((prev) => prev.filter((d) => d.id !== delayId))
  }

function compressImage(dataUrl: string, maxWidth = 1280, maxHeight = 1280, quality = 0.8): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      let { width, height } = img
      if (width > maxWidth || height > maxHeight) {
        if (width / height > maxWidth / maxHeight) {
          height = Math.round((height * maxWidth) / width)
          width = maxWidth
        } else {
          width = Math.round((width * maxHeight) / height)
          height = maxHeight
        }
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(dataUrl)
        return
      }
      ctx.drawImage(img, 0, 0, width, height)
      resolve(canvas.toDataURL('image/jpeg', quality))
    }
    img.onerror = () => resolve(dataUrl)
    img.src = dataUrl
  })
}

  // --- Handlers: File Attachments ---
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    Array.from(files).forEach((file) => {
      const reader = new FileReader()
      reader.onload = async (event) => {
        const rawData = event.target?.result as string
        const isImg = file.type.startsWith('image/')
        const fileData = isImg ? await compressImage(rawData) : rawData
        const newAtt: PlanAttachment = {
          id: newId(),
          name: file.name,
          category: attCategory,
          type: isImg ? 'image' : 'document',
          fileData,
          uploadedAt: nowISO(),
        }
        setAttachments((prev) => [newAtt, ...prev])
      }
      reader.readAsDataURL(file)
    })

    if (fileInputRef.current) fileInputRef.current.value = ''
    notify('Foto / Berita Acara berhasil dilampirkan!')
  }

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id))
  }

  const downloadAttachment = (att: PlanAttachment) => {
    try {
      const rawData = att.fileData || att.url
      if (rawData) {
        if (rawData.startsWith('data:')) {
          const parts = rawData.split(';base64,')
          const contentType = parts[0].replace('data:', '') || 'application/octet-stream'
          const base64Data = parts[1] || ''
          const byteCharacters = atob(base64Data)
          const byteNumbers = new Uint8Array(byteCharacters.length)
          for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i)
          }
          const blob = new Blob([byteNumbers], { type: contentType })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = att.name || `lampiran_${att.id}`
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
          setTimeout(() => URL.revokeObjectURL(url), 1000)
        } else {
          const a = document.createElement('a')
          a.href = rawData
          a.download = att.name || `lampiran_${att.id}`
          a.target = '_blank'
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
        }
      } else {
        // Fallback placeholder download for seeded attachments without raw data
        const isImage = att.type === 'image' || (att.fileType && att.fileType.startsWith('image/')) || (att.name && /\.(jpe?g|png|webp|gif)$/i.test(att.name))
        if (isImage) {
          const canvas = document.createElement('canvas')
          canvas.width = 800
          canvas.height = 600
          const ctx = canvas.getContext('2d')
          if (ctx) {
            ctx.fillStyle = '#1e293b'
            ctx.fillRect(0, 0, 800, 600)
            ctx.fillStyle = '#38bdf8'
            ctx.font = 'bold 28px sans-serif'
            ctx.textAlign = 'center'
            ctx.fillText(att.name || 'Dokumentasi Servis', 400, 280)
            ctx.fillStyle = '#94a3b8'
            ctx.font = '18px sans-serif'
            ctx.fillText(`Kategori: ${att.category.toUpperCase()} • ServiceOps`, 400, 330)
          }
          const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
          const a = document.createElement('a')
          a.href = dataUrl
          a.download = att.name || `lampiran_${att.id}.jpg`
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
        } else {
          const content = `=== DOKUMEN SERVICE OPS ===\nFile: ${att.name}\nKategori: ${att.category}\nDiunggah: ${att.uploadedAt || nowISO()}\nStatus: Terverifikasi di sistem ServiceOps.`
          const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = att.name || `lampiran_${att.id}.txt`
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
          setTimeout(() => URL.revokeObjectURL(url), 1000)
        }
      }
      notify(`Mengunduh ${att.name || 'file'}...`)
    } catch (err) {
      console.error('Download error:', err)
      notify('Gagal mengunduh file', 'err')
    }
  }

  // --- Save Handler ---
  const handleSave = () => {
    if (!canEdit) {
      notify('Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menyimpan progres.', 'err')
      return
    }
    const execRecord: ServiceExecution = {
      id: existingExec?.id || newId(),
      servicePlanId: plan.id,
      stage,
      actualStartDate,
      actualEndDate: stage === 'selesai' ? actualEndDate || today : actualEndDate,
      estimatedDurationHours: Number(estimatedHours) || undefined,
      actualDurationHours: Number(actualHours) || undefined,
      delays,
      attachments,
      notes: notes.trim(),
      updatedAt: nowISO(),
    }

    saveExecution(execRecord)
    notify('Data pelacakan progres & rute berhasil disimpan!')
    onClose()
  }

  // Quick WhatsApp Formatted Report
  const handleShareReport = () => {
    const mecs = mechanicNames(db, plan.mechanicIds) || 'Belum Ditugaskan'
    const activeDelays = delays.filter((d) => !d.resolvedDate)

    const text = `🚜 *LAPORAN SERVIS & RUTE LAPANGAN*
━━━━━━━━━━━━━━━━━━━━
📌 *Unit*: ${cleanModel(unit?.model || plan.unitModel) || 'Unit'} (${unit?.serial || plan.serial || 'SN -'})
🏢 *Customer*: ${cust}
📍 *Zona & Rute*: ${planZone}
🗺️ *Lokasi Site*: ${unit?.location || plan.location || '-'}
👨‍🔧 *Mekanik*: ${mecs}
📅 *Jadwal*: ${fmt(plan.plannedDate)} | *Job*: ${plan.job}
🚀 *Tahapan*: ${STAGE_CONFIG.find((s) => s.key === stage)?.label.toUpperCase() || stage}

⏱️ *Waktu Pengerjaan*:
• Mulai: ${actualStartDate || '-'}
• Selesai: ${actualEndDate || '-'}
• Durasi: ${actualHours || estimatedHours || 8} Jam Kerja

⚠️ *Kendala & Delay Lapangan*:
${activeDelays.length === 0 ? '✅ Tidak ada kendala operasional.' : activeDelays.map((d, i) => `${i + 1}. [${d.category}] ${d.reason} (Est: ${d.estimatedDelayDays || 1} hr)`).join('\n')}

📝 *Catatan Teknisi*:
${notes || 'Pengerjaan sesuai prosedur standar servis.'}
━━━━━━━━━━━━━━━━━━━━
_Sistem Monitoring Rute & Servis Mandor_`

    copyText(text, '📋 Laporan progres siap kirim berhasil disalin ke clipboard!')
  }

  return (
    <Modal
      title={`Pelacakan Progres: ${plan.job} — ${cleanModel(unit?.model || plan.unitModel)} (${unit?.serial || plan.serial || 'SN'})`}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="btn ghost"
            onClick={handleShareReport}
            title="Salin laporan progres ke clipboard untuk dikirim ke WhatsApp"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <span>📱</span> Salin Laporan WhatsApp
          </button>
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>
            {canEdit ? 'Batal' : 'Tutup'}
          </button>
          {canEdit ? (
            <button type="button" className="btn primary" onClick={handleSave}>
              💾 Simpan Progres
            </button>
          ) : (
            <span style={{ fontSize: 12, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              🔒 Mode Lihat
            </span>
          )}
        </>
      }
    >
      {/* HEADER UNIT & ZONA SUMMARY */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '10px',
          padding: '12px 14px',
          background: 'var(--panel-2)',
          borderRadius: '10px',
          border: '1px solid var(--border)',
          marginBottom: '14px',
        }}
      >
        <div>
          <span style={{ fontSize: '11px', color: 'var(--muted)', display: 'block' }}>Customer & Unit</span>
          <strong style={{ fontSize: '13px' }}>{cust}</strong>
          <span style={{ fontSize: '12px', color: 'var(--text)', display: 'block' }}>
            {cleanModel(unit?.model || plan.unitModel)} (SN: {unit?.serial || plan.serial || '—'})
          </span>
        </div>
        <div>
          <span style={{ fontSize: '11px', color: 'var(--muted)', display: 'block' }}>Zona & Rute Operasi</span>
          <span style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--accent)' }}>📍 {planZone}</span>
          <span style={{ fontSize: '11.5px', color: 'var(--muted)', display: 'block' }}>
            {unit?.location || plan.location || 'Lokasi Belum Diisi'}
          </span>
        </div>
        <div>
          <span style={{ fontSize: '11px', color: 'var(--muted)', display: 'block' }}>Mekanik & Jadwal</span>
          <strong style={{ fontSize: '12.5px' }}>👨‍🔧 {mechanicNames(db, plan.mechanicIds) || 'Belum Di-assign'}</strong>
          <span style={{ fontSize: '11.5px', color: 'var(--muted)', display: 'block' }}>
            📅 {fmt(plan.plannedDate)} ({plan.job})
          </span>
        </div>
      </div>

      {/* MODAL NAVIGATION TABS */}
      <div
        style={{
          display: 'flex',
          gap: '6px',
          borderBottom: '1px solid var(--border)',
          marginBottom: '14px',
          overflowX: 'auto',
        }}
      >
        {[
          { key: 'progress', label: '🚀 Tahapan & Progres', icon: '' },
          { key: 'route', label: `📍 Rute & Unit Sekitar (${nearbyPlans.length})`, icon: '' },
          { key: 'delays', label: `⚠️ Kendala & Delay (${delays.length})`, icon: '' },
          { key: 'attachments', label: `📷 Foto & Dokumen (${attachments.length})`, icon: '' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as TabKey)}
            style={{
              padding: '8px 14px',
              fontSize: '12.5px',
              fontWeight: tab === t.key ? 800 : 600,
              background: tab === t.key ? 'var(--panel)' : 'transparent',
              color: tab === t.key ? 'var(--accent)' : 'var(--muted)',
              borderBottom: tab === t.key ? '2px solid var(--accent)' : '2px solid transparent',
              borderTop: 'none',
              borderLeft: 'none',
              borderRight: 'none',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* =========================================================================
          TAB 1: TAHAPAN & PROGRES PENGERJAAN
          ========================================================================= */}
      {tab === 'progress' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* 5-Stage Stepper Component */}
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--muted)', marginBottom: '8px' }}>
              Tahapan Eksekusi Servis (Pilih Tahapan Saat Ini):
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: '8px',
              }}
            >
              {STAGE_CONFIG.map((s, idx) => {
                const isCurrent = stage === s.key
                const stageIdx = STAGE_CONFIG.findIndex((x) => x.key === stage)
                const isPassed = idx < stageIdx

                return (
                  <div
                    key={s.key}
                    onClick={() => setStage(s.key)}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      border: isCurrent
                        ? '2px solid var(--accent)'
                        : isPassed
                        ? '1px solid var(--good)'
                        : '1px solid var(--border)',
                      background: isCurrent
                        ? 'var(--accent-soft)'
                        : isPassed
                        ? 'rgba(34, 197, 94, 0.08)'
                        : 'var(--panel)',
                      transition: 'all 0.15s ease',
                      position: 'relative',
                    }}
                  >
                    <div style={{ fontSize: '18px', marginBottom: '4px' }}>{s.icon}</div>
                    <div style={{ fontSize: '12.5px', fontWeight: 800, color: isCurrent ? 'var(--accent)' : 'var(--text)' }}>
                      {s.label}
                    </div>
                    <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: '2px', lineHeight: 1.2 }}>
                      {s.desc}
                    </div>
                    {isCurrent && (
                      <span
                        style={{
                          position: 'absolute',
                          top: '6px',
                          right: '6px',
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          background: 'var(--accent)',
                        }}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Form Realisasi Tanggal & Durasi Kerja */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '12px',
              padding: '14px',
              background: 'var(--panel)',
              border: '1px solid var(--border)',
              borderRadius: '10px',
            }}
          >
            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                Tanggal Mulai Pengerjaan
              </label>
              <DatePicker
                value={actualStartDate}
                onChange={setActualStartDate}
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                Tanggal Selesai / Serah Terima
              </label>
              <DatePicker
                value={actualEndDate}
                onChange={setActualEndDate}
                placeholder="Diisi saat selesai (dd/mm/yyyy)"
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                Estimasi Durasi (Jam)
              </label>
              <input
                type="number"
                className="input"
                value={estimatedHours}
                onChange={(e) => setEstimatedHours(e.target.value)}
                placeholder="cth: 8"
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                Durasi Realisasi Kerja (Jam)
              </label>
              <input
                type="number"
                className="input"
                value={actualHours}
                onChange={(e) => setActualHours(e.target.value)}
                placeholder="cth: 7.5"
              />
            </div>
          </div>

          {/* Catatan Lapangan / Log Teknisi */}
          <div>
            <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
              Catatan Pengerjaan & Temuan Lapangan
            </label>
            <textarea
              className="input"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Tuliskan catatan teknis hasil pengecekan, kondisi oli, filter, tekanan hidrolik, atau rekomendasi perbaikan berikutnya..."
              style={{ width: '100%', resize: 'vertical' }}
            />
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 2: CLUSTER RUTE & UNIT SEKITAR (SMART ROUTE DISPATCH)
          ========================================================================= */}
      {tab === 'route' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              padding: '12px 16px',
              background: 'var(--accent-soft)',
              border: '1px solid var(--accent-border)',
              borderRadius: '10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <div>
              <span style={{ fontWeight: 800, fontSize: '14px', color: 'var(--text)' }}>
                📍 Rute Efisiensi Wilayah: {planZone}
              </span>
              <p style={{ fontSize: '12px', color: 'var(--muted)', margin: '2px 0 0 0' }}>
                Unit-unit di bawah ini berada dalam rute/arah yang sama dengan jadwal berdekatan. Menugaskan 1 mekanik untuk rute ini dapat menghemat waktu perjalanan & mobilisasi.
              </p>
            </div>

            {nearbyPlans.length > 0 && (
              <button
                type="button"
                className="btn primary small"
                onClick={() => {
                  const firstMec = db.mechanics.find((m) => m.active && isMechanic(m))?.id
                  const rawMecs = plan.mechanicIds && plan.mechanicIds.length > 0 ? plan.mechanicIds : (firstMec ? [firstMec] : [])
                  const mecs = rawMecs.filter((id) => {
                    const m = db.mechanics.find((x) => x.id === id)
                    return m && isMechanic(m)
                  })
                  if (mecs.length > 0) {
                    batchAssignMechanicToArea(planZone, mecs, plan.plannedDate)
                  }
                }}
                style={{ fontWeight: 700 }}
              >
                🚗 1-Click Tugaskan Mekanik ke Rute Ini
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {nearbyPlans.length === 0 ? (
              <div className="empty" style={{ padding: '24px' }}>
                Tidak ada unit lain di area <strong>{planZone}</strong> yang memiliki jadwal dalam rentang ±14 hari.
              </div>
            ) : (
              nearbyPlans.map((np) => {
                const nUnit = db.units.find((u) => u.id === np.unitId)
                const nCust = customerName(db, nUnit?.customerId || '') || np.customerName || 'Customer Umum'
                const nMechs = mechanicNames(db, np.mechanicIds) || 'Belum Di-assign'

                return (
                  <div
                    key={np.id}
                    style={{
                      padding: '12px 14px',
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      borderRadius: '10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <Badge tone="blue">{np.job}</Badge>
                        <strong style={{ fontSize: '13px' }}>
                          {cleanModel(nUnit?.model || np.unitModel)} (SN: {nUnit?.serial || np.serial || '—'})
                        </strong>
                        <Badge tone={np.partStatus === 'ready' ? 'green' : 'amber'}>
                          {np.partStatus || 'Part Pending'}
                        </Badge>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text)' }}>
                        🏢 {nCust} · 📍 {nUnit?.location || np.location || 'Lokasi Site'}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
                        📅 Jadwal: <strong>{fmt(np.plannedDate)}</strong> · 👨‍🔧 Mekanik: {nMechs}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => {
                          const validMecs = (plan.mechanicIds || []).filter((id) => {
                            const m = db.mechanics.find((x) => x.id === id)
                            return m && isMechanic(m)
                          })
                          if (validMecs.length > 0) {
                            batchAssignMechanicToArea(planZone, validMecs, np.plannedDate)
                          }
                        }}
                      >
                        Seleraskan Mekanik
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 3: KENDALA & LOG DELAY
          ========================================================================= */}
      {tab === 'delays' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12.5px', color: 'var(--muted)' }}>
              Catat setiap hambatan yang memperlambat pekerjaan untuk analisis bottleneck operasional.
            </span>
            <button
              type="button"
              className="btn small primary"
              onClick={() => setShowAddDelay(!showAddDelay)}
            >
              {showAddDelay ? '✕ Tutup Form' : '＋ Catat Kendala / Delay'}
            </button>
          </div>

          {showAddDelay && (
            <div
              style={{
                padding: '14px',
                background: 'var(--panel)',
                border: '1px solid var(--accent-border)',
                borderRadius: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--accent)' }}>
                Form Laporan Kendala Lapangan:
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '11.5px', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
                    Kategori Kendala
                  </label>
                  <select
                    className="select"
                    value={newDelayCat}
                    onChange={(e) => setNewDelayCat(e.target.value as DelayCategory)}
                  >
                    {DELAY_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.icon} {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: '11.5px', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
                    Estimasi Tertunda (Hari)
                  </label>
                  <input
                    type="number"
                    className="input"
                    value={newDelayEstDays}
                    onChange={(e) => setNewDelayEstDays(e.target.value)}
                    min="1"
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: '11.5px', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
                  Alasan Rinci & Kronologi Kendala
                </label>
                <input
                  type="text"
                  className="input"
                  value={newDelayReason}
                  onChange={(e) => setNewDelayReason(e.target.value)}
                  placeholder="mis. Hujan lebat akses jalan tambang amblas, menunggu part filter tiba dari gudang cabang..."
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <button type="button" className="btn small ghost" onClick={() => setShowAddDelay(false)}>
                  Batal
                </button>
                <button type="button" className="btn small primary" onClick={handleAddDelay}>
                  Tambahkan ke Log Delay
                </button>
              </div>
            </div>
          )}

          {/* List Log Delays */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {delays.length === 0 ? (
              <div className="empty" style={{ padding: '24px' }}>
                ✅ Belum ada catatan kendala. Pengerjaan berjalan lancar.
              </div>
            ) : (
              delays.map((d) => {
                const catObj = DELAY_CATEGORIES.find((c) => c.key === d.category)
                const isResolved = !!d.resolvedDate

                return (
                  <div
                    key={d.id}
                    style={{
                      padding: '12px 14px',
                      background: isResolved ? 'var(--panel-2)' : 'rgba(239, 68, 68, 0.06)',
                      border: isResolved ? '1px solid var(--border)' : '1px solid rgba(239, 68, 68, 0.3)',
                      borderRadius: '10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '3px' }}>
                        <span>{catObj?.icon || '⚠️'}</span>
                        <strong style={{ fontSize: '13px' }}>{catObj?.label || d.category}</strong>
                        <Badge tone={isResolved ? 'green' : 'red'}>
                          {isResolved ? '✓ Teratasi' : `Tertunda ~${d.estimatedDelayDays || 1} Hari`}
                        </Badge>
                      </div>
                      <div style={{ fontSize: '12.5px', color: 'var(--text)' }}>
                        {d.reason}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '3px' }}>
                        📅 Dilaporkan: {fmt(d.startDate)} {isResolved && `· Selesai: ${fmt(d.resolvedDate!)}`}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '6px' }}>
                      {!isResolved && (
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => handleResolveDelay(d.id)}
                          title="Tandai kendala ini sudah terselesaikan"
                        >
                          ✓ Tandai Teratasi
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn danger"
                        onClick={() => handleRemoveDelay(d.id)}
                        title="Hapus log delay ini"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 4: FOTO & DOKUMEN BERITA ACARA
          ========================================================================= */}
      {tab === 'attachments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              padding: '12px 14px',
              background: 'var(--panel)',
              border: '1px solid var(--border)',
              borderRadius: '10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <select
                className="select"
                value={attCategory}
                onChange={(e) => setAttCategory(e.target.value as AttachmentCategory)}
                style={{ width: 'auto', fontSize: '12px' }}
              >
                <option value="before">📷 Foto Sebelum (Before)</option>
                <option value="in-progress">📷 Foto Pengerjaan (In-Progress)</option>
                <option value="after">📷 Foto Selesai (After)</option>
                <option value="document">📄 Berita Acara / Work Order / Form</option>
              </select>
            </div>

            <div>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept="image/*,.pdf,.doc,.docx"
                multiple
                style={{ display: 'none' }}
              />
              <button
                type="button"
                className="btn small primary"
                onClick={() => fileInputRef.current?.click()}
              >
                📁 Pilih & Upload File / Foto
              </button>
            </div>
          </div>

          {/* Grid Lampiran Foto & Dokumen */}
          {attachments.length === 0 ? (
            <div className="empty" style={{ padding: '32px' }}>
              Belum ada foto kondisi unit atau dokumen Berita Acara yang dilampirkan.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                gap: '12px',
              }}
            >
              {attachments.map((att) => {
                const isImg = att.type === 'image' || (att.fileType && att.fileType.startsWith('image/')) || (att.name && /\.(jpe?g|png|webp|gif)$/i.test(att.name))
                const imgSource = att.fileData || att.url

                return (
                  <div
                    key={att.id}
                    style={{
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      borderRadius: '8px',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      boxShadow: 'var(--shadow-xs)',
                    }}
                  >
                    {isImg && imgSource ? (
                      <div
                        style={{
                          height: '110px',
                          background: '#000',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          overflow: 'hidden',
                          position: 'relative',
                        }}
                        onClick={() => {
                          setPreviewImage(imgSource)
                          setPreviewName(att.name)
                        }}
                        title="Klik untuk perbesar foto"
                      >
                        <img
                          src={imgSource}
                          alt={att.name}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                        <div
                          style={{
                            position: 'absolute',
                            bottom: '4px',
                            right: '6px',
                            background: 'rgba(0,0,0,0.65)',
                            color: '#fff',
                            fontSize: '10px',
                            padding: '1px 6px',
                            borderRadius: '3px',
                          }}
                        >
                          🔍 Perbesar
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          height: '110px',
                          background: 'var(--panel-2)',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          cursor: 'pointer',
                        }}
                        onClick={() => downloadAttachment(att)}
                        title="Klik untuk download file"
                      >
                        <span style={{ fontSize: '32px' }}>📄</span>
                        <span style={{ fontSize: '11px', color: 'var(--accent)', fontWeight: 600 }}>Klik untuk Unduh</span>
                      </div>
                    )}

                    <div style={{ padding: '8px' }}>
                      <div
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 700,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={att.name}
                      >
                        {att.name}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', gap: '4px' }}>
                        <Badge tone="neutral">{att.category.toUpperCase()}</Badge>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <button
                            type="button"
                            className="btn small"
                            onClick={(e) => {
                              e.stopPropagation()
                              downloadAttachment(att)
                            }}
                            style={{
                              padding: '2px 8px',
                              fontSize: '11px',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                              background: 'var(--accent)',
                              color: '#fff',
                              border: 'none',
                              borderRadius: '4px',
                              cursor: 'pointer',
                            }}
                            title={`Download ${att.name}`}
                          >
                            ⬇️ Unduh
                          </button>
                          <button
                            type="button"
                            className="icon-btn danger"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleRemoveAttachment(att.id)
                            }}
                            style={{ padding: '2px 5px', fontSize: '11px', borderRadius: '4px' }}
                            title="Hapus lampiran"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Image Lightbox Viewer Modal */}
      {previewImage && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.88)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '20px',
          }}
          onClick={() => setPreviewImage(null)}
        >
          <div
            style={{
              position: 'absolute',
              top: '20px',
              right: '24px',
              display: 'flex',
              gap: '10px',
              zIndex: 10000,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="btn small"
              onClick={() => {
                const a = document.createElement('a')
                a.href = previewImage
                a.download = previewName || `foto_${plan.job}_${plan.serial || 'unit'}.jpg`
                document.body.appendChild(a)
                a.click()
                document.body.removeChild(a)
                notify('Mengunduh foto...')
              }}
              style={{
                background: 'var(--accent)',
                color: '#fff',
                border: 'none',
                padding: '6px 14px',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: 700,
                fontSize: '12px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
              }}
            >
              ⬇️ Download Foto
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => setPreviewImage(null)}
              style={{
                background: 'rgba(255,255,255,0.2)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.3)',
                padding: '6px 14px',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              ✕ Tutup
            </button>
          </div>
          <img
            src={previewImage}
            alt="Preview Foto"
            style={{ maxWidth: '90vw', maxHeight: '85vh', borderRadius: '8px', boxShadow: '0 8px 30px rgba(0,0,0,0.5)', objectFit: 'contain' }}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </Modal>
  )
}
