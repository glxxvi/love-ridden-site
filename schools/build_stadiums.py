#!/usr/bin/env python3
"""Build static/wolf-den/map/stadiums.json (every stadium in schools.csv, with map coordinates).

Run from the repo root:
    python schools/build_stadiums.py

- Looks up each stadium address once with the free US Census geocoder (no key needed),
  then OpenStreetMap's geocoder for any the Census misses (1 per second, so the first run
  takes a few minutes). Results are saved in schools/stadium-geocache.csv, so later runs
  only look up new or changed addresses.
- schools/stadium-overrides.csv fixes anything the geocoders get wrong, renames stadiums,
  and adds neutral sites. Columns: key,match,name,city,lat,lon,capacity,surface
    match = a school id or an address from schools.csv ('' for a brand-new venue)
    key   = short name you'll use in the map link (at=key)
- Addresses that couldn't be found are listed at the end; add them to the overrides file.
Standard library only.
"""
import csv, json, os, re, sys, time, unicodedata, urllib.parse, urllib.request, uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'schools', 'schools.csv')
OVR = os.path.join(ROOT, 'schools', 'stadium-overrides.csv')
CACHE = os.path.join(ROOT, 'schools', 'stadium-geocache.csv')
OUTS = [os.path.join(ROOT, d, 'wolf-den', 'map', 'stadiums.json') for d in ('static', 'public')]
JUNK = re.compile(r'premium members|sign ?up|^\s*(tbd|n/?a|\?+)\s*$', re.I)
UA = 'loveridden.com stadium map builder (contact via loveridden.com)'
# Texas, with a little slack
TX = (25.6, 36.7, -106.8, -93.3)


def slug(s):
    s = unicodedata.normalize('NFD', s or '')
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn').lower()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')


def akey(a):
    """Address key: same stadium written slightly differently still matches."""
    a = (a or '').lower()
    for x, y in ((' parkway', ' pkwy'), (' street', ' st'), (' avenue', ' ave'), (' road', ' rd'),
                 (' drive', ' dr'), (' boulevard', ' blvd'), (' highway', ' hwy'), (' north ', ' n '),
                 (' south ', ' s '), (' east ', ' e '), (' west ', ' w '), ('.', '')):
        a = a.replace(x, y)
    return re.sub(r'[^a-z0-9]+', ' ', a).strip()


def hexcolor(v):
    m = re.fullmatch(r'\s*rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)\s*', v or '')
    if m:
        return '#%02x%02x%02x' % tuple(int(x) for x in m.groups())
    m = re.fullmatch(r'\s*#?([0-9a-fA-F]{6})\s*', v or '')
    return '#' + m.group(1).lower() if m else ''


def split_addr(a):
    """'15300 E Amarillo Blvd, Amarillo, TX 79108' -> street, city, state, zip"""
    parts = [p.strip() for p in a.split(',')]
    z = re.search(r'\b(\d{5})\b', parts[-1]) if parts else None
    if len(parts) >= 3:
        return ', '.join(parts[:-2]), parts[-2], 'TX', z.group(1) if z else ''
    return a, '', 'TX', z.group(1) if z else ''


def in_tx(lat, lon):
    return TX[0] <= lat <= TX[1] and TX[2] <= lon <= TX[3]


def census_batch(rows):
    """rows: list of (id, address). Returns {id: (lat, lon)}."""
    out = {}
    for i in range(0, len(rows), 1000):
        chunk = rows[i:i + 1000]
        buf = []
        for rid, a in chunk:
            st, city, state, z = split_addr(a)
            buf.append(','.join('"%s"' % x.replace('"', '') for x in (rid, st, city, state, z)))
        body_file = ('\n'.join(buf) + '\n').encode()
        b = uuid.uuid4().hex
        body = (f'--{b}\r\nContent-Disposition: form-data; name="benchmark"\r\n\r\nPublic_AR_Current\r\n'
                f'--{b}\r\nContent-Disposition: form-data; name="addressFile"; filename="a.csv"\r\n'
                f'Content-Type: text/csv\r\n\r\n').encode() + body_file + f'\r\n--{b}--\r\n'.encode()
        req = urllib.request.Request('https://geocoding.geo.census.gov/geocoder/locations/addressbatch',
                                     data=body, headers={'Content-Type': f'multipart/form-data; boundary={b}', 'User-Agent': UA})
        print(f'  Census: sending {len(chunk)} addresses...', flush=True)
        try:
            text = urllib.request.urlopen(req, timeout=600).read().decode('utf-8', 'replace')
        except Exception as e:
            print('  Census lookup failed:', e)
            continue
        for r in csv.reader(text.splitlines()):
            if len(r) >= 6 and r[2] == 'Match' and r[5]:
                lon, lat = (float(x) for x in r[5].split(','))
                if in_tx(lat, lon):
                    out[r[0]] = (lat, lon)
    return out


