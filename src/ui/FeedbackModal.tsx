import { useState, useId } from 'react'
import { Modal } from './Modal'
import { notify } from '../export'
import { fmt } from '../dates'
import { IconSend, IconCheckCircle, IconAlertCircle } from './Icons'

export type FeedbackCategory = 'suggestion' | 'feature' | 'bug' | 'other'

export interface FeedbackRecord {
  id: string
  category: FeedbackCategory
  title: string
  message: string
  date: string
  pageUrl: string
  status: 'sent' | 'saved_offline'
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

const CATEGORIES: {
  key: FeedbackCategory
  icon: string
  label: string
  sub: string
  color: string
  bg: string
  borderColor: string
}[] = [
  {
    key: 'suggestion',
    icon: '💡',
    label: 'Saran & Ide',
    sub: 'Peningkatan alur & UI',
    color: '#2563eb',
    bg: 'var(--accent-soft)',
    borderColor: 'var(--accent-border)',
  },
  {
    key: 'feature',
    icon: '🚀',
    label: 'Req Fitur',
    sub: 'Modul atau fitur baru',
    color: '#8b5cf6',
    bg: 'rgba(139, 92, 246, 0.12)',
    borderColor: 'rgba(139, 92, 246, 0.35)',
  },
  {
    key: 'bug',
    icon: '🐞',
    label: 'Temuan Bug',
    sub: 'Error atau kendala sistem',
    color: '#ef4444',
    bg: 'var(--danger-soft)',
    borderColor: 'var(--danger-border)',
  },
  {
    key: 'other',
    icon: '💬',
    label: 'Lainnya',
    sub: 'Pertanyaan & masukan umum',
    color: '#10b981',
    bg: 'var(--good-soft)',
    borderColor: 'var(--good-border)',
  },
]

const PLACEHOLDERS: Record<FeedbackCategory, { title: string; message: string }> = {
  suggestion: {
    title: 'Contoh: Perjelas navigasi tombol download Excel di halaman Plans',
    message: 'Jelaskan saran atau ide perbaikan Anda secara detail agar alur kerja ServiceOps lebih efisien...',
  },
  feature: {
    title: 'Contoh: Tambah fitur notifikasi WhatsApp otomatis untuk Mekanik',
    message: 'Jelaskan fitur baru apa yang Anda inginkan, bagaimana alur kerjanya, dan manfaatnya bagi tim...',
  },
  bug: {
    title: 'Contoh: Tabel tidak muncul saat filter customer tertentu dipilih',
    message: 'Jelaskan kendala/error yang Anda alami:\n1. Langkah-langkah kejadian\n2. Hasil yang diharapkan vs yang terjadi\n3. Pesan error (jika ada)...',
  },
  other: {
    title: 'Contoh: Pertanyaan mengenai sinkronisasi data SAP',
    message: 'Tuliskan pertanyaan atau masukan Anda di sini...',
  },
}

export function FeedbackViewContent({ onDone }: { onDone?: () => void }) {
  const [activeTab, setActiveTab] = useState<'form' | 'history'>('form')
  const [category, setCategory] = useState<FeedbackCategory>('suggestion')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)

  const uniqueId = useId()

