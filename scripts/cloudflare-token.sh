#!/bin/bash
# Keeps a Cloudflare API token in memory for this login session, so it never reaches
# a file on disk, a command line, shell history or an AI assistant's chat.
#
#   scripts/cloudflare-token.sh store read     a read-only token, for looking at the account
#   scripts/cloudflare-token.sh store setup    the short-lived token scripts/setup.mjs uses
#   scripts/cloudflare-token.sh clear          forget both
#
# Run it in a terminal of your own: it asks at a hidden prompt. The token goes in
# $XDG_RUNTIME_DIR, a RAM filesystem only you can read, emptied when you log out. Under
# memory pressure the system can move it to swap, so give the token a short expiry too.
set -euo pipefail

runtime=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
if [ "$(stat -f -c %T "$runtime" 2>/dev/null)" != tmpfs ]; then
  echo "cloudflare-token: $runtime is not in memory here, so nothing was stored" >&2
  exit 1
fi
dir=$runtime/wonkatron

case "${1:-} ${2:-}" in
  "store read" | "store setup")
    if [ ! -t 0 ]; then
      echo "cloudflare-token: run this in a terminal, where it can ask for the token" >&2
      exit 1
    fi
    read -rsp "Cloudflare token ($2), not shown: " token
    echo
    if ! [[ "$token" =~ ^[A-Za-z0-9_-]{37,}$ ]]; then
      echo "cloudflare-token: that is not a token's value, so nothing was stored" >&2
      exit 1
    fi
    umask 077
    mkdir -p "$dir"
    printf '%s' "$token" > "$dir/$2-token"
    echo "Stored in memory. Forget it with: scripts/cloudflare-token.sh clear"
    ;;
  "clear ")
    rm -f "$dir/read-token" "$dir/setup-token"
    echo "Forgotten here. Delete the token in Cloudflare too, if it has not expired."
    ;;
  *)
    sed -n '2,12p' "$0" >&2
    exit 2
    ;;
esac
