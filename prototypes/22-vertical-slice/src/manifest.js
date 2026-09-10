/**
 * manifest.js — 工单21 接线层：manifest.json（schema §1 元数据单一落点）的创建/更新助手
 *
 * manifest.json 在 run 根目录（schema F1）：capture 开始时创建、结束时 finalize；
 * 21 接线把它扩展为全链路状态承载（capture / organize / evidence / export 各阶段回写），
 * 全部为 additive 字段（schema §4 允许），不改 frozen 语义。
 */
'use strict';
const fs = require('fs');
const path = require('path');

function manifestPath(runDir) { return path.join(runDir, 'manifest.json'); }

function readManifest(runDir) {
  try { return JSON.parse(fs.readFileSync(manifestPath(runDir), 'utf8')); }
  catch (e) { return null; }
}

/** 原子化「读-改-写」：patch 为要 merge 进顶层或指定阶段的对象 */
function updateManifest(runDir, patch) {
  const m = readManifest(runDir) || {};
  // 阶段字段（capture/organize/evidence/export）做浅合并，避免后写阶段覆盖先写阶段
  for (const key of ['capture', 'organize', 'evidence', 'export']) {
    if (patch[key] && m[key]) patch[key] = Object.assign({}, m[key], patch[key]);
  }
  const next = Object.assign(m, patch);
  next.updatedAt = Date.now();
  fs.writeFileSync(manifestPath(runDir), JSON.stringify(next, null, 1), 'utf8');
  return next;
}

function createManifest(runDir, fields) {
  if (fs.existsSync(manifestPath(runDir))) return readManifest(runDir);
  const m = Object.assign({
    v: 1,
    kind: 'session-manifest',
    schema: 'docs/schema-v0.1.md §1（元数据单一落点）',
    runId: path.basename(runDir),
    note: '工单21 接线原型：本 manifest 由 capture 启动时创建，收尾/整理/出包各阶段回写状态（additive）。',
  }, fields, { createdAt: Date.now(), updatedAt: Date.now() });
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(manifestPath(runDir), JSON.stringify(m, null, 1), 'utf8');
  return m;
}

module.exports = { manifestPath, readManifest, updateManifest, createManifest };
