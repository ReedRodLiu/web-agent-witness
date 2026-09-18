/**
 * probe-r7b.js — R7 递归边界剩余项（⑧⑨⑩）+ R9（幂等/确定性/二次 pass）。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { load, SBX, mkRun, readLog, fp8 } = require('./lib');
const HEAD = load(SBX);
const S = (n) => 'R9k' + String(n).padStart(2, '0') + 'Zq7xT2mVp';

// ⑧ structural 不改写（用默认 struct 分支）
{
  const runDir = mkRun(HEAD, { rows: [] });
  HEAD.runOrganize(runDir);
  const st = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/evidence/structs/snap-00001.json'), 'utf8'));
  const keys = Object.keys(st);
  console.log('⑧ struct 顶层键 = ' + JSON.stringify(keys));
  console.log('   保留 format/tree/landmarks/legend = ' + ['format', 'tree', 'landmarks', 'legend'].every((k) => keys.includes(k)));
  const pages = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/pages.json'), 'utf8'));
  console.log('   pages[0] 键集 = ' + JSON.stringify(Object.keys(pages.pages[0])));
  console.log('   pages[0].urlPattern 键集 = ' + JSON.stringify(Object.keys(pages.pages[0].urlPattern)));
  const cov = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/coverage.json'), 'utf8'));
  console.log('   coverage 顶层键 = ' + JSON.stringify(Object.keys(cov)));
  const idx = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/index.json'), 'utf8'));
  console.log('   index 顶层键 = ' + JSON.stringify(Object.keys(idx)));
  const ep = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/endpoints.json'), 'utf8'));
  console.log('   endpoints 顶层键 = ' + JSON.stringify(Object.keys(ep)));
  const fl = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/flows.json'), 'utf8'));
  console.log('   flows 顶层键 = ' + JSON.stringify(Object.keys(fl)));
  const sn = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/snapshots.json'), 'utf8'));
  console.log('   snapshots 顶层键 = ' + JSON.stringify(Object.keys(sn)));
  const cor = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/correlation.json'), 'utf8'));
  console.log('   correlation 顶层键 = ' + JSON.stringify(Object.keys(cor)));
  // 代理名作对象键注入七清单 = 0？
  const all = ['pages.json', 'snapshots.json', 'flows.json', 'endpoints.json', 'correlation.json', 'coverage.json', 'index.json']
    .map((f) => fs.readFileSync(path.join(runDir, 'analysis', f), 'utf8')).join('\n');
  const m = all.match(/"sha256:[0-9a-f]{8}":/g) || [];
  console.log('   七清单/索引中「代理名作对象键」实例 = ' + m.length);
}
// ⑨ 两敏感键并存不合并（生产面：digest.sample）
{
  const s1 = S(1), s2 = S(2);
  const runDir = mkRun(HEAD, { bodyRows: [{ seq: 21, file: 'blobs/body-2k.json', text: JSON.stringify({ sessionMap: { [s1]: { sid: 1 }, [s2]: { sid: 2 } } }) }] });
  HEAD.runOrganize(runDir);
  const bd = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/evidence/body-digests.ndjson'), 'utf8').split('\n').filter((l) => l.trim())[0]);
  const kk = Object.keys(bd.digest.sample.sessionMap);
  console.log('⑨ digest.sample.sessionMap 键 = ' + JSON.stringify(kk) + '  （两个代理不合并 = ' + (kk.length === 2) + '）');
}
// ⑩ 同键多次稳定（生产面）
{
  const s = S(3);
  const runDir = mkRun(HEAD, { bodyRows: [
    { seq: 22, file: 'blobs/body-m1.json', text: JSON.stringify({ sessionMap: { [s]: { a: 1 } } }) },
    { seq: 23, file: 'blobs/body-m2.json', text: JSON.stringify({ other: { sessionMap: { [s]: { b: 2 } } } }) },
  ] });
  HEAD.runOrganize(runDir);
  const t = fs.readFileSync(path.join(runDir, 'analysis/evidence/body-digests.ndjson'), 'utf8');
  const n = t.split(fp8(s)).length - 1;
  console.log('⑩ 同键两处出现同一代理，出现次数 = ' + n + ' ; 原文残留 = ' + t.includes(s));
}
// R9：两轮字节一致 + raw 只读 + 二次 pass + 声明式入口
{
  const s = S(4);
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
  const runDir = mkRun(HEAD, {
    bodyRows: [{ seq: 31, file: 'blobs/body-i.json', text: JSON.stringify({ sessionMap: { [s]: {} } }) }],
    rows: [{ seq: 32, kind: 'net.ws.frame', wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 20, payload: { text: '{"' + s + '":1}' } }],
  });
  const rawA = treeHashes(path.join(runDir, 'raw'));
  HEAD.runOrganize(runDir);
  const a1 = treeHashes(path.join(runDir, 'analysis'));
  HEAD.runOrganize(runDir);
  const a2 = treeHashes(path.join(runDir, 'analysis'));
  const rawB = treeHashes(path.join(runDir, 'raw'));
  console.log('R9 两轮 analysis 全文件字节一致 = ' + (JSON.stringify([...a1.entries()].sort()) === JSON.stringify([...a2.entries()].sort())) + '（' + a1.size + ' 文件）');
  console.log('R9 raw 逐字节只读 = ' + (JSON.stringify([...rawA.entries()].sort()) === JSON.stringify([...rawB.entries()].sort())));
  const e = HEAD.createRedactionEngine(HEAD.loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [s]: { a: 1 } } }) } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const once = JSON.stringify(doc), l1 = e.log().length;
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('R9 同内存文档二次 pass 稳定 = ' + (JSON.stringify(doc) === once) + ' ; 台账 ' + l1 + '→' + e.log().length);
  const e2 = HEAD.createRedactionEngine(HEAD.loadRedactionRules({ env: {} }));
  const dec = { sessionMap: { [s]: { c: 3 } } };
  e2.redactUserDataKeys(dec, { file: 'f', pointer: '/p', medium: 'netBody' });
  const once2 = JSON.stringify(dec), l2 = e2.log().length;
  e2.redactUserDataKeys(dec, { file: 'f', pointer: '/p', medium: 'netBody' });
  console.log('R9 声明式入口二次调用稳定 = ' + (JSON.stringify(dec) === once2) + ' ; 台账 ' + l2 + '→' + e2.log().length);
}
// ④ 多层序列化：8 层注册边界复核（另核对文档口径）
{
  const s = S(5);
  const e = HEAD.createRedactionEngine(HEAD.loadRedactionRules({ env: {} }));
  for (const n of [5, 6, 7]) {
    let text = JSON.stringify({ sessionMap: { [s]: {} } });
    for (let i = 0; i < n; i++) text = JSON.stringify(text);
    const d = { rows: [{ payload: { text } }] };
    e.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    console.log('④ ' + n + ' 层 → ' + (JSON.stringify(d).includes(s) ? 'LEAK' : 'clean'));
  }
}
