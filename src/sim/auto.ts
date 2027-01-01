import { joints, moduleStep, torqueErr } from './cables';
import { electric, usedSides, WIRES } from './electric';
import { cellX, NC, NOTCH, NR, type Game } from './game';
import { armLocal, colAt, rafters, roofOf, toWorld } from './geometry';
import { plannedHooks, STOCK } from './plan';
import { settle } from './yard';
import { planLines, railRange, railsOf, parts, slots, hookSlot, ventSlot } from './slots';
import type { Item, Phase, Slot } from './types';

/** Baut fehlerfrei bis einschließlich der angegebenen Phase. Für den Übungsmodus und die Tests. */
export function autobuild(g: Game, upTo: Phase, release = true, from: Phase = 'geruest'): void {
  const { h, st } = g, was = g.creative, cb = g.onChange;
  g.creative = true; g.onChange = () => {};
  const all = (i: Item, filter: (s: Slot) => boolean = () => true) => {
    for (let guard = 0; guard < 2000; guard++) {
      const s = slots(h, st, i).find((x) => !x.err && filter(x));
      if (!s) return;
      const r = g.place(s);
      if (!r.ok) throw new Error(`${i} ${s.key}: ${r.msg}`);
    }
    throw new Error(`Endlosschleife bei ${i}`);
  };
  const order: Phase[] = ['geruest', 'haken', 'schienen', 'module', 'elektrik', 'abbau'];
  for (const ph of order.slice(order.indexOf(from), order.indexOf(upTo) + 1)) {
    if (ph === 'geruest') {
      all('pad'); all('spindle');
      for (const p of parts(st, 'spindle')) p.adj = p.need;
      all('frame'); all('ledger'); all('diag', (s) => +s.key.split(':')[2] % 5 === 0);
      all('hatch', (s) => s.key.split(':')[2] === '0'); all('deck'); all('post'); all('bolt'); all('guard'); all('toe');
      all('hole'); all('ring'); all('holder'); all('net');
      if (release) for (const s of slots(h, st, 'sign')) { const r = g.release(s.side!, s); if (!r.r.ok) throw new Error(r.r.msg + JSON.stringify(r.issues)); }
    }
    if (ph === 'haken') for (const side of usedSides(h, st)) for (const x of plannedHooks(h, side, st.plan.sides[side]!, true)) setHook(g, side, x.u, x.row);
    if (ph === 'schienen') {
      for (const l of planLines(h, st)) {
        const hx = parts(st, 'hook', l.side).map((k) => k.p[0]);
        for (;;) {
          const rs = railsOf(st, l.id), from = rs.length ? railRange(rs[rs.length - 1])[1] : l.u0;
          if (from >= l.u1 - 0.03) break;
          let len = Math.min(STOCK, l.u1 - from);
          while (from + len < l.u1 - 0.03 && hx.some((x) => Math.abs(x - from - len) < 0.1)) len -= 0.05;
          // Das Reststück muss noch auf einem Haken liegen
          if (from + len < l.u1 - 0.03) while (!hx.some((x) => x > from + len + 0.1 && x < l.u1)) len -= 0.1;
          const s = slots(h, st, 'rail', len).find((x) => x.line === l.id)!;
          const r = g.place(s);
          if (!r.ok) throw new Error(`${s.key}: ${r.msg}`);
        }
        st.lines[l.id] = 0;
      }
      all('joiner'); all('tbolt'); for (const b of parts(st, 'tbolt')) b.nm = 27;
      all('pa');
    }
    if (ph === 'module') {
      for (let guard = 0; ; guard++) {
        const x = moduleStep(h, st); if (!x) break;
        if (guard > 2000) throw new Error(`Modulmontage hängt: ${x.text}`);
        for (const k of x.item === 'module' ? x.keys.slice(0, 1) : x.keys) {
          if (x.item === 'wrench') { const why = torqueErr(st, st.parts[k]); if (why) throw new Error(`${k}: ${why}`); st.parts[k].nm = 13; continue; }
          const r = g.place(slots(h, st, x.item).find((y) => y.key === k)!);
          if (!r.ok) throw new Error(`${k}: ${r.msg}`);
        }
      }
      for (const p of joints(st)) p.bad = false;
    }
    if (ph === 'elektrik') {
      for (const side of usedSides(h, st)) {
        const f = roofOf(h), r = f.rows - 2;
        let c = 1;
        while (st.parts[`module:${side}:x`] || !g.takeTile(side, c, r).ok) c++;
        st.hand = null;
        const v = ventSlot(h, st, { side, u: 0, v: 0, t: 0, p: [0, 0, 0], c, r })!;
        g.place(v);
      }
      all('dc'); all('bracket'); all('inverter');
      usedSides(h, st).forEach((s, i) => { electric.dc(g, `${s}+`, `DC${i + 1}+`); electric.dc(g, `${s}-`, `DC${i + 1}-`); });
      all('label');
      electric.main(g); electric.lock(g); electric.test(g);
      for (const w of WIRES) electric.wire(g, w, w);
      usedSides(h, st).forEach((s) => { for (const m of ['voc', 'isc', 'riso'] as const) electric.measure(g, s, m); });
      electric.pe(g); electric.lock(g); electric.main(g); electric.dcSwitch(g);
    }
    if (ph === 'abbau') for (let guard = 0; guard < 5000 && !st.dismantled; guard++) {
      const p = Object.values(st.parts).reverse().find((x) => ['pad', 'spindle', 'frame', 'post', 'bolt', 'ledger', 'diag', 'deck', 'hatch', 'guard', 'toe', 'ring', 'holder', 'net'].includes(x.item) && !g.dependents(x).length
        && (x.item !== 'holder' || !parts(st, 'post', x.side).length && !parts(st, 'frame', x.side).some((f) => +f.key.split(':')[3] >= +x.key.split(':')[3])));
      if (!p) throw new Error('Abbau hängt');
      g.remove(p);
    }
  }
  st.stats.taken = {}; st.belt = {}; st.flow = {}; st.site = settle(h, st);
  g.creative = was; g.onChange = cb; g.onChange();
}

export function perfectCut(arm: number): string {
  let s = '';
  for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) s += Math.abs(cellX(i) - arm) <= NOTCH + 0.004 ? '1' : '0';
  return s;
}
export function setHook(g: Game, side: 'S' | 'N', u: number, row: number): void {
  const { h, st } = g, c = colAt(h, u), f = roofOf(h);
  const real = rafters(h, side).reduce((a, b) => (Math.abs(b - u) < Math.abs(a - u) ? b : a));
  const t = g.takeTile(side, c, row);
  if (!t.ok) throw new Error(`Pfanne ${side} ${c} ${row}: ${t.msg}`);
  st.hand = null;
  const hs = hookSlot(h, st, { side, u: real, v: (row + 0.5) * f.cl, t: 1, p: toWorld(h, side, real, 0), c, r: row })!;
  const r = g.place(hs);
  if (!r.ok) throw new Error(r.msg);
  const hk = st.parts[hs.key];
  while ((hk.gap0 ?? 5) + 3 * (hk.shims ?? 0) < 4) g.addShim(hs.key, 1);
  for (const i of [0, 3]) { const s = slots(h, st, 'screw').find((x) => x.key === `screw:${side}:${c}:${row}:${i}`)!; g.place(s); st.parts[s.key].tight = 1; }
  st.hand = { cut: perfectCut(armLocal(h, side, real, c)), chalk: null, stress: 0 };
  g.insertTile(side, c, row);
}
