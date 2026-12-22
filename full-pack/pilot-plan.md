# Pilot plan — two RMs, one scenario family, thirty days

*A plan, not a result. Nothing below has been run with real users.*

## Scope

| | |
|---|---|
| Users | 2 Relationship Managers covering institutional clients (insurer / asset-manager profiles), 1 desk supervisor as approver |
| Scenario family | Rates parallel shifts and one combined rates + credit shock; governed limits as in the demo |
| Engine | The approved Quant/risk scenario service, called through the [contract](docs/scenario-service-contract.md); no new pricing |
| Data | Approved internal sources only; entitlements from the existing client-access master; nothing copied into the tool |
| Out of scope | Client-facing delivery, trade ideas, recommendations, any free-form chat |

## Timeline

| Week | What happens | Exit evidence |
|---|---|---|
| 1 — Discovery, no building | Sit with each RM through 2 real pre-meeting preps; time each step; map hand-offs (email to desk, waiting, Excel, writing); agree what "good" looks like | As-is map with timings; baseline *time-to-brief*; list of steps that could be deleted rather than automated |
| 2 — Prototype on their workflow | Wire the contract to the real service; load the two RMs' actual clients behind entitlements; run the existing scenario catalog; 4-eyes via the desk supervisor | Two RMs each produce one brief end-to-end; every block/failure logged; validator tuned only by *publishing* new fact formats, never by loosening the rule |
| 3–4 — Pilot | RMs use it for every meeting prep in scope; weekly 20-minute review; changes logged with before/after | Usage log, time-to-brief vs baseline, rejection reasons, overrides |
| Day 30 — Decide | Review with desk supervisor and one Quant representative | Go / adjust / stop, on the metrics below |

## Metrics (defined before the pilot starts)

| Metric | Definition | Target | Stop if |
|---|---|---|---|
| Time-to-brief | Minutes from "meeting confirmed" to an approved brief | ≤ 50% of week-1 baseline for both RMs | No measurable improvement by day 20 |
| Weekly active use | Briefs created per RM per week | ≥ 3 by week 4 | < 1 in week 3 |
| 30-day retention | Still used in week 4 without prompting | Both RMs | Either RM stops |
| Draft acceptance | Share of LLM drafts passing the validator first time | Track only; no target until baseline known | — |
| Approval integrity | 100% of exports have requester ≠ approver and a complete audit record | 100% | Any exception → halt |
| Override log | Every manual edit after validation, with reason | Reviewed weekly | Recurring same-cause edits → fix the fact contract |

Self-report is not a metric: usage comes from the audit log, not from asking the RMs whether they like it ([K-0016](../../../knowledge/notes/K-0016-measuring-ai-adoption.md)).

## Governance

- Need-to-know enforced at the client level before any number is computed.
- Scenario catalog owned by the desk; limits in config, changes audited.
- Engine version and facts hash recorded on every brief; a change in either voids prior approvals.
- LLM: approved internal endpoint; prompts contain positions and P&L only for entitled clients; no training on client data.
- Human approval mandatory; the requester can never approve their own brief.
- Any control failure is a stop-the-line event, not a ticket.

## Risks and what I'd do

| Risk | Signal | Response |
|---|---|---|
| RMs don't trust the numbers | They re-check in Excel every time | Side-by-side the engine against their source for 2 weeks before trusting; if they still diverge, the problem is the source, not the tool |
| Validator rejects too much | First-pass acceptance < 50% | Publish the formats the model keeps reaching for (e.g. "$m") as engine facts; never relax the rule |
| Brief is right but not useful | Used once, then abandoned | Go back to discovery: the scenario family or the talking points are wrong, not the tech |
| Desk won't approve | Queue builds up | Approval SLA; pre-approved scenario + narrative templates for the 80% case |
| Scope creep toward trade ideas | Requests for "what should we do" | Redirect: this is an illustration tool; recommendations go through the proper advisory process |

## First 30 days in the role (what I'd actually say in the interview)

Week 1: discovery with two RMs and a desk supervisor; measure, don't build. Week 2: this workflow behind the real engine for those two RMs only. Weeks 3–4: pilot and measure. Day 30: a decision on evidence — go, adjust or stop — and a one-page routing memo for anything that should go to Quant or Technology instead.
