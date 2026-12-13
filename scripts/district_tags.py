r"""Tag district games in the game files, using the pigskinprep schedule pages saved by get_schedules.py.

Pigskinprep marks district games with * (2000 on; 1998-1999 pages have no marks). Each district game on a page
is matched to its row in static/wolf-den/data/games/<team>.json by season, score, opponent name and date, and
both teams' copies of the game get tagged. Scores and everything else in the files stay as they are.

Run from the repo's top folder:
    python scripts\district_tags.py "C:\path\to\schedules-all.zip"            (dry run: just reports)
    python scripts\district_tags.py "C:\path\to\schedules-all.zip" --write    (updates the game files)
The source can be the zip (zips inside it are read too) or an unzipped schedules folder.

Game rows get an 8th column: 'D' district, 'N' non-district. Games an admin entered (9th column 'a') keep their tag. Only team-seasons where at least one district game
was found get tags, so seasons without pages (like 2025 if it wasn't downloaded) stay untagged.
Re-running is safe: tags are recomputed from the pages each time.
"""
import re, sys, os, io, json, glob, html, zipfile, collections

args = [a for a in sys.argv[1:] if not a.startswith('--') and not (sys.argv.index(a) > 0 and sys.argv[sys.argv.index(a) - 1] == '--show')]
root = args[0]
gdir = args[1] if len(args) > 1 else os.path.join('static', 'wolf-den', 'data', 'games')
schools_path = args[2] if len(args) > 2 else os.path.join('static', 'tools', 'football', 'schools.json')
WRITE = '--write' in sys.argv
schools = json.load(open(schools_path))
byid = {s['id']: s for s in schools}

def norm(t):
    t = html.unescape(t).lower().replace('&', ' and ')
    t = re.sub(r"[^a-z0-9 ]+", ' ', t)
    t = re.sub(r'\b(vs|at|the|high|school|hs)\b', ' ', t)
    return ' '.join(t.split())

def names_for(sid):
    s = byid.get(sid)
    if not s: return {norm(sid.replace('-', ' '))}
    out = {norm(s['n']), norm(s['n'] + ' ' + s['m']), norm(s.get('c', ''))}
    for k in s.get('k', []) or []: out.add(norm(k))
    return {x for x in out if x}

def name_score(page, cands):
    p = norm(page)
    if not p: return 0
    best = 0
    for c in cands:
        if p == c: return 3
        if c and (p.startswith(c) or c.startswith(p)) : best = max(best, 2)
        elif set(p.split()) & set(c.split()): best = max(best, 1)
    return best

# ---- load all games, index by (season, pf, pa)
def season_of(d):
    d = str(d)
    if '-' not in d: return int(d)
    y, m = int(d[:4]), int(d[5:7]); return y - 1 if m <= 2 else y
files, idx = {}, collections.defaultdict(list)
for f in glob.glob(os.path.join(gdir, '*.json')):
    tid = os.path.basename(f)[:-5]
    g = json.load(open(f))['g']; files[tid] = g
    for i, r in enumerate(g):
        idx[(season_of(r[0]), r[3], r[4])].append((tid, i))
oppnames = {}
def opp_names(row):
    return names_for(row[1]) if row[1] else {norm(row[2])}

