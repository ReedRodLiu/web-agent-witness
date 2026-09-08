'use strict';
/**
 * 采集期高危秘密阻断 —— capture 通道原型（throwaway 验证，不写 V1 框架）
 *
 * 关键纪律（见 ADR-0002 / 工单 13）：
 *  - 我们**不改浏览器的实际请求**（「观察不改」纪律，02 定案），只改写「自己落盘的数据形态」。
 *    拦截点 = 我们自己的 capture writer 在「写 timeline 行 / 写 blob 之前」调用 rules-capture-time 引擎。
 *  - 因此不需要 CDP 层提前屏蔽（Network.setRequestInterception 之类）——浏览器照常发请求，
 *    我们只是不把秘密原值写进 raw/。
 *  - 所有秘密值为 DEMO_* 假值（fixtures.js），零真实凭证、不采内网、不上传。
 *
 * 修复记录（本执行子代理接手）：
 *  - Playwright 1.63 的 response.headersArray() 返回 Promise，必须 await 才能拿到 Set-Cookie；
 *    response.headers() 同步接口不含 set-cookie，导致响应头 Set-Cookie 整批丢失 → 已修。
 *  - requestfinished 的 body 读取是异步的，必须在 writeTimeline 前 await 所有挂起的写入 Promise，
 *    否则响应体行（含 respToken 等）会在落盘前被丢弃 → 已修（pendingWrites 收集）。
 *  - request.headers() 不暴露浏览器自动附加的 Cookie 头（Playwright 已知限制），
 *    请求侧 Cookie 改走 context.cookies() 通道捕获并抑制 → 已补。
 */

const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { chromium } = require(path.join(__dirname, '..', '07-dom-semantic-format', 'node_modules', 'playwright'));
const S = require('./rules-capture-time');
const F = require('./fixtures');

const OUT_DIR = path.join(__dirname, 'out', 'raw');
const PROFILE = path.join(__dirname, 'profile');

function resetOut() {
  fs.rmSync(path.join(__dirname, 'out'), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT_DIR, 'blobs', 'body'), { recursive: true });
  fs.mkdirSync(path.join(OUT_DIR, 'meta'), { recursive: true });
}

let seq = 0;
const timeline = [];
function appendRow(obj) {
  obj.v = 1;
  obj.seq = ++seq;
  timeline.push(obj);
}

function writeTimeline() {
  const lines = timeline.map((o) => JSON.stringify(o)).join('\n') + '\n';
  fs.writeFileSync(path.join(OUT_DIR, 'timeline.ndjson'), lines);
}

function writeBodyBlob(content, kind) {
  const h = crypto.createHash('sha256').update(content).digest('hex').slice(0, 8);
  const file = `body-${kind}-${h}.json`;
  fs.writeFileSync(path.join(OUT_DIR, 'blobs', 'body', file), content);
  return { file, sha256: h, size: Buffer.byteLength(content) };
}

