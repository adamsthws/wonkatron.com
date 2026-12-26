#!/bin/bash
set -e

# Setup data directories
sudo chown "$(whoami):$(whoami)" /command-history /claude-data
touch /command-history/.shell_history

# Update variables in .bashrc and .zshrc
update_rc_var() {
  local file="$1" var="$2" val="$3"
  if grep -qE "^(export )?${var}=" "$file" 2>/dev/null; then
    sed -i -E "s|^(export )?${var}=.*|\1${var}=${val}|" "$file"
  else
    echo "${var}=${val}" >> "$file"
  fi
}

# Bash configuration (persist history across sessions etc)
update_rc_var ~/.bashrc HISTFILE /command-history/.shell_history
update_rc_var ~/.bashrc HISTSIZE 10000
update_rc_var ~/.bashrc HISTFILESIZE 10000
grep -q 'histappend' ~/.bashrc || echo 'shopt -s histappend' >> ~/.bashrc
grep -q 'history -a' ~/.bashrc || cat >> ~/.bashrc << 'BASHRC'
# Persist bash history immediately (survives dirty exits); appends to any existing PROMPT_COMMAND
[[ "${PROMPT_COMMAND}" != *"history -a"* ]] && PROMPT_COMMAND="${PROMPT_COMMAND:+$PROMPT_COMMAND; }history -a; history -n"
BASHRC
grep -q "^alias ll=" ~/.bashrc || echo "alias ll='ls -alhF'" >> ~/.bashrc

  # Zsh configuration (persist history across sessions etc)
  if [ -f ~/.zshrc ]; then
    update_rc_var ~/.zshrc HISTFILE /command-history/.shell_history
    update_rc_var ~/.zshrc HISTSIZE 10000
  update_rc_var ~/.zshrc SAVEHIST 10000
  grep -q 'setopt' ~/.zshrc || echo 'setopt SHARE_HISTORY' >> ~/.zshrc
  grep -q "^alias ll=" ~/.zshrc || echo "alias ll='ls -alhF'" >> ~/.zshrc
fi

# Install npm dependencies (also sets up the Git hooks) and the pinned leak scan and workflow linters
npm install
scripts/install-tools.sh

# Git configuration
grep -q 'gitconfig_local' ~/.gitconfig 2>/dev/null || git config --global include.path /home/node/.gitconfig_local
git config --global user.signingKey "key::$(ssh-add -L | head -1)"
