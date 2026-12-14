/**
 * Curated editorial library.
 *
 * Everything here is a plain, checkable fact (a release date, a recording
 * venue, who played on what). Nothing is generated or embellished at send time.
 * Entries carry a source search URL so an editor can verify a claim in one
 * click. To grow the pool, add entries here: the planner picks them up
 * automatically. Do NOT add a fact you cannot source.
 */

export const wikipedia = (query: string) => `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(query)}`;
export const spotifySearch = (artist: string, track: string) =>
  `https://open.spotify.com/search/${encodeURIComponent(`${artist} ${track}`)}`;

/* ---------------------------------------------------------------- genres */

const GENRE_SYNONYMS: Record<string, string> = {
  jamband: "jam", "jam band": "jam", "jam-band": "jam", improv: "jam", "improvisational": "jam",
  "hip hop": "hip-hop", hiphop: "hip-hop", rap: "hip-hop",
  rnb: "r&b", "r and b": "r&b", "rhythm and blues": "r&b",
  edm: "electronic", techno: "electronic", house: "electronic", electronica: "electronic",
  "indie rock": "indie", "indie pop": "indie", "indie folk": "indie", "alt rock": "alternative", "alt-rock": "alternative",
  "alternative rock": "alternative", "classic rock": "rock", "hard rock": "rock", "progressive rock": "rock",
  "alt-country": "americana", "alt country": "americana", "roots": "americana", "country rock": "americana",
  "singer songwriter": "singer-songwriter", "singer/songwriter": "singer-songwriter",
  "post punk": "post-punk", "new-wave": "new wave", gospel: "soul", "neo soul": "soul", "neo-soul": "soul",
  "psych": "psychedelic", "psychedelic rock": "psychedelic", "afrobeat": "world", latin: "world", reggae: "world",
};

export const canonicalGenre = (value: string) => {
  const key = String(value ?? "").toLowerCase().trim().replace(/[_]+/g, " ");
  return GENRE_SYNONYMS[key] ?? key;
};

/** Which genres a listener of the key genre plausibly enjoys next. Drives adjacent / stretch picks. */
export const GENRE_ADJACENCY: Record<string, string[]> = {
  jam: ["funk", "bluegrass", "psychedelic", "jazz", "americana", "rock", "electronic"],
  rock: ["alternative", "indie", "blues", "psychedelic", "punk", "americana"],
  indie: ["alternative", "folk", "singer-songwriter", "post-punk", "pop", "electronic"],
  alternative: ["indie", "rock", "post-punk", "punk"],
  funk: ["soul", "jazz", "jam", "r&b", "hip-hop"],
  soul: ["r&b", "funk", "jazz", "blues"],
  "r&b": ["soul", "hip-hop", "pop", "funk"],
  "hip-hop": ["r&b", "jazz", "funk", "electronic"],
  jazz: ["funk", "soul", "experimental", "hip-hop", "ambient", "jam"],
  blues: ["rock", "soul", "americana", "jam"],
  folk: ["americana", "singer-songwriter", "indie", "bluegrass", "country"],
  americana: ["folk", "country", "bluegrass", "rock", "singer-songwriter"],
  country: ["americana", "bluegrass", "folk", "singer-songwriter"],
  bluegrass: ["americana", "folk", "jam", "country"],
  electronic: ["dance", "ambient", "indie", "experimental", "funk"],
  dance: ["electronic", "pop", "funk", "r&b"],
  ambient: ["electronic", "experimental", "jazz"],
  experimental: ["ambient", "jazz", "electronic", "psychedelic"],
  psychedelic: ["rock", "jam", "experimental", "indie"],
  pop: ["indie", "r&b", "dance", "alternative"],
  punk: ["rock", "alternative", "post-punk"],
  "post-punk": ["punk", "alternative", "new wave", "indie"],
  "new wave": ["post-punk", "pop", "rock", "funk"],
  "singer-songwriter": ["folk", "indie", "americana", "pop"],
  world: ["funk", "jazz", "soul", "experimental"],
};

export const adjacentGenres = (genres: string[]) => {
  const known = new Set(genres.map(canonicalGenre));
  const out = new Set<string>();
  for (const genre of known) for (const next of GENRE_ADJACENCY[genre] ?? []) if (!known.has(next)) out.add(next);
  return [...out];
};

/* ------------------------------------------------------------ recordings */

export interface LibraryRecording {
  artist: string;
  track: string;
  album: string;
  year: number;
  genres: string[];
  kind: "deep_cut" | "discovery";
  note: string;
}

