"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * p1-redaction-idempotency.test.ts — P1 #6：organize 期指纹/占位符幂等跳过（REDACTED_FORM_RE / PLACEHOLDER_FORMS）
 *
 * 纪律（ADR-0005 §5）：已脱敏形态（sha256:前8/前16、<password>/<idcard>/<redacted>）不得被二次改写
 * （杜绝「指纹的指纹」/「占位符的占位符」）。本测试锁定 redactDoc 对**已是落盘形态**的值保持原样。
 */
const node_test_1 = require("node:test");
const strict_1 = __importDefault(require("node:assert/strict"));
const redaction_1 = require("../src/organize/redaction");
(0, node_test_1.test)('redactDoc 对已是落盘形态的值保持原样（幂等，不二次改写）', () => {
    const eng = (0, redaction_1.createRedactionEngine)((0, redaction_1.loadRedactionRules)({ env: {} }));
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
    strict_1.default.equal(doc.fp8, 'sha256:abcd1234', '指纹前8 不得被二次改写');
    strict_1.default.equal(doc.fp16, 'sha256:abcd1234efgh5678', '指纹前16 不得被二次改写');
    strict_1.default.equal(doc.pw, '<password>', '<password> 占位符不得被二次改写');
    strict_1.default.equal(doc.id, '<idcard>', '<idcard> 占位符不得被二次改写');
    strict_1.default.equal(doc.red, '<redacted>', '<redacted> 占位符不得被二次改写');
    strict_1.default.equal(doc.bearer, 'bearer:sha256:abcd1234');
    strict_1.default.equal(doc.jwt, 'jwt:sha256:abcd1234');
    strict_1.default.equal(doc.plain, 'DEMO_VISIBLE_普通业务值_不应改动', '非秘密普通值应原样保留');
});
