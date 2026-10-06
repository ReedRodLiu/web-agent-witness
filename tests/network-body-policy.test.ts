/**
 * network-body-policy.test.ts — 网络 body 配额策略 / 降级码表 / 写盘前接缝的**边界单测**（票 04）
 *
 * 断言对象是「可观察行为」而非内部细节：
 *  - `decideBodyPolicy` 是采集真实路径**共用的同一实现**（network.ts 导出），边界值逐一钉死；
 *  - `resolveNetLimits` 证明「冻结默认值不变 + 只接受合法注入」——注入不会把冻结值改坏；
 *  - `DegradeRegistry` 证明「码表外的降级码会被拒绝」（防止实现私自发明码绕过验收）；
 *  - `TimelineWriter.setBlobSanitizer` 证明「大负载写盘前接缝真的在写盘前生效」（ADR-0002 第 3 个拦截点），
 *    且 ref 的 sha256 反映**改写后**的字节（票 11 才能据此统一阻断）。
 *
 * 每条正向断言都配真实可 FAIL 的反向路径。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  decideBodyPolicy,
  DEFAULT_NET_LIMITS,
  BODY_MAX_BYTES_DEFAULT,
  BODY_RELIABLE_BYTES_DEFAULT,
  BODY_SESSION_QUOTA_BYTES_DEFAULT,
  NET_CHANNEL_WHITELIST,
  NET_BODY_WHITELIST,
} from '../src/capture/network';
import { DegradeRegistry, DEGRADE_CODES } from '../src/capture/degrade';
import { resolveNetLimits } from '../src/capture/capture-child';
import { TimelineWriter } from '../src/timeline/writer';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


test('冻结默认值：10MB / 5MB 可靠 / 200MB 软配额 / 白名单四型 + body 三型', () => {
  assert.equal(DEFAULT_NET_LIMITS.maxBodyBytes, 10 * 1024 * 1024, '逐请求上限冻结为 10MB');
  assert.equal(DEFAULT_NET_LIMITS.reliableBodyBytes, 5 * 1024 * 1024, '可靠读取上界冻结为 5MB');
  assert.equal(DEFAULT_NET_LIMITS.sessionBodyQuotaBytes, 200 * 1024 * 1024, '会话软配额冻结为 200MB');
  assert.equal(BODY_MAX_BYTES_DEFAULT, 10 * 1024 * 1024);
  assert.equal(BODY_RELIABLE_BYTES_DEFAULT, 5 * 1024 * 1024);
  assert.equal(BODY_SESSION_QUOTA_BYTES_DEFAULT, 200 * 1024 * 1024);
  assert.deepEqual([...NET_CHANNEL_WHITELIST], ['xhr', 'fetch', 'document', 'eventsource']);
  assert.deepEqual([...NET_BODY_WHITELIST], ['xhr', 'fetch', 'eventsource'], 'F5 字面：body 白名单不含 document');
});

test('body 策略边界：≤可靠上界采集；超可靠上界 → body.evicted；超逐请求上限 → body.cap-10mb', () => {
  const L = DEFAULT_NET_LIMITS;
  assert.equal(decideBodyPolicy(0, L).action, 'capture', '零体积→采集（空值另有「不落行」防线）');
  assert.equal(decideBodyPolicy(5 * 1024 * 1024, L).action, 'capture', '恰好 5MB 属可靠区（≤5MB 可靠）');
  assert.equal(decideBodyPolicy(5 * 1024 * 1024 + 1, L).action, 'evicted', '超 1 字节即出可靠区');
  assert.equal(decideBodyPolicy(10 * 1024 * 1024, L).action, 'evicted', '恰好 10MB 仍在逐请求上限内 → 可靠读取越界');
  assert.equal(decideBodyPolicy(10 * 1024 * 1024 + 1, L).action, 'cap-10mb', '超逐请求上限 → 10MB 码');
  assert.equal(decideBodyPolicy(null, L).action, 'capture', '体积未知（无 Content-Length）→ 尝试读取');
  // 降级码与「动作」一一对应（越界必有码，不静默）
  assert.match(decideBodyPolicy(5 * 1024 * 1024 + 1, L).reason, /可靠读取上界/);
  assert.match(decideBodyPolicy(10 * 1024 * 1024 + 1, L).reason, /逐请求上限/);
});

test('反向 fixture：把注入阈值设小必须改变判定（证明边界断言非恒真）', () => {
  const tiny = { maxBodyBytes: 2048, reliableBodyBytes: 512, sessionBodyQuotaBytes: 50, bodyReadTimeoutMs: 30000, sessionMetaQuotaBytes: 50 * 1024 * 1024 };
  assert.equal(decideBodyPolicy(1024, tiny).action, 'evicted', '1024 > 注入的可靠上界 512');
  assert.equal(decideBodyPolicy(3072, tiny).action, 'cap-10mb', '3072 > 注入的逐请求上限 2048');
  assert.equal(decideBodyPolicy(200, tiny).action, 'capture', '200 ≤ 512 → 采集');
  // 同一体积在冻结默认值下是「采集」——若判定与阈值无关（恒真）此处会 FAIL
  assert.equal(decideBodyPolicy(1024, DEFAULT_NET_LIMITS).action, 'capture');
});

test('resolveNetLimits：默认即冻结值；合法注入生效；非法注入不破坏默认值', () => {
  assert.deepEqual(resolveNetLimits({}), DEFAULT_NET_LIMITS, '未注入时 = 冻结默认值');
  const got = resolveNetLimits({ AC_NET_LIMITS_JSON: '{"maxBodyBytes":1234}' });
  assert.equal(got.maxBodyBytes, 1234, '合法注入生效');
  assert.equal(got.reliableBodyBytes, DEFAULT_NET_LIMITS.reliableBodyBytes, '未指定的字段保持冻结默认值');
  for (const bad of ['not-json', '{"maxBodyBytes":-1}', '{"maxBodyBytes":"big"}', '{"maxBodyBytes":0}']) {
    const r = resolveNetLimits({ AC_NET_LIMITS_JSON: bad });
    assert.equal(r.maxBodyBytes, DEFAULT_NET_LIMITS.maxBodyBytes, '非法注入必须回落冻结默认值：' + bad);
  }
});

test('降级码表：14 码冻结；码表外的码被拒绝（反向 fixture）', () => {
  assert.equal(DEGRADE_CODES.length, 14, '18 定案冻结 14 码');
  const reg = new DegradeRegistry();
  assert.equal(reg.add('body.cap-10mb', 'r', { atSeq: 1 }), true);
  assert.equal(reg.add('body.cap-10mb', 'r2'), false, '同码默认只登记一次（防刷屏）');
  assert.equal(reg.count, 1);
  assert.throws(() => reg.add('body.invented-code', 'x'), /非法降级码/, '码表外必须抛错（不得私自发明）');
  const e = reg.list()[0];
  assert.deepEqual(Object.keys(e).sort(), ['action', 'atSeq', 'code', 'reason'], '每条含 {code, atSeq?, reason, action}');
});

test('大负载写盘前接缝（ADR-0002 第 3 个拦截点）：blob 内容先改写再哈希落盘', () => {
  const runDir = createTempDir('ac-blobseam-');
  const rawDir = path.join(runDir, 'raw');
  const w = new TimelineWriter(rawDir);
  const ref1 = w.writeBlob('SECRET-ORIGINAL-VALUE', { prefix: 'body', ext: 'txt' });
  const onDisk1 = fs.readFileSync(path.join(rawDir, ref1.file), 'utf8');
  assert.equal(onDisk1, 'SECRET-ORIGINAL-VALUE', '未注册接缝时原样落盘');

  let sawMeta: { prefix: string; ext: string; mime?: string } | null = null;
  w.setBlobSanitizer((buf, meta) => {
    sawMeta = meta;
    return Buffer.from(buf.toString('utf8').replace('SECRET-ORIGINAL-VALUE', 'sha256:abc12345'), 'utf8');
  });
  const ref2 = w.writeBlob('SECRET-ORIGINAL-VALUE', { prefix: 'body', ext: 'txt' });
  const onDisk2 = fs.readFileSync(path.join(rawDir, ref2.file), 'utf8');
  assert.equal(onDisk2, 'sha256:abc12345', '接缝在写盘前生效：磁盘上不再有原值');
  assert.notEqual(ref2.sha256, ref1.sha256, 'ref.sha256 反映改写后的字节（消费方可据此核验）');
  // 票 11 additive：meta 增可选 mime（供统一引擎判定「已知高危 MIME 超 128KB 仍扫」）；prefix/ext 语义不变。
  const saw = sawMeta as { prefix: string; ext: string; mime?: string } | null; // 闭包内赋值：显式还原类型
  assert.ok(saw, '接缝被调用且拿到元数据');
  assert.equal(saw!.prefix, 'body');
  assert.equal(saw!.ext, 'txt');
  assert.equal(saw!.mime, undefined, '未传 mime 时该字段缺省（可选项）');
  fs.rmSync(runDir, { recursive: true, force: true });
});
