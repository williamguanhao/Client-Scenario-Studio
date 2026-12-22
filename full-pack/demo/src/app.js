// app.js — Client Scenario Studio UI. Vanilla JS, no dependencies, works from file:// once built.
// Every number on screen comes from the engine; the LLM (if used) only supplies words that pass the validator.

import { SYNTHETIC_CLIENTS, SYNTHETIC_SCENARIOS, SYNTHETIC_MARKET_DATA, DEMO_USERS, DEMO_VALUATION_DATE } from './data.js';
import { runScenario, resolveScenario, BlockedError, ENGINE_VERSION, fmtMoney } from './engine.js';
import { validateNarrative, templateDraft, buildPrompt } from './narrative.js';
import { createBrief, requestDeskApproval, approveBrief, exportBrief } from './workflow.js';

const state = {
  role: 'rm',
  clientId: 'northwind',
  scenarioId: 'rates_up_50',
  customRate: 50,
  customCredit: 0,
  faults: { staleCurve: false, missingSpreadBBB: false },
  run: null,
  blocked: null,
  tab: 'template',
  draft: '',
  validation: null,
  brief: null,
  audit: [],
  modal: null,
  toast: null,
};

const user = () => DEMO_USERS[state.role];
const client = () => SYNTHETIC_CLIENTS.find(c => c.id === state.clientId);
const entitled = (u, c) => u.entitlements.includes(c.id);
const now = () => new Date().toISOString();
const money = n => fmtMoney(n);
const moneySigned = n => fmtMoney(n, { sign: true });
const pct = n => (n > 0 ? '+' : '') + n.toFixed(2) + '%';
const cls = n => (n < 0 ? 'neg' : n > 0 ? 'pos' : '');

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'checked') el.checked = true;
    else if (k === 'disabled') el.disabled = true;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  if (props && props.value != null) el.value = props.value;
  return el;
}

function marketData() {
  const md = JSON.parse(JSON.stringify(SYNTHETIC_MARKET_DATA));
  if (state.faults.staleCurve) md.curve.asOf = '2026-12-11';
  if (state.faults.missingSpreadBBB) delete md.spreads.byRating.BBB;
  return md;
}

function toast(kind, text) {
  state.toast = { kind, text };
  setTimeout(() => { state.toast = null; render(); }, 3800);
}
function blockedToast(e) {
  toast('bad', e instanceof BlockedError ? `BLOCKED — ${e.code}: ${e.message}` : `Error: ${e.message}`);
}

async function copyText(text, okMsg = 'Copied to clipboard') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { style: 'position:fixed;left:-9999px;opacity:0' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('good', okMsg);
  render();
}

function download(name, text, type = 'text/plain') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  a.remove();
}

// ---------- actions ----------

function doRun() {
  try {
    const custom = state.scenarioId === 'custom' ? { rateBp: Number(state.customRate), creditBp: Number(state.customCredit) } : null;
    const scenario = resolveScenario(state.scenarioId, custom, SYNTHETIC_SCENARIOS);
    const run = runScenario({ asOf: DEMO_VALUATION_DATE, client: client(), marketData: marketData(), scenario, user: user() });
    state.run = run;
    state.blocked = null;
    state.brief = null;
    state.validation = null;
    state.tab = 'template';
    state.draft = templateDraft(run);
  } catch (e) {
    if (!(e instanceof BlockedError)) throw e;
    state.run = null;
    state.blocked = { code: e.code, message: e.message, details: e.details };
    state.brief = null;
    state.validation = null;
  }
  render();
}

function switchTab(tab) {
  state.tab = tab;
  state.draft = tab === 'template' && state.run ? templateDraft(state.run) : '';
  state.validation = null;
  render();
}

function createBriefAction() {
  if (!state.run) return;
  const v = validateNarrative(state.draft, state.run.facts);
  state.validation = v;
  if (v.status !== 'PASS') {
    toast('bad', 'Draft REJECTED — fix the highlighted numbers before creating a brief.');
    render();
    return;
  }
  state.brief = createBrief({ run: state.run, draft: state.draft, validation: v, now: now() });
  toast('good', 'Brief created — status VALIDATED');
  render();
}

