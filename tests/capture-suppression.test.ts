/**
 * capture-suppression.test.ts — 票 11「采集期高危秘密源头阻断」的**引擎单测 + 端到端证据**
 *
 * 两层证据（与既有套件同风格）：
 *  ① **纯函数/引擎聚焦证据**（`createSuppressEngine` + `suppressRow`）：三层 OR 判据逐层钉死
 *     （高危头名 / 高置信值形态 / URL·JSON·storage 键名）、落盘形态（sha256:前8 + 形态标签 /
 *     `<password>` 占位符）、同值同指纹、幂等、body 128KB cap 与高危 MIME 仍扫、用户覆盖注入口；
 *  ② **集成证据**（真实 capture-child + 真实 headful Chromium + /secret-lab 全通道取样面）：
 *     raw 全量字节扫高危秘密原值命中 = 0（timeline + blobs/ 全部文件，票面 checkbox）；反证
 *     不过度拦截（32 位订单号 / UUID / 时间戳 / 人名 / 金额 / 业务备注 / 裸随机串**仍在**）；
 *     同值同指纹跨介质可复核；请求侧 Cookie 补捕获（context.cookies）；规则快照摘要落 manifest。
 *  ③ **反向 fixture**：把秘密原值注入伪造档案后同一扫描必须命中（判据非恒真，不豁免）。
 *
 * 误伤率样本（票面 checkbox 12）：32 位订单号 / UUID / 时间戳 / 长数字 ID 在 URL query、JSON body、
 * console 文本三个介质逐字保留（零误拦）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  BODY_SCAN_CAP_BYTES,
  createSuppressEngine,
  fingerprint8,
  isSecretKeyName,
  normalizeKeyName,
  suppressRow,
  suppressTextSecrets,
} from '../src/capture/suppress';
import type { TimelineRow } from '../src/timeline/writer';

// ==================================================================== 公共

const SHARED_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJERU1PLTExMSJ9.cFJvYmVfQ2FwdHVyZU1hc3RlclNpZ25hdHVyZUZvcjExMjM0NQ';
const SHARED_FP = fingerprint8(SHARED_JWT);
/** 误伤率样本（形似但非秘密）：13 定案 0/20 口径的代表性子集。 */
const BENIGN_SAMPLES = {
  orderNo32: '20260913000000012026091300000001',
  uuid: '5d0e4a7c-9f31-4c62-b8a4-2f7d1e6a9c33',
  ts: '1726100000000',
  longNumericId: '100200300400500600700800900',
  version: 'v1.2.3 built',
};

function rowOf(kind: string, extra: Record<string, unknown>): TimelineRow {
  return { kind, ts: 1, page: { url: '' }, ...extra } as unknown as TimelineRow;
}

// ==================================================================== ① 引擎聚焦证据：三层 OR 逐层

test('票11 三层①高危头名：authorization 落 bearer:/jwt: 形态标签，x-api-key/cookie 逐对保名指纹', () => {
  const eng = createSuppressEngine();
  // Bearer → bearer:sha256:前8（形态标签 + 同值同指纹）
  assert.equal(eng.suppressHeaderValue('authorization', 'Bearer ' + SHARED_JWT), 'bearer:sha256:' + SHARED_FP);
  // 裸 JWT 值 → jwt: 前缀
  assert.equal(eng.suppressHeaderValue('Authorization', SHARED_JWT), 'jwt:sha256:' + SHARED_FP);
  // x-api-key → sha256:前8
  const ak = 'DEMO_API_KEY_88ab77cc0011';
  assert.equal(eng.suppressHeaderValue('x-api-key', ak), 'sha256:' + fingerprint8(ak));
  // cookie 逐对改写、保名；set-cookie 属性段原样保留
  assert.equal(
    eng.suppressHeaderValue('cookie', 'sid=DEMO_SID_9f8e7d6c5b4a3f21; theme=dark'),
    'sid=sha256:' + fingerprint8('DEMO_SID_9f8e7d6c5b4a3f21') + '; theme=dark',
  );
  assert.equal(
    eng.suppressHeaderValue('set-cookie', 'demo_sid=DEMO_SID_9f8e7d6c5b4a3f21; Path=/; HttpOnly'),
    'demo_sid=sha256:' + fingerprint8('DEMO_SID_9f8e7d6c5b4a3f21') + '; Path=/; HttpOnly',
  );
  // 非高危头原样（观察不改）
  assert.equal(eng.suppressHeaderValue('content-type', 'application/json'), 'application/json');
  // 普通头名带子串不误命中（author → authorization 词面边界）
  assert.equal(eng.suppressHeaderValue('x-author-note', 'hello'), 'hello');
  // 幂等：已是指纹形态不再改写（防「指纹的指纹」）
  const once = eng.suppressHeaderValue('x-api-key', ak);
  assert.equal(eng.suppressHeaderValue('x-api-key', once), once);
  // 整表：返回克隆，不改调用方对象
  const headers: Record<string, string> = { authorization: 'Bearer ' + SHARED_JWT, 'content-type': 'text/plain' };
  const out = eng.suppressRequestHeaders(headers) as Record<string, string>;
  assert.equal(out['authorization'], 'bearer:sha256:' + SHARED_FP);
  assert.equal(headers['authorization'], 'Bearer ' + SHARED_JWT, '不得原位污染调用方对象');
  assert.ok(eng.summary().headerHits >= 4, '命中计数只出事实');
});

