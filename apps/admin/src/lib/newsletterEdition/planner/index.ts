export { planEdition, type PlannerResult } from "./pipeline";
export { ArtistRegistry, findArtistMentions, normalizeArtistName, splitFeaturedArtists } from "./artists";
export { buildHistoryView, legacyHistoryFromSources, loadDeliveredHistory, simulatedDelivery } from "./history";
export { validateEdition, sectionText } from "./validate";
export type { EditorialQualityReport, PersistedHistory } from "./report";
export type { Candidate, EditorialPlan, EditorialSection, HistoryEdition, PlannerInput, SectionCategory, Violation } from "./types";

import type { PersistedHistory } from "./report";
import type { HistoryEdition } from "./types";

/**
 * Turn the history a planner run produced into a history edition. Used by the
 * simulator to carry delivery history forward without touching the database.
 */
export const historyEditionFromPersisted = (
  history: PersistedHistory,
  deliveredAt: string,
  origin: HistoryEdition["origin"] = "simulation",
): HistoryEdition => ({
  newsletterId: null,
  editionDate: history.editionDate,
  deliveredAt,
  origin,
  introOpening: history.introOpening,
  sections: history.sections.map(({ position: _position, title: _title, ...section }) => section),
});
