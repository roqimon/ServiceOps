# Shared Sourcing Projects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every authenticated ServiceOps user see one shared Sourcing project list across devices while enforcing branch ownership for writes.

**Architecture:** Store one record per project in a dedicated PocketBase collection and access it only through authenticated Fastify API routes. Keep the browser storage as a cache, migrate authorized local-only projects on first sync, publish writes to cloud before considering them saved, and broadcast global project changes through the existing SSE channel.

**Tech Stack:** React 19, TypeScript, Fastify 5, PocketBase, existing browser storage and Server-Sent Events.

**Spec:** `docs/superpowers/specs/2026-10-23-shared-sourcing-projects-design.md`

## Global Constraints

- All authenticated users can read all projects.
- Branch sessions can write only projects whose `originBranch` matches their server-verified branch; superusers can write any project.
- Cloud is the source of truth; browser storage is a cache and preserves data during failed cloud reads.
- Offline create, edit, and delete operations are blocked and clearly reported.
- Project IDs are unique; migration is idempotent and never overwrites an existing same-ID cloud record.
- Do not change RPL parsing, project fields, or branch database synchronization.
- Do not deploy or alter live production records in this implementation.

## Review Focus

- **Forged branch headers or project payloads:** server must derive authorization from the verified session and compare stored `origin_branch`; cover with focused authorization checks where the current API test harness permits.
- **Cloud list empty while local cache has projects:** migrate only projects owned by the current branch or a superuser; preserve all rejected local records.
- **Cloud read outage:** retain and display local cache, show that it may be stale, and do not allow writes to appear saved.
- **Two clients edit the same project:** use PocketBase `updated` as an optimistic concurrency token; return conflict and refresh instead of silently replacing newer data.
- **Stock evaluation from another branch's local cache:** do not publish readiness values computed with the viewer's current branch/cache for a project owned by another branch.

---

### Task 1: Add the PocketBase collection and authenticated server API

**Files:**
- Modify: `server/api.ts`
- Create: `scripts/create-sourcing-projects-collection.ts` (idempotent provisioning script; requires the existing server-side PocketBase superuser credential)
- Add/modify: the repository's existing API checks for authenticated read, branch-owned writes, forged branch rejection, superuser writes, and stale update conflicts

**Interfaces:**
- `GET /api/sourcing-projects` returns `{ ok: true, projects: SourcingProject[], versions: Record<string, string> }` for every caller accepted by `requireDbMutationAuth`.
- `PUT /api/sourcing-projects/:projectId` accepts `{ project: SourcingProject, expectedUpdated?: string | null }`; creates only when expectedUpdated is null/omitted and updates only when the cloud version equals expectedUpdated. Returns `{ ok: true, project, version }` or HTTP 409 for stale writes.
- `DELETE /api/sourcing-projects/:projectId` accepts `{ expectedUpdated: string }`, applies the same version check, and returns the deleted project ID.
- Collection fields are `project_id` (unique text), `origin_branch` (text), and `project_data` (JSON); collection rules deny direct client access because all operations pass through these routes.

- [ ] Define the collection schema in the provisioning script and ensure rerunning it does not create duplicate collections or alter an incompatible existing schema.
- [ ] Add focused checks for: authenticated global read; matching-branch create/update/delete; cross-branch rejection despite forged headers; superuser cross-branch write; create conflict on duplicate project ID; stale update/delete returning 409.
- [ ] Run the focused checks and confirm they fail before route implementation for the intended missing behavior.
- [ ] Implement collection provisioning and the three API routes using `requireDbMutationAuth`, `requireWriteAuth`, `getPbSuperuserToken`, and the existing audit/realtime patterns.
- [ ] Re-run focused checks and confirm only authorized operations succeed.

### Task 2: Add a cloud-backed project repository and safe local migration

**Files:**
- Modify: `src/pocketbase.ts`
- Modify: `src/services/projectStorage.ts`
- Create: `checks/check-sourcing-project-sync.ts`

