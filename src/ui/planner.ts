import { ITEMS } from '../sim/catalog';
import { rafters, roofOf } from '../sim/geometry';
import { fmtKwp } from '../sim/houses';
import { billOfMaterials, cellOf, cells, defaultRails, emptySide, hookFits, lines, moduleCount, planErrors, plannedHooks, railFits } from '../sim/plan';
import { endName, plainScaffold, planFaults, scaffoldFaults, type Fault } from '../sim/scaffold';
import { parts, scaffoldOf } from '../sim/slots';
import type { House, Plan, Side, SidePlan, State } from '../sim/types';
import { btn, de, el } from './dom';
import { mode } from './mode';

const NS = 'http://www.w3.org/2000/svg';
type A = Record<string, string | number>;
const sv = (t: string, a: A, text?: string): SVGElement => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, String(a[k])); if (text) e.textContent = text; return e; };

export const extendLabel = (side: Side, f: Fault[]): string => `Feld anbauen: ${f.filter((q) => q.add).map((q) => `${endName(side, q.end!)} ${de(q.add!)} m`).join(', ')}`;
/** Eingriffe am schon stehenden Gerüst. Sie wirken sofort, nicht erst beim Übernehmen. */
export interface ScaffoldWork { extend(side: Side): void; clear(side: Side): void }

