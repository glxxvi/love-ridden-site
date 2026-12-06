// render.js — turns a writeup (the JSON the form edits) into the forum post HTML.
// The post's look lives in post.css (one shared template); this file only fills in the week's data.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const attr = esc;

// Text people type: **bold**, and two ways to flag something that isn't confirmed yet:
//   {{anything}}  -> red box over the whole phrase
//   219~  6~      -> red box over that number (the habit from the hand-written stat notes)
export function fmt(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\{\{(.+?)\}\}/g, '<span class="unv" title="Not confirmed yet">$1</span>')
    .replace(/(\d[\d,.]*\+?)~/g, '<span class="unv" title="Not confirmed yet">$1</span>')
    .replace(/\n/g, '<br>');
}
export const hasUnconfirmed = (html) => html.includes('class="unv"');

const num = (s) => { const m = String(s ?? '').replace(/[{}~,]/g, '').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; };

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).replace(/ (\d+),/, '&nbsp;$1,');
}
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}&nbsp;${h < 12 ? 'AM' : 'PM'}`;
}
const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
export { ord };

// A CSS string can't hold a raw quote, backslash or line break: one stray character there breaks the whole poll style.
const cssStr = (t) => String(t ?? '').replace(/[\r\n]+/g, ' ').replace(/[<>]/g, '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
export function pollOf(w) {
  const p = w.poll;
  if (typeof p === 'string' || !p) return { show: true, question: p || 'Who do you have taking it?', opts: [{ team: 'L', text: '' }, { team: 'R', text: '' }] };
  return p;
}
function pollMap(w) {
  const p = pollOf(w);
  const v = (o, i) => o.team === 'L' ? `--t${i}: var(--home); --t${i}b: var(--home2); --t${i}-logo: var(--home-logo);`
    : o.team === 'R' ? `--t${i}: var(--away); --t${i}b: var(--away2); --t${i}-logo: var(--away-logo);`
    : `--t${i}: #6b7280; --t${i}b: #e5e7eb; --t${i}-logo: none;`;
  return `/* Poll: which team's color and logo goes with each option, in the order the options are entered on the forum */
section[data-controller="core.front.core.poll"] {
  ${(p.opts || []).slice(0, 2).map((o, i) => v(o, i + 1)).join('\n  ')}
}`;
}
export function pollMock(w) {
  const p = pollOf(w);
  if (!p.show) return '';
  const name = (o) => o.text || (o.team === 'L' ? w.L.city : o.team === 'R' ? w.R.city : 'Other');
  const pct = [58, 42];
  return `<section data-controller="core.front.core.poll" style="margin-top:28px">
  <h2 class="ipsType_sectionTitle">${esc(p.title || 'Poll')}<p>Preview of the forum poll</p></h2>
  <ol class="cPollList" style="list-style:none;padding:0"><li><h3><span>1. ${esc(p.question)}</span></h3>
  <ul class="cPollList_choices" style="list-style:none;padding:0">${(p.opts || []).slice(0, 2).map((o, i) => `<li>
    <div class="ipsGrid_span4">${esc(name(o))}</div>
    <div class="ipsGrid_span7"><span class="cPollVoteBar"><span class="cPollVoteBar_inside" style="width: ${pct[i]}%" data-votes="${pct[i]}%"></span></span></div>
    <div class="ipsGrid_span1"><a>${pct[i] / 2} votes</a></div></li>`).join('')}</ul></li></ol></section>`;
}

function weekBlock(w) {
  return `.wd, section[data-controller="core.front.core.poll"] {
  --home: ${w.L.c1 || '#555'};  --home2: ${w.L.c2 || '#111'};
  --away: ${w.R.c1 || '#555'};  --away2: ${w.R.c2 || '#111'};
  --home-logo: url(${w.L.logo || ''});
  --away-logo: url(${w.R.logo || ''});
}
section[data-controller="core.front.core.poll"] .cPollList > li > h3 > span::after { content: "${cssStr(pollOf(w).question || 'Who do you have taking it?')}"; }`;
}

