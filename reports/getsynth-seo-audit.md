# getsynth.app SEO Audit (2026-12-17)

**SEO health score: 61/100** before fixes. Synth is a consumer concert social app on iOS and the web, piloting in DC.

**Category scores**

| Category | Score |
|---|---|
| Technical | 72 |
| Content | 58 |
| On-page | 62 |
| Structured data | 58 |
| Performance (lab test) | 45 |
| AI search | 62 |
| Images | 50 |

The `/concerts/washington-dc`, `/guides`, `/learn` and `/compare` pages are well built. They are server-rendered and have unique titles and event schema. The homepage and core routes held the score down. AI search is the weakest area: getsynth.app was cited in 0 of 6 test queries. Competitors that showed up instead: Radiate, Beatmatch, StageHop, CrowdMate.

## Already fixed in code (uncommitted)

| Problem | Fix | File |
|---|---|---|
| Unknown URLs returned 200 (soft 404) | They now return a real 404. Known routes are mapped explicitly | `middleware.ts`, `api/_lib/seo/getsynthPage.ts` (+ test) |
| `/privacy-policy` served a blank SPA shell | Now serves `privacy-policy.html`; same for `/terms-of-service` | same |
| `/pr`, `/newsletter`, `/newsletter/*` served the homepage title and a canonical pointing to `/` | The build writes one HTML file per route with its own title, description and canonical | `scripts/getsynth-route-html.mjs`, `scripts/build-vercel-production.mjs` |
| Three competing taglines plus the "thousands of music lovers" claim | One tagline everywhere: "Synth — Find People to Go to Concerts With". The claim is removed | `apps/admin/index.html` |
| Duplicate head tags on the homepage (`index.html` + Helmet) | Helmet now sets only `<title>` | `ModernLandingPage.tsx`, `Media.tsx`, `NewsletterArchive.tsx`, `NewsletterDetail.tsx` |
| Homepage had 0 words without JavaScript (bad for AI crawlers) | Real content inside `#root`: H1, pitch, mission, team, and links to every hub. It mirrors the visible page, and React replaces it on load | `apps/admin/index.html` |
| H1 "Discover, Connect, Share" didn't match the search | H1 now opens with "Find people to go to concerts with" (a visible pink line above the big heading) | `ModernLandingPage.tsx` |
| Thin app and organization schema | Added `@id`s, `alternateName`, `sameAs` (Instagram, App Store), founders with LinkedIn, `MobileApplication` (iOS, `downloadUrl`) | `apps/admin/index.html` |
| Newsletter meta description was internal ("deterministic modules, safe fallbacks…") | The route file uses the public preheader instead | `getsynth-route-html.mjs` |
| `/pr` said "best app for finding concerts" (unverified) | Softened to verified facts | `Media.tsx` |
| Demo PNGs 1.3 MB each; logo 457 KB | Resized to 600 px wide and compressed: 4.1 MB down to 265 KB. Logo is 512 px, 43 KB | `apps/admin/public/demos/*`, `Logos/Main logo black background.png` |
| Demo images loaded eagerly | `loading="lazy" decoding="async"` | `ModernLandingPage.tsx` |

**Verified**
- The admin app typechecks.
- 19/19 SEO unit tests pass, including the new routing test.
- The route HTML generator writes `/pr`, `/newsletter` and `/newsletter/august-5-2026`, each with one canonical and its own title.

**Not verified**
- A local admin build failed: `apps/admin/node_modules` is missing `@noble/ciphers/aes.js`. This is a broken local install, not caused by these changes, and Vercel installs fresh.
- After deploy, check:
  - `curl -I https://getsynth.app/nonexistent-xyz` returns **404**.
  - View-source of `/pr` shows its own `<title>`.
  - `/privacy-policy` shows the policy.

## You need to do this

### 1. Run this SQL once in Supabase
It removes an unverified claim from the page that `llms.txt` and AI crawlers read.

