import { useState, useEffect } from 'react'
import { Modal } from './Modal'
import { notify } from '../export'

interface Props {
  onClose: () => void
}

export function WifiAccessModal({ onClose }: Props) {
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

  const displayIp = hostIp || (typeof window !== 'undefined' ? window.location.hostname : '10.133.20.96')
  const port = typeof window !== 'undefined' && window.location.port ? window.location.port : '5174'
  const fullUrl = `http://${displayIp}:${port}/`
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(fullUrl)}`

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

  return (
    <Modal title="📱 Akses dari HP / Laptop Lain (WiFi Kantor)" onClose={onClose} width={520}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Banner Petunjuk Singkat */}
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius)',
            background: 'var(--accent-subtle, rgba(59, 130, 246, 0.08))',
            border: '1px solid var(--accent-border, rgba(59, 130, 246, 0.25))',
            fontSize: 13,
            lineHeight: 1.5,
          }}
        >
          <strong>Koneksi Tanpa Kabel:</strong> Anda dapat membuka ServiceOps di smartphone (Android / iPhone) atau laptop rekan kerja yang terhubung di <strong>WiFi kantor yang sama</strong>.
        </div>

        {/* QR Code & Link URL Section */}
        <div
          style={{
            display: 'flex',
            gap: 18,
            alignItems: 'center',
            padding: '16px',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius)',
          }}
        >
          {/* QR Code */}
          <div
            style={{
              width: 130,
              height: 130,
              padding: 6,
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
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="small muted" style={{ fontWeight: 650 }}>
              Scan QR Code di samping menggunakan kamera HP, atau ketik alamat:
            </span>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 10px',
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <code style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent)', userSelect: 'all' }}>
                {fullUrl}
              </code>
            </div>
            <button
              type="button"
              className="btn primary small"
              onClick={handleCopy}
              style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <span>{copied ? '✓' : '📋'}</span>
              <span>{copied ? 'Tersalin!' : 'Salin Alamat URL'}</span>
            </button>
          </div>
        </div>

        {/* Step-by-Step Instructions */}
        <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontWeight: 700, marginBottom: 2 }}>Langkah Penggunaan:</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span style={{ fontWeight: 700, color: 'var(--accent)' }}>1.</span>
            <span>Sambungkan HP ke <strong>WiFi kantor yang sama</strong> dengan laptop ini.</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span style={{ fontWeight: 700, color: 'var(--accent)' }}>2.</span>
            <span>Buka kamera HP lalu arahkan ke QR Code di atas, ATAU buka Chrome/Safari lalu ketik <code>{fullUrl}</code>.</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span style={{ fontWeight: 700, color: 'var(--accent)' }}>3.</span>
            <span>Semua data tersinkronisasi otomatis secara <strong>real-time</strong> antara laptop dan HP.</span>
          </div>
        </div>

        {/* Troubleshooting Firewall Note */}
        <div
          style={{
            fontSize: 12,
            color: 'var(--muted)',
            padding: '10px 12px',
            background: 'var(--panel-2)',
            borderRadius: 'var(--radius-sm)',
            border: '1px dashed var(--border)',
            lineHeight: 1.45,
          }}
        >
          💡 <strong>Tips Troubleshooting:</strong> Jika di HP muncul <em>"Situs tidak dapat dijangkau"</em>, buka folder <code>D:\Apps\</code> di laptop dan klik ganda <strong><code>Akses_HP_WiFi.bat</code></strong>, lalu pilih menu <strong>[2]</strong> untuk mengizinkan port di Windows Firewall.
        </div>
      </div>
    </Modal>
  )
}