  // Muat riwayat masukan sebelumnya (termasuk migrasi dari saran lama jika ada)
  const [history, setHistory] = useState<FeedbackRecord[]>(() => {
    try {
      const raw = localStorage.getItem('serviceops:feedback_history')
      if (raw) return JSON.parse(raw)

      // Cek legacy data
      const legacy = localStorage.getItem('serviceops:suggestions')
      if (legacy) {
        const parsed = JSON.parse(legacy)
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((item: { id: string; text: string; date?: string }) => ({
            id: item.id || String(Date.now()),
            category: 'suggestion' as FeedbackCategory,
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
      // ignore quota errors
    }
  }

  const handleDeleteRecord = (id: string) => {
    const updated = history.filter((h) => h.id !== id)
    saveHistory(updated)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanTitle = title.trim()
    const cleanMsg = message.trim()
    if (!cleanMsg) {
      notify('Mohon lengkapi isi detail deskripsi masukan Anda.', 'err')
      return
    }

    setIsSubmitting(true)

    const catObj = CATEGORIES.find((c) => c.key === category) || CATEGORIES[0]
    const nowStr = new Date().toLocaleString('id-ID', {
      dateStyle: 'full',
      timeStyle: 'medium',
    })

    // Jika judul tidak diisi, gunakan potongan baris pertama deskripsi atau label kategori
    const firstLine = cleanMsg.split('\n')[0].trim()
    const displayTitle = cleanTitle || (firstLine.length > 50 ? firstLine.slice(0, 50) + '...' : firstLine) || catObj.label

    const newRecord: FeedbackRecord = {
      id: String(Date.now()),
      category,
      title: displayTitle,
      message: cleanMsg,
      date: new Date().toISOString(),
      pageUrl: window.location.pathname + window.location.search,
      status: 'sent',
    }

    try {
      const endpoint = getDevEndpoint()
      const payload = {
        _subject: `[ServiceOps - ${catObj.label}] ${displayTitle}`,
        _template: 'table',
        _captcha: 'false',
        'Tipe Masukan': catObj.label,
        'Judul': cleanTitle || `(${catObj.label} - Tanpa Judul)`,
        'Deskripsi Lengkap': cleanMsg,
        'Halaman Terkait': window.location.href,
        'Waktu Pengiriman': nowStr,
        'Perangkat / Browser': navigator.userAgent,
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      })

      if (res.ok) {
        newRecord.status = 'sent'
        saveHistory([newRecord, ...history])
        setIsSuccess(true)
        notify('Masukan berhasil dikirim langsung ke Tim Pengembang!')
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
    setIsSuccess(false)
    setActiveTab('form')
  }

  const currentPlaceholder = PLACEHOLDERS[category]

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
            ✍️ Tulis Masukan Baru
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

        {/* TAB 1: FORMULIR INPUT */}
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
                  Terima kasih banyak atas kontribusi Anda. Masukan Anda telah otomatis diteruskan
                  ke email pengembang sistem untuk ditinjau dan ditindaklanjuti.
                </p>

                <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={handleResetForm}
                    style={{ fontSize: 12.5 }}
                  >
                    ✍️ Tulis Masukan Lain
                  </button>
                  <button
                    type="button"
                    className="btn primary small"
                    onClick={onDone}
                    style={{ fontSize: 12.5 }}
                  >
                    Selesai &amp; Tutup
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Pilih Kategori Masukan */}
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: 12,
                      fontWeight: 700,
                      marginBottom: 7,
                      color: 'var(--text)',
                    }}
                  >
                    Tipe Masukan <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))',
                      gap: 8,
                    }}
                  >
                    {CATEGORIES.map((cat) => {
                      const active = category === cat.key
                      return (
                        <button
                          key={cat.key}
                          type="button"
                          onClick={() => setCategory(cat.key)}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            padding: '10px 10px',
                            borderRadius: 'var(--radius-sm)',
                            border: active ? `2px solid ${cat.color}` : '1px solid var(--border)',
                            background: active ? cat.bg : 'var(--panel-2)',
                            cursor: 'pointer',
                            textAlign: 'left',
                            transition: 'all 0.15s ease',
                            position: 'relative',
                            boxShadow: active ? 'var(--shadow-sm)' : 'none',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                            <span style={{ fontSize: 16 }}>{cat.icon}</span>
                            <span
                              style={{
                                fontSize: 12.5,
                                fontWeight: active ? 800 : 650,
                                color: active ? cat.color : 'var(--text)',
                              }}
                            >
                              {cat.label}
                            </span>
                          </div>
                          <span style={{ fontSize: 10.5, color: 'var(--muted)', lineHeight: 1.2 }}>
                            {cat.sub}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>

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
                    Judul Singkat <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>(Opsional)</span>
                  </label>
                  <input
                    id={`${uniqueId}-title`}
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={currentPlaceholder.title}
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

                {/* Deskripsi Pesan */}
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
                      Detail Deskripsi <span style={{ color: 'var(--danger)' }}>*</span>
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
                    placeholder={currentPlaceholder.message}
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
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={onDone}
                    disabled={isSubmitting}
                  >
                    Batal
                  </button>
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
                  Semua saran fitur atau temuan bug yang Anda kirim akan otomatis tercatat di sini.
                </div>
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => setActiveTab('form')}
                  style={{ marginTop: 8 }}
                >
                  ✍️ Tulis Masukan Sekarang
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
                  const cat = CATEGORIES.find((c) => c.key === item.category) || CATEGORIES[0]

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
                              background: cat.bg,
                              color: cat.color,
                              border: `1px solid ${cat.borderColor}`,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <span>{cat.icon}</span> {cat.label}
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
                    </div>
                  )
                })}
              </div>
            )}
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
              Kotak Saran &amp; Laporan Kendala
            </div>
            <div style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--muted)', marginTop: 1 }}>
              Saran Fitur · Ide Perbaikan · Temuan Bug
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
