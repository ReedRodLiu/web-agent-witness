# Ticket 20 · Formal acceptance results

Date: 2026-09-27 (Asia/Shanghai)
Branch: `codex/edge-shared-session`
Base/HEAD at start of final review: `b0607b4ac5532e93d9f61e87105460af05a46a82`

## Historical baseline evidence (counts below are from the original review)

| Run | Site / URL | Collection | Machine checks | Human result |
|---|---|---|---|---|
| A `run-2026-09-27T035746-8dbc` | Local synthetic fixture, `http://127.0.0.1:5900/login` | 135 rows; 19 screenshots/structs; 6 video segments; one `demo-orders.csv` download; one manual save; note submitted; `float-stop` | archive PASS; sensitive PASS; evidence PASS; `verify:v1` exit 0 / 0 machine FAIL; crash drill passed in the same batch with its documented limits | The raw T5 sample appeared to misclassify query controls, but the user-facing site rollup marked the grouped items interacted. §14-⑤/⑨/⑩ DEGRADED. |
| B `run-2026-09-27T041319-a1a6` | Public DemoQA, `https://demoqa.com/` (chosen by user) | 65 rows; 9 screenshots/structs; 3 video segments; table filter `Cierra`; category expanded; Small Modal opened/closed; one manual save; `float-stop` | archive PASS; sensitive PASS; evidence PASS; `verify:v1` exit 0 / 0 machine FAIL | FAIL: timeline seq 16 clicks `Elements`, but coverage still lists it as `discovered-only`. T3 has no chains because the site filter is client-side. |

## Manual review

- Run A actual route: `/login` → `/` → `/query` → `/about` → `/lab` → `/snap-lab` → `/dl-lab`. One downloaded file was `demo-orders.csv`; note text and important states were checked against the sealed timeline.
- Run A has 3 complete candidate chains (login, query result, lab navigation). Query linkage is correctly worded as a candidate, not confirmed causality.
- Run B actual route: `/` → `/elements` → `/webtables` → `/modal-dialogs`. The table filter reduced the visible sample to Cierra Vega; no business XHR/fetch was emitted. All official T2 structs were written up before their screenshots were opened; supplemental loaded-home and table states were also read struct-first and visually matched. The automatic T2 sample omitted the table page and included an early blank page state.
- All still screenshots in both runs were visually checked. Run A contains synthetic fixture data; Run B contains DemoQA sample data such as `cierra@example.com`. No private user information was found.
- Video T4 numeric checks pass (A: 6 segments, max gap 2ms, coverage 99.998%; B: 3 segments, max gap 2ms, coverage 99.998%). WebM playback/frame content was not visually inspected; both reports mark this DEGRADED.
- Export cleanliness warnings remain: A 32 suspected path hits; B 17. Some appear to be schema-legend/binary false positives and some are `raw/` relative references, but they have not been cleared or formally classified. Neither bundle was shared.
- A's `body.evicted` at seq 28 records that the login response body was unavailable. A's T2 review was DEGRADED because the relevant screenshots had already been seen before the struct-only read.

## Historical baseline verdict (2026-09-27): FAIL

The baseline diagnosis was refined: old Run B's `Elements` click was a true T5 false negative; old Run A's raw sample showed duplicate discovery entries, but its user-facing site rollup promoted the grouped query items to interacted. The matcher fix and regression evidence are recorded in `.scratch/t20-edge-shared/T20-COVERAGE-ROOT-CAUSE.md`.

## Post-fix retest status

