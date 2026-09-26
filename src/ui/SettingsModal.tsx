import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Modal } from './Modal'
import { useAuth } from '../auth'
import { useTheme } from '../theme'
import { notify, copyText } from '../export'
import { IconCopy, IconSun, IconMoon } from './Icons'
import { safeGetItem, safeSetItem } from '../utils/storage'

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

  const isCurrentCloud = typeof window !== 'undefined' && (
    (window.location.protocol === 'https:' && !window.location.hostname.includes('localhost') && !window.location.hostname.includes('127.0.0.1'))
  )

  const [serverTarget, setServerTarget] = useState<'local' | 'cloud'>(() => {
    const saved = safeGetItem('serviceops:wifi_server_target', '')
    if (saved === 'local' || saved === 'cloud') return saved
    return isCurrentCloud ? 'cloud' : 'local'
  })

  const displayIp = hostIp || (typeof window !== 'undefined' ? window.location.hostname : '10.133.20.96')
  const port = typeof window !== 'undefined' && window.location.port ? window.location.port : '5174'
  const localUrl = `http://${displayIp}:${port}/`
  const cloudUrl = isCurrentCloud && typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://bpservice.biz.id/'
  const fullUrl = serverTarget === 'cloud' ? cloudUrl : localUrl
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(fullUrl)}`

  const handleCopy = () => {
    copyText(fullUrl, 'Link URL berhasil disalin!')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handlePinSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!pin) {
      setPinError('Silakan masukkan PIN')
      return
    }
    setPinError('')
    const res = await login(pin)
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

            {canEdit && (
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
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <strong style={{ fontSize: 14 }}>📱 Barcode &amp; Akses HP</strong>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: 12,
                    background: isCurrentCloud ? 'rgba(59, 130, 246, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                    color: isCurrentCloud ? '#3b82f6' : '#10b981',
                    border: isCurrentCloud ? '1px solid rgba(59, 130, 246, 0.25)' : '1px solid rgba(16, 185, 129, 0.25)',
                  }}
                >
                  {isCurrentCloud ? 'Server: Online (bpservice.biz.id)' : 'Server: Laptop Host Localhost'}
                </span>
              </div>
              <span style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginTop: 2 }}>
                Buka aplikasi dari HP via WiFi kantor atau Server Online (bpservice.biz.id)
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

          {/* Toggle Target Server */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              onClick={() => {
                setServerTarget('local')
                safeSetItem('serviceops:wifi_server_target', 'local')
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '7px 10px',
                borderRadius: 'var(--radius-sm)',
                border: serverTarget === 'local' ? '2px solid var(--accent)' : '1px solid var(--border)',
                background: serverTarget === 'local' ? 'var(--accent-subtle, rgba(37,99,235,0.08))' : 'var(--panel-2)',
                color: serverTarget === 'local' ? 'var(--accent)' : 'var(--text)',
                fontWeight: serverTarget === 'local' ? 700 : 500,
                cursor: 'pointer',
                fontSize: 11.5,
                transition: 'all 0.15s ease',
              }}
            >
              <span>🏠 WiFi Kantor</span>
              {serverTarget === 'local' && <span>✓</span>}
            </button>

            <button
              type="button"
              onClick={() => {
                setServerTarget('cloud')
                safeSetItem('serviceops:wifi_server_target', 'cloud')
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '7px 10px',
                borderRadius: 'var(--radius-sm)',
                border: serverTarget === 'cloud' ? '2px solid var(--accent)' : '1px solid var(--border)',
                background: serverTarget === 'cloud' ? 'var(--accent-subtle, rgba(37,99,235,0.08))' : 'var(--panel-2)',
                color: serverTarget === 'cloud' ? 'var(--accent)' : 'var(--text)',
                fontWeight: serverTarget === 'cloud' ? 700 : 500,
                cursor: 'pointer',
                fontSize: 11.5,
                transition: 'all 0.15s ease',
              }}
            >
              <span>☁️ Server Online</span>
              {serverTarget === 'cloud' && <span>✓</span>}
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
                width: 95,
                height: 95,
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

            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                {serverTarget === 'cloud'
                  ? 'Scan barcode atau buka via browser HP / internet:'
                  : 'Scan barcode via WiFi kantor yang sama:'}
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
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
                <a
                  href={fullUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn small ghost"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    padding: '3px 8px',
                    textDecoration: 'none',
                  }}
                >
                  <span>🔗</span>
                  <span>Buka Web</span>
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* 4. WHATSAPPS (Hanya untuk User yang Sudah Login / Editor) */}
        {canEdit && (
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
                Status Baileys lokal, scan QR code, dan auto-alert pengingat servis saat jam kerja.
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
        )}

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
              <strong style={{ fontSize: 14 }}>💬 Kotak Saran</strong>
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
