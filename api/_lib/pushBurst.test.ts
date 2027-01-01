import assert from 'node:assert/strict';
import test from 'node:test';
import { burstCountFor } from './pushBurst.ts';

const chat = (id: string) => ({ type: 'chat_message', data: { chat_id: id } });
const like = { type: 'review_liked', data: { review_id: 'r1' } };

test('a busy chat does not hold back the first message from someone else', () => {
  assert.equal(burstCountFor(chat('sam'), [chat('pat'), chat('pat')]), 0);
});

test('a busy chat is still limited by its own pushes', () => {
  assert.equal(burstCountFor(chat('pat'), [chat('pat'), chat('pat'), like]), 2);
});

test('other alerts are limited together, and not by chats', () => {
  assert.equal(burstCountFor({ type: 'friend_request', data: null }, [chat('pat'), chat('pat'), like]), 1);
});
