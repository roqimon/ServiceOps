export interface StockSnapshotCollectionField {
  name: string
  type: string
  required: boolean
  min?: number | null
  max?: number | null
  maxSize?: number
  pattern?: string
}

export const STOCK_SNAPSHOT_COLLECTION_SCHEMA = {
  name: 'stock_branch_snapshots',
  type: 'base',
  fields: [
    { name: 'branch_code', type: 'text', required: true, min: 2, max: 8, pattern: '^[A-Z0-9]+$' },
    { name: 'summary', type: 'json', required: true, maxSize: 256_000 },
    { name: 'records', type: 'json', required: true, maxSize: 31_000_000 },
    { name: 'revision', type: 'number', required: true, min: 1, max: null },
    { name: 'deleted', type: 'bool', required: false },
    { name: 'uploaded_by', type: 'text', required: true, min: 1, max: 255, pattern: '' },
    { name: 'uploaded_at', type: 'text', required: true, min: 20, max: 40, pattern: '' },
  ] satisfies StockSnapshotCollectionField[],
  indexes: ['CREATE UNIQUE INDEX idx_stock_branch_snapshots_branch_code ON stock_branch_snapshots (branch_code)'],
  listRule: null,
  viewRule: null,
  createRule: null,
  updateRule: null,
  deleteRule: null,
}

function hasCompatibleStockSnapshotCollectionShape(value: any): boolean {
  if (!value || value.name !== STOCK_SNAPSHOT_COLLECTION_SCHEMA.name || value.type !== 'base' || !Array.isArray(value.fields)) {
    return false
  }

  const fields = new Map<string, any>(value.fields.map((field: any) => [field?.name, field]))
  for (const expected of STOCK_SNAPSHOT_COLLECTION_SCHEMA.fields) {
    const actual = fields.get(expected.name)
    if (!actual || actual.type !== expected.type || actual.required !== true) return false
  }

  const allowedNames = new Set([...STOCK_SNAPSHOT_COLLECTION_SCHEMA.fields.map((field) => field.name), 'id', 'created', 'updated'])
  return [...fields.keys()].every((name) => allowedNames.has(name))
}

export function isCompatibleStockSnapshotCollection(value: any): boolean {
  if (!hasCompatibleStockSnapshotCollectionShape(value)) return false

  const fields = new Map<string, any>(value.fields.map((field: any) => [field.name, field]))
  for (const expected of STOCK_SNAPSHOT_COLLECTION_SCHEMA.fields) {
    const actual = fields.get(expected.name)
    for (const property of ['min', 'max', 'maxSize', 'pattern'] as const) {
      if (expected[property] !== undefined && actual[property] !== expected[property]) return false
    }
  }
  const indexes = new Set<string>(Array.isArray(value.indexes) ? value.indexes : [])
  if (!STOCK_SNAPSHOT_COLLECTION_SCHEMA.indexes.every((index) => indexes.has(index))) return false
  return true
}

/**
 * Return an in-place collection patch only when the existing collection has
 * the expected field identities/types. Existing rows, indexes, and PocketBase
 * system fields are preserved; only known field settings are corrected.
 */
export function buildStockSnapshotCollectionRepair(value: any): { fields: Record<string, unknown>[]; indexes: string[] } | null {
  if (!hasCompatibleStockSnapshotCollectionShape(value)) return null

  const expectedFields = new Map<string, StockSnapshotCollectionField>(
    STOCK_SNAPSHOT_COLLECTION_SCHEMA.fields.map((field) => [field.name, field]),
  )
  const fields = value.fields.map((actual: any) => {
    const expected = expectedFields.get(actual?.name)
    return expected ? { ...actual, ...expected } : actual
  })
  const indexes = Array.isArray(value.indexes) ? [...value.indexes] : []
  for (const expectedIndex of STOCK_SNAPSHOT_COLLECTION_SCHEMA.indexes) {
    if (!indexes.includes(expectedIndex)) indexes.push(expectedIndex)
  }
  return { fields, indexes }
}

export function hasPrivateStockSnapshotRules(value: any): boolean {
  return Boolean(value) && ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule']
    .every((rule) => value[rule] === null)
}
