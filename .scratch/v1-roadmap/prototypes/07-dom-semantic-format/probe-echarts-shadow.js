// 探针：echarts-canvas 主文档 0 节点根因（怀疑 shadow DOM / 大面积 hidden）
// 只读，不改任何状态。用法: node probe-echarts-shadow.js
'use strict';
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('https://echarts.apache.org/examples/zh/editor.html?c=bar-simple', {
    waitUntil: 'load', timeout: 45000,
  });
  await page.waitForTimeout(8000); // 给足水合时间（比 sample 的 settle 更长，排除时序因素）

  const probe = await page.evaluate(() => {
    function isVisible(el) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      const s = getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.01;
    }
    const all = document.querySelectorAll('*');
    let visible = 0;
    const shadowHosts = [];
    const bodyKids = [];
    all.forEach((el) => {
      if (isVisible(el)) visible++;
      if (el.shadowRoot) {
        shadowHosts.push({
          host: el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''),
          shadowChildCount: el.shadowRoot.querySelectorAll('*').length,
          shadowVisibleText: (el.shadowRoot.textContent || '').replace(/\s+/g, ' ').slice(0, 120),
        });
      }
    });
    Array.from(document.body.children).forEach((el) => {
      bodyKids.push({
        tag: el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''),
        display: getComputedStyle(el).display,
        childCount: el.querySelectorAll('*').length,
        visible: isVisible(el),
      });
    });
    return {
      readyState: document.readyState,
      totalElements: all.length,
      visibleElements: visible,
      bodyChildCount: document.body.children.length,
      bodyChildren: bodyKids,
      shadowHostCount: shadowHosts.length,
      shadowHosts: shadowHosts,
      bodyTextHead: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 200),
    };
  });
  console.log('[main-doc]');
  console.log(JSON.stringify(probe, null, 2));

  // 递归下钻所有 open shadow root，统计深度与规模
  const deep = await page.evaluate(() => {
    const out = [];
    function walk(root, depth, trail) {
      if (depth > 8) return;
      root.querySelectorAll('*').forEach((el) => {
        if (el.shadowRoot) {
          const host = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '');
          const sr = el.shadowRoot;
          out.push({
            trail: trail + '>' + host,
            depth: depth,
            shadowChildCount: sr.querySelectorAll('*').length,
            hasCanvas: !!sr.querySelector('canvas'),
            textHead: (sr.textContent || '').replace(/\s+/g, ' ').slice(0, 100),
          });
          walk(sr, depth + 1, trail + '>' + host);
        }
      });
    }
    walk(document, 0, '');
    return out;
  });
  console.log('[shadow-tree-recursive]');
  console.log(JSON.stringify(deep, null, 2));

  await browser.close();
})().catch((e) => { console.error('PROBE_ERR', e.message); process.exit(1); });
