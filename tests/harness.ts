/**
 * tests/harness.ts — 票 03 真实浏览器测试的公共脚手架（**测试脚手架**，不 mock 被测模块 / 不 mock 内部实现）
 *
 * 提供三件事：
 *  ① **本地站点**：内联 http server，页面内容与响应头由测试给定；可起多个站点以构造**跨域** iframe；
 *  ② **记录接收桩**：用 `context.addInitScript` 在各 frame 的 document-start 装 `window.__acSend`，
 *     收集注入脚本「送出」的记录——这与 Node 侧 `context.exposeBinding('__acSend')`（CDP
 *     Runtime.addBinding 主通道）等价。断言对象 = **注入脚本的外部可观察输出**（票 01/02 已确立的接缝）；
 *  ③ **对比度计算**：WCAG 2.x 相对亮度公式，供悬浮控件对比度实测与「修复前 1.07:1」反向对照。
 */
import http from 'http';
import type { AddressInfo } from 'net';
import type { BrowserContext, Page } from 'playwright';

export interface RouteSpec {
  status?: number;
  type?: string;
  headers?: Record<string, string>;
  body: string;
}

export interface Site {
  base: string;
  close: () => void;
}

/** 起一个本地站点：routes 键为 pathname（'*' 兜底），值为页面内容。 */
export function startSite(routes: Record<string, RouteSpec | string>): Promise<Site> {
  const server = http.createServer((req, res) => {
    const path = (req.url || '/').split('?')[0];
    const spec = routes[path] ?? routes['*'];
    if (spec === undefined) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const r: RouteSpec = typeof spec === 'string' ? { body: spec } : spec;
    res.writeHead(r.status ?? 200, Object.assign({ 'Content-Type': r.type ?? 'text/html; charset=utf-8' }, r.headers ?? {}));
    res.end(r.body);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({ base: 'http://127.0.0.1:' + port, close: () => server.close() });
    });
  });
}

/** 注入脚本送出的记录（按 kind 取所需字段；其余内容字段原样透传）。 */
export interface SentRecord {
  kind: string;
  ts: number;
  tPerf?: number;
  frameDepth?: number;
  page?: { url?: string; title?: string };
  target?: Record<string, unknown>;
  valueLen?: number;
  key?: string;
  note?: string;
  ctxText?: string;
  clickCount?: number;
  mods?: string[];
  fields?: Array<Record<string, unknown>>;
  timeOrigin?: number;
  perfNow?: number;
  [k: string]: unknown;
}

export type FrameRecord = SentRecord & { fromFrame: string };

/**
 * 装 **Node 侧**记录接收桩（对应生产路径的 CDP binding 主通道，`context.exposeBinding('__acSend')`）。
 *
 * 与 `attachRecordSink`（页内数组）不同，本桩把记录累积在 **Node 进程内存**里——因此**跨文档导航
 * 也不丢记录**（页内数组会随导航重建）。每条记录标注来源 frame URL（binding 的 source 参数）。
 *
 * 这是 checklist①「12 类全量落线」的正确接缝：一次 run 的多次导航（登录 → 业务页 → 实验台 → 提交跳转）
 * 产生的记录必须聚在一起断言，不能只在最后一个 document 里读。
 */
export async function attachNodeSink(context: BrowserContext, sink: FrameRecord[]): Promise<void> {
  await context.exposeBinding('__acSend', (source, payload: unknown) => {
    let fromFrame = '';
    try {
      fromFrame = source.frame.url() || '';
    } catch {
      fromFrame = '';
    }
    const arr = Array.isArray(payload) ? payload : [payload];
    for (const r of arr) {
      sink.push(Object.assign({ fromFrame }, r as SentRecord) as FrameRecord);
    }
  });
}

/**
 * 装记录接收桩（对应生产路径的 CDP binding 主通道）。
 * **必须在注入被测脚本之前调用**——addInitScript 按加入顺序执行，桩先跑才能接住后续记录。
 */
export async function attachRecordSink(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const w = globalThis as unknown as { __acRec: unknown[]; __acSend: (r: unknown) => void };
    w.__acRec = [];
    w.__acSend = (r: unknown) => {
      w.__acRec.push(r);
    };
  });
}

/** 读出该 page 下**全部 frame**（含跨域 iframe）收到的记录，并标注来源 frame URL。 */
export async function readAllRecords(page: Page): Promise<FrameRecord[]> {
  const out: FrameRecord[] = [];
  for (const frame of page.frames()) {
    let recs: SentRecord[] = [];
    try {
      recs = await frame.evaluate(
        () => (globalThis as unknown as { __acRec?: SentRecord[] }).__acRec ?? [],
      );
    } catch {
      recs = [];
    }
    for (const r of recs) out.push(Object.assign({ fromFrame: frame.url() }, r));
  }
  return out;
}

/** 页内计算样式测量结果（用于悬浮控件对比度实测）。 */
export interface MeasuredStyles {
  selector: string;
  found: boolean;
  color: string;
  background: string;
  fontSize: string;
}

/**
 * 在真实页面内测量若干选择器的**计算样式**（color / background-color）。
 * 只读测量，不改动页面（除悬浮控件自身外）。
 */
export async function measureStyles(page: Page, selectors: string[]): Promise<MeasuredStyles[]> {
  return page.evaluate((sels: string[]) => {
    const w = globalThis as unknown as {
      document: { querySelector: (s: string) => unknown };
      getComputedStyle: (el: unknown) => { color: string; backgroundColor: string; fontSize: string };
    };
    return sels.map((sel) => {
      const el = w.document.querySelector(sel);
      if (!el) return { selector: sel, found: false, color: '', background: '', fontSize: '' };
      const cs = w.getComputedStyle(el);
      return { selector: sel, found: true, color: cs.color, background: cs.backgroundColor, fontSize: cs.fontSize };
    });
  }, selectors);
}

/** 解析 'rgb(r, g, b)' / 'rgba(r, g, b, a)' → [r,g,b,a]。 */
export function parseRgb(css: string): [number, number, number, number] | null {
  const m = /rgba?\(([^)]+)\)/.exec(css);
  if (!m) return null;
  const parts = m[1].split(',').map((s) => Number(s.trim()));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
}

function channelLum(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(rgb: [number, number, number, number]): number {
  return 0.2126 * channelLum(rgb[0]) + 0.7152 * channelLum(rgb[1]) + 0.0722 * channelLum(rgb[2]);
}

/** WCAG 2.x 对比度（同色号也可算：用于「修复前白字落近白底」的对照值）。 */
export function contrastRatio(fg: string, bg: string): number {
  const a = parseRgb(fg);
  const b = parseRgb(bg);
  if (!a || !b) return 0;
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** 十六进制色号 → 'rgb(...)'（便于与计算样式同口径比对）。 */
export function hexToRgb(hex: string): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 'rgb(' + r + ', ' + g + ', ' + b + ')';
}

/** 悬浮控件内的全部「承载文字」元素（对比度实测对象）。 */
export const FLOAT_TEXT_SELECTORS = [
  '#ac-float .ac-tab',
  '#ac-float .ac-bar',
  '#ac-float .ac-bar .ac-x',
  '#ac-float [data-act="note"]',
  '#ac-float [data-act="stop"]',
  '#ac-float textarea',
  '#ac-float .ac-ok',
  '#ac-float .ac-cancel',
  '#ac-float .ac-hint',
];

/** 04 路径归一（schema CHANGELOG 工单11 追记）：`a < b` 倒序反转 → `b > a`，还原为可 querySelector 的祖先路径。 */
export function pathToSelector(path: string): string {
  return path.split(' < ').reverse().join(' > ');
}