test('票11 三层②高置信值形态：JWT/Bearer/AKIA/私钥块/key=value（票 09 五式逐字吸收）+ 裸随机串刻意不拦', () => {
  const eng = createSuppressEngine();
  assert.ok(eng.suppressText('Authorization: Bearer ' + SHARED_JWT).includes('sha256:' + SHARED_FP));
  assert.equal(eng.suppressText('password=TOPSECRET_VALUE_12345'), 'password=<password>');
  const akia = 'key=AKIAIOSFODNN7EXAMPLE';
  assert.equal(eng.suppressText(akia), 'key=sha256:' + fingerprint8('AKIAIOSFODNN7EXAMPLE'));
  const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----';
  const pemOut = eng.suppressText(pem);
  assert.ok(pemOut.startsWith('sha256:') && !pemOut.includes('PRIVATE KEY'));
  assert.ok(eng.suppressText('token=' + SHARED_JWT).startsWith('token=sha256:' + SHARED_FP));
  // 幂等（票 09 既有断言保持）
  const once = eng.suppressText('password=TOPSECRET_VALUE_12345');
  assert.equal(eng.suppressText(once), once);
  // 「无键名裸随机串」= 13 定案口径下的非高置信形态 → 刻意不拦（H4 口径性收口；强拦必误伤形似值）
  const bare = 'DEMO_BARE_RANDOM_9f8e7d6c5b4a3f21';
  assert.equal(eng.suppressText(bare), bare);
  // 误伤率样本（checkbox 12）：形似值零误拦
  for (const v of Object.values(BENIGN_SAMPLES)) assert.equal(eng.suppressText('id=' + v), 'id=' + v, v);
  assert.equal(eng.suppressText(BENIGN_SAMPLES.version), BENIGN_SAMPLES.version, '版本号三段点分不是 JWT');
});

test('票11 三层③键名靶向：URL query（键名 + 值形态兜底）、storage/JSON 键（KR10 语义）、形似键放行', () => {
  const eng = createSuppressEngine();
  // URL：键名命中 → 指纹（票 10 冻结语义的统一化，同一 fingerprint8）
  const u = eng.suppressUrl('https://x.example/api/export?token=' + encodeURIComponent(SHARED_JWT) + '&a=1');
  assert.ok(u.includes('token=sha256%3A' + SHARED_FP), u);
  assert.ok(u.includes('a=1'), '未命中的 query 参数逐字保留');
  // URL：键名未命中但值为 JWT（值形态兜底）
  const u2 = eng.suppressUrl('https://x.example/api?payload=' + encodeURIComponent(SHARED_JWT));
  assert.ok(u2.includes('payload=sha256%3A' + SHARED_FP), u2);
  // URL：形似键放行（订单号 / 时间戳 / request_id / orderid 不在秘密键词表）
  const u3 = eng.suppressUrl(
    'https://x.example/api?orderid=' + BENIGN_SAMPLES.orderNo32 + '&ts=' + BENIGN_SAMPLES.ts +
      '&request_id=' + BENIGN_SAMPLES.uuid + '&utm_source=demo',
  );
  assert.equal(u3, 'https://x.example/api?orderid=' + BENIGN_SAMPLES.orderNo32 + '&ts=' + BENIGN_SAMPLES.ts +
    '&request_id=' + BENIGN_SAMPLES.uuid + '&utm_source=demo', '形似键与普通参数必须逐字保留：' + u3);
  // URL：幂等
  assert.equal(eng.suppressUrl(u), u);
  // storage 键（KR10：password → <password>；access_token → sha256:前8；非秘密键不命中）
  assert.deepEqual(eng.suppressStorageValue('password', 'pw'), { secret: true, valueForm: '<password>' });
  assert.deepEqual(eng.suppressStorageValue('access_token', SHARED_JWT), { secret: true, valueForm: 'sha256:' + SHARED_FP });
  assert.deepEqual(eng.suppressStorageValue('theme', 'dark'), { secret: false });
  // 同值同指纹跨介质：URL / 头 / JSON 键 / storage / 文本 form 全部同一 fp
  const fpUrl = /token=sha256%3A([0-9a-f]{8})/.exec(eng.suppressUrl('https://x/?token=' + SHARED_JWT))![1];
  const fpHdr = /sha256:([0-9a-f]{8})/.exec(eng.suppressHeaderValue('authorization', 'Bearer ' + SHARED_JWT))![1];
  const fpJson = eng.suppressStorageValue('access_token', SHARED_JWT).valueForm!.slice('sha256:'.length);
  assert.equal(fpUrl, SHARED_FP);
  assert.equal(fpHdr, SHARED_FP);
  assert.equal(fpJson, SHARED_FP);
});

test('票11 JSON 感知：键名靶向原位替换（保留文档形态）；未命中字节不变；非 JSON 走值形态', () => {
  const eng = createSuppressEngine();
  const pretty = JSON.stringify({ ok: true, access_token: SHARED_JWT, password: 'DEMO_PWD_1', remark: '业务备注', orderNo: BENIGN_SAMPLES.orderNo32 }, null, 1) + '\n';
  const out = eng.suppressJsonText(pretty);
  const lines = out.split('\n');
  assert.equal(lines.length, pretty.split('\n').length, '重排被禁止：行数必须不变（原位替换）');
  assert.ok(out.includes('"access_token": "sha256:' + SHARED_FP + '"'), out);
  assert.ok(out.includes('"password": "<password>"'), out);
  assert.ok(out.includes('"orderNo": "' + BENIGN_SAMPLES.orderNo32 + '"'), '业务字段逐字保留');
  assert.ok(out.includes('"remark": "业务备注"'), '业务备注逐字保留');
  // 未命中 JSON：字节级不变（下载文本白名单与「磁盘字节=size」不变量的前提）
  const clean = JSON.stringify({ ok: true, rows: [{ raw: 'DEMO0200001,DEMO_ITEM_1,华东' }] }, null, 1) + '\n';
  assert.equal(eng.suppressJsonText(clean), clean);
  // 非 JSON 文本：键值形态兜底
  assert.ok(eng.suppressJsonText('token=' + SHARED_JWT).startsWith('token=sha256:' + SHARED_FP));
});

