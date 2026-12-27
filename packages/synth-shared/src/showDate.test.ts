import assert from 'node:assert/strict';
import { test } from 'node:test';
import { showDate, showYmd } from './showDate.ts';
import { showTimeToIso } from '../../../scripts/sync-helpers.mjs';

const zones = ['America/New_York', 'America/Los_Angeles', 'UTC', 'Asia/Tokyo'];
const inZone = (tz: string, run: () => void) => {
  const before = process.env.TZ;
  process.env.TZ = tz;
  try {
    run();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
};
const clock = (d: Date | null) => d && `${d.getHours()}:${d.getMinutes()}`;

test('the sync saves the same show time on every machine, and every device reads it back', () => {
  for (const sync of zones) {
    let summer = '';
    let winter = '';
    let doors = '';
    inZone(sync, () => {
      winter = showTimeToIso('2027-03-05T19:00:00')!;
      summer = showTimeToIso('2027-07-05T22:30:00')!;
      doors = showTimeToIso('2027-03-05T18:00')!;
    });
    assert.equal(winter, '2027-03-06T00:00:00.000Z', sync);
    assert.equal(summer, '2027-07-06T02:30:00.000Z', sync);
    assert.equal(doors, '2027-03-05T23:00:00.000Z', sync);
    for (const device of zones) {
      inZone(device, () => {
        assert.equal(showYmd(winter), '2027-03-05', device);
        assert.equal(clock(showDate(winter)), '19:0', device);
        assert.equal(showYmd(summer), '2027-07-05', device);
        assert.equal(clock(showDate(summer)), '22:30', device);
      });
    }
  }
});

test('times that already carry a zone are kept exactly', () => {
  assert.equal(showTimeToIso('2027-03-05T19:00:00Z'), '2027-03-05T19:00:00.000Z');
  assert.equal(showTimeToIso('2027-03-05T19:00:00-08:00'), '2027-03-06T03:00:00.000Z');
});

test('a show with only a date stays on that date', () => {
  for (const device of zones) {
    inZone(device, () => {
      assert.equal(showYmd('2027-03-05'), '2027-03-05', device);
      assert.equal(showYmd(showTimeToIso('2027-03-05')), '2027-03-05', device);
    });
  }
});

test('clock changes and midnight', () => {
  assert.equal(showTimeToIso('2027-03-14T01:30:00'), '2027-03-14T06:30:00.000Z');
  assert.equal(showTimeToIso('2027-03-14T19:00:00'), '2027-03-14T23:00:00.000Z');
  assert.equal(showTimeToIso('2027-11-07T19:00:00'), '2027-11-08T00:00:00.000Z');
  assert.equal(showYmd('2027-03-06T05:00:00+00:00'), '2027-03-06');
  assert.equal(showDate('2027-03-06T05:00:00+00:00')!.getHours(), 0);
});

test('missing or broken dates', () => {
  for (const bad of [null, undefined, '', 'soon']) {
    assert.equal(showDate(bad), null);
    assert.equal(showYmd(bad), '');
    assert.equal(showTimeToIso(bad), null);
  }
});
