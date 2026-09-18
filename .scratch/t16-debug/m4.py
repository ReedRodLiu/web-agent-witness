p='src/organize/evidence.ts'
s=open(p,encoding='utf-8').read()
# seqIndex 一致性被破坏：min/max 用固定值（不反映实际行）→ F 项应抓到
a="    seqIndexDoc[path.basename(file)] = { kinds: [...v.kinds].sort(), rows: v.rows, seqRange: [v.min, v.max], media };"
b="    seqIndexDoc[path.basename(file)] = { kinds: [...v.kinds].sort(), rows: v.rows, seqRange: [0, 0], media }; // M4"
assert a in s; s=s.replace(a,b,1)
open(p,'w',encoding='utf-8').write(s)
