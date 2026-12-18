# Aggregator, Discovery and Resale APIs: presale / on-sale datetime data (as of Dec 2026)

Scope: SeatGeek, Songkick, Bandsintown, PredictHQ, Setlist.fm, StubHub/Viagogo, Vivid Seats, TickPick, Gametime, Spotify, Apple Music/Shazam, Google, Detour, Seated, Laylo, Community, plus newer vendors (JamBase Data, tickets.dev, scraper marketplaces). US focus. "Verified" means read on the vendor's own doc or page. "Third-party" means a mirror, catalog or scraper listing. "Inferred" means my reasoning, not a source.

## Q1. Access: public, partner-only or paid? How does a startup get in, in 2026?

### Takeaway
None of the aggregators is a free, open, presale-aware feed. SeatGeek is the only one that is still free and self-serve, but it returns no sale dates. Songkick and Bandsintown are effectively closed or restricted to artists and partners. StubHub and Vivid Seats are affiliate or seller programs. JamBase Data is the clearest paid, self-serve commercial option that advertises on-sale dates.

### Cited Findings
- **SeatGeek Platform (verified):** docs say the API "will remain completely free and open", but identifying API users is now required. A `client_id` from the SeatGeek Developers page is mandatory, a `client_secret` is optional, and auth is by query string or HTTP Basic. — [SeatGeek Platform docs](https://seatgeek.github.io/)
- SeatGeek: platform.seatgeek.com now 308-redirects to developer.seatgeek.com, a JS-only portal. seatgeek.com/api-terms returned HTTP 403 to my fetch. — [platform.seatgeek.com](https://platform.seatgeek.com), [SeatGeek API terms](https://seatgeek.com/api-terms)
- SeatGeek (third-party, Oct 2026): unauthenticated calls returned HTTP 403, and the API terms allow fees and supplemental agreements. Unverified. — [DataImpulse blog](https://dataimpulse.com/blog/seatgeek-api/)
- **Songkick (verified via JamBase quote of Songkick's dev page, as of Nov 12 2026):** "Songkick offers an API under a partnership agreement and license fee." — [JamBase vs Songkick](https://data.jambase.com/compare/songkick)
- Songkick (third-party): says Songkick "is currently unable to process new API-key applications". — [Apify Songkick scraper listing](https://apify.com/ahmed_jasarevic/songkick-scraper)
- Songkick: a 2023 petition says Songkick began charging "$500 / month or more" for new apps, including student and hobby projects. — [Change.org petition](https://www.change.org/p/grant-the-songkick-export2excel-app-access-to-the-songkick-database-again)
- **Bandsintown public API (verified help center):** "only allows artists and anyone working on their behalf to access, use, and display artist and event data on their website or app". — [Bandsintown: can I have access if I'm not an artist](https://help.artists.bandsintown.com/en/articles/3372745-can-i-have-access-to-the-api-and-an-app-id-if-i-m-not-an-artist)
- Bandsintown: managers get keys through Bandsintown for Artists. Each key is linked to a single artist unless Bandsintown authorizes otherwise. — [Bandsintown API help](https://help.artists.bandsintown.com/en/articles/7053475-what-is-the-bandsintown-api)
- Bandsintown Data Applications Terms (last updated Feb 25 2019): app IDs are personal and not shareable. — [Bandsintown Data Application Terms](https://corp.bandsintown.com/data-applications-terms)
- **Bandsintown Partner Search API (verified):** a separate key in the `x-api-key` header, with access questions sent to api@bandsintown.com. It publishes no eligibility rules or self-serve signup. — [Bandsintown Partner Search API](https://artists.bandsintown.com/support/partner-search-api)
- **PredictHQ (verified):** free trial with no credit card. No public prices. Pricing goes through "Talk to an Expert" sales. — [PredictHQ pricing](https://www.predicthq.com/pricing)
- **StubHub (verified dev portal):** the Affiliate tier gets the event and inventory catalog. The Standard tier is for sellers with up to 10k listings and 10M annual GMS. Approval is by email to the affiliate or API teams. A new account gets limited sandbox access without approval. — [StubHub account plans](https://developer.stubhub.ie/node/253), [StubHub Get Started](https://developer.stubhub.ie/node/32)
- StubHub's newer platform lists Account, Catalog, Inventory, Sales and Webhooks APIs. They run on api.stubhub.net with OAuth2. — [StubHub developer intro](https://developer.stubhub.com/docs/overview/introduction/)
- StubHub (third-party): claims the program "is not actively accepting new developers". Unverified, and it conflicts with the portal's documented process. — [parse.bot StubHub listing](https://www.parse.bot/marketplace/51225e55-32ab-49c9-a494-f231ca778e75/stubhub-com-api)
- **Vivid Seats:** has a Standard Affiliate Program (inventory access, reporting). I found no public developer API. — [Vivid Seats affiliates](https://www.vividseats.com/affiliates); third-party claim of no official API: [parse.bot Vivid Seats](https://parse.bot/marketplace/6cce81ee-e741-4fab-971c-1760b903e94b/vividseats-com-api)
- **Spotify:** I found no public concerts endpoint. Developers in the forum ask whether in-app Concerts can be reached through the API. Spotify's Nov 2024 and Feb 2026 Web API restrictions removed other endpoints, and none of them were concert-related. — [Spotify community: Concerts API](https://community.spotify.com/t5/Content-Questions/Concerts-API/m-p/4908529/highlight/true), [Spotify Nov 2024 Web API changes](https://developer.spotify.com/blog/2024-11-27-changes-to-the-web-api), [Spotify Feb 2026 changelog](https://developer.spotify.com/business/documentation/web-api/references/changes/february-2026.md)
- **Seated (third-party catalog):** the Seated Artist API covers tour dates, event data, fan capture and "presale management". Auth is a bearer token issued to artist accounts. — [apis.io Seated](https://apis.io/providers/seated/)
- **Laylo (verified docs):** its GraphQL API is for signing fans up (`subscribeToUser` mutation). It does not query presale schedules. — [Laylo APIs and integrations](https://docs.laylo.com/en/articles/6520155-apis-and-integrations)
- **JamBase Data (verified):** self-serve plans with a free Developer tier, plus a 14-day trial with no card. — [JamBase pricing](https://data.jambase.com/pricing)
- **tickets.dev (third-party listing):** claims APIs over Vivid Seats, TickPick, Gametime and others. Its free discovery endpoint returns names, venues, dates and marketplace IDs. The listing page returned 403 to my fetch. — search-result summary of [mcpservers.org tickets-dev-docs](https://mcpservers.org/servers/tickets-dev-docs)

### Inferences
- For a small startup in 2026, the realistic self-serve paths are SeatGeek (free, no sale dates), JamBase (paid, says it has on-sale dates) and PredictHQ (sales-led). Songkick and Bandsintown would each need a business-development conversation, and Bandsintown's public API is explicitly out of bounds for a non-artist consumer app.
- The resale marketplaces (StubHub, Vivid Seats, TickPick, Gametime) are built to sell their inventory through affiliate links. They are not sources of primary-market presale schedules. PredictHQ makes the same point in its marketing: "StubHub's API is built to sell tickets, not as a source of data". — [PredictHQ vs StubHub](https://www.predicthq.com/compare/stubhub-vs-predicthq)

### Gaps
- Viagogo: I found nothing on a separate 2025-2026 Viagogo API. It is presumably merged into StubHub's international platform (inferred).
- TickPick, Gametime: I found no first-party developer docs. A Gametime events schema exists only as a scraped Hugging Face dataset. — [rebrowser gametime-dataset schema](https://huggingface.co/datasets/rebrowser/gametime-dataset/blob/main/events/schema.json)
- Apple Music/Shazam concerts, Google Events, Songkick "Detour"/Warner, Community: I did not research these within the call budget. From training knowledge, none has a public third-party API for on-sale data (inferred, unverified). Apple's concert discovery in Apple Music and Shazam is reportedly powered by partner data, and the Google Events search result is not exposed as an API. Treat both claims as unverified.
- Spotify "Fans First" presales: I found no source tying it to any API.
- Setlist.fm: not fetched. Inferred "no": it is a database of past setlists, with an API for non-commercial use keyed by setlist. There is no ticketing data. — catalog only: [apis.io setlist.fm plans](https://apis.io/plans/setlistfm/setlistfm-plans-pricing/)

## Q2. Fields: presale start/end, public on-sale, presale names, or only event date and ticket links?

### Takeaway
No source in this group documents presale windows or presale names. Only two expose anything like a public on-sale time: Bandsintown's artist events API (`on_sale_datetime`, optional and artist-gated) and JamBase (says it has "on-sale dates"; I have not seen its field names). SeatGeek gives `announce_date` but no on-sale time. Everyone else gives the event date plus a ticket link.

### Cited Findings
- **SeatGeek event fields (verified):** stats (listing_count and prices), title, url, datetime_local, datetime_utc, `announce_date` ("when the event was publicly announced"), `visible_until`, time_tbd, date_tbd, performers, venue, score, taxonomies, type, id. The docs have no presale or on-sale field. Ticket listings are not exposed; apps must send users to `url`. — [SeatGeek Platform docs](https://seatgeek.github.io/)
- SeatGeek treats presales as set by the organizer, varying per event, with possibly several presales before the public on-sale. That is a consumer-help concept, not an API field. — [SeatGeek: presale vs onsale](https://support.seatgeek.com/hc/en-us/articles/52421240515731), [SeatGeek: what is a presale](https://support.seatgeek.com/hc/en-us/articles/52420557324563)
- **Bandsintown artist events API:** the OpenAPI mirror lists `on_sale_datetime` (e.g. `2017-03-01T18:00:00`) alongside datetime, venue, offers and lineup. — [apis.io Bandsintown artist events API](https://apis.io/apis/bandsintown/bandsintown-artist-events-api/). The official help-center doc lists datetime, venue, ticket links (the `offers` array, empty if there are no tickets), lineup, description and title. It does not mention `on_sale_datetime`. — [Bandsintown API documentation](http://help.artists.bandsintown.com/en/articles/9186477-api-documentation). A scraper describes the field as "When tickets go on sale (if available)". — [Apify Bandsintown scraper](https://apify.com/solidcode/bandsintown-scraper.md)
- **Bandsintown Partner Search API (verified):** fields are id, title, description, starts_at, venue_id, artist_id, lineup, `ticket_available` (bool), ticket_url, rsvp_count, rsvp_url, image_url, event_url, timezone, streaming_event. "On sale date" appears only as a sort option, not as a returned field. — [Bandsintown Partner Search API](https://artists.bandsintown.com/support/partner-search-api)
- **JamBase:** marketing copy says its event record carries "the lineup, the schedule, the venue, the on-sale dates and the ticket links". — [JamBase vs PredictHQ](https://data.jambase.com/compare/predicthq). Its data page lists "On-sale dates and availability windows". — search snippet of [JamBase data](https://apidocs.jambase.com/data). The pricing page does not list on-sale or presale fields by plan. — [JamBase pricing](https://data.jambase.com/pricing)
- **PredictHQ:** the Events API is for search by location and date range, with concerts one of 19 categories. I found no on-sale field. A JamBase comparison says PredictHQ gives attendance and spend predictions, not on-sale dates (competitor claim). — [PredictHQ search events docs](https://docs.predicthq.com/api/events/search-events), [JamBase vs PredictHQ](https://data.jambase.com/compare/predicthq)
- **Songkick:** I found no sale-date field in any source. — [JamBase vs Songkick](https://data.jambase.com/compare/songkick)
- **Seated:** the catalog claims "presale management", but that is artist-side tooling. The field schema was not seen. — [apis.io Seated](https://apis.io/providers/seated/)
- **Laylo:** presale "Drops" are artist-run reminder campaigns sent to fans who RSVP'd. Data flows into Laylo, and Laylo exposes no queryable schedule. — [Laylo: create a Drop](https://go.laylo.com/how-to/create-a-drop), [Laylo docs](https://docs.laylo.com/en/articles/6520155-apis-and-integrations)
- For contrast (outside this scope), the Ticketmaster Partner Availability API documents `onsale`/`offsale` UTC datetimes. — [Ticketmaster Availability API](https://developer.ticketmaster.com/products-and-docs/apis/partner/availability)

### Inferences
- From this group, a presale-alert app could get at most (a) a public on-sale time for some events (JamBase, or Bandsintown if granted access) and (b) "newly announced" signals (SeatGeek `announce_date`, JamBase `dateModifiedFrom` deltas) to trigger "tickets coming soon" alerts.
- Presale names, presale windows and codes would have to come from primary ticketers (Ticketmaster, AXS, DICE; another researcher's scope), artist channels (Laylo, Seated) or scraping.
- Bandsintown's `on_sale_datetime` is artist-entered and optional, so coverage is likely patchy (inferred).

### Gaps
- JamBase's exact field names, whether they include presales, and which plan carries them. The pricing page does not say, so ask JamBase or read its OpenAPI spec.
- Whether SeatGeek's developer.seatgeek.com portal (JS-rendered, not readable) adds any newer fields.
- PredictHQ's full response schema (not reached).

## Q3. Pricing, free tier, rate limits

### Takeaway
SeatGeek is free. JamBase publishes clear pricing: a free non-commercial tier, with commercial plans from $500-600/mo. Songkick reportedly starts at about $500/mo but is not taking applications. PredictHQ and StubHub are sales- or approval-led. Bandsintown has no paid self-serve tier.

### Cited Findings
- **SeatGeek:** "completely free and open". No rate limits are documented. — [SeatGeek Platform docs](https://seatgeek.github.io/)
- **JamBase (verified):**
  - Developer: $0, 1,000 calls/mo, 3,600/hr, events only 6 months ahead, non-commercial.
  - Startup: $600/mo ($500/mo billed annually), 20k calls, 7,200/hr, $0.04/call overage.
  - Pro: $1,800/mo ($1,500/mo annual), 50k calls.
  - Pro+: $3,000/mo ($2,500/mo annual), 150k calls.
  - Enterprise: custom.
  - Also a 14-day trial (1,000 calls, Pro+ features), a free MCP plan (500 calls/mo), and 429 responses do not count against quota.
  - Source: [JamBase pricing](https://data.jambase.com/pricing)
- **Songkick:** "license fee starting from $500 per month". Source is an undated Wikipedia mirror, so unverified. — [Songkick wiki mirror](https://wiki.riteme.site/wiki/Songkick). The 2023 petition gives the same figure. — [Change.org](https://www.change.org/p/grant-the-songkick-export2excel-app-access-to-the-songkick-database-again)
- **PredictHQ:** no published prices; free trial. — [PredictHQ pricing](https://www.predicthq.com/pricing)
- **Bandsintown:** rate limits apply per client key. — [Bandsintown Partner Search API](https://artists.bandsintown.com/support/partner-search-api). No self-serve paid tier (third-party claim). — [apis.io Bandsintown](https://apis.io/providers/bandsintown/)
- **StubHub:** tiered request limits by account plan (Affiliate vs Standard). — [StubHub account plans](https://developer.stubhub.ie/node/253)

### Inferences
- The JamBase free tier's 6-month horizon and non-commercial restriction rule it out for production. Startup at $500-600/mo is the realistic entry point if JamBase's on-sale data proves useful.

### Gaps
- Actual numbers for PredictHQ, Songkick (2026) and StubHub affiliate. SeatGeek's real-world rate limits.

## Q4. Terms: caching and storage, attribution, commercial use

### Takeaway
Bandsintown allows only session caching and requires logos and clickable ticket links. JamBase requires attribution on all plans and limits commercial use to paid plans. The SeatGeek terms could not be read: the page returned 403, and a third party says fees and supplemental agreements can apply.

### Cited Findings
- **Bandsintown Partner Search terms (verified summary):** ticket and RSVP links must be visible and clickable, and Bandsintown logos must be displayed properly. Session-based caching is allowed but must be cleared in a timely manner. No sharing or modifying content, no scraping, and per-key rate limits. — [Bandsintown Partner Search API](https://artists.bandsintown.com/support/partner-search-api)
- **Bandsintown public API:** "Any other use of the Bandsintown API is prohibited" beyond the approved artist use. — [apis.io Bandsintown mirror](https://apis.io/providers/bandsintown/); app IDs personal: [Data Application Terms](https://corp.bandsintown.com/data-applications-terms)
- **JamBase:** attribution required on all plans. Developer is non-commercial; paid plans are commercial. The caching policy sits in separate Commercial and Developer Terms I did not read. — [JamBase pricing](https://data.jambase.com/pricing)
- **SeatGeek:** terms at seatgeek.com/api-terms (403 to fetcher). A third party says the terms allow fees and supplemental agreements. — [DataImpulse](https://dataimpulse.com/blog/seatgeek-api/)
- **Laylo:** integrators must link Laylo's T&C and privacy policy wherever they collect phone numbers. — [Laylo docs](https://docs.laylo.com/en/articles/6520155-apis-and-integrations)
- **Scrapers** (Apify actors for SeatGeek, Vivid Seats, Songkick, Bandsintown, and a "Ticketmaster Radar — Presale Codes" actor) exist but are unofficial and likely breach site terms. — [Apify Ticketmaster Radar](https://apify.com/bovi/ticketmaster-radar), [Apify Vivid Seats scraper](https://apify.com/hoholabs/vividseats-scraper)

### Inferences
- Bandsintown's session-only caching conflicts with a notification app's need to store event and on-sale times and diff them over time. That makes it a poor fit even with partner access, unless it is negotiated away.

### Gaps
- Full text of the SeatGeek API terms, JamBase Commercial Terms (caching), Songkick license, PredictHQ terms.

## Q5. Coverage of US concerts across ticketers (AXS, DICE, independents)

### Takeaway
Breadth is best from the aggregators: JamBase, Bandsintown and Songkick aggregate across ticketers and artist-submitted dates. SeatGeek and the resale marketplaces cover events that have secondary inventory, which skews toward bigger shows. No source documents per-ticketer coverage of AXS or DICE on-sale times.

### Cited Findings
- JamBase is live music only, with festival lineups expanded per performer and links to MusicBrainz, Spotify and Ticketmaster IDs. It covers ticket links and the "actual lineup" with "on-sale dates". — [JamBase vs PredictHQ](https://data.jambase.com/compare/predicthq)
- PredictHQ covers 19 categories globally and is aimed at demand forecasting (attendance, spend), not ticketing. — [PredictHQ concerts](https://www.predicthq.com/events/concerts)
- SeatGeek `score` is "based on secondary-market sales", and the stats are listing stats. The catalog is marketplace-driven. — [SeatGeek Platform docs](https://seatgeek.github.io/)
- Bandsintown events come from artists and their teams (artist-managed data). — [Bandsintown API help](https://help.artists.bandsintown.com/en/articles/7053475-what-is-the-bandsintown-api)

### Inferences
- Small independent and DICE-only shows are most likely to appear in Bandsintown and JamBase (artist-submitted and aggregated), and least likely in SeatGeek and resale feeds (inferred).
- Even where coverage is broad, the on-sale time is the sparse field. Expect many events with only a date and a ticket URL.

### Gaps
- No vendor published a per-ticketer coverage breakdown (AXS, DICE, Eventbrite, independents) or the fill rate of the on-sale field. A trial pull (JamBase trial, SeatGeek free) against a known list of AXS and DICE shows would answer this empirically.
