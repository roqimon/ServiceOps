import { createClient } from '@supabase/supabase-js'

export interface BranchInfo {
  code: string
  name: string
  region: string
  defaultPin?: string
}

export const KNOWN_BRANCHES: BranchInfo[] = [
  { code: 'HO', name: 'Head Office (Kantor Pusat)', region: 'Kantor Pusat - Super Admin', defaultPin: 'admin01' },
  { code: 'PLB', name: 'Cabang Palembang', region: 'Sumatera Bagian Selatan', defaultPin: '1993' },
  { code: 'JKT', name: 'Cabang Jakarta', region: 'DKI Jakarta & Banten', defaultPin: '1993' },
  { code: 'SBY', name: 'Cabang Surabaya', region: 'Jawa Timur', defaultPin: '1993' },
  { code: 'BLP', name: 'Cabang Balikpapan', region: 'Kalimantan Timur', defaultPin: '1993' },
  { code: 'PKB', name: 'Cabang Pekanbaru', region: 'Riau & Sumatera Bagian Tengah', defaultPin: '1993' },
  { code: 'BJM', name: 'Cabang Banjarmasin', region: 'Kalimantan Selatan', defaultPin: '1993' },
  { code: 'SMD', name: 'Cabang Samarinda', region: 'Kalimantan Timur', defaultPin: '1993' },
  { code: 'TBT', name: 'Site / Depo Tebing Tinggi', region: 'Sumatera Utara', defaultPin: '1993' },
  { code: 'SDP', name: 'Site / Depo Sampit', region: 'Kalimantan Tengah', defaultPin: '1993' },
  { code: 'SMG', name: 'Cabang Semarang', region: 'Jawa Tengah', defaultPin: '1993' },
  { code: 'FRP', name: 'Site Project Freeport', region: 'Papua', defaultPin: '1993' },
]

const fallbackUrl = 'https://bfajxpjrokbrbxxsnhnf.supabase.co'
const fallbackKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJmYWp4cGpyb2ticmJ4eHNuaG5mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkwOTQzNDQsImV4cCI6MjEwNDY3MDM0NH0.yzah4OTZmgeZc6ZlzP_CogIX-UieyiS0Yd1TZUZyVi0'

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || fallbackUrl
export const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || fallbackKey

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null

export function getBranchByCode(code: string | null | undefined): BranchInfo | undefined {
  if (!code) return undefined
  const upper = code.trim().toUpperCase()
  return KNOWN_BRANCHES.find((b) => b.code === upper)
}

/**
 * Load remote branch database from Supabase
 */
export async function loadBranchDbFromSupabase(branchCode: string): Promise<any | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase
      .from('branch_databases')
      .select('data')
      .eq('branch_code', branchCode.toUpperCase())
      .maybeSingle()

    if (error) {
      console.warn('[Supabase] Error loading branch data:', error.message)
      return null
    }
    return data?.data || null
  } catch (err) {
    console.warn('[Supabase] Network error loading branch data:', err)
    return null
  }
}

/**
 * Save branch database to Supabase
 */
export async function saveBranchDbToSupabase(branchCode: string, branchDb: any): Promise<boolean> {
  if (!supabase || !branchCode) return false
  try {
    const totalUnits = Array.isArray(branchDb?.units) ? branchDb.units.length : 0
    const totalPlans = Array.isArray(branchDb?.servicePlans) ? branchDb.servicePlans.length : 0

    const { error } = await supabase
      .from('branch_databases')
      .upsert({
        branch_code: branchCode.toUpperCase(),
        data: branchDb,
        total_units: totalUnits,
        total_plans: totalPlans,
        last_sync: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'branch_code' })

    if (error) {
      console.error('[Supabase] Error saving branch data:', error.message)
      return false
    }
    return true
  } catch (err) {
    console.error('[Supabase] Network error saving branch data:', err)
    return false
  }
}
