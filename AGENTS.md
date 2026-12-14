# Agent and contributor instructions

## Project status and sources of truth

- This is an early phase-1 implementation. Core supports read-only previews, streamed copy with checksum verification, verify-before-trash moves, and selected-asset partial metadata sync (favorites, visibility, nonempty descriptions, ratings, complete GPS pairs, resolvable date offsets, opt-in additive tags and owned albums, and opt-in crop/rotate/mirror edits copied to target assets that have none). Full metadata sync is not implemented. The backend wires core execution and a time-zone-aware scheduler to persisted jobs/runs, per-instance locks, history/retention, SSE, dashboard summaries, instance checks and throttled progress. There is no authentication on this branch (see Lean branch). The frontend has Settings, a Dashboard whose Svelte Flow instance map also manages instances (there is no separate Instances screen), Run/live console with a run diagram, Jobs with a pipeline editor plus batch/schedule editors, and History. The Svelte Flow screens were checked by hand in a browser with dry runs, one small real copy, one real move of 3 assets and one real metadata-sync run that found nothing to change; a metadata-sync run that writes a field was watched once (the favorite flag only; other field types have not been exercised against a real server) and a scheduled run was (an hourly schedule fired on time), and there is no mobile layout. Executor and scheduler validation uses fake Immich and clocks; do not claim full browser or live-server compatibility. See README for current verification limits and do not describe planned behavior as existing functionality.
- `SPEC.md` is the product specification. Follow its goals, safety rules, and out-of-scope list; `README.md` documents current implementation, supported commands, and the roadmap. If implementation reality and the specification differ, preserve the distinction and update the relevant docs when behavior changes.
- Implement incrementally in the existing packages. Avoid introducing unrelated infrastructure or replacing the selected stack without an explicit requirement.

## Lean branch (no authentication)

This branch is a lean variant for a home NAS on a trusted LAN. It must never be exposed to the internet.

- No authentication: no login, setup, users, sessions, password recovery, CSRF, `COOKIE_SECURE` or `TRUST_PROXY`. A single local owner replaces per-user accounts (ownership columns stay; all requests use that owner).
- The `Origin`/`Host` check on state-changing `/api` requests replaces CSRF protection.
- `SECRET_KEY` is optional; without it a random key is generated into `$DATA_DIR/secret.key` (`/app/data` in the image, the `immich-sync-data` volume). Losing it means re-entering API keys.
- Binding `8080:8080` on all interfaces is intentional here; the database publishes no port. Compose pulls `ghcr.io/rafe95/immich-sync:lean`, which `.github/workflows/release.yml` publishes on every push to `lean`; never publish `latest` or version tags from this branch (the GHCR `latest` image is the main branch with auth).
- The data safety invariants below are unchanged. Where other sections or `SPEC.md`/`README.md` mention accounts or auth, this section wins on this branch.

## Workspace and commands

This is a Bun workspace with `core`, `backend`, and `frontend` packages. From the repository root:

```bash
bun install
bun run db:up              # docker or podman: CONTAINER_RUNTIME=docker|podman|auto, see scripts/compose.sh
bun run dev
bun test
bun run typecheck
bun run build
bun run db:down
```

- `bun run dev` starts the backend on port 8080 and the Vite frontend on port 5173; the frontend proxies `/api` to the backend.
- Database integration tests run only when `TEST_DATABASE_URL` is set. For the development database, use `TEST_DATABASE_URL=postgres://immich_sync:devpassword@localhost:55432/immich_sync bun test`.
- `bun run build` builds the frontend into `frontend/dist`; `bun run start` starts the backend and serves that build when `STATIC_DIR` is set.
- For deployment, use Docker Compose as documented in `README.md`. The app should bind to localhost by default; network exposure requires HTTPS and a reverse proxy.

Run focused tests for changed behavior, then `bun test` and `bun run typecheck` when the scope warrants it. There is no separate lint command defined in the root package scripts.

## Package boundaries and conventions

