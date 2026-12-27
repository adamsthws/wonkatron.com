#!/bin/bash
# Installs the pinned secrets scanner, workflow linters and OpenTofu into .tools/bin (git-ignored).
# Used by the devcontainer and CI so hooks and CI run identical versions.
# To update: bump the version and replace both checksums from the release page.
set -euo pipefail

GITLEAKS_VERSION=8.30.1
ACTIONLINT_VERSION=1.7.12
ZIZMOR_VERSION=1.33.1
TOFU_VERSION=1.13.13

root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
bin=${1:-$root/.tools/bin}
mkdir -p "$bin"

case "$(uname -m)" in
  x86_64)
    gitleaks_arch=x64 actionlint_arch=amd64 zizmor_arch=x86_64 tofu_arch=amd64
    gitleaks_sha=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
    actionlint_sha=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8
    zizmor_sha=3e6a301c7a820a2501915f5a9de8c0486da82bdec7965f068477538a98743d43
    tofu_sha=a3abfbe70027d0fe860b3c47d8fb4cdc7c306a74cc7ffaf1761cd7a99234088f
    ;;
  aarch64 | arm64)
    gitleaks_arch=arm64 actionlint_arch=arm64 zizmor_arch=aarch64 tofu_arch=arm64
    gitleaks_sha=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080
    actionlint_sha=325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6
    zizmor_sha=aa487c792a7cbbe86e4f8dccd3b66de33b3b51813c090aaa0842d7ea08a3fc35
    tofu_sha=379df860e3b0961bb78d25762a6ef2b670a461cf40df4da9684221b4d9625a8e
    ;;
  *)
    echo "install-tools: unsupported architecture $(uname -m)" >&2
    exit 1
    ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# fetch_tool NAME VERSION URL SHA256: skips a tool already at VERSION.
fetch_tool() {
  local name=$1 version=$2 url=$3 sha=$4
  if [ -x "$bin/$name" ] && [ "$(cat "$bin/.$name-version" 2>/dev/null)" = "$version" ]; then
    return
  fi
  curl -fsSL --retry 3 -o "$tmp/$name.tar.gz" "$url"
  echo "$sha  $tmp/$name.tar.gz" | sha256sum --check --quiet
  mkdir -p "$tmp/$name"
  tar -xzf "$tmp/$name.tar.gz" -C "$tmp/$name"
  install -m 0755 "$(find "$tmp/$name" -type f -name "$name" | head -1)" "$bin/$name"
  echo "$version" > "$bin/.$name-version"
  echo "install-tools: $name $version"
}

fetch_tool gitleaks "$GITLEAKS_VERSION" \
  "https://github.com/gitleaks/gitleaks/releases/download/v$GITLEAKS_VERSION/gitleaks_${GITLEAKS_VERSION}_linux_$gitleaks_arch.tar.gz" \
  "$gitleaks_sha"
fetch_tool actionlint "$ACTIONLINT_VERSION" \
  "https://github.com/rhysd/actionlint/releases/download/v$ACTIONLINT_VERSION/actionlint_${ACTIONLINT_VERSION}_linux_$actionlint_arch.tar.gz" \
  "$actionlint_sha"
fetch_tool zizmor "$ZIZMOR_VERSION" \
  "https://github.com/zizmorcore/zizmor/releases/download/v$ZIZMOR_VERSION/zizmor-$zizmor_arch-unknown-linux-gnu.tar.gz" \
  "$zizmor_sha"
fetch_tool tofu "$TOFU_VERSION" \
  "https://github.com/opentofu/opentofu/releases/download/v$TOFU_VERSION/tofu_${TOFU_VERSION}_linux_$tofu_arch.tar.gz" \
  "$tofu_sha"
