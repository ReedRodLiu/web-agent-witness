# Replica application

This is a separate Vue 3/Vite application with its own lockfile and CI. It currently provides the hash-routed monitoring entry only; business panels and map rendering belong to later implementation stages.

## Local setup

Use Node 20 and npm 10, then run npm ci from this directory. Install Chromium with npx playwright install chromium before running the local visual smoke. To provision authorized map data, place 福建乡镇区划与站点归属_20260928.zip at .local/map/source/ or set JCYB_MAP_ZIP to its path, then run:

    npm run provision:map
    npm run check:local
    npm run dev

Provisioning verifies the exact archive SHA-256, CRCs, all 34 internal SHA256SUMS entries, source GeoJSON structure and generated output hashes before making any generated resource available. It generates four files under public/map/ plus a provenance manifest. The archive and generated map resources are gitignored. dev, preview, and test:visual stop with a provisioning message when the source or generated files are absent or invalid. Unit tests and npm run build can run without map resources.

The local build is for local/intranet evaluation only. It must not be published to public hosting because its generated map data is restricted. No remote tiles or map services are used.
