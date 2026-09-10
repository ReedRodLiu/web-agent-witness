# Vertical Slice 执行报告（工单 22 · 第二轮干净重跑）

> 状态：**主靶场 headful 端到端切片完成，A1–A12 全部 PASS**
> 执行方式：Playwright CDP 驱动 + `--demo-actions`（**Automated GUI rehearsal，非真人 HITL**）
> 日期：2026-09-10 ｜ 工作目录：`D:\development\网页采集\prototypes\22-vertical-slice`

---

## 0. 结论摘要（先看这里）

- 上一轮 harness 的 6 条确认缺陷（D1–D6）+ 本轮新发现 2 条（D7 内置页污染、D8 struct 明文泄漏）**已全部修复并实测验证**。
- 主靶场 **headful** 重跑一次，十步操作脚本 **9/9 步成功**（旧版在第 7 步被异常吞掉后 3 步）。
- `node scripts/assert-a1-a12.js`：**A1–A12 全部 PASS，硬断言 FAIL 数 = 0**。
- 视频在 headful 下**真实启用**（seg-00001.webm，662,493 字节，间隔 0ms，覆盖 98.1%）。
- 辅靶场（公开站 saucedemo）跑通 P1/P2/P4；辅靶场发现一条 Known Limitation（见 §7）。

---

## 1. 主 run 身份与路径

| 项 | 值 |
|---|---|
| **runId** | `run-2026-09-10T11-17-39-0aaa` |
| run 根 | `D:\development\网页采集\out\run-2026-09-10T11-17-39-0aaa` |
| `raw/` | `D:\development\网页采集\out\run-2026-09-10T11-17-39-0aaa\raw` |
| **`analysis/`** | `D:\development\网页采集\out\run-2026-09-10T11-17-39-0aaa\analysis` |
| **`bundle/analysis/`** | `D:\development\网页采集\out\run-2026-09-10T11-17-39-0aaa\bundle\analysis` |
| zip | `...\bundle\run-2026-09-10T11-17-39-0aaa-bundle.zip`（388,403 字节） |
| 断言报告（落盘） | `...\a1-a12-report.txt`、`...\a1-a12-report.json` |
| 采集时长 | 23.2 秒（采集）/ 0.1 秒（整理）/ 1.9 秒（证据包+打包）/ 总计 25.3 秒 |
| 时间线行数 | 84 行（`meta.session` … `meta.seal`） |
| A10 独立 run | `run-2026-09-10T11-18-09-08f7`（不污染主 run） |
| 辅靶场 run | `run-2026-09-10T11-26-45-c294`（saucedemo） |

---

## 2. A1–A12 逐条结果（数值）

来源：`node scripts/assert-a1-a12.js run-2026-09-10T11-17-39-0aaa`

