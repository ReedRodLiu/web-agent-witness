# Ticket 20 completion audit

Updated: 2026-10-06 Asia/Shanghai. **PASS for formal A/B acceptance; both formal exports pass the path-cleanliness gate and remain local/unpublished**. This document maps the issue's requirements to evidence; it does not change the frozen acceptance criteria.

Sources: `.scratch/v1-implementation/issues/20-v1-end-to-end-acceptance.md`, `docs/v1-acceptance-checklist.md`, `docs/v1-acceptance-runbook.md`, `.scratch/v1-roadmap/vertical-slice-plan.md` §4.

## Current evidence

- Fresh formal A: `out/run-2026-10-06T000407-fb24/`; 145 continuous timeline rows, 19 screenshots/structs, 6 videos, 1 full-page JPG, and one manually saved CSV. The user's one physical CSV click succeeded: action seq130 → request seq131 → HTTP200 response seq132 → download finished seq135 (263 bytes, suggested filename `demo-orders.csv`, readable CSV content). No retry. `float-stop` seq145. Manual save seq137; business note seq141. Machine verify all PASS; A1–A12 crosswalk in `RUN-A-20261006-FACTS.md`.
- New A has 19 PNG + 1 full-page JPG all manually viewed; three structs were recorded before matching screenshots; 5 links available / 3 action-request-result chains sampled / 56 discovered-only items (three unclicked download items correctly classified). User confirmed all 6 A + 4 B videos locally reviewed, content matches operation and no sensitive information. A report: 11/11 PASS, 0 FAIL, 0 DEGRADED.
- Oct6 new A manifest params are loaded defaults, no overrides; one truthful `body.evicted` at seq30 with record-and-continue. Query response body/result snapshot and CSV bytes remain captured. Current-batch A10 crash evidence passed 41/41 checks.
- Double-clicked `Start-Ticket20-Formal-A.cmd` delegates to existing `start.cmd`. Shared profile launch now supplies only `--start-maximized` and `chromiumSandbox: true`, removing prior `--disable-blink-features=AutomationControlled` and `--no-sandbox` unsupported-flag warnings from this profile. Current run source does not archive Edge chrome, so absence of a visible browser warning is not inferred from page screenshots.
- Final re-export: A and B each scan with 0 host-path findings and 0 raw-path findings. PNG IDAT was deterministically recompressed only where needed, preserving the exact decompressed scanline stream. JPEG marker/metadata bytes remain fully scanned; valid entropy-coded pixel data is not treated as a literal pathname, while malformed JPEG falls back to full-byte scan. Bundles remain local and have not been published.

- Historical failed A: `out/run-2026-09-27T081300-cb94/`; 150 rows, 21 PNG + 2 JPG, 8 videos. One physical CSV click failed (`ERR_BLOCKED_BY_CLIENT`, seq123–125), zero download records. Sealed normally; no retry. This record remains unchanged and is superseded for acceptance by the fresh Oct6 A above.
- Public B: `out/run-2026-09-27T060534-89c3/`; 62 rows, 8 PNG + 2 JPG, 4 videos. DemoQA table filtering and modal open/close completed. Struct-first answers precede archived image viewing; self-review is allowed by runbook §5.4 and its limitation is recorded.
- Both machine archive/sensitive/evidence checks PASS; coverage reconcile zero interacted mismatches. Raw hashes prove A58/B25 files unchanged: `BUNDLE-JSON-SCAN-RESULTS.json`.
- Current download controls: ordinary Edge physical W3C PDF Save, GitHub ZIP, and original fixture CSV succeeded. Local CSV server logged one GET `/dl/csv`, HTTP200 (`ORDINARY-EDGE-LOCAL-CSV.json`). These controls do not count as formal A7 and do not identify the isolated context's root cause.
- Earlier formal launch showed no unsupported `--no-sandbox` warning; a later diagnostic showed an unsupported `--disable-blink-features=AutomationControlled` warning. Both are removed in the new shared-profile launch configuration; the browser chrome is not captured by the run's page screenshots, so warning absence is not inferred from those images.

## Issue requirements

| Requirement | Status and evidence |
|---|---|
| Complete fresh human A with download/save/note/float-stop | **PASS**: Oct6 A finished one physical CSV download, manual save, note and float-stop; see new run facts. |
| Public table/modal/multipage B | PASS: fresh B facts/report. |
| A1–A12 all pass, crash in same batch | **PASS**: new Oct6 A crosswalk documents all 12; same-batch Oct6 crash evidence 41/41. User physically double-clicked the root launcher. |
| params/degrade agree with actual capture | PASS: new A's 11 flattened defaults match `config/params.json`; one `body.evicted` atSeq30 matches `record-and-continue`. |
| Screenshot≥3, struct blind3, chains≥3, gaps≥3 | New A screenshots, struct-first read, three chains and video gaps PASS. Public B struct-first read PASS; B business chains remain DEGRADED because tested actions are client-side. |
| Human review-checklist filled for media | **PASS**: all 20 new A still images reviewed; user confirmed all A6+B4 videos reviewed without sensitive content or operation mismatch; checklists updated. |
| Public B blind-read | PASS with recorded self-review limitation; do not retroactively claim independence. |
| Eleven criteria individually marked | New A has 11/11 PASS. Public B has 10 PASS and one documented DEGRADED item (§14-⑧). |
| Zero FAIL and≤3 DEGRADED | **PASS**: fresh A is 0 FAIL / 0 DEGRADED; B is 0 FAIL / 1 DEGRADED. Historical failed attempts remain immutable. |
| Conclusion archived with run | PASS conclusion is in new A's `verification/report.md`. Earlier report history is preserved. |
| Four ancillary reviews | Registered unverified below; nonblocking per issue. |

