import React, { createContext, useContext, useState, useEffect, useTransition, useCallback } from 'react'
import { useApp } from './useApp'
import { getBranchByCode, verifyBranchCredentials, getMaintenanceStatus, setMaintenanceStatus, getAccountLock, setAccountLock, syncBroadcastChannel, clearSuperSession } from './supabase'
import { setServerLock, clearServerLock } from './security/licenseLock'
import { switchBranchDatabase } from './db'
import { clearBranchSession, getBranchSession } from './pocketbase'
import { safeGetItem, safeSetItem } from './utils/storage'
import { hasPocketBaseSession } from './utils/authCheck'

interface AuthContextType {
  canEdit: boolean
  isHost: boolean
  currentBranch: string
  branchName: string
  isSuperAdmin: boolean
  isHO: boolean
  currentUser: string
  maintenanceMode: boolean
  maintenanceMessage: string
  refreshMaintenanceStatus: () => Promise<void>
  setMaintenance: (active: boolean, message?: string) => Promise<boolean>
  setAccountLock: (locked: boolean, message?: string) => Promise<boolean>
  login: (pin: string) => Promise<{ ok: boolean; error?: string }>
  logout: () => void
  switchBranch: (branchCode: string, pin?: string) => Promise<{ ok: boolean; error?: string }>
  switchBranchWithCredentials: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>
  switchBranchAsViewer: (branchCode: string) => Promise<{ ok: boolean; error?: string }>
}

const AuthContext = createContext<AuthContextType>({
  canEdit: true,
  isHost: true,
  currentBranch: 'PLB',
  branchName: 'Cabang Palembang',
  isSuperAdmin: false,
  isHO: false,
  currentUser: '',
  maintenanceMode: false,
  maintenanceMessage: '',
  refreshMaintenanceStatus: async () => {},
  setMaintenance: async () => false,
  setAccountLock: async () => false,
  login: async () => ({ ok: false }),
  logout: () => {},
  switchBranch: async () => ({ ok: false }),
  switchBranchWithCredentials: async () => ({ ok: false }),
  switchBranchAsViewer: async () => ({ ok: false }),
})