| # | 断言 | 数值 | 结论 | 失败回指 |
|---|---|---|---|---|
| A1 | raw/ 零明文（密码/Authorization/Cookie/Token/JWT/Bearer） | 扫描 14 文本文件（跳 10 二进制）；独立原值命中 0；指纹 16 个、畸形 0；<br>password=0 / jwt=0 / jwt_signature=0 / session_cookie=0 / api_key=0；<br>指纹落盘：`jwt:sha256:86842aab`、`bearer:sha256:7f49b7b4`、`sha256:83085d38`、`<password>`×4 | **PASS** | 工单13 / ADR-0002 |
| A2 | analysis/ 与 bundle/analysis/ 零明文 | analysis 扫 7 文件命中 0；bundle/analysis 扫 26 文件命中 0 | **PASS** | 工单10/13 |
| A3 | 无 raw 环境 evidence 可达 | 10 项检查全 PASS；双写引用 42 条**悬空 0**；锚点缺失 0；复核清单未覆盖 0；raw 实指路径 0；凭证形态命中 0；seqIndex 不一致 0 | **PASS** | 工单14 / ADR-0003 |
| A4 | 首行 meta.session / seq 单调 / ref 可达 | 84 行、坏 JSON 0；首行 `meta.session`、末行 `meta.seal`；seq 单调、断点 0；信封缺字段 0；ref 检查 19 条、悬空 0 | **PASS** | 工单04 / F2/F3/F7 |
| A5 | 视频连续性 | 1 段；相邻间隔 max 0ms；会话 21,747ms / 视频 21,325ms；**覆盖 98.1%**；文件存在、662,493 字节、时长 21,325ms | **PASS** | 工单03/12 T4 |
| A6 | download.* 回指 | 2 行（started→finished）；`sourceType=token-url`；`triggerSeq=53`→`click`；`requestSeq=54`→`net.request`；终态 `finished`；文件 136 字节 | **PASS** | 工单15 |
| A7 | 查询后独立结果态（resultUnobserved 不出现） | submit 步 1 个；`resultUnobserved=0`；`coverage.gaps.resultUnobserved=0`；`after-response` 快照 1 张；`resultEvidence` 命中 1 步（`via=result-anchor, bySubmitSeq=21`） | **PASS** | 工单19 + 工单23 |
| A8 | seal 自洽 + organize + 出包 | seal seq=84、reason=`float-stop`、count=83=84-1；**seal 是末行**；organize=ok；export=ok；zip 存在；bundle index 存在 | **PASS** | 工单21 / F2 |
| A9 | 结束→出包无手工干预 | captureReady=true、sealed、organize=ok、export=ok、degraded=false（单次 `run-session.js` 调用完成） | **PASS**（Automated GUI rehearsal） | 工单21 |
| A10 | kill -9 后 Session 可读（独立 run） | 独立 run `08f7`；强杀时 13 行；organize exit=0；analysis index 生成；`degraded=true`、`sealRepaired=true`、`sealReason=seal-repaired-crash`、`captureStatus=crash-recovered` | **PASS** | 工单21 |
| A11 | 普通业务字段仍在（反证无过度拦截） | 订单号 39 / 客户名 18 / 金额 14 / 业务备注 3 命中 | **PASS** | 工单13 |
| A12 | 体积与耗时（记录） | 见 §2.1；整理耗时 17ms、出包 1,803ms；内容指纹 `07b8ad113371c2b6` | **记录=N/A** | 工单18 |

### 2.1 A12 体积明细（字节）

| 通道 | 体积 | 文件数 |
|---|---|---|
| timeline.ndjson | 31,446 | 1 |
| blobs/shot | 618,201 | 9 |
| blobs/struct | 37,788 | 9 |
| blobs/video | 662,493 | 1 |
| blobs/body | 0 | 0 |
| raw/logs | 2,890 | 1 |
| **raw 合计** | **1,362,571** | **24** |
| analysis | 17,883 | 7 |
| bundle | 1,038,279 | 36 |
| zip | 388,403 | — |

> 通道体积占比：视频 48.6%、截图 45.4%、struct 2.8%、timeline 2.3%、其余 <1%。与 18 定案「体积预算本质 = 视频预算」一致。

---

## 3. D1–D6（+D7/D8）修复前后证据

