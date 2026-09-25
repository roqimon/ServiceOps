import React, { useState, useEffect } from 'react'
import { useAuth } from '../auth'
import { Modal } from './Modal'
import { WA_ADMIN } from '../waAdmin'
import {
  getClientFonnteToken,
  setClientFonnteToken,
  getDirectFonnteStatus,
  getDirectFonnteQR,
  sendDirectFonnteMessage,
  formatTime24,
  type FonnteDeviceStatus,
} from '../fonnteClient'
import { getBranchSession, pb } from '../pocketbase'

function getWaHeaders(): Record<string, string> {
  const headers: Record<string, string> = {}
  try {
    const s = getBranchSession()
    if (s) headers['x-branch-session'] = s
    if (pb?.authStore?.token) headers['Authorization'] = `Bearer ${pb.authStore.token}`
  } catch {}
  return headers
}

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

  // Tab State
  const [activeTab, setActiveTab] = useState<'fonnte' | 'baileys'>('fonnte')

  // Fonnte State
  const [fonnteToken, setFonnteTokenState] = useState(() => getClientFonnteToken(currentBranch))
  const [fonnteStatus, setFonnteStatus] = useState<FonnteDeviceStatus | null>(null)
  const [fonnteLoading, setFonnteLoading] = useState(false)
  const [fonnteQR, setFonnteQR] = useState<string | null>(null)

  // Baileys State
  const [statusData, setStatusData] = useState<WaBotStatusResponse>({
    status: 'disconnected',
    qrDataUrl: null,
    connectedPhone: null,
    historyCount: 0,
    lastActivity: null,
  })
  const [history, setHistory] = useState<WaHistoryItem[]>([])
  const [loading, setLoading] = useState(false)

  // Test send state
  const [testPhone, setTestPhone] = useState<string>(() => WA_ADMIN.display)
  const [testText, setTestText] = useState(
    `Selamat pagi Bapak/Ibu,\n\nSaya Planner dari PT Bina Pertiwi (${currentBranch === 'HO' ? 'Kantor Pusat' : `Cabang ${currentBranch}`}).\nIzin konfirmasi dan koordinasi terkait servis berkala unit:\n\n• Unit: Kubota M8540 (SN: 52410)\n• Pekerjaan: Servis Berkala (PS1 - 250 HM)\n• Tanggal Jadwal: 15/09/2026\n\nKira-kira kapan unit standby agar teknisi kami dapat dijadwalkan untuk kunjungan servis?\n\nTerima kasih atas kerja samanya.`
  )
  const [sendingTest, setSendingTest] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; message: string } | null>(null)

  // Fetch Fonnte Status
  const fetchFonnteStatus = async (tokenOverride?: string) => {
    const tokenToUse = (tokenOverride || fonnteToken || getClientFonnteToken(currentBranch)).trim()
    if (!tokenToUse) return
    setFonnteLoading(true)
    try {
      const res = await getDirectFonnteStatus(tokenToUse, currentBranch)
      if (res.reason === 'rate limit') {
        setFonnteStatus((prev) => ({
          status: true,
          device_status: prev?.device_status || 'connect',
          device: prev?.device || (currentBranch === 'PLB' ? WA_ADMIN.display : undefined),
          name: prev?.name || 'Fonnte Gateway',
          quota: prev?.quota || '1.000',
          reason: 'rate limit',
        }))
      } else {
        setFonnteStatus(res)
        if (res.device_status === 'connect') {
          setFonnteQR(null)
        }
      }
    } catch {
      // non-fatal
    } finally {
      setFonnteLoading(false)
    }
  }

  // Sinkronkan token saat currentBranch berubah
  useEffect(() => {
    const tok = getClientFonnteToken(currentBranch)
    setFonnteTokenState(tok)
    setTestPhone(WA_ADMIN.display)
    fetchFonnteStatus(tok)
  }, [currentBranch])

  // Baileys status polling
  const fetchBaileysStatus = async () => {
    try {
      const headers = getWaHeaders()
      let res = await fetch(`/api/wa/status?branch=${encodeURIComponent(currentBranch)}`, { headers })
      if (res.status === 404) {
        res = await fetch(`/api/wa/bot-status?branch=${encodeURIComponent(currentBranch)}`, { headers })
      }
      if (res.ok) {
        const data = await res.json()
        setStatusData(data)
      }
    } catch {}
  }

  const fetchHistory = async () => {
    try {
      const res = await fetch(`/api/wa/history?branch=${encodeURIComponent(currentBranch)}`, {
        headers: getWaHeaders(),
      })
      if (res.ok) {
        const data = await res.json()
        setHistory(data.history || [])
      }
    } catch {}
  }

  // Poll status & history saat modal dibuka
  useEffect(() => {
    fetchBaileysStatus()
    fetchHistory()
    fetchFonnteStatus()

    const timer = setInterval(() => {
      if (activeTab === 'baileys') fetchBaileysStatus()
    }, 5000)

    const fonnteTimer = setInterval(() => {
      if (activeTab === 'fonnte') fetchFonnteStatus()
    }, 60000)

    return () => {
      clearInterval(timer)
      clearInterval(fonnteTimer)
    }
  }, [activeTab, currentBranch])

  const handleSaveFonnteToken = () => {
    setClientFonnteToken(fonnteToken, currentBranch)
    fetchFonnteStatus(fonnteToken)
    setFeedback({ type: 'ok', message: `Token Fonnte untuk Cabang ${currentBranch} berhasil disimpan di browser.` })
  }

  const handleLoadFonnteQR = async () => {
    setFonnteLoading(true)
    setFeedback(null)
    try {
      const res = await getDirectFonnteQR(fonnteToken, currentBranch)
      if (res.ok && res.qrDataUrl) {
        setFonnteQR(res.qrDataUrl)
        setFeedback({ type: 'ok', message: 'QR Code Fonnte berhasil dimuat. Silakan scan dengan WhatsApp.' })
      } else {
        setFeedback({ type: 'err', message: res.message || 'Gagal memuat QR Fonnte.' })
      }
    } catch (err: any) {
      setFeedback({ type: 'err', message: err?.message || 'Gagal menghubungi Fonnte QR API.' })
    } finally {
      setFonnteLoading(false)
    }
  }

  const handleConnectBaileys = async (force = false) => {
    setLoading(true)
    setFeedback(null)
    try {
      const headers = { 'Content-Type': 'application/json', ...getWaHeaders() }
      let res = await fetch(`/api/wa/connect?branch=${encodeURIComponent(currentBranch)}${force ? '&force=true' : ''}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ branch: currentBranch, force }),
      })
      if (res.status === 404) {
        res = await fetch(`/api/wa/bot-init`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ branchCode: currentBranch, force }),
        })
      }
      const data = await res.json()
      if (data.ok) {
        setFeedback({
          type: 'ok',
          message: force
            ? 'QR Code baru berhasil dibuat! Silakan scan di HP.'
            : 'Memulai sesi WhatsApp Baileys... Mohon tunggu QR Code muncul.',
        })
        if (data.qrDataUrl) {
          setStatusData(prev => ({
            ...prev,
            status: data.status || 'qr',
            qrDataUrl: data.qrDataUrl,
            connectedPhone: data.connectedPhone || null,
          }))
        } else {
          await fetchBaileysStatus()
        }
      } else {
        setFeedback({ type: 'err', message: data.message || data.error || 'Gagal memulai koneksi WhatsApp.' })
      }
    } catch (err: any) {
      setFeedback({ type: 'err', message: err?.message || 'Gagal menghubungi server.' })
    } finally {
      setLoading(false)
    }
  }

  const handleRefreshBaileysQR = () => handleConnectBaileys(true)

  const handleDisconnectBaileys = async () => {
    if (!confirm('Apakah Anda yakin ingin memutuskan sesi WhatsApp Baileys?')) return
    setLoading(true)
    setFeedback(null)
    try {
      const headers = { 'Content-Type': 'application/json', ...getWaHeaders() }
      let res = await fetch(`/api/wa/disconnect?branch=${encodeURIComponent(currentBranch)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ branch: currentBranch }),
      })
      if (res.status === 404) {
        res = await fetch(`/api/wa/bot-disconnect`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ branchCode: currentBranch }),
        })
      }
      const data = await res.json()
      if (data.ok) {
        setFeedback({ type: 'ok', message: 'Sesi WhatsApp Baileys berhasil diputuskan.' })
        await fetchBaileysStatus()
        await fetchHistory()
      } else {
        setFeedback({ type: 'err', message: data.message || data.error || 'Gagal memutuskan sesi WhatsApp.' })
      }
    } catch (err: any) {
      setFeedback({ type: 'err', message: err?.message || 'Gagal memutuskan sesi WhatsApp.' })
    } finally {
      setLoading(false)
    }
  }

  const isCurrentCloud = typeof window !== 'undefined' && (
    window.location.hostname.includes('vercel.app') ||
    (window.location.protocol === 'https:' && !window.location.hostname.includes('localhost') && !window.location.hostname.includes('127.0.0.1'))
  )

  const handleSendTest = async () => {
    if (!testPhone.trim()) {
      setFeedback({ type: 'err', message: 'Silakan isi nomor HP tujuan.' })
      return
    }


    if ((activeTab === 'fonnte' || isCurrentCloud) && !fonnteToken.trim()) {
      setFeedback({
        type: 'err',
        message: `Cabang ${currentBranch} belum memiliki API Key Fonnte. Silakan masukkan token Fonnte cabang Anda terlebih dahulu.`,
      })
      return
    }

    setSendingTest(true)
    setFeedback(null)

    try {
      if (activeTab === 'fonnte' || isCurrentCloud) {
        // Kirim langsung via Fonnte Cloud API
        const res = await sendDirectFonnteMessage(testPhone, testText, fonnteToken, currentBranch)
        if (res.ok) {
          setFeedback({ type: 'ok', message: `✅ Pesan berhasil dikirim via Fonnte Cloud ke ${testPhone}! Silakan cek WhatsApp penerima.` })
          fetchHistory()
        } else {
          setFeedback({ type: 'err', message: `❌ Gagal kirim Fonnte: ${res.error || 'Terjadi kesalahan.'}` })
        }
      } else {
        // Kirim via backend router / Baileys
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
      }
    } catch (err: any) {
      setFeedback({ type: 'err', message: `❌ Kesalahan jaringan: ${err?.message || err}` })
    } finally {
      setSendingTest(false)
    }
  }

  const isFonnteConnected = fonnteStatus?.device_status === 'connect' || (Boolean(fonnteToken) && fonnteStatus?.reason === 'rate limit')
  const isBaileysConnected = statusData.status === 'connected'

  return (
    <Modal
      title={`🤖 WhatsApp Gateway — Cabang ${currentBranch === 'HO' ? 'Kantor Pusat' : currentBranch}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Tutup
          </button>
          <span className="grow" />
          {activeTab === 'baileys' && (
            isBaileysConnected ? (
              <button className="btn ghost danger" onClick={handleDisconnectBaileys} disabled={loading}>
                Putuskan Sesi Baileys
              </button>
            ) : (
              <button className="btn primary" onClick={() => handleConnectBaileys(false)} disabled={loading || statusData.status === 'connecting'}>
                {statusData.status === 'connecting' ? '⏳ Menyiapkan QR...' : '🔗 Hubungkan Baileys'}
              </button>
            )
          )}
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Navigation Tabs */}
        <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
          <button
            className={`btn small ${activeTab === 'fonnte' ? 'primary' : 'ghost'}`}
            onClick={() => setActiveTab('fonnte')}
            style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
          >
            <span>☁️ Fonnte Cloud Gateway</span>
            {isFonnteConnected && (
              <span style={{ fontSize: 10, background: '#16a34a', color: '#fff', padding: '1px 6px', borderRadius: 10 }}>
                ONLINE
              </span>
            )}
          </button>
          <button
            className={`btn small ${activeTab === 'baileys' ? 'primary' : 'ghost'}`}
            onClick={() => setActiveTab('baileys')}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <span>💻 Baileys Server Lokal</span>
            {isBaileysConnected && (
              <span style={{ fontSize: 10, background: '#16a34a', color: '#fff', padding: '1px 6px', borderRadius: 10 }}>
                ONLINE
              </span>
            )}
          </button>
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

        {/* TAB 1: FONNTE CLOUD */}
        {activeTab === 'fonnte' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Status Card */}
            <div
              style={{
                padding: '14px 18px',
                borderRadius: 10,
                border: '1px solid',
                borderColor: isFonnteConnected ? '#16a34a' : '#eab308',
                background: isFonnteConnected ? 'rgba(34, 197, 94, 0.08)' : 'rgba(234, 179, 8, 0.08)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 28 }}>{isFonnteConnected ? '🟢' : '🟡'}</span>
                <div>
                  <div style={{ fontWeight: 750, fontSize: 14.5 }}>
                    {isFonnteConnected
                      ? `Fonnte Cloud Terhubung (${fonnteStatus?.name || 'Device'} — +${fonnteStatus?.device || ''})`
                      : 'Fonnte Cloud Terdaftar — Belum Scan QR'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                    Paket: <strong>{fonnteStatus?.package || 'Free (Rp 0)'}</strong> &bull; Kuota:{' '}
                    <strong>{fonnteStatus?.quota || '1000'} pesan/bulan</strong> &bull; Bebas Server / RDP!
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  className="btn ghost small"
                  onClick={() => fetchFonnteStatus()}
                  disabled={fonnteLoading}
                  title="Refresh status dari server Fonnte"
                >
                  {fonnteLoading ? '⏳...' : '🔄 Cek Status'}
                </button>
                {isFonnteConnected && (
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: '#16a34a',
                      background: 'rgba(22, 163, 74, 0.15)',
                      padding: '4px 10px',
                      borderRadius: 20,
                    }}
                  >
                    ✓ AKTIF OTOMATIS
                  </span>
                )}
              </div>
            </div>

            {/* Fonnte Token & Quick Links */}
            <div
              style={{
                padding: '12px 16px',
                background: 'var(--panel)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 12.5 }}>🔑 Token Fonnte Device:</span>
                <a
                  href="https://md.fonnte.com/"
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontSize: 12, color: 'var(--accent)', textDecoration: 'underline' }}
                >
                  Buka Dashboard Fonnte (Ganti Nomor / Scan QR) ↗
                </a>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="password"
                  className="input"
                  value={fonnteToken}
                  onChange={(e) => setFonnteTokenState(e.target.value)}
                  placeholder="Masukkan Token Fonnte..."
                  style={{ flex: 1, fontFamily: 'monospace', fontSize: 12.5 }}
                />
                <button className="btn ghost small" onClick={handleSaveFonnteToken} style={{ fontWeight: 700 }}>
                  💾 Simpan
                </button>
              </div>
            </div>

            {/* QR Code Section (If Disconnected) */}
            {!isFonnteConnected && (
              <div
                style={{
                  padding: 16,
                  borderRadius: 10,
                  border: '1px dashed #eab308',
                  background: 'var(--panel)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 10,
                  textAlign: 'center',
                }}
              >
                <div style={{ fontWeight: 750, fontSize: 13.5 }}>
                  📱 Scan QR Code untuk Menghubungkan WhatsApp ke Fonnte:
                </div>
                {fonnteQR ? (
                  <div style={{ background: '#fff', padding: 8, borderRadius: 8, display: 'inline-flex' }}>
                    <img src={fonnteQR} alt="Fonnte QR" style={{ width: 220, height: 220, display: 'block' }} />
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button className="btn primary small" onClick={handleLoadFonnteQR} disabled={fonnteLoading}>
                      {fonnteLoading ? 'Memuat QR...' : '📥 Tampilkan QR Code di Sini'}
                    </button>
                    <a href="https://md.fonnte.com/" target="_blank" rel="noreferrer" className="btn ghost small">
                      Buka Web Fonnte untuk Scan ↗
                    </a>
                  </div>
                )}
                <div style={{ fontSize: 12, color: 'var(--muted)', maxWidth: 440 }}>
                  Buka WhatsApp di HP &gt; Menu Titik Tiga (⋮) &gt; <strong>Perangkat Tertaut</strong> &gt;{' '}
                  <strong>Tautkan Perangkat</strong> &gt; Scan QR di atas.
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: BAILEYS LOCAL */}
        {activeTab === 'baileys' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Status Card */}
            <div
              style={{
                padding: '14px 18px',
                borderRadius: 10,
                border: '1px solid',
                borderColor: isBaileysConnected ? '#16a34a' : statusData.status === 'qr' ? '#eab308' : 'var(--border)',
                background: isBaileysConnected
                  ? 'rgba(34, 197, 94, 0.08)'
                  : statusData.status === 'qr'
                    ? 'rgba(234, 179, 8, 0.08)'
                    : 'var(--panel-2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 28 }}>
                  {isBaileysConnected ? '🟢' : statusData.status === 'qr' ? '🟡' : statusData.status === 'connecting' ? '⏳' : '⚪'}
                </span>
                <div>
                  <div style={{ fontWeight: 750, fontSize: 14.5 }}>
                    {isBaileysConnected
                      ? `Bot Baileys Lokal Terhubung (${statusData.connectedPhone || 'Online'})`
                      : statusData.status === 'qr'
                        ? 'Menunggu Scan QR Code'
                        : 'Bot Baileys Lokal Belum Terhubung'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                    Berjalan di background Node.js server laptop/Windows Server lokal.
                  </div>
                </div>
              </div>

              <div>
                {!isBaileysConnected && statusData.status !== 'qr' && (
                  <button className="btn primary small" onClick={() => handleConnectBaileys(false)} disabled={loading}>
                    🔗 Mulai Koneksi
                  </button>
                )}
              </div>
            </div>

            {/* QR Code Section for Baileys */}
            {statusData.status === 'qr' && statusData.qrDataUrl && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: 20,
                  background: 'var(--panel)',
                  borderRadius: 12,
                  border: '2px dashed #eab308',
                  gap: 12,
                }}
              >
                <div style={{ background: '#ffffff', padding: 8, borderRadius: 8 }}>
                  <img src={statusData.qrDataUrl} alt="Scan WhatsApp QR" style={{ width: 220, height: 220, display: 'block' }} />
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'center', maxWidth: 360 }}>
                  Buka WhatsApp di HP &gt; Menu Titik Tiga (⋮) &gt; <strong>Perangkat Tertaut</strong> &gt; <strong>Tautkan Perangkat</strong>.
                </div>
                <button
                  type="button"
                  className="btn small"
                  onClick={handleRefreshBaileysQR}
                  disabled={loading}
                  style={{
                    fontWeight: 750,
                    fontSize: 12.5,
                    padding: '7px 16px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <span>🔄</span>
                  <span>{loading ? 'Membuat QR Baru...' : 'Refresh QR Code Baru'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Uji Coba Kirim Pesan Section */}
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
            <span>
              Uji Coba Kirim Pesan WhatsApp ({activeTab === 'fonnte' ? 'Fonnte Cloud' : 'Baileys Server'}):
            </span>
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
                placeholder={currentBranch === 'PLB' ? WA_ADMIN.display : 'Contoh: 08123456789'}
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
              {sendingTest ? 'Mengirim...' : '🚀 Kirim Pesan Uji Coba ke WhatsApp'}
            </button>
          </div>
        </div>

        {/* History Log */}
        <div>
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              marginBottom: 8,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>📜 Riwayat Pesan Terkirim Hari Ini ({history.length}):</span>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <button className="btn ghost small" onClick={fetchHistory} style={{ fontSize: 11, padding: '2px 8px' }}>
                🔄 Refresh
              </button>
              {history.length > 0 && (
                <button
                  className="btn ghost danger small"
                  onClick={async () => {
                    if (!confirm('Hapus semua riwayat pesan WhatsApp hari ini?')) return
                    try {
                      await fetch(`/api/wa/history?branch=${encodeURIComponent(currentBranch)}`, { method: 'DELETE' })
                      setHistory([])
                      setFeedback({ type: 'ok', message: 'Riwayat pesan WhatsApp berhasil dibersihkan.' })
                    } catch {
                      setHistory([])
                    }
                  }}
                  style={{ fontSize: 11, padding: '2px 8px', fontWeight: 700 }}
                  title="Hapus riwayat pesan hari ini"
                >
                  🗑️ Hapus
                </button>
              )}
            </div>
          </div>

          {history.length === 0 ? (
            <div
              style={{
                padding: 16,
                textAlign: 'center',
                background: 'var(--panel-2)',
                borderRadius: 8,
                color: 'var(--muted)',
                fontSize: 12,
              }}
            >
              Belum ada riwayat pesan yang terkirim hari ini.
            </div>
          ) : (
            <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table className="table" style={{ fontSize: 11.5, width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: 110 }}>Waktu</th>
                    <th style={{ width: 130 }}>Penerima</th>
                    <th>Task / Pesan</th>
                    <th style={{ width: 90 }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h, i) => (
                    <tr key={i}>
                      <td className="faint" style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                        {formatTime24(h.timestamp)}
                      </td>
                      <td style={{ fontWeight: 650 }}>{h.recipientPhone}</td>
                      <td>
                        {h.taskTitle && <strong style={{ display: 'block', color: 'var(--accent)' }}>{h.taskTitle}</strong>}
                        <span
                          className="faint"
                          style={{
                            display: 'block',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            maxWidth: 280,
                          }}
                        >
                          {h.text}
                        </span>
                      </td>
                      <td>
                        {h.status === 'sent' ? (
                          <span style={{ color: 'var(--good)', fontWeight: 700 }}>✓ Terkirim</span>
                        ) : (
                          <span style={{ color: 'var(--danger)', fontWeight: 700 }} title={h.error}>
                            ✕ Gagal
                          </span>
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