// 把 Playwright 的 headersArray（Promise）收敛成小写键对象；多值头（如 set-cookie）用 "; " 拼接。
async function collectHeaders(r) {
  const arr = await r.headersArray();
  const out = {};
  for (const { name, value } of arr) {
    const k = name.toLowerCase();
    out[k] = out[k] ? out[k] + '; ' + value : value;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 本地靶场 HTTP 服务（已授权自建）
// ---------------------------------------------------------------------------
function buildPageHtml() {
  const s = F.SECRETS;
  const b = F.BUSINESS;
  // 注意：内联脚本里的假值属于「页面源码」，本原型默认不落盘 HTML（--also-dom 关），
  // 因此这些字面量不会进入 raw/。它们只驱动浏览器产生带秘密的网络事件。
  return `<!doctype html><html><head><meta charset="utf-8"><title>靶场</title></head><body>
  <form id="f">
    <input name="password" type="password" value="${s.password}">
    <input name="order_no" value="${b.orderNo}">
    <input name="customer" value="${b.customer}">
    <input name="amount" value="${b.amount}">
    <input name="note" value="${b.note}">
  </form>
  <script>
    const S = ${JSON.stringify(s)};
    const B = ${JSON.stringify(b)};
    (async () => {
      // 1) fetch 带 Authorization: Bearer <jwt> + X-Api-Key（Cookie 头是 forbidden header，浏览器会丢弃，
      //    故请求侧 Cookie 改由服务器 Set-Cookie 下发 + context.cookies() 通道演示）
      await fetch('/api/auth', {
        headers: {
          'Authorization': 'Bearer ' + S.jwtInAuthHeader,
          'X-Api-Key': S.apiKeyHeader
        }
      }).then(r => r.json()).catch(()=>{});

      // 2) URL query 带 token & signature
      await fetch('/api/data?token=' + S.tokenInQuery + '&signature=' + S.signatureInQuery).then(r=>r.json()).catch(()=>{});

      // 3) XHR POST 表单（含 password + 订单号等业务字段）-> 经 fetch 发 JSON body
      const payload = { password: B ? S.password : '', order_no: B.orderNo, customer: B.customer, amount: B.amount, note: B.note };
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/login');
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.send(JSON.stringify(payload));

      // 4) localStorage 写入 access_token
      localStorage.setItem('access_token', S.accessTokenStorage);

      // 5) console 打印一个 token
      console.log('debug token=' + S.consoleToken);
    })();
  </script></body></html>`;
}

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((q, res) => {
      if (q.method === 'POST' && q.url === '/login') {
        let body = '';
        q.on('data', (c) => (body += c));
        q.on('end', () => {
          // 响应体里回一个 token（演示响应 body 阻断）
          const resp = JSON.stringify({ ok: true, token: F.SECRETS.respToken, session: F.SECRETS.cookieSession });
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Set-Cookie': 'sessionid=' + F.SECRETS.cookieSession + '; Path=/; HttpOnly',
          });
          res.end(resp);
        });
        return;
      }
      if (q.url.startsWith('/api/auth')) {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Set-Cookie': 'sessionid=' + F.SECRETS.cookieSession + '; Path=/; HttpOnly',
        });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (q.url.startsWith('/api/data')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, list: [1, 2, 3] }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildPageHtml());
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

