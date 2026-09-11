import React, { createContext, useContext, useState, useEffect } from 'react'
import { useApp } from './useApp'

interface AuthContextType {
  canEdit: boolean
  isHost: boolean
  login: (pin: string) => { ok: boolean; error?: string }
  logout: () => void
}

const AuthContext = createContext<AuthContextType>({
  canEdit: true,
  isHost: true,
  login: () => ({ ok: false }),
  logout: () => {},
})

const AUTH_KEY = 'serviceops:auth_token'

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { db } = useApp()
  const isHost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')

  const [canEdit, setCanEdit] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    // Di host laptop otomatis memiliki akses edit default
    if (isHost) return true
    // Di perangkat remote (HP/laptop lain), periksa apakah sudah pernah login dengan token valid
    const token = localStorage.getItem(AUTH_KEY)
    return token === 'editor'
  })

  // Sinkronisasi status jika host berubah atau storage berubah
  useEffect(() => {
    if (isHost) {
      setCanEdit(true)
      return
    }
    const token = localStorage.getItem(AUTH_KEY)
    setCanEdit(token === 'editor')
  }, [isHost])

  const login = (pin: string): { ok: boolean; error?: string } => {
    const validPin = (db.editorPin || '1993').trim()
    if (pin.trim() === validPin) {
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

  return (
    <AuthContext.Provider value={{ canEdit, isHost, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
