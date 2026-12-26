# Dev Container

This directory configures the dev container.

## Base image

[Node.js on Debian](https://mcr.microsoft.com/en-us/artifact/mar/devcontainers/javascript-node/about)

## Installed features

| Feature                   | Purpose                        |
| ------------------------- | ------------------------------ |
| **Git**                   | CLI for Git operations         |
| **gh**                    | CLI for GitHub operations      |
| **Lazygit**               | Terminal UI for Git            |
| **Better Git Line Blame** | Inline Git blame               |
| **Claude Code**           | Claude Code assistant          |
| **Shellcheck**            | Shell script linting           |
| **Prettier**              | Code formatting (runs on save) |
| **Eslint**                | ESLint with auto-fix on save   |
| **Editorconfig**          | Consistent editor settings     |
| **Astro Build**           | Astro framework support        |

## Port forwarding

| Port   | Label          |
| ------ | -------------- |
| `8090` | Web Dev Server |

The dev server (`npm run dev`) starts automatically on container start.

## Mounts & persistence

These directories are persisted to allow the relevant data to survive container rebuilds. They are excluded from Git commits.

| Host path                            | Container path                   | Purpose                                                        |
| ------------------------------------ | -------------------------------- | -------------------------------------------------------------- |
| `$SSH_AUTH_SOCK`                     | `/ssh-agent`                     | SSH agent socket for Git commit signing                        |
| `.devcontainer/data/command-history` | `/command-history`               | Shell history persisted across rebuilds                        |
| `.devcontainer/data/claude-data`     | `/claude-data`                   | Claude config & conversation history persisted across rebuilds |
| `~/.claude/.credentials.json`        | `/claude-data/.credentials.json` | Claude credentials imported from the host                      |
| `~/.gitconfig`                       | `/home/node/.gitconfig_local`    | Git author details and signing config imported from the host   |

## Lifecycle scripts

### `pre-create.sh` (runs on the **host** before the container is created)

Creates the local bind-mount directories and a stub credentials file so Docker does not error if they don't yet exist:

```
.devcontainer/data/claude-data/
.devcontainer/data/command-history/
~/.claude/.credentials.json
```

### `post-create.sh` (runs inside the **container** after creation)

- Fixes ownership of `/command-history` and `/claude-data`
- Configures persistent shell history for both bash and zsh (writes immediately on each command, survives dirty exits)
- Adds `ll` alias (`ls -alhF`)
- Runs `npm install`, which also sets up the Git hooks (husky)
- Runs `scripts/install-tools.sh`: the pinned gitleaks, actionlint and zizmor, in `.tools/bin/`
- Wires up the imported `.gitconfig_local` and sets the SSH signing key from the forwarded agent

## Prerequisites (host machine)

1. **SSH agent running** with your signing key loaded (`ssh-add`). The `SSH_AUTH_SOCK` environment variable must be set so the socket can be bind-mounted.
2. **`~/.claude/.credentials.json`** present (created automatically by Claude Code on first login, or by `pre-create.sh` as an empty stub).
3. **`~/.gitconfig`** present with your author details.
