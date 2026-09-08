/**
 * build-evidence.js — 工单 14 证据包生成原型（throwaway，plan-only）
 *
 * 输入：09 六清单 analysis/（只读）+ run 原始目录 raw/（只读）
 * 输出：完整外发包 analysis/（七清单 + evidence/ + redaction/），绝不写回 run 目录与 09 原型目录。
 *
 * 用法：
 *   node build-evidence.js <runDir> <analysisDir> --out <bundleAnalysisDir> \
 *     [--shots all|rep-important|reps] [--structs all|reps] [--ws-frames trunc|full|none]
 *     [--ep-cap 8]
 *
 * 证据双写（ADR-0003）：清单条目保留 evidence:[seq]（A 类内网溯源，外发不可达），
 * 新增 evidencePack:["evidence/<file>#<seq>", …]（B 类证据包内必达）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { RedactEngine } = require('./redact-engine');

const RULES_PATH = path.join(__dirname, '..', '10-redaction-scope', 'rules-draft.json');
const ACTION_KINDS = ['click', 'focus', 'key', 'paste', 'input', 'nav', 'route', 'page-open'];
const EP_CAP_DEFAULT = 8;

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

// ---------- seq → 证据包落点 解析表 ----------
function buildSeqIndex(lines) {
  const idx = new Map(); // seq -> {file, media}
  for (const r of lines) {
    if (ACTION_KINDS.includes(r.kind)) idx.set(r.seq, { file: 'evidence/actions.ndjson', media: 'action' });
    else if (r.kind === 'net.request' || r.kind === 'net.response' || r.kind === 'net.failed') idx.set(r.seq, { file: 'evidence/network.ndjson', media: 'network' });
    else if (r.kind.startsWith('net.ws.')) idx.set(r.seq, { file: 'evidence/net-ws.ndjson', media: 'network-ws' });
    else if (r.kind === 'snap.mark') idx.set(r.seq, { file: 'evidence/page-states.ndjson', media: 'page-state' });
    else if (r.kind === 'net.body') idx.set(r.seq, { file: 'evidence/body-digests.ndjson', media: 'body-digest' });
    // meta.* 不入证据包（会话元数据走 evidence/index.json 头部声明）
  }
  return idx;
}

function packRefs(seqs, seqIndex, cap) {
  const refs = [];
  const resolve = (s) => {
    const e = seqIndex.get(s);
    return e ? `evidence/${path.basename(e.file)}#${s}` : null;
  };
  if (seqs.length <= cap) {
    for (const s of seqs) { const r = resolve(s); if (r) refs.push(r); }
  } else {
    const head = seqs.slice(0, 4), tail = seqs.slice(-4);
    for (const s of head) { const r = resolve(s); if (r) refs.push(r); }
    for (const s of tail) { const r = resolve(s); if (r && !refs.includes(r)) refs.push(r); }
  }
  return { refs, total: seqs.length, capped: seqs.length > cap };
}

// ---------- 规则库加载（只读复用 10 的 rules-draft.json + 14 内存补丁） ----------
// 【14 补丁 KR12-P14】实测 10 规则库 KR12 词表（session|jsessionid|phpsessid|aspsessionid|^sid$|^ssid$）
// 未覆盖 sugsid（sugrec 会话标识参数，长数字逗号串原样穿透）——属 10 规则库修正素材（见演示报告附录，
// 本票不改 10 的文件），14 侧在内存补一条等效规则兜底，并随 redaction/rules.json 快照如实标注。
function loadRulesWithPatch() {
  const rules = readJson(RULES_PATH);
  rules.keyRules.push({
    id: 'KR12-P14', target: 'paramKey', pattern: 'sugsid', action: 'hash', mediums: ['netUrl'],
    note: '【14 补丁】sugsid 会话标识：KR12 词表未覆盖（10 规则库修正素材，14 原型内存补样，未改 10 文件）',
  });
  return rules;
}

// ---------- 六清单 URL 字段脱敏（B1 修复） ----------
// 六清单继承自 09 样例（原标注「未脱敏、仅验证用」），其 URL 类字段此前未过脱敏规则；
// 本包生成时统一补过 redact-engine 的 URL 脱敏（netUrl 通道口径，与 10 规则一致）。
// 已核对的字段清单：correlation.forward/reverse/chains[].reqUrl（唯一 URL 值字段）；
// endpoints[].endpoint / pathPattern（路径模式，无 '?' 时 redactUrl 为幂等 no-op，统一过一遍兜底）；
// pages.urlPattern 为结构对象（host/path/queryKeys，无 query 值）；flows/snapshots/coverage 无 URL 值字段（已扫描核实）。
function redactSixListUrls(outDir, eng) {
  const hits = { correlationReqUrl: 0, endpointsUrlFields: 0 };
  const rw = (file, fn) => {
    const p = path.join(outDir, file);
    const doc = readJson(p);
    fn(doc);
    fs.writeFileSync(p, JSON.stringify(doc, null, 1));
  };
  rw('correlation.json', (doc) => {
    for (const listName of ['forward', 'reverse', 'chains']) {
      for (const row of doc[listName] || []) {
        if (typeof row.reqUrl === 'string') { row.reqUrl = eng.redactUrl(row.reqUrl, `correlation.${listName}.reqUrl`); hits.correlationReqUrl++; }
      }
    }
  });
  rw('endpoints.json', (doc) => {
    for (const ep of doc.endpoints || []) {
      if (typeof ep.endpoint === 'string') { ep.endpoint = eng.redactUrl(ep.endpoint, 'endpoints.endpoint'); hits.endpointsUrlFields++; }
      if (typeof ep.pathPattern === 'string') ep.pathPattern = eng.redactUrl(ep.pathPattern, 'endpoints.pathPattern');
    }
  });
  return hits;
}

// ---------- 主流程 ----------
function buildEvidenceBundle(runDir, analysisDir, outDir, opts) {
  const o = Object.assign({ shots: 'rep-important', structs: 'all', wsFrames: 'trunc', epCap: EP_CAP_DEFAULT }, opts);
  const runId = path.basename(runDir);
  const rules = loadRulesWithPatch();
  const eng = new RedactEngine(rules);

  // 读 timeline（只读）
  const tlPath = path.join(runDir, 'raw', 'timeline.ndjson');
  const lines = fs.readFileSync(tlPath, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const seqIndex = buildSeqIndex(lines);
  const session = lines.find((r) => r.kind === 'meta.session');

  fs.mkdirSync(outDir, { recursive: true });
  const evDir = path.join(outDir, 'evidence');
  fs.mkdirSync(evDir, { recursive: true });
  fs.mkdirSync(path.join(evDir, 'structs'), { recursive: true });
  fs.mkdirSync(path.join(evDir, 'screenshots'), { recursive: true });

  // 1) 复制六清单（原样），随后做 evidencePack 双写改写
  const listFiles = ['pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'snapshots.json', 'coverage.json'];
  for (const f of listFiles) fs.copyFileSync(path.join(analysisDir, f), path.join(outDir, f));

  // 1b) 六清单 URL 字段补过脱敏（B1 修复：先于 redaction/ 落盘，命中进 redaction/log.json 与 stats）
  const sixListHits = redactSixListUrls(outDir, eng);

  // 2) evidence/actions.ndjson —— 操作事件行（脱敏后）
  const actions = [];
  for (const r of lines) {
    if (!ACTION_KINDS.includes(r.kind)) continue;
    const row = { seq: r.seq, ts: r.ts, kind: r.kind, page: { url: eng.redactUrl(r.page && r.page.url, `seq:${r.seq}.page`) } };
    if (r.page && r.page.title) row.page.title = r.page.title;
    if (r.tgt && r.tgt.url) row.tgt = { url: eng.redactUrl(r.tgt.url, `seq:${r.seq}.tgt`) };
    if (r.key) row.key = r.key;
    if (r.target) {
      row.target = { tag: r.target.tag, path: r.target.path, ctrlType: r.target.ctrlType };
      if (r.target.name) row.target.name = eng.redactText(String(r.target.name), 'struct', `seq:${r.seq}.target.name`);
      if (r.target.href) row.target.href = eng.redactUrl(r.target.href, `seq:${r.seq}.target.href`);
      if (r.target.value != null) row.target.value = eng.redactText(String(r.target.value), 'action', `seq:${r.seq}.target.value`);
    }
    if (r.value != null && r.kind !== 'input') row.value = eng.redactText(String(r.value), 'action', `seq:${r.seq}.value`);
    if (r.valueLen != null) row.valueLen = r.valueLen;
    actions.push(row);
  }
  fs.writeFileSync(path.join(evDir, 'actions.ndjson'), actions.map((r) => JSON.stringify(r)).join('\n') + (actions.length ? '\n' : ''));

  // 3) evidence/network.ndjson —— 网络元数据行（url 脱敏；header 本样例 capture 未落，13 之后的 run 才有）
  const network = [];
  for (const r of lines) {
    if (r.kind !== 'net.request' && r.kind !== 'net.response' && r.kind !== 'net.failed') continue;
    const row = {
      seq: r.seq, ts: r.ts, kind: r.kind,
      page: { url: eng.redactUrl(r.page && r.page.url, `seq:${r.seq}.page`) },
      url: eng.redactUrl(r.url, `seq:${r.seq}.url`),
      method: r.method, resourceType: r.resourceType,
    };
    if (r.rid) row.rid = r.rid;
    if (r.for) row.for = r.for;
    if (r.isNav != null) row.isNav = r.isNav;
    if (r.status !== undefined) row.status = r.status;
    if (r.mimeType !== undefined) row.mimeType = r.mimeType;
    if (r.errorText) row.errorText = eng.redactText(r.errorText, 'netBody', `seq:${r.seq}.errorText`);
    if (r.timing) row.timing = r.timing;
    if (r.sizes) row.sizes = r.sizes;
    if (r.cache) row.cache = r.cache;
    if (r.byActionSeq) row.byActionSeq = r.byActionSeq;
    // 13 之后的 run 若带 headers：整体过 headerKey 键名规则（本样例无此字段，实证 hasHeaders=0）
    if (r.headers) row.headers = eng.redactJsonDeep(r.headers, 'netHeader', `seq:${r.seq}.headers`, 0, ['headerKey']);
    network.push(row);
  }
  fs.writeFileSync(path.join(evDir, 'network.ndjson'), network.map((r) => JSON.stringify(r)).join('\n') + (network.length ? '\n' : ''));

  // 4) evidence/net-ws.ndjson —— WS 帧计数与截断 payload（默认 trunc 200 字符）
  const wsRows = [];
  for (const r of lines) {
    if (!r.kind.startsWith('net.ws.')) continue;
    const row = { seq: r.seq, ts: r.ts, kind: r.kind, wsUrl: eng.redactUrl(r.wsUrl, `seq:${r.seq}.wsUrl`), page: { url: eng.redactUrl(r.page && r.page.url, `seq:${r.seq}.page`) } };
    if (r.kind === 'net.ws.frame') {
      row.direction = r.direction;
      if (r.payload != null) {
        const p = String(r.payload);
        // N6 修正：此前 slice(0,200) 对 full 档同样写死生效，导致 --ws-frames full 与 trunc 产出完全一致；
        // 现按档位分支：trunc 截 200，full 保留全量（none 已在上方分支置空）
        row.payloadTruncated = o.wsFrames !== 'full' && p.length > 200;
        row.payload = eng.redactText(o.wsFrames === 'full' ? p : (o.wsFrames === 'none' ? '' : p.slice(0, 200)), 'netBody', `seq:${r.seq}.payload`);
      }
    }
    wsRows.push(row);
  }
  const keptWs = o.wsFrames === 'none' ? wsRows.filter((r) => r.kind !== 'net.ws.frame') : wsRows;
  fs.writeFileSync(path.join(evDir, 'net-ws.ndjson'), keptWs.map((r) => JSON.stringify(r)).join('\n') + (keptWs.length ? '\n' : ''));

  // 5) evidence/body-digests.ndjson —— 网络 body 摘要（211e 实测 net.body=0 行 → 空文件；形态示例在 evidence/index.json）
  const bodyDigests = [];
  for (const r of lines) {
    if (r.kind !== 'net.body') continue;
    bodyDigests.push(digestBodyRow(r, eng));
  }
  fs.writeFileSync(path.join(evDir, 'body-digests.ndjson'), bodyDigests.map((r) => JSON.stringify(r)).join('\n') + (bodyDigests.length ? '\n' : ''));

  // 6) structs/ 与 screenshots/ 副本（按裁剪策略；先于 page-states，引用只指向实际入包文件）
  const pageStatesMeta = [];
  const shotMap = new Map(); // snapshotId -> shot file
  const structMap = new Map();
  for (const r of lines) {
    if (r.kind !== 'snap.mark') continue;
    pageStatesMeta.push({ seq: r.seq, snapshotId: r.snapshotId, ts: r.ts, why: r.why, important: !!r.important, page: r.page, stable: r.stable, byActionSeq: r.byActionSeq, hasShot: !!(r.shot && r.shot.file), hasStruct: !!(r.struct && r.struct.file) });
    if (r.shot && r.shot.file) shotMap.set(r.snapshotId, path.join(runDir, r.shot.file));
    if (r.struct && r.struct.file) structMap.set(r.snapshotId, path.join(runDir, r.struct.file));
  }
  const identityReps = new Set(readJson(path.join(analysisDir, 'snapshots.json')).groups.map((g) => g.repSeq));
  const repIds = new Set(pageStatesMeta.filter((p) => identityReps.has(p.seq)).map((p) => p.snapshotId));
  const importantIds = new Set(pageStatesMeta.filter((p) => p.important).map((p) => p.snapshotId));
  const structWant = (sid) => o.structs === 'all' || (o.structs === 'reps' && repIds.has(sid));
  const shotWant = (sid) => o.shots === 'all' || (o.shots === 'reps' && repIds.has(sid)) || (o.shots === 'rep-important' && (repIds.has(sid) || importantIds.has(sid)));
  const structCopied = [], shotsCopied = [];
  for (const [sid, src] of structMap) {
    if (!structWant(sid)) continue;
    const st = eng.redactStruct(readJson(src), `struct:${sid}`);
    fs.writeFileSync(path.join(evDir, 'structs', `${sid}.json`), JSON.stringify(st, null, 1));
    structCopied.push({ snapshotId: sid, seq: pageStatesMeta.find((p) => p.snapshotId === sid).seq });
  }
  for (const [sid, src] of shotMap) {
    if (!shotWant(sid)) continue;
    fs.copyFileSync(src, path.join(evDir, 'screenshots', `${sid}.png`));
    shotsCopied.push(sid);
  }
  const structCopiedSet = new Set(structCopied.map((x) => x.snapshotId));
  const shotCopiedSet = new Set(shotsCopied);

  // 6b) evidence/page-states.ndjson —— 页面状态证据（每 kept 快照；shot/struct 引用只指向实际入包文件）
  const pageStates = [];
  for (const m of pageStatesMeta) {
    const row = {
      seq: m.seq, snapshotId: m.snapshotId, ts: m.ts, why: m.why, important: m.important,
      page: { url: eng.redactUrl(m.page && m.page.url, `seq:${m.seq}.page`) },
    };
    if (m.page && m.page.title) row.page.title = m.page.title;
    if (m.stable) row.stable = { waitMs: m.stable.waitMs, readyState: m.stable.readyState };
    if (m.byActionSeq) row.byActionSeq = m.byActionSeq;
    // 快照瘦身语义（09 定案）：未入包成员 B 类明细不展开，保留 seq 证据并如实标注 omittedInBundle
    if (m.hasShot) {
      row.shot = shotCopiedSet.has(m.snapshotId) ? { ref: `evidence/screenshots/${m.snapshotId}.png` } : { omittedInBundle: true, policy: o.shots };
    }
    if (m.hasStruct) {
      row.struct = structCopiedSet.has(m.snapshotId) ? { ref: `evidence/structs/${m.snapshotId}.json` } : { omittedInBundle: true, policy: o.structs };
    }
    pageStates.push(row);
  }
  fs.writeFileSync(path.join(evDir, 'page-states.ndjson'), pageStates.map((r) => JSON.stringify(r)).join('\n') + (pageStates.length ? '\n' : ''));


  // 8) evidence/index.json —— 证据包唯一入口
  const evIndex = {
    v: 1,
    kind: 'b-archive.evidence.index',
    runId,
    generatedAt: Date.now(),
    selfContained: true,
    note: '本证据包为 A 类（raw/）的已脱敏副本，不依赖 raw/ 即可独立复核六清单结论；视觉介质（截图）走人工复核清单（redaction/review-checklist.md）。',
    session: session ? {
      targetUrl: eng.redactUrl(session.targetUrl, 'meta.session.targetUrl'),
      startedAt: session.ts, sealedAt: (lines.find((r) => r.kind === 'meta.seal') || {}).ts || null,
      timelineRows: lines.length,
    } : null,
    navigation: [
      '读档路径：analysis/index.json → 六清单条目 evidencePack 引用（如 evidence/page-states.ndjson#159）→ 直接打开对应文件按 seq 定位（两跳以内）。',
      'actions.ndjson=操作事件行；network.ndjson=请求/响应元数据行；net-ws.ndjson=WebSocket；page-states.ndjson=页面状态（每快照一行，含截图/结构树引用）；structs/=<结构树 JSON>；screenshots/=页面截图。',
      '某 seq 属于哪个文件不确定时：本文件 seqIndex 段给出各文件覆盖的 kind 与 seq 区间。',
    ],
    media: {
      'actions.ndjson': { rows: actions.length, kinds: ACTION_KINDS, required: '必选（回答「点击/输入了什么」）' },
      'network.ndjson': { rows: network.length, required: '必选（回答「网络发生了什么」）' },
      'net-ws.ndjson': { rows: keptWs.length, required: '按需（本样例 WS 为日志/推送通道，payload 默认截断 200 字符）' },
      'body-digests.ndjson': { rows: bodyDigests.length, required: '按需（本样例 capture 期未落任何 net.body——02 白名单 xhr/fetch 且本站未命中；行形态见 shapes）' },
      'page-states.ndjson': { rows: pageStates.length, required: '必选（页面状态与截图/结构树的锚点行）' },
      'structs/': { files: structCopied.length, required: '必选（回答「页面有哪些组件」；07 struct-v0.1，文本已过脱敏规则）' },
      'screenshots/': { files: shotsCopied.length, policy: o.shots, required: '必选（回答「页面看起来怎样」；身份代表 + important 全留；视觉介质走人工复核）' },
    },
    shapes: {
      'body-digests.ndjson': {
        note: '本样例零真实 net.body 行；以下为形态示例（DEMO_ 假值，非本 run 数据）。',
        demoRow: { seq: 0, demo: true, for: 123, kind: 'net.body', digest: { keys: ['code', 'data.list[]', 'data.total'], sample: { code: 0, 'data.total': 42 }, truncated: true, origBytes: 8912, sampleBytes: 512 } },
      },
    },
    seqIndex: seqIndexRanges(lines, o.wsFrames ? o : { wsFrames: o.wsFrames }),
  };
  fs.writeFileSync(path.join(evDir, 'index.json'), JSON.stringify(evIndex, null, 1));

  // 9) redaction/ 三件（补造最小样例——09 样例 run 的 analysis 无 redaction/，如实标注）
  const rdDir = path.join(outDir, 'redaction');
  fs.mkdirSync(rdDir, { recursive: true });
  const rulesSnapshot = rules; // 使用与本次生成一致的规则（含 14 内存补丁 KR12-P14），保证包内快照可复核
  rulesSnapshot.note = (rulesSnapshot.note || '') + '｜【14 补造标注】本文件为规则快照（10 定案形态），由 14 原型按 10 的 rules-draft.json 原样落盘，另含一条 14 内存补丁规则 KR12-P14（sugsid，KR12 词表未覆盖，10 规则库修正素材；未改 10 文件）。';
  fs.writeFileSync(path.join(rdDir, 'rules.json'), JSON.stringify(rulesSnapshot, null, 1));
  const st = eng.stats();
  const logDoc = {
    v: 1, kind: 'b-archive.redaction-log', ruleProfile: eng.profile,
    note: '脱敏日志（10 定案形态：medium/where/rule/action/valueFp，不含原值）。【14 补造标注】09 样例 run 的 analysis/ 历史上无 redaction/ 三件，本文件由 14 原型在生成证据包时现生成，非 10 原型历史产物。',
    entries: eng.log, stats: st,
  };
  fs.writeFileSync(path.join(rdDir, 'log.json'), JSON.stringify(logDoc, null, 1));
  fs.writeFileSync(path.join(rdDir, 'review-checklist.md'), buildReviewChecklist(runId, shotsCopied, pageStates, o.shots));

  // 10) 六清单 evidencePack 双写 + 顶层 index.json 重写
  const doubled = applyDoubleWrite(outDir, seqIndex, o.epCap);
  const topLevelIndex = readJson(path.join(analysisDir, 'index.json'));
  topLevelIndex.selfContained = true;
  topLevelIndex.selfContainedNote = '本包不含任何 A 类（raw/）依赖；evidence 双写：evidence=[seq] 内网溯源（外发不可达），evidencePack=证据包内可达条目（两跳以内）。';
  topLevelIndex.entries.evidence = 'evidence/index.json';
  topLevelIndex.evidence = {
    index: 'evidence/index.json',
    selfContained: true,
    mediaSummary: Object.fromEntries(Object.entries(evIndex.media).map(([k, v]) => [k, v.rows != null ? v.rows : v.files])),
  };
  // 保留 09 样例 index.json 的 redaction 诚实标注（B1 修复：此前被整体覆盖，「未脱敏」字样消失）
  const srcRedactionNote = typeof topLevelIndex.redaction === 'string' ? topLevelIndex.redaction : null;
  topLevelIndex.redaction = {
    profile: eng.profile,
    rulesFile: 'redaction/rules.json',
    log: 'redaction/log.json',
    reviewChecklist: 'redaction/review-checklist.md',
    mediaCoverage: { textAuto: ['netHeader', 'netUrl', 'netBody', 'struct', 'action'], manualReview: ['screenshot'] },
    stats: st,
    sourceNote: srcRedactionNote ? `继承自 09 样例 index.json 的原标注：「${srcRedactionNote}」（六清单历史状态）` : null,
    note: '【14 补造标注】redaction/ 三件由 14 原型现生成（10 定案形态），非 10 原型历史产物。六清单继承自 09 样例（原标注：未脱敏、仅验证用），本包生成时已对其 URL 类字段（correlation.forward/reverse/chains 的 reqUrl、endpoints 的 endpoint/pathPattern）补过 netUrl 通道脱敏，规则含 14 内存补丁 KR12-P14（sugsid，10 规则库修正素材）；六清单其余文本字段（标题/键名/统计值等）保持 09 原样、未逐条过规则，如实声明。',
  };
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(topLevelIndex, null, 1));

  return { runId, outDir, evIndex, stats: st, doubled, structCopied: structCopied.length, shotsCopied: shotsCopied.length, sixListHits };
}

function digestBodyRow(r, eng) {
  // body 摘要：键结构 + 截断采样值（默认前 2KB），全部过 netBody 脱敏
  let parsed = null, isJson = false;
  const text = typeof r.body === 'string' ? r.body : (r.bodyRef ? null : String(r.body || ''));
  if (text) { try { parsed = JSON.parse(text); isJson = true; } catch (e) { /* 非 JSON */ } }
  const digest = { truncated: !!r.truncated, origBytes: r.size != null ? r.size : (text || '').length };
  if (isJson) {
    digest.keys = collectKeys(parsed, 3);
    digest.sample = eng.redactJsonDeep(truncateSample(parsed), 'netBody', `seq:${r.seq}.body`);
  } else if (text) {
    digest.sampleText = eng.redactText(text.slice(0, 2048), 'netBody', `seq:${r.seq}.body`);
    digest.sampleBytes = Math.min(text.length, 2048);
  }
  return { seq: r.seq, for: r.for, kind: 'net.body.digest', digest };
}
function collectKeys(node, depth) {
  const keys = [];
  const walk = (n, p, d) => {
    if (d > depth || n == null || typeof n !== 'object') return;
    if (Array.isArray(n)) { if (n.length) walk(n[0], p + '[]', d + 1); return; }
    for (const [k, v] of Object.entries(n)) {
      keys.push(p ? `${p}.${k}` : k);
      if (v != null && typeof v === 'object') walk(v, p ? `${p}.${k}` : k, d + 1);
    }
  };
  walk(node, '', 0);
  return keys.slice(0, 40);
}
function truncateSample(node) {
  if (node == null || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.slice(0, 3).map(truncateSample);
  const out = {};
  for (const [k, v] of Object.entries(node)) out[k] = v != null && typeof v === 'object' ? truncateSample(v) : (typeof v === 'string' && v.length > 128 ? v.slice(0, 128) + '…' : v);
  return out;
}

function seqIndexRanges(lines, o) {
  // 每文件：kind 集合 + seq min/max（供读档方按 seq 定位文件）；net-ws 按实际入包行计算（ws=none 时帧不入包）
  const byFile = new Map();
  for (const r of lines) {
    let f = null;
    if (ACTION_KINDS.includes(r.kind)) f = 'actions.ndjson';
    else if (r.kind === 'net.request' || r.kind === 'net.response' || r.kind === 'net.failed') f = 'network.ndjson';
    else if (r.kind.startsWith('net.ws.')) f = 'net-ws.ndjson';
    else if (r.kind === 'snap.mark') f = 'page-states.ndjson';
    else if (r.kind === 'net.body') f = 'body-digests.ndjson';
    if (!f) continue;
    if (f === 'net-ws.ndjson' && o && o.wsFrames === 'none' && r.kind === 'net.ws.frame') continue;
    if (!byFile.has(f)) byFile.set(f, { kinds: new Set(), min: r.seq, max: r.seq });
    const e = byFile.get(f);
    e.kinds.add(r.kind); e.min = Math.min(e.min, r.seq); e.max = Math.max(e.max, r.seq);
  }
  return Object.fromEntries([...byFile.entries()].map(([f, e]) => [f, { kinds: [...e.kinds].sort(), seqRange: [e.min, e.max] }]));
}

function applyDoubleWrite(outDir, seqIndex, cap) {
  const report = { pages: 0, flows: 0, endpoints: 0, endpointsCapped: 0 };
  const rewrite = (file, fn) => {
    const p = path.join(outDir, file);
    const doc = readJson(p);
    fn(doc);
    fs.writeFileSync(p, JSON.stringify(doc, null, 1));
  };
  rewrite('pages.json', (doc) => {
    for (const pg of doc.pages) {
      const { refs, total, capped } = packRefs(pg.evidence, seqIndex, Infinity);
      pg.evidencePack = refs; pg.evidencePackTotal = total; pg.evidencePackCapped = capped;
      report.pages++;
    }
  });
  rewrite('flows.json', (doc) => {
    for (const fl of doc.flows) for (const stp of fl.steps) {
      const seqs = [...(stp.snaps || [])];
      if (fl.pageOpenSeq) seqs.unshift(fl.pageOpenSeq);
      const { refs, total } = packRefs(seqs, seqIndex, Infinity);
      stp.evidencePack = refs; stp.evidencePackTotal = total;
      report.flows++;
    }
  });
  rewrite('endpoints.json', (doc) => {
    for (const ep of doc.endpoints) {
      const { refs, total, capped } = packRefs(ep.evidence, seqIndex, cap);
      ep.evidencePack = refs; ep.evidencePackTotal = total; ep.evidencePackCapped = capped;
      if (capped) report.endpointsCapped++;
      report.endpoints++;
    }
  });
  rewrite('correlation.json', (doc) => {
    for (const c of doc.forward || []) {
      if (c.actionSeq != null) { const e = seqIndex.get(c.actionSeq); if (e) c.actionPack = `evidence/${path.basename(e.file)}#${c.actionSeq}`; }
      const re = seqIndex.get(c.reqSeq); if (re) c.reqPack = `evidence/${path.basename(re.file)}#${c.reqSeq}`;
    }
    for (const ch of doc.chains || []) {
      const e = seqIndex.get(ch.actionSeq); if (e) ch.actionPack = `evidence/${path.basename(e.file)}#${ch.actionSeq}`;
      const re = seqIndex.get(ch.reqSeq); if (re) ch.reqPack = `evidence/${path.basename(re.file)}#${ch.reqSeq}`;
    }
  });
  return report;
}

function buildReviewChecklist(runId, shotIds, pageStates, policy) {
  const bySid = new Map(pageStates.map((p) => [p.snapshotId, p]));
  const rows = shotIds.map((sid) => {
    const p = bySid.get(sid);
    return `| ${sid} | evidence/screenshots/${sid}.png | seq=${p.seq} | why=${p.why} | ${p.important ? 'important' : '身份代表'} | ${p.page.title || ''} |`;
  });
  return `# 人工复核清单（review checklist）

> 【14 补造标注】09 样例 run 的 analysis/ 历史上无 redaction/ 三件；本清单由 14 证据包原型按 10 定案形态现生成，非 10 原型历史产物。
> 依据 10 定案：截图与视频不做自动脱敏，外传前由人过目确认。证据包 screenshots/ 裁剪策略：${policy}。

runId: ${runId}
状态: 待人工复核（外传前逐条确认画面内无敏感信息）

| snapshotId | 包内路径 | 时间线锚点 | 触发原因 | 取留依据 | 页面标题 |
|---|---|---|---|---|---|
${rows.join('\n')}

复核结论: （外传前由人填写：每行 PASS / 需处理）
`;
}

// ---------- CLI ----------
if (require.main === module) {
  const args = process.argv.slice(2);
  const runDir = args[0], analysisDir = args[1];
  const get = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
  const outDir = get('--out', null);
  if (!runDir || !analysisDir || !outDir) {
    console.error('用法: node build-evidence.js <runDir> <analysisDir> --out <bundleAnalysisDir> [--shots all|rep-important|reps] [--structs all|reps] [--ws-frames trunc|full|none] [--ep-cap 8]');
    process.exit(1);
  }
  const r = buildEvidenceBundle(runDir, analysisDir, outDir, {
    shots: get('--shots', 'rep-important'),
    structs: get('--structs', 'all'),
    wsFrames: get('--ws-frames', 'trunc'),
    epCap: Number(get('--ep-cap', EP_CAP_DEFAULT)),
  });
  console.log('== 14 证据包生成 ==');
  console.log('runId:', r.runId);
  console.log('外发包目录:', r.outDir);
  console.log('脱敏日志命中:', JSON.stringify(r.stats));
  console.log('六清单 URL 字段补脱敏:', JSON.stringify(r.sixListHits));
  console.log('双写改写:', JSON.stringify(r.doubled));
  console.log(`structs 副本: ${r.structCopied}，screenshots 副本: ${r.shotsCopied}`);
}

module.exports = { buildEvidenceBundle, buildSeqIndex, packRefs };
