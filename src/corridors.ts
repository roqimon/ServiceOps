/**
 * Corridor Route Definitions & Google Maps Synchronization
 * Supports South Sumatra routes (Jalintim, Jalinsum, Sekayu, Lampung, Bangka, Belitung)
 * with multi-stop waypoint optimization and Google Maps URL generation.
 */

import type { DB, ServicePlan } from './types'
import { customerName } from './selectors'
import { getAreaZoneOfPlan } from './rules'

export interface RouteStop {
  id: string
  name: string
  zone: string
  kmFromHub: number // KM distance from SDP Palembang Hub
  mapsQuery: string // Google Maps search keyword / coordinates
  customerMatch?: string[] // Customer names commonly at this stop
}

export interface RouteCorridor {
  id: string
  name: string
  shortName: string
  roadName: string // e.g. 'Jl. Palembang - Jambi (Jalintim / Lintas Timur)'
  color: string
  bgLight: string
  borderLight: string
  origin: string
  stops: RouteStop[]
  zones: string[]
}

export const SDP_PALEMBANG_HUB = 'PT Bina Pertiwi Site / Depo Palembang, Jl. Soekarno-Hatta, Palembang'

export const ROUTE_CORRIDORS: RouteCorridor[] = [
  {
    id: 'jalintim',
    name: 'Koridor Jalintim (Palembang ➔ Betung ➔ Sungai Lilin ➔ Bayung Lencir)',
    shortName: 'Koridor Jalintim (Muba Utara)',
    roadName: 'Jl. Raya Palembang - Jambi (Jalan Lintas Timur Sumatera)',
    color: '#0284c7', // Sky Blue
    bgLight: 'rgba(2, 132, 199, 0.12)',
    borderLight: 'rgba(2, 132, 199, 0.35)',
    origin: SDP_PALEMBANG_HUB,
    zones: ['Zona Palembang', 'Zona Betung', 'Zona Sungai Lilin', 'Zona Bayung Lencir'],
    stops: [
      {
        id: 'stop_plb',
        name: 'SDP Hub Palembang',
        zone: 'Zona Palembang',
        kmFromHub: 0,
        mapsQuery: SDP_PALEMBANG_HUB,
        customerMatch: ['PT UNITED TRACTORS TBK'],
      },
      {
        id: 'stop_pkl',
        name: 'Pangkalan Balai',
        zone: 'Zona Palembang',
        kmFromHub: 45,
        mapsQuery: 'Pangkalan Balai, Banyuasin, Sumatera Selatan',
      },
      {
        id: 'stop_btg',
        name: 'Betung (Simpang Sekayu)',
        zone: 'Zona Betung',
        kmFromHub: 66,
        mapsQuery: 'Betung, Banyuasin, Sumatera Selatan',
      },
      {
        id: 'stop_sgl',
        name: 'Sungai Lilin (Hindoli / Cargill)',
        zone: 'Zona Sungai Lilin',
        kmFromHub: 115,
        mapsQuery: 'PT Hindoli Sungai Lilin, Musi Banyuasin, Sumatera Selatan',
        customerMatch: ['PT HINDOLI'],
      },
      {
        id: 'stop_tkj',
        name: 'Tungkal Jaya',
        zone: 'Zona Sungai Lilin',
        kmFromHub: 150,
        mapsQuery: 'Tungkal Jaya, Musi Banyuasin, Sumatera Selatan',
      },
      {
        id: 'stop_byl',
        name: 'Bayung Lencir (Pinang Witmas)',
        zone: 'Zona Bayung Lencir',
        kmFromHub: 210,
        mapsQuery: 'PT Pinang Witmas Sejati, Bayung Lencir, Musi Banyuasin',
        customerMatch: ['PT PINANG WITMAS SEJATI'],
      },
    ],
  },
  {
    id: 'jalinsum',
    name: 'Koridor Jalinsum (Palembang ➔ Prabumulih ➔ Muara Enim ➔ Lahat)',
    shortName: 'Koridor Jalinsum (Enim / Lahat)',
    roadName: 'Jl. Lintas Tengah Sumatera (Palembang - Prabumulih - Muara Enim)',
    color: '#d97706', // Amber Orange
    bgLight: 'rgba(217, 119, 6, 0.12)',
    borderLight: 'rgba(217, 119, 6, 0.35)',
    origin: SDP_PALEMBANG_HUB,
    zones: ['Zona Palembang', 'Zona Prabumulih', 'Zona Muara Enim', 'Zona Lahat', 'Zona Pali'],
    stops: [
      {
        id: 'stop_plb_2',
        name: 'SDP Hub Palembang',
        zone: 'Zona Palembang',
        kmFromHub: 0,
        mapsQuery: SDP_PALEMBANG_HUB,
      },
      {
        id: 'stop_idr',
        name: 'Indralaya (Tol Simpang Indralaya)',
        zone: 'Zona Palembang',
        kmFromHub: 32,
        mapsQuery: 'Indralaya, Ogan Ilir, Sumatera Selatan',
      },
      {
        id: 'stop_pbm',
        name: 'Prabumulih',
        zone: 'Zona Prabumulih',
        kmFromHub: 95,
        mapsQuery: 'Kota Prabumulih, Sumatera Selatan',
      },
      {
        id: 'stop_mre',
        name: 'Muara Enim (Antareja Mahada / Bukit Asam)',
        zone: 'Zona Muara Enim',
        kmFromHub: 140,
        mapsQuery: 'PT Antareja Mahada Makmur, Muara Enim, Sumatera Selatan',
        customerMatch: ['PT ANTAREJA MAHADA MAKMUR'],
      },
      {
        id: 'stop_tje',
        name: 'Tanjung Enim / Lahat',
        zone: 'Zona Lahat',
        kmFromHub: 175,
        mapsQuery: 'Tanjung Enim, Muara Enim, Sumatera Selatan',
      },
    ],
  },
  {
    id: 'sekayu',
    name: 'Koridor Sekayu (Palembang ➔ Betung ➔ Sekayu ➔ Babat Toman)',
    shortName: 'Koridor Sekayu (Muba Tengah)',
    roadName: 'Jl. Sekayu - Betung (Musi Banyuasin Barat)',
    color: '#059669', // Emerald Green
    bgLight: 'rgba(5, 150, 105, 0.12)',
    borderLight: 'rgba(5, 150, 105, 0.35)',
    origin: SDP_PALEMBANG_HUB,
    zones: ['Zona Palembang', 'Zona Betung', 'Zona Sekayu', 'Zona Lubuk Linggau'],
    stops: [
      {
        id: 'stop_plb_3',
        name: 'SDP Hub Palembang',
        zone: 'Zona Palembang',
        kmFromHub: 0,
        mapsQuery: SDP_PALEMBANG_HUB,
      },
      {
        id: 'stop_btg_2',
        name: 'Simpang Betung',
        zone: 'Zona Betung',
        kmFromHub: 66,
        mapsQuery: 'Betung, Banyuasin, Sumatera Selatan',
      },
      {
        id: 'stop_sky',
        name: 'Sekayu (Kirana Musi Persada)',
        zone: 'Zona Sekayu',
        kmFromHub: 120,
        mapsQuery: 'PT Kirana Musi Persada, Sekayu, Musi Banyuasin',
        customerMatch: ['PT KIRANA MUSI PERSADA'],
      },
      {
        id: 'stop_bbt',
        name: 'Babat Toman / Lubuk Linggau',
        zone: 'Zona Lubuk Linggau',
        kmFromHub: 165,
        mapsQuery: 'Babat Toman, Musi Banyuasin, Sumatera Selatan',
      },
    ],
  },
  {
    id: 'belitung',
    name: 'Koridor Pulau Belitung (Tanjung Pandan ➔ Badau ➔ Manggar / Belitung Timur)',
    shortName: 'Koridor Belitung',
    roadName: 'Jl. Raya Tanjung Pandan - Manggar (Belitung)',
    color: '#7c3aed', // Violet
    bgLight: 'rgba(124, 58, 237, 0.12)',
    borderLight: 'rgba(124, 58, 237, 0.35)',
    origin: 'Bandara H.A.S. Hanandjoeddin, Tanjung Pandan, Belitung',
    zones: ['Zona Belitung'],
    stops: [
      {
        id: 'stop_tjp',
        name: 'Tanjung Pandan Hub',
        zone: 'Zona Belitung',
        kmFromHub: 0,
        mapsQuery: 'Tanjung Pandan, Belitung',
      },
      {
        id: 'stop_bdu',
        name: 'Badau',
        zone: 'Zona Belitung',
        kmFromHub: 35,
        mapsQuery: 'Badau, Belitung, Kepulauan Bangka Belitung',
      },
      {
        id: 'stop_mgr',
        name: 'Manggar / Belitung Timur (AKS / AMA / SWP)',
        zone: 'Zona Belitung',
        kmFromHub: 80,
        mapsQuery: 'PT Steelindo Wahana Perkasa, Belitung Timur',
        customerMatch: ['PT ALAM KARYA SEJAHTERA AKS', 'PT AGRO MAKMUR ABADI', 'PT STEELINDO WAHANA PERKASA'],
      },
    ],
  },
  {
    id: 'bangka',
    name: 'Koridor Pulau Bangka (Pangkal Pinang ➔ Sungailiat ➔ Kencana)',
    shortName: 'Koridor Bangka',
    roadName: 'Jl. Raya Pangkalpinang - Sungailiat (Bangka)',
    color: '#e11d48', // Rose Red
    bgLight: 'rgba(225, 29, 72, 0.12)',
    borderLight: 'rgba(225, 29, 72, 0.35)',
    origin: 'Pangkal Pinang, Pulau Bangka',
    zones: ['Zona Bangka'],
    stops: [
      {
        id: 'stop_pkp',
        name: 'Pangkal Pinang Hub',
        zone: 'Zona Bangka',
        kmFromHub: 0,
        mapsQuery: 'Kota Pangkal Pinang, Kepulauan Bangka Belitung',
      },
      {
        id: 'stop_sgl_bka',
        name: 'Sungailiat',
        zone: 'Zona Bangka',
        kmFromHub: 35,
        mapsQuery: 'Sungailiat, Bangka',
      },
      {
        id: 'stop_kcn',
        name: 'Kencana Sawit Site',
        zone: 'Zona Bangka',
        kmFromHub: 75,
        mapsQuery: 'PT Kencana Sawit Indonesia, Bangka',
        customerMatch: ['PT KENCANA SAWIT INDONESIA'],
      },
    ],
  },
]

