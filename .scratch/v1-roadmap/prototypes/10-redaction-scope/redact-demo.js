#!/usr/bin/env node
/**
 * 工单 10 演示（throwaway，plan-only）：
 * 默认规则库草案在合成 fixture（全部自造假值）上的命中演示 + 211e 真实样本键名命中演示。
 * 产出：demo-out/{fixture-in,fixture-redacted,redaction-log}.json + 控制台报告 + selftest 断言。
 * 零依赖（node:crypto）。用法：node redact-demo.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'demo-out');
const SAMPLE_211E = path.join(ROOT, '..', '09-organize-pipeline', 'samples', 'run-2026-09-06T00-20-57-211e', 'analysis', 'endpoints.json');

// ---------- 规则引擎（草案） ----------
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
      // 值形态自适应：键名规则命中但未指定掩码类型时，按值形态选类型化掩码（演示揭示的设计点）
      if (/^1[3-9]\d{9}$/.test(v)) return MASKS.phone(v);
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return MASKS.email(v);
      if (/^(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\./.test(v)) return MASKS.intranetIp(v);
      return MASKS.name(v);
    }
    default: return v;
  }
}
class Engine {
  constructor(rules, mediumOverrides = {}) {
    this.rules = rules;
    this.keyRules = rules.keyRules.map((r) => ({ ...r, re: new RegExp(r.pattern, 'i') }));
    this.valueRules = rules.valueRules.map((r) => ({ ...r, re: new RegExp(r.pattern, 'gi') }));
    this.mediums = { ...rules.mediums };
    for (const [m, on] of Object.entries(mediumOverrides)) this.mediums[m] = { ...this.mediums[m], enabled: on };
    this.log = [];
  }
  mediumOn(m) { return !!(this.mediums[m] && this.mediums[m].enabled); }
  _hit(medium, where, rule, orig, out) {
    this.log.push({ medium, where, rule: rule.id, action: rule.action, valueFp: sha8(orig) });
    return applyAction(rule, orig);
  }
  /** 键名匹配 → 返回命中的键规则 */
  matchKey(key, targets) {
    return this.keyRules.find((r) => targets.includes(r.target) && this.mediumOn(r.mediums[0]) && r.re.test(key)) || null;
  }
  /** 值形态兜底（对文本） */
  redactText(text, medium, where) {
    if (!this.mediumOn(medium) || typeof text !== 'string') return text;
    let out = text;
    for (const r of this.valueRules) {
      if (!r.mediums.includes(medium)) continue;
      out = out.replace(r.re, (...args) => {
        const groups = args.slice(1).filter((a) => typeof a === 'string' || a === undefined).slice(0, args.length - 2);
        const orig = r.hashGroup ? groups[r.hashGroup - 1] : args[0];
        const fp = this._hit(medium, where, r, orig, out);
        if (r.template) return r.template.replace('$1', groups[0] != null ? groups[0] : '').replace('$FP', fp);
        return fp;
      });
    }
    return out;
  }
  /** 键值对：先键名规则，键未命中再对值跑值规则 */
  redactKeyValue(key, value, medium, where, keyTargets) {
    const kr = this.matchKey(key, keyTargets);
    if (kr) return this._hit(medium, where, kr, value);
    if (typeof value === 'string') return this.redactText(value, medium, where);
    return value;
  }
  /** HTTP 头对象 */
  redactHeaders(headers, where) {
    const out = {};
    for (const [k, v] of Object.entries(headers)) {
      const kr = this.keyRules.find((r) => r.target === 'headerKey' && r.mediums.includes('netHeader') && r.re.test(k));
      out[k] = kr ? this._hit('netHeader', `${where}.headers.${k}`, kr, Array.isArray(v) ? v.join('; ') : v) : v;
    }
    return out;
  }
  /** URL：query 值逐个脱敏，路径与其他部分保留 */
  redactUrl(url, where) {
    if (!this.mediumOn('netUrl')) return url;
    const m = url.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
    if (!m || !m[2]) return url;
    const q = m[2].slice(1).split('&').map((kv) => {
      const eq = kv.indexOf('=');
      if (eq < 0) return kv;
      const k = kv.slice(0, eq), v = kv.slice(eq + 1);
      const kr = this.keyRules.find((r) => (r.target === 'jsonKey' || r.target === 'paramKey') && r.mediums.includes('netUrl') && r.re.test(k));
      if (kr) return k + '=' + this._hit('netUrl', `${where}.url.${k}`, kr, decodeURIComponent(v));
      return k + '=' + this.redactText(decodeURIComponent(v), 'netUrl', `${where}.url.${k}`);
    });
    return m[1] + '?' + q.join('&') + (m[3] || '');
  }
  /** JSON 深遍历（键名规则 + 叶子字符串值规则 + JSON 字符串感知递归；keyTargets 按介质选择键规则类） */
  redactJson(node, medium, where, depth = 0, keyTargets = ['jsonKey']) {
    if (depth > 12 || node == null) return node;
    if (Array.isArray(node)) return node.map((x, i) => this.redactJson(x, medium, `${where}[${i}]`, depth + 1, keyTargets));
    if (typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) {
        const kr = this.keyRules.find((r) => keyTargets.includes(r.target) && r.mediums.includes(medium) && r.re.test(k));
        if (kr && v != null && typeof v !== 'object') out[k] = this._hit(medium, `${where}.${k}`, kr, typeof v === 'string' ? v : String(v));
        else out[k] = this.redactJson(v, medium, `${where}.${k}`, depth + 1, keyTargets);
      }
      return out;
    }
    if (typeof node === 'string') {
      const t = node.trimStart();
      if (t.startsWith('{') || t.startsWith('[')) {
        try { return JSON.stringify(this.redactJson(JSON.parse(node), medium, where, depth + 1, keyTargets)); } catch (e) { /* 非 JSON，走文本 */ }
      }
      return this.redactText(node, medium, where);
    }
    return node;
  }
  stats() {
    const byRule = {}, byMedium = {}, byAction = {};
    for (const e of this.log) {
      byRule[e.rule] = (byRule[e.rule] || 0) + 1;
      byMedium[e.medium] = (byMedium[e.medium] || 0) + 1;
      byAction[e.action] = (byAction[e.action] || 0) + 1;
    }
    return { total: this.log.length, byRule, byMedium, byAction };
  }
}

