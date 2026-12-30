// Rooms behind the City's lit windows (kingdom-world.js roomsFor).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../public/kingdom/kingdom-world.js', import.meta.url), 'utf8');
const roomsFor = new Function(`return ${/export const roomsFor = (.*);/.exec(src)[1]}`)();
test('each device gets the rooms it can draw: slow phones keep the plain light', () => {
  assert.equal(roomsFor({ tier: 'legacy', coarse: true }), 'flat'); assert.equal(roomsFor({ tier: 'legacy', coarse: false }), 'flat');
  assert.equal(roomsFor({ tier: 'phone', coarse: true }), 'flat'); assert.equal(roomsFor({ tier: 'balanced', coarse: true }), 'panes');
  assert.equal(roomsFor({ tier: 'cinematic', coarse: true }), 'full'); assert.equal(roomsFor({ tier: 'balanced', coarse: false }), 'full');
});
test('the three kinds are separate programs, and only the full one traces a room', () => {
  assert.match(src, /pg1-facade-v4-[^`]*-\$\{rooms\}/);
  assert.match(src, /#if defined\(PG1_ROOMS\)[\s\S]*#elif defined\(PG1_PANES\)[\s\S]*#endif/);
  assert.ok(!src.includes('PG1_INTERIOR'));
});
