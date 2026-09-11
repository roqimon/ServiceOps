import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Modal } from './Modal'
import { useAuth } from '../auth'
import { useTheme } from '../theme'
import { notify } from '../export'
import { IconCopy, IconSun, IconMoon } from './Icons'

interface Props {
  onClose: () => void
  onOpenFeedback: () => void
  onOpenWifiModal: () => void
}

export function SettingsModal({ onClose, onOpenFeedback, onOpenWifiModal }: Props) {
  const navigate = useNavigate()
  const { canEdit, isHost, login, logout } = useAuth()
  const { theme, setTheme } = useTheme()

  // Host IP for WiFi Barcode
  const [hostIp, setHostIp] = useState<string>('')
  const [copied, setCopied] = useState(false)

  // PIN entry state inside settings
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')
  const [showNumpad, setShowNumpad] = useState(false)

  useEffect(() => {
    fetch('/api/db-meta')
      .then((r) => r.json())
      .then((data) => {
        if (data?.hostIp && data.hostIp !== '127.0.0.1') {
          setHostIp(data.hostIp)
        } else if (window.location.hostname && window.location.hostname !== 'localhost') {
          setHostIp(window.location.hostname)
        } else {
          setHostIp('10.133.20.96')
        }
      })
      .catch(() => {
        setHostIp(window.location.hostname || '10.133.20.96')
      })
  }, [])

  const displayIp = hostIp || (typeof window !== 'undefined' ? window.location.hostname : '10.133.20.96')
  const port = typeof window !== 'undefined' && window.location.port ? window.location.port : '5174'
  const fullUrl = `http://${displayIp}:${port}/`
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(fullUrl)}`

  const handleCopy = () => {
    try {
      navigator.clipboard.writeText(fullUrl)
      setCopied(true)
      notify('Link URL berhasil disalin!')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      notify('Gagal menyalin link', 'err')
    }
  }

  const handlePinSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!pin) {
      setPinError('Silakan masukkan PIN')
      return
    }
    const res = login(pin)
    if (res.ok) {
      notify('Berhasil masuk sebagai Editor!')
      setPin('')
      setPinError('')
      setShowNumpad(false)
    } else {
      setPinError(res.error || 'PIN salah')
      setPin('')
    }
  }

  const handleKeypadPress = (val: string) => {
    setPinError('')
    if (val === 'CLEAR') {
      setPin('')
    } else if (val === 'BACK') {
      setPin((p) => p.slice(0, -1))
    } else {
      if (pin.length < 8) {
        setPin((p) => p + val)
      }
    }
  }

  return (
    <Modal title="⚙️ Pengaturan Aplikasi" onClose={onClose} width={540}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* 1. HAK AKSES & MODE EDITOR */}
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            background: 'var(--panel)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 18 }}>{canEdit ? '👑' : '🔒'}</span>
              <div>
                <strong style={{ fontSize: 14, display: 'block' }}>
                  {canEdit ? 'Hak Akses: Mode Editor' : 'Hak Akses: Mode Lihat (Viewer)'}
                </strong>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {canEdit
                    ? isHost
                      ? 'Laptop Host Utama (Izin edit aktif otomatis)'
                      : 'Perangkat ini memiliki izin untuk menambah, mengedit, & hapus data.'
                    : 'Perangkat ini hanya bisa melihat data (terkunci dari pengeditan).'}
                </span>
              </div>
            </div>

            {canEdit && !isHost && (
              <button
                type="button"
                className="btn ghost small"
                onClick={() => {
                  logout()
                  notify('Keluar dari Mode Editor')
                }}
                style={{ color: 'var(--danger)', borderColor: 'var(--danger-border, rgba(239,68,68,0.3))' }}
              >
                🚪 Keluar Editor
              </button>
            )}
          </div>

          {!canEdit && (
            <div
              style={{
                marginTop: 4,
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'rgba(234, 179, 8, 0.08)',
                border: '1px solid rgba(234, 179, 8, 0.25)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 12, color: 'var(--warn, #eab308)', fontWeight: 600 }}>
                🔑 Ingin mengedit data? Masukkan PIN Editor di bawah:
              </div>

              {pinError && (
                <div style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 600 }}>
                  ⚠️ {pinError}
                </div>
              )}

              <form onSubmit={handlePinSubmit} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="password"
                  className="input small"
                  placeholder="PIN Editor"
                  value={pin}
                  onChange={(e) => {
                    setPinError('')
                    setPin(e.target.value)
                  }}
                  inputMode="numeric"
                  style={{ width: 130, letterSpacing: 4, textAlign: 'center', fontWeight: 700 }}
                />
                <button type="submit" className="btn primary small">
                  Buka Izin
                </button>
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => setShowNumpad((v) => !v)}
                  title="Tampilkan Keypad Angka"
                >
                  {showNumpad ? 'Tutup Keypad' : '🔢 Keypad'}
                </button>
              </form>

              {showNumpad && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 6,
                    maxWidth: 240,
                    margin: '6px 0 2px',
                  }}
                >
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleKeypadPress(k === 'C' ? 'CLEAR' : k === '⌫' ? 'BACK' : k)}
                      style={{
                        padding: '8px 0',
                        fontSize: 14,
                        fontWeight: 650,
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border)',
                        background: k === 'C' ? 'rgba(239, 68, 68, 0.1)' : 'var(--panel)',
                        color: k === 'C' ? 'var(--danger)' : 'var(--text)',
                        cursor: 'pointer',
                      }}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 2. TEMA TAMPILAN */}
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            background: 'var(--panel)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <strong style={{ fontSize: 14, display: 'block' }}>🌓 Tema Tampilan</strong>
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                Pilih tampilan mode terang atau gelap sesuai kenyamanan mata
              </span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button
              type="button"
              onClick={() => setTheme('light')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                border: theme === 'light' ? '2px solid var(--accent)' : '1px solid var(--border)',
                background: theme === 'light' ? 'var(--accent-subtle, rgba(59, 130, 246, 0.1))' : 'var(--panel-2)',
                color: theme === 'light' ? 'var(--accent)' : 'var(--text)',
                fontWeight: theme === 'light' ? 700 : 500,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <IconSun size={18} />
              <span>Mode Terang</span>
              {theme === 'light' && <span style={{ fontSize: 12, marginLeft: 2 }}>✓</span>}
            </button>

            <button
              type="button"
              onClick={() => setTheme('dark')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                border: theme === 'dark' ? '2px solid var(--accent)' : '1px solid var(--border)',
                background: theme === 'dark' ? 'var(--accent-subtle, rgba(59, 130, 246, 0.1))' : 'var(--panel-2)',
                color: theme === 'dark' ? 'var(--accent)' : 'var(--text)',
                fontWeight: theme === 'dark' ? 700 : 500,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <IconMoon size={18} />
              <span>Mode Gelap</span>
              {theme === 'dark' && <span style={{ fontSize: 12, marginLeft: 2 }}>✓</span>}
            </button>
          </div>
        </div>

        {/* 3. BARCODE & AKSES HP / WIFI */}
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            background: 'var(--panel)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <strong style={{ fontSize: 14, display: 'block' }}>📱 Barcode &amp; Akses HP (WiFi)</strong>
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                Buka aplikasi dari HP / Laptop lain yang terhubung ke WiFi kantor yang sama
              </span>
            </div>
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                onClose()
                onOpenWifiModal()
              }}
              style={{ fontSize: 11, padding: '4px 8px' }}
            >
              Panduan Lengkap ↗
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              gap: 14,
              alignItems: 'center',
              padding: 10,
              background: 'var(--panel-2)',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border)',
            }}
          >
            {/* Direct QR Code Thumbnail */}
            <div
              style={{
                width: 90,
                height: 90,
                padding: 4,
                background: '#ffffff',
                borderRadius: 6,
                boxShadow: '0 1px 4px rgba(0,0,0,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <img
                src={qrUrl}
                alt="Barcode WiFi"
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                loading="lazy"
              />
            </div>

            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                Scan barcode dengan kamera HP atau buka tautan:
              </div>
              <div
                style={{
                  fontFamily: 'monospace',
                  fontSize: 12,
                  fontWeight: 650,
                  color: 'var(--accent)',
                  wordBreak: 'break-all',
                }}
              >
                {fullUrl}
              </div>
              <div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="btn small"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    padding: '3px 10px',
                  }}
                >
                  <IconCopy size={13} />
                  <span>{copied ? 'Tersalin ✓' : 'Salin URL Link'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 4. WHATSAPPS */}
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            background: 'var(--panel)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <strong style={{ fontSize: 14 }}>🤖 WhatsApps</strong>
              <span
                style={{
                  fontSize: 10.5,
                  padding: '2px 7px',
                  borderRadius: 4,
                  background: 'rgba(34, 197, 94, 0.15)',
                  color: '#10b981',
                  fontWeight: 700,
                }}
              >
                100% Gratis &amp; Otomatis
              </span>
            </div>
            <span style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginTop: 2 }}>
              Status Baileys lokal, scan QR code, dan auto-alert pengingat MOM saat jam kerja.
            </span>
          </div>

          <button
            type="button"
            className="btn ghost small"
            onClick={() => {
              onClose()
              navigate('/settings?tab=whatsapp')
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, fontWeight: 700 }}
          >
            <span>Buka WhatsApps ↗</span>
          </button>
        </div>

        {/* 5. KOTAK SARAN & TEMUAN BUG */}
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            background: 'var(--panel)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <strong style={{ fontSize: 14 }}>💡 Kotak Saran &amp; Temuan Bug</strong>
              <span
                style={{
                  display: 'inline-block',
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: 'var(--accent)',
                }}
              />
            </div>
            <span style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginTop: 2 }}>
              Kirim masukan, permintaan fitur baru, atau laporkan kendala sistem.
            </span>
          </div>

          <button
            type="button"
            className="btn primary small"
            onClick={() => {
              onClose()
              onOpenFeedback()
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
          >
            <span>✍️ Tulis Saran</span>
          </button>
        </div>

      </div>
    </Modal>
  )
}
