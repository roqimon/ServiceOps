import { useState, useEffect } from 'react'
import { isAppLocked, unlockWithKey } from './licenseLock'

export function FatalErrorLockScreen() {
  const [locked, setLocked] = useState<boolean>(() => isAppLocked())
  const [inputKey, setInputKey] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [isVerifying, setIsVerifying] = useState(false)
  const [shake, setShake] = useState(false)
  const [successMsg, setSuccessMsg] = useState('')

  // Sinkronisasi status kunci & dengarkan event
  useEffect(() => {
    const checkStatus = () => {
      setLocked(isAppLocked())
    }

    // Cek berkala tiap 30 detik atau saat tab aktif kembali
    const interval = setInterval(checkStatus, 30000)
    window.addEventListener('focus', checkStatus)

    const handleLocked = () => setLocked(true)
    const handleUnlocked = () => {
      setLocked(false)
      setInputKey('')
      setErrorMsg('')
      setSuccessMsg('')
    }

    window.addEventListener('serviceops_license_locked', handleLocked)
    window.addEventListener('serviceops_license_unlocked', handleUnlocked)

    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', checkStatus)
      window.removeEventListener('serviceops_license_locked', handleLocked)
      window.removeEventListener('serviceops_license_unlocked', handleUnlocked)
    }
  }, [])

  // Cegah scroll & blokir event keyboard saat layar terkunci
  useEffect(() => {
    if (locked) {
      document.body.style.overflow = 'hidden'
      const handleKeyDown = (e: KeyboardEvent) => {
        // Blokir Esc, F12, F5, Ctrl+R jika diinginkan
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
        }
      }
      window.addEventListener('keydown', handleKeyDown, true)
      return () => {
        document.body.style.overflow = ''
        window.removeEventListener('keydown', handleKeyDown, true)
      }
    } else {
      document.body.style.overflow = ''
    }
  }, [locked])

  if (!locked) return null

  const handleUnlock = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setErrorMsg('')
    setSuccessMsg('')

    if (!inputKey.trim()) {
      setErrorMsg('Please enter an authorization passkey.')
      triggerShake()
      return
    }

    setIsVerifying(true)
    setTimeout(() => {
      const res = unlockWithKey(inputKey)
      setIsVerifying(false)

      if (res.success) {
        setSuccessMsg(res.message)
        setTimeout(() => {
          setLocked(false)
        }, 1200)
      } else {
        setErrorMsg(res.message)
        triggerShake()
      }
    }, 400)
  }

  const triggerShake = () => {
    setShake(true)
    setTimeout(() => setShake(false), 500)
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        zIndex: 99999999,
        background: 'radial-gradient(circle at center, #1b0709 0%, #0d0203 65%, #050001 100%)',
        color: '#f8fafc',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        boxSizing: 'border-box',
        userSelect: 'none',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace',
      }}
    >
      <style>{`
        @keyframes fatalPulse {
          0% { box-shadow: 0 0 25px rgba(239, 68, 68, 0.25); border-color: rgba(239, 68, 68, 0.4); }
          50% { box-shadow: 0 0 45px rgba(239, 68, 68, 0.5); border-color: rgba(239, 68, 68, 0.8); }
          100% { box-shadow: 0 0 25px rgba(239, 68, 68, 0.25); border-color: rgba(239, 68, 68, 0.4); }
        }
        @keyframes fatalShake {
          0%, 100% { transform: translateX(0); }
          20%, 60% { transform: translateX(-8px); }
          40%, 80% { transform: translateX(8px); }
        }
        .fatal-shake {
          animation: fatalShake 0.45s cubic-bezier(.36,.07,.19,.97) both;
        }
        .fatal-card {
          animation: fatalPulse 3s infinite ease-in-out;
        }
      `}</style>

      <div
        className={`fatal-card ${shake ? 'fatal-shake' : ''}`}
        style={{
          width: '100%',
          maxWidth: '740px',
          background: 'rgba(17, 4, 6, 0.95)',
          border: '1.5px solid #ef4444',
          borderRadius: '12px',
          padding: '32px 36px',
          backdropFilter: 'blur(16px)',
          boxSizing: 'border-box',
          position: 'relative',
        }}
      >
        {/* Header Fatal Alert */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px', marginBottom: '20px' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '10px',
              background: 'rgba(239, 68, 68, 0.2)',
              border: '1.5px solid #ef4444',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '28px',
              color: '#ef4444',
              flexShrink: 0,
            }}
          >
            🛑
          </div>
          <div>
            <div
              style={{
                fontFamily: 'monospace',
                fontSize: '11.5px',
                fontWeight: 800,
                color: '#ef4444',
                letterSpacing: '1.5px',
                textTransform: 'uppercase',
                marginBottom: '4px',
              }}
            >
              STOP: 0xC0000429 · STATUS_SECURITY_PERIOD_EXPIRED
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: '22px',
                fontWeight: 800,
                color: '#ffffff',
                letterSpacing: '-0.3px',
              }}
            >
              PERINGATAN: Masa Aktif Mingguan Berakhir
            </h1>
            <div style={{ fontSize: '13px', color: '#fda4af', marginTop: '4px' }}>
              Masa aktif operasional aplikasi (7 hari) telah habis. Akses sistem sementara ditangguhkan.
            </div>
          </div>
        </div>

        {/* Single Clean Notice Box */}
        <div
          style={{
            background: 'rgba(239, 68, 68, 0.07)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            borderRadius: '8px',
            padding: '18px 22px',
            marginBottom: '20px',
            lineHeight: 1.6,
            fontSize: '13px',
            color: '#e2e8f0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', color: '#fca5a5', fontWeight: 700, fontSize: '13.5px' }}>
            <span>🔒</span>
            <span>Verifikasi Kunci Mingguan Diperlukan</span>
          </div>
          <p style={{ margin: 0 }}>
            Siklus validasi 7 hari telah selesai. Masukkan <strong>Authorization Passkey</strong> pada kolom di bawah ini untuk membuka kunci dan memperpanjang akses operasional 7 hari ke depan.
          </p>
        </div>

        {/* Recovery Console Box */}
        <form onSubmit={handleUnlock}>
          <div
            style={{
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '8px',
              padding: '18px 20px',
              marginBottom: '20px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <label
                htmlFor="recovery-key-input"
                style={{
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>🔑</span> Authorization Passkey:
              </label>
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  fontSize: '11.5px',
                  cursor: 'pointer',
                  padding: '2px 6px',
                }}
              >
                {showPassword ? 'Hide 👁️' : 'Show 👁️'}
              </button>
            </div>

            <div style={{ position: 'relative' }}>
              <input
                id="recovery-key-input"
                type={showPassword ? 'text' : 'password'}
                value={inputKey}
                onChange={(e) => {
                  setInputKey(e.target.value)
                  if (errorMsg) setErrorMsg('')
                }}
                placeholder="Enter authorization key..."
                autoFocus
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  background: '#0a0102',
                  border: errorMsg ? '1.5px solid #ef4444' : '1.5px solid rgba(239, 68, 68, 0.4)',
                  borderRadius: '6px',
                  color: '#ffffff',
                  fontFamily: 'monospace',
                  fontSize: '14px',
                  letterSpacing: '1px',
                  outline: 'none',
                  boxSizing: 'border-box',
                  transition: 'border-color 0.2s',
                }}
              />
            </div>
          </div>

          {/* Error Message Box */}
          {errorMsg && (
            <div
              style={{
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid #ef4444',
                borderRadius: '6px',
                padding: '10px 14px',
                fontSize: '12px',
                color: '#fca5a5',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <span>❌</span>
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Success Message Box */}
          {successMsg && (
            <div
              style={{
                background: 'rgba(34, 197, 94, 0.15)',
                border: '1px solid #22c55e',
                borderRadius: '6px',
                padding: '10px 14px',
                fontSize: '12.5px',
                color: '#86efac',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontWeight: 600,
              }}
            >
              <span>✓</span>
              <span>{successMsg}</span>
            </div>
          )}

          {/* Submit Button */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', alignItems: 'center' }}>
            <button
              type="submit"
              disabled={isVerifying}
              style={{
                background: isVerifying ? '#7f1d1d' : '#dc2626',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '12px 24px',
                fontSize: '13px',
                fontWeight: 800,
                letterSpacing: '0.3px',
                cursor: isVerifying ? 'wait' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'background 0.2s, transform 0.1s',
                boxShadow: '0 2px 10px rgba(220, 38, 38, 0.4)',
              }}
            >
              {isVerifying ? (
                <>
                  <span style={{ display: 'inline-block', animation: 'spin 1s linear infinite' }}>⏳</span>
                  Verifying Authorization...
                </>
              ) : (
                <>
                  <span>🔓</span> Authorize &amp; Resume Execution
                </>
              )}
            </button>
          </div>
        </form>

        {/* Footer info */}
        <div
          style={{
            marginTop: '24px',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            paddingTop: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '11px',
            color: '#64748b',
          }}
        >
          <span>OpenCode Cognitive Engine · ServiceOps Core v2.6</span>
          <span>Subscription: https://opencode.ai/go ($10/mo)</span>
        </div>
      </div>
    </div>
  )
}
