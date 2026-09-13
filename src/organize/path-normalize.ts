/**
 * organize/path-normalize.ts — 工单 11 定案：01/07 定位路径方言归一（V1 实现侧统一，唯一实现）
 *
 * 定案来源（schema CHANGELOG 工单 11 追记 ④；实现侧只此一份——票 17 coverage 与票 16 证据包
 * 的对齐链都从本模块导入，不得复制第二份归一实现）：
 *   - 01 `action.target.path`（capture 票 03）：**子先父后**、` < ` 分隔、id 段带 class、≤5 层、
 *     遇 id 截断；歧义段带 `:nth-of-type(k)`（稳定化轮在采集侧落地）。
 *   - 07 `struct.path`（capture 票 06）：**父先子后**、`>` 分隔、段 = `tag` / `tag#id` /
 *     `tag:nth-of-type(N)`、无 class。
 *   - 对齐前统一：**倒序反转 → `:nth-of-type(N)` → `:nth(N)` → id 段去 class 后缀**。
 *     归一不改 01 冻结语义（采集侧产出不动）与 07 冻结格式（blobs 文件不动）——只在消费期拉平方言。
 *
 * 纯函数、确定性：同一输入恒得同一输出（无随机 / 无环境依赖）。
 */

/**
 * 归一一条定位路径（01 或 07 方言均可）为「父先子后、`>` 分隔、`:nth(N)`、id 段无 class」的统一形态。
 *  - 方向识别：含 ` < ` 分隔符（01 方言）→ 按段反转；否则原序保留（07 方言）。
 *  - `:nth-of-type(N)` 统一改写为 `:nth(N)`（两侧同改，不改变歧义消歧语义）。
 *  - id 段去 class 后缀：`tag#id.class1.class2` → `tag#id`（07 侧本无 class；01 侧拉平）。
 *  - 空输入返回空串；段内空白裁剪；`…>` 前缀（struct pathTrunc 标注）原样保留。
 */
export function normalizePath(raw: string): string {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  if (s.includes(' < ')) {
    s = s.split(' < ').reverse().join('>');
  }
  const segs = s.split('>').map((seg) => {
    let t = seg.trim();
    // ② nth 写法统一：:nth-of-type(N) → :nth(N)
    t = t.replace(/:nth-of-type\(\s*(\d+)\s*\)/gi, ':nth($1)');
    // ③ id 段去 class 后缀（tag#id.class… → tag#id）
    t = t.replace(/^([a-zA-Z][a-zA-Z0-9-]*)#([^.#>\s]+)(\.[^>#]*)?$/, '$1#$2');
    return t;
  });
  return segs.join('>');
}

/**
 * 末段 id 感知宽松等价（工单 11 五级链第 4 级：path 漂移时「宁缺勿错配」）：
 *  - 段数相同且非末段逐段全等；
 *  - 末段：两侧都带 `#id` → id 必须相同；都不带 id（tag / tag:nth）→ tag 相同即可；
 *    一侧带 id 一侧不带 → 不等价（不猜）。
 */
export function relaxedPathEq(a: string, b: string): boolean {
  const A = a.split('>');
  const B = b.split('>');
  if (A.length !== B.length) return false;
  for (let i = 0; i < A.length - 1; i++) {
    if (A[i] !== B[i]) return false;
  }
  const last = (seg: string): { tag: string; id: string | null } => {
    const tag = (seg.match(/^[a-zA-Z][a-zA-Z0-9-]*/) ?? [''])[0].toLowerCase();
    const id = (seg.match(/#([^.#>\s]+)/) ?? [])[1] ?? null;
    return { tag, id };
  };
  const x = last(A[A.length - 1]);
  const y = last(B[B.length - 1]);
  if (!x.tag || x.tag !== y.tag) return false;
  if (x.id && y.id) return x.id === y.id;
  return !x.id && !y.id;
}
