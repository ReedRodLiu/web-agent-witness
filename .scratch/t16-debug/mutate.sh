#!/bin/bash
# usage: mutate.sh <name> <python-repl-script>
set -e
cd "D:/development/网页采集"
name="$1"; script="$2"
python "$script"
if ! npm run build >/tmp/mut-build.log 2>&1; then echo "BUILD FAILED (mutation aborted)"; cat /tmp/mut-build.log | tail -5; exit 3; fi
echo "===== MUTATION: $name ====="
node --test dist/tests/organize-evidence.test.js 2>&1 | grep -E "^✖|^ℹ (tests|pass|fail)" | head -12
echo "----- focused: redaction/m4/m1-m2 -----"
node --test dist/tests/organize-redaction.test.js dist/tests/organize-m4.test.js dist/tests/organize-m1-m2.test.js 2>&1 | grep -E "^✖|^ℹ (tests|pass|fail)" | head -8
# restore per-file (explicit)
cp .scratch/t16-verify/mutation-backup/evidence.ts .scratch/t16-verify/mutation-backup/redaction.ts .scratch/t16-verify/mutation-backup/organize-cli.ts src/organize/
cp .scratch/t16-verify/mutation-backup/evidence-reachability.ts src/verify/
rm -f src/organize/evidence-reachability.ts
npm run build >/dev/null 2>&1
echo "----- RESTORED -----"
