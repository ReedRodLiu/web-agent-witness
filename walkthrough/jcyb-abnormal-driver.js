/**
 * walkthrough/jcyb-abnormal-driver.js — JCYB「监测预报」异常态合成驱动（Run B）
 *
 * 定位：**站点专用脚手架**（选择器/登录形态/iframe 假设只在这里），契约同 `fixture/demo-driver.js`：
 *   module.exports = async function (page, d) {}
 * 独立于 `jcyb-driver.js`（Run A）：本驱动只负责空数据 / 接口错误 / 超时中断三类**合成**异常，
 * 所有备注文本都带 `SYNTHETIC`，便于在时间线上与真实证据区分。
 *
 * 注入方式：`page.route` 拦截三条业务接口族（funname 所在 host/path）：
 *   - `**\/surf/atmo/api*`       实况（complexService/getDataByStationCodesAndQueryTime）
 *   - `**\/nafp/common/api*`     点预报 / 网格（gridData/getPointData、getPredictionTimes、getGridData）
 *   - `**\/prod/managesystem/api*` 茶事表 / 字典（formManage/tableDataListCommon 等）
 * 先正常登录并**学习真实成功包络**（仅形状，不落值），再按状态改写；不伪造业务数据内容。
 *
 * 凭据只从 `JCYB_USER` / `JCYB_PASS` 读取，不落盘、不打印。
 */
'use strict';

const TEA_FRAME = 'iframe.myIframe';
const PANE = '.teaInfo-Pane';
// 用正则而不是 glob：实测 Playwright 1.63 的 `**/surf/atmo/api*` 对带端口的 URL 不命中，
// 而 `/\/surf\/atmo\/api/` 正则稳定命中（2026-10-20 探针：96 条总请求，glob 0 命中，正则命中）。
const API_PATTERNS = [/\/surf\/atmo\/api/, /\/nafp\/common\/api/, /\/prod\/managesystem\/api/];

function escRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readCredentials() {
  const user = String(process.env.JCYB_USER || '').trim();
  let pass = String(process.env.JCYB_PASS || '').trim();
  while (pass.endsWith('。')) pass = pass.slice(0, -1).trim();
  pass = pass.replace(/[。．]+$/, '').trim();
  if (!user || !pass) throw new Error('缺少环境变量 JCYB_USER / JCYB_PASS（驱动不会回显其值）');
  if (pass.length > 12) pass = pass.slice(0, 12);
  console.log('[jcyb-b] 凭据已从环境变量读取：userLen=' + user.length + ' passLen=' + pass.length);
  return { user, pass };
}

/** 深度清空数组 / 计数，保留包络中的标量（编码、时间戳等），用于“空数据”而非“错误”。 */
function emptyData(v) {
  if (Array.isArray(v)) return [];
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      if (/^(rowCount|total|totalCount|count)$/i.test(k)) out[k] = 0;
      else out[k] = emptyData(val);
    }
    return out;
  }
  return v;
}

