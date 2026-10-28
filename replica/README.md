## Offline autonomous workbench

The default `#/workbench` route is a complete, local-only tea-garden workspace. It uses two fixed demonstration forecast runs for 2026-10-28 at 08:00 and 20:00, eight registered gardens, five-day and 24-hour forecasts, fixed observations, seven locally drawn map products, risk guidance, and CSV/TXT exports. The banner and map labels identify the data and scoring as demonstrations; they are not live forecasts, source radar, satellite imagery, or elevation data. Gardens 75 and 62 keep separate coordinate forecasts and share the F9271 observation.

`#/monitoring` remains the source-backed capture archive. It keeps approved fixture values, nulls, and source timestamps. Moving between the two routes clears and reloads the active data mode so demonstration values are not presented as archived captures. The workbench uses the authorized local map package, draws its demonstration field to a local canvas, and sends no requests to external map or weather services.

Run the app locally from this directory after installing the project dependencies and provisioning the authorized map resources:

~~~sh
npm ci
npm run check:local
npm run dev -- --host 127.0.0.1 --port 4174
~~~

For a fresh complete development browser acceptance run, choose a new empty evidence directory. The old archive assertions and the new workbench acceptance are both included in `test:visual`:

~~~sh
TICKET79_RUN_DIR=/absolute/path/to/new-empty-evidence npm run test:visual -- --workers=1
~~~

The run records each `AUT-*` case, real CSV/TXT downloads, application network attempts, and the 1920×1080/DPR1 and 800×655/DPR2 screenshots. The test clock fixes only `Date`; browser timers and animation frames continue to run. The synthetic delayed-response harness is development-only and is not part of the production build.

To check the production preview, build and start it in one terminal, then run the applicable browser subset in another terminal while preview remains on port 4174:

~~~sh
npm run build
npm run preview -- --host 127.0.0.1 --port 4174 --strictPort
~~~

~~~sh
TICKET79_RUN_DIR=/absolute/path/to/new-empty-production-evidence npm run test:visual -- --workers=1 --grep-invert "typed synthetic adapter parser errors and operator-released late responses stay panel-local|AUT-RACE"
~~~

The production subset excludes two development-only tests: `typed synthetic adapter parser errors and operator-released late responses stay panel-local` and `AUT-RACE`, both of which require the development test harness. In the current tree, it runs 48 production-applicable browser cases: 32 new workbench cases and 16 existing archive cases. Screenshot output remains candidate evidence; it is not a human-approved visual baseline.

# Replica application

This is a separate Vue 3/Vite application with its own lockfile and CI. The default `/workbench` route provides the offline workspace described above. The `#/monitoring` route preserves the source-backed observation and forecast archive and adds an offline Leaflet map with the authorized Nanping township boundary (142 features), its Wuyishan subset (10 features), and eight registered tea-garden markers. Five weather-grid and two tea-index responses remain approved raw byte samples with source/output hashes; the archive does not decode or draw them. The workbench's demonstration weather fields are separately generated locally and labeled as illustrative; no source radar, satellite, terrain, or decoded source grid is claimed.

## Local setup

Use Node 20 and npm 10, then run npm ci from this directory. Install Chromium with npx playwright install chromium before running the local visual smoke. To provision authorized map data, place 福建乡镇区划与站点归属_20260928.zip at .local/map/source/ or set JCYB_MAP_ZIP to its path, then run:

    npm run provision:map
    npm run check:local
    npm run dev

Provisioning verifies the exact archive SHA-256, CRCs, all 34 internal SHA256SUMS entries, source GeoJSON structure and generated output hashes before making any generated resource available. It generates four files under public/map/ plus a provenance manifest. The archive and generated map resources are gitignored. dev, preview, and test:visual stop with a provisioning message when the source or generated files are absent or invalid. Unit tests and npm run build can run without map resources.

The local build is for local/intranet evaluation only. It must not be published to public hosting because its generated map data is restricted. No remote tiles or map services are used.

## Ticket 76 acceptance runs

Install the project dependencies and the local Playwright Chromium, then run the browser suite:

~~~sh
npm ci
npx playwright install chromium
npm run test:visual
~~~

`test:visual` checks the authorized local map package before starting a headless Chromium run against the development app. It writes each run into the ignored `.local/acceptance/` directory and stores `run-result.json` with the final exit code. The runner resolves the installed `@playwright/test` CLI and starts it with the current Node process, forwarding each argument directly across macOS and Windows. To select a fresh output directory, set `TICKET76_RUN_DIR` to a new or empty directory; the runner refuses to overwrite non-empty evidence. For example:

~~~sh
TICKET76_RUN_DIR="$PWD/.local/acceptance/manual-run-20261023" npm run test:visual
~~~

A production-preview smoke run uses the already-running preview on the Playwright port. In one terminal, build and start the preview:

~~~sh
npm run build
npm run preview -- --host 127.0.0.1 --port 4174 --strictPort
~~~

In a second terminal, run the production-app subset:

~~~sh
TICKET76_RUN_DIR="$PWD/.local/acceptance/production-$(date -u +%Y%m%dT%H%M%SZ)" npm run test:visual -- --grep-invert 'typed synthetic adapter parser errors and operator-released late responses stay panel-local|AUT-RACE'
~~~

The command excludes the same two development-only tests as the #79 production run: the synthetic-adapter parser/late-response test and `AUT-RACE`, which uses the development test harness. In the current tree, the production-applicable subset contains 48 cases: 32 new workbench cases and 16 existing archive cases. Keep the preview listening on port 4174 while the suite runs so Playwright reuses it.

The suite blocks external HTTP and WebSocket requests in isolated browser contexts and records the normal application context's outbound count separately. It does not visit the source website. Synthetic fixtures are confined to the test harness; the production entry page has no QA route or hidden test API.
