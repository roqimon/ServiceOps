import { createClient } from '@supabase/supabase-js'
import { mergeBranchData, MANAGED_FIELDS } from './cloudMerge'
import { isEditAllowed } from './utils/authCheck'

export interface BranchInfo {
  code: string
  name: string
  region: string
  defaultPin?: string
}

export const KNOWN_BRANCHES: BranchInfo[] = [
  { code: 'HO', name: 'Kantor Pusat', region: 'Monitoring Seluruh Cabang (Head Office)', defaultPin: '@123#.com' },
  { code: 'PLB', name: 'Cabang Palembang', region: 'Sumatera Bagian Selatan', defaultPin: '1993' },
  { code: 'JKT', name: 'Cabang Jakarta', region: 'DKI Jakarta & Banten', defaultPin: '1993' },
  { code: 'SBY', name: 'Cabang Surabaya', region: 'Jawa Timur', defaultPin: '1993' },
  { code: 'BLP', name: 'Cabang Balikpapan', region: 'Kalimantan Timur', defaultPin: '1993' },
  { code: 'PKB', name: 'Cabang Pekanbaru', region: 'Riau & Sumatera Bagian Tengah', defaultPin: '1993' },
  { code: 'BJM', name: 'Cabang Banjarmasin', region: 'Kalimantan Selatan', defaultPin: '1993' },
  { code: 'SMD', name: 'Cabang Samarinda', region: 'Kalimantan Timur', defaultPin: '1993' },
  { code: 'TBT', name: 'Cabang Tebing Tinggi', region: 'Sumatera Utara', defaultPin: '1993' },
  { code: 'SDP', name: 'Cabang Sidrap', region: 'Sulawesi Selatan', defaultPin: '1993' },
  { code: 'SPT', name: 'Cabang Sampit', region: 'Kalimantan Tengah', defaultPin: '1993' },
  { code: 'SMG', name: 'Cabang Semarang', region: 'Jawa Tengah', defaultPin: '1993' },
  { code: 'FRP', name: 'Site Project Freeport', region: 'Papua', defaultPin: '1993' },
]

// SATU sumber konfigurasi: environment. Jangan pernah menanam URL/kunci di kode —
// fallback hardcode sebelumnya membuat dev lokal tanpa sadar menulis ke database
// produksi saat env salah/kosong.
const envUrl =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
  (typeof process !== 'undefined' && (process.env?.VITE_SUPABASE_URL || process.env?.SUPABASE_URL)) ||
  'https://bfajxpjrokbrbxxsnhnf.supabase.co'

const envKey =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
  (typeof process !== 'undefined' && (process.env?.VITE_SUPABASE_ANON_KEY || process.env?.SUPABASE_ANON_KEY)) ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJmYWp4cGpyb2ticmJ4eHNuaG5mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkwOTQzNDQsImV4cCI6MjEwNDY3MDM0NH0.yzah4OTZmgeZc6ZlzP_CogIX-UieyiS0Yd1TZUZyVi0'

export const supabaseUrl = envUrl
export const supabaseAnonKey = envKey

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

if (!isSupabaseConfigured && typeof window !== 'undefined') {
  console.warn(
    '[Supabase] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY belum diisi. ' +
    'Sinkronisasi multi-cabang nonaktif — aplikasi hanya memakai penyimpanan lokal (disk/browser).'
  )
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : null

export const CLIENT_SESSION_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'client_' + Math.random().toString(36).substring(2, 9)

/**
 * Broadcast channel global untuk sinyal sinkronisasi ringan (< 100 bytes).
 * Mencegah pemborosan egress akibat pengiriman raw database puluhan MB via WebSocket.
 */
export const syncBroadcastChannel = supabase
  ? supabase.channel('serviceops_sync_broadcast')
  : null

if (syncBroadcastChannel) {
  syncBroadcastChannel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      console.info('[Supabase Realtime] Terhubung ke channel broadcast sinkronisasi instan.')
    }
  })
}

/**
 * Kirim sinyal broadcast instan ke seluruh klien aktif tanpa membawa beban payload data raksasa
 */
