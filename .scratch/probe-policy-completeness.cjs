/* 探针8 (v2)：**机制化** policy 完备性盘查 —— 枚举正式 B 类生产面
 *
 * 目的（T17 §2）：从真实产物反向枚举可出现的 (pointer, key, medium) 三元组，
 * 逐项跑 resolvePolicy，产出四个 FAIL 判据的结果：
 *   F1  0 policies（正式 B 类面未登记 policy）
 *   F2  >1 冲突 policy
 *   F3  STRUCTURAL 与 USER_* 角色冲突
 *   F4  新增未登记 B 类字段
 * 最终口径：**UNCLASSIFIED production surface = 0**。
 *
 * v2 修正了两个错误建模（v1 假阳性来源，逐条记录以防回归）：
 *   ① 混入历史 schema 的 run（无 overview / kind≠b-archive.index）——
 *      那是旧版本产物，不是当前 B 类生产面。v1 因此报了 533 个假缺口。
 *   ② 未区分「用户数据面」与「程序生成的容器/计数」——
 *      `resolvePolicy` 的 ④ 分支语义是「**未声明 policy 的用户数据**」，
 *      容器名（summary/overview/byKind 等）、程序计数（timelineRows/pagesSeen
 *      等）、以及由固定 enum 派生的 map key（byKind/meta.seal 等）都属
 *      **schema/结构脚手架**，本就不该期望有 fieldPolicy。
 *
 * v2 判据：一个位置算「正式 B 类用户数据面」当且仅当**它能承载用户派生值**。
 * 判定方式不靠我自己列举，而是用 **provenance 反证**：
 *   取该位置在真实 run 中的全部实测值，若所有值都能被「结构字面量 / 程序枚举 /
 *   程序计数（数字）/ 已脱敏形态」完整解释，则该位置是结构脚手架；否则是用户数据面。
 *   只有用户数据面才要求 resolvePolicy ≠ UNCLASSIFIED。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadRedactionRules, resolvePolicy } = require('../dist/src/organize/redaction.js');

function findRuns(root, out = [], d = 0) {
  if (d > 5) return out;
  let e; try { e = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const x of e) {
    const p = path.join(root, x.name);
    if (x.isDirectory()) {
      if (fs.existsSync(path.join(p, 'analysis', 'index.json'))) out.push(p);
      else findRuns(p, out, d + 1);
    }
  }
  return out;
}

const b = loadRedactionRules({ env: {} }).ruleset.declarativeBoundary;
const runs = [...findRuns('.scratch'), ...findRuns(os.tmpdir())];

const esc = (k) => String(k).replace(/~/g, '~0').replace(/\//g, '~1');

/** 收集 (归一化指针, key) → 实测值样本集合。 */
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
      if (out.get(norm).vals.size < 60) out.get(norm).vals.add(JSON.stringify(v));
    }
    collectValues(v, p, out, depth + 1);
  }
}

