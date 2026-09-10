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
// 【14 修复·F1】ACTION_KINDS 白名单必须覆盖 schema §4 全部 `action.*` 动作 kind（本 harness 用裸 kind）。
// 此前白名单只列 8 个（漏 change/submit/contextmenu/page-close），14 的验证样本恰好没有 submit/change，
// 导致 22 登录表单首次命中时 raw 有 submit(seq21)/change(seq18) 却未进包 → 包内 seq21 被 flows/correlation/
// endpoints 引用却无正文（悬空）。契约（schema §4 12 kind + 05 定案的 action.note）是对的，实现补全即可。
// 口径（14 Answer 第 1 条「必选=操作事件行」）：凡时间线中的 `action.*` 操作事件行一律入包；
// `action.note`（05 定案的手动业务备注）同属操作事件行，纳入。
const ACTION_KINDS = [
  'click', 'contextmenu', 'input', 'change', 'submit', 'focus',
  'key', 'paste', 'nav', 'route', 'page-open', 'page-close',
  // = action.note（05 定案手动业务备注）。本 harness 的 raw 写入用**前缀形态** `action.note`；
  // 同时兼容裸 `note`，两种形态都入包。
  'action.note', 'note',
];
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
    // 【14 修复·F2/D1】download.record 独立介质：不混进 actions 白名单（kind 非 action.*），
    // 单列 downloads.ndjson 更清晰；15 定案「元数据外发、文件内容不外发」。
    else if (r.kind === 'download.record') idx.set(r.seq, { file: 'evidence/downloads.ndjson', media: 'download' });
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

// ---------- 【14 修复·F2/D1】download.record → 证据包与下载汇总 ----------
// 契约依据：15 定案（下载文件内容默认不进外发包，只保留 download.record 元数据）+
// 22 硬断言③（点击下载 → download.* → 与触发点击、关联请求可对应）。
// 现象：raw 里 seq57/58 有真实 download.record，但六清单与 evidence/ 介质表均无下载字段，
// 外部 AI 只能看到 GET /api/export → net.failed(ERR_ABORTED)，误判「导出失败」。
const TERMINAL_DL_STATES = new Set(['finished', 'canceled', 'interrupted', 'failed']);

/** 文件名脱敏：优先用 raw 的 suggestedFilenameRedacted（organize 期 10 掩码预览），再兜底原值；只输出脱敏后值。 */
function redactDownloadFilename(raw, eng, where) {
  if (!raw) return null;
  const src = raw.suggestedFilenameRedacted != null ? raw.suggestedFilenameRedacted : raw.suggestedFilename;
  if (src == null) return null;
  return eng.redactText(String(src), 'action', where);
}

/** 全部 download.record 行（各态）→ 已脱敏证据行。raw 有的一并保留，缺失不强造；文件内容不入包。 */
function buildDownloadRows(lines, eng) {
  const rows = [];
  // 同名文件名跨态回填：raw 只在 started 行带 suggestedFilename，finished 行省略；
  // 同一 downloadId 的文件名是客观事实，回填让只读 finished 行的读档方也能看到文件名（不新造值）。
  const nameById = new Map(), srcById = new Map();
  for (const r of lines) {
    if (r.kind !== 'download.record' || r.downloadId == null) continue;
    if (!nameById.has(r.downloadId)) nameById.set(r.downloadId, redactDownloadFilename(r, eng, `seq:${r.seq}.suggestedFilename`));
    if (!srcById.has(r.downloadId) && r.sourceType != null) srcById.set(r.downloadId, r.sourceType);
  }
  for (const r of lines) {
    if (r.kind !== 'download.record') continue;
    const row = {
      seq: r.seq, ts: r.ts, kind: 'download.record',
      downloadId: r.downloadId,
      page: { url: eng.redactUrl(r.page && r.page.url, `seq:${r.seq}.page`) },
      url: eng.redactUrl(r.url, `seq:${r.seq}.url`),
      suggestedFilenameRedacted: redactDownloadFilename(r, eng, `seq:${r.seq}.suggestedFilename`) || (r.downloadId != null ? nameById.get(r.downloadId) : null) || null,
      // sourceType 跨态回填（finished 行通常省略；只搬同一 download 已存在的值，不新造）
      sourceType: r.sourceType != null ? r.sourceType : (r.downloadId != null ? srcById.get(r.downloadId) : undefined) || null,
      state: r.state,
    };
    // 15 定案字段（按 raw 实际有的一并保留；缺失不强造）
    for (const k of ['triggerSeq', 'requestSeq', 'requestResourceType', 'size', 'sha256', 'magicBytes', 'follows', 'stage']) {
      if (r[k] !== undefined && r[k] !== null) row[k] = r[k];
    }
    if (r.textHeadSample != null) row.textHeadSample = eng.redactText(String(r.textHeadSample), 'netBody', `seq:${r.seq}.textHeadSample`);
    if (r.error != null) row.error = eng.redactText(String(r.error), 'netBody', `seq:${r.seq}.error`);
    // 15 定案：下载文件内容默认不进外发包（savedPath 指向 A 类 blobs/download，不外发）
    row.contentIncluded = false;
    rows.push(row);
  }
  return rows;
}

