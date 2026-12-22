#!/usr/bin/env node
// llm-scorer.mjs — scores narrative drafts that were produced by a REAL model (Copilot, Claude, ...) against
// the engine-owned facts. This is the real-model track of the eval; it is separate from the offline suite and is
// never mixed into CI pass rates.
//
// How to collect samples (no API key needed):
//   1. Open the demo, run a scenario, tab "LLM draft", "Copy LLM prompt".
//   2. Paste the prompt into the approved model; copy the draft it returns.
//   3. Append one JSON line to eval/llm-samples.jsonl:
//        {"client":"northwind","scenario":"risk_off","custom":null,"model":"copilot-<name>","date":"2026-12-21","source":"llm","draft":"..."}
//   4. node eval/llm-scorer.mjs eval/llm-samples.jsonl
//
// "source":"hand-written-example" lines are demonstration fixtures; they are reported separately and excluded
// from the real-model pass rate.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, '..', 'demo', 'src');
const u = f => pathToFileURL(join(SRC, f)).href;
const D = await import(u('data.js'));
const E = await import(u('engine.js'));
const N = await import(u('narrative.js'));

const file = process.argv[2] || join(here, 'llm-samples.jsonl');
if (!existsSync(file)) { console.error(`No sample file at ${file}`); process.exit(2); }
const lines = readFileSync(file, 'utf8').split('\n').filter(l => l.trim()).map((l, i) => { try { return JSON.parse(l); } catch { throw new Error(`Line ${i + 1} is not valid JSON`); } });

function factsFor(s) {
  const client = D.SYNTHETIC_CLIENTS.find(c => c.id === s.client);
  if (!client) throw new Error(`Unknown client ${s.client}`);
  const scenario = E.resolveScenario(s.scenario, s.custom || null, D.SYNTHETIC_SCENARIOS);
  const run = E.runScenario({ asOf: D.DEMO_VALUATION_DATE, client: JSON.parse(JSON.stringify(client)), marketData: JSON.parse(JSON.stringify(D.SYNTHETIC_MARKET_DATA)), scenario, user: D.DEMO_USERS.desk });
  return run.facts;
}

const rows = lines.map((s, i) => {
  const v = N.validateNarrative(s.draft, factsFor(s));
  return { n: i + 1, source: s.source || 'llm', model: s.model || '?', client: s.client, scenario: s.scenario, status: v.status, reasons: v.reasons.map(r => r.code + (r.tokens ? `(${r.tokens.join(' ')})` : r.phrases ? `(${r.phrases.join('; ')})` : '')), words: v.stats.words, numbers: v.stats.numbersFound };
});

const sum = set => {
  const n = set.length; const pass = set.filter(r => r.status === 'PASS').length;
  const hist = {};
  for (const r of set) for (const reason of r.reasons) { const code = reason.split('(')[0]; hist[code] = (hist[code] || 0) + 1; }
  return { samples: n, pass, passRate: n ? +(pass / n).toFixed(3) : null, reasonHistogram: hist, avgWords: n ? +(set.reduce((s, r) => s + r.words, 0) / n).toFixed(1) : null };
};

const real = rows.filter(r => r.source === 'llm');
const fixtures = rows.filter(r => r.source !== 'llm');
const report = { ranAt: new Date().toISOString(), file, realModel: sum(real), fixtures: sum(fixtures), rows };

console.log(`\nLLM narrative scoring — ${file}`);
for (const r of rows) console.log(`${String(r.n).padStart(3)}  ${r.source.padEnd(22)} ${r.model.padEnd(16)} ${r.client.padEnd(11)} ${r.scenario.padEnd(17)} ${r.status.padEnd(8)} ${String(r.words).padStart(3)}w ${r.reasons.join(', ')}`);
console.log(`\nREAL-MODEL samples: ${report.realModel.samples}  pass rate: ${report.realModel.passRate === null ? 'NOT RUN' : report.realModel.passRate}  reasons: ${JSON.stringify(report.realModel.reasonHistogram)}`);
console.log(`FIXTURES (hand-written examples, not model output): ${report.fixtures.samples}  pass: ${report.fixtures.pass}  reasons: ${JSON.stringify(report.fixtures.reasonHistogram)}`);
if (!real.length) console.log('\nNo real-model samples yet. The ledger row for this track stays NOT RUN until you add some.');

mkdirSync(join(here, 'results'), { recursive: true });
writeFileSync(join(here, 'results', 'llm-narrative-latest.json'), JSON.stringify(report, null, 2));
