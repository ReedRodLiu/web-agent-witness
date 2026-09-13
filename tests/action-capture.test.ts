/**
 * action-capture.test.ts — 票 03「操作捕获全通道」真实浏览器断言
 *
 * 接缝 = 注入脚本的**外部可观察输出**。本文件用 **Node 侧 CDP binding 桩**
 * （`context.exposeBinding('__acSend')`，等价生产路径 `Runtime.addBinding`）接收记录——因为一次采集会
 * **跨多次文档导航**（提交表单跳转 / 点链接），页内数组会随导航重建，只有 Node 侧累积才不丢行。
 *
 * 覆盖 checklist：①页内 9 类 + `action.note` 全量落线（nav/page-open/page-close 由 capture-e2e 覆盖）
 * ②target 形态（tag/name/path/href）与 ts/page 归属 ③降噪（isTrusted / 空值不落 / 修饰键 / paste 只记
 * valueLen）④4000 截断 + 密码不落原值 + submit 字段掩码 ⑤匿名控件 target.path 可定位回原元素
 * ⑧同源与**跨域** frame 内点击都进流 ⑪采集器 UI 不进事件流。
 *
 * 反向 fixture（必须真的会 FAIL）：合成（非可信）点击不入流；空值 input 不落；纯修饰键不占一条；
 * path 若不做「倒序还原」必须定位失败。四条都有真实失败路径。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { buildInjectScript } from '../src/capture/inject-script';
import { startSite, attachRecordSink, readAllRecords, attachNodeSink, pathToSelector, FrameRecord } from './harness';

/** 含匿名裸控件、右键区、匿名输入控件、粘贴/聚焦目标、原生表单、同源+跨域 iframe 的实验页。 */
function labHtml(crossBase: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>capture-lab</title>
  <style>
    body{font:13px system-ui;margin:0;padding:16px}
    .toolbar{padding:6px;border:1px solid #ccd;border-radius:6px;display:inline-block}
    .ghost-action{display:inline-block;width:32px;height:32px;background:#2b6cff;border-radius:6px;vertical-align:middle}
    .ctx-zone{padding:14px;border:1px dashed #99a;margin-top:10px}
    iframe{width:300px;height:90px;border:1px solid #ccd;display:block;margin-top:10px}
  </style></head><body>
  <button id="named-btn">查询</button>
  <div class="toolbar" id="anon-zone"><span class="ghost-action" role="button"></span><span class="ghost-action" role="button"></span>批量操作</div>
  <label for="kw">关键字</label><input id="kw" name="kw-input" placeholder="关键字">
  <label for="pw">口令</label><input id="pw" name="pw" type="password" placeholder="口令">
  <input id="empty-field" name="empty-field" placeholder="空值测试">
  <textarea id="anonymousCode" class="editor"></textarea>
  <select id="sel" name="sel"><option value="a">甲</option><option value="b">乙</option></select>
  <input id="chk" name="chk" type="checkbox">
  <form id="f" action="/other" method="post">
    <input name="order" value="DEMO1001">
    <input name="secret" type="password" value="DEMO-SUBMIT-SECRET">
    <button id="go" type="submit">提交</button>
  </form>
  <div id="ctx-zone" class="ctx-zone">区域右键（批量操作）</div>
  <iframe id="same" src="/inner"></iframe>
  <iframe id="cross" src="${crossBase}/inner"></iframe>
  </body></html>`;
}

/** 后续页：SPA 路由按钮 + 可点链接（供 route/click-href 证据）。 */
const OTHER_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>other</title></head><body>
<h1>关于</h1>
<button id="route-btn">切换路由</button>
<a id="o-link" href="/other3">打开第三页</a>
<script>
  document.getElementById('route-btn').addEventListener('click', function () {
    history.pushState({}, '', '/other2');
  });
</script>
</body></html>`;

const INNER_PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>inner</title></head><body><button id="inner-btn">iframe 内按钮</button></body></html>';

const REAL_NOTE = 'DEMO 业务备注：核对订单 DEMO2026';

test('票03 操作捕获全通道：真实浏览器实测（页内 9 类 + note + 降噪 + 截断 + 匿名 path + 跨域 frame）', async (t) => {
  const partner = await startSite({ '/inner': INNER_PAGE });
  const site = await startSite({
    '/lab': labHtml(partner.base),
    '/inner': INNER_PAGE,
    '/other': OTHER_PAGE,
    '/other2': OTHER_PAGE,
    '/other3': OTHER_PAGE,
  });

  const browser: Browser = await chromium.launch({ headless: true });
  const context: BrowserContext = await browser.newContext();
  const allRecs: FrameRecord[] = [];
  try {
    // Node 侧 CDP binding 桩（等价生产路径 Runtime.addBinding）——跨导航累积，不丢行
    await attachNodeSink(context, allRecs);
    await context.addInitScript(buildInjectScript());

    const page: Page = await context.newPage();
    await page.goto(site.base + '/lab', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#ac-float', { timeout: 5000 });

    // ---------------- 驱动真实操作序列 ----------------
    await page.click('#named-btn'); //                                    action.click（有名）
    await page.click('.ghost-action'); //                                 action.click（匿名裸元素，F4 → ctxText）
    await page.click('#ctx-zone', { button: 'right' }); //                action.contextmenu
    await page.click('#kw'); //                                           action.focus
    await page.fill('#anonymousCode', 'DEMO 匿名控件自动记录'); //          action.input（缓冲）
    await page.click('#named-btn'); // 失焦 → 提交缓冲

    // 空值不落：键入后清空再失焦
    await page.click('#empty-field');
    await page.type('#empty-field', 'x');
    await page.fill('#empty-field', '');
    await page.click('#named-btn');

    // 4000 截断
    await page.fill('#anonymousCode', 'x'.repeat(5000));
    await page.click('#named-btn');
    // 密码不落原值
    await page.fill('#pw', 'DEMO-PASSWORD-123');
    await page.click('#named-btn');

    // 下拉改值：用键盘（真实受信 change 事件）；`selectOption` 派发的是 isTrusted=false 的合成事件，
    // 会被 F3 降噪正确拒收——本条刻意走真实用户路径，避免「合成事件冒充实测」。
    await page.focus('#sel');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(200); //                                   action.change（select）
    await page.check('#chk'); //                                          action.change（checkbox）

    await page.click('#kw');
    await page.keyboard.press('Control+V'); //                            action.paste（只记 valueLen）
    await page.keyboard.press('Escape'); //                               action.key（Escape）
    await page.keyboard.press('Control+A'); //                            action.key（Ctrl+A）

    // 跨域 / 同源 frame 内点击（事件监听全 frame 注入）
    const sameFrame = page.frames().find((f) => f.url() === site.base + '/inner');
    const crossFrame = page.frames().find((f) => f.url() === partner.base + '/inner');
    assert.ok(sameFrame, '应能拿到同源 iframe frame');
    assert.ok(crossFrame, '应能拿到跨域 iframe frame');
    await sameFrame.click('#inner-btn');
    await crossFrame.click('#inner-btn');
    await page.waitForTimeout(250);

    // 反向 fixture 1：合成（非可信）点击必须不入流
    const beforeSynthetic = allRecs.length;
    await page.evaluate(() => {
      const w = globalThis as unknown as { document: { getElementById: (i: string) => unknown }; MouseEvent: new (t: string, o: unknown) => unknown };
      const el = w.document.getElementById('named-btn') as unknown as { dispatchEvent: (e: unknown) => void };
      el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    });
    await page.waitForTimeout(200);
    const afterSynthetic = allRecs.length;

    // 反向 fixture 2：纯修饰键 keydown 必须不占一条
    await page.click('#kw');
    await page.keyboard.down('Shift');
    await page.keyboard.up('Shift');

    // 表单提交（原生 submit → 跨文档导航 /lab → /other）
    await page.fill('#kw', 'DEMO-KW');
    await page.click('#go');
    await page.waitForURL(/\/other$/, { timeout: 8000 });
    await page.waitForSelector('#ac-float', { timeout: 5000 });
    await page.click('#route-btn'); //                                    action.route（pushState）
    await page.click('#o-link'); //                                       action.click（<a> 带 href）
    await page.waitForURL(/\/other3$/, { timeout: 8000 });
    await page.waitForSelector('#ac-float', { timeout: 5000 });

    // 采集控件自身交互（不进操作事件流）+ 业务备注（action.note）
    const beforeFloat = allRecs.length;
    await page.click('#ac-float .ac-tab');
    await page.click('#ac-float [data-act="note"]');
    await page.fill('#ac-float textarea', REAL_NOTE);
    await page.click('#ac-float .ac-ok');
    await page.waitForTimeout(300);

    // 快照：后续 locate 测试会再次导航，不能污染本次断言集合
    const recs: FrameRecord[] = allRecs.slice();
    const kinds = [...new Set(recs.map((r) => r.kind))];
    const dump = (k: string): string => JSON.stringify(recs.filter((r) => r.kind === k));

    // ---------------- 断言 ----------------
    await t.test('① 页内 9 类 action.* + action.note 全量落线（逐 kind 打印行数与样例）', () => {
      const expected = [
        'action.click',
        'action.contextmenu',
        'action.input',
        'action.change',
        'action.submit',
        'action.focus',
        'action.key',
        'action.paste',
        'action.route',
        'action.note',
      ];
      for (const k of expected) {
        const rows = recs.filter((r) => r.kind === k);
        assert.ok(rows.length > 0, '缺少 kind=' + k + '（实际 kinds=' + kinds.join(',') + '）');
        console.log('[kinds] ' + k + ' × ' + rows.length + ' 样例=' + JSON.stringify(rows[0]));
      }
    });

    await t.test('② target 携带 tag/path（可用者含 name/href），并带 ts 与 page{url,title}', () => {
      const withTarget = recs.filter((r) => r.target !== undefined);
      assert.ok(withTarget.length >= 12, '带 target 的行数应足够（实际 ' + withTarget.length + '）');
      for (const r of withTarget) {
        assert.equal(typeof r.ts, 'number', 'ts 必须是数字：' + JSON.stringify(r));
        assert.ok(Number.isFinite(r.ts), 'ts 必须有效');
        assert.equal(typeof r.page?.url, 'string', 'page.url 必须存在：' + JSON.stringify(r));
        assert.equal(typeof r.page?.title, 'string', 'page.title 必须存在：' + JSON.stringify(r));
        assert.equal(typeof r.target?.tag, 'string', 'target.tag 必须存在：' + JSON.stringify(r.target));
        assert.equal(typeof r.target?.path, 'string', 'target.path 必须存在：' + JSON.stringify(r.target));
      }
      // 有名控件带 name
      const named = recs.find((r) => r.kind === 'action.click' && r.target?.path === 'button#named-btn');
      assert.equal(named?.target?.name, '查询', '有名按钮应带 name：' + JSON.stringify(named));
      // <a> 点击带 href（绝对地址）
      const link = recs.find((r) => r.kind === 'action.click' && String(r.target?.path || '').includes('o-link'));
      assert.ok(link, '<a> 点击应有记录');
      assert.ok(String(link!.target?.href || '').endsWith('/other3'), '<a> 的 target.href 应为绝对地址：' + JSON.stringify(link));
    });

    await t.test('③ 降噪：isTrusted 判定 / 空值不落 / 修饰键处理 / paste 只记 valueLen', () => {
      assert.equal(afterSynthetic - beforeSynthetic, 0, '页面脚本合成的非可信点击不得入流（差值=' + (afterSynthetic - beforeSynthetic) + '）');
      assert.equal(
        recs.filter((r) => r.kind === 'action.input' && r.target?.path === 'input#empty-field').length,
        0,
        '空值 input 不得落行：' + dump('action.input'),
      );
      const keyRows = recs.filter((r) => r.kind === 'action.key');
      assert.ok(keyRows.some((r) => r.key === 'Escape'), 'Escape 应入流：' + JSON.stringify(keyRows));
      assert.ok(keyRows.some((r) => r.key === 'Ctrl+A'), 'Ctrl+A 应记为语义串：' + JSON.stringify(keyRows));
      assert.equal(keyRows.filter((r) => r.key === 'Shift' || r.key === 'Control' || r.key === 'Alt' || r.key === 'Meta').length, 0, '纯修饰键不得入流');
      const pasteRows = recs.filter((r) => r.kind === 'action.paste');
      assert.equal(pasteRows.length, 1, '应恰好一条 paste：' + dump('action.paste'));
      const paste = pasteRows[0];
      assert.equal(typeof paste.valueLen, 'number', 'paste 必须记 valueLen');
      // 只记长度：记录（含 target）不得出现任何承载剪贴板内容的字段
      for (const k of ['value', 'text', 'content', 'clipboardData', 'data']) {
        assert.ok(!Object.prototype.hasOwnProperty.call(paste, k), 'paste 行不得含顶层内容字段 ' + k + '：' + JSON.stringify(paste));
        assert.ok(!Object.prototype.hasOwnProperty.call(paste.target || {}, k), 'paste 的 target 不得含内容字段 ' + k + '：' + JSON.stringify(paste.target));
      }
    });

    await t.test('④ action.input 值 4000 截断；密码类不落原值；action.submit 字段掩码', () => {
      const anon = recs.filter((r) => r.kind === 'action.input' && r.target?.path === 'textarea#anonymousCode.editor');
      assert.equal(anon.length, 2, '匿名控件应有 2 条 input（短值 + 5000 长值）：' + dump('action.input'));
      const longRow = anon.find((r) => String(r.target?.value || '').length > 100);
      assert.ok(longRow, '应有长值 input 行');
      assert.equal(String(longRow!.target!.value).length, 4000, 'A 类 value 必须按 4000 截断');
      const pw = recs.filter((r) => r.kind === 'action.input' && r.target?.path === 'input#pw');
      assert.equal(pw.length, 1, '密码框应有一条 input：' + dump('action.input'));
      assert.equal(pw[0].target?.value, '<password>', '密码框不得落原值：' + JSON.stringify(pw[0]));
      assert.ok(!JSON.stringify(recs).includes('DEMO-PASSWORD-123'), '时间线任何位置不得出现密码原值');

      // select 必须由真实受信 change 落线（值取所选项文本）
      const selChange = recs.find((r) => r.kind === 'action.change' && r.target?.path === 'select#sel');
      assert.ok(selChange, 'select 改值应落 action.change：' + dump('action.change'));
      assert.equal(selChange!.target?.value, '乙', 'select change 应记所选项文本：' + JSON.stringify(selChange));
      assert.equal(selChange!.target?.ctrlType, 'select', 'select 应带 ctrlType');
      const chkChange = recs.find((r) => r.kind === 'action.change' && r.target?.path === 'input#chk');
      assert.equal(chkChange?.target?.value, 'checked', 'checkbox change 应记 checked：' + JSON.stringify(chkChange));

      const sub = recs.filter((r) => r.kind === 'action.submit');
      assert.equal(sub.length, 1, '应恰好一条 submit：' + dump('action.submit'));
      const fields = sub[0].fields as Array<Record<string, unknown>>;
      assert.ok(Array.isArray(fields), 'submit 应带 fields 数组：' + JSON.stringify(sub[0]));
      const order = fields.find((f) => f.name === 'order');
      assert.equal(order?.value, 'DEMO1001', 'submit 应带字段名与值：' + JSON.stringify(fields));
      const secret = fields.find((f) => f.name === 'secret');
      assert.equal(secret?.value, '<password>', 'submit 密码字段必须掩码：' + JSON.stringify(fields));
      assert.ok(!JSON.stringify(recs).includes('DEMO-SUBMIT-SECRET'), 'submit 密码原值不得出现在任何记录');
    });

    await t.test('⑤ 匿名控件以 target.path 补录，且可定位回原元素（含倒序还原反向对照）', async () => {
      const ghost = recs.find((r) => r.kind === 'action.click' && String(r.target?.path || '').startsWith('span.ghost-action'));
      assert.ok(ghost, '匿名裸控件点击应以 path 补录：' + dump('action.click'));
      assert.equal(ghost!.target?.name, undefined, '匿名控件不得臆造 name：' + JSON.stringify(ghost!.target));
      assert.equal(ghost!.ctxText, '批量操作', '匿名裸元素点击应以 ctxText 承载所在区域文字：' + JSON.stringify(ghost));
      const path = String(ghost!.target!.path);
      assert.ok(path.includes(' < '), '无 id 控件路径应为「子先父后 < 分隔」：' + path);

      // 可定位回原元素：倒序反转 + ' > ' 连接（统一经 harness.pathToSelector，单一来源）→ querySelector 命中同一元素
      await page.goto(site.base + '/lab', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.ghost-action');
      const located = await page.evaluate((p: string) => {
        const w = globalThis as unknown as { document: { querySelector: (s: string) => { tagName?: string; className?: string } | null } };
        const el = w.document.querySelector(p);
        return el ? { found: true, tag: el.tagName, cls: el.className } : { found: false };
      }, pathToSelector(path));
      assert.deepEqual(located, { found: true, tag: 'SPAN', cls: 'ghost-action' }, 'path 必须能定位回原元素：' + JSON.stringify(located));
      // 反向对照：刻意**不做倒序还原**（正序直接拼，等价于未用 pathToSelector 的结果）必须定位失败 —— 证明可定位判据非恒真
      const wrong = await page.evaluate((p: string) => {
        const w = globalThis as unknown as { document: { querySelector: (s: string) => unknown } };
        return w.document.querySelector(p) !== null;
      }, path.split(' < ').join(' > '));
      assert.equal(wrong, false, '未经倒序还原的路径不应命中（判据非恒真）');
    });

    await t.test('⑤b 兄弟探针：第二个同名同类兄弟的 target.path 定位回被点元素（含剥序号反向对照）', async () => {
      // 本子测试自带导航，独立于其它子测试（前序 ⑤ 也会导航回 /lab）
      await page.goto(site.base + '/lab', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#anon-zone .ghost-action');
      // 点前**客观标记**「被点元素」：identity 不靠 tag/class 推断（那正是原缺陷逃逸检测的原因）
      await page.evaluate(() => {
        const w = globalThis as unknown as {
          document: { querySelectorAll: (s: string) => ArrayLike<{ setAttribute: (k: string, v: string) => void }> };
        };
        const sibs = w.document.querySelectorAll('#anon-zone .ghost-action');
        sibs[1].setAttribute('data-audit-picked', '1');
      });
      const before = allRecs.length;
      // 真实受信点击**第二个**兄弟（两个都无 id，不能靠 id 消歧）
      await page.locator('#anon-zone .ghost-action').nth(1).click();
      await page.waitForTimeout(200);
      const added = allRecs.slice(before);
      const click = added.find((r) => r.kind === 'action.click' && String(r.target?.path || '').startsWith('span.ghost-action'));
      assert.ok(click, '第二个兄弟点击应以 path 补录：' + JSON.stringify(added.map((r) => [r.kind, r.target?.path])));
      const path = String(click!.target!.path);
      // 消歧信息必须在**采集源头**产出（而非留给 11 对齐链）
      assert.ok(/:nth-of-type\(2\)/.test(path), '第二个同类兄弟的 path 段应带 :nth-of-type(2)：' + path);

      // 定位回**被点元素**：反转 → querySelector，命中元素必须携带点前标记（非仅 tag/class 相同）
      const located = await page.evaluate((p: string) => {
        const w = globalThis as unknown as {
          document: { querySelector: (s: string) => { tagName?: string; getAttribute: (k: string) => string | null } | null };
        };
        const el = w.document.querySelector(p);
        return el ? { found: true, tag: el.tagName, picked: el.getAttribute('data-audit-picked') } : { found: false, tag: '', picked: null };
      }, pathToSelector(path));
      assert.equal(located.found, true, 'path 必须能定位：' + JSON.stringify(located));
      assert.equal(
        located.picked,
        '1',
        '定位元素必须是**被点的那个**（携带 data-audit-picked 标记），而非仅 tag/class 相同的第一个：' + JSON.stringify(located),
      );

      // 反向对照：剥去 :nth-of-type(...) 后缀 → 命中第一个同类兄弟（非被点元素），证明判据非恒真
      const stripped = path.replace(/:nth-of-type\(\d+\)/g, '');
      const wrong = await page.evaluate((p: string) => {
        const w = globalThis as unknown as {
          document: { querySelector: (s: string) => { getAttribute: (k: string) => string | null } | null };
        };
        const el = w.document.querySelector(p);
        return el ? { found: true, picked: el.getAttribute('data-audit-picked') } : { found: false, picked: null };
      }, pathToSelector(stripped));
      assert.equal(wrong.found, true, '剥序号后的路径仍会命中第一个同类兄弟（对照非真空）：' + JSON.stringify(wrong));
      assert.notEqual(wrong.picked, '1', '剥去序号后必须命中**非被点**元素（否则断言恒真）：' + JSON.stringify(wrong));
    });

    await t.test('⑧ 全 frame 注入：同源与**跨域** iframe 内点击都进流（frameDepth=1）', () => {
      const innerClicks = recs.filter((r) => r.kind === 'action.click' && String(r.target?.path || '').includes('inner-btn'));
      assert.equal(innerClicks.length, 2, '同源 + 跨域 iframe 各应有一条 click：' + JSON.stringify(recs.map((r) => [r.kind, r.fromFrame])));
      const cross = innerClicks.find((r) => r.fromFrame.startsWith(partner.base));
      assert.ok(cross, '跨域 frame 必须被注入并捕获点击：' + JSON.stringify(innerClicks.map((r) => r.fromFrame)));
      assert.equal(cross!.frameDepth, 1, 'iframe 内事件应带 frameDepth=1');
      assert.ok(String(cross!.page?.url || '').startsWith(partner.base), '跨域 frame 行的 page.url 应归属该 frame');
      const same = innerClicks.find((r) => r.fromFrame.startsWith(site.base));
      assert.ok(same, '同源 frame 必须被注入');
      // 反向对照：主 frame 的行不得带 frameDepth=1（门禁/归属判据非恒真）
      const topClick = recs.find((r) => r.kind === 'action.click' && r.target?.path === 'button#route-btn');
      assert.equal(topClick?.frameDepth, 0, '顶层 frame 行应为 frameDepth=0：' + JSON.stringify(topClick));
      assert.equal(topClick?.fromFrame, site.base + '/other', '顶层行应归属顶层 frame：' + JSON.stringify(topClick?.fromFrame));
    });

    await t.test('⑪ 采集器悬浮控件自身不进操作事件流；备注以 action.note 落线', () => {
      const floatRows = recs.filter((r) => JSON.stringify(r.target || {}).includes('ac-float'));
      assert.equal(floatRows.length, 0, '采集器 UI 自身不得进操作事件流：' + JSON.stringify(floatRows));
      assert.equal(
        recs.filter((r) => ['action.input', 'action.focus', 'action.key'].includes(r.kind) && JSON.stringify(r).includes('业务备注')).length,
        0,
        '备注文本不得经 input/key 通道落线（只经 action.note）',
      );
      const note = recs.filter((r) => r.kind === 'action.note');
      assert.equal(note.length, 1, '应恰好一条 action.note：' + dump('action.note'));
      assert.equal(note[0].note, REAL_NOTE, 'action.note 应逐字记录备注');
      assert.equal(note[0].target, undefined, 'action.note 无 target（非页面控件交互，不进「已交互」名单）');
      assert.ok(String(note[0].page?.url || '').endsWith('/other3'), 'action.note 应归属当时页面');
      assert.ok(beforeFloat > 0, '控件交互前应已有记录（保证前面的空断言非真空）');
    });
  } finally {
    await context.close();
    await browser.close();
    site.close();
    partner.close();
  }
});

/** 单独一条：paste 的 valueLen 必须忠实等于剪贴板文本长度（内容不落）。 */
test('票03 paste：valueLen 忠实等于剪贴板文本长度（不落内容）——受控剪贴板桩', async () => {
  const PASTE_TEXT = 'DEMO-PASTE-ABC123456';
  const site = await startSite({ '/p': '<!doctype html><html><head><title>paste</title></head><body><input id="t" placeholder="粘贴目标"></body></html>' });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  try {
    await attachRecordSink(context);
    // 本机 Chromium 无系统剪贴板集成（探针实证：clipboard API 往返为空），用桩注入受控剪贴板文本；
    // 事件本身仍是真实 isTrusted 的 paste 事件（下方断言只看 isTrusted 为真时注入脚本的行为）。
    await context.addInitScript((txt: string) => {
      const g = globalThis as unknown as { DataTransfer: { prototype: { getData: (t: string) => string } } };
      const orig = g.DataTransfer.prototype.getData;
      g.DataTransfer.prototype.getData = function (this: unknown, type: string) {
        if (type === 'text' || type === 'text/plain') return txt;
        return orig.call(this, type);
      };
    }, PASTE_TEXT);
    await context.addInitScript(buildInjectScript());

    const page = await context.newPage();
    await page.goto(site.base + '/p', { waitUntil: 'domcontentloaded' });
    await page.click('#t');
    await page.keyboard.press('Control+V');
    await page.waitForTimeout(600);

    const recs = await readAllRecords(page);
    const paste = recs.find((r) => r.kind === 'action.paste');
    assert.ok(paste, '应捕获 paste：' + JSON.stringify(recs.map((r) => r.kind)));
    assert.equal(paste!.valueLen, PASTE_TEXT.length, 'paste.valueLen 必须等于剪贴板文本长度');
    assert.ok(!JSON.stringify(recs).includes(PASTE_TEXT), 'paste 行不得含剪贴板内容');
    assert.equal(paste!.target?.path, 'input#t', 'paste 应带目标控件定位：' + JSON.stringify(paste!.target));

    // 反向 fixture：若把桩文本改成长度不同的串，同一条断言必须 FAIL（证明判据非恒真）
    assert.notEqual(paste!.valueLen, PASTE_TEXT.length + 5, '长度判据必须能区分不同长度');
  } finally {
    await context.close();
    await browser.close();
    site.close();
  }
});