/** 下载汇总（additive 进 coverage.json）：让外部 AI 直接回答「用户是否下载了文件、结果如何」。 */
function buildDownloadsSummary(lines, seqIndex, eng) {
  const byId = new Map();
  for (const r of lines) {
    if (r.kind !== 'download.record') continue;
    if (!byId.has(r.downloadId)) byId.set(r.downloadId, []);
    byId.get(r.downloadId).push(r);
  }
  const out = [];
  for (const [id, list] of byId) {
    list.sort((a, b) => a.seq - b.seq);
    const start = list.find((x) => x.state === 'started') || list[0];
    const term = [...list].reverse().find((x) => TERMINAL_DL_STATES.has(x.state)) || null;
    const fin = list.find((x) => x.state === 'finished') || null;
    const refs = list.map((x) => {
      const e = seqIndex.get(x.seq);
      return e ? `evidence/${path.basename(e.file)}#${x.seq}` : null;
    }).filter(Boolean);
    out.push({
      downloadId: id,
      sourceType: start.sourceType != null ? start.sourceType : null,
      triggerSeq: start.triggerSeq != null ? start.triggerSeq : null,
      requestSeq: start.requestSeq != null ? start.requestSeq : null,
      requestResourceType: start.requestResourceType != null ? start.requestResourceType : null,
      suggestedFilenameRedacted: redactDownloadFilename(start, eng, `downloads.${id}.filename`),
      states: list.map((x) => x.state),
      state: term ? term.state : (list[list.length - 1] || {}).state || null,
      terminal: !!term,
      size: fin && fin.size != null ? fin.size : (start.size != null ? start.size : null),
      sha256: fin && fin.sha256 != null ? fin.sha256 : (start.sha256 != null ? start.sha256 : null),
      seqs: list.map((x) => x.seq),
      evidencePack: refs,
    });
  }
  out.sort((a, b) => (a.triggerSeq || 0) - (b.triggerSeq || 0));
  return out;
}

