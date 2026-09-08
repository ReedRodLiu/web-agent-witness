'use strict';
/**
 * 合成靶场假值（全部 DEMO_* 前缀，零真实凭证；不采内网、不上传）。
 * 这些值在「断言」里被用来做全量字节扫描——断言它们不得再以明文出现在 raw/ 下。
 */
module.exports = {
  // 高危秘密（必须被拦、原值零命中）
  SECRETS: {
    jwtInAuthHeader: 'DEMO_eyJhbGciS.eyJzdWIi.SfakeSIG', // Authorization: Bearer <此值>
    cookieSession: 'DEMO_session_9f8e7d6c5b4a3928',
    apiKeyHeader: 'DEMO_akiaABCDEFGHIJKLMNOP', // X-Api-Key
    password: 'DEMO_p@ssw0rd_secret',
    tokenInQuery: 'DEMO_tok_q1w2e3r4t5y6u7i8o9p0',
    signatureInQuery: 'DEMO_sig_a1b2c3d4e5f6a7b8c9d0',
    accessTokenStorage: 'DEMO_access_token_lsm_1234567890abcdef',
    consoleToken: 'DEMO_console_jwt_zzzz9999abcdef',
    respToken: 'DEMO_resp_tok_1122334455667788',
  },
  // 普通业务字段（必须仍在，证明无过度拦截）
  BUSINESS: {
    orderNo: 'DEMO_ORDER_NO_9f8e7d6c5b4a3928a1b2c3d4', // 32 位形似订单号（hex）
    customer: '张三丰',
    amount: '1288.50',
    note: '季度采购备案',
  },
  // 误伤实验：20 个「形似但非秘密」的值
  FALSE_POSITIVE_SAMPLES: [
    '9f8e7d6c5b4a3928a1b2c3d4e5f6a7b8', // 32 hex 订单号
    'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6', // 32 hex
    'f47ac10b-58cc-4372-a567-0e02b2c3d479', // UUID
    '550e8400-e29b-41d4-a716-446655440000', // UUID
    '1234567890123456', // 16 位数字 ID
    '98765432109876543210', // 20 位数字 ID
    '20260906153000', // 时间戳
    '2026-09-06T15:30:00Z', // ISO 时间
    'TXN20260906000123', // 交易号（字母+数字）
    'ORDER-2026-000123', // 订单号（带分隔）
    'b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7', // 32 hex
    'c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8', // 32 hex
    '550e8400e29b41d4a716446655440000', // 去横线 UUID
    '1710000000000', // 毫秒时间戳
    'REF-998877665544332211', // 长数字引用
    'd4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9', // 32 hex
    'INV2026-09-00042', // 发票号
    'e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0', // 32 hex
    'PAY-20260906-778899', // 支付流水
    'f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1', // 32 hex
  ],
};