test('票11 body 128KB cap：超限跳过全量扫描；已知高危 MIME 仍扫；二进制/视觉介质跳过', () => {
  const eng = createSuppressEngine();
  const secret = 'DEMO_TOKEN_BODYSCAN_7f7f';
  // ≤128KB 文本 → 扫描（JSON 键名靶向）
  const small = Buffer.from(JSON.stringify({ pad: 'x'.repeat(1024), access_token: secret }));
  const smallOut = eng.suppressBlob(small, { prefix: 'body', ext: 'txt', mime: 'application/json' });
  assert.ok(smallOut.toString('utf8').includes('sha256:' + fingerprint8(secret)));
  assert.ok(!smallOut.toString('utf8').includes(secret));
  // >128KB text/plain → 跳过全量扫描（13 定案）+ 计数
  const bigText = Buffer.from('D'.repeat(BODY_SCAN_CAP_BYTES + 1024));
  const bigOut = eng.suppressBlob(bigText, { prefix: 'body', ext: 'txt', mime: 'text/plain' });
  assert.ok(bigOut.equals(bigText), '超限非高危 MIME 原样落盘（不做无上限工作）');
  assert.ok(eng.summary().bodySkippedOversize >= 1, '跳过必须计数（只出事实）');
  // >128KB application/json → 已知高危 MIME 仍扫
  const bigJson = Buffer.from(JSON.stringify({ pad: 'P'.repeat(BODY_SCAN_CAP_BYTES), access_token: secret }));
  assert.ok(bigJson.length > BODY_SCAN_CAP_BYTES);
  const bigJsonOut = eng.suppressBlob(bigJson, { prefix: 'body', ext: 'txt', mime: 'application/json' });
  assert.ok(!bigJsonOut.toString('utf8').includes(secret), '高危 MIME 超限仍扫：原值不得落盘');
  assert.ok(bigJsonOut.toString('utf8').includes('sha256:' + fingerprint8(secret)));
  // 二进制（含 NUL）不扫
  const bin = Buffer.concat([Buffer.from('x'.repeat(64), 'utf8'), Buffer.from([0]), Buffer.from(secret, 'utf8')]);
  assert.ok(eng.suppressBlob(bin, { prefix: 'body', ext: 'bin', mime: 'application/octet-stream' }).equals(bin));
  // 视觉介质 / DOM 对比件不适用 capture-time（ADR-0002 决策③）
  const shot = Buffer.from('FAKE-PNG' + secret);
  assert.ok(eng.suppressBlob(shot, { prefix: 'shot', ext: 'png' }).equals(shot));
  assert.ok(eng.suppressBlob(shot, { prefix: 'dom', ext: 'html' }).equals(shot));
});

test('票11 行级接缝：net.request 头+请求侧 Cookie / net.response 头 / WS·SSE 载荷 / action 值 / 下载采样 / 路由 URL', () => {
  const eng = createSuppressEngine();
  // net.request：headers + requestCookies（原始对在内存流转，写盘前落指纹）
  const reqRow = rowOf('net.request', {
    url: 'https://x.example/api?token=' + encodeURIComponent(SHARED_JWT),
    headers: { authorization: 'Bearer ' + SHARED_JWT, 'content-type': 'application/json' },
    requestCookies: [{ name: 'demo_sid', value: 'DEMO_SID_9f8e7d6c5b4a3f21' }],
  });
  const reqOut = suppressRow(reqRow, eng);
  const reqHeaders = reqOut.headers as Record<string, string>;
  assert.equal(reqHeaders['authorization'], 'bearer:sha256:' + SHARED_FP);
  assert.ok(String(reqOut.url).includes('token=sha256%3A' + SHARED_FP));
  assert.deepEqual(reqOut.requestCookies, [{ name: 'demo_sid', value: 'sha256:' + fingerprint8('DEMO_SID_9f8e7d6c5b4a3f21') }]);
  // net.response：Set-Cookie 若在场照拦（Chromium 通常剥离；防御性等价）
  const respOut = suppressRow(rowOf('net.response', {
    headers: { 'set-cookie': 'sid=DEMO_SESS_77aa; Path=/' },
  }), eng);
  const respHeaders = respOut.headers as Record<string, string>;
  assert.equal(respHeaders['set-cookie'], 'sid=sha256:' + fingerprint8('DEMO_SESS_77aa') + '; Path=/');
  // WS 文本帧 / SSE 预览
  const wsOut = suppressRow(rowOf('net.ws.frame', { payload: { text: 'auth=' + SHARED_JWT } }), eng);
  assert.equal((wsOut.payload as { text: string }).text, 'auth=sha256:' + SHARED_FP);
  const sseOut = suppressRow(rowOf('net.sse.msg', { dataPreview: 'token=' + SHARED_JWT }), eng);
  assert.equal(sseOut.dataPreview, 'token=sha256:' + SHARED_FP);
  // action.input 值 + submit 字段（密码占位符幂等）
  const inRow = suppressRow(rowOf('action.input', { target: { tag: 'input', value: SHARED_JWT } }), eng);
  assert.equal((inRow.target as { value: string }).value, 'sha256:' + SHARED_FP);
  const subRow = suppressRow(rowOf('action.submit', {
    fields: [{ name: 'password', type: 'password', value: '<password>' }, { name: 'q', type: 'text', value: 'token=' + SHARED_JWT }],
  }), eng);
  assert.deepEqual(subRow.fields, [
    { name: 'password', type: 'password', value: '<password>' },
    { name: 'q', type: 'text', value: 'token=sha256:' + SHARED_FP },
  ]);
  // 下载文本头采样 / snap.mark 路由 URL
  const dlRow = suppressRow(rowOf('download.record', { textHeadSample: 'access_token=' + SHARED_JWT }), eng);
  assert.equal(dlRow.textHeadSample, 'access_token=sha256:' + SHARED_FP);
  const snapRow = suppressRow(rowOf('snap.mark', { routeInfo: { type: 'path', from: 'https://x/?token=' + SHARED_JWT, to: 'https://y/' } }), eng);
  assert.ok(String((snapRow.routeInfo as { from: string }).from).includes('token=sha256%3A' + SHARED_FP));
  // net.ws.* 顶层 wsUrl（socket.io 握手 URL 的会话参数）：与 row.url 同属 URL 通道（#49 回归锁）
  const wsSid = '2107991235686825984';
  for (const kind of ['net.ws.open', 'net.ws.frame', 'net.ws.close']) {
    const wsOut = suppressRow(rowOf(kind, { wsUrl: 'ws://h:9558/socket.io/?EIO=3&transport=websocket&sid=' + wsSid, payload: { text: 'ping' } }), eng);
    assert.ok(String(wsOut.wsUrl).includes('sid=sha256%3A' + fingerprint8(wsSid)), kind + ' wsUrl 应落指纹：' + String(wsOut.wsUrl));
    assert.ok(!String(wsOut.wsUrl).includes(wsSid), kind + ' wsUrl 不得残留原值');
  }
  // console.entry / storage.* 不在此重复处理（各通道已用同一引擎）
  const consoleRow = suppressRow(rowOf('console.entry', { text: 'password=x', argsPreview: [] }), eng);
  assert.equal(consoleRow.text, 'password=x', 'console 行由 console 通道处理（避免重复计数）');
});

