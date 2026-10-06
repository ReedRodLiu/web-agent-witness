#!/usr/bin/env bash
# rc-reverify.sh — 正式 A/B run 机器侧复核（原生 Windows / 沙箱外）
#
# 为什么是 .sh 而不是 Node 驱动：本机 spawnSync/execFileSync **带管道** 时返回 EBUSY
# （pid=0/status=null/stdout=undefined，静默失败）。第一版 Node 驱动因此 6 步全部 exit=null，
# 其"raw 不改 = true"是**空断言**（没进程运行 ⇒ 什么都没变）。本版用 shell 重定向落盘，
# 再从文件读 exit code与输出 —— 这是对策，不是风格选择。
#
# 纪律：逐条硬要求都落成可比对的事实，不靠"跑完了"这种自述。
set -u
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
unset NODE_OPTIONS
cd "D:/development/网页采集" || exit 1

OUT="D:/wb-gate3/reverify"
rm -rf "$OUT"; mkdir -p "$OUT"
SUM="$OUT/summary.txt"
: > "$SUM"
log() { echo "$*" | tee -a "$SUM"; }

RUNS="run-2026-10-06T000407-fb24 run-2026-09-27T060534-89c3"

log "=== 正式 A/B run 机器侧复核（当前 HEAD · native Windows）==="
log "time=$(date -Iseconds)  node=$(node -v)"
log "shim_in_env=$(node -e "console.log(/node-language-shim|node-brokered-fs-shim/.test(process.env.NODE_OPTIONS||''))")"

count_ac() {
  node -e "const fs=require('fs'),os=require('os');try{console.log(fs.readdirSync(os.tmpdir(),{withFileTypes:true}).filter(e=>e.isDirectory()&&/^ac-/.test(e.name)).length)}catch(e){console.log(-1)}"
}
hash_tree() {
  # 输出 <相对路径> <sha256> 排序后的稳定摘要 + 文件数
  node -e "
    const fs=require('fs'),path=require('path'),crypto=require('crypto');
    const root=process.argv[1];
    const rows=[];
    (function walk(d){ for(const e of fs.readdirSync(d,{withFileTypes:true})){ const p=path.join(d,e.name);
      if(e.isDirectory()) walk(p); else if(e.isFile()) rows.push(path.relative(root,p).split(path.sep).join('/')+' '+crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')); } })(root);
    rows.sort();
    console.log(rows.length + ' ' + crypto.createHash('sha256').update(rows.join('\n')).digest('hex'));
  " "$1"
}
# 人工区= report.md 中的小节标题 + 勾选行（verify-report 只应刷新机器事实）
human_section() {
  node -e "
    const fs=require('fs');
    if(!fs.existsSync(process.argv[1])){console.log('NO_REPORT');process.exit(0)}
    const t=fs.readFileSync(process.argv[1],'utf8');
    console.log(t.split(/\r?\n/).filter(l=>/^#{2,4}\s/.test(l)||/^\[[ xX]\]/.test(l)).join('\n'));
  " "$1"
}

for RUN in $RUNS; do
  RD="D:/development/网页采集/out/$RUN"
  log ""
  log "########## $RUN ##########"
  if [ ! -d "$RD" ]; then log "RUN_MISSING"; continue; fi

  RAW_B=$(hash_tree "$RD/raw");   ANA_B=$(hash_tree "$RD/analysis")
  HUM_B=$(human_section "$RD/verification/report.md")
  AC_B=$(count_ac)
  log "raw_before=$RAW_B"
  log "analysis_before=$ANA_B"
  log "ac_before=$AC_B"

  for STEP in archive sensitive evidence sample report; do
    node "dist/src/verify/verify-$STEP.js" "$RD" > "$OUT/$RUN-$STEP.txt" 2>&1
    RC=$?
    log "  -- verify-$STEP exit=$RC"
    grep -E 'PASS|FAIL|DEGRADED|dangling|悬空|命中|结论|通过' "$OUT/$RUN-$STEP.txt" | tail -8 | sed 's/^/     | /' | tee -a "$SUM"
  done

  node "dist/src/verify/verify-v1.js" "$RUN" > "$OUT/$RUN-v1.txt" 2>&1
  RC=$?
  log "  -- verify-v1 exit=$RC"
  grep -E 'PASS|FAIL|DEGRADED|dangling|悬空|命中|结论|机器' "$OUT/$RUN-v1.txt" | tail -12 | sed 's/^/     | /' | tee -a "$SUM"

  RAW_A=$(hash_tree "$RD/raw");   ANA_A=$(hash_tree "$RD/analysis")
  HUM_A=$(human_section "$RD/verification/report.md")
  AC_A=$(count_ac)
  log "  == raw:      before=[$RAW_B] after=[$RAW_A]  UNCHANGED=$([ "$RAW_B" = "$RAW_A" ] && echo YES || echo NO)"
  log "  == analysis: before=[$ANA_B] after=[$ANA_A]  REWRITTEN=$([ "$ANA_B" = "$ANA_A" ] && echo NO || echo YES)"
  log "  == 人工区保留: $([ "$HUM_B" = "$HUM_A" ] && echo YES || echo NO)"
  log "  == TEMP ac-*: $AC_B -> $AC_A  delta=$((AC_A - AC_B))"
done

log ""
log "=== 人工区实际内容（A）==="
node "dist/src/verify/verify-report.js" "D:/development/网页采集/out/run-2026-10-06T000407-fb24" >/dev/null 2>&1
sed -n '1,40p' "D:/development/网页采集/out/run-2026-10-06T000407-fb24/verification/report.md" >> "$SUM"
exit 0