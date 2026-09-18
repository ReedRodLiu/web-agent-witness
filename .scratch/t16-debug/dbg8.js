const fs=require('fs');
const re=/(?<![A-Za-z0-9])[A-Za-z]:[\/][^\s"'<>|?*]*/g;
const f=process.argv[2];
const t=fs.readFileSync(f,'utf8');
let m;while((m=re.exec(t))) console.log('MATCH',JSON.stringify(m[0]),'CTX',JSON.stringify(t.slice(Math.max(0,m.index-70),m.index+30)));
