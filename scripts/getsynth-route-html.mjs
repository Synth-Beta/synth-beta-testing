/**
 * getsynth.app is a client-rendered SPA, so every route used to ship the homepage's index.html:
 * same <title>, description and canonical (-> /) on /pr and /newsletter. Crawlers that don't run JS
 * (Bing, social scrapers, most AI crawlers) saw duplicates of the homepage. This writes one HTML file
 * per marketing route with its own head tags; middleware.ts rewrites each route to its file.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SITE = 'https://getsynth.app';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Newsletter issues from apps/admin/src/data/newsletters.ts (slug, title, preheader = public summary). */
export function readNewsletters(tsPath) {
  const src = readFileSync(tsPath, 'utf8');
  const re = /slug:\s*"([^"]+)",\s*title:\s*"([^"]+)"[\s\S]*?preheader:\s*"([^"]+)"/g;
  return [...src.matchAll(re)].map(([, slug, title, preheader]) => ({ slug, title, preheader }));
}

export function routes(newsletters) {
  return [
    {
      path: '/pr',
      title: 'Press & Media | Synth — Find People to Go to Concerts With',
      description: 'Press, stories and updates about Synth, the free concert app for finding live shows near you and people to go with.',
      type: 'website',
    },
    {
      path: '/newsletter',
      title: 'The Synth Setlist | Synth Newsletter',
      description: 'The Synth Setlist is a weekly newsletter for live music fans featuring show recommendations, artist spotlights, and product updates from Synth.',
      type: 'website',
    },
    ...newsletters.map((n) => ({
      path: `/newsletter/${n.slug}`,
      title: `${n.title} | The Synth Setlist`,
      description: n.preheader,
      type: 'article',
    })),
  ];
}

/** Swap the head tags of the homepage index.html for one route; drop the homepage-only body content. */
export function routeHtml(indexHtml, r) {
  const url = SITE + r.path;
  const t = esc(r.title);
  const d = esc(r.description);
  let html = indexHtml
    .replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`)
    .replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${d}"`)
    .replace(/<link rel="canonical" href="[^"]*"/, `<link rel="canonical" href="${url}"`)
    .replace(/<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${t}"`)
    .replace(/<meta property="og:description" content="[^"]*"/, `<meta property="og:description" content="${d}"`)
    .replace(/<meta property="og:url" content="[^"]*"/, `<meta property="og:url" content="${url}"`)
    .replace(/<meta property="og:type" content="[^"]*"/, `<meta property="og:type" content="${r.type}"`)
    .replace(/<meta name="twitter:title" content="[^"]*"/, `<meta name="twitter:title" content="${t}"`)
    .replace(/<meta name="twitter:description" content="[^"]*"/, `<meta name="twitter:description" content="${d}"`)
    .replace(/<div id="root">[\s\S]*?<\/main>\s*<\/div>/, `<div id="root"><main><h1>${t}</h1><p>${d}</p></main></div>`);
  if (!html.includes(`<link rel="canonical" href="${url}"`) || !html.includes(`<title>${t}</title>`)) {
    throw new Error(`route html: head tags not replaced for ${r.path} (index.html markup changed?)`);
  }
  return html;
}

export function writeRouteHtml(targetDir, newslettersTsPath) {
  const indexHtml = readFileSync(join(targetDir, 'index.html'), 'utf8');
  const news = readNewsletters(newslettersTsPath);
  if (!news.length) throw new Error('route html: no newsletters parsed from ' + newslettersTsPath);
  for (const r of routes(news)) {
    const dir = join(targetDir, r.path);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), routeHtml(indexHtml, r));
    console.log(`Wrote route html ${r.path}`);
  }
}
