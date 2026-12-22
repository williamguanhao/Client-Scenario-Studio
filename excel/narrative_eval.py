#!/usr/bin/env python3
"""narrative_eval.py — score the Copilot drafts collected on the workbook's 'Narrative' tab.

Usage:   python3 narrative_eval.py excel/client-scenario-engine.xlsx
         python3 narrative_eval.py --selftest

Pure Python stdlib (zipfile + xml) — nothing to install, runs wherever python3 runs (including
"paste this to Copilot and run"). Each Narrative row carries the scenario (bp@2y / bp@30y / credit)
it was generated under plus the unedited draft; the script rebuilds the engine's 41 facts for THAT
scenario, then validates the draft with a faithful mirror of demo/src/narrative.js
(numeric allow-list, prohibited language, 160-word cap) and prints per-row verdicts + pass rate.

Fidelity is anchored, not assumed: the script first recomputes the facts for three reference
scenarios and checks them against the engine's known outputs (golden hashes below, generated from
the same Node code the 42-case eval suite tests). If the hashes do not match, it aborts instead of
scoring against a drifted mirror.

Results are appended to eval/results/llm-narrative-excel-latest.json (real-model track, separate
from the offline deterministic suite).
"""
import zipfile, re, json, math, hashlib, sys, os, datetime
import xml.etree.ElementTree as ET

# ---------------------------------------------------------------- baked data (demo/src/data.js, northwind)
VALDATE = datetime.date(2026, 12, 18)
CURVE = [(0.25, 3.8), (0.5, 3.7), (1, 3.6), (2, 3.65), (3, 3.75), (5, 3.95),
         (7, 4.1), (10, 4.25), (20, 4.55), (30, 4.65)]
SPREADS = {"GOV": 0, "AAA": 35, "AA": 55, "A": 85, "BBB": 125, "BB": 300}
POSITIONS = [
    ("NW-01", "US Treasury", "Sovereign", "GOV", 4.25, datetime.date(2036, 8, 15), 40000000),
    ("NW-02", "Aldergate Industries", "Industrials", "A", 4.60, datetime.date(2033, 5, 15), 25000000),
    ("NW-03", "Brightwater Utilities", "Utilities", "BBB", 5.10, datetime.date(2031, 11, 15), 20000000),
    ("NW-04", "Cedarmont Financial", "Financials", "A", 5.35, datetime.date(2029, 2, 15), 15000000),
    ("NW-05", "Dunescape REIT", "Real Estate", "BBB", 5.80, datetime.date(2032, 8, 15), 10000000),
    ("NW-06", "US Treasury", "Sovereign", "GOV", 4.00, datetime.date(2029, 2, 15), 20000000),
]
PRESETS = {
    (50, 50, 0): "Rates +50bp parallel", (50, 50, 100): "Rates +50bp and credit +100bp",
    (-50, -50, 0): "Rates -50bp parallel", (25, 75, 0): "Bear steepener (+25bp at 2y to +75bp at 30y)",
    (-50, -10, 0): "Bull flattener (-50bp at 2y to -10bp at 30y)", (0, 0, 100): "Credit spreads +100bp",
}
GOLDEN = {  # sha256 of "id\ttext" lines, computed from the engine's own output (2026-12-21)
    (50, 50, 0): "830114404c901f3f8765a0384480818e4992922a8322ae153195394f76ed0690",
    (50, 50, 100): "4d7a52e6cd443fe514415a2a084b1caa9a2c574e81b293099b8dceacf6928a2c",
    (25, 75, 0): "8a6d76771ee276aec8a307526660b386ba0184df607e9301de6c061a78f903f6",
}
PROHIBITED = ['guarantee', 'guaranteed', 'risk-free', 'will rise', 'will fall', 'will definitely',
              'you should', 'we recommend', 'buy now', 'sell now', 'sure thing']
MAX_WORDS = 160
EPS = 1e-9

# ---------------------------------------------------------------- JS-number helpers (string fidelity)
def js_round(x, d):
    return math.floor(x * (10 ** d) + 0.5) / (10 ** d)


def js_str(v):
    if v != v:
        return 'NaN'
    if v == int(v) and abs(v) < 1e21:
        return str(int(v))
    return repr(v)


def fmt_money(n, sign=False, decimals=0):
    neg = n < 0 or (n == 0 and math.copysign(1.0, n) < 0)
    a = abs(n)
    body = f"{math.floor(a + 0.5):,}" if not decimals else f"{a:.{decimals}f}"
    return ('-' if neg else ('+' if sign else '')) + '$' + body


def fmt_money_m(n):
    return fmt_money(n, sign=True, decimals=2) + 'm'


def fmt_pct(n, sign=True):
    r = js_round(n, 2)
    return ('+' if r > 0 and sign else '') + f"{r:.2f}%"


