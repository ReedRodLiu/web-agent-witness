# Ticket 20 Run A facts — 2026-10-06

## Run identity and human path

- Run: `run-2026-10-06T000407-fb24`, local synthetic fixture, `http://127.0.0.1:12508/login`, mode `human`.
- User physically double-clicked root `Start-Ticket20-Formal-A.cmd`; it delegates to the repository's existing `start.cmd` (`node dist/src/orchestrator/run-session.js --edge-shared-profile`). Computer Use listed the exact collector-created tab and confirmed the same run URL before operating.
- Browser startup source now uses only `--start-maximized` for the shared Edge profile and `chromiumSandbox: true`. This removes the prior unsupported flags `--disable-blink-features=AutomationControlled` and `--no-sandbox` in this opt-in profile. The browser chrome itself is outside the archived page screenshots, so those screenshots alone cannot prove whether Edge displayed a warning; no new warning was reported during this run.
- Completed pages/actions: login, home, query (3 synthetic rows), About, lab, native select by keyboard, snapshot lab (modal open/close, menu, accordion, tab, native select by keyboard, editor enter/exit), download lab.
- User normally cancelled the ChatGPT browser-test banner, then physically clicked the unique CSV attachment exactly once. No retry.
- Run sealed normally through the floating control; final timeline row seq145 is `meta.seal reason=float-stop`. Total 145 continuous rows; organize and export finished; zip exists.

## A1–A12 hard-assertion crosswalk

| Assertion | Result | Evidence |
|---|---|---|
| A1 Capture-time high-risk secrets | PASS | `verify:sensitive`: raw text 26 files, original-value hits 0. The sole fixture login secret was masked. |
| A2 Analysis secrets | PASS | B-class text 34 files, original-value hits 0. |
| A3 Evidence reachable | PASS | `verify:evidence`: dangling references 0. |
| A4 Archive integrity | PASS | `verify:archive`: 145 contiguous parsed rows, first `meta.session`, last `meta.seal(float-stop)`, all refs reachable. |
| A5 Video continuity | PASS | 6 segments, max gap 2ms, coverage 99.998%, 19/19 screenshot references; user later confirmed visual review of all six A segments. |
| A6 Download trace / trigger / network | PASS | User physical `action.click` seq130 → GET seq131 → HTTP 200 response seq132 (`text/csv`, attachment `demo-orders.csv`) → `download.record finished` seq135, 263 bytes, full save, SHA256 `d44ed5139817172b6751edc3c2a9cb7f8751126f70b8606e48f91576e9ab8b2d`. No retry. |
| A7 Independent query result snapshot | PASS | query click49 → request50 → response52 / request body51 → after-response snapshot54; screenshot shows three result rows and no `resultUnobserved`. |
| A8 Seal / organize / export | PASS | Floating-control hand save: `snap.mark manual-save` seq137; note: `action.note` seq141; `float-stop` seq145; organizer 295ms; 56-file bundle. Final clean re-export is recorded below. |
| A9 Automatic pipeline + Windows double-click | PASS | User confirmed physically double-clicking `Start-Ticket20-Formal-A.cmd`; that exact wrapper delegated to the existing `start.cmd`; new run and full output were produced. |
| A10 Crash recovery in same batch | PASS | Oct 6 current-batch drill `.scratch/t20-edge-shared/crash-20261006/ac-crash-drill/evidence.json`: 41/41 checks true. Real taskkill recovery, synthetic torn-tail preservation, and truthful boot-race degradation; documented limits remain (not a kill during an in-flight screenshot/struct write; Part C trigger uses stdin-enter rather than a real window close). |
| A11 Ordinary fields retained | PASS | `/api/query` returned three synthetic orders; screenshot and raw result retain order/customer/amount/region fields. CSV payload is readable CSV text, not binary/garbled content. |
| A12 Size / timing | PASS | Capture 350,045ms; screenshots 1,679,491 bytes; structs 233,216 bytes; videos 5,095,961 bytes; body 377 bytes; raw total 7,094,728 bytes; organize 295ms; bundle 2,053,270 bytes; zip 2,059,010 bytes. |

## Parameters and degrade

- `manifest.params.source=default`, fileLoaded true, overrideApplied false. Flattened snapshot/attribution/organize parameter values agree with the corresponding defaults from `config/params.json`.
- One truthful `body.evicted` degradation at seq30, action `record-and-continue`: the `/` navigation response body was evicted after the page moved on. It is not a query/download body; the query body, response and result snapshot exist, and CSV bytes were saved in full.

## Human checks

- T1: all 19 PNG screenshots and the 1 full-page JPG were inspected on 2026-10-06; no real user personal information found; the sampled start / important / last screens accurately depict this run.
- T2: all 3 sampled structs were written up before opening the matching screenshots. Answers are in `verification/manual-struct-blind-read.md`; self-review limitation disclosed.
- T3: inspected login, query and CSV complete action/request/response/result chains; details also in `verification/report.md`.
- T5: checked three unclicked `/dl-lab` items (JSON, XML, binary attachments); each remains `discovered-only` with no interactions, agreeing with its path and timeline. Total discovered-only = 56.
- Media checklist: stills were visually reviewed here. User confirmed all six A videos and four B videos were locally played and checked, with no sensitive content and consistent operation. The user performed this step because the current session's browser safety gate rejected local video navigation.

## Formal report

- `out/run-2026-10-06T000407-fb24/verification/report.md`: 0 FAIL, 0 DEGRADED; all eleven criteria PASS. Final re-export also passes path cleanliness; bundle remains local and unpublished.
- `npm run verify:v1 -- run-2026-10-06T000407-fb24`: archive PASS, sensitive PASS, evidence PASS; machine FAIL count 0.
- Raw timeline and raw manifest hashes were measured after verification; these raw artifacts were not edited by manual review.

## Final export cleanup addendum (2026-10-06)

- Re-exported after path-scan refinement: bundle scan reports host-path 0 / raw-path 0. The full-page JPEG's path-shaped bytes were inside its valid entropy-coded pixel stream; marker/metadata remains fully scanned, malformed JPEG falls back to full-byte scan. PNG IDAT compression was changed only where needed, with decompressed scanline bytes verified identical.
- Fresh `verify:v1` after re-export: archive PASS, sensitive PASS, evidence PASS, machine FAIL count 0. Human §14 report was preserved and remains 11/11 PASS. Sealed raw files were not modified; the bundle/zip remain local and unpublished.
