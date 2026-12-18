# Editing techniques for viral talking-head + B-roll music/culture reels (2025-2026)

Method note: web research (about 12 searches and fetches) plus free Monid pulls (`sft /free/tiktok/search`, sorted by most-liked, and `/free/tiktok/transcript`), run 2026-12-17. Paid spend: $0. Raw files are in `C:/Users/tejvi/AppData/Local/Temp/claude/s/346261804626/scratchpad/monid/ed/`, with search lists in `summary.out` and transcripts in `tr_*.txt`. Words per minute (wpm) below = transcript word count / (last segment end - first segment start). Transcript "segments" are caption chunks, not visual cuts. Visual cut counts could NOT be measured: that needs the video files, and this run did not download them.

## 1. Reference creators and video breakdowns

### Takeaway
The top niche results (Dec 2026) are not long-form music-history channels. They are short (25-145 s) videos with one strong claim, a series tag, or a news hook. Measured talk speed in the talking-head ones is **174-219 wpm**, slower than the team's 225-245 wpm target. The fastest well-performing explainers cluster at about 190-220.

### Cited findings (Monid pulls; views/likes/shares as returned on 2026-12-17)
| Video | Length | Views / shares | Speech wpm | First words (hook) | Ending |
|---|---|---|---|---|---|
| [@makadiofficial, techno origins / Juan Atkins tribute](https://www.tiktok.com/@makadiofficial/video/7704005826905787662) | 144 s | 470,662 / 12,107 | 208 (498 words, 55 caption segments, about 2.6 s each) | News peg in the first sentence: "Juan Atkins, the black man who created techno music, died on Friday..." (the video's claim, not verified here). The caption also opens with a myth-bust: "ask most people where techno comes from and they'll tell you berlin" | Tribute line: "the genre has your name on it forever and always" |
| [@extrawindframe, "the crowd in We Will Rock You is fake"](https://www.tiktok.com/@extrawindframe/video/7707400578875395380) | 69 s | 3,260,667 / 5,787 | 192 (28 segments, about 2.3 s each) | Counterintuitive claim at 0 ms: "The crowd you hear in We Will Rock You isn't a crowd. It's four guys stamping on old boards." | **Callback payoff**: "Four guys faked a stadium. Eight years later, a real one learned it." Same account: [Livin' on a Prayer "whoa" is a guitar](https://www.tiktok.com/@extrawindframe/video/7709978585049615668), 2.88M views, the same "X isn't what you think" format |
| [@dylangarcai, "Explaining Drake bars to my girlfriend pt. 23"](https://www.tiktok.com/@dylangarcai/video/7630198373059923230) | 33 s | 5,446,110 / 19,650 | 202 | Starts mid-action at 340 ms: quotes the bar ("I go from 6 to 23 like I'm LeBron"), then "Do you get that?" Two-person reaction format | Reaction punchline: "Wait, that is insane." **Numbered series (pt. 23)** plus a CTA to pick the next bar |
| [@gangstorytimesv2, "real meaning behind this J. Cole song"](https://www.tiktok.com/@gangstorytimesv2/video/7654675975841516814) | 99 s | 6,174,439 / 40,085 | 219 | **First speech at 26.4 s**: the opening is a clip, then "The video you just watched perfectly shows the hidden message..." Footage comes first, explanation second | "We listened to it millions of times, and we never heard a thing" |
| [@doom.lore, Tartini "Devil's Sonata"](https://www.tiktok.com/@doom.lore/video/7704688969954495766) | 107 s | 4,267,951 / 21,883 | 160 (narration) | "What if" question at 0 ms: "What if the most beautiful piece of music ever written was inspired by the devil himself?" | **Open question to comments**: "would you accept?" |
| [@synth_history, Delia Derbyshire](https://www.tiktok.com/@synth_history/video/7233181564669087018) | 52 s | 1,306,617 / 9,340 | 174 (archive audio) | Archive clip of the subject speaking from 0 ms | Archive line, no outro |
| [@musicmediaco, UK rapper diss clip](https://www.tiktok.com/@musicmediaco/video/7694745320835517727) | 25 s | 4,766,586 / 27,352 | 100 (clip of the artist, no host) | The artist's own line: "This dude just dissed the whole rap industry" | Punchline from the clip |
| [@edmmusicig, Avicii 2011](https://www.tiktok.com/@edmmusicig/video/7701763222205893919) | 32 s | 8,606,193 / 30,281 | no speech (transcript 404) | Text-led: "This is what falling in love with EDM sounded like. On July 23, 2011, a 21-year-old Avicii..." | Music-driven, no voice |

- Other high-share formats in the same pulls: a quiz/list ["If you know all 25, you're certified" (house music)](https://www.tiktok.com/@switch.wav/video/7612288448958827798), 2.2M views / 35,723 shares, 54 s; ["Show this to a NEW RAVER! Can you ID all the EDM subgenres?"](https://www.tiktok.com/@.wonderli/video/7163749685663157550), 9.48M views, 87 s; series ["Only the feds ep 3"](https://www.tiktok.com/@blackcoffinstudios/video/7683198549974158622), 1.65M views / **76,812 shares**; ["Crazy History You Never Learned In School #5"](https://www.tiktok.com/@adorian/video/7711860922892963103), 489 s, 2.62M views.
- A text-only "story behind the song" post ([@minds.jpg, SZA "Normal Girl"](https://www.tiktok.com/@minds.jpg/video/7714212452971318541)) got 3.97M views / 49,561 shares with no speech.

### Inferences
- Four of the hooks above are one of three types: (a) myth-bust or counterintuitive fact ("X isn't a crowd"), (b) a news or anniversary peg (death, date), (c) "what if" or the "real meaning" of a song people know. Each names a song or artist the viewer already knows in the first sentence.
- Endings that pay off the opening line (extrawindframe's callback) or ask the viewer a question (doom.lore, dylangarcai) beat a plain "follow for more". This fits Opus's finding that CTAs work worse over B-roll (section 2).
- **Speed correction:** the 225-245 wpm target is faster than every measured niche hit (160-219). Recommend 190-215 wpm for history/explainer content. Get the "fast" feel from cutting dead air, not from talking faster.
- About 2.3-2.6 s per caption segment fits the team's "visual change every ~2 s" rule.

### Gaps
- Exact cut counts and frame-1 visuals were not measured (no video download or frame analysis). Next step: download 5 of these and count shot changes with `ffmpeg -vf "select='gt(scene,0.3)'"`.
- The named creators the brief suggested (Fantano, Trap Lore Ross, and others) did not surface in search results. No source found breaking down their short-form edits.

## 2. The first 1-2 seconds, cut frequency and B-roll ratio

### Takeaway
Official TikTok guidance: give the proposition in the first 3 s, the hook within 6 s, and text at 5-10 words per second. The only controlled B-roll test found: about 40% B-roll coverage beat both 0% and 70%. The 70% version caused drop-offs at transitions. Keep personal stories and CTAs on camera.

### Cited findings
- TikTok: "Prioritize your hook in the first 6 seconds"; introduce the proposition in the first 3 s; text overlays at "5-10 words per second" — [TikTok Ads help, creative best practices (updated June 2025)](https://ads.tiktok.com/help/article/creative-best-practices)
- Over 63% of the highest-CTR TikTok ads show the key message in the first 3 s (ads data, not organic) — [TikTok Auction Ads Creative Tips](https://ads.tiktok.com/business/library/Auction_Ads_Creative_Tips.pdf)
- TikTok content "is best when sound is on" (2023) — [TikTok Creative Codes](https://ads.tiktok.com/business/library/TikTok_CreativeCodes_May2023.pdf)
- Opus test, one 8-minute video in three versions (long-form): 0% B-roll = 66.25% completion; about 40% = 83.75%; about 70% = 73.75%. Retention rose 3-7% at B-roll moments **only when the B-roll directly illustrated the narration**. Generic B-roll gave no gain or caused dips. Personal anecdotes kept 12% more viewers on camera than cut to B-roll. **CTAs over B-roll converted 40% worse** than direct-to-camera. Heavy cutting caused drop-off spikes at transitions. Caveats: one video per condition, published at different times, vendor blog — [OpusClip, Nov 2025](https://www.opus.pro/blog/does-b-roll-increase-watch-time)
- Vendor heuristics for shorts (untested): a visual change every 2-5 s for 20-60 s educational shorts — [CapCut](https://www.capcut.com/create/b-roll-pacing-educational-videos); every 1-3 s, where a zoom or text pop counts as a change — [faceless.so](https://faceless.so/blog/retention-first-editing-boost-short-form-watch-time)
- Paddy Galloway's (2023) Shorts data: videos keeping 60% or more of viewers past the opening get far more views. Secondary summary only — [vidIQ via pulse.bot](https://www.pulse.bot/creator-economy/video/this-is-why-your-shorts-fail-d9584254-4b96-4ba2-8769-314731b083ae/); dated 2023, and YouTube changed view counting on 2025-03-31 — [Shortimize](https://www.shortimize.com/blog/youtube-shorts-retention-rate)

### Inferences
- Frame-1 recipe from the data: start on an illustrating visual (footage, archive clip, or the artist's own line) with the hook as on-screen text, and speech starting at 0-0.4 s. Or, gangstorytimes-style, play a 3-26 s clip first and then "the video you just watched...".
- Target about 35-50% B-roll by runtime. Every cutaway must show the exact noun being said: the venue, the record, the date on a flyer. Return to the face for the opinion, the personal story, and the final line or question.

### Gaps
- No independent (non-vendor) study of seconds-per-cut for 30-90 s shorts was found. The Wistia "4-8 s scene change" claim seen in search snippets could not be verified.

## 3. Keeping a static talking head interesting

### Takeaway
No source gave numbers. Patterns from the pulls: archive or artist footage as the visual lead, two-person reaction (dylangarcai), text-led footage with no host (edmmusicig, minds.jpg), and the TikTok green-screen effect. Several top "music history" results are tagged #greenscreen ([@ilypurxpii](https://www.tiktok.com/@ilypurxpii/video/7579801776791031071), 6.6M views; [@talk2pops_](https://www.tiktok.com/@talk2pops_/video/7323697880462642475), 1.55M).

### Cited findings
- TikTok green screen turns any image or video into a background. Creators record multiple takes in the editor with a different green-screen photo in each take — [Kapwing](https://www.kapwing.com/resources/how-to-make-tiktok-green-screen-videos/)
- Opus: emotional stories and CTAs work better on camera, so face time should be planned around those beats — [OpusClip](https://www.opus.pro/blog/does-b-roll-increase-watch-time)

### Inferences
- What the team is still missing, from the patterns: (1) a **second person** to react, since the explainer/listener format adds a reaction to cut to; (2) **change location per segment**: outside the venue for the opening, inside or at the door for the story, walking for the transition; (3) **green screen over the actual artifact** (setlist, old flyer, Google Maps street view, Discogs page), so face and evidence share one frame; (4) **footage-first openings**.

### Gaps
- No sourced numbers on location changes, walking shots, or split-screen retention.

## 4. Budget filming setup

### Takeaway
Clip the lav 6-8 in (15-20 cm) below the mouth on the chest, not held in front of the chin. Lighting and framing numbers were not found in sources this run.

### Cited findings
- Lav about 6-8 in below the mouth, attached securely to avoid rustle — [Dummies, marketing video lav guide](https://www.dummies.com/article/business-careers-money/business/marketing/how-to-use-a-lavalier-microphone-when-shooting-a-marketing-video-175971)
- Chest placement picks up chest resonance; other placements may need EQ — [Adorama](https://www.adorama.com/alc/lavalier-microphone-video)
- Put the mic on the side the talent turns toward; hide it under the collar with the cable taped behind; don't point the capsule away from the mouth — [Videomaker](https://www.videomaker.com/article/c4/1193-sound-reasoning-lavalier-lessons/); [RODE mounting guide](https://rode.com/en/about/news-info/lavalier-mounting-best-practices)

### Inferences
- Fix for "mic in front of chin": a clip-on wireless lav (e.g. RODE Wireless / DJI Mic class) on the shirt placket or collar, kept out of frame or hidden. Outdoors at a venue, add a furry windscreen.

### Gaps
- Key light angle, eye line and headroom: no source fetched this run. Standard practice (key light about 45 deg off-axis, eyes at the upper third, lens at eye height) is unverified here.

## 5. Captions, safe zones, audio

### Takeaway
Keep captions inside the central ~880-900 px width and above the bottom ~480 px (TikTok) or ~670 px (Reels/Shorts). Sources disagree on exact boxes, so check against a live overlay.

### Cited findings
- TikTok safe area 900x1492 on a 1080x1920 canvas: top 108 px, bottom 320 px and right 120 px covered — [Adaptlypost](https://adaptlypost.com/blog/social-media-safe-zones-2026-complete-guide). A stricter box of 880x1220 (220 px top / 480 px bottom) — [Revid](https://www.revid.ai/tiktok-safe-zone)
- Reels 996x1400 and Shorts 984x1500 safe areas — [Adaptlypost](https://adaptlypost.com/blog/social-media-safe-zones-2026-complete-guide). Reels/Shorts cover about 670 px at the bottom vs about 480 on TikTok; Shorts has the widest right rail (192 px) — [Revid](https://www.revid.ai/tiktok-safe-zone)
- No permanent pixel box exists; overlays change when paused or when comments open — [Reap](https://reap.video/blog/short-form-video-safe-zones)
- TikTok: text at 5-10 words/s — [TikTok Ads help](https://ads.tiktok.com/help/article/creative-best-practices). At 200 wpm (3.3 words/s), the team's 3-word chunks show for about 0.9 s each, inside that range.

### Gaps
- No 2025-26 source with measured font size or words-per-line for top music creators. SFX and music-bed dB levels: no source found this run (the team's -14 LUFS stays an internal standard).

## 6. Platform differences and originality (slop) signals

### Takeaway
Instagram now cuts recommendation reach for accounts that are mostly reposts, account-wide. A watermark, subtitles or a credit line do NOT make footage "original". Added context or a point of view does. Reels can be 3 min.

### Cited findings
- Apr 30 2026: accounts whose posts are mostly unoriginal lose recommendations (followers unaffected). A border, watermark, subtitles or caption credit do not count as original. Text that adds context, graphics with new information, and remixes do count. Regaining eligibility needs mostly original posts over a rolling 30 days — [Instagram Creators blog](https://creators.instagram.com/blog/rewarding-original-creators-on-instagram); enforcement is account-wide — [TechCrunch](https://techcrunch.com/2026/04/30/instagram-restricts-reach-of-content-aggregators-in-new-crackdown/)
- Instagram may replace recent copies with the original in recommendations, matched on audio and visual signals — [Instagram Creators blog](https://creators.instagram.com/blog/rewarding-original-creators-on-instagram)
- Mosseri (Jan 2025) named watch time, likes and sends as the top Reels signals. He later said Instagram weighs watch time "way less" than competitors, and sends matter most for non-follower reach — [Buzzincontent](https://www.buzzincontent.com/news/instagram-weighs-watch-time-less-than-rivals-shares-key-to-reaching-non-followers-mosseri-12759750) (secondary)
- Reels max length raised from 90 s to 3 min, Jan 2025 — [Social Media Today](https://www.socialmediatoday.com/news/instagram-officially-expands-reels-length-3-minutes/737766/)

### Inferences
- For Synth this means every clip of someone else's concert footage needs the host's own commentary or evidence layered on it (green-screen, text that adds facts). Account-wide scoring means a few lazy repost videos can hurt the whole account.
- Shares drive reach (Mosseri), so the quiz/list ("if you know all 25") and "send this to a new raver" formats, which had the highest share counts in the pulls, deserve testing.

### Gaps
- X video and YouTube Shorts specifics (caption norms, ranking) were not researched this run. AI-caption and emoji "slop" penalties: no platform statement found beyond the originality rules.

## 7. Rights-safe footage

### Takeaway
Own phone footage is yours, but the song in it is not. TikTok's automated audio scan mutes before any fair-use review, and fair use is only weighed at human appeal. Safest: own footage with the audio ducked under the voice or replaced by in-app licensed sounds; screenshots and archive behind green screen with commentary.

### Cited findings
- Whoever films a concert owns the footage, not the compositions — [Legal500](https://www.legal500.com/intelligence/united-states/intellectual-property/fair-use-and-fanatic-fans)
- TikTok's auto-scan doesn't weigh fair use before muting; its IP policy was updated 2025-04-26; licenses are platform-specific — [Soundstripe](https://www.soundstripe.com/blogs/tiktok-copyright)
- Even a few seconds can get a claim; only courts decide fair use — [YouTube Help](https://support.google.com/youtube/answer/2797466)

### Gaps
- No source on TikTok Stitch/Duet licensing scope for music clips was fetched. Credit-the-filmer etiquette is unverified as legal protection: credit alone does not count as originality on Instagram (section 6).
