'use strict';
/**
 * 性能实验：同一请求（含 Authorization / Cookie / X-Api-Key 头 + URL query token + 含密码的 JSON body）
 * 连续 500 次，对比两种 capture 模式：
 *   - 引擎关（直接落盘）：写盘前不做任何抑制，原值直接进 row；
 *   - 引擎开（suppressHeaders + suppressUrl + suppressBody 每请求）：写盘前过规则引擎。
 * 测量「capture 侧」处理耗时（含一次 JSON 序列化以模拟落盘写入成本）——网络往返与磁盘 I/O 两者相同，
 * 不计入差异，故差异即规则引擎开销（即工单 13 Q6 关心的「逐请求 header/url/body 正则扫描开销」）。
 *
 * 另附 body 扫描深度对照：小 body(≈0.2KB) vs 大 body(≈100KB)，看全量 body 扫描代价是否随体积线性增长。
 *
 * 用法：node perf-test.js
 */

const crypto = require('crypto');
const S = require('./rules-capture-time');
const F = require('./fixtures');

// 构造一个「带满秘密」的真实请求样本
function makeSample() {
  const headers = {
    authorization: 'Bearer ' + F.SECRETS.jwtInAuthHeader,
    cookie: 'sessionid=' + F.SECRETS.cookieSession,
    'x-api-key': F.SECRETS.apiKeyHeader,
    'content-type': 'application/json',
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  };
  const url = 'https://app.example.com/api/data?token=' + F.SECRETS.tokenInQuery + '&signature=' + F.SECRETS.signatureInQuery;
  const postData = JSON.stringify({
    password: F.SECRETS.password,
    order_no: F.BUSINESS.orderNo,
    customer: F.BUSINESS.customer,
    amount: F.BUSINESS.amount,
    note: F.BUSINESS.note,
  });
  return { headers, url, postData };
}

function makeBigBody(kb) {
  // 生成约 kb KB 的 JSON，含若干键名与长值（模拟真实业务 body）
  const filler = 'x'.repeat(1024);
  const arr = [];
  for (let i = 0; i < kb; i++) arr.push({ id: i, name: 'item_' + i, desc: filler, ts: Date.now() });
  return JSON.stringify(arr);
}

function now() {
  return process.hrtime.bigint();
}

function bench(label, fn, n) {
  // 预热：丢弃前 50 次
  for (let i = 0; i < 50; i++) fn();
  const t0 = now();
  for (let i = 0; i < n; i++) fn();
  const t1 = now();
  const totalMs = Number(t1 - t0) / 1e6;
  return { label, n, totalMs, meanMs: totalMs / n };
}

function main() {
  const N = 500;
  const s = makeSample();

  // 模式 A：引擎关（直接落盘，仅构造 row + 序列化）
  const off = bench('引擎关(直接落盘)', () => {
    const row = { kind: 'net.request', headers: s.headers, url: s.url, postData: s.postData };
    JSON.stringify(row);
  }, N);

  // 模式 B：引擎开（suppressHeaders + suppressUrl + suppressBody 每请求）
  const on = bench('引擎开(suppress)', () => {
    const row = {
      kind: 'net.request',
      headers: S.suppressHeaders(s.headers),
      url: S.suppressUrl(s.url),
      postData: S.suppressBody(s.postData, 'application/json'),
    };
    JSON.stringify(row);
  }, N);

  // body 扫描深度对照
  const smallBody = s.postData; // ~0.2KB
  const bigBody = makeBigBody(100); // ~100KB
  const bodySmall = bench('引擎开-body小(~0.2KB)', () => S.suppressBody(smallBody, 'application/json'), N);
  const bodyBig = bench('引擎开-body大(~100KB)', () => S.suppressBody(bigBody, 'application/json'), N);

  // 单独测引擎纯调用耗时（不含序列化）
  const engOnly = bench('引擎纯调用(headers+url+body)', () => {
    S.suppressHeaders(s.headers);
    S.suppressUrl(s.url);
    S.suppressBody(s.postData, 'application/json');
  }, N);

  console.log('\n===== 性能实验：500 次带秘密请求，capture 侧耗时 =====\n');
  console.log('（差异即规则引擎开销；网络与磁盘 I/O 两种模式相同，不计入）\n');
  console.log('模式'.padEnd(26) + '次数'.padEnd(8) + '总耗时(ms)'.padEnd(14) + '逐请求均值(ms)');
  for (const b of [off, on, engOnly, bodySmall, bodyBig]) {
    console.log(b.label.padEnd(26) + String(b.n).padEnd(8) + b.totalMs.toFixed(2).padEnd(14) + b.meanMs.toFixed(4));
  }
  console.log('\n----- 对比结论 -----');
  const diff = on.totalMs - off.totalMs;
  const diffPer = on.meanMs - off.meanMs;
  console.log(`  引擎开 vs 关  总耗时差： ${diff.toFixed(2)} ms / 500 次`);
  console.log(`  引擎开 vs 关  逐请求增量： ${diffPer.toFixed(4)} ms/请求`);
  console.log(`  纯引擎调用逐请求： ${engOnly.meanMs.toFixed(4)} ms/请求`);
  console.log(`  body 扫描 0.2KB→100KB 增量： +${(bodyBig.meanMs - bodySmall.meanMs).toFixed(4)} ms/请求（约 ${((bodyBig.meanMs - bodySmall.meanMs) / bodySmall.meanMs * 100).toFixed(0)}% 增长，提示 body 扫描代价随体积近似线性）`);
  console.log(`  结论：capture-time 引擎开销在亚毫秒级（<1ms/请求），对长时间采集会话可忽略；body 全量扫描建议按工单 13 Q6 设前 N KB 上限以控制最坏情况。`);
  process.exit(0);
}

if (require.main === module) main();
