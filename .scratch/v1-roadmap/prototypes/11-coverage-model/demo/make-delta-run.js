#!/usr/bin/env node
/**
 * throwaway 演示数据生成（工单 11）：合成「第二轮补漏会话」delta run。
 * 以 a9ce 的 inventory 快照为底版，注入 V1 修复后的形态（burger 按钮进结构树）
 * 与 menu-open 时的侧栏菜单项，配一条手工时间线（只操作第一轮的「发现未交互」项）。
 *
 * 运行：node demo/make-delta-run.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..'); // prototypes/11-coverage-model
const SRC_STRUCT = path.join(ROOT, '../../../../out/run-2026-09-05T11-04-04-a9ce/raw/blobs/struct/snap-00018.json');
const OUT = path.join(__dirname, 'delta-run');

const base = JSON.parse(fs.readFileSync(SRC_STRUCT, 'utf8'));

// 注入 burger 按钮（07 S6 修复后：非 display:none 容器透传，不再剪枝）
function withBurger(tree) {
  const kids = tree.kids || [];
  if (!kids.some(k => k.path === 'button#react-burger-menu-btn')) {
    kids.unshift({ ref: 'e90', tag: 'button', path: 'button#react-burger-menu-btn', role: 'button', name: 'Open Menu', kids: [] });
  }
  return tree;
}
// 注入展开态侧栏菜单（menu-open important 快照里的「发现时刻」）
function withSidebar(tree) {
  withBurger(tree);
  tree.kids.push({
    ref: 'e91', tag: 'nav', path: 'nav:nth-of-type(1)', role: 'menu', kids: [
      { ref: 'e92', tag: 'a', path: 'nav:nth-of-type(1)>a#inventory_sidebar_link', role: 'menuitem', name: 'All Items', kids: [{ t: 'All Items' }] },
      { ref: 'e93', tag: 'a', path: 'nav:nth-of-type(1)>a#about_sidebar_link', role: 'menuitem', name: 'About', kids: [{ t: 'About' }] },
      { ref: 'e94', tag: 'a', path: 'nav:nth-of-type(1)>a#logout_sidebar_link', role: 'menuitem', name: 'Logout', kids: [{ t: 'Logout' }] },
      { ref: 'e95', tag: 'a', path: 'nav:nth-of-type(1)>a#reset_sidebar_link', role: 'menuitem', name: 'Reset App State', kids: [{ t: 'Reset App State' }] },
    ],
  });
  return tree;
}
function mkStruct(id, ts, patch) {
  const s = JSON.parse(JSON.stringify(base));
  s.capturedAt = ts;
  s.dialogOpen = false;
  patch(s.tree);
  return s;
}

const T0 = 1788690600000; // 合成会话起点（2026-09-06 合成时间）
const DELTA_RUNID = 'run-2026-09-06T18-30-00-d11a';

// 01 方言的时间线行：target.path = 「子 < 父」（与 a9ce 实测一致）
const rows = [
  { seq: 101, kind: 'meta.session', ts: T0, page: { url: 'https://www.saucedemo.com/inventory.html', title: 'Swag Labs' } },
  { seq: 102, kind: 'nav', ts: T0 + 1200, page: { url: 'https://www.saucedemo.com/inventory.html', title: 'Swag Labs' } },
  { seq: 103, kind: 'snap.mark', ts: T0 + 2400, page: { url: 'https://www.saucedemo.com/inventory.html', title: 'Swag Labs' }, snapshotId: 'snap-00101', why: 'nav', important: 0, sim: { decision: 'keep' }, struct: { file: 'raw/blobs/struct/snap-00101.json', format: 'struct-v0.1' } },
  { seq: 104, kind: 'click', ts: T0 + 30000, page: { url: 'https://www.saucedemo.com/inventory.html' }, target: { tag: 'button', name: 'Open Menu', path: 'button#react-burger-menu-btn' } },
  { seq: 105, kind: 'snap.mark', ts: T0 + 30900, page: { url: 'https://www.saucedemo.com/inventory.html', title: 'Swag Labs' }, snapshotId: 'snap-00102', why: 'dom-change-menu-open', important: 1, sim: { decision: 'bypass-important' }, struct: { file: 'raw/blobs/struct/snap-00102.json', format: 'struct-v0.1' } },
  { seq: 106, kind: 'click', ts: T0 + 42000, page: { url: 'https://www.saucedemo.com/inventory.html' }, target: { tag: 'a', name: 'Reset App State', path: 'a#reset_sidebar_link < nav.bm_item_list' } },
  { seq: 107, kind: 'click', ts: T0 + 51000, page: { url: 'https://www.saucedemo.com/inventory.html' }, target: { tag: 'button', name: 'Add to cart', path: 'button#add-to-cart-sauce-labs-bike-light' } },
  { seq: 108, kind: 'change', ts: T0 + 63000, page: { url: 'https://www.saucedemo.com/inventory.html' }, target: { tag: 'select', name: 'Name (A to Z) Name (Z to A) Price (low to high) Price (high to low)', value: 'za', path: 'select:nth-of-type(1) < span:nth-of-type(1) < div:nth-of-type(1) < div:nth-of-type(2) < div#header_container' } },
  { seq: 109, kind: 'click', ts: T0 + 75000, page: { url: 'https://www.saucedemo.com/inventory.html' }, target: { tag: 'a', name: 'Twitter', path: 'a:nth-of-type(1) < li:nth-of-type(1) < ul:nth-of-type(1) < footer:nth-of-type(1) < div#page_wrapper' } },
  { seq: 110, kind: 'snap.mark', ts: T0 + 86000, page: { url: 'https://www.saucedemo.com/inventory.html', title: 'Swag Labs' }, snapshotId: 'snap-00103', why: 'manual-save', important: 1, sim: { decision: 'bypass-important' }, struct: { file: 'raw/blobs/struct/snap-00103.json', format: 'struct-v0.1' } },
  { seq: 111, kind: 'meta.seal', ts: T0 + 90000, reason: 'float-stop', count: 11 },
];

// 写文件
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'raw/blobs/struct'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'analysis'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'raw/timeline.ndjson'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(OUT, 'raw/blobs/struct/snap-00101.json'), JSON.stringify(mkStruct('snap-00101', T0 + 2400, withBurger)));
fs.writeFileSync(path.join(OUT, 'raw/blobs/struct/snap-00102.json'), JSON.stringify(mkStruct('snap-00102', T0 + 30900, withSidebar)));
fs.writeFileSync(path.join(OUT, 'raw/blobs/struct/snap-00103.json'), JSON.stringify(mkStruct('snap-00103', T0 + 86000, withBurger)));

// 最小 09 形态 analysis（供 extract-coverage 页面归属；页面身份 dg-001 = inventory）
const members = [103, 105, 110].map(seq => ({ seq, ts: T0 + (seq - 103) * 1000 + 2400, why: seq === 105 ? 'dom-change-menu-open' : (seq === 110 ? 'manual-save' : 'nav'), important: seq !== 103, simToRep: seq === 103 ? null : 0.93, slimmed: false, staleContent: 0 }));
fs.writeFileSync(path.join(OUT, 'analysis/snapshots.json'), JSON.stringify({
  v: 1, kind: 'b-archive.snapshots', runId: DELTA_RUNID,
  params: { identTh: 0.92, carrierNote: '合成会话：手工对齐的最小身份组，仅作演示' },
  greyZone: [],
  groups: [{ id: 'dg-001', repSeq: 103, path: '/inventory.html', title: 'Swag Labs', dialogOpen: false, occurrences: 3, firstTs: T0 + 2400, lastTs: T0 + 86000, members }],
}, null, 1));
fs.writeFileSync(path.join(OUT, 'analysis/pages.json'), JSON.stringify({
  v: 1, kind: 'b-archive.pages', runId: DELTA_RUNID,
  pages: [{ id: 'dg-001', category: 'module', homeCandidate: false, homeBy: [], repSnapSeq: 103, path: '/inventory.html', title: 'Swag Labs', occurrences: 1, returns: 0, overlayOn: [], inSources: [], outTargets: [], evidence: [103, 105, 110] }],
}, null, 1));
console.log('delta run written to', OUT);
