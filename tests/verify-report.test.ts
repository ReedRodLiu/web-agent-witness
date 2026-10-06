/**
 * verify-report 契约测试（票 19 票面 bullet ⑥ / 验收清单 §3 verify:report）
 *
 * 验收接缝 = run 目录产物契约。验证：
 *   - `<runId>/verification/report.md` 产出，含十一条人工核验清单（§14-①…⑪）且勾选框**全部留空**；
 *   - 机器事实区段只陈述计数，不代答四项判断（含「脚本不代答」「由人填写」措辞）；
 *   - **诚实兑现票 18 占位** `bundle/verify-report.json`：producedBy='ticket-19-verify-v1'、status='machine-facts-only'、
 *     conclusion=null、humanJudgments.status='pending'——绝不伪造 PASS/分数/结论。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { writeVerifyReport } from '../src/verify/verify-report';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpRoot(): string {
  return createTempDir('ac-report-');
}

function buildRunDir(): string {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'raw', 'blobs', 'shot'), { recursive: true });
  fs.mkdirSync(path.join(runDir, 'raw', 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: 1, page: { url: 'https://x/login' }, runId: 'run', targetUrl: 'https://x/login', startedAt: 1, tool: {} },
    { v: 1, seq: 2, kind: 'snap.mark', ts: 2, page: { url: 'https://x/login' }, shot: { file: 'raw/blobs/shot/snap-00002-v.png' }, struct: { file: 'raw/blobs/struct/snap-00002.json' } },
    { v: 1, seq: 3, kind: 'meta.seal', ts: 3, reason: 'float-stop', count: 3 },
  ];
  fs.writeFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  fs.writeFileSync(path.join(runDir, 'raw', 'blobs', 'shot', 'snap-00002-v.png'), 'PNG', 'utf8');
  fs.writeFileSync(path.join(runDir, 'raw', 'blobs', 'struct', 'snap-00002.json'), '{"v":1}', 'utf8');
  fs.writeFileSync(
    path.join(runDir, 'manifest.json'),
    JSON.stringify({ runId: 'run', startedAt: 1, targetUrl: 'https://x/login', tool: { capture: 'v0.1' }, capture: { status: 'sealed' }, params: { snapshot: {} }, degrade: [] }),
    'utf8',
  );
  fs.writeFileSync(path.join(runDir, 'analysis', 'index.json'), JSON.stringify({ overview: { events: 1 } }), 'utf8');
  fs.writeFileSync(
    path.join(runDir, 'analysis', 'correlation.json'),
    JSON.stringify({ links: [{ seq: 2, basis: 'url-evidence', evidence: [{ seq: 1 }] }, { seq: 2, basis: 'window', evidence: [{ seq: 3 }] }] }),
    'utf8',
  );
  fs.writeFileSync(
    path.join(runDir, 'analysis', 'coverage.json'),
    JSON.stringify({ discovery: [{ kind: 'menuitem', names: ['文件'], pagePath: '/a', status: 'discovered-only' }, { kind: 'link', names: ['帮助'], pagePath: '/d', status: 'discovered-only' }] }),
    'utf8',
  );
  return runDir;
}

test('report.md 产出，含十一条人工清单且勾选框全部留空（脚本不代答）', () => {
  const runDir = buildRunDir();
  const p = writeVerifyReport(runDir);
  assert.ok(fs.existsSync(p), 'report.md 应存在');
  const md = fs.readFileSync(p, 'utf8');
  for (const id of ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪']) {
    assert.ok(md.includes('§14-' + id), '应包含 ' + id + ' 人工核验项');
  }
  // 每条 3 个空勾选框 → 至少 33 个 '- [ ]'
  const emptyBoxes = (md.match(/- \[ \]/g) || []).length;
  assert.ok(emptyBoxes >= 33, '十一条清单的勾选框应全部留空（实际 ' + emptyBoxes + ' 个）');
  assert.ok(md.includes('脚本不代答') || md.includes('由人填写'), '应声明「不代答 / 由人填写」');
  assert.ok(md.includes('机器 FAIL 计数'), '应含机器 FAIL 计数（只出事实）');
});

test('诚实兑现票 18 占位：bundle/verify-report.json 只含机器事实、conclusion=null', () => {
  const runDir = buildRunDir();
  writeVerifyReport(runDir);
  const slotPath = path.join(runDir, 'bundle', 'verify-report.json');
  assert.ok(fs.existsSync(slotPath), 'bundle 槽位文件应被写出');
  const slot = JSON.parse(fs.readFileSync(slotPath, 'utf8'));
  assert.equal(slot.producedBy, 'ticket-19-verify-v1', '应由本票产出');
  assert.equal(slot.status, 'machine-facts-only', '状态应为「仅机器事实」，不得伪造结论');
  assert.equal(slot.conclusion, null, 'conclusion 必须为 null（不代替人下结论）');
  assert.equal(slot.humanJudgments.status, 'pending', '人工判断状态应为 pending');
  assert.equal(slot.humanJudgments.items.length, 11, '人工清单应列全 11 项');
  assert.ok('machine' in slot, '应包含机器事实块');
  // 反向证明：脚本未写入任何伪造的 PASS/分数结论
  assert.ok(!('score' in slot), '不得含 score 字段（不伪造分数）');
  assert.ok(!('verdict' in slot) || slot.verdict == null, '不得含 verdict 字段或其为 null');
});
