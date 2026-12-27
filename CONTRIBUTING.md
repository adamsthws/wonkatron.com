# Contributing

How changes are made here, by people or AI tools. The repository takes no outside
contributions; this is for its maintainer and the tools working for them.
[AGENTS.md](AGENTS.md) adds what AI tools in particular must know.

## Setting up

The devcontainer does all of this. Elsewhere:

```sh
npm install                # dependencies, and the Git hooks (husky)
npm run install-tools      # pinned gitleaks, actionlint, zizmor and OpenTofu, in .tools/bin/
```

## Before a commit

`npm run lint`, `npm test` and `npm run build`. The hooks run the rest:

- **pre-commit**: the leak scan (`scripts/leak-scan.sh`) on what is staged, then
  Prettier, ESLint and shellcheck on the staged files, actionlint and zizmor on any
  workflow, and `tofu fmt` on OpenTofu files.
- **commit-msg**: the leak scan on the message.
- **pre-push**: the leak scan on every commit the push sends.

A failing check or hook is fixed at its cause. Never skip it with `--no-verify`, and
never loosen or delete it to let a change through. A leak-scan false positive is
allowlisted in `.gitleaks.toml`, with a comment saying why.

## Commits and history

The history should read as a list of features and fixes, each whole.

- **One cohesive change per commit**: one feature or one fix, self-contained, with
  its tests, docs and config. The message says what and why, under a short subject
  prefixed with the area it touches (`Lint: ...`, `Deps: ...`).
- **Unpushed work is tidied before it is pushed.** A fix, follow-up or doc change to
  an unpushed commit is squashed into that commit (`git commit --fixup`, then
  `git rebase --autosquash`). The history never shows a change made and then undone.
- **Pushed history is never rewritten.** Fix forward with a new commit.
- **A bug found along the way**, unrelated to the task, gets a commit of its own.
- **Stage only what you changed**, file by file or hunk by hunk. Never `git add -A`
  or `git commit -a`, because someone may be editing the same checkout.
- **Before rewriting history**, make a backup branch
  (`backup/<branch>-before-<what>-<date>`). Afterwards, check the tree is unchanged
  (`git diff <old tip> <new tip>` is empty) unless a change was meant.
- **Commits are signed.** A rewritten commit is signed again.
- **No attribution lines**: no `Co-Authored-By`, `Generated with` or similar in a
  commit, pull request or comment. Whoever commits a change answers for it.

## GitHub

- **The repository is `adamsthws/wonkatron.com`.**
- **Workflows pin each action to a commit**, with its version beside it.
  Dependabot moves them, the npm packages, the OpenTofu provider and the
  devcontainer features, 3 days after each release.
- **Minor and patch updates merge themselves**, and deploy, 3 days after their
  last change with their checks passed (`scripts/merge-updates.mjs`). Label one `hold` to stop it.
  Major versions, the OpenTofu provider and the workflows' actions wait for a person.
- **gitleaks, actionlint, zizmor and OpenTofu are pinned in
  `scripts/install-tools.sh`** with their checksums. The tools-update workflow opens a
  pull request when one has a new release, and OpenTofu's must be signed with its key
  (`scripts/opentofu.asc`). The hooks and CI use the same copies.
- **`overrides` in `package.json`** hold fixed versions of packages whose parent has not
  taken them yet. Remove each once `npm audit` is clean without it.
- **CI stays fast**: Linux runners only.
- **A push to `main` deploys**: the deploy workflow runs the checks, then OpenTofu,
  then Wrangler ([infra/README.md](infra/README.md)).

## Code

- **Astro with Bootstrap**, on the Node version in `.nvmrc`.
- **Where a design could go more than one way, take the idiomatic one**: the usual
  way of Astro and of the code around it.

## Writing

British English. Docs, comments and commit messages match what is here already:
plain, compact sentences that say what something does and why. Keep comments as
sparing as the code around them.
