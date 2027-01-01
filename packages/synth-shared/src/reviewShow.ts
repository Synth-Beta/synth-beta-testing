/**
 * Which artist and venue a review belongs to, shared so web and Expo save and reopen a review the same way.
 * A show missing from the catalogue is kept under the user's own user_created_* row.
 */
import type { SynthSupabaseClient } from './supabaseClientType';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export interface ReviewPick {
  id: string;
  name: string;
  is_from_database?: boolean;
  /** id is a user_created_* row, so saving must reuse it. */
  user_created?: boolean;
}
type Picked = {
  id?: string | null;
  name?: string | null;
  identifier?: string | null;
  is_from_database?: boolean;
  user_created?: boolean;
} | null | undefined;
type Kind = 'artist' | 'venue';
type Saved = { catalogId?: string; userCreatedId?: string };

/** Exact name, any case: % _ and \ in a name are letters, not wildcards. */
export const exactName = (name: string) => name.trim().replace(/[\\%_]/g, '\\$&');

async function ids(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<string[]> {
  const { data, error } = await query;
  // A failed lookup is not "no such venue": carrying on would save the review under a duplicate.
  if (error) throw error;
  return ((data as Array<{ id: string }> | null) ?? []).map((r) => r.id);
}

export async function resolveReviewPick(
  db: SynthSupabaseClient,
  userId: string,
  kind: Kind,
  pick: Picked
): Promise<Saved> {
  if (!pick) return {};
  if (isUuid(pick.id)) {
    if (pick.user_created) return { userCreatedId: pick.id };
    if (pick.is_from_database) return { catalogId: pick.id };
  }
  const table = `${kind}s`;
  if (isUuid(pick.id)) {
    const [byId] = await ids(db.from(table).select('id').eq('id', pick.id).limit(1));
    if (byId) return { catalogId: byId };
  }
  if (pick.identifier) {
    const [byIdentifier] = await ids(db.from(table).select('id').eq('identifier', pick.identifier).limit(1));
    if (byIdentifier) return { catalogId: byIdentifier };
  }
  const name = pick.name?.trim();
  if (!name) return {};
  const named = await ids(db.from(table).select('id').ilike('name', exactName(name)).limit(2));
  // Many cities have a venue with the same name: with two matches there is no telling which one was meant.
  if (named.length === 1 || (kind === 'artist' && named.length)) return { catalogId: named[0] };

  const own = `user_created_${kind}s`;
  // Reuse the user's own row, so saving again does not make a second one (and a second review).
  const [mine] = await ids(db.from(own).select('id').eq('user_id', userId).ilike('name', exactName(name)).limit(1));
  if (mine) return { userCreatedId: mine };
  const [made] = await ids(db.from(own).insert({ user_id: userId, name, image_url: null }).select('id'));
  return { userCreatedId: made };
}

/** The artist and venue a saved review points at, as form picks. Throws if the names cannot be loaded. */
export async function loadReviewShow(
  db: SynthSupabaseClient,
  review: {
    artist_id?: string | null;
    venue_id?: string | null;
    user_created_artist_id?: string | null;
    user_created_venue_id?: string | null;
  }
): Promise<{ artist: ReviewPick | null; venue: ReviewPick | null }> {
  const nameOf = async (table: string, id: string | null | undefined) => {
    if (!id) return null;
    const { data, error } = await db.from(table).select('name').eq('id', id).maybeSingle();
    if (error) throw error;
    return (data as { name?: string | null } | null)?.name ?? null;
  };
  const load = async (kind: Kind): Promise<ReviewPick | null> => {
    const id = review[`${kind}_id`];
    const name = await nameOf(`${kind}s`, id);
    if (id && name) return { id, name, is_from_database: true };
    const ownId = review[`user_created_${kind}_id`];
    const ownName = await nameOf(`user_created_${kind}s`, ownId);
    return ownId && ownName ? { id: ownId, name: ownName, user_created: true } : null;
  };
  const [artist, venue] = await Promise.all([load('artist'), load('venue')]);
  return { artist, venue };
}

/** All four columns: moving a review between a catalogue entry and a typed one must empty the other column. */
export const reviewShowColumns = (artist: Saved, venue: Saved) => ({
  artist_id: artist.catalogId ?? null,
  user_created_artist_id: artist.catalogId ? null : artist.userCreatedId ?? null,
  venue_id: venue.catalogId ?? null,
  user_created_venue_id: venue.catalogId ? null : venue.userCreatedId ?? null,
});
