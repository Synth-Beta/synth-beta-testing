/**
 * Simulation fixtures for the editorial planner acceptance run.
 *
 * Everything here is invented test data: reader profiles, a shared event
 * inventory and a weekly news wire. Nothing reads from or writes to production.
 */
import type { EditionEvent, EditionNews, EditionReader, EditionReview } from "../../src/lib/newsletterEdition/types";

export const EDITION_DATES = ["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"];

const DC = { latitude: 38.9072, longitude: -77.0369 };
const PLACES = {
  dc: { city: "Washington", state: "DC", ...DC },
  baltimore: { city: "Baltimore", state: "MD", latitude: 39.2904, longitude: -76.6122 },
  philly: { city: "Philadelphia", state: "PA", latitude: 39.9526, longitude: -75.1652 },
  richmond: { city: "Richmond", state: "VA", latitude: 37.5407, longitude: -77.436 },
  austin: { city: "Austin", state: "TX", latitude: 30.2672, longitude: -97.7431 },
  seattle: { city: "Seattle", state: "WA", latitude: 47.6062, longitude: -122.3321 },
  boise: { city: "Boise", state: "ID", latitude: 43.615, longitude: -116.2023 },
};
type Place = keyof typeof PLACES;

let eventCounter = 0;
const ev = (artistName: string, venueName: string, place: Place, eventDate: string, genres: string[], extra: Partial<EditionEvent> = {}): EditionEvent => {
  eventCounter += 1;
  const slug = `${artistName}-${eventDate}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return {
    id: `sim-${slug}-${eventCounter}`,
    artistName, venueName, eventDate, genres,
    city: PLACES[place].city, state: PLACES[place].state, latitude: PLACES[place].latitude, longitude: PLACES[place].longitude,
    ticketAvailable: true, ticketUrl: `https://www.axs.com/events/sim-${slug}`, doorsTime: "19:00:00",
    ...extra,
  };
};

