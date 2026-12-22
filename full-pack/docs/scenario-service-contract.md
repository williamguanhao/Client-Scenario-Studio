# Scenario service contract — the seam between the workflow and Quant/risk

*This is the build-vs-route boundary. The workflow layer in this pack is the part a low-code/agent builder assembles; everything below the line is routed to the Quant/risk scenario service. The demo engine is a conformance mock for this contract.*

## Principles

1. The service owns the numbers; the workflow never computes a P&L, an exposure or a price.
2. Entitlement is enforced **inside** the service, not only in the UI.
3. Every failure is an explicit `BLOCKED` result with a code — never a zero, a default, or a clamped value.
4. Results are deterministic for the same inputs; the response carries the engine version and hashes so an approval can be bound to exactly what was shown.

## Request

```json
{
  "requestId": "uuid",
  "asOf": "2026-12-18",
  "valuationDate": "2026-12-18",
  "user": { "id": "employee-id", "role": "rm", "entitlementsSource": "client-access-master" },
  "client": { "id": "client-master-id" },
  "portfolio": "reference to approved holdings source, or inline positions",
  "scenario": { "id": "rates-up-50" , "custom": null },
  "governance": { "maxMarketDataAgeDays": 1, "maxAbsRateShiftBp": 200 }
}
```

- `scenario.id` must be in the governed catalog; `custom` is allowed only inside the limits and is logged as `source: "custom"`.
- `governance` is optional; defaults are the desk-approved limits. Any override is recorded in the audit record.

## Response — OK

```json
{
  "status": "OK",
  "asOf": "2026-12-18",
  "marketDataAsOf": { "curve": "2026-12-18", "spreads": "2026-12-18" },
  "engineVersion": "0.1.0",
  "scenarioHash": "5f34636ac06b72f7",
  "factsHash": "93b4c4770921b890",
  "totals": { "baseMv": 130406854.1, "scenarioMv": 124329663.2, "pnl": -6077190.9, "pnlPct": -4.66, "dv01": 65772.4, "cs01": 30074.0, "effDuration": 5.04 },
  "positions": [ { "id": "…", "rating": "A", "baseMv": 0, "scenarioMv": 0, "pnl": 0, "dv01": 0, "cs01": 0 } ],
  "drivers": [ "…top three by |pnl|…" ],
  "facts": [ { "id": "portfolio.pnl", "label": "Portfolio P&L", "text": "-$6,077,191", "value": -6077190.9, "unit": "USD" } ]
}
```

`facts` is the contract with the narrative step: the LLM may quote only `facts[].text`.

## Response — BLOCKED

```json
{ "status": "BLOCKED", "blocked": { "code": "MARKET_DATA_STALE", "message": "curve is 7 days old (max 1)", "details": { "field": "curve", "dataAsOf": "2026-12-11", "asOf": "2026-12-18", "ageDays": 7 } } }
```

| Code | Meaning | Workflow behaviour |
|---|---|---|
| `ENTITLEMENT_DENIED` | User not entitled to the client | Show nothing else; log the attempt |
| `SCENARIO_OUT_OF_LIMITS` | Shock outside governed limits, including a tampered catalog entry | Show limits; never clamp |
| `UNKNOWN_SCENARIO` | Scenario id not in the catalog | Offer the catalog |
| `MARKET_DATA_MISSING` | Curve/spread/node absent | Name the field; never default to zero |
| `MARKET_DATA_STALE` | Older than the governed age | Block; offer refresh |
| `MARKET_DATA_FROM_FUTURE` | Dated after the valuation date | Block; this is a data-pipeline defect |
| `INVALID_POSITION` | Matured, non-positive notional, missing coupon | Route to data quality |
| `INVALID_INPUT` | Malformed request | Developer error |
| `ENGINE_NUMERIC_ERROR` | Non-finite output | Page the service owner |

## Non-functional

| | |
|---|---|
| Determinism | Byte-identical output for identical input; verified in the mock by eval E12 |
| Latency | p99 ≤ 500 ms for a 50-position book (mock: < 5 ms for 6 positions) |
| Versioning | `engineVersion` in every response; a version change invalidates prior approvals |
| Point-in-time | Service refuses data dated after `valuationDate`; `marketDataAsOf` always returned |
| Idempotency | `requestId` deduplicated; the same request returns the cached result within the as-of day |
| Audit | Service logs `requestId`, user, client, scenario hash, engine version, outcome code |
| Change control | Catalog and limit changes require desk sign-off and are versioned |

## Conformance

`eval/run_eval.mjs` cases E01–E14 and G01–G10 double as a conformance suite for a real implementation of this contract: point them at the service adapter and the same golden values, reconciliation checks and guard expectations apply.
