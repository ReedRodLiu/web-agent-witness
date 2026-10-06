#!/usr/bin/env bash
# rc-gate.sh — RC release gate 驱动（原生 Windows / 沙箱外）
#
# 为什么用 shell 重定向而不是 Node 的 spawnSync：本机 spawnSync 跑 npm/node 会返回
# EBUSY（pid=0 / status=null / stdout=undefined）—— **静默失败，不报错**。
# 这是项目记忆里已登记的坑；对策是让 shell 落盘、再读文件，绝不信 spawnSync 的返回值。
#
# 纪律：不 retry-until-green；每步单独记 exit code 与耗时。
set -u
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"

REPO="D:/development/网页采集"
OUT="D:/wb-gate3"
mkdir -p "$OUT"
SUMMARY="$OUT/rc-gate-summary.txt"
: > "$SUMMARY"

cd "$REPO" || exit 1

unset NODE_OPTIONS

log() { echo "$*" | tee -a "$SUMMARY"; }
stamp_now() { date +%s; }
elapsed() { echo "$(( $(stamp_now) - $1 ))s"; }

count_ac() {
  node -e "const fs=require('fs'),os=require('os');try{console.log(fs.readdirSync(os.tmpdir(),{withFileTypes:true}).filter(e=>e.isDirectory()&&/^ac-/.test(e.name)).length)}catch(e){console.log('ERR')}"
}

log "=== RC release gate · native Windows (outside WorkBuddy sandbox) ==="
log "time=$(date -Iseconds)"
log "node=$(node -v)"
log "npm=$(npm -v)"
log "NODE_OPTIONS=[${NODE_OPTIONS:-}]"
log "shim_in_env=$(node -e "console.log(/node-language-shim|node-brokered-fs-shim/.test(process.env.NODE_OPTIONS||''))")"
log "fs_rmSync_wrapped=$(node -e "const fs=require('fs');console.log(/wrappedRmSync|toAbsPath/.test(String(fs.rmSync)))")"
AC_BEFORE=$(count_ac)
log "TEMP_ac_dirs_before=$AC_BEFORE"

FAILED=0

run_step() {
  local label="$1"; shift
  local logfile="$OUT/step-$(echo "$label" | tr -c 'a-zA-Z0-9' '_').txt"
  local t0 ac_before ac_after dt code
  t0=$(stamp_now)
  ac_before=$(count_ac)
  log ""
  log "--- STEP: $label ---"
  "$@" > "$logfile" 2>&1
  code=$?
  dt=$(elapsed "$t0")
  ac_after=$(count_ac)
  log "exit=$code elapsed=$dt ac_before=$ac_before ac_after=$ac_after log=$logfile"
  # 抽取关键行
  grep -E '^(# (tests|pass|fail|skipped|todo)|not ok |=== \[|unit 车道|headful 串行车道|总计:|npm error)' "$logfile" | tail -60 | sed 's/^/   | /' | tee -a "$SUMMARY"
  local nfail
  nfail=$(grep -c '^not ok ' "$logfile" 2>/dev/null || echo 0)
  log "   notOk_lines=$nfail"
  if [ "$code" -ne 0 ]; then
    log "   VERDICT=FAIL"
    FAILED=$((FAILED+1))
  else
    log "   VERDICT=PASS"
  fi
  return 0
}

run_step "npm-ci"        npm ci
run_step "typecheck"     npm run typecheck
run_step "build"         npm run build
run_step "npm-test"      npm test

AC_AFTER=$(count_ac)
log ""
log "=== SUMMARY ==="
log "TEMP_ac_dirs_after=$AC_AFTERdelta_placeholder"
sed -i "s/TEMP_ac_dirs_after=.*/TEMP_ac_dirs_after=$AC_AFTER/" "$SUMMARY"
log "failed_steps=$FAILED"
log "log_dir=$OUT"
exit $FAILED