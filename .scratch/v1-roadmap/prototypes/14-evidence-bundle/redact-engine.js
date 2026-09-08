/**
 * redact-engine.js — 工单 14 证据包生成用的紧凑脱敏引擎（throwaway）
 *
 * 规则库只读复用工单 10 的 rules-draft.json（不改 10 原型目录）；
 * 引擎逻辑按 10 redact-demo.js 的 Engine 形态最小重写（该文件是脚本、未导出 Engine）。
 * 四档动作词表与 CONTEXT.md glossary 一致：drop / placeholder / hash / mask。
 *
 * 用法：
 *   const { RedactEngine } = require('./redact-engine');
 *   const eng = new RedactEngine(require('<10>/rules-draft.json'));
 *   eng.redactText(text, medium, where)          // 自由文本值形态兜底
 *   eng.redactUrl(url, where)                    // URL：query 值逐个过规则（netUrl 介质）
 *   eng.redactJsonDeep(node, medium, where, keyTargets) // JSON 深遍历（键名规则 + 叶子值规则）
 *   eng.log   // 脱敏日志条目 {medium, where, rule, action, valueFp}（不含原值，10 定案形态）
 *   eng.stats()
 */
'use strict';
const crypto = require('crypto');

const sha8 = (s) => 'sha256:' + crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 8);
const MASKS = {
  phone: (v) => v.slice(0, 3) + '****' + v.slice(-4),
  email: (v) => { const i = v.indexOf('@'); return v[0] + '***' + v.slice(i); },
  intranetIp: (v) => { const p = v.split('.'); return p[0] + '.' + p[1] + '.*.*'; },
  name: (v) => (v.length <= 2 ? v[0] + '*' : v[0] + '*'.repeat(v.length - 2) + v[v.length - 1]),
};

function applyAction(rule, v) {
  switch (rule.action) {
    case 'drop': return rule.value != null ? rule.value : '';
    case 'placeholder': return rule.value || '<redacted>';
    case 'hash': return sha8(v);
    case 'mask': {
      if (rule.mask) return MASKS[rule.mask](v);
      // 值形态自适应（10 定案：键名 mask 无类型时按值形态选类型化掩码）
      if (/^1[3-9]\d{9}$/.test(v)) return MASKS.phone(v);
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return MASKS.email(v);
      if (/^(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\./.test(v)) return MASKS.intranetIp(v);
      return MASKS.name(v);
    }
    default: return v;
  }
}

class RedactEngine {
  constructor(rules) {
    this.profile = rules.profile;
    this.keyRules = rules.keyRules.map((r) => ({ ...r, re: new RegExp(r.pattern, 'i') }));
    this.valueRules = rules.valueRules.map((r) => ({ ...r, re: new RegExp(r.pattern, 'gi') }));
    this.mediums = JSON.parse(JSON.stringify(rules.mediums));
    this.log = [];
  }
  mediumOn(m) { return !!(this.mediums[m] && this.mediums[m].enabled); }
  _hit(medium, where, rule, orig) {
    this.log.push({ medium, where, rule: rule.id, action: rule.action, valueFp: sha8(orig) });
    return applyAction(rule, orig);
  }
  /** 自由文本：值形态兜底（对启用该介质的规则生效） */
  redactText(text, medium, where) {
    if (!this.mediumOn(medium) || typeof text !== 'string') return text;
    let out = text;
    for (const r of this.valueRules) {
      if (!r.mediums.includes(medium)) continue;
      out = out.replace(r.re, (...args) => {
        const groups = args.slice(1).filter((a) => typeof a === 'string' || a === undefined).slice(0, args.length - 2);
        const orig = r.hashGroup ? groups[r.hashGroup - 1] : args[0];
        const fp = this._hit(medium, where, r, orig);
        if (r.template) return r.template.replace('$1', groups[0] != null ? groups[0] : '').replace('$FP', fp);
        return fp;
      });
    }
    return out;
  }
  /** URL：query 值逐个脱敏（键名规则 + 值兜底），路径与 hash 部分保留（10 定案形态） */
  redactUrl(url, where) {
    if (!this.mediumOn('netUrl') || typeof url !== 'string') return url;
    const m = url.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
    if (!m || !m[2]) return url;
    const q = m[2].slice(1).split('&').map((kv) => {
      const eq = kv.indexOf('=');
      if (eq < 0) return kv;
      const k = kv.slice(0, eq), v = kv.slice(eq + 1);
      const kr = this.keyRules.find((r) => (r.target === 'jsonKey' || r.target === 'paramKey') && r.mediums.includes('netUrl') && r.re.test(k));
      let dec;
      try { dec = decodeURIComponent(v); } catch (e) { dec = v; }
      if (kr) return k + '=' + encodeURIComponent(this._hit('netUrl', `${where}.url.${k}`, kr, dec));
      return k + '=' + encodeURIComponent(this.redactText(dec, 'netUrl', `${where}.url.${k}`));
    });
    return m[1] + '?' + q.join('&') + (m[3] || '');
  }
  /** 键值对：键名规则优先，未命中再值兜底 */
  redactKeyValue(key, value, medium, where, keyTargets) {
    const kr = this.keyRules.find((r) => keyTargets.includes(r.target) && r.mediums.includes(medium) && r.re.test(key));
    if (kr) return this._hit(medium, `${where}.${key}`, kr, typeof value === 'string' ? value : String(value));
    if (typeof value === 'string') return this.redactText(value, medium, where);
    return value;
  }
  /** JSON 深遍历：键名规则 + 叶子字符串值规则 */
  redactJsonDeep(node, medium, where, depth = 0, keyTargets = ['jsonKey']) {
    if (depth > 12 || node == null) return node;
    if (Array.isArray(node)) return node.map((x, i) => this.redactJsonDeep(x, medium, `${where}[${i}]`, depth + 1, keyTargets));
    if (typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) {
        const kr = this.keyRules.find((r) => keyTargets.includes(r.target) && r.mediums.includes(medium) && r.re.test(k));
        if (kr && v != null && typeof v !== 'object') out[k] = this._hit(medium, `${where}.${k}`, kr, typeof v === 'string' ? v : String(v));
        else out[k] = this.redactJsonDeep(v, medium, `${where}.${k}`, depth + 1, keyTargets);
      }
      return out;
    }
    if (typeof node === 'string') return this.redactText(node, medium, where);
    return node;
  }
  /** struct 树脱敏：name/value/{t} 文本过 struct 介质（10 介质矩阵：struct 行） */
  redactStruct(st, where) {
    const walk = (node, w, depth) => {
      if (node == null || typeof node !== 'object' || depth > 40) return node;
      if (Array.isArray(node)) return node.map((x, i) => walk(x, `${w}[${i}]`, depth + 1));
      const out = {};
      for (const [k, v] of Object.entries(node)) {
        if ((k === 'name' || k === 'value' || k === 't') && typeof v === 'string') {
          out[k] = this.redactText(v, 'struct', `${w}.${k}`);
        } else {
          out[k] = walk(v, `${w}.${k}`, depth + 1);
        }
      }
      return out;
    };
    return walk(st, where, 0);
  }
  stats() {
    const byMedium = {}, byRule = {};
    for (const e of this.log) {
      byMedium[e.medium] = (byMedium[e.medium] || 0) + 1;
      byRule[e.rule] = (byRule[e.rule] || 0) + 1;
    }
    return { total: this.log.length, byMedium, byRule };
  }
}

module.exports = { RedactEngine, sha8, applyAction, MASKS };
