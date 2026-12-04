import PocketBase from 'pocketbase'
import { mergeBranchData, MANAGED_FIELDS } from './cloudMerge'
import { WA_ADMIN } from './waAdmin'
import { isEditAllowed } from './utils/authCheck'

export interface BranchInfo {
  code: string
  name: string
  region: string
}

export const KNOWN_BRANCHES: BranchInfo[] = [
  { code: 'HO', name: 'Kantor Pusat', region: 'Monitoring Seluruh Cabang (Head Office)' },
  { code: 'PLB', name: 'Cabang Palembang', region: 'Sumatera Bagian Selatan' },
  { code: 'JKT', name: 'Cabang Jakarta', region: 'DKI Jakarta & Banten' },
  { code: 'SBY', name: 'Cabang Surabaya', region: 'Jawa Timur' },
  { code: 'BLP', name: 'Cabang Balikpapan', region: 'Kalimantan Timur' },
  { code: 'PKB', name: 'Cabang Pekanbaru', region: 'Riau & Sumatera Bagian Tengah' },
  { code: 'BJM', name: 'Cabang Banjarmasin', region: 'Kalimantan Selatan' },
  { code: 'SMD', name: 'Cabang Samarinda', region: 'Kalimantan Timur' },
  { code: 'TBT', name: 'Cabang Tebing Tinggi', region: 'Sumatera Utara' },
  { code: 'SDP', name: 'Cabang Sidrap', region: 'Sulawesi Selatan' },
  { code: 'SPT', name: 'Cabang Sampit', region: 'Kalimantan Tengah' },
  { code: 'SMG', name: 'Cabang Semarang', region: 'Jawa Tengah' },
  { code: 'FRP', name: 'Site Project Freeport', region: 'Papua' },
]

export function getPocketBaseUrl(): string {
  if (typeof window === 'undefined') return 'https://bpservice.web.id/pb'
  if (
    window.location.hostname === 'bpservice.web.id' ||
    window.location.hostname === 'www.bpservice.web.id' ||
    window.location.hostname === 'bpservice.biz.id'
  ) {
    return `${window.location.origin}/pb`
  }
  // Saat akses via localhost / IP lokal laptop, tetap sambungkan ke backend PocketBase VPS
  return 'https://bpservice.web.id/pb'
}

export const pb = new PocketBase(getPocketBaseUrl())
pb.autoCancellation(false)

export const isPocketBaseConfigured = true

/** Sesi superuser server-side (token opaque, BUKAN PIN). Disimpan ganda di sessionStorage + localStorage. */
const SUPER_SESSION_KEY = 'serviceops:super_session'

export function setSuperSession(token: string): void {
  try {
    sessionStorage.setItem(SUPER_SESSION_KEY, token)
    localStorage.setItem(SUPER_SESSION_KEY, token)
  } catch { /* storage off */ }
}

/**
 * Sesi CABANG — kredensial yang membuka jalur tulis data.
 *
 * Disimpan di sessionStorage + localStorage agar bertahan saat browser HP me-refresh atau berganti tab.
 * KENAPA terpisah dari token PocketBase: token PB bisa diperoleh siapa pun dari
 * /api/auth/token tanpa kredensial, jadi token itu TIDAK BOLEH menjadi dasar izin
 * menulis. Sesi ini hanya terbit setelah server memverifikasi PIN cabang, dan
 * cabangnya melekat di server sehingga tidak bisa dipalsukan dari browser.
 */
const BRANCH_SESSION_KEY = 'serviceops:branch_session'

export function setBranchSession(token: string): void {
  try {
    sessionStorage.setItem(BRANCH_SESSION_KEY, token)
    localStorage.setItem(BRANCH_SESSION_KEY, token)
  } catch { /* storage off */ }
}

export function getBranchSession(): string {
  try {
    return sessionStorage.getItem(BRANCH_SESSION_KEY) || localStorage.getItem(BRANCH_SESSION_KEY) || ''
  } catch { return '' }
}

export function clearBranchSession(): void {
  try {
    sessionStorage.removeItem(BRANCH_SESSION_KEY)
    localStorage.removeItem(BRANCH_SESSION_KEY)
  } catch { /* storage off */ }
}

export function getSuperSession(): string {
  try {
    return sessionStorage.getItem(SUPER_SESSION_KEY) || localStorage.getItem(SUPER_SESSION_KEY) || ''
  } catch { return '' }
}

export function clearSuperSession(): void {
  try {
    sessionStorage.removeItem(SUPER_SESSION_KEY)
    localStorage.removeItem(SUPER_SESSION_KEY)
  } catch { /* storage off */ }
}

export const CLIENT_SESSION_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'client_' + Math.random().toString(36).substring(2, 9)

/**
 * Jalur TULIS ke PocketBase lewat server (bukan langsung dari browser).
 * KENAPA: rules PB kini menolak create/update/delete dari token app, sehingga
 * satu-satunya jalur sah adalah /api/pb-write — di sana otorisasi cabang,
 * audit, dan realtime tetap berjalan dan TIDAK BISA dilewati dari client.
 */
