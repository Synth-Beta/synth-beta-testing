/**
 * Editorial quality report and the structured history row set.
 *
 * `EditorialQualityReport` is what reviewers read (admin proofreader, preview
 * files). `PersistedHistory` is what the database keeps after delivery.
 */
import type { HistorySection, RejectedCandidate, Violation } from "./types";

export interface RegeneratedSection {
  attempt: number;
  replacedSectionId: string;
  replacedCategory: string;
  replacedCandidateId: string;
  reason: string;
  replacedWith?: string;
}

export interface EditorialQualityReport {
  engine: "planner";
  version: number;
  mode: "production" | "preview" | "test";
  editionDate: string;
  dataStrength: "rich" | "moderate" | "limited" | "minimal";
  /** Distinct artists named anywhere in the newsletter, including the introduction. */
  uniqueArtists: string[];
  /** Section/intro ids that mention each artist. Any entry longer than one is a violation. */
  artistPlacements: Record<string, string[]>;
  duplicateArtistViolations: string[];
  duplicateTopicViolations: string[];
  historicalRepetitionViolations: string[];
  categoriesSelected: string[];
  /** Categories used in each of the previous four delivered editions, newest first. */
  previousCategories: string[][];
  deliveredEditionsConsidered: number;
  historyOrigins: string[];
  recommendationRationales: Array<{ sectionId: string; category: string; title: string; rationale: string }>;
  personalizationEvidence: Array<{ sectionId: string; category: string; personalized: boolean; evidence: string[] }>;
  concert: {
    included: boolean;
    kind: "interested" | "local" | "regional" | "none";
    eventId: string | null;
    synthLink: string | null;
    ticketLink: string | null;
    linkValidation: "valid" | "invalid" | "not_applicable";
    eligibleInventory: boolean;
    reasonNoConcert: string | null;
    discoveryCtaUsed: boolean;
  };
  unsupportedClaims: string[];
  rejectedCandidates: RejectedCandidate[];
  rejectedCandidateCount: number;
  regeneratedSections: RegeneratedSection[];
  /** Hard violations found in earlier drafts and fixed by replacing sections. */
  repairedViolations: Violation[];
  finalValidation: {
    passed: boolean;
    attempts: number;
    hardViolations: Violation[];
    warnings: Violation[];
  };
  /** True when the newsletter failed validation and must not be sent. */
  withheld: boolean;
}

/** Structured per-section history. A database trigger copies this into newsletter_content_history. */
export interface PersistedHistory {
  version: 1;
  editionDate: string;
  /** production, preview or test. Only delivered production history feeds the repetition rules. */
  mode: "production" | "preview" | "test";
  introOpening: string;
  introVariant: string;
  sections: Array<HistorySection & { position: number; title: string }>;
}

export const REPORT_VERSION = 1;

export const summarizeViolations = (violations: Violation[], codes: Violation["code"][]) =>
  violations.filter((violation) => codes.includes(violation.code)).map((violation) => violation.message);
