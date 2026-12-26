import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseHeaders,
  siteDrift,
  siteHeaders,
  workerDrift,
  wranglerConfig,
} from './check-live.mjs';
import { ZONE } from './lib/cloudflare.mjs';

test('wrangler.jsonc and _headers are read', () => {
  assert.equal(wranglerConfig().routes.length, 2);
  assert.match(siteHeaders()['strict-transport-security'], /^max-age=/);
  assert.deepEqual(parseHeaders('# x\n/a\n  B: 1\n/*\n  C: d:e\n'), { c: 'd:e' });
});

test('the Worker: its domains and addresses are held to wrangler.jsonc', () => {
  const config = wranglerConfig();
  const domains = config.routes.map(({ pattern }) => ({ hostname: pattern }));
  const off = { enabled: false, previews_enabled: false };
  assert.deepEqual(workerDrift(config, domains, off), []);
  assert.equal(workerDrift(config, domains.slice(1), off).length, 1);
  assert.equal(workerDrift(config, [...domains, { hostname: 'x.example.com' }], off).length, 1);
  assert.equal(workerDrift(config, domains, { enabled: true, previews_enabled: true }).length, 2);
});

test('the site: headers and redirects are held to the repository', async () => {
  const headers = { 'x-content-type-options': 'nosniff' };
  const serve = (changes) => async (url) => {
    const { protocol, host, pathname, search } = new URL(url);
    if (protocol === 'https:' && host === ZONE) {
      return new Response('', { status: 200, headers: changes.headers ?? headers });
    }
    const location = `https://${ZONE}${pathname}${changes.dropQuery ? '' : search}`;
    return new Response('', { status: 301, headers: { location } });
  };
  assert.deepEqual(await siteDrift(headers, serve({})), []);
  assert.equal((await siteDrift(headers, serve({ headers: {} }))).length, 1);
  assert.equal((await siteDrift(headers, serve({ dropQuery: true }))).length, 3);
});
