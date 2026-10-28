import assert from 'node:assert/strict'

async function main() {
  const schemaModule = await import('../server/stockSnapshotsSchema.ts').catch((error) => {
    assert.fail(`stock snapshot collection schema is missing: ${String(error?.message || error)}`)
  })

  const { STOCK_SNAPSHOT_COLLECTION_SCHEMA, isCompatibleStockSnapshotCollection } = schemaModule
  const fields = STOCK_SNAPSHOT_COLLECTION_SCHEMA.fields as Array<{ name: string; type: string; unique?: boolean; required?: boolean }>
  const byName = new Map(fields.map((field) => [field.name, field]))
  assert.equal(STOCK_SNAPSHOT_COLLECTION_SCHEMA.name, 'stock_branch_snapshots')
  assert.equal(byName.get('branch_code')?.type, 'text')
  assert.equal(byName.get('branch_code')?.unique, true)
  assert.equal(byName.get('summary')?.type, 'json')
  assert.equal(byName.get('records')?.type, 'json')
  assert.equal(byName.get('revision')?.type, 'number')
  assert.equal(byName.get('deleted')?.type, 'bool', 'deletion marker must distinguish explicit deletion from missing data')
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
    isCompatibleStockSnapshotCollection({ ...existing, fields: fields.map((field) => field.name === 'branch_code' ? { ...field, unique: false } : field) }),
    false,
    'incompatible branch uniqueness must be rejected',
  )

  console.log('STOCK SNAPSHOT SCHEMA CHECKS PASSED')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
