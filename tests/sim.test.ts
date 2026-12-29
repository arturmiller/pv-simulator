import { describe, expect, it } from 'vitest';
import { autobuild, perfectCut } from '../src/sim/auto';
import { electric, measureString, stringVoltage, voltageAt } from '../src/sim/electric';
import { Game, hookGap, newState } from '../src/sim/game';
import { armLocal, fromWorld, rafters, roofOf, toWorld } from '../src/sim/geometry';
import { HOUSES } from '../src/sim/houses';
import { cells, defaultRails, emptyPlan, goodPlan, moduleCount, planErrors, plannedHooks, railFits } from '../src/sim/plan';
import { inspectPv, inspectScaffold, phaseOf, report, tasks } from '../src/sim/rules';
import { hookSlot, parts, pick, scaffoldOf, slots } from '../src/sim/slots';
import { scaffoldFaults } from '../src/sim/scaffold';
import type { ScaffoldPlan, Side, V3 } from '../src/sim/types';

const built = (id: string, ph: Parameters<typeof autobuild>[1]) => { const g = new Game(newState(id, 'uebung')); autobuild(g, ph); return g; };

describe('Geometrie', () => {
  it('rechnet Dach- und Weltkoordinaten verlustfrei um', () => {
    for (const h of HOUSES) for (const s of ['S', 'N'] as const) {
      const w = fromWorld(h, s, toWorld(h, s, 1.2, 2.3, 0.4));
      expect(w.u).toBeCloseTo(1.2); expect(w.v).toBeCloseTo(2.3); expect(w.n).toBeCloseTo(0.4);
    }
  });
  it('trifft die Trauf- und Firsthöhe', () => {
    for (const h of HOUSES) { const f = roofOf(h); expect(toWorld(h, 'S', 0, f.slope)[1]).toBeCloseTo(f.ridgeY); expect(toWorld(h, 'S', 0, f.slope)[2]).toBeCloseTo(0); }
  });
  it('verschiebt nur beim Altbau die Sparren', () => {
    for (const h of HOUSES) { const d = rafters(h, 'S').map((x, i) => Math.abs(x - rafters(h, 'S', false)[i])); expect(Math.max(...d) > 0.02).toBe(h.id === 'altbau'); }
  });
});

describe.each(HOUSES.map((h) => [h.id, h] as const))('Haus %s', (id, h) => {
  it('hat einen gültigen Plan mit genau der Zielleistung', () => {
    const p = goodPlan(h);
    expect(planErrors(h, p)).toEqual([]); expect(moduleCount(p)).toBe(h.target);
  });
  it('lässt sich komplett bauen, abnehmen und abbauen', () => {
    const g = built(id, 'elektrik');
    expect(h.sides.flatMap((s) => inspectScaffold(h, g.st, s))).toEqual([]);
    expect(inspectPv(h, g.st)).toEqual([]);
    expect(g.st.power).toBe(true); expect(phaseOf(h, g.st)).toBe('abbau');
    const g2 = built(id, 'abbau');
    expect(g2.st.dismantled).toBe(true); expect(g2.st.stats.dismantle).toBe(0);
    const r = report(h, g2.st);
    expect(r.issues).toEqual([]); expect(r.total).toBe(100); expect(r.stars).toBe(3);
    expect(phaseOf(h, g2.st)).toBe('abnahme');
  });
  it('zählt jeden Bauabschnitt vollständig', () => {
    const g = built(id, 'elektrik');
    for (const ph of ['geruest', 'haken', 'schienen', 'module', 'elektrik'] as const) for (const t of tasks(h, g.st, ph)) expect([ph, t.label, t.have]).toEqual([ph, t.label, t.need]);
  });
});