// ---------- 合成 fixture（全部自造假值，DEMO 标记） ----------
const DEMO = {
  token: 'DEMO_TOKEN_9f3a7c1e5b2d8a4f',           // 假 API token
  jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkZW1vIn0.SflKxwRJSMeKKF2QT4f', // 假 JWT（header.payload 真形态，签名假）
  cookie: 'DEMO_SESSIONID=abc123def456ghi; DEMO_SID=xyz789',
  phone: '13800000000',                            // 演示用手机号形态
  email: 'demo.user@example.com',
  idcard: '110101199001010011',                    // 假身份证形态
  ip1: '192.168.1.100',
  ip2: '10.0.14.3',
  password: 'Dem0!Passw0rd',
  username: '张三丰',
  lsToken: 'DEMO_LS_TOKEN_aaa111bbb222',
};
function buildFixture() {
  return {
    desc: '合成 fixture：六介质场景，敏感值全部为自造假值（DEMO_* 前缀 / 公开示例段）',
    scenarios: {
      A_netRequest: {
        seq: 142,
        kind: 'net.request',
        page: { url: 'https://demo-internal.example.com/app/order/list?token=' + DEMO.token + '&phone=' + DEMO.phone + '&tab=all' },
        req: {
          method: 'POST',
          url: 'https://demo-internal.example.com/app/order/list?token=' + DEMO.token + '&phone=' + DEMO.phone + '&tab=all',
          headers: {
            'Authorization': 'Bearer ' + DEMO.jwt,
            'Cookie': DEMO.cookie,
            'X-Api-Key': DEMO.token,
            'Content-Type': 'application/json',
            'X-Forwarded-For': DEMO.ip2,
          },
        },
      },
      B_netRequestBody: {
        seq: 143,
        kind: 'net.body',
        for: 'req:142',
        body: {
          username: DEMO.username,
          password: DEMO.password,
          phone: DEMO.phone,
          email: DEMO.email,
          idcard: DEMO.idcard,
          notifyUrl: 'http://' + DEMO.ip1 + ':8080/callback?access_token=' + DEMO.token,
          csrf_token: DEMO.token,
          remark: '联系 13911112222 或 admin@corp.example.cn，服务器 10.0.14.3',
        },
      },
      C_struct_nodes: {
        seq: 201,
        snapId: 'snap-0007',
        nodes: [
          { t: 'input', name: '联系电话', value: DEMO.phone },
          { t: 'div', text: '备份服务器地址 192.168.1.100，管理员 demo.user@example.com' },
          { t: 'code', text: 'token = "' + DEMO.lsToken + '"' },
        ],
      },
      D_storage: {
        seq: 88,
        kind: 'meta.storage',
        localStorage: {
          'access_token': DEMO.lsToken,
          'user_profile': JSON.stringify({ phone: DEMO.phone, realname: DEMO.username, email: DEMO.email }),
          'theme': 'dark',
          'session_ticket': DEMO.token,
        },
        sessionStorage: { 'captcha_key': DEMO.token },
      },
      E_console: {
        seq: 310,
        kind: 'console.log',
        text: '登录请求失败: user=13800000000 err=timeout at 10.0.14.3, retry with Bearer ' + DEMO.jwt,
      },
      F_actionInput: {
        seq: 55,
        kind: 'action.input',
        target: { tag: 'input', ctrlType: 'text', name: 'phone', path: 'form > input[name=phone]' },
        value: DEMO.phone,
      },
      G_actionInputAnon: {
        seq: 56,
        kind: 'action.input',
        target: { tag: 'textarea', ctrlType: 'textarea', path: 'div.editor > textarea' },
        value: '联系 demo.user@example.com，内网 192.168.1.100',
      },
    },
  };
}

// ---------- 跑演示 ----------
function runDemo(engine) {
  const f = buildFixture();
  const s = f.scenarios;
  const redacted = {
    desc: f.desc,
    scenarios: {
      A_netRequest: { ...s.A_netRequest, page: { url: engine.redactUrl(s.A_netRequest.page.url, 'seq:142') }, req: { ...s.A_netRequest.req, url: engine.redactUrl(s.A_netRequest.req.url, 'seq:142'), headers: engine.redactHeaders(s.A_netRequest.req.headers, 'seq:142') } },
      B_netRequestBody: { ...s.B_netRequestBody, body: engine.redactJson(s.B_netRequestBody.body, 'netBody', 'seq:143') },
      C_struct_nodes: { ...s.C_struct_nodes, nodes: s.C_struct_nodes.nodes.map((n, i) => ({ ...n, name: n.name ? engine.redactText(n.name, 'struct', `snap-0007.node[${i}].name`) : n.name, value: n.value ? engine.redactText(n.value, 'struct', `snap-0007.node[${i}].value`) : n.value, text: n.text ? engine.redactText(n.text, 'struct', `snap-0007.node[${i}].text`) : n.text })) },
      D_storage: { ...s.D_storage, localStorage: engine.redactJson(s.D_storage.localStorage, 'storage', 'seq:88', 0, ['jsonKey', 'storageKey']), sessionStorage: engine.redactJson(s.D_storage.sessionStorage, 'storage', 'seq:88', 0, ['jsonKey', 'storageKey']) },
      E_console: { ...s.E_console, text: engine.redactText(s.E_console.text, 'console', 'seq:310') },
      F_actionInput: { ...s.F_actionInput, value: engine.redactKeyValue('phone', s.F_actionInput.value, 'action', 'seq:55', ['jsonKey']) },
      G_actionInputAnon: { ...s.G_actionInputAnon, value: engine.redactText(s.G_actionInputAnon.value, 'action', 'seq:56') },
    },
  };
  return { fixtureIn: f, redacted };
}

// ---------- selftest ----------
let PASS = 0, FAIL = 0;
function T(id, name, fn) {
  try { fn(); console.log(`  ✅ ${id} ${name}`); PASS++; }
  catch (e) { console.log(`  ❌ ${id} ${name}\n      ${e.message}`); FAIL++; }
}
const assert = (c, msg) => { if (!c) throw new Error(msg); };

console.log('== selftest ==');
const eng = new Engine(require('./rules-draft.json'));
const { fixtureIn, redacted } = runDemo(eng);
const S = redacted.scenarios;
const origValues = Object.values(DEMO);

