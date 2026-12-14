/**
 * Runs the editorial planner for several consecutive weekly editions per
 * profile, carrying simulated delivery history forward in memory.
 *
 * It never touches a database, Brevo or any production table. Previews and
 * quality reports are written under public/newsletter-demos/planner-simulation.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ArtistRegistry, historyEditionFromPersisted, planEdition, type HistoryEdition, type PlannerResult } from "../../src/lib/newsletterEdition/planner";
import { renderEditionHtml } from "../../src/lib/newsletterEdition/render";
import { editionSendAt } from "../../src/lib/newsletterEdition/time";
import { EDITION_DATES, EVENTS, NEWS, PROFILES, type SimProfile } from "./fixtures";

export interface SimEdition { editionDate: string; issue: number; result: PlannerResult; html: string | null }
export interface SimRun { profile: SimProfile; editions: SimEdition[] }

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_OUT_DIR = path.resolve(here, "../../public/newsletter-demos/planner-simulation");

export const runProfile = (profile: SimProfile, dates = EDITION_DATES): SimRun => {
  let history: HistoryEdition[] = [];
  const editions: SimEdition[] = [];
  dates.forEach((editionDate, index) => {
    const sendAt = editionSendAt(editionDate);
    const result = planEdition({
      reader: profile.reader, events: EVENTS, news: NEWS, listens: [], history,
      registry: new ArtistRegistry(), sendAt, editionDate, issueNumber: index + 1, retrievedAt: sendAt.toISOString(), mode: "test",
    });
    const html = result.edition ? renderEditionHtml(result.edition).replace("{{unsubscribe_url}}", "#unsubscribe-preview") : null;
    editions.push({ editionDate, issue: index + 1, result, html });
    // Simulated delivery: only an edition that passed validation counts as delivered.
    if (result.history) history = [...history, historyEditionFromPersisted(result.history, sendAt.toISOString())];
  });
  return { profile, editions };
};

export const runAll = (profiles = PROFILES, dates = EDITION_DATES): SimRun[] => profiles.map((profile) => runProfile(profile, dates));

export const writeOutputs = (runs: SimRun[], outDir = DEFAULT_OUT_DIR) => {
  mkdirSync(outDir, { recursive: true });
  const lines: string[] = [
    "# Editorial planner simulation",
    "",
    "Simulated weekly editions. Delivery history is carried forward in memory only; no production records, emails or sends are involved.",
    "",
  ];
  for (const run of runs) {
    const dir = path.join(outDir, run.profile.id);
    mkdirSync(dir, { recursive: true });
    lines.push(`## ${run.profile.label}`, "", run.profile.description, "", "| Edition | Valid | Concert | Sections | Artists |", "| --- | --- | --- | --- | --- |");
    for (const edition of run.editions) {
      const { report, edition: composed } = edition.result;
      const stem = `edition-${edition.issue}-${edition.editionDate}`;
      if (edition.html) writeFileSync(path.join(dir, `${stem}.html`), edition.html);
      writeFileSync(path.join(dir, `${stem}.report.json`), `${JSON.stringify(report, null, 2)}\n`);
      if (composed) {
        writeFileSync(path.join(dir, `${stem}.txt`), [
          `Subject: ${composed.subject}`, `Preheader: ${composed.preheader}`, "", composed.headline, composed.intro, "",
          ...(composed.discoveryCta ? [`[${composed.discoveryCta.title}] ${composed.discoveryCta.body}`, ""] : []),
          ...(composed.sections ?? []).flatMap((section) => [`[${section.category}] ${section.eyebrow}`, section.title, section.body, ...(section.bullets ?? []).map((item) => `  - ${item}`), ...(section.note ? [`  Note: ${section.note}`] : []), `  -> ${section.cta.label}: ${section.cta.url}`, ""]),
        ].join("\n"));
      }
      lines.push(`| ${edition.editionDate} | ${report.finalValidation.passed ? "pass" : "WITHHELD"} | ${report.concert.included ? report.concert.kind : "none"} | ${report.categoriesSelected.join(", ")} | ${report.uniqueArtists.join(", ") || "-"} |`);
    }
    lines.push("");
  }
  writeFileSync(path.join(outDir, "summary.md"), `${lines.join("\n")}\n`);
  return outDir;
};