/**
 * Mencari koridor rute yang menaungi zona atau nama customer tertentu.
 */
export function getCorridorForZoneOrCustomer(zoneOrCustomerName: string): RouteCorridor {
  const clean = (zoneOrCustomerName || '').trim().toLowerCase()

  // Match by Customer match list
  for (const c of ROUTE_CORRIDORS) {
    for (const s of c.stops) {
      if (s.customerMatch?.some((cm) => cm.toLowerCase() === clean || clean.includes(cm.toLowerCase()))) {
        return c
      }
    }
  }

  // Match by Zone Name
  for (const c of ROUTE_CORRIDORS) {
    if (c.zones.some((z) => z.toLowerCase() === clean || clean.includes(z.toLowerCase()))) {
      return c
    }
  }

  // Fallback heuristics
  if (clean.includes('sungai') || clean.includes('lilin') || clean.includes('bayung') || clean.includes('lencir') || clean.includes('betung')) {
    return ROUTE_CORRIDORS[0] // Jalintim
  }
  if (clean.includes('enim') || clean.includes('lahat') || clean.includes('prabu') || clean.includes('antareja')) {
    return ROUTE_CORRIDORS[1] // Jalinsum
  }
  if (clean.includes('sekayu') || clean.includes('kirana') || clean.includes('linggau')) {
    return ROUTE_CORRIDORS[2] // Sekayu
  }
  if (clean.includes('belitung') || clean.includes('steelindo') || clean.includes('alam karya') || clean.includes('agro makmur')) {
    return ROUTE_CORRIDORS[3] // Belitung
  }
  if (clean.includes('bangka') || clean.includes('kencana')) {
    return ROUTE_CORRIDORS[4] // Bangka
  }

  return ROUTE_CORRIDORS[0]
}

