/**
 * bundle-clean.ts — 打包前三重保险 + 全局洁净扫描（票 18 外发包装配）
 *
 * 职责（spec §4「打包前三重保险」/ 安全负责人 bullet 43「包内不残留任何指向内网 raw 的路径
 * 字面量或宿主绝对路径」）：
 *  ① **归一化 / 路径字面量清洗**：把包内文本中出现的「宿主绝对路径」（仓库根 / run 目录 /
 *     输出根 / 用户主目录）剔除为相对形式——这是既有的 `sanitizeHostPaths` 的扩展版，把「已知根」
 *     统一清洗，避免任何机器专属目录结构外泄。
 *  ② **全局扫描**：出包后对整包做字节级扫描，断言两类命中 = 0：
 *      - 宿主绝对路径（已知根 / 驱动盘符 `X:\` / `/Users/`/`/home/`）；
 *      - A 类 raw 路径字面量——即**真实可用**的 raw 引用（`raw/<字母数字段>` 形态，如
 *        `raw/timeline.ndjson`、`raw\blobs\...`、`../raw/...`），**严格区分描述性提及**
 *        （中文叙述里的「（raw/）」「raw/ 路径」因斜杠后不是 ASCII 段而不命中）。
 *
 * 硬约束：本模块**只清洗「已知根」**（机器专属、确定无业务含义），**不**改写任何脱敏结果、
 * **不**削弱既有 redaction——宿主路径清洗与 secret 脱敏是正交的两件事；raw 引用检测只「发现」
 * 不「改写」（发现即告警，交由门禁判定），避免误伤证据包内 legit 的相对引用。
 *
 * 确定性：纯字符串/正则，无时间/随机依赖。
 */
import fs from 'node:fs';
import path from 'node:path';

export interface ScanFindings {
  /** 宿主绝对路径命中数（已知根 + 驱动盘符 + /Users/ + /home/）。 */
  hostAbsolutePath: number;
  /** A 类 raw 路径字面量（真实引用形态）命中数。 */
  rawPathLiteral: number;
  /** 总命中数 = 两者之和。 */
  total: number;
  /** 至多若干命中样本（用于中文告警，避免把整包内容打印出来）。 */
  samples: string[];
}

/** 真实可用的 raw 引用形态：`raw/` 后紧跟 ASCII 字母/数字/下划线段（区分中文叙述里的描述性 `（raw/）`）。 */
const RAW_PATH_RE = /raw[/\\][A-Za-z0-9_][A-Za-z0-9_.\-]*/g;
/** 通用宿主绝对路径（驱动盘符）；用负向回顾避免把 `https://` 里的 `s:/` 误判为盘符。
 *  已知根走精确 includes，不在此列。 */
