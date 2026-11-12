/**
 * Pengaman penulisan cloud untuk pemakaian MULTI-SESI / multi-perangkat.
 *
 * Masalah: setiap sesi menyimpan snapshot SELURUH database dari memorinya.
 * Kalau sesi lain sudah menambah atau mengubah data lebih dulu, snapshot lama
 * dari sesi pasif (misal laptop yang terbuka) akan menghapus/menimpa data baru
 * tersebut (last-writer-wins brutal, tanpa peringatan).
 *
 * Solusi CRDT Last-Write-Wins (LWW) per-record dengan Deduplikasi Kunci Bisnis:
 * 1. Record yang hanya ada di cloud DIPERTAHANKAN (tidak dibuang).
 * 2. Pencocokan cerdas: bukan hanya via ID (UUID acak), tapi juga via Kunci Bisnis Riil
 *    (Serial Number Unit, Nama Customer, Kunci Plan, dll) untuk mencegah duplikasi massal
 *    saat data di-reseed / di-restore / dibuka di multi-perangkat berbeda ID.
 * 3. Untuk record yang sama di lokal dan cloud:
 *    - Jika record diubah aktif di sesi ini (sessionMutatedIds), niat sesi ini menang.
 *    - Jika record TIDAK diubah di sesi ini (hanya objek pasif di memori), data cloud
 *      yang lebih baru / mutakhir WAJIB MENANG.
 */