/**
 * Menghitung skor pengurutan rute sejalan (Route Sort Score).
 * Lokasi yang berada pada rute/koridor yang sama (misal: Jalintim: Betung -> Sungai Lilin -> Bayung Lencir)
 * akan memiliki skor berurutan sehingga otomatis terkumpul dan tersortir bersamaan.
 */
export function getRouteSortScore(zoneOrCustomerName: string): number {
  const clean = (zoneOrCustomerName || '').trim().toLowerCase()
  const corridor = getCorridorForZoneOrCustomer(zoneOrCustomerName)

  const corridorIndex = ROUTE_CORRIDORS.findIndex((c) => c.id === corridor.id)
  const baseScore = (corridorIndex >= 0 ? corridorIndex : 9) * 1000

  // Cari stop yang cocok untuk mendapatkan KM
  for (const s of corridor.stops) {
    if (s.customerMatch?.some((cm) => cm.toLowerCase() === clean || clean.includes(cm.toLowerCase()))) {
      return baseScore + s.kmFromHub
    }
    if (s.zone.toLowerCase() === clean || clean.includes(s.zone.toLowerCase()) || clean.includes(s.name.toLowerCase())) {
      return baseScore + s.kmFromHub
    }
  }

  // Heuristik KM
  if (clean.includes('palembang')) return baseScore + 0
  if (clean.includes('pangkalan')) return baseScore + 45
  if (clean.includes('betung')) return baseScore + 66
  if (clean.includes('sungai') || clean.includes('lilin') || clean.includes('hindoli')) return baseScore + 115
  if (clean.includes('tungkal')) return baseScore + 150
  if (clean.includes('bayung') || clean.includes('lencir') || clean.includes('pinang')) return baseScore + 210
  if (clean.includes('indralaya')) return baseScore + 32
  if (clean.includes('prabu')) return baseScore + 95
  if (clean.includes('enim') || clean.includes('antareja')) return baseScore + 140
  if (clean.includes('lahat')) return baseScore + 175
  if (clean.includes('sekayu') || clean.includes('kirana')) return baseScore + 120
  if (clean.includes('linggau')) return baseScore + 165
  if (clean.includes('pandan')) return baseScore + 0
  if (clean.includes('badau')) return baseScore + 35
  if (clean.includes('manggar') || clean.includes('steelindo')) return baseScore + 80
  if (clean.includes('pangkal')) return baseScore + 0
  if (clean.includes('sungailiat')) return baseScore + 35
  if (clean.includes('kencana')) return baseScore + 75

  return baseScore + 500
}

