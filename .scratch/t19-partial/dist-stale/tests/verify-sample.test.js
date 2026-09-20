"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * verify-sample.test.ts — 抽样清单导出（事实与计数，不判断）
 *
 * 反向用例：
 *  - 含截图/struct/链路/覆盖条目的 analysis → 各 list.available 与导出数如实；videoFact 事实可算
 *  - 空 analysis（无截图/无 correlation/无 coverage）→ 各 list.available=0，不抛错（不假装抽到了）
 */
const node_test_1 = require("node:test");
const node_assert_1 = __importDefault(require("node:assert"));
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const verify_sample_1 = require("../src/verify/verify-sample");
function buildAnalysis(dir, opts) {
    const ev = path_1.default.join(dir, 'evidence');
    fs_1.default.mkdirSync(path_1.default.join(ev, 'screenshots'), { recursive: true });
    fs_1.default.mkdirSync(path_1.default.join(ev, 'structs'), { recursive: true });
    if (opts?.populated) {
        for (const f of ['s1.png', 's2.png', 's3.png', 's4.png'])
            fs_1.default.writeFileSync(path_1.default.join(ev, 'screenshots', f), Buffer.from([1]));
        fs_1.default.writeFileSync(path_1.default.join(ev, 'page-states.ndjson'), [1, 2, 3].map((s) => JSON.stringify({ seq: s, shot: { ref: 'evidence/screenshots/s' + s + '.png' }, struct: { ref: 'evidence/structs/t' + s + '.json' } })).join('\n') + '\n', 'utf8');
        for (const s of [1, 2, 3])
            fs_1.default.writeFileSync(path_1.default.join(ev, 'structs', 't' + s + '.json'), JSON.stringify({ v: s }));
        fs_1.default.writeFileSync(path_1.default.join(dir, 'correlation.json'), JSON.stringify({ chains: [{ basis: 'url-evidence', evidence: [1, 2] }, { basis: 'window', evidence: [3] }, { basis: 'time-adjacency-only', evidence: [4] }] }), 'utf8');
        fs_1.default.writeFileSync(path_1.default.join(dir, 'coverage.json'), JSON.stringify({ discovery: [{ status: 'interacted', name: 'a' }, { status: 'discovered-only', name: 'b', path: '/x' }, { status: 'discovered-only', name: 'c', path: '/y' }, { status: 'discovered-only', name: 'd', path: '/z' }] }), 'utf8');
    }
}
(0, node_test_1.test)('populated analysis → lists have correct available counts, no throw', () => {
    const root = fs_1.default.mkdtempSync(path_1.default.join(os_1.default.tmpdir(), 'vsamp-'));
    const analysis = path_1.default.join(root, 'analysis');
    fs_1.default.mkdirSync(analysis, { recursive: true });
    buildAnalysis(analysis, { populated: true });
    const m = (0, verify_sample_1.verifySample)(root);
    const t1 = m.lists.find((l) => l.item.startsWith('T1'));
    const t2 = m.lists.find((l) => l.item.startsWith('T2'));
    const t3 = m.lists.find((l) => l.item.startsWith('T3'));
    const t5 = m.lists.find((l) => l.item.startsWith('T5'));
    node_assert_1.default.equal(t1.available, 4);
    node_assert_1.default.equal(t2.available, 3);
    node_assert_1.default.equal(t3.available, 3);
    node_assert_1.default.equal(t5.available, 3);
    node_assert_1.default.ok(t1.entries.length >= 1);
    node_assert_1.default.ok(t3.entries.length >= 3);
    node_assert_1.default.ok(t5.entries.length >= 3);
});
(0, node_test_1.test)('empty analysis → available=0, no throw (no fake sampling)', () => {
    const root = fs_1.default.mkdtempSync(path_1.default.join(os_1.default.tmpdir(), 'vsamp-'));
    const analysis = path_1.default.join(root, 'analysis');
    fs_1.default.mkdirSync(analysis, { recursive: true });
    buildAnalysis(analysis);
    const m = (0, verify_sample_1.verifySample)(root);
    for (const l of m.lists)
        node_assert_1.default.equal(l.available, 0, l.item + ' 应为 0');
});
