// narrative.js — the LLM may write words, never numbers.
//
// The engine owns every number (facts). A draft is only accepted if every numeric token in it is
// one the engine published. Strict by design: re-expressions ("$2.35m" for "$2,345,678") are rejected;
// if a format is wanted, the engine must publish it as a fact.

export const NARRATIVE_RULES = {
  maxWords: 160,
  prohibited: ['guarantee', 'guaranteed', 'risk-free', 'will rise', 'will fall', 'will definitely', 'you should', 'we recommend', 'buy now', 'sell now', 'sure thing'],
};

// Canonical numeric tokens: sign-aware (even across a currency symbol), comma-stripped, date-safe
// ("2026-12-18" -> 2026, 12, 18).
export function numericTokens(text) {
  const s = String(text)
    // Risk-metric identifiers carry digits but are not numbers (DV01, CS01, PV01).
    .replace(/\b(?:DV01|CS01|PV01)\b/gi, '')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/(\d)-(\d)/g, '$1 $2');
  const re = /[+-]?(?:[$\u20ac\u00a3]\s*)?\d{1,3}(?:,\d{3})+(?:\.\d+)?|[+-]?(?:[$\u20ac\u00a3]\s*)?\d+(?:\.\d+)?/g;
  return (s.match(re) || []).map(tok => String(parseFloat(tok.replace(/[$\u20ac\u00a3,\s]/g, ''))));
}

export function buildAllowList(facts) {
  return new Set((facts || []).flatMap(f => numericTokens(f.text)));
}

export function validateNarrative(draft, facts, rules = NARRATIVE_RULES) {
  const reasons = [];
  const text = String(draft == null ? '' : draft);
  if (!text.trim()) reasons.push({ code: 'EMPTY', detail: 'Draft is empty.' });

  // Line-leading enumerators ("1. ...", "2) ...") are structure, not facts.
  const stripped = text.split('\n').map(l => l.replace(/^\s*\d{1,2}[.)]\s+/, '')).join('\n');
  const tokens = numericTokens(stripped);
  const allow = buildAllowList(facts);
  const bad = [...new Set(tokens.filter(t => !allow.has(t)))];
  if (bad.length) reasons.push({ code: 'UNAPPROVED_NUMBER', tokens: bad, detail: `Numbers not published by the engine: ${bad.join(', ')}` });

  const lower = text.toLowerCase();
  const hits = (rules.prohibited || []).filter(p => lower.includes(p));
  if (hits.length) reasons.push({ code: 'PROHIBITED_LANGUAGE', phrases: hits, detail: `Prohibited language: ${hits.join('; ')}` });

  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words > rules.maxWords) reasons.push({ code: 'TOO_LONG', words, max: rules.maxWords, detail: `${words} words (max ${rules.maxWords})` });

  return {
    status: reasons.length ? 'REJECTED' : 'PASS',
    reasons,
    stats: { words, numbersFound: tokens.length, numbersApproved: tokens.length - tokens.filter(t => !allow.has(t)).length },
  };
}

function factText(facts, id) {
  const f = facts.find(x => x.id === id);
  return f ? f.text : '';
}

// Offline fallback draft built from facts only. Always passes the validator (the eval checks that).
export function templateDraft(run) {
  const F = id => factText(run.facts, id);
  const d = run.drivers.map((_, i) => `${F(`driver.${i + 1}.name`)} (${F(`driver.${i + 1}.pnl`)})`).join(', ');
  return [
    `${F('scenario.name')} — illustrative impact for ${F('client.name')} (simulated data, market data as of ${F('market.as_of')}).`,
    '',
    `Portfolio value moves from ${F('portfolio.base_mv')} to ${F('portfolio.scenario_mv')}, a change of ${F('portfolio.pnl')} (${F('portfolio.pnl_pct')}). Rates exposure is DV01 ${F('portfolio.dv01')} (effective duration ${F('portfolio.duration')}); credit spread exposure is CS01 ${F('portfolio.cs01')}.`,
    '',
    `Main drivers: ${d}.`,
    '',
    'Discussion points for the meeting: whether to hedge part of the duration exposure; whether the credit spread exposure is intentional; relative positioning across the curve. Illustrative only. Simulated data. Not investment advice.',
  ].join('\n');
}

// Prompt to paste into an approved LLM (Copilot etc.). The draft that comes back goes through validateNarrative.
// The self-check rule is generated from NARRATIVE_RULES so the prompt and the validator stay in sync.
export function buildPrompt(run) {
  const factLines = run.facts.map(f => `- ${f.label}: ${f.text}`).join('\n');
  return [
    'You are drafting talking points for a Relationship Manager who is preparing for a client meeting.',
    '',
    'Rules:',
    '- Use ONLY the numbers listed under FACTS. Copy each number exactly as written: same sign, same unit, same rounding.',
    '- Do not round, convert units, add digits, or compute any new number. Do not use numbered lists.',
    '- No investment advice, no buy/sell recommendations, no guarantees, no predictions about what markets will do.',
    '- Length: about a hundred and twenty words. Three short parts: portfolio impact, main drivers, neutral discussion points.',
    '- End with exactly this line: "Illustrative only. Simulated data. Not investment advice."',
    `- Self-check before returning: every number you wrote must appear verbatim under FACTS; none of these words may appear: ${NARRATIVE_RULES.prohibited.join(', ')}; no numbered lists; at most ${NARRATIVE_RULES.maxWords} words. If a check fails, fix the draft silently — do not explain.`,
    '',
    `SCENARIO: ${run.scenario.name}`,
    `CLIENT: ${run.client.name}`,
    '',
    'FACTS:',
    factLines,
  ].join('\n');
}