/**
 * Generate Google Maps Multi-Stop Direction URL.
 * Enables opening live navigation from SDP Hub to all waypoints sequentially along the highway.
 */
export function buildGoogleMapsRouteUrl({
  origin = SDP_PALEMBANG_HUB,
  destination,
  waypoints = [],
}: {
  origin?: string
  destination: string
  waypoints?: string[]
}): string {
  const base = 'https://www.google.com/maps/dir/?api=1'
  const originParam = '&origin=' + encodeURIComponent(origin)
  const destParam = '&destination=' + encodeURIComponent(destination)
  const waypointsParam = waypoints.length > 0 ? '&waypoints=' + encodeURIComponent(waypoints.join('|')) : ''
  const travelMode = '&travelmode=driving'

  return base + originParam + destParam + waypointsParam + travelMode
}

/**
 * Generate a direct Google Maps search / location link for a customer site.
 */
export function buildGoogleMapsLocationUrl(searchQuery: string): string {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(searchQuery)
}

/**
 * Generate a complete Google Maps URL for an entire corridor with all scheduled customer stops ordered by KM.
 */
export function buildCorridorMapsUrl(corridor: RouteCorridor, destinationStopQuery?: string): string {
  const stops = corridor.stops.slice()
  if (stops.length <= 1) {
    return buildGoogleMapsLocationUrl(stops[0]?.mapsQuery || corridor.origin)
  }

  const origin = corridor.origin
  const lastStop = destinationStopQuery || stops[stops.length - 1].mapsQuery
  const waypoints = stops
    .slice(1, stops.length - 1)
    .map((s) => s.mapsQuery)
    .filter((q) => q !== origin && q !== lastStop)

  return buildGoogleMapsRouteUrl({
    origin,
    destination: lastStop,
    waypoints,
  })
}

