/**
 * organize/struct-similarity.ts — 工单 09 M1 的 struct-v0.1 离线树特征与相似度
 *
 * 算法按工单 09 定案与原型 `struct-fingerprint.js` 逐式移植（生产实现为 TypeScript）：
 *  - 特征向量 = tags（struct 树元素 tag 计数，含跨域 frames[] 子树）+ nodes（元素节点数）
 *    + textLen（文本块 {t} 长度累计）+ title + dialogOpen（07 硬信号）；
 *  - 相似度 = 06 活 DOM 公式（cosine × 规模比 × title 惩罚）的离线载体移植，**仅两处公式适配**
 *    （09 定案原文）：① 双方均为 0 的特征取**中性值 1**（画布型页面语义近零是 07 已接受上限，
 *    0/0 = 「无差异」而非「最大差异」）；② **dialogOpen 异态 sim=0**（弹窗开合 = 不同业务状态，
 *    去重不得破坏业务状态 §7.2 / 弹窗态独立识别 §7.3）；
 *  - 「路径不同 = 不同页面，不去重」（`a.path !== b.path → 0`）为 06 冻结口径保持——它只是
 *    **防误并的保守闸**（只可能阻止合并、永不强制合并），身份归属按 `snap.mark` 的 `page.url`
 *    （触发时刻，09 定案），SPA 同 URL 不同结构照常由内容相似度拆分（分组不以 URL 为身份键）。
 *
 * 阈值 IDENT_TH=0.92 冻结（工单 09 / 20），不在本模块内——由 identity-groups.ts 从参数纪律取值。
 */

/** struct-v0.1 节点的只读形态（仅取用到的字段；见 src/capture/struct.ts 冻结格式）。 */
export interface StructNodeLike {
  tag?: string;
  t?: string;
  kids?: Array<StructNodeLike | { t: string }>;
  [key: string]: unknown;
}

/** struct-v0.1 文档的只读形态（`raw/blobs/struct/snap-<id>.json`）。 */
export interface StructDocLike {
  format?: string;
  url?: string;
  title?: string;
  tree?: StructNodeLike | null;
  dialogOpen?: number | boolean;
  frames?: Array<{ tree?: StructNodeLike | null } | undefined>;
  [key: string]: unknown;
}

/** 离线指纹（等价 06 活 DOM 指纹的 struct 载体特征）。 */
export interface StructFingerprint {
  /** 触发时刻 page.url 的 path（身份归属锚；pageUrl 缺失时回落 struct.url）。 */
  path: string;
  title: string;
  tags: Record<string, number>;
  nodes: number;
  textLen: number;
  dialogOpen: boolean;
}

const MAX_WALK_DEPTH = 64; // 防御：异常深树（原型同款护栏）

function walkStruct(node: unknown, acc: { tags: Record<string, number>; nodes: number; textLen: number }, depth: number): void {
  if (!node || typeof node !== 'object') return;
  if (depth > MAX_WALK_DEPTH) return;
  const n = node as StructNodeLike;
  if (n.tag) {
    acc.nodes++;
    const t = String(n.tag).toLowerCase();
    acc.tags[t] = (acc.tags[t] || 0) + 1;
  }
  if (typeof n.t === 'string') acc.textLen += n.t.length;
  if (Array.isArray(n.kids)) for (const k of n.kids) walkStruct(k, acc, depth + 1);
}

/**
 * struct-v0.1 文档 → 指纹。
 * `pageUrl` = 快照归属页面的权威 URL（`snap.mark` 的 `page.url` = **触发时刻**）——06 S3 内容滞后
 * 实证的修正：submit-before 的内容采集可能滞后于触发（struct.url 已是导航后页面），身份归属必须按
 * 触发时刻 URL；pageUrl 缺失时才回落 struct.url。
 */
export function structFingerprint(s: StructDocLike | null, pageUrl: string | null | undefined): StructFingerprint {
  const acc = { tags: {} as Record<string, number>, nodes: 0, textLen: 0 };
  walkStruct(s && s.tree, acc, 0);
  const frames = s && Array.isArray(s.frames) ? s.frames : [];
  for (const f of frames) walkStruct(f && f.tree, acc, 0); // 跨域 iframe 树并入（同文档视觉）
  let path = '';
  const urlSrc = pageUrl || (s && s.url);
  try {
    path = new URL(String(urlSrc)).pathname;
  } catch {
    path = String(urlSrc ?? '');
  }
  return {
    path,
    title: (s && s.title) || '',
    tags: acc.tags,
    nodes: acc.nodes,
    textLen: acc.textLen,
    dialogOpen: !!(s && s.dialogOpen),
  };
}

/**
 * 相似度（06 `similarity()` 的逐式移植，仅特征来源不同；返回 [0,1]）。
 */
export function similarity(a: StructFingerprint | null, b: StructFingerprint | null): number {
  if (!a || !b) return 0;
  if (a.path !== b.path) return 0; // 路径不同 = 不同页面，不去重（06 冻结口径保持；只防误并、永不强并）
  if (a.dialogOpen !== b.dialogOpen) return 0; // 09 定案适配②：弹窗开合异态 = 不同业务状态
  const keys = new Set([...Object.keys(a.tags), ...Object.keys(b.tags)]);
  let dot = 0;
  let na = 0;
  let nb = 0;
  keys.forEach((k) => {
    const x = a.tags[k] || 0;
    const y = b.tags[k] || 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  });
  const cos = na && nb ? dot / Math.sqrt(na * nb) : 0;
  let score = cos;
  if (a.title !== b.title) score *= 0.85;
  // 09 定案适配①：双方均为 0 =「无差异」取中性值 1（画布型页面 nodes/textLen 可为 0）
  const nodeRatio = a.nodes || b.nodes ? Math.min(a.nodes, b.nodes) / Math.max(1, Math.max(a.nodes, b.nodes)) : 1;
  const txtRatio = a.textLen || b.textLen ? Math.min(a.textLen, b.textLen) / Math.max(1, Math.max(a.textLen, b.textLen)) : 1;
  score *= 0.5 + 0.25 * nodeRatio + 0.25 * txtRatio;
  return Math.max(0, Math.min(1, score));
}