// ==================================================================== ④ 票 #66：camelCase 秘密键 + URL 清洗统一出口

/** 票 #66 假值（合成秘密；严禁真实凭证）。 */
const HW_TOKEN_66 = 'DEMO_HW_USER_TOKEN_66_abcdef';
const HW_TOKEN_FP_66 = fingerprint8(HW_TOKEN_66);

test('票66 键名判定：camelCase 复合键命中（hwUserToken 与兄弟键），形似业务键放行', () => {
  // 归一化：只改驼峰边界，不改落盘值
  assert.equal(normalizeKeyName('hwUserToken'), 'hw_user_token');
  assert.equal(normalizeKeyName('pageKey'), 'page_key');
  assert.equal(normalizeKeyName('APIKey'), 'api_key');
  assert.equal(normalizeKeyName('orderNo'), 'order_no');

  // 必命中：hwUserToken 与兄弟键（票 #66 验收列出的族）
  for (const k of ['hwUserToken', 'accessToken', 'refreshToken', 'authToken', 'idToken', 'sessionToken', 'userToken']) {
    assert.equal(isSecretKeyName(k), true, k + ' 必须命中（camelCase 复合键）');
  }
  // 复合词形态（尾两段）：apiKey / accessKey / privateKey / clientSecret
  for (const k of ['apiKey', 'accessKey', 'privateKey', 'clientSecret']) {
    assert.equal(isSecretKeyName(k), true, k + ' 必须命中（尾两段秘密复合词）');
  }
  // 必放行：形似业务键（裸 key 不在词表内；位置规则不误伤业务字段名）
  for (const k of ['pageKey', 'page', 'orderNo', 'keyboard', 'tokenizer', 'sessionStorage', 'ticketCount', 'design', 'author']) {
    assert.equal(isSecretKeyName(k), false, k + ' 不得命中（业务字段名不被误伤）');
  }
  // 既有整词边界语义逐字不变（回归锁）
  for (const k of ['token', 'access_token', 'password', 'sessionid', 'signature']) {
    assert.equal(isSecretKeyName(k), true, k + ' 既有语义必须仍命中');
  }
  // 引擎各通道同源：URL query / JSON 键 / storage 键 / 自由文本
  const eng = createSuppressEngine();
  const u = eng.captureUrl('https://x.example/api?hwUserToken=' + HW_TOKEN_66 + '&page=2');
  assert.ok(u.includes('hwUserToken=<redacted>'), u);
  assert.ok(!u.includes(HW_TOKEN_66), '原值不得出现在清洗结果里：' + u);
  assert.ok(u.includes('page=2'), '普通 query 参数逐字保留：' + u);
  assert.deepEqual(eng.suppressStorageValue('hwUserToken', HW_TOKEN_66), {
    secret: true,
    valueForm: 'sha256:' + HW_TOKEN_FP_66,
  });
  const json = eng.suppressJsonText(JSON.stringify({ hwUserToken: HW_TOKEN_66, page: '2' }));
  assert.ok(json.includes('"hwUserToken":"sha256:' + HW_TOKEN_FP_66 + '"'), json);
  assert.ok(json.includes('"page":"2"'), '业务字段逐字保留：' + json);
  assert.ok(suppressTextSecrets('hwUserToken=' + HW_TOKEN_66).includes('sha256:' + HW_TOKEN_FP_66));
});

test('票66 URL 清洗统一出口：URL 型行字段 / URL 型 HTTP 头 / 路由 URL 全覆盖，普通参数可读', () => {
  const eng = createSuppressEngine();
  // ① 时间线行的全部 URL 型字段
  const row = rowOf('net.request', {
    url: 'https://x.example/api?hwUserToken=' + HW_TOKEN_66,
    page: { url: 'https://x.example/lab?hwUserToken=' + HW_TOKEN_66 + '&page=2&pageKey=KEEP_ME' },
    target: { href: 'https://x.example/go?accessToken=' + HW_TOKEN_66 },
    wsUrl: 'wss://x.example/socket?hwUserToken=' + HW_TOKEN_66,
    targetUrl: 'https://x.example/start?hwUserToken=' + HW_TOKEN_66,
    headers: { referer: 'https://x.example/lab?hwUserToken=' + HW_TOKEN_66 + '&page=2' },
  });
  const out = suppressRow(row, eng);
  const text = JSON.stringify(out);
  assert.ok(!text.includes(HW_TOKEN_66), '行内不得残留原值：' + text);
  assert.ok(String(out.url).includes('hwUserToken=<redacted>'), String(out.url));
  assert.ok(String((out.page as { url: string }).url).includes('hwUserToken=<redacted>'));
  assert.ok(String((out.page as { url: string }).url).includes('page=2'), '普通 query 参数逐字保留');
  assert.ok(String((out.page as { url: string }).url).includes('pageKey=KEEP_ME'), '形似业务键逐字保留');
  assert.ok(String((out.target as { href: string }).href).includes('accessToken=sha256%3A'), String((out.target as { href: string }).href));
  assert.ok(String(out.wsUrl).includes('hwUserToken=<redacted>'), String(out.wsUrl));
  assert.ok(String(out.targetUrl).includes('hwUserToken=<redacted>'), String(out.targetUrl));
  // ② URL 型 HTTP 头（referer / location…）——页面 URL 的 query 会随 referer 原样复制一份
  const headers = eng.suppressRequestHeaders({
    referer: 'https://x.example/lab?hwUserToken=' + HW_TOKEN_66 + '&page=2',
    location: '/next?hwUserToken=' + HW_TOKEN_66,
    origin: 'https://x.example',
    'content-location': 'https://x.example/base?hwUserToken=' + HW_TOKEN_66,
    'content-type': 'application/json',
  }) as Record<string, string>;
  assert.ok(!JSON.stringify(headers).includes(HW_TOKEN_66), '头内不得残留原值：' + JSON.stringify(headers));
  assert.ok(headers['referer'].includes('hwUserToken=<redacted>'), headers['referer']);
  assert.ok(headers['referer'].includes('page=2'), 'referer 的普通参数逐字保留');
  assert.ok(headers['location'].includes('hwUserToken=<redacted>'), '相对形态的 location 也要脱敏：' + headers['location']);
  assert.ok(headers['location'].startsWith('/next?'), '相对形态保持不变：' + headers['location']);
  assert.ok(headers['content-location'].includes('<redacted>'), headers['content-location']);
  assert.equal(headers['origin'], 'https://x.example', '无凭据的 origin 不动');
  assert.equal(headers['content-type'], 'application/json', '非 URL 头不动');
  // ③ 路由 URL（snap.mark.routeInfo.from/to）
  const snap = suppressRow(rowOf('snap.mark', {
    routeInfo: { type: 'path', from: 'https://x.example/a?hwUserToken=' + HW_TOKEN_66, to: 'https://x.example/b?hwUserToken=' + HW_TOKEN_66 },
  }), eng);
  const ri = snap.routeInfo as { from: string; to: string };
  assert.ok(ri.from.includes('hwUserToken=<redacted>'), ri.from);
  assert.ok(ri.to.includes('hwUserToken=<redacted>'), ri.to);
  // ④ 幂等：再跑一次不产生「占位符的指纹」
  const twice = eng.captureUrl(String(out.url));
  assert.equal(twice, String(out.url), 'URL 清洗必须幂等：' + twice);
});