/**
 * Smart Co-Travel / Route Proximity Recommender:
 * Mendeteksi unit-unit yang berada di koridor yang sama (misal: Betung & Sungai Lilin)
 * dan memiliki jadwal servis berdekatan sehingga bisa dikerjakan dalam 1 perjalanan tim teknisi.
 */
export interface CoTravelSuggestion {
  corridor: RouteCorridor
  totalUnits: number
  plans: ServicePlan[]
  customerNames: string[]
  kmSpan: number
  recommendationNote: string
  googleMapsUrl: string
}

export function detectCoTravelOpportunities(db: DB): CoTravelSuggestion[] {
  const activePlans = db.servicePlans.filter((p) => p.status !== 'done')
  const suggestions: CoTravelSuggestion[] = []

  ROUTE_CORRIDORS.forEach((corridor) => {
    const corridorPlans = activePlans.filter((p) => {
      const u = db.units.find((x) => x.id === p.unitId)
      const cName = u ? customerName(db, u.customerId) : (p.customerName || '')
      const zone = getAreaZoneOfPlan(db, p)
      const c = getCorridorForZoneOrCustomer(zone || cName)
      return c.id === corridor.id
    })

    if (corridorPlans.length >= 2) {
      const custNamesSet = new Set<string>()
      corridorPlans.forEach((p) => {
        const u = db.units.find((x) => x.id === p.unitId)
        const cName = u ? customerName(db, u.customerId) : (p.customerName || 'Customer')
        custNamesSet.add(cName)
      })

      const customerNames = Array.from(custNamesSet)
      const stopsIncluded = corridor.stops.filter((s) =>
        s.customerMatch?.some((cm) => customerNames.some((cn) => cn.toLowerCase().includes(cm.toLowerCase()))),
      )

      const minKm = stopsIncluded.length > 0 ? Math.min(...stopsIncluded.map((s) => s.kmFromHub)) : 0
      const maxKm = stopsIncluded.length > 0 ? Math.max(...stopsIncluded.map((s) => s.kmFromHub)) : corridor.stops[corridor.stops.length - 1].kmFromHub

      const waypoints = stopsIncluded.map((s) => s.mapsQuery)
      const destination = waypoints.pop() || corridor.stops[corridor.stops.length - 1].mapsQuery

      const gMapsUrl = buildGoogleMapsRouteUrl({
        origin: corridor.origin,
        destination,
        waypoints,
      })

      suggestions.push({
        corridor,
        totalUnits: corridorPlans.length,
        plans: corridorPlans,
        customerNames,
        kmSpan: maxKm - minKm,
        recommendationNote: 'Terdapat ' + corridorPlans.length + ' unit rencana servis pada ' + customerNames.join(' & ') + ' di ' + corridor.shortName + '. Lokasi berada dalam satu jalur ' + corridor.roadName + ' (Hemat mobilisasi dengan 1 rute perjalanan).',
        googleMapsUrl: gMapsUrl,
      })
    }
  })

  return suggestions
}