export const EVENTS: EditionEvent[] = [
  // Washington, DC
  ev("Goose", "The Anthem", "dc", "2026-12-18", ["jam", "rock"]),
  ev("Khruangbin", "9:30 Club", "dc", "2026-12-19", ["funk", "psychedelic", "soul"]),
  ev("Big Thief", "Lincoln Theatre", "dc", "2026-12-22", ["indie", "folk"]),
  ev("Kamasi Washington", "The Howard Theatre", "dc", "2026-12-27", ["jazz"]),
  ev("Lettuce", "9:30 Club", "dc", "2027-01-02", ["funk", "jazz"]),
  ev("Wilco", "The Anthem", "dc", "2027-01-09", ["rock", "americana", "indie"]),
  ev("Greensky Bluegrass", "The Anthem", "dc", "2027-01-15", ["bluegrass", "jam"]),
  ev("Arlo Parks", "Lincoln Theatre", "dc", "2027-01-21", ["indie", "pop", "r&b"]),
  ev("Jason Isbell", "Warner Theatre", "dc", "2027-01-29", ["americana", "country", "singer-songwriter"]),
  ev("Fleet Foxes", "The Anthem", "dc", "2027-02-04", ["folk", "indie"]),
  ev("Tedeschi Trucks Band", "Capital One Arena", "dc", "2027-02-12", ["blues", "rock", "jam", "soul"]),
  ev("Japanese Breakfast", "9:30 Club", "dc", "2027-02-18", ["indie", "pop"]),
  ev("The Wood Brothers", "Lincoln Theatre", "dc", "2027-02-25", ["folk", "americana", "blues"]),
  ev("Waxahatchee", "Union Stage", "dc", "2027-03-03", ["americana", "indie", "country"]),
  ev("Leon Bridges", "The Anthem", "dc", "2027-03-11", ["soul", "r&b"]),
  ev("Charley Crockett", "The Atlantis", "dc", "2027-03-19", ["country", "americana", "blues"]),
  ev("Mt. Joy", "The Anthem", "dc", "2026-12-23", ["indie", "rock"]),
  ev("Snarky Puppy", "Warner Theatre", "dc", "2027-01-23", ["jazz", "funk"]),
  ev("MJ Lenderman", "Union Stage", "dc", "2027-01-17", ["indie", "rock", "americana"]),
  ev("Black Pumas", "The Anthem", "dc", "2027-02-27", ["soul", "psychedelic"]),
  ev("Little Simz", "The Howard Theatre", "dc", "2027-01-30", ["hip-hop"]),
  ev("Billy Strings", "Capital One Arena", "dc", "2027-03-05", ["bluegrass", "jam", "americana"]),
  // Past shows used for review reminders
  ev("Dr. Dog", "9:30 Club", "dc", "2026-12-09", ["indie", "rock"]),
  ev("Trey Anastasio Band", "The Anthem", "dc", "2026-12-12", ["jam", "rock"]),
  // Baltimore (local, within 75 miles of DC)
  ev("Goose", "Rams Head Live!", "baltimore", "2027-02-06", ["jam", "rock"]),
  ev("Joe Russo's Almost Dead", "Baltimore Soundstage", "baltimore", "2027-01-08", ["jam", "rock"]),
  ev("Turnstile", "Rams Head Live!", "baltimore", "2027-02-10", ["punk", "hardcore"]),
  ev("Khruangbin", "Rams Head Live!", "baltimore", "2027-03-02", ["funk", "psychedelic", "soul"]),
  // Philadelphia and Richmond (regional)
  ev("Goose", "The Fillmore Philadelphia", "philly", "2027-01-16", ["jam", "rock"]),
  ev("Umphrey's McGee", "Union Transfer", "philly", "2027-01-22", ["jam", "rock"]),
  ev("Tedeschi Trucks Band", "The Met Philadelphia", "philly", "2027-01-24", ["blues", "rock", "jam", "soul"]),
  ev("Black Pumas", "The National", "richmond", "2027-02-20", ["soul", "psychedelic"]),
  ev("Leon Bridges", "The National", "richmond", "2027-03-14", ["soul", "r&b"]),
  // Austin
  ev("Khruangbin", "ACL Live at the Moody Theater", "austin", "2026-12-20", ["funk", "psychedelic", "soul"]),
  ev("Leon Bridges", "Stubb's Waterloo", "austin", "2027-01-07", ["soul", "r&b"]),
  ev("Gary Clark Jr.", "ACL Live at the Moody Theater", "austin", "2027-01-14", ["blues", "rock", "soul"]),
  ev("Spoon", "Stubb's Waterloo", "austin", "2027-01-26", ["indie", "rock"]),
  ev("Black Pumas", "Moody Center", "austin", "2027-02-05", ["soul", "psychedelic"]),
  ev("St. Paul & The Broken Bones", "Antone's Nightclub", "austin", "2027-02-13", ["soul", "rock"]),
  ev("Hiss Golden Messenger", "The Paramount Theatre", "austin", "2027-03-06", ["folk", "americana"]),
  // Elsewhere, so inventory exists but nothing is reachable from Boise
  ev("Goose", "Showbox SoDo", "seattle", "2027-01-19", ["jam", "rock"]),
  ev("Khruangbin", "Paramount Theatre Seattle", "seattle", "2027-02-17", ["funk", "psychedelic", "soul"]),
];

const eventId = (artist: string, venue?: string) => EVENTS.find((event) => event.artistName === artist && (!venue || event.venueName === venue))!.id;

/* -------------------------------------------------------------- news wire */

let newsCounter = 0;
const story = (publishedAt: string, title: string, summary: string, source = "Synth Simulation Wire"): EditionNews => {
  newsCounter += 1;
  return { id: `sim-news-${newsCounter}`, title, summary, source, publishedAt: `${publishedAt}T13:00:00.000Z`, url: `https://news.example.com/music/sim-${newsCounter}` };
};