function teamCell(t) {
  return `<td>
					${t.logo ? `<img alt="${attr(t.city + ' ' + t.mascot)}" class="team-logo" src="${attr(t.logo)}">` : ''}
					<div class="team-city"><strong>${esc(t.city)}</strong></div>
					${t.wordmark ? `<img alt="${attr(t.mascot)}" class="team-wordmark" src="${attr(t.wordmark)}">` : `<div class="team-city">${esc(t.mascot)}</div>`}
				</td>`;
}

function mapLinks(v) {
  const ll = v.lat && v.lng ? `${v.lat},${v.lng}` : '';
  const q = encodeURIComponent([v.name, v.address || (v.city ? v.city + ', TX' : '')].filter(Boolean).join(', '));
  return {
    embed: `https://maps.google.com/maps?q=${ll || q}&z=16&output=embed`,
    apple: `https://maps.apple.com/?q=${encodeURIComponent(v.name || '')}${ll ? `&ll=${ll}` : `&address=${q}`}`,
    google: `https://www.google.com/maps/search/?api=1&query=${ll || q}`,
    waze: ll ? `https://waze.com/ul?ll=${ll}&navigate=yes` : `https://waze.com/ul?q=${q}&navigate=yes`,
  };
}

function actions(w) {
  const list = [];
  const v = w.venue || {};
  if (v.name) {
    const m = mapLinks(v);
    list.push({ k: 'm', label: 'Map', sub: 'Directions', panel: `<h4>${esc(v.name)}</h4>
			<iframe loading="lazy" src="${attr(m.embed)}" title="Map"></iframe>
			${v.address || v.tip ? `<div class="tip">${fmt([v.address, v.tip].filter(Boolean).join('. ').replace(/\.\./g, '.'))}</div>` : ''}
			<div class="row"><a href="${attr(m.apple)}" rel="external nofollow">Apple Maps</a> <a href="${attr(m.google)}" rel="external nofollow">Google Maps</a> <a href="${attr(m.waze)}" rel="external nofollow">Waze</a></div>` });
  }
  if (w.watch && (w.watch.text || w.watch.link)) {
    list.push({ k: 'w', label: 'Watch', sub: 'Broadcast', panel: `<h4>How to watch</h4>
			${w.watch.text ? `<div>${fmt(w.watch.text)}</div>` : ''}
			${w.watch.link ? `<div class="row"><a href="${attr(w.watch.link)}" rel="external nofollow">${esc(w.watch.linkText || 'Watch')}</a></div>` : ''}` });
  }
  const tk = w.tickets || {};
  if ((tk.prices || []).some((p) => p[0] || p[1]) || tk.link || tk.tip) {
    list.push({ k: 't', label: 'Tickets', sub: 'Prices', panel: `<h4>Tickets</h4>
			${(tk.prices || []).length ? `<div class="price">${tk.prices.filter((p) => p[0] || p[1]).map(([a, b]) => `<span>${esc(a)}</span><b>${fmt(b)}</b>`).join('')}</div>` : ''}
			${tk.tip ? `<div class="tip">${fmt(tk.tip)}</div>` : ''}
			${tk.link ? `<div class="row"><a href="${attr(tk.link)}" rel="external nofollow">${esc(tk.linkText || 'Buy online')}</a></div>` : ''}` });
  }
  if (!list.length) return { inputs: '', html: '' };
  const n = list.length;
  const inputs = `<input id="wd-a0" name="wd-a" type="radio">` + list.map((a) => `<input id="wd-a${a.k}" name="wd-a" type="radio">`).join('');
  const html = `<div class="actions"${n < 3 ? ` style="grid-template-columns: repeat(${n}, 1fr); max-width: ${n * 140}px;"` : ''}>
		${list.map((a) => `<label class="btn o-a${a.k}" for="wd-a${a.k}">${a.label}<small>${a.sub}</small></label><label class="btn shut c-a${a.k}" for="wd-a0">${a.label}<small>Close</small></label>`).join('')}
	</div>
	${list.map((a, i) => `<div class="xpanel p${a.k}" style="--caret: ${((i + 0.5) * 100 / n).toFixed(1)}%;">
			${a.panel}
		</div>`).join('\n\t')}`;
  return { inputs, html };
}

