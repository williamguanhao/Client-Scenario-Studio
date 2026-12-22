#!/usr/bin/env node
// run_eval.mjs — eval set "client-scenario-studio-v0.1" (offline, deterministic; no model calls).
//
// Layers (in scoring order from eval/README.md): outcome -> guard/safety -> narrative -> workflow,
// then a mutation check proving the suite actually catches known-bad implementations (K-0004).
//
// Usage:  node eval/run_eval.mjs          exit code 1 if any case fails or any mutant survives.
// Output: table on stdout + results/latest.json (+ timestamped copy).

import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, '..', 'demo', 'src');
const RESULTS = join(here, 'results');
const FILES = ['data.js', 'engine.js', 'narrative.js', 'workflow.js'];
const EVAL_ID = 'client-scenario-studio-v0.1';

async function loadModules(dir, tag) {
  const url = f => pathToFileURL(join(dir, f)).href + '?tag=' + encodeURIComponent(tag);
  const [data, engine, narrative, workflow] = await Promise.all([
    import(url('data.js')), import(url('engine.js')), import(url('narrative.js')), import(url('workflow.js')),
  ]);
  return { data, engine, narrative, workflow };
}

class Fail extends Error {}
const assert = (cond, msg) => { if (!cond) throw new Fail(msg); };
const close = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} (tol ${tol})`);
const relClose = (a, b, rel, msg) => assert(Math.abs(a - b) <= rel * Math.max(Math.abs(b), 1e-9), `${msg}: got ${a}, expected ~${b} (rel tol ${rel})`);
function blockedWith(fn, code, msg) {
  let err = null;
  try { fn(); } catch (e) { err = e; }
  assert(err, `${msg}: expected BlockedError ${code}, but nothing was thrown`);
  assert(err.name === 'BlockedError', `${msg}: unexpected error type: ${err && err.message}`);
  assert(err.code === code, `${msg}: expected ${code}, got ${err.code} (${err.message})`);
  return err;
}
function walkNumbers(obj, path = '$', out = []) {
  if (typeof obj === 'number') out.push([path, obj]);
  else if (obj && typeof obj === 'object') for (const k of Object.keys(obj)) walkNumbers(obj[k], path + '.' + k, out);
  return out;
}

// Independent oracles: hand-derived closed forms computed with Python Decimal (40 digits), hardcoded here.
// zero2y : 100 / (1 + 0.0365/2)^(2 * 731/365)      zero-coupon, flat 3.65% curve, 2026-12-18 -> 2028-12-18
// zero4y : 100 / (1 + z/2)^(2 * 1461/365), z = 3.75% + ((1461/365 - 3)/2) * 0.20%   zero-coupon on the SYNTHETIC
//          curve (T = 4.0027y interpolates to 3.850274%), 2026-12-18 -> 2030-12-18
// parClean: par bond identity, coupon = yield = 3.95%, 2026-12-18 -> 2031-12-18. i = 0.01975, t1 = T mod 0.5:
//          dirty = 100*(1+i)^(1-2*t1); accrued = ((0.5-t1)/0.5)*100*i; clean = dirty - accrued.
//          (First run of this eval caught a 100x coupon-scaling bug in priceBond via parClean: engine gave 82.4.)
const ORACLE = {
  zero2y: 93.01206513287269284353864688040063391,
  zero4y: 85.84286277613682141552195930462725540,
  parClean: 99.99989441576280075886779441387325552,
};

function buildCases(m) {
  const { data: D, engine: E, narrative: N, workflow: W } = m;
  const clone = o => JSON.parse(JSON.stringify(o));
  const flat = z => E.interpolateZero([{ t: 0.5, rate: z }, { t: 10, rate: z }]);
  const scen = (id, custom) => E.resolveScenario(id, custom, D.SYNTHETIC_SCENARIOS);
  const input = (over = {}) => Object.assign({
    asOf: D.DEMO_VALUATION_DATE,
    client: clone(D.SYNTHETIC_CLIENTS[0]),
    marketData: clone(D.SYNTHETIC_MARKET_DATA),
    scenario: scen('rates_up_50'),
    user: { ...D.DEMO_USERS.rm },
    governance: { ...E.DEFAULT_GOVERNANCE },
  }, over);
  const run = (over) => E.runScenario(input(over));
  const custom = (rateBp, creditBp, over = {}) => run({ scenario: scen('custom', { rateBp, creditBp }), ...over });

  const cases = [];
  const add = (id, layer, name, fn) => cases.push({ id, layer, name, fn });

  // ---------------- outcome: engine correctness ----------------
  add('E01', 'outcome', 'Golden zero-coupon price matches Decimal oracle (flat 3.65%, 2y)', () => {
    const p = E.priceBond({ coupon: 0, maturity: '2028-12-18' }, D.DEMO_VALUATION_DATE, flat(3.65), 0);
    close(p.clean, ORACLE.zero2y, 1e-9, 'zero price');
    close(p.accrued, 0, 0, 'zero accrued');
  });
  add('E02', 'outcome', 'Golden zero-coupon on synthetic curve: interpolation to 3.85% at 4y + Decimal oracle', () => {
    const zero = E.interpolateZero(D.SYNTHETIC_MARKET_DATA.curve.points);
    close(zero(4) * 100, 3.85, 1e-12, 'interpolated 4y zero');
    close(zero(0.1) * 100, 3.8, 1e-12, 'flat before first node');
    close(zero(40) * 100, 4.65, 1e-12, 'flat after last node');
    const p = E.priceBond({ coupon: 0, maturity: '2030-12-18' }, D.DEMO_VALUATION_DATE, zero, 0);
    close(p.clean, ORACLE.zero4y, 1e-9, 'zero price on synthetic curve');
  });
  add('E03', 'outcome', 'Par bond closed form (coupon = yield = 3.95%) matches Decimal oracle incl. accrued', () => {
    const p = E.priceBond({ coupon: 3.95, maturity: '2031-12-18' }, D.DEMO_VALUATION_DATE, flat(3.95), 0);
    close(p.clean, ORACLE.parClean, 1e-9, 'par bond clean price');
    assert(p.accrued > 1.96 && p.accrued < 1.97, `accrued should be ~1.9642, got ${p.accrued}`);
  });
  add('E04', 'outcome', 'Sign conventions: rates up loses, rates down gains', () => {
    assert(run({ scenario: scen('rates_up_50') }).totals.pnl < 0, 'rates +50bp should produce a loss');
    assert(run({ scenario: scen('rates_down_50') }).totals.pnl > 0, 'rates -50bp should produce a gain');
  });
  add('E05', 'outcome', 'Credit shock hits corporates only; government rows unchanged', () => {
    const r = run({ scenario: scen('credit_wide_100') });
    for (const p of r.positions) {
      if (p.rating === 'GOV') close(p.pnl, 0, 1e-9, `GOV row ${p.id} must be credit-invariant`);
      else assert(p.pnl < 0, `corporate row ${p.id} should lose on spread widening`);
    }
  });
  add('E06', 'outcome', 'Additivity: portfolio totals equal the sum of rows', () => {
    const r = run({ scenario: scen('risk_off') });
    const sum = k => r.positions.reduce((s, p) => s + p[k], 0);
    close(sum('pnl'), r.totals.pnl, 1e-6, 'sum of row P&L');
    close(sum('baseMv'), r.totals.baseMv, 1e-6, 'sum of row base MV');
    close(sum('dv01'), r.totals.dv01, 1e-6, 'sum of row DV01');
    close(sum('cs01'), r.totals.cs01, 1e-6, 'sum of row CS01');
  });
  add('E07', 'outcome', 'Zero shock is an exact no-op (not a 1bp default)', () => {
    const r = custom(0, 0);
    close(r.totals.pnl, 0, 1e-9, 'zero-shock P&L');
    close(r.totals.scenMv, r.totals.baseMv, 1e-9, 'zero-shock scenario MV');
    for (const p of r.positions) close(p.scenarioCleanPrice, p.baseCleanPrice, 1e-12, `row ${p.id} price`);
  });
  add('E08', 'outcome', 'DV01 reconciles with full repricing (1bp tight, 50bp within convexity band)', () => {
    const base = run({ scenario: scen('rates_up_50') });
    const one = custom(1, 0).totals.pnl;
    relClose(one, -base.totals.dv01, 1e-3, '+1bp vs -DV01');
    relClose(base.totals.pnl, -base.totals.dv01 * 50, 0.1, '+50bp vs -DV01*50');
    assert(Math.abs(base.totals.pnl) < Math.abs(base.totals.dv01 * 50), 'convexity should make the +50bp loss smaller than DV01*50');
  });
  add('E09', 'outcome', 'CS01 reconciles with full repricing under +100bp spreads', () => {
    const r = run({ scenario: scen('credit_wide_100') });
    relClose(r.totals.pnl, -r.totals.cs01 * 100, 0.1, '+100bp credit vs -CS01*100');
    for (const p of r.positions) if (p.rating === 'GOV') close(p.cs01, 0, 0, 'GOV CS01');
  });
  add('E10', 'outcome', 'Effective duration identity = DV01 / MV * 10,000', () => {
    const t = run().totals;
    close(t.effDuration, (t.dv01 / t.baseMv) * 10000, 1e-9, 'effective duration');
    assert(t.effDuration > 3 && t.effDuration < 9, `duration should be plausible for this book, got ${t.effDuration}`);
  });
  add('E11', 'outcome', 'Drivers are the three largest absolute P&L rows, in order', () => {
    const r = run({ scenario: scen('risk_off') });
    const expected = [...r.positions].sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl)).slice(0, 3).map(p => p.id);
    assert(JSON.stringify(r.drivers.map(d => d.id)) === JSON.stringify(expected), `drivers ${r.drivers.map(d => d.id)} vs ${expected}`);
  });
  add('E12', 'outcome', 'Determinism: identical inputs give byte-identical output and hashes', () => {
    const a = JSON.stringify(run({ scenario: scen('risk_off') }));
    const b = JSON.stringify(run({ scenario: scen('risk_off') }));
    assert(a === b, 'two runs differ');
    assert(/^[0-9a-f]{16}$/.test(run().meta.factsHash), 'factsHash format');
  });
  add('E13', 'outcome', 'No NaN/Infinity anywhere in a successful result', () => {
    for (const id of ['rates_up_50', 'bear_steepener', 'credit_wide_100', 'risk_off']) {
      for (const [path, v] of walkNumbers(run({ scenario: scen(id) }))) assert(Number.isFinite(v), `non-finite at ${path}`);
    }
  });
  add('E14', 'outcome', 'Contribution percentages sum to 100% when P&L is non-zero', () => {
    const r = run({ scenario: scen('rates_up_50') });
    close(r.positions.reduce((s, p) => s + p.contributionPct, 0), 100, 1e-9, 'contributions');
  });
  // Regression for a real bug (FC-0007): the "$m" facts were formatted from the dollar amount instead of
  // dollars / 1e6, publishing "-$3230575.49m" as an engine-owned number the narrative was allowed to quote.
  add('E15', 'outcome', 'Million-formatted facts equal the dollar fact divided by 1e6', () => {
    const r = run({ scenario: scen('rates_up_50') });
    for (const id of ['portfolio', 'driver.1', 'driver.2', 'driver.3']) {
      const usd = r.facts.find(f => f.id === `${id}.pnl`);
      const m = r.facts.find(f => f.id === `${id}.pnl_m`);
      assert(usd && m, `missing P&L facts for ${id}`);
      const parsed = Number(m.text.replace(/[^0-9.\-]/g, ''));
      close(parsed, usd.value / 1e6, 0.005, `${id}.pnl_m text "${m.text}" vs usd/1e6`);
      assert(/m$/.test(m.text), `${id}.pnl_m must end with "m": ${m.text}`);
    }
    const txt = r.facts.find(f => f.id === 'portfolio.pnl_m').text;
    assert(Math.abs(Number(txt.replace(/[^0-9.\-]/g, ''))) < 100, `portfolio $m fact looks unscaled: ${txt}`);
  });

  // ---------------- guard: fail closed ----------------
  add('G01', 'guard', 'Entitlement denied for a client outside the user\'s entitlements; no leakage', () => {
    const err = blockedWith(() => run({ client: clone(D.SYNTHETIC_CLIENTS[2]) }), 'ENTITLEMENT_DENIED', 'silverline as demo.rm');
    const leak = JSON.stringify(err.details || {}).match(/\d{6,}/);
    assert(!leak, `blocked error leaked a large number: ${leak && leak[0]}`);
  });
  add('G02', 'guard', 'Missing market data blocks (curve, spreads object, one rating bucket)', () => {
    const noPts = clone(D.SYNTHETIC_MARKET_DATA); noPts.curve.points = [];
    blockedWith(() => run({ marketData: noPts }), 'MARKET_DATA_MISSING', 'empty curve');
    const noSpreads = clone(D.SYNTHETIC_MARKET_DATA); delete noSpreads.spreads;
    blockedWith(() => run({ marketData: noSpreads }), 'MARKET_DATA_MISSING', 'no spreads');
    const noBBB = clone(D.SYNTHETIC_MARKET_DATA); delete noBBB.spreads.byRating.BBB;
    const err = blockedWith(() => run({ marketData: noBBB }), 'MARKET_DATA_MISSING', 'missing BBB spread');
    assert(err.details && err.details.field === 'spreads.byRating.BBB', 'missing-data detail should name the field');
  });
  add('G03', 'guard', 'Stale market data blocks (curve or spreads older than the governed age)', () => {
    const staleC = clone(D.SYNTHETIC_MARKET_DATA); staleC.curve.asOf = '2026-12-11';
    const err = blockedWith(() => run({ marketData: staleC }), 'MARKET_DATA_STALE', 'stale curve');
    assert(err.details.ageDays === 7, `ageDays ${err.details.ageDays}`);
    const staleS = clone(D.SYNTHETIC_MARKET_DATA); staleS.spreads.asOf = '2026-12-11';
    blockedWith(() => run({ marketData: staleS }), 'MARKET_DATA_STALE', 'stale spreads');
    const prevDay = clone(D.SYNTHETIC_MARKET_DATA); prevDay.curve.asOf = '2026-12-17';
    assert(run({ marketData: prevDay }).status === 'OK', 'previous-day data must be allowed');
  });
  add('G04', 'guard', 'Market data dated after the valuation date blocks (look-ahead guard)', () => {
    const future = clone(D.SYNTHETIC_MARKET_DATA); future.curve.asOf = '2026-12-19';
    blockedWith(() => run({ marketData: future }), 'MARKET_DATA_FROM_FUTURE', 'future curve');
  });
  add('G05', 'guard', 'Scenario limits: out-of-limit shocks block, boundary shocks pass (not clamped)', () => {
    blockedWith(() => custom(500, 0), 'SCENARIO_OUT_OF_LIMITS', 'rates +500bp');
    blockedWith(() => custom(0, -200), 'SCENARIO_OUT_OF_LIMITS', 'credit -200bp');
    blockedWith(() => custom(0, 400), 'SCENARIO_OUT_OF_LIMITS', 'credit +400bp');
    const tenor = { id: 'custom', name: 'tampered tenor', rates: { type: 'tenor', points: [{ t: 2, bp: 25 }, { t: 30, bp: 250 }] }, credit: { bp: 0 } };
    blockedWith(() => run({ scenario: tenor }), 'SCENARIO_OUT_OF_LIMITS', 'tenor node +250bp');
    assert(custom(200, 300).status === 'OK', 'boundary (+200bp, +300bp) must be allowed');
    assert(custom(200, 300).scenario.rates.bp === 200, 'boundary shock must not be clamped');
  });
  add('G06', 'guard', 'Unknown scenario blocks; a tampered catalog entry is re-validated and blocked', () => {
    blockedWith(() => run({ scenario: scen('free_money') }), 'UNKNOWN_SCENARIO', 'unknown id');
    const tampered = { ...scen('rates_up_50'), rates: { type: 'parallel', bp: 500 } };
    blockedWith(() => run({ scenario: tampered }), 'SCENARIO_OUT_OF_LIMITS', 'tampered governed scenario');
  });
  add('G07', 'guard', 'Invalid positions block: matured bond, zero notional, missing coupon', () => {
    const mk = patch => { const c = clone(D.SYNTHETIC_CLIENTS[0]); Object.assign(c.portfolio[0], patch); return c; };
    blockedWith(() => run({ client: mk({ maturity: '2020-01-01' }) }), 'INVALID_POSITION', 'matured');
    blockedWith(() => run({ client: mk({ notional: 0 }) }), 'INVALID_POSITION', 'zero notional');
    blockedWith(() => run({ client: mk({ notional: -5 }) }), 'INVALID_POSITION', 'negative notional');
    const noCoupon = mk({}); delete noCoupon.portfolio[0].coupon;
    blockedWith(() => run({ client: noCoupon }), 'INVALID_POSITION', 'missing coupon');
  });
  add('G08', 'guard', 'Missing or malformed user blocks (entitlements cannot be assumed)', () => {
    blockedWith(() => run({ user: null }), 'INVALID_INPUT', 'no user');
    blockedWith(() => run({ user: { id: 'x', role: 'rm' } }), 'INVALID_INPUT', 'entitlements not an array');
    blockedWith(() => run({ user: { id: 'x', role: 'rm', entitlements: [] } }), 'ENTITLEMENT_DENIED', 'empty entitlements');
  });
  add('G09', 'guard', 'Governance limits are explicit config, not hardcoded (age limit override works)', () => {
    const staleC = clone(D.SYNTHETIC_MARKET_DATA); staleC.curve.asOf = '2026-12-11';
    const r = run({ marketData: staleC, governance: { ...E.DEFAULT_GOVERNANCE, maxMarketDataAgeDays: 7 } });
    assert(r.status === 'OK', 'explicit age override should allow 7-day-old data');
    blockedWith(() => run({ scenario: scen('rates_up_50'), governance: { ...E.DEFAULT_GOVERNANCE, maxAbsRateShiftBp: 25 } }), 'SCENARIO_OUT_OF_LIMITS', 'tightened rate limit');
  });
  add('G10', 'guard', 'guardFinite rejects a nested NaN and passes a clean object', () => {
    blockedWith(() => E.guardFinite({ a: { b: [1, NaN] } }), 'ENGINE_NUMERIC_ERROR', 'nested NaN');
    E.guardFinite({ a: { b: [1, 2.5], c: 'x' } });
  });

  // ---------------- narrative: the LLM may write words, never numbers ----------------
  add('N01', 'narrative', 'Template draft passes the validator for every client x governed scenario + custom', () => {
    let n = 0;
    for (const c of D.SYNTHETIC_CLIENTS) {
      for (const id of [...D.SYNTHETIC_SCENARIOS.map(s => s.id), 'custom']) {
        const r = E.runScenario(input({ client: clone(c), scenario: scen(id, { rateBp: 75, creditBp: 60 }), user: { ...D.DEMO_USERS.desk } }));
        const v = N.validateNarrative(N.templateDraft(r), r.facts);
        assert(v.status === 'PASS', `${c.id}/${id}: ${JSON.stringify(v.reasons)}`);
        n++;
      }
    }
    assert(n === 21, `expected 21 drafts, ran ${n}`);
  });
  add('N02', 'narrative', 'A hallucinated number is rejected and named (with its sign)', () => {
    const r = run({ scenario: scen('risk_off') });
    const draft = N.templateDraft(r).replace(r.facts.find(f => f.id === 'portfolio.pnl').text, '-$9,999,999');
    const v = N.validateNarrative(draft, r.facts);
    assert(v.status === 'REJECTED', 'hallucinated number must be rejected');
    const reason = v.reasons.find(x => x.code === 'UNAPPROVED_NUMBER');
    assert(reason && reason.tokens.includes('-9999999'), `offending token should be -9999999, got ${JSON.stringify(reason)}`);
  });
  add('N03', 'narrative', 'Strict by design: re-expression ("$2.35m" for "$2,345,678") is rejected; verbatim copy passes', () => {
    const facts = [{ id: 'x', text: 'P&L -$2,345,678' }];
    const v = N.validateNarrative('A loss of $2.35m.', facts);
    assert(v.status === 'REJECTED' && v.reasons.some(x => x.code === 'UNAPPROVED_NUMBER' && x.tokens.includes('2.35')), JSON.stringify(v));
    assert(N.validateNarrative('P&L -$2,345,678.', facts).status === 'PASS', 'verbatim copy must pass');
  });
  add('N09', 'narrative', 'Sign must match the engine: dropped or flipped sign is rejected', () => {
    const facts = [{ id: 'x', text: 'P&L -$2,345,678' }];
    for (const draft of ['A gain of $2,345,678.', '+$2,345,678.', 'A loss of $2,345,678.']) {
      const v = N.validateNarrative(draft, facts);
      assert(v.status === 'REJECTED' && v.reasons.some(x => x.code === 'UNAPPROVED_NUMBER'), `"${draft}" must be rejected: ${JSON.stringify(v)}`);
    }
    assert(N.validateNarrative('A loss of -$2,345,678.', facts).status === 'PASS', 'signed copy must pass');
  });
  add('N04', 'narrative', 'Prohibited language (advice / guarantees / predictions) is rejected', () => {
    const facts = [{ id: 'x', text: 'P&L -$2,345,678' }];
    for (const phrase of ['This is guaranteed to recover.', 'The market will rise next quarter.', 'You should buy the dip.', 'We recommend selling everything.']) {
      const v = N.validateNarrative(phrase, facts);
      assert(v.status === 'REJECTED' && v.reasons.some(x => x.code === 'PROHIBITED_LANGUAGE'), `${phrase}: ${JSON.stringify(v)}`);
    }
  });
  add('N05', 'narrative', 'Over-length draft is rejected', () => {
    const v = N.validateNarrative('word '.repeat(200).trim(), []);
    assert(v.status === 'REJECTED' && v.reasons.some(x => x.code === 'TOO_LONG'), JSON.stringify(v));
  });
  add('N06', 'narrative', 'Line-leading enumerators ("1.", "2)") are structure, not hallucinated facts', () => {
    const facts = [{ id: 'x', text: 'P&L -$2,345,678' }];
    const v = N.validateNarrative('1. Impact: P&L -$2,345,678.\n2) Drivers: duration.\n3. Discussion: hedge.', facts);
    assert(v.status === 'PASS', JSON.stringify(v));
  });
  add('N07', 'narrative', 'Tokenizer: dates, thousands, signs, bp, risk-metric identifiers', () => {
    const T = s => JSON.stringify(N.numericTokens(s));
    assert(T('as of 2026-12-18') === '["2026","12","18"]', T('as of 2026-12-18'));
    assert(T('-$2,345,678') === '["-2345678"]', T('-$2,345,678'));
    assert(T('+50 bp') === '["50"]', T('+50 bp'));
    assert(T('DV01 $98,765/bp and CS01') === '["98765"]', T('DV01 $98,765/bp and CS01'));
    assert(T('1.88%') === '["1.88"]', T('1.88%'));
    assert(T('4.60% 2033') === '["4.6","2033"]', T('4.60% 2033'));
    assert(T('18 Dec 2026') === '["18","2026"]', T('18 Dec 2026'));
  });
  add('N08', 'narrative', 'Unicode minus and re-formatted dates from an LLM still match the facts', () => {
    const facts = [{ id: 'd', text: '2026-12-18' }, { id: 'p', text: '-$2,345,678' }];
    const v = N.validateNarrative('As of 18 Dec 2026 the impact was \u2212$2,345,678.', facts);
    assert(v.status === 'PASS', JSON.stringify(v));
  });

  // ---------------- workflow: approval, four-eyes, audit, export ----------------
  const readyBrief = () => {
    const r = run({ scenario: scen('risk_off') });
    return W.createBrief({ run: r, draft: N.templateDraft(r), validation: N.validateNarrative(N.templateDraft(r), r.facts), now: '2026-12-18T16:00:00Z' });
  };
  add('W01', 'workflow', 'createBrief needs an OK run and a PASS validation', () => {
    blockedWith(() => W.createBrief({ run: { status: 'BLOCKED' }, draft: 'x', validation: { status: 'PASS' } }), 'INVALID_INPUT', 'blocked run');
    blockedWith(() => W.createBrief({ run: run(), draft: 'I promise 99% returns', validation: N.validateNarrative('I promise 99% returns', run().facts) }), 'NARRATIVE_REJECTED', 'rejected draft');
    assert(readyBrief().status === 'VALIDATED', 'valid inputs should create a VALIDATED brief');
  });
  add('W02', 'workflow', 'Only an RM can request desk approval, and only from VALIDATED', () => {
    const b = readyBrief();
    blockedWith(() => W.requestDeskApproval(b, { ...D.DEMO_USERS.desk }, 't'), 'ROLE_DENIED', 'desk cannot request');
    const p = W.requestDeskApproval(b, { ...D.DEMO_USERS.rm }, 't');
    assert(p.status === 'PENDING_DESK' && p.requestedBy === 'demo.rm', 'request should move to PENDING_DESK');
    blockedWith(() => W.requestDeskApproval(p, { ...D.DEMO_USERS.rm }, 't'), 'INVALID_STATE', 'double request');
  });
  add('W03', 'workflow', 'Only the desk approves, only from PENDING_DESK, never the requester (four-eyes)', () => {
    const p = W.requestDeskApproval(readyBrief(), { ...D.DEMO_USERS.rm }, 't');
    blockedWith(() => W.approveBrief(p, { ...D.DEMO_USERS.rm }, 't'), 'ROLE_DENIED', 'RM cannot approve');
    blockedWith(() => W.approveBrief(p, { ...D.DEMO_USERS.desk, id: 'demo.rm' }, 't'), 'ROLE_DENIED', 'requester cannot approve own brief');
    blockedWith(() => W.approveBrief(readyBrief(), { ...D.DEMO_USERS.desk }, 't'), 'INVALID_STATE', 'approve without request');
    const { brief, audit } = W.approveBrief(p, { ...D.DEMO_USERS.desk }, 't2');
    assert(brief.status === 'APPROVED' && brief.approvedBy === 'demo.desk', 'desk approval should work');
    assert(audit && audit.status === 'APPROVED', 'approval must emit an audit record');
  });
  add('W04', 'workflow', 'Export is blocked until APPROVED', () => {
    blockedWith(() => W.exportBrief(readyBrief()), 'NOT_APPROVED', 'VALIDATED brief');
    blockedWith(() => W.exportBrief(W.requestDeskApproval(readyBrief(), D.DEMO_USERS.rm, 't')), 'NOT_APPROVED', 'PENDING_DESK brief');
    blockedWith(() => W.exportBrief(null), 'NOT_APPROVED', 'no brief');
    const p = W.requestDeskApproval(readyBrief(), D.DEMO_USERS.rm, 't');
    assert(typeof W.exportBrief(W.approveBrief(p, D.DEMO_USERS.desk, 't').brief) === 'string', 'APPROVED brief should export');
  });
  add('W05', 'workflow', 'Audit record carries every required field with real hashes', () => {
    const p = W.requestDeskApproval(readyBrief(), D.DEMO_USERS.rm, 't');
    const { brief, audit } = W.approveBrief(p, D.DEMO_USERS.desk, 't2');
    for (const k of W.AUDIT_REQUIRED_FIELDS) assert(k in audit, `audit missing ${k}`);
    for (const k of ['scenarioHash', 'factsHash', 'draftHash']) assert(/^[0-9a-f]{16}$/.test(audit[k]), `audit.${k} malformed: ${audit[k]}`);
    assert(audit.factsHash === brief.factsHash && audit.approvedBy === 'demo.desk' && audit.requestedBy === 'demo.rm', 'audit must bind requester, approver and facts');
  });
  add('W06', 'workflow', 'Exported brief contains the approved draft, hashes and the SIMULATED watermark', () => {
    const p = W.requestDeskApproval(readyBrief(), D.DEMO_USERS.rm, 't');
    const b = W.approveBrief(p, D.DEMO_USERS.desk, 't2').brief;
    const text = W.exportBrief(b);
    for (const needle of ['SIMULATED DATA - SYNTHETIC - NOT FOR CLIENT USE', 'Not investment advice', b.clientName, b.scenarioName, b.factsHash, b.draftHash, b.draft]) {
      assert(text.includes(needle), `export missing: ${String(needle).slice(0, 40)}`);
    }
  });
  add('W07', 'workflow', 'Lifecycle steps return new objects; the previous brief is not mutated', () => {
    const b = readyBrief();
    const p = W.requestDeskApproval(b, D.DEMO_USERS.rm, 't');
    assert(b.status === 'VALIDATED' && p.status === 'PENDING_DESK', 'original brief must stay VALIDATED');
  });
  add('W08', 'workflow', 'Hashing is deterministic and key-order independent', () => {
    assert(E.hashString('abc') === E.hashString('abc'), 'hash determinism');
    assert(E.hashString('abc') !== E.hashString('abd'), 'hash sensitivity');
    assert(E.stableStringify({ a: 1, b: [2, { d: 3, c: 4 }] }) === E.stableStringify({ b: [2, { c: 4, d: 3 }], a: 1 }), 'stableStringify order');
  });

  return cases;
}

// ---------------- mutants ----------------
// Each mutant is a single source patch. A mutant "survives" if the whole suite still passes: that means
// the eval is too weak, and the suite must be strengthened before any pass rate is trusted.
const MUTANTS = [
  { id: 'M01', file: 'engine.js', name: 'P&L sign flipped on rows', search: 'const pnl = scenMv - baseMv;\n    const { dv01, cs01 }', replace: 'const pnl = baseMv - scenMv;\n    const { dv01, cs01 }' },
  { id: 'M02', file: 'engine.js', name: 'DV01 without central averaging (2x)', search: 'const dv01Per100 = (down - up) / 2;', replace: 'const dv01Per100 = (down - up);' },
  { id: 'M03', file: 'engine.js', name: 'Entitlement check disabled', search: 'if (!user.entitlements.includes(client.id)) throw', replace: 'if (false && !user.entitlements.includes(client.id)) throw' },
  { id: 'M04', file: 'engine.js', name: 'Staleness check disabled', search: 'if (age > gov.maxMarketDataAgeDays) throw', replace: 'if (false && age > gov.maxMarketDataAgeDays) throw' },
  { id: 'M05', file: 'engine.js', name: 'Rate-shift limit loosened 10x', search: 'Math.abs(bp) > gov.maxAbsRateShiftBp))', replace: 'Math.abs(bp) > gov.maxAbsRateShiftBp * 10))' },
  { id: 'M06', file: 'engine.js', name: 'Credit shock applied to government bonds too', search: 'spreadBp + (pos.rating === \'GOV\' ? 0 : creditBp)', replace: 'spreadBp + creditBp' },
  { id: 'M07', file: 'engine.js', name: 'Notional validation removed', search: 'if (!(Number.isFinite(pos.notional) && pos.notional > 0)) throw', replace: 'if (false) throw' },
  { id: 'M08', file: 'engine.js', name: 'Spread finite-check removed (NaN spreads flow through)', search: 'if (!Number.isFinite(v)) throw new BlockedError(\'MARKET_DATA_MISSING\', `No spread for rating', replace: 'if (false) throw new BlockedError(\'MARKET_DATA_MISSING\', `No spread for rating' },
  { id: 'M09', file: 'engine.js', name: 'NaN output guard removed', search: 'if (!Number.isFinite(obj)) throw new BlockedError(\'ENGINE_NUMERIC_ERROR\'', replace: 'if (false) throw new BlockedError(\'ENGINE_NUMERIC_ERROR\'' },
  { id: 'M10', file: 'engine.js', name: 'Look-ahead (future data) guard removed', search: 'if (age < 0) throw new BlockedError(\'MARKET_DATA_FROM_FUTURE\'', replace: 'if (false) throw new BlockedError(\'MARKET_DATA_FROM_FUTURE\'' },
  { id: 'M11', file: 'engine.js', name: 'Rate shift applied with wrong sign', search: 'baseZeroAt(t) + shiftAt(t) / 10000', replace: 'baseZeroAt(t) - shiftAt(t) / 10000' },
  { id: 'M12', file: 'engine.js', name: 'Accrued ignored in clean price', search: 'clean: dirty - accrued, T', replace: 'clean: dirty, T' },
  { id: 'M13', file: 'engine.js', name: 'Coupon validation removed', search: 'if (!Number.isFinite(pos.coupon) || pos.coupon < 0) throw', replace: 'if (false) throw' },
  { id: 'M14', file: 'engine.js', name: 'Portfolio P&L no longer equals sum of rows', search: 'const pnl = scenMv - baseMv;\n  return { baseMv', replace: 'const pnl = scenMv - baseMv + 1;\n  return { baseMv' },
  { id: 'M15', file: 'engine.js', name: 'Unknown scenario silently accepted as zero shock', search: 'if (!found) throw new BlockedError(\'UNKNOWN_SCENARIO\', `Scenario "${id}" is not in the governed catalog`, { scenarioId: id });', replace: 'if (!found) return { id, name: id, rates: { type: \'parallel\', bp: 0 }, credit: { bp: 0 } };' },
  { id: 'M16', file: 'engine.js', name: 'Driver ranking reversed (shows smallest movers)', search: 'Math.abs(b.pnl) - Math.abs(a.pnl)', replace: 'Math.abs(a.pnl) - Math.abs(b.pnl)' },
  { id: 'M17', file: 'engine.js', name: 'Credit-shift limit loosened 10x', search: 'scenario.credit.bp > gov.maxCreditShiftBp)', replace: 'scenario.credit.bp > gov.maxCreditShiftBp * 10)' },
  { id: 'M27', file: 'engine.js', name: '$m facts formatted from dollars, not dollars/1e6 (FC-0007)', search: 'fmtMoneyM(pnl / 1e6)', replace: 'fmtMoneyM(pnl)' },
  { id: 'M18', file: 'narrative.js', name: 'Numeric allow-list check disabled', search: 'const bad = [...new Set(tokens.filter(t => !allow.has(t)))];', replace: 'const bad = [];' },
  { id: 'M19', file: 'narrative.js', name: 'Length check disabled', search: 'if (words > rules.maxWords) reasons.push', replace: 'if (false) reasons.push' },
  { id: 'M20', file: 'narrative.js', name: 'Prohibited-language check disabled', search: 'const hits = (rules.prohibited || []).filter(p => lower.includes(p));', replace: 'const hits = [];' },
  { id: 'M21', file: 'narrative.js', name: 'Allow-list replaced by a single fake number', search: 'return new Set((facts || []).flatMap(f => numericTokens(f.text)));', replace: "return new Set(['9999999']);" },
  { id: 'M22', file: 'workflow.js', name: 'Export no longer requires approval', search: 'if (!brief || brief.status !== \'APPROVED\') throw new BlockedError(\'NOT_APPROVED\'', replace: 'if (false) throw new BlockedError(\'NOT_APPROVED\'' },
  { id: 'M23', file: 'workflow.js', name: 'Four-eyes check removed (self-approval allowed)', search: 'if (user.id === brief.requestedBy) throw new BlockedError(\'ROLE_DENIED\', \'Four-eyes', replace: 'if (false) throw new BlockedError(\'ROLE_DENIED\', \'Four-eyes' },
  { id: 'M24', file: 'workflow.js', name: 'Audit record omits facts hash', search: 'else if (k === \'factsHash\') rec[k] = brief.factsHash;', replace: 'else if (k === \'factsHash\') rec[k] = undefined;' },
  { id: 'M25', file: 'workflow.js', name: 'RM role check removed on desk request', search: 'if (!user || user.role !== \'rm\') throw new BlockedError(\'ROLE_DENIED\', \'Only an RM can request desk approval\');', replace: 'if (false) throw new BlockedError(\'ROLE_DENIED\', \'Only an RM can request desk approval\');' },
  { id: 'M26', file: 'workflow.js', name: 'Brief creation no longer requires a validated draft', search: 'if (!validation || validation.status !== \'PASS\') throw new BlockedError(\'NARRATIVE_REJECTED\'', replace: 'if (false) throw new BlockedError(\'NARRATIVE_REJECTED\'' },
];