## Hard assertions (A1–A12 are different from runbook action steps A1–A10)

| Assertion | Current result |
|---|---|
| A1 capture-time high-risk secrets | PASS machine sensitive scan: raw26 text files/0 hits in new A; visual media reviewed separately. |
| A2 analysis secrets | PASS: B-class34 text files/0 hits in new A. |
| A3 evidence reachable without raw | PASS: zero dangling refs. |
| A4 archive integrity | PASS: new A first session, continuous seq1–145, seal last, refs reachable. |
| A5 video numerical continuity | PASS: new A 6 segments, maxgap2ms, coverage99.998%; all 6 A + 4 B segments were user-reviewed. |
| A6 download trace/trigger/network | **PASS on fresh Oct6 A**: physical trigger seq130, request131, response132 HTTP200, download finished135; no retry. Historical failed A records remain unchanged. |
| A7 independent query result snapshot | PASS: new A click49/request50/response52/body51/result snapshot54; resultUnobserved absent. |
| A8 seal/organize/export | PASS: new A float-stop seal145; original pipeline completed. Final re-export has zero path findings; bundle remains local/unpublished. |
| A9 automatic pipeline including Windows doubleclick | **PASS**: user physically double-clicked `Start-Ticket20-Formal-A.cmd`; existing startup pipeline created new A and completed organize/export. |
| A10 crash recovery | Fresh Oct6 batch `crash-20261006/ac-crash-drill/evidence.json`: 41/41 checks true, real child PID12040 killed with taskkill /F /T, 28 rows in 4 shards. Real kill produced no torn tail; PartB separately constructed a 105-byte torn tail and proved byte preservation. PartC real capture startup ended normally with truthful degradation. Does not prove killing during screenshot/struct write. Sept27 evidence is historical and not substituted for current drill. |
| A11 ordinary fields retained | PASS: new A query returned three synthetic order/customer/amount/region rows; CSV body is readable. |
| A12 size/timing record | New A values recorded in `RUN-A-20261006-FACTS.md`. |

## A12 measurements

The following values are historical A/B. Current Oct6 A measurements are in `.scratch/t20-edge-shared/RUN-A-20261006-FACTS.md` (capture 350045ms; PNG 1679491B; structs 233216B; video 5095961B; body 377B; raw 7094728B; organizer 295ms; bundle 2053270B; zip 2059010B).

Historical byte values are on-disk sizes; capture time is milliseconds. Organize is the original capture pipeline; export timings below are the latest re-export, not the original timings.

| Measure | Main A | Public B |
|---|---:|---:|
| Capture duration ms | 477876 | 230259 |
| Viewport PNG bytes | 1781697 | 1511499 |
| Struct bytes | 256582 | 195443 |
| Video bytes | 6911363 | 7572471 |
| Full-page JPG bytes | 131726 | 257900 |
| Body bytes | 377 | 0 |
| Original organize ms | 206 | 127 |
| Current bundle bytes | 2238456 | 1871989 |
| Current zip bytes | 2247508 | 1876821 |
| Current clean/scan/zip ms | 47/36/44 | 27/21/25 |

Recorded channel subtotal is A9081745/B9537313 bytes (excluding timeline/meta): PNG19.62%/15.85%, struct2.83%/2.05%, video76.10%/79.40%, full-page1.45%/2.70%, body0.004%/0%. These percentages do not describe total raw archive volume.

## Export and media

- JSON/NDJSON strings and keys are decoded before scanning; malformed JSON falls back to complete source. Full binary scanning and drive-root detection are preserved. The prior ASCII-only/root-excluding implementation was withdrawn. Compilation and 26 bundle-clean/export/zip tests passed.
- Historical scan before final cleanup: A host4/raw0, B host3/raw0 (fresh A separately had 10 hits). Those hits were compressed image payload bytes and have been resolved as described above; final path scan is 0/0 for both runs.
- All still images contain local synthetic/public DemoQA examples, no private user information found. The user confirmed all 6 new A + 4 B videos were reviewed locally and found no sensitive data or operation mismatch; both checklists record this. Sealed raw was preserved. Final bundle/zip remain local and unpublished.
- Browser policy previously denied local video navigation and `edge://downloads/`; the user supplied the remaining video judgments through local playback.

## Ancillary review registration

| Item | Status |
|---|---|
| Cross-domain iframe | Unverified in these formal A/B runs; no dedicated evidence used. |
| WS/SSE frame-level capture | Unverified: no WS/SSE interaction exercised. |
| Multiple-run gap filling | Unverified: no dedicated gap-fill run. |
| Multi-tab attribution | Unverified: formal timeline actions are on p0; a historical p1 entry in network metadata is not attribution proof. |

## Resume

1. Formal A is now `out/run-2026-10-06T000407-fb24`; see `.scratch/t20-edge-shared/RUN-A-20261006-FACTS.md` and its `verification/report.md`.
2. Run A/B media checklists are updated after user confirmed all ten A/B WebM reviews. Final A/B bundles pass path cleanliness and remain local/unpublished.
3. Four ancillary reviews remain unverified and nonblocking per the issue; retain that status rather than implying dedicated evidence exists.
