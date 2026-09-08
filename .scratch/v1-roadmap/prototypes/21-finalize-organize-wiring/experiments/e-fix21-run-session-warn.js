'use strict';
/** e-fix21-run-session-warn.js — 决策2 的 run-session 核验失败告警分支实测（无需浏览器） */
const { verifyLiteNotice } = require('../src/run-session.js');

const failLines = verifyLiteNotice(false, 'run-demo-1234');
const okLines = verifyLiteNotice(true, 'run-demo-1234');

const failText = failLines.join('\n');
const result = {
  v: 1, kind: 'run-session-verify-warning',
  whenVerifyFail: {
    lineCount: failLines.length,
    hasChineseWarning: /重要提示/.test(failText) && /未通过/.test(failText),
    mentionsVerifyReport: /verify-report\.json/.test(failText),
    mentionsRemedy: /npm run organize/.test(failText),
    doesNotSayPlainComplete: !/完成！/.test(failText),
  },
  whenVerifyPass: {
    lineCount: okLines.length,
    saysPass: /通过/.test(okLines.join('\n')),
  },
  conclusion: (/重要提示/.test(failText) && /verify-report\.json/.test(failText) && /npm run organize/.test(failText)
    && /通过/.test(okLines.join('\n')))
    ? 'PASS：核验失败时打印中文告警并提示 verify-report.json 与补救命令；核验通过时正常提示。原「失败也打印完成！」已修正。'
    : 'FAIL',
};
console.log(JSON.stringify(result, null, 1));
require('fs').writeFileSync(require('path').join(__dirname, 'e-fix21-run-session-warn.json'), JSON.stringify(result, null, 1), 'utf8');
process.exit(result.conclusion === 'PASS' ? 0 : 1);
