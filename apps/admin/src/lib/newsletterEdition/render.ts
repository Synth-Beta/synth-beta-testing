import type { ComposedEdition, ShowCard, StoryCard } from "./types";
import type { EditorialSection } from "./planner/types";
import {
  NEWSLETTER_DARK_MODE_MARK,
  newsletterColorSchemeMeta,
  newsletterDarkModeStyleBlock,
} from "../newsletterEmailDarkMode";

const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif";
const APP_URL = "https://join.getsynth.app/";
// Phone mockups: cropped 360px copies in the private email-pictures bucket, signed until 2046.
// shortcut: signed URLs; move to a public asset bucket for long-term use.
const SIGNED = "https://glpiolbrafqikqhnseto.supabase.co/storage/v1/object/sign/email-pictures/";
const PHONES = [
  { label: "Find shows", alt: "Upcoming concert listings in the Synth app", src: `${SIGNED}phone_upcoming_shows.png?token=eyJraWQiOiI3MzI3YjBiYy01OTVmLTQzNzUtODk3My03NTcwYzE5YzkwMDYiLCJhbGciOiJIUzI1NiJ9.eyJ1cmwiOiJlbWFpbC1waWN0dXJlcy9waG9uZV91cGNvbWluZ19zaG93cy5wbmciLCJzY29wZSI6ImRvd25sb2FkIiwiaWF0IjoxNzk2MDgzOTMwLCJleHAiOjI0MjcyMzU5MzB9.PFnWEY2rILhq9SZROmJ1RtPSzveCq7MiH687b7w-fOs` },
  { label: "Join the community", alt: "A genre community chat in the Synth app", src: `${SIGNED}phone_connect.png?token=eyJraWQiOiI3MzI3YjBiYy01OTVmLTQzNzUtODk3My03NTcwYzE5YzkwMDYiLCJhbGciOiJIUzI1NiJ9.eyJ1cmwiOiJlbWFpbC1waWN0dXJlcy9waG9uZV9jb25uZWN0LnBuZyIsInNjb3BlIjoiZG93bmxvYWQiLCJpYXQiOjE3OTYwODM5MzAsImV4cCI6MjQyNzIzNTkzMH0.U6-5yDwTYYVzD7sLXC-uojKPptn0IQmp3ndnxyCLcog` },
  { label: "Rate your concerts", alt: "Concert reviews on a Synth profile", src: `${SIGNED}phone_concert_history.png?token=eyJraWQiOiI3MzI3YjBiYy01OTVmLTQzNzUtODk3My03NTcwYzE5YzkwMDYiLCJhbGciOiJIUzI1NiJ9.eyJ1cmwiOiJlbWFpbC1waWN0dXJlcy9waG9uZV9jb25jZXJ0X2hpc3RvcnkucG5nIiwic2NvcGUiOiJkb3dubG9hZCIsImlhdCI6MTc5NjA4MzkzMSwiZXhwIjoyNDI3MjM1OTMxfQ.bivPJZ0QNavDR4FubNxWNnJnCiPfH-tvCWBzSR0jgtQ` },
];
const escapeHtml = (value: string) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const button = (label: string, url: string, dark = false) =>
  `<table role="presentation" cellspacing="0" cellpadding="0" border="0" class="nl-btn ${dark ? "nl-btn-dark" : "nl-btn-pink"}" style="border-collapse:separate;margin:16px 0 0;"><tr><td class="${dark ? "nl-btn-dark" : "nl-btn-pink"}" bgcolor="${dark ? "#111111" : "#CC2486"}" style="border-radius:99px;background:${dark ? "#111111" : "#CC2486"};"><a href="${escapeHtml(url)}" style="font-family:${FONT};display:inline-block;padding:13px 20px;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:800;line-height:1.3;">${escapeHtml(label)} &rarr;</a></td></tr></table>`;
