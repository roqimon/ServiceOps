import { useState, useEffect } from 'react'

/**
 * Hook untuk mendeteksi apakah viewport pengguna berukuran mobile (< 768px).
 * Reaktif terhadap rotasi layar dan perubahan ukuran window.
 */
function checkIsMobile(breakpoint = 768): boolean {
  if (typeof window === 'undefined') return false

  // 1. Standar width check
  if (window.innerWidth <= breakpoint) return true

  // 2. Deteksi device mobile (misal smartphone orientasi landscape atau Chrome toggle 'Situs Desktop')
  const isMobileUA = Boolean(
    typeof navigator !== 'undefined' &&
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '')
  )
  const isCoarsePointer = Boolean(
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  )

  if (isMobileUA && window.innerWidth <= 1024) return true
  if (isCoarsePointer && window.innerWidth <= 900) return true

  return false
}

/**
 * Hook untuk mendeteksi apakah viewport pengguna berukuran mobile (<= 768px atau perangkat mobile).
 * Reaktif terhadap rotasi layar, resize window, dan touch device.
 */
export function useIsMobile(breakpoint = 768): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => checkIsMobile(breakpoint))

  useEffect(() => {
    if (typeof window === 'undefined') return

    const update = () => {
      setIsMobile(checkIsMobile(breakpoint))
    }

    // Pastikan sinkron saat mount
    update()

    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)

    const mql = window.matchMedia(`(max-width: ${breakpoint}px)`)
    if (mql.addEventListener) {
      mql.addEventListener('change', update)
    } else if ((mql as any).addListener) {
      ;(mql as any).addListener(update)
    }

    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      if (mql.removeEventListener) {
        mql.removeEventListener('change', update)
      } else if ((mql as any).removeListener) {
        ;(mql as any).removeListener(update)
      }
    }
  }, [breakpoint])

  return isMobile
}

