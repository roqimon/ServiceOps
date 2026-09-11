import { useEffect, type ReactNode, type CSSProperties } from 'react'

export function Modal({
  title,
  onClose,
  children,
  footer,
  width,
  height,
  style,
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: string | number
  height?: string | number
  style?: CSSProperties
}) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal"
        style={{
          ...(width ? { width } : {}),
          ...(height ? { height, maxHeight: height, display: 'flex', flexDirection: 'column' } : {}),
          ...style,
        }}
      >
        <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 750, color: 'var(--text)' }}>{title}</h3>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            style={{ width: 28, height: 28, borderRadius: '50%', padding: 0, display: 'grid', placeItems: 'center' }}
            title="Tutup (Esc)"
          >
            ✕
          </button>
        </div>
        <div className="modal-body" style={{ padding: '18px 20px', overflowY: 'auto', flex: 1, minHeight: 0 }}>{children}</div>
        {footer && <div className="modal-foot" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 20px', borderTop: '1px solid var(--border)', flexShrink: 0 }}>{footer}</div>}
      </div>
    </div>
  )
}