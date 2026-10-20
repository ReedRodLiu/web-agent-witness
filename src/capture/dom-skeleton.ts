/**
 * capture/dom-skeleton.ts — DOM 骨架 `dom-skeleton/v1`（票 #65；#61 / ADR-0008 §3.2）
 *
 * 目的：让 B 类证据包自包含「结构 / class / 布局」事实，支撑外部复核与复刻；**不把原始 HTML、
 * 文本、脚本、输入值或 URL 凭据放进 B 类包**。
 *
 * 保留：`tag/id/class/role/type/rect`、内联 `style` 白名单、`attrs`（`data-v-*` / `aria-hidden` /
 * 已脱敏的 `href/src/action/formaction`）、`children` 文档序。
 * 移除：文本节点、注释、`script/style` 内容、`value/checked/selected/disabled`、`on*`、
 * URL 属性的 query 凭据值（保留 origin/path）、`data-*`（除 data-v-*）、`aria-label/title/alt/
 * placeholder`、`srcdoc/srcset/poster`、Shadow DOM（登记 `shadowDomOmitted`）。
 *
 * 上限：2 MB/frame、10 MB/run；超限按文档序截断并设 `truncated:true` / `droppedNodes:N`。
 * 跨域 frame 由 Playwright `frame.evaluate` 读取；求值失败登记 `status:"blocked"`，不猜、不抛。
 */
import fs from 'fs';
import path from 'path';
import type { Frame, Page } from 'playwright';
import { sanitizeUrlValue } from './dom-redact';
import { withTimeout } from './timeout';

export const DOM_SKELETON_LIMITS = {
  /** 2 MB/frame（#61 §2.2）。 */
  maxFrameBytes: 2 * 1024 * 1024,
  /** 10 MB/run（由 SnapshotCapture 累计执行）。 */
  maxRunBytes: 10 * 1024 * 1024,
  /** 页内兜底：避免超大 DOM 把 evaluate 变成无界工作（非 ticket 冻结值）。 */
  maxNodes: 20000,
} as const;

export interface SkeletonNode {
  tag: string;
  id: string;
  class: string[];
  role: string | null;
  type: string | null;
  rect: [number, number, number, number];
  style: Record<string, string>;
  attrs: Record<string, string>;
  children: SkeletonNode[];
}

export interface SkeletonFrameDoc {
  schema: 'dom-skeleton/v1';
  runId: string;
  snapId: string;
  pageRef: string;
  frameRef: string;
  url: string;
  viewport: { width: number; height: number; dpr: number };
  root: SkeletonNode | null;
  nodeCount: number;
  truncated: boolean;
  droppedNodes: number;
  shadowDomOmitted: boolean;
}

export interface SkeletonFrameResult {
  frameRef: string;
  url: string;
  status: 'captured' | 'blocked';
  /** 写入文件时 = `<frameRef>.json`；blocked/run-cap 时为 null。 */
  file: string | null;
  bytes: number;
  nodeCount: number;
  truncated: boolean;
  droppedNodes: number;
  error?: string;
  doc?: SkeletonFrameDoc;
}

export interface SkeletonIndexDoc {
  schema: 'dom-skeleton-index/v1';
  runId: string;
  snapId: string;
  pageRef: string;
  url: string;
  viewport: { width: number; height: number; dpr: number };
  frames: Array<{
    frameRef: string;
    url: string;
    status: 'captured' | 'blocked';
    file: string | null;
    bytes: number;
    nodeCount: number;
    truncated: boolean;
    droppedNodes: number;
    error?: string;
  }>;
  bytes: number;
  truncated: boolean;
}

export interface SkeletonCaptureResult {
  index: SkeletonIndexDoc;
  frames: SkeletonFrameResult[];
  bytes: number;
  truncated: boolean;
}

/** 页内自包含 walker（只读；不引用外部作用域）。 */
export function domSkeletonWalkerFn(P: { maxNodes: number }): {
  root: SkeletonNode | null;
  nodeCount: number;
  truncated: boolean;
  shadowDomOmitted: boolean;
  viewport: { width: number; height: number; dpr: number };
} {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const w = globalThis as any;
  const doc: any = w.document;
  let count = 0;
  let truncated = false;
  let shadowDomOmitted = false;

  const STYLE_ALLOW = [
    'display', 'position', 'flex', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items',
    'align-content', 'gap', 'grid', 'grid-template-columns', 'grid-template-rows',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'width', 'height',
    'color', 'background', 'background-color', 'background-image',
    'border', 'border-width', 'border-style', 'border-color', 'border-radius',
    'box-shadow', 'opacity', 'transform', 'z-index',
    'font', 'font-family', 'font-size', 'font-weight', 'font-style',
  ];
  const SKIP_TAGS: any = {
    script: 1, style: 1, noscript: 1, template: 1, head: 1, link: 1, meta: 1, base: 1, title: 1,
  };
  const URL_ATTRS: any = { href: 1, src: 1, action: 1, formaction: 1 };

  function walk(el: any, depth: number): SkeletonNode | null {
    if (!el || el.nodeType !== 1) return null;
    if (count >= P.maxNodes) {
      truncated = true;
      return null;
    }
    const tag = String(el.tagName || '').toLowerCase();
    if (!tag || SKIP_TAGS[tag]) return null;
    count++;
    if (el.shadowRoot) shadowDomOmitted = true;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0 };
    const style: Record<string, string> = {};
    try {
      const inline = el.style;
      for (const prop of STYLE_ALLOW) {
        const v = inline && inline.getPropertyValue ? inline.getPropertyValue(prop) : '';
        if (v) style[prop] = String(v);
      }
    } catch {
      /* 单节点样式读取失败不阻断结构 */
    }
    const attrs: Record<string, string> = {};
    try {
      for (const a of Array.from(el.attributes || []) as any[]) {
        const name = String(a.name || '').toLowerCase();
        if (name.startsWith('data-v-') || name === 'aria-hidden' || URL_ATTRS[name]) attrs[name] = String(a.value ?? '');
      }
    } catch {
      /* ignore */
    }
    const node: SkeletonNode = {
      tag,
      id: String(el.id || ''),
      class: Array.from(el.classList || []).map((c: any) => String(c)),
      role: el.getAttribute ? el.getAttribute('role') : null,
      type: el.getAttribute ? el.getAttribute('type') : null,
      rect: [Math.round(r.x || 0), Math.round(r.y || 0), Math.round(r.width || 0), Math.round(r.height || 0)],
      style,
      attrs,
      children: [],
    };
    if (depth >= 512) {
      truncated = true;
      return node;
    }
    const kids = Array.from(el.children || []) as any[];
    for (const c of kids) {
      const n = walk(c, depth + 1);
      if (n) node.children.push(n);
    }
    return node;
  }

  const root = doc && doc.body ? walk(doc.body, 0) : null;
  return {
    root,
    nodeCount: count,
    truncated,
    shadowDomOmitted,
    viewport: {
      width: Math.round(w.innerWidth || 0),
      height: Math.round(w.innerHeight || 0),
      dpr: Number(w.devicePixelRatio || 1),
    },
  };
}

function collectNodes(root: SkeletonNode | null): SkeletonNode[] {
  const out: SkeletonNode[] = [];
  const walk = (n: SkeletonNode | null): void => {
    if (!n) return;
    out.push(n);
    for (const c of n.children) walk(c);
  };
  walk(root);
  return out;
}

function pruneToPrefix(root: SkeletonNode | null, keep: number): SkeletonNode | null {
  if (!root) return null;
  let i = 0;
  const walk = (n: SkeletonNode): SkeletonNode | null => {
    if (i >= keep) {
      i++;
      return null;
    }
    i++;
    n.children = n.children.map(walk).filter((x): x is SkeletonNode => x != null);
    return n;
  };
  return walk(root);
}

/** 按文档序截断骨架，直到 JSON 字节数 ≤ 上限；返回最终字节数。 */
export function truncateSkeletonDoc(doc: SkeletonFrameDoc, maxBytes = DOM_SKELETON_LIMITS.maxFrameBytes): number {
  let bytes = Buffer.byteLength(JSON.stringify(doc, null, 1), 'utf8');
  if (bytes <= maxBytes) return bytes;
  const all = collectNodes(doc.root);
  const total = all.length;
  let keep = Math.max(1, Math.floor(total * 0.75));
  while (bytes > maxBytes && doc.root && keep < total) {
    doc.root = pruneToPrefix(doc.root, keep);
    doc.truncated = true;
    doc.droppedNodes = total - keep;
    doc.nodeCount = collectNodes(doc.root).length;
    bytes = Buffer.byteLength(JSON.stringify(doc, null, 1), 'utf8');
    if (keep <= 1) break;
    keep = Math.max(1, Math.floor(keep * 0.75));
  }
  return bytes;
}

