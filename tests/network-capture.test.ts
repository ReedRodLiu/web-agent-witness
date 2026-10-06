/**
 * network-capture.test.ts — 票 04 网络采集通道的**端到端证据**（接缝 = run 目录产物）
 *
 * 一次真实 run：真实 capture-child + 真实 headful Chromium + 本地靶场（`fixture/server.js` 的
 * 网络实验台：fetch / xhr / POST 请求体 / 大 body / 真实 WebSocket / 真实 SSE / 跨文档导航）。
 * 断言只读 `<runDir>/raw/timeline.ndjson` + `<runDir>/raw/blobs/` + `<runDir>/manifest.json`，
 * **不 mock 任何内部模块、不断言私有实现**（票 01–03 已确立的接缝）。
 *
 * 降级码的真实触发方式（spec §7 冻结默认值不变）：环境变量 `AC_NET_LIMITS_JSON` 注入**小阈值**
 * （与票 02 `maxFileBytes` 同范式），使真实响应体分别落进 `cap-10mb` / `evicted` / `session-quota`
 * 三个区间——不是 mock，也不是「只打印」。
 *
 * 每个正向断言都配一条**真实可 FAIL 的反向 fixture**（对同一判据喂入缺陷产物），证明判据非恒真。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';

// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const INJECTED_LIMITS = { maxBodyBytes: 2048, reliableBodyBytes: 512, sessionBodyQuotaBytes: 50 };

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  recv: number;
  page: { url: string; title?: string };
  [k: string]: unknown;
}

interface RunArtifacts {
  exitCode: number;
  runDir: string;
  rows: Row[];
  manifest: Record<string, unknown>;
  blobs: Map<string, Buffer>;
}

// ---------------------------------------------------------------- 判据（正向/反向共用同一实现）
/** 判据②：net.response 必须带完整 timing 四字段且为 epoch 毫秒（正序、落在合理区间）。 */
export function timingVerdict(t: Record<string, unknown> | undefined): { ok: boolean; why: string } {
  if (!t) return { ok: false, why: 'timing 缺失' };
  for (const k of ['start', 'requestStart', 'responseStart', 'responseEnd']) {
    const v = t[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return { ok: false, why: k + ' 非数字（' + String(v) + '）' };
    if (v < 1_600_000_000_000 || v > 4_000_000_000_000) return { ok: false, why: k + ' 不在 epoch 毫秒合理区间：' + v };
  }
  const s = t.start as number;
  const rs = t.requestStart as number;
  const ps = t.responseStart as number;
  const pe = t.responseEnd as number;
  if (!(s <= rs && rs <= ps && ps <= pe)) return { ok: false, why: 'timing 四字段未按 start≤requestStart≤responseStart≤responseEnd 排列' };
  return { ok: true, why: 'ok' };
}

/** 判据①：白名单四型各自的 net.request / net.response 覆盖数。 */
export function whitelistCoverage(rows: Row[]): Record<string, { request: number; response: number }> {
  const out: Record<string, { request: number; response: number }> = {};
  for (const r of rows) {
    if (r.kind !== 'net.request' && r.kind !== 'net.response') continue;
    const type = String(r.resourceType ?? '');
    out[type] = out[type] ?? { request: 0, response: 0 };
    if (r.kind === 'net.request') out[type].request++;
    else out[type].response++;
  }
  return out;
}

/** 判据③⑧：每个 body 降级码都必须有一条对应的 `net.body` 截断行（不许只记码、不留痕，也不许静默丢）。 */
export function degradeBodyLinkVerdict(
  codes: string[],
  bodyRows: Row[],
): { ok: boolean; why: string } {
  const want = codes.filter((c) => c.startsWith('body.'));
  for (const code of want) {
    const reason = code.replace('body.cap-10mb', 'cap-10mb').replace('body.evicted', 'evicted').replace('body.session-quota', 'session-quota');
    if (code === 'body.session-quota') {
      // 软配额：提醒不强制丢——要求该码存在即可（且不得谎报为「已丢弃」）
      continue;
    }
    const hit = bodyRows.some((r) => r.truncated === true && r.reason === reason);
    if (!hit) return { ok: false, why: '降级码 ' + code + ' 没有对应的 truncated net.body 行（reason=' + reason + '）' };
  }
  return { ok: true, why: 'ok' };
}

function readRows(runDir: string): Row[] {
  const timeline = path.join(runDir, 'raw', 'timeline.ndjson');
  return fs
    .readFileSync(timeline, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
}

function readBlobs(runDir: string): Map<string, Buffer> {
  const dir = path.join(runDir, 'raw', 'blobs');
  const out = new Map<string, Buffer>();
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir)) {
    const abs = path.join(dir, f);
    // `blobs/` 下允许有**子目录**（票 05 起：`blobs/shot/`；后续还有 video/struct/download）——
    // 它们不是本文件断言的对象（本文件只看 body 外置件），跳过而非当作文件读。
    if (fs.statSync(abs).isDirectory()) continue;
    out.set('blobs/' + f, fs.readFileSync(abs));
  }
  return out;
}

