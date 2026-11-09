import rawPrices from '../data/partPrices.json'

const priceMap: Record<string, number> = rawPrices as Record<string, number>

/**
 * Normalizes a part number / material code by removing spaces, dashes, dots, and converting to uppercase.
 */
export function normalizeMaterial(code: string | undefined | null): string {
  if (!code) return ''
  return String(code).trim().replace(/[\s\-\.]/g, '').toUpperCase()
}

/**
 * Lookup part retail price by material code or alternate ITC code.
 * Returns 0 if not found.
 */
export function getPartPrice(material?: string, itc?: string): number {
  if (!material && !itc) return 0
  const normMat = normalizeMaterial(material)
  if (normMat && priceMap[normMat] !== undefined) {
    return priceMap[normMat]
  }
  if (itc) {
    const normItc = normalizeMaterial(itc)
    if (normItc && priceMap[normItc] !== undefined) {
      return priceMap[normItc]
    }
  }
  return 0
}