| 缺陷 | 修复前现象（run `7e61`/`4b83`） | 修复动作 | 修复后实测数值（run `0aaa`） |
|---|---|---|---|
| **D1** envelope 先写盘后改字段 | `7e61`：6 条 `net.response` **全部无 `timing`**（0/6） | `envelope()` 只提交完整行；所有字段在调用前拼好（net.response / download.record 改造） | `0aaa`：7 条 `net.response` **7/7 带 timing**，如 `{start:1789039062360,requestStart:...361,responseStart:...362,responseEnd:...363}` |
| **D2** status 全 null | `7e61`：6 条 `net.response` **status 全 null**（0/6 非空） | 挂 `page.on('response')` 按 request 记 Response；落行时回取 `status()`/`headers()`；fallback `await req.response()` | `0aaa`：**7/7 status=200**（真实数字）；另实测 `resp.timing()` 返回 null，改用 `req.timing()`（探针见 §6） |
| **D3** seal 后仍写行 | `7e61`：`seq58 meta.seal` 之后仍有 `seq59 download.record(interrupted)` | ① `finalize` 先关 context 并 `await` 在途下载结算，再写 seal；② `envelope` 置 `sealed` 后丢弃；③ `handleRecord` 加 `finalizing` 守卫 | `0aaa`：`meta.seal` 为**第 84 行（末行）**，其后 **0 行**；`sealCount=83` 与行数自洽 |
| **D4** headless 视频降级 | `7e61`：headless，manifest `video: degraded`，无 `blobs/video/` | 正式 run 不传 `--headless`；`channel:'msedge'` + `--start-maximized` | `0aaa`：headful，`video: enabled`，`seg-00001.webm` 662,493 字节，覆盖 98.1% |
| **D5** 十步脚本中途抛异常 | `7e61`：导出后异常进 catch，**第 7–8 步未执行**；无 `manual-save`、无 `action.note` | 每步独立 try/catch（`step()` 包裹，单步失败继续）；导出先挂 `waitForEvent('download')` 再点击并 await | `0aaa`：**9/9 步 ok**；`snap.mark why=manual-save`（seq72）、`action.note`（seq79：`这是一条 DEMO 业务备注：核对订单 DEMO...01`）；`snap.mark why=expand-open`（seq66） |
| **D6** 断言脚本缺失 | `scripts/assert-a1-a12.js` 不存在（package.json 已引用） | 新建脚本，A1/A2 复用 13 `assertNoPlaintextSecrets`、A3 复用 14 `assertEvidenceReachable`，其余自实现；A10 独立强杀 run | **A1–A12 全 PASS，FAIL=0** |
| **D7**（新发现）内置页污染 | `4b83`：Edge 下载后新开 `edge://downloads-hub/` 被接线，**多出 47 行**内部 CSS/JS 请求 | `wirePage` 对 `edge/chrome/devtools/extension` 内置页不接线；启动加 `--disable-features=msDownloadsHub,DownloadBubble` | `0aaa`：**内置页请求 0 条**（无 `edge://` 行） |
| **D8**（新发现）struct 明文泄漏 | `ea4d`：`blobs/struct/snap-00014.json` 内 `input#password.value` = 密码**明文**（13 三拦截点不覆盖 struct 介质） | 新增 `sanitizeStructValues()`，struct 写盘前对 value 走 13 规则（密码控件→`<password>`占位符，高置信形态→指纹） | `0aaa`：struct 密码字段不再含明文；raw 独立原值扫描 **password 命中 0**；`<password>`×4 |

---

## 4. 采集链路实际接入通道清单

来源：`0aaa/manifest.json → capture.channels`

| 通道 | 状态 | 实测数值 |
|---|---|---|
| 01 action（动作） | ✅ | click 14 / input 5 / change 1 / focus 5 / submit 1 / route 2 / nav 5 / action.note 1 |
| 02 network | ✅ | request 8 / response 7 / body 1 / whitelisted 2；status 全 200 |
| 03 video | ✅ **启用** | 1 段 662,493 字节，覆盖 98.1% |
| 06 snapshot（四触发 + snap.mark） | ✅ | snap.mark 9 张（nav 2、route 1、after-response 1、dialog-open 1、dialog-close 1、expand-open 1、manual-save 1、after-action 1） |
| 07 struct（struct-v0.1） | ✅ | 9 个 struct 文件，ref 可达 0 悬空 |
| 13 capture-time 抑制 | ✅ | 4 类指纹 + 1 占位符；raw 原值命中 0 |
| 15 download | ✅ | 2 行 download.record（started/finished），triggerSeq/requestSeq 可回指 |
| 16 console/storage | ✅ | console.entry 8；storage.snapshot 8；storage.cookies 1（含 HttpOnly，cookie 值指纹化） |
| 19 结果态保护 | ✅ | trigger=BC / dedup=D1 / guards=on；after-response 快照 1 |
| 23 M3 反证联动 | ✅（本轮接线） | flows 步级 `resultEvidence` 命中，resultUnobserved 1→0 |
| meta.* | ✅ | meta.session 首行 / meta.stop / meta.seal（末行） |