/** Bauplan: Module, Schienen, Haken und Gerüst einer Dachseite */
export function openPlanner(h: House, live: () => State, work: ScaffoldWork, done: (p: Plan) => void, cancel: () => void): HTMLElement {
  let st = live();
  const plan: Plan = JSON.parse(JSON.stringify(st.plan)), f = roofOf(h);
  let side: Side = h.sides[0], selRail = 0;
  // Von vorn gesehen liegt auf der Nordseite die positive Richtung links
  const dir = (): number => (side === 'S' ? 1 : -1);
  const root = el('div', 'sheet'), body = el('div');
  root.append(body);
  const lockedPv = (s: Side) => parts(st, 'rail', s).length > 0 || parts(st, 'module', s).length > 0;
  const lockedSc = (s: Side) => ['pad', 'spindle', 'frame', 'deck', 'guard'].some((i) => parts(st, i as 'pad', s).length > 0);

  // Jede Änderung zeichnet alles neu. Ohne das Merken der Stelle spränge die Ansicht dabei nach oben.
  const draw = () => {
    const y = root.scrollTop, x = body.querySelector('.scroll')?.scrollLeft; paint();
    root.scrollTop = y; const w = body.querySelector('.scroll'); if (w && x !== undefined) w.scrollLeft = x;
  };
  const paint = () => {
    body.innerHTML = '';
    const sp = plan.sides[side], n = moduleCount(plan);
    const top = el('div', 'bar-top');
    top.append(el('div', '', `<h2>Bauplan ${h.name}</h2><p class="mute">Geplant: <b style="color:var(--text)">${n} Module, ${fmtKwp(n)}</b>${st.mode === 'frei' ? '' : `. Ziel: ${h.target} Module, ${fmtKwp(h.target)}`}. Klick auf ein Modul oder einen Haken schaltet ihn ab oder an.</p>`));
    const act = el('div', 'tabs'); act.append(btn('Zurück', cancel));
    const errs = planErrors(h, plan, st.mode === 'frei');
    act.append(btn('Plan übernehmen', () => { plan.done = true; done(plan); }, 'main', errs.length > 0)); top.append(act); body.append(top);
    if (h.sides.length > 1) {
      const t = el('div', 'tabs');
      for (const s of h.sides) t.append(btn(`${h.sideNames[s]}${plan.sides[s] ? `: ${cells(plan.sides[s]!).length} Module` : ''}`, () => { side = s; selRail = 0; draw(); }, s === side ? 'on' : ''));
      if (sp && !lockedPv(side) && !lockedSc(side)) t.append(btn('Diese Seite nicht belegen', () => { delete plan.sides[side]; draw(); }));
      body.append(t);
    }
    if (!sp) { body.append(btn(`${h.sideNames[side]} belegen`, () => { plan.sides[side] = emptySide(h); draw(); }, 'main')); return; }
    const grid = el('div', 'plan'), left = el('div'), right = el('div');
    const wide = el('div', 'scroll'); wide.append(roofSvg(sp)); left.append(wide, sideSvg(sp)); grid.append(left, right); body.append(grid);
    controls(right, sp);
    const ul = el('ul', 'errs'); for (const e of errs) { const li = el('li'); li.textContent = e; ul.append(li); }
    const faults = planFaults(h, plan);
    for (const q of faults) { const li = el('li'); li.textContent = `${h.sides.length > 1 ? `${h.sideNames[q.side]}: ` : ''}${q.text}. So bekommt das Gerüst keine Freigabe.`; ul.append(li); }
    if (!errs.length && !faults.length) ul.append(el('li', 'ok', 'Der Plan ist baubar.'));
    right.append(ul);
    const bom = el('div', '', '<h3>Materialliste</h3>'), l = el('ul', 'bom');
    for (const [i, c] of billOfMaterials(h, plan)) l.append(el('li', '', `<span>${ITEMS[i].name}</span><b>${c}</b>`));
    bom.append(l); left.append(bom);
  };

  const roofSvg = (sp: SidePlan): SVGElement => {
    const W = 2 * f.half, H = f.slope, m = 0.45, X = (u: number) => dir() * u + f.half, XL = (a: number, b: number) => Math.min(X(a), X(b)), Y = (v: number) => H - v;
    const sc = scaffoldOf(h, side, sp), s0 = sc.x[0], s1 = sc.x[sc.bays], g0 = Math.min(0, XL(s0, s1)) - m, g1 = Math.max(W, XL(s0, s1) + s1 - s0) + m;
    const s = sv('svg', { viewBox: `${g0} ${-m} ${g1 - g0} ${H + m * 2 + 0.55}`, role: 'img', 'aria-label': 'Dachfläche von oben' });
    s.append(sv('rect', { x: 0, y: 0, width: W, height: H, fill: '#164a72', stroke: '#dcecf8', 'stroke-width': 0.03 }));
    for (let r = 1; r < f.rows; r++) s.append(sv('line', { x1: 0, x2: W, y1: Y(r * f.cl), y2: Y(r * f.cl), stroke: '#3c7199', 'stroke-width': 0.008 }));
    rafters(h, side, false).forEach((u) => s.append(sv('rect', { x: X(u) - 0.06, y: 0, width: 0.12, height: H, fill: '#e0b070', opacity: 0.28 })));
    h.obstacles.filter((o) => o.side === side).forEach((o) => { s.append(sv('rect', { x: XL(o.u0, o.u1), y: Y(o.v1), width: o.u1 - o.u0, height: o.v1 - o.v0, fill: '#7b2f25', stroke: '#ffb3a6', 'stroke-width': 0.03 }), sv('text', { x: X((o.u0 + o.u1) / 2), y: Y((o.v0 + o.v1) / 2) + 0.07, 'text-anchor': 'middle' }, o.kind === 'chimney' ? 'Kamin' : 'Gaube')); });
    for (let r = 0; r < sp.rows; r++) for (let c = 0; c < sp.cols; c++) {
      const q = cellOf(sp, r, c), k = `${r}.${c}`, off = sp.off.includes(k);
      const e = sv('rect', { x: XL(q.u0, q.u1), y: Y(q.v1), width: q.u1 - q.u0, height: q.v1 - q.v0, fill: off ? 'transparent' : '#0a1626', 'fill-opacity': off ? 1 : 0.78, stroke: off ? '#7fa3bf' : '#ffb81c', 'stroke-width': 0.03, ...(off ? { 'stroke-dasharray': '0.1 0.08' } : {}), style: 'cursor:pointer', 'pointer-events': 'all' });
      e.addEventListener('click', () => { if (lockedPv(side)) return; if (off) sp.off = sp.off.filter((x) => x !== k); else sp.off.push(k); draw(); });
      s.append(e);
    }
    for (const l of lines(h, side, sp)) {
      const i = l.r * 2 + l.k, e = sv('line', { x1: X(l.u0), x2: X(l.u1), y1: Y(l.v), y2: Y(l.v), stroke: i === selRail ? '#ffffff' : railFits(h, sp, i, l.row) ? '#b9c6cf' : '#ff7a66', 'stroke-width': i === selRail ? 0.075 : 0.055, style: 'cursor:pointer' });
      const sel = () => { selRail = i; draw(); }; e.addEventListener('click', sel); s.append(e);
      // Unsichtbare größere Trefferflächen für Finger
      if (mode.touch) { const w = sv('line', { x1: X(l.u0), x2: X(l.u1), y1: Y(l.v), y2: Y(l.v), stroke: 'transparent', 'stroke-width': 0.3, 'pointer-events': 'stroke' }); w.addEventListener('click', sel); s.append(w); }
      rafters(h, side, false).forEach((u, ri) => {
        if (!hookFits(h, l, u)) return;
        const k = `${i}:${ri}`, no = sp.noHook.includes(k), c = sv('circle', { cx: X(u), cy: Y(l.v), r: 0.085, fill: no ? '#164a72' : '#5fd38d', stroke: no ? '#7fa3bf' : '#0d2b1a', 'stroke-width': 0.02, style: 'cursor:pointer' });
        const flip = () => { if (no) sp.noHook = sp.noHook.filter((x) => x !== k); else sp.noHook.push(k); draw(); };
        c.addEventListener('click', flip); s.append(c);
        if (mode.touch) { const w = sv('circle', { cx: X(u), cy: Y(l.v), r: 0.26, fill: 'transparent', 'pointer-events': 'fill' }); w.addEventListener('click', flip); s.append(w); }
      });
    }
    // Gerüst in der Draufsicht unter der Traufe
    const y0 = H + 0.2, short = scaffoldFaults(h, side, sp).filter((q) => q.end !== undefined);
    for (const q of short) { const [a, b] = q.end ? [Math.max(s1, -f.half), f.half] : [-f.half, Math.min(s0, f.half)]; s.append(sv('rect', { x: XL(a, b), y: y0, width: b - a, height: 0.45, fill: '#ff7a66' })); }
    for (let b = 0; b < sc.bays; b++) s.append(sv('rect', { x: XL(sc.x[b], sc.x[b + 1]), y: y0, width: sc.lens[b], height: 0.45, fill: 'none', stroke: '#ffb81c', 'stroke-width': 0.03 }));
    s.append(sv('text', { x: X(0), y: y0 + 0.68, 'text-anchor': 'middle', ...(short.length ? { style: 'fill:#ff9d8c' } : {}) }, `Gerüst ${de(s1 - s0)} m, Traufe ${de(W)} m${short.length ? `, ${short.map((q) => endName(side, q.end!)).join(' und ')} zu kurz` : ''}`));
    s.append(sv('text', { x: X(0), y: -0.14, 'text-anchor': 'middle' }, 'First'));
    return s;
  };

  const sideSvg = (sp: SidePlan): SVGElement => {
    const sc = scaffoldOf(h, side, sp), t = sc.base + sc.levels * 2, top = Math.max(f.eaveY + 1.6, t + 2.1), W = h.D / 2 + 2.6, s = sv('svg', { viewBox: `-0.3 -0.2 ${W * 1.9} ${top + 0.7}`, style: 'margin-top:8px;max-height:250px', role: 'img', 'aria-label': 'Schnitt durch Haus und Gerüst' });
    const Y = (y: number) => top - y, X = (z: number) => z;
    s.append(sv('rect', { x: X(h.D / 2 - 1.6), y: Y(h.wallH), width: 1.6, height: h.wallH, fill: '#2d6a94' }));
    const vv = Math.min(2.4, f.slope); s.append(sv('line', { x1: X(f.eaveZ), y1: Y(f.eaveY), x2: X(f.eaveZ - vv * f.cos), y2: Y(f.eaveY + vv * f.sin), stroke: '#ff9d7a', 'stroke-width': 0.13 }));
    s.append(sv('line', { x1: -0.3, x2: W * 1.9, y1: Y(0), y2: Y(0), stroke: '#dcecf8', 'stroke-width': 0.03 }));
    for (const z of [sc.inner, sc.outer]) s.append(sv('line', { x1: X(z), x2: X(z), y1: Y(0), y2: Y(z === sc.outer ? t + 2 : t), stroke: '#ffb81c', 'stroke-width': 0.05 }));
    for (let l = 1; l <= sc.levels; l++) s.append(sv('line', { x1: X(sc.inner), x2: X(sc.outer), y1: Y(sc.base + l * 2), y2: Y(sc.base + l * 2), stroke: '#e0b070', 'stroke-width': 0.08 }));
    s.append(sv('line', { x1: X(sc.outer), x2: X(sc.outer), y1: Y(t), y2: Y(t + 2), stroke: '#e8762c', 'stroke-width': 0.09, 'stroke-dasharray': '0.08 0.05' }));
    const d = f.eaveY - t, big = 'font-size:.3px';
    s.append(sv('text', { x: X(sc.outer) + 0.5, y: Y(t + 1.2), style: big }, 'Schutznetz'), sv('text', { x: X(sc.outer) + 0.5, y: Y(t) + 0.1, style: big }, `Belag ${de(Math.abs(d))} m ${d >= 0 ? 'unter' : 'über'} der Traufe`), sv('text', { x: X(sc.outer) + 0.5, y: Y(0.5), style: big }, `Wandabstand ${Math.round(sp.scaffold.gap * 100)} cm`));
    return s;
  };

  const controls = (r: HTMLElement, sp: SidePlan) => {
    const block = (title: string, note?: string) => { const c = el('div', 'ctl'); r.append(el('h3', '', title)); if (note) r.append(el('p', 'mute', note)); r.append(c); return c; };
    const step = (c: HTMLElement, label: string, val: string, dn: () => void, up: () => void, dis = false) => { const s = el('span', 'step'); s.append(btn('−', () => { dn(); draw(); }, '', dis), el('span', '', val), btn('+', () => { up(); draw(); }, '', dis)); c.append(el('span', '', label), s); };
    const lp = lockedPv(side), ls = lockedSc(side);
    const re = () => { sp.rails = defaultRails(h, sp.rows, sp.v0); sp.off = sp.off.filter((k) => { const [a, b] = k.split('.').map(Number); return a < sp.rows && b < sp.cols; }); sp.noHook = sp.noHook.filter((k) => +k.split(':')[0] < sp.rows * 2); selRail = Math.min(selRail, sp.rows * 2 - 1); };
    const m = block('Modulfeld', lp ? 'Gesperrt, solange Schienen oder Module montiert sind.' : undefined);
    step(m, 'Reihen', String(sp.rows), () => { sp.rows = Math.max(1, sp.rows - 1); re(); }, () => { sp.rows = Math.min(4, sp.rows + 1); re(); }, lp);
    step(m, 'Module je Reihe', String(sp.cols), () => { if (sp.cols > 1) { sp.cols--; sp.u0 += 0.577; re(); } }, () => { if (sp.cols < 14) { sp.cols++; sp.u0 -= 0.577; re(); } }, lp);
    step(m, 'Quer verschieben', `${de(dir() > 0 ? sp.u0 + f.half : f.half - cellOf(sp, 0, sp.cols - 1).u1)} m`, () => { sp.u0 -= 0.05 * dir(); }, () => { sp.u0 += 0.05 * dir(); }, lp);
    step(m, 'Abstand Traufe', `${de(sp.v0)} m`, () => { sp.v0 = Math.max(0.05, sp.v0 - 0.05); re(); }, () => { sp.v0 += 0.05; re(); }, lp);
    const s = block('Unterkonstruktion');
    step(s, `Schiene ${selRail + 1} von unten`, `Reihe ${sp.rails[selRail] + 1}`, () => { sp.rails[selRail] = Math.max(1, sp.rails[selRail] - 1); }, () => { sp.rails[selRail] = Math.min(f.rows - 1, sp.rails[selRail] + 1); }, lp);
    const hk = el('span', 'step'); hk.append(btn('jeder', () => { sp.noHook = []; draw(); }), btn('jeder 2.', () => { sp.noHook = []; for (let i = 0; i < sp.rows * 2; i++) for (let k = i % 2; k < rafters(h, side).length; k += 2) sp.noHook.push(`${i}:${k}`); draw(); }));
    s.append(el('span', '', `Sparren mit Haken: ${plannedHooks(h, side, sp).length}`), hk);
    if (ls) { standing(r, sp); return; }
    if (sp.scaffold.lens) plainScaffold(sp.scaffold);
    const g = block('Gerüst'), sc = sp.scaffold, mid = () => sc.start + (sc.bays * sc.bayLen) / 2;
    const sel = el('select'); for (const v of [2.07, 2.57, 3.07]) { const o = el('option'); o.value = String(v); o.textContent = `${de(v)} m`; o.selected = v === sc.bayLen; sel.append(o); }
    sel.onchange = () => { const c = mid(); sc.bayLen = +sel.value; sc.start = c - (sc.bays * sc.bayLen) / 2; draw(); };
    step(g, 'Felder', String(sc.bays), () => { if (sc.bays > 1) { const c = mid(); sc.bays--; sc.start = c - (sc.bays * sc.bayLen) / 2; } }, () => { if (sc.bays < 9) { const c = mid(); sc.bays++; sc.start = c - (sc.bays * sc.bayLen) / 2; } });
    g.append(el('span', '', 'Feldlänge'), sel);
    step(g, 'Verschieben', `${de(mid() * dir())} m`, () => { sc.start -= 0.1 * dir(); }, () => { sc.start += 0.1 * dir(); });
    step(g, 'Lagen à 2,00 m', String(sc.levels), () => { sc.levels = Math.max(1, sc.levels - 1); }, () => { sc.levels = Math.min(3, sc.levels + 1); });
    step(g, 'Wandabstand', `${Math.round(sc.gap * 100)} cm`, () => { sc.gap = Math.max(0.1, Math.round((sc.gap - 0.05) * 100) / 100); }, () => { sc.gap = Math.min(0.6, Math.round((sc.gap + 0.05) * 100) / 100); });
  };
  /** Das Gerüst steht schon: anbauen oder abräumen statt umplanen */
  const standing = (r: HTMLElement, sp: SidePlan) => {
    const sc = scaffoldOf(h, side, sp), short = scaffoldFaults(h, side, sp).filter((q) => q.add), t = el('div', 'tabs');
    r.append(el('h3', '', 'Gerüst'), el('p', 'mute', `Steht schon: ${sc.bays} Felder, zusammen ${de(sc.x[sc.bays] - sc.x[0])} m. Umplanen geht erst, wenn es abgeräumt ist.`), t);
    const go = (f: (s: Side) => void) => () => { f(side); st = live(); sp.scaffold = JSON.parse(JSON.stringify(st.plan.sides[side]!.scaffold)); draw(); };
    if (short.length) t.append(btn(extendLabel(side, short), go(work.extend), 'main'));
    if (!st.wasReleased) t.append(btn('Gerüst abräumen und neu planen', go(work.clear)));
  };
  draw();
  return root;
}
