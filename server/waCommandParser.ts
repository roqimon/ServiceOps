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

  // 1. Cek perintah Help / Bantuan
  if (/^(!help|help|bantuan|!menu|menu|\?|halo|p|info)$/i.test(text)) {
    return {
      type: 'HELP',
      serviceDate: dateResult.extractedDate,
      isBackdate: dateResult.isBackdate,
      rawText,
    }
  }

  // 2. Ekstraksi Token Job Servis (jika ada di posisi mana pun: depan, tengah, belakang)
  // Contoh: PS2, PS 500, PS-250, FGC, INSPEKSI, BACKLOG
  let detectedJob: string | undefined = undefined
  const jobRegex = /\b(PS\s*\d{1,4}|FGC|INSPEKSI|BACKLOG|PM\s*\d*)\b/i
  const jobMatch = text.match(jobRegex)
  if (jobMatch) {
    detectedJob = jobMatch[1].toUpperCase().replace(/\s+/g, '')
    // Hilangkan token job dari teks
    text = text.replace(jobMatch[0], ' ').trim()
  }

  // 3. Bersihkan label "HM", "HM:", "HM=" jika ada
  text = text.replace(/\bHM\s*[:=]?\s*/gi, ' ').trim()

  // 4. Pisahkan sisa token (SN dan HM)
  const tokens = text.split(/\s+/).filter(Boolean)

  if (tokens.length >= 2) {
    let serialCandidate: string | undefined = undefined
    let hmVal: number | undefined = undefined

    // Cek apakah salah satu token memiliki huruf (pasti SN)
    const tokenHasLetter = (t: string) => /[a-zA-Z]/.test(t)
    const tokenIsPureNumber = (t: string) => /^\d+(?:[.,]\d+)?$/.test(t)

    if (tokenHasLetter(tokens[0]) && tokenIsPureNumber(tokens[1])) {
      serialCandidate = tokens[0]
      hmVal = Math.round(parseFloat(tokens[1].replace(',', '.')))
    } else if (tokenIsPureNumber(tokens[0]) && tokenHasLetter(tokens[1])) {
      hmVal = Math.round(parseFloat(tokens[0].replace(',', '.')))
      serialCandidate = tokens[1]
    } else if (tokenIsPureNumber(tokens[0]) && tokenIsPureNumber(tokens[1])) {
      // Jika keduanya angka (misal "12345 200" atau "200 12345"):
      // Asumsi default: SN di depan, HM di belakang (kecuali token 1 < 1000 dan token 2 >= 1000)
      const num0 = parseFloat(tokens[0])
      const num1 = parseFloat(tokens[1])
      if (num0 < 1000 && num1 >= 1000 && tokens[1].length >= 5) {
        // Misal: "200 140863" -> HM 200, SN 140863
        hmVal = Math.round(num0)
        serialCandidate = tokens[1]
      } else {
        // Standar: "12345 200" -> SN 12345, HM 200
        serialCandidate = tokens[0]
        hmVal = Math.round(num1)
      }
    }

    if (serialCandidate && hmVal !== undefined && !isNaN(hmVal)) {
      return {
        type: detectedJob ? 'SERVICE_DONE' : 'UPDATE_HM',
        job: detectedJob,
        serialCandidate: serialCandidate.toUpperCase(),
        hm: hmVal,
        serviceDate: dateResult.extractedDate,
        isBackdate: dateResult.isBackdate,
        rawText,
      }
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
