
const {mkEngine,fp}=require('./lib.js');
const S='Rk11Zq7xT2mVp';
const texts=[
  'a=%20'+S, S+'%20x', S+'%', '%%'+S, '%ZZ'+S, '%E0%A4'+S,
  'abc%2Fdefghijklm1', '%2Fabcdefghijklm1', 'abcdefghijklm1%2F',
  'x=%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F', 'x=%20%20%20%2F%2F%2F%2F%2F%2F%2F%2F',
  S.substring(0,6)+'%2F'+S.substring(6),
];
const out=[];
for (const t of texts){
  const d={rows:[{payload:{text:t}}]}; const e=mkEngine();
  e.redactDoc(d,'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'});
  out.push(t.slice(0,40)+' => '+d.rows[0].payload.text.slice(0,60)+' log='+e.log().length);
}
process.stdout.write(out.join('
')+'
');
