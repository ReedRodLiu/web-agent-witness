'use strict';
/**
 * 采集期高危秘密阻断 —— capture-time secret suppression 规则引擎（原型）
 *
 * 设计纪律（见 ADR-0002 / 工单 13 / CONTEXT.md glossary）：
 *  - 本引擎只处理「高危秘密」类目：密码 / Authorization / Cookie / Set-Cookie /
 *    Session Secret / Token / API Key / 明确 Secret（JWT / Bearer / Access Key 形态）。
 *    原值永不写盘，只落 sha256:前8 指纹 + 形态标签。
 *  - 身份类（phone / email / idcard / 内网 IP / username）属于 export-time redaction（10 已定案），
 *    本引擎**不拦**，避免把 capture-time 与 export-time 的职责混在一起。
 *  - 规则来源直接复用 10 的 rules-draft.json（keyRules / valueRules / mediums），
 *    只是调用时机提前到 capture 期（写盘前改写「自己落盘的数据形态」，不改浏览器实际请求）。
 *
 * 本文件只落原型目录，不写 V1 框架代码。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RULES_PATH = path.join(__dirname, '..', '10-redaction-scope', 'rules-draft.json');
const RAW = JSON.parse(fs.readFileSync(RULES_PATH, 'utf8'));

// ---- capture-time 适用的规则子集（白名单 id） ----
// 只保留作用于「高危秘密」的规则；mask 类（IP/手机号）与 identity placeholder（idcard/username）
// 排除——它们属于 export-time redaction，不在 capture 期拦。
const CAPTURE_KEY_IDS = ['KR01', 'KR02', 'KR03', 'KR04', 'KR10', 'KR11', 'KR12', 'KR13', 'KR20'];
const CAPTURE_VALUE_IDS = ['VR05', 'VR06', 'VR07', 'VR08']; // JWT / Bearer / 私钥块 / key=value(凭证键)

const keyRules = RAW.keyRules.filter((r) => CAPTURE_KEY_IDS.includes(r.id));
const valueRules = RAW.valueRules.filter((r) => CAPTURE_VALUE_IDS.includes(r.id));

// 按 target 建索引
const byTarget = { headerKey: [], jsonKey: [], storageKey: [] };
for (const r of keyRules) {
  if (byTarget[r.target]) byTarget[r.target].push(r);
}

// 编译正则（valueRules 用全局正则便于 replace）
const compiledValue = valueRules.map((r) => ({
  id: r.id,
  re: new RegExp(r.pattern, 'g'),
  action: r.action,
  mask: r.mask,
  hashGroup: r.hashGroup || 0,
  template: r.template || null,
}));

// 编译 key 规则正则
function compileKey(r) {
  return { id: r.id, re: new RegExp(r.pattern, 'i'), action: r.action, value: r.value };
}
const headerKeyRe = byTarget.headerKey.map(compileKey);
const jsonKeyRe = byTarget.jsonKey.map(compileKey);
const storageKeyRe = byTarget.storageKey.map(compileKey);

// ---------------------------------------------------------------------------
// 指纹工具
// ---------------------------------------------------------------------------
function sha8(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 8);
}

// 高置信形态识别（供外部 AI「认出这是一个令牌」）
function shapeOf(value) {
  const v = String(value);
  if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v)) return 'jwt';
  if (/^Bearer\s+[A-Za-z0-9._-]+/i.test(v)) return 'bearer';
  if (/^AKIA[0-9A-Z]{16}$/.test(v)) return 'akia';
  if (/^gh[pousr]_[A-Za-z0-9]{20,}$/.test(v)) return 'ghtoken';
  return null;
}

// 落地形态：指纹串。shape 存在时带形态标签，便于外部 AI 识别「此处是令牌/密钥」。
function fingerprint(value, shape) {
  const h = sha8(value);
  return shape ? `${shape}:sha256:${h}` : `sha256:${h}`;
}

// ---------------------------------------------------------------------------
// 键名命中（header / json / param / storage 复用同一套 jsonKey 规则）
// ---------------------------------------------------------------------------
function matchKey(name, target) {
  const list = target === 'header' ? headerKeyRe : target === 'storage' ? storageKeyRe : jsonKeyRe;
  for (const k of list) {
    if (k.re.test(String(name))) return k;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 头部抑制（含 Cookie / Set-Cookie 逐值 hash）
// ---------------------------------------------------------------------------
function suppressHeaders(headers) {
  const out = {};
  for (const [name, value] of Object.entries(headers || {})) {
    const hit = matchKey(name, 'header');
    if (hit) {
      out[name] = suppressHeaderValue(name, value, hit);
    } else {
      // 头值兜底：Bearer / JWT 等形态（如 Authorization 未走 KR01 的边界情形）
      out[name] = applyValueRules(String(value), { medium: 'netHeader' });
    }
  }
  return out;
}

function suppressHeaderValue(name, value, hit) {
  const lower = String(name).toLowerCase();
  if (lower === 'cookie' || lower === 'set-cookie') {
    // 逐段 cookie 值 hash（KR02：一值一指纹，保留会话流转语义）
    return String(value)
      .split(/;(?=\s)/)
      .map((pair) => {
        const idx = pair.indexOf('=');
        if (idx < 0) return pair;
        const k = pair.slice(0, idx).trim();
        const v = pair.slice(idx + 1).trim();
        // session 类 cookie 名（sid/ssid/session/token…）也按键名命中处理
        if (matchKey(k, 'json')) return `${k}=${fingerprint(v, shapeOf(v) || 'cookie')}`;
        return `${k}=${applyValueRules(v, { medium: 'netHeader' })}`;
      })
      .join('; ');
  }
  if (hit.action === 'placeholder') return hit.value || '<secret>';
  if (hit.action === 'hash') return fingerprint(String(value), shapeOf(value));
  if (hit.action === 'drop') return ''; // 私钥等零保留
  return fingerprint(String(value), shapeOf(value));
}

// ---------------------------------------------------------------------------
// URL query 抑制（键名命中 + 高置信值形态）
// ---------------------------------------------------------------------------
function suppressUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return applyValueRules(String(url), { medium: 'netUrl' });
  }
  const params = u.searchParams;
  for (const [k, v] of params.entries()) {
    const hit = matchKey(k, 'param');
    let nv;
    if (hit) {
      nv = hit.action === 'hash' ? fingerprint(v, shapeOf(v)) : applyValueRules(v, { medium: 'netUrl' });
    } else {
      nv = applyValueRules(v, { medium: 'netUrl' }); // 高置信形态（JWT/Bearer/AKIA）仍拦
    }
    params.set(k, nv);
  }
  return u.toString();
}

// ---------------------------------------------------------------------------
// body 抑制：JSON / form-urlencoded / 自由文本
// ---------------------------------------------------------------------------
function suppressBody(text, contentType) {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('json') || looksLikeJson(text)) {
    try {
      const obj = JSON.parse(text);
      const walked = walkJson(obj);
      return JSON.stringify(walked);
    } catch {
      /* 落到自由文本分支 */
    }
  }
  if (ct.includes('x-www-form-urlencoded')) {
    const sp = new URLSearchParams(text);
    for (const [k, v] of sp.entries()) {
      const hit = matchKey(k, 'param');
      sp.set(k, hit ? fingerprint(v, shapeOf(v)) : applyValueRules(v, { medium: 'netBody' }));
    }
    return sp.toString();
  }
  // 自由文本：只跑 valueRules（key 上下文缺失，不猜键名）
  return applyValueRules(text, { medium: 'netBody' });
}