**Interfaces:**
- `loadSourcingProjects(): Promise<{ projects: SourcingProject[]; versions: Record<string, string> }>` fetches the shared list through the server API.
- `upsertSourcingProject(project: SourcingProject, expectedUpdated?: string | null): Promise<{ project: SourcingProject; version: string }>` uses the authenticated branch-session headers and reports 401/403/409/network errors to the caller.
- `deleteSourcingProject(id: string, expectedUpdated: string): Promise<void>` enforces version-aware deletion.
- `mergeAuthorizedLocalProjects(cloud, local, callerBranch, isSuperUser)` returns cloud records unchanged for matching IDs and local-only records eligible for upload.
- `getAllProjects()` remains a synchronous cache read; cloud-backed mutation functions are asynchronous and update the cache only after successful cloud writes.
- `evaluateProjectReadiness(project, originBranch, localStockPplb): Promise<SourcingProject>` becomes a pure computation and returns the evaluated copy without saving it implicitly.

- [ ] Add focused checks for idempotent local-only migration, same-ID cloud preservation, other-branch local record preservation, and cache preservation on cloud failure.
- [ ] Run focused checks and confirm expected failures before implementation.
- [ ] Implement fetch/write methods against the server API; never write directly to the PocketBase collection from the browser.
- [ ] Implement merge/migration by project ID and upload only records authorized for the current session; preserve rejected records in local cache and return them for user-visible reporting.
- [ ] Update cache only from successful cloud responses; surface errors without changing local state to look saved.
- [ ] Re-run focused checks and confirm expected behavior.

### Task 3: Wire Sourcing UI to shared state and conflict behavior

**Files:**
- Modify: `src/pages/Sourcing.tsx`
- Modify: `src/services/projectStorage.ts`
- Modify: `src/services/stockSyncService.ts`
- Add/modify: focused checks for online write failure handling and branch-correct readiness persistence

**Interfaces:**
- Add Sourcing page state for cloud load status (`loading`, `ready`, `offline`) and per-project PocketBase versions.
- `refreshProjectsFromCloud(): Promise<void>` loads the cloud list, migrates authorized local-only records, then refreshes the local cache and page state.
- All create, rename, edit, reevaluate, and delete actions await cloud persistence; failed writes keep the previous cache and display an actionable notification.
- On 409, refresh the latest cloud project and tell the user to retry; do not retry the stale payload automatically.

- [ ] Identify every Sourcing and stock-sync project mutation callsite and convert it to the asynchronous cloud-backed interface.
- [ ] Restrict automatic readiness reevaluation to projects owned by the active branch, compute using that branch's stock, then persist through the version-aware cloud upsert. Other-branch projects retain their last shared evaluation until their owning branch reevaluates them.
- [ ] Remove the implicit `saveProject` side effect from `evaluateProjectReadiness`; update `Sourcing.tsx` and `stockSyncService.ts` to persist only after cloud confirmation.
- [ ] Load shared projects on page entry, preserve local cache if the request fails, and show a clear offline/read-only message.
- [ ] Disable project mutation controls when cloud is unavailable or the user lacks write authorization.
- [ ] Handle first-sync rejected records, failed writes, and stale update conflicts with clear Indonesian notifications.
- [ ] Review UI callsites to confirm no path still treats local-only mutation as a successful shared save.

### Task 4: Refresh all open clients after project changes

**Files:**
- Modify: `server/api.ts`
- Modify: `src/pages/Sourcing.tsx`
- Modify: `src/db.ts` only if needed to expose project events from the existing SSE listener
- Add/modify: focused checks for global event delivery and reconnect refetch

**Interfaces:**
- Server broadcasts `sourcing_projects_updated` without a branch filter after successful create, update, and delete.
- The client dispatches `PROJECTS_SYNC_EVENT` and calls `refreshProjectsFromCloud()` when receiving that event.
- On SSE reconnect or browser focus, Sourcing refetches the list to recover missed events.

- [ ] Extend the existing SSE handler to recognize the global project event without changing branch database handling.
- [ ] Broadcast only after the PocketBase write succeeds and include project ID, operation, version, and sender session ID.
- [ ] Ignore the sender's own event and refresh other open clients; handle reconnect by refetching the cloud list.
- [ ] Confirm event delivery is global to clients on different branches and page state converges to the server response.

## Implementation Review

- Check migration preserves both named legacy projects when they are owned by the authenticated branch or migrated by a superuser.
- Check `origin_branch` cannot be changed to another branch during update.
- Check no UI reports a mutation as saved before the API confirms it.
- Check server errors and conflicts leave the latest known cache available.
- Check no stock reevaluation writes cross-branch or viewer-local readiness values into shared records.
- Run the repository build and focused checks after implementation, if explicitly authorized.
