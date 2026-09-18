/** payloadTruncated probe through production organize entry (>200B and <200B WS frames). */
const path = require('path');
const fs = require('fs');
const F = require(path.join(__dirname, 'fixture.js'));
const { runOrganize } = require(path.join(__dirname, '..', '..', 'dist', 'src', 'organize', 'organize-cli.js'));

function probe(len) {
  const { runDir, rawDir } = F.makeRun({ withWs: true, wsLen: len });
  runOrganize(runDir);
  const p = path.join(runDir, 'analysis', 'evidence', 'net-ws.ndjson');
  const rows = fs.readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const fr = rows.find((r) => r.kind === 'net.ws.frame');
  const payloadLen = fr.payload && fr.payload.text ? fr.payload.text.length : null;
  console.log('inputLen=' + len + '  payloadTruncated=' + fr.payloadTruncated + '  storedPayloadLen=' + payloadLen + '  frameSize=' + fr.size);
  return fr;
}
probe(50);
probe(200);
probe(201);
probe(500);
probe(4000);

// Also: what does the truncated stored payload look like when the key sits past byte 200?
const { runDir, rawDir } = F.makeRun({ withWs: true, wsLen: 400 });
runOrganize(runDir);
const rows = fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'net-ws.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
console.log('\nfull-frame sample: ' + JSON.stringify(rows.find((r) => r.kind === 'net.ws.frame')));
