/**
 * float-ui-style.ts — 采集悬浮控件的**显式样式表**（票 03 checklist⑩）
 *
 * 为什么是「显式 + 逐元素」而不是一张普通 `<style>`：
 *  1. **对比度缺陷根因**（spec §Implementation Decisions 6 · V1 必修 3）：注入 UI 未声明 `color`，
 *     被宿主页面的 `button{color:#fff}` 泄漏覆盖 → 白字落近白底 `#f4f7ff`，实测对比度 **1.07:1**
 *     （WCAG 2.x 常规可读下限 4.5:1）。这里对每个元素的 `color`/`background` 都显式声明，注入侧以
 *     CSSOM `!important` 落地，胜过宿主作者规则（含 `button{color:…}`，甚至 `button{color:…!important}`）。
 *  2. **CSP 兜底**（checklist⑦）：CSP `style-src` 会拦 `<style>` 与 `style="…"` 属性解析，但**不拦
 *     CSSOM 赋值**（`el.style.setProperty`）——故上述显式声明在 CSP 严格站点上仍生效。
 *
 * 对比度实测值（WCAG 2.x 相对亮度公式；由 float-ui 测试在真实浏览器上以计算样式复核）：
 *   #ffffff on #2560e8 = 5.36:1（小标签 / 标题栏 / 提交按钮）
 *   #ffffff on #b3261e = 6.54:1（结束采集）
 *   #12203a on #ffffff = 16.24:1（面板 / 备注框正文）
 *   #12203a on #eef2fb = 14.48:1（功能按钮）
 *   #12203a on #e3e6ee = 13.00:1（取消按钮）
 *   #4a5568 on #ffffff =  7.53:1（提示文字）
 * 修复前的两处不达标样本（供反向 fixture 对照）：
 *   #ffffff on #f4f7ff = 1.07:1（05 原型面板按钮：宿主 button{color:#fff} 泄漏）
 *   #ffffff on #2b6cff = 4.48:1（旧实现小标签底色，恰低于 4.5 下限）
 *
 * 只放样式数据、不放行为：行为在 inject-script.ts 的「采集 UI 层」。
 */

/** 单元素的 CSS 声明表（kebab-case 属性名 → 值）。 */
export type StyleMap = Record<string, string>;

/** 悬浮控件各元素的显式样式。 */
export const FLOAT_UI_STYLE: Record<string, StyleMap> = {
  root: {
    position: 'fixed',
    right: '12px',
    bottom: '12px',
    'z-index': '2147483647',
    'font-family': 'system-ui,-apple-system,"Segoe UI",sans-serif',
    'font-size': '12px',
    'line-height': '1.4',
    color: '#12203a',
    'user-select': 'none',
    'text-align': 'left',
  },
  tab: {
    width: '32px',
    height: '32px',
    'border-radius': '50%',
    background: '#2560e8',
    color: '#ffffff',
    display: 'flex',
    'align-items': 'center',
    'justify-content': 'center',
    cursor: 'grab',
    'box-shadow': '0 2px 10px rgba(0,0,0,.35)',
    'font-weight': '700',
    'font-size': '13px',
    'font-family': 'inherit',
  },
  panel: {
    position: 'absolute',
    right: '0',
    bottom: '40px',
    width: '230px',
    background: '#ffffff',
    color: '#12203a',
    border: '1px solid #c9d2e3',
    'border-radius': '8px',
    'box-shadow': '0 6px 20px rgba(0,0,0,.28)',
    overflow: 'hidden',
    display: 'none', // 默认折叠（05 约束：不挡业务）
    'text-align': 'left',
  },
  bar: {
    background: '#2560e8',
    color: '#ffffff',
    padding: '6px 8px',
    cursor: 'move',
    display: 'flex',
    'justify-content': 'space-between',
    'align-items': 'center',
    'font-weight': '600',
  },
  close: {
    cursor: 'pointer',
    color: '#ffffff',
    background: '#2560e8',
    padding: '0 4px',
  },
  act: {
    display: 'block',
    width: '100%',
    border: '0',
    background: '#eef2fb',
    color: '#12203a',
    padding: '8px 10px',
    'text-align': 'left',
    cursor: 'pointer',
    'border-bottom': '1px solid #dbe3f2',
    'font-size': '12px',
    'font-family': 'inherit',
  },
  danger: {
    display: 'block',
    width: '100%',
    border: '0',
    background: '#b3261e',
    color: '#ffffff',
    padding: '8px 10px',
    'text-align': 'left',
    cursor: 'pointer',
    'font-size': '12px',
    'font-family': 'inherit',
  },
  note: {
    display: 'none', // 备注框默认收起（点「添加备注」展开）
    'border-top': '1px solid #dbe3f2',
    background: '#ffffff',
  },
  textarea: {
    width: '100%',
    height: '56px',
    'box-sizing': 'border-box',
    border: '0',
    resize: 'none',
    padding: '6px',
    background: '#ffffff',
    color: '#12203a',
    'font-family': 'inherit',
    'font-size': '12px',
    outline: 'none',
  },
  noteActions: {
    display: 'flex',
  },
  ok: {
    flex: '1',
    border: '0',
    padding: '7px',
    cursor: 'pointer',
    background: '#2560e8',
    color: '#ffffff',
    'font-size': '12px',
    'font-family': 'inherit',
  },
  cancel: {
    flex: '1',
    border: '0',
    padding: '7px',
    cursor: 'pointer',
    background: '#e3e6ee',
    color: '#12203a',
    'font-size': '12px',
    'font-family': 'inherit',
  },
  hint: {
    padding: '6px 8px',
    background: '#ffffff',
    color: '#4a5568',
    'font-size': '11px',
  },
};