| Run | Site / URL | Collection and checks | Human result |
|---|---|---|---|
| A′ `run-2026-09-27T045149-5688` | Local fixture, `http://127.0.0.1:7737/login` | 147 rows; machine archive/sensitive/evidence PASS; corrected reconcile 0 interacted items still `discovered-only` | FAIL: one CSV click blocked with `ERR_BLOCKED_BY_CLIENT`; sealed unchanged. |
| B′ `run-2026-09-27T060534-89c3` | DemoQA, `https://demoqa.com/` | 62 timeline rows; 8 screenshots/structs + 2 full-page JPG (T1 samples 3); 4 video segments; table filter, modal open/close and manual save; machine gates PASS | No per-run FAIL; §14-⑧/⑨/⑩ DEGRADED. T3 has no business chain because this flow emitted no action-linked request. |
| A″ `run-2026-09-27T061653-9bb2` | Local fixture, `http://127.0.0.1:9192/login` | 139 rows; 20 screenshots/structs; 10 video segments; one manual save and note; machine gates PASS; reconcile 0 interacted mismatches | FAIL: the sole CSV click yielded `ERR_BLOCKED_BY_CLIENT`; download records = 0. Human review has exactly three DEGRADED items (§14-⑤/⑨/⑩). See `out/run-2026-09-27T061653-9bb2/verification/report.md` and `RUN-A-POSTFIX2-FACTS.md`. |
| A‴ `run-2026-09-27T081300-cb94` | Local fixture, `http://127.0.0.1:7590/login` | 150 rows; 21 screenshots/structs; 8 video segments; A1–A6, A8 save, A9 note, and float-stop completed; machine gates PASS; coverage reconcile 0 mismatches | FAIL: user's one physical CSV click yielded `ERR_BLOCKED_BY_CLIENT`; download records = 0. No retry. §14-⑤/⑨/⑩ DEGRADED; bundles remain local. Report and facts: `out/run-2026-09-27T081300-cb94/verification/report.md`, `RUN-A-RETRY-081300-FACTS.md`. Unsupported `--no-sandbox` warning absent on this launch. |

### Diagnosis and current state

- Historical A7 failures included Computer Use click/Enter failures, while a matched Playwright `acceptDownloads` click succeeded. Fresh formal run `run-2026-09-27T081300-cb94` added stronger evidence: the user physically clicked the CSV link in the exact collector-opened Edge tab and got the same `ERR_BLOCKED_BY_CLIENT`. Therefore the prior inference that Computer Use activation alone caused the block is superseded. The Edge profile contains only the official ChatGPT extension; its inspected DNR rules modify request headers and contain no block action, and capture code has no route/abort hooks. The exact cause remains unresolved.
- At the time of this original diagnosis, Computer Use saw no collector tab and the launch gate/shell delay remained unresolved. The later extension reinstall and successful shared-tab binding enabled fresh Run A `run-2026-09-27T081300-cb94`; see the dated retry entry below. Do not treat the earlier interrupted launch `074014-b024` as acceptance evidence.
- Historical next step at that time: start a fresh full Run A after restoring extension binding. This was completed by run `run-2026-09-27T081300-cb94` below. Before another formal A, diagnose the user-physical-click failure without changing or retrying any sealed archive. The completed DemoQA Run B does not need repetition.

### Fresh Edge retry (081300)

- The user's extension installation enabled Computer Use to attach to the exact Edge tab started by the collector. Fresh Run A `run-2026-09-27T081300-cb94` completed A1–A6 and A8–A10, and was normally sealed. The user's one physical CSV click still yielded `ERR_BLOCKED_BY_CLIENT`; it was not retried. Full facts and manual report are in `RUN-A-RETRY-081300-FACTS.md` and the run's `verification/report.md`.
- Two later minimal same-profile probe pages expired without a user click: the server saw only `/` and `/favicon.ico`, no CSV request or download. They provide no diagnostic outcome and do not establish the block's cause. The screenshot privacy review for this archive is now complete (21 PNG + 2 full-page JPG, synthetic fixture data only).
- This launch did not show the unsupported `--no-sandbox` warning; the targeted `chromiumSandbox` launch setting is observed working. Ticket 20 remains FAIL/incomplete because A7 did not produce a download. Human review retains three explicit DEGRADED items (struct blind-read order, video visual review, export-path classification); no external bundle has been shared.
- Initial structural-path scan before the final cleanup found path-shaped bytes inside compressed image payloads; those findings are superseded by the final cleanup addendum below.

### Public-site download diagnosis (2026-10-06)