async function pbWrite(
  collection: 'branches' | 'branch_databases',
  op: 'create' | 'update' | 'delete',
  recordId: string,
  data: any,
): Promise<{ ok: boolean; record?: any; error?: string }> {
  try {
    let branchCode = 'PLB'
    let userName = ''
    try {
      branchCode = localStorage.getItem('serviceops:current_branch') || 'PLB'
      userName = localStorage.getItem('serviceops:auth_user') || ''
    } catch { /* storage tidak tersedia */ }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-branch-code': branchCode,
      'x-user-name': userName,
      'x-client-session-id': CLIENT_SESSION_ID,
    }
    if (pb?.authStore?.token) headers.Authorization = `Bearer ${pb.authStore.token}`
    const bs = getBranchSession()
    if (bs) headers['x-branch-session'] = bs

    const res = await fetch('/api/pb-write', {
      method: 'POST',
      headers,
      body: JSON.stringify({ collection, op, recordId, data }),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.ok) {
      if (res.status === 401 || body?.code === 'BRANCH_SESSION_REQUIRED') {
        clearBranchSession()
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('serviceops:session-expired', {
              detail: { error: body?.error || 'Sesi login cabang telah kedaluwarsa. Silakan masukkan PIN kembali.' },
            })
          )
        }
      }
      return { ok: false, error: body?.error || `Penulisan cloud gagal (${res.status})` }
    }
    return { ok: true, record: body.record }
  } catch (err: any) {
    return { ok: false, error: String(err?.message || err) }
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

export function getBranchByCode(code: string): BranchInfo | undefined {
  if (!code) return undefined
  return dynamicBranchesMap.get(code.trim().toUpperCase())
}

export interface BranchRecord {
  id?: string
  code: string
  name: string
  region: string
  /** Hanya terisi bila pemanggil membawa sesi superuser yang sah. */
  pin?: string
  created_at?: string
}

export async function fetchBranchRecords(): Promise<BranchRecord[]> {
  try {
    await ensurePocketBaseAuth()
    // Baca via server, bukan langsung ke PB: collection `branches` sudah tidak bisa
    // dibaca dari browser, dan PIN hanya dikirim bila sesi superuser masih sah.
    const headers: Record<string, string> = {}
    if (pb?.authStore?.token) headers.Authorization = `Bearer ${pb.authStore.token}`
    const ss = getSuperSession()
    if (ss) headers['x-super-session'] = ss

    const res = await fetch('/api/branches', { headers, cache: 'no-store' })
    if (res.ok) {
      const data = await res.json()
      const items: BranchRecord[] = (data?.items || []).map((r: any) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        region: r.region,
        pin: r.pin || '',
      }))
      if (items.length > 0) {
        items.forEach((rec) => {
          registerDynamicBranch({
            code: rec.code,
            name: rec.name,
            region: rec.region,
          })
        })
        return items
      }
    }
  } catch (err) {
    console.warn('[PocketBase] Menggunakan fallback KNOWN_BRANCHES:', err)
  }
  // Fallback tanpa PIN sama sekali: PIN tidak boleh tertanam di bundle publik.
  return KNOWN_BRANCHES.map((b) => ({
    code: b.code,
    name: b.name,
    region: b.region,
  }))
}

export async function updateBranchPin(branchCode: string, newPin: string): Promise<{ ok: boolean; error?: string }> {
  if (!isEditAllowed()) {
    return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only) tidak dapat mengubah PIN cabang.' }
  }
  const code = branchCode.trim().toUpperCase()
  const pin = newPin.trim()
  if (!code || !pin) return { ok: false, error: 'Kode cabang dan PIN tidak boleh kosong.' }

  try {
    // Lewat server: PIN harus disamakan di SEMUA sumber (branch_secrets, branches.pin,
    // dan data/db_<CABANG>.json). Kalau hanya satu yang diubah, PIN lama tetap sah.
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (pb?.authStore?.token) headers.Authorization = `Bearer ${pb.authStore.token}`
    const bs = getBranchSession()
    if (bs) headers['x-branch-session'] = bs

    const res = await fetch('/api/branch-pin', {
      method: 'POST',
      headers,
      body: JSON.stringify({ branch: code, pin }),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.ok) throw new Error(body?.error || `gagal update PIN (${res.status})`)

    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: String(err?.message || err) }
  }
}

export async function createBranch(code: string, name: string, region: string, pin: string = '1993'): Promise<{ ok: boolean; error?: string }> {
  if (!isEditAllowed()) return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only).' }
  const c = code.trim().toUpperCase()
  const n = name.trim()
  const r = region.trim()
  const p = pin.trim() || '1993'

  try {
    let existingId: string | null = null
    try {
      const hdrs: Record<string, string> = {}
      if (pb?.authStore?.token) hdrs.Authorization = `Bearer ${pb.authStore.token}`
      const ss = getSuperSession()
      if (ss) hdrs['x-super-session'] = ss
      const listRes = await fetch('/api/branches', { headers: hdrs, cache: 'no-store' })
      if (listRes.ok) {
        const listData = await listRes.json()
        const found = (listData?.items || []).find((x: any) => x.code === c)
        if (found?.id) existingId = found.id
      }
    } catch {}

    const payload = { code: c, name: n, region: r || `Wilayah ${n}`, pin: p }
    const res = await pbWrite('branches', existingId ? 'update' : 'create', existingId || '', payload)
    if (!res.ok) throw new Error(res.error || 'gagal menyimpan cabang')
    registerDynamicBranch({ code: c, name: n, region: r || `Wilayah ${n}` })
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: String(err?.message || err) }
  }
}

