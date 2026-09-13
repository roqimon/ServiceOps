/**
 * Corridor Route Definitions & Google Maps Synchronization
 * Supports South Sumatra routes (Jalintim, Jalinsum, Sekayu, Lampung, Bangka, Belitung)
 * with multi-stop waypoint optimization and Google Maps URL generation.
 */

import type { DB, ServicePlan } from './types'
import { customerName } from './selectors'
import { getAreaZoneOfPlan } from './rules'
import { CORRIDOR_ROAD_GEOMETRIES } from './corridorRoadGeometries'

export interface RouteStop {
  id: string
  name: string
  zone: string
  kmFromHub: number // KM distance from SDP Palembang Hub
  mapsQuery: string // Google Maps search keyword / coordinates
  customerMatch?: string[] // Customer names commonly at this stop
  lat: number
  lng: number
  radiusMeters?: number // e.g. 5000m to represent operational customer area
  areaDescription?: string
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
  center: [number, number]
  zoom: number
  pathWaypoints: [number, number][]
}

export const CABANG_PALEMBANG = 'PT Bina Pertiwi Cabang Palembang, Jl. Soekarno-Hatta, Palembang'
export const KOTA_BANDAR_LAMPUNG = 'Kota Bandar Lampung, Lampung'
// Alias for backward compatibility
export const SDP_PALEMBANG_HUB = CABANG_PALEMBANG

/**
 * Titik awal keberangkatan (Origin) teknisi:
 * - Default seluruh armada: Cabang Palembang (Jl. Soekarno-Hatta)
 * - Khusus Catur (Nova Catur Irianto): Kota Bandar Lampung (karena backup area Lampung)
 */
export function getTechnicianOrigin(mechanicNameOrId?: string): {
  name: string
  address: string
  isLampung: boolean
} {
  const clean = (mechanicNameOrId || '').trim().toLowerCase()
  const isCatur =
    clean.includes('catur') ||
    clean.includes('nova') ||
    clean === '31cea7a4-9d62-4c5c-b352-318a1a6bee55'

  if (isCatur) {
    return {
      name: 'Kota Bandar Lampung (Basecamp Catur)',
      address: KOTA_BANDAR_LAMPUNG,
      isLampung: true,
    }
  }
  return {
    name: 'Cabang Palembang',
    address: CABANG_PALEMBANG,
    isLampung: false,
  }
}

