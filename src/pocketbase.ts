import PocketBase from 'pocketbase'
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

export function getPocketBaseUrl(): string {
  if (typeof window === 'undefined') return 'https://bpservice.biz.id/pb'
  if (window.location.hostname === 'bpservice.biz.id') {
    return `${window.location.origin}/pb`
  }
  // Saat akses via localhost / IP lokal laptop, tetap sambungkan ke backend PocketBase VPS
  return 'https://bpservice.biz.id/pb'
}

export const pb = new PocketBase(getPocketBaseUrl())
pb.autoCancellation(false)

export const isPocketBaseConfigured = true

export const CLIENT_SESSION_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'client_' + Math.random().toString(36).substring(2, 9)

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
  code: string
  name: string
  region: string
  pin: string
  created_at?: string
}

export async function fetchBranchRecords(): Promise<BranchRecord[]> {
  try {
    const records = await pb.collection('branches').getFullList<BranchRecord>({
      sort: 'code',
    })
    if (records && records.length > 0) {
      records.forEach((rec) => {
        registerDynamicBranch({
          code: rec.code,
          name: rec.name,
          region: rec.region,
          defaultPin: rec.pin,
        })
      })
      return records
    }
  } catch (err) {
    console.warn('[PocketBase] Menggunakan fallback KNOWN_BRANCHES:', err)
  }
  return KNOWN_BRANCHES.map((b) => ({
    code: b.code,
    name: b.name,
    region: b.region,
    pin: b.defaultPin || '1993',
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
    const existing = await pb.collection('branches').getFirstListItem(`code="${code}"`)
    await pb.collection('branches').update(existing.id, { pin })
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

export async function createBranch(code: string, name: string, region: string, pin: string = '1993'): Promise<{ ok: boolean; error?: string }> {
  if (!isEditAllowed()) return { ok: false, error: 'Aksi ditolak: Mode Lihat (Read-Only).' }
  const c = code.trim().toUpperCase()
  const n = name.trim()
  const r = region.trim()
  const p = pin.trim() || '1993'

  try {
    let existingId: string | null = null
    try {
      const existing = await pb.collection('branches').getFirstListItem(`code="${c}"`)
      existingId = existing.id
    } catch {}

    if (existingId) {
      await pb.collection('branches').update(existingId, { name: n, region: r || `Wilayah ${n}`, pin: p })
    } else {
      await pb.collection('branches').create({ code: c, name: n, region: r || `Wilayah ${n}`, pin: p })
    }
    registerDynamicBranch({ code: c, name: n, region: r || `Wilayah ${n}`, defaultPin: p })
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
    const existing = await pb.collection('branches').getFirstListItem(`code="${c}"`)
    await pb.collection('branches').delete(existing.id)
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

  const isSuperUser = u.toLowerCase() === 'roqimon'
  const isHO = u.toUpperCase() === 'HO'

  if (isSuperUser) {
    if (p !== '@123#.com') return { ok: false, error: 'Password salah.' }
    return { ok: true, branchCode: 'HO', isSuperUser: true, username: 'roqimon' }
  }

  if (isHO) {
    let expectedPin = '@123#.com'
    try {
      const rec = await pb.collection('branches').getFirstListItem('code="HO"')
      if (rec?.pin) expectedPin = rec.pin
    } catch {}

    const validHoPins = [expectedPin, '@123#.com', '1993', 'admin01']
    if (!validHoPins.includes(p)) return { ok: false, error: 'Password salah.' }
    return { ok: true, branchCode: 'HO', isSuperUser: false, username: 'HO' }
  }

  const targetCode = u.toUpperCase()
  let branch = getBranchByCode(targetCode)
  let expectedPin = branch?.defaultPin || '1993'

  try {
    const rec = await pb.collection('branches').getFirstListItem(`code="${targetCode}"`)
    if (rec?.pin) {
      expectedPin = rec.pin
      if (!branch) {
        branch = { code: rec.code, name: rec.name, region: rec.region, defaultPin: rec.pin }
        registerDynamicBranch(branch)
      }
    }
  } catch {}

  if (!branch) return { ok: false, error: 'Username atau kode cabang tidak valid.' }
  if (p !== expectedPin) return { ok: false, error: 'Password cabang salah.' }

  return { ok: true, branchCode: targetCode, isSuperUser: false, username: targetCode }
}

export let lastSavedCloudTimestamp: string | null = null

export async function loadBranchDbFromPocketBase(branchCode: string): Promise<any | null> {
  if (!branchCode) return null
  const bCode = branchCode.toUpperCase()
  try {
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

export async function saveBranchDbToPocketBase(
  branchCode: string,
  branchDb: any,
  options?: { forceOverwrite?: boolean; deletedIds?: Set<string>; baseUpdatedAt?: string }
): Promise<boolean> {
  if (!branchCode) return false
  if (!isEditAllowed()) {
    console.warn(`[PocketBase] Simpan dibatalkan untuk ${branchCode}: Pengguna berada dalam Mode Lihat (Read-Only).`)
    return false
  }

  try {
    const totalUnits = Array.isArray(branchDb?.units) ? branchDb.units.length : 0
    const totalPlans = Array.isArray(branchDb?.servicePlans) ? branchDb.servicePlans.length : 0
    const nowIso = new Date().toISOString()
    const bCode = branchCode.toUpperCase()

    let dataToSave = branchDb

    let existingRecord: any = null
    try {
      existingRecord = await pb.collection('branch_databases').getFirstListItem(`branch_code="${bCode}"`)
    } catch {}

    if (options?.forceOverwrite) {
      dataToSave = { ...(branchDb || {}) }
      if (existingRecord?.data && typeof existingRecord.data === 'object') {
        const cloudData = typeof existingRecord.data === 'string' ? JSON.parse(existingRecord.data) : existingRecord.data
        for (const f of MANAGED_FIELDS) {
          if (cloudData[f] !== undefined) dataToSave[f] = cloudData[f]
        }
      }
    } else if (existingRecord?.data) {
      const cloudData = typeof existingRecord.data === 'string' ? JSON.parse(existingRecord.data) : existingRecord.data
      if (cloudData && typeof cloudData === 'object') {
        const hasil = mergeBranchData(cloudData, branchDb, options?.deletedIds)
        dataToSave = hasil.merged
      }
    }

    // Tandai sender ID agar device pengirim tidak me-reload datanya sendiri
    dataToSave._lastSenderId = CLIENT_SESSION_ID
    dataToSave.updatedAt = nowIso

    const payload = {
      branch_code: bCode,
      data: dataToSave,
      total_units: totalUnits,
      total_plans: totalPlans,
      last_sync: nowIso,
      updated_at: nowIso,
    }

    if (existingRecord?.id) {
      await pb.collection('branch_databases').update(existingRecord.id, payload)
    } else {
      await pb.collection('branch_databases').create(payload)
    }

    lastSavedCloudTimestamp = nowIso

    // Tulis juga ke disk server jika endpoint tersedia
    try {
      fetch(`/api/save-db?branch=${bCode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dataToSave),
      }).catch(() => {})
    } catch {}

    return true
  } catch (err) {
    console.error('[PocketBase] Network error saving branch data:', err)
    return false
  }
}

export async function getBranchRemoteUpdatedAt(branchCode: string): Promise<string | null> {
  if (!branchCode) return null
  try {
    const bCode = branchCode.toUpperCase()
    const rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${bCode}"`, {
      fields: 'updated_at,updated',
    })
    return rec?.updated_at || rec?.updated || null
  } catch {
    return null
  }
}

export async function loadAllBranchDatabasesFromPocketBase(): Promise<any[]> {
  try {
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
  try {
    pb.collection('branch_databases').subscribe('*', (e: any) => {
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
    console.info('[PocketBase Realtime] Terhubung ke SSE broadcast sinkronisasi instan.')

    return () => {
      pb.collection('branch_databases').unsubscribe('*').catch(() => {})
    }
  } catch (err) {
    console.warn('[PocketBase Realtime] Gagal subscribe:', err)
    return () => {}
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
    await pb.collection('branch_databases').update(rec.id, {
      data: d,
      updated_at: new Date().toISOString(),
    })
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
    await pb.collection('branch_databases').update(rec.id, {
      data: d,
      updated_at: new Date().toISOString(),
    })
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
  momFollowup?: string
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
    d.waTemplates = { ...(d.waTemplates || {}), ...templates }
    await pb.collection('branch_databases').update(rec.id, {
      data: d,
      updated_at: new Date().toISOString(),
    })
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

export async function loadWaAlertConfigFromPocketBase(branchCode: string): Promise<CloudWaAlertConfig | null> {
  if (!branchCode) return null
  try {
    const bCode = branchCode.toUpperCase()
    const rec = await pb.collection('branch_databases').getFirstListItem(`branch_code="${bCode}"`)
    const bData = typeof rec?.data === 'string' ? JSON.parse(rec.data) : rec?.data
    if (bData && typeof bData === 'object') {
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

    if (inMemoryBranchData && typeof inMemoryBranchData === 'object' && Array.isArray(inMemoryBranchData.units)) {
      branchData = { ...inMemoryBranchData, ...branchData }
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
    if (rec?.id) {
      await pb.collection('branch_databases').update(rec.id, {
        data: branchData,
        updated_at: nowIso,
        last_sync: nowIso,
      })
    } else {
      await pb.collection('branch_databases').create({
        branch_code: bCode,
        data: branchData,
        updated_at: nowIso,
        last_sync: nowIso,
      })
    }
    return true
  } catch (err) {
    console.error('[PocketBase] Gagal menyimpan waAlertConfig:', err)
    return false
  }
}

// Backward Compatibility Aliases so all other pages continue working seamlessly
export const supabaseUrl = 'https://bpservice.biz.id/pb'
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
