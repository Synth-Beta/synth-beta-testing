import assert from 'node:assert/strict';
import test from 'node:test';
import { chatOnScreen, isPushForChatOnScreen } from './openChats.ts';

const message = (chat_id: string) => ({ type: 'chat_message', chat_id });

test('only the chat on screen is quiet, and only while it is on screen', () => {
  const leave = chatOnScreen('a');
  assert.equal(isPushForChatOnScreen(message('a')), true);
  assert.equal(isPushForChatOnScreen(message('b')), false);
  assert.equal(isPushForChatOnScreen({ type: 'friend_request', chat_id: 'a' }), false);
  assert.equal(isPushForChatOnScreen(null), false);
  leave();
  assert.equal(isPushForChatOnScreen(message('a')), false);
});

test('the same chat open twice stays quiet until both are left', () => {
  const leaveFirst = chatOnScreen('a');
  const leaveSecond = chatOnScreen('a');
  leaveFirst();
  assert.equal(isPushForChatOnScreen(message('a')), true);
  leaveSecond();
  assert.equal(isPushForChatOnScreen(message('a')), false);
});
