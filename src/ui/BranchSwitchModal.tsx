import React, { useState } from 'react'
import { Modal } from './Modal'
import { KNOWN_BRANCHES, type BranchInfo } from '../supabase'
import { useAuth } from '../auth'

interface Props {
  open: boolean
  onClose: () => void
}

export function BranchSwitchModal({ open, onClose }: Props) {
  const { currentBranch, switchBranch } = useAuth()
  const [selectedCode, setSelectedCode] = useState(currentBranch)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  if (!open) return null

  const handleSwitch = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const res = await switchBranch(selectedCode, pin)
      if (res.ok) {
        setPin('')
        onClose()
      } else {
        setError(res.error || 'Gagal beralih cabang.')
      }
    } catch (err: any) {
      setError(String(err?.message || err))
    } finally {
      setLoading(false)
    }
  }

  const activeBranchInfo = KNOWN_BRANCHES.find((b) => b.code === currentBranch)

  return (
    <Modal onClose={onClose} title="Ganti Ruang Kerja Cabang (Multi-Branch)">
      <form onSubmit={handleSwitch} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ background: 'var(--card-subtle, rgba(0,0,0,0.03))', padding: 12, borderRadius: 8, fontSize: 13 }}>
          <div>Cabang Aktif Saat Ini: <b>{activeBranchInfo?.name || currentBranch} ({currentBranch})</b></div>
          <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 4 }}>
            Setiap cabang memiliki data terpisah di Supabase. Memilih cabang lain akan memuat data khusus cabang tersebut tanpa mengganggu cabang lain.
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
            Pilih Cabang Tujuan:
          </label>
          <select
            value={selectedCode}
            onChange={(e) => {
              setSelectedCode(e.target.value)
              setError('')
            }}
            style={{
              width: '100%',
              padding: '8px 12px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'var(--bg-input, var(--card))',
              color: 'var(--fg)',
              fontSize: 14,
            }}
          >
            {KNOWN_BRANCHES.map((b) => (
              <option key={b.code} value={b.code}>
                {b.name} ({b.code}) — {b.region}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
            PIN Keamanan Cabang:
          </label>
          <input
            type="password"
            placeholder="Masukkan PIN Cabang (Default: 1993, JKT: admin123)"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value)
              setError('')
            }}
            style={{
              width: '100%',
              padding: '8px 12px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'var(--bg-input, var(--card))',
              color: 'var(--fg)',
              fontSize: 14,
            }}
            autoFocus
          />
        </div>

        {error && (
          <div style={{ color: 'var(--danger, #ef4444)', fontSize: 13, background: 'rgba(239, 68, 68, 0.1)', padding: '8px 12px', borderRadius: 6 }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={loading}>
            Batal
          </button>
          <button type="submit" className="btn primary" disabled={loading}>
            {loading ? 'Memuat Data Cabang...' : 'Beralih ke Cabang Ini'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