export async function deleteBranch(code: string): Promise<{ ok: boolean; error?: string }> {
  if (!isEditAllowed()) return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only).' }
  const c = code.trim().toUpperCase()
  if (c === 'HO') return { ok: false, error: 'Cabang Kantor Pusat (HO) tidak dapat dihapus.' }

  try {
    const list = await fetch('/api/branches', { headers: pb?.authStore?.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {} }).then(r => r.json())
    const rec = list?.items?.find((x: any) => x.code === c)
    if (!rec?.id) return { ok: false, error: 'Cabang tidak ditemukan.' }
    const res = await pbWrite('branches', 'delete', rec.id, null)
    if (!res.ok) throw new Error(res.error || 'gagal menghapus cabang')
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: String(err?.message || err) }
  }
}

export async function verifyBranchCredentials(
  usernameInput: string,
  passwordInput: string
): Promise<{ ok: boolean; branchCode?: string; isSuperUser?: boolean; username?: string; error?: string }> {
  const u = (usernameInput || '').trim()
  const p = (passwordInput || '').trim()

  if (!u) return { ok: false, error: 'Silakan masukkan username atau kode cabang.' }
  if (!p) return { ok: false, error: 'Silakan masukkan password.' }

  // Verifikasi dilakukan SERVER: browser tidak lagi pernah melihat PIN cabang,
  // dan tidak ada PIN yang tertanam di bundle (dulu ada backdoor '@123#.com').
  try {
    const res = await fetch('/api/verify-branch-credentials', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p }),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'Password salah.' }
    }
    if (data.superSession) setSuperSession(String(data.superSession))
    if (data.branchSession) setBranchSession(String(data.branchSession))
    if (data.isSuperUser) {
      return { ok: true, branchCode: 'HO', isSuperUser: true, username: 'roqimon' }
    }
    return {
      ok: true,
      branchCode: String(data.branchCode || u.toUpperCase()),
      isSuperUser: false,
      username: String(data.username || u.toUpperCase()),
    }
  } catch (err: any) {
    return { ok: false, error: 'Tidak dapat menghubungi server: ' + String(err?.message || err) }
  }
}


/** Status koneksi tulis ke cloud. Dipakai UI untuk memberi tahu user kalau data belum tersimpan. */
export let cloudWriteReady = false

let pbAuthPromise: Promise<boolean> | null = null

/**
 * Login sekali ke PocketBase memakai akun aplikasi.
 * KENAPA: koleksi branch_databases punya updateRule yang butuh auth. Tanpa login,
 * setiap penyimpanan dari browser ditolak 403 dan data input user hanya hidup di
 * cache device (hilang saat refresh / ganti perangkat).
 * Kredensial diambil dari endpoint server (.pb_app_cred, di luar git) — tidak ikut ke bundle.
 */
export async function ensurePocketBaseAuth(): Promise<boolean> {
  if (cloudWriteReady && pb.authStore.isValid) return true
  if (pbAuthPromise) return pbAuthPromise
  pbAuthPromise = (async () => {
    try {
      const res = await fetch('/api/auth/token', { method: 'POST', cache: 'no-store' })
      if (!res.ok) {
        console.warn('[PocketBase] Token otentikasi cloud belum tersedia. Mode penyimpanan lokal aktif.')
        return false
      }
      const data = await res.json()
      if (!data?.token) return false
      pb.authStore.save(data.token, data.record)
      cloudWriteReady = true
      console.info('[PocketBase] Autentikasi JWT cloud berhasil aktif.')
      return true
    } catch (err) {
      console.warn('[PocketBase] Login cloud gagal:', (err as any)?.message || err)
      return false
    } finally {
      pbAuthPromise = null
    }
  })()
  return pbAuthPromise
}

export let lastSavedCloudTimestamp: string | null = null

export async function loadBranchDbFromPocketBase(branchCode: string): Promise<any | null> {
  if (!branchCode) return null
  const bCode = branchCode.toUpperCase()
  try {
    await ensurePocketBaseAuth()
    const rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${bCode}"`)
    if (rec && rec.data) {
      const result = typeof rec.data === 'string' ? JSON.parse(rec.data) : rec.data
      result._cloudUpdatedAt = rec.updated_at || rec.updated || ''
      return result
    }
    return null
  } catch (err: any) {
    if (err?.status !== 404) {
      console.warn('[PocketBase] Error loading branch data:', err?.message || err)
    }
    return null
  }
}

