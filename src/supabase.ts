import { createClient } from '@supabase/supabase-js'

export interface BranchInfo {
  code: string
  name: string
  region: string
  defaultPin?: string
}

export const KNOWN_BRANCHES: BranchInfo[] = [
  { code: 'HO', name: 'Kantor Pusat', region: 'Kantor Pusat - Super Admin', defaultPin: '@123#.com' },
  { code: 'PLB', name: 'Site / Depo Palembang', region: 'Sumatera Bagian Selatan', defaultPin: '1993' },
  { code: 'JKT', name: 'Site / Depo Jakarta', region: 'DKI Jakarta & Banten', defaultPin: '1993' },
  { code: 'SBY', name: 'Site / Depo Surabaya', region: 'Jawa Timur', defaultPin: '1993' },
  { code: 'BLP', name: 'Site / Depo Balikpapan', region: 'Kalimantan Timur', defaultPin: '1993' },
  { code: 'PKB', name: 'Site / Depo Pekanbaru', region: 'Riau & Sumatera Bagian Tengah', defaultPin: '1993' },
  { code: 'BJM', name: 'Site / Depo Banjarmasin', region: 'Kalimantan Selatan', defaultPin: '1993' },
  { code: 'SMD', name: 'Site / Depo Samarinda', region: 'Kalimantan Timur', defaultPin: '1993' },
  { code: 'TBT', name: 'Site / Depo Tebing Tinggi', region: 'Sumatera Utara', defaultPin: '1993' },
  { code: 'SDP', name: 'Site / Depo Sidrap', region: 'Sulawesi Selatan', defaultPin: '1993' },
  { code: 'SPT', name: 'Site / Depo Sampit', region: 'Kalimantan Tengah', defaultPin: '1993' },
  { code: 'SMG', name: 'Site / Depo Semarang', region: 'Jawa Tengah', defaultPin: '1993' },
  { code: 'FRP', name: 'Site Project Freeport', region: 'Papua', defaultPin: '1993' },
]

const fallbackUrl = 'https://bfajxpjrokbrbxxsnhnf.supabase.co'
const fallbackKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJmYWp4cGpyb2ticmJ4eHNuaG5mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkwOTQzNDQsImV4cCI6MjEwNDY3MDM0NH0.yzah4OTZmgeZc6ZlzP_CogIX-UieyiS0Yd1TZUZyVi0'

export const supabaseUrl = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) || fallbackUrl
export const supabaseAnonKey = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) || fallbackKey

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

export interface MaintenanceStatus {
  active: boolean
  message: string
  updatedAt?: string
  updatedBy?: string
}

const DEFAULT_MAINTENANCE_MSG = 'Aplikasi sedang down karena token akses API telah expired dan kuota sistem gratis telah habis. Seluruh layanan cabang dihentikan sementara sampai lisensi diperbarui. Silakan lakukan perpanjangan token melalui https://opencode.ai/go'

/**
 * Get current system-wide maintenance status from Supabase
 */
export async function getMaintenanceStatus(): Promise<MaintenanceStatus> {
  if (!supabase) {
    return { active: false, message: DEFAULT_MAINTENANCE_MSG }
  }
  try {
    const { data, error } = await supabase
      .from('branch_databases')
      .select('data, updated_at')
      .eq('branch_code', 'HO')
      .maybeSingle()

    if (error || !data?.data) {
      return { active: false, message: DEFAULT_MAINTENANCE_MSG }
    }

    const d = data.data
    return {
      active: Boolean(d.maintenanceMode),
      message: d.maintenanceMessage || DEFAULT_MAINTENANCE_MSG,
      updatedAt: d.updatedAt || data.updated_at,
      updatedBy: d.updatedBy || 'Kantor Pusat',
    }
  } catch {
    return { active: false, message: DEFAULT_MAINTENANCE_MSG }
  }
}

/**
 * Set maintenance status in Supabase (only HO / Super Admin should call this)
 */
export async function setMaintenanceStatus(
  active: boolean,
  message: string = DEFAULT_MAINTENANCE_MSG,
  updatedBy: string = 'roqimon'
): Promise<boolean> {
  if (!supabase) return false
  try {
    // Read existing HO data first
    let currentData: any = {}
    try {
      const { data } = await supabase
        .from('branch_databases')
        .select('data')
        .eq('branch_code', 'HO')
        .maybeSingle()
      if (data?.data && typeof data.data === 'object') {
        currentData = data.data
      }
    } catch {
      // ignore
    }

    const updatedData = {
      ...currentData,
      maintenanceMode: active,
      maintenanceMessage: message || DEFAULT_MAINTENANCE_MSG,
      updatedAt: new Date().toISOString(),
      updatedBy,
    }

    const { error } = await supabase
      .from('branch_databases')
      .upsert({
        branch_code: 'HO',
        data: updatedData,
        last_sync: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'branch_code' })

    if (error) {
      console.error('[Supabase] Error setting maintenance mode:', error.message)
      return false
    }
    return true
  } catch (err) {
    console.error('[Supabase] Network error setting maintenance mode:', err)
    return false
  }
}

/**
 * Verify branch credentials (Username / Password)
 * Superuser: username 'roqimon' or 'HO' -> password '@123#.com'
 * Branches: username 'PLB', 'JKT', 'SBY', etc. -> password '1993'
 */
export async function verifyBranchCredentials(
  usernameInput: string,
  passwordInput: string
): Promise<{ ok: boolean; branchCode?: string; error?: string }> {
  const u = (usernameInput || '').trim()
  const p = (passwordInput || '').trim()

  if (!u) {
    return { ok: false, error: 'Silakan masukkan username atau kode cabang.' }
  }
  if (!p) {
    return { ok: false, error: 'Silakan masukkan password.' }
  }

  // Check if username is Superuser (roqimon or HO)
  let targetCode = u.toUpperCase()
  if (u.toLowerCase() === 'roqimon' || targetCode === 'HO') {
    targetCode = 'HO'
  }

  const branch = getBranchByCode(targetCode)
  if (!branch) {
    return { ok: false, error: 'Username atau password salah.' }
  }

  // Fetch actual PIN from Supabase branches table
  let expectedPin = branch.defaultPin || (targetCode === 'HO' ? '@123#.com' : '1993')
  if (supabase) {
    try {
      const { data } = await supabase
        .from('branches')
        .select('pin')
        .eq('code', targetCode)
        .maybeSingle()
      if (data?.pin) {
        expectedPin = data.pin
      }
    } catch {
      // fallback to expectedPin
    }
  }

  if (p !== expectedPin) {
    return { ok: false, error: 'Username atau password salah.' }
  }

  return { ok: true, branchCode: targetCode }
}