const link = (label: string, url: string) => `<a class="nl-link" href="${escapeHtml(url)}" style="font-family:${FONT};font-size:15px;font-weight:800;color:#CC2486;text-decoration:none;">${escapeHtml(label)} &rarr;</a>`;
const cardClassForBackground = (background: string) => {
  if (background === "#FFF6FA" || background === "#FFF3F9") return "nl-card nl-card-pink";
  if (background === "#FFF9E6") return "nl-card nl-card-yellow";
  return "nl-card";
};
const card = (background: string, html: string) => `<tr><td class="mobile-padding" style="padding:12px 32px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="${cardClassForBackground(background)}" bgcolor="${background}" style="width:100%;background:${background};border:1px solid #E8E3E7;border-radius:12px;"><tr><td style="padding:23px 24px;font-family:${FONT};">${html}</td></tr></table></td></tr>`;
const eyebrow = (value: string) => `<div class="nl-eyebrow" style="font-family:${FONT};color:#A11C70;font-size:12px;line-height:1.5;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;">${escapeHtml(value)}</div>`;
const paragraph = (value: string) => `<p class="nl-paragraph" style="font-family:${FONT};margin:11px 0 0;font-size:16px;line-height:1.6;color:#505662;">${escapeHtml(value)}</p>`;
const heading = (value: string, size = 23) => `<h2 class="nl-heading" style="font-family:${FONT};margin:7px 0 0;font-size:${size}px;line-height:1.24;letter-spacing:-.5px;color:#161616;font-weight:800;">${escapeHtml(value)}</h2>`;
const section = (title: string, detail?: string) => `<tr><td class="mobile-padding" style="padding:28px 32px 4px;font-family:${FONT};"><h2 class="nl-heading" style="margin:0;font-size:24px;line-height:1.3;color:#171717;font-weight:800;">${escapeHtml(title)}</h2>${detail ? paragraph(detail) : ""}</td></tr>`;
const secondaryLinks = (items?: Array<{ label: string; url: string }>) =>
  items?.length
    ? `<div style="padding-top:12px;font-family:${FONT};font-size:14px;line-height:1.7;">${items.map((item, index) => `${index ? "&nbsp;&nbsp;·&nbsp;&nbsp;" : ""}${link(item.label, item.url)}`).join("")}</div>`
    : "";
const showBlock = (show: ShowCard, first: boolean) => card(first ? "#FFF6FA" : "#FFFFFF", `${eyebrow(show.eyebrow)}${heading(show.title, first ? 28 : 23)}${paragraph(show.body)}${show.availabilityNote ? `<p class="nl-note" style="font-size:13px;line-height:1.5;color:#7B5566;margin:12px 0 0;">${escapeHtml(show.availabilityNote)}</p>` : ""}${button(show.ctaLabel, show.ctaUrl)}${secondaryLinks(show.links)}`);
const storyBlock = (story: StoryCard, prominence = false) => card(story.tone === "pink" ? "#FFF3F9" : story.tone === "yellow" ? "#FFF9E6" : "#FFFFFF", `${eyebrow(story.eyebrow)}${heading(story.title, prominence ? 25 : 22)}${paragraph(story.body)}<div style="padding-top:17px;">${link(story.ctaLabel, story.ctaUrl)}</div>${secondaryLinks(story.links)}`);
// Table rows, not <ul>: bullet spacing in <ul> varies across Outlook/Gmail.
const announcementBlock = (a: NonNullable<ComposedEdition["announcement"]>) => card("#FFF6FA", `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${a.items.map((item) => `<tr><td valign="top" width="22" style="font-family:${FONT};padding:7px 0 0;font-size:16px;line-height:1.55;color:#CC2486;font-weight:800;">&bull;</td><td valign="top" class="nl-paragraph" style="font-family:${FONT};padding:7px 0 0;font-size:16px;line-height:1.55;color:#505662;">${escapeHtml(item)}</td></tr>`).join("")}</table>${button(a.ctaLabel, a.ctaUrl)}`);

// Planner sections: paragraphs, optional short list, one primary action, secondary links.
const bulletRows = (items?: string[]) => items?.length
  ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:6px;">${items.map((item) => `<tr><td valign="top" width="22" style="font-family:${FONT};padding:5px 0 0;font-size:16px;line-height:1.55;color:#CC2486;font-weight:800;">&bull;</td><td valign="top" class="nl-paragraph" style="font-family:${FONT};padding:5px 0 0;font-size:16px;line-height:1.55;color:#505662;">${escapeHtml(item)}</td></tr>`).join("")}</table>`
  : "";
