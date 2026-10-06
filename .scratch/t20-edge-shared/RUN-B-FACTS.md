# Ticket 20 · Fresh DemoQA Run B facts

Run: `run-2026-09-27T060534-89c3`
Start: 2026-09-27 14:05:35 Asia/Shanghai
Stop: 2026-09-27 14:09:25 Asia/Shanghai
Start URL: `https://demoqa.com/`
Browser: Microsoft Edge, isolated shared profile; Computer Use controlled the same collector-opened tab.
Seal: 62 timeline rows, `float-stop`.

## B1–B6 observed facts

| Step | Observed action/result | Timeline evidence |
|---|---|---|
| B0 | Collector opened DemoQA and took the first navigation snapshot. | manifest target URL is `/`; initial document GET returned 200; first `snap.mark` seq 10. |
| B1 | Clicked `Elements`, then `Web Tables`; table showed Cierra Vega, Alden Cantrell, and Kierra Gentry before filtering. | clicks seq 15 and 27; paths `/elements` then `/webtables`. |
| B4 | Typed `Cierra` in the table's search box; only Cierra Vega remained (39, `cierra@example.com`, salary 10000, Insurance). This is DemoQA's public sample record. | `action.input` seq 35, value `Cierra`; resulting state is in snapshot seq 36. |
| B2 | Expanded `Alerts, Frame & Windows`, navigated to `Modal Dialogs`, opened `Small modal`, waited 2 seconds, then clicked `Close`. | category click seq 40; navigation click seq 41; open seq 48; close seq 52; open/closed states sampled at snapshot seqs 49 and 53. |
| B5 | Clicked collector `手动保存` once while on `/modal-dialogs`; control visibly reported `已保存`. | `snap.mark why=manual-save` seq 57. |
| B6 | Clicked collector `结束采集`; it sealed normally. | final row seq 62: `meta.seal`, reason `float-stop`. |

## T2 struct-first notes (recorded before opening the three sampled image files)

The reviewer also operated this run and saw the live pages, so the read is not independent. Following runbook §5.4 for a self-review, these answers are based on the three sampled structs and are recorded before opening those archived screenshots.

| Seq / path / state | Struct-only answer |
|---|---|
| 10 `/` | DemoQA landing page. Header contains the brand link. The main area has six category cards: Elements, Forms, Alerts, Frame & Windows, Widgets, Interactions, and Book Store Application; a copyright footer follows. The card SVGs have no readable text, but each card has a text heading. |
| 49 `/modal-dialogs`, dialog open | Left category navigation remains; main area is headed `Modal Dialogs`, says `Click on button to see modal`, and offers `Small modal` and `Large modal`. An open dialog titled `Small Modal` contains a short explanatory sentence and two Close controls. `dialogOpen=1`. |
| 57 `/modal-dialogs`, dialog closed | Same Modal Dialogs page and two modal-launch buttons, without the small dialog. `dialogOpen=0`. |

## Machine and manual checks

- `verify:v1`: archive PASS; sensitive PASS; evidence PASS; machine FAIL count 0.
- T1 sample: 3 images (start seq 10, important seq 49, last seq 57). Visual review found the landing-page card headings, expanded left navigation, modal copy/controls, and closed-modal page consistent with their captured page structs. The decorative blue banner/ad-placeholder area and collector overlay are visual/browser chrome without corresponding page text; they do not hide a page-content discrepancy. T1 PASS.
- T2: 3 sampled structs were written up above before opening the archived image files. Each sampled page/state matched with no material discrepancy. This was a self-review by the operator (not independent), but follows the runbook's self-review ordering. T2 PASS with that limitation recorded.
- T3: 0 forward candidate chains. The timeline has only the initial document GET/200 in this run's network rows; table filtering and modal operations are client-side and produced no action-linked network request. Do not fabricate a chain. §14-⑧ is DEGRADED for this run; Run A has its own action/request/result candidates.
- T4: 4 video segments; max adjacent gap 2ms; coverage 100% numerically. Playback/frame content remains unreviewed under the existing review boundary.
- T5: 47 `discovered-only` candidates. The corrected reconcile probe reports 0 timeline-interacted elements still classified as discovered-only. `Large modal`, the Add control, and other untouched options are genuine gaps; the small modal open/close actions are correctly excluded from the gap list. At least three clear untouched controls are present. T5 PASS.
- Initial export scan (superseded by final cleanup addendum): path-shaped byte sequences remained in compressed image payloads; see the final zero-hit result below.
- No file download or business form submission occurred.
- T4 numeric continuity passes. All 8 PNG + 2 full-page JPG screenshots were reviewed; all show public DemoQA examples, and the manual redaction checklist is filled. The user later confirmed all four videos were locally reviewed without sensitive content or operation mismatch. Final report marks §14⑨ and §14⑩ PASS; §14⑧ is the sole DEGRADED item. Re-export/verify passed archive/sensitive/evidence; all 25 raw files remain hash-identical.

## Final review and remaining work

Historical review snapshot before the user completed video review and the final export cleanup: B had three DEGRADED criteria (§14-⑧, ⑨ and ⑩). The final report below supersedes that snapshot; B now has only §14-⑧ DEGRADED. The combined T3 evidence remains in Run A because this public workflow emitted no action-linked business request. Preserve this sealed run unchanged.

## 2026-10-06 video review addendum

The user confirmed all four video segments were locally played and reviewed; no sensitive information was visible and the video content matched the recorded DemoQA operations. After final export cleanup, `verification/report.md` marks §14-⑨ and §14-⑩ PASS; §14-⑧ remains the sole DEGRADED finding (no forward business-request chain). `analysis/redaction/review-checklist.md` records the human video review.

## Final export cleanup addendum (2026-10-06)

- Final re-export and post-verify scan: host-path 0 / raw-path 0. PNG IDAT was recompressed only when needed with exact decompressed scanline preservation; JPEG entropy-coded pixel bytes are excluded from literal-path matching only after valid marker parsing. All marker/metadata stays scanned and malformed JPEG falls back to full-byte scanning.
- Fresh `verify:v1`: archive PASS, sensitive PASS, evidence PASS, machine FAIL count 0. Human §14 report is preserved and records 10 PASS, one DEGRADED (§14-⑧), 0 FAIL. Sealed raw remains intact; bundle/zip remain local and unpublished.
