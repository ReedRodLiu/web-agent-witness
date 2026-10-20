/**
 * verify-sensitive 契约测试（票 19 票面 bullet ③ 双轨零明文）
 *
 * 双轨语义：
 *   ① B 类全量文本介质过规则快照，原始敏感值命中 = 0；
 *   ② raw/ 全量文本介质扫同一批高置信值形态，命中 = 0。
 *
 * 纪律（spec §10 / ADR-0005）：
 *  - fixture 仅以假值 `DEMO_*` 注入，**严禁真实凭证**；
 *  - 复用 capture-time 统一规则引擎的值形态（src/capture/suppress.ts 五个 RE），不另造 heuristic；
 *  - 防真空守卫：两轨都须确实扫到文件，否则「目录整体缺失/空」也 PASS 属 N/A 逃逸。
 *
 * 每个 FAIL 路径都配反向 PASS 用例（负向证明），禁止恒真项。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { verifySensitive } from '../src/verify/verify-sensitive';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpRoot(): string {
  return createTempDir('ac-sensitive-');
}

interface FixtureOpts {
  analysisContent?: Record<string, string>; // rel path -> content（合并进默认；传 {} 表示清空默认）
  rawContent?: Record<string, string>;
  emptyAnalysis?: boolean; // 目录存在但不写任何文本文件（防真空用例用）
}

/**
 * 默认干净夹具：analysis/ 只含已脱敏形态（sha256:前8 / <password> / 掩码）+ 规则快照
 * （含 Bearer/AKIA/PRIVATE KEY 等模式文本，但须被排除、不计入命中）；raw/ 只含中性时间线。
 */
function buildFixture(opts: FixtureOpts = {}): { analysisDir: string; rawDir: string } {
  const root = path.join(tmpRoot(), 'run');
  fs.mkdirSync(root, { recursive: true });
  const analysisDir = path.join(root, 'analysis');
  const rawDir = path.join(root, 'raw');
  fs.mkdirSync(analysisDir, { recursive: true });
  fs.mkdirSync(rawDir, { recursive: true });

  const defaultAnalysis: Record<string, string> = {
    'index.json': JSON.stringify({
      overview: { events: 1 },
      note: 'token=sha256:abcdef12, pwd=<password>, phone=138****0000, ip=192.168.*.*',
    }),
    // 规则快照：内含模式定义文本，必须被排除，不得误报为原始秘密值
    'redaction/rules.json': JSON.stringify({
      patterns: ['Bearer', 'AKIA', 'PRIVATE KEY', 'jwt', 'password'],
      note: '规则定义文件，非数据介质',
    }),
  };
  const defaultRaw: Record<string, string> = {
    'timeline.ndjson':
      '{"v":1,"seq":1,"kind":"meta.session","runId":"r","targetUrl":"x","startedAt":1,"tool":{}}\n' +
      '{"v":1,"seq":2,"kind":"net.body","ref":{"file":"raw/blobs/body/b.json"}}\n' +
      '{"v":1,"seq":3,"kind":"meta.seal","reason":"x","count":3}\n',
  };

  const a = opts.emptyAnalysis ? {} : { ...defaultAnalysis, ...(opts.analysisContent ?? {}) };
  const r = { ...defaultRaw, ...(opts.rawContent ?? {}) };
  for (const [rel, content] of Object.entries(a)) {
    const p = path.join(analysisDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content, 'utf8');
  }
  for (const [rel, content] of Object.entries(r)) {
    const p = path.join(rawDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content, 'utf8');
  }
  return { analysisDir, rawDir };
}

test('双轨干净夹具：B 类与 raw 原始值命中均为 0 → pass=true（含规则快照排除）', () => {
  const { analysisDir, rawDir } = buildFixture({});
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.pass, true, '全脱敏夹具必须 PASS');
  assert.equal(res.bClass.hits, 0, 'B 类命中应为 0；规则快照内的模式文本不得误报');
  assert.equal(res.raw.hits, 0, 'raw 命中应为 0');
  assert.ok(res.bClass.filesScanned > 0, 'B 类必须确实扫到文件（防真空）');
  assert.ok(res.raw.filesScanned > 0, 'raw 必须确实扫到文件（防真空）');
});

