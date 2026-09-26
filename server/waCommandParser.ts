/**
 * Parser Pesan WhatsApp untuk Two-Way Bot ServiceOps
 * Menangani ekstraksi tanggal fleksibel, deteksi perintah HM & servis,
 * serta pencocokan cerdas nomor seri / suffix unit.
 */

export interface FlexibleDateResult {
  extractedDate: string // YYYY-MM-DD
  cleanText: string
  isBackdate: boolean
}

export interface ParsedCommand {
  type: 'UPDATE_HM' | 'SERVICE_DONE' | 'HELP' | 'UNKNOWN'
  job?: string
  serialCandidate?: string
  hm?: number
  serviceDate: string // YYYY-MM-DD
  isBackdate: boolean
  rawText: string
}

export interface SuffixMatchResult {
  status: 'EXACT' | 'SUFFIX_UNIQUE' | 'COLLISION' | 'NOT_FOUND'
  matchedUnit?: any
  collidedUnits?: any[]
}

const MONTH_MAP: Record<string, string> = {
  jan: '01', januari: '01', january: '01',
  feb: '02', februari: '02', february: '02',
  mar: '03', maret: '03', march: '03',
  apr: '04', april: '04',
  mei: '05', may: '05',
  jun: '06', juni: '06', june: '06',
  jul: '07', juli: '07', july: '07',
  agu: '08', agustus: '08', aug: '08', august: '08',
  sep: '09', september: '09',
  okt: '10', oktober: '10', oct: '10', october: '10',
  nov: '11', november: '11',
  des: '12', desember: '12', dec: '12', december: '12',
}

/**
 * Format Date ke YYYY-MM-DD lokal
 */
export function formatIsoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Ekstraksi tanggal fleksibel dari pesan WhatsApp:
 * - 24-09, 24/09 (otomatis tahun berjalan)
 * - 24-09-2026, 24/09/2026
 * - 24 sep, 24 september, 1 jan, 1 januari
 * - Posisi bebas: depan, belakang, atau tengah
 */
