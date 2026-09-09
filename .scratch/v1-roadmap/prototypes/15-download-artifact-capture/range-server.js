'use strict';
/**
 * 本地靶场 mock server（工单 15 原型，只读依赖 10/13，不写 V1 框架）
 *
 * 全部为假值（DEMO_* 前缀），不引入真实凭证、不采内网。
 * 构造四类下载触发：
 *   1) Content-Disposition 附件       GET  /dl/attachment?size=&ext=&token=
 *   2) <a download> blob              GET  /dl/blob           （页面内 JS 造 blob 后点锚）
 *   3) 表单提交触发的导出             POST /dl/form-export    （由 /dl/form 页按钮 submit）
 *   4) 带 ?token= 鉴权参数的下载链接  GET  /dl/token?token=&size=
 * 另含三档大小（10k/5m/200m）、文本采样内容（csv/json/xml）、失败/异常触发端点。
 */

const http = require('http');
const url = require('url');

// ---- 假值（DEMO_* 前缀，全部合成）----
const DEMO = {
  token: 'DEMO_SECRET_TOKEN_XYZ789',     // 下载鉴权参数，必须 capture-time 阻断
  signature: 'DEMO_SIGN_abcdef0123456789',
  phone: '13800001234',                  // 文件名内业务标识，走 10 值规则掩码
  filenameBase: 'DEMO_暴雨预警_13800001234_2026',
};

function sizeToBytes(s) {
  if (!s) return 10 * 1024;
  const m = /^(\d+(?:\.\d+)?)\s*(k|m|g)?$/i.exec(s.trim());
  if (!m) return 10 * 1024;
  const n = parseFloat(m[1]);
  const u = (m[2] || 'k').toLowerCase();
  const mult = u === 'g' ? 1024 ** 3 : u === 'm' ? 1024 ** 2 : 1024;
  return Math.max(0, Math.floor(n * mult));
}

// 文件类型 → 魔数前导（供嗅探实验）
function magicFor(ext, text) {
  if (text) {
    if (ext === 'json') return Buffer.from('{"DEMO_KEY":"DEMO_VAL","rows":[');
    if (ext === 'xml') return Buffer.from('<?xml version="1.0" encoding="UTF-8"?><DEMO>');
    return Buffer.from('DEMO_COL1,DEMO_COL2,DEMO_COL3\n'); // csv 默认
  }
  if (ext === 'xlsx') return Buffer.from('PK\x03\x04');   // zip 容器魔数
  if (ext === 'pdf') return Buffer.from('%PDF-1.4');
  return Buffer.from([0x00, 0x01, 0x02, 0x03]);           // 纯二进制
}

function fillTextRow(ext) {
  if (ext === 'json') return Buffer.from('{"id":"DEMO","v":1},');
  if (ext === 'xml') return Buffer.from('<row id="DEMO"/>');
  return Buffer.from('DEMO_ROW,DEMO_VAL,DEMO_TXT\n');
}

async function sendBody(res, total, ext, text, slow) {
  const head = magicFor(ext, text);
  res.write(head);
  let remaining = total - head.length;
  if (remaining < 0) remaining = 0;
  const delay = slow ? 40 : 0; // 每 1MB 块休眠 40ms，用于「关窗中断」场景拉长下载
  if (text) {
    const row = fillTextRow(ext);
    while (remaining > 0) {
      const take = Math.min(row.length, remaining);
      res.write(row.subarray(0, take));
      remaining -= take;
      if (delay) await new Promise((r) => setTimeout(r, delay));
    }
  } else {
    const chunk = Buffer.alloc(1024 * 1024, 0); // 1MB 零填充
    while (remaining > 0) {
      const take = Math.min(chunk.length, remaining);
      res.write(chunk.subarray(0, take));
      remaining -= take;
      if (delay) await new Promise((r) => setTimeout(r, delay));
    }
  }
}

