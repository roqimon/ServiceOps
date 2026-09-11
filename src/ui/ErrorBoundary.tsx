import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error in component tree:', error, errorInfo)
  }

  private handleReload = () => {
    window.location.reload()
  }

  private handleGoHome = () => {
    window.location.href = '/'
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            background: 'var(--bg, #f8fafc)',
            color: 'var(--text, #0f172a)',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: '520px',
              width: '100%',
              background: 'var(--panel, #ffffff)',
              border: '1px solid var(--border, #e2e8f0)',
              borderRadius: '12px',
              padding: '28px',
              boxShadow: '0 10px 25px rgba(0,0,0,0.08)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: '40px', marginBottom: '12px' }}>⚠️</div>
            <h2 style={{ fontSize: '18px', fontWeight: 800, margin: '0 0 8px 0', color: 'var(--text, #0f172a)' }}>
              Terjadi Kendala Tampilan
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--muted, #64748b)', margin: '0 0 20px 0', lineHeight: 1.5 }}>
              Aplikasi mendeteksi kendala pada pemuatan halaman ini. Anda dapat memuat ulang halaman atau kembali ke Dashboard.
            </p>

            {this.state.error && (
              <details
                style={{
                  textAlign: 'left',
                  background: 'var(--bg-soft, #f1f5f9)',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  fontSize: '11px',
                  marginBottom: '20px',
                  color: 'var(--danger, #ef4444)',
                  overflowX: 'auto',
                }}
              >
                <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--muted, #64748b)' }}>
                  Detail Teknis
                </summary>
                <pre style={{ marginTop: '8px', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontFamily: 'monospace' }}>
                  {this.state.error.toString()}
                </pre>
              </details>
            )}

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
              <button
                type="button"
                onClick={this.handleReload}
                style={{
                  padding: '8px 18px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  background: 'var(--accent, #2563eb)',
                  color: '#fff',
                  cursor: 'pointer',
                }}
              >
                🔄 Muat Ulang Halaman
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                style={{
                  padding: '8px 18px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: '1px solid var(--border, #e2e8f0)',
                  background: 'var(--panel, #ffffff)',
                  color: 'var(--text, #0f172a)',
                  cursor: 'pointer',
                }}
              >
                🏠 Dashboard
              </button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
