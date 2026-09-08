'use strict';
/**
 * scan-raw-pointers.js — 全局扫描「指向 A 类原始档案的实指路径」字面量
 *
 * 为什么要有这个脚本（B-1 二轮修复的背景）：
 *   上一轮只改了 determinism.js 的 BASIS_NOTE 一处就收工，结果 organize-cli.js 里还有一处
 *   同样把 `raw/timeline.torn-tail.bin` 写进 index.json 的说明文字 —— 崩溃 run 一出撕裂尾行，
 *   包内核验就 FAIL。这一次不靠眼睛找，写脚本把 21 原型**所有源码**与**真实产物**扫一遍。
 *
 * 扫两件事：
 *   A. 源码静态扫描：21 原型 src/ 与 scripts/ 里所有 `raw/(blobs|timeline|meta|logs)…` 字面量，
 *      并判定「这段字符串最终会被写到哪里、会不会进外发包」；
 *   B. 产物实测扫描：对指定 run 目录（默认 = 复测 fixture + 本次 e5c 撕裂尾行 run）的
 *      analysis/ 与 bundle/ 全量文本扫描，列出命中。
 *
 * 判定规则（写死在脚本里，可复跑、可复核）：
 *   1. 注释行（行首为 * 或 //）→ 不进包；
 *   2. scripts/ 下为实验脚本，只打印到终端与 experiments/ 日志 → 不进包；
 *   3. src/ 下按「写入目的地」判：写进 analysis/ 或 manifest.json（manifest 会被复制进包）= 进包；
 *      写进 raw/（A 类，内网留存）= 不进包。
 *
 * 用法：node scripts/scan-raw-pointers.js [runDir ...]
 *   不给 runDir 时自动扫 out/run-retest-* 与 experiments/fixtures/run-e5c-torn-tail。
 */
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const P21 = path.join(HERE, '..');
const EXP = path.join(P21, 'experiments');
const ROOT_OUT = 'D:/development/网页采集/out';

/** 与 14 assert-evidence-reachable.js:142 完全一致的命中形态，避免两套口径 */
const RAW_POINTER_RE = /raw\/(?:blobs|timeline|meta|logs)[^\s"']*/g;

/**
 * 「这段字符串最终写到哪里」的判定表（源码扫描用）。
 * ship: true = 会进外发包（必须清掉）；false = 只落在内网/终端（可保留，但需说明理由）。
 */
const WRITE_TARGET = {
  'src/organize-cli.js': {
    ship: true,
    target: 'analysis/index.json 的 redaction 说明 + run 根 manifest.json（manifest 会被复制进包）',
    why: '这两个文件都会进外发包：index.json 直接是包内六清单入口，manifest.json 由 export-bundle 复制进 bundle/',
  },
  'src/export-bundle.js': {
    ship: true,
    target: 'bundle/ 外发包',
    why: '出包环节，写进去的都进包',
  },
  'src/determinism.js': {
    ship: true,
    target: 'analysis/index.json、evidence/index.json、verify-report.json（经 BASIS_NOTE 注入）',
    why: 'BASIS_NOTE 会被注入包内多处产物（上一轮已修的就是这一处）',
  },
  'src/seal-repair.js': {
    ship: false,
    target: 'raw/timeline.ndjson（A 类原始档案，内网留存）',
    why: '写的是 A 类原始档案本身；14 证据包明确排除 meta.* 行，实测包内无命中',
  },
  'src/capture-child.js': {
    ship: false,
    target: 'raw/timeline.ndjson（A 类原始档案，内网留存）',
    why: '时间线内的截图引用，属于原始档案内部指针，不外发',
  },
  'src/run-session.js': {
    ship: false,
    target: '终端输出（业务人员可见，不落盘进包）',
    why: '仅打印进度与路径提示，不写进任何产物',
  },
  'src/manifest.js': {
    ship: true,
    target: 'run 根 manifest.json（会被复制进包）',
    why: 'manifest 助手，写入内容随 manifest 进包',
  },
};

function isCommentLine(line) {
  const t = line.trim();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
}

/** 只打印到终端的语句（console.log/warn/error）→ 不写进任何产物 */
function isConsoleLine(line) {
  return /console\.(log|warn|error)\s*\(/.test(line);
}

/** A. 源码静态扫描 */
function scanSources() {
  const hits = [];
  for (const sub of ['src', 'scripts']) {
    const dir = path.join(P21, sub);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
      if (!name.endsWith('.js')) continue;
      const rel = sub + '/' + name;
      const file = path.join(dir, name);
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        const m = line.match(new RegExp(RAW_POINTER_RE.source, 'g'));
        if (!m) return;
        const comment = isCommentLine(line);
        const console_ = isConsoleLine(line);
        const rule = WRITE_TARGET[rel] || { ship: false, target: '（实验脚本：仅打印到终端与 experiments/ 日志）', why: '不进包' };
        let target = rule.target, ship = rule.ship, why = rule.why;
        if (console_) {
          target = '终端输出（业务/运维人员可见，不落盘、不进包）';
          ship = false;
          why = 'console 语句只打印到终端，不写进任何产物';
        }
        hits.push({
          file: rel, line: i + 1, literals: [...new Set(m)],
          context: line.trim().slice(0, 120),
          isComment: comment, isConsole: console_,
          writeTarget: target,
          ship: (comment || console_) ? false : ship,
          why: comment ? '注释行，不产生任何输出' : why,
        });
      });
    }
  }
  return hits;
}

