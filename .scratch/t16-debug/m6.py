p='src/organize/redaction.ts'
s=open(p,encoding='utf-8').read()
# 去掉 pair-aware：value 退回普通叶节点处理（= PROGRESS NOTE 1 的「过度承诺」形态）
a="      const pairName = userDataKeys && typeof obj.name === 'string' && obj.name && 'value' in obj ? obj.name : null;"
b="      const pairName = null; // M6: pair-aware 被移除（value 按普通叶节点/值形态扫描）"
assert a in s; s=s.replace(a,b,1)
open(p,'w',encoding='utf-8').write(s)
