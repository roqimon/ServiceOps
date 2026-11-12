import type { DB, ServicePlan, Unit, Customer, PartRequirement, PartStatus } from './types'
import { resolvePlanUnit, resolvePlanCustomer, customerName } from './selectors'
import { getAreaZoneOfPlan, getMatrixPartsForPlan, cleanModel, effDate, standardJobKey } from './rules'
import { addDays, startOfWeek, todayISO } from './dates'
import { buildStockAliasMap, poolKeyFor } from './utils/stockAlias'

const RENTAL_CUSTOMER_ID = 'cust-rental'

export type PeriodBucket = 'all' | 'overdue' | 'thisWeek' | 'beli' | 'w1' | 'w2' | 'w3' | 'w4' | 'm1' | 'm2' | 'm3' | 'm4' | 'nextmonth' | 'done'

export function periodBucketOf(d: string, today: string, status?: string): Exclude<PeriodBucket, 'all'> {
  if (status === 'done') return 'done'
  if (d < today) return 'overdue'
  const ws = startOfWeek(today)
  if (d < addDays(ws, 7)) return 'w1'
  if (d < addDays(ws, 14)) return 'w2'
  if (d < addDays(ws, 21)) return 'w3'
  if (d < addDays(ws, 28)) return 'w4'
  if (d < addDays(ws, 56)) return 'm2'
  if (d < addDays(ws, 84)) return 'm3'
  if (d < addDays(ws, 112)) return 'm4'
  return 'nextmonth'
}

/** Evaluasi apakah suatu tanggal/plan memenuhi filter periode aktif (mendukung preset & rentang tanggal A - B) */
export function matchPeriodFilter(d: string, filterValues: string[], today: string, status?: string, urgentPlanIds?: Set<string>, planId?: string): boolean {
  if (!filterValues || filterValues.length === 0 || filterValues.includes('all')) return true

  const isDone = status === 'done'
  const hasDoneFilter = filterValues.includes('done')

  // 1. Plan yang sudah selesai (done) HANYA boleh keluar jika opsi 'done' dipilih (diklik).
  //    Jika 'done' tidak dipilih (misal user hanya pilih 'overdue' atau multi-pilih 'overdue' + 'w1'),
  //    maka plan 'done' WAJIB disembunyikan.
  if (isDone && !hasDoneFilter) {
    return false
  }

  // 2. Jika filter yang dipilih HANYA 'done' (tanpa preset lain),
  //    maka plan yang BUKAN 'done' WAJIB disembunyikan.
  if (!isDone && hasDoneFilter && filterValues.length === 1) {
    return false
  }

  // 3. Jika plan 'done' dan filter 'done' dipilih:
  //    Jika user juga memilih rentang tanggal kustom (range:..), pastikan tanggal plan masuk dalam rentang tersebut.
  if (isDone && hasDoneFilter) {
    const rangeFilters = filterValues.filter((f) => f.includes('..') || f.startsWith('range:'))
    if (rangeFilters.length > 0) {
      return rangeFilters.some((f) => {
        const cleanRange = f.replace(/^range:/, '')
        const [start, end] = cleanRange.split('..')
        if (start && end) return d >= start && d <= end
        if (start) return d >= start
        if (end) return d <= end
        return false
      })
    }
    return true
  }

  // 3b. Jika filter 'prior' / 'urgent' dipilih, cek apakah plan ID ada di set alert prioritas
  if ((filterValues.includes('prior') || filterValues.includes('urgent')) && planId && urgentPlanIds?.has(planId)) return true

  // 3c. Jika filter 'in-progress' dipilih:
  const isInProgress = status === 'in-progress'
  const hasInProgressFilter = filterValues.includes('in-progress') || filterValues.includes('inprogress')
  if (isInProgress && hasInProgressFilter) return true
  const onlyInProgress = filterValues.every((f) => f === 'in-progress' || f === 'inprogress')
  if (!isInProgress && onlyInProgress) return false
  const onlyOtherStatuses = filterValues.every((f) => f === 'done' || f === 'overdue' || f === 'prior' || f === 'urgent')
  if (isInProgress && onlyOtherStatuses && !hasInProgressFilter) return false

  // 4. Untuk plan aktif (BUKAN 'done'), evaluasi kecocokan dengan filterValues (selain 'done')
  const b = periodBucketOf(d, today, status)
  for (const f of filterValues) {
    if (f === 'done') continue // sudah dievaluasi di atas
    if (f === 'overdue' && b === 'overdue') return true
    if ((f === 'w1' || f === 'thisWeek' || f === 'beli') && (b === 'w1' || b === 'thisWeek' || b === 'beli')) return true
    if (f === 'w2' && b === 'w2') return true
    if (f === 'w3' && b === 'w3') return true
    if (f === 'w4' && b === 'w4') return true
    // M1 = Bulan ini (jumlah dari W1 sampai W4)
    if (f === 'm1' && (b === 'w1' || b === 'w2' || b === 'w3' || b === 'w4' || b === 'm1' || b === 'thisWeek' || b === 'beli')) return true
    if (f === 'm2' && b === 'm2') return true
    if (f === 'm3' && b === 'm3') return true
    if (f === 'm4' && (b === 'm3' || b === 'm4' || b === 'nextmonth')) return true
    if (f === 'nextmonth' && (b === 'nextmonth' || b === 'm2' || b === 'm3' || b === 'm4')) return true

    // Format rentang tanggal: 'range:YYYY-MM-DD..YYYY-MM-DD' atau 'YYYY-MM-DD..YYYY-MM-DD'
    if (f.includes('..') || f.startsWith('range:')) {
      const cleanRange = f.replace(/^range:/, '')
      const [start, end] = cleanRange.split('..')
      if (start && end) {
        if (d >= start && d <= end) return true
      } else if (start && d >= start) {
        return true
      } else if (end && d <= end) {
        return true
      }
    }
  }
  return false
}

