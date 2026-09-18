p='src/organize/evidence.ts'
s=open(p,encoding='utf-8').read()
# 去掉 raw kind 覆盖守卫：把 REQUIRED_KIND_FILE 中的 action.change 摘掉（模拟「再丢一个 kind」）
a="export const ACTION_KINDS = [\n  'click', 'contextmenu', 'input', 'change', 'submit', 'focus',"
b="export const ACTION_KINDS = [\n  'click', 'contextmenu', 'input', 'submit', 'focus',  // M3: change 被摘掉"
assert a in s; s=s.replace(a,b,1)
open(p,'w',encoding='utf-8').write(s)
