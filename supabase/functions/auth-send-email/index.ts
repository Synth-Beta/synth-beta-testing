/**
 * Supabase Auth Send Email Hook.
 *
 * Dashboard → Authentication → Hooks → Send Email
 *   URL: https://<project-ref>.supabase.co/functions/v1/auth-send-email
 *   Deploy: supabase functions deploy auth-send-email --no-verify-jwt
 * Secrets: SEND_EMAIL_HOOK_SECRET, BREVO_API_KEY, (auto) SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *
 * Signup/invite uses the approved synth-welcome.html with Lauren (@lauren) avatar +
 * profile deep link substituted at send time. Confirmation tokens are preserved.
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

const WELCOME_PLACEHOLDER_AVATAR = "__SYNTH_LAUREN_AVATAR_URL__";
const WELCOME_PLACEHOLDER_PROFILE = "__SYNTH_LAUREN_PROFILE_URL__";
const WELCOME_LAUREN_USERNAME = "lauren";
const WELCOME_EMAIL_SUBJECT = "Welcome to Synth";
const LAUREN_INITIALS_FALLBACK_URL =
  "https://getsynth.app/email-assets/lauren-pesce-initials.png";
const JOIN_SYNTH_ORIGIN = "https://join.getsynth.app";
const BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email";
const AUTH_SENDER = { name: "Synth", email: "synth.no.reply@getsynth.app" };

type EmailData = {
  token?: string;
  token_hash?: string;
  redirect_to?: string;
  email_action_type?: string;
  site_url?: string;
  token_new?: string;
  token_hash_new?: string;
};

type HookUser = {
  email?: string;
  new_email?: string;
};

const escapeHtml = (value: string) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const isPublicHttpUrl = (value: string | null | undefined): value is string => {
  if (!value) return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const buildLaurenProfileUrl = (username = WELCOME_LAUREN_USERNAME) =>
  `${JOIN_SYNTH_ORIGIN}/u/${encodeURIComponent(
    username.trim().toLowerCase().replace(/^@+/, ""),
  )}`;

const assertNoPlaceholders = (html: string) => {
  if (
    html.includes(WELCOME_PLACEHOLDER_AVATAR) ||
    html.includes(WELCOME_PLACEHOLDER_PROFILE) ||
    /__SYNTH_[A-Z0-9_]+__/.test(html) ||
    html.includes("{{ .") ||
    html.includes("{{.")
  ) {
    throw new Error("Welcome email still contains unresolved placeholders.");
  }
};

const loadWelcomeTemplate = async () => {
  const url = new URL("./synth-welcome.html", import.meta.url);
  return await Deno.readTextFile(url);
};

const buildConfirmationUrl = (
  supabaseUrl: string,
  emailData: EmailData,
  tokenHash?: string,
) => {
  const hash = (tokenHash || emailData.token_hash || "").trim();
  const type = (emailData.email_action_type || "signup").trim();
  const redirectTo = (emailData.redirect_to || "").trim() || `${JOIN_SYNTH_ORIGIN}/`;
  if (!hash) throw new Error("Missing confirmation token_hash.");
  const params = new URLSearchParams({
    token: hash,
    type,
    redirect_to: redirectTo,
  });
  return `${supabaseUrl.replace(/\/+$/, "")}/auth/v1/verify?${params.toString()}`;
};

const renderWelcome = (
  templateHtml: string,
  confirmationUrl: string,
  recipientEmail: string,
  profileUrl: string,
  avatarUrl: string,
) => {
  let html = templateHtml;
  html = html.split(WELCOME_PLACEHOLDER_PROFILE).join(profileUrl);
  html = html.split(WELCOME_PLACEHOLDER_AVATAR).join(avatarUrl);
  html = html.split("{{ .ConfirmationURL }}").join(confirmationUrl);
  html = html.split("{{ .Email }}").join(recipientEmail);
  assertNoPlaceholders(html);
  return html;
};

const simpleAuthEmail = (opts: {
  title: string;
  body: string;
  ctaLabel: string;
  confirmationUrl: string;
  email: string;
}) => {
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#171717;">
<table role="presentation" width="100%"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" style="max-width:600px;width:100%;background:#fff;border-radius:12px;">
<tr><td style="padding:28px 32px;">
<div style="font-size:22px;font-weight:800;margin-bottom:12px;">${escapeHtml(opts.title)}</div>
<p style="font-size:16px;line-height:1.55;color:#414550;">${escapeHtml(opts.body)}</p>
<p style="margin:24px 0;"><a href="${escapeHtml(opts.confirmationUrl)}" style="display:inline-block;background:#d42185;color:#fff;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:999px;">${escapeHtml(opts.ctaLabel)}</a></p>
<p style="font-size:13px;color:#7a7f89;">Sent to ${escapeHtml(opts.email)}. If this wasn't you, ignore this email.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject: opts.title, html };
};

const sendBrevo = async (apiKey: string, message: {
  to: string;
  subject: string;
  html: string;
  deliveryKey: string;
}) => {
  const response = await fetch(BREVO_SEND_URL, {
    method: "POST",
    headers: {
      "api-key": apiKey,
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: AUTH_SENDER,
      to: [{ email: message.to }],
      subject: message.subject,
      htmlContent: message.html,
      tags: ["synth-auth"],
      headers: { "X-Mailin-custom": message.deliveryKey },
    }),
  });
  const body = await response.json().catch(() => ({})) as { messageId?: string; message?: string };
  if (response.status !== 201 || !body.messageId) {
    throw new Error(body.message || `Brevo rejected auth email (${response.status}).`);
  }
  return body.messageId;
};

serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("not allowed", { status: 400 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const brevoKey = Deno.env.get("BREVO_API_KEY") ?? "";
  const hookSecretRaw = Deno.env.get("SEND_EMAIL_HOOK_SECRET") ?? "";

  if (!supabaseUrl || !serviceKey || !brevoKey || !hookSecretRaw) {
    return new Response(
      JSON.stringify({ error: { message: "Auth send-email hook is not configured." } }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const payload = await req.text();
  const headers = Object.fromEntries(req.headers);
  const hookSecret = hookSecretRaw.replace("v1,whsec_", "").replace("whsec_", "");

  let user: HookUser;
  let email_data: EmailData;
  try {
    const wh = new Webhook(hookSecret);
    const verified = wh.verify(payload, headers) as { user: HookUser; email_data: EmailData };
    user = verified.user;
    email_data = verified.email_data;
  } catch (error) {
    return new Response(
      JSON.stringify({
        error: {
          http_code: 401,
          message: error instanceof Error ? error.message : "Unauthorized",
        },
      }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }

  try {
    const to = String(user.email || "").trim().toLowerCase();
    if (!to.includes("@")) throw new Error("Hook payload missing user.email.");
    const action = String(email_data.email_action_type || "signup");

    let subject = WELCOME_EMAIL_SUBJECT;
    let html = "";
    let deliveryKey = `auth:${action}:${to}:${(email_data.token_hash || "").slice(0, 12)}`;

    if (action === "signup" || action === "invite") {
      const db = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await db
        .from("users")
        .select("user_id, username, avatar_url")
        .eq("username", WELCOME_LAUREN_USERNAME)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data?.user_id) throw new Error("Missing users.username = lauren for welcome email.");

      const profileUrl = buildLaurenProfileUrl(String(data.username || WELCOME_LAUREN_USERNAME));
      const avatarUrl = isPublicHttpUrl(data.avatar_url)
        ? String(data.avatar_url).trim()
        : LAUREN_INITIALS_FALLBACK_URL;
      const confirmationUrl = buildConfirmationUrl(supabaseUrl, email_data);
      html = renderWelcome(
        await loadWelcomeTemplate(),
        confirmationUrl,
        to,
        profileUrl,
        avatarUrl,
      );
      subject = WELCOME_EMAIL_SUBJECT;
    } else if (action === "reauthentication") {
      const token = String(email_data.token || "").trim();
      subject = "Your Synth verification code";
      html = `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;padding:24px;">
<p style="font-size:18px;font-weight:700;">Your Synth verification code</p>
<p style="font-size:32px;font-weight:800;letter-spacing:4px;">${escapeHtml(token)}</p>
<p style="color:#7a7f89;font-size:13px;">Sent to ${escapeHtml(to)}.</p>
</body></html>`;
      deliveryKey = `auth:reauth:${to}:${token.slice(0, 6)}`;
    } else {
      const confirmationUrl = buildConfirmationUrl(supabaseUrl, email_data);
      const copy =
        action === "recovery"
          ? {
            title: "Reset your Synth password",
            body: "We received a request to reset your password. Tap below to choose a new one.",
            ctaLabel: "Reset password",
          }
          : action === "magiclink"
          ? {
            title: "Sign in to Synth",
            body: "Use this one-time link to sign in. It expires shortly.",
            ctaLabel: "Sign in",
          }
          : action === "email_change"
          ? {
            title: "Confirm your new email",
            body: "Confirm this address to finish updating your Synth account email.",
            ctaLabel: "Confirm email",
          }
          : {
            title: "Synth account notice",
            body: "Continue in Synth using the button below.",
            ctaLabel: "Continue",
          };
      const rendered = simpleAuthEmail({ ...copy, confirmationUrl, email: to });
      subject = rendered.subject;
      html = rendered.html;
    }

    await sendBrevo(brevoKey, { to, subject, html, deliveryKey });
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to send auth email.";
    console.error("[auth-send-email]", message);
    return new Response(
      JSON.stringify({ error: { http_code: 500, message } }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
});
