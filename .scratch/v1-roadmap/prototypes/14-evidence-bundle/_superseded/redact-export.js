'use strict';
/**
 * 导出期脱敏器（export-time redaction，工单 10 / ADR-0001 语义）。
 *
 * 设计纪律（见 CONTEXT.md glossary「导出期脱敏」「脱敏日志」「规则快照」）：
 *  - 本器只作用于「文本类介质」（net header/url/body、struct、action、console、storage、html）。
 *    截图/视频不在本器范围——走人工复核清单（10 定案，证据包 review-checklist.md）。
 *  - 规则源 = 10 的 rules-draft.json（只读复用，三件套之一是「规则快照」）。
 *  - **对 capture-time 已指纹化的值幂等**：形如 `(shape:)?sha256[:%3A][0-9a-f]{8}` 的值原样保留，
 *    不再二次 hash（ADR-0002：capture 期已落指纹，export 期不改变其形态，保「同一凭证跨请求/介质出现」语义）。
 *  - 四档动作落名（10 定案）：drop / placeholder / hash / mask。
 *  - 每条实际发生的脱敏都记一条 redaction log（medium / where / rule / action / valueFp），
 *    日志只含 sha256 指纹、不含原值（审计可核对、不可逆）。
 *
 * module.exports 供 14 生成器使用，亦可独立复用于 22 Vertical Slice。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RULES_PATH = path.join(__dirname, '..', '10-redaction-scope', 'rules-draft.json');
const RAW = JSON.parse(fs.readFileSync(RULES_PATH, 'utf8'));

const keyRules = RAW.keyRules;
const valueRules = RAW.valueRules;
const MEDIUMS = RAW.mediums;

// capture-time 已指纹化形态：直接放行
const FP_RE = /^(?:(?:jwt|bearer|akia|ghtoken|cookie):)?sha256[:%3A][0-9a-f]{8}$/i;
const FP_ANYWHERE = /(?:(?:jwt|bearer|akia|ghtoken|cookie):)?sha256[:%3A][0-9a-f]{8}/i;

function sha8(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 8);
}

// ---- 编译 ----
const keyByTarget = { headerKey: [], paramKey: [], jsonKey: [], storageKey: [] };
for (const r of keyRules) {
  if (keyByTarget[r.target]) keyByTarget[r.target].push(r);
}
const compiledValue = valueRules.map((r) => ({
  id: r.id,
  re: new RegExp(r.pattern, 'g'),
  action: r.action,
  mask: r.mask,
  hashGroup: r.hashGroup || 0,
  template: r.template || null,
}));

function ruleEnabled(rule, medium) {
  const m = MEDIUMS[medium];
  if (!m) return true; // 未登记介质按启用处理（兜底）
  return !!m.enabled;
}

// ---- 日志收集 ----
const log = [];
function logHit(medium, where, ruleId, action, originalValue) {
  if (originalValue === undefined || originalValue === null) return;
  log.push({
    medium,
    where,
    rule: ruleId,
    action,
    valueFp: 'sha256:' + sha8(String(originalValue)),
  });
}

// ---- mask 生成器（类型保留掩码）----
function applyMask(maskType, value) {
  const v = String(value);
  switch (maskType) {
    case 'phone':
      return v.replace(/(?<!\\d)(\d{3})\d{4}(\d{4})(?!\d)/, '$1****$2');
    case 'email': {
      const m = v.match(/^([^@])([^@]*)@([^@]+)$/);
      if (!m) return v;
      return `${m[1]}***@${m[3]}`;
    }
    case 'intranetIp':
      return v.replace(/\\b(\\d{1,3}\\.\\d{1,3})\\.\\d{1,3}\\.\\d{1,3}\\b/, '$1.*.*');
    case 'idcard':
      return '<idcard>';
    default:
      // username/realname：首字 + * + 末字
      if (v.length <= 1) return v;
      if (v.length === 2) return v[0] + '*';
      return v[0] + '*' + v[v.length - 1];
  }
}

// ---- 值规则（自由文本兜底）----
function applyValueRules(text, medium, wherePrefix) {
  let s = String(text);
  for (const vr of compiledValue) {
    if (!ruleEnabled(vr, medium)) continue;
    vr.re.lastIndex = 0;
    if (vr.action === 'drop') {
      s = s.replace(vr.re, (...args) => {
        logHit(medium, wherePrefix, vr.id, 'drop', args[0]);
        return `[dropped:${vr.id}]`;
      });
    } else if (vr.action === 'hash') {
      s = s.replace(vr.re, (...args) => {
        const g = vr.hashGroup > 0 ? args[vr.hashGroup] : args[0];
        if (FP_ANYWHERE.test(g)) return args[0]; // 已是指纹，幂等
        logHit(medium, wherePrefix, vr.id, 'hash', g);
        const fp = 'sha256:' + sha8(g);
        if (vr.template) return vr.template.replace('$1', args[1] !== undefined ? args[1] : '').replace('$FP', fp);
        return fp;
      });
    } else if (vr.action === 'placeholder') {
      s = s.replace(vr.re, (...args) => {
        if (FP_ANYWHERE.test(args[0])) return args[0];
        logHit(medium, wherePrefix, vr.id, 'placeholder', args[0]);
        return vr.mask || '<redacted>';
      });
    } else if (vr.action === 'mask') {
      s = s.replace(vr.re, (...args) => {
        if (FP_ANYWHERE.test(args[0])) return args[0];
        logHit(medium, wherePrefix, vr.id, 'mask', args[0]);
        return applyMask(vr.mask, args[0]);
      });
    }
    vr.re.lastIndex = 0;
  }
  return s;
}

// ---- 头名命中 ----
function matchKeyRule(name, target, medium) {
  const list = keyByTarget[target] || [];
  for (const k of list) {
    if (!ruleEnabled(k, medium)) continue;
    if (new RegExp(k.pattern, 'i').test(String(name))) return k;
  }
  return null;
}

function redactHeaders(headers, medium) {
  const out = {};
  for (const [name, value] of Object.entries(headers || {})) {
    const hit = matchKeyRule(name, 'headerKey', medium);
    const lower = String(name).toLowerCase();
    if (hit) {
      if (lower === 'cookie' || lower === 'set-cookie') {
        out[name] = String(value).split(/;(?=\s)/).map((pair) => {
          const idx = pair.indexOf('=');
          if (idx < 0) return pair;
          const k = pair.slice(0, idx).trim();
          const v = pair.slice(idx + 1).trim();
          if (FP_ANYWHERE.test(v)) return `${k}=${v}`; // 已指纹化，幂等
          const kh = matchKeyRule(k, 'jsonKey', 'netHeader');
          if (kh && kh.action === 'hash') { logHit('netHeader', `header:${name}`, kh.id, 'hash', v); return `${k}=sha256:${sha8(v)}`; }
          const nv = applyValueRules(v, 'netHeader', `header:${name}`);
          return `${k}=${nv}`;
        }).join('; ');
      } else if (hit.action === 'placeholder') {
        out[name] = hit.value || '<secret>';
      } else if (hit.action === 'hash') {
        if (FP_ANYWHERE.test(String(value))) out[name] = value;
        else { logHit(medium, `header:${name}`, hit.id, 'hash', value); out[name] = 'sha256:' + sha8(String(value)); }
      } else if (hit.action === 'mask') {
        out[name] = applyMask(hit.mask, String(value));
      } else if (hit.action === 'drop') {
        out[name] = '';
      } else {
        out[name] = value;
      }
    } else {
      // 头值兜底跑值规则（捕获 Bearer/JWT 等形态）
      out[name] = applyValueRules(String(value), medium, `header:${name}`);
    }
  }
  return out;
}

function redactUrl(url, medium) {
  let u;
  try { u = new URL(url); } catch { return applyValueRules(String(url), medium, 'url'); }
  for (const [k, v] of u.searchParams.entries()) {
    const hit = matchKeyRule(k, 'paramKey', medium);
    let nv;
    if (hit) {
      if (FP_ANYWHERE.test(v)) nv = v;
      else if (hit.action === 'hash') { logHit(medium, `url:${k}`, hit.id, 'hash', v); nv = 'sha256:' + sha8(v); }
      else if (hit.action === 'placeholder') nv = hit.value || '<secret>';
      else if (hit.action === 'mask') nv = applyMask(hit.mask, v);
      else nv = v;
    } else {
      nv = applyValueRules(v, medium, `url:${k}`);
    }
    u.searchParams.set(k, nv);
  }
  return u.toString();
}

function redactJson(obj, medium, wherePrefix) {
  if (Array.isArray(obj)) return obj.map((x) => redactJson(x, medium, wherePrefix));
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const hit = matchKeyRule(k, 'jsonKey', medium);
      const where = `${wherePrefix}.${k}`;
      if (hit) {
        if (hit.action === 'placeholder') { out[k] = hit.value || '<secret>'; logHit(medium, where, hit.id, 'placeholder', v); }
        else if (hit.action === 'hash') {
          if (typeof v === 'string') { if (FP_ANYWHERE.test(v)) out[k] = v; else { logHit(medium, where, hit.id, 'hash', v); out[k] = 'sha256:' + sha8(v); } }
          else out[k] = v;
        } else if (hit.action === 'mask') {
          out[k] = typeof v === 'string' ? applyMask(hit.mask, v) : v;
        } else if (hit.action === 'drop') {
          logHit(medium, where, hit.id, 'drop', v); /* 删键 */
        } else out[k] = v;
      } else if (typeof v === 'string') {
        out[k] = applyValueRules(v, medium, where);
      } else {
        out[k] = redactJson(v, medium, where);
      }
    }
    return out;
  }
  if (typeof obj === 'string') return applyValueRules(obj, medium, wherePrefix);
  return obj;
}

// ---- 对外 API ----
function redactText(text, medium) {
  return applyValueRules(text, medium, 'text');
}

function redactStruct(struct, medium) {
  // struct-v0.1：节点 name/value/text 过值规则；保留树结构
  return redactJson(struct, medium, 'struct');
}

// 取并重置日志（每次生成前清空，避免跨 run 串扰）
function takeLog() {
  const copy = log.slice();
  log.length = 0;
  return copy;
}

module.exports = {
  redactHeaders,
  redactUrl,
  redactJson,
  redactText,
  redactStruct,
  takeLog,
  sha8,
  FP_RE,
  _rulesLoaded: { key: keyRules.length, value: valueRules.length },
};
