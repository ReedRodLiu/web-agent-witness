/**
 * paths.ts — 仓库根目录与输出根目录解析
 *
 * 输出根（schema-v0.1 §1）：默认 `<repoRoot>/out`；一次 Session = 一个 run 目录。
 * 可用 `--out <dir>` 参数或 `AC_OUT` 环境变量覆盖（测试与多盘位场景）。
 */
import path from 'path';

/** 仓库根目录（编译产物位于 dist/src|dist/tests，从 dist/src/<file>.js 向上两级）。 */
export function repoRoot(): string {
  return path.resolve(__dirname, '..', '..');
}

export function resolveOutRoot(explicit?: string): string {
  const cand = explicit || process.env.AC_OUT || '';
  if (cand) return path.resolve(cand);
  return path.join(repoRoot(), 'out');
}
