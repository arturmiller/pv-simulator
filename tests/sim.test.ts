import { describe, expect, it } from 'vitest';
import { autobuild, perfectCut } from '../src/sim/auto';
import { ITEMS } from '../src/sim/catalog';
import { join, joints, leadErr, moduleStep, openLeads, route, torqueErr, type Step } from '../src/sim/cables';
import { Player } from '../src/player';
import { atBoard, boardHit, boardPos } from '../src/sim/board';
import { cabinetStep } from '../src/sim/guide';
import { electric, measureString, stringVoltage, voltageAt } from '../src/sim/electric';
import { Game, hookGap, newState } from '../src/sim/game';
import { armLocal, fromWorld, rafters, roofOf, toWorld } from '../src/sim/geometry';
import { HOUSES } from '../src/sim/houses';
import { cells, defaultRails, emptyPlan, goodPlan, moduleCount, planErrors, plannedHooks, railFits } from '../src/sim/plan';
import { inspectPv, inspectScaffold, phaseOf, report, tasks } from '../src/sim/rules';
import { hookSlot, parts, pick, scaffoldOf, slots } from '../src/sim/slots';
import { scaffoldFaults } from '../src/sim/scaffold';
import { CRATED, delivered, inStock, LIFT_READY, liftGeo, liftParts, loadOf, pickSpot, pile, spots, STOCKED, type Spot } from '../src/sim/yard';
import type { Item, ScaffoldPlan, Side, V3, Wire } from '../src/sim/types';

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