function cmpRow(r, season) {
  const L = String(r.L ?? '').trim(), R = String(r.R ?? '').trim();
  const empty = !L && !R;
  let dl = '', dr = '';
  if (r.vs && season) {
    const base = season.find((x) => x.label === r.vs);
    const diff = (a, b) => {
      const x = num(a), y = num(b);
      if (x == null || y == null) return '';
      const d = x - y, good = r.better === 'low' ? d <= 0 : d >= 0;
      return `<span class="stat-diff ${good ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d.toFixed(1)}</span>`;
    };
    if (base) { dl = diff(L, base.L); dr = diff(R, base.R); }
  }
  return `<tr${empty ? ' class="tbd"' : ''}>
								<td class="left-col">${L ? fmt(L) + dl : '&mdash;'}</td>
								<td class="mid-col">${esc(r.label)}</td>
								<td class="right-col">${R ? dr + fmt(R) : '&mdash;'}</td>
							</tr>`;
}

function compare(w) {
  const seasonHas = (w.season || []).some((r) => r.L || r.R), distHas = (w.district || []).some((r) => r.L || r.R);
  if (!seasonHas && !distHas) return '';
  const table = (rows, season) => `<table class="compare-table"><tbody>${rows.map((r) => cmpRow(r, season)).join('')}</tbody></table>`;
  if (!distHas) return `<div class="tabbox">${table(w.season)}</div>`;
  return `<div class="tabbox">
		<input id="wd-t1" name="wd-cmp" type="radio"> <input id="wd-t2" name="wd-cmp" type="radio">
		<div class="tabs"><label for="wd-t1">Season</label><label for="wd-t2">District</label></div>
		<div class="stack">
			<div class="pane p1">${table(w.season)}</div>
			<div class="pane p2">${table(w.district, w.season)}</div>
		</div>
	</div>`;
}

