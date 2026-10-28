# Shared Stock Snapshot Persistence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep each uploaded plant stock snapshot on the shared server so it remains visible after refreshes and to authenticated users on other devices, until an authorized user explicitly deletes it.

**Architecture:** PocketBase is the canonical store, accessed only through authenticated Fastify routes. Browser IndexedDB remains a performance/offline cache for national stock search. Uploads and deletes are server-first; a failed request never changes the cache or reports success.

**Tech Stack:** React 19, TypeScript, Fastify 5, PocketBase, IndexedDB, existing app and branch sessions.

**Spec:** `docs/superpowers/specs/2026-10-28-shared-stock-snapshots-design.md`

## Global Constraints

- Store one complete snapshot per normalized plant; replacing one plant cannot change any other plant.
- Reject empty or invalid uploads. An existing snapshot may disappear only through an explicit authorized delete/clear action.
- Keep a server-side tombstone after explicit delete; only branch/revision/deletion metadata remains. A missing server row without a tombstone must preserve cache and surface an inconsistency.
- The server is authoritative. IndexedDB is a cache and must never turn a failed read into an empty database or a failed write into a successful save.
- Server reads require a valid app or branch session. A branch editor may write only its server-verified branch; superusers may manage any branch.
- Protect writes with server validation and revision-based stale-write rejection.
- Store parsed records plus source filename and server upload time; do not store the original workbook binary or auto-migrate ambiguous browser-only snapshots.
- Do not provision or mutate the live PocketBase collection, upload `Stock26.XLSX` to production, deploy, or alter production data in this implementation.
- Preserve the pre-existing local changes in `src/pages/Sourcing.tsx` and the untracked `update.bundle`; inspect diffs before editing shared files and do not discard unrelated work.

## Review Focus

- **Unauthorized branch writes:** derive identity from verified sessions, never from caller-supplied branch fields; cover normal branch, forged branch, and superuser cases.
- **Empty replacement:** an empty/malformed workbook must not replace a valid server snapshot.
- **Two editors:** stale revisions must produce a conflict and preserve the newer server data.
- **Server outage or missing row:** reads can fall back to visibly stale cache; failed writes/deletes retain existing data. A tombstone is the only signal that permits a refreshed client to remove a previously shared cached snapshot.
- **Cross-device convergence:** opening or refreshing the view fetches server summaries and synchronizes changed snapshots before search.
- **Pre-existing local edits:** integrate without reverting the existing `Sourcing.tsx` diff.

---

### Task 1: Define and validate server snapshot storage

**Files:**
- Modify: `server/api.ts`
- Modify: `server/db.ts` only if needed for PocketBase setup helpers
- Create: `scripts/create-stock-snapshots-collection.ts`
- Create: focused checks under `checks/` for snapshot validation and authorization policy

**Interfaces:**
- Private PocketBase collection `stock_branch_snapshots`, unique `branch_code`, with `summary`, `records`, monotonically increasing `revision`, and `deleted`; writer and timestamps are derived by the server.
- API supports listing active snapshot summaries plus deletion tombstones, retrieving one complete plant snapshot, replacing one complete plant snapshot, deleting one plant, and explicitly clearing all snapshots.
- Provisioning is idempotent, additive, and refuses to silently change an incompatible existing collection.

- [x] Inspect existing Fastify auth, PocketBase, audit, and migration helpers; document which helper establishes verified branch/superuser identity.
- [x] Add focused checks for malformed rows, wrong-plant rows, summary/count mismatch, empty replacement, branch authorization, forged branch payloads, and stale revisions; confirm the checks fail for missing behavior.
- [x] Implement the additive collection provisioning script and server-side validation/policy helpers.
- [x] Implement the authenticated list/read/replace/delete/clear routes. Serialize mutations, increment revisions, derive audit metadata on the server, and reject stale writes without modifying stored data.
- [x] Run the focused server checks and review error responses for safe client behavior.

### Task 2: Add a server-backed snapshot client and cache synchronization

**Files:**
- Create: `src/services/stockSnapshotApi.ts`
- Modify: `src/services/stockDb.ts`
- Modify: `src/db.ts` or `src/pocketbase.ts` only as needed to reuse authenticated API headers
- Create: `checks/check-stock-snapshot-sync.ts`

