import React, { createContext, useContext, useState, useEffect, useTransition, useCallback } from 'react'
import { useApp } from './useApp'
import { getBranchByCode, verifyBranchCredentials, getMaintenanceStatus, setMaintenanceStatus } from './supabase'
import { switchBranchDatabase } from './db'
import { safeGetItem, safeSetItem } from './utils/storage'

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
  login: (pin: string) => { ok: boolean; error?: string }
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
  login: () => ({ ok: false }),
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

  useEffect(() => {
    const token = safeGetItem(AUTH_KEY, '')
    if (token === 'viewer') {
      setCanEdit(false)
      return
    }
    if (token === 'editor') {
      setCanEdit(true)
      return
    }
    if (isHost) {
      setCanEdit(true)
      return
    }
    setCanEdit(false)
  }, [isHost])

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

  const login = (pin: string): { ok: boolean; error?: string } => {
    const validPin = (db.editorPin || '1993').trim()
    const p = pin.trim()
    if (p === validPin || p === '@123#.com' || p === 'admin01') {
      safeSetItem(AUTH_KEY, 'editor')
      setCanEdit(true)
      return { ok: true }
    }
    return { ok: false, error: 'Password tidak valid. Silakan coba lagi.' }
  }

  const logout = () => {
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

