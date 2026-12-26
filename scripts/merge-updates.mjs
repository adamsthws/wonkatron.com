#!/usr/bin/env node
// Merges minor and patch updates, Dependabot's and the tools-update workflow's, once each
// has gone WAIT_DAYS without a new commit with its checks passed, then deploys (the
// merge-updates workflow, daily). Both offer a release only once it has been out 3 days, so
// it is about a week old by then: time for a broken or compromised one to be pulled. Left
// for a person: major versions, infra/ (the Cloudflare provider), workflow files, which a
// workflow's token may not merge, and any pull request labelled `hold`.
//
//   node scripts/merge-updates.mjs --dry-run    says what it would do
import { execFileSync } from 'node:child_process';

const REPOSITORY = process.env.GITHUB_REPOSITORY ?? 'adamsthws/wonkatron.com';
const WAIT_DAYS = 3;
const CHECKS = ['lint', 'scan'];

/** Why Dependabot's pull request needs a person, or null. */
function dependabotReason({ files, commits }) {
  if (files.some((file) => file.startsWith('infra/'))) return 'changes infra/';
  if (files.some((file) => file.startsWith('.github/'))) return 'changes .github/';
  if (!commits.every(({ author, verified }) => author === 'dependabot[bot]' && verified)) {
    return 'has a commit that is not Dependabot’s own';
  }
  // Dependabot lists each update, and how big it is, in the commit's message.
  const text = commits.map((commit) => commit.message).join('\n');
  const names = text.match(/^- dependency-name:/gm) ?? [];
  const types = [...text.matchAll(/^\s+update-type: version-update:semver-(\w+)\s*$/gm)];
  if (!names.length || types.length !== names.length) return 'does not say how big its updates are';
  if (!types.every(([, type]) => type === 'minor' || type === 'patch'))
    return 'holds a major version';
  return null;
}

/** Why the tools-update workflow's pull request needs a person, or null. */
function toolsReason({ branch, fork, files, commits }) {
  if (fork || !/^tools-update\/minor-[0-9a-f]+$/.test(branch)) return 'is not a minor tools update';
  if (files.join() !== 'scripts/install-tools.sh') return 'changes more than the tools';
  if (commits.length !== 1 || commits[0].author !== 'github-actions[bot]') {
    return 'has a commit that is not the workflow’s own';
  }
  return null;
}

/** Why a pull request is not to be merged now, or null when it is. */
export function reasonToLeave(pull, now = Date.now()) {
  if (pull.labels.includes('hold')) return 'labelled hold';
  if (!pull.commits.length) return 'has no commits';
  const reason = pull.author === 'app/dependabot' ? dependabotReason(pull) : toolsReason(pull);
  if (reason) return `${reason}: for a person`;
  // From its newest commit: Dependabot can refresh one already open, with newer packages.
  const newest = Math.max(
    ...[pull.createdAt, ...pull.commits.map(({ date }) => date)].map(Date.parse)
  );
  if (!(now - newest >= WAIT_DAYS * 86_400_000)) return `changed less than ${WAIT_DAYS} days ago`;
  const unfinished = CHECKS.filter((name) => {
    const runs = pull.checks.filter((check) => check.name === name);
    return !runs.length || runs.some((check) => check.bucket !== 'pass');
  });
  if (unfinished.length) return `not passed: ${unfinished.join(', ')}`;
  if (pull.state !== 'CLEAN') return `not ready to merge (${pull.state})`;
  return null;
}

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 2 ** 26 });
}

function checksOf(number) {
  try {
    return JSON.parse(gh('pr', 'checks', `${number}`, '-R', REPOSITORY, '--json', 'name,bucket'));
  } catch (error) {
    // gh exits with an error when a check failed, is pending, or there are none.
    return error.stdout ? JSON.parse(error.stdout) : [];
  }
}

function stateOf(number) {
  // GitHub works this out when first asked, and says UNKNOWN until it has.
  for (let tries = 1; ; tries += 1) {
    const args = ['--json', 'mergeStateStatus', '--jq', '.mergeStateStatus'];
    const state = gh('pr', 'view', `${number}`, '-R', REPOSITORY, ...args).trim();
    if (state !== 'UNKNOWN' || tries === 5) return state;
    execFileSync('sleep', ['3']);
  }
}

function main(dryRun) {
  const fields = 'number,title,createdAt,labels,files,headRefOid,headRefName,isCrossRepository';
  let merged = 0;
  for (const author of ['app/dependabot', 'app/github-actions']) {
    const list = ['pr', 'list', '-R', REPOSITORY, '--author', author, '--base', 'main'];
    for (const pull of JSON.parse(gh(...list, '--json', fields))) {
      const commits = JSON.parse(gh('api', `repos/${REPOSITORY}/pulls/${pull.number}/commits`));
      const reason = reasonToLeave({
        author,
        createdAt: pull.createdAt,
        branch: pull.headRefName,
        fork: pull.isCrossRepository,
        labels: pull.labels.map((label) => label.name),
        files: pull.files.map((file) => file.path),
        commits: commits.map((each) => ({
          author: each.author?.login,
          verified: each.commit.verification.verified,
          message: each.commit.message,
          date: each.commit.committer.date,
        })),
        checks: checksOf(pull.number),
        state: stateOf(pull.number),
      });
      console.log(`#${pull.number} ${pull.title}: ${reason ? `left, ${reason}` : 'merge'}`);
      if (reason || dryRun) continue;
      const merge = ['pr', 'merge', `${pull.number}`, '-R', REPOSITORY, '--squash'];
      gh(...merge, '--match-head-commit', pull.headRefOid);
      merged += 1;
    }
  }
  // A merge by a workflow's own token starts no workflow, so the deploy is started here.
  if (merged) gh('workflow', 'run', 'deploy.yml', '-R', REPOSITORY, '--ref', 'main');
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  main(process.argv.includes('--dry-run'));
}