export const BRANCH_RECORD_IDS: Record<string, string> = {
  BJM: 'k85dbt8n2846f9j',
  BLP: 'f9ct444c7h5wg56',
  FRP: '4a9z4cj65wbwite',
  JKT: '56bx702mokm5xs4',
  PKB: 'n1n2o4s7ox5n59k',
  PLB: 'a1miaja0bn7966r',
  SBY: '3fm1amb0lbx4ajf',
  SDP: '356a0bfdeisolvs',
  SMD: 'o908yc64yv9h57x',
  SMG: '2r3403gqik10yh5',
  SPT: 'hy670k7v66r4uk8',
  TBT: '33ca5pbqzj03wfw',
  HO: 'f81p101x416a71v',
}

export const branchRecordIdMap = new Map<string, string>(Object.entries(BRANCH_RECORD_IDS))

/** Hasil simpan cloud — membedakan 'tersimpan' vs 'disimpan setelah merge'. */
export interface CloudSaveOutcome {
  ok: boolean
  /** true = cloud ternyata sudah punya data lebih baru dari basis device ini. */
  mergedFromCloud: boolean
  /** jumlah record milik device lain yang diselamatkan (tidak ditimpa). */
  diselamatkan: number
  /** true = cloud lenih baru dari basis DAN device ini tidak berhak menimpa. */
  blockedStale: boolean
}

export async function saveBranchDbToPocketBase(
  branchCode: string,
  branchDb: any,
  _options?: { forceOverwrite?: boolean; deletedIds?: Set<string>; mutatedIds?: Set<string>; baseUpdatedAt?: string }
): Promise<CloudSaveOutcome> {
  const fail = (): CloudSaveOutcome => ({ ok: false, mergedFromCloud: false, diselamatkan: 0, blockedStale: false })
  if (!branchCode) return fail()
  if (!isEditAllowed()) {
    console.warn(`[PocketBase] Simpan dibatalkan untuk ${branchCode}: Pengguna berada dalam Mode Lihat (Read-Only).`)
    return fail()
  }

  try {
    const nowIso = new Date().toISOString()
    const bCode = branchCode.toUpperCase()
    const dataToSave = branchDb || {}

    // 1. Ambil record cloud dulu — untuk merge per-record & cek anti-timpa.
    let recordId = branchRecordIdMap.get(bCode)
    let cloudData: any = null
    let cloudUpdatedAt = ''
    try {
      const rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${bCode}"`)
      if (rec?.id) {
        recordId = rec.id
        branchRecordIdMap.set(bCode, rec.id)
        cloudData = typeof rec.data === 'string' ? JSON.parse(rec.data) : rec.data
        cloudUpdatedAt = rec.updated_at || rec.updated || ''
      }
    } catch {
      // record belum ada -> akan dibuat baru di bawah
    }

    // 2. Gerbang anti-timpa: kalau cloud LEBIH BARU dari basis yang diketahui device ini,
    //    berarti ada user lain menyimpan setelah kita memuat. Jangan timpa.
    const base = _options?.baseUpdatedAt || ''
    let blockedStale = false
    if (!_options?.forceOverwrite && cloudUpdatedAt && base && cloudUpdatedAt > base) {
      blockedStale = true
    }

    // 3. Merge per-record: record milik sesi lain di cloud DIPERTAHANKAN (kecuali sengaja dihapus).
    //    Untuk id yang sama, versi device ini yang dipakai jika sengaja dimutasi di sesi ini.
    let diselamatkan = 0
    let mergedFromCloud = false
    let finalData = dataToSave
    if (cloudData && typeof cloudData === 'object' && !blockedStale) {
      const r = mergeBranchData(cloudData, dataToSave, _options?.deletedIds, _options?.mutatedIds)
      finalData = r.merged
      // Jika forceOverwrite aktif (misal saat upload / ganti seluruh Service Matrix),
      // pastikan serviceMatrix lokal yang baru tidak ditimpa kembali oleh snapshot cloud lama.
      if (_options?.forceOverwrite && Array.isArray(dataToSave.serviceMatrix)) {
        finalData.serviceMatrix = dataToSave.serviceMatrix
      }
      diselamatkan = r.totalDiselamatkan
      mergedFromCloud = diselamatkan > 0
      if (mergedFromCloud) {
        console.info(
          `[PocketBase Merge] ${bCode}: ${diselamatkan} record dari sesi lain dipertahankan (tidak ditimpa).`,
        )
      }
    } else if (cloudData && blockedStale) {
      // Cloud lebih baru -> pakai data cloud sebagai basis supaya tidak ada yang hilang,
      // lalu tetap merge supaya perubahan device ini juga ikut tersimpan.
      const r = mergeBranchData(cloudData, dataToSave, _options?.deletedIds, _options?.mutatedIds)
      finalData = r.merged
      if (_options?.forceOverwrite && Array.isArray(dataToSave.serviceMatrix)) {
        finalData.serviceMatrix = dataToSave.serviceMatrix
      }
      diselamatkan = r.totalDiselamatkan
      mergedFromCloud = true
      console.warn(
        `[PocketBase Anti-Timpa] ${bCode}: cloud (${cloudUpdatedAt}) lebih baru dari basis device (${base}). ` +
        `Data cloud dipakai sebagai basis, ${diselamatkan} record diselamatkan.`,
      )
    }

    finalData._lastSenderId = CLIENT_SESSION_ID
    finalData.updatedAt = nowIso

    const payload = {
      branch_code: bCode,
      data: finalData,
      total_units: Array.isArray(finalData?.units) ? finalData.units.length : 0,
      total_plans: Array.isArray(finalData?.servicePlans) ? finalData.servicePlans.length : 0,
      last_sync: nowIso,
      updated_at: nowIso,
    }

    // WAJIB: pastikan autentikasi sebelum menulis. Tanpa ini PB menolak 403 dan
    // data user tidak pernah sampai ke cloud (akar kehilangan data IRMA/WBS).
    const authOk = await ensurePocketBaseAuth()
    if (!authOk) {
      console.warn('[PocketBase] Penyimpanan ke cloud dibatalkan: Autentikasi aplikasi PocketBase tidak berhasil.')
      return fail()
    }

    const w = await pbWrite('branch_databases', recordId ? 'update' : 'create', recordId || '', payload)
    if (!w.ok) {
      console.warn(`[PocketBase] Simpan cloud gagal untuk ${bCode}: ${w.error}`)
      return fail()
    }
    if (!recordId && w.record?.id) branchRecordIdMap.set(bCode, w.record.id)

    lastSavedCloudTimestamp = nowIso
    return { ok: true, mergedFromCloud, diselamatkan, blockedStale }
  } catch (err) {
    console.error('[PocketBase] Network error saving branch data:', err)
    return fail()
  }
}