describe('Gerüst', () => {
  const h = HOUSES[0];
  it('verlangt Spindeln vor dem Rahmen', () => {
    const g = new Game(newState('garage', 'uebung')); g.creative = true;
    expect(g.place(slots(h, g.st, 'frame')[0]).ok).toBe(false);
  });
  it('gibt ein Gerüst ohne Bolzen oder Anker nicht frei', () => {
    for (const item of ['bolt', 'holder', 'net', 'guard'] as const) {
      const g = built('garage', 'geruest');
      delete g.st.parts[parts(g.st, item)[0].key]; delete g.st.parts['sign:S'];
      expect(g.release('S', slots(h, g.st, 'sign')[0]).r.ok).toBe(false);
    }
  });
  it('bemängelt zu großen Wandabstand und zu tiefen Belag', () => {
    const e = HOUSES[1], g = new Game(newState('efh', 'uebung'));
    g.st.plan.sides.S!.scaffold.gap = 0.4; g.st.plan.sides.S!.scaffold.levels = 1;
    const t = inspectScaffold(e, g.st, 'S').map((i) => i.text).join();
    expect(t).toContain('Abstand zur Wand 40 cm'); expect(t).toContain('unter der Traufe');
  });
  /** Ein Gerüst, an dem jedes geplante Teil sitzt, nur die Freigabe fehlt */
  const standing = (id: string, sc: Partial<ScaffoldPlan>, side: Side = 'S') => {
    const g = new Game(newState(id, 'uebung')); Object.assign(g.st.plan.sides[side]!.scaffold, sc);
    autobuild(g, 'geruest', false); return g;
  };
  const sign = (g: Game, side: Side = 'S') => g.release(side, slots(g.h, g.st, 'sign').find((s) => s.side === side)!);
  const open = (g: Game) => tasks(g.h, g.st, 'geruest').filter((t) => t.have < t.need).map((t) => t.label);
  it('nennt bei zu kurzem Gerüst Seite und fehlende Länge und lässt es ohne Abriss verlängern', () => {
    const g = standing('garage', { bays: 2, bayLen: 3.07, start: -3.07 }), before = Object.keys(g.st.parts).length;
    expect(open(g)).toEqual(['Freigabe']);
    const r = sign(g);
    expect(r.r.ok).toBe(false);
    expect(r.issues.map((i) => i.text)).toEqual(['Das Gerüst ist zu kurz: links fehlen 13 cm bis zum Dachende', 'Das Gerüst ist zu kurz: rechts fehlen 13 cm bis zum Dachende']);
    expect(g.extendScaffold('S').ok).toBe(true);
    // Nur die beiden Stirnseiten (je zwei Holme und ein Bordbrett) kommen weg
    expect(Object.keys(g.st.parts).length).toBe(before - 6);
    expect(g.st.plan.sides.S!.scaffold.lens).toEqual([0.73, 3.07, 3.07, 0.73]);
    for (const [k, p] of Object.entries(g.st.parts)) expect(p.key).toBe(k);
    expect(open(g)).toContain('Vertikalrahmen');
    autobuild(g, 'geruest', false);
    expect(open(g)).toEqual(['Freigabe']); expect(sign(g).r.ok).toBe(true); expect(g.st.released).toBe(true);
    autobuild(g, 'haken', false);
  });
  it('verlängert auch am Hang und auf der Nordseite', () => {
    const a = standing('hang', { bays: 5, bayLen: 2.57, start: -5.1 }), y = parts(a.st, 'deck')[0].p[1];
    expect(a.extendScaffold('S').ok).toBe(true); autobuild(a, 'geruest', false);
    expect(new Set(parts(a.st, 'deck').map((p) => p.p[1].toFixed(4))).size).toBe(2); expect(parts(a.st, 'deck')[0].p[1]).toBe(y);
    expect(open(a)).toEqual(['Freigabe']); expect(sign(a).r.ok).toBe(true);
    const n = standing('altbau', { bays: 5, bayLen: 2.07, start: -5.5 }, 'N');
    expect(scaffoldFaults(n.h, 'N', n.st.plan.sides.N!).map((f) => f.text)).toEqual(['Das Gerüst ist zu kurz: links fehlen 65 cm bis zum Dachende']);
    expect(n.extendScaffold('N').ok).toBe(true); autobuild(n, 'geruest', false);
    expect(sign(n, 'N').r.ok).toBe(true); expect(sign(n).r.ok).toBe(true); expect(n.st.released).toBe(true);
  });
  it('macht das Anbauen rückgängig und baut nichts an, wo nichts fehlt', () => {
    const g = standing('garage', { bays: 2, bayLen: 3.07, start: -3.07 }), s = JSON.stringify([g.st.plan, g.st.parts]);
    g.extendScaffold('S'); g.undo(); expect(JSON.stringify([g.st.plan, g.st.parts])).toBe(s);
    expect(standing('garage', {}).extendScaffold('S').ok).toBe(false);
  });
  it('räumt ein falsch geplantes Gerüst samt Bohrlöchern ab', () => {
    const g = standing('efh', { gap: 0.4 });
    expect(sign(g).r.ok).toBe(false); expect(g.extendScaffold('S').ok).toBe(false);
    expect(g.clearScaffold('S').ok).toBe(true); expect(g.st.parts).toEqual({});
    g.st.plan.sides.S!.scaffold.gap = 0.2; autobuild(g, 'geruest'); expect(g.st.released).toBe(true);
  });
  it('verliert die Freigabe, wenn ein Teil ausgebaut wird', () => {
    const g = built('garage', 'geruest');
    expect(g.remove(parts(g.st, 'net')[0]).ok).toBe(true); expect(g.st.released).toBe(false);
  });
  it('lässt tragende Teile nicht unter Last ausbauen', () => {
    const g = built('garage', 'geruest');
    expect(g.remove(parts(g.st, 'spindle')[0]).ok).toBe(false); expect(g.remove(parts(g.st, 'frame')[0]).ok).toBe(false);
  });
  it('merkt sich einen zu früh gelösten Anker', () => {
    const g = built('garage', 'geruest'); g.remove(parts(g.st, 'holder')[0]);
    expect(g.st.stats.dismantle).toBe(1);
  });
});

