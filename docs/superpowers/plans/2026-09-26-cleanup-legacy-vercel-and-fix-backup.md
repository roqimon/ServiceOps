# Cleanup Legacy Vercel & Connect Production VPS Backup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clean up legacy Vercel junk code, variables, and outdated URLs across the codebase, and properly connect the Backup & Checkpoint feature to the live VPS backend API so backups appear and work reliably on `https://bpservice.biz.id/settings?tab=backup`.

**Architecture:** 
1. Remove the legacy client-side assumption that any HTTPS connection is serverless/Vercel with no disk storage.
2. In `src/db.ts`, make `fetchBackupList`, `createManualCheckpoint`, and `restoreFromServerBackup` communicate directly with the Fastify API server with proper authentication headers.
3. In `server/api.ts`, add the missing `POST /api/backups/create-checkpoint` and `POST /api/backups/restore` endpoints, support both `/api/backups` and `/api/backups/list` routes, sort files newest-first, and filter by branch.
4. In `src/pages/Settings.tsx`, `src/ui/SettingsModal.tsx`, and `src/ui/WifiAccessModal.tsx`, replace all legacy `service-ops-ten.vercel.app` URLs and "Cloud Vercel" labels with the official `https://bpservice.biz.id/` production domain, and fix regex parsing for branch-prefixed backup file names.

**Tech Stack:** React 19, TypeScript, Fastify, Node.js (with node:sqlite and fs), Vite.

**Spec:** Current session requirement from user to eliminate obsolete Vercel references/junk code and make backups available on `https://bpservice.biz.id/settings?tab=backup`.

## Global Constraints
- Node >= 24 compatibility.
- Preserve full backward compatibility: keep local browser storage as an offline fallback if the server is ever unreachable.
- Require valid authentication tokens for all backup endpoints (`requireDbMutationAuth`).
- Prevent path traversal attacks on server restore operations (`path.basename` guard).
- All checks (`npm run check`, `npm run lint`, `npx tsc --noEmit`) must pass without errors.

## Review Focus
1. `formatDailyDate` and `formatIntradayTime` with branch codes like `ServiceOps_Daily_PLB_2026-09-26.json` and `checkpoint_PLB_2026-09-26_14-30.json`.
2. Server returns backups sorted descending by modification time (`mtime`).
3. Server route `/api/backups` and alias `/api/backups/list` return HTTP 200 with JSON payload when authenticated.
4. Server restore creates an emergency safety copy of existing DB before overwriting.
5. All references to `service-ops-ten.vercel.app` removed from frontend UI components.

---

### Task 1: Verify & Fix Backup Parsing Utilities with Unit Tests

**Files:**
- Create: `checks/check-backup-endpoints.ts`
- Modify: `src/pages/Settings.tsx:410-435`

**Interfaces:**
- Consumes: Backup file names like `ServiceOps_Daily_PLB_2026-09-26.json` and `checkpoint_PLB_2026-09-26_14-30.json`
- Produces: `formatDailyDate(name: string): string` and `formatIntradayTime(name: string, mtime?: string): string`

- [ ] **Step 1: Write test script for backup filename regex formatting**

Create `checks/check-backup-endpoints.ts` testing both legacy and branch-prefixed backup filename formatting:
```typescript
import assert from 'node:assert'

function formatDailyDate(name: string): string {
  const m = name.match(/ServiceOps_Daily_(?:[A-Za-z0-9]+_)?(\d{4}-\d{2}-\d{2})/)
  if (m) {
    const [y, mo, d] = m[1].split('-').map(Number)
    const date = new Date(y, mo - 1, d)
    return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
  }
  return name
}

function formatIntradayTime(name: string, mtime?: string): string {
  const m = name.match(/checkpoint_(?:[A-Za-z0-9]+_)?\d{4}-\d{2}-\d{2}_(\d{2})[-:]?(\d{2})(?:[-:]?(\d{2}))?/)
  if (m) {
    return `${m[1]}:${m[2]}${m[3] ? `:${m[3]}` : ''}`
  }
  if (mtime) {
    return new Date(mtime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }
  return name
}

// Test cases
assert.ok(formatDailyDate('ServiceOps_Daily_PLB_2026-09-26.json').includes('2026'))
assert.ok(formatDailyDate('ServiceOps_Daily_2026-09-26.json').includes('2026'))
assert.strictEqual(formatIntradayTime('checkpoint_PLB_2026-09-26_14-30.json'), '14:30')
assert.strictEqual(formatIntradayTime('checkpoint_plb_2026-09-26_143000.json'), '14:30:00')

console.log('✅ Backup filename formatting tests passed!')
```

