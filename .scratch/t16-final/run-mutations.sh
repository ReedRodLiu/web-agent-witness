#!/usr/bin/env bash
# Reviewer mutation harness: mutate sandbox source, rebuild, run ticket-16 tests, record which FAIL, restore.
# Restoration uses `git checkout --` on TRACKED files only (never rm -rf, never junction/symlink).
set -u
SB=/d/development/wb-wt/rev-16e
TSC="node /d/development/wb-wt/_rv16tools/node_modules/typescript/bin/tsc"
LOG=/d/development/网页采集/.scratch/t16-final/mutations.log
: > "$LOG"

run_case () {
  local name="$1"
  echo "############ MUTATION: $name" | tee -a "$LOG"
  ( cd "$SB" && $TSC -p tsconfig.review.json >/dev/null 2>&1 )
  ( cd "$SB" && node --test dist/tests/organize-evidence.test.js 2>&1 ) \
    | grep -E "^(✖|ℹ (tests|pass|fail))" | tee -a "$LOG"
  # restore
  ( cd "$SB" && git checkout -- src/ config/ >/dev/null 2>&1 )
  git -C "$SB" status --short | grep -v "^??" | tee -a "$LOG"
  echo "" | tee -a "$LOG"
}

python_patch () { # file old new
  python - "$1" "$2" "$3" <<'PY'
import sys, io
p, old, new = sys.argv[1], sys.argv[2], sys.argv[3]
s = io.open(p, encoding='utf-8').read()
assert s.count(old) == 1, 'anchor count=%d for %s' % (s.count(old), p)
io.open(p, 'w', encoding='utf-8', newline='').write(s.replace(old, new))
print('patched ' + p)
PY
}

TARGET="$SB/src/organize/evidence.ts"
RED="$SB/src/organize/redaction.ts"

# ---- baseline (must be all-green) ----
echo "############ BASELINE (unmutated)" | tee -a "$LOG"
( cd "$SB" && $TSC -p tsconfig.review.json >/dev/null 2>&1 && node --test dist/tests/organize-evidence.test.js 2>&1 ) \
  | grep -E "^(✖|ℹ (tests|pass|fail))" | tee -a "$LOG"
echo "" | tee -a "$LOG"

# M1: drop evidencePack double-write
python_patch "$TARGET" '    entry.evidencePack = refs;' '    void refs;'
run_case "M1 去掉 evidencePack 双写（applyEvidenceDoubleWrite 不再写入）"

# M2: break seqIndex consistency (seqRange min off-by-one)
python_patch "$TARGET" 'seqRange: [v.min, v.max]' 'seqRange: [v.min + 1, v.max]'
run_case "M2 破坏 seqIndex 一致性（声明 seqRange 下界 +1）"

# M3: skip redactDoc over evidence text media
python_patch "$TARGET" '    if (f.kind === '"'"'ndjson'"'"') {' '    if (false && f.kind === '"'"'ndjson'"'"') {'
run_case "M3 跳过证据包文本介质的 redactDoc（ndjson 分支短路）"

# M4: make where pointers unresolvable (remove JSON-string descent)
python_patch "$RED" '    if (typeof cur === '"'"'string'"'"') {' '    if (false && typeof cur === '"'"'string'"'"') {'
run_case "M4 让 where 指针不可解析（去掉 resolveRedactionWhere 的字符串内 JSON 下钻）"

# M5: drop a required kind from REQUIRED_KIND_FILE
python_patch "$TARGET" "  'click', 'contextmenu', 'input', 'change', 'submit', 'focus'," "  'click', 'contextmenu', 'input', 'submit', 'focus',"
run_case "M5 从 ACTION_KINDS/REQUIRED_KIND_FILE 丢掉 action.change"

echo "############ FINAL RESTORE CHECK" | tee -a "$LOG"
git -C "$SB" status --short | tee -a "$LOG"
( cd "$SB" && $TSC -p tsconfig.review.json >/dev/null 2>&1 && node --test dist/tests/organize-evidence.test.js 2>&1 ) \
  | grep -E "^(✖|ℹ (tests|pass|fail))" | tee -a "$LOG"