- User confirmed that saving the inline W3C `dummy.pdf` with Edge's PDF viewer `保存 (Ctrl+S)` succeeded; the downloads panel showed `dummy.pdf`. This checks viewer-based saving only.
- In ordinary Edge profile `用户配置 1`, one Computer Use click on GitHub's visible `Code` → `Download ZIP` link for public `octocat/Hello-World` navigated to `codeload.github.com`, where Edge displayed `ERR_BLOCKED_BY_CLIENT`. A direct `httpbin.org/bytes/64` navigation produced the same error before a response was visible; it is not counted as a completed download attempt. Because these were automated actions, they do not establish the outcome of a physical user click in ordinary Edge.
- A supported browser-tab click was then made once on DemoQA's public `Download` button. Its page showed no visible change. Edge's `edge://downloads/` page was denied by the browser URL policy, so whether `sampleFile.jpeg` downloaded is unverified; ask the user to check the Downloads panel. Do not repeat the click.
- At that earlier diagnostic stage, the automated GitHub result did not identify whether Edge, an extension, or another profile setting was responsible. Later Oct6 ordinary-Edge physical controls succeeded on GitHub ZIP and local CSV; the isolated collector A7 result is now recorded separately below. Do not retry historical blocked probes or count them as A7.
- 2026-10-06: the user manually opened ordinary Edge GitHub `octocat/Hello-World`, physically clicked `Code → Download ZIP`, and reported complete success (filename not reported). The user then physically clicked CSV once at `http://127.0.0.1:8382/dl-lab` in that ordinary Edge and reported success. Server evidence records one GET `/dl/csv`, HTTP 200: `ORDINARY-EDGE-LOCAL-CSV.json`. Both are diagnostic controls, not formal A7. The local fixture can download in ordinary Edge; the isolated collector context differs, but the exact cause is not established.

The coverage regression checks passed earlier. This review compiled TypeScript and passed 26 bundle-clean/export/zip tests. Neither bundle was shared.

## Current export and media review (2026-10-06)

- Historical Sept27 scans detected path-shaped byte sequences in compressed image payloads; the final structural scan below supersedes these counts without changing either sealed raw run.
- The ASCII-only binary scan and drive-root exclusion were withdrawn; 26 regression tests protect Unicode paths, roots, escaped JSON, NDJSON and malformed JSON fallback.
- Both runs retain archive/sensitive/evidence PASS, zero machine FAIL. `BUNDLE-JSON-SCAN-RESULTS.json` proves A58/B25 raw files unchanged.
- Human redaction checklists contain results for all still images. On 2026-10-06 the user confirmed all A8/B4 video segments were locally played and reviewed, with no sensitive content or operation mismatch. Analysis edits only affect these manual checklists.
- Complete requirement audit and remaining work: `COMPLETION-AUDIT.md`.

## Fresh formal Run A — 2026-10-06

| Run | Site / URL | Collection and checks | Human result |
|---|---|---|---|
| A⁗ `run-2026-10-06T000407-fb24` | Local synthetic fixture, `http://127.0.0.1:12508/login` | 145 rows; 19 screenshots/structs + 1 full-page JPG; 6 video segments; user-physical single CSV click; manual save, note, `float-stop`; verify archive/sensitive/evidence PASS; same-batch crash drill 41/41; physical Windows launcher doubleclick | **PASS**: download action130 → request131 → HTTP200 response132 → finished135 (263 readable CSV bytes, `demo-orders.csv`); 11/11 §14 criteria PASS, 0 FAIL/DEGRADED. No retry. See `out/run-2026-10-06T000407-fb24/verification/report.md` and `RUN-A-20261006-FACTS.md`. |

- User additionally confirmed all six A and four B WebM segments were locally played and reviewed; both analysis-side media checklists were updated.
- Final formal A/B acceptance: **PASS**. B retains one DEGRADED finding (§14-⑧ no forward business-request correlation); combined formal criteria have zero FAIL and one DEGRADED. Final A/B export scans both report host-path 0 / raw-path 0. Bundles remain local and unpublished.

## Final formal A/B verdict (2026-10-06): PASS

The coverage matcher repair is accepted by its regression evidence and fresh B review, and the actual bundle raw-path leaks/count discrepancy are corrected. Fresh formal A now includes a successful single physical CSV download and satisfies all eleven manual criteria. Historical failed A runs remain unchanged. Final A/B export scans both report zero path findings; bundles remain local and unpublished. Do not alter any sealed raw data.

### Final export cleanup — 2026-10-06

- A and B were re-exported and each passed with host-path 0 / raw-path 0; a fresh `verify:v1` pass confirmed archive, sensitive and evidence checks for both runs.
- PNG IDAT is re-compressed deterministically only when needed and accepted only when the decompressed scanline stream is byte-identical and the complete PNG scan is clean. JPEG marker and metadata bytes remain scanned; valid entropy-coded pixel payload is not treated as literal path text, and malformed JPEG falls back to full-byte scanning.
- `verify:v1` now preserves existing human report sections while refreshing machine facts; A remains 11/11 PASS and B is 10 PASS / one DEGRADED / 0 FAIL.
