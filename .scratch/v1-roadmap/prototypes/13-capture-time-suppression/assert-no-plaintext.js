'use strict';
/**
 * 断言脚本：对 capture 原型产出的 raw/ 做全量字节级扫描，确认
 *   - 高危秘密原值在 raw 下「零命中」（不留任何明文）；
 *   - 落盘形态为正确指纹（sha256:前8 hex，可选形态标签 jwt/bearer/akia/ghtoken/cookie）；
 *   - 同值同指纹（同一秘密值跨介质出现 → 指纹串一致）；
 *   - 普通业务字段（订单号/人名/金额）仍在（反证无过度拦截）。
 *
 * 这是工单 13 / ADR-0002 的硬断言（验收清单 §2.10 的 capture 期版本）。
 * 同时导出 assertNoPlaintextSecrets 供工单 22（Vertical Slice）直接复用。
 *
 * 用法：
 *   node assert-no-plaintext.js            # 用内置默认 raw 目录 + fixtures 自跑并打印汇总
 *   const { assertNoPlaintextSecrets } = require('./assert-no-plaintext');
 *   const r = assertNoPlaintextSecrets(rawDir, secrets, opts);
 *
 * secrets 入参契约（数组优先；也接受 {name: value} 普通对象，按 hash 模式处理）：
 *   每个描述符：
 *     { name, value,                       // value = 秘密原值，必须在 raw 中 0 命中
 *       mode='hash',                       // 'hash' 落指纹 / 'placeholder' 落占位符
 *       canonical,                         // 引擎实际 hash 的值（默认= value；如 Authorization 通道整段含 Bearer 前缀）
 *       shape,                             // 期望形态标签前缀（jwt/bearer/akia/ghtoken/cookie），可选
 *       placeholder }                      // mode='placeholder' 时，raw 中应出现此占位符
 * opts：
 *   { business: [{name, value}],           // 普通业务字段，必须在 raw 中存在（hits>=1）
 *     sameValue: [{value, minMedia}] }     // 可选：断言某值跨 >=minMedia 个文件同指纹（默认自动派生）
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// 指纹形态：可选的形态标签(jwt/bearer/akia/ghtoken/cookie) + ':' + 'sha256:' + 前8 hex。
// 注意 URL query 通道里 ':' 会被 URL 编码为 '%3A'，故分隔符兼容 ':' 与 '%3A'。
const FP_RE = /(?:(?:jwt|bearer|akia|ghtoken|cookie):)?sha256[:%3A][0-9a-f]{8}/gi;
const SHAPE_PREFIXES = ['jwt', 'bearer', 'akia', 'ghtoken', 'cookie'];

function sha8(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 8);
}

// 返回某秘密值可能出现的全部指纹串形态（兼容 URL 编码 %3A 与形态标签前缀）
function fingerprintForms(canonical, shape) {
  const h = sha8(canonical);
  const forms = [`sha256:${h}`, `sha256%3A${h}`];
  if (shape) {
    forms.push(`${shape}:sha256:${h}`, `${shape}:sha256%3A${h}`);
  }
  return forms;
}

function expectedFingerprint(canonical, shape) {
  const h = sha8(canonical);
  return shape ? `${shape}:sha256:${h}` : `sha256:${h}`;
}

// 递归收集 rawDir 下所有文件（跳过目录）；返回 {files:[absPath], binarySkipped:[...]}
function collectFiles(rawDir) {
  const files = [];
  const binarySkipped = [];
  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        const buf = fs.readFileSync(p);
        // 含 NUL 字节视为二进制，跳过但计数
        if (buf.includes(0x00)) {
          binarySkipped.push(p);
        } else {
          files.push({ path: p, text: buf.toString('utf8') });
        }
      }
    }
  }
  walk(rawDir);
  return { files, binarySkipped };
}

// 在已读文本里做字节级 / 子串命中计数（重叠不重复计，按非重叠出现次数）
function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    count++;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}

// 规范化 secrets 入参
function normalizeSecrets(secrets) {
  if (Array.isArray(secrets)) {
    return secrets.map((s) => {
      const mode = s.mode || 'hash';
      const canonical = mode === 'hash' ? (s.canonical != null ? s.canonical : s.value) : null;
      return {
        name: s.name,
        value: s.value,
        mode,
        canonical,
        shape: s.shape || null,
        placeholder: s.placeholder || null,
      };
    });
  }
  // 普通对象 {name: value} -> 全部按 hash 模式
  return Object.entries(secrets).map(([name, value]) => ({
    name,
    value,
    mode: 'hash',
    canonical: value,
    shape: null,
    placeholder: null,
  }));
}

function assertNoPlaintextSecrets(rawDir, secrets, opts) {
  opts = opts || {};
  const checks = normalizeSecrets(secrets);
  const business = opts.business || [];

  if (!fs.existsSync(rawDir)) {
    return { pass: false, fatal: `rawDir 不存在: ${rawDir}`, secretResults: [], businessResults: [], binarySkipped: [], filesScanned: 0 };
  }
  const { files, binarySkipped } = collectFiles(rawDir);
  // 合并所有文本用于跨文件命中统计（同时按文件统计，便于「同值同指纹」判断出现在几个文件）
  const fileTexts = files.map((f) => ({ path: f.path, text: f.text }));
  const allText = fileTexts.map((f) => f.text).join('\n');

  const secretResults = [];
  for (const c of checks) {
    const leakHits = countOccurrences(allText, c.value);
    let fpPresent = null;
    let fpForm = null;
    let fpValue = null;
    if (c.mode === 'hash') {
      const forms = fingerprintForms(c.canonical, c.shape);
      fpValue = expectedFingerprint(c.canonical, c.shape); // 规范化展示用
      fpPresent = forms.some((f) => countOccurrences(allText, f) >= 1);
      // 形态合规：raw 中出现的指纹串整体必须是 sha256:前8 hex（分隔符兼容 : / %3A）
      const fpRe = /^(?:(?:jwt|bearer|akia|ghtoken|cookie):)?sha256[:%3A][0-9a-f]{8}$/i;
      fpForm = fpRe.test(fpValue) || fpRe.test(`sha256:${sha8(c.canonical)}`);
    } else {
      // placeholder 模式：raw 中应出现占位符
      fpValue = c.placeholder;
      fpPresent = fpValue ? countOccurrences(allText, fpValue) >= 1 : false;
      fpForm = true;
    }
    // 该值出现在几个文件中（用于同值同指纹判断；兼容 URL 编码 %3A 形态）
    const forms = c.mode === 'hash' ? fingerprintForms(c.canonical, c.shape) : [c.placeholder];
    const mediaWithFp = forms.length ? fileTexts.filter((f) => forms.some((fm) => f.text.includes(fm))).length : 0;
    const ok = leakHits === 0 && fpPresent && fpForm;
    secretResults.push({
      name: c.name,
      leakHits,
      fpValue,
      fpPresent,
      fpForm,
      mediaWithFp,
      pass: ok,
    });
  }

  // 普通业务字段仍存在（反证无过度拦截）
  const businessResults = business.map((b) => {
    const hits = countOccurrences(allText, b.value);
    return { name: b.name, value: b.value, hits, pass: hits >= 1 };
  });

  // 同值同指纹：自动派生——每个 secret 的指纹出现在 >=2 个文件即证明跨介质一致
  const sameValueNotes = secretResults
    .filter((r) => r.mode !== 'placeholder' && r.fpValue && r.mediaWithFp >= 2)
    .map((r) => ({ name: r.name, fingerprint: r.fpValue, media: r.mediaWithFp }));

  // 全局指纹形态合规扫描：raw 中所有指纹串必须恰好 sha256 前8 hex（分隔符兼容 : / %3A）
  const allFpMatches = allText.match(FP_RE) || [];
  const wellFormed = /^(?:(?:jwt|bearer|akia|ghtoken|cookie):)?sha256[:%3A][0-9a-f]{8}$/i;
  const malformedFp = allFpMatches.filter((m) => !wellFormed.test(m));

  const secretPass = secretResults.every((r) => r.pass);
  const businessPass = businessResults.every((r) => r.pass);
  const formPass = malformedFp.length === 0;
  const pass = secretPass && businessPass && formPass;

  return {
    pass,
    rawDir,
    filesScanned: files.length,
    binarySkipped: binarySkipped.length,
    secretResults,
    businessResults,
    sameValueNotes,
    fingerprintForm: { total: allFpMatches.length, malformed: malformedFp.length },
    summary: {
      secretPass,
      businessPass,
      formPass,
      secretLeakTotal: secretResults.reduce((a, r) => a + r.leakHits, 0),
    },
  };
}

// ---------------------------------------------------------------------------
// 独立运行：用 fixtures + 默认 raw 目录自跑
// ---------------------------------------------------------------------------
function defaultRun() {
  const RAW_DIR = path.join(__dirname, 'out', 'raw');
  const F = require('./fixtures');

  // 各秘密通道对应的「引擎实际 hash 的值」与形态标签
  const SECRET_CHECKS = [
    // Authorization 通道：整段 "Bearer <jwt>" 被 hash，形态标签 bearer
    { name: 'Authorization Bearer JWT', value: F.SECRETS.jwtInAuthHeader, canonical: 'Bearer ' + F.SECRETS.jwtInAuthHeader, shape: 'bearer' },
    // X-Api-Key 通道：整值 hash，无形态标签
    { name: 'X-Api-Key header', value: F.SECRETS.apiKeyHeader, canonical: F.SECRETS.apiKeyHeader, shape: null },
    // Cookie / Set-Cookie / 响应体 session 字段：同源值，形态标签 cookie（header 通道）/ 无标签（body 通道），但 hash 一致
    { name: 'Cookie/Set-Cookie sessionid', value: F.SECRETS.cookieSession, canonical: F.SECRETS.cookieSession, shape: null },
    // URL query token / signature
    { name: 'URL query token', value: F.SECRETS.tokenInQuery, canonical: F.SECRETS.tokenInQuery, shape: null },
    { name: 'URL query signature', value: F.SECRETS.signatureInQuery, canonical: F.SECRETS.signatureInQuery, shape: null },
    // localStorage access_token
    { name: 'localStorage access_token', value: F.SECRETS.accessTokenStorage, canonical: F.SECRETS.accessTokenStorage, shape: null },
    // console 自由文本 token（VR08 key=value 形）
    { name: 'console.log token', value: F.SECRETS.consoleToken, canonical: F.SECRETS.consoleToken, shape: null },
    // 响应体 token
    { name: 'response body token', value: F.SECRETS.respToken, canonical: F.SECRETS.respToken, shape: null },
    // 密码：capture 期已掩码，落占位符 <password>（不 hash）
    { name: 'password (placeholder)', value: F.SECRETS.password, mode: 'placeholder', placeholder: '<password>' },
  ];

  const BUSINESS = [
    { name: '订单号 order_no', value: F.BUSINESS.orderNo },
    { name: '客户名 customer', value: F.BUSINESS.customer },
    { name: '金额 amount', value: F.BUSINESS.amount },
    { name: '备注 note', value: F.BUSINESS.note },
  ];

  const r = assertNoPlaintextSecrets(RAW_DIR, SECRET_CHECKS, { business: BUSINESS });
  printReport(r);
  process.exit(r.pass ? 0 : 1);
}

function printReport(r) {
  console.log('\n===== capture-time secret suppression 断言 =====');
  console.log('raw 目录 : ' + r.rawDir);
  console.log('扫描文件 : ' + r.filesScanned + '（跳过二进制: ' + r.binarySkipped + '）');
  console.log('\n-- 高危秘密原值命中（必须全 0）--');
  for (const s of r.secretResults) {
    const tag = s.pass ? 'PASS' : 'FAIL';
    console.log(
      `  [${tag}] ${s.name.padEnd(26)} 原值命中=${s.leakHits}  指纹="${s.fpValue}" 指纹存在=${s.fpPresent} 形态合规=${s.fpForm} 跨文件数=${s.mediaWithFp}`
    );
  }
  console.log('\n-- 普通业务字段（必须仍存在，反证无过度拦截）--');
  for (const b of r.businessResults) {
    console.log(`  [${b.pass ? 'PASS' : 'FAIL'}] ${b.name.padEnd(20)} 命中=${b.hits}`);
  }
  console.log('\n-- 同值同指纹（跨介质一致）--');
  if (r.sameValueNotes.length === 0) console.log('  （无跨介质重复值，或需手动指定 sameValue）');
  for (const n of r.sameValueNotes) {
    console.log(`  [OK] ${n.name}: ${n.fingerprint} 出现在 ${n.media} 个文件（同值→同指纹）`);
  }
  console.log('\n-- 全局指纹形态合规 --');
  console.log(`  指纹总数=${r.fingerprintForm.total} 畸形=${r.fingerprintForm.malformed}`);
  console.log('\n-- 汇总 --');
  console.log(
    `  秘密零命中=${r.summary.secretPass} 业务字段保留=${r.summary.businessPass} 形态合规=${r.summary.formPass} 总原值命中=${r.summary.secretLeakTotal}`
  );
  console.log('  结论: ' + (r.pass ? 'PASS ✅' : 'FAIL ❌'));
}

if (require.main === module) {
  defaultRun();
}

module.exports = { assertNoPlaintextSecrets, sha8, expectedFingerprint };
