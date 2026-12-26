import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { isNewer, newestSettled, pinned, repin } from './update-tools.mjs';

const now = Date.parse('2026-01-10T00:00:00Z');

test('tools: the newest settled release, with its own checksums', () => {
  assert.ok(
    isNewer('1.10.0', '1.9.9') && !isNewer('1.9.9', '1.10.0') && !isNewer('1.0.0', '1.0.0')
  );
  const release = (tag, date, more) => ({ tag_name: tag, published_at: date, ...more });
  const releases = [
    release('v2.0.0', '2026-01-09T00:00:00Z'),
    release('v1.4.9', '2026-01-05T00:00:00Z'),
    release('v1.5.0', '2026-01-04T00:00:00Z'),
    release('v1.6.0', '2026-01-01T00:00:00Z', { prerelease: true }),
  ];
  releases.push(release('v3.0.0', '2026-01-02T00:00:00Z'));
  const newest = (kind, old) => newestSettled(releases, old, kind, now)?.tag_name;
  assert.equal(newest('minor', '1.4.0'), 'v1.5.0');
  assert.equal(newest('major', '1.4.0'), 'v3.0.0');
  assert.equal(newest('major', '3.0.0'), undefined);

  const script = readFileSync(join(import.meta.dirname, 'install-tools.sh'), 'utf8');
  const tool = { name: 'tofu', asset: (version, arm) => `${version}-${arm}` };
  const [x86, arm] = ['a'.repeat(64), 'b'.repeat(64)];
  const assets = [
    { name: '9.9.9-true', digest: `sha256:${arm}` },
    { name: '9.9.9-false', digest: `sha256:${x86}` },
  ];
  const moved = repin(script, tool, { tag_name: 'v9.9.9', assets });
  assert.equal(pinned(moved, 'tofu'), '9.9.9');
  assert.ok(moved.indexOf(x86) < moved.indexOf(arm) && moved.indexOf(x86) > 0);
  assert.equal(pinned(moved, 'gitleaks'), pinned(script, 'gitleaks'));
  assert.throws(() => repin(script, tool, { tag_name: 'v9.9.9', assets: [] }), /no checksum/);
});
