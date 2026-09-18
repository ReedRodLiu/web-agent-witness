'use strict';
const L=require('./lib9.js');
const cases={
 'pathfield dot-secret':{coverage:{pagePath:'body>#Zq7xK2mVpR4t.Hm3pLd9w'}},
 'pathfield dot-lower-secret':{coverage:{pagePath:'body>#sess.9f3ka2mx7q1zb4c8d'}},
 'pathfield pure-alpha':{coverage:{pagePath:'body>#ZqXmKpRtVnHbLdWgJfYsQc'}},
 'pathfield space':{coverage:{pagePath:'body>#Zq7xK2mV pR4t'}},
 'pathfield aws-slash':{coverage:{pagePath:'body>#wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'}},
 'derived path (should stay)':{coverage:{pagePath:'data.sessionMap.sha256:84a7f0bb'}},
 'key field dot-secret (prose)':{rows:[{payload:{text:'user map. Zq7xK2mVpR4t.Hm3pLd9w'}}]},
};
for(const [n,doc] of Object.entries(cases)){
  const e=L.mkEngine(); const file = 'pages.json';
  e.redactDoc(doc,file,{userDataKeys:true,fallbackMedium:'netBody'});
  const out=JSON.stringify(doc);
  const needles=['Zq7xK2mVpR4t.Hm3pLd9w','sess.9f3ka2mx7q1zb4c8d','ZqXmKpRtVnHbLdWgJfYsQc','Zq7xK2mV pR4t','wJalrXUtnFEMI','bPxRfiCYEXAMPLEKEY','data.sessionMap.sha256:84a7f0bb','84a7f0bb'];
  const hit=needles.filter(x=>out.includes(x));
  console.log((hit.length?'PLAINTEXT':'clean    ')+n.padEnd(30)+' hit='+JSON.stringify(hit));
}
