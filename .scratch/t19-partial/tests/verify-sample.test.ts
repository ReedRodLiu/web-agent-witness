/**
 * verify-sample.test.ts — 抽样清单导出（事实与计数，不判断）
 *
 * 反向用例：
 *  - 含截图/struct/链路/覆盖条目的 analysis → 各 list.available 与导出数如实；videoFact 事实可算
 *  - 空 analysis（无截图/无 correlation/无 coverage）→ 各 list.available=0，不抛错（不假装抽到了）
 */
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { verifySample } from '../src/verify/verify-sample';

function buildAnalysis(dir: string, opts?: { populated?: boolean }): void {
  const ev = path.join(dir, 'evidence');
  fs.mkdirSync(path.join(ev, 'screenshots'), { recursive: true });
  fs.mkdirSync(path.join(ev, 'structs'), { recursive: true });
  if (opts?.populated) {
    for (const f of ['s1.png', 's2.png', 's3.png', 's4.png']) fs.writeFileSync(path.join(ev, 'screenshots', f), Buffer.from([1]));
    fs.writeFileSync(path.join(ev, 'page-states.ndjson'), [1, 2, 3].map((s) => JSON.stringify({ seq: s, shot: { ref: 'evidence/screenshots/s' + s + '.png' }, struct: { ref: 'evidence/structs/t' + s + '.json' } })).join('\n') + '\n', 'utf8');
    for (const s of [1, 2, 3]) fs.writeFileSync(path.join(ev, 'structs', 't' + s + '.json'), JSON.stringify({ v: s }));
    fs.writeFileSync(path.join(dir, 'correlation.json'), JSON.stringify({ chains: [{ basis: 'url-evidence', evidence: [1, 2] }, { basis: 'window', evidence: [3] }, { basis: 'time-adjacency-only', evidence: [4] }] }), 'utf8');
    fs.writeFileSync(
      path.join(dir, 'coverage.json'),
      JSON.stringify({ discovery: [{ status: 'interacted', name: 'a' }, { status: 'discovered-only', name: 'b', path: '/x' }, { status: 'discovered-only', name: 'c', path: '/y' }, { status: 'discovered-only', name: 'd', path: '/z' }] }),
      'utf8',
    );
  }
}

test('populated analysis → lists have correct available counts, no throw', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vsamp-'));
  const analysis = path.join(root, 'analysis');
  fs.mkdirSync(analysis, { recursive: true });
  buildAnalysis(analysis, { populated: true });
  const m = verifySample(root);
  const t1 = m.lists.find((l) => l.item.startsWith('T1'))!;
  const t2 = m.lists.find((l) => l.item.startsWith('T2'))!;
  const t3 = m.lists.find((l) => l.item.startsWith('T3'))!;
  const t5 = m.lists.find((l) => l.item.startsWith('T5'))!;
  assert.equal(t1.available, 4);
  assert.equal(t2.available, 3);
  assert.equal(t3.available, 3);
  assert.equal(t5.available, 3);
  assert.ok(t1.entries.length >= 1);
  assert.ok(t3.entries.length >= 3);
  assert.ok(t5.entries.length >= 3);
});

test('empty analysis → available=0, no throw (no fake sampling)', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vsamp-'));
  const analysis = path.join(root, 'analysis');
  fs.mkdirSync(analysis, { recursive: true });
  buildAnalysis(analysis);
  const m = verifySample(root);
  for (const l of m.lists) assert.equal(l.available, 0, l.item + ' 应为 0');
});