- `core/`: pure TypeScript engine code using the official `@immich/sdk`; keep HTTP server, database, and UI concerns out of this package. The copy/move planner is read-only; `copyAssets` supports copy-only execution with streamed originals and target checksum verification, with metadata sync explicitly disabled. `syncMetadataFields` is a selected-asset building block limited to favorites, timeline/archive visibility, nonempty descriptions, ratings, complete GPS pairs, date taken with a resolvable time zone offset, opt-in tags (matched by exact value, created on the target if missing, additive), and opt-in additive owned-album membership matched by exact name (creating missing albums is a separate opt-in); opt-in `includeEdits` copies the source's crop/rotate/mirror edit list only to a target asset with no edits (differing target edits are left alone and reported, never replaced; needs `asset.edit.get` on both sides and `asset.edit.create` on the target; not yet verified against a live Immich; stacks are not synced); `moveAssets` copies, then trashes (never force-deletes) on the source only assets verified on the target by checksum and, when enabled, successfully metadata-synced via `syncMetadataFields`; `runStep` (`core/src/step.ts`) is the single step entry point for copy, move and `sync_metadata` (assets already on both sides, never uploads); it waits (bounded, abortable, injectable delay) for the target's `exifInfo` before metadata sync and reports a timeout as a metadata failure so a move does not trash the asset; `planTransfer` (and the instance check) honour an optional abort signal: a cancel during planning aborts the request in flight and rejects with the signal's reason, never as a per-asset failure, and `runStep` then reports `cancelled` with nothing changed on either server; `moveAssets` passes the signal into its final checksum verification and re-checks it right before the trash request, so a cancel there records the asset as cancelled and trashes nothing (the trash request itself is deliberately not abortable); `runStep` delivers asset and typed `progress` events live through `onEvent` (copyAssets/moveAssets/syncMetadataFields take optional `onAsset`/`onProgress`; `result.events` stays complete and ordered), and `sync_metadata` planning requires only metadata-sync permissions (source read; target read + `asset.update`; album/tag permissions only for enabled options), not `asset.upload`; full metadata sync is not implemented. The backend owns jobs and calls this entry point; keep ownership out of core.
- `backend/`: Bun HTTP/API server, PostgreSQL access through `Bun.sql`, SQL migrations, and (as implemented) execution, scheduling, authentication, and log streaming. The backend owns job execution; browser lifetime must not control a run. `createCoreExecutor` (runs/executor.ts) runs steps through core's `runStep`, and `scheduler.ts` fires schedules through the run manager; both are verified only with the fake Immich server and fake clocks, not a live Immich.
- `frontend/`: Svelte 5 + Vite + Skeleton (Tailwind 4). Follow existing Svelte 5 patterns, including runes where used, and keep Immich API credentials and direct Immich traffic out of the browser. Svelte Flow (`@xyflow/svelte`, pinned) components live in `src/flow/`; graph, layout and status logic is pure TypeScript with unit tests in `src/lib/flow/`. Colours come from Skeleton theme tokens. Canvases never change data by dragging: instances and jobs change only through panel forms and buttons that use the existing API calls and confirmations.
- Follow the surrounding TypeScript style, package boundaries, and existing APIs. Prefer small, typed changes and update tests and documentation alongside behavior changes.
- Database migrations are plain SQL files named `NNNN_description.sql`, applied in name order and each in its own transaction. Add a new migration for schema changes; do not silently rewrite an already-applied migration.

## Immich integration

- Use `@immich/sdk` for Immich API calls. Supply each call with that instance's own `RequestOpts` (`baseUrl` and `x-api-key`); do not use the SDK's global `init()`, because a step talks to source and target servers side by side.
- An instance represents one server and one user's API key. Validate inputs consistently with `core/src/instance.ts`; aliases and API URLs must not be used to smuggle credentials into logs or browser responses.
- Require Immich v3.3 or newer (the project moved from v3.2 after a real v3.3.5 server showed v3.3 search semantics, e.g. `total` is the page size and `withDeleted` cannot be combined with `filter`; the local `SPEC.md` may still say v3.2). Check endpoint and permission behavior against the supported Immich versions: the exact permission list in `SPEC.md` is explicitly provisional and must be verified rather than assumed.
- Use per-instance connection and permission checks before a job depends on an instance. For a batch, validate every participating instance before the first step can make changes.

