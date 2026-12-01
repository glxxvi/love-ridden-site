#!/usr/bin/env python3
"""Build static/tools/football/schools.json from schools/schools.csv.

Run from the repo root after editing the sheet:
    python3 schools/build.py
Then run hugo as usual. Blank cells are fine; junk cells (e.g. scraped
"Premium Members Only" text) are dropped and listed in the report.
"""
import csv, json, os, re, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'schools', 'schools.csv')
EXTRA = os.path.join(ROOT, 'schools', 'extra-terms.csv')
LOGOS = os.path.join(ROOT, 'static', 'logos', 'schools')
OUT = os.path.join(ROOT, 'static', 'tools', 'football', 'schools.json')

# Short labels the app already used; anything else is generated (or taken from an ABBR column if you add one).
ABBR = {
    'san-augustine-wolves': 'SA', 'joaquin-rams': 'RAMS', 'garrison-bulldogs': 'GAR',
    'hemphill-hornets': 'HEM', 'shelbyville-dragons': 'SHEL', 'timpson-bears': 'TIM',
}
JUNK = re.compile(r'premium members|sign ?up|^\s*(tbd|n/?a|\?+)\s*$', re.I)


def norm(s):
    s = unicodedata.normalize('NFD', s or '')
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn').lower()
    s = s.replace('&', ' and ').replace("'", '')
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


def color(v):
    v = (v or '').strip()
    m = re.fullmatch(r'rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)', v)
    if m:
        c = [int(x) for x in m.groups()]
    elif re.fullmatch(r'#[0-9a-fA-F]{6}', v):
        c = [int(v[i:i + 2], 16) for i in (1, 3, 5)]
    else:
        return None
    return c if all(0 <= x <= 255 for x in c) else None


def abbr(school):
    words = [w for w in re.split(r'[\s\-/]+', school.replace('.', '')) if w]
    if len(words) == 1:
        w = re.sub(r'[^A-Za-z0-9&]', '', words[0]).upper()
        return w if len(w) <= 4 else w[:3]
    return ''.join(w[0] for w in words if w[0].isalnum()).upper()[:4]


def main():
    rows = list(csv.DictReader(open(SRC, encoding='utf-8-sig')))
    extra = {}
    if os.path.exists(EXTRA):
        for r in csv.DictReader(open(EXTRA, encoding='utf-8-sig')):
            extra.setdefault(r['SCHOOL ID'].strip(), []).extend(t for t in r['EXTRA TERMS'].split(','))
    logos = set(os.listdir(LOGOS)) if os.path.isdir(LOGOS) else set()

    out, seen, report = [], set(), {'logo_name_fixed': [], 'junk': [], 'no_logo': [], 'no_color': [], 'dupe': [], 'unused_logo': []}
    for r in rows:
        g = lambda k: (r.get(k) or '').strip()
        sid = g('SCHOOL ID')
        if not sid:
            continue
        if sid in seen:
            report['dupe'].append(sid)
            continue
        seen.add(sid)
        for k in ('STADIUM', 'CAPACITY', 'SURFACE', 'MASCOT', 'COUNTY'):
            if JUNK.search(g(k)):
                report['junk'].append(f'{sid} {k}={g(k)!r}')
                r[k] = ''
        school, mascot = g('SCHOOL'), g('MASCOT')
        terms = [g('TERMS FOR AUTOFILL')] + extra.get(sid, [])
        keys = []
        for t in ','.join(terms).split(','):
            n = norm(t)
            if n and n not in keys:
                keys.append(n)
        logo = g('LOGO NAME') or sid + '.png'
        if logo not in logos and sid + '.png' in logos:
            report['logo_name_fixed'].append(f'{sid} (sheet says {logo})')
            logo = sid + '.png'
        has_logo = logo in logos
        if not has_logo:
            report['no_logo'].append(sid)
        p, s, t3 = color(g('PRIMARY ACCENT COLOR')), color(g('SECONDARY COLOR')), color(g('TERTIARY COLOR'))
        if not p:
            report['no_color'].append(sid)
        cap = re.sub(r'[^\d]', '', g('CAPACITY'))
        rec = {
            'id': sid, 'n': school, 'm': mascot, 'c': g('CITY'), 'co': g('COUNTY'),
            'cl': g('CLASSIFICATION'), 'd': g('DISTRICT'), 'r': g('REGION'),
            'st': g('STADIUM'), 'cap': int(cap) if cap else None, 'sf': g('SURFACE'),
            'a': g('ABBR') or ABBR.get(sid) or abbr(school),
            'p': p, 's': s, 't': t3, 'k': keys,
            'logo': logo if has_logo else None,
        }
        out.append({k: v for k, v in rec.items() if v not in (None, '', [])})
    report['unused_logo'] = sorted(logos - {o.get('logo') for o in out} - {'.DS_Store'})

    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(out)} schools -> {os.path.relpath(OUT, ROOT)} ({os.path.getsize(OUT) // 1024} KB)')
    for k, v in report.items():
        if v:
            print(f'  {k}: {len(v)}' + ('' if k == 'no_logo' else '  ' + '; '.join(v[:50])))
    return 0


if __name__ == '__main__':
    sys.exit(main())