/** 内联 style 中的 `url(...)` 统一走 capture-time URL 引擎（跨域 base 用 frame URL）。 */
export function sanitizeSkeletonUrls(doc: SkeletonFrameDoc, sanitizeUrl: (u: string) => string): number {
  let hits = 0;
  const walk = (n: SkeletonNode | null): void => {
    if (!n) return;
    for (const [prop, value] of Object.entries(n.style)) {
      let changed = false;
      const next = String(value).replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (whole, quote: string, raw: string) => {
        const sanitized = sanitizeUrlValue(raw, doc.url, sanitizeUrl);
        if (sanitized == null) return whole;
        changed = true;
        return 'url(' + (quote || '"') + sanitized + (quote || '"') + ')';
      });
      if (changed) {
        n.style[prop] = next;
        hits++;
      }
    }
    for (const attr of ['href', 'src', 'action', 'formaction']) {
      const raw = n.attrs[attr];
      if (typeof raw !== 'string' || !raw) continue;
      const sanitized = sanitizeUrlValue(raw, doc.url, sanitizeUrl);
      if (sanitized == null) continue;
      n.attrs[attr] = sanitized;
      hits++;
    }
    for (const c of n.children) walk(c);
  };
  walk(doc.root);
  return hits;
}

export interface CaptureSkeletonOptions {
  runId: string;
  snapId: string;
  pageRef: string;
  sanitizeUrl?: (u: string) => string;
  maxFrameBytes?: number;
  maxNodes?: number;
  /** 单 frame 求值上限（缺省 5000ms）；超时登记 blocked，不阻塞快照/收尾。 */
  frameTimeoutMs?: number;
  onWarn?: (message: string) => void;
}


/**
 * 采集一个页面的全部 frame 骨架。**不抛错**：单 frame 失败登记 blocked 后继续。
 * 返回的 frames 尚未写盘（写盘与 run 级预算由调用方处理）。
 */
export async function capturePageSkeleton(page: Page, opts: CaptureSkeletonOptions): Promise<SkeletonCaptureResult> {
  const warn = opts.onWarn ?? (() => {});
  const maxFrameBytes = opts.maxFrameBytes ?? DOM_SKELETON_LIMITS.maxFrameBytes;
  const maxNodes = opts.maxNodes ?? DOM_SKELETON_LIMITS.maxNodes;
  let main: Frame | null = null;
  try {
    main = page.mainFrame();
  } catch (e) {
    warn('[dom-skeleton] page.mainFrame() 失败：' + String((e as Error)?.message ?? e));
  }
  const frames: Frame[] = [];
  if (main) frames.push(main);
  try {
    for (const f of page.frames()) if (f !== main) frames.push(f);
  } catch (e) {
    warn('[dom-skeleton] page.frames() 失败（仅保留主 frame）：' + String((e as Error)?.message ?? e));
  }
  const pageUrl = (() => {
    try {
      return page.url() || '';
    } catch {
      return '';
    }
  })();

  const out: SkeletonFrameResult[] = [];
  let viewport = { width: 0, height: 0, dpr: 1 };
  for (let fi = 0; fi < frames.length; fi++) {
    const frame = frames[fi];
    const frameRef = 'f' + fi;
    let rawUrl = '';
    try {
      rawUrl = frame.url() || '';
    } catch {
      rawUrl = '';
    }
    const url = opts.sanitizeUrl ? opts.sanitizeUrl(rawUrl) : rawUrl;
    if (/^(edge|chrome|devtools|chrome-extension|edge-extension|view-source):/i.test(rawUrl)) {
      out.push({
        frameRef, url, status: 'blocked', file: null, bytes: 0, nodeCount: 0, truncated: false, droppedNodes: 0,
        error: 'browser-internal-frame',
      });
      continue;
    }
    try {
      const probe = (await withTimeout(
        frame.evaluate(domSkeletonWalkerFn, { maxNodes }),
        opts.frameTimeoutMs ?? 5000,
        'dom-skeleton frame.evaluate',
      )) as {
        root: SkeletonNode | null;
        nodeCount: number;
        truncated: boolean;
        shadowDomOmitted: boolean;
        viewport: { width: number; height: number; dpr: number };
      };
      if (fi === 0) viewport = probe.viewport ?? viewport;
      const doc: SkeletonFrameDoc = {
        schema: 'dom-skeleton/v1',
        runId: opts.runId,
        snapId: opts.snapId,
        pageRef: opts.pageRef,
        frameRef,
        url,
        viewport: probe.viewport ?? { width: 0, height: 0, dpr: 1 },
        root: probe.root,
        nodeCount: probe.nodeCount,
        truncated: probe.truncated,
        droppedNodes: 0,
        shadowDomOmitted: probe.shadowDomOmitted,
      };
      if (opts.sanitizeUrl) sanitizeSkeletonUrls(doc, opts.sanitizeUrl);
      const bytes = truncateSkeletonDoc(doc, maxFrameBytes);
      out.push({
        frameRef,
        url,
        status: 'captured',
        file: frameRef + '.json',
        bytes,
        nodeCount: doc.nodeCount,
        truncated: doc.truncated,
        droppedNodes: doc.droppedNodes,
        doc,
      });
    } catch (e) {
      out.push({
        frameRef,
        url,
        status: 'blocked',
        file: null,
        bytes: 0,
        nodeCount: 0,
        truncated: false,
        droppedNodes: 0,
        error: String((e as Error)?.message ?? e).slice(0, 200),
      });
    }
  }

  const framesIndex = out.map((f) => ({
    frameRef: f.frameRef,
    url: f.url,
    status: f.status,
    file: f.file,
    bytes: f.bytes,
    nodeCount: f.nodeCount,
    truncated: f.truncated,
    droppedNodes: f.droppedNodes,
    ...(f.error ? { error: f.error } : {}),
  }));
  const index: SkeletonIndexDoc = {
    schema: 'dom-skeleton-index/v1',
    runId: opts.runId,
    snapId: opts.snapId,
    pageRef: opts.pageRef,
    url: opts.sanitizeUrl ? opts.sanitizeUrl(pageUrl) : pageUrl,
    viewport,
    frames: framesIndex,
    bytes: out.reduce((n, f) => n + (f.status === 'captured' ? f.bytes : 0), 0),
    truncated: out.some((f) => f.truncated),
  };
  return { index, frames: out, bytes: index.bytes, truncated: index.truncated };
}

