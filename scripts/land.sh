#!/usr/bin/env bash
# Combines cloud claude/ branches in a separate copy, tests them, and pushes to main.
# Used by the /land skill (.claude/skills/land/SKILL.md). Commands: list, start, check, push, finish.
set -uo pipefail
REPO=$(git rev-parse --show-toplevel)
W="$HOME/synth-land"; L="$HOME/synth-land-logs"
GH=$(command -v gh || echo "/c/Program Files/GitHub CLI/gh.exe")
die() { echo "STOP: $*" >&2; exit 1; }
busy() { curl -s -m 3 -o /dev/null "localhost:$1"; }
typecheck() { # $1 = name; error lines without positions, so moved code does not look new
  (cd "$W" && npx tsc --noEmit -p tsconfig.app.json) > "$L/web-$1.txt" 2>&1 & local a=$!
  (cd "$W/mobile" && npx tsc --noEmit) > "$L/mobile-$1.txt" 2>&1 & wait $a $!
  for s in web mobile; do grep 'error TS' "$L/$s-$1.txt" | sed -E 's/\([0-9]+,[0-9]+\)//' | sort > "$L/$s-$1.errors"; done
}

case "${1:-}" in
list)
  git fetch -q --prune origin
  for b in $(git for-each-ref --format='%(refname:short)' refs/remotes/origin/claude/); do
    echo "$b | $(git log -1 --format='%ad %s' --date=short "$b") | $(git diff --name-only "origin/main...$b" | grep -c '\.sql$') SQL"
  done ;;

start)
  [ -e "$W" ] && die "$W already exists: a landing is in progress. Run finish first if it is abandoned."
  git fetch -q --prune origin
  git worktree add -q --detach "$W" origin/main || die "could not create $W"
  mkdir -p "$L"; cp "$REPO/.env.local" "$W/" || die "no .env.local to copy"
  [ -f "$REPO/mobile/.env.local" ] && cp "$REPO/mobile/.env.local" "$W/mobile/"
  (cd "$W" && npm ci --no-audit --no-fund > "$L/npm.txt" 2>&1) || die "npm ci failed, see $L/npm.txt"
  (cd "$W/mobile" && npm ci --no-audit --no-fund > "$L/npm-mobile.txt" 2>&1) || die "mobile npm ci failed, see $L/npm-mobile.txt"
  typecheck main
  echo "ready: $W at $(git -C "$W" rev-parse --short HEAD)" ;;

check)
  cd "$W" || die "run start first"
  [ -z "$(git status --porcelain)" ] || die "commit everything in $W first, so what is tested is what is pushed"
  busy 5174 && die "port 5174 is in use: tests would hit another copy"
  busy 8090 && die "port 8090 is in use: tests would hit another copy"
  rm -f "$L/passed"; bad=0
  ok() { if [ "$2" = 0 ]; then echo "PASS $1"; else echo "FAIL $1 (see $L/$1.txt)"; bad=1; fi; }
  run() { local n=$1; shift; "$@" > "$L/$n.txt" 2>&1; local r=$?; ok "$n" $r; [ $r = 0 ] || touch "$L/failed"; }
  rm -f "$L/failed"

  typecheck new
  for s in web mobile; do
    comm -13 "$L/$s-main.errors" "$L/$s-new.errors" > "$L/$s-types.txt"; [ -s "$L/$s-types.txt" ]; ok "$s-types" $((1 - $?))
  done
  run unit npm test & run db npm run test:db & run security npm run security:audit & wait
  run build npm run build

  npm run dev > "$L/vite.txt" 2>&1 &
  for _ in $(seq 90); do busy 5174 && break; sleep 1; done
  npx playwright test smoke --reporter=line --output=test-results/warm > "$L/warm.txt" 2>&1 # first compile is slower than a test's time limit
  needs='E2E_EMAIL|seedEnvMissing|openerEnvMissing' # these share one live test account, so they must not overlap each other
  run web-signed npx playwright test $(grep -lE "$needs" e2e/*.spec.ts) --reporter=list --output=test-results/signed &
  s=$!
  run web-faked npx playwright test $(grep -LE "$needs" e2e/*.spec.ts) --reporter=list --output=test-results/faked
  wait $s
  pid=$(netstat -ano | grep -E ':5174 .*LISTENING' | awk '{print $NF}' | head -1)
  [ -n "$pid" ] && taskkill //PID "$pid" //T //F > /dev/null 2>&1

  # Two halves with a fresh server each: Metro runs out of memory during one long run.
  specs=(e2e-mobile/*.spec.ts); half=$((${#specs[@]} / 2))
  run mobile-1 npx playwright test -c playwright.mobile.config.ts "${specs[@]:0:half}" --reporter=list --output=test-results/m1
  run mobile-2 npx playwright test -c playwright.mobile.config.ts "${specs[@]:half}" --reporter=list --output=test-results/m2
  run ios-bundle npm run mobile:bundle:ios
  grep -hE '^\s+[0-9]+ (passed|failed|skipped|flaky|did not run)' "$L"/web-signed.txt "$L"/web-faked.txt "$L"/mobile-[12].txt
  [ $bad = 0 ] && [ ! -e "$L/failed" ] || die "checks failed, nothing may be pushed"
  git rev-parse 'HEAD^{tree}' > "$L/passed"; echo "ALL CHECKS PASSED for $(git rev-parse --short HEAD)" ;;

push)
  cd "$W" || die "run start first"
  [ -z "$(git status --porcelain)" ] || die "uncommitted changes in $W"
  [ "$(cat "$L/passed" 2>/dev/null)" = "$(git rev-parse 'HEAD^{tree}')" ] || die "this exact code has not passed check"
  git fetch -q origin
  git merge-base --is-ancestor origin/main HEAD || die "main moved: rebase onto origin/main and run check again"
  [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ] || die "nothing to push"
  git log origin/main..HEAD --format='%an %ae %cn %ce%n%B' | grep -iE 'claude|anthropic|co-authored' && die "a commit names Claude or Anthropic"
  git diff --name-only origin/main HEAD | grep -E '(^|/)\.env|^graphify-out/' && die "these files must not be pushed"
  git push origin HEAD:refs/heads/main || die "push failed"
  echo "PUSHED $(git rev-parse --short HEAD)"; git diff --name-only --diff-filter=AM origin/main@{1} HEAD -- '*.sql' 2>/dev/null | sed 's/^/SQL: /' ;;

finish)
  # finish [branch...]: closes the PRs and deletes the cloud branches that were just landed, then removes the copy.
  shift
  if [ $# -gt 0 ]; then
    git fetch -q origin
    [ "$(git -C "$W" rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || die "the landed code is not on main, so no branch was touched"
    "$GH" auth status > /dev/null 2>&1 || die "GitHub is not logged in: run gh auth login --web --git-protocol https"
    for b in "$@"; do
      case "$b" in claude/*) ;; *) die "$b is not a claude/ branch" ;; esac
      n=$("$GH" pr list --head "$b" --state open --json number -q '.[].number')
      for p in $n; do "$GH" pr close "$p" --comment "Landed on main in $(git rev-parse --short origin/main)." || die "could not close #$p"; done
      git push -q origin --delete "$b" && echo "landed and removed $b"
    done
  fi
  git worktree remove --force "$W" 2>/dev/null; rm -rf "$W" "$L"; git worktree prune; echo "cleaned up" ;;
*) die "usage: bash scripts/land.sh list|start|check|push|finish [branches]" ;;
esac
