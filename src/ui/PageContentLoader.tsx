import React from 'react'

/**
 * Top loading progress bar & page skeleton displayed during lazy route transitions.
 * Appears instantly when switching routes before the new component is ready,
 * ensuring users get immediate visual feedback that navigation is active.
 */
export function PageContentLoader() {
  return (
    <>
      {/* Top Loading Progress Bar */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: '3px',
          zIndex: 99999,
          background: 'linear-gradient(90deg, #3b82f6 0%, #06b6d4 50%, #10b981 100%)',
          animation: 'routeProgressBar 1.2s infinite ease-in-out',
          boxShadow: '0 0 10px rgba(59, 130, 246, 0.6)',
        }}
      />
      <style>{`
        @keyframes routeProgressBar {
          0% { transform: translateX(-100%); width: 30%; }
          50% { transform: translateX(30%); width: 70%; }
          100% { transform: translateX(100%); width: 100%; }
        }
        @keyframes shimmerPulse {
          0%, 100% { opacity: 0.4; }
          50% { opacity: 0.85; }
        }
      `}</style>

      {/* Elegant Page Skeleton */}
      <div
        style={{
          padding: '24px 20px',
          width: '100%',
          maxWidth: '1280px',
          margin: '0 auto',
          boxSizing: 'border-box',
          animation: 'shimmerPulse 1.5s ease-in-out infinite',
        }}
      >
        {/* Header Skeleton */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '22px' }}>
          <div
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '10px',
              background: 'var(--border, #e2e8f0)',
            }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div
              style={{
                width: '180px',
                height: '20px',
                borderRadius: '6px',
                background: 'var(--border, #e2e8f0)',
              }}
            />
            <div
              style={{
                width: '260px',
                height: '13px',
                borderRadius: '4px',
                background: 'var(--border, #e2e8f0)',
                opacity: 0.7,
              }}
            />
          </div>
        </div>

        {/* Cards Row Skeleton */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '14px',
            marginBottom: '20px',
          }}
        >
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              style={{
                height: '76px',
                borderRadius: '10px',
                background: 'var(--panel-2, #f8fafc)',
                border: '1px solid var(--border, #e2e8f0)',
              }}
            />
          ))}
        </div>

        {/* Main Content Area Skeleton */}
        <div
          style={{
            height: '380px',
            borderRadius: '12px',
            background: 'var(--panel-2, #f8fafc)',
            border: '1px solid var(--border, #e2e8f0)',
          }}
        />
      </div>
    </>
  )
}
