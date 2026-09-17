import { createClient } from '@supabase/supabase-js'

export const maxDuration = 60

const FEMALE_NAMES = new Set([
  'maya', 'ratna', 'sari', 'dewi', 'putri', 'ayu', 'dian', 'siti', 'nur', 'rini', 'rina',
  'wati', 'fitri', 'ani', 'indah', 'lestari', 'novi', 'novita', 'linda', 'mega', 'wulandari',
  'rahayu', 'agustina', 'nurul', 'yuni', 'yunita', 'tia', 'lia', 'nia', 'widya', 'retno',
  'astuti', 'rahma', 'susanti', 'dina', 'mutia', 'hana', 'clara', 'nadia', 'amalia',
  'intan', 'desi', 'desy', 'shinta', 'sinta', 'nita', 'tika', 'vera', 'anggun', 'silvia',
  'rachel', 'maria', 'anisa', 'annisa', 'safitri', 'nurhayati', 'kartika', 'utami',
  'kusuma', 'fatimah', 'aisyah', 'zahrana', 'zahra', 'tiara', 'mira', 'nadira', 'marina',
  'selvi', 'sheila', 'sherly', 'tari', 'cahya', 'yulia', 'yuliana', 'fani', 'fanny',
  'marlina', 'triana', 'suci', 'dwi', 'pratiwi', 'anggraini', 'kusumawati', 'handayani'
])

const MALE_NAMES = new Set([
  'hendra', 'dedi', 'andi', 'yanto', 'budi', 'agus', 'anton', 'joko', 'bambang', 'rohim',
  'wira', 'dimas', 'ahmad', 'achmad', 'suratman', 'reza', 'richard', 'sugiono', 'wahidin',
  'ari', 'aris', 'alam', 'andre', 'andri', 'anggi', 'ikhsan', 'malik', 'putra', 'doni',
  'eko', 'fajar', 'gilang', 'hadi', 'indra', 'irwan', 'johan', 'kurniawan', 'lukman',
  'mulyadi', 'nugroho', 'pratama', 'rizki', 'rizky', 'saputra', 'taufik', 'wahyu',
  'yudi', 'zainal', 'adi', 'aditya', 'arif', 'arifin', 'bagus', 'bayu', 'dani',
  'deni', 'deny', 'ferry', 'feri', 'firman', 'gunawan', 'hari', 'haryanto', 'hasan',
  'herman', 'irfan', 'iwan', 'rudy', 'rudi', 'sigit', 'triyono', 'widodo', 'yoga',
  'yusuf', 'zulkifli', 'fadli', 'ridwan', 'suhendra', 'supri', 'supriyadi', 'hidayat',
  'muhammad', 'mohamad', 'muh', 'syamsul', 'umar', 'ali', 'chairul', 'faisal', 'heru'
])

function detectSalutationTitle(name: string): 'Pak' | 'Ibu' | 'Bapak/Ibu' {
  const clean = name.trim().toLowerCase()
  if (!clean) return 'Bapak/Ibu'
  const words = clean.split(/[\s._-]+/).filter(Boolean)
  const first = words[0] || ''
  if (FEMALE_NAMES.has(first)) return 'Ibu'
  if (MALE_NAMES.has(first)) return 'Pak'
  for (const w of words) {
    if (FEMALE_NAMES.has(w)) return 'Ibu'
    if (w.endsWith('wati') || w.endsWith('nita') || w.endsWith('tuti') || w.endsWith('astuti') || w.endsWith('dini')) return 'Ibu'
  }
  for (const w of words) {
    if (MALE_NAMES.has(w)) return 'Pak'
    if (w.endsWith('yanto') || w.endsWith('yono') || w.endsWith('putro') || w.endsWith('saputra')) return 'Pak'
  }
  return 'Bapak/Ibu'
}

function getSalutationTitleFromPic(pic?: string): 'Bapak' | 'Ibu' | 'Bapak/Ibu' {
  if (!pic) return 'Bapak/Ibu'
  const clean = pic.trim()
  if (!clean || clean === '—' || clean === '-') return 'Bapak/Ibu'
  if (/bapak\s*[\/\\]\s*ibu/i.test(clean) || /customer|pelanggan/i.test(clean)) return 'Bapak/Ibu'
  if (/\b(Pak|Bapak|Bpk\.?|Mas)\b/i.test(clean)) return 'Bapak'
  if (/\b(Ibu|Bu\.?|Mbak)\b/i.test(clean)) return 'Ibu'
  const detected = detectSalutationTitle(clean)
  if (detected === 'Pak') return 'Bapak'
  if (detected === 'Ibu') return 'Ibu'
  return 'Bapak/Ibu'
}

