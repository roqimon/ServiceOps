import assert from 'node:assert/strict'

const uploadedAt = '2026-10-28T00:00:00.000Z'
const plbSummary: any = {
  plant: 'PLB', warehouseNumber: 'PLB', fileName: 'Stock26.xlsx',
  skuCount: 1, totalQty: 2, binsCount: 1, uploadedAt,
}
const plbRecord: any = {
  id: 'PLB_AX-1_A-01_1', plant: 'PLB', warehouseNumber: 'PLB', material: 'AX-1',
  normalizedMaterial: 'AX-1', description: 'AX part', storageLocation: 'PPLB', storageBin: 'A-01',
  qty: 2, uom: 'PC', sourceFile: 'Stock26.xlsx', uploadedAt,
}

async function main() {
  const syncModule = await import('../src/services/stockSnapshotSync.ts').catch((error) => {
    assert.fail(`stock snapshot synchronization is missing: ${String(error?.message || error)}`)
  })
  const { synchronizeStockSnapshotCache, saveStockSnapshotToServer, deleteStockSnapshotFromServer, clearStockSnapshotsFromServer } = syncModule

  const cache = {
    summaries: new Map<string, any>([
      ['PLB', { ...plbSummary, snapshotVersion: 'old-plb:1', snapshotRevision: 1 }],
      ['SBY', { ...plbSummary, plant: 'SBY', fileName: 'local-sby.xlsx' }],
    ]),
    records: new Map<string, any[]>([['PLB', [{ ...plbRecord, qty: 1 }]], ['SBY', [{ ...plbRecord, plant: 'SBY' }]]]),
    async listSummaries() { return [...this.summaries.values()] },
    async getSummary(plant: string) { return this.summaries.get(plant) || null },
    async save(plant: string, summary: any, records: any[]) {
      this.summaries.set(plant, summary)
      this.records.set(plant, records)
    },
    async remove(plant: string) {
      this.summaries.delete(plant)
      this.records.delete(plant)
    },
    async clear() {
      this.summaries.clear()
      this.records.clear()
    },
  }

  const remoteSnapshot = {
    plant: 'PLB', summary: plbSummary, records: [plbRecord], revision: 2,
    version: 'pb-row-2:2', uploadedBy: 'PLB Editor', uploadedAt,
  }
  const api: any = {
    async list() {
      return { snapshots: [{ plant: 'PLB', summary: plbSummary, revision: 2, version: remoteSnapshot.version, uploadedBy: 'PLB Editor', uploadedAt }], deletedSnapshots: [] }
    },
    async get() { return remoteSnapshot },
    async put(_plant: string, _summary: any, _records: any[], expectedVersion: string | null) {
      assert.equal(expectedVersion, remoteSnapshot.version, 'upload must use the server version it was based on')
      return { ...remoteSnapshot, revision: 3, version: 'pb-row-2:3', summary: { ...plbSummary, fileName: 'new.xlsx' } }
    },
    async remove() {},
    async clear() {},
  }

  const synchronized = await synchronizeStockSnapshotCache(api, cache)
  assert.equal(synchronized.status, 'online')
  assert.equal(cache.summaries.get('PLB')?.snapshotVersion, remoteSnapshot.version)
  assert.equal(cache.records.get('PLB')?.[0]?.qty, 2, 'changed server snapshot must replace the cache')
  assert.equal(cache.summaries.get('SBY')?.fileName, 'local-sby.xlsx', 'local-only cache must not be erased by an empty server listing for that plant')
  assert.deepEqual(synchronized.localOnlyPlants, ['SBY'])

  const cacheWriteFailure = await synchronizeStockSnapshotCache({
    ...api,
    async list() {
      return { snapshots: [{ plant: 'PLB', summary: plbSummary, revision: 3, version: 'pb-row-2:3', uploadedBy: 'PLB Editor', uploadedAt }], deletedSnapshots: [] }
    },
    async get() { return { ...remoteSnapshot, revision: 3, version: 'pb-row-2:3' } },
  }, { ...cache, async save() { throw new Error('IndexedDB quota exceeded') } })
  assert.equal(cacheWriteFailure.status, 'cache-error', 'a readable server with a failed local write must not be labeled offline')
  assert.match(cacheWriteFailure.error || '', /IndexedDB quota exceeded/)
  assert.equal(cache.summaries.get('PLB')?.snapshotVersion, remoteSnapshot.version, 'failed cache writes preserve the last cached version')

  const invalidServerManifest = await synchronizeStockSnapshotCache({
    ...api,
    async list() { return { snapshots: [{ plant: 'PLB', summary: plbSummary, revision: 0, version: '', uploadedBy: 'PLB Editor', uploadedAt }], deletedSnapshots: [] } },
  }, cache)
  assert.equal(invalidServerManifest.status, 'offline', 'invalid server manifest metadata must be reported as a server read error')
  assert.match(invalidServerManifest.error || '', /Metadata snapshot server tidak valid/)

  const invalidServerSummary = await synchronizeStockSnapshotCache({
    ...api,
    async list() {
      return { snapshots: [{ plant: 'PLB', summary: { ...plbSummary, fileName: '' }, revision: 3, version: 'pb-row-2:3', uploadedBy: 'PLB Editor', uploadedAt }], deletedSnapshots: [] }
    },
    async get() { return { ...remoteSnapshot, revision: 3, version: 'pb-row-2:3' } },
  }, { ...cache, async listSummaries() { return [] } })
  assert.equal(invalidServerSummary.status, 'offline', 'a malformed active summary must be rejected before syncing')
  assert.match(invalidServerSummary.error || '', /Metadata snapshot server tidak valid/)

  const summariesBeforeOffline = await cache.listSummaries()
  const recordsBeforeOffline = structuredClone([...cache.records.entries()])
  const offline = await synchronizeStockSnapshotCache({ ...api, async list() { throw new Error('network unavailable') } }, cache)
  assert.equal(offline.status, 'offline')
  assert.deepEqual(await cache.listSummaries(), summariesBeforeOffline, 'failed server read must retain cached summaries')
  assert.deepEqual([...cache.records.entries()], recordsBeforeOffline, 'failed server read must retain cached records')

  const missingWithoutTombstone = await synchronizeStockSnapshotCache({ ...api, async list() { return { snapshots: [], deletedSnapshots: [] } } }, cache)
  assert.equal(missingWithoutTombstone.status, 'stale', 'a missing row without an explicit delete marker is an inconsistency')
  assert.equal(cache.summaries.has('PLB'), true, 'a missing server row without a tombstone must preserve shared cache')
  assert.deepEqual(missingWithoutTombstone.missingOnServerPlants, ['PLB'])

  const staleTombstone = await synchronizeStockSnapshotCache({
    ...api,
    async list() { return { snapshots: [], deletedSnapshots: [{ plant: 'PLB', revision: 1, version: 'pb-row-2:1', uploadedBy: 'PLB Editor', uploadedAt }] } },
  }, cache)
  assert.equal(staleTombstone.status, 'stale', 'an older tombstone cannot silently hide a newer cached snapshot')
  assert.equal(cache.summaries.has('PLB'), true, 'an older tombstone must preserve shared cache')
  assert.deepEqual(staleTombstone.missingOnServerPlants, ['PLB'])

  const afterRemoteDelete = await synchronizeStockSnapshotCache({
    ...api,
    async list() { return { snapshots: [], deletedSnapshots: [{ plant: 'PLB', revision: 3, version: 'pb-row-2:3', uploadedBy: 'PLB Editor', uploadedAt }] } },
  }, cache)
  assert.equal(afterRemoteDelete.status, 'online')
  assert.equal(cache.summaries.has('PLB'), false, 'an explicit server tombstone removes the previously shared cache copy')
  assert.equal(cache.summaries.has('SBY'), true, 'a legacy local-only snapshot must remain until a user explicitly handles it')

  let failedPut = false
  const failingApi = { ...api, async put() { throw new Error('server unavailable') } }
  const beforeFailedPut = await cache.listSummaries()
  try {
    await saveStockSnapshotToServer(failingApi, cache, 'PLB', { ...plbSummary, fileName: 'retry.xlsx' }, [plbRecord])
  } catch { failedPut = true }
  assert.equal(failedPut, true)
  assert.deepEqual(await cache.listSummaries(), beforeFailedPut, 'failed upload must not modify cache')

  const saved = await saveStockSnapshotToServer(api, cache, 'PLB', { ...plbSummary, fileName: 'new.xlsx' }, [plbRecord])
  assert.equal(saved.cacheUpdated, true)
  assert.equal(cache.summaries.get('PLB')?.snapshotVersion, 'pb-row-2:3', 'cache advances only after server confirmation')

  let failedDelete = false
  const deleteFailApi = { ...api, async remove() { throw new Error('server unavailable') } }
  const beforeFailedDelete = await cache.listSummaries()
  try { await deleteStockSnapshotFromServer(deleteFailApi, cache, 'PLB') } catch { failedDelete = true }
  assert.equal(failedDelete, true)
  assert.deepEqual(await cache.listSummaries(), beforeFailedDelete, 'failed delete must retain cache')

  await deleteStockSnapshotFromServer(api, cache, 'PLB')
  assert.equal(cache.summaries.has('PLB'), false, 'explicit confirmed delete removes the local cached snapshot')
  assert.equal(cache.summaries.has('SBY'), true, 'deleting one plant must preserve other plants')

  let failedClear = false
  const clearFailApi = { ...api, async clear() { throw new Error('server unavailable') } }
  try { await clearStockSnapshotsFromServer(clearFailApi, cache) } catch { failedClear = true }
  assert.equal(failedClear, true)
  assert.equal(cache.summaries.has('SBY'), true, 'failed clear must retain local data')

  await clearStockSnapshotsFromServer(api, cache)
  assert.equal(cache.summaries.size, 0, 'explicit confirmed clear removes cached snapshots')

  let expectedTombstoneVersion = ''
  const tombstoneApi = {
    ...api,
    async list() {
      return {
        snapshots: [],
        deletedSnapshots: [{ plant: 'PLB', revision: 3, version: 'deleted-row:3', uploadedBy: 'PLB Editor', uploadedAt }],
      }
    },
    async put(_plant: string, _summary: any, _records: any[], expectedVersion: string | null) {
      expectedTombstoneVersion = String(expectedVersion)
      return { ...remoteSnapshot, revision: 4, version: 'deleted-row:4', summary: { ...plbSummary, fileName: 'restored.xlsx' } }
    },
  }
  await saveStockSnapshotToServer(tombstoneApi, cache, 'PLB', { ...plbSummary, fileName: 'restored.xlsx' }, [plbRecord])
  assert.equal(expectedTombstoneVersion, 'deleted-row:3', 'explicit re-upload must advance the tombstone version, not recreate from null')

  console.log('STOCK SNAPSHOT SYNC CHECKS PASSED')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
