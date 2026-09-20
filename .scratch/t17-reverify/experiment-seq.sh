#!/usr/bin/env bash
# 决定性实验：验证「crash-drill Part C 失败」是否由「紧接 npm test 之后」触发。
# 对照：gate 中 crash-drill#1 紧跟 npm test ×3 之后 → FAIL；随后单独跑 → PASS ×5。
# 本实验：npm test → 立即 crash-drill，连做 2 轮，全程严格串行。
set -u
cd "$(cd "$(dirname "$0")/../.." && pwd)" || exit 2
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
[ -f package.json ] || { echo "FATAL: 不在仓库根 ($(pwd))"; exit 2; }

R=.scratch/t17-reverify
EV="C:/Users/lyx37/AppData/Local/Temp/ac-crash-drill/evidence.json"

echo "===== 实验：npm test → 立即 crash-drill（2 轮）====="
for i in 1 2; do
  TL="$R/10-seq-npmtest-$i.log"
  DL="$R/10-seq-drill-$i.log"

  npm test > "$TL" 2>&1
  TE=$?
  NT=$(grep -E "^总计:" "$TL" | head -1)

  node scripts/crash-drill.js > "$DL" 2>&1
  DE=$?
  cp "$EV" "$R/10-seq-drill-$i-evidence.json" 2>/dev/null

  C=$(node -e "
try{
  const j=JSON.parse(require('fs').readFileSync('$R/10-seq-drill-$i-evidence.json','utf8'));
  const c=j.partC_bootRace||{}; const t=c.triggers||{}; const o=c.observed||{};
  console.log('exitCode='+t.exitCode+' timedOut='+t.timedOut+' atMs='+t.atMs
   +' rows='+o.rows+' first='+o.firstRowKind+' last='+o.lastRowKind
   +' sealDegraded='+o.sealDegraded+' lockLeft='+o.lockLeftBehind+' seqCont='+o.seqContinuous);
}catch(e){ console.log('(证据不可读: '+e.message+')'); }
" 2>/dev/null)

  NF=$(grep -c "^  ❌" "$DL")
  VD=$(grep -o "结论：.*" "$DL" | head -1)
  echo "[轮 $i] npm test EXIT=$TE ($NT) → crash-drill EXIT=$DE ❌=$NF"
  echo "        Part C: $C"
  echo "        $VD"
done
echo "===== 实验结束 ====="
