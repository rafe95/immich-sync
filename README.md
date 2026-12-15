# Immich Sync

Copy, move and sync photos and videos between Immich servers you have API keys for, from a web UI, with dry runs, schedules and batch jobs.

> **Lean branch: no authentication. LAN use only. Never expose it to the internet.** Anyone who can reach the port can use the stored Immich API keys, including to move (trash) photos. If you ever need remote access, put it behind a VPN or a reverse proxy that adds authentication.

> **Status: early implementation.** Implemented today:
>
> - **Engine (`core`)**: read-only copy/move preview, streamed copy with target checksum verification, move (copy, verify, then source trash only), and partial metadata sync (favorites, archive/timeline visibility, descriptions, ratings, GPS, date taken, opt-in tags and additive album membership). Complete metadata sync is not implemented.
> - **Backend**: no accounts or login (one implicit local owner; state-changing requests whose `Origin` host differs from `Host` are rejected with 403), instances API with encrypted API keys and a connection check, jobs and schedules CRUD, per-instance write locks, runs executed in the backend with stored history, structured logs and live events over SSE, and a scheduler that fires schedules in their time zone.
> - **Frontend**: a top navigation bar, a System / Light / Dark theme selector (in the header and in Settings; the choice is kept in the browser only), Settings, and a Dashboard with a summary, running runs and an instance map built with Svelte Flow: instances are nodes, job steps are lines with an arrowhead and a label coloured by operation (the job's schedule or last result), a running job shows its live percentage once the run reports progress (real runs; a dry run reports counts and log lines only), a running one-off run from the Run screen gets a temporary line too, and clicking a line (or its label) opens a details panel next to the map (progress, count tiles, recent log lines, Open run, Cancel run for a running job; steps, last and next run, Open job and Dry run otherwise). The step editor can also opt in to copying crop/rotate/mirror edits (not yet tried on a live Immich). Jobs that run between the same two instances are drawn in separate lanes. Instances are added, edited, tested and deleted from a side panel on the map (Map or List view); there is no separate Instances screen. The Run screen (copy, move or metadata sync, dry run on by default) has a live console with a per-step summary and a run diagram (a Preflight box and one box per step with its status and progress; clicking a step filters the console), and History replays and downloads logs with the same diagram. The Jobs screen lists saved jobs (steps, schedule, next runs, last run); its job editor draws the steps as a pipeline (add by clicking or dragging from a palette, drag to reorder, per-step settings and a checks list), next to a schedule editor (presets or cron, IANA time zone, pause, optional catch-up, explicit confirmation for jobs containing a move) and Run now / Dry run. Live-Immich verification is limited to the hand checks listed here. Checked by hand in a browser against a local dev server: the dashboard map and instance panel, the job pipeline editor and a finished run's diagram. Also checked: a dry run's live diagram, map badges, counts and log lines, drag-to-reorder with a real mouse, editing a job, a paused schedule and "Edit schedule". A real copy of a few assets (last 30 days, between two real servers) was also watched live: the percentage on the map line, the progress bar in the job panel and the run diagram. A real move of 3 assets (verified on the target, then sent to the source server's trash) and a real metadata-sync run that found nothing to change were also watched. A scheduled run was also watched (an hourly schedule fired on time and the dashboard listed its next run). A metadata-sync run that writes a field was also watched: one photo favorited on the source was synced to the target, and a second dry run then showed every shared photo unchanged. Not every field type has been exercised that way (only the favorite flag so far). There is no mobile layout yet: the diagrams only pan and zoom on small screens.
>
> Verification: the engine, executor and scheduler are tested against a fake Immich server and fake clocks. The author has also watched dry runs, a small real copy, one real move of 3 assets, two real metadata-sync runs (one found nothing to change, one synced a favorite) and an hourly scheduled run against real servers. That is a handful of hand checks, not broad compatibility testing: other field types, larger libraries and other server versions are unverified. Treat everything as pre-release and start with dry runs.

## Requirements

