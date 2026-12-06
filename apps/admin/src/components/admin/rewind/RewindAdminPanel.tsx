import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  Send,
  ShieldOff,
  Sparkles,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import RewindStory from '@synth/rewind/RewindStory';
import type { Slide } from '@synth/rewind/engine/rewind.ts';

type Settings = {
  year: number;
  enabled: boolean;
  emergency_disabled: boolean;
  public_distribution_approved: boolean;
  cutoff_at: string;
  engine_version: string;
};

type Stats = {
  earlyAccess: number;
  opened: number;
  completed: number;
  emailsSent: number;
  notificationsSent: number;
  generationErrors: number;
  personal: number;
  community: number;
};

type UserRow = {
  user_id: string;
  mode: string | null;
  generation_status: string;
  generation_error: string | null;
  first_opened_at: string | null;
  completed_at: string | null;
  personality_label: string | null;
  email_sent_at: string | null;
  notification_sent_at: string | null;
  has_snapshot?: boolean;
  user: { name?: string; username?: string; email?: string } | null;
};

type ModeFilter = 'all' | 'personal' | 'community' | 'pending' | 'error';

async function adminRewind(action: string, body: Record<string, unknown> = {}) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Sign in again.');
  const base = (import.meta as any).env?.VITE_JOIN_ORIGIN || 'https://join.getsynth.app';
  const response = await fetch(`${base}/api/admin/rewind`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action, ...body }),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || `Request failed (${response.status})`);
  return json;
}

function userLabel(row: UserRow | null | undefined) {
  if (!row) return '—';
  return row.user?.name || row.user?.username || row.user?.email || row.user_id.slice(0, 8);
}

export default function RewindAdminPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [publicUrl, setPublicUrl] = useState('https://join.getsynth.app/rewind/2026');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [page, setPage] = useState(1);
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const [query, setQuery] = useState('');
  const [queryDraft, setQueryDraft] = useState('');
  const [testEmail, setTestEmail] = useState('pesceelauren@gmail.com');
  const [previewSlides, setPreviewSlides] = useState<Slide[] | null>(null);
  const [previewMode, setPreviewMode] = useState<'personal' | 'community'>('personal');
  const [previewQuiz, setPreviewQuiz] = useState<number[]>([]);
  const [previewMeta, setPreviewMeta] = useState('');
  const [previewUserId, setPreviewUserId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [showSlideData, setShowSlideData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const limit = 50;

  const previewIndex = useMemo(
    () => (previewUserId ? users.findIndex((u) => u.user_id === previewUserId) : -1),
    [previewUserId, users],
  );

  const refresh = useCallback(async () => {
    setError(null);
    const data = await adminRewind('get_settings');
    setSettings(data.settings);
    setStats(data.stats);
    if (data.publicUrl) setPublicUrl(data.publicUrl);
    const list = await adminRewind('list_users', {
      mode: modeFilter,
      q: query,
      limit,
      page,
    });
    setUsers(list.users ?? []);
    setTotalUsers(Number(list.total) || (list.users?.length ?? 0));
  }, [modeFilter, query, page]);

  useEffect(() => {
    void refresh().catch((err) => setError(err instanceof Error ? err.message : 'Failed to load'));
  }, [refresh]);

  useEffect(() => {
    setPage(1);
  }, [modeFilter, query]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const result = await fn();
      setMessage(`${label} OK${typeof result === 'object' && result ? `: ${JSON.stringify(result).slice(0, 180)}` : ''}`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const updateSetting = async (patch: Partial<Settings>) => {
    await run('Settings updated', () => adminRewind('update_settings', patch));
  };

  const loadPreview = async (row: UserRow, force = false) => {
    setPreviewLoading(true);
    setPreviewUserId(row.user_id);
    setPreviewOpen(true);
    setError(null);
    try {
      const data = await adminRewind('preview_user', { userId: row.user_id, force });
      setPreviewSlides((data.slides as Slide[]) ?? null);
      setPreviewMode(data.mode === 'community' ? 'community' : 'personal');
      setPreviewQuiz(Array.isArray(data.quizAnswers) ? data.quizAnswers : []);
      setPreviewMeta(
        `${userLabel(row)} · ${data.mode}${data.fromSnapshot ? ' · saved snapshot' : ' · freshly generated'}${
          typeof data.showCount === 'number' ? ` · ${data.showCount} shows` : ''
        }`,
      );
      await refresh();
    } catch (err) {
      setPreviewSlides(null);
      setPreviewMeta(userLabel(row));
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setPreviewLoading(false);
    }
  };

  const stepPreview = async (delta: number) => {
    if (previewIndex < 0) return;
    const next = users[previewIndex + delta];
    if (!next) return;
    await loadPreview(next, false);
  };

  const generatePage = async () => {
    const ids = users.filter((u) => !u.has_snapshot).map((u) => u.user_id).slice(0, 25);
    if (!ids.length) {
      setMessage('Everyone on this page already has a snapshot.');
      return;
    }
    await run('Generate page', () => adminRewind('generate_batch', { userIds: ids, force: false }));
  };

  const totalPages = Math.max(1, Math.ceil(totalUsers / limit));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5" />
            Synth Rewind 2026
          </CardTitle>
          <CardDescription>
            Hosted at <a className="underline" href={publicUrl} target="_blank" rel="noreferrer">{publicUrl}</a>.
            Browse every active user&apos;s Rewind here before any public send.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>
          ) : null}
          {message ? (
            <div className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground break-all">{message}</div>
          ) : null}

          {!settings ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading settings…
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div>
                  <Label>Global enable</Label>
                  <p className="text-xs text-muted-foreground">When off, only early-access + admins can open Rewind.</p>
                </div>
                <Switch
                  checked={settings.enabled}
                  disabled={busy || settings.emergency_disabled}
                  onCheckedChange={(enabled) => void updateSetting({ enabled })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-destructive/30 p-4">
                <div>
                  <Label className="flex items-center gap-1"><ShieldOff className="h-3.5 w-3.5" /> Emergency disable</Label>
                  <p className="text-xs text-muted-foreground">Blocks everyone, including testers.</p>
                </div>
                <Switch
                  checked={settings.emergency_disabled}
                  disabled={busy}
                  onCheckedChange={(emergency_disabled) => void updateSetting({ emergency_disabled })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div>
                  <Label>Approve public distribution</Label>
                  <p className="text-xs text-muted-foreground">Required before mass email or notifications.</p>
                </div>
                <Switch
                  checked={settings.public_distribution_approved}
                  disabled={busy}
                  onCheckedChange={(public_distribution_approved) => void updateSetting({ public_distribution_approved })}
                />
              </div>
              <div className="rounded-lg border p-4 space-y-2">
                <Label htmlFor="cutoff">Cutoff date (YTD)</Label>
                <Input
                  id="cutoff"
                  type="date"
                  value={settings.cutoff_at}
                  disabled={busy}
                  onChange={(e) => setSettings({ ...settings, cutoff_at: e.target.value })}
                  onBlur={() => void updateSetting({ cutoff_at: settings.cutoff_at })}
                />
              </div>
            </div>
          )}

          {stats ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                ['Opened', stats.opened],
                ['Completed', stats.completed],
                ['Personal', stats.personal],
                ['Community', stats.community],
                ['Emails', stats.emailsSent],
                ['Notifications', stats.notificationsSent],
                ['Errors', stats.generationErrors],
                ['Early access', stats.earlyAccess],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg border p-3">
                  <div className="text-xs text-muted-foreground">{label}</div>
                  <div className="text-2xl font-semibold">{value}</div>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Tabs defaultValue="users">
        <TabsList>
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="preview">Fixtures</TabsTrigger>
          <TabsTrigger value="distribute">Distribute</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Everyone&apos;s Rewind</CardTitle>
              <CardDescription>
                Active users, including people who have not opened Rewind yet. Preview generates a stable snapshot.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {(['all', 'personal', 'community', 'pending', 'error'] as const).map((m) => (
                  <Button
                    key={m}
                    size="sm"
                    variant={modeFilter === m ? 'default' : 'outline'}
                    onClick={() => setModeFilter(m)}
                  >
                    {m}
                  </Button>
                ))}
                <Input
                  className="max-w-xs"
                  placeholder="Search name / email / username"
                  value={queryDraft}
                  onChange={(e) => setQueryDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setQuery(queryDraft.trim());
                  }}
                />
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setQuery(queryDraft.trim())}>
                  Search
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void refresh()}>
                  <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
                </Button>
                <Button size="sm" disabled={busy} onClick={() => void generatePage()}>
                  Generate missing on page
                </Button>
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {totalUsers.toLocaleString()} users · page {page} / {totalPages}
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={busy || page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    <ChevronLeft className="h-3.5 w-3.5" /> Prev
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy || page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                    Next <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <div className="rounded-md border overflow-auto max-h-[520px]">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>User</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Opened</TableHead>
                      <TableHead>Delivery</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {users.map((row) => (
                      <TableRow key={row.user_id}>
                        <TableCell>
                          <div className="font-medium">{userLabel(row)}</div>
                          <div className="text-xs text-muted-foreground">{row.user?.email}</div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{row.mode || (row.has_snapshot ? '—' : 'unknown')}</Badge>
                        </TableCell>
                        <TableCell>
                          {row.has_snapshot ? 'ready' : row.generation_status}
                          {row.generation_error ? (
                            <div className="text-xs text-destructive flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" /> {row.generation_error.slice(0, 80)}
                            </div>
                          ) : null}
                          {row.personality_label ? (
                            <div className="text-xs text-muted-foreground">{row.personality_label}</div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-xs">
                          {row.first_opened_at ? new Date(row.first_opened_at).toLocaleString() : '—'}
                          {row.completed_at ? (
                            <div>Done {new Date(row.completed_at).toLocaleString()}</div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-xs">
                          {row.email_sent_at ? 'Email ✓' : 'Email —'}
                          <br />
                          {row.notification_sent_at ? 'Notif ✓' : 'Notif —'}
                        </TableCell>
                        <TableCell className="space-x-1 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || previewLoading}
                            onClick={() => void loadPreview(row, false)}
                          >
                            Preview
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy || previewLoading}
                            onClick={() => void loadPreview(row, true)}
                          >
                            Regen
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {!users.length ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center text-muted-foreground">
                          No users matched this filter.
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="preview" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Fixtures & tools</CardTitle>
              <CardDescription>Representative decks without touching production messaging.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={() => void run('Personal fixture', async () => {
                  const data = await adminRewind('preview_fixture', { kind: 'personal' });
                  setPreviewSlides(data.slides as Slide[]);
                  setPreviewMode('personal');
                  setPreviewQuiz([]);
                  setPreviewMeta('Fixture · personal');
                  setPreviewUserId(null);
                  setPreviewOpen(true);
                  return { slides: data.slides?.length };
                })}
              >
                Preview personal fixture
              </Button>
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => void run('Community fixture', async () => {
                  const data = await adminRewind('preview_fixture', { kind: 'community' });
                  setPreviewSlides(data.slides as Slide[]);
                  setPreviewMode('community');
                  setPreviewQuiz([0, 0, 0, 0]);
                  setPreviewMeta('Fixture · community');
                  setPreviewUserId(null);
                  setPreviewOpen(true);
                  return { slides: data.slides?.length };
                })}
              >
                Preview community fixture
              </Button>
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => void run('Community snapshot refresh', () => adminRewind('refresh_community'))}
              >
                Refresh community snapshot
              </Button>
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => void run('Grant Lauren early access', () =>
                  adminRewind('grant_early_access', { email: 'pesceelauren@gmail.com', note: 'admin panel' }))}
              >
                Grant Lauren early access
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="distribute" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Test sends only until approved</CardTitle>
              <CardDescription>
                Public mass send buttons stay blocked until “Approve public distribution” is on.
                Delivery is idempotent per user.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="test-email">Test email</Label>
                  <Input id="test-email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} className="w-72" />
                </div>
                <Button
                  disabled={busy}
                  onClick={() => void run('Test email', () => adminRewind('send_test_email', { email: testEmail }))}
                >
                  <Send className="mr-1 h-3.5 w-3.5" /> Send test email
                </Button>
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() => void run('Test notification', () => adminRewind('send_test_notification', {}))}
                >
                  Send test in-app notification
                </Button>
              </div>

              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 space-y-3">
                <p className="text-sm font-medium">Public distribution (disabled until approved)</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={busy || !settings?.public_distribution_approved}
                    variant="destructive"
                    onClick={() => {
                      if (!window.confirm('Send the Rewind announcement email to all eligible subscribers? This cannot be undone for those recipients.')) return;
                      void run('Public emails', () => adminRewind('send_announcement_emails'));
                    }}
                  >
                    Send announcement emails
                  </Button>
                  <Button
                    disabled={busy || !settings?.public_distribution_approved}
                    variant="destructive"
                    onClick={() => {
                      if (!window.confirm('Send in-app notifications to all active users? Idempotent per user.')) return;
                      void run('Public notifications', () => adminRewind('send_announcement_notifications'));
                    }}
                  >
                    Send announcement notifications
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-[440px] sm:max-w-[920px] max-h-[94vh] overflow-hidden flex flex-col gap-3 p-4 sm:p-5">
          <DialogHeader className="space-y-1">
            <DialogTitle>Rewind preview</DialogTitle>
            <DialogDescription>{previewMeta || 'Loading…'}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={previewLoading || previewIndex <= 0}
              onClick={() => void stepPreview(-1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev user
            </Button>
            <div className="text-xs text-muted-foreground">
              {previewIndex >= 0 ? `${previewIndex + 1} / ${users.length} on this page` : 'Fixture'}
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={previewLoading || previewIndex < 0 || previewIndex >= users.length - 1}
              onClick={() => void stepPreview(1)}
            >
              Next user <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            {previewUserId ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={previewLoading}
                onClick={() => {
                  const row = users.find((u) => u.user_id === previewUserId);
                  if (row) void loadPreview(row, true);
                }}
              >
                Regenerate
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              disabled={!previewSlides?.length}
              onClick={() => setShowSlideData((v) => !v)}
            >
              {showSlideData ? 'Hide slide data' : 'Show slide data'}
            </Button>
          </div>

          <div className="flex-1 min-h-0 overflow-auto">
            {previewLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-16 justify-center">
                <Loader2 className="h-4 w-4 animate-spin" /> Building Rewind…
              </div>
            ) : previewSlides?.length === 10 ? (
              <div className={`grid gap-4 ${showSlideData ? 'lg:grid-cols-[390px_minmax(0,1fr)]' : 'justify-center'}`}>
                <div className="mx-auto w-full max-w-[390px]">
                  <div
                    className="relative mx-auto overflow-hidden rounded-[28px] border border-black/20 shadow-2xl bg-black"
                    style={{ width: 390, height: 780 }}
                  >
                    <RewindStory
                      key={`${previewUserId ?? 'fixture'}-${previewMode}-${previewSlides[0]?.id ?? 'x'}`}
                      slides={previewSlides}
                      mode={previewMode}
                      quizAnswers={previewQuiz}
                      onQuizAnswer={(q, a) => {
                        setPreviewQuiz((prev) => {
                          const next = [...prev];
                          next[q] = a;
                          return next;
                        });
                      }}
                      onClose={() => setPreviewOpen(false)}
                      onShareSummary={async () => undefined}
                      onFinish={() => setPreviewOpen(false)}
                      finishLabel="Done previewing"
                      embedded
                    />
                  </div>
                </div>
                {showSlideData ? (
                  <div className="space-y-3 overflow-auto max-h-[780px] pr-1">
                    {previewSlides.map((slide, i) => (
                      <div key={slide.id || i} className="rounded-lg border p-3 space-y-1">
                        <div className="text-xs uppercase tracking-wide text-muted-foreground">
                          {String(i + 1).padStart(2, '0')} · {slide.id} · {slide.title}
                        </div>
                        <div className="font-semibold">{slide.headline}</div>
                        <p className="text-sm text-muted-foreground">{slide.body}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">
                {previewSlides ? `Expected 10 slides, got ${previewSlides.length}.` : 'No slides loaded.'}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
