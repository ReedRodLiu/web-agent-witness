/**
 * export-bundle.ts — 出包子进程（票 18：外发包装配与一键体验）
 *
 * 职责（spec §4 / 工单 21 定案 / 票 18 票面）：
 *  - 产出**外发包目录** `bundle/`（自包含副本：manifest + analysis/ 七清单 + 证据包）；
 *  - 产出**确定性 `.zip`**（transport，便于外发，字节级可复现）；
 *  - **打包前三重保险**：index / evidence 路径字面量归一化 + manifest 路径字面量清洗 + **全局洁净扫描**
 *    （宿主绝对路径 / A 类 raw 路径字面量命中 = 0，命中即中文告警）；
 *  - 为 `verify-report` 预留**诚实**槽位（不伪造，由票 19 的 verify:v1 产出）；
 *  - 完成后自动打开产出文件夹，并给业务人员**中文分步提示 + 每步耗时**。
 *
 * 硬约束：凡进包文字不含宿主绝对路径（已知根剔除）与 A 类 raw 路径字面量；本模块**只做路径字面量
 * 清洗 / 归一化**，**不**改动任何脱敏结果、**不**削弱票 15/16 的 redaction 与证据包契约。
 */
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { repoRoot } from '../paths';
import { scanBundleDir, cleanHostPaths, cleanRawPathLiterals, recompressPngForCleanScan, type ScanFindings } from './bundle-clean';
import { writeBundleZip } from './bundle-zip';

export interface ExportResult {
  bundleDir: string;
  files: string[];
  /** 确定性 zip 产物路径（transport）。 */
  zipPath: string;
  /** 全局洁净扫描结果（命中 = 0 为合格）。 */
  scan: ScanFindings;
  /** 是否降级产物（来自 analysis/index.json overview.degraded）。 */
  degraded: boolean;
  /** bundle 目录字节体积（不含 zip）。 */
  bundleBytes: number;
  /** 确定性 zip 字节体积（transport）。 */
  zipBytes: number;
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

/** 把「已知根」（仓库根 / run 目录 / 输出根 / 用户主目录）从文本中剔除为相对形式。 */
function knownRoots(runDir: string): string[] {
  const roots = [repoRoot(), runDir, path.join(repoRoot(), 'out')];
  try {
    // 仅在可用时纳入用户主目录，避免把 `~` 注入到扫描逻辑
    const home = require('node:os').homedir();
    if (typeof home === 'string' && home) roots.push(home);
  } catch { /* 忽略：无主目录环境不纳入 */ }
  return roots;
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
function readAndCleanText(file: string, roots: string[]): string {
  const raw = fs.readFileSync(file, 'utf8');
  return cleanHostPaths(raw, roots);
}

/**
 * manifest 副本的**外发面清洗**（additive）：
 *  ① 去掉宿主绝对路径（既有防御）；
 *  ② 把 `targetUrl` 替换为 B 类 authoritative 脱敏表示——它是 raw 原值的**等价物**，
 *     保留「本档案采的是哪个站点」这一页面理解所需语义，但不含 query secret / 内网标识明文。
 * 其余字段一律原样（manifest 其余内容不含 B 类用户数据面）。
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

function sanitizeManifestForBundle(bundleDir: string, raw: string, roots: string[]): string {
  let out = cleanHostPaths(raw, roots);
  const redactedUrl = authoritativeTargetUrl(bundleDir);
  if (redactedUrl !== null) {
    try {
      const m = JSON.parse(out) as Record<string, unknown>;
      if ('targetUrl' in m) {
        m.targetUrl = redactedUrl;
        out = JSON.stringify(m, null, 1);
      }
    } catch {
      /* parse 失败（异常 manifest）：保留纯文本清洗结果，不造更坏形态 */
    }
  }
  // A bundle does not contain raw/, so references to that private archive are unusable and must not escape.
  return cleanRawPathLiterals(out);
}

/** 为 verify-report 预留**诚实**槽位：不伪造核验报告，明确由票 19 产出。 */
function writeVerifyReportStub(bundleDir: string): void {
  const stub = {
    producedBy: 'ticket-18-export-bundle',
    status: 'not-produced',
    reservedFor: 'ticket-19-verify-v1',
    note:
      'verify-report 由票 19 的 verify:v1 机器核验总入口产出；本票（票 18 外发包装配）不伪造核验报告。' +
      'spec 要求「FAIL 也如实进包」由票 19 承载——届时其产物可覆盖本占位文件。',
  };
  fs.writeFileSync(path.join(bundleDir, 'verify-report.json'), JSON.stringify(stub, null, 1) + '\n', 'utf8');
}