const editorialBlock = (item: EditorialSection) => card(
  item.primary ? "#FFF6FA" : item.tone === "pink" ? "#FFF3F9" : item.tone === "yellow" ? "#FFF9E6" : "#FFFFFF",
  `${eyebrow(item.eyebrow)}${heading(item.title, item.primary ? 28 : 22)}${item.body.split(/\n\n+/).map(paragraph).join("")}${bulletRows(item.bullets)}${item.note ? `<p class="nl-note" style="font-size:13px;line-height:1.5;color:#7B5566;margin:12px 0 0;">${escapeHtml(item.note)}</p>` : ""}${item.primary ? button(item.cta.label, item.cta.url) : `<div style="padding-top:17px;">${link(item.cta.label, item.cta.url)}</div>`}${secondaryLinks(item.links)}`,
);
const discoveryBlock = (cta: NonNullable<ComposedEdition["discoveryCta"]>) =>
  card("#FFF6FA", `${eyebrow("Find a show")}${heading(cta.title, 24)}${paragraph(cta.body)}${button(cta.ctaLabel, cta.ctaUrl)}`);

export const NEWSLETTER_WRITER_MARK = "synth-newsletter-writer-10";

export const renderEditionHtml = (edition: ComposedEdition) => `<!DOCTYPE html>
<!-- ${NEWSLETTER_WRITER_MARK} -->
<!-- ${NEWSLETTER_DARK_MODE_MARK} -->
<html lang="en"><head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<meta name="x-apple-disable-message-reformatting" content=""/>
${newsletterColorSchemeMeta}
<title>${escapeHtml(edition.subject)}</title>
<style>
html,body {margin:0!important;padding:0!important;width:100%!important;background:#F6F4F5;}
table {border-spacing:0;border-collapse:collapse;} img {border:0;outline:none;text-decoration:none;display:block;max-width:100%;-ms-interpolation-mode:bicubic;}
a {color:#CC2486;} .container {width:680px;max-width:680px;}
@media screen and (max-width:620px) {
 .container {width:100%!important;} .mobile-padding {padding-left:20px!important;padding-right:20px!important;}
 .hero-headline {font-size:32px!important;}
 .spotlight-copy {padding:24px 22px 4px!important;} .spotlight-phones {padding:22px 8px 22px!important;}
}
${newsletterDarkModeStyleBlock}
</style></head>
<body class="nl-page" style="margin:0;padding:0;background:#F6F4F5;" bgcolor="#F6F4F5">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(edition.preheader)}</div>
<table role="presentation" class="nl-page-bg" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="#F6F4F5"><tr><td align="center" style="padding:20px 0;">
<table class="container nl-shell" role="presentation" width="680" border="0" cellpadding="0" cellspacing="0" bgcolor="#FFFFFF" style="max-width:680px;width:100%;background:#FFFFFF;">
<tr><td class="mobile-padding" style="padding:23px 32px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td width="58" valign="middle"><img class="nl-logo" src="https://getsynth.app/Logos/Main%20logo%20black%20background.png" alt="Synth" width="48" height="48" style="width:48px;height:48px;border-radius:10px;"/></td><td valign="middle" style="font-family:${FONT};"><div class="nl-brand-title" style="font-weight:800;font-size:20px;color:#161616;">The Synth Setlist<span style="color:#CC2486;">.</span></div><div class="nl-issue" style="font-size:13px;line-height:1.5;color:#6D717C;margin-top:3px;">${escapeHtml(edition.issueLabel)}</div></td></tr></table></td></tr>
<tr><td class="nl-hero mobile-padding" bgcolor="#CC2486" style="background:#CC2486;color:#FFFFFF;padding:36px 32px 38px;font-family:${FONT};">
<div style="font-size:12px;font-weight:800;letter-spacing:1.9px;line-height:1.4;text-transform:uppercase;color:#FFFFFF;">For the love of live music</div>
<h1 class="hero-headline" style="font-size:39px;line-height:1.12;letter-spacing:-1px;margin:14px 0 14px;color:#FFFFFF;font-weight:800;">${escapeHtml(edition.headline)}</h1>
<p style="font-size:17px;line-height:1.55;font-weight:500;margin:0;color:#FFFFFF;">${escapeHtml(edition.intro)}</p></td></tr>
${edition.announcement ? `${section(edition.announcement.title, edition.announcement.dek)}${announcementBlock(edition.announcement)}` : ""}
${edition.discoveryCta ? discoveryBlock(edition.discoveryCta) : ""}
${(edition.sections ?? []).map(editorialBlock).join("")}
${edition.shows.length ? `${section(edition.showsHeading || "On your radar", edition.showsDek)}${edition.shows.map((show, index) => showBlock(show, index === 0)).join("")}` : ""}
${edition.locationPrompt ? `<tr><td class="mobile-padding" style="padding:21px 32px 0;">${link(edition.locationPrompt.label, edition.locationPrompt.url)}</td></tr>` : ""}
${(edition.listens?.length || edition.listen) ? section("The listening detour", "Two tracks chosen for your taste, not another list of what you already played.") : ""}
${(edition.listens || (edition.listen ? [edition.listen] : [])).map((story, index) => storyBlock(story, index === 0)).join("")}
${edition.updates.length ? `${section("A little music news", "A few headlines worth catching between sets.")}${edition.updates.map((story) => storyBlock(story)).join("")}` : ""}
${edition.features?.length ? section("Your concert plans", "A timely nudge based on shows you saved, not another recap.") : ""}
${(edition.features ?? []).map((story) => storyBlock(story)).join("")}
${edition.connect ? `${section("Find your people")}${storyBlock(edition.connect)}` : ""}
<tr><td class="mobile-padding" style="padding:28px 32px 0;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="nl-dark-panel" bgcolor="#101010" style="width:100%;background:#101010;border-radius:12px;"><tr>
<td class="spotlight-copy" style="padding:26px 26px 4px;font-family:${FONT};color:#FFFFFF;">
<div class="nl-eyebrow" style="font-size:12px;font-weight:800;line-height:1.5;letter-spacing:1.5px;color:#FCDC5F;text-transform:uppercase;">See it on Synth</div>
<h2 class="nl-heading" style="font-size:24px;line-height:1.2;letter-spacing:-.4px;margin:8px 0 0;color:#FFFFFF;">Your next favorite show is out there.</h2>
<p class="nl-panel-muted" style="font-size:15px;line-height:1.6;color:#E4DFE3;margin:11px 0 0;">Browse upcoming shows, see who's interested, and make a plan.</p>
${button("Explore concerts on Synth", APP_URL)}
</td></tr>
<tr><td class="spotlight-phones" style="padding:24px 16px 26px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
${PHONES.map((phone) => `<td width="33%" align="center" valign="top" style="padding:0 6px;font-family:${FONT};"><a href="${escapeHtml(APP_URL)}" title="${escapeHtml(phone.label)} on Synth"><img class="nl-phone-art" src="${escapeHtml(phone.src)}" width="160" alt="${escapeHtml(phone.alt)}" style="display:block;width:100%;max-width:160px;height:auto;margin:0 auto;"/></a><div class="nl-panel-muted" style="font-size:13px;line-height:1.4;font-weight:700;color:#E4DFE3;margin-top:10px;">${escapeHtml(phone.label)}</div></td>`).join("")}
</tr></table></td></tr></table></td></tr>
<tr><td class="mobile-padding" style="padding:30px 32px 33px;text-align:center;font-family:${FONT};">
<div class="nl-footer-title" style="font-size:15px;font-weight:800;color:#171717;">Discover, Connect, Share.</div>
<div class="nl-footer-meta" style="font-size:13px;line-height:1.7;margin-top:9px;color:#787B85;"><a class="nl-link" href="https://getsynth.app/" style="color:#CC2486;">Website</a>&nbsp; · &nbsp;<a class="nl-link" href="https://www.instagram.com/getsynth.app/" style="color:#CC2486;">Instagram</a></div>
<div class="nl-footer-meta" style="font-size:12px;line-height:1.6;color:#868A94;margin-top:12px;">Synth · Washington, DC<br/>Sent because you subscribed to The Synth Setlist.</div>
<div class="nl-unsub" style="font-size:12px;line-height:1.6;margin-top:10px;"><a href="{{unsubscribe_url}}" style="color:#777777;text-decoration:underline;">Unsubscribe</a></div>
</td></tr>
</table></td></tr></table></body></html>`;
