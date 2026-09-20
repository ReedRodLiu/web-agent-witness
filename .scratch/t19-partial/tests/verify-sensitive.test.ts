/**
 * verify-sensitive.test.ts — 双轨零明文扫描（DEMO_* 合成 fixture，不引入真实凭证）
 *
 * 反向用例（spec §8「每条断言具真实可 FAIL 路径 + 反向用例」）：
 *  - 干净 B 类 + 干净 raw → pass=true（两条命中均为 0）
 *  - B 类含 DEMO 原值 → bClass.hits>0 → pass=false（已脱敏形态不计）
 *  - raw 含 DEMO Bearer 原值 → raw.hits>0 → pass=false
 *  - 空目录（无文本文件）→ 防真空守卫 filesScanned=0 → pass=false
 */
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { verifySensitive } from '../src/verify/verify-sensitive';

function tmpRun(): { root: string; analysis: string; raw: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vsens-'));
  const analysis = path.join(root, 'analysis');
  const raw = path.join(root, 'raw');
  fs.mkdirSync(analysis, { recursive: true });
  fs.mkdirSync(raw, { recursive: true });
  return { root, analysis, raw };
}

const DEMO_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJERU1PX3VzZXJfMTIzIn0.ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890abc';
const DEMO_BEARER = 'Bearer DEMO_AT_8f7e6d5c4b3a2918';

test('clean analysis + clean raw → pass (hits=0)', () => {
  const { analysis, raw } = tmpRun();
  fs.writeFileSync(path.join(analysis, 'pages.json'), JSON.stringify({ v: 1, note: 'clean' }), 'utf8');
  fs.mkdirSync(path.join(analysis, 'redaction'), { recursive: true });
  fs.writeFileSync(path.join(analysis, 'redaction', 'rules.json'), JSON.stringify({ patterns: ['AKIA[0-9A-Z]{16}'] }), 'utf8'); // 排除项本身不扫
  fs.writeFileSync(path.join(raw, 'timeline.ndjson'), '{"kind":"meta.session","seq":1}\n{"kind":"meta.seal","seq":2}\n', 'utf8');
  const r = verifySensitive(analysis, raw);
  assert.equal(r.pass, true);
  assert.equal(r.bClass.hits, 0);
  assert.equal(r.raw.hits, 0);
  assert.ok(r.bClass.filesScanned > 0);
  assert.ok(r.raw.filesScanned > 0);
});

test('B class with DEMO original secret → bClass hits>0 (redacted form not counted)', () => {
  const { analysis, raw } = tmpRun();
  // 已脱敏形态：不应命中
  fs.writeFileSync(path.join(analysis, 'pages.json'), JSON.stringify({ token: 'sha256:abcd1234', pw: '<password>' }), 'utf8');
  // 原始 DEMO JWT：应命中
  fs.writeFileSync(path.join(analysis, 'flows.json'), JSON.stringify({ demo: DEMO_JWT }), 'utf8');
  fs.writeFileSync(path.join(raw, 'timeline.ndjson'), '{"kind":"meta.session","seq":1}\n', 'utf8');
  const r = verifySensitive(analysis, raw);
  assert.equal(r.bClass.hits > 0, true, 'B 类原始 DEMO JWT 应被命中');
  assert.equal(r.pass, false);
});

test('raw with DEMO bearer original → raw hits>0', () => {
  const { analysis, raw } = tmpRun();
  fs.writeFileSync(path.join(analysis, 'pages.json'), JSON.stringify({ v: 1 }), 'utf8');
  fs.writeFileSync(path.join(raw, 'timeline.ndjson'), '{"kind":"net.body","seq":1,"auth":"' + DEMO_BEARER + '"}\n', 'utf8');
  const r = verifySensitive(analysis, raw);
  assert.equal(r.raw.hits > 0, true, 'raw 原始 DEMO Bearer 应被命中');
  assert.equal(r.pass, false);
});

test('anti-vacuum: empty dirs → filesScanned=0 → pass=false', () => {
  const { analysis, raw } = tmpRun();
  const r = verifySensitive(analysis, raw);
  assert.equal(r.pass, false);
  assert.equal(r.bClass.filesScanned, 0);
  assert.equal(r.raw.filesScanned, 0);
});