export async function getBranchRemoteUpdatedAt(branchCode: string): Promise<string | null> {
  const meta = await getBranchRemoteMeta(branchCode)
  return meta?.updatedAt || null
}

/** Meta cloud untuk satu cabang — updated_at + jumlah record (untuk deteksi divergensi isi). */
export async function getBranchRemoteMeta(
  branchCode: string,
): Promise<{ updatedAt: string | null; totalPlans: number | null; totalUnits: number | null } | null> {
  if (!branchCode) return null
  try {
    await ensurePocketBaseAuth()
    const bCode = branchCode.toUpperCase()
    const rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${bCode}"`, {
      fields: 'updated_at,updated,total_plans,total_units',
    })
    if (!rec) return null
    return {
      updatedAt: rec?.updated_at || rec?.updated || null,
      totalPlans: typeof rec?.total_plans === 'number' ? rec.total_plans : null,
      totalUnits: typeof rec?.total_units === 'number' ? rec.total_units : null,
    }
  } catch {
    return null
  }
}

export async function loadAllBranchDatabasesFromPocketBase(): Promise<any[]> {
  try {
    await ensurePocketBaseAuth()
    const records = await pb.collection('branch_databases').getFullList({
      fields: 'branch_code,data,total_units,total_plans,last_sync,updated_at',
    })
    return records.map((r: any) => ({
      ...r,
      data: typeof r.data === 'string' ? JSON.parse(r.data) : r.data,
    }))
  } catch (err) {
    console.error('[PocketBase] Failed loading all branch databases:', err)
    return []
  }
}

export async function loadAllBranchMetaFromPocketBase(): Promise<Array<{ branch_code: string; updated_at: string; total_units: number; total_plans: number }>> {
  try {
    await ensurePocketBaseAuth()
    const records = await pb.collection('branch_databases').getFullList({
      fields: 'branch_code,updated_at,updated,total_units,total_plans',
    })
    return records.map((r: any) => ({
      branch_code: r.branch_code,
      updated_at: r.updated_at || r.updated || '',
      total_units: r.total_units || 0,
      total_plans: r.total_plans || 0,
    }))
  } catch {
    return []
  }
}

