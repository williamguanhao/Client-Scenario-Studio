# USAGE — step-by-step walkthrough

Open `client-scenario-engine.xlsx` in desktop Excel / WPS / LibreOffice.

## The 9 sheets

| Sheet | What it is | Do you touch it |
|---|---|---|
| README | Usage notes | read once |
| MarketData | Synthetic curve + spreads; **valuation date `C4`**, **market-data date `C6`** | when data date changes |
| **Controls** | Three guards + overall status `C11` | look, don't edit |
| **Positions** | Positions + **three yellow scenario cells `B15/C15/D15`** | ✏️ main input |
| Cashflows | Per-cash-flow engine, every cell a formula | look |
| Results | KPIs + positions table + top-3 drivers | look |
| **Facts** | 41 published facts + the yellow `PROMPT` cell `B19` | ✏️ copy it |
| **Narrative** | Draft collection (one row per draft) | ✏️ paste drafts |
| Review | 35 checks pinned to the tested engine | must stay PASS |

## Step 0 — confirm the controls are green (10 s)

`Controls` sheet: `C8/C9/C10` = `PASS`, `C11` = `PASS`; `Results!B3` shows `CONTROL STATUS: PASS`.

**Try fail-closed (optional, 1 min):** set `Positions!B15` from 50 to **250** → `Controls!C10`
shows `BLOCKED: scenario exceeds limits`, `C11` = `BLOCKED`, every number on `Results` blanks,
the prompt cell becomes `BLOCKED — resolve Controls before copying the prompt`, `Review` shows
BLOCKED. Set it back to 50. That is "no limits, no numbers".

## Step 1 — pick a scenario (`Positions`)

Yellow cells: **B15** = rate bp at the 2y point, **C15** = rate bp at the 30y point,
**D15** = credit bp. Copy any preset row from the table below (rows 19–24):

| Scenario | B15 | C15 | D15 |
|---|---|---|---|
| Rates +50bp parallel | 50 | 50 | 0 |
| Rates −50bp parallel | −50 | −50 | 0 |
| Bear steepener | 25 | 75 | 0 |
| Bull flattener | −50 | −10 | 0 |
| Credit spreads +100bp | 0 | 0 | 100 |
| Risk off (+50bp & +100bp) | 50 | 50 | 100 |

Everything recalculates. Check `Results` (KPIs, positions, drivers) and confirm `Review`
still shows 32 PASS + 3 OK.

## Step 2 — get the prompt for Copilot (`Facts`)

1. Click the yellow **PROMPT cell (`Facts!B19`)** → `Ctrl+C` (the whole text copies even if
   the display is clipped).
2. Paste into your approved Copilot (or any LLM) in a **new conversation**.

The prompt already contains the rules (copy numbers verbatim, no advice/guarantee language,
~120 words, fixed disclaimer line) plus SCENARIO, CLIENT and the 41 facts.

⚠️ Give the model the facts, never the whole workbook — the `Review` tab holds reference
values you do not want quoted.

## Step 3 — backfill drafts (`Narrative`)

For each returned draft, **unedited**, one row:

- **C** — scenario note (e.g. `rates_up_50`)
- **D/E/F** — the three bp values that were set when that draft was generated
- **G** — the draft text
- **H** — notes (date / model / follow-ups)

Rejected drafts are data too — paste them as they came back. Aim for 2–3 scenarios ×
3–5 drafts ≈ 10 rows.

## Step 4 — score them

```bash
python3 narrative_eval.py client-scenario-engine.xlsx
```

Sample output:

```
== Narrative eval — 4 drafts scored, 5 rows read ==
row  7  PASS      words 102  numbers 18/18  Rates +50bp parallel (+50/+50/0)
row  8  REJECTED  words  44  numbers 1/4  Rates +50bp parallel (+50/+50/0)
          UNAPPROVED_NUMBER: Numbers not published by the engine: 3.2, -2.5, 1.5
          PROHIBITED_LANGUAGE: Prohibited language: we recommend
Pass rate: 3/4 (75%)   reason histogram: ...
results written: results/llm-narrative-excel-latest.json
```

Every draft is scored against the facts **for its own scenario** (that is why D/E/F must be
filled correctly), with the same validator as the full system: every numeric token must be
published by the engine (sign-exact), no advice/guarantee language, ≤ 160 words.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Results` suddenly blank, prompt shows BLOCKED | A control fired — read `Controls!C8/C9/C10`, fix the input (stale data → update `MarketData!C6`; over-limit → adjust the yellow cells) |
| `Review` shows FAIL | Only the two rows marked DEFAULT-SCENARIO may fail when you change the scenario (expected). Any other FAIL means a formula was touched — stop and check |
| Validator rejected a draft | That is the system working: read the reasons (e.g. `3.2` = the model rounded), log it in Notes |
| Want to see how a number is built | `Cashflows` — every cell is a formula, traceable end to end |

## Three disciplines

1. Give the model the facts, never the workbook.
2. Paste drafts back **unedited** — rejected samples are as valuable as passing ones.
3. All numbers are SYNTHETIC; the real deployment's entitlement / four-eyes / audit live in the
   app layer (see `../full-pack/`).