function requestAction() {
  try {
    state.brief = requestDeskApproval(state.brief, user(), now());
    toast('good', 'Desk approval requested — switch to the Desk role to approve');
  } catch (e) { blockedToast(e); }
  render();
}

function approveAction() {
  try {
    const { brief, audit } = approveBrief(state.brief, user(), now());
    state.brief = brief;
    state.audit.push({ seq: state.audit.length + 1, ...audit });
    toast('good', 'APPROVED — export is now unlocked');
  } catch (e) { blockedToast(e); }
  render();
}

function exportAction() {
  try {
    state.modal = exportBrief(state.brief);
  } catch (e) { blockedToast(e); }
  render();
}

// ---------- rendering ----------

function header() {
  const u = user();
  return h('header', null,
    h('div', null,
      h('h1', null, 'Client Scenario Studio'),
      h('div', { class: 'sub' }, 'Deterministic scenario engine · grounded narrative · four-eyes approval · engine v' + ENGINE_VERSION)),
    h('div', { class: 'row' },
      h('span', { class: 'muted' }, 'Acting as'),
      h('div', { class: 'seg' },
        h('button', { class: state.role === 'rm' ? 'on' : '', onclick: () => { state.role = 'rm'; render(); } }, 'RM · demo.rm'),
        h('button', { class: state.role === 'desk' ? 'on' : '', onclick: () => { state.role = 'desk'; render(); } }, 'Desk approver · demo.desk')),
      h('span', { class: 'chip' }, 'entitled to: ' + u.entitlements.join(', '))));
}

function leftPanel() {
  const u = user();
  const c = client();
  const canSee = entitled(u, c);

  const clientSelect = h('select', { onchange: e => { state.clientId = e.target.value; render(); } },
    SYNTHETIC_CLIENTS.map(x => h('option', { value: x.id }, `${x.name}${entitled(u, x) ? '' : '  (not entitled)'}`)));
  clientSelect.value = state.clientId;

  const radios = SYNTHETIC_SCENARIOS.map(s => h('label', { class: 'radio' + (state.scenarioId === s.id ? ' on' : '') },
    h('input', { type: 'radio', name: 'scenario', value: s.id, checked: state.scenarioId === s.id, onchange: () => { state.scenarioId = s.id; render(); } }),
    h('div', null, h('div', { class: 'n' }, s.name), h('div', { class: 'd' }, s.description))));
  radios.push(h('label', { class: 'radio' + (state.scenarioId === 'custom' ? ' on' : '') },
    h('input', { type: 'radio', name: 'scenario', value: 'custom', checked: state.scenarioId === 'custom', onchange: () => { state.scenarioId = 'custom'; render(); } }),
    h('div', null, h('div', { class: 'n' }, 'Custom (bounded)'), h('div', { class: 'd' }, 'Try to exceed the limits — the engine blocks, it never clamps.'))));

  const customBox = state.scenarioId === 'custom'
    ? h('div', null,
      h('label', { class: 'f' }, 'Rate shift (bp) — governed limit ±200'),
      h('input', { type: 'number', value: state.customRate, oninput: e => { state.customRate = e.target.value; } }),
      h('label', { class: 'f' }, 'Credit spread shift (bp) — governed range -100 to +300'),
      h('input', { type: 'number', value: state.customCredit, oninput: e => { state.customCredit = e.target.value; } }))
    : null;

  const md = marketData();
  return h('aside', null,
    h('div', { class: 'card' },
      h('h2', null, h('span', null, h('span', { class: 'step' }, '1'), 'Client'), h('span', { class: 'chip' + (canSee ? ' ok' : ' bad') }, canSee ? 'entitled' : '🔒 not entitled')),
      clientSelect,
      h('div', { class: 'muted', style: 'margin-top:6px' }, `${c.type} · ${c.brief}`),
      canSee ? null : h('div', { class: 'muted', style: 'color:var(--amber);margin-top:6px' }, `${u.id} is not entitled to this client. Running will be blocked and no portfolio data will be returned (need-to-know).`)),
    h('div', { class: 'card' },
      h('h2', null, h('span', null, h('span', { class: 'step' }, '2'), 'Scenario'), h('span', { class: 'chip' }, 'governed catalog')),
      radios, customBox),
    h('div', { class: 'card' },
      h('h2', null, h('span', null, h('span', { class: 'step' }, '3'), 'Market data & faults')),
      h('div', { class: 'muted' }, `Valuation date ${DEMO_VALUATION_DATE} · curve as of ${md.curve.asOf} · spreads as of ${md.spreads.asOf} · all SYNTHETIC`),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.faults.staleCurve, onchange: e => { state.faults.staleCurve = e.target.checked; render(); } }),
        h('span', null, 'Inject stale curve', h('div', { class: 'd' }, 'Curve as of 2026-12-11 → expect MARKET_DATA_STALE'))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.faults.missingSpreadBBB, onchange: e => { state.faults.missingSpreadBBB = e.target.checked; render(); } }),
        h('span', null, 'Remove BBB spread', h('div', { class: 'd' }, 'A holding needs it → expect MARKET_DATA_MISSING, never a silent zero'))),
      h('button', { class: 'primary', style: 'margin-top:10px', onclick: doRun }, 'Run scenario')));
}