export type PlanStatusKey = 'overdue' | 'planned' | 'in-progress' | 'done'
export function planStatusKey(p: ServicePlan, today: string, db?: DB): PlanStatusKey {
  if (p.status === 'done') return 'done'
  if (p.status === 'in-progress') return 'in-progress'
  if ((db ? effDate(db, p, today) : p.plannedDate) < today) return 'overdue'
  return 'planned'
}

export interface PlanWithParts {
  plan: ServicePlan
  unit?: Unit
  customer?: Customer
  customerDisplayName: string
  zone: string
  parts: { material: string; description: string; qty: number; uom?: string; id?: string; support?: string; remarks?: string }[]
  totalQty: number
  uniqueSkuCount: number
  effectiveDate: string
  cleanedModel: string
  periodBucket: Exclude<PeriodBucket, 'all'>
  statusKey: PlanStatusKey
  readinessKey: PartStatus | string
}

export function getPlansWithCalculatedParts(db: DB, today: string): PlanWithParts[] {
  // Pre-index explicit partRequirements by servicePlanId for O(1) instant lookup
  const partsByPlanId = new Map<string, PartRequirement[]>()
  for (const r of (db.partRequirements || [])) {
    const list = partsByPlanId.get(r.servicePlanId)
    if (list) {
      list.push(r)
    } else {
      partsByPlanId.set(r.servicePlanId, [r])
    }
  }

  // Lookup data Matrix Part global berdasarkan Material (PN) untuk fallback Support, Remarks & UoM
  const matrixLookupByMaterial = new Map<string, { support?: string; remarks?: string; uom?: string }>()
  for (const entry of (db.serviceMatrix || [])) {
    if (!entry?.rows) continue
    for (const row of entry.rows) {
      const key = (row.material || '').trim().toUpperCase()
      if (!key) continue
      const existing = matrixLookupByMaterial.get(key)
      if (!existing) {
        matrixLookupByMaterial.set(key, { support: row.support, remarks: row.remarks, uom: row.uom })
      } else {
        if (!existing.support && row.support) existing.support = row.support
        if (!existing.remarks && row.remarks) existing.remarks = row.remarks
        if (!existing.uom && row.uom) existing.uom = row.uom
      }
    }
  }

  return (db.servicePlans || [])
    .filter((plan) => plan && plan.status !== 'done')
    .map((plan) => {
      const unit = resolvePlanUnit(db, plan)
      const customer = resolvePlanCustomer(db, plan)
      const isRplSourcingPlan = plan.id.startsWith('plan-rpl-')
      const custDisplayName = isRplSourcingPlan
        ? (plan.customerName?.trim() || 'PART REQ')
        : (customer?.name || (unit ? customerName(db, unit.customerId) : (plan.customerName || 'Customer Umum')))
      const zone = getAreaZoneOfPlan(db, plan)
      const isRental = unit?.customerId === RENTAL_CUSTOMER_ID || customer?.id === RENTAL_CUSTOMER_ID
      const partsUnit = isRental && unit ? { ...unit, productFamily: 'Rental Fleet' } : unit

      const explicitParts = partsByPlanId.get(plan.id) || []
      const matrixParts = getMatrixPartsForPlan(db, plan, partsUnit)

      // Index matrix parts per Material: kelompokkan seluruh baris (termasuk kompartemen berbeda seperti Front Axle & Transmission)
      const matrixGroupedByMat = new Map<string, { totalQty: number; remarksList: string[]; supportList: string[]; first: typeof matrixParts[0] }>()
      for (const mp of matrixParts) {
        const key = (mp.material || '').trim().toUpperCase()
        if (!key) continue
        const existing = matrixGroupedByMat.get(key)
        if (!existing) {
          matrixGroupedByMat.set(key, {
            totalQty: Number(mp.qty) || 1,
            remarksList: mp.remarks ? [mp.remarks] : [],
            supportList: mp.support ? [mp.support] : [],
            first: mp,
          })
        } else {
          existing.totalQty += (Number(mp.qty) || 1)
          if (mp.remarks && !existing.remarksList.includes(mp.remarks)) {
            existing.remarksList.push(mp.remarks)
          }
          if (mp.support && !existing.supportList.includes(mp.support)) {
            existing.supportList.push(mp.support)
          }
        }
      }

      let resolvedParts: { material: string; description: string; qty: number; uom?: string; id?: string; support?: string; remarks?: string }[] = []

      if (explicitParts.length > 0) {
        // Gabungkan baris eksplisit jika ada part number sama dalam satu plan: akumulasikan qty dan gabungkan notes
        const mergedExplicit = new Map<string, PartRequirement & { accumulatedQty: number; combinedNotes: string[] }>()
        for (const r of explicitParts) {
          const matKey = (r.material || '').trim().toUpperCase()
          if (!matKey) continue
          const existing = mergedExplicit.get(matKey)
          const currentQty = Number(r.qty) || 1
          if (!existing) {
            mergedExplicit.set(matKey, {
              ...r,
              accumulatedQty: currentQty,
              combinedNotes: r.note ? [r.note] : [],
            })
          } else {
            existing.accumulatedQty += currentQty
            if (r.note && !existing.combinedNotes.includes(r.note)) {
              existing.combinedNotes.push(r.note)
            }
            if (!existing.support && r.support) existing.support = r.support
          }
        }

        resolvedParts = Array.from(mergedExplicit.values()).map((r) => {
          const matKey = (r.material || '').trim().toUpperCase()
          const mGroup = matrixGroupedByMat.get(matKey)
          const fallback = matrixLookupByMaterial.get(matKey)

          // Jika data di database tersimpan lebih sedikit dari master matrix (kasus kehilangan baris transmisi lama),
          // gunakan kuantitas lengkap dari master matrix.
          const effectiveQty = mGroup && mGroup.totalQty > r.accumulatedQty ? mGroup.totalQty : r.accumulatedQty
          const effectiveRemarks = mGroup && mGroup.remarksList.length > 0
            ? mGroup.remarksList.join(' + ')
            : (r.combinedNotes.length > 0 ? r.combinedNotes.join(' + ') : (fallback?.remarks || ''))
          const effectiveSupport = r.support || (mGroup && mGroup.supportList.length > 0 ? mGroup.supportList.join(' / ') : (fallback?.support || ''))

          return {
            id: r.id,
            material: r.material,
            description: r.description || mGroup?.first?.description || '',
            qty: effectiveQty,
            uom: r.uom || (mGroup?.first as any)?.uom || fallback?.uom || 'PC',
            support: effectiveSupport,
            remarks: effectiveRemarks,
          }
        })
      } else {
        resolvedParts = Array.from(matrixGroupedByMat.values()).map((group, idx) => {
          const mp = group.first
          const matKey = (mp.material || '').trim().toUpperCase()
          const fallback = matrixLookupByMaterial.get(matKey)
          return {
            id: `matrix-${plan.id}-${idx}`,
            material: mp.material,
            description: mp.description,
            qty: group.totalQty,
            uom: (mp as any).uom || fallback?.uom || 'PC',
            support: group.supportList.length > 0 ? group.supportList.join(' / ') : (fallback?.support || ''),
            remarks: group.remarksList.length > 0 ? group.remarksList.join(' + ') : (fallback?.remarks || ''),
          }
        })
      }

      const totalQty = resolvedParts.reduce((s, p) => s + p.qty, 0)
      const uniqueSkuCount = new Set(resolvedParts.map((p) => p.material)).size

      // Rental Fleet: seluruh part service & PM disediakan oleh Bina Pertiwi (tag support seragam).
      // Status kesiapan tetap default 'not-ready' — Ready hanya bila di-update manual oleh user.
      if (isRental) {
        resolvedParts = resolvedParts.map((p) => ({ ...p, support: 'Support By Bina Pertiwi' }))
      }

      const effectiveDate = effDate(db, plan, today)
      const cleanedModel = cleanModel(unit?.model || plan.unitModel || '')
      const periodBucket = periodBucketOf(effectiveDate, today, plan.status)
      const statusKey = planStatusKey(plan, today, db)
      const readinessKey = plan.partStatus || (plan.partReady === true ? 'ready' : 'not-ready')

      return {
        plan,
        unit,
        customer,
        customerDisplayName: custDisplayName,
        zone,
        parts: resolvedParts,
        totalQty,
        uniqueSkuCount,
        effectiveDate,
        cleanedModel,
        periodBucket,
        statusKey,
        readinessKey,
      }
    })
}