**video 是否启用**：是（headful 下 screencast 1280×720 q80 启动成功）。

---

## 5. 哪些是 Automated GUI rehearsal（诚实标注）

- 主 run 与辅 run 的十步/五步操作脚本，**全部由 Playwright CDP 驱动（`--demo-actions` / `--demo-public`）自动执行**，即 **Automated GUI rehearsal**。
- **不是**「Human usability PASS」，**不得**当作真人 HITL 结论。
- 真人一次操作的 HITL 留待用户本人执行；本报告不代用户宣告通过。
- 未使用 Cua（`mcp__computer-use__*`）；本轮 GUI 机械操作执行器 = Playwright CDP。

---

## 6. 关键探针与踩坑实证（供 V1 实现参考）

1. **`resp.timing()` 在 Playwright 1.63 返回 `null`**，`req.timing()` 才返回完整刻度（`startTime/requestStart/responseStart/responseEnd`）。原因：`requestfinished` 阶段 Response 已 detach。→ `net.response.timing` 应取 `req.timing()`，`status` 取 `page.on('response')` 记录的 Response。
2. **headful 下导出后 Edge 会新开 `edge://downloads-hub/` 标签**；若 `context.on('page')` 无过滤会把该内置页 40+ 内部资源写进时间线。V1 需显式排除浏览器内置 scheme（`edge/chrome/devtools/extension/view-source`）。
3. **复用 Edge profile 会残留 downloads-hub 状态**，实测导致 headful run 在导出后 context 被外部关闭（`run 4b83`）。→ 正式 run 用**全新 profile**。
4. **07 struct 序列化 input.value**：13 的三拦截点（request headers/url/postData、response 头、body 落盘前）**不覆盖 struct 介质**，密码明文会进 raw。V1 需把 struct 纳入 capture-time 抑制点（本 harness 已在写盘前补 `sanitizeStructValues`）。
5. **`req.response()` 在 `requestfinished` 里可能为 null**（02 已记）；应配合 `page.on('response')` 缓存。

---

## 7. 辅靶场（公开站）结果

| 项 | 值 |
|---|---|
| 站点 | saucedemo（`https://www.saucedemo.com/`，表格 + 排序下拉 + 汉堡菜单 + 多页面） |
| runId | `run-2026-09-10T11-26-45-c294` |
| 驱动 | Playwright CDP，`--demo-public`（Automated GUI rehearsal） |
| 步骤 | 5/5 成功（打开登录页 → 登录 → 排序下拉改值 → 汉堡菜单展开 → 商品详情页往返） |
| 时间线 | 97 行；action 种类 nav/route/focus/input/change/click/submit；net.response 25 条，status 全 200；snap.mark 4 张（含 3 张 struct） |

**P1（一次操作多路采集）**：PASS — 有 action + net + snap(含 struct) 四类信号。
**P4（高危秘密零明文）**：PASS — `secret_sauce` 在 raw/analysis/bundle 命中 **0**；密码落 `<password>`（3 处）。
**P2（外发包能否讲明白平台）**：**仅机器侧确认** analysis/ 七清单 + evidence 可达（verify-lite pass）；**盲读判分未执行**（需独立读档方，属人/独立子代理环节，本轮未做）。

辅靶场诚实的 Known Limitation：
- 辅 run `flows.resultUnobserved=1`：saucedemo 登录是 **document 型表单 POST**，不在 19 的 `RESP_WHITELIST`（xhr/fetch）内，故无 `after-response` 结果态快照；09 M3 冻结判据据此报缺口。属「白名单未覆盖 document 提交」的已知语义边界，**不影响主靶场 A7**（主靶场用 fetch，A7 PASS）。建议登记为 V2 候选（见 §8）。

---

## 8. 未验证项 / Known Limitations / V2 Candidates（诚实清单）

### 8.1 本次未验证

