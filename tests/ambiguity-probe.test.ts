/**
 * ambiguity-probe.test.ts — 票 11 验收探针：未锚定 `target.path` 的跨子树同形消歧（HITL 指令登记）
 *
 * 【探针结论：Outcome A — ARCHIVE EVIDENCE SUFFICIENT】
 * 本文件即探针本体（不是理论说明）：真实采集（生产 dist/src/capture/capture-child.js 子进程 +
 * 真实 headful Chromium + fixture/server.js 的 /ambiguity-lab）→ archive-only 参考消费器 →
 * 五条回归用例 + 内建变异对照（disableTextEvidence）。
 *
 * 探针前提（真实 run 实测，非假设）：
 *  - 「导出报表」（第一棵子树 #panel-export）与「重置筛选」（第二棵子树 #panel-filters）的
 *    `target.path` 字面量**逐字节相同**：`button.tile < div.action-slot < div.action-row <
 *    div.toolbar-zone < div.panel-body`（≤5 段封顶、无 id/body/html 锚点、每段在各自父节点内唯一
 *    → pathOf 不追加 :nth-of-type）——把反转 path 交给 querySelector 会命中文档序靠前的
 *    **第一个（错误）元素**（driver 的 [probe-premise] console 行实证：命中「导出报表」）。
 *  - 因此 `target.path` 是候选定位依据之一，**不是所有场景下的全局唯一 identity**；未锚定 path
 *    必须结合其他档案证据或显式 unresolved（生产整理侧归票 12/14/17，实现时须消费本探针验证过的
 *    证据组合——此登记留给主会话）。
 *
 * 消费器纪律（硬约束，全部成立）：
 *  - **只读档案**：timeline.ndjson 行 + snap.mark.struct.ref 指向的 blobs/struct/*.json；
 *    不访问 live DOM、不读 fixture 源码内幕、不消费档案里不存在的字段；
 *  - **ground truth = 测试自己执行的点击动作**（demo-driver-ambiguity.js 的点击语义由测试掌握）；
 *    消费器不得 hardcode fixture 答案，只用通用规则（tag/name/链对位/祖先上下文）；
 *  - 证据不足时**显式 unresolved**（不猜测、不用 DOM 顺序 / 概率 / 交互时序配对）；
 *  - 断言不依赖数组顺序 / traversal order / 偶然时序（按 name/seq 谓词定位，跨快照按节点 path 分组）。
 *
 * 消歧实际使用的档案证据（逐项，全部有真实行样例，见文件尾「证据清单」注释）：
 *  ① 信封 `page.url`（action 行 ↔ struct.url）：页面归属；
 *  ② `target.tag` ↔ struct 节点 `tag`；
 *  ③ `target.name` ↔ struct 节点 `name`（快照时点可见文本）；
 *  ④ `target.path` 链（tag / #id / :nth-of-type(k) 逐段对位）↔ struct 节点 `path` 链（struct-v0.1
 *     的 cssPath 锚定 body/id、全深度、每段 nth-of-type）——path 碰撞时链对位不足以唯一，
 *     但 id 段 / :nth 段的对位是硬约束（用例 ①②）；
 *  ⑤ `ctxText`（操作行的祖先区域文字）↔ struct 树内候选的**最近具名祖先**（region 节点名）——
 *     同名孪生的区分证据（用例 ⑥）与文本变化后的正确目标保持（用例 ④）；
 *  ⑥ 解析输出的 identity 三重定位 = struct 节点 `path`（锚定可回环）+ `bbox` + `ref`。
 *
 * 已知边界（如实登记）：完全对称、无任何区分性上下文的孪生对（用例 ⑤「展开」）在档案内
 * **不可消歧**——唯一理论信号是「点击后的效果树状态与动作行的时序配对」，属到达序/时序推测，
 * 消费器拒绝使用（不得强行猜测），显式 unresolved 并留痕。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

// ============================================================ 档案行 / 结构文件类型（只取用到的字段）

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  page: { url: string; title?: string };
  [k: string]: unknown;
}

interface ActionTarget {
  tag?: string;
  name?: string;
  path?: string;
  href?: string;
  role?: string;
}

interface StructNodeLike {
  ref?: string;
  tag?: string;
  path?: string;
  bbox?: number[];
  role?: string;
  name?: string;
  kids?: Array<StructNodeLike | { t: string }>;
  [k: string]: unknown;
}

interface StructDocLike {
  format?: string;
  url?: string;
  title?: string;
  tree?: StructNodeLike | null;
  meta?: Record<string, unknown>;
  [k: string]: unknown;
}

// ============================================================ 消费器（archive-only 参考实现）

/** `action.target.path` 段（子先父后）：`tag[#id][.class][:nth-of-type(k)]`。 */
interface ActionSeg {
  tag: string;
  id: string | null;
  nth: number | null;
}

