/**
 * walkthrough/jcyb-driver.js — JCYB「监测预报」正常基线走查驱动（Run A）
 *
 * 定位：**站点专用脚手架**，不是框架代码。目标站的选择器、登录形态、iframe 假设只能出现在这里，
 * 不得进入 `src/`。契约与 `fixture/demo-driver.js` 一致：
 *   module.exports = async function (page, d) {}
 *   - `page` 是已导航到 `d.url` 的 Playwright Page；
 *   - `d = { url, stopMode }`；驱动不负责结束，由采集子进程按 `--demo-stop float` 统一 finalize。
 *
 * 凭据：只从环境变量 `JCYB_USER` / `JCYB_PASS` 读取，不落盘、不打印、不写入日志或备注。
 * 目标站密码框只接受 12 位；末尾中文句号是会话输入的句读，不属于密码，这里剔除。
 *
 * 走查编号对齐 Wayfinder 票 #53 的「Run A 编号走查」1–10 步；每一步用 step() 包装，
 * 失败只记录不中断（8 个茶园全部要“尝试”点击）。
 */
'use strict';

/** 8 个茶园/站点的固定走查顺序（对齐 #53）。 */
const GARDENS = [
  '武夷山国家气候观象台茶园',
  '南源岭仙茗茶园',
  '九龙窠茶园',
  '武夷学院实验茶园',
  '母树大红袍',
  '燕子窠生态茶园',
  '武夷星后山茶园',
  '大安监测站',
];
const DEFAULT_GARDEN = GARDENS[0];
const RISK_GARDENS = [DEFAULT_GARDEN, '燕子窠生态茶园'];

const TEA_FRAME = 'iframe.myIframe';
const PANE = '.teaInfo-Pane';
const HEAD_BOX = '.teaInfo-Pane .head-box';
const DOTS = '.map-dot .bottom';
const HOUR_SCROLL = '.mel-scrollbar.weather-scrollbar .mel-scrollbar__wrap';

/** 仅取长度信息用于日志，绝不回显凭据本身。 */
function readCredentials() {
  const user = String(process.env.JCYB_USER || '').trim();
  let pass = String(process.env.JCYB_PASS || '').trim();
  while (pass.endsWith('。')) pass = pass.slice(0, -1).trim();
  pass = pass.replace(/[。．]+$/, '').trim();
  if (!user || !pass) {
    throw new Error('缺少环境变量 JCYB_USER / JCYB_PASS（驱动不会回显其值）');
  }
  if (pass.length > 12) {
    // 密码框上限 12 位；超出时只记录长度，不记录内容。
    console.log('[jcyb] ! 密码长度 ' + pass.length + ' > 12，按输入框上限截取前 12 位');
    pass = pass.slice(0, 12);
  }
  console.log('[jcyb] 凭据已从环境变量读取：userLen=' + user.length + ' passLen=' + pass.length);
  return { user, pass };
}