| 项 | 原因 |
|---|---|
| 盲读八问（plan §5）与判分 | 需独立读档子代理 + 真人对照真值；本轮范围是机器断言 A1–A12，未执行盲读 |
| 真人 HITL 一次操作 | 本 run 为 Automated GUI rehearsal；真人操作留用户 |
| WS / SSE 帧级记录 | 靶场有 SSE（`eventsource` 请求 2 次、net.response status 200），但 **`net.sse.msg` 帧级行未实现**（02 KEEP 项）→ 本次未验证 |
| 跨域 iframe（frames/frameRef） | 靶场含跨域 iframe 子站，但本次 demo 脚本未访问「关于」页，未产生 iframe 快照 → 本次未验证 |
| canvas 降级标注 | 靶场首页有 canvas，快照含 canvas，但未单列验证降级标注字段 → 本次未验证 |
| 多标签归属（17） | demo 未开第二业务标签 → 本次未验证 |
| 多 run 补漏 / 五类转移（11） | 未跑第二轮补漏 → 本次未验证 |
| `manifest.params` / `degrade[]` | 本 harness 未落这两项（20/18 定案为 V1 实现期落地）→ 本次未验证 |

### 8.2 Known Limitations（本次暴露，非 Ticket 22 blocker）

1. **裸 kind 未前缀化**：本切片沿用 19/21/14/09 互通用的裸 kind（`click`/`nav`…），schema 附录 D2 的 `action.*` 前缀化留 V1 统一（复用 09/14 消费逻辑不便改）。
2. **struct 需在 harness 侧补抑制**：13 引擎本身不覆盖 struct 介质，本 harness 用 `sanitizeStructValues` 兜住；V1 应把 struct 纳入 capture-time 官方拦截点（回指 13 §CHANGELOG 拦截点定义 + ADR-0002 适用边界）。
3. **浏览器内置页需过滤**：V1 页面接线必须排除非 http(s)/file 的浏览器 UI scheme。
4. **document 型表单提交无 after-response**：19 白名单为 xhr/fetch，document 提交不触发结果态保护，M3 可能报 resultUnobserved。

### 8.3 Ticket 22 blocker

- **无**。主靶场 A1–A12 全部 PASS，未发现阻断放行的 harness 缺陷之外的链路问题。

### 8.4 V2 Candidates

- 把 `document`（或表单 POST 导航）纳入 19 结果态保护考察范围，或在 09 M3 侧对「提交后发生跨文档导航」显式标注为结果态已观察（辅靶场登录场景）。
- `net.sse.msg` 帧级记录（02 KEEP 项）在 SSE 靶场上补验证。
- 跨域 iframe / canvas / 多标签 / 多 run 补漏四项顺带复核项，建议在 V1 回归基线里各补一次专用 run。

---

## 9. 交付物落点

| 交付物 | 路径 |
|---|---|
| 修复后 harness 源码 | `prototypes/22-vertical-slice/src/capture-child.js`（D1/D2/D3/D5/D7/D8 修复）<br>`prototypes/22-vertical-slice/src/organize-cli.js`（23 M3 接线）<br>`prototypes/22-vertical-slice/src/run-session.js`（`--demo-public` 透传） |
| A1–A12 断言脚本 | `prototypes/22-vertical-slice/scripts/assert-a1-a12.js` |
| 断言输出报告 | `out/run-2026-09-10T11-17-39-0aaa/a1-a12-report.txt` / `.json` |
| 本报告 | `prototypes/22-vertical-slice/RUN-REPORT.md` |
| 主 run 档案 | `out/run-2026-09-10T11-17-39-0aaa/`（raw + analysis + bundle） |
| A10 独立 run | `out/run-2026-09-10T11-18-09-08f7/` |
| 辅靶场 run | `out/run-2026-09-10T11-26-45-c294/` |

> 纪律声明：未新增 V1 Ticket / ADR / prototype；未改动 `.scratch/v1-roadmap/prototypes/01..21` 任何原型文件（仅只读 require 复用）；未写 ADR。
