/**
 * 独立审查探针公共库（reviewer 自写，不引用实现方任何 probe 文件）。
 * 用法：const L = require('./probe-lib.js');  require 目标构建的 dist 模块。
 * 所有秘密均为 DEMO 假值。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const BASE_TS = 1789000000000;

const fp = (v) => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);

/** 判别式秘密（demoware，勿用于真实数据）。 */
const SEC = {
  // 1) 无任何值形态规则可命中的不透明混合串（键名/上下文通道是唯一防线）
  K_MAP_A: 'Qz9xT2mKvR4t',
  K_MAP_B: 'Yh4nBp7cWd3L',
  K_NEST: 'Jd5wSg2nFt8B',
  K_MULTI: 'Rm6uEk3vZc7P',   // 多层序列化内
  K_WS: 'Na4bXq8mLp2V',      // WS 帧串内 JSON
  // 2) 值形态可命中（对照：三种介质都该被值规则兜底）
  V_PHONE: '13800000000',
  // 3) 键锚定（值不透明，键名 token/secret 类）
  V_KEYANCHOR: 'Uv7tIo1pWq9S',
  // 4) 裸 key 头（header 名字面 key）
  V_HEADER: 'Ck3sAz6yNx4M',
  // 5) 单引号/无引号/百分号编码变体
  V_SQ: 'Lp8dQf2rTv5K',
  V_UQ: 'Mz1gHj4bCn6W',
  V_PC: 'Pf9kYt3uXi7E',
};

const ALL_SECRETS = Object.values(SEC);

function writeRun(opts) {
  const { createManifest, generateRunId } = opts;
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-rev-k-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://probe.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const page = { url: 'https://probe.local/app', title: 't' };

  // ---- 主体：动态键内容副本（net.body）----
  // 结构：sessionMap（父容器键名命中 KR13/KR12 类 jsonKey 规则）内两个不透明动态键；
  //       regionMap（安全容器）内安全键；顶级结构同名键（page/url/method/evidence）安全
  const bodyObj = {
    page: { url: 'https://inner.local/x', method: 'GET', evidence: 'e-9', steps: 2 },
    regionMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },
    data: {
      sessionMap: { [SEC.K_MAP_A]: { sid: 1 }, [SEC.K_MAP_B]: { sid: 2 } },
      deep: { nested: { tokenMap: { [SEC.K_NEST]: {} } } },
    },
  };
  const body = JSON.stringify(bodyObj);
  const bodySha = crypto.createHash('sha256').update(body).digest('hex');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'body-probe.json'), body, 'utf8');

  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: 'p', viewport: null,
    guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [],
    dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  }), 'utf8');

  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://probe.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, recv: BASE_TS + 11, page },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page, snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    // 裸 key 头（header 名字面 key）
    { v: 1, seq: 4, kind: 'net.request', ts: BASE_TS + 100, recv: BASE_TS + 101, page, requestId: 'r1', url: 'https://probe.local/api', method: 'GET', resourceType: 'xhr', headers: { key: SEC.V_HEADER, 'user-agent': 'demo' } },
    // 动态键内容副本（net.body）
    {
      v: 1, seq: 5, kind: 'net.body', ts: BASE_TS + 110, recv: BASE_TS + 111, page, url: 'https://probe.local/api', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
      ref: { file: 'blobs/body-probe.json', sha256: bodySha.slice(0, 8), size: body.length }, sha256: bodySha.slice(0, 8), mimeType: 'application/json',
    },
    // WS 帧：串内 JSON（第一层）
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: BASE_TS + 200, recv: BASE_TS + 201, page, wsUrl: 'wss://probe.local/ws', direction: 'received', opcode: 1, size: 44, payload: { text: JSON.stringify({ sessionMap: { [SEC.K_WS]: { sid: 3 } } }) } },
    // WS 帧：多层序列化（2 层）
    { v: 1, seq: 7, kind: 'net.ws.frame', ts: BASE_TS + 210, recv: BASE_TS + 211, page, wsUrl: 'wss://probe.local/ws', direction: 'received', opcode: 1, size: 44, payload: { text: JSON.stringify(JSON.stringify({ tokenMap: { [SEC.K_MULTI]: {} } })) } },
    // 键锚定 + 值形态对照
    { v: 1, seq: 8, kind: 'net.ws.frame', ts: BASE_TS + 220, recv: BASE_TS + 221, page, wsUrl: 'wss://probe.local/ws', direction: 'received', opcode: 1, size: 44, payload: { text: JSON.stringify({ token: SEC.V_KEYANCHOR, mobile: SEC.V_PHONE }) } },
    // 编码变体（键锚定）：单引号伪 JSON / 无引号键 / canonical 百分号
    { v: 1, seq: 9, kind: 'net.ws.frame', ts: BASE_TS + 230, recv: BASE_TS + 231, page, wsUrl: 'wss://probe.local/ws', direction: 'received', opcode: 1, size: 44, payload: { text: "{'secret':'" + SEC.V_SQ + "'}" } },
    { v: 1, seq: 10, kind: 'net.ws.frame', ts: BASE_TS + 240, recv: BASE_TS + 241, page, wsUrl: 'wss://probe.local/ws', direction: 'received', opcode: 1, size: 44, payload: { text: '{apikey:"' + SEC.V_UQ + '"}' } },
    { v: 1, seq: 11, kind: 'net.ws.frame', ts: BASE_TS + 250, recv: BASE_TS + 251, page, wsUrl: 'wss://probe.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: encodeURIComponent(JSON.stringify({ password: SEC.V_PC })) } },
    { v: 1, seq: 12, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 12 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

function allText(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { try { out.push({ p: p.slice(dir.length + 1), t: fs.readFileSync(p, 'utf8') }); } catch { /* binary */ } }
    }
  };
  walk(dir);
  return out;
}

function treeHashes(dir) {
  const m = new Map();
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) {
      const relPath = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), relPath);
      else m.set(relPath, crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex'));
    }
  };
  walk(dir, '');
  return m;
}

module.exports = { BASE_TS, fp, SEC, ALL_SECRETS, writeRun, allText, treeHashes };
