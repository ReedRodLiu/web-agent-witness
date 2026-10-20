/**
 * replica-additive.test.ts — 票 #65 / ADR-0008 §3：资源元数据 + DOM 骨架 + raw DOM URL 脱敏
 *
 * 覆盖：
 *  ① 纯函数：DOM HTML URL 属性/`url(...)` 脱敏；骨架截断与 style URL 脱敏。
 *  ② 真实采集：`raw/meta/assets.json` 资源类型齐备、token 零明文、上限字段可读；
 *     `--also-dom-bundle` 产出 `dom-skeleton/v1`（无文本/输入值/脚本/URL 属性）；
 *     `--also-dom` 原始 HTML 的 `hwUserToken` 等被脱敏，计数落 `raw/meta/dom-redactions.json`。
 *  ③ 整理 + 外发自包含：`analysis/evidence/dom/` 可达，`verify:evidence` 的 C2 项 PASS。
 *  ④ 默认关闭：不带 `--also-dom-bundle` 时快照行无 `domBundle`、无 raw 骨架目录。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
import { sanitizeDomHtml } from '../src/capture/dom-redact';
import {
  truncateSkeletonDoc,
  sanitizeSkeletonUrls,
  trimSkeletonCapture,
  skeletonCaptureBytes,
  DOM_SKELETON_LIMITS,
  type SkeletonFrameDoc,
  type SkeletonCaptureResult,
} from '../src/capture/dom-skeleton';
import {
  buildAssetsDoc,
  type BuildAssetsOptions,
} from '../src/capture/assets';
import { sanitizeCaptureUrl } from '../src/capture/asset-url';
import { createSuppressEngine } from '../src/capture/suppress';
import { buildCaptureArgs } from '../src/orchestrator/run-session';
import type { Frame, Page } from 'playwright';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const TOKENS = [
  'DEMO_ASSET_TOKEN_9f3',
  'DEMO_STYLE_TOKEN_7a1',
  'DEMO_SCRIPT_TOKEN_2b6',
  'DEMO_LINK_TOKEN_4c2',
  'DEMO_FRAME_TOKEN_5d8',
  'DEMO_FONT_TOKEN_8e4',
  'DEMO_FETCH_TOKEN_1a9',
  'DEMO_WASM_TOKEN_6c0',
  'DEMO_INLINE_TOKEN_3f7',
];
const TEXT_SENTINELS = [
  'SKELETON_TEXT_SENTINEL_DO_NOT_LEAK',
  'SKELETON_INPUT_SECRET',
  'SKELETON_DATA_SECRET_DO_NOT_LEAK',
  'PLACEHOLDER_SENTINEL_DO_NOT_LEAK',
  'FRAME_TITLE_SENTINEL_DO_NOT_LEAK',
];

after(() => {
  cleanupAllTempDirs();
});

interface FixtureUrls {
  replicaLabUrl: string;
  close: () => void;
}

function startFixture(): Promise<FixtureUrls> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as {
    startFixture: () => Promise<FixtureUrls>;
  };
  return mod.startFixture();
}

function runNode(args: string[], timeoutMs = 300000, extraEnv: Record<string, string> = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...extraEnv },
    });
    let out = '';
    child.stdout.on('data', (b: Buffer) => (out += b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => (out += b.toString('utf8')));
    const killer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
    }, timeoutMs);
    child.on('error', (e) => {
      clearTimeout(killer);
      reject(e);
    });
    child.on('exit', (code) => {
      clearTimeout(killer);
      resolve({ code: typeof code === 'number' ? code : 1, out });
    });
  });
}

async function captureReplica(url: string, flags: string[]): Promise<string> {
  const root = createTempDir('ac-replica-');
  const runDir = path.join(root, 'run');
  fs.mkdirSync(runDir, { recursive: true });
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  const args = [script, '--run-dir', runDir, '--url', url, '--demo', 'fixture/demo-driver-replica.js', '--demo-stop', 'float', ...flags];
  const { code, out } = await runNode(args);
  assert.equal(code, 0, '采集子进程应正常退出：' + out.slice(-800));
  return runDir;
}

function readRows(runDir: string): Array<Record<string, unknown>> {
  const f = path.join(runDir, 'raw', 'timeline.ndjson');
  assert.ok(fs.existsSync(f), '应产出 raw/timeline.ndjson');
  return fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Record<string, unknown>);
}

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

function walkSkeleton(node: unknown, visit: (n: Record<string, unknown>) => void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const n of node) walkSkeleton(n, visit);
    return;
  }
  const n = node as Record<string, unknown>;
  if (typeof n.tag === 'string') visit(n);
  if (Array.isArray(n.children)) for (const c of n.children) walkSkeleton(c, visit);
}

// ─────────────────────────────────────────────── ① 纯函数

test('编排参数透传：--also-dom / --also-dom-bundle 必须到达 capture-child', () => {
  const args = buildCaptureArgs(
    ['--demo', 'walkthrough/jcyb-driver.js', '--demo-stop', 'float', '--also-dom', '--also-dom-bundle'],
    '/tmp/run-x',
    'https://example.test/',
  );
  assert.ok(args.includes('--also-dom'));
  assert.ok(args.includes('--also-dom-bundle'));
  assert.ok(args.includes('--demo') && args.includes('walkthrough/jcyb-driver.js'));
  assert.ok(args.includes('--demo-stop') && args.includes('float'));
  const plain = buildCaptureArgs([], '/tmp/run-y', 'https://example.test/');
  assert.ok(!plain.includes('--also-dom-bundle'), '默认不得开启');
});

test('sanitizeDomHtml：src/href/action/formaction 与 url(...) 的 token 值被脱敏，普通 URL 不动', () => {
  const html =
    '<a href="/x?hwUserToken=SECRET_A&page=1">a</a>' +
    '<iframe src="/inner?token=SECRET_B"></iframe>' +
    '<form action="/go?signature=SECRET_C"></form>' +
    '<img src="/pixel.svg?format=svg">' +
    '<div style="background:url(\'/bg.png?token=SECRET_D\')"></div>';
  const r = sanitizeDomHtml(html, 'http://127.0.0.1:1234/lab', (u) => sanitizeCaptureUrl(u, createSuppressEngine().suppressUrl));
  assert.ok(r.urlAttributes >= 3, '至少改写 href/src/action 三个属性：' + JSON.stringify(r));
  assert.ok(r.styleUrls >= 1, '应改写 style url(...)');
  for (const t of ['SECRET_A', 'SECRET_B', 'SECRET_C', 'SECRET_D']) assert.ok(!r.html.includes(t), '不得保留 ' + t);
  assert.ok(r.html.includes('page=1'), '非敏感 query 参数保留');
  assert.ok(r.html.includes('format=svg'), '普通资源 URL 不改写');
  assert.ok(r.html.includes('redacted'), '应落占位符/指纹形态');
});

test('sanitizeCaptureUrl：hwUserToken 一律 <redacted>，且既有引擎的 token/signature 仍生效', () => {
  const out = sanitizeCaptureUrl('http://x/lab?hwUserToken=SECRET&token=SECRET2&page=2', (u) => {
    // 模拟既有引擎：只处理 token（hwUserToken 不在其词表边界内）
    const url = new URL(u);
    if (url.searchParams.get('token')) url.searchParams.set('token', 'sha256:deadbeef');
    return url.toString();
  });
  assert.ok(out.includes('hwUserToken=<redacted>'), out);
  assert.ok(!out.includes('SECRET2'), out);
  assert.ok(out.includes('page=2'), out);
});

test('buildAssetsDoc：去重后才计 5000 上限、单 URL/JSON 上限截断、脱敏失败 fail closed', async () => {
  const entries = [
    { name: 'http://x/a.js?hwUserToken=SECRET', initiatorType: 'script', transferSize: 1, decodedBodySize: 1, duration: 1, startTime: 0 },
    { name: 'http://x/a.js?hwUserToken=SECRET', initiatorType: 'script', transferSize: 1, decodedBodySize: 1, duration: 1, startTime: 0 },
    { name: 'http://x/b.css', initiatorType: 'link', transferSize: 1, decodedBodySize: 1, duration: 1, startTime: 0 },
    { name: 'http://x/c.png', initiatorType: 'img', transferSize: 1, decodedBodySize: 1, duration: 1, startTime: 0 },
  ];
  const frame = {
    url: () => 'http://x/lab',
    evaluate: async () => ({ viewport: { width: 800, height: 600, dpr: 1 }, entries }),
  };
  const page = { url: () => 'http://x/lab', frames: () => [frame] } as unknown as Page;
  const opts: BuildAssetsOptions = {
    runId: 'r', sanitizeUrl: (u) => sanitizeCaptureUrl(u, createSuppressEngine().suppressUrl),
    limits: { maxEntries: 2, maxBytes: 10 * 1024 * 1024, maxUrlChars: 64 * 1024 },
  };
  const r = await buildAssetsDoc([page], opts);
  assert.equal(r.doc.counts.entries, 2, '去重后只计 2 条，重复条目不得占用 5000 上限');
  assert.equal(r.doc.pages[0].frames[0].entries[0].count, 2, '重复 URL 应累计 count');
  assert.equal(r.doc.truncated, true);
  assert.ok(r.doc.degradations.some((d) => d.code === 'ASSETS_TRUNCATED'));

  // 单 URL 上限
  const longFrame = {
    url: () => 'http://x/lab',
    evaluate: async () => ({ viewport: { width: 1, height: 1, dpr: 1 }, entries: [{ ...entries[2], name: 'http://x/' + 'a'.repeat(100) + '.css' }] }),
  };
  const longPage = { url: () => 'http://x/lab', frames: () => [longFrame] } as unknown as Page;
  const r2 = await buildAssetsDoc([longPage], { ...opts, limits: { maxEntries: 10, maxBytes: 10 * 1024 * 1024, maxUrlChars: 20 } });
  assert.equal(r2.doc.pages[0].frames[0].entries[0].url.length, 20);
  assert.ok(r2.doc.degradations.some((d) => d.code === 'ASSETS_URL_TRUNCATED'));

  // 脱敏失败 fail closed（绝不回退原值）
  const r3 = await buildAssetsDoc([page], { ...opts, sanitizeUrl: () => { throw new Error('boom'); } });
  const urls = r3.doc.pages[0].frames[0].entries.map((e) => e.url);
  assert.ok(urls.every((u) => u === '<redacted>'), '脱敏失败时全部落 <redacted>：' + JSON.stringify(urls));
  assert.ok(r3.doc.degradations.some((d) => d.code === 'ASSETS_URL_REDACTION_FAILED'));

  // JSON 字节上限：截断后 counts 与实际条目一致
  const r4 = await buildAssetsDoc([page], { ...opts, limits: { maxEntries: 10, maxBytes: 700, maxUrlChars: 64 * 1024 } });
  assert.equal(r4.doc.truncated, true);
  assert.equal(r4.doc.counts.entries, r4.doc.pages.reduce((n, p) => n + p.frames.reduce((m, f) => m + f.entries.length, 0), 0));
  assert.equal(Object.values(r4.doc.counts.byResourceType).reduce((n, x) => n + x, 0), r4.doc.counts.entries, 'byResourceType 总和须与截断后条目数一致');
});

test('truncateSkeletonDoc：超 2MB 时按文档序截断，truncated/droppedNodes 如实登记', () => {
  const root: SkeletonFrameDoc['root'] = {
    tag: 'body', id: '', class: [], role: null, type: null, rect: [0, 0, 10, 10], style: {}, attrs: {}, children: [],
  };
  for (let i = 0; i < 3000; i++) {
    root!.children.push({
      tag: 'div', id: 'n' + i, class: ['x'.repeat(40)], role: null, type: null,
      rect: [0, 0, 1, 1], style: { color: 'rgb(1, 2, 3)' }, attrs: { 'data-v-x': '' }, children: [],
    });
  }
  const doc: SkeletonFrameDoc = {
    schema: 'dom-skeleton/v1', runId: 'r', snapId: 's', pageRef: 'p1', frameRef: 'f0',
    url: 'http://x/', viewport: { width: 1, height: 1, dpr: 1 }, root,
    nodeCount: 3001, truncated: false, droppedNodes: 0, shadowDomOmitted: false,
  };
  const bytes = truncateSkeletonDoc(doc, 5000);
  assert.ok(bytes <= 5000, '截断后字节数应 ≤ 上限：' + bytes);
  assert.equal(doc.truncated, true);
  assert.ok(doc.droppedNodes > 0, '应记录 droppedNodes');
  assert.ok(doc.nodeCount < 3001, 'nodeCount 应反映截断后实际节点数');
});

test('trimSkeletonCapture：run 级 10MB 超限按文档序截断 frame（不是整快照静默跳过）', () => {
  const mk = (id: string): SkeletonFrameDoc => ({
    schema: 'dom-skeleton/v1', runId: 'r', snapId: 's', pageRef: 'p1', frameRef: id,
    url: 'http://x/', viewport: { width: 1, height: 1, dpr: 1 },
    root: { tag: 'body', id: '', class: [], role: null, type: null, rect: [0, 0, 1, 1], style: {}, attrs: {}, children: [] },
    nodeCount: 1, truncated: false, droppedNodes: 0, shadowDomOmitted: false,
  });
  const cap: SkeletonCaptureResult = {
    index: {
      schema: 'dom-skeleton-index/v1', runId: 'r', snapId: 's', pageRef: 'p1', url: 'http://x/',
      viewport: { width: 1, height: 1, dpr: 1 }, frames: [], bytes: 0, truncated: false,
    },
    frames: ['f0', 'f1', 'f2'].map((id) => ({
      frameRef: id, url: 'http://x/', status: 'captured' as const, file: id + '.json', bytes: 0,
      nodeCount: 1, truncated: false, droppedNodes: 0, doc: mk(id),
    })),
    bytes: 0,
    truncated: false,
  };
  const before = skeletonCaptureBytes(cap);
  const budget = before - 1;
  const after = trimSkeletonCapture(cap, budget);
  assert.ok(after <= budget, 'trim 后应 ≤ 预算：' + after + ' / ' + budget);
  assert.equal(cap.truncated, true);
  assert.ok(cap.frames.some((f) => f.status === 'blocked' && f.error === 'run-cap'), '被裁掉的 frame 应标 run-cap');
  assert.ok(cap.frames.some((f) => f.status === 'captured'), '至少保留文档序靠前的 frame');
});

test('sanitizeSkeletonUrls：内联 style url(...) 走 URL 引擎', () => {
  const doc: SkeletonFrameDoc = {
    schema: 'dom-skeleton/v1', runId: 'r', snapId: 's', pageRef: 'p1', frameRef: 'f0',
    url: 'http://x/lab', viewport: { width: 1, height: 1, dpr: 1 },
    root: {
      tag: 'div', id: 'a', class: [], role: null, type: null, rect: [0, 0, 1, 1],
      style: { 'background-image': "url('/p?token=SECRET')" }, attrs: {}, children: [],
    },
    nodeCount: 1, truncated: false, droppedNodes: 0, shadowDomOmitted: false,
  };
  const hits = sanitizeSkeletonUrls(doc, (u) => sanitizeCaptureUrl(u, createSuppressEngine().suppressUrl));
  assert.ok(hits >= 1);
  assert.ok(!JSON.stringify(doc).includes('SECRET'));
});

// ─────────────────────────────────────────────── ②③ 真实采集 + 整理

test('真实 run：assets.json / DOM 骨架 / raw DOM 脱敏 / evidence/dom 可达', async () => {
  const fixture = await startFixture();
  try {
    const runDir = await captureReplica(fixture.replicaLabUrl, ['--also-dom', '--also-dom-bundle']);
    const rows = readRows(runDir);
    const snaps = rows.filter((r) => r.kind === 'snap.mark');
    assert.ok(snaps.length >= 1, '应至少一张快照');

    // ---- assets.json（A 类）----
    const assetsFile = path.join(runDir, 'raw', 'meta', 'assets.json');
    assert.ok(fs.existsSync(assetsFile), '应产出 raw/meta/assets.json');
    const assetsText = fs.readFileSync(assetsFile, 'utf8');
    const assets = JSON.parse(assetsText) as {
      schema: string;
      pages: Array<{ pageRef: string; frames: Array<{ entries: Array<{ url: string; resourceType: string; sha256: string | null }> }> }>;
      counts: { entries: number; byResourceType: Record<string, number> };
      redactions: { urlQueryValues: number };
      truncated: boolean;
    };
    assert.equal(assets.schema, 'capture-assets/v1');
    assert.ok(assets.counts.entries > 0, '应登记资源条目');
    for (const t of TOKENS) assert.ok(!assetsText.includes(t), 'assets.json 不得含明文 token：' + t);
    assert.ok(assets.redactions.urlQueryValues >= 1, '应记录 URL query 脱敏计数');
    assert.ok(assetsText.includes('<redacted>'), 'hwUserToken 应以 <redacted> 落盘');
    assert.ok(!/"headers"|"cookies"|"authorization"|"body"\s*:/.test(assetsText), 'assets.json 不得写 header/Cookie/body');
    const types = new Set(Object.keys(assets.counts.byResourceType));
    for (const t of ['script', 'stylesheet', 'image', 'font', 'wasm', 'fetch']) {
      assert.ok(types.has(t), '资源类型应覆盖 ' + t + '：' + JSON.stringify([...types]));
    }
    for (const p of assets.pages) for (const f of p.frames) for (const e of f.entries) assert.equal(e.sha256, null, '未额外下载资源，sha256 应为 null');

    // ---- manifest additive ----
    const manifest = readJson<Record<string, any>>(path.join(runDir, 'manifest.json'));
    assert.equal(manifest.capture.assets.enabled, true);
    assert.ok(manifest.capture.assets.entries > 0);
    assert.equal(manifest.capture.domBundle.enabled, true);
    assert.ok(manifest.capture.domBundle.snapshots >= 1);
    assert.ok(manifest.capture.domBundle.frames >= 1);
    assert.equal(manifest.capture.channels.assets, true);
    assert.equal(manifest.capture.channels.domBundle, true);

    // ---- raw DOM URL 脱敏 ----
    const domDir = path.join(runDir, 'raw', 'blobs', 'dom');
    const domFiles = fs.readdirSync(domDir).filter((f) => f.endsWith('.html'));
    assert.ok(domFiles.length >= 1, '--also-dom 应产出原始 DOM 文件');
    const domText = domFiles.map((f) => fs.readFileSync(path.join(domDir, f), 'utf8')).join('\n');
    for (const t of TOKENS) assert.ok(!domText.includes(t), 'raw DOM 不得含明文 token：' + t);
    assert.ok(domText.includes('hwUserToken=<redacted>'), 'raw DOM 的 hwUserToken 应替换为 <redacted>');
    const redactions = readJson<{ schema: string; files: number; urlAttributes: number; styleUrls: number }>(
      path.join(runDir, 'raw', 'meta', 'dom-redactions.json'),
    );
    assert.equal(redactions.schema, 'dom-redactions/v1');
    assert.ok(redactions.urlAttributes >= 1, '应记录 URL 属性脱敏数');
    assert.ok(redactions.styleUrls >= 1, '应记录 style url(...) 脱敏数');

    // ---- DOM 骨架（B 类暂存在 raw；整理后复制到 analysis/evidence/dom）----
    const db = snaps.find((r) => r.domBundle && (r.domBundle as Record<string, unknown>).enabled === true)?.domBundle as
      | { index: string; dir: string; frames: number; bytes: number }
      | undefined;
    assert.ok(db, 'snap.mark 应带 domBundle 引用');
    const rawIndex = readJson<{
      schema: string;
      frames: Array<{ frameRef: string; status: string; file: string | null }>;
      url: string;
    }>(path.join(runDir, 'raw', db!.index));
    assert.equal(rawIndex.schema, 'dom-skeleton-index/v1');
    assert.ok(assets.pages.some((p) => p.pageRef === (rawIndex as unknown as { pageRef?: string }).pageRef), 'assets 与 DOM 骨架的 pageRef 应可 join');

    const captured = rawIndex.frames.filter((f) => f.status === 'captured' && f.file);
    assert.ok(captured.length >= 2, '主 frame + iframe 应各有一份骨架：' + JSON.stringify(rawIndex.frames));
    const skeletonTexts: string[] = [];
    for (const fr of captured) {
      const p = path.join(runDir, 'raw', db!.dir, fr.file as string);
      skeletonTexts.push(fs.readFileSync(p, 'utf8'));
      const doc = readJson<Record<string, any>>(p);
      assert.equal(doc.schema, 'dom-skeleton/v1');
      assert.equal(doc.frameRef, fr.frameRef);
      assert.equal(typeof doc.shadowDomOmitted, 'boolean');
      let nodes = 0;
      walkSkeleton(doc.root, (n) => {
        nodes++;
        assert.equal(typeof n.tag, 'string');
        assert.ok(Array.isArray(n.class));
        assert.ok(Array.isArray(n.rect) && (n.rect as unknown[]).length === 4);
        assert.equal(typeof n.style, 'object');
        assert.equal(typeof n.attrs, 'object');
        assert.ok(!('value' in n), '骨架不得含输入值');
        assert.ok(!('text' in n) && !('name' in n) && !('title' in n), '骨架不得含文本/可访问名');
        const attrs = n.attrs as Record<string, unknown>;
        for (const k of ['href', 'src', 'action', 'formaction']) {
          if (typeof attrs[k] === 'string') {
            for (const t of TOKENS) assert.ok(!String(attrs[k]).includes(t), 'URL 属性不得含 token：' + k);
          }
        }
      });
      assert.ok(nodes > 0);
    }
    const skeletonAll = skeletonTexts.join('\n');
    for (const s of TEXT_SENTINELS) assert.ok(!skeletonAll.includes(s), '骨架不得含文本哨兵：' + s);
    for (const t of TOKENS) assert.ok(!skeletonAll.includes(t), '骨架不得含 URL token：' + t);
    assert.ok(!/"data-secret"/.test(skeletonAll), '骨架不得保留 data-*（除 data-v-*）');
    assert.ok(skeletonAll.includes('background-image'), '内联样式白名单应保留 background-image');
    assert.ok(skeletonAll.includes('url('), 'style 中的 url(...) 应保留（已脱敏）');
    const inlineSkeleton = skeletonTexts.find((t) => t.includes('rl-inline'));
    assert.ok(inlineSkeleton, '应保留 #rl-inline 的骨架节点');
    assert.ok(!inlineSkeleton!.includes('DEMO_INLINE_TOKEN_3f7'), '骨架内联 style 的 URL token 应被脱敏');

    // ---- 整理 + 外发自包含 ----
    const organize = await runNode([path.join(REPO_ROOT, 'dist', 'src', 'organize', 'organize-cli.js'), runDir]);
    assert.equal(organize.code, 0, '整理应成功：' + organize.out.slice(-800));
    const evDom = path.join(runDir, 'analysis', 'evidence', 'dom');
    assert.ok(fs.existsSync(evDom), '应产出 analysis/evidence/dom');
    const organizedManifest = readJson<Record<string, any>>(path.join(runDir, 'manifest.json'));
    assert.equal(organizedManifest.organize.domSkeleton.enabled, true);
    assert.ok(organizedManifest.organize.domSkeleton.files >= 1);
    assert.ok(organizedManifest.organize.domSkeleton.frames >= 2);
    const sid = path.basename(path.dirname(path.join(runDir, 'raw', db!.index)));
    const bundleIndex = path.join(evDom, sid, 'index.json');
    assert.ok(fs.existsSync(bundleIndex), '证据包应有 dom/<snapId>/index.json');
    const bundleIndexText = fs.readFileSync(bundleIndex, 'utf8');
    assert.ok(!bundleIndexText.includes('raw/'), 'B 类骨架 index 不得含 raw 路径');
    const analysisSkeletonText = fs.readdirSync(path.join(evDom, sid))
      .filter((f) => f.endsWith('.json'))
      .map((f) => fs.readFileSync(path.join(evDom, sid, f), 'utf8'))
      .join('\n');
    for (const s of TEXT_SENTINELS) assert.ok(!analysisSkeletonText.includes(s), 'B 类骨架不得含文本哨兵：' + s);
    for (const t of TOKENS) assert.ok(!analysisSkeletonText.includes(t), 'B 类骨架不得含 token：' + t);

    const verifyTmp = path.join(path.dirname(runDir), 'verify-tmp');
    fs.mkdirSync(verifyTmp, { recursive: true });
    const verifyEnv = { TMPDIR: verifyTmp, TMP: verifyTmp, TEMP: verifyTmp };
    const verify = await runNode([path.join(REPO_ROOT, 'dist', 'src', 'verify', 'verify-evidence.js'), runDir], 300000, verifyEnv);
    assert.equal(verify.code, 0, 'verify:evidence 应 PASS：' + verify.out.slice(-1200));
    assert.ok(/\[PASS\] C2\.dom-skeleton-anchors/.test(verify.out), 'C2 应 PASS：' + verify.out.slice(-800));

    // 反证：删掉一个 captured frame 文件后，C2 必须 FAIL（证明可达性判据非恒真）。
    const bundleIdx = readJson<{ frames: Array<{ file?: string; status?: string }> }>(bundleIndex);
    const victim = bundleIdx.frames.find((f) => f.status === 'captured' && f.file);
    assert.ok(victim && victim.file, '前置：应有 captured frame 文件');
    fs.rmSync(path.join(evDom, sid, victim!.file as string), { force: true });
    const badVerify = await runNode([path.join(REPO_ROOT, 'dist', 'src', 'verify', 'verify-evidence.js'), runDir], 300000, verifyEnv);
    assert.notEqual(badVerify.code, 0, '删除骨架文件后 verify:evidence 必须 FAIL');
    assert.ok(/\[FAIL\] C2\.dom-skeleton-anchors/.test(badVerify.out), 'C2 应 FAIL：' + badVerify.out.slice(-800));
  } finally {
    fixture.close();
  }
});

test('默认关闭：未传 --also-dom-bundle / --also-dom 时不产骨架、无 domBundle 行', async () => {
  const fixture = await startFixture();
  try {
    const runDir = await captureReplica(fixture.replicaLabUrl, []);
    const rows = readRows(runDir);
    const snaps = rows.filter((r) => r.kind === 'snap.mark');
    assert.ok(snaps.length >= 1);
    for (const s of snaps) assert.equal(s.domBundle, undefined, '默认不得有 domBundle 字段');
    assert.ok(!fs.existsSync(path.join(runDir, 'raw', 'blobs', 'dom-skeleton')), '默认不得产 raw/blobs/dom-skeleton');
    assert.ok(!fs.existsSync(path.join(runDir, 'raw', 'meta', 'dom-redactions.json')), '未开 --also-dom 不产 dom-redactions.json');
    const manifest = readJson<Record<string, any>>(path.join(runDir, 'manifest.json'));
    assert.equal(manifest.capture.domBundle.enabled, false);
    assert.equal(manifest.capture.channels.domBundle, false);
    assert.ok(fs.existsSync(path.join(runDir, 'raw', 'meta', 'assets.json')), 'assets.json 是默认能力（A 类）');
  } finally {
    fixture.close();
  }
});
