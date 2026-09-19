import { useState, useId, useRef, useCallback, useEffect } from 'react'
import { Modal } from './Modal'
import { notify } from '../export'
import { fmt } from '../dates'
import { IconSend, IconCheckCircle, IconAlertCircle } from './Icons'

export type FeedbackCategory = 'suggestion' | 'feature' | 'bug' | 'other' | 'feedback'

export interface FeedbackRecord {
  id: string
  title: string
  message: string
  date: string
  pageUrl: string
  status: 'sent' | 'saved_offline'
  category?: string
  imagePreview?: string
  imageName?: string
  imageSize?: number
}

interface AttachedImage {
  file: File | Blob
  name: string
  size: number
  dataUrl: string
}

// Obfuscated recipient email agar tidak tampak telanjang di antarmuka publik
// roqimon@gmail.com -> cm9xaW1vbkBnbWFpbC5jb20=
const TARGET_HASH = 'cm9xaW1vbkBnbWFpbC5jb20='
function getDevEndpoint(): string {
  try {
    const email = atob(TARGET_HASH)
    return `https://formsubmit.co/ajax/${email}`
  } catch {
    return 'https://formsubmit.co/ajax/roqimon@gmail.com'
  }
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

function compressImage(file: File | Blob, originalName = 'screenshot.jpg', maxWidth = 1280, quality = 0.82): Promise<AttachedImage> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      const rawDataUrl = e.target?.result as string
      const img = new Image()
      img.onload = () => {
        let { width, height } = img
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width)
          width = maxWidth
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve({
            file,
            name: originalName,
            size: file.size,
            dataUrl: rawDataUrl,
          })
          return
        }
        ctx.drawImage(img, 0, 0, width, height)
        const compressedDataUrl = canvas.toDataURL('image/jpeg', quality)
        canvas.toBlob(
          (blob) => {
            const outBlob = blob || file
            const cleanName = originalName.replace(/\.[^/.]+$/, '') + '.jpg'
            resolve({
              file: outBlob,
              name: cleanName,
              size: outBlob.size,
              dataUrl: compressedDataUrl,
            })
          },
          'image/jpeg',
          quality
        )
      }
      img.onerror = () => {
        resolve({
          file,
          name: originalName,
          size: file.size,
          dataUrl: rawDataUrl,
        })
      }
      img.src = rawDataUrl
    }
    reader.onerror = () => {
      resolve({
        file,
        name: originalName,
        size: file.size,
        dataUrl: '',
      })
    }
    reader.readAsDataURL(file)
  })
}