```sql
UPDATE public.seo_content
SET summary = replace(summary, ' In DC, Synth has the strongest people-going layer.',
                      ' In DC, Synth shows who else marked a show so you can message them and go together.'),
    updated_at = now()
WHERE slug = 'best-apps-concerts-and-people';
```

### 2. AI search: the biggest gap

AI answers (ChatGPT, Perplexity, Google AI Overviews) cite sources that many other sites mention and that describe themselves the same way everywhere. Today "Synth" gets confused with synthesizer apps, and the only third-party page about the app (marlvel.ai) has errors.

1. **Use one name and one line everywhere.**
   - Name: "Synth concert app", or "Synth: Live Music, Together". Pick one.
   - One-liner: *"Synth is a social app for live music: see upcoming concerts, who else is going, and message people to go with. iPhone and web, piloting in Washington, DC."* Link it to https://getsynth.app.
2. **App Store.**
   - Subtitle: "Find people to go to concerts with".
   - Put the one-liner as the first line of the description.
   - Set the marketing URL to https://getsynth.app.
   - Ask real users for reviews. Never fake them.
3. **Create profiles with the same bio and a link back.** TikTok, X, YouTube, a LinkedIn company page, Product Hunt, Crunchbase. Use the same handle everywhere. Then send me the URLs and I'll add them to `sameAs`.
4. **Earn real mentions.** Post as a disclosed founder in r/washingtondc and r/concerts. Pitch DC outlets (Washingtonian, DCist, Axios DC) and music blogs. AI engines lean heavily on Reddit and the press.
5. **Publish pages that answer the exact questions people ask AI.** Each needs 800+ words, a byline, a date, and real DC venue detail:
   - "How to find people to go to concerts with"
   - "Going to a concert alone: tips"
   - "Concert bucket list app"
   - "Songkick alternative" and "Bandsintown alternative"
   - "Concerts in DC this weekend"
6. **Add bylines and real dates to guides.** Right now every article shares one build timestamp.
7. **Add an About / Contact page with founder bios.** This is a trust signal for AI and for Google.

### 3. Connect the measurement tools (free)
- Google Search Console: verify getsynth.app and submit both sitemaps.
- Bing Webmaster Tools: import from GSC. Bing feeds ChatGPT and Copilot.
- PageSpeed Insights API key: gives real Core Web Vitals.

### 4. Remaining code work (tell me and I'll do it)
- **Near-duplicate genre pages:** hip-hop vs hip-hop-rap, rnb vs rhythm-and-blues-soul, country vs country-music, electronic vs edm, indie vs indie-rock vs indie-pop, plus an odd `/united-states` slug. Merge them with 301s.
- **MusicEvent schema** is missing street address, image and end date. These come from JamBase venue data.
- **Speed:**
  - 518 KB JS bundle (code-split).
  - Apollo and Juicer scripts load synchronously (defer them).
  - 2 Google Font families with 14 weights (trim them).
- **A 1200×630 social preview image.** The current one is just the logo.
- **Mobile:** the sticky CTA bar covers about 15% of the screen, and there's no app screenshot above the fold.
- **The DC page description** hardcodes "579 upcoming concerts". Generate it at build time or drop the number.

### 5. Still to confirm
- App Store rating and rating count
- Android availability
- Contact email
- Founding date
- Whether AI companies may train on the site's content. If not, add `Content-Signal: ai-train=no` to `robots.txt`.

## Recheck on 2027-01-16
- Re-run these 6 searches:
  - "Synth concert app"
  - "Synth app find people to go to concerts"
  - "best app to find people to go to concerts with"
  - "concert buddy app"
  - "how to find someone to go to a concert with in DC"
  - "app to track concerts you've been to"
- Success: getsynth.app is cited for at least 1 non-brand query, Lighthouse mobile is 70 or more, and the health score is 70 or more.

Data limits: there was no GSC, GA4, CrUX, DataForSEO or Bing access, so search volumes, field speed data and backlinks were not measured. 25 of the 55 sitemap URLs were sampled.