/** 读取 analysis/index.json 的 overview.degraded（降级产物的真实标记）。 */
function readDegraded(analysisDir: string): boolean {
  try {
    const idx = JSON.parse(fs.readFileSync(path.join(analysisDir, 'index.json'), 'utf8')) as {
      overview?: { degraded?: unknown };
    };
    return idx?.overview?.degraded === true || idx?.overview?.degraded === 1;
  } catch {
    return false;
  }
}

function dirBytes(dir: string): number {
  let total = 0;
  const walk = (d: string): void => {
    for (const n of fs.readdirSync(d)) {
      const p = path.join(d, n);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) total += st.size;
    }
  };
  walk(dir);
  return total;
}

export function exportBundle(runDir: string): ExportResult {
  const analysisDir = path.join(runDir, 'analysis');
  if (!fs.existsSync(path.join(analysisDir, 'index.json'))) {
    throw new Error('analysis/index.json 不存在（整理未成功？）—— 先执行: npm run organize -- ' + path.basename(runDir));
  }
  const roots = knownRoots(runDir);

  // ---- 1) 复制 analysis/ 为 bundle/analysis（先原样复制）----
  const bundleDir = path.join(runDir, 'bundle');
  fs.rmSync(bundleDir, { recursive: true, force: true });
  fs.mkdirSync(bundleDir, { recursive: true });
  copyDir(analysisDir, path.join(bundleDir, 'analysis'));

  // 外发四件套之一：复制 run 级 manifest.json 为 bundle/manifest.json（一并做外发面清洗）。
  // 注意：bundle 内的 manifest **不得**携带本次 export 自指的 `export` 段——否则再次出包时
  // 会把上一轮回写的 export 元数据也带进包，破坏「同 run 两次出包字节一致」的确定性契约。
  const srcManifest = path.join(runDir, 'manifest.json');
  if (fs.existsSync(srcManifest)) {
    try {
      const m = JSON.parse(fs.readFileSync(srcManifest, 'utf8')) as Record<string, unknown>;
      // bundle 内的 manifest 只承载 run 自身元数据，剔除 export 自指段与 updatedAt 墙上时钟字段，
      // 否则再次出包会把上一轮回写的 export/updatedAt 带进包，破坏「同 run 两次出包字节一致」。
      delete m.export;
      delete m.updatedAt;
      fs.writeFileSync(path.join(bundleDir, 'manifest.json'), JSON.stringify(m, null, 1), 'utf8');
    } catch {
      fs.copyFileSync(srcManifest, path.join(bundleDir, 'manifest.json'));
    }
  }

  // ---- 2) 三重保险之一/二：index / evidence / manifest 路径字面量归一化 + 已知根清洗 ----
  // 遍历 bundle 内所有文本文件，对「已知根」做剔除（与脱敏正交，不改写 secret 处理）；
  // manifest 副本额外做 targetUrl 换 B 类权威脱敏表示。
  const t0clean = Date.now();
  const walkClean = (d: string): void => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walkClean(p);
      else if (st.isFile()) {
        const ext = path.extname(p).toLowerCase();
        const isText = ['.json', '.ndjson', '.md', '.txt', '.csv', '.xml'].includes(ext);
        if (p.endsWith(path.join('bundle', 'manifest.json'))) {
          const raw = fs.readFileSync(p, 'utf8');
          fs.writeFileSync(p, sanitizeManifestForBundle(bundleDir, raw, roots), 'utf8');
        } else if (isText) {
          fs.writeFileSync(p, readAndCleanText(p, roots), 'utf8');
        } else if (ext === '.png') {
          const original = fs.readFileSync(p);
          const cleanCandidate = recompressPngForCleanScan(original, roots);
          if (cleanCandidate !== original) fs.writeFileSync(p, cleanCandidate);
        }
      }
    }
  };
  walkClean(bundleDir);
  const cleanMs = Date.now() - t0clean;

  // ---- 3) 为 verify-report 预留诚实槽位（四件套之一，不伪造）----
  writeVerifyReportStub(bundleDir);

  // ---- 4) 三重保险之三：全局洁净扫描（宿主绝对路径 / A 类 raw 路径字面量命中 = 0）----
  const t0scan = Date.now();
  const { findings } = scanBundleDir(bundleDir, roots);
  const scanMs = Date.now() - t0scan;

  // ---- 5) 产出确定性 .zip（transport）----
  const t0zip = Date.now();
  const zipPath = path.join(runDir, 'bundle.zip');
  const { bytes: zipBytes, entryCount } = writeBundleZip(bundleDir, zipPath);
  const zipMs = Date.now() - t0zip;

  // ---- 6) 统计文件清单与体积 ----
  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of fs.readdirSync(d)) {
      const p = path.join(d, n);
      if (fs.statSync(p).isDirectory()) walk(p);
      else files.push(path.relative(bundleDir, p));
    }
  };
  walk(bundleDir);
  const bundleBytes = dirBytes(bundleDir);
  const degraded = readDegraded(analysisDir);

  // ---- 7) 回写 manifest.export（体积 / 降级 / 扫描 / zip 均可查）----
  const manifestPath = path.join(runDir, 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
      const exportMeta: Record<string, unknown> = (m.export as Record<string, unknown>) || {};
      Object.assign(exportMeta, {
        status: 'ok',
        bundle: 'bundle/',
        bundleFiles: files.length,
        bundleBytes,
        zip: 'bundle.zip',
        zipBytes,
        zipEntryCount: entryCount,
        degraded,
        cleanliness: {
          hostAbsolutePathHits: findings.hostAbsolutePath,
          rawPathLiteralHits: findings.rawPathLiteral,
          totalHits: findings.total,
          passed: findings.total === 0,
        },
        timingsMs: { clean: cleanMs, scan: scanMs, zip: zipMs },
      });
      m.export = exportMeta;
      m.updatedAt = Date.now();
      fs.writeFileSync(manifestPath, JSON.stringify(m, null, 1), 'utf8');
    } catch {
      /* manifest 回写失败不阻塞出包 */
    }
  }

  return { bundleDir, files, zipPath, scan: findings, degraded, bundleBytes, zipBytes };
}