def fmt_bp(bp):
    bp_i = int(bp) if bp == int(bp) else bp
    return ('+' if bp_i > 0 else '') + js_str(bp_i) + ' bp'


def sbp(bp):
    bp_i = int(bp) if bp == int(bp) else bp
    return ('+' if bp_i > 0 else '') + js_str(bp_i)


# ---------------------------------------------------------------- engine replica (engine.js conventions)
def days_between(d):
    return (d - VALDATE).days


def zero_at(t):
    pts = CURVE
    if t <= pts[0][0]:
        return pts[0][1] / 100
    for i in range(1, len(pts)):
        if t <= pts[i][0]:
            a, b = pts[i - 1], pts[i]
            w = (t - a[0]) / (b[0] - a[0])
            return (a[1] + w * (b[1] - a[1])) / 100
    return pts[-1][1] / 100


def shift_at(t, b2, b30):
    if t <= 2:
        return b2
    if t >= 30:
        return b30
    return b2 + ((t - 2.0) / 28.0) * (b30 - b2)


def df(z, s, t):
    return math.pow(1 + (z + s) / 2, -2 * t)


def price_bond(bond, zero_fn, spread_bp):
    _id, _iss, _sec, rating, coupon, maturity, notional = bond
    T = days_between(maturity) / 365
    c = coupon / 2
    s = spread_bp / 10000
    dirty = 100 * df(zero_fn(T), s, T)
    first_t = None
    k = 0
    while True:
        t = T - 0.5 * k
        if t <= EPS:
            break
        dirty += c * df(zero_fn(t), s, t)
        first_t = t
        k += 1
    accrued = 0 if first_t is None else ((0.5 - first_t) / 0.5) * c
    return {'clean': dirty - accrued, 'accrued': accrued}


def scenario_name(b2, b30, credit):
    return PRESETS.get((b2, b30, credit),
                       f"Custom: rates {sbp(b2)}bp, credit {sbp(credit)}bp")


def build_facts(b2, b30, credit):
    """Facts (id, label, text) for a scenario — mirrors engine.js buildFacts exactly."""
    scen_zero = lambda t: zero_at(t) + shift_at(t, b2, b30) / 10000
    rows = []
    for bond in POSITIONS:
        rating = bond[3]
        s_base = 0 if rating == 'GOV' else SPREADS[rating]
        base = price_bond(bond, zero_at, s_base)
        scen = price_bond(bond, scen_zero, s_base + (0 if rating == 'GOV' else credit))
        scale = bond[6] / 100
        bump = 0.0001
        up = price_bond(bond, lambda t: zero_at(t) + bump, s_base)['clean']
        dn = price_bond(bond, lambda t: zero_at(t) - bump, s_base)['clean']
        dv01 = (dn - up) / 2 * scale
        if rating == 'GOV':
            cs01 = 0.0
        else:
            su = price_bond(bond, zero_at, s_base + 1)['clean']
            sd = price_bond(bond, zero_at, s_base - 1)['clean']
            cs01 = (sd - su) / 2 * scale
        base_mv = base['clean'] * scale
        scen_mv = scen['clean'] * scale
        rows.append(dict(bond=bond, base_mv=base_mv, scen_mv=scen_mv,
                         pnl=scen_mv - base_mv, dv01=dv01, cs01=cs01))
    totals = dict(
        base_mv=sum(r['base_mv'] for r in rows), scen_mv=sum(r['scen_mv'] for r in rows),
        dv01=sum(r['dv01'] for r in rows), cs01=sum(r['cs01'] for r in rows))
    totals['pnl'] = totals['scen_mv'] - totals['base_mv']
    totals['pnl_pct'] = totals['pnl'] / totals['base_mv'] * 100
    totals['eff_dur'] = totals['dv01'] / totals['base_mv'] * 10000
    drivers = sorted(rows, key=lambda r: -abs(r['pnl']))[:3]
    ordinals = ['Top driver', 'Second driver', 'Third driver']

    def ilabel(bond):
        _id, iss, _sec, _r, cpn, mat, _n = bond
        return f"{iss} {cpn:.2f}% {mat.year:04d}"

    f = []
    add = lambda fid, lab, text: f.append((fid, lab, text))
    add('client.name', 'Client', 'Northwind Mutual Insurance')
    add('market.as_of', 'Market data as of', VALDATE.strftime('%Y-%m-%d'))
    add('scenario.name', 'Scenario', scenario_name(b2, b30, credit))
    add('scenario.rate_shift', 'Rate shift',
        fmt_bp(b2) if b2 == b30 else f"{sbp(b2)} bp at 2y to {sbp(b30)} bp at 30y")
    add('scenario.credit_shift', 'Credit spread shift', fmt_bp(credit))
    add('portfolio.positions', 'Positions', js_str(len(rows)))
    add('portfolio.base_mv', 'Base market value', fmt_money(totals['base_mv']))
    add('portfolio.scenario_mv', 'Scenario market value', fmt_money(totals['scen_mv']))
    add('portfolio.pnl', 'Portfolio P&L', fmt_money(totals['pnl'], sign=True))
    add('portfolio.pnl_pct', 'Portfolio P&L %', fmt_pct(totals['pnl_pct']))
    add('portfolio.pnl_m', 'Portfolio P&L ($m)', fmt_money_m(totals['pnl'] / 1e6))
    add('portfolio.dv01', 'DV01 (rates)', fmt_money(totals['dv01']) + ' per bp')
    add('portfolio.cs01', 'CS01 (credit spreads)', fmt_money(totals['cs01']) + ' per bp')
    add('portfolio.duration', 'Effective duration', f"{totals['eff_dur']:.2f} years")
    for i, d in enumerate(drivers):
        add(f'driver.{i+1}.name', ordinals[i], ilabel(d['bond']))
        add(f'driver.{i+1}.pnl', ordinals[i] + ' P&L', fmt_money(d['pnl'], sign=True))
        add(f'driver.{i+1}.pnl_m', ordinals[i] + ' P&L ($m)', fmt_money_m(d['pnl'] / 1e6))
    for r in rows:
        lab = ilabel(r['bond'])
        add(f'position.{r["bond"][0]}.name', 'Holding', lab)
        add(f'position.{r["bond"][0]}.pnl', lab + ' P&L', fmt_money(r['pnl'], sign=True))
        add(f'position.{r["bond"][0]}.pnl_pct', lab + ' P&L %', fmt_pct(r['pnl'] / r['base_mv'] * 100))
    return f


