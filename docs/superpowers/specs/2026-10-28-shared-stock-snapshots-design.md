# Shared Stock Snapshots Design

**Date:** 2026-10-28  
**Status:** Approved for implementation; local code complete, production rollout pending

## Goal

Stock snapshots uploaded in **Sourcing → Update DB** must remain available after page refreshes, browser-session changes, and use from other devices. A snapshot should stay available until an editor explicitly replaces or deletes it.

The shared business data is the parsed stock snapshot and its source metadata (`fileName`, upload time, and plant). The original Excel binary is not retained by this design.

## Current behavior and evidence

- `src/services/stockDb.ts` stores branch summaries and stock rows in the browser's `ServiceOpsNationalStockDB` IndexedDB database.
- `src/components/stock/NationalStockView.tsx` loads branch summaries from that IndexedDB database. It does not request the shared snapshot list from the server.
- `src/components/stock/StockUploader.tsx` writes parsed uploads to IndexedDB. Its batch upload history is component state and is cleared by a refresh.
- The separate PLB app-database stock path (`db.stockPplb`) is not the national snapshot store shown in **Cabang Terdaftar**.
- The live Sourcing page currently reports zero registered branches. The supplied `Stock26.XLSX` parses as PLB with 4,784 stock records and 2,970 unique material numbers.

An ordinary reload in the same browser profile should retain IndexedDB. The current storage model still cannot make the national snapshot shared across devices or guarantee retention after a private-browsing session ends.

## Options considered

### A. Shared server snapshot store with a local IndexedDB cache — recommended

Store one canonical, complete snapshot per plant in PocketBase through authenticated Node API routes. Keep IndexedDB as a read cache for fast searches and offline viewing. This meets the cross-device requirement while reusing the app's existing server and PocketBase infrastructure. It requires a PocketBase collection migration and server routes.

### B. Server-side JSON files per plant

Store snapshots under the app server's data directory with atomic file replacement. This also supports cross-device reads, but adds a second durable storage path that must be included in backups, deployment preservation, authorization, and restore procedures.

### C. Keep IndexedDB as the source of truth

This has the smallest change and works across refreshes in the same persistent browser profile. It does not meet the requirement for multiple people and devices, and private-browsing storage is temporary. This option is rejected.

## Recommended design

### Data model

Add a private PocketBase collection, `stock_branch_snapshots`, with one record per plant:

- `branch_code`: normalized plant code with a uniqueness constraint.
- `summary`: `BranchSummary` JSON.
- `records`: complete `StockRecord[]` JSON for that plant.
- `revision`: monotonically increasing version used for stale-write protection.
- `uploaded_by` and `updated_at`: server-derived audit metadata.
- `deleted`: a server-only tombstone flag. An explicit delete clears the stock payload and leaves only branch, revision, and deletion metadata so clients can distinguish a user deletion from a missing server row.

The Node server remains the only writer to this collection. Collection rules deny direct client writes. The Excel workbook is parsed in the browser as it is today; only the validated snapshot and source filename are sent to the server.

Each upload fully replaces only the snapshot for its detected plant, matching the current **Full Replace per Plant** behavior. Uploading one plant must not modify any other plant.

### API and authorization

Add authenticated server routes to list active summaries plus deletion tombstones, fetch a plant snapshot, save a snapshot, delete a plant snapshot, and clear all snapshots. Reads require a valid app or branch session. Writes require the existing verified branch or superuser session; a normal branch editor may change that branch's snapshot, while a superuser may manage any branch. Multi-file uploads remain available to superusers when the files span branches.

The server validates the target plant, record count, summary consistency, and that records belong to the target plant before writing. It derives uploader identity and time on the server rather than trusting those values from the browser. A write includes the snapshot revision it was based on; a stale revision is rejected so an older browser cache cannot silently overwrite a newer upload.

### Client read and write flow

1. On opening the database view, the client requests the authoritative branch summary and revision manifest from the server.
2. Before stock search, the client compares each server revision with its IndexedDB cache and downloads changed snapshots. A deletion tombstone removes a previously shared cache copy; a missing row without a tombstone preserves the cache and is flagged for review. The cache is complete enough for the existing national stock search to work across all registered branches.
3. Stock search continues to use IndexedDB for local lookup speed after revisions are synchronized.
4. Upload sends a complete plant snapshot to the server. Only after server confirmation does the UI report success and update the local cache.
5. The summary list refreshes from the server after upload or deletion. Other devices see the same data after opening, focusing, reconnecting, or refreshing the view.

### Failure behavior and deletion

- If a server read fails, the client may show cached data with a clear stale/offline indicator. A failed read must never be interpreted as an authoritative empty database or clear the cache. If the server read succeeds but IndexedDB cannot be updated, show a distinct cache-sync error rather than claiming the server is unavailable.
- Uploads and deletes require a server connection. A failed server write leaves the prior server snapshot and local cache intact and is reported as a failure.
- Deleting a plant clears its stock payload on the server first, then records a tombstone and updates the cache. Clearing all data follows the same server-first rule. The tombstone contains no stock rows and prevents stale clients from resurrecting deleted data.
- No upload or refresh silently deletes a snapshot. Re-upload replaces only the same plant; explicit delete is the only removal path.
- Batch upload failures are reported per file and do not turn an unconfirmed server write into a success.

### Initial data and rollout

The current live server does not expose the local IndexedDB snapshots, and the inspected live page is empty. The server collection therefore starts empty. Existing browser-only snapshots must not be auto-migrated because different devices may hold conflicting or stale copies. The authoritative `Stock26.XLSX` can seed PLB after the server-backed release is deployed; other branches should be seeded from their current authoritative files. The supplied workbook is available locally, but this design does not upload it to production.

The PocketBase collection migration and API deployment are required before the live UI can show server-backed snapshots. Local IndexedDB remains a cache, not a second write target.

## Verification criteria

- A valid PLB upload appears in **Cabang Terdaftar** after refresh and after opening the app in a separate browser profile/device.
- The listed filename, timestamp, SKU count, and stock-search results match the uploaded snapshot.
- Re-uploading PLB replaces PLB only; other branch snapshots remain unchanged.
- Uploading a snapshot with the wrong plant, invalid records, or a stale revision is rejected without changing existing server data.
- Network or server failure during upload leaves the existing snapshot intact and does not show a success message.
- Deleting one plant removes it from the server and all refreshed clients; clearing all snapshots requires the existing explicit action.
- A read failure does not render as an empty authoritative database or trigger deletion.
- A normal editor cannot write another branch; a superuser can perform cross-branch batch uploads and administration.

## Out of scope

- Retaining or downloading the original Excel binary.
- Keeping historical versions of replaced snapshots.
- Automatic real-time push updates to already-open clients; clients refresh on view entry, focus/reconnect, or manual refresh.
- Restoring a snapshot that is absent from the server and all user devices/files.
