/**
 * Three faults read in real replies on 28 Dec: the identity line in front of
 * an answer nobody asked it for, an ordinary word shown as [withheld], and a
 * licence warning on the verb "offer".
 * Run with: node --test tests/chat-reply-quality.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIntroFilter, dropUnaskedIntro, asksAboutPg1, brandedIdentityLine, PG1_IDENTITY_REPLY } from '../lib/identity.mjs';
import { createReplySecretGuard, placeholderSecretNames, SECRET_WITHHELD } from '../lib/secretGuard.mjs';
import { licenceReviewNote } from '../lib/capabilities/offers.mjs';

const RAIN = "Dublin's rain drizzles over the city.";
const streamed = (text, message, size) => { let out = ''; const f = createIntroFilter((t) => { out += t; }, message); for (let i = 0; i < text.length; i += size) f.push(text.slice(i, i + size)); f.flush(); return out; };

test('intro: dropped when the message is not about PG1, whole or streamed in any size', () => {
  for (const line of [brandedIdentityLine(), brandedIdentityLine('1.2.3'), brandedIdentityLine(null)]) {
    for (const ask of ['Write me one line about rain in Dublin', 'Give me three name ideas for a coffee shop', 'Can you write one line about rain?']) {
      assert.equal(dropUnaskedIntro(`${line} ${RAIN}`, ask), RAIN);
      for (const size of [1, 3, 17, 400]) assert.equal(streamed(`${line} ${RAIN}`, ask, size), RAIN, `${size}`);
    }
  }
});

test('intro: kept when asked, when it is the whole reply, and other openings are untouched', () => {
  for (const ask of ['who are you?', 'What are you', 'what can you do for me?', 'introduce yourself', 'are you ChatGPT?', 'what powers you', 'who made you', 'tell me about PG1', "what's your name"]) {
    assert.equal(asksAboutPg1(ask), true, ask);
    assert.equal(streamed(`${PG1_IDENTITY_REPLY} ${RAIN}`, ask, 5), `${PG1_IDENTITY_REPLY} ${RAIN}`);
  }
  for (const text of [PG1_IDENTITY_REPLY, RAIN, "I'm PG1, and here is a list.", "I'm", '', "I'm sorry, no.", 'I’m PG1, an autonomous sort of poem about rain'.repeat(9)]) for (const size of [1, 6, 999]) assert.equal(streamed(text, 'one line about rain', size), text);
});

test('secrets: an ordinary word at the edge of a secret is not hidden; the secret and random edges still are', () => {
  const value = ['Generate', 'zQ81', 'kd02', 'mvPq', '93xT'].join('-'); // made up
  const guard = createReplySecretGuard({ envValues: [{ name: 'X_SECRET', value }], env: {} });
  assert.deepEqual(guard('* Generate images and videos'), { text: '* Generate images and videos', removed: [] });
  assert.ok(!guard(`it is ${value}`).text.includes('zQ81')); 
  assert.ok(guard(`tail ${value.slice(-8)}`).text.includes(SECRET_WITHHELD));
  assert.ok(guard(Buffer.from(value).toString('base64')).text.includes(SECRET_WITHHELD));
  assert.ok(guard([...value].reverse().join('')).text.includes(SECRET_WITHHELD));
});

test('placeholder check: names only, never a value; real keys are left alone', () => {
  const out = placeholderSecretNames([{ name: 'A_SECRET', value: 'Generate a random string' }, { name: 'B_KEY', value: 'your-key-here-please' }, { name: 'C_TOKEN', value: ['k7Zq19', 'xWm20P', 'vLr8Tb3n'].join('') }, { name: 'D_KEY', value: `-----BEGIN ${'PRIVATE'} KEY-----\nabc def\n` }, { name: 'E_KEY', value: ['testosterone', '9f8s7d6f5'].join('') }]);
  assert.deepEqual(out, ['A_SECRET', 'B_KEY']);
});

test('licence note: the verb "offer" is not an offer; a real one still gets the note', () => {
  assert.equal(licenceReviewNote('I can create music and films, generate videos and offer insights.'), '');
  assert.notEqual(licenceReviewNote('## Our offer\n4 video clips with music'), '');
  assert.notEqual(licenceReviewNote('Starter package, $25: 4 video clips'), '');
});
