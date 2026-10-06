# Download context controls · 2026-10-06

Diagnostic only. No collector was added and no sealed acceptance run was retried. Original fixture routes and response bytes were used. Capture launch/security settings were unchanged.

| Condition | Human result | Server/browser evidence |
|---|---|---|
| Ordinary Edge physical GitHub Code→Download ZIP | User: “可以下。完全成功” | Human report; actual filename not supplied. |
| Ordinary Edge physical original fixture CSV at :8382 | User: “成功” | One GET `/dl/csv`, HTTP200; `ORDINARY-EDGE-LOCAL-CSV.json`. No browser automation launched. |
| Isolated shared profile, before Computer Use claims tab, original fixture CSV at :10197 | User reports success, UUID filenames without suffix | **Two** GETs/200, two download events, suggestedFilename `demo-orders.csv`, failure null. Both navigation failures are `ERR_ABORTED`, expected when attachment navigation becomes a download. `SHARED-UNCLAIMED-CSV.json`. Multiple attempts violate the one-click diagnostic instruction, so this is not formal acceptance and the count is preserved. |
| Same isolated profile/options, Computer Use claimed/read exact tab, physical CSV at :8906 | User: “已阻止” | One GET/200 with CSV type, attachment filename and length263; `ERR_BLOCKED_BY_CLIENT`, downloads0. `SHARED-CLAIMED-CSV.json`. No collector running. |
| Fresh claimed tab at :11737, planned user stop before download | No click; condition unavailable | User saw the glowing pointer and unsupported AutomationControlled flag, but no testing/cancel bar. `SHARED-RELEASED-CSV.json` requests0/downloads0; stopped normally. Do not count as download failure. |
| Fresh claimed tab at :14912 with unsupported blink flag removed; user normally stops control before download | User confirms cancel→download success (UUID name) | One GET/200; one download, suggestedFilename `demo-orders.csv`, failure null; navigation `ERR_ABORTED`. `SHARED-RELEASED-CLEAN-FLAGS-CSV.json`. This changed the warning flag too, so it proves the combined normal handoff configuration succeeds, not release as the only internal cause. |

## Supported conclusions

- Physical downloads work in ordinary Edge, including the exact local fixture route.
- The isolated Edge profile and Playwright's existing launch options can also complete physical downloads before tab claim. The CSV suggestions and two null failure results are direct evidence.
- Claiming/observing the tab through Computer Use is associated with the reproduced block. This narrows the condition; it does not identify the extension/runtime's internal blocking mechanism. Existing static DNR review found only header modifications, not block rules.
- GUID-style filenames in the user's screenshot agree with Playwright's local installed implementation: `acceptDownloads:true` sets `Browser.setDownloadBehavior` to `allowAndName`, which names temporary artifacts by GUID. Suggested filename remains `demo-orders.csv`. The diagnostic did not inspect downloaded bytes and must not claim their content was verified. Original capture's download channel reads `download.path()` and separately records suggested filename/archives the payload.
- A new warning was identified in the user's :11737 screenshot: `--disable-blink-features=AutomationControlled`. Shared-profile capture now removes this flag and retains `chromiumSandbox:true`; TypeScript compilation passed. The user could now see/use the normal testing-banner Cancel, then download successfully. The previous formal run only proved absence of `--no-sandbox`, not absence of every unsupported flag.
- Successful diagnostics cannot fill old formal A7 or hard A6. A new complete formal A is still required.

## Next decision

Normal user handoff succeeded with the cleaned shared-profile flags. Proceed to a fresh complete capture, hand the single download step to the user after normal Cancel, and use actual collector records for acceptance. Do not alter DNR/browser policies/download permissions. Preserve every failure without retry in the same formal run.