const r = (
  artist: string, track: string, album: string, year: number, genres: string[], kind: "deep_cut" | "discovery", note: string,
): LibraryRecording => ({ artist, track, album, year, genres, kind, note });

export const LIBRARY_RECORDINGS: LibraryRecording[] = [
  r("Phish", "Reba", "Junta", 1989, ["jam", "rock"], "deep_cut", "A long, composed build that gives way to an open improvisation. It shows what the band could do with a clean melody and no rush."),
  r("Allman Brothers Band", "Mountain Jam", "Eat a Peach", 1972, ["jam", "blues", "rock"], "deep_cut", "A jam that fills most of two album sides and still sets the standard for patient, conversational guitar playing."),
  r("Grateful Dead", "Ripple", "American Beauty", 1970, ["folk", "americana", "rock"], "discovery", "An acoustic song with almost nothing in it but a melody that sticks. Quiet enough to play on a loop."),
  r("Tedeschi Trucks Band", "Midnight in Harlem", "Revelator", 2011, ["blues", "soul", "rock", "jam"], "discovery", "Slide guitar and a big, aching vocal over a slow roll. A good one for a long drive home."),
  r("Billy Strings", "Dust in a Baggie", "Home", 2019, ["bluegrass", "americana", "jam"], "discovery", "Flatpicking at full speed, played like a dare. The tempo never drops."),
  r("My Morning Jacket", "One Big Holiday", "It Still Moves", 2003, ["rock", "psychedelic", "jam"], "discovery", "Reverb-heavy guitars and a chorus that rewards a big room."),
  r("Jason Isbell", "Cover Me Up", "Southeastern", 2013, ["americana", "country", "singer-songwriter"], "discovery", "A plain-spoken song about getting sober and staying put, built on a simple guitar line."),
  r("Miles Davis", "So What", "Kind of Blue", 1959, ["jazz"], "discovery", "Two modes, a walking bass and a lot of space. A good first stop if you want jazz that feels patient."),
  r("Herbie Hancock", "Chameleon", "Head Hunters", 1973, ["jazz", "funk"], "discovery", "A bass-line-first jazz-funk groove that runs over fifteen minutes and never gets stale."),
  r("John Coltrane", "Naima", "Giant Steps", 1960, ["jazz"], "deep_cut", "A slow ballad on an album known for speed. It is the one to play when you want a room to go quiet."),
  r("Sharon Jones & the Dap-Kings", "100 Days, 100 Nights", "100 Days, 100 Nights", 2007, ["soul", "funk", "r&b"], "discovery", "A band that sounds like a vintage soul record, with a lead vocal that cuts through it."),
  r("Curtis Mayfield", "Move On Up", "Curtis", 1970, ["soul", "funk"], "discovery", "Horns and congas that keep climbing for nearly nine minutes."),
  r("Stevie Wonder", "As", "Songs in the Key of Life", 1976, ["soul", "r&b", "funk"], "deep_cut", "An album cut that builds slowly into a full-band groove with a lead vocal that carries the whole thing."),
  r("Anderson .Paak", "Come Down", "Malibu", 2016, ["hip-hop", "r&b", "funk"], "discovery", "Drum-forward, loose and a little scruffy. It sounds like a band in a small room."),
  r("Kamasi Washington", "Fists of Fury", "The Epic", 2015, ["jazz", "funk", "soul"], "discovery", "A big band with a choir behind it, built to fill an auditorium."),
  r("Snarky Puppy", "Lingus", "We Like It Here", 2014, ["jazz", "funk", "jam"], "discovery", "A groove built on stacked rhythms, with a keyboard solo that goes somewhere unexpected."),
  r("Tower of Power", "What Is Hip?", "Tower of Power", 1973, ["funk", "soul"], "discovery", "A horn section that plays like one instrument, over a rhythm section that does not blink."),
  r("Bonobo", "Kerala", "Migration", 2017, ["electronic", "ambient", "dance"], "discovery", "Layered, patient electronic production that builds like a live set."),
  r("Caribou", "Can't Do Without You", "Our Love", 2014, ["electronic", "dance", "indie"], "discovery", "A single vocal phrase repeating over a beat that keeps opening up."),
  r("Jungle", "Busy Earnin'", "Jungle", 2014, ["funk", "soul", "dance", "electronic"], "discovery", "A falsetto-led, disco-inflected groove that works as well on a dance floor as in headphones."),
  r("LCD Soundsystem", "All My Friends", "Sound of Silver", 2007, ["electronic", "indie", "dance", "post-punk"], "discovery", "A piano line that repeats for seven minutes while the song gets bigger around it."),
  r("Daft Punk", "Digital Love", "Discovery", 2001, ["electronic", "dance", "pop"], "discovery", "A sample-built love song with a guitar solo that feels earned."),
  r("Big Thief", "Not", "Two Hands", 2019, ["indie", "folk", "alternative"], "deep_cut", "A slow-boiling track that tears open in its final minutes."),
  r("Phoebe Bridgers", "Garden Song", "Punisher", 2020, ["indie", "folk", "singer-songwriter"], "discovery", "A hushed, dreamlike song carried by a close-mic'd vocal."),
  r("Fleet Foxes", "White Winter Hymnal", "Fleet Foxes", 2008, ["folk", "indie"], "discovery", "Harmonies stacked on a minimal pulse. Short and hard to shake."),
  r("Bon Iver", "Holocene", "Bon Iver, Bon Iver", 2011, ["indie", "folk"], "discovery", "Hushed vocals and slowly shifting guitar, built for a quiet room."),
  r("Tame Impala", "The Less I Know the Better", "Currents", 2015, ["psychedelic", "indie", "dance"], "discovery", "A bass line you will hum, under a lot of studio shimmer."),
  r("Japanese Breakfast", "Be Sweet", "Jubilee", 2021, ["indie", "pop", "alternative"], "discovery", "Bright synths and a bass line with real bounce. A pop song with a slight edge."),
  r("Mitski", "Your Best American Girl", "Puberty 2", 2016, ["indie", "alternative", "pop"], "discovery", "A quiet start that turns into a wall of guitar by the last chorus."),
  r("The War on Drugs", "Under the Pressure", "Lost in the Dream", 2014, ["rock", "indie", "americana"], "discovery", "Eight-plus minutes of steady drums, shimmering guitars and a long, slow build."),
  r("Waxahatchee", "Fire", "Saint Cloud", 2020, ["americana", "indie", "singer-songwriter"], "discovery", "A bare-bones country-leaning song with a voice that carries it."),
  r("Kendrick Lamar", "Alright", "To Pimp a Butterfly", 2015, ["hip-hop", "jazz", "r&b"], "discovery", "Jazz-flecked production under a verse that turned into a chant."),
  r("A Tribe Called Quest", "Check the Rhime", "The Low End Theory", 1991, ["hip-hop", "jazz"], "discovery", "Two voices trading lines over a relaxed, jazz-leaning beat. Loose and precise."),
  r("Little Simz", "Introvert", "Sometimes I Might Be Introvert", 2021, ["hip-hop", "r&b"], "discovery", "Orchestral drama, then a tight verse. Built like a film score."),
  r("Erykah Badu", "On & On", "Baduizm", 1997, ["r&b", "soul", "hip-hop"], "discovery", "Neo-soul at its most laid-back, a voice that sits right behind the beat."),
  r("Janelle Monáe", "Tightrope", "The ArchAndroid", 2010, ["r&b", "funk", "pop"], "discovery", "Horn-driven funk and a lead vocal with a lot of stage presence."),
  r("SZA", "Love Galore", "Ctrl", 2017, ["r&b", "hip-hop", "pop"], "discovery", "A loose, conversational R&B groove with a guest verse that adds weight."),
  r("Tyler Childers", "Feathered Indians", "Country Squire", 2019, ["country", "americana", "folk"], "discovery", "A love song with an old-school country sway and a plain, direct voice."),
  r("Sturgill Simpson", "Turtles All the Way Down", "Metamodern Sounds in Country Music", 2014, ["country", "psychedelic", "americana"], "discovery", "Outlaw country with a psychedelic streak, and a lyric that goes somewhere unexpected."),
  r("Margo Price", "Hurtin' (On the Bottle)", "Midwest Farmer's Daughter", 2016, ["country", "americana"], "discovery", "Traditional honky-tonk written with a modern eye, and a voice that suits it."),
  r("Brandi Carlile", "The Joke", "By the Way, I Forgive You", 2018, ["americana", "folk", "rock"], "discovery", "A slow build that ends in a big vocal. Made for a room that wants to sing along."),
  r("IDLES", "Colossus", "Joy as an Act of Resistance", 2018, ["punk", "post-punk", "rock"], "discovery", "A slow-burn bass line that detonates halfway through."),
  r("Turnstile", "Holiday", "Glow On", 2021, ["punk", "rock", "alternative"], "discovery", "Hardcore energy with bright guitars and a chorus you can shout back."),
  r("Fontaines D.C.", "Boys in the Better Land", "Dogrel", 2019, ["post-punk", "punk", "rock", "alternative"], "discovery", "Fast, spiky and full of Dublin. Four minutes that move."),
  r("The Black Keys", "Little Black Submarines", "El Camino", 2011, ["rock", "blues", "alternative"], "discovery", "An acoustic opening that turns into a stomping rock finish."),
  r("Fela Kuti", "Water No Get Enemy", "Expensive Shit", 1975, ["world", "funk", "jazz"], "discovery", "Afrobeat built on relentless rhythm, long enough to disappear into."),
  r("Buena Vista Social Club", "Chan Chan", "Buena Vista Social Club", 1997, ["world", "jazz", "folk"], "discovery", "A slow Cuban son with a guitar line that loops gracefully."),
  r("Khruangbin", "Time (You and I)", "Mordechai", 2020, ["funk", "soul", "psychedelic", "indie"], "discovery", "Start with the bass line, then let the guitar carry you somewhere else."),
  r("Alabama Shakes", "Don't Wanna Fight", "Sound & Color", 2015, ["rock", "blues", "soul", "alternative"], "discovery", "A taut guitar groove and a voice with enough range to match it."),
  r("Arlo Parks", "Hope", "Collapsed in Sunbeams", 2021, ["indie", "pop", "r&b", "alternative"], "discovery", "A gentle vocal and an unhurried beat, with a chorus that makes room for a hard day."),
  r("Talking Heads", "This Must Be the Place (Naive Melody)", "Speaking in Tongues", 1983, ["new wave", "rock", "pop", "post-punk"], "discovery", "A small repeating melody that becomes a song about finding home."),
  r("Floating Points", "LesAlpx", "Crush", 2019, ["electronic", "experimental", "ambient", "dance"], "discovery", "A patient electronic build with drums that stay human."),
  r("Circles Around the Sun", "Money's No Thing", "", 0, ["jam", "rock", "psychedelic", "funk"], "discovery", "Guitar lines that wander without losing the pocket. Built for long sets and longer walks."),
  r("Lettuce", "Trapezoid", "", 0, ["funk", "jam", "soul", "jazz"], "discovery", "Tight horns over a deep funk pocket. Turn it up before doors."),
  r("Medeski Martin & Wood", "Chubb Sub", "", 0, ["jazz", "jam", "funk", "experimental"], "discovery", "Organ, bass and drums locked in a hypnotic loop."),
  r("Wilco", "Heavy Metal Drummer", "Yankee Hotel Foxtrot", 2002, ["rock", "indie", "alternative", "americana"], "discovery", "A bright guitar line that still sounds a little haunted."),
];

