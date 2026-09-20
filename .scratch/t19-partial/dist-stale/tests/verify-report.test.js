"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * verify-report.test.ts — 报告汇总 + bundle 占位 → 真实过渡（诚实，不伪造结论）
 *
 * 反向用例：
 *  - 含 bundle/verify-report.json 占位 → 过渡为 status=produced，指向权威 .md
 *  - 无 bundle（export 未跑）→ 占位不存在；报告仍写明二者关系，不伪造 bundle
 *  - 机器 FAIL 计数如实；报告不含总 PASS 结论（脚本不代答人工判断）
 */
const node_test_1 = require("node:test");
const node_assert_1 = __importDefault(require("node:assert"));
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const verify_report_1 = require("../src/verify/verify-report");
const verify_sample_1 = require("../src/verify/verify-sample");
function buildRun(opts) {
    const root = fs_1.default.mkdtempSync(path_1.default.join(os_1.default.tmpdir(), 'vrpt-')); // 充当 runDir
    fs_1.default.writeFileSync(path_1.default.join(root, 'manifest.json'), JSON.stringify({ runId: 'run-x', startedAt: 't', targetUrl: 'http://x', tool: 'ac', capture: { status: 'ok' }, params: { a: 1 }, degrade: [] }), 'utf8');
    const analysis = path_1.default.join(root, 'analysis');
    fs_1.default.mkdirSync(path_1.default.join(analysis, 'evidence', 'screenshots'), { recursive: true });
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'evidence', 'screenshots', 's1.png'), Buffer.from([1]));
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'index.json'), JSON.stringify({ selfContained: true, entries: { evidence: 'evidence/index.json' }, evidence: { index: 'evidence/index.json' } }), 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'evidence', 'index.json'), JSON.stringify({ selfContained: true, seqIndex: { 'actions.ndjson': { kinds: ['action.click'], rows: 1, seqRange: [1, 1] } } }), 'utf8');
    fs_1.default.mkdirSync(path_1.default.join(analysis, 'redaction'), { recursive: true });
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'evidence', 'actions.ndjson'), JSON.stringify({ seq: 1, kind: 'action.click' }) + '\n', 'utf8');
    // 结构树/链路/覆盖最小有效，使 sample 不空
    const ev = path_1.default.join(analysis, 'evidence');
    fs_1.default.mkdirSync(path_1.default.join(ev, 'structs'), { recursive: true });
    fs_1.default.writeFileSync(path_1.default.join(ev, 'page-states.ndjson'), JSON.stringify({ seq: 1, shot: { ref: 'evidence/screenshots/s1.png' }, struct: { ref: 'evidence/structs/t1.json' } }) + '\n', 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(ev, 'structs', 't1.json'), JSON.stringify({ v: 1 }));
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'redaction', 'review-checklist.md'), '# review\nevidence/screenshots/s1.png\n', 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'snapshots.json'), JSON.stringify({ groups: [{ evidencePack: 'evidence/actions.ndjson#1', evidence: [1] }] }), 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'correlation.json'), JSON.stringify({ chains: [{ basis: 'url-evidence', evidence: [1] }] }), 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'coverage.json'), JSON.stringify({ discovery: [{ status: 'discovered-only', name: 'b', path: '/x' }] }), 'utf8');
    // raw 干净（无明文）
    fs_1.default.mkdirSync(path_1.default.join(root, 'raw'), { recursive: true });
    fs_1.default.writeFileSync(path_1.default.join(root, 'raw', 'timeline.ndjson'), '{"kind":"meta.session","seq":1}\n{"kind":"meta.seal","seq":2}\n', 'utf8');
    if (opts?.withRawSecret) {
        fs_1.default.writeFileSync(path_1.default.join(root, 'raw', 'leak.ndjson'), '{"kind":"net.body","seq":3,"auth":"Bearer DEMO_LEAK_1234567890abcdef"}\n', 'utf8');
    }
    if (opts?.withBundleStub) {
        fs_1.default.mkdirSync(path_1.default.join(root, 'bundle'), { recursive: true });
        fs_1.default.writeFileSync(path_1.default.join(root, 'bundle', 'verify-report.json'), JSON.stringify({ producedBy: 'ticket-18-export-bundle', status: 'not-produced', reservedFor: 'ticket-19-verify-v1', note: 'placeholder' }), 'utf8');
    }
    return root;
}
(0, node_test_1.test)('with bundle stub → transition to produced, points to .md', () => {
    const runDir = buildRun({ withBundleStub: true });
    const facts = (0, verify_report_1.buildVerificationReport)(runDir);
    const out = (0, verify_report_1.writeVerificationReport)(runDir, facts);
    node_assert_1.default.ok(fs_1.default.existsSync(out), 'verification-report.md 应存在');
    const md = fs_1.default.readFileSync(out, 'utf8');
    node_assert_1.default.ok(md.includes('机器 FAIL 计数'), '应含机器 FAIL 计数');
    node_assert_1.default.ok(!/V1 是否可用\*\*[:：]?\s*(PASS|FAIL)/.test(md), '报告不得伪造总结论');
    const stub = JSON.parse(fs_1.default.readFileSync(path_1.default.join(runDir, 'bundle', 'verify-report.json'), 'utf8'));
    node_assert_1.default.equal(stub.producedBy, 'ticket-19-verify-v1');
    node_assert_1.default.equal(stub.status, 'produced');
    node_assert_1.default.equal(stub.source, '<runId>/verification-report.md');
});
(0, node_test_1.test)('no bundle → report documents relationship, no fake bundle', () => {
    const runDir = buildRun();
    const facts = (0, verify_report_1.buildVerificationReport)(runDir);
    const out = (0, verify_report_1.writeVerificationReport)(runDir, facts);
    const md = fs_1.default.readFileSync(out, 'utf8');
    node_assert_1.default.ok(md.includes('bundle/verify-report.json'), '应说明两文件关系');
    node_assert_1.default.ok(!fs_1.default.existsSync(path_1.default.join(runDir, 'bundle')), '不应伪造 bundle 目录');
});
(0, node_test_1.test)('raw secret → machineFailCount>0 reflected in report', () => {
    const runDir = buildRun({ withRawSecret: true });
    (0, verify_sample_1.verifySample)(runDir); // 顺带确认 sample 不抛
    const facts = (0, verify_report_1.buildVerificationReport)(runDir);
    node_assert_1.default.ok(facts.machineFailCount > 0, 'raw 含明文应使机器 FAIL 计数 > 0');
});
