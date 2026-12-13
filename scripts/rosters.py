r"""Turn The Wolf Den roster spreadsheet into the roster file PINES shows on a school page.

Only normal roster info goes in: number, name, position, class, height, weight, captain, and each season's head
coach and coaching staff (role and name). The Notes column ([T] transfers, DNP reasons, scholarship offers, honors)
and the "Total Years" coach history are left out on purpose, and so are rows marked with "!".

Export the spreadsheet as CSV (the "Player Rosters" and "Coach Rosters" tables), then run from the repo's top folder:
    python scripts\rosters.py "C:\path\to\Player Rosters.csv" "C:\path\to\Coach Rosters.csv"
It writes pines/data/rosters/san-augustine-wolves.json. Keep the spreadsheet itself out of the repo.
"""
import csv, json, os, re, sys

TEAM = 'san-augustine-wolves'
players_csv = sys.argv[1]
coaches_csv = sys.argv[2] if len(sys.argv) > 2 else None
OUT = os.path.join('pines', 'data', 'rosters', f'{TEAM}.json')
PLACEHOLDER = {'some kid', 'tbd', 'unknown', '?'}

def clean(t):
    t = (t or '').replace('\u201c', '"').replace('\u201d', '"').replace('\u2019', "'").replace('\u2018', "'")
    return re.sub(r'\s+', ' ', t).strip()

def strip_tags(t):
    return clean(re.sub(r'\[[^\]]*\]', '', t))  # drops [T], [C], [JV] style markers

def height(t):
    t = clean(t).replace('"', '')
    m = re.match(r"^(\d)\s*'\s*(\d{1,2})?$", t)
    return f"{m.group(1)}-{m.group(2) or 0}" if m else ''

seasons = {}
season = None
for row in csv.reader(open(players_csv, encoding='utf-8-sig')):
    row = [clean(c) for c in row] + [''] * 7
    first = row[0]
    m = re.match(r'^((?:19|20)\d\d) ROSTER', first)
    if m:
        season = m.group(1); seasons[season] = {'players': [], 'coach': '', 'staff': []}; continue
    if not season or not first: continue
    if first.lower().startswith('coach:'):
        seasons[season]['coach'] = re.sub(r'\s*\(.*$', '', clean(first.split(':', 1)[1])); continue  # name only, no honors
    if not first.startswith('#') or first.startswith('!') or row[1].startswith('!'):
        continue  # headers, totals lines, and rows marked "!"
    name = row[1]
    if not name or name.lower() in PLACEHOLDER: continue
    wt = re.sub(r'\D', '', row[5])
    seasons[season]['players'].append({
        'no': first.replace('#', '').replace(' ', ''),
        'name': strip_tags(name),
        'pos': strip_tags(row[2]),
        'cl': strip_tags(row[3]),
        'ht': height(row[4]),
        'wt': int(wt) if wt else None,
        'cap': '[C]' in name,
    })

if coaches_csv:
    season = None
    for row in csv.reader(open(coaches_csv, encoding='utf-8-sig')):
        row = [clean(c) for c in row] + [''] * 5
        m = re.match(r'^((?:19|20)\d\d) ROSTER', row[0])
        if m:
            season = m.group(1); seasons.setdefault(season, {'players': [], 'coach': '', 'staff': []}); continue
        if not season or row[0] == 'Role' or not row[1]: continue
        role = row[0] or 'Assistant coach'
        seasons[season]['staff'].append({'role': role.replace('Ass. ', 'Assistant '), 'name': row[1]})
        if 'head coach' in role.lower() and not seasons[season]['coach']: seasons[season]['coach'] = row[1]

def num_key(p):
    m = re.match(r'\d+', p['no']); return int(m.group()) if m else 999
for s in seasons.values(): s['players'].sort(key=num_key)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({'team': TEAM, 'seasons': seasons}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(f"Wrote {OUT}: " + ', '.join(f"{y} ({len(s['players'])} players{', coach ' + s['coach'] if s['coach'] else ''})" for y, s in sorted(seasons.items())))