test('票66 集成：页面 URL 带 hwUserToken → raw 全量字节零明文 + page=2/pageKey 可读 + clock/struct/referer 均脱敏', async (t) => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-suppress66-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  const pageUrl = fixture.replicaLabUrl + '?hwUserToken=' + HW_TOKEN_66 + '&page=2&pageKey=DEMO_PAGEKEY_66';
  try {
    const { code, out } = await runCapture(runDir, pageUrl, 'fixture/demo-driver-replica.js', {
      AC_PARAMS_JSON: JSON.stringify({ snapshot: { QUIET_SIG_MS: 200, QUIET_ANY_MS: 100, MIN_INTERVAL_MS: 300 } }),
    });
    assert.equal(code, 0, '采集子进程应正常退出（exit=' + code + '）\n' + out.slice(-2000));
    const rawDir = path.join(runDir, 'raw');
    const rows = readRows(runDir);

    await t.test('判据A（硬断言）：raw 全量字节扫描 hwUserToken 原值命中 = 0', () => {
      const { hits, files } = scanRawForSecrets(rawDir, [HW_TOKEN_66]);
      assert.ok(files >= 5, '扫描面必须覆盖到 raw/ 全部文件（实际 ' + files + ' 个）');
      assert.deepEqual(hits, [], 'hwUserToken 原值在 raw/ 必须 0 命中：' + JSON.stringify(hits));
    });

    await t.test('判据B：时间线行的页面 URL 落 <redacted>，普通参数（page=2 / pageKey）逐字可读', () => {
      const pageUrls = rows.map((r) => String(r.page?.url ?? '')).filter((u) => u.includes('hwUserToken'));
      assert.ok(pageUrls.length >= 1, '应至少一行带页面 URL：' + JSON.stringify(rows.slice(0, 3)));
      for (const u of pageUrls) {
        assert.ok(u.includes('hwUserToken=<redacted>'), '页面 URL 必须是占位符形态：' + u);
        assert.ok(u.includes('page=2'), '普通 query 参数逐字保留：' + u);
        assert.ok(u.includes('pageKey=DEMO_PAGEKEY_66'), '形似业务键逐字保留：' + u);
      }
    });

    await t.test('判据C：raw/meta/clock.json 的 pageId 脱敏（clock 样本不经行级接缝）', () => {
      const clockFile = path.join(rawDir, 'meta', 'clock.json');
      assert.ok(fs.existsSync(clockFile), '应产出 raw/meta/clock.json');
      const clockText = fs.readFileSync(clockFile, 'utf8');
      assert.ok(!clockText.includes(HW_TOKEN_66), 'clock.json 不得含原值：' + clockText.slice(0, 400));
      const clock = JSON.parse(clockText) as { pages: Array<{ pageId: string }> };
      assert.ok(clock.pages.length >= 1, '应有页面级校准样本');
      for (const p of clock.pages) {
        assert.ok(!p.pageId.includes(HW_TOKEN_66), 'pageId 不得含原值：' + p.pageId);
        if (p.pageId.includes('hwUserToken')) assert.ok(p.pageId.includes('<redacted>'), 'pageId 应为占位符形态：' + p.pageId);
      }
    });

    await t.test('判据D：请求头 referer（页面 URL 的复制份）脱敏', () => {
      const withReferer = rows.filter((r) => r.kind === 'net.request' && r.headers && typeof r.headers === 'object');
      const referers = withReferer
        .map((r) => String((r.headers as Record<string, string>)['referer'] ?? ''))
        .filter((v) => v.includes('hwUserToken'));
      assert.ok(referers.length >= 1, '应有带 referer 的请求行（页面加载子资源时）');
      for (const v of referers) {
        assert.ok(v.includes('hwUserToken=<redacted>'), 'referer 必须是占位符形态：' + v);
        assert.ok(!v.includes(HW_TOKEN_66), 'referer 不得含原值：' + v);
      }
    });

    await t.test('判据E：结构产物（struct blob）内的页面 URL 脱敏', () => {
      const structDir = path.join(rawDir, 'blobs', 'struct');
      assert.ok(fs.existsSync(structDir), '应产出结构产物目录');
      const files = fs.readdirSync(structDir).filter((f) => f.endsWith('.json'));
      assert.ok(files.length >= 1, '应至少一份结构产物');
      for (const f of files) {
        const text = fs.readFileSync(path.join(structDir, f), 'utf8');
        assert.ok(!text.includes(HW_TOKEN_66), '结构产物不得含原值：' + f);
        if (text.includes('hwUserToken')) assert.ok(text.includes('<redacted>'), '结构产物应为占位符形态：' + f);
      }
    });

    await t.test('判据F：快照决策留痕（raw/meta/snapshots.json，直写不经行级接缝）脱敏', () => {
      const decisionsFile = path.join(rawDir, 'meta', 'snapshots.json');
      assert.ok(fs.existsSync(decisionsFile), '应产出 raw/meta/snapshots.json');
      const text = fs.readFileSync(decisionsFile, 'utf8');
      assert.ok(!text.includes(HW_TOKEN_66), '决策留痕不得含原值');
      const doc = JSON.parse(text) as { decisions: Array<{ page?: string }> };
      assert.ok(doc.decisions.length >= 1, '应至少一条决策记录');
      for (const d of doc.decisions) {
        assert.ok(!String(d.page ?? '').includes(HW_TOKEN_66), '决策留痕的页面 URL 不得含原值：' + String(d.page));
      }
    });
  } finally {
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_SUP_KEEP) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    } else {
      console.log('[票66] run 目录保留在：' + runDir);
    }
  }
});