export const ROUTE_CORRIDORS: RouteCorridor[] = [
  {
    id: 'jalintim',
    name: 'Koridor Jalintim (Palembang ➔ Banyuasin ➔ Sungai Lilin ➔ Jambi)',
    shortName: 'Koridor Jalintim',
    roadName: 'Jl. Raya Palembang - Jambi (Jalan Lintas Timur Sumatera)',
    color: '#0284c7', // Sky Blue
    bgLight: 'rgba(2, 132, 199, 0.12)',
    borderLight: 'rgba(2, 132, 199, 0.35)',
    origin: CABANG_PALEMBANG,
    center: [-2.45, 104.12],
    zoom: 8,
    zones: ['Zona Palembang', 'Zona Banyuasin', 'Zona Sungai Lilin', 'Zona Jambi'],
    pathWaypoints: CORRIDOR_ROAD_GEOMETRIES['jalintim'] || [],
    stops: [
      {
        id: 'stop_plb',
        name: 'Cabang Palembang',
        zone: 'Zona Palembang',
        kmFromHub: 0,
        mapsQuery: CABANG_PALEMBANG,
        customerMatch: [
          'PT UNITED TRACTORS TBK',
          'PT WIRA WISESA PRATAMA INDONESIA',
          'PT. KERETA API LOGISTIK',
          'KALIMANTAN PRIMA PERSADA',
          'PT ANSAF INTI RESOURCES',
          'GASIDA INDO TRADE',
          'ABIPUTRA BINA INTER',
          'BANK INDONESIA',
          'TARA BINTANG PERMAI',
          'PT. SINERGI PROPERTI PRATAMA',
          'PT PRIMA LAYANAN NIAGA SUKU CADANG',
          'PT TRANSPACIFIC AGRO INDUSTRY',
          'PT. WAHANA BARA SENTOSA',
          'PT HAMPARAN MUTIARA HIJAU',
          'PT  BINA PERTIWI ENERGI',
          'PT. AGRO PALINDO SAKTI',
        ],
        lat: -2.9333,
        lng: 104.72,
        radiusMeters: 4500,
        areaDescription: 'Kantor Cabang Palembang, Jl. Soekarno-Hatta & Pelanggan Kota Palembang',
      },
      {
        id: 'stop_bya',
        name: 'Banyuasin',
        zone: 'Zona Banyuasin',
        kmFromHub: 45,
        mapsQuery: 'Banyuasin, Sumatera Selatan',
        customerMatch: [
          'PT. BULUH CAWANG PLANTATIONS',
          'PT. TANIA SELATAN',
          'KOP SAWIT MANGGAR JAYA',
          'PT SUMBER TERANG AGRO LESTARI',
          'PT BINTANG GASING PERSADA',
        ],
        lat: -2.8833,
        lng: 104.3833,
        radiusMeters: 6000,
        areaDescription: 'Kabupaten Banyuasin: Perkebunan Sawit & Industri Pengolahan',
      },
      {
        id: 'stop_sgl',
        name: 'Sungai Lilin',
        zone: 'Zona Sungai Lilin',
        kmFromHub: 115,
        mapsQuery: 'PT Hindoli Sungai Lilin, Musi Banyuasin, Sumatera Selatan',
        customerMatch: ['PT HINDOLI', 'PT. GUTHRIE PECCONINA INDONESIA'],
        lat: -2.564,
        lng: 104.128,
        radiusMeters: 9500,
        areaDescription: 'Perkebunan Kelapa Sawit & Mill PT Hindoli (Cargill) & PT Guthrie Pecconina',
      },
      {
        id: 'stop_jmb',
        name: 'Jambi',
        zone: 'Zona Jambi',
        kmFromHub: 260,
        mapsQuery: 'Kota Jambi, Jambi',
        customerMatch: [
          'PT. DELIMUDA PERKASA',
          'PT ARUM MAKMUR SEJAHTERA',
          'CV ALAM CAHAYA CEMERLANG',
          'PT A&T ENGINEERING',
        ],
        lat: -1.61,
        lng: 103.61,
        radiusMeters: 10000,
        areaDescription: 'Pelanggan Industri & Perkebunan Wilayah Jambi',
      },
    ],
  },
  {
    id: 'jalinsum',
    name: 'Koridor Jalinsum (Palembang ➔ Muara Enim ➔ Tanjung Enim)',
    shortName: 'Koridor Jalinsum (Enim)',
    roadName: 'Jl. Lintas Tengah Sumatera (Palembang - Muara Enim - Tanjung Enim)',
    color: '#d97706', // Amber Orange
    bgLight: 'rgba(217, 119, 6, 0.12)',
    borderLight: 'rgba(217, 119, 6, 0.35)',
    origin: CABANG_PALEMBANG,
    center: [-3.55, 103.8],
    zoom: 8,
    zones: ['Zona Palembang', 'Zona Muara Enim'],
    pathWaypoints: CORRIDOR_ROAD_GEOMETRIES['jalinsum'] || [],
    stops: [
      {
        id: 'stop_plb_2',
        name: 'Cabang Palembang',
        zone: 'Zona Palembang',
        kmFromHub: 0,
        mapsQuery: CABANG_PALEMBANG,
        lat: -2.9333,
        lng: 104.72,
        radiusMeters: 4500,
        areaDescription: 'Kantor Cabang Palembang, Jl. Soekarno-Hatta & Gudang',
      },
      {
        id: 'stop_mre',
        name: 'Muara Enim',
        zone: 'Zona Muara Enim',
        kmFromHub: 140,
        mapsQuery: 'PT Antareja Mahada Makmur, Muara Enim, Sumatera Selatan',
        customerMatch: [
          'PT PUTRA PERKASA ABADI',
          'PT KERETA API INDONESIA(PERSERO)',
          'PT REZEKI BERSAMA ENERGY',
          'PT PERTAMINA GEOTHERMAL ENERGY',
          'PETROSEA TBK',
          'PT ANTAREJA MAHADA MAKMUR',
        ],
        lat: -3.655,
        lng: 103.777,
        radiusMeters: 9000,
        areaDescription: 'Area Tambang Batubara: Petrosea, Antareja, Putra Perkasa Abadi & PGE',
      },
      {
        id: 'stop_tje',
        name: 'Tanjung Enim',
        zone: 'Zona Muara Enim',
        kmFromHub: 160,
        mapsQuery: 'Tanjung Enim, Muara Enim, Sumatera Selatan',
        customerMatch: ['PT PAMA PERSADA NUSANTARA'],
        lat: -3.766,
        lng: 103.799,
        radiusMeters: 8000,
        areaDescription: 'Site Pertambangan Batubara PT PAMA Persada Nusantara',
      },
    ],
  },
  {
    id: 'sekayu',
    name: 'Koridor Sekayu (Palembang ➔ Sekayu ➔ Lubuk Linggau ➔ Bengkulu)',
    shortName: 'Koridor Sekayu',
    roadName: 'Jl. Lintas Sekayu - Lubuk Linggau - Bengkulu',
    color: '#059669', // Emerald Green
    bgLight: 'rgba(5, 150, 105, 0.12)',
    borderLight: 'rgba(5, 150, 105, 0.35)',
    origin: CABANG_PALEMBANG,
    center: [-3.1, 103.3],
    zoom: 8,
    zones: ['Zona Palembang', 'Zona Sekayu', 'Zona Lubuk Linggau', 'Zona Bengkulu'],
    pathWaypoints: CORRIDOR_ROAD_GEOMETRIES['sekayu'] || [],
    stops: [
      {
        id: 'stop_plb_3',
        name: 'Cabang Palembang',
        zone: 'Zona Palembang',
        kmFromHub: 0,
        mapsQuery: CABANG_PALEMBANG,
        lat: -2.9333,
        lng: 104.72,
        radiusMeters: 4500,
        areaDescription: 'Kantor Cabang Palembang, Jl. Soekarno-Hatta & Gudang',
      },
      {
        id: 'stop_sky',
        name: 'Sekayu',
        zone: 'Zona Sekayu',
        kmFromHub: 120,
        mapsQuery: 'PT Kirana Musi Persada, Sekayu, Musi Banyuasin',
        customerMatch: ['PT. MUSI BANYUASIN INDAH', 'PT KIRANA MUSI PERSADA'],
        lat: -2.883,
        lng: 103.833,
        radiusMeters: 8000,
        areaDescription: 'Pabrik Karet PT Kirana Musi Persada & Perkebunan Musi Banyuasin Indah',
      },
      {
        id: 'stop_llg',
        name: 'Lubuk Linggau',
        zone: 'Zona Lubuk Linggau',
        kmFromHub: 230,
        mapsQuery: 'Lubuk Linggau, Sumatera Selatan',
        customerMatch: ['PT. BINA SAINS CEMERLANG'],
        lat: -3.29,
        lng: 102.86,
        radiusMeters: 7500,
        areaDescription: 'Perkebunan Sawit PT Bina Sains Cemerlang',
      },
      {
        id: 'stop_bkl',
        name: 'Bengkulu',
        zone: 'Zona Bengkulu',
        kmFromHub: 320,
        mapsQuery: 'Bengkulu, Indonesia',
        customerMatch: [
          'PT SELUMA SAWIT LESTARI',
          'PT ASTRA INTERNATIONAL TBK',
          'PT SELUMA SAWIT MANDIRI',
        ],
        lat: -3.8,
        lng: 102.26,
        radiusMeters: 9000,
        areaDescription: 'Pelanggan Perkebunan Sawit Seluma & Astra di Wilayah Bengkulu',
      },
    ],
  },
  {
    id: 'lampung',
    name: 'Koridor Lampung (Bandar Lampung ➔ Area Site Lampung)',
    shortName: 'Koridor Lampung',
    roadName: 'Jl. Raya Lintas Sumatera (Lampung)',
    color: '#2563eb', // Blue
    bgLight: 'rgba(37, 99, 235, 0.12)',
    borderLight: 'rgba(37, 99, 235, 0.35)',
    origin: KOTA_BANDAR_LAMPUNG,
    center: [-5.0, 105.2],
    zoom: 8,
    zones: ['Zona Lampung'],
    pathWaypoints: [
      [-5.429, 105.261],
      [-5.25, 105.22],
      [-5.0, 105.18],
      [-4.8, 105.15],
    ],
    stops: [
      {
        id: 'stop_bdl',
        name: 'Kota Bandar Lampung',
        zone: 'Zona Lampung',
        kmFromHub: 0,
        mapsQuery: KOTA_BANDAR_LAMPUNG,
        lat: -5.429,
        lng: 105.261,
        radiusMeters: 5000,
        areaDescription: 'Basecamp Teknisi Catur di Kota Bandar Lampung',
      },
      {
        id: 'stop_lmp',
        name: 'Lampung Site',
        zone: 'Zona Lampung',
        kmFromHub: 85,
        mapsQuery: 'PT Gunung Madu Plantations, Lampung Tengah',
        customerMatch: [
          'PT GUNUNG MADU PLANTATIONS',
          'PT. BUKIT KENCANA MAS',
          'CV SEJAHTERA KARYA TEBU',
          'AGUNG PRATAMA LAMPUNG',
        ],
        lat: -4.8,
        lng: 105.15,
        radiusMeters: 10000,
        areaDescription: 'Perkebunan Tebu PT Gunung Madu, Karya Tebu & Pelanggan Lampung',
      },
    ],
  },
  {
    id: 'bangka',
    name: 'Koridor Pulau Bangka (Pangkal Pinang ➔ Site Bangka)',
    shortName: 'Koridor Bangka',
    roadName: 'Jl. Lintas Pulau Bangka',
    color: '#e11d48', // Rose Red
    bgLight: 'rgba(225, 29, 72, 0.12)',
    borderLight: 'rgba(225, 29, 72, 0.35)',
    origin: 'Pangkal Pinang, Pulau Bangka',
    center: [-1.95, 106.05],
    zoom: 9,
    zones: ['Zona Bangka'],
    pathWaypoints: CORRIDOR_ROAD_GEOMETRIES['bangka'] || [],
    stops: [
      {
        id: 'stop_pkp',
        name: 'Pangkal Pinang Hub',
        zone: 'Zona Bangka',
        kmFromHub: 0,
        mapsQuery: 'Kota Pangkal Pinang, Kepulauan Bangka Belitung',
        lat: -2.129,
        lng: 106.113,
        radiusMeters: 6000,
      },
      {
        id: 'stop_bka',
        name: 'Bangka Site',
        zone: 'Zona Bangka',
        kmFromHub: 55,
        mapsQuery: 'PT Kencana Sawit Indonesia, Bangka',
        customerMatch: [
          'PT SARIWIGUNA BINASENTOSA',
          'PT. PERLANG SAWITINDO MAS',
          'PT KENCANA SAWIT INDONESIA',
          'SAWINDO KENCANA',
        ],
        lat: -1.86,
        lng: 106.0,
        radiusMeters: 9000,
        areaDescription: 'Site Perkebunan Sawit & Smelter Bangka',
      },
    ],
  },
  {
    id: 'belitung',
    name: 'Koridor Pulau Belitung (Tanjung Pandan ➔ Belitung Timur)',
    shortName: 'Koridor Belitung',
    roadName: 'Jl. Raya Tanjung Pandan - Manggar (Belitung)',
    color: '#7c3aed', // Violet
    bgLight: 'rgba(124, 58, 237, 0.12)',
    borderLight: 'rgba(124, 58, 237, 0.35)',
    origin: 'Bandara H.A.S. Hanandjoeddin, Tanjung Pandan, Belitung',
    center: [-2.8, 107.95],
    zoom: 9,
    zones: ['Zona Belitung'],
    pathWaypoints: CORRIDOR_ROAD_GEOMETRIES['belitung'] || [],
    stops: [
      {
        id: 'stop_tjp',
        name: 'Tanjung Pandan Hub',
        zone: 'Zona Belitung',
        kmFromHub: 0,
        mapsQuery: 'Tanjung Pandan, Belitung',
        lat: -2.741,
        lng: 107.632,
        radiusMeters: 5000,
      },
      {
        id: 'stop_mgr',
        name: 'Belitung Timur (SWP / AMA / AKS)',
        zone: 'Zona Belitung',
        kmFromHub: 75,
        mapsQuery: 'PT Steelindo Wahana Perkasa, Belitung Timur',
        customerMatch: [
          'PT ALAM KARYA SEJAHTERA AKS',
          'PT AGRO MAKMUR ABADI',
          'PT STEELINDO WAHANA PERKASA',
        ],
        lat: -2.883,
        lng: 108.275,
        radiusMeters: 12000,
        areaDescription: 'Area Perkebunan Sawit Group SWP, AMA, & AKS Belitung Timur',
      },
    ],
  },
]

