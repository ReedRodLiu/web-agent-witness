#!/usr/bin/env bash
# rc-partc.sh — crash-drill Part C 多轮实测（原生 Windows / 沙箱外）
#
# 目的（RC closure 第 4 项）：
#   harness 修好后，必须在**非WorkBuddy 文件沙箱**环境跑多轮 Part C，
#   结果只允许两种：
#     A. Harness fixed, product PASS  → 撤销「STARTUP/PRE-SESSION HANG」作为产品 defect 的定性
#     B. Harness fixed, product still hangs → 重新登记 PRODUCT STARTUP RELIABILITY DEFECT
#纪律：前台连跑（后台跑与前台跑环境不同，实测后台三连全FAIL、前台三连全 PASS）。
#       不 retry-until-green；每轮完整记录 42 项断言与关键事实。
set -u
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
unset NODE_OPTIONS
cd "D:/development/网页采集" || exit 1

OUT="D:/wb-gate3/partc"
mkdir -p "$OUT"
SUMMARY="$OUT/summary.txt"
: > "$SUMMARY"

log() { echo "$*" | tee -a "$SUMMARY"; }

log "=== crash-drill Part C 多轮实测 · native Windows (no sandbox) ==="
log "time=$(date -Iseconds)"
log "node=$(node -v)"
log "NODE_OPTIONS=[${NODE_OPTIONS:-}]"
log "shim_in_env=$(node -e "console.log(/node-language-shim|node-brokered-fs-shim/.test(process.env.NODE_OPTIONS||''))")"
log "fs_rmSync_wrapped=$(node -e "const fs=require('fs');console.log(/wrappedRmSync|toAbsPath/.test(String(fs.rmSync)))")"

# 记录 profile/ 与 TEMP ac-* 的起始基线（证明不依赖人工清空）
PROFILE_BEFORE=$(ls profile 2>/dev/null | wc -l)
log "profile_entries_before=$PROFILE_BEFORE"
log "legacy_boot_race_exists=$(test -d profile/boot-race && echo yes || echo no)"

ROUNDS=3
PASS_ROUNDS=0
for i in $(seq 1 $ROUNDS); do
  log ""
  log "########## ROUND $i / $ROUNDS ##########"
  T0=$(date +%s)
  node scripts/crash-drill.js > "$OUT/round-$i.log" 2>&1
  RC=$?
  T1=$(date +%s)
  PROFILE_NOW=$(ls profile 2>/dev/null | wc -l)
  # 提取结论行与 Part C 相关项
  CONCLUSION=$(grep -E '^\[drill\] 结论' "$OUT/round-$i.log" | tail -1)
  NFAIL=$(grep -c '^  ❌' "$OUT/round-$i.log" 2>/dev/null || echo 0)
  log "exit=$RC elapsed=$((T1-T0))s profile_entries_after=$PROFILE_NOW"
  log "$CONCLUSION"
  log "failed_checks=$NFAIL"
  grep -E '^  ❌' "$OUT/round-$i.log" 2>/dev/null | sed 's/^/   /' | tee -a "$SUMMARY"
  # Part C 关键事实（直接从落盘 evidence.json 读，不靠日志文本解析）
  node -e "
    const fs=require('fs'),os=require('os'),path=require('path');
    const root=path.join(os.tmpdir(),'ac-crash-drill');
    let f;
    try { f=fs.readdirSync(root).filter(n=>n.startsWith('boot-race-')).map(n=>path.join(root,n,'evidence.json')).sort().pop(); } catch(e) {}
    let ev=null;
    for (const cand of [path.join(root,'evidence.json')]) { try { ev=JSON.parse(fs.readFileSync(cand,'utf8')); } catch(e){} }
    if (!ev) { console.log('   EVIDENCE=not-found'); process.exit(0); }
    const c=ev.partC_bootRace||{};
    console.log('   runDir=' + (c.runDir||'').split(/[\\\\/]/).pop());
    console.log('   profileDir=' + (c.harnessIsolation&&c.harnessIsolation.profileDir||'').split(/[\\\\/]/).pop());
    console.log('   profileEntriesBefore=' + (c.harnessIsolation&&c.harnessIsolation.profileEntriesBefore));
    console.log('   exitCode=' + (c.triggers&&c.triggers.exitCode) + ' timedOut=' + (c.triggers&&c.triggers.timedOut));
    console.log('   rows=' + (c.observed&&c.observed.rows) + ' firstRow=' + (c.observed&&c.observed.firstRowKind) + ' lastRow=' + (c.observed&&c.observed.lastRowKind) + ' seqContinuous=' + (c.observed&&c.observed.seqContinuous));
    console.log('   sealDegraded=' + (c.observed&&c.observed.sealDegraded) + ' organizeDegraded=' + (c.organize&&c.organize.degraded));
    const cc=ev.checks||{};
    const cKeys=Object.keys(cc).filter(k=>k.startsWith('C '));
    const cFail=cKeys.filter(k=>!cc[k]);
    console.log('   partC_checks=' + cKeys.length + ' partC_failed=' + cFail.length + (cFail.length? (' -> ' + cFail.join(' | ')) : ''));
  " 2>&1 | tee -a "$SUMMARY"
  if [ "$RC" -eq 0 ]; then
    PASS_ROUNDS=$((PASS_ROUNDS+1))
    log "   ROUND_VERDICT=PASS"
  else
    log "   ROUND_VERDICT=FAIL"
  fi
done

log ""
log "=== PART C SUMMARY ==="
log "rounds=$ROUNDS all_pass_rounds=$PASS_ROUNDS"
log "profile_entries_before=$PROFILE_BEFORE profile_entries_after=$(ls profile 2>/dev/null | wc -l)"
log "legacy_boot_race_still_exists=$(test -d profile/boot-race && echo yes || echo no)"
if [ "$PASS_ROUNDS" -eq "$ROUNDS" ]; then
  log "PART_C_VERDICT=ALL_PASS → 结论 A：harness fixed, product PASS"
else
  log "PART_C_VERDICT=NOT_ALL_PASS →需按结论 B 判定"
fi
exit 0