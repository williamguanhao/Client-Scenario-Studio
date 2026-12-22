# Low-code port map — from the single-file demo to Copilot Studio / Power Platform

*The demo is a browser file so anyone can open it. In-bank the same workflow belongs on the platform the desk already has. This is the mapping; it has not been built.*

| Demo component | In-bank building block | Notes / where low-code stops |
|---|---|---|
| Client selection with entitlement chip | **Dataverse** `Client` table + security roles (or Entra ID groups mapped from the client-access master) | UI-level filtering is convenience only; the service re-checks entitlement server-side |
| Governed scenario catalog + limits | **Dataverse** `Scenario` table (managed, audited) + `Governance` config row | Catalog edits go through an approval flow; the engine re-validates limits regardless |
| Deterministic engine | **Custom connector** wrapping the Quant/risk scenario API ([contract](scenario-service-contract.md)); Azure Function if no API exists yet | Never in Power Fx. Numbers are the service's job |
| Facts contract | JSON schema on the connector response | Tool/action output the agent is allowed to read |
| LLM narrative | **Copilot Studio** generative answers with the strict prompt; the draft is returned as a tool output, not typed by the agent into the UI | Copilot cannot *guarantee* numeric grounding — that is why the validator is mandatory |
| Narrative validator | **Custom connector action** (the same JS/Python validator, ~60 lines) | This is the one piece that stays code: low-code cannot enforce a control like "every number must be in this set" reliably |
| Four-eyes approval | **Power Automate** approval flow; condition `approver.id ≠ requester.id` | Enforce in the flow, not in a policy document |
| Audit record | **Dataverse** audit log + export to the immutable store; store `engineVersion`, `scenarioHash`, `factsHash`, `draftHash`, requester, approver | Demo is in-memory only |
| Export brief | **Power Automate** → Word/PDF from a template; watermark and disclaimer appended by the flow | The model never writes the disclaimer |
| Role switch (RM / desk) | Entra ID roles / security roles | |
| Fault injection panel | Not ported | Test-time only; keep as an eval harness instead |

## Build order if I had one week

1. Day 1–2: Dataverse tables + custom connector against the scenario service; confirm entitlement is enforced by the service.
2. Day 3: Copilot Studio agent with the prompt from `demo/src/narrative.js`; wire the validator action; measure first-pass acceptance on 20 drafts.
3. Day 4: Power Automate approval + audit + export template.
4. Day 5: Two RMs try it on synthetic clients; fix the facts contract before touching the prompt.

## What I would not do

- Re-implement the engine in Power Fx or in a prompt.
- Let the agent free-type numbers into the export.
- Skip the validator because "Copilot is pretty accurate now".
- Build a bespoke front end where a Teams-embedded agent or a model-driven app is enough.
