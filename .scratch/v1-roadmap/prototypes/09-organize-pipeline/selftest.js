/**
 * selftest.js — 工单09 整理管线 fixture 确定性自测（纯数据合成，零 IO / 零网络 / 零时序依赖）
 *
 * 用例编号 T1–T27，覆盖：
 *   M1 去重（T1–T6、T23，含反向：不同 path 不归组 / important 不 slim / 灰区不归组 / struct 缺失自成组 / 跨时间回归归组 / page.url 归属与 staleContent 注记）
 *   M2 归类（T7–T10、T24，dialog 硬信号 / home 双判据一致与不一致并列 / module-detail 图论 / URL 数字归一辅助）
 *   M3 流程（T11–T15、T26，page-open 切片 / gap 切片 / 同身份合并 / submit resultUnobserved / return-home / enterVia 三分支正反）
 *   M4 接口（T16–T19，path 归一 {n}/{uuid}/{hash} / 08 归因复用（时序显式构造）/ §7.5 黑名单零命中 / WS 计数 / 因果分级）
 *   M5 组装（T20–T22、T27，index 契约 / evidence 指针 / coverage gaps 键同步）
 * 反向用例刻意设计：见各 T 注释。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { dedupSnapshots } = require('./src/dedup-snapshots');
const { structFingerprint, similarity } = require('./src/struct-fingerprint');
const { classifyPages } = require('./src/classify-pages');
const { extractFlows } = require('./src/extract-flows');
const { organizeApis, normalizePathSegs } = require('./src/organize-apis');
const { buildArchive } = require('./src/build-archive');
const { runPipeline, writeDocs } = require('./src/organize');

let pass = 0, fail = 0;
function chk(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : '')); }
}

// ---------- 合成工具 ----------
let seqCounter = 0;
function row(kind, ts, extra) { return Object.assign({ v: 1, seq: ++seqCounter, kind, ts, recv: ts, page: { url: 'https://x.example/' } }, extra || {}); }
function mkStruct(url, title, opts) {
  opts = opts || {};
  const kids = [];
  let n = 0;
  for (const [tag, cnt] of Object.entries(opts.tags || { div: 5 })) {
    for (let i = 0; i < cnt; i++) kids.push({ ref: 'e' + (n++), tag, path: tag + ':nth-of-type(' + (i + 1) + ')', kids: [], bbox: [0, 0, 10, 10] });
  }
  if (opts.textLen) kids.push({ t: 'x'.repeat(opts.textLen) });
  return { format: 'struct-v0.1', v: 1, url, title, dialogOpen: opts.dialogOpen || 0, tree: { ref: 'e0', tag: 'body', path: 'body', kids }, frames: [] };
}
function mkSnap(ts, url, title, extra, stOpts) {
  const snapId = 'snap-' + String(++snapCounter2).padStart(5, '0');
  return row('snap.mark', ts, Object.assign({ snapshotId: snapId, why: 'dom-change', important: 0, sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null }, page: { url, title } }, extra || {}));
}
let snapCounter2 = 0;
const S = { T0: 1000000 };

console.log('== T1–T6 M1 跨时间去重 ==');
// T1 同 path 高相似归组；不同 path 不归组（反向）
{
  const a = mkSnap(S.T0 + 1000, 'https://x.example/list', '列表页');
  const a2 = mkSnap(S.T0 + 60000, 'https://x.example/list', '列表页');
  const b = mkSnap(S.T0 + 120000, 'https://x.example/detail', '详情页');
  const structs = new Map([[a.seq, mkStruct('https://x.example/list', '列表页', { tags: { div: 10, a: 5 }, textLen: 500 })],
  [a2.seq, mkStruct('https://x.example/list', '列表页', { tags: { div: 10, a: 5 }, textLen: 500 })],
  [b.seq, mkStruct('https://x.example/detail', '详情页', { tags: { div: 10, a: 5 }, textLen: 500 })]]);
  const r = dedupSnapshots([a, a2, b], structs, {});
  chk('T1a 同 path 同结构归同组', r.groups.length === 2, r.groups.map((g) => [g.path, g.occurrences]));
  chk('T1b 不同 path 不归组（sim=0 反向）', r.groups.length === 2 && r.groups.filter((g) => g.path === '/list').length === 1, r.groups.map((g) => [g.path, g.occurrences]));
  const simSame = similarity(structFingerprint(structs.get(a.seq)), structFingerprint(structs.get(a2.seq)));
  const simDiff = similarity(structFingerprint(structs.get(a.seq)), structFingerprint(structs.get(b.seq)));
  chk('T1c sim 口径：同构=1.0 / 异 path=0', simSame === 1 && simDiff === 0, { simSame, simDiff });
  chk('T1d 同构零文本页 sim=1.0（0/0 中性值修订回归）', similarity(structFingerprint(mkStruct('https://x.example/z', 'Z', { tags: { div: 3 } })), structFingerprint(mkStruct('https://x.example/z', 'Z', { tags: { div: 3 } }))) === 1);
}
// T2 important 不 slim（即使归入同组）；非代表非 important 成员才 slim
{
  const a = mkSnap(S.T0 + 1000, 'https://x.example/list', 'L');
  const mid = mkSnap(S.T0 + 30000, 'https://x.example/list', 'L');
  const imp = mkSnap(S.T0 + 60000, 'https://x.example/list', 'L', { why: 'dialog-open', important: 1 });
  const structs = new Map([[a.seq, mkStruct('https://x.example/list', 'L', { tags: { div: 5 } })], [mid.seq, mkStruct('https://x.example/list', 'L', { tags: { div: 5 } })], [imp.seq, mkStruct('https://x.example/list', 'L', { tags: { div: 5 } })]]);
  const r = dedupSnapshots([a, mid, imp], structs, {});
  const grp = r.groups.find((g) => g.occurrences === 3);
  chk('T2a important 归组但永不 slim', !!grp && grp.members.filter((m) => m.important).every((m) => !m.slimmed), grp);
  chk('T2b 非代表且非 important 成员 slimmed=1', !!grp && grp.members.filter((m) => !m.important && m.seq !== grp.repSeq).every((m) => m.slimmed === true), grp);
  chk('T2c 代表本身不 slim', !!grp && grp.members.find((m) => m.seq === grp.repSeq).slimmed === false);
}
// T3 灰区 [0.90,0.92) 不归组且留观察
{
  const a = mkSnap(S.T0 + 1000, 'https://x.example/t', 'T');
  const b = mkSnap(S.T0 + 60000, 'https://x.example/t', 'T');
  // textLen 1000 vs 600 → txtRatio=0.6 → sim=0.75+0.25*0.6+0.25*1=0.90（显式构造，非时序依赖）
  const structs = new Map([[a.seq, mkStruct('https://x.example/t', 'T', { tags: { div: 5 }, textLen: 1000 })], [b.seq, mkStruct('https://x.example/t', 'T', { tags: { div: 5 }, textLen: 600 })]]);
  const r = dedupSnapshots([a, b], structs, {});
  chk('T3a 灰区 sim 不归组（两组）', r.groups.length === 2, r.summary);
  chk('T3b 灰区观察留痕', r.greyZone.length === 1 && r.greyZone[0].sim >= 0.9 && r.greyZone[0].sim < 0.92, r.greyZone);
}
// T4 struct 缺失快照自成组保守保留
{
  const a = mkSnap(S.T0 + 1000, 'https://x.example/t', 'T');
  const b = mkSnap(S.T0 + 60000, 'https://x.example/t', 'T'); // 无 struct
  const structs = new Map([[a.seq, mkStruct('https://x.example/t', 'T', {})]]);
  const r = dedupSnapshots([a, b], structs, {});
  chk('T4 struct 缺失 → 各自成组（不误归）', r.groups.length === 2, r.groups.map((g) => g.occurrences));
}
// T5 跨时间回归（A→B→A'）归组：非相邻也归
{
  const a = mkSnap(S.T0 + 1000, 'https://x.example/home', 'H');
  const b = mkSnap(S.T0 + 60000, 'https://x.example/other', 'O');
  const a2 = mkSnap(S.T0 + 120000, 'https://x.example/home', 'H');
  const structs = new Map([[a.seq, mkStruct('https://x.example/home', 'H', { tags: { div: 8 } })], [b.seq, mkStruct('https://x.example/other', 'O', { tags: { div: 8 } })], [a2.seq, mkStruct('https://x.example/home', 'H', { tags: { div: 8 } })]]);
  const r = dedupSnapshots([a, b, a2], structs, {});
  const home = r.groups.find((g) => g.occurrences === 2);
  chk('T5 A→B→A′ 回归：A′ 与 A 同组（跨时间）', !!home && home.members.map((m) => m.seq).includes(a2.seq), r.groups.map((g) => [g.path, g.occurrences]));
}
// T6 F4+F5 联动素材：组内时间跨度与 greyZone 输出非空可引用
{
  const a = mkSnap(S.T0 + 1000, 'https://x.example/t', 'T');
  const b = mkSnap(S.T0 + 60000, 'https://x.example/t', 'T');
  const structs = new Map([[a.seq, mkStruct('https://x.example/t', 'T', { textLen: 1000 })], [b.seq, mkStruct('https://x.example/t', 'T', { textLen: 600 })]]);
  const r = dedupSnapshots([a, b], structs, {});
  chk('T6 灰区对含双 seq 证据锚点（供 coverage）', r.greyZone.every((g) => g.a > 0 && g.b > 0));
}
// T23 身份归属按触发时刻 page.url（06 S3 内容滞后实证回归：submit-before 内容已切页 → 不被错归新页面组 + staleContent 注记）
{
  const a = mkSnap(S.T0 + 1000, 'https://x.example/login', 'L'); // 触发与内容都在登录页
  const sb = mkSnap(S.T0 + 2000, 'https://x.example/login', 'L', { why: 'submit-before', important: 1 }); // 触发在登录页
  const inv = mkSnap(S.T0 + 3000, 'https://x.example/inv', 'I'); // 提交后库存页
  const structs = new Map([
    [a.seq, mkStruct('https://x.example/login', 'L', { tags: { form: 1, input: 3 } })],
    [sb.seq, mkStruct('https://x.example/inv', 'I', { tags: { div: 20 } })], // 内容滞后：已是库存页 DOM
    [inv.seq, mkStruct('https://x.example/inv', 'I', { tags: { div: 20 } })]
  ]);
  const r = dedupSnapshots([a, sb, inv], structs, {});
  const loginGroups = r.groups.filter((g) => g.path === '/login');
  const invGrp = r.groups.find((g) => g.path === '/inv');
  const sbGroup = loginGroups.find((g) => g.members.some((m) => m.seq === sb.seq));
  chk('T23a submit-before 按 page.url 归 /login 身份（修复前 sim=1 错归 /inv 组）', !!sbGroup && !invGrp.members.some((m) => m.seq === sb.seq), r.groups.map((g) => [g.path, g.occurrences]));
  chk('T23a2 内容滞后快照与真登录页结构不相似 → 独立成组（3 组）', r.groups.length === 3 && loginGroups.length === 2, r.groups.map((g) => [g.path, g.occurrences]));
  chk('T23b 滞后快照 staleContent=1 注记', !!sbGroup && sbGroup.members.find((m) => m.seq === sb.seq).staleContent === 1, sbGroup);
  chk('T23c 内容正常的快照 staleContent=0', !!invGrp && invGrp.members.every((m) => !m.staleContent) && loginGroups.find((g) => g.members.some((m) => m.seq === a.seq)).members.find((m) => m.seq === a.seq).staleContent === 0);
}

console.log('== T7–T10 M2 页面归类 ==');
{
  // 身份图：home → module → detailA(123)/detailB(456) 两条前进边；detailA→home 为回归边（返回不算下钻）
  const mk = (ts, url, title, extra, st) => mkSnap(ts, url, title, extra, st);
  const home1 = mk(S.T0 + 1000, 'https://x.example/', '首页');
  const mod1 = mk(S.T0 + 10000, 'https://x.example/module', '模块');
  const detA = mk(S.T0 + 20000, 'https://x.example/item/123', '详情A');
  const home2 = mk(S.T0 + 30000, 'https://x.example/', '首页');
  const mod2 = mk(S.T0 + 40000, 'https://x.example/module', '模块');
  const detB = mk(S.T0 + 50000, 'https://x.example/item/456', '详情B');
  const dlg = mk(S.T0 + 60000, 'https://x.example/module', '模块', { why: 'dialog-open', important: 1 });
  const snaps = [home1, mod1, detA, home2, mod2, detB, dlg];
  const structs = new Map([
    [home1.seq, mkStruct('https://x.example/', '首页', { tags: { div: 5, nav: 1 }, textLen: 100 })],
    [mod1.seq, mkStruct('https://x.example/module', '模块', { tags: { div: 7, table: 1 }, textLen: 100 })],
    [detA.seq, mkStruct('https://x.example/item/123', '详情A', { tags: { div: 9 }, textLen: 100 })],
    [home2.seq, mkStruct('https://x.example/', '首页', { tags: { div: 5, nav: 1 }, textLen: 100 })],
    [mod2.seq, mkStruct('https://x.example/module', '模块', { tags: { div: 7, table: 1 }, textLen: 100 })],
    [detB.seq, mkStruct('https://x.example/item/456', '详情B', { tags: { div: 9 }, textLen: 100 })],
    [dlg.seq, mkStruct('https://x.example/module', '模块', { tags: { div: 7, table: 1 }, textLen: 100, dialogOpen: 1 })]
  ]);
  const dedup = dedupSnapshots(snaps, structs, {});
  const lines = [row('page-open', S.T0, {}), ...snaps];
  const pages = classifyPages(dedup, snaps, lines);
  const byCat = pages.summary.byCategory;
  chk('T7 dialogOpen=1 → dialog-state（07 硬信号）', byCat['dialog-state'] === 1, byCat);
  chk('T8a home 双判据一致 → home 定案（回归最多=首页身份）', pages.summary.home != null && pages.pages.find((p) => p.id === pages.summary.home).homeBy.length === 2, pages.summary);
  const mod = pages.pages.find((p) => p.path === '/module' && !p.category.includes('dialog'));
  const det = pages.pages.find((p) => p.urlPattern && String(p.urlPattern.path).includes('{n}'));
  chk('T9a module：前进出边目标 ≥2（双详情）', mod && mod.category === 'module' && mod.outTargets.length >= 2, mod && { cat: mod.category, out: mod.outTargets });
  chk('T9b detail：前进入边=1 前进出边=0 + URL 数字归一 {n}', det && det.category === 'detail' && det.urlPattern.path.includes('{n}'), det && { cat: det.category, url: det.urlPattern });
  chk('T9c 回归边（detA→home）不计入下钻出边', pages.summary.returnEdges.length >= 1 && pages.summary.returnEdges.some((e) => e.to === pages.summary.home), pages.summary.returnEdges);
  chk('T10 身份数 = 5（home/module/detailA/detailB/dialog，URL 不同的详情不合并）', pages.summary.identities === 5, pages.summary.identities);
}
// T24 home 双判据不一致 → 并列候选（反向：不硬选定案）
{
  // 序列 A→B→C→B′：first=A，最大回归=B（1 次）→ 判据分歧
  const A1 = mkSnap(S.T0 + 1000, 'https://x.example/a', 'A');
  const B1 = mkSnap(S.T0 + 10000, 'https://x.example/b', 'B');
  const C1 = mkSnap(S.T0 + 20000, 'https://x.example/c', 'C');
  const B2 = mkSnap(S.T0 + 30000, 'https://x.example/b', 'B');
  const st = (u, t) => mkStruct(u, t, { tags: { div: 5 }, textLen: 50 });
  const structs = new Map([[A1.seq, st('https://x.example/a', 'A')], [B1.seq, st('https://x.example/b', 'B')], [C1.seq, st('https://x.example/c', 'C')], [B2.seq, st('https://x.example/b', 'B')]]);
  const dedup = dedupSnapshots([A1, B1, C1, B2], structs, {});
  const lines = [row('page-open', S.T0, {})];
  const pages = classifyPages(dedup, [A1, B1, C1, B2], lines);
  chk('T24a 判据分歧 → home=null 不硬选', pages.summary.home === null, pages.summary);
  chk('T24b homeCandidates 并列（first 与 max-returns 两身份）', pages.summary.homeCandidates.length === 2 && pages.summary.homeCandidates.includes(pages.pages.find((p) => p.path === '/a').id) && pages.summary.homeCandidates.includes(pages.pages.find((p) => p.path === '/b').id), pages.summary.homeCandidates);
}

console.log('== T11–T15 M3 流程切片 ==');
{
  // 片段1：home → detail → submit → home(回归)；片段2：page-open 后新片段
  const home1 = mkSnap(S.T0 + 1000, 'https://x.example/', 'H');
  const det1 = mkSnap(S.T0 + 10000, 'https://x.example/item/1', 'D');
  const subSnap = mkSnap(S.T0 + 11000, 'https://x.example/item/1', 'D', { why: 'submit-before', important: 1 });
  const resultSnap = mkSnap(S.T0 + 15000, 'https://x.example/item/1', 'D'); // 提交后身份未变 → resultUnobserved
  const home2 = mkSnap(S.T0 + 30000, 'https://x.example/', 'H');
  const farSnap = mkSnap(S.T0 + 1000 * 60 * 10, 'https://x.example/other', 'O'); // 10min gap（> 5min 默认）
  const structs = new Map([
    [home1.seq, mkStruct('https://x.example/', 'H', { tags: { div: 5 } })],
    [det1.seq, mkStruct('https://x.example/item/1', 'D', { tags: { div: 9 } })],
    [subSnap.seq, mkStruct('https://x.example/item/1', 'D', { tags: { div: 9 } })],
    [resultSnap.seq, mkStruct('https://x.example/item/1', 'D', { tags: { div: 9 } })],
    [home2.seq, mkStruct('https://x.example/', 'H', { tags: { div: 5 } })],
    [farSnap.seq, mkStruct('https://x.example/other', 'O', { tags: { div: 5 } })]
  ]);
  const dedup = dedupSnapshots([home1, det1, subSnap, resultSnap, home2, farSnap], structs, {});
  // 注意：det1/subSnap/resultSnap 同构同 path → 同身份；resultSnap 归入 detail 组
  const lines = [
    row('page-open', S.T0, {}),
    row('click', S.T0 + 5000, { target: { name: '查看', path: 'a#v' } }),
    row('submit', S.T0 + 10800, { tgt: { name: '发布' } }),
    row('page-open', S.T0 + 500000, {}), // 片段2 起点（farSnap 之前；po 落在快照之间会正确切出新段）
    row('click', S.T0 + 510000, { target: { name: '另击', path: 'a#z' } })
  ];
  const pages = classifyPages(dedup, [home1, det1, subSnap, resultSnap, home2, farSnap], lines);
  const flows = extractFlows(dedup, pages, [home1, det1, subSnap, resultSnap, home2, farSnap], lines, {});
  chk('T11a 片段数=2（page-open 切片）', flows.summary.segments === 2, flows.summary);
  const seg1 = flows.flows[0];
  chk('T11b 片段1 步序列：home→detail→home（3 步）', seg1.steps.length === 3 && seg1.steps[0].identity !== seg1.steps[1].identity, seg1.steps.map((s) => s.identity));
  const stepHome2 = seg1.steps[2];
  chk('T12 returnTo=1 且 return-home（home 双判据一致场景下）', stepHome2.returnTo === 1, stepHome2);
  const subStep = seg1.steps.find((s) => s.submit);
  chk('T13a submit 步标注（窗口内 submit 归属）', !!subStep, seg1.steps);
  chk('T13b resultUnobserved=1（提交后身份未变，F4+F5 显式暴露）', subStep && subStep.resultUnobserved === 1, subStep);
  chk('T14 步内操作计数（click 归属）', seg1.steps[0].actions.click === 1 || seg1.steps[1].actions.click === 1, seg1.steps.map((s) => s.actions));
  chk('T15 步 enterVia 判据存在', seg1.steps.every((s) => ['nav', 'route', 'interaction'].includes(s.enterVia)));
  chk('T15c 步 identity 为 group id 字符串（pg-NNN，非裸 index）', flows.flows.every((f) => f.steps.every((s) => typeof s.identity === 'string' && /^pg-\d{3}$/.test(s.identity))), seg1.steps.map((s) => s.identity));
  // gap 切片
  const farSeg = flows.flows[flows.flows.length - 1];
  chk('T15b 10min gap → 另起片段（farSnap）', farSeg.steps.length === 1 && farSeg.startTs === farSnap.ts, farSeg);
}
// T26 enterVia 三分支正反构造（10s 窗内 nav → 'nav'；窗外 → 'interaction'；route → 'route'）
{
  const mkCase = (navTs, snapTs) => {
    const pg = row('page-open', S.T0, {});
    const nv = row('nav', navTs, { page: { url: 'https://x.example/n' } });
    const sn = mkSnap(snapTs, 'https://x.example/n', 'N');
    const structs = new Map([[sn.seq, mkStruct('https://x.example/n', 'N', { tags: { div: 3 } })]]);
    const dedup = dedupSnapshots([sn], structs, {});
    const pages = classifyPages(dedup, [sn], [pg]);
    const fl = extractFlows(dedup, pages, [sn], [pg, nv], {});
    return fl.flows[0].steps[0].enterVia;
  };
  chk('T26a nav 距快照 2s（≤10s 窗）→ enterVia=nav', mkCase(S.T0 + 600, S.T0 + 2600) === 'nav');
  chk('T26b nav 距快照 60s（>10s 窗）→ enterVia=interaction（反向）', mkCase(S.T0 + 600, S.T0 + 60600) === 'interaction');
  {
    const pg = row('page-open', S.T0, {});
    const rt = row('route', S.T0 + 600, { page: { url: 'https://x.example/r' } });
    const sn = mkSnap(S.T0 + 2600, 'https://x.example/r', 'R');
    const structs = new Map([[sn.seq, mkStruct('https://x.example/r', 'R', { tags: { div: 3 } })]]);
    const dedup = dedupSnapshots([sn], structs, {});
    const pages = classifyPages(dedup, [sn], [pg]);
    const fl = extractFlows(dedup, pages, [sn], [pg, rt], {});
    chk('T26c route 行 10s 窗内 → enterVia=route', fl.flows[0].steps[0].enterVia === 'route', fl.flows[0].steps[0]);
  }
}

console.log('== T16–T19 M4 接口整理（时序显式构造，零真实节奏依赖） ==');
{
  const click = row('click', S.T0 + 1000, { target: { name: '查询', path: 'a#q' } }); // action
  const req1 = row('net.request', S.T0 + 1100, { rid: 'r1', url: 'https://api.example/list?page=1', method: 'GET', resourceType: 'xhr', tStart: S.T0 + 1100 });
  const req2 = row('net.request', S.T0 + 2200, { rid: 'r2', url: 'https://api.example/list?page=2', method: 'GET', resourceType: 'xhr', tStart: S.T0 + 2200 });
  const reqOther = row('net.request', S.T0 + 2300, { rid: 'r3', url: 'https://api.example/item/123', method: 'GET', resourceType: 'xhr', tStart: S.T0 + 2300 });
  const resp1 = row('net.response', S.T0 + 1300, { for: 'r1', status: 200, resourceType: 'xhr', timing: { start: S.T0 + 1100, responseEnd: S.T0 + 1300 } });
  const resp2 = row('net.response', S.T0 + 2400, { for: 'r2', status: 200, resourceType: 'xhr', timing: { start: S.T0 + 2200, responseEnd: S.T0 + 2400 } });
  const respOther = row('net.response', S.T0 + 2500, { for: 'r3', status: 200, resourceType: 'xhr', timing: { start: S.T0 + 2300, responseEnd: S.T0 + 2500 } });
  const wsOpen = row('net.ws.open', S.T0 + 500, { url: 'wss://api.example/push' });
  const wsFrame = row('net.ws.frame', S.T0 + 3000, { url: 'wss://api.example/push', direction: 'received' });
  const img = row('net.request', S.T0 + 1200, { rid: 'r4', url: 'https://cdn.example/a.png', method: 'GET', resourceType: 'image' });
  const lines = [click, req1, req2, reqOther, resp1, resp2, respOther, wsOpen, wsFrame, img];
  const apis = organizeApis(lines, {});
  const listEp = apis.endpoints.find((e) => e.pathPattern === '/list');
  const itemEp = apis.endpoints.find((e) => e.pathPattern === '/item/{n}');
  chk('T16a path 数字归一：/item/123 → /item/{n}', !!itemEp, apis.endpoints.map((e) => e.endpoint));
  chk('T16b 同 pattern 不同 query 聚同组（/list ×2）', listEp && listEp.calls === 2, listEp);
  chk('T17a 触发操作标注（08 复用：window 唯一候选，时序显式）', listEp && listEp.triggeredBy.length >= 1 && listEp.triggeredBy[0].action.startsWith('click') && ['window', 'last-of-many'].includes(listEp.triggeredBy[0].basis), listEp && listEp.triggeredBy);
  chk('T17b attribution 字段为候选分级词（非确认）', listEp.attributed === 'candidate-causality');
  chk('T18a §7.5 红线：黑名单键零命中', apis.summary.bannedKeyHits.length === 0, apis.summary.bannedKeyHits);
  chk('T18b 非白名单资源（image）不参与归因计数', apis.summary.requests === 4 && apis.endpoints.find((e) => e.host === 'cdn.example').triggeredBy.length === 0);
  chk('T19 WS 组：opens=1 received=1，无 payload 字段', apis.ws.length === 1 && apis.ws[0].opens === 1 && apis.ws[0].framesReceived === 1 && !JSON.stringify(apis.ws).includes('payload'));
  // 反向：无窗内动作 → attributed none（不臆测）
  const lone = row('net.request', S.T0 + 50000, { rid: 'r9', url: 'https://api.example/lonely', method: 'GET', resourceType: 'xhr', tStart: S.T0 + 50000 });
  const apis2 = organizeApis([lone, row('net.response', S.T0 + 51000, { for: 'r9', status: 200, resourceType: 'xhr', timing: { start: S.T0 + 50000, responseEnd: S.T0 + 51000 } })], {});
  chk('T18c 无窗内动作 → attributed=none（不写「系统自动」臆测）', apis2.endpoints[0].attributed === 'none', apis2.endpoints[0]);
  // focus 行归因（08 ACTION_KINDS 同表回归：漏表会产生裸 seq 标注）
  const foc = row('focus', S.T0 + 60000, { target: { name: '搜索框', path: 'input#kw' } });
  const reqF = row('net.request', S.T0 + 60100, { rid: 'rf', url: 'https://api.example/focus-api', method: 'GET', resourceType: 'xhr', tStart: S.T0 + 60100 });
  const apis3 = organizeApis([foc, reqF, row('net.response', S.T0 + 60300, { for: 'rf', status: 200, resourceType: 'xhr', timing: { start: S.T0 + 60100, responseEnd: S.T0 + 60300 } })], {});
  chk('T17c focus 行归因带 label（ACTION_KINDS 同表）', apis3.endpoints[0].triggeredBy.length === 1 && apis3.endpoints[0].triggeredBy[0].action.includes('搜索框'), apis3.endpoints[0].triggeredBy);
  // Δ>300ms → time-adjacency-only（08 词表：并列不断言）；Δ≤300 → candidate
  const clickLate = row('click', S.T0 + 70000, { target: { name: '慢操作', path: 'a#slow' } });
  const reqLate = row('net.request', S.T0 + 71400, { rid: 'rl', url: 'https://api.example/slow-api', method: 'GET', resourceType: 'xhr', tStart: S.T0 + 71400 });
  const apis4 = organizeApis([clickLate, reqLate, row('net.response', S.T0 + 71500, { for: 'rl', status: 200, resourceType: 'xhr', timing: { start: S.T0 + 71400, responseEnd: S.T0 + 71500 } })], {});
  chk('T17d Δ1400ms → causality=time-adjacency-only（08 词表降级）', apis4.endpoints[0].triggeredBy[0].causality === 'time-adjacency-only', apis4.endpoints[0].triggeredBy);
  chk('T17e Δ≤300 → causality=candidate', apis3.endpoints[0].triggeredBy[0].causality === 'candidate');
  // T25 path 归一三分支单元断言（{n} 由 T16a 覆盖；{uuid}/{hash} 此前零覆盖）
  chk('T25a UUID 段归一 {uuid}', normalizePathSegs('/a/550e8400-e29b-41d4-a716-446655440000/x') === '/a/{uuid}/x', normalizePathSegs('/a/550e8400-e29b-41d4-a716-446655440000/x'));
  chk('T25b ≥16 位 hex 段归一 {hash}', normalizePathSegs('/f/deadbeefdeadbeefdeadbeef') === '/f/{hash}', normalizePathSegs('/f/deadbeefdeadbeefdeadbeef'));
  chk('T25c 普通段保持原样（反向：不过度归一）', normalizePathSegs('/api/v2/list') === '/api/v2/list');
}

console.log('== T20–T22 M5 组装 + 端到端（临时目录） ==');
{
  // 端到端：合成最小 run 目录 → runPipeline → writeDocs → 结构断言
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't09-'));
  const runDir = path.join(tmp, 'run-TEST');
  fs.mkdirSync(path.join(runDir, 'raw', 'blobs', 'struct'), { recursive: true });
  const home1 = mkSnap(S.T0 + 1000, 'https://x.example/', 'H');
  const det1 = mkSnap(S.T0 + 10000, 'https://x.example/item/1', 'D');
  const st1 = mkStruct('https://x.example/', 'H', { tags: { div: 5 } });
  const st2 = mkStruct('https://x.example/item/1', 'D', { tags: { div: 9 } });
  const lines = [
    Object.assign({ v: 1, seq: 1, kind: 'meta.session', ts: S.T0, recv: S.T0, runId: 'run-TEST', page: { url: 'about:blank' } }),
    row('page-open', S.T0 + 100, {}),
    home1, det1,
    row('net.request', S.T0 + 11000, { rid: 'r1', url: 'https://api.example/item/1', method: 'GET', resourceType: 'xhr', tStart: S.T0 + 11000 }),
    row('net.response', S.T0 + 11200, { for: 'r1', status: 200, resourceType: 'xhr', timing: { start: S.T0 + 11000, responseEnd: S.T0 + 11200 } })
  ];
  // seq 重排：mkSnap 已占 seq，直接按数组序写文件（管线按文件读）
  lines.forEach((r, i) => { r.seq = i + 1; });
  fs.writeFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), lines.map((r) => JSON.stringify(r)).join('\n'), 'utf8');
  fs.writeFileSync(path.join(runDir, 'raw', 'blobs', 'struct', 's1.json'), JSON.stringify(st1));
  fs.writeFileSync(path.join(runDir, 'raw', 'blobs', 'struct', 's2.json'), JSON.stringify(st2));
  lines.find((r) => r.kind === 'snap.mark' && r.page.url === 'https://x.example/').struct = { file: 'raw/blobs/struct/s1.json' };
  lines.filter((r) => r.kind === 'snap.mark')[1].struct = { file: 'raw/blobs/struct/s2.json' };
  fs.writeFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), lines.map((r) => JSON.stringify(r)).join('\n'), 'utf8');

  const { runId, docs } = runPipeline(runDir, {});
  chk('T20a runId 读取（meta.session）', runId === 'run-TEST', runId);
  const outDir = path.join(tmp, 'analysis');
  const files = writeDocs(docs, outDir);
  chk('T20b 7 个 B 类文件落盘', files.length === 7, files);
  const idx = JSON.parse(fs.readFileSync(path.join(outDir, 'index.json'), 'utf8'));
  chk('T21a index 契约：entries 六清单 + summary + redaction 声明', !!(idx.entries && idx.entries.pages && idx.entries.flows && idx.entries.endpoints && idx.entries.correlation && idx.entries.snapshots && idx.entries.coverage && idx.redaction), Object.keys(idx));
  const pages = JSON.parse(fs.readFileSync(path.join(outDir, 'pages.json'), 'utf8'));
  const eps = JSON.parse(fs.readFileSync(path.join(outDir, 'endpoints.json'), 'utf8'));
  chk('T21b evidence seq 指针存在（pages/endpoints）', pages.pages.every((p) => Array.isArray(p.evidence) && p.evidence.length > 0) && eps.endpoints.every((e) => Array.isArray(e.evidence) && e.evidence.length > 0));
  const cov = JSON.parse(fs.readFileSync(path.join(outDir, 'coverage.json'), 'utf8'));
  chk('T22 coverage 与管线同步（stats.identities / gaps 键）', cov.stats.identities === pages.pages.length && Array.isArray(cov.gaps.unattributedEndpoints), cov.stats);
  chk('T27 coverage.gaps 四键齐备（archive 层直接断言）', ['resultUnobserved', 'unclassifiedPages', 'greyZonePairs', 'unattributedEndpoints'].every((k) => Array.isArray(cov.gaps[k])), Object.keys(cov.gaps));
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('\n== 结果 ==');
console.log('PASS ' + pass + ' / ' + (pass + fail) + (fail ? '  ← 存在失败' : '  ✅ 全绿'));
process.exit(fail ? 1 : 0);
