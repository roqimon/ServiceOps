export interface ServiceOpsBranch {
  code: string
  name: string
  region: string
  type: 'hub' | 'branch' | 'site'
  lat: number
  lng: number
}

/**
 * Daftar Cabang Resmi Sesuai ServiceOps (Bina Pertiwi)
 */
export const SERVICEOPS_BRANCHES: ServiceOpsBranch[] = [
  { code: 'PLB', name: 'Cabang Palembang', region: 'Sumatera Bagian Selatan', type: 'branch', lat: -2.9909, lng: 104.7565 },
  { code: 'JKT', name: 'Cabang Jakarta (Central Hub)', region: 'DKI Jakarta & Banten', type: 'hub', lat: -6.2088, lng: 106.8456 },
  { code: 'SBY', name: 'Cabang Surabaya', region: 'Jawa Timur', type: 'hub', lat: -7.2575, lng: 112.7521 },
  { code: 'BLP', name: 'Cabang Balikpapan', region: 'Kalimantan Timur', type: 'hub', lat: -1.2654, lng: 116.8312 },
  { code: 'PKB', name: 'Cabang Pekanbaru', region: 'Riau & Sumteng', type: 'branch', lat: 0.5071, lng: 101.4478 },
  { code: 'BJM', name: 'Cabang Banjarmasin', region: 'Kalimantan Selatan', type: 'branch', lat: -3.3194, lng: 114.5908 },
  { code: 'SMD', name: 'Cabang Samarinda', region: 'Kalimantan Timur', type: 'branch', lat: -0.5021, lng: 117.1537 },
  { code: 'TBT', name: 'Cabang Tebing Tinggi', region: 'Sumatera Utara', type: 'branch', lat: 3.3278, lng: 99.1625 },
  { code: 'SDP', name: 'Cabang Sidrap', region: 'Sulawesi Selatan', type: 'branch', lat: -3.9247, lng: 119.8055 },
  { code: 'SPT', name: 'Cabang Sampit', region: 'Kalimantan Tengah', type: 'branch', lat: -2.5333, lng: 112.9500 },
  { code: 'SMG', name: 'Cabang Semarang', region: 'Jawa Tengah', type: 'branch', lat: -6.9667, lng: 110.4167 },
  { code: 'FRP', name: 'Site Project Freeport', region: 'Papua', type: 'site', lat: -4.5467, lng: 136.8833 },
]

/**
 * Hitung jarak Haversine (km) antara dua cabang
 */
export function getDistanceKm(b1: ServiceOpsBranch, b2: ServiceOpsBranch): number {
  if (b1.code === b2.code) return 0
  const R = 6371 // Radius Bumi dalam km
  const dLat = ((b2.lat - b1.lat) * Math.PI) / 180
  const dLng = ((b2.lng - b1.lng) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((b1.lat * Math.PI) / 180) *
      Math.cos((b2.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return Math.round(R * c)
}

/**
 * Dapatkan informasi cabang berdasarkan kode
 */
export function getBranchInfo(code: string): ServiceOpsBranch | undefined {
  return SERVICEOPS_BRANCHES.find((b) => b.code.toUpperCase() === code.toUpperCase())
}

/**
 * Urutkan daftar kode cabang berdasarkan jarak terdekat dari originCode
 */
export function getBranchesSortedByDistance(originCode: string, availableBranchCodes: string[]): {
  code: string
  branch?: ServiceOpsBranch
  distanceKm: number
}[] {
  const origin = getBranchInfo(originCode)
  if (!origin) {
    return availableBranchCodes.map((code) => ({
      code,
      branch: getBranchInfo(code),
      distanceKm: 0,
    }))
  }

  const list = availableBranchCodes.map((code) => {
    const target = getBranchInfo(code)
    const distanceKm = target ? getDistanceKm(origin, target) : 9999
    return {
      code,
      branch: target,
      distanceKm,
    }
  })

  // Urutkan: origin (0 km) pertama, lalu yang terdekat
  return list.sort((a, b) => a.distanceKm - b.distanceKm)
}
