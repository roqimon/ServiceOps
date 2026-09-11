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
    <Modal onClose={onClose} title="Beralih Cabang & Hak Akses" width={500}>
      <form onSubmit={handleSwitchEditor} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Current Active Branch Card */}
        <div
          style={{
            background: 'var(--panel-2, rgba(0,0,0,0.04))',
            padding: '12px 14px',
            borderRadius: 8,
            border: '1px solid var(--border)',
            fontSize: 13,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div>
            <div style={{ color: 'var(--muted)', fontSize: 11.5 }}>Sesi Aktif Saat Ini:</div>
            <div style={{ fontWeight: 700, color: 'var(--text)', marginTop: 2 }}>
              🏢 {currentBranch === 'HO' ? 'Kantor Pusat' : `${branchName} (${currentBranch})`}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '3px 8px',
                borderRadius: 6,
                background: currentBranch === 'HO' ? 'rgba(59, 130, 246, 0.15)' : canEdit ? 'rgba(16, 185, 129, 0.15)' : 'rgba(234, 179, 8, 0.15)',
                color: currentBranch === 'HO' ? 'var(--accent, #3b82f6)' : canEdit ? 'var(--good, #10b981)' : 'var(--warn, #eab308)',
                border: `1px solid ${currentBranch === 'HO' ? 'rgba(59, 130, 246, 0.3)' : canEdit ? 'rgba(16, 185, 129, 0.3)' : 'rgba(234, 179, 8, 0.3)'}`,
              }}
            >
              {currentBranch === 'HO' ? 'Super Admin' : canEdit ? 'Editor (Bisa Ubah Data)' : 'Peninjau (Hanya Lihat)'}
            </span>
            {canEdit && (
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  logout()
                  setError('')
                }}
                style={{ fontSize: 10, padding: '2px 6px' }}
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
            Pilih / Masukkan Cabang:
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
            background: 'rgba(59, 130, 246, 0.06)',
            border: '1px solid rgba(59, 130, 246, 0.25)',
            borderRadius: 8,
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>👁️ Khusus Divisi Lain / Peninjau</span>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.4 }}>
              Lihat jadwal servis, unit, & part cabang <strong>{targetInfo?.name || targetCode}</strong> tanpa password (Akses Read-Only).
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
              padding: '8px 14px',
              background: 'var(--accent)',
              color: '#fff',
            }}
          >
            👁️ Buka Mode Peninjau
          </button>
        </div>

        {/* AKSI 2: MASUK SEBAGAI EDITOR (PERLU PASSWORD) */}
        <div
          style={{
            borderTop: '1px dashed var(--border)',
            paddingTop: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <label style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text)' }}>
              🔒 Masuk sebagai Editor (Admin / Mekanik):
            </label>
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>Perlu Password</span>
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
              fontSize: 13,
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              padding: '10px 14px',
              borderRadius: 8,
              fontWeight: 600,
            }}
          >
            ⚠️ {error}
          </div>
        )}

        {/* Modal Buttons */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={loading}>
            Tutup
          </button>
          <button
            type="submit"
            className="btn small"
            disabled={loading || !password.trim()}
            style={{ fontWeight: 700, minWidth: 150 }}
          >
            {loading ? 'Memverifikasi...' : '✏️ Masuk sebagai Editor'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
