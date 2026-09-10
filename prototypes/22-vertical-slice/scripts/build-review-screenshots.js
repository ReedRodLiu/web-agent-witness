/**
 * build-review-screenshots.js — 工单22「人工审阅截图包」生成器（只读验证工具，不改任何被测产物）
 *
 * 目的：把 Ticket 22 遗留的「人工目视」项做成可直接看的对比截图——
 *   左：档案原件（被测产物 out/<run>/raw/blobs/shot/*.png，即盲读包里的截图）
 *   右：浏览器现场复现（用同一份靶场 target/server.js 实时渲染）
 * 并逐张标注「检查要点」，供用户最终审阅。
 *
 * 用法：node scripts/build-review-screenshots.js <runId>
 * 输出：out/_review-pack/  （REVIEW.html + card-*.png 审阅卡 + live/ 现场图）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');

const RUN_ID = process.argv[2] || 'run-2026-09-10T12-16-36-974a';
const OUT_ROOT = 'D:/development/网页采集/out';
const RUN_DIR = path.join(OUT_ROOT, RUN_ID);
const PACK = path.join(OUT_ROOT, '_review-pack');
const LIVE = path.join(PACK, 'live');
const SHOTS = path.join(RUN_DIR, 'raw', 'blobs', 'shot');

const PROTOS = path.join(__dirname, '..', '..', '..', '.scratch', 'v1-roadmap', 'prototypes');
const { chromium } = require(path.join(PROTOS, '07-dom-semantic-format', 'node_modules', 'playwright'));
const { startTarget, DEMO } = require('../target/server.js');
// 采集器悬浮控件与注入胶水（与档案采集时同一份资产，只读复用）——现场复现需一并注入，
// 否则卡片 08/09 的「采集控件面板」不会出现，对照失真。
const { buildGlue } = require(path.join(PROTOS, '01-action-capture', 'capture.js'));
const { buildFloatUi } = require(path.join(PROTOS, '05-launch-stop-interactions', 'src', 'float-ui-injection.js'));

const VIEW = { width: 1914, height: 946 };   // ≈ 档案截图 3828×1892 @2x
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 档案快照元数据（从 timeline 读，确保与实际一致）----
function readSnapMeta() {
  const lines = fs.readFileSync(path.join(RUN_DIR, 'raw', 'timeline.ndjson'), 'utf8')
    .split('\n').filter(Boolean).map((x) => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean);
  return lines.filter((o) => o.kind === 'snap.mark').map((o) => ({
    seq: o.seq, id: o.snapshotId, why: o.why, important: o.important, ts: o.ts,
    title: (o.page && o.page.title) || '', url: (o.page && o.page.url) || '',
    file: o.shot && o.shot.file ? path.basename(o.shot.file) : null,
  }));
}

// ---- 档案 shot 文件名可能因 19 结果态机制重写（编号比 snapshotId 错位 1）：
// 优先取 snapshotId.png；否则退回「该 run 内实际存在的 .png」，按 snap.mark 时间序对齐。----
function resolveArchiveFile(meta, files) {
  // 返回 Map: snap.mark.seq -> 实际文件名
  const used = new Set();
  const bySeq = new Map();
  // 第一遍：精确名（含 shot.ref 里给的名字）
  for (const m of meta) {
    const want = m.file || (m.id + '.png');
    if (files.includes(want)) { bySeq.set(m.seq, want); used.add(want); }
  }
  // 第二遍：未命中的，取「尚未占用、编号最接近」的落盘文件
  const nums = (f) => { const m = /(\d+)\.png$/.exec(f); return m ? parseInt(m[1], 10) : -1; };
  for (const m of meta) {
    if (bySeq.has(m.seq)) continue;
    const idNum = nums(m.id + '.png');
    const cands = files.filter((f) => !used.has(f)).sort((a, b) => Math.abs(nums(a) - idNum) - Math.abs(nums(b) - idNum));
    if (cands.length) { bySeq.set(m.seq, cands[0]); used.add(cands[0]); }
  }
  return bySeq;
}

async function main() {
  if (!fs.existsSync(SHOTS)) { console.error('找不到档案截图目录：' + SHOTS); process.exit(2); }
  fs.mkdirSync(LIVE, { recursive: true });
  const shotFiles = fs.readdirSync(SHOTS).sort();
  const meta = readSnapMeta();

  // ---------- 1) 浏览器现场复现 ----------
  const target = await startTarget();
  const base = target.mainBase;
  // 占位 collector：悬浮控件点击时会把事件 POST 到这里；本脚本只做画面复现，忽略内容
  const collector = http.createServer((req, res) => { res.writeHead(204); res.end(); });
  await new Promise((r) => collector.listen(0, '127.0.0.1', r));
  const collectorUrl = 'http://127.0.0.1:' + collector.address().port + '/ac';

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2 });
  await ctx.addInitScript(buildGlue(collectorUrl));
  await ctx.addInitScript(buildFloatUi(collectorUrl));
  const page = await ctx.newPage();
  const live = {};
  const shot = async (name) => { const p = path.join(LIVE, name + '.png'); await page.screenshot({ path: p }); live[name] = p; console.log('  live ' + name); };
  const step = async (fn, label) => { try { await fn(); } catch (e) { console.log('  [warn] ' + label + ': ' + String(e && e.message || e).slice(0, 100)); } };

  console.log('[live] 复现主靶场十步…');
  await step(async () => { await page.goto(base + 'login', { waitUntil: 'domcontentloaded' }); await sleep(1200); await shot('01-login'); }, 'login');
  await step(async () => {
    await page.fill('#username', DEMO.username); await page.fill('#password', DEMO.password);
    await page.click('#btn-login'); await sleep(2000); await shot('02-home');
  }, 'home');
  await step(async () => { await page.click('.menu-item[data-route="/query"]'); await sleep(1500); await shot('03-query-empty'); }, 'query-empty');
  await step(async () => {
    await page.fill('#q-order', DEMO.orderNo32); await page.fill('#q-customer', '张三丰');
    await page.click('#btn-query'); await sleep(1800); await shot('04-query-result');
  }, 'query-result');
  await step(async () => { await page.click('#tbl tbody tr.clickable'); await sleep(1200); await shot('05-dialog-open'); }, 'dialog-open');
  await step(async () => { await page.click('#dlg-close'); await sleep(1000); await shot('06-dialog-close'); }, 'dialog-close');
  await step(async () => {
    await page.click('.menu-item[data-route="/"]'); await sleep(1200);
    const sum = page.locator('details summary'); if (await sum.count()) await sum.first().click();
    await sleep(1000); await shot('07-expand');
  }, 'expand');
  // 采集控件面板：已展开则不再点 tab（再点会收起）
  const panelOpen = () => page.evaluate(() => {
    const p = document.querySelector('#ac-float .ac-panel');
    if (!p) return false;
    const s = getComputedStyle(p);
    return s.display !== 'none' && s.visibility !== 'hidden' && p.style.display !== 'none';
  });
  const openPanel = async () => {
    if (!(await panelOpen())) { const tab = page.locator('#ac-float .ac-tab'); if (await tab.count()) await tab.click(); await sleep(500); }
  };
  await step(async () => {
    await openPanel();
    const save = page.locator('#ac-float [data-act="save"]'); if (await save.count()) await save.click();
    await sleep(1200); await openPanel(); await shot('08-manualsave');
  }, 'manualsave');
  await step(async () => {
    await openPanel();
    const note = page.locator('#ac-float [data-act="note"]'); if (await note.count()) await note.click();
    await sleep(400);
    const ta = page.locator('#ac-float textarea'); if (await ta.count()) await ta.fill('这是一条 DEMO 业务备注：核对订单 ' + DEMO.orderNo32);
    await sleep(500); await shot('09-final');
  }, 'final');

  await browser.close();
  target.mainServer.close(); target.iframeServer.close();
  collector.close();

  // ---------- 2) 组装审阅卡 ----------
  // 卡片按「快照语义」定义（不写死文件名，换 run 也能用）；实际文件名从本 run 的 timeline 解析。
  // pick: 在该 why 的多张快照里选第几张（默认第一张）。
  const fileBySeq = resolveArchiveFile(meta, shotFiles);
  const pick = (why, n = 0) => {
    const hits = meta.filter((m) => (why.startsWith('!') ? m.why !== why.slice(1) : m.why === why));
    const m = hits[Math.min(n, hits.length - 1)];
    if (!m) return null;
    return { seq: m.seq, id: m.id, file: fileBySeq.get(m.seq) || (m.id + '.png'), why: m.why, important: m.important };
  };
  const cardDefs = [
    { n: '01', title: '起始页 / 登录页', liveKey: '01-login', a: pick('nav'),
      points: ['是一张居中的登录卡片（标题「DEMO 业务平台登录」）', '含 用户名、密码、登录 三个控件', '页面无任何业务数据（符合"起始页"）', '画面不是黑屏 / 不是空白 / 不是别的页面'] },
    { n: '02', title: '工作台首页', liveKey: '02-home', a: (() => { const a = meta.filter(m => m.why === 'nav' && /\/$/.test(m.url)); return a[0] ? { seq: a[0].seq, id: a[0].id, file: fileBySeq.get(a[0].seq) } : pick('nav', 1); })(),
      points: ['左侧菜单栏：首页看板 / 业务查询 / 关于', '顶部两个 Tab：视图一 / 视图二', '一张柱状图（canvas 图表）', '一条「实时推送（SSE 演示）」折叠条', '右下角有一个小的采集控件（折叠态圆点）'] },
    { n: '03', title: '业务查询 · 空表（重要态 route）', liveKey: '03-query-empty', a: pick('route'),
      points: ['查询表单：订单号 / 客户 / 区域 / 查询 / 导出', '订单号框内有 32 位单号', '表格为空，提示「请点击查询加载数据」', '这是点了左侧菜单进入查询页后的状态'] },
    { n: '04', title: '查询结果（结果态 after-response）', liveKey: '04-query-result', a: pick('after-response'),
      points: ['表格出现了数据行（张三丰 / 李思思 / 王五）', '能看到 金额、区域 列的值', '与上一张「空表」对比 → 证明查询后表格刷新被拍到了（不是靠"没拍到就标注"）'] },
    { n: '05', title: '订单详情弹窗（重要态 dialog-open）', liveKey: '05-dialog-open', a: pick('dialog-open'),
      points: ['弹出「订单详情」弹窗，含 订单号/客户/金额/区域 四行', '有「关闭」按钮', '弹窗背后有灰色遮罩，且底层列表仍可见', '画面确实是一个"弹窗打开"的状态'] },
    { n: '06', title: '弹窗关闭后（重要态 dialog-close）', liveKey: '06-dialog-close', a: pick('dialog-close'),
      points: ['弹窗已消失', '回到查询结果列表页', '与上一张「弹窗开」对比 → 开/关两个状态都被单独记录'] },
    { n: '07', title: '折叠面板展开（重要态 expand-open）', liveKey: '07-expand', a: pick('expand-open'),
      points: ['「实时推送（SSE 演示）」面板处于展开状态', '能看到推送内容（"收到推送…"一行）', '证明"展开"这个重要态被拍到了'] },
    { n: '08', title: '手动保存（重要态 manual-save）', liveKey: '08-manualsave', a: pick('manual-save'),
      points: ['画面是当时所在页面（工作台）', '右下采集控件面板处于展开状态', '无弹窗 / 无错位 / 无半渲染'],
      note: '★ 注意：本 run 手动保存快照的 snapshotId 与落盘文件名可能错位 1（19 结果态机制所致，如 snapshotId snap-00092 ↔ 落盘 snap-00091.png）。画面内容对应 seq 见卡片标题；此编号错位属待确认 minor 项。' },
    { n: '09', title: '结束前最后一屏（会话末张快照）', liveKey: '09-final', a: (() => { const m = meta[meta.length - 1]; return m ? { seq: m.seq, id: m.id, file: fileBySeq.get(m.seq), why: m.why } : null; })(),
      points: ['画面是工作台（会话结束前的位置）', '右下采集控件面板可见（含备注输入框）', '这是会话最后一张快照，画面完整、非黑屏'] },
  ];
  const cards = cardDefs.map((c) => ({
    n: c.n, title: c.title, liveKey: c.liveKey, points: c.points, note: c.note,
    archive: (c.a && c.a.file) || null,
    why: (c.a && c.a.why) || '?', seq: (c.a && c.a.seq) || '?', id: (c.a && c.a.id) || '?',
  }));

  // 复制档案原件到包内
  const files = {};
  for (const c of cards) {
    const dst = path.join(PACK, 'a-' + c.n + '.png');
    const src = c.archive ? path.join(SHOTS, c.archive) : null;
    if (src && fs.existsSync(src)) { fs.copyFileSync(src, dst); files[c.n] = 'a-' + c.n + '.png'; }
    else { files[c.n] = null; console.log('  [warn] card ' + c.n + ' 未匹配到档案截图（why=' + c.why + ' seq=' + c.seq + '）'); }
  }
  // 现场图复制/引用（已在 live/，HTML 用相对路径 live/xx.png）

  // ---------- 3) HTML ----------
  const esc = (s) => String(s).replace(/[&<>]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[m]));
  const cardHtml = (c) => {
    const a = files[c.n] ? `<figure><img src="${files[c.n]}"><figcaption>档案原件 A 类（被测产物 raw/blobs/shot/${esc(c.archive)}）</figcaption></figure>` : '<figure class="miss">档案缺图</figure>';
    const l = c.liveKey ? `<figure><img src="live/${c.liveKey}.png"><figcaption>浏览器现场复现（实时渲染，用于对照）</figcaption></figure>` : '';
    return `<section class="card" id="card-${c.n}">
      <h2><span class="num">${c.n}</span> ${esc(c.title)} <span class="tag">why=${esc(c.why)}</span><span class="tag">seq=${c.seq}</span></h2>
      <div class="imgs">${a}${l}</div>
      <div class="pts"><b>请检查这些要点：</b><ul>${c.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>
      ${c.note ? `<div class="note">${esc(c.note)}</div>` : ''}
      <div class="verdict">审阅结论（请勾选）：&nbsp; ☐ 通过（画面真实、符合预期） &nbsp; ☐ 有问题：______________________</div>
    </section>`;
  };

  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<style>
  body{font-family:"Microsoft YaHei","Segoe UI",sans-serif;background:#eef1f5;margin:0;padding:24px;color:#1f2430}
  .intro{background:#fff;border-radius:12px;padding:20px 24px;margin-bottom:20px;box-shadow:0 2px 8px #0001;max-width:1820px}
  .intro h1{margin:0 0 8px;font-size:22px}
  .intro p{margin:6px 0;font-size:14px;line-height:1.7}
  .card{background:#fff;border-radius:12px;padding:18px 20px;margin:0 0 20px;box-shadow:0 2px 8px #0001;width:1820px}
  .card h2{font-size:18px;margin:0 0 12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .num{background:#2f6fed;color:#fff;border-radius:6px;padding:1px 9px;font-size:15px}
  .tag{font-size:12px;background:#eef2fa;color:#2f6fed;border:1px solid #cdddff;border-radius:20px;padding:2px 10px;font-weight:400}
  .imgs{display:flex;gap:16px}
  figure{margin:0;flex:1;min-width:0}
  figure img{width:100%;border:1px solid #d5dbe5;border-radius:8px;display:block}
  figcaption{font-size:12px;color:#5b6678;padding:6px 2px}
  .pts{background:#f7f9fc;border-left:4px solid #2f6fed;border-radius:6px;padding:10px 14px;margin-top:12px;font-size:14px}
  .pts ul{margin:6px 0 0 18px;line-height:1.8}
  .note{margin-top:10px;background:#fff8e6;border-left:4px solid #e0a800;border-radius:6px;padding:8px 12px;font-size:13px;color:#7a5b00}
  .verdict{margin-top:12px;font-size:14px;color:#333;border-top:1px dashed #ccd;padding-top:10px}
  .foot{max-width:1820px;font-size:13px;color:#5b6678;background:#fff;border-radius:12px;padding:16px 20px}
</style></head><body>
  <div class="intro">
    <h1>Ticket 22 · 人工审阅截图包</h1>
    <p>被测档案：<b>${esc(RUN_ID)}</b>（第 4 轮主 run，A1–A12 机器断言全 PASS、外部 AI 盲读 0 实质偏差）。</p>
    <p>本包把唯一剩下的「人工目视」项做成对比图：<b>左边是档案里实际存下的截图（被测产物）</b>，<b>右边是用同一份靶场现场复现的画面</b>。请逐张比对——档案截图是否<b>真实反映了当时的页面</b>（非黑屏 / 非空白 / 非错位 / 非他时刻）。</p>
    <p>说明：右图由浏览器控制程序（Playwright 驱动 Edge）实时渲染，属 <b>Automated GUI rehearsal</b>，仅用于对照；左图才是被测档案。</p>
  </div>
  ${cards.map(cardHtml).join('\n')}
  <div class="foot">
    <b>总检要点（验收清单 §2.4 判据② / T1）：</b>≥3 张目视抽样须覆盖「起始页 + 一个重要态 + 结束前最后一屏」；本包 9 张已覆盖全部重要态，可全部比对。
    全部通过后，请把结论回填到 <code>out/${esc(RUN_ID)}/bundle/analysis/redaction/review-checklist.md</code> 的「复核结论」栏（截图不做自动脱敏，该台账是外发前的人工复核记录）。
  </div>
</body></html>`;
  fs.writeFileSync(path.join(PACK, 'REVIEW.html'), html, 'utf8');

  // ---------- 4) 逐卡截图 ----------
  const b2 = await chromium.launch({ channel: 'msedge', headless: true });
  const p2 = await b2.newPage({ viewport: { width: 1900, height: 1200 }, deviceScaleFactor: 1.5 });
  await p2.goto('file:///' + path.join(PACK, 'REVIEW.html').replace(/\\/g, '/'), { waitUntil: 'load' });
  await sleep(1500);
  const cardsOut = [];
  for (const c of cards) {
    const el = p2.locator('#card-' + c.n);
    if (await el.count()) {
      const f = path.join(PACK, `card-${c.n}-review.png`);
      await el.screenshot({ path: f });
      cardsOut.push(f);
      console.log('  card ' + c.n);
    }
  }
  // 说明卡 + 总检卡
  await p2.locator('.intro').screenshot({ path: path.join(PACK, 'card-00-intro.png') });
  await p2.locator('.foot').screenshot({ path: path.join(PACK, 'card-99-foot.png') });
  await b2.close();

  console.log('\n[ok] 审阅包已生成：' + PACK);
  console.log('  REVIEW.html（可整页浏览）');
  console.log('  card-00-intro.png … card-09-review.png（逐张审阅卡，建议直接看这些）');
  console.log('  live/（现场复现图）');
}

main().catch((e) => { console.error(e); process.exit(1); });