/**
 * Mengalokasikan ulang stok fisik gudang PPLB (db.stockPplb) ke seluruh Service Plan aktif (Planned + Overdue)
 * secara dinamis dengan prioritas utama kronologis tanggal servis terdekat (FIFO).
 *
 * Dipanggil secara otomatis ketika:
 * 1. Upload data stok SAP fisik terbaru di halaman /parts
 * 2. Input/edit Unit atau Service Plan manual baru
 * 3. Upload/import file Plan Service baru
 *
 * Mengembalikan jumlah plan yang mengalami perubahan status kesiapan part (partStatus / partReady).
 */
export function reallocatePplbStockToAllPlans(db: DB, today: string = todayISO()): number {
  const stockPplb = db.stockPplb || {}

  // 1. Inisialisasi stok virtual yang tersedia di gudang PPLB
  //    (boleh kosong: kondisi stok kosong -> seluruh plan jadi not-ready)
  //    Pool = key stok asli. PN pengganti (OLD/ITC) di deskripsi tidak menambah pool
  //    baru, hanya memetakan kebutuhan PN lama ke pool yang sama (anti double-count).
  const virtualStock = new Map<string, number>()
  for (const [mat, item] of Object.entries(stockPplb)) {
    if (item && typeof item.qty === 'number' && item.qty > 0) {
      const key = mat.trim().toUpperCase()
      virtualStock.set(key, (virtualStock.get(key) || 0) + item.qty)
    }
  }
  const stockAliasMap = buildStockAliasMap(stockPplb)

  // 2. Ambil semua plan aktif yang belum selesai (status !== 'done') beserta kebutuhan part-nya
  const allOpenPlans = getPlansWithCalculatedParts(db, today)
  if (allOpenPlans.length === 0) return 0

  // 3. Urutkan seluruh plan secara kronologis (FIFO: tanggal servis terdekat memiliki prioritas stok utama)
  const sortedPlans = [...allOpenPlans].sort((a, b) => {
    const da = a.effectiveDate || a.plan.plannedDate || ''
    const dbDate = b.effectiveDate || b.plan.plannedDate || ''
    return da.localeCompare(dbDate)
  })

  // 4. Alokasikan stok ke setiap plan secara berurutan
  const statusMapToApply: Record<string, PartStatus> = {}

  for (const item of sortedPlans) {
    const { plan, parts } = item

    // Filter part: hanya part yang bersumber dari Bina Pertiwi (bukan By Customer)
    const relevantParts = parts.filter((pt) => {
      const sup = (pt.support || '').toLowerCase()
      if (sup.includes('customer')) return false
      return true
    })

    const rawJob = (plan.job || plan.serviceType || '').trim().toUpperCase()
    const stKey = standardJobKey(rawJob)
    const isStandardPeriodicJob =
      ['FGC', 'PS1', 'PS2', 'PS3', 'PM'].includes(stKey) ||
      rawJob.startsWith('PM') ||
      rawJob.startsWith('PS') ||
      rawJob === 'FGC' ||
      rawJob.includes('PERIODIC')

    // PROTEKSI PLAN MANUAL NON-PERIODIK (BUKAN SERVIS BERKALA / PM / PS / FGC):
    // Jika plan adalah pekerjaan di luar servis berkala standar (misal: Call service, Trouble Warranty, Perbaikan)
    // dan status part diatur secara manual (misal: 'ready', 'partial', 'by-customer'),
    // maka hormati status manual dari user dan JANGAN ditimpa/diturunkan oleh kalkulasi stok gudang SAP.
    if (!isStandardPeriodicJob && plan.partStatus) {
      statusMapToApply[plan.id] = plan.partStatus
      // Jika part tersebut kebetulan ada di gudang, kurangi stok virtual agar tidak double-count ke plan lain
      for (const pt of relevantParts) {
        const matKey = poolKeyFor(stockPplb, stockAliasMap, pt.material || '')
        const needed = pt.qty || 1
        const currentAvail = virtualStock.get(matKey) || 0
        if (currentAvail >= needed) {
          virtualStock.set(matKey, currentAvail - needed)
        } else if (currentAvail > 0) {
          virtualStock.set(matKey, 0)
        }
      }
      continue
    }

    if (relevantParts.length === 0) {
      // Jika tidak butuh part sama sekali -> ready. Jika ada part tapi semua by customer -> by-customer
      const newSt: PartStatus = parts.length === 0 ? 'ready' : 'by-customer'
      statusMapToApply[plan.id] = newSt
      continue
    }

    let fulfilledCount = 0
    let hasPartialAllocation = false

    for (const pt of relevantParts) {
      const matKey = poolKeyFor(stockPplb, stockAliasMap, pt.material || '')
      const needed = pt.qty || 1

      const currentAvail = virtualStock.get(matKey) || 0
      if (currentAvail >= needed) {
        virtualStock.set(matKey, currentAvail - needed)
        fulfilledCount++
      } else if (currentAvail > 0) {
        virtualStock.set(matKey, 0)
        hasPartialAllocation = true
      }
    }

    let newStatus: PartStatus = 'not-ready'
    if (fulfilledCount === relevantParts.length) {
      newStatus = 'ready'
    } else if (fulfilledCount > 0 || hasPartialAllocation) {
      newStatus = 'partial'
    } else {
      newStatus = 'not-ready'
    }

    statusMapToApply[plan.id] = newStatus
  }

  // 5. Terapkan perubahan status ke db.servicePlans
  const now = new Date().toISOString()
  let changedCount = 0
  db.servicePlans = db.servicePlans.map((p) => {
    const targetStatus = statusMapToApply[p.id]
    if (targetStatus && (targetStatus !== p.partStatus || (targetStatus === 'ready') !== p.partReady)) {
      changedCount++
      return {
        ...p,
        partStatus: targetStatus,
        partReady: targetStatus === 'ready',
        updatedAt: now,
      }
    }
    return p
  })

  return changedCount
}