interface WATokenData {
  salam?: string
  pic?: string
  panggilan?: string
  customer?: string
  model?: string
  sn?: string
  job?: string
  tanggal?: string
  sisaHari?: string
  lokasi?: string
  hm?: string
  teknisi?: string
  part?: string
  cabang?: string
  garansi?: string
  tugas?: string
  catatan?: string
  rapat?: string
}

function applyWATokens(template: string, data: WATokenData): string {
  if (!template) return ''
  const honorific = data.panggilan || getSalutationTitleFromPic(data.pic)
  const replacers: [RegExp, string][] = [
    [/#Salam|\{salam\}|\{\{salam\}\}/gi, data.salam || 'Selamat siang'],
    [/#PIC|\{pic\}|\{\{pic\}\}/gi, data.pic || 'Bapak/Ibu'],
    [/#Panggilan|\{panggilan\}|\{\{panggilan\}\}/gi, honorific],
    [/#Customer|\{customer\}|\{\{customer\}\}/gi, data.customer || 'Customer'],
    [/#Model|\{model\}|\{\{model\}\}/gi, data.model || 'Unit'],
    [/#SN|\{sn\}|\{\{sn\}\}/gi, data.sn || '-'],
    [/#Job|\{job\}|\{\{job\}\}/gi, data.job || 'Servis Berkala'],
    [/#Tanggal|\{tanggal\}|\{\{tanggal\}\}/gi, data.tanggal || '-'],
    [/#SisaHari|\{sisahari\}|\{\{sisahari\}\}/gi, data.sisaHari || ''],
    [/#Lokasi|\{lokasi\}|\{\{lokasi\}\}/gi, data.lokasi || 'Site Operasional'],
    [/#HM|\{hm\}|\{\{hm\}\}/gi, data.hm || '250 HM'],
    [/#Teknisi|\{teknisi\}|#Mekanik|\{mekanik\}/gi, data.teknisi || 'Mekanik'],
    [/#Part|\{part\}|\{\{part\}\}/gi, data.part || 'Paket filter & oli standar'],
    [/#Cabang|\{cabang\}|\{\{cabang\}\}/gi, data.cabang || 'Bina Pertiwi'],
    [/#Garansi|\{garansi\}|\{\{garansi\}\}/gi, data.garansi || '-'],
    [/#Tugas|\{tugas\}|\{\{tugas\}\}/gi, data.tugas || 'Action Item Rapat'],
    [/#Catatan|\{catatan\}|\{\{catatan\}\}/gi, data.catatan || 'Sedang dalam koordinasi'],
    [/#Rapat|\{rapat\}|\{\{rapat\}\}/gi, data.rapat || 'Koordinasi Operasional'],
  ]
  let result = template
  for (const [pattern, value] of replacers) {
    result = result.replace(pattern, value)
  }
  result = result.replace(/\n{3,}/g, '\n\n').trim()
  result = result.replace(/\(\s*\)/g, '').replace(/[ \t]{2,}/g, ' ')
  if (data.customer) {
    const custClean = data.customer.trim()
    if (custClean) {
      const esc = custClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      result = result.replace(new RegExp(`\\(${esc}\\)\\s*\\(${esc}\\)`, 'gi'), `(${custClean})`)
    }
  }
  return result
}

const DEFAULT_SUPABASE_URL = 'https://bfajxpjrokbrbxxsnhnf.supabase.co'
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJmYWp4cGpyb2ticmJ4eHNuaG5mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkwOTQzNDQsImV4cCI6MjEwNDY3MDM0NH0.yzah4OTZmgeZc6ZlzP_CogIX-UieyiS0Yd1TZUZyVi0'

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  DEFAULT_SUPABASE_URL

const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  DEFAULT_SUPABASE_ANON_KEY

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

/**
 * Ambil template kustom cabang (data.waTemplates) bila ada.
 * Kunci kategori mengikuti UI Custom Pesan WA; jatuh ke pesan tetap bila kosong.
 */
function pickTemplate(
  tpl: Record<string, string> | undefined,
  key: 'overdue' | 'h7' | 'h30' | 'warranty30' | 'mom',
  fallback: string,
): string {
  if (!tpl) return fallback
  const mapped: Record<string, string | undefined> = {
    overdue: tpl.serviceOverdue,
    h7: tpl.serviceUpcoming,
    h30: tpl.serviceUpcoming30d,
    warranty30: tpl.warrantyReminder,
    mom: tpl.momFollowup,
  }
  const custom = mapped[key]
  return typeof custom === 'string' && custom.trim() ? custom : fallback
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

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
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
      const waTpl = dbData.waTemplates && typeof dbData.waTemplates === 'object' ? dbData.waTemplates : undefined

      // 1. Cek apakah auto-alert diaktifkan (terkunci)
      if (!cfg || (!cfg.isLocked && !isForce)) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: 'Auto-alert belum dikunci/diaktifkan (silakan klik tombol 🔒 Kunci & Simpan Settingan)',
        })
        continue
      }

      // 2. Cek frekuensi hari pengiriman (Hari Kerja Senin–Jumat vs Setiap Hari)
      const scheduleDays: 'daily' | 'workdays' = cfg.scheduleDays || 'workdays'
      const wibDay = wibTime.getUTCDay() // 0 = Minggu, 6 = Sabtu (wibTime = UTC+7)
      if (!isForce && scheduleDays === 'workdays' && (wibDay === 0 || wibDay === 6)) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Hari libur akhir pekan (${wibDay === 0 ? 'Minggu' : 'Sabtu'}) - Frekuensi diatur Hari Kerja Saja (Senin-Jumat)`,
        })
        continue
      }

      // 3. Cek jam kirim dan Jendela Toleransi Waktu (Maksimal 15 menit dari jam jadwal)
      const targetSendTime = cfg.dailySendTime || '06:00'
      const [targetH, targetM] = targetSendTime.split(':').map(Number)
      const targetTotalMinutes = (isNaN(targetH) ? 6 : targetH) * 60 + (isNaN(targetM) ? 0 : targetM)
      const currentTotalMinutes = wibTime.getUTCHours() * 60 + wibTime.getUTCMinutes()
      const diffMinutes = currentTotalMinutes - targetTotalMinutes

      if (!isForce && diffMinutes < 0) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Belum mencapai jadwal (${currentHM} WIB < ${targetSendTime} WIB)`,
        })
        continue
      }

      // Jika sudah lewat lebih dari 30 menit dari jam jadwal (misal server cron sempat delay):
      if (!isForce && diffMinutes > 30) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Jadwal ${targetSendTime} WIB sudah terlewat (${diffMinutes} menit lalu > batas 30 menit). Pengiriman otomatis dibatalkan demi keamanan.`,
        })
        continue
      }

      // 4. Cek apakah sudah terkirim untuk jadwal jam ini hari ini (Idempotensi)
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
        const eff = p.plannedDate || p.effectiveDate || p.baseDate || ''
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
          const tpl_overdue = pickTemplate(waTpl, 'overdue', '')
          if (tpl_overdue) {
            msg = applyWATokens(tpl_overdue, { salam, pic, customer: customerName, model, sn, job, tanggal, sisaHari, lokasi, hm, cabang: branchName })
          } else {
            msg = `${salam} ${pic} (${customerName})\n\nSaya Planner dari PT Bina Pertiwi (${branchName}).\nIzin konfirmasi dan koordinasi terkait servis berkala unit yang telah melewati jadwal:\n\n• Unit: ${model} (SN: ${sn})\n• Pekerjaan: Servis Berkala (${job})\n• Tanggal Jadwal: ${tanggal} (${sisaHari})\n• Lokasi Site: ${lokasi}\n• Status: Melewati jadwal servis rutin\n\nKira-kira kapan unit standby dan ada waktu luang agar bisa kami jadwalkan kunjungan teknisi untuk pengerjaannya?\n\nTerima kasih banyak atas perhatian dan kerja samanya.`
          }
        } else if (catKey === 'h7') {
          const sisaHari = diff === 0 ? 'Hari ini' : `H-${diff} hari lagi`
          const tpl_h7 = pickTemplate(waTpl, 'h7', '')
          if (tpl_h7) {
            msg = applyWATokens(tpl_h7, { salam, pic, customer: customerName, model, sn, job, tanggal, sisaHari, lokasi, hm, cabang: branchName })
          } else {
            msg = `${salam} ${pic} (${customerName})\n\nSaya Planner dari PT Bina Pertiwi (${branchName}).\nIzin mengingatkan, unit berikut sudah mendekati jadwal servis berkala:\n\n• Unit: ${model} (SN: ${sn})\n• Pekerjaan: Servis Berkala (${job})\n• Rencana: ${tanggal} (${sisaHari})\n• Lokasi Site: ${lokasi}\n• Target HM: ${hm}\n\nKira-kira kapan unit standby atau ada waktu luang agar bisa kami jadwalkan kunjungan teknisi untuk pengerjaannya?\n\nMohon infonya ya Bapak/Ibu, terima kasih banyak atas kerja samanya.`
          }
        } else {
          const sisaHari = `H-${diff} hari lagi`
          const part = p.partSummary || p.part || 'Paket filter & oli standar'
          const tpl_h30 = pickTemplate(waTpl, 'h30', '')
          if (tpl_h30) {
            msg = applyWATokens(tpl_h30, { salam, pic, customer: customerName, model, sn, job, tanggal, sisaHari, lokasi, hm, part, cabang: branchName })
          } else {
            msg = `${salam} ${pic} (${customerName})\n\nSaya Planner dari PT Bina Pertiwi (${branchName}).\nIzin menginformasikan, bulan depan unit berikut dijadwalkan masuk servis berkala:\n\n• Unit: ${model} (SN: ${sn})\n• Pekerjaan: Servis Berkala (${job})\n• Rencana: ${tanggal}\n• Lokasi Site: ${lokasi}\n\nSebagai informasi, selama masa garansi unit wajib menggunakan oli/Part resmi (Kubota Genuine Part) agar perlindungan garansi tetap berlaku penuh dan tidak gugur.\n\nKira-kira di tanggal berapa unit standby agar alokasi part dan teknisi kami siapkan?\n\nTerima kasih atas kerja samanya.`
          }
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
          const lokasi = cust?.location || u?.location || branchCity

          let msg = ''
          const tpl_warranty30 = pickTemplate(waTpl, 'warranty30', '')
          if (tpl_warranty30) {
            msg = applyWATokens(tpl_warranty30, { salam, pic, customer: customerName, model, sn, lokasi, garansi, cabang: branchName })
          } else {
            msg = `${salam} ${pic} (${customerName})\n\nSaya Planner dari PT Bina Pertiwi (${branchName}).\nIzin menginformasikan terkait masa garansi resmi unit Anda:\n\n• Unit: ${model} (SN: ${sn})\n• Lokasi Site: ${lokasi}\n• Batas Akhir Garansi: ${garansi} (kurang dari ${diff} hari lagi)\n\nMengingat masa garansi unit sudah mendekati batas akhir, pastikan seluruh hak servis gratis dan inspeksi berkala telah dimanfaatkan sebelum masa garansi berakhir agar garansi prinsipal tetap tercover sepenuhnya.\n\nKira-kira kapan unit standby agar teknisi kami dapat dijadwalkan untuk kunjungan servis?\n\nTerima kasih atas kepercayaan Bapak kepada PT Bina Pertiwi.`
          }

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

          let msg = ''
          const tpl_mom = pickTemplate(waTpl, 'mom', '')
          if (tpl_mom) {
            msg = applyWATokens(tpl_mom, { salam, pic: realName, tugas, rapat, tanggal, cabang: branchName })
          } else {
            msg = `${salam} ${realName},\n\nSaya Planner dari PT Bina Pertiwi (${branchName}).\nMengingatkan follow-up action item rapat:\n\n• Tugas: ${tugas}\n• Rapat Terkait: ${rapat}\n• Target Selesai: ${tanggal}\n\nMohon update progres pengerjaan di sistem ServiceOps. Terima kasih!\n\nPT Bina Pertiwi - ${branchName}`
          }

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
          // Hanya ambil item yang belum pernah dikirim jika onlyPendingAlerts aktif (default true)
          const onlyPending = cfg.onlyPendingAlerts !== false
          if (onlyPending) {
            candidateItems = items.filter((it) => !waSentMap[it.id]?.sent)
          }
          // Prioritaskan dan saring hanya yang memiliki nomor telepon valid (minimal 8 digit angka)
          candidateItems = candidateItems.filter((it) => {
            const clean = (it.phone || '').replace(/\D/g, '')
            return clean.length >= 8
          })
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

      // Jeda antar pesan sesuai konfigurasi di UI Settings (default 5 detik, batas maksimal 20s agar aman dari timeout)
      const configuredDelay = typeof cfg.dispatchDelaySecs === 'number' ? cfg.dispatchDelaySecs : 5
      const delayMs = Math.min(Math.max(0, configuredDelay), 20) * 1000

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

        // Delay antar request sesuai konfigurasi di UI Settings jika masih ada item berikutnya
        if (i < queue.length - 1 && delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs))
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