## Data safety invariants

These are hard requirements for any transfer or mutation implementation:

- A dry run makes no changes on either Immich server. It may inspect assets and compare metadata, then report the prospective work.
- Stream original media from source to target; do not persist photo or video payloads in local files or temporary staging. Verify target presence by checksum before considering an asset transferred.
- Never permanently delete assets. A move may put an asset in the source server's trash **only after** target verification and, when enabled, successful metadata synchronization for that asset.
- Never re-upload an asset found only in the target's trash; report and skip it. Skip assets already present on the target so reruns remain safe and idempotent.
- Refuse a source and target that are the same server and same user. Partner-shared assets are excluded as specified, and trashed source assets are excluded by default; the `includeTrashed` option (copy and `sync_metadata` only, never move) opts in to the source's trash and never changes the target-trash rule above.
- A failure on one asset should be logged and handled according to the operation's rules without losing already verified work. Cancellation must not trash unverified or half-completed assets.
- Preserve metadata semantics from `SPEC.md`: source values are applied where they differ, target-only data is not removed, and people/face names are not synced.
- Keep the backend as the only component that communicates with Immich. Do not return API keys to the browser, include keys or credential-bearing URLs in logs,. Never publish the database port in compose. Log lines never contain passwords, API keys or the secret key.

## Ownership (single local owner)

- Ownership columns remain, but there is exactly one implicit local owner, resolved at startup (the oldest admin when the database came from main, otherwise a created `local` user). Every request, run start and scheduler operation uses that owner; there are no accounts, sessions, roles or user management.
- Keep stores owner-scoped as before and keep scheduler/executor system operations explicitly separate. Do not add code that reassigns or erases rows by owner. Never touch Immich data when changing app data.
- The owner-write barrier and in-flight start tracking, where they still exist, remain a single-backend model, not coordination across backend replicas.

## Jobs, persistence, and logs

When implementing the planned job system, use `SPEC.md` as the behavior contract:

- Run manual, scheduled, and batch work through the backend-owned execution path. Persist run settings, status, summaries, and structured log events so history remains available after restart.
- Enforce per-instance write locks so concurrent jobs cannot write to the same target or move from the same source at once; unrelated instances may run in parallel.
- Run batch steps in order. Validate all instances before step 1, and record skipped/not-run outcomes when a step stops the job.
- Keep structured progress and summary events usable by both the live console and history. SSE reconnects should resume from the last event received.
- Schedules must honor their time zone, enabled/paused state, no-overlap rule, and documented missed-run default. A scheduled move requires explicit confirmation when configured.
- State-changing API requests with an `Origin` header whose host differs from `Host` get 403 (the only request guard on this branch). Encrypt stored API keys with the secret key (`SECRET_KEY` if set, at least 32 characters, otherwise `$DATA_DIR/secret.key`, auto-generated with mode 600); fail closed if the key cannot be read or written.

## Tests

- Add or extend tests with behavior changes. For engine integration scenarios, use the fake Immich server pattern in `core/test/fake-immich.ts` and test both successful and negative paths. Planner tests cover paginated filtering, checksum classification, target-trash handling, Live Photo components, preflight and read-only behavior; copy tests cover streaming, verification, reruns, cancellation, per-asset failures and Live Photo linking; metadata-field and metadata-album tests cover the supported partial operations, exact-name matching, additive membership, ownership, permissions, dry runs, cancellation and failures. Fake-server tests do not prove live-server compatibility or complete metadata sync.
- Prioritize the safety scenarios from `SPEC.md`: target-trash handling, Live Photos, idempotent reruns, checksum verification, verify-before-trash, dry-run non-mutation, and per-asset failures.
- Database tests must be explicitly gated by `TEST_DATABASE_URL`; do not make ordinary tests depend on an implicit local database.
- Do not weaken or skip a failing test to make a change pass. Diagnose the behavior and fix the implementation or the test expectation when justified.