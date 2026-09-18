/**
 * probe-r3r7.js — R3（structural/user-data 边界 + digest.keys 派生视图）/ R4（过度改写）/
 * R6（表示与 provenance，含 name 值位动作）/ R7（递归边界 10 项）/ R9（幂等与确定性）。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { load, SBX, mkRun, runAllText, readLog, fp8 } = require('./lib');
const HEAD = load(SBX);
const S = (n) => 'R8g' + String(n).padStart(2, '0') + 'Zq7xT2mVp';
const out = [];
const say = (s) => { console.log(s); out.push(s); };

// ============================================================ R3
say('===== R3 structural / user-data 边界');
{
  const s = S(1);
  const body = JSON.stringify({
    page: { url: 'https://x.local/a', method: 'GET', steps: 3, evidence: 'e-1' },
    regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },
    data: { sessionMap: { [s]: { sid: 1 } } },
    traceId: '9bf1a2c3d4e5f607',  // 16 hex：含字母+数字、无空白 → isOpaqueKey 判据下会被改名（登记口径）
    items: [{ name: 'a', count: 2 }],
  });
  const runDir = mkRun(HEAD, { bodyRows: [{ seq: 11, file: 'blobs/body-b.json', text: body }] });
  HEAD.runOrganize(runDir);
  const bd = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/evidence/body-digests.ndjson'), 'utf8').split('\n').filter((l) => l.trim())[0]);
  const dg = bd.digest;
  say('  digest.keys = ' + JSON.stringify(dg.keys));
  say('  digest.sample 顶层键 = ' + JSON.stringify(Object.keys(dg.sample)));
  say('  sample.page 键 = ' + JSON.stringify(Object.keys(dg.sample.page)));
  say('  sample.regionsMap 键 = ' + JSON.stringify(Object.keys(dg.sample.regionsMap)));
  say('  sample.data.sessionMap 键 = ' + JSON.stringify(Object.keys(dg.sample.data.sessionMap)) + '  代理=' + fp8(s));
  // 派生视图是否被二次改写：keys[] 中出现 sha256:xxxx 且值 == data.sessionMap.sha256:xxxx（单层）
  const kText = dg.keys.join('|');
  const doubleHash = /sha256:[0-9a-f]{8}[^|]*sha256:[0-9a-f]{8}/.test(kText) || kText.includes('sha256:'.repeat(2));
  say('  digest.keys 是否含双重哈希 = ' + doubleHash);
  say('  keys 含原始键名 sessionMap/data/page = ' + ['sessionMap', 'data', 'page'].every((k) => kText.includes(k)));
  // 结构文档（七清单）键集完整性
  const pages = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/pages.json'), 'utf8'));
  say('  pages[0] 键 = ' + JSON.stringify(Object.keys(pages.pages[0] || pages[0] || {})));
  const cov = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/coverage.json'), 'utf8'));
  say('  coverage 顶层键 = ' + JSON.stringify(Object.keys(cov)));
  const idx = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/index.json'), 'utf8'));
  say('  index 顶层键 = ' + JSON.stringify(Object.keys(idx)));
  const st = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/evidence/structs/snap-00001.json'), 'utf8'));
  say('  struct 顶层键 = ' + JSON.stringify(Object.keys(st)));
  // 安全键保护
  say('  sample.regionsMap.beijing 保留 = ' + ('beijing' in dg.sample.regionsMap));
}

// ============================================================ R4
say('\n===== R4 过度改写量化（典型业务响应 + 结构作用域对照）');
{
  const s = S(2);
  const biz = {
    code: 0, message: 'ok', traceId: '9bf1a2c3d4e5f607', data: {
      userId: 'u-10024', orderId: 'A20260917001', uuid: '3f2b7c9d-1a2b-4c3d-8e9f-0a1b2c3d4e5f',
      createdAt: '2026-09-17T10:00:00Z', updatedAt: '2026-09-17T10:01:00Z', rows_2026_09_17: [1],
      deviceMap: { 'device-8f3a1b': { v: 1 }, 'device-9c2d4e': { v: 2 } },
      regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },
      tokenMap: { 'tok-xyz789': { t: 1 } }, sessionMap: { 'sess-abc123': { s: 1 } },
      profile: { nickname: '张三丰', age: 30 }, phone: '13800000000', email: 'z@example.com', name: '张三丰',
      items: [{ sku: 'X1', qty: 2 }], status: 'paid', mobile: '13911112222', total: 100, pageNum: 1, pageSize: 20,
      secret_channel_alpha: { a: 1 },  // 凭证词根容器
      [s]: { z: 1 },                    // 不经任何容器的根级不透明秘密键（对照）
    },
  };
  const countKeys = (o, acc = { n: 0, list: [] }, prefix = '') => {
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      for (const [k, v] of Object.entries(o)) { acc.n++; acc.list.push(prefix + k); countKeys(v, acc, prefix + k + '.'); }
    } else if (Array.isArray(o)) for (const x of o) countKeys(x, acc, prefix);
    return acc;
  };
  const before = countKeys(biz);
  // 结构作用域（七清单式调用）
  { const e2 = HEAD.createRedactionEngine(HEAD.loadRedactionRules({ env: {} })); const d = JSON.parse(JSON.stringify(biz)); e2.redactDoc(d, 'coverage.json'); 
    const after = countKeys(d); const renamed = before.list.filter((k) => !after.list.includes(k));
    say('  [结构作用域] 键总数=' + before.n + '  被改名=' + renamed.length + ' (' + (100 * renamed.length / before.n).toFixed(1) + '%)  ' + JSON.stringify(renamed)); }
  // user-data 作用域（内容副本式调用）
  { const runDir = mkRun(HEAD, { bodyRows: [{ seq: 12, file: 'blobs/body-biz.json', text: JSON.stringify(biz) }] });
    HEAD.runOrganize(runDir);
    const bd = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/evidence/body-digests.ndjson'), 'utf8').split('\n').filter((l) => l.trim())[0]);
    const after = countKeys(bd.digest.sample);
    say('  [user-data 作用域] 样本键=' + after.n + '（truncateSample 采样上限所致）');
    const keysJoined = bd.digest.keys.join('|');
    const renamedList = [];
    for (const k of ['device-8f3a1b', 'device-9c2d4e', 'tok-xyz789', 'sess-abc123', 'rows_2026_09_17', '9bf1a2c3d4e5f607', s, 'uuid']) {
      if (!keysJoined.includes(k)) renamedList.push(k);
    }
    say('  被改名（抽样判定）= ' + JSON.stringify(renamedList) + ' / 共候选 8');
    const top = countKeys(biz);
    say('  digest.sample 键数 ' + after.n + ' / 原始全树 ' + top.n + ' → 改名率（全树口径）= ' + ((1 - after.n / top.n) * 100).toFixed(1) + '%');
    say('  keys[] 条目数 = ' + bd.digest.keys.length);
    say('  message/regionsMap.beijing 保留 = ' + (keysJoined.includes('message') && keysJoined.includes('beijing')));
    // 值位：phone/email/name
    const text = JSON.stringify(bd.digest.sample);
    say('  值位 phone → ' + (text.includes('138****0000') ? 'masked' : '未掩码') + ' ; email → ' + (text.includes('z***@example.com') ? 'masked' : '未掩码') + ' ; name:"张三丰" → ' + (text.includes('张三丰') ? '明文（KR15 词表不含裸 name，既有规则面）' : 'masked'));
  }
}

// ============================================================ R6
say('\n===== R6 表示与 provenance（含 name 值位动作）');
{
  const s = S(3), ph = '13944445555';
  const struct = {
    'snap-00001.json': {
      format: 'struct-v0.1', v: 1, capturedAt: 1788416000000, url: 'https://fixture.local/c', title: 't', viewport: null, guardrails: {}, legend: {},
      tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'body>input#i', name: s, value: 'v1' }, { tag: 'button', path: 'body>b', name: ph }] },
      landmarks: [{ role: 'region', name: s, path: 'body > section' }], dialogOpen: false, frames: [],
      meta: { visited: 1, nodes: 2, textChars: 4, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    },
  };
  const rows = [{ seq: 41, kind: 'action.focus', target: { tag: 'button', name: s, path: 'body>b' } }];
  const runDir = mkRun(HEAD, { structs: struct, rows });
  HEAD.runOrganize(runDir, { evidence: { shots: 'all', structs: 'all' } });
  const log = readLog(runDir);
  say('  日志条目 = ' + log.length);
  let resolvable = 0, unresolvable = [];
  for (const e of log) {
    const v = HEAD.resolveRedactionWhere(path.join(runDir, 'analysis'), e.where);
    if (v !== undefined) resolvable++; else unresolvable.push(e.where);
  }
  say('  where 可解析 = ' + resolvable + '/' + log.length + (unresolvable.length ? '  不可解析: ' + JSON.stringify(unresolvable) : ''));
  say('  日志含原值 = ' + !!(JSON.stringify(log).includes(s) || JSON.stringify(log).includes(ph)));
  const fpOk = log.filter((e) => e.valueFp && /^sha256:[0-9a-f]{8}$/.test(e.valueFp)).length;
  say('  valueFp 形态合规 = ' + fpOk + '/' + log.length + '；valueFp 等于原值指纹者 = ' + log.filter((e) => e.valueFp === fp8(s) || e.valueFp === fp8(ph)).length);
  // name 值位的 rule/action 如实性：phone-form name 应走 mask（值形态自身动作），不透明名应走 KEY-OPAQUE/hash
  const nameHits = log.filter((e) => e.where.includes('/name') || e.rule.indexOf('VR') === 0 || e.rule === 'KEY-OPAQUE');
  say('  相关条目 = ' + JSON.stringify(log.map((e) => ({ rule: e.rule, action: e.action, where: e.where.slice(0, 70), fp: e.valueFp })), null, 0).slice(0, 700));
  const structText = fs.readFileSync(path.join(runDir, 'analysis/evidence/structs/snap-00001.json'), 'utf8');
  say('  struct 内 phone 名位 → ' + (structText.includes('139****5555') ? 'mask 形态（值位语义，如实）' : (structText.includes(fp8(ph)) ? '指纹代理' : '未知/明文')));
  say('  struct 内不透明名位 → ' + (structText.includes(fp8(s)) ? '指纹代理' : '未代理'));
}

// ============================================================ R7 递归边界 10 项
say('\n===== R7 递归边界 10 项（用户 §5）');
{
  const s = S(4);
  const e = HEAD.createRedactionEngine(HEAD.loadRedactionRules({ env: {} }));
  const W = (text) => ({ rows: [{ payload: { text } }] });
  const D = { userDataKeys: true, fallbackMedium: 'netBody' };
  const cases = [
    ['① 第一层 map 键（串内 JSON）', W(JSON.stringify({ sessionMap: { [s]: {} } })), [s]],
    ['② 三层对象嵌套', W(JSON.stringify({ a: { b: { sessionMap: { [s]: {} } } } })), [s]],
    ['③ 声明式入口 digest.sample', null, [s]],
    ['④ 多层序列化 1–8 层', null, [s]],
    ['⑤ digest.keys[]', null, [s]],
    ['⑥ digest.sample', null, [s]],
    ['⑦ safe 键不误伤', W(JSON.stringify({ regionsMap: { beijing: 1 }, message: 'ok' })), []],
    ['⑧ structural 不改写', null, [s]],
    ['⑨ 两敏感键并存不合并', W(JSON.stringify({ sessionMap: { [s]: {}, [S(5)]: {} } })), [s, S(5)]],
    ['⑩ 同键多次稳定', W(JSON.stringify({ sessionMap: { [s]: {} }, x: { sessionMap: { [s]: {} } } })), [s]],
  ];
  for (const [label, doc, secrets] of cases) {
    if (label.indexOf('③') === 0) {
      const d = { data: { sessionMap: { [s]: { sid: 9 } } } };
      e.redactUserDataKeys(d, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
      const ok = !JSON.stringify(d).includes(s) && JSON.stringify(d).includes(fp8(s));
      say('  ' + label + ' → ' + (ok ? 'PASS' : 'FAIL ' + JSON.stringify(d)));
    } else if (label.indexOf('④') === 0) {
      const res = [];
      for (let n = 1; n <= 8; n++) {
        let text = JSON.stringify({ sessionMap: { [s]: {} } });
        for (let i = 0; i < n; i++) text = JSON.stringify(text);
        const d = W(text);
        e.redactDoc(d, 'evidence/net-ws.ndjson', D);
        const leaked = JSON.stringify(d).includes(s);
        res.push(n + ':' + (leaked ? 'LEAK' : 'clean'));
      }
      say('  ' + label + ' → ' + res.join(' '));
    } else if (label.indexOf('⑤') === 0) {
      const runDir = mkRun(HEAD, { bodyRows: [{ seq: 21, file: 'blobs/body-k.json', text: JSON.stringify({ a: { sessionMap: { [s]: {} } }, [s]: { z: 1 } }) }] });
      HEAD.runOrganize(runDir);
      const bd = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/evidence/body-digests.ndjson'), 'utf8').split('\n').filter((l) => l.trim())[0]);
      const kt = bd.digest.keys.join('|');
      say('  ' + label + ' → 明文=' + kt.includes(s) + ' 代理=' + kt.includes(fp8(s)) + ' keys=' + JSON.stringify(bd.digest.keys).slice(0, 220));
    } else if (label.indexOf('⑥') === 0) {
      const runDir = mkRun(HEAD, { bodyRows: [{ seq: 22, file: 'blobs/body-s.json', text: JSON.stringify({ sessionMap: { [s]: { sid: 1 } } }) }] });
      HEAD.runOrganize(runDir);
      const bd = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/evidence/body-digests.ndjson'), 'utf8').split('\n').filter((l) => l.trim())[0]);
      const st = JSON.stringify(bd.digest.sample);
      say('  ' + label + ' → 明文=' + st.includes(s) + ' 代理=' + st.includes(fp8(s)));
    } else if (label.indexOf('⑧') === 0) {
      const runDir = mkRun(HEAD, { structs: {}, rows: [] });
      HEAD.runOrganize(runDir);
      const st = fs.readFileSync(path.join(runDir, 'analysis/evidence/structs/snap-00001.json'), 'utf8');
      const keys = Object.keys(JSON.parse(st));
      say('  ' + label + ' → struct 顶层键 ' + JSON.stringify(keys) + ' 由示例写入者的原始键集保留 = ' + ['format', 'v', 'tree', 'landmarks'].every((k) => keys.includes(k)));
    } else {
      const d = JSON.parse(JSON.stringify(doc));
      e.redactDoc(d, 'evidence/net-ws.ndjson', D);
      const text = JSON.stringify(d);
      const leaked = secrets.filter((x) => text.includes(x));
      let extra = '';
      if (label.indexOf('⑩') === 0) extra = ' 同代理一致 = ' + (text.split(fp8(s)).length - 1 >= 2) + '（出现 ' + (text.split(fp8(s)).length - 1) + ' 次）';
      say('  ' + label + ' → 明文=' + JSON.stringify(leaked) + extra);
    }
  }
}

// ============================================================ R9
say('\n===== R9 幂等与确定性');
{
  const s = S(6);
  const spec = {
    bodyRows: [{ seq: 31, file: 'blobs/body-i.json', text: JSON.stringify({ sessionMap: { [s]: {} } }) }],
    rows: [{ seq: 32, kind: 'net.ws.frame', wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 20, payload: { text: 'a=' + s } }],
  };
  const treeHashes = (dir) => {
    const m = new Map();
    const walk = (d, rel) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) {
        const rp = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) walk(path.join(d, e.name), rp);
        else m.set(rp, crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex'));
      }
    };
    if (fs.existsSync(dir)) walk(dir, '');
    return m;
  };
  const runDir = mkRun(HEAD, spec);
  const rawA = treeHashes(path.join(runDir, 'raw'));
  HEAD.runOrganize(runDir);
  const a1 = treeHashes(path.join(runDir, 'analysis'));
  HEAD.runOrganize(runDir);
  const a2 = treeHashes(path.join(runDir, 'analysis'));
  const rawB = treeHashes(path.join(runDir, 'raw'));
  const same = JSON.stringify([...a1.entries()].sort()) === JSON.stringify([...a2.entries()].sort());
  const rawSame = JSON.stringify([...rawA.entries()].sort()) === JSON.stringify([...rawB.entries()].sort());
  say('  两轮 analysis 字节一致 = ' + same + '（文件 ' + a1.size + '）; raw 逐字节只读 = ' + rawSame);
  // 同内存文档二次 pass
  const e = HEAD.createRedactionEngine(HEAD.loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [s]: { a: 1 } } }) } }, { sessionMap: { [s]: { b: 2 } } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const first = JSON.stringify(doc), n1 = e.log().length;
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  say('  同内存文档二次 pass 稳定 = ' + (JSON.stringify(doc) === first) + '；台账 1→2 = ' + n1 + '→' + e.log().length);
  const e2 = HEAD.createRedactionEngine(HEAD.loadRedactionRules({ env: {} }));
  const dec = { sessionMap: { [s]: { c: 3 } } };
  e2.redactUserDataKeys(dec, { file: 'f', pointer: '/p', medium: 'netBody' });
  const once = JSON.stringify(dec), m1 = e2.log().length;
  e2.redactUserDataKeys(dec, { file: 'f', pointer: '/p', medium: 'netBody' });
  say('  声明式入口二次调用稳定 = ' + (JSON.stringify(dec) === once) + '；台账 ' + m1 + '→' + e2.log().length);
}
fs.writeFileSync(path.join(__dirname, 'r3r7r9.out'), out.join('\n'), 'utf8');
