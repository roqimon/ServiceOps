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
    code: '#Panggilan',
    label: 'Panggilan Hormat (Bapak / Ibu)',
    example: 'Bapak, Ibu, atau Bapak/Ibu',
    description: 'Panggilan sopan yang otomatis disesuaikan (Bapak jika PIC pria, Ibu jika PIC wanita, atau Bapak/Ibu jika netral).',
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
    label: 'Status Keterlambatan Overdue',
    example: 'Lewat 3 hari',
    description: 'Keterangan selisih hari keterlambatan khusus untuk pesan servis yang terlambat / overdue.',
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
    example: 'Filter Oli (1 pcs) (Free), Filter Solar (1 pcs) (Disediakan user)',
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
• Rencana: #Tanggal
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
• Rencana: #Tanggal
• Lokasi Site: #Lokasi

• Kebutuhan Part:
#Part

Sebagai informasi, selama masa garansi unit wajib menggunakan oli/Part resmi (Kubota Genuine Part) agar perlindungan garansi tetap berlaku penuh dan tidak gugur.

Jika berkenan kami bisa mengajukan penawaran untuk kebutuhan part dan oli tersebut agar dapat langsung kami siapkan dan bawakan saat jadwal kunjungan teknisi.

Mohon konfirmasinya ya Bapak/Ibu, terima kasih banyak atas kerja samanya.`,

  warrantyReminder:
`#Salam #PIC (#Customer)