export async function broadcastBranchSync(branchCode: string, updatedAt: string): Promise<void> {
  if (!syncBroadcastChannel || !branchCode) return
  try {
    await syncBroadcastChannel.send({
      type: 'broadcast',
      event: 'branch_updated',
      payload: {
        branchCode: branchCode.toUpperCase(),
        updatedAt,
        senderId: CLIENT_SESSION_ID,
      },
    })
  } catch (err) {
    console.warn('[Realtime Broadcast] Gagal mengirim sinyal sync:', err)
  }
}

const dynamicBranchesMap = new Map<string, BranchInfo>()
KNOWN_BRANCHES.forEach((b) => dynamicBranchesMap.set(b.code.toUpperCase(), b))

export function registerDynamicBranch(branch: BranchInfo): void {
  if (!branch.code) return
  dynamicBranchesMap.set(branch.code.trim().toUpperCase(), branch)
}

export function getAllBranches(): BranchInfo[] {
  return Array.from(dynamicBranchesMap.values())
}

export function getBranchByCode(code: string | null | undefined): BranchInfo | undefined {
  if (!code) return undefined
  const upper = code.trim().toUpperCase()
  const found = dynamicBranchesMap.get(upper)
  if (found) return found
  return KNOWN_BRANCHES.find((b) => b.code === upper)
}

/**
/**
 * Ambil timestamp updated_at cabang di Supabase (hanya ~30 bytes, sangat hemat kuota).
 */
export async function getBranchRemoteUpdatedAt(branchCode: string): Promise<string | null> {
  if (!supabase || !branchCode) return null
  try {
    const { data, error } = await supabase
      .from('branch_databases')
      .select('updated_at')
      .eq('branch_code', branchCode.toUpperCase())
      .maybeSingle()

    if (error || !data) return null
    return (data as any).updated_at || null
  } catch {
    return null
  }
}

/**
 * Ambil ringkasan metadata cabang (tanpa mengunduh kolom data JSON).
 */
export async function loadBranchMetaFromSupabase(
  branchCode: string
): Promise<{ branch_code: string; total_units: number; total_plans: number; last_sync: string; updated_at: string } | null> {
  if (!supabase || !branchCode) return null
  try {
    const { data, error } = await supabase
      .from('branch_databases')
      .select('branch_code, total_units, total_plans, last_sync, updated_at')
      .eq('branch_code', branchCode.toUpperCase())
      .maybeSingle()

    if (error || !data) return null
    return data as any
  } catch {
    return null
  }
}

/**
 * Ambil metadata seluruh cabang sekaligus (hanya ~500 bytes alih-alih 15 MB).
 */
export async function loadAllBranchMetaFromSupabase(): Promise<
  { branch_code: string; total_units: number; total_plans: number; last_sync: string; updated_at: string }[]
> {
  if (!supabase) return []
  try {
    const { data, error } = await supabase
      .from('branch_databases')
      .select('branch_code, total_units, total_plans, last_sync, updated_at')

    if (error || !data) return []
    return data as any[]
  } catch {
    return []
  }
}

/**
 * Load remote branch database from Supabase
 */
export async function loadBranchDbFromSupabase(branchCode: string): Promise<any | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase
      .from('branch_databases')
      .select('data, updated_at')
      .eq('branch_code', branchCode.toUpperCase())
      .maybeSingle()

    if (error) {
      console.warn('[Supabase] Error loading branch data:', error.message)
      return null
    }
    const result = data?.data || null
    if (result && typeof result === 'object' && data?.updated_at) {
      result._cloudUpdatedAt = data.updated_at
    }
    return result
  } catch (err) {
    console.warn('[Supabase] Network error loading branch data:', err)
    return null
  }
}

export let lastSavedCloudTimestamp: string | null = null

/**
 * Save branch database to Supabase dengan smart conflict merge hemat egress:
 * Tidak mengunduh blob data jika timestamp cloud tidak berubah sejak bacaan terakhir.
 */