const AUTH_KEY = 'serviceops:auth_token'
const BRANCH_KEY = 'serviceops:current_branch'
const USER_KEY = 'serviceops:auth_user'

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { db } = useApp()
  const isHost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  const [, startTransition] = useTransition()

  const [currentBranch, setCurrentBranch] = useState<string>(() => {
    return safeGetItem(BRANCH_KEY, 'PLB')
  })

  const [currentUser, setCurrentUser] = useState<string>(() => {
    return safeGetItem(USER_KEY, '')
  })

  const [canEdit, setCanEdit] = useState<boolean>(() => {
    const token = safeGetItem(AUTH_KEY, '')
    if (token === 'viewer') return false
    if (token === 'editor') return true
    // Sesi PocketBase masih sah -> user sudah login walau penanda 'editor' hilang.
    if (hasPocketBaseSession()) return true
    if (isHost) return true
    return false
  })

  const [maintenanceMode, setMaintenanceMode] = useState<boolean>(false)
  const [maintenanceMessage, setMaintenanceMessage] = useState<string>('')

  // Check maintenance status from Supabase
  const refreshMaintenanceStatus = useCallback(async () => {
    try {
      const status = await getMaintenanceStatus()
      setMaintenanceMode(status.active)
      if (status.message) {
        setMaintenanceMessage(status.message)
      }
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    refreshMaintenanceStatus()
    const interval = setInterval(refreshMaintenanceStatus, 60000)
    const onFocus = () => refreshMaintenanceStatus()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', onFocus)
    }
  }, [refreshMaintenanceStatus])

  // ===== ACCOUNT LOCK (roqimon, lintas perangkat via Supabase) =====
  const isSuperUser = currentUser.trim().toLowerCase() === 'roqimon'

  const refreshAccountLock = useCallback(async () => {
    try {
      const status = await getAccountLock()
      // Kunci/buka hanya berdampak pada perangkat yang login sebagai roqimon
      setServerLock(Boolean(status.locked))
    } catch {
      // server tidak tersedia -> biarkan status lokal apa adanya
    }
  }, [])

  useEffect(() => {
    // Hanya perangkat dengan akun roqimon yang mengikuti status lock pusat
    if (!isSuperUser) return

    refreshAccountLock()

    const interval = setInterval(refreshAccountLock, 30000)
    const onFocus = () => refreshAccountLock()
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshAccountLock()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)

    // Sinyal realtime ketika status lock diubah dari perangkat lain
    const channel = syncBroadcastChannel
    if (channel) {
      channel.on('broadcast', { event: 'branch_updated' }, (payload: any) => {
        const code = String(payload?.payload?.branchCode || '').toUpperCase()
        if (code === 'HO') refreshAccountLock()
      })
    }

    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [isSuperUser, refreshAccountLock])

  useEffect(() => {
    if (isHost) {
      setCanEdit(true)
      return
    }

    const token = safeGetItem(AUTH_KEY, '')
    const bs = getBranchSession()

    if (token === 'viewer') {
      setCanEdit(false)
      return
    }

    // Bila penanda 'editor' ada DAN sesi cabang server-side sah
    if (token === 'editor' && bs) {
      setCanEdit(true)
      return
    }

    // Bila penanda 'editor' ada tapi sesi cabang server-side kosong (sesi usang sebelum migrasi):
    // bersihkan ke 'viewer' agar UI tidak salah menilai hak akses dan memicu silent 401 saat simpan
    if (token === 'editor' && !bs) {
      safeSetItem(AUTH_KEY, 'viewer')
      setCanEdit(false)
      return
    }

    if (hasPocketBaseSession()) {
      setCanEdit(true)
      return
    }

    setCanEdit(false)
  }, [isHost])

  // Tangani event sesi kedaluwarsa dari API tulis cloud
  useEffect(() => {
    const onSessionExpired = (e: any) => {
      safeSetItem(AUTH_KEY, 'viewer')
      setCanEdit(false)
      clearBranchSession()
      const msg = e?.detail?.error || 'Sesi login cabang telah kedaluwarsa. Silakan masukkan PIN kembali.'
      console.warn('[Auth] Session expired:', msg)
      if (typeof window !== 'undefined' && (window as any).Swal) {
        (window as any).Swal.fire({
          icon: 'warning',
          title: 'Sesi Kedaluwarsa',
          text: msg,
          confirmButtonColor: '#0284c7',
        })
      }
    }
    window.addEventListener('serviceops:session-expired', onSessionExpired)
    return () => window.removeEventListener('serviceops:session-expired', onSessionExpired)
  }, [])

  // Deteksi URL parameter (?cabang=SDP atau ?branch=SDP) untuk link langsung per cabang
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const params = new URLSearchParams(window.location.search)
      const urlBranch = (params.get('cabang') || params.get('branch'))?.trim().toUpperCase()
      if (urlBranch && (getBranchByCode(urlBranch) || urlBranch === 'HO')) {
        const cur = safeGetItem(BRANCH_KEY, 'PLB')
        if (cur !== urlBranch) {
          switchBranchAsViewer(urlBranch)
        }
      }
    } catch {
      /* ignore */
    }
  }, [])

  const activeBranchInfo = getBranchByCode(currentBranch)
  const isHO = currentBranch === 'HO'
  // Super User HANYA jika akun roqimon yang login
  const isSuperAdmin = currentUser.trim().toLowerCase() === 'roqimon'

  const setMaintenance = async (active: boolean, message?: string): Promise<boolean> => {
    const ok = await setMaintenanceStatus(active, message, 'roqimon')
    if (ok) {
      setMaintenanceMode(active)
      if (message) setMaintenanceMessage(message)
    }
    return ok
  }

  const updateAccountLock = async (locked: boolean, message?: string): Promise<boolean> => {
    if (!isSuperUser) return false
    const ok = await setAccountLock(locked, message, 'roqimon')
    if (ok) {
      setServerLock(locked)
    }
    return ok
  }

  /**
   * Login PIN — diverifikasi SERVER, bukan dibandingkan di browser.
   *
   * KENAPA: PIN di db.editorPin ikut terkirim ke browser lewat load-db, sehingga
   * siapa pun bisa membacanya dan membandingkan sendiri; penanda 'editor' di
   * localStorage juga bisa disetel manual. Sekarang server yang memverifikasi PIN
   * cabang dan menerbitkan sesi cabang — kredensial itulah yang membuka jalur tulis.
   */
  const login = async (pin: string): Promise<{ ok: boolean; error?: string }> => {
    const p = (pin || '').trim()
    if (!p) return { ok: false, error: 'Silakan masukkan PIN.' }

    const code = (currentBranch || 'PLB').trim().toUpperCase()
    const check = await verifyBranchCredentials(code, p)
    if (!check.ok) {
      return { ok: false, error: check.error || 'PIN tidak valid. Silakan coba lagi.' }
    }

    safeSetItem(AUTH_KEY, 'editor')
    setCanEdit(true)
    return { ok: true }
  }

  const logout = () => {
    clearServerLock()
    clearSuperSession()
    clearBranchSession()
    safeSetItem(AUTH_KEY, 'viewer')
    safeSetItem(USER_KEY, '')
    setCurrentUser('')
    setCanEdit(false)
  }

  const switchBranchWithCredentials = async (
    username: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const check = await verifyBranchCredentials(username, password)
    if (!check.ok || !check.branchCode) {
      return { ok: false, error: check.error || 'Username atau password salah.' }
    }

    const targetCode = check.branchCode
    const userRole = check.isSuperUser ? 'roqimon' : (check.username || targetCode)

    // Keluar dari konteks lock akun roqimon jika berpindah ke akun cabang
    if (!check.isSuperUser) clearServerLock()

    // Jalankan pergantian database cabang di memori dan storage
    const success = await switchBranchDatabase(targetCode)
    if (!success) {
      return { ok: false, error: `Gagal memuat database cabang ${targetCode}.` }
    }

    safeSetItem(BRANCH_KEY, targetCode)
    safeSetItem(AUTH_KEY, 'editor')
    safeSetItem(USER_KEY, userRole)

    startTransition(() => {
      setCurrentBranch(targetCode)
      setCurrentUser(userRole)
      setCanEdit(true)
    })

    // Re-check maintenance immediately
    refreshMaintenanceStatus()

    return { ok: true }
  }

  const switchBranchAsViewer = async (branchCode: string): Promise<{ ok: boolean; error?: string }> => {
    const targetCode = branchCode.trim().toUpperCase()
    const branch = getBranchByCode(targetCode)
    if (!branch && targetCode !== 'HO') {
      return { ok: false, error: `Kode cabang ${targetCode} tidak valid.` }
    }

    // Muat database cabang terpilih
    const success = await switchBranchDatabase(targetCode)
    if (!success) {
      return { ok: false, error: `Gagal memuat database cabang ${targetCode}.` }
    }

    // Set mode Peninjau (Read-Only)
    safeSetItem(BRANCH_KEY, targetCode)
    safeSetItem(AUTH_KEY, 'viewer')
    safeSetItem(USER_KEY, 'viewer')

    startTransition(() => {
      setCurrentBranch(targetCode)
      setCurrentUser('viewer')
      setCanEdit(false)
    })

    refreshMaintenanceStatus()
    return { ok: true }
  }

  const switchBranch = async (branchCode: string, inputPin?: string): Promise<{ ok: boolean; error?: string }> => {
    return switchBranchWithCredentials(branchCode, inputPin || '')
  }

  return (
    <AuthContext.Provider
      value={{
        canEdit,
        isHost,
        currentBranch,
        branchName: activeBranchInfo?.name || (currentBranch === 'HO' ? 'Kantor Pusat' : `Cabang ${currentBranch}`),
        isSuperAdmin,
        isHO,
        currentUser,
        maintenanceMode,
        maintenanceMessage,
        refreshMaintenanceStatus,
        setMaintenance,
        setAccountLock: updateAccountLock,
        login,
        logout,
        switchBranch,
        switchBranchWithCredentials,
        switchBranchAsViewer,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}

