#!/usr/bin/env node
// Moves the tools pinned in scripts/install-tools.sh to their newest release that has been
// out WAIT_DAYS, with the checksums GitHub gives for its files. OpenTofu runs with the
// deployment's credentials, so its checksums must also be signed with its own key
// (scripts/opentofu.asc, from https://get.opentofu.org/opentofu.asc). The tools-update
// workflow runs this weekly, as Dependabot does not cover these.
//
//   node scripts/update-tools.mjs minor    within the major version pinned
//   node scripts/update-tools.mjs major    to a newer major version
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FILE = join(import.meta.dirname, 'install-tools.sh');
const WAIT_DAYS = 3;
const OPENTOFU_SIGNER = 'E3E6E43D84CB852EADB0051D0C0AF313E5FD9F80';
const TOOLS = [
  {
    name: 'gitleaks',
    repository: 'gitleaks/gitleaks',
    asset: (version, arm) => `gitleaks_${version}_linux_${arm ? 'arm64' : 'x64'}.tar.gz`,
  },
  {
    name: 'actionlint',
    repository: 'rhysd/actionlint',
    asset: (version, arm) => `actionlint_${version}_linux_${arm ? 'arm64' : 'amd64'}.tar.gz`,
  },
  {
    name: 'zizmor',
    repository: 'zizmorcore/zizmor',
    asset: (version, arm) => `zizmor-${arm ? 'aarch64' : 'x86_64'}-unknown-linux-gnu.tar.gz`,
  },
  {
    name: 'tofu',
    verify: signedByOpenTofu,
    repository: 'opentofu/opentofu',
    asset: (version, arm) => `tofu_${version}_linux_${arm ? 'arm64' : 'amd64'}.tar.gz`,
  },
];

const parts = (version) => version.split('.').map(Number);

export function isNewer(version, than) {
  const [a, b] = [parts(version), parts(than)];
  const index = a.findIndex((part, at) => part !== b[at]);
  return index !== -1 && a[index] > b[index];
}

/** The newest full release out for WAIT_DAYS, in the pinned major version or a newer one. */
export function newestSettled(releases, old, kind, now = Date.now()) {
  const major = (version) => parts(version)[0];
  return releases
    .filter((release) => !release.draft && !release.prerelease)
    .filter((release) => /^v\d+\.\d+\.\d+$/.test(release.tag_name))
    .filter(({ tag_name: tag }) => {
      const ahead = major(tag.slice(1)) - major(old);
      return kind === 'major' ? ahead > 0 : ahead === 0;
    })
    .filter((release) => now - Date.parse(release.published_at) >= WAIT_DAYS * 86_400_000)
    .reduce(
      (best, release) =>
        !best || isNewer(release.tag_name.slice(1), best.tag_name.slice(1)) ? release : best,
      null
    );
}

export function pinned(script, name) {
  return script.match(new RegExp(`^${name.toUpperCase()}_VERSION=(\\S+)$`, 'm'))[1];
}

/** A release's checksums for x86_64 and arm64, by file name. */
export function checksums(tool, release) {
  const version = release.tag_name.slice(1);
  return [false, true].map((arm) => {
    const name = tool.asset(version, arm);
    const digest = release.assets.find((asset) => asset.name === name)?.digest;
    const sha = digest?.match(/^sha256:([0-9a-f]{64})$/)?.[1];
    if (!sha) throw new Error(`${tool.name} ${version}: no checksum for ${name}`);
    return [name, sha];
  });
}

/** Throws unless OpenTofu's key signed these checksums. */
function signedByOpenTofu(release, sums) {
  const folder = mkdtempSync(join(tmpdir(), 'opentofu-'));
  try {
    const file = `tofu_${release.tag_name.slice(1)}_SHA256SUMS`;
    const patterns = ['-p', file, '-p', `${file}.gpgsig`];
    const args = ['release', 'download', release.tag_name, '-R', 'opentofu/opentofu', '-D', folder];
    execFileSync('gh', [...args, ...patterns]);
    const gpg = (...rest) =>
      execFileSync('gpg', ['--homedir', folder, '--batch', '--status-fd', '1', ...rest], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    gpg('--import', join(import.meta.dirname, 'opentofu.asc'));
    const status = gpg('--verify', join(folder, `${file}.gpgsig`), join(folder, file));
    const signed = readFileSync(join(folder, file), 'utf8').split('\n');
    if (
      !new RegExp(`^\\[GNUPG:\\] VALIDSIG .*\\b${OPENTOFU_SIGNER}$`, 'm').test(status) ||
      !sums.every(([name, sha]) => signed.includes(`${sha}  ${name}`))
    ) {
      throw new Error('its checksums are not the ones it signed');
    }
  } catch (error) {
    throw new Error(`OpenTofu ${release.tag_name}: not verified: ${error.message}`, {
      cause: error,
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The install script with one tool moved to a release. */
export function repin(script, tool, release) {
  const version = release.tag_name.slice(1);
  const shas = checksums(tool, release).map(([, sha]) => sha);
  // The script lists x86_64's checksums, then arm64's.
  const lines = script.match(new RegExp(`${tool.name}_sha=[0-9a-f]{64}`, 'g'));
  if (lines?.length !== 2) throw new Error(`${tool.name}: its checksums are not where expected`);
  return script
    .replace(
      new RegExp(`^${tool.name.toUpperCase()}_VERSION=.*$`, 'm'),
      `${tool.name.toUpperCase()}_VERSION=${version}`
    )
    .replace(
      new RegExp(`${tool.name}_sha=[0-9a-f]{64}`, 'g'),
      () => `${tool.name}_sha=${shas.shift()}`
    );
}

function releases(repository) {
  const fields =
    '{tag_name, draft, prerelease, published_at, assets: [.assets[] | {name, digest}]}';
  const args = ['api', `repos/${repository}/releases?per_page=50`, '--jq', `[.[] | ${fields}]`];
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 2 ** 26 }));
}

function main(kind) {
  if (!['minor', 'major'].includes(kind)) throw new Error('usage: update-tools.mjs minor | major');
  let script = readFileSync(FILE, 'utf8');
  for (const tool of TOOLS) {
    const old = pinned(script, tool.name);
    const release = newestSettled(releases(tool.repository), old, kind);
    if (!release || !isNewer(release.tag_name.slice(1), old)) continue;
    tool.verify?.(release, checksums(tool, release));
    script = repin(script, tool, release);
    console.log(`${tool.name} ${old} to ${release.tag_name.slice(1)}`);
  }
  writeFileSync(FILE, script);
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) main(process.argv[2]);