describe('Dachhaken', () => {
  const h = HOUSES[0];
  const start = () => {
    const g = built('garage', 'geruest'); g.creative = true;
    const x = plannedHooks(h, 'S', g.st.plan.sides.S!)[2], c = g.colAt(x.u), f = roofOf(h);
    const hit = { side: 'S' as const, u: x.u, v: (x.row + 0.5) * f.cl, t: 1, p: [0, 0, 0] as V3, c, r: x.row };
    return { g, x, c, hit };
  };
  it('setzt einen abgenommenen Haken wieder ein und sagt vorher, was im Weg ist', () => {
    const h = HOUSES[0], g = built('garage', 'haken'), st = g.st, hk = parts(st, 'hook')[5], [, side, c, r] = hk.key.split(':');
    g.creative = false; st.belt = { hook: 1, screw: 4 };
    expect(g.takeTile(side as Side, +c, +r).ok).toBe(true);
    for (const s of parts(st, 'screw').filter((x) => x.key.startsWith(`screw:${hk.key.slice(5)}:`))) expect(g.remove(s).ok).toBe(true);
    expect(g.remove(hk).ok).toBe(true);
    const slot = hookSlot(h, st, { side: side as Side, u: hk.p[0] + 0.03, v: 0, t: 1, p: hk.p, c: +c, r: +r })!;
    // Vorschau und Klick müssen dasselbe sagen
    st.belt.hook = 0; expect(g.blocker(slot)).toContain('nichts mehr dabei'); expect(g.place(slot).msg).toBe(g.blocker(slot)); st.belt.hook = 1;
    // Die Pfanne in der Hand stört nicht, sie landet beim Setzen neben der Stelle
    expect(g.blocker(slot)).toBeUndefined(); expect(g.place(slot).ok).toBe(true); expect(st.parts[hk.key].p).toEqual(hk.p);
    expect(st.hand).toBeNull(); expect(st.laid).toHaveLength(1); expect(st.laid[0].side).toBe(side);
    g.pickLaid(st.laid[0].id); expect(g.insertTile(side as Side, +c, +r).msg).toBe('Die Pfanne liegt flach.');
  });
  it('legt eine Pfanne nie auf die offene Stelle', () => {
    const { g, c, x } = start(), f = roofOf(g.h), u = -f.half + (c + 0.5) * f.cw, v = (x.row + 0.5) * f.cl;
    g.takeTile('S', c, x.row); g.layTile([0, 0, 0], 'S', u, v);
    const a = g.st.laid[0];
    expect(Math.abs(a.u - u) >= 0.31 || Math.abs(a.v - v) >= 0.38).toBe(true); expect(Math.hypot(a.u - u, a.v - v)).toBeLessThan(0.8);
    // Auch nicht auf eine schon abgelegte Pfanne
    g.st.hand = { cut: '', chalk: null, stress: 0 }; g.layTile([0, 0, 0], 'S', a.u, a.v);
    const b = g.st.laid[1];
    expect(Math.abs(a.u - b.u) >= 0.31 || Math.abs(a.v - b.v) >= 0.41).toBe(true);
  });
  it('behält das Material am Gürtel, wenn man ein weiteres schweres Teil ausbaut', () => {
    const g = built('garage', 'schienen'); g.creative = false; g.st.belt = { rail: 4 };
    const l = g.st.parts[parts(g.st, 'rail').slice(-1)[0].key].line!, last = parts(g.st, 'rail').filter((p) => p.line === l).slice(-1)[0];
    for (let i = 0; i < 40 && g.st.parts[last.key]; i++) { const d = g.dependents(last).filter((p) => !g.dependents(p).length)[0]; g.remove(d ?? last); }
    expect(g.st.parts[last.key]).toBeUndefined(); expect(g.st.belt.rail).toBe(4);
  });
  it('braucht eine offene Stelle und legt die Pfanne aus der Hand daneben', () => {
    const { g, hit, c, x } = start();
    expect(hookSlot(h, g.st, hit)!.err).toBeTruthy();
    g.takeTile('S', c, x.row);
    expect(g.place(hookSlot(h, g.st, hit)!).ok).toBe(true);
    const l = g.st.laid[0], f = roofOf(h), u = -f.half + (c + 0.5) * f.cw, v = (x.row + 0.5) * f.cl;
    expect(Math.abs(l.u - u) >= 0.31 || Math.abs(l.v - v) >= 0.38).toBe(true);
  });
  it('hebt eine nicht geflexte Pfanne an und legt eine geflexte flach', () => {
    const { g, hit, c, x } = start();
    g.takeTile('S', c, x.row); g.layTile([0, 0, 0], 'S', 0, 0); g.place(hookSlot(h, g.st, hit)!);
    g.pickLaid(g.st.laid[0].id); g.insertTile('S', c, x.row);
    expect(inspectPv(h, g.st).some((i) => i.text.includes('angehoben'))).toBe(true);
    g.takeTile('S', c, x.row);
    g.st.hand!.cut = perfectCut(armLocal(h, 'S', x.u, c)); g.insertTile('S', c, x.row);
    expect(inspectPv(h, g.st).some((i) => i.text.includes('angehoben'))).toBe(false);
  });
  it('erkennt Schrauben neben dem Sparren', () => {
    const { g, hit, c, x } = start();
    g.takeTile('S', c, x.row); g.st.hand = null;
    const off = hookSlot(h, g.st, { ...hit, u: hit.u + (g.colAt(hit.u + 0.07) === c ? 0.07 : -0.07) })!;
    g.place(off);
    for (const i of [0, 3]) { const s = slots(h, g.st, 'screw').find((y) => y.h === i)!; g.place(s); g.drive(g.st.parts[s.key], 2); }
    expect(inspectPv(h, g.st).some((i) => i.text.includes('Sparren'))).toBe(true);
  });
  it('nimmt Ablegen und Setzen mit einem Schritt zurück', () => {
    const { g, c, x, hit } = start(); g.takeTile('S', c, x.row); g.creative = false; g.st.belt = { hook: 1 };
    expect(g.place(hookSlot(h, g.st, hit)!).ok).toBe(true); g.undo();
    expect(g.st.hand).not.toBeNull(); expect(g.st.laid).toEqual([]); expect(parts(g.st, 'hook')).toEqual([]); expect(g.st.belt.hook).toBe(1);
  });
  it('rechnet die Plättchen in die Bügelhöhe ein', () => {
    expect(hookGap({ gap0: -1, shims: 2 } as never)).toBe(5);
  });
});

