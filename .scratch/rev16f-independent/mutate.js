/**
 * Mutation harness: apply a named mutation to the copied config/dist under ./mut,
 * then run the focused evidence test and report pass/fail + which test names failed.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const MUT = path.join(__dirname, 'mut');
const RED = path.join(MUT, 'dist', 'src', 'organize', 'redaction.js');
const EVID = path.join(MUT, 'dist', 'src', 'organize', 'evidence.js');
const RULES = path.join(MUT, 'config', 'default-rules.json');

const ORIG = {
  [RED]: fs.readFileSync(RED, 'utf8'),
  [EVID]: fs.readFileSync(EVID, 'utf8'),
  [RULES]: fs.readFileSync(RULES, 'utf8'),
};

function restore() {
  for (const [f, s] of Object.entries(ORIG)) fs.writeFileSync(f, s, 'utf8');
}

function mutate(name) {
  restore();
  const hit = (file, from, to, count) => {
    const s = fs.readFileSync(file, 'utf8');
    const n = s.split(from).length - 1;
    if (n === 0) throw new Error('mutation target not found in ' + file + ': ' + JSON.stringify(from.slice(0, 60)));
    fs.writeFileSync(file, s.split(from).join(to), 'utf8');
    return n;
  };
  switch (name) {
    case 'M11-kr03-no-xappkey': {
      // remove x-app-key from KR03 pattern in the rules file
      const doc = JSON.parse(ORIG[RULES]);
      const kr = doc.keyRules.find((r) => r.id === 'KR03');
      console.log('  KR03 pattern before: ' + kr.pattern);
      if (!kr.pattern.includes('x-?app-?key')) throw new Error('x-app-key alternative not found');
      kr.pattern = kr.pattern.replace('|x-?app-?key', '');
      console.log('  KR03 pattern after : ' + kr.pattern);
      fs.writeFileSync(RULES, JSON.stringify(doc, null, 2), 'utf8');
      break;
    }
    case 'M12a-no-escaped-key-decode': {
      // neutralize the bare-escape decode branch: escaped key (\u0074oken) never recognized
      hit(RED,
        "        try {\n            const v = JSON.parse('\"' + s + '\"');\n            if (typeof v === 'string')\n                return { value: v, mode: 'bare' };\n        }",
        "        try {\n            if (true) throw new Error('mutated');\n            const v = JSON.parse('\"' + s + '\"');\n            if (typeof v === 'string')\n                return { value: v, mode: 'bare' };\n        }");
      break;
    }
    case 'M12b-no-array-string-json': {
      // make scanTextDeep skip texts that start with '[' (array-of-string JSON branch)
      hit(RED,
        "    const scanTextDeep = (text, medium, where, evidence, depth) => {\n        if (depth > DEEP_SCAN_MAX || !mediumOn(medium))\n            return text;",
        "    const scanTextDeep = (text, medium, where, evidence, depth) => {\n        if (depth > DEEP_SCAN_MAX || !mediumOn(medium))\n            return text;\n        if (text.trimStart().startsWith('['))\n            return text;");
      break;
    }
    case 'M12c-no-literal-decode': {
      // neutralize the literal-string decode branch (outer-quoted JSON string)
      hit(RED,
        "        if (s.length >= 2 && s.startsWith('\"') && s.endsWith('\"')) {\n            try {\n                const v = JSON.parse(s);\n                if (typeof v === 'string')\n                    return { value: v, mode: 'literal' };\n            }",
        "        if (false && s.length >= 2 && s.startsWith('\"') && s.endsWith('\"')) {\n            try {\n                const v = JSON.parse(s);\n                if (typeof v === 'string')\n                    return { value: v, mode: 'literal' };\n            }");
      break;
    }
    case 'M12d-no-object-recursion': {
      // disable the whole "string parses as JSON object/array" branch (③)
      hit(RED, "                if (head.startsWith('{') || head.startsWith('[')) {", "                if (false && (head.startsWith('{') || head.startsWith('['))) {");
      break;
    }
    case 'M12e-no-array-in-object-recursion': {
      // only arrays stop being parsed in branch ③
      hit(RED, "                if (head.startsWith('{') || head.startsWith('[')) {", "                if (head.startsWith('{')) {");
      break;
    }
    case 'M13a-leaf-guard-only': {
      hit(RED, "                if (node.trim() === '')\n                    return node;", "                if (false)\n                    return node;");
      break;
    }
    case 'M13b-pair-guard-only': {
      hit(RED, "        if (valRaw.trim() === '')\n            return null;", "        if (false)\n            return null;");
      break;
    }
    case 'M13c-both-guards': {
      hit(RED, "                if (node.trim() === '')\n                    return node;", "                if (false)\n                    return node;");
      hit(RED, "        if (valRaw.trim() === '')\n            return null;", "        if (false)\n            return null;");
      break;
    }
    case 'M14-reason-always-crop': {
      hit(EVID, "omitShotReason.get(sid) ?? 'crop-policy'", "'crop-policy'");
      hit(EVID, "omitStructReason.get(sid) ?? 'crop-policy'", "'crop-policy'");
      break;
    }
    case 'M14b-reason-always-blobmissing': {
      // flip: label everything blob-missing (proves the test discriminates direction)
      hit(EVID, "omitStructReason.set(sid, 'crop-policy')", "omitStructReason.set(sid, 'blob-missing')");
      break;
    }
    case 'M12f-restore-userDataKeys-gate': {
      // reinstate the userDataKeys gate on the string-JSON recursion branch (N3 target)
      hit(RED,
        "            {\n                const head = node.trimStart();",
        "            if (userDataKeys) {\n                const head = node.trimStart();");
      break;
    }
    case 'M14c-longShot-reason-always-crop': {
      // corrupt ONLY the longShot reason expression (leave shot/struct untouched)
      hit(EVID, "        : { omittedInBundle: true, policy: o.shots, reason: omitShotReason.get(sid) ?? 'crop-policy', chunkCount:", "        : { omittedInBundle: true, policy: o.shots, reason: 'crop-policy', chunkCount:");
      break;
    }
    case 'M14d-longShot-reason-wrong-map': {
      // longShot uses struct map (proves which source is bound)
      hit(EVID, "        : { omittedInBundle: true, policy: o.shots, reason: omitShotReason.get(sid) ?? 'crop-policy', chunkCount:", "        : { omittedInBundle: true, policy: o.shots, reason: omitStructReason.get(sid) ?? 'crop-policy', chunkCount:");
      break;
    }
    default: throw new Error('unknown mutation ' + name);
  }
}

function run() {
  try {
    const out = execFileSync(process.execPath, ['--test', path.join(MUT, 'dist', 'tests', 'organize-evidence.test.js')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status || 1, out: (e.stdout || '') + (e.stderr || '') };
  }
}

const names = process.argv.slice(2);
const results = [];
for (const name of names) {
  mutate(name);
  const r = run();
  const failed = r.out.split('\n').filter((l) => /^\s*✖/.test(l)).map((l) => l.trim());
  const pass = (r.out.match(/ℹ pass (\d+)/) || [])[1];
  const fail = (r.out.match(/ℹ fail (\d+)/) || [])[1];
  console.log('### MUTATION ' + name + ' -> ' + (r.code === 0 ? 'SUITE PASS (mutant survived!)' : 'SUITE FAIL') + ' pass=' + pass + ' fail=' + fail);
  for (const f of failed) console.log('    FAILED: ' + f);
  results.push({ name, code: r.code, failed, pass, fail });
}
restore();
console.log('\nJSON: ' + JSON.stringify(results));