Saya Planner dari PT Bina Pertiwi (#Cabang).
Izin menginformasikan terkait masa garansi resmi unit Anda:

• Unit: #Model (SN: #SN)
• Lokasi Site: #Lokasi
• Batas Akhir Garansi: #Garansi

Mengingat masa garansi unit sudah mendekati batas akhir, pastikan seluruh hak servis gratis dan inspeksi berkala telah dimanfaatkan sebelum masa garansi berakhir agar garansi prinsipal tetap tercover sepenuhnya.

Kira-kira kapan unit standby agar teknisi kami dapat dijadwalkan untuk kunjungan servis?

Terima kasih atas kepercayaan Bapak/Ibu kepada PT Bina Pertiwi.`,

  momFollowup:
`#Salam #PIC

Izin follow-up action item rapat #Rapat:

• Tugas: #Tugas
• Customer: #Customer
• Target Selesai: #Tanggal
• Catatan: #Catatan

Gimana progres pengerjaannya #Panggilan, apakah aman atau ada kendala lapangan? Mohon infonya ya, terima kasih!`,

  mechanicDispatch:
`#Salam Mas #Teknisi

Info Penugasan Servis Lapangan:
• Unit: #Model (SN: #SN)
• Customer: #Customer (PIC: #PIC)
• Lokasi Site: #Lokasi
• Jadwal Pengerjaan: #Tanggal
• Paket Pekerjaan: #Job

• Kebutuhan Part:
#Part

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
export function loadWATemplates(branch?: string): WATemplatesStore {
  try {
    const bCode = branch && branch !== 'HO' ? branch.trim().toUpperCase() : null
    let raw: string | null = null
    if (typeof window !== 'undefined') {
      if (bCode) {
        raw = localStorage.getItem(`${STORAGE_KEY}_${bCode}`)
      } else {
        raw = localStorage.getItem(STORAGE_KEY)
      }
    }
    if (!raw) return { ...DEFAULT_WA_TEMPLATES }
    const parsed = JSON.parse(raw)

    const sanitizeStored = (key: keyof WATemplatesStore, t?: string, fallback = ''): string => {
      if (!t) return fallback
      let str = t
      if (/[🚜📋📅📍⚠️⏱📦🛡📝🏢🔧\uFFFD]/u.test(str)) {
        str = formatSafeWhatsAppText(str)
      }
      // Khusus template serviceUpcoming30d: migrasi otomatis jika belum memuat token #Part dinamis atau masih format lama
      if (
        key === 'serviceUpcoming30d' &&
        (!str.includes('#Part') ||
          str.includes('Penawaran Oli Resmi PT Bina Pertiwi') ||
          str.includes('oli resmi (Kubota Genuine Oil)') ||
          str.includes('penawaran untuk olinya') ||
          str.includes('Kami siap mengajukan'))
      ) {
        str = DEFAULT_WA_TEMPLATES.serviceUpcoming30d
      }
      // Khusus template non-overdue: hapus token (#SisaHari) jika masih tersimpan dari versi sebelumnya
      if (key !== 'serviceOverdue') {
        str = str
          .replace(/\s*\(#SisaHari\)/g, '')
          .replace(/#Garansi\s*\(#SisaHari\)/g, '#Garansi')
      }
      return str
    }

    const loaded: WATemplatesStore = {
      serviceOverdue: sanitizeStored('serviceOverdue', parsed.serviceOverdue, DEFAULT_WA_TEMPLATES.serviceOverdue),
      serviceUpcoming: sanitizeStored('serviceUpcoming', parsed.serviceUpcoming, DEFAULT_WA_TEMPLATES.serviceUpcoming),
      serviceUpcoming30d: sanitizeStored('serviceUpcoming30d', parsed.serviceUpcoming30d, DEFAULT_WA_TEMPLATES.serviceUpcoming30d),
      warrantyReminder: sanitizeStored('warrantyReminder', parsed.warrantyReminder, DEFAULT_WA_TEMPLATES.warrantyReminder),
      momFollowup: sanitizeStored('momFollowup', parsed.momFollowup, DEFAULT_WA_TEMPLATES.momFollowup),
      mechanicDispatch: sanitizeStored('mechanicDispatch', parsed.mechanicDispatch, DEFAULT_WA_TEMPLATES.mechanicDispatch),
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
        if (bCode) {
          localStorage.setItem(`${STORAGE_KEY}_${bCode}`, JSON.stringify(loaded))
        } else {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(loaded))
        }
      } catch {
        /* non-fatal */
      }
    }

    return loaded
  } catch {
    return { ...DEFAULT_WA_TEMPLATES }
  }
}

/** Menyimpan template kustom ke localStorage dan broadcast perubahan secara live */
export function saveWATemplates(templates: WATemplatesStore, branch?: string): void {
  try {
    if (typeof window !== 'undefined') {
      const bCode = branch && branch !== 'HO' ? branch.trim().toUpperCase() : null
      if (bCode) {
        localStorage.setItem(`${STORAGE_KEY}_${bCode}`, JSON.stringify(templates))
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(templates))
      }

      // Siarkan event sinkronisasi real-time agar seluruh komponen dan tab langsung terupdate
      window.dispatchEvent(
        new CustomEvent('serviceops:wa-templates-changed', {
          detail: { templates, branch: bCode },
        })
      )

      fetch('/api/wa/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templates, branch: bCode }),
      }).catch(() => {})
    }
  } catch (err) {
    console.error('Failed to save WA templates', err)
  }
}

/** Reset seluruh template kustom ke default sistem */
export function resetWATemplates(branch?: string): WATemplatesStore {
  try {
    if (typeof window !== 'undefined') {
      const bCode = branch && branch !== 'HO' ? branch.trim().toUpperCase() : null
      if (bCode) {
        localStorage.removeItem(`${STORAGE_KEY}_${bCode}`)
      } else {
        localStorage.removeItem(STORAGE_KEY)
      }
      window.dispatchEvent(
        new CustomEvent('serviceops:wa-templates-changed', {
          detail: { templates: DEFAULT_WA_TEMPLATES, branch: bCode },
        })
      )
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

// Daftar nama umum wanita Indonesia untuk auto-detect panggilan 'Ibu'
export const FEMALE_NAMES = new Set([
  'maya', 'ratna', 'sari', 'dewi', 'putri', 'ayu', 'dian', 'siti', 'nur', 'rini', 'rina',
  'wati', 'fitri', 'ani', 'indah', 'lestari', 'novi', 'novita', 'linda', 'mega', 'wulandari',
  'rahayu', 'agustina', 'nurul', 'yuni', 'yunita', 'tia', 'lia', 'nia', 'widya', 'retno',
  'astuti', 'rahma', 'susanti', 'dina', 'mutia', 'hana', 'clara', 'nadia', 'amalia',
  'intan', 'desi', 'desy', 'shinta', 'sinta', 'nita', 'tika', 'vera', 'anggun', 'silvia',
  'rachel', 'maria', 'anisa', 'annisa', 'safitri', 'nurhayati', 'kartika', 'utami',
  'kusuma', 'fatimah', 'aisyah', 'zahrana', 'zahra', 'tiara', 'mira', 'nadira', 'marina',
  'selvi', 'sheila', 'sherly', 'tari', 'cahya', 'yulia', 'yuliana', 'fani', 'fanny',
  'marlina', 'triana', 'suci', 'pratiwi', 'anggraini', 'kusumawati', 'handayani',
  'sri', 'vina', 'vivi', 'erna', 'erni', 'enny', 'eni', 'lis', 'lilis', 'liza', 'lisa',
  'ika', 'ida', 'ita', 'eva', 'evi', 'eka', 'ely', 'eli', 'endang', 'erlina', 'fatma',
  'farida', 'fitriani', 'fitria', 'marini', 'sukma', 'sukmawati', 'mimin', 'nunung',
  'titin', 'tuti', 'yanti', 'asri', 'astrid', 'adinda', 'aulia', 'cantika', 'chandra',
  'citra', 'damayanti', 'farah', 'febri', 'febby', 'gina', 'grace', 'helena', 'herlina',
  'jessica', 'kartini', 'karina', 'lidya', 'meilani', 'monica', 'oktavia', 'paramita',
  'puput', 'rahmi', 'reski', 'rezky', 'sabrina', 'silvi', 'syarifah', 'tania', 'wulan',
  'nabila', 'nabilah', 'nabilla', 'syifa', 'salma', 'alya', 'keysha', 'keisha', 'tasya',
  'bella', 'salsabila', 'khadijah', 'khansa', 'nayla', 'naylah', 'nadya', 'safira',
  'saphira', 'tarisa', 'thalita', 'fathia', 'hanifah', 'isti', 'fauziah', 'hasanah',
  'khotimah', 'fitriah', 'nuraini', 'wahyuni', 'triastuti', 'widyastuti', 'rahmawati',
  'sulistiawati', 'sulastri', 'sumarni', 'suparni', 'srimulyani', 'komariah', 'rohmah',
  'maryam', 'munawaroh', 'khoirunnisa', 'nurjanah', 'nurbaeti', 'halimah', 'juminten',
  'jumiatun', 'aminah', 'zubaidah', 'ainun', 'tri', 'rara', 'mutiah', 'zahro', 'zulaikha',
  'fauziyah', 'alawiyah', 'khoiriyah', 'masitoh', 'nurulhuda', 'marwah', 'khumairoh',
  'azizah', 'faradila', 'faradillah', 'atika', 'atik', 'atikah', 'anita', 'renny', 'reni',
  'dini', 'dinny', 'widia', 'yulita', 'puspa', 'maharani', 'hapsari', 'larasati', 'sekar'
])

// Daftar nama umum pria Indonesia untuk auto-detect panggilan 'Bapak'
export const MALE_NAMES = new Set([
  'hendra', 'dedi', 'andi', 'yanto', 'budi', 'agus', 'anton', 'joko', 'bambang', 'rohim',
  'wira', 'dimas', 'ahmad', 'achmad', 'suratman', 'reza', 'richard', 'sugiono', 'wahidin',
  'ari', 'aris', 'alam', 'andre', 'andri', 'anggi', 'ikhsan', 'malik', 'putra', 'doni',
  'eko', 'fajar', 'gilang', 'hadi', 'indra', 'irwan', 'johan', 'kurniawan', 'lukman',
  'mulyadi', 'nugroho', 'pratama', 'rizki', 'rizky', 'saputra', 'taufik', 'wahyu',
  'yudi', 'zainal', 'adi', 'aditya', 'arif', 'arifin', 'bagus', 'bayu', 'dani',
  'deni', 'deny', 'ferry', 'feri', 'firman', 'gunawan', 'hari', 'haryanto', 'hasan',
  'herman', 'irfan', 'iwan', 'rudy', 'rudi', 'sigit', 'triyono', 'widodo', 'yoga',
  'yusuf', 'zulkifli', 'fadli', 'ridwan', 'suhendra', 'supri', 'supriyadi', 'hidayat',
  'muhammad', 'mohamad', 'muh', 'syamsul', 'umar', 'ali', 'chairul', 'faisal', 'heru',
  'kingly', 'hakim', 'dhio', 'catur', 'irianto', 'pranata', 'yulvendri', 'setiawan',
  'efendi', 'batubara', 'admajaya', 'prasetyo', 'ramadani', 'rimanto', 'abdul', 'abdullah',
  'aziz', 'faizal', 'habib', 'iqbal', 'ilham', 'lukas', 'marcus', 'nathan', 'panji',
  'rendy', 'randy', 'rio', 'roy', 'satria', 'surya', 'teguh', 'tommy', 'tomy', 'vicky'
])

/** Prediksi sapaan Bapak / Ibu secara otomatis berdasarkan nama kontak */
export function detectSalutationTitle(name: string): 'Bapak' | 'Ibu' | 'Bapak/Ibu' {
  const clean = name.trim().toLowerCase()
  if (!clean) return 'Bapak/Ibu'

  // 1. Cek bila diawali awalan honorifik / gelar
  if (/^(ibu|bu\.?|mbak|ny\.?|nyonya|sdri\.?)\b/i.test(clean)) return 'Ibu'
  if (/^(bapak|pak|bpk\.?|mas|tn\.?|tuan|sdr\.?)\b/i.test(clean)) return 'Bapak'

  const words = clean.split(/[\s._-]+/).filter(Boolean)
  const first = words[0] || ''

  // 2. Cek kata pertama
  if (FEMALE_NAMES.has(first)) return 'Ibu'
  if (MALE_NAMES.has(first)) return 'Bapak'

  // 3. Cek seluruh kata dan akhiran umum wanita
  for (const w of words) {
    if (FEMALE_NAMES.has(w)) return 'Ibu'
    if (
      w.endsWith('wati') ||
      w.endsWith('nita') ||
      w.endsWith('tuti') ||
      w.endsWith('astuti') ||
      w.endsWith('dini') ||
      w.endsWith('ningsih') ||
      w.endsWith('lestari') ||
      w.endsWith('safitri') ||
      w.endsWith('rahayu') ||
      w.endsWith('utami') ||
      w.endsWith('kusuma') ||
      w.endsWith('putri') ||
      w.endsWith('anggraeni') ||
      w.endsWith('anggraini') ||
      w.endsWith('susanti') ||
      w.endsWith('indri') ||
      w.endsWith('agustina') ||
      w.endsWith('yunita') ||
      w.endsWith('sari') ||
      w.endsWith('mayang') ||
      w.endsWith('novita') ||
      w.endsWith('permata') ||
      w.endsWith('fauziah') ||
      w.endsWith('hasanah') ||
      w.endsWith('khotimah') ||
      w.endsWith('fitriah') ||
      w.endsWith('wahyuni') ||
      w.endsWith('maharani') ||
      w.endsWith('hapsari') ||
      w.endsWith('larasati') ||
      w.endsWith('damayanti') ||
      w.endsWith('wulandari')
    ) {
      return 'Ibu'
    }
  }

  // 4. Cek seluruh kata dan akhiran umum pria
  for (const w of words) {
    if (MALE_NAMES.has(w)) return 'Bapak'
    if (
      w.endsWith('yanto') ||
      w.endsWith('yono') ||
      w.endsWith('putro') ||
      w.endsWith('saputra') ||
      w.endsWith('pratama') ||
      w.endsWith('hidayat') ||
      w.endsWith('nugroho') ||
      w.endsWith('setiawan') ||
      w.endsWith('prasetyo') ||
      w.endsWith('wibowo') ||
      w.endsWith('susanto')
    ) {
      return 'Bapak'
    }
  }

  return 'Bapak/Ibu'
}

/**
 * Menentukan sapaan formal ('Bapak', 'Ibu', atau 'Bapak/Ibu') dari string PIC / salam.
 * Mengutamakan honorifik yang sudah tertera di PIC (Pak / Bpk / Mas / Ibu / Bu / Mbak),
 * atau melakukan deteksi otomatis berdasarkan nama Indonesia.
 */
export function getSalutationTitleFromPic(pic?: string): 'Bapak' | 'Ibu' | 'Bapak/Ibu' {
  if (!pic) return 'Bapak/Ibu'
  const clean = pic.trim()
  if (!clean || clean === '—' || clean === '-') return 'Bapak/Ibu'

  // 1. Cek bila eksplisit Bapak/Ibu atau netral
  if (/bapak\s*[\/\\]\s*ibu/i.test(clean) || /customer|pelanggan/i.test(clean)) {
    return 'Bapak/Ibu'
  }

  // 2. Cek honorifik di awal atau kata
  if (/\b(Pak|Bapak|Bpk\.?|Mas|Tn\.?|Tuan|Sdr\.?)\b/i.test(clean)) {
    return 'Bapak'
  }
  if (/\b(Ibu|Bu\.?|Mbak|Ny\.?|Nyonya|Sdri\.?)\b/i.test(clean)) {
    return 'Ibu'
  }

  // 3. Gunakan pendeteksi nama
  const detected = detectSalutationTitle(clean)
  if (detected === 'Bapak') return 'Bapak'
  if (detected === 'Ibu') return 'Ibu'
  return 'Bapak/Ibu'
}

/**
 * Memformat nama kontak PIC menjadi format baku dan sopan:
 * - Pria: "Bapak <Nama>" (mengubah 'Pak', 'Bpk.', 'Mas' menjadi 'Bapak')
 * - Wanita: "Ibu <Nama>" (mengubah 'Bu', 'Mbak', 'Ny' menjadi 'Ibu')
 * - Netral / tidak terdeteksi: "Bapak/Ibu <Nama>" (atau "Bapak/Ibu")
 */
export function formatContactPic(rawContact?: string): { pic: string; honorific: 'Bapak' | 'Ibu' | 'Bapak/Ibu' } {
  if (!rawContact) return { pic: 'Bapak/Ibu', honorific: 'Bapak/Ibu' }
  const clean = rawContact.trim().replace(/\s+/g, ' ')
  if (!clean || clean === '—' || clean === '-') return { pic: 'Bapak/Ibu', honorific: 'Bapak/Ibu' }

  // Bila sudah eksplisit Bapak/Ibu: cek apakah ada nama di belakangnya
  if (/^bapak\s*[\/\\]\s*ibu\b/i.test(clean)) {
    const personName = clean.replace(/^bapak\s*[\/\\]\s*ibu\s*/i, '').trim()
    if (!personName) return { pic: 'Bapak/Ibu', honorific: 'Bapak/Ibu' }
    const detected = detectSalutationTitle(personName)
    if (detected === 'Bapak') return { pic: `Bapak ${personName}`, honorific: 'Bapak' }
    if (detected === 'Ibu') return { pic: `Ibu ${personName}`, honorific: 'Ibu' }
    return { pic: `Bapak/Ibu ${personName}`, honorific: 'Bapak/Ibu' }
  }

  if (/^(customer|pelanggan|site|pic)\b/i.test(clean)) {
    return { pic: 'Bapak/Ibu', honorific: 'Bapak/Ibu' }
  }

  // Cek bila diawali sapaan pria (Bapak / Pak / Bpk / Mas / Tn / Tuan / Sdr)
  const malePrefixMatch = clean.match(/^(bapak|pak|bpk\.?|mas|tn\.?|tuan|sdr\.?)\b\s*(.*)$/i)
  if (malePrefixMatch) {
    const personName = malePrefixMatch[2].trim()
    const formatted = personName ? `Bapak ${personName}` : 'Bapak'
    return { pic: formatted, honorific: 'Bapak' }
  }

  // Cek bila diawali sapaan wanita (Ibu / Bu / Mbak / Ny / Nyonya / Sdri)
  const femalePrefixMatch = clean.match(/^(ibu|bu\.?|mbak|ny\.?|nyonya|sdri\.?)\b\s*(.*)$/i)
  if (femalePrefixMatch) {
    const personName = femalePrefixMatch[2].trim()
    const formatted = personName ? `Ibu ${personName}` : 'Ibu'
    return { pic: formatted, honorific: 'Ibu' }
  }

  // Belum ada honorifik: lakukan deteksi nama otomatis
  const detected = detectSalutationTitle(clean)
  if (detected === 'Bapak') {
    return { pic: `Bapak ${clean}`, honorific: 'Bapak' }
  }
  if (detected === 'Ibu') {
    return { pic: `Ibu ${clean}`, honorific: 'Ibu' }
  }

  return { pic: `Bapak/Ibu ${clean}`, honorific: 'Bapak/Ibu' }
}

/** Mengganti token #KODE (maupun {kode} / {{kode}}) pada template dengan data aktual */
export function applyWATokens(template: string, data: WATokenData): string {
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

  // Bersihkan baris kosong berlebih jika ada token opsional kosong
  result = result.replace(/\n{3,}/g, '\n\n').trim()

  // Bersihkan tanda kurung kosong seperti () atau ( ) jika token di dalamnya kosong
  result = result.replace(/\(\s*\)/g, '').replace(/[ \t]{2,}/g, ' ')

  // Safeguard: cegah duplikasi nama customer seperti (PT XYZ) (PT XYZ) atau (PT XYZ)(PT XYZ)
  if (data.customer) {
    const custClean = data.customer.trim()
    if (custClean) {
      const esc = custClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      result = result.replace(new RegExp(`\\(${esc}\\)\\s*\\(${esc}\\)`, 'gi'), `(${custClean})`)
    }
  }

  // Sesuaikan otomatis sapaan penutup / kata Bapak/Ibu atau Pak/Bu berdasarkan PIC di salam atas:
  if (honorific === 'Bapak') {
    result = result
      .replace(/\bBapak\/Ibu\b/g, 'Bapak')
      .replace(/\bbapak\/ibu\b/g, 'bapak')
      .replace(/\bBpk\/Ibu\b/g, 'Bapak')
      .replace(/\bPak\/Bu\b/g, 'Bapak')
      .replace(/\bpak\/bu\b/g, 'bapak')
  } else if (honorific === 'Ibu') {
    result = result
      .replace(/\bBapak\/Ibu\b/g, 'Ibu')
      .replace(/\bbapak\/ibu\b/g, 'ibu')
      .replace(/\bBpk\/Ibu\b/g, 'Ibu')
      .replace(/\bPak\/Bu\b/g, 'Ibu')
      .replace(/\bpak\/bu\b/g, 'ibu')
  }

  // Cegah duplikasi panggilan seperti 'Pak Bapak', 'Bapak Bapak', 'Mas Bapak', 'Ibu Ibu', 'Bapak/Ibu Bapak', dll.
  result = result
    .replace(/\b(Bapak|Pak|Bpk\.?|Mas)\s+(Bapak\s+)/gi, '$2')
    .replace(/\b(Ibu|Bu\.?|Mbak)\s+(Ibu\s+)/gi, '$2')
    .replace(/\b(Bapak\s*[\/\\]\s*Ibu)\s+(Bapak\s+)/gi, '$2')
    .replace(/\b(Bapak\s*[\/\\]\s*Ibu)\s+(Ibu\s+)/gi, '$2')
    .replace(/\b(Bapak|Pak|Bpk\.?|Mas)\s+(Ibu\s+)/gi, '$2')
    .replace(/\b(Ibu|Bu\.?|Mbak)\s+(Bapak\s+)/gi, '$2')

  // Pastikan teks pesan aman dari emoji rentan rusak () dan berformat bullet rapi
  return formatSafeWhatsAppText(result)
}
