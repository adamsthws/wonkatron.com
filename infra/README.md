# Infrastructure

The website's part of Cloudflare, as code. The repository is public, so it covers
the website only, and holds nothing private:

| What                                                                                                              | Where                                   | Applied by                  |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------- | --------------------------- |
| The site: a Worker serving `dist/`                                                                                | [`wrangler.jsonc`](../wrangler.jsonc)   | Wrangler (`npm run deploy`) |
| Its custom domains, `wonkatron.com` and `www`                                                                     | [`wrangler.jsonc`](../wrangler.jsonc)   | Wrangler                    |
| Security headers, HSTS included                                                                                   | [`public/_headers`](../public/_headers) | Wrangler, with the site     |
| The redirect from www to the apex                                                                                 | [`main.tf`](main.tf)                    | OpenTofu                    |
| HTTPS always, TLS 1.2 or later, browser caching, and hotlink protection and Always Online off, for the whole zone | [`main.tf`](main.tf)                    | OpenTofu                    |

Everything else in the zone (mail records and other DNS) is managed by hand in the
dashboard, and never imported here.

The [deploy workflow](../.github/workflows/deploy.yml) runs on each push to `main`:
the leak scan and lint, a build, then `tofu apply`, then `wrangler deploy`. The log is
public, so it shows only the plan's totals: run a plan locally to see more. The repository
is public too, so nothing private goes in `infra/`.

The [drift workflow](../.github/workflows/drift.yml) checks daily, with tokens that only
read, that what is live is still what `main` says: the redirect and zone settings, the
Worker's domains and addresses, and the headers and redirects the site is served with. It
fails on a difference and changes nothing. Undo a change made by hand by running the deploy
workflow, or keep it by writing it here.

## State

OpenTofu's state is in the private R2 bucket `wonkatron-tofu-state`, never in the
repository. It holds every managed value in plain text. The S3 backend's lockfile
stops two runs applying at once.

## Setting up

[`scripts/setup.mjs`](../scripts/setup.mjs) makes what the first deploy needs, and says
what each part is for: the state bucket, an empty Worker, a Cloudflare token for each
job, and GitHub's environments, secrets, Dependabot settings and rules for `main`. It
changes only what differs, so it can be run again at any time, to check or to repair.

Cloudflare makes the first token only in its dashboard, so that one is by hand. The
script deletes it when done.

1. In the dashboard, **Manage Account → Account API Tokens → Create Token**: a custom
   token, expiring within a day (the script refuses one that lasts longer), with:

   | Scope                     | Permission         | Access | For                              |
   | ------------------------- | ------------------ | ------ | -------------------------------- |
   | Account                   | Account API Tokens | Edit   | making the tokens for each job   |
   | Account                   | Workers R2 Storage | Edit   | the state bucket                 |
   | Account                   | Workers Admin      |        | the empty Worker (Editor cannot) |
   | Zone `wonkatron.com` only | Zone               | Read   | finding the zone                 |

   Workers Admin was once called Workers Scripts Edit.

2. Keep it in memory, never in a file on disk:

   ```sh
   scripts/cloudflare-token.sh store setup
   ```

3. With `gh` logged in as an admin of the repository:

   ```sh
   npm run setup            # what it would do
   npm run setup apply      # do it, then delete the setup token
   ```

`npm run setup rotate`, with a new setup token, gives every Cloudflare token a new value.

## Running OpenTofu locally

Make two tokens in the dashboard that only read and expire soon: an API token (_Zone →
Zone → Read_, _Zone → Zone Settings → Read_ and _Zone → Dynamic URL Redirects → Read_,
for the zone only) and an R2 token (_Object Read only_, for the state bucket only). Copy
[`.env.example`](../.env.example) to `.env` (git-ignored), fill it in, then:

```sh
set -a; . ./.env; set +a
.tools/bin/tofu -chdir=infra init
.tools/bin/tofu -chdir=infra plan -lock=false   # a token that only reads cannot lock
```

Apply from the deploy workflow, so `main` always says what is live.
