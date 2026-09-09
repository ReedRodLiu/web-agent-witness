'use strict';
/**
 * 工单 15 断言脚本（throwaway 原型）
 *  - 复用 13 的 assertNoPlaintextSecrets：下载 URL 鉴权参数（token）不得明文落盘
 *  - 校验四类下载（content-disposition / a-download-blob / form-submit / token-url）齐全
 *  - 校验每条 download.record 都带全局 seq（01 信封 + 14 seqIndex 判据）
 *  - 文件名身份标识（手机号）在 redacted 预览中被掩码
 *  - 打印三档大小实测数据表
 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'out');
const RAW = path.join(OUT, 'raw');
const { assertNoPlaintextSecrets } = require('D:/development/网页采集/.scratch/v1-roadmap/prototypes/13-capture-time-suppression/assert-no-plaintext.js');
const { DEMO } = require('./range-server');

let failures = 0;
function check(name, ok, detail) {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) failures++;
}

// 1) 零明文断言：下载 URL 鉴权参数 token
const secretRes = assertNoPlaintextSecrets(RAW, [
  { name: '下载URL token 鉴权参数', value: DEMO.token, canonical: DEMO.token, shape: null },
  { name: '下载URL signature 参数', value: DEMO.signature, canonical: DEMO.signature, shape: null },
], {
  business: [{ name: '文件名业务标识(暴雨预警)', value: '暴雨预警' }],
});
check('下载URL token 明文零命中', secretRes.secretResults[0].leakHits === 0, `原值命中=${secretRes.secretResults[0].leakHits}`);
check('下载URL token 落为指纹', secretRes.secretResults[0].fpPresent, `指纹="${secretRes.secretResults[0].fpValue}"`);
check('下载URL signature 明文零命中', secretRes.secretResults[1].leakHits === 0, `原值命中=${secretRes.secretResults[1].leakHits}`);
check('普通业务字段(暴雨预警)仍在', secretRes.businessResults[0].hits >= 1, `命中=${secretRes.businessResults[0].hits}`);
check('全局指纹形态合规(畸形=0)', secretRes.fingerprintForm.malformed === 0, `畸形=${secretRes.fingerprintForm.malformed}`);

// 1b) 全域零明文扫描：把范围从「仅归档 timeline.ndjson」扩大到整个 out/（覆盖 experiments/scenarios.json、quota.json 等产物）。
//     保留上方「归档 timeline 零明文」为主断言；此处补充覆盖所有落盘产物，落实 13/21「自伤类须全局扫描」纪律。
//     豁免清单（天然不在 out/ 内，不扫描）：range-server.js（fixture 源码，非落盘产物）、演示报告.md（文字说明里的对照示例）。
const globalRes = assertNoPlaintextSecrets(OUT, [
  { name: '下载URL token 鉴权参数(全域)', value: DEMO.token, canonical: DEMO.token, shape: null },
  { name: '下载URL signature 参数(全域)', value: DEMO.signature, canonical: DEMO.signature, shape: null },
], {
  business: [{ name: '文件名业务标识(暴雨预警)', value: '暴雨预警' }],
});
check('out/ 全域 token 明文零命中', globalRes.secretResults[0].leakHits === 0, `原值命中=${globalRes.secretResults[0].leakHits}`);
check('out/ 全域 signature 明文零命中', globalRes.secretResults[1].leakHits === 0, `原值命中=${globalRes.secretResults[1].leakHits}`);
check('out/ 全域指纹形态合规(畸形=0)', globalRes.fingerprintForm.malformed === 0, `畸形=${globalRes.fingerprintForm.malformed}`);

// 2) 扫描 timeline：四类下载 + seq 完整性
const TL = path.join(RAW, 'timeline.ndjson');
const lines = fs.readFileSync(TL, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const dlRecords = lines.filter((l) => l.kind === 'download.record');
check('存在 download.record 行', dlRecords.length > 0, `共 ${dlRecords.length} 行`);

const missingSeq = dlRecords.filter((l) => typeof l.seq !== 'number');
check('download.record 均带 seq（14 seqIndex 判据）', missingSeq.length === 0, `缺 seq=${missingSeq.length}`);

const types = new Set(dlRecords.map((l) => l.sourceType).filter(Boolean));
console.log('  出现 sourceType: ' + [...types].join(', '));
for (const t of ['content-disposition', 'a-download-blob', 'form-submit', 'token-url']) {
  check('四类下载齐全: ' + t, types.has(t), types.has(t) ? '' : '缺失');
}

// 3) 文件名身份标识（手机号）掩码预览
const withName = dlRecords.filter((l) => l.suggestedFilename);
let phoneMasked = true;
for (const l of withName) {
  if (l.suggestedFilename && l.suggestedFilename.includes(DEMO.phone)) {
    if (!(l.suggestedFilenameRedacted && !l.suggestedFilenameRedacted.includes(DEMO.phone))) phoneMasked = false;
  }
}
check('文件名手机号在 redacted 预览被掩', phoneMasked, `样例=${(withName[0] || {}).suggestedFilenameRedacted || 'n/a'}`);

// 4) 配额数据表
const quota = JSON.parse(fs.readFileSync(path.join(OUT, 'experiments', 'quota.json'), 'utf8'));
console.log('\n  三档大小实测数据表（落盘耗时/占用）:');
console.log('  ' + '-'.repeat(78));
console.log('  ' + ['场景', '字节', '浏览器写(ms)', '完整copy(ms)', 'sha256(ms)', '魔数', '文本头'].join('\t'));
for (const r of quota) {
  console.log('  ' + [
    r.scenario, String(r.bytes), String(r.tBrowserWriteMs), String(r.tFullCopyMs),
    String(r.tSha256Ms), r.magicBytes.slice(0, 12), (r.textHeadSample || '').slice(0, 16),
  ].join('\t'));
}
check('三档大小配额数据齐全(10k/5m/200m)', quota.length === 3, `行数=${quota.length}`);

// 5) 失败/异常场景记录
const scenarios = JSON.parse(fs.readFileSync(path.join(OUT, 'experiments', 'scenarios.json'), 'utf8'));
const byScenario = Object.fromEntries(scenarios.map((s) => [s.scenario, s.observed]));
check('用户取消被记为 canceled', (byScenario['user-cancel'] || {}).state === 'canceled', JSON.stringify(byScenario['user-cancel'] || {}).slice(0, 80));
check('关窗中断被记为 interrupted', (byScenario['window-close'] || {}).state === 'interrupted', JSON.stringify(byScenario['window-close'] || {}).slice(0, 80));
check('浏览器拦截场景有观察记录', !!byScenario['browser-blocked'], JSON.stringify(byScenario['browser-blocked'] || {}).slice(0, 120));
check('磁盘写入失败有记录', !!byScenario['disk-write'], JSON.stringify(byScenario['disk-write'] || {}).slice(0, 120));

console.log('\n===== 结论: ' + (failures === 0 ? 'PASS ✅' : `FAIL ❌ (${failures} 项)`) + ' =====');
process.exit(failures === 0 ? 0 : 1);