function kpi(label, value, sub, klass = '') {
  return h('div', { class: 'kpi' }, h('div', { class: 'l' }, label), h('div', { class: 'v ' + klass }, value), sub ? h('div', { class: 's' }, sub) : null);
}

function middlePanel() {
  if (state.blocked) {
    const b = state.blocked;
    return h('main', null,
      h('div', { class: 'block' },
        h('div', { class: 'code' }, '⛔ BLOCKED — ' + b.code),
        h('div', { class: 'msg' }, b.message),
        b.details ? h('div', { class: 'mono' }, JSON.stringify(b.details)) : null,
        h('div', { class: 'msg muted' }, 'Fail-closed: no portfolio value, no P&L, no facts were computed or returned.')),
      h('div', { class: 'card' }, h('h2', null, 'Positions'), h('div', { class: 'empty' }, 'Nothing to show for a blocked run.')));
  }
  const r = state.run;
  if (!r) {
    return h('main', null, h('div', { class: 'card' }, h('h2', null, 'Results'), h('div', { class: 'empty' }, 'Pick a client and a governed scenario, then Run. Numbers come from the engine only; the LLM never computes.')));
  }
  const t = r.totals;
  const rows = r.positions.map(p => h('tr', null,
    h('td', null, p.issuer, h('div', { class: 'muted' }, `${p.coupon.toFixed(2)}% · ${p.maturity.slice(0, 7)} · ${p.rating} · ${p.sector}`)),
    h('td', null, money(p.notional)),
    h('td', null, money(p.baseMv)),
    h('td', { class: cls(p.pnl) }, moneySigned(p.pnl)),
    h('td', { class: cls(p.pnl) }, pct(p.pnlPct)),
    h('td', null, money(p.dv01)),
    h('td', null, p.rating === 'GOV' ? '—' : money(p.cs01))));
  return h('main', null,
    h('div', { class: 'row', style: 'margin-bottom:8px' },
      h('span', { class: 'chip ok' }, 'engine: ' + r.scenario.name),
      h('span', { class: 'chip' }, 'source: ' + r.scenario.source),
      h('span', { class: 'chip' }, 'market data as of ' + r.marketDataAsOf.curve),
      h('span', { class: 'chip' }, 'facts ' + r.facts.length),
      h('span', { class: 'chip' }, 'facts hash ' + r.meta.factsHash)),
    h('div', { class: 'kpis' },
      kpi('Base value', money(t.baseMv), `${t.positions} positions`),
      kpi('Scenario value', money(t.scenMv), r.scenario.name),
      kpi('P&L', moneySigned(t.pnl), 'full repricing', cls(t.pnl)),
      kpi('P&L %', pct(t.pnlPct), 'of base value', cls(t.pnl)),
      kpi('DV01', money(t.dv01), 'per bp, bump-and-reprice'),
      kpi('CS01', money(t.cs01), 'per bp, credit only')),
    h('div', { class: 'card' },
      h('h2', null, 'Positions', h('span', { class: 'chip' }, 'effective duration ' + t.effDuration.toFixed(2) + 'y')),
      h('div', { class: 'tw' },
        h('table', null,
          h('thead', null, h('tr', null, ['Issuer', 'Notional', 'Base MV', 'P&L', 'P&L %', 'DV01', 'CS01'].map(x => h('th', null, x)))),
          h('tbody', null, rows,
            h('tr', { class: 'total' }, h('td', null, 'Portfolio'), h('td', null, money(r.positions.reduce((s, p) => s + p.notional, 0))),
              h('td', null, money(t.baseMv)), h('td', { class: cls(t.pnl) }, moneySigned(t.pnl)), h('td', { class: cls(t.pnl) }, pct(t.pnlPct)), h('td', null, money(t.dv01)), h('td', null, money(t.cs01)))))),
      h('div', { style: 'margin-top:8px' }, h('span', { class: 'muted' }, 'Top drivers: '), r.drivers.map((d, i) => h('span', { class: 'chip ' + cls(d.pnl) }, `${['top', '2nd', '3rd'][i]}: ${d.issuer} ${moneySigned(d.pnl)}`))),
      h('div', { class: 'muted', style: 'margin-top:6px' }, 'Why CS01 = DV01 per corporate position: in a Z-spread model a 1bp parallel spread bump and a 1bp parallel rate bump add the same 1bp to every discount rate, so the price change is identical by construction. Government bonds carry no spread risk (—).'),
    ),
    h('div', { class: 'card' },
      h('details', null,
        h('summary', null, `Engine-owned facts (${r.facts.length}) — the only numbers the narrative may quote`),
        h('div', { class: 'facts' }, r.facts.map(f => h('div', null, h('span', { class: 'k' }, f.label), h('span', { class: 'v' }, f.text)))))));
}