describe('Bautafel', () => {
  it('steht frei und ist vom Boden aus erreichbar', () => {
    for (const h of HOUSES) {
      const g = new Game(newState(h.id, 'uebung')), b = boardPos(h), p = new Player(h, [b[0] - 1.2, b[1], b[2] + 1.2]), eye = p.eye(), d: V3 = [b[0] - eye[0], b[1] + 1.5 - eye[1], b[2] - eye[2]], n = Math.hypot(...d);
      const look = d.map((x) => x / n) as V3;
      expect(atBoard(h, p.pos)).toBe(true); expect(boardHit(h, eye, look, 3.3)).toBeCloseTo(n, 1); expect(boardHit(h, eye, [-look[0], look[1], -look[2]], 3.3)).toBe(null);
      p.refresh(g.st); p.yaw = -Math.PI / 4; for (let i = 0; i < 60; i++) p.move(g.st, 0, -1, 0.05, 1);
      // Die Tafel hält auf, man läuft nicht hindurch
      expect(p.pos[0] - b[0] - (p.pos[2] - b[2])).toBeLessThan(0);
    }
  });
  it('ist vom Startplatz, vom Zählerschrank und vom Dach aus nicht zu bedienen', () => {
    for (const h of HOUSES) for (const p of [[-0.6, 0, h.D / 2 + 3.4], [h.L / 2 + 2.1, 0, 0], [boardPos(h)[0], 4, boardPos(h)[2]]] as V3[]) expect(atBoard(h, p)).toBe(false);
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

/** Montiert die Module Schritt für Schritt wie im Spiel, mit denselben Sperren */
const mount = (g: Game, until: (s: Step) => boolean = () => false): Step[] => {
  const log: Step[] = [];
  for (let n = 0; n < 1000; n++) {
    const s = moduleStep(g.h, g.st); if (!s || until(s)) return log; log.push(s); const k = s.keys[0];
    if (s.item === 'wrench') { expect(torqueErr(g.st, g.st.parts[k])).toBeUndefined(); g.st.parts[k].nm = 13; continue; }
    const r = g.place(slots(g.h, g.st, s.item).find((x) => x.key === k)!); expect([k, r.msg, r.ok]).toEqual([k, r.msg, true]);
  }
  throw new Error('hängt');
};
describe('Modulmontage', () => {
  const ready = (id: string) => { const g = built(id, 'schienen'); g.creative = true; return g; };
  const seq = (l: Step[]) => l.map((s) => s.item).filter((x, i, a) => x !== a[i - 1]);
  it('führt Modul für Modul durch die Reihe', () => {
    const g = ready('garage'), l = mount(g);
    expect(seq(l).slice(0, 10)).toEqual(['module', 'endc', 'wrench', 'midc', 'module', 'plug', 'wrench', 'midc', 'module', 'plug']);
    expect(l.slice(-4).map((s) => s.item)).toEqual(['endc', 'endc', 'wrench', 'wrench']);
    for (const t of tasks(g.h, g.st, 'module')) expect([t.label, t.have]).toEqual([t.label, t.need]);
  });
  it('sperrt das nächste Modul, bis Klemmen und Kabel des letzten fertig sind', () => {
    const g = ready('garage'), err = (k: string) => slots(g.h, g.st, 'module').find((s) => s.key === k)!.err, put = (i: Item, k: string) => g.place(slots(g.h, g.st, i).find((s) => s.key === k)!);
    expect(err('module:S:0.1')).toContain('Rand'); expect(put('module', 'module:S:0.0').ok).toBe(true);
    expect(err('module:S:0.2')).toContain('Reihe nach'); expect(err('module:S:0.1')).toContain('Endklemmen');
    mount(g, (s) => s.item === 'midc'); expect(err('module:S:0.1')).toContain('Mittelklemmen');
    mount(g, (s) => s.item === 'module'); const c = g.st.parts['midc:S:0.0.0:0'];
    expect(torqueErr(g.st, c)).toContain('nächste Modul'); expect(put('module', 'module:S:0.1').ok).toBe(true);
    // Festziehen und Anstecken gehen in beliebiger Reihenfolge, vor dem nächsten Modul muss beides fertig sein
    expect(err('module:S:0.2')).toContain('Kabel');
    for (const k of ['midc:S:0.0.0:0', 'midc:S:0.1.0:0']) { expect(torqueErr(g.st, g.st.parts[k])).toBeUndefined(); g.st.parts[k].nm = 13; }
    expect(moduleStep(g.h, g.st)!.item).toBe('plug'); expect(put('plug', 'plug:S:0').ok).toBe(true);
    expect(moduleStep(g.h, g.st)!.item).toBe('midc'); mount(g, (s) => s.item === 'module'); expect(err('module:S:0.2')).toBeUndefined();
  });
  it('lässt eine Reihe auch von der anderen Seite beginnen und gibt Module wieder her', () => {
    const g = ready('garage'); expect(g.place(slots(g.h, g.st, 'module').find((s) => s.key === 'module:S:0.3')!).ok).toBe(true);
    mount(g, () => parts(g.st, 'module').length === 2); expect(Object.keys(g.st.parts)).toContain('module:S:0.2');
    const m = g.st.parts['module:S:0.2']; expect(g.remove(m).ok).toBe(true); expect(g.st.parts['midc:S:0.0.0:2']).toBeTruthy(); expect(g.remove(g.st.parts['module:S:0.3']).ok).toBe(false);
    mount(g); expect(moduleStep(g.h, g.st)).toBeNull();
  });
  it('verbindet nur die Kabel, die zusammengehören', () => {
    const g = ready('efh'); mount(g); const st = g.st;
    for (const p of [...parts(st, 'plug'), ...parts(st, 'cable')]) delete st.parts[p.key];
    const l = openLeads(g.h, st), at = (i: number, pol: string) => l.find((x) => x.i === i && x.pol === pol)!; expect(l).toHaveLength(32);
    expect(join(g.h, st, at(0, '+'), at(1, '-'), 'plug')).toMatchObject({ key: 'plug:S:0' }); expect(join(g.h, st, at(1, '-'), at(0, '+'), 'plug')).toMatchObject({ key: 'plug:S:0' });
    expect(join(g.h, st, at(0, '+'), at(1, '+'), 'plug')).toContain('Plus gehört an Minus'); expect(join(g.h, st, at(1, '+'), at(1, '-'), 'plug')).toContain('selben Modul');
    expect(leadErr(st, at(0, '-'), 'plug')).toContain('Strangkabel'); expect(leadErr(st, at(15, '+'), 'dc')).toContain('Durchgangspfanne'); expect(leadErr(st, at(3, '+'), 'dc')).toBeTruthy();
    // Am Kamin liegen zwei Module nicht nebeneinander
    expect(join(g.h, st, at(6, '+'), at(7, '-'), 'plug')).toContain('Verlängerungskabel'); expect(join(g.h, st, at(6, '+'), at(7, '-'), 'cable')).toMatchObject({ key: 'cable:S:6' });
  });
  it('führt Kabel um Kamin und Gaube herum', () => {
    for (const h of HOUSES) for (const o of h.obstacles) {
      const v = (o.v0 + o.v1) / 2, w = route(h, o.side, [o.u0 - 0.4, v], [o.u1 + 0.4, v]);
      expect(w.length).toBe(4); w.slice(1).forEach((p, i) => { for (let t = 0; t <= 1; t += 0.05) { const u = w[i][0] + (p[0] - w[i][0]) * t, x = w[i][1] + (p[1] - w[i][1]) * t; expect(u > o.u0 && u < o.u1 && x > o.v0 && x < o.v1).toBe(false); } });
    }
  });
  it('übernimmt alte Spielstände mit Kabel an der Schiene und gecrimpten Steckern', () => {
    for (const id of ['garage', 'efh', 'altbau']) {
      const s = JSON.parse(JSON.stringify(built(id, 'elektrik').st)); delete s.cables;
      for (const k of Object.keys(s.parts)) if (k.startsWith('cable:')) { const i = k.replace('cable', 'plug'); s.parts[i] = { ...s.parts[k], key: i, item: 'plug' }; delete s.parts[k]; }
      for (const k of Object.keys(s.parts)) if (k.startsWith('dc:')) delete s.parts[k];
      for (const k of ['dc:S', 'mc4:S:+', 'mc4:S:-', 'cable:S:0.0.0']) s.parts[k] = { ...s.parts['vent:S'], key: k, item: k.split(':')[0], line: 'S:0.0.0' };
      s.belt = { mc4: 2, cable: 1 }; s.site.out.S.mc4 = 4;
      const g = new Game(s); expect(phaseOf(g.h, g.st)).toBe('abbau'); expect(g.st.power).toBe(true); expect(g.st.belt).toEqual({}); expect(inspectPv(g.h, g.st)).toEqual([]);
      for (const x of ['module', 'elektrik'] as const) for (const t of tasks(g.h, g.st, x)) expect([t.label, t.have]).toEqual([t.label, t.need]);
      expect(inStock(g.h, g.st, 'S', 'dc')).toBe(0); expect(Object.values(g.st.parts).some((p) => !(p.item in ITEMS))).toBe(false);
    }
  });
});

describe('Elektrik', () => {
  it('führt am Zählerschrank ohne Fehler bis zum Netz, auch nach falscher Reihenfolge', () => {
    for (const [id, early] of [['garage', false], ['altbau', false], ['garage', true]] as const) {
      const g = built(id, 'elektrik'), e = g.st.el; electric.dcSwitch(g);
      expect(cabinetStep(g.h, g.st).n).toBe(8);
      Object.assign(e, { mainOn: true, locked: false, tested: false, wires: {}, acOn: false, meas: {} }); g.st.power = false;
      if (early) electric.dcSwitch(g);
      const seen: number[] = []; let held: Wire | null = null;
      for (let i = 0; i < 60 && !g.st.power; i++) {
        const s = cabinetStep(g.h, g.st, held), [k, a, b] = s.hot.split(':'); if (seen.at(-1) !== s.n) seen.push(s.n);
        if (k === 'main') electric.main(g); else if (k === 'lock') electric.lock(g); else if (k === 'test') electric.test(g); else if (k === 'dc') electric.dcSwitch(g);
        else if (k === 'wire') held = a as Wire; else if (k === 'term') { electric.wire(g, held!, a as Wire); held = null; }
        else if (a === 'pe') electric.pe(g); else electric.measure(g, b as 'S', a as 'voc');
      }
      expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(g.st.power).toBe(true); expect(g.st.stats.shocks + g.st.stats.tripped).toBe(0); expect(cabinetStep(g.h, g.st).n).toBe(9);
    }
  });
  it('erkennt am Zählerschrank vertauschte Adern und fehlende Vorarbeit', () => {
    const g = built('garage', 'elektrik'), e = g.st.el; g.st.power = false;
    Object.assign(e, { mainOn: false, locked: true, tested: true, wires: { L1: 'L2', L2: 'L1', L3: 'L3', N: 'N', PE: 'PE' } });
    expect(cabinetStep(g.h, g.st)).toMatchObject({ n: 4, hot: 'wire:L1' });
    delete g.st.parts.inverter; expect(cabinetStep(g.h, g.st).n).toBe(0);
  });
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
    for (const id of ['efh', 'altbau']) {
      const g = built(id, 'schienen'); g.creative = true; mount(g);
      const bad = joints(g.st).filter((p) => p.bad); expect(bad.length).toBe(1);
      g.remove(bad[0]); g.place(slots(g.h, g.st, bad[0].item)[0]); expect(joints(g.st).some((p) => p.bad)).toBe(false);
    }
  });
  it('nimmt Strangkabel nur in der passenden Buchse an', () => {
    const g = built('altbau', 'elektrik'); g.creative = false;
    expect(electric.undc(g, 'S+').msg).toContain('Lichtbogen'); expect(g.st.stats.shocks).toBe(1);
    electric.dcSwitch(g); expect(electric.undc(g, 'S+').ok).toBe(false);
    for (const l of parts(g.st, 'label')) g.remove(l);
    for (const e of ['S+', 'S-', 'N+', 'N-']) expect(electric.undc(g, e).ok).toBe(true);
    expect(stringVoltage(g.st, 'S')).toBeGreaterThan(500); expect(measureString(g.h, g.st, 'S', 'voc').good).toBe(false);
    expect(electric.dc(g, 'S+', 'DC1-').msg).toContain('Plusbuchse'); expect(electric.dc(g, 'S+', 'DC2+').ok).toBe(true);
    expect(electric.dc(g, 'S-', 'DC1-').msg).toContain('dasselbe Paar'); expect(electric.dc(g, 'N-', 'DC2-').msg).toContain('anderen Strang');
    expect(electric.dc(g, 'N+', 'DC2+').msg).toContain('schon ein Kabel'); expect(electric.dc(g, 'S-', 'DC2-').ok).toBe(true);
    expect(measureString(g.h, g.st, 'S', 'voc').good).toBe(true); g.undo(); expect(g.st.el.dc['S-']).toBeUndefined();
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
    const g = new Game(newState('garage', 'uebung')); for (let i = 0; i < 9; i++) g.take('frame'); expect(g.count('frame')).toBe(4); expect(g.load()).toBeLessThanOrEqual(8); expect(g.take('module').ok).toBe(false);
  });
  it('wählt den Einrastpunkt unter dem Fadenkreuz', () => {
    const g = new Game(newState('garage', 'uebung')), h = g.h, sc = scaffoldOf(h, 'S', g.st.plan.sides.S!);
    const eye: V3 = [sc.x[1], 1.65, sc.outer + 1.5], t: V3 = [sc.x[1], 0, sc.outer], d = [t[0] - eye[0], t[1] - eye[1], t[2] - eye[2]], n = Math.hypot(...d);
    expect(pick(slots(h, g.st, 'pad'), eye, [d[0] / n, d[1] / n, d[2] / n])!.key).toBe('pad:S:1:1');
  });
});

describe('Lager und Aufzug', () => {
  const at = (g: Game, key: string): Spot => { const s = spots(g.h, g.st).find((x) => x.key === key); if (!s) throw new Error(`${key} fehlt`); return s; };
  const ride = (g: Game, side: Side = 'S') => { expect(g.ride(side).ok).toBe(true); let t = 0; while (g.tick(0.05).moving && t < 60) t += 0.05; return t; };
  /** Alles, was es von einem Material gibt, egal wo */
  const sum = (g: Game, i: Item) => { const w = g.where(i); return w.stock + w.load + w.top + w.belt + parts(g.st, i).length + (i === 'shim' ? parts(g.st, 'hook').reduce((a, h) => a + (h.shims ?? 0), 0) : 0); };
  const all = (g: Game) => STOCKED.map((i) => sum(g, i));

  it.each(HOUSES.map((h) => [h.id] as const))('liefert für %s genug für den ganzen Plan', (id) => {
    const g = built(id, 'elektrik');
    for (const side of g.h.sides) for (const i of STOCKED) expect([i, (delivered(g.h, g.st)[side][i] ?? 0) >= (g.st.site.out[side][i] ?? 0)]).toEqual([i, true]);
  });
  it('macht den Stapel kleiner und beim Zurücklegen wieder größer', () => {
    const g = new Game(newState('garage', 'uebung')), n = inStock(g.h, g.st, 'S', 'frame');
    g.useSpot(at(g, 'stock:S:frame')); expect(inStock(g.h, g.st, 'S', 'frame')).toBe(n - 2);
    expect(pile(g.h, 'S', 'frame', n - 2).poses.length).toBe(n - 2);
    g.clearSpot(at(g, 'stock:S:frame')); expect(inStock(g.h, g.st, 'S', 'frame')).toBe(n);
  });
  it('bringt Dachmaterial nur mit dem Aufzug nach oben', () => {
    const g = built('garage', 'geruest'), n = all(g);
    g.useSpot(at(g, 'stock:S:hook')); expect(g.count('hook')).toBe(0); expect(g.st.site.carry!.item).toBe('hook'); expect(g.ladderBlock()).toBeTruthy();
    g.useSpot(at(g, 'sled:S')); expect(g.st.site.carry).toBeNull(); expect(g.ladderBlock()).toBeUndefined();
    expect(ride(g)).toBeGreaterThan(3); expect(at(g, 'sled:S:hook').up).toBe(true);
    g.useSpot(at(g, 'sled:S:hook')); expect(g.count('hook')).toBe(26);
    g.st.belt.hook = 0; g.st.site.lifts.S.load.hook = 26; g.useSpot(at(g, 'top:S')); expect(g.st.site.lifts.S.top.hook).toBe(26);
    expect(all(g)).toEqual(n);
  });
  it('fasst vier Module je Fahrt und vier auf der Ladebühne', () => {
    const g = built('garage', 'schienen');
    for (let i = 0; i < 4; i++) { expect(g.useSpot(at(g, 'stock:S:module')).ok).toBe(true); expect(g.ladderBlock()).toBeTruthy(); expect(g.useSpot(at(g, 'sled:S')).ok).toBe(true); }
    expect(loadOf(g.st.site.lifts.S.load)).toBe(1); g.useSpot(at(g, 'stock:S:module')); expect(g.useSpot(at(g, 'sled:S')).ok).toBe(false); g.clearSpot(at(g, 'stock:S:module'));
    ride(g); for (let i = 0; i < 4; i++) g.useSpot(at(g, 'top:S')); expect(g.st.site.lifts.S.top.module).toBe(4);
    g.st.site.lifts.S.load.module = 1; expect(g.useSpot(at(g, 'top:S')).ok).toBe(false);
  });
  it('stellt den Aufzug in sechs Handgriffen auf', () => {
    const g = new Game(newState('garage', 'uebung')); autobuild(g, 'geruest', false);
    for (const s of slots(g.h, g.st, 'sign')) g.release('S', s);
    expect(g.st.site.lifts.S.built).toBe(0);
    for (let i = 0; i < 5; i++) g.useSpot(at(g, 'build:S'));
    expect(spots(g.h, g.st).some((s) => s.kind === 'sled')).toBe(false);
    ride(g); expect(g.st.site.lifts.S.built).toBe(LIFT_READY); expect(at(g, 'sled:S').up).toBe(true);
  });
  it('erklärt Motor, Leiterbahn und den bereitliegenden Schlitten', () => {
    const g = new Game(newState('garage', 'uebung')); autobuild(g, 'geruest', false); for (const s of slots(g.h, g.st, 'sign')) g.release('S', s);
    const n = () => liftParts(g.h, g.st).map((x) => x.text.split(/[ ,]/)[0]); expect(n()).toEqual(['Motor', 'Schlitten']);
    for (let i = 0; i < 4; i++) g.useSpot(at(g, 'build:S')); expect(n()).toEqual(['Motor', 'Leiterbahn', 'Schlitten']);
    g.useSpot(at(g, 'build:S:rest')); expect(g.st.site.lifts.S.built).toBe(LIFT_READY - 1); expect(n()).toEqual(['Motor', 'Leiterbahn']);
  });
  it('steht ohne gültige Freigabe still und behält die Ladung', () => {
    const g = built('garage', 'geruest'); g.useSpot(at(g, 'stock:S:screw')); g.useSpot(at(g, 'sled:S'));
    g.remove(parts(g.st, 'net')[0]); expect(g.st.released).toBe(false); expect(g.ride('S').ok).toBe(false); expect(g.st.site.lifts.S.load.screw).toBeGreaterThan(0);
  });
  it('bucht Material bei Rückgängig, Ausbau und Abräumen richtig', () => {
    const g = new Game(newState('garage', 'uebung')), n = all(g);
    g.take('pad'); g.place(slots(g.h, g.st, 'pad')[0]); g.take('spindle'); g.place(slots(g.h, g.st, 'spindle').find((s) => !s.err)!); expect(all(g)).toEqual(n);
    g.undo(); expect(all(g)).toEqual(n); g.undo(); expect(parts(g.st, 'pad').length).toBe(0); expect(all(g)).toEqual(n);
    const b = built('garage', 'geruest'), m = all(b); b.remove(parts(b.st, 'net')[0]); expect(all(b)).toEqual(m); b.undo(); expect(parts(b.st, 'net').length).toBe(3); expect(all(b)).toEqual(m);
    const c = new Game(newState('garage', 'uebung')); autobuild(c, 'geruest', false); const k = all(c); c.clearScaffold('S'); expect(all(c)).toEqual(k); c.undo(); expect(all(c)).toEqual(k);
  });
  it('bestellt nur nach, wenn nirgends mehr etwas liegt, und zieht dafür Punkte ab', () => {
    const g = built('garage', 'module'), i: Item = 'module';
    expect(inStock(g.h, g.st, 'S', i)).toBe(0); g.st.belt.module = 1; expect(g.useSpot(at(g, 'stock:S:module')).ok).toBe(false); g.st.belt.module = 0;
    expect(g.useSpot(at(g, 'stock:S:module')).ok).toBe(true); expect(inStock(g.h, g.st, 'S', i)).toBe(1);
    expect(report(g.h, g.st).issues.some((x) => x.cat === 'material' && x.text.includes('Nachlieferung'))).toBe(true);
  });
  it('verlangt vor dem Gerüstabbau einen leeren Aufzug und räumt Teile sichtbar ins Lager', () => {
    const g = built('garage', 'elektrik'), l = g.st.site.lifts.S, net = parts(g.st, 'net')[0];
    l.top = { screw: 3 }; expect(g.remove(net).ok).toBe(false);
    ride(g); g.clearSpot(at(g, 'top:S')); expect(l.load.screw).toBe(3); expect(g.remove(net).ok).toBe(false);
    ride(g); g.clearSpot(at(g, 'sled:S')); expect(g.remove(net).ok).toBe(true);
    expect(inStock(g.h, g.st, 'S', 'net')).toBe(1); expect(spots(g.h, g.st).some((s) => s.kind !== 'stock')).toBe(false);
  });
  it('gibt jeder Dachseite des Altbaus ihr Lager und ihren Aufzug', () => {
    const g = built('altbau', 'schienen');
    for (const s of ['S', 'N'] as const) { expect(at(g, `stock:${s}:module`).n).toBe(15); expect(Math.sign(at(g, `stock:${s}:module`).box.min[2])).toBe(s === 'S' ? 1 : -1); expect(at(g, `sled:${s}`)).toBeTruthy(); }
    g.useSpot(at(g, 'stock:N:module')); g.useSpot(at(g, 'sled:N')); ride(g, 'N'); expect(g.st.site.lifts.N.at).toBe(1); expect(g.st.site.lifts.S.at).toBe(0);
  });
  it('übernimmt Spielstände aus der Zeit vor dem Lager', () => {
    const old = JSON.parse(JSON.stringify(built('efh', 'haken').st)); delete old.site; delete old.flow; old.belt = { rail: 2, screw: 11 };
    const g = new Game(old); expect(g.count('rail')).toBe(2); expect(g.st.site.lifts.S.built).toBe(LIFT_READY);
    expect(inStock(g.h, g.st, 'S', 'module')).toBe(16); expect(inStock(g.h, g.st, 'S', 'frame')).toBe(0); expect(inStock(g.h, g.st, 'S', 'rail')).toBe(17);
  });
  it('lässt jeden Stapel und jede Kiste vom Weg aus anklicken', () => {
    for (const h of HOUSES) {
      const g = built(h.id, 'geruest'), fresh = new Game(newState(h.id, 'uebung'));
      for (const x of [g, fresh]) for (const s of spots(h, x.st).filter((q) => q.kind === 'stock' && q.n)) {
        const c = [0, 1, 2].map((k) => (s.box.min[k] + s.box.max[k]) / 2), z = Math.sign(c[2]);
        const seen = [-1.55, 1.3, 4].some((dz) => [-0.5, 0, 0.5].some((dx) => { const back = Math.abs(c[2]) > h.D / 2 + 6.5, e: V3 = [c[0] + dx, s.box.min[1] + 1.5, z * (h.D / 2 + 5.2 + (back ? Math.max(1.3, dz) : dz))], d = c.map((v, k) => v - e[k]), n = Math.hypot(...d); return pickSpot(spots(h, x.st), e, d.map((v) => v / n) as V3, 3.3)?.key === s.key; }));
        expect([h.id, s.key, seen]).toEqual([h.id, s.key, true]);
      }
      expect(liftGeo(h, g.st, 'S')).toBeTruthy();
    }
    expect(CRATED.length).toBe(12);
  });
});

describe('Inventar', () => {
  it('zeigt Werkzeuge und nur das Material, das man dabeihat', () => {
    const g = new Game(newState('garage', 'uebung'));
    expect(g.kit('geruest')).toEqual(['level', 'hammer', 'sign']);
    g.st.belt = { frame: 2, pad: 4, bolt: 0, hook: 3, screw: 5 };
    expect(g.kit('geruest')).toEqual(['level', 'hammer', 'sign', 'pad', 'frame']);
    expect(g.spare('geruest')).toEqual(['hook', 'screw']);
    expect(g.kit('haken')).toEqual(['hand', 'driver', 'flex', 'hook']);
    expect(g.spare('haken')).toEqual(['frame', 'pad']);
  });
});