**Interfaces:**
- Typed methods fetch the server manifest and plant snapshots, replace a plant snapshot with an expected revision, and explicitly delete/clear snapshots.
- Cache synchronization compares server revisions with IndexedDB, applies explicit deletion tombstones, and only replaces cached data after a successful server response.
- On server read failure, return both cached data and an explicit stale/offline state; never report the cache as authoritative.

- [x] Add checks for manifest reconciliation, cache preservation on read/write failure, revision conflict, and the rule that no empty upload is accepted as a replacement.
- [x] Implement typed authenticated API methods using existing app/branch session headers; never write directly from the browser to PocketBase.
- [x] Implement pull-to-cache synchronization without allowing a server outage or an unmarked missing row to erase cached snapshots; apply only explicit server tombstones.
- [x] Re-run focused checks and inspect requests/responses to ensure large valid snapshots fit existing server limits.

### Task 3: Wire Sourcing upload, search, listing, and deletion to the server

**Files:**
- Modify: `src/components/stock/StockUploader.tsx`
- Modify: `src/components/stock/NationalStockView.tsx`
- Modify: `src/services/stockSyncService.ts` only where its existing side effects require post-confirmation ordering
- Modify: `src/pages/Sourcing.tsx` only after reviewing and preserving its existing local diff
- Add/modify: focused UI/service checks for upload/delete failure behavior

**Behavior:**
- On opening or refreshing Update DB, show server-backed registered plants and sync changed snapshots into IndexedDB before national search uses them.
- Upload replaces only the detected plant on the server; show success and update cache only after server confirmation. The latest persisted file and stock summary remain visible after refresh from the server; transient per-file processing progress is not upload history, since the server keeps only the current snapshot per plant.
- Delete and clear are explicit, authenticated server-first actions; update local cache only after server confirmation.
- Read failures may display cached results with a clear stale/offline indicator. Upload and delete failures retain current data and show an actionable error.

- [x] Trace all existing national stock upload, search, delete, PLB synchronization, and readiness reevaluation callsites; preserve unrelated behavior.
- [x] Add focused checks for upload confirmation ordering, per-plant replacement, failed delete preservation, and cache-first fallback labeling.
- [x] Replace the IndexedDB-only upload path with server-first persistence and synchronize local cache after confirmation.
- [x] Load the server manifest/snapshots on entry, focus/reconnect/manual refresh; keep search on IndexedDB after successful synchronization.
- [x] Route deletion and clear through the explicit server API; guard branch-scoped permissions and retain the visible explicit confirmation.
- [x] Re-run focused checks and review every UI success/error path for truthful status.

### Task 4: Verify behavior and prepare a safe rollout

**Files:**
- Modify: `package.json` only to register focused checks if needed
- Modify: `checks/` only for the focused verification added above
- Review: `deploy.sh` and production-preservation behavior; do not deploy in this task

- [x] Run focused snapshot checks and the repository build. The existing `npm run check` suite was attempted but stops at `check-matrix-parser` (expected 6 families, got 9), before reaching snapshot checks.
- [x] Verify the PLB parser contract against the supplied workbook locally without uploading the workbook or snapshot to production.
- [x] Review git diff to confirm the existing `src/pages/Sourcing.tsx` edits and `update.bundle` are preserved. An unrelated `src/pages/Settings.tsx` diff was present and left untouched.
- [x] Confirm the provisioning script ran in dry-run mode only and no production deployment/data write occurred.
- [x] Summarize the deployment and initial seeding steps still needed for cross-device behavior to take effect in production: provision the private PocketBase collection, deploy the API/UI, then upload or explicitly seed authoritative Stock26; no local legacy cache is auto-migrated.

## Implementation Review

- Confirm the server collection denies direct browser writes and all routes use verified session authorization.
- Confirm upload cannot delete data through an empty/malformed file, stale client revision, or network failure.
- Confirm local IndexedDB is used only as a cache after the server-backed change.
- Confirm no normal branch session can overwrite another branch's data, including with a forged payload.
- Confirm no source path in the implementation bypasses server confirmation before reporting save/delete success.
- Confirm production deployment and seeding remain separate, explicit rollout actions.
