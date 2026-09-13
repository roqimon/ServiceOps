import React, { useState } from 'react'
import { useAuth } from '../auth'

interface Props {
  onOpenAdminLogin: () => void
}

export function MaintenanceScreen({ onOpenAdminLogin }: Props) {
  const { maintenanceMessage, refreshMaintenanceStatus } = useAuth()
  const [checking, setChecking] = useState(false)

  const handleCheckAgain = async () => {
    setChecking(true)
    try {
      await refreshMaintenanceStatus()
    } finally {
      setTimeout(() => setChecking(false), 600)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 900,
        background: 'var(--bg, #0b0f17)',
        color: 'var(--text, #f1f5f9)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
        overflowY: 'auto',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 540,
          background: 'var(--panel, rgba(30, 41, 59, 0.7))',
          backdropFilter: 'blur(16px)',
          border: '1px solid var(--border, rgba(255, 255, 255, 0.1))',
          borderRadius: 20,
          padding: '36px 32px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5), 0 0 30px rgba(234, 179, 8, 0.1)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
        }}
      >
        {/* Glowing Status Icon */}
        <div
          style={{
            width: 72,
            height: 72,
            borderRadius: '50%',
            background: 'rgba(239, 68, 68, 0.15)',
            border: '2px solid rgba(239, 68, 68, 0.4)',
            color: '#ef4444',
            display: 'grid',
            placeItems: 'center',
            fontSize: 34,
            marginBottom: 20,
            boxShadow: '0 0 24px rgba(239, 68, 68, 0.25)',
          }}
        >
          🔒
        </div>

        {/* Status Tag */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 12px',
            borderRadius: 20,
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            color: '#f87171',
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            marginBottom: 16,
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#ef4444', display: 'inline-block' }} />
          Status: Token Akses Expired
        </div>

        {/* Heading */}
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 12px', color: 'var(--text, #f8fafc)' }}>
          Aplikasi Sedang Down (Token Expired)
        </h1>

        {/* Message */}
        <p
          style={{
            fontSize: 14.5,
            lineHeight: 1.65,
            color: 'var(--muted, #94a3b8)',
            margin: '0 0 24px',
            maxWidth: 460,
          }}
        >
          {maintenanceMessage ||
            'Aplikasi sedang down karena token akses API telah expired dan kuota sistem gratis telah habis. Seluruh layanan cabang dihentikan sementara sampai lisensi diperbarui. Silakan lakukan perpanjangan token melalui https://opencode.ai/go'}
        </p>

        {/* Action Buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: 340 }}>
          <a
            href="https://opencode.ai/go"
            target="_blank"
            rel="noopener noreferrer"
            className="btn primary"
            style={{
              padding: '12px 20px',
              fontSize: 14,
              fontWeight: 750,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              textDecoration: 'none',
              borderRadius: 8,
              background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
              boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
            }}
          >
            🚀 Perpanjang Token di opencode.ai/go ↗
          </a>

          <button
            type="button"
            className="btn ghost"
            onClick={handleCheckAgain}
            disabled={checking}
            style={{
              padding: '10px 16px',
              fontSize: 13,
              fontWeight: 650,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              border: '1px solid var(--border, rgba(255, 255, 255, 0.15))',
            }}
          >
            {checking ? '⏳ Memeriksa Server...' : '🔄 Cek Status Token / Server'}
          </button>

          <button
            type="button"
            className="btn ghost"
            onClick={onOpenAdminLogin}
            style={{
              padding: '8px 14px',
              fontSize: 12,
              color: 'var(--faint, #64748b)',
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              marginTop: 4,
            }}
          >
            🔐 Login Super User (roqimon)
          </button>
        </div>

        {/* Footer Note */}
        <div style={{ marginTop: 24, fontSize: 11.5, color: 'var(--faint, #64748b)' }}>
          Hubungi Head Office (HO) jika Anda membutuhkan informasi lebih lanjut mengenai token lisensi ini.
        </div>
      </div>
    </div>
  )
}
