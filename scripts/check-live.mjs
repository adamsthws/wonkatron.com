#!/usr/bin/env node
// Whether what is live is still what this repository says, for the parts OpenTofu does
// not manage (the drift workflow checks its part with a plan). It reads, and changes
// nothing. Its output is public, so it names only the website's own things.
//
//   node scripts/check-live.mjs           the Worker's settings, and the site as served
//   node scripts/check-live.mjs site      the site as served alone, which needs no token
//
// The first needs CLOUDFLARE_API_TOKEN (Workers Metadata Read-Only) and CLOUDFLARE_ACCOUNT_ID.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { api, ZONE } from './lib/cloudflare.mjs';

const root = join(import.meta.dirname, '..');

/** JSON with whole-line comments and trailing commas, as wrangler.jsonc is written. */
export function parseJsonc(text) {
  return JSON.parse(text.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'));
}

export function wranglerConfig() {
  return parseJsonc(readFileSync(join(root, 'wrangler.jsonc'), 'utf8'));
}

/** The headers public/_headers sets on every path, by lower-case name. */
export function parseHeaders(text) {
  const headers = {};
  let everyPath = false;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) everyPath = line.trim() === '/*';
    else if (everyPath) {
      const colon = line.indexOf(':');
      headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    }
  }
  return headers;
}

export function siteHeaders() {
  return parseHeaders(readFileSync(join(root, 'public/_headers'), 'utf8'));
}

/** How the Worker's domains and addresses differ from wrangler.jsonc. */
export function workerDrift(config, domains, subdomain) {
  const drift = [];
  const want = config.routes.map((route) => route.pattern);
  const have = domains.map((domain) => domain.hostname);
  for (const host of want.filter((each) => !have.includes(each))) {
    drift.push(`${host} does not point at the Worker ${config.name}`);
  }
  const extra = have.filter((host) => !want.includes(host)).length;
  if (extra) drift.push(`${extra} domain(s) not in wrangler.jsonc point at the Worker`);
  if (subdomain.enabled !== config.workers_dev) {
    drift.push(`the workers.dev address is ${subdomain.enabled ? 'on' : 'off'}`);
  }
  if (subdomain.previews_enabled !== config.preview_urls) {
    drift.push(`preview URLs are ${subdomain.previews_enabled ? 'on' : 'off'}`);
  }
  return drift;
}

/** How the site, as served, differs from what the repository deploys. */
export async function siteDrift(headers, get = fetch) {
  const drift = [];
  const fetchOne = async (url) => {
    for (let tries = 1; ; tries += 1) {
      try {
        return await get(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
      } catch (error) {
        if (tries === 3)
          throw new Error(`${url}: ${error.cause?.code ?? error.message}`, { cause: error });
      }
    }
  };

  const home = await fetchOne(`https://${ZONE}/`);
  if (home.status !== 200) drift.push(`https://${ZONE}/ answers ${home.status}, not 200`);
  for (const [name, value] of Object.entries(headers)) {
    if (home.headers.get(name) !== value)
      drift.push(`the header ${name} is not as public/_headers says`);
  }

  const path = '/about/?from=drift-check';
  for (const from of [`http://${ZONE}`, `http://www.${ZONE}`, `https://www.${ZONE}`]) {
    const { status, headers: got } = await fetchOne(from + path);
    if (status !== 301 || got.get('location') !== `https://${ZONE}${path}`) {
      drift.push(`${from} does not redirect to the same page on https://${ZONE}`);
    }
  }
  return drift;
}

async function main(siteOnly) {
  const drift = [];
  if (!siteOnly) {
    const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
    if (!token || !account)
      throw new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed');
    const config = wranglerConfig();
    const workers = `/accounts/${account}/workers`;
    drift.push(
      ...workerDrift(
        config,
        await api(token, `${workers}/domains?service=${config.name}`),
        (await api(token, `${workers}/workers/${config.name}`)).subdomain
      )
    );
  }
  drift.push(...(await siteDrift(siteHeaders())));
  for (const each of drift) console.log(`drift: ${each}`);
  if (!drift.length) console.log('What is live is as the repository says.');
  return drift.length ? 1 : 0;
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  main(process.argv[2] === 'site').then(
    (code) => (process.exitCode = code),
    (error) => {
      console.error(`check-live: ${error.message}`);
      process.exitCode = 1;
    }
  );
}
