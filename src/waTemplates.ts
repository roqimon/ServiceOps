/**
 * Modul Pengelolaan Custom Template Pesan WhatsApp
 * Mendukung kustomisasi template pesan pengingat servis, overdue, penugasan mekanik, dan garansi
 * dengan sistem token placeholder #KODE (contoh: #PIC, #Customer, #Model, #SN, #Job, dll.)
 */

export interface WATokenDefinition {
  code: string
  label: string
  example: string
  description: string
  category: 'kontak' | 'unit' | 'jadwal' | 'teknis' | 'mom'
}

export const WA_TOKENS: WATokenDefinition[] = [
  {
    code: '#Salam',
    label: 'Salam Waktu Otomatis',
    example: 'Selamat pagi / siang / sore / malam',
    description: 'Menyesuaikan salam secara otomatis sesuai jam saat pesan dibuat/dikirim.',
    category: 'kontak',
  },
  {
    code: '#PIC',
    label: 'Nama Kontak PIC',
    example: 'Pak Hendra, Ibu Maya, Mas Rohim',
    description: 'Nama PIC customer atau PIC karyawan dengan panggilan sopan otomatis.',
    category: 'kontak',
  },
  {
    code: '#Customer',
    label: 'Nama Perusahaan Customer',
    example: 'PT BUMA, PT SWP, PT AMM',
    description: 'Nama lengkap instansi atau badan usaha customer.',
    category: 'kontak',
  },
  {
    code: '#Model',
    label: 'Model Unit',
    example: 'M8540, L4018, U50',
    description: 'Model unit traktor atau alat berat.',
    category: 'unit',
  },
  {
    code: '#SN',
    label: 'Nomor Seri Unit (Serial Number)',
    example: '52410, 10243',
    description: 'Nomor seri identifikasi unit resmi.',
    category: 'unit',
  },
  {
    code: '#Job',
    label: 'Jenis Pekerjaan Servis',
    example: 'PS1, PS2, PS3, FGC',
    description: 'Kode atau nama pekerjaan servis berkala.',
    category: 'jadwal',
  },
  {
    code: '#Tanggal',
    label: 'Tanggal Rencana Servis / Due Date',
    example: '15/09/2026',
    description: 'Tanggal servis direncanakan atau target due date tugas dalam format dd/mm/yyyy.',
    category: 'jadwal',
  },
  {
    code: '#SisaHari',
    label: 'Status / Selisih Hari',
    example: 'H-3 hari lagi, Hari ini, Lewat 5 hari',
    description: 'Keterangan sisa hari menuju jatuh tempo atau jumlah hari terlambat.',
    category: 'jadwal',
  },
  {
    code: '#Lokasi',
    label: 'Lokasi Site Operasional',
    example: 'Lahat Site A, Sungai Lilin, Muara Enim',
    description: 'Lokasi tambang/perkebunan atau kota operasional unit.',
    category: 'unit',
  },
  {
    code: '#HM',
    label: 'Target Jam Operasi (Hour Meter)',
    example: '250 HM, 500 HM, 1000 HM',
    description: 'Target hour meter servis unit.',
    category: 'teknis',
  },
  {
    code: '#Teknisi',
    label: 'Nama Mekanik (Teknisi)',
    example: 'Wira, Rohim, Reza',
    description: 'Nama personil mekanik yang ditugaskan untuk pengerjaan servis (Hanya bagian Mekanik, bukan struktural/BOH).',
    category: 'teknis',
  },
  {
    code: '#Part',
    label: 'Daftar Kebutuhan Spare Part',
    example: 'Engine Oil (20L), Filter Oli (1x)',
    description: 'Ringkasan kebutuhan suku cadang untuk paket servis.',
    category: 'teknis',
  },
  {
    code: '#Cabang',
    label: 'Nama Cabang Operasional',
    example: 'Cabang Palembang, Cabang Jakarta',
    description: 'Cabang PT Bina Pertiwi yang melayani.',
    category: 'kontak',
  },
  {
    code: '#Garansi',
    label: 'Batas Akhir Masa Garansi',
    example: '20/12/2026',
    description: 'Tanggal kedaluwarsa masa garansi unit.',
    category: 'jadwal',
  },
  {
    code: '#Tugas',
    label: 'Deskripsi Tugas / Action Item MOM',
    example: 'Follow up penawaran oli 200L & filter kit',
    description: 'Uraian tugas atau tindak lanjut dari notulen rapat (MOM).',
    category: 'mom',
  },
  {
    code: '#Catatan',
    label: 'Catatan / Progres Terkini MOM',
    example: 'Customer minta diskon 5%, menunggu persetujuan BM',
    description: 'Catatan progres atau pengingat alert untuk MOM action item.',
    category: 'mom',
  },
  {
    code: '#Rapat',
    label: 'Judul / Topik Rapat MOM',
    example: 'Weekly Review Cabang Palembang',
    description: 'Judul pertemuan rapat asal action item dibuat.',
    category: 'mom',
  },
]

