'use strict';
/**
 * e-fix21b-dec2-ux.js — 决策2 的独立重跑验证（吃真实终端输出，不用模拟串）
 *
 * 输入 = 刚由 scripts/e6-win-ux.js 全链实跑落盘的 experiments/e6a-ux.log（业务人员真正看到的字），
 * 直接调用 scripts/e6-win-ux.js 的 audit()，验证：
 *   ① forbidden 已扩充，能命中 5 类真实开发术语泄漏（原「未命中」是假通过）；
 *   ② 英文绝对路径不再判失败（NOTE），不计入 forbiddenLeaks；
 *   ③ run-session 在包内核验失败时给中文告警 + 补救，不再只打印「完成！」。
 */
const fs = require('fs');
const path = require('path');
const { audit } = require('../scripts/e6-win-ux.js');
const { verifyLiteNotice } = require('../src/run-session.js');

const realOut = fs.readFileSync(path.join(__dirname, 'e6a-ux.log'), 'utf8');
const a = audit(realOut);

const expectLeaks = [
  '开发日志 [driver] ensurePanelOpen',
  '开发日志 [ok] meta.session 已写',
  '开发日志 [organize] seal 进入时…降级',
  '开发日志 [organize] 确定性: generatedAt…结论指纹',
  '开发日志 [export] verify-lite: pass',
];
const caught = expectLeaks.filter((k) => a.leaks.includes(k));
const missed = expectLeaks.filter((k) => !a.leaks.includes(k));
const pathInLeaks = a.leaks.some((k) => /绝对路径|development|Users|AppData/.test(k));

const failLines = verifyLiteNotice(false, 'run-demo-1234');
const okLines = verifyLiteNotice(true, 'run-demo-1234');
const failText = failLines.join('\n');

const result = {
  v: 1, kind: 'fix21b-dec2-ux',
  input: 'experiments/e6a-ux.log（一键全链实跑的真实终端输出）',
  needTokensMissing: a.missing,
  devTermLeaksExpected: expectLeaks,
  devTermLeaksCaught: caught,
  devTermLeaksMissed: missed,
  englishPath: { shown: a.englishPath, countedAsFailure: pathInLeaks, judgment: 'NOTE' },
  verifyFailNotice: {
    lineCount: failLines.length,
    hasChineseWarning: /重要提示/.test(failText) && /未通过/.test(failText),
    mentionsVerifyReport: /verify-report\.json/.test(failText),
    mentionsRemedy: /npm run organize/.test(failText),
    doesNotSayPlainComplete: !/完成！/.test(failText),
  },
  verifyPassNotice: { text: okLines.join('\n') },
  conclusion: (caught.length === expectLeaks.length && !pathInLeaks && a.missing.length === 0
    && /verify-report\.json/.test(failText) && /npm run organize/.test(failText) && !/完成！/.test(failText))
    ? 'PASS：以真实终端输出复核——5 类开发术语泄漏全部被新口径抓住（原「未命中」确为假通过）；英文绝对路径已降级为 NOTE 不再判失败；包内核验失败时打印中文告警 + verify-report.json + 补救命令，不再只说「完成！」。'
    : 'FAIL',
};
console.log(JSON.stringify(result, null, 1));
fs.writeFileSync(path.join(__dirname, 'e-fix21b-dec2-ux.json'), JSON.stringify(result, null, 1), 'utf8');
process.exit(result.conclusion.startsWith('PASS') ? 0 : 1);
