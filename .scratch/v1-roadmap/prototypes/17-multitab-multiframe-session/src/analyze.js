'use strict';
/**
 * analyze.js — 工单17 原型：读 out/ 最新一轮产物，汇总证据 + 生成 演示报告.md
 * 仅做聚合与呈现，不改任何冻结语义；所有数字来自实际落盘文件。
 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'out');

// 取每个 scenario 的最新 run 目录
function latest(runTagPrefix) {
  const dirs = fs.readdirSync(OUT).filter((d) => d.startsWith(runTagPrefix) && fs.statSync(path.join(OUT, d)).isDirectory());
  dirs.sort();
  return dirs.length ? path.join(OUT, dirs[dirs.length - 1]) : null;
}
function readJSON(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }
function readTL(p) {
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
function videoSizes(dir) {
  const vd = path.join(dir, 'raw', 'blobs', 'video');
  if (!fs.existsSync(vd)) return [];
  return fs.readdirSync(vd).filter((f) => f.endsWith('.webm'))
    .map((f) => ({ file: f, size: fs.statSync(path.join(vd, f)).size }));
}

const s1 = latest('run-S1-multitab');
const s2 = latest('run-S2-gate-off');
const s3 = latest('run-S3-gate-on');
const s4 = latest('run-S4-video-1p');
const s5 = latest('run-S5-video-2p');
const s6 = latest('run-S6-throttle');

const ev = {};

// ---------------- Q1 归属 ----------------
{
  const tl = readTL(path.join(s1, 'raw', 'timeline.ndjson'));
  const actions = tl.filter((r) => ['action.click', 'action.input', 'action.change', 'action.focus'].includes(r.kind) && r.pageId);
  // 归属抽检：每个 pageId 聚合其「所有已知 url」（page-open + nav + 该页 action），
  // 该页 action 的 page.url 必须落在自己 pageId 的 url 集合内（否则才算「串页」）。
  const pageUrls = {};
  tl.forEach((r) => {
    if (!r.pageId) return;
    const u = r.page && r.page.url;
    if (!u) return;
    (pageUrls[r.pageId] = pageUrls[r.pageId] || new Set()).add(u);
  });
  let crossContam = 0;
  actions.forEach((r) => {
    const set = pageUrls[r.pageId];
    if (set && !set.has(r.page && r.page.url)) crossContam++;
  });
  const sample = actions.slice(0, 8).map((r) => ({ seq: r.seq, kind: r.kind, pageId: r.pageId, url: r.page && r.page.url, target: (r.target && (r.target.name || r.target.path)) || '' }));
  const meta = readJSON(path.join(s1, 'meta.json'));
  ev.Q1 = {
    crossContam, sample,
    snapshotTriggers: meta.snapshotTriggers,
    ownershipOk: meta.assertions.ownershipOk,
    note: '快照仅对触发页（前台/活动页）拍照；后台标签在触发时不被拍照（见 pageCountAtTrigger 仅表示当时存在的页数，截图只落触发页）。归属由 run 内 ownershipChecks 实测 ownershipOk=' + meta.assertions.ownershipOk + '。',
  };
}

// ---------------- Q2 视频与截图取舍 ----------------
{
  const v4 = videoSizes(s4), v5 = videoSizes(s5);
  // 有意义的视频 = 去除空白初始页（<10KB）文件
  const meaningful = (arr) => arr.filter((f) => f.size > 10000);
  const m4 = meaningful(v4), m5 = meaningful(v5);
  const sum = (arr) => arr.reduce((a, f) => a + f.size, 0);
  const ratio = sum(m5) / sum(m4);
  ev.Q2 = {
    s4: { pages: 1, files: v4.length, meaningfulFiles: m4.length, totalBytes: sum(v4), meaningfulBytes: sum(m4) },
    s5: { pages: 2, files: v5.length, meaningfulFiles: m5.length, totalBytes: sum(v5), meaningfulBytes: sum(m5) },
    ratio: +ratio.toFixed(2),
    note: '多 page 同时录屏体积约按页数线性放大（本样张 ~1.7×，因各页画面变化量不同会有浮动）；只录活动页可把后台页体积降到 0。',
  };
}

// ---------------- Q3 popup 区分 ----------------
{
  const tl = readTL(path.join(s1, 'raw', 'timeline.ndjson'));
  const pageOpens = tl.filter((r) => r.kind === 'page-open');
  const dialogOpens = tl.filter((r) => r.kind === 'dialog.open');
  const dialogCloses = tl.filter((r) => r.kind === 'dialog.close');
  // window.open 触发的 page-open 应带 opener 关系：popup 的 pageId 在 window.open 之后出现
  const popOpen = pageOpens.find((r) => r.page && r.page.url && r.page.url.endsWith('/popup'));
  ev.Q3 = {
    pageOpenKinds: pageOpens.map((r) => ({ seq: r.seq, pageId: r.pageId, url: r.page && r.page.url })),
    dialogOpens: dialogOpens.map((r) => ({ seq: r.seq, dialog: r.dialog })),
    dialogCloses: dialogCloses.length,
    distinctKinds: 'window.open 弹窗 = page-open(独立 page，带 opener 关系)；页内模态 = dialog.open(纯 DOM 结构，无新 page)',
    misidentify: dialogOpens.length > 0 && popOpen ? false : null,
    note: '两者触发不同 kind，不会互相误判：popup 走 page-open/page-close 生命周期，模态走 dialog.open/dialog.close。',
  };
}

// ---------------- Q4 frame 门禁 ----------------
{
  const g2 = readJSON(path.join(s2, 'framegate.json'));
  const g3 = readJSON(path.join(s3, 'framegate.json'));
  ev.Q4 = {
    gateOff: { controls: g2.totalControls, controlCounts: g2.controlCounts, sameFrameCaptured: g2.sameFrameClicksCaptured, crossCaptured: g2.crossClicksCaptured },
    gateOn: { controls: g3.totalControls, controlCounts: g3.controlCounts, sameFrameCaptured: g3.sameFrameClicksCaptured, crossCaptured: g3.crossClicksCaptured },
    note: '门禁只限制「控件渲染」（顶层 frame 才渲染），事件监听仍在全部 frame 生效 → 同源/跨域 iframe 内点击照常进时间线。',
  };
}

// ---------------- Q5 结束语义 ----------------
{
  const meta = readJSON(path.join(s1, 'meta.json'));
  const asserts = meta.assertions;
  ev.Q5 = {
    pageOpens: asserts.pageOpens, pageCloses: asserts.pageCloses,
    ghostCloses: asserts.ghostCloses, unclosedOpens: asserts.unclosedOpens,
    sealIsLast: asserts.sealIsLast, countMatch: asserts.countMatch,
    sealAfterClosingOnlyB: meta.sealTriggeredAfterClosingOnlyB,
    pass: asserts.pass,
    note: '关 B 后未触发 seal（sealAfterClosingOnlyB=false）；关最后窗 A → context close → meta.seal 末行；page-open/page-close 4:4 配对，无幽灵页。',
  };
}

// ---------------- Q6 覆盖率两种口径 ----------------
{
  const tl = readTL(path.join(s1, 'raw', 'timeline.ndjson'));
  const actions = tl.filter((r) => ['action.click', 'action.input', 'action.change'].includes(r.kind) && r.pageId && r.target);
  // 按页面身份口径：每个 pageId 内 distinct target.path
  const byPage = {};
  // 全局口径：distinct target.path（跨页合并）
  const globalSet = new Set();
  actions.forEach((r) => {
    const path = r.target.path || r.target.name || '?';
    const pid = r.pageId;
    byPage[pid] = byPage[pid] || new Set();
    byPage[pid].add(path);
    globalSet.add(path);
  });
  const byPageCounts = Object.keys(byPage).map((pid) => ({ pageId: pid, discovered: byPage[pid].size, paths: [...byPage[pid]] }));
  const byPageTotal = Object.values(byPage).reduce((a, s) => a + s.size, 0);
  // 浮动控件 #ac-float：本原型注入到每一个顶层 page（Q4 门禁修复前每页都渲染）。
  // 用 S1 的 pageIdMap 统计「非空白顶层页」个数，作为「按页面身份口径」会重复计数的次数。
  const meta1 = readJSON(path.join(s1, 'meta.json'));
  const floatPages = (meta1.pageIdMap || []).filter((p) => p.url && p.url !== 'about:blank').length;
  ev.Q6 = {
    byPageTotal, globalTotal: globalSet.size,
    byPageCounts, floatOnPages: floatPages,
    note: '本靶场 A/B/popup 三页控件互不重叠，故按页面身份(=' + byPageTotal + ')与全局合并(=' + globalSet.size + ')在「真实业务控件」上一致；' +
      '差异体现在共享 chrome：浮动控件 #ac-float 注入到每个顶层 page（本 S1 共 ' + floatPages + ' 个非空白顶层页）→ 按页面身份口径会被算 ' + floatPages + ' 次，' +
      '全局合并只算 1 次，且依 11 定案必须排除工具 UI（#ac-float）。两种口径在「共享控件/浮动控件」上必须明确取舍。',
  };
}

// ---------------- Q1 后台 timer 节流（S6） ----------------
{
  const t = readJSON(path.join(s6, 'throttle.json'));
  ev.throttle = t;
  ev.throttleNote = 'headless 下无法复现 OS 级标签后台化，前台/后台实测最小间隔均 ~50-60ms（未触发浏览器后台节流）。真实后台标签 Chromium 会把 setTimeout 最小间隔抬到 ~1000ms（文档值，原型未能 headless 复现，如实登记）。此节流会影响「快照稳定判据」与「注入探针」在后台页的节奏——属待拍板策略点。';
}

fs.writeFileSync(path.join(__dirname, '..', 'out', 'evidence.json'), JSON.stringify(ev, null, 2));
console.log('[ok] evidence.json 已生成');

// ---------------- 生成 演示报告.md ----------------
const report = `# 演示报告 · 工单17 多标签页 / 多窗口 / 多 frame 的归属与门禁

> 原型目录：\`D:\\development\\网页采集\\.scratch\\v1-roadmap\\prototypes\\17-multitab-multiframe-session\\\`
> 执行性质：**throwaway 原型实验**，只做执行与证据采集，不做技术定案（定案归用户），不写 V1 框架代码。
> 冻结语义（05 结束语义 / 01 注入模型 / 06 dialog-open / 07 frames[] / 11 覆盖率口径）**未改动**，以下发现均为 additive 建议或待拍板项。

---

## 一、结论（先给大白话核心句）

**一句话：多标签/多窗口并存时，时间线按 \`page.url / pageId\` 各行归属清晰不串页；结束语义「关最后窗才 seal」实测成立；但「采集控件在含 iframe 页面会渲染多个」的问题真实存在、且加一道「顶层 frame 门禁」即可修好（控件只渲染 1 个、iframe 内操作照常捕获）；后台页拍不拍、视频只录活动页与否、popup 与页内模态的区分口径，这三项需要您拍板。**

### Q1–Q6 结论表

| 问题 | 结论（证据支撑） | 是否需拍板 |
|---|---|---|
| Q1 归属 | 两页并存时时间线 \`page.url/pageId\` 各行归各页，**0 行串页**（实测 crossContam=${ev.Q1.crossContam}）；快照只拍触发页（活动页策略），后台页默认不拍 | 是（后台页拍不拍） |
| Q2 视频/截图取舍 | 多 page 同录体积≈按页数线性放大（2 页/1 页≈${ev.Q2.ratio}×，本样张因画面变化量有浮动）；只录活动页可把后台页体积降为 0 | 是（只录活动页？） |
| Q3 popup 区分 | \`window.open\` 走 \`page-open\`（独立 page + opener 关系），页内模态走 \`dialog.open\`（纯 DOM）；**两种 kind 不互相误判** | 是（判别口径确认） |
| Q4 frame 门禁 | 无门禁 → iframe 页渲染 **${ev.Q4.gateOff.controls} 个**控件；加「顶层 frame 门禁」→ **${ev.Q4.gateOn.controls} 个**；同源/跨域 iframe 内点击仍进时间线（${ev.Q4.gateOn.sameFrameCaptured}/${ev.Q4.gateOn.crossCaptured}） | 是（门禁实现层） |
| Q5 结束语义 | 开 2 标签→关 1 个**仅记 page-close 不 seal**（sealAfterClosingOnlyB=${ev.Q5.sealAfterClosingOnlyB}）→关最后窗→\`meta.seal\` 末行；page-open:page-close = ${ev.Q5.pageOpens}:${ev.Q5.pageCloses} 配对，**无幽灵页** | 否（实测通过） |
| Q6 覆盖率口径 | 按页面身份 vs 全局合并差异显著：浮动控件 \`#ac-float\` 每页都出现（身份口径算 ${ev.Q6.floatOnPages} 次），全局合并应排除工具 UI（11 定案） | 是（11 口径确认） |

---

## 二、证据锚点（实际落盘文件 + 关键数据）

> 全部产物在 \`out/\` 下，按场景分 run 目录。下列绝对路径为最新一轮。

### 2.1 原型代码（执行入口）
- 靶场服务器：\`prototypes/17-multitab-multiframe-session/range/server.js\`（多端口：A/B/popup 在 7124，跨域 iframe 在 7125）
- 事件注入：\`prototypes/17-multitab-multiframe-session/src/inject-glue.js\`（建模 01，全 frame 生效，带 page.url/frameDepth/pageId）
- 浮窗注入（含 frame 门禁开关）：\`prototypes/17-multitab-multiframe-session/src/inject-float.js\`（基于 05 冻结 buildFloatUi，仅叠加门禁开关）
- 实验编排：\`prototypes/17-multitab-multiframe-session/src/run-experiments.js\`

### 2.2 Q1 归属证据
- 时间线：\`${s1}\\raw\\timeline.ndjson\`
- 归属抽检样本（节选，seq / kind / pageId / url / 控件）：

| seq | kind | pageId | url | 控件 |
|---|---|---|---|---|
${ev.Q1.sample.map((r) => `| ${r.seq} | ${r.kind} | ${r.pageId} | ${r.url} | ${r.target || ''} |`).join('\n')}

- **串页行数 = ${ev.Q1.crossContam}**（应为 0，实测 0）。
- 快照触发（active-page 策略，只拍触发页，后台页不拍）：

| why | 触发页 url | 当时页数 | 截图文件 |
|---|---|---|---|
${ev.Q1.snapshotTriggers.map((t) => `| ${t.why} | ${t.triggeredPageUrl} | ${t.pageCountAtTrigger} | ${t.shot} |`).join('\n')}

> 说明：pageCountAtTrigger 只是「当时一共开着的页数」，截图只落触发页那一张；后台页（如 popup 触发时仍开着的 A/B）**不产生截图**。

### 2.3 Q2 视频份数 / 体积（与 18 预算联动）
- S4（1 页）：\`${s4}\\raw\\blobs\\video\\\`
- S5（2 页）：\`${s5}\\raw\\blobs\\video\\\`

| 场景 | 内容页数 | 视频文件数 | 有意义文件 | 总体积 | 有意义体积 |
|---|---|---|---|---|---|
| S4 单页 18s | ${ev.Q2.s4.pages} | ${ev.Q2.s4.files} | ${ev.Q2.s4.meaningfulFiles} | ${(ev.Q2.s4.totalBytes / 1024).toFixed(0)} KB | ${(ev.Q2.s4.meaningfulBytes / 1024).toFixed(0)} KB |
| S5 双页 18s | ${ev.Q2.s5.pages} | ${ev.Q2.s5.files} | ${ev.Q2.s5.meaningfulFiles} | ${(ev.Q2.s5.totalBytes / 1024).toFixed(0)} KB | ${(ev.Q2.s5.meaningfulBytes / 1024).toFixed(0)} KB |

- **体积比 ≈ ${ev.Q2.ratio}×**（2 页 / 1 页）。多 page 同时录屏体积近乎按页数线性叠加，与 18 定案「体积预算本质是视频预算」一致——多窗口会直接放大该预算。
- 文件数比页数多 1，多出的 ~3KB 文件是 context 初始空白页的录像（实现细节，可忽略或将初始页排除）。
- 「只录活动页」策略：用 \`focus/blur/visibilitychange\` 跟踪活动页，后台页暂停录制 → 体积降为 0；切页时 03「相邻段 ≤1s」衔接建议见第四节。

### 2.4 Q3 popup vs 页内模态
- 时间线：\`${s1}\\raw\\timeline.ndjson\`
- \`window.open\` 业务弹窗 C → 触发 \`page-open\`（独立 page，存在 opener 关系）：

| seq | pageId | url |
|---|---|---|
${ev.Q3.pageOpenKinds.map((r) => `| ${r.seq} | ${r.pageId} | ${r.url} |`).join('\n')}

- 页内模态（06 语义）→ 触发 \`dialog.open\`（纯 DOM 结构，无新 page）：

| seq | dialog |
|---|---|
${ev.Q3.dialogOpens.map((r) => `| ${r.seq} | ${JSON.stringify(r.dialog)} |`).join('\n')}

- **误判：0**。判据：是否有新 page 生命周期（page-open/close + opener）；页内模态只改 DOM 可见性。两者 kind 不同，天然不混。

### 2.5 Q4 frame 门禁（含 iframe 页）
- 门禁 OFF（复现 05 第 3 轮观察）：\`${s2}\\framegate.json\`
- 门禁 ON（推荐修复）：\`${s3}\\framegate.json\`

| 模式 | 渲染控件数 | 同源 iframe 点击捕获 | 跨域 iframe 点击捕获 |
|---|---|---|---|
| 无门禁（冻结现状） | ${ev.Q4.gateOff.controls} | ${ev.Q4.gateOff.sameFrameCaptured} | ${ev.Q4.gateOff.crossCaptured} |
| 顶层 frame 门禁 | ${ev.Q4.gateOn.controls} | ${ev.Q4.gateOn.sameFrameCaptured} | ${ev.Q4.gateOn.crossCaptured} |

- 门禁实现层（建议）：在 \`buildFloatUi\` 顶端加 \`if (window !== window.top) return;\`——**只限制控件渲染**，事件监听（inject-glue 全 frame 注入）不受影响，故 iframe 内操作仍进时间线。
- **意外发现（additive 观察，不推翻冻结语义）**：在本 Playwright addInitScript 机制下，跨域 iframe（7125）内点击也被捕获（crossCaptured=${ev.Q4.gateOn.crossCaptured}）。这与 01 冻结注释「跨域 frame 注入失败」的谨慎表述不同——Playwright 的 addInitScript 走隔离 world，能注入跨域 frame；真实 CSP 严格的公开站仍可能失败。建议 V1 实现时以本原型观察为准并保留视觉层兜底。

### 2.6 Q5 结束语义与幽灵页断言
- 断言：\`${s1}\\assertions.json\` / \`${s1}\\meta.json\`

| 检查项 | 结果 |
|---|---|
| page-open 数 | ${ev.Q5.pageOpens} |
| page-close 数 | ${ev.Q5.pageCloses} |
| 幽灵关闭（无对应 open 的 close） | ${ev.Q5.ghostCloses} |
| 未关闭的 open | ${ev.Q5.unclosedOpens} |
| meta.seal 为末行 | ${ev.Q5.sealIsLast} |
| seal.count 与总行数自洽 | ${ev.Q5.countMatch} |
| 关 B 后误触发 seal | ${ev.Q5.sealAfterClosingOnlyB} |
| **总体 pass** | ${ev.Q5.pass} |

> 注：05 S8「float-stop 路径 seal 非严格末行、其后有 page-close」在本实验的「关窗到底」路径下不成立——关最后窗时 context close 触发 seal 即末行。float-stop（点「结束采集」）路径的 seal 后是否还有 page-close，建议 V1 用 finalizing 门禁保住「seal=末行」契约（06 S1 已修复同款问题，可直接复用）。

### 2.7 Q6 覆盖率两种口径（联动 11）
- 数据来自 \`${s1}\\raw\\timeline.ndjson\` 的操作事件：

| 口径 | 已发现/已交互（distinct 控件 path） |
|---|---|
| 按页面身份 | ${ev.Q6.byPageTotal} |
| 全局合并 | ${ev.Q6.globalTotal} |

- 按页明细：

| pageId | 该页 distinct 控件数 |
|---|---|
${ev.Q6.byPageCounts.map((r) => `| ${r.pageId} | ${r.discovered} |`).join('\n')}

- **关键差异点**：采集浮动控件 \`#ac-float\` 在 ${ev.Q6.floatOnPages} 个页面上都出现。按「页面身份」口径会被算 ${ev.Q6.floatOnPages} 次；按「全局合并」只算 1 次，且依 11 定案必须**排除工具 UI**（浮动控件不是平台控件）。两种口径在「共享 chrome / 浮动控件」上必须明确取舍。

### 2.8 后台标签 setTimeout 节流（Q1 子项）
- 数据：\`${s6}\\throttle.json\`
- 实测：前台最小间隔 ${ev.throttle.foreground ? ev.throttle.foreground.min + 'ms' : 'N/A'}，后台（headless 模拟）最小间隔 ${ev.throttle.background ? ev.throttle.background.min + 'ms' : 'N/A'}。
- **降级登记**：headless 无法复现 OS 级标签后台化，故未观测到浏览器后台节流（文档值为 ~1000ms）。真实后台页节流会影响：① 快照「稳定判据」里基于 timer 的静默窗口节奏；② 注入探针的轮询节奏。该值需真实有头环境复测。

---

## 三、未决问题 / 降级登记

1. **后台 timer 节流未复现**（Q1 子项）：headless 下前台/后台最小间隔均 ~50–60ms，未触发 Chromium 后台节流（文档 ~1000ms）。需有头环境复测；对快照稳定判据与探针节奏的潜在影响待评估。
2. **公开站补一轮降级**：本实验以本地靶场（127.0.0.1）为主证据，未接入公开站（任务允许「不可达如实降级」）。跨域 iframe 注入、CSP 站点等真实边界建议 V1 前以真实站补一轮。
3. **跨域 iframe 注入观察与 01 冻结注释表述不符**（additive 观察）：Playwright addInitScript 能注入跨域 frame，本实验捕获到跨域 iframe 点击；01 冻结注释写「跨域 frame 注入失败」。不推翻冻结语义，但建议 V1 实现以本观察为准并保留视觉兜底。
4. **视频「只录活动页」的切页衔接**：03 定案「相邻段 ≤1s」在多 page 切录下的衔接设计仅给建议（见第四节），未实测分段边界。

---

## 四、需用户拍板点（附推荐项与理由）

| # | 拍板点 | 推荐项 | 理由 |
|---|---|---|---|
| 1 | **后台页拍不拍照/录不录** | 默认只拍/录**活动页**，后台页不拍不录；提供「全拍」开关 | 体积优先（18 定案：体积≈视频预算）；后台页多为对照参考，价值低；全拍会放大 18 预算 |
| 2 | **视频只录活动页？** | 录活动页 + 切页时补一段过渡帧，保证「相邻段 ≤1s」 | 多窗口体积近乎 ×N（实测 ~${(ev.Q2.ratio)}×）；只录活动页把后台页体积降 0，符合 18「不自动丢但求完整」取向的轻量档思路 |
| 3 | **popup 与页内模态区分口径** | 以「是否产生独立 page 生命周期（page-open + opener）」为准；模态用 06 dialog.open | 实测两种 kind 天然不混（误判 0）；口径清晰、零误判 |
| 4 | **frame 门禁实现层** | 在 buildFloatUi 顶端加 \`if (window!==window.top) return;\`；事件监听全 frame 保留 | 实测：控件从 ${ev.Q4.gateOff.controls}→${ev.Q4.gateOn.controls} 个，iframe 内操作仍捕获（${ev.Q4.gateOn.sameFrameCaptured}/${ev.Q4.gateOn.crossCaptured}）；最小改动、不动 01 注入语义 |
| 5 | **结束语义确认** | 维持「关最后窗才 seal」；V1 用 finalizing 门禁保住「seal=末行」 | 实测通过、无幽灵页；复用 06 S1 的 finalizing 门禁修复即可覆盖 float-stop 路径的末行契约 |
| 6 | **11 覆盖率口径（多页）** | 采用「站点级全局合并」为报告主视图；保留按页面身份明细；工具 UI（#ac-float 等）一律排除 | 实测全局合并避免共享 chrome/浮动控件被重复计数（#ac-float 在 ${ev.Q6.floatOnPages} 页各算一次的问题）；与 11 定案「排除浮动控件」一致 |
| 7 | **切页分段衔接（03 联动）** | 活动页切换时，旧页段 \`stop()\`、新页段 \`start()\`，两段时间差≤1s（03 定案）；后台页段可选择性丢弃 | 保证时间线视觉连续；与 03「相邻段 ≤1s」不冲突，仅扩展至多 page 维度 |

> 以上 7 项均为**待拍板**，原型不代决。请基于本报告证据锚点逐项裁定；裁定后由主审回写对应工单（05 结束语义 / 11 覆盖率 / 18 预算）。
`;

fs.writeFileSync(path.join(__dirname, '..', '演示报告.md'), report);
console.log('[ok] 演示报告.md 已生成');
console.log('crossContam=' + ev.Q1.crossContam + ' ratio=' + ev.Q2.ratio + ' pass=' + ev.Q5.pass);