export function FeedbackViewContent({ onDone }: { onDone?: () => void }) {
  const [activeTab, setActiveTab] = useState<'form' | 'history'>('form')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isProcessingImage, setIsProcessingImage] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [previewModalImg, setPreviewModalImg] = useState<string | null>(null)

  const uniqueId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dropzoneRef = useRef<HTMLDivElement>(null)

  // Muat riwayat masukan sebelumnya
  const [history, setHistory] = useState<FeedbackRecord[]>(() => {
    try {
      const raw = localStorage.getItem('serviceops:feedback_history')
      if (raw) return JSON.parse(raw)

      // Cek legacy data jika ada
      const legacy = localStorage.getItem('serviceops:suggestions')
      if (legacy) {
        const parsed = JSON.parse(legacy)
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((item: { id: string; text: string; date?: string }) => ({
            id: item.id || String(Date.now()),
            category: 'suggestion',
            title: item.text.slice(0, 40) + (item.text.length > 40 ? '...' : ''),
            message: item.text,
            date: item.date || new Date().toISOString(),
            pageUrl: window.location.pathname,
            status: 'sent' as const,
          }))
        }
      }
      return []
    } catch {
      return []
    }
  })

  const saveHistory = (records: FeedbackRecord[]) => {
    setHistory(records)
    try {
      localStorage.setItem('serviceops:feedback_history', JSON.stringify(records))
    } catch {
      // Jika quota penuh (misal karena base64 gambar), simpan tanpa imagePreview
      try {
        const stripped = records.map((r) => {
          const copy = { ...r }
          delete copy.imagePreview
          return copy
        })
        localStorage.setItem('serviceops:feedback_history', JSON.stringify(stripped))
      } catch {
        // Abaikan
      }
    }
  }

  const handleDeleteRecord = (id: string) => {
    const updated = history.filter((h) => h.id !== id)
    saveHistory(updated)
  }

  // Handle file processing (dari drop, input file, atau paste)
  const processImageFile = useCallback(async (file: File | Blob, nameHint?: string) => {
    if (!file.type.startsWith('image/')) {
      notify('Hanya file gambar/screenshot yang didukung (.png, .jpg, .webp).', 'err')
      return
    }

    setIsProcessingImage(true)
    try {
      const fileName = nameHint || ('name' in file ? (file as File).name : `screenshot_${new Date().toISOString().slice(0, 10)}.png`)
      const compressed = await compressImage(file, fileName)
      setAttachedImage(compressed)
      notify('Gambar / screenshot berhasil dilampirkan!', 'ok')
    } catch {
      notify('Gagal memproses gambar.', 'err')
    } finally {
      setIsProcessingImage(false)
    }
  }, [])

  // Handle Drag Events
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (dropzoneRef.current && !dropzoneRef.current.contains(e.relatedTarget as Node)) {
      setIsDragging(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processImageFile(e.dataTransfer.files[0])
    }
  }

  // Handle Paste (Ctrl + V) baik di dropzone maupun di mana saja di form
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.type.indexOf('image') !== -1) {
          const file = item.getAsFile()
          if (file) {
            e.preventDefault()
            const now = new Date()
            const timeTag = `${now.getHours()}${now.getMinutes()}${now.getSeconds()}`
            processImageFile(file, `screenshot_${timeTag}.png`)
            break
          }
        }
      }
    }

    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [processImageFile])

  const handleRemoveImage = () => {
    setAttachedImage(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanTitle = title.trim()
    const cleanMsg = message.trim()
    if (!cleanMsg) {
      notify('Mohon lengkapi isi saran atau masukan Anda.', 'err')
      return
    }

    setIsSubmitting(true)

    const nowStr = new Date().toLocaleString('id-ID', {
      dateStyle: 'full',
      timeStyle: 'medium',
    })

    // Judul otomatis dari baris pertama jika dikosongkan
    const firstLine = cleanMsg.split('\n')[0].trim()
    const displayTitle = cleanTitle || (firstLine.length > 50 ? firstLine.slice(0, 50) + '...' : firstLine) || 'Kotak Saran'

    const newRecord: FeedbackRecord = {
      id: String(Date.now()),
      title: displayTitle,
      message: cleanMsg,
      date: new Date().toISOString(),
      pageUrl: window.location.pathname + window.location.search,
      status: 'sent',
      imagePreview: attachedImage?.dataUrl,
      imageName: attachedImage?.name,
      imageSize: attachedImage?.size,
    }

    try {
      const endpoint = getDevEndpoint()
      const formData = new FormData()
      formData.append('_subject', `[ServiceOps - Kotak Saran] ${displayTitle}`)
      formData.append('_template', 'table')
      formData.append('_captcha', 'false')
      formData.append('Judul Masukan', cleanTitle || `(Tanpa Judul)`)
      formData.append('Isi Saran / Masukan', cleanMsg)
      formData.append('Halaman Terkait', window.location.href)
      formData.append('Waktu Pengiriman', nowStr)
      formData.append('Perangkat / Browser', navigator.userAgent)

      if (attachedImage) {
        formData.append('attachment', attachedImage.file, attachedImage.name)
        formData.append('Lampiran Gambar', `${attachedImage.name} (${formatBytes(attachedImage.size)})`)
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
        },
        body: formData,
      })

      if (res.ok) {
        newRecord.status = 'sent'
        saveHistory([newRecord, ...history])
        setIsSuccess(true)
        notify('Saran & masukan berhasil dikirim ke pengembang!')
        if (onDone) setTimeout(onDone, 1200)
      } else {
        newRecord.status = 'saved_offline'
        saveHistory([newRecord, ...history])
        setIsSuccess(true)
        notify('Masukan tersimpan di riwayat lokal Anda.', 'ok')
      }
    } catch {
      newRecord.status = 'saved_offline'
      saveHistory([newRecord, ...history])
      setIsSuccess(true)
      notify('Tersimpan di riwayat lokal (koneksi offline).', 'ok')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleResetForm = () => {
    setTitle('')
    setMessage('')
    setAttachedImage(null)
    setIsSuccess(false)
    setActiveTab('form')
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Navigation Tab Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          background: 'var(--bg-soft)',
          padding: 4,
          borderRadius: 'var(--radius)',
          border: '1px solid var(--border)',
          gap: 4,
        }}
      >
        <button
          type="button"
          className="btn ghost small"
          onClick={() => {
            setActiveTab('form')
            setIsSuccess(false)
          }}
          style={{
            flex: 1,
            justifyContent: 'center',
            fontWeight: activeTab === 'form' ? 700 : 500,
            background: activeTab === 'form' ? 'var(--panel)' : 'transparent',
            color: activeTab === 'form' ? 'var(--text)' : 'var(--muted)',
            boxShadow: activeTab === 'form' ? 'var(--shadow-xs)' : 'none',
            border: activeTab === 'form' ? '1px solid var(--border)' : '1px solid transparent',
            borderRadius: 'var(--radius-sm)',
            padding: '6px 10px',
            fontSize: 12.5,
            transition: 'all 0.15s ease',
          }}
        >
          ✍️ Tulis Masukan
        </button>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => setActiveTab('history')}
          style={{
            flex: 1,
            justifyContent: 'center',
            fontWeight: activeTab === 'history' ? 700 : 500,
            background: activeTab === 'history' ? 'var(--panel)' : 'transparent',
            color: activeTab === 'history' ? 'var(--text)' : 'var(--muted)',
            boxShadow: activeTab === 'history' ? 'var(--shadow-xs)' : 'none',
            border: activeTab === 'history' ? '1px solid var(--border)' : '1px solid transparent',
            borderRadius: 'var(--radius-sm)',
            padding: '6px 10px',
            fontSize: 12.5,
            transition: 'all 0.15s ease',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          📋 Riwayat Saya
          {history.length > 0 && (
            <span
              style={{
                fontSize: 10.5,
                padding: '1px 6px',
                borderRadius: 10,
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                fontWeight: 700,
              }}
            >
              {history.length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: FORMULIR INPUT TUNGGAL */}
      {activeTab === 'form' && (
        <>
          {isSuccess ? (
            <div
              style={{
                textAlign: 'center',
                padding: '24px 16px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
                background: 'var(--panel-2)',
                borderRadius: 'var(--radius)',
                border: '1px solid var(--border)',
              }}
            >
              <div
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: '50%',
                  background: 'var(--good-soft)',
                  color: 'var(--good)',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <IconCheckCircle size={32} />
              </div>
              <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>
                Masukan Berhasil Dikirim!
              </div>
              <p
                style={{
                  fontSize: 13,
                  color: 'var(--muted)',
                  maxWidth: 420,
                  margin: 0,
                  lineHeight: 1.5,
                }}
              >
                Terima kasih atas saran dan kontribusi Anda. Masukan serta lampiran gambar telah diteruskan
                ke email pengembang sistem untuk ditindaklanjuti.
              </p>

              <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={handleResetForm}
                  style={{ fontSize: 12.5 }}
                >
                  ✍️ Tulis Saran Lain
                </button>
                {onDone && (
                  <button
                    type="button"
                    className="btn primary small"
                    onClick={onDone}
                    style={{ fontSize: 12.5 }}
                  >
                    Selesai &amp; Tutup
                  </button>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
              {/* Judul Masukan */}
              <div>
                <label
                  htmlFor={`${uniqueId}-title`}
                  style={{
                    display: 'block',
                    fontSize: 12,
                    fontWeight: 700,
                    marginBottom: 5,
                    color: 'var(--text)',
                  }}
                >
                  Judul Masukan <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>(Opsional)</span>
                </label>
                <input
                  id={`${uniqueId}-title`}
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Saran alur kerja, usulan fitur, atau temuan kendala..."
                  style={{
                    width: '100%',
                    fontSize: 13,
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg)',
                    color: 'var(--text)',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              {/* Detail Deskripsi Pesan */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 5,
                  }}
                >
                  <label
                    htmlFor={`${uniqueId}-msg`}
                    style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)' }}
                  >
                    Isi Saran / Masukan <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <span style={{ fontSize: 11, color: 'var(--faint)' }}>
                    {message.length} karakter
                  </span>
                </div>
                <textarea
                  id={`${uniqueId}-msg`}
                  required
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tuliskan saran perbaikan, kendala sistem, atau ide Anda di sini secara lengkap..."
                  style={{
                    width: '100%',
                    fontSize: 13,
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg)',
                    color: 'var(--text)',
                    resize: 'vertical',
                    boxSizing: 'border-box',
                    lineHeight: 1.5,
                    fontFamily: 'inherit',
                  }}
                />
              </div>

              {/* Area Drag & Drop Gambar / Screenshot */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 6,
                  }}
                >
                  <label
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: 'var(--text)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <span>🖼️ Lampiran Gambar / Screenshot</span>
                    <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>(Opsional)</span>
                  </label>
                  {attachedImage && (
                    <button
                      type="button"
                      onClick={handleRemoveImage}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--danger, #ef4444)',
                        fontSize: 11,
                        cursor: 'pointer',
                        padding: 0,
                        fontWeight: 600,
                      }}
                    >
                      ✕ Hapus Gambar
                    </button>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      processImageFile(e.target.files[0])
                    }
                  }}
                />

                {!attachedImage ? (
                  <div
                    ref={dropzoneRef}
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={handleDragOver}
                    onDragEnter={handleDragEnter}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    style={{
                      border: isDragging ? '2px dashed var(--accent, #3b82f6)' : '1.5px dashed var(--border)',
                      background: isDragging ? 'var(--accent-soft, rgba(59, 130, 246, 0.1))' : 'var(--panel-2)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '16px 14px',
                      textAlign: 'center',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <div style={{ fontSize: 24, lineHeight: 1 }}>
                      {isProcessingImage ? '⏳' : isDragging ? '📥' : '🖼️'}
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: isDragging ? 'var(--accent)' : 'var(--text)' }}>
                      {isProcessingImage
                        ? 'Memproses gambar...'
                        : isDragging
                        ? 'Lepaskan file gambar di sini...'
                        : 'Tarik & lepas gambar / tangkapan layar (SS) di sini'}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      atau <span style={{ color: 'var(--accent)', textDecoration: 'underline', fontWeight: 650 }}>klik untuk telusuri file</span> (PNG, JPG, WebP)
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: 'var(--faint)',
                        background: 'var(--panel)',
                        padding: '3px 8px',
                        borderRadius: 4,
                        border: '1px solid var(--border)',
                        marginTop: 2,
                      }}
                    >
                      💡 <strong>Tips:</strong> Anda juga dapat langsung menekan <strong>Ctrl + V</strong> setelah mengambil screenshot
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 12px',
                      background: 'var(--panel-2)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <img
                      src={attachedImage.dataUrl}
                      alt={attachedImage.name}
                      onClick={() => setPreviewModalImg(attachedImage.dataUrl)}
                      style={{
                        width: 56,
                        height: 56,
                        objectFit: 'cover',
                        borderRadius: 6,
                        border: '1px solid var(--border)',
                        cursor: 'pointer',
                        background: 'var(--bg)',
                      }}
                      title="Klik untuk memperbesar gambar"
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: 'var(--text)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {attachedImage.name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                        {formatBytes(attachedImage.size)} · Terlampir siap kirim
                      </div>
                      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                        <button
                          type="button"
                          onClick={() => setPreviewModalImg(attachedImage.dataUrl)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--accent)',
                            fontSize: 11,
                            fontWeight: 650,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          👁️ Perbesar
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--muted)',
                            fontSize: 11,
                            fontWeight: 500,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          🔄 Ganti File
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveImage}
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: '50%',
                        border: '1px solid var(--border)',
                        background: 'var(--panel)',
                        color: 'var(--muted)',
                        cursor: 'pointer',
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: 13,
                      }}
                      title="Hapus gambar"
                    >
                      ✕
                    </button>
                  </div>
                )}
              </div>

              {/* Context badge info (Halaman saat ini) */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 11,
                  color: 'var(--faint)',
                  background: 'var(--panel-2)',
                  padding: '6px 10px',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span>📍</span> Halaman saat ini: <code>{window.location.pathname}</code>
                </span>
                <span>⚡ Terkirim Otomatis</span>
              </div>

              {/* Tombol Aksi */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 8,
                  marginTop: 4,
                }}
              >
                {onDone && (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={onDone}
                    disabled={isSubmitting}
                  >
                    Batal
                  </button>
                )}
                <button
                  type="submit"
                  className="btn primary"
                  disabled={isSubmitting || !message.trim()}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    padding: '8px 18px',
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  {isSubmitting ? (
                    <>
                      <span
                        style={{
                          display: 'inline-block',
                          width: 13,
                          height: 13,
                          border: '2px solid rgba(255,255,255,0.3)',
                          borderTopColor: '#fff',
                          borderRadius: '50%',
                          animation: 'spin 0.6s linear infinite',
                        }}
                      />
                      Mengirim...
                    </>
                  ) : (
                    <>
                      <IconSend size={15} />
                      Kirim Masukan
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {/* TAB 2: RIWAYAT MASUKAN */}
      {activeTab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {history.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '36px 16px',
                color: 'var(--muted)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <span style={{ fontSize: 32 }}>📭</span>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Belum ada riwayat masukan</div>
              <div style={{ fontSize: 12, maxWidth: 320 }}>
                Semua saran atau kendala sistem yang Anda kirim akan otomatis tercatat di sini.
              </div>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => setActiveTab('form')}
                style={{ marginTop: 8 }}
              >
                ✍️ Tulis Saran Sekarang
              </button>
            </div>
          ) : (
            <div
              style={{
                maxHeight: 380,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                paddingRight: 2,
              }}
            >
              {history.map((item) => {
                return (
                  <div
                    key={item.id}
                    style={{
                      padding: '12px 14px',
                      background: 'var(--panel-2)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      position: 'relative',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 750,
                            padding: '2px 8px',
                            borderRadius: 4,
                            background: 'var(--accent-soft)',
                            color: 'var(--accent)',
                            border: '1px solid var(--accent-border)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <span>💬</span> Kotak Saran
                        </span>

                        {item.status === 'sent' ? (
                          <span
                            style={{
                              fontSize: 10.5,
                              color: 'var(--good)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              fontWeight: 650,
                            }}
                          >
                            <IconCheckCircle size={12} /> Terkirim
                          </span>
                        ) : (
                          <span
                            style={{
                              fontSize: 10.5,
                              color: 'var(--warn)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              fontWeight: 650,
                            }}
                          >
                            <IconAlertCircle size={12} /> Tersimpan Lokal
                          </span>
                        )}

                        {item.imagePreview && (
                          <span
                            style={{
                              fontSize: 10.5,
                              color: 'var(--muted)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              background: 'var(--panel)',
                              padding: '1px 6px',
                              borderRadius: 4,
                              border: '1px solid var(--border)',
                            }}
                          >
                            🖼️ Ada Gambar
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11, color: 'var(--faint)' }}>
                          {fmt(item.date)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteRecord(item.id)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--faint)',
                            padding: '2px 6px',
                            borderRadius: 4,
                            fontSize: 14,
                            lineHeight: 1,
                          }}
                          title="Hapus dari riwayat lokal"
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                      {item.title}
                    </div>

                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--muted)',
                        lineHeight: 1.45,
                        whiteSpace: 'pre-wrap',
                        background: 'var(--bg)',
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      {item.message}
                    </div>

                    {item.imagePreview && (
                      <div style={{ marginTop: 4 }}>
                        <img
                          src={item.imagePreview}
                          alt={item.imageName || 'Lampiran screenshot'}
                          onClick={() => setPreviewModalImg(item.imagePreview || null)}
                          style={{
                            maxHeight: 110,
                            maxWidth: '100%',
                            borderRadius: 6,
                            border: '1px solid var(--border)',
                            cursor: 'pointer',
                            objectFit: 'contain',
                            background: 'var(--panel)',
                          }}
                          title="Klik untuk melihat ukuran penuh"
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal Preview Gambar Penuh */}
      {previewModalImg && (
        <div
          onClick={() => setPreviewModalImg(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.82)',
            zIndex: 99999,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            cursor: 'zoom-out',
          }}
        >
          <img
            src={previewModalImg}
            alt="Perbesar gambar"
            style={{
              maxWidth: '92vw',
              maxHeight: '88vh',
              objectFit: 'contain',
              borderRadius: 8,
              boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
            }}
          />
          <div
            style={{
              marginTop: 10,
              fontSize: 12,
              color: '#fff',
              background: 'rgba(0,0,0,0.5)',
              padding: '4px 12px',
              borderRadius: 99,
            }}
          >
            Klik di mana saja untuk menutup
          </div>
        </div>
      )}
    </div>
  )
}

export function FeedbackModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 20 }}>💬</span>
          <div>
            <div style={{ fontSize: 16, fontWeight: 750, color: 'var(--text)' }}>
              Kotak Saran
            </div>
            <div style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--muted)', marginTop: 1 }}>
              Saran Perbaikan, Ide &amp; Laporan Kendala Sistem
            </div>
          </div>
        </div>
      }
      onClose={onClose}
      width="min(560px, calc(100vw - 28px))"
    >
      <FeedbackViewContent onDone={onClose} />
    </Modal>
  )
}
