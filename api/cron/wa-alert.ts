import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://bfajxpjrokbrbxxsnhnf.supabase.co'

const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJmYWp4cGpyb2ticmJ4eHNuaG5mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkwOTQzNDQsImV4cCI6MjEwNDY3MDM0NH0.yzah4OTZmgeZc6ZlzP_CogIX-UieyiS0Yd1TZUZyVi0'

const DEFAULT_FONNTE_TOKEN = 'njaQKQZrMSkQ6P2YxgUN'

const BRANCH_CITY_MAP: Record<string, string> = {
  PLB: 'Palembang',
  SDP: 'Sidrap',
  BJM: 'Banjarmasin',
  BLP: 'Balikpapan',
  FRP: 'Freepass',
  JKT: 'Jakarta',
  PKB: 'Pekanbaru',
  SBY: 'Surabaya',
  SMD: 'Samarinda',
  SMG: 'Semarang',
  SPT: 'Sampit',
  TBT: 'Tebing Tinggi',
  HO: 'Kantor Pusat',
}

function getTimeGreeting(): string {
  // Waktu WIB = UTC+7
  const hour = new Date(Date.now() + 7 * 60 * 60 * 1000).getUTCHours()
  if (hour >= 5 && hour < 11) return 'Selamat pagi'
  if (hour >= 11 && hour < 15) return 'Selamat siang'
  if (hour >= 15 && hour < 18) return 'Selamat sore'
  return 'Selamat malam'
}