export function subscribeBranchRealtime(
  onBranchUpdate: (branchCode: string, remoteData: any, remoteUpdatedAt: string) => void
): () => void {
  let unsub: (() => void) | null = null
  let isCancelled = false

  const init = async () => {
    try {
      // WAJIB: Pastikan otentikasi PB selesai dulu sebelum subscribe.
      // Tanpa token, PocketBase menganggap koneksi ini tamu (guest).
      // Aturan branch_databases menolak guest sehingga event realtime tidak pernah dikirim PB.
      await ensurePocketBaseAuth()
      if (isCancelled) return

      unsub = await pb.collection('branch_databases').subscribe('*', (e: any) => {
        if (!e.record) return
        const branchCode = (e.record.branch_code || '').toUpperCase()
        const rawData = e.record.data
        if (!rawData) return
        const recordData = typeof rawData === 'string' ? JSON.parse(rawData) : rawData

        // Abaikan jika update berasal dari sesi browser ini sendiri
        if (recordData._lastSenderId && recordData._lastSenderId === CLIENT_SESSION_ID) {
          return
        }

        const remoteUpdatedAt = e.record.updated_at || e.record.updated || ''
        recordData._cloudUpdatedAt = remoteUpdatedAt
        onBranchUpdate(branchCode, recordData, remoteUpdatedAt)
      })
      console.info('[PocketBase Realtime] Terhubung ke SSE broadcast sinkronisasi instan dengan autentikasi.')
    } catch (err) {
      console.warn('[PocketBase Realtime] Gagal subscribe:', err)
    }
  }

  init()

  return () => {
    isCancelled = true
    if (unsub) {
      try { unsub() } catch {}
    } else {
      pb.collection('branch_databases').unsubscribe('*').catch(() => {})
    }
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

const DEFAULT_MAINTENANCE_MSG = 'Aplikasi sedang down karena pemeliharaan sistem. Silakan coba kembali beberapa saat lagi.'
const DEFAULT_ACCOUNT_LOCK_MSG = 'Akun roqimon telah dikunci dari jarak jauh. Hubungi administrator untuk membuka kembali akses.'

export async function getAccountLock(): Promise<AccountLockStatus> {
  try {
    const rec = await pb.collection('branch_databases').getFirstListItem('branch_code="HO"', {
      fields: 'data,updated_at',
    })
    const d = typeof rec?.data === 'string' ? JSON.parse(rec.data) : rec?.data
    const lock = d?.accountLock
    if (!lock || typeof lock !== 'object') return { locked: false, message: DEFAULT_ACCOUNT_LOCK_MSG }
    return {
      locked: Boolean(lock.locked),
      message: lock.message || DEFAULT_ACCOUNT_LOCK_MSG,
      updatedAt: lock.updatedAt || rec.updated_at,
      updatedBy: lock.updatedBy,
    }
  } catch {
    return { locked: false, message: DEFAULT_ACCOUNT_LOCK_MSG }
  }
}

export async function setAccountLock(locked: boolean, message: string = DEFAULT_ACCOUNT_LOCK_MSG, updatedBy: string = 'roqimon'): Promise<boolean> {
  try {
    const rec = await pb.collection('branch_databases').getFirstListItem('branch_code="HO"')
    const d = typeof rec?.data === 'string' ? JSON.parse(rec.data) : (rec?.data || {})
    d.accountLock = { locked, message, updatedAt: new Date().toISOString(), updatedBy }
    const w = await pbWrite('branch_databases', 'update', rec.id, {
      data: d,
      updated_at: new Date().toISOString(),
    })
    if (!w.ok) throw new Error(w.error || 'gagal menyimpan ke cloud')
    return true
  } catch (err) {
    console.error('[PocketBase] Failed setAccountLock:', err)
    return false
  }
}

export async function getMaintenanceStatus(): Promise<MaintenanceStatus> {
  try {
    const rec = await pb.collection('branch_databases').getFirstListItem('branch_code="HO"', {
      fields: 'data,updated_at',
    })
    const d = typeof rec?.data === 'string' ? JSON.parse(rec.data) : rec?.data
    return {
      active: Boolean(d?.maintenanceMode),
      message: d?.maintenanceMessage || DEFAULT_MAINTENANCE_MSG,
      updatedAt: rec?.updated_at,
    }
  } catch {
    return { active: false, message: DEFAULT_MAINTENANCE_MSG }
  }
}

export async function setMaintenanceStatus(active: boolean, message: string = DEFAULT_MAINTENANCE_MSG, updatedBy: string = 'roqimon'): Promise<boolean> {
  try {
    const rec = await pb.collection('branch_databases').getFirstListItem('branch_code="HO"')
    const d = typeof rec?.data === 'string' ? JSON.parse(rec.data) : (rec?.data || {})
    d.maintenanceMode = active
    d.maintenanceMessage = message
    d.maintenanceUpdatedBy = updatedBy
    d.maintenanceUpdatedAt = new Date().toISOString()
    const w = await pbWrite('branch_databases', 'update', rec.id, {
      data: d,
      updated_at: new Date().toISOString(),
    })
    if (!w.ok) throw new Error(w.error || 'gagal menyimpan ke cloud')
    return true
  } catch (err) {
    console.error('[PocketBase] Failed setMaintenanceStatus:', err)
    return false
  }
}

export interface CloudWATemplates {
  serviceOverdue?: string
  serviceUpcoming?: string
  serviceUpcoming30d?: string
  warrantyReminder?: string
  mechanicDispatch?: string
}

export async function loadWaTemplatesFromPocketBase(branchCode: string): Promise<CloudWATemplates | null> {
  if (!branchCode) return null
  try {
    const rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${branchCode.toUpperCase()}"`)
    const d = typeof rec?.data === 'string' ? JSON.parse(rec.data) : rec?.data
    return d?.waTemplates || null
  } catch {
    return null
  }
}

export async function saveWaTemplatesToPocketBase(branchCode: string, templates: CloudWATemplates): Promise<boolean> {
  if (!branchCode) return false
  try {
    const rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${branchCode.toUpperCase()}"`)
    const d = typeof rec?.data === 'string' ? JSON.parse(rec.data) : (rec?.data || {})
    const w = await pbWrite('branch_databases', 'update', rec.id, {
      data: d,
      updated_at: new Date().toISOString(),
    })
    if (!w.ok) throw new Error(w.error || 'gagal menyimpan ke cloud')
    return true
  } catch {
    return false
  }
}

export const loadBranchMetaFromPocketBase = async (
  branchCode: string
): Promise<{ branch_code: string; total_units: number; total_plans: number; last_sync: string; updated_at: string } | null> => {
  if (!branchCode) return null
  try {
    const rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${branchCode.toUpperCase()}"`, {
      fields: 'branch_code,total_units,total_plans,last_sync,updated_at',
    })
    return {
      branch_code: rec.branch_code,
      total_units: rec.total_units || 0,
      total_plans: rec.total_plans || 0,
      last_sync: rec.last_sync || rec.updated,
      updated_at: rec.updated_at || rec.updated,
    }
  } catch {
    return null
  }
}

