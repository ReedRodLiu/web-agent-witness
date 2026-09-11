/**
 * run-id.ts — runId 生成（docs/schema-v0.1.md Q2 冻结口径）
 *
 * runId = `run-<UTC紧凑时间>-<4hex>`（如 run-2026-09-03T153000-8f3a）；
 * 同时作为档案根目录名（Windows 安全：不含冒号）。
 */
import crypto from 'crypto';

export function generateRunId(now: Date = new Date()): string {
  const iso = now.toISOString(); // 2026-09-11T00:30:45.123Z
  const compact = iso.slice(0, 10) + 'T' + iso.slice(11, 19).replace(/:/g, '');
  const hex = crypto.randomBytes(2).toString('hex');
  return `run-${compact}-${hex}`;
}

/** run 目录名 → runId（目录名即 runId，schema F1）。 */
export function runIdFromDirName(dirName: string): string {
  return dirName;
}
