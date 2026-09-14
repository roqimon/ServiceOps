/**
 * Rental Fleet BOM (Bill of Materials) and Spare Part Rules
 * Single Source of Truth for Rental Unit Maintenance:
 * - PM (Preventive Maintenance):
 *   - Forklift Baterai / Towing Baterai: HANYA Air Demineral (Aki Baterai) 12 pcs
 *   - Unit Diesel / Gasoline / Genset / Traktor: Tidak ada part (No Part)
 * - PS (Periodical Service):
 *   - Di-breakdown sesuai Bill of Materials (BOM) resmi dari Part PS Forklift Rental BP Palembang.xlsx
 *   - Seluruh nama part adalah RINCIAN FISIK satuan (BUKAN kata 'KIT') agar dapat dicek fisik di gudang
 */

import rentalBomJson from './rentalBomData.json'

export interface RentalBomPart {
  material: string
  itc?: string
  description: string
  qty: number
  uom?: string
}

export interface RentalKitBom {
  modelCategory: string
  unitType: string
  kitDesc: string
  parts: RentalBomPart[]
}

export const RENTAL_BOM_MAP: Record<string, RentalKitBom> = rentalBomJson as Record<string, RentalKitBom>

/**
 * Deteksi apakah unit adalah tipe bertenaga baterai / elektrik
 */
export function isBatteryUnit(model?: string, unitSub?: string): boolean {
  const m = (model || '').toUpperCase().trim()
  const u = (unitSub || '').toUpperCase().trim()

  if (u.includes('BATTERY') || u.includes('BATERAI') || u.includes('ELECTRIC') || u.includes('ELEKTRIK')) {
    return true
  }
  if (m.startsWith('FB') || m.startsWith('FR-B') || m.startsWith('TOWING') || m.includes('BATTERY') || m.startsWith('OME') || m.startsWith('VCE')) {
    return true
  }
  return false
}

export interface RentalPartRequirementItem {
  material: string
  description: string
  qty: number
  uom?: string
  itc?: string
}

/**
 * Mengambil daftar part requirement untuk plan servis rental:
 * 1. PM (Preventive Maintenance):
 *    - Forklift Baterai: Air Demineral Qty: 12 pcs (menjamin buffer stock gudang)
 *    - Unit lain: Kosong / No Part
 * 2. PS (Periodical Service: PS1, PS2, PS3, dst):
 *    - Di-breakdown menjadi rincian fisik satuan (oli, filter, cartridge)
 */
export function getRentalPartsForPlan(params: {
  job?: string
  model?: string
  unitSub?: string
  kitPn?: string
}): RentalPartRequirementItem[] {
  const job = (params.job || '').toUpperCase().trim()
  const kitPn = (params.kitPn || '').trim()

  // 1. Logika PM (Preventive Maintenance)
  if (job === 'PM' || job.includes('PREVENTIVE')) {
    if (isBatteryUnit(params.model, params.unitSub)) {
      return [
        {
          material: 'AIR-DEMINERAL',
          description: 'Air Demineral (Aki Baterai Forklift)',
          qty: 12,
          uom: 'PC',
        },
      ]
    }
    return []
  }

  // 2. Logika PS (Periodical Service)
  if (kitPn && kitPn !== 'No Part' && kitPn !== '-') {
    const cleanKit = kitPn.toUpperCase()

    // Khusus Gasoline Nissan Engine FG25/30T-17 interval MD2
    if (cleanKit === 'RTL-FG25/30T-17-MD2' || cleanKit.includes('FG25/30T-17-MD2')) {
      return [
        { material: 'NJ15208-01B0B', description: 'FILTER OLI ENGINE', qty: 1, uom: 'PC' },
        { material: '15W40-DH1/B4', description: 'KGO EO 15W40/4L', qty: 1, uom: 'L' },
        { material: '3EB-01-38730', description: 'AIR CLEANER', qty: 1, uom: 'PC' },
      ]
    }

    const bomEntry = RENTAL_BOM_MAP[cleanKit]
    if (bomEntry && bomEntry.parts && bomEntry.parts.length > 0) {
      return bomEntry.parts.map((p) => ({
        material: p.material,
        description: p.description,
        qty: p.qty,
        uom: p.uom || 'PC',
        itc: p.itc,
      }))
    }

    // Part rincian untuk kit lain (tanpa kata KIT)
    return [
      {
        material: kitPn,
        description: 'Spare Part Periodical Service ' + kitPn,
        qty: 1,
        uom: 'PC',
      },
    ]
  }

  return []
}
