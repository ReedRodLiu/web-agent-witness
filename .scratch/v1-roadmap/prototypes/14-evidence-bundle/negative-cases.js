#!/usr/bin/env node
/**
 * 反向用例：验证 assertEvidenceReachable 能抓到三类损坏（临时脚本，跑完可删）。
 * 注意：本环境下 fs.cpSync 复制含 PNG 目录会被静默终止（exit 127，实测），
 * 克隆目录改由调用方用 shell cp -r 完成（见演示报告运行说明）：
 *   cp -r out/bundle-211e out/broken-fixture1
 *   cp -r out/bundle-211e out/broken-fixture2
 *   cp -r out/bundle-211e out/broken-fixture3
 * 用例 1 删截图 / 用例 2 坏 seq 引用 / 用例 3 注入 raw 路径。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { assertEvidenceReachable } = require('./assert-evidence-reachable');

const which = process.argv[2] || 'all';

// 反向用例 1：删除一张被 page-states 引用的截图（视觉锚点悬空）
if (which === 'all' || which === 'missingshot') {
  const p1 = path.join(__dirname, 'out', 'broken-fixture1');
  const ps = path.join(p1, 'analysis', 'evidence', 'page-states.ndjson');
  const refRow = fs.readFileSync(ps, 'utf8').split('\n').map((l) => l.trim() && JSON.parse(l)).find((r) => r && r.shot && r.shot.ref);
  const shotPath = path.join(p1, 'analysis', refRow.shot.ref);
  fs.rmSync(shotPath);
  const r = assertEvidenceReachable(p1 + '/analysis');
  const caught = r.unanchoredShots.some((u) => u.ref === refRow.shot.ref);
  console.log('反向用例1（删除被引用截图）:', caught ? '正确抓到（PASS）' : '未抓到（FAIL）', JSON.stringify(r.unanchoredShots[0] || {}).slice(0, 140));
}

// 反向用例 2：evidencePack 指向不存在的 seq
if (which === 'all' || which === 'dangling') {
  const p2 = path.join(__dirname, 'out', 'broken-fixture2');
  const pp = path.join(p2, 'analysis', 'pages.json');
  const doc = JSON.parse(fs.readFileSync(pp, 'utf8'));
  doc.pages[0].evidencePack[0] = 'evidence/page-states.ndjson#999999';
  fs.writeFileSync(pp, JSON.stringify(doc, null, 1));
  const r = assertEvidenceReachable(p2 + '/analysis');
  console.log('反向用例2（evidencePack 指向不存在 seq）:', r.danglingRefs.length === 1 ? '正确抓到（PASS）' : '未抓到（FAIL）', JSON.stringify(r.danglingRefs[0] || {}).slice(0, 140));
}

// 反向用例 3：注入 raw/ 实指路径
if (which === 'all' || which === 'rawpointer') {
  const p3 = path.join(__dirname, 'out', 'broken-fixture3');
  const ip = path.join(p3, 'analysis', 'coverage.json');
  let t = fs.readFileSync(ip, 'utf8');
  t = t.replace('"kind": "b-archive.coverage"', '"kind": "b-archive.coverage",\n "x": "raw/timeline.ndjson"');
  fs.writeFileSync(ip, t);
  const r = assertEvidenceReachable(p3 + '/analysis');
  console.log('反向用例3（注入 raw/ 实指路径）:', r.rawPointerHits.length === 1 ? '正确抓到（PASS）' : '未抓到（FAIL）', JSON.stringify(r.rawPointerHits[0] || {}).slice(0, 140));
}