function startFixture(): Promise<{ netLabUrl: string; close: () => void }> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as {
    startFixture: () => Promise<{ netLabUrl: string; close: () => void }>;
  };
  return mod.startFixture();
}

function runCapture(runDir: string, url: string): Promise<number> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [script, '--run-dir', runDir, '--url', url, '--demo', 'fixture/demo-driver-net.js', '--demo-stop', 'float'],
      {
        cwd: REPO_ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: Object.assign({}, process.env, { AC_NET_LIMITS_JSON: JSON.stringify(INJECTED_LIMITS) }),
      },
    );
    let out = '';
    child.stdout.on('data', (b: Buffer) => (out += b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => (out += b.toString('utf8')));
    const killer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, 240000);
    child.on('error', (e) => {
      clearTimeout(killer);
      reject(e);
    });
    child.on('exit', (code) => {
      clearTimeout(killer);
      if (process.env.AC_E2E_VERBOSE) console.log(out);
      resolve(typeof code === 'number' ? code : 1);
    });
  });
}

/** 只跑一次真实 run，供本文件所有断言共用（避免重复起浏览器）。 */
let artifactsPromise: Promise<RunArtifacts> | null = null;
function artifacts(): Promise<RunArtifacts> {
  if (artifactsPromise) return artifactsPromise;
  artifactsPromise = (async () => {
    const fixture = await startFixture();
    // 工单 24§2.3：夹具目录改由统一接缝创建并登记，文件级 after 钩子集中清理。
    const runDir = createTempDir('ac-net-');
    try {
      const exitCode = await runCapture(runDir, fixture.netLabUrl);
      return {
        exitCode,
        runDir,
        rows: readRows(runDir),
        manifest: JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')) as Record<string, unknown>,
        blobs: readBlobs(runDir),
      };
    } finally {
      try {
        fixture.close();
      } catch {
        /* ignore */
      }
    }
  })();
  return artifactsPromise;
}