/**
 * Mencari koridor rute yang menaungi zona atau nama customer tertentu.
 */
export function getCorridorForZoneOrCustomer(zoneOrCustomerName: string): RouteCorridor {
  const clean = (zoneOrCustomerName || '').trim().toLowerCase()

  // 1. Match by Customer match list
  for (const c of ROUTE_CORRIDORS) {
    for (const s of c.stops) {
      if (s.customerMatch?.some((cm) => cm.toLowerCase() === clean || clean.includes(cm.toLowerCase()))) {
        return c
      }
    }
  }

  // 2. Match by Zone Name
  for (const c of ROUTE_CORRIDORS) {
    if (c.zones.some((z) => z.toLowerCase() === clean || clean.includes(z.toLowerCase()))) {
      return c
    }
  }

  // 3. Fallback heuristics berbasis wilayah nyata di database
  if (
    clean.includes('sungai') ||
    clean.includes('lilin') ||
    clean.includes('banyuasin') ||
    clean.includes('jambi') ||
    clean.includes('hindoli') ||
    clean.includes('buluh') ||
    clean.includes('tania')
  ) {
    return ROUTE_CORRIDORS[0] // Jalintim
  }
  if (
    clean.includes('muara') ||
    clean.includes('enim') ||
    clean.includes('tanjung') ||
    clean.includes('petrosea') ||
    clean.includes('antareja') ||
    clean.includes('pama')
  ) {
    return ROUTE_CORRIDORS[1] // Jalinsum
  }
  if (
    clean.includes('sekayu') ||
    clean.includes('kirana') ||
    clean.includes('linggau') ||
    clean.includes('bengkulu') ||
    clean.includes('seluma')
  ) {
    return ROUTE_CORRIDORS[2] // Sekayu
  }
  if (clean.includes('lampung') || clean.includes('gunung madu') || clean.includes('tebu')) {
    return ROUTE_CORRIDORS[3] // Lampung
  }
  if (clean.includes('bangka') || clean.includes('kencana') || clean.includes('sawindo')) {
    return ROUTE_CORRIDORS[4] // Bangka
  }
  if (
    clean.includes('belitung') ||
    clean.includes('steelindo') ||
    clean.includes('alam karya') ||
    clean.includes('agro makmur')
  ) {
    return ROUTE_CORRIDORS[5] // Belitung
  }

  return ROUTE_CORRIDORS[0]
}

