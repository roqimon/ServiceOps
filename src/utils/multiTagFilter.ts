/**
 * Utility untuk Multi-Tag Smart Filter
 * Mendukung:
 * 1. Pemisah koma (,) atau spasi ( ) sebagai AND antar kriteria/kata
 * 2. Kata 'or' / 'OR' / '|' sebagai OR di antara opsi pencarian (misal: "Swp, plan, PS2 or PS3")
 * 3. Tanda kutip ("..." atau '...') untuk mempertahankan frasa yang mengandung spasi
 * 4. Pencocokan substring fleksibel dan case-insensitive
 * 5. Deep-flattening untuk array field dan ID
 */

export interface FilterToken {
  raw: string
  subTokens: string[]
}

export type SearchableField =
  | string
  | number
  | boolean
  | null
  | undefined
  | SearchableField[]

function cleanQuote(str: string): string {
  const trimmed = str.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function isOrOperator(word: string): boolean {
  const w = word.trim().toLowerCase()
  return w === 'or' || w === '|' || w === '||'
}

function splitWords(clause: string): string[] {
  const words: string[] = []
  const regex = /"([^"]+)"|'([^']+)'|(\S+)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(clause)) !== null) {
    const val = match[1] || match[2] || match[3]
    if (val && val.trim()) {
      words.push(val.trim())
    }
  }
  return words
}

/**
 * Mem-parse string query (baik dengan koma, spasi, atau 'or') menjadi FilterToken[]
 */
export function parseQueryString(input: string): FilterToken[] {
  if (!input || !input.trim()) return []

  // Split berdasarkan tanda koma di luar tanda kutip
  const clauses: string[] = []
  let current = ''
  let inQuote: string | null = null

  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if ((c === '"' || c === "'") && (inQuote === null || inQuote === c)) {
      inQuote = inQuote === null ? c : null
      current += c
    } else if (c === ',' && inQuote === null) {
      if (current.trim()) clauses.push(current.trim())
      current = ''
    } else {
      current += c
    }
  }
  if (current.trim()) clauses.push(current.trim())

  const tokens: FilterToken[] = []

  for (const clause of clauses) {
    const words = splitWords(clause)
    let i = 0
    while (i < words.length) {
      const w = cleanQuote(words[i])
      if (isOrOperator(w)) {
        i++
        continue
      }

      const currentGroup: string[] = [w]
      while (i + 1 < words.length && isOrOperator(words[i + 1])) {
        if (i + 2 < words.length && !isOrOperator(words[i + 2])) {
          currentGroup.push(cleanQuote(words[i + 2]))
          i += 2
        } else {
          i += 1
          break
        }
      }

      const expandedSubs: string[] = []
      for (const item of currentGroup) {
        const subs = item.split(/\s*\|\s*/).map((s) => s.trim().toLowerCase()).filter(Boolean)
        expandedSubs.push(...subs)
      }

      if (expandedSubs.length > 0) {
        tokens.push({
          raw: currentGroup.join(' or '),
          subTokens: expandedSubs,
        })
      }
      i++
    }
  }

  return tokens
}

/**
 * Mem-parse daftar chips dan pending text input menjadi struktur FilterToken[]
 */
export function parseFilterTokens(chips: string[] = [], pendingText: string = ''): FilterToken[] {
  const tokens: FilterToken[] = []

  // Parse chips yang sudah di-commit
  for (const chip of chips) {
    if (!chip || !chip.trim()) continue
    tokens.push(...parseQueryString(chip))
  }

  // Parse pending text yang sedang diketik
  if (pendingText && pendingText.trim()) {
    tokens.push(...parseQueryString(pendingText))
  }

  return tokens
}

/**
 * Mencocokkan string data dengan kumpulan token filter.
 * - Antar token: AND (setiap token wajib cocok)
 * - Di dalam token (jika ada 'or'): OR (salah satu sub-token cukup cocok)
 */
export function matchesFilterTokens(searchableText: string, tokens: FilterToken[]): boolean {
  if (!tokens || tokens.length === 0) return true
  const lower = (searchableText || '').toLowerCase()

  return tokens.every((token) => {
    return token.subTokens.some((sub) => lower.includes(sub))
  })
}

const MONTH_NAMES_EXPAND: Record<number, string> = {
  1: 'januari jan january 01',
  2: 'februari feb february 02',
  3: 'maret mar march 03',
  4: 'april apr 04',
  5: 'mei may 05',
  6: 'juni jun june 06',
  7: 'juli jul july 07',
  8: 'agustus agu aug august 08',
  9: 'september sep 09',
  10: 'oktober okt oct october 10',
  11: 'november nov 11',
  12: 'desember des dec december 12',
}

/**
 * Helper untuk menggabungkan berbagai ID, kode, dan field teks (termasuk array) menjadi satu string pencarian
 */
export function buildSearchableText(...fields: SearchableField[]): string {
  const parts: string[] = []

  function collect(item: SearchableField) {
    if (item === null || item === undefined || item === false || item === '') return
    if (Array.isArray(item)) {
      for (const sub of item) {
        collect(sub)
      }
    } else {
      const s = String(item)
      parts.push(s)
      // Jika string berupa atau mengandung tanggal YYYY-MM-DD atau YYYY-MM
      const dateMatch = /\b(\d{4})-(\d{2})(?:-\d{2})?\b/.exec(s)
      if (dateMatch) {
        const y = dateMatch[1]
        const m = parseInt(dateMatch[2], 10)
        parts.push(y)
        if (MONTH_NAMES_EXPAND[m]) {
          parts.push(MONTH_NAMES_EXPAND[m])
        }
      }
    }
  }

  for (const field of fields) {
    collect(field)
  }

  return parts.join(' ').toLowerCase()
}

export function getPlanStatusSynonyms(statusKey?: string | null): string {
  if (!statusKey) return ''
  switch (statusKey.toLowerCase()) {
    case 'overdue':
      return 'overdue terlambat lewat jatuh tempo telat'
    case 'planned':
      return 'planned terjadwal rencana'
    case 'in-progress':
    case 'in progress':
      return 'in-progress in progress berjalan proses berlangsung'
    case 'done':
      return 'done selesai tuntas'
    default:
      return statusKey
  }
}

export function getReadinessSynonyms(readinessKey?: string | null): string {
  if (!readinessKey) return ''
  switch (readinessKey.toLowerCase()) {
    case 'ready':
      return 'ready siap lengkap'
    case 'partial':
      return 'partial sebagian separuh'
    case 'not-ready':
    case 'not ready':
      return 'not-ready not ready belum siap kosong indent'
    case 'by-customer':
    case 'by customer':
      return 'by-customer by customer customer pelanggan'
    default:
      return readinessKey
  }
}

export function getUnitStatusSynonyms(status?: string | null): string {
  if (!status) return 'active aktif jalan operasi'
  switch (status.toLowerCase()) {
    case 'active':
      return 'active aktif jalan operasi'
    case 'breakdown':
      return 'breakdown rusak mati bd'
    case 'standby':
      return 'standby siaga cadangan'
    case 'maintenance':
      return 'maintenance perawatan servis'
    default:
      return status
  }
}
