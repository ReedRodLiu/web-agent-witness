/**
 * p1-redaction-idempotency.test.ts — P1 #6：organize 期指纹/占位符幂等跳过（REDACTED_FORM_RE / PLACEHOLDER_FORMS）
 *
 * 纪律（ADR-0005 §5）：已脱敏形态（sha256:前8/前16、<password>/<idcard>/<redacted>）不得被二次改写
 * （杜绝「指纹的指纹」/「占位符的占位符」）。本测试锁定 redactDoc 对**已是落盘形态**的值保持原样。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRedactionEngine, loadRedactionRules } from '../src/organize/redaction';

test('redactDoc 对已是落盘形态的值保持原样（幂等，不二次改写）', () => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = {
    fp8: 'sha256:abcd1234',
    fp16: 'sha256:abcd1234efgh5678',
    pw: '<password>',
    id: '<idcard>',
    red: '<redacted>',
    bearer: 'bearer:sha256:abcd1234',
    jwt: 'jwt:sha256:abcd1234',
    plain: 'DEMO_VISIBLE_普通业务值_不应改动',
  };
  eng.redactDoc(doc, 'unit-test.json', { userDataKeys: true });
  assert.equal(doc.fp8, 'sha256:abcd1234', '指纹前8 不得被二次改写');
  assert.equal(doc.fp16, 'sha256:abcd1234efgh5678', '指纹前16 不得被二次改写');
  assert.equal(doc.pw, '<password>', '<password> 占位符不得被二次改写');
  assert.equal(doc.id, '<idcard>', '<idcard> 占位符不得被二次改写');
  assert.equal(doc.red, '<redacted>', '<redacted> 占位符不得被二次改写');
  assert.equal(doc.bearer, 'bearer:sha256:abcd1234');
  assert.equal(doc.jwt, 'jwt:sha256:abcd1234');
  assert.equal(doc.plain, 'DEMO_VISIBLE_普通业务值_不应改动', '非秘密普通值应原样保留');
});