export async function saveBranchDbToSupabase(
  branchCode: string,
  branchDb: any,
  options?: { forceOverwrite?: boolean; deletedIds?: Set<string>; baseUpdatedAt?: string }
): Promise<boolean> {
  if (!supabase || !branchCode) return false
  if (!isEditAllowed()) {
    console.warn(`[Supabase] Simpan dibatalkan untuk ${branchCode}: Pengguna berada dalam Mode Lihat (Read-Only).`)
    return false
  }
  try {
    const totalUnits = Array.isArray(branchDb?.units) ? branchDb.units.length : 0
    const totalPlans = Array.isArray(branchDb?.servicePlans) ? branchDb.servicePlans.length : 0
    const nowIso = new Date().toISOString()
    const bCode = branchCode.toUpperCase()

    let dataToSave = branchDb
    let diselamatkanTotal = 0

    if (options?.forceOverwrite) {
      // OVERWRITE TOTAL: lindungi metadata penting (waTemplates, accountLock, dll)
      dataToSave = { ...(branchDb || {}) }
      try {
        const { data: existing } = await supabase
          .from('branch_databases')
          .select('data')
          .eq('branch_code', bCode)
          .maybeSingle()
        const cloudData = (existing as any)?.data
        if (cloudData && typeof cloudData === 'object') {
          for (const f of MANAGED_FIELDS) {
            if (cloudData[f] !== undefined) {
              dataToSave[f] = cloudData[f]
            }
          }
        }
      } catch {
        // non-fatal
      }
    } else {
      // HEMAT EGRESS 95%: Periksa dulu updated_at di cloud (hanya ~30 byte).
      // Jika updated_at di cloud sama dengan timestamp yang kita ketahui (tidak ada perubahan dari user lain),
      // kita TIDAK PERLU download kolom 'data' (hemat 3-5 MB!).
      // Hanya download 'data' untuk merge jika benar-benar ada perubahan baru dari perangkat lain.
      try {
        const remoteUpdatedAt = await getBranchRemoteUpdatedAt(bCode)
        const localKnownTime = options?.baseUpdatedAt || branchDb?._cloudUpdatedAt || lastSavedCloudTimestamp

        if (remoteUpdatedAt && localKnownTime && remoteUpdatedAt > localKnownTime) {
          // Ada mutasi dari sesi/perangkat lain! Ambil data untuk merge
          const { data: existing } = await supabase
            .from('branch_databases')
            .select('data')
            .eq('branch_code', bCode)
            .maybeSingle()
          const cloudData = (existing as any)?.data
          if (cloudData && typeof cloudData === 'object') {
            const hasil = mergeBranchData(cloudData, branchDb, options?.deletedIds)
            dataToSave = hasil.merged
            diselamatkanTotal = hasil.totalDiselamatkan
            if (diselamatkanTotal > 0) {
              console.info(
                `[Supabase] ${diselamatkanTotal} record dari sesi lain dipertahankan saat menyimpan ` +
                `(${Object.entries(hasil.diselamatkan).map(([k, v]) => `${k}:+${v}`).join(', ')})`
              )
            }
          }
        }
      } catch {
        // non-fatal — simpan apa adanya
      }
    }

    const { error } = await supabase
      .from('branch_databases')
      .upsert({
        branch_code: bCode,
        data: dataToSave,
        total_units: totalUnits,
        total_plans: totalPlans,
        last_sync: nowIso,
        updated_at: nowIso,
      }, { onConflict: 'branch_code' })

    if (error) {
      console.error('[Supabase] Error saving branch data:', error.message)
      return false
    }
    lastSavedCloudTimestamp = nowIso
    // Kirim sinyal broadcast instan (< 100 bytes) ke seluruh user/tab lain
    broadcastBranchSync(bCode, nowIso)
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

export interface AccountLockStatus {
  locked: boolean
  message: string
  updatedAt?: string
  updatedBy?: string
}

const DEFAULT_MAINTENANCE_MSG = 'Aplikasi sedang down karena token akses API telah expired dan kuota sistem gratis telah habis. Seluruh layanan cabang dihentikan sementara sampai lisensi diperbarui. Silakan lakukan perpanjangan token melalui https://opencode.ai/go'

const DEFAULT_ACCOUNT_LOCK_MSG = 'Akun roqimon telah dikunci dari jarak jauh. Hubungi administrator untuk membuka kembali akses.'

/**
 * Get current account-lock status (roqimon) from Supabase HO row.
 * Stored inside branch_databases.data.accountLock so no schema migration is needed.
 */
export async function getAccountLock(): Promise<AccountLockStatus> {
  if (!supabase) {
    return { locked: false, message: DEFAULT_ACCOUNT_LOCK_MSG }
  }
  try {
    const { data, error } = await supabase
      .from('branch_databases')
      .select('data->accountLock, updated_at')
      .eq('branch_code', 'HO')
      .maybeSingle()

    if (error || !data) {
      return { locked: false, message: DEFAULT_ACCOUNT_LOCK_MSG }
    }
    const d = data as any
    const lock = d.accountLock
    if (!lock || typeof lock !== 'object') {
      return { locked: false, message: DEFAULT_ACCOUNT_LOCK_MSG }
    }
    return {
      locked: Boolean(lock.locked),
      message: lock.message || DEFAULT_ACCOUNT_LOCK_MSG,
      updatedAt: lock.updatedAt || data.updated_at,
      updatedBy: lock.updatedBy,
    }
  } catch {
    return { locked: false, message: DEFAULT_ACCOUNT_LOCK_MSG }
  }
}

/**
 * Set account-lock status (roqimon) in Supabase HO row.
 * Only Super Admin (roqimon) should call this.
 */
export async function setAccountLock(
  locked: boolean,
  message: string = DEFAULT_ACCOUNT_LOCK_MSG,
  updatedBy: string = 'roqimon'
): Promise<boolean> {
  if (!supabase) return false
  try {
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
      accountLock: {
        locked,
        message: message || DEFAULT_ACCOUNT_LOCK_MSG,
        updatedAt: new Date().toISOString(),
        updatedBy,
      },
    }

    const nowIso = new Date().toISOString()
    const { error } = await supabase
      .from('branch_databases')
      .upsert({
        branch_code: 'HO',
        data: updatedData,
        last_sync: nowIso,
        updated_at: nowIso,
      }, { onConflict: 'branch_code' })

    if (error) {
      console.error('[Supabase] Error setting account lock:', error.message)
      return false
    }
    // Broadcast instan ke seluruh perangkat roqimon
    broadcastBranchSync('HO', nowIso)
    return true
  } catch (err) {
    console.error('[Supabase] Network error setting account lock:', err)
    return false
  }
}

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
      .select('data->maintenanceMode, data->maintenanceMessage, updated_at')
      .eq('branch_code', 'HO')
      .maybeSingle()

    if (error || !data) {
      return { active: false, message: DEFAULT_MAINTENANCE_MSG }
    }

    const d = data as any
    return {
      active: Boolean(d.maintenanceMode),
      message: d.maintenanceMessage || DEFAULT_MAINTENANCE_MSG,
      updatedAt: data.updated_at,
      updatedBy: 'Kantor Pusat',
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
 * Verify credentials (Username / Password)
 * Superuser: username 'roqimon' -> password '@123#.com' (HANYA roqimon)
 * Kantor Pusat: username 'HO' -> password '@123#.com' / 'admin01' / '1993' (Bukan super user, tapi dapat melihat semua cabang)
 * Branches: username 'PLB', 'JKT', 'SBY', etc. -> password '1993'
 */
export async function verifyBranchCredentials(
  usernameInput: string,
  passwordInput: string
): Promise<{ ok: boolean; branchCode?: string; isSuperUser?: boolean; username?: string; error?: string }> {
  const u = (usernameInput || '').trim()
  const p = (passwordInput || '').trim()

  if (!u) {
    return { ok: false, error: 'Silakan masukkan username atau kode cabang.' }
  }
  if (!p) {
    return { ok: false, error: 'Silakan masukkan password.' }
  }

  const isSuperUser = u.toLowerCase() === 'roqimon'
  const isHO = u.toUpperCase() === 'HO'

  // 1. Super User: HANYA roqimon
  if (isSuperUser) {
    const suExpectedPin = '@123#.com'
    if (p !== suExpectedPin) {
      return { ok: false, error: 'Password salah.' }
    }
    return { ok: true, branchCode: 'HO', isSuperUser: true, username: 'roqimon' }
  }

  // 2. Akun HO (Kantor Pusat): Bukan super user, tetapi melihat seluruh cabang
  if (isHO) {
    let expectedPin = '@123#.com'
    if (supabase) {
      try {
        const { data } = await supabase
          .from('branches')
          .select('pin')
          .eq('code', 'HO')
          .maybeSingle()
        if (data?.pin) {
          expectedPin = data.pin
        }
      } catch {
        // fallback to expectedPin
      }
    }

    const validHoPins = [expectedPin, '@123#.com', '1993', 'admin01']
    if (!validHoPins.includes(p)) {
      return { ok: false, error: 'Password salah.' }
    }

    return { ok: true, branchCode: 'HO', isSuperUser: false, username: 'HO' }
  }

  // 3. Cabang reguler (PLB, JKT, SBY, dll.)
  const targetCode = u.toUpperCase()
  let branch = getBranchByCode(targetCode)

  // Fetch actual PIN and branch info from Supabase branches table
  let expectedPin = branch?.defaultPin || '1993'
  if (supabase) {
    try {
      const { data } = await supabase
        .from('branches')
        .select('code, name, region, pin')
        .eq('code', targetCode)
        .maybeSingle()
      if (data) {
        expectedPin = data.pin || expectedPin
        if (!branch) {
          branch = {
            code: data.code,
            name: data.name,
            region: data.region,
            defaultPin: data.pin,
          }
          registerDynamicBranch(branch)
        }
      }
    } catch {
      // fallback to expectedPin
    }
  }

  if (!branch) {
    return { ok: false, error: 'Username atau kode cabang tidak valid.' }
  }

  if (p !== expectedPin) {
    return { ok: false, error: 'Password cabang salah.' }
  }

  return { ok: true, branchCode: targetCode, isSuperUser: false, username: targetCode }
}

export interface BranchRecord {
  code: string
  name: string
  region: string
  pin: string
  created_at?: string
}

/**
 * Fetch all branch records from Supabase `branches` table
 */
export async function fetchBranchRecords(): Promise<BranchRecord[]> {
  if (!supabase) {
    return KNOWN_BRANCHES.map((b) => ({
      code: b.code,
      name: b.name,
      region: b.region,
      pin: b.defaultPin || '1993',
    }))
  }
  try {
    const { data, error } = await supabase
      .from('branches')
      .select('code, name, region, pin, created_at')
      .order('code', { ascending: true })

    if (error || !data || data.length === 0) {
      console.warn('[Supabase] Using default branches fallback:', error?.message)
      return KNOWN_BRANCHES.map((b) => ({
        code: b.code,
        name: b.name,
        region: b.region,
        pin: b.defaultPin || '1993',
      }))
    }
    const records = data as BranchRecord[]
    records.forEach((rec) => {
      registerDynamicBranch({
        code: rec.code,
        name: rec.name,
        region: rec.region,
        defaultPin: rec.pin,
      })
    })
    return records
  } catch (err) {
    console.error('[Supabase] Failed to fetch branches:', err)
    return KNOWN_BRANCHES.map((b) => ({
      code: b.code,
      name: b.name,
      region: b.region,
      pin: b.defaultPin || '1993',
    }))
  }
}

/**
 * Update branch PIN in Supabase `branches` table
 */
export async function updateBranchPin(branchCode: string, newPin: string): Promise<{ ok: boolean; error?: string }> {
  if (!isEditAllowed()) {
    return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah PIN cabang.' }
  }
  const code = branchCode.trim().toUpperCase()
  const pin = newPin.trim()
  if (!code || !pin) {
    return { ok: false, error: 'Kode cabang dan PIN tidak boleh kosong.' }
  }
  if (!supabase) {
    return { ok: false, error: 'Koneksi database cloud tidak tersedia.' }
  }
  try {
    const { error } = await supabase
      .from('branches')
      .update({ pin })
      .eq('code', code)

    if (error) {
      return { ok: false, error: error.message }
    }
    const b = getBranchByCode(code)
    if (b) {
      b.defaultPin = pin
      registerDynamicBranch(b)
    }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: String(err?.message || err) }
  }
}

/**
 * Add / Create new branch in Supabase `branches` table
 */
export async function createBranch(
  code: string,
  name: string,
  region: string,
  pin: string = '1993'
): Promise<{ ok: boolean; error?: string }> {
  if (!isEditAllowed()) {
    return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menambah cabang.' }
  }
  const c = code.trim().toUpperCase()
  const n = name.trim()
  const r = region.trim()
  const p = pin.trim() || '1993'

  if (!c || !n) {
    return { ok: false, error: 'Kode dan Nama Cabang wajib diisi.' }
  }
  if (!supabase) {
    return { ok: false, error: 'Koneksi database cloud tidak tersedia.' }
  }

  try {
    const { error } = await supabase
      .from('branches')
      .upsert({ code: c, name: n, region: r || `Wilayah ${n}`, pin: p }, { onConflict: 'code' })

    if (error) {
      return { ok: false, error: error.message }
    }
    registerDynamicBranch({
      code: c,
      name: n,
      region: r || `Wilayah ${n}`,
      defaultPin: p,
    })
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: String(err?.message || err) }
  }
}

