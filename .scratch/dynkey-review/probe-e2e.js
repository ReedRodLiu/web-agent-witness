/**
 * R1/R2 生产入口 E2E 探针（reviewer 自写）。
 * 用法：node probe-e2e.js <buildRoot>
 * 输出：JSON 摘要（秘密泄漏扫描 / digest.keys / digest.sample / log 分析 / 指纹非真空）
 */
const path = require('path');
const fs = require('fs');
const L = require('./probe-lib.js');

const BUILD = process.argv[2];
if (!BUILD) { console.error('usage: node probe-e2e.js <buildRoot>'); process.exit(2); }
const dist = path.join(BUILD, 'dist');
const { runOrganize } = require(path.join(dist, 'src/organize/organize-cli.js'));
const { createManifest } = require(path.join(dist, 'src/manifest.js'));
const { generateRunId } = require(path.join(dist, 'src/run-id.js'));
const R = require(path.join(dist, 'src/organize/redaction.js'));

const runDir = L.writeRun({ createManifest, generateRunId });
const rawBefore = L.treeHashes(path.join(runDir, 'raw'));
runOrganize(runDir);
const analysisDir = path.join(runDir, 'analysis');
const files = L.allText(analysisDir);
const joined = files.map((f) => f.t).join('\n');

const leaks = {};
for (const [name, val] of Object.entries(L.SEC)) leaks[name] = joined.includes(val);

// digest 行
const bdPath = path.join(analysisDir, 'evidence', 'body-digests.ndjson');
let digestInfo = null;
if (fs.existsSync(bdPath)) {
  const row = JSON.parse(fs.readFileSync(bdPath, 'utf8').split('\n').filter((l) => l.trim())[0]);
  digestInfo = {
    keys: row.digest.keys,
    keysHasA: row.digest.keys.join('\n').includes(L.SEC.K_MAP_A),
    keysHasB: row.digest.keys.join('\n').includes(L.SEC.K_MAP_B),
    keysHasNest: row.digest.keys.join('\n').includes(L.SEC.K_NEST),
    keysHasFpA: row.digest.keys.join('\n').includes(L.fp(L.SEC.K_MAP_A)),
    keysHasFpNest: row.digest.keys.join('\n').includes(L.fp(L.SEC.K_NEST)),
    sampleKeys: Object.keys((row.digest.sample || {}).data?.sessionMap || {}),
    sampleDeepNested: Object.keys((row.digest.sample || {}).data?.deep?.nested?.tokenMap || {}),
    sampleTop: Object.keys(row.digest.sample || {}),
    samplePageKeys: Object.keys((row.digest.sample || {}).page || {}),
    sampleRegionKeys: Object.keys((row.digest.sample || {}).regionMap || {}),
  };
}

// log 分析
const logPath = path.join(analysisDir, 'redaction', 'log.json');
const log = JSON.parse(fs.readFileSync(logPath, 'utf8'));
const entries = log.entries || [];
const logText = JSON.stringify(log);
const logLeaks = {};
for (const [name, val] of Object.entries(L.SEC)) logLeaks[name] = logText.includes(val);
const keyHits = entries.filter((e) => /sha256:/.test(e.where));
const whereResolvable = entries.map((e) => ({ where: e.where, v: R.resolveRedactionWhere(analysisDir, e.where) }));

console.log(JSON.stringify({
  build: BUILD,
  runDir,
  leaks,
  digest: digestInfo,
  log: {
    count: entries.length,
    byMedium: entries.reduce((a, e) => { a[e.medium] = (a[e.medium] || 0) + 1; return a; }, {}),
    keyProxyEntries: keyHits.map((e) => ({ where: e.where, rule: e.rule, action: e.action, valueFp: e.valueFp, seq: e.seq })),
    logLeaks,
    whereUnresolved: whereResolvable.filter((x) => x.v === undefined).map((x) => x.where),
    whereTotal: whereResolvable.length,
    fpIsKeyFp: keyHits.map((e) => e.valueFp === L.fp(L.SEC.K_MAP_A) || e.valueFp === L.fp(L.SEC.K_MAP_B) || e.valueFp === L.fp(L.SEC.K_NEST)),
  },
  rawReadOnly: JSON.stringify([...L.treeHashes(path.join(runDir, 'raw')).entries()]) === JSON.stringify([...rawBefore.entries()]),
  analysisFileCount: files.length,
}, null, 1));