export const NEWS: EditionNews[] = [
  story("2026-12-10", "Goose announce a new live album and a winter tour", "Goose will release a live album recorded on the road this year, along with a set of winter tour dates across the East Coast."),
  story("2026-12-12", "Washington venues add late-winter concerts to the calendar", "Several Washington concert halls announced new late-winter shows, from jazz nights to indie club dates, ahead of the new year."),
  story("2026-12-13", "Kamasi Washington talks about writing for a larger ensemble", "The saxophonist described how he arranges for a large ensemble and why he rehearses the full group before each tour."),
  story("2026-12-15", "Vinyl pressing plants report a busy holiday season for new albums", "Independent pressing plants say they are running extra shifts to keep up with holiday demand for new vinyl album releases."),
  story("2026-12-17", "Billy Strings adds dates to his spring tour", "Billy Strings added several spring tour dates, including a run of arena concerts, according to the band's announcement."),
  story("2026-12-18", "Jazz clubs lean into early evening sets to draw younger crowds", "A number of jazz clubs are scheduling early-evening sets and shorter bills, aiming to bring in listeners who prefer to be home before midnight."),
  story("2026-12-19", "Khruangbin share a new live session recorded in Texas", "Khruangbin released a new live session filmed in a Texas studio, featuring reworked versions of songs from their recent albums."),
  story("2026-12-22", "Folk festival organizers announce a 2027 lineup built around songwriters", "The organizers of a summer folk festival announced a 2027 lineup built around songwriters, with several acoustic stages."),
  story("2026-12-24", "Wilco reissue Yankee Hotel Foxtrot demos for the new year", "Wilco will reissue a set of demo recordings from the Yankee Hotel Foxtrot era, adding unreleased material to the catalog."),
  story("2026-12-26", "Indie labels plan smaller, more frequent album drops for 2027", "Several independent labels say they plan to release albums on a smaller, more frequent schedule next year to keep artists touring."),
  story("2026-12-29", "Soul revival acts fill clubs across the South", "A new wave of soul acts is filling clubs across the South, with bands touring in vans and recording on tape."),
  story("2026-12-30", "Tedeschi Trucks Band announce a residency-style winter run", "Tedeschi Trucks Band announced a residency-style winter run of concerts that will rotate setlists across several nights."),
  story("2027-01-02", "Bluegrass pickers are bringing jam-band ideas to the genre's classic songs", "Younger bluegrass bands are borrowing improvisation from jam bands while staying close to the genre's classic repertoire."),
  story("2027-01-04", "Austin venues prepare for a busy winter concert season", "Austin music venues are adding shows this winter, with a mix of blues, soul and indie bands booked at several clubs."),
  story("2027-01-05", "Fleet Foxes plan a stripped-down tour of historic theaters", "Fleet Foxes are planning a stripped-down concert tour of historic theaters, with arrangements built around vocal harmonies."),
  story("2027-01-07", "The case for making a live recording of your own shows", "Musicians and fans are weighing the pros and cons of making live recordings at concerts, from taper sections to venue-run multitrack archives."),
  story("2027-01-08", "Arlo Parks previews a new record with a one-night club show", "Arlo Parks previewed material from a new record during a one-night club concert, mixing it with songs from earlier albums."),
  story("2027-01-09", "Boise venues add touring bands to a quiet winter calendar", "Boise music venues are booking touring bands to fill out a typically quiet winter calendar, with shows across rock and folk."),
  // Not music: must never be used
  story("2026-12-16", "NFL playoff race tightens as the quarterback market shifts", "The NFL playoff race tightened this week, and one quarterback could change teams in the offseason."),
];

/* --------------------------------------------------------------- readers */

let reviewCounter = 0;
const rv = (artistName: string, venueName: string, venueCity: string, eventDate: string, rating: number, genres: string[], extra: Partial<EditionReview> = {}): EditionReview => {
  reviewCounter += 1;
  return { artistName, venueName, venueCity, eventDate, rating, genres, eventId: `sim-review-${reviewCounter}`, wasThere: true, ...extra };
};

const base = (userId: string, firstName: string | null, place: Place | null, overrides: Partial<EditionReader> = {}): EditionReader => ({
  userId, email: `${userId}@example.invalid`, firstName,
  city: place ? PLACES[place].city : null, state: place ? PLACES[place].state : null,
  latitude: place ? PLACES[place].latitude : null, longitude: place ? PLACES[place].longitude : null,
  reviews: [], lifetimeShowCount: 0, fiveStarCount: 0, topArtists: [], genres: [], followedArtists: [], followedVenues: [],
  otherFiveStarArtists: [], interestedEventIds: [], goingEventIds: [],
  ...overrides,
});

const finish = (reader: EditionReader): EditionReader => ({
  ...reader,
  lifetimeShowCount: reader.reviews.length,
  fiveStarCount: reader.reviews.filter((review) => (review.rating ?? 0) >= 5).length,
});

const gooseSetlist = ["Hungersite", "Arrow", "Madalaine", "Tumble"];

export interface SimProfile {
  id: string;
  label: string;
  description: string;
  reader: EditionReader;
  /** The artist that must appear at most once per edition, when applicable. */
  dominantArtist?: string;
  /** Genres the reader's first newsletter should be sensible for. */
  expectConcert: boolean;
}

