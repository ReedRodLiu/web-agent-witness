/**
 * lib/semantic.js — 工单01 原型：语义化操作事件的「纯逻辑模块」（可搬进 V1）
 *
 * 纪律（prototype/LOGIC）：本模块不触碰 DOM、document、window，只做
 * 「归一化描述符(desc) -> 语义化操作记录(record)」的纯变换。
 * 浏览器注入侧 glue 负责把真实 DOM 事件降维成 desc，再交给本模块；
 * Node 侧的 nav/page-open/page-close 也复用本模块生成同构 record。
 *
 * 双端加载：浏览器中暴露 window.__acSemantic；Node 中 module.exports。
 */
(function (global) {
  'use strict';

  var LIMITS = {
    text: 200,      // 可见文字 / 控件名截断
    value: 200,     // 表单值截断（密码仅存掩码与长度）
    path: 160,      // 紧凑路径
    ctx: 160,       // 上下文文字
    fields: 40      // 表单字段摘要条数上限
  };

  function cap(s, n) {
    if (s == null) return '';
    s = String(s).replace(/\s+/g, ' ').trim();
    if (s.length <= n) return s;
    return s.slice(0, n - 1) + '…';
  }

  function maskPassword(s) {
    return '••••••(len=' + String(s == null ? 0 : s.length) + ')';
  }

  var TARGET_KEYS = ['tag', 'role', 'name', 'ctrlType', 'href', 'path', 'value', 'action'];

  /** 归一化 target 描述：只保留白名单字段并截断 */
  function normTarget(t) {
    if (!t || typeof t !== 'object') return undefined;
    var out = {};
    var has = false;
    TARGET_KEYS.forEach(function (k) {
      if (t[k] == null || t[k] === '') return;
      var v = t[k];
      if (k === 'value') v = cap(v, LIMITS.value);
      else if (k === 'path') v = cap(v, LIMITS.path);
      else v = cap(v, LIMITS.text);
      out[k] = v;
      has = true;
    });
    return has ? out : undefined;
  }

  /**
   * 把归一化描述符变成一条语义化操作记录。
   * @param {Object} desc 由注入 glue 或 Node 侧构造：
   *   { kind, type?, ts, page:{url,title}, frame?, mods?, tgt?, ctxText? }
   * kind 取值：click|contextmenu|change|input|focus|key|paste|submit|route|nav|page-open|page-close
   */
  function buildRecord(desc) {
    if (!desc || typeof desc !== 'object') return null;
    var rec = {
      v: 1,
      kind: String(desc.kind || 'unknown'),
      ts: typeof desc.ts === 'number' ? desc.ts : Date.now()
    };
    var page = desc.page || {};
    rec.page = {
      url: cap(page.url || '', 500),
      title: cap(page.title || '', 200)
    };
    if (desc.frame && desc.frame > 0) rec.frameDepth = desc.frame | 0;
    if (Array.isArray(desc.mods) && desc.mods.length) rec.mods = desc.mods.slice(0, 8);

    switch (rec.kind) {
      case 'click':
      case 'contextmenu':
        rec.target = normTarget(desc.tgt) || { tag: 'UNKNOWN' };
        if (desc.clickCount && desc.clickCount > 1) rec.meta = { count: desc.clickCount };
        break;
      case 'change':
      case 'input':
      case 'focus':
        rec.target = normTarget(desc.tgt);
        break;
      case 'submit':
        rec.target = normTarget(desc.tgt); // tag:FORM + action
        if (Array.isArray(desc.fields)) {
          rec.fields = desc.fields.slice(0, LIMITS.fields).map(function (f) {
            var val = f.type === 'password' ? maskPassword(f.value) : cap(f.value, 80);
            return { name: cap(f.name, 60), type: f.type || '', value: val };
          });
        }
        break;
      case 'key':
        rec.key = cap(desc.key || '', 40);
        break;
      case 'paste':
        rec.target = normTarget(desc.tgt);
        if (typeof desc.valueLen === 'number') rec.valueLen = desc.valueLen | 0;
        break;
      case 'route':
        // tgt = 新路由对象（SPA pushState/popstate）
        break;
      case 'nav':
      case 'page-open':
      case 'page-close':
        break;
      default:
        break;
    }
    if (desc.ctxText) rec.ctx = { text: cap(desc.ctxText, LIMITS.ctx) };
    if (rec.page.title === '' && rec.page.url === '') rec.page = undefined;
    return rec;
  }

  var api = { buildRecord: buildRecord, cap: cap, maskPassword: maskPassword, LIMITS: LIMITS };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.__acSemantic = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
