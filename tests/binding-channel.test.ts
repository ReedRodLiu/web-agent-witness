/**
 * binding-channel.test.ts — B2 收口：CDP binding 主通道安装必须**失败不抛错**
 *
 * 之前 exposeBinding 直接 `await context.exposeBinding(...)`，一旦抛错会让采集子进程 exit 1，
 * 「binding 优先 + fetch 回退」在生产集成层根本无从生效（回退只在单测验证过）。
 *
 * 接缝 = `installBindingChannel`（已导出）。断言：
 *   ① 安装成功 → {ok:true}、onRecords 收到记录；
 *   ② exposeBinding 抛错 → {ok:false, error}、**不抛出**、绝不回调 onRecords（降级由调用方接管为 fetch 回退）。
 * 不启浏览器、不启靶场——纯单元，验证降级契约本身。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installBindingChannel, type BindingHost } from '../src/capture/capture-child';

test('B2 installBindingChannel：成功时 ok=true 且 onRecords 收到记录', async () => {
  let received: unknown[] = [];
  const host: BindingHost = {
    exposeBinding: async (_name: string, cb: (source: unknown, payload: unknown) => void) => {
      cb(null, JSON.stringify({ kind: 'action.click' }));
    },
  };
  const res = await installBindingChannel(host, (r) => {
    received = r;
  });
  assert.equal(res.ok, true, '安装成功应返回 ok=true');
  assert.equal((res as { error?: string }).error, undefined, '成功时不应带 error');
  assert.equal(received.length, 1, 'onRecords 应收到一条记录');
});

test('B2 installBindingChannel：exposeBinding 抛错时 ok=false、不抛出、不回调', async () => {
  let called = false;
  const host: BindingHost = {
    exposeBinding: async () => {
      throw new Error('binding-boom');
    },
  };
  let res: Awaited<ReturnType<typeof installBindingChannel>> = { ok: true };
  let threw = false;
  try {
    res = await installBindingChannel(host, () => {
      called = true;
    });
  } catch {
    threw = true;
  }
  assert.equal(threw, false, 'exposeBinding 抛错绝不应让调用方崩溃');
  assert.equal(res.ok, false, '失败应返回 ok=false');
  assert.match(res.error ?? '', /binding-boom/, '应如实带回错误信息');
  assert.equal(called, false, '失败时不该回调 onRecords（降级由调用方接管为 fetch 回退）');
});
