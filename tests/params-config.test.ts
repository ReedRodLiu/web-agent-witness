/**
 * params-config.test.ts — 票 05 判据⑩「参数可配置化」的**纯函数层**断言（无浏览器，快）
 *
 * 覆盖：
 *  - `config/params.json` 真实落盘且被读取（`fileLoaded`）；
 *  - **14 个参数**（snapshot 4+3 / attribution 3 / organize 4）生效值 = spec §7 冻结值总表 + ADR-0004
 *    + 19 定案结果态三参数（票 08 additive 只增不改：SUBMIT_GRACE_MS / RESULT_MIN_GAP_MS / RESULT_CAP_PER_MIN）；
 *  - `source: default|override` 判定真实可 FAIL（改一个值必须被标 override）；
 *  - 非法覆盖值（字符串 / 0 / 负数 / NaN）如实忽略，**绝不因配置错误改变冻结语义**；
 *  - 配置文件缺失 → 回落内置冻结值；
 *  - `manifestParamsView` 落盘形态（manifest.params）含 schemaVersion + 分组值 + 逐参数 sources。
 *
 * 另附结构指纹相似度与路由分类的纯函数断言（去重数学的独立期望值，不依赖浏览器）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  FROZEN_PARAMS,
  PARAM_FILE_REL,
  PARAM_SCHEMA_VERSION,
  loadParams,
  manifestParamsView,
} from '../src/capture/params';
import { classifyRoute, structuralSimilarity, StructuralFingerprint } from '../src/capture/snap-fingerprint';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

/** 独立事实源：spec §7 冻结值总表 + ADR-0004（MAX_WAIT_MS 3000 → 8000）+ 19 定案结果态三参数。手写，不从实现读。 */
const SPEC_FROZEN = {
  snapshot: {
    QUIET_SIG_MS: 800, QUIET_ANY_MS: 300, MIN_INTERVAL_MS: 2000, MAX_WAIT_MS: 8000,
    SUBMIT_GRACE_MS: 5000, RESULT_MIN_GAP_MS: 1000, RESULT_CAP_PER_MIN: 15,
  },
  attribution: { PRE_MS: 150, POST_MS: 1500, TIME_ADJACENCY_MS: 300 },
  organize: { IDENT_TH: 0.92, FLOW_GAP_MS: 300000, ENTER_NEAR_MS: 10000, STEP_ACTION_BACK_MS: 60000 },
};

test('判据⑩ 参数集中化：config/params.json 落盘、14 参数等于冻结值、source=default', () => {
  const cfgPath = path.join(REPO_ROOT, PARAM_FILE_REL);
  assert.ok(fs.existsSync(cfgPath), 'config/params.json 必须存在于仓库（20 定案：参数集中配置）');
  const resolved = loadParams({ env: {}, configPath: cfgPath });
  assert.equal(resolved.fileLoaded, true, '应成功读取 config/params.json');
  assert.equal(resolved.schemaVersion, PARAM_SCHEMA_VERSION, 'schemaVersion 应为模块常量');
  assert.equal(resolved.file, PARAM_FILE_REL, 'manifest 只记相对路径');
  assert.deepEqual(resolved.params.snapshot, SPEC_FROZEN.snapshot, '快照七参数（06 四 + 19 三）必须等于冻结值（含 ADR-0004 的 8000）');
  assert.deepEqual(resolved.params.attribution, SPEC_FROZEN.attribution, '归因三参数必须等于冻结值');
  assert.deepEqual(resolved.params.organize, SPEC_FROZEN.organize, '整理四参数必须等于冻结值');
  assert.deepEqual(FROZEN_PARAMS, SPEC_FROZEN, '内置冻结值必须与 spec §7 逐项一致（防实现私自改冻结值）');
  const flat = [...Object.values(resolved.sources.snapshot), ...Object.values(resolved.sources.attribution), ...Object.values(resolved.sources.organize)];
  assert.equal(flat.length, 14, '恰好 14 个参数（20 定案 11 + 19 定案 3，additive）');
  assert.deepEqual(flat, new Array(14).fill('default'), '未被覆盖时全部参数 source 应为 default');
  assert.equal(resolved.source, 'default');
});

test('判据⑩ source=override 判定真实可 FAIL：改一个参数必须被标 override（而非恒 default）', () => {
  const cfgPath = path.join(REPO_ROOT, PARAM_FILE_REL);
  const overridden = loadParams({ env: {}, configPath: cfgPath, overrideJson: { snapshot: { MAX_WAIT_MS: 5000 } } });
  assert.equal(overridden.params.snapshot.MAX_WAIT_MS, 5000, '覆盖值应生效');
  assert.equal(overridden.sources.snapshot.MAX_WAIT_MS, 'override', '被改的参数应标 override');
  assert.equal(overridden.sources.snapshot.QUIET_SIG_MS, 'default', '未改的参数仍为 default');
  assert.equal(overridden.source, 'mixed', '部分覆盖 → 全局 source=mixed');
  assert.equal(overridden.overrideApplied, true);
  console.log('  覆盖后 source 实测：' + JSON.stringify({ MAX_WAIT_MS: overridden.sources.snapshot.MAX_WAIT_MS, QUIET_SIG_MS: overridden.sources.snapshot.QUIET_SIG_MS, 全局: overridden.source }));
  // 反向 fixture：覆盖成与冻结值相同的数 → 必须仍判 default（source 反映「是否偏离冻结值」）
  const same = loadParams({ env: {}, configPath: cfgPath, overrideJson: { snapshot: { MAX_WAIT_MS: 8000 } } });
  assert.equal(same.sources.snapshot.MAX_WAIT_MS, 'default', '写回同一冻结值时不应误判为 override');
  assert.equal(same.source, 'default');
});