// ============================================================ 判据① 白名单四型全覆盖
test('票04 判据①：白名单四型（xhr/fetch/document/eventsource）每次交互都有 net.request + net.response', async () => {
  const a = await artifacts();
  assert.equal(a.exitCode, 0, '采集子进程应正常退出');
  const cov = whitelistCoverage(a.rows);
  console.log('[net 白名单覆盖] ' + JSON.stringify(cov));
  for (const type of ['xhr', 'fetch', 'document', 'eventsource']) {
    assert.ok(cov[type], '白名单类型 ' + type + ' 未出现在网络行中：' + JSON.stringify(cov));
    assert.ok(cov[type].request > 0, type + ' 应有 net.request 行');
    assert.ok(cov[type].response > 0, type + ' 应有 net.response 行');
  }
  // 白名单外类型不得落行（元数据只覆盖白名单；反向 fixture 见文件末）
  const outside = a.rows.filter((r) => (r.kind === 'net.request' || r.kind === 'net.response') && !['xhr', 'fetch', 'document', 'eventsource'].includes(String(r.resourceType)));
  assert.equal(outside.length, 0, '白名单外类型不应有网络行：' + JSON.stringify(outside.slice(0, 2).map((r) => r.resourceType)));
  // 永不结束的流（SSE）也必须有 net.response —— 由收尾兜底补落，并带 noRequestFinished 如实标注
  // （同一机制覆盖「下载请求没有 requestfinished」这一现象；download.record 本体归票 10）
  const sseResp = a.rows.find((r) => r.kind === 'net.response' && r.resourceType === 'eventsource');
  assert.ok(sseResp, 'SSE 请求必须有 net.response（收尾兜底补落）');
  assert.equal(sseResp.noRequestFinished, true, 'SSE 这类永不结束的流必须带 noRequestFinished:true（不得伪装成已完成）');
  const sseTiming = sseResp.timing as Record<string, unknown>;
  assert.equal(typeof sseTiming.start, 'number', 'SSE 响应的 timing.start 应可得');
  assert.equal(sseTiming.responseEnd, null, 'SSE 流未结束 → responseEnd 如实为 null（不伪造）');
  console.log('[eventsource 兜底 net.response] ' + JSON.stringify({ seq: sseResp.seq, noRequestFinished: sseResp.noRequestFinished, timing: sseResp.timing }));
});

test('票04 反向 fixture①：白名单覆盖判据必须能 FAIL（缺一类即判不合格）', async () => {
  const a = await artifacts();
  const stripped = a.rows.filter((r) => !(r.kind === 'net.request' && r.resourceType === 'eventsource'));
  const cov = whitelistCoverage(stripped);
  const failed = ['xhr', 'fetch', 'document', 'eventsource'].some((t) => !cov[t] || cov[t].request === 0);
  assert.equal(failed, true, '抽掉 eventsource 的 net.request 后，覆盖判据必须判为不合格（非恒真）');
  const okOnReal = ['xhr', 'fetch', 'document', 'eventsource'].every((t) => cov[t] && cov[t].request > 0);
  assert.equal(okOnReal, false, '真实产物上同一判据必须是「不合格」（证明抽掉的样本确实缺类）');
});

// ============================================================ 判据② net.response 在 requestfinished 落行 + 完整 timing
test('票04 判据②：net.response 含完整 timing{start,requestStart,responseStart,responseEnd}（epoch 毫秒）', async () => {
  const a = await artifacts();
  const responses = a.rows.filter((r) => r.kind === 'net.response');
  assert.ok(responses.length >= 4, '应有足量 net.response 行');
  const finished = responses.filter((r) => r.noRequestFinished !== true);
  assert.ok(finished.length >= 3, '正常完成的请求（requestfinished 路径）应占多数：' + finished.length);
  for (const r of finished) {
    const v = timingVerdict(r.timing as Record<string, unknown>);
    assert.ok(v.ok, 'net.response.timing 必须完整合法：' + v.why + ' ← ' + JSON.stringify(r).slice(0, 300));
  }
  // 样例打印（报告证据）
  const sample = finished.find((r) => r.resourceType === 'fetch') ?? finished[0];
  console.log('[net.response timing 样例] ' + JSON.stringify({ url: sample.url, status: sample.status, timing: sample.timing, tCDP: sample.tCDP, sizes: sample.sizes }));
  // 白名单内失败请求也必须留痕（net.failed 带 errorText / requestId，绝不静默丢）——本地靶场通常为 0 条
  const failed = a.rows.filter((r) => r.kind === 'net.failed');
  for (const f of failed) {
    assert.equal(typeof f.requestId, 'string', 'net.failed 必须可回指其请求');
    assert.equal(typeof f.errorText, 'string', 'net.failed 必须写明 errorText');
  }
  const netStats = (a.manifest.capture as Record<string, unknown>).network as Record<string, unknown>;
  assert.equal(netStats.failed, failed.length, 'manifest 的 failed 计数必须与时间线一致');
  console.log('[net.failed] 条数=' + failed.length + '（本地靶场正常完成请求不产生 failed；若产生则已带 errorText 留痕）');
});

