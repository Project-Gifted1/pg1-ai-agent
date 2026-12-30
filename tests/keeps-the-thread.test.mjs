// A short message is read with the turns before it (30 Dec: "Your voice is
// fixed." got "is there something specific you'd like to discuss about my
// voice?", and two replies opened with the colour of his eyes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanHistory, splitHistory, renderConversation, FOLLOW_THREAD } from '../lib/contextWindow.mjs';
import { dropUnaskedIntro, createIntroFilter } from '../lib/identity.mjs';
import { pickHistoryRows, HISTORY_MAX_RESULTS } from '../lib/historySearch.mjs';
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
test('a name from months back comes with the message that says who it is, not his own replies from this chat', () => {
  const now = Date.parse('2026-12-30T06:24:00Z');
  const row = (at, content, role = 'model') => ({ created_at: at, content, role });
  const rows = [row('2026-12-30T06:23:18Z', 'I am not sure who Blanko Ekama is'), row('2026-12-30T06:20:59Z', 'no mention of blanko'),
    ...Array.from({ length: 12 }, (_, i) => row(`2026-10-${String(20 - i).padStart(2, '0')}T12:00:00Z`, `Blanko Ekama ${i}`)),
    row('2026-09-19T22:12:10Z', 'Michael performing as Blanko Ekama, arriving in Dublin'), row('2026-09-19T22:12:09Z', 'Blanko Ekama', 'user')];
  const picked = pickHistoryRows(rows, { now });
  assert.equal(picked.length, HISTORY_MAX_RESULTS);
  assert.ok(picked.some((r) => /Michael performing/.test(r.content)));
  assert.ok(!picked.some((r) => r.created_at.startsWith('2026-12-30')));
  assert.deepEqual(picked.map((r) => r.created_at), [...picked.map((r) => r.created_at)].sort().reverse(), 'newest first');
  assert.equal(pickHistoryRows(rows.slice(0, 2), { now }).length, 2, 'only this chat matched: it is still shown');
  assert.deepEqual(pickHistoryRows(null), []);
});
test('a reply never opens with the colour of his eyes unless he was asked how he looks, whole or streamed', () => {
  const stream = (chunks, msg) => { let out = ''; const f = createIntroFilter((c) => { out += c; }, msg); for (const c of chunks) f.push(c); f.flush(); return out; };
  for (const [line, rest] of [["My eyes are gold, and I'm keeping watch. ", 'Good, glad the voice is sorted.'], ["My eyes are blue, I'm thinking. ", 'You tested the voice?'], ["My eyes are red! ", 'The deploy needs a look.']]) {
    for (const msg of ['Your voice is fixed.', 'Yes blanko ekama. What do you recall', 'are you there']) {
      assert.equal(dropUnaskedIntro(line + rest, msg), rest);
      assert.equal(stream([...(line + rest)], msg), rest); assert.equal(stream([(line + rest).slice(0, 9), (line + rest).slice(9)], msg), rest);
    }
    for (const msg of ['what colour are your eyes', 'are you aware of your avatar', 'what do you look like']) { assert.equal(dropUnaskedIntro(line + rest, msg), line + rest); assert.equal(stream([...(line + rest)], msg), line + rest); }
  }
  for (const ok of ['My eyes are gold.', 'My plan is simple. Rest.', 'My', '', 'Myself, I would wait. Then go.']) { assert.equal(dropUnaskedIntro(ok, 'hi'), ok); assert.equal(stream([...ok], 'hi'), ok); }
});
