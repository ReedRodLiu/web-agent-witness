/**
 * policy-completeness.test.ts — T17 §2 **机制化策略完备性门禁**
 *
 * 背景（为什么需要这个文件）：
 *   ADR-0005 的收敛判据是「policy space 有限、显式、可枚举」。
 *   `declarative-redaction-boundary.test.ts` 已兑现判据 ①–⑥，但它的完备性断言
 *   （`completenessOf`）是**人工列举的 7 条关键面**——只能证明「我登记的那几项在」，
 *   不能证明「所有正式 B 类生产面都已登记」。本轮 T17 的 §2 要求补上后者。
 *
 * 本文件的机制（不依赖人工列表）：
 *   直接对**真实产物**做盘查 —— 遍历现行 schema 的 run，枚举可出现的
 *   (pointer, key) 位置，按 **provenance 反证**把它分为三类：
 *     · 静态文档字典（index.json#vocabulary —— 源码常量，见测试 §3）
 *     · 结构脚手架（容器名 / 程序计数 / 固定 enum / 程序 ID / 程序路径字面量）
 *     · **用户数据面**（承载目标系统或用户派生值）
 *   然后断言：**用户数据面每一个都必须解析到已声明 policy（≠ UNCLASSIFIED）**。
 *
 * 四个 FAIL 判据（T17 §2）：
 *   F1  正式 B 类用户数据面 0 条 policy                → FAIL
 *   F2  同一位置命中 >1 冲突 policy                     → FAIL
 *   F3  STRUCTURAL 与 USER_* 角色冲突                   → FAIL
 *   F4  新增未登记 B 类字段                             → 由 F1 兜住（新字段必落 F1）
 *
 * 重要区分（不得混淆）：
 *   **测试 fixture 允许保留 UNCLASSIFIED 用例**——`UNCLASSIFIED` 作为
 *   fail-closed 状态本身必须可被验证（见 §5「fail-closed fixture」）。
 *   §2 的 `= 0` 是对**正式生产面**的要求，不是对 fixture 的要求。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { loadRedactionRules, resolvePolicy, resolveArtifactPolicy } from '../src/organize/redaction';

type Boundary = ReturnType<typeof loadRedactionRules>['ruleset']['declarativeBoundary'];

const boundary = (): Boundary => loadRedactionRules({ env: {} }).ruleset.declarativeBoundary;

// ─────────────────────────────────────────────── 工具

function findRuns(root: string, out: string[] = [], depth = 0): string[] {
  if (depth > 5) return out;
  let ents: fs.Dirent[];
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) {
      if (fs.existsSync(path.join(p, 'analysis', 'index.json'))) out.push(p);
      else findRuns(p, out, depth + 1);
    }
  }
  return out;
}

const esc = (k: string): string => String(k).replace(/~/g, '~0').replace(/\//g, '~1');

/** 收集 (归一化指针) → { key, 值样本 }。 */
function collectValues(node: unknown, pointer: string, out: Map<string, { key: string; vals: Set<string> }>, depth = 0): void {
  if (depth > 12 || node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (let i = 0; i < Math.min(node.length, 6); i++) collectValues(node[i], pointer + '/' + i, out, depth + 1);
    return;
  }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const p = pointer + '/' + esc(k);
    if (v === null || typeof v !== 'object') {
      const norm = p.replace(/\/\d+/g, '/*');
      if (!out.has(norm)) out.set(norm, { key: k, vals: new Set() });
      const slot = out.get(norm)!;
      if (slot.vals.size < 60) slot.vals.add(JSON.stringify(v));
    }
    collectValues(v, p, out, depth + 1);
  }
}

/** 值形态判据：数字 / 布尔 / null / 已脱敏 / 固定 kind 枚举。 */
function looksProgramValue(raw: string): boolean {
  if (raw === 'null' || raw === 'true' || raw === 'false') return true;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return true;
  const str = JSON.parse(raw) as unknown;
  if (typeof str !== 'string') return true;
  if (str === '') return true;
  if (/^sha256:[0-9a-f]{8,16}$/.test(str)) return true;
  if (/^(action\.|net\.|meta\.|page\.|console\.|snap\.|video\.|storage\.|download\.|overlay\.)/.test(str)) return true;
  return false;
}

/** 静态文档字典：index.json#vocabulary（源码常量，§3 独立复证）。 */
const isStaticDocDict = (ptr: string): boolean => ptr === '/vocabulary' || ptr.startsWith('/vocabulary/');

