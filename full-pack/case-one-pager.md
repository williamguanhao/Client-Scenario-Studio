# Client Scenario Studio — one-page case

*Synthetic-data portfolio case · built 2026-12-20 · everything here is simulated; no bank, client or market data.*

## Problem (as-is)

A Relationship Manager preparing for a client meeting needs three things: the portfolio's exposure under a few scenarios, the two or three positions driving the result, and talking points they can say out loud. Today that means emailing the desk or Quant for numbers, waiting, pasting into Excel, and writing the narrative by hand. Numbers go stale between the request and the meeting, there is no record of which number was shown to whom, and the quality of the talking points depends on the RM's time that day.

## Why not the simpler options

| Option | Why it is not enough | What it does teach |
|---|---|---|
| Excel template | Already exists; no entitlements, no audit, no narrative | Keep the calculation; add the workflow around it |
| Copilot chat alone | Fast words, but the model invents or re-rounds numbers and nothing is approved | LLM is good at narrative; it must not own numbers |
| Autonomous agent | Unjustified risk and complexity for a 3-step, rule-bound process | Workflow first; agent only where the path cannot be written down ([K-0007](../../../knowledge/notes/K-0007-workflow-first-decision.md)) |

## Redesign (to-be): a workflow with one bounded LLM step

```
1 Select client ──► 2 Pick governed scenario ──► 3 Deterministic engine ──► 4 Grounded narrative ──► 5 Review & approve ──► 6 Export + audit
  (entitlement-      (limits enforced,           (full repricing;            (LLM writes words;        (RM validates,        (blocked until
   gated; no data     never clamped)              engine owns every           validator rejects any       desk approves;        APPROVED; record
   if denied)                                    number)                     number it did not          requester ≠ approver) binds facts/draft hashes)
                                                                            publish)
```

Worked example (synthetic, in the demo): Northwind Mutual Insurance, $130m notional, 6 positions. *Rates +50bp parallel*: value $130,406,854 → $127,176,278, **P&L −$3,230,575 (−2.48%)**, DV01 $65,772/bp, effective duration 5.04y. Top driver: US Treasury 4.25% 2036 (−$1,541,510).

## Build vs route

| Route (do not rebuild) | Build (the thin, valuable layer) |
|---|---|
| Pricing / scenario engine → Quant/risk service behind the [contract](docs/scenario-service-contract.md) | Entitlement-gated client selection; governed scenario catalog; facts contract; narrative validator; four-eyes approval; audit record; telemetry |
| Market data, client master, entitlement master, approval system | The stand-in engine in this demo exists only to make the seam testable |

What I deliberately did **not** build: a pricing library, a free-form chatbot, a "summary layer" the model will absorb (build triggers and work items, not summaries).

## Controls (fail closed)

- **Entitlement first**: an unauthorized user learns nothing, not even whether the scenario was valid.
- **Data**: missing → `MARKET_DATA_MISSING` (never a silent zero); older than the governed age → `MARKET_DATA_STALE`; dated after the valuation date → `MARKET_DATA_FROM_FUTURE`.
- **Scenario**: catalog + limits; out-of-limit shocks are blocked, boundary shocks pass unclamped; a tampered catalog entry is re-validated.
- **Narrative**: every number in a draft must be one the engine published, with the same sign and rounding; advice, guarantees and predictions are rejected; ≤160 words.
- **Approval**: RM validates and requests; only the desk approves; the requester can never approve their own brief; export is blocked until `APPROVED`.
- **Audit**: client, scenario, engine version, facts hash, draft hash, requester, approver, timestamp.

## Evaluation (what proves it works)

- `node eval/run_eval.mjs` → **42/42 cases, 27/27 mutants killed, 559 ms** ([ledger](eval/ledger.md)).
- Three golden tests compare the engine to hand-derived closed forms computed independently in Python Decimal (zero-coupon, interpolated zero curve, par-bond identity). The first run of this suite caught a 100× coupon-scaling bug.
- 27 single-change mutants (sign flips, disabled entitlement/staleness/limits, four-eyes removed, export gate removed, validator disabled, a mis-scaled published figure…) are each caught by at least one case that passes on the real code.
- Browser smoke test of the built single-file app: happy path, four fail-closed paths, hallucinated-draft rejection, four-eyes, export.
- **Not yet measured**: real-model narrative pass rate (protocol and scorer ready; samples pending), user feedback (kit ready).

## Limitations I state before you ask

Z-spread parallel shocks, no OAS/optionality, no FX, no transition or default model, linear accrual — so per-position CS01 equals DV01 by construction. The validator proves a number was published by the engine, not that it was attached to the right issuer; that is why human approval is not optional. Strict mode rejects "$2.35m" for "$2,345,678" on purpose.

## How I would run it for real (first 30 days)

Week 1 discovery with two RMs and one desk supervisor (as-is map, baseline time-to-brief); week 2 prototype on their real workflow behind the existing engine; weeks 3–4 pilot with the same two RMs; day 30 decide on measured use, not on enthusiasm. Metrics, stop criteria and governance: [pilot-plan.md](pilot-plan.md).

## What transfers from what I have already done