export const PROFILES: SimProfile[] = [
  {
    id: "goose-heavy",
    label: "Goose-dominant",
    description: "Fourteen Goose shows, three other artists, saved Goose dates in two cities.",
    dominantArtist: "Goose",
    expectConcert: true,
    reader: finish(base("sim-goose", "Maya", "dc", {
      reviews: [
        ...["2025-01-18", "2025-02-22", "2025-03-29", "2025-05-03", "2025-05-31", "2025-07-12", "2025-08-09", "2025-09-06", "2025-10-04", "2025-11-08", "2026-01-24", "2026-03-14", "2026-06-20", "2026-09-26"]
          .map((date, index) => rv("Goose", index % 2 ? "The Anthem" : "Capital One Arena", "Washington", date, index % 3 === 0 ? 4 : 5, ["jam", "rock"], { setlistSongs: gooseSetlist, text: "Long second set and a huge Arrow." })),
        rv("Billy Strings", "The Anthem", "Washington", "2025-09-20", 5, ["bluegrass", "jam", "americana"]),
        rv("Khruangbin", "9:30 Club", "Washington", "2025-06-11", 4, ["funk", "psychedelic", "soul"]),
        rv("Tedeschi Trucks Band", "Capital One Arena", "Washington", "2025-03-22", 4, ["blues", "rock", "jam"], { setlistSongs: ["Midnight in Harlem", "Anyhow", "Bound for Glory"] }),
      ],
      topArtists: ["Goose", "Goose", "Billy Strings"], genres: ["jam", "rock"],
      followedArtists: ["Goose", "Billy Strings"], followedVenues: ["The Anthem"],
      interestedEventIds: [eventId("Goose", "The Anthem"), eventId("Goose", "The Fillmore Philadelphia")],
      friendsInterestedByEvent: { [eventId("Goose", "The Anthem")]: 2 }, friendCount: 5,
    })),
  },
  {
    id: "broad-taste",
    label: "Broad preferences",
    description: "Twenty shows across jazz, indie, soul, bluegrass, hip-hop and americana.",
    expectConcert: true,
    reader: finish(base("sim-broad", "Jordan", "dc", {
      reviews: [
        rv("Kamasi Washington", "The Howard Theatre", "Washington", "2026-11-04", 5, ["jazz"], { setlistSongs: ["Truth", "Fists of Fury"] }),
        rv("Big Thief", "Lincoln Theatre", "Washington", "2026-09-18", 5, ["indie", "folk"]),
        rv("Leon Bridges", "The Anthem", "Washington", "2026-08-02", 4, ["soul", "r&b"]),
        rv("Billy Strings", "The Anthem", "Washington", "2026-06-09", 5, ["bluegrass", "jam"]),
        rv("Jason Isbell", "Warner Theatre", "Washington", "2026-04-20", 4, ["americana", "country"]),
        rv("Japanese Breakfast", "9:30 Club", "Washington", "2026-03-11", 4, ["indie", "pop"]),
        rv("Little Simz", "The Howard Theatre", "Washington", "2026-02-07", 4, ["hip-hop"]),
        rv("Snarky Puppy", "Warner Theatre", "Washington", "2025-12-12", 4, ["jazz", "funk"]),
        rv("Fleet Foxes", "The Anthem", "Washington", "2025-10-05", 4, ["folk", "indie"]),
        rv("Lettuce", "9:30 Club", "Washington", "2025-08-14", 4, ["funk", "jazz"]),
        rv("Waxahatchee", "Union Stage", "Washington", "2025-06-03", 5, ["americana", "indie"]),
        rv("Black Pumas", "The Anthem", "Washington", "2025-04-19", 4, ["soul", "psychedelic"]),
        rv("The Wood Brothers", "Lincoln Theatre", "Washington", "2025-02-14", 4, ["folk", "americana"]),
        rv("MJ Lenderman", "Union Stage", "Washington", "2024-11-22", 4, ["indie", "rock"]),
        rv("Mt. Joy", "The Anthem", "Washington", "2024-09-13", 3, ["indie", "rock"]),
        rv("Charley Crockett", "The Atlantis", "Washington", "2024-06-21", 4, ["country", "blues"]),
        rv("Greensky Bluegrass", "The Anthem", "Washington", "2024-04-05", 4, ["bluegrass", "jam"]),
        rv("Arlo Parks", "Lincoln Theatre", "Washington", "2024-02-17", 5, ["indie", "r&b"]),
        rv("Turnstile", "Rams Head Live!", "Baltimore", "2023-11-11", 4, ["punk"]),
        rv("Spoon", "9:30 Club", "Washington", "2023-09-09", 3, ["indie", "rock"]),
      ],
      topArtists: ["Kamasi Washington", "Big Thief", "Leon Bridges", "Waxahatchee"], genres: ["jazz", "indie", "soul"],
      followedArtists: ["Kamasi Washington", "Big Thief", "Leon Bridges", "Waxahatchee", "Jason Isbell", "Snarky Puppy"],
      followedVenues: ["The Howard Theatre", "Lincoln Theatre"], interestedEventIds: [], friendCount: 12,
    })),
  },
  {
    id: "no-recent-reviews",
    label: "No recent reviews",
    description: "Last reviewed show was over a year ago. Follows a few artists and saved one date.",
    expectConcert: true,
    reader: finish(base("sim-quiet", "Priya", "dc", {
      reviews: [
        rv("Wilco", "The Anthem", "Washington", "2025-08-22", 5, ["rock", "americana", "indie"], { setlistSongs: ["Impossible Germany", "Jesus, Etc.", "Heavy Metal Drummer"] }),
        rv("Fleet Foxes", "The Anthem", "Washington", "2024-10-03", 4, ["folk", "indie"]),
        rv("Jason Isbell", "Warner Theatre", "Washington", "2024-05-17", 5, ["americana", "country"]),
        rv("Spoon", "9:30 Club", "Washington", "2023-11-04", 4, ["indie", "rock"]),
      ],
      topArtists: ["Wilco", "Fleet Foxes"], genres: ["rock", "indie", "americana"], followedArtists: ["Wilco", "Fleet Foxes"],
      interestedEventIds: [eventId("Jason Isbell")],
    })),
  },
  {
    id: "limited-onboarding",
    label: "Limited onboarding data",
    description: "New account in Austin: two onboarding genres, one artist, no shows, nothing saved.",
    expectConcert: true,
    reader: finish(base("sim-new", "Sam", "austin", {
      onboardingGenres: ["indie", "soul"], onboardingArtists: ["Leon Bridges"], accountCreatedAt: "2026-12-01T00:00:00Z",
    })),
  },
  {
    id: "multiple-interested",
    label: "Multiple interested events",
    description: "Four upcoming interested events, one going, and a recently passed show with no review.",
    expectConcert: true,
    reader: finish(base("sim-planner", "Chris", "dc", {
      reviews: [
        rv("Khruangbin", "9:30 Club", "Washington", "2026-10-10", 5, ["funk", "psychedelic", "soul"], { setlistSongs: ["Time (You and I)", "Evan Finds the Third Room"] }),
        rv("Big Thief", "Lincoln Theatre", "Washington", "2026-06-12", 4, ["indie", "folk"]),
        rv("Waxahatchee", "Union Stage", "Washington", "2026-04-02", 5, ["americana", "indie"]),
        rv("Lettuce", "9:30 Club", "Washington", "2025-11-18", 4, ["funk", "jazz"]),
        rv("Kamasi Washington", "The Howard Theatre", "Washington", "2025-08-30", 5, ["jazz"]),
        rv("Leon Bridges", "The Anthem", "Washington", "2025-05-04", 4, ["soul", "r&b"]),
        rv("Black Pumas", "The Anthem", "Washington", "2025-02-09", 4, ["soul", "psychedelic"]),
        rv("Wilco", "The Anthem", "Washington", "2024-10-19", 4, ["rock", "americana"]),
      ],
      topArtists: ["Khruangbin", "Big Thief"], genres: ["funk", "indie", "soul"], followedArtists: ["Khruangbin", "Big Thief", "Waxahatchee"],
      interestedEventIds: [eventId("Khruangbin", "9:30 Club"), eventId("Wilco"), eventId("Tedeschi Trucks Band", "Capital One Arena"), eventId("Dr. Dog"), eventId("Trey Anastasio Band")],
      goingEventIds: [eventId("Big Thief")],
      friendsInterestedByEvent: { [eventId("Wilco")]: 1, [eventId("Khruangbin", "9:30 Club")]: 3 }, friendCount: 7,
    })),
  },
  {
    id: "no-local-concerts",
    label: "No eligible local concerts",
    description: "Lives in Boise, where the inventory has no reachable show. Nothing saved.",
    expectConcert: false,
    reader: finish(base("sim-boise", "Taylor", "boise", {
      reviews: [
        rv("Spoon", "Revolution Concert House", "Boise", "2026-05-14", 4, ["indie", "rock"]),
        rv("Fleet Foxes", "Egyptian Theatre", "Boise", "2025-09-09", 5, ["folk", "indie"]),
        rv("Jason Isbell", "Idaho Botanical Garden", "Boise", "2025-07-18", 4, ["americana", "country"]),
        rv("Khruangbin", "Revolution Concert House", "Boise", "2025-03-01", 4, ["funk", "psychedelic"]),
        rv("Big Thief", "Egyptian Theatre", "Boise", "2024-11-07", 4, ["indie", "folk"]),
      ],
      topArtists: ["Fleet Foxes", "Spoon"], genres: ["indie", "folk", "rock"], followedArtists: ["Fleet Foxes"],
    })),
  },
];
