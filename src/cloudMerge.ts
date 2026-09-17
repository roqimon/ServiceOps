/**
 * Pengaman penulisan cloud untuk pemakaian MULTI-SESI / multi-perangkat.
 *
 * Masalah: setiap sesi menyimpan snapshot SELURUH database dari memorinya.
 * Kalau sesi lain sudah menambah data lebih dulu, snapshot lama akan menghapus
 * data itu (last-writer-wins, tanpa peringatan).
 *
 * Solusi: saat terdeteksi ada penulisan dari sesi lain, gabungkan per-record
 * berdasarkan id — record yang hanya ada di cloud DIPERTAHANKAN, bukan dibuang.
 * Untuk id yang sama, versi sesi ini yang dipakai (niat user di sesi ini menang).
 */

export const MERGE_TABLES = [
  'customers', 'units', 'servicePlans', 'partRequirements', 'pendingParts',
  'materials', 'mechanics', 'serviceMatrix', 'moms', 'momActions',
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
 */
export function mergeBranchData(
  cloud: Record<string, any> | null | undefined,
  local: Record<string, any> | null | undefined,
  deletedIds?: Set<string>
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

      const idLokal = new Set(localArr.map((r: any) => r?.id).filter((v: any) => v !== undefined && v !== null))
      const hanyaDiCloud = cloudArr.filter((r: any) => {
        if (r?.id !== undefined && r?.id !== null) {
          if (idLokal.has(r.id)) return false
          // PENTING: Record yang sengaja dihapus di sesi ini TIDAK BOLEH dihidupkan kembali!
          if (deletedIds && deletedIds.has(r.id)) return false
          return true
        }
        return true
      })
      if (hanyaDiCloud.length === 0) continue

      merged[tabel] = [...localArr, ...hanyaDiCloud]
      diselamatkan[tabel] = hanyaDiCloud.length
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
