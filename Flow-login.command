#!/bin/zsh
# Owner-only helper on the local Docker host.
set -eu
cd -- "${0:A:h}"
export PATH="/usr/local/bin:/opt/homebrew/bin:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin:$PATH"
if [[ ! -t 1 ]]; then
  print -u2 'Double-click Flow-login.command in Finder to open it in Terminal.'
  exit 1
fi
printf '\033[?1049h\033[H\033[2J'
trap 'printf "\033[?1049l"' EXIT
printf 'Flow • Workspace owner\n\n'
if ! command -v node >/dev/null || ! command -v docker >/dev/null; then
  printf 'Install Node.js and start Docker Desktop first. See README.md for setup.\n'
elif ! node scripts/password.js; then
  printf '\nStart Flow with npm run local before opening this file.\n'
fi
printf '\nPress Return to hide this screen.\n'
read -r
