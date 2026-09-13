import React, { useState, useEffect } from 'react'
import { useAuth } from '../auth'
import { Modal } from './Modal'

export interface WaBotStatusResponse {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected'
  qrDataUrl: string | null
  connectedPhone: string | null
  historyCount: number
  lastActivity: string | null
}

export interface WaHistoryItem {
  id: string
  timestamp: string
  recipientPhone: string
  text: string
  status: 'sent' | 'failed'
  error?: string
  taskTitle?: string
}

interface WhatsAppBotModalProps {
  onClose: () => void
}

export function WhatsAppBotModal({ onClose }: WhatsAppBotModalProps) {
  const { currentBranch } = useAuth()
  const [statusData, setStatusData] = useState<WaBotStatusResponse>({
    status: 'disconnected',
    qrDataUrl: null,
    connectedPhone: null,
    historyCount: 0,
    lastActivity: null,
  })
  const [history, setHistory] = useState<WaHistoryItem[]>([])
  const [loading, setLoading] = useState(false)
  const [testPhone, setTestPhone] = useState('0821-8968-2825')
  const [testText, setTestText] = useState(
    'Halo Mas Rohim\n\nIni adalah pesan uji coba dari Bot WhatsApp Lokal ServiceOps.\nBot berjalan otomatis di laptop saat jam kerja (08:00 - 17:00).',
  )
  const [sendingTest, setSendingTest] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; message: string } | null>(null)

  const fetchStatus = async () => {
    try {
      const res = await fetch(`/api/wa/status?branch=${encodeURIComponent(currentBranch)}`)
      if (res.ok) {
        const data: WaBotStatusResponse = await res.json()
        setStatusData(data)
      }
    } catch {
      // non-fatal
    }
  }

  const fetchHistory = async () => {
    try {
      const res = await fetch(`/api/wa/history?branch=${encodeURIComponent(currentBranch)}`)
      if (res.ok) {
        const data = await res.json()
        if (data.ok && Array.isArray(data.history)) {
          setHistory(data.history)
        }
      }
    } catch {
      // non-fatal
    }
  }

  useEffect(() => {
    fetchStatus()
    fetchHistory()
    // Polling status setiap 3 detik saat modal terbuka
    const timer = setInterval(() => {
      fetchStatus()
    }, 3000)
    return () => clearInterval(timer)
  }, [])

  const handleConnect = async () => {
    setLoading(true)
    setFeedback(null)
    try {
      const res = await fetch(`/api/wa/connect?branch=${encodeURIComponent(currentBranch)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branch: currentBranch }) })
      const data = await res.json()
      if (data.ok) {
        setFeedback({ type: 'ok', message: 'Memulai sesi WhatsApp... Mohon tunggu QR Code muncul.' })
        await fetchStatus()
      } else {
        setFeedback({ type: 'err', message: data.message || 'Gagal memulai koneksi WhatsApp.' })
      }
    } catch (err: any) {
      setFeedback({ type: 'err', message: err?.message || 'Gagal menghubungi server lokal.' })
    } finally {
      setLoading(false)
    }
  }

  const handleDisconnect = async () => {
    if (!confirm('Apakah Anda yakin ingin memutuskan sesi WhatsApp di laptop ini? Anda harus scan QR ulang jika ingin menghubungkan kembali.')) return
    setLoading(true)
    setFeedback(null)
    try {
      const res = await fetch(`/api/wa/disconnect?branch=${encodeURIComponent(currentBranch)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branch: currentBranch }) })
      const data = await res.json()
      if (data.ok) {
        setFeedback({ type: 'ok', message: 'Sesi WhatsApp berhasil diputuskan.' })
        await fetchStatus()
        await fetchHistory()
      }
    } catch (err: any) {
      setFeedback({ type: 'err', message: err?.message || 'Gagal memutuskan sesi WhatsApp.' })
    } finally {
      setLoading(false)
    }
  }

  const handleSendTest = async () => {
    if (!testPhone.trim()) {
      setFeedback({ type: 'err', message: 'Silakan isi nomor HP tujuan.' })
      return
    }
    setSendingTest(true)
    setFeedback(null)
    try {
      const res = await fetch('/api/wa/send-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: testPhone, text: testText, taskTitle: 'Pesan Uji Coba', branch: currentBranch }),
      })
      const data = await res.json()
      if (data.ok) {
        setFeedback({ type: 'ok', message: `✅ Pesan berhasil dikirim ke ${testPhone}! Silakan periksa WhatsApp penerima.` })
        fetchHistory()
      } else {
        setFeedback({ type: 'err', message: `❌ Gagal kirim: ${data.error || 'Terjadi kesalahan.'}` })
      }
    } catch (err: any) {
      setFeedback({ type: 'err', message: `❌ Kesalahan jaringan: ${err?.message || err}` })
    } finally {
      setSendingTest(false)
    }
  }

  const isConnected = statusData.status === 'connected'
  const isWaitingQR = statusData.status === 'qr' && statusData.qrDataUrl
  const isConnecting = statusData.status === 'connecting'

  return (
    <Modal
      title={`🤖 Bot WhatsApp — Cabang ${currentBranch === 'HO' ? 'Kantor Pusat' : currentBranch}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Tutup
          </button>
          <span className="grow" />
          {isConnected ? (
            <button className="btn ghost danger" onClick={handleDisconnect} disabled={loading}>
              Putuskan Sesi WA
            </button>
          ) : (
            <button className="btn primary" onClick={handleConnect} disabled={loading || isConnecting}>
              {isConnecting ? '⏳ Menyiapkan QR...' : '🔗 Hubungkan / Scan QR'}
            </button>
          )}
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Status Card */}
        <div
          style={{
            padding: '14px 18px',
            borderRadius: 10,
            border: '1px solid',
            borderColor: isConnected ? '#16a34a' : isWaitingQR ? '#eab308' : 'var(--border)',
            background: isConnected ? 'rgba(34, 197, 94, 0.08)' : isWaitingQR ? 'rgba(234, 179, 8, 0.08)' : 'var(--panel-2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 28 }}>
              {isConnected ? '🟢' : isWaitingQR ? '🟡' : isConnecting ? '⏳' : '⚪'}
            </span>
            <div>
              <div style={{ fontWeight: 750, fontSize: 14.5 }}>
                {isConnected
                  ? `Bot WhatsApp Terhubung (${statusData.connectedPhone || 'Online'})`
                  : isWaitingQR
                    ? 'Menunggu Scan QR Code dari HP'
                    : isConnecting
                      ? 'Sedang Memulai Mesin WhatsApp...'
                      : 'Bot WhatsApp Belum Terhubung'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                {isConnected
                  ? 'Siap mengirimkan alert MOM secara otomatis di latar belakang.'
                  : isWaitingQR
                    ? 'Buka WhatsApp di HP Anda dan scan QR Code di bawah ini.'
                    : 'Klik tombol "Hubungkan / Scan QR" untuk mulai menautkan WhatsApp kantor/pribadi.'}
              </div>
            </div>
          </div>

          <div>
            {!isConnected && !isWaitingQR && (
              <button className="btn primary small" onClick={handleConnect} disabled={loading || isConnecting}>
                {isConnecting ? 'Menyiapkan...' : '🔗 Mulai Koneksi'}
              </button>
            )}
            {isConnected && (
              <span style={{ fontSize: 12, fontWeight: 700, color: '#16a34a', background: 'rgba(22, 163, 74, 0.15)', padding: '4px 10px', borderRadius: 20 }}>
                ✓ AKTIF OTOMATIS
              </span>
            )}
          </div>
        </div>

        {/* Feedback Alert */}
        {feedback && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 600,
              background: feedback.type === 'ok' ? 'var(--good-soft)' : 'var(--danger-soft)',
              color: feedback.type === 'ok' ? 'var(--good)' : 'var(--danger)',
              border: `1px solid ${feedback.type === 'ok' ? 'var(--good)' : 'var(--danger)'}`,
            }}
          >
            {feedback.message}
          </div>
        )}

        {/* QR Code Section (If QR Available) */}
        {isWaitingQR && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: 20,
              background: 'var(--panel)',
              borderRadius: 12,
              border: '2px dashed #eab308',
              boxShadow: 'var(--shadow-md, 0 4px 14px rgba(0,0,0,0.08))',
              color: 'var(--text)',
            }}
          >
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 8, color: 'var(--text)' }}>
              📱 Scan QR Code Ini Menggunakan WhatsApp di HP:
            </div>
            <div style={{ background: '#ffffff', padding: 8, borderRadius: 8, display: 'inline-flex' }}>
              <img
                src={statusData.qrDataUrl!}
                alt="Scan WhatsApp QR"
                style={{ width: 240, height: 240, borderRadius: 4, display: 'block' }}
              />
            </div>
            <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.6, textAlign: 'center', color: 'var(--muted)', maxWidth: 460 }}>
              <strong>Cara Scan:</strong>
              <br />
              1. Buka aplikasi WhatsApp di HP Anda (nomor yang ingin dijadikan pengirim).
              <br />
              2. Ketuk menu <strong>Titik Tiga (⋮)</strong> di Android atau <strong>Pengaturan</strong> di iPhone.
              <br />
              3. Pilih <strong>Perangkat Tertaut (Linked Devices)</strong> &gt; <strong>Tautkan Perangkat</strong>.
              <br />
              4. Arahkan kamera HP ke QR Code di atas. Sesi login akan disimpan otomatis di laptop!
            </div>
          </div>
        )}

        {/* Rules & Conditions Box */}
        <div
          style={{
            padding: '12px 16px',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            fontSize: 12.5,
            lineHeight: 1.6,
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>ℹ️</span>
            <span>Aturan Pengiriman Otomatis:</span>
          </div>
          <ul style={{ margin: '4px 0 0 18px', padding: 0, color: 'var(--muted)' }}>
            <li><strong>Gratis 100%:</strong> Berjalan murni di laptop lokal tanpa biaya langganan apa pun.</li>
            <li><strong>Hari &amp; Jam Kerja:</strong> Hanya mengirim pesan otomatis pada hari <strong>Senin s/d Jumat</strong> antara pukul <strong>08:00 – 17:00 WIB</strong> saat laptop menyala.</li>
            <li><strong>Khusus MOM:</strong> Pengiriman otomatis hanya untuk <strong>MOM Action Items</strong> (data servis customer tetap dikirim manual oleh user).</li>
            <li><strong>Deduplikasi:</strong> Setiap task maksimal dikirim 1x per hari (tidak akan spam).</li>
          </ul>
        </div>

        {/* Test Send Section (If connected) */}
        {isConnected && (
          <div
            style={{
              padding: '14px 16px',
              background: 'var(--panel)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>🧪</span>
              <span>Uji Coba Kirim Pesan WhatsApp Langsung:</span>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 200px' }}>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                  Nomor HP Tujuan:
                </label>
                <input
                  type="text"
                  className="input"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="0821-8968-2825"
                  style={{ width: '100%' }}
                />
              </div>
              <div style={{ flex: '2 1 300px' }}>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                  Isi Pesan Uji Coba:
                </label>
                <textarea
                  className="input"
                  rows={2}
                  value={testText}
                  onChange={(e) => setTestText(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                className="btn primary small"
                onClick={handleSendTest}
                disabled={sendingTest}
                style={{ fontWeight: 700, padding: '6px 18px' }}
              >
                {sendingTest ? 'Mengirim...' : '🚀 Kirim Pesan Uji Coba ke Rohim'}
              </button>
            </div>
          </div>
        )}

        {/* History Log */}
        <div>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>📜 Riwayat Pesan Terkirim Hari Ini ({history.length}):</span>
            <button className="btn ghost small" onClick={fetchHistory} style={{ fontSize: 11, padding: '2px 8px' }}>
              🔄 Refresh Riwayat
            </button>
          </div>

          {history.length === 0 ? (
            <div style={{ padding: 16, textAlign: 'center', background: 'var(--panel-2)', borderRadius: 8, color: 'var(--muted)', fontSize: 12 }}>
              Belum ada riwayat pesan yang terkirim dari bot ini.
            </div>
          ) : (
            <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table className="table" style={{ fontSize: 11.5, width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: 130 }}>Waktu</th>
                    <th style={{ width: 130 }}>Penerima</th>
                    <th>Task / Pesan</th>
                    <th style={{ width: 80 }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h, i) => (
                    <tr key={i}>
                      <td className="faint">{new Date(h.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
                      <td style={{ fontWeight: 650 }}>{h.recipientPhone}</td>
                      <td>
                        {h.taskTitle && <strong style={{ display: 'block', color: 'var(--accent)' }}>{h.taskTitle}</strong>}
                        <span className="faint" style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 280 }}>
                          {h.text}
                        </span>
                      </td>
                      <td>
                        {h.status === 'sent' ? (
                          <span style={{ color: 'var(--good)', fontWeight: 700 }}>✓ Terkirim</span>
                        ) : (
                          <span style={{ color: 'var(--danger)', fontWeight: 700 }} title={h.error}>✕ Gagal</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