describe('Bauplan', () => {
  it('lehnt den leeren Plan wegen fehlender Leistung ab', () => { expect(planErrors(HOUSES[0], emptyPlan(HOUSES[0])).length).toBeGreaterThan(0); });
  it('legt Schienen in den Klemmbereich', () => {
    for (const h of HOUSES) for (let v0 = 0.2; v0 < 1; v0 += 0.05) { const sp = { ...emptyPlan(h).sides.S!, v0, rows: 2, rails: defaultRails(h, 2, v0) }; for (let i = 0; i < 4; i++) expect(railFits(h, sp, i, sp.rails[i])).toBe(true); }
  });
  it('plant keinen Haken dort, wo am Kamin die Pfanne fehlt', () => {
    const h = HOUSES[1], g = new Game(newState('efh', 'frei'));
    Object.assign(g.st.plan.sides.S!, { rows: 1, cols: 2, u0: -1.154, v0: 0.95, rails: defaultRails(h, 1, 0.95) }); g.st.plan.sides.S!.scaffold = goodPlan(h).sides.S!.scaffold; g.st.plan.done = true;
    expect(planErrors(h, g.st.plan, true)).toEqual([]);
    autobuild(g, 'haken');
    for (const t of tasks(h, g.st, 'haken')) expect([t.label, t.have]).toEqual([t.label, t.need]);
  });
  it('erkennt Module auf der Gaube', () => {
    const h = HOUSES[2], p = goodPlan(h); p.sides.S!.off = [];
    expect(planErrors(h, p).join()).toContain('Gaube'); expect(cells(p.sides.S!).length).toBeGreaterThan(h.target);
  });
});

