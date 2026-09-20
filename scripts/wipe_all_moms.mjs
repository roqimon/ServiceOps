import fs from 'node:fs'
import path from 'node:path'

async function main() {
  console.log('=== ServiceOps: Wipe All MOMs & Actions ===\n')

  // 1. Clean local data/ JSON files
  const dataDir = path.resolve('data')
  if (fs.existsSync(dataDir)) {
    const files = fs.readdirSync(dataDir)
    for (const f of files) {
      if (f.startsWith('db') && f.endsWith('.json')) {
        const filePath = path.join(dataDir, f)
        try {
          const raw = fs.readFileSync(filePath, 'utf8')
          const json = JSON.parse(raw)
          let modified = false

          if (Array.isArray(json.moms) && json.moms.length > 0) {
            console.log(`[File ${f}] Removing ${json.moms.length} moms`)
            json.moms = []
            modified = true
          } else if (!json.moms) {
            json.moms = []
            modified = true
          }

          if (Array.isArray(json.momActions) && json.momActions.length > 0) {
            console.log(`[File ${f}] Removing ${json.momActions.length} momActions`)
            json.momActions = []
            modified = true
          } else if (!json.momActions) {
            json.momActions = []
            modified = true
          }

          if (modified) {
            fs.writeFileSync(filePath, JSON.stringify(json, null, 2), 'utf8')
            console.log(`[File ${f}] Updated successfully.`)
          }
        } catch (err) {
          console.error(`[File ${f}] Error:`, err.message)
        }
      }
    }
  }

  // 2. Clean PocketBase records
  const pbUrls = ['http://127.0.0.1:8090', 'https://bpservice.biz.id/pb']
  let pbBaseUrl = null

  for (const u of pbUrls) {
    try {
      const res = await fetch(`${u}/api/health`, { signal: AbortSignal.timeout(3000) })
      if (res.ok) {
        pbBaseUrl = u
        console.log(`\nConnected to PocketBase at: ${pbBaseUrl}`)
        break
      }
    } catch {}
  }

  if (!pbBaseUrl) {
    // Try records endpoint directly
    for (const u of pbUrls) {
      try {
        const res = await fetch(`${u}/api/collections/branch_databases/records?perPage=1`, { signal: AbortSignal.timeout(3000) })
        if (res.ok) {
          pbBaseUrl = u
          console.log(`\nConnected to PocketBase at: ${pbBaseUrl}`)
          break
        }
      } catch {}
    }
  }

  if (pbBaseUrl) {
    try {
      const recRes = await fetch(`${pbBaseUrl}/api/collections/branch_databases/records?perPage=50`)
      if (recRes.ok) {
        const listData = await recRes.json()
        const records = listData.items || []
        console.log(`Found ${records.length} branch_databases records in PocketBase.`)

        for (const rec of records) {
          const branchCode = rec.branch_code || 'UNKNOWN'
          let branchDb = rec.data
          if (typeof branchDb === 'string') {
            try {
              branchDb = JSON.parse(branchDb)
            } catch (e) {
              branchDb = null
            }
          }

          if (!branchDb || typeof branchDb !== 'object') continue

          const mCount = Array.isArray(branchDb.moms) ? branchDb.moms.length : 0
          const aCount = Array.isArray(branchDb.momActions) ? branchDb.momActions.length : 0

          if (mCount > 0 || aCount > 0) {
            console.log(`[PocketBase Branch ${branchCode}] Found ${mCount} moms and ${aCount} actions. Wiping...`)
            branchDb.moms = []
            branchDb.momActions = []
            branchDb.updatedAt = new Date().toISOString()

            const patchRes = await fetch(`${pbBaseUrl}/api/collections/branch_databases/records/${rec.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                data: branchDb,
                updated_at: new Date().toISOString()
              })
            })

            if (patchRes.ok) {
              console.log(`[PocketBase Branch ${branchCode}] Successfully wiped and saved.`)
            } else {
              const errText = await patchRes.text()
              console.error(`[PocketBase Branch ${branchCode}] Failed to update:`, errText)
            }
          } else {
            console.log(`[PocketBase Branch ${branchCode}] Already clean (0 moms, 0 actions).`)
          }
        }
      } else {
        console.error('Failed to list branch_databases:', await recRes.text())
      }
    } catch (err) {
      console.error('PocketBase sync error:', err.message)
    }
  } else {
    console.warn('\nCould not connect to PocketBase instance.')
  }

  console.log('\n=== Finished wiping MOM data ===')
}

main().catch(console.error)
