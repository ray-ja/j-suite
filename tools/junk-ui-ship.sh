#!/bin/bash
# Ship a junkrj front-end branch to production. The guardrails live here, not in trust:
#   only junk.html, js/junk/*, assets/junk/* may differ from main; syntax + tests must pass;
#   main must be clean and the branch must fast-forward. Usage: tools/junk-ui-ship.sh junkrj/<name> [--check]
set -euo pipefail
BR="${1:?usage: junk-ui-ship.sh junkrj/<branch>}"
case "$BR" in junkrj/*) ;; *) echo "only junkrj/* branches"; exit 1 ;; esac
cd /home/rzy/j-suite
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh" >/dev/null
if git status --porcelain --untracked-files=no | grep -q .; then echo "main checkout has uncommitted tracked changes; ask j-suite"; exit 1; fi
[ "$(git symbolic-ref --short HEAD)" = main ] || { echo "main checkout is not on main; ask j-suite"; exit 1; }
git fetch -q origin
git merge-base --is-ancestor main "$BR" || { echo "$BR does not fast-forward from main: rebase it on main first"; exit 1; }
bad=$(git diff --name-only main "$BR" | grep -vE '^(junk\.html|js/junk/[^/]+\.(js|css)|assets/junk/.+)$' || true)
[ -z "$bad" ] || { echo "Blocked, outside the junk front end:"; echo "$bad"; exit 1; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
git archive "$BR" | tar -x -C "$tmp"
for f in $(git diff --name-only --diff-filter=d main "$BR" | grep '\.js$' || true); do node --check "$tmp/$f"; done
( cd "$tmp" && cp /home/rzy/j-suite/node_modules -r . 2>/dev/null || true; node junk-crew-tests.js | tail -1 | grep -q ' 0 failed' ) || { echo "junk-crew-tests failed on $BR"; exit 1; }
( cd "$tmp" && node load-smoke-tests.js | grep -q ' 0 failed' ) || { echo "load-smoke-tests failed on $BR"; exit 1; }
[ "${2:-}" = "--check" ] && { echo "checks passed for $BR (not shipped)"; exit 0; }
git merge -q --ff-only "$BR"
git push -q origin main
"$HOME/deploy.sh" | tail -2
code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:4000/junk)
[ "$code" = 200 ] && echo "shipped $BR, /junk 200" || { echo "WARNING: /junk returned $code after deploy, tell j-suite now"; exit 1; }