def nominatim(q):
    url = 'https://nominatim.openstreetmap.org/search?' + urllib.parse.urlencode(
        {'q': q, 'format': 'json', 'limit': 1, 'countrycodes': 'us'})
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    try:
        d = json.loads(urllib.request.urlopen(req, timeout=30).read())
    except Exception:
        return None
    finally:
        time.sleep(1.1)  # OpenStreetMap asks for no more than 1 request per second
    if d:
        lat, lon = float(d[0]['lat']), float(d[0]['lon'])
        if in_tx(lat, lon):
            return lat, lon
    return None


def main():
    schools = list(csv.DictReader(open(SRC, encoding='utf-8-sig')))
    cache = {}
    if os.path.exists(CACHE):
        for r in csv.DictReader(open(CACHE, encoding='utf-8')):
            cache[r['address']] = r
    ovr = list(csv.DictReader(open(OVR, encoding='utf-8-sig'))) if os.path.exists(OVR) else []
    ovr_by_match = {}
    for o in ovr:
        m = (o.get('match') or '').strip()
        if m:
            ovr_by_match[m] = o
            ovr_by_match[akey(m)] = o

    # 1) look up addresses we haven't seen
    need = sorted({s['ADDRESS'].strip() for s in schools if s['ADDRESS'].strip()
                   and akey(s['ADDRESS']) not in cache})
    need = [a for a in need if not (ovr_by_match.get(a) or ovr_by_match.get(akey(a)) or {}).get('lat')]
    if need:
        print(f'Looking up {len(need)} new addresses')
        ids = {str(i): a for i, a in enumerate(need)}
        hits = census_batch(list(ids.items()))
        for i, a in ids.items():
            if i in hits:
                cache[akey(a)] = {'address': akey(a), 'lat': '%.6f' % hits[i][0], 'lon': '%.6f' % hits[i][1], 'source': 'census'}
        miss = [a for a in need if akey(a) not in cache]
        if miss:
            print(f'  OpenStreetMap: trying {len(miss)} the Census missed (a few minutes)')
        ctx = {}
        for s in schools:
            c = ctx.setdefault(s['ADDRESS'].strip(), {'st': [], 'sc': []})
            if s['STADIUM'].strip() and not JUNK.search(s['STADIUM']):
                c['st'].append(s['STADIUM'].strip())
            c['sc'].append(s['SCHOOL'].strip())
        for n, a in enumerate(miss, 1):
            st, city, _, z = split_addr(a)
            c = ctx.get(a, {'st': [], 'sc': []})
            hit, src = None, 'osm'
            # stadium by name, then the address, then the school itself
            tries = [f'{x}, {city}, Texas' for x in dict.fromkeys(c['st'])][:2] + [a]
            tries += [f'{x} High School, {city}, Texas' for x in dict.fromkeys(c['sc'])][:2]
            for t in tries:
                if city or t == a:
                    hit = nominatim(t)
                if hit:
                    break
            if not hit and city:  # last resort: middle of town, shown as approximate on the map
                hit, src = nominatim(f'{city}, Texas'), 'city'
            if hit:
                cache[akey(a)] = {'address': akey(a), 'lat': '%.6f' % hit[0], 'lon': '%.6f' % hit[1], 'source': src}
            if n % 25 == 0:
                print(f'    {n}/{len(miss)}', flush=True)
        with open(CACHE, 'w', newline='', encoding='utf-8') as f:
            w = csv.DictWriter(f, ['address', 'lat', 'lon', 'source'])
            w.writeheader()
            w.writerows(sorted(cache.values(), key=lambda r: r['address']))

    # 2) group schools into stadiums (same address, or within ~150 m)
    venues, by_key, missing = [], {}, []
    for s in schools:
        sid, addr = s['SCHOOL ID'].strip(), s['ADDRESS'].strip()
        o = ovr_by_match.get(sid) or ovr_by_match.get(addr) or ovr_by_match.get(akey(addr)) or {}
        lat = lon = None
        approx = False
        if o.get('lat') and o.get('lon'):
            lat, lon = float(o['lat']), float(o['lon'])
        elif akey(addr) in cache:
            lat, lon = float(cache[akey(addr)]['lat']), float(cache[akey(addr)]['lon'])
            approx = cache[akey(addr)].get('source') == 'city'
        if lat is None:
            missing.append(f"{sid}: {addr or '(no address)'}")
            continue
        name = (o.get('name') or '').strip() or ('' if JUNK.search(s['STADIUM'] or '') else s['STADIUM'].strip())
        v = next((v for v in venues if abs(v['lat'] - lat) < .0014 and abs(v['lon'] - lon) < .0014), None)
        if not v:
            v = {'lat': lat, 'lon': lon, 'n': '', 'c': '', 'a': addr, 'cap': 0, 'sf': '', 's': [], 'k': (o.get('key') or '').strip(), 'q': approx}
            venues.append(v)
        if name and (not v['n'] or o.get('name')):
            v['n'] = name
        city = (o.get('city') or '').strip() or split_addr(addr)[1] or s['CITY'].strip()
        v['c'] = v['c'] or city
        cap = re.sub(r'[^\d]', '', (o.get('capacity') or s['CAPACITY'] or ''))
        v['cap'] = max(v['cap'], int(cap) if cap else 0)
        v['sf'] = v['sf'] or (o.get('surface') or s['SURFACE'] or '').strip()
        v['k'] = v['k'] or (o.get('key') or '').strip()
        v['s'].append(sid)

    # brand-new venues that only exist in the overrides file (neutral sites)
    for o in ovr:
        if not (o.get('match') or '').strip() and o.get('lat') and o.get('key'):
            venues.append({'lat': float(o['lat']), 'lon': float(o['lon']), 'n': o.get('name', '').strip(),
                           'c': o.get('city', '').strip(), 'a': '', 'cap': int(re.sub(r'[^\d]', '', o.get('capacity') or '') or 0),
                           'sf': (o.get('surface') or '').strip(), 's': [], 'k': o['key'].strip(), 'q': False})

    for v in venues:
        v['n'] = v['n'] or 'Stadium'
        v['k'] = v['k'] or slug(f"{v['n']} {v['c']}")
    seen = {}
    for v in venues:  # make keys unique
        k = v['k']
        seen[k] = seen.get(k, 0) + 1
        if seen[k] > 1:
            v['k'] = f'{k}-{seen[k]}'

    info = {s['SCHOOL ID'].strip(): s for s in schools}
    out = {
        'v': [{'k': v['k'], 'n': v['n'], 'c': v['c'], 'y': round(v['lat'], 5), 'x': round(v['lon'], 5),
               'cap': v['cap'] or None, 'sf': v['sf'] or None, 's': v['s'], **({'q': 1} if v['q'] else {})} for v in venues],
        's': {sid: [info[sid]['SCHOOL'].strip(), info[sid]['MASCOT'].strip(), hexcolor(info[sid]['PRIMARY ACCENT COLOR']),
                    hexcolor(info[sid]['SECONDARY COLOR']), (info[sid]['LOGO NAME'] or '').strip()]
              for v in venues for sid in v['s']},
    }
    data = json.dumps(out, separators=(',', ':'), ensure_ascii=False)
    for p in OUTS:
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, 'w', encoding='utf-8').write(data)
    print(f'\nWrote {len(venues)} stadiums for {sum(len(v["s"]) for v in venues)} schools ({len(data) // 1024} KB).')
    approx = [v['n'] + ' (' + v['c'] + ')' for v in venues if v['q']]
    if approx:
        print(f'\n{len(approx)} stadiums are placed in the middle of town for now (fix in stadium-overrides.csv):')
        for m in approx:
            print('  ', m)
    if missing:
        print(f'\n{len(missing)} schools have no location yet (add them to schools/stadium-overrides.csv):')
        for m in missing:
            print('  ', m)


if __name__ == '__main__':
    main()
