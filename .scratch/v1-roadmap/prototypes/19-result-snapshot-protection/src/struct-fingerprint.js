/**
 * struct-fingerprint.js — 06 冻结原型的结构指纹与相似度公式，**逐行复制、一字未改**
 *
 * 来源（只读、不修改冻结原型）：
 *   D:\development\网页采集\.scratch\v1-roadmap\prototypes\06-snapshot-triggering\src\start-capture.js
 *   函数 pageFingerprintFn() : 140–160 行；similarity() : 161–173 行；classifyRoute() : 174–182 行
 *
 * 复制而非 require 的理由：06 把这三个函数写在 start-capture.js 内部、未 export（require 会连带
 * 启动它的采集主流程）。复制体保持字节级一致，保证 19 的对照实验与 06 冻结判据同口径。
 * SIM_THRESHOLD=0.92 冻结值本文件不出现（由调用方传入），19 亦不修改它。
 */
'use strict';

function pageFingerprintFn() {
  const tags = {};
  let vis = 0;
  const els = document.body ? document.body.getElementsByTagName('*') : [];
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    const t = el.tagName ? el.tagName.toLowerCase() : '?';
    tags[t] = (tags[t] || 0) + 1;
    try {
      const r = el.getBoundingClientRect();
      if (r && r.width > 1 && r.height > 1) vis++;
    } catch (e) {}
  }
  const text = document.body && document.body.innerText ? document.body.innerText : '';
  let dialogOpen = false;
  try { dialogOpen = !!document.querySelector('[role=dialog]:not([hidden]),dialog[open],[role=alertdialog]:not([hidden])'); } catch (e) {}
  return {
    url: location.href, path: location.pathname, title: document.title,
    tags, vis, textLen: text.length, dialogOpen
  };
}

function similarity(a, b) {
  if (!a || !b) return 0;
  if (a.path !== b.path) return 0; // 路径不同 = 不同页面，不去重（06 子问题 4：SPA 语义切换）
  const keys = new Set([...Object.keys(a.tags), ...Object.keys(b.tags)]);
  let dot = 0, na = 0, nb = 0;
  keys.forEach((k) => { const x = a.tags[k] || 0, y = b.tags[k] || 0; dot += x * y; na += x * x; nb += y * y; });
  let cos = (na && nb) ? dot / Math.sqrt(na * nb) : 0;
  if (a.title !== b.title) cos *= 0.85;
  const visRatio = Math.min(a.vis, b.vis) / Math.max(1, Math.max(a.vis, b.vis));
  const txtRatio = Math.min(a.textLen, b.textLen) / Math.max(1, Math.max(a.textLen, b.textLen));
  cos *= (0.5 + 0.25 * visRatio + 0.25 * txtRatio);
  return Math.max(0, Math.min(1, cos));
}

function classifyRoute(prevUrl, newUrl) {
  try {
    const a = new URL(prevUrl || 'about:blank'), b = new URL(newUrl);
    if (a.pathname !== b.pathname) return 'path';
    if (a.search !== b.search) return 'query';
    if (a.hash !== b.hash) return 'hash';
    return 'same';
  } catch (e) { return 'path'; }
}

module.exports = { pageFingerprintFn, similarity, classifyRoute };
