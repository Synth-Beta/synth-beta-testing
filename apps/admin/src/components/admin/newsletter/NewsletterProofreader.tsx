import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle, Loader2, Search } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import NewsletterColorPreview from "@/components/admin/newsletter/NewsletterColorPreview";
import { generateDraftsFromSource } from "@/lib/newsletterEdition/gather";
import type { EditorialQualityReport } from "@/lib/newsletterEdition/planner";
import { NEWSLETTER_WRITER_MARK } from "@/lib/newsletterEdition/render";
import { centralCalendarDate, isCurrentOrFutureEditionDate } from "@/lib/newsletterEdition/time";
import { contentKeysForSource } from "@/lib/newsletterEdition/vetoes";
import {
  approveDrafts,
  deleteNewsletterEdition,
  listNewsletterDrafts,
  loadNewsletterSource,
  NewsletterDraftRow,
  NewsletterVetoReason,
  recordContentVeto,
  saveNewsletterDrafts,
  setDraftApproval,
  setSectionStatus,
  sendApprovedEditionNow,
} from "@/services/newsletterSendService";

type ReviewFilter = "pending" | "approved" | "sent" | "all";

type VetoableSource = {
  kind?: string;
  label: string;
  url: string;
  retrievedAt?: string;
};

const VETOABLE_KINDS = new Set(["event", "news", "listen", "account"]);


const statusLabel = (draft: NewsletterDraftRow) => {
  if (draft.status === "sent" || draft.brevo_message_id) return "Sent";
  if (draft.delivery_state === "uncertain" || draft.send_claimed_at) return "Not confirmed";
  if (draft.delivery_state === "failed") return "Send failed";
  if (draft.status === "approved") return "Approved";
  return "Needs review";
};

const sendableDraft = (draft: NewsletterDraftRow) =>
  draft.status === "approved"
  && !draft.sent_at
  && !draft.brevo_message_id
  && draft.delivery_state !== "uncertain"
  && !draft.send_claimed_at;

const EDITION_WINDOW_DAYS = 21;

const newestEdition = (lists: Array<{ date: string; rows: NewsletterDraftRow[] }>) =>
  lists.reduce<{ date: string; rows: NewsletterDraftRow[] } | null>((best, item) => {
    if (!item.rows.length) return best;
    const stamp = item.rows.reduce((max, row) => (row.retrieved_at > max ? row.retrieved_at : max), "");
    if (!best) return item;
    const bestStamp = best.rows.reduce((max, row) => (row.retrieved_at > max ? row.retrieved_at : max), "");
    if (stamp > bestStamp || (stamp === bestStamp && item.date > best.date)) return item;
    return best;
  }, null);

const shiftIso = (iso: string, days: number) => {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
};

export default function NewsletterProofreader() {
  const { toast } = useToast();
  const [editionDate, setEditionDate] = useState(() => centralCalendarDate(new Date()));
  const [drafts, setDrafts] = useState<NewsletterDraftRow[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [vetoingKey, setVetoingKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState("");
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [eligibleCount, setEligibleCount] = useState<number | null>(null);
  const editionRef = useRef(editionDate);
  editionRef.current = editionDate;
  const viewToken = useRef(0);

  const showDrafts = useCallback((date: string, rows: NewsletterDraftRow[]) => {
    const ordered = [...rows].sort((left, right) => left.email.localeCompare(right.email));
    editionRef.current = date;
    setEditionDate(date);
    setDrafts(ordered);
    setReviewFilter("all");
    setQuery("");
    setSelectedId(ordered[0]?.id ?? null);
    setCheckedIds([]);
  }, []);

  const load = useCallback(async (date = editionRef.current) => {
    setListLoading(true);
    setListError(null);
    try {
      const rows = await listNewsletterDrafts(date);
      showDrafts(date, rows);
      return rows;
    } catch (error: unknown) {
      setDrafts([]);
      setListError(error instanceof Error ? error.message : "Unable to load drafts.");
      return [];
    } finally {
      setListLoading(false);
    }
  }, [showDrafts]);

  useEffect(() => {
    const token = ++viewToken.current;
    const today = centralCalendarDate(new Date());
    setListLoading(true);
    void (async () => {
      const dates = Array.from({ length: EDITION_WINDOW_DAYS }, (_, index) => shiftIso(today, index));
      const lists = await Promise.all(dates.map(async (date) => ({
        date,
        rows: await listNewsletterDrafts(date).catch(() => [] as NewsletterDraftRow[]),
      })));
      if (token !== viewToken.current) return;
      const newest = newestEdition(lists);
      showDrafts(newest?.date ?? today, newest?.rows ?? []);
      setListLoading(false);
    })();
  }, [showDrafts]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return drafts.filter((draft) => {
      if (reviewFilter === "pending" && draft.status !== "needs_approval") return false;
      if (reviewFilter === "approved" && draft.status !== "approved") return false;
      if (reviewFilter === "sent" && draft.status !== "sent") return false;
      if (!needle) return true;
      return [draft.email, draft.subject].some((value) => value.toLowerCase().includes(needle));
    });
  }, [drafts, query, reviewFilter]);

  const selected = drafts.find((draft) => draft.id === selectedId) ?? null;
  const pendingIds = filtered.filter((draft) => draft.status === "needs_approval").map((draft) => draft.id);
  const allPendingChecked = pendingIds.length > 0 && pendingIds.every((id) => checkedIds.includes(id));
  const approvedCount = drafts.filter((draft) => draft.status === "approved").length;
  const sendableCount = drafts.filter(sendableDraft).length;
  const unconfirmedCount = drafts.filter((draft) => draft.status !== "sent" && !draft.brevo_message_id && (draft.delivery_state === "uncertain" || Boolean(draft.send_claimed_at))).length;
  const editionLocked = drafts.some((draft) =>
    draft.status === "sent"
    || Boolean(draft.sent_at)
    || Boolean(draft.brevo_message_id)
    || Boolean(draft.send_claimed_at)
    || draft.delivery_state === "uncertain"
  );
  const busy = regenerating || saving || sending || deleting || listLoading;

  const openNewestEdition = useCallback(async () => {
    const token = ++viewToken.current;
    const today = centralCalendarDate(new Date());
    setListLoading(true);
    setListError(null);
    try {
      const dates = Array.from({ length: EDITION_WINDOW_DAYS }, (_, index) => shiftIso(today, index));
      const lists = await Promise.all(dates.map(async (date) => ({
        date,
        rows: await listNewsletterDrafts(date).catch(() => [] as NewsletterDraftRow[]),
      })));
      if (token !== viewToken.current) return;
      const newest = newestEdition(lists);
      showDrafts(newest?.date ?? today, newest?.rows ?? []);
    } catch (error: unknown) {
      setDrafts([]);
      setListError(error instanceof Error ? error.message : "Unable to load drafts.");
    } finally {
      if (token === viewToken.current) setListLoading(false);
    }
  }, [showDrafts]);

  const deleteEdition = async () => {
    if (!drafts.length || editionLocked) return;
    const target = editionDate;
    setDeleting(true);
    setGenerationError(null);
    setProgress(`Deleting edition ${target}…`);
    try {
      const result = await deleteNewsletterEdition(target);
      setEligibleCount(null);
      toast({
        title: "Edition deleted",
        description: `Removed ${result.deleted} draft${result.deleted === 1 ? "" : "s"} for ${target}.`,
      });
      await openNewestEdition();
    } catch (error: unknown) {
      setGenerationError(error instanceof Error ? error.message : "Could not delete this edition.");
      toast({
        title: "Could not delete edition",
        description: error instanceof Error ? error.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
      setProgress("");
    }
  };

  const regenerate = async (selectedEdition = false) => {
    const token = ++viewToken.current;
    setRegenerating(true);
    setGenerationError(null);
    setProgress("Loading recipient and music data…");
    try {
      const source = await loadNewsletterSource();
      const accountCount = Array.isArray(source.users) ? source.users.length : 0;
      // Create new edition: use the date picker when that day is empty; otherwise find the
      // next empty day from today. Regenerate keeps the currently selected edition date.
      let target = editionDate;
      if (!selectedEdition) {
        const today = centralCalendarDate(new Date());
        if (isCurrentOrFutureEditionDate(target)) {
          const existing = await listNewsletterDrafts(target);
          if (existing.length) {
            target = "";
          }
        } else {
          target = "";
        }
        if (!target) {
          for (let index = 0; index < EDITION_WINDOW_DAYS; index += 1) {
            const date = shiftIso(today, index);
            const rows = await listNewsletterDrafts(date);
            if (rows.length === 0) {
              target = date;
              break;
            }
          }
        }
        if (!target) {
          throw new Error(`No empty edition date in the next ${EDITION_WINDOW_DAYS} days. Delete an unsent edition or pick a farther date.`);
        }
      }
      setProgress(`Building a new edition for ${target}…`);
      const generated = await generateDraftsFromSource(source, new Date(), target);
      setEligibleCount(generated.drafts.length + generated.held);
      if (generated.withheld.length) {
        toast({
          title: `${generated.withheld.length} newsletter${generated.withheld.length === 1 ? "" : "s"} withheld`,
          description: "They failed mandatory editorial validation after repair, so no draft was created for those readers.",
          variant: "destructive",
        });
      }
      if (!generated.drafts.length) {
        throw new Error(`No drafts were built. The account list returned ${accountCount} people.`);
      }
      const nowIso = new Date().toISOString();
      showDrafts(target, generated.drafts.map((draft) => ({
        id: `new:${draft.userId}`,
        edition_date: target,
        user_id: draft.userId,
        email: draft.email,
        subject: draft.subject,
        preheader: draft.preheader,
        html: draft.html,
        content_hash: draft.contentHash,
        sources: draft.sources,
        retrieved_at: nowIso,
        status: "needs_approval" as const,
        approved_content_hash: null,
        sent_at: null,
      })));
      let replaced = 0;
      let kept = 0;
      for (let index = 0; index < generated.drafts.length; index += 5) {
        setProgress(`Saving ${index + 1}–${Math.min(index + 5, generated.drafts.length)} of ${generated.drafts.length} new drafts for ${target}…`);
        const result = await saveNewsletterDrafts(target, generated.drafts.slice(index, index + 5));
        replaced += Number(result.replaced ?? 0);
        kept += Number(result.kept ?? 0);
      }
      const listed = await listNewsletterDrafts(target);
      if (token !== viewToken.current) return;
      if (listed.length) showDrafts(target, listed);
      if (listed.length < generated.drafts.length || replaced === 0) {
        throw new Error(`Built ${generated.drafts.length} drafts from ${accountCount} accounts for ${target}, but only ${listed.length} were stored (${replaced} writes).`);
      }
      toast({
        title: "New edition ready",
        description: `${listed.length} drafts are ready to review for ${target}.`,
      });
    } catch (error: unknown) {
      setGenerationError(error instanceof Error ? error.message : "Could not regenerate.");
      toast({
        title: "Could not regenerate",
        description: error instanceof Error ? error.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setRegenerating(false);
      setProgress("");
    }
  };

  const setOne = async (draft: NewsletterDraftRow, status: "approved" | "needs_approval") => {
    setSaving(true);
    try {
      await setDraftApproval(draft.id, status);
      await load();
      toast({
        title: status === "approved" ? "Approved" : "Approval removed",
        description: status === "approved" ? "This exact version is ready to send. Use “Send approved now” when you want it to go out." : "This newsletter will stay unsent.",
      });
    } catch (error: unknown) {
      toast({
        title: "Could not update approval",
        description: error instanceof Error ? error.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const approveIds = async (ids: string[]) => {
    if (!ids.length) return;
    setSaving(true);
    try {
      const result = await approveDrafts(editionDate, ids);
      await load();
      setCheckedIds([]);
      toast({ title: "Approved", description: `${result.approved ?? ids.length} newsletters can send.` });
    } catch (error: unknown) {
      toast({
        title: "Could not approve",
        description: error instanceof Error ? error.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const sendNow = async () => {
    setSending(true);
    setGenerationError(null);
    setProgress("Sending approved drafts. Keep this page open while results load…");
    try {
      const result = await sendApprovedEditionNow(editionDate);
      const summary = `${result.successCount ?? 0} accepted by Brevo; ${result.failureCount ?? 0} not accepted.`;
      if (result.failureCount) setGenerationError(`${summary} ${result.failures?.[0]?.error ?? "Review failed recipients before retrying."}`);
      toast({ title: "Send results", description: summary });
    } catch (error: unknown) {
      setGenerationError(error instanceof Error ? error.message : "Send failed. Refresh drafts before retrying.");
    } finally {
      await load();
      setProgress("");
      setSending(false);
    }
  };

  const vetoCard = async (draft: NewsletterDraftRow, source: VetoableSource, reason: NewsletterVetoReason) => {
    const kind = source.kind as "event" | "news" | "listen" | "account";
    if (!VETOABLE_KINDS.has(kind)) return;
    const contentKeys = contentKeysForSource(source);
    if (!contentKeys.length) {
      toast({ title: "Could not veto", description: "This card has no durable content key.", variant: "destructive" });
      return;
    }
    const vetoToken = `${draft.id}:${contentKeys.join("|")}:${reason}`;
    const view = ++viewToken.current;
    setVetoingKey(vetoToken);
    setGenerationError(null);
    setProgress(reason === "bad"
      ? "Banning this card everywhere and regenerating unsent drafts…"
      : "Marking unfit for this reader and regenerating their draft…");
    try {
      await recordContentVeto({
        contentKeys,
        kind,
        reason,
        label: source.label,
        userId: reason === "unfit" ? draft.user_id : null,
      });
      if (reason === "bad") {
        await setSectionStatus({
          contentKeys,
          kind,
          label: source.label,
          status: "rejected",
        }).catch(() => {
          // Status sync is best-effort; the veto and rebuild still matter most.
        });
      }
      const sourcePayload = await loadNewsletterSource();
      // Bad content can still be selected for readers who do not have it yet, so
      // regenerate every unsent draft in the edition once the global ban is stored.
      const targets = reason === "bad"
        ? drafts
          .filter((row) => row.status !== "sent" && !row.brevo_message_id && !row.send_claimed_at)
          .map((row) => row.user_id)
        : [draft.user_id];
      const uniqueTargets = [...new Set(targets)];
      if (!uniqueTargets.length) throw new Error("No unsent drafts were available to regenerate.");
      setProgress(`Rebuilding ${uniqueTargets.length} draft${uniqueTargets.length === 1 ? "" : "s"}…`);
      const generated = await generateDraftsFromSource(sourcePayload, new Date(), editionDate, { userIds: uniqueTargets });
      if (!generated.drafts.length) throw new Error("No replacement drafts were built.");
      let replaced = 0;
      for (let index = 0; index < generated.drafts.length; index += 5) {
        setProgress(`Saving ${index + 1}–${Math.min(index + 5, generated.drafts.length)} of ${generated.drafts.length}…`);
        const result = await saveNewsletterDrafts(editionDate, generated.drafts.slice(index, index + 5));
        replaced += Number(result.replaced ?? 0);
      }
      if (view !== viewToken.current) return;
      await load(editionDate);
      toast({
        title: reason === "bad" ? "Card banned" : "Card replaced for this reader",
        description: reason === "bad"
          ? `Banned permanently and refreshed ${replaced} unsent draft${replaced === 1 ? "" : "s"}.`
          : "Rebuilt this newsletter without that card.",
      });
    } catch (error: unknown) {
      setGenerationError(error instanceof Error ? error.message : "Could not veto this card.");
      toast({
        title: "Could not veto card",
        description: error instanceof Error ? error.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setVetoingKey(null);
      setProgress("");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-2xl font-bold">Proofread</h2>
          <p className="text-sm text-muted-foreground">
            Showing edition {editionDate}. Editions are not scheduled: pick today or any future date, then Create new edition, review, approve and send by hand. Regenerate selected edition refreshes unsent content and removes its approvals. Delete edition removes every unsent draft for this date. Editions with send history stay locked.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-sm">
            <span>Edition date</span>
            <Input type="date" value={editionDate} disabled={busy} onChange={(event) => {
              if (!event.target.value) return;
              setEligibleCount(null);
              setGenerationError(null);
              void load(event.target.value);
            }} />
          </label>
        <Button type="button" variant="outline" disabled={busy || !drafts.some((draft) => draft.status !== "sent")} onClick={() => void regenerate(true)}>
          Regenerate selected edition
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void regenerate()}>
          {regenerating ? "Creating..." : "Create new edition"}
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="destructive" disabled={busy || !drafts.length || editionLocked}>
              {deleting ? "Deleting..." : "Delete edition"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete edition {editionDate}?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently removes all {drafts.length} unsent draft{drafts.length === 1 ? "" : "s"} for {editionDate}. You can create a new edition afterward. Sent editions cannot be deleted.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={deleting}
                onClick={() => void deleteEdition()}
              >
                Delete edition
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <Button type="button" disabled={busy || sendableCount === 0} onClick={() => void sendNow()}>
          {sending ? "Sending..." : `Send ${sendableCount} approved now`}
        </Button>
        </div>
      </div>

      {progress ? <p role="status" className="text-sm">{progress}</p> : null}
      {generationError ? <Alert variant="destructive"><AlertTitle>Newsletter action incomplete</AlertTitle><AlertDescription>{generationError} Check the edition date above before trying again.</AlertDescription></Alert> : null}
      {selected && !selected.html.includes(NEWSLETTER_WRITER_MARK) ? (
        <Alert>
          <AlertTitle>This is an older edition</AlertTitle>
          <AlertDescription>
            These drafts were written by an earlier version. Create new edition, wait until it says the new date is ready, and read that date.
          </AlertDescription>
        </Alert>
      ) : null}
      <Alert>
        <AlertTitle>
          {approvedCount} of {drafts.length} stored drafts approved{eligibleCount !== null ? ` · ${eligibleCount} eligible recipients` : ""}
        </AlertTitle>
        <AlertDescription>
          Nothing sends automatically. “Send approved now” sends only approved drafts whose reviewed content still matches; unapproved drafts stay unsent. Sent means Brevo accepted the message, not that it reached the inbox.{unconfirmedCount ? ` ${unconfirmedCount} ${unconfirmedCount === 1 ? "send was" : "sends were"} not confirmed and will not be retried automatically.` : ""}
        </AlertDescription>
      </Alert>

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card className="min-h-[640px]">
          <CardHeader className="space-y-3">
            <CardTitle className="text-base">Recipients</CardTitle>
            <CardDescription>Stored drafts for this edition.</CardDescription>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search email or subject" className="pl-9" />
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["pending", "Needs review"],
                  ["approved", "Approved"],
                  ["sent", "Sent"],
                  ["all", "All"],
                ] as const
              ).map(([value, label]) => (
                <Button key={value} type="button" size="sm" variant={reviewFilter === value ? "default" : "outline"} onClick={() => setReviewFilter(value)}>
                  {label}
                </Button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  disabled={regenerating || saving || sending}
                  checked={allPendingChecked}
                  onCheckedChange={(checked) => setCheckedIds(checked ? pendingIds : [])}
                  aria-label="Select all newsletters that need review"
                />
                Select all
              </label>
              <Button type="button" size="sm" disabled={saving || regenerating || sending || checkedIds.length === 0} onClick={() => void approveIds(checkedIds)}>
                Approve selected
              </Button>
            </div>
          </CardHeader>
          <CardContent className="max-h-[720px] space-y-2 overflow-y-auto">
            {listLoading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading drafts
              </p>
            ) : null}
            {listError ? <p className="text-sm text-destructive">{listError}</p> : null}
            {!listLoading && !listError && filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground">No drafts in this view. Regenerate the unsent edition to create them.</p>
            ) : null}
            {filtered.map((draft) => {
              const active = draft.id === selectedId;
              return (
                <div key={draft.id} className={`flex items-start gap-2 rounded-md border px-3 py-2 ${active ? "border-pink-600 bg-pink-50" : ""}`}>
                  <Checkbox
                    checked={checkedIds.includes(draft.id)}
                    disabled={regenerating || saving || sending || draft.status !== "needs_approval"}
                    onCheckedChange={(checked) =>
                      setCheckedIds((current) => (checked ? [...current, draft.id] : current.filter((id) => id !== draft.id)))
                    }
                    aria-label={`Select ${draft.email}`}
                  />
                  <button type="button" onClick={() => setSelectedId(draft.id)} className="min-w-0 flex-1 text-left">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{draft.email}</p>
                        <p className="truncate text-xs text-muted-foreground">{draft.subject}</p>
                      </div>
                      <Badge variant={draft.status === "needs_approval" || draft.delivery_state === "failed" || draft.delivery_state === "uncertain" ? "secondary" : "default"}>{statusLabel(draft)}</Badge>
                    </div>
                  </button>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card className="min-h-[640px]">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">{selected ? selected.email : "Pick a recipient"}</CardTitle>
              <CardDescription>
                {selected ? "This is the stored email. Approving it locks this exact version." : "Choose a draft to proofread it."}
              </CardDescription>
            </div>
            {selected && selected.status !== "sent" && selected.delivery_state !== "uncertain" && !selected.send_claimed_at ? (
              <div className="flex flex-wrap gap-2">
                {selected.status === "approved" ? (
                  <Button type="button" variant="outline" disabled={saving || regenerating || sending} onClick={() => void setOne(selected, "needs_approval")}>
                    Remove approval
                  </Button>
                ) : (
                  <Button type="button" disabled={saving || regenerating || sending} onClick={() => void setOne(selected, "approved")}>
                    <CheckCircle className="mr-2 h-4 w-4" />
                    Approve
                  </Button>
                )}
              </div>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-4">
            {selected ? (
              <>
                {selected.delivery_error ? (
                  <Alert variant={selected.delivery_state === "failed" ? "destructive" : "default"}>
                    <AlertTitle>{selected.delivery_state === "uncertain" ? "Brevo did not confirm acceptance" : "Brevo did not accept this send"}</AlertTitle>
                    <AlertDescription>{selected.delivery_error}</AlertDescription>
                  </Alert>
                ) : null}
                {selected.brevo_message_id ? (
                  <p className="text-xs text-muted-foreground">Brevo message ID: {selected.brevo_message_id}</p>
                ) : null}
                <div className="overflow-hidden rounded-md border bg-[#F5F5F5] p-3">
                  <NewsletterColorPreview
                    html={selected.html}
                    title={`Recipient newsletter (${selected.email})`}
                  />
                </div>
                {(() => {
                  const cards = (selected.sources ?? []).filter((source) => VETOABLE_KINDS.has(String((source as VetoableSource).kind ?? ""))) as VetoableSource[];
                  const canVeto = selected.status !== "sent"
                    && selected.delivery_state !== "uncertain"
                    && !selected.send_claimed_at
                    && !selected.brevo_message_id;
                  if (!cards.length) return null;
                  return (
                    <div className="space-y-3 rounded-md border p-3">
                      <div>
                        <p className="text-sm font-medium">Cards</p>
                        <p className="text-xs text-muted-foreground">
                          Ban a bad card everywhere, or retry one that does not fit this reader.
                        </p>
                      </div>
                      {cards.map((source) => {
                        const keys = contentKeysForSource(source);
                        const busy = Boolean(vetoingKey) || regenerating || saving || sending;
                        const thisBusy = vetoingKey?.startsWith(`${selected.id}:${keys.join("|")}:`);
                        return (
                          <div key={`${source.kind}:${source.label}:${source.url}`} className="space-y-2 rounded-md border bg-muted/30 p-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <Badge variant="secondary">{source.kind}</Badge>
                                <p className="mt-1 text-sm font-medium">{source.label}</p>
                                {source.url ? (
                                  <a className="break-all text-xs text-muted-foreground underline" href={source.url} target="_blank" rel="noreferrer">
                                    {source.url}
                                  </a>
                                ) : null}
                              </div>
                            </div>
                            {canVeto ? (
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  disabled={busy}
                                  onClick={() => void vetoCard(selected, source, "bad")}
                                >
                                  {thisBusy && vetoingKey?.endsWith(":bad") ? "Banning…" : "Bad — ban everywhere"}
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() => void vetoCard(selected, source, "unfit")}
                                >
                                  {thisBusy && vetoingKey?.endsWith(":unfit") ? "Retrying…" : "Doesn’t fit — try again"}
                                </Button>
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground">Sent drafts cannot be vetoed.</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
                {(() => {
                  const report = (selected.sources ?? []).find((source) => (source as { kind?: string }).kind === "quality") as { report?: {
                    sections?: string[];
                    sourceCounts?: Record<string, number>;
                    personalizationEvidence?: string[];
                    missingData?: string[];
                    warnings?: string[];
                    editorial?: EditorialQualityReport;
                  } } | undefined;
                  if (!report?.report) return null;
                  const quality = report.report;
                  const editorial = quality.editorial;
                  return (
                    <div className="rounded-md border bg-muted/40 p-3 text-sm">
                      <p className="font-medium">Quality report</p>
                      <p className="mt-1 text-muted-foreground">Sections: {(quality.sections ?? []).join(", ") || "None"}</p>
                      <p className="text-muted-foreground">Sources: {Object.entries(quality.sourceCounts ?? {}).map(([key, value]) => `${key} ${value}`).join(" · ")}</p>
                      {(quality.personalizationEvidence ?? []).length ? <p>Evidence: {quality.personalizationEvidence?.join("; ")}</p> : null}
                      {(quality.missingData ?? []).length ? <p>Missing: {quality.missingData?.join("; ")}</p> : null}
                      {(quality.warnings ?? []).length ? <p>Warnings: {quality.warnings?.join("; ")}</p> : null}
                      {editorial ? (
                        <div className="mt-3 space-y-1 border-t pt-3">
                          <p className="font-medium">
                            Editorial validation: {editorial.finalValidation.passed ? "passed" : "FAILED (will not send)"}
                            {" "}· {editorial.finalValidation.attempts} {editorial.finalValidation.attempts === 1 ? "pass" : "passes"}
                          </p>
                          <p>Unique artists ({editorial.uniqueArtists.length}): {editorial.uniqueArtists.join(", ") || "None"}</p>
                          <p>Categories: {editorial.categoriesSelected.join(", ")}</p>
                          <p className="text-muted-foreground">
                            Previous four: {editorial.previousCategories.length ? editorial.previousCategories.map((list) => list.join("/")).join(" | ") : "no delivered history"}
                            {" "}· history: {editorial.historyOrigins.join(", ") || "none"}
                          </p>
                          <p>
                            Violations — duplicate artist {editorial.duplicateArtistViolations.length}, duplicate topic {editorial.duplicateTopicViolations.length}, historical {editorial.historicalRepetitionViolations.length}, unsupported claims {editorial.unsupportedClaims.length}
                          </p>
                          <p>
                            Concert: {editorial.concert.included ? `${editorial.concert.kind} · links ${editorial.concert.linkValidation}` : `none${editorial.concert.reasonNoConcert ? ` (${editorial.concert.reasonNoConcert})` : ""}`}
                            {editorial.concert.discoveryCtaUsed ? " · discovery CTA used" : ""}
                          </p>
                          <details>
                            <summary className="cursor-pointer">Rationales ({editorial.recommendationRationales.length})</summary>
                            <ul className="ml-4 list-disc">
                              {editorial.recommendationRationales.map((item) => (
                                <li key={item.sectionId}>{item.title}: {item.rationale}</li>
                              ))}
                            </ul>
                          </details>
                          <details>
                            <summary className="cursor-pointer">Personalization evidence</summary>
                            <ul className="ml-4 list-disc">
                              {editorial.personalizationEvidence.map((item) => (
                                <li key={item.sectionId}>{item.category}: {item.personalized ? item.evidence.join("; ") || "personalized" : "not personalized"}</li>
                              ))}
                            </ul>
                          </details>
                          <details>
                            <summary className="cursor-pointer">Rejected candidates ({editorial.rejectedCandidateCount}) and regenerated sections ({editorial.regeneratedSections.length})</summary>
                            <ul className="ml-4 list-disc">
                              {editorial.rejectedCandidates.slice(0, 40).map((item) => (
                                <li key={item.id}>{item.category} / {item.subject}: {item.reasons.join(", ")}</li>
                              ))}
                              {editorial.regeneratedSections.map((item) => (
                                <li key={`${item.attempt}-${item.replacedSectionId}`}>Replaced {item.replacedCategory} ({item.reason})</li>
                              ))}
                            </ul>
                          </details>
                        </div>
                      ) : null}
                    </div>
                  );
                })()}
                <div className="space-y-1 text-xs text-muted-foreground">
                  <p>Retrieved {new Date(selected.retrieved_at).toLocaleString()}</p>
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
