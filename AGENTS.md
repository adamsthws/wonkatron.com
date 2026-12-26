# For AI assistants working on this repository

What an assistant (Claude Code, Codex, Cursor, Copilot, Gemini, Aider) needs to know
before changing anything here, on top of what [CONTRIBUTING.md](CONTRIBUTING.md) asks
of everyone. Read that first: it covers commits, history, hooks and checks.

## Private things never reach the repository

The repository is public, and the site is served through a Cloudflare account that
also fronts private infrastructure.

- **Never read `.env*`, `.dev.vars*`, `.gitleaks.local.toml` or
  `.devcontainer/data/`.** The last holds Claude's credentials, IDE tokens and shell
  history. The ignore files beside this one and `.claude/settings.json` keep tools
  out of all of them.
- **Never commit a Cloudflare API token, tunnel token or tunnel ID, an account's
  email, a home or server IP address, or the details of the old WordPress server.**
  Secrets reach deployments through environment variables or Cloudflare's secret
  store, never through a committed file. Infrastructure state files are never
  committed.
- **Examples use made-up values**: `example.com`, addresses from `192.0.2.0/24` or
  `203.0.113.0/24`, never a real one.
- **The leak scan stops a commit that holds a secret.** Take the secret out; never
  pass `--no-verify` to get past a finding.

## Cloudflare and the live site

- **Ask before changing anything in the live Cloudflare account**: DNS, tunnels,
  Pages or Workers projects, rules. A deleted DNS record or tunnel takes the site
  down.
- **Infrastructure is changed through code** in this repository, never by hand in
  the dashboard, so the repository always says what is deployed.

## Git

- **Never push, and never force-push, without being asked.**
- **Commit only when asked**, and then follow CONTRIBUTING.md: one feature or fix
  per commit, with unpushed follow-ups squashed into the commit they belong to.