export function extractFlexibleDate(text: string, referenceDate: Date = new Date()): FlexibleDateResult {
  const todayStr = formatIsoDate(referenceDate)
  const currentYear = referenceDate.getFullYear()

  let clean = text.trim()
  let foundDate: string | null = null

  // 1. Pola teks bulan: "24 sep", "24 september 2026", "1 jan", "1 januari 2026"
  const textMonthRegex = /\b(\d{1,2})\s+(jan(?:uari)?|feb(?:ruari)?|mar(?:et)?|apr(?:il)?|mei|may|jun(?:i)?|jul(?:i)?|agu(?:stus)?|aug(?:ust)?|sep(?:tember)?|okt(?:ober)?|oct(?:ober)?|nov(?:ember)?|des(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/i
  const textMonthMatch = clean.match(textMonthRegex)
  if (textMonthMatch) {
    const day = textMonthMatch[1].padStart(2, '0')
    const monStr = textMonthMatch[2].toLowerCase()
    const year = textMonthMatch[3] || String(currentYear)
    const month = MONTH_MAP[monStr] || '01'
    foundDate = `${year}-${month}-${day}`
    clean = clean.replace(textMonthMatch[0], ' ').trim()
  }

  // 2. Pola numerik dengan separator slash atau dash: "24/09/2026", "24-09-2026", "24/09", "24-09", "1/1", "1-1"
  if (!foundDate) {
    const numDateRegex = /\b(\d{1,2})[-/](\d{1,2})(?:[-/](\d{4}))?\b/
    const numMatch = clean.match(numDateRegex)
    if (numMatch) {
      const day = numMatch[1].padStart(2, '0')
      const month = numMatch[2].padStart(2, '0')
      const year = numMatch[3] || String(currentYear)
      // Validasi rentang tanggal dan bulan sederhana
      const dNum = parseInt(day, 10)
      const mNum = parseInt(month, 10)
      if (dNum >= 1 && dNum <= 31 && mNum >= 1 && mNum <= 12) {
        foundDate = `${year}-${month}-${day}`
        clean = clean.replace(numMatch[0], ' ').trim()
      }
    }
  }

  // Bersihkan spasi berlebih setelah tanggal dihilangkan
  clean = clean.replace(/\s+/g, ' ').trim()

  const finalDate = foundDate || todayStr
  return {
    extractedDate: finalDate,
    cleanText: clean,
    isBackdate: finalDate !== todayStr,
  }
}

/**
 * Parsing teks pesan WhatsApp menjadi perintah terstruktur
 */
export function parseWaMessage(rawText: string, referenceDate: Date = new Date()): ParsedCommand {
  const dateResult = extractFlexibleDate(rawText, referenceDate)
  let text = dateResult.cleanText

  // 1. Cek perintah Help
  if (/^(!help|help|bantuan|!menu|menu)$/i.test(text)) {
    return {
      type: 'HELP',
      serviceDate: dateResult.extractedDate,
      isBackdate: dateResult.isBackdate,
      rawText,
    }
  }

  // 2. Deteksi Pola Format B: Servis Selesai (Job + SN + HM)
  // Contoh: "PS2 A0816 200", "PS 500 C1023 500", "FGC A0816 50", "INSPEKSI A0816 320"
  const jobRegex = /^(PS\s*\d+|PS\s*\d{3,4}|FGC|INSPEKSI|BACKLOG|PM\s*\d*)\s+([a-zA-Z0-9.\-_]{3,30})\s+(\d+(?:[.,]\d+)?)$/i
  const jobMatch = text.match(jobRegex)
  if (jobMatch) {
    const rawJob = jobMatch[1].toUpperCase().replace(/\s+/g, '')
    const serialCandidate = jobMatch[2].trim().toUpperCase()
    const hmVal = Math.round(parseFloat(jobMatch[3].replace(',', '.')))
    return {
      type: 'SERVICE_DONE',
      job: rawJob,
      serialCandidate,
      hm: hmVal,
      serviceDate: dateResult.extractedDate,
      isBackdate: dateResult.isBackdate,
      rawText,
    }
  }

  // 3. Deteksi Pola Format A: Update HM Rutin
  // Pola: "A0816 200", "HM A0816 200", "HM 12345 1450"
  // Hilangkan prefix "HM" jika ada
  let textForHm = text
  if (/^HM\s+/i.test(textForHm)) {
    textForHm = textForHm.replace(/^HM\s+/i, '').trim()
  }

  // Cek format: [Serial] [Angka_HM]
  const hmPattern1 = /^([a-zA-Z0-9.\-_]{3,30})\s+(\d+(?:[.,]\d+)?)$/i
  const match1 = textForHm.match(hmPattern1)
  if (match1) {
    const serialCandidate = match1[1].trim().toUpperCase()
    const hmVal = Math.round(parseFloat(match1[2].replace(',', '.')))
    return {
      type: 'UPDATE_HM',
      serialCandidate,
      hm: hmVal,
      serviceDate: dateResult.extractedDate,
      isBackdate: dateResult.isBackdate,
      rawText,
    }
  }

  // Cek format terbalik jika diawali HM: "HM [Angka_HM] [Serial]"
  const hmPatternReverse = /^(\d+(?:[.,]\d+)?)\s+([a-zA-Z0-9.\-_]{3,30})$/i
  const matchRev = textForHm.match(hmPatternReverse)
  if (matchRev && /^HM\s+/i.test(text)) {
    const hmVal = Math.round(parseFloat(matchRev[1].replace(',', '.')))
    const serialCandidate = matchRev[2].trim().toUpperCase()
    return {
      type: 'UPDATE_HM',
      serialCandidate,
      hm: hmVal,
      serviceDate: dateResult.extractedDate,
      isBackdate: dateResult.isBackdate,
      rawText,
    }
  }

  return {
    type: 'UNKNOWN',
    serviceDate: dateResult.extractedDate,
    isBackdate: dateResult.isBackdate,
    rawText,
  }
}

/**
 * Mencocokkan input nomor seri dengan daftar unit di database cabang
 * Mendukung Exact Match dan Suffix Match (minimal 4 karakter) dengan pencegahan tabrakan (Collision Guard)
 */
export function matchUnitBySerialOrSuffix(
  units: Array<{ id: string; serial: string; model: string; customerId: string; [key: string]: any }>,
  candidate: string
): SuffixMatchResult {
  if (!candidate || !Array.isArray(units) || units.length === 0) {
    return { status: 'NOT_FOUND' }
  }

  const cleanCand = candidate.trim().toUpperCase()

  // 1. Prioritas Utama: Exact Match (persis sama)
  const exact = units.find((u) => {
    const s = String(u.serial || '').trim().toUpperCase()
    return s === cleanCand
  })
  if (exact) {
    return { status: 'EXACT', matchedUnit: exact }
  }

  // 2. Pencocokan Suffix (Akhiran) jika candidate minimal 4 karakter
  if (cleanCand.length < 4) {
    return { status: 'NOT_FOUND' }
  }

  const matches = units.filter((u) => {
    const s = String(u.serial || '').trim().toUpperCase()
    return s.endsWith(cleanCand)
  })

  if (matches.length === 1) {
    return { status: 'SUFFIX_UNIQUE', matchedUnit: matches[0] }
  }

  if (matches.length > 1) {
    return { status: 'COLLISION', collidedUnits: matches }
  }

  return { status: 'NOT_FOUND' }
}
