p='src/organize/organize-cli.ts'
s=open(p,encoding='utf-8').read()
# 去掉 entries.evidence 声明（A 项入口声明缺失）
a="  evidence: 'evidence/index.json',"
b="  evidence: '（M7：入口声明被移除）',"
assert a in s; s=s.replace(a,b,1)
open(p,'w',encoding='utf-8').write(s)
