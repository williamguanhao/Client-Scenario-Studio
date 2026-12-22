# Engine methodology, assumptions and limits

*Stand-in for a production Quant/risk scenario service. Pure functions, no I/O, no clock, no randomness. Source: `demo/src/engine.js`.*

## What the engine does

For every position it **fully reprices** every cash flow under the shifted curve. There is no duration approximation in the P&L. Sensitivities are reported separately and also computed by repricing.

### Discounting

- Zero curve: synthetic, semi-annual compounded, percent at tenors 0.25y … 30y. Piecewise-linear in rate vs tenor; flat extrapolation at both ends.
- Discount factor for a cash flow at time *t* (years) with zero rate *z(t)* and Z-spread *s* (decimal): `DF = (1 + (z + s)/2)^(−2t)`.
- Day count for time to maturity: ACT/365 on calendar dates.

### Bonds

- Semi-annual coupons on equal 0.5y steps back from maturity (stylised schedule, not real coupon dates).
- Per 100 notional: `dirty = Σ (c/2)·DF(t_k) + 100·DF(T)`.
- Accrued: linear fraction of the period elapsed, `((0.5 − t₁)/0.5)·(c/2)`, where `t₁` is the first coupon time. `clean = dirty − accrued`.
- Accrued is constant across scenarios at a fixed valuation date, so it cancels in P&L.

### Scenarios

- Rates: parallel shift in bp, or piecewise-linear shift by tenor (flat outside the nodes). Applied to the zero curve: `z′(t) = z(t) + shift(t)/10 000`.
- Credit: parallel Z-spread shock applied to every non-government position in bp (per-bucket shocks are a trivial extension).
- P&L per position: `(clean_scenario − clean_base) × notional/100`. Portfolio P&L is the exact sum of rows.

### Sensitivities

- `DV01 = (P(z − 1bp) − P(z + 1bp)) / 2` — central-difference bump-and-reprice of the whole curve.
- `CS01` — same, bumping the spread by ±1bp. Zero for government bonds.
- Effective duration: `DV01 / MV × 10 000`.

**Why per-position CS01 equals DV01 here.** In a Z-spread model the discount rate is `z + s`. Bumping `z` by 1bp everywhere and bumping `s` by 1bp everywhere add the same 1bp to every discount rate, so the price change is identical by construction. They diverge in production models (OAS, optionality, non-parallel benchmark curves). The UI states this under the table so nobody has to ask.

## Guards and their order (fail closed)

| Order | Check | Code | Why this order |
|---|---|---|---|
| 1 | Input shape | `INVALID_INPUT` | cannot evaluate anything without it |
| 2 | **Entitlement** | `ENTITLEMENT_DENIED` | before anything else about the client is touched; an unauthorized user learns nothing, not even whether the scenario was valid |
| 3 | Scenario limits (catalog entries are re-validated) | `SCENARIO_OUT_OF_LIMITS` | never clamp; a tampered catalog cannot widen the limits |
| 4 | Market data present | `MARKET_DATA_MISSING` | never default a spread to zero |
| 5 | Market data fresh / not from the future | `MARKET_DATA_STALE`, `MARKET_DATA_FROM_FUTURE` | point-in-time discipline ([K-0005](../../../../knowledge/notes/K-0005-lookahead-in-sample.md)) |
| 6 | Positions valid | `INVALID_POSITION` | matured, zero/negative notional, missing coupon |
| 7 | Output finite | `ENGINE_NUMERIC_ERROR` | defence in depth if any upstream check is skipped |

Limits live in `DEFAULT_GOVERNANCE` and can be passed explicitly (eval G09 proves the override is config, not hard-coded): rate shift ±200bp per node, credit −100…+300bp, market data ≤ 1 day old.

## Facts and the narrative validator

- After a successful run the engine publishes a flat list of **facts** (`{id, label, text, value, unit}`) — 41 for the default book. Facts are the only numbers the narrative may quote. Each P&L is published in dollars and in `$m`; E15 asserts that every `$m` text equals the dollar value divided by 1e6 (added after FC-0007, when a mis-scaled `$m` fact was found by reading the published facts — the eval had not covered that field).
- Facts are **signed only**. Publishing absolute values would let "a gain of $X" pass for a loss; the validator therefore requires the engine's sign verbatim.
- `numericTokens` canonicalises: unicode minus → `-`, dates `2026-12-18` → `2026`, `12`, `18`, thousands separators removed, currency symbols allowed between sign and digits, risk-metric identifiers (`DV01`, `CS01`, `PV01`) stripped because they carry digits but are not numbers.
- A draft **passes** only if every numeric token is in the allow-list built from the facts, no prohibited phrase appears (advice, guarantees, predictions), and it is ≤ 160 words. Line-leading enumerators (`1.`, `2)`) are structure, not facts.
- Hashes: FNV-1a (two seeds, 16 hex) over the facts and the scenario — deterministic across Node and browsers, non-cryptographic. Production: SHA-256 in an immutable store.

### Known limits of the validator (say them before the interviewer does)

| Limit | Example | Why it is acceptable |
|---|---|---|
| **Attribution** | A draft that puts issuer A's legitimate P&L under issuer B passes | The number is real; only a human reviewer can judge the sentence. That is why approval is not a formality |
| **Unit-blind** | "65,772" written as "65,772%" passes | Units are published in the facts; tightening this is a documented next step (unit binding per fact) |
| **Strict by design** | "$2.35m" for "$2,345,678", or "a loss of $X" without the minus, is rejected | Re-expression is where rounding errors are born; if a format is wanted, the engine publishes it (facts already include signed `$m` for portfolio and drivers) |
| **Small integers** | "2–3 points" is rejected | Enumerators are allowed; ranges are not. The prompt forbids them |

## What is deliberately not modelled

OAS and optionality; FX; non-parallel credit curves; rating transition and default; repo/funding; real coupon calendars and day-count conventions; accrued on 30/360; settlement lag; taxes. Every one of these belongs behind the [service contract](scenario-service-contract.md), not in this stand-in.

## How the numbers are proven

Three golden values were derived by hand as closed forms and evaluated with Python `Decimal` (40 digits) **independently of the engine**, then hard-coded in `eval/run_eval.mjs`:

| Oracle | Closed form | Value |
|---|---|---|
| 2y zero-coupon, flat 3.65% | `100 / (1 + 0.0365/2)^(2·731/365)` | 93.01206513287269… |
| Zero on the synthetic curve, T = 1461/365 | `100 / (1 + z/2)^(2T)`, `z = 3.75% + ((T − 3)/2)·0.20%` | 85.84286277613682… |
| Par-bond identity, coupon = yield = 3.95% | `dirty = 100·(1+i)^(1 − 2t₁)`; `clean = dirty − accrued` | 99.99989441576280… |

The par-bond identity is what caught the first engine version's 100× coupon-scaling bug (engine said 82.4). The suite then adds reconciliation checks (DV01 × 50bp vs full repricing within a convexity band), exact no-op for a zero shock, additivity, determinism, and 27 mutants that must each be caught.

## Reproduce

```bash
node eval/run_eval.mjs                                   # 42 cases + 27 mutants, ~0.6 s
node --input-type=module -e "import('./demo/src/engine.js').then(m => console.log(m.interpolateZero([{t:1,rate:3.6},{t:2,rate:3.65}])(1.5)))"   # 0.03625
```
