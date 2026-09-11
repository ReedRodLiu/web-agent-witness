/**
 * manifest.ts — manifest.json（schema-v0.1 §1：元数据单一落点，F1）
 *
 * capture 启动时创建、收尾时 finalize；organize / export 各阶段回写自身状态（additive）。
 * 阶段字段（capture/organize/export）浅合并，避免后写阶段覆盖先写阶段。
 * 注意：manifest 会被出包子进程复制进外发包 —— 任何写入都不得携带宿主绝对路径。
 */
import fs from 'fs';
import path from 'path';

export interface Manifest {
  v: number;
  kind: string;
  schema: string;
  runId: string;
  [key: string]: unknown;
}

const STAGE_KEYS = ['capture', 'organize', 'export'] as const;

export function manifestPath(runDir: string): string {
  return path.join(runDir, 'manifest.json');
}

export function readManifest(runDir: string): Manifest | null {
  try {
    return JSON.parse(fs.readFileSync(manifestPath(runDir), 'utf8')) as Manifest;
  } catch {
    return null;
  }
}

/** 原子化「读-改-写」：patch 顶层字段；阶段字段做浅合并。 */
export function updateManifest(runDir: string, patch: Record<string, unknown>): Manifest {
  const m = readManifest(runDir) ?? ({} as Manifest);
  for (const key of STAGE_KEYS) {
    if (patch[key] && m[key]) {
      patch[key] = Object.assign({}, m[key], patch[key]);
    }
  }
  const next = Object.assign(m, patch) as Manifest;
  next.updatedAt = Date.now();
  fs.writeFileSync(manifestPath(runDir), JSON.stringify(next, null, 1), 'utf8');
  return next;
}

export function createManifest(runDir: string, fields: Record<string, unknown>): Manifest {
  if (fs.existsSync(manifestPath(runDir))) return readManifest(runDir) as Manifest;
  const m = Object.assign(
    {
      v: 1,
      kind: 'session-manifest',
      schema: 'docs/schema-v0.1.md §1（元数据单一落点）',
      runId: path.basename(runDir),
    },
    fields,
    { createdAt: Date.now(), updatedAt: Date.now() },
  ) as Manifest;
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(manifestPath(runDir), JSON.stringify(m, null, 1), 'utf8');
  return m;
}
