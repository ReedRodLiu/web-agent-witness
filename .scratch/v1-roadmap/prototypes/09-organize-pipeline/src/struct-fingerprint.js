/**
 * struct-fingerprint.js — 工单09 离线结构指纹与相似度（06 口径的 struct 树移植版）
 *
 * 与 06 采集期指纹的关系（口径注记，HITL 拍板点）：
 *   06 的 SIM_THRESHOLD=0.92 冻结在「活 DOM」载体上（pageFingerprintFn：全文档 tag 计数 +
 *   可见元素数 vis + innerText 长度）。09 输入是已落盘的 struct-v0.1 树（07 定案，带护栏截断：
 *   maxNodes=1200 / maxTextTotal=4000），离线指纹取等价特征：
 *     tags  ← struct 树（含 frames[]）元素 tag 计数
 *     nodes ← 元素节点总数（对应 06 的 vis，语义为"结构规模"）
 *     textLen ← 文本块 {t} 长度累计（受 4000 截断上限影响，相对比较仍可比）
 *     dialogOpen ← struct.dialogOpen（07 硬信号）
 *   同一阈值 0.92 在本载体上**未经独立校准**——本工单以 7ed0（06 R2，活 DOM sim n=38）与
 *   a9ce/211e 的 kept 快照做对照观察，最终值交 HITL 拍板。
 */
'use strict';

// ---------- struct 树遍历（元素节点 + 文本块混排 kids） ----------
function walkStruct(node, acc, depth) {
  if (!node || typeof node !== 'object') return;
  if (depth > 64) return; // 防御：异常深树
  if (node.tag) {
    acc.nodes++;
    const t = String(node.tag).toLowerCase();
    acc.tags[t] = (acc.tags[t] || 0) + 1;
  }
  if (typeof node.t === 'string') acc.textLen += node.t.length;
  if (Array.isArray(node.kids)) for (const k of node.kids) walkStruct(k, acc, depth + 1);
  if (typeof node.t === 'string' && !node.tag) return; // 纯文本块无 kids
}

/** struct-v0.1 JSON → 指纹对象（等价 06 活 DOM 指纹的离线特征）
 *  pageUrl：快照归属页面的权威 URL（snap.mark 的 page.url = 触发时刻）。
 *  背景实证（a9ce snap-00017/56）：submit-before 的内容采集可能滞后于触发（06 S3 已登记），
 *  struct.url 已是导航后页面——身份归属必须按触发时刻 URL，不能按内容采集时刻 URL。 */
function structFingerprint(s, pageUrl) {
  const acc = { tags: {}, nodes: 0, textLen: 0 };
  walkStruct(s && s.tree, acc, 0);
  if (Array.isArray(s && s.frames)) {
    for (const f of s.frames) walkStruct(f && f.tree, acc, 0); // 跨域 iframe 树并入（同文档视觉）
  }
  let path = '';
  const urlSrc = pageUrl || (s && s.url);
  try { path = new URL(urlSrc).pathname; } catch (e) { path = urlSrc || ''; }
  return {
    path,
    title: (s && s.title) || '',
    tags: acc.tags,
    nodes: acc.nodes,
    textLen: acc.textLen,
    dialogOpen: !!(s && s.dialogOpen)
  };
}

// ---------- 相似度（06 start-capture.js similarity() 的逐式移植，仅特征来源不同） ----------
function similarity(a, b) {
  if (!a || !b) return 0;
  if (a.path !== b.path) return 0; // 路径不同 = 不同页面，不去重（06 子问题 4 口径保持）
  if (a.dialogOpen !== b.dialogOpen) return 0; // 弹窗开合 = 不同业务状态（§7.2 去重不得破坏业务状态；§7.3 弹窗态独立识别）
  const keys = new Set([...Object.keys(a.tags), ...Object.keys(b.tags)]);
  let dot = 0, na = 0, nb = 0;
  keys.forEach((k) => { const x = a.tags[k] || 0, y = b.tags[k] || 0; dot += x * y; na += x * x; nb += y * y; });
  let cos = (na && nb) ? dot / Math.sqrt(na * nb) : 0;
  if (a.title !== b.title) cos *= 0.85;
  // 载体适配（对 06 活 DOM 公式的 additive 修订，README 登记）：双方均为 0 =「无差异」取中性值 1，
  // 而非 0/1=0 的「最大差异」——画布型页面（07 已接受语义近零）在 struct 载体下 textLen/nodes 可为 0。
  const nodeRatio = (a.nodes || b.nodes) ? Math.min(a.nodes, b.nodes) / Math.max(1, Math.max(a.nodes, b.nodes)) : 1;
  const txtRatio = (a.textLen || b.textLen) ? Math.min(a.textLen, b.textLen) / Math.max(1, Math.max(a.textLen, b.textLen)) : 1;
  cos *= (0.5 + 0.25 * nodeRatio + 0.25 * txtRatio);
  return Math.max(0, Math.min(1, cos));
}

module.exports = { structFingerprint, similarity, walkStruct };