/** 结构脚手架键（容器 / 程序计数 / 固定 enum / 程序 ID / 程序路径字面量）。 */
const SCAFFOLD_KEYS = new Set([
  'summary', 'overview', 'redaction', 'vocabulary', 'entries', 'stats', 'seal', 'integrity', 'firstNav',
  'byKind', 'byMedium', 'byRule', 'byCategory', 'byStatus', 'detail', 'home', 'homeCandidates',
  'timelineRows', 'badJsonRows', 'durationMs', 'pagesSeen', 'snapshots', 'groups', 'slimmed',
  'greyZonePairs', 'structMissingSnaps', 'identTh', 'count', 'counts', 'total', 'n', 'index',
  'pages', 'endpoints', 'flows', 'coverage', 'correlation', 'ws', 'depth', 'level', 'clock',
  'unclassified', 'segments', 'steps', 'resultUnobserved', 'method', 'host', 'pathPattern',
  'resourceTypes', 'calls', 'responses', 'statusDist', 'paramKeys', 'triggeredBy', 'attributed',
  'basis', 'causality', 'actionKind', 'actionSeqs', 'category', 'homeCandidate', 'homeBy',
  'repSnapSeq', 'repUrl', 'urlPattern', 'occurrences', 'returns', 'overlayOn', 'inSources',
  'outTargets', 'from', 'to', 'id', 'resourceType', 'httpStatus', 'cacheHit', 'selfOriginated',
  'pagePath', 'interactions', 'reportView', 'gaps', 'runs', 'forward', 'reverse', 'chains',
  'discovery', 'buttons', 'links', 'formControls', 'unexploredEntries', 'visited',
  'discoveredNotVisited', 'clicked', 'used', 'content', 'target',
]);

function isScaffold(key: string, vals: Set<string>): boolean {
  if (SCAFFOLD_KEYS.has(key)) return true;
  return [...vals].every(looksProgramValue);
}

/** 单个 policy 的选择器命中测试（与 `selectorMatches` 同语义，供冲突计数用）。 */
function selectorHits(sel: string, key: string, pointer: string, medium: string): boolean {
  if (sel.startsWith('path:')) {
    const prefix = sel.slice(5);
    return pointer === prefix || pointer.startsWith(prefix + '/');
  }
  if (sel.startsWith('key:')) {
    const rest = sel.slice(4);
    const i = rest.indexOf(':');
    const name = i >= 0 ? rest.slice(0, i) : rest;
    const med = i >= 0 ? rest.slice(i + 1) : null;
    const known = ['netHeader', 'netBody', 'netUrl', 'struct', 'action', 'console', 'storage', 'html'];
    if (med !== null && known.includes(med)) return key === name && medium === med;
    return key === rest;
  }
  return false;
}

interface SurfaceReport {
  scanned: number;
  docDict: Array<{ ptr: string; key: string }>;
  scaffold: Array<{ ptr: string; key: string }>;
  userData: Array<{ ptr: string; key: string; sample: string }>;
}