/** 解析操作行 path（子先父后、' < ' 分隔）。 */
export function parseActionPath(path: string): ActionSeg[] {
  return String(path ?? '')
    .split(' < ')
    .map((seg) => {
      const m = /^([a-zA-Z][a-zA-Z0-9-]*)(?:#([^\s.]+))?(?:\.[^\s:]+)*(?::nth-of-type\((\d+)\))?$/.exec(seg.trim());
      if (!m) return null;
      return { tag: m[1].toLowerCase(), id: m[2] ?? null, nth: m[3] ? Number(m[3]) : null } as ActionSeg;
    })
    .filter((x): x is ActionSeg => x != null);
}

/** 解析 struct-v0.1 的 `path`（父先子后、'>' 分隔：`tag` / `tag#id` / `tag:nth-of-type(k)`，可带 `…>` 截断前缀）。 */
export function parseStructPath(p: string): ActionSeg[] {
  const clean = String(p ?? '').replace(/^…>/, '');
  return clean
    .split('>')
    .map((seg) => {
      const m = /^([a-zA-Z][a-zA-Z0-9-]*)(?:#([^\s.>:]+))?(?::nth-of-type\((\d+)\))?$/.exec(seg.trim());
      if (!m) return null;
      return { tag: m[1].toLowerCase(), id: m[2] ?? null, nth: m[3] ? Number(m[3]) : null } as ActionSeg;
    })
    .filter((x): x is ActionSeg => x != null);
}

/**
 * 链对位：struct 链取**子先父后**（反转）后，操作行 path 的每一段必须与 struct 链同位段一致——
 * tag 恒须相等；操作行段带 `#id` 时 struct 同位段必须同 id；带 `:nth-of-type(k)` 时 struct 同位段
 * 必须=k（同一 DOM 事实的两种冻结方言）。操作行段**不带** nth 时不加约束（class 唯一 ≠ nth=1：
 * 同 tag 不同 class 的兄弟会使 struct nth>1）。
 * `opts.skipNth` = 变异对照（内建）：抽掉 nth 硬约束——用于证明用例②的承重断言真实可 FAIL。
 */
export function chainConforms(
  actionSegs: ActionSeg[],
  structChildFirst: ActionSeg[],
  opts?: { skipNth?: boolean },
): boolean {
  if (structChildFirst.length < actionSegs.length) return false;
  for (let i = 0; i < actionSegs.length; i++) {
    const a = actionSegs[i];
    const s = structChildFirst[i];
    if (a.tag !== s.tag) return false;
    if (a.id != null && s.id !== a.id) return false;
    if (a.nth != null && !opts?.skipNth && s.nth !== a.nth) return false;
  }
  return true;
}

/** 候选组（跨快照按 struct `path` 去重——同一逻辑元素在多张快照中反复出现）。 */
interface CandidateGroup {
  nodePath: string;
  names: Set<string>;
  /** 候选节点在树内的最近具名祖先名（region 等；无则 null）。 */
  ancestorName: string | null;
  bbox: number[] | null;
  refs: string[];
  snapshots: string[];
}

interface ResolvedGroup extends CandidateGroup {
  state: 'resolved';
  evidence: string[];
}

interface Unresolved {
  state: 'unresolved';
  reason: string;
  chainGroups: number;
  namedGroups: number;
}

export type ResolveResult = ResolvedGroup | Unresolved;

export interface ResolveOptions {
  /**
   * 变异对照（内建）：禁用全部**文本型**证据（struct name 匹配 + ctxText↔祖先名对位）——
   * 仅剩结构链对位。用于证明用例③/⑥的承重断言真实可 FAIL（同名文件级变异见探针报告）。
   */
  disableTextEvidence?: boolean;
  /**
   * 变异对照（内建）：抽掉链对位的 `:nth-of-type(k)` 硬约束——用于证明用例②的 nth 承重断言真实可 FAIL。
   */
  skipNth?: boolean;
}

interface CollectedStruct {
  snapshotId: string;
  doc: StructDocLike;
}

function samePage(a: unknown, b: unknown): boolean {
  const strip = (u: unknown): string => {
    const s = String(u ?? '');
    const i = s.indexOf('#');
    return (i === -1 ? s : s.slice(0, i)).replace(/\/$/, '');
  };
  const x = strip(a);
  const y = strip(b);
  if (!x || !y) return false;
  return x === y || x.indexOf(y) === 0 || y.indexOf(x) === 0;
}

/** 递归遍历 struct 树，收集「tag 匹配 + 链对位」的候选（携带最近具名祖先）。 */
function collectCandidates(
  node: StructNodeLike,
  ancestorName: string | null,
  actionSegs: ActionSeg[],
  actionTag: string,
  snapshotId: string,
  out: Map<string, CandidateGroup>,
  chainOpts?: { skipNth?: boolean },
): void {
  const selfName = typeof node.name === 'string' && node.name ? node.name : ancestorName;
  if (node.tag === actionTag && typeof node.path === 'string') {
    const childFirst = [...parseStructPath(node.path)].reverse();
    if (chainConforms(actionSegs, childFirst, chainOpts)) {
      const g = out.get(node.path);
      if (g) {
        if (typeof node.name === 'string' && node.name) g.names.add(node.name);
        if (typeof node.ref === 'string') g.refs.push(node.ref);
        g.snapshots.push(snapshotId);
      } else {
        out.set(node.path, {
          nodePath: node.path,
          names: new Set(typeof node.name === 'string' && node.name ? [node.name] : []),
          ancestorName,
          bbox: Array.isArray(node.bbox) ? node.bbox : null,
          refs: typeof node.ref === 'string' ? [node.ref] : [],
          snapshots: [snapshotId],
        });
      }
    }
  }
  for (const kid of node.kids ?? []) {
    if (kid && typeof kid === 'object' && 'tag' in (kid as StructNodeLike)) {
      collectCandidates(kid as StructNodeLike, selfName, actionSegs, actionTag, snapshotId, out, chainOpts);
    }
  }
}

/**
 * archive-only 参考消费器：对一条 `action.click` 行，从本次 run 的档案恢复「真实被点的目标」。
 *
 * 证据阶梯（全部只读档案字段）：
 *  R1 结构链对位（tag/#id/:nth 逐段）——候选必经门槛；
 *  R2 `target.name` ↔ struct `name`（任一快照时点观测到该文本即可）——唯一则 resolved；
 *  R3 `ctxText` ↔ 候选的最近具名祖先名（region 等）——同名/文本变化时的区分证据，唯一则 resolved；
 *  R4 以上不能唯一 → **显式 unresolved**（不猜测）。
 */
export function resolveAction(
  row: Row,
  structs: CollectedStruct[],
  opts: ResolveOptions = {},
): ResolveResult {
  const target = (row.target ?? {}) as ActionTarget;
  if (!target.path || !target.tag) {
    return { state: 'unresolved', reason: 'no-path: 操作行缺 target.path/tag', chainGroups: 0, namedGroups: 0 };
  }
  const actionSegs = parseActionPath(target.path);
  const groups = new Map<string, CandidateGroup>();
  for (const s of structs) {
    if (!samePage(s.doc.url, row.page?.url)) continue;
    if (s.doc.tree) collectCandidates(s.doc.tree, null, actionSegs, String(target.tag), s.snapshotId, groups, { skipNth: opts.skipNth });
  }
  const chainGroups = groups.size;
  if (chainGroups === 0) {
    return { state: 'unresolved', reason: 'no-candidate: 页面结构树中无链对位候选', chainGroups, namedGroups: 0 };
  }
  let resolved: ResolvedGroup | null = null;
  if (!opts.disableTextEvidence) {
    // R2：name 匹配（跨快照任一观测）
    const named = [...groups.values()].filter((g) => target.name != null && g.names.has(String(target.name)));
    if (named.length === 1) {
      resolved = { ...named[0], state: 'resolved', evidence: ['page.url 归属', 'target.tag↔struct.tag', 'target.name↔struct.name', 'target.path 链↔struct.path 链(tag/#id/:nth 对位)'] };
    } else if (named.length > 1) {
      // R3：同名孪生 → ctxText ↔ 最近具名祖先（region 等）
      const ctx = typeof row.ctxText === 'string' ? row.ctxText : '';
      if (ctx) {
        const hit = named.filter((g) => g.ancestorName === ctx);
        if (hit.length === 1) {
          resolved = { ...hit[0], state: 'resolved', evidence: ['page.url 归属', 'target.tag↔struct.tag', 'target.name↔struct.name（N 个同名候选）', 'target.path 链↔struct.path 链', 'ctxText↔struct 最近具名祖先（' + ctx + '）'] };
        }
      }
    } else if (named.length === 0 && chainGroups === 1) {
      // 文本变化（快照时点与点击时点的文本差）→ 链结构唯一命中（降档：证据较弱但唯一）
      const only = [...groups.values()][0];
      resolved = { ...only, state: 'resolved', evidence: ['page.url 归属', 'target.tag↔struct.tag', 'target.path 链↔struct.path 链（唯一；name 与快照时点文本不一致——文本变化）'] };
    } else if (named.length === 0) {
      // 文本全变且多候选 → ctxText 对位（用例④：文本变化后仍须正确或 unresolved，绝不误关联）
      const ctx = typeof row.ctxText === 'string' ? row.ctxText : '';
      if (ctx) {
        const hit = [...groups.values()].filter((g) => g.ancestorName === ctx);
        if (hit.length === 1) {
          resolved = { ...hit[0], state: 'resolved', evidence: ['page.url 归属', 'target.tag↔struct.tag', 'target.path 链↔struct.path 链', 'ctxText↔struct 最近具名祖先（name 变化后的区分证据）'] };
        }
      }
    }
  }
  if (resolved) return resolved;
  return {
    state: 'unresolved',
    reason:
      'ambiguous: ' + chainGroups + ' 个候选满足链对位' +
      (opts.disableTextEvidence ? '（文本型证据被禁用）' : '且文本型证据（name / ctxText↔祖先名）不能唯一'),
    chainGroups,
    namedGroups: opts.disableTextEvidence ? 0 : [...groups.values()].filter((g) => target.name != null && g.names.has(String(target.name))).length,
  };
}

// ============================================================ 真实采集（capture-child 子进程）

interface FixtureUrls {
  ambiguityLabUrl: string;
  close: () => void;
}

function startFixture(): Promise<FixtureUrls> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as {
    startFixture: () => Promise<FixtureUrls>;
  };
  return mod.startFixture();
}

function runCapture(runDir: string, url: string, driver: string, env: Record<string, string>): Promise<{ code: number; out: string }> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    // `--profile light`（视频/长图关）：探针判据不涉视频，降低并行 headful run 的 CPU 争用（07-D7 教训）。
    const child = spawn(
      process.execPath,
      [script, '--run-dir', runDir, '--url', url, '--demo', driver, '--demo-stop', 'float', '--profile', 'light'],
      { cwd: REPO_ROOT, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let out = '';
    child.stdout.on('data', (b: Buffer) => (out += b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => (out += b.toString('utf8')));
    const killer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, 300000);
    child.on('error', (e) => {
      clearTimeout(killer);
      reject(e);
    });
    child.on('exit', (code) => {
      clearTimeout(killer);
      if (process.env.AC_PROBE_VERBOSE) console.log(out);
      resolve({ code: typeof code === 'number' ? code : 1, out });
    });
  });
}

