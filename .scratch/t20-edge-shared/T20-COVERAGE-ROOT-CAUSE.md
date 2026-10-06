# Ticket 20 · Coverage false-negative root cause

Date: 2026-09-27
Branch: `codex/edge-shared-session`

## Finding

The genuine baseline false negative was Run B's DemoQA `Elements` link. The timeline action had `target.tag=a`, an absolute target href, no accessible name, and a child-first `action.target.path` string. The page discovery used the same URL but a root-first CSS path. The existing alignment did not equate those path forms and did not use href, so the click failed to promote the discovered item to interacted; `reportView.discoveredNotVisited` still included it.

Run A's earlier query-input/button entries looked like the same defect in the raw T5 sample. That diagnosis was too broad: the raw sample preserved duplicate discoveries for separate page identities, while the user-facing site-level `reportView` rollup promoted the grouped entry to interacted. The corrected reconcile probe avoids calling this a false negative when any matching duplicate is interacted. Do not use the raw sample alone as proof of a report-view failure.

## Change

`src/organize/coverage.ts` now adds a same-page, unique-href fallback after the existing page-local path/name alignments. It resolves both URLs against the page URL and requires exactly one same-page link candidate with the same canonical href. It does not guess if the href is duplicated or ambiguous. The interaction record identifies the fallback as `href-exact`.

Regression coverage in `tests/organize-m5-coverage.test.ts` proves both sides: a unique href with incompatible path dialects is matched, while duplicate same-href candidates stay unmatched.

## Evidence

- Before the fix, the focused positive regression failed with the discovery still `discovered-only`; after the fix it passed.
- `npm run build` passed.
- `node --test dist\\tests\\organize-m5-coverage.test.js dist\\tests\\organize-m5-coverage-merge.test.js` passed 29/29.
- The corrected baseline reconcile probe identifies the old formal Run B `Elements` click as the remaining real false negative and does not treat old Run A's duplicate query discovery rows as one.
- Post-fix Run A `run-2026-09-27T045149-5688`: the reconcile probe reports 0 timeline-interacted elements still classified as discovered-only.
- A fresh post-fix DemoQA Run B is still required. Its start command was rejected by the shell execution policy, so this fix has not yet been formally verified against a new public-site archive.

## Limits

This fix addresses an exact, unambiguous same-page link-identity gap. It does not claim to solve ambiguous duplicate hrefs, unnamed non-link controls with incompatible paths, or the separate intermittent PowerShell/executor latency.