T('T1', 'Authorization 头 → hash，原值消失', () => {
  const v = S.A_netRequest.req.headers['Authorization'];
  assert(v.startsWith('sha256:'), '应为 sha256: 前缀，got ' + v);
  assert(!v.includes(DEMO.jwt), '不得包含原 JWT');
});
T('T2', 'Cookie 头 → hash', () => {
  assert(S.A_netRequest.req.headers['Cookie'].startsWith('sha256:'), 'Cookie 应 hash');
});
T('T3', 'X-Api-Key → 模式规则 KR03 命中 hash', () => {
  assert(S.A_netRequest.req.headers['X-Api-Key'].startsWith('sha256:'), 'X-Api-Key 应 hash');
});
T('T4', 'URL query：token/phone 脱敏，普通参数与路径保留', () => {
  const u = S.A_netRequest.req.url;
  assert(u.includes('/app/order/list?'), '路径应保留: ' + u);
  assert(/token=sha256:[0-9a-f]{8}/.test(u), 'token 应 hash: ' + u);
  assert(u.includes('phone=138****0000'), 'phone 应掩码: ' + u);
  assert(u.includes('tab=all'), '普通参数保留: ' + u);
  assert(!u.includes(DEMO.token), '原 token 不得残留');
});
T('T5', 'body.password → <password> 占位，键保留', () => {
  assert(S.B_netRequestBody.body.password === '<password>', '应 <password>, got ' + S.B_netRequestBody.body.password);
  assert('password' in S.B_netRequestBody.body, '键应保留');
});
T('T6', 'body.username（中文姓名）→ 掩码', () => {
  assert(S.B_netRequestBody.body.username === '张*丰', '应 张*丰, got ' + S.B_netRequestBody.body.username);
});
T('T7', 'body.idcard → <idcard> 占位', () => {
  assert(S.B_netRequestBody.body.idcard === '<idcard>', '应 <idcard>');
});
T('T8', 'body 内网 IP → 网段掩码；正文自由文本手机号/邮箱同步命中', () => {
  assert(S.B_netRequestBody.body.notifyUrl.startsWith('http://192.168.*.*:8080'), 'IP 应掩码: ' + S.B_netRequestBody.body.notifyUrl);
  assert(/access_token=sha256:[0-9a-f]{8}/.test(S.B_netRequestBody.body.notifyUrl), 'access_token 应 hash: ' + S.B_netRequestBody.body.notifyUrl);
  assert(S.B_netRequestBody.body.csrf_token.startsWith('sha256:'), 'csrf_token 应 hash');
  assert(S.B_netRequestBody.body.remark.includes('139****2222'), '自由文本手机号应命中: ' + S.B_netRequestBody.body.remark);
  assert(S.B_netRequestBody.body.remark.includes('a***@corp.example.cn'), '自由文本邮箱应命中');
  assert(S.B_netRequestBody.body.remark.includes('10.0.*.*'), '正文内网 IP 应掩码');
});
T('T9', 'struct 节点文本：JWT hash / LS token hash / IP+邮箱掩码', () => {
  const n = S.C_struct_nodes.nodes;
  assert(n[0].value === '138****0000', 'input.value 手机号掩码');
  assert(n[1].text.includes('192.168.*.*') && n[1].text.includes('d***@example.com'), '文本 IP/邮箱掩码: ' + n[1].text);
  assert(n[2].text.includes('sha256:'), 'code 内 token 应 hash: ' + n[2].text);
});
T('T10', 'LocalStorage：access_token/session_ticket hash，user_profile 递归脱敏，theme 不动', () => {
  const ls = S.D_storage.localStorage;
  assert(ls['access_token'].startsWith('sha256:'), 'access_token 应 hash');
  assert(ls['session_ticket'].startsWith('sha256:'), 'session_ticket 应 hash');
  assert(JSON.parse(ls['user_profile']).phone === '138****0000', '嵌套 profile.phone 应掩码');
  assert(ls['theme'] === 'dark', '非敏感键不动');
  assert(S.D_storage.sessionStorage['captcha_key'].startsWith('sha256:'), 'captcha_key 应 hash');
});
T('T11', 'console 文本：手机号/IP/JWT 命中；关闭 console 开关后零命中（介质开关演示）', () => {
  assert(S.E_console.text.includes('138****0000') && S.E_console.text.includes('10.0.*.*'), 'console 应命中: ' + S.E_console.text);
  assert(!S.E_console.text.includes(DEMO.jwt), 'JWT 不得残留');
  const eng2 = new Engine(require('./rules-draft.json'), { console: false });
  const r2 = runDemo(eng2).redacted.scenarios;
  assert(r2.E_console.text === fixtureIn.scenarios.E_console.text, '关闭 console 后应原文透传');
  assert(eng2.log.every((e) => e.medium !== 'console'), '日志不应有 console 条目');
});
T('T12', 'action.input：具名控件 phone 键名命中掩码；匿名控件值形态兜底命中', () => {
  assert(S.F_actionInput.value === '138****0000', '具名控件应掩码: ' + S.F_actionInput.value);
  assert(S.G_actionInputAnon.value.includes('d***@example.com') && S.G_actionInputAnon.value.includes('192.168.*.*'), '匿名控件值应兜底命中: ' + S.G_actionInputAnon.value);
});
T('T13', '同值同 hash（关联性保留演示）', () => {
  const fps = eng.log.filter((e) => e.valueFp === sha8(DEMO.token)).length;
  assert(fps >= 4, 'DEMO_TOKEN 出现于 ≥4 处应同指纹，got ' + fps);
});
T('T14', '脱敏日志：条目数=命中数、含位置指针+规则+动作+指纹；日志与脱敏产物均不含任何原值', () => {
  assert(eng.log.length >= 20, '命中应 ≥20, got ' + eng.log.length);
  for (const e of eng.log) assert(e.where && e.rule && e.action && e.valueFp, '日志条目字段完整');
  const blob = JSON.stringify({ redacted, log: eng.log });
  for (const v of origValues) assert(!blob.includes(v), '原值泄漏: ' + v);
});
T('T15', '私钥块 drop 演示', () => {
  const eng3 = new Engine(require('./rules-draft.json'));
  const out = eng3.redactText('key data -----BEGIN RSA PRIVATE KEY----- MIIB\nabc -----END RSA PRIVATE KEY----- done', 'netBody', 't15');
  assert(!out.includes('MIIB') && out.includes('done'), '私钥块应删除: ' + out);
});

// ---------- 211e 真实样本键名命中 ----------
console.log('\n== 211e 真实样本（baidu，公开站，键名级演示）==');
let realHitRows = [];
try {
  const eps = require(SAMPLE_211E).endpoints;
  const engR = new Engine(require('./rules-draft.json'));
  const keyRe = engR.keyRules.filter((r) => r.target === 'jsonKey').map((r) => r);
  for (const ep of eps) for (const pk of ep.paramKeys || []) {
    const hit = keyRe.find((r) => r.re.test(pk.key));
    if (hit) realHitRows.push({ endpoint: ep.endpoint, key: pk.key, n: pk.n, rule: hit.id, action: hit.action });
  }
  console.log(`  paramKeys 键名总次数：${eps.reduce((a, e) => a + (e.paramKeys || []).length, 0)}，键名规则命中 ${realHitRows.length} 组：`);
  const seen = new Set();
  for (const r of realHitRows) {
    const k = r.rule + ':' + r.key.toLowerCase();
    if (seen.has(k)) continue; seen.add(k);
    console.log(`    - ${r.endpoint}  paramKey=${r.key}  → ${r.rule}/${r.action}`);
  }
  if (realHitRows.length === 0) console.log('    （零命中——公开搜索站本就无凭证参数，符合预期）');
} catch (e) { console.log('  ⚠️ 211e 演示跳过: ' + e.message); }

// ---------- 输出 ----------
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'fixture-in.json'), JSON.stringify(fixtureIn, null, 1));
fs.writeFileSync(path.join(OUT, 'fixture-redacted.json'), JSON.stringify(redacted, null, 1));
const logDoc = {
  v: 1, kind: 'b-archive.redaction-log', ruleProfile: 'default-v0.1-draft',
  note: '脱敏日志草案形态：每条=介质+位置指针(where)+规则id+动作+原值指纹。指纹用于审计核对与同值关联，不含原值；where 指回 timeline seq / snap id / 键路径，三方对应：A 类原文(seq) ↔ B 类脱敏值(evidence seq 不变) ↔ 日志(where)。',
  entries: eng.log, stats: eng.stats(),
};
fs.writeFileSync(path.join(OUT, 'redaction-log.json'), JSON.stringify(logDoc, null, 1));
console.log(`\n== 统计 ==\n${JSON.stringify(eng.stats(), null, 1)}`);
console.log(`\n产物 → demo-out/{fixture-in,fixture-redacted,redaction-log}.json`);
console.log(`\nselftest: ${PASS} PASS / ${FAIL} FAIL`);
process.exit(FAIL ? 1 : 0);