const GENERIC_HOST_RE = /(?<![\w/])[A-Za-z]:[\\/][^"'\s]*/g;
const GENERIC_UNIX_RE = /(?:\/Users\/|\/home\/)[^\s"']*/g;

function normalizeRoot(root: string): string {
  // 同时匹配反斜杠与正斜杠两种分隔形态，避免 `D:\x` 与 `D:/x` 漏判。
  return root.replace(/[\\/]+/g, '[\\\\/]+');
}

function buildKnownRootRegex(roots: string[]): RegExp {
  const alts = roots
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => normalizeRoot(r));
  if (alts.length === 0) return /$^/; // 永不命中
  return new RegExp(alts.join('|'), 'g');
}

/** 统计单个文本片段的泄漏命中（已知根走精确 includes，避免正则转义误差）。 */
export function scanTextForLeakage(text: string, knownRoots: string[]): ScanFindings {
  const roots = knownRoots.map((r) => r.trim()).filter(Boolean);
  let hostAbsolutePath = 0;
  const samples: string[] = [];
  const addSample = (s: string): void => {
    if (samples.length < 8) samples.push(s.slice(0, 80));
  };

  // ① 已知根：精确 includes（正斜杠形态一并查），命中即计数 + 采样。
  for (const root of roots) {
    const forms = new Set([root, root.replace(/[\\/]+/g, '/'), root.replace(/[\\/]+/g, '\\')]);
    for (const form of forms) {
      if (!form) continue;
      let idx = text.indexOf(form);
      while (idx >= 0) {
        hostAbsolutePath++;
        addSample(form);
        idx = text.indexOf(form, idx + form.length);
      }
    }
  }

  // ② 通用宿主绝对路径（驱动盘符 / /Users/ / /home/）。
  for (const re of [GENERIC_HOST_RE, GENERIC_UNIX_RE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      // 排除双协议 URL（https:// 已被 [\\/] 要求反斜杠排除；此处 forward 的 /Users//home/ 也排除 http 前缀）
      if (/https?:\/\//.test(m[0])) continue;
      hostAbsolutePath++;
      addSample(m[0]);
    }
  }

  // ③ A 类 raw 路径字面量（真实引用形态）。
  let rawPathLiteral = 0;
  RAW_PATH_RE.lastIndex = 0;
  let rm: RegExpExecArray | null;
  while ((rm = RAW_PATH_RE.exec(text)) !== null) {
    rawPathLiteral++;
    addSample(rm[0]);
  }

  return { hostAbsolutePath, rawPathLiteral, total: hostAbsolutePath + rawPathLiteral, samples };
}

/**
 * 路径字面量清洗：把文本中出现的「已知根」剔除为相对形式（三重保险之一）。
 * 不改写任何脱敏结果——只处理机器专属绝对路径前缀。
 */
export function cleanHostPaths(text: string, knownRoots: string[]): string {
  let out = text;
  for (const root of knownRoots.map((r) => r.trim()).filter(Boolean)) {
    const forms = [root, root.replace(/[\\/]+/g, '/'), root.replace(/[\\/]+/g, '\\')];
    for (const form of forms) {
      if (form) out = out.split(form).join('');
    }
  }
  return out;
}

/**
 * 扫描整个 bundle 目录（递归，文本按 utf8、二进制按 latin1，避免解码错误），聚合命中数。
 * 返回每文件明细与总量；二进制文件也纳入（虽几乎不可能命中 ASCII 形态，但「全局扫描命中=0」
 * 必须覆盖全部文件，不留盲区）。
 */
export function scanBundleDir(bundleDir: string, knownRoots: string[]): { findings: ScanFindings; perFile: Record<string, ScanFindings> } {
  const perFile: Record<string, ScanFindings> = {};
  const agg: ScanFindings = { hostAbsolutePath: 0, rawPathLiteral: 0, total: 0, samples: [] };
  const scanOne = (abs: string, rel: string): void => {
    const buf = fs.readFileSync(abs);
    const text = isTextLikely(buf) ? buf.toString('utf8') : buf.toString('latin1');
    const f = scanTextForLeakage(text, knownRoots);
    if (f.total > 0) {
      perFile[rel] = f;
      agg.hostAbsolutePath += f.hostAbsolutePath;
      agg.rawPathLiteral += f.rawPathLiteral;
      agg.samples.push(...f.samples);
    }
  };
  const walk = (d: string, base: string): void => {
    for (const name of fs.readdirSync(d)) {
      const abs = path.join(d, name);
      const st = fs.statSync(abs);
      if (st.isDirectory()) walk(abs, base);
      else if (st.isFile()) scanOne(abs, path.relative(base, abs));
    }
  };
  walk(bundleDir, bundleDir);
  agg.total = agg.hostAbsolutePath + agg.rawPathLiteral;
  agg.samples = agg.samples.slice(0, 8);
  return { findings: agg, perFile };
}

/** 粗略判断是否为文本文件（按前 512 字节是否含 NUL 与可打印比例）。 */
function isTextLikely(buf: Buffer): boolean {
  if (buf.length === 0) return true;
  const head = buf.subarray(0, Math.min(512, buf.length));
  if (head.includes(0)) return false;
  return true;
}
