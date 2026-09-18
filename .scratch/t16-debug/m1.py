p='src/organize/evidence.ts'
s=open(p,encoding='utf-8').read()
a="  for (const pg of (targets.pages?.pages as EvidenceRow[] | undefined) ?? []) writeArray(pg, 'evidence', Infinity);"
b="  // M1: evidencePack 双写被移除（不再写 evidencePack）\n  // writeArray(pg, ...) removed"
assert a in s; s=s.replace(a,b,1)
open(p,'w',encoding='utf-8').write(s)
