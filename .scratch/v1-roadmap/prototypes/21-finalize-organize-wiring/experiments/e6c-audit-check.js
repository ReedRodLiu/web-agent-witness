'use strict';
/**
 * e6c-audit-check.js — 决策2 的实际重跑证据：直接调用 e6-win-ux.js 的 audit()，
 * 用一份「模拟业务人员看到的终端输出」验证 forbidden 已扩充并能命中真实泄漏，
 * 且英文绝对路径已从「判失败」降级为 NOTE（不计入 forbiddenLeaks）。
 */
const { audit } = require('../scripts/e6-win-ux.js');

// 模拟「一份含真实泄漏 + 业务必备文案 + 英文路径」的终端输出
const out = [
  '正在启动浏览器与采集记录…',
  '采集已结束，原始档案已封存（seal）',
  '操作完成！本次采集档案：',
  '原始档案   : D:\\development\\网页采集\\out\\run-x\\raw',
  '交付压缩包 : D:\\development\\网页采集\\out\\run-x\\bundle\\run-x-bundle.zip',
  '耗时 3.0 秒',
  '',
  '[driver] ensurePanelOpen: open=false',
  '[ok] meta.session 已写',
  '[organize] seal 进入时: sealed=false｜收尾标记来源=(无)｜降级=true',
  '[organize] 确定性: generatedAt 1788868369902 → 1788868369902（由 raw 推导）｜结论指纹=e1e2ddcdbda212d5',
  '[export] verify-lite: pass=false',
].join('\n');

const a = audit(out);
const expectLeaks = [
  '开发日志 [driver] ensurePanelOpen',
  '开发日志 [ok] meta.session 已写',
  '开发日志 [organize] seal 进入时…降级',
  '开发日志 [organize] 确定性: generatedAt…结论指纹',
  '开发日志 [export] verify-lite: pass',
];
const caught = expectLeaks.filter((k) => a.leaks.includes(k));
const missingLeaks = expectLeaks.filter((k) => !a.leaks.includes(k));
const englishInLeaks = a.leaks.some((k) => /绝对路径|development|Users|AppData/.test(k));

const result = {
  v: 1, kind: 'e6-audit-check',
  needTokensAllPresent: a.missing.length === 0,
  missingTokens: a.missing,
  devTermLeaksExpected: expectLeaks,
  devTermLeaksCaught: caught,
  devTermLeaksMissed: missingLeaks,
  englishPathShown: a.englishPath,
  englishPathStillFails: englishInLeaks,   // 决策2 要求：英文路径不得再判失败
  conclusion: (caught.length === expectLeaks.length && !englishInLeaks && a.missing.length === 0)
    ? 'PASS：forbidden 已扩充并命中全部 5 类真实开发术语泄漏；英文绝对路径已降级为 NOTE（不计入 forbiddenLeaks），不再判失败。原「开发术语未命中」的假通过已纠正为诚实命中。'
    : 'FAIL',
};
console.log(JSON.stringify(result, null, 1));
require('fs').writeFileSync(require('path').join(__dirname, 'e6c-audit-check.json'), JSON.stringify(result, null, 1), 'utf8');
require('fs').writeFileSync(require('path').join(__dirname, 'e6c-audit-check.log'), JSON.stringify(result, null, 1) + '\n', 'utf8');
process.exit(result.conclusion === 'PASS' ? 0 : 1);