test('票11 用户覆盖注入口：extraSecretKeyPattern / extraHighRiskHeaders 生效且规则指纹变化', () => {
  const base = createSuppressEngine();
  const ov = createSuppressEngine({ overrides: { extraSecretKeyPattern: 'corppass', extraHighRiskHeaders: ['x-corp-signature'] } });
  assert.equal(ov.suppressStorageValue('corppass', 'v1').secret, true, '覆盖键名生效');
  assert.equal(base.suppressStorageValue('corppass', 'v1').secret, false, '基线不含覆盖键名');
  assert.equal(ov.suppressHeaderValue('x-corp-signature', 'v2'), 'sha256:' + fingerprint8('v2'), '覆盖头名生效');
  assert.equal(base.suppressHeaderValue('x-corp-signature', 'v2'), 'v2');
  const fpBase = base.summary().rules.rulesFingerprint;
  const fpOv = ov.summary().rules.rulesFingerprint;
  assert.notEqual(fpBase, fpOv, '规则指纹随覆盖变化（run 规则快照可复核的前提）');
  assert.equal(ov.summary().rules.overrideApplied, true);
  assert.equal(base.summary().rules.overrideApplied, false);
  // rulesFingerprint 同库同值（同一内置规则库 → 同一指纹）
  assert.equal(fpBase, createSuppressEngine().summary().rules.rulesFingerprint);
});

// ==================================================================== ② 集成证据：真实 capture-child + /secret-lab

const REPO_ROOT = path.resolve(__dirname, '..', '..');

/** 全通道阻断对象样本（假值；与 fixture/server.js DEMO 常量同源字面——独立事实源，供零明文扫描）。 */
const SECRETS = {
  sharedJwt: SHARED_JWT,
  apiKey: 'DEMO_API_KEY_88ab77cc0011',
  sidCookie: 'DEMO_SID_9f8e7d6c5b4a3f21',
  urlSignature: 'DEMO_SIG_ab12cd34',
  urlSessionid: 'DEMO_SESS_77aa',
  echoPassword: 'DEMO_PWD_ECHO_2026',
  postPassword: 'DEMO_PWD_POST_2026',
  postToken: 'DEMO_TOKEN_POST_5c5c',
  bigJsonToken: 'DEMO_TOKEN_BIGJSON_6a6a',
  consoleToken: 'DEMO_TOKEN_CONSOLE_4d4d',
  consoleSession: 'DEMO_SESS_CONSOLE_3e3e',
  lsPassword: 'DEMO_PWD_LS_2026',
  lsSessionId: 'DEMO_SESS_LS_1b1b',
  ssSid: 'DEMO_SESS_SS_2c2c',
};
/** 反证不过度拦截：业务字段与「形似但非秘密」样本必须逐字保留。 */
const SURVIVORS = [
  '20260913000000012026091300000001',
  '5d0e4a7c-9f31-4c62-b8a4-2f7d1e6a9c33',
  '1726100000000',
  '张三丰',
  '125800.00',
  '业务备注：导出参数核对无误',
  'DEMO_BARE_RANDOM_9f8e7d6c5b4a3f21',
  'DEMO_BIZ_LOG 用户下单成功',
];

interface FixtureUrls {
  secretLabUrl: string;
  /** 票 #66 集成用例：带子资源的页面（用于取到带 referer 的请求行）。 */
  replicaLabUrl: string;
  close: () => void;
}

function startFixture(): Promise<FixtureUrls> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as {
    startFixture: () => Promise<FixtureUrls>;
  };
  return mod.startFixture();
}

function runCapture(runDir: string, url: string, driver: string, env: Record<string, string>): Promise<{ code: number; out: string }> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [script, '--run-dir', runDir, '--url', url, '--demo', driver, '--demo-stop', 'float', '--profile', 'light'],
      { cwd: REPO_ROOT, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let out = '';
    child.stdout.on('data', (b: Buffer) => (out += b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => (out += b.toString('utf8')));
    const killer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, 300000);
    child.on('error', (e) => {
      clearTimeout(killer);
      reject(e);
    });
    child.on('exit', (code) => {
      clearTimeout(killer);
      if (process.env.AC_SUP_VERBOSE) console.log(out);
      resolve({ code: typeof code === 'number' ? code : 1, out });
    });
  });
}

interface Row {
  seq: number;
  kind: string;
  page?: { url?: string };
  [k: string]: unknown;
}

function readRows(runDir: string): Row[] {
  const f = path.join(runDir, 'raw', 'timeline.ndjson');
  assert.ok(fs.existsSync(f), '应产出 raw/timeline.ndjson');
  return fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Row);
}

/** raw/ 全量字节扫描（timeline + blobs/ 全部文件逐字节含判；不含解析——「字节级零命中」字面口径）。 */
export function scanRawForSecrets(rawDir: string, secrets: string[]): { hits: Array<{ file: string; secret: string }>; files: number } {
  const hits: Array<{ file: string; secret: string }> = [];
  let files = 0;
  const walk = (dir: string): void => {
    for (const name of fs.readdirSync(dir)) {
      const abs = path.join(dir, name);
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        walk(abs);
        continue;
      }
      files++;
      const buf = fs.readFileSync(abs);
      for (const s of secrets) {
        if (buf.includes(Buffer.from(s, 'utf8'))) hits.push({ file: path.relative(rawDir, abs), secret: s });
      }
    }
  };
  walk(rawDir);
  return { hits, files };
}

