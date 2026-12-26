#!/bin/bash
# Keeps secrets and private values out of Git, using gitleaks (scripts/install-tools.sh).
#
#   scripts/leak-scan.sh staged          what is staged (pre-commit hook)
#   scripts/leak-scan.sh message FILE    a commit message (commit-msg hook)
#   scripts/leak-scan.sh push            the commits a push sends (pre-push hook, refs on stdin)
#   scripts/leak-scan.sh history         every commit on every branch (CI)
#
# gitleaks reads only a commit's changes, so the last two scan its message as well.
# Uses .gitleaks.local.toml when present (your own values; git-ignored), else .gitleaks.toml.
# Findings are redacted. A false positive is allowlisted in .gitleaks.toml, never skipped
# with --no-verify.
set -euo pipefail

root=$(git rev-parse --show-toplevel)
cd "$root"

gitleaks=$root/.tools/bin/gitleaks
[ -x "$gitleaks" ] || gitleaks=$(command -v gitleaks || true)
if [ -z "$gitleaks" ]; then
  echo "leak-scan: gitleaks is not installed - run scripts/install-tools.sh" >&2
  exit 1
fi

config=.gitleaks.toml
[ -f .gitleaks.local.toml ] && config=.gitleaks.local.toml
args=(--config "$config" --redact --verbose --no-banner --log-level warn)

# scan_commits GIT-LOG-ARGS: the changes and the messages of those commits.
scan_commits() {
  "$gitleaks" git --log-opts="$*" "${args[@]}" .
  git log --format=%B "$@" | "$gitleaks" stdin "${args[@]}"
}

case "${1:-}" in
  staged)
    "$gitleaks" git --pre-commit --staged "${args[@]}" .
    ;;
  message)
    grep -v '^#' "$2" | "$gitleaks" stdin "${args[@]}"
    ;;
  push)
    zero=0000000000000000000000000000000000000000
    while read -r _ local_sha _ remote_sha; do
      [ "$local_sha" = "$zero" ] && continue # a deletion sends nothing
      if [ "$remote_sha" = "$zero" ]; then
        scan_commits "$local_sha" --not --remotes
      else
        scan_commits "$remote_sha..$local_sha"
      fi
    done
    ;;
  history)
    scan_commits --all
    ;;
  *)
    sed -n '2,13p' "$0" >&2
    exit 2
    ;;
esac
