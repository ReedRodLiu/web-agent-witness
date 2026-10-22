import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';

import { NetworkCapture } from '../src/capture/network';
import type { NetworkSink } from '../src/capture/network';
import { createSuppressEngine } from '../src/capture/suppress';

const SYNTHETIC_SECRET = 'SYNTHETIC_NOT_A_CREDENTIAL';
const PAGE_URL =
  'https://example.invalid/tea?hwUserToken=' + SYNTHETIC_SECRET + '&page=2&pageKey=DEMO_PAGEKEY_68';

const sink: NetworkSink = {
  emit: () => null,
  writeBlob: () => ({ file: 'blobs/synthetic.bin', sha256: '0'.repeat(64), size: 0 }),
};

function makePage(url: string): Page {
  return Object.assign(new EventEmitter(), {
    url: () => url,
    context: () => ({ newCDPSession: async () => { throw new Error('synthetic CDP unavailable'); } }),
  }) as unknown as Page;
}

test('Ticket 68: NetworkCapture.summary uses capture-time URL suppression on default and shared-engine paths', async () => {
  const sharedEngine = createSuppressEngine();
  const captures = [
    new NetworkCapture(sink),
    new NetworkCapture(sink, { sanitizeUrl: (url) => sharedEngine.captureUrl(url) }),
  ];

  for (const capture of captures) {
    await capture.attach(makePage(PAGE_URL));
    const summary = capture.summary();
    const pageUrl = (summary.pages as Array<{ url: string }>)[0]?.url;
    const outputs = [
      JSON.stringify(summary),
      JSON.stringify({ capture: { network: summary } }),
      '[网络] ' + JSON.stringify(summary),
    ];

    assert.ok(pageUrl?.includes('hwUserToken=<redacted>'), 'summary must keep the established placeholder');
    assert.ok(!pageUrl?.includes(SYNTHETIC_SECRET), 'summary object must not contain the synthetic secret');
    for (const output of outputs) {
      const serializedBytes = Buffer.from(output, 'utf8');
      assert.ok(!serializedBytes.includes(Buffer.from(SYNTHETIC_SECRET)), 'serialized summary bytes must suppress the synthetic secret');
      assert.ok(serializedBytes.includes(Buffer.from('page=2')), 'summary output must preserve ordinary business parameters');
      assert.ok(serializedBytes.includes(Buffer.from('pageKey=DEMO_PAGEKEY_68')), 'summary output must preserve business key parameters');
    }
  }

  assert.ok(sharedEngine.summary().urlHits > 0, 'the run-shared capture-time engine must sanitize the page URL');
});
