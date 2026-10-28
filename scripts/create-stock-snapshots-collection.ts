import fs from 'node:fs'
import path from 'node:path'
import {
  STOCK_SNAPSHOT_COLLECTION_SCHEMA,
  buildStockSnapshotCollectionRepair,
  hasPrivateStockSnapshotRules,
  isCompatibleStockSnapshotCollection,
} from '../server/stockSnapshotsSchema.ts'

const PB_URL = (process.env.POCKETBASE_URL || 'https://bpservice.biz.id/pb').replace(/\/$/, '')
const APPLY = process.argv.includes('--apply')

async function readError(response: Response): Promise<string> {
  const body = await response.text().catch(() => '')
  return `${response.status} ${response.statusText}${body ? `: ${body.slice(0, 800)}` : ''}`
}

async function main() {
  if (!APPLY) {
    console.log('Dry run only. No PocketBase request was made.')
    console.log('To provision the collection explicitly, rerun with --apply.')
    console.log(JSON.stringify(STOCK_SNAPSHOT_COLLECTION_SCHEMA, null, 2))
    return
  }

  const credentialPath = path.resolve(process.cwd(), '.pb_su_cred')
  if (!fs.existsSync(credentialPath)) throw new Error(`Kredensial tidak ditemukan: ${credentialPath}`)
  const credentials = JSON.parse(fs.readFileSync(credentialPath, 'utf8')) as { identity?: string; password?: string }
  if (!credentials.identity || !credentials.password) throw new Error('Kredensial PocketBase superuser tidak lengkap.')

  const login = await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: credentials.identity, password: credentials.password }),
  })
  if (!login.ok) throw new Error(`Login PocketBase gagal: ${await readError(login)}`)
  const loginPayload = await login.json() as { token?: string }
  if (!loginPayload.token) throw new Error('PocketBase tidak memberikan token superuser.')
  const headers = { Authorization: loginPayload.token, 'Content-Type': 'application/json' }

  const query = new URLSearchParams({ filter: `name="${STOCK_SNAPSHOT_COLLECTION_SCHEMA.name}"`, perPage: '2' })
  const list = await fetch(`${PB_URL}/api/collections?${query.toString()}`, { headers })
  if (!list.ok) throw new Error(`Gagal membaca koleksi PocketBase: ${await readError(list)}`)
  const listPayload = await list.json() as { items?: any[] }
  const existingItems = listPayload.items || []
  if (existingItems.length > 1) throw new Error('Ditemukan lebih dari satu koleksi dengan nama snapshot stok.')

  if (existingItems.length === 0) {
    const created = await fetch(`${PB_URL}/api/collections`, {
      method: 'POST',
      headers,
      body: JSON.stringify(STOCK_SNAPSHOT_COLLECTION_SCHEMA),
    })
    if (!created.ok) throw new Error(`Gagal membuat koleksi snapshot stok: ${await readError(created)}`)
    console.log('PocketBase collection stock_branch_snapshots created and locked.')
    return
  }

  let existing = existingItems[0]
  if (!isCompatibleStockSnapshotCollection(existing)) {
    const repair = buildStockSnapshotCollectionRepair(existing)
    if (!repair) {
      throw new Error('Koleksi stock_branch_snapshots memiliki struktur field berbeda; tidak ada perubahan yang dilakukan.')
    }

    const repaired = await fetch(`${PB_URL}/api/collections/${encodeURIComponent(existing.id)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(repair),
    })
    if (!repaired.ok) throw new Error(`Gagal memperbaiki batas field snapshot stok: ${await readError(repaired)}`)
    existing = await repaired.json() as any
    if (!isCompatibleStockSnapshotCollection(existing)) {
      throw new Error('PocketBase belum menerapkan konfigurasi batas field snapshot stok yang diharapkan.')
    }
    console.log('PocketBase collection stock_branch_snapshots field limits repaired in place; existing records preserved.')
  }

  if (hasPrivateStockSnapshotRules(existing)) {
    console.log('PocketBase collection stock_branch_snapshots already exists and is compatible.')
    return
  }

  const locked = await fetch(`${PB_URL}/api/collections/${encodeURIComponent(existing.id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
    }),
  })
  if (!locked.ok) throw new Error(`Gagal mengunci aturan koleksi snapshot stok: ${await readError(locked)}`)
  console.log('PocketBase collection stock_branch_snapshots rules locked.')
}

main().catch((error) => {
  console.error('[stock-snapshot-provision]', error?.message || error)
  process.exit(1)
})