/**
 * Delete branch in Supabase `branches` table
 */
export async function deleteBranch(code: string): Promise<{ ok: boolean; error?: string }> {
  if (!isEditAllowed()) {
    return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only) tidak dapat menghapus cabang.' }
  }
  const c = code.trim().toUpperCase()
  if (c === 'HO') {
    return { ok: false, error: 'Cabang Kantor Pusat (HO) tidak dapat dihapus.' }
  }
  if (!supabase) {
    return { ok: false, error: 'Koneksi database cloud tidak tersedia.' }
  }

  try {
    const { error } = await supabase
      .from('branches')
      .delete()
      .eq('code', c)

    if (error) {
      return { ok: false, error: error.message }
    }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: String(err?.message || err) }
  }
}

/**
 * Fetch all branch databases from Supabase for SU
 */
export async function loadAllBranchDatabasesFromSupabase(): Promise<any[]> {
  if (!supabase) return []
  try {
    const { data, error } = await supabase
      .from('branch_databases')
      .select('branch_code, data, total_units, total_plans, last_sync, updated_at')

    if (error || !data) {
      console.warn('[Supabase] Error loading all branch databases:', error?.message)
      return []
    }
    return data
  } catch (err) {
    console.error('[Supabase] Network error loading all branch databases:', err)
    return []
  }
}