/** B. 产物实测扫描（文本类文件全量） */
function scanDir(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'screenshots') walk(p); continue; }
      if (!/\.(json|ndjson|md|txt)$/.test(e.name)) continue;
      const text = fs.readFileSync(p, 'utf8');
      const m = text.match(new RegExp(RAW_POINTER_RE.source, 'g'));
      if (m) out.push({ file: path.relative(dir, p).split(path.sep).join('/'), hits: [...new Set(m)].slice(0, 5) });
    }
  };
  walk(dir);
  return out;
}

function scanProducts(runDirs) {
  const res = [];
  for (const runDir of runDirs) {
    if (!fs.existsSync(runDir)) continue;
    res.push({
      runId: path.basename(runDir),
      analysis: scanDir(path.join(runDir, 'analysis')),
      bundle: scanDir(path.join(runDir, 'bundle')),
      bundleAnalysis: scanDir(path.join(runDir, 'bundle', 'analysis')),
    });
  }
  return res;
}

function defaultRunDirs() {
  const dirs = [];
  const fx = path.join(EXP, 'fixtures', 'run-e5c-torn-tail');
  if (fs.existsSync(fx)) dirs.push(fx);
  if (fs.existsSync(ROOT_OUT)) {
    for (const name of fs.readdirSync(ROOT_OUT).sort()) {
      if (name.startsWith('run-retest-')) dirs.push(path.join(ROOT_OUT, name));
    }
  }
  return dirs;
}

function main() {
  const lines = [];
  const say = (s) => { lines.push(s); console.log(s); };

  const runDirs = process.argv.slice(2).length ? process.argv.slice(2) : defaultRunDirs();

  say('== 全局扫描：指向 A 类原始档案的实指路径字面量 ==');
  say('口径（与 14 assert-evidence-reachable.js:142 同一条正则）: ' + RAW_POINTER_RE.source);
  say('');

  // ---- A 源码 ----
  const srcHits = scanSources();
  const shipHits = srcHits.filter((h) => h.ship);
  say('---- A. 源码静态扫描（src/ + scripts/）----');
  say('命中行数: ' + srcHits.length + '　其中**会写进外发包**: ' + shipHits.length);
  say('');
  say('| 位置 | 字面量 | 写到哪 | 进包？ | 理由 |');
  say('|---|---|---|---|---|');
  for (const h of srcHits) {
    say('| `' + h.file + ':' + h.line + '` | `' + h.literals.join('`, `') + '` | ' +
      h.writeTarget + ' | ' + (h.ship ? '**是**' : '否') + ' | ' + h.why + ' |');
  }
  say('');
  say('会进外发包的（必须清掉）：');
  for (const h of shipHits) say('  - ' + h.file + ':' + h.line + '  →  ' + h.context);
  if (!shipHits.length) say('  （无）');
  say('');

  // ---- B 产物 ----
  const products = scanProducts(runDirs);
  say('---- B. 产物实测扫描 ----');
  for (const p of products) {
    const a = p.analysis.length, b = p.bundle.length;
    say('run=' + p.runId + '：analysis/ 命中 ' + a + ' 处｜bundle/（整包，含 manifest 副本）命中 ' + b + ' 处');
    for (const h of p.bundle) say('    · bundle/' + h.file + ' → ' + h.hits.join(', '));
    for (const h of p.analysis) say('    · analysis/' + h.file + ' → ' + h.hits.join(', '));
  }
  say('');

  const report = {
    v: 1, kind: 'raw-pointer-global-scan',
    regex: RAW_POINTER_RE.source,
    scannedRunDirs: runDirs,
    sources: { total: srcHits.length, shipCount: shipHits.length, hits: srcHits },
    products,
  };
  fs.writeFileSync(path.join(EXP, 'e5c-raw-pointer-scan.json'), JSON.stringify(report, null, 1), 'utf8');
  fs.writeFileSync(path.join(EXP, 'e5c-raw-pointer-scan.log'), lines.join('\n') + '\n', 'utf8');
  say('证据: experiments/e5c-raw-pointer-scan.{json,log}');
}

main();