describe('Elektrik', () => {
  it('straft Arbeiten unter Spannung', () => {
    const g = built('garage', 'module'); g.creative = true;
    g.place(slots(g.h, g.st, 'bracket')[0]); g.place(slots(g.h, g.st, 'inverter')[0]);
    expect(electric.wire(g, 'L1', 'L1').ok).toBe(false); expect(g.st.stats.shocks).toBe(1);
  });
  it('macht eine lose Steckverbindung messbar und behebbar', () => {
    const g = built('garage', 'elektrik'), p = g.st.parts['plug:S:3']; p.bad = true;
    expect(stringVoltage(g.st, 'S')).toBe(0); expect(voltageAt(g.st, 'S', 2)).toBeGreaterThan(100); expect(voltageAt(g.st, 'S', 3)).toBe(0);
    g.creative = true; g.remove(p); g.place(slots(g.h, g.st, 'plug')[0]);
    expect(measureString(g.h, g.st, 'S', 'voc').good).toBe(true);
  });
  it('baut ab dem zweiten Haus einen Fehler ab Werk ein, der nach neuem Stecken weg ist', () => {
    const g = built('efh', 'schienen'); g.creative = true;
    for (;;) { const s = slots(g.h, g.st, 'module').find((x) => !x.err); if (!s) break; g.place(s); }
    for (;;) { const s = slots(g.h, g.st, 'plug')[0]; if (!s) break; g.place(s); }
    const bad = parts(g.st, 'plug').filter((p) => p.bad); expect(bad.length).toBe(1);
    g.remove(bad[0]); g.place(slots(g.h, g.st, 'plug')[0]); expect(parts(g.st, 'plug').some((p) => p.bad)).toBe(false);
  });
  it('meldet Verpolung', () => {
    const g = built('garage', 'elektrik'); electric.dcSwitch(g);
    electric.dc(g, 'S+', 'DC1-'); electric.dc(g, 'S-', 'DC1+');
    expect(measureString(g.h, g.st, 'S', 'voc').value.startsWith('-')).toBe(true); expect(electric.dcSwitch(g).ok).toBe(false);
  });
});

describe('Spielstand', () => {
  it('nimmt den letzten Schritt zurück und übersteht Speichern', () => {
    const g = new Game(newState('garage', 'uebung')); g.take('pad'); const n = g.count('pad');
    g.place(slots(g.h, g.st, 'pad')[0]); expect(g.count('pad')).toBe(n - 1);
    g.undo(); expect(g.count('pad')).toBe(n); expect(parts(g.st, 'pad').length).toBe(0);
    const f = built('altbau', 'elektrik'), copy = new Game(JSON.parse(JSON.stringify(f.st)));
    expect(report(copy.h, copy.st).issues.length).toBe(report(f.h, f.st).issues.length);
  });
  it('trägt nicht mehr als die Traglast', () => {
    const g = new Game(newState('garage')); for (let i = 0; i < 9; i++) g.take('frame'); expect(g.load()).toBeLessThanOrEqual(8); expect(g.take('module').ok).toBe(false);
  });
  it('wählt den Einrastpunkt unter dem Fadenkreuz', () => {
    const g = new Game(newState('garage', 'uebung')), h = g.h, sc = scaffoldOf(h, 'S', g.st.plan.sides.S!);
    const eye: V3 = [sc.x[1], 1.65, sc.outer + 1.5], t: V3 = [sc.x[1], 0, sc.outer], d = [t[0] - eye[0], t[1] - eye[1], t[2] - eye[2]], n = Math.hypot(...d);
    expect(pick(slots(h, g.st, 'pad'), eye, [d[0] / n, d[1] / n, d[2] / n])!.key).toBe('pad:S:1:1');
  });
});
