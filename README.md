# Client Scenario Studio

A governed client-scenario briefing workflow for markets desks: a **deterministic pricing engine owns every number**, an LLM only drafts narrative from the engine's published facts, a rule-based validator rejects anything else, and a **second person approves** before anything leaves the desk.

Two editions in this repo — pick by purpose:

| Folder | What it is | Use it for |
|---|---|---|
| [`excel/`](excel/) | The whole workflow in one Excel workbook + a stdlib-only eval script, with synthetic fail-closed controls (freshness / completeness / scenario limits) and a control regression suite | **Start here.** Run scenarios, get the Copilot prompt, collect drafts, score the pass rate. No installs. |
| [`full-pack/`](full-pack/) | The complete system: deterministic JS engine, **42-case eval suite with 27 mutation checks**, single-file offline browser demo, governance + porting docs | Read how the system is built and proven; run the eval; demo fail-closed paths in a browser |

All data is SYNTHETIC — fictional issuers, an invented curve and spreads. No bank, client, internal system or real market data appears anywhere in this repo.

## Honest status

- Offline eval: **42/42 cases, 27/27 mutants** (`full-pack/eval/ledger.md`); the first run caught a real 100× pricing bug, a later one a mis-scaled published figure — both fixed test-first.
- Real-model narrative pass rate: **NOT RUN** (kit ready: `excel/narrative_eval.py` + `full-pack/eval/llm-scorer.mjs`).
- User feedback: NOT COLLECTED (kit in `full-pack/user-testing/`).
- Browser smoke passed on the 2026-12-20 build; later rebuilds not re-run (UI unchanged).

## Discovery

- [`docs/workflow-discovery-notes-template.md`](docs/workflow-discovery-notes-template.md) — a reduced notes template for real workflow-discovery sessions: trigger, end-to-end workflow, handoffs, controls, and what a good pre-meeting artifact looks like.
- [`docs/workflow-discovery-notes-print.html`](docs/workflow-discovery-notes-print.html) — A4-landscape handwriting version with enlarged rows for live discovery.
- [`docs/workflow-discovery-notes-print.pdf`](docs/workflow-discovery-notes-print.pdf) — ready-to-print A4-landscape PDF of the handwriting template.

## Related

- [AI_longterm — sanitized public mirror](https://github.com/williamguanhao/ai-long-term) (the learning system this case came from)
