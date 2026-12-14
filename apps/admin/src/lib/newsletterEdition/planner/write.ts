/**
 * Step 7: write each section from the approved plan.
 *
 * Copy is assembled from real, sourced facts on the candidate. Wording rotates:
 * each category has several variants, and a variant used in the reader's last
 * four editions is skipped, so openings and sentence shapes do not repeat.
 *
 * Voice rules (also enforced by the validator):
 *  - one artist per section, never an anchor artist in someone else's section
 *  - reasons are concrete ("a room you know"), not "because you love X"
 *  - no user-base statistics, no invented urgency, no generic enthusiasm
 */
import { formatEventWhen } from "../time";
import { openingFingerprint } from "./topics";
import { openingsSeen, type HistoryView } from "./history";
import type { Candidate, EditorialPlanSection, EditorialSection } from "./types";
import { eventLink } from "./candidates";
import type { PlannerInput } from "./types";

const APP_URL = "https://join.getsynth.app/";
const dash = /[\u2013\u2014]/g;
export const clean = (value: string) => value.replace(dash, ", ").replace(/\s+/g, " ").replace(/\s+([,.;!?])/g, "$1").trim();

const hash = (value: string) => {
  let h = 2166136261;
  for (const char of value) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
};

const pick = <T,>(items: T[], seed: string): T => items[hash(seed) % items.length];
const plural = (count: number, unit: string, many = `${unit}s`) => `${count} ${count === 1 ? unit : many}`;
const list = (items: string[]) => items.length <= 1 ? items.join("") : items.length === 2 ? `${items[0]} and ${items[1]}` : `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
const natural = (genre: string) => genre === "jam" ? "jam-band" : genre.replace(/-/g, " ");
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (iso: string) => `${MONTH[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
const shortDate = (iso: string) => `${MONTH[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const inDays = (days: number) => days <= 0 ? "tonight" : days === 1 ? "tomorrow" : days < 14 ? `in ${days} days` : `in about ${Math.round(days / 7)} weeks`;
const sentence = (value: string) => { const text = value.trim(); return /[.!?”"]$/.test(text) ? text : `${text}.`; };

export interface WriteContext {
  input: PlannerInput;
  view: HistoryView;
  /** Variant ids already used in the reader's last four editions. */
  usedVariants: Set<string>;
  /** Canonical genres the reader leans toward, strongest first. */
  taste: string[];
  /** Bumped on each repair so a failing introduction is rewritten differently. */
  salt?: number;
}

type Draft = Omit<EditorialSection, "id" | "category" | "purpose" | "candidateId" | "copyVariant" | "tone"> & { tone?: EditorialSection["tone"] };
type Writer = (candidate: Candidate, ctx: WriteContext) => Draft;

const tasteLine = (ctx: WriteContext, genres: string[]) => {
  const shared = genres.filter((genre) => ctx.taste.includes(genre));
  return shared.length ? shared[0] : null;
};

/* ------------------------------------------------------------- concerts */

const showReasons = (candidate: Candidate, ctx: WriteContext) => {
  const f = candidate.facts;
  const seed = `${ctx.input.reader.userId}:${candidate.id}`;
  const reasons: string[] = [];
  const genre = tasteLine(ctx, candidate.genres);
  if (candidate.evidence.some((line) => /^Artist affinity/.test(line))) {
    reasons.push(pick(["This is one of the artists you follow most closely, so a date this close is worth a look", "An artist you follow closely, playing a date that's easy to get to", "You follow this artist closely, and this date is within reach"], `${seed}:a`));
  }
  if (genre) {
    reasons.push(pick([
      `It's a ${natural(genre)} night, which fits what you've been going out for lately`,
      `${natural(genre).replace(/^./, (x) => x.toUpperCase())} is a big part of your taste, and this is a clean example`,
      `If ${natural(genre)} is your lane, this one belongs on the calendar`,
    ], `${seed}:g`));
  }
  if (f.venueVisits >= 2) reasons.push(pick(["It's at a room you already know", "You know the room, which makes planning easy", "The venue is familiar territory for you"], `${seed}:v`));
  else if (f.venueFollowed) reasons.push("It's at a venue you follow");
  if (f.friends) reasons.push(`${plural(f.friends, "friend")} of yours ${f.friends === 1 ? "has" : "have"} it marked`);
  if (f.scope === "regional" && f.miles) reasons.push(`It's about ${f.miles} miles away, a realistic weekend trip`);
  return reasons;
};

const ticketNote = (candidate: Candidate): string | undefined => {
  const event = candidate.facts.event;
  if (event.ticketAvailable === false) return "Listed as sold out. The event page will show any updates.";
  if (!candidate.facts.ticket) return "No official ticket link is listed yet. Check the venue before making plans.";
  return undefined;
};

const concertLinks = (candidate: Candidate) => candidate.links.filter((link, index) => index > 0 || candidate.links.length === 1);

const upcomingConcert: Writer[] = [
  (c, ctx) => {
    const e = c.facts.event; const reasons = showReasons(c, ctx);
    return {
      eyebrow: `${formatEventWhen(e.eventDate, e.state, e.doorsTime)} · ${e.city}`,
      title: `${e.artistName} at ${e.venueName}`,
      body: clean([sentence(reasons[0] ?? `A verified date ${c.facts.scope === "regional" ? "within reach" : "close to home"}`), reasons[1] ? sentence(reasons[1]) : "", c.facts.ticket ? "Official tickets are linked below." : ""].filter(Boolean).join(" ")),
      cta: { label: "See this show on Synth", url: c.links[0].url }, links: concertLinks(c), note: ticketNote(c), primary: true,
    };
  },
  (c, ctx) => {
    const e = c.facts.event; const reasons = showReasons(c, ctx);
    return {
      eyebrow: c.facts.scope === "regional" ? "Worth the drive" : "Close to home",
      title: `${e.venueName}, ${shortDate(e.eventDate.slice(0, 10))}: ${e.artistName}`,
      body: clean([`${formatEventWhen(e.eventDate, e.state, e.doorsTime)} in ${e.city}.`, reasons[0] ? sentence(reasons[0]) : "Open the event to see who else is going.", c.facts.ticket ? "Tickets are through the official seller." : ""].filter(Boolean).join(" ")),
      cta: { label: "Open the show on Synth", url: c.links[0].url }, links: concertLinks(c), note: ticketNote(c), primary: true,
    };
  },
  (c, ctx) => {
    const e = c.facts.event; const reasons = showReasons(c, ctx);
    return {
      eyebrow: c.facts.days <= 10 ? "This week and next" : "On the calendar",
      title: `${e.artistName}, ${shortDate(e.eventDate.slice(0, 10))}`,
      body: clean([`${e.venueName} in ${e.city}, ${inDays(c.facts.days)}.`, reasons[0] ? sentence(reasons[0]) : "", reasons[1] ? sentence(reasons[1]) : "", c.facts.ticket ? "Official tickets are linked below." : ""].filter(Boolean).join(" ")),
      cta: { label: "See who's going on Synth", url: c.links[0].url }, links: concertLinks(c), note: ticketNote(c), primary: true,
    };
  },
];

const interestedReminder: Writer[] = [
  (c) => {
    const e = c.facts.event;
    return {
      eyebrow: "Still on your list",
      title: `${e.artistName} at ${e.venueName} is ${inDays(c.facts.days)}`,
      body: clean(`${formatEventWhen(e.eventDate, e.state, e.doorsTime)} in ${e.city}. You marked it ${c.facts.going ? "going" : "interested"}. ${c.facts.going ? "See who else is headed there and sort out the plan." : "If it's turning into a real plan, the event page shows who's going and where to get tickets."}${c.facts.friends ? ` ${plural(c.facts.friends, "friend")} of yours ${c.facts.friends === 1 ? "has" : "have"} it marked too.` : ""}`),
      cta: { label: "Make a plan on Synth", url: c.links[0].url }, links: concertLinks(c), note: ticketNote(c), primary: true,
    };
  },
  (c) => {
    const e = c.facts.event;
    return {
      eyebrow: `${shortDate(e.eventDate.slice(0, 10))} · ${e.city}`,
      title: `Your saved date at ${e.venueName}`,
      body: clean(`${e.venueName} hosts ${e.artistName} ${inDays(c.facts.days)}. ${c.facts.going ? "You're down as going." : "You're down as interested."} ${c.facts.ticket ? "There's an official ticket link below if you're ready." : "No official ticket link is listed yet, so the event page is the place to watch."}`),
      cta: { label: "Open the event on Synth", url: c.links[0].url }, links: concertLinks(c), note: ticketNote(c), primary: true,
    };
  },
  (c) => {
    const e = c.facts.event;
    return {
      eyebrow: `Coming up · ${shortDate(e.eventDate.slice(0, 10))}`,
      title: `${e.artistName} at ${e.venueName}`,
      body: clean(`${c.facts.going ? "You said you're going" : "You saved this one"}, and it's ${inDays(c.facts.days)} in ${e.city}.${c.facts.friends ? ` ${plural(c.facts.friends, "friend")} of yours ${c.facts.friends === 1 ? "has" : "have"} marked it too.` : ""} ${c.facts.ticket ? "Official tickets are linked below." : "Nothing is posted yet on the ticket side, so the event page is the place to watch."}`),
      cta: { label: "Check the plan on Synth", url: c.links[0].url }, links: concertLinks(c), note: ticketNote(c), primary: true,
    };
  },
];

const reviewReminder: Writer[] = [
  (c) => {
    const e = c.facts.event;
    return {
      eyebrow: "Your take",
      title: `How was ${e.artistName} at ${e.venueName}?`,
      body: clean(`That show was on ${shortDate(e.eventDate.slice(0, 10))}, and you had it saved but haven't reviewed it. If you went, add your rating and a few lines while you still remember the setlist. If you didn't, there's nothing to do.`),
      cta: { label: "Review it on Synth", url: c.links[0].url }, tone: "pink",
    };
  },
  (c) => {
    const e = c.facts.event;
    return {
      eyebrow: "Before the memory fades",
      title: `${e.venueName}, ${c.facts.daysAgo <= 1 ? "last night" : `${c.facts.daysAgo} days ago`}`,
      body: clean(`You saved ${e.artistName} at ${e.venueName} and there's no review yet. Got to the show? A rating and a couple of lines is enough, and it's what makes your history worth looking back on.`),
      cta: { label: "Write a quick review", url: c.links[0].url }, tone: "pink",
    };
  },
];

/* ----------------------------------------------------------- listening */

const recLine = (rec: any) => `${rec.album ? `From ${rec.album}${rec.year ? ` (${rec.year})` : ""}. ` : ""}${rec.note}`;
const listenLink = (rec: any, label = "Play it") => ({ label: `${label}`, url: rec.url });

const emerging: Writer[] = [
  (c, ctx) => {
    const rec = c.facts.rec; const genre = tasteLine(ctx, c.genres);
    const reason = c.personalized
      ? genre ? `${natural(genre).replace(/^./, (x: string) => x.toUpperCase())} is on your radar, and this sits right next to it.` : `It's a short step from the genres you already follow.`
      : "A good first listen if you haven't heard them.";
    const local = c.facts.localEvent;
    return {
      eyebrow: "New to you",
      title: `${rec.artist}: “${rec.track}”`,
      body: clean(`${recLine(rec)} ${reason}${local ? ` They also play ${local.venueName} on ${shortDate(local.eventDate.slice(0, 10))}.` : ""}`),
      cta: listenLink(rec, `Play “${rec.track}”`), links: local ? [{ label: "See the show on Synth", url: eventLink(local, ctx.input.reader.userId) }] : undefined, tone: "pink",
    };
  },
  (c, ctx) => {
    const rec = c.facts.rec; const genre = tasteLine(ctx, c.genres);
    return {
      eyebrow: "Try this next",
      title: `“${rec.track}” by ${rec.artist}`,
      body: clean(`${c.personalized ? `Next door to the ${genre ? natural(genre) : "genres"} on your radar.` : "Start here."} ${recLine(rec)}`),
      cta: listenLink(rec, "Listen now"),
    };
  },
  (c, ctx) => {
    const rec = c.facts.rec;
    return {
      eyebrow: "A name for the queue",
      title: `${rec.artist}, starting with “${rec.track}”`,
      body: clean(`${recLine(rec)}${c.facts.localEvent ? ` They're also at ${c.facts.localEvent.venueName} on ${shortDate(c.facts.localEvent.eventDate.slice(0, 10))}.` : ""}`),
      cta: listenLink(rec, "Press play"), links: c.facts.localEvent ? [{ label: "See the show on Synth", url: eventLink(c.facts.localEvent, ctx.input.reader.userId) }] : undefined, tone: "pink",
    };
  },
];

const deepCut: Writer[] = [
  (c) => {
    const rec = c.facts.rec;
    return {
      eyebrow: "Deep cut",
      title: `${rec.artist}'s “${rec.track}”`,
      body: clean(`${recLine(rec)} ${c.evidence.some((line) => /already in the reader's affinities/.test(line)) ? "An album track worth going back for, not the one everyone already knows." : "An album track that tends to get overlooked next to the singles."}`),
      cta: listenLink(rec, `Play “${rec.track}”`), links: c.links.slice(1),
    };
  },
  (c) => {
    const rec = c.facts.rec;
    return {
      eyebrow: "Past the singles",
      title: `“${rec.track}”`,
      body: clean(`${rec.artist}, ${rec.album ? `from ${rec.album}${rec.year ? ` (${rec.year})` : ""}` : "an album cut"}. ${rec.note}`),
      cta: listenLink(rec, "Listen now"), links: c.links.slice(1),
    };
  },
  (c) => {
    const rec = c.facts.rec;
    return {
      eyebrow: "Worth another listen",
      title: `“${rec.track}”${rec.year ? ` (${rec.year})` : ""}`,
      body: clean(`${rec.artist}${rec.album ? `, ${rec.album}` : ""}. ${rec.note}`),
      cta: listenLink(rec, `Play “${rec.track}”`), links: c.links.slice(1),
    };
  },
];

const outside: Writer[] = [
  (c) => {
    const rec = c.facts.rec;
    if (!c.personalized) return { eyebrow: "Something different", title: `A step sideways: ${rec.artist}`, body: clean(recLine(rec)), cta: listenLink(rec, `Play “${rec.track}”`) };
    const usual = list(c.facts.taste.map(natural).slice(0, 2));
    return {
      eyebrow: "Outside your usual",
      title: `A step sideways: ${rec.artist}`,
      body: clean(`Most of what you go out for is ${usual}. ${rec.genres[0] ? natural(rec.genres[0]).replace(/^./, (x: string) => x.toUpperCase()) : "This"} is next door to that. ${recLine(rec)}`),
      cta: listenLink(rec, `Play “${rec.track}”`),
    };
  },
  (c) => {
    const rec = c.facts.rec;
    if (!c.personalized) return { eyebrow: "A left turn", title: `“${rec.track}” by ${rec.artist}`, body: clean(recLine(rec)), cta: listenLink(rec, "Listen now") };
    const usual = list(c.facts.taste.map(natural).slice(0, 2));
    return {
      eyebrow: "Unexpected pick",
      title: `“${rec.track}” isn't ${usual}, and that's the point`,
      body: clean(`${rec.artist} work in a different lane from your usual, but the overlap is easy to hear. ${recLine(rec)}`),
      cta: listenLink(rec, "Listen now"),
    };
  },
];

/* ----------------------------------------------------- history & stories */

const historic: Writer[] = [
  (c) => {
    const { item, window } = c.facts;
    return {
      eyebrow: window ? "This week in live history" : "Live history",
      title: `${item.place.split(",")[0]}, ${item.date.slice(0, 4)}`,
      body: clean(`${item.fact} ${c.personalized ? "It sits close to what you go out for." : "Worth hearing as a document of what a live room can do."}`),
      cta: { label: "Read the background", url: c.links[0].url },
    };
  },
  (c) => {
    const { item } = c.facts;
    return {
      eyebrow: "A night worth knowing",
      title: `${shortDate(item.date.slice(0, 10))}, ${item.date.slice(0, 4)}: ${item.place.split(",")[0]}`,
      body: clean(item.fact),
      cta: { label: "Read the background", url: c.links[0].url },
    };
  },
  (c) => {
    const { item } = c.facts;
    return {
      eyebrow: "Press play on history",
      title: `${item.place.split(",")[0]} in ${item.date.slice(0, 4)}`,
      body: clean(`${item.fact} ${c.personalized ? "A good listen if the genres you follow are on your mind." : "A good place to start if you collect live recordings."}`),
      cta: { label: "Read the background", url: c.links[0].url },
    };
  },
];

const anniversary: Writer[] = [
  (c) => {
    const { item, years, daysAway } = c.facts;
    const near = daysAway != null && Math.abs(daysAway) <= 12;
    return {
      eyebrow: near ? "On this date" : "This month",
      title: `${item.work} turns ${years}`,
      body: clean(item.fact),
      cta: { label: "Read the background", url: c.links[0].url }, tone: "yellow",
    };
  },
  (c) => {
    const { item, years } = c.facts;
    return {
      eyebrow: `${plural(years, "year")} on`,
      title: item.work,
      body: clean(item.fact),
      cta: { label: "Read the background", url: c.links[0].url }, tone: "yellow",
    };
  },
];

const behind: Writer[] = [
  (c) => ({ eyebrow: "Behind the music", title: c.facts.item.title, body: clean(c.facts.item.fact), cta: { label: "Read the background", url: c.links[0].url } }),
  (c) => ({ eyebrow: "The story", title: c.facts.item.title, body: clean(`${c.facts.item.fact} ${c.personalized ? "A useful way to hear the record again." : ""}`), cta: { label: "Read the background", url: c.links[0].url } }),
];

const connection: Writer[] = [
  (c) => ({ eyebrow: "The connection", title: c.facts.item.title, body: clean(c.facts.item.fact), cta: { label: "Read the background", url: c.links[0].url } }),
  (c) => ({ eyebrow: "Who played with whom", title: c.facts.item.title, body: clean(`${c.facts.item.fact} Follow the thread and you'll find your next listen.`), cta: { label: "Read the background", url: c.links[0].url } }),
];

/* ---------------------------------------------------------------- news */

const news: Writer[] = [
  (c) => {
    const { item, local, familiar } = c.facts;
    return {
      eyebrow: `In the news${item.source ? ` · ${item.source}` : ""}`,
      title: clean(item.title),
      body: clean(`${item.summary} ${local ? "Close to home." : familiar ? "Matches an artist you follow." : "In the lane of what you listen to."}`),
      cta: { label: "Read the story", url: item.url },
    };
  },
  (c) => {
    const { item } = c.facts;
    return {
      eyebrow: item.source ? `From ${item.source}` : "Worth a read",
      title: clean(item.title),
      body: clean(item.summary),
      cta: { label: "Read the story", url: item.url },
    };
  },
  (c) => {
    const { item, local } = c.facts;
    return {
      eyebrow: local ? "Closer to home" : "Catching up",
      title: clean(item.title),
      body: clean(`${item.summary}${item.source ? ` (${item.source})` : ""}`),
      cta: { label: "Read the story", url: item.url },
    };
  },
];

/* ---------------------------------------------------------------- local */

const localScene: Writer[] = [
  (c) => {
    const f = c.facts;
    const [top, second] = f.venues;
    const genres = f.genres.map(([genre]: [string, number]) => natural(genre));
    return {
      eyebrow: `${f.city} this month`,
      title: `What's on the calendar around ${f.city}`,
      body: clean(`${plural(f.total, "show")} in the next 30 days across ${plural(f.venues.length, "room")}. ${top.name} has the most (${top.count})${second ? `, then ${second.name} (${second.count})` : ""}. ${genres.length ? `The calendar leans ${list(genres)}.` : ""}`),
      cta: { label: "Browse shows on Synth", url: APP_URL },
    };
  },
  (c) => {
    const f = c.facts;
    return {
      eyebrow: "Local scene",
      title: `${f.venues[0].name} is the busiest room near you`,
      body: clean(`${plural(f.venues[0].count, "date")} listed there in the next 30 days. Around ${f.city}, ${f.total} shows are on the calendar in all${f.genres.length ? `, mostly ${list(f.genres.map(([genre]: [string, number]) => natural(genre)))}` : ""}.`),
      cta: { label: "Browse shows on Synth", url: APP_URL },
    };
  },
];

const venue: Writer[] = [
  (c) => {
    const f = c.facts; const v = f.venue;
    if (f.mode === "home") {
      return {
        eyebrow: "A room you know",
        title: `Back at ${v.name}`,
        body: clean(`${v.name} is one of the rooms you keep going back to. ${f.upcomingCount ? `${plural(f.upcomingCount, "date")} ${f.upcomingCount === 1 ? "is" : "are"} listed there right now${f.nextDate ? `, the next on ${shortDate(f.nextDate.slice(0, 10))}` : ""}.` : "Nothing is listed there at the moment, but it's worth following so you hear first."}`),
        cta: c.links[0] ? { label: c.links[0].label, url: c.links[0].url } : { label: "Follow the venue on Synth", url: APP_URL },
      };
    }
    return {
      eyebrow: "A room to try",
      title: `${v.name} has a full calendar`,
      body: clean(`${plural(f.upcomingCount, "show")} ${f.upcomingCount === 1 ? "is" : "are"} listed at ${v.name} near ${v.city}${f.genreMix.length ? `, mostly ${list(f.genreMix.map(natural))}` : ""}. ${f.nextDate ? `The next is ${shortDate(f.nextDate.slice(0, 10))}.` : ""} You haven't logged a show there yet.`),
      cta: { label: "Browse shows at this venue", url: APP_URL },
    };
  },
  (c) => {
    const f = c.facts; const v = f.venue;
    if (f.mode === "home") {
      return {
        eyebrow: "Home turf",
        title: `${v.name}, again`,
        body: clean(`You've logged ${plural(v.visits, "night")} at ${v.name}, one of the rooms you return to most${f.upcomingCount ? `. ${plural(f.upcomingCount, "show")} ${f.upcomingCount === 1 ? "is" : "are"} on the calendar there now` : ""}.`),
        cta: { label: "See what's on at your venues", url: APP_URL },
      };
    }
    return {
      eyebrow: "Near you",
      title: `Worth a look: ${v.name}`,
      body: clean(`A busy stretch at ${v.name}, with ${plural(f.upcomingCount, "show")} coming up${f.genreMix.length ? ` across ${list(f.genreMix.map(natural))}` : ""}. If you haven't been, it's a good time to start.`),
      cta: { label: "Browse shows at this venue", url: APP_URL },
    };
  },
];

/* ------------------------------------------------------------- personal */

const memory: Writer[] = [
  (c) => {
    const f = c.facts; const r = f.review;
    const songs = f.songs as string[];
    return {
      eyebrow: f.onThisDay ? "On this date" : "From your history",
      title: `${f.years >= 1 ? `${plural(f.years, "year")} ago` : shortDate(f.date)}: ${r.artistName}${r.venueName ? ` at ${r.venueName}` : ""}`,
      body: clean(`${longDate(f.date)}${r.rating ? `, and you gave it ${r.rating} out of 5` : ""}.${songs.length ? " Part of the setlist you logged:" : " The setlist isn't in your log, but the night is."}`),
      bullets: songs.length ? songs : undefined,
      cta: { label: "Open your concert history", url: APP_URL }, tone: "pink",
    };
  },
  (c) => {
    const f = c.facts; const r = f.review;
    const songs = f.songs as string[];
    return {
      eyebrow: "Look back",
      title: `${r.artistName}${r.venueName ? `, ${r.venueName}` : ""}, ${f.date.slice(0, 4)}`,
      body: clean(`You were there on ${shortDate(f.date)}${r.rating ? ` and rated it ${r.rating}/5` : ""}.${songs.length ? " Your log has these songs from the night:" : ""}`),
      bullets: songs.length ? songs : undefined,
      cta: { label: "Revisit it on Synth", url: APP_URL }, tone: "pink",
    };
  },
];

const insight: Writer[] = [
  (c) => {
    const f = c.facts;
    if (f.kind === "rewind") return { eyebrow: "Your concert personality", title: f.name, body: clean(`${f.why} That's from your ${f.year} shows.`), cta: { label: "See your Synth Rewind", url: APP_URL }, tone: "yellow" };
    if (f.kind === "weekday") return { eyebrow: "Your pattern", title: `You're a ${f.day} concert-goer`, body: clean(`${Math.round(f.share * 100)}% of the shows you've logged fell on a ${f.day}. If that's your night, the calendar below is built around it.`), cta: { label: "Browse upcoming shows", url: APP_URL }, tone: "yellow" };
    if (f.kind === "range") return { eyebrow: "Your range", title: "You don't stick to one lane", body: clean(`Your log spans ${plural(f.artists, "artist")} across ${plural(f.venues, "venue")}${f.cities > 1 ? ` in ${plural(f.cities, "city", "cities")}` : ""}. That breadth is what makes recommendations worth building.`), cta: { label: "Browse upcoming shows", url: APP_URL }, tone: "yellow" };
    return { eyebrow: "A shift in your shows", title: `${natural(f.genre).replace(/^./, (x: string) => x.toUpperCase())} is new on your calendar`, body: clean(`Over the past year you've started logging ${natural(f.genre)} shows, which weren't part of your history before.`), cta: { label: "Browse upcoming shows", url: APP_URL }, tone: "yellow" };
  },
  (c) => {
    const f = c.facts;
    if (f.kind === "rewind") return { eyebrow: "What your shows say", title: `Your type: ${f.name}`, body: clean(`${f.why} Synth Rewind landed there using your ${f.year} log.`), cta: { label: "See your Synth Rewind", url: APP_URL }, tone: "yellow" };
    if (f.kind === "weekday") return { eyebrow: "Night of the week", title: `${f.day}s are your night`, body: clean(`${Math.round(f.share * 100)}% of your logged shows landed on a ${f.day}. Good to know when you're planning around it.`), cta: { label: "Browse upcoming shows", url: APP_URL }, tone: "yellow" };
    if (f.kind === "range") return { eyebrow: "The shape of your log", title: "A wide map", body: clean(`${plural(f.artists, "artist")}, ${plural(f.venues, "venue")}${f.cities > 1 ? `, ${plural(f.cities, "city", "cities")}` : ""}. That variety is the point.`), cta: { label: "Browse upcoming shows", url: APP_URL }, tone: "yellow" };
    return { eyebrow: "Something changed", title: `A new lane: ${natural(f.genre)}`, body: clean(`${natural(f.genre).replace(/^./, (x: string) => x.toUpperCase())} shows only started appearing in your log this past year.`), cta: { label: "Browse upcoming shows", url: APP_URL }, tone: "yellow" };
  },
];

const milestone: Writer[] = [
  (c) => {
    const f = c.facts;
    if (f.kind === "shows") return { eyebrow: "Milestone", title: `${f.count} shows logged`, body: clean(`You've now logged ${f.total} shows on Synth${f.first ? `, going back to ${longDate(f.first)}` : ""}.`), cta: { label: "Open your history", url: APP_URL }, tone: "yellow" };
    if (f.kind === "first") return { eyebrow: "Anniversary", title: `${plural(f.years, "year")} since your first logged show`, body: clean(`Your first show on Synth was ${longDate(f.date)}${f.venue ? ` at ${f.venue}` : ""}.`), cta: { label: "Open your history", url: APP_URL }, tone: "yellow" };
    return { eyebrow: "Milestone", title: `${f.count} different venues`, body: clean(`You've now logged shows at ${f.count} different venues.`), cta: { label: "Open your history", url: APP_URL }, tone: "yellow" };
  },
  (c) => {
    const f = c.facts;
    if (f.kind === "shows") return { eyebrow: "Round number", title: `Show number ${f.count}`, body: clean(`${f.total} concerts are now in your Synth log${f.first ? `, the oldest from ${longDate(f.first)}` : ""}.`), cta: { label: "Open your history", url: APP_URL }, tone: "yellow" };
    if (f.kind === "first") return { eyebrow: "Where it started", title: `It's been ${plural(f.years, "year")}`, body: clean(`${longDate(f.date)} is the first show you logged${f.venue ? `, at ${f.venue}` : ""}.`), cta: { label: "Open your history", url: APP_URL }, tone: "yellow" };
    return { eyebrow: "Room count", title: `${f.count} rooms and counting`, body: clean(`Your log now covers ${f.count} different venues.`), cta: { label: "Open your history", url: APP_URL }, tone: "yellow" };
  },
];

const social: Writer[] = [
  (c) => {
    const f = c.facts;
    if (f.mode === "friends") {
      const e = f.event;
      return { eyebrow: "Your people", title: `Friends are headed to ${e.venueName}`, body: clean(`${plural(f.friends, "friend")} of yours ${f.friends === 1 ? "has" : "have"} marked ${e.artistName} on ${shortDate(e.eventDate.slice(0, 10))}. Open the event to see who's going and make it a group plan.`), cta: { label: "See who's going", url: c.links[0].url }, tone: "yellow" };
    }
    return { eyebrow: "Find your people", title: `Other fans rated ${f.artist} five stars`, body: clean(`You gave ${f.artist} five stars, and so did other Synth reviewers. Their notes are a good way to compare what made those nights land.`), cta: { label: "Read fan reviews", url: APP_URL }, tone: "yellow" };
  },
  (c) => {
    const f = c.facts;
    if (f.mode === "friends") {
      const e = f.event;
      return { eyebrow: "Friends going", title: `${e.artistName} on ${shortDate(e.eventDate.slice(0, 10))}`, body: clean(`${plural(f.friends, "friend")} in your circle ${f.friends === 1 ? "is" : "are"} planning to be at ${e.venueName} ${inDays(f.days)}.`), cta: { label: "See who's going", url: c.links[0].url }, tone: "yellow" };
    }
    return { eyebrow: "Shared taste", title: `You're in good company with ${f.artist}`, body: clean(`${f.artist} is one of your five-star artists, and other reviewers on Synth rated them the same way. See what they wrote.`), cta: { label: "Read fan reviews", url: APP_URL }, tone: "yellow" };
  },
];

const WRITERS: Record<string, Writer[]> = {
  upcoming_concert: upcomingConcert, interested_reminder: interestedReminder, review_reminder: reviewReminder,
  emerging_artist: emerging, deep_cut: deepCut, outside_comfort_zone: outside, historic_performance: historic,
  anniversary, behind_the_music: behind, artist_connection: connection, music_news: news, local_scene: localScene,
  venue_spotlight: venue, concert_memory: memory, personality_insight: insight, milestone, social_connection: social,
};

export const variantCount = (category: string) => WRITERS[category]?.length ?? 0;

/** Choose a variant the reader has not seen lately, starting from a seeded offset. */
const chooseVariant = (category: string, seed: string, used: Set<string>) => {
  const total = variantCount(category);
  const start = hash(`${seed}:${category}`) % total;
  for (let step = 0; step < total; step += 1) {
    const index = (start + step) % total;
    if (!used.has(`${category}:${index}`)) return index;
  }
  return start;
};

export const writeSection = (candidate: Candidate, ctx: WriteContext, index: number, forceVariant?: number): EditorialSection => {
  const writers = WRITERS[candidate.category];
  const variant = forceVariant ?? chooseVariant(candidate.category, `${ctx.input.reader.userId}:${ctx.input.editionDate}`, ctx.usedVariants);
  const draft = writers[variant % writers.length](candidate, ctx);
  return {
    id: `s${index + 1}-${candidate.category}`,
    category: candidate.category,
    purpose: candidate.purpose,
    candidateId: candidate.id,
    copyVariant: `${candidate.category}:${variant % writers.length}`,
    tone: draft.tone ?? "white",
    ...draft,
    title: clean(draft.title),
    body: clean(draft.body),
    eyebrow: clean(draft.eyebrow),
  };
};

/* ---------------------------------------------------------------- intro */

/** A short, artist-free phrase describing a section, for the subject line and introduction. */
const describe = (candidate: Candidate): string => {
  const f = candidate.facts;
  switch (candidate.category) {
    case "interested_reminder": return `your ${shortDate(f.event.eventDate.slice(0, 10))} date at ${f.event.venueName}`;
    case "upcoming_concert": return `a ${shortDate(f.event.eventDate.slice(0, 10))} show at ${f.event.venueName}`;
    case "review_reminder": return `a review to write for ${f.event.venueName}`;
    case "emerging_artist": return "a new name for your queue";
    case "deep_cut": return "a deep cut worth replaying";
    case "outside_comfort_zone": return "a left turn";
    case "historic_performance": return `a live recording from ${f.item.date.slice(0, 4)}`;
    case "anniversary": return "an anniversary worth marking";
    case "behind_the_music": return "a studio story";
    case "artist_connection": return "a collaboration worth tracing";
    case "music_news": return "a story from the news";
    case "local_scene": return `what's on in ${f.city}`;
    case "venue_spotlight": return `a closer look at ${f.venue.name}`;
    case "concert_memory": return "a night from your own history";
    case "personality_insight": return "a read on your concert habits";
    case "milestone": return "a milestone from your log";
    case "social_connection": return f.mode === "friends" ? "who else is going" : "what other fans think";
    default: return "something new";
  }
};

export interface IntroDraft { headline: string; intro: string; subject: string; preheader: string; opening: string; variant: string }

interface IntroParts { g: string; parts: string[]; place: string; lead: string }
type IntroBuilder = (x: IntroParts) => { headline: string; intro: string; subject: string; preheader: string };

const cap = (value: string) => value.replace(/^./, (x) => x.toUpperCase());
const at = (parts: string[], index: number) => parts[index] ?? "more to explore";

const INTRO_VARIANTS: IntroBuilder[] = [
  ({ g, parts, lead }) => ({
    headline: `${g}${lead || "here's what is worth your attention"}.`,
    intro: `This week: ${list(parts.slice(0, 3))}${parts.length > 3 ? `, and ${parts.length - 3} more` : ""}.`,
    subject: `${g}${lead || at(parts, 0)}, plus ${parts.length - 1} more`,
    preheader: `Also: ${list(parts.slice(1, 3))}.`,
  }),
  ({ g, parts, place }) => ({
    headline: `${g}here's what we found${place ? ` around ${place}` : ""}.`,
    intro: `${cap(at(parts, 0))} leads this issue, followed by ${list(parts.slice(1, 4))}.`,
    subject: `${g}${at(parts, 0)} and ${at(parts, 1)}`,
    preheader: `Plus ${list(parts.slice(2, 4))}.`,
  }),
  ({ g, parts }) => ({
    headline: `${g}${parts.length} picks for the week.`,
    intro: `We pulled together ${parts.length} things for you: ${list(parts.slice(0, 4))}.`,
    subject: `${g}${parts.length} picks, starting with ${at(parts, 0)}`,
    preheader: `${cap(list(parts.slice(1, 3)))}.`,
  }),
  ({ g, parts, place }) => ({
    headline: `${g}this week's set list${place ? ` for ${place}` : ""}.`,
    intro: `Up first, ${at(parts, 0)}. Then ${list(parts.slice(1, 4))}.`,
    subject: `${g}${at(parts, 0)}, then ${at(parts, 1)}`,
    preheader: `${cap(list(parts.slice(2, 4)))}.`,
  }),
  ({ g, parts }) => ({
    headline: `${g}the run of show.`,
    intro: `Here's the run of show: ${list(parts.slice(0, 4))}.`,
    subject: `${g}the run of show: ${at(parts, 0)}, ${at(parts, 1)}`,
    preheader: `${cap(list(parts.slice(2, 4)))}, and more.`,
  }),
  ({ g, parts, lead }) => ({
    headline: `${g}${lead ? `${lead}, and more` : "the short version"}.`,
    intro: `The short version: ${at(parts, 0)}, ${at(parts, 1)}, and ${at(parts, 2)}.`,
    subject: `${g}${at(parts, 0)}, ${at(parts, 1)}, ${at(parts, 2)}`,
    preheader: `${cap(list(parts.slice(3, 5)))}.`,
  }),
  ({ g, parts, place }) => ({
    headline: `${g}a new week${place ? ` in ${place}` : ""}.`,
    intro: `Starting with ${at(parts, 0)}, this issue also has ${list(parts.slice(1, 4))}.`,
    subject: `${g}a new week: ${at(parts, 0)} and ${parts.length - 1} more`,
    preheader: `${cap(list(parts.slice(1, 3)))}.`,
  }),
  ({ g, parts }) => ({
    headline: `${g}something for the queue.`,
    intro: `In this issue: ${list(parts.slice(0, 4))}.`,
    subject: `${g}in this issue: ${at(parts, 0)}, ${at(parts, 1)}`,
    preheader: `${cap(list(parts.slice(2, 4)))}.`,
  }),
  ({ g, parts, place }) => ({
    headline: `${g}the week in live music${place ? `, ${place} edition` : ""}.`,
    intro: `There's plenty here: ${list(parts.slice(0, 4))}.`,
    subject: `${g}the week in live music: ${at(parts, 0)}`,
    preheader: `${cap(list(parts.slice(1, 3)))}.`,
  }),
];

export const INTRO_VARIANT_COUNT = INTRO_VARIANTS.length;

export const writeIntro = (planned: EditorialPlanSection[], ctx: WriteContext): IntroDraft => {
  const { reader, editionDate } = ctx.input;
  const first = (reader.firstName ?? "").trim();
  const g = first ? `${first}, ` : "";
  const parts = planned.map((item) => describe(item.candidate));
  const place = reader.city?.trim() ?? "";
  const concert = planned.find((item) => item.candidate.category === "interested_reminder" || item.candidate.category === "upcoming_concert")?.candidate;
  const lead = concert && concert.facts.days != null && concert.facts.days <= 14
    ? `${concert.category === "interested_reminder" ? "your date" : "a show"} at ${concert.facts.event.venueName} is ${inDays(concert.facts.days)}`
    : "";
  const seen = openingsSeen(ctx.view);
  const tidy = (value: string) => clean(value).replace(/^([a-z])/, (x) => x.toUpperCase());
  const build = (index: number) => {
    const draft = INTRO_VARIANTS[index]({ g, parts, place, lead });
    return { headline: tidy(draft.headline), intro: tidy(draft.intro), subject: tidy(draft.subject).slice(0, 78), preheader: tidy(draft.preheader) };
  };
  const start = hash(`${reader.userId}:${editionDate}:intro:${ctx.salt ?? 0}`) % INTRO_VARIANTS.length;
  let chosen = start;
  for (let step = 0; step < INTRO_VARIANTS.length; step += 1) {
    const index = (start + step) % INTRO_VARIANTS.length;
    const draft = build(index);
    if (!seen.variants.has(`intro:${index}`) && !seen.fingerprints.has(openingFingerprint(draft.intro)) && !seen.fingerprints.has(openingFingerprint(draft.headline))) { chosen = index; break; }
  }
  const result = build(chosen);
  return {
    ...result,
    opening: `intro:${chosen}|${openingFingerprint(result.intro)}`,
    variant: `intro:${chosen}`,
  };
};