function readRows(runDir: string): Row[] {
  const timeline = path.join(runDir, 'raw', 'timeline.ndjson');
  assert.ok(fs.existsSync(timeline), '应产出 raw/timeline.ndjson');
  return fs
    .readFileSync(timeline, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
}

/** 从 kept snap.mark 行收集 struct 文件（只读档案：ref.file 由行内指针给出）。 */
function collectStructs(runDir: string, rows: Row[]): CollectedStruct[] {
  const out: CollectedStruct[] = [];
  for (const r of rows) {
    if (r.kind !== 'snap.mark') continue;
    const st = r.struct as { ref?: { file?: string } } | undefined;
    const file = st && st.ref && st.ref.file ? String(st.ref.file) : '';
    if (!file) continue;
    const abs = path.join(runDir, 'raw', file);
    assert.ok(fs.existsSync(abs), 'snap.mark.struct.ref 指向的档案文件必须存在：' + file);
    const doc = JSON.parse(fs.readFileSync(abs, 'utf8')) as StructDocLike;
    assert.equal(doc.format, 'struct-v0.1', 'struct 文件格式标注必须为 struct-v0.1');
    out.push({ snapshotId: String(r.snapshotId ?? file), doc });
  }
  assert.ok(out.length >= 1, 'kept 快照必须至少一张（struct 树存在）');
  return out;
}

// ============================================================ 探针主体（一次真实 run × 全部用例）

test('票11 探针：未锚定 target.path 跨子树同形——真实采集 + archive-only 消费器五用例', async (t) => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-probe-ambiguity-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  try {
    // 判据确定性：注入小静默窗口 + 小 min-interval（AC_PARAMS_JSON 注入点，冻结默认值不变）；
    // 断言只读档案内容，按内容判定，不按到达顺序判定（无墙钟竞态）。
    const { code, out } = await runCapture(
      runDir,
      fixture.ambiguityLabUrl,
      'fixture/demo-driver-ambiguity.js',
      { AC_PARAMS_JSON: JSON.stringify({ snapshot: { QUIET_SIG_MS: 200, QUIET_ANY_MS: 100, MIN_INTERVAL_MS: 300 } }) },
    );
    assert.equal(code, 0, '采集子进程应正常退出（exit=' + code + '）\n' + out.slice(-2000));
    const rows = readRows(runDir);
    const structs = collectStructs(runDir, rows);

    const clickByName = (name: string): Row[] =>
      rows.filter((r) => r.kind === 'action.click' && (r.target as ActionTarget | undefined)?.name === name);

    await t.test('前提实测：跨子树两点击的 target.path 逐字节相同；单独消费 path 必然误命中', () => {
      const exportRows = clickByName('导出报表');
      const resetRows = clickByName('重置筛选');
      assert.equal(exportRows.length, 1, '「导出报表」点击恰 1 行');
      assert.equal(resetRows.length, 1, '「重置筛选」点击恰 1 行');
      const p1 = String((exportRows[0].target as ActionTarget).path);
      const p2 = String((resetRows[0].target as ActionTarget).path);
      assert.equal(p1, p2, '两棵不同父子树的点击 target.path 必须实测相同（跨子树碰撞）：\n  ' + p1 + '\n  ' + p2);
      // path 未锚定：反转后不落 id/body/html 锚点（≤5 段封顶把 id 祖先排除在外）
      const segs = parseActionPath(p1);
      assert.equal(segs.length, 5, 'path 恰 5 段（≤5 层冻结方言封顶）');
      assert.ok(!segs.some((s) => s.id), 'path 内无任何 id 段（未锚定文档根）');
      // 前提证明（driver 在页面存活时求值并经页面 console 入档）：反转 path 的 querySelector
      // 命中文档序靠前的第一个元素（导出报表）——而最后执行的是「重置筛选」→ 单独消费 path 必然误命中。
      const premise = rows.find(
        (r) => r.kind === 'console.entry' && String(r.text ?? '').includes('REVERSED_PATH_HITS='),
      );
      assert.ok(premise, '应有 [probe-premise] console 行（前提证明入档）');
      assert.equal(
        String(premise!.text).includes('REVERSED_PATH_HITS=导出报表'),
        true,
        '反转 path 的 querySelector 实测命中「导出报表」（非被点的「重置筛选」）：' + String(premise!.text),
      );
    });

    await t.test('用例①：id 锚定的简单唯一 target——path 直接唯一命中（结构链含 #id 对位）', () => {
      const row = clickByName('应用全部')[0];
      assert.ok(row, '应有「应用全部」点击行');
      const res = resolveAction(row, structs);
      assert.equal(res.state, 'resolved', '应 resolved：' + JSON.stringify(res).slice(0, 300));
      if (res.state === 'resolved') {
        assert.equal(res.nodePath, 'button#apply-all', '命中 struct 锚定 path：' + res.nodePath);
        assert.ok(res.evidence.join(';').includes('#id'), '证据应含 #id 对位：' + res.evidence.join(';'));
        assert.ok(Array.isArray(res.bbox) && res.bbox.length === 4, 'identity 带 bbox（三重定位）');
      }
    });

    await t.test('用例②：同父同类兄弟 :nth-of-type——链对位的 nth 硬约束消歧（03 修复消费）', () => {
      const row = clickByName('关闭')[0];
      assert.ok(row, '应有「关闭」点击行（driver 点的是第 2 个）');
      const p = String((row.target as ActionTarget).path);
      assert.ok(p.includes(':nth-of-type(2)'), '操作行 path 实测带 :nth-of-type(2)（03 修复方言）：' + p);
      const res = resolveAction(row, structs);
      assert.equal(res.state, 'resolved', '应 resolved：' + JSON.stringify(res).slice(0, 300));
      if (res.state === 'resolved') {
        assert.ok(
          res.nodePath.endsWith('button:nth-of-type(2)'),
          '必须命中第 2 个（nth=2 对位），不得命中第 1 个：' + res.nodePath,
        );
        assert.ok(res.nodePath.startsWith('div#tabs-bar'), '锚定在 id 段：' + res.nodePath);
      }
      // 反向对照：若抽掉 nth 约束（变异口径），两个同名兄弟都会满足链+name → 不许假装唯一。
      const mutated = resolveAction(row, structs, { disableTextEvidence: true, skipNth: true });
      assert.equal(mutated.state, 'unresolved', '抽掉区分证据（nth + 文本）后必须退化为 unresolved（判据非恒真）：' + JSON.stringify(mutated).slice(0, 200));
    });

    await t.test('用例③（探针主场景）：≤5 层未锚定、不同子树同形——靠 name+链对位选出正确目标', () => {
      const exportRow = clickByName('导出报表')[0];
      const resetRow = clickByName('重置筛选')[0];
      assert.ok(exportRow && resetRow, '两次点击行都在档案');
      const resExport = resolveAction(exportRow, structs);
      const resReset = resolveAction(resetRow, structs);
      assert.equal(resExport.state, 'resolved', '导出报表应 resolved：' + JSON.stringify(resExport).slice(0, 300));
      assert.equal(resReset.state, 'resolved', '重置筛选应 resolved：' + JSON.stringify(resReset).slice(0, 300));
      if (resExport.state === 'resolved' && resReset.state === 'resolved') {
        // 跨子树正确性：解析结果的祖先区域必须与 ground truth 一致（driver 的点击语义）
        assert.ok(resExport.nodePath.startsWith('section#panel-export'), '导出报表必须命中第一棵子树：' + resExport.nodePath);
        assert.ok(resReset.nodePath.startsWith('section#panel-filters'), '重置筛选必须命中第二棵子树：' + resReset.nodePath);
        assert.equal(resExport.ancestorName, '报表中心', '祖先上下文=报表中心（struct region 名）');
        assert.equal(resReset.ancestorName, '筛选面板', '祖先上下文=筛选面板');
        assert.notEqual(resExport.nodePath, resReset.nodePath, '两个 action 行解析到不同 struct 节点（跨子树消歧成功）');
        // 判据非恒真自证：粗粒度 tag 链对位（无 nth 约束的段只能比 tag）在页面上有 6 个候选
        // （四个面板按钮 + 两个孪生，全部同形 ≤5 段 tag 链）——文本型证据才是消歧承重层。
        const noText = resolveAction(exportRow, structs, { disableTextEvidence: true });
        assert.equal(noText.state, 'unresolved', '禁用文本型证据后必须退化为 unresolved（结构链对位不唯一）：' + JSON.stringify(noText).slice(0, 200));
        assert.equal(noText.chainGroups, 6, '链对位候选实测 6 个（tag 粗门槛；path 碰撞为真，消歧非空转）');
      }
    });

    await t.test('用例④：证据轻微变化（点击后按钮文本改变）——不得误关联，输出正确目标或 unresolved', () => {
      const resetRow = clickByName('重置筛选')[0];
      assert.ok(resetRow, '应有「重置筛选」点击行');
      // (a) 全档案：点击前的快照仍带原文本「重置筛选」→ resolved 且命中正确子树
      const full = resolveAction(resetRow, structs);
      assert.equal(full.state, 'resolved', '全档案应 resolved：' + JSON.stringify(full).slice(0, 300));
      if (full.state === 'resolved') {
        assert.ok(full.nodePath.startsWith('section#panel-filters'), '必须命中筛选面板子树（不得误关联到报表中心）：' + full.nodePath);
      }
      // (b) 只喂「变化后」的快照（name 已变成「已重置 ✓」）：绝不允许命中另一个按钮（导出报表）
      const postChange = structs.filter((s) => {
        let hasOldName = false;
        const walk = (n: StructNodeLike): void => {
          if (n.name === '重置筛选') hasOldName = true;
          for (const k of n.kids ?? []) if (k && typeof k === 'object' && 'tag' in (k as StructNodeLike)) walk(k as StructNodeLike);
        };
        if (s.doc.tree) walk(s.doc.tree);
        return !hasOldName;
      });
      assert.ok(postChange.length >= 1, '应存在文本变化后的快照（fixture 让标签在快照时点已变）');
      const after = resolveAction(resetRow, postChange);
      assert.ok(
        after.state === 'unresolved' || (after.state === 'resolved' && after.nodePath.startsWith('section#panel-filters')),
        '文本变化后只允许「unresolved」或「命中正确子树」，绝不允许误关联：' + JSON.stringify(after).slice(0, 300),
      );
      if (after.state === 'resolved') {
        assert.equal(after.ancestorName, '筛选面板', 'ctxText↔祖先名对位给出的是正确目标');
      }
    });

    await t.test('用例⑤：证据不足（镜像匿名子树孪生对）——显式 unresolved，绝不强行猜测', () => {
      const ghostRows = clickByName('展开');
      assert.equal(ghostRows.length, 2, '两次「展开」点击行都在档案');
      // 实测碰撞：两行 path 字面量相同、name 相同、ctxText 均为空（无任何区分性上下文）
      const p1 = String((ghostRows[0].target as ActionTarget).path);
      const p2 = String((ghostRows[1].target as ActionTarget).path);
      assert.equal(p1, p2, '孪生对 target.path 实测相同：' + p1);
      assert.equal(p1, 'button.ghost < div.mini-slot < div.inner-strip < div.deep-box < div.zone', '未锚定同形链（≤5 段、无 id）');
      assert.equal(ghostRows[0].ctxText ?? '', '', 'ctxText 为空（无祖先区域文字——镜像匿名子树的设计前提）');
      for (const row of ghostRows) {
        const res = resolveAction(row, structs);
        assert.equal(res.state, 'unresolved', '证据不足必须显式 unresolved：' + JSON.stringify(res).slice(0, 300));
        if (res.state === 'unresolved') {
          // 粗粒度 tag 链门槛在本页有 6 个同形候选；其中 name='展开' 的孪生组恰 2 个——
          // 消费器在文本证据（name / ctxText）全部用尽后仍无法唯一 → 如实 unresolved。
          assert.equal(res.namedGroups, 2, '同名孪生候选组实测 2 个（碰撞对为真）');
          assert.match(res.reason, /ambiguous/, '留痕必须写明歧义原因（不静默）');
        }
      }
      // 缺口如实定位：两个 ghost 的 struct path 其实**不同**（body>div:nth-of-type(4)… vs (5)…，
      // 差异在第 6 层祖先 zone-left/zone-right）——但 ≤5 段的 target.path 够不到该层，操作行侧
      // 无任何字段可约束它 → 消费端无法合法利用这一差异（这正是「缺少的信息」所在，供报告引用）。
      const ghostPaths = new Set<string>();
      const walkGhost = (n: StructNodeLike): void => {
        if (n.tag === 'button' && n.name === '展开' && typeof n.path === 'string') ghostPaths.add(n.path);
        for (const k of n.kids ?? []) if (k && typeof k === 'object' && 'tag' in (k as StructNodeLike)) walkGhost(k as StructNodeLike);
      };
      for (const s of structs) if (s.doc.tree) walkGhost(s.doc.tree);
      assert.equal(ghostPaths.size, 2, 'struct 侧两条 ghost path 不同（差异在 path 封顶之外，档案操作行侧无法约束）');
    });

    await t.test('用例⑥（附加正向）：同名孪生但祖先上下文可区分——ctxText↔struct 最近具名祖先消歧', () => {
      const moreRows = clickByName('更多');
      assert.equal(moreRows.length, 2, '两次「更多」点击行都在档案');
      assert.equal(String((moreRows[0].target as ActionTarget).path), String((moreRows[1].target as ActionTarget).path), '孪生对 path 实测相同');
      // ground truth：driver 先点报表中心的「更多」（ctxText=报表中心），再点筛选面板的（ctxText=筛选面板）
      const expectations: Array<{ ctx: string; region: string; section: string }> = [
        { ctx: '报表中心', region: '报表中心', section: 'section#panel-export' },
        { ctx: '筛选面板', region: '筛选面板', section: 'section#panel-filters' },
      ];
      for (let i = 0; i < moreRows.length; i++) {
        const row = moreRows[i];
        assert.equal(row.ctxText, expectations[i].ctx, '操作行 ctxText 实测=祖先区域文字（档案字段）');
        const res = resolveAction(row, structs);
        assert.equal(res.state, 'resolved', '同名孪生应经祖先上下文 resolved：' + JSON.stringify(res).slice(0, 300));
        if (res.state === 'resolved') {
          assert.ok(res.nodePath.startsWith(expectations[i].section), '命中正确子树：' + res.nodePath);
          assert.equal(res.ancestorName, expectations[i].region, '祖先名与 ctxText 一致');
          assert.ok(res.evidence.join(';').includes('ctxText'), '证据清单应含 ctxText↔祖先名对位');
        }
      }
    });

    await t.test('消费器纪律复核：档案里不存在的字段不被消费；解析输出可从档案字段逐项复现', () => {
      // 解析输出的每个字段都必须来自档案：nodePath/refs/names/snapshots ← blobs/struct/*.json；
      // ancestorName ← struct region 节点 name；bbox ← struct 节点 bbox；此处复核输出形状与来源标注。
      const row = clickByName('导出报表')[0];
      const res = resolveAction(row, structs);
      assert.equal(res.state, 'resolved', '应 resolved');
      if (res.state === 'resolved') {
        assert.ok(typeof res.nodePath === 'string' && res.nodePath.length > 0);
        assert.ok(res.snapshots.length >= 1 && res.snapshots.every((s) => structs.some((x) => x.snapshotId === s)), 'snapshots 必须是档案中真实存在的快照 id');
        assert.ok(res.refs.length >= 1 && res.refs.every((r) => /^e\d+$/.test(r)), 'refs 必须是 struct 树内短 id（e<n>）');
        assert.ok(res.evidence.length >= 3, '证据清单非空');
      }
    });
  } finally {
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_PROBE_KEEP) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    } else {
      console.log('[票11 探针] run 目录保留在：' + runDir);
    }
  }
});
