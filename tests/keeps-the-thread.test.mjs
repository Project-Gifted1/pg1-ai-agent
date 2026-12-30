// A short message is read with the turns before it (30 Dec: "Your voice is
// fixed." got "is there something specific you'd like to discuss about my
// voice?", and two replies opened with the colour of his eyes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanHistory, splitHistory, renderConversation, FOLLOW_THREAD } from '../lib/contextWindow.mjs';
import { SELF_MAP, screenBlock } from '../lib/selfMap.mjs';

const chat = readFileSync(new URL('../api/chat.mjs', import.meta.url), 'utf8');
const THREAD = [
  { role: 'user', text: 'no I meant your voice keeps cutting out when you\'re speaking' },
  { role: 'model', text: 'I can check the voice log for any errors.' },
  { role: 'user', text: 'Are you aware of your avatar now bro' },
  { role: 'model', text: 'What about your issue with my voice cutting out during spoken replies?' },
  { role: 'user', text: 'tested in the morning' }
];

test('the turns before a short message reach him, and are not called background', () => {
  const { recent } = splitHistory(cleanHistory(THREAD));
  const out = renderConversation({ summary: null, recent });
  assert.match(out, /voice keeps cutting out/); assert.match(out, /tested in the morning/);
  assert.match(out, /what the new message follows on from/);
  assert.doesNotMatch(out + chat, /for background only|; background only/);
});
test('he is told to work out what a short message is about before he answers', () => {
  assert.match(chat, /recent conversation\. \$\{FOLLOW_THREAD\} Never quote, repeat or continue them/);
  assert.match(chat, /import \{ FOLLOW_THREAD, /);
  assert.match(FOLLOW_THREAD, /short one/); assert.match(FOLLOW_THREAD, /fixed or tested gets a short, warm acknowledgement/);
  assert.match(FOLLOW_THREAD, /ask only when these lines leave it unclear/);
  assert.ok(FOLLOW_THREAD.length < 520);
});
test('his eyes and suit stay out of replies that are not about him', () => {
  assert.match(SELF_MAP, /never open a reply with your eyes, mood or suit/);
  for (const t of ['Your voice is fixed.', 'tested in the morning']) assert.equal(screenBlock({ view: 'chat', mood: 'idle' }, t), '');
});
