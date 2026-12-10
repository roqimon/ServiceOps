import { todayISO } from '../dates'
import { getSapDeadline } from '../rules'
import type { DB, ServicePlan } from '../types'
import type { Tone } from '../ui/Badge'

export function getPlanOnTimeStatus(p: ServicePlan, db?: DB, todayDateStr?: string): { isOnTime: boolean; diffDays: number; label: string; tone: Tone; title: string; baselinePlanDate: string } | null {
  const today = todayDateStr || todayISO()
  const u = db && p.unitId ? db.units.find((x) => x.id === p.unitId) : undefined
  const exec = db && db.serviceExecutions ? db.serviceExecutions.find((e) => e.servicePlanId === p.id) : undefined

  // Prioritaskan deadline SLA resmi dari SAP:
  let baselinePlanDate = getSapDeadline(p, u)
  if (!baselinePlanDate) baselinePlanDate = (p.plannedDate || p.baseDate || '').slice(0, 10)

  // Kasus 1: Plan yang sudah selesai (done)
  if (p.status === 'done') {
    const actualEnd = (p.completionDate || exec?.actualEndDate || p.plannedDate || '').slice(0, 10)
    if (!actualEnd || !baselinePlanDate) return null

    const pDateObj = new Date(baselinePlanDate)
    const aDateObj = new Date(actualEnd)
    const diffMs = aDateObj.getTime() - pDateObj.getTime()
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24))

    // Toleransi 7 hari
    if (diffDays > 7) {
      return {
        isOnTime: false,
        diffDays,
        label: `Telat +${diffDays}h`,
        tone: 'red',
        title: `Plan: ${baselinePlanDate} | Selesai: ${actualEnd} (Lewat toleransi 7 hari: selisih +${diffDays} hari)`,
        baselinePlanDate
      }
    }

    return {
      isOnTime: true,
      diffDays,
      label: diffDays <= 0 ? 'Tepat Waktu' : `+${diffDays}h (Toleransi)`,
      tone: 'green',
      title: `Plan: ${baselinePlanDate} | Selesai: ${actualEnd} (Selesai tepat waktu / masih dalam toleransi 7 hari)`,
      baselinePlanDate
    }
  }

  // Kasus 2: Plan yang belum selesai (planned / in-progress)
  // Jika tanggal/bulan plan sudah lewat dari tanggal hari ini, plan otomatis Terlambat / Gagal SLA
  if (baselinePlanDate && baselinePlanDate < today) {
    const pDateObj = new Date(baselinePlanDate)
    const tDateObj = new Date(today)
    const diffMs = tDateObj.getTime() - pDateObj.getTime()
    const diffDays = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)))
    return {
      isOnTime: false,
      diffDays,
      label: `Belum Selesai (Telat +${diffDays}h)`,
      tone: 'red',
      title: `Plan: ${baselinePlanDate} | Hari Ini: ${today} (Belum selesai dikerjakan padahal jadwal sudah terlewati ${diffDays} hari)`,
      baselinePlanDate
    }
  }

  return null
}
