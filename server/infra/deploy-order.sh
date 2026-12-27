#!/usr/bin/env bash
# Deploy order (server.yml, job deploy): is this commit older than the one the live API runs? Several merges close
# together start one Server run each, and the run whose tests end last deploys last, whichever commit it has: on 25 Dec
# 2026 an older commit went live over a newer one that way.
#   deploy-order.sh <commit to deploy> <live commit>   prints "older" or "go"
# Only a commit the live one already contains is "older". Unknown live commit, no answer from GitHub, another branch of
# history: "go", so this check can never keep a fix from the server.
set -uo pipefail
new=${1:-} live=${2:-}
if ! [[ "$new" =~ ^[0-9a-f]{40}$ && "$live" =~ ^[0-9a-f]{40}$ ]] || [ "$new" = "$live" ]; then echo go; exit 0; fi
answer=$(curl -sf --max-time 20 --retry 2 ${GH_TOKEN:+-H "Authorization: Bearer $GH_TOKEN"} \
  "https://api.github.com/repos/$GITHUB_REPOSITORY/compare/$live...$new?per_page=1") || { echo go; exit 0; }
if grep -qE '"ahead_by": *0[,}]' <<< "$answer" && grep -qE '"behind_by": *[1-9]' <<< "$answer"; then echo older; else echo go; fi