- [ ] **Step 2: Run test to verify it passes**

Run: `npx tsx checks/check-backup-endpoints.ts`
Expected: `✅ Backup filename formatting tests passed!`

- [ ] **Step 3: Update `formatDailyDate` and `formatIntradayTime` in `src/pages/Settings.tsx`**

Update `src/pages/Settings.tsx` around line 412:
```typescript
export function formatDailyDate(name: string): string {
  const m = name.match(/ServiceOps_Daily_(?:[A-Za-z0-9]+_)?(\d{4}-\d{2}-\d{2})/)
  if (m) {
    const [y, mo, d] = m[1].split('-').map(Number)
    const date = new Date(y, mo - 1, d)
    return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
  }
  return name
}

export function formatIntradayTime(name: string, mtime?: string): string {
  const m = name.match(/checkpoint_(?:[A-Za-z0-9]+_)?\d{4}-\d{2}-\d{2}_(\d{2})[-:]?(\d{2})(?:[-:]?(\d{2}))?/)
  if (m) {
    return `${m[1]}:${m[2]}${m[3] ? `:${m[3]}` : ''}`
  }
  if (mtime) {
    return new Date(mtime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }
  return name
}
```

---

### Task 2: Implement Missing Server Endpoints in `server/api.ts`

**Files:**
- Modify: `server/api.ts:1890-1985`

**Interfaces:**
- `GET /api/backups` and `GET /api/backups/list` (Querystring: `{ branch?: string }`): Returns `{ ok: true, daily, intraday, totalDaily, totalIntraday }` sorted descending by `mtime`.
- `POST /api/backups/create-checkpoint` (Querystring: `{ branch?: string }`): Forces immediate intraday checkpoint and returns `{ ok: true, message: string }`.
- `POST /api/backups/restore`: Restores DB from specified backup file and returns `{ ok: true, message: string, data: DB }`.

- [ ] **Step 1: Enhance `GET /api/backups` with branch filtering and sorting, and register alias `GET /api/backups/list`**

In `server/api.ts`, update `app.get('/api/backups')`:
- Accept `req.query.branch`.
- Sort files in `daily` and `intraday` by `mtime` descending (`b.mtime.localeCompare(a.mtime)`).
- Filter by branch if `branch` is supplied and not `'HO'`.
- Register the identical handler for `app.get('/api/backups/list')`.

- [ ] **Step 2: Add `POST /api/backups/create-checkpoint` endpoint**

In `server/api.ts`:
- Check authentication via `requireDbMutationAuth(req, reply)`.
- Extract target branch from `req.query.branch || req.headers['x-branch-code'] || 'PLB'`.
- Get current DB data using `getDbPaths(targetBranch)` and read the JSON file.
- Call `performAutoBackup(parsed, targetBranch, true)`.
- Return `{ ok: true, message: 'Checkpoint snapshot berhasil dibuat di server VPS.' }`.

- [ ] **Step 3: Add `POST /api/backups/restore` endpoint**

In `server/api.ts`:
- Check authentication via `requireDbMutationAuth(req, reply)`.
- Extract `{ type, filename, branch }` from `req.body`.
- Sanitize `filename` using `path.basename(filename)`.
- Determine target directory (`type === 'daily' ? dailyDir : intradayDir`).
- Read and validate JSON structure.
- Save a pre-restore backup to `backups/quarantine/pre_restore_<branch>_<timestamp>.json`.
- Safely write restored content to `dbFile` atomically.
- Bump db version and update `lastSaved`.
- Record audit log: `Database restored from ${type} backup ${filename}`.
- Return `{ ok: true, message: 'Database berhasil dipulihkan dari server.', data: restoredDb }`.

