'use strict';
/**
 * 工单 16 原型 —— Console / Storage 捕获库（throwaway，不写 V1 框架）
 *
 * 纪律：
 *  - 仅 require 冻结原型 13（rules-capture-time.js / assert-no-plaintext.js）与 10（rules-draft.json），
 *    绝不修改它们（只读复用）。
 *  - Console 文本与 Storage 值落盘前，复用 13 的 capture-time 抑制引擎：
 *      * console 文本过 applyValueRules(medium='console')（JWT/Bearer/私钥/key=value 形态兜底）；
 *      * storage 值过 suppressStorage（token 类键名命中 → 只落指纹；非秘密键按推荐形态只记长度占位）。
 *    从而满足 ADR-0002 / 工单 13 联动：storage/token 原值零明文落盘。
 *  - 每条落盘行带统一信封（v/seq/kind/ts/recv/page），与 schema v0.1 信封语义一致（仅 additive 用 storage.* / console.* 命名空间）。
 *
 * 通道覆盖：
 *  Console 4 通道：page.on('console') / page.on('pageerror') / CDP Log.entryAdded / CDP Runtime.consoleAPICalled
 *  Storage 3 时点：① 注入 patch Storage.prototype.setItem（每次写入即记）
 *                 ② 随快照采（evaluate 读 localStorage/sessionStorage）
 *                 ③ CDP 读（DOMStorage.getDOMStorageItems + Network.getCookies，含 HttpOnly）
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('D:/development/网页采集/.scratch/v1-roadmap/prototypes/07-dom-semantic-format/node_modules/playwright');

// 复用 13 捕获期抑制引擎（只读，不修改）
const SUP13 = require('D:/development/网页采集/.scratch/v1-roadmap/prototypes/13-capture-time-suppression/rules-capture-time.js');

const PW = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/07-dom-semantic-format/node_modules/playwright';

// ---------------------------------------------------------------------------
// Timeline Writer：单 writer 全序 seq，落 raw/timeline.ndjson
// ---------------------------------------------------------------------------
class TimelineWriter {
  constructor(rawDir) {
    this.rawDir = rawDir;
    this.timelinePath = path.join(rawDir, 'timeline.ndjson');
    fs.mkdirSync(rawDir, { recursive: true });
    this.seq = 0;
    this.fh = fs.openSync(this.timelinePath, 'w');
    this.bytes = 0;
  }
  next() {
    return ++this.seq;
  }
  write(envelope) {
    const line = JSON.stringify(envelope) + '\n';
    fs.writeSync(this.fh, line);
    this.bytes += Buffer.byteLength(line);
    return envelope.seq;
  }
  close() {
    try { fs.closeSync(this.fh); } catch {}
  }
}

// ---------------------------------------------------------------------------
// 安全参数序列化（深度受限，防止大对象/循环撑爆档案）
// ---------------------------------------------------------------------------
function safePreview(arg, depth = 0, maxDepth = 3, maxStr = 2000) {
  if (arg === null || arg === undefined) return { type: typeof arg, value: null };
  const t = typeof arg;
  if (t === 'string') {
    const s = arg.length > maxStr ? arg.slice(0, maxStr) + `…[+${arg.length - maxStr}B]` : arg;
    return { type: 'string', len: arg.length, preview: s };
  }
  if (t === 'number' || t === 'boolean' || t === 'bigint') {
    return { type: t, value: String(arg) };
  }
  if (t === 'function') return { type: 'function' };
  if (Array.isArray(arg)) {
    if (depth >= maxDepth) return { type: 'array', len: arg.length, preview: '[…]' };
    return { type: 'array', len: arg.length, items: arg.slice(0, 20).map((x) => safePreview(x, depth + 1, maxDepth, maxStr)) };
  }
  if (t === 'object') {
    if (depth >= maxDepth) return { type: 'object', preview: '{…}' };
    const entries = Object.entries(arg).slice(0, 30);
    const out = {};
    for (const [k, v] of entries) out[k] = safePreview(v, depth + 1, maxDepth, maxStr);
    return { type: 'object', keys: Object.keys(arg).length, preview: out };
  }
  return { type: t };
}

// 递归对预览结构里的所有字符串跑 capture-time 值规则（console 介质形态兜底：JWT/Bearer/私钥/key=value）
function sanitizePreview(obj) {
  if (typeof obj === 'string') return SUP13.applyValueRules(obj, { medium: 'console' });
  if (Array.isArray(obj)) return obj.map(sanitizePreview);
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[k] = sanitizePreview(v);
    return out;
  }
  return obj;
}

// 把 Playwright JSHandle 转安全预览（优先 jsonValue，失败回退 toString/preview）
async function handlePreview(handle) {
  try {
    const jv = await handle.jsonValue();
    return safePreview(jv);
  } catch {
    try {
      const s = await handle.toString();
      return { type: 'handle', preview: String(s).slice(0, 2000) };
    } catch {
      return { type: 'handle', preview: '<unserializable>' };
    }
  }
}

// ---------------------------------------------------------------------------
// Console 通道装配
// ---------------------------------------------------------------------------
function installConsoleChannels(page, client, writer, pageInfo) {
  const collected = { page_on_console: [], page_on_pageerror: [], cdp_log: [], cdp_runtime: [] };

  // 通道 1：page.on('console')
  page.on('console', async (msg) => {
    const level = msg.type();
    const text = msg.text();
    let location = null;
    try {
      const loc = msg.location();
      if (loc && loc.url) location = { url: loc.url, line: loc.lineNumber, col: loc.columnNumber };
    } catch {}
    let args = [];
    try {
      const handles = msg.args();
      args = (await Promise.all(handles.slice(0, 30).map(handlePreview))).map(sanitizePreview);
    } catch {}
    const rec = {
      level, text: SUP13.applyValueRules(text, { medium: 'console' }),
      args, location, originalTextLen: Buffer.byteLength(text),
    };
    collected.page_on_console.push(rec);
    writer.write({
      v: 1, seq: writer.next(), kind: 'console.entry', ts: Date.now(), recv: Date.now(),
      page: pageInfo, channel: 'page.on/console', level, text: rec.text, args: rec.args,
      location: rec.location, valueLen: rec.originalTextLen,
    });
  });

  // 通道 2：page.on('pageerror')
  page.on('pageerror', (err) => {
    const text = err && err.message ? err.message : String(err);
    const stack = err && err.stack ? err.stack.split('\n').slice(0, 8) : null;
    collected.page_on_pageerror.push({ text, stack });
    writer.write({
      v: 1, seq: writer.next(), kind: 'console.entry', ts: Date.now(), recv: Date.now(),
      page: pageInfo, channel: 'page.on/pageerror', level: 'error',
      text: SUP13.applyValueRules(text, { medium: 'console' }), stack: stack ? stack.map((s) => SUP13.applyValueRules(s, { medium: 'console' })) : null,
      valueLen: Buffer.byteLength(text),
    });
  });

  // 通道 3：CDP Log.entryAdded
  client.on('Log.entryAdded', (entry) => {
    const rec = {
      level: entry.level, source: entry.source, text: SUP13.applyValueRules(entry.text || '', { medium: 'console' }),
      url: entry.url, line: entry.lineNumber, col: entry.columnNumber,
      stackTrace: entry.stackTrace ? (entry.stackTrace.callFrames || []).slice(0, 8).map((f) => f.url + ':' + f.lineNumber) : null,
    };
    collected.cdp_log.push(rec);
    writer.write({
      v: 1, seq: writer.next(), kind: 'console.entry', ts: Date.now(), recv: Date.now(),
      page: pageInfo, channel: 'CDP/Log', level: rec.level, source: rec.source,
      text: rec.text, location: { url: rec.url, line: rec.line, col: rec.col }, stack: rec.stackTrace,
      valueLen: Buffer.byteLength(entry.text || ''),
    });
  });

  // 通道 4：CDP Runtime.consoleAPICalled
  client.on('Runtime.consoleAPICalled', (ev) => {
    const rec = {
      level: ev.level, type: ev.type, text: SUP13.applyValueRules(ev.text || '', { medium: 'console' }),
      args: sanitizePreview((ev.args || []).slice(0, 30).map((a) => ({ type: a.type, subtype: a.subtype || null, preview: a.description || a.unserializableValue || null }))),
      stackTrace: ev.stackTrace ? (ev.stackTrace.callFrames || []).slice(0, 8).map((f) => f.url + ':' + f.lineNumber) : null,
    };
    collected.cdp_runtime.push(rec);
    writer.write({
      v: 1, seq: writer.next(), kind: 'console.entry', ts: Date.now(), recv: Date.now(),
      page: pageInfo, channel: 'CDP/Runtime', level: rec.level, type: rec.type,
      text: rec.text, args: rec.args, stack: rec.stackTrace,
      valueLen: Buffer.byteLength(ev.text || ''),
    });
  });

  return collected;
}

// ---------------------------------------------------------------------------
// Storage 通道装配
// ---------------------------------------------------------------------------

// 方法①：注入 patch Storage.prototype.setItem（行为保持，仅围观写入并落盘）
const PATCH_SCRIPT = `
(function(){
  if (window.__cap_storage_patched__) return;
  window.__cap_storage_patched__ = true;
  window.__cap_storage_writes__ = [];
  function wrap(proto, label){
    var orig = proto.setItem;
    if (!orig) return;
    proto.setItem = function(key, value){
      try {
        var now = (performance && performance.now) ? performance.now() : Date.now();
        var which = (this === window.localStorage) ? 'localStorage' : (this === window.sessionStorage ? 'sessionStorage' : label);
        window.__cap_storage_writes__.push({t: now, kind: which, key: String(key), value: String(value), len: String(value).length});
      } catch(e) {}
      return orig.apply(this, arguments);
    };
  }
  try { wrap(Storage.prototype, 'storage'); } catch(e){}
})();
`;

function installStoragePatch(page) {
  return page.addInitScript(PATCH_SCRIPT);
}

// 把一条 storage 记录按推荐形态落盘：
//   秘密键（token/session/auth/password…）→ 只落指纹 / <password> 占位符，证明 capture-time 抑制生效；
//   非秘密键 → 只记长度占位，不落明文值（满足 "只记键名/类型/长度/指纹"）。
// 注：13 引擎 suppressStorage 仅按 storageKey 规则（KR20/KR21）匹配，password 规则 KR10 是 jsonKey 靶向
//     （虽 mediums 含 storage），storage 通道不命中 → 原值会落盘。本原型补正该缺口（记录为 finding）。
function storageForm(key, value) {
  const secretKey = /password|passwd|pwd|token|session|auth|jwt|ticket|credential|secret|api_?key|access_?key|client_?secret|sig|sign/i.test(key);
  if (!secretKey) {
    return { form: `<value-len:${String(value).length}>`, secret: false, recordedValue: false };
  }
  if (/password|passwd|pwd/i.test(key)) {
    return { form: '<password>', secret: true, recordedValue: false, note: '13-gap:KR10-jsonKey-not-in-storage-target' };
  }
  const suppressed = SUP13.suppressStorage({ [key]: value })[key];
  // 引擎未能抑制（返回原值 = 命中缺口）→ 兜底指纹，保证零明文
  if (suppressed === String(value)) {
    return { form: SUP13.fingerprint(value, SUP13.shapeOf(value)), secret: true, recordedValue: false, note: 'engine-fallback-fingerprint' };
  }
  return { form: suppressed, secret: true, recordedValue: false };
}

// 方法②：随快照采 localStorage/sessionStorage
async function captureStorageSnapshot(page, writer, pageInfo, tag) {
  const map = await page.evaluate(() => {
    const out = { localStorage: {}, sessionStorage: {} };
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out.localStorage[k] = localStorage.getItem(k); } } catch (e) {}
    try { for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); out.sessionStorage[k] = sessionStorage.getItem(k); } } catch (e) {}
    return out;
  });
  const entries = [];
  for (const medium of ['localStorage', 'sessionStorage']) {
    for (const [k, v] of Object.entries(map[medium] || {})) {
      const f = storageForm(k, v);
      entries.push({ key: k, medium, valueType: typeof v, length: String(v).length, ...f });
    }
  }
  writer.write({
    v: 1, seq: writer.next(), kind: 'storage.snapshot', ts: Date.now(), recv: Date.now(),
    page: pageInfo, method: 'snapshot', tag, entries,
  });
  return entries;
}

// 方法①：读取 patch 收集到的写入流
async function captureStorageWrites(page, writer, pageInfo, tag) {
  const writes = await page.evaluate(() => window.__cap_storage_writes__ || []);
  const entries = writes.map((w) => {
    const f = storageForm(w.key, w.value);
    return { key: w.key, medium: w.kind, valueType: typeof w.value, length: w.len, ...f, t: w.t };
  });
  writer.write({
    v: 1, seq: writer.next(), kind: 'storage.write', ts: Date.now(), recv: Date.now(),
    page: pageInfo, method: 'patch', tag, count: entries.length, entries,
  });
  return entries;
}

// 方法③：CDP 读 DOMStorage + Cookies（含 HttpOnly）
async function captureStorageCdp(client, context, writer, pageInfo, tag) {
  const entries = [];
  let cdpOk = true;
  try {
    await client.send('DOMStorage.enable');
    const ls = await client.send('DOMStorage.getDOMStorageItems', { storageId: { securityOrigin: pageInfo.url.startsWith('file:') ? 'file://' : new URL(pageInfo.url).origin, isLocalStorage: true } });
    const ss = await client.send('DOMStorage.getDOMStorageItems', { storageId: { securityOrigin: pageInfo.url.startsWith('file:') ? 'file://' : new URL(pageInfo.url).origin, isLocalStorage: false } });
    for (const [k, v] of ls.entries || []) { const f = storageForm(k, v); entries.push({ key: k, medium: 'localStorage', valueType: typeof v, length: String(v).length, ...f, cdp: true }); }
    for (const [k, v] of ss.entries || []) { const f = storageForm(k, v); entries.push({ key: k, medium: 'sessionStorage', valueType: typeof v, length: String(v).length, ...f, cdp: true }); }
  } catch (e) { cdpOk = false; }
  writer.write({
    v: 1, seq: writer.next(), kind: 'storage.cdp', ts: Date.now(), recv: Date.now(),
    page: pageInfo, method: 'cdp-domstorage', tag, ok: cdpOk, entries,
  });

  // Cookie：CDP Network.getCookies（含 HttpOnly）；同时 Playwright context.cookies() 作对照
  let cookiesCdp = [], cookiesPw = [];
  try {
    await client.send('Network.enable');
    const gc = await client.send('Network.getCookies', {});
    cookiesCdp = (gc.cookies || []).map((c) => ({ name: c.name, domain: c.domain, httpOnly: !!c.httpOnly, secure: !!c.secure, sameSite: c.sameSite || null, path: c.path, valueType: typeof c.value, length: String(c.value).length, valueForm: SUP13.fingerprint(c.value, SUP13.shapeOf(c.value)) }));
  } catch (e) {}
  try { cookiesPw = await context.cookies(); } catch (e) {}
  writer.write({
    v: 1, seq: writer.next(), kind: 'storage.cookies', ts: Date.now(), recv: Date.now(),
    page: pageInfo, method: 'cdp-network', tag,
    cdpCookieCount: cookiesCdp.length, pwCookieCount: cookiesPw.length,
    cdpHttpOnlyCount: cookiesCdp.filter((c) => c.httpOnly).length,
    cookies: cookiesCdp,
  });
  return { domStorage: entries, cookiesCdp, cookiesPw };
}

module.exports = {
  chromium,
  TimelineWriter,
  installConsoleChannels,
  installStoragePatch,
  captureStorageSnapshot,
  captureStorageWrites,
  captureStorageCdp,
  storageForm,
  safePreview,
  PW,
};
