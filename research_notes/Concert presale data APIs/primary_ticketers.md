# Primary ticketers (non-Ticketmaster) — presale / on-sale data via API (as of Dec 2026)

Research scope: AXS, DICE, SeeTickets, Eventbrite, Etix, Tixr, Universe, Live Nation affiliates (Front Gate, TicketWeb), VenuePilot, Prekindle, ShowClix, Ticketmaster Partner API vs Discovery API. US focus. About 15 searches and fetches. Labels used below: **[verified-docs]** means confirmed on the platform's own docs page; **[secondary]** means a third-party or forum source; **[inferred]** means my reasoning, not a source.

## 1. Which platforms have a public, partner-only or affiliate API, and how does a small startup get access?

### Takeaway
Ticketmaster Discovery API is the only self-serve, free, cross-promoter API found with structured presale data. It also covers Universe and Front Gate events through its `source` filter. Every other primary ticketer exposes data only to the event's own organizer (DICE, Eventbrite, Prekindle, Universe, Tixr, ShowClix, Etix), through bespoke partnerships (AXS, TM Partner API), or through an affiliate feed with use restrictions (SeeTickets via Awin, UK/EU-focused).

### Cited Findings
**Ticketmaster Discovery API (baseline, for comparison)**
- [verified-docs] The `source` filter accepts `ticketmaster`, `universe`, `frontgate` and `tmr`. `ticketweb` is not in the enum. — [TM Discovery API v2](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- [verified-docs] Default quota is 5,000 calls/day and 5 requests/second. — [TM Discovery API v2](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- [verified-docs] The Discovery Feed is open to the public with an API key. If you join the affiliate program (via Impact), event URLs in the feed carry affiliate tracking. — [TM Discovery Feed 2.0](https://developer.ticketmaster.com/products-and-docs/apis/discovery-feed); [TM affiliates via Impact](https://ticketmaster.com.au/affiliates)

**Ticketmaster Partner API (not the same as Discovery)**
- [verified-docs] Access goes to "a select number of partners, for specific use cases". The Distributed Commerce team grants it. Channel partners need "specific agreements on usage". — [TM Partner API FAQ](https://developer.ticketmaster.com/support/partner-api-faq/)
- [verified-docs] The Partner API is about transactions (event details, availability, reservations). The FAQ mentions onsale dates only for troubleshooting reservations. The Availability API returns an onsale timestamp in UTC. — [TM Partner API FAQ](https://developer.ticketmaster.com/support/partner-api-faq/); [TM Availability API](https://developer.ticketmaster.com/products-and-docs/apis/partner/availability)

**AXS (AEG)**
- [secondary] No public events or discovery API. AXS developer tools cover venue-operator use cases (access control, ticket redemption). The suggested route is the AXS partnerships team at solutions.axs.com/us/partnerships-integrations for bespoke access. — [MoEngage partner guide: AXS](https://moengage.com/docs/partner-guide/personalize-and-optimize/dynamic-content/events-and-ticketing/axs)
- [secondary] A third-party API marketplace also says AXS publishes no public developer API. That listing sells a scraped "axs.com API". — [parse.bot listing](https://parse.bot/marketplace/b83d3df1-87b9-4c51-b6fb-154a6976a71c/axs-com-api)
- [verified-docs, fan page] Event partners set when tickets go on sale. Presales come through artists, fan clubs, credit-card programs and similar. — [AXS fan guide](https://axs.com/features)

**DICE**
- [verified-docs] The DICE Partners API is GraphQL at `partners-endpoint.dice.fm/graphql`. It uses a Bearer token generated in MIO, DICE's promoter dashboard. It lets "downstream systems query ... entities related to a partner's events". The `viewer` returns "the currently authenticated partner", so data covers only that partner's own events. — [DICE Partners API docs](https://partners-endpoint.dice.fm/graphql/docs/index.html)
- [secondary] apis.io says the API is for DICE partners, not an open self-service developer program. — [apis.io DICE](https://apis.io/providers/dice-fm/)
- I found no DICE affiliate program for ticketing. The FlexOffers "Dice" program is the tech job board, not DICE. — [FlexOffers](https://www.flexoffers.com/affiliate-programs/dice-affiliate-program)

**SeeTickets**
- [verified-docs, Awin] The See Tickets UK affiliate program runs on Awin. It advertises 35,000+ events on sale at any time. Awin may provide "event listings, dates, times, artists and organisers". — [Awin See Tickets UK profile](https://ui.awin.com/merchant-profile/7816); [Awin See Tickets terms](https://ui.awin.com/merchant-profile-terms/7816)
- [verified-docs, Awin] Affiliates "are unable to subcontract the data contained in the See Tickets feed to third parties". Commission is per net ticket sold, paid monthly. Phone orders, cancellations and white-label sales are excluded. — [Awin terms](https://ui.awin.com/merchant-profile-terms/7816); [Awin commission groups](https://ui.awin.com/merchant-profile/7816/commission-groups)
- Cookie length conflicts: the Awin profile and FlexOffers show 1 day, affi.io shows "up to 30 days". — [FlexOffers](https://flexoffers.com/?p=83125); [affi.io](https://affi.io/m/see-tickets-uk)
- Other Awin programs found: See Tickets Switzerland and Portugal. I found no US-specific See Tickets affiliate program. — [Awin 19224](https://ui.awin.com/merchant-profile/19224); [affi.io See Tickets PT](https://affi.io/m/see-tickets-pt)

**Eventbrite**
- [secondary, official announcement in Eventbrite's Google group] Public Event Search (`GET /v3/events/search/`) shut down on Dec 12, 2019. Whitelisted keys kept access until Feb 20, 2020. — [Eventbrite API group: shutdown](https://groups.google.com/g/eventbrite-api/c/FT2MsDswdrA); [GitHub issue](https://github.com/Automattic/eventbrite-api/issues/83)
- [verified-docs] The current v3 reference marks event search as deprecated. Event endpoints are organized by organization, venue and series. Retrieving one event by ID and listing events by venue still exist. — [Eventbrite API v3 reference](https://www.eventbrite.co.uk/platform/new/api)
- [secondary] Developers say the API now returns only events that belong to your own organization. There is no public search. — [Eventbrite API group: 404s on public events](https://groups.google.com/g/eventbrite-api/c/NxLHqrcuuJQ); [logiover guide](https://logiover.pages.dev/guides/eventbrite-api-alternative-public-event-search/)
- [verified-docs, changelog] Eventbrite updated its rate limits in June 2025. I did not get the numbers. — [Eventbrite changelog](https://www.eventbrite.co/platform/docs/changelog)

**Etix**
- [secondary, 2018, possibly outdated] A forum thread says Etix offers an "open API to access specific event details", with docs at api.etix.com. — [The Events Calendar forum](https://theeventscalendar.com/support/forums/topic/using-the-etix-ticketing-platforms-api-on-event-calendar-pro/)
- [secondary] A third-party developer page describes the Etix API mainly as ticketing and checkout integration for partners. — [SportsFirst Etix API](https://www.sportsfirst.net/sportsapi/etix-api)
- I found no Etix affiliate program or public events feed.

**Tixr**
- [secondary] A Tixr connection needs a Client Partner Key and a Private Key issued by Tixr, so access is partner-issued. — [DailyStory Tixr integration](https://docs.dailystory.com/article/tixr-integration.html)
- [secondary, unverified] SportsFirst cites tixr.com/developers, a base URL of api.tixr.com/v1, key-in-header auth, and webhooks for events, transfers and orders. — [SportsFirst Tixr API](https://www.sportsfirst.net/sportsapi/tixr-tickets-api)

**Universe (owned by Ticketmaster)**
- [verified-docs] Universe offers a GraphQL API at universe.com/graphql (POST), plus webhooks and widget callbacks. It uses OAuth apps and Bearer tokens. Example queries are scoped to hosts (`host(id){ events {...} }`). — [Universe API options](https://developers.universe.com/docs/api-options); [Universe docs](https://developers.universe.com/docs); [uniiverse/graphql-examples](https://github.com/uniiverse/graphql-examples)
- [verified-docs] Universe events can be queried through TM Discovery with `source=universe`. — [TM Discovery API v2](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)

**Live Nation affiliates: Front Gate, TicketWeb**
- [verified-docs] Front Gate (festivals) can be queried through TM Discovery with `source=frontgate`. — [TM Discovery API v2](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- TicketWeb is not a listed Discovery `source` value. — [TM Discovery API v2](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- I found no separate public "Live Nation API". Live Nation distribution goes through the Ticketmaster developer portal (Discovery, Partner, Affiliate). — [TM Distribution partners](https://developer.ticketmaster.com/partners/distribution-partners)

**Prekindle**
- [verified-docs] Prekindle has a REST Event API (v1.0.3) documented on SwaggerHub. Keys come from the organizer dashboard (Preferences → Integrations → API Keys). Its marketing says "no approvals or long setup required". — [Prekindle API documentation](https://prekindlesupport.freshdesk.com/support/solutions/articles/12000108285-prekindle-api-documentation); [Prekindle features](https://www.prekindle.com/features)

**ShowClix (now Leap Event Technology)**
- [verified-docs] ShowClix has a JSON:API-style REST API and an Event Streaming API for real-time notifications of platform events. The older class reference uses token auth on seller-linked Event objects. — [ShowClix API events](https://technically.showclix.com/events.html); [ShowClix Event Stream](https://technically.showclix.com/eventstream.html); [Leap/ShowClix class definitions](https://developer.leapevents.com/)

**VenuePilot**
- I found no public sources on a VenuePilot API.

### Inferences
- [inferred] Prekindle, ShowClix, Universe, DICE and Eventbrite keys are organizer credentials. A discovery app can only use them if each venue or promoter grants access, or shares a key under a data agreement. That is a business-development path, not self-serve.
- [inferred] For a small US startup, the realistic programmatic options are: (1) TM Discovery API/Feed, which covers TM, Universe and Front Gate; (2) per-venue partnerships with independent clubs on DICE, Prekindle, Tixr, Etix or Eventbrite; (3) affiliate feeds, where only See Tickets on Awin was confirmed, and it is UK/EU-focused.
- [inferred] Live Nation runs no separate public partner API beyond the TM portal.

### Gaps
- AXS, Tixr and Etix official developer portals were not fetched directly. I could not confirm current (2026) Etix public API status. api.etix.com could be stale.
- VenuePilot: no information found.
- Whether See Tickets US (CTS Eventim) has a US affiliate feed: not found.
- Whether TicketWeb events appear in Discovery under `source=ticketmaster`: unconfirmed.

## 2. Does each API expose presale start/end, public on-sale time, presale names/types, or presale codes?

### Takeaway
Only TM Discovery gives named presales with start and end times across promoters. DICE gives event-level `announceDatetime`, `onSaleDatetime` and `offSaleDatetime`, for your own events only. Eventbrite lets you infer presale and on-sale times from each ticket class's `sales_start`. No API reviewed exposes presale codes.

### Cited Findings
- [verified-docs] TM Discovery `sales.public` has `startDateTime`, `endDateTime` and `startTBD`. Each item in `sales.presales[]` has `name`, `description`, `url`, `startDateTime` and `endDateTime`. — [TM Discovery API v2](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- [verified-docs] DICE `Event` has `announceDatetime`, `onSaleDatetime` and `offSaleDatetime`. It has no explicit presale date field. `TicketType` has no sale-start field. `TicketType.priceTiers[].time` is an undocumented Datetime. `PRESALE` appears only as a `TicketFeeCategory` enum value. — [DICE Partners API docs](https://partners-endpoint.dice.fm/graphql/docs/index.html)
- [secondary, Eventbrite staff reply in the official group] "Presale and on sale dates will be based on ticket class sales start times." Use `GET /v3/events/:event_id/ticket_classes/`. — [Eventbrite API group: On Sale, Presale dates](https://groups.google.com/g/eventbrite-api/c/r43WSHbeZY8)
- [verified-docs] Eventbrite ticket class examples show `on_sale_status` (e.g. "AVAILABLE"), `sales_start` and `sales_end`. — [Eventbrite: Working With Ticket Classes](https://amp.eventbrite.es/platform/docs/ticket-classes)
- [secondary] The Ruby SDK says ticket classes with future start dates are `NOT_YET_ON_SALE`. A Nintex doc lists only available or sold out, so the set of values is not confirmed. — [rubydoc EventbriteSDK::TicketClass](https://www.rubydoc.info/gems/eventbrite_sdk/EventbriteSDK/TicketClass); [Nintex](https://help.nintex.com/en-US/nwc/Content/Designer/Actions/Eventbrite-CreateATicketClass.htm)
- [secondary] Externally ticketed Eventbrite events return `ticket_classes: []`. — [Eventbrite API group](https://groups.google.com/g/eventbrite-api/c/KTnHAPNtMpY)
- [verified-docs] The TM Partner Availability API returns an onsale timestamp in UTC. — [TM Availability API](https://developer.ticketmaster.com/products-and-docs/apis/partner/availability)
- [verified-docs, Awin] The See Tickets feed includes "event listings, dates, times". It does not say whether on-sale or presale times are included. — [Awin terms](https://ui.awin.com/merchant-profile-terms/7816)

### Inferences
- [inferred] Presale codes are never exposed by any API reviewed. Artists, fan clubs and card issuers hand them out outside the API, and TM `presales[].description` sometimes holds instructions only.
- [inferred] Eventbrite presales are only distinguishable by ticket class name, e.g. "Presale" or "Early Bird". There is no typed presale field.
- [inferred] The Prekindle, ShowClix, Universe and Tixr schemas were not inspected for sale-start fields. Ticketing platforms usually model a sale window per ticket type, but this is unverified.

### Gaps
- Field-level schemas for the Prekindle SwaggerHub spec, ShowClix, Universe, Tixr, Etix and AXS were not checked.
- Whether DICE `onSaleDatetime` reflects the first presale or the general sale: undocumented.

## 3. Pricing, free tier and rate limits

### Takeaway
TM Discovery is free at 5,000 calls/day and 5 req/s. Organizer APIs (DICE, Prekindle, Eventbrite) cost nothing beyond the organizer account but are scoped to that organizer's events. Affiliate programs are free to join and pay commission instead. No published API pricing was found for AXS, Tixr or Etix, which are partnership-negotiated.

### Cited Findings
- [verified-docs] TM Discovery: 5,000 calls/day, 5 req/s by default. — [TM Discovery API v2](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/)
- [verified-docs] Prekindle keys are self-generated from the dashboard, "no approvals". — [Prekindle features](https://www.prekindle.com/features)
- [verified-docs] DICE tokens are self-generated in MIO by the partner. — [DICE Partners API docs](https://partners-endpoint.dice.fm/graphql/docs/index.html)
- [verified-docs, Awin] See Tickets pays commission per net ticket, monthly via Awin. — [Awin commission groups](https://ui.awin.com/merchant-profile/7816/commission-groups)
- [secondary] Shopper.com claims a 5% See Tickets payout. This aggregator figure is low confidence. — [shopper.com](https://shopper.com/partnerships/seetickets-com-affiliate-program)
- [verified-docs, changelog] Eventbrite updated its rate limits in June 2025. Numbers were not retrieved. — [Eventbrite changelog](https://www.eventbrite.co/platform/docs/changelog)

### Inferences
- [inferred] For presale alerts, the TM quota (5,000/day) is enough if you poll the Discovery Feed or filter by attraction instead of polling each event.

### Gaps
- Eventbrite's current rate-limit numbers. The rate-limits doc page did not render.
- AXS, Tixr and Etix pricing and limits: not public.

## 4. Terms of use: attribution, caching, notifications, commercial use

### Takeaway
I verified only two restrictive terms. See Tickets affiliates may not pass feed data to third parties. TM Partner API use is bound by specific usage agreements. I did not fetch the TM Discovery terms (attribution, caching) or the Eventbrite API terms in this pass.

### Cited Findings
- [verified-docs, Awin] See Tickets affiliates "are unable to subcontract the data contained in the See Tickets feed to third parties". — [Awin terms](https://ui.awin.com/merchant-profile-terms/7816)
- [verified-docs] TM channel partners need "specific agreements on usage". — [TM Partner API FAQ](https://developer.ticketmaster.com/support/partner-api-faq/)
- Eventbrite publishes separate API Terms of Use (not read). — [Eventbrite API Terms](https://www.eventbrite.co.uk/support/articleredirect?anum=8483)

### Inferences
- [inferred] Organizer-scoped APIs (DICE, Prekindle, Eventbrite) bind the key holder to the platform's terms. A third-party app using a venue's key probably needs that venue's explicit authorization, and possibly the platform's too.

### Gaps
- TM Discovery terms on attribution, caching and display were not read here. Another researcher may cover them.
- Eventbrite, DICE and Prekindle API terms on push notifications or commercial redistribution were not read.

## 5. Coverage: what share of US concerts and venues each one tickets

### Takeaway
No reliable market-share numbers were found in this pass. Qualitatively: TM/Live Nation (with Front Gate, Universe and TicketWeb) and AXS dominate arenas and amphitheaters. DICE, Etix, Tixr, Prekindle, SeeTickets, Eventbrite and similar platforms skew to independent clubs, festivals and smaller rooms. The ticketer is chosen per venue or promoter, so independent-venue coverage is fragmented.

### Cited Findings
- [verified-docs, Awin] See Tickets: 35,000+ events on sale at any time, globally (UK-heavy). — [Awin See Tickets UK](https://ui.awin.com/merchant-profile/7816)
- [verified-docs] DICE describes its partners as venues, promoters, artists and festivals. — [apis.io DICE](https://apis.io/providers/dice-fm/)
- [verified-docs, AXS fan page] Event partners choose on-sale timing and presale channels. — [AXS fan guide](https://axs.com/features)

### Inferences
- [inferred] TM Discovery alone covers most US arena and amphitheater shows. Shows on AXS, DICE, Etix, Tixr, Prekindle and Eventbrite would be missing unless an aggregator fills the gap. Bandsintown, Songkick and JamBase may not carry presale times either; that is out of scope here.

### Gaps
- No sourced US market-share figures for any ticketer. Pollstar, Billboard and DOJ v. Live Nation filings would be the sources to check.