export interface CloudWaAlertConfig {
  [key: string]: any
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
  categoryLimits?: Record<string, number>
  onlyPendingAlerts?: boolean
  // Daily Digest Alert Configuration
  dailyDigestEnabled?: boolean
  dailyDigestSendTime?: string
  dailyDigestPhone?: string
  dailyDigestScheduleDays?: 'daily' | 'workdays'
  dailyDigestCategories?: {
    overdue: boolean
    h7: boolean
    h30: boolean
    warranty: boolean
  }
  lastDailyDigestSentDate?: string
  updatedAt: string
}

export async function loadWaAlertConfigFromPocketBase(branchCode: string): Promise<CloudWaAlertConfig | null> {
  if (!branchCode) return null
  try {
    const bCode = branchCode.toUpperCase()
    const rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${bCode}"`)
    const bData = typeof rec?.data === 'string' ? JSON.parse(rec.data) : rec?.data
    // Ambil config dari payload cabang. Sebelumnya variabel ini di-set null dan tidak
    // pernah diisi, sehingga fungsi selalu mengembalikan null (jam kirim & status kunci
    // yang tersimpan di cloud tidak pernah terbaca).
    const cfg: CloudWaAlertConfig | null =
      bData && typeof bData === 'object'
        ? (bData.waAlertConfig || bData.waAlertSettings || null)
        : null
    if (bData && typeof bData === 'object') {
      if (cfg && typeof cfg === 'object') {
        if (!Array.isArray(cfg.selectedCategories)) {
          cfg.selectedCategories = ['overdue', 'h7', 'h30', 'warranty30']
        }
        return cfg
      }
    }
    return null
  } catch (err) {
    console.warn('[PocketBase] Error loading WA alert config:', err)
    return null
  }
}

