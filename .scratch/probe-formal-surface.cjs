// 精确复刻 policy-completeness 门禁的分类逻辑，扫「正式产物 out/」语料
// 目的：确认在只含真实正式 run 的语料上，究竟还有哪些 UNCLASSIFIED、需不需要补声明
// 纪律：collectValues / isScaffold / looksProgramValue / SCAFFOLD_KEYS 全部从测试源
//       与源码提取或逐字照抄，不自行改写判据，避免口径漂移
const fs = require('fs');
const path = require('path');
const { loadRedactionRules, resolvePolicy } = require(path.join(process.cwd(), 'dist', 'src', 'organize', 'redaction.js'));

const ROOT = process.cwd();
const SRC_T = fs.readFileSync(path.join(ROOT, 'tests', 'policy-completeness.test.ts'), 'utf8');

// ── 提取 SCAFFOLD_KEYS（逐字照抄集合内容）
const sb = SRC_T.match(/SCAFFOLD_KEYS\s*=\s*new Set(?:<[^>]*>)?\(\[([\s\S]*?)\n\]\)/);
if (!sb) { console.error('SCAFFOLD_KEYS 提取失败'); process.exit(2); }
const SCAFFOLD_KEYS = new Set(
  sb[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean),
);

// ── 提取 looksProgramValue（剥 TS 类型标注后求值）
const lb = SRC_T.match(/function looksProgramValue\(raw: string\): boolean \{([\s\S]*?)\n\}/);
if (!lb) { console.error('looksProgramValue 提取失败'); process.exit(2); }
const looksProgramValue = new Function('raw', lb[1].replace(/as unknown/g, ''));

// ── 逐字照抄门禁的 collectValues（深度 12、esc、vals<60、归一化 /*）
const esc = (k) => String(k).replace(/~/g, '~0').replace(/\//g, '~1');
function collectValues(node, pointer, out, depth = 0) {
  if (depth > 12 || node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (let i = 0; i < Math.min(node.length, 6); i++) collectValues(node[i], pointer + '/' + i, out, depth + 1);
    return;
  }
  for (const [k, v] of Object.entries(node)) {
    const p = pointer + '/' + esc(k);
    if (v === null || typeof v !== 'object') {
      const norm = p.replace(/\/\d+/g, '/*');
      if (!out.has(norm)) out.set(norm, { key: k, vals: new Set() });
      const slot = out.get(norm);
      if (slot.vals.size < 60) slot.vals.add(JSON.stringify(v));
    }
    collectValues(v, p, out, depth + 1);
  }
}

const isStaticDocDict = (ptr) => ptr === '/vocabulary' || ptr.startsWith('/vocabulary/');
const STRUCT_FILES = ['index.json', 'pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'coverage.json'];

function findRuns(root, out = [], depth = 0) {
  if (depth > 5) return out;
  let ents;
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (!e.isDirectory()) continue;
    const p = path.join(root, e.name);
    if (fs.existsSync(path.join(p, 'analysis', 'index.json'))) out.push(p);
    else findRuns(p, out, depth + 1);
  }
  return out;
}

const B = loadRedactionRules({ env: {} }).ruleset.declarativeBoundary;

// 只扫正式产物目录（显式白名单，不含 .scratch / tmpdir）
const FORMAL = ['run-2026-10-06T000407-fb24', 'run-2026-09-27T060534-89c3'];
const runs = FORMAL.map((r) => path.join(ROOT, 'out', r)).filter((p) => fs.existsSync(p));

const surface = new Map();
let scanned = 0;
for (const run of runs) {
  const A = path.join(run, 'analysis');
  let idx;
  try { idx = JSON.parse(fs.readFileSync(path.join(A, 'index.json'), 'utf8')); } catch { continue; }
  if (idx.kind !== 'b-archive.index' || !idx.overview || Object.keys(idx.overview).length === 0) continue;
  scanned++;
  for (const f of STRUCT_FILES) {
    const fp = path.join(A, f);
    if (!fs.existsSync(fp)) continue;
    let j;
    try { j = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch { continue; }
    collectValues(j, '', surface);
  }
}

const unclassified = [];
let docDict = 0, scaffold = 0, userData = 0;
for (const [ptr, { key, vals }] of surface) {
  if (isStaticDocDict(ptr)) { docDict++; continue; }
  if (SCAFFOLD_KEYS.has(key)) { scaffold++; continue; }
  if ([...vals].every(looksProgramValue)) { scaffold++; continue; }
  userData++;
  const pol = resolvePolicy(B, { key, pointer: ptr, medium: 'struct', inUserDataScope: false });
  if (pol.role === 'UNCLASSIFIED') {
    unclassified.push({ ptr, key, samples: [...vals].slice(0, 4) });
  }
}

console.log('=== 只扫正式产物 out/（A + B）===');
console.log('现行 schema run 数: ' + scanned);
console.log('面分类: docDict=' + docDict + '  scaffold=' + scaffold + '  userData=' + userData);
console.log('UNCLASSIFIED（门禁 F1 缺口）: ' + unclassified.length);
for (const u of unclassified) {
  console.log('  ' + u.ptr);
  console.log('    key=' + u.key + '  值样本=' + JSON.stringify(u.samples));
}

// 顺带报告：被判为 userData 但有 policy 的键（确认声明面覆盖情况）
const declared = [];
for (const [ptr, { key, vals }] of surface) {
  if (isStaticDocDict(ptr)) continue;
  if (SCAFFOLD_KEYS.has(key)) continue;
  if ([...vals].every(looksProgramValue)) continue;
  const pol = resolvePolicy(B, { key, pointer: ptr, medium: 'struct', inUserDataScope: false });
  if (pol.role !== 'UNCLASSIFIED') declared.push(ptr + ' → ' + pol.role + '/' + (pol.policyId || '-'));
}
console.log('\n已声明的用户数据面（' + declared.length + ' 项，抽样 10）:');
for (const d of declared.slice(0, 10)) console.log('  ' + d);
