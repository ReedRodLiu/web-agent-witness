/**
 * build-archive.js — 工单09 M5：B 类档案组装（04 契约：入口 analysis/index.json + evidence seq）
 *
 * 布局（供 04 B 类布局定稿的素材）：
 *   analysis/
 *   ├── index.json        唯一入口：概览 / 统计 / 各清单指针 / 警示（未脱敏等）
 *   ├── pages.json        页面清单（M2）
 *   ├── flows.json        流程清单（M3）
 *   ├── endpoints.json    接口表（M4 聚类）
 *   ├── correlation.json  08 因果关联承载（M4，候选因果分级词表）
 *   ├── snapshots.json    快照身份分组与瘦身映射（M1）
 *   └── coverage.json     覆盖报告（含 F4+F5 resultUnobserved 暴露、灰区、盲区登记）
 *
 * 证据可追溯：每个条目带 evidence（raw/timeline.ndjson 的 seq 数组，04 Q9 契约）。
 * 产物为纯数据 JSON；写入由 organize.js 执行（目标 = 原型 samples/<runId>/analysis/，
 * **绝不写回 run 目录**——A 类 raw/ 只读纪律）。
 */
'use strict';

function buildArchive(runId, parts, opts) {
  const { dedup, pages, flows, apis } = parts;
  const note = (opts && opts.note) || '未脱敏、仅验证用（脱敏归工单 10）；公开站点样本。';

  const index = {
    v: 1,
    kind: 'b-archive.index',
    runId,
    generatedAt: Date.now(),
    redaction: note,
    vocabulary: {
      causality: 'candidate-causality only（08 定案：url-evidence > window > last-of-many；Δ≤300ms 候选因果，>300ms 时间邻近）',
      pageCategory: 'home / module / detail / dialog-state / unclassified（图论与硬信号判据，非业务语义）',
      snapshotGroup: 'M1 跨时间身份分组；slimmed=成员 B 类不展开详情（important 永不 slim）'
    },
    summary: {
      timelineRows: parts.timelineRows,
      snapshots: dedup.summary,
      pages: pages.summary,
      flows: flows.summary,
      apis: { endpoints: apis.summary.total, requests: apis.summary.requests, attributedRequests: apis.summary.whitelistedAttributed, bannedKeyHits: apis.summary.bannedKeyHits }
    },
    entries: {
      pages: 'pages.json',
      flows: 'flows.json',
      endpoints: 'endpoints.json',
      correlation: 'correlation.json',
      snapshots: 'snapshots.json',
      coverage: 'coverage.json'
    }
  };

  const snapshotsDoc = {
    v: 1, kind: 'b-archive.snapshots', runId,
    params: { identTh: dedup.summary.identTh, carrierNote: 'struct-v0.1 离线指纹（06 活 DOM 口径移植），阈值待独立校准' },
    greyZone: dedup.greyZone,
    groups: dedup.groups
  };

  const pagesDoc = { v: 1, kind: 'b-archive.pages', runId, ...pages };
  const flowsDoc = { v: 1, kind: 'b-archive.flows', runId, ...flows };
  const endpointsDoc = { v: 1, kind: 'b-archive.endpoints', runId, endpoints: apis.endpoints, ws: apis.ws };
  const correlationDoc = { v: 1, kind: 'b-archive.correlation', runId, ...apis.correlation };

  const coverage = {
    v: 1, kind: 'b-archive.coverage', runId,
    stats: {
      timelineRows: parts.timelineRows,
      snapshotsKept: dedup.summary.snaps,
      identities: pages.summary.identities,
      slimmed: dedup.summary.slimmed,
      flows: flows.summary,
      endpoints: apis.summary.total
    },
    gaps: {
      resultUnobserved: flows.flows.flatMap((f) => f.steps.filter((s) => s.resultUnobserved).map((s) => ({
        segment: f.segment, step: s.idx, identity: s.identity, submitSeq: s.submit && s.submit.seq,
        reason: '提交后未见独立结果态快照（06 F4+F5 已知缺口：min-interval 吞结果 / 值变化 sim 灰区判重）'
      }))),
      greyZonePairs: dedup.greyZone,
      unattributedEndpoints: apis.endpoints.filter((e) => e.attributed === 'none').map((e) => ({ endpoint: e.endpoint, calls: e.calls })),
      unclassifiedPages: pages.pages.filter((p) => p.category === 'unclassified').map((p) => ({ id: p.id, path: p.path }))
    },
    knownBlindSpots: [
      'struct 缺失的快照不参与身份比较（各自成组保守保留）',
      '07 struct 护栏截断（maxTextTotal=4000）使 textLen 特征有上限失真',
      '重要态快照（important）永不 slim，但同身份重复 important 明细仍展开',
      'WS 只做帧级时间线并列与计数，无 payload 语义（08 定案）'
    ]
  };

  return { index, snapshotsDoc, pagesDoc, flowsDoc, endpointsDoc, correlationDoc, coverage };
}

module.exports = { buildArchive };
