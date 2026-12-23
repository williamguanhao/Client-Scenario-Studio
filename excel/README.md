# Client Scenario Studio — Excel edition

A deterministic client-scenario briefing workflow that runs entirely in one Excel workbook:
a formula-transparent pricing engine, the exact prompt an LLM (Copilot) is allowed to see,
a draft-collection tab, and a script that scores every draft exactly the way the full system's
validator does.

All data is SYNTHETIC — fictional issuers, an invented curve and spreads. Nothing here is
market data, a real client, or a real bank.

## Files

| File | Role |
|---|---|
| `client-scenario-engine.xlsx` | The whole workflow (README, MarketData, Positions, Cashflows, Results, Facts, Narrative, Review sheets) |
| `narrative_eval.py` | Scores the drafts collected on the Narrative tab — pure Python stdlib |
| `control_guards.py` | Reference policy for the synthetic control checks (freshness / completeness / limits) — the workbook applies the same rules with formulas |
| `test_control_guards.py` | Control regression tests: policy + workbook gates + fail-closed behaviour (`python3 -m unittest test_control_guards -v`; openpyxl needed for the test only) |

A click-by-click walkthrough with exact cell references: [USAGE.md](USAGE.md).

## How to use

1. **Check controls first** — open the `Controls` sheet. The overall status must be `PASS`. It checks market-data freshness, required inputs, and scenario limits; a blocked check blanks computed results and replaces the prompt with a BLOCKED notice. The controls are synthetic fail-closed checks, not production authorization. These are synthetic demo controls, not production authorization.
2. **Run a scenario** — open the workbook, `Positions` sheet, set the three yellow cells (rate bp @ 2y, rate bp @ 30y, credit bp; the governed presets are listed right below). Rate shifts are limited to ±200 bp and credit shift to ±300 bp. Every sheet recalculates. The `Review` tab must stay PASS — it pins the numbers to the tested reference engine.
3. **Get the prompt** — `Facts` sheet, copy the yellow `PROMPT` cell. It is generated from the engine's published facts and already contains the rules: copy numbers verbatim, no advice or guarantee language, about 120 words.
4. **Collect drafts** — paste the prompt into your approved Copilot (or any LLM), then paste each returned draft **unedited** into the `Narrative` tab (column G) together with the three bp values it was generated under (columns D–F, one row per draft).

Give the model the facts, never the whole workbook.

## Run the eval

```bash
python3 narrative_eval.py client-scenario-engine.xlsx
```

- pure Python stdlib — no installs, no network
- validates each draft against the facts **for its own scenario**; the mirror reproduces the
  engine's 41 published facts byte-for-byte, and a golden-hash self-check aborts the run if
  that ever drifts
- prints per-row verdicts, pass rate and reason histogram; writes `results/llm-narrative-excel-latest.json`

Every draft is checked for: numeric tokens that the engine published (sign-exact — no rounding,
no unit conversion), prohibited advice/guarantee language, and the 160-word cap.

Known blind spot, by design: a draft can swap two legal numbers between bonds and still pass
the mechanical check. The validator is a gate, not a reviewer — human (four-eyes) approval
stays mandatory.

## What is deliberately not in this folder

The full governance layer (entitlement enforcement, four-eyes approval, audit hashes) and the
42-case eval suite with mutation checks live in [`../full-pack/`](../full-pack/). The Excel
controls are synthetic fail-closed checks for freshness, completeness, and scenario limits,
not production authorization; the workbook is an Excel mirror of the scenario engine.

## Control regression tests

```bash
python3 -m unittest test_control_guards -v
```

This checks the workbook's control formulas/gates and the corresponding freshness,
completeness, and scenario-limit policy. `openpyxl` is needed for this test only; the
workbook workflow and narrative eval do not require it.
