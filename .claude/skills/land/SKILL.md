---
name: land
description: Collect the finished claude/ branches from cloud sessions, review, combine, fix, test and push them to main, then close their PRs and say which SQL to run. Only the user starts this, by typing /land.
disable-model-invocation: true
---

# Land

The user typing `/land` is their permission to commit, push to `main`, close the landed PRs and delete the landed `claude/` branches, for this run only. `/land 86 87` or `/land <branch>` limits it to those. `/land check` stops before pushing.

`scripts/land.sh` does the mechanical work. It refuses to push code that has not passed every check, or commits that name Claude or Anthropic. Never push any other way, and never edit the script to get past a refusal.

1. **Collect.** `bash scripts/land.sh list`. Tell the user what you found in one line each. Nothing there: say so and stop. Never push from or change the user's own working folder.
2. **Prepare.** `bash scripts/land.sh start`, in the background. It makes a separate copy at `~/synth-land`. Everything below happens there.
3. **Combine.** For each branch, oldest first: `git merge --squash origin/<branch>`, then commit with a plain message and the PR number. Use the user's git identity and no Claude or Anthropic line, co-author or session link. Resolve conflicts by reading both sides. When two branches fix the same thing, keep the better one and drop the other.
4. **Combine SQL.** If several new migrations replace the same function, the last one wins and silently drops the earlier fix: make one version that has all of them. Cover new SQL in `db-tests`. Never run SQL on the live database.
5. **Review.** Read the whole combined diff against `origin/main` for bugs, data loss, privacy and blocking leaks, and web/mobile differences. Prove each problem, fix it, add a test. Larger problems that are already on main: report, do not fix.
6. **Check.** Commit, then `bash scripts/land.sh check` in the background (about 25 minutes). A failure means fix the cause, commit and run it again. Stop after 3 failed attempts on one problem and report. Never weaken or retry a test.
7. **SQL before code.** If the new code breaks without its SQL, stop here, give the user the SQL file to run, and push only after they say it ran.
8. **Push.** `bash scripts/land.sh push`. If main moved, rebase and check again.
9. **Finish.** `bash scripts/land.sh finish <every branch that was fully landed>`. Leave out any branch with work you skipped. Then in the user's folder, `git merge --ff-only origin/main` if it is on `main` and that succeeds without touching their changes.
10. **Confirm and report.** Check that `https://join.getsynth.app` serves the new web code. Then tell the user: what landed, real test results, SQL to run (file links, in order) or "no SQL", whether a TestFlight build is needed, and what was left out.
