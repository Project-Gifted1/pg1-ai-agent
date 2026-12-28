// The process a prototype runs in (lib/prototypes/run.mjs starts it with an
// empty environment, no file access outside lib/ and no way to start
// anything). One JSON message in on stdin, one JSON answer out.
import { createGet } from './run.mjs';

let raw = ''; for await (const d of process.stdin) raw += d;
const { name, mode, input, listPath } = JSON.parse(raw);
const answer = (v) => { process.stdout.write(JSON.stringify(v), () => process.exit(0)); };
try {
  // listPath: a test's own list. The app never sends one.
  const { PROTOTYPES } = await import(listPath || './index.mjs');
  const mod = await PROTOTYPES[name]();
  if (mode === 'describe') answer({ summary: String(mod.meta.summary), example: (mod.meta.examples[0] || {}).input });
  else answer(await mod.run(input, { get: createGet({ hosts: mod.meta.hosts || [] }) }));
} catch (e) { answer({ failed: true }); }