/**
 * Menghitung skor pengurutan rute sejalan (Route Sort Score).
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

  // Heuristik KM presisi sesuai jarak riil
  if (clean.includes('palembang')) return baseScore + 0
  if (clean.includes('banyuasin')) return baseScore + 45
  if (clean.includes('sungai') || clean.includes('lilin') || clean.includes('hindoli')) return baseScore + 115
  if (clean.includes('jambi')) return baseScore + 260
  if (clean.includes('muara') || clean.includes('enim') || clean.includes('antareja') || clean.includes('petrosea')) return baseScore + 140
  if (clean.includes('tanjung') || clean.includes('pama')) return baseScore + 160
  if (clean.includes('sekayu') || clean.includes('kirana')) return baseScore + 120
  if (clean.includes('linggau')) return baseScore + 230
  if (clean.includes('bengkulu') || clean.includes('seluma')) return baseScore + 320
  if (clean.includes('lampung')) return baseScore + 85
  if (clean.includes('bangka')) return baseScore + 55
  if (clean.includes('belitung') || clean.includes('steelindo')) return baseScore + 75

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
 * Automatically checks technician origin: starts from Bandar Lampung if Catur, otherwise Cabang Palembang.
 */
export function buildCorridorMapsUrl(
  corridor: RouteCorridor,
  destinationStopQuery?: string,
  mechanicNameOrId?: string
): string {
  const stops = corridor.stops.slice()
  if (stops.length <= 1) {
    return buildGoogleMapsLocationUrl(stops[0]?.mapsQuery || corridor.origin)
  }

  const originInfo = getTechnicianOrigin(mechanicNameOrId)
  const origin = originInfo.address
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
  const activePlans = (db.servicePlans || []).filter((p) => p && p.status !== 'done')
  const suggestions: CoTravelSuggestion[] = []

  ROUTE_CORRIDORS.forEach((corridor) => {
    const corridorPlans = activePlans.filter((p) => {
      const u = (db.units || []).find((x) => x.id === p.unitId)
      const cName = u ? customerName(db, u.customerId) : (p.customerName || '')
      const zone = getAreaZoneOfPlan(db, p)
      const c = getCorridorForZoneOrCustomer(zone || cName)
      return c.id === corridor.id
    })

    if (corridorPlans.length >= 2) {
      const custNamesSet = new Set<string>()
      ;(corridorPlans || []).forEach((p) => {
        const u = (db.units || []).find((x) => x.id === p.unitId)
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