/* ----------------------------------------------------------- performances */

export interface LibraryPerformance {
  id: string;
  artists: string[];
  /** ISO date. `precision` says whether the day is certain. */
  date: string;
  precision: "day" | "month";
  place: string;
  fact: string;
  genres: string[];
  search: string;
}

const perf = (
  id: string, artists: string[], date: string, precision: "day" | "month", place: string, fact: string, genres: string[], search: string,
): LibraryPerformance => ({ id, artists, date, precision, place, fact, genres, search });

export const LIBRARY_PERFORMANCES: LibraryPerformance[] = [
  perf("grateful-dead-cornell-77", ["Grateful Dead"], "1977-05-08", "day", "Barton Hall, Cornell University, Ithaca, New York",
    "The Grateful Dead played Barton Hall at Cornell University on May 8, 1977. Tapers circulated the show for decades, and it received an official release as a box set in 2017.", ["jam", "rock", "psychedelic"], "Grateful Dead Cornell 5/8/77"),
  perf("allman-brothers-fillmore-71", ["Allman Brothers Band"], "1971-03-12", "day", "Fillmore East, New York City",
    "The Allman Brothers Band recorded At Fillmore East over two nights in March 1971, and the double album came out that July.", ["blues", "rock", "jam"], "At Fillmore East Allman Brothers Band"),
  perf("johnny-cash-folsom", ["Johnny Cash"], "1968-01-13", "day", "Folsom State Prison, California",
    "Johnny Cash played two shows for the inmates of Folsom State Prison on January 13, 1968, and the recording became At Folsom Prison.", ["country", "folk", "rock"], "At Folsom Prison Johnny Cash"),
  perf("nirvana-unplugged", ["Nirvana"], "1993-11-18", "day", "Sony Music Studios, New York City",
    "Nirvana taped MTV Unplugged in New York on November 18, 1993, on a stage dressed with candles and lilies, mostly in quiet arrangements.", ["rock", "alternative", "punk"], "Nirvana MTV Unplugged in New York"),
  perf("hendrix-woodstock", ["Jimi Hendrix"], "1969-08-18", "day", "Woodstock festival, Bethel, New York",
    "Jimi Hendrix closed Woodstock on the morning of August 18, 1969, and his instrumental take on \"The Star-Spangled Banner\" became one of the festival's defining moments.", ["rock", "blues", "psychedelic"], "Jimi Hendrix Woodstock 1969"),
  perf("dylan-newport-65", ["Bob Dylan"], "1965-07-25", "day", "Newport Folk Festival, Rhode Island",
    "Bob Dylan played an electric set with a band at the Newport Folk Festival on July 25, 1965. People are still arguing about the crowd's reaction.", ["folk", "rock"], "Bob Dylan Newport Folk Festival 1965"),
  perf("aretha-amazing-grace", ["Aretha Franklin"], "1972-01-13", "day", "New Temple Missionary Baptist Church, Los Angeles",
    "Aretha Franklin recorded the live gospel album Amazing Grace at New Temple Missionary Baptist Church in Los Angeles over two nights in January 1972.", ["soul", "r&b"], "Amazing Grace Aretha Franklin album"),
  perf("talking-heads-pantages", ["Talking Heads"], "1983-12-01", "month", "Pantages Theatre, Hollywood",
    "Talking Heads filmed the concerts for Stop Making Sense over several nights at the Pantages Theatre in Hollywood in December 1983, and Jonathan Demme's film followed in 1984.", ["new wave", "rock", "funk", "post-punk"], "Stop Making Sense Talking Heads"),
  perf("phish-big-cypress", ["Phish"], "1999-12-31", "day", "Big Cypress, Florida",
    "Phish played through the turn of the millennium at Big Cypress in Florida on December 31, 1999, with a final set that ran into the early morning of January 1, 2000.", ["jam", "rock"], "Phish Big Cypress 1999"),
  perf("the-band-last-waltz", ["The Band"], "1976-11-25", "day", "Winterland Ballroom, San Francisco",
    "The Band played its farewell concert, The Last Waltz, at Winterland Ballroom in San Francisco on Thanksgiving Day, November 25, 1976.", ["rock", "americana", "folk"], "The Last Waltz The Band 1976"),
  perf("led-zeppelin-o2", ["Led Zeppelin"], "2007-12-10", "day", "The O2, London",
    "Led Zeppelin reunited for a one-off tribute concert at London's O2 Arena on December 10, 2007.", ["rock", "blues"], "Led Zeppelin Celebration Day 2007"),
  perf("pink-floyd-pompeii", ["Pink Floyd"], "1971-10-01", "month", "Roman amphitheatre, Pompeii",
    "Pink Floyd filmed Live at Pompeii in October 1971 in the Roman amphitheatre at Pompeii, playing without an audience.", ["rock", "psychedelic", "experimental"], "Pink Floyd Live at Pompeii"),
  perf("sam-cooke-harlem-square", ["Sam Cooke"], "1963-01-12", "day", "Harlem Square Club, Miami",
    "Sam Cooke was recorded at the Harlem Square Club in Miami on January 12, 1963. His label shelved the album, and it did not come out until 1985.", ["soul", "r&b"], "Live at the Harlem Square Club 1963 Sam Cooke"),
  perf("daft-punk-coachella-07", ["Daft Punk"], "2007-04-29", "day", "Coachella, Indio, California",
    "Daft Punk played Coachella on April 29, 2007, inside a glowing pyramid stage. The set is still discussed as a landmark for electronic music at American festivals.", ["electronic", "dance"], "Daft Punk Coachella 2007"),
  perf("keith-jarrett-koln", ["Keith Jarrett"], "1975-01-24", "day", "Cologne Opera House, Germany",
    "Keith Jarrett played a fully improvised solo piano concert at the Cologne Opera House on January 24, 1975, and the recording became The Köln Concert.", ["jazz", "experimental", "ambient"], "The Köln Concert Keith Jarrett"),
  perf("radiohead-glastonbury-97", ["Radiohead"], "1997-06-28", "day", "Glastonbury Festival, England",
    "Radiohead headlined Glastonbury on June 28, 1997, in a famously muddy year, and the set is often named among the festival's best.", ["rock", "alternative", "indie"], "Radiohead Glastonbury 1997"),
  perf("elvis-aloha-hawaii", ["Elvis Presley"], "1973-01-14", "day", "Honolulu International Center, Hawaii",
    "Elvis Presley's Aloha from Hawaii concert was broadcast by satellite on January 14, 1973.", ["rock", "pop"], "Aloha from Hawaii Elvis Presley 1973"),
];

