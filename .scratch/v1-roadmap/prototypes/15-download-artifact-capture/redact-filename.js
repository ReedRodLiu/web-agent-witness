'use strict';
/**
 * 文件名脱敏预览（工单 15 原型）
 *
 * 只读加载 10 的 rules-draft.json，对「文件名」字符串应用 valueRules（身份类：
 * 手机号 VR01 / 身份证 VR02 / 邮箱 VR03 / 内网 IP VR04）——这是 10 定的 export-time
 * 口径在「文件名」介质上的应用预览。capture（A 类）侧文件名按 policy 保留原值，
 * 此处仅产出 organize 期会得到的脱敏预览，用于报告演示 + 断言「身份标识被掩」。
 *
 * 不修改 10 目录任何文件，仅 require 其 JSON。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RULES_PATH = path.join(__dirname, '..', '10-redaction-scope', 'rules-draft.json');
const RAW = JSON.parse(fs.readFileSync(RULES_PATH, 'utf8'));

// 复用以 JSON 存储的正则（JSON 中 \\d 经 parse 后即为正确的 \d）
const compiled = RAW.valueRules.map((r) => ({
  id: r.id,
  re: new RegExp(r.pattern, 'g'),
  action: r.action,
  mask: r.mask,
  hashGroup: r.hashGroup || 0,
  template: r.template || null,
}));

function applyValueRules(text) {
  let s = String(text);
  for (const vr of compiled) {
    if (vr.action === 'mask') {
      if (vr.mask === 'phone') {
        s = s.replace(vr.re, (m) => m.slice(0, 3) + '****' + m.slice(7));
      } else {
        s = s.replace(vr.re, () => `<${vr.mask}>`);
      }
    } else if (vr.action === 'placeholder') {
      s = s.replace(vr.re, () => vr.value || '<secret>');
    } else if (vr.action === 'drop') {
      s = s.replace(vr.re, () => `[dropped:${vr.id}]`);
    } else if (vr.action === 'hash') {
      s = s.replace(vr.re, (...a) => {
        const g = vr.hashGroup > 0 ? a[vr.hashGroup] : a[0];
        const h = crypto.createHash('sha256').update(String(g)).digest('hex').slice(0, 8);
        return vr.template ? vr.template.replace('$1', a[1] !== undefined ? a[1] : '').replace('$FP', `sha256:${h}`) : `sha256:${h}`;
      });
    }
  }
  return s;
}

// 仅对文件名做「身份类掩码」预览（不跑 secret 类，secret 走 13 capture-time）
function redactFilename(name) {
  return applyValueRules(name);
}

module.exports = { redactFilename, applyValueRules };