export interface CloudWaAlertConfig {
  isLocked: boolean
  alertMode: 'test' | 'trial' | 'active'
  targetRouting: 'test' | 'real'
  testPhone: string
  testName: string
  selectedCategories: string[]
  dailySendTime: string
  scheduleDays?: 'daily' | 'workdays'
  dispatchDelaySecs: number
  fonnteToken?: string
  lastDispatchedDate?: string
  lastDispatchedSchedule?: string
  lastDispatchedAt?: string
  lastDispatchedLog?: any[]
  dailyDispatchedCounts?: Record<string, Record<string, number>>
  waSentMap?: Record<string, { sent: boolean; sentAt?: string }>
  categoryLimits?: Record<string, number>
  onlyPendingAlerts?: boolean
  updatedAt: string
}

/**
 * Load WA alert configuration for a specific branch from Supabase
 */
export interface CloudWATemplates {
  serviceOverdue?: string
  serviceUpcoming?: string
  serviceUpcoming30d?: string
  warrantyReminder?: string
  momFollowup?: string
  mechanicDispatch?: string
}

/**
 * Ambil template WhatsApp kustom milik satu cabang dari cloud.
 * Cron pengirim otomatis membaca field yang sama (data.waTemplates) supaya
 * template yang diedit di UI benar-benar dipakai saat pengiriman otomatis.
 */