test('票11 集成：/secret-lab 全通道采集 → raw 全量字节零明文 + 反证不过度拦截 + 同值同指纹', async (t) => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-suppress-e2e-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  try {
    const { code, out } = await runCapture(
      runDir,
      fixture.secretLabUrl,
      'fixture/demo-driver-suppress.js',
      { AC_PARAMS_JSON: JSON.stringify({ snapshot: { QUIET_SIG_MS: 200, QUIET_ANY_MS: 100, MIN_INTERVAL_MS: 300 } }) },
    );
    assert.equal(code, 0, '采集子进程应正常退出（exit=' + code + '）\n' + out.slice(-2000));
    const rows = readRows(runDir);
    const secretList = Object.values(SECRETS);
    const manifest = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')) as Record<string, unknown>;

    await t.test('判据A（硬断言）：raw 全量字节扫描高危秘密原值命中 = 0（timeline + blobs/ 全部文件）', () => {
      const rawDir = path.join(runDir, 'raw');
      const { hits, files } = scanRawForSecrets(rawDir, secretList);
      assert.ok(files >= 10, '扫描面必须覆盖到 blobs/（实际 ' + files + ' 个文件）：' + files);
      assert.deepEqual(hits, [], '高危秘密原值在 raw/ 必须 0 命中：' + JSON.stringify(hits));
    });

    await t.test('反向 fixture：把秘密原值注入伪造档案后同一扫描必须命中（判据非恒真）', () => {
      const leaky = path.join(runDir, '_leaky-fixture');
      fs.rmSync(leaky, { recursive: true, force: true });
      fs.mkdirSync(leaky, { recursive: true });
      fs.writeFileSync(path.join(leaky, 'leak.ndjson'), JSON.stringify({ kind: 'net.request', url: 'https://x/?token=' + SECRETS.sharedJwt }) + '\n');
      const { hits } = scanRawForSecrets(leaky, [SECRETS.sharedJwt]);
      assert.equal(hits.length, 1, '同一判据对缺陷产物必须命中（否则恒真）');
      fs.rmSync(leaky, { recursive: true, force: true });
    });

    await t.test('判据B（反证不过度拦截）：业务字段 / 形似值 / 裸随机串在 raw 中仍然存在', () => {
      const rawDir = path.join(runDir, 'raw');
      const { hits, files } = scanRawForSecrets(rawDir, SURVIVORS);
      const missing = SURVIVORS.filter((s) => !hits.some((h) => h.secret === s));
      assert.ok(files >= 10, '扫描面覆盖 ' + files + ' 个文件');
      assert.deepEqual(missing, [], '普通业务字段/形似值/裸随机串必须逐字保留：' + JSON.stringify(missing));
      // 裸随机串的 H4 口径：无键名 → 非高置信形态 → 刻意不拦（console.entry 行可见原文）
      const bareRow = rows.find((r) => r.kind === 'console.entry' && String(r.text ?? '').includes('DEMO_BARE_RANDOM_9f8e7d6c5b4a3f21'));
      assert.ok(bareRow, '裸随机串按 13 定案口径不拦（保留原文，不视为缺口逃逸）');
    });

    await t.test('判据C（同值同指纹）：同一 JWT 在头/URL/body/Console/Storage/输入值六介质同一 8-hex 指纹', () => {
      const fp = fingerprint8(SECRETS.sharedJwt);
      const needle = 'sha256:' + fp;
      const media: string[] = [];
      for (const r of rows) {
        if (r.kind === 'net.request' && JSON.stringify(r.headers ?? {}).includes(needle)) media.push('net.request.headers');
        if (r.kind === 'net.request' && String(r.url ?? '').includes('token=sha256%3A' + fp)) media.push('net.request.url');
        if (r.kind === 'console.entry' && String(r.text ?? '').includes(needle)) media.push('console.entry');
        if (r.kind === 'storage.snapshot' && JSON.stringify(r.entries ?? []).includes(needle)) media.push('storage.snapshot');
        if (r.kind === 'action.input' && String((r.target as { value?: string } | undefined)?.value ?? '').includes(needle)) media.push('action.input.value');
      }
      // 响应体 blob（net.body 引用的 application/json）
      const bodyRows = rows.filter((r) => r.kind === 'net.body' && r.dir === 'response');
      for (const b of bodyRows) {
        const ref = b.ref as { file?: string } | undefined;
        if (!ref?.file) continue;
        const txt = fs.readFileSync(path.join(runDir, 'raw', ref.file), 'utf8');
        if (txt.includes(needle)) media.push('net.body.blob');
      }
      assert.ok(new Set(media).size >= 5, '同值同指纹必须跨介质可复核（实际：' + [...new Set(media)].join(', ') + '）');
      // 指纹唯一性：shared JWT 的指纹不与其他秘密的指纹混淆
      const others = secretList.filter((s) => s !== SECRETS.sharedJwt).map((s) => fingerprint8(s));
      assert.ok(!others.includes(fp), '不同秘密不得同指纹');
    });

    await t.test('判据D（请求侧 Cookie 补捕获）：net.request 行带 requestCookies（指纹形态，与 storage.cookies 同指纹）', () => {
      const fp = fingerprint8(SECRETS.sidCookie);
      const reqRow = rows.find(
        (r) => r.kind === 'net.request' && String(r.url ?? '').includes('/api/secret-echo') && Array.isArray(r.requestCookies),
      );
      assert.ok(reqRow, 'secret-echo 的 net.request 行应带 requestCookies（服务端 150ms 延迟给足补捕获窗口）');
      const pair = (reqRow!.requestCookies as Array<{ name: string; value: string }>).find((c) => c.name === 'demo_sid');
      assert.ok(pair, '应含自动附加的 demo_sid');
      assert.equal(pair!.value, 'sha256:' + fp, '请求侧 Cookie 值必须落指纹：' + JSON.stringify(pair));
      // 与 storage.cookies 行同指纹（同一 fingerprint8）
      const cookieRow = rows.find((r) => r.kind === 'storage.cookies');
      assert.ok(cookieRow, '应有 storage.cookies 行');
      const hit = (cookieRow!.cookies as Array<{ name: string; value: string }>).find((c) => c.name === 'demo_sid');
      assert.equal(hit!.value, 'sha256:' + fp, 'storage.cookies 与 requestCookies 同值同指纹');
      // 原值零明文由判据A承载（sidCookie 在 secretList 内）
    });

    await t.test('判据E（body 128KB cap）：text/plain 超限跳过并计数；application/json 高危 MIME 超限仍扫', () => {
      const manifestSup = (manifest.capture as Record<string, unknown>).suppression as Record<string, unknown>;
      assert.ok(Number(manifestSup.bodySkippedOversize) >= 1, '超限跳过必须计数（/net-big?kb=200 text/plain）：' + JSON.stringify(manifestSup));
      // big-json 的 access_token 原值零命中（判据A），且其 blob 上落的是指纹
      const fpBig = fingerprint8(SECRETS.bigJsonToken);
      const bigBody = rows.filter((r) => r.kind === 'net.body' && String(r.url ?? '').includes('/api/big-json'));
      assert.ok(bigBody.length >= 1, '应有 /api/big-json 的 net.body 行');
      for (const b of bigBody) {
        const ref = b.ref as { file?: string } | undefined;
        if (!ref?.file) continue;
        const txt = fs.readFileSync(path.join(runDir, 'raw', ref.file), 'utf8');
        assert.ok(txt.includes('sha256:' + fpBig), '高危 MIME 超限仍扫：blob 内应为指纹');
        assert.ok(!txt.includes(SECRETS.bigJsonToken), 'blob 内不得有原值');
      }
    });

    await t.test('判据F（通道落点抽查）：请求头 bearer 标签 / 响应体键名靶向 / POST 请求体 / Console / Storage', () => {
      // 请求头：authorization → bearer:sha256:前8（形态标签）
      const reqRow = rows.find((r) => r.kind === 'net.request' && String(r.url ?? '').includes('/api/secret-echo'));
      assert.equal(
        (reqRow!.headers as Record<string, string>)['authorization'],
        'bearer:sha256:' + fingerprint8(SECRETS.sharedJwt),
        JSON.stringify(reqRow!.headers),
      );
      assert.equal(
        (reqRow!.headers as Record<string, string>)['x-api-key'],
        'sha256:' + fingerprint8(SECRETS.apiKey),
        'x-api-key 落指纹',
      );
      // POST 请求体：password → <password>、access_token → 指纹、业务备注逐字保留
      const postBody = rows.find((r) => r.kind === 'net.body' && r.dir === 'request' && String(r.url ?? '').includes('/api/secret-post'));
      assert.ok(postBody, '应有 POST 请求体行');
      const postTxt = fs.readFileSync(path.join(runDir, 'raw', (postBody!.ref as { file: string }).file), 'utf8');
      assert.match(postTxt, /"password":\s*"<password>"/, postTxt.slice(0, 300));
      assert.match(postTxt, new RegExp('"access_token":\s*"sha256:' + fingerprint8(SECRETS.postToken) + '"'));
      assert.ok(postTxt.includes('业务备注：导出参数核对无误'), '业务备注逐字保留');
      // Console：token= / session= 键值形态落指纹
      const ctok = rows.find((r) => r.kind === 'console.entry' && String(r.text ?? '').startsWith('token='));
      assert.equal(ctok!.text, 'token=sha256:' + fingerprint8(SECRETS.consoleToken), String(ctok!.text));
      const csess = rows.find((r) => r.kind === 'console.entry' && String(r.text ?? '').startsWith('session='));
      assert.equal(csess!.text, 'session=sha256:' + fingerprint8(SECRETS.consoleSession), String(csess!.text));
      // Storage：password → <password>（KR10 语义）、access_token/session_id → 指纹、cart 非秘密不落值
      const snap = rows.find((r) => r.kind === 'storage.snapshot');
      assert.ok(snap, '应有 storage.snapshot 行');
      const entries = snap!.entries as Array<{ key: string; secret?: boolean; valueForm?: string; value?: string }>;
      const pw = entries.find((e) => e.key === 'password')!;
      assert.equal(pw.valueForm, '<password>');
      const at = entries.find((e) => e.key === 'access_token')!;
      assert.equal(at.valueForm, 'sha256:' + fingerprint8(SECRETS.sharedJwt));
      const cart = entries.find((e) => e.key === 'cart')!;
      assert.ok(!('value' in cart) && cart.secret !== true, '非秘密键不落值：' + JSON.stringify(cart));
    });

    await t.test('判据G（规则快照摘要落 manifest）：capture.suppression 登记规则指纹 / 覆盖状态 / 冻结 cap', () => {
      const sup = (manifest.capture as Record<string, unknown>).suppression as Record<string, unknown>;
      assert.ok(sup, 'manifest.capture.suppression 必须存在（additive 只出事实）');
      const rules = sup.rules as Record<string, unknown>;
      assert.equal(typeof rules.rulesFingerprint, 'string', '规则指纹必须落盘');
      assert.ok(String(rules.rulesFingerprint).length >= 8, '规则指纹长度合法');
      assert.equal(rules.overrideApplied, false, '未启用覆盖时如实登记 false');
      assert.equal(sup.overrideFile, 'config/suppress-overrides.json');
      assert.equal(sup.bodyScanCapBytes, 131072, 'body 扫描上限 = 冻结值 128KB');
      assert.ok(Number(sup.urlHits) >= 1 && Number(sup.headerHits) >= 1 && Number(sup.keyValueHits) >= 1, '三层命中计数只出事实：' + JSON.stringify({ urlHits: sup.urlHits, headerHits: sup.headerHits, keyValueHits: sup.keyValueHits }));
    });
  } finally {
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_SUP_KEEP) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    } else {
      console.log('[票11] run 目录保留在：' + runDir);
    }
  }
});
