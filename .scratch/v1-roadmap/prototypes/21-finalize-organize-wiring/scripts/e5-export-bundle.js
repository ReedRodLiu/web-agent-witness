/**
 * e5-export-bundle.js — E5 实验：外发包实测（内含物 / 体积 / 是否含 manifest / 是否内置核验报告）
 *
 * 做三件事：
 *   1. 跑一次干净的完整链路（采集 → 整理 → 出包），得到一个真实的外发包；
 *   2. 打开 zip 逐条列出内含文件（名字 + 原始大小 + 压缩后大小），统计总体积；
 *   3. 再跑一次出包，验证「重复出包」不会把上一次的 zip 套娃进去、体积不失控。
 *
 * 体积口径说明：工单 18（采集期体积与性能预算）目前状态是 open、预算数值尚未定案，
 * 所以本实验**只报告实测数字**，不做「是否超预算」的判定，也不自己发明预算。
 *
 * 用法：node scripts/e5-export-bundle.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const HERE = __dirname;
const P21 = path.join(HERE, '..');
const EXP = path.join(P21, 'experiments');
const ROOT_OUT = 'D:/development/网页采集/out';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function dirSize(dir) {
  let t = 0;
  const walk = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); const s = fs.statSync(p); s.isDirectory() ? walk(p) : (t += s.size); } };
  if (fs.existsSync(dir)) walk(dir);
  return t;
}

/** 用 .NET 的 ZipFile 读 zip 目录项（不解压） */
function listZip(zipPath) {
  const ps = "Add-Type -AssemblyName System.IO.Compression.FileSystem; " +
    "$z=[System.IO.Compression.ZipFile]::OpenRead('" + zipPath.replace(/\//g, '\\') + "'); " +
    "$z.Entries | ForEach-Object { [pscustomobject]@{ name=$_.FullName; len=$_.Length; clen=$_.CompressedLength } } | ConvertTo-Json -Compress; $z.Dispose()";
  const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('列 zip 失败: ' + (r.stderr || ''));
  const j = JSON.parse(r.stdout.trim());
  return Array.isArray(j) ? j : [j];
}

const KB = (n) => (n / 1024).toFixed(1) + ' KB';

async function main() {
  const lines = [];
  const say = (s) => { lines.push(s); console.log(s); };

  // ---- 1) 跑一次干净的完整链路 ----
  const srv = spawn(process.execPath, [path.join(P21, 'target', 'server.js')], { stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise((res) => srv.stdout.on('data', (b) => { const m = String(b).match(/http:\/\/\S+/); if (m) res(m[0]); }));
  say('== E5 外发包实测 ==');
  say('靶场: ' + url);

  const sess = spawnSync(process.execPath, [path.join(P21, 'src', 'run-session.js'),
    '--url', url, '--stop', 'float', '--demo-actions', '--no-open'], { encoding: 'utf8' });
  const sessLog = (sess.stdout || '') + (sess.stderr || '');
  fs.writeFileSync(path.join(EXP, 'e5-session.log'), sessLog, 'utf8');
  try { srv.kill(); } catch (e) {}
  const runId = (sessLog.match(/runId\s*:\s*(run-[\w-]+)/) || [])[1];
  if (!runId) { say('失败：日志里没解析到 runId'); process.exit(1); }
  const runDir = path.join(ROOT_OUT, runId);
  say('runId: ' + runId + '（完整链路 exit=' + sess.status + '）');
  say('');

  // ---- 2) 打开 zip 列内含物 ----
  const zipPath = path.join(runDir, 'bundle', runId + '-bundle.zip');
  const entries = listZip(zipPath);
  const zipBytes = fs.statSync(zipPath).size;
  const uncompressed = entries.reduce((a, e) => a + e.len, 0);
  const rawBytes = dirSize(path.join(runDir, 'raw'));
  const analysisBytes = dirSize(path.join(runDir, 'analysis'));

  say('---- zip 内文件清单 ----');
  say('包路径: ' + zipPath);
  say(('文件').padEnd(52) + '原始大小'.padStart(12) + '压缩后'.padStart(12));
  for (const e of entries.slice().sort((a, b) => a.name.localeCompare(b.name))) {
    say(e.name.padEnd(52) + KB(e.len).padStart(12) + KB(e.clen).padStart(12));
  }
  say('-'.repeat(76));
  say('条目数 = ' + entries.length + '｜解压后合计 = ' + KB(uncompressed) + '｜zip 文件本身 = ' + KB(zipBytes) +
    '（压缩率 ' + (100 - zipBytes / uncompressed * 100).toFixed(0) + '%）');
  say('');

  // ---- 关键内含物核对 ----
  // Windows 的 Compress-Archive 写入的 zip 条目用反斜杠（analysis\index.json），
  // 因此所有「路径」正则都按反斜杠不敏感写。
  const has = (re) => entries.some((e) => re.test(e.name));
  const hasManifest = has(/^manifest\.json$/);
  const hasVerify = has(/verify-report\.json$/);
  const hasAnalysisIndex = has(/analysis[\\/]index\.json$/);
  const hasEvidenceIndex = has(/evidence[\\/]index\.json$/);
  const shots = entries.filter((e) => /screenshots[\\/].*\.png$/.test(e.name));
  const structs = entries.filter((e) => /structs[\\/].*\.json$/.test(e.name));
  const ndjson = entries.filter((e) => /\.ndjson$/.test(e.name));

  let verifyInZip = null;
  const vrOnDisk = path.join(runDir, 'bundle', 'analysis', 'verify-report.json');
  if (fs.existsSync(vrOnDisk)) verifyInZip = JSON.parse(fs.readFileSync(vrOnDisk, 'utf8'));

  say('---- 关键内含物核对 ----');
  say('包内含 manifest.json（这次采集的元数据）      : ' + hasManifest);
  say('包内含 analysis/index.json（六清单入口）      : ' + hasAnalysisIndex);
  say('包内含 evidence/index.json（证据包入口）      : ' + hasEvidenceIndex);
  say('包内含 verify-report.json（核验报告）         : ' + hasVerify);
  say('核验报告结论 pass                             : ' + (verifyInZip && verifyInZip.result && verifyInZip.result.pass));
  say('核验用的是哪一套                              : ' + (verifyInZip && verifyInZip.tool));
  say('截图 ' + shots.length + ' 张 / 结构树 ' + structs.length + ' 份 / ndjson 证据行文件 ' + ndjson.length + ' 个');
  say('');

  // ---- 3) 体积对照 ----
  say('---- 体积对照（本次实测，不做预算判定：工单 18 预算尚未定案）----');
  say('A 类 raw/（原始档案，不外发）                 : ' + KB(rawBytes));
  say('B 类 analysis/（六清单，未脱敏）              : ' + KB(analysisBytes));
  say('外发包解压后合计                              : ' + KB(uncompressed));
  say('外发包 zip 文件                               : ' + KB(zipBytes));
  say('zip 相对 raw 的比例                           : ' + (zipBytes / rawBytes * 100).toFixed(0) + '%');
  say('');

  // ---- 4) 重复出包（幂等/体积不失控）----
  const again = spawnSync(process.execPath, [path.join(P21, 'src', 'export-bundle.js'), runId], { encoding: 'utf8' });
  const zipBytes2 = fs.statSync(zipPath).size;
  const entries2 = listZip(zipPath);
  const nested = entries2.some((e) => /\.zip$/.test(e.name));
  fs.writeFileSync(path.join(EXP, 'e5-rerun.log'),
    '# E5 重复出包：验证不会把上一次的 zip 套娃进新包\n# exit=' + again.status + '\n\n' +
    (again.stdout || '') + (again.stderr || '') +
    '\n第一次: 条目 ' + entries.length + '，zip ' + zipBytes + ' 字节' +
    '\n第二次: 条目 ' + entries2.length + '，zip ' + zipBytes2 + ' 字节' +
    '\n包内是否出现 .zip 套娃: ' + nested + '\n', 'utf8');
  say('---- 重复出包 ----');
  say('第二次出包 exit=' + again.status + '｜条目 ' + entries.length + ' → ' + entries2.length +
    '｜zip ' + KB(zipBytes) + ' → ' + KB(zipBytes2) + '｜包内出现 .zip 套娃 = ' + nested);
  say('');

  const bundleOk = hasManifest && hasVerify && hasAnalysisIndex && hasEvidenceIndex && !nested &&
    entries.length === entries2.length;
  const verifyLitePass = !!(verifyInZip && verifyInZip.result && verifyInZip.result.pass);
  // E5 实验问题 =「外发包是否产出齐全（manifest + 六清单 + 证据包 + 内置核验报告）且可重复出包不套娃」。
  // 内置 verify-lite 的 pass/fail 是「包内容」的子发现，单独记录，不并入 bundleOk 判定。
  const pass = bundleOk;
  say('== 总判定: ' + (pass ? '通过（出包齐全）' : '未通过') + ' ==');
  say('   子发现: 内置 verify-lite pass = ' + verifyLitePass +
    (verifyLitePass ? '' : '（未通过时看包内 verify-report.json 的 checks 明细；常见原因是包内残留指向 A 类原始档案的路径字面量或脱敏遗漏。历史备注：本实验曾把 FAIL 误归因为 09/14 跨工单冲突，实为 21 自身说明文字所致，已修复并撤回该结论）'));

  fs.writeFileSync(path.join(EXP, 'e5-bundle-report.json'), JSON.stringify({
    v: 1, kind: 'e5-export-bundle', runId, zipPath,
    budgetNote: '工单 18（体积预算）状态 open、数值未定案，故本报告只给实测数字，不做超预算判定。',
    entries: entries.slice().sort((a, b) => a.name.localeCompare(b.name)),
    totals: { entryCount: entries.length, uncompressedBytes: uncompressed, zipBytes, rawBytes, analysisBytes },
    contains: { manifestJson: hasManifest, analysisIndex: hasAnalysisIndex, evidenceIndex: hasEvidenceIndex, verifyReport: hasVerify,
      screenshots: shots.length, structs: structs.length, ndjsonFiles: ndjson.map((e) => e.name) },
    verifyReport: verifyInZip,
    verifyLitePass,
    rerun: { exit: again.status, entryCount: entries2.length, zipBytes: zipBytes2, nestedZip: nested },
    pass,
  }, null, 1), 'utf8');
  fs.writeFileSync(path.join(EXP, 'e5-bundle.log'), lines.join('\n') + '\n', 'utf8');
  process.exit(pass ? 0 : 1);
}

main().catch((e) => { console.error('[e5] 出错', e); process.exit(1); });
