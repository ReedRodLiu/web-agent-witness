"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * verify-evidence.test.ts — 无 raw 环境自包含断言（DEMO 无关；构造最小合法/非法 analysis/）
 *
 * 反向用例（spec §8）：
 *  - 最小合法自包含 analysis/ → 复制无 raw 环境后 pass=true，悬空=0
 *  - 截图文件缺失（视觉锚点断链）→ C 项 FAIL → pass=false
 *  - 包引用指向不存在 seq → B/B2 悬空 → pass=false
 * 防真空：整体删除双写引用会 FAIL（由 assertEvidenceReachable 内守卫保证，这里仅确认可达性）。
 */
const node_test_1 = require("node:test");
const node_assert_1 = __importDefault(require("node:assert"));
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const verify_evidence_1 = require("../src/verify/verify-evidence");
function buildAnalysis(dir, opts) {
    const ev = path_1.default.join(dir, 'evidence');
    fs_1.default.mkdirSync(path_1.default.join(ev, 'screenshots'), { recursive: true });
    fs_1.default.mkdirSync(path_1.default.join(ev, 'structs'), { recursive: true });
    fs_1.default.mkdirSync(path_1.default.join(dir, 'redaction'), { recursive: true });
    fs_1.default.writeFileSync(path_1.default.join(dir, 'index.json'), JSON.stringify({
        selfContained: true,
        entries: { evidence: 'evidence/index.json' },
        evidence: { index: 'evidence/index.json' },
    }), 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(ev, 'index.json'), JSON.stringify({ selfContained: true, seqIndex: { 'actions.ndjson': { kinds: ['action.click'], rows: 1, seqRange: [1, 1] } } }), 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(ev, 'actions.ndjson'), JSON.stringify({ seq: 1, kind: 'action.click' }) + '\n', 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(ev, 'page-states.ndjson'), JSON.stringify({ seq: 1, shot: { ref: 'evidence/screenshots/s1.png' }, struct: { ref: 'evidence/structs/t1.json' } }) + '\n', 'utf8');
    if (!opts?.dropScreenshot)
        fs_1.default.writeFileSync(path_1.default.join(ev, 'screenshots', 's1.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs_1.default.writeFileSync(path_1.default.join(ev, 'structs', 't1.json'), JSON.stringify({ v: 1 }));
    fs_1.default.writeFileSync(path_1.default.join(dir, 'redaction', 'review-checklist.md'), '# review\nevidence/screenshots/s1.png\n', 'utf8');
    // 七清单之一带包引用（B）与数字 seq 引用（B2），均指向存在的 actions.ndjson#1
    const ref = opts?.danglingRef ? 'evidence/actions.ndjson#99' : 'evidence/actions.ndjson#1';
    fs_1.default.writeFileSync(path_1.default.join(dir, 'snapshots.json'), JSON.stringify({ groups: [{ evidencePack: ref, evidence: [1] }] }), 'utf8');
}
(0, node_test_1.test)('valid self-contained analysis → pass, dangling=0 (no-raw env)', () => {
    const root = fs_1.default.mkdtempSync(path_1.default.join(os_1.default.tmpdir(), 'vevid-'));
    const analysis = path_1.default.join(root, 'analysis');
    fs_1.default.mkdirSync(analysis, { recursive: true });
    buildAnalysis(analysis);
    const r = (0, verify_evidence_1.verifyEvidence)(root);
    node_assert_1.default.equal(r.fatal, null);
    node_assert_1.default.ok(r.result, '应有 assertEvidenceReachable 结果');
    node_assert_1.default.equal(r.result.pass, true, JSON.stringify(r.result.checks.map((c) => [c.name, c.pass, c.detail])));
});
(0, node_test_1.test)('missing screenshot → visual anchor dangling → FAIL', () => {
    const root = fs_1.default.mkdtempSync(path_1.default.join(os_1.default.tmpdir(), 'vevid-'));
    const analysis = path_1.default.join(root, 'analysis');
    fs_1.default.mkdirSync(analysis, { recursive: true });
    buildAnalysis(analysis, { dropScreenshot: true });
    const r = (0, verify_evidence_1.verifyEvidence)(root);
    node_assert_1.default.equal(r.result.pass, false);
});
(0, node_test_1.test)('dangling pack ref (seq not in bundle) → FAIL', () => {
    const root = fs_1.default.mkdtempSync(path_1.default.join(os_1.default.tmpdir(), 'vevid-'));
    const analysis = path_1.default.join(root, 'analysis');
    fs_1.default.mkdirSync(analysis, { recursive: true });
    buildAnalysis(analysis, { danglingRef: true });
    const r = (0, verify_evidence_1.verifyEvidence)(root);
    node_assert_1.default.equal(r.result.pass, false);
});
