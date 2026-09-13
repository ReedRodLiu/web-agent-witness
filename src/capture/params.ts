/**
 * capture/params.ts — 参数集中化（工单 20 Q4 定案：`config/params.json` + `manifest.params`）
 *
 * 背景（spec §Implementation Decisions 1 / §7，20 定案，ADR-0004）：
 *  - 三组 11 个参数集中 `config/params.json`（票 08 起快照组另含 19 定案三个结果态参数，见下），
 *    运行期可覆盖，**不硬编码常量**；
 *  - 每个 run 的实际生效值 + 每参数 `source: default|override` + `schemaVersion` 落 `manifest.params`，
 *    便于补样复算与冻结值审计。
 *
 * 三组 11 参数（工单 20 原文口径）+ 票 08 additive 三参数（工单 19 定案，spec §7「结果态」行）：
 *  - `snapshot`    ：QUIET_SIG_MS / QUIET_ANY_MS / MIN_INTERVAL_MS / MAX_WAIT_MS
 *                    ＋ SUBMIT_GRACE_MS / RESULT_MIN_GAP_MS / RESULT_CAP_PER_MIN（19 定案，additive 只增不改）
 *  - `attribution` ：PRE_MS / POST_MS / TIME_ADJACENCY_MS
 *  - `organize`    ：IDENT_TH / FLOW_GAP_MS / ENTER_NEAR_MS / STEP_ACTION_BACK_MS
 *
 * 纪律（硬约束①，spec §7）：
 *  - 本模块内置的 `FROZEN_PARAMS` **就是冻结值本身**（spec §7 表 + ADR-0004 修订后的 MAX_WAIT_MS=8000）。
 *    配置文件缺项 / 非法值（非有限正数）一律回落内置冻结值，**绝不因配置错误而改变冻结语义**；
 *  - `SIM_THRESHOLD=0.92` **不在参数集中化清单之列**（06 冻结、未纳入 20 的集中化清单），仍是代码内冻结常量
 *    （见 `snapshot.ts` 的 `SIM_THRESHOLD`），只暴露内部构造注入点供测试；
 *  - 票 08 的三个结果态参数（19 定案）：**只增不改**——既有 11 参数的键与值零改动，
 *    新键精确取 spec §7 冻结值（5000 / 1000 / 15）；env `AC_PARAMS_JSON` 覆盖范式不变；
 *  - `source` 的判定口径：生效值 === 内置冻结值 → `default`（无论值来自内置兜底还是 config 文件里
 *    如实誊写的同一值）；生效值 ≠ 内置冻结值 → `override`（config 文件或 `AC_PARAMS_JSON` 改动过）。
 *    这样「覆盖」只指**相对冻结默认值的偏离**，与 `config/params.json` 是否被读取无关。
 *
 * 覆盖入口（运行期）：
 *  - 环境变量 `AC_PARAMS_JSON`：形如 `{"snapshot":{"MAX_WAIT_MS":5000}}` 的**分组合并**覆盖；
 *    测试用小阈值即走此处（与票 02 `maxFileBytes` / 票 04 `AC_NET_LIMITS_JSON` 同范式）。
 */
import fs from 'fs';
import path from 'path';
import { repoRoot } from '../paths';

/** 参数 schema 版本（20 定案：随 manifest.params 落盘；本模块形态变更才 bump）。 */
export const PARAM_SCHEMA_VERSION = 1;

/** 配置文件相对仓库根的位置（manifest 内只记该**相对**路径，绝不落宿主绝对路径）。 */
export const PARAM_FILE_REL = 'config/params.json';

/** 三组 11 参数的分组名（顺序即 manifest.params 的分组顺序）。 */
export const PARAM_GROUPS = ['snapshot', 'attribution', 'organize'] as const;
export type ParamGroup = (typeof PARAM_GROUPS)[number];

