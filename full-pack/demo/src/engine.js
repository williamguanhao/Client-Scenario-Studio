// engine.js — deterministic scenario engine. STAND-IN for a production Quant/risk scenario service.
// Pure functions: no I/O, no clock, no randomness. Every failure is an explicit BlockedError;
// nothing is silently skipped, defaulted to zero, or extrapolated past its limits.
//
// What it deliberately is NOT: a pricing library. See docs/engine-methodology.md for the simplifications
// and docs/scenario-service-contract.md for the seam a production service would plug into.

export const ENGINE_VERSION = '0.1.0';

// Governed limits. A scenario outside these is blocked, not clamped.
export const DEFAULT_GOVERNANCE = {
  maxAbsRateShiftBp: 200, // per tenor node
  minCreditShiftBp: -100,
  maxCreditShiftBp: 300,
  maxMarketDataAgeDays: 1, // market data must be same-day or previous day
};

export class BlockedError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'BlockedError';
    this.code = code;
    this.details = details;
  }
}

const DAY_MS = 86400000;
const EPS = 1e-9;

// ---------- generic helpers ----------

export function daysBetween(fromDate, toDate) {
  const a = Date.parse(fromDate + 'T00:00:00Z');
  const b = Date.parse(toDate + 'T00:00:00Z');
  if (Number.isNaN(a) || Number.isNaN(b)) throw new BlockedError('INVALID_INPUT', `Unparseable date: "${fromDate}" / "${toDate}"`);
  return Math.round((b - a) / DAY_MS);
}