/* ---------------------------------------------------------- anniversaries */

export interface LibraryAnniversary {
  id: string;
  artists: string[];
  work: string;
  date: string;
  precision: "day" | "month";
  /** What happened on that date, as plain fact. */
  fact: string;
  genres: string[];
  search: string;
}

const ann = (
  id: string, artists: string[], work: string, date: string, precision: "day" | "month", fact: string, genres: string[], search: string,
): LibraryAnniversary => ({ id, artists, work, date, precision, fact, genres, search });

export const LIBRARY_ANNIVERSARIES: LibraryAnniversary[] = [
  ann("coltrane-love-supreme", ["John Coltrane"], "A Love Supreme", "1964-12-09", "day", "John Coltrane's quartet recorded A Love Supreme in a single session on December 9, 1964.", ["jazz"], "A Love Supreme John Coltrane"),
  ann("beatles-rubber-soul", ["The Beatles"], "Rubber Soul", "1965-12-03", "day", "The Beatles released Rubber Soul in the UK on December 3, 1965.", ["rock", "pop"], "Rubber Soul The Beatles"),
  ann("hendrix-band-of-gypsys", ["Jimi Hendrix"], "Band of Gypsys", "1969-12-31", "day", "Jimi Hendrix recorded the Band of Gypsys shows at the Fillmore East on December 31, 1969 and January 1, 1970.", ["rock", "blues", "funk"], "Band of Gypsys Jimi Hendrix"),
  ann("bowie-blackstar", ["David Bowie"], "Blackstar", "2016-01-08", "day", "David Bowie released Blackstar on January 8, 2016, his 69th birthday.", ["rock", "experimental", "jazz"], "Blackstar David Bowie"),
  ann("miles-kind-of-blue", ["Miles Davis"], "Kind of Blue", "1959-08-17", "day", "Miles Davis released Kind of Blue on August 17, 1959.", ["jazz"], "Kind of Blue Miles Davis"),
  ann("wilco-yhf", ["Wilco"], "Yankee Hotel Foxtrot", "2002-04-23", "day", "Wilco's Yankee Hotel Foxtrot came out on April 23, 2002.", ["rock", "indie", "alternative", "americana"], "Yankee Hotel Foxtrot Wilco"),
  ann("khruangbin-mordechai", ["Khruangbin"], "Mordechai", "2020-06-26", "day", "Khruangbin released Mordechai on June 26, 2020.", ["funk", "soul", "psychedelic", "indie"], "Mordechai Khruangbin"),
  ann("alabama-shakes-sound-color", ["Alabama Shakes"], "Sound & Color", "2015-04-21", "day", "Alabama Shakes released Sound & Color on April 21, 2015.", ["rock", "soul", "blues", "alternative"], "Sound & Color Alabama Shakes"),
  ann("dead-american-beauty", ["Grateful Dead"], "American Beauty", "1970-11-01", "month", "The Grateful Dead released American Beauty in November 1970.", ["folk", "americana", "rock", "jam"], "American Beauty Grateful Dead"),
  ann("nirvana-nevermind", ["Nirvana"], "Nevermind", "1991-09-24", "day", "Nirvana released Nevermind on September 24, 1991.", ["rock", "alternative", "punk"], "Nevermind Nirvana"),
  ann("stevie-key-of-life", ["Stevie Wonder"], "Songs in the Key of Life", "1976-09-28", "day", "Stevie Wonder released Songs in the Key of Life on September 28, 1976.", ["soul", "r&b", "funk"], "Songs in the Key of Life Stevie Wonder"),
  ann("marvin-whats-going-on", ["Marvin Gaye"], "What's Going On", "1971-05-21", "day", "Marvin Gaye released What's Going On on May 21, 1971.", ["soul", "r&b"], "What's Going On Marvin Gaye"),
  ann("fleetwood-rumours", ["Fleetwood Mac"], "Rumours", "1977-02-04", "day", "Fleetwood Mac released Rumours on February 4, 1977.", ["rock", "pop"], "Rumours Fleetwood Mac"),
  ann("joni-blue", ["Joni Mitchell"], "Blue", "1971-06-22", "day", "Joni Mitchell released Blue on June 22, 1971.", ["folk", "singer-songwriter"], "Blue Joni Mitchell"),
  ann("phish-a-live-one", ["Phish"], "A Live One", "1995-06-20", "day", "Phish released the live album A Live One on June 20, 1995.", ["jam", "rock"], "A Live One Phish"),
  ann("arlo-parks-sunbeams", ["Arlo Parks"], "Collapsed in Sunbeams", "2021-01-29", "day", "Arlo Parks released Collapsed in Sunbeams on January 29, 2021.", ["indie", "pop", "r&b", "alternative"], "Collapsed in Sunbeams Arlo Parks"),
  ann("isbell-southeastern", ["Jason Isbell"], "Southeastern", "2013-06-11", "day", "Jason Isbell released Southeastern on June 11, 2013.", ["americana", "country", "singer-songwriter"], "Southeastern Jason Isbell"),
  ann("kendrick-tpab", ["Kendrick Lamar"], "To Pimp a Butterfly", "2015-03-15", "day", "Kendrick Lamar released To Pimp a Butterfly on March 15, 2015.", ["hip-hop", "jazz", "r&b"], "To Pimp a Butterfly Kendrick Lamar"),
  ann("tribe-low-end-theory", ["A Tribe Called Quest"], "The Low End Theory", "1991-09-24", "day", "A Tribe Called Quest released The Low End Theory on September 24, 1991.", ["hip-hop", "jazz"], "The Low End Theory A Tribe Called Quest"),
  ann("prince-purple-rain", ["Prince"], "Purple Rain", "1984-06-25", "day", "Prince released Purple Rain on June 25, 1984.", ["rock", "funk", "pop", "r&b"], "Purple Rain Prince"),
  ann("hancock-head-hunters", ["Herbie Hancock"], "Head Hunters", "1973-10-26", "day", "Herbie Hancock released Head Hunters on October 26, 1973.", ["jazz", "funk"], "Head Hunters Herbie Hancock"),
  ann("promises-sanders", ["Floating Points", "Pharoah Sanders", "London Symphony Orchestra"], "Promises", "2021-03-26", "day", "Floating Points, Pharoah Sanders and the London Symphony Orchestra released Promises on March 26, 2021.", ["jazz", "electronic", "ambient", "experimental"], "Promises Floating Points Pharoah Sanders"),
  ann("talking-heads-remain-in-light", ["Talking Heads"], "Remain in Light", "1980-10-08", "day", "Talking Heads released Remain in Light on October 8, 1980.", ["new wave", "rock", "funk", "post-punk"], "Remain in Light Talking Heads"),
  ann("daft-punk-discovery", ["Daft Punk"], "Discovery", "2001-03-12", "month", "Daft Punk released Discovery in March 2001.", ["electronic", "dance"], "Discovery Daft Punk"),
  ann("rolling-stones-exile", ["The Rolling Stones"], "Exile on Main St.", "1972-05-12", "day", "The Rolling Stones released Exile on Main St. on May 12, 1972.", ["rock", "blues"], "Exile on Main St. The Rolling Stones"),
];

