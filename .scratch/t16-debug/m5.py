p='src/organize/evidence.ts'
s=open(p,encoding='utf-8').read()
# 变体：让 capture 期 preview 覆盖权威值（消费方改用 raw 的 suggestedFilenameRedacted）
a="      suggestedFilenameRedacted: rawName ? engine.redactFilename(rawName) : null,"
b="      suggestedFilenameRedacted: strOf(r.suggestedFilenameRedacted) ?? (rawName ? engine.redactFilename(rawName) : null), // M5: preview 覆盖权威"
assert a in s; s=s.replace(a,b,1)
open(p,'w',encoding='utf-8').write(s)