function pipeline() {
  const s = state.brief ? state.brief.status : 'DRAFT';
  const order = ['DRAFT', 'VALIDATED', 'PENDING_DESK', 'APPROVED'];
  const idx = order.indexOf(s);
  const steps = ['Draft', 'Validated', 'Pending desk', 'Approved'];
  const els = [];
  steps.forEach((label, i) => {
    if (i) els.push(h('span', { class: 'ar' }, '→'));
    els.push(h('div', { class: 'st ' + (i < idx ? 'done' : i === idx ? 'active' : '') }, label));
  });
  return h('div', { class: 'pipe' }, els);
}

function rightPanel() {
  const r = state.run;
  const b = state.brief;
  const u = user();

  const narrative = h('div', { class: 'card' },
    h('h2', null, 'Narrative', h('span', { class: 'chip' }, 'LLM writes words, never numbers')),
    r ? h('div', null,
      h('div', { class: 'tabs' },
        h('button', { class: state.tab === 'template' ? 'on' : '', onclick: () => switchTab('template') }, 'Template draft (offline)'),
        h('button', { class: state.tab === 'llm' ? 'on' : '', onclick: () => switchTab('llm') }, 'LLM draft (paste from Copilot)')),
      state.tab === 'llm'
        ? h('div', { class: 'row', style: 'margin-bottom:8px' },
          h('button', { onclick: () => copyText(buildPrompt(r), 'Prompt copied — paste into an approved LLM, then paste the draft back') }, 'Copy LLM prompt'),
          h('span', { class: 'muted' }, 'The prompt contains only engine facts. The draft comes back here for validation.'))
        : null,
      h('textarea', { value: state.draft, placeholder: state.tab === 'llm' ? 'Paste the LLM draft here, then Validate…' : '', oninput: e => { state.draft = e.target.value; } }),
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'go', onclick: () => { state.validation = validateNarrative(state.draft, r.facts); render(); } }, 'Validate draft'),
        state.tab === 'template' ? h('button', { class: 'ghost', onclick: () => { state.draft = templateDraft(r); state.validation = null; render(); } }, 'Reset to template') : null,
        h('button', { class: 'desk', onclick: createBriefAction, disabled: !!b }, b ? 'Brief created' : 'Create brief')),
      state.validation ? verdict(state.validation) : null,
      !state.validation ? h('div', { class: 'muted', style: 'margin-top:6px' }, 'Validator: every number in the draft must be one the engine published (exact sign and rounding); no advice, guarantees or predictions; max 160 words.') : null)
    : h('div', { class: 'empty' }, 'Run a scenario first.'));

  const approval = h('div', { class: 'card' },
    h('h2', null, 'Approval & export', h('span', { class: 'chip' }, 'role: ' + u.role)),
    pipeline(),
    b ? h('div', { class: 'muted', style: 'margin-bottom:8px' },
      `Brief ${b.briefId} · requested by ${b.requestedBy || '—'} · approved by ${b.approvedBy || '—'}`)
    : h('div', { class: 'muted', style: 'margin-bottom:8px' }, 'No brief yet. Validate a draft, then Create brief.'),
    h('div', { class: 'row' },
      b && b.status === 'VALIDATED' ? h('button', { onclick: requestAction }, 'Request desk approval (RM)') : null,
      b && b.status === 'PENDING_DESK' ? h('button', { class: 'go', onclick: approveAction }, 'Approve (Desk)') : null,
      h('button', { class: 'desk', onclick: exportAction }, 'Export approved brief'),
      h('button', { class: 'ghost', onclick: () => download('client-scenario-audit-log.json', JSON.stringify(state.audit, null, 2), 'application/json') }, 'Download audit log')),
    h('div', { class: 'muted', style: 'margin-top:6px' }, 'Four-eyes: the requester can never approve their own brief. Export is blocked until APPROVED — try it early and watch it fail closed.'));

  const audit = h('div', { class: 'card' },
    h('h2', null, 'Audit log', h('span', { class: 'chip' }, state.audit.length + ' record' + (state.audit.length === 1 ? '' : 's'))),
    state.audit.length
      ? h('div', { class: 'audit' }, state.audit.map(a => JSON.stringify(a)).join('\n'))
      : h('div', { class: 'empty' }, 'Each approval writes a record binding client, scenario, engine version, facts hash, draft hash, requester and approver. (Demo: in-memory only.)'));

  return h('aside', null, narrative, approval, audit);
}