/* ------------------------------------------------------------ stories */

export interface LibraryStory {
  id: string;
  artists: string[];
  title: string;
  fact: string;
  genres: string[];
  search: string;
}

const story = (id: string, artists: string[], title: string, fact: string, genres: string[], search: string): LibraryStory =>
  ({ id, artists, title, fact, genres, search });

export const LIBRARY_STORIES: LibraryStory[] = [
  story("kind-of-blue-sessions", ["Miles Davis"], "Kind of Blue was mostly sketches",
    "Miles Davis recorded Kind of Blue in two sessions in 1959 at Columbia's 30th Street Studio in New York. He brought sketches of scales and melodies rather than finished charts, and the players found their way through the pieces together.", ["jazz"], "Kind of Blue recording sessions 1959"),
  story("rumours-sessions", ["Fleetwood Mac"], "Rumours was written in the middle of two breakups",
    "Fleetwood Mac made Rumours while two relationships inside the band were ending. Much of it was recorded at the Record Plant in Sausalito, California, and the writing drew heavily on those breakups.", ["rock", "pop"], "Rumours Fleetwood Mac recording"),
  story("yhf-streaming", ["Wilco"], "The album a label walked away from",
    "Wilco's label dropped the band over Yankee Hotel Foxtrot, so the group streamed the album from its own website in 2001 and released it through Nonesuch in 2002.", ["rock", "indie", "alternative", "americana"], "Yankee Hotel Foxtrot Reprise Nonesuch"),
  story("in-rainbows-pay-what-you-want", ["Radiohead"], "The record you paid for however you wanted",
    "Radiohead released In Rainbows in October 2007 as a download where fans chose what to pay, and the physical release followed that December.", ["rock", "alternative", "indie"], "In Rainbows pay what you want Radiohead"),
  story("like-a-rolling-stone-session", ["Bob Dylan"], "The organ part nobody planned",
    "Bob Dylan recorded \"Like a Rolling Stone\" at Columbia's Studio A in New York in June 1965. The organ part came from a guest who was there to play guitar and ended up at the keys.", ["folk", "rock"], "Like a Rolling Stone recording session 1965"),
  story("dead-taper-section", ["Grateful Dead"], "The band that let you hit record",
    "The Grateful Dead set aside a taping section at its shows, and fan recordings made there became a large part of how the band's live catalog still circulates.", ["jam", "rock", "psychedelic"], "Grateful Dead taper section"),
  story("khruangbin-name", ["Khruangbin"], "What the name means",
    "Khruangbin's name comes from a Thai word for airplane, and the Houston trio has been shaped by Thai funk records since early in its run.", ["funk", "soul", "psychedelic", "world"], "Khruangbin band name Thai"),
];