---

### Task 3: Clean Up Vercel / `isCloud` Logic in `src/db.ts`

**Files:**
- Modify: `src/db.ts:6735-6860`

**Interfaces:**
- Consumes: Server endpoints `/api/backups`, `/api/backups/create-checkpoint`, `/api/backups/restore`
- Produces: Clean `fetchBackupList`, `createManualCheckpoint`, and `restoreFromServerBackup` functions with server-first architecture.

- [ ] **Step 1: Clean up `fetchBackupList()`**
- Remove the `if (isCloud)` check that was forcing empty `daily: []` on HTTPS domains.
- Update fetch URL to `/api/backups?branch=${encodeURIComponent(currentBranch)}`.
- Pass proper auth headers: `await authHeaderAsync()`.
- If server call succeeds and returns `ok: true`, return server data directly.
- If server call fails (offline), fall back to `getCloudCheckpoints(currentBranch)`.

- [ ] **Step 2: Clean up `createManualCheckpoint()`**
- Try calling `POST /api/backups/create-checkpoint?branch=${encodeURIComponent(currentBranch)}` on server with full auth headers (`authHeaderAsync()`, `getUserHeader()`, `getBranchSessionHeader()`).
- If successful, return server response.
- If server fails/offline, save to local browser storage fallback via `saveCloudCheckpoint(currentBranch, db)`.

- [ ] **Step 3: Clean up `restoreFromServerBackup()`**
- Call `POST /api/backups/restore?branch=${encodeURIComponent(currentBranch)}` with auth headers and `{ type, filename, branch: currentBranch }`.
- If server succeeds: update memory `db`, call `persist()`, call `restoreSettingsAndExtrasFromBackup`, notify user, and return `{ ok: true, data: db }`.
- If server call fails but file exists in local browser storage, fall back to restoring from local browser storage.

---

### Task 4: Clean Up Legacy Vercel Labels & URLs in UI Modals & Settings

**Files:**
- Modify: `src/pages/Settings.tsx`
- Modify: `src/ui/SettingsModal.tsx`
- Modify: `src/ui/WifiAccessModal.tsx`
- Modify: `src/ui/WhatsAppBotModal.tsx`

**Interfaces:**
- Display clean "Server VPS Production (bpservice.biz.id)" instead of "Cloud Vercel".
- Replace `https://service-ops-ten.vercel.app/` with `https://bpservice.biz.id/`.

- [ ] **Step 1: Update `src/pages/Settings.tsx`**
- Replace `https://service-ops-ten.vercel.app/` with `https://bpservice.biz.id/`.
- Replace "Cloud Production (Vercel)" with "Cloud Production (bpservice.biz.id)".
- Replace "Server Aktif: Cloud (Vercel)" with "Server Aktif: Cloud VPS (bpservice.biz.id)".
- Update copy notification message: "Link URL Cloud (bpservice.biz.id) berhasil disalin!".

- [ ] **Step 2: Update `src/ui/SettingsModal.tsx` and `src/ui/WifiAccessModal.tsx`**
- Replace `cloudUrl = 'https://service-ops-ten.vercel.app/'` with `'https://bpservice.biz.id/'`.
- Replace "Cloud Vercel" labels with "Server VPS Production".
- Replace notification texts.

- [ ] **Step 3: Clean up comments in `src/ui/WhatsAppBotModal.tsx` and `src/utils/lazyWithRetry.ts`**
- Update comments mentioning Vercel deployment.

---

### Task 5: Verification & Quality Checks

**Files:**
- Run: `checks/check-backup-endpoints.ts`
- Run: `npm run check`
- Run: `npm run lint`
- Run: `npx tsc --noEmit`

- [ ] **Step 1: Run all automated checks**
- Execute `npx tsx checks/check-backup-endpoints.ts`.
- Execute `npm run check`.
- Execute `npm run lint`.
- Execute `npx tsc --noEmit`.
- Confirm 0 errors.
