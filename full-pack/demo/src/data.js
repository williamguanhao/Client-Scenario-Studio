// data.js — SYNTHETIC data only.
// No real clients, securities, prices, bank names or internal systems.
// Issuer names are fictional; "US Treasury" is an asset-class label with invented terms.
// Nothing here is market data. Everything built from it is shown under a SIMULATED watermark.

export const DEMO_VALUATION_DATE = '2026-12-18';

export const SYNTHETIC_MARKET_DATA = {
  curve: {
    asOf: '2026-12-18',
    source: 'SYNTHETIC zero curve, semi-annual compounded, percent',
    points: [
      { t: 0.25, rate: 3.8 },
      { t: 0.5, rate: 3.7 },
      { t: 1, rate: 3.6 },
      { t: 2, rate: 3.65 },
      { t: 3, rate: 3.75 },
      { t: 5, rate: 3.95 },
      { t: 7, rate: 4.1 },
      { t: 10, rate: 4.25 },
      { t: 20, rate: 4.55 },
      { t: 30, rate: 4.65 },
    ],
  },
  spreads: {
    asOf: '2026-12-18',
    source: 'SYNTHETIC Z-spreads by rating bucket, bp',
    byRating: { AAA: 35, AA: 55, A: 85, BBB: 125, BB: 300 },
  },
};

export const SYNTHETIC_CLIENTS = [
  {
    id: 'northwind',
    name: 'Northwind Mutual Insurance',
    type: 'Insurer (synthetic)',
    brief: 'Long-duration liability profile; holds government and investment-grade credit.',
    portfolio: [
      { id: 'NW-01', issuer: 'US Treasury', sector: 'Sovereign', rating: 'GOV', coupon: 4.25, maturity: '2036-08-15', notional: 40000000 },
      { id: 'NW-02', issuer: 'Aldergate Industries', sector: 'Industrials', rating: 'A', coupon: 4.6, maturity: '2033-05-15', notional: 25000000 },
      { id: 'NW-03', issuer: 'Brightwater Utilities', sector: 'Utilities', rating: 'BBB', coupon: 5.1, maturity: '2031-11-15', notional: 20000000 },
      { id: 'NW-04', issuer: 'Cedarmont Financial', sector: 'Financials', rating: 'A', coupon: 5.35, maturity: '2029-02-15', notional: 15000000 },
      { id: 'NW-05', issuer: 'Dunescape REIT', sector: 'Real Estate', rating: 'BBB', coupon: 5.8, maturity: '2032-08-15', notional: 10000000 },
      { id: 'NW-06', issuer: 'US Treasury', sector: 'Sovereign', rating: 'GOV', coupon: 4.0, maturity: '2029-02-15', notional: 20000000 },
    ],
  },
  {
    id: 'harborview',
    name: 'Harborview Pension Fund',
    type: 'Pension fund (synthetic)',
    brief: 'Mixed government, investment-grade and high-yield credit.',
    portfolio: [
      { id: 'HV-01', issuer: 'US Treasury', sector: 'Sovereign', rating: 'GOV', coupon: 4.1, maturity: '2031-02-15', notional: 30000000 },
      { id: 'HV-02', issuer: 'Aldergate Industries', sector: 'Industrials', rating: 'A', coupon: 4.9, maturity: '2035-05-15', notional: 20000000 },
      { id: 'HV-03', issuer: 'Eastfield Retail', sector: 'Consumer', rating: 'BB', coupon: 6.4, maturity: '2030-08-15', notional: 12000000 },
      { id: 'HV-04', issuer: 'Brightwater Utilities', sector: 'Utilities', rating: 'BBB', coupon: 5.25, maturity: '2028-11-15', notional: 18000000 },
      { id: 'HV-05', issuer: 'Northgate Media', sector: 'Media', rating: 'BB', coupon: 6.75, maturity: '2029-05-15', notional: 10000000 },
    ],
  },
  {
    id: 'silverline',
    name: 'Silverline Asset Management',
    type: 'Asset manager (synthetic)',
    brief: 'Shorter duration, credit-focused.',
    portfolio: [
      { id: 'SL-01', issuer: 'US Treasury', sector: 'Sovereign', rating: 'GOV', coupon: 4.3, maturity: '2028-02-15', notional: 25000000 },
      { id: 'SL-02', issuer: 'Cedarmont Financial', sector: 'Financials', rating: 'A', coupon: 4.8, maturity: '2030-08-15', notional: 15000000 },
      { id: 'SL-03', issuer: 'Brightwater Utilities', sector: 'Utilities', rating: 'BBB', coupon: 5.05, maturity: '2027-11-15', notional: 20000000 },
      { id: 'SL-04', issuer: 'Harborlane Transport', sector: 'Industrials', rating: 'AA', coupon: 4.55, maturity: '2032-02-15', notional: 10000000 },
    ],
  },
];

// Governed scenario catalog. Shocks are still re-validated by the engine against limits.
export const SYNTHETIC_SCENARIOS = [
  { id: 'rates_up_50', name: 'Rates +50bp parallel', description: 'Hawkish repricing: yields rise across the curve.', rates: { type: 'parallel', bp: 50 }, credit: { bp: 0 } },
  { id: 'rates_down_50', name: 'Rates -50bp parallel', description: 'Growth scare: yields fall across the curve.', rates: { type: 'parallel', bp: -50 }, credit: { bp: 0 } },
  { id: 'bear_steepener', name: 'Bear steepener (+25bp at 2y to +75bp at 30y)', description: 'Term premium repricing; long end sells off more.', rates: { type: 'tenor', points: [{ t: 2, bp: 25 }, { t: 30, bp: 75 }] }, credit: { bp: 0 } },
  { id: 'bull_flattener', name: 'Bull flattener (-50bp at 2y to -10bp at 30y)', description: 'Cut cycle priced at the front end.', rates: { type: 'tenor', points: [{ t: 2, bp: -50 }, { t: 30, bp: -10 }] }, credit: { bp: 0 } },
  { id: 'credit_wide_100', name: 'Credit spreads +100bp', description: 'Spread widening across corporate buckets.', rates: { type: 'parallel', bp: 0 }, credit: { bp: 100 } },
  { id: 'risk_off', name: 'Rates +50bp and credit +100bp', description: 'Inflation shock with wider spreads.', rates: { type: 'parallel', bp: 50 }, credit: { bp: 100 } },
];

export const DEMO_USERS = {
  rm: { id: 'demo.rm', name: 'Demo RM', role: 'rm', entitlements: ['northwind', 'harborview'] },
  desk: { id: 'demo.desk', name: 'Demo desk approver', role: 'desk', entitlements: ['northwind', 'harborview', 'silverline'] },
};
