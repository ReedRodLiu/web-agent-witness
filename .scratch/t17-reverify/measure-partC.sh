#!/usr/bin/env bash
# crash-drill Part C 稳定性测量：连跑 N 轮，逐轮留存 evidence.json 并抽取 triggers。
# 目的：判定 Part C（启动窗口竞态）是「宿主负载驱动」还是「可复现产品缺陷」。
set -u
# 脚本位于 .scratch/t17-reverify/ → 上跳两级才是仓库根
cd "$(cd "$(dirname "$0")/../.." && pwd)" || exit 2
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
[ -f package.json ] && [ -f scripts/crash-drill.js ] || { echo "FATAL: 不在仓库根 ($(pwd))"; exit 2; }

R=.scratch/t17-reverify
EV="C:/Users/lyx37/AppData/Local/Temp/ac-crash-drill/evidence.json"
N=${1:-4}

echo "===== crash-drill Part C 稳定性测量：$N 轮（严格串行，无并发对手）====="
for i in $(seq 1 "$N"); do
  LOG="$R/09-drill-loop-$i.log"
  node scripts/crash-drill.js > "$LOG" 2>&1
  EC=$?
  cp "$EV" "$R/09-drill-loop-$i-evidence.json" 2>/dev/null

  # 抽取 Part C 结果（注意：evidence.json 中 Part C 的数据键为 observed，非 beforeRepair）
  C_SUM=$(node -e "
try{
  const j=JSON.parse(require('fs').readFileSync('$R/09-drill-loop-$i-evidence.json','utf8'));
  const c=j.partC_bootRace||{};
  const t=c.triggers||{};
  const o=c.observed||{};
  console.log('exitCode='+t.exitCode+' timedOut='+t.timedOut+' triggerAtMs='+t.atMs
    +' rows='+o.rows
    +' firstKind='+o.firstRowKind
    +' lastKind='+o.lastRowKind
    +' sealDegraded='+o.sealDegraded
    +' lockLeft='+o.lockLeftBehind
    +' seqCont='+o.seqContinuous
    +' || outputTail='+String(c.outputTail||'').replace(/\s+/g,' ').slice(-320));
}catch(e){ console.log('(证据不可读: '+e.message+')'); }
" 2>/dev/null)

  VERDICT=$(grep -o "结论：.*" "$LOG" | head -1)
  CF=$(grep -c "^  ❌" "$LOG")
  echo "run$i EXIT=$EC ❌数=$CF | $C_SUM"
  echo "         $VERDICT"
done
echo "===== 测量结束 ====="
