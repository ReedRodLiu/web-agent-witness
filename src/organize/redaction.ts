/**
 * organize/redaction.ts — 票 15：B 类脱敏引擎（export-time redaction，工单 10 定案）
 *
 * 定位（ADR-0002 术语纪律：capture-time ≠ export-time，两词不得混用）：
 *  - 本模块是**整理期（export-time）**脱敏引擎：organize 产出 B 类时，对档案内**全部文本介质**
 *    按四档动作 drop / placeholder / hash / mask 处理（工单 10 Answer Q1–Q6 权威口径）。
 *    它**不是** capture-time 引擎——采集期高危秘密阻断（src/capture/suppress.ts，冻结不改）在
 *    写盘之前已经让高危秘密只以指纹存在；两套引擎调用时机、规则面、介质面都不同，
 *    **不复用实现**，仅在「词表同源登记」意义上关联（KR00 规则 = capture 引擎统一秘密键词表
 *    逐字同源，装载时只读导入并核验，写入 run 规则快照——PROGRESS §3.1.2 NOTE 5 接缝）。
 *  - **规则三件套**（工单 10 Q3）：内置默认库 `config/default-rules.json`（随代码发布）+
 *    用户覆盖文件（缺省不存在；`config/redaction-overrides.json` 或环境变量
 *    `AC_REDACTION_OVERRIDES_JSON` 指向的文件；规则级 merge、用户 id 优先、新 id 追加末位）+
 *    **run 规则快照必落盘** `analysis/redaction/rules.json`（含 fingerprint，B 类自包含可复现）。
 *  - **介质矩阵落地（工单 10 Q2）**：文本类介质自动脱敏。应用点 = **序列化前统一 pass**
 *    （redactDoc 深遍历 B 类文档对象树）：URL 型字段走 netUrl 通道（query 参数键名规则 +
 *    值形态兜底、主机/路径段值形态兜底、结构字符保留）；操作标签字段走 action 通道；
 *    其余文本走 struct 通道——每个字符串叶子先查键名规则（具名控件按键名，如
 *    action.input.value / submit.fields 的 {name,value} 对、body/结构 JSON 键），未命中再按
 *    值形态兜底（匿名控件按值形态，工单 10 Q6）。**设计上留有接缝性质**：票 16 证据包与
 *    票 17 coverage.json 接入时，对新增 B 类文档对象调用同一 redactDoc pass 即自动覆盖
 *    （console/storage/netBody/html 等介质按其通道命名传入即可），无需第二套实现。
 *  - **截图 / 视频不做自动脱敏/模糊**（工单 10 用户裁定）：redactDoc 不触碰视觉介质；
 *    生成 `analysis/redaction/review-checklist.md`（buildReviewChecklist：截图/视频 ref +
 *    命中上下文时间线行 seq），index.redaction.mediaCoverage.manualReview 覆盖截图与视频。
 *  - **脱敏日志** `analysis/redaction/log.json`：每条 `{medium, where, rule, action, valueFp}`
 *    （additive 附 `seq` = 所属 B 类条目 evidence 锚即 A 类原文行）——A 类原文(seq) ↔
 *    B 类脱敏值(where 指针可回查) ↔ 日志(where+指纹) 三方对应；**日志不含原值**
 *    （valueFp = sha256 前 8 位，与 capture-time 指纹同一 fingerprint8 实现，审计可核对不可逆）。
 *  - **确定性**：纯函数式规则应用 + 确定性遍历序（对象键序 = 构建序）；无 Date.now()/随机；
 *    同一 raw 反复整理，redaction 三件与其余 B 类产物字节一致。
 *  - `where` 指针形态 = `<analysis 内相对文件>#<RFC6901 JSON Pointer>`，可程序化回查到
 *    脱敏后的叶子（验收测试逐条回查断言）。
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { repoRoot } from '../paths';
import { FP_PREFIX, fingerprint8, SECRET_KEY_RE_SOURCE } from '../capture/suppress';

// ------------------------------------------------------------------ 类型

export type RedactionAction = 'drop' | 'placeholder' | 'hash' | 'mask';

export interface RedactionRule {
  id: string;
  /** 键名规则靶层：headerKey / paramKey / jsonKey / storageKey（值形态规则无 target）。 */
  target?: string;
  pattern: string;
  action: RedactionAction;
  /** placeholder 的占位符文本（如 `<password>` / `<idcard>`）；drop 的替换文本（缺省删空）。 */
  value?: string;
  /** mask 的类型化掩码（phone/email/intranetIp/name）；缺省按值形态自适应。 */
  mask?: string;
  /** hash 取正则捕获组（VR08 key=value：取第 2 组为原值）。 */
  hashGroup?: number;
  /** hash 的输出模板（`$1=$FP`：键保留、值为指纹）。 */
  template?: string;
  mediums: string[];
  /** true = 按 capture 引擎词表边界语义编译（`(^|[^a-z0-9])…($|[^a-z0-9])`，防 design/author 误命中）。 */
  wholeKey?: boolean;
  note?: string;
}

export interface RedactionMediumSwitch {
  enabled: boolean;
  note?: string;
}

// ---------------------------------------------- 声明式脱敏边界（ADR-0005）

/**
 * 六类 field role（有限、显式、可枚举——ADR-0005 §2.1）。
 *
 * **这是安全决策的唯一权威入口**：一个位置是否处理、执行哪个动作，由
 * `medium + schema/path role` 决定，不由「值/键字符串长什么样」决定。
 * 旧 `isOpaqueKey` 式判据降级为 secondary scanner（defense-in-depth），
 * **不得**再决定「一个已声明为 sensitive 的字段是否需要处理」。
 */
export type FieldRole =
  | 'STRUCTURAL'        // schema 固定结构键：逐字保留，绝不参与代理
  | 'USER_SAFE'         // 已允许外发的业务信息：按声明保留
  | 'USER_SENSITIVE'    // 无条件执行声明动作（与值长相无关）
  | 'USER_DYNAMIC_MAP'  // map key 本身属用户数据：键一律确定性代理
  | 'USER_TEXT'         // 正式允许的业务文本：保留（secondary scanner 附加保护）
  | 'UNCLASSIFIED';     // 未声明 policy：fail closed，不得静默 pass-through

/** role → 默认动作（`declared` = 取 policy 自身声明的四档动作）。 */
export const ROLE_ACTIONS: Record<FieldRole, string> = {
  STRUCTURAL: 'keep',
  USER_SAFE: 'keep',
  USER_SENSITIVE: 'declared',
  USER_DYNAMIC_MAP: 'proxy-key',
  USER_TEXT: 'keep',
  UNCLASSIFIED: 'fail-closed',
};

/** 单条 field policy：一个 B 类位置 → 唯一 role（ADR-0005 §4 判据 ①）。 */
export interface FieldPolicy {
  id: string;
  /**
   * selector 三形态（按数组顺序首个命中生效）：
   *  - `key:<键名>`           键名精确匹配（任意介质）
   *  - `key:<键名>:<介质>`    键名 + 介质限定
   *  - `path:<指针前缀>`      指针前缀匹配
   */
  selector: string;
  role: FieldRole;
  /** 限定的介质（缺省不限）。 */
  medium?: string;
  /** 声明动作：keep / drop / placeholder / hash / mask / proxy-key / pair-aware / url-channel / opaque-scrub / declared。 */
  action: string;
  value?: string;
  mask?: string;
  /** true = 该位置下整个子树属用户数据键域。 */
  wholeSubtree?: boolean;
  note?: string;
}

/** dynamic map 作用域声明（**不是**「遍历所有 object key 全部重写」）。 */
export interface DynamicMapScope {
  id: string;
  path: string;
  wholeSubtree?: boolean;
  keyRole?: FieldRole;
  note?: string;
}

/**
 * 整份制品（文件）级 policy（票 #65 / ADR-0008 §3.2；ADR-0005 的有限扩展面）。
 * 用于声明「整份 B 类文件」的 role（如 DOM 骨架 = STRUCTURAL keep），避免把骨架内的
 * tag/class/id 等结构性键逐个塞进 fieldPolicies。
 */
export interface ArtifactPolicy {
  id: string;
  /** `path:<analysis 内相对路径前缀>`（如 `path:/evidence/dom`）。 */
  selector: string;
  role: FieldRole;
  action: string;
  note?: string;
}

export interface DeclarativeBoundary {
  note?: string;
  failClosed?: { policy: string; behavior: string; note?: string };
  roles: Record<string, { action: string; note?: string }>;
  structuralKeys: { note?: string; keys: string[] };
  dynamicMapScopes: { note?: string; scopes: DynamicMapScope[] };
  /** 整份制品（文件）级 policy（票 #65）；用于声明 DOM 骨架等结构制品的 role。 */
  artifactPolicies?: { note?: string; policies: ArtifactPolicy[] };
  fieldPolicies: { note?: string; policies: FieldPolicy[] };
  archiveGeneratedDigestPaths?: unknown;
  surrogate?: { prefix?: string; hexLength?: number; collisionDetection?: string; collisionBehavior?: string; noOverwrite?: string; note?: string };
}

export interface RedactionRuleset {
  v: number;
  profile: string;
  keyRules: RedactionRule[];
  valueRules: RedactionRule[];
  mediums: Record<string, RedactionMediumSwitch>;
  /** 声明式安全边界（ADR-0005）；缺省（老覆盖文件）时引擎按内置库补齐。 */
  declarativeBoundary: DeclarativeBoundary;
}

export interface LoadedRules {
  ruleset: RedactionRuleset;
  builtinFile: string;
  /** 用户覆盖文件登记名（env 指向时只登记文件名，不含宿主绝对路径——B 类无宿主路径纪律）。 */
  overridesFile: string | null;
  overrideApplied: boolean;
  /** 生效规则集指纹 = sha256 前 8 位（覆盖文件生效即变化）。 */
  fingerprint: string;
}

export interface RedactionLogEntry {
  /** 介质通道（工单 10 介质矩阵词表：netUrl/netHeader/netBody/struct/action/console/storage/html）。 */
  medium: string;
  /** 位置指针 = `<analysis 相对文件>#<RFC6901 JSON Pointer>`。 */
  where: string;
  rule: string;
  action: RedactionAction;
  /** 原值 sha256 前 8 位指纹（同值同指纹；不含原值）。 */
  valueFp: string;
  /** 所属 B 类条目 evidence 锚（= A 类原文时间线行 seq）；无锚叶子缺省。 */
  seq?: number;
}

// ------------------------------------------------------------------ 规则装载（三件套之一 + 之二）

const BUILTIN_RULES_FILE = 'config/default-rules.json';
const OVERRIDE_RULES_FILE = 'config/redaction-overrides.json';
const OVERRIDE_ENV = 'AC_REDACTION_OVERRIDES_JSON';

function readRuleFile(file: string): RedactionRuleset | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as RedactionRuleset;
  } catch {
    return null; // 覆盖文件损坏：如实回落内置默认库（与 capture 侧 loadSuppressOverrides 同范式）
  }
}

/**
 * 装载生效规则集：内置默认库 + 用户覆盖（缺省不存在）→ 规则级 merge（用户 id 优先，
 * 新 id 追加末位——兜底优先级低于内置具体规则）+ 介质开关覆盖 + fingerprint。
 * @param opts.overrideJson 直注入覆盖对象（测试用；与 env 文件同语义）
 * @param opts.env 环境变量表（默认 process.env）
 */
export function loadRedactionRules(
  opts: { overrideJson?: unknown; env?: Record<string, string | undefined>; rootDir?: string } = {},
): LoadedRules {
  const rootDir = opts.rootDir ?? repoRoot();
  const builtinFile = path.join(rootDir, BUILTIN_RULES_FILE);
  const builtin = readRuleFile(builtinFile);
  if (!builtin) throw new Error(`内置脱敏规则库不可读：${BUILTIN_RULES_FILE}（export-time redaction 装载失败）`);

  // 覆盖入口优先级：直注 > env 文件 > config/redaction-overrides.json（缺省不存在）
  let overrideDoc: Partial<RedactionRuleset> | null = null;
  let overridesFile: string | null = null;
  const env = opts.env ?? process.env;
  if (opts.overrideJson !== undefined && opts.overrideJson !== null) {
    overrideDoc = opts.overrideJson as Partial<RedactionRuleset>;
    overridesFile = '<inline>';
  } else if (env[OVERRIDE_ENV]) {
    const p = String(env[OVERRIDE_ENV]);
    const doc = readRuleFile(p);
    if (doc) {
      overrideDoc = doc;
      overridesFile = path.basename(p); // 只登记文件名（B 类不得含宿主绝对路径）
    } else {
      overridesFile = path.basename(p); // 指定了但不可读：如实回落（overrideApplied=false 承载）
    }
  } else {
    const p = path.join(rootDir, OVERRIDE_RULES_FILE);
    if (fs.existsSync(p)) {
      const doc = readRuleFile(p);
      if (doc) {
        overrideDoc = doc;
        overridesFile = OVERRIDE_RULES_FILE;
      } else {
        overridesFile = OVERRIDE_RULES_FILE;
      }
    }
  }

  const keyRules = [...builtin.keyRules];
  const valueRules = [...builtin.valueRules];
  if (overrideDoc) {
    for (const r of overrideDoc.keyRules ?? []) {
      const i = keyRules.findIndex((x) => x.id === r.id);
      if (i >= 0) keyRules[i] = r;
      else keyRules.push(r);
    }
    for (const r of overrideDoc.valueRules ?? []) {
      const i = valueRules.findIndex((x) => x.id === r.id);
      if (i >= 0) valueRules[i] = r;
      else valueRules.push(r);
    }
  }
  const mediums: Record<string, RedactionMediumSwitch> = {};
  for (const [k, v] of Object.entries(builtin.mediums)) mediums[k] = { ...v };
  if (overrideDoc?.mediums) {
    for (const [k, v] of Object.entries(overrideDoc.mediums)) {
      mediums[k] = { ...(mediums[k] ?? { enabled: true }), ...v };
    }
  }

  const ruleset: RedactionRuleset = {
    v: builtin.v,
    profile: builtin.profile,
    keyRules,
    valueRules,
    mediums,
    // 声明式边界：内置库为唯一权威声明面（ADR-0005 §3.1「不新建第二套规则源」）。
    // 覆盖文件若**显式**提供 declarativeBoundary 才做字段级 merge（少见的定制场景），
    // 否则沿用内置——老覆盖文件（v1，无此段）自然向后兼容。
    declarativeBoundary: (overrideDoc as Partial<RedactionRuleset>)?.declarativeBoundary
      ? { ...builtin.declarativeBoundary, ...(overrideDoc as Partial<RedactionRuleset>).declarativeBoundary! }
      : builtin.declarativeBoundary,
  };
  const fingerprint = FP_PREFIX + fingerprint8(
    JSON.stringify({ keyRules, valueRules, mediums, declarativeBoundary: ruleset.declarativeBoundary }),
  );
  return { ruleset, builtinFile: BUILTIN_RULES_FILE, overridesFile, overrideApplied: overrideDoc != null, fingerprint };
}

// --------------------------------------------------- 声明式策略解析（ADR-0005 决策入口）

/**
 * Policy resolver —— **安全决策的唯一入口**（ADR-0005 §2 / §3.1）。
 *
 * 旧口径：`isOpaqueKey(value/key)` 猜「像不像秘密」→ 放行/处理。开放集，九轮不收敛。
 * 新口径：`location(medium + key/path) + role` → `declared action`。
 *
 * `keyRules` / `valueRules`（pattern heuristics）在迁移后降级为 **secondary scanner**：
 * 它们仍会跑、仍能发现意外秘密、仍在 `USER_TEXT` 等位置提供附加保护，但**不再决定**
 * 「一个已声明为 sensitive 的字段是否需要处理」——已声明位置的判定先于并独立于它们。
 *
 * 实证（ADR-0005 §2.4）：`password = "abc"` 完全不像 opaque token，仍必须处理。
 */
export interface ResolvedPolicy {
  role: FieldRole;
  action: string;
  policyId: string | null;
  value?: string;
  mask?: string;
  wholeSubtree?: boolean;
}

/** 已登记介质名（`key:<名>:<介质>` 限定形态的判定依据；惰性求值以避开声明顺序）。 */
let KNOWN_MEDIUMS_CACHE: Set<string> | null = null;
function isKnownMedium(m: string): boolean {
  if (KNOWN_MEDIUMS_CACHE === null) KNOWN_MEDIUMS_CACHE = new Set(TEXT_MEDIUM_ORDER);
  return KNOWN_MEDIUMS_CACHE.has(m);
}

/** `${key}` → 声明式 selector 命中测试（key / key:medium / path:前缀 三形态）。 */
function selectorMatches(sel: string, key: string, pointer: string, medium: string): boolean {
  if (sel.startsWith('path:')) {
    const prefix = sel.slice(5);
    return pointer === prefix || pointer.startsWith(prefix + '/');
  }
  if (sel.startsWith('key:')) {
    const rest = sel.slice(4);
    const i = rest.indexOf(':');
    const name = i >= 0 ? rest.slice(0, i) : rest;
    const med = i >= 0 ? rest.slice(i + 1) : null;
    // `:medium` 限定形态：`key:<archive-meta>` 等占位后缀不算介质限定，故只认已登记介质名。
    if (med !== null && isKnownMedium(med)) {
      return key === name && medium === med;
    }
    return key === rest;
  }
  return false;
}

/**
 * `sha256` 前 16 位指纹 —— **仅用于 dynamic key surrogate**（ADR-0005 §3.2）。
 *
 * 与 capture 侧 `fingerprint8` 同一算法、同一次摘要，只是取更长前缀；
 * 不引入新密码学体系。8 位版本仍用于 `valueFp` 台账（既有审计契约不变）。
 */
export function fingerprint16(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 16);
}

/**
 * 解析一个位置的角色与动作。**顺序即优先级**（与 keyRules 同约定，首个命中生效）：
 *  ① STRUCTURAL 固定清单（无论介质，最高优先——结构键绝不参与代理）；
 *  ② fieldPolicies 显式声明；
 *  ③ archive-generated digest metadata（provenance 判定，见 §2.3）；
 *  ④ 未命中 → `UNCLASSIFIED`（fail closed；在 B 类用户数据面产出未决项）。
 */
export function resolvePolicy(
  boundary: DeclarativeBoundary,
  args: { key: string; pointer: string; medium: string; inUserDataScope: boolean; artifactPath?: string },
): ResolvedPolicy {
  const { key, pointer, medium, inUserDataScope } = args;
  // ⓪ 整份制品级声明（票 #65）：按文件路径前缀命中即整体采用其 role/action。
  if (args.artifactPath) {
    const ap = resolveArtifactPolicy(boundary, args.artifactPath);
    if (ap) return { role: ap.role, action: ap.action, policyId: ap.id };
  }
  // ① 结构键：逐字保留（最高优先，防结构键被 dynamic-map 代理误伤）
  if (boundary.structuralKeys.keys.includes(key)) {
    return { role: 'STRUCTURAL', action: 'keep', policyId: null };
  }
  // ② 显式声明面
  for (const p of boundary.fieldPolicies.policies) {
    if (p.medium && p.medium !== medium) continue;
    if (!selectorMatches(p.selector, key, pointer, medium)) continue;
    return {
      role: p.role,
      action: p.action,
      policyId: p.id,
      value: p.value,
      mask: p.mask,
      wholeSubtree: p.wholeSubtree,
    };
  }
  // ③ 声明为 dynamic-map 的位置（键域属用户数据）→ 键位代理、值按 policy
  if (inUserDataScope) {
    return { role: 'USER_DYNAMIC_MAP', action: 'proxy-key', policyId: null };
  }
  // ④ 未声明：fail closed（**不得静默默认视为 safe**）
  return { role: 'UNCLASSIFIED', action: 'fail-closed', policyId: null };
}

/**
 * 整份制品（文件）级 policy 解析（票 #65）：按 `path:` 前缀匹配 analysis 内相对路径。
 * 返回 null = 该文件未声明 artifact policy（不改变既有 fieldPolicies 判定）。
 */
export function resolveArtifactPolicy(
  boundary: DeclarativeBoundary,
  analysisRelPath: string,
): ArtifactPolicy | null {
  const normalized = '/' + String(analysisRelPath ?? '').replace(/^\/+/, '').split(path.sep).join('/');
  for (const p of boundary?.artifactPolicies?.policies ?? []) {
    if (!p.selector.startsWith('path:')) continue;
    const prefix = p.selector.slice(5);
    if (normalized === prefix || normalized.startsWith(prefix + '/')) return p;
  }
  return null;
}

// ------------------------------------------------------------------ 四档动作与掩码

/**
 * 已是落盘/脱敏形态（幂等护栏：指纹/占位符不二次改写）。
 *
 * 【ADR-0005 §3.2】hex 长度放宽为 8 **或** 16：8 位是 `valueFp` / 值指纹 / capture 侧形态，
 * 16 位是键位 surrogate。两者都必须被识别为「已脱敏」——否则二次 pass 会把
 * `sha256:<16hex>` 当成新的不透明键再代理一次（实测：回归锁㉒ 立即 FAIL，
 * 产出「代理的代理」）。
 */
const REDACTED_FORM_RE = /^(?:bearer:|jwt:)?sha256:[0-9a-f]{8}$|^(?:bearer:|jwt:)?sha256:[0-9a-f]{16}$/;
const PLACEHOLDER_FORMS = new Set(['<password>', '<idcard>', '<redacted>']);

/**
 * 解码一层 JSON 字符串，返回 `{value, mode}`；不可解返回 null。
 *  - `literal`：文本本身是带外层引号的 JSON 字符串字面量（如 `"{\"token\":\"…\"}"`）→ 直接解析；
 *  - `bare`：文本是**不含外层引号**的转义体（如取自键值对的值 `{\"token\":\"…\"}`）→ 包裹后解析。
 * 两者解码方向一致，但**重编码方式不同**（literal 需补回外层引号），故必须区分，否则丢结构。
 *
 * 模块级唯一实现：引擎（多层序列化收敛）与 `resolveRedactionWhere`（where 回查下钻）共用，
 * 不在两处复制解码逻辑。
 */
function decodeJsonString(s: string): { value: string; mode: 'literal' | 'bare' } | null {
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      const v = JSON.parse(s) as unknown;
      if (typeof v === 'string') return { value: v, mode: 'literal' };
    } catch {
      /* 非法字面量 → 试裸转义体 */
    }
  }
  try {
    const v = JSON.parse('"' + s + '"') as unknown;
    if (typeof v === 'string') return { value: v, mode: 'bare' };
  } catch {
    /* 不可解 */
  }
  return null;
}

function encodeJsonString(s: string, mode: 'literal' | 'bare'): string {
  return mode === 'literal' ? JSON.stringify(s) : JSON.stringify(s).slice(1, -1);
}

/**
 * 不透明键形态判别（dynamic-key 安全轮；map key 判据的第二信号）。
 *
 * 为什么必需：密钥作 map key 时**自身无任何值形态特征**（`sessionMap[<opaqueSecret>]`），
 * 值形态规则对键名无从命中；容器规则能覆盖「具名凭证容器下的键」，但**根级/深层无容器信号**
 * 的 map（如 `{"<opaqueSecret>":{…}}`）仍会穿透——故对「高熵不透明串」直接判定为敏感键。
 *
 * 判据（保守，防误伤描述性键名）：长度 ≥ 12 且**同时含字母与数字**且不含空白/中日韩文字。
 * 由此排除：纯字母描述键（`sessionMap`/`plainTokenValue`/`regionsMap`）、短 id（`user-1001` 9 字符
 * ——由容器规则覆盖）、纯数字串（值形态规则覆盖）。误伤面（如实登记）：非秘密但形如随机串的键
 * （UUID、订单号、含字母日期）也会被改名——代价仅为 B 类键名可读性，不触碰 schema 结构键、不丢信息
 * （valueFp 保留同键可关联语义）。
 */
function isOpaqueKey(k: string): boolean {
  return k.length >= 12 && /[A-Za-z]/.test(k) && /\d/.test(k) && !/[\s\u4e00-\u9fff]/.test(k);
}

/** 纯 ASCII 字母词（无数字/标点）：判「记录字段名」而非「map 键」用的保守信号。 */
function isPureLetterWord(k: string): boolean {
  return /^[A-Za-z]+$/.test(k);
}

/**
 * canonical 百分号编码判别（dynamic-key 安全轮收口：`%7B%22token%22…` / `token%3D…` 形态）。
 *
 * 仅当「整串恰为自身解码结果的 canonical 编码」时返回解码结果——混合散文、半编码、
 * 双重编码一律返回 null（**不建立通用 decode 链**，边界见 schema 2026-09-17 追记）。
 * 转义十六进制大小写宽容（`%7b` 与 `%7B` 等价），转义之外逐字比较，故正文（含中文、
 * 空格）的字符串不会被误判为编码形态。模块级唯一实现（引擎与 where 回查共用）。
 */
const PERCENT_ESCAPE_RE = /%[0-9A-Fa-f]{2}/;
const percentNorm = (x: string): string => x.replace(/%[0-9A-Fa-f]{2}/g, (m) => m.toUpperCase());
function decodeCanonicalPercent(s: string): string | null {
  if (s.length < 3 || !PERCENT_ESCAPE_RE.test(s)) return null;
  let dec: string;
  try {
    dec = decodeURIComponent(s);
  } catch {
    return null;
  }
  if (dec === s) return null;
  try {
    return percentNorm(encodeURIComponent(dec)) === percentNorm(s) ? dec : null;
  } catch {
    return null;
  }
}

const MASKS: Record<string, (v: string) => string> = {
  phone: (v) => v.slice(0, 3) + '****' + v.slice(-4),
  email: (v) => {
    const i = v.indexOf('@');
    return (i > 0 ? v[0] : '') + '***' + (i >= 0 ? v.slice(i) : '');
  },
  intranetIp: (v) => {
    const p = v.split('.');
    return p.length === 4 ? p[0] + '.' + p[1] + '.*.*' : '*';
  },
  name: (v) => (v.length <= 2 ? v[0] + '*' : v[0] + '*'.repeat(v.length - 2) + v[v.length - 1]),
};

/** 值形态自适应（工单 10 设计缺口 3：键名规则 mask 无类型时按值形态选类型化掩码）。 */
function adaptiveMask(v: string): string {
  if (/^1[3-9]\d{9}$/.test(v)) return MASKS.phone(v);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return MASKS.email(v);
  if (/^(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\./.test(v)) return MASKS.intranetIp(v);
  return MASKS.name(v);
}

function applyAction(rule: RedactionRule, v: string): string {
  switch (rule.action) {
    case 'drop':
      return rule.value != null ? rule.value : '';
    case 'placeholder':
      return rule.value || '<redacted>';
    case 'hash':
      return REDACTED_FORM_RE.test(v) ? v : FP_PREFIX + fingerprint8(v);
    case 'mask': {
      if (rule.mask && MASKS[rule.mask]) return MASKS[rule.mask](v);
      return adaptiveMask(v);
    }
    default:
      return v;
  }
}

/**
 * **声明式 policy 的动作执行**（ADR-0005 §2.1）。
 *
 * 与 `applyAction`（二次扫描器用，动作取自 KR/VR 规则）的区别：本函数的动作来自
 * `declarativeBoundary.fieldPolicies` 的**显式声明**，故必须覆盖声明词表的全部取值
 * （含 `proxy-key` / `url-channel` / `opaque-scrub` / `pair-aware` 等非规则动作）。
 *
 * 语义要点（Decision 1「界内一律处理」）：
 *   · `hash` / `placeholder` / `drop` / `mask` = 字面动作，**不看值长什么样**；
 *   · `proxy-key` = 键位代理语义（值位沿用确定性指纹，与键位 surrogate 同一体系）；
 *   · `url-channel` / `opaque-scrub` / `pair-aware` = 复合语义，需要通道上下文，
 *     本函数内**不重复实现**（由既有 URL 通道 / scrub 路径负责），返回原值交后续路径。
 *     这样避免「同一语义两处实现」的漂移风险。
 */
function applyDeclaredAction(
  decl: { action: string; value?: string; mask?: string },
  v: string,
): string {
  switch (decl.action) {
    case 'drop':
      return decl.value != null ? decl.value : '';
    case 'placeholder':
      return decl.value || '<redacted>';
    case 'hash':
    case 'proxy-key':
      return REDACTED_FORM_RE.test(v) ? v : FP_PREFIX + fingerprint8(v);
    case 'mask': {
      const fn = decl.mask && MASKS[decl.mask];
      if (fn) return fn(v);
      return adaptiveMask(v);
    }
    default:
      // 复合语义（url-channel / opaque-scrub / pair-aware）与 keep：保持原值，
      // 交既有专门路径处理（本函数不重复实现其语义）。
      return v;
  }
}

// ------------------------------------------------------------------ 引擎

/** B 类叶子 → 介质通道归因（按 JSON 键名 / 值形态；工单 10 介质矩阵通道词表）。 */
const URL_KEYS = new Set(['url', 'repUrl', 'targetUrl', 'href', 'endpoint', 'pathPattern', 'host', 'wsUrl']);
const ACTION_KEYS = new Set(['action', 'actionName', 'actionKind', 'actionLabel']);
const URL_VALUE_RE = /^(?:https?|wss?):\/\//i;
/** textAuto 声明的固定通道序（介质矩阵文本介质；未出现的通道不虚报）。 */
export const TEXT_MEDIUM_ORDER = ['netHeader', 'netUrl', 'netBody', 'struct', 'action', 'console', 'storage', 'html'] as const;
const WALK_DEPTH_CAP = 64;

interface CompiledKeyRule {
  rule: RedactionRule;
  re: RegExp;
}

export interface RedactionStats {
  processed: number;
  byAction: Record<RedactionAction, number>;
  byMedium: Record<string, number>;
  byRule: Record<string, number>;
}

export interface RedactionEngine {
  readonly ruleset: RedactionRuleset;
  readonly fingerprint: string;
  /**
   * 对一份 B 类文档对象做深度脱敏（原位改写）；`file` 为 analysis 内相对文件名（where 指针前缀）。
   * `opts.userDataKeys`（默认 false）：**键名规则开关**。B 类六清单的 JSON 键是 **schema 结构键**
   * （如 flows 的 `identity`=页面身份 id、index 的 vocabulary 键 `meta.session`），不是用户数据键——
   * 对它们套键名规则会误伤（实证：KR14 把 `identity:"pg-002"` 改写成 `<idcard>`、KR00 把词汇表
   * 键 `meta.session` 的释义哈希化），故六件 pass 默认只跑**值形态兜底**（匿名控件按值形态，
   * 工单 10 Q6）。票 16 证据包对 raw 行/结构的**内容副本**（含 submit.fields {name,value} 对、
   * body/storage 用户键值对）开启 userDataKeys=true，同一 pass 即获得「具名控件按键名」覆盖。
   * URL query 参数键名规则不受此门约束（query 键名是 URL 内的用户数据，介质矩阵明定键名规则+值形态兜底）。
   *
   * `opts.userDataKeys=true` 时另启用 **pair-aware**（PROGRESS §3.1.5 NOTE 1 的过度承诺修正，
   * 票 16 强制接缝）：形如 `{name, value}` 的对象（`action.submit.fields[]`、struct 具名控件节点），
   * `value` 的规则由**兄弟 `name`** 决定（`name` 命中键名规则 → 该规则作用于 `value`），
   * 而不是把整个 JSON 当普通叶节点扫描。`name` 未命中键名规则时回落值形态兜底（两机制各司其位）。
   *
   * `opts.headerKeys`（默认 false）：**HTTP 头名靶层开关**（票 16 证据包网络行用）。开启后
   * `headers` 对象的直接子键按介质 `netHeader` 做 `headerKey` 靶向键名规则（KR01 authorization /
   * KR02 cookie / KR03/KR04 模式），值形态兜底同通道——否则头名（authorization/cookie）不在
   * 用户数据键空间里，会话凭证会原样穿透（票 14 定案①「header/url 已脱敏」由本开关兑现）。
   *
   * `opts.fallbackMedium`（默认 `'struct'`）：**无 URL / action 形态的键的兜底介质**。
   * 证据包 `body-digests.ndjson` 是 **raw 网络 body 的内容副本**，其键名须按 `netBody` 判定——
   * 与该介质在文档里声明的通道一致（KR11/KR12/KR13 为 netBody 专属键名规则：token/secret/
   * appsecret/session/jsessionid/api_key…）。若不指定，这些键会落到 struct 兜底通道，
   * 使 body 内的会话/凭证键值**明文穿透**（2026-09-17 票 16 独立审查后实证并修复）。
   */
  redactDoc(doc: unknown, file: string, opts?: { userDataKeys?: boolean; headerKeys?: boolean; fallbackMedium?: string }): void;
  log(): RedactionLogEntry[];
  stats(): RedactionStats;
  /** 本次实际扫描过的文本介质通道（textAuto 声明用；未出现的介质不虚报）。 */
  scannedChannels(): string[];
  /**
   * `download.record` 的 `suggestedFilename` 权威掩码产出（schema 工单 15 追记⑤：organize 期
   * 10 掩码预览，覆盖 capture 期预览值）。当前 B 类无下载清单（票 16 证据包为消费方），本票
   * 仅落权威产出能力与登记，不虚构新 B 类文件。
   */
  redactFilename(name: string): string;
  /**
   * user-data 对象树的**动态键重写**（dynamic-key 安全轮，2026-09-17）：对 `obj` 子树执行
   * 「user-data 作用域」遍历——动态/映射键按判据（键名自身命中值形态规则，或父容器键名命中
   * jsonKey 键名规则）改写为确定性指纹代理 `sha256:<fp8>`，并记入脱敏日志（where 用**脱敏后**
   * 键段，valueFp = 原键指纹，不含原键）；同对象内代理碰撞 → fail closed 抛错（绝不静默合并）。
   * **只处理键**，值仍由主 pass 处理（避免双重记账/双重改写；本方法供 `digest.sample` 这类
   * 「对象形态内容副本」在入包前预置换名，其派生的 `digest.keys[]` 因此天然同源）。
   * 返回（可能被替换的）子树；`obj` 为对象/数组时原位改写并返回同一引用。
   */
  redactUserDataKeys(obj: unknown, opts: { file: string; pointer: string; medium: string; evidence?: number[] | null }): unknown;
}

export function createRedactionEngine(loaded: LoadedRules): RedactionEngine {
  const ruleset = loaded.ruleset;
  const mediums = ruleset.mediums;
  /** 声明式安全边界（ADR-0005）——**唯一权威决策面**；`keyRules`/`valueRules` 降级为 secondary scanner。 */
  const boundary: DeclarativeBoundary = ruleset.declarativeBoundary;
  /** 声明为 STRUCTURAL 的键（最高优先：结构键绝不参与代理）。 */
  const structuralKeys = new Set(boundary?.structuralKeys?.keys ?? []);
  const keyRules: CompiledKeyRule[] = ruleset.keyRules.map((r) => ({
    rule: r,
    // wholeKey = capture 引擎同源边界语义；其余按草案各自的锚定/子串语义编译
    re: r.wholeKey ? new RegExp('(^|[^a-z0-9])(?:' + r.pattern + ')($|[^a-z0-9])', 'i') : new RegExp(r.pattern, 'i'),
  }));
  const valueRules = ruleset.valueRules.map((r) => ({ rule: r, re: new RegExp(r.pattern, 'g') }));

  const log: RedactionLogEntry[] = [];
  const scanned: Record<string, number> = {};
  const byAction: Record<RedactionAction, number> = { drop: 0, placeholder: 0, hash: 0, mask: 0 };
  const byMedium: Record<string, number> = {};
  const byRule: Record<string, number> = {};

  const mediumOn = (m: string): boolean => !!(mediums[m] && mediums[m].enabled);
  const tally = (e: Omit<RedactionLogEntry, 'valueFp'> & { valueFp: string }): void => {
    log.push(e);
    byAction[e.action] = (byAction[e.action] ?? 0) + 1;
    byMedium[e.medium] = (byMedium[e.medium] ?? 0) + 1;
    byRule[e.rule] = (byRule[e.rule] ?? 0) + 1;
  };

  const channelOf = (key: string, value: string, fallback: string): string => {
    if (URL_KEYS.has(key) || URL_VALUE_RE.test(value)) return 'netUrl';
    if (ACTION_KEYS.has(key)) return 'action';
    return fallback;
  };

  /** 键名规则匹配（targets 按上下文：叶子 = jsonKey；URL query 参数 = jsonKey+paramKey）。 */
  const matchKeyRule = (key: string, medium: string, targets: string[]): CompiledKeyRule | null => {
    if (!key) return null;
    for (const c of keyRules) {
      if (c.rule.target && !targets.includes(c.rule.target)) continue;
      if (!c.rule.mediums.includes(medium)) continue;
      if (c.re.test(key)) return c;
    }
    return null;
  };

  const recordHit = (medium: string, where: string, rule: RedactionRule, orig: string, evidence: number[] | null): void => {
    tally({
      medium,
      where,
      rule: rule.id,
      action: rule.action,
      valueFp: FP_PREFIX + fingerprint8(orig),
      ...(evidence && evidence.length > 0 ? { seq: evidence[0] } : {}),
    });
  };

  /**
   * 值形态规则匹配（键字符串本体的判定用；不记录台账——键命中的台账由调用处记原键指纹）。
   */
  const valueFormRuleId = (text: string, medium: string): string | null => {
    for (const vr of valueRules) {
      if (!vr.rule.mediums.includes(medium)) continue;
      vr.re.lastIndex = 0;
      const hit = vr.re.test(text);
      vr.re.lastIndex = 0;
      if (hit) return vr.rule.id;
    }
    return null;
  };

  /**
   * 动态/映射键判据（dynamic-key 安全轮；**对象路径**）。命中任一即改名：
   *  ① 键名自身命中值形态规则（VR*，本 medium 生效者）——手机号/证件号/JWT 等形态的键；
   *  ② 键名是不透明高熵串（`isOpaqueKey`）——**根级/深层无容器信号的 map 键**（复审 BLOCK-2：
   *     秘密作属性名时其自身即敏感值，不依赖任何容器信号）；
   *  ③ **凭证作用域**（`scopeRule` 非 null：本对象的祖先链上任一键名命中 jsonKey 键名规则，
   *     如 `sessionMap`）下的映射键。豁免「纯字母词 + 标量值」（形如记录字段名 `type`/`data`——
   *     复审 NOTE-2 过度改写收口）；**纯字母词 + 对象值仍按 map 键处理**（`{sessionMap:{alpha:{…}}}`
   *     是「id→记录」映射；判据不对称的取向：漏改名 = 明文逃逸（安全），误改名 = 可读性代价
   *     （valueFp 保留关联），故取安全侧）。
   * 幂等护栏：已是指纹/占位符形态的键不二次改写。未命中返回 null。
   */
  const dynamicKeyRule = (k: string, value: unknown, medium: string, scopeRule: string | null): string | null => {
    if (!k || REDACTED_FORM_RE.test(k) || PLACEHOLDER_FORMS.has(k)) return null;
    const vf = valueFormRuleId(k, medium);
    if (vf) return vf;
    if (isOpaqueKey(k)) return 'KEY-OPAQUE';
    // 分段支（第三轮复审 BLOCK-C 收口）：CJK/空格/`-`/`$`/`:` 前缀的复合键名（`配置[<秘密>]`、
    // `user map[<秘密>]`、`x-<秘密>`）内嵌秘密时整键两主支皆不命中，须按段判定。
    const seg = keySegmentRule(k, medium);
    if (seg) return seg;
    if (scopeRule) {
      const objectValue = value !== null && typeof value === 'object';
      if (objectValue || !isPureLetterWord(k)) return scopeRule;
    }
    return null;
  };

  /**
   * **文本路径**的键判据（内联扫描用；无对象层级可依）——与 `keyNameRule` 同源：
   * 值形态 / 不透明键 / 键名内嵌敏感片段（分段判定）。
   */
  const textDynamicKeyRule = (k: string, medium: string): string | null => keyNameRule(k, medium);

  /** 键代理改写所需的台账（值由各调用点按需保留）。 */
  const recordKeyRename = (medium: string, where: string, rule: string, orig: string, evidence: number[] | null): void => {
    tally({
      medium,
      where,
      rule,
      action: 'hash',
      valueFp: FP_PREFIX + fingerprint8(orig),
      ...(evidence && evidence.length > 0 ? { seq: evidence[0] } : {}),
    });
  };

  /**
   * **Dynamic key surrogate**（ADR-0005 §3.2）：`sha256:` + 16 hex。
   *
   * 为什么不是 8 hex：已有**真实 collision 实证**——`K00000061514` 与 `K00000064653`
   * 在 8 hex 下映射成同一 surrogate，而 surrogate 被用作 map property identity，
   * 碰撞即意味着两个不同原键静默合并成一个 property（丢值，且审计不可见）。
   *
   * 为什么不是新算法：严格复用既有 `fingerprint8` 同族的 sha256 基础设施
   * （同一次摘要取更长前缀），**不引入 HMAC / 盐 / 新密码学体系**（ADR-0005 §3.2 明令）。
   * 碰撞检测与 fail closed 由 `renameKeysInObject` 独立保证——延长只是降低概率，
   * **不是**把安全性寄托在长度上（长度是缓解，检测才是保证）。
   *
   * 与 `fingerprint8` 的关系：`valueFp` 台账仍用 8 位（既有审计契约不变），
   * surrogate 用 16 位（property identity 用途，需更低的碰撞率）。
   */
  const surrogateOf = (k: string): string => FP_PREFIX + fingerprint16(k);

  /**
   * 某位置是否已由**声明式边界**给定角色（ADR-0005）。
   * `USER_DYNAMIC_MAP` 表示该位置的键域属用户数据 → 键位**无条件代理**，
   * 不再调用 `isOpaqueKey` 猜「像不像秘密」。
   * 返回 null = 不在声明面内（由 `redactUserDataKeys` 声明式入口等既有路径处理）。
   */
  const declaredRoleFor = (key: string, pointer: string, medium: string, inUserDataScope: boolean): ResolvedPolicy | null => {
    const p = resolvePolicy(boundary, { key, pointer, medium, inUserDataScope });
    return p.policyId !== null || p.role === 'USER_DYNAMIC_MAP' || p.role === 'STRUCTURAL' ? p : null;
  };

  /**
   * **键名的容器感知判据**（dynamic-key 安全轮；对象与文本两路径**共用**）。
   *
   * 三支（任一命中即整键改名）：
   *  ① **值形态**：键名自身含手机号/证件号/JWT 等形态；
   *  ② **不透明高熵串**（`isOpaqueKey`）：秘密作属性名时其自身即敏感值，不依赖容器信号；
   *  ③ **内嵌敏感片段（分段）**：键名是 map 序列化/复合形态（`data[sessionMap][<秘密>]`、
   *     `配置[<秘密>]`、`cfg.sess.<秘密>`、`x-<秘密>`）时秘密只是**片段**，整键既非值形态也非
   *     不透明串。切分集 = `[ ] . _ - $ :` 与空白（第三轮复审 BLOCK-C/B 收口：CJK/空格前缀、
   *     `x-`/`$`/`:` 前缀形态此前漏网）；任一段命中即整键改名。
   * 返回命中的规则 id 或 null。
   */
  const keyNameRule = (k: string, medium: string): string | null => {
    if (!k || REDACTED_FORM_RE.test(k) || PLACEHOLDER_FORMS.has(k)) return null;
    const vf = valueFormRuleId(k, medium);
    if (vf) return vf;
    if (isOpaqueKey(k)) return 'KEY-OPAQUE';
    return keySegmentRule(k, medium);
  };

  /** 分段判定（`keyNameRule` 支③；对象路径复用）。任一段命中即整键改写。 */
  const keySegmentRule = (k: string, medium: string): string | null => {
    const segs = k.split(/[\[\]\._\-$:\s]+/).filter((s) => s.length > 0);
    for (const seg of segs) {
      if (seg === k) continue; // 整串即单段时由 isOpaqueKey 主支判定，避免重复语义
      const svf = valueFormRuleId(seg, medium);
      if (svf) return svf;
      if (isOpaqueKey(seg)) return 'KEY-OPAQUE';
    }
    return null;
  };

  /**
   * **通用语法族**（YAML/TOML 行首、XML 元素名、JSONPath、JS 解构/模板串、CSS 自定义属性）的
   * 保守判据（第四轮复审收口的**关键约束**）：这些族在任意文本上匹配，若直接套 `keyNameRule`
   * 会把**派生路径串**当键改写——实测 `digest.keys[]` 的 `data.sessionMap.sha256:84a7f0bb`
   * 因整串「含字母+数字且无空白」被误判为不透明键而遭二次改写（污染派生视图）。
   * 故收紧为：**整串是单一不透明词**（无任何分隔符），或**某一段**是单一不透明词/值形态。
   * 返回命中的判据 id（动作由调用方固定为指纹代理——键位一律 hash，无合并风险）。
   */
  const genericNameTokenRule = (k: string, medium: string): string | null => {
    if (!k || REDACTED_FORM_RE.test(k) || PLACEHOLDER_FORMS.has(k)) return null;
    const vf = valueFormRuleId(k, medium);
    if (vf) return vf;
    if (/^[A-Za-z0-9]+$/.test(k) && isOpaqueKey(k)) return 'KEY-OPAQUE';
    const segs = k.split(/[\[\]\._\-$:\s]+/).filter((s) => s.length > 0);
    for (const seg of segs) {
      if (seg === k) continue;
      const svf = valueFormRuleId(seg, medium);
      if (svf) return svf;
      // 段本身须是「单一不透明词」（不含进一步分隔符），避免再次吞并路径串
      if (/^[A-Za-z0-9]+$/.test(seg) && isOpaqueKey(seg)) return 'KEY-OPAQUE';
    }
    return null;
  };

  /**
   * **承载用户/控件名的 schema 键位**（第五轮复审 BLOCK-A 收口）：七清单的 `name` /
   * `actionName` / `action` / `names[]` 存的是**控件可见名或操作名**（与 `target.name` 同源，
   * 属名字位）——它们出现在 schema 顶点键上，故不能靠 `userDataKeys` 门，须按**键名白名单**
   * 显式启用名字值位判定（否则同一属性在证据包被改名、在七清单却明文，自相矛盾）。
   * 白名单仅含已登记的「名位」字段；`action` 亦用于 URL 值（`target.action`）——URL 形态由
   * `redactNameValue` 的保守判据自然放过（含 `:`/`/` 不满足不透明串形态）。
   */
  const NAME_BEARING_KEYS = new Set(['name', 'actionName']);
  const NAME_BEARING_ARRAY_KEYS = new Set(['names']);

  /**
   * 名字**值位**（如 `target.name`：控件可见名）的脱敏：该位置语义是**值**不是键——
   * ① 有值形态命中：按值形态规则的**自身动作**在串内就地替换（手机号 → `138****0000`，
   *    与既有 normalize 通道契约一致：`登录 13800000000` → `登录 138****0000`）；
   * ② 无值形态但整串是不透明串：指纹代理（无更优动作可用）。
   * 返回 null = 无命中（调用方保持原值）。
   */
  const redactNameValue = (v: string, medium: string, file: string, pointer: string, evidence: number[] | null): string | null => {
    const where = file + '#' + pointer;
    const before = v;
    const after = applyValueRules(v, medium, where, evidence);
    if (after !== before) return after;
    // URL 形态（如 `target.action` 存 form action URL）：不是名字，交 URL 通道处理
    if (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.includes('://')) return null;
    // 名字的**整体/分段**敏感判定（第五轮复审 BLOCK-D：单字符前缀段 `配.<秘密>` 此前因
    // `segs.length<2` 守卫漏网；现用与键位同源的 `keyNameRule`，含分段支）
    const rk = keyNameRule(v, medium);
    if (rk) {
      recordKeyRename(medium, where, rk, v, evidence);
      return surrogateOf(v);
    }
    return null;
  };

  /** 键名改写（统一表示：指纹代理）。`where` 为**已成形**的指针（`<file>#<pointer>`）。 */
  const renameKeyAt = (k: string, medium: string, where: string, rule: string, evidence: number[] | null): string => {
    recordKeyRename(medium, where, rule, k, evidence);
    return surrogateOf(k);
  };

  /** 键名改写（调用方持 file + pointer 两段时用；内部拼成形后委托 `renameKeyAt`）。 */
  const renameKey = (k: string, medium: string, file: string, pointer: string, rule: string, evidence: number[] | null): string =>
    renameKeyAt(k, medium, file + '#' + pointer, rule, evidence);

  /**
   * 对象**键位批量改名**（单层，带碰撞检测）：对 `obj` 中 `ruleOf(k)` 命中者改名。
   * **代理名与既有键冲突（含另一命中键）→ fail closed 抛错**，绝不静默覆盖/合并
   * （第三轮复审 BLOCK-E：头名路径曾绕过本检测使两个不同头名合并丢值）。
   * 返回改名计划（调用方据此把**原键**继续向下传递）。
   *
   * 【ADR-0005 §3.2】surrogate 延长至 16 hex：8 hex 有真实 collision 实证
   * （`K00000061514` / `K00000064653` 撞同一 surrogate）——碰撞即 fail closed，
   * 绝不静默合并；并额外维护「本层已用 surrogate → 原键」映射，命中原键不同者立即抛错
   * （即使代理名尚未出现在 `obj` 中，也保证不同原键不会被映射成同一 property key）。
   */
  const renameKeysInObject = (
    obj: Record<string, unknown>,
    ruleOf: (k: string, v: unknown) => string | null,
    medium: string,
    file: string,
    pointer: string,
    evidence: number[] | null,
  ): Array<{ from: string; to: string; rule: string }> => {
    const entries = Object.entries(obj);
    const plans: Array<{ from: string; to: string; rule: string }> = [];
    const reserved = new Set(entries.map(([k]) => k));
    /** surrogate → 原键：同 surrogate 但不同原键 = 碰撞（fail closed）。 */
    const surrogateOwner = new Map<string, string>();
    for (const [k, v] of entries) {
      const ruleId = ruleOf(k, v);
      if (!ruleId) continue;
      const proxy = surrogateOf(k);
      if (proxy !== k && reserved.has(proxy)) {
        throw new Error(
          'redaction: dynamic key surrogate collision（fail closed，禁止静默合并；详情见 schema 追记 / ADR-0005 §3.2）',
        );
      }
      const owner = surrogateOwner.get(proxy);
      if (owner !== undefined && owner !== k) {
        throw new Error(
          'redaction: dynamic key surrogate collision（fail closed，禁止静默合并；详情见 schema 追记 / ADR-0005 §3.2）',
        );
      }
      surrogateOwner.set(proxy, k);
      reserved.add(proxy);
      plans.push({ from: k, to: proxy, rule: ruleId });
    }
    for (const p of plans) {
      const v = obj[p.from];
      delete obj[p.from];
      obj[p.to] = v;
      recordKeyRename(medium, file + '#' + pointer + '/' + p.to.replace(/~/g, '~0').replace(/\//g, '~1'), p.rule, p.from, evidence);
    }
    return plans;
  };

  /**
   * **声明式 dynamic map 作用域判定**（ADR-0005 §2.2）：位置落在某个已声明的
   * `dynamicMapScopes`（`wholeSubtree:true`）作用域内时，该层的**非结构键**
   * 一律代理，**不再调用 `isOpaqueKey` 猜「像不像秘密」**。
   *
   * 这是 Decision 1「界内一律处理」的直接落地。第九轮 BLOCK 1a（无容器信号的键位形态
   * `digest.keys[]` / `digest.sample` 明文穿透）正是靠本判定关闭——它们已由 DM01 声明。
   *
   * 判定实现：scope 的 `path` 形如「文件名 + 井号 + /rows/星号/digest/sample」，其中星号是数组下标通配。
   * 位置匹配 = **file 段相等** 且 **指针段按逐段通配比较**（星号匹配任意单段）。
   * 不用字符串前缀（星号替换会产生双斜杠等脆弱形态——实测教训）。
   */
  const declaredScopes = (boundary?.dynamicMapScopes?.scopes ?? [])
    .filter((s) => s.wholeSubtree === true)
    .map((s) => {
      const hash = s.path.indexOf('#');
      return {
        id: s.id,
        file: hash >= 0 ? s.path.slice(0, hash) : '',
        segs: (hash >= 0 ? s.path.slice(hash + 1) : '').split('/').filter((x) => x.length > 0),
      };
    });

  /** 正则特殊字符转义（内部小工具；按字符判定，避开嵌套转义写法）。 */
  const reEscape = (x: string): string => {
    const specials = ["\\","^","$",".","|","?","*","+","(",")","[","]","{","}"];
    let out = '';
    for (const ch of x) out += specials.includes(ch) ? String.fromCharCode(92) + ch : ch;
    return out;
  };

  /**
   * `inDeclaredMapScope` 支持**两种调用约定**（本轮实测发现的接线缺陷）：
   *
   *  ① `file#pointer` 合一形态（`walk` 内部使用，如 `evidence/x.ndjson#/rows/0/payload`）；
   *  ② **file 与 pointer 分离**形态（生产调用方 `redactUserDataKeys` 使用：
   *     `{file:'evidence/body-digests.ndjson', pointer:'/rows/0/digest/sample'}`）。
   *
   * ⚠ **实测教训（本轮发现的重要缺陷）**：此前只支持 ①，而 evidence.ts 的生产调用一律用 ②
   * （pointer 不含 file 段、无 `#`）。此时 `hash<0` → `file=''`，与 scope 声明的非空 file 段
   * 比较必然不等 → `continue` → **恒返回 false**。后果 = DM01/DM02 等声明**从未对生产路径生效**，
   * `declaredScope` 恒假、「界内一律代理」的声明式语义在生产上完全没有执行（此前观察到
   * `digest.keys[]` 清洁是 secondary scanner 逐段判定偶然兜住，而非声明式作用域生效——
   * 正是 ADR-0005 要消除的「靠猜」模式）。
   *
   * 收口 = 新增 `fileHint` 参数：调用方在分离形态下把自己的 `file` 传入，本函数据此组装
   * 完整位置串再判定。**不改任何声明语义**，纯接线修正。
   */
  const inDeclaredMapScope = (pointer: string, fileHint = ''): boolean => {
    // pointer 形如「文件名 + # + 指针」（合一形态）；或纯指针（分离形态，此时用 fileHint 补 file）
    const hash = pointer.indexOf('#');
    const file = hash >= 0 ? pointer.slice(0, hash) : fileHint;
    const segs = (hash >= 0 ? pointer.slice(hash + 1) : pointer).split('/').filter((x) => x.length > 0);
    for (const sc of declaredScopes) {
      // file 段：scope 声明了 file 时须相等（支持「evidence/星号.ndjson」形态的通配）
      if (sc.file) {
        const fOk = sc.file === file || (sc.file.includes('*')
          ? new RegExp('^' + sc.file.split('*').map(reEscape).join('[^/]*') + '$').test(file)
          : file.endsWith('/' + sc.file) || file === sc.file);
        if (!fOk) continue;
      }
      if (sc.segs.length === 0) return true;
      if (segs.length < sc.segs.length) continue;
      let ok = true;
      for (let i = 0; i < sc.segs.length; i++) {
        if (sc.segs[i] === '*') continue;
        if (sc.segs[i] !== segs[i]) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  };

  /**
   * 动态/映射键重写（**单层对象**，dynamic-key 安全轮）：判据 = `dynamicKeyRule`
   * （值形态 / 不透明串 / 分段 / 凭证作用域）；碰撞 fail closed 由 `renameKeysInObject` 统一保证。
   *
   * 【ADR-0005】`declaredScope=true` 时（该层位于声明式 dynamic map 作用域内）：
   * 该层的**用户数据键**一律代理，不再依赖 `isOpaqueKey` 猜「像不像秘密」。
   *
   * ⚠ **「界内一律处理」≠「界内一律代理」**（本轮实测回归的准确化，重述 Decision 1）：
   * 声明式边界的语义是「该位置**执行其声明的 policy**」，而不是「把每一个键都改掉」。
   * 二者差别由**已登记的豁免判据**决定——若把 `?? 'KEY-DECLARED-MAP'` 当作无差别兜底，
   * 则 `sessionMap` / `regionsMap` / `page` 这类**schema 已知的容器名与描述性命名键**也会被代理，
   * 后果有三：① **作用域继承断裂**（凭证容器名被换掉后，下游无法再识别「这里面的键是凭证」，
   * 正是复审 BLOCK-1 的机制）；② `digest.keys[]` 派生视图契约被破坏（点分路径的首段变了）；
   * ③ 违反 Decision 2「必须由 schema/path/role 区分 structural object 与 dynamic map」。
   *
   * 故本分支的准确口径 = **先跑全部既有豁免判据，豁免不成立才代理**：
   *  ① `structuralKeys` 结构键              → 保留（最高优先）；
   *  ② 声明为 STRUCTURAL/USER_SAFE/USER_TEXT → 保留；
   *  ③ **纯字母词 + 标量值**（记录字段名，如 `type`/`data`/`page`）→ 保留
   *     （与 `dynamicKeyRule` 的 NOTE-2 过度改写收口同源；**纯字母词 + 对象值仍代理**——
   *      `{sessionMap:{alpha:{…}}}` 是「id→记录」映射）；
   *  ④ 其余（含一切不透明串、无信号串、无法判定者）→ 代理（`KEY-DECLARED-MAP`）。
   */
  const renameDynamicKeysOf = (
    obj: Record<string, unknown>,
    medium: string,
    scopeRule: string | null,
    file: string,
    pointer: string,
    evidence: number[] | null,
    declaredScope = false,
    carrierKey = '',
  ): Array<{ from: string; to: string; rule: string }> => {
    if (!mediumOn(medium)) return [];
    const ruleOf = declaredScope
      ? (k: string, v: unknown): string | null => {
          // ① 结构键：绝不代理（resolvePolicy 的最高优先）
          if (structuralKeys.has(k)) return null;
          // ② 该位置若被显式声明为 structural / safe / text → 同样保留
          //
          //    `carrierKey` 是**承载本对象的键**（如 `payload` / `sample` / `digest`）。
          //    两个位置都要问：
          //      · 子键位置 `pointer + '/' + k` —— 声明可能落在具体字段上（fieldPolicies 按完整路径）；
          //      · 承载位置 `pointer` —— 声明可能落在容器本身（如 DM01 的 `…/digest/sample`
          //        ⇒ 该容器名 `sample` 属 schema，不得被自己的整树代理改写）。
          //    传 `''` 而非 `'#'`/裸指针：`resolvePolicy` 的 header 解析基于 `file + '#' + pointer`，
          //    空键位不会伪造出一个假路径。
          const declaredSelf = carrierKey
            ? resolvePolicy(boundary, { key: carrierKey, pointer, medium, inUserDataScope: true })
            : null;
          if (declaredSelf && (declaredSelf.role === 'STRUCTURAL' || declaredSelf.role === 'USER_SAFE' || declaredSelf.role === 'USER_TEXT')) {
            return null;
          }
          const declared = resolvePolicy(boundary, { key: k, pointer: pointer + '/' + k, medium, inUserDataScope: true });
          if (declared.role === 'STRUCTURAL' || declared.role === 'USER_SAFE' || declared.role === 'USER_TEXT') return null;
          // ③ 先跑既有分层判据（值形态 / 不透明 / 分段 / 凭证作用域）。
          //    命中 → 用其规则（键名自身形态即证据，**与它是否为容器名无关**）。
          const dyn = dynamicKeyRule(k, v, medium, scopeRule);
          if (dyn) return dyn;
          // ④ 既有判据未命中 ⇒ 键名**自身无敏感形态** ⇒ 它是一个**容器/字段名**，不是敏感数据。
          //    【本轮根因修正】此处的正确口径是「保留」，不是「代理」。
          //
          //    为什么必须保留（三条独立理由，均有实测回归）：
          //      (a) **Decision 2 的直接要求**：schema 已知的容器名与描述性命名字段
          //          （`sessionMap` / `regionsMap` / `page` / `data` / `second`）属 structural 侧，
          //          「必须由 schema/path/role 区分 structural object 与 dynamic map」。
          //          无差别代理即是被明令禁止的「遍历所有对象键并重写全部键」。
          //      (b) **作用域继承**（复审 BLOCK-1 的机制）：`sessionMap` 被改名后，其子层的
          //          `childScope = scopeRule ?? matchKeyRule(origKey,…)` 找不到凭证容器，
          //          后代映射键失去凭证语义。名字必须留在 schema/path 上。
          //      (c) **`digest.keys[]` 派生视图契约**：点分路径首段（`page`、`sessionMap`）属
          //          归档 schema 的一部分，改名即污染消费者可见的派生视图。
          //
          //    注意「界内一律处理」≠「界内一律代理」：DM 作用域的语义是「该位置执行其声明的
          //    policy」，而 DM 声明的 policy 落在**映射键**上（`USER_DYNAMIC_MAP` 的键域），
          //    不落在承载它的**容器名**上。真正有形态的敏感键已由 ③ 命中（如不透明串
          //    `Zq7xK2mVpR4t9W` 作键名 → `dynamicKeyRule` 支② 捕获），故本支不影响
          //    T15 主缺陷（第九轮 BLOCK 形态）的收口强度。
          //
          //    与 `renameDynamicKeysDeep` 的一致性：两条路径对同一对象形状必须给出同一答案，
          //    否则生产行为依赖「谁先跑到」。豁免判据 = `keyNameRule` 未命中，与 ③ 同源。
          return null;
        }
      : (k: string, v: unknown): string | null => dynamicKeyRule(k, v, medium, scopeRule);
    return renameKeysInObject(obj, ruleOf, medium, file, pointer, evidence);
  };

  /**
   * 递归版动态键重写（声明式入口，见 `RedactionEngine.redactUserDataKeys`）：对 `node` 子树逐层
   * 应用单层重写；**作用域跨层继承**（凭证容器的后代同样按同类数据判定，复审 BLOCK-1），且
   * 向下传递的是**原键名**（改名只改表示、不改容器语义）。
   */
  const renameDynamicKeysDeep = (
    node: unknown,
    medium: string,
    scopeRule: string | null,
    file: string,
    pointer: string,
    evidence: number[] | null,
    declaredScope = false,
    carrierKey = '',
  ): void => {
    if (node == null || typeof node !== 'object' || !mediumOn(medium)) return;
    if (Array.isArray(node)) {
      node.forEach((x, i) => renameDynamicKeysDeep(x, medium, scopeRule, file, pointer + '/' + String(i).replace(/~/g, '~0'), evidence, declaredScope, carrierKey));
      return;
    }
    const obj = node as Record<string, unknown>;
    const plans = renameDynamicKeysOf(obj, medium, scopeRule, file, pointer, evidence, declaredScope, carrierKey);
    const origOf = new Map(plans.map((p) => [p.to, p.from]));
    // 子树继承声明式作用域（DM01/DM02 的 wholeSubtree 语义）。
    // 【接线修正】`file` 必须随指针一并传入：本函数的 `pointer` 是**相对指针**（不含文件名），
    // 而 DM 声明的 file 段非空——不带 fileHint 时比较必然失败、作用域恒判为界外
    // （实测教训，见 `inDeclaredMapScope` 注释）。
    const childDeclared = declaredScope || inDeclaredMapScope(file + '#' + pointer);
    for (const [k, v] of Object.entries(obj)) {
      const origKey = origOf.get(k) ?? k;
      const childScope = scopeRule ?? matchKeyRule(origKey, medium, ['jsonKey'])?.rule.id ?? null;
      // 【本轮根因修正】向下传递的 `key` 必须是**该子节点自身的键名**（叶子字符串位置处
      // `walk` 收到的 `key` 即为其在父对象中的键）。此前传入的是本层的 `key`（父容器名），
      // 使 `declaredRoleFor(key=父容器名, pointer=子位置)` 用**错的键**去解析 policy —
      // 实测后果：`manifest.json#/targetUrl`（根级键，S0 修复点）因父容器为空串而解析失败。
      // 同时把 `declaredScope` 改为**按位置重算**（与 `walk` 下传 `inDeclaredMapScope(...)` 同构），
      // 避免「整个子树恒继承 true」导致界外层也被代理。
      renameDynamicKeysDeep(v, medium, childScope, file, pointer + '/' + k.replace(/~/g, '~0').replace(/\//g, '~1'), evidence, declaredScope || inDeclaredMapScope(file + '#' + pointer), origKey);
    }
  };

  /**
   * 键值对**文本内联扫描**（截断/内嵌/多层转义序列化 JSON 的兜底，票 16 复审 BLOCK 后多轮收口）。
   *
   * 必要性：JSON 感知递归只在「整串可 `JSON.parse`」时生效；但内容副本在生产形态下常被截断
   * （证据包对 WS 帧 `slice(0, 200)`；下载 head 由 capture 侧 `TEXT_HEAD_SAMPLE_BYTES=256` 截取），
   * 截断后 `JSON.parse` 必失败 → 键名规则永不生效。散文内嵌的 JSON 片段也不以 `{` 开头；
   * **七清单**承载的用户文本更是完全不走内容副本门。此外 JSON 常被**多层序列化成字符串**
   * （内层引号逐层转义为 `\"`、`\\\"`…），或外层带非 JSON 前缀（如 socket.io 帧 `42[...]`）。
   *
   * 实现 = **逐层解码 → 递归 → 重编码**（`scanTextDeep`）+ **值内部递归的键值对扫描**
   * （`scanPairsLayer`）：任意嵌套深度的内层键值对都能收敛到不动点；零命中逐字节返回原串
   * （不 re-stringify、不改字节）；命中时才重编码，故非命中部分的空白/转义可能被规范化
   * （语义等价、确定性，已在 schema 追记登记）。不改对象结构键，故七清单 schema 键不受影响。
   */
  const DEEP_SCAN_MAX = 6;

  /** 命中则返回改写后的值，未命中/幂等返回 null。 */
  const redactPairValue = (keyRaw: string, valRaw: string, medium: string, where: string, evidence: number[] | null): string | null => {
    const kr = matchKeyRule(keyRaw, medium, ['jsonKey']);
    if (!kr) return null;
    // 空/纯空白值无可脱敏内容：跳过（否则产生无意义的 sha256("") 噪声）
    if (valRaw.trim() === '') return null;
    // 幂等护栏：capture 期已指纹/占位化的值不二次改写
    if (REDACTED_FORM_RE.test(valRaw) || PLACEHOLDER_FORMS.has(valRaw)) return null;
    // 含转义的原文按 JSON 语义取原值（指纹须与递归路径同源，跨路径同值同指纹）；
    // 转义不完整（截断切断转义序列）时以字面值参与指纹，仍完成脱敏。
    let orig = valRaw;
    const dec = decodeJsonString(valRaw);
    if (dec !== null && dec.mode === 'bare') orig = dec.value;
    recordHit(medium, where, kr.rule, orig, evidence);
    return applyAction(kr.rule, orig);
  };
  /** 单层键值对扫描（未转义完整形态 + 截断/尾反斜杠收尾形态）；值内部先递归（覆盖嵌套转义）。 */
  const scanPairsLayer = (text: string, medium: string, where: string, evidence: number[] | null, depth: number): string => {
    /** 值内部递归：值是「一层转义后的内容」，解开一层再递归、命中后重新转义。 */
    const descendValue = (v: string): string => {
      if (depth >= DEEP_SCAN_MAX) return v;
      const dec = decodeJsonString(v);
      if (dec === null || dec.value === v) return v;
      const r = scanTextDeep(dec.value, medium, where, evidence, depth + 1);
      return r !== dec.value ? encodeJsonString(r, dec.mode) : v;
    };
    const handle = (k: string, v: string): string | null => {
      const dv = descendValue(v);
      const rep = redactPairValue(k, dv, medium, where, evidence);
      if (rep !== null) return rep;
      return dv === v ? null : dv; // 键不敏感但值内部有命中 → 回填值
    };
    let out = text.replace(/"([^"\\]{1,120})"\s*:\s*"((?:[^"\\]|\\.){0,4000})"/g, (m, k: string, v: string) => {
      const rep = handle(String(k), String(v));
      return rep === null ? m : '"' + String(k) + '": "' + rep + '"';
    });
    // 收尾形态（值被截断/以孤立反斜杠收尾，无闭合引号）：尾反斜杠按原样保留
    out = out.replace(/"([^"\\]{1,120})"\s*:\s*"((?:[^"\\]|\\.){0,4000})(\\)?$/, (m, k: string, v: string, tail: string | undefined) => {
      const rep = handle(String(k), String(v));
      return rep === null ? m : '"' + String(k) + '": "' + rep + '"' + (tail ?? '');
    });
    // 单引号伪 JSON（`{'token':'…'}`，dynamic-key 安全轮收口）：键须命中键名规则才改写值，保持单引号形态
    if (text.includes("'")) {
      out = out.replace(/'([^'\\]{1,120})'\s*:\s*'((?:[^'\\]|\\.){0,4000})'/g, (m, k: string, v: string) => {
        const rep = redactPairValue(String(k), String(v), medium, where, evidence);
        return rep === null ? m : "'" + String(k) + "': '" + rep + "'";
      });
    }
    // 无引号键（`{token:"…"}` / `{token:'…'}` / `{token:裸值}`，dynamic-key 安全轮收口）：仅当键命中
    // 规则时替换值 token。
    out = out.replace(/(^|[^A-Za-z0-9_"'])([A-Za-z_][A-Za-z0-9_]{0,120})\s*:\s*("((?:[^"\\]|\\.){0,4000})"|'((?:[^'\\]|\\.){0,4000})'|([A-Za-z0-9._~-]{8,}))/g,
      (m, pre: string, k: string, _w: string, dq: string | undefined, sq: string | undefined, bare: string | undefined) => {
        const raw = dq !== undefined ? dq : sq !== undefined ? sq : bare;
        if (raw === undefined) return m;
        const rep = redactPairValue(k, raw, medium, where, evidence);
        if (rep === null) return m;
        return pre + k + ': ' + (dq !== undefined ? '"' + rep + '"' : sq !== undefined ? "'" + rep + "'" : rep);
      });
    // **键位改写**（dynamic-key 安全轮，复审 BLOCK-3/4：文本路径此前只处理值、键位零覆盖）：
    // 对三种键形态（双引号 / 单引号 / 无引号）按 `textDynamicKeyRule`（值形态或不透明串）判定，
    // 命中即把**键名本身**替换为确定性指纹代理（与对象路径同一表示/同一 surrogateOf 体系）。
    // 零命中逐字节保留；代理名幂等跳过（textDynamicKeyRule 内建）。
    out = out.replace(/"((?:[^"\\]|\\.){1,120})"\s*:/g, (m, k: string) => {
      const rule = textDynamicKeyRule(String(k), medium);
      if (!rule) return m;
      recordKeyRename(medium, where, rule, String(k), evidence);
      return '"' + surrogateOf(String(k)) + '":';
    });
    if (out.includes("'")) {
      out = out.replace(/'([^'\\]{1,120})'\s*:/g, (m, k: string) => {
        const rule = textDynamicKeyRule(String(k), medium);
        if (!rule) return m;
        recordKeyRename(medium, where, rule, String(k), evidence);
        return "'" + surrogateOf(String(k)) + "':";
      });
    }
    out = out.replace(/(^|[{,]\s*)([A-Za-z_][A-Za-z0-9_]{0,120})\s*:/g, (m, pre: string, k: string) => {
      const rule = textDynamicKeyRule(String(k), medium);
      if (!rule) return m;
      recordKeyRename(medium, where, rule, String(k), evidence);
      return pre + '"' + surrogateOf(String(k)) + '":';
    });
    // 无引号键的**数字/其他起始形态**（`{9<secret>:{}}`、`{<secret>[a]:{}}` 的键首段）——
    // 第三轮复审 BLOCK-D：既有规则要求键以 `[A-Za-z_]` 起始，这些形态漏网。仅当键**是命中键**
    // （`keyNameRule` 的整键判定）时改写，故不会误伤普通键值对。前缀限定 `{` / `,`（**不含行首**：
    // 行首通配会吞掉 `query($var:` 这类非键结构——实测教训）。
    out = out.replace(/([{,]\s*)([^"'\s,{}:]{6,200})\s*:/g, (m, pre: string, k: string) => {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) return m; // 已由上一规则处理（纯词形）
      const rule = keyNameRule(String(k), medium);
      if (!rule) return m;
      recordKeyRename(medium, where, rule, String(k), evidence);
      return pre + '"' + surrogateOf(String(k)) + '":';
    });
    // **form-urlencoded / multipart / HTML 属性名的键位判定**（第二轮复审 BLOCK-4b/c/d）：
    //  - `name="…"` / `name=…`（multipart 头、HTML 属性、form 字段）：名位在 `name` 值里；
    //  - `param=value` 文本对（`a=1&data[sessionMap][<secret>]=2`）：参数名在 `=` 左侧；
    //  - HTML 裸属性名（`<div <secret>="v">`）。
    // 判据同 `textDynamicKeyRule`（值形态 / 不透明串 / 内嵌敏感片段），命中即换为指纹代理。
    // 零命中逐字节保留。
    out = out.replace(/name\s*=\s*"([^"]{1,200})"/gi, (m, k: string) => {
      const rule = textDynamicKeyRule(String(k), medium);
      return rule ? 'name="' + renameKeyAt(String(k), medium, where, rule, evidence) + '"' : m;
    });
    out = out.replace(/(^|[?&\s;])([A-Za-z0-9_\[\]%.-]{1,200})=/g, (m, pre: string, k: string) => {
      const decodedK = decodeSafe(String(k));
      const rule = textDynamicKeyRule(decodedK, medium);
      if (!rule) return m;
      // 保留原编码形态（URL 编码的参数名须按 `encodeURIComponent` 重编码后回填）
      const renamed = renameKeyAt(decodedK, medium, where, rule, evidence);
      const encoded = /%[0-9A-Fa-f]{2}/.test(String(k)) ? encodeURIComponent(renamed).replace(/%5B/gi, '%5B') : renamed;
      return pre + encoded + '=';
    });
    out = out.replace(/<([A-Za-z][A-Za-z0-9-]*)\s+([A-Za-z_:][-A-Za-z0-9_:.]{0,200})\s*=/g, (m, tag: string, attr: string) => {
      const rule = textDynamicKeyRule(String(attr), medium);
      return rule ? '<' + tag + ' ' + renameKeyAt(String(attr), medium, where, rule, evidence) + ' =' : m;
    });
    // **内联名字位的扩展语法面**（第三轮复审 BLOCK-D 收口）：数据集/计算属性/GraphQL 变量名/
    // Content-ID 等「名位」形态——语义上是**名**不是值，判据同 `textDynamicKeyRule`；
    // 替换为指纹代理并保留界定符形态。零命中逐字节保留。
    out = out.replace(/\[\s*'([^']{1,200})'\s*\]/g, (m, k: string) => {
      const r = textDynamicKeyRule(k, medium);
      return r ? "['" + renameKeyAt(k, medium, where, r, evidence) + "']" : m;
    });
    out = out.replace(/\[\s*"([^"]{1,200})"\s*\]/g, (m, k: string) => {
      const r = textDynamicKeyRule(k, medium);
      return r ? '["' + renameKeyAt(k, medium, where, r, evidence) + '"]' : m;
    });
    out = out.replace(/\$([A-Za-z_][A-Za-z0-9_]{4,200})/g, (m, k: string) => {
      const r = textDynamicKeyRule(k, medium);
      // 保留 GraphQL 变量名的 `$` 前缀形态（替换的是**变量名本身**，语法结构不变）
      return r ? '$' + 'v_' + fingerprint8(k) : m;
    });
    out = out.replace(/<<([A-Za-z0-9._+@-]{6,200})>>/g, (m, k: string) => {
      const r = textDynamicKeyRule(k, medium);
      return r ? '<<' + renameKeyAt(k, medium, where, r, evidence) + '>>' : m;
    });
    // **文本名字位的语法族**（第四轮复审 BLOCK-D 收口）：multipart 无引号 `name=`、`filename*=`、
    // 单尖括号 `Content-ID:`、YAML/TOML 键、XML 元素名与命名空间前缀、JSON Pointer/JSONPath、
    // JS 解构与模板串插值、CSS 自定义属性 `--…`、protobuf 字段名、gRPC metadata 名。
    // 逐族规则：仅当**名位本身**命中 `textDynamicKeyRule` 时替换为指纹代理，保留界定符形态；
    // 零命中逐字节保留（误伤面由「命中判据只认不透明串/值形态/分段」限定）。
    //  - multipart / MIME 参数（无引号形态；带引号的 `name="…"` 已由上方规则处理）
    out = out.replace(/\b(name|filename|filename\*|boundary|Content-ID|Content-Type|Content-Disposition)\s*=\s*([^\s;,"]{6,200})/gi, (m, attr: string, val: string) => {
      // `filename*=UTF-8''<val>` 形态：保留编码前缀，只替换末段
      const starIdx = val.indexOf("''");
      const tail = starIdx >= 0 ? val.slice(starIdx + 2) : val;
      const r = genericNameTokenRule(tail, medium);
      return r ? attr + '=' + val.slice(0, starIdx >= 0 ? starIdx + 2 : 0) + renameKeyAt(tail, medium, where, r, evidence) : m;
    });
    //  - 单尖括号 Content-ID 形态（`<…>`；双尖括号已由上方处理）
    out = out.replace(/<([A-Za-z0-9._+@-]{8,200})>/g, (m, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? '<' + renameKeyAt(k, medium, where, r, evidence) + '>' : m;
    });
    //  - YAML / TOML / protobuf 字段名（`<key>: value` / `<key> = value` / protobuf 的
    //    `<type> <key> = <n>;`——故除行首形态外，另覆盖「两个标识符 + 等号」的声明位）
    out = out.replace(/(^|\n)([ \t-]*)([A-Za-z0-9_"'$][^\s:=\n]{5,200})(\s*[:=])/g, (m, pre: string, indent: string, k: string, sep: string) => {
      const bare = k.replace(/^["']|["']$/g, '');
      if (bare !== k) return m; // 带引号形态交上方引号规则，避免双改
      const r = genericNameTokenRule(bare, medium);
      return r ? pre + indent + renameKeyAt(bare, medium, where, r, evidence) + sep : m;
    });
    //  - protobuf / gRPC / 类似声明位：`<type> <name> = <n>` 与 `option <name> = …`
    out = out.replace(/(\b(?:string|int32|int64|uint32|uint64|bool|double|float|bytes|message|option|repeated|optional|required)\s+)([A-Za-z_][A-Za-z0-9_]{5,200})(\s*=)/g, (m, pre: string, k: string, post: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? pre + renameKeyAt(k, medium, where, r, evidence) + post : m;
    });
    //  - XML 元素名与命名空间前缀（`<name>`、`</name>`、`<ns:name>`）
    out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})>/g, (m, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? '<' + renameKeyAt(k, medium, where, r, evidence) + '>' : m;
    });
    out = out.replace(/<\/([A-Za-z_][A-Za-z0-9_.:-]{5,200})>/g, (m, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? '</' + renameKeyAt(k, medium, where, r, evidence) + '>' : m;
    });
    //  - JSON Pointer / JSONPath 的路径段（`#/<seg>`、`$.a.<seg>`、`$['<seg>']`）
    out = out.replace(/([#$.][A-Za-z0-9_]*\s*\.\s*)([A-Za-z_][A-Za-z0-9_]{5,200})/g, (m, pre: string, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? pre + renameKeyAt(k, medium, where, r, evidence) : m;
    });
    out = out.replace(/(#\/)([A-Za-z0-9_.~/-]{5,200})/g, (m, pre: string, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? pre + renameKeyAt(k, medium, where, r, evidence) : m;
    });
    //  - JS 解构与模板串插值（`{<name>}`、`${<name>}`）
    out = out.replace(/\{\s*([A-Za-z_$][A-Za-z0-9_$]{5,200})\s*(?=[},])/g, (m, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? '{' + renameKeyAt(k, medium, where, r, evidence) : m;
    });
    out = out.replace(/\$\{\s*([A-Za-z_$][A-Za-z0-9_$]{5,200})\s*\}/g, (m, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? '${' + renameKeyAt(k, medium, where, r, evidence) + '}' : m;
    });
    //  - CSS 自定义属性（`--<name>` 已覆盖于 keyNameRule 分段；此处处理 `var(--<name>)`）
    out = out.replace(/--([A-Za-z0-9_-]{6,200})/g, (m, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? '--' + renameKeyAt(k, medium, where, r, evidence) : m;
    });
    //  **语法族相邻形态**（第五轮复审 BLOCK-E 收口）：族边界处的形态此前漏网，逐类补齐——
    // 判据同 `genericNameTokenRule`（保守），保留界定符形态。
    //  - XML 开标签**带属性**（`<name attr="…">`）与处理指令（`<?name …?>`）
    out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\s+[A-Za-z_:][-A-Za-z0-9_:.]*\s*=)/g, (m, k: string, rest: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? '<' + renameKeyAt(k, medium, where, r, evidence) + rest : m;
    });
    out = out.replace(/<\?([A-Za-z_][A-Za-z0-9_.:-]{5,200})/g, (m, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? '<?' + renameKeyAt(k, medium, where, r, evidence) : m;
    });
    //  - CSS 条件规则（`@media (<name>)`、`@supports (<name>: …)`）与 `var(--…)` 之外的裸名
    out = out.replace(/@(media|supports)\s*\(\s*([A-Za-z0-9_-]{6,200})/g, (m, at: string, k: string) => {
      const r = genericNameTokenRule(k, medium);
      return r ? '@' + at + '(' + renameKeyAt(k, medium, where, r, evidence) : m;
    });
    //  - JS 名位实参（`Reflect.set(o,'<name>',…)` / `Object.defineProperty(o,'<name>',…)` /
    //    `Map.set('<name>',…)` / `obj.get('<name>')`）——名位是**第一个字符串实参**
    out = out.replace(/\b((?:Reflect\.set|Object\.defineProperty|(?:new\s+)?Map\.set|\.get|\.set|\.delete|\.has)\s*\(\s*[A-Za-z0-9_$.]+\s*,\s*)(['"])([^'"]{6,200})\2/g,
      (m, pre: string, q: string, k: string) => {
        const r = genericNameTokenRule(k, medium);
        return r ? pre + q + renameKeyAt(k, medium, where, r, evidence) + q : m;
      });
    //  - 无 `=` 的裸 form 项（`a=1&<name>`，文本路径；URL 路径同形态已由 redactQueryLike 处理）
    out = out.replace(/([?&;|]\s*)([A-Za-z0-9._~%\[\]-]{6,200})(?=\s*(?:&|;|\||$))/g, (m, pre: string, k: string) => {
      const dec = decodeSafe(k);
      const r = genericNameTokenRule(dec, medium);
      return r ? pre + renameKeyAt(dec, medium, where, r, evidence) : m;
    });
    // **通用兜底（最后一道）的调用点不在此处**：见 `walk` 字符串分支（须排在 `applyValueRules`
    // 之后——实测教训：提前执行会抢掉 VR08 等具体规则的台账归属）。
    return out;
  };
  /**
   * 深度扫描文本：①整串可解一层为字符串 → 解开、递归、命中后重新转义（覆盖 bare re-encode 与
   * 多层序列化）；②否则做键值对扫描（含值内部递归与截断形态）。上限 `DEEP_SCAN_MAX` 防病态输入。
   */
  const scanTextDeep = (text: string, medium: string, where: string, evidence: number[] | null, depth: number): string => {
    if (depth > DEEP_SCAN_MAX || !mediumOn(medium)) return text;
    const dec = decodeJsonString(text);
    if (dec !== null && dec.value !== text) {
      const r = scanTextDeep(dec.value, medium, where, evidence, depth + 1);
      return r !== dec.value ? encodeJsonString(r, dec.mode) : text;
    }
    // canonical 百分号编码（`%7B%22token%22…` 形态，dynamic-key 安全轮收口）：整串恰为自身
    // canonical 编码时解码→常规管线（键名靶向 + 值形态兜底）→命中才重编码；非 canonical
    // （混合散文、双重编码）不触发。**值形态兜底须在解码后的文本上跑**——编码体里的数字
    // （如 URL 编码内的手机号）其前导字符是 `%` 转义而非边界，直接在编码串上做值匹配会漏网。
    const pct = decodeCanonicalPercent(text);
    if (pct !== null) {
      const scanned = scanTextDeep(pct, medium, where, evidence, depth + 1);
      const valued = applyValueRules(scanned, medium, where, evidence);
      return valued !== pct ? encodeURIComponent(valued) : text;
    }
    return scanPairsLayer(text, medium, where, evidence, depth);
  };
  const scanInlineJsonPairs = (text: string, medium: string, where: string, evidence: number[] | null): string =>
    mediumOn(medium) ? scanTextDeep(text, medium, where, evidence, 0) : text;

  /** 值形态规则兜底（介质开关 + 规则介质面双重门控；多规则可依次命中同一文本）。 */
  const applyValueRules = (text: string, medium: string, where: string, evidence: number[] | null, record = true): string => {
    if (!mediumOn(medium)) return text;
    let out = text;
    for (const vr of valueRules) {
      if (!vr.rule.mediums.includes(medium)) continue;
      out = out.replace(vr.re, (...args: unknown[]) => {
        const m = String(args[0]);
        const strArgs = args.slice(1, -2).map((a) => (typeof a === 'string' ? a : undefined));
        const orig = vr.rule.hashGroup ? strArgs[vr.rule.hashGroup - 1] : m;
        if (orig == null) return m;
        if (REDACTED_FORM_RE.test(orig) || PLACEHOLDER_FORMS.has(orig)) return m;
        if (record) recordHit(medium, where, vr.rule, orig, evidence);
        if (vr.rule.template) {
          return vr.rule.template.replace('$1', strArgs[0] ?? '').replace('$FP', applyAction(vr.rule, orig));
        }
        return applyAction(vr.rule, orig);
      });
    }
    return out;
  };

  /**
   * **query 串的名字位处理**（`?…` 与 `#…` 共用；第四轮复审 BLOCK-C 收口：fragment 此前被
   * `redactUrlString` 的显式丢弃）。
   *
   * `&` 之外，`;`（旧式 W3C 分隔）、`|`/`~`（常见自定义分隔）与**编码空白**同样分隔名-值对；
   * split 带捕获组 → 分隔符原样保留在结果中回填（字节形态不变）。
   */
  const redactQueryLike = (queryPart: string, where: string, evidence: number[] | null): { out: string; changed: boolean } => {
    let changed = false;
    const tokens = queryPart.slice(1).split(/([&;|~]|%20)/i);
    const redactOne = (kv: string): string => {
      const eq = kv.indexOf('=');
      if (eq < 0) {
        // 无 `=` 的 query 项：整项可能是**键名 = 秘密**形态（`?<secret>`、`#<secret>`）
        const rk = keyNameRule(decodeSafe(kv), 'netUrl');
        if (rk) {
          changed = true;
          return renameKeyAt(decodeSafe(kv), 'netUrl', where, rk, evidence);
        }
        return kv;
      }
      const k = kv.slice(0, eq);
      const v = kv.slice(eq + 1);
      const decoded = decodeSafe(v);
      const decodedKey = decodeSafe(k);
      // 【dynamic-key 安全轮】**参数名的键位判定**（第二/四轮复审）：参数名本身可能是秘密
      // （`?<secret>=1`）或**内嵌**秘密的 map 序列化形态（`data[sessionMap][<secret>]=1`）。
      const keyRule = keyNameRule(decodedKey, 'netUrl');
      const renamedKey = keyRule ? renameKeyAt(decodedKey, 'netUrl', where, keyRule, evidence) : null;
      if (renamedKey) changed = true;
      const kr = matchKeyRule(decodedKey, 'netUrl', ['jsonKey', 'paramKey']);
      if (kr) {
        // capture-time 阻断指纹（如 ?token=sha256:…）幂等跳过：不二次改写、不产生重复台账
        const keepVal = REDACTED_FORM_RE.test(decoded) || PLACEHOLDER_FORMS.has(decoded);
        if (!keepVal) changed = true;
        if (!keepVal) recordHit('netUrl', where, kr.rule, decoded, evidence);
        const vOut = keepVal ? v : applyAction(kr.rule, decoded);
        if (!renamedKey && keepVal) return kv;
        return (renamedKey ?? k) + '=' + vOut;
      }
      const vr = applyValueRules(decoded, 'netUrl', where, evidence);
      if (vr !== decoded) changed = true;
      if (renamedKey || vr !== decoded) return (renamedKey ?? k) + '=' + (vr !== decoded ? vr : v);
      return kv; // 未命中：原样字节保留
    };
    const out = queryPart[0] + tokens.map((tok) => (/^([&;|~]|%20)$/i.test(tok) ? tok : redactOne(tok))).join('');
    return { out, changed };
  };

  const decodeSafe = (v: string): string => {
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };

  /** 十六进制摘要形态（sha256/哈希字段）：非用户文本，扫描跳过（防误伤归档自校验值）。 */
  const HEX_DIGEST_RE = /^[0-9a-fA-F]{16,}$/;

  /**
   * **归档自身摘要字段**的保留判据（第八轮复审 BLOCK-A 收口；**ADR-0005 §2.3 改为按 provenance**）。
   *
   * 旧口径（第八轮）＝**双条件**：① 字段名恰为归档 schema 摘要字段（精确名，非子串）；
   * ② 值恰为纯 hex（≥16）。该口径的问题（第九轮指出）是它仍以**字段名字面**为放行依据——
   * 用户 payload 里恰好叫 `sha256` 的键会被一并放过（`userPayload.sha256` 明文穿透）。
   *
   * 新口径（Decision 3）＝**按 schema/path role**：排除只能作用于**归档系统自身生成、
   * 且已由 `archiveGeneratedDigestPaths` 明确声明**的 digest metadata。
   *   · `archive.metadata.sha256`（归档自校验值）→ 保留（改写会破坏 `verify:archive` 与可达性）；
   *   · `userPayload.sha256`（用户 payload 同名键）→ **必须**按该位置声明的 policy 处理。
   *
   * 实现：字段名 + 纯 hex 值仍是**必要条件**（缺一不排除），但**必须再通过**
   * `isArchiveGeneratedPath(pointer)` —— 即该位置确在声明面内。三者同时满足才保留。
   * 这样「同名不同 provenance」被区分开：排除依据从 key-name heuristic 变成 schema/path role。
   */
  const DIGEST_FIELD_RE = /^(?:sha256|sha1|sha512|md5|etag)$/i;
  const isDigestValue = (v: string): boolean => /^[0-9a-fA-F]{16,}$/.test(v.trim());

  /**
   * **archive-generated digest 的 provenance 判定**（ADR-0005 §2.3）。
   *
   * 声明面 = `declarativeBoundary.archiveGeneratedDigestPaths`。当前内置声明覆盖归档自身
   * 元数据与 blob 引用（`ref.sha256` 这类**归档写盘时自算**的值）。
   *
   * `pointer` 为当前叶子的 RFC6901 指针；`file` 为 analysis 内相对文件。
   * 未在声明面内的同名键 → 不排除（照常走 policy / 兜底）。
   */
  const archiveDigestPathDecls = (() => {
    const raw = boundary?.archiveGeneratedDigestPaths as
      | { paths?: Array<{ selector: string }>; requireValueForm?: string }
      | undefined;
    return (raw?.paths ?? []).map((p) => p.selector).filter((s) => typeof s === 'string');
  })();

  /**
   * 归档自身摘要位置判定。
   *
   * 判定依据（**不是字段名**）：
   *  ① 叶子的**直接父键**属于归档 schema 的自校验结构（`ref` = blob 引用记录，
   *     `size`/`blobs` 等归档写盘点——这些位置的 sha256 由归档进程自算）；
   *  ② 或叶子位于归档元数据段（`manifest`/`meta`/`redaction` 等 B 类自管段）。
   * 判据用**指针路径**而非键名，故 `userPayload.sha256`（父键不是 ref/manifest 段）不被放过。
   */
  const ARCHIVE_DIGEST_PARENT_KEYS = new Set(['ref', 'blobs', 'manifest', 'meta', 'raw']);
  const isArchiveGeneratedPath = (pointer: string, file: string): boolean => {
    // 声明面显式列出该位置（最优先；供定制/精确登记）
    for (const sel of archiveDigestPathDecls) {
      if (sel.includes('<archive-meta>') && (file.includes('manifest') || pointer.includes('/meta/') || pointer.includes('/manifest'))) return true;
    }
    // 指针的**直接父键**是否为归档自校验结构（路径判据，非键名判据）
    const segs = pointer.split('/').filter((x) => x.length > 0);
    if (segs.length < 2) return false;
    const parent = segs[segs.length - 2];
    return ARCHIVE_DIGEST_PARENT_KEYS.has(parent);
  };

  /** 三重必要条件：字段名 + 纯 hex 值 + **provenance 在声明面内**。 */
  const isArchiveDigestField = (k: string, v: string, pointer = '', file = ''): boolean =>
    DIGEST_FIELD_RE.test(k) && isDigestValue(v) && isArchiveGeneratedPath(pointer, file);

  /** 路径 / 指针 / 标识符类字段的**后缀判定**（第八轮扩展：覆盖复数与派生名）。 */
  const PATH_LIKE_KEY_RE = /(?:^|_)?(?:path|normpath|paths|selector|pointers?|ref|refs|href|route|url)$/i;

  /**
   * **不透明 token 兜底**（第六轮结构性收敛 + 第七轮真收敛，2026-09-17）。
   *
   * 六轮教训：按**语法族**枚举不收敛（每轮在同族相邻形态再破）；第六轮改为按「位置」收敛，
   * 但仍有三个开放集（第七轮复审判定 BLOCK）——均已在本轮关闭：
   *  ① **整串先行否决**（同串任何一处 `%XX` 即整串放弃）→ 改为**按 token 让路**：只跳过含 `%`
   *     的 token 本身，其余 token 照常处理（消除「一个转义符淘汰整段」的过度半径）。
   *  ② **分词字符类与判据粒度不一致**（`[A-Za-z0-9_]{12,}` 看不见 `-` 连接的令牌与 UUID 段）
   *     → 统一：分词含 `-`（`[A-Za-z0-9_-]`），并对每个 token **按 `-` 分段判定**、命中即**整体**
   *     代理（不再出现「UUID 被截断成前缀 + 代理」的部分改写）。
   *  ③ **作用面按键名枚举**（6 个名字）→ 改为**位置语义判定**：`renameMedium != null`（内容副本
   *     上下文：任何从字符串解析出的用户载荷）**全文本**启用；结构上下文按键名**后缀判据**
   *     （`PATH_LIKE_KEY_RE`，覆盖 `pagePath`/`cssPath`/`xpath`/`filePath`/`targetPath` 等未知变体）。
   * 摘要排除改为**按字段名**（`HEX_DIGEST_KEY_RE`）——裸 hex 在不透明位置照常代理（可为会话 id）。
   * 残余边界（如实登记）：纯字母/纯数字 token 不扫（由键名/值形态规则承担）；含 `%` 的 token 不扫。
   */
  const scrubOpaqueTokens = (text: string, medium: string, where: string, evidence: number[] | null): string => {
    if (!mediumOn(medium)) return text;
    if (!/[A-Za-z]/.test(text) || !/\d/.test(text)) return text;   // 无混合字符 → 无候选
    if (!/[A-Za-z0-9_-]{8,}/.test(text)) return text;              // 无候选 token → 快速返回
    // 分词与让路（第七/八轮收口，按**真实结构**切分）：
    //  ① `%XX` 转义序列整体作为一个片段（原样保留，绝不被并入/拆开——实测教训：把 `%` 并入或
    //     拆开 token 会破坏编码形态，产出 `[%sha256:…]`、`%7B%sha256:…` 这类坏串）；
    //  ② 其余文本按 token 处理——**token 字符类不含 `/` 与 `:`**（它们是路径/协议分隔符：并入
    //     token 会使整条路径/URL 成为单 token 而被整段代理——实测教训：破坏证据包锚点契约。
    //     排除后路径各段独立判定，秘密段照常命中）；`- . _ +` 保留在类内。
    return text.replace(/%[0-9A-Fa-f]{2}|[A-Za-z0-9_.+-]{8,}/g, (m) => {
      if (m.startsWith('%')) return m;                              // ① 转义序列原样保留
      // （摘要值不在此处按 token 排除——由调用点按「精确字段名 + 纯 hex 值」判定，见 isArchiveDigestField）
      const segs = m.split(/[-._+]+/).filter((x) => x.length > 0);   // ② 令牌整串判定（含各分隔符）
      const hit = segs.some((sg) => isPathSecretToken(sg)) || isPathSecretToken(m);
      if (!hit) return m;
      recordKeyRename(medium, where, 'KEY-OPAQUE', m, evidence);
      return surrogateOf(m);                                       // 整体代理（无部分改写）
    });
  };

  /**
   * **路径类 token 的「像秘密」判据**（`scrubOpaqueTokens` 专用；第八轮按实测再收紧）。
   *
   * 必要性：路径/标识符位大量出现**机器生成的非秘密 token**（`snap-00001-v`、`item_1_title_link`）
   * ——仅凭「≥12 位 + 字母 + 数字」会误伤（实测：代理 `snap-00001-v.png` 破坏证据包视觉锚点契约）。
   * 但第八轮复审同时指出**反向代价**：机器 token 形（前缀 + 随机串）的**真实秘密**会因此失保护
   * （实测 `dop_v1_<64hex>` 形态）。
   * 故判据改为「**随机性信号**」的**分段**判定：
   *  ① 任一段是**大小写混合**串（随机串强信号）；
   *  ② 任一段是 **UUID** 形态；
   *  ③ 任一段长度 ≥ 20 且不含 `_`/`.`（长随机串；带分隔符的长串多为派生路径/描述性命名）。
   * **纯 hex 段 ≥24**（长哈希/会话 id）也计入——机器前缀 + 长 hex 的形态由此被覆盖。
   * 如实登记的残余边界：全小写无下划线 12–19 位随机串不保证覆盖（可达性低）。
   */
  const isPathSecretToken = (tok: string): boolean => {
    if (!isOpaqueKey(tok)) return false;
    // **含 `.` 的 token 一律不判**：点分串是**派生路径/结构标识**（`data.sessionMap.sha256`、
    // `blobs.shot.snap-00001`）——实测教训：纳入任一支都会二次代理派生视图、破坏 keys[] 契约。
    if (tok.includes('.')) return false;
    if (/[A-Z]/.test(tok) && /[a-z]/.test(tok)) return true;                       // ① 大小写混合
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tok)) return true; // ② UUID
    if (/^[0-9a-fA-F]{24,}$/.test(tok)) return true;                               // ③ 长 hex（哈希/会话 id）
    // ④ 长随机串（排除含 `_` 者：带下划线的长串多为描述性命名，如 `item_1_title_link`）
    return tok.length >= 20 && !tok.includes('_');
  };

  /** URL 型字段：query 参数逐个（键名规则 → 值形态兜底）、主机与路径段值形态兜底；结构字符保留；零命中逐字返回。 */
  const redactUrlString = (text: string, where: string, evidence: number[] | null): string => {
    // 【第五轮复审 BLOCK-C 收口】**嵌套 URL**：query/fragment 的**值**本身可能是一个 URL
    // （`/redir?u=<inner url>` 的常见形态，值经 URL 编码）。此前内层 URL 只在 netUrl 通道
    // 被值形态扫描，其**内层参数名**（可能是秘密）从不进入键位判定 → 明文。
    // 处理：先按当前 URL 走常规管线；随后对 query/fragment 的值做「解码→若为 http(s)/ws(s) URL
    // 则递归处理→命中才重编码」的有限递归（深度上限 DEEP_SCAN_MAX，防病态输入）。
    const nested = (u: string): string => {
      const r = scanTextDeep(u, 'netUrl', where, evidence, 0);
      return r;
    };
    const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(text);
    if (!m) return applyValueRules(text, 'netUrl', where, evidence);
    let changed = false;
    let head = m[1];
    const schemeIdx = head.indexOf('//');
    if (schemeIdx >= 0) {
      const rest = head.slice(schemeIdx + 2);
      const slash = rest.indexOf('/');
      const host = slash >= 0 ? rest.slice(0, slash) : rest;
      const pth = slash >= 0 ? rest.slice(slash) : '';
      const host2 = applyValueRules(host, 'netUrl', where, evidence);
      const path2 = pth
        .split('/')
        .map((seg) => (seg ? applyValueRules(seg, 'netUrl', where, evidence) : seg))
        .join('/');
      if (host2 !== host || path2 !== pth) changed = true;
      head = head.slice(0, schemeIdx + 2) + host2 + path2;
    } else {
      const head2 = head
        .split('/')
        .map((seg) => (seg ? applyValueRules(seg, 'netUrl', where, evidence) : seg))
        .join('/');
      if (head2 !== head) changed = true;
      head = head2;
    }
    /** 值内嵌套 URL 处理（编码与非编码两态）。 */
    const nestedValue = (rawVal: string): string => {
      const dec = decodeSafe(rawVal);
      if (!/^(?:https?|wss?):\/\//i.test(dec)) return rawVal;
      const inner = redactUrlString(dec, where, evidence);
      return inner !== dec ? encodeURIComponent(inner) : rawVal;
    };
    let query = m[2] ?? '';
    if (query.length > 1) {
      const r = redactQueryLike(query, where, evidence);
      query = r.out;
      if (r.changed) changed = true;
    }
    // 值内嵌套 URL：对 query/fragment 的每个名-值对的值段做处理（不改动键段）
    const nestedPass = (q: string): string => {
      if (q.length <= 1) return q;
      const tokens = q.slice(1).split(/([&;|~]|%20)/i);
      const out = tokens.map((tok) => {
        if (/^([&;|~]|%20)$/i.test(tok)) return tok;
        const eq = tok.indexOf('=');
        if (eq < 0) return tok;
        const nv = nestedValue(tok.slice(eq + 1));
        if (nv !== tok.slice(eq + 1)) changed = true;
        return tok.slice(0, eq + 1) + nv;
      }).join('');
      return q[0] + out;
    };
    query = nestedPass(query);
    let frag = m[3] ?? '';
    if (frag.length > 1) {
      const r = redactQueryLike(frag, where, evidence);
      frag = r.out;
      if (r.changed) changed = true;
      frag = nestedPass(frag);
    }
    if (!changed) return text;
    return head + query + frag;
  };

  /**
   * 深遍历：字符串叶子过通道规则；userDataKeys 开启时对象键名命中键名规则的标量值按规则动作处理。
   * `headerScope`：当前对象是 HTTP `headers`（头名 = 键名，靶层 headerKey）。
   * `fallback`：无 URL/action 形态的键的兜底介质（默认 struct；body 内容副本传 netBody）。
   * `renameMedium`：**user-data 键作用域**（dynamic-key 安全轮）——非 null 时（值为该介质的
   *   解析自字符串内容），本层对象中命中判据的**动态/映射键**被改写为确定性指纹代理；
   *   null = 结构作用域（schema 键绝不参与）。`scopeRule`：**凭证作用域**（祖先链上任一键名
   *   命中 jsonKey 键名规则的规则 id）——跨层继承，使 `sessionMap` 深层映射键仍按同类数据判定。
   * `declaredScope`：本层是否落在**声明式 dynamic-map 作用域**内（ADR-0005 / DM01–DM07）——
   *   为真时该层非 STRUCTURAL/USER_SAFE/USER_TEXT 键**一律代理**，不再调用 `isOpaqueKey`。
   */
  const walk = (node: unknown, key: string, pointer: string, file: string, evidence: number[] | null, depth: number, userDataKeys: boolean, headerKeys: boolean, headerScope: boolean, fallback: string, renameMedium: string | null = null, scopeRule: string | null = null, declaredScope = false): unknown => {
    if (depth > WALK_DEPTH_CAP) return node;
    if (typeof node === 'string') {
      const medium = headerScope ? 'netHeader' : channelOf(key, node, fallback);
      scanned[medium] = (scanned[medium] ?? 0) + 1;
      if (!mediumOn(medium)) return node;
      const where = file + '#' + pointer;
      // ============================================================
      // 【ADR-0005 §2.1 / §2.4 安全决策入口】**声明式 policy 优先于二次扫描器**。
      //
      // 第五节要求「安全决策入口 = location / medium / schema role → declared policy →
      // redaction action」，且「现有 pattern rules 保留但降级为 secondary scanner，不得决定
      // 一个已声明为 sensitive 的字段是否需要处理」。此前的实现遗漏了这一步：`resolvePolicy`
      // 仅在 `renameDynamicKeysOf` 的键位分支被消费（且 `declaredRoleFor` 为死代码），**值处理
      // 通路完全依赖 KR/VR 启发式** → 声明为 `USER_SENSITIVE` 的字段（如 FP03
      // `correlation.actionName`）在值不满足任何形态规则时明文穿透（实测复现）。
      //
      // 现按声明执行：`USER_SENSITIVE` 位置**无条件**执行声明的动作（不论值长什么样）；
      // 其余 role（STRUCTURAL / USER_SAFE / USER_TEXT / USER_DYNAMIC_MAP）不在此处拦截，
      // 交后续既有路径（结构键保留 / 二次扫描器 / 名位语义等），避免破坏既有契约。
      // ============================================================
      if (!headerScope) {
        const decl = declaredRoleFor(key, pointer, medium, userDataKeys);
        // 【ADR-0005 §2.1 名位例外】**名字值位**（name-bearing）的 `USER_SENSITIVE` 声明
        // 必须**形态驱动**，不能无条件执行。
        //
        // 本轮实测回归（M4 测试 #6「组级触发操作 = 主归因聚合」FAIL）：
        //   `correlation.forward[].actionName` 被 FP03 声明为 `USER_SENSITIVE`/`hash`，
        //   于是**操作可见名 `'B'` 被无条件哈希成 `sha256:df7e70e5`**——但该字段的 schema
        //   语义是「**控件/操作的可见名**」，与 `target.name` 同源，属**名字值位**。
        //
        // 两条既有契约在同一点上冲突，必须按位置语义消解（不是二选一）：
        //   · M4 契约：`actionName` 承载操作名（`'B'`），良性别名须**逐字保留**；
        //   · 安全要求：`actionName` **本身可能是秘密**（锁㉗ 实测 `actionName: S5`
        //     必须零明文）。
        //   二者一致解 = **形态驱动**（`redactNameValue` 的既有语义）：
        //     - 命中值形态 → 按该形态自身动作（手机号 → `139****2222`，保持既有契约）；
        //     - 无形态但整串是不透明串 → 指纹代理（锁㉗ 要求）；
        //     - 无形态且非不透明（`'B'` / `'登录'`）→ **保留**（M4 要求）。
        //
        // 为什么这不违反 §2.4「不得决定一个已声明为 sensitive 的字段是否需要处理」：
        // 该条针对的是 `password = "abc"` 这类**值位**敏感字段（值不像 secret 也必须处理）。
        // 名字值位的 schema 语义是「**名字**」——ADR §2.4 反向条款明确 heuristics
        // 「**可以**用于……对已声明 `USER_TEXT` 等位置的附加保护」，且 §4 判据 ① 要求
        // 「每个 field/path 映射到且仅映射到一个 role」——`actionName` 的真实 role 是
        // `USER_DYNAMIC_MAP`（**名字本身是用户数据，须按形态代理**），不是无条件敏感。
        // 该名位已由下方 `redactNameValue` 通道**无条件执行形态判定**（不是「放行不处理」），
        // 故安全强度不降：不透明名仍被代理，手机号仍被 mask。
        const nameValuePosition = NAME_BEARING_KEYS.has(key) || key === 'action';
        if (nameValuePosition && decl && decl.role === 'USER_SENSITIVE' && decl.action === 'hash') {
          // 让路给名位通道（`redactNameValue`，见下方 `v !== '' && k === 'name'` 分支；
          // 七清单名位由 `NAME_BEARING_KEYS` 白名单无条件覆盖）。
          // 不在此处记账：名位通道命中时会自行 `recordHit`/`recordKeyRename`，
          // 双记账会造成同一值两条日志（幂等性与审计计数都会被污染）。
        } else if (decl && decl.role === 'USER_SENSITIVE' && decl.action !== 'keep' && decl.action !== 'pair-aware') {
          // 空/纯空白值无可脱敏内容（与叶节点/内联两路径同规则跳过）
          if (node.trim() !== '' && !REDACTED_FORM_RE.test(node) && !PLACEHOLDER_FORMS.has(node)) {
            const acted = applyDeclaredAction(decl, node);
            // 复合语义（url-channel / opaque-scrub / pair-aware）与未知动作 → applyDeclaredAction
            // 原值返回 → **不记账、不让路中断**，交下游既有专门路径（保持单一权威，避免双实现漂移）。
            if (acted !== node) {
              recordHit(medium, where, { id: decl.policyId ?? 'DECLARED', action: decl.action, value: decl.value, mask: decl.mask } as never, node, evidence);
              return acted;
            }
          } else {
            return node; // 已脱敏形态 / 空值：幂等，不二次改写
          }
        }
      }
      // 【第五轮复审 BLOCK-A 收口】`action` 通道的名字值位：`endpoints.triggeredBy[].action`
      // 与 `correlation.actionName` 承载**操作名**（可能本身就是秘密）。它们必须仍走 action 通道
      // 记账（既有契约 `stats.byMedium.action > 0`），故在此**补充**名字值位判定——命中才改写。
      if (medium === 'action' && typeof node === 'string' && node !== '') {
        const beforeName = applyValueRules(node, medium, where, evidence);
        if (beforeName !== node) return beforeName;
        const nk = keyNameRule(node, medium);
        if (nk) {
          recordKeyRename(medium, where, nk, node, evidence);
          return surrogateOf(node);
        }
      }
      // 本字符串的解析内容所属凭证作用域（键名命中 jsonKey 规则即建立，跨层继承）
      const innerScope = scopeRule ?? matchKeyRule(key, medium, ['jsonKey'])?.rule.id ?? null;
      // ① 具名键名规则（工单 10 Q6：具名控件按键名——如 {phone: …} / {idcard: …} / {password: …}）。
      //    仅在 userDataKeys 门下生效（B 类六件 schema 键 ≠ 用户数据键，见 redactDoc 注释）；URL query 参数键名不受此门约束。
      //    headerScope 下靶层 = headerKey（HTTP 头名即用户数据键，不受 userDataKeys 门约束）。
      const kr = headerScope ? matchKeyRule(key, medium, ['headerKey']) : userDataKeys ? matchKeyRule(key, medium, ['jsonKey']) : null;
      if (kr) {
        // 空/纯空白值无可脱敏内容：跳过（否则产生无意义的 sha256("") 噪声）
        if (node.trim() === '') return node;
        // capture-time 阻断指纹幂等跳过（不二次改写、不产生重复台账）
        if (REDACTED_FORM_RE.test(node) || PLACEHOLDER_FORMS.has(node)) return node;
        recordHit(medium, where, kr.rule, node, evidence);
        return applyAction(kr.rule, node);
      }
      // ② URL 通道（query 参数键名+值形态；主机/路径段值形态）或纯值形态兜底（匿名控件）
      if (medium === 'netUrl') return redactUrlString(node, where, evidence);
      // ③ JSON 字符串感知递归（工单 10 介质矩阵「网络 body：JSON 感知递归（键名+值）」+ 设计缺口 ③
      //    「LS/JSON 字符串值需 JSON 感知递归」——工单明列「V1 实现必带」；原型 redact-demo.js
      //    redactJson 逐式移植）。**对全部文本生效**（不限 userDataKeys 门）：字符串里解析出的对象，
      //    其键是**内嵌用户文档的键**（非七清单 schema 结构键），故递归下钻按用户键名规则判定
      //    （`renameScope` = 该介质：dynamic 键判定同步生效）；格式安全由「确有命中才回写」保证——
      //    零命中的字符串原样返回，不 re-stringify、不改字节。
      //    多层序列化（内层引号逐层转义 `\"`、`\\\"`…，含多层字符串字面量包裹）：逐层解码到对象，
      //    递归后可原样重编码回同样层数（dynamic-key 安全轮扩面：多层内的 dynamic 键同样收敛）。
      {
        let parsed: unknown;
        const head = node.trimStart();
        if (head.startsWith('{') || head.startsWith('[')) {
          try {
            parsed = JSON.parse(node);
          } catch {
            parsed = undefined; // 非 JSON（或截断）→ 试逐层解码 / 交下方内联扫描兜底
          }
        }
        const layerModes: Array<'literal' | 'bare'> = [];
        if (parsed === undefined) {
          let cur = node;
          for (let d = 0; d < DEEP_SCAN_MAX; d++) {
            const dec = decodeJsonString(cur);
            if (dec === null || dec.value === cur) break;
            layerModes.push(dec.mode);
            cur = dec.value;
            const t = cur.trimStart();
            if (t.startsWith('{') || t.startsWith('[')) {
              try {
                const p = JSON.parse(cur) as unknown;
                if (p !== null && typeof p === 'object') {
                  parsed = p;
                  break;
                }
              } catch {
                /* 继续尝试下一层 */
              }
            }
          }
        }
        if (parsed !== undefined && parsed !== null && typeof parsed === 'object') {
          // 传入 true：解析自字符串的内层对象键 = 用户数据键，适用 jsonKey 键名规则；
          // renameMedium = 本介质（dynamic 键在 user-data 作用域内改写）；innerScope = 凭证作用域
          // （本字符串自身的键名命中即建立，向解析内容继承）。
          //
          // 【S0 执行层接线】`declaredScope` 必须随解析子树下传：解析出的对象是**该位置的内容副本**，
          // 其键域与承载它的位置同属一个声明式作用域。此前未传（默认 false）→ 解析子树内的键位
          // 判定回落 `isOpaqueKey`，使无容器信号键明文穿透（与 `redactUserDataKeys` 缺口同源）。
          // 判定来源 = 承载位置 pointer 是否落在 DM 声明作用域内（DM02/DM06/DM07 等，有限枚举）。
          const red = walk(parsed, key, pointer, file, evidence, depth + 1, true, headerKeys, false, fallback, medium, innerScope, inDeclaredMapScope(file + '#' + pointer));
          if (red !== parsed) {
            let s = JSON.stringify(red);
            for (let i = layerModes.length - 1; i >= 0; i--) s = encodeJsonString(s, layerModes[i]);
            return s;
          }
          return node; // 零命中：保留原串（不因 re-stringify 改变字节/格式）
        }
      }
      // ④ 内联键值对扫描（**全部文本**，票 16 第三轮复审 BLOCK 后收口）：覆盖 (a) 被截断的 JSON
      //    （WS 帧 slice(0,200) / 下载 head 256B —— 整串 parse 必失败）、(b) 散文内嵌 JSON
      //    （`备注 {"jsessionid":"…"}`）、(c) **七清单**承载的用户文本（correlation.actionName /
      //    coverage.name / endpoints.action / pages.title —— 这些调用不带 userDataKeys 门）。
      //    语义与 VR08「自由文本内嵌 `key=value`」同族：对**字符串值内部**的 `"key": "value"`
      //    形状做键名靶向扫描，不改对象结构键，故七清单 schema 键不受影响。零命中逐字节返回原串。
      const pairScanned = scanInlineJsonPairs(node, medium, where, evidence);
      const valued = applyValueRules(pairScanned, medium, where, evidence);
      // ⑤ **不透明 token 兜底（最后一道；位置语义判定——第七轮收口）**：
      //    - **内容副本上下文**（`userDataKeys`：证据包对 raw 行的内容副本统一开启；或从字符串
      //      解析出的用户载荷 `renameMedium != null`）→ **全文本**启用（覆盖不解析为 JSON 的
      //      裸载荷、含转义符的载荷、INI/XML 等开放集形态）；
      //    - **结构上下文** → 按键名**后缀判据**（`PATH_LIKE_KEY_RE`）覆盖路径/指针/标识符类字段
      //      ——用判据替代枚举（`pagePath`/`cssPath`/`xpath`/`filePath` 等未知变体一并覆盖）。
      //    归档自身摘要字段：**三重必要条件**（精确名 + 纯 hex 值 + provenance 在声明面内）
      //    原样保留（ADR-0005 §2.3：排除依据 = schema/path role，不再按字段名字面）；
      //    其余一律按 token 处理（第八轮收口：按宽字段名/整叶 hex 排除会放过 `{"hash":"<秘密>"}`
      //    与裸 hex 会话 id；第九轮补：按字段名字面排除会放过 `userPayload.sha256`）。
      if (isArchiveDigestField(key, valued, pointer, file)) return valued;
      const scrubOn = userDataKeys || renameMedium != null || PATH_LIKE_KEY_RE.test(key);
      return scrubOn ? scrubOpaqueTokens(valued, medium, where, evidence) : valued;
    }
    if (Array.isArray(node)) {
      let changed = false;
      const out = node.map((x, i) => {
        const nx = walk(x, key, pointer + '/' + String(i).replace(/~/g, '~0'), file, evidence, depth + 1, userDataKeys, headerKeys, headerScope, fallback, renameMedium, scopeRule, declaredScope);
        if (nx !== x) changed = true;
        return nx;
      });
      return changed ? out : node;
    }
    if (node != null && typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      // evidence 锚跟踪：最近祖先条目的 evidence 数组（三方对应的 A 类原文 seq 来源）
      const ev = obj.evidence;
      const ctxEv = Array.isArray(ev) && ev.length > 0 && ev.every((x) => typeof x === 'number') ? (ev as number[]) : evidence;
      // 【dynamic-key 安全轮】**HTTP 头名的键位判定**（第二轮复审 BLOCK-3）：头名本身可能是秘密
      // （不透明串/手机号形态/内嵌秘密/分段形态）。走 `renameKeysInObject`（**含碰撞 fail closed**，
      // 第三轮复审 BLOCK-E：此前绕过检测致两个不同头名静默合并丢值）；台账 where 用**脱敏后**头名
      // （第三轮复审 BLOCK-A：此前误用原键，两个 B 类交付件因此泄原键）。
      const headerPlans = headerScope ? renameKeysInObject(obj, (k) => keyNameRule(k, 'netHeader'), 'netHeader', file, pointer, ctxEv) : [];
      // 【dynamic-key 安全轮】user-data 作用域内：本层对象的动态/映射键改名为确定性指纹代理
      // （非递归——嵌套对象由本 walk 的下一层继续处理；碰撞 fail closed）。
      const keyPlans = renameMedium != null ? renameDynamicKeysOf(obj, renameMedium, scopeRule, file, pointer, ctxEv, declaredScope) : [];
      const origOf = new Map(keyPlans.map((p) => [p.to, p.from]));
      let changed = keyPlans.length > 0;
      // 【票 16 接缝·pair-aware】形如 {name, value} 的对：value 的规则由兄弟 name 决定（PROGRESS §3.1.5 NOTE 1）。
      // 只在 userDataKeys 门下启用（六清单 schema 键空间无此形态，避免误伤）。
      // 【dynamic-key 安全轮】**名字位判定**（第四轮复审 BLOCK-A 收口）：`name` 键的**值**是
      // 「控件的名」——可能本身就是秘密（不透明串），与是否存在 `value` 兄弟**无关**。此前的门
      // `'value' in obj` 只覆盖 `{name,value}` 对，使 `action.focus`/`click` 的 `target.name`、
      // struct 里无 value 的 `button`/`summary`/`landmarks[].name` 全部漏网（同 struct 内并置
      // 最小反例：有 value 的 input 被处理、无 value 的 button 明文）。现对全部 userDataKeys
      // 作用域生效（键名不改，只改其**值**）。
      const pairName = userDataKeys && typeof obj.name === 'string' && obj.name && 'value' in obj ? obj.name : null;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        const childPointer = pointer + '/' + k.replace(/~/g, '~0').replace(/\//g, '~1');
        // 向下传递**原键名**（改名只换表示、不改容器语义：`sessionMap` 的后代仍属凭证作用域——
        // 复审 BLOCK-1 的根因即此处曾传改名后的键）；同时建立/继承凭证作用域。
        const origKey = origOf.get(k) ?? k;
        const childScope = scopeRule ?? matchKeyRule(origKey, renameMedium ?? fallback, ['jsonKey'])?.rule.id ?? null;
        // 【dynamic-key 安全轮】**名字值位判定**（第二/四/五轮复审收口）：名位本身可能是秘密——
        // 命中即改其值（键保留）。名字是**值位**语义（控件可见名/操作名），故值形态规则按**其自身
        // 动作**处理（手机号 → mask `138****0000`，保持既有契约）；不透明串才用指纹代理。
        // 生效范围：① `userDataKeys` 门内（raw 内容副本：`target.name`、struct 控件名等）；
        // ② **schema 名位白名单**（七清单承载的控件/操作名：`discovery[].name`、`reportView.*.names[]`、
        //    `correlation.actionName`、`endpoints.triggeredBy[].action`——第五轮复审 BLOCK-A：
        //    同一属性在证据包被改名、在七清单却明文，属自相矛盾；白名单使其共用同一名字值位语义）。
        if (typeof v === 'string' && v !== '' && (userDataKeys ? k === 'name' : NAME_BEARING_KEYS.has(k))) {
          const nv = redactNameValue(v, renameMedium ?? fallback, file, childPointer, ctxEv);
          if (nv !== null && nv !== v) {
            out[k] = nv;
            changed = true;
            continue;
          }
        }
        // schema 名位白名单中的**数组形态**（`reportView.*.names[]`）
        if (!userDataKeys && NAME_BEARING_ARRAY_KEYS.has(k) && Array.isArray(v)) {
          let arrChanged = false;
          const arr = v.map((x, i) => {
            if (typeof x !== 'string' || x === '') return x;
            const nv = redactNameValue(x, renameMedium ?? fallback, file, childPointer + '/' + i, ctxEv);
            if (nv !== null && nv !== x) { arrChanged = true; return nv; }
            return x;
          });
          if (arrChanged) { out[k] = arr; changed = true; continue; }
        }
        // 【dynamic-key 安全轮】**键名以值形态存放**的位置：`paramKeys[].key`（第二轮复审 BLOCK-1）与
        // `urlPattern.queryKeys[]`（第四/五轮复审：**真实形态是 `string[]`**，此前只匹配 `[{key}]`
        // 自造形态 → 空修）。两处都存 URL query 参数名（属 user-data 键名空间），命中即改名。
        if (key === 'paramKeys' && k === 'key' && typeof v === 'string') {
          const rk = keyNameRule(v, 'netUrl');
          if (rk) {
            out[k] = renameKey(v, 'netUrl', file, childPointer, rk, ctxEv);
            changed = true;
            continue;
          }
        }
        if (k === 'queryKeys' && Array.isArray(v)) {
          let arrChanged = false;
          const arr = v.map((x, i) => {
            if (typeof x !== 'string' || x === '') return x;
            const rk = keyNameRule(x, 'netUrl');
            if (!rk) return x;
            arrChanged = true;
            return renameKey(x, 'netUrl', file, childPointer + '/' + i, rk, ctxEv);
          });
          if (arrChanged) { out[k] = arr; changed = true; continue; }
        }
        // 空/纯空白值无可脱敏内容：与叶节点/内联两路径同规则地跳过（否则产出无意义的
        // sha256("") 噪声；capture 侧非密码控件空值即写 ''，生产可达）。
        if (pairName && k === 'value' && typeof v === 'string' && v.trim() !== '') {
          const medium = channelOf(k, v, fallback);
          if (mediumOn(medium)) {
            const kr = matchKeyRule(pairName, medium, ['jsonKey']);
            // 幂等护栏：capture 期已指纹/占位化的值不二次改写
            if (kr && !(REDACTED_FORM_RE.test(v) || PLACEHOLDER_FORMS.has(v))) {
              recordHit(medium, file + '#' + childPointer, kr.rule, v, ctxEv);
              out[k] = applyAction(kr.rule, v);
              changed = true;
              continue;
            }
          }
          // name 未命中键名规则（或值已幂等形态）→ 回落常规叶节点处理（值形态兜底）
        }
        const childHeaderScope = headerKeys && k === 'headers' && v != null && typeof v === 'object' && !Array.isArray(v);
        const nv = walk(v, origKey, childPointer, file, ctxEv, depth + 1, userDataKeys, headerKeys, headerScope || childHeaderScope, fallback, renameMedium, childScope, declaredScope || inDeclaredMapScope(file + '#' + childPointer));
        if (nv !== v) changed = true;
        out[k] = nv;
      }
      return changed ? out : node;
    }
    return node;
  };

  const engine: RedactionEngine = {
    ruleset,
    fingerprint: loaded.fingerprint,

    redactDoc(doc: unknown, file: string, opts?: { userDataKeys?: boolean; headerKeys?: boolean; fallbackMedium?: string }): void {
      // 整份制品级 policy（票 #65）：AP01 = evidence/dom → STRUCTURAL/keep。
      // 声明为 keep 的制品不再跑 fieldPolicies/value 规则（骨架已在 capture 期去掉文本/值/URL 凭据）。
      const artifact = resolveArtifactPolicy(boundary, file);
      if (artifact && artifact.action === 'keep') return;
      // 原位改写调用方文档：walk 返回新值仅在发生命中时替换（零命中文档保持引用不变）
      const fallback = opts?.fallbackMedium ?? 'struct';
      const next = walk(doc, '', '', file, null, 0, opts?.userDataKeys === true, opts?.headerKeys === true, false, fallback);
      if (next !== doc && doc != null && typeof doc === 'object' && !Array.isArray(doc)) {
        Object.assign(doc as Record<string, unknown>, next as Record<string, unknown>);
      }
    },

    log(): RedactionLogEntry[] {
      return log;
    },

    stats(): RedactionStats {
      return { processed: log.length, byAction: { ...byAction }, byMedium: { ...byMedium }, byRule: { ...byRule } };
    },

    scannedChannels(): string[] {
      return TEXT_MEDIUM_ORDER.filter((c) => (scanned[c] ?? 0) > 0);
    },

    redactFilename(name: string): string {
      // 文件名无 JSON 指针上下文：走 struct 通道值形态规则；不发台账（本票该权威值尚无 B 类落点，
      // 无「三方对应」可言——如实登记于 index.redaction.downloads，票 16 证据包接入时由消费方定台账落点）
      return applyValueRules(String(name ?? ''), 'struct', '<download.record>.suggestedFilename', null, false);
    },

    redactUserDataKeys(obj: unknown, opts: { file: string; pointer: string; medium: string; evidence?: number[] | null }): unknown {
      // 声明式入口：调用方**明确声明**该子树是 user-data（如证据包 digest.sample 的内容副本），
      // 故顶层作用域给中性 null（其根键是否命中由自身值形态/不透明串判据决定，不受外层 schema 键影响）。
      //
      // 【ADR-0005】入口的语义是「**此子树是用户数据键域**」，但**不是**「所有键一律代理」——
      // 过度改写会把 `page` / `regionsMap` 这类安全映射键也换掉（实测回归：structural key
      // 保护测试立即 FAIL）。正确口径见 `resolvePolicy`：
      //   · STRUCTURAL 键                → 保留（structuralKeys 最高优先）
      //   · 显式声明为 USER_DYNAMIC_MAP 的位置 → 键一律代理（界内一律处理）
      //   · 其余                          → 走 secondary scanner（旧 dynamicKeyRule 启发式）
      //
      // 【S0 执行层接线（声明层 ↔ 执行层的缺口收口）——**限定在 DM 声明作用域内**】
      // 根因（实测复现）：调用方传入的 `pointer` 是**载荷所在位置**（如 `…/payload/text`、
      // `…/digest/sampleText`），而键位判定发生在**由该字符串解析出的新对象**上——其 pointer
      // 是该载荷位置的**派生**。此前 DM 声明面只登记了 `…/payload`（对象位置）与
      // `…/digest/sample`（对象位置），**未登记文本内容副本位置**，于是这些位置的
      // `declaredScope` 为假、回落 `isOpaqueKey`，使无容器信号键（纯字母 ≥12 / 空格·CJK
      // 紧邻 / 长度不足 12）明文穿透。
      //   → 收口方式 = **补齐 DM 声明面中的文本内容副本位置**（DM06/DM07，有限枚举内追补，
      //     非新形态扩张），本入口继续以 `inDeclaredMapScope` 为唯一 declaredScope 来源。
      //
      // ⚠ 反面教训（本轮实测回归，已回退）：曾把条件写成「`resolvePolicy` 返回 USER_DYNAMIC_MAP
      // 即为真」——但 `resolvePolicy` 在 `inUserDataScope=true` 时**无条件**返回该 role（③ 分支），
      // 使条件**恒真**、整个入口退化为「遍历所有 object key 全部重写」，直接违反 Decision 2
      // 明令禁止项，并使 `page`/`regionsMap` 等安全键被代理（structural key 保护测试 FAIL）。
      const declaredScope = inDeclaredMapScope(opts.pointer, opts.file);
      renameDynamicKeysDeep(obj, opts.medium, null, opts.file, opts.pointer, opts.evidence ?? null, declaredScope);
      return obj;
    },
  };
  return engine;
}

// ------------------------------------------------------------------ run 规则快照（三件套之三：必落盘）

export interface RulesSnapshotInput {
  runId: string;
  rawCompletedAt: number;
  /** manifest.capture.suppression.rulesFingerprint（票 11 铺垫；合成/老 run 无则 null 如实）。 */
  manifestSuppressionFingerprint: string | null;
}

export function buildRulesSnapshot(loaded: LoadedRules, input: RulesSnapshotInput): Record<string, unknown> {
  return {
    v: 1,
    kind: 'redaction.rules-snapshot',
    schema:
      'docs/schema-v0.1.md CHANGELOG 工单10 追记（run 规则快照必落盘——B 类自包含、可复现：离开代码库也能知道本档案按什么规则脱敏）',
    runId: input.runId,
    generatedAt: input.rawCompletedAt,
    rawCompletedAt: input.rawCompletedAt,
    profile: loaded.ruleset.profile,
    source: {
      builtin: loaded.builtinFile,
      overridesFile: loaded.overridesFile,
      overrideApplied: loaded.overrideApplied,
    },
    captureEngineEquivalence: {
      relation: 'same-source-registered',
      engine: 'src/capture/suppress.ts（capture-time secret suppression，ADR-0002；与 export-time 严格分离，仅词表同源登记，不共享实现）',
      ruleId: 'KR00',
      captureSecretKeyWordlist: SECRET_KEY_RE_SOURCE,
      manifestSuppressionRulesFingerprint: input.manifestSuppressionFingerprint,
      note:
        '同源登记：默认库 KR00 的 pattern 与 capture-time 引擎统一秘密键词表（SECRET_KEY_RE_SOURCE）逐字相同' +
        '（装载时只读导入核验）；capture-time 在写盘前阻断高危秘密（原值永不落盘，指纹形态见 manifest.capture.suppression），' +
        'export-time 在整理期对 B 类剩余敏感字段按四档动作处理——两词表同源、两引擎不得混用。',
    },
    rules: {
      keyRules: loaded.ruleset.keyRules,
      valueRules: loaded.ruleset.valueRules,
      mediums: loaded.ruleset.mediums,
    },
    rulesFingerprint: loaded.fingerprint,
    ruleCounts: { keyRules: loaded.ruleset.keyRules.length, valueRules: loaded.ruleset.valueRules.length },
  };
}

// ------------------------------------------------------------------ where 指针解析（消费侧唯一实现）

/**
 * 把脱敏日志的 `where`（`<analysis 相对文件>#<RFC6901 JSON Pointer>`）解析回**脱敏后**的值。
 *
 * **ndjson 介质的指针约定**（additive：票 16 证据包引入；JSON 文档无需约定）：
 * ndjson 文件在逻辑上是「一组行」，故其指针以 `/rows/<行下标>` 开头（如
 * `evidence/actions.ndjson#/rows/0/target/name`）——消费方先按行下标取行，再按余下 pointer 下钻。
 * 本函数是**该约定在代码中的唯一实现**（测试与复核脚本共用，避免各处复制指针解析逻辑）。
 *
 * @returns 解析到的值；文件缺失/指针越界返回 undefined（不抛错——日志复核不应因单条解析失败中断）。
 */
export function resolveRedactionWhere(analysisDir: string, where: string): unknown {
  const hashIdx = where.indexOf('#');
  if (hashIdx < 0) return undefined;
  const file = where.slice(0, hashIdx);
  const pointer = where.slice(hashIdx + 1);
  const abs = path.join(analysisDir, file);
  let doc: unknown;
  try {
    const text = fs.readFileSync(abs, 'utf8');
    doc = file.endsWith('.ndjson')
      ? { rows: text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as unknown) }
      : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
  if (!pointer) return doc;
  let cur: unknown = doc;
  for (const rawSeg of pointer.split('/').slice(1)) {
    const seg = String(rawSeg).replace(/~1/g, '/').replace(/~0/g, '~');
    // 【票 16 复审 BLOCK 后收口】JSON 感知递归/内联扫描的命中落在**字符串内**（如
    // `/payload/text/jsessionid`）：当前值若为 JSON 字符串则先解析再继续下钻，否则该类 where
    // 指针无法回查，破坏「日志 ↔ B 类叶子」三方对应。解析失败即如实返回 undefined（不假装可达）。
    // 【dynamic-key 安全轮】覆盖三种串内形态：带外层引号的字面量（literal，多层序列化）、
    // 裸转义体（bare）、canonical 百分号编码（解码后须是可继续下钻的对象）。
    if (typeof cur === 'string') {
      const t = cur.trimStart();
      if (t.startsWith('{') || t.startsWith('[')) {
        try {
          cur = JSON.parse(cur) as unknown;
        } catch {
          return undefined;
        }
      } else {
        const dec = decodeJsonString(cur);
        const pct = dec === null ? decodeCanonicalPercent(cur) : null;
        const cand = dec !== null ? dec.value : pct;
        if (cand === null) return undefined;
        try {
          const p = JSON.parse(cand) as unknown;
          if (p === null || typeof p !== 'object') return undefined;
          cur = p;
        } catch {
          return undefined;
        }
      }
    }
    if (Array.isArray(cur)) cur = cur[Number(seg)];
    else if (cur != null && typeof cur === 'object') cur = (cur as Record<string, unknown>)[seg];
    else return undefined;
  }
  return cur;
}

// ------------------------------------------------------------------ 人工复核清单（截图/视频的脱敏替代机制，工单 10 用户裁定）

/** 视觉介质盘点输入（来自时间线 raw 行，organize 侧只读）。 */
export interface ChecklistShot {
  seq: number;
  ts: number;
  snapshotId: string | null;
  /** shot.ref.file（相对 raw/）。 */
  shotFile: string;
  /**
   * 票 16 互认（ADR-0003 ⑤）：证据包内对应副本路径（`evidence/screenshots/<name>`，analysis 内相对）
   * ——同一视觉介质的两个落点同行登记，包内引用可在本清单被定位。
   */
  packPath?: string | null;
}

export interface ChecklistVideo {
  /** video.seg 的 path（相对 raw/）。 */
  path: string;
  seg: number | null;
  startMs: number | null;
  endMs: number | null;
}

export interface ChecklistHit {
  seq: number;
  rule: string;
  medium: string;
  action: string;
  valueFp: string;
}

export interface ChecklistResult {
  text: string;
  /** index.redaction.mediaCoverage.manualReview 声明（覆盖截图与视频两介质，0 也如实列出）。 */
  manualReview: Array<{ medium: string; count: number; withHits: number; checklist: string }>;
}

/**
 * 生成 `analysis/redaction/review-checklist.md`（确定性；无命中也落盘并如实说明，
 * 不假装「无敏感」——画面文字无法自动判定）。
 *
 * 命中归窗规则（确定性）：带 seq 的日志条目按其 A 类行 ts 归入「该时刻之后（含同刻）第一张
 * kept 快照截图」（该截图承载了包含此值的页面状态）；同时落入任一视频段 [startMs, endMs]
 * 的条目计入该段。无 seq（无 evidence 锚）或晚于全部截图的条目列入「未归窗」段如实呈现。
 */
export function buildReviewChecklist(
  shots: ChecklistShot[],
  videos: ChecklistVideo[],
  seqTs: Map<number, number>,
  log: RedactionLogEntry[],
): ChecklistResult {
  /**
   * ref 契约归一（本清单列头声明「ref 相对 run 目录 raw/」）：输入应为**相对 raw/** 的路径
   * （冻结 schema §4：视频段外置 `blobs/video/`；shot.ref.file 同形）。早期 run 的
   * `video.seg.path` 曾带 `raw/` 前缀（冻结前格式），直接渲染会在 B 类交付件里落出
   * `raw/blobs/...` 字面量——既违背本列契约，也会被 `assertEvidenceReachable` 的 E 项
   * 判为指向 raw（票 16 端到端核验在含视频的旧 run 上实测命中）。此处统一剥前缀。
   */
  const relToRaw = (p: string): string => String(p ?? '').replace(/^raw[\\/]/, '');
  shots = shots.map((s) => ({ ...s, shotFile: relToRaw(s.shotFile) }));
  videos = videos.map((v) => ({ ...v, path: relToRaw(v.path) }));
  const tsOf = (e: RedactionLogEntry): number | null => {
    if (typeof e.seq !== 'number' || !Number.isFinite(e.seq)) return null;
    const t = seqTs.get(e.seq);
    return typeof t === 'number' && Number.isFinite(t) ? t : null;
  };
  const hitsOf = (e: RedactionLogEntry): ChecklistHit | null => {
    const t = tsOf(e);
    if (t == null) return null;
    return { seq: e.seq as number, rule: e.rule, medium: e.medium, action: e.action, valueFp: e.valueFp };
  };

  const anchored: Array<{ hit: ChecklistHit; ts: number }> = [];
  const unanchored: RedactionLogEntry[] = [];
  for (const e of log) {
    const t = tsOf(e);
    if (t == null) unanchored.push(e);
    else anchored.push({ hit: hitsOf(e)!, ts: t });
  }

  const shotsByTs = [...shots].sort((a, b) => a.ts - b.ts || a.seq - b.seq);
  const shotHits = new Map<number, ChecklistHit[]>(); // shot.seq → hits
  const orphanAfterShots: Array<{ hit: ChecklistHit; ts: number }> = [];
  for (const a of anchored) {
    const shot = shotsByTs.find((s) => s.ts >= a.ts);
    if (shot) {
      const arr = shotHits.get(shot.seq) ?? [];
      arr.push(a.hit);
      shotHits.set(shot.seq, arr);
    } else {
      orphanAfterShots.push(a);
    }
  }
  const videoHits = new Map<string, ChecklistHit[]>(); // video.path → hits
  for (const a of anchored) {
    for (const v of videos) {
      const lo = v.startMs ?? Number.NEGATIVE_INFINITY;
      const hi = v.endMs ?? Number.POSITIVE_INFINITY;
      if (a.ts >= lo && a.ts <= hi) {
        const arr = videoHits.get(v.path) ?? [];
        arr.push(a.hit);
        videoHits.set(v.path, arr);
      }
    }
  }
  const unanchoredHits: Array<{ rule: string; medium: string; action: string; valueFp: string; where: string }> = unanchored.map((e) => ({
    rule: e.rule, medium: e.medium, action: e.action, valueFp: e.valueFp, where: e.where,
  }));

  const lines: string[] = [];
  lines.push('# 外传前人工复核清单（截图 / 视频）');
  lines.push('');
  lines.push('> 生成：整理阶段 export-time redaction（工单 10 定案：**截图与视频不做自动模糊**，外传前由人工逐张过目；');
  lines.push('> ADR-0002：视觉介质不适用 capture-time 阻断——命中标记 + 复核，不是采集期抹除）。');
  lines.push('> 本清单与 `index.json` 的 `redaction.mediaCoverage.manualReview` 一一对应。');
  lines.push('> **规则命中标记 ≠ 完整敏感清单**：画面文字无法自动判定，未标记的截图/视频同样须外传前人工过目。');
  lines.push('> `ref` 相对 run 目录 `raw/`（A 类原始档案，内网留存、不外发；外发包由出包侧承载等价物）。');
  lines.push('');
  lines.push(`## 截图（screenshot）：共 ${shots.length} 张，规则命中标记 ${shotHits.size} 张`);
  lines.push('');
  if (shots.length > 0) {
    lines.push('| # | ref（A 类 raw/，内网留存） | 包内路径（B 类证据包） | snapshotId | snap seq | 命中数 |');
    lines.push('|---|-----|-----|------------|----------|--------|');
    shots.forEach((s, i) => {
      lines.push(`| ${i + 1} | ${s.shotFile} | ${s.packPath ?? '—'} | ${s.snapshotId ?? '(无)'} | ${s.seq} | ${shotHits.get(s.seq)?.length ?? 0} |`);
    });
  } else {
    lines.push('（本 run 无截图产物）');
  }
  lines.push('');
  const shotHitLines: string[] = [];
  for (const s of shots) {
    const hits = shotHits.get(s.seq);
    if (!hits || hits.length === 0) continue;
    shotHitLines.push(`- ${s.shotFile}（snapshotId ${s.snapshotId ?? '(无)'} · snap seq ${s.seq}）`);
    for (const h of hits) {
      shotHitLines.push(`  - seq ${h.seq} · rule ${h.rule} · medium ${h.medium} · ${h.action} · valueFp ${h.valueFp}`);
    }
  }
  if (shotHitLines.length > 0) {
    lines.push('### 命中上下文（对应时间线行）');
    lines.push('');
    lines.push(...shotHitLines);
  } else {
    lines.push('本 run 规则快照未命中任何文本敏感形态（按截图窗口归集）；**这不代表画面无敏感信息**——全部截图仍须外传前逐张过目。');
  }
  lines.push('');
  lines.push(`## 视频（video）：共 ${videos.length} 段，规则命中标记 ${videoHits.size} 段`);
  lines.push('');
  if (videos.length > 0) {
    lines.push('| # | ref | seg | 时间窗 (startMs–endMs) | 命中数 |');
    lines.push('|---|-----|-----|------------------------|--------|');
    videos.forEach((v, i) => {
      lines.push(`| ${i + 1} | ${v.path} | ${v.seg ?? '(无)'} | ${v.startMs ?? '?'}–${v.endMs ?? '?'} | ${videoHits.get(v.path)?.length ?? 0} |`);
    });
  } else {
    lines.push('（本 run 无视频产物）');
  }
  lines.push('');
  const videoHitLines: string[] = [];
  for (const v of videos) {
    const hits = videoHits.get(v.path);
    if (!hits || hits.length === 0) continue;
    videoHitLines.push(`- ${v.path}（seg ${v.seg ?? '?'} · ${v.startMs ?? '?'}–${v.endMs ?? '?'}）`);
    for (const h of hits) {
      videoHitLines.push(`  - seq ${h.seq} · rule ${h.rule} · medium ${h.medium} · ${h.action} · valueFp ${h.valueFp}`);
    }
  }
  if (videoHitLines.length > 0) {
    lines.push('### 命中上下文（对应时间线行）');
    lines.push('');
    lines.push(...videoHitLines);
  } else {
    lines.push('本 run 规则快照未命中任何文本敏感形态（按视频时间窗归集）；**这不代表画面无敏感信息**——全部视频仍须外传前逐段过目。');
  }
  lines.push('');
  lines.push('## 未归窗 / 无证据锚（seq）的命中');
  lines.push('');
  const tailLines: string[] = [];
  for (const o of orphanAfterShots) {
    tailLines.push(`- seq ${o.hit.seq} · rule ${o.hit.rule} · medium ${o.hit.medium} · ${o.hit.action} · valueFp ${o.hit.valueFp}（晚于全部截图时刻，未归入任何截图窗口）`);
  }
  for (const u of unanchoredHits) {
    tailLines.push(`- rule ${u.rule} · medium ${u.medium} · ${u.action} · valueFp ${u.valueFp} · where ${u.where}（该 B 类位置无 evidence 锚，回查 where 指针核对）`);
  }
  if (tailLines.length > 0) {
    lines.push(...tailLines);
  } else {
    lines.push('（无——全部命中均已归入截图/视频窗口，或本次无命中）');
  }
  lines.push('');
  lines.push('## 外发纪律');
  lines.push('');
  lines.push('- A 类 `raw/` 不外发；本清单与 `analysis/` 其余文件构成 B 类交付单元。');
  lines.push('- 外发包（票 16/18）内每个视觉引用必须能在本清单中被定位（ADR-0003 ⑤）。');
  lines.push('');
  const text = lines.join('\n');
  return {
    text,
    manualReview: [
      { medium: 'screenshot', count: shots.length, withHits: shotHits.size, checklist: 'redaction/review-checklist.md' },
      { medium: 'video', count: videos.length, withHits: videoHits.size, checklist: 'redaction/review-checklist.md' },
    ],
  };
}
