#!/bin/bash
set -e

#Setup data directories
mkdir -p ~/.claude
mkdir -p .devcontainer/data/claude-data
mkdir -p .devcontainer/data/command-history
touch ~/.claude/.credentials.json
