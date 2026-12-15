#!/bin/sh
# Local, read-only snapshot. No network, automatic staging or file changes.
set -eu
cd "$(git rev-parse --show-toplevel)"
cat docs/HANDOFF.md
printf '\nCurrent checkout and untracked files\n'
git status --short --branch
printf '\nRecent commits\n'
git --no-pager log -5 --oneline
printf '\nStaged changes\n'
git --no-pager diff --cached --stat
printf '\nUnstaged changes\n'
git --no-pager diff --stat
