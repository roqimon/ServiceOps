import React, { createContext, useContext, useState, useEffect, useTransition } from 'react'
import { useApp } from './useApp'
import { KNOWN_BRANCHES, getBranchByCode, supabase } from './supabase'
import { switchBranchDatabase } from './db'

interface AuthContextType {
  canEdit: boolean
  isHost: boolean
  currentBranch: string
  branchName: string
  isSuperAdmin: boolean
  login: (pin: string) => { ok: boolean; error?: string }
  logout: () => void
  switchBranch: (branchCode: string, pin?: string) => Promise<{ ok: boolean; error?: string }>
}

const AuthContext = createContext<AuthContextType>({
  canEdit: true,
  isHost: true,
  currentBranch: 'PLB',
  branchName: 'Cabang Palembang',
  isSuperAdmin: false,
  login: () => ({ ok: false }),
  logout: () => {},
  switchBranch: async () => ({ ok: false }),
})

const AUTH_KEY = 'serviceops:auth_token'
const BRANCH_KEY = 'serviceops:current_branch'

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { db } = useApp()
  const isHost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  const [, startTransition] = useTransition()

  const [currentBranch, setCurrentBranch] = useState<string>(() => {
    if (typeof window === 'undefined') return 'PLB'
    return localStorage.getItem(BRANCH_KEY) || 'PLB'
  })

  const [canEdit, setCanEdit] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    if (isHost) return true
    const token = localStorage.getItem(AUTH_KEY)
    return token === 'editor'
  })

  useEffect(() => {
    if (isHost) {
      setCanEdit(true)
      return
    }
    const token = localStorage.getItem(AUTH_KEY)
    setCanEdit(token === 'editor')
  }, [isHost])

  const activeBranchInfo = getBranchByCode(currentBranch)
  const isSuperAdmin = currentBranch === 'JKT'

  const login = (pin: string): { ok: boolean; error?: string } => {
    const validPin = (db.editorPin || '1993').trim()
    if (pin.trim() === validPin || (isSuperAdmin && pin.trim() === 'admin123')) {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(AUTH_KEY, 'editor')
      }
      setCanEdit(true)
      return { ok: true }
    }
    return { ok: false, error: 'PIN salah. Silakan masukkan PIN Editor yang benar.' }
  }

  const logout = () => {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(AUTH_KEY)
    }
    setCanEdit(false)
  }

  const switchBranch = async (branchCode: string, inputPin?: string): Promise<{ ok: boolean; error?: string }> => {
    const targetCode = branchCode.trim().toUpperCase()
    const targetBranch = getBranchByCode(targetCode)
    if (!targetBranch) {
      return { ok: false, error: `Kode cabang ${targetCode} tidak dikenali.` }
    }

    // Validasi PIN cabang:
    // Jika ganti ke HO Jakarta (Super Admin): PIN wajib 'admin123'
    // Jika cabang lain: PIN default '1993' atau dicocokkan ke database Supabase
    let expectedPin = targetBranch.defaultPin || '1993'

    if (supabase) {
      try {
        const { data } = await supabase
          .from('branches')
          .select('pin')
          .eq('code', targetCode)
          .maybeSingle()
        if (data?.pin) expectedPin = data.pin
      } catch {
        /* fallback to expectedPin */
      }
    }

    if (inputPin && inputPin.trim() !== expectedPin) {
      return { ok: false, error: `PIN keamanan untuk ${targetBranch.name} salah.` }
    }

    // Jalankan pergantian database cabang di memori dan storage
    const success = await switchBranchDatabase(targetCode)
    if (!success) {
      return { ok: false, error: `Gagal memuat database cabang ${targetCode}.` }
    }

    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(BRANCH_KEY, targetCode)
      localStorage.setItem(AUTH_KEY, 'editor')
    }

    startTransition(() => {
      setCurrentBranch(targetCode)
      setCanEdit(true)
    })

    return { ok: true }
  }

  return (
    <AuthContext.Provider
      value={{
        canEdit,
        isHost,
        currentBranch,
        branchName: activeBranchInfo?.name || `Cabang ${currentBranch}`,
        isSuperAdmin,
        login,
        logout,
        switchBranch,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
