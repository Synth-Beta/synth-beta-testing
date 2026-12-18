/** Marketing routes -> their HTML file. /pr and /newsletter* get per-route head tags written at build
 * (scripts/getsynth-route-html.mjs); an unknown newsletter slug has no file, so it 404s.
 * Anything else used to get index.html with 200 (soft 404); it now points at a missing file -> real 404. */
export function getsynthPage(rawPath: string): string {
  const path = rawPath.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/admin' || path === '/preview' || path.startsWith('/auth/')) return '/index.html';
  if (path === '/privacy-policy' || path === '/terms-of-service') return `${path}.html`;
  if (path === '/pr' || path === '/newsletter' || /^\/newsletter\/[a-z0-9-]+$/.test(path)) return `${path}/index.html`;
  return '/404-not-found';
}