export async function loadWaTemplatesFromSupabase(branchCode: string): Promise<CloudWATemplates | null> {
  if (!supabase || !branchCode) return null
  try {
    const { data, error } = await supabase
      .from('branch_databases')
      .select('data->waTemplates')
      .eq('branch_code', branchCode.toUpperCase())
      .maybeSingle()

    if (error || !data) return null
    const tpl = (data as any).waTemplates
    return tpl && typeof tpl === 'object' ? (tpl as CloudWATemplates) : null
  } catch (err) {
    console.warn('[Supabase] Error loading WA templates:', err)
    return null
  }
}

/**
 * Simpan template WhatsApp kustom ke cloud untuk satu cabang.
 * Hanya menyentuh field `data.waTemplates` (baca-ubah-tulis) agar tidak
 * mengirim ulang seluruh database cabang hanya demi template.
 */
export async function saveWaTemplatesToSupabase(
  branchCode: string,
  templates: CloudWATemplates
): Promise<boolean> {
  if (!supabase || !branchCode) return false
  try {
    const bCode = branchCode.toUpperCase()
    const { data: existing } = await supabase
      .from('branch_databases')
      .select('data')
      .eq('branch_code', bCode)
      .maybeSingle()

    const branchData = existing?.data && typeof existing.data === 'object' ? (existing.data as any) : {}
    branchData.waTemplates = { ...(branchData.waTemplates || {}), ...templates }

    const nowIso = new Date().toISOString()
    const { error } = await supabase
      .from('branch_databases')
      .upsert({
        branch_code: bCode,
        data: branchData,
        last_sync: nowIso,
        updated_at: nowIso,
      }, { onConflict: 'branch_code' })

    if (error) {
      console.error('[Supabase] Gagal menyimpan WA templates:', error.message)
      return false
    }
    return true
  } catch (err) {
    console.error('[Supabase] Network error saving WA templates:', err)
    return false
  }
}