export const MERGE_TABLES = [
  'customers', 'units', 'servicePlans', 'partRequirements', 'pendingParts',
  'materials', 'mechanics',
  'serviceExecutions',
  'sourcingProjects',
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

function getBusinessKey(r: any, table: string): string | null {
  if (!r || typeof r !== 'object') return null
  if (table === 'units') {
    const sn = String(r.serial || '').trim().toUpperCase()
    return sn ? `unit_sn:${sn}` : null
  }
  if (table === 'customers') {
    const name = String(r.name || '').trim().toUpperCase()
    return name ? `cust_name:${name}` : null
  }
  if (table === 'mechanics') {
    const name = String(r.name || '').trim().toUpperCase()
    return name ? `mech_name:${name}` : null
  }
  if (table === 'materials') {
    const code = String(r.code || r.material || '').trim().toUpperCase()
    return code ? `mat_code:${code}` : null
  }
  if (table === 'servicePlans') {
    const target = String(r.serial || r.unitId || '').trim().toUpperCase()
    const job = String(r.job || r.serviceType || '').trim().toUpperCase()
    const date = String(r.plannedDate || '').trim()
    if (target && job && date) {
      return `plan:${target}|${job}|${date}`
    }
    return null
  }
  if (table === 'partRequirements') {
    const planId = String(r.servicePlanId || '').trim()
    const mat = String(r.material || '').trim().toUpperCase()
    const note = String(r.note || r.remarks || '').trim().toLowerCase()
    if (planId && mat) {
      return `part_req:${planId}|${mat}|${note}`
    }
    return null
  }
  return null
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
  const idRemap = new Map<string, string>() // cloudId -> localId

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

      // Bangun map record cloud berdasarkan ID dan Natural Key
      const cloudMap = new Map<string, any>()
      const cloudKeyMap = new Map<string, any>()
      const noIdCloud: any[] = []

      for (const cr of cloudArr) {
        if (!cr || typeof cr !== 'object') continue
        if (cr.id !== undefined && cr.id !== null) {
          if (!deletedIds || !deletedIds.has(cr.id)) {
            cloudMap.set(cr.id, cr)
          }
        } else {
          noIdCloud.push(cr)
        }

        const bKey = getBusinessKey(cr, tabel)
        if (bKey && (!deletedIds || !deletedIds.has(cr.id))) {
          cloudKeyMap.set(bKey, cr)
        }
      }

      let savedFromCloud = 0
      const localResult: any[] = []
      const seenLocalKeys = new Set<string>()

      // 1. Evaluasi setiap record lokal: LWW (Last-Write-Wins) cerdas + Business Key matching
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

        const lrKey = getBusinessKey(lr, tabel)
        if (lrKey) seenLocalKeys.add(lrKey)

        // Cari cr: prioritas via ID, fallback via Natural Business Key (anti duplikasi beda UUID)
        let cr = cloudMap.get(lr.id)
        if (!cr && lrKey) {
          cr = cloudKeyMap.get(lrKey)
          if (cr && cr.id && cr.id !== lr.id) {
            idRemap.set(cr.id, lr.id)
          }
        }

        if (!cr) {
          // Record hanya ada di lokal (record baru dibuat di sesi ini)
          localResult.push(lr)
          continue
        }

        // Record ada di lokal DAN ada di cloud!
        if (tabel === 'partRequirements') {
          // Preferensi record dengan isi lebih kaya (support & note terisi)
          const localScore = (lr.support ? 4 : 0) + (lr.note ? 2 : 0) + (lr.interval ? 1 : 0)
          const cloudScore = (cr.support ? 4 : 0) + (cr.note ? 2 : 0) + (cr.interval ? 1 : 0)
          const mergedPr = { ...cr, ...lr, id: lr.id }
          if (cloudScore > localScore) {
            if (cr.support) mergedPr.support = cr.support
            if (cr.note) mergedPr.note = cr.note
            if (cr.interval) mergedPr.interval = cr.interval
          }
          localResult.push(mergedPr)
          cloudMap.delete(cr.id)
          if (lr.id !== cr.id) cloudMap.delete(lr.id)
          continue
        }

        const isLocallyMutated = sessionMutatedIds ? sessionMutatedIds.has(lr.id) : false
        const localUpdated = String(lr.updatedAt || lr.createdAt || '')
        const cloudUpdated = String(cr.updatedAt || cr.createdAt || '')

        if (isLocallyMutated) {
          // User di tab ini secara eksplisit mengedit/mengklik record ini -> editan lokal diutamakan
          if (cloudUpdated && localUpdated && cloudUpdated > localUpdated) {
            // Konflik: cloud memiliki pembaruan yang lebih baru dari mutasi kita
            // Bila editan lokal mengubah status ke 'done', utamakan status 'done'
            if (lr.status === 'done' && cr.status !== 'done') {
              localResult.push({ ...cr, ...lr, id: lr.id, updatedAt: localUpdated || cloudUpdated })
            } else {
              localResult.push(lr)
            }
          } else {
            localResult.push(lr)
          }
        } else {
          // User di tab ini TIDAK PERNAH mengedit record ini di sesi ini (hanya data pasif di memori).
          // Jika cloud memiliki pembaruan lebih baru atau berbeda status selesai, CLOUD WAJIB MENANG!
          if (cloudUpdated && localUpdated && cloudUpdated > localUpdated) {
            localResult.push({ ...cr, id: lr.id })
            savedFromCloud++
          } else if (cr.status !== lr.status && cr.status === 'done') {
            // Proteksi khusus status selesai: jika sesi lain sudah menandai 'done', jangan kembalikan ke 'overdue'
            localResult.push({ ...cr, id: lr.id })
            savedFromCloud++
          } else if (cloudUpdated && !localUpdated) {
            localResult.push({ ...cr, id: lr.id })
            savedFromCloud++
          } else {
            localResult.push(lr)
          }
        }

        // Hapus dari cloudMap agar tidak dimasukkan kembali di loop cloudOnly
        cloudMap.delete(cr.id)
        if (lr.id !== cr.id) cloudMap.delete(lr.id)
      }

      // 2. Tambahkan record yang HANYA ada di cloud (dibuat oleh sesi lain di HP/laptop lain)
      const cloudOnly: any[] = []
      for (const cr of cloudMap.values()) {
        const crKey = getBusinessKey(cr, tabel)
        // PROTEKSI GANDA ANTI-DUPLIKASI:
        // Jika entity dengan kunci bisnis yang sama sudah ada di localResult,
        // JANGAN masukkan cr sebagai record duplikat baru!
        if (crKey && seenLocalKeys.has(crKey)) {
          continue
        }
        if (crKey) seenLocalKeys.add(crKey)

        cloudOnly.push(cr)
        savedFromCloud++
      }

      for (const cr of noIdCloud) {
        cloudOnly.push(cr)
        savedFromCloud++
      }

      merged[tabel] = [...localResult, ...cloudOnly]
      diselamatkan[tabel] = savedFromCloud
    }

    // Terapkan relink idRemap ke foreign key tabel terkait
    if (idRemap.size > 0) {
      if (Array.isArray(merged.units)) {
        for (const u of merged.units) {
          if (u.customerId && idRemap.has(u.customerId)) {
            u.customerId = idRemap.get(u.customerId)
          }
        }
      }
      if (Array.isArray(merged.servicePlans)) {
        for (const p of merged.servicePlans) {
          if (p.unitId && idRemap.has(p.unitId)) {
            p.unitId = idRemap.get(p.unitId)
          }
          if (p.customerId && idRemap.has(p.customerId)) {
            p.customerId = idRemap.get(p.customerId)
          }
        }
      }
      if (Array.isArray(merged.partRequirements)) {
        for (const pr of merged.partRequirements) {
          if (pr.servicePlanId && idRemap.has(pr.servicePlanId)) {
            pr.servicePlanId = idRemap.get(pr.servicePlanId)
          }
        }
      }
      if (Array.isArray(merged.serviceExecutions)) {
        for (const se of merged.serviceExecutions) {
          if (se.servicePlanId && idRemap.has(se.servicePlanId)) {
            se.servicePlanId = idRemap.get(se.servicePlanId)
          }
          if (se.unitId && idRemap.has(se.unitId)) {
            se.unitId = idRemap.get(se.unitId)
          }
        }
      }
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
