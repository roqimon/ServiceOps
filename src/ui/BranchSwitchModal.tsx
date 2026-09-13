import React, { useState, useMemo, useRef, useEffect } from 'react'
import { Modal } from './Modal'
import { KNOWN_BRANCHES, getBranchByCode, getAllBranches, fetchBranchRecords } from '../supabase'
import { useAuth } from '../auth'

interface Props {
  open: boolean
  onClose: () => void
}

export function BranchSwitchModal({ open, onClose }: Props) {
  const { currentBranch, switchBranchWithCredentials, switchBranchAsViewer } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [activeSuggestion, setActiveSuggestion] = useState(0)
  const branchInputRef = useRef<HTMLInputElement>(null)
  const passwordInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetchBranchRecords().catch(() => {})
  }, [])

  const branchSuggestions = useMemo(() => {
    const query = username.trim().toLowerCase()
    const list: Array<{ code: string; name: string; region: string; isSU?: boolean }> = getAllBranches().filter(
      (b) => b.code !== 'HO'
    )
    if (!query) return list
    return list.filter(
      (b) => `${b.code} ${b.name} ${b.region}`.toLowerCase().includes(query)
    )
  }, [username])

  const isTargetSU = username.trim().toLowerCase() === 'roqimon'
  const isTargetHO = !isTargetSU && username.trim().toUpperCase() === 'HO'
  const targetCode = isTargetSU ? 'HO' : (username.trim() || (currentBranch === 'HO' ? '' : currentBranch)).toUpperCase()
  const targetInfo = getBranchByCode(targetCode)

  useEffect(() => {
    if (targetInfo || isTargetSU) setShowSuggestions(false)
  }, [targetInfo, isTargetSU])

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
    if (u === 'HO' || u === 'ROQIMON') {
      setError('Akses akun ini memerlukan otentikasi login password.')
      return
    }
    const targetBranch = getBranchByCode(u)
    if (!targetBranch) {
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

    const u = username.trim() || currentBranch
    const p = password.trim()

    if (!u) {
      setError('Silakan masukkan username atau kode cabang.')
      return
    }
    if (!p) {
      setError('Silakan masukkan password untuk hak akses.')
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
            <span style={{ display: 'block', marginTop: 3, fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>
              Pilih lokasi dan hak akses Anda
            </span>
          </span>
        </div>
      }
      width={480}
      style={{ borderRadius: 18, overflow: 'hidden', boxShadow: '0 24px 70px rgba(15, 23, 42, .22)' }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Form: 1. Pilih Cabang & 2. Password */}
        <form
          onSubmit={handleSwitchEditor}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          {/* 1. Pilih Cabang */}
          <div style={{ position: 'relative' }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--text)' }}>
              Pilih Cabang
            </label>
            <input
              ref={branchInputRef}
              type="text"
              className="input"
              placeholder="Cari nama atau kode cabang (Palembang/PLB, Balikpapan/BLP...)"
              value={username}
              onChange={(e) => { setUsername(e.target.value); setShowSuggestions(true); setActiveSuggestion(0); setError('') }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
              onKeyDown={handleBranchKeyDown}
              autoFocus
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, fontSize: 13.5, fontWeight: 600 }}
            />
            {showSuggestions && branchSuggestions.length > 0 && (
              <div style={{ position: 'absolute', top: 'calc(100% + 5px)', left: 0, right: 0, zIndex: 1000, marginTop: 0, background: 'var(--panel-elevated)', border: '1px solid var(--border-strong)', borderRadius: 10, boxShadow: 'var(--shadow-xl)', maxHeight: 220, overflowY: 'auto', overflowX: 'hidden', isolation: 'isolate' }}>
                {branchSuggestions.map((b, idx) => {
                  const isSelected = targetCode === b.code
                  const isActive = idx === activeSuggestion
                  return (
                    <button
                      key={b.code}
                      type="button"
                      onMouseDown={() => selectBranch(b.code)}
                      onMouseEnter={() => setActiveSuggestion(idx)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        width: '100%',
                        padding: '10px 14px',
                        border: 'none',
                        borderBottom: '1px solid var(--border)',
                        background: isSelected ? 'var(--accent)' : isActive ? 'var(--accent-soft)' : 'transparent',
                        color: isSelected ? '#ffffff' : 'var(--text)',
                        cursor: 'pointer',
                        fontSize: 13,
                        textAlign: 'left',
                        transition: 'background 0.1s ease',
                      }}
                    >
                      <span style={{ fontWeight: 700, minWidth: 36, color: isSelected ? '#ffffff' : 'var(--text)' }}>
                        {b.code}
                      </span>
                      <span style={{ flex: 1, color: isSelected ? '#ffffff' : 'var(--text)' }}>{b.name}</span>
                      <span style={{ fontSize: 11, color: isSelected ? 'rgba(255,255,255,.75)' : 'var(--muted)' }}>{b.region}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* 2. Password */}
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--text)' }}>
              Password {targetCode && targetCode !== 'HO' && targetCode !== 'ROQIMON' ? `Cabang ${targetCode}` : ''}
            </label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                ref={passwordInputRef}
                type={showPassword ? 'text' : 'password'}
                className="input"
                placeholder={
                  targetCode && targetCode !== 'HO' && targetCode !== 'ROQIMON'
                    ? `Password cabang ${targetCode}...`
                    : 'Masukkan password...'
                }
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
                style={{ width: '100%', padding: '10px 42px 10px 12px', borderRadius: 8, fontSize: 13 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                style={{ position: 'absolute', right: 8, background: 'transparent', border: 'none', cursor: 'pointer', padding: 6, color: 'var(--muted)' }}
                title={showPassword ? 'Sembunyikan' : 'Lihat'}
              >
                {showPassword ? '🙈' : '👁️'}
              </button>
            </div>
            <button
              type="submit"
              className="btn"
              disabled={loading || !password.trim()}
              style={{
                width: '100%',
                marginTop: 10,
                padding: '9px 14px',
                borderRadius: 9,
                fontWeight: 700,
                background: 'var(--accent, #3b82f6)',
                color: '#fff',
                border: 'none',
                cursor: loading || !password.trim() ? 'not-allowed' : 'pointer',
                opacity: loading || !password.trim() ? 0.6 : 1,
              }}
            >
              {loading
                ? 'Memverifikasi...'
                : targetCode && targetCode !== 'HO' && targetCode !== 'ROQIMON'
                ? `Login Editor Cabang ${targetCode}`
                : 'Masuk sebagai Editor'}
            </button>
          </div>
        </form>

        {/* 3. Read Only */}
        <section
          style={{
            border: '1px solid rgba(59, 130, 246, 0.25)',
            borderRadius: 12,
            padding: '14px 16px',
            background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.08), rgba(124, 58, 237, 0.04))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <div style={{ fontWeight: 750, fontSize: 13, color: 'var(--accent)' }}>Read Only</div>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>Tanpa password</span>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 10, lineHeight: 1.4 }}>
            Akses baca saja — lihat jadwal servis, unit, dan kebutuhan part {targetCode && targetCode !== 'HO' && targetCode !== 'ROQIMON' ? `cabang ${targetCode}` : 'cabang'}.
          </div>
          <button
            type="button"
            className="btn"
            disabled={loading}
            onClick={handleSwitchViewer}
            style={{
              width: '100%',
              padding: '9px 14px',
              borderRadius: 9,
              fontWeight: 700,
              background: '#8b5cf6',
              color: '#fff',
              border: 'none',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? 'Membuka...' : `Buka ${targetCode && targetCode !== 'HO' && targetCode !== 'ROQIMON' ? targetCode : 'Cabang'} sebagai Peninjau`}
          </button>
        </section>

        {/* Error Alert */}
        {error && (
          <div style={{ color: 'var(--danger, #ef4444)', fontSize: 12.5, background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '10px 14px', borderRadius: 10, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>⚠️</span><span>{error}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 0 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={loading} style={{ borderRadius: 9, padding: '7px 16px', fontSize: 12.5 }}>
            Tutup
          </button>
        </div>
      </div>
    </Modal>
  )
}