/* -------------------------------------------------------- connections */

export interface LibraryConnection {
  id: string;
  artists: string[];
  title: string;
  fact: string;
  genres: string[];
  search: string;
}

const conn = (id: string, artists: string[], title: string, fact: string, genres: string[], search: string): LibraryConnection =>
  ({ id, artists, title, fact, genres, search });

export const LIBRARY_CONNECTIONS: LibraryConnection[] = [
  conn("ttb-allman", ["Tedeschi Trucks Band", "Allman Brothers Band"], "How two bands became one family tree",
    "Derek Trucks joined the Allman Brothers Band in 1999. In 2010 he and Susan Tedeschi merged their separate bands into the Tedeschi Trucks Band.", ["blues", "rock", "jam", "soul"], "Tedeschi Trucks Band formation Allman Brothers"),
  conn("wilco-bragg-guthrie", ["Wilco", "Billy Bragg", "Woody Guthrie"], "Mermaid Avenue and a stack of unrecorded lyrics",
    "In 1998, Billy Bragg and Wilco released Mermaid Avenue, setting previously unrecorded Woody Guthrie lyrics to new music.", ["folk", "americana", "rock"], "Mermaid Avenue Billy Bragg Wilco"),
  conn("khruangbin-leon-bridges", ["Khruangbin", "Leon Bridges"], "Two records, one Texas partnership",
    "Khruangbin and Leon Bridges made two collaborative records: Texas Sun in 2020 and Texas Moon in 2022.", ["soul", "funk", "psychedelic", "r&b"], "Texas Sun Khruangbin Leon Bridges"),
  conn("dead-co-mayer", ["Dead & Company", "John Mayer"], "A pop guitarist finds the Dead",
    "John Mayer joined Dead & Company when it formed in 2015, alongside Bob Weir, Mickey Hart and Bill Kreutzmann of the Grateful Dead.", ["jam", "rock"], "Dead & Company formation John Mayer"),
  conn("isbell-dbt", ["Jason Isbell", "Drive-By Truckers"], "From a band's third guitarist to a songwriter's songwriter",
    "Jason Isbell was a member of Drive-By Truckers from 2001 to 2007 before going solo.", ["americana", "rock", "country"], "Jason Isbell Drive-By Truckers"),
  conn("hancock-miles", ["Herbie Hancock", "Miles Davis"], "The sideman who rewired jazz",
    "Herbie Hancock joined Miles Davis's quintet in 1963, a decade before he made Head Hunters.", ["jazz", "funk"], "Herbie Hancock Miles Davis quintet 1963"),
  conn("promises-collab", ["Floating Points", "Pharoah Sanders", "London Symphony Orchestra"], "An electronic producer, a jazz saxophonist and an orchestra",
    "Floating Points and Pharoah Sanders made Promises with the London Symphony Orchestra, released in 2021.", ["jazz", "electronic", "ambient"], "Promises Floating Points Pharoah Sanders London Symphony Orchestra"),
  conn("mmw-scofield", ["Medeski Martin & Wood", "John Scofield"], "A jazz guitarist joins a jam trio",
    "Medeski Martin & Wood teamed up with guitarist John Scofield for the 1998 album A Go Go.", ["jazz", "jam", "funk"], "A Go Go John Scofield Medeski Martin Wood"),
  conn("eno-talking-heads", ["Talking Heads", "Brian Eno"], "The producer behind the rhythm",
    "Brian Eno produced Talking Heads' Remain in Light, released in 1980.", ["new wave", "rock", "funk", "post-punk"], "Remain in Light Brian Eno Talking Heads"),
];
