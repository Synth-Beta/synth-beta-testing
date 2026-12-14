# Newsletter editorial planner

The weekly Synth Setlist is built by a deterministic planner, not by filling a fixed template. Editorial diversity is enforced in code and checked on the rendered text. Prompts and copy variants never carry the rules.

Code lives in `apps/admin/src/lib/newsletterEdition/planner/`. `generateDraftsFromSource` uses it by default. Pass `engine: "legacy"` to use the old composer.

## Pipeline

`planEdition(input)` in `pipeline.ts`:

1. **Profile** (`profile.ts`). Builds one taste and activity profile from reviews (rating, genres, tags, setlists, venues, cities), saved and going events, follows, listening (short vs long term), onboarding, bucket list, friends (counts only), location and recent changes in taste. The top artist is one signal, not the identity.
2. **History** (`history.ts`). Reads only *delivered production* editions. The window is the last 4 editions, 90 days for songs, and 12 editions for anecdotes. News and personal statistics never repeat.
3. **Candidates** (`candidates.ts`, `library.ts`). Builds a pool across 17 categories: upcoming concert, interested reminder, review reminder, emerging artist, deep cut, historic performance, artist connection, music news, local scene, concert memory, personality insight, venue spotlight, anniversary, behind the music, social connection, outside your comfort zone and milestone. Curated library items are added to real user and event data. Every candidate carries its evidence, canonical artist keys, a topic fingerprint, and any song, event or news identifiers.
4. **Screening.** Hard history rules reject candidates before scoring. Rejections are recorded with reasons.
5. **Scoring and selection** (`select.ts`). Scores are relevance 0.38, novelty 0.22, timeliness 0.20 and quality 0.12, plus a balance term across familiar, adjacent, personal, timely and unexpected content, minus a similarity penalty against what is already selected. Selection is greedy and constrained: one section per artist, a distinct category, purpose and subject, no topic overlap, and one concert-led section when eligible. The result is 5 to 7 sections. Fewer than 4 means withheld.
6. **Writing** (`write.ts`). Titles and copy are generated for the chosen content from rotating variants. Variants and intro openings used recently are avoided.
7. **Validation** (`validate.ts`). Runs on the rendered text and links. See below.
8. **Repair.** Failing sections are replaced with the next candidate (up to 6 attempts). If the edition still fails, `edition` is `null` and the newsletter is **withheld**.
9. **Persist.** The edition carries a `history` source (`PersistedHistory`). The database trigger copies it into `newsletter_content_history` and marks it delivered only after the send succeeds.

## Mandatory validation

Hard violations fail the edition:

- An artist (canonical id, alias, spelling variant or featured act) appears in more than one section, including the intro.
- Repeated category, editorial purpose, primary subject, title, or overlapping topic fingerprint.
- Song repeated within 90 days. News story repeated. Anecdote or statistic repeated. Topic or artist repeated from the previous four editions. Opening language repeated.
- Event reminders are allowed to repeat, but only when time-sensitive (21 days or less), never twice in a row for the same artist unless the show is within 7 days.
- Sports or non-music content. Placeholder text. User-base statistics. Claims the data does not support. Personal language without personalization evidence. Generic AI phrases.
- No concert when eligible inventory exists. An invalid Synth event link or official ticket link.

When no eligible concert exists, the reason is logged and an honest discovery CTA replaces it. Nothing is invented.

## Quality report

`editorial` on the quality report source (`EditorialQualityReport` in `report.ts`) holds: unique artists and where each is placed, duplicate artist, topic and history violations, categories selected and used in the last four editions, rationales, personalization evidence, the concert block (kind, links, link validation, inventory, reason for none, discovery CTA), unsupported claims, rejected candidates with reasons, regenerated sections, and the final validation. The admin proofreader shows it.

## Database

Migration `supabase/migrations/20261214120000_newsletter_content_history.sql`:

- Table `newsletter_content_history`, one row per delivered section. It has RLS deny-all and is service-role only. Columns cover newsletter and user ids, delivery timestamp, category, canonical artist keys and ids, song keys, event ids, news ids and URLs, topic fingerprint, tokens, theme and key, anecdote and stat keys, copy variant, opening fingerprint, summary and rationale.
- `delivery_status` is `pending`, `delivered` or `failed`. `generation_mode` is `production`, `preview` or `test`. Only delivered production rows are history.
- A trigger on `newsletter_drafts` syncs the `history` source. `status='sent'` with `delivery_state` accepted marks rows delivered, `delivery_state='failed'` marks them failed, and delivered rows are immutable. Regeneration through `regenerate_newsletter_drafts` replaces pending rows only.
- Drafts without a `history` source create no rows. Nothing is back-filled or invented. Older sent drafts are read through `legacyHistoryFromSources`, which reconstructs only what their saved `sources` actually contain.

Test: `apps/admin/scripts/test-newsletter-history-sql.mjs` runs the migration in PGlite. It is not a repo dependency, so install `@electric-sql/pglite` temporarily to run it, as with `test-newsletter-regeneration-sql.mjs`.

## Data loading

`api/_lib/newsletterSource.ts` returns the existing data plus `history` (delivered history per user), `signals` (bucket list, short and long term listening, friend counts, friend interest per event, account age) and `warnings`. History is required. Signals are best-effort, and a failing optional query becomes a warning. Both are plain objects because the payload is served as JSON to the admin app.

## Send-side gate

`canSendDraft` in both copies of `newsletterDelivery.ts` refuses any draft whose report says `editorial.withheld` or `finalValidation.passed === false`, even if approved. The cron route and the Edge Function pass `editorialWithheld(draft.sources)`. Withheld editions are not drafted, so this is a second line of defense.

## Extending the library

Add entries to the arrays in `library.ts` (recordings, performances, anniversaries, stories, connections). Each needs real, checkable facts. Give every item artist names so identity and diversity apply, and keep the facts attributable. To add a category, extend `SectionCategory` and `CATEGORY_META` in `types.ts`, add a candidate builder in `candidates.ts`, and add writer variants in `write.ts`. Run the acceptance test afterwards.

## Simulation and acceptance

- `npx tsx scripts/test-newsletter-planner.ts` (from `apps/admin`) runs 6 profiles by 5 weekly editions with history carried forward in memory. Profiles are Goose-dominant, broad taste, no recent reviews, limited onboarding, multiple interested events, and no local concerts. It checks every edition and the series. Add `--write` to save previews and reports.
- Previews and reports go to `apps/admin/public/newsletter-demos/planner-simulation/` (`summary.md`, plus `.html`, `.txt` and `.report.json` for each edition).
- `npx tsx scripts/test-newsletter-gather-planner.ts` covers the real generation path and history loading.
- No production delivery records are created and no email is sent.
