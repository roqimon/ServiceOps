import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import {
  getWaBotStatus,
  getWaBotHistory,
  initWaBot,
  disconnectWa,
  sendTextMessage,
  clearWaBotHistory,
  getBranchesWithSavedSessions,
  getBranchSession,
} from './server/waBotService.ts'
import {
  getAlertSettings,
  saveAlertSettings,
  checkAndDispatchServiceAlerts,
} from './server/waAlertService.ts'
import {
  getFonnteConfig,
  saveFonnteConfig,
  checkFonnteDevice,
  getFonnteQR,
  sendFonnteMessage,
} from './server/waFonnteService.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function getLocalIp(): string {
  const interfaces = os.networkInterfaces()
  // Prioritaskan adapter Wi-Fi
  for (const name of Object.keys(interfaces)) {
    if (/wi-fi|wlan|wireless/i.test(name)) {
      for (const iface of interfaces[name] || []) {
        if (iface.family === 'IPv4' && !iface.internal) return iface.address
      }
    }
  }
  // Fallback interface LAN / Ethernet lainnya
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('172.20.')) {
        return iface.address
      }
    }
  }
  return '127.0.0.1'
}

function diskStoragePlugin() {
  const dataDir = path.resolve(__dirname, 'data')
  const dbFile = path.join(dataDir, 'db.json')
  const bakFile = path.join(dataDir, 'db.json.bak')
  const tmpFile = path.join(dataDir, 'db.json.tmp')
  const backupsDir = path.resolve(__dirname, 'backups')
  const dailyDir = path.join(backupsDir, 'daily')
  const intradayDir = path.join(backupsDir, 'intraday')
  // Baseline harian (TIDAK PERNAH ditimpa) + snapshot terbaru, agar reset data
  // tidak ikut merusak salinan hari itu.
  const dailyBaselineDir = path.join(dailyDir, 'baseline')
  const scheduledDir = path.join(backupsDir, 'scheduled')
  const quarantineDir = path.join(backupsDir, 'quarantine')

  let lastSaved = Date.now()
  let lastIntradayTime = 0

  function getDbPaths(branchCode?: string) {
    const code = (branchCode || '').trim().toUpperCase()
    const suffix = code && code !== 'HO' ? `_${code}` : ''
    const bDbFile = path.join(dataDir, `db${suffix}.json`)
    const bBakFile = path.join(dataDir, `db${suffix}.json.bak`)
    const bTmpFile = path.join(dataDir, `db${suffix}.json.tmp`)
    return { dbFile: bDbFile, bakFile: bBakFile, tmpFile: bTmpFile, suffix, code }
  }

  // Pastikan direktori backup tersedia
  for (const dir of [dataDir, backupsDir, dailyDir, intradayDir, dailyBaselineDir, scheduledDir, quarantineDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
  }

  // Inisialisasi lastIntradayTime dari snapshot checkpoint terakhir jika ada
  try {
    if (fs.existsSync(intradayDir)) {
      const existing = fs
        .readdirSync(intradayDir)
        .filter((f) => f.endsWith('.json'))
        .sort()
      if (existing.length > 0) {
        const latest = existing[existing.length - 1]
        const st = fs.statSync(path.join(intradayDir, latest))
        lastIntradayTime = st.mtimeMs
      }
    }
  } catch { /* non-fatal */ }

  function getLocalYMD(d = new Date()): string {
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  function getLocalTimeCode(d = new Date()): string {
    const hours = String(d.getHours()).padStart(2, '0')
    const mins = String(d.getMinutes()).padStart(2, '0')
    const secs = String(d.getSeconds()).padStart(2, '0')
    return `${hours}-${mins}-${secs}`
  }

  // Ringkasan metadata cache untuk performa listing cepat
  const summaryCache = new Map<string, any>()

  function extractSummary(data: any) {
    return {
      plans: Array.isArray(data.servicePlans) ? data.servicePlans.length : 0,
      units: Array.isArray(data.units) ? data.units.length : 0,
      customers: Array.isArray(data.customers) ? data.customers.length : 0,
      mechanics: Array.isArray(data.mechanics) ? data.mechanics.length : 0,
      partRequirements: Array.isArray(data.partRequirements) ? data.partRequirements.length : 0,
      matrix: Array.isArray(data.serviceMatrix) ? data.serviceMatrix.length : 0,
      hasWaSettings: Boolean(data.waAlertSettings),
    }
  }

  function pruneDirectory(dir: string, maxFiles: number) {
    try {
      if (!fs.existsSync(dir)) return
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .sort((a, b) => a.localeCompare(b)) // Urutkan nama (YYYY-MM-DD / timestamp) ASC: tertua di awal

      while (files.length > maxFiles) {
        const oldest = files.shift()
        if (oldest) {
          try {
            fs.unlinkSync(path.join(dir, oldest))
            summaryCache.delete(oldest)
          } catch { /* non-fatal */ }
        }
      }
    } catch (err) {
      console.error('[disk-storage] Error pruning backup dir:', dir, err)
    }
  }

  // ------------------------------------------------------------------
  // SAFETY GATE: cegah kehilangan data akibat reset/timpa yang tidak disengaja
  // ------------------------------------------------------------------
  const SHRINK_MIN_COUNT = 25          // di bawah ini: selalu tolak penurunan besar
  const SHRINK_RATIO = 0.5             // penurunan > 50% pada data besar: tolak

  interface SafetyCheck {
    allow: boolean
    reason: string
    existing: any
    incoming: any
  }

  function countRows(d: any) {
    return {
      units: Array.isArray(d?.units) ? d.units.length : 0,
      plans: Array.isArray(d?.servicePlans) ? d.servicePlans.length : 0,
      customers: Array.isArray(d?.customers) ? d.customers.length : 0,
      parts: Array.isArray(d?.partRequirements) ? d.partRequirements.length : 0,
    }
  }

  /**
   * Bandingkan data yang mau disimpan dengan file yang ada di disk.
   * force=true (pengguna sadar mengganti data) melewati pemeriksaan.
   */
  function safetyCheck(existing: any, incoming: any, force: boolean): SafetyCheck {
    const ex = countRows(existing)
    const inc = countRows(incoming)
    const res: SafetyCheck = { allow: true, reason: '', existing: ex, incoming: inc }
    if (force || !existing) return res

    const kinds: Array<'units' | 'plans' | 'customers' | 'parts'> = ['units', 'plans', 'customers', 'parts']
    for (const k of kinds) {
      const before = ex[k]
      const after = inc[k]
      if (before < SHRINK_MIN_COUNT) continue
      if (after >= before) continue
      const drop = (before - after) / before
      if (drop > SHRINK_RATIO) {
        res.allow = false
        res.reason = `Penurunan drastis pada ${k}: ${before} -> ${after} (${Math.round(drop * 100)}% hilang)`
        return res
      }
    }
    return res
  }

  /** Simpan payload yang ditolak ke folder karantina agar bisa diaudit/dipulihkan. */
  function quarantinePayload(branchCode: string, payload: any, reason: string, check: SafetyCheck) {
    try {
      const stamp = `${getLocalYMD()}_${getLocalTimeCode()}`
      const name = `REJECTED_${branchCode || 'HO'}_${stamp}.json`
      const full = path.join(quarantineDir, name)
      fs.writeFileSync(full, JSON.stringify(payload, null, 2), 'utf8')
      const logFile = path.join(quarantineDir, 'rejections.log')
      const line = `${new Date().toISOString()}\t${branchCode || 'HO'}\t${name}\t${reason}\texisting=${JSON.stringify(check.existing)}\tincoming=${JSON.stringify(check.incoming)}\n`
      fs.appendFileSync(logFile, line, 'utf8')
      pruneDirectory(quarantineDir, 200)
      return name
    } catch (err) {
      console.error('[safety-gate] gagal menyimpan karantina:', err)
      return ''
    }
  }

  function performAutoBackup(data: any, branchCodeOrForce: string | boolean = '', forceIntraday = false) {
    try {
      let branchCode = ''
      if (typeof branchCodeOrForce === 'boolean') {
        forceIntraday = branchCodeOrForce
        branchCode = ''
      } else {
        branchCode = typeof branchCodeOrForce === 'string' ? branchCodeOrForce : ''
      }
      const now = new Date()
      const ymd = getLocalYMD(now)
      const timeCode = getLocalTimeCode(now)
      const content = JSON.stringify(data, null, 2)
      const summary = extractSummary(data)
      const prefix = branchCode && branchCode !== 'HO' ? `${branchCode.toUpperCase()}_` : ''

      // 1a. Baseline harian: dibuat SEKALI per hari dan TIDAK PERNAH ditimpa.
      // Ini yang melindungi dari skenario reset: salinan kondisi awal hari tetap utuh.
      const baselineName = `Baseline_${prefix}${ymd}.json`
      const baselinePath = path.join(dailyBaselineDir, baselineName)
      if (!fs.existsSync(baselinePath)) {
        fs.writeFileSync(baselinePath, content, 'utf8')
        summaryCache.set(`baseline/${baselineName}`, summary)
      }
      pruneDirectory(dailyBaselineDir, 60) // 60 hari riwayat baseline

      // 1b. Snapshot harian terbaru (boleh berubah mengikuti kondisi terkini)
      const dailyFileName = `ServiceOps_Daily_${prefix}${ymd}.json`
      const dailyPath = path.join(dailyDir, dailyFileName)
      fs.writeFileSync(dailyPath, content, 'utf8')
      summaryCache.set(dailyFileName, summary)
      pruneDirectory(dailyDir, 50) // Maksimal 50 hari riwayat

      // 2. Intraday Checkpoints: Mulai jam 08:00 dengan rentang 1 jam (60 menit)
      const currentHour = now.getHours()
      const oneHour = 60 * 60 * 1000
      const isWorkTime = currentHour >= 8
      const shouldSaveIntraday = forceIntraday || (isWorkTime && Date.now() - lastIntradayTime >= oneHour)

      if (shouldSaveIntraday) {
        const intradayFileName = `checkpoint_${prefix}${ymd}_${timeCode}.json`
        const intradayPath = path.join(intradayDir, intradayFileName)
        fs.writeFileSync(intradayPath, content, 'utf8')
        lastIntradayTime = Date.now()
        summaryCache.set(intradayFileName, summary)
        pruneDirectory(intradayDir, 48) // 48 checkpoint rolling (dulu 10 — terlalu cepat terpangkas)
      }
    } catch (err) {
      console.error('[disk-storage] Auto-backup failed:', err)
    }
  }

  const attachMiddlewares = (server: any) => {
    // Jalankan timer auto-backup berkala hanya saat server aktif (dev / preview)
    setInterval(() => {
      try {
        const now = new Date()
        if (now.getHours() >= 8 && fs.existsSync(dbFile)) {
          const oneHour = 60 * 60 * 1000
          if (Date.now() - lastIntradayTime >= oneHour) {
            const content = fs.readFileSync(dbFile, 'utf8')
            const data = JSON.parse(content)
            performAutoBackup(data)
          }
        }
      } catch { /* non-fatal */ }
    }, 2 * 60 * 1000)

    // SSE clients set untuk real-time broadcast
    const sseClients = new Set()

    // Auto-connect WhatsApp bot untuk seluruh cabang yang memiliki sesi tersimpan
    try {
      const savedBranches = getBranchesWithSavedSessions()
      for (const b of savedBranches) {
        initWaBot(false, b).catch(() => {})
      }
    } catch { /* non-fatal */ }

    server.middlewares.use('/api/save-db', (req: any, res: any, next: any) => {
      if (req.method === 'POST') {
        const url = new URL(req.url, 'http://localhost')
        const branchParam = url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || ''
        const { dbFile: targetDbFile, bakFile: targetBakFile, tmpFile: targetTmpFile, code: targetBranch } = getDbPaths(branchParam)

        let body = ''
        req.on('data', (chunk: any) => {
          body += chunk
        })
        req.on('end', () => {
          try {
            if (!fs.existsSync(dataDir)) {
              fs.mkdirSync(dataDir, { recursive: true })
            }
            const parsed = JSON.parse(body)
            if (parsed && typeof parsed === 'object' && Array.isArray(parsed.customers)) {
              // 0. GERBANG KESELAMATAN: tolak penurunan data drastis kecuali dipaksa sadar.
              const forceSave =
                url.searchParams.get('force') === 'true' || req.headers['x-force-save'] === 'true'
              let existingData: any = null
              try {
                if (fs.existsSync(targetDbFile)) {
                  existingData = JSON.parse(fs.readFileSync(targetDbFile, 'utf8'))
                }
              } catch { /* file lama rusak -> anggap tidak ada */ }
              const check = safetyCheck(existingData, parsed, forceSave)
              if (!check.allow) {
                const qname = quarantinePayload(targetBranch, parsed, check.reason, check)
                console.error(`[safety-gate] SIMPAN DITOLAK (${targetBranch || 'HO'}): ${check.reason} -> karantina: ${qname}`)
                res.writeHead(409, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify({
                  ok: false,
                  blocked: true,
                  reason: check.reason,
                  quarantine: qname,
                  existing: check.existing,
                  incoming: check.incoming,
                }))
                return
              }

              // 1. Tulis ke file sementara (.tmp)
              fs.writeFileSync(targetTmpFile, JSON.stringify(parsed, null, 2), 'utf8')
              // 2. Simpan backup file sebelumnya (.bak) jika targetDbFile sudah ada
              if (fs.existsSync(targetDbFile)) {
                try {
                  fs.copyFileSync(targetDbFile, targetBakFile)
                } catch { /* non-fatal */ }
              }
              // 3. Rename atomic (mencegah file corrupt jika server mati mendadak saat write)
              fs.renameSync(targetTmpFile, targetDbFile)
              lastSaved = Date.now()

              // 4. Jalankan Smart Auto-Backup Engine (1 Daily + 5 Intraday Rolling)
              performAutoBackup(parsed, targetBranch)

              // Broadcast ke semua SSE client
                            for (const client of sseClients) {
                              try {
                                client.write(`data: ${JSON.stringify({ type: 'db_updated', timestamp: new Date().toISOString(), branch: targetBranch, lastSaved })}\n\n`)
                              } catch { /* skip dead client */ }
                            }

                            res.writeHead(200, { 'Content-Type': 'application/json' })
                            res.end(JSON.stringify({ ok: true, timestamp: new Date().toISOString(), lastSaved, branch: targetBranch, counts: check.incoming }))
              return
            }
          } catch (err) {
            console.error('[disk-storage] Failed to save db file:', err)
          }
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false }))
        })
        return
      }
      next()
    })

    server.middlewares.use('/api/load-db', (req: any, res: any, next: any) => {
      if (req.method === 'GET') {
        const url = new URL(req.url, 'http://localhost')
        const branchParam = url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || ''
        const { dbFile: targetDbFile, bakFile: targetBakFile, code: targetBranch } = getDbPaths(branchParam)

        // Coba baca file utama cabang
        if (fs.existsSync(targetDbFile)) {
          try {
            const content = fs.readFileSync(targetDbFile, 'utf8')
            JSON.parse(content) // pastikan bukan file rusak/terpotong
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(content)
            return
          } catch (err) {
            console.error('[disk-storage] db file rusak, mencoba memulihkan dari .bak:', err)
          }
        }
        // Jika file utama rusak/kosong, coba pulihkan dari cadangan (.bak)
        if (fs.existsSync(targetBakFile)) {
          try {
            const content = fs.readFileSync(targetBakFile, 'utf8')
            JSON.parse(content)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(content)
            return
          } catch { /* non-fatal */ }
        }
        // Jika cabang spesifik belum ada file di disk, JANGAN fallback ke db.json pusat jika cabang dispesifikasikan!
        // Return 404 agar client memuat database bersih atau data cloud khusus cabang tersebut.
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, message: `Branch ${targetBranch || 'default'} file not found on disk` }))
        return
      }
      next()
    })

    // Kredensial akun aplikasi PocketBase — dibaca server-side dari .pb_app_cred (di luar git).
    // Frontend memakainya untuk login sekali supaya boleh MENULIS ke cloud (updateRule butuh auth).
    server.middlewares.use('/api/pb-app-cred', (req: any, res: any, next: any) => {
      if (req.method === 'GET') {
        try {
          const credPath = path.join(__dirname, '.pb_app_cred')
          if (!fs.existsSync(credPath)) {
            res.writeHead(404, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, message: 'kredensial app belum diset' }))
            return
          }
          const cred = JSON.parse(fs.readFileSync(credPath, 'utf8'))
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          res.end(JSON.stringify({ ok: true, identity: cred.identity, password: cred.password }))
          return
        } catch (err: any) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, message: String(err?.message || err).slice(0, 120) }))
          return
        }
      }
      next()
    })

    server.middlewares.use('/api/db-meta', (req: any, res: any, next: any) => {
          if (req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true, lastSaved, hostIp: getLocalIp() }))
            return
          }
          next()
        })

        // SSE endpoint: real-time push saat db berubah
        server.middlewares.use('/api/db-stream', (req: any, res: any, next: any) => {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*',
          })
          res.write(`data: ${JSON.stringify({ type: 'connected', lastSaved })}\n\n`)
          sseClients.add(res)
          const keepAlive = setInterval(() => {
            try { res.write(':keepalive\n\n') } catch { /* dead */ }
          }, 15000)
          req.on('close', () => {
            sseClients.delete(res)
            clearInterval(keepAlive)
          })
        })

    // Daftar Riwayat Backup (Daily & Intraday)
    // Status sinkron setelan WA: kapan setelan terakhir benar-benar tersimpan di server.
    // Dipakai UI untuk menampilkan "jam kirim efektif" (bukan sekadar jam yang diketik).
    server.middlewares.use('/api/wa/settings-sync', (req: any, res: any, next: any) => {
      if (req.method !== 'GET') { next(); return }
      try {
        const url = new URL(req.url, 'http://localhost')
        const branch = (url.searchParams.get('branch') || 'PLB').toUpperCase()
        const file = path.join(dataDir, `wa_alert_settings_${branch}.json`)
        if (!fs.existsSync(file)) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: true, branch, exists: false }))
          return
        }
        const stat = fs.statSync(file)
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          ok: true,
          branch,
          exists: true,
          savedAt: stat.mtime.toISOString(),
          savedAtWib: new Date(stat.mtime.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(11, 16),
          settings: parsed,
        }))
        return
      } catch (err: any) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
        return
      }
    })

    server.middlewares.use('/api/backups/list', (req: any, res: any, next: any) => {
      if (req.method === 'GET') {
        try {
          const readFolder = (dir: string, type: 'daily' | 'intraday') => {
            if (!fs.existsSync(dir)) return []
            const filenames = fs
              .readdirSync(dir)
              .filter((f) => f.endsWith('.json'))
              .sort((a, b) => b.localeCompare(a)) // DESC: terbaru di awal

            return filenames.map((name) => {
              const fullPath = path.join(dir, name)
              const stat = fs.statSync(fullPath)
              let summary = summaryCache.get(name)
              if (!summary) {
                try {
                  const content = JSON.parse(fs.readFileSync(fullPath, 'utf8'))
                  summary = extractSummary(content)
                  summaryCache.set(name, summary)
                } catch {
                  summary = {}
                }
              }
              return {
                name,
                type,
                size: stat.size,
                mtime: stat.mtime.toISOString(),
                summary,
              }
            })
          }

          const daily = readFolder(dailyDir, 'daily')
          const intraday = readFolder(intradayDir, 'intraday')

          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: true, daily, intraday, totalDaily: daily.length, totalIntraday: intraday.length }))
          return
        } catch (err) {
          console.error('[disk-storage] Failed to list backups:', err)
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: String(err) }))
          return
        }
      }
      next()
    })

    // Status backup berkala + ringkasan data tersimpan (untuk indikator di Setting)
    server.middlewares.use('/api/backup-status', (req: any, res: any, next: any) => {
      if (req.method === 'GET') {
        try {
          const scheduledDir = path.join(backupsDir, 'scheduled')
          const countFiles = (dir: string): number => {
            if (!fs.existsSync(dir)) return 0
            let n = 0
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
              const full = path.join(dir, entry.name)
              if (entry.isDirectory()) n += countFiles(full)
              else if (entry.name.endsWith('.gz')) n += 1
            }
            return n
          }

          let lastRun: any = null
          try {
            const statusFile = path.join(backupsDir, 'backup_status.json')
            if (fs.existsSync(statusFile)) {
              lastRun = JSON.parse(fs.readFileSync(statusFile, 'utf8'))
            }
          } catch { /* belum pernah jalan */ }

          // Ringkasan data tersimpan per cabang (dibaca langsung dari file, bukan cache)
          const branches: any[] = []
          try {
            for (const f of fs.readdirSync(dataDir).filter((x: string) => /^db(_[A-Z]+)?\.json$/.test(x))) {
              const full = path.join(dataDir, f)
              const stat = fs.statSync(full)
              let summary: any = {}
              try {
                summary = extractSummary(JSON.parse(fs.readFileSync(full, 'utf8')))
              } catch { summary = { error: 'tidak bisa dibaca' } }
              branches.push({
                file: f,
                code: f === 'db.json' ? 'HO' : f.slice(3, -5),
                size: stat.size,
                mtime: stat.mtime.toISOString(),
                summary,
              })
            }
          } catch { /* non-fatal */ }

          // Baseline harian yang TIDAK pernah ditimpa
          const baselines: any[] = []
          try {
            for (const f of fs.readdirSync(dailyBaselineDir).filter((x: string) => x.endsWith('.json'))) {
              const full = path.join(dailyBaselineDir, f)
              const stat = fs.statSync(full)
              let summary = summaryCache.get(`baseline/${f}`)
              if (!summary) {
                try {
                  summary = extractSummary(JSON.parse(fs.readFileSync(full, 'utf8')))
                  summaryCache.set(`baseline/${f}`, summary)
                } catch { summary = {} }
              }
              baselines.push({ name: f, size: stat.size, mtime: stat.mtime.toISOString(), summary })
            }
            baselines.sort((a, b) => b.mtime.localeCompare(a.mtime))
          } catch { /* non-fatal */ }

          const quarantineDirPath = path.join(backupsDir, 'quarantine')
          let quarantine: any[] = []
          try {
            if (fs.existsSync(quarantineDirPath)) {
              quarantine = fs
                .readdirSync(quarantineDirPath)
                .filter((x: string) => x.endsWith('.json'))
                .map((name) => {
                  const stat = fs.statSync(path.join(quarantineDirPath, name))
                  return { name, size: stat.size, mtime: stat.mtime.toISOString() }
                })
                .sort((a, b) => b.mtime.localeCompare(a.mtime))
                .slice(0, 20)
            }
          } catch { /* non-fatal */ }

          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({
            ok: true,
            lastRun,
            scheduled: {
              hourly: countFiles(path.join(scheduledDir, 'hourly')),
              daily: countFiles(path.join(scheduledDir, 'daily')),
              weekly: countFiles(path.join(scheduledDir, 'weekly')),
              pocketbase: countFiles(path.join(scheduledDir, 'pocketbase')),
            },
            baselines: baselines.slice(0, 10),
            branches,
            quarantine,
          }))
          return
        } catch (err) {
          console.error('[disk-storage] Failed to read backup status:', err)
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: String(err) }))
          return
        }
      }
      next()
    })

    // Trigger Checkpoint Manual
    server.middlewares.use('/api/backups/create-checkpoint', (req: any, res: any, next: any) => {
      if (req.method === 'POST') {
        try {
          const url = new URL(req.url, 'http://localhost')
          const branchParam = url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || ''
          const { dbFile: targetDbFile, code: targetBranch } = getDbPaths(branchParam)
          const fileToRead = fs.existsSync(targetDbFile) ? targetDbFile : dbFile
          if (fs.existsSync(fileToRead)) {
            const content = fs.readFileSync(fileToRead, 'utf8')
            const parsed = JSON.parse(content)

            // Sertakan juga settingan WA cabang jika ada
            const waFile = path.join(dataDir, `wa_alert_settings_${targetBranch}.json`)
            if (fs.existsSync(waFile)) {
              try {
                parsed.waAlertSettings = JSON.parse(fs.readFileSync(waFile, 'utf8'))
              } catch {}
            }

            performAutoBackup(parsed, targetBranch, true)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true, message: 'Checkpoint berhasil dibuat' }))
            return
          }
        } catch (err) {
          console.error('[disk-storage] Failed manual checkpoint:', err)
        }
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: 'Database tidak ditemukan' }))
        return
      }
      next()
    })

    // Restore Database dari Backup Harian atau Checkpoint Intraday
    server.middlewares.use('/api/backups/restore', (req: any, res: any, next: any) => {
      if (req.method === 'POST') {
        let body = ''
        req.on('data', (chunk: any) => {
          body += chunk
        })
        req.on('end', () => {
          try {
            const { type, filename, branch } = JSON.parse(body)
            if (!filename || path.basename(filename) !== filename) {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ ok: false, error: 'Nama file tidak valid' }))
              return
            }

            const targetDir = type === 'daily' ? dailyDir : intradayDir
            const targetPath = path.join(targetDir, filename)

            if (!fs.existsSync(targetPath)) {
              res.writeHead(404, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ ok: false, error: 'File backup tidak ditemukan' }))
              return
            }

            const content = fs.readFileSync(targetPath, 'utf8')
            const parsed = JSON.parse(content)
            if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.customers)) {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ ok: false, error: 'Format isi file backup tidak valid' }))
              return
            }

            const url = new URL(req.url, 'http://localhost')
            let branchCode = branch || url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || ''
            if (!branchCode) {
              const match = filename.match(/(?:Daily|checkpoint)_([A-Z0-9]+)_/i)
              if (match) {
                branchCode = match[1]
              }
            }
            const { dbFile: targetDbFile, bakFile: targetBakFile, tmpFile: targetTmpFile } = getDbPaths(branchCode)

            // Simpan snapshot darurat sebelum ditimpa
            if (fs.existsSync(targetDbFile)) {
              try {
                fs.copyFileSync(targetDbFile, targetBakFile)
              } catch { /* non-fatal */ }
            }

            // Tulis atomic ke targetDbFile
            fs.writeFileSync(targetTmpFile, content, 'utf8')
            fs.renameSync(targetTmpFile, targetDbFile)
            lastSaved = Date.now()

            // Jika file backup menyertakan settingan WA, sinkronkan ke file wa_alert_settings
            if (parsed.waAlertSettings) {
              const waFile = path.join(dataDir, `wa_alert_settings_${branchCode}.json`)
              try {
                fs.writeFileSync(waFile, JSON.stringify(parsed.waAlertSettings, null, 2), 'utf8')
              } catch {}
            }

            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true, data: parsed, message: `Berhasil memulihkan database dari ${filename}` }))
            return
          } catch (err) {
            console.error('[disk-storage] Failed to restore backup:', err)
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: String(err) }))
            return
          }
        })
        return
      }
      next()
    })

    // -------------------------------------------------------------
    // WHATSAPP BOT API ENDPOINTS (PER-BRANCH ISOLATION)
    // -------------------------------------------------------------
    server.middlewares.use('/api/wa/status', (req: any, res: any, next: any) => {
      if (req.method === 'GET') {
        const url = new URL(req.url, 'http://localhost')
        const branch = url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || 'PLB'
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(getWaBotStatus(branch)))
        return
      }
      next()
    })

    server.middlewares.use('/api/wa/connect', async (req: any, res: any, next: any) => {
      if (req.method === 'POST') {
        let body = ''
        req.on('data', (chunk: any) => { body += chunk })
        req.on('end', async () => {
          try {
            const url = new URL(req.url, 'http://localhost')
            let branch = url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || 'PLB'
            try {
              const parsed = JSON.parse(body || '{}')
              if (parsed.branch) branch = parsed.branch
            } catch {}
            const result = await initWaBot(true, branch)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify(result))
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
          }
        })
        return
      }
      next()
    })

    server.middlewares.use('/api/wa/disconnect', async (req: any, res: any, next: any) => {
      if (req.method === 'POST') {
        let body = ''
        req.on('data', (chunk: any) => { body += chunk })
        req.on('end', async () => {
          try {
            const url = new URL(req.url, 'http://localhost')
            let branch = url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || 'PLB'
            try {
              const parsed = JSON.parse(body || '{}')
              if (parsed.branch) branch = parsed.branch
            } catch {}
            const result = await disconnectWa(branch)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify(result))
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
          }
        })
        return
      }
      next()
    })

    server.middlewares.use('/api/wa/history', (req: any, res: any, next: any) => {
      const url = new URL(req.url, 'http://localhost')
      const branch = url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || 'PLB'

      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, history: getWaBotHistory(branch), branch }))
        return
      }

      if (req.method === 'DELETE' || (req.method === 'POST' && url.pathname.includes('clear'))) {
        clearWaBotHistory(branch)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, message: 'Riwayat pesan WhatsApp berhasil dibersihkan', branch }))
        return
      }

      next()
    })

    server.middlewares.use('/api/wa/send-test', (req: any, res: any, next: any) => {
      if (req.method === 'POST') {
        let body = ''
        req.on('data', (chunk: any) => { body += chunk })
        req.on('end', async () => {
          try {
            const url = new URL(req.url, 'http://localhost')
            const { phone, text, taskTitle, branch: bodyBranch } = JSON.parse(body || '{}')
            const branch = bodyBranch || url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || 'PLB'
            const targetPhone = phone || '0821-8968-2825'
            const msgText = text || 'Halo Mas Rohim\n\nIni adalah pesan uji coba dari Bot WhatsApp Lokal ServiceOps.\nSistem berjalan normal dan siap mengirimkan alert otomatis!'
            const result = await sendTextMessage(targetPhone, msgText, taskTitle || 'Uji Coba Kirim WA', undefined, branch)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify(result))
            return
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
            return
          }
        })
        return
      }
      next()
    })

    // -------------------------------------------------------------
    // ALERT SETTINGS & TEST DISPATCH
    // -------------------------------------------------------------
    server.middlewares.use('/api/wa/alert-settings', (req: any, res: any, next: any) => {
      const url = new URL(req.url, 'http://localhost')
      const branch = url.searchParams.get('branch') || (req.headers['x-branch-code'] as string) || 'PLB'

      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, branch, settings: getAlertSettings(branch) }))
        return
      }

      if (req.method === 'POST') {
        let body = ''
        req.on('data', (chunk: any) => { body += chunk })
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body || '{}')
            const settings = parsed.settings || parsed
            saveAlertSettings(branch, settings)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true, branch, settings: getAlertSettings(branch) }))
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
          }
        })
        return
      }

      next()
    })

    // -------------------------------------------------------------
    // FONNTE CLOUD WHATSAPP GATEWAY ENDPOINTS
    // -------------------------------------------------------------
    server.middlewares.use('/api/wa/fonnte/status', async (req: any, res: any, next: any) => {
      if (req.method === 'GET' || req.method === 'POST') {
        try {
          const url = new URL(req.url, 'http://localhost')
          const branch = url.searchParams.get('branch') || undefined
          const config = getFonnteConfig(branch)
          const deviceStatus = await checkFonnteDevice(config.token, branch)
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: true, config, device: deviceStatus }))
          return
        } catch (err: any) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
          return
        }
      }
      next()
    })

    server.middlewares.use('/api/wa/fonnte/config', (req: any, res: any, next: any) => {
      if (req.method === 'GET') {
        const url = new URL(req.url, 'http://localhost')
        const branch = url.searchParams.get('branch') || undefined
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, config: getFonnteConfig(branch) }))
        return
      }
      if (req.method === 'POST') {
        let body = ''
        req.on('data', (chunk: any) => { body += chunk })
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body || '{}')
            const updated = saveFonnteConfig(parsed)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true, config: updated }))
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
          }
        })
        return
      }
      next()
    })

    server.middlewares.use('/api/wa/fonnte/qr', async (req: any, res: any, next: any) => {
      if (req.method === 'GET' || req.method === 'POST') {
        try {
          const url = new URL(req.url, 'http://localhost')
          const branch = url.searchParams.get('branch') || undefined
          const result = await getFonnteQR(undefined, branch)
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(result))
          return
        } catch (err: any) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
          return
        }
      }
      next()
    })

    // API Template WhatsApp: GET & POST /api/wa/templates
    server.middlewares.use('/api/wa/templates', (req: any, res: any, next: any) => {
      const url = new URL(req.url, 'http://localhost')
      const branchParam = url.searchParams.get('branch')
      const bSuffix = branchParam && branchParam !== 'HO' ? `_${branchParam.toUpperCase()}` : ''
      const templatesFile = path.resolve(dataDir, `wa_templates${bSuffix}.json`)

      if (req.method === 'GET') {
        try {
          if (fs.existsSync(templatesFile)) {
            const data = fs.readFileSync(templatesFile, 'utf8')
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(data)
            return
          }
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({}))
          return
        } catch (err: any) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: String(err) }))
          return
        }
      }

      if (req.method === 'POST') {
        let body = ''
        req.on('data', (chunk: any) => { body += chunk })
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body || '{}')
            const postBranch = parsed.branch && parsed.branch !== 'HO' ? `_${parsed.branch.toUpperCase()}` : bSuffix
            const targetFile = path.resolve(dataDir, `wa_templates${postBranch}.json`)
            fs.writeFileSync(targetFile, JSON.stringify(parsed, null, 2), 'utf8')
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true }))
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: String(err) }))
          }
        })
        return
      }

      next()
    })

    // Test dispatch: kirim alert berdasarkan jenis, abaikan jam kerja, semua nomor ke testPhone
    server.middlewares.use('/api/wa/alert-test', (req: any, res: any, next: any) => {
      if (req.method !== 'POST') return next()

      let body = ''
      req.on('data', (chunk: any) => { body += chunk })
      req.on('end', async () => {
        try {
          const url = new URL(req.url, 'http://localhost')
          const parsed = JSON.parse(body || '{}')
          const branch = parsed.branch || url.searchParams.get('branch') || 'PLB'
          const testPhone: string = parsed.testPhone || '0821-8968-2825'
          const types: string[] = Array.isArray(parsed.types) && parsed.types.length > 0
            ? parsed.types
            : ['overdue', 'h7', 'h30', 'warranty30']

          const settings = getAlertSettings(branch)
          // Force test mode untuk semua tipe yang diminta
          for (const t of types) {
            if (settings[t as keyof typeof settings]) {
              settings[t as keyof typeof settings].testMode = true
              settings[t as keyof typeof settings].testPhone = testPhone
              settings[t as keyof typeof settings].enabled = true
              settings[t as keyof typeof settings].sendTime = '00:00'
            }
          }
          saveAlertSettings(branch, settings)

          const sess: any = getBranchSession(branch)
          const fonnteCfg = getFonnteConfig()
          if (!fonnteCfg.enabled && (sess.connectionStatus !== 'connected' || !sess.sock)) {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({
              ok: false,
              error: `Bot WhatsApp ${branch} belum terhubung. Scan QR terlebih dahulu.`,
              status: sess.connectionStatus,
            }))
            return
          }

          const dbFile = path.resolve(dataDir, `db_${branch}.json`)
          const fallback = branch === 'PLB' || branch === 'HO' ? path.resolve(dataDir, 'db.json') : null
          const target = fs.existsSync(dbFile) ? dbFile : fallback
          if (!target || !fs.existsSync(target)) {
            res.writeHead(404, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: `Database untuk Cabang ${branch} belum ada di disk` }))
            return
          }
          let dbData: any = null
          try {
            dbData = JSON.parse(fs.readFileSync(target, 'utf8'))
          } catch {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: 'Gagal membaca database' }))
            return
          }

          const now = new Date()
          const currentHM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

          // Bersihkan dedupe untuk tipe yang ditest agar tidak diblokir history hari ini
          const todayYMD = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
          sess.history = sess.history.filter((h: any) => !(h.timestamp.startsWith(todayYMD) && String(h.taskId || '').startsWith('test:')))

          const result = await checkAndDispatchServiceAlerts(branch, sess, dbData, now, currentHM, 'test:')

          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({
            ok: true,
            branch,
            testPhone,
            types,
            sent: result.sent,
            skipped: result.skipped,
          }))
        } catch (err: any) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
        }
      })
      return
    })

    // -------------------------------------------------------------
    // SUPER USER (roqimon/HO) MULTI-BRANCH AUTO-AGGREGATOR
    // -------------------------------------------------------------
    server.middlewares.use('/api/cron/wa-alert', async (req: any, res: any, next: any) => {
      try {
        const { default: handler } = await import('./api/cron/wa-alert.ts')
        if (!res.status) {
          res.status = (code: number) => {
            res.statusCode = code
            return res
          }
        }
        if (!res.json) {
          res.json = (data: any) => {
            res.writeHead(res.statusCode || 200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify(data))
            return res
          }
        }
        await handler(req, res)
      } catch (err: any) {
        console.error('[cron/wa-alert] Error:', err)
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }))
      }
    })

    server.middlewares.use('/api/su/aggregate-all-branches', (_req: any, res: any, next: any) => {
      if (_req.method === 'GET') {
        try {
          const files = fs.readdirSync(dataDir).filter((f: string) => f.startsWith('db_') && f.endsWith('.json'))
          const branchSummaries: any[] = []
          const combinedCustomers: any[] = []
          const combinedUnits: any[] = []
          const combinedPlans: any[] = []
          const combinedMechanics: any[] = []
          const combinedPartRequirements: any[] = []
          const combinedServiceExecutions: any[] = []
          const combinedPendingParts: any[] = []

          const seenCustIds = new Set<string>()
          const seenUnitIds = new Set<string>()
          const seenPlanIds = new Set<string>()
          const seenMechIds = new Set<string>()
          const seenPrIds = new Set<string>()
          const seenExecIds = new Set<string>()

          for (const file of files) {
            const match = file.match(/^db_([A-Z0-9]+)\.json$/i)
            if (!match) continue
            const branchCode = match[1].toUpperCase()
            const fullPath = path.join(dataDir, file)
            const stat = fs.statSync(fullPath)

            try {
              const fileRaw = fs.readFileSync(fullPath, 'utf8')
              const parsed = JSON.parse(fileRaw)
              if (!parsed || typeof parsed !== 'object') continue

              const units = Array.isArray(parsed.units) ? parsed.units : []
              const plans = Array.isArray(parsed.servicePlans) ? parsed.servicePlans : []
              const customers = Array.isArray(parsed.customers) ? parsed.customers : []
              const mechanics = Array.isArray(parsed.mechanics) ? parsed.mechanics : []
              const partReqs = Array.isArray(parsed.partRequirements) ? parsed.partRequirements : []
              const executions = Array.isArray(parsed.serviceExecutions) ? parsed.serviceExecutions : []
              const pendingParts = Array.isArray(parsed.pendingParts) ? parsed.pendingParts : []

              let plansDone = 0
              let plansOverdue = 0
              const todayStr = new Date().toISOString().slice(0, 10)

              plans.forEach((p: any) => {
                if (p.status === 'done') plansDone++
                else if (p.plannedDate && p.plannedDate < todayStr) plansOverdue++
              })

              branchSummaries.push({
                branchCode,
                totalUnits: units.length,
                totalPlans: plans.length,
                plansDone,
                plansOverdue,
                totalCustomers: customers.length,
                lastModified: stat.mtime.toISOString(),
                fileSize: stat.size,
              })

              // Tag and combine units
              units.forEach((u: any) => {
                const uid = u.id || `${branchCode}_${u.serial}`
                if (!seenUnitIds.has(uid)) {
                  seenUnitIds.add(uid)
                  combinedUnits.push({ ...u, id: uid, branch: branchCode })
                }
              })

              // Tag and combine plans
              plans.forEach((p: any) => {
                const pid = p.id || `${branchCode}_p_${Math.random()}`
                if (!seenPlanIds.has(pid)) {
                  seenPlanIds.add(pid)
                  combinedPlans.push({ ...p, id: pid, branch: branchCode })
                }
              })

              // Tag and combine customers
              customers.forEach((c: any) => {
                const cid = c.id || `${branchCode}_c_${c.name}`
                if (!seenCustIds.has(cid)) {
                  seenCustIds.add(cid)
                  combinedCustomers.push({ ...c, id: cid, branch: branchCode })
                }
              })

              // Mechanics
              mechanics.forEach((m: any) => {
                const normName = (m.name || '').trim().toUpperCase()
                if (!normName) return
                const mechBranch = (m.branch ? String(m.branch).trim().toUpperCase() : '') || branchCode
                const mechKey = `${mechBranch}_${normName}`
                if (!seenMechIds.has(mechKey)) {
                  seenMechIds.add(mechKey)
                  combinedMechanics.push({
                    ...m,
                    id: m.id || `${branchCode}_m_${normName}`,
                    branch: mechBranch,
                  })
                }
              })

              // Part Requirements
              partReqs.forEach((pr: any) => {
                const prid = pr.id || `${branchCode}_pr_${Math.random()}`
                const pKey = `${pr.servicePlanId || ''}_${(pr.material || '').trim().toUpperCase()}`
                if (!seenPrIds.has(pKey) && !seenPrIds.has(prid)) {
                  seenPrIds.add(pKey)
                  seenPrIds.add(prid)
                  combinedPartRequirements.push({ ...pr, id: prid })
                }
              })

              // Service Executions
              executions.forEach((ex: any) => {
                const exid = ex.id || `${branchCode}_ex_${Math.random()}`
                if (!seenExecIds.has(exid)) {
                  seenExecIds.add(exid)
                  combinedServiceExecutions.push({ ...ex, id: exid })
                }
              })

              // Pending Parts
              pendingParts.forEach((pp: any) => {
                combinedPendingParts.push(pp)
              })
            } catch (err) {
              console.warn(`[aggregate-all-branches] Error parsing ${file}:`, err)
            }
          }

          branchSummaries.sort((a: any, b: any) => a.branchCode.localeCompare(b.branchCode))

          const aggregatedDb = {
            version: 1,
            seededAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            editorPin: '@123#.com',
            customers: combinedCustomers,
            units: combinedUnits,
            servicePlans: combinedPlans,
            mechanics: combinedMechanics,
            partRequirements: combinedPartRequirements,
            serviceMatrix: [],
            serviceExecutions: combinedServiceExecutions,
            pendingParts: combinedPendingParts,
            materials: [],
          }

          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({
            ok: true,
            totalBranches: branchSummaries.length,
            branchSummaries,
            aggregatedDb,
          }))
          return
        } catch (err: any) {
          console.error('[aggregate-all-branches] Failed:', err)
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: String(err) }))
          return
        }
      }
      next()
    })
  }

  return {
    name: 'disk-storage',
    configureServer: attachMiddlewares,
    configurePreviewServer: attachMiddlewares,
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), diskStoragePlugin()],
  server: {
    port: 5174,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    watch: {
      ignored: [
        '**/*.pdf',
        '**/*.docx',
        '**/*.xlsx',
        '**/*.xls',
        '**/ServiceOps_*.pdf',
        '**/docs_assets/**',
        '**/backups/**',
        '**/data/**',
      ],
    },
  },
  preview: {
    port: 5174,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
  },
  build: {
    sourcemap: false, // Nonaktifkan sourcemap agar source code asli (.tsx) tidak bisa diintip via browser DevTools (F12)
    chunkSizeWarningLimit: 1500,
    modulePreload: {
      filter(filename) {
        // Jangan preload vendor-xlsx di awal agar navigasi antar-halaman super ringan & instan
        return !filename.includes('vendor-xlsx')
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/xlsx') || id.includes('node_modules/xlsx-js-style') || id.includes('node_modules/jszip')) {
            return 'vendor-xlsx'
          }
          if (id.includes('node_modules/@supabase')) {
            return 'vendor-supabase'
          }
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/react-router') || id.includes('node_modules/scheduler/')) {
            return 'vendor-react'
          }
        },
      },
    },
  },
})