/**
 * 内置冻结值（spec §7 冻结值总表 + ADR-0004：`MAX_WAIT_MS` 3000 → 8000；票 08 追加 19 定案三参数）。
 * 这些数即「冻结默认值」——测试不得在此之外发明新默认值。
 * `snapshot` 组前四键为 06/20 冻结（零改动）；后三键为 19 定案结果态参数（additive，spec §7「结果态」行）。
 */
export const FROZEN_PARAMS = {
  snapshot: {
    QUIET_SIG_MS: 800,
    QUIET_ANY_MS: 300,
    MIN_INTERVAL_MS: 2000,
    MAX_WAIT_MS: 8000,
    /** 19 定案：submit-before 之后免除 min-interval 压制的宽限窗口（专修 F4「快返回结果被吞」）。 */
    SUBMIT_GRACE_MS: 5000,
    /** 19 定案：结果态快照的短间隔合并阈值（兜底 result-merge）。 */
    RESULT_MIN_GAP_MS: 1000,
    /** 19 定案：结果态快照每 60s 滚动窗口上限（兜底 result-cap，原型初值待 V1 标定）。 */
    RESULT_CAP_PER_MIN: 15,
  },
  attribution: {
    PRE_MS: 150,
    POST_MS: 1500,
    TIME_ADJACENCY_MS: 300,
  },
  organize: {
    IDENT_TH: 0.92,
    FLOW_GAP_MS: 300000,
    ENTER_NEAR_MS: 10000,
    STEP_ACTION_BACK_MS: 60000,
  },
} as const;

export type SnapshotParams = typeof FROZEN_PARAMS.snapshot;
export type AttributionParams = typeof FROZEN_PARAMS.attribution;
export type OrganizeParams = typeof FROZEN_PARAMS.organize;
export interface Params {
  snapshot: SnapshotParams;
  attribution: AttributionParams;
  organize: OrganizeParams;
}

/** 每个参数的来源：`default` = 等于内置冻结值；`override` = 生效值偏离冻结默认值。 */
export type ParamSource = 'default' | 'override';

export interface ResolvedParams {
  schemaVersion: number;
  /** 配置文件（相对仓库根的路径；manifest 用它说明「按哪份配置生效」）。 */
  file: string;
  /** 配置文件是否真实存在且解析成功（为 false 时全部走内置冻结值）。 */
  fileLoaded: boolean;
  /** 覆盖入口是否生效（`AC_PARAMS_JSON` 或显式 override 对象）。 */
  overrideApplied: boolean;
  /** 实际生效值（11 参数，按组）。 */
  params: Params;
  /** 逐参数来源。 */
  sources: {
    snapshot: Record<keyof SnapshotParams, ParamSource>;
    attribution: Record<keyof AttributionParams, ParamSource>;
    organize: Record<keyof OrganizeParams, ParamSource>;
  };
  /** 全局汇总：全 default → `default`；全 override → `override`；混合 → `mixed`。 */
  source: 'default' | 'override' | 'mixed';
}

function isPositiveFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

/** 深拷贝内置冻结值（避免调用方原地改写常量）。 */
function frozenCopy(): Params {
  return {
    snapshot: { ...FROZEN_PARAMS.snapshot },
    attribution: { ...FROZEN_PARAMS.attribution },
    organize: { ...FROZEN_PARAMS.organize },
  };
}

/** 把一份「分组 → 参数 → 值」的候选并入目标；只接受已知键且值合法，否则如实忽略（不抛、不改冻结语义）。 */
function mergeCandidate(target: Params, candidate: unknown): void {
  if (!candidate || typeof candidate !== 'object') return;
  const obj = candidate as Record<string, unknown>;
  for (const group of PARAM_GROUPS) {
    const g = obj[group];
    if (!g || typeof g !== 'object') continue;
    const src = g as Record<string, unknown>;
    for (const key of Object.keys(target[group]) as string[]) {
      if (!(key in src)) continue;
      const v = src[key];
      if (isPositiveFinite(v)) {
        (target[group] as Record<string, number>)[key] = v;
      }
      // 非法值（字符串 / 0 / 负数 / NaN）如实忽略：冻结默认值不变。
    }
  }
}