// FNV-1a, two seeds, 16 hex chars. Deterministic in Node and browsers. Non-cryptographic: fine for a
// demo tamper-evident fingerprint; production would use SHA-256 in an immutable store.
export function hashString(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

// Defense in depth: no non-finite number may leave the engine, whatever upstream checks were skipped.
export function guardFinite(obj, path = '$') {
  if (typeof obj === 'number') {
    if (!Number.isFinite(obj)) throw new BlockedError('ENGINE_NUMERIC_ERROR', `Non-finite number at ${path}`, { path });
    return;
  }
  if (obj && typeof obj === 'object') {
    for (const k of Object.keys(obj)) guardFinite(obj[k], path + '.' + k);
  }
}

function validateNodes(nodes, key, code, field) {
  if (!Array.isArray(nodes) || nodes.length === 0) throw new BlockedError(code, 'Curve has no nodes', { field });
  const pts = nodes.map(n => {
    if (!n || !(n.t > 0) || !Number.isFinite(n[key])) throw new BlockedError(code, 'Bad curve node', { field });
    return { t: n.t, v: n[key] };
  }).sort((a, b) => a.t - b.t);
  for (let i = 1; i < pts.length; i++) {
    if (!(pts[i].t > pts[i - 1].t)) throw new BlockedError(code, 'Curve tenors must be strictly increasing', { field });
  }
  return pts;
}

// Piecewise-linear on tenor (years); flat extrapolation at both ends.
export function interpolateZero(points) {
  const pts = validateNodes(points, 'rate', 'MARKET_DATA_MISSING', 'curve.points');
  return function zeroAt(t) {
    if (t <= pts[0].t) return pts[0].v / 100;
    for (let i = 1; i < pts.length; i++) {
      if (t <= pts[i].t) {
        const a = pts[i - 1];
        const b = pts[i];
        const w = (t - a.t) / (b.t - a.t);
        return (a.v + w * (b.v - a.v)) / 100;
      }
    }
    return pts[pts.length - 1].v / 100;
  };
}

// ---------- scenario resolution ----------

function fmtSignedBp(bp) {
  return (bp > 0 ? '+' : '') + bp + 'bp';
}

export function resolveScenario(id, custom, catalog) {
  if (id === 'custom') {
    if (!custom || !Number.isFinite(custom.rateBp) || !Number.isFinite(custom.creditBp)) {
      throw new BlockedError('INVALID_INPUT', 'Custom scenario needs finite rateBp and creditBp');
    }
    return {
      id: 'custom',
      name: `Custom: rates ${fmtSignedBp(custom.rateBp)}, credit ${fmtSignedBp(custom.creditBp)}`,
      description: 'User-defined shock, allowed only inside governed limits.',
      source: 'custom',
      rates: { type: 'parallel', bp: custom.rateBp },
      credit: { bp: custom.creditBp },
    };
  }
  const found = (catalog || []).find(s => s.id === id);
  if (!found) throw new BlockedError('UNKNOWN_SCENARIO', `Scenario "${id}" is not in the governed catalog`, { scenarioId: id });
  return { ...found, source: 'catalog' };
}

function rateShiftBpAt(rates) {
  if (!rates || typeof rates.type !== 'string') throw new BlockedError('INVALID_INPUT', 'Scenario rates need a type');
  if (rates.type === 'parallel') {
    if (!Number.isFinite(rates.bp)) throw new BlockedError('INVALID_INPUT', 'Parallel shift needs a finite bp');
    return () => rates.bp;
  }
  if (rates.type === 'tenor') {
    const pts = validateNodes(rates.points, 'bp', 'INVALID_INPUT', 'rates.points');
    return t => {
      if (t <= pts[0].t) return pts[0].v;
      for (let i = 1; i < pts.length; i++) {
        if (t <= pts[i].t) {
          const a = pts[i - 1];
          const b = pts[i];
          return a.v + ((t - a.t) / (b.t - a.t)) * (b.v - a.v);
        }
      }
      return pts[pts.length - 1].v;
    };
  }
  throw new BlockedError('INVALID_INPUT', `Unknown rates shift type "${rates.type}"`);
}

function rateNodesBp(rates) {
  if (!rates || typeof rates.type !== 'string') return [NaN];
  if (rates.type === 'parallel') return [rates.bp];
  if (rates.type === 'tenor') return (rates.points || []).map(p => p && p.bp);
  return [NaN];
}

// ---------- pricing ----------

// Discount a cash flow at time t (years): zero rate + Z-spread, semi-annual compounding.
function dfFrom(zeroDecimal, spreadDecimal, t) {
  return Math.pow(1 + (zeroDecimal + spreadDecimal) / 2, -2 * t);
}

// bond: { coupon (percent p.a.), maturity (YYYY-MM-DD) }. Semi-annual coupons on equal 0.5y steps back from
// maturity; accrued = linear fraction of the period elapsed; clean = dirty - accrued. Returns per 100 notional.
export function priceBond(bond, asOf, zeroAt, spreadBp) {
  const T = daysBetween(asOf, bond.maturity) / 365;
  const c = bond.coupon / 2; // semi-annual coupon per 100 notional
  const spread = spreadBp / 10000;
  let dirty = 100 * dfFrom(zeroAt(T), spread, T);
  let firstCouponT = null;
  for (let k = 0; ; k++) {
    const t = T - 0.5 * k;
    if (t <= EPS) break;
    dirty += c * dfFrom(zeroAt(t), spread, t);
    firstCouponT = t;
  }
  const accrued = firstCouponT === null ? 0 : ((0.5 - firstCouponT) / 0.5) * c;
  return { dirty, accrued, clean: dirty - accrued, T };
}

// Central-difference sensitivities by bump-and-reprice. The engine owns no closed-form duration.
export function computeExposures(pos, asOf, zeroAt, spreadBp) {
  const bump = 0.0001;
  const up = priceBond(pos, asOf, t => zeroAt(t) + bump, spreadBp).clean;
  const down = priceBond(pos, asOf, t => zeroAt(t) - bump, spreadBp).clean;
  const dv01Per100 = (down - up) / 2;
  let cs01Per100 = 0;
  if (pos.rating !== 'GOV') {
    const sUp = priceBond(pos, asOf, zeroAt, spreadBp + 1).clean;
    const sDown = priceBond(pos, asOf, zeroAt, spreadBp - 1).clean;
    cs01Per100 = (sDown - sUp) / 2;
  }
  const scale = pos.notional / 100;
  return { dv01: dv01Per100 * scale, cs01: cs01Per100 * scale };
}

// ---------- guards ----------

function checkFresh(label, dataAsOf, asOf, gov) {
  const age = daysBetween(dataAsOf, asOf);
  if (age < 0) throw new BlockedError('MARKET_DATA_FROM_FUTURE', `${label} is dated after the valuation date (look-ahead)`, { field: label, dataAsOf, asOf });
  if (age > gov.maxMarketDataAgeDays) throw new BlockedError('MARKET_DATA_STALE', `${label} is ${age} days old (max ${gov.maxMarketDataAgeDays})`, { field: label, dataAsOf, asOf, ageDays: age });
}

function requireSpread(byRating, rating) {
  const v = byRating[rating];
  if (!Number.isFinite(v)) throw new BlockedError('MARKET_DATA_MISSING', `No spread for rating ${rating}`, { field: `spreads.byRating.${rating}` });
  return v;
}

function validatePosition(pos, asOf) {
  if (!pos || typeof pos.id !== 'string' || typeof pos.rating !== 'string') throw new BlockedError('INVALID_POSITION', 'Position needs a string id and rating', { position: pos && pos.id });
  if (!Number.isFinite(pos.coupon) || pos.coupon < 0) throw new BlockedError('INVALID_POSITION', `Position ${pos.id} has an invalid coupon`, { position: pos.id });
  if (!(Number.isFinite(pos.notional) && pos.notional > 0)) throw new BlockedError('INVALID_POSITION', `Position ${pos.id} has an invalid notional`, { position: pos.id });
  const T = daysBetween(asOf, pos.maturity) / 365;
  if (!(T > 0)) throw new BlockedError('INVALID_POSITION', `Position ${pos.id} matured on or before the valuation date`, { position: pos.id });
  return { ...pos, T };
}

// ---------- main entry ----------

export function runScenario(input) {
  if (!input || typeof input !== 'object') throw new BlockedError('INVALID_INPUT', 'input object required');
  const { asOf, client, marketData, scenario, user } = input;
  if (typeof asOf !== 'string' || !client || typeof client.id !== 'string' || !Array.isArray(client.portfolio)) {
    throw new BlockedError('INVALID_INPUT', 'asOf, client.id and client.portfolio are required');
  }
  // Entitlement is checked first: an unauthorized user learns nothing else about the client.
  if (!user || typeof user.id !== 'string' || !Array.isArray(user.entitlements)) throw new BlockedError('INVALID_INPUT', 'user with entitlements is required');
  if (!user.entitlements.includes(client.id)) throw new BlockedError('ENTITLEMENT_DENIED', `User ${user.id} is not entitled to client ${client.id}`, { userId: user.id, clientId: client.id });

  if (!scenario || typeof scenario.id !== 'string' || !scenario.rates || !scenario.credit) throw new BlockedError('INVALID_INPUT', 'scenario with rates and credit is required');
  const gov = { ...DEFAULT_GOVERNANCE, ...(input.governance || {}) };
  const rateBps = rateNodesBp(scenario.rates);
  if (rateBps.some(bp => !Number.isFinite(bp) || Math.abs(bp) > gov.maxAbsRateShiftBp)) throw new BlockedError('SCENARIO_OUT_OF_LIMITS', `Rate shift beyond +/-${gov.maxAbsRateShiftBp}bp`, { rateBps });
  if (!Number.isFinite(scenario.credit.bp) || scenario.credit.bp < gov.minCreditShiftBp || scenario.credit.bp > gov.maxCreditShiftBp) throw new BlockedError('SCENARIO_OUT_OF_LIMITS', `Credit shift outside [${gov.minCreditShiftBp}, ${gov.maxCreditShiftBp}]bp`, { creditBp: scenario.credit.bp });

  const curve = marketData && marketData.curve;
  const spreads = marketData && marketData.spreads;
  if (!curve || typeof curve.asOf !== 'string' || !Array.isArray(curve.points) || curve.points.length === 0) throw new BlockedError('MARKET_DATA_MISSING', 'Zero curve missing', { field: 'curve' });
  if (!spreads || typeof spreads.asOf !== 'string' || !spreads.byRating || typeof spreads.byRating !== 'object') throw new BlockedError('MARKET_DATA_MISSING', 'Credit spreads missing', { field: 'spreads' });
  checkFresh('curve', curve.asOf, asOf, gov);
  checkFresh('spreads', spreads.asOf, asOf, gov);

  const baseZeroAt = interpolateZero(curve.points);
  const shiftAt = rateShiftBpAt(scenario.rates);
  const scenarioZeroAt = t => baseZeroAt(t) + shiftAt(t) / 10000;
  const positions = client.portfolio.map(p => validatePosition(p, asOf));
  const creditBp = scenario.credit.bp;

  const rows = positions.map(pos => {
    const spreadBp = pos.rating === 'GOV' ? 0 : requireSpread(spreads.byRating, pos.rating);
    const base = priceBond(pos, asOf, baseZeroAt, spreadBp);
    const scen = priceBond(pos, asOf, scenarioZeroAt, spreadBp + (pos.rating === 'GOV' ? 0 : creditBp));
    const scale = pos.notional / 100;
    const baseMv = base.clean * scale;
    const scenMv = scen.clean * scale;
    const pnl = scenMv - baseMv;
    const { dv01, cs01 } = computeExposures(pos, asOf, baseZeroAt, spreadBp);
    return {
      id: pos.id, issuer: pos.issuer, sector: pos.sector, rating: pos.rating, coupon: pos.coupon,
      maturity: pos.maturity, notional: pos.notional, yearsToMaturity: base.T,
      baseCleanPrice: base.clean, scenarioCleanPrice: scen.clean,
      baseMv, scenMv, pnl, pnlPct: baseMv ? (pnl / baseMv) * 100 : 0, dv01, cs01,
    };
  });

  const totals = sumRows(rows);
  for (const r of rows) r.contributionPct = totals.pnl ? (r.pnl / totals.pnl) * 100 : 0;
  const drivers = [...rows].sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl)).slice(0, 3);

  const result = {
    status: 'OK',
    blocked: null,
    client: { id: client.id, name: client.name },
    asOf,
    marketDataAsOf: { curve: curve.asOf, spreads: spreads.asOf },
    scenario: { id: scenario.id, name: scenario.name, description: scenario.description || '', source: scenario.source || 'catalog', rates: scenario.rates, credit: scenario.credit },
    totals,
    positions: rows,
    drivers,
    facts: [],
    meta: { engineVersion: ENGINE_VERSION, factsHash: '', scenarioHash: '' },
  };
  result.facts = buildFacts(result);
  guardFinite(result);
  result.meta.factsHash = hashString(stableStringify(result.facts.map(f => [f.id, f.text])));
  result.meta.scenarioHash = hashString(stableStringify({ id: scenario.id, rates: scenario.rates, credit: scenario.credit }));
  return result;
}

