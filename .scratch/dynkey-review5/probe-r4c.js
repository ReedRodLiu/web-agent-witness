const {load,SBX}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const biz={code:0,message:'ok',traceId:'9bf1a2c3d4e5f607',data:{userId:'u-10024',orderId:'A20260917001',uuid:'3f2b7c9d-1a2b-4c3d-8e9f-0a1b2c3d4e5f',createdAt:'2026-09-17T10:00:00Z',updatedAt:'2026-09-17T10:01:00Z',rows_2026_09_17:[1],deviceMap:{'device-8f3a1b':{v:1},'device-9c2d4e':{v:2}},regionsMap:{beijing:{pop:1},shanghai:{pop:2}},tokenMap:{'tok-xyz789':{t:1}},sessionMap:{'sess-abc123':{s:1}},profile:{nickname:'张三丰',age:30},phone:'13800000000',email:'z@example.com',name:'张三丰',items:[{sku:'X1',qty:2}],status:'paid',mobile:'13911112222',total:100,pageNum:1,pageSize:20,secret_channel_alpha:{a:1},abcDEF123456:{z:1}}};
function count(o){let n=0;const w=(x)=>{if(x&&typeof x==='object'&&!Array.isArray(x)){for(const[k,v]of Object.entries(x)){n++;w(v)}}else if(Array.isArray(x))x.forEach(w)};w(o);return n}
const N=count(biz);
{const e=HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));const d=JSON.parse(JSON.stringify(biz));e.redactDoc(d,'coverage.json');
 const keyRenames=e.log().filter(x=>!/^VR/.test(x.rule));
 console.log('[结构域] 键数='+N+' 总台账='+e.log().length+' 其中键位改名='+keyRenames.length);
 for(const x of e.log()) console.log('   '+x.rule+' '+x.action+' '+x.where+' valueFp='+x.valueFp);}
{const e=HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));const d=JSON.parse(JSON.stringify(biz));
 e.redactUserDataKeys(d,{file:'evidence/body-digests.ndjson',pointer:'/rows/0/digest/sample',medium:'netBody'});
 console.log('[user-data 域] 键数='+N+' 键位改名='+e.log().length+' = '+(100*e.log().length/N).toFixed(1)+'%');
 for(const x of e.log()) console.log('   '+x.rule+' '+x.where.split('/').slice(-2).join('/'));}