function buildSources(params: Params): ResolvedParams['sources'] {
  const mk = <T extends Record<string, number>>(group: ParamGroup, effective: T): Record<string, ParamSource> => {
    const out: Record<string, ParamSource> = {};
    for (const key of Object.keys(effective)) {
      out[key] = effective[key] === (FROZEN_PARAMS[group] as Record<string, number>)[key] ? 'default' : 'override';
    }
    return out as Record<keyof T, ParamSource>;
  };
  return {
    snapshot: mk('snapshot', params.snapshot),
    attribution: mk('attribution', params.attribution),
    organize: mk('organize', params.organize),
  };
}

/**
 * 解析本 run 的实际生效参数。
 *
 * @param opts.env 环境变量表（默认 `process.env`）——`AC_PARAMS_JSON` 为运行期覆盖入口
 * @param opts.configPath 配置文件绝对路径（默认 `<repoRoot>/config/params.json`；测试可指别处）
 * @param opts.overrideJson 直接给定覆盖对象（测试用；与 `AC_PARAMS_JSON` 同语义）
 * @param opts.rootDir 仓库根（默认 `repoRoot()`；测试用临时目录时显式给）
 */
export function loadParams(opts?: {
  env?: Record<string, string | undefined>;
  configPath?: string;
  overrideJson?: unknown;
  rootDir?: string;
}): ResolvedParams {
  const root = opts?.rootDir ?? repoRoot();
  const configPath = opts?.configPath ?? path.join(root, PARAM_FILE_REL);
  const params = frozenCopy();

  let fileLoaded = false;
  try {
    if (fs.existsSync(configPath)) {
      mergeCandidate(params, JSON.parse(fs.readFileSync(configPath, 'utf8')));
      fileLoaded = true;
    }
  } catch {
    // 配置损坏：如实回落内置冻结值（fileLoaded=false），不因配置错误改变冻结语义。
  }

  const env = opts?.env ?? process.env;
  let overrideApplied = false;
  const applyOverride = (raw: unknown): void => {
    if (raw == null) return;
    let obj: unknown = raw;
    if (typeof raw === 'string') {
      if (!raw.trim()) return;
      try {
        obj = JSON.parse(raw);
      } catch {
        return; // 注入值非法：静默回落（同票 02/04 范式，不因测试注入失败改变生产行为）
      }
    }
    const before = JSON.stringify(params);
    mergeCandidate(params, obj);
    if (JSON.stringify(params) !== before) overrideApplied = true;
  };
  applyOverride(env.AC_PARAMS_JSON);
  applyOverride(opts?.overrideJson);

  const sources = buildSources(params);
  const flat = PARAM_GROUPS.flatMap((g) => Object.values(sources[g]));
  const nOverride = flat.filter((s) => s === 'override').length;
  const source: ResolvedParams['source'] =
    nOverride === 0 ? 'default' : nOverride === flat.length ? 'override' : 'mixed';

  return {
    schemaVersion: PARAM_SCHEMA_VERSION,
    file: PARAM_FILE_REL,
    fileLoaded,
    overrideApplied,
    params,
    sources,
    source,
  };
}

/**
 * 落 `manifest.params` 的形态（20 定案）：实际生效值 + 逐参数 `source` + `schemaVersion`。
 * 键名与分组与 `config/params.json` 对齐，便于「补样复算」直接对读。
 */
export function manifestParamsView(resolved: ResolvedParams): Record<string, unknown> {
  return {
    schemaVersion: resolved.schemaVersion,
    source: resolved.source,
    file: resolved.file,
    fileLoaded: resolved.fileLoaded,
    overrideApplied: resolved.overrideApplied,
    snapshot: { ...resolved.params.snapshot },
    attribution: { ...resolved.params.attribution },
    organize: { ...resolved.params.organize },
    sources: resolved.sources,
  };
}
