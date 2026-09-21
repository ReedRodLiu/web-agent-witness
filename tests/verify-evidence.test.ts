/**
 * verify-evidence 契约测试（票 19 票面 bullet ④ / ADR-0003）
 *
 * 验收接缝 = analysis/ 自包含契约：构造最小自包含 analysis/（满足 assertEvidenceReachable 的 A–G），
 * 验证 verifyEvidence：① 把 analysis/ 拷到 runDir 之外的临时目录（无 raw 环境）；② H 项因无 rawTimeline 而 SKIP（pass=null）；
 * ③ A–G 全过 → 整体 pass=true；④ analysis/ 缺失 → 抛错（不静默 PASS）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { verifyEvidence } from '../src/verify/verify-evidence';

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ac-evidence-'));
}

/** 构造最小自包含 analysis/（A–G 全过、H SKIP）。 */
function buildSelfContainedAnalysis(analysisDir: string): void {
  fs.mkdirSync(path.join(analysisDir, 'evidence', 'screenshots'), { recursive: true });
  fs.mkdirSync(path.join(analysisDir, 'evidence', 'structs'), { recursive: true });
  fs.writeFileSync(
    path.join(analysisDir, 'index.json'),
    JSON.stringify({
      selfContained: true,
      entries: { evidence: 'evidence/index.json' },
      evidence: { index: 'evidence/index.json' },
      overview: { events: 1 },
    }),
    'utf8',
  );
  fs.writeFileSync(
    path.join(analysisDir, 'evidence', 'index.json'),
    JSON.stringify({
      selfContained: true,
      seqIndex: {
        'actions.ndjson': { kinds: ['action.click'], rows: 1, seqRange: [1, 1] },
        'page-states.ndjson': { kinds: ['snap.mark'], rows: 1, seqRange: [2, 2] },
      },
    }),
    'utf8',
  );
  fs.writeFileSync(path.join(analysisDir, 'evidence', 'actions.ndjson'), '{"seq":1,"kind":"action.click","target":{"name":"login"}}\n', 'utf8');
  fs.writeFileSync(
    path.join(analysisDir, 'evidence', 'page-states.ndjson'),
    '{"seq":2,"kind":"snap.mark","shot":{"ref":"evidence/screenshots/s1.png"},"struct":{"ref":"evidence/structs/s1.json"}}\n',
    'utf8',
  );
  fs.writeFileSync(path.join(analysisDir, 'evidence', 'screenshots', 's1.png'), 'PNG-BYTES', 'utf8');
  fs.writeFileSync(path.join(analysisDir, 'evidence', 'structs', 's1.json'), '{"seq":2,"kind":"struct","tree":{}}', 'utf8');
  // 七清单之一：提供 REF_FIELDS + 数字 seq 引用，满足 B/B2 防真空
  fs.writeFileSync(
    path.join(analysisDir, 'pages.json'),
    JSON.stringify({ evidencePack: 'evidence/actions.ndjson#1', seq: 1 }),
    'utf8',
  );
  // D 项：screenshots 与复核清单互认
  fs.mkdirSync(path.join(analysisDir, 'redaction'), { recursive: true });
  fs.writeFileSync(path.join(analysisDir, 'redaction', 'review-checklist.md'), '# review\n- evidence/screenshots/s1.png\n', 'utf8');
}

test('自包含 analysis/：verifyEvidence 整体 pass=true，H 项 SKIP（pass=null）', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));
  const r = verifyEvidence(runDir);
  assert.equal(r.pass, true, 'A–G 全过应 PASS');
  assert.equal(r.rawProvided, false, 'verify:evidence 故意不传 rawTimeline');
  const h = r.checks.find((c) => c.name === 'H.raw-kind-coverage');
  assert.ok(h, '应包含 H 项');
  assert.equal(h!.pass, null, 'H 项应 SKIP（null），不参与判定');
  assert.equal(r.danglingRefs, 0, '悬空引用应为 0');
  // 拷贝落在 runDir 之外（无 raw 环境）
  assert.notEqual(path.dirname(r.copiedTo), runDir, '拷贝目录不应等于 runDir');
  assert.ok(fs.existsSync(r.copiedTo), '拷贝目录应存在');
  assert.ok(!fs.existsSync(path.join(r.copiedTo, 'raw')), '拷贝内不应含 raw（无 raw 环境）');
});

test('analysis/ 缺失：verifyEvidence 抛错（不静默 PASS，回指整理阶段）', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(runDir, { recursive: true });
  assert.throws(() => verifyEvidence(runDir), /analysis\//, '缺失 analysis/ 必须抛错');
});
