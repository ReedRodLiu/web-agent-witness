p='src/organize/evidence.ts'
s=open(p,encoding='utf-8').read()
a="      engine.redactDoc(wrapper, f.rel, { userDataKeys: true, headerKeys: true });"
b="      // M2: 跳过证据包文本介质的 redactDoc pass\n      void wrapper;"
assert a in s; s=s.replace(a,b,1)
# keep f.rows assignment working
open(p,'w',encoding='utf-8').write(s)