function players(w) {
  const ps = (w.players || []).filter((p) => p.name);
  if (!ps.length) return '';
  return `<div class="tpanel pk"><div class="swipe">${ps.map((p, i) => {
    const t = p.side === 'R' ? w.R : w.L;
    const tag = [p.cls, p.pos].filter(Boolean).map(esc).join(' &middot; ');
    return `
				<div class="player ${p.side === 'R' ? 'away' : 'home'}">
					<div class="photo">${p.photo ? `<img alt="${attr(p.name)}" src="${attr(p.photo)}">` : `<span class="num">${esc(p.num || initials(p.name))}</span>`}${tag ? `<span class="tag">${tag}</span>` : ''}</div>
					<div class="pinfo">
						<div class="pos">${esc(t.city)}${p.pos ? ` &middot; ${esc(p.pos)}` : ''}</div>
						<div class="nm">${fmt(p.name)}</div>
						<div class="stats">${(p.stats || []).filter((s) => s[0] || s[1]).map(([v, l]) => `<div><b>${fmt(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>
					</div>
					<div class="count">${i + 1} / ${ps.length}${i === 0 && ps.length > 1 ? ' &middot; swipe &rarr;' : ''}</div>
					${p.spot ? `<div class="spot">${fmt(p.spot)}</div>` : ''}
				</div>`;
  }).join('')}
			</div></div>`;
}

function programs(w) {
  const pg = w.programs || {};
  const side = (c, cls) => !c || !c.name ? `<div class="side ${cls}"></div>` : `<div class="side ${cls}">
					<div class="cph">${c.photo ? `<img alt="${attr(c.name)}" src="${attr(c.photo)}">` : `<span>${initials(c.name)}</span>`}</div>
					<div class="cinfo">
						<div class="cnm">${esc(c.name)}</div>
						<div class="cyr">${[c.years, c.since].filter(Boolean).map(esc).join('<br>')}</div>
						${(c.facts || []).length ? `<dl class="cdl">${c.facts.filter((f) => f[0] || f[1]).map(([a, b]) => `<dt>${esc(a)}</dt><dd>${fmt(b)}</dd>`).join('')}</dl>` : ''}
					</div>
				</div>`;
  const hasCoach = (pg.L && pg.L.name) || (pg.R && pg.R.name);
  const rows = (pg.rows || []).filter((r) => r.some(Boolean));
  if (!hasCoach && !rows.length) return '';
  return `<div class="tpanel pp">
			${hasCoach ? `<input id="wd-c" type="checkbox">
			<div class="crow">
				${side(pg.L, 'home')}
				<label class="coachtog" for="wd-c">Coach</label>
				${side(pg.R, 'away')}
			</div>` : ''}
			${rows.length ? `<table class="mini"><tbody>${rows.map(([a, b, c]) => `<tr><td>${fmt(a)}</td><td>${esc(b)}</td><td>${fmt(c)}</td></tr>`).join('')}</tbody></table>` : ''}
		</div>`;
}

function road(w) {
  const r = w.road || {};
  if (!r.show) return '';
  const tm = (t) => `<div class="tm" style="--c:${attr(t.color || '#888')}">${t.logo ? `<img alt="" src="${attr(t.logo)}">` : '<i></i>'}${esc(t.name)}<span>${fmt(t.rec || '')}</span></div>`;
  const paths = (r.paths || []).filter((p) => p.some(Boolean));
  const pts = (i) => {
    let f = 0, a = 0, ok = paths.length > 0;
    for (const p of paths) { const m = String(p[i]).match(/(\d+)\s*-\s*(\d+)/); if (!m) { ok = false; break; } f += +m[1]; a += +m[2]; }
    return ok ? `${f}-${a}` : '';
  };
  return `<div class="tpanel pr">
			${(r.semis || []).length ? `<div class="brk">
				${r.semis.map((s) => `<div class="semi${s.now ? ' now' : ''}">
					${s.label ? `<small>${esc(s.label)}</small>` : ''}
					${(s.teams || []).map(tm).join('\n\t\t\t\t\t')}
				</div>`).join('\n\t\t\t\t')}
				${r.final && r.final.title ? `<div class="fin"><b>${esc(r.final.title)}</b>${r.final.sub ? `<small>${fmt(r.final.sub)}</small>` : ''}</div>` : ''}
			</div>` : ''}
			${paths.length ? `<table class="paths">
				<caption>How they got here</caption>
				<thead><tr><th></th><th>${esc(w.L.city)}</th><th>${esc(w.R.city)}</th></tr></thead>
				<tbody>
					${paths.map((p) => `<tr><th>${esc(p[0])}</th><td><b>${fmt(p[1])}</b><small>${esc(p[2])}</small></td><td><b>${fmt(p[3])}</b><small>${esc(p[4])}</small></td></tr>`).join('\n\t\t\t\t\t')}
					${pts(1) && pts(3) ? `<tr><th>Points</th><td><b>${pts(1)}</b></td><td><b>${pts(3)}</b></td></tr>` : ''}
				</tbody>
			</table>` : ''}
			${r.foot ? `<p class="foot">${fmt(r.foot)}</p>` : ''}
		</div>`;
}

function tiles(w) {
  const k = players(w), p = programs(w), rd = road(w);
  const s = w.series || {};
  const parts = [];
  if (k) {
    const n = (w.players || []).filter((x) => x.name).length;
    parts.push(`<label class="btn tile o-bk" for="wd-bk"><b>Key Players</b><small>${n} to watch</small></label><label class="btn tile shut c-bk" for="wd-b0"><b>Key Players</b><small>${n} to watch</small></label>`, k);
  }
  const sr = (s.rows || []).filter((r) => r.some(Boolean));
  if (sr.length) {
    parts.push(`<label class="btn tile o-bs" for="wd-bs"><b>Series</b><small>${esc(s.sub || '')}</small></label><label class="btn tile shut c-bs" for="wd-b0"><b>Series</b><small>${esc(s.sub || '')}</small></label>`,
      `<div class="tpanel ps">
			${s.title ? `<h4>${fmt(s.title)}</h4>` : ''}
			<table class="mini"><tbody>${sr.map(([a, b, c]) => `<tr><td${/^\*/.test(a) ? ' class="w"' : ''}>${fmt(String(a).replace(/^\*/, ''))}</td><td>${fmt(b)}</td><td${/^\*/.test(c) ? ' class="w"' : ''}>${fmt(String(c).replace(/^\*/, ''))}</td></tr>`).join('')}</tbody></table>
			${s.foot ? `<p class="foot">${fmt(s.foot)}</p>` : ''}
		</div>`);
  } else parts.push(`<label class="btn tile none" for="wd-bs"><b>Series</b><small>${esc(s.sub || 'First meeting')}</small></label>`);
  if (p) parts.push(`<label class="btn tile o-bp" for="wd-bp"><b>Programs</b><small>${esc((w.programs || {}).sub || 'Head to head')}</small></label><label class="btn tile shut c-bp" for="wd-b0"><b>Programs</b><small>${esc((w.programs || {}).sub || 'Head to head')}</small></label>`, p);
  if (rd) parts.push(`<label class="btn tile o-br" for="wd-br"><b>Road to State</b><small>${esc((w.road || {}).sub || '')}</small></label><label class="btn tile shut c-br" for="wd-b0"><b>Road to State</b><small>${esc((w.road || {}).sub || '')}</small></label>`, rd);
  return `<div class="tiles">
		${parts.join('\n\t\t')}
	</div>`;
}

function notes(w, unconfirmed) {
  const src = (w.sources || []).filter((s) => s[0]);
  const photos = (w.photos || []).filter(Boolean);
  const fav = ([n, d]) => `<span>${d ? `<img alt="" src="https://www.google.com/s2/favicons?domain=${attr(d)}&amp;sz=64">` : ''}${esc(n)}</span>`;
  if (!w.notes && !src.length && !photos.length && !unconfirmed) return '';
  return `<div class="notes">
		${unconfirmed ? `<p class="legend"><span class="unv">Boxed</span> numbers and details aren&#39;t confirmed yet.</p>` : ''}
		${w.notes ? `<p>${fmt(w.notes)}</p>` : ''}
		${src.length || photos.length ? `<details class="src">
			<summary>Sources</summary>
			${src.length ? `<div class="chips2"><b>Reporting</b> ${src.map(fav).join(' ')}</div>` : ''}
			${photos.length ? `<div class="chips2"><b>Photos</b> ${photos.map((p) => `<span>${esc(p)}</span>`).join(' ')}</div>` : ''}
		</details>` : ''}
	</div>`;
}

export function buildPost(w, css) {
  const act = actions(w);
  const body = `
	<div class="kicker">${esc(w.kicker)}</div>
	<div class="headline">${fmt(w.headline)}</div>
	<table class="header-table">
		<colgroup><col style="width: 36%;"><col style="width: 28%;"><col style="width: 36%;"></colgroup>
		<tbody>
			<tr>
				${teamCell(w.L)}
				<td class="mid">
					${w.date ? `<div class="game-date">${fmtDate(w.date)}</div>` : ''}
					${w.time ? `<div class="game-meta">${fmtTime(w.time)}</div>` : ''}
					${w.venue && w.venue.name ? `<div class="game-meta">${esc(w.venue.name)}${w.venue.city ? `<br>${esc(w.venue.city)}, TX` : ''}</div>` : ''}
					${(w.chips || []).some((c) => c.text) ? `<div class="chips">${w.chips.filter((c) => c.text).map((c) => `<span class="chip${c.hot ? ' hot' : ''}">${esc(c.text)}</span>`).join('')}</div>` : ''}
				</td>
				${teamCell(w.R)}
			</tr>
		</tbody>
	</table>
	${act.html}
	${compare(w)}
	${(w.story || []).filter((p) => p.trim()).map((p) => `<p>${fmt(p)}</p>`).join('\n\t')}
	${tiles(w)}`;
  const unconfirmed = hasUnconfirmed(body);
  const inputs = `${act.inputs} <input id="wd-b0" name="wd-b" type="radio"><input id="wd-bk" name="wd-b" type="radio"><input id="wd-bs" name="wd-b" type="radio"><input id="wd-bp" name="wd-b" type="radio"><input id="wd-br" name="wd-b" type="radio">`;
  const html = `<style type="text/css">
/* =========================================================
   WEEK-TO-WEEK: written by the Wolf Den writeup tool
   ========================================================= */
${weekBlock(w)}

${css}

${pollMap(w)}</style>
<div class="wd">
	${inputs}${body}
	${notes(w, unconfirmed)}
</div>`;
  // tidy blank lines left by empty sections
  return { html: html.replace(/\n\s*\n(\s*\n)+/g, '\n\n'), unconfirmed };
}