function cdHeader(filename) {
  // Node 拒绝 header 值含非 ASCII 字节（ERR_INVALID_CHAR）；
  // filename 仅放 ASCII 回退名，真名走 filename*（RFC5987，Chromium 优先取它作为 suggestedFilename）
  const asciiName = filename.replace(/[^\x20-\x7E]/g, '_');
  return `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function serveDownload(res, query) {
  const size = sizeToBytes(query.size);
  const ext = (query.ext || 'bin').toLowerCase();
  const text = query.text === '1' || ext === 'csv' || ext === 'json' || ext === 'xml';
  let filename = query.name || `${DEMO.filenameBase}.${ext}`;
  const slow = query.slow === '1';
  const ct =
    ext === 'csv' ? 'text/csv; charset=utf-8' :
    ext === 'json' ? 'application/json' :
    ext === 'xml' ? 'application/xml' :
    ext === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' :
    'application/octet-stream';
  res.on('error', () => {}); // 忽略中断下载时的 EPIPE
  res.writeHead(200, {
    'Content-Type': ct,
    'Content-Disposition': cdHeader(filename),
    'Content-Length': String(size),
    'Cache-Control': 'no-store',
  });
  sendBody(res, size, ext, text, slow).then(() => res.end()).catch(() => {});
}

function pageHtml(body) {
  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>DEMO 靶场</title></head><body>${body}</body></html>`;
}

function homePage() {
  return pageHtml(`
    <h1>DEMO 下载靶场（工单 15 原型）</h1>
    <ul>
      <li><a id="a-attach" href="/dl/attachment?size=10k&ext=xlsx">Content-Disposition 附件 (xlsx 10k)</a></li>
      <li><a id="a-token" href="/dl/token?token=${DEMO.token}&size=10k&ext=xlsx">带 ?token= 鉴权参数下载</a></li>
      <li><button id="b-blob">触发 &lt;a download&gt; blob 下载</button></li>
      <li>
        <form id="f-export" method="POST" action="/dl/form-export">
          <button id="b-form" type="submit">表单提交触发导出</button>
        </form>
      </li>
    </ul>
    <script>
      // blob 下载：点击按钮后程序化造 blob 并点锚
      document.getElementById('b-blob').addEventListener('click', () => {
        const csv = 'DEMO_COL1,DEMO_COL2\\nDEMO_A,DEMO_B\\n';
        const blob = new Blob([csv], { type: 'text/csv' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'DEMO_blob_export_${DEMO.phone}.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
    </script>
  `);
}

function blobPage() {
  // 直接访问该页即自动触发 blob 下载（便于独立场景触发）
  return pageHtml(`
    <button id="b-blob">触发 &lt;a download&gt; blob 下载</button>
    <script>
      document.getElementById('b-blob').addEventListener('click', () => {
        const csv = 'DEMO_COL1,DEMO_COL2\\nDEMO_A,DEMO_B\\n';
        const blob = new Blob([csv], { type: 'text/csv' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'DEMO_blob_export_${DEMO.phone}.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
    </script>
  `);
}

function formPage() {
  return pageHtml(`
    <form id="f-export" method="POST" action="/dl/form-export">
      <button id="b-form" type="submit">表单提交触发导出</button>
    </form>
  `);
}

function start() {
  const server = http.createServer((req, res) => {
    const u = url.parse(req.url, true);
    const path = u.pathname;
    const q = u.query;
    try {
      if (path === '/' || path === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(homePage());
      } else if (path === '/dl/attachment') {
        serveDownload(res, q);
      } else if (path === '/dl/token') {
        // 强调鉴权参数；token/signature 由 13 capture-time 阻断
        serveDownload(res, Object.assign({}, q, { ext: q.ext || 'xlsx' }));
      } else if (path === '/dl/blob') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(blobPage());
      } else if (path === '/dl/form') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(formPage());
      } else if (path === '/dl/form-export' && req.method === 'POST') {
        // 表单导出：返回附件
        serveDownload(res, { size: q.size || '10k', ext: q.ext || 'csv', name: q.name || `DEMO_form_export_${DEMO.phone}.csv`, text: '1' });
      } else if (path === '/dl/blocked-by-browser') {
        // 浏览器不会当作下载（无 Content-Disposition，且为 HTML）→ 期望不出现 download 事件
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(pageHtml('<p>DEMO 这不是下载，是普通页面</p>'));
      } else {
        res.writeHead(404); res.end('not found');
      }
    } catch (e) {
      console.error('[server-error]', e && e.stack || e);
      res.writeHead(500); res.end('server error: ' + e.message);
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

module.exports = { start, DEMO };

if (require.main === module) {
  start().then(({ base }) => {
    console.log('RANGE_SERVER_READY ' + base);
  });
}