test('判据⑩ 环境变量 AC_PARAMS_JSON 是合法覆盖入口（分组合并）', () => {
  const cfgPath = path.join(REPO_ROOT, PARAM_FILE_REL);
  const r = loadParams({ env: { AC_PARAMS_JSON: JSON.stringify({ snapshot: { QUIET_SIG_MS: 400 }, organize: { IDENT_TH: 0.9 } }) }, configPath: cfgPath });
  assert.equal(r.params.snapshot.QUIET_SIG_MS, 400);
  assert.equal(r.params.organize.IDENT_TH, 0.9);
  assert.equal(r.params.snapshot.QUIET_ANY_MS, SPEC_FROZEN.snapshot.QUIET_ANY_MS, '未覆盖项保持冻结值');
  assert.equal(r.source, 'mixed');
});

test('判据⑩ 非法覆盖值（字符串 / 0 / 负数 / NaN / 坏 JSON）一律忽略，冻结语义不变', () => {
  const cfgPath = path.join(REPO_ROOT, PARAM_FILE_REL);
  const bad = loadParams({
    env: { AC_PARAMS_JSON: '{"snapshot":{"QUIET_SIG_MS":"800"}}' },
    configPath: cfgPath,
    overrideJson: { snapshot: { QUIET_ANY_MS: 0, MIN_INTERVAL_MS: -5, MAX_WAIT_MS: NaN } },
  });
  assert.deepEqual(bad.params.snapshot, SPEC_FROZEN.snapshot, '非法值不得改变任何冻结值');
  assert.equal(bad.source, 'default');
});

test('判据⑩ 配置文件缺失 → 回落内置冻结值（fileLoaded=false，值仍等于冻结值）', () => {
  const tmp = path.join(os.tmpdir(), 'ac-params-missing-' + Date.now() + '.json');
  const r = loadParams({ env: {}, configPath: tmp });
  assert.equal(r.fileLoaded, false);
  assert.deepEqual(r.params.snapshot, SPEC_FROZEN.snapshot);
  assert.equal(r.source, 'default');
});

test('判据⑩ manifest.params 落盘形态：schemaVersion + 分组生效值 + 逐参数 source + 相对路径', () => {
  const cfgPath = path.join(REPO_ROOT, PARAM_FILE_REL);
  const view = manifestParamsView(loadParams({ env: {}, configPath: cfgPath }));
  assert.equal(view.schemaVersion, PARAM_SCHEMA_VERSION);
  assert.equal(view.source, 'default');
  assert.equal(view.file, PARAM_FILE_REL);
  assert.deepEqual(view.snapshot, SPEC_FROZEN.snapshot);
  const sources = view.sources as Record<string, Record<string, string>>;
  assert.deepEqual(Object.keys(sources).sort(), ['attribution', 'organize', 'snapshot']);
  assert.equal(Object.keys(sources.snapshot).length + Object.keys(sources.attribution).length + Object.keys(sources.organize).length, 14, '20 定案 11 + 19 定案 3（additive）');
  // 不得含宿主绝对路径
  assert.equal(/[A-Za-z]:[\\/]/.test(JSON.stringify(view)), false, 'manifest.params 不得含宿主绝对路径');
});

test('结构指纹相似度：同构 = 1 / 相异 = 0 / 空 = null（去重数学的独立期望值）', () => {
  const fp = (tokens: string[]): StructuralFingerprint => ({ tokens, nodes: tokens.length, total: tokens.length, truncated: false });
  const a = fp(['0/html', '1/body', '2/button#grow', '2/div#rows']);
  const same = fp(['0/html', '1/body', '2/button#grow', '2/div#rows']);
  const grown = fp(['0/html', '1/body', '2/button#grow', '2/div#rows', '3/div.row']);
  const other = fp(['9/x-a', '8/x-b', '7/x-c', '6/x-d']);   // 零共享 token
  assert.equal(structuralSimilarity(a, same), 1, '完全同构应为 1');
  assert.equal(structuralSimilarity(a, other), 0, '无共享 token 应为 0');
  const grownSim = structuralSimilarity(a, grown);
  assert.ok(grownSim != null && grownSim > 0.7 && grownSim < 0.92, '新增一行应使相似度下降但不为 0（实测 ' + grownSim + '）');
  assert.equal(structuralSimilarity(a, fp([])), null, '空指纹应为 null（无可比对象）');
  assert.equal(structuralSimilarity(null, a), null);
  // 反向 fixture：判据不恒真——不同结构在阈值下必须被判「不相似」
  assert.ok((structuralSimilarity(a, other) ?? 0) < 0.92, '结构完全不同必须低于 SIM_THRESHOLD');
});

test('路由四分类：path 重要 / query 记录 / hash 不触发 / same 丢弃（含跨源）', () => {
  const base = 'http://127.0.0.1:1234/snap-lab';
  assert.equal(classifyRoute(base, 'http://127.0.0.1:1234/snap-lab/detail'), 'path');
  assert.equal(classifyRoute(base, 'http://127.0.0.1:1234/snap-lab?tab=2'), 'query');
  assert.equal(classifyRoute(base, base + '#s1'), 'hash');
  assert.equal(classifyRoute(base, base), 'same');
  assert.equal(classifyRoute(base, 'http://127.0.0.1:1234/snap-lab/detail?x=1#h'), 'path', 'path 变化优先于 query/hash');
  assert.equal(classifyRoute(base, 'http://other.example/x'), 'path', '跨源按语义切换处理');
  assert.equal(classifyRoute('about:blank', base), 'same', '无有效基准时不误报业务切换');
  assert.equal(classifyRoute(base, ''), 'same');
});
