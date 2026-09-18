'use strict';
const L = require('./lib9.js');
function show(label, doc, file, opts) {
  const e = L.mkEngine(); const b = JSON.stringify(doc);
  e.redactDoc(doc, file, opts);
  console.log('### ' + label + '\n  before: ' + b + '\n  after : ' + JSON.stringify(doc) + '\n  log   : ' + JSON.stringify(e.log()));
}
show('dot-form Zq7xK2mVpR4t.Hm3pLd9w', { rows: [{ payload: { text: 'Zq7xK2mVpR4t.Hm3pLd9w' } }] }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
show('letterword record fields', { rows: [{ payload: { text: JSON.stringify({ token: { type: 'bearer', alg: 'HS256' } }) } }] }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
show('pathlike pathSegments', { coverage: { pathSegments: 'body>#Vc3kNq7zWs5L' } }, 'coverage.json', {});
show('dot form blobs.shot.snap-00001', { rows: [{ payload: { text: 'blobs.shot.snap-00001' } }] }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
