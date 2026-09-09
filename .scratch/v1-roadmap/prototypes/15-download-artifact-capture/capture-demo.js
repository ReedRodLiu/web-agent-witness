'use strict';
/**
 * 工单 15 采集/记录脚本（throwaway 原型；不写 V1 框架）
 *
 * - 引用 07 的 playwright（绝对路径 require）
 * - 复用 13 的 capture-time 规则引擎 suppressUrl（下载 URL 鉴权参数阻断）
 * - 复用 10 的 rules-draft.json（文件名身份类掩码预览，本地 redact-filename）
 * - 合成带全局 seq 的 timeline.ndjson（满足 01 信封 + 14 的 seqIndex 判据）
 * - 对每个下载写 download.record（state: started/finished/canceled/failed/interrupted/blocked）
 * - 文件保存策略实验：完整落盘耗时 / sha256 耗时 / 魔数嗅探耗时 / 文本头部采样
 *
 * 运行：node capture-demo.js
 * 产物：out/raw/timeline.ndjson, out/raw/blobs/download/*, out/experiments/*.json
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---- 依赖（均为只读引用既有原型，不修改）----
const PW_PATH = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/07-dom-semantic-format/node_modules/playwright';
const { chromium } = require(PW_PATH);
const { suppressUrl } = require('D:/development/网页采集/.scratch/v1-roadmap/prototypes/13-capture-time-suppression/rules-capture-time.js');
const { redactFilename } = require('./redact-filename');
const { start: startServer, DEMO } = require('./range-server');

const OUT = path.join(__dirname, 'out');
const RAW = path.join(OUT, 'raw');
const BLOB_DL = path.join(RAW, 'blobs', 'download');
fs.mkdirSync(BLOB_DL, { recursive: true });
fs.mkdirSync(path.join(OUT, 'experiments'), { recursive: true });

const TL_PATH = path.join(RAW, 'timeline.ndjson');
const tlStream = fs.createWriteStream(TL_PATH, { flags: 'w', encoding: 'utf8' });

let SEQ = 0;
function emit(kind, fields) {
  SEQ += 1;
  const env = {
    v: 1,
    seq: SEQ,
    kind,
    ts: Date.now(),
    recv: Date.now(),
  };
  const line = Object.assign(env, fields);
  tlStream.write(JSON.stringify(line) + '\n');
  return line;
}

function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(p);
    s.on('data', (d) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

function magicHex(p, n = 16) {
  const fd = fs.openSync(p, 'r');
  const buf = Buffer.alloc(n);
  fs.readSync(fd, buf, 0, n, 0);
  fs.closeSync(fd);
  return buf.toString('hex');
}

function sniffTextHead(p, n = 256) {
  const fd = fs.openSync(p, 'r');
  const buf = Buffer.alloc(Math.min(n, fs.fstatSync(fd).size));
  fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);
  return buf.toString('utf8').replace(/\r?\n/g, ' ').slice(0, n);
}

// ===== 全局监听状态 =====
const netReqByUrl = new Map();   // suppressedUrl -> {seq, resourceType, method}
let lastActionSeq = null;
const quotaRows = [];
const scenarioFacts = [];

async function main() {
  const { server, base } = await startServer();
  console.log('[server] ' + base);

  // 优先用系统 Edge（channel msedge）以跳过 170MB 浏览器下载；失败再退回 playwright 自带 chromium
  let browser, launchMode;
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    launchMode = 'msedge(channel)';
  } catch (e) {
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    launchMode = 'bundled-chromium';
  }
  console.log('[launch] ' + launchMode + '  version=' + (await browser.version())); // 沙箱无显示器，headful 不可行；如实记录局限
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();

  // ---- 网络监听（Q2：下载对应的请求长什么样）----
  context.on('request', (req) => {
    const sup = suppressUrl(req.url());
    const ln = emit('net.request', {
      page: { url: sup },                 // page.url 同样过 capture-time 阻断，避免 token 明文落盘
      url: sup,
      method: req.method(),
      resourceType: req.resourceType(),
      byActionSeq: lastActionSeq,
    });
    netReqByUrl.set(sup, { seq: ln.seq, resourceType: req.resourceType(), method: req.method() });
  });
  context.on('response', async (resp) => {
    // 注意 Playwright 1.63 已知坑：response.headersArray() 返回 Promise，需 await
    const headers = await resp.headersArray().catch(() => []);
    const contentType = (headers.find((h) => h.name.toLowerCase() === 'content-type') || {}).value || '';
    const cd = (headers.find((h) => h.name.toLowerCase() === 'content-disposition') || {}).value || '';
    emit('net.response', {
      page: { url: suppressUrl(resp.url()) },
      url: suppressUrl(resp.url()),
      status: resp.status(),
      resourceType: resp.request().resourceType(),
      hasContentDisposition: !!cd,
      contentType,
    });
  });
  context.on('requestfinished', (req) => {
    emit('net.requestfinished', { page: { url: suppressUrl(req.url()) }, url: suppressUrl(req.url()) });
  });
  context.on('requestfailed', (req) => {
    emit('net.requestfailed', {
      page: { url: suppressUrl(req.url()) },
      url: suppressUrl(req.url()),
      failureText: req.failure() ? req.failure().errorText : null,
      byActionSeq: lastActionSeq,
    });
  });

  // ---- 下载监听（Q1：page/context 两种挂载点都试，记录哪个触发）----
  let pageLevelFired = false;
  page.on('download', () => { pageLevelFired = true; });
  const ctxDownloads = [];
  context.on('download', (download) => ctxDownloads.push(download));

  function detectSourceType(rawUrl, method) {
    if (rawUrl.startsWith('blob:')) return 'a-download-blob';
    if (method === 'POST') return 'form-submit';
    if (/[?&](token|signature|sign|secret|auth)=/i.test(rawUrl)) return 'token-url';
    return 'content-disposition';
  }

  async function handleDownload(download, scenarioName) {
    const t0 = Date.now();
    const rawUrl = download.url();
    const supUrl = suppressUrl(rawUrl);
    const sug = download.suggestedFilename();
    const redName = redactFilename(sug);
    const reqInfo = netReqByUrl.get(supUrl);
    const sourceType = detectSourceType(rawUrl, reqInfo ? reqInfo.method : null);
    const dlId = 'dl-' + SEQ + '-' + scenarioName;

    const started = emit('download.record', {
      downloadId: dlId,
      page: { url: supUrl },
      url: supUrl,
      suggestedFilename: sug,
      suggestedFilenameRedacted: redName,
      sourceType,
      triggerSeq: lastActionSeq,
      requestSeq: reqInfo ? reqInfo.seq : null,
      requestResourceType: reqInfo ? reqInfo.resourceType : null,
      state: 'started',
    });

    try {
      const p = await download.path();
      const stat = fs.statSync(p);
      const magic = magicHex(p, 16);
      const tWrite = Date.now() - t0;
      emit('download.record', {
        downloadId: dlId,
        page: { url: supUrl },
        url: supUrl,
        size: stat.size,
        magicBytes: magic,
        tBrowserWriteMs: tWrite,
        state: 'finished',
        follows: started.seq,
      });
      return { dlId, path: p, size: stat.size, magic, tWrite, supUrl, sug, redName, sourceType };
    } catch (e) {
      const msg = String(e && e.message || e);
      const state = /cancel/i.test(msg) ? 'canceled'
        : /(context|page|closed|browser)/i.test(msg) ? 'interrupted'
        : 'failed';
      emit('download.record', {
        downloadId: dlId,
        page: { url: supUrl },
        url: supUrl,
        state,
        error: msg.slice(0, 200),
        follows: started.seq,
      });
      return { dlId, error: msg, state, supUrl, sug, redName, sourceType };
    }
  }

  // 辅助：点一个链接并等待下载处理完成
  async function clickAndCapture(selector, scenarioName, opts) {
    opts = opts || {};
    const clickPromise = page.click(selector);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: opts.timeout || 60000 }),
      clickPromise,
    ]);
    return handleDownload(download, scenarioName);
  }

  // 辅助：回首页并把「带 token 下载」链接改到指定 size，得到真实可点的链接
  async function prepTokenLink(size, ext) {
    await page.goto(base + '/');
    const u = base + '/dl/token?token=' + DEMO.token + '&size=' + (size || '10k') + '&ext=' + (ext || 'xlsx');
    await page.evaluate((link) => { document.getElementById('a-token').setAttribute('href', link); }, u);
    return u;
  }

  // ===== meta.session 首行 =====
  emit('meta.session', {
    page: { url: base },
    runId: 'run-DEMO-15-prototype',
    target: base,
    note: '工单15 throwaway 原型：下载行为与产出文件记录实验',
    playwright: require(PW_PATH + '/package.json').version,
  });

  // ---------- 场景 1：Content-Disposition 附件（10k）----------
  await page.goto(base + '/');
  lastActionSeq = emit('action.click', { page: { url: base + '/' }, target: { tag: 'a', id: 'a-attach' }, value: 'Content-Disposition 附件' }).seq;
  const r1 = await clickAndCapture('#a-attach', 'attachment-10k');
  scenarioFacts.push({ scenario: 'attachment-10k', observed: r1 });

  // ---------- 场景 2：<a download> blob ----------
  await page.goto(base + '/dl/blob');
  lastActionSeq = emit('action.click', { page: { url: base + '/dl/blob' }, target: { tag: 'button', id: 'b-blob' }, value: '<a download> blob' }).seq;
  const r2 = await clickAndCapture('#b-blob', 'blob');
  scenarioFacts.push({ scenario: 'blob', observed: r2 });

  // ---------- 场景 3：表单提交触发的导出 ----------
  await page.goto(base + '/dl/form');
  lastActionSeq = emit('action.click', { page: { url: base + '/dl/form' }, target: { tag: 'button', id: 'b-form', form: 'f-export' }, value: '表单提交导出' }).seq;
  const r3 = await clickAndCapture('#b-form', 'form-submit');
  scenarioFacts.push({ scenario: 'form-submit', observed: r3 });

  // ---------- 场景 4：带 ?token= 鉴权参数的下载（零明文断言对象）----------
  await page.goto(base + '/');
  lastActionSeq = emit('action.click', { page: { url: base + '/' }, target: { tag: 'a', id: 'a-token' }, value: '带token下载' }).seq;
  const r4 = await clickAndCapture('#a-token', 'token-url');
  scenarioFacts.push({ scenario: 'token-url', observed: r4 });

  // ---------- 配额实验：10k / 5m / 200m（完整落盘 vs 校验和+嗅探 实测）----------
  for (const size of ['10k', '5m', '200m']) {
    await prepTokenLink(size, 'xlsx');
    lastActionSeq = emit('action.click', { page: { url: base + '/dl/token' }, target: { tag: 'a', id: 'a-token' }, value: '配额-' + size }).seq;
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 }),
      page.click('#a-token'),
    ]);
    const info = await handleDownload(download, 'quota-' + size);
    if (info.path) {
      // 完整落盘（copy 到 blobs/download）
      const dest = path.join(BLOB_DL, `quota-${size}.bin`);
      const tCopy0 = Date.now();
      fs.copyFileSync(info.path, dest);
      const tCopy = Date.now() - tCopy0;
      // 完整 sha256
      const tSha0 = Date.now();
      const sha = await sha256File(info.path);
      const tSha = Date.now() - tSha0;
      // 魔数嗅探（已含在 handleDownload）
      // 文本头部采样（演示 csv/json/xml 适用）：读前 256B
      const head = sniffTextHead(info.path, 256);
      quotaRows.push({
        scenario: 'quota-' + size,
        bytes: info.size,
        tBrowserWriteMs: info.tWrite,
        tFullCopyMs: tCopy,
        tSha256Ms: tSha,
        sha256: sha.slice(0, 16) + '…',
        magicBytes: info.magic,
        textHeadSample: head.slice(0, 60),
        savedTo: dest,
      });
    }
  }

  // ---------- 失败/异常 1：用户取消 ----------
  await prepTokenLink('5m', 'xlsx');
  lastActionSeq = emit('action.click', { page: { url: base + '/dl/token' }, target: { tag: 'a', id: 'a-token' }, value: '取消下载' }).seq;
  {
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60000 }),
      page.click('#a-token'),
    ]);
    await download.cancel();
    const info = await handleDownload(download, 'user-cancel');
    scenarioFacts.push({ scenario: 'user-cancel', observed: info });
  }

  // ---------- 失败/异常 2：下载到一半关窗 ----------
  // Playwright 下载属于「上下文」而非「页面」——仅关单个页面不会中断下载；
  // 真实「关窗/关浏览器」= 关闭整个上下文，下载才被中断（实测）。故用独立上下文演示。
  {
    const ctx2 = await browser.newContext({ acceptDownloads: true });
    const p2 = await ctx2.newPage();
    const u = base + '/dl/token?token=' + DEMO.token + '&size=200m&ext=xlsx&slow=1';
    lastActionSeq = emit('action.nav', { page: { url: suppressUrl(u) }, value: '关窗中断(关闭上下文)' }).seq;
    const waitDl = p2.waitForEvent('download', { timeout: 120000 });
    p2.goto(u).catch(() => {}); // 期望抛 "Download is starting"，忽略；download 事件仍会触发
    const download = await waitDl;
    // 下载进行中关闭整个上下文（关窗/关浏览器）→ 下载被中断
    await ctx2.close().catch(() => {});
    const info = await handleDownload(download, 'window-close');
    scenarioFacts.push({ scenario: 'window-close', observed: info });
  }

  // ---------- 失败/异常 3：浏览器拦截（无 Content-Disposition / route abort）----------
  {
    // 3a：浏览器不视为下载（无 CD 的普通页面被导航打开，应无 download 事件）
    await page.goto(base + '/dl/blocked-by-browser');
    lastActionSeq = emit('action.nav', { page: { url: base + '/dl/blocked-by-browser' }, value: '浏览器拦截(无CD页面)' }).seq;
    let noCdFired = false;
    try {
      await page.waitForEvent('download', { timeout: 3000 });
      noCdFired = true;
    } catch { /* 超时=无下载事件，符合预期 */ }

    // 3b：真正下载请求被 route abort 拦截
    await page.goto(base + '/');
    await page.route('**/dl/attachment*', (route) => route.abort());
    lastActionSeq = emit('action.click', { page: { url: base + '/' }, target: { tag: 'a', id: 'a-attach' }, value: '浏览器拦截(abort)' }).seq;
    let abortFired = false;
    try {
      const [d] = await Promise.all([
        page.waitForEvent('download', { timeout: 5000 }),
        page.click('#a-attach'),
      ]);
      abortFired = true;
      await handleDownload(d, 'browser-blocked-abort').catch(() => {});
    } catch { /* 无下载事件，被拦 */ }
    scenarioFacts.push({
      scenario: 'browser-blocked',
      observed: { noCdPageProducedDownload: !noCdFired, abortRouteProducedDownload: abortFired },
    });
  }

  // ---------- 失败/异常 4：磁盘写入失败（归档步落盘失败，如实模拟）----------
  await prepTokenLink('10k', 'xlsx');
  lastActionSeq = emit('action.click', { page: { url: base + '/dl/token' }, target: { tag: 'a', id: 'a-token' }, value: '磁盘写入失败' }).seq;
  {
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60000 }),
      page.click('#a-token'),
    ]);
    const info = await handleDownload(download, 'disk-write');
    let diskErr = null;
    if (info.path) {
      try {
        // 模拟归档落盘到不可写路径（沙箱无 Z: 盘 / 非法路径）
        fs.copyFileSync(info.path, 'Z:/__no_such_drive__/fail.bin');
      } catch (e) {
        diskErr = String(e.message || e).slice(0, 160);
      }
      // 同时演示「合法路径可正常落盘」作为对照
      const okDest = path.join(BLOB_DL, 'disk-write-control.bin');
      try { fs.copyFileSync(info.path, okDest); } catch {}
    }
    emit('download.record', {
      downloadId: (info.dlId || 'dl-disk') + '-archival',
      page: { url: info.supUrl },
      url: info.supUrl,
      state: 'failed',
      stage: 'archival',
      reason: 'disk-write',
      error: diskErr,
    });
    scenarioFacts.push({ scenario: 'disk-write', observed: { browserDownloadOk: !!info.path, archivalError: diskErr } });
  }

  // ---- page-level 监听是否触发（Q1 对比）----
  scenarioFacts.push({ scenario: 'listener-mount', pageLevelFired, contextLevelCount: ctxDownloads.length });

  // ---- seal 末行 ----
  emit('meta.seal', { reason: 'prototype-run-complete', downloadRecords: SEQ });

  await browser.close();
  server.close();
  tlStream.end();

  fs.writeFileSync(path.join(OUT, 'experiments', 'quota.json'), JSON.stringify(quotaRows, null, 2));
  fs.writeFileSync(path.join(OUT, 'experiments', 'scenarios.json'), JSON.stringify(scenarioFacts, null, 2));

  console.log('\n[done] timeline: ' + TL_PATH);
  console.log('[done] quota rows: ' + quotaRows.length + '  scenario facts: ' + scenarioFacts.length);
  console.log('[done] page-level download fired: ' + pageLevelFired + '  context-level downloads: ' + ctxDownloads.length);
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
