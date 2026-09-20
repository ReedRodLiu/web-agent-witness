"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * verify-sensitive.test.ts — 双轨零明文扫描（DEMO_* 合成 fixture，不引入真实凭证）
 *
 * 反向用例（spec §8「每条断言具真实可 FAIL 路径 + 反向用例」）：
 *  - 干净 B 类 + 干净 raw → pass=true（两条命中均为 0）
 *  - B 类含 DEMO 原值 → bClass.hits>0 → pass=false（已脱敏形态不计）
 *  - raw 含 DEMO Bearer 原值 → raw.hits>0 → pass=false
 *  - 空目录（无文本文件）→ 防真空守卫 filesScanned=0 → pass=false
 */
const node_test_1 = require("node:test");
const node_assert_1 = __importDefault(require("node:assert"));
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const verify_sensitive_1 = require("../src/verify/verify-sensitive");
function tmpRun() {
    const root = fs_1.default.mkdtempSync(path_1.default.join(os_1.default.tmpdir(), 'vsens-'));
    const analysis = path_1.default.join(root, 'analysis');
    const raw = path_1.default.join(root, 'raw');
    fs_1.default.mkdirSync(analysis, { recursive: true });
    fs_1.default.mkdirSync(raw, { recursive: true });
    return { root, analysis, raw };
}
const DEMO_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJERU1PX3VzZXJfMTIzIn0.ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890abc';
const DEMO_BEARER = 'Bearer DEMO_AT_8f7e6d5c4b3a2918';
(0, node_test_1.test)('clean analysis + clean raw → pass (hits=0)', () => {
    const { analysis, raw } = tmpRun();
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'pages.json'), JSON.stringify({ v: 1, note: 'clean' }), 'utf8');
    fs_1.default.mkdirSync(path_1.default.join(analysis, 'redaction'), { recursive: true });
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'redaction', 'rules.json'), JSON.stringify({ patterns: ['AKIA[0-9A-Z]{16}'] }), 'utf8'); // 排除项本身不扫
    fs_1.default.writeFileSync(path_1.default.join(raw, 'timeline.ndjson'), '{"kind":"meta.session","seq":1}\n{"kind":"meta.seal","seq":2}\n', 'utf8');
    const r = (0, verify_sensitive_1.verifySensitive)(analysis, raw);
    node_assert_1.default.equal(r.pass, true);
    node_assert_1.default.equal(r.bClass.hits, 0);
    node_assert_1.default.equal(r.raw.hits, 0);
    node_assert_1.default.ok(r.bClass.filesScanned > 0);
    node_assert_1.default.ok(r.raw.filesScanned > 0);
});
(0, node_test_1.test)('B class with DEMO original secret → bClass hits>0 (redacted form not counted)', () => {
    const { analysis, raw } = tmpRun();
    // 已脱敏形态：不应命中
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'pages.json'), JSON.stringify({ token: 'sha256:abcd1234', pw: '<password>' }), 'utf8');
    // 原始 DEMO JWT：应命中
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'flows.json'), JSON.stringify({ demo: DEMO_JWT }), 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(raw, 'timeline.ndjson'), '{"kind":"meta.session","seq":1}\n', 'utf8');
    const r = (0, verify_sensitive_1.verifySensitive)(analysis, raw);
    node_assert_1.default.equal(r.bClass.hits > 0, true, 'B 类原始 DEMO JWT 应被命中');
    node_assert_1.default.equal(r.pass, false);
});
(0, node_test_1.test)('raw with DEMO bearer original → raw hits>0', () => {
    const { analysis, raw } = tmpRun();
    fs_1.default.writeFileSync(path_1.default.join(analysis, 'pages.json'), JSON.stringify({ v: 1 }), 'utf8');
    fs_1.default.writeFileSync(path_1.default.join(raw, 'timeline.ndjson'), '{"kind":"net.body","seq":1,"auth":"' + DEMO_BEARER + '"}\n', 'utf8');
    const r = (0, verify_sensitive_1.verifySensitive)(analysis, raw);
    node_assert_1.default.equal(r.raw.hits > 0, true, 'raw 原始 DEMO Bearer 应被命中');
    node_assert_1.default.equal(r.pass, false);
});
(0, node_test_1.test)('anti-vacuum: empty dirs → filesScanned=0 → pass=false', () => {
    const { analysis, raw } = tmpRun();
    const r = (0, verify_sensitive_1.verifySensitive)(analysis, raw);
    node_assert_1.default.equal(r.pass, false);
    node_assert_1.default.equal(r.bClass.filesScanned, 0);
    node_assert_1.default.equal(r.raw.filesScanned, 0);
});
