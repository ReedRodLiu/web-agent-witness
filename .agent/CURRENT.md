# Current

Protocol: Repo Relay v0.2
State: V1_RC_CLOSURE
Base commit: 680dab43bba902b85cfa04122d1a26af14929b40
Branch: master
Integrated HEAD: 680dab4 fix(t25): 产品侧临时副本显式所有权（方案 A）+ N4 修复（12 → 0）
Working tree: RC closure round changes are **uncommitted and unpushed** — `scripts/crash-drill-paths.js` (new), `scripts/crash-drill.js`, `tests/crash-drill-harness.test.ts` (new), `package.json` (`test:unit` list), `.agent/CURRENT.md`, `README.md`, `.scratch/v1-implementation/PROGRESS.md`, `.scratch/v1-implementation/RC-CLOSURE-2026-10-06.md` (new). Pre-existing untracked local diagnostics under `.scratch/` remain untouched. Ticket 20 acceptance evidence (`.scratch/t20-edge-shared/**`) is unchanged.
Environment: Windows / PowerShell 7.6.6 for interactive work; release gate executed outside the WorkBuddy file sandbox via `dangerouslyDisableSandbox` with `NODE_OPTIONS` cleared (`shim_injected=false`, `fs.rmSync_wrapped=false`).
Sync: OK — local HEAD equals `origin/master` (680dab4), ahead/behind 0/0 as of 2026-10-06.
Last updated: 2026-10-06

## Current

- **V1 implementation is 20/20 complete and formally accepted.** Formal Run A `run-2026-10-06T000407-fb24` passed §14 with 11/11 PASS / 0 DEGRADED; public-site Run B `run-2026-09-27T060534-89c3` has 10 PASS / 1 DEGRADED (§14-⑧, client-side-only flow has no forward request). Combined 0 FAIL + 1 DEGRADED meets the pass line. Acceptance facts remain in `.scratch/t20-edge-shared/`.
- **T24 / T25 are post-V1 acceptance hardening defects, not implementation tickets.** T24 = test TEMP fixture ownership (`85462a5`); T25 = `verifyEvidence` product-side temp-copy ownership (`680dab4`). Neither changes V1 feature scope; both independently reviewed as PASS WITH NON-BLOCKING NOTES (0 BLOCK). The formal ticket set stays **20/20** — do not renumber them as "22/22 implementation tickets".
- **crash-drill Part C harness defect is CLOSED and the product-defect claim is withdrawn.** Part C previously hardcoded `runDir=ROOT/boot-race`; because `capture-child` derives its profile dir from `path.basename(runDir)` and deletes it with `rmSync(recursive,force)` at startup, each round recursively deleted a whole Chromium profile — which trips the host bulk-delete gate and killed the child before any capture code ran (`rows:0, exitCode:1`). Fixed via `scripts/crash-drill-paths.js` (unique run name per round ⇒ fresh profile ⇒ `rmSync` hits a non-existent path). Native, non-sandboxed, foreground: **Part C 12/12 green on 3/3 rounds**, `profileEntriesBefore=0` every round, `profile/` net growth 0, and the legacy `boot-race` directory was never cleared by hand. A pristine-HEAD baseline also passes Part C, so the hang was **never a product defect**. Historical 2/18 records are retained but marked `misdiagnosed due to crash-drill state reuse`.
- **Native Windows release gate (non-sandboxed):** `npm ci` / `typecheck` / `build` all EXIT=0; `npm test` EXIT=1 with unit **485/487** (45 files) + headful **5/5**, total 339s. Both failures were diagnosed and baseline-controlled, not exempted as "historically flaky": (1) `verify-archive` P1#1 fails on `spawnSync … EBUSY`, reproduced 3/3 by a bare 3-line probe with no project code — host-level, and narrowed to `spawnSync(node.exe)` with **piped** stdio (`ignore`/`inherit` work); (2) `video-budget` standard-tier coverage 87.90–88.41% < 90%, failing 3/3 **even when run alone**, with pristine HEAD `680dab4` at 88.20–88.73% — pre-existing, so R1-4's "load-sensitive flake" wording is corrected to "consistently below threshold".
- **TEMP `ac-*` leak increment = 0** across the full gate (63879 → 63879) and across the A/B reverify (63886 → 63886). The 63,879 pre-existing historical directories were neither added to nor swept; cleanup is destructive and awaits user authorization.
- **Formal A/B reverified on current HEAD without touching history:** all six verifiers exit 0 for both runs; machine FAIL count 0; raw trees byte-identical (A: 52 files `54c38b71…`, B: 25 files `3561f23c…`); `analysis/` not rewritten; dangling evidence = 0; human sections preserved verbatim including A's `- [x] PASS` and B's `- [x] DEGRADED`.
- **Remaining items are all owned Known Limitations**, not ownerless defects: RC-KL-1 (P-1 20s cap fail-open, awaiting HITL on Option A vs B), RC-KL-2 (host-level `spawnSync` pipe EBUSY), RC-KL-3 (video-budget coverage, R1-4 family), plus the four ancillary checks kept as `unverified / nonblocking` V1.1 backlog.
- **No tag or release was created.** GitHub repository description is still the stale "仅完成仓库初始化与技能配置" and was deliberately left untouched pending main-session action.

## Resume

Authoritative record for this round: **`.scratch/v1-implementation/RC-CLOSURE-2026-10-06.md`** — it carries the measured numbers, the Part C re-classification argument with its pristine-HEAD baseline, the two gate failures with root-cause isolation, the A/B reverify table, the Known Limitation list with owners, and the five items awaiting the user's decision.

Raw gate evidence (outside the repo): `D:/wb-gate3/rc-gate-summary.txt`, `D:/wb-gate3/step-*.txt`, `D:/wb-gate3/partc/` (3 rounds + summary), `D:/wb-gate3/reverify/` (per-verifier logs + summary), `D:/wb-gate3/base-drill-run.log` (pristine-HEAD crash-drill baseline), `D:/wb-gate3/base-vb-*.txt` (pristine-HEAD video-budget baseline).

Reusable drivers: `.scratch/rc-gate.sh` (release gate), `.scratch/rc-partc.sh` (Part C multi-round), `.scratch/rc-reverify.sh` (A/B machine-side reverify).

Ticket 20 acceptance evidence remains valid and unchanged: `.scratch/t20-edge-shared/{ACCEPTANCE-RESULTS, COMPLETION-AUDIT, RUN-A-20261006-FACTS, RUN-B-FACTS}.md` plus each run's `verification/report.md`. Do not backfill `docs/v1-acceptance-record-sheet.md` — it was voided for not being filled during the operation window, and retroactive filling would disguise recall as a contemporaneous record.