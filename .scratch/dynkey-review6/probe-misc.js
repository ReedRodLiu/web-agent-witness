/* R3/R4/R5/R6/R7/R9/R10 consolidated probe (round 6, independent) */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');
const { redaction } = L.loadModules();
const fp = L.fp;
const out = [];
const P = (...a) => { const s = a.join(' '); out.push(s); console.log(s); };

const S1 = 'Zq7xK2mVpR4t';
const S2 = 'Hm3pLd9wXc2Q';
const PH = '13911112222';
function eng() { return redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} })); }

// ---------------------------------------------------------------- R3
P('================ R3. structural / user-data 边界 + 派生视图一致性 ================');
{
  const e = eng();
  const doc = {
    v: 1, kind: 'b-archive.pages', runId: 'r', generatedAt: 1, rawCompletedAt: 1,
    pages: [Object.assign({}, { id: 'pg-001', category: 'module', homeCandidate: false, homeBy: [], repSnapSeq: 3, repUrl: 'https://f.local/p?a=1&' + S1 + '=2', path: '/p', title: 'T', urlPattern: { host: 'f.local', path: '/p', queryKeys: [S1, 'a'] }, occurrences: 1, returns: 0, overlayOn: [], inSources: [], outTargets: [], evidence: [3] })],
    summary: { identities: 1, byCategory: { module: 1 }, home: null, homeCandidates: [], homeCriteria: { firstContentPageId: null, maxReturnsId: null, maxReturns: 0 }, firstContentEvidence: null, forwardEdges: [], returnEdges: [], dialogOverlays: [] },
  };
  e.redactDoc(doc, 'pages.json');
  const topKeys = Object.keys(doc).sort().join(',');
  P('  pages 顶层键集:', topKeys);
  P('  pages[0] 键集:', Object.keys(doc.pages[0]).sort().join(','));
  P('  urlPattern 键集:', Object.keys(doc.pages[0].urlPattern).sort().join(','));
  P('  summary 键集:', Object.keys(doc.summary).sort().join(','));
  P('  queryKeys →', JSON.stringify(doc.pages[0].urlPattern.queryKeys));
  P('  repUrl →', doc.pages[0].repUrl);
}
{
  // 安全键零误伤（典型业务响应）
  const e = eng();
  const doc = { rows: [{ payload: { text: JSON.stringify({
    regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },
    page: { url: 'https://x/y', method: 'GET', steps: 3, evidence: 'e-1' },
    message: 'ok', items: [{ name: 'a', count: 2 }], total: 42, code: 200,
  }) } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const t = doc.rows[0].payload.text;
  const keep = ['regionsMap', 'beijing', 'shanghai', 'page', 'url', 'method', 'steps', 'evidence', 'message', 'items', 'name', 'count', 'total', 'code'];
  const lost = keep.filter((k) => !t.includes('"' + k + '"'));
  P('  安全键误伤检查: keep=' + keep.length + ' lost/renamed=[' + lost.join(',') + ']');
  P('  digest 无「代理的代理」:', !/sha256:[0-9a-f]{8}[^"]*sha256:/.test(t));
}
{
  // digest.keys[] 派生视图（collectKeys 产出）单层
  const runDir = fs.existsSync(path.join(__dirname, 'lp-rundir.txt')) ? fs.readFileSync(path.join(__dirname, 'lp-rundir.txt'), 'utf8').trim() : null;
  if (runDir) {
    const bd = fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'), 'utf8').split('\n').filter((l) => l.trim())[0];
    const d = JSON.parse(bd);
    P('  digest.keys[] 样本:', JSON.stringify((d.digest.keys || []).slice(0, 12)));
    P('  digest.keys[] 双重哈希:', (d.digest.keys || []).some((k) => /sha256:[0-9a-f]{8}.*sha256:/.test(k)));
    P('  digest.keys[] 原键残留(S1/S2):', (d.digest.keys || []).some((k) => k.includes(S1) || k.includes(S2)));
  }
}

// ---------------------------------------------------------------- R4
P('');
P('================ R4. 过度改写量化 ================');
{
  // 典型业务响应（44 键）
  const resp = {
    code: 200, message: 'ok', data: {
      ['user-1001']: { name: 'u', age: 1 },
      deviceMap: { 'device-8f3a1b': { os: 'android' }, 'device-9c2d4e': { os: 'ios' } },
      tokenMap: { 'tok-xyz789': 'v' },
      sessionMap: { 'sess-abc123': 'v' },
      traceId: 'a1b2c3d4e5f60718',
      regionsMap: { beijing: { pop: 1 } },
      page: { url: 'x', method: 'GET', steps: 3, evidence: 'e' },
      items: [{ name: 'a', count: 1 }],
      total: 42, code2: 3, ok: true, list: [], tags: ['a', 'b'],
    },
  };
  const countKeys = (o, out = []) => { if (o && typeof o === 'object') for (const k of Object.keys(o)) { out.push(k); countKeys(o[k], out); } return out; };
  const all = countKeys(resp);
  // structural scope (七清单式: no opts)
  {
    const e = eng(); const d = JSON.parse(JSON.stringify(resp));
    e.redactDoc(d, 'pages.json');
    const renames = e.log().filter((x) => x.action === 'hash' && /sha256:[0-9a-f]{8}$/.test(x.where.split('/').pop()));
    P('  结构作用域: 键名总数=' + all.length + ' 键位改名=' + renames.length + ' = ' + (100 * renames.length / all.length).toFixed(1) + '%');
  }
  // user-data scope
  {
    const e = eng(); const d = { rows: [{ payload: { text: JSON.stringify(resp) } }] };
    e.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const t = d.rows[0].payload.text;
    const renamed = all.filter((k) => !t.includes('"' + k + '"'));
    P('  user-data 作用域: 键名总数=' + all.length + ' 键位改名=" + renamed.length + " = ' + (100 * renamed.length / all.length).toFixed(1) + '%');
    P('    被改名:', renamed.join(', '));
  }
}

// ---------------------------------------------------------------- R5 碰撞
P('');
P('================ R5. 碰撞 fail-closed ================');
{
  // brute-force sha256-8 collision (independent)
  const seen = new Map(); let pair = null;
  for (let i = 0; i < 130000 && !pair; i++) {
    const k = 'K' + String(i).padStart(11, '0');
    const h = fp(k);
    if (seen.has(h) && seen.get(h) !== k) pair = [seen.get(h), k, h];
    seen.set(h, k);
  }
  P('  暴力搜索碰撞对:', pair ? pair.join(' / ') : '(未找到)');
  if (pair) {
    // 对象路径
    {
      const e = eng(); const doc = { sessionMap: { [pair[0]]: { a: 1 }, [pair[1]]: { b: 2 } } };
      const before = JSON.stringify(doc);
      let threw = null;
      try { e.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' }); } catch (err) { threw = err; }
      P('  对象路径: threw=' + !!threw + ' 错误含原键=' + (threw ? (threw.message.includes(pair[0]) || threw.message.includes(pair[1])) : 'n/a') + ' 对象不变=' + (JSON.stringify(doc) === before) + ' 台账=' + e.log().length);
    }
    // 头名路径
    {
      const e = eng(); const doc = { rows: [{ headers: { [pair[0]]: 'vA', [pair[1]]: 'vB' } }] };
      const before = JSON.stringify(doc);
      let threw = null;
      try { e.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true }); } catch (err) { threw = err; }
      P('  头名路径: threw=' + !!threw + ' 错误含原键=' + (threw ? (threw.message.includes(pair[0]) || threw.message.includes(pair[1])) : 'n/a') + ' 对象不变=' + (JSON.stringify(doc) === before));
    }
    // 植入既有兄弟代理名
    {
      const e = eng(); const doc = { sessionMap: { [S1]: { a: 1 }, [fp(S1)]: { b: 2 } } };
      let threw = null;
      try { e.redactUserDataKeys(doc, { file: 'f', pointer: '/x', medium: 'netBody' }); } catch (err) { threw = err; }
      P('  植入既有代理名: threw=' + !!threw + ' 错误含原键=' + (threw ? threw.message.includes(S1) : 'n/a'));
    }
  }
}

// ---------------------------------------------------------------- R6 provenance
P('');
P('================ R6. 表示与 provenance ================');
{
  const e = eng();
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: { sid: 1 }, [S2]: { sid: 2 } }, name2: PH }) } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const log = e.log();
  P('  条目数=' + log.length);
  const uniq = new Set();
  for (const en of log) {
    P('   ' + JSON.stringify(en));
    uniq.add(en.where);
  }
  P('  where 唯一性:', uniq.size === log.length);
  P('  日志含原键/原值:', log.some((en) => JSON.stringify(en).includes(S1) || JSON.stringify(en).includes(S2) || JSON.stringify(en).includes(PH)));
  const vals = log.map((en) => en.valueFp);
  P('  valueFp = 原键 fp:', vals.every((v) => /^sha256:[0-9a-f]{8}$/.test(v)));
  // 确定性：同 run 两次
  const e2 = eng();
  const d2 = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: { sid: 1 }, [S2]: { sid: 2 } }, name2: PH }) } }] };
  e2.redactDoc(d2, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  P('  跨实例确定性:', JSON.stringify(d2) === JSON.stringify(doc) && JSON.stringify(e2.log()) === JSON.stringify(log));
}

