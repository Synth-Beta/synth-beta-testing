import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw, Send, ShieldOff, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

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
  user: { name?: string; username?: string; email?: string } | null;
};

async function adminRewind(action: string, body: Record<string, unknown> = {}) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Sign in again.');
  // Admin UI is on getsynth.app; Rewind API lives on join (same project, CORS open for API).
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

export default function RewindAdminPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [publicUrl, setPublicUrl] = useState('https://join.getsynth.app/rewind/2026');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [modeFilter, setModeFilter] = useState<'all' | 'personal' | 'community' | 'error'>('all');
  const [query, setQuery] = useState('');
  const [testEmail, setTestEmail] = useState('pesceelauren@gmail.com');
  const [previewSlides, setPreviewSlides] = useState<any[] | null>(null);
  const [previewMeta, setPreviewMeta] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    const data = await adminRewind('get_settings');
    setSettings(data.settings);
    setStats(data.stats);
    if (data.publicUrl) setPublicUrl(data.publicUrl);
    const list = await adminRewind('list_users', { mode: modeFilter, q: query, limit: 75 });
    setUsers(list.users ?? []);
  }, [modeFilter, query]);

  useEffect(() => {
    void refresh().catch((err) => setError(err instanceof Error ? err.message : 'Failed to load'));
  }, [refresh]);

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
            Global release stays off until you enable it. Public emails/notifications stay locked until distribution is approved.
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
          <TabsTrigger value="preview">Preview</TabsTrigger>
          <TabsTrigger value="distribute">Distribute</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Recap users</CardTitle>
              <CardDescription>Filter personal vs community. Regenerate from the preview tab.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {(['all', 'personal', 'community', 'error'] as const).map((m) => (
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
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void refresh()}>
                  <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
                </Button>
              </div>
              <div className="rounded-md border overflow-auto max-h-[420px]">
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
                          <div className="font-medium">{row.user?.name || row.user?.username || '—'}</div>
                          <div className="text-xs text-muted-foreground">{row.user?.email}</div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{row.mode || '—'}</Badge>
                        </TableCell>
                        <TableCell>
                          {row.generation_status}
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
                        <TableCell>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void run('Preview user', async () => {
                              const data = await adminRewind('preview_user', { userId: row.user_id, force: false });
                              setPreviewSlides(data.slides);
                              setPreviewMeta(`${row.user?.email || row.user_id} · ${data.mode} · snapshot=${data.fromSnapshot}`);
                              return { mode: data.mode, slides: data.slides?.length };
                            })}
                          >
                            Preview
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {!users.length ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center text-muted-foreground">
                          No Rewind rows yet. Opening Rewind creates them.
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
              <CardTitle>Fixtures & regenerate</CardTitle>
              <CardDescription>Representative decks without touching production messaging.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={() => void run('Personal fixture', async () => {
                  const data = await adminRewind('preview_fixture', { kind: 'personal' });
                  setPreviewSlides(data.slides);
                  setPreviewMeta('Fixture · personal');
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
                  setPreviewSlides(data.slides);
                  setPreviewMeta('Fixture · community');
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

          {previewSlides ? (
            <Card>
              <CardHeader>
                <CardTitle>Slide preview</CardTitle>
                <CardDescription>{previewMeta} · {previewSlides.length} slides</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 max-h-[480px] overflow-auto">
                {previewSlides.map((slide, i) => (
                  <div key={slide.id || i} className="rounded-lg border p-3">
                    <div className="text-xs uppercase tracking-wide text-muted-foreground">
                      {String(i + 1).padStart(2, '0')} · {slide.id} · {slide.title}
                    </div>
                    <div className="font-semibold text-lg">{slide.headline}</div>
                    <p className="text-sm text-muted-foreground">{slide.body}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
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
    </div>
  );
}