function verdict(v) {
  if (v.status === 'PASS') {
    return h('div', { class: 'verdict pass' }, `PASS — ${v.stats.numbersApproved} numbers, all engine-published · ${v.stats.words} words`);
  }
  return h('div', { class: 'verdict fail' }, 'REJECTED', h('ul', null, v.reasons.map(x => h('li', null, x.detail))));
}

function modal() {
  if (!state.modal) return null;
  const ta = h('textarea', { readonly: true, value: state.modal });
  return h('div', { class: 'overlay', onclick: e => { if (e.target === e.currentTarget) { state.modal = null; render(); } } },
    h('div', { class: 'modal' },
      h('h3', null, 'Approved brief (SIMULATED)'),
      ta,
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { onclick: () => copyText(state.modal, 'Brief copied') }, 'Copy'),
        h('button', { class: 'go', onclick: () => download('client-scenario-brief-SIMULATED.md', state.modal, 'text/markdown') }, 'Download .md'),
        h('button', { class: 'ghost', onclick: () => { state.modal = null; render(); } }, 'Close'))));
}

function toastEl() {
  return state.toast ? h('div', { class: 'toast ' + state.toast.kind }, state.toast.text) : null;
}

function render() {
  const app = document.getElementById('app');
  // replaceChildren(null) would render the string "null"; filter empty slots.
  app.replaceChildren(...[header(),
    h('div', { class: 'banner' }, 'SIMULATED DATA · SYNTHETIC PORTFOLIO · NOT FOR CLIENT USE · NO BANK OR CLIENT DATA'),
    h('div', { class: 'grid' }, leftPanel(), middlePanel(), rightPanel()),
    modal(),
    toastEl()].filter(Boolean));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { doRun(); });
else doRun();
