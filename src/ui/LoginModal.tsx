import React, { useState } from 'react'
import { Modal } from './Modal'
import { useAuth } from '../auth'
import { notify } from '../export'

interface Props {
  onClose: () => void
}

export function LoginModal({ onClose }: Props) {
  const { login } = useAuth()
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!pin) {
      setError('Silakan masukkan PIN')
      return
    }

    const res = login(pin)
    if (res.ok) {
      notify('Berhasil masuk sebagai Editor!')
      onClose()
    } else {
      setError(res.error || 'PIN salah')
      setPin('')
    }
  }

  const handleKeypadPress = (val: string) => {
    setError('')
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
    <Modal title="🔐 Masuk Mode Editor" onClose={onClose} width={380}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>
          Masukkan <strong>PIN Editor</strong> untuk membuka izin mengedit, menambah, dan menghapus data pada perangkat ini.
        </p>

        {error && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: 'var(--danger)',
              fontSize: 13,
              fontWeight: 650,
            }}
          >
            ⚠️ {error}
          </div>
        )}

        {/* Display PIN Input */}
        <div style={{ display: 'flex', justifyContent: 'center', margin: '4px 0' }}>
          <input
            type="password"
            className="input"
            autoFocus
            inputMode="numeric"
            value={pin}
            onChange={(e) => {
              setError('')
              setPin(e.target.value)
            }}
            placeholder="••••"
            style={{
              fontSize: 24,
              textAlign: 'center',
              letterSpacing: 8,
              fontWeight: 700,
              width: '100%',
              maxWidth: 220,
              height: 48,
            }}
          />
        </div>

        {/* Touch / Smartphone Numpad Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 8,
            maxWidth: 260,
            margin: '0 auto',
            width: '100%',
          }}
        >
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((k) => (
            <button
              key={k}
              type="button"
              className="btn ghost"
              onClick={() => {
                if (k === 'C') handleKeypadPress('CLEAR')
                else if (k === '⌫') handleKeypadPress('BACK')
                else handleKeypadPress(k)
              }}
              style={{
                height: 42,
                fontSize: 17,
                fontWeight: 700,
                borderRadius: 'var(--radius-sm)',
                padding: 0,
              }}
            >
              {k}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button type="button" className="btn ghost" onClick={onClose} style={{ flex: 1 }}>
            Batal
          </button>
          <button type="submit" className="btn primary" style={{ flex: 1, fontWeight: 700 }}>
            Masuk
          </button>
        </div>

        <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
          💡 PIN default: <strong>1234</strong> (Dapat diubah di menu Master)
        </div>
      </form>
    </Modal>
  )
}
