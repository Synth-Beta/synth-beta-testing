# Live-music short-form formats and hooks (TikTok + IG Reels, Sept-Dec 2026)

Method and data provenance (read first):
- Pulled 2026-12-17. TikTok data came from Monid: free `sft /free/tiktok/search` (20 queries, last-3-months, most-liked), then paid `scrapecreators /tiktok/search-keyword` (8 queries, last-6-months, with author follower counts), `litescrape /tiktok/video` (follower counts) and `litescrape /tiktok/transcript` (hooks). IG data came from `scrapecreators /instagram/search-reels` (6 queries). Total paid spend was about $0.04.
- Raw outputs: `C:/Users/tejvi/AppData/Local/Temp/claude/s/346261804626/scratchpad/monid/` (tt_*.json, sc/dl_*.json, ls/*.json, ig/*.json, summary.txt).
- All view, like, comment (c) and share (s) counts are as returned by the API on 2026-12-17. "fol" means the creator's follower count at pull time, not at posting.
- Hooks marked **[spoken]** are verbatim from the auto-transcript, opening lines. These are auto-captions, so some proper nouns are misheard (noted). Hooks marked **[caption]** are the post caption. The caption is usually, but not verifiably, the on-screen text.
- The free sft quota (shared across parallel agents) ran out mid-run, so some transcripts and profiles are missing. IG follower counts were not returned by the reels search and are **unverified**.
- Synth baseline: TikTok @getsynth.app has 394 followers, 20.6K likes and 287 posts (sft profile pull).

## 1. Which formats about specific artists, venues or scenes get 100K+ views from small/mid accounts (<50K followers)?

### Takeaway
Eight formats repeatedly reach 100K-600K+ views from accounts under 50K followers. They are: venue mythology explainers, artist/scene origin lore, first-time-at-iconic-venue reactions, "underrated" picks, ticket-price takes, fan/raver typology, US-vs-Europe scene comparisons, and safety/PSA micro-stories. The extreme outlier is a 160-follower account that got 604K views on a 61s "Why can't you get into Berghain?" explainer. The venue-explainer format has the strongest proof for Synth.

### Cited Findings

**Format catalog (each entry: example videos, hook, why it works)**

**F1. Venue mythology explainer ("why is this club famous / why can't you get in")**. Faceless or voiceover, 35-80s.
- @drop.by.egor.g (fol 160): 603,770 v, 46,203 l, 135 c, 1,516 s, 61s, posted 2026-11-23. [spoken] "Why can't you get into the most famous techno club in the world? Wait, they just say no. Berghain, Berlin. Since 2004, it's been inside an old power plant." That is 3,773x its follower count. — [TikTok](https://www.tiktok.com/@drop.by.egor.g/video/7711415125026147606)
- @rafaberlintours (fol 24.4K, Spanish): 421,091 v, 30,006 l, 464 c, 1,668 s, 81s, 2026-11-27. [caption] "Ni lista de invitados, ni fotos, ni reglas claras. Así se construyó el mito de la discoteca más famosa del mundo, Berghain." No transcript was available. — [TikTok](https://www.tiktok.com/@rafaberlintours/video/7712983000975297825)
- @pablo_por_ahii (fol 402, Spanish): 113,155 v, 16,183 l, 45 c, 957 s, 37s, 2026-12-09. [caption] "En una ciudad dividida durante 28 años, la música fue lo primero en unirla. Berghain: una antigua central eléctrica…" — [TikTok](https://www.tiktok.com/@pablo_por_ahii/video/7717398061030313238)
- @derklang (fol 10.6K): 127,385 v, 9,216 l, 23 c, 280 s, 36s, **2026-08-19 (before Sept)**. [spoken, auto-transcribed] "how can a club have more fame than any other club? … this is the story of [Berghain]. In 2003 closed [Ostgut]…" — [TikTok](https://www.tiktok.com/@derklang/video/7675685808350727446)
- @djjonmccray (fol 5.7K): 47,073 v, 5,776 l, 41 c, 257 s, 154s, 2026-10-15. [spoken] "As someone who loves techno music, the best thing about [Berghain] is not even the techno music, but how it uses human psychology… Did you know that there's very few mirrors, if any, inside?" — [TikTok](https://www.tiktok.com/@djjonmccray/video/7696696539720338701)
- Why it works: a question with a hidden rule (door policy, no photos, 30-hour parties) creates a curiosity gap. Venue facts (power plant, 2004, Sven Marquardt) give a payoff. Viewers can enjoy it without ever going.

**F2. Artist rise / origin lore (documentary mini-bio)**. Date-and-place cold open, 60-435s.
- @zeep.clips (fol 17.8K): 64,453 v, 9,905 l, 174 c, 1,183 s, **435s**, 2026-11-30. [spoken] "June 22nd, 2021, Red Rocks Amphitheater, Colorado. For the first time since the pandemic shut everything down, the venue is allowed to be completely full again… And the artist they picked to open the doors back up wasn't a rock band or a pop star. It was a dubstep producer from Philadelphia named Subtronics." [caption] "From getting laid off at a grocery store to reopening Red Rocks and selling out arenas. This is the rise of @subtronics. Who should I cover next?" — [TikTok](https://www.tiktok.com/@zeep.clips/video/7714004169312554253)
- @makadiofficial (fol 36.5K): 470,662 v, 139,243 l, 1,585 c, 12,107 s, 144s, 2026-11-03. [spoken] "Juan Atkins the black man who created techno music died on Friday… I need y'all to understand who this legendary man actually was because a lot of y'all are about to hear his name for the first time." This is the creator's claim and was not verified here. — [TikTok](https://www.tiktok.com/@makadiofficial/video/7704005826905787662)
- @edmmusicig (fol 239K, above threshold): 1,569,232 v, 105,456 l, 1,196 c, 4,720 s, 59s, 2026-10-20. [caption] "From an 80s video game to stadiums around the world…" (Zombie Nation "Kernkraft 400" story). Also 1,570,552 v, 37s, 2026-10-27, [caption] "All it took was three notes and a train ride" (Paul Kalkbrenner / Berlin Calling). — [TikTok 1](https://www.tiktok.com/@edmmusicig/video/7698797141333937438), [TikTok 2](https://www.tiktok.com/@edmmusicig/video/7701152398210895134)
- @dailyravepost (fol 9.4K): 146,450 v, 22,255 l, 229 c, 2,859 s, 54s, 2026-12-12. [caption] "Egyptian Lover bringing old-school electro energy… More than four decades into his career…" — [TikTok](https://www.tiktok.com/@dailyravepost/video/7718303866336349470)
- Why it works: an underdog arc (laid off, then Red Rocks), a news peg (a death, an anniversary) and an "about to hear his name for the first time" framing make sharing feel like teaching. Makadi's share rate was 2.6% of views.

**F3. Scene / genre explainer ("techno is divided", "hardcore continuum")**. Interview clip plus edit, 22-54s.
- @monochromedits (fol 61.4K, slightly above threshold): 2,697,035 v, 604,602 l, 1,662 c, 29,075 s, 32s, 2026-11-23. [spoken] "Techno is, has divided into Gabba techno, … Detroit techno. I think the techno that people [are] into in America is very different from techno in Britain." Also 11,314,879 v, 26s, 2026-11-16 (playlist series), and 194,110 v, 54s, 2026-11-27, [spoken, Kode9] "What happened when acid house collided with Afro Caribbean music culture?" — [TikTok 1](https://www.tiktok.com/@monochromedits/video/7711411357194734870), [TikTok 2](https://www.tiktok.com/@monochromedits/video/7708815638554316054), [TikTok 3](https://www.tiktok.com/@monochromedits/video/7712898809331748118)
- @techno.memes.666 (fol not retrieved): 2,656,939 v, 409,175 l, 1,870 c, 13,807 s, 19s, 2026-09-27. [caption] "Exactly like he said lol #techno #rave #bochka #usa #europe" — [TikTok](https://www.tiktok.com/@techno.memes.666/video/7690217561366990102)
- Why it works: a taxonomy gives viewers a place to self-locate ("I'm Detroit"), and the regional contrast (US vs UK vs Germany) invites comments.

**F4. First time at a legendary venue (reaction / testimonial)**. Selfie talk, 15-28s.
- @medheal22 (fol 3,618): 2,255,577 v, 106,712 l, 244 c, 5,576 s, 20s, 2026-11-23. [spoken] "You guys, I just spent nine hours at [Berghain] and I can definitely say that my experience and my view on life has definitely changed." (The transcript reads "Beckheim".) — [TikTok](https://www.tiktok.com/@medheal22/video/7711354160960097544)
- @dbo.4l (fol 13.7K): 191,539 v, 13,718 l, 123 c, 2,818 s, 28s, 2026-11-08. [spoken] "Fabric might just be one of the best clubs in London. As soon as you step into that place, you know you're in for a good night." — [TikTok](https://www.tiktok.com/@dbo.4l/video/7705838051083210006)
- @lul_rola5 (fol 1,088, DC): 23,648 v, 1,618 l, 30 c, 275 s, 36s, 2026-10-12. [spoken] "I went to a reggaeton rave in D C, and I wasn't expecting this. Where are we? At Echo Stage." — [TikTok](https://www.tiktok.com/@lul_rola5/video/7695793419284778270)
- @unhinged4him (fol 3,253): 8,806,075 v, 620,842 l, 1,791 c, 34,032 s, 15s, 2026-09-08. [caption] "Can anyone who's been confirm ?" (Berghain). No transcript. — [TikTok](https://www.tiktok.com/@unhinged4him/video/7683195361879493910)
- Why it works: the venue name is a search magnet, and "has anyone been / confirm" pulls expert comments.

**F5. Venue re-review / ravers' guide (critic voice)**. 170s+.
- @jdreviewsldn (fol 4,660): 64,294 v, 3,392 l, 40 c, 323 s, 174s, 2026-09-30. [spoken] "I went back to a venue I hated to see if it could change my mind. So here's your updated ravers guide to XOYO London, an 800 capacity, 2 room multigenre venue…" — [TikTok](https://www.tiktok.com/@jdreviewsldn/video/7691389654708260129)
- Why it works: the reversal hook ("a venue I hated") plus utility (capacity, rooms, ownership change). Reach is modest, but views run at 14x followers.

**F6. "Underrated artist" / small-artist push**. 7-41s, often a lyric/edit loop.
- @castlezarchiv3 (fol 921): 70,794 v, 18,938 l, 97 c, 792 s, 28s, 2026-09-25. [caption] "people always talk about peep's sound but don't talk enough about how good of a writer he actually was." — [TikTok](https://www.tiktok.com/@castlezarchiv3/video/7689433323772366093)
- @charley_hill1 (fol not retrieved): 2,991,803 v, 633,345 l, 5,329 c, 152,828 s (5.1% share rate), 7s, 2026-12-04. [caption] "#frankocean #newmusic #stevelacy #smallartist save the song bottom right corner." — [TikTok](https://www.tiktok.com/@charley_hill1/video/7715285209582685454)
- @weareneoni (IG, fol unverified): 739,682 v, 98,136 l, 1,466 c, 49s, 2026-09-27. [caption] "TAG YOUR FAVORITE UNDERRATED ARTIST IN THE COMMENTS!" A second post got 274,356 v, 869 c, 38s, 2026-11-05. — [IG 1](https://www.instagram.com/reel/DdzIJ5SyiQa/), [IG 2](https://www.instagram.com/reel/DfXoOxLys-D/)
- @danielswall (fol 2.3M, big account): 12,994,362 v, 1,657,974 l, 59,883 s, 74s, 2026-12-04. [spoken] "For anyone who doesn't know who you are, what are some of the songs they might know you from?" (the "Most Underrated Songwriter" interview). — [TikTok](https://www.tiktok.com/@danielswall/video/7715265523612781854)
- Why it works: comparison to a known artist (Frank Ocean, Steve Lacy), a "tag your favorite" comment prompt and "save the song" CTA.

**F7. Ticket-price outrage / win**. Talking head or 6-12s reaction.
- @rated_t_for_tiktok (fol 425): 68,526 v, 2,300 l, **831 c**, 597 s, 126s, 2026-12-10. [spoken] "hello Langley Honey, wifey we need to talk about your ticket prices… you're not Morgan Wallen, you don't get to charge $400 face value for a pit ticket." Comments ran at 1.2% of views, the highest comment ratio in the set. — [TikTok](https://www.tiktok.com/@rated_t_for_tiktok/video/7717760751187922190)
- @addeilish (fol 1,194): 241,922 v, 47,478 l, 723 c, 12,766 s (5.3%), 12s, 2026-12-05. [caption] "the chances of getting anything under 100$ are low but i make it happen." — [TikTok](https://www.tiktok.com/@addeilish/video/7715668941900762382)
- @concerts.enthusiast (fol 6,094): 213,903 v, 7,179 l, 61 c, 103 s, 74s, 2026-11-08. [caption] "Disclaimer: These are face-value prices paid per ticket…" (a price-list format). — [TikTok](https://www.tiktok.com/@concerts.enthusiast/video/7705879342227655958)
- @averyfairy222 (fol not retrieved): 231,036 v, 26,107 l, 4,016 s, 6s, 2026-11-08. [caption] "BEST DAY EVERRRRR WE'RE SEEING OLIVIA FOR $70!!!" — [TikTok](https://www.tiktok.com/@averyfairy222/video/7705923539894816014)
- Why it works: a specific dollar figure plus a villain (presale pricing) or a win (cheap seats). Comments become price-sharing.

**F8. Fan / raver typology ("types of…", "which raver are you")**.
- @millz.dj (fol 17.3K): 81,858 v, 13,012 l, 112 c, 579 s, 9s, 2026-09-23. [caption] "WHICH RAVER ARE YOU?!!" — [TikTok](https://www.tiktok.com/@millz.dj/video/7688797122967194902)
- @meorhariz (fol 5,822): 121,732 v, 25,117 l, 414 c, 1,540 s, 48s, 2026-11-20. [caption] "How to spot fake fans at a My Chemical Romance concert." — [TikTok](https://www.tiktok.com/@meorhariz/video/7710205346618363143)
- @hozonemusic (fol 10.8K): 30,444 v, 4,296 l, 39 c, 269 s, 46s, 2026-12-05. [caption] "8 types of Ravers. Where you belong?" — [TikTok](https://www.tiktok.com/@hozonemusic/video/7715784447534107905)
- @bbethalexandra (fol 1.0M, big): 331,927 v, 42,799 l, 494 c, 64s, 2026-11-04. [caption] "TYPES OF GIRLS AT FREYA SKYE CONCERTS." [spoken] "Actually know Freya Sky? Like, did you know she was on junior Univision?" — [TikTok](https://www.tiktok.com/@bbethalexandra/video/7704376549759356192)
- Why it works: identity, because viewers tag the friend who is "that raver".

**F9. US vs Europe scene comparison / reaction**.
- @mos.worldwide (fol 1,819): 596,409 v, 20,349 l, 228 c, 219 s, 57s, 2026-10-19. [caption] "Who got the Best Raves? 🇺🇲🇪🇺" [spoken] "Where was this? Oh my God. This is sick." — [TikTok](https://www.tiktok.com/@mos.worldwide/video/7698417023033838862)
- @wavybrin (fol 348K, **2026-07-13, older**): 160,441 v. [caption] "American Raver x UK Raver ❤️‍🔥 Which one are you?" — [TikTok](https://www.tiktok.com/@wavybrin/video/7661826950863801630)

**F10. Rave safety / PSA micro-story (second person)**.
- @teestorytelling.co (fol 617): 278,093 v, 41,818 l, 50 c, 3,978 s, 59s, 2026-11-20. [spoken] "Three hours into the mixer, your mate goes quiet. What happens next decides if they get home tonight." [caption] "Tag that one mate takes it too far." — [TikTok](https://www.tiktok.com/@teestorytelling.co/video/7710355719144426774)
- Why it works: a second-person thriller structure plus an explicit tag-a-friend CTA. Views ran at 451x followers.

**F11. Rave 101 / PLUR education (creator-led)**. Bigger accounts.
- @brookegoodmannn (fol 276K): 70,058 v, 121s, 2026-10-14. [spoken] "EDM is becoming mainstream. Are you new to EDM? Perhaps your for you page brought you here for a reason." — [TikTok](https://www.tiktok.com/@brookegoodmannn/video/7696648222634298637)
- @colette.couillard (fol 658K): 122,994 v, 142s, 2026-10-16. [spoken] "today I calculated that I have been to over 25 raves since I turned 18 and I'm 19, so let's talk about raving." — [TikTok](https://www.tiktok.com/@colette.couillard/video/7697378625930185998)
- Note: large accounts get low views-to-follower ratios on this format (0.2-0.25x).

**F12. Nightlife-business story (founder / owner lessons, urban legend)**.
- @biolimit (fol 6,153): 379,353 v, 34,245 l, 23 c, 306 s, 63s, 2026-11-16. [spoken] "Opened a nightclub and paid 40 people to stand outside and not come in. It is opening night." [caption] "He Paid People NOT To Enter His Nightclub." — [TikTok](https://www.tiktok.com/@biolimit/video/7708661096768474390)
- @matthewkerolos (fol 46K, DC): 21,486 v, 1,635 l, 23 c, 121 s, 55s, 2026-12-11. [spoken] "this is Pete and he's one of the biggest club owners in the world… the founder of Echo Stage and Project [Glow]." This shows that an Echostage-founder story exists but performed modestly. — [TikTok](https://www.tiktok.com/@matthewkerolos/video/7717862405270818078)

**F13. Short-clip DJ/crowd moment at a named venue (tagged artist + venue)**. 12-56s, no talking.
- @omelomanie (fol 153): 130,192 v, 33,826 l, 63 c, **9,041 s (6.9%)**, 56s, 2026-11-08. [caption] "madeon at #echostage #madeon #dc" — [TikTok](https://www.tiktok.com/@omelomanie/video/7705749736942275854)
- @bassdropbrandon (fol 94): 69,217 v, 10,395 l, 77 c, 1,146 s, 24s, 2026-11-01. [caption] "i can smell a subby drop a mile away #johnsummit #subtronics #rave #dc #echostage" — [TikTok](https://www.tiktok.com/@bassdropbrandon/video/7703271627705879839)
- @macnadiacheese (fol 5,955): 228,382 v, 27,047 l, 83 c, 399 s, 24s, 2026-11-01 (Echostage, John Summit Halloween). — [TikTok](https://www.tiktok.com/@macnadiacheese/video/7703262596757064973)
- Why it works: the artist name plus a drop moment. Fans of the artist share it, and these are DC-local wins.

**F14. Venue-news reels (closures, demolitions, reopenings)**. Mostly IG, mostly older.
- @edmtrain (IG): 92,002 v, 7,356 l, 534 c, 7s, **2026-04-01 (older)**. [caption] "The Brooklyn Mirage has been fully demolished." — [IG](https://www.instagram.com/reel/DWkurC0tSoC/)
- @resident_advisor (IG): 136,481 v, 307 c, 93s, **2025-10-27 (older)**. [caption] "What's happening at Brooklyn Mirage?" — [IG](https://www.instagram.com/reel/DQVFr-dD1Gu/)
- @bobbyhendrickson (IG): 48,691 v, 300 c, 32s, **2026-01-04 (older)**. [caption] "The Brooklyn Mirage is turning into Pacha 🍒?!" — [IG](https://www.instagram.com/reel/DTG4w55gNGx/)
- @metrouk (TikTok, fol 2.8M): 74,486 v, 9s, 2026-12-15. [caption] "London superclub Drumsheds is officially bringing its music programme to an end…" — [TikTok](https://www.tiktok.com/@metrouk/video/7719482468650224935)
- Why it works: the high comment ratio (0.6% on edmtrain) comes from nostalgia and grief over a lost venue.

### Inferences
- The format most transferable to Synth is F1 (venue mythology explainer) applied to DC and US venues. It is proven at 160-24K followers with 113K-604K views, and Synth's best existing post (Echostage story, ~8K) is already this shape.
- Spanish-language Berghain explainers (rafaberlintours, pablo_por_ahii, brunodlhierro at 62,663 v with 684 fol) indicate that venue lore travels across languages. A DC venue told for a Latin audience (e.g., the reggaeton Echostage nights per @lul_rola5) is an untested angle.
- F13 (raw venue clip tagged with artist and venue) gives the cheapest DC-specific wins (Echostage clips from 94-153 follower accounts at 69K-130K).

### Gaps
- Follower counts for several high performers (charley_hill1, techno.memes.666, averyfairy222, all IG creators) could not be retrieved before quota ran out.
- No Sept-Dec 2026 venue-history video was found for 9:30 Club, Avant Gardner, Exchange LA or Space Miami. Searches returned only performance clips. A "9:30 club history" search returned nothing music-related.

## 2. What venue-story / club-history content wins, and what are its numbers?

### Takeaway
Berghain dominates venue-lore content by far: multiple 100K-600K explainers from tiny accounts, plus multi-million reaction videos. NYC "hidden history" (Limelight, Area) and venue self-histories do 20K-445K. Brooklyn Mirage stories in 2026 are news-driven (demolition, Pacha rumor) and live mostly on IG. Echostage and DC venue history is underexploited: the best Echostage-history-adjacent posts found are around 21-33K.

### Cited Findings
- **Berghain**: see F1 and F4. Also @rosaliachangedmylife (fol 4,562) got 1,945,266 v (42s, 2026-10-27). Rosalía's 2026 song "Berghain" inflates search volume for the term. Many top "berghain" results are Rosalía content, not club content. — [TikTok](https://www.tiktok.com/@rosaliachangedmylife/video/7701450848043388173)
- Berghain on IG: @bunnywelldressed 533,120 v, 130s, 2026-07-02, "How to dress to get into Berghain?" ([IG](https://www.instagram.com/reel/DaTXqkiO5fl/)). @reb_jaffe 1,153,590 v, 62s, **2026-01-07**, "How i got into #berghain" ([IG](https://www.instagram.com/reel/DTOnHqIESnS/)). @helloberliner 58,607 v, 9s, 2026-12-12, "22 years of Berghain. 32 hours to celebrate" ([IG](https://www.instagram.com/reel/Dg2fY6bx08h/)). @demodrops 61,018 v, 61s, 2026-10-24, the tax-court ruling story ([IG](https://www.instagram.com/reel/De4MO6LDRtv/)).
- Cross-posting gap: the same @djlovers.club Sven Marquardt clip got 1,032,350 v on TikTok vs 30,423 v on IG (@djloversclub). — [TikTok](https://www.tiktok.com/@djlovers.club/video/7689518767814053150); [IG](https://www.instagram.com/reel/Ddt7jINgOCH/)
- **NYC nightclub history**: @chrismurch_ (fol 152K) got 444,766 v, 40,474 l, 887 c, 2,977 s, 100s, 2026-09-26 (Limelight). [spoken] "For thousands who partied in the 80s and 90s in New York City, this place behind me was something magical. But for some, something tragic. I'm Chris. This is hidden history. Imagine a former church built in 1845…" — [TikTok](https://www.tiktok.com/@chrismurch_/video/7689870581847575838). The same creator's Area post got 61,992 v (75s, 2026-09-28).
- @djrossone (fol 6.4K) got 21,997 v, 336 s, 79s, 2026-09-05. [spoken] "What's up? I'm DJ Ross 1 and this is parties I wish I went to. Today's September 5th and tonight we're headed back to 1984 and we're going to our favorite club, Area." This is a recurring series format. — [TikTok](https://www.tiktok.com/@djrossone/video/7682046878724132109)
- **Venue self-history**: @afterdarkbristol (fol 1,665) got 35,325 v, 124 c, 49s, 2026-11-26. [spoken] "If you didn't know, this building used to be quite a lot of things… it was actually called Bar Latino. If anyone remembers that, please do let us know." The memory-recall request drove 124 comments. — [TikTok](https://www.tiktok.com/@afterdarkbristol/video/7712595789234605334)
- **Red Rocks**: the best lore piece is @zeep.clips (Subtronics/Red Rocks reopening, 64K, see F2). Red Rocks top posts are performance clips, e.g. @concertdenverdaddy 1,525,447 v (Evanescence, 28s, 2026-10-27, fol not retrieved). — [TikTok](https://www.tiktok.com/@concertdenverdaddy/video/7701218452517768461)
- **Fabric / XOYO / London**: see @dbo.4l (191K) and @jdreviewsldn (64K).
- **Space Miami**: top results are DJ and fan clips (e.g., @isabelladiaze 932,437 v, 140s GRWM "craziest thing ive done by far #clubspace", 2026-12-02). No history videos were found. — [TikTok](https://www.tiktok.com/@isabelladiaze/video/7714771955114675469)
- **Echostage / DC**: Echostage-related posts with lore elements were all small. @matthewkerolos (founder Pete Kalamoutsos) got 21,486 v. @echostagedc's own post "A DC return and Echostage debut, 5 years in the making" got 21,762 v (fol 14.7K) ([TikTok](https://www.tiktok.com/@echostagedc/video/7682534280479673613)). @howtfwefeelin (fol 97.6K) got 33,292 v, "and it sold out in seconds. full circle" (John Summit) ([TikTok](https://www.tiktok.com/@howtfwefeelin/video/7703310969648188702)). DC identity hooks: @ssofia.gg (fol 50.9K) 100,901 v, 2,318 s, 16s, 2026-11-23, "underrated city ⭐️🪩 @Club GLOW #washingtondc" ([TikTok](https://www.tiktok.com/@ssofia.gg/video/7711483466373713183)). @inthepitdmv (fol 557) 43,827 v, 11s, 2026-10-04, "Diplo shutting down Pennsylvania Ave at GLOW Block Party… Still not convinced DC is a real place…" ([TikTok](https://www.tiktok.com/@inthepitdmv/video/7692650188036410655)).
- **9:30 Club**: the only 50K+ item was a performance clip. @woody.rocks got 63,390 v, 175s, 2026-11-21 (They Might Be Giants). — [TikTok](https://www.tiktok.com/@woody.rocks/video/7710755518914071821)

### Inferences
- The winning venue-story template is: a question or rule in line one ("Why can't you get in…"), then founding year plus building origin (power plant, church), then the door/no-photo myth, then "what's inside", in 35-80s. Synth's Echostage story matched the topic but likely needed a sharper "forbidden or mysterious rule" or a "this place used to be…" reveal.
- DC venues have lore hooks that fit this template, but none of these were verified in this research: 9:30 Club's original F Street location, Echostage's warehouse origins, U Street/Black Cat history. Synth would need to fact-check before publishing.
- "Parties I wish I went to" (djrossone) and "hidden history" (chrismurch_) are named, repeatable series. A named series is a known retention device, but this is opinion, not measured here.

### Gaps
- No Avant Gardner, Exchange LA or 9:30 Club history videos were found in the window.
- No Brooklyn Mirage TikTok lore video was found. The Mirage searches returned Brooklyn Bridge and Brooklyn 99 noise.

## 3. What hooks open the top videos (exact first 1-3 seconds)? Hook library (48 verbatim hooks)

### Takeaway
Top hooks fall into six patterns. These are: (a) a question with a hidden rule; (b) a date-and-place cold open; (c) a contrarian "not X but Y" reveal; (d) a direct callout to an artist or viewer; (e) an identity typology; (f) a specific number or dollar figure. "Nobody talks about" appears as "people always talk about X but don't talk enough about Y".

### Cited Findings (verbatim; [spoken] = transcript opening, [caption] = post caption)
Question / hidden rule
1. [spoken] "Why can't you get into the most famous techno club in the world?" — [@drop.by.egor.g, 604K](https://www.tiktok.com/@drop.by.egor.g/video/7711415125026147606)
2. [spoken] "how can a club have more fame than any other club?" — [@derklang, 127K](https://www.tiktok.com/@derklang/video/7675685808350727446)
3. [caption] "Ever wondered what actually dictates entry into Berlin's most elusive club?" — [@djlovers.club, 1.03M](https://www.tiktok.com/@djlovers.club/video/7689518767814053150)
4. [spoken] "What happened when acid house collided with Afro Caribbean music culture?" — [@monochromedits, 194K](https://www.tiktok.com/@monochromedits/video/7712898809331748118)
5. [caption] "How to dress to get into Berghain?" — [@bunnywelldressed IG, 533K](https://www.instagram.com/reel/DaTXqkiO5fl/)
6. [caption] "What's happening at Brooklyn Mirage?" — [@resident_advisor IG, 136K, 2025](https://www.instagram.com/reel/DQVFr-dD1Gu/)
7. [caption] "Can anyone who's been confirm ?" — [@unhinged4him, 8.8M](https://www.tiktok.com/@unhinged4him/video/7683195361879493910)
8. [caption] "Who got the Best Raves?" — [@mos.worldwide, 596K](https://www.tiktok.com/@mos.worldwide/video/7698417023033838862)

Date / place cold open (documentary)
9. [spoken] "June 22nd, 2021, Red Rocks Amphitheater, Colorado." — [@zeep.clips, 64K](https://www.tiktok.com/@zeep.clips/video/7714004169312554253)
10. [spoken] "For thousands who partied in the 80s and 90s in New York City, this place behind me was something magical. But for some, something tragic." — [@chrismurch_, 445K](https://www.tiktok.com/@chrismurch_/video/7689870581847575838)
11. [spoken] "What's up? I'm DJ Ross 1 and this is parties I wish I went to." — [@djrossone, 22K](https://www.tiktok.com/@djrossone/video/7682046878724132109)
12. [spoken] "If you didn't know, this building used to be quite a lot of things" — [@afterdarkbristol, 35K](https://www.tiktok.com/@afterdarkbristol/video/7712595789234605334)
13. [caption] "En una ciudad dividida durante 28 años, la música fue lo primero en unirla." — [@pablo_por_ahii, 113K](https://www.tiktok.com/@pablo_por_ahii/video/7717398061030313238)
14. [caption] "Ni lista de invitados, ni fotos, ni reglas claras." — [@rafaberlintours, 421K](https://www.tiktok.com/@rafaberlintours/video/7712983000975297825)
15. [caption] "From an 80s video game to stadiums around the world" — [@edmmusicig, 1.57M](https://www.tiktok.com/@edmmusicig/video/7698797141333937438)
16. [caption] "All it took was three notes and a train ride" — [@edmmusicig, 1.57M](https://www.tiktok.com/@edmmusicig/video/7701152398210895134)
17. [caption] "From getting laid off at a grocery store to reopening Red Rocks and selling out arenas." — [@zeep.clips](https://www.tiktok.com/@zeep.clips/video/7714004169312554253)

Contrarian / reveal ("not X, but Y")
18. [spoken] "And the artist they picked to open the doors back up wasn't a rock band or a pop star." — [@zeep.clips](https://www.tiktok.com/@zeep.clips/video/7714004169312554253)
19. [spoken] "As someone who loves techno music, the best thing about [Berghain] is not even the techno music" — [@djjonmccray, 47K](https://www.tiktok.com/@djjonmccray/video/7696696539720338701)
20. [spoken] "Opened a nightclub and paid 40 people to stand outside and not come in." — [@biolimit, 379K](https://www.tiktok.com/@biolimit/video/7708661096768474390)
21. [caption] "He Paid People NOT To Enter His Nightclub" — same
22. [spoken] "I went back to a venue I hated to see if it could change my mind." — [@jdreviewsldn, 64K](https://www.tiktok.com/@jdreviewsldn/video/7691389654708260129)
23. [caption] "Got rejected by Berghain, accepted by the streets" — [@elzaabele, 5.85M](https://www.tiktok.com/@elzaabele/video/7690237047214329110)
24. [caption] "people always talk about peep's sound but don't talk enough about how good of a writer he actually was" — [@castlezarchiv3, 71K](https://www.tiktok.com/@castlezarchiv3/video/7689433323772366093)

Direct address / callout / news peg
25. [spoken] "Juan Atkins the black man who created techno music died on Friday" — [@makadiofficial, 471K](https://www.tiktok.com/@makadiofficial/video/7704005826905787662)
26. [spoken] "I need y'all to understand who this legendary man actually was because a lot of y'all are about to hear his name for the first time" — same
27. [spoken] "hello Langley Honey, wifey we need to talk about your ticket prices" — [@rated_t_for_tiktok, 69K](https://www.tiktok.com/@rated_t_for_tiktok/video/7717760751187922190)
28. [spoken] "EDM is becoming mainstream. Are you new to EDM?" — [@brookegoodmannn, 70K](https://www.tiktok.com/@brookegoodmannn/video/7696648222634298637)
29. [spoken] "Three hours into the mixer, your mate goes quiet. What happens next decides if they get home tonight." — [@teestorytelling.co, 278K](https://www.tiktok.com/@teestorytelling.co/video/7710355719144426774)
30. [spoken] "this is Pete and he's one of the biggest club owners in the world" — [@matthewkerolos, 21K](https://www.tiktok.com/@matthewkerolos/video/7717862405270818078)
31. [spoken] "For anyone who doesn't know who you are, what are some of the songs they might know you from?" — [@danielswall, 13M](https://www.tiktok.com/@danielswall/video/7715265523612781854)
32. [caption] "The Brooklyn Mirage has been fully demolished." — [@edmtrain IG, 92K, Apr 2026](https://www.instagram.com/reel/DWkurC0tSoC/)

First-person experience
33. [spoken] "You guys, I just spent nine hours at [Berghain]" — [@medheal22, 2.26M](https://www.tiktok.com/@medheal22/video/7711354160960097544)
34. [spoken] "I went to a reggaeton rave in D C, and I wasn't expecting this." — [@lul_rola5, 24K](https://www.tiktok.com/@lul_rola5/video/7695793419284778270)
35. [spoken] "Fabric might just be one of the best clubs in London." — [@dbo.4l, 192K](https://www.tiktok.com/@dbo.4l/video/7705838051083210006)
36. [spoken] "today I calculated that I have been to over 25 raves since I turned 18 and I'm 19" — [@colette.couillard, 123K](https://www.tiktok.com/@colette.couillard/video/7697378625930185998)
37. [spoken] "Where was this? Oh my God. This is sick." — [@mos.worldwide, 596K](https://www.tiktok.com/@mos.worldwide/video/7698417023033838862)
38. [caption] "How i got into #berghain" — [@reb_jaffe IG, 1.15M, Jan 2026](https://www.instagram.com/reel/DTOnHqIESnS/)
39. [caption] "POV you took the last minute viagogo ticket risk" — [@ashleygibb_, 421K](https://www.tiktok.com/@ashleygibb_/video/7696343137899302152)

Identity / typology
40. [caption] "WHICH RAVER ARE YOU?!!" — [@millz.dj, 82K](https://www.tiktok.com/@millz.dj/video/7688797122967194902)
41. [caption] "8 types of Ravers. Where you belong?" — [@hozonemusic, 30K](https://www.tiktok.com/@hozonemusic/video/7715784447534107905)
42. [caption] "How to spot fake fans at a My Chemical Romance concert." — [@meorhariz, 122K](https://www.tiktok.com/@meorhariz/video/7710205346618363143)
43. [caption] "TYPES OF GIRLS AT FREYA SKYE CONCERTS" — [@bbethalexandra, 332K](https://www.tiktok.com/@bbethalexandra/video/7704376549759356192)
44. [spoken] "Techno is, has divided into Gabba techno, … Detroit techno" — [@monochromedits, 2.7M](https://www.tiktok.com/@monochromedits/video/7711411357194734870)
45. [caption] "underrated city" (DC) — [@ssofia.gg, 101K](https://www.tiktok.com/@ssofia.gg/video/7711483466373713183)
46. [caption] "Still not convinced DC is a real place…" — [@inthepitdmv, 44K](https://www.tiktok.com/@inthepitdmv/video/7692650188036410655)

Number / money
47. [caption] "the chances of getting anything under 100$ are low but i make it happen" — [@addeilish, 242K](https://www.tiktok.com/@addeilish/video/7715668941900762382)
48. [caption] "BEST DAY EVERRRRR WE'RE SEEING OLIVIA FOR $70!!!" — [@averyfairy222, 231K](https://www.tiktok.com/@averyfairy222/video/7705923539894816014)

### Inferences
- The strongest small-account hooks name a famous place or person in the first sentence (Berghain, Red Rocks, Juan Atkins, Fabric). The proper noun is the search and recommendation anchor.
- A question hook (#1) outperformed a statement hook on the same topic in this sample: drop.by.egor.g got 604K vs derklang 127K vs djjonmccray 47K. This is an n-of-3 comparison, not causal.

### Gaps
- On-screen text could not be read directly. Caption hooks are a proxy.
- Some transcripts were unavailable (rafaberlintours, edmmusicig, concerts.enthusiast, unhinged4him, ssofia.gg) and returned 404 "resource not found". Many of these likely have no speech.

## 4. Typical lengths, comment/share ratios, and what drives shares/tags

### Takeaway
Venue/lore explainers run 36-81s, artist mini-docs 60-435s, and reaction/identity clips 6-20s. The highest share rates (5-7% of views) come from short artist-clip and "small artist / save the song" posts and money wins. Explicit "tag your mate / tag your favorite" CTAs appear on the posts with strong share or comment counts. Ticket-price rants generate the highest comment ratio (1.2%).

### Cited Findings (ratios computed from the API numbers above)
- Share rate (shares / views): omelomanie Madeon@Echostage 6.9%; addeilish ticket 5.3%; charley_hill1 small artist 5.1%; makadiofficial Juan Atkins 2.6%; zeep.clips Subtronics 1.8%; teestorytelling 1.4%; dbo.4l Fabric 1.5%; chrismurch_ Limelight 0.67%; drop.by.egor.g Berghain 0.25%; biolimit 0.08%. (Sources: URLs in sections 1-3.)
- Comment rate (comments / views): rated_t_for_tiktok ticket rant 1.2%; edmtrain Mirage demolished 0.58% (IG); afterdarkbristol venue self-history 0.35% (asks "if anyone remembers… let us know"); makadiofficial 0.34%; meorhariz fake fans 0.34%; drop.by.egor.g 0.02%. (Sources above.)
- Like rate: makadiofficial 29.6% and charley_hill1 21.2% are very high. drop.by.egor.g 7.7%. biolimit 9.0%.
- Tag CTAs present on strong posts: "Tag that one mate takes it too far" (teestorytelling, 3,978 s); "TAG YOUR FAVORITE UNDERRATED ARTIST IN THE COMMENTS" (weareneoni IG, 1,466 c); "save the song bottom right corner" (charley_hill1, 152,828 s); "Who should I cover next?" (zeep.clips, 174 c).
- Benchmarks: Socialinsider puts average TikTok engagement rate by views at 3.85% in H1 2026 (counting comments, shares, saves). Its Q2 vs Q3 framing is inconsistent across its own pages. — [Socialinsider](https://www.socialinsider.io/blog/tiktok-stats/)
- Sprout Social says the algorithm prioritizes "meaningful engagement," specifically saves and off-platform shares. — [Sprout Social](https://sproutsocial.com/insights/tiktok-metrics/)
- Metricool's 2026 study (2.3M posts) found average views fell 31% but small accounts still outgrow bigger ones. It advises treating every post as an introduction to a stranger, with repeatable formats and clear hooks. — [Hypebot](https://www.hypebot.com/is-tiktoks-golden-era-over-2026-data-for-music-marketers/)
- Hypebot argues that live clips now precede concert attendance in the fan journey, with fans discovering artists through live clips first. — [Hypebot](https://www.hypebot.com/live-clips-are-powering-artist-discovery-with-the-next-generation-of-fans.md)

### Inferences
- Explainers get views but low shares (drop.by.egor.g 0.25%). Artist-specific clips and money posts get shares, because they are sent to the friend you go to shows with. For app word-of-mouth, pair venue-lore reach with an artist-specific or "who are you bringing" tag CTA.
- Long form (435s, zeep.clips) can still get a 1.8% share rate when the narrative is an underdog arc.

### Gaps
- Saves were not returned by any endpoint used, so save rates are unknown.
- No reliable music-niche share or comment benchmark was found. Only platform-wide averages exist.

## 5. Electronic/house/techno vs hip-hop vs indie: which niches have the best view-to-follower ratios?

### Takeaway
In this sample, electronic/techno/rave content from small accounts posts the most extreme views-to-follower multiples (300x-3,800x). Hip-hop/R&B "underrated" picks and indie stories show 77x-344x. The sample is small and query-biased toward electronic, so treat this as directional.

### Cited Findings (views ÷ followers at pull time)
- Electronic / techno / rave: drop.by.egor.g 3,773x (604K/160); unhinged4him 2,707x (8.8M/3,253); omelomanie 851x (130K/153); bassdropbrandon 736x (69K/94); medheal22 623x (2.26M/3,618); teestorytelling 451x (278K/617); rosaliachangedmylife 426x; mos.worldwide 328x (596K/1,819); pablo_por_ahii 281x; nathandaworld 202x (663K/3,280, "when a new dj rises, the old ones fade away"); biolimit 62x; macnadiacheese 38x; dbo.4l 14x; makadiofficial 13x; zeep.clips 3.6x. — URLs in sections 1-3; [nathandaworld](https://www.tiktok.com/@nathandaworld/video/7694242239572184333)
- Hip-hop / R&B: castlezarchiv3 (Lil Peep writer take) 77x (71K/921). Most top "underrated" R&B posts came from accounts whose follower counts were not retrieved (usergirl6785 988K v, charley_hill1 2.99M v). — [castlezarchiv3](https://www.tiktok.com/@castlezarchiv3/video/7689433323772366093); [usergirl6785](https://www.tiktok.com/@usergirl6785/video/7705796029760720160)
- Indie: patrick_breen (Her's band biography) 344x (398,237/1,156), 40s, 2026-11-09. [caption] "Find out the backstory behind this iconic Paste Magazine vault performance…" — [TikTok](https://www.tiktok.com/@patrick_breen/video/7706266512096611615)
- Pop / country concerts (ticket content): addeilish 203x; rated_t_for_tiktok 161x; concerts.enthusiast 35x.
- Big-account control: brookegoodmannn (276K fol) 0.25x; colette.couillard (658K) 0.19x; bbethalexandra (1.0M) 0.33x. Large accounts do not get these multiples.

### Inferences
- Electronic and venue-centric content suits Synth's DC base (Echostage, Club GLOW). It also has the best small-account multiples here, partly because venue names like Berghain act as global search anchors.
- Indie artist-lore (patrick_breen) and hip-hop "underrated writer" takes are viable secondary lanes, but the evidence is thin.

### Gaps
- No systematic per-genre sample. Queries were weighted to electronic and venues, and many hip-hop/indie creators lacked follower data. A fair comparison needs equal-sized samples per genre with follower counts.
- Instagram follower counts were unavailable, so IG ratios could not be computed.
