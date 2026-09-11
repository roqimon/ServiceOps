import React, { useState, useMemo, useRef, useEffect } from 'react'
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
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [activeSuggestion, setActiveSuggestion] = useState(0)
  const branchInputRef = useRef<HTMLInputElement>(null)
  const passwordInputRef = useRef<HTMLInputElement>(null)

  const branchSuggestions = useMemo(() => {
    const query = username.trim().toLowerCase()
    if (!query) return KNOWN_BRANCHES.filter((b) => b.code !== 'HO')
    return KNOWN_BRANCHES.filter((b) => b.code !== 'HO' && `${b.code} ${b.name} ${b.region}`.toLowerCase().includes(query))
  }, [username])

  const targetCode = (username.trim() || currentBranch).toUpperCase()
  const targetInfo = getBranchByCode(targetCode)

  useEffect(() => {
    if (targetInfo) setShowSuggestions(false)
  }, [targetInfo])

  // Keyboard navigation for autocomplete
  const handleBranchKeyDown = (e: React.KeyboardEvent) => {
    if (!showSuggestions || branchSuggestions.length === 0) {
      if (e.key === 'ArrowDown') {
        setShowSuggestions(true)
        e.preventDefault()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        passwordInputRef.current?.focus()
      }
      return
    }
    if (e.key === 'ArrowDown') {
      setActiveSuggestion((prev) => Math.min(prev + 1, branchSuggestions.length - 1))
      e.preventDefault()
    } else if (e.key === 'ArrowUp') {
      setActiveSuggestion((prev) => Math.max(prev - 1, 0))
      e.preventDefault()
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      const selected = branchSuggestions[activeSuggestion]
      if (selected) {
        setUsername(selected.code)
        setShowSuggestions(false)
        setError('')
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        passwordInputRef.current?.focus()
      }
    } else if (e.key === 'Escape') {
      setShowSuggestions(false)
      e.preventDefault()
    }
  }

  const selectBranch = (code: string) => {
    setUsername(code)
    setShowSuggestions(false)
    setActiveSuggestion(0)
    setError('')
    setTimeout(() => passwordInputRef.current?.focus(), 50)
  }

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
  const handleSwitchEditor = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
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
            <span style={{ display: 'block', fontSize: 16, lineHeight: 1.15 }}>Beralih Cabang</span>
            <span style={{ display: 'block', marginTop: 3, fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>Pilih lokasi dan hak akses Anda</span>
          </span>
        </div>
      }
      width={540}
      style={{ borderRadius: 18, overflow: 'hidden', boxShadow: '0 24px 70px rgba(15, 23, 42, .22)' }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Current Active Branch */}
        <div
          style={{
            background: 'linear-gradient(135deg, var(--panel-2, rgba(0,0,0,0.04)), rgba(0,0,0,0.02))',
            padding: '12px 14px',
            borderRadius: 12,
            border: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 34, height: 34, display: 'grid', placeItems: 'center', borderRadius: 10, background: 'var(--accent)', color: '#fff' }}>🏢</span>
            <div>
              <div style={{ color: 'var(--muted)', fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4 }}>Sesi aktif</div>
              <div style={{ fontWeight: 700, color: 'var(--text)', marginTop: 2, fontSize: 13 }}>{currentBranch === 'HO' ? 'Kantor Pusat' : `${branchName} (${currentBranch})`}</div>
            </div>
          </div>
          <span style={{ fontSize: 10.5, fontWeight: 700, padding: '4px 9px', borderRadius: 999, background: currentBranch === 'HO' ? 'rgba(59, 130, 246, 0.12)' : canEdit ? 'rgba(16, 185, 129, 0.12)' : 'rgba(234, 179, 8, 0.12)', color: currentBranch === 'HO' ? 'var(--accent, #3b82f6)' : canEdit ? 'var(--good, #10b981)' : 'var(--warn, #eab308)' }}>
            {currentBranch === 'HO' ? 'Super Admin' : canEdit ? 'Editor' : 'Peninjau'}
          </span>
        </div>

        {/* Branch + Password in one card */}
        <form
          onSubmit={handleSwitchEditor}
          style={{ border: '1px solid var(--border)', borderRadius: 12, padding: '16px', background: 'var(--panel-2, rgba(0,0,0,0.02))' }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 14 }}>
            <span style={{ width: 32, height: 32, display: 'grid', placeItems: 'center', borderRadius: 9, background: 'rgba(16, 185, 129, 0.12)', fontSize: 15 }}>🔒</span>
            <div>
              <div style={{ fontSize: 13, fontWeight: 750, color: 'var(--text)' }}>Login User & Password</div>
            </div>
          </div>

          {/* Branch selector */}
          <div style={{ position: 'relative', marginBottom: 12 }}>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 5, color: 'var(--muted)' }}>Cabang</label>
            <input
              ref={branchInputRef}
              type="text"
              className="input"
              placeholder="Cari nama atau kode cabang (Sidrap/SDP, Palembang/PLB...)"
              value={username}
              onChange={(e) => { setUsername(e.target.value); setShowSuggestions(true); setActiveSuggestion(0); setError('') }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
              onKeyDown={handleBranchKeyDown}
              autoFocus
              style={{ width: '100%', padding: '9px 12px', borderRadius: 8, fontSize: 13.5, fontWeight: 600 }}
            />
            {showSuggestions && branchSuggestions.length > 0 && (
              <div style={{ position: 'absolute', top: 'calc(100% + 5px)', left: 0, right: 0, zIndex: 1000, marginTop: 0, background: 'var(--surface, #ffffff)', border: '1px solid var(--border, #d1d5db)', borderRadius: 10, boxShadow: '0 12px 28px rgba(15, 23, 42, .18)', maxHeight: 220, overflowY: 'auto', overflowX: 'hidden', isolation: 'isolate' }}>
                {branchSuggestions.map((b, idx) => {
                  const isSelected = targetCode === b.code
                  return (
                    <button
                      key={b.code}
                      type="button"
                      onMouseDown={() => selectBranch(b.code)}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '10px 14px', border: 'none', borderBottom: '1px solid var(--border, #e5e7eb)', background: isSelected ? 'var(--accent)' : idx === activeSuggestion ? 'rgba(147, 197, 253, 0.35)' : 'var(--surface, #ffffff)', color: isSelected ? '#fff' : 'var(--text, #111827)', cursor: 'pointer', fontSize: 13, textAlign: 'left' }}
                    >
                      <span style={{ fontWeight: 700, minWidth: 36 }}>{b.code}</span>
                      <span style={{ flex: 1 }}>{b.name}</span>
                      <span style={{ fontSize: 11, color: isSelected ? 'rgba(255,255,255,.6)' : 'var(--muted)' }}>{b.region}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Password */}
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 5, color: 'var(--muted)' }}>Password</label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                ref={passwordInputRef}
                type={showPassword ? 'text' : 'password'}
                className="input"
                placeholder={`Password cabang ${targetCode}...`}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError('') }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (!loading) {
                      void handleSwitchEditor()
                    }
                  }
                }}
                style={{ width: '100%', padding: '9px 42px 9px 12px', borderRadius: 8, fontSize: 13 }}
              />
              <button type="button" onClick={() => setShowPassword((v) => !v)} style={{ position: 'absolute', right: 8, background: 'transparent', border: 'none', cursor: 'pointer', padding: 6, color: 'var(--muted)' }} title={showPassword ? 'Sembunyikan' : 'Lihat'}>
                {showPassword ? '🙈' : '👁️'}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn"
            disabled={loading || !password.trim()}
            style={{ width: '100%', marginTop: 14, padding: '9px 14px', borderRadius: 9, fontWeight: 700, background: 'var(--accent, #3b82f6)', color: '#fff', border: 'none', cursor: loading || !password.trim() ? 'not-allowed' : 'pointer', opacity: loading || !password.trim() ? 0.6 : 1 }}
          >
            {loading ? 'Memverifikasi...' : 'Login sebagai Editor'}
          </button>
        </form>

        {/* Mode Peninjauan — full-width card, no password needed */}
        <section style={{ border: '1px solid rgba(59, 130, 246, 0.2)', borderRadius: 12, padding: '16px', background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.07), rgba(59, 130, 246, 0.02))' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
            <span style={{ width: 32, height: 32, display: 'grid', placeItems: 'center', borderRadius: 9, background: 'rgba(59, 130, 246, 0.12)', fontSize: 16 }}>👁️</span>
            <div>
              <div style={{ fontWeight: 750, fontSize: 13, color: 'var(--accent)' }}>Read Only</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3, lineHeight: 1.4 }}>Akses baca saja — lihat jadwal, unit, dan part cabang. Tidak perlu password.</div>
            </div>
          </div>
          <button type="button" className="btn" disabled={loading} onClick={handleSwitchViewer} style={{ width: '100%', padding: '9px 14px', borderRadius: 9, fontWeight: 700, background: '#a78bfa', color: '#fff', border: 'none', cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1 }}>
            {loading ? 'Membuka...' : 'Buka sebagai Peninjau'}
          </button>
        </section>

        {/* Error Alert */}
        {error && (
          <div style={{ color: 'var(--danger, #ef4444)', fontSize: 12.5, background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '10px 14px', borderRadius: 10, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>⚠️</span><span>{error}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 0 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={loading} style={{ borderRadius: 9, padding: '8px 16px' }}>Tutup</button>
        </div>
      </div>
    </Modal>
  )
}
