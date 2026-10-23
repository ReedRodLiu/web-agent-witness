# Replica application

This is a separate Vue 3/Vite application with its own lockfile and CI. The hash-routed monitoring entry combines the existing observation and forecast panels with an offline Leaflet map, the authorized Nanping township boundary (142 features), its Wuyishan subset (10 features), and eight registered tea-garden markers. Five weather-grid and two tea-index responses are preserved as approved raw byte samples with source/output hashes; they are not decoded or drawn. Radar, imagery, terrain, and grid-derived map coloring remain explicitly blocked because no approved reusable source bytes or decoder are available.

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
TICKET76_RUN_DIR="$PWD/.local/acceptance/production-$(date -u +%Y%m%dT%H%M%SZ)" npm run test:visual -- --grep-invert 'typed synthetic adapter parser errors and operator-released late responses stay panel-local'
~~~

The excluded case uses a test-only synthetic adapter harness served by the development server; it is intentionally absent from the production build. The other browser cases run against the production preview. Keep the preview listening on port 4174 while the suite runs so Playwright reuses it.

The suite blocks external HTTP and WebSocket requests in isolated browser contexts and records the normal application context's outbound count separately. It does not visit the source website. Synthetic fixtures are confined to the test harness; the production entry page has no QA route or hidden test API.
