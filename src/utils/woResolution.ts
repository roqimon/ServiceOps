export interface WoTypeCatalogEntry {
  typeWo: string
  desc: string
  jenisWo: string
  maxDays: number
}

export interface WoResolutionRule extends WoTypeCatalogEntry {
  prefix: string
}

/**
 * Daftar resmi Type WO & masa aktif (Resolution dalam hari)
 * Diadaptasi dari tabel Master Type WO (35 kode standar).
 */
export const DEFAULT_WO_TYPE_CATALOG: WoTypeCatalogEntry[] = [
  { typeWo: 'CU01', desc: 'CU Service Order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'CU02', desc: 'CU Service Order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'CU03', desc: 'CU Maintenance Order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'CU04', desc: 'CU Maintenance Order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'PC01', desc: 'Project Code Unit', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'PM01', desc: 'Maintenance order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'PM02', desc: 'Maintenance order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'PM03', desc: 'Maintenance order/notification', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'PM04', desc: 'Refurbishment order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'PM05', desc: 'Calibration order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'PM06', desc: 'Capital investment order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'RO01', desc: 'Refurbishment Order Component PTA', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'SM01', desc: 'Service order', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'SM02', desc: 'Service order (with revenues)', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'SM03', desc: 'Repair service', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'SO01', desc: 'Delivery & Periodic Service', jenisWo: 'Warranty', maxDays: 7 },
  { typeWo: 'SO02', desc: 'Warranty Call & Internal Support', jenisWo: 'Warranty', maxDays: 7 },
  { typeWo: 'SO03', desc: 'Service Call', jenisWo: 'Service', maxDays: 14 },
  { typeWo: 'SO04', desc: 'Service Program', jenisWo: 'Service', maxDays: 14 },
  { typeWo: 'SO05', desc: 'Service OVH', jenisWo: 'Service', maxDays: 45 },
  { typeWo: 'SO06', desc: 'Service Fabrication', jenisWo: 'Service', maxDays: 14 },
  { typeWo: 'SO07', desc: 'Service Part', jenisWo: 'Service', maxDays: 14 },
  { typeWo: 'SO08', desc: 'Service Waranty', jenisWo: 'Service', maxDays: 14 },
  { typeWo: 'SO09', desc: 'Service Genset Installation', jenisWo: 'Service', maxDays: 14 },
  { typeWo: 'SO10', desc: 'Service Maintenance Contract', jenisWo: 'Service', maxDays: 14 },
  { typeWo: 'ZS01', desc: '[Busdev & Paddy] SR', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'ZS02', desc: '[Marketing] SR', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'ZS03', desc: '[Sales] SR', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'ZS04', desc: '[Parts] SR', jenisWo: 'Other', maxDays: 7 },
  { typeWo: 'ZWM1', desc: '[Marketing] Work Order', jenisWo: 'Asset', maxDays: 7 },
  { typeWo: 'ZWM2', desc: '[Marketing & Parts] Kanibal Order', jenisWo: 'Asset', maxDays: 7 },
  { typeWo: 'ZWR1', desc: 'Rental Preventive Maintenance', jenisWo: 'Rental', maxDays: 3 },
  { typeWo: 'ZWR2', desc: 'Rental Breakdown & Repair', jenisWo: 'Rental', maxDays: 7 },
  { typeWo: 'ZWR3', desc: 'Rental Pre Delivery', jenisWo: 'Rental', maxDays: 7 },
  { typeWo: 'ZWR4', desc: 'Rental Overhaul', jenisWo: 'Rental', maxDays: 45 },
]

/** Pemetaan default 2 digit awal nomor WO -> kode Type WO */
export const DEFAULT_WO_PREFIX_MAP: Record<string, string> = {
  '41': 'ZWR1',
  '42': 'ZWR2',
  '43': 'ZWR3',
  '44': 'ZWR2',
  '46': 'ZWM1',
  '60': 'SO01',
  '61': 'SO02',
  '62': 'SO03',
  '63': 'SO03',
  '64': 'SO05',
  '65': 'SO06',
  '66': 'SO04',
  '67': 'SO03',
  '68': 'SO09',
  '69': 'SO10',
}

const DEFAULT_CATALOG_MAP = new Map(DEFAULT_WO_TYPE_CATALOG.map((e) => [e.typeWo, e]))

function buildPrefixRules(
  catalog: WoTypeCatalogEntry[] = DEFAULT_WO_TYPE_CATALOG,
  prefixMap: Record<string, string> = DEFAULT_WO_PREFIX_MAP,
): Record<string, WoResolutionRule> {
  const byType = new Map(catalog.map((e) => [e.typeWo.toUpperCase(), e]))
  const out: Record<string, WoResolutionRule> = {}
  for (const [prefix, typeCode] of Object.entries(prefixMap)) {
    const entry = byType.get(typeCode.toUpperCase()) || DEFAULT_CATALOG_MAP.get(typeCode.toUpperCase())
    if (entry) {
      out[prefix] = { prefix, ...entry }
    }
  }
  return out
}

export const WO_PREFIX_RULES: Record<string, WoResolutionRule> = buildPrefixRules()

const DEFAULT_RULE: WoResolutionRule = {
  prefix: '-',
  typeWo: 'OTHER',
  desc: 'Other Work Order',
  jenisWo: 'Other',
  maxDays: 7,
}

export function getWoResolutionRule(
  woNumber: string,
  options?: {
    overrideTypeWo?: string | null
    catalog?: WoTypeCatalogEntry[]
    prefixMap?: Record<string, string>
  },
): WoResolutionRule {
  const cleanWo = (woNumber || '').trim()
  const prefix = cleanWo.slice(0, 2) || '-'
  const catalogList = options?.catalog && options.catalog.length > 0 ? options.catalog : DEFAULT_WO_TYPE_CATALOG
  const catalogByType = new Map(catalogList.map((e) => [e.typeWo.toUpperCase(), e]))

  const overrideCode = (options?.overrideTypeWo || '').trim().toUpperCase()
  if (overrideCode) {
    const matched = catalogByType.get(overrideCode) || DEFAULT_CATALOG_MAP.get(overrideCode)
    if (matched) {
      return { prefix, ...matched }
    }
  }

  const pMap = options?.prefixMap || DEFAULT_WO_PREFIX_MAP
  const mappedCode = pMap[prefix]
  if (mappedCode) {
    const matched = catalogByType.get(mappedCode.toUpperCase()) || DEFAULT_CATALOG_MAP.get(mappedCode.toUpperCase())
    if (matched) {
      return { prefix, ...matched }
    }
  }

  return DEFAULT_RULE
}

export type WoSlaStatus = 'OVERDUE' | 'WARNING' | 'OK' | 'CLOSED'

export function evaluateWoSla(
  ageDays: number,
  maxDays: number,
  woStatus = 'ACTIVE',
): {
  slaStatus: WoSlaStatus
  diffDays: number
} {
  const diffDays = maxDays - ageDays // negatif = sudah lewat berapa hari
  if (woStatus.toUpperCase() !== 'ACTIVE') {
    return { slaStatus: 'CLOSED', diffDays }
  }
  if (ageDays > maxDays) {
    return { slaStatus: 'OVERDUE', diffDays }
  }
  const warningWindow = maxDays <= 3 ? 1 : 2
  if (diffDays <= warningWindow) {
    return { slaStatus: 'WARNING', diffDays }
  }
  return { slaStatus: 'OK', diffDays }
}

export function calcAgeDays(dateStr: string | null | undefined, nowMs = Date.now()): number {
  if (!dateStr) return 0
  const normalized = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T')
  const parsed = Date.parse(normalized)
  if (Number.isNaN(parsed)) return 0
  const diffMs = Math.max(0, nowMs - parsed)
  return Math.floor(diffMs / (1000 * 60 * 60 * 24))
}

export interface PilotMechanicDef {
  canonical: string
  label: string
  aliases: string[]
}

export const PILOT_MECHANICS: PilotMechanicDef[] = [
  { canonical: 'ROHIM', label: 'Rohim', aliases: ['ROHIM'] },
  { canonical: 'WIRA ATMAJAYA', label: 'Wira Atmajaya', aliases: ['WIRA', 'WIRA ATMAJAYA', 'WIRA ADMAJAYA'] },
  { canonical: 'REZA YULIANSYAH', label: 'Reza Yuliansyah', aliases: ['REZA', 'REZA YULIANSYAH'] },
]

export function normalizeMechanicName(name: string | null | undefined): string {
  const upper = (name || '').trim().toUpperCase().replace(/\s+/g, ' ')
  if (!upper) return ''
  for (const pm of PILOT_MECHANICS) {
    if (pm.aliases.includes(upper)) return pm.canonical
  }
  return upper
}

export function formatMechanicDisplay(name: string | null | undefined): string {
  const norm = normalizeMechanicName(name)
  if (!norm) return 'Belum Di-assign'
  const pilot = PILOT_MECHANICS.find((p) => p.canonical === norm)
  if (pilot) return pilot.label
  return norm
    .toLowerCase()
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ')
}