// ------------------------------------------------------------------ 中文分步提示（业务友好）

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return bytes + ' 字节';
}

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const runDir = resolveRunDir(arg);
  if (!runDir) {
    console.error('【外发】未找到要打包的采集记录：' + (arg ?? '(未提供)'));
    console.error('【外发】用法：npm run export -- <采集记录ID>');
    process.exit(2);
  }
  const runId = path.basename(runDir);
  const t0 = Date.now();
  try {
    console.log('【外发】正在整理外发包内容（清洁路径、核验无内网信息外泄）…');
    const res = exportBundle(runDir);

    // 核验结果：命中 0 为合格；>0 出中文告警（不阻断交付，但如实告知）。
    if (res.scan.total === 0) {
      console.log('【外发】安全核验通过：包内未发现内网原始路径或本机目录信息（命中 0 处）。');
    } else {
      console.warn(
        '【外发·告警】安全核验发现 ' +
          res.scan.total +
          ' 处疑似内网/本机路径信息：宿主绝对路径 ' +
          res.scan.hostAbsolutePath +
          ' 处、原始档案路径 ' +
          res.scan.rawPathLiteral +
          ' 处。包已照常生成，请人工确认后再外发。',
      );
      if (res.scan.samples.length) {
        console.warn('【外发·告警】样例：' + res.scan.samples.slice(0, 5).join(' ； '));
      }
    }

    const verdict = res.degraded ? '（注意：本次为降级产物，仅反映已落盘记录，不代表完整操作过程）' : '';
    console.log('【外发】外发文件夹已生成：' + res.bundleDir);
    console.log('【外发】外发压缩包已生成：' + res.zipPath + '（' + fmtSize(res.zipBytes) + '），便于通过其他方式发送。');
    console.log('【外发】产物含 ' + res.files.length + ' 个文件（说明文档见 analysis/index.json）' + verdict);
    console.log('【外发】正在打开产物文件夹…');
    console.log('--------------------------------------------------------------');
    console.log(' 可直接打开的说明文档：' + path.join(res.bundleDir, 'analysis', 'index.json'));
    console.log(' 便于外发的压缩包：' + res.zipPath);
    console.log('--------------------------------------------------------------');
    openDir(res.bundleDir);
    console.log('【外发】全部完成，耗时 ' + (Date.now() - t0) + ' 毫秒。');
  } catch (err) {
    const msg = (err && (err as Error).message) || String(err);
    console.error('【外发】打包失败：' + msg);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}
