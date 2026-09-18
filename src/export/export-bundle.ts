/**
 * export-bundle.ts — 出包子进程（工单01 最小版）
 *
 * 职责（spec §4 / 工单01 checklist ⑥）：
 *  - 产出**外发包目录** `bundle/`（自包含副本：manifest + analysis/）；
 *  - 完成后自动打开产出文件夹并打印中文分步提示。
 *
 * 本票最小集取舍（完整外发包机制留给后续票，seam 已留）：
 *  - zip 容器（工单16/18）、证据包 self-contained（ADR-0003 / 工单14）、脱敏三件（工单10/15）、
 *    包内核验 verify-lite（工单14）→ 后续票接入。本票只做「目录级自包含副本」这一最小闭环，
 *    以便业务人员能直接打开 `bundle/` 看 `analysis/index.json`。
 *
 * 硬约束：凡进包文字不含宿主绝对路径（manifest 副本写入前清洗掉仓库根绝对路径，防御性保证）。
 */
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { repoRoot } from '../paths';

export interface ExportResult {
  bundleDir: string;
  files: string[];
}

function resolveRunDir(arg: string | undefined): string | null {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(repoRoot(), 'out', arg);
  return fs.existsSync(p) ? p : null;
}

function copyDir(src: string, dst: string): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function openDir(dir: string): void {
  try {
    if (process.platform === 'win32') {
      spawn('explorer.exe', [dir], { stdio: 'ignore', detached: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [dir], { stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [dir], { stdio: 'ignore' }).unref();
    }
  } catch { /* 打开失败不阻塞 */ }
}

/** 防御性清洗：去掉 JSON 文本里出现的仓库根绝对路径（宿主路径不应进包）。 */
function sanitizeHostPaths(text: string): string {
  const root = repoRoot();
  return text.split(root).join(''); // 命中即剔除绝对路径前缀
}

/**
 * **B 类权威脱敏 URL 的读取**（ADR-0005 §2.3 / HITL 指令第九节）。
 *
 * 背景（S0 plaintext escape）：`manifest.json` 是原样复制的 A 类元数据文件，其
 * `targetUrl` 存的是**采集期原值**（可能含 query secret 与可识别内网 URL 信息）。
 * 出包时把它整份拷进 `bundle/` → raw target URL 明文进入外发包，而 `analysis/`
 * 侧早有正式代理/脱敏后的等价表示（`index.overview.targetUrl` 由 `redactDoc` pass 处理）。
 *
 * 修法：**复用 B 类已有的 authoritative redacted/proxied 表示**，不在 exportBundle
 * 再造第三套 URL redaction（否则同一值两处口径，必然漂移）。
 */
function authoritativeTargetUrl(bundleDir: string): string | null {
  const idx = path.join(bundleDir, 'analysis', 'index.json');
  try {
    const doc = JSON.parse(fs.readFileSync(idx, 'utf8')) as { overview?: { targetUrl?: unknown } };
    const u = doc?.overview?.targetUrl;
    return typeof u === 'string' && u ? u : null;
  } catch {
    return null; // index 不可读/无该字段：保守不动 manifest（宁缺勿造）
  }
}

/**
 * manifest 副本的**外发面清洗**（additive）：
 *  ① 去掉宿主绝对路径（既有防御）；
 *  ② 把 `targetUrl` 替换为 B 类 authoritative 脱敏表示——它是 raw 原值的**等价物**，
 *     保留「本档案采的是哪个站点」这一页面理解所需语义，但不含 query secret / 内网标识明文。
 * 其余字段一律原样（manifest 其余内容不含 B 类用户数据面）。
 */
function sanitizeManifestForBundle(bundleDir: string, raw: string): string {
  let out = sanitizeHostPaths(raw);
  const redactedUrl = authoritativeTargetUrl(bundleDir);
  if (redactedUrl === null) return out;
  try {
    const m = JSON.parse(out) as Record<string, unknown>;
    if ('targetUrl' in m) {
      m.targetUrl = redactedUrl;
      out = JSON.stringify(m, null, 1);
    }
  } catch {
    /* parse 失败（异常 manifest）：保留纯文本清洗结果，不造更坏形态 */
  }
  return out;
}

export function exportBundle(runDir: string): ExportResult {
  const analysisDir = path.join(runDir, 'analysis');
  if (!fs.existsSync(path.join(analysisDir, 'index.json'))) {
    throw new Error('analysis/index.json 不存在（整理未成功？）—— 先执行: npm run organize -- ' + path.basename(runDir));
  }
  const bundleDir = path.join(runDir, 'bundle');
  fs.rmSync(bundleDir, { recursive: true, force: true });
  fs.mkdirSync(bundleDir, { recursive: true });

  // analysis/ 整目录复制（B 类自包含副本）
  copyDir(analysisDir, path.join(bundleDir, 'analysis'));

  // manifest 副本（清洗宿主绝对路径 + targetUrl 换 B 类权威脱敏表示后写入）
  const manifestSrc = path.join(runDir, 'manifest.json');
  if (fs.existsSync(manifestSrc)) {
    const raw = fs.readFileSync(manifestSrc, 'utf8');
    fs.writeFileSync(path.join(bundleDir, 'manifest.json'), sanitizeManifestForBundle(bundleDir, raw), 'utf8');
  }

  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of fs.readdirSync(d)) {
      const p = path.join(d, n);
      if (fs.statSync(p).isDirectory()) walk(p);
      else files.push(path.relative(bundleDir, p));
    }
  };
  walk(bundleDir);
  return { bundleDir, files };
}

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const runDir = resolveRunDir(arg);
  if (!runDir) {
    console.error('[出包] 找不到 run：' + (arg ?? '(未提供)'));
    console.error('[出包] 用法: npm run export -- <runId>');
    process.exit(2);
  }
  const runId = path.basename(runDir);
  const t0 = Date.now();
  try {
    console.log('[出包] 正在生成外发包目录…');
    const res = exportBundle(runDir);
    // manifest 回写导出状态（additive；不含绝对路径）
    const manifestPath = path.join(runDir, 'manifest.json');
    if (fs.existsSync(manifestPath)) {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      m.export = m.export || {};
      m.export.status = 'ok';
      m.export.durationMs = Date.now() - t0;
      m.export.bundle = 'bundle/';
      m.export.bundleFiles = res.files.length;
      m.updatedAt = Date.now();
      fs.writeFileSync(manifestPath, JSON.stringify(m, null, 1), 'utf8');
    }
    console.log('[出包] 外发包目录已生成：' + res.bundleDir);
    console.log('[出包] 含 ' + res.files.length + ' 个文件（manifest + analysis/ 副本）。');
    console.log('[出包] 正在打开产出文件夹…');
    console.log('--------------------------------------------------------------');
    console.log(' 外发包目录：' + res.bundleDir);
    console.log(' 可直接打开：' + path.join(res.bundleDir, 'analysis', 'index.json'));
    console.log('--------------------------------------------------------------');
    openDir(res.bundleDir);
  } catch (err) {
    const msg = (err && (err as Error).message) || String(err);
    console.error('[出包] 失败：' + msg);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}