module.exports = async function jcybDriver(page, d) {
  const results = [];
  const skip = (name, reason) => {
    results.push({ step: name, ok: true, skipped: true, reason });
    console.log('[jcyb] – skipped ' + name + ' → ' + reason);
  };

  const step = async (name, fn) => {
    try {
      await fn();
      if (!results.some((r) => r.step === name && r.skipped)) {
        results.push({ step: name, ok: true });
        console.log('[jcyb] ✓ ' + name);
      }
    } catch (e) {
      const msg = String((e && e.message) || e).split('\n')[0];
      results.push({ step: name, ok: false, error: msg.slice(0, 300) });
      console.log('[jcyb] ✗ ' + name + ' → ' + msg.slice(0, 200));
    }
  };

  // 正文 iframe 的 locator 工厂（每次调用都重新解析 frame，避免 reload 后持有旧 Frame）。
  const body = () => page.frameLocator(TEA_FRAME);

  /** 在可见候选中点第一个；候选都是 locator。 */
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

  /** 在 iframe 内找“命中测试属于该控件”的点并真实点击；buttons/labels 常被自己的子节点或相邻层遮住中心点。 */
  const clickInFrame = async (locator) => {
    const frameBox = await page.locator(TEA_FRAME).first().boundingBox();
    const off = frameBox ? { x: frameBox.x, y: frameBox.y } : { x: 0, y: 0 };
    const pt = await locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      for (let fx = 0.05; fx <= 0.9501; fx += 0.05) {
        for (let fy = 0.1; fy <= 0.9001; fy += 0.1) {
          const x = r.x + r.width * fx;
          const y = r.y + r.height * fy;
          const t = document.elementFromPoint(x, y);
          if (t && (t === el || el.contains(t))) return { x, y };
        }
      }
      return null;
    });
    if (!pt) throw new Error('控件被遮挡，找不到可点击点');
    await page.mouse.click(off.x + pt.x, off.y + pt.y);
  };

  /** 候选按优先级找第一个可见的，再走 clickInFrame。 */
  const clickFrameFirst = async (candidates) => {
    for (const loc of candidates) {
      if ((await loc.count()) === 0) continue;
      const first = loc.first();
      if (!(await first.isVisible().catch(() => false))) continue;
      await clickInFrame(first);
      return;
    }
    throw new Error('未找到可点击目标');
  };

  const waitGardenActive = async (name, timeout) => {
    const fl = body();
    const head = fl.locator(HEAD_BOX).filter({ hasText: name });
    try {
      await head.first().waitFor({ state: 'visible', timeout: timeout || 15000 });
    } catch (e) {
      const cur = (await fl.locator(HEAD_BOX).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
      throw new Error('head-box 未切到目标，实际=' + cur.slice(0, 40) + '（目标=' + name + '）');
    }
    const txt = (await head.first().innerText()).replace(/\s+/g, ' ').trim();
    if (!txt.includes(name)) throw new Error('head-box 未包含目标名称，实际=' + txt.slice(0, 60));
  };

  const clickGarden = async (name) => {
    // 实测（2026-10-20）：8 个标记在默认缩放下互相重叠，force 点击“元素中心”会落到上层另一个标签。
    // 因此先在该 .map-dot 容器内找一个“命中测试确实属于本标记”的点，再用真实鼠标点击（isTrusted=true）。
    // 地图切换站点有飞行动画，点击点可能在动画中移位：最多换 3 个命中点定位，每次点击后核对 head-box。
    const frameBox = await page.locator(TEA_FRAME).first().boundingBox();
    const off = frameBox ? { x: frameBox.x, y: frameBox.y } : { x: 0, y: 0 };
    let lastErr = null;
    const tried = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await page.waitForTimeout(900);
      const pt = await body()
        .locator('body')
        .evaluate((_el, payload) => {
          const { target, tried } = payload;
          const dots = Array.from(document.querySelectorAll('.map-dot'));
          const scan = (el, tried) => {
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return null;
            for (let fx = 0; fx <= 1.0001; fx += 0.05) {
              for (let fy = 0; fy <= 1.0001; fy += 0.05) {
                const x = r.x + r.width * fx;
                const y = r.y + r.height * fy;
                if (tried.some((p) => Math.abs(p.x - x) < 6 && Math.abs(p.y - y) < 6)) continue;
                const t = document.elementFromPoint(x, y);
                if (t && (t === el || el.contains(t))) return { x, y };
              }
            }
            return null;
          };
          for (const d of dots) {
            const label = d.querySelector('.bottom');
            if (!label || (label.textContent || '').trim() !== target) continue;
            // 优先点文字标签本身（站点把切换 handler 绑在标签/容器上，label 命中更接近用户行为）；
            // 标签被完全遮住时才退回整个 marker 容器。
            const onLabel = scan(label, tried);
            if (onLabel) return onLabel;
            const onDot = scan(d, tried);
            if (onDot) return onDot;
          }
          return null;
        }, { target: name, tried });
      if (!pt) break;
      tried.push(pt);
      await page.mouse.click(off.x + pt.x, off.y + pt.y);
      try {
        await waitGardenActive(name, attempt === 2 ? 8000 : 5000);
        if (attempt > 0) console.log('[jcyb] ! 标记点击第 ' + (attempt + 1) + ' 个命中点才生效：' + name);
        return;
      } catch (e) {
        lastErr = e;
        console.log('[jcyb] ! 点击未命中目标，换点再试（' + (attempt + 1) + '/3）：' + name);
      }
    }
    throw lastErr || new Error('地图标记未找到可点击点：' + name);
  };

  const addNote = async (text) => {
    const panelOpen = await page.evaluate(() => {
      const p = document.querySelector('#ac-float .ac-panel');
      return !!(p && p.style && p.style.display === 'block');
    });
    if (!panelOpen) await page.click('#ac-float .ac-tab', { timeout: 5000 });
    await page.click('#ac-float [data-act="note"]', { timeout: 5000 });
    await page.fill('#ac-float textarea', text);
    await page.click('#ac-float .ac-ok', { timeout: 5000 });
    await page.waitForTimeout(300);
  };

  // ---------------------------------------------------------------- 1) 打开并登录
  await step('1. 打开目标页并登录', async () => {
    const { user, pass } = readCredentials();
    await page.waitForURL(/\/nanping\/login\//, { timeout: 45000 });
    const userInput = page.locator('input[placeholder="用户名"]').first();
    const passInput = page.locator('input[placeholder="密码"]').first();
    await userInput.waitFor({ state: 'visible', timeout: 20000 });
    // 关键时序：登录页是 Vue 挂载后接管输入框。过早 fill 会写进未绑定的 DOM，随后被页面重置为空
    // （实测 2026-10-20：采集器 run 里两个框都为空，独立探针因多等了 2.5s 才正常）。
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
    // 登录成功的页面标志：页头出现“退出”（未登录时只有输入框与“登录”）。
    try {
      await page.locator('body').filter({ hasText: /退出/ }).first().waitFor({ state: 'visible', timeout: 30000 });
    } catch (_) {
      const body = (await page.locator('body').innerText().catch(() => '')) || '';
      const hint = (body.match(/(用户名|密码|错误|失败|必填|不能为空)[^\n]{0,40}/) || [''])[0];
      throw new Error('登录后未出现“退出”标志' + (hint ? '，页面提示=' + hint.slice(0, 60) : ''));
    }
    const hasFrame = (await page.locator(TEA_FRAME).count()) > 0;
    const hasMenu = (await page.locator('.menu-item', { hasText: '茶叶气象' }).count()) > 0;
    console.log('[jcyb] 登录完成：iframe=' + hasFrame + ' 系统菜单=' + hasMenu);
  });

  // 站点形态（实测 2026-10-20）：登录后停在 /nanping/login/ 的系统选择页，需点“茶叶气象”才进入 head 壳。
  await step('1b. 进入“茶叶气象”菜单（登录后系统选择）', async () => {
    if ((await page.locator(TEA_FRAME).count()) > 0) {
      console.log('[jcyb] 登录后已直接进入 head，无需系统选择');
      return;
    }
    await clickFirstVisible(
      [
        page.locator('.menu-item', { hasText: '茶叶气象' }),
        page.getByText('茶叶气象', { exact: true }),
      ],
      15000,
    );
    await page.waitForSelector(TEA_FRAME, { timeout: 60000 });
    console.log('[jcyb] 已进入茶叶气象，出现 ' + TEA_FRAME);
  });

  // ---------------------------------------------------------------- 2) 正文就绪 + 8 标记
  await step('2. 等待正文 .teaInfo-Pane 就绪', async () => {
    await body().locator(PANE).first().waitFor({ state: 'visible', timeout: 60000 });
    const inner = page.frameLocator(TEA_FRAME).locator('body');
    await inner.waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});
  });

  await step('2b. 校验 8 个茶园标记（去重后 8，DOM 节点 16=两层各一份）', async () => {
    await body().locator(DOTS).first().waitFor({ state: 'attached', timeout: 30000 });
    // 地图标记是异步渲染的：先等至少 8 个标记获得非零布局盒，再点数。
    let visible = 0;
    for (let i = 0; i < 60; i++) {
      visible = await body().locator(DOTS).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width > 0).length);
      if (visible >= 8) break;
      await page.waitForTimeout(500);
    }
    const dots = body().locator(DOTS);
    const total = await dots.count();
    const names = (await dots.allInnerTexts()).map((s) => s.replace(/\s+/g, '').trim()).filter(Boolean);
    const unique = Array.from(new Set(names));
    const missing = GARDENS.filter((g) => !unique.includes(g));
    console.log('[jcyb] 标记节点=' + total + ' 可见=' + visible + ' 唯一名称=' + unique.length + ' 缺失=' + JSON.stringify(missing));
    if (unique.length !== 8 || missing.length) {
      throw new Error('唯一茶园名称=' + unique.length + ' 缺失=' + missing.join('/'));
    }
  });

  // ---------------------------------------------------------------- 3) 默认态
  await step('3. 记录默认茶园态：' + DEFAULT_GARDEN, async () => {
    await waitGardenActive(DEFAULT_GARDEN, 20000);
    const paneText = (await body().locator(PANE).first().innerText()).replace(/\s+/g, ' ').slice(0, 120);
    console.log('[jcyb] 默认态摘要=' + paneText);
  });

  // ---------------------------------------------------------------- 4) 8 个茶园逐个点击
  for (let i = 0; i < GARDENS.length; i++) {
    const name = GARDENS[i];
    await step('4.' + (i + 1) + ' 切换茶园：' + name, async () => {
      await clickGarden(name);
      await page.waitForTimeout(1200); // 等接口返回与页面稳定，交给采集器自然快照
    });
  }

  // ---------------------------------------------------------------- 5) 风险防范指南
  for (const name of RISK_GARDENS) {
    const stepName = '5. 风险防范指南：' + name;
    await step(stepName, async () => {
      await clickGarden(name);
      const fl = body();
      const guide = fl.getByText('风险防范指南', { exact: false });
      if ((await guide.count()) === 0) {
        skip(stepName, '页面无“风险防范指南”入口');
        return;
      }
      await clickFrameFirst([
        fl.locator('button:has-text("风险防范指南")'),
        fl.locator('.ant-btn:has-text("风险防范指南")'),
        guide,
      ]);
      await page.waitForTimeout(1500);
      await addNote('JCYB-A 已打开风险防范指南：' + name);
      // 关闭弹层：优先关闭按钮/Escape，避免遮挡后续动作；关不掉也记录继续。
      const closed = await page
        .evaluate(() => {
          const el = document.querySelector('.ant-modal-close, .close, .el-dialog__close');
          if (el) { el.click(); return true; }
          return false;
        })
        .catch(() => false);
      if (!closed) await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(800);
    });
  }

  // ---------------------------------------------------------------- 6) 区域切换
  await step('6. 区域切换：南平市 → 武夷山 → 南平市', async () => {
    for (const region of ['南平市', '武夷山', '南平市']) {
      const fl = body();
      const item = fl.locator('.control-box .item').filter({ hasText: region });
      if ((await item.count()) === 0) throw new Error('区域控件未找到：' + region);
      await clickFrameFirst([item]);
      await page.waitForTimeout(1500);
      console.log('[jcyb] 区域已切到 ' + region);
    }
  });

  // ---------------------------------------------------------------- 7) 图层
  await step('7.1 雷达开', async () => {
    await clickFrameFirst([
      body().getByRole('button', { name: /雷达/ }),
      body().locator('button:has-text("雷达")'),
      body().getByText('雷达', { exact: true }),
    ]);
    await page.waitForTimeout(1800);
  });
  await step('7.2 雷达关', async () => {
    await clickFrameFirst([
      body().getByRole('button', { name: /雷达/ }),
      body().locator('button:has-text("雷达")'),
      body().getByText('雷达', { exact: true }),
    ]);
    await page.waitForTimeout(1200);
  });

  await step('7.3 展开网格预报', async () => {
    // 实测：网格预报默认就是展开态（content 高度 127px），再点一次会收起，导致后续图层按钮被裁掉。
    const open = await body().locator('body').evaluate(() => {
      const menus = Array.from(document.querySelectorAll('.vc-eleMenu'));
      const m = menus.find((x) => {
        const t = x.querySelector('.labelBox .text');
        return t && (t.textContent || '').trim() === '网格预报';
      });
      const c = m && m.querySelector('.eleMenu-content');
      return !!(c && c.getBoundingClientRect().height > 0);
    });
    if (open) {
      console.log('[jcyb] 网格预报已是展开态，跳过点击（避免收起）');
      return;
    }
    await clickFrameFirst([
      body().getByRole('button', { name: /网格预报/ }),
      body().locator('button:has-text("网格预报")'),
      body().getByText('网格预报', { exact: true }),
    ]);
    await page.waitForTimeout(1000);
  });
  for (const layer of ['累计降水', '高温', '低温', '风', '湿度']) {
    await step('7.4 网格图层：' + layer, async () => {
      const btn = body().locator('button').filter({ hasText: new RegExp('^\\s*' + layer + '\\s*$') });
      await clickFrameFirst([btn]);
      await page.waitForTimeout(700);
      // 默认选中的图层（累计降水）点击后会取消选中；再点一次恢复选中，保持“逐项切换”的走查语义。
      const clsAfter = (await btn.first().getAttribute('class')) || '';
      if (!/ant-btn-primary/.test(clsAfter)) {
        await clickFrameFirst([btn]);
        console.log('[jcyb] 图层 ' + layer + ' 原为选中态，点击后关闭，已再点一次恢复');
        await page.waitForTimeout(700);
      }
      await page.waitForTimeout(1200);
    });
  }

  for (const base of ['影像图', '地形图']) {
    await step('7.5 底图：' + base, async () => {
      const label = body().locator('label.ant-radio-wrapper:has-text("' + base + '")');
      if ((await label.count()) === 0) throw new Error('label.ant-radio-wrapper 未找到：' + base);
      // 实测：底图单选标签整块被地图 canvas 覆盖（命中测试落在 .leaflet-gl-layer），指针点击不可达。
      // 用键盘激活：聚焦原生 radio 后 Space —— 事件仍由用户输入产生（isTrusted=true），可被采集器记录。
      const input = label.first().locator('input');
      await input.focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(900);
      if (!(await input.isChecked())) throw new Error('键盘激活后单选未选中：' + base);
      console.log('[jcyb] 底图已切到 ' + base + '（键盘激活，标签被地图 canvas 遮挡）');
      await page.waitForTimeout(900);
    });
  }

  await step('7.6 图例展开', async () => {
    await clickFrameFirst([
      body().getByRole('button', { name: '例' }),
      body().locator('button:has-text("例")'),
      body().getByText('例', { exact: true }),
    ]);
    await page.waitForTimeout(1000);
  });
  await step('7.7 图例收起', async () => {
    await clickFrameFirst([
      body().getByRole('button', { name: '例' }),
      body().locator('button:has-text("例")'),
      body().getByText('例', { exact: true }),
    ]);
    await page.waitForTimeout(800);
  });

  // ---------------------------------------------------------------- 8) 逐小时表横向滚动
  await step('8.1 逐小时表横向滚到最右', async () => {
    const wrap = body().locator(HOUR_SCROLL).first();
    await wrap.waitFor({ state: 'visible', timeout: 10000 });
    const box = await wrap.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    if (!(box.scrollWidth > box.clientWidth)) {
      throw new Error('表格不可横向滚动：scrollWidth=' + box.scrollWidth + ' clientWidth=' + box.clientWidth);
    }
    await wrap.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    await page.waitForTimeout(1200);
    const left = await wrap.evaluate((el) => el.scrollLeft);
    console.log('[jcyb] scrollLeft(right)=' + left + ' / ' + (box.scrollWidth - box.clientWidth));
  });
  await step('8.2 逐小时表横向回到最左', async () => {
    const wrap = body().locator(HOUR_SCROLL).first();
    await wrap.evaluate((el) => { el.scrollLeft = 0; });
    await page.waitForTimeout(1200);
    const left = await wrap.evaluate((el) => el.scrollLeft);
    console.log('[jcyb] scrollLeft(left)=' + left);
  });

  // ---------------------------------------------------------------- 9) 回到默认茶园
  await step('9. 回到默认茶园：' + DEFAULT_GARDEN, async () => {
    await clickGarden(DEFAULT_GARDEN);
    await page.waitForTimeout(1500);
    await addNote('JCYB-A 走查结束：已回到默认茶园 ' + DEFAULT_GARDEN);
  });

  // ---------------------------------------------------------------- 10) 收尾交给采集器
  const failed = results.filter((r) => !r.ok);
  console.log('[jcyb] 驱动结束：steps=' + results.length + ' failed=' + failed.length +
    ' skipped=' + results.filter((r) => r.skipped).length);
  console.log('[jcyb] 结果=' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop float 处理（这里不调用任何框架 API）。
};
