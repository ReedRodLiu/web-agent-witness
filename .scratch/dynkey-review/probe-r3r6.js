/**
 * R3 structural/user-data 边界 + R4 碰撞 + R5 表示 + R6 provenance（reviewer 自写）
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const L = require('./probe-lib.js');
const BUILD = process.argv[2];
const R = require(path.join(BUILD, 'dist/src/organize/redaction.js'));
const fp = L.fp;
const SEC = 'RkAAZq7xT2mVp';
const SEC2 = 'RkBBZq7xT2mVp';
const eng = () => R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const J = JSON.stringify;
const OPTS = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };

console.log('===== R3: structural / 安全键 边界（reviewer 自造 fixture） =====');
{
  const e = eng();
  const doc = {
    rows: [{
      seq: 1, ts: 2, kind: 'net.body', for: 'r1', dir: 'response', resourceType: 'xhr',
      digest: {
        truncated: false, origBytes: 10,
        keys: ['a', 'b', SEC],                 // schema 结构键 + 元素
        sample: {
          sessionMap: { [SEC]: { sid: 1 } },   // 凭证容器（应改）
          regionMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },  // 安全映射（不该改）
          page: { url: 'https://x/y', method: 'GET', steps: 2, evidence: 'e-1' }, // schema 同名用户键（不该改）
          seq: 4, ts: 5, kind: 'k',             // schema 同名用户键
        },
      },
    }],
  };
  e.redactDoc(doc, 'evidence/body-digests.ndjson', OPTS);
  const row = doc.rows[0];
  const s = row.digest.sample;
  console.log('  digest.sample.sessionMap keys =', Object.keys(s.sessionMap));
  console.log('  regionMap keys =', Object.keys(s.regionMap), ' (期望 beijing,shanghai 逐字保留)');
  console.log('  page keys =', Object.keys(s.page), ' (期望 url,method,steps,evidence)');
  console.log('  top-level row keys =', Object.keys(row), ' digest keys =', Object.keys(row.digest));
  console.log('  digest.keys[] =', J(row.digest.keys));
}

console.log('\n===== R4a: 同对象代理名撞既有兄弟键 → fail closed =====');
{
  const e = eng();
  const o = { sessionMap: { [SEC]: { sid: 1 }, [fp(SEC)]: { sid: 2 } } };
  try { e.redactUserDataKeys(o, { file: 'f', pointer: '/rows/0/digest/sample', medium: 'netBody' }); console.log('  NO THROW (BAD) ', J(o)); }
  catch (ex) { console.log('  THROW ok | msg=' + ex.message.slice(0, 120) + ' | containsOriginalKey=' + ex.message.includes(SEC)); }
}
console.log('\n===== R4b: 同对象两个不同原键 → 两个不同代理（无合并） =====');
{
  const e = eng();
  const o = { sessionMap: { [SEC]: {}, [SEC2]: {} } };
  e.redactUserDataKeys(o, { file: 'f', pointer: '/p', medium: 'netBody' });
  console.log('  keys =', Object.keys(o.sessionMap), ' distinct=' + (Object.keys(o.sessionMap).length === 2));
}
console.log('\n===== R4c: 真 sha256 前8 碰撞（暴力搜索）→ 行为 =====');
{
  const seen = new Map();
  let coll = null;
  for (let i = 0; i < 4000000 && !coll; i++) {
    const k = 'K' + i;
    const f = fp(k);
    if (seen.has(f)) coll = [seen.get(f), k, f];
    else seen.set(f, k);
  }
  console.log('  collision found =', coll ? J(coll) : '(none in 4M — 概率论上应出现)');
  if (coll) {
    const [a, b, f] = coll;
    const e = eng();
    // 同对象 → 期望 fail closed
    try { e.redactUserDataKeys({ sessionMap: { [a]: {}, [b]: {} } }, { file: 'f', pointer: '/p', medium: 'netBody' }); console.log('  same-object: NO THROW (silent merge!)'); }
    catch (ex) { console.log('  same-object: THROW ok | containsOriginalKey=' + (ex.message.includes(a) || ex.message.includes(b))); }
    // 跨对象 → 检查是否静默合并
    const e2 = eng();
    const o2 = { rows: [{ sample: { sessionMap: { [a]: { v: 1 } } } }, { sample: { sessionMap: { [b]: { v: 2 } } } }] };
    e2.redactUserDataKeys(o2, { file: 'f', pointer: '/rows/0/digest/sample', medium: 'netBody' });
    console.log('  cross-object: out=' + J(o2).slice(0, 200));
    console.log('  cross-object collapsed to same proxy =', J(o2).split(f).length - 1, 'occurrences of', f);
  }
}
console.log('\n===== R4d: 跨文件同键 → 同代理（关联保持） =====');
{
  const e1 = eng(), e2 = eng();
  const a = { sessionMap: { [SEC]: {} } }, b = { tokenMap: { [SEC]: {} } };
  e1.redactUserDataKeys(a, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  e2.redactUserDataKeys(b, { file: 'evidence/net-ws.ndjson', pointer: '/rows/3/payload/text', medium: 'netBody' });
  const k1 = Object.keys(a.sessionMap)[0], k2 = Object.keys(b.tokenMap)[0];
  console.log('  proxyA=' + k1 + ' proxyB=' + k2 + ' equal=' + (k1 === k2) + ' = expected fp=' + fp(SEC));
}
console.log('\n===== R5: 确定性（同输入重复 3 次） + 幂等 =====');
{
  const outs = [];
  for (let i = 0; i < 3; i++) {
    const e = eng();
    const o = { sessionMap: { [SEC]: { sid: 1 } }, deep: { tokenMap: { [SEC2]: {} } } };
    e.redactUserDataKeys(o, { file: 'f', pointer: '/p', medium: 'netBody' });
    outs.push(J(o));
  }
  console.log('  three runs identical =', outs[0] === outs[1] && outs[1] === outs[2], '| ' + outs[0]);
  // 幂等：对已代理对象再跑一次
  const e = eng();
  const o = { sessionMap: { [SEC]: {} } };
  e.redactUserDataKeys(o, { file: 'f', pointer: '/p', medium: 'netBody' });
  const after1 = J(o);
  const logBefore = e.log().length;
  e.redactUserDataKeys(o, { file: 'f', pointer: '/p', medium: 'netBody' });
  console.log('  idempotent =', J(o) === after1, '| extraLogEntries=' + (e.log().length - logBefore));
}
console.log('\n===== R6: provenance（log where/valueFp） =====');
{
  const e = eng();
  const o = { sessionMap: { [SEC]: { sid: 1 } } };
  e.redactUserDataKeys(o, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody', evidence: [7] });
  const log = e.log();
  console.log('  entries =', J(log, null, 0));
  const lt = J(log);
  console.log('  containsOriginalKey=' + lt.includes(SEC) + ' valueFpIsKeyFp=' + (log[0] && log[0].valueFp === fp(SEC)));
  // where 可解析性（落盘后再解）
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ac-rev-r6-'));
  fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'evidence', 'body-digests.ndjson'), J({ seq: 5, digest: { sample: o } }) + '\n', 'utf8');
  console.log('  resolve =', J(R.resolveRedactionWhere(dir, log[0].where)));
}