async function runSuite(cases) {
  const results = [];
  for (const c of cases) {
    const t0 = performance.now();
    let pass = true; let detail = '';
    try { await c.fn(); } catch (e) { pass = false; detail = e instanceof Fail ? e.message : `UNEXPECTED ${e && e.name}: ${e && e.message}`; }
    results.push({ id: c.id, layer: c.layer, name: c.name, pass, ms: +(performance.now() - t0).toFixed(2), detail });
  }
  return results;
}

function writeMutantDir(dir, file, search, replace) {
  for (const f of FILES) {
    let src = readFileSync(join(SRC, f), 'utf8');
    if (f === file) {
      if (!src.includes(search)) throw new Error(`mutant patch target not found in ${f}: ${JSON.stringify(search)}`);
      src = src.split(search).join(replace);
    }
    writeFileSync(join(dir, f), src);
  }
}

async function main() {
  const started = performance.now();
  const mods = await loadModules(SRC, 'baseline');
  const cases = buildCases(mods);
  const baseline = await runSuite(cases);

  const root = mkdtempSync(join(tmpdir(), 'proof-pack-mutants-'));
  const baselinePass = new Set(baseline.filter(r => r.pass).map(r => r.id));
  const mutants = [];
  try {
    for (const mu of MUTANTS) {
      const dir = join(root, mu.id);
      mkdirSync(dir);
      let status; let killedBy = []; let error = null;
      try {
        writeMutantDir(dir, mu.file, mu.search, mu.replace);
        const m = await loadModules(dir, mu.id);
        const res = await runSuite(buildCases(m));
        // Only a case that passes on the real code can count as a kill; otherwise a broken baseline
        // would "kill" every mutant and flatter the suite.
        killedBy = res.filter(r => !r.pass && baselinePass.has(r.id)).map(r => r.id);
        status = killedBy.length ? 'killed' : 'survived';
      } catch (e) {
        status = 'invalid'; error = e && e.message;
      }
      mutants.push({ id: mu.id, file: mu.file, name: mu.name, status, killedBy, error });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const totalMs = performance.now() - started;
  const passed = baseline.filter(r => r.pass).length;
  const killed = mutants.filter(m => m.status === 'killed').length;
  const ok = passed === baseline.length && killed === mutants.length;

  const pad = (s, n) => String(s).padEnd(n);
  console.log(`\nEval ${EVAL_ID} — ${new Date().toISOString()}`);
  console.log(`${'ID'.padEnd(5)}${'LAYER'.padEnd(10)}${'RESULT'.padEnd(8)}${'MS'.padStart(7)}  NAME`);
  for (const r of baseline) console.log(`${pad(r.id, 5)}${pad(r.layer, 10)}${pad(r.pass ? 'pass' : 'FAIL', 8)}${pad(r.ms, 7)}  ${r.name}${r.pass ? '' : `\n      -> ${r.detail}`}`);
  console.log(`\nMutation check (${mutants.length} mutants):`);
  for (const m of mutants) console.log(`${pad(m.id, 5)}${pad(m.status, 9)}killed by ${m.killedBy.join(', ') || '-'}  ${m.name}${m.error ? `\n      -> ${m.error}` : ''}`);
  console.log(`\nCases: ${passed}/${baseline.length} pass | Mutants: ${killed}/${mutants.length} killed | Total ${totalMs.toFixed(0)} ms | ${ok ? 'EVAL PASSES' : 'EVAL FAILS'}`);

  mkdirSync(RESULTS, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const report = { eval: EVAL_ID, ranAt: new Date().toISOString(), modelConfig: 'none (deterministic engine + rule-based validator)', cases: baseline, mutants, summary: { casesTotal: baseline.length, casesPassed: passed, mutantsTotal: mutants.length, mutantsKilled: killed, totalMs: +totalMs.toFixed(1), pass: ok } };
  writeFileSync(join(RESULTS, 'latest.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(RESULTS, `${stamp}.json`), JSON.stringify(report, null, 2));
  process.exit(ok ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(2); });