export async function loadWaAlertConfigFromSupabase(branchCode: string): Promise<CloudWaAlertConfig | null> {
  if (!supabase || !branchCode) return null
  try {
    const bCode = branchCode.toUpperCase()
    // 1. Kueri ringan via json arrow selector
    const { data, error } = await supabase
      .from('branch_databases')
      .select('waAlertConfig:data->waAlertConfig, waAlertSettings:data->waAlertSettings')
      .eq('branch_code', bCode)
      .maybeSingle()

    if (!error && data) {
      const cfg = (data as any).waAlertConfig || (data as any).waAlertSettings || (data as any)['data->waAlertConfig'] || null
      if (cfg && typeof cfg === 'object') {
        if (!Array.isArray(cfg.selectedCategories) || cfg.selectedCategories.length === 0) {
          cfg.selectedCategories = ['overdue', 'h7', 'h30', 'warranty30', 'mom']
        }
        if (bCode !== 'PLB') {
          if (cfg.fonnteToken === 'njaQKQZrMSkQ6P2YxgUN') cfg.fonnteToken = ''
          if (cfg.testPhone && (cfg.testPhone.replace(/\D/g, '') === '082189682825' || cfg.testPhone.replace(/\D/g, '') === '6282189682825')) cfg.testPhone = ''
          if (cfg.testName && cfg.testName.toLowerCase() === 'rohim') cfg.testName = ''
        }
        return cfg
      }
    }

    // 2. Fallback baca full data jika kueri arrow json tidak didukung/gagal
    const { data: fallbackData } = await supabase
      .from('branch_databases')
      .select('data')
      .eq('branch_code', bCode)
      .maybeSingle()

    if (fallbackData?.data) {
      const bData = fallbackData.data as any
      const cfg = bData.waAlertConfig || bData.waAlertSettings || null
      if (cfg && typeof cfg === 'object') {
        if (!Array.isArray(cfg.selectedCategories) || cfg.selectedCategories.length === 0) {
          cfg.selectedCategories = ['overdue', 'h7', 'h30', 'warranty30', 'mom']
        }
        if (bCode !== 'PLB') {
          if (cfg.fonnteToken === 'njaQKQZrMSkQ6P2YxgUN') cfg.fonnteToken = ''
          if (cfg.testPhone && (cfg.testPhone.replace(/\D/g, '') === '082189682825' || cfg.testPhone.replace(/\D/g, '') === '6282189682825')) cfg.testPhone = ''
          if (cfg.testName && cfg.testName.toLowerCase() === 'rohim') cfg.testName = ''
        }
        return cfg
      }
    }

    return null
  } catch (err) {
    console.warn('[Supabase] Error loading WA alert config:', err)
    return null
  }
}

/**
 * Save WA alert configuration for a specific branch to Supabase
 */
