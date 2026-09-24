/**
 * Utility untuk Multi-Tag Smart Filter
 * Mendukung:
 * 1. Pemisah koma (,) sebagai AND (semua token harus cocok, urutan bebas)
 * 2. Kata 'or' / 'OR' / '|' sebagai OR di dalam satu token (misal: "SWP or WBS")
 * 3. Pencocokan substring fleksibel (misal: "plan" cocok dengan "planned")
 * 4. Mendukung seluruh ID dan field data
 */

export interface FilterToken {
  raw: string
  subTokens: string[]
}

/**
 * Mem-parse daftar chips dan pending text input menjadi struktur FilterToken[]
 */
export function parseFilterTokens(chips: string[] = [], pendingText: string = ''): FilterToken[] {
  const combined = [...chips]
  const pending = pendingText.trim()
  if (pending) {
    combined.push(pending)
  }

  return combined
    .map((item) => {
      const raw = item.trim()
      if (!raw) return null
      // Split berdasarkan kata 'or' / 'OR' atau tanda '|'
      const subTokens = raw
        .split(/\s+(?:or|OR)\s+|\s*\|\s*/i)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)

      if (subTokens.length === 0) return null
      return { raw, subTokens }
    })
    .filter((t): t is FilterToken => t !== null)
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

/**
 * Helper untuk menggabungkan berbagai ID, kode, dan field teks menjadi satu string pencarian
 */
export function buildSearchableText(...fields: (string | number | boolean | null | undefined)[]): string {
  return fields
    .filter((f) => f !== null && f !== undefined && f !== false && f !== '')
    .join(' ')
    .toLowerCase()
}
