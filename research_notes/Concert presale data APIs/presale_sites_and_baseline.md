# Presale info sites, competitor data sourcing, and Ticketmaster/JamBase baseline (as of Dec 2026)

Research date: 2026-12-16. "Verified" means read from the vendor's own docs or terms page in this session. "Inferred" means my reasoning, not stated by a source.

## Do presale-information sites/aggregators offer an API, RSS, or data licensing? What are their scraping terms?

### Takeaway
None of the consumer presale-code sites checked offers a public API or RSS feed. Presale.Codes sells paid memberships, keeps its codes for members, and throttles automated scripts. It refers bulk-data buyers to Box Office Fox, a broker tool ($99/mo) that advertises "API Early Access" but documents no API. Presale codes themselves come from artists, venues, card issuers, and Ticketmaster, not from code sites.

### Cited Findings
- Presale.Codes says it uses a "scanning architecture" with "active parsing protocols" across ticketing platforms. It does not explain how it collects or verifies codes. — [Presale.Codes FAQ](https://presale.codes/faq)
- Presale.Codes: SMS alerts are free, but "only paid members can view our presale codes". Codes are kept "exclusive to our members". The site "actively monitors for and throttles abusive and repeated intense access" such as "automated scripts". Web memberships get a 7-day refund on the first purchase. App Store and Play purchases go through Apple and Google. — [Presale.Codes FAQ](https://presale.codes/faq)
- Presale.Codes names no API, RSS, or licensing of its own. It points to BoxOfficeFox.com for "structured bulk data feeds". — [Presale.Codes FAQ](https://presale.codes/faq)
- Presale.Codes publishes per-platform listing pages, for example "Ticketmaster & My Ticketmaster Presale Codes (December 2026): 66 Active Shows" and "Bandsintown Presale Codes… 58 Active Shows". — [presale.codes/label/Ticketmaster](https://presale.codes/label/Ticketmaster); [presale.codes/label/Bandsintown](https://presale.codes/label/Bandsintown)
- Box Office Fox markets itself as "Ticket Broker Tools for the Pros". It offers an on-sale list with presale passwords and AI resale predictions. It covers "USA, Canada, parts of Europe, South America & Australia" and names Ticketmaster, Live Nation, eTix, and Ticketweb. A 2-week trial costs $20, then $99/month. The homepage mentions "API Early Access", but boxofficefox.com/api returned HTTP 404. The page contradicts itself on update frequency: "every morning" in one place, "hourly" in another. — [Box Office Fox](https://boxofficefox.com/)
- Ticketmaster's own explainer says fans should favorite artists and opt in to email. Ticketmaster picks presale recipients by Favorites, past purchases, and stated interest. Sign-up (Verified Fan style) presales use no codes because the account is recognized in the queue. Artists, venues, and card companies distribute their own codes. — [Ticketmaster: How Ticket Presales Work](https://discover.ticketmaster.com/presale-codes/)
- A third-party guide says codes come from the artist's mailing list, a fan club, a card issuer, the venue, or the platform, "never from a 'code site'". Codes "don't guarantee tickets". — [howply.com](https://howply.com/blog/how-ticketmaster-presales-work/) (secondary source)
- www.presale.info did not resolve (DNS ENOTFOUND) on 2026-12-16. The site may be defunct or at another domain. — fetch attempt, this session

### Inferences
- No presale-code site offers a licensable, documented feed for a small app. The only commercial "feed" lead, Box Office Fox, sells to ticket brokers. Its API is undocumented, and its presale-password data could carry reputational and ToS risk for a consumer app.
- Codes are access credentials that issuers distribute. Republishing them could put the app against artist, venue, and Ticketmaster terms. Notifying users of presale windows (name and time) is lower risk than distributing codes.
- Scraping Presale.Codes would breach its anti-automation stance, and it is a gray-area aggregator itself.

### Gaps
- I did not read the full Terms of Use of Presale.Codes or Box Office Fox, so I cannot quote their scraping clauses. The FAQ only shows the throttling statement.
- I did not research PresaleCodes.com, FanSided presale posts, "Presale Pal", or Discord/Twitter presale bots individually. Search turned up no primary pages for them.
- I did not verify presale.info's current status beyond the DNS failure.
- Live Nation presale pages and Verified Fan registration: I found no API or feed. Only the Ticketmaster explainer above is cited.

## Where do competitor apps that send presale alerts get their data?

### Takeaway
Artist-side input drives the main presale alerts. Bandsintown's partnerships team enters presales into Bandsintown for Artists. Laylo and Seated run artist-configured SMS RSVP presales. Ticketmaster alerts its own users from Favorites and opt-ins. No competitor checked publicly documents buying a third-party presale feed. Songkick, now owned by Suno, alerts from tracked artists and streaming-library data.

### Cited Findings
- Bandsintown: "Our Artist Partnerships team sets up your presale in Bandsintown for Artists." Fans sign up with email and an optional phone number, then get "email & SMS alerts to buy tickets when the presale starts". Before the sale, Bandsintown promotes it with "targeted email and push campaigns" to followers. The visible page mentions no ticketing-vendor integration and no API. — [Bandsintown for Artists: Presales](https://www.artist.bandsintown.com/presales)
- A scraper vendor describes the flow: the artist's team sets up the presale with its ticketing company, then lists it in Bandsintown for Artists with start/end times, a link, and an optional code. — [scrapeit.io](https://www.scrapeit.io/events-tickets-scrapers/bandsintown) (secondary, vendor source)
- An unverified blog claim says Bandsintown is the live-event data feed for Apple Music, Spotify, Google, Shazam, Bing, and YouTube. — [onestowatch.com](https://resources.onestowatch.com/best-live-music-discovery-platforms/) (secondary)
- Laylo offers RSVP pages and SMS "drops" for artists and festivals. "RealFan tech verifies every RSVP to get presale codes to real fans" (Touring Suite). It announced a Sound Rink partnership on 2026-09-29, and a Bandsintown widget syncs opt-ins to Laylo. A Laylo page quotes a CAA tour exec on unique presale codes. The pages describe no formal Ticketmaster API integration. — [Laylo music](https://laylo.com/music); [Hypebot](https://www.hypebot.com/sound-rink-and-laylo-presale-is-about-more-than-ticket-revenue/); [Laylo compare](https://laylo.com/compare/openstage)
- One presale directory says Seated and Laylo power management teams' "Tuesday Artist Presale" via SMS RSVP. Seated has not confirmed this. — reported via search summary; I found no primary Seated source (see Gaps)
- Songkick: Suno acquired it from WMG in November 2025 as part of a copyright settlement. Songkick users were told in May 2026 that their data, including alert settings, would move to Suno. On 2026-10-08 Suno named ex-Ticketmaster executive Michael Chua GM of Suno Live Experiences, which includes Songkick. — [Music Business Worldwide](https://www.musicbusinessworldwide.com/suno-is-now-the-controller-of-songkick-user-data-and-is-hiring-a-gm-to-wire-it-into-its-ai-music-platform/); [Digital Music News](https://www.digitalmusicnews.com/2026/05/03/suno-songkick-concert-discovery-ai/); [TicketNews](https://www.ticketnews.com/2026/10/suno-hires-michael-chua-songkick-ticketmaster-hacking/). One auto-generated listing dates the deal to May 2026, which conflicts with the other sources: [trysignalbase](https://www.trysignalbase.com/news/acquisitions/songkick-acquired-by-suno-acquisition)
- Songkick collects streaming listening data, such as Spotify top artists, when users permit it, and uses it for alerts. — [muzer.ai review](https://muzer.ai/company/songkick) (secondary)

### Inferences
- Top-tier presale alerts (fan-club, artist RSVP, Verified Fan) come from direct relationships with artists, managers, and labels, or from owning the ticketing platform. Ticketmaster Discovery API `sales.presales[]` is the only structured, broad, free source a small app can realistically get. Bandsintown and Laylo presales may show up there when they run on Ticketmaster, but not always.
- Bandsintown's presale product is artist-facing and partnership-driven. I found no public API for its presale data.

### Gaps
- I found no primary documentation from Seated, Spotify, the Ticketmaster app, or "On Tour" on where presale data comes from.
- Discord and Twitter presale bots were not researched in depth. I infer, unverified, that they scrape Ticketmaster event pages or the Discovery API, or repost codes from fan-club emails.

## Ticketmaster Discovery API baseline: fields, quota, paging, onsale filters, terms, coverage

### Takeaway
Verified from Ticketmaster docs: the event object exposes `sales.public.{startDateTime,endDateTime,startTBD}` and `sales.presales[]` with `{name, description, url, startDateTime, endDateTime}`. The default quota is 5,000 calls/day at 5 requests/second. Deep paging stops at `size*page < 1000`. Search supports `onsaleStartDateTime`, `onsaleEndDateTime`, `onsaleOnStartDate`, `onsaleOnAfterStartDate`, and `preSaleDateTime`. Sources are ticketmaster, universe, frontgate, and tmr. The terms allow caching only "for reasonable periods" and bar deriving revenue from the API.

### Cited Findings
- Quota: "The default quota is 5000 API calls per day and rate limitation of 5 requests per second." — [Discovery API v2 docs](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- Deep paging: "we only support retrieving the 1000th item. i.e. ( size * page < 1000)" — [Discovery API v2 docs](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- Event Search filters:
  - `onsaleStartDateTime`: "Filter with onsale start date after this date"
  - `onsaleEndDateTime`: "onsale end date before this date"
  - `onsaleOnStartDate`: "onsale start date on this date"
  - `onsaleOnAfterStartDate`: "onsale range within this date"
  - `preSaleDateTime`: array filter for events whose presale start and end intersect the range

  — [Discovery API v2 docs](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- `sales` object:
  - `sales.public.startDateTime` and `sales.public.endDateTime`: public sale start and end
  - `sales.public.startTBD`: "True if the public sale's date is to be determined"
  - `sales.presales[]`: `name`, `description` (the docs misspell it "presame"), `url` ("Presale link URL"), `startDateTime`, `endDateTime`

  — [Discovery API v2 docs](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- `source` parameter accepts `ticketmaster`, `universe`, `frontgate`, `tmr`: "Filter entities by its primary source name OR publishing source name". The API covers Ticketmaster, Universe, FrontGate Tickets, and Ticketmaster Resale (TMR). It returns all sources by default. — [Discovery API v2 docs](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- Ticketmaster also offers a Discovery Feed 2.0, a bulk feed product. I did not read its details this session. — [Discovery Feed 2.0](https://developer.ticketmaster.com/products-and-docs/apis/discovery-feed)
- Terms, caching: you shall not "Cache or store any Event Content other than for reasonable periods in order to provide the service you are providing" (no fixed time limit). You must "Remove from your application within 24 hours any Event Content" when Ticketmaster asks. — [Ticketmaster API Terms of Use](https://developer.ticketmaster.com/support/terms-of-use/)
- Terms, other prohibitions:
  - No app that "replicates or attempts to replace the unique essential user experience" of Ticketmaster.
  - No "Sell, lease, or sublicense the Ticketmaster API or access thereto". The same clause also restricts deriving revenue from the API, "except as set forth below", but the page shows no exception.
  - Ticketmaster "reserve[s] the right to rate limit or block applications that make a large number of calls" not primarily driven by direct user actions.
  - Ticketmaster may terminate the license "at any time for any reason".

  — [Ticketmaster API Terms of Use](https://developer.ticketmaster.com/support/terms-of-use/)
- Attribution: the API terms page shows no explicit attribution or branding clause. — [Ticketmaster API Terms of Use](https://developer.ticketmaster.com/support/terms-of-use/)

### Inferences
- The `onsaleStartDateTime` window, or `preSaleDateTime`, plus `attractionId` lets the app poll for newly announced presales per favorite artist without deep paging. With 5,000 calls/day, a small app can poll a few thousand artists daily, or batch by date window.
- Polling a background job for every favorite artist is not "in response to direct user actions", so Ticketmaster may throttle it. Keep call volume modest, or request a quota increase.
- The revenue clause matters if the app monetizes presale alerts directly. Review it before charging for the feature.
- Coverage: Live Nation events sell through Ticketmaster, so they appear. TicketWeb is not a listed `source` value. Whether TicketWeb events show up under `ticketmaster` is unverified. AXS, SeeTickets, Eventbrite, DICE, and Etix are not covered.
- Presales do not always come with codes. The API gives the presale name, window, and URL, never the code.

### Gaps
- I did not verify how complete `sales.presales[]` is in practice, for example whether every fan-club or Verified Fan presale appears. That needs live sampling.
- I did not confirm TicketWeb coverage in docs.
- I read only the first 100k of 220k characters of the docs page. A rate-limit-header or quota-increase process may exist later on the page.

## JamBase API baseline: presale/on-sale fields and pricing

### Takeaway
JamBase API v3.1.0 has an `Offer` object with `url`, `category` (`ticketingLinkPrimary`/`ticketingLinkSecondary`), `seller`, optional `priceSpecification`, and a required `validFrom` datetime. It has no presale field and no presale array. The free Developer plan allows 1,000 calls/month and is non-commercial only. Commercial plans start at about $500–600/month for 20,000 calls, and attribution is required on all plans.

### Cited Findings
- The OpenAPI spec is "JamBase Concert Data API" v3.1.0, base `https://api.data.jambase.com/v3`, with bearer auth. It links ToS at jambase.com/terms. — [data.jambase.com/openapi.json](https://data.jambase.com/openapi.json)
- The `Offer` schema: "Something for sale, typically a concert ticket". Required fields: `identifier`, `url`, `category`, `seller`, `validFrom` (example `"2022-12-07T12:42:00"`). `category` examples are `ticketingLinkPrimary` and `ticketingLinkSecondary`. `priceSpecification` carries `price`, `minPrice`, `maxPrice`, `priceCurrency`. A grep of the spec found no field matching onsale, presale, or availability, and no `inventoryLevel`. — [data.jambase.com/openapi.json](https://data.jambase.com/openapi.json)
- JamBase says it gets event data through direct integrations with ticketing platforms. — [JamBase Ticketing Partnerships](https://data.jambase.com/ticketing-partnerships)
- Pricing (self-serve):

  | Plan | Price | Quota | Rate limit | Use |
  |---|---|---|---|---|
  | Developer | $0 | 1,000 calls/mo | 3,600/hr | non-commercial |
  | Startup | $600/mo, or $6,000/yr (cards show $500/mo effective) | 20,000 calls/mo | 7,200/hr | commercial |
  | Pro | $1,800/mo, or $18,000/yr | 50,000 calls/mo | 18,000/hr | commercial |
  | Pro+ | $3,000/mo, or $30,000/yr | 150,000 calls/mo | 36,000/hr | commercial |
  | Enterprise | custom | custom | custom | custom terms |

  Overage runs $0.05 to $0.02 per call. Attribution is required on all self-serve plans. The trial is 14 days or 1,000 calls with Pro+ features. There is also a free MCP plan with 500 calls/month. Developer and Startup get future events only. — [JamBase pricing](https://data.jambase.com/pricing)
- The pricing page lists different figures on its plan cards and its comparison table. The cards appear to show the annual-billing effective rate. — [JamBase pricing](https://data.jambase.com/pricing)

### Inferences
- `Offer.validFrom` follows schema.org semantics: when the offer becomes valid. That is plausibly the public on-sale time, but JamBase docs do not define it that way, and it may just be the record's creation time. Validate against Ticketmaster `sales.public.startDateTime` for the same events before relying on it.
- JamBase cannot provide presale windows. Ticketmaster Discovery stays the only structured presale source in the current stack.
- The app sits on the free tier (non-commercial, 1,000 calls/mo). Any commercial launch needs at least Startup.

### Gaps
- The semantics of `validFrom` are unconfirmed.
- I did not read the jambase.com/terms clauses on caching or storage.

## Legal: scraping Ticketmaster/presale sites, ToS, BOTS Act, notable cases

### Takeaway
The BOTS Act (2016) targets circumventing ticket-purchase security measures and purchase limits, not reading event metadata. The FTC's 2025–2026 cases (Key Investment Group; Ticketmaster/Live Nation) are about buying tickets, and both survived motions to dismiss. Scraping presale info for alerts falls under breach of contract and ToS more than the BOTS Act. Ticketmaster's consumer ToS (effective 2025-08-12) could not be read in full.

### Cited Findings
- In August 2025 the FTC sued Key Investment Group under the BOTS Act. It alleges KIG obtained about 380,000 tickets from November 2022 to December 2023, Eras Tour and Springsteen tickets among them, by using sham accounts and masked IPs to get around Ticketmaster purchase limits. — [The Hill](https://thehill.com/business/5460117-ftc-concert-ticket-scalpers-lawsuit/); [Hollywood Reporter](https://www.hollywoodreporter.com/business/business-news/ftc-sues-ticket-resale-company-over-eras-tour-tickets-1236347189/)
- KIG pre-emptively sued the FTC in July 2025, arguing "over-reaching". It later argued it uses no bots and circumvents no "security measure". The FTC replied that circumvention needs no bots. A judge denied KIG's dismissal around April 2026 and held that the Act reaches more than bot-powered efforts. — [TicketNews 2025-07](https://www.ticketnews.com/2025/07/maryland-companies-sue-ftc-alleging-over-reaching-on-bots-act-crackdown/); [DMN 2025-12](https://www.digitalmusicnews.com/2025/12/29/ftc-key-investment-group-dismissal/); [DMN 2026-04](https://www.digitalmusicnews.com/2026/04/30/bots-act-case-continues/)
- The FTC also sued Ticketmaster and Live Nation, including BOTS Act claims. A judge denied Ticketmaster's motion to dismiss in 2026. This is not a finding of a violation. — [Billboard](https://www.billboard.com/pro/ticketmaster-face-ftc-ticket-resale-lawsuit-bots-act/); [TicketNews 2026-09](https://www.ticketnews.com/2026/09/ticketmaster-ftc-bots-act-lawsuit-dismissal-denied/)
- Ticketmaster consumer Terms of Use show "Effective Date: August 12, 2025". The body text was not retrievable, so I cannot quote its scraping clauses. — [legal.ticketmaster.com/terms-of-use](https://legal.ticketmaster.com/terms-of-use/)
- Songkick's new GM previously faced a Ticketmaster hacking scandal. The 2020 Ticketmaster/CrowdSurge-Songkick criminal case ended in a $10M DOJ fine against Ticketmaster for accessing Songkick systems. This is background, and the TicketNews headline references it. — [TicketNews 2026-10](https://www.ticketnews.com/2026/10/suno-hires-michael-chua-songkick-ticketmaster-hacking/)

### Inferences
- An alerts-only app that reads presale windows and never buys tickets or touches the queue is unlikely to fall under the BOTS Act, which concerns circumventing purchase controls. The main risks are contract and ToS breach, plus CFAA or state-law claims if it gets around technical blocks.
- Using the sanctioned Discovery API is the defensible path. Scraping ticketmaster.com or presale-code sites adds ToS risk with little gain.

### Gaps
- No quoted anti-scraping clause from Ticketmaster's consumer ToS (the page body did not render).
- I did not search for scraping case law such as hiQ v. LinkedIn, Meta v. Bright Data, or Ticketmaster v. RMG (2007, which applied ToS to automated access). These are known from background knowledge, not verified this session.
- The $10M DOJ fine detail comes from background knowledge. The cited article confirms only the "hacking scandal" framing.
