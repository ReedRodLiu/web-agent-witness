'use strict';
/**
 * assert-evidence-reachable.js — 工单 14 证据包自包含断言（形态参考工单 13 assertNoPlaintextSecrets）
 *
 * 判据（ADR-0003）：可访问、自洽、两跳以内可读到。
 * 断言内容：
 *   A. 入口声明：analysis/index.json 有 selfContained:true、entries.evidence、evidence.index 指向存在的 evidence/index.json；
 *   B. 双写可达：六清单（pages/flows/endpoints/correlation）每条 evidencePack / actionPack / reqPack 引用
 *      `evidence/<file>#<seq>` → 文件存在且该 seq 行确实在该文件中（悬空=0）；
 *   C. 视觉锚点：page-states.ndjson 每行 shot/struct ref 在包内真实存在；
 *   D. 复核定位：screenshots/ 内每个文件都能在 redaction/review-checklist.md 中被定位（10 定案衔接）；
 *   E. 无 A 类依赖：全部文本文件中不得出现 raw/blobs、raw/timeline、raw/meta、raw/logs 实指路径；
 *   F. seq 索引自洽：evidence/index.json.seqIndex 声明的文件与 seq 区间与实际文件内容一致。
 *   G. 脱敏完整性抽查（六清单 + evidence 文本层）：全文本扫描三类凭证/会话原值形态零命中——
 *      ① JWT 三段式（VR05 形态）；② Bearer 凭证（VR06 形态）；③ sugsid 类会话参数明文原值
 *      （sugsid=<纯数字/逗号数字串>；sha256 指纹形态 sha256%3A… 放行，规则串本身不含 '=' 不误伤）。
 *
 * 用法：
 *   node assert-evidence-reachable.js <analysisDir>       # 自跑并打印报告，exit 0/1
 *   const { assertEvidenceReachable } = require('./assert-evidence-reachable');
 *   const r = assertEvidenceReachable(bundleDir);         // 供工单 22（Vertical Slice）复用
 */
const fs = require('fs');
const path = require('path');

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function exists(p) { try { fs.statSync(p); return true; } catch (e) { return false; } }

// G 项凭证/会话原值形态抽查（脱敏完整性）：指纹/掩码形态（如 sha256%3A…）不在命中范围
const SECRET_SHAPES = [
  { id: 'jwt', re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/ },
  { id: 'bearer', re: /Bearer\s+[A-Za-z0-9._-]{16,}/ },
  { id: 'sugsid-raw', re: /[?&]sugsid=[0-9][0-9,]{15,}/ },
];

function collectNdjsonSeqs(file) {
  const seqs = new Set();
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const j = JSON.parse(line); if (typeof j.seq === 'number') seqs.add(j.seq); } catch (e) { /* 坏行计为不可解析 */ }
  }
  return seqs;
}

