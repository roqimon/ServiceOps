import { useState, useEffect } from 'react'
import { Modal } from './Modal'
import { notify } from '../export'
import { safeGetItem, safeSetItem } from '../utils/storage'

interface Props {
  onClose: () => void
}

export function WifiAccessModal({ onClose }: Props) {
  const isCurrentCloud = typeof window !== 'undefined' && (
    window.location.hostname.includes('vercel.app') ||
    (window.location.protocol === 'https:' && !window.location.hostname.includes('localhost') && !window.location.hostname.includes('127.0.0.1'))
  )
  const [serverTarget, setServerTarget] = useState<'local' | 'cloud'>(() => {
    if (isCurrentCloud) return 'cloud'
    return (safeGetItem('serviceops:wifi_server_target', 'local') as 'local' | 'cloud') || 'local'
  })
  const [hostIp, setHostIp] = useState<string>('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    // Ambil IP host server dari backend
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

  const displayIp = hostIp || (typeof window !== 'undefined' && window.location.hostname && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1' ? window.location.hostname : '10.133.20.96')
  const port = typeof window !== 'undefined' && window.location.port ? window.location.port : '5174'
  const localUrl = `http://${displayIp}:${port}/`
  const cloudUrl = isCurrentCloud && typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://service-ops-ten.vercel.app/'
  const fullUrl = serverTarget === 'cloud' ? cloudUrl : localUrl
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(fullUrl)}`

  const handleCopy = () => {
    try {
      navigator.clipboard.writeText(fullUrl)
      setCopied(true)
      notify(serverTarget === 'cloud' ? 'Link URL Cloud (Vercel) berhasil disalin!' : 'Link URL WiFi Kantor berhasil disalin!')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      notify('Gagal menyalin link', 'err')
    }
  }

  return (
    <Modal title="📱 Akses Smartphone via WiFi & Cloud" onClose={onClose} width={520}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Status Server Saat Ini */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px',
            borderRadius: 'var(--radius)',
            background: 'var(--panel-2)',
            border: '1px solid var(--border)',
            fontSize: 12,
          }}
        >
          <span style={{ color: 'var(--muted)' }}>Lokasi web saat ini:</span>
          <span
            style={{
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 12,
              background: isCurrentCloud ? 'rgba(59, 130, 246, 0.15)' : 'rgba(16, 185, 129, 0.15)',
              color: isCurrentCloud ? '#3b82f6' : '#10b981',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            ● {isCurrentCloud ? 'Vercel Cloud Online' : 'Laptop Host (Localhost)'}
          </span>
        </div>

        {/* Pilihan Server Target */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
            Pilih Target Akses Smartphone:
          </span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              className={`btn small ${serverTarget === 'local' ? 'primary' : 'ghost'}`}
              onClick={() => {
                setServerTarget('local')
                safeSetItem('serviceops:wifi_server_target', 'local')
              }}
              style={{
                justifyContent: 'center',
                fontWeight: 700,
                padding: '8px 10px',
                fontSize: 12,
                borderRadius: 8,
              }}
            >
              🏠 WiFi Kantor (Localhost)
            </button>
            <button
              type="button"
              className={`btn small ${serverTarget === 'cloud' ? 'primary' : 'ghost'}`}
              onClick={() => {
                setServerTarget('cloud')
                safeSetItem('serviceops:wifi_server_target', 'cloud')
              }}
              style={{
                justifyContent: 'center',
                fontWeight: 700,
                padding: '8px 10px',
                fontSize: 12,
                borderRadius: 8,
              }}
            >
              ☁️ Cloud Vercel (Online)
            </button>
          </div>
        </div>

        {/* QR Code & Link URL Section */}
        <div
          style={{
            display: 'flex',
            gap: 16,
            alignItems: 'center',
            padding: '14px',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius)',
          }}
        >
          {/* QR Code */}
          <div
            style={{
              width: 125,
              height: 125,
              padding: 5,
              background: '#ffffff',
              borderRadius: 8,
              boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <img
              src={qrUrl}
              alt="Scan QR Code"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              loading="lazy"
            />
          </div>

          {/* URL & Action */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 750,
                  padding: '2px 7px',
                  borderRadius: 4,
                  background: serverTarget === 'cloud' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                  color: serverTarget === 'cloud' ? '#3b82f6' : '#10b981',
                }}
              >
                {serverTarget === 'cloud' ? '☁️ Vercel Cloud' : '🏠 WiFi Kantor'}
              </span>
              <span className="small muted" style={{ fontSize: 11 }}>
                {serverTarget === 'cloud' ? 'Buka via internet HP:' : 'Buka via WiFi kantor:'}
              </span>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 10px',
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
                overflow: 'hidden',
              }}
            >
              <code style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)', userSelect: 'all', wordBreak: 'break-all' }}>
                {fullUrl}
              </code>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn primary small"
                onClick={handleCopy}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <span>{copied ? '✓' : '📋'}</span>
                <span>{copied ? 'Tersalin!' : 'Salin URL'}</span>
              </button>
              <a
                href={fullUrl}
                target="_blank"
                rel="noreferrer"
                className="btn ghost small"
                style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <span>🔗</span>
                <span>Buka Web</span>
              </a>
            </div>
          </div>
        </div>

        {/* Step-by-Step Instructions */}
        <div style={{ fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontWeight: 700, color: 'var(--text)' }}>Petunjuk Penggunaan:</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span style={{ fontWeight: 700, color: 'var(--accent)' }}>1.</span>
            <span>
              {serverTarget === 'cloud'
                ? 'Smartphone dapat menggunakan jaringan internet apa saja (paket data seluler 4G/5G atau WiFi mana pun).'
                : 'Sambungkan smartphone ke jaringan <strong>WiFi kantor yang sama</strong> dengan laptop host ini.'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span style={{ fontWeight: 700, color: 'var(--accent)' }}>2.</span>
            <span>Arahkan kamera HP ke QR Code di atas, ATAU buka browser Chrome / Safari lalu akses tautan tersebut.</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span style={{ fontWeight: 700, color: 'var(--accent)' }}>3.</span>
            <span>
              {serverTarget === 'cloud'
                ? 'Data tersinkronisasi otomatis secara <strong>cloud real-time</strong> melalui database Supabase.'
                : 'Aplikasi siap digunakan secara offline intranet tanpa memotong kuota internet.'}
            </span>
          </div>
        </div>

        {/* Troubleshooting Firewall Note Khusus Localhost */}
        {serverTarget === 'local' && (
          <div
            style={{
              fontSize: 11.5,
              color: 'var(--muted)',
              padding: '9px 12px',
              background: 'var(--panel-2)',
              borderRadius: 'var(--radius-sm)',
              border: '1px dashed var(--border)',
              lineHeight: 1.45,
            }}
          >
            💡 <strong>Tips Troubleshooting WiFi:</strong> Jika di HP muncul <em>"Situs tidak dapat dijangkau"</em>, buka folder aplikasi di laptop dan klik ganda <strong><code>Akses_HP_WiFi.bat</code></strong>, lalu pilih menu <strong>[2]</strong> untuk membuka izin port di Windows Firewall.
          </div>
        )}
      </div>
    </Modal>
  )
}
