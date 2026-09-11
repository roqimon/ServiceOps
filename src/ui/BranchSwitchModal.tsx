import React, { useState } from 'react'
import { Modal } from './Modal'
import { KNOWN_BRANCHES } from '../supabase'
import { useAuth } from '../auth'

interface Props {
  open: boolean
  onClose: () => void
}

export function BranchSwitchModal({ open, onClose }: Props) {
  const { currentBranch, branchName, switchBranchWithCredentials } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  if (!open) return null

  const handleSwitch = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    const u = username.trim()
    const p = password.trim()

    if (!u) {
      setError('Silakan masukkan username atau kode cabang.')
      return
    }
    if (!p) {
      setError('Silakan masukkan password.')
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

  return (
    <Modal onClose={onClose} title="Masuk / Ganti Cabang" width={480}>
      <form onSubmit={handleSwitch} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
          }}
        >
          <div>
            <div style={{ color: 'var(--muted)', fontSize: 11.5 }}>Sesi Aktif Saat Ini:</div>
            <div style={{ fontWeight: 700, color: 'var(--text)', marginTop: 2 }}>
              🏢 {currentBranch === 'HO' ? 'Kantor Pusat' : `${branchName} (${currentBranch})`}
            </div>
          </div>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: '3px 8px',
              borderRadius: 6,
              background: currentBranch === 'HO' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(16, 185, 129, 0.15)',
              color: currentBranch === 'HO' ? 'var(--accent, #3b82f6)' : 'var(--good, #10b981)',
              border: `1px solid ${currentBranch === 'HO' ? 'rgba(59, 130, 246, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
            }}
          >
            {currentBranch === 'HO' ? 'Super Admin' : 'Cabang'}
          </span>
        </div>

        {/* Username / Branch Code Field */}
        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6, color: 'var(--text)' }}>
            Username / Kode Cabang:
          </label>
          <input
            type="text"
            className="input"
            placeholder="Masukkan kode cabang atau username..."
            value={username}
            onChange={(e) => {
              setUsername(e.target.value)
              setError('')
            }}
            autoFocus
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 600,
            }}
          />

          {/* Shortcut Pills */}
          <div style={{ marginTop: 8 }}>
            <span style={{ fontSize: 11, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
              Pilih cepat kode cabang:
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {KNOWN_BRANCHES.filter((b) => b.code !== 'HO').map((b) => (
                <button
                  key={b.code}
                  type="button"
                  onClick={() => handleSelectQuickBranch(b.code)}
                  style={{
                    padding: '3px 8px',
                    borderRadius: 5,
                    fontSize: 11.5,
                    fontWeight: username.toUpperCase() === b.code ? 700 : 500,
                    border: '1px solid var(--border)',
                    background: username.toUpperCase() === b.code ? 'var(--accent)' : 'var(--panel-2, rgba(0,0,0,0.03))',
                    color: username.toUpperCase() === b.code ? '#ffffff' : 'var(--text)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  title={b.name}
                >
                  {b.code}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Password Field */}
        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6, color: 'var(--text)' }}>
            Password:
          </label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <input
              type={showPassword ? 'text' : 'password'}
              className="input"
              placeholder="Masukkan password..."
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                setError('')
              }}
              style={{
                width: '100%',
                padding: '10px 42px 10px 12px',
                borderRadius: 8,
                fontSize: 14,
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

        {/* Buttons */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={loading}>
            Batal
          </button>
          <button type="submit" className="btn primary" disabled={loading} style={{ minWidth: 140, fontWeight: 700 }}>
            {loading ? 'Memverifikasi...' : 'Masuk Cabang'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