function assertEvidenceReachable(analysisDir) {
  const r = {
    pass: false, analysisDir,
    checks: [], danglingRefs: [], unanchoredShots: [], unlistedScreenshots: [],
    rawPointerHits: [], seqIndexMismatches: [], secretShapedHits: [], filesScanned: 0,
  };
  const chk = (name, pass, detail) => r.checks.push({ name, pass, detail });

  // A. 入口声明
  const idxPath = path.join(analysisDir, 'index.json');
  if (!exists(idxPath)) { chk('A.index-exists', false, 'index.json 缺失'); return finalize(r); }
  const idx = readJson(idxPath);
  chk('A.selfContained-true', idx.selfContained === true, `selfContained=${JSON.stringify(idx.selfContained)}`);
  chk('A.entries-evidence', !!(idx.entries && idx.entries.evidence), `entries.evidence=${JSON.stringify(idx.entries && idx.entries.evidence)}`);
  chk('A.evidence-decl', !!(idx.evidence && idx.evidence.index), `evidence.index=${JSON.stringify(idx.evidence && idx.evidence.index)}`);
  const evIdxPath = path.join(analysisDir, idx.evidence && idx.evidence.index || 'evidence/index.json');
  chk('A.evidence-index-exists', exists(evIdxPath), evIdxPath);
  const evIdx = exists(evIdxPath) ? readJson(evIdxPath) : null;

  // 收集 ndjson seq 集（懒加载缓存）
  const seqCache = new Map();
  const seqsOf = (relFile) => {
    const abs = path.join(analysisDir, relFile);
    if (!exists(abs)) return null;
    if (!seqCache.has(relFile)) seqCache.set(relFile, collectNdjsonSeqs(abs));
    return seqCache.get(relFile);
  };

  // B. 双写引用逐条可达
  const refs = []; // {from, ref}
  const gather = (file, obj, fields) => {
    const p = path.join(analysisDir, file);
    if (!exists(p)) return;
    r.filesScanned++;
    const doc = readJson(p);
    const walk = (node, where) => {
      if (node == null || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach((x, i) => walk(x, `${where}[${i}]`)); return; }
      for (const [k, v] of Object.entries(node)) {
        if (fields.includes(k)) {
          if (typeof v === 'string') refs.push({ from: `${file}${where}.${k}`, ref: v });
          else if (Array.isArray(v)) v.forEach((x, i) => { if (typeof x === 'string') refs.push({ from: `${file}${where}.${k}[${i}]`, ref: x }); });
        } else if (typeof v === 'object') walk(v, `${where}.${k}`);
      }
    };
    walk(doc, '');
  };
  gather('pages.json', null, ['evidencePack']);
  gather('flows.json', null, ['evidencePack']);
  gather('endpoints.json', null, ['evidencePack']);
  gather('correlation.json', null, ['actionPack', 'reqPack']);
  for (const { from, ref } of refs) {
    const m = ref.match(/^evidence\/([^#]+)#(\d+)$/);
    if (!m) { r.danglingRefs.push({ from, ref, reason: '引用格式不符合 evidence/<file>#<seq>' }); continue; }
    const rel = `evidence/${m[1]}`, seq = Number(m[2]);
    if (!exists(path.join(analysisDir, rel))) { r.danglingRefs.push({ from, ref, reason: '目标文件不存在' }); continue; }
    const seqs = seqsOf(rel);
    if (seqs && !seqs.has(seq)) r.danglingRefs.push({ from, ref, reason: 'seq 不在目标文件中' });
  }
  chk('B.double-write-reachable', r.danglingRefs.length === 0, `引用总数=${refs.length}，悬空=${r.danglingRefs.length}`);

  // C. page-states 视觉锚点
  const psPath = path.join(analysisDir, 'evidence/page-states.ndjson');
  if (exists(psPath)) {
    r.filesScanned++;
    for (const line of fs.readFileSync(psPath, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      for (const key of ['shot', 'struct']) {
        if (row[key] && row[key].ref && !exists(path.join(analysisDir, row[key].ref))) r.unanchoredShots.push({ seq: row.seq, ref: row[key].ref });
      }
    }
  } else r.unanchoredShots.push({ seq: null, ref: 'evidence/page-states.ndjson 缺失' });
  chk('C.page-state-anchors', r.unanchoredShots.length === 0, `锚点缺失=${r.unanchoredShots.length}`);

  // D. screenshots 与复核清单互认
  const shotsDir = path.join(analysisDir, 'evidence/screenshots');
  const clPath = path.join(analysisDir, 'redaction/review-checklist.md');
  if (exists(shotsDir) && exists(clPath)) {
    const cl = fs.readFileSync(clPath, 'utf8');
    for (const f of fs.readdirSync(shotsDir)) {
      if (!cl.includes(`evidence/screenshots/${f}`)) r.unlistedScreenshots.push(f);
    }
    chk('D.review-checklist-covers', r.unlistedScreenshots.length === 0, `screenshots/ 共 ${fs.readdirSync(shotsDir).length} 个，清单未覆盖=${r.unlistedScreenshots.length}`);
  } else {
    chk('D.review-checklist-covers', false, `screenshots/ 存在=${exists(shotsDir)}，review-checklist.md 存在=${exists(clPath)}`);
  }

  // E. 无 A 类依赖（实指路径零命中） + G. 脱敏完整性抽查（同一轮文本扫描）
  const walkText = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'screenshots') walkText(p); continue; } // 二进制跳过
      if (!/\.(json|ndjson|md|txt)$/.test(e.name)) continue;
      r.filesScanned++;
      const text = fs.readFileSync(p, 'utf8');
      const hits = text.match(/raw\/(?:blobs|timeline|meta|logs)[^\s"']*/g);
      if (hits) r.rawPointerHits.push({ file: path.relative(analysisDir, p), hits: [...new Set(hits)].slice(0, 5) });
      for (const shape of SECRET_SHAPES) {
        const m = text.match(new RegExp(shape.re.source, 'g'));
        if (m) r.secretShapedHits.push({ file: path.relative(analysisDir, p), shape: shape.id, samples: [...new Set(m)].slice(0, 3).map((s) => s.slice(0, 60)) });
      }
    }
  };
  walkText(analysisDir);
  chk('E.no-raw-pointers', r.rawPointerHits.length === 0, `实指 raw 路径命中=${r.rawPointerHits.length}`);
  chk('G.redaction-completeness', r.secretShapedHits.length === 0, `JWT/Bearer/sugsid 原值形态命中=${r.secretShapedHits.length}`);

  // F. seqIndex 与实际一致
  if (evIdx && evIdx.seqIndex) {
    for (const [file, decl] of Object.entries(evIdx.seqIndex)) {
      const seqs = seqsOf(`evidence/${file}`);
      if (!seqs) { r.seqIndexMismatches.push({ file, reason: '声明的文件不存在' }); continue; }
      const min = Math.min(...seqs), max = Math.max(...seqs);
      if (decl.seqRange[0] !== min || decl.seqRange[1] !== max) r.seqIndexMismatches.push({ file, declared: decl.seqRange, actual: [min, max] });
    }
    chk('F.seq-index-consistent', r.seqIndexMismatches.length === 0, `不一致=${r.seqIndexMismatches.length}`);
  } else chk('F.seq-index-consistent', false, 'evidence/index.json.seqIndex 缺失');

  return finalize(r);
}

function finalize(r) {
  r.pass = r.checks.every((c) => c.pass);
  return r;
}

function printReport(r) {
  console.log('\n===== 证据包自包含断言（assertEvidenceReachable）=====');
  console.log('包目录: ' + r.analysisDir);
  for (const c of r.checks) console.log(`  [${c.pass ? 'PASS' : 'FAIL'}] ${c.name}  ${c.detail}`);
  if (r.danglingRefs.length) {
    console.log('  悬空引用明细（前 10）:');
    for (const d of r.danglingRefs.slice(0, 10)) console.log(`    - ${d.from} → ${d.ref}（${d.reason}）`);
  }
  if (r.unanchoredShots.length) console.log('  视觉锚点缺失: ' + JSON.stringify(r.unanchoredShots.slice(0, 5)));
  if (r.unlistedScreenshots.length) console.log('  复核清单未覆盖: ' + r.unlistedScreenshots.slice(0, 5).join(', '));
  if (r.rawPointerHits.length) console.log('  raw 实指路径命中: ' + JSON.stringify(r.rawPointerHits.slice(0, 5)));
  if (r.seqIndexMismatches.length) console.log('  seqIndex 不一致: ' + JSON.stringify(r.seqIndexMismatches.slice(0, 5)));
  if (r.secretShapedHits.length) console.log('  凭证/会话原值形态命中: ' + JSON.stringify(r.secretShapedHits.slice(0, 5)));
  console.log(`  扫描文件数: ${r.filesScanned}`);
  console.log('  结论: ' + (r.pass ? 'PASS（可访问、自洽、两跳引用零悬空）' : 'FAIL'));
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) { console.error('用法: node assert-evidence-reachable.js <analysisDir>'); process.exit(1); }
  const r = assertEvidenceReachable(dir);
  printReport(r);
  process.exit(r.pass ? 0 : 1);
}

module.exports = { assertEvidenceReachable };