function looksLikeJson(s) {
  const t = String(s).trim();
  return t.startsWith('{') || t.startsWith('[');
}

function walkJson(node) {
  if (Array.isArray(node)) return node.map(walkJson);
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      const hit = matchKey(k, 'json');
      if (hit) {
        if (hit.action === 'placeholder') out[k] = hit.value || '<secret>';
        else if (hit.action === 'hash') out[k] = typeof v === 'string' ? fingerprint(v, shapeOf(v)) : v;
        else out[k] = typeof v === 'string' ? applyValueRules(v, { medium: 'netBody' }) : v;
      } else if (typeof v === 'string') {
        out[k] = applyValueRules(v, { medium: 'netBody' });
      } else {
        out[k] = walkJson(v);
      }
    }
    return out;
  }
  if (typeof node === 'string') return applyValueRules(node, { medium: 'netBody' });
  return node;
}

// ---------------------------------------------------------------------------
// Storage 抑制（通道依赖 16，本原型仅演示引擎；接口预留 suppressStorage）
// ---------------------------------------------------------------------------
function suppressStorage(map) {
  const out = {};
  for (const [k, v] of Object.entries(map || {})) {
    const hit = matchKey(k, 'storage');
    if (hit) {
      out[k] = hit.action === 'hash' ? fingerprint(String(v), shapeOf(v)) : String(v);
    } else {
      // 自由文本兜底（值里可能内嵌 token）
      out[k] = applyValueRules(String(v), { medium: 'storage' });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// action.submit.fields 抑制（密码已掩码，其余按键名 + 形态）
// ---------------------------------------------------------------------------
function suppressActionFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) {
    const hit = matchKey(k, 'json');
    if (hit) {
      out[k] = hit.action === 'placeholder' ? hit.value || '<secret>' : fingerprint(String(v), shapeOf(v));
    } else {
      out[k] = applyValueRules(String(v), { medium: 'action' });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 自由文本 valueRules（console / 非结构化 body / url 内嵌）
// ---------------------------------------------------------------------------
function applyValueRules(text, ctx) {
  let s = String(text);
  for (const vr of compiledValue) {
    if (vr.action === 'drop') {
      s = s.replace(vr.re, (m) => `[dropped:${vr.id}]`);
    } else if (vr.action === 'hash') {
      s = s.replace(vr.re, (...args) => {
        const g = vr.hashGroup > 0 ? args[vr.hashGroup] : args[0];
        const fp = fingerprint(g, shapeOf(g));
        if (vr.template) {
          // VR08：key=value 形态，键保留、值变指纹
          return vr.template.replace('$1', args[1] !== undefined ? args[1] : '').replace('$FP', fp);
        }
        return fp;
      });
    }
  }
  return s;
}

module.exports = {
  suppressHeaders,
  suppressUrl,
  suppressBody,
  suppressStorage,
  suppressActionFields,
  applyValueRules,
  fingerprint,
  sha8,
  shapeOf,
  _ruleCount: { key: keyRules.length, value: valueRules.length },
};
