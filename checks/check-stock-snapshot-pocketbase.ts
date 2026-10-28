import assert from 'node:assert/strict'

const uploadedAt = '2026-10-28T01:00:00.000Z'
const summary = {
  plant: 'PLB', warehouseNumber: 'PLB', fileName: 'Stock26.xlsx',
  skuCount: 1, totalQty: 2, binsCount: 1, uploadedAt: 'client-time-is-not-authoritative',
}
const records = [{
  id: 'PLB_AX-1_A-01_1', plant: 'PLB', warehouseNumber: 'PLB', material: 'AX-1',
  normalizedMaterial: 'AX-1', description: 'AX part', storageLocation: 'PPLB', storageBin: 'A-01',
  qty: 2, uom: 'PC', sourceFile: 'untrusted.xlsx', uploadedAt: 'client-time-is-not-authoritative',
}]

async function main() {
  const module = await import('../server/stockSnapshotsPocketBase.ts').catch((error) => {
    assert.fail(`PocketBase stock snapshot adapter is missing: ${String(error?.message || error)}`)
  })
  let now = uploadedAt
  let idSequence = 0
  const rows = new Map<string, any>()
  const requests: Array<{ method: string; url: string; body?: any; authorization?: string }> = []

  const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input))
    const method = String(init?.method || 'GET').toUpperCase()
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const authorization = new Headers(init?.headers).get('Authorization') || undefined
    requests.push({ method, url: url.toString(), body, authorization })

    if (url.pathname.endsWith('/records') && method === 'GET') {
      const filter = url.searchParams.get('filter') || ''
      const branchMatch = filter.match(/branch_code="([A-Z0-9]+)"/)
      const items = [...rows.values()].filter((row) => !branchMatch || row.branch_code === branchMatch[1])
      return Response.json({ items, totalPages: 1 })
    }
    if (url.pathname.endsWith('/records') && method === 'POST') {
      const id = `pb-row-${++idSequence}`
      const row = { ...body, id, created: now, updated: now }
      rows.set(id, row)
      return Response.json(row, { status: 200 })
    }
    const recordMatch = url.pathname.match(/\/records\/([^/]+)$/)
    if (recordMatch && method === 'PATCH') {
      const id = decodeURIComponent(recordMatch[1])
      const current = rows.get(id)
      if (!current) return Response.json({ error: 'missing' }, { status: 404 })
      const row = { ...current, ...body, updated: now }
      rows.set(id, row)
      return Response.json(row)
    }
    if (recordMatch && method === 'DELETE') {
      rows.delete(decodeURIComponent(recordMatch[1]))
      return new Response(null, { status: 204 })
    }
    return Response.json({ error: `unexpected ${method} ${url.pathname}` }, { status: 500 })
  }

  const store = module.createPocketBaseStockSnapshotStore({
    baseUrl: 'https://pb.test',
    getToken: async () => 'server-only-token',
    fetcher,
    now: () => new Date(now),
  })

  const first = await store.put({ plant: 'PLB', summary, records: records as any, expectedVersion: null, uploadedBy: 'PLB Editor' })
  assert.equal(first?.revision, 1)
  assert.equal(first?.version, 'pb-row-1:1')
  assert.equal(first?.summary.uploadedAt, uploadedAt, 'server time replaces untrusted browser time')
  assert.equal(first?.records[0]?.sourceFile, 'Stock26.xlsx', 'server filename replaces row-level client metadata')
  assert.equal(first?.uploadedBy, 'PLB Editor')
  assert.equal([...rows.values()][0].records[0].uploadedAt, uploadedAt)
  assert.ok(requests.every((request) => request.authorization === 'server-only-token'), 'PocketBase requests use only the server credential')

  const beforeConflict = structuredClone([...rows.values()])
  const stale = await store.put({ plant: 'PLB', summary, records: records as any, expectedVersion: null, uploadedBy: 'stale editor' })
  assert.equal(stale, null, 'stale create must be rejected')
  assert.deepEqual([...rows.values()], beforeConflict, 'stale write must not change PocketBase records')

  now = '2026-10-28T02:00:00.000Z'
  const updated = await store.put({
    plant: 'PLB', summary: { ...summary, totalQty: 4 }, records: [{ ...records[0], qty: 4 }] as any,
    expectedVersion: first!.version, uploadedBy: 'PLB Editor',
  })
  assert.equal(updated?.revision, 2)
  assert.notEqual(updated?.version, first?.version)
  assert.equal(updated?.records[0]?.qty, 4)

  const manifest = await store.list()
  assert.equal(manifest.length, 1)
  assert.equal('records' in manifest[0], false, 'manifest should not return the full stock payload')
  assert.equal(manifest[0].deleted, false)

  assert.equal(await store.remove('PLB', first!.version, 'PLB Editor'), false, 'delete with stale version must be rejected')
  assert.equal(rows.size, 1)
  assert.equal(await store.remove('PLB', updated!.version, 'PLB Editor'), true)
  assert.equal(rows.size, 1, 'delete must keep a small server tombstone for other devices')
  assert.equal([...rows.values()][0].deleted, true)
  assert.deepEqual([...rows.values()][0].records, [], 'tombstone must clear the stock payload')
  assert.equal(await store.get('PLB'), null, 'deleted snapshots are not returned as active stock')
  const tombstone = await store.list()
  assert.equal(tombstone[0].deleted, true)
  assert.equal(tombstone[0].version, 'pb-row-1:3')

  now = '2026-10-28T02:30:00.000Z'
  const reuploaded = await store.put({
    plant: 'PLB', summary, records: records as any, expectedVersion: tombstone[0].version, uploadedBy: 'PLB Editor',
  })
  assert.equal(reuploaded?.deleted, false)
  assert.equal(reuploaded?.revision, 4, 're-upload advances the same row after its tombstone revision')

  await store.put({ plant: 'SBY', summary: { ...summary, plant: 'SBY' }, records: [{ ...records[0], plant: 'SBY' }] as any, expectedVersion: null, uploadedBy: 'superuser' })
  assert.equal(await store.clear('superuser'), 2)
  assert.equal(rows.size, 2, 'clear must retain revision tombstones for all deleted branches')
  assert.ok([...rows.values()].every((row) => row.deleted && row.records.length === 0))

  console.log('STOCK SNAPSHOT POCKETBASE ADAPTER CHECKS PASSED')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
