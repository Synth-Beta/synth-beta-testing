import { readAll } from "./queries.js";

type Db = { from: (table: string) => any };

export interface PlannerUserSignals {
  bucketListArtists?: string[];
  shortTermArtists?: string[];
  longTermArtists?: string[];
  friendCount?: number;
  friendsInterestedByEvent?: Record<string, number>;
  accountCreatedAt?: string | null;
}

const chunk = <T>(items: T[], size: number) => {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) groups.push(items.slice(index, index + size));
  return groups;
};

const names = (list: unknown): string[] => {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const artist of list) {
    const name = String((artist as any)?.name || (artist as any)?.attributes?.name || "").trim();
    if (name && !out.some((existing) => existing.toLowerCase() === name.toLowerCase())) out.push(name);
    if (out.length === 12) break;
  }
  return out;
};

/**
 * Extra signals for the editorial planner: bucket list, short vs long term
 * listening, friends, and account age. These enrich personalization but never
 * decide whether a newsletter can be built, so every query is optional. A
 * missing table or column becomes a warning, not a failed generation run.
 */
export const loadPlannerSignals = async (
  db: Db,
  userIds: string[],
  eventIds: string[],
): Promise<{ signals: Map<string, PlannerUserSignals>; warnings: string[] }> => {
  const signals = new Map<string, PlannerUserSignals>();
  const warnings: string[] = [];
  const of = (userId: string) => {
    const existing = signals.get(userId) ?? {};
    signals.set(userId, existing);
    return existing;
  };
  const optional = async (label: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      warnings.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  await optional("Bucket list", async () => {
    for (const ids of chunk(userIds, 40)) {
      const rows = await readAll(() => db.from("bucket_list")
        .select("user_id, entity_name, rank_order")
        .in("user_id", ids).order("user_id").order("rank_order"), "Load bucket list");
      for (const row of rows) {
        const name = String(row.entity_name ?? "").trim();
        if (!name) continue;
        const entry = of(String(row.user_id));
        entry.bucketListArtists = [...(entry.bucketListArtists ?? []), name].slice(0, 12);
      }
    }
  });

  await optional("Listening terms", async () => {
    for (const ids of chunk(userIds, 40)) {
      const rows = await readAll(() => db.from("streaming_profiles")
        .select("user_id, profile_data, last_updated")
        .in("user_id", ids).order("last_updated", { ascending: false }).order("user_id"), "Load listening terms");
      const done = new Set<string>();
      for (const row of rows) {
        const userId = String(row.user_id);
        const range = row.profile_data?.topArtistsByTimeRange;
        if (done.has(userId) || !range) continue;
        done.add(userId);
        const entry = of(userId);
        entry.shortTermArtists = names(range.short_term);
        entry.longTermArtists = names(range.long_term);
      }
    }
  });

  await optional("Account age", async () => {
    for (const ids of chunk(userIds, 100)) {
      const rows = await readAll(() => db.from("users").select("user_id, created_at").in("user_id", ids).order("user_id"), "Load account age");
      for (const row of rows) if (row.created_at) of(String(row.user_id)).accountCreatedAt = String(row.created_at);
    }
  });

  await optional("Friends", async () => {
    const friendsOf = new Map<string, Set<string>>();
    for (const ids of chunk(userIds, 40)) {
      const asUser = await readAll(() => db.from("user_relationships")
        .select("user_id, related_user_id").eq("relationship_type", "friend").eq("status", "accepted")
        .in("user_id", ids).order("user_id"), "Load friends");
      const asRelated = await readAll(() => db.from("user_relationships")
        .select("user_id, related_user_id").eq("relationship_type", "friend").eq("status", "accepted")
        .in("related_user_id", ids).order("user_id"), "Load friends");
      for (const row of [...asUser, ...asRelated]) {
        const pairs: Array<[string, string]> = [[String(row.user_id), String(row.related_user_id)], [String(row.related_user_id), String(row.user_id)]];
        for (const [reader, friend] of pairs) {
          if (!ids.includes(reader) || reader === friend) continue;
          const set = friendsOf.get(reader) ?? new Set<string>();
          set.add(friend);
          friendsOf.set(reader, set);
        }
      }
    }
    for (const [userId, friends] of friendsOf) of(userId).friendCount = friends.size;
    // Which upcoming events do friends care about? Counts only, never names.
    const wanted = new Set(eventIds);
    const allFriends = [...new Set([...friendsOf.values()].flatMap((set) => [...set]))];
    const byFriend = new Map<string, Set<string>>();
    for (const ids of chunk(allFriends, 40)) {
      const rows = await readAll(() => db.from("user_event_relationships")
        .select("user_id, event_id").in("user_id", ids).order("user_id"), "Load friend events");
      for (const row of rows) {
        if (!wanted.has(String(row.event_id))) continue;
        const set = byFriend.get(String(row.user_id)) ?? new Set<string>();
        set.add(String(row.event_id));
        byFriend.set(String(row.user_id), set);
      }
    }
    for (const [userId, friends] of friendsOf) {
      const counts: Record<string, number> = {};
      for (const friend of friends) for (const eventId of byFriend.get(friend) ?? []) counts[eventId] = (counts[eventId] ?? 0) + 1;
      if (Object.keys(counts).length) of(userId).friendsInterestedByEvent = counts;
    }
  });

  return { signals, warnings };
};