// ============================================================ ① B 类 FAIL 路径（各形态）
test('B 类注入 JWT 原值（DEMO_*）→ 命中 > 0，pass=false', () => {
  const { analysisDir, rawDir } = buildFixture({
    analysisContent: { 'index.json': JSON.stringify({ token: 'DEMOeyJhbGciOi.DEMOeyJleHAiMTA.DEMOc2lnbmF0dXJl' }) },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.ok(res.bClass.hits > 0, 'B 类 JWT 原值必须被命中');
  assert.equal(res.pass, false, 'B 类泄漏 → 整体 FAIL');
  assert.ok(res.bClass.details.some((d) => d.shape === 'jwt'), '明细应含 jwt 形态');
});

test('B 类注入 Bearer 原值（DEMO_*）→ 命中 > 0，pass=false', () => {
  const { analysisDir, rawDir } = buildFixture({
    analysisContent: { 'index.json': 'auth header: Bearer DEMOtoken12345678' },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.ok(res.bClass.hits > 0, 'B 类 Bearer 原值必须被命中');
  assert.equal(res.pass, false);
  assert.ok(res.bClass.details.some((d) => d.shape === 'bearer'), '明细应含 bearer 形态');
});

test('B 类注入 AKIA 原值（DEMO_*）→ 命中 > 0，pass=false', () => {
  const { analysisDir, rawDir } = buildFixture({
    analysisContent: { 'index.json': 'key=AKIADEMOEXAMPLEKEY12 leaked' },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.ok(res.bClass.hits > 0, 'B 类 AKIA 原值必须被命中');
  assert.equal(res.pass, false);
  assert.ok(res.bClass.details.some((d) => d.shape === 'aws-access-key'), '明细应含 aws-access-key 形态');
});

test('B 类注入私钥块原值（DEMO_*）→ 命中 > 0，pass=false', () => {
  const { analysisDir, rawDir } = buildFixture({
    analysisContent: {
      'index.json':
        '-----BEGIN RSA PRIVATE KEY-----\nDEMOprivatekeycontentPEMblock\n-----END RSA PRIVATE KEY-----',
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.ok(res.bClass.hits > 0, 'B 类私钥块必须被命中');
  assert.equal(res.pass, false);
  assert.ok(res.bClass.details.some((d) => d.shape === 'private-key-block'), '明细应含 private-key-block 形态');
});

test('B 类注入 key=value 原值（DEMO_* secret token）→ 命中 > 0，pass=false', () => {
  const { analysisDir, rawDir } = buildFixture({
    analysisContent: { 'index.json': 'token=DEMOsecretvalue123' },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.ok(res.bClass.hits > 0, '具名秘密键=值的原值必须被命中');
  assert.equal(res.pass, false);
  assert.ok(res.bClass.details.some((d) => d.shape.startsWith('secret-key-value(token)')), '明细应含 secret-key-value(token)');
});

// ============================================================ ② raw 轨 FAIL 路径
test('raw 注入 Bearer 原值（DEMO_*）→ raw 命中 > 0，pass=false', () => {
  const { analysisDir, rawDir } = buildFixture({
    rawContent: { 'timeline.ndjson': '{"v":1,"seq":1,"kind":"meta.session"}\n{"v":1,"seq":2,"kind":"net.request","headers":{"authorization":"Bearer DEMOtoken12345678"}}\n' },
  });
  const res = verifySensitive(analysisDir, rawDir);
  // B 类仍干净 → bOk=true，但 raw 轨命中 → 整体 FAIL
  assert.equal(res.bClass.hits, 0, 'B 类应保持干净');
  assert.ok(res.raw.hits > 0, 'raw 轨 Bearer 原值必须被命中');
  assert.equal(res.pass, false, 'raw 轨泄漏 → 整体 FAIL');
});

// ============================================================ 幂等护栏：已脱敏形态不误报
test('已脱敏形态 sha256:/<password>/138****0000/192.168.*.* 不计命中（反向证明）', () => {
  const { analysisDir, rawDir } = buildFixture({
    analysisContent: {
      'index.json':
        JSON.stringify({
          a: 'sha256:abcdef12',
          b: 'bearer:sha256:abcdef12',
          c: 'jwt:sha256:abcdef12',
          d: '<password>',
          e: '138****0000',
          f: '192.168.*.*',
        }),
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.bClass.hits, 0, '全部为已脱敏形态，不得误报为原始值');
  assert.equal(res.pass, true, '纯脱敏形态夹具 PASS');
});

test('URL query 中以 & 分隔的多个已指纹化秘密参数不误报（双轨反向证明）', () => {
  const safeUrl = 'https://fixture.local/dl?token=sha256%3Aabcdef12&signature=sha256%3Afedcba98';
  const { analysisDir, rawDir } = buildFixture({
    analysisContent: { 'index.json': safeUrl },
    rawContent: {
      'timeline.ndjson':
        '{"v":1,"seq":1,"kind":"meta.session"}\n' +
        '{"v":1,"seq":2,"kind":"net.request","url":"' + safeUrl + '"}\n',
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.bClass.hits, 0, 'B 类已指纹化 URL query 不得误报');
  assert.equal(res.raw.hits, 0, 'raw 已指纹化 URL query 不得误报');
  assert.equal(res.pass, true, '双轨已指纹化 query 均不得误报');
});

// ============================================================ ③ 票 #66：camelCase 复合键（门禁必须看得见）

test('票66 raw 轨：hwUserToken=原值 → 命中（门禁不再有 camelCase 盲区）', () => {
  const { analysisDir, rawDir } = buildFixture({
    rawContent: {
      'timeline.ndjson':
        '{"v":1,"seq":1,"kind":"meta.session"}\n' +
        '{"v":1,"seq":2,"kind":"net.request","url":"https://fixture.local/x?hwUserToken=DEMOhwUserTokenValue66"}\n',
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.ok(res.raw.hits > 0, 'camelCase 复合键原值必须被 raw 轨命中');
  assert.equal(res.pass, false, 'raw 轨泄漏 → 整体 FAIL');
  assert.ok(
    res.raw.details.some((d) => d.shape.startsWith('secret-key-value(hwusertoken)')),
    '明细应含 secret-key-value(hwUserToken)：' + JSON.stringify(res.raw.details),
  );
});

test('票66 raw 轨：已脱敏形态（<redacted> / sha256 指纹）与形似业务键不得误报', () => {
  const safeUrl = 'https://fixture.local/x?hwUserToken=<redacted>&accessToken=sha256%3Aabcdef12&page=2&pageKey=DEMO_PAGEKEY_66';
  const { analysisDir, rawDir } = buildFixture({
    analysisContent: { 'index.json': safeUrl },
    rawContent: {
      'timeline.ndjson':
        '{"v":1,"seq":1,"kind":"meta.session"}\n' +
        '{"v":1,"seq":2,"kind":"net.request","url":"' + safeUrl + '"}\n',
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.bClass.hits, 0, 'B 类已脱敏 URL 不得误报：' + JSON.stringify(res.bClass.details));
  assert.equal(res.raw.hits, 0, 'raw 已脱敏 URL 不得误报：' + JSON.stringify(res.raw.details));
  assert.equal(res.pass, true, '双轨已脱敏 URL 均不得误报');
});

// ============================================================ ④ 票 #67：空值不是秘密（误报修复）
// 票 #66 的「空值 token 仍按既有口径命中」口径**由本票反转**（见下方 raw 轨用例）。
// #66 的 camelCase 复合键**非空**值判定保持不变（上方「票66 raw 轨：hwUserToken=原值 → 命中」仍为绿灯）。

/** 空值形态清单（票 #67 覆盖口径；值一律为空 ⇒ 不可能是可重放的秘密）。 */
const T67_EMPTY_FORMS: readonly string[] = [
  'token=', // 行尾空值
  'token=&funname=securityHandler/logoutUser&returntype=json&otherParam=&token=', // URL query 空参数（票面样本）
  'token=""', // 空引号对（双引号）
  "token=''", // 空引号对（单引号）
  'token=%22%22', // 空引号对的 URL 编码形态
  'hwUserToken=&x=1', // camelCase 复合键（#66 通道）的空值
];

test('票67 raw 轨：空值 token（token= / token=&… / token="" / token=\'\' / token=%22%22）→ 不命中', () => {
  const { analysisDir, rawDir } = buildFixture({
    rawContent: {
      // 纯文本形态（不经 JSON 转义）：逐条空值形态
      'notes.txt': T67_EMPTY_FORMS.join('\n') + '\n',
      // 时间线 JSON 行形态：URL 恰好以 `token=` 结尾（其引号是 JSON 字符串的收尾引号）
      'timeline.ndjson':
        '{"v":1,"seq":1,"kind":"meta.session"}\n' +
        '{"v":1,"seq":2,"kind":"net.request","url":"https://fixture.local/x?token="}\n' +
        '{"v":1,"seq":3,"kind":"net.request","url":"https://fixture.local/x?token=&funname=securityHandler/logoutUser"}\n',
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.raw.hits, 0, '空值不得被当成原始秘密命中：' + JSON.stringify(res.raw.details));
  assert.equal(res.pass, true, '仅含空值 token 的 raw 轨应 PASS（误报消除）');
});

test('票67 B 类：空值 token 同样不命中（B 类轨不得误报）', () => {
  const { analysisDir, rawDir } = buildFixture({
    analysisContent: {
      'notes.md': T67_EMPTY_FORMS.join('\n') + '\n',
      'index.json': JSON.stringify({
        overview: { events: 1 },
        note: 'url=https://fixture.local/x?token=',
      }),
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.bClass.hits, 0, 'B 类空值不得被当成原始秘密命中：' + JSON.stringify(res.bClass.details));
  assert.equal(res.pass, true, '仅含空值 token 的 B 类应 PASS');
});

test('票67 反向证明：同夹具内**非空** token 仍命中（空值修正不得削弱非空判定）', () => {
  const { analysisDir, rawDir } = buildFixture({
    rawContent: {
      'notes.txt': T67_EMPTY_FORMS.join('\n') + '\n' + 'token=a\n' + 'token=x1\n' + 'token=DEMOSECRET67\n',
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.raw.hits, 3, '三条非空 token 必须各命中一次：' + JSON.stringify(res.raw.details));
  assert.ok(
    res.raw.details.every((d) => d.shape.startsWith('secret-key-value(token)')),
    '明细应全为 secret-key-value(token)：' + JSON.stringify(res.raw.details),
  );
  assert.equal(res.pass, false, '非空值泄漏 → 整体 FAIL');
});

test('票67 反向证明：camelCase 复合键（#66 通道）的非空值仍命中、空值不命中', () => {
  const { analysisDir, rawDir } = buildFixture({
    rawContent: {
      'notes.txt': 'hwUserToken=DEMOhwUserTokenValue67\nhwUserToken=&x=1\n',
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.raw.hits, 1, '仅非空的 camelCase 复合键命中：' + JSON.stringify(res.raw.details));
  assert.ok(
    res.raw.details.some((d) => d.shape.startsWith('secret-key-value(hwusertoken)')),
    '明细应含 secret-key-value(hwUserToken)：' + JSON.stringify(res.raw.details),
  );
});

test('票67 指纹 / 占位符仍不命中（幂等护栏不被空值修正放宽）', () => {
  const { analysisDir, rawDir } = buildFixture({
    rawContent: {
      'notes.txt':
        'token=sha256:abcdef12\n' +
        'token=sha256%3Aabcdef12\n' +
        'token=<password>\n' +
        'token=<redacted>\n' +
        'hwUserToken=<redacted>\n' +
        'token=DEMOSECRET67\n',
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.raw.hits, 1, '仅真实非空值命中（指纹/占位符不计）：' + JSON.stringify(res.raw.details));
  assert.ok(
    res.raw.details.every((d) => d.sample === 'token=DEMOSECRET67'),
    '命中样本应只有真实值：' + JSON.stringify(res.raw.details),
  );
});

test('票67 不得因空值修正而漏掉后续真秘密（空参数后的 key=value 仍逐个判定）', () => {
  const { analysisDir, rawDir } = buildFixture({
    rawContent: {
      'timeline.ndjson':
        '{"v":1,"seq":1,"kind":"meta.session"}\n' +
        '{"v":1,"seq":2,"kind":"net.request","url":"https://fixture.local/x?token=&password=DEMOREAL67"}\n' +
        '{"v":1,"seq":3,"kind":"net.request","url":"https://fixture.local/x?token=sha256:abcdef12&password=DEMOREAL67"}\n',
    },
  });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.raw.hits, 2, '两条 URL 里的 password 真秘密都要命中：' + JSON.stringify(res.raw.details));
  assert.ok(
    res.raw.details.every((d) => d.shape.startsWith('secret-key-value(password)')),
    '明细应全为 secret-key-value(password)：' + JSON.stringify(res.raw.details),
  );
});

// ============================================================ 防真空守卫：整体删除/空目录不得 PASS
test('防真空：analysis/ 为空目录（filesScanned=0）→ bOk=false，pass=false', () => {
  const { analysisDir, rawDir } = buildFixture({ emptyAnalysis: true });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.bClass.filesScanned, 0, '空目录应扫到 0 文件');
  assert.equal(res.bClass.hits, 0, '空目录命中也为 0');
  assert.equal(res.bClass.hits === 0 && res.bClass.filesScanned > 0, false, '仅命中=0 不足以 PASS，须 filesScanned>0');
  assert.equal(res.pass, false, '空目录（整体缺失数据）不得蒙混 PASS——N/A 逃逸防护');
});

test('防真空：raw/ 为空目录 → rawOk=false，pass=false', () => {
  const { analysisDir, rawDir } = buildFixture({});
  // 清空 raw 目录（保留目录）
  for (const f of fs.readdirSync(rawDir)) fs.rmSync(path.join(rawDir, f), { recursive: true, force: true });
  const res = verifySensitive(analysisDir, rawDir);
  assert.equal(res.raw.filesScanned, 0, 'raw 空目录应扫到 0 文件');
  assert.equal(res.pass, false, 'raw 空目录不得蒙混 PASS');
});
