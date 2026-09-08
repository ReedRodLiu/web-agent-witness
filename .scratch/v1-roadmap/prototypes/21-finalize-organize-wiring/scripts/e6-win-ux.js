/**
 * e6-win-ux.js — E6 实验：Windows 一键体验 + 业务人员视角文案审计
 *
 * 验证三件事（对应工单 Q6）：
 *   1. 一键入口能跑通整条链路（采集 → 整理 → 出包），无需人工敲命令；
 *   2. 终端给业务人员看的文案：要有「正在… / 完成 / 产出在这里」；
 *   3. 失败时有补救办法；且**不**把堆栈 / 英文绝对路径 / 开发术语漏给业务人员。
 *
 * 注：start.cmd 双击即等价于 `node src/run-session.js`（仅多一个 pause）。
 * 本实验用 run-session.js 直跑（加 --no-open 避免弹出资源管理器打断脚本），
 * 文案与 start.cmd 完全一致，故可代表一键体验。
 *
 * 失败文案分支（补救办法）用「源码静态核对 + 真实让 organize 子进程非零退出」双证：
 *   - 源码含「补救办法 / npm run organize -- <runId>」块（e6c-source.txt）；
 *   - 真实对缺失 analysis 的 run 跑 organize-cli 得到 exit≠0，证明该分支可达。
 *
 * 用法：node scripts/e6-win-ux.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const HERE = __dirname;
const P21 = path.join(HERE, '..');
const EXP = path.join(P21, 'experiments');
const ROOT_OUT = 'D:/development/网页采集/out';

function getServerUrl(srv) {
  return new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('起靶场超时')), 15000);
    srv.stdout.on('data', (b) => {
      const m = String(b).match(/http:\/\/\S+/);
      if (m) { clearTimeout(to); resolve(m[0]); }
    });
    srv.on('exit', () => { clearTimeout(to); reject(new Error('靶场进程退出')); });
  });
}

function audit(out) {
  // ---- 2) 业务文案必备 token ----
  const needTokens = [
    { k: '正在…(进行中)', re: /正在/ },
    { k: '完成', re: /完成/ },
    { k: '产出在这里(路径/文件夹)', re: /原始档案|整理结果|交付压缩包|完成！/ },
    { k: '耗时汇总', re: /耗时/ },
  ];
  const missing = [];
  for (const t of needTokens) if (!t.re.test(out)) missing.push(t.k);

  // ---- 3) 禁止泄漏给业务人员的内容 ----
  const forbidden = [
    { k: 'JS 堆栈 (at …)', re: /\n\s+at\s+[\w./]/ },
    { k: 'node 内部路径 (node:internal)', re: /node:internal/ },
    { k: '开发术语 spawnSync', re: /spawnSync/ },
    { k: '开发术语 Promise/process.exit', re: /Promise|process\.exit/ },
    // 决策2 扩充：以下为真实泄漏（原 forbidden 仅 5 条，漏报导致「开发术语未命中」假通过）
    { k: '开发日志 [driver] ensurePanelOpen', re: /\[driver\]\s*ensurePanelOpen/ },
    { k: '开发日志 [ok] meta.session 已写', re: /\[ok\]\s*meta\.session\s*已写/ },
    { k: '开发日志 [organize] seal 进入时…降级', re: /\[organize\]\s*seal 进入时/ },
    { k: '开发日志 [organize] 确定性: generatedAt…结论指纹', re: /\[organize\]\s*确定性:\s*generatedAt/ },
    { k: '开发日志 [export] verify-lite: pass', re: /\[export\]\s*verify-lite:\s*pass/ },
  ];
  const leaks = [];
  for (const f of forbidden) if (f.re.test(out)) leaks.push(f.k);
  // 英文绝对路径：决策2 撤回「判失败」→ 改为 NOTE（业务人员确需知道产出位置，且已自动打开文件夹）
  const showsPath = /[A-Z]:\\[^\n]*(网页采集|out)/.test(out);
  const englishPath = /[A-Z]:\\[^\n]*(development|Users|AppData)/.test(out);
  return { needTokens, missing, forbidden, leaks, showsPath, englishPath };
}

function run() {
  const lines = [];
  const say = (s) => { lines.push(s); console.log(s); };

  say('== E6 Windows 一键体验文案审计 ==');
  const srv = spawn(process.execPath, [path.join(P21, 'target', 'server.js')], { stdio: ['ignore', 'pipe', 'inherit'] });
  getServerUrl(srv).then((url) => {
    say('靶场: ' + url);

    const sess = spawnSync(process.execPath, [path.join(P21, 'src', 'run-session.js'),
      '--url', url, '--stop', 'float', '--demo-actions', '--no-open'], { encoding: 'utf8', timeout: 180000 });
    try { srv.kill(); } catch (e) {}
    const out = (sess.stdout || '') + (sess.stderr || '');
    fs.writeFileSync(path.join(EXP, 'e6a-ux.log'), out, 'utf8');
    say('整链 exit=' + sess.status + '｜输出 ' + out.length + ' 字符');
    say('');

    const a = audit(out);
    say('---- 业务文案必备项 ----');
    for (const t of a.needTokens) say((t.re.test(out) ? '  ✅ ' : '  ❌ ') + t.k);
    say('');
    say('---- 禁止泄漏项（业务人员不应看到）----');
    for (const f of a.forbidden) say((f.re.test(out) ? '  ❌ 命中 ' : '  ✅ 未命中 ') + f.k);
    say('观察：终端直接打印了本地绝对路径（含盘符）？ ' + a.showsPath + '（NOTE：业务人员确需知道产出位置，且已自动打开文件夹，故英文路径不再判失败，仅作提示）');
    say('');

    // ---- 4) 失败补救文案：源码静态核对 ----
    const src = fs.readFileSync(path.join(P21, 'src', 'run-session.js'), 'utf8');
    const hasRemedy = /补救办法/.test(src) && /npm run organize/.test(src);
    fs.writeFileSync(path.join(EXP, 'e6c-source.txt'),
      '# E6 失败补救文案静态核对（run-session.js）\n含「补救办法」块: ' + /补救办法/.test(src) +
      '\n含「npm run organize -- <runId>」命令: ' + /npm run organize/.test(src) + '\n', 'utf8');
    say('---- 失败补救文案（源码核对）----');
    say('  ' + (hasRemedy ? '✅ 存在「补救办法 / npm run organize -- <runId>」分支' : '❌ 缺失补救文案'));

    // ---- 5) 失败补救文案：真实让 organize 子进程非零退出（分支可达性）----
    const badRun = path.join(ROOT_OUT, 'run-e6-fail-probe');
    try { fs.rmSync(badRun, { recursive: true, force: true }); } catch (e) {}
    fs.mkdirSync(path.join(badRun, 'raw'), { recursive: true });
    // 故意在「中间」插一行非法 JSON：21 的 repairTornTail 只隔离最后一行（torn tail），
    // 中间的非法行它不动；09 的 load-run 逐行裸 JSON.parse 会在该行抛错 → organize 子进程非零退出。
    fs.writeFileSync(path.join(badRun, 'raw', 'timeline.ndjson'),
      '{"kind":"meta.session","ts":1}\n这一行不是合法 JSON 在中间会触发整理失败\n{"kind":"meta.seal","ts":2}\n');
    const orgProbe = spawnSync(process.execPath, [path.join(P21, 'src', 'organize-cli.js'), 'run-e6-fail-probe'], { encoding: 'utf8' });
    const orgReachable = orgProbe.status !== 0;
    fs.writeFileSync(path.join(EXP, 'e6d-fail-probe.log'),
      '# E6 失败分支可达性：对无 analysis 的 run 跑 organize\n# exit=' + orgProbe.status + '\n\n' +
      (orgProbe.stdout || '') + (orgProbe.stderr || ''), 'utf8');
    say('  ' + (orgReachable ? '✅ organize 失败分支可达（exit=' + orgProbe.status + '），run-session 会走到补救文案' : '⚠️ organize 未非零退出'));
    say('');

    const uxOk = a.missing.length === 0 && a.leaks.length === 0 && hasRemedy && orgReachable;
    say('== 总判定: ' + (uxOk ? '通过（一键可用 + 文案达标 + 失败有补救）' : '降级（见命中项）') + ' ==');

    fs.writeFileSync(path.join(EXP, 'e6b-ux-check.json'), JSON.stringify({
      v: 1, kind: 'e6-win-ux',
      chainExit: sess.status,
      needTokens: a.needTokens.map((t) => ({ k: t.k, ok: t.re.test(out) })),
      missingTokens: a.missing,
      forbiddenLeaks: a.leaks,
      englishAbsolutePath: {
        shown: a.englishPath,
        judgment: 'NOTE',
        reason: '业务人员确需知道产出位置，且已自动打开文件夹；决策2 撤回「判失败」，仅作提示（note），不计入 forbiddenLeaks。',
      },
      showsAbsolutePath: a.showsPath,
      remedyInSource: hasRemedy,
      organizeFailReachable: orgReachable,
      pass: uxOk,
      note: (a.leaks.length ? '命中禁止项（开发术语真实泄漏）：' + a.leaks.join('、') + '。其中 [driver]/[ok] 来自冻结的 05 采集子进程日志，需 V1 由 05 收敛；21 侧 [organize]/[export] 为开发诊断信息，V1 应由接线层改为业务友好文案。' : '') +
        ' 英文绝对路径已改为 NOTE（不再判失败，决策2）。',
    }, null, 1), 'utf8');
    process.exit(uxOk ? 0 : 1);
  }).catch((e) => {
    say('失败：' + e.message);
    try { srv.kill(); } catch (_) {}
    process.exit(1);
  });
}

// 允许被其他脚本 require 以单独测试 audit 逻辑（如 experiments/e6c-audit-check.js），
// 避免在 CI/无浏览器环境下也要拉起采集子进程。
module.exports = { audit };
if (require.main === module) run();
