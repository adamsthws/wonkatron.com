# For AI assistants working on this repository

What an assistant (Claude Code, Codex, Cursor, Copilot, Gemini, Aider) needs to know
before changing anything here, on top of what [CONTRIBUTING.md](CONTRIBUTING.md) asks
of everyone. Read that first: it covers commits, history, hooks and checks.

## Private things never reach the repository

The repository is public, and the site is served through a Cloudflare account that
also fronts private infrastructure.

- **Never read `.env` or any of its variants, `.dev.vars*`, `.gitleaks.local.toml`,
  state or `*.tfvars` files, or `.devcontainer/data/`.** The last holds Claude's
  credentials, IDE tokens and shell history. The ignore files beside this one and
  `.claude/settings.json` keep tools out of them. `.env.example` is the exception:
  it holds names only, never values, and is kept in step with what `.env` needs.
- **Never commit a Cloudflare API token, tunnel token or tunnel ID, an account's
  email, a home or server IP address, or the details of the old WordPress server.**
  Secrets reach deployments through environment variables or Cloudflare's secret
  store, never through a committed file. Infrastructure state files are never
  committed.
- **A Cloudflare token given for a task is read from memory** (`scripts/cloudflare-token.sh`),
  straight into the command that uses it, and never printed. The `setup` token is for the
  maintainer's own runs of `scripts/setup.mjs`.
- **Examples use made-up values**: `example.com`, addresses from `192.0.2.0/24` or
  `203.0.113.0/24`, never a real one.
- **The leak scan stops a commit that holds a secret.** Take the secret out; never
  pass `--no-verify` to get past a finding.

## Cloudflare and the live site

- **Ask before changing anything in the live Cloudflare account**: DNS, Workers,
  rules, settings. That includes `tofu apply` and `wrangler deploy`, which the
  deploy workflow runs from `main` anyway. `tofu plan` is fine.
- **The website's infrastructure is changed through code**
  ([infra/README.md](infra/README.md)), never by hand in the dashboard, so the
  repository always says what is deployed.
- **Only the website is managed here.** Never import mail or other DNS records:
  they would be published. A zone-wide setting the
  website relies on belongs in `infra/`, with a note that it covers the whole zone.
- **OpenTofu state stays in R2.** Never write it, a plan file or `*.tfvars` into
  the repository.

## Git

- **Never push, and never force-push, without being asked.**
- **Commit only when asked**, and then follow CONTRIBUTING.md: one feature or fix
  per commit, with unpushed follow-ups squashed into the commit they belong to.
