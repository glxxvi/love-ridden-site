// districts.js — grouping helpers shared by the district lookup and team pages.

export const classOrder = ['6A', '5A-1', '5A-2', '4A-1', '4A-2', '3A-1', '3A-2', '2A-1', '2A-2', '1A-1', '1A-2'];
const rank = (c) => { const i = classOrder.indexOf(c); return i < 0 ? 99 : i; };

export const districtUrl = (cl, d) =>
  `/wolf-den/districts/?cl=${encodeURIComponent(cl)}${d ? `&d=${encodeURIComponent(d)}` : ''}`;

// Map<classification, Map<district, school[]>>, classes in UIL order, districts numeric, schools by name.
export function groupDistricts(themes) {
  const g = new Map();
  for (const t of themes) {
    if (!t.classification || !t.district) continue;
    const c = g.get(t.classification) || g.set(t.classification, new Map()).get(t.classification);
    (c.get(t.district) || c.set(t.district, []).get(t.district)).push(t);
  }
  const sorted = new Map([...g.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])));
  for (const [cl, ds] of sorted) {
    for (const list of ds.values()) list.sort((a, b) => a.name.localeCompare(b.name));
    sorted.set(cl, new Map([...ds.entries()].sort((a, b) => (+a[0] || 999) - (+b[0] || 999) || a[0].localeCompare(b[0]))));
  }
  return sorted;
}