function fmtDMY(isoStr?: string): string {
  if (!isoStr) return '-'
  const parts = isoStr.split('-')
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`
  return isoStr
}

function diffDays(aStr: string, bStr: string): number {
  if (!aStr || !bStr) return 0
  const a = new Date(aStr).getTime()
  const b = new Date(bStr).getTime()
  return Math.round((a - b) / 86400000)
}

function detectSalutation(name: string): string {
  if (!name) return 'Bapak/Ibu'
  const lower = name.toLowerCase()
  if (lower.startsWith('pak ') || lower.startsWith('bapak ')) return ''
  if (lower.startsWith('ibu ') || lower.startsWith('bu ')) return ''
  if (lower.startsWith('mas ')) return ''
  return 'Bapak/Ibu'
}

async function sendFonnteMessage(
  token: string,
  phone: string,
  message: string,
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const clean = (phone || '').replace(/\D/g, '')
  if (!clean) return { ok: false, error: 'Nomor telepon kosong / tidak valid' }

  try {
    const params = new URLSearchParams()
    params.append('target', clean)
    params.append('message', message)
    params.append('countryCode', '62')
    params.append('delay', '2')

    const res = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: { Authorization: token },
      body: params,
    })

    const data = await res.json()
    if (data.status) {
      const msgId = Array.isArray(data.id) ? data.id[0] : data.id || String(Date.now())
      return { ok: true, messageId: String(msgId) }
    }
    return { ok: false, error: data.reason || data.message || 'Gagal dari Fonnte' }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal menghubungi Fonnte API' }
  }
}

export default async function handler(req: any, res: any) {
  const url = new URL(req.url, `https://${req.headers?.host || 'localhost'}`)
  const isForce = url.searchParams.get('force') === 'true'
  const filterBranch = url.searchParams.get('branch')?.toUpperCase()

  const now = new Date()
  const wibTime = new Date(now.getTime() + 7 * 60 * 60 * 1000)
  const todayYMD = wibTime.toISOString().slice(0, 10)
  const currentHour = String(wibTime.getUTCHours()).padStart(2, '0')
  const currentMin = String(wibTime.getUTCMinutes()).padStart(2, '0')
  const currentHM = `${currentHour}:${currentMin}`
  const salam = getTimeGreeting()

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

  try {
    let query = supabase.from('branch_databases').select('branch_code, data, updated_at')
    if (filterBranch) {
      query = query.eq('branch_code', filterBranch)
    }

    const { data: records, error } = await query
    if (error) {
      return res.status(500).json({ ok: false, error: error.message })
    }

    if (!records || records.length === 0) {
      return res.status(200).json({ ok: true, message: 'Tidak ada data cabang yang ditemukan', processed: 0 })
    }

    const results: any[] = []

    for (const record of records) {
      const branchCode = record.branch_code
      const branchCity = BRANCH_CITY_MAP[branchCode] || branchCode
      const branchName = `Cabang ${branchCity}`
      const dbData = record.data && typeof record.data === 'object' ? record.data : {}
      const cfg = dbData.waAlertConfig || dbData.waAlertSettings

      // 1. Cek apakah auto-alert diaktifkan (terkunci)
      if (!cfg || !cfg.isLocked) {
        results.push({ branch: branchCode, status: 'skipped', reason: 'Auto-alert belum dikunci/diaktifkan' })
        continue
      }

      // 2. Cek jam kirim (hanya eksekusi jika jam sekarang >= jam kirim yang diset)
      const targetSendTime = cfg.dailySendTime || '06:00'
      if (!isForce && currentHM < targetSendTime) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Belum mencapai jadwal (${currentHM} WIB < ${targetSendTime} WIB)`,
        })
        continue
      }

      // 3. Cek apakah sudah terkirim untuk jadwal jam ini hari ini (Idempotensi)
      const scheduleKey = `${todayYMD}_${targetSendTime}`
      if (!isForce && (cfg.lastDispatchedSchedule === scheduleKey || cfg.lastDispatchedDate === scheduleKey)) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Sudah terkirim untuk jadwal ${targetSendTime} WIB hari ini (${todayYMD}) pada ${cfg.lastDispatchedAt || '-'}`,
        })
        continue
      }

      // 4. Bangun Antrean Alert dari data cabang
      const plans = Array.isArray(dbData.servicePlans) ? dbData.servicePlans : []
      const units = Array.isArray(dbData.units) ? dbData.units : []
      const customers = Array.isArray(dbData.customers) ? dbData.customers : []
      const momActions = Array.isArray(dbData.momActions) ? dbData.momActions : []
      const moms = Array.isArray(dbData.moms) ? dbData.moms : []
      const mechanics = Array.isArray(dbData.mechanics) ? dbData.mechanics : []

      const selectedCats: string[] = Array.isArray(cfg.selectedCategories) && cfg.selectedCategories.length > 0
        ? cfg.selectedCategories
        : ['overdue', 'h7', 'h30', 'warranty30', 'mom']

      const mode: 'test' | 'trial' | 'active' = cfg.alertMode || 'test'
      const targetRouting: 'test' | 'real' = cfg.targetRouting || 'test'
      const redirectPhone = cfg.testPhone || '082189682825'
      const redirectName = cfg.testName || 'Rohim'
      const fonnteToken = cfg.fonnteToken || DEFAULT_FONNTE_TOKEN

      const grouped: Record<string, any[]> = {
        overdue: [],
        h7: [],
        h30: [],
        warranty30: [],
        mom: [],
      }

      // A. Kumpulkan Service Plans
      for (const p of plans) {
        if (p.status === 'done') continue
        const eff = p.plannedDate || p.effectiveDate || ''
        if (!eff) continue

        const diff = diffDays(eff, todayYMD)
        let catKey: string | null = null
        if (eff < todayYMD) catKey = 'overdue'
        else if (diff <= 7) catKey = 'h7'
        else if (diff <= 30) catKey = 'h30'

        if (!catKey || !selectedCats.includes(catKey)) continue

        const unit = units.find((u: any) => u.id === p.unitId)
        const cust = customers.find((c: any) => c.id === (unit?.customerId || p.customerId))
        const customerName = cust?.name || p.customerName || 'Customer'
        const realPhone = cust?.phone || cust?.picPhone || cust?.contactPhone || ''
        const rawContact = (cust?.contact || '').trim()
        const salutation = detectSalutation(rawContact)
        const pic = rawContact ? (salutation ? `${salutation} ${rawContact}` : rawContact) : 'Bapak/Ibu'
        const model = unit?.model || p.unitModel || 'Unit'
        const sn = unit?.serial || p.serial || '-'
        const job = p.job || p.serviceType || 'Servis Berkala'
        const tanggal = fmtDMY(eff)
        const lokasi = cust?.location || unit?.location || branchCity
        const hm = p.hmInterval ? `${p.hmInterval} HM` : (unit?.hm ? `${unit.hm} HM` : '250 HM')

        let msg = ''
        if (catKey === 'overdue') {
          const sisaHari = Math.abs(diff) > 0 ? `Lewat ${Math.abs(diff)} hari` : 'Hari ini'
          msg = `*PEMBERITAHUAN JATUH TEMPO SERVIS (OVERDUE)*\n\n${salam} ${pic},\n\nKami menginformasikan bahwa jadwal servis berkala unit Anda telah melewati tanggal jatuh tempo:\n\n• Unit: *${model}* (S/N: ${sn})\n• Pekerjaan: ${job} (${hm})\n• Tanggal Rencana: ${tanggal} (*${sisaHari}*)\n• Lokasi Unit: ${lokasi}\n\nMohon konfirmasi kesiapan unit agar tim teknisi kami dapat segera menjadwalkan kunjungan kerja.\n\nTerima kasih atas kerja samanya.\n*PT Bina Pertiwi - ${branchName}*`
        } else if (catKey === 'h7') {
          const sisaHari = diff === 0 ? 'Hari ini' : `H-${diff} hari lagi`
          msg = `*PENGINGAT SERVIS BERKALA (H-7)*\n\n${salam} ${pic},\n\nJadwal servis berkala unit Anda akan jatuh tempo dalam waktu dekat:\n\n• Unit: *${model}* (S/N: ${sn})\n• Pekerjaan: ${job} (${hm})\n• Perkiraan Tanggal: ${tanggal} (*${sisaHari}*)\n• Lokasi Unit: ${lokasi}\n\nKami sarankan untuk mempersiapkan unit agar operasional tidak terganggu saat pelaksanaan servis.\n\nSalam hangat,\n*PT Bina Pertiwi - ${branchName}*`
        } else {
          msg = `*PERENCANAAN SERVIS BULANAN (H-30)*\n\n${salam} ${pic},\n\nBerdasarkan monitoring jam kerja (HM) operasional, unit berikut dijadwalkan servis berkala dalam 30 hari ke depan:\n\n• Unit: *${model}* (S/N: ${sn})\n• Pekerjaan: ${job} (${hm})\n• Estimasi Tanggal: ${tanggal}\n• Lokasi: ${lokasi}\n\nTim kami saat ini sedang menyiapkan alokasi suku cadang resmi dan jadwal teknisi untuk unit Anda.\n\n*PT Bina Pertiwi - ${branchName}*`
        }

        const isRedirect = targetRouting === 'test'
        const finalPhone = isRedirect ? redirectPhone : realPhone
        const finalName = isRedirect ? `${redirectName} (Test Mode)` : pic
        const finalMsg = msg

        grouped[catKey].push({
          id: `plan_${p.id}_${catKey}`,
          category: catKey,
          phone: finalPhone,
          name: finalName,
          title: `Servis ${catKey.toUpperCase()} (${model} ${sn})`,
          text: finalMsg,
        })
      }

      // B. Kumpulkan Garansi H-30
      if (selectedCats.includes('warranty30')) {
        for (const u of units) {
          const wEnd = u.warrantyEnd || u.warrantyEndDate || ''
          if (!wEnd) continue
          const diff = diffDays(wEnd, todayYMD)
          if (diff < 0 || diff > 30) continue

          const cust = customers.find((c: any) => c.id === u.customerId)
          const customerName = cust?.name || 'Customer'
          const realPhone = cust?.phone || cust?.picPhone || ''
          const rawContact = (cust?.contact || '').trim()
          const salutation = detectSalutation(rawContact)
          const pic = rawContact ? (salutation ? `${salutation} ${rawContact}` : rawContact) : 'Bapak/Ibu'
          const model = u.model || 'Unit'
          const sn = u.serial || '-'
          const garansi = fmtDMY(wEnd)

          const msg = `*PEMBERITAHUAN MASA GARANSI UNIT (H-30)*\n\n${salam} ${pic},\n\nMasa garansi resmi untuk unit berikut akan segera berakhir:\n\n• Model Unit: *${model}*\n• Serial Number: *${sn}*\n• Batas Akhir Garansi: *${garansi}* (kurang dari ${diff} hari lagi)\n\nSegera hubungi tim kami apabila unit memerlukan inspeksi garansi akhir sebelum masa berlaku berakhir.\n\n*PT Bina Pertiwi - ${branchName}*`

          const isRedirect = targetRouting === 'test'
          const finalPhone = isRedirect ? redirectPhone : realPhone
          const finalName = isRedirect ? `${redirectName} (Test Mode)` : pic
          const finalMsg = msg

          grouped.warranty30.push({
            id: `warranty_${u.id}`,
            category: 'warranty30',
            phone: finalPhone,
            name: finalName,
            title: `Garansi H-30 (${model} ${sn})`,
            text: finalMsg,
          })
        }
      }

      // C. Kumpulkan Follow-up MOM
      if (selectedCats.includes('mom')) {
        const openMoms = momActions.filter((a: any) => !a.hidden && a.status === 'open')
        for (const act of openMoms) {
          const picName = Array.isArray(act.pic) && act.pic[0] ? act.pic[0] : 'PIC'
          const matchedMech = mechanics.find(
            (m: any) => m.name && m.name.toLowerCase().trim() === picName.toLowerCase().trim(),
          ) || mechanics.find((m: any) => m.name && m.name.toLowerCase().includes(picName.toLowerCase()))

          const realName = matchedMech ? matchedMech.name : picName
          const realPhone = matchedMech?.phone || ''
          const mom = moms.find((m: any) => m.id === act.momId)
          const tugas = act.description || 'Task Follow-up MOM'
          const tanggal = fmtDMY(act.dueDate)
          const rapat = mom?.title || 'Review Rapat Operasional'

          const msg = `*TINDAK LANJUT ACTION ITEM MOM*\n\n${salam} Mas/Mba *${realName}*,\n\nMengingatkan follow-up action item rapat:\n\n• Tugas: *${tugas}*\n• Rapat Terkait: ${rapat}\n• Target Selesai: *${tanggal}*\n\nMohon update progres pengerjaan di sistem ServiceOps. Terima kasih!\n\n*Service Operations - ${branchName}*`

          const isRedirect = targetRouting === 'test'
          const finalPhone = isRedirect ? redirectPhone : realPhone
          const finalName = isRedirect ? `${redirectName} (Test Mode)` : realName
          const finalMsg = msg

          grouped.mom.push({
            id: `mom_${act.id}`,
            category: 'mom',
            phone: finalPhone,
            name: finalName,
            title: `Follow-up MOM (${tugas.slice(0, 30)})`,
            text: finalMsg,
          })
        }
      }

      // D. Buat antrean berdasarkan kategori yang dipilih dan batas pesan per hari
      const categoryLimits = cfg.categoryLimits || {}
      const waSentMap = cfg.waSentMap || {}
      const queue: any[] = []
      for (const catKey of selectedCats) {
        const items = grouped[catKey] || []
        if (items.length === 0) continue

        let candidateItems = items
        if (targetRouting === 'real') {
          // Hanya ambil item yang belum pernah dikirim
          candidateItems = items.filter((it) => !waSentMap[it.id]?.sent)
          // Prioritaskan yang memiliki nomor telepon valid
          candidateItems.sort((a, b) => {
            const aHasPhone = Boolean(a.phone && a.phone.replace(/\D/g, '').length >= 8)
            const bHasPhone = Boolean(b.phone && b.phone.replace(/\D/g, '').length >= 8)
            if (aHasPhone === bHasPhone) return 0
            return aHasPhone ? -1 : 1
          })
        }

        let limit = candidateItems.length
        if (categoryLimits && typeof categoryLimits[catKey] === 'number' && categoryLimits[catKey] > 0) {
          limit = categoryLimits[catKey]
        }

        queue.push(...candidateItems.slice(0, limit))
      }

      if (queue.length === 0) {
        results.push({
          branch: branchCode,
          status: 'completed_empty',
          message: 'Tidak ada antrean alert yang jatuh tempo hari ini',
          sentCount: 0,
        })
        continue
      }

      // E. Eksekusi Pengiriman ke Fonnte
      const logs: any[] = []
      let sentCount = 0
      let failCount = 0

      for (let i = 0; i < queue.length; i++) {
        const item = queue[i]
        const sendRes = await sendFonnteMessage(fonnteToken, item.phone, item.text)

        const logEntry = {
          id: item.id,
          time: new Date().toISOString(),
          recipient: `${item.name} (${item.phone})`,
          title: item.title,
          ok: sendRes.ok,
          error: sendRes.error,
        }
        logs.push(logEntry)

        if (sendRes.ok) {
          sentCount++
          if (targetRouting === 'real') {
            waSentMap[item.id] = { sent: true, sentAt: new Date().toISOString() }
          }
        } else {
          failCount++
        }

        // Delay kecil antar request (1.2 detik) jika masih ada item berikutnya
        if (i < queue.length - 1) {
          await new Promise((r) => setTimeout(r, 1200))
        }
      }

      // F. Simpan Rekam Jejak ke Supabase (Idempotency Lock)
      const updatedConfig = {
        ...cfg,
        lastDispatchedDate: todayYMD,
        lastDispatchedSchedule: scheduleKey,
        lastDispatchedAt: new Date().toISOString(),
        lastDispatchedLog: logs,
        waSentMap,
        updatedAt: new Date().toISOString(),
      }

      dbData.waAlertConfig = updatedConfig
      dbData.waAlertSettings = updatedConfig

      const nowIso = new Date().toISOString()
      await supabase
        .from('branch_databases')
        .upsert({
          branch_code: branchCode,
          data: dbData,
          last_sync: nowIso,
          updated_at: nowIso,
        }, { onConflict: 'branch_code' })

      results.push({
        branch: branchCode,
        status: 'dispatched',
        mode,
        targetRouting,
        queueTotal: queue.length,
        sentCount,
        failCount,
        logs,
      })
    }

    return res.status(200).json({
      ok: true,
      timestamp: new Date().toISOString(),
      currentWibTime: `${todayYMD} ${currentHM} WIB`,
      branchesProcessed: results.length,
      results,
    })
  } catch (err: any) {
    console.error('[WA-ALERT-CRON] Error:', err)
    return res.status(500).json({ ok: false, error: err?.message || 'Internal error' })
  }
}