export async function saveWaAlertConfigToPocketBase(
  branchCode: string,
  config: Partial<CloudWaAlertConfig> & { isLocked: boolean },
  inMemoryBranchData?: any
): Promise<boolean> {
  if (!branchCode) return false
  try {
    const bCode = branchCode.toUpperCase()
    const isPlb = bCode === 'PLB'
    let rec: any = null
    let branchData: any = null

    try {
      rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${bCode}"`)
      branchData = typeof rec?.data === 'string' ? JSON.parse(rec.data) : (rec?.data || {})
    } catch {
      branchData = {}
    }

    // PENTING: sebelumnya di sini ada `const config = {}` dan `const prevConfig = {}`
    // yang MENUTUPI parameter `config` dan tidak pernah diisi, sehingga seluruh nilai
    // yang dikirim dari UI terbuang dan hasil merge (mergedConfig) juga tidak pernah
    // ditulis. Akibatnya "Kunci & Simpan" tidak benar-benar menyimpan setelan ke
    // PocketBase; setelan hanya ikut terkirim saat payload DB kebetulan disimpan,
    // sehingga jam kirim baru terbaca cron beberapa menit kemudian.
    const prevConfig: any =
      (branchData && typeof branchData === 'object' && (branchData.waAlertConfig || branchData.waAlertSettings)) || {}
    const incoming: any = config && typeof config === 'object' ? config : {}
    if (inMemoryBranchData && typeof inMemoryBranchData === 'object' && Array.isArray(inMemoryBranchData.units)) {
      branchData = { ...inMemoryBranchData, ...branchData }
    }

    const cleanPrevToken = prevConfig.fonnteToken && !isPlb && prevConfig.fonnteToken === 'njaQKQZrMSkQ6P2YxgUN' ? '' : prevConfig.fonnteToken
    const safeSelectedCategories =
      Array.isArray(incoming.selectedCategories)
        ? incoming.selectedCategories
        : Array.isArray(prevConfig.selectedCategories)
        ? prevConfig.selectedCategories
        : ['overdue', 'h7', 'h30', 'warranty30']
    const isTimeChanged = Boolean(incoming.dailySendTime && prevConfig.dailySendTime && incoming.dailySendTime !== prevConfig.dailySendTime)

    const mergedConfig: CloudWaAlertConfig = {
      isLocked: incoming.isLocked !== undefined ? incoming.isLocked : (prevConfig.isLocked !== undefined ? prevConfig.isLocked : true),
      alertMode: incoming.alertMode || prevConfig.alertMode || 'test',
      targetRouting: incoming.targetRouting || prevConfig.targetRouting || 'test',
      testPhone: incoming.testPhone !== undefined ? incoming.testPhone : (prevConfig.testPhone || WA_ADMIN.display),
      testName: incoming.testName !== undefined ? incoming.testName : (prevConfig.testName || 'Rohim'),
      selectedCategories: safeSelectedCategories,
      dailySendTime: incoming.dailySendTime || prevConfig.dailySendTime || '08:30',
      scheduleDays: incoming.scheduleDays || prevConfig.scheduleDays || 'workdays',
      dispatchDelaySecs: incoming.dispatchDelaySecs !== undefined ? incoming.dispatchDelaySecs : (prevConfig.dispatchDelaySecs !== undefined ? prevConfig.dispatchDelaySecs : 5),
      fonnteToken: incoming.fonnteToken !== undefined ? incoming.fonnteToken : (cleanPrevToken || (isPlb ? 'njaQKQZrMSkQ6P2YxgUN' : '')),
      lastDispatchedDate: isTimeChanged ? undefined : (incoming.lastDispatchedDate !== undefined ? incoming.lastDispatchedDate : prevConfig.lastDispatchedDate),
      lastDispatchedSchedule: isTimeChanged ? '' : (incoming.lastDispatchedSchedule !== undefined ? incoming.lastDispatchedSchedule : prevConfig.lastDispatchedSchedule),
      lastDispatchedAt: incoming.lastDispatchedAt !== undefined ? incoming.lastDispatchedAt : prevConfig.lastDispatchedAt,
      lastDispatchedLog: incoming.lastDispatchedLog !== undefined ? incoming.lastDispatchedLog : prevConfig.lastDispatchedLog,
      dailyDispatchedCounts: incoming.dailyDispatchedCounts !== undefined ? incoming.dailyDispatchedCounts : (prevConfig.dailyDispatchedCounts || {}),
      categoryLimits: incoming.categoryLimits || prevConfig.categoryLimits || { overdue: 1, h7: 1, h30: 1, warranty30: 1 },
      onlyPendingAlerts: incoming.onlyPendingAlerts !== undefined ? incoming.onlyPendingAlerts : (prevConfig.onlyPendingAlerts !== undefined ? prevConfig.onlyPendingAlerts : true),
      // Daily Digest Alert Configuration
      dailyDigestEnabled: incoming.dailyDigestEnabled !== undefined ? incoming.dailyDigestEnabled : prevConfig.dailyDigestEnabled,
      dailyDigestSendTime: incoming.dailyDigestSendTime || prevConfig.dailyDigestSendTime || '08:00',
      dailyDigestPhone: incoming.dailyDigestPhone !== undefined ? incoming.dailyDigestPhone : prevConfig.dailyDigestPhone,
      dailyDigestScheduleDays: incoming.dailyDigestScheduleDays || prevConfig.dailyDigestScheduleDays || 'workdays',
      dailyDigestCategories: incoming.dailyDigestCategories || prevConfig.dailyDigestCategories,
      lastDailyDigestSentDate: incoming.lastDailyDigestSentDate || prevConfig.lastDailyDigestSentDate,
      updatedAt: new Date().toISOString(),
    }


    // Tulis hasil merge ke payload cabang agar cron langsung membacanya.
    // Cron membaca dbData.waAlertConfig || dbData.waAlertSettings.
    if (branchData && typeof branchData === 'object') {
      branchData.waAlertConfig = { ...mergedConfig }
      branchData.waAlertSettings = { ...mergedConfig }
    } else {
      branchData = { waAlertConfig: { ...mergedConfig }, waAlertSettings: { ...mergedConfig } }
    }

    const nowIso = new Date().toISOString()
    const w = await pbWrite('branch_databases', rec?.id ? 'update' : 'create', rec?.id || '', {
      branch_code: bCode,
      data: branchData,
      updated_at: nowIso,
      last_sync: nowIso,
    })
    if (!w.ok) throw new Error(w.error || 'gagal menyimpan konfigurasi WA')
    return true
  } catch {
    return false
  }
}

// Backward Compatibility Aliases so all other pages continue working seamlessly
export const supabaseUrl = 'https://bpservice.web.id/pb'
export const supabaseAnonKey = 'pocketbase'
export const supabase = null
export const isSupabaseConfigured = true
export const syncBroadcastChannel = null
export async function broadcastBranchSync(): Promise<void> {}
export const loadBranchDbFromSupabase = loadBranchDbFromPocketBase
export const saveBranchDbToSupabase = saveBranchDbToPocketBase
export const loadBranchMetaFromSupabase = loadBranchMetaFromPocketBase
export const loadAllBranchDatabasesFromSupabase = loadAllBranchDatabasesFromPocketBase
export const loadAllBranchMetaFromSupabase = loadAllBranchMetaFromPocketBase
export const loadWaTemplatesFromSupabase = loadWaTemplatesFromPocketBase
export const saveWaTemplatesToSupabase = saveWaTemplatesToPocketBase
export const loadWaAlertConfigFromSupabase = loadWaAlertConfigFromPocketBase
export const saveWaAlertConfigToSupabase = saveWaAlertConfigToPocketBase