function sumRows(rows) {
  const sum = k => rows.reduce((s, r) => s + r[k], 0);
  const baseMv = sum('baseMv');
  const scenMv = sum('scenMv');
  const dv01 = sum('dv01');
  const cs01 = sum('cs01');
  const pnl = scenMv - baseMv;
  return { baseMv, scenMv, pnl, pnlPct: baseMv ? (pnl / baseMv) * 100 : 0, dv01, cs01, effDuration: baseMv ? (dv01 / baseMv) * 10000 : 0, positions: rows.length };
}

// ---------- facts (engine-owned numbers; the only numeric source the narrative may quote) ----------

function round(x, d) {
  const f = Math.pow(10, d);
  return Math.round(x * f) / f;
}

function withCommas(intStr) {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function fmtMoney(n, { sign = false, decimals = 0 } = {}) {
  const neg = n < 0 || Object.is(n, -0);
  const abs = Math.abs(n);
  const body = decimals ? abs.toFixed(decimals) : withCommas(String(Math.round(abs)));
  return (neg ? '-' : sign ? '+' : '') + '$' + body;
}

function fmtMoneyM(n) {
  return fmtMoney(n, { sign: true, decimals: 2 }) + 'm';
}

function fmtPct(n, sign = true) {
  const r = round(n, 2);
  return (r > 0 && sign ? '+' : '') + r.toFixed(2) + '%';
}

function fmtBp(bp) {
  return (bp > 0 ? '+' : '') + bp + ' bp';
}

function scenarioRateText(scenario) {
  if (scenario.rates.type === 'parallel') return fmtBp(scenario.rates.bp);
  return scenario.rates.points.map(p => `${p.bp > 0 ? '+' : ''}${p.bp} bp at ${p.t}y`).join(' to ');
}

function fact(id, label, text, value, unit) {
  return { id, label, text, value, unit };
}

function issuerLabel(p) {
  return `${p.issuer} ${p.coupon.toFixed(2)}% ${p.maturity.slice(0, 4)}`;
}

// Signed facts only. Publishing absolute values would let a sign flip ("a gain of $X" for a loss) pass
// the allow-list; strictness here is the point. The narrative must keep the engine's sign verbatim.
function pushPnlFacts(f, prefix, label, pnl, pnlPct, withM) {
  f.push(fact(`${prefix}.pnl`, `${label} P&L`, fmtMoney(pnl, { sign: true }), pnl, 'USD'));
  if (pnlPct !== undefined) f.push(fact(`${prefix}.pnl_pct`, `${label} P&L %`, fmtPct(pnlPct), pnlPct, 'pct'));
  if (withM) f.push(fact(`${prefix}.pnl_m`, `${label} P&L ($m)`, fmtMoneyM(pnl / 1e6), pnl / 1e6, 'USDm'));
}

function buildFacts(r) {
  const f = [];
  const t = r.totals;
  f.push(fact('client.name', 'Client', r.client.name, null, 'text'));
  f.push(fact('market.as_of', 'Market data as of', r.marketDataAsOf.curve, null, 'date'));
  f.push(fact('scenario.name', 'Scenario', r.scenario.name, null, 'text'));
  f.push(fact('scenario.rate_shift', 'Rate shift', scenarioRateText(r.scenario), null, 'bp'));
  f.push(fact('scenario.credit_shift', 'Credit spread shift', fmtBp(r.scenario.credit.bp), r.scenario.credit.bp, 'bp'));
  f.push(fact('portfolio.positions', 'Positions', String(t.positions), t.positions, 'count'));
  f.push(fact('portfolio.base_mv', 'Base market value', fmtMoney(t.baseMv), t.baseMv, 'USD'));
  f.push(fact('portfolio.scenario_mv', 'Scenario market value', fmtMoney(t.scenMv), t.scenMv, 'USD'));
  pushPnlFacts(f, 'portfolio', 'Portfolio', t.pnl, t.pnlPct, true);
  f.push(fact('portfolio.dv01', 'DV01 (rates)', fmtMoney(t.dv01) + ' per bp', t.dv01, 'USD/bp'));
  f.push(fact('portfolio.cs01', 'CS01 (credit spreads)', fmtMoney(t.cs01) + ' per bp', t.cs01, 'USD/bp'));
  f.push(fact('portfolio.duration', 'Effective duration', t.effDuration.toFixed(2) + ' years', t.effDuration, 'years'));
  const ordinals = ['Top driver', 'Second driver', 'Third driver'];
  r.drivers.forEach((d, i) => {
    f.push(fact(`driver.${i + 1}.name`, ordinals[i], issuerLabel(d), null, 'text'));
    pushPnlFacts(f, `driver.${i + 1}`, ordinals[i], d.pnl, undefined, true);
  });
  r.positions.forEach(p => {
    f.push(fact(`position.${p.id}.name`, 'Holding', issuerLabel(p), null, 'text'));
    pushPnlFacts(f, `position.${p.id}`, issuerLabel(p), p.pnl, p.pnlPct, false);
  });
  return f;
}
