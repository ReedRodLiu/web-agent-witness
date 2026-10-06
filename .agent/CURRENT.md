# Current

Protocol: Repo Relay v0.2
State: T20_MERGED_LOCAL_MASTER
Base commit: b0607b4ac5532e93d9f61e87105460af05a46a82
Branch: master
Integrated HEAD: 8338c2c feat(t20): finalize acceptance and clean exports
Working tree: Ticket 20 source and acceptance docs are committed and merged locally. Existing package.json modification and untracked local diagnostics/run evidence remain untouched; the 448 MB crash-drill output was not committed.
Environment: Windows / PowerShell 7.6.6; explicit pwsh.exe, login:false.
Sync: OK
Last updated: 2026-10-06

## Current

- Fresh formal Run A `run-2026-10-06T000407-fb24` passed: 145 contiguous rows, A7's single user-physical CSV click completed with `demo-orders.csv` / 263 readable bytes / HTTP200, hand save, note, `float-stop`; machine archive/sensitive/evidence PASS; §14 11/11 PASS; A1–A12 crosswalk and current-batch A10 (41/41) are documented in `.scratch/t20-edge-shared/RUN-A-20261006-FACTS.md`.
- Public DemoQA B `run-2026-09-27T060534-89c3`: 10 PASS, 1 DEGRADED (§14-⑧ client-side-only flow has no forward network chain), 0 FAIL. Both formal bundle scans now pass at 0 path findings; combined A/B has 0 FAIL and 1 DEGRADED.
- User confirmed all A6+B4 WebM segments were locally viewed, consistent with recorded operations and without sensitive content. Still images are also reviewed; A and B review checklists are updated.
- Export gate after cleanup: A and B both have 0 host-path and 0 raw-path findings. PNG IDAT streams were deterministically recompressed only when needed, preserving their decompressed scanline bytes; JPEG marker/metadata data remains scanned, while valid entropy-coded pixels are not interpreted as literal path strings (malformed files fall back to full-byte scan). Bundles remain local and unpublished.
- Shared-profile launch removes `--disable-blink-features=AutomationControlled` and enables Chromium sandbox to avoid `--no-sandbox`; current arguments are `--start-maximized` only. No unsupported-command warning was reported for the fresh run, though archived page screenshots do not include browser chrome.
- Ticket 20 source changes and report-preservation fix are committed in 8338c2c and fast-forwarded to local master. TypeScript build and fresh verify:v1 passed for both formal runs; raw run evidence remains local. Historical failed sealed A attempts remain unchanged.
- Four ancillary checks (cross-domain iframe, WS/SSE frame capture, multi-run gap filling, multi-tab attribution) remain unverified and nonblocking per issue scope.
- Ticket 20 issue `.scratch/v1-implementation/issues/20-v1-end-to-end-acceptance.md` is marked complete; completion record links the formal A/B evidence. `verify:v1` now preserves an existing human section when refreshing machine facts.

## Resume

Formal acceptance evidence: `.scratch/t20-edge-shared/COMPLETION-AUDIT.md`, `.scratch/t20-edge-shared/ACCEPTANCE-RESULTS.md`, new A facts and both formal `verification/report.md` files. Four optional ancillary reviews remain unverified/nonblocking. Bundles pass the machine path gate but have not been externally published.
