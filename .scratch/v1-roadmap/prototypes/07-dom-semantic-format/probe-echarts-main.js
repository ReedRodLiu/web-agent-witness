// 探针2：div#main 为何被判不可见（rect/visibility/opacity/position 精确诊断）
'use strict';
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('https://echarts.apache.org/examples/zh/editor.html?c=bar-simple', {
    waitUntil: 'load', timeout: 45000,
  });
  await page.waitForTimeout(8000);

  const probe = await page.evaluate(() => {
    const main = document.querySelector('#main');
    if (!main) return { found: false };
    function styleOf(el) {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        sel: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').slice(0, 3).join('.') : ''),
        rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        display: s.display, visibility: s.visibility, opacity: s.opacity,
        position: s.position, overflow: s.overflow, transform: s.transform === 'none' ? 'none' : 'matrix(...)',
      };
    }
    const chain = [];
    let cur = main;
    while (cur && cur !== document.documentElement) { chain.push(styleOf(cur)); cur = cur.parentElement; }
    // #main 直接子元素采样
    const kids = Array.from(main.children).slice(0, 8).map(styleOf);
    // 深层可见控件采样：导航链接
    const navLinks = Array.from(main.querySelectorAll('a')).slice(0, 6).map((a) => {
      const st = styleOf(a);
      return { name: (a.textContent || '').trim().slice(0, 20), ...st };
    });
    return { found: true, chainUp: chain, mainKids: kids, navLinks };
  });
  console.log(JSON.stringify(probe, null, 2));
  await browser.close();
})().catch((e) => { console.error('PROBE_ERR', e.message); process.exit(1); });
