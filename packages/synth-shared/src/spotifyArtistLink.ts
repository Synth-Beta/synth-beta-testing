/**
 * Spotify artist page URL from artists.external_identifiers
 * (shape: [{ source: 'spotify', identifier: ['<22-char id>'] }], written by JamBase sync
 * and backend/spotify-artist-linker.js). Null when the artist has no valid Spotify id.
 */
export function spotifyArtistUrl(externalIdentifiers: unknown): string | null {
  if (!Array.isArray(externalIdentifiers)) return null;
  for (const entry of externalIdentifiers) {
    if (entry?.source !== 'spotify') continue;
    const ids = Array.isArray(entry.identifier) ? entry.identifier : [entry.identifier];
    const id = ids.find((v: unknown) => typeof v === 'string' && /^[A-Za-z0-9]{22}$/.test(v));
    if (id) return `https://open.spotify.com/artist/${id}`;
  }
  return null;
}
