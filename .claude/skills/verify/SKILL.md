---
name: verify
description: Prove a Synth change works by running it, before saying it is done or before the user commits. Use after any code, SQL or config change in this repo (web, mobile, api, backend, supabase). Picks the right checks for the files touched, runs them, and reports what ran and what did not.
---

# Verify

A change is not done until it has been run. Typecheck alone is not verification.

## 1. Pick checks from the diff

Run `git status --short` and match the touched paths:

| Touched | Run |
|---|---|
| `src/**`, `index.html`, `vite.config.ts` | web typecheck, `npm test`, `npm run test:e2e`, `npm run build` |
| `api/**`, `packages/synth-shared/**` | `npm test`, web typecheck |
| `backend/**` | `node -e "require('./backend/<changed file>')"` loads; start `npm run backend:dev` if a route changed |
| `apps/admin/**` | `npm run admin:build` |
| `mobile/**` | mobile typecheck, `npm run test:e2e:mobile`, `npm run mobile:bundle:ios` (section 3) |
| `supabase/migrations/**` | add the file to `PENDING_MIGRATIONS` in `db-tests/core-rules.test.mjs`, then `npm run test:db`; SQL test in a rolled-back transaction (section 4) |
| `vercel.json`, headers, `.gitignore` | `npm run security:audit`; after deploy, load the live page |
| any | `npm run security:audit` |

Core features and where they are proven (web and mobile must both have it):

| Feature | Rules | Browser tests |
|---|---|---|
| Signup, onboarding | `packages/synth-shared/src/onboardingRules.test.ts`, `db-tests/username-rule.test.mjs` | `onboarding`, `signup-username` (web and mobile, no account needed) |
| Friends, blocking, reports, review privacy | `db-tests/core-rules.test.mjs` | `blocked-users` |
| RSVP | `db-tests/core-rules.test.mjs` | `rsvp` |
| Event guest list | `packages/synth-shared/src/eventGuests.test.ts` | `guest-list` (faked backend, needs no account) |
| Reviews | `db-tests/core-rules.test.mjs` | `review-edit`, `review-draft` (web), `review-opener` |
| Feed | none yet | `feed` (web), `feed-offline` (mobile), `signed-in` (web), `tabs` (mobile) |
| Calendar | `packages/synth-shared/src/calendarRows.test.ts` | `calendar-offline` (web), `calendar` |
| Artist and venue pages | none yet | `search` (web), `review-opener` |
| Notifications | `api/_lib/pushCaps.test.ts`, `api/_lib/pushTicket.test.ts`, `db-tests/event-reminders.test.mjs`, `db-tests/notification-rules.test.mjs`, `packages/synth-shared/src/notificationNavigation.test.ts` | `notification-taps`, `notification-settings`, `notification-list` (faked backend, web and mobile) |
| Chat | `packages/synth-shared/src/chatPeers.test.ts`, block rules | `chat`, `chat-actions`, `chat-switching` (web), `chat-live` (mobile) |

## 2. Commands

- Web typecheck: `npx tsc --noEmit -p tsconfig.app.json` — compare to the baseline count of pre-existing errors; only new errors in touched files matter.
- Mobile typecheck: `cd mobile && npx tsc --noEmit` — known pre-existing: typed-route errors in `app/_layout.tsx`, `/entity-followers`, tabPress.
- Unit tests: `npm test` (node test runner).
- Database rules: `npm run test:db` (~25 s). Rebuilds the live schema in memory and checks every reachable friend/block state, every RSVP change and every review viewer against the real SQL. New rule about who can see or do what: add it here. Refresh `db-tests/live-schema.sql` with `export-schema.sql` after the user runs migrations.
- E2E (web): `npm run test:e2e`. Starts Vite on :5174 (or reuses a running one). `e2e/smoke.spec.ts` needs no account. `e2e/signed-in.spec.ts` and `e2e/onboarding.spec.ts` run only with `E2E_EMAIL` / `E2E_PASSWORD` in `.env.local` (the dedicated test account — never a real user's). `onboarding.spec.ts` resets that account's onboarding flags, walks profile, genre, artist follow, all 7 tour steps and each tab, and checks the genre signal landed in `user_preference_signals`. `search.spec.ts` searches "phish" from the Home search bar, checks a result-tab switch does not re-run the search, and opens the artist page. Against a deploy: `E2E_BASE_URL=https://join.getsynth.app npm run test:e2e`.
- If Chromium is missing: `npx playwright install chromium`.
- No account? `e2e/helpers/fakeBackend.ts` fakes sign-in and the database for web and mobile specs (`feed`, `chat`, `calendar`). These run anywhere and never touch live data.
- Add an E2E test in `e2e/` for any new user flow you build (onboarding step, form, modal). Use `getByPlaceholder` / `getByRole`, assert visible results, collect `pageerror`.

## 3. Mobile (Expo)

Runs on Windows, no Mac needed:

- `npm run test:e2e:mobile`: drives the real Expo app through react-native-web at iPhone size (port 8090) with the test account. Specs are in `e2e-mobile/`; screenshots land in `test-results/mobile/`. Look at them. For a changed screen, add or extend a spec that opens it and asserts loaded content, not skeletons.
- `npm run mobile:bundle:ios`: compiles the real iOS JavaScript bundle. Catches bad imports and syntax that the web build can miss (`Platform.OS === 'ios'`, `.ios.tsx` files).
- The first Metro compile takes minutes. Run both commands in the background, one after the other: together they starve the CPU. A dev server left running on :8090 is reused and makes later runs much faster.

These do NOT run native iOS code. `Alert.alert` does nothing on web, and maps, push, Apple sign-in, contacts, camera, haptics, keyboard avoidance and safe areas are stubbed or different. If the change touches those, or `mobile/ios/**`, `app.json` or a native dependency, mark it "not device-verified" and give the user exact TestFlight steps (what to tap, what they should see). If `npx eas-cli simulator:availability --json` (run in `mobile/`) says `available: true`, use a cloud iOS simulator instead (skill `expo:eas-simulator`).

## 4. SQL / migrations

Never run against production without the user. Hand the user a self-undoing test:

```sql
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<user uuid>', 'role', 'authenticated')::text, true);
set local role authenticated;
-- the statement that must succeed or fail
rollback;
```

State the expected result (row count or error code) before they run it.

## 5. Rules

- Never edit a test or check to make it pass. Fix the code, or explain why the check is wrong and ask.
- No retries, sleeps or `retries > 0` for flaky tests. Find the cause, or delete the test and say why.
- Still failing after 3 fix attempts: stop and bring it to the user with the output.
- Never commit or push (the user does), except inside `/land`.
- Windows: Application Control can block freshly downloaded native `.node` files (e.g. Rollup). That is a machine policy, not a code failure — report it and note Vercel builds on Linux.

## 6. Report

End with a short list: each check, the command, pass/fail, and anything not verified (e.g. "not run on a device").