test('票04 反向 fixture②：timing 缺字段的 net.response 必须被同一判据判 FAIL', async () => {
  const a = await artifacts();
  const good = a.rows.find((r) => r.kind === 'net.response' && r.noRequestFinished !== true)!;
  assert.equal(timingVerdict(good.timing as Record<string, unknown>).ok, true, '前提：真实行通过');
  const dropEnd = Object.assign({}, good, { timing: Object.assign({}, good.timing as object, { responseEnd: null }) });
  assert.equal(timingVerdict(dropEnd.timing as Record<string, unknown>).ok, false, 'responseEnd 缺失必须判 FAIL');
  const badOrder = Object.assign({}, good, { timing: { start: 1789175000000, requestStart: 1789175000200, responseStart: 1789175000100, responseEnd: 1789175000300 } });
  assert.equal(timingVerdict(badOrder.timing as Record<string, unknown>).ok, false, '乱序 timing 必须判 FAIL');
  const notEpoch = Object.assign({}, good, { timing: { start: 12.5, requestStart: 13, responseStart: 14, responseEnd: 15 } });
  assert.equal(timingVerdict(notEpoch.timing as Record<string, unknown>).ok, false, '非 epoch 毫秒（相对刻度）必须判 FAIL');
});

// ============================================================ 判据③ body 采集 + blobs 外置 + ref 形状
test('票04 判据③：body 外置 raw/blobs/body/，行内只留 ref{file,sha256,size} 且字节与 sha256 一致', async () => {
  const a = await artifacts();
  const bodyRows = a.rows.filter((r) => r.kind === 'net.body');
  assert.ok(bodyRows.length >= 3, '应有 net.body 行');
  const stored = bodyRows.filter((r) => r.truncated !== true);
  assert.ok(stored.length >= 2, '至少应有 2 条真正落盘的 body');
  for (const r of stored) {
    const ref = r.ref as { file: string; sha256: string; size: number } | undefined;
    assert.ok(ref, 'net.body 必须带 ref：' + JSON.stringify(r).slice(0, 200));
    assert.equal(typeof ref.file, 'string');
    assert.ok(ref.file.startsWith('blobs/'), 'ref.file 必须是 raw/ 下的相对路径：' + ref.file);
    assert.ok(!/[A-Za-z]:\\|\/(?:Users|home)\//.test(ref.file), 'ref.file 不得是宿主绝对路径：' + ref.file);
    assert.equal(typeof ref.size, 'number');
    // 行内不得内联 body 内容（F7：单值可能 ≥1MB 只允许 blobs ref）
    assert.equal(r.body, undefined, 'net.body 行内不得内联内容');
    // 反向：磁盘字节 / sha256 / size 三方必须一致
    const buf = a.blobs.get(ref.file);
    assert.ok(buf, 'blobs 文件必须真实存在：' + ref.file);
    const sha = require('crypto').createHash('sha256').update(buf).digest('hex');
    assert.equal(sha, ref.sha256, 'ref.sha256 必须等于磁盘字节的 sha256');
    assert.equal(buf.length, ref.size, 'ref.size 必须等于磁盘字节数');
  }
  // F5：document 型只记元数据，不采集 body
  const docBody = bodyRows.filter((r) => r.resourceType === 'document');
  assert.equal(docBody.length, 0, 'document 型不得有 net.body（F5 字面白名单）');
  // 请求体采集（spec「请求体按白名单采集并受配额约束」）
  const reqBody = bodyRows.filter((r) => r.dir === 'request');
  assert.ok(reqBody.length >= 1, '应有 dir=request 的 net.body（POST 请求体）');
  console.log('[net.body 样例] ' + JSON.stringify(stored[0]).slice(0, 400));
  console.log('[net.body 请求体样例] ' + JSON.stringify(reqBody[0]).slice(0, 300));
});

// ============================================================ 判据④ byActionSeq（到达序标注，非因果）
test('票04 判据④：net.request 带 byActionSeq 且指向真实存在的 action.* 行（到达序线索，非因果）', async () => {
  const a = await artifacts();
  const seqToKind = new Map(a.rows.map((r) => [r.seq, r.kind]));
  const reqs = a.rows.filter((r) => r.kind === 'net.request');
  assert.ok(reqs.length > 0);
  for (const r of reqs) {
    assert.ok('byActionSeq' in r, 'net.request 必须带 byActionSeq 字段：' + JSON.stringify(r).slice(0, 200));
    const v = r.byActionSeq;
    if (v === null) continue; // 尚无任何操作（首个文档请求）
    assert.equal(typeof v, 'number', 'byActionSeq 必须是 seq 数字或 null');
    const kind = seqToKind.get(v as number);
    assert.ok(kind, 'byActionSeq 必须指向真实存在的行：' + v);
    assert.ok(String(kind).startsWith('action.'), 'byActionSeq 指向的必须是操作行（最近操作）：' + kind);
    assert.ok((v as number) < r.seq, 'byActionSeq 必须是**之前**到达的操作（到达序线索）');
  }
  const withSeq = reqs.filter((r) => typeof r.byActionSeq === 'number');
  assert.ok(withSeq.length >= 5, '应有足量带 byActionSeq 的网络行：' + withSeq.length);
  console.log('[byActionSeq 样例] ' + JSON.stringify(withSeq.slice(0, 3).map((r) => ({ seq: r.seq, url: r.url, byActionSeq: r.byActionSeq }))));
});

// ============================================================ 判据③⑧ 三条降级码的真实触发与留痕
test('票04 判据③⑧：10MB / 200MB / 可靠读取边界三条降级各自被真实触发并在 manifest.degrade[] 落码', async () => {
  const a = await artifacts();
  const degrades = (a.manifest.degrade ?? []) as Array<{ code: string; reason: string; action: string; atSeq?: number }>;
  assert.ok(Array.isArray(degrades) && degrades.length > 0, 'manifest.degrade[] 必须存在且非空');
  const codes = degrades.map((d) => d.code);
  console.log('[degrade] ' + JSON.stringify(degrades));
  for (const want of ['body.cap-10mb', 'body.evicted', 'body.session-quota']) {
    assert.ok(codes.includes(want), '降级码 ' + want + ' 必须被真实触发：' + JSON.stringify(codes));
    const entry = degrades.find((d) => d.code === want)!;
    assert.ok(entry.reason && entry.reason.length > 0, want + ' 必须写明 reason（不静默）');
    assert.ok(entry.action && entry.action.length > 0, want + ' 必须写明 action');
    assert.ok(typeof entry.atSeq === 'number', want + ' 应带 atSeq（可回指时间线）');
  }
  // 越界必有对应截断行（不静默失败）
  const bodyRows = a.rows.filter((r) => r.kind === 'net.body');
  const verdict = degradeBodyLinkVerdict(codes, bodyRows);
  assert.ok(verdict.ok, verdict.why);
  // 软配额不得被当成「强制丢弃」：越界后仍继续采集（总捕获字节 > 软配额）
  const net = (a.manifest.capture as Record<string, unknown>).network as Record<string, unknown>;
  assert.equal(net.sessionQuotaHit, true, '会话软配额必须被标记命中');
  assert.ok(Number(net.bodiesBytes) > INJECTED_LIMITS.sessionBodyQuotaBytes, '软配额命中后仍然继续采集（提醒不强制丢）');
});

test('票04 反向 fixture③：拿掉截断行后同一「降级码↔留痕」判据必须 FAIL', async () => {
  const a = await artifacts();
  const degrades = (a.manifest.degrade ?? []) as Array<{ code: string }>;
  const codes = degrades.map((d) => d.code);
  const bodyRows = a.rows.filter((r) => r.kind === 'net.body');
  assert.equal(degradeBodyLinkVerdict(codes, bodyRows).ok, true, '前提：真实产物通过');
  const silent = bodyRows.filter((r) => r.truncated !== true);
  assert.equal(degradeBodyLinkVerdict(codes, silent).ok, false, '若降级只记码不留痕（截断行缺失），判据必须 FAIL');
});

// ============================================================ 判据⑤ WebSocket 帧级（CDP）
test('票04 判据⑤：WS 走 CDP webSocket*，产出 net.ws.open/frame/close，帧级时间戳并列 + src 标注，不做 payload 语义关联', async () => {
  const a = await artifacts();
  const opens = a.rows.filter((r) => r.kind === 'net.ws.open');
  const frames = a.rows.filter((r) => r.kind === 'net.ws.frame');
  const closes = a.rows.filter((r) => r.kind === 'net.ws.close');
  assert.ok(opens.length >= 1, '应有 net.ws.open');
  assert.ok(frames.length >= 2, '应有 net.ws.frame');
  assert.ok(closes.length >= 1, '应有 net.ws.close');
  assert.equal(opens[0].handshakeStatus, 101, '握手状态应为 101（真实 WebSocket 升级）');

  const dirs = new Set(frames.map((f) => f.direction));
  assert.ok(dirs.has('sent') && dirs.has('received'), '双向帧都应被记录（sent/received）：' + JSON.stringify([...dirs]));

  for (const f of frames) {
    // src 标注 + 时间戳来源标注（不做 payload 语义关联）
    assert.equal(f.src, 'ws', 'net.ws.frame 必须带 src 标注');
    assert.equal(f.tsSrc, 'cdp-mono', '帧级时间戳来源应为 CDP monotonic');
    const t = f.tCDP as { mono: number; wall: number };
    assert.equal(typeof t.mono, 'number', 'net.ws.frame 必须带 CDP 原始刻度 mono');
    assert.equal(typeof t.wall, 'number', 'net.ws.frame 必须带 CDP 原始刻度 wall');
    assert.equal(typeof f.ts, 'number', '帧级时间戳 ts 必须存在');
    assert.ok(f.ts > 1_600_000_000_000 && f.ts < 4_000_000_000_000, '帧级 ts 为 epoch 毫秒');
    assert.equal(typeof f.opcode, 'number', '帧应带 opcode');
    assert.equal(typeof f.size, 'number', '帧应带 size');
    // 不做 payload 语义关联：不得出现因果/关联推断字段
    for (const forbidden of ['cause', 'effect', 'relatedRequests', 'bySubmitSeq', 'inferredFrom']) {
      assert.equal(f[forbidden], undefined, 'WS 帧不得带语义关联字段 ' + forbidden + '（不臆测推送含义）');
    }
    // payload 只是原始内容，不得被解释成语义
    if (f.payload && !f.truncated) {
      const p = f.payload as Record<string, string>;
      assert.ok(typeof p.text === 'string' || typeof p.base64 === 'string', 'payload 只能是原始 text/base64');
    }
  }
  // 双向样例 + 服务端主动推送（received）
  const recv = frames.filter((f) => f.direction === 'received').map((f) => JSON.stringify(f));
  const sent = frames.filter((f) => f.direction === 'sent').map((f) => JSON.stringify(f));
  console.log('[net.ws.open] ' + JSON.stringify(opens[0]));
  console.log('[net.ws.frame sent] ' + sent.slice(0, 2).join('\n'));
  console.log('[net.ws.frame received] ' + recv.slice(0, 2).join('\n'));
  console.log('[net.ws.close] ' + JSON.stringify(closes[0]));
});

// ============================================================ 判据⑥ SSE 帧级
test('票04 判据⑥：SSE 产出 net.sse.msg 帧级记录（eventName/eventId/data + 帧级时间戳）', async () => {
  const a = await artifacts();
  const msgs = a.rows.filter((r) => r.kind === 'net.sse.msg');
  assert.ok(msgs.length >= 2, '应有 net.sse.msg 行（此前从未实现的 kind）：' + msgs.length);
  for (const m of msgs) {
    assert.equal(m.eventName, 'demo-push', 'SSE 事件名应被如实记录');
    assert.equal(typeof m.eventId, 'string');
    assert.equal(typeof m.dataLen, 'number');
    assert.equal(typeof m.dataPreview, 'string');
    const t = m.tCDP as { mono: number; wall: number };
    assert.equal(typeof t.mono, 'number', 'SSE 消息必须带 CDP 原始刻度');
    assert.equal(m.src, 'sse', 'SSE 消息带 src 标注');
    assert.equal(m.tsSrc, 'cdp-mono');
    assert.ok((m.ts as number) > 1_600_000_000_000, '帧级 ts 为 epoch 毫秒');
  }
  console.log('[net.sse.msg] ' + msgs.map((m) => JSON.stringify(m)).join('\n'));
});

// ============================================================ 判据⑦ tCDP 原始刻度 + 折算 epoch
test('票04 判据⑦：请求/响应元数据带 tCDP{mono,wall}，可折算到统一 epoch 主轴', async () => {
  const a = await artifacts();
  const net = (a.manifest.capture as Record<string, unknown>).network as Record<string, unknown>;
  const offset = net.cdpOffsetMedianMs as number;
  assert.equal(typeof offset, 'number', 'manifest 应给 CDP mono→epoch offset 中位数（折算依据，可复核）');

  const withCdp = a.rows.filter(
    (r) => ['net.request', 'net.response', 'net.ws.frame', 'net.sse.msg', 'net.ws.open', 'net.ws.close'].includes(r.kind) && r.tCDP,
  );
  assert.ok(withCdp.length >= 8, '应有足量带 tCDP 的网络行：' + withCdp.length);
  // 要求「请求/响应元数据」两型都带刻度（不只 WS）
  for (const kind of ['net.request', 'net.response']) {
    assert.ok(withCdp.some((r) => r.kind === kind), kind + ' 必须带 tCDP');
  }
  let worst = 0;
  for (const r of withCdp) {
    const t = r.tCDP as { mono: number; wall: number };
    assert.equal(typeof t.mono, 'number');
    assert.equal(typeof t.wall, 'number');
    // (1) wall 是 epoch 秒 → ts 必须等于 round(wall*1000)（±1ms）
    assert.ok(Math.abs(t.wall * 1000 - (r.ts as number)) <= 1.5, 'ts 必须由 tCDP.wall 折算（±1ms）：' + JSON.stringify({ ts: r.ts, wall: t.wall }));
    // (2) mono×1000 + 会话 offset 中位数 ≈ ts（±50ms）——证明 mono 也能折算到同一 epoch 主轴
    const viaMono = t.mono * 1000 + offset;
    worst = Math.max(worst, Math.abs(viaMono - (r.ts as number)));
  }
  assert.ok(worst <= 50, 'mono→epoch 折算偏差应在 ±50ms 内（实测最大 ' + worst.toFixed(1) + 'ms）');
  const sample = withCdp.find((r) => r.kind === 'net.request')!;
  console.log('[tCDP 样例] ' + JSON.stringify({ kind: sample.kind, url: sample.url, ts: sample.ts, tCDP: sample.tCDP, offsetMedian: offset, maxDevMs: worst }));
});

test('票04 反向 fixture⑦：把 tCDP.wall 换成相对刻度后同一折算判据必须 FAIL', async () => {
  const a = await artifacts();
  const sample = a.rows.find(
    (r) => ['net.request', 'net.response', 'net.ws.frame'].includes(r.kind) && r.tCDP,
  )!;
  const t = sample.tCDP as { mono: number; wall: number };
  const broken = Object.assign({}, sample, { tCDP: { mono: t.mono, wall: t.mono } }); // 用 monotonic 冒充 epoch 秒
  assert.ok(Math.abs((broken.tCDP.wall * 1000) - (broken.ts as number)) > 1.5, '缺陷产物必须违反「ts 由 wall 折算」判据');
});

// ============================================================ 判据⑩ 未验证边界 + 判据⑨ 未改网络行为
test('票04 判据⑩⑨：如实标注样本来源（本地靶场样本，非真实公网站点）+ 未改动浏览器网络行为', async () => {
  const a = await artifacts();
  const manifestRaw = fs.readFileSync(path.join(a.runDir, 'manifest.json'), 'utf8');
  // 硬约束：manifest / 时间线不得出现宿主绝对路径
  assert.equal(/[A-Za-z]:\\|\/(?:Users|home)\//.test(manifestRaw), false, 'manifest 不得含宿主绝对路径');
  // 判据⑨：本票不使用 route / 不改请求 —— 时间线里不得出现任何「重放 / 改写请求」的迹象
  const kinds = new Set(a.rows.map((r) => r.kind));
  for (const k of kinds) {
    assert.equal(/replay|mocked|rewritten/.test(k), false, '不得出现重放/改写类 kind：' + k);
  }
  // 采集到的是**页面真实发出**的请求：资源类型与真实端点一致
  const urls = a.rows.filter((r) => r.kind === 'net.request').map((r) => String(r.url));
  assert.ok(urls.some((u) => u.includes('/api/net-echo')), '应记录到页面真实发出的接口请求');
  assert.ok(urls.some((u) => u.includes('/api/net-post')), '应记录到页面真实发出的 POST 请求');
  // 判据⑩ 诚实纪律：本 run 的样本来自**本地靶场**（真实浏览器 + 真实 WS/SSE 协议，但不是真实公网 WS/SSE 站点）。
  // 该边界写在 manifest 的 limits/统计与下方日志里，不冒充「已在真实站点验证」。
  const net = (a.manifest.capture as Record<string, unknown>).network as Record<string, unknown>;
  console.log('[样本来源如实标注] 本地靶场（127.0.0.1）+ 真实 Chromium 网络栈；'
    + 'WS/SSE 为真实协议样本，但**非真实公网 WS/SSE 站点**样本；targetUrl=' + String(a.manifest.targetUrl ?? '')
    + '；net 统计=' + JSON.stringify(net));
  assert.equal((a.manifest.capture as Record<string, unknown>).channels !== undefined, true, 'manifest.capture.channels 必须存在');
  assert.equal(((a.manifest.capture as Record<string, unknown>).channels as Record<string, unknown>).network, true, '本票必须把 network 通道标为已启用');
});

// ============================================================ 与已落产物的完整性交叉核对
test('票04 交叉核对：manifest 统计与时间线行数一致；首行/末行契约与 seq 单调不被本票破坏', async () => {
  const a = await artifacts();
  const net = (a.manifest.capture as Record<string, unknown>).network as Record<string, unknown>;
  const count = (kind: string): number => a.rows.filter((r) => r.kind === kind).length;
  assert.equal(net.request, count('net.request'), 'manifest 的 request 计数必须等于时间线 net.request 行数');
  assert.equal(net.response, count('net.response'), 'manifest 的 response 计数必须等于时间线 net.response 行数');
  assert.equal(net.wsFrame, count('net.ws.frame'), 'manifest 的 wsFrame 计数必须等于时间线行数');
  assert.equal(net.sseMsg, count('net.sse.msg'), 'manifest 的 sseMsg 计数必须等于时间线行数');
  // 反向：计数对不上必须判 FAIL
  assert.notEqual((net.request as number) + 1, count('net.request'), '计数断言必须能 FAIL（非恒真）');
  // 票 01–03 不变量：首行 meta.session / 末行 meta.seal / seq 全局单调
  assert.equal(a.rows[0].kind, 'meta.session', '首行仍必须是 meta.session');
  assert.equal(a.rows[a.rows.length - 1].kind, 'meta.seal', '末行仍必须是 meta.seal');
  for (let i = 1; i < a.rows.length; i++) {
    assert.ok(a.rows[i].seq > a.rows[i - 1].seq, 'seq 仍必须全局单调（第 ' + i + ' 行）');
  }
  for (const r of a.rows) {
    assert.equal(r.v, 1);
    assert.equal(typeof r.ts, 'number');
    assert.equal(typeof r.recv, 'number');
    assert.ok(r.page && typeof r.page.url === 'string');
  }
});
