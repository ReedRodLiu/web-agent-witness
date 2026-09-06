/**
 * organize.js — 工单09 整理管线 CLI 主入口
 *
 * 用法：node organize.js <out/run-…/> [--out <目录>] [--ident-th 0.92] [--flow-gap-ms 300000]
 * 产物：默认写 prototypes/09-organize-pipeline/samples/<runId>/analysis/（绝不写回 run 目录）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { loadRun, keptSnaps } = require('./load-run');
const { dedupSnapshots } = require('./dedup-snapshots');
const { classifyPages } = require('./classify-pages');
const { extractFlows } = require('./extract-flows');
const { organizeApis } = require('./organize-apis');
const { buildArchive } = require('./build-archive');

function runPipeline(runDir, opts) {
  const o = opts || {};
  const { runId, lines, structs } = loadRun(runDir);
  const snaps = keptSnaps(lines);
  const dedup = dedupSnapshots(snaps, structs, { IDENT_TH: o.identTh || 0.92 });
  const pages = classifyPages(dedup, snaps, lines);
  const flows = extractFlows(dedup, pages, snaps, lines, { FLOW_GAP_MS: o.flowGapMs || 300000 });
  const apis = organizeApis(lines, o.attributionOpts);
  const docs = buildArchive(runId, { dedup, pages, flows, apis, timelineRows: lines.length }, { note: o.note });
  return { runId, docs };
}

function writeDocs(docs, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const m = {
    'index.json': docs.index, 'pages.json': docs.pagesDoc, 'flows.json': docs.flowsDoc,
    'endpoints.json': docs.endpointsDoc, 'correlation.json': docs.correlationDoc,
    'snapshots.json': docs.snapshotsDoc, 'coverage.json': docs.coverage
  };
  for (const [name, doc] of Object.entries(m)) {
    fs.writeFileSync(path.join(outDir, name), JSON.stringify(doc, null, 1), 'utf8');
  }
  return Object.keys(m);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const runDir = args[0];
  if (!runDir) { console.error('用法: node organize.js <out/run-…/> [--out <目录>] [--ident-th 0.92] [--flow-gap-ms 300000]'); process.exit(1); }
  const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : dflt; };
  const outArg = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
  const { runId, docs } = runPipeline(runDir, { identTh: opt('--ident-th', 0.92), flowGapMs: opt('--flow-gap-ms', 300000) });
  const outDir = outArg || path.join(__dirname, '..', 'samples', runId, 'analysis');
  const files = writeDocs(docs, outDir);
  console.log('== 09 整理管线 ==');
  console.log('runId:', runId);
  console.log('产物目录:', outDir);
  console.log('文件:', files.join(', '));
  console.log('概览:', JSON.stringify(docs.index.summary));
}

module.exports = { runPipeline, writeDocs };