// ---------------------------------------------------------------------------
// capture 主流程
// ---------------------------------------------------------------------------
async function main() {
  resetOut();
  const srv = await startServer();
  const port = srv.address().port;
  const base = 'http://127.0.0.1:' + port;

  const ctx = await chromium.launchPersistentContext(PROFILE, { channel: 'msedge', headless: true });
  const page = ctx.pages()[0] || (await ctx.newPage());

  const pendingReq = new Map(); // request 对象 -> 部分记录 seq
  const pendingWrites = []; // 异步写入（response 头 / requestfinished body）的 Promise，writeTimeline 前统一 await

  // ---- 请求事件：在写盘「之前」用引擎改写 headers/url/postData（同步落盘） ----
  page.on('request', (r) => {
    const url = S.suppressUrl(r.url());
    const headers = S.suppressHeaders(r.headers());
    const postData = r.postData();
    let pd = postData;
    if (pd) {
      const ct = (r.headers()['content-type'] || '') + '';
      pd = S.suppressBody(pd, ct);
    }
    const rec = {
      kind: 'net.request',
      ts: Date.now(),
      page: { url: base + '/', title: '靶场' },
      method: r.method(),
      url,
      resourceType: r.resourceType(),
      headers,
    };
    if (pd) {
      const ref = writeBodyBlob(pd, 'req');
      rec.postDataRef = ref;
    }
    appendRow(rec);
    pendingReq.set(r, rec.seq);
  });

  // ---- 响应事件：await headersArray 拿 set-cookie，改写响应头后落盘 ----
  page.on('response', (r) => {
    pendingWrites.push(
      (async () => {
        const headers = S.suppressHeaders(await collectHeaders(r));
        appendRow({
          kind: 'net.response',
          ts: Date.now(),
          page: { url: base + '/' },
          status: r.status(),
          url: S.suppressUrl(r.url()),
          headers,
          for: pendingReq.get(r.request()) || null,
        });
      })()
    );
  });

  // ---- requestfinished：异步读 response.body() 并在写盘前改写（02 白名单 xhr/fetch） ----
  page.on('requestfinished', (r) => {
    const rt = r.resourceType();
    if (rt !== 'fetch' && rt !== 'xhr') return; // 02 白名单：仅 xhr/fetch
    pendingWrites.push(
      (async () => {
        try {
          const resp = await r.response(); // Playwright 1.63：request.response() 返回 Promise<Response>（旧版为同步对象）；可能 null 需判空
          if (!resp) return;
          const buf = await resp.body(); // 异步读盘前拦截点
          const ct = (await collectHeaders(resp))['content-type'] || 'application/octet-stream';
          const text = buf.toString('utf8');
          const suppressed = S.suppressBody(text, ct);
          const ref = writeBodyBlob(suppressed, 'resp');
          appendRow({
            kind: 'net.body',
            ts: Date.now(),
            page: { url: base + '/' },
            url: S.suppressUrl(r.url()),
            contentType: ct,
            for: pendingReq.get(r) || null,
            ref,
          });
        } catch (e) {
          /* body 读取失败不影响主流程 */
        }
      })()
    );
  });

  // ---- console 通道：自由文本 valueRules 兜底（通道依赖 16，本原型演示引擎） ----
  page.on('console', (msg) => {
    const txt = S.applyValueRules(msg.text(), { medium: 'console' });
    appendRow({ kind: 'console.log', ts: Date.now(), page: { url: base + '/' }, text: txt });
  });

  await page.goto(base + '/');
  await new Promise((r) => setTimeout(r, 1200)); // 等异步 fetch/xhr 完成 + requestfinished body 读取

  // 确保所有异步响应头 / 响应体写入完成后再落 timeline
  await Promise.all(pendingWrites);

  // ---- Storage 通道：读取 localStorage 后应用引擎（通道依赖 16，接口预留） ----
  const ls = await page.evaluate(() => {
    const o = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      o[k] = localStorage.getItem(k);
    }
    return o;
  });
  const lsSuppressed = S.suppressStorage(ls);
  appendRow({ kind: 'storage.set', ts: Date.now(), page: { url: base + '/' }, map: lsSuppressed });

  // ---- 请求侧 Cookie 通道：Playwright 的 request.headers() 不暴露浏览器自动附加的 Cookie 头，
  //      改走 context.cookies() 读取并抑制（演示 KR02 对 cookie 值的逐值 hash） ----
  const cookies = await ctx.cookies();
  if (cookies && cookies.length) {
    const cookieHeader = cookies.map((c) => c.name + '=' + c.value).join('; ');
    const cookieSuppressed = S.suppressHeaders({ cookie: cookieHeader }).cookie;
    appendRow({
      kind: 'net.cookie',
      ts: Date.now(),
      page: { url: base + '/' },
      cookie: cookieSuppressed,
      count: cookies.length,
    });
  }

  // ---- action.submit.fields：密码已掩码，其余按键名 + 形态（演示 action 通道） ----
  const formFields = {
    password: F.SECRETS.password,
    order_no: F.BUSINESS.orderNo,
    customer: F.BUSINESS.customer,
    amount: F.BUSINESS.amount,
    note: F.BUSINESS.note,
  };
  const fieldsSuppressed = S.suppressActionFields(formFields);
  appendRow({ kind: 'action.submit', ts: Date.now(), page: { url: base + '/' }, fields: fieldsSuppressed });

  writeTimeline();
  // 简洁 meta（非时钟校准样本，仅标记本次原型 run 的拦截次数）
  fs.writeFileSync(
    path.join(OUT_DIR, 'meta', 'capture-note.json'),
    JSON.stringify({ note: 'capture-time secret suppression 原型产出', ruleCount: S._ruleCount, seq }, null, 2)
  );

  await ctx.close();
  srv.close();
  console.log('[capture] done. rows=' + seq + ' out=' + OUT_DIR);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
