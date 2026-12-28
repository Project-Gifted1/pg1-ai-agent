// The lab's test job: what a prototype's tests said, for the next try. Reads
// a TAP log, writes { passed: false, summary }: each failed test with its
// message, 3,000 characters at most. The output is data written by code
// under test: it is only ever shown to an engine as such, or to the operator.
import { readFileSync, writeFileSync } from 'node:fs';

export function failureSummary(log) {
  const lines = String(log || '').split('\n'); const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*not ok \d+ - (.*)$/.exec(lines[i]); if (!m) continue;
    let msg = '';
    for (let j = i + 1; j < Math.min(i + 40, lines.length); j++) {
      if (/^\s*not ok |^\s*ok \d/.test(lines[j])) break;
      const e = /^(\s*)error:\s*(.*)$/.exec(lines[j]); if (!e) continue;
      if (/^[|>]-?$/.test(e[2].trim())) { const body = []; for (let k = j + 1; k < Math.min(j + 14, lines.length) && (lines[k].trim() === '' || lines[k].search(/\S/) > e[1].length); k++) body.push(lines[k].trim()); msg = body.filter(Boolean).join(' '); } else msg = e[2].replace(/^['"]|['"]$/g, '');
      break;
    }
    if (/^\d+ subtests? failed$/.test(msg)) continue;
    out.push(`- ${m[1].trim()}: ${msg || 'failed'}`.slice(0, 700));
  }
  return (out.join('\n') || `the tests stopped: ${lines.filter((l) => /Error/.test(l)).slice(0, 4).join(' ').trim() || 'no result'}`).slice(0, 3000);
}
if (import.meta.url === `file://${process.argv[1]}`) writeFileSync(process.argv[3], JSON.stringify({ passed: false, summary: failureSummary(readFileSync(process.argv[2], 'utf8')) }));