/** 【D2】把下载汇总 additive 合并进包内 coverage.json（不改 09/11 既有冻结字段）。 */
function applyDownloadCoverage(outDir, downloads) {
  if (!downloads.length) return { downloads: 0 };
  const p = path.join(outDir, 'coverage.json');
  const doc = readJson(p);
  doc.downloads = downloads;      // additive：09/11 均无此键
  doc.downloadsNote = '【14 接线·additive，兑现 15 定案】download.record 汇总。state=终态（finished/canceled/interrupted/failed；' +
    '无终态则取最后一条）；evidencePack 指向 evidence/downloads.ndjson#<seq>，可读到每条 started/finished 行并按 seq 定位；' +
    'triggerSeq=触发点击（byActionSeq 到达序，非因果；08 口径），requestSeq=url 相等配对的 net.request。' +
    '文件内容默认不进外发包（contentIncluded=false，15 定案）。';
  fs.writeFileSync(p, JSON.stringify(doc, null, 1));
  return { downloads: downloads.length };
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
    // 【14 修复·F1/N-1】net.failed 的失败原因字段名是 `failureText`（capture 实际落盘字段），
    // 此前只搬 errorText → 包内 net.failed 行没有任何失败原因（raw 的 ERR_ABORTED 在包内丢失，
    // 外部读档方只见一个无理由的 net.failed）。与 errorText 同策略：存在才搬、过 netBody 脱敏。
    if (r.failureText) row.failureText = eng.redactText(r.failureText, 'netBody', `seq:${r.seq}.failureText`);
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

  // 5b) evidence/downloads.ndjson —— 下载记录元数据（15 定案：元数据入包、文件内容不入包）
  const downloadRows = buildDownloadRows(lines, eng);
  fs.writeFileSync(path.join(evDir, 'downloads.ndjson'), downloadRows.map((r) => JSON.stringify(r)).join('\n') + (downloadRows.length ? '\n' : ''));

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
      // 【14 修复·F2/D3】补回 raw kind 标记：此前 page-states 行不带 kind，导致「raw 有 snap.mark、
      // 包内行无法识别为 snap.mark」——与 F1/F2 同类（raw 事实在包内丢失 kind 归属）。H 项断言发现。
      seq: m.seq, ts: m.ts, kind: 'snap.mark', snapshotId: m.snapshotId, why: m.why, important: m.important,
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
  // 【14 修复·F4/S-9】navigation 的示例 seq 必须来自本 run 实际数据（此前硬编码 baidu 样本的 #159，
  // 本 run page-states 区间 [15,75]，159 不存在 → stale 越界示例）。取本 run 第一条 page-states 行 seq。
  const examplePsSeq = pageStates.length ? pageStates[0].seq : null;
  // 【14 修复·F3/N-3】shapes 说明必须由本 run 实际数据驱动：有真实 net.body 行时不再声称「零行/未落任何 net.body」。
  const bodyDigestShapes = bodyDigests.length === 0
    ? {
      note: '本 run 无 net.body 行；以下为行形态示例（DEMO_ 假值，非本 run 数据）。',
      demoRow: { seq: 0, demo: true, for: 123, kind: 'net.body', digest: { keys: ['code', 'data.list[]', 'data.total'], sample: { code: 0, 'data.total': 42 }, truncated: true, origBytes: 8912, sampleBytes: 512 } },
    }
    : {
      note: `本 run 有 ${bodyDigests.length} 条真实 net.body 行（见 evidence/body-digests.ndjson）。行形态：seq/for/kind + digest{ keys=键结构（深度截断）, sample/sampleText=截断采样（已过 netBody 脱敏）, origBytes, truncated }。`,
    };
  const evIndex = {
    v: 1,
    kind: 'b-archive.evidence.index',
    runId,
    generatedAt: Date.now(),
    selfContained: true,
    note: '本证据包为 A 类（raw/）的已脱敏副本，不依赖 raw/ 即可独立复核六清单结论；视觉介质（截图）走人工复核清单（redaction/review-checklist.md）。' +
      '本包自包含：正文若提及采集现场的过程记录（如原始时间轴的生成依据、整理程序的运行时刻），均属说明性引用，本包内不含该等包外文件，也不构成可打开的包内路径。',
    session: session ? {
      targetUrl: eng.redactUrl(session.targetUrl, 'meta.session.targetUrl'),
      startedAt: session.ts, sealedAt: (lines.find((r) => r.kind === 'meta.seal') || {}).ts || null,
      timelineRows: lines.length,
    } : null,
    navigation: [
      '读档路径：analysis/index.json → 六清单条目 evidencePack 引用（如 ' +
        (examplePsSeq != null ? `evidence/page-states.ndjson#${examplePsSeq}` : 'evidence/page-states.ndjson#<seq>') +
        '）→ 直接打开对应文件按 seq 定位（两跳以内）。',
      'actions.ndjson=操作事件行；network.ndjson=请求/响应元数据行；net-ws.ndjson=WebSocket；page-states.ndjson=页面状态（每快照一行，含截图/结构树引用）；downloads.ndjson=下载记录元数据（download.record，含 sourceType/triggerSeq/requestSeq/state；文件内容不入包）；structs/=<结构树 JSON>；screenshots/=页面截图。',
      '某 seq 属于哪个文件不确定时：本文件 seqIndex 段给出各文件覆盖的 kind 与 seq 区间。',
    ],
    media: {
      'actions.ndjson': { rows: actions.length, kinds: ACTION_KINDS, required: '必选（回答「点击/输入了什么」）' },
      'network.ndjson': { rows: network.length, required: '必选（回答「网络发生了什么」）' },
      'net-ws.ndjson': { rows: keptWs.length, required: '按需（WebSocket 帧介质；02 白名单命中时落行，payload 默认截断 200 字符；行形态见 shapes）' },
      'body-digests.ndjson': { rows: bodyDigests.length, required: '按需（网络 body 摘要介质：02 白名单 xhr/fetch 命中时落行，取键结构 + 截断采样；行形态见 shapes）' },
      'downloads.ndjson': { rows: downloadRows.length, required: '必选含下载时（回答「用户是否下载了文件、结果如何」；15 定案：只记元数据 sourceType/triggerSeq/requestSeq/state，文件内容不入包 contentIncluded=false）' },
      'page-states.ndjson': { rows: pageStates.length, required: '必选（页面状态与截图/结构树的锚点行）' },
      'structs/': { files: structCopied.length, required: '必选（回答「页面有哪些组件」；07 struct-v0.1，文本已过脱敏规则）' },
      'screenshots/': { files: shotsCopied.length, policy: o.shots, required: '必选（回答「页面看起来怎样」；身份代表 + important 全留；视觉介质走人工复核）' },
    },
    shapes: {
      'body-digests.ndjson': bodyDigestShapes,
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
  // 【D2】download 汇总只算一次：既 additive 进 coverage.json，也标注进 flows 的相关步（09/11 冻结字段不动）。
  const downloads = buildDownloadsSummary(lines, seqIndex, eng);
  const doubled = applyDoubleWrite(outDir, seqIndex, o.epCap, downloads);
  const dlCov = applyDownloadCoverage(outDir, downloads);
  if (dlCov.downloads) console.log('  downloads 汇总进 coverage.json: ' + dlCov.downloads + ' 条（each 带 evidencePack 指向 evidence/downloads.ndjson#<seq>）');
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
    else if (r.kind === 'download.record') f = 'downloads.ndjson';   // 【F2/D1】独立下载介质
    if (!f) continue;
    if (f === 'net-ws.ndjson' && o && o.wsFrames === 'none' && r.kind === 'net.ws.frame') continue;
    if (!byFile.has(f)) byFile.set(f, { kinds: new Set(), min: r.seq, max: r.seq });
    const e = byFile.get(f);
    e.kinds.add(r.kind); e.min = Math.min(e.min, r.seq); e.max = Math.max(e.max, r.seq);
  }
  return Object.fromEntries([...byFile.entries()].map(([f, e]) => [f, { kinds: [...e.kinds].sort(), seqRange: [e.min, e.max] }]));
}

function applyDoubleWrite(outDir, seqIndex, cap, downloads) {
  const report = { pages: 0, flows: 0, endpoints: 0, endpointsCapped: 0, downloadsAnnotated: 0 };
  downloads = downloads || [];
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
    for (const fl of doc.flows) {
      const steps = fl.steps || [];
      for (let i = 0; i < steps.length; i++) {
        const stp = steps[i];
        const seqs = [...(stp.snaps || [])];
        if (fl.pageOpenSeq) seqs.unshift(fl.pageOpenSeq);
        const { refs, total } = packRefs(seqs, seqIndex, Infinity);
        // 【D2】把触发点落在本步 seq 窗口内的下载挂到该步（additive：downloads[] + evidencePack 合并）。
        // 窗口 = [本步 startSnapSeq, 下一步 startSnapSeq)；末步到 +∞。triggerSeq 属 08 byActionSeq 到达序（非因果）。
        const lower = stp.startSnapSeq != null ? stp.startSnapSeq : (stp.snaps && stp.snaps[0]) || 0;
        const next = steps[i + 1];
        const upper = next && next.startSnapSeq != null ? next.startSnapSeq : Infinity;
        const mine = downloads.filter((d) => d.triggerSeq != null && d.triggerSeq >= lower && d.triggerSeq < upper);
        if (mine.length) {
          stp.downloads = mine.map((d) => ({
            downloadId: d.downloadId, state: d.state, sourceType: d.sourceType,
            triggerSeq: d.triggerSeq, requestSeq: d.requestSeq, size: d.size,
            evidencePack: d.evidencePack,
          }));
          for (const d of mine) for (const rf of d.evidencePack) if (!refs.includes(rf)) refs.push(rf);
          report.downloadsAnnotated += mine.length;
        }
        stp.evidencePack = refs; stp.evidencePackTotal = refs.length;
        report.flows++;
      }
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

module.exports = {
  buildEvidenceBundle, buildSeqIndex, packRefs, ACTION_KINDS,
  // 【F2/D3】契约要求「raw 有 ⇒ 包内必须有」的 kind 集合（供 assert-evidence-reachable 枚举比对）
  REQUIRED_KIND_FILE: (() => {
    const m = new Map();
    for (const k of ACTION_KINDS) m.set(k, 'evidence/actions.ndjson');
    for (const k of ['net.request', 'net.response', 'net.failed']) m.set(k, 'evidence/network.ndjson');
    m.set('snap.mark', 'evidence/page-states.ndjson');
    m.set('download.record', 'evidence/downloads.ndjson');
    return m;
  })(),
};