/** 只有 API 响应体是 JSON 对象且带 data 时才当作包络样本。 */
async function jsonEnvelope(res) {
  try {
    const ct = (res.headers()['content-type'] || '').toLowerCase();
    if (!ct.includes('json')) return null;
    const body = await res.json();
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch (_) {
    /* binary / 非 JSON：忽略 */
  }
  return null;
}

module.exports = async function jcybAbnormalDriver(page, d) {
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[jcyb-b] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e).split('\n')[0];
      results.push({ step: name, ok: false, error: msg.slice(0, 300) });
      console.log('[jcyb-b] ✗ ' + name + ' → ' + msg.slice(0, 200));
    }
  };

  const body = () => page.frameLocator(TEA_FRAME);

  const clickFirstVisible = async (candidates, timeout) => {
    let lastErr = null;
    for (const loc of candidates) {
      try {
        if ((await loc.count()) === 0) continue;
        const first = loc.first();
        if (!(await first.isVisible().catch(() => false))) continue;
        await first.click({ timeout: timeout || 10000 });
        return true;
      } catch (e) {
        lastErr = e;
      }
    }
    if (lastErr) throw lastErr;
    throw new Error('未找到可点击目标');
  };

  const floatOpen = async () => {
    const open = await page.evaluate(() => {
      const p = document.querySelector('#ac-float .ac-panel');
      return !!(p && p.style && p.style.display === 'block');
    });
    if (!open) await page.click('#ac-float .ac-tab', { timeout: 5000 });
  };

  const addNote = async (text) => {
    await floatOpen();
    await page.click('#ac-float [data-act="note"]', { timeout: 5000 });
    await page.fill('#ac-float textarea', text);
    await page.click('#ac-float .ac-ok', { timeout: 5000 });
    await page.waitForTimeout(300);
    console.log('[jcyb-b] 备注已添加：' + text);
  };

  /** 手动保存 = 强制一张当前视口截图，保证每个合成状态都有像素证据。 */
  const manualSave = async () => {
    await floatOpen();
    await page.click('#ac-float [data-act="save"]', { timeout: 5000 });
    await page.waitForTimeout(1500);
  };

  const reloadBody = async () => {
    const frame = page.frames().find((f) => /\/nanping\/teaInfo\//.test(f.url()));
    if (!frame) throw new Error('未找到正文 iframe frame（/nanping/teaInfo/）');
    await frame.evaluate(() => location.reload()).catch(() => {});
    await page.waitForTimeout(1200);
    await body().locator(PANE).first().waitFor({ state: 'visible', timeout: 45000 });
    await page.waitForTimeout(2500); // 等接口返回与渲染稳定
  };

  // ---------------------------------------------------------------- 登录（合成异常之前必须拿到真实会话）
  await step('B1. 登录（真实会话）', async () => {
    const { user, pass } = readCredentials();
    await page.waitForURL(/\/nanping\/login\//, { timeout: 45000 });
    const userInput = page.locator('input[placeholder="用户名"]').first();
    const passInput = page.locator('input[placeholder="密码"]').first();
    await userInput.waitFor({ state: 'visible', timeout: 20000 });
    // 与 Run A 同因修复：等 Vue 接管输入框后再填，否则值会被页面重置。
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(2000);
    await userInput.click();
    await userInput.fill(user);
    await passInput.click();
    await passInput.fill(pass);
    if ((await userInput.inputValue()) !== user) throw new Error('用户名回填校验失败（输入被页面重置）');
    if ((await passInput.inputValue()).length !== pass.length) throw new Error('密码回填长度不符（输入被页面重置）');
    await clickFirstVisible(
      [
        page.getByRole('button', { name: /登\s*录/ }),
        page.locator('.ant-btn:has-text("登 录")'),
        page.locator('.login-btn'),
        page.locator('button:has-text("登 录")'),
        page.locator('a:has-text("登 录")'),
        page.getByText(/登\s*录/),
      ],
      10000,
    );
    try {
      await page.locator('body').filter({ hasText: /退出/ }).first().waitFor({ state: 'visible', timeout: 30000 });
    } catch (_) {
      const txt = (await page.locator('body').innerText().catch(() => '')) || '';
      const hint = (txt.match(/(用户名|密码|错误|失败|必填|不能为空)[^\n]{0,40}/) || [''])[0];
      throw new Error('登录后未出现“退出”标志' + (hint ? '，页面提示=' + hint.slice(0, 60) : ''));
    }
    const hasFrame = (await page.locator(TEA_FRAME).count()) > 0;
    const hasMenu = (await page.locator('.menu-item', { hasText: '茶叶气象' }).count()) > 0;
    console.log('[jcyb-b] 登录完成：iframe=' + hasFrame + ' 系统菜单=' + hasMenu);
  });

  await step('B1b. 进入“茶叶气象”菜单（登录后系统选择）', async () => {
    if ((await page.locator(TEA_FRAME).count()) > 0) {
      console.log('[jcyb-b] 登录后已直接进入 head，无需系统选择');
    } else {
      await clickFirstVisible(
        [
          page.locator('.menu-item', { hasText: '茶叶气象' }),
          page.getByText('茶叶气象', { exact: true }),
        ],
        15000,
      );
      await page.waitForSelector(TEA_FRAME, { timeout: 60000 });
    }
    await body().locator(PANE).first().waitFor({ state: 'visible', timeout: 60000 });
  });

  // ---------------------------------------------------------------- 学习真实成功包络（只看形状）
  const templates = { atmo: null, nafp: null, prod: null };
  const learn = (res) => {
    const u = res.url();
    let key = null;
    if (u.includes('/surf/atmo/api')) key = 'atmo';
    else if (u.includes('/nafp/common/api')) key = 'nafp';
    else if (u.includes('/prod/managesystem/api')) key = 'prod';
    if (!key || templates[key]) return;
    void jsonEnvelope(res).then((env) => {
      if (env && !templates[key]) {
        templates[key] = env;
        console.log('[jcyb-b] 已学习 ' + key + ' 真实包络形状：keys=' + Object.keys(env).join(','));
      }
    });
  };
  page.on('response', learn);

  await step('B2. 学习真实响应包络（10s 观察窗）', async () => {
    await reloadBody();
    await page.waitForTimeout(10000);
    const got = Object.keys(templates).filter((k) => templates[k]);
    console.log('[jcyb-b] 已学习族=' + (got.length ? got.join(',') : 'none'));
    if (!got.length) throw new Error('10s 内未观察到可解析的 JSON 包络（回退默认包络继续）');
  });
  page.off('response', learn);

  // ---------------------------------------------------------------- 合成状态机
  let state = 'pass';
  const hits = { atmo: 0, nafp: 0, prod: 0 };
  const served = [];
  const allServed = [];
  const record = (rec) => { served.push(rec); allServed.push(rec); };

  const familyOf = (u) => {
    if (u.includes('/surf/atmo/api')) return 'atmo';
    if (u.includes('/nafp/common/api')) return 'nafp';
    if (u.includes('/prod/managesystem/api')) return 'prod';
    return null;
  };

  const handler = async (route) => {
    const fam = familyOf(route.request().url());
    if (state === 'pass' || !fam) return route.continue();
    hits[fam] += 1;
    const tpl = templates[fam] || {};
    const funname = (() => {
      try {
        const u = new URL(route.request().url());
        return u.searchParams.get('funname') || u.pathname;
      } catch (_) {
        return 'unknown';
      }
    })();
    if (state === 'empty') {
      const env = {
        code: tpl.code || 'ms_000000',
        msg: tpl.msg || '',
        requestTime: tpl.requestTime || '',
        responseTime: tpl.responseTime || '',
        costTime: tpl.costTime || 0,
        data: emptyData(tpl.data === undefined ? {} : tpl.data),
      };
      record({ state, family: fam, funname, mode: 'empty' });
      return route.fulfill({ status: 200, contentType: 'application/json;charset=UTF-8', body: JSON.stringify(env) });
    }
    if (state === 'error') {
      const env = {
        code: 'ms_999999',
        msg: 'SYNTHETIC ERROR',
        requestTime: tpl.requestTime || '',
        responseTime: tpl.responseTime || '',
        costTime: 0,
        data: {},
      };
      record({ state, family: fam, funname, mode: 'error' });
      return route.fulfill({ status: 200, contentType: 'application/json;charset=UTF-8', body: JSON.stringify(env) });
    }
    if (state === 'timeout') {
      record({ state, family: fam, funname, mode: 'abort-timedout' });
      return route.abort('timedout');
    }
    return route.continue();
  };

  for (const p of API_PATTERNS) await page.route(p, handler);

  const runState = async (name, next, note, waitMs) => {
    await step(name, async () => {
      served.length = 0;
      state = next;
      console.log('[jcyb-b] 注入状态=' + next);
      await reloadBody();
      await page.waitForTimeout(waitMs || 3000);
      await addNote(note);
      await manualSave();
      const fam = { atmo: hits.atmo, nafp: hits.nafp, prod: hits.prod };
      console.log('[jcyb-b] 状态=' + next + ' 命中=' + JSON.stringify(fam) + ' served=' + JSON.stringify(served.slice(0, 12)));
      if (!served.length) throw new Error('注入状态未命中任何接口（路由未生效）');
    });
  };

  await runState(
    'B3. 空数据（空 rows/datas/fieldValues）',
    'empty',
    'SYNTHETIC 空数据：surf/atmo、nafp/common、prod/managesystem 三族接口返回空 rows/datas/fieldValues；仅用于异常态取样',
    4000,
  );

  await runState(
    'B4. 接口错误（ms_999999 / SYNTHETIC ERROR）',
    'error',
    'SYNTHETIC 接口错误：三族接口统一返回 {code:"ms_999999",msg:"SYNTHETIC ERROR",data:{}}；仅用于异常态取样',
    4000,
  );

  await runState(
    'B5. 超时/中断（route.abort timedout）',
    'timeout',
    'SYNTHETIC 超时中断：三族接口 route.abort("timedout")，页面停留在加载/占位态；仅用于异常态取样',
    6000,
  );

  // 恢复真实流量，并确认页面可回到正常态（不影响 Run A 的基线，只是收尾自检）。
  await step('B6. 解除注入并回到真实流量', async () => {
    state = 'pass';
    for (const p of API_PATTERNS) await page.unroute(p, handler);
    await reloadBody();
    await page.waitForTimeout(2000);
    await addNote('SYNTHETIC run B 结束：已解除路由注入，恢复真实流量');
  });

  console.log('[jcyb-b] 驱动结束：steps=' + results.length + ' failed=' + results.filter((r) => !r.ok).length);
  console.log('[jcyb-b] 注入明细=' + JSON.stringify(allServed));
  console.log('[jcyb-b] 结果=' + JSON.stringify(results));
};
