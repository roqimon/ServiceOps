import React, { useState } from 'react'
import { Modal } from './Modal'
import { KNOWN_BRANCHES, getBranchByCode } from '../supabase'
import { useAuth } from '../auth'

interface Props {
  open: boolean
  onClose: () => void
}

export function BranchSwitchModal({ open, onClose }: Props) {
  const { currentBranch, branchName, switchBranchWithCredentials, switchBranchAsViewer, canEdit, logout } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  if (!open) return null

  // Mode 1: Masuk sebagai Peninjau (Read-Only) tanpa password
  const handleSwitchViewer = async () => {
    setError('')
    const u = (username.trim() || currentBranch).toUpperCase()
    const targetBranch = getBranchByCode(u)
    if (!targetBranch && u !== 'HO') {
      setError('Silakan pilih atau ketik kode cabang yang valid terlebih dahulu.')
      return
    }

    setLoading(true)
    try {
      const res = await switchBranchAsViewer(u)
      if (res.ok) {
        setUsername('')
        setPassword('')
        onClose()
      } else {
        setError(res.error || `Gagal memuat data cabang ${u}.`)
      }
    } catch (err: any) {
      setError(String(err?.message || err))
    } finally {
      setLoading(false)
    }
  }

  // Mode 2: Masuk sebagai Editor dengan password cabang
  const handleSwitchEditor = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    const u = (username.trim() || currentBranch).toUpperCase()
    const p = password.trim()

    if (!u) {
      setError('Silakan masukkan username atau kode cabang.')
      return
    }
    if (!p) {
      setError('Silakan masukkan password untuk hak akses Editor.')
      return
    }

    setLoading(true)

    try {
      const res = await switchBranchWithCredentials(u, p)
      if (res.ok) {
        setUsername('')
        setPassword('')
        onClose()
      } else {
        setError(res.error || 'Username atau password salah.')
      }
    } catch (err: any) {
      setError(String(err?.message || err))
    } finally {
      setLoading(false)
    }
  }

  const handleSelectQuickBranch = (code: string) => {
    setUsername(code)
    setError('')
  }

  const targetCode = (username.trim() || currentBranch).toUpperCase()
  const targetInfo = getBranchByCode(targetCode)

  return (
    <Modal
      onClose={onClose}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              width: 34,
              height: 34,
              display: 'grid',
              placeItems: 'center',
              borderRadius: 10,
              background: 'linear-gradient(135deg, var(--accent), #7c3aed)',
              color: '#fff',
              fontSize: 17,
              boxShadow: '0 6px 16px rgba(59, 130, 246, .2)',
            }}
          >
            ⇄
          </span>
          <span>
            <span style={{ display: 'block', fontSize: 16, lineHeight: 1.15 }}>Beralih Site / Depo</span>
            <span style={{ display: 'block', marginTop: 3, fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>Pilih lokasi dan hak akses Anda</span>
          </span>
        </div>
      }
      width={540}
      style={{ borderRadius: 18, overflow: 'hidden', boxShadow: '0 24px 70px rgba(15, 23, 42, .22)' }}
    >
      <form onSubmit={handleSwitchEditor} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* Current Active Branch Card */}
        <div
          style={{
            background: 'linear-gradient(135deg, var(--panel-2, rgba(0,0,0,0.04)), rgba(0,0,0,0.02))',
            padding: '14px 16px',
            borderRadius: 12,
            border: '1px solid var(--border)',
            fontSize: 13,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span
              style={{
                width: 40,
                height: 40,
                display: 'grid',
                placeItems: 'center',
                borderRadius: 11,
                background: 'var(--accent)',
                color: '#fff',
                fontSize: 18,
                flexShrink: 0,
              }}
            >
              🏢
            </span>
            <div>
              <div style={{ color: 'var(--muted)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4 }}>
                Sesi Aktif
              </div>
              <div style={{ fontWeight: 700, color: 'var(--text)', marginTop: 2, fontSize: 14 }}>
                {currentBranch === 'HO' ? 'Kantor Pusat' : `${branchName} (${currentBranch})`}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: 999,
                background: currentBranch === 'HO' ? 'rgba(59, 130, 246, 0.12)' : canEdit ? 'rgba(16, 185, 129, 0.12)' : 'rgba(234, 179, 8, 0.12)',
                color: currentBranch === 'HO' ? 'var(--accent, #3b82f6)' : canEdit ? 'var(--good, #10b981)' : 'var(--warn, #eab308)',
                border: `1px solid ${currentBranch === 'HO' ? 'rgba(59, 130, 246, 0.25)' : canEdit ? 'rgba(16, 185, 129, 0.25)' : 'rgba(234, 179, 8, 0.25)'}`,
              }}
            >
              {currentBranch === 'HO' ? 'Super Admin' : canEdit ? 'Editor' : 'Peninjau'}
            </span>
            {canEdit && (
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  logout()
                  setError('')
                }}
                style={{ fontSize: 10.5, padding: '4px 8px', borderRadius: 8 }}
                title="Keluar dari mode Editor dan beralih ke mode Peninjau (Read-Only)"
              >
                Logout Editor
              </button>
            )}
          </div>
        </div>

        {/* Username / Branch Code Field */}
        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6, color: 'var(--text)' }}>
            Pilih / Masukkan Site / Depo:
          </label>
          <input
            type="text"
            className="input"
            placeholder="Ketik kode cabang (misal: SDP, BLP, SBY)..."
            value={username}
            onChange={(e) => {
              setUsername(e.target.value)
              setError('')
            }}
            autoFocus
            style={{
              width: '100%',
              padding: '9px 12px',
              borderRadius: 8,
              fontSize: 13.5,
              fontWeight: 600,
            }}
          />

          {/* Shortcut Pills */}
          <div style={{ marginTop: 8 }}>
            <span style={{ fontSize: 11, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
              Pilih cepat kode cabang:
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {KNOWN_BRANCHES.filter((b) => b.code !== 'HO').map((b) => {
                const isSelected = targetCode === b.code
                return (
                  <button
                    key={b.code}
                    type="button"
                    onClick={() => handleSelectQuickBranch(b.code)}
                    style={{
                      padding: '3px 8px',
                      borderRadius: 5,
                      fontSize: 11.5,
                      fontWeight: isSelected ? 700 : 500,
                      border: '1px solid var(--border)',
                      background: isSelected ? 'var(--accent)' : 'var(--panel-2, rgba(0,0,0,0.03))',
                      color: isSelected ? '#ffffff' : 'var(--text)',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                    title={`${b.name} (${b.region})`}
                  >
                    {b.code}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* AKSI 1: KHUSUS DIVISI LAIN (READ-ONLY / PENINJAU TANPA PASSWORD) */}
        <div
          style={{
            background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.07), rgba(59, 130, 246, 0.02))',
            border: '1px solid rgba(59, 130, 246, 0.2)',
            borderRadius: 12,
            padding: '14px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 200 }}>
            <span
              style={{
                width: 38,
                height: 38,
                display: 'grid',
                placeItems: 'center',
                borderRadius: 10,
                background: 'rgba(59, 130, 246, 0.12)',
                color: 'var(--accent)',
                fontSize: 18,
                flexShrink: 0,
              }}
            >
              👁️
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--accent)' }}>
                Khusus Divisi Lain / Peninjau
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.4 }}>
                Lihat jadwal servis, unit, & part cabang <strong>{targetInfo?.name || targetCode}</strong> tanpa password
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn primary"
            disabled={loading}
            onClick={handleSwitchViewer}
            style={{
              whiteSpace: 'nowrap',
              fontSize: 12,
              fontWeight: 700,
              padding: '9px 16px',
              borderRadius: 10,
              background: 'var(--accent)',
              color: '#fff',
              border: 'none',
              cursor: 'pointer',
              transition: 'all .15s',
            }}
          >
            Buka Mode Peninjau
          </button>
        </div>

        {/* AKSI 2: MASUK SEBAGAI EDITOR (PERLU PASSWORD) */}
        <div
          style={{
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: '14px 16px',
            background: 'var(--panel-2, rgba(0,0,0,0.02))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <span
              style={{
                width: 32,
                height: 32,
                display: 'grid',
                placeItems: 'center',
                borderRadius: 9,
                background: 'rgba(16, 185, 129, 0.12)',
                fontSize: 15,
              }}
            >
              🔒
            </span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text)' }}>Masuk sebagai Editor</div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>Admin / Mekanik · perlu password cabang</div>
            </div>
            <span style={{ fontSize: 10.5, color: 'var(--muted)', padding: '4px 8px', borderRadius: 999, border: '1px solid var(--border)' }}>
              Hak Edit
            </span>
          </div>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <input
              type={showPassword ? 'text' : 'password'}
              className="input"
              placeholder={`Masukkan password cabang ${targetCode} untuk hak edit...`}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                setError('')
              }}
              style={{
                width: '100%',
                padding: '9px 42px 9px 12px',
                borderRadius: 8,
                fontSize: 13,
              }}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              style={{
                position: 'absolute',
                right: 8,
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                padding: 6,
                color: 'var(--muted)',
                display: 'grid',
                placeItems: 'center',
              }}
              title={showPassword ? 'Sembunyikan password' : 'Lihat password'}
            >
              {showPassword ? '🙈' : '👁️'}
            </button>
          </div>
        </div>

        {/* Error Alert */}
        {error && (
          <div
            style={{
              color: 'var(--danger, #ef4444)',
              fontSize: 12.5,
              background: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.2)',
              padding: '10px 14px',
              borderRadius: 10,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span style={{ fontSize: 15 }}>⚠️</span>
            <span>{error}</span>
          </div>
        )}

        {/* Modal Buttons */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 2 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={loading} style={{ borderRadius: 10, padding: '9px 16px' }}>
            Tutup
          </button>
          <button
            type="submit"
            className="btn small"
            disabled={loading || !password.trim()}
            style={{ fontWeight: 700, minWidth: 170, borderRadius: 10, padding: '9px 16px' }}
          >
            {loading ? 'Memverifikasi...' : 'Masuk sebagai Editor'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
