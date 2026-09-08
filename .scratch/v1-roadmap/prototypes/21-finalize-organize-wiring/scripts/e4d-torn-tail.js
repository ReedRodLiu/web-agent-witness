/**
 * e4d-torn-tail.js — E4 补充实验：时间线尾行被写「一半」时的兜底
 *
 * 为什么要单独做这个：真实 taskkill /F 那一次（e4a）尾行恰好是完整的，
 * 但 kill -9 打断 appendFileSync 在原理上是可能留下半截 JSON 的，而 09 的
 * load-run.js:13 是没有逐行容错的 `JSON.parse` —— 一行坏掉整份整理就失败。
 * 所以这里**人为造一个半截尾行**，验证接线层的隔离机制真的能救回来。
 * 不伪造成「真实崩溃观测到的现象」，如实标注为构造用例。
 *
 * 三段对照：
 *   ① 不修（--no-repair）→ organize 应当失败，且失败信息里给出补救命令
 *   ② 修（默认）        → 坏字节被隔离、时间线截到最后一条完整记录、降级整理成功
 *   ③ 隔离文件里的字节  → 与被截掉的原始字节逐字节相同（什么都没丢）
 *
 * 用法：node scripts/e4d-torn-tail.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const HERE = __dirname;
const P21 = path.join(HERE, '..');
const EXP = path.join(P21, 'experiments');
const FIX = path.join(EXP, 'fixtures', 'run-torn-tail');

function build() {
  // 从 idem-run fixture 造一个「崩在半路」的副本：去掉 seal 与 page-close，再把尾行砍掉一半
  fs.rmSync(FIX, { recursive: true, force: true });
  fs.mkdirSync(path.join(FIX, 'raw'), { recursive: true });
  const src = path.join(EXP, 'fixtures', 'idem-run', 'raw', 'timeline.ndjson');
  const rows = fs.readFileSync(src, 'utf8').split('\n').filter((l) => l.trim())
    .filter((l) => !l.includes('"meta.seal"') && !l.includes('"page-close"') && !l.includes('"meta.stop"'));
  const keep = rows.slice(0, rows.length - 1);
  const victim = rows[rows.length - 1];
  const torn = victim.slice(0, Math.floor(victim.length * 0.55));   // 砍掉后 45%：半截 JSON
  const text = keep.join('\n') + '\n' + torn;                       // 末尾故意不带换行（写入被打断的样子）
  fs.writeFileSync(path.join(FIX, 'raw', 'timeline.ndjson'), text, 'utf8');
  fs.mkdirSync(path.join(FIX, 'raw', 'blobs', 'shot'), { recursive: true });
  return { completeRows: keep.length, tornText: torn, tornBytes: Buffer.byteLength(torn, 'utf8') };
}

function organize(args) {
  const r = spawnSync(process.execPath, [path.join(P21, 'src', 'organize-cli.js'), FIX, ...args], { encoding: 'utf8' });
  return { exit: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

function main() {
  const lines = [];
  const say = (s) => { lines.push(s); console.log(s); };

  say('== E4④ 构造用例：时间线尾行只写了一半（kill -9 打断写入的可能后果）==');
  say('说明：这是**人为构造**的坏尾行，不是 e4a 那次真实强杀观测到的现象（那次尾行恰好完整）。');
  say('');

  const built = build();
  say('构造结果: 完整记录 ' + built.completeRows + ' 行 + 1 个半截尾行（' + built.tornBytes + ' 字节，故意不带结尾换行）');
  say('半截尾行内容: ' + built.tornText.slice(0, 120) + ' …（JSON 未闭合）');
  say('');

  // ---- ① 关掉兜底：organize 应该失败并给补救命令 ----
  say('---- ① 关掉兜底（--no-repair）----');
  const a = organize(['--no-repair']);
  say('exit = ' + a.exit);
  a.out.trim().split('\n').forEach((l) => say('  ' + l));
  const failedAsExpected = a.exit !== 0;
  const hasRemedy = /补救命令/.test(a.out);
  const hasRawSafeWord = /原始档案完好/.test(a.out);
  const hasStack = /\n\s+at .+:\d+:\d+/.test(a.out);
  say('判定: 整理失败=' + failedAsExpected + '｜给了补救命令=' + hasRemedy + '｜说明了 raw 完好=' + hasRawSafeWord + '｜是否泄漏调用栈=' + hasStack);
  say('');

  // ---- ② 打开兜底：隔离 + 降级整理 ----
  say('---- ② 打开兜底（默认）----');
  const before = fs.readFileSync(path.join(FIX, 'raw', 'timeline.ndjson'), 'utf8');
  const b = organize([]);
  say('exit = ' + b.exit);
  b.out.trim().split('\n').forEach((l) => say('  ' + l));

  const qPath = path.join(FIX, 'raw', 'timeline.torn-tail.bin');
  const quarantined = fs.existsSync(qPath) ? fs.readFileSync(qPath, 'utf8') : null;
  const after = fs.readFileSync(path.join(FIX, 'raw', 'timeline.ndjson'), 'utf8');
  const afterRows = after.split('\n').filter((l) => l.trim());
  const allParseable = afterRows.every((l) => { try { JSON.parse(l); return true; } catch (e) { return false; } });
  const integrityRow = afterRows.map((l) => { try { return JSON.parse(l); } catch (e) { return null; } })
    .find((j) => j && j.kind === 'meta.integrity') || null;
  const sealRow = afterRows.map((l) => { try { return JSON.parse(l); } catch (e) { return null; } })
    .find((j) => j && j.kind === 'meta.seal') || null;
  const analysisDir = path.join(FIX, 'analysis');
  const files = fs.existsSync(analysisDir) ? fs.readdirSync(analysisDir).sort() : [];
  const mf = (() => { try { return JSON.parse(fs.readFileSync(path.join(FIX, 'manifest.json'), 'utf8')); } catch (e) { return null; } })();
  const idx = files.includes('index.json') ? JSON.parse(fs.readFileSync(path.join(analysisDir, 'index.json'), 'utf8')) : null;

  say('');
  say('修复后时间线: ' + afterRows.length + ' 行，全部可解析=' + allParseable);
  say('隔离文件 raw/timeline.torn-tail.bin 存在=' + !!quarantined + '，字节数=' + (quarantined ? Buffer.byteLength(quarantined, 'utf8') : 0));
  say('③ 字节无损核对: 隔离内容 === 原半截尾行 ? ' + (quarantined === built.tornText));
  say('时间线内留痕: meta.integrity=' + !!integrityRow + '｜meta.seal.reason=' + (sealRow && sealRow.reason));
  say('B 类产物: ' + files.join(', '));
  say('manifest.organize.degraded=' + (mf && mf.organize && mf.organize.degraded) +
    '｜degradedReason=' + (mf && mf.organize && mf.organize.degradedReason));
  say('manifest.organize.integrity=' + JSON.stringify(mf && mf.organize && mf.organize.integrity));
  say('');
  say('index.json 里给读者的说明（redaction 字段）：');
  say('  ' + (idx && idx.redaction));

  const bClass = ['index.json', 'pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'snapshots.json', 'coverage.json'];
  const pass = failedAsExpected && hasRemedy && !hasStack && b.exit === 0 && allParseable &&
    quarantined === built.tornText && !!integrityRow && bClass.every((n) => files.includes(n)) &&
    !!(mf && mf.organize && mf.organize.degraded);
  say('');
  say('== 总判定: ' + (pass ? '通过' : '未通过') + ' ==');

  const report = {
    v: 1, kind: 'e4d-torn-tail', syntheticCase: true,
    built,
    caseNoRepair: { exit: a.exit, failedAsExpected, hasRemedy, hasRawSafeWord, leaksStackTrace: hasStack, output: a.out },
    caseRepair: {
      exit: b.exit, timelineRowsAfter: afterRows.length, allRowsParseable: allParseable,
      quarantineBytesIdenticalToTorn: quarantined === built.tornText,
      integrityRow, sealRow, analysisFiles: files,
      bClassComplete: bClass.every((n) => files.includes(n)),
      degraded: mf && mf.organize && mf.organize.degraded,
      degradedReason: mf && mf.organize && mf.organize.degradedReason,
      integrity: mf && mf.organize && mf.organize.integrity,
      indexNote: idx && idx.redaction,
      output: b.out,
    },
    pass,
  };
  fs.writeFileSync(path.join(EXP, 'e4d-torn-tail.json'), JSON.stringify(report, null, 1), 'utf8');
  fs.writeFileSync(path.join(EXP, 'e4d-torn-tail.log'), lines.join('\n') + '\n', 'utf8');
  process.exit(pass ? 0 : 1);
}

main();
