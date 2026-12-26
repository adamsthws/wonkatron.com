import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparable, covers, isCurrent, policies, s3Secret, TOKENS } from './setup.mjs';

test('setup: tokens get the zone and the state bucket alone, and drift only reads', () => {
  const names = Object.values(TOKENS).flatMap((spec) => [
    spec.zone,
    spec.account,
    spec.bucket,
    spec.worker,
  ]);
  const scopes = [
    'com.cloudflare.api.account.zone',
    'com.cloudflare.api.account',
    'com.cloudflare.edge.r2.bucket',
    'com.cloudflare.edge.worker.script',
  ];
  const groups = [...new Set(names.flat())]
    .filter(Boolean)
    .map((name) => ({ id: name, name, scopes }));
  const where = { account: 'acc', zone: 'zon', worker: 'tag', groups };
  // Nothing that changes a Worker reaches any but the site's.
  assert.deepEqual(policies(TOKENS.wrangler, where).at(-1).resources, {
    'com.cloudflare.api.account.acc': { 'com.cloudflare.edge.worker.script.tag': '*' },
  });
  for (const spec of Object.values(TOKENS)) {
    assert.ok((spec.account ?? []).every((name) => / Read(-Only)?$/.test(name)));
  }
  assert.deepEqual(policies(TOKENS['drift-state'], where)[0].resources, {
    'com.cloudflare.edge.r2.bucket.acc_default_wonkatron-tofu-state': '*',
  });
  assert.deepEqual(policies(TOKENS.tofu, where).length, 1);
  assert.throws(() => policies(TOKENS.tofu, { ...where, groups: [] }), /no permission/);
  for (const spec of Object.values(TOKENS).filter((each) => each.environment === 'drift')) {
    for (const name of [spec.zone, spec.account, spec.bucket].flat().filter(Boolean)) {
      assert.match(name, / Read(-Only)?$/);
    }
  }
  const list = policies(TOKENS.wrangler, where);
  assert.equal(comparable(list), comparable(list.toReversed()));
  assert.notEqual(comparable(list), comparable(policies(TOKENS.tofu, where)));
  assert.equal(s3Secret('abc').slice(0, 8), 'ba7816bf');
  assert.ok(covers({ a: [{ b: 1, c: 2 }], d: 3 }, { a: [{ b: 1 }] }));
  assert.ok(!covers({ a: [] }, { a: [{ b: 1 }] }) && !covers(undefined, { a: 1 }));
});

test('setup: a secret older than its token is remade', () => {
  assert.ok(isCurrent('2026-01-01T00:00:05Z', '2026-01-01T00:00:03Z'));
  assert.ok(!isCurrent('2025-12-01T00:00:00Z', '2026-01-01T00:00:03Z'));
  assert.ok(!isCurrent(undefined, '2026-01-01T00:00:03Z'));
});
