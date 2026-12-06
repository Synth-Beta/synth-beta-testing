import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LAUREN_INITIALS_FALLBACK_URL,
  WELCOME_PLACEHOLDER_AVATAR,
  WELCOME_PLACEHOLDER_PROFILE,
  assertNoWelcomePlaceholders,
  buildLaurenProfileUrl,
  isPublicHttpUrl,
  renderWelcomeEmailHtml,
  resolveAvatarUrlForEmail,
} from './welcomeEmail.ts';

test('profile URL is join.getsynth.app/u/lauren', () => {
  assert.equal(buildLaurenProfileUrl('lauren'), 'https://join.getsynth.app/u/lauren');
  assert.equal(buildLaurenProfileUrl('@Lauren'), 'https://join.getsynth.app/u/lauren');
});

test('avatar uses public URL or initials fallback', () => {
  assert.equal(
    resolveAvatarUrlForEmail('https://example.com/a.png'),
    'https://example.com/a.png',
  );
  assert.equal(resolveAvatarUrlForEmail(null), LAUREN_INITIALS_FALLBACK_URL);
  assert.equal(resolveAvatarUrlForEmail(''), LAUREN_INITIALS_FALLBACK_URL);
  assert.equal(isPublicHttpUrl('not-a-url'), false);
});

test('render replaces placeholders and confirmation tokens', () => {
  const template = `<a href="${WELCOME_PLACEHOLDER_PROFILE}"><img src="${WELCOME_PLACEHOLDER_AVATAR}" /></a>
<a href="{{ .ConfirmationURL }}">Confirm</a>
<strong>{{ .Email }}</strong>`;
  const html = renderWelcomeEmailHtml({
    templateHtml: template,
    confirmationUrl: 'https://example.supabase.co/auth/v1/verify?token=abc&type=signup',
    recipientEmail: 'new@example.com',
    lauren: {
      profileUrl: 'https://join.getsynth.app/u/lauren',
      avatarUrlForEmail: 'https://cdn.example/lauren.png',
    },
  });
  assert.match(html, /join\.getsynth\.app\/u\/lauren/);
  assert.match(html, /cdn\.example\/lauren\.png/);
  assert.match(html, /token=abc/);
  assert.match(html, /new@example\.com/);
  assert.doesNotMatch(html, /__SYNTH_/);
  assert.doesNotMatch(html, /\{\{\s*\./);
});

test('assertNoWelcomePlaceholders throws when leftovers remain', () => {
  assert.throws(() => assertNoWelcomePlaceholders(`x ${WELCOME_PLACEHOLDER_AVATAR} y`));
});