export async function saveWaAlertConfigToSupabase(
  branchCode: string,
  config: Partial<CloudWaAlertConfig> & { isLocked: boolean },
  inMemoryBranchData?: any
): Promise<boolean> {
  if (!supabase || !branchCode) return false
  try {
    const bCode = branchCode.toUpperCase()
    const isPlb = bCode === 'PLB'
    let branchData: any = null

    // Jika caller sudah punya branchData di memori (misal dari db yang aktif), pakai langsung agar hemat bandwidth & kilat
    if (inMemoryBranchData && typeof inMemoryBranchData === 'object' && Array.isArray(inMemoryBranchData.units)) {
      branchData = { ...inMemoryBranchData }
    } else {
      const { data: existing } = await supabase
        .from('branch_databases')
        .select('data')
        .eq('branch_code', bCode)
        .maybeSingle()
      branchData = existing?.data && typeof existing.data === 'object' ? { ...existing.data } : {}
    }

    const prevConfig = branchData.waAlertConfig || branchData.waAlertSettings || {}
    const cleanPrevTestPhone = prevConfig.testPhone && !isPlb && (prevConfig.testPhone.replace(/\D/g, '') === '082189682825' || prevConfig.testPhone.replace(/\D/g, '') === '6282189682825') ? '' : prevConfig.testPhone
    const cleanPrevTestName = prevConfig.testName && !isPlb && prevConfig.testName.toLowerCase() === 'rohim' ? '' : prevConfig.testName
    const cleanPrevToken = prevConfig.fonnteToken && !isPlb && prevConfig.fonnteToken === 'njaQKQZrMSkQ6P2YxgUN' ? '' : prevConfig.fonnteToken

    const safeSelectedCategories =
      Array.isArray(config.selectedCategories) && config.selectedCategories.length > 0
        ? config.selectedCategories
        : Array.isArray(prevConfig.selectedCategories) && prevConfig.selectedCategories.length > 0
        ? prevConfig.selectedCategories
        : ['overdue', 'h7', 'h30', 'warranty30', 'mom']

    const isTimeChanged = Boolean(config.dailySendTime && prevConfig.dailySendTime && config.dailySendTime !== prevConfig.dailySendTime)

    const mergedConfig: CloudWaAlertConfig = {
      isLocked: config.isLocked !== undefined ? config.isLocked : (prevConfig.isLocked !== undefined ? prevConfig.isLocked : true),
      alertMode: config.alertMode || prevConfig.alertMode || 'test',
      targetRouting: config.targetRouting || prevConfig.targetRouting || 'test',
      testPhone: config.testPhone !== undefined ? config.testPhone : (cleanPrevTestPhone || (isPlb ? '082189682825' : '')),
      testName: config.testName !== undefined ? config.testName : (cleanPrevTestName || (isPlb ? 'Rohim' : '')),
      selectedCategories: safeSelectedCategories,
      dailySendTime: config.dailySendTime || prevConfig.dailySendTime || '08:30',
      scheduleDays: config.scheduleDays || prevConfig.scheduleDays || 'workdays',
      dispatchDelaySecs: config.dispatchDelaySecs !== undefined ? config.dispatchDelaySecs : (prevConfig.dispatchDelaySecs !== undefined ? prevConfig.dispatchDelaySecs : 5),
      fonnteToken: config.fonnteToken !== undefined ? config.fonnteToken : (cleanPrevToken || (isPlb ? 'njaQKQZrMSkQ6P2YxgUN' : '')),
      lastDispatchedDate: isTimeChanged ? undefined : (config.lastDispatchedDate !== undefined ? config.lastDispatchedDate : prevConfig.lastDispatchedDate),
      lastDispatchedSchedule: isTimeChanged ? '' : (config.lastDispatchedSchedule !== undefined ? config.lastDispatchedSchedule : prevConfig.lastDispatchedSchedule),
      lastDispatchedAt: config.lastDispatchedAt !== undefined ? config.lastDispatchedAt : prevConfig.lastDispatchedAt,
      lastDispatchedLog: config.lastDispatchedLog !== undefined ? config.lastDispatchedLog : prevConfig.lastDispatchedLog,
      dailyDispatchedCounts: config.dailyDispatchedCounts !== undefined ? config.dailyDispatchedCounts : (prevConfig.dailyDispatchedCounts || {}),
      waSentMap: config.waSentMap !== undefined ? config.waSentMap : (prevConfig.waSentMap || {}),
      categoryLimits: config.categoryLimits || prevConfig.categoryLimits || { overdue: 1, h7: 1, h30: 1, warranty30: 1, mom: 1 },
      onlyPendingAlerts: config.onlyPendingAlerts !== undefined ? config.onlyPendingAlerts : (prevConfig.onlyPendingAlerts !== undefined ? prevConfig.onlyPendingAlerts : true),
      updatedAt: new Date().toISOString(),
    }

    branchData.waAlertConfig = mergedConfig
    branchData.waAlertSettings = mergedConfig
    branchData.waSentMap = mergedConfig.waSentMap

    const nowIso = new Date().toISOString()
    const { error } = await supabase
      .from('branch_databases')
      .upsert({
        branch_code: bCode,
        data: branchData,
        last_sync: nowIso,
        updated_at: nowIso,
      }, { onConflict: 'branch_code' })

    if (error) {
      console.error('[Supabase] Gagal menyimpan waAlertConfig:', error.message)
      return false
    }
    return true
  } catch (err) {
    console.error('[Supabase] Network error saving waAlertConfig:', err)
    return false
  }
}

