/**
 * Customer Color System for ServiceOps
 * Provides consistent, high-contrast, accessible visual branding per customer across Calendar, Plans, & Modals.
 */

export interface CustomerTheme {
  id: string
  name: string
  accent: string // Primary vibrant color
  bgLight: string // Card background in light mode
  borderLight: string // Card border in light mode
  textLight: string // Text color in light mode
  bgDark: string // Card background in dark mode
  borderDark: string // Card border in dark mode
  textDark: string // Text color in dark mode
  badgeBg: string // Solid badge background
  badgeText: string // Solid badge text
  glow: string // Box-shadow glow
}

export const CUSTOMER_THEMES: CustomerTheme[] = [
  {
    id: 'blue',
    name: 'Royal Blue',
    accent: '#2563eb',
    bgLight: '#eff6ff',
    borderLight: '#bfdbfe',
    textLight: '#1e40af',
    bgDark: 'rgba(37, 99, 235, 0.16)',
    borderDark: 'rgba(59, 130, 246, 0.4)',
    textDark: '#93c5fd',
    badgeBg: '#2563eb',
    badgeText: '#ffffff',
    glow: 'rgba(37, 99, 235, 0.25)',
  },
  {
    id: 'emerald',
    name: 'Emerald Green',
    accent: '#059669',
    bgLight: '#ecfdf5',
    borderLight: '#a7f3d0',
    textLight: '#047857',
    bgDark: 'rgba(16, 185, 129, 0.16)',
    borderDark: 'rgba(52, 211, 153, 0.4)',
    textDark: '#6ee7b7',
    badgeBg: '#059669',
    badgeText: '#ffffff',
    glow: 'rgba(5, 150, 105, 0.25)',
  },
  {
    id: 'indigo',
    name: 'Deep Indigo',
    accent: '#4f46e5',
    bgLight: '#eef2ff',
    borderLight: '#c7d2fe',
    textLight: '#3730a3',
    bgDark: 'rgba(79, 70, 229, 0.16)',
    borderDark: 'rgba(129, 140, 248, 0.4)',
    textDark: '#a5b4fc',
    badgeBg: '#4f46e5',
    badgeText: '#ffffff',
    glow: 'rgba(79, 70, 229, 0.25)',
  },
  {
    id: 'amber',
    name: 'Golden Amber',
    accent: '#d97706',
    bgLight: '#fffbeb',
    borderLight: '#fde68a',
    textLight: '#92400e',
    bgDark: 'rgba(217, 119, 6, 0.16)',
    borderDark: 'rgba(251, 191, 36, 0.4)',
    textDark: '#fcd34d',
    badgeBg: '#d97706',
    badgeText: '#ffffff',
    glow: 'rgba(217, 119, 6, 0.25)',
  },
  {
    id: 'violet',
    name: 'Vibrant Violet',
    accent: '#7c3aed',
    bgLight: '#f5f3ff',
    borderLight: '#ddd6fe',
    textLight: '#5b21b6',
    bgDark: 'rgba(124, 58, 237, 0.16)',
    borderDark: 'rgba(167, 139, 250, 0.4)',
    textDark: '#c4b5fd',
    badgeBg: '#7c3aed',
    badgeText: '#ffffff',
    glow: 'rgba(124, 58, 237, 0.25)',
  },
  {
    id: 'rose',
    name: 'Rose Crimson',
    accent: '#e11d48',
    bgLight: '#fff1f2',
    borderLight: '#fecdd3',
    textLight: '#9f1239',
    bgDark: 'rgba(225, 29, 72, 0.16)',
    borderDark: 'rgba(251, 113, 133, 0.4)',
    textDark: '#fda4af',
    badgeBg: '#e11d48',
    badgeText: '#ffffff',
    glow: 'rgba(225, 29, 72, 0.25)',
  },
  {
    id: 'teal',
    name: 'Modern Teal',
    accent: '#0d9488',
    bgLight: '#f0fdfa',
    borderLight: '#99f6e4',
    textLight: '#0f766e',
    bgDark: 'rgba(13, 148, 136, 0.16)',
    borderDark: 'rgba(45, 212, 191, 0.4)',
    textDark: '#5eead4',
    badgeBg: '#0d9488',
    badgeText: '#ffffff',
    glow: 'rgba(13, 148, 136, 0.25)',
  },
  {
    id: 'orange',
    name: 'Warm Orange',
    accent: '#ea580c',
    bgLight: '#fff7ed',
    borderLight: '#fed7aa',
    textLight: '#9a3412',
    bgDark: 'rgba(234, 88, 12, 0.16)',
    borderDark: 'rgba(251, 146, 60, 0.4)',
    textDark: '#fdba74',
    badgeBg: '#ea580c',
    badgeText: '#ffffff',
    glow: 'rgba(234, 88, 12, 0.25)',
  },
  {
    id: 'cyan',
    name: 'Electric Cyan',
    accent: '#0891b2',
    bgLight: '#ecfeff',
    borderLight: '#a5f3fc',
    textLight: '#155e75',
    bgDark: 'rgba(8, 145, 178, 0.16)',
    borderDark: 'rgba(34, 211, 238, 0.4)',
    textDark: '#67e8f9',
    badgeBg: '#0891b2',
    badgeText: '#ffffff',
    glow: 'rgba(8, 145, 178, 0.25)',
  },
  {
    id: 'fuchsia',
    name: 'Fuchsia Glow',
    accent: '#c026d3',
    bgLight: '#fdf4ff',
    borderLight: '#f5d0fe',
    textLight: '#86198f',
    bgDark: 'rgba(192, 38, 211, 0.16)',
    borderDark: 'rgba(232, 121, 249, 0.4)',
    textDark: '#f0abfc',
    badgeBg: '#c026d3',
    badgeText: '#ffffff',
    glow: 'rgba(192, 38, 211, 0.25)',
  },
  {
    id: 'lime',
    name: 'Fresh Lime',
    accent: '#65a30d',
    bgLight: '#f7fee7',
    borderLight: '#d9f99d',
    textLight: '#3f6212',
    bgDark: 'rgba(101, 163, 13, 0.16)',
    borderDark: 'rgba(163, 230, 53, 0.4)',
    textDark: '#bef264',
    badgeBg: '#65a30d',
    badgeText: '#ffffff',
    glow: 'rgba(101, 163, 13, 0.25)',
  },
  {
    id: 'purple',
    name: 'Rich Purple',
    accent: '#9333ea',
    bgLight: '#faf5ff',
    borderLight: '#e9d5ff',
    textLight: '#581c87',
    bgDark: 'rgba(147, 51, 234, 0.16)',
    borderDark: 'rgba(192, 132, 252, 0.4)',
    textDark: '#d8b4fe',
    badgeBg: '#9333ea',
    badgeText: '#ffffff',
    glow: 'rgba(147, 51, 234, 0.25)',
  },
  {
    id: 'sky',
    name: 'Sky Blue',
    accent: '#0284c7',
    bgLight: '#f0f9ff',
    borderLight: '#bae6fd',
    textLight: '#075985',
    bgDark: 'rgba(2, 132, 199, 0.16)',
    borderDark: 'rgba(56, 189, 248, 0.4)',
    textDark: '#7dd3fc',
    badgeBg: '#0284c7',
    badgeText: '#ffffff',
    glow: 'rgba(2, 132, 199, 0.25)',
  },
  {
    id: 'pink',
    name: 'Neon Pink',
    accent: '#db2777',
    bgLight: '#fdf2f8',
    borderLight: '#fbcfe8',
    textLight: '#9d174d',
    bgDark: 'rgba(219, 39, 119, 0.16)',
    borderDark: 'rgba(244, 114, 182, 0.4)',
    textDark: '#f472b6',
    badgeBg: '#db2777',
    badgeText: '#ffffff',
    glow: 'rgba(219, 39, 119, 0.25)',
  },
]

