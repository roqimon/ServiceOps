import { createClient } from '@supabase/supabase-js'

export interface BranchInfo {
  code: string
  name: string
  region: string
}

export const KNOWN_BRANCHES: BranchInfo[] = [
  { code: 'PLB', name: 'Cabang Palembang', region: 'Sumatera Bagian Selatan' },
  { code: 'JKT', name: 'Head Office Jakarta', region: 'Kantor Pusat' },
  { code: 'SBY', name: 'Cabang Surabaya', region: 'Jawa Timur' },
  { code: 'BLP', name: 'Cabang Balikpapan', region: 'Kalimantan Timur' },
  { code: 'PKB', name: 'Cabang Pekanbaru', region: 'Riau & Sumatera Bagian Tengah' },
  { code: 'BJM', name: 'Cabang Banjarmasin', region: 'Kalimantan Selatan' },
  { code: 'SMD', name: 'Cabang Samarinda', region: 'Kalimantan Timur' },
  { code: 'TBT', name: 'Site / Depo Tebing Tinggi', region: 'Sumatera Utara' },
  { code: 'SDP', name: 'Site / Depo Sampit', region: 'Kalimantan Tengah' },
  { code: 'SMG', name: 'Cabang Semarang', region: 'Jawa Tengah' },
  { code: 'FRP', name: 'Site Project Freeport', region: 'Papua' },
]

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || ''
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || ''

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null

export function getBranchByCode(code: string | null | undefined): BranchInfo | undefined {
  if (!code) return undefined
  const upper = code.trim().toUpperCase()
  return KNOWN_BRANCHES.find((b) => b.code === upper)
}
