import assert from 'node:assert/strict'

async function main() {
  const schemaModule = await import('../server/stockSnapshotsSchema.ts').catch((error) => {
    assert.fail(`stock snapshot collection schema is missing: ${String(error?.message || error)}`)
  })

  const {
    STOCK_SNAPSHOT_COLLECTION_SCHEMA,
    buildStockSnapshotCollectionRepair,
    isCompatibleStockSnapshotCollection,
  } = schemaModule
  const fields = STOCK_SNAPSHOT_COLLECTION_SCHEMA.fields as Array<{
    name: string
    type: string
    required?: boolean
    maxSize?: number
  }>
  const byName = new Map(fields.map((field) => [field.name, field]))
  assert.equal(STOCK_SNAPSHOT_COLLECTION_SCHEMA.name, 'stock_branch_snapshots')
  assert.equal(byName.get('branch_code')?.type, 'text')
  assert.equal(byName.get('summary')?.type, 'json')
  assert.equal(byName.get('summary')?.maxSize, 256_000, 'PocketBase JSON field size must use its direct maxSize property')
  assert.equal(byName.get('records')?.type, 'json')
  assert.equal(byName.get('records')?.maxSize, 31_000_000, 'records must exceed PocketBase’s 1 MB default JSON limit')
  assert.equal(byName.get('revision')?.type, 'number')
  assert.equal(byName.get('deleted')?.type, 'bool', 'deletion marker must distinguish explicit deletion from missing data')
  assert.ok(
    (STOCK_SNAPSHOT_COLLECTION_SCHEMA as any).indexes?.includes(
      'CREATE UNIQUE INDEX idx_stock_branch_snapshots_branch_code ON stock_branch_snapshots (branch_code)',
    ),
    'one snapshot per branch must be enforced by a PocketBase collection index',
  )
  assert.equal(STOCK_SNAPSHOT_COLLECTION_SCHEMA.listRule, null)
  assert.equal(STOCK_SNAPSHOT_COLLECTION_SCHEMA.viewRule, null)
  assert.equal(STOCK_SNAPSHOT_COLLECTION_SCHEMA.createRule, null)
  assert.equal(STOCK_SNAPSHOT_COLLECTION_SCHEMA.updateRule, null)
  assert.equal(STOCK_SNAPSHOT_COLLECTION_SCHEMA.deleteRule, null)

  const existing = {
    ...STOCK_SNAPSHOT_COLLECTION_SCHEMA,
    id: 'abc123',
    fields: [...fields, { name: 'created', type: 'autodate' }],
  }
  assert.equal(isCompatibleStockSnapshotCollection(existing), true, 'compatible collection may have PocketBase system fields')
  assert.equal(
    isCompatibleStockSnapshotCollection({
      ...existing,
      fields: fields.map((field) => field.name === 'records' ? { ...field, maxSize: 0 } : field),
    }),
    false,
    'a records field left at PocketBase’s 1 MB default must be treated as incompatible',
  )
  assert.equal(isCompatibleStockSnapshotCollection({ ...existing, indexes: [] }), false, 'branch snapshots require a database uniqueness index')

  assert.equal(typeof buildStockSnapshotCollectionRepair, 'function', 'known legacy collection schema should be repairable in place')
  if (typeof buildStockSnapshotCollectionRepair === 'function') {
    const existingIndex = 'CREATE INDEX idx_stock_branch_snapshots_uploaded_at ON stock_branch_snapshots (uploaded_at)'
    const legacy = {
      ...existing,
      indexes: [existingIndex],
      fields: [
        { name: 'id', type: 'text', id: 'text-system', system: true, required: true },
        ...fields.map((field) => {
          const copy = { ...field } as Record<string, unknown>
          for (const property of ['min', 'max', 'maxSize', 'pattern']) {
            if (property in field) {
              copy[property] = property === 'pattern' ? '' : field.type === 'number' ? null : 0
            }
          }
          return copy
        }),
        { name: 'created', type: 'autodate' },
      ],
    }
    const repair = buildStockSnapshotCollectionRepair(legacy)
    assert.ok(repair, 'the old field layout should be safe to repair')
    assert.equal(repair?.fields.find((field: any) => field.name === 'records')?.maxSize, 31_000_000)
    assert.equal(repair?.fields.find((field: any) => field.name === 'summary')?.maxSize, 256_000)
    assert.equal(repair?.fields.find((field: any) => field.name === 'id')?.id, 'text-system', 'PocketBase system fields must be preserved')
    assert.deepEqual(
      repair?.indexes,
      [
        existingIndex,
        'CREATE UNIQUE INDEX idx_stock_branch_snapshots_branch_code ON stock_branch_snapshots (branch_code)',
      ],
      'the unique branch index should be added without replacing existing indexes',
    )
    assert.equal(
      isCompatibleStockSnapshotCollection({ ...legacy, ...repair }),
      true,
      'repaired collection fields should satisfy the current schema',
    )
  }

  console.log('STOCK SNAPSHOT SCHEMA CHECKS PASSED')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