function hashString(str: string): number {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

const ENTERPRISE_CUSTOMER_THEMES: Record<string, number> = {
  'PT UNITED TRACTORS TBK': 0, // Royal Blue
  'PT ANTAREJA MAHADA MAKMUR': 2, // Deep Indigo
  'PT PINANG WITMAS SEJATI': 7, // Warm Orange
  'PT KIRANA MUSI PERSADA': 8, // Electric Cyan
  'PT ALAM KARYA SEJAHTERA AKS': 1, // Emerald Green
  'PT AGRO MAKMUR ABADI': 10, // Fresh Lime
  'PT STEELINDO WAHANA PERKASA': 5, // Rose Crimson
  'PT HINDOLI': 6, // Modern Teal
  'PT KENCANA SAWIT INDONESIA': 4, // Vibrant Violet
}

export function getCustomerTheme(customerIdOrName?: string): CustomerTheme {
  if (!customerIdOrName || customerIdOrName === '—' || customerIdOrName === '?') {
    return CUSTOMER_THEMES[0]
  }

  const clean = customerIdOrName.trim().toUpperCase()
  if (ENTERPRISE_CUSTOMER_THEMES[clean] !== undefined) {
    return CUSTOMER_THEMES[ENTERPRISE_CUSTOMER_THEMES[clean]]
  }

  const index = hashString(clean) % CUSTOMER_THEMES.length
  return CUSTOMER_THEMES[index]
}

export const KNOWN_CUSTOMER_CODES: Record<string, string> = {
  'PT STEELINDO WAHANA PERKASA': 'SWP',
  'STEELINDO WAHANA PERKASA': 'SWP',
  'PT ALAM KARYA SEJAHTERA AKS': 'AKS',
  'PT ALAM KARYA SEJAHTERA': 'AKS',
  'ALAM KARYA SEJAHTERA': 'AKS',
  'PT ANTAREJA MAHADA MAKMUR': 'AMM',
  'ANTAREJA MAHADA MAKMUR': 'AMM',
  'PT UNITED TRACTORS TBK': 'UTT',
  'UNITED TRACTORS TBK': 'UTT',
  'PT UNITED TRACTORS': 'UTT',
  'UNITED TRACTORS': 'UTT',
  'PT PINANG WITMAS SEJATI': 'PWS',
  'PINANG WITMAS SEJATI': 'PWS',
  'PT KIRANA MUSI PERSADA': 'KMP',
  'KIRANA MUSI PERSADA': 'KMP',
  'PT AGRO MAKMUR ABADI': 'AMA',
  'AGRO MAKMUR ABADI': 'AMA',
  'PT KENCANA SAWIT INDONESIA': 'KSI',
  'KENCANA SAWIT INDONESIA': 'KSI',
  'PT HINDOLI': 'HIN',
  'HINDOLI': 'HIN',
  'PT BULUH CAWANG PLANTATIONS': 'BCP',
  'BULUH CAWANG PLANTATIONS': 'BCP',
  'PT TANIA SELATAN': 'TSL',
  'TANIA SELATAN': 'TSL',
  'PT ANSAF INTI RESOURCES': 'AIR',
  'ANSAF INTI RESOURCES': 'AIR',
  'PT PRIMA LAYANAN NIAGA SUKU CADANG': 'PLN',
  'PRIMA LAYANAN NIAGA SUKU CADANG': 'PLN',
  'PT MUTIARA BUNDA INDAH': 'MBI',
  'MUTIARA BUNDA INDAH': 'MBI',
  'PT BUKIT ASAM TBK': 'PTB',
  'PT BUKIT ASAM': 'PTB',
  'BUKIT ASAM': 'PTB',
  'PT TANJUNG ENIM LESTARI': 'TEL',
  'TANJUNG ENIM LESTARI': 'TEL',
  'PT PUPUK SRIWIDJAJA': 'PSR',
  'PUPUK SRIWIDJAJA': 'PSR',
  'PT SEMEN BATURAJA': 'SMB',
  'SEMEN BATURAJA': 'SMB',
  'PT KERETA API LOGISTIK': 'KAL',
  'PT. KERETA API LOGISTIK': 'KAL',
  'KERETA API LOGISTIK': 'KAL',
  'PT SINERGI PROPERTI PRATAMA': 'SPP',
  'PT. SINERGI PROPERTI PRATAMA': 'SPP',
  'SINERGI PROPERTI PRATAMA': 'SPP',
  'CV SEJAHTERA KARYA TEBU': 'SKT',
  'SEJAHTERA KARYA TEBU': 'SKT',
  'TARA BINTANG PERMAI': 'TBP',
  'AGUNG PRATAMA LAMPUNG': 'APL',
  'PT WAHANA BARATAMA MINING': 'WBM',
  'WAHANA BARATAMA MINING': 'WBM',
  'PT MITRA ENERGI BATU HITAM': 'MEB',
  'MITRA ENERGI BATU HITAM': 'MEB',
  'PT TRIBUANA GASINDO': 'TBG',
  'TRIBUANA GASINDO': 'TBG',
  'PT SUMATERA PRIMA FIBREBOARD': 'SPF',
  'SUMATERA PRIMA FIBREBOARD': 'SPF',
  'PT BINA PERTIWI': 'BIN',
  'BINA PERTIWI': 'BIN',
}

/**
 * Automatically generates a high-quality 3-digit abbreviation code for any customer name.
 * Works seamlessly for:
 * 1. Predefined enterprise customers (SWP, AMM, UTT, PWS, AKS, etc.)
 * 2. Any newly uploaded / imported customer from Excel/CSV/SAP
 * 3. Parenthesized / bracketed customer aliases like "(BUMA)" or "[KAL]"
 * 4. Multi-word companies (takes 1st letter of first 3 words -> AMM, BCP, SKT, etc.)
 * 5. Two-word companies (e.g. TANIA SELATAN -> TSL)
 * 6. Single-word companies (e.g. HINDOLI -> HIN)
 */
export function getCustomerCode(name?: string, customCode?: string): string {
  // If a valid custom code is already provided and is not a generic placeholder
  if (customCode && customCode.trim() && !/^CUST-\d+$/i.test(customCode.trim())) {
    return customCode.trim().slice(0, 5).toUpperCase()
  }

  if (!name || name === '—' || name === '?') return 'CUS'
  let clean = name.trim().toUpperCase().replace(/\s+/g, ' ')

  // 1. Check known enterprise dictionary first
  if (KNOWN_CUSTOMER_CODES[clean]) {
    return KNOWN_CUSTOMER_CODES[clean]
  }
  for (const [key, code] of Object.entries(KNOWN_CUSTOMER_CODES)) {
    if (clean === key || clean.includes(key) || key.includes(clean)) {
      return code
    }
  }

  // 2. Explicit bracketed/parenthesized abbreviation e.g. (AKS), [SWP], (BUMA)
  const bracketMatch = clean.match(/[\(\[\{]([A-Z0-9]{2,5})[\)\]\}]/)
  if (bracketMatch && !['TBK', 'LTD', 'INC', 'CORP'].includes(bracketMatch[1])) {
    return bracketMatch[1].slice(0, 4)
  }

  // 3. Clean legal entities & noise prefixes & suffixes
  clean = clean
    .replace(/^(\(?(PT|CV|UD|PD|KOP|KOPERASI|KOPKAR|YAYASAN|PERUM|PERSERO)\.?\)?)\s+/gi, '')
    .replace(/^(\(?(PT|CV|UD|PD)\.?\)?)\s+/gi, '')
    .replace(/\b(TBK|PERSERO|LTD|INC|CORP|LLC)\.?$/gi, '')
    .replace(/[\(\)\[\]\{\}]/g, ' ')
    .trim()

  // 4. Trailing acronym check ONLY if it matches initials of previous words (e.g. 'ALAM KARYA SEJAHTERA AKS')
  const trailingMatch = clean.match(/\b([A-Z]{2,4})$/)
  if (trailingMatch) {
    const candidate = trailingMatch[1]
    const before = clean.slice(0, clean.length - candidate.length).trim()
    if (before.length > 3) {
      const bWords = before.split(/\s+/).filter(Boolean)
      const bInitials = bWords.map((w) => w[0]).join('')
      if (candidate === bInitials || candidate === bInitials.slice(0, candidate.length)) {
        return candidate
      }
    }
  }

  // 5. Split words, filter out conjunctions
  const rawWords = clean.split(/\s+/).filter(Boolean)
  const words = rawWords.filter((w) => !['DAN', 'AND', '&', 'OF', 'THE'].includes(w))
  const effectiveWords = words.length > 0 ? words : rawWords

  // Case A: 3 or more words -> First letter of first 3 words
  if (effectiveWords.length >= 3) {
    return (effectiveWords[0][0] + effectiveWords[1][0] + effectiveWords[2][0]).toUpperCase()
  }

  // Case B: Exactly 2 words -> First letter of W1 + First letter of W2 + 1 consonant of W2
  if (effectiveWords.length === 2) {
    const w1 = effectiveWords[0]
    const w2 = effectiveWords[1]
    const w2Consonants = w2.slice(1).replace(/[AEIOU]/gi, '')
    if (w2Consonants.length > 0) {
      return (w1[0] + w2[0] + w2Consonants[0]).toUpperCase()
    }
    return (w1.slice(0, 2) + w2[0]).toUpperCase()
  }

  // Case C: Exactly 1 word -> First 3 letters
  if (effectiveWords.length === 1) {
    const w = effectiveWords[0]
    if (w.length >= 3) return w.slice(0, 3).toUpperCase()
    return (w + 'XX').slice(0, 3).toUpperCase()
  }

  return 'CUS'
}

export function getCustomerInitials(name?: string): string {
  return getCustomerCode(name)
}

export function getCustomerShortName(name?: string): string {
  if (!name || name === '—' || name === '?') return 'Customer'
  const cleaned = name.replace(/^(PT|CV|UD|YAYASAN)\.?\s+/i, '').replace(/\s+TBK\.?$/i, '').trim()
  return cleaned
}

export const KNOWN_CUSTOMER_ALIASES: Record<string, string[]> = {
  'PT STEELINDO WAHANA PERKASA': ['SWP', 'STEELINDO'],
  'PT ALAM KARYA SEJAHTERA': ['AKS', 'ALAM KARYA'],
  'PT ANTAREJA MAHADA MAKMUR': ['AMM', 'ANTAREJA'],
  'PT UNITED TRACTORS TBK': ['UT', 'UTT', 'UNITED TRACTORS'],
  'PT PINANG WITMAS SEJATI': ['PWS', 'PINANG WITMAS'],
  'PT KIRANA MUSI PERSADA': ['KMP', 'KIRANA MUSI'],
  'PT AGRO MAKMUR ABADI': ['AMA', 'AGRO MAKMUR'],
  'PT KENCANA SAWIT INDONESIA': ['KSI', 'KENCANA SAWIT'],
  'PT HINDOLI': ['HIN', 'HINDOLI', 'CARGILL'],
  'PT BUKIT ASAM TBK': ['PTBA', 'BA', 'BUKIT ASAM'],
  'PT TANJUNG ENIM LESTARI': ['TEL', 'TEL PP'],
  'PT PUPUK SRIWIDJAJA': ['PUSRI', 'PUPUK'],
  'PT SEMEN BATURAJA': ['SMBR', 'BATURAJA'],
}

export function getCustomerAliases(name?: string): string[] {
  if (!name) return []
  const clean = name.trim().toUpperCase()
  const code = getCustomerCode(name)
  const initials = getCustomerInitials(name)
  const shortName = getCustomerShortName(name)
  const known = KNOWN_CUSTOMER_ALIASES[clean] || []
  return Array.from(new Set([code, initials, shortName, ...known, clean])).filter(Boolean)
}