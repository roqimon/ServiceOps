# Shared Sourcing Projects Design

## Goal

Make the Sourcing project list consistent for all logged-in ServiceOps users across devices, while preserving branch-based write authorization and existing local projects.

## Current behavior

`src/services/projectStorage.ts` stores the complete project list in browser storage under `serviceops:sourcing_projects`. `src/pages/Sourcing.tsx` reads and mutates that list directly. PocketBase synchronization currently covers branch databases but not Sourcing projects.

## Proposed architecture

PocketBase becomes the source of truth for Sourcing projects. Store one record per project in a dedicated `sourcing_projects` collection with a unique `project_id`, `origin_branch`, and JSON project payload. The collection is accessed through authenticated ServiceOps API routes in `server/api.ts`; the browser does not receive collection write access or superuser credentials.

All authenticated users can read the shared list. A branch session can create, update, or delete only projects whose `originBranch` matches the branch attached to that server-verified session. A superuser can modify projects from any branch. The server validates the project ID and origin branch against the record for updates and deletes; it never trusts a client-supplied branch header as authorization.

The browser keeps a local cache for startup and offline viewing, then replaces it with the cloud list after a successful fetch. A local-only project is eligible for first-sync migration only when the current writer is authorized for its `originBranch`; superusers may migrate any project. Uploads merge by project ID and do not replace a cloud record that already exists. Online edits and deletes are sent to the server and persisted before the UI treats them as saved. Offline edits are blocked with a clear message, because queuing writes without a conflict workflow could make devices display divergent versions. A stale update receives a conflict response, refreshes the shared copy, and tells the user to retry against the latest version.

Use PocketBase record subscriptions or the existing server realtime channel to refresh open Sourcing lists after cloud create, update, and delete events. If realtime reconnects, refetch the list to recover missed events.

## First-sync migration

On startup, load the cached local projects, fetch the cloud list, and merge local-only projects that the user is authorized to publish. Preserve existing cloud records with matching IDs. Persist the merged cloud response into the local cache. Do not delete local-only records when the cloud request fails. Report rejected migration records so their owning branch can publish them later.

## User-visible behavior

- Opening Sourcing online shows the same cloud project list on all devices and branches.
- Project list updates propagate to other open clients and are recovered by refetch after reconnect.
- Offline mode can show the last cached list; project create, edit, and delete actions explain that a connection is required.
- A concurrent edit does not silently overwrite a newer cloud version; the client refreshes and asks the user to retry.
- Existing laptop-only projects are uploaded during authorized first sync and become shared.

## Security and data integrity

- All PocketBase collection access is mediated by server routes.
- Reads require the existing authenticated-read gate; writes require a verified branch or superuser session.
- The server enforces origin-branch ownership for every write and delete.
- Project IDs are unique in cloud storage; migrations are idempotent.
- Cloud request failures leave the local cache intact and are visible to the user.
- Keep an audit trail for server writes using the established audit logging pattern.

## Scope boundaries

- Do not change stock readiness calculations, RPL parsing, project fields, or branch database synchronization.
- Do not add offline write queues or automatic field-level conflict merging.
- Do not deploy or alter live production records as part of the code change. Collection provisioning and any production rollout are separate operational steps.

## Acceptance criteria

1. Two clients with different browser storage load the same cloud project list.
2. An authorized branch editor can create, edit, and delete projects belonging to that branch.
3. A branch editor cannot change or delete another branch's project, even with a forged branch header or payload.
4. A superuser can maintain projects from any branch.
5. First sync uploads authorized local-only projects without overwriting same-ID cloud records.
6. Failed cloud reads preserve the local cache; online writes fail visibly rather than appearing saved locally only.
7. An open second client refreshes after remote changes and recovers after a realtime reconnect.
8. Stale concurrent edits are rejected and surfaced without silent data loss.
9. Build and focused automated checks pass.
