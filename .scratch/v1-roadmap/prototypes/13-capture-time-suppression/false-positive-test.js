'use strict';
/**
 * 误伤实验：注入 20 个「形似但非秘密」的值，逐个过 capture-time 引擎的
 *   applyValueRules / suppressBody / suppressUrl，统计被误拦数量。
 *
 * 口径分离（工单 13 / ADR-0002 纪律）：
 *  - capture-time 误拦：capture 期只拦「高危秘密」类目（JWT/Bearer/AKIA/私钥块/key=value 凭证）。
 *    形如订单号/UUID/时间戳/长数字 ID 的值若被 capture 引擎改写，才叫本票误伤。
 *  - export-time 类改写：手机号/邮箱/内网 IP 属 10 的 export-time redaction（VR01/02/03/04 mask），
 *    它们被「导出期」改写不算本票误伤——本实验额外注入 3 个 export-time 探针，分别过
 *    capture 引擎（预期不拦）与完整 10 规则（预期被 mask），以证明两类口径确实分开。
 *
 * 用法：node false-positive-test.js
 */

const fs = require('fs');
const path = require('path');
const S = require('./rules-capture-time');
const F = require('./fixtures');

const RULES_PATH = path.join(__dirname, '..', '10-redaction-scope', 'rules-draft.json');
const RAW = JSON.parse(fs.readFileSync(RULES_PATH, 'utf8'));

// 编译 capture-time 值规则（VR05-08）与 export-time 值规则（VR01-04）
const capValueRules = RAW.valueRules.filter((r) => ['VR05', 'VR06', 'VR07', 'VR08'].includes(r.id)).map((r) => ({ id: r.id, re: new RegExp(r.pattern) }));
const expValueRules = RAW.valueRules.filter((r) => ['VR01', 'VR02', 'VR03', 'VR04'].includes(r.id)).map((r) => ({ id: r.id, re: new RegExp(r.pattern) }));

function whichRules(text, ruleSet) {
  const hits = [];
  for (const r of ruleSet) if (r.re.test(String(text))) hits.push(r.id);
  return hits;
}

// 用 benign key 包裹，隔离「值形态」误伤（key 命中属有意行为，不算误伤）
function captureRewrite(sample) {
  // 1) 纯值形态（applyValueRules，无键上下文）
  const v1 = S.applyValueRules(sample, { medium: 'netBody' });
  // 2) 作为良性 JSON 键的值（仅值形态规则生效）
  const v2 = S.suppressBody(JSON.stringify({ note: sample }), 'application/json');
  // 3) 作为良性 URL query 键的值（ref 非高危键名）
  const v3 = S.suppressUrl('http://example.com/p?ref=' + encodeURIComponent(sample));
  const rewrites = [];
  if (v1 !== sample) rewrites.push({ channel: 'applyValueRules', out: v1 });
  // suppressBody 产出 JSON 字符串，提取出值比对
  let bodyVal = sample;
  try {
    const o = JSON.parse(v2);
    bodyVal = o.note;
  } catch {}
  if (bodyVal !== sample) rewrites.push({ channel: 'suppressBody', out: bodyVal });
  // suppressUrl 产出 URL，抽出 ref 值比对
  let urlVal = sample;
  try {
    const u = new URL(v3);
    urlVal = u.searchParams.get('ref');
  } catch {}
  if (urlVal !== sample) rewrites.push({ channel: 'suppressUrl', out: urlVal });
  return rewrites;
}

// 完整 10 规则的值形态改写（用于 export-time 探针）
function exportRewrite(sample) {
  let s = String(sample);
  for (const r of expValueRules) s = s.replace(r.re, (m) => `[EXP:${r.id}]`);
  return s !== sample ? s : null;
}

function main() {
  console.log('\n===== 误伤实验：20 个形似非秘密值 =====\n');

  const rows = [];
  let captureFalsePositive = 0;
  for (let i = 0; i < F.FALSE_POSITIVE_SAMPLES.length; i++) {
    const sample = F.FALSE_POSITIVE_SAMPLES[i];
    const rewrites = captureRewrite(sample);
    const capRules = whichRules(sample, capValueRules);
    const isFp = rewrites.length > 0;
    if (isFp) captureFalsePositive++;
    rows.push({ i: i + 1, sample, rewritten: isFp, out: isFp ? JSON.stringify(rewrites) : '—', rule: capRules.join(',') || '—' });
  }

  console.log('样本 | 值(截断) | 是否被 capture 改写 | 命中规则 | 输出');
  for (const r of rows) {
    const short = r.sample.length > 24 ? r.sample.slice(0, 24) + '…' : r.sample;
    console.log(
      `  #${String(r.i).padStart(2)} | ${short.padEnd(26)} | ${r.rewritten ? '是 ❌' : '否 ✅'} | ${r.rule.padEnd(6)} | ${r.out}`
    );
  }

  console.log('\n----- export-time 类探针（手机号/邮箱/内网IP，仅作口径对比，不计入本票误伤）-----');
  const EXPORT_PROBES = [
    { label: '手机号', value: '13812345678' },
    { label: '邮箱', value: 'zhang.san@example.com' },
    { label: '内网IP', value: '192.168.1.10' },
  ];
  let exportClassRewritten = 0;
  for (const p of EXPORT_PROBES) {
    const capRewritten = captureRewrite(p.value).length > 0; // 预期 false
    const expOut = exportRewrite(p.value); // 预期被 mask
    const expRewritten = expOut !== null;
    if (expRewritten) exportClassRewritten++;
    console.log(
      `  [${p.label}] capture引擎改写=${capRewritten ? '是(异常!)' : '否(符合预期)'} | export(10)改写=${expRewritten ? '是(' + expOut + ')' : '否'}`
    );
  }

  console.log('\n----- 结论 -----');
  console.log(`  capture-time 误拦数（20 形似值中被本票引擎误改写）： ${captureFalsePositive} / ${F.FALSE_POSITIVE_SAMPLES.length}`);
  console.log(`  export-time 类改写数（手机号/邮箱/内网IP 经 10 规则）： ${exportClassRewritten} / ${EXPORT_PROBES.length}（不计入本票误伤）`);
  console.log(`  捕获引擎对 export-time 探针是否误拦： ${EXPORT_PROBES.every((p) => captureRewrite(p.value).length === 0) ? '否（口径已分离 ✅）' : '是（需修 ❌）'}`);
  process.exit(0);
}

if (require.main === module) main();