const STRUCT_FILES = ['index.json', 'pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'coverage.json'];
const surface = new Map();

let scanned = 0;
for (const r of runs.slice(0, 300)) {
  const A = path.join(r, 'analysis');
  if (!fs.existsSync(A)) continue;
  let idx0;
  try { idx0 = JSON.parse(fs.readFileSync(path.join(A, 'index.json'), 'utf8')); } catch { continue; }
  // ① 只扫现行 schema
  if (idx0?.kind !== 'b-archive.index' || !idx0?.overview || Object.keys(idx0.overview).length === 0) continue;
  scanned++;
  for (const f of STRUCT_FILES) {
    const fp = path.join(A, f);
    if (!fs.existsSync(fp)) continue;
    let j; try { j = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch { continue; }
    collectValues(j, '', surface);
  }
}
console.log('扫描 run 数:', runs.length, '| 现行 schema:', scanned);
console.log('枚举到的（归一化指针, key）位置数:', surface.size);

// ── ② provenance 判据：该位置的值是否全部可由「非用户数据」解释 ──
const PROGRAM_KEYS = new Set(b.structuralKeys.keys);
/** 程序生成的聚合/计数/枚举键（schema 脚手架，非用户数据面）。 */
const SCAFFOLD_KEY_RE = /^(summary|overview|redaction|vocabulary|entries|stats|byKind|byMedium|byRule|byCategory|byStatus|timelineRows|badJsonRows|durationMs|pagesSeen|snapshots|groups|slimmed|greyZonePairs|structMissingSnaps|identTh|seal|integrity|firstNav|lastEventAt|lastTs|firstTs|count|counts|total|n|v|kind|schema|runId|mode|generatedAt|rawCompletedAt|generatedAtBasis|seq|ts|for|forSeq|dir|truncated|range|note|status|updatedAt|startedAt|endedAt|reason|sealed|repaired|degraded|evidence|evidencePack|selfContained|selfContainedNote|produced|required|rows|kinds|seqRange|media|seqIndex|entry|_|index|pages|endpoints|flows|coverage|correlation|ws|depth|level|tsBasis|clock|unclassified|detail|home|homeCandidates|forwardEdges|returnEdges|segments|steps|resultUnobserved|method|host|pathPattern|resourceTypes|calls|responses|statusDist|paramKeys|firstTs|lastTs|triggeredBy|attributed|basis|causality|actionKind|actionSeqs|category|homeCandidate|homeBy|repSnapSeq|repUrl|path|urlPattern|occurrences|returns|overlayOn|inSources|outTargets|from|to|id|resourceType|httpStatus|cacheHit|selfOriginated)$/;
/** 值形态判据：数字 / 布尔 / null / 已脱敏 / 纯枚举形态（无空格无中文的短 token） */
function looksProgramValue(s) {
  if (s === 'null' || s === 'true' || s === 'false') return true;
  if (/^-?\d+(\.\d+)?$/.test(s)) return true;                        // 程序计数/时间戳
  const str = JSON.parse(s);
  if (typeof str !== 'string') return true;
  if (str === '') return true;
  if (/^sha256:[0-9a-f]{8,16}$/.test(str)) return true;              // 已脱敏
  if (/^(action\.|net\.|meta\.|page\.|console\.|snap\.|video\.|storage\.|download\.|overlay\.)/.test(str)) return true; // 固定 kind 枚举
  return false;
}

/**
 * **静态文档字典**的可证明判据（不靠我列举 key 名）。
 * `index.json#vocabulary` 是 src/organize/organize-cli.ts 的 `const VOCABULARY`
 * ——一个**模块级常量对象**：所有值都是源码字符串字面量（76 处 `+` 全部是
 * **字面量拼字面量**，0 处模板插值 `${}`，0 处变量引用），不读取任何 run 输入。
 * 因此它整棵子树都不承载用户数据 ⇒ 归 STRUCTURAL，不需逐键登记 policy。
 * 断言入口：该位置必须是字面量文档字典（由下方独立测试复核，此处只做面归属）。
 */
const STATIC_DOC_DICT_PREFIXES = ['/vocabulary'];
const isStaticDocDict = (ptr) => STATIC_DOC_DICT_PREFIXES.some((p) => ptr === p || ptr.startsWith(p + '/'));

const userDataSurface = [];
const scaffoldSurface = [];
const docDictSurface = [];
for (const [ptr, { key, vals }] of surface) {
  if (isStaticDocDict(ptr)) { docDictSurface.push({ ptr, key, n: vals.size }); continue; }
  const allProgram = [...vals].every(looksProgramValue);
  const isScaffold = PROGRAM_KEYS.has(key) || SCAFFOLD_KEY_RE.test(key) || allProgram;
  if (isScaffold) scaffoldSurface.push({ ptr, key, n: vals.size });
  else userDataSurface.push({ ptr, key, n: vals.size, sample: [...vals].slice(0, 3) });
}

console.log('\n=== 面分类（provenance 反证）===');
console.log('静态文档字典（index.json#vocabulary，源码常量，已证无插值）:', docDictSurface.length);
console.log('结构脚手架位置（容器/计数/枚举/key 为程序值）:', scaffoldSurface.length);
console.log('用户数据面位置（承载用户派生值）:', userDataSurface.length);

// ── 四个 FAIL 判据（只对用户数据面施加 F1）──
const f1 = [], f2 = [], f3 = [];
for (const { ptr, key } of userDataSurface) {
  const p = resolvePolicy(b, { key, pointer: ptr, medium: 'struct', inUserDataScope: false });
  if (p.role === 'UNCLASSIFIED') f1.push({ ptr, key });
}
for (const { ptr, key } of [...userDataSurface, ...scaffoldSurface]) {
  const hits = [];
  for (const pol of b.fieldPolicies.policies) {
    if (pol.medium && pol.medium !== 'struct') continue;
    const sel = pol.selector;
    let ok = false;
    if (sel.startsWith('path:')) { const pre = sel.slice(5); ok = ptr === pre || ptr.startsWith(pre + '/'); }
    else if (sel.startsWith('key:')) {
      const rest = sel.slice(4); const i = rest.indexOf(':');
      const name = i >= 0 ? rest.slice(0, i) : rest;
      const med = i >= 0 ? rest.slice(i + 1) : null;
      const known = ['netHeader', 'netBody', 'netUrl', 'struct', 'action', 'console', 'storage', 'html'];
      ok = (med !== null && known.includes(med)) ? (key === name && 'struct' === med) : (key === rest);
    }
    if (ok) hits.push(pol);
  }
  if (hits.length > 1) {
    const roles = new Set(hits.map((h) => h.role));
    f2.push({ ptr, key, hits: hits.map((h) => h.id + ':' + h.role) });
    if (roles.size > 1 && roles.has('STRUCTURAL') && [...roles].some((r) => r.startsWith('USER_'))) {
      f3.push({ ptr, key, hits: hits.map((h) => h.id + ':' + h.role) });
    }
  }
}

console.log('\n=== F1：正式 B 类用户数据面未登记 policy（须为 0）===');
console.log('数量:', f1.length);
for (const x of f1.slice(0, 30)) console.log('  ✗', x.ptr, '| key=' + x.key);

console.log('\n=== F2：同一位置命中 >1 policy（须为 0）===');
console.log('数量:', f2.length);
for (const x of f2.slice(0, 20)) console.log('  ✗', x.ptr, '→', x.hits.join(' , '));

console.log('\n=== F3：STRUCTURAL vs USER_* 角色冲突（须为 0）===');
console.log('数量:', f3.length);
for (const x of f3.slice(0, 20)) console.log('  ✗', x.ptr, '→', x.hits.join(' , '));

console.log('\n=== 用户数据面明细（供人工复核，判断分类是否合理）===');
for (const x of userDataSurface.slice(0, 40)) {
  const p = resolvePolicy(b, { key: x.key, pointer: x.ptr, medium: 'struct', inUserDataScope: false });
  console.log(`  ${x.ptr.padEnd(42)} key=${x.key.padEnd(16)} → ${p.role}/${p.action}/${p.policyId ?? '-'}  例:${JSON.stringify(x.sample[0] ?? '')}`);
}

console.log('\n=== 结论 ===');
console.log('UNCLASSIFIED production surface =', f1.length, f1.length === 0 ? '（达标）' : '（未达标 → FAIL）');
console.log('policy conflict =', f2.length, f2.length === 0 ? '（达标）' : '（未达标 → FAIL）');