GOLDEN_NOTE = "facts must reproduce engine.js byte-for-byte; regenerate hashes from a fresh engine run if this fires"


def selftest():
    for (b2, b30, credit), want in GOLDEN.items():
        blob = ''.join(f'{fid}\t{text}\n' for fid, _l, text in build_facts(b2, b30, credit))
        got = hashlib.sha256(blob.encode()).hexdigest()
        if got != want:
            print(f"GOLDEN MISMATCH for scenario ({b2}/{b30}/{credit}):\n  want {want}\n  got  {got}\n  {GOLDEN_NOTE}")
            return False
        print(f"golden ok  ({b2}/{b30}/{credit})  {got[:16]}…")
    return True


# ---------------------------------------------------------------- validator mirror (narrative.js)
def numeric_tokens(text):
    s = re.sub(r'\b(?:DV01|CS01|PV01)\b', '', text, flags=re.I)
    s = s.replace('\u2212', '-').replace('\u2013', '-').replace('\u2014', '-')
    s = re.sub(r'(\d)-(\d)', r'\1 \2', s)
    pat = re.compile(r'[+-]?(?:[$\u20ac\u00a3]\s*)?\d{1,3}(?:,\d{3})+(?:\.\d+)?'
                     r'|[+-]?(?:[$\u20ac\u00a3]\s*)?\d+(?:\.\d+)?')
    out = []
    for m in pat.finditer(s):
        tok = re.sub(r'[$\u20ac\u00a3,\s]', '', m.group(0))
        try:
            out.append(js_str(float(tok)))
        except ValueError:
            continue
    return out


def validate_narrative(draft, facts):
    reasons = []
    text = '' if draft is None else str(draft)
    if not text.strip():
        reasons.append(('EMPTY', 'Draft is empty.'))
    stripped = '\n'.join(re.sub(r'^\s*\d{1,2}[.)]\s+', '', ln) for ln in text.split('\n'))
    tokens = numeric_tokens(stripped)
    allow = set()
    for _fid, _lab, ftext in facts:
        allow.update(numeric_tokens(ftext))
    seen, bad = set(), []
    for t in tokens:
        if t not in allow and t not in seen:
            seen.add(t)
            bad.append(t)
    if bad:
        reasons.append(('UNAPPROVED_NUMBER', 'Numbers not published by the engine: ' + ', '.join(bad)))
    low = text.lower()
    hits = [p for p in PROHIBITED if p in low]
    if hits:
        reasons.append(('PROHIBITED_LANGUAGE', 'Prohibited language: ' + '; '.join(hits)))
    words = len([w for w in re.split(r'\s+', text.strip()) if w])
    if words > MAX_WORDS:
        reasons.append(('TOO_LONG', f'{words} words (max {MAX_WORDS})'))
    status = 'REJECTED' if reasons else 'PASS'
    approved = len(tokens) - sum(1 for t in tokens if t not in allow)
    return status, reasons, words, len(tokens), approved