const STRUCT_FILES = ['index.json', 'pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'coverage.json'];

/**
 * 语料根（2026-10-06 收窄，R1-5 修法之一）：**只认显式声明的正式产物区**。
 *
 * 收窄理由（本条即 R1-5 的「假 RED」半边）：原实现是 `['.scratch', os.tmpdir()]`，
 * 而这两个位置恰好都是**测试自身会写入**的地方——本项目测试把夹具 run 写进
 * `os.tmpdir()`（`mkdtempSync(…, 'ac-*')`，实测单轮全量新增数百个 `ac-*` 目录），
 * 且项目约定「`/tmp/` 不可靠 ⇒ 改用仓库内 `.scratch/`」。于是夹具 run / 历史实验副本
 * 被 `findRuns` 当作「正式生产面」扫入，`§2-F1` 报出一批 `role=UNCLASSIFIED` 位置。
 * 那些键在 `src/` 确为真生产字段，但**形态由手写夹具 JSON 决定**（夹具不走生产代码），
 * 把它们固化进声明面是错误的修法。
 *
 * 单变量对照实测（2026-10-06）：只把 roots 改为 `['out']` 后，门禁在**真实正式 run**
 * 上从 5 项收敛为 1 项；那 1 项（`dialogOverlays[].dialog`）是**真实声明面缺口**，
 * 已由 `config/default-rules.json` 增补 `from`/`to`/`dialog` 独立修复（不属本条范围）。
 * ⇒ 两半问题各自独立修，本条只治「扫描面过宽」。
 *
 * 为什么是 `out/`：本项目所有测试夹具一律写 `os.tmpdir()` 的 `ac-*` 前缀目录
 * （见 tests/bundle-clean、crash-safety、declarative-redaction-boundary 等），
 * **`out/` 目录不被任何测试写入** ⇒ 它是当之无愧的正式产物区。
 * 可用环境变量 `AC_POLICY_CORPUS`（以 `path.delimiter` 分隔）追加/替换语料根，
 * 供 CI 在无本地产物的环境显式指到自己的语料位置。
 */
const CORPUS_ROOTS: string[] = (() => {
  const fromEnv = process.env.AC_POLICY_CORPUS;
  if (fromEnv && fromEnv.trim() !== '') return fromEnv.split(path.delimiter).filter((s) => s.trim() !== '');
  return ['out'];
})();

/** 盘查所有现行 schema 的 run，产出面分类。 */
function survey(): SurfaceReport {
  const surface = new Map<string, { key: string; vals: Set<string> }>();
  let scanned = 0;
  const runs: string[] = [];
  for (const r of CORPUS_ROOTS) {
    if (!fs.existsSync(r)) continue;
    runs.push(...findRuns(r));
  }

  for (const run of runs.slice(0, 300)) {
    const A = path.join(run, 'analysis');
    if (!fs.existsSync(A)) continue;
    let idx: Record<string, unknown>;
    try { idx = JSON.parse(fs.readFileSync(path.join(A, 'index.json'), 'utf8')) as Record<string, unknown>; } catch { continue; }
    // 只扫现行 schema：历史产物（无 overview / kind≠b-archive.index）不是当前 B 类生产面
    if (idx.kind !== 'b-archive.index' || !idx.overview || Object.keys(idx.overview as object).length === 0) continue;
    scanned++;
    for (const f of STRUCT_FILES) {
      const fp = path.join(A, f);
      if (!fs.existsSync(fp)) continue;
      let j: unknown;
      try { j = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch { continue; }
      collectValues(j, '', surface);
    }
  }

  const report: SurfaceReport = { scanned, docDict: [], scaffold: [], userData: [] };
  for (const [ptr, { key, vals }] of surface) {
    if (isStaticDocDict(ptr)) { report.docDict.push({ ptr, key }); continue; }
    if (isScaffold(key, vals)) { report.scaffold.push({ ptr, key }); continue; }
    report.userData.push({ ptr, key, sample: [...vals][0] ?? '' });
  }
  return report;
}

// ─────────────────────────────────────────────── §1 盘查可执行且非真空

test('§1 盘查可执行：能扫到现行 schema 的 run，且三类面均非空（否则判据是真空的）', () => {
  const r = survey();
  assert.ok(
    r.scanned > 0,
    `须扫到现行 schema 的 run（实测 ${r.scanned}）——扫不到则完备性判据无意义。` +
      `\n语料根 = ${JSON.stringify(CORPUS_ROOTS)}（默认 out/ = 正式产物区；本项目测试夹具一律写 os.tmpdir() 的 ac-* 目录，不污染此处）。` +
      `\n若当前环境确实没有正式产物（如全新克隆 / CI），请用 AC_POLICY_CORPUS=<语料目录> 显式指到一份真实 run 所在位置（多根以 ${path.delimiter} 分隔）。` +
      `\n⚠ 不得为了让本断言转绿而把测试夹具目录或 .scratch/ 加回语料根 —— 那是 R1-5 假 RED 的成因。`,
  );
  assert.ok(r.scaffold.length > 0, '结构脚手架面非空');
  assert.ok(r.userData.length > 0, '用户数据面非空（否则「全部已声明」是真空通过）');
  assert.ok(r.docDict.length > 0, '静态文档字典面非空');
});

// ─────────────────────────────────────────────── §2 四个 FAIL 判据

test('§2-F1：正式 B 类**用户数据面**全部解析到已声明 policy（UNCLASSIFIED production surface = 0）', () => {
  const b = boundary();
  const r = survey();
  const offenders = r.userData
    .map(({ ptr, key, sample }) => {
      const p = resolvePolicy(b, { key, pointer: ptr, medium: 'struct', inUserDataScope: false });
      return { ptr, key, sample, role: p.role, policyId: p.policyId };
    })
    .filter((x) => x.role === 'UNCLASSIFIED');

  assert.deepEqual(
    offenders,
    [],
    '以下正式生产面未登记 policy（应为 0）：\n' +
      offenders.map((o) => `  ${o.ptr}  key=${o.key}  例=${o.sample}`).join('\n'),
  );
});

test('§2-F1（非真空反证）：确实存在需要声明的用户数据面 —— 去掉一条 policy 后必须立刻报缺口', () => {
  const r = survey();
  const b = boundary();
  // 挑一个真实命中 policy 的用户数据面位置作为「阳性对照」
  const target = r.userData.find(({ ptr, key }) =>
    resolvePolicy(b, { key, pointer: ptr, medium: 'struct', inUserDataScope: false }).policyId !== null);
  assert.ok(target, '须存在至少一个由 policy 兜住的用户数据面（阳性对照）');

  // 变异：删掉命中该位置的那条 policy → 同一位置必须退化为 UNCLASSIFIED
  const mutated = JSON.parse(JSON.stringify(b)) as Boundary;
  const hit = mutated.fieldPolicies.policies.find((p) =>
    selectorHits(p.selector, target!.key, target!.ptr, 'struct') && (!p.medium || p.medium === 'struct'));
  assert.ok(hit, '阳性对照位置须命中一条 policy');
  mutated.fieldPolicies.policies = mutated.fieldPolicies.policies.filter((p) => p.id !== hit!.id);

  const after = resolvePolicy(mutated, { key: target!.key, pointer: target!.ptr, medium: 'struct', inUserDataScope: false });
  assert.equal(after.role, 'UNCLASSIFIED', '抽掉 policy 后该位置必须落 UNCLASSIFIED（证明 F1 判据非恒真）');
  assert.equal(after.action, 'fail-closed', 'UNCLASSIFIED 必须 fail closed');
});

test('§2-F2：同一位置不得命中 >1 policy（policy conflict = 0）', () => {
  const b = boundary();
  const r = survey();
  const conflicts: Array<{ ptr: string; key: string; hits: string[] }> = [];
  for (const { ptr, key } of [...r.userData, ...r.scaffold]) {
    const hits = b.fieldPolicies.policies
      .filter((p) => (!p.medium || p.medium === 'struct') && selectorHits(p.selector, key, ptr, 'struct'))
      .map((p) => `${p.id}:${p.role}`);
    if (hits.length > 1) conflicts.push({ ptr, key, hits });
  }
  assert.deepEqual(conflicts, [], '同一位置命中多条 policy：\n' + conflicts.map((c) => `  ${c.ptr} → ${c.hits.join(' , ')}`).join('\n'));
});

test('§2-F3：不得出现 STRUCTURAL 与 USER_* 的角色冲突（同一位置两套语义 = 安全行为不确定）', () => {
  const b = boundary();
  const r = survey();
  const conflicts: Array<{ ptr: string; hits: string[] }> = [];
  for (const { ptr, key } of [...r.userData, ...r.scaffold]) {
    const hits = b.fieldPolicies.policies
      .filter((p) => (!p.medium || p.medium === 'struct') && selectorHits(p.selector, key, ptr, 'struct'));
    const roles = new Set(hits.map((h) => h.role as string));
    const alsoStructural = b.structuralKeys.keys.includes(key);
    if (roles.has('STRUCTURAL') && [...roles].some((x) => x.startsWith('USER_'))) {
      conflicts.push({ ptr, hits: hits.map((h) => `${h.id}:${h.role}`) });
    }
    // 更隐蔽的形态：键在 structuralKeys 里（STRUCTURAL 优先），却同时被 USER_* policy 声明
    if (alsoStructural && hits.some((h) => String(h.role).startsWith('USER_'))) {
      conflicts.push({ ptr, hits: ['structuralKeys(STRUCTURAL)', ...hits.map((h) => `${h.id}:${h.role}`)] });
    }
  }
  assert.deepEqual(conflicts, [], 'STRUCTURAL/USER_* 角色冲突：\n' + conflicts.map((c) => `  ${c.ptr} → ${c.hits.join(' , ')}`).join('\n'));
});

test('§2-F4：新增未登记 B 类字段 → 由 F1 兜住（机制证明：注入一个新字段位置必被 F1 捕获）', () => {
  const b = boundary();
  // 模拟「新上线一个承载用户数据的字段，但忘了登记 policy」
  const fresh = { key: 'brandNewUserField', pointer: '/someNewList/*/brandNewUserField', medium: 'struct' };
  const before = resolvePolicy(b, { ...fresh, inUserDataScope: false });
  assert.equal(before.role, 'UNCLASSIFIED', '新增未登记字段必须落 UNCLASSIFIED（fail closed，不被静默视为 safe）');
  assert.equal(before.action, 'fail-closed');

  // 而 F1 的判据就是「用户数据面不得有 UNCLASSIFIED」→ 该字段会被 F1 报为缺口
  const wouldFlag = before.role === 'UNCLASSIFIED';
  assert.ok(wouldFlag, 'F1 机制：新字段若承载用户数据则必被 F1 标记为缺口（无需单独维护字段清单）');
});

// ─────────────────────────────────────────────── §3 静态文档字典的 provenance 复证

test('§3 vocabulary 是源码常量（无插值、无变量引用）——否则不能免除逐键 policy', () => {
  const src = fs.readFileSync(path.join(repoRootGuess(), 'src', 'organize', 'organize-cli.ts'), 'utf8');
  const start = src.indexOf('const VOCABULARY');
  assert.ok(start >= 0, '须能定位 VOCABULARY 常量定义');
  const end = src.indexOf('\n};', start);
  assert.ok(end > start, '须能定位 VOCABULARY 块结尾');
  const body = src.slice(start, end);

  // ① 无模板插值
  assert.equal(body.includes('${'), false, 'VOCABULARY 不得含模板插值 ${}');

  // ② 无变量引用式赋值（`key: Identifier,`）
  assert.equal(/:\s*[A-Za-z_$][A-Za-z0-9_$]*\s*,/.test(body), false, 'VOCABULARY 值不得为变量引用');

  // ③ 真拼接必须是「字面量拼字面量」：`+` 右侧（可含空白）紧跟引号。
  //    先证明确有此形态，避免判据真空。
  const realConcat = [...body.matchAll(/\+(\s*)['"`]/g)].length;
  assert.ok(realConcat > 0, `VOCABULARY 内应存在字面量拼接（实测 ${realConcat} 处），否则本判据无意义`);

  // ④ 反向判据（非恒真）：找出 `+` 后面**不是**引号的可疑处，
  //    逐一定位它是否落在字符串**内部**（= 中文正文里的加号字符，如 `method + host + path`）。
  //    若落在字符串**外部**且后面不是引号 → 那是真·非字面量拼接（模板/变量），必须 FAIL。
  const offenders: string[] = [];
  for (const m of body.matchAll(/\+(\s*)([^'"\s`])/g)) {
    const i = m.index!;
    let q = 0;
    for (let k = 0; k < i; k++) if (body[k] === "'" && body[k - 1] !== '\\') q++;
    const insideString = q % 2 === 1;
    if (!insideString) offenders.push(body.slice(Math.max(0, i - 45), i + 45));
  }
  assert.deepEqual(
    offenders,
    [],
    'VOCABULARY 内出现「字符串外部且后非引号」的加号（= 非字面量拼接，疑似变量/模板）：\n' +
      offenders.map((o) => '  ' + JSON.stringify(o)).join('\n'),
  );
});

/** 定位 repo 根（从 cwd 向上找 package.json）。 */
function repoRootGuess(): string {
  let d = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(d, 'package.json'))) return d;
    d = path.dirname(d);
  }
  return process.cwd();
}

// ─────────────────────────────────────────────── §4 resolvedPolicy 覆盖面盘点

test('§4 fieldPolicies 声明面完整可枚举：id 唯一、selector 形态合法、role/action 齐备', () => {
  const b = boundary();
  const SIX = new Set(['STRUCTURAL', 'USER_SAFE', 'USER_SENSITIVE', 'USER_DYNAMIC_MAP', 'USER_TEXT', 'UNCLASSIFIED']);
  const ids = new Set<string>();
  for (const p of b.fieldPolicies.policies) {
    assert.ok(p.id && !ids.has(p.id), 'policy id 唯一：' + p.id);
    ids.add(p.id);
    assert.ok(SIX.has(p.role), `${p.id} role 非法：${p.role}`);
    assert.ok(typeof p.action === 'string' && p.action.length > 0, `${p.id} 缺 action`);
    assert.ok(p.selector.startsWith('key:') || p.selector.startsWith('path:'), `${p.id} selector 形态非法：${p.selector}`);
  }
  assert.ok(b.fieldPolicies.policies.length >= 20, `fieldPolicies 应覆盖 P4 新增面（实测 ${b.fieldPolicies.policies.length} 条）`);
});

// ─────────────────────────────────────────────── §5 fail-closed fixture（允许保留 UNCLASSIFIED）

test('§5 fail-closed fixture：**测试夹具**允许构造 UNCLASSIFIED 位置，且必须 fail closed 而非静默 pass', () => {
  const b = boundary();
  // 夹具位置：刻意不登记，用于验证 fail-closed 机制本身
  const fixture = { key: 'fixtureUnclassifiedKey', pointer: '/fixtures/*/fixtureUnclassifiedKey', medium: 'struct' };
  const p = resolvePolicy(b, { ...fixture, inUserDataScope: false });
  assert.equal(p.role, 'UNCLASSIFIED', '夹具位置落 UNCLASSIFIED（这是允许的：夹具不是正式生产面）');
  assert.equal(p.action, 'fail-closed', '夹具位置必须 fail closed —— 不得静默 pass-through');
  assert.equal(p.policyId, null, '未声明位置无 policyId');
  // 且 failClosed 行为已声明（可观测）
  assert.ok(b.failClosed && b.failClosed.policy === 'unclassified');
  assert.match(b.failClosed.behavior, /不得静默|fail closed|fail-closed/i);
});

test('§5 fail-closed 不得静默 pass：未声明位置在用户数据作用域内也不得被当作 safe', () => {
  const b = boundary();
  // inUserDataScope=true 时会返回 USER_DYNAMIC_MAP（键域代理），这是**已声明的**行为；
  // 关键是「不在任何声明作用域内」的未声明位置必须 UNCLASSIFIED。
  const p = resolvePolicy(b, { key: 'totallyUnknown', pointer: '/unknown/totallyUnknown', medium: 'netBody', inUserDataScope: false });
  assert.equal(p.role, 'UNCLASSIFIED');
  assert.notEqual(p.action, 'keep', 'UNCLASSIFIED 的动作不得是 keep（那是静默 pass）');
});

// ─────────────────────────────────────────────── §6 制品级 policy（票 #65）

test('§6-F1 artifactPolicies：evidence/dom 由 AP01 声明为 STRUCTURAL/keep；删掉 AP01 后同路径无声明', () => {
  const b = boundary();
  assert.ok(b.artifactPolicies, 'declarativeBoundary.artifactPolicies 必须存在（票 #65）');
  const hit = resolveArtifactPolicy(b, 'evidence/dom/snap-00001/index.json');
  assert.ok(hit, 'evidence/dom/** 必须命中 AP01');
  assert.equal(hit!.id, 'AP01');
  assert.equal(hit!.role, 'STRUCTURAL', 'DOM 骨架是结构性事实，不是用户文本');
  assert.equal(hit!.action, 'keep', 'DOM 骨架不得被 fieldPolicies 二次改写');
  const resolved = resolvePolicy(b, {
    key: 'class', pointer: '/root/class', medium: 'struct', inUserDataScope: false,
    artifactPath: 'evidence/dom/snap-00001/f0.json',
  });
  assert.equal(resolved.role, 'STRUCTURAL');
  assert.equal(resolved.action, 'keep');
  assert.equal(resolved.policyId, 'AP01');

  const ids = new Set<string>();
  for (const p of b.artifactPolicies!.policies) {
    assert.ok(p.id && !ids.has(p.id), 'artifact policy id 唯一：' + p.id);
    ids.add(p.id);
    assert.match(p.selector, /^path:\//, p.id + ' selector 必须为 path:/ 前缀');
  }

  // 反证：去掉 AP01 后，同一路径必须无声明（证明判据非恒真）。
  const mutated = JSON.parse(JSON.stringify(b)) as Boundary;
  mutated.artifactPolicies!.policies = mutated.artifactPolicies!.policies.filter((p) => p.id !== 'AP01');
  assert.equal(resolveArtifactPolicy(mutated, 'evidence/dom/snap-00001/index.json'), null, '删掉 AP01 后 evidence/dom 必须无声明');
  const after = resolvePolicy(mutated, {
    key: 'class', pointer: '/root/class', medium: 'struct', inUserDataScope: false,
    artifactPath: 'evidence/dom/snap-00001/f0.json',
  });
  assert.equal(after.role, 'UNCLASSIFIED', '删掉 AP01 后同一位置必须落 UNCLASSIFIED（fail closed）');
  assert.equal(after.action, 'fail-closed');
  assert.ok(resolveArtifactPolicy(b, 'evidence/dom-other/x.json') === null, '前缀匹配不得越界到 evidence/dom-other');
});