MON = {m: i for i, m in enumerate(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'], 1)}
def page_text(raw):
    t = raw.decode('latin-1')
    t = re.sub(r'(?is)<(script|style).*?</\1>', ' ', t)
    t = re.sub(r'<[^>]+>', ' ', t); t = html.unescape(t).replace('\xa0', ' ')
    return re.sub(r'\s+', ' ', t)

REC = r'(?:\(\s*\d+\s*-\s*\d+(?:\s*-\s*\d+)?\s*\)\s*)'
# 2009+ formats: [date] vs|at [*]Name [(rec)] [*] (W 12-7)
NEW = re.compile(r'(?:(\d{1,2})/(\d{1,2})|(\d{1,2})-([A-Za-z]{3}))?\s*(?:vs\.?|at)\s+(\*?)\s*([A-Za-z0-9 .\'&/-]+?)\s*' + REC + r'?(\*?)\s*(?:\([^)]*\)\s*)??\(\s*([WLT])\s+(\d+)\s*-\s*(\d+)\s*\)')
# 1998-2008 weekly format: Week n [*]NAME pick W pf pa
OLD = re.compile(r'(?:Week \d+|Playoff \d+)\s+(?:(?:vs|at)\.?\s+)?(\*?)([A-Z][A-Za-z0-9 .\'&/-]*?)\s+-?\d+\s+([WLT])\s+(\d+)\s+(\d+)\s')

def games_in(raw, season):
    t = page_text(raw)
    out = []
    for m in OLD.finditer(t):
        out.append(dict(dist=m.group(1) == '*', opp=m.group(2), res=m.group(3), pf=int(m.group(4)), pa=int(m.group(5)), md=None))
    if not out:
        for m in NEW.finditer(t):
            md = None
            if m.group(1): md = (int(m.group(1)), int(m.group(2)))
            elif m.group(3) and m.group(4).lower()[:3] in MON: md = (MON[m.group(4).lower()[:3]], int(m.group(3)))
            a, b = int(m.group(9)), int(m.group(10))
            out.append(dict(dist=bool(m.group(5) or m.group(7)), opp=m.group(6), res=m.group(8), pf=a, pa=b, md=md))
    for g in out: g['season'] = season
    return out

def find(g):
    pf, pa = g['pf'], g['pa']
    if g['res'] == 'L' and pf > pa: pf, pa = pa, pf   # some pages list winner first
    if g['res'] == 'W' and pf < pa: pf, pa = pa, pf
    best, score = [], 0
    for tid, i in idx.get((g['season'], pf, pa), []):
        r = files[tid][i]
        sc = name_score(g['opp'], opp_names(r))
        if not sc: continue
        if g['md'] and '-' in str(r[0]):
            m, d = int(r[0][5:7]), int(r[0][8:10])
            sc += 2 if (m, d) == g['md'] else (1 if abs((m - g['md'][0]) * 31 + d - g['md'][1]) <= 2 else -2)
        if sc > score: best, score = [(tid, i)], sc
        elif sc == score: best.append((tid, i))
    return best, score

def mirror(tid, i):
    r = files[tid][i]
    if not r[1] or r[1] not in files: return None
    for j, q in enumerate(files[r[1]]):
        if q[1] == tid and q[3] == r[4] and q[4] == r[3] and season_of(q[0]) == season_of(r[0]) and (str(q[0]) == str(r[0]) or '-' not in str(r[0]) or '-' not in str(q[0])):
            return (r[1], j)
    return None

stats = collections.Counter(); dist = set(); seasons = set()
def pages(src):
    """Yield (path, bytes) for every saved page in a folder or zip, opening zips inside zips."""
    def from_zip(z, prefix):
        for name in z.namelist():
            if name.lower().endswith('.zip'):
                yield from from_zip(zipfile.ZipFile(io.BytesIO(z.read(name))), prefix + name[:-4] + '/')
            elif re.search(r'\.html?$', name, re.I) and not os.path.basename(name).startswith('first-miss'):
                yield prefix + name, z.read(name)
    if os.path.isdir(src):
        for dirpath, _, names in os.walk(src):
            for n in names:
                p = os.path.join(dirpath, n)
                if n.lower().endswith('.zip'): yield from from_zip(zipfile.ZipFile(p), os.path.relpath(p, src)[:-4] + '/')
                elif re.search(r'\.html?$', n, re.I) and not n.startswith('first-miss'): yield os.path.relpath(p, src), open(p, 'rb').read()
    else:
        yield from from_zip(zipfile.ZipFile(src), '')

for path, raw in pages(root):
        years = re.findall(r'(?:19|20)\d\d', path.replace('\\', '/'))
        if not years: continue
        season = int(years[-1])
        seasons.add(season)
        for g in games_in(raw, season):
            if not g['dist']: continue
            stats['district games on pages'] += 1
            hits, sc = find(g)
            if len(hits) == 1:
                stats['matched'] += 1; dist.add(hits[0]); mr = mirror(*hits[0])
                if mr: dist.add(mr)
            elif hits: stats['ambiguous'] += 1
            else: stats['no match'] += 1

# team-seasons with at least one district game get D/N on every regular-season row
covered = {(tid, season_of(files[tid][i][0])) for tid, i in dist}
tagged = collections.Counter()
for tid, g in files.items():
    changed = False
    for i, r in enumerate(g):
        while len(r) < 7: r.append('')
        if len(r) > 8 and r[8] == 'a': continue  # entered by an admin in Admin -> History: keep its tag
        key = (tid, season_of(r[0]))
        if key not in covered: continue
        tag = 'D' if (tid, i) in dist else 'N'
        if len(r) < 8: r.append(tag)
        else: r[7] = tag
        tagged[tag] += 1; changed = True
    if changed and WRITE:
        json.dump({'g': g}, open(os.path.join(gdir, tid + '.json'), 'w'), separators=(',', ':'))
print(dict(stats)); print('rows tagged', dict(tagged)); print('team-seasons covered', len(covered)); print('seasons', sorted(seasons))
if '--show' in sys.argv:
    tid = sys.argv[sys.argv.index('--show') + 1]
    for y in sys.argv[sys.argv.index('--show') + 2].split(','):
        print(y, [((r[1] or r[2])[:16] + ':' + (r[7] if len(r) > 7 else '-')) for r in files[tid] if str(r[0]).startswith(y)])