- Immich **v3.3 or newer** on every server (tested with v3.3.x; v3.4.x is accepted without a warning after comparing the SDK, not yet run against a live v3.4 server; v3.2 is not supported). When source and target run different versions, the app warns before a step runs.
- To run it: Docker with Compose.
- To develop it: [Bun](https://bun.sh) 1.4+ and Docker (for the development database).

## Run with Docker Compose

No clone needed: on the NAS, put the compose file in a folder and start it.

```bash
mkdir immich-sync && cd immich-sync
curl -fsSLO https://raw.githubusercontent.com/rafe95/immich-sync/lean/docker-compose.yml
docker compose up -d
# or: podman compose up -d
```

Update later with `docker compose pull && docker compose up -d`.

No `.env` file is needed. Then open `http://<your-nas>:8080` (or http://localhost:8080 on the same machine) and add your Immich instances (URL + API key). There is no login, no users and no setup screen.

`docker-compose.yml` uses the published image `ghcr.io/rafe95/immich-sync:lean` (linux/amd64 and linux/arm64), built from this branch. Do not use the `latest` tag: that is the main branch, which has accounts and login. To build from a checkout instead, add `build: .` under `app` and run `docker compose up -d --build`. Everything in `.env.example` is optional: `POSTGRES_PASSWORD` (default `immich_sync`; the database publishes no port, only the compose network reaches it), `SECRET_KEY` and `TZ`.

Docker and Podman both work. `bun run app:up` picks the runtime automatically (Docker if installed, otherwise Podman); force one with `bun run app:up:docker` or `bun run app:up:podman`, or set `CONTAINER_RUNTIME=docker|podman` in `.env`. `bun run app:logs` follows the app log and `bun run app:down` stops the stack (data stays in `./postgres` and the `immich-sync-data` volume).

### Security model (no authentication)

- Port 8080 is published on all interfaces on purpose, so a NAS on your LAN can reach it. **There is no authentication.** Whoever can open the page can use every stored API key: run copies, moves (which trash source assets after verification) and metadata syncs, and change or delete instances, jobs and history. **Never port-forward it to the internet.** For remote access use a VPN or a reverse proxy that adds its own authentication.
- The only request guard: a state-changing `/api` request carrying an `Origin` header whose host differs from `Host` is answered 403. This blocks a web page on another site from driving the app through your browser; it does not authenticate anyone and does not stop non-browser clients on your network.
- API keys are encrypted at rest and never sent back to the browser. Anyone who can read the database and the key file can decrypt them.
- The safety rules below (dry runs, verify-before-trash, never permanent deletion) are unchanged on this branch.

### Ownership and upgrades

Ownership columns are kept in the database, but there are no accounts: all requests use one implicit local owner. At startup the backend uses the oldest administrator if the database came from the main branch, otherwise it creates a user named `local`. Routes for setup, login and users do not exist, and history retention is editable in Settings without signing in. Back up the database before upgrading.

### Secret key and backups

If `SECRET_KEY` is unset (the default), the backend generates a random 32-byte hex key on first start and stores it in `$DATA_DIR/secret.key` (mode 600; `/app/data/secret.key` in the container, on the `immich-sync-data` named volume). If you set `SECRET_KEY` (at least 32 characters) it overrides the file. **Losing the key means the stored API keys cannot be decrypted and must be entered again.**

Back up both:

- `./postgres` (all app data: instances, jobs, schedules, history), ideally while the stack is stopped or with `pg_dump`;
- the `immich-sync-data` volume (the key file), for example `docker run --rm -v immich-sync-data:/d alpine cat /d/secret.key`.

No photos are stored by the app: originals are streamed from one Immich server to the other.

## Develop

```bash
bun install
cp .env.example .env        # DATABASE_URL already points at the dev database; SECRET_KEY is optional (a key file is generated under ./data)
bun run db:up               # PostgreSQL 17 on localhost:55432 (docker-compose.dev.yml); docker or podman, see CONTAINER_RUNTIME
bun run dev                 # backend on :8080 (auto-reload) + frontend on :5173 (proxies /api)
```

Keep `PORT=8080` (the value in `.env.example`) while developing: the Vite proxy reads `PORT` from the same `.env`, and any other value can make the backend and Vite compete for port 5173.

Open http://localhost:5173.

| Command | What it does |
| --- | --- |
| `bun test` | All tests. Database tests run only when `TEST_DATABASE_URL` is set, e.g. `TEST_DATABASE_URL=postgres://immich_sync:devpassword@localhost:55432/immich_sync bun test` |
| `bun run typecheck` | TypeScript in every package, `svelte-check` for the frontend |
| `bun run build` | Builds the frontend into `frontend/dist` |
| `bun run start` | Runs the backend (serves `frontend/dist` when `STATIC_DIR` is set) |
| `bun run db:down` | Stops the development database |
| `bun run db:up:docker` / `db:up:podman` | Start the development database with a specific runtime |
| `bun run app:up` / `app:down` / `app:logs` | Start (builds the image if missing), stop, or follow the logs of the full app stack (`app:up:docker` and `app:up:podman` force a runtime) |

## Layout

| Folder | Contents |
| --- | --- |
| `core/` | Pure TypeScript on the official `@immich/sdk`: instance checks, read-only copy/move preview, streamed copy execution with target checksum verification, and partial metadata-field sync for explicitly selected assets, including optional additive album membership; `moveAssets` adds verify-before-trash move execution (source trash only, never permanent deletion); `runStep` (core/src/step.ts) is a single core entry point for a copy, move or sync_metadata step (normalized result and events delivered live through `onEvent` with progress events, metadata wait before sync, dry run; `sync_metadata` needs no upload permission); complete metadata sync is not implemented. The backend calls `runStep` for all execution. |
| `backend/` | Bun HTTP server: `/api/*`, PostgreSQL via `Bun.sql`, SQL migrations in `src/db/migrations`, serves the built frontend. Also: `GET /api/dashboard` (instances with last check, recent runs, next schedules, running runs, 7-day stats), `GET/PUT /api/settings/retention` (days, 1-3650, default 90; pruned at startup and daily), schedule firings skipped because the previous run is still active or a move is unconfirmed are stored in history as `skipped` runs, instance checks made during runs update the stored last check, and persisted `progress` events are limited to about one per second per step. All verified with the fake Immich server and fake clocks only. |
| `frontend/` | Svelte 5 + Vite + Skeleton (Tailwind 4) single-page app. |

## Safety

- A dry run changes nothing on either server; it only inspects and reports what would happen.
- Assets are never permanently deleted. A move can only put an asset in the source server's trash, and only after the copy is verified on the target by checksum (and, when metadata sync is on, after that succeeded for the asset).
- Assets found only in the target's trash are reported and skipped, never uploaded again. Assets already on the target are skipped, so reruns are safe.
- Source and target must be different (a server and user pair cannot be synced with itself).
- Originals are streamed from one server to the other and never stored by this app. Failures are handled per asset and cancelling a run does not trash anything unverified.
- API keys are encrypted at rest and never sent to the browser; this branch has no authentication, so keep it on a trusted LAN (see Security model).

## Roadmap

1. **Engine** (`core`): read-only preview, streamed copy with target checksum verification, verify-before-trash `moveAssets`, selected-asset partial metadata-field sync (including opt-in additive tags and album membership, and opt-in copying of crop/rotate/mirror edits to target assets that have none, not yet tried on a live Immich) and the `runStep` step runner (copy, move, sync_metadata, with a bounded wait for the target to read uploaded files' metadata) are implemented and tested against a fake Immich server. Next: the remaining metadata synchronization (full metadata sync is not implemented), with the Python script's safety scenarios ported as tests.
2. **Backend**: implemented. Instances API (encrypted keys, connection check), jobs and schedules, backend-owned run execution through `runStep` with per-instance locks, live logs over SSE, history and retention, and a time-zone-aware scheduler. Executor and scheduler tests use a fake Immich and fake clocks; see the verification note above for what was watched live.
3. **Frontend**: Settings, Dashboard (instance map, which also manages instances), Run with live console, Jobs (pipeline, batch and schedule editors) and History are in place. The layout follows the design mocks (a light theme with a grey page and white cards, and a dark theme). Next: more browser verification of runs that write metadata fields, and a mobile layout (none exists yet).
4. **Release**: the multi-arch image workflow (amd64, arm64) on GHCR is written but has never run on GitHub; see Releases. Licence still to be chosen.

## Releases

Pushing a tag that starts with `v` (for example `v0.1.0`) runs `.github/workflows/release.yml`, which builds a multi-arch image (linux/amd64 and linux/arm64) and pushes it to `ghcr.io/rafe95/immich-sync`. Tags are `0.1.0`, `0.1`, `0` (not for `v0.x`) and `latest` (stable tags only, not pre-releases like `v0.2.0-rc.1`). The workflow can also be started manually from the Actions tab, which pushes a `sha-...` tag. CI (`.github/workflows/ci.yml`) runs typecheck, build and tests, including the database tests, on every push and pull request to `main`. The workflows have not been run on GitHub yet. The production image was built and started locally with Podman (health endpoint and built frontend served); the arm64 build under QEMU has not been tried.

On this lean branch the release workflow runs on every push to `lean` (and manually) and pushes `ghcr.io/rafe95/immich-sync:lean` plus a `lean-sha-...` tag; it never pushes version tags or `latest`, which stay with the main branch (with authentication). The paragraph above describes the main branch's workflow.

The licence is not chosen yet (see below), so published images carry no licence label.

## License

Not chosen yet. Note that `@immich/sdk` is licensed AGPL-3.0, which matters for how this project is licensed and distributed.
