/**
 * Run: node --experimental-strip-types --test packages/synth-shared/src/onboardingRules.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanUsernameInput, validateOnboardingProfile, normalizeBirthday, isPlaceholderName, isPlaceholderUsername, ageFromBirthday, ageColumnsFromBirthday, ONBOARDING_UNDER_AGE_ERROR } from './onboardingRules.ts';

const now = new Date('2026-10-24T12:00:00Z');
const valid = { name: 'Tej', username: 'tej_p', birthday: '1995-05-01', acquisitionSource: 'Instagram' };

test('valid profile passes with no city, gender, bio or photo', () => {
  assert.deepEqual(validateOnboardingProfile(valid, now), { ok: true, errors: {} });
});

test('name is required', () => {
  const r = validateOnboardingProfile({ ...valid, name: '   ' }, now);
  assert.equal(r.ok, false);
  assert.ok(r.errors.name);
});

test('username must be 3-30 lowercase letters, numbers or _', () => {
  assert.ok(validateOnboardingProfile({ ...valid, username: 'ab' }, now).errors.username);
  assert.ok(validateOnboardingProfile({ ...valid, username: 'Bad Name!' }, now).errors.username);
  assert.ok(validateOnboardingProfile({ ...valid, username: 'a'.repeat(31) }, now).errors.username);
  assert.equal(validateOnboardingProfile({ ...valid, username: 'ok_name_1' }, now).errors.username, undefined);
  // The live database refuses these, so the form must too (db-tests checks both agree).
  for (const username of ['ok.name', '_name', 'name_']) {
    assert.ok(validateOnboardingProfile({ ...valid, username }, now).errors.username, username);
  }
});

test('typing a username keeps it valid as you go', () => {
  assert.equal(cleanUsernameInput('John.Smith'), 'john_smith');
  assert.equal(cleanUsernameInput('__John!'), 'john');
  assert.equal(cleanUsernameInput('john_'), 'john_');
  assert.equal(cleanUsernameInput('a'.repeat(40)).length, 30);
});

test('birthday required, valid date, 13+ and believable', () => {
  assert.ok(validateOnboardingProfile({ ...valid, birthday: '' }, now).errors.birthday);
  assert.ok(validateOnboardingProfile({ ...valid, birthday: 'nope' }, now).errors.birthday);
  assert.ok(validateOnboardingProfile({ ...valid, birthday: '2016-01-01' }, now).errors.birthday);
  assert.ok(validateOnboardingProfile({ ...valid, birthday: '1890-01-01' }, now).errors.birthday);
  assert.equal(validateOnboardingProfile({ ...valid, birthday: '2013-10-24' }, now).errors.birthday, undefined);
});

test('how did you hear is required', () => {
  assert.ok(validateOnboardingProfile({ ...valid, acquisitionSource: null }, now).errors.acquisitionSource);
});

test('bio is optional but capped at 120', () => {
  assert.equal(validateOnboardingProfile({ ...valid, bio: '' }, now).ok, true);
  assert.ok(validateOnboardingProfile({ ...valid, bio: 'x'.repeat(121) }, now).errors.bio);
});

test('birthday accepts common typed formats and normalizes to YYYY-MM-DD', () => {
  assert.equal(normalizeBirthday('2000-1-5'), '2000-01-05');
  assert.equal(normalizeBirthday('2000/01/05'), '2000-01-05');
  assert.equal(normalizeBirthday('01/05/2000'), '2000-01-05');
  assert.equal(normalizeBirthday(' 1995-05-01 '), '1995-05-01');
  assert.equal(normalizeBirthday('garbage'), 'garbage');
  assert.equal(validateOnboardingProfile({ ...valid, birthday: '1995/5/1' }, now).ok, true);
  assert.equal(validateOnboardingProfile({ ...valid, birthday: '05/01/1995' }, now).ok, true);
});

test('isPlaceholderName treats signup-trigger seeds as blank', () => {
  assert.equal(isPlaceholderName(''), true);
  assert.equal(isPlaceholderName(null), true);
  assert.equal(isPlaceholderName('Synth User'), true);
  assert.equal(isPlaceholderName('tejpatel1510', 'tejpatel1510@gmail.com'), true);
  assert.equal(isPlaceholderName('Tej Patel', 'tejpatel1510@gmail.com'), false);
  assert.equal(isPlaceholderName('Tej'), false);
});

test('isPlaceholderUsername treats signup-trigger usernames as blank', () => {
  assert.equal(isPlaceholderUsername(null), true);
  assert.equal(isPlaceholderUsername('user_1a2b3c4d'), true);
  assert.equal(isPlaceholderUsername('44zjpry9tb', '44zjpry9tb@privaterelay.appleid.com'), true);
  assert.equal(isPlaceholderUsername('samaracastro', '44zjpry9tb@privaterelay.appleid.com'), false);
  assert.equal(isPlaceholderUsername('tejpatel1510', 'tejpatel1510@gmail.com'), false);
});

test('age uses the local calendar day, so the 13th birthday counts on the day itself', () => {
  // Local dates (not UTC): 11:30pm the night before, and 12:05am / 11:59pm on the day.
  const eve = new Date(2026, 11, 20, 23, 30);
  const dayStart = new Date(2026, 11, 21, 0, 5);
  const dayEnd = new Date(2026, 11, 21, 23, 59);
  assert.equal(ageFromBirthday('2013-12-21', eve), 12);
  assert.equal(ageFromBirthday('2013-12-21', dayStart), 13);
  assert.equal(ageFromBirthday('2013-12-21', dayEnd), 13);
  assert.equal(validateOnboardingProfile({ ...valid, birthday: '2013-12-21' }, eve).errors.birthday, ONBOARDING_UNDER_AGE_ERROR);
  assert.equal(validateOnboardingProfile({ ...valid, birthday: '2013-12-21' }, dayStart).errors.birthday, undefined);
  assert.equal(ageFromBirthday('2013-02-30', dayStart), null);
  assert.equal(ageFromBirthday('12/21/2013', dayStart), 13);
  // Leap-day birthday: not 13 until March 1 in non-leap years.
  assert.equal(ageFromBirthday('2012-02-29', new Date(2025, 1, 28)), 12);
  assert.equal(ageFromBirthday('2012-02-29', new Date(2025, 2, 1)), 13);
});

test('age columns are the same on web and iOS: self-declared, minors protected', () => {
  const now = new Date(2026, 11, 21, 12);
  assert.deepEqual(ageColumnsFromBirthday('1995-05-01', now), { age_verified: false, is_minor: false });
  assert.deepEqual(ageColumnsFromBirthday('2010-01-01', now), { age_verified: false, is_minor: true, parental_controls_enabled: true, dm_restricted: true });
  // Turns 18 today: adult.
  assert.equal(ageColumnsFromBirthday('2008-12-21', now).is_minor, false);
  assert.equal(ageColumnsFromBirthday('2008-12-22', now).is_minor, true);
});

test('reserved usernames are refused on both platforms', () => {
  for (const username of ['admin', 'support', 'official']) {
    assert.equal(validateOnboardingProfile({ ...valid, username }).errors.username, 'This username is reserved and cannot be used');
  }
  assert.equal(validateOnboardingProfile({ ...valid, username: 'admin_fan' }).errors.username, undefined);
});
