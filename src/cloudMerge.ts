/**
 * Pengaman penulisan cloud untuk pemakaian MULTI-SESI / multi-perangkat.
 *
 * Masalah: setiap sesi menyimpan snapshot SELURUH database dari memorinya.
 * Kalau sesi lain sudah menambah atau mengubah data lebih dulu, snapshot lama
 * dari sesi pasif (misal laptop yang terbuka) akan menghapus/menimpa data baru
 * tersebut (last-writer-wins brutal, tanpa peringatan).
 *
 * Solusi CRDT Last-Write-Wins (LWW) per-record:
 * 1. Record yang hanya ada di cloud DIPERTAHANKAN (tidak dibuang).
 * 2. Untuk ID yang sama di lokal dan cloud:
 *    - Jika record diubah aktif di sesi ini (sessionMutatedIds), niat sesi ini menang.
 *    - Jika record TIDAK diubah di sesi ini (hanya objek pasif di memori), data cloud
 *      yang lebih baru / mutakhir WAJIB MENANG (mencegah laptop menimpa editan HP).
 */

export const MERGE_TABLES = [
  'customers', 'units', 'servicePlans', 'partRequirements', 'pendingParts',
  'materials', 'mechanics', 'serviceMatrix',
  'serviceExecutions',
] as const

/** Field yang dikelola terpisah (bukan tabel array) — jangan hilang saat menyimpan. */
export const MANAGED_FIELDS = [
  'accountLock', 'waTemplates', 'waAlertConfig', 'waAlertSettings',
  'maintenanceMode', 'maintenanceMessage',
] as const

export interface MergeResult {
  merged: Record<string, any>
  /** jumlah record dari sesi lain yang diselamatkan, per tabel */
  diselamatkan: Record<string, number>
  totalDiselamatkan: number
}

/**
 * Gabungkan data cloud (sesi lain) ke dalam data lokal (sesi ini).
 * @param cloud data terbaru dari cloud
 * @param local snapshot sesi ini yang akan ditulis
 * @param deletedIds id-id yang sengaja dihapus oleh sesi ini agar tidak dihidupkan kembali
 * @param sessionMutatedIds id-id yang sengaja diubah oleh interaksi aktif user di tab ini
 */
export function mergeBranchData(
  cloud: Record<string, any> | null | undefined,
  local: Record<string, any> | null | undefined,
  deletedIds?: Set<string>,
  sessionMutatedIds?: Set<string>
): MergeResult {
  const merged: Record<string, any> = { ...(local || {}) }
  const diselamatkan: Record<string, number> = {}

  if (cloud && typeof cloud === 'object') {
    for (const tabel of MERGE_TABLES) {
      const cloudArr = cloud[tabel]
      const localArr = merged[tabel]
      if (!Array.isArray(cloudArr) || cloudArr.length === 0) continue

      if (!Array.isArray(localArr)) {
        // tabel ini tidak ada di sesi ini -> pakai punya cloud apa adanya (kecuali yang sengaja dihapus)
        const filteredCloud = deletedIds && deletedIds.size > 0
          ? cloudArr.filter((r: any) => !r?.id || !deletedIds.has(r.id))
          : cloudArr
        merged[tabel] = filteredCloud
        diselamatkan[tabel] = filteredCloud.length
        continue
      }

      // Bangun map record cloud berdasarkan ID
      const cloudMap = new Map<string, any>()
      for (const cr of cloudArr) {
        if (cr?.id !== undefined && cr?.id !== null) {
          if (!deletedIds || !deletedIds.has(cr.id)) {
            cloudMap.set(cr.id, cr)
          }
        }
      }

      let savedFromCloud = 0
      const localResult: any[] = []

      // 1. Evaluasi setiap record lokal: LWW (Last-Write-Wins) cerdas
      for (const lr of localArr) {
        if (!lr || lr.id === undefined || lr.id === null) {
          localResult.push(lr)
          continue
        }
        if (deletedIds && deletedIds.has(lr.id)) {
          // Record telah sengaja dihapus di sesi ini -> jangan simpan
          cloudMap.delete(lr.id)
          continue
        }

        const cr = cloudMap.get(lr.id)
        if (!cr) {
          // Record hanya ada di lokal (record baru dibuat di sesi ini)
          localResult.push(lr)
          continue
        }

        // Record ada di lokal DAN ada di cloud!
        const isLocallyMutated = sessionMutatedIds ? sessionMutatedIds.has(lr.id) : false
        const localUpdated = String(lr.updatedAt || lr.createdAt || '')
        const cloudUpdated = String(cr.updatedAt || cr.createdAt || '')

        if (isLocallyMutated) {
          // User di tab ini secara eksplisit mengedit/mengklik record ini -> editan lokal diutamakan
          if (cloudUpdated && localUpdated && cloudUpdated > localUpdated) {
            // Konflik: cloud memiliki pembaruan yang lebih baru dari mutasi kita
            // Bila editan lokal mengubah status ke 'done', utamakan status 'done'
            if (lr.status === 'done' && cr.status !== 'done') {
              localResult.push({ ...cr, ...lr, updatedAt: localUpdated || cloudUpdated })
            } else {
              localResult.push(lr)
            }
          } else {
            localResult.push(lr)
          }
        } else {
          // User di tab ini TIDAK PERNAH mengedit record ini di sesi ini (hanya data pasif di memori).
          // Jika cloud memiliki pembaruan lebih baru atau berbeda, CLOUD WAJIB MENANG!
          if (cloudUpdated && localUpdated && cloudUpdated > localUpdated) {
            localResult.push(cr)
            savedFromCloud++
          } else if (cr.status !== lr.status && cr.status === 'done') {
            // Proteksi khusus status selesai: jika sesi lain sudah menandai 'done', jangan kembalikan ke 'overdue'
            localResult.push(cr)
            savedFromCloud++
          } else if (cloudUpdated >= localUpdated) {
            localResult.push(cr)
          } else {
            localResult.push(lr)
          }
        }

        // Hapus dari cloudMap agar tidak dimasukkan kembali di loop cloudOnly
        cloudMap.delete(lr.id)
      }

      // 2. Tambahkan record yang HANYA ada di cloud (dibuat oleh sesi lain di HP/laptop lain)
      const cloudOnly: any[] = []
      for (const cr of cloudMap.values()) {
        cloudOnly.push(cr)
        savedFromCloud++
      }

      merged[tabel] = [...localResult, ...cloudOnly]
      diselamatkan[tabel] = savedFromCloud
    }

    // Field terkelola (waAlertConfig, waAlertSettings, accountLock, maintenanceMode, dll):
    // Dikelola oleh setter/endpoint khusus di cloud.
    // Saat menyimpan database tabel (units, plans, customers), SELALU prioritaskan data cloud terbaru
    // agar settingan yang diubah user tidak tertimpa oleh snapshot memori lokal lama!
    for (const f of MANAGED_FIELDS) {
      if (cloud[f] !== undefined) {
        merged[f] = cloud[f]
      }
    }
  }

  const totalDiselamatkan = Object.values(diselamatkan).reduce((a, b) => a + b, 0)
  return { merged, diselamatkan, totalDiselamatkan }
}