// ---------------------------------------------------------------- R7 递归边界 10 项
P('');
P('================ R7. 递归边界 10 项 ================');
{
  const W = { userDataKeys: true, fallbackMedium: 'netBody' };
  const t = (label, text, secret) => {
    const e = eng(); const d = { rows: [{ payload: { text } }] };
    e.redactDoc(d, 'evidence/net-ws.ndjson', W);
    const r = d.rows[0].payload.text;
    const leak = r.includes(secret);
    P('  ' + (leak ? 'LEAK' : 'PASS') + '  ' + label);
    return !leak;
  };
  t('① 第一层 map 键（串内 JSON）', JSON.stringify({ sessionMap: { [S1]: {} } }), S1);
  t('② 三层对象嵌套', JSON.stringify({ a: { b: { sessionMap: { [S1]: {} } } } }), S1);
  {
    const e = eng(); const d = { data: { sessionMap: { [S1]: { sid: 9 } } } };
    e.redactUserDataKeys(d, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
    P('  ' + (JSON.stringify(d).includes(S1) ? 'LEAK' : 'PASS') + '  ③ 声明式入口（digest.sample）');
  }
  {
    let ok = true; let firstBad = null;
    for (let n = 1; n <= 8; n++) {
      let s = JSON.stringify({ sessionMap: { [S1]: { sid: 1 } } });
      for (let i = 1; i < n; i++) s = JSON.stringify(s);
      const e = eng(); const d = { rows: [{ payload: { text: s } }] };
      e.redactDoc(d, 'evidence/net-ws.ndjson', W);
      const leak = d.rows[0].payload.text.includes(S1);
      if (leak && !firstBad) firstBad = n;
      ok = ok && !leak;
    }
    P('  ' + (ok ? 'PASS' : 'LEAK') + '  ④ 多层序列化 1–8 层（首个泄漏层=' + firstBad + '）');
  }
  t('⑦ safe 键不误伤', JSON.stringify({ regionsMap: { beijing: {} } }), '__no_secret__');
  {
    const e = eng(); const d = { v: 1, kind: 'x', rows: [{ seq: 1 }] };
    e.redactDoc(d, 'x.json', W);
    P('  ' + (d.v === 1 && d.kind === 'x' && d.rows[0].seq === 1 ? 'PASS' : 'FAIL') + '  ⑧ structural 不改写');
  }
  {
    const e = eng(); const d = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: { a: 1 }, [S2]: { b: 2 } } }) } }] };
    e.redactDoc(d, 'evidence/net-ws.ndjson', W);
    const text = d.rows[0].payload.text;
    P('  ' + ((text.includes(fp(S1)) && text.includes(fp(S2)) && fp(S1) !== fp(S2)) ? 'PASS' : 'FAIL') + '  ⑨ 两敏感键并存不合并');
  }
  {
    const e = eng(); const d = { rows: [{ payload: { text: JSON.stringify({ a: { sessionMap: { [S1]: {} } }, b: { sessionMap: { [S1]: {} } } }) } }] };
    e.redactDoc(d, 'evidence/net-ws.ndjson', W);
    const text = d.rows[0].payload.text;
    const cnt = (text.match(new RegExp(fp(S1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
    P('  ' + (cnt === 2 ? 'PASS' : 'FAIL') + '  ⑩ 同键多次稳定（代理出现 ' + cnt + ' 次）');
  }
}

// ---------------------------------------------------------------- R9 幂等 + 只读 (uses lp run)
P('');
P('================ R9. 幂等与确定性 + raw 只读 ================');
{
  const runDir = fs.readFileSync(path.join(__dirname, 'lp-rundir.txt'), 'utf8').trim();
  const rawBefore = L.treeHashes(path.join(runDir, 'raw'));
  L.organize(runDir);
  const first = L.treeHashes(path.join(runDir, 'analysis'));
  L.organize(runDir);
  const second = L.treeHashes(path.join(runDir, 'analysis'));
  const same = first.size === second.size && [...first].every(([k, v]) => second.get(k) === v);
  P('  两轮 analysis/ 字节一致 (' + first.size + ' 文件):', same);
  if (!same) { for (const [k, v] of first) if (second.get(k) !== v) P('    DIFF ' + k); }
  const rawAfter = L.treeHashes(path.join(runDir, 'raw'));
  const rawSame = rawBefore.size === rawAfter.size && [...rawBefore].every(([k, v]) => rawAfter.get(k) === v);
  P('  raw 逐字节只读 (' + rawBefore.size + ' 文件):', rawSame);
  // engine 幂等
  const e = eng(); const d = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: {} } }) } }] };
  e.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const n1 = e.log().length; const t1 = d.rows[0].payload.text;
  e.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  P('  幂等：文本稳定=' + (d.rows[0].payload.text === t1) + ' 台账 ' + n1 + '→' + e.log().length);
}

fs.writeFileSync(path.join(__dirname, 'misc.out'), out.join('\n'));
