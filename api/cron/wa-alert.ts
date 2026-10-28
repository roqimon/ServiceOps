import fs from 'node:fs'
import path from 'node:path'
import { WA_ADMIN } from '../../src/waAdmin'
import { buildDailyDigestMessage } from '../../src/dailyDigestAlert'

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
  'muhammad', 'mohamad', 'muh', 'syamsul', 'umar', 'ali', 'chairul', 'faisal', 'heru',
  'kingly', 'hakim', 'dhio', 'catur', 'irianto', 'pranata', 'yulvendri', 'setiawan',
  'efendi', 'batubara', 'admajaya', 'prasetyo', 'ramadani', 'rimanto', 'abdul', 'abdullah',
  'aziz', 'faizal', 'habib', 'iqbal', 'ilham', 'lukas', 'marcus', 'nathan', 'panji',
  'rendy', 'randy', 'rio', 'roy', 'satria', 'surya', 'teguh', 'tommy', 'tomy', 'vicky'
])

function detectSalutationTitle(name: string): 'Bapak' | 'Ibu' | 'Bapak/Ibu' {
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

function getSalutationTitleFromPic(pic?: string): 'Bapak' | 'Ibu' | 'Bapak/Ibu' {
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

function formatContactPic(rawContact?: string): { pic: string; honorific: 'Bapak' | 'Ibu' | 'Bapak/Ibu' } {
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

  // Sesuaikan otomatis sapaan penutup / kata Bapak/Ibu atau Pak/Bu berdasarkan honorific PIC:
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
  key: 'overdue' | 'h7' | 'h30' | 'warranty30',
  fallback: string,
): string {
  if (!tpl) return fallback
  const mapped: Record<string, string | undefined> = {
    overdue: tpl.serviceOverdue,
    h7: tpl.serviceUpcoming,
    h30: tpl.serviceUpcoming30d,
    warranty30: tpl.warrantyReminder,
  }
  const custom = mapped[key]
  return typeof custom === 'string' && custom.trim() ? custom : fallback
}

function inferProductFamily(model: string, serial: string = ''): string {
  const m = (model || '').toUpperCase().trim()
  if (m.includes('MX5100') || m.includes('M8540') || m.includes('M9540') || m.includes('L4018') || m.includes('L3218') || m.includes('L5018') || m.includes('MU5702') || m.includes('TRAKTOR')) return 'TRACTOR'
  if (m.includes('DC70') || m.includes('DC35') || m.includes('DC60') || m.includes('DC93') || m.includes('DC105') || m.includes('COMBINE') || m.includes('HARVESTER')) return 'COMBINE'
  if (m.includes('U50') || m.includes('U35') || m.includes('KX91') || m.includes('KX080') || m.includes('EXCAVATOR') || m.includes('MINI EXCA')) return 'MINI EXCAVATOR'
  if (m.includes('KG') || m.includes('69WS') || m.includes('110WS') || m.includes('GENERATOR') || m.includes('GENSET')) return 'GENSET'
  if (m.includes('FD') || m.includes('FG') || m.includes('FORKLIFT')) return 'FORKLIFT'
  return 'TRACTOR'
}

function getPartSupportTag(support?: string, job?: string, description?: string): string {
  const s = (support || '').toLowerCase()
  const j = (job || '').toUpperCase()
  const d = (description || '').toLowerCase()

  if (
    s.includes('support by') ||
    s.includes('free') ||
    s.includes('bina pertiwi') ||
    s.includes('principal') ||
    s.includes('komatsu') ||
    s.includes('kirloskar')
  ) {
    if (s.includes('ps1') && !s.includes('ps2') && !s.includes('ps3')) {
      return j.includes('PS1') || j.includes('INITIAL') ? '(Free)' : '(Disediakan user)'
    }
    if (s.includes('ps1-ps3')) {
      return j.includes('PS1') || j.includes('PS2') || j.includes('PS3') || j.includes('INITIAL')
        ? '(Free)'
        : '(Disediakan user)'
    }
    return '(Free)'
  }

  if (s.includes('customer') || s.includes('user') || s.includes('provide by')) {
    return '(Disediakan user)'
  }

  const isWarrantyPS = j.includes('PS1') || j.includes('PS2') || j.includes('PS3') || j.includes('INITIAL')
  if (d.includes('filter') || d.includes('element') || d.includes('cartridge')) {
    return isWarrantyPS ? '(Free)' : '(Disediakan user)'
  }
  if (d.includes('oil') || d.includes('oli') || d.includes('lubricant') || d.includes('coolant') || d.includes('solar') || d.includes('grease')) {
    return '(Disediakan user)'
  }
  return '(Disediakan user)'
}

function formatCleanPartName(desc: string): string {
  if (!desc) return 'Spare Part'
  let clean = desc
    .replace(/,([^\s])/g, ', $1')
    .replace(/\s+/g, ' ')
    .trim()

  if (clean === clean.toUpperCase()) {
    clean = clean
      .toLowerCase()
      .replace(/(?:^|\s|\/|\(|\))\S/g, (a) => a.toUpperCase())
      .replace(/\bAssy\b/gi, 'Assy')
      .replace(/\bOil\b/gi, 'Oil')
      .replace(/\bUdt13\b/gi, 'UDT13')
      .replace(/\bKubota\b/gi, 'Kubota')
      .replace(/\bPc\b/gi, 'PC')
  }
  return clean
}

function formatMatrixPartsForWhatsApp(
  matrixParts?: { material: string; description: string; qty: number; uom?: string; support?: string }[],
  planParts?: { material?: string; description?: string; qty?: number; support?: string; uom?: string }[],
  job: string = 'PS1'
): string {
  if (matrixParts && matrixParts.length > 0) {
    const items = matrixParts.map((p) => {
      const tag = getPartSupportTag(p.support, job, p.description)
      const uom = (p.uom && (p.uom.toLowerCase() === 'liter' || p.uom.toLowerCase() === 'l')) ? 'L' : (p.uom || 'pcs')
      const qtyStr = p.qty > 0 ? ` (${p.qty} ${uom})` : ''
      const name = formatCleanPartName(p.description || p.material)
      return {
        text: `• ${name}${qtyStr} ${tag}`,
        isFree: tag === '(Free)',
      }
    })
    items.sort((a, b) => (a.isFree === b.isFree ? 0 : a.isFree ? -1 : 1))
    return items.map((it) => it.text).join('\n')
  }

  if (planParts && planParts.length > 0) {
    const items = planParts.map((p) => {
      const tag = getPartSupportTag(p.support, job, p.description)
      const qty = p.qty ?? 0
      const uom = (p as any).uom ? (p as any).uom : 'pcs'
      const qtyStr = qty > 0 ? ` (${qty} ${uom})` : ''
      const name = formatCleanPartName(p.description || p.material || 'Part')
      return {
        text: `• ${name}${qtyStr} ${tag}`,
        isFree: tag === '(Free)',
      }
    })
    items.sort((a, b) => (a.isFree === b.isFree ? 0 : a.isFree ? -1 : 1))
    return items.map((it) => it.text).join('\n')
  }

  const j = job.toUpperCase()
  if (j.includes('PS3')) {
    return [
      '• Cartridge Oil Filter (1 pcs) (Free)',
      '• Filter Hydraulic (1 pcs) (Free)',
      '• Cartridge Fuel (1 pcs) (Free)',
      '• Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)',
      '• Kubota Oil UDT13 (18 L) (1 pcs) (Disediakan user)',
    ].join('\n')
  }
  if (j.includes('PS2')) {
    return [
      '• Cartridge Oil Filter (1 pcs) (Free)',
      '• Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)',
    ].join('\n')
  }
  return [
    '• Cartridge Oil Filter (1 pcs) (Free)',
    '• Filter Hydraulic (1 pcs) (Free)',
    '• Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)',
  ].join('\n')
}

function getMatrixPartsForPlan(
  db: any,
  plan: any,
  unit?: any
): { material: string; description: string; qty: number; uom?: string; support?: string }[] {
  const modelStr = (unit?.model || plan?.unitModel || '').toUpperCase().trim()
  const MODEL_ALIAS: Record<string, string> = {
    '69WS50': 'KG62.5W',
    '110WS50': 'KG100W',
    'L3228': 'L3218',
    'BP521LADE-MOD': 'BP511',
    'BP521LADE-W': 'BP511',
    'BP521': 'BP511',
    'ATEX': 'BP511',
    'ATX': 'BP511',
    'M8540': 'M9540',
  }
  let resolvedModel = MODEL_ALIAS[modelStr] || modelStr
  if (resolvedModel.includes('ATEX') || resolvedModel.includes('ATX')) resolvedModel = 'BP511'

  const family = (unit?.productFamily || inferProductFamily(unit?.model || plan?.unitModel || '', unit?.serial || plan?.serial || '')).toLowerCase()
  const serviceMatrix = Array.isArray(db?.serviceMatrix) ? db.serviceMatrix : []
  let matrix = serviceMatrix.find((m: any) => (m.productFamily || '').toLowerCase() === family)

  if (!matrix || !Array.isArray(matrix.rows) || matrix.rows.length === 0) return []

  const jobStr = (plan?.serviceType || plan?.job || '').toUpperCase().trim()
  let targetInterval: number | undefined = undefined
  if (jobStr.includes('PS1') || jobStr.includes('INITIAL')) {
    targetInterval = matrix.intervals?.[0]
  } else if (jobStr.includes('PS2')) {
    targetInterval = matrix.intervals?.[1] || matrix.intervals?.[0]
  } else if (jobStr.includes('PS3')) {
    targetInterval = matrix.intervals?.[2] || matrix.intervals?.[1] || matrix.intervals?.[0]
  } else if (jobStr.includes('PS4')) {
    targetInterval = matrix.intervals?.[3] || matrix.intervals?.[2]
  } else if (jobStr.includes('PS5')) {
    targetInterval = matrix.intervals?.[4] || matrix.intervals?.[3]
  } else if (jobStr.includes('PS6')) {
    targetInterval = matrix.intervals?.[5] || matrix.intervals?.[4]
  } else if (plan?.hmInterval && Array.isArray(matrix.intervals) && matrix.intervals.includes(plan.hmInterval)) {
    targetInterval = plan.hmInterval
  }

  if (targetInterval === undefined) return []

  let matchedRows = matrix.rows.filter((r: any) => {
    if (!r.unitModel || r.unitModel === 'All Models') return false
    const uM = r.unitModel.toUpperCase().trim()
    return resolvedModel.includes(uM) || uM.includes(resolvedModel)
  })

  matchedRows = matchedRows.filter((r: any) => {
    const m = (r.material || '').trim().toUpperCase()
    const d = (r.description || '').trim().toUpperCase()
    if (!m) return false
    if (m === 'MATERIAL' || d === 'MATERIAL DESCRIPTION' || d === 'DESCRIPTION') return false
    return true
  })

  if (matchedRows.length === 0) {
    matchedRows = matrix.rows.filter((r: any) => {
      if (!r.unitModel || r.unitModel === 'All Models') return true
      const prefix = r.unitModel.split(/[-_\s]/)[0]
      return prefix && resolvedModel.includes(prefix)
    })
  }

  const intervalMatched = matchedRows.filter(
    (r: any) => Array.isArray(r.intervals) && r.intervals.includes(targetInterval),
  )
  if (intervalMatched.length > 0) {
    matchedRows = intervalMatched
  }

  return matchedRows.map((r: any) => ({
    material: r.material,
    description: r.description,
    qty: Number(r.qty) > 0 ? Number(r.qty) : 1,
    uom: r.uom || 'PC',
    support: r.support,
  }))
}

function getPartsTextForPlan(dbData: any, plan: any, unit?: any): string {
  const matrixParts = getMatrixPartsForPlan(dbData, plan, unit)
  const planParts = (dbData.partRequirements || []).filter(
    (pr: any) => (plan?.id && pr.servicePlanId === plan.id) || pr.planId === plan?.id
  )
  return formatMatrixPartsForWhatsApp(matrixParts, planParts, plan?.job || plan?.serviceType)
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

async function getPocketBaseAuthToken(pbUrl: string): Promise<string | null> {
  // 1. Prioritaskan superuser (.pb_su_cred) agar memiliki hak tulis/PATCH ke branch_databases
  try {
    const suFile = path.resolve(process.cwd(), '.pb_su_cred')
    if (fs.existsSync(suFile)) {
      const parsed = JSON.parse(fs.readFileSync(suFile, 'utf8'))
      if (parsed?.identity && parsed?.password) {
        const authRes = await fetch(`${pbUrl}/api/collections/_superusers/auth-with-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identity: parsed.identity, password: parsed.password }),
        })
        if (authRes.ok) {
          const authData = await authRes.json()
          if (authData?.token) return authData.token
        }
      }
    }
  } catch {}

  // 2. Fallback ke app credential (.pb_app_cred)
  try {
    const credFile = path.resolve(process.cwd(), '.pb_app_cred')
    let identity = process.env.PB_APP_IDENTITY || 'app@serviceops.local'
    let password = process.env.PB_APP_PASSWORD || 'c2uIBUDZGNmn7pkMXE94ZChI'
    if (fs.existsSync(credFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(credFile, 'utf8'))
        if (parsed?.identity) identity = parsed.identity
        if (parsed?.password) password = parsed.password
      } catch {}
    }
    const authRes = await fetch(`${pbUrl}/api/collections/users/auth-with-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity, password }),
    })
    if (authRes.ok) {
      const authData = await authRes.json()
      return authData?.token || null
    }
  } catch (err: any) {
    console.warn('[wa-alert] PocketBase auth error:', err?.message || err)
  }
  return null
}

const activeBranchLocks = new Set<string>()

export async function executeWaAlertCron(params: { isForce?: boolean; isDryRun?: boolean; filterBranch?: string } = {}): Promise<any> {
  const { isForce = false, isDryRun = false, filterBranch } = params

  const now = new Date()
  const wibTime = new Date(now.getTime() + 7 * 60 * 60 * 1000)
  const todayYMD = wibTime.toISOString().slice(0, 10)
  const currentHour = String(wibTime.getUTCHours()).padStart(2, '0')
  const currentMin = String(wibTime.getUTCMinutes()).padStart(2, '0')
  const currentHM = `${currentHour}:${currentMin}`
  const wibDay = wibTime.getUTCDay() // 0 = Minggu, 6 = Sabtu (wibTime = UTC+7)
  const currentTotalMinutes = wibTime.getUTCHours() * 60 + wibTime.getUTCMinutes()
  const salam = getTimeGreeting()

  try {
    let records: { branch_code: string; data: any; updated_at?: string; pbRecordId?: string }[] = []
    let dataSource = 'vps_pocketbase'

    const pbUrl = process.env.POCKETBASE_URL || 'http://127.0.0.1:8090'
    const pbToken = await getPocketBaseAuthToken(pbUrl)

    // 1. Prioritaskan baca langsung dari PocketBase lokal (Single Source of Truth ServiceOps)
    try {
      const readHeaders: Record<string, string> = { 'Accept': 'application/json' }
      if (pbToken) readHeaders['Authorization'] = pbToken
      const pbRes = await fetch(`${pbUrl}/api/collections/branch_databases/records?perPage=50`, {
        headers: readHeaders,
      })
      if (pbRes.ok) {
        const pbJson = await pbRes.json()
        if (Array.isArray(pbJson?.items) && pbJson.items.length > 0) {
          for (const item of pbJson.items) {
            const bCode = (item.branch_code || '').toUpperCase()
            if (!bCode) continue
            if (filterBranch && bCode !== filterBranch) continue
            const parsed = typeof item.data === 'string' ? JSON.parse(item.data) : (item.data || {})
            if (parsed && typeof parsed === 'object') {
              records.push({
                branch_code: bCode,
                data: parsed,
                updated_at: item.updated || new Date().toISOString(),
                pbRecordId: item.id,
              })
            }
          }
          if (records.length > 0) {
            dataSource = 'vps_pocketbase'
          }
        }
      }
    } catch {}

    // 2. Fallback: Baca langsung dari disk lokal VPS jika PocketBase tidak merespons
    if (records.length === 0) {
      try {
        const localDataDir = path.resolve(process.cwd(), 'data')
        if (fs.existsSync(localDataDir)) {
          const files = fs.readdirSync(localDataDir).filter((f) => f.startsWith('db_') && f.endsWith('.json'))
          for (const file of files) {
            const match = file.match(/^db_([A-Z0-9]+)\.json$/i)
            if (!match) continue
            const bCode = match[1].toUpperCase()
            if (filterBranch && bCode !== filterBranch) continue
            try {
              const raw = fs.readFileSync(path.join(localDataDir, file), 'utf8')
              const parsed = JSON.parse(raw)
              if (parsed && typeof parsed === 'object') {
                records.push({
                  branch_code: bCode,
                  data: parsed,
                  updated_at: parsed?._cloudUpdatedAt || new Date().toISOString(),
                })
              }
            } catch {}
          }
          if (records.length > 0) {
            dataSource = 'vps_local_disk'
          }
        }
      } catch {}
    }

    if (!records || records.length === 0) {
      return { ok: true, message: 'Tidak ada data cabang yang ditemukan', processed: 0 }
    }

    const results: any[] = []

    for (const record of records) {
      const branchCode = record.branch_code
      const branchCity = BRANCH_CITY_MAP[branchCode] || branchCode
      const branchName = `Cabang ${branchCity}`
      const dbData = record.data && typeof record.data === 'object' ? record.data : {}
      const cfg = dbData.waAlertConfig || dbData.waAlertSettings
      const waTpl = dbData.waTemplates && typeof dbData.waTemplates === 'object' ? dbData.waTemplates : undefined

      // =========================================================================
      // FITUR KHUSUS: DAILY DIGEST ALERT (Pesan Ringkasan Terpadu Harian)
      // =========================================================================
      if (cfg && cfg.dailyDigestEnabled && cfg.dailyDigestPhone) {
        const digestSendTime = cfg.dailyDigestSendTime || '08:00'
        const digestScheduleDays = cfg.dailyDigestScheduleDays || 'workdays'
        const isDigestDayMatch = digestScheduleDays === 'daily' || (wibDay >= 1 && wibDay <= 5)

        const [dH, dM] = digestSendTime.split(':').map(Number)
        const dTargetMin = (isNaN(dH) ? 8 : dH) * 60 + (isNaN(dM) ? 0 : dM)
        const dDiffMin = currentTotalMinutes - dTargetMin

        const isDigestTimeMatch = isForce || (dDiffMin >= 0 && dDiffMin <= 30)
        const digestScheduleKey = `${todayYMD}_${digestSendTime}`

        if (isDigestDayMatch && isDigestTimeMatch && (isForce || cfg.lastDailyDigestSentDate !== digestScheduleKey)) {
          console.log(`[WA-CRON] 📋 Memproses Daily Digest Alert untuk Cabang ${branchCode} (Target: ${cfg.dailyDigestPhone})`)
          try {
            const digestData = buildDailyDigestMessage(dbData as any, todayYMD, {
              includeOverdue: cfg.dailyDigestCategories?.overdue ?? true,
              includeH7: cfg.dailyDigestCategories?.h7 ?? true,
              includeH30: cfg.dailyDigestCategories?.h30 ?? true,
              includeWarranty: cfg.dailyDigestCategories?.warranty ?? true,
            })

            if (digestData.totalItems > 0 || isForce) {
              // Kirim via waOutbox
              const { enqueueWaOutbox } = await import('../../server/waOutbox.js')
              await enqueueWaOutbox({
                branch: branchCode,
                recipientPhone: cfg.dailyDigestPhone,
                text: digestData.messageText,
                correlationId: `daily_digest_${digestScheduleKey}`,
                metadata: { type: 'daily_digest', scheduleKey: digestScheduleKey },
              })
              cfg.lastDailyDigestSentDate = digestScheduleKey
              console.log(`[WA-CRON] ✅ Daily Digest Alert cabang ${branchCode} berhasil dimasukkan ke antrean!`)

              // Langsung persist lastDailyDigestSentDate ke disk lokal VPS agar cron tidak terus memasukkan ke antrean tiap menit
              try {
                const localDataDir = path.resolve(process.cwd(), 'data')
                const diskDbFile = path.join(localDataDir, `db_${branchCode}.json`)
                if (fs.existsSync(diskDbFile)) {
                  fs.writeFileSync(diskDbFile, JSON.stringify(dbData, null, 2), 'utf8')
                }
              } catch {}
            }
          } catch (dErr: any) {
            console.error(`[WA-CRON] ❌ Gagal dispatch Daily Digest cabang ${branchCode}:`, dErr)
          }
        }
      }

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

      // 4. Cek apakah sudah terkirim untuk jadwal jam ini hari ini (Idempotensi & Kuota Harian)
      const scheduleKey = `${todayYMD}_${targetSendTime}`
      const dailyDispatchedCounts: Record<string, Record<string, number>> = cfg.dailyDispatchedCounts || {}
      const todayCounts: Record<string, number> = { ...(dailyDispatchedCounts[todayYMD] || {}) }

      // Cek in-memory mutex: Jika cabang ini sedang aktif dispatch, jangan jalankan dobel!
      if (activeBranchLocks.has(branchCode)) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Pengiriman alert untuk cabang ${branchCode} sedang diproses di background. Menghindari duplikasi pesan.`,
        })
        continue
      }

      // Merge status jadwal & kuota dari disk lokal VPS agar 100% konsisten meskipun cloud ada delay
      try {
        const localFile = path.resolve(process.cwd(), 'data', `db_${branchCode}.json`)
        if (fs.existsSync(localFile)) {
          const raw = fs.readFileSync(localFile, 'utf8')
          const localParsed = JSON.parse(raw)
          const localCfg = localParsed?.waAlertConfig || localParsed?.waAlertSettings
          if (localCfg) {
            if (localCfg.lastDispatchedSchedule) {
              cfg.lastDispatchedSchedule = localCfg.lastDispatchedSchedule
              cfg.lastDispatchedAt = localCfg.lastDispatchedAt || cfg.lastDispatchedAt
              cfg.lastDispatchedDate = localCfg.lastDispatchedDate || cfg.lastDispatchedDate
            }
            if (localCfg.dailyDispatchedCounts?.[todayYMD]) {
              for (const [k, v] of Object.entries(localCfg.dailyDispatchedCounts[todayYMD])) {
                todayCounts[k] = Math.max(todayCounts[k] || 0, Number(v) || 0)
              }
            }
          }
        }
      } catch {}

      // Cek file lock independen di VPS disk (100% kebal dari overwrite browser)
      try {
        const lockFile = path.resolve(process.cwd(), 'data', `wa_alert_lock_${branchCode}.json`)
        if (fs.existsSync(lockFile)) {
          const rawLock = fs.readFileSync(lockFile, 'utf8')
          const parsedLock = JSON.parse(rawLock)
          if (parsedLock?.lastDispatchedSchedule) {
            cfg.lastDispatchedSchedule = parsedLock.lastDispatchedSchedule
            cfg.lastDispatchedAt = parsedLock.lastDispatchedAt || cfg.lastDispatchedAt
            cfg.lastDispatchedDate = parsedLock.lastDispatchedDate || cfg.lastDispatchedDate
          }
          if (parsedLock?.dailyDispatchedCounts?.[todayYMD]) {
            for (const [k, v] of Object.entries(parsedLock.dailyDispatchedCounts[todayYMD])) {
              todayCounts[k] = Math.max(todayCounts[k] || 0, Number(v) || 0)
            }
          }
        }
      } catch {}

      dailyDispatchedCounts[todayYMD] = { ...todayCounts }

      if (!isForce && !isDryRun && (cfg.lastDispatchedSchedule === scheduleKey || cfg.lastDispatchedSchedule?.startsWith(`${todayYMD}_${targetSendTime}`))) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Sudah terkirim untuk jadwal ${targetSendTime} WIB hari ini (${todayYMD}) pada ${cfg.lastDispatchedAt || '-'}`,
        })
        continue
      }

      const selectedCats: string[] = Array.isArray(cfg.selectedCategories)
        ? cfg.selectedCategories
        : ['overdue', 'h7', 'h30', 'warranty30']

      // Cek apakah seluruh kategori sudah mencapai kuota harian maksimum
      const hasAnyQuotaLeft = selectedCats.some((catKey) => {
        const maxLimit = typeof (cfg.categoryLimits || {})[catKey] === 'number' && (cfg.categoryLimits || {})[catKey] > 0
          ? (cfg.categoryLimits || {})[catKey]
          : 1
        const sent = todayCounts[catKey] || 0
        return sent < maxLimit
      })

      if (!isForce && !isDryRun && !hasAnyQuotaLeft) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Batas kuota harian (${todayYMD}) untuk seluruh kategori aktif sudah terpenuhi (maksimal 1 pesan/kategori/hari). Pengiriman baru akan aktif kembali esok hari.`,
        })
        continue
      }

      // 5. Bangun Antrean Alert dari data cabang
      const plans = Array.isArray(dbData.servicePlans) ? dbData.servicePlans : []
      const units = Array.isArray(dbData.units) ? dbData.units : []
      const customers = Array.isArray(dbData.customers) ? dbData.customers : []
      const mechanics = Array.isArray(dbData.mechanics) ? dbData.mechanics : []

      const mode: 'test' | 'trial' | 'active' = cfg.alertMode || 'test'
      const targetRouting: 'test' | 'real' = cfg.targetRouting || 'test'
      const isPlb = branchCode === 'PLB'
      const redirectPhone = cfg.testPhone || (isPlb ? WA_ADMIN.raw : '')
      const redirectName = cfg.testName || (isPlb ? 'Rohim' : '')
      const fonnteToken = cfg.fonnteToken || (isPlb ? DEFAULT_FONNTE_TOKEN : '')

      if (!fonnteToken) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Cabang ${branchCode} belum mengatur API Token Fonnte (kredensial default hanya untuk PLB). Masukkan token di menu Settings WA Alert.`,
        })
        continue
      }

      if (targetRouting === 'test' && !redirectPhone) {
        results.push({
          branch: branchCode,
          status: 'skipped',
          reason: `Cabang ${branchCode} menggunakan mode Uji Coba (test routing) namun belum mengisi nomor HP tujuan uji coba. Masukkan nomor HP di menu Settings WA Alert.`,
        })
        continue
      }

      const grouped: Record<string, any[]> = {
        overdue: [],
        h7: [],
        h30: [],
        warranty30: [],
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
        let realPhone = cust?.phone || cust?.picPhone || cust?.contactPhone || ''
        if (!isPlb && realPhone) {
          const cleanP = realPhone.replace(/\D/g, '')
          if (cleanP === WA_ADMIN.raw || cleanP === WA_ADMIN.intl) {
            realPhone = ''
          }
        }
        const rawContact = (cust?.contact || '').trim()
        const { pic, honorific } = formatContactPic(rawContact)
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
            msg = applyWATokens(tpl_overdue, { salam, pic, panggilan: honorific, customer: customerName, model, sn, job, tanggal, sisaHari, lokasi, hm, cabang: branchName })
          } else {
            msg = `${salam} ${pic} (${customerName})\n\nSaya Planner dari PT Bina Pertiwi (${branchName}).\nIzin konfirmasi dan koordinasi terkait servis berkala unit yang telah melewati jadwal:\n\n• Unit: ${model} (SN: ${sn})\n• Pekerjaan: Servis Berkala (${job})\n• Tanggal Jadwal: ${tanggal} (${sisaHari})\n• Lokasi Site: ${lokasi}\n• Status: Melewati jadwal servis rutin\n\nKira-kira kapan unit standby dan ada waktu luang agar bisa kami jadwalkan kunjungan teknisi untuk pengerjaannya?\n\nTerima kasih banyak atas perhatian dan kerja samanya.`
          }
        } else if (catKey === 'h7') {
          const sisaHari = diff === 0 ? 'Hari ini' : `H-${diff} hari lagi`
          const tpl_h7 = pickTemplate(waTpl, 'h7', '')
          if (tpl_h7) {
            msg = applyWATokens(tpl_h7, { salam, pic, panggilan: honorific, customer: customerName, model, sn, job, tanggal, sisaHari, lokasi, hm, cabang: branchName })
          } else {
            msg = `${salam} ${pic} (${customerName})\n\nSaya Planner dari PT Bina Pertiwi (${branchName}).\nIzin mengingatkan, unit berikut sudah mendekati jadwal servis berkala:\n\n• Unit: ${model} (SN: ${sn})\n• Pekerjaan: Servis Berkala (${job})\n• Rencana: ${tanggal} (${sisaHari})\n• Lokasi Site: ${lokasi}\n• Target HM: ${hm}\n\nKira-kira kapan unit standby atau ada waktu luang agar bisa kami jadwalkan kunjungan teknisi untuk pengerjaannya?\n\nMohon infonya ya Bapak/Ibu, terima kasih banyak atas kerja samanya.`
          }
        } else {
          const sisaHari = `H-${diff} hari lagi`
          const part = getPartsTextForPlan(dbData, p, unit)
          const tpl_h30 = pickTemplate(waTpl, 'h30', '')
          if (tpl_h30) {
            msg = applyWATokens(tpl_h30, { salam, pic, panggilan: honorific, customer: customerName, model, sn, job, tanggal, sisaHari, lokasi, hm, part, cabang: branchName })
          } else {
            msg = `${salam} ${pic} (${customerName})\n\nSaya Planner dari PT Bina Pertiwi (${branchName}).\nIzin menginformasikan, bulan depan unit berikut dijadwalkan masuk servis berkala:\n\n• Unit: ${model} (SN: ${sn})\n• Pekerjaan: Servis Berkala (${job})\n• Rencana: ${tanggal}\n• Lokasi Site: ${lokasi}\n\n• Kebutuhan Part:\n${part}\n\nSebagai informasi, selama masa garansi unit wajib menggunakan oli/Part resmi (Kubota Genuine Part) agar perlindungan garansi tetap berlaku penuh dan tidak gugur.\n\nKira-kira di tanggal berapa unit standby agar alokasi part dan teknisi kami siapkan?\n\nTerima kasih atas kerja samanya.`
          }
        }

        const isRedirect = targetRouting === 'test'
        const finalPhone = isRedirect ? redirectPhone : realPhone
        const finalName = isRedirect ? `${redirectName} (Test Mode)` : pic
        const finalMsg = msg

        grouped[catKey].push({
          id: `plan_${p.id}_${catKey}`,
          unitKey: sn && sn !== '-' ? sn : (unit?.id || p.unitId || p.id),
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
          let realPhone = cust?.phone || cust?.picPhone || ''
          if (!isPlb && realPhone) {
            const cleanP = realPhone.replace(/\D/g, '')
            if (cleanP === WA_ADMIN.raw || cleanP === WA_ADMIN.intl) {
              realPhone = ''
            }
          }
          const rawContact = (cust?.contact || '').trim()
          const { pic, honorific } = formatContactPic(rawContact)
          const model = u.model || 'Unit'
          const sn = u.serial || '-'
          const garansi = fmtDMY(wEnd)
          const lokasi = cust?.location || u?.location || branchCity

          let msg = ''
          const tpl_warranty30 = pickTemplate(waTpl, 'warranty30', '')
          if (tpl_warranty30) {
            msg = applyWATokens(tpl_warranty30, { salam, pic, panggilan: honorific, customer: customerName, model, sn, lokasi, garansi, cabang: branchName })
          } else {
            msg = `${salam} ${pic} (${customerName})\n\nSaya Planner dari PT Bina Pertiwi (${branchName}).\nIzin menginformasikan terkait masa garansi resmi unit Anda:\n\n• Unit: ${model} (SN: ${sn})\n• Lokasi Site: ${lokasi}\n• Batas Akhir Garansi: ${garansi} (kurang dari ${diff} hari lagi)\n\nMengingat masa garansi unit sudah mendekati batas akhir, pastikan seluruh hak servis gratis dan inspeksi berkala telah dimanfaatkan sebelum masa garansi berakhir agar garansi prinsipal tetap tercover sepenuhnya.\n\nKira-kira kapan unit standby agar teknisi kami dapat dijadwalkan untuk kunjungan servis?\n\nTerima kasih atas kepercayaan Bapak/Ibu kepada PT Bina Pertiwi.`
          }

          const isRedirect = targetRouting === 'test'
          const finalPhone = isRedirect ? redirectPhone : realPhone
          const finalName = isRedirect ? `${redirectName} (Test Mode)` : pic
          const finalMsg = msg

          grouped.warranty30.push({
            id: `warranty_${u.id}`,
            unitKey: sn && sn !== '-' ? sn : (u.id || ''),
            category: 'warranty30',
            phone: finalPhone,
            name: finalName,
            title: `Garansi H-30 (${model} ${sn})`,
            text: finalMsg,
          })
        }
      }

      // D. Buat antrean berdasarkan kategori yang dipilih dan sisa kuota harian
      const categoryLimits = cfg.categoryLimits || {}
      const waSentMap = cfg.waSentMap || {}
      const queue: any[] = []

      for (const catKey of selectedCats) {
        const items = grouped[catKey] || []
        if (items.length === 0) continue

        let candidateItems = items
        if (targetRouting === 'real') {
          // Hanya ambil item yang belum pernah dikirim jika onlyPendingAlerts aktif (default true)
          // Jika force=true (uji coba manual), jangan blokir item agar tes bisa memverifikasi seluruh kategori
          const onlyPending = !isForce && cfg.onlyPendingAlerts !== false
          if (onlyPending) {
            const pending = items.filter((it: any) => !waSentMap[it.id]?.sent)
            if (pending.length > 0) {
              candidateItems = pending
            } else if (items.length > 0) {
              // Rotasi cerdas jika seluruh unit dalam kategori ini sudah pernah dikirim sebelumnya:
              // rotasikan dari yang paling lama dikirim (hindari pengiriman ganda pada hari yang sama)
              candidateItems = [...items]
                .sort((a: any, b: any) => {
                  const tA = waSentMap[a.id]?.sentAt ? new Date(waSentMap[a.id].sentAt).getTime() : 0
                  const tB = waSentMap[b.id]?.sentAt ? new Date(waSentMap[b.id].sentAt).getTime() : 0
                  return tA - tB
                })
                .filter((it: any) => {
                  const sentAt = waSentMap[it.id]?.sentAt
                  return !sentAt || !sentAt.startsWith(todayYMD)
                })
            } else {
              candidateItems = []
            }
          }
          // Prioritaskan dan saring hanya yang memiliki nomor telepon valid (minimal 8 digit angka)
          candidateItems = candidateItems.filter((it: any) => {
            const clean = (it.phone || '').replace(/\D/g, '')
            return clean.length >= 8
          })
          candidateItems.sort((a: any, b: any) => {
            const aHasPhone = Boolean(a.phone && a.phone.replace(/\D/g, '').length >= 8)
            const bHasPhone = Boolean(b.phone && b.phone.replace(/\D/g, '').length >= 8)
            if (aHasPhone === bHasPhone) return 0
            return aHasPhone ? -1 : 1
          })
        }

        const maxLimit = typeof categoryLimits[catKey] === 'number' && categoryLimits[catKey] > 0
          ? categoryLimits[catKey]
          : 1 // Default maksimal 1 per kategori per hari

        const alreadySent = typeof todayCounts[catKey] === 'number' ? todayCounts[catKey] : 0
        const remainingQuota = isForce ? maxLimit : Math.max(0, maxLimit - alreadySent)

        if (remainingQuota <= 0) {
          // Kategori ini sudah mencapai batas kuota harian untuk hari ini!
          continue
        }

        // Batas per unit (SN): satu unit hanya menerima SATU pesan per kategori per hari,
        // meskipun unit itu punya beberapa plan servis (PS1/PS2/PS3) yang jatuh di kategori sama.
        // Mencegah satu unit menerima 2-3 pesan identik pada hari yang sama.
        const seenUnitKeys = new Set<string>()
        const perUnitUnique = candidateItems.filter((it: any) => {
          const key = String(it.unitKey || it.id || '')
          if (!key) return true
          if (seenUnitKeys.has(key)) return false
          seenUnitKeys.add(key)
          return true
        })

        queue.push(...perUnitUnique.slice(0, remainingQuota))
      }

      if (queue.length === 0) {
        results.push({
          branch: branchCode,
          status: 'completed_empty',
          message: 'Semua kuota harian kategori sudah terpenuhi atau tidak ada antrean yang perlu dikirim hari ini',
          sentCount: 0,
        })
        continue
      }

      if (isDryRun) {
        results.push({
          branch: branchCode,
          status: 'dry_run',
          mode,
          targetRouting,
          queueTotal: queue.length,
          queue: queue.map((q) => ({
            id: q.id,
            category: q.category,
            name: q.name,
            phone: q.phone,
            title: q.title,
            text: q.text,
          })),
        })
        continue
      }

      // E. Eksekusi Pengiriman ke WhatsApp Bot / Fonnte
      activeBranchLocks.add(branchCode)
      try {
        const logs: any[] = []
        let sentCount = 0
        let failCount = 0

        // Jeda antar pesan sesuai konfigurasi di UI Settings (default 5 detik, batas maksimal 20s agar aman dari timeout)
        const configuredDelay = typeof cfg.dispatchDelaySecs === 'number' ? cfg.dispatchDelaySecs : 5
        const delayMs = Math.min(Math.max(0, configuredDelay), 20) * 1000

        // Pre-lock ke disk lokal segera untuk memblokir panggilan paralel detik ini juga
        if (!isDryRun) {
          try {
            cfg.lastDispatchedSchedule = scheduleKey
            cfg.lastDispatchedDate = todayYMD
            cfg.lastDispatchedAt = new Date().toISOString()
            const localDataDir = path.resolve(process.cwd(), 'data')
            const branchFile = path.join(localDataDir, `db_${branchCode}.json`)
            const lockFile = path.join(localDataDir, `wa_alert_lock_${branchCode}.json`)
            if (fs.existsSync(localDataDir)) {
              dbData.waAlertConfig = { ...cfg }
              dbData.waAlertSettings = { ...cfg }
              fs.writeFileSync(branchFile, JSON.stringify(dbData, null, 2), 'utf8')
              fs.writeFileSync(lockFile, JSON.stringify({
                branchCode,
                lastDispatchedSchedule: scheduleKey,
                lastDispatchedDate: todayYMD,
                lastDispatchedAt: cfg.lastDispatchedAt,
                dailyDispatchedCounts,
              }, null, 2), 'utf8')
            }
          } catch {}
        }

        for (let i = 0; i < queue.length; i++) {
          const item = queue[i]
        let sendRes: { ok: boolean; error?: string } = { ok: false }
        // Coba kirim via Baileys WhatsApp Bot VPS (100% GRATIS) terlebih dahulu!
        try {
          const { sendTextMessage, getBranchSession } = await import('../../server/waBotService.ts')
          const bSess = getBranchSession(branchCode)
          if (bSess && bSess.connectionStatus === 'connected' && bSess.sock) {
            const bRes = await sendTextMessage(item.phone, item.text, item.title, item.id, branchCode)
            if (bRes.ok) {
              sendRes = { ok: true }
            }
          }
        } catch { /* fallback to fonnte */ }

        // Jika Baileys belum terhubung, kirim via Fonnte jika token ada
        if (!sendRes.ok && fonnteToken) {
          sendRes = await sendFonnteMessage(fonnteToken, item.phone, item.text)
        }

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
          // Catat kuota harian terkirim untuk kategori bersangkutan
          todayCounts[item.category] = (todayCounts[item.category] || 0) + 1
        } else {
          failCount++
        }

        // Delay antar request sesuai konfigurasi di UI Settings jika masih ada item berikutnya
        if (i < queue.length - 1 && delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs))
        }
      }

      // F. Simpan Rekam Jejak ke Supabase (Idempotency Lock & Kuota Harian)
      dailyDispatchedCounts[todayYMD] = todayCounts

      // Hanya kunci jadwal jika ada pesan yang terkirim (sentCount > 0) atau queue memang kosong.
      // Jika semua pesan gagal (misal server belum connect Baileys / Fonnte token invalid),
      // JANGAN kunci lastDispatchedSchedule agar server VPS yang botnya online bisa mengirimkannya!
      const shouldLockSchedule = sentCount > 0 || queue.length === 0
      const finalScheduleKey = shouldLockSchedule ? scheduleKey : (cfg.lastDispatchedSchedule || '')

      const updatedConfig = {
        ...cfg,
        lastDispatchedDate: shouldLockSchedule ? todayYMD : (cfg.lastDispatchedDate || ''),
        lastDispatchedSchedule: finalScheduleKey,
        lastDispatchedAt: new Date().toISOString(),
        lastDispatchedLog: logs,
        dailyDispatchedCounts,
        waSentMap,
        updatedAt: new Date().toISOString(),
      }

      dbData.waAlertConfig = updatedConfig
      dbData.waAlertSettings = updatedConfig

      // Simpan perubahan ke disk lokal VPS (0 KB egress)
      try {
        const localDataDir = path.resolve(process.cwd(), 'data')
        const branchFile = path.join(localDataDir, `db_${branchCode}.json`)
        const lockFile = path.join(localDataDir, `wa_alert_lock_${branchCode}.json`)
        if (fs.existsSync(localDataDir)) {
          fs.writeFileSync(branchFile, JSON.stringify(dbData, null, 2), 'utf8')
          fs.writeFileSync(lockFile, JSON.stringify({
            branchCode,
            lastDispatchedSchedule: finalScheduleKey,
            lastDispatchedDate: shouldLockSchedule ? todayYMD : (cfg.lastDispatchedDate || ''),
            lastDispatchedAt: new Date().toISOString(),
            dailyDispatchedCounts,
          }, null, 2), 'utf8')
        }
      } catch {}

      // Simpan perubahan ke PocketBase jika tersedia (Wajib menggunakan token otentikasi)
      try {
        let targetRecordId = record.pbRecordId
        if (!targetRecordId && pbToken) {
          try {
            const findRes = await fetch(
              `${pbUrl}/api/collections/branch_databases/records?filter=${encodeURIComponent(`branch_code='${branchCode}'`)}`,
              { headers: { 'Accept': 'application/json', 'Authorization': pbToken } }
            )
            if (findRes.ok) {
              const findJson = await findRes.json()
              if (findJson?.items?.[0]?.id) {
                targetRecordId = findJson.items[0].id
              }
            }
          } catch {}
        }

        if (targetRecordId) {
          const nowIso = new Date().toISOString()
          const patchHeaders: Record<string, string> = { 'Content-Type': 'application/json' }
          if (pbToken) patchHeaders['Authorization'] = pbToken
          const patchRes = await fetch(`${pbUrl}/api/collections/branch_databases/records/${targetRecordId}`, {
            method: 'PATCH',
            headers: patchHeaders,
            body: JSON.stringify({ data: dbData, updated_at: nowIso, last_sync: nowIso }),
          })
          if (!patchRes.ok) {
            console.error(`[wa-alert] ❌ Gagal PATCH PocketBase (${patchRes.status}):`, await patchRes.text())
          } else {
            console.log(`[wa-alert] ✅ PocketBase cabang ${branchCode} berhasil diupdate (jadwal: ${finalScheduleKey}, kuota: ${JSON.stringify(todayCounts)})`)
          }
        }
      } catch (patchErr: any) {
        console.error(`[wa-alert] Error updating PocketBase for ${branchCode}:`, patchErr?.message || patchErr)
      }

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
    } finally {
      activeBranchLocks.delete(branchCode)
    }
  }

    return {
      ok: true,
      dataSource,
      timestamp: new Date().toISOString(),
      currentWibTime: `${todayYMD} ${currentHM} WIB`,
      branchesProcessed: results.length,
      results,
    }
  } catch (err: any) {
    console.error('[WA-ALERT-CRON] Error:', err)
    return { ok: false, error: err?.message || 'Internal error' }
  }
}

export default async function handler(req: any, res: any) {
  const url = new URL(req.url, `https://${req.headers?.host || 'localhost'}`)
  const isForce = url.searchParams.get('force') === 'true'
  const isDryRun = url.searchParams.get('dryRun') === 'true'
  const filterBranch = url.searchParams.get('branch')?.toUpperCase()

  try {
    const data = await executeWaAlertCron({ isForce, isDryRun, filterBranch })
    const status = data.ok ? 200 : 500
    return res.status(status).json(data)
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Internal error' })
  }
}
