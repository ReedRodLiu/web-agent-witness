/**
 * value-fingerprint.js — 工单19 additive 新指纹维度：**值指纹**（Node 侧计算，页内只读取文本）
 *
 * 与 06 冻结语义的关系（additive，零改写）：
 *   - 06 的「结构指纹」（tags 计数 / vis / textLen / dialogOpen / path）与 SIM_THRESHOLD=0.92 完全保留、
 *     公式一字不改（见 src/struct-fingerprint.js，逐行复制自 06 原型）；
 *   - 本文件**并列新增**一个维度：表格单元格 / 列表项 / [data-value] 的文本序列 → 值指纹（sha1）
 *     + 逐项 hash 数组（用于值相似度分层 D2）。
 *   - 值指纹**恒被观测并写入 snap.mark**（观测与决策解耦：baseline 配置下也记录，只是不参与判定），
 *     是否参与去重判定由 --dedup 开关决定。
 */
'use strict';
const crypto = require('crypto');

const ITEM_CAP = 400;      // 采样上限（防超大表格拖慢）
const ITEM_CHARS = 120;    // 单项字符上限

/** 页内执行：抽取「业务值序列」（表格单元格 / 列表项 / data-value），排除采集器自身悬浮控件 */
function valueItemsFn(cap) {
  var out = [];
  function inFloat(el) { try { return !!(el.closest && el.closest('#ac-float')); } catch (e) { return false; } }
  function push(s) {
    if (out.length >= cap) return;
    out.push(String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 120));
  }
  try {
    var tds = document.querySelectorAll('table td, table th');
    for (var i = 0; i < tds.length; i++) { if (!inFloat(tds[i])) push(tds[i].textContent); }
    var lis = document.querySelectorAll('li');
    for (var j = 0; j < lis.length; j++) { if (!inFloat(lis[j])) push(lis[j].textContent); }
    var dv = document.querySelectorAll('[data-value]');
    for (var k = 0; k < dv.length; k++) { if (!inFloat(dv[k])) push(dv[k].getAttribute('data-value')); }
  } catch (e) {}
  return out;
}

function h8(s) { return crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 8); }

/** items[] → { fp, n, items:[h8...] } */
function valueFingerprint(items) {
  const arr = Array.isArray(items) ? items.slice(0, ITEM_CAP).map((s) => String(s).slice(0, ITEM_CHARS)) : [];
  return { fp: h8(arr.join('\u0001')) , n: arr.length, items: arr.map(h8) };
}

/**
 * 值相似度（D2 分层用）：逐项 hash 的多重集交集 / 较长一侧长度。
 *   两侧都空 → 1（无值可比 = 不构成"值变化"证据，交给 06 结构判据决定）
 */
function valueSimilarity(a, b) {
  if (!a || !b) return 1;
  if (!a.items.length && !b.items.length) return 1;
  const cnt = new Map();
  a.items.forEach((h) => cnt.set(h, (cnt.get(h) || 0) + 1));
  let inter = 0;
  b.items.forEach((h) => { const c = cnt.get(h) || 0; if (c > 0) { inter++; cnt.set(h, c - 1); } });
  const denom = Math.max(a.items.length, b.items.length, 1);
  return Math.max(0, Math.min(1, inter / denom));
}

/** 变化了几项（报告可读性用） */
function changedItems(a, b) {
  if (!a || !b) return null;
  const denom = Math.max(a.items.length, b.items.length, 1);
  return Math.round((1 - valueSimilarity(a, b)) * denom);
}

module.exports = { valueItemsFn, valueFingerprint, valueSimilarity, changedItems, ITEM_CAP };
