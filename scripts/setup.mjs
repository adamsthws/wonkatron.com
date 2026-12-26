#!/usr/bin/env node
// Everything the deployment needs before its first run, made from what is written here:
// OpenTofu's state bucket, an empty Worker to limit a token to, the Cloudflare tokens, and the GitHub environments, secrets
// and rules for main. OpenTofu cannot make these itself: it needs them to start.
//
//   node scripts/setup.mjs            what is missing or differs; changes nothing
//   node scripts/setup.mjs apply      make it so, then delete the setup token
//   node scripts/setup.mjs rotate     the same, with a new value for every token
//
// Safe to run again: it changes only what differs. Values go straight from Cloudflare
// into GitHub's secrets, never to the screen or a file. Needs gh, logged in as an admin
// of the repository, and the setup token in memory (infra/README.md).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { api, ZONE } from './lib/cloudflare.mjs';

const REPOSITORY = 'adamsthws/wonkatron.com';
const BUCKET = 'wonkatron-tofu-state';
const WORKER = 'wonkatron-com'; // as wrangler.jsonc names it
const TOKEN_PREFIX = 'wonkatron-com-';
const SETUP_TOKEN_HOURS = 24;

// Each token does one job, and is a secret of the one environment whose workflow does it.
// `zone` is this zone alone, `bucket` the state bucket alone, and `worker` the site's Worker
// alone: the account has other sites' Workers, which a leaked token must not reach. Permissions are in the API's
// names. An R2 token is used through S3, so it is kept as a key ID and secret.
export const TOKENS = {
  tofu: {
    environment: 'production',
    secret: 'CLOUDFLARE_TOFU_TOKEN',
    zone: ['Zone Read', 'Zone Settings Write', 'Dynamic URL Redirects Write'],
  },
  wrangler: {
    environment: 'production',
    secret: 'CLOUDFLARE_WRANGLER_TOKEN',
    zone: ['Zone Read', 'Workers Routes Write'],
    worker: ['Individual Workers Editor'],
  },
  state: {
    environment: 'production',
    s3: true,
    bucket: ['Workers R2 Storage Bucket Item Write'],
  },
  drift: {
    environment: 'drift',
    secret: 'CLOUDFLARE_DRIFT_TOKEN',
    zone: ['Zone Read', 'Zone Settings Read', 'Dynamic URL Redirects Read'],
    account: ['Workers Metadata Read-Only'],
  },
  'drift-state': {
    environment: 'drift',
    s3: true,
    bucket: ['Workers R2 Storage Bucket Item Read'],
  },
};
const S3_SECRETS = ['R2_STATE_ACCESS_KEY_ID', 'R2_STATE_SECRET_ACCESS_KEY'];
const ENVIRONMENTS = ['production', 'drift'];