export interface WATemplatesStore {
  serviceOverdue: string       // Alert 1: Service Overdue (Terlambat)
  serviceUpcoming: string      // Alert 2: Service H-7 (Mendekati Waktu Servis)
  serviceUpcoming30d: string   // Alert 3: Service H-30 (Bulan Depan & Penawaran Oli)
  warrantyReminder: string     // Alert 4: End Warranty H-30 (Garansi Berakhir)
  momFollowup: string          // Alert 5: Follow-up MOM Action Items
  mechanicDispatch: string     // Penugasan Teknisi Lapangan
}

export const DEFAULT_WA_TEMPLATES: WATemplatesStore = {
  serviceOverdue:
`#Salam #PIC (#Customer)

Saya Planner dari PT Bina Pertiwi (#Cabang).
Izin konfirmasi dan koordinasi terkait servis berkala unit yang telah melewati jadwal:

• Unit: #Model (SN: #SN)
• Pekerjaan: Servis Berkala (#Job)
• Tanggal Jadwal: #Tanggal (#SisaHari)
• Lokasi Site: #Lokasi
• Status: Melewati jadwal servis rutin

Kira-kira kapan unit standby dan ada waktu luang agar bisa kami jadwalkan kunjungan teknisi untuk pengerjaannya?

Terima kasih banyak atas perhatian dan kerja samanya.`,

  serviceUpcoming:
`#Salam #PIC (#Customer)

Saya Planner dari PT Bina Pertiwi (#Cabang).
Izin mengingatkan, unit berikut sudah mendekati jadwal servis berkala:

• Unit: #Model (SN: #SN)
• Pekerjaan: Servis Berkala (#Job)
• Rencana: #Tanggal (#SisaHari)
• Lokasi Site: #Lokasi
• Target HM: #HM

Kira-kira kapan unit standby atau ada waktu luang agar bisa kami jadwalkan kunjungan teknisi untuk pengerjaannya?

Mohon infonya ya Bapak/Ibu, terima kasih banyak atas kerja samanya.`,

  serviceUpcoming30d:
`#Salam #PIC (#Customer)

Saya Planner dari PT Bina Pertiwi (#Cabang).
Izin menginformasikan, bulan depan unit berikut dijadwalkan masuk servis berkala:

• Unit: #Model (SN: #SN)
• Pekerjaan: Servis Berkala (#Job)
• Rencana: #Tanggal (#SisaHari)
• Lokasi Site: #Lokasi

• Kebutuhan Part:
- Filter: Free / Disediakan
- Oli: Penawaran Oli Resmi PT Bina Pertiwi

Jika berkenan kami ajukan penawaran untuk olinya, sehingga kami bawakan saat tim teknisi meluncur agar operasional Bapak/Ibu lebih praktis.

Mohon konfirmasinya ya Bapak/Ibu, terima kasih banyak.`,

  warrantyReminder:
`#Salam #PIC (#Customer)

Saya Planner dari PT Bina Pertiwi (#Cabang).
Izin menginformasikan terkait masa garansi resmi unit Anda:

• Unit: #Model (SN: #SN)
• Lokasi Site: #Lokasi
• Batas Akhir Garansi: #Garansi (#SisaHari)

Mengingat masa garansi unit sudah mendekati batas akhir, pastikan seluruh hak servis gratis dan inspeksi berkala telah dimanfaatkan sebelum masa garansi berakhir agar garansi prinsipal tetap tercover sepenuhnya.

Kira-kira kapan unit standby agar teknisi kami dapat dijadwalkan untuk kunjungan servis?

Terima kasih atas kepercayaan Bapak/Ibu kepada PT Bina Pertiwi.`,

  momFollowup:
`#Salam Mas #PIC

Izin follow-up action item rapat #Rapat:

• Tugas: #Tugas
• Customer: #Customer
• Target Selesai: #Tanggal (#SisaHari)
• Catatan: #Catatan

Gimana progres pengerjaannya Mas, apakah aman atau ada kendala lapangan? Mohon infonya ya, terima kasih!`,

  mechanicDispatch:
`#Salam Mas #Teknisi

Info Penugasan Servis Lapangan:
• Unit: #Model (SN: #SN)
• Customer: #Customer (PIC: #PIC)
• Lokasi Site: #Lokasi
• Jadwal Pengerjaan: #Tanggal (#SisaHari)
• Paket Pekerjaan: #Job
• Kebutuhan Part: #Part

Mohon dipersiapkan tools, APD, dan koordinasi waktu kedatangan dengan customer ya Mas. Semangat & safety first!`,
}

const STORAGE_KEY = 'serviceops:custom_wa_templates'

/**
 * Membersihkan teks pesan WhatsApp dari karakter atau emoji yang rentan rusak (seperti )
 * saat URL wa.me dibuka pada aplikasi WhatsApp Desktop atau protokol browser di Windows.
 * Mengubah ikon emoji daftar menjadi format bullet '• ' yang rapi, profesional, dan 100% kompatibel di semua perangkat.
 */
