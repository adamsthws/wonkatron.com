import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reasonToLeave } from './merge-updates.mjs';

const now = Date.parse('2026-01-10T00:00:00Z');

test('updates: only a settled, passed, minor or patch one the bots made is merged', () => {
  const message = (...types) =>
    types
      .map((type) => `- dependency-name: x\n  update-type: version-update:semver-${type}`)
      .join('\n');
  const commit = (text) => ({
    author: 'dependabot[bot]',
    verified: true,
    message: text,
    date: '2026-01-06T00:00:00Z',
  });
  const good = {
    author: 'app/dependabot',
    createdAt: '2026-01-06T00:00:00Z',
    labels: [],
    files: ['package.json', 'package-lock.json'],
    commits: [commit(message('minor', 'patch'))],
    checks: [
      { name: 'lint', bucket: 'pass' },
      { name: 'scan', bucket: 'pass' },
    ],
    state: 'CLEAN',
  };
  const left = (changes) => reasonToLeave({ ...good, ...changes }, now);
  assert.equal(left({}), null);
  assert.match(left({ labels: ['hold'] }), /hold/);
  assert.match(left({ files: ['infra/versions.tf'] }), /infra/);
  assert.match(left({ files: ['.github/workflows/lint.yml'] }), /\.github/);
  assert.match(left({ commits: [commit(message('minor', 'major'))] }), /major/);
  assert.match(left({ commits: [commit('- dependency-name: x')] }), /how big/);
  assert.match(left({ commits: [...good.commits, { ...good.commits[0], author: 'x' }] }), /own/);
  assert.match(left({ commits: [{ ...good.commits[0], verified: false }] }), /own/);
  assert.match(left({ createdAt: '2026-01-08T00:00:00Z' }), /3 days/);
  // Refreshed since it was opened, so the wait starts again.
  const refreshed = { ...good.commits[0], date: '2026-01-09T00:00:00Z' };
  assert.match(left({ commits: [refreshed] }), /3 days/);
  assert.match(left({ commits: [{ ...good.commits[0], date: 'unknown' }] }), /3 days/);
  assert.match(left({ checks: good.checks.slice(1) }), /not passed: lint/);
  assert.match(left({ checks: [...good.checks, { name: 'scan', bucket: 'fail' }] }), /scan/);
  assert.match(left({ state: 'DIRTY' }), /DIRTY/);

  const tools = {
    ...good,
    author: 'app/github-actions',
    branch: 'tools-update/minor-0123abc',
    fork: false,
    files: ['scripts/install-tools.sh'],
    commits: [{ ...good.commits[0], author: 'github-actions[bot]', verified: false }],
  };
  const toolsLeft = (changes) => reasonToLeave({ ...tools, ...changes }, now);
  assert.equal(toolsLeft({}), null);
  assert.match(toolsLeft({ branch: 'tools-update/major-0123abc' }), /minor/);
  assert.match(toolsLeft({ fork: true }), /minor/);
  assert.match(toolsLeft({ files: [...tools.files, 'package.json'] }), /more than/);
  assert.match(toolsLeft({ commits: [...tools.commits, ...tools.commits] }), /own/);
  assert.match(toolsLeft({ checks: [] }), /not passed/);
});
