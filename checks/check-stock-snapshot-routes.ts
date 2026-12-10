import assert from 'node:assert/strict'
import Fastify from 'fastify'

type TestSnapshot = {
  plant: string
  summary: Record<string, unknown>
  records: Array<Record<string, unknown>>
  revision: number
  version: string
  uploadedBy: string
  uploadedAt: string
}

const now = '2026-10-28T00:00:00.000Z'
const summary = {
  plant: 'PLB',
  warehouseNumber: 'PLB',
  fileName: 'Stock26.xlsx',
  skuCount: 1,
  totalQty: 2,
  binsCount: 1,
  uploadedAt: now,
}
const record = {
  id: 'PLB_AX-1_A-01_PPLB_1',
  plant: 'PLB',
  warehouseNumber: 'PLB',
  material: 'AX-1',
  normalizedMaterial: 'AX-1',
  description: 'AX part',
  storageLocation: 'PPLB',
  storageBin: 'A-01',
  qty: 2,
  uom: 'PC',
  sourceFile: 'Stock26.xlsx',
  uploadedAt: now,
}

async function main() {
  const routeModule = await import('../server/stockSnapshotsApi.ts').catch((error) => {
    assert.fail(`stock snapshot route module is missing: ${String(error?.message || error)}`)
  })
  const { registerStockSnapshotsApi } = routeModule
  const rows = new Map<string, TestSnapshot>()
  let sequence = 0

  const store = {
    list: async () => [...rows.values()],
    get: async (plant: string) => {
      const snapshot = rows.get(plant)
      return snapshot && !snapshot.deleted ? snapshot : null
    },
    put: async (input: any): Promise<TestSnapshot | null> => {
      const current = rows.get(input.plant)
      if (current ? input.expectedVersion !== current.version : input.expectedVersion !== null) return null
      const revision = (current?.revision || 0) + 1
      const saved: TestSnapshot = {
        plant: input.plant,
        summary: input.summary,
        records: input.records,
        revision,
        version: `record-${++sequence}:${revision}`,
        uploadedBy: input.uploadedBy,
        uploadedAt: now,
        deleted: false,
      }
      rows.set(input.plant, saved)
      return saved
    },
    remove: async (plant: string, expectedVersion: string, deletedBy: string): Promise<boolean> => {
      const current = rows.get(plant)
      if (!current || current.deleted || current.version !== expectedVersion) return false
      const revision = current.revision + 1
      rows.set(plant, {
        ...current,
        summary: { plant, warehouseNumber: plant, fileName: '', skuCount: 0, totalQty: 0, binsCount: 0, uploadedAt: now },
        records: [],
        revision,
        version: `${current.version.split(':')[0]}:${revision}`,
        uploadedBy: deletedBy,
        uploadedAt: now,
        deleted: true,
      })
      return true
    },
    clear: async (deletedBy: string) => {
      const active = [...rows.values()].filter((snapshot) => !snapshot.deleted)
      const count = active.length
      for (const snapshot of active) await store.remove(snapshot.plant, snapshot.version, deletedBy)
      return count
    },
  }

  const authenticate = async (req: any, reply: any) => {
    const branchCode = String(req.headers['x-test-branch'] || '').toUpperCase()
    if (!branchCode) {
      reply.status(401).send({ ok: false, error: 'auth required' })
      return null
    }
    return {
      identity: `test-${branchCode}`,
      branchCode,
      isSuperUser: req.headers['x-test-super'] === 'true',
    }
  }

  const app = Fastify({ logger: false })
  let broadcasts = 0
  await registerStockSnapshotsApi(app, {
    authenticateRead: authenticate,
    authenticateWrite: authenticate,
    onChanged: () => { broadcasts++ },
    store,
  })

  const anonymous = await app.inject({ method: 'GET', url: '/api/stock-snapshots' })
  assert.equal(anonymous.statusCode, 401, 'anonymous readers must be rejected')

  const denied = await app.inject({
    method: 'PUT',
    url: '/api/stock-snapshots/SBY',
    headers: { 'x-test-branch': 'PLB' },
    payload: { summary: { ...summary, plant: 'SBY' }, records: [{ ...record, plant: 'SBY' }], expectedVersion: null },
  })
  assert.equal(denied.statusCode, 403, 'branch editor must not write a different plant')
  assert.equal(rows.size, 0, 'rejected cross-branch writes must not mutate storage')
  assert.equal(broadcasts, 0, 'read and rejected write should not publish update events')

  const created = await app.inject({
    method: 'PUT',
    url: '/api/stock-snapshots/PLB',
    headers: { 'x-test-branch': 'PLB' },
    payload: { summary, records: [record], expectedVersion: null },
  })
  assert.equal(created.statusCode, 200, `owner should create snapshot: ${created.body}`)
  assert.equal(rows.get('PLB')?.revision, 1)

  const stableBeforeEmpty = rows.get('PLB')
  const emptyReplace = await app.inject({
    method: 'PUT',
    url: '/api/stock-snapshots/PLB',
    headers: { 'x-test-branch': 'PLB' },
    payload: { summary, records: [], expectedVersion: stableBeforeEmpty?.version },
  })
  assert.equal(emptyReplace.statusCode, 400, 'empty snapshot cannot silently replace existing data')
  assert.deepEqual(rows.get('PLB'), stableBeforeEmpty, 'empty upload must leave prior snapshot untouched')

  const wrongPlantRecord = await app.inject({
    method: 'PUT',
    url: '/api/stock-snapshots/PLB',
    headers: { 'x-test-branch': 'PLB' },
    payload: { summary, records: [{ ...record, plant: 'SBY' }], expectedVersion: stableBeforeEmpty?.version },
  })
  assert.equal(wrongPlantRecord.statusCode, 400, 'mixed-plant records must be rejected')
  assert.deepEqual(rows.get('PLB'), stableBeforeEmpty, 'wrong-plant data must not replace current snapshot')

  const wrongSummary = await app.inject({
    method: 'PUT',
    url: '/api/stock-snapshots/PLB',
    headers: { 'x-test-branch': 'PLB' },
    payload: { summary: { ...summary, totalQty: 99 }, records: [record], expectedVersion: stableBeforeEmpty?.version },
  })
  assert.equal(wrongSummary.statusCode, 400, 'summary counts must match snapshot records')
  assert.deepEqual(rows.get('PLB'), stableBeforeEmpty, 'inconsistent summary must not replace current snapshot')

  const updated = await app.inject({
    method: 'PUT',
    url: '/api/stock-snapshots/PLB',
    headers: { 'x-test-branch': 'PLB' },
    payload: {
      summary: { ...summary, fileName: 'Stock26-revised.xlsx', totalQty: 4 },
      records: [{ ...record, qty: 4 }],
      expectedVersion: stableBeforeEmpty?.version,
    },
  })
  assert.equal(updated.statusCode, 200, `owner should replace their current snapshot: ${updated.body}`)
  assert.equal(rows.get('PLB')?.revision, 2, 'replacement increments the server revision')
  assert.equal(rows.get('PLB')?.records[0]?.qty, 4)

  const staleWrite = await app.inject({
    method: 'PUT',
    url: '/api/stock-snapshots/PLB',
    headers: { 'x-test-branch': 'PLB' },
    payload: { summary, records: [record], expectedVersion: stableBeforeEmpty?.version },
  })
  assert.equal(staleWrite.statusCode, 409, 'stale create/update version must conflict')
  assert.equal(rows.get('PLB')?.revision, 2, 'conflict must leave the newer snapshot untouched')

  const superWrite = await app.inject({
    method: 'PUT',
    url: '/api/stock-snapshots/SBY',
    headers: { 'x-test-branch': 'HO', 'x-test-super': 'true' },
    payload: { summary: { ...summary, plant: 'SBY' }, records: [{ ...record, plant: 'SBY' }], expectedVersion: null },
  })
  assert.equal(superWrite.statusCode, 200, 'superuser should write another plant')

  const regularClear = await app.inject({
    method: 'DELETE',
    url: '/api/stock-snapshots',
    headers: { 'x-test-branch': 'PLB' },
  })
  assert.equal(regularClear.statusCode, 403, 'clear-all must be restricted to superusers')
  assert.equal(rows.size, 2, 'rejected clear-all must preserve every snapshot')

  const plbVersion = rows.get('PLB')!.version
  const deleted = await app.inject({
    method: 'DELETE',
    url: '/api/stock-snapshots/PLB',
    headers: { 'x-test-branch': 'PLB' },
    payload: { expectedVersion: plbVersion },
  })
  assert.equal(deleted.statusCode, 200, 'owner should explicitly delete their snapshot')
  assert.equal(rows.has('PLB'), true, 'explicit deletion leaves a revision tombstone on the server')
  assert.equal(rows.get('PLB')?.deleted, true)
  assert.equal(rows.get('PLB')?.records.length, 0, 'tombstone must not retain stock payload')
  assert.equal(rows.has('SBY'), true, 'deleting one plant must preserve all other plants')

  const manifestAfterDelete = await app.inject({
    method: 'GET',
    url: '/api/stock-snapshots',
    headers: { 'x-test-branch': 'PLB' },
  })
  const manifestBody = manifestAfterDelete.json()
  assert.deepEqual(manifestBody.snapshots.map((snapshot: any) => snapshot.plant), ['SBY'])
  assert.deepEqual(manifestBody.deletedSnapshots.map((snapshot: any) => snapshot.plant), ['PLB'])

  const tombstoneVersion = rows.get('PLB')!.version
  const explicitReupload = await app.inject({
    method: 'PUT',
    url: '/api/stock-snapshots/PLB',
    headers: { 'x-test-branch': 'PLB' },
    payload: { summary, records: [record], expectedVersion: tombstoneVersion },
  })
  assert.equal(explicitReupload.statusCode, 200, 'a fresh explicit upload can replace the tombstone')
  assert.equal(rows.get('PLB')?.deleted, false)
  assert.equal(rows.get('PLB')?.revision, 4, 're-upload advances the revision after the deletion marker')

  const cleared = await app.inject({
    method: 'DELETE',
    url: '/api/stock-snapshots',
    headers: { 'x-test-branch': 'HO', 'x-test-super': 'true' },
  })
  assert.equal(cleared.statusCode, 200, 'superuser should explicitly clear all snapshots')
  assert.equal(rows.size, 2, 'clear-all leaves only tombstones so other devices can observe explicit deletion')
  assert.equal(broadcasts, 6, 'each successful stock write should publish exactly one update event')
  assert.ok([...rows.values()].every((snapshot) => snapshot.deleted && snapshot.records.length === 0))

  await app.close()
  console.log('STOCK SNAPSHOT ROUTE CHECKS PASSED')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