# ---------------------------------------------------------------- minimal xlsx reader (stdlib only)
def read_sheets(path):
    z = zipfile.ZipFile(path)
    ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    shared = []
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', ns):
            shared.append(''.join(t.text or '' for t in si.iter('{%s}t' % ns['m'])))
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rid_target = {r.get('Id'): r.get('Target') for r in rels}
    rns = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
    out = {}
    for sh in wb.find('m:sheets', ns):
        tgt = rid_target[sh.get(rns)]
        out[sh.get('name')] = tgt.lstrip('/') if tgt.startswith('/') else 'xl/' + tgt
    sheets = {}
    for name, path2 in out.items():
        cells = {}
        for c in ET.fromstring(z.read(path2)).iter('{%s}c' % ns['m']):
            ref, t = c.get('r'), c.get('t')
            v, is_ = c.find('m:v', ns), c.find('m:is', ns)
            if t == 's' and v is not None and v.text is not None:
                val = shared[int(v.text)]
            elif t == 'inlineStr' and is_ is not None:
                val = ''.join(x.text or '' for x in is_.iter('{%s}t' % ns['m']))
            elif v is not None and v.text is not None:
                txt = v.text
                try:
                    val = float(txt) if ('.' in txt or 'e' in txt.lower()) else int(txt)
                except ValueError:
                    val = txt
            else:
                val = None
            cells[ref] = val
        sheets[name] = cells
    return sheets


def col(ref):
    return re.match(r'[A-Z]+', ref).group(0)


# ---------------------------------------------------------------- main
def main():
    if '--selftest' in sys.argv:
        sys.exit(0 if selftest() else 1)
    xlsx = next((a for a in sys.argv[1:] if a.endswith('.xlsx')), None)
    if not xlsx or not os.path.exists(xlsx):
        print('usage: python3 narrative_eval.py <workbook.xlsx>   (or --selftest)')
        sys.exit(2)
    if not selftest():
        sys.exit(1)

    sheets = read_sheets(xlsx)
    nv = sheets.get('Narrative')
    if nv is None:
        print("no 'Narrative' sheet in", xlsx)
        sys.exit(2)
    rows = []
    for r in range(7, 67):
        draft = nv.get(f'G{r}')
        if draft is None or not str(draft).strip():
            continue
        note = nv.get(f'H{r}') or ''
        scen_note = nv.get(f'C{r}') or ''
        try:
            b2 = float(nv[f'D{r}'])
            b30 = float(nv[f'E{r}'])
            credit = float(nv[f'F{r}'])
        except (KeyError, TypeError, ValueError):
            rows.append(dict(row=r, scenario=str(scen_note), status='SKIPPED',
                             reasons=[('MISSING_SCENARIO', 'bp@2y / bp@30y / credit not filled in')], words=None))
            continue
        facts = build_facts(b2, b30, credit)
        status, reasons, words, nums, approved = validate_narrative(str(draft), facts)
        rows.append(dict(row=r, scenario=f"{scenario_name(b2, b30, credit)} ({sbp(b2)}/{sbp(b30)}/{sbp(credit)})",
                         status=status, reasons=reasons, words=words, numbers=nums, approved=approved,
                         draft=str(draft), note=str(note)))

    scored = [x for x in rows if x['status'] in ('PASS', 'REJECTED')]
    passed = sum(1 for x in scored if x['status'] == 'PASS')
    hist = {}
    for x in rows:
        for code, _d in x['reasons']:
            hist[code] = hist.get(code, 0) + 1
    print(f"== Narrative eval — {len(scored)} drafts scored, {len(rows)} rows read ==")
    for x in rows:
        head = f"row {x['row']:>2}  {x['status']:<8}"
        if 'words' in x and x['words'] is not None and 'approved' in x:
            head += f"  words {x['words']:>3}  numbers {x['approved']}/{x['numbers']}"
        head += f"  {x['scenario']}"
        print(head)
        for code, d in x['reasons']:
            print(f"          {code}: {d}")
    if scored:
        rate = passed / len(scored)
        print(f"Pass rate: {passed}/{len(scored)} ({rate:.0%})   reason histogram: "
              + (', '.join(f"{k} ×{v}" for k, v in sorted(hist.items())) or 'none'))
    else:
        print("No drafts found. Paste Copilot output into column G with the three bp values of its scenario.")
        return
    results_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results')
    os.makedirs(results_dir, exist_ok=True)
    out = dict(ranAt=datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%fZ'),
               file=xlsx, track='real-model (Copilot) — collected via workbook Narrative tab',
               samples=len(scored), pass_=passed, passRate=rate,
               reasonHistogram=hist, rows=[{k: v for k, v in x.items()} for x in rows])
    path = os.path.join(results_dir, 'llm-narrative-excel-latest.json')
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print('results written:', path)


if __name__ == '__main__':
    main()