const MAIN = { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } };
const GITHUB_ACTIONS = 15368; // only GitHub Actions' own runs can pass a required check
const ADMIN = { actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' };
const RULESETS = [
  {
    name: 'Protect main',
    target: 'branch',
    enforcement: 'active',
    conditions: MAIN,
    bypass_actors: [],
    rules: [{ type: 'deletion' }, { type: 'non_fast_forward' }],
  },
  {
    // Pull requests pass these. An admin can still push to main, where the deploy
    // workflow runs the same checks first.
    name: 'Checks before main',
    target: 'branch',
    enforcement: 'active',
    conditions: MAIN,
    bypass_actors: [ADMIN],
    rules: [
      {
        type: 'required_status_checks',
        parameters: {
          strict_required_status_checks_policy: false,
          do_not_enforce_on_create: false,
          required_status_checks: ['lint', 'scan'].map((context) => ({
            context,
            integration_id: GITHUB_ACTIONS,
          })),
        },
      },
    ],
  },
];
// Jobs' own token reads unless a workflow asks for more; the tool updates workflow
// opens pull requests.
const ACTIONS = { default_workflow_permissions: 'read', can_approve_pull_request_reviews: true };

/** Whether `have` holds everything `want` says; what GitHub adds of its own is ignored. */
export function covers(have, want) {
  if (Array.isArray(want)) {
    return (
      Array.isArray(have) &&
      have.length === want.length &&
      want.every((item, index) => covers(have[index], item))
    );
  }
  if (want && typeof want === 'object') {
    return Boolean(have) && Object.entries(want).every(([key, value]) => covers(have[key], value));
  }
  return have === want;
}

/** A token's policies, as Cloudflare's API takes them. */
export function policies(spec, { account, zone, worker, groups }) {
  const scopes = {
    zone: ['com.cloudflare.api.account.zone', `com.cloudflare.api.account.zone.${zone}`],
    account: ['com.cloudflare.api.account', `com.cloudflare.api.account.${account}`],
    bucket: [
      'com.cloudflare.edge.r2.bucket',
      `com.cloudflare.edge.r2.bucket.${account}_default_${BUCKET}`,
    ],
    worker: [
      'com.cloudflare.edge.worker.script',
      `com.cloudflare.api.account.${account}`,
      { [`com.cloudflare.edge.worker.script.${worker}`]: '*' },
    ],
  };
  return Object.entries(scopes)
    .filter(([scope]) => spec[scope])
    .map(([scope, [kind, resource, within = '*']]) => ({
      effect: 'allow',
      resources: { [resource]: within },
      permission_groups: spec[scope].map((name) => {
        const group = groups.find((each) => each.name === name && each.scopes.includes(kind));
        if (!group) throw new Error(`Cloudflare has no permission "${name}" for a ${scope}`);
        return { id: group.id };
      }),
    }));
}

/** Policies in a form two tokens can be compared by. */
export function comparable(list) {
  return JSON.stringify(
    list
      .map(({ effect, resources, permission_groups }) => [
        effect,
        Object.entries(resources).sort(),
        permission_groups.map((group) => group.id).sort(),
      ])
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  );
}

/** Whether a secret was stored after its token was made; if not, a run was cut short. */
export function isCurrent(storedAt, issuedOn) {
  return Boolean(storedAt) && Date.parse(storedAt) >= Date.parse(issuedOn) - 60_000;
}

/** A Worker that says nothing, on no address, until the first deploy replaces it. */
function placeholder() {
  const form = new FormData();
  const metadata = { main_module: 'index.js', compatibility_date: '2026-10-20' };
  form.set('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  const code = 'export default { fetch: () => new Response(null, { status: 503 }) };';
  form.set('index.js', new Blob([code], { type: 'application/javascript+module' }), 'index.js');
  return form;
}

export function s3Secret(value) {
  return createHash('sha256').update(value).digest('hex');
}

function gh(args, input) {
  return execFileSync('gh', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}

function github(path, { method = 'GET', body, missing } = {}) {
  const args = ['api', '-X', method, `repos/${REPOSITORY}${path}`];
  try {
    const answer = gh(body ? [...args, '--input', '-'] : args, body && JSON.stringify(body));
    return answer.trim() ? JSON.parse(answer) : {};
  } catch (error) {
    const why = String(error.stderr ?? error.message).trim();
    if (missing !== undefined && why.includes('(HTTP 404)')) return missing;
    throw new Error(`GitHub, ${method} ${path || '/'}: ${why}`, { cause: error });
  }
}

function setSecret(environment, name, value) {
  gh(['secret', 'set', name, '--env', environment, '-R', REPOSITORY], value);
}

/** What GitHub's settings lack: each what it is, and how to put it right. */
function githubSteps() {
  const steps = [];
  const want = (what, ok, run) => ok || steps.push({ what, run });

  for (const name of ENVIRONMENTS) {
    const path = `/environments/${name}`;
    const policy = { protected_branches: false, custom_branch_policies: true };
    const limited = covers(github(path, { missing: null })?.deployment_branch_policy, policy);
    want(`GitHub environment ${name}: only for chosen branches`, limited, () =>
      github(path, { method: 'PUT', body: { deployment_branch_policy: policy } })
    );
    const branches = limited ? github(`${path}/deployment-branch-policies`).branch_policies : [];
    const isMain = (branch) => branch.name === 'main' && branch.type === 'branch';
    want(`GitHub environment ${name}: main allowed`, branches.some(isMain), () =>
      github(`${path}/deployment-branch-policies`, {
        method: 'POST',
        body: { name: 'main', type: 'branch' },
      })
    );
    for (const other of branches.filter((branch) => !isMain(branch))) {
      want(`GitHub environment ${name}: ${other.name} no longer allowed`, false, () =>
        github(`${path}/deployment-branch-policies/${other.id}`, { method: 'DELETE' })
      );
    }
  }

  want('Dependabot alerts: on', github('/vulnerability-alerts', { missing: null }) !== null, () =>
    github('/vulnerability-alerts', { method: 'PUT' })
  );
  want(
    'Dependabot security updates: on',
    github('/automated-security-fixes', { missing: null })?.enabled,
    () => github('/automated-security-fixes', { method: 'PUT' })
  );
  want(
    'GitHub Actions: read-only by default, may open pull requests',
    covers(github('/actions/permissions/workflow'), ACTIONS),
    () => github('/actions/permissions/workflow', { method: 'PUT', body: ACTIONS })
  );

  const rulesets = github('/rulesets');
  for (const body of RULESETS) {
    const id = rulesets.find((ruleset) => ruleset.name === body.name)?.id;
    want(`GitHub ruleset "${body.name}"`, id && covers(github(`/rulesets/${id}`), body), () =>
      github(id ? `/rulesets/${id}` : '/rulesets', { method: id ? 'PUT' : 'POST', body })
    );
  }
  return steps;
}

/** What Cloudflare lacks: the state bucket, kept private, and the tokens. */
async function cloudflareSteps(cf, account, rotate) {
  const steps = [];

  const buckets = `/accounts/${account}/r2/buckets`;
  if (!(await cf(`${buckets}/${BUCKET}`, { missing: null }))) {
    steps.push({
      what: `R2 bucket ${BUCKET}: made, private`,
      run: () => cf(buckets, { method: 'POST', body: { name: BUCKET } }),
    });
  } else {
    if ((await cf(`${buckets}/${BUCKET}/domains/managed`)).enabled) {
      steps.push({
        what: `R2 bucket ${BUCKET}: public r2.dev address off`,
        run: () =>
          cf(`${buckets}/${BUCKET}/domains/managed`, { method: 'PUT', body: { enabled: false } }),
      });
    }
    if ((await cf(`${buckets}/${BUCKET}/domains/custom`)).domains.length) {
      throw new Error(`${BUCKET} has a public domain, and it holds state: look into that first`);
    }
  }

  const workers = `/accounts/${account}/workers`;
  const workerTag = async () => (await cf(`${workers}/workers/${WORKER}`, { missing: null }))?.id;
  const tag = await workerTag();
  if (!tag) {
    steps.push({
      what: `Worker ${WORKER}: an empty one made, for its token to be limited to`,
      // Uploaded as Wrangler does it: whether Wrangler can deploy to a Worker made with no
      // code at all, as the newer API can, is not documented.
      run: () => cf(`${workers}/scripts/${WORKER}`, { method: 'PUT', body: placeholder() }),
    });
  }

  const [zone] = await cf(`/zones?name=${ZONE}`);
  if (!zone) throw new Error(`the setup token cannot see ${ZONE}: it needs Zone Read on it`);
  const groups = await cf(`/accounts/${account}/tokens/permission_groups`);
  const tokens = [];
  for (let page = 1, got; page === 1 || got.length === 50; page += 1) {
    got = await cf(`/accounts/${account}/tokens?per_page=50&page=${page}`);
    tokens.push(...got);
  }
  // GitHub gives no secret's value, only when it was stored.
  const kept = Object.fromEntries(
    ENVIRONMENTS.map((name) => [
      name,
      Object.fromEntries(
        (github(`/environments/${name}/secrets`, { missing: null })?.secrets ?? []).map(
          (secret) => [secret.name, secret.updated_at]
        )
      ),
    ])
  );

  const values = {
    CLOUDFLARE_ACCOUNT_ID: account,
    R2_STATE_ENDPOINT: `https://${account}.r2.cloudflarestorage.com`,
  };
  for (const environment of ENVIRONMENTS) {
    for (const [name, value] of Object.entries(values)) {
      if (!kept[environment][name]) {
        steps.push({
          what: `GitHub secret ${environment}/${name}`,
          run: () => setSecret(environment, name, value),
        });
      }
    }
  }

  for (const [key, spec] of Object.entries(TOKENS)) {
    const name = TOKEN_PREFIX + key;
    const wanted = (worker) => policies(spec, { account, zone: zone.id, worker, groups });
    // Before anything is changed: a permission Cloudflare does not have stops the run here.
    const now = comparable(wanted(tag));
    const same = tokens.filter((token) => token.name === name);
    if (same.length > 1) throw new Error(`more than one token is named ${name}: delete them`);
    const [existing] = same;
    const secrets = spec.s3 ? S3_SECRETS : [spec.secret];
    const right =
      existing?.status === 'active' &&
      comparable(existing.policies) === now &&
      secrets.every((secret) => isCurrent(kept[spec.environment][secret], existing.issued_on));
    if (right && !rotate) continue;
    steps.push({
      what: `Cloudflare token ${name}: ${existing ? 'remade' : 'made'}, kept in GitHub ${spec.environment}/${secrets.join(' and ')}`,
      run: async () => {
        const path = `/accounts/${account}/tokens`;
        if (existing) await cf(`${path}/${existing.id}`, { method: 'DELETE' });
        const body = { name, policies: wanted(tag ?? (await workerTag())) };
        const made = await cf(path, { method: 'POST', body });
        const parts = spec.s3 ? [made.id, s3Secret(made.value)] : [made.value];
        try {
          secrets.forEach((secret, index) => setSecret(spec.environment, secret, parts[index]));
        } catch (error) {
          // Its value is lost, so the next run is left to make it afresh.
          await cf(`${path}/${made.id}`, { method: 'DELETE' });
          throw error;
        }
      },
    });
  }
  return steps;
}

async function main(command) {
  if (!['plan', 'apply', 'rotate'].includes(command)) {
    console.error('usage: node scripts/setup.mjs [plan | apply | rotate]');
    return 2;
  }
  gh(['auth', 'status']);
  const runtime = process.env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid()}`;
  const file = join(runtime, 'wonkatron/setup-token');
  let token;
  try {
    token = readFileSync(file, 'utf8').trim();
  } catch {
    throw new Error('no setup token in memory: scripts/cloudflare-token.sh store setup');
  }
  const cf = (path, options) => api(token, path, options);

  const accounts = await cf('/accounts');
  if (accounts.length !== 1)
    throw new Error(`the setup token sees ${accounts.length} accounts, not one`);
  const account = accounts[0].id;
  const own = await cf(`/accounts/${account}/tokens/verify`);
  const latest = Date.now() + SETUP_TOKEN_HOURS * 3_600_000;
  if (!own.expires_on || Date.parse(own.expires_on) > latest) {
    throw new Error(`the setup token must expire within ${SETUP_TOKEN_HOURS} hours`);
  }

  const steps = [...githubSteps(), ...(await cloudflareSteps(cf, account, command === 'rotate'))];
  if (!steps.length) console.log('Everything is as scripts/setup.mjs says.');
  for (const { what, run } of steps) {
    if (command !== 'plan') await run();
    console.log(`${command === 'plan' ? 'to do' : 'done'}: ${what}`);
  }
  if (command === 'plan') {
    if (steps.length) console.log('\nnode scripts/setup.mjs apply does these.');
    return 0;
  }
  await cf(`/accounts/${account}/tokens/${own.id}`, { method: 'DELETE' });
  rmSync(file);
  console.log('done: the setup token deleted, from Cloudflare and from memory');
  return 0;
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  main(process.argv[2] ?? 'plan').then(
    (code) => (process.exitCode = code),
    (error) => {
      console.error(`setup: ${error.message}`);
      process.exitCode = 1;
    }
  );
}