export function formatSafeWhatsAppText(text: string): string {
  if (!text) return ''

  let safe = text
    // 1. Ganti unicode replacement character () dengan bullet
    .replace(/\uFFFD+/g, '•')
    // 2. Ganti emoji ikon di awal baris / awal item menjadi bullet '• '
    .replace(/^[ \t]*[🚜📋📅📍⚠️⏱📦🛡📝🏢🔧🚨⏰💡📌🔹🔸✔✅]+\s*/gmu, '• ')
    .replace(/(?:\r?\n)[ \t]*[🚜📋📅📍⚠️⏱📦🛡📝🏢🔧🚨⏰💡📌🔹🔸✔✅]+\s*/gmu, '\n• ')
    // 3. Bersihkan emoji ikon tertentu jika muncul di tengah teks
    .replace(/[🚜📋📅📍⚠️⏱📦🛡📝🏢🔧🚨⏰💡📌🔹🔸✔✅]/gu, '')
    // 4. Bersihkan emoji lain yang berpotensi menjadi  di WhatsApp Desktop Windows
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\uFE0F]/gu, '')
    // 5. Rapikan bullet ganda atau spasi berlebih
    .replace(/•\s*•+/g, '•')
    .replace(/^[ \t]*•\s*/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')

  return safe.trim()
}

/** Memuat template WhatsApp dari localStorage dengan fallback ke default serta migrasi otomatis dari emoji ke bullet */
export function loadWATemplates(): WATemplatesStore {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
    if (!raw) return { ...DEFAULT_WA_TEMPLATES }
    const parsed = JSON.parse(raw)

    const sanitizeStored = (t?: string, fallback = ''): string => {
      if (!t) return fallback
      if (/[🚜📋📅📍⚠️⏱📦🛡📝🏢🔧\uFFFD]/u.test(t)) {
        return formatSafeWhatsAppText(t)
      }
      return t
    }

    const loaded: WATemplatesStore = {
      serviceOverdue: sanitizeStored(parsed.serviceOverdue, DEFAULT_WA_TEMPLATES.serviceOverdue),
      serviceUpcoming: sanitizeStored(parsed.serviceUpcoming, DEFAULT_WA_TEMPLATES.serviceUpcoming),
      serviceUpcoming30d: sanitizeStored(parsed.serviceUpcoming30d, DEFAULT_WA_TEMPLATES.serviceUpcoming30d),
      warrantyReminder: sanitizeStored(parsed.warrantyReminder, DEFAULT_WA_TEMPLATES.warrantyReminder),
      momFollowup: sanitizeStored(parsed.momFollowup, DEFAULT_WA_TEMPLATES.momFollowup),
      mechanicDispatch: sanitizeStored(parsed.mechanicDispatch, DEFAULT_WA_TEMPLATES.mechanicDispatch),
    }

    // Perbarui penyimpanan lokal jika ada template lama yang termigrasi otomatis
    if (typeof window !== 'undefined' && (
      loaded.serviceOverdue !== parsed.serviceOverdue ||
      loaded.serviceUpcoming !== parsed.serviceUpcoming ||
      loaded.serviceUpcoming30d !== parsed.serviceUpcoming30d ||
      loaded.warrantyReminder !== parsed.warrantyReminder ||
      loaded.momFollowup !== parsed.momFollowup ||
      loaded.mechanicDispatch !== parsed.mechanicDispatch
    )) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(loaded))
      } catch {
        /* non-fatal */
      }
    }

    return loaded
  } catch {
    return { ...DEFAULT_WA_TEMPLATES }
  }
}

/** Menyimpan template kustom ke localStorage */
export function saveWATemplates(templates: WATemplatesStore): void {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(templates))
    }
  } catch (err) {
    console.error('Failed to save WA templates', err)
  }
}

/** Reset seluruh template kustom ke default sistem */
export function resetWATemplates(): WATemplatesStore {
  try {
    if (typeof window !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    /* non-fatal */
  }
  return { ...DEFAULT_WA_TEMPLATES }
}

/** Data kontekstual yang dapat disuntikkan ke token template */
export interface WATokenData {
  salam?: string
  pic?: string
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

/** Mengganti token #KODE (maupun {kode} / {{kode}}) pada template dengan data aktual */
export function applyWATokens(template: string, data: WATokenData): string {
  if (!template) return ''

  const replacers: [RegExp, string][] = [
    [/#Salam|\{salam\}|\{\{salam\}\}/gi, data.salam || 'Selamat siang'],
    [/#PIC|\{pic\}|\{\{pic\}\}/gi, data.pic || 'Bapak/Ibu'],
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

  // Bersihkan baris kosong berlebih jika ada token opsional kosong
  result = result.replace(/\n{3,}/g, '\n\n').trim()

  // Safeguard: cegah duplikasi nama customer seperti (PT XYZ) (PT XYZ) atau (PT XYZ)(PT XYZ)
  if (data.customer) {
    const custClean = data.customer.trim()
    if (custClean) {
      const esc = custClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      result = result.replace(new RegExp(`\\(${esc}\\)\\s*\\(${esc}\\)`, 'gi'), `(${custClean})`)
    }
  }

  // Pastikan teks pesan aman dari emoji rentan rusak () dan berformat bullet rapi
  return formatSafeWhatsAppText(result)
}
