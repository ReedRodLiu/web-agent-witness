/**
 * verify-report.test.ts — 报告汇总 + bundle 占位 → 真实过渡（诚实，不伪造结论）
 *
 * 反向用例：
 *  - 含 bundle/verify-report.json 占位 → 过渡为 status=produced，指向权威 .md
 *  - 无 bundle（export 未跑）→ 占位不存在；报告仍写明二者关系，不伪造 bundle
 *  - 机器 FAIL 计数如实；报告不含总 PASS 结论（脚本不代答人工判断）
 */
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildVerificationReport, writeVerificationReport } from '../src/verify/verify-report';
import { verifySample } from '../src/verify/verify-sample';

function buildRun(opts?: { withBundleStub?: boolean; withRawSecret?: boolean }): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vrpt-')); // 充当 runDir
  fs.writeFileSync(
    path.join(root, 'manifest.json'),
    JSON.stringify({ runId: 'run-x', startedAt: 't', targetUrl: 'http://x', tool: 'ac', capture: { status: 'ok' }, params: { a: 1 }, degrade: [] }),
    'utf8',
  );
  const analysis = path.join(root, 'analysis');
  fs.mkdirSync(path.join(analysis, 'evidence', 'screenshots'), { recursive: true });
  fs.writeFileSync(path.join(analysis, 'evidence', 'screenshots', 's1.png'), Buffer.from([1]));
  fs.writeFileSync(path.join(analysis, 'index.json'), JSON.stringify({ selfContained: true, entries: { evidence: 'evidence/index.json' }, evidence: { index: 'evidence/index.json' } }), 'utf8');
  fs.writeFileSync(path.join(analysis, 'evidence', 'index.json'), JSON.stringify({ selfContained: true, seqIndex: { 'actions.ndjson': { kinds: ['action.click'], rows: 1, seqRange: [1, 1] } } }), 'utf8');
  fs.mkdirSync(path.join(analysis, 'redaction'), { recursive: true });
  fs.writeFileSync(path.join(analysis, 'evidence', 'actions.ndjson'), JSON.stringify({ seq: 1, kind: 'action.click' }) + '\n', 'utf8');
  // 结构树/链路/覆盖最小有效，使 sample 不空
  const ev = path.join(analysis, 'evidence');
  fs.mkdirSync(path.join(ev, 'structs'), { recursive: true });
  fs.writeFileSync(path.join(ev, 'page-states.ndjson'), JSON.stringify({ seq: 1, shot: { ref: 'evidence/screenshots/s1.png' }, struct: { ref: 'evidence/structs/t1.json' } }) + '\n', 'utf8');
  fs.writeFileSync(path.join(ev, 'structs', 't1.json'), JSON.stringify({ v: 1 }));
  fs.writeFileSync(path.join(analysis, 'redaction', 'review-checklist.md'), '# review\nevidence/screenshots/s1.png\n', 'utf8');
  fs.writeFileSync(path.join(analysis, 'snapshots.json'), JSON.stringify({ groups: [{ evidencePack: 'evidence/actions.ndjson#1', evidence: [1] }] }), 'utf8');
  fs.writeFileSync(path.join(analysis, 'correlation.json'), JSON.stringify({ chains: [{ basis: 'url-evidence', evidence: [1] }] }), 'utf8');
  fs.writeFileSync(path.join(analysis, 'coverage.json'), JSON.stringify({ discovery: [{ status: 'discovered-only', name: 'b', path: '/x' }] }), 'utf8');
  // raw 干净（无明文）
  fs.mkdirSync(path.join(root, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(root, 'raw', 'timeline.ndjson'), '{"kind":"meta.session","seq":1}\n{"kind":"meta.seal","seq":2}\n', 'utf8');
  if (opts?.withRawSecret) {
    fs.writeFileSync(path.join(root, 'raw', 'leak.ndjson'), '{"kind":"net.body","seq":3,"auth":"Bearer DEMO_LEAK_1234567890abcdef"}\n', 'utf8');
  }
  if (opts?.withBundleStub) {
    fs.mkdirSync(path.join(root, 'bundle'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'bundle', 'verify-report.json'),
      JSON.stringify({ producedBy: 'ticket-18-export-bundle', status: 'not-produced', reservedFor: 'ticket-19-verify-v1', note: 'placeholder' }),
      'utf8',
    );
  }
  return root;
}

test('with bundle stub → transition to produced, points to .md', () => {
  const runDir = buildRun({ withBundleStub: true });
  const facts = buildVerificationReport(runDir);
  const out = writeVerificationReport(runDir, facts);
  assert.ok(fs.existsSync(out), 'verification-report.md 应存在');
  const md = fs.readFileSync(out, 'utf8');
  assert.ok(md.includes('机器 FAIL 计数'), '应含机器 FAIL 计数');
  assert.ok(!/V1 是否可用\*\*[:：]?\s*(PASS|FAIL)/.test(md), '报告不得伪造总结论');
  const stub = JSON.parse(fs.readFileSync(path.join(runDir, 'bundle', 'verify-report.json'), 'utf8'));
  assert.equal(stub.producedBy, 'ticket-19-verify-v1');
  assert.equal(stub.status, 'produced');
  assert.equal(stub.source, '<runId>/verification-report.md');
});

test('no bundle → report documents relationship, no fake bundle', () => {
  const runDir = buildRun();
  const facts = buildVerificationReport(runDir);
  const out = writeVerificationReport(runDir, facts);
  const md = fs.readFileSync(out, 'utf8');
  assert.ok(md.includes('bundle/verify-report.json'), '应说明两文件关系');
  assert.ok(!fs.existsSync(path.join(runDir, 'bundle')), '不应伪造 bundle 目录');
});

test('raw secret → machineFailCount>0 reflected in report', () => {
  const runDir = buildRun({ withRawSecret: true });
  verifySample(runDir); // 顺带确认 sample 不抛
  const facts = buildVerificationReport(runDir);
  assert.ok(facts.machineFailCount > 0, 'raw 含明文应使机器 FAIL 计数 > 0');
});
