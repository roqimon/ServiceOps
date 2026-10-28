export interface StockRecord {
  id: string
  plant: string
  warehouseNumber: string
  material: string
  normalizedMaterial: string
  description: string
  itcParts?: string[]
  storageLocation: string
  storageType?: string
  storageBin: string
  qty: number
  uom: string
  aging?: string | number
  grDate?: string
  lastMovement?: string
  materialGroup?: string
  area?: string
  sourceFile: string
  uploadedAt: string
}

export interface BranchSummary {
  plant: string
  warehouseNumber: string
  fileName: string
  skuCount: number
  totalQty: number
  binsCount: number
  uploadedAt: string
  /** Client-only cache markers. These are never trusted as server metadata. */
  snapshotVersion?: string
  snapshotRevision?: number
  isLocalOnlySnapshot?: boolean
}

export interface SearchQueryItem {
  partNumber: string
  description?: string
  requestedQty?: number
  uom?: string
}

export interface SearchResultLocation {
  plant: string
  storageLocation: string
  storageBin: string
  qty: number
  uom: string
  aging?: string | number
}

export type StockStatusColor = 'green' | 'blue' | 'orange' | 'red'

export interface SearchResultItem {
  queryInput: string
  normalized: string
  found: boolean
  isSubstitute?: boolean
  substituteOriginalQuery?: string
  actualMaterial?: string
  material: string
  description: string
  uom: string
  totalNationalQty: number
  requestedQty?: number
  deficitQty?: number
  statusColor: StockStatusColor
  statusLabel: string
  branchQuantities: Record<string, number>
  locations: SearchResultLocation[]
}

export interface SearchFilterState {
  keyword: string
  stockFilter: 'all' | 'green' | 'blue' | 'orange' | 'red'
  selectedPlant: string
}