/**
 * 写一个快照骨架目录（`raw/blobs/dom-skeleton/<snapId>/`）。
 * 返回 index 实际落盘字节（含 index.json）。
 */
function buildSkeletonIndex(capture: SkeletonCaptureResult): { index: SkeletonIndexDoc; indexBytes: Buffer; dataBytes: number } {
  let dataBytes = 0;
  for (const f of capture.frames) {
    if (!f.doc || !f.file) continue;
    const buf = Buffer.from(JSON.stringify(f.doc, null, 1) + '\n', 'utf8');
    f.bytes = buf.length;
    dataBytes += buf.length;
  }
  const index: SkeletonIndexDoc = {
    ...capture.index,
    frames: capture.frames.map((f) => ({
      frameRef: f.frameRef,
      url: f.url,
      status: f.status,
      file: f.file,
      bytes: f.bytes,
      nodeCount: f.nodeCount,
      truncated: f.truncated,
      droppedNodes: f.droppedNodes,
      ...(f.error ? { error: f.error } : {}),
    })),
    bytes: dataBytes,
  };
  return { index, indexBytes: Buffer.from(JSON.stringify(index, null, 1) + '\n', 'utf8'), dataBytes };
}

/** 按实际落盘形态（pretty JSON + index）计算一个快照骨架的字节数。 */
export function skeletonCaptureBytes(capture: SkeletonCaptureResult): number {
  const b = buildSkeletonIndex(capture);
  return b.dataBytes + b.indexBytes.length;
}

/**
 * run 级 10MB 预算：按文档序丢弃（截断）后续 frame，而非整快照跳过。
 * 返回实际字节数；不可再容纳时返回 > maxBytes（调用方按 skipped 登记）。
 */
export function trimSkeletonCapture(capture: SkeletonCaptureResult, maxBytes: number): number {
  let bytes = skeletonCaptureBytes(capture);
  while (bytes > maxBytes) {
    const last = [...capture.frames].reverse().find((f) => f.doc && f.file);
    if (!last) break;
    last.doc = undefined;
    last.file = null;
    last.status = 'blocked';
    last.error = 'run-cap';
    last.truncated = true;
    last.bytes = 0;
    capture.truncated = true;
    capture.index.truncated = true;
    bytes = skeletonCaptureBytes(capture);
  }
  return bytes;
}

export function writeSkeletonSnapshot(
  rawDir: string,
  capture: SkeletonCaptureResult,
): { dir: string; indexFile: string; bytes: number } {
  const dir = path.join(rawDir, 'blobs', 'dom-skeleton', capture.index.snapId);
  fs.mkdirSync(dir, { recursive: true });
  const built = buildSkeletonIndex(capture);
  let bytes = 0;
  for (const f of capture.frames) {
    if (!f.doc || !f.file) continue;
    const buf = Buffer.from(JSON.stringify(f.doc, null, 1) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, f.file), buf);
    bytes += buf.length;
  }
  fs.writeFileSync(path.join(dir, 'index.json'), built.indexBytes);
  bytes += built.indexBytes.length;
  return { dir, indexFile: 'blobs/dom-skeleton/' + capture.index.snapId + '/index.json', bytes };
}
