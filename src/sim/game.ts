import { direct, torqueErr } from './cables';
import { BELTS, CARRY, ITEMS, SCAFFOLD, USES } from './catalog';
import { armLocal, colAt, fromWorld, groundY, hash, hasTile, roofOf, sgn, tileKey, toWorld } from './geometry';
import { houseById } from './houses';
import { emptyPlan, goodPlan, lines, stringOrder } from './plan';
import { inspectScaffold } from './rules';
import { endName, MAX_BAYS, plainScaffold, scaffoldFaults, scaffoldOf } from './scaffold';
import { hookOffset, hookPos, PAD_H, parts, planLines, portPos, railRange, railsOf, scaffolds, screwsOf, slots } from './slots';
import { CRATED, delivered, emptySite, firstSide, inStock, isEmpty, LIFT_READY, LIFT_SPEED, LIFT_STEPS, liftGeo, liftShown, loadOf, settle, share, STOCKED, TOP_MAX, type Spot } from './yard';
import type { Bag, HandTile, House, Issue, Item, Part, Phase, Plan, Result, Side, Slot, State, V3 } from './types';

/** Raster der Nase auf der Unterseite: Spalten quer, Reihen in der Tiefe */
export const NC = 56, NR = 3;
export const NOSE_W = 0.28;
export const cellX = (c: number): number => -NOSE_W / 2 + (c + 0.5) * (NOSE_W / NC);
export const NOTCH = 0.02;

export function newState(house: string, mode: State['mode'] = 'auftrag'): State {
  const h = houseById(house);
  const st: State = {
    v: 1, house, mode, time: 0, seed: 1, measured: [], plan: emptyPlan(h), parts: {}, tiles: {}, hand: null, laid: [], lines: {}, belt: {}, site: emptySite(), flow: {},
    ppe: false, released: false, wasReleased: false, power: false, dismantled: false, finished: false, nextId: 1, cables: 1,
    el: { mainOn: true, locked: false, tested: false, wires: {}, dc: {}, dcOn: false, acOn: false, meas: {}, pe: false },
    stats: { broken: 0, falls: 0, noPpe: 0, shocks: 0, offcut: 0, taken: {}, dismantle: 0, tripped: 0 },
  };
  if (mode === 'uebung') { st.plan = goodPlan(h); st.measured = measurePoints(h).map((m) => m.key); }
  return st;
}

export interface MeasurePoint { key: string; label: string; value: string; p: V3 }
export function measurePoints(h: House): MeasurePoint[] {
  const f = roofOf(h), m = (x: number) => x.toFixed(2).replace('.', ',') + ' m';
  const g = (x: number) => groundY(h, x);
  const out: MeasurePoint[] = [
    { key: 'eave', label: 'Traufhöhe', value: m(f.eaveY - g(0)), p: toWorld(h, 'S', 0, 0.05, 0.05) },
    { key: 'length', label: 'Dachlänge an der Traufe', value: m(2 * f.half), p: toWorld(h, 'S', -f.half + 0.1, 0.05, 0.05) },
    { key: 'slope', label: 'Länge der Dachschräge', value: m(f.slope), p: toWorld(h, 'S', f.half - 0.1, f.slope - 0.1, 0.08) },
    { key: 'pitch', label: 'Dachneigung', value: `${h.pitch}°`, p: toWorld(h, 'S', f.half - 0.1, f.slope * 0.45, 0.08) },
    { key: 'rafter', label: 'Sparrenabstand', value: m((h.L - 0.12) / Math.round((h.L - 0.12) / h.rafterGap)), p: toWorld(h, 'S', h.L * 0.28, 0.05, 0.02) },
  ];
  h.obstacles.filter((o) => o.side === 'S').forEach((o, i) => out.push({ key: `ob${i}`, label: o.kind === 'chimney' ? 'Kamin' : 'Gaube', value: `${m(o.u1 - o.u0)} breit`, p: toWorld(h, 'S', (o.u0 + o.u1) / 2, o.v0, 0.5) }));
  if (h.sides.includes('N')) out.push({ key: 'north', label: `${h.sideNames.N}`, value: h.obstacles.some((o) => o.side === 'N') ? 'mit Kamin' : 'frei', p: toWorld(h, 'N', 0, 0.05, 0.05) });
  return out;
}

export const newTile = (): HandTile => ({ cut: '0'.repeat(NC * NR), chalk: null, stress: 0 });
const ANCHOR: Item[] = ['hole', 'ring'];
const ok = (msg?: string, sound?: string): Result => ({ ok: true, msg, sound });
const no = (msg: string): Result => ({ ok: false, msg, sound: 'no' });

export class Game {
  h: House;
  st: State;
  /** im Übungsaufbau und in Tests: Material unbegrenzt */
  creative = false;
  private undoStack: string[] = [];
  onChange: () => void = () => {};

  constructor(st: State) {
    this.st = st; this.h = houseById(st.house);
    // Spielstände aus der Zeit vor dem sichtbaren Lager
    st.flow ??= {}; st.site ??= settle(this.h, st); modernize(this.h, st);
  }

  snap(): void {
    if (this.creative) return;
    this.undoStack.push(JSON.stringify(this.st));
    if (this.undoStack.length > 30) this.undoStack.shift();
  }
  undo(): Result {
    const s = this.undoStack.pop();
    if (!s) return no('Es gibt nichts zum Rückgängigmachen.');
    const { time, stats, site, belt, flow } = this.st, gone = (['S', 'N'] as Side[]).map((x) => (JSON.parse(s) as State).site.lifts[x].gone);
    this.st = JSON.parse(s) as State;
    // Lager und Aufzug bleiben, wie sie sind. Nur das Material des Schritts wandert zurück.
    const before = this.st.flow;
    this.st.site = site; this.st.belt = belt; site.lifts.S.gone = gone[0]; site.lifts.N.gone = gone[1];
    for (const i of STOCKED) { const d = (flow[i] ?? 0) - (before[i] ?? 0); if (d > 0) belt[i] = (belt[i] ?? 0) + d; else if (d < 0) this.withdraw(i, -d); }
    // Zeit und Unfälle lassen sich nicht zurückdrehen
    this.st.time = time;
    Object.assign(this.st.stats, { falls: stats.falls, broken: stats.broken, shocks: stats.shocks, noPpe: stats.noPpe });
    this.onChange();
    return ok('Letzter Schritt zurückgenommen');
  }
  private done(r: Result): Result { this.onChange(); return r; }

  count(i: Item): number { return this.creative ? 99 : (this.st.belt[i] ?? 0); }
  /** Was man im Gewerk zur Hand hat: erst die Werkzeuge, dann nur das Material, das man wirklich dabeihat */
  kit(gw: Phase): Item[] { const b = BELTS[gw]; return [...b.filter((i) => ITEMS[i].tool), ...b.filter((i) => !ITEMS[i].tool && this.count(i) > 0)]; }
  /** Was man außerdem mit sich trägt, im Gewerk aber nicht braucht */
  spare(gw: Phase): Item[] { const b = BELTS[gw].flatMap((i) => [i, USES[i] ?? i]); return (Object.keys(this.st.belt) as Item[]).filter((i) => this.st.belt[i]! > 0 && !b.includes(i)); }
  load(): number { return Object.entries(this.st.belt).reduce((n, [i, c]) => n + ITEMS[i as Item].bulk * (c ?? 0), 0); }
  private use(i: Item): boolean {
    if (!this.creative) { if (this.count(i) < 1) return false; this.st.belt[i]!--; }
    this.st.flow[i] = (this.st.flow[i] ?? 0) + 1;
    this.st.stats.taken[i] = (this.st.stats.taken[i] ?? 0) + 1;
    return true;
  }
  // --- Lager und Aufzug ---
  private toStock(i: Item, n: number, side: Side): void { const o = this.st.site.out[side]; o[i] = (o[i] ?? 0) - n; }
  /** Holt Material zurück, das ein rückgängig gemachter Ausbau freigegeben hatte */
  private withdraw(i: Item, n: number): void {
    const { belt, site } = this.st, sides = this.h.sides;
    const bags: Bag[] = [belt, ...sides.flatMap((s) => [site.lifts[s].top, site.lifts[s].load])];
    if (SCAFFOLD.includes(i)) for (const s of sides) { const k = Math.min(n, inStock(this.h, this.st, s, i)); if (k > 0) { this.toStock(i, -k, s); n -= k; } }
    for (const b of bags) { const k = Math.min(n, b[i] ?? 0); if (k > 0) { b[i] = b[i]! - k; n -= k; } }
    if (n > 0) this.toStock(i, -n, firstSide(this.h, this.st));
  }
  /** Ein ausgebautes Teil geht an den Gürtel, sonst dorthin, wo sein Stapel liegt */
  private giveBack(i: Item, side: Side | undefined, n = 1, belt = true): void {
    const { st } = this, s = side ?? firstSide(this.h, st), l = st.site.lifts[s];
    if (!STOCKED.includes(i)) return;
    st.flow[i] = (st.flow[i] ?? 0) - n;
    if (belt && (st.belt[i] ?? 0) + n <= ITEMS[i].max && this.load() + ITEMS[i].bulk * n <= CARRY) st.belt[i] = (st.belt[i] ?? 0) + n;
    else if ((i === 'module' || i === 'rail' || CRATED.includes(i)) && liftShown(st, s)) l.top[i] = (l.top[i] ?? 0) + n;
    else this.toStock(i, n, s);
  }
  /** Wo liegt noch etwas davon? */
  where(i: Item): { stock: number; load: number; top: number; belt: number } {
    const { st, h } = this, sum = (f: (s: Side) => number) => h.sides.reduce((a, s) => a + f(s), 0);
    return { stock: sum((s) => inStock(h, st, s, i)), load: sum((s) => st.site.lifts[s].load[i] ?? 0), top: sum((s) => st.site.lifts[s].top[i] ?? 0), belt: (st.belt[i] ?? 0) + (st.site.carry?.item === i ? st.site.carry.n : 0) };
  }
  whereText(i: Item): string {
    const w = this.where(i), l = [w.stock && `${w.stock} im Lager`, w.load && `${w.load} auf dem Schlitten`, w.top && `${w.top} auf der Ladebühne`].filter(Boolean);
    return l.length ? `Es gibt noch ${l.join(', ')}.` : 'Das Lager ist leer. Ein Klick auf den leeren Platz bestellt nach.';
  }
  /** Warum man so nicht auf die Leiter darf */
  ladderBlock(): string | undefined {
    if (this.creative) return undefined;
    const c = this.st.site.carry, i = c ? c.item : (['module', 'rail'] as Item[]).find((x) => this.count(x) > 0);
    return i && `${c ? `Kiste ${ITEMS[i].name}` : ITEMS[i].name} passt nicht auf die Leiter. Das gehört auf den Schlitten des Aufzugs.`;
  }
  take(i: Item, side: Side = firstSide(this.h, this.st)): Result {
    const inf = ITEMS[i], { st, h } = this, have = st.belt[i] ?? 0, stock = inStock(h, st, side, i);
    if (inf.tool) return no('Werkzeuge hast du immer dabei.');
    if (st.site.carry) return no('Du trägst schon eine Kiste. Stell sie erst ab.');
    if (stock < 1) return no(`${inf.name}: Hier ist nichts mehr.`);
    if (CRATED.includes(i)) {
      if (this.load() > CARRY / 2) return no('Du hast die Hände voll. Leg erst etwas zurück.');
      st.site.carry = { item: i, n: stock }; this.toStock(i, -stock, side);
      return this.done(ok(`Kiste ${inf.name}, ${stock} Stück`, 'pick'));
    }
    if (have >= inf.max) return no(`Mehr als ${inf.max} kannst du nicht tragen.`);
    let n = Math.min(inf.pack, inf.max - have, stock);
    if (inf.bulk > 0) n = Math.min(n, Math.floor((CARRY - this.load()) / inf.bulk));
    if (n < 1) return no('Das ist zu schwer. Leg erst etwas zurück (Rechtsklick auf den Stapel).');
    st.belt[i] = have + n; this.toStock(i, -n, side);
    return this.done(ok(`${n} × ${inf.name}`, 'pick'));
  }
  putBack(i: Item, side: Side = firstSide(this.h, this.st)): Result {
    const { st } = this, c = st.site.carry;
    if (c) { this.toStock(c.item, c.n, side); st.site.carry = null; return this.done(ok('Kiste zurückgestellt', 'thud')); }
    const n = st.belt[i] ?? 0;
    if (!n) return no(`Du hast hiervon nichts dabei: ${ITEMS[i].name}.`);
    delete st.belt[i]; this.toStock(i, n, side);
    return this.done(ok(`${n} × ${ITEMS[i].name} zurückgelegt`, 'thud'));
  }
  /** Nachlieferung, wenn von einer Sorte nirgends mehr etwas liegt. Kostet Punkte beim Material. */
  order(i: Item, side: Side): Result {
    const { st } = this, w = this.where(i);
    if (w.stock + w.load + w.top + w.belt > 0) return no(`${ITEMS[i].name}: ${w.belt ? 'Du hast noch welche dabei.' : this.whereText(i)}`);
    const n = Math.max(1, ITEMS[i].pack), e = st.site.extra[side];
    // Fehlbestände aus alten Spielständen gleich mit ausgleichen
    const short = Math.max(0, (st.site.out[side][i] ?? 0) - (delivered(this.h, st)[side][i] ?? 0) - (e[i] ?? 0));
    e[i] = (e[i] ?? 0) + short + n; st.site.orders++;
    return this.done(ok(`Der Transporter bringt ${n} × ${ITEMS[i].name}. Das kostet Punkte beim Material.`, 'thud'));
  }
  private liftFit(i: Item, load: Bag): number { return Math.floor((1 - loadOf(load) + 1e-6) / share(i)); }
  /** Hände auf den Schlitten: erst die Kiste, sonst Modul oder Schienen */
  private ontoSled(side: Side): Result {
    const { st } = this, l = st.site.lifts[side], c = st.site.carry;
    const full = no('Der Schlitten ist voll. Schick ihn erst hoch.');
    if (c) {
      if (!l.load[c.item] && this.liftFit(c.item, l.load) < 1) return full;
      l.load[c.item] = (l.load[c.item] ?? 0) + c.n; st.site.carry = null;
      return this.done(ok(`Kiste ${ITEMS[c.item].name} liegt auf dem Schlitten`, 'thud'));
    }
    const i = (['module', 'rail'] as Item[]).find((x) => (st.belt[x] ?? 0) > 0);
    if (!i) return no('Nimm erst etwas aus dem Lager.');
    const n = Math.min(st.belt[i]!, this.liftFit(i, l.load)); if (n < 1) return full;
    l.load[i] = (l.load[i] ?? 0) + n; st.belt[i]! -= n;
    return this.done(ok(`${n} × ${ITEMS[i].name} auf dem Schlitten, ${Math.round(loadOf(l.load) * 100)} % voll`, 'thud'));
  }
  /** Oben aus Kiste oder Stapel an den Gürtel */
  private fill(bag: Bag, i: Item): Result {
    const inf = ITEMS[i], have = this.st.belt[i] ?? 0, crate = CRATED.includes(i);
    let n = Math.min(bag[i] ?? 0, inf.max - have, crate ? 999 : inf.pack);
    if (inf.bulk > 0) n = Math.min(n, Math.floor((CARRY - this.load()) / inf.bulk));
    if (n < 1) return no(have >= inf.max ? `Mehr als ${inf.max} passen nicht an den Gürtel.` : 'Du hast die Hände voll.');
    bag[i]! -= n; if (!bag[i]) delete bag[i];
    this.st.belt[i] = have + n;
    return this.done(ok(`${n} × ${inf.name}`, 'pick'));
  }
  useSpot(s: Spot): Result {
    const { st } = this, l = st.site.lifts[s.side], i = s.item, busy = !!st.site.carry || !!st.belt.module || !!st.belt.rail;
    switch (s.kind) {
      case 'stock': return st.site.carry ? this.putBack(i!, s.side) : s.n ? this.take(i!, s.side) : this.order(i!, s.side);
      case 'build': l.built++; return this.done(ok(l.built === LIFT_READY - 1 ? 'Der Schlitten hängt. Mach am Schaltkasten die Probefahrt.' : LIFT_STEPS[s.n], 'clank'));
      case 'switch': return this.ride(s.side);
      case 'sled': {
        if (!s.up && busy) return this.ontoSled(s.side);
        const item = i ?? (Object.keys(l.load) as Item[]).find((x) => l.load[x]);
        if (!item) return no(s.up ? 'Der Schlitten ist leer.' : 'Der Schlitten ist leer. Leg etwas aus dem Lager darauf.');
        if (s.up || !CRATED.includes(item)) return this.fill(l.load, item);
        if (this.load() > CARRY / 2) return no('Du hast die Hände voll.');
        st.site.carry = { item, n: l.load[item]! }; delete l.load[item];
        return this.done(ok(`Kiste ${ITEMS[item].name}`, 'pick'));
      }
      default: return i ? this.fill(l.top, i) : this.ontoTop(s.side);
    }
  }
  /** Rechtsklick: zurücklegen, unten den ganzen Schlitten ausräumen, oben alles wieder aufladen */
  clearSpot(s: Spot): Result {
    const { st } = this, l = st.site.lifts[s.side];
    if (s.kind === 'stock') return this.putBack(s.item!, s.side);
    if (s.kind === 'sled' && !s.up) {
      if (isEmpty(l.load)) return no('Der Schlitten ist leer.');
      for (const [i, n] of Object.entries(l.load)) this.toStock(i as Item, n!, s.side);
      l.load = {}; return this.done(ok('Schlitten ausgeräumt, alles liegt wieder im Lager', 'thud'));
    }
    if (s.kind === 'sled') return st.belt.module || st.belt.rail ? this.ontoSled(s.side) : no('Du hast kein Modul und keine Schiene dabei.');
    if (s.kind === 'top') {
      if (l.at < 1 || l.dir) return no('Hol erst den Schlitten nach oben.');
      let k = 0;
      for (const i of STOCKED) if (l.top[i]) {
        const n = CRATED.includes(i) ? (l.load[i] || this.liftFit(i, l.load) > 0 ? l.top[i]! : 0) : Math.min(l.top[i]!, this.liftFit(i, l.load));
        if (n > 0) { l.load[i] = (l.load[i] ?? 0) + n; l.top[i]! -= n; k++; if (!l.top[i]) delete l.top[i]; }
      }
      return k ? this.done(ok(isEmpty(l.top) ? 'Alles liegt auf dem Schlitten' : 'Der Schlitten ist voll, der Rest kommt mit der nächsten Fahrt', 'thud')) : no(isEmpty(l.top) ? 'Die Ladebühne ist leer.' : 'Der Schlitten ist voll.');
    }
    return no('Hier gibt es nichts zurückzulegen.');
  }
  /** Ein Stück vom Schlitten auf die Ladebühne */
  private ontoTop(side: Side): Result {
    const { st } = this, l = st.site.lifts[side];
    const held = (['module', 'rail'] as Item[]).find((x) => (st.belt[x] ?? 0) > 0), room = (i: Item) => (TOP_MAX[i] ?? Infinity) - (CRATED.includes(i) ? 0 : l.top[i] ?? 0);
    const from = held ? st.belt : l.load, i = held ?? (l.at === 1 && !l.dir ? STOCKED.filter((x) => l.load[x]).sort((a, b) => +(room(b) > 0) - +(room(a) > 0) || share(a) - share(b))[0] : undefined);
    if (!i) return no(l.at === 1 ? 'Der Schlitten ist leer.' : 'Hol erst den Schlitten nach oben.');
    const n = Math.min(from[i]!, room(i), i === 'module' ? 1 : Infinity);
    if (n < 1) return no(`Auf die Ladebühne passen höchstens ${TOP_MAX[i]} × ${ITEMS[i].name}.`);
    l.top[i] = (l.top[i] ?? 0) + n; from[i]! -= n; if (!from[i]) delete from[i];
    return this.done(ok(`${CRATED.includes(i) ? 'Kiste' : `${n} ×`} ${ITEMS[i].name} abgestellt`, 'thud'));
  }
  ride(side: Side): Result {
    const l = this.st.site.lifts[side];
    if (l.dir) return no('Der Schlitten fährt noch.');
    if (!this.st.released) return no('Der Aufzug steht still, bis das Gerüst wieder freigegeben ist.');
    l.dir = l.at < 0.5 ? 1 : -1;
    return this.done(ok(undefined, 'switch'));
  }
  /** Bewegt die Schlitten. Meldet, wer gerade angekommen ist. */
  tick(dt: number): { moving: boolean; arrived: { side: Side; up: boolean; ready: boolean }[] } {
    const arrived: { side: Side; up: boolean; ready: boolean }[] = []; let moving = false;
    for (const side of this.h.sides) {
      const l = this.st.site.lifts[side]; if (!l.dir) continue;
      const g = liftGeo(this.h, this.st, side); if (!g) { l.dir = 0; continue; }
      l.at = Math.max(0, Math.min(1, l.at + (l.dir * dt * LIFT_SPEED) / g.len)); moving = true;
      if (l.at === 0 || l.at === 1) { const ready = l.built === LIFT_READY - 1; if (ready) l.built = LIFT_READY; l.dir = 0; arrived.push({ side, up: l.at === 1, ready }); this.onChange(); }
    }
    return { moving, arrived };
  }
  /** Übungsmodus: Material für einen Bauabschnitt steht schon oben */
  stageTop(items: Item[]): void {
    for (const s of this.h.sides) for (const i of items) {
      const n = Math.min(inStock(this.h, this.st, s, i), TOP_MAX[i] ?? Infinity), t = this.st.site.lifts[s].top;
      if (n > 0) { t[i] = (t[i] ?? 0) + n; this.toStock(i, -n, s); }
    }
  }

  measure(key: string): Result {
    const m = measurePoints(this.h).find((x) => x.key === key);
    if (!m || this.st.measured.includes(key)) return no('Schon gemessen.');
    this.st.measured.push(key);
    return this.done(ok(`${m.label}: ${m.value}`, 'beep'));
  }

  /** Warum sich hier gerade nichts setzen lässt. Vorschau und Klick fragen beide hier nach, damit Grün immer heißt: Es geht. */
  blocker(s: Slot): string | undefined {
    if (this.st.site.carry && !this.creative) return 'Du trägst eine Kiste. Stell sie erst ab.';
    if (s.err || s.item === 'sign') return s.err;
    if (s.item === 'shim') return this.count('shim') < 1 ? 'Keine Plättchen mehr dabei.' : undefined;
    if (s.key in this.st.parts) return 'Hier sitzt schon ein Teil.';
    if (!ITEMS[s.item].tool && s.item !== 'hole' && this.count(s.item) < 1) return `${ITEMS[s.item].name}: nichts mehr dabei. ${this.whereText(s.item)}`;
    return undefined;
  }
  place(s: Slot): Result {
    const { st, h } = this, why = this.blocker(s);
    if (why) return no(why);
    this.snap();
    if (st.hand) this.putAside(s);
    if (!ITEMS[s.item].tool && s.item !== 'hole') this.use(s.item);
    const p: Part = { ...s };
    delete p.err;
    let msg: string | undefined, sound = 'clank';
    switch (s.item) {
      case 'spindle': {
        const sc = scaffolds(h, st).find((x) => x.side === s.side)!;
        p.need = sc.base - s.p[1];
        p.adj = Math.max(0.06, p.need + (hash(s.key) * 0.16 - 0.08));
        if (Math.abs(p.adj - p.need) < 0.02) p.adj += 0.03;
        p.adj = Math.round(p.adj * 100) / 100;
        break;
      }
      case 'hook': {
        const { side, c } = hookPos(p);
        p.off = hookOffset(h, side, p.p[0], c);
        p.gap0 = [-1, 2, 5][Math.floor(hash(s.key + h.id) * 3)];
        p.shims = 0;
        msg = `Luft zwischen Bügel und Ziegel: ${p.gap0} mm`;
        break;
      }
      case 'screw': p.tight = 0; sound = 'tick'; break;
      case 'tbolt': case 'endc': case 'midc': p.nm = 0; sound = 'tick'; break;
      case 'rail': {
        const l = planLines(h, st).find((x) => x.id === s.line)!;
        if (!(l.id in st.lines)) st.lines[l.id] = Math.round((hash(l.id + h.id) < 0.5 ? -1 : 1) * (4 + hash(l.id) * 9));
        if (s.len! < 3.29) { st.stats.offcut += 0; sound = 'saw'; }
        break;
      }
      case 'plug': case 'cable': {
        const f = h.faultyPlug;
        const factory = !!f && f.side === s.side && f.i === s.h && !st.el.meas.faultSeen;
        if (factory) st.el.meas.faultSeen = '1';
        p.bad = factory; sound = 'click'; msg = 'Kabel verbunden';
        break;
      }
      case 'module': sound = 'thud'; break;
      case 'vent': { st.tiles[s.line!] = { vent: true }; sound = 'thud'; break; }
      case 'dc': sound = 'click'; msg = 'Das Strangkabel steckt am Modul. Jetzt ans andere Ende: die Buchse am Wechselrichter.'; break;
      case 'net': sound = 'cloth'; break;
      case 'hole': sound = 'none'; break;
      default: break;
    }
    st.parts[s.key] = p;
    return this.done(ok(msg, sound));
  }

  /** Teile, die auf diesem Teil aufbauen und zuerst weg müssen */
  dependents(p: Part): Part[] {
    const { st, h } = this, k = p.key.split(':'), s = p.side, out: string[] = [];
    const i = Number(k[2]), l = Number(k[3]);
    switch (p.item) {
      case 'pad': out.push(`spindle:${s}:${k[2]}:${k[3]}`); break;
      case 'spindle': out.push(`frame:${s}:${i}:0`); break;
      case 'frame':
        out.push(`frame:${s}:${i}:${l + 1}`, `post:${s}:${i}:${l + 1}`, `holder:${s}:${i}:${l + 1}`);
        for (const b of [i - 1, i]) {
          out.push(`deck:${s}:${b}:${l + 1}:0`, `deck:${s}:${b}:${l + 1}:1`, `hatch:${s}:${b}:${l + 1}`, `diag:${s}:${b}:${l}`);
          if (l === 0) out.push(`ledger:${s}:${b}`); else out.push(`guard:${s}:${b}:${l}:0`, `guard:${s}:${b}:${l}:1`, `toe:${s}:${b}:${l}`);
        }
        if (l > 0) out.push(`bolt:${s}:${i}:${l}:0`, `bolt:${s}:${i}:${l}:1`);
        for (const e of ['e0', 'e1']) if (l > 0 && (e === 'e0' ? i === 0 : i === (st.plan.sides[s!]?.scaffold.bays ?? -1))) out.push(`guard:${s}:${e}:${l}:0`, `guard:${s}:${e}:${l}:1`, `toe:${s}:${e}:${l}`);
        break;
      case 'post':
        out.push(`bolt:${s}:${i}:${l}:1`, `net:${s}:${i - 1}`, `net:${s}:${i}`);
        for (const b of [i - 1, i, i === 0 ? 'e0' : 'x', i === st.plan.sides[s!]?.scaffold.bays ? 'e1' : 'x']) out.push(`guard:${s}:${b}:${l}:0`, `guard:${s}:${b}:${l}:1`, `toe:${s}:${b}:${l}`);
        break;
      case 'ring': out.push(`holder:${s}:${k[2]}:${k[3]}`); break;
      case 'hook': {
        const { r } = hookPos(p);
        out.push(...screwsOf(st, p).map((x) => x.key), `tbolt:${p.key.slice(5)}`);
        return [...parts(st, 'rail', s).filter((x) => x.h === r && railRange(x)[0] <= p.p[0] && railRange(x)[1] >= p.p[0]), ...out.flatMap((x) => (st.parts[x] ? [st.parts[x]] : []))];
      }
      case 'screw': { const hk = `hook:${k.slice(1, 4).join(':')}`; if (st.parts[`tbolt:${hk.slice(5)}`]) out.push(`tbolt:${hk.slice(5)}`); break; }
      case 'rail': {
        const all = railsOf(st, p.line!), at = all.findIndex((x) => x.key === p.key), [a, b] = railRange(p);
        const ln = planLines(h, st).find((x) => x.id === p.line);
        return [...all.slice(at + 1), ...Object.values(st.parts).filter((x) => x.line === p.line && x.key !== p.key && x.item !== 'rail' && x.p[0] >= a - 0.02 && x.p[0] <= b + 0.02),
          ...(ln ? parts(st, 'module', s).filter((x) => Number(x.key.split(':')[2].split('.')[0]) === ln.r && x.p[0] > a - 0.6 && x.p[0] < b + 0.6) : [])];
      }
      case 'module': {
        const [r, c] = k[2].split('.').map(Number), sp = st.plan.sides[s!]!;
        const o = stringOrder(sp).findIndex((x) => x.r === r && x.c === c);
        for (const j of [o - 1, o]) out.push(`plug:${s}:${j}`, `cable:${s}:${j}`);
        if (o === 0) out.push(`dc:${s}:-`);
        if (o === stringOrder(sp).length - 1) out.push(`dc:${s}:+`);
        // Eine lose Mittelklemme bleibt am Nachbarmodul stehen
        const mid = (ln: string, b: number, n: number) => { const x = st.parts[`midc:${ln}:${b}`]; if (x && ((x.nm ?? 0) > 0 || !st.parts[`module:${s}:${r}.${n}`])) out.push(x.key); };
        for (const ln of lines(h, s!, sp)) if (ln.r === r && ln.c0 <= c && ln.c1 >= c) { mid(ln.id, c - 1, c - 1); mid(ln.id, c, c + 1); if (ln.c0 === c) out.push(`endc:${ln.id}:L`); if (ln.c1 === c) out.push(`endc:${ln.id}:R`); }
        break;
      }
      case 'bracket': out.push('inverter'); break;
      case 'vent': out.push(`dc:${s}:+`, `dc:${s}:-`); break;
      case 'inverter': out.push(...parts(st, 'label').map((x) => x.key)); break;
      default: break;
    }
    return out.flatMap((x) => (st.parts[x] ? [st.parts[x]] : []));
  }

  remove(p: Part): Result {
    const { st } = this, k = p.key.split(':');
    if (p.item === 'hole') return no('Ein Bohrloch bleibt.');
    if (p.item === 'sign') return no('Das Freigabeschild verschwindet, sobald du das Gerüst veränderst.');
    if ((p.item === 'tbolt' || p.item === 'endc' || p.item === 'midc') && (p.nm ?? 0) > 0) { this.snap(); p.nm = 0; return this.done(ok('Gelöst', 'ratchet')); }
    if (p.item === 'dc' && st.el.dc[`${p.side}${k[2]}`]) return no('Zieh das Strangkabel erst am Wechselrichter ab.');
    if (p.item === 'inverter' && Object.keys(st.el.dc).length) return no('Zieh erst die Strangkabel ab.');
    const dep = this.dependents(p);
    if (dep.length) return no(`Erst abbauen, was daran hängt: ${[...new Set(dep.map((d) => ITEMS[d.item].name))].slice(0, 3).join(', ')}`);
    // Der Aufzug lehnt am Gerüst. Vor dem Abbau muss er leer und unten sein.
    const s = p.side, clear = st.power && !!s && SCAFFOLD.includes(p.item) && liftShown(st, s) && !this.creative, l = s && st.site.lifts[s];
    if (clear && l && (!isEmpty(l.top) || !isEmpty(l.load) || l.at > 0 || l.dir)) return no(!isEmpty(l.top) ? 'Erst das Restmaterial von der Ladebühne nach unten bringen: Rechtsklick auf die Ladebühne lädt es auf den Schlitten.' : l.at > 0 ? 'Erst den Schlitten nach unten schicken.' : 'Erst den Schlitten ausräumen: Rechtsklick auf den Schlitten.');
    this.snap();
    if (st.power && s && SCAFFOLD.includes(p.item)) st.site.lifts[s].gone = true;
    delete st.parts[p.key];
    if (p.shims) this.giveBack('shim', s, p.shims, !this.creative);
    let msg: string | undefined = `${ITEMS[p.item].name} ausgebaut`;
    if (p.item === 'vent') st.tiles[p.line!] = { out: true };
    if (p.item === 'plug') msg = 'Stecker getrennt';
    if (SCAFFOLD.includes(p.item)) {
      if (p.item === 'holder' && st.wasReleased) {
        const l = Number(p.key.split(':')[3]);
        if (parts(st, 'frame', p.side).some((f) => Number(f.key.split(':')[3]) >= l) || (parts(st, 'post', p.side).length > 0)) { st.stats.dismantle++; msg = 'Der Anker war noch nötig: Darüber steht noch Gerüst.'; }
      }
      if (st.released) { st.released = false; msg = 'Das Gerüst ist verändert. Die Freigabe ist erloschen.'; }
      delete st.parts[`sign:${p.side}`];
      if (st.wasReleased && !Object.values(st.parts).some((x) => SCAFFOLD.includes(x.item))) { st.dismantled = true; msg = 'Das Gerüst ist komplett abgebaut.'; }
    }
    this.giveBack(p.item, s, 1, !this.creative && !st.power);
    return this.done(ok(msg, 'clank'));
  }

  // --- Bauplan und Gerüst ---
  setPlan(p: Plan): void {
    this.snap();
    // Bohrlöcher und Ringschrauben eines anders geplanten Gerüsts passen nicht mehr zu den neuen Achsen
    for (const side of this.h.sides) if (JSON.stringify(p.sides[side]?.scaffold) !== JSON.stringify(this.st.plan.sides[side]?.scaffold)) this.drop((x) => x.side === side && ANCHOR.includes(x.item));
    this.st.plan = p;
    this.onChange();
  }
  private drop(f: (p: Part) => boolean): void { for (const p of Object.values(this.st.parts)) if (f(p)) { delete this.st.parts[p.key]; this.giveBack(p.item, p.side, 1, false); } }

  /** Baut an zu kurzen Enden des stehenden Gerüsts ein Feld an. Die neuen Teile setzt man danach selbst. */
  extendScaffold(side: Side): Result {
    const { st, h } = this, sp = st.plan.sides[side];
    if (!sp || st.wasReleased) return no('Hier lässt sich nichts anbauen.');
    const s = JSON.parse(JSON.stringify(sp.scaffold)) as typeof sp.scaffold, now = scaffoldOf(h, side, sp), added: string[] = [];
    let left = 0, right = 0;
    s.lens = [...now.lens]; s.base = now.base;
    for (;;) {
      const f = scaffoldFaults(h, side, { ...sp, scaffold: s }).find((x) => x.add);
      if (!f) break;
      if (s.bays >= MAX_BAYS) return no(`Mehr als ${MAX_BAYS} Felder gehen nicht. Räum das Gerüst im Bauplan ab und plane es neu.`);
      if (f.end) { s.lens.push(f.add!); right++; } else { s.lens.unshift(f.add!); s.start -= f.add!; left++; }
      s.bays++; added.push(`${endName(side, f.end!)} ${f.add!.toFixed(2).replace('.', ',')} m`);
    }
    if (!added.length) return no('Das Gerüst reicht schon über die ganze Traufe.');
    if (Math.max(...scaffoldOf(h, side, { ...sp, scaffold: s }).x.map((x) => groundY(h, x))) + PAD_H + 0.05 > now.base) return no('Hier steigt der Boden zu stark an. Räum das Gerüst im Bauplan ab und plane es neu.');
    this.snap();
    // Das Stirngeländer muss dem neuen Feld weichen
    this.drop((p) => p.side === side && ((left > 0 && p.key.split(':')[2] === 'e0') || (right > 0 && p.key.split(':')[2] === 'e1') || p.item === 'sign'));
    if (left) st.parts = Object.fromEntries(Object.values(st.parts).map((p) => {
      const k = p.key.split(':');
      if (p.side !== side || !(SCAFFOLD.includes(p.item) || p.item === 'hole') || !/^\d+$/.test(k[2])) return [p.key, p];
      k[2] = String(+k[2] + left);
      return [k.join(':'), { ...p, key: k.join(':') }];
    }));
    sp.scaffold = s;
    return this.done(ok(`Neues Feld angebaut: ${added.join(', ')}. Die Teile dafür fehlen noch.`, 'clank'));
  }
  /** Räumt das Gerüst einer Seite ab, damit es sich neu planen lässt */
  clearScaffold(side: Side): Result {
    const { st } = this, sp = st.plan.sides[side];
    if (!sp || st.wasReleased) return no('Das Gerüst wird noch gebraucht.');
    this.snap();
    this.drop((p) => p.side === side && (SCAFFOLD.includes(p.item) || p.item === 'hole'));
    plainScaffold(sp.scaffold);
    return this.done(ok('Gerüst abgeräumt. Mit Z machst du das rückgängig.', 'clank'));
  }
  turnSpindle(p: Part, d: number): void { p.adj = Math.round(Math.max(0.02, Math.min(0.9, (p.adj ?? 0) + d)) * 1000) / 1000; this.onChange(); }
  release(side: Side, slot: Slot): { r: Result; issues: Issue[] } {
    if (slot.err) return { r: no(slot.err), issues: [] };
    const issues = inspectScaffold(this.h, this.st, side);
    if (issues.length) return { r: no(`Keine Freigabe: ${issues.length} Mängel`), issues };
    this.snap();
    this.st.parts[slot.key] = { ...slot };
    const all = this.h.sides.filter((s) => this.st.plan.sides[s]).every((s) => this.st.parts[`sign:${s}`]);
    if (all) { this.st.released = true; this.st.wasReleased = true; }
    return { r: this.done(ok(all ? 'Gerüst freigegeben. Du darfst jetzt aufs Dach.' : 'Diese Seite ist freigegeben.', 'fanfare')), issues: [] };
  }

  // --- Dachpfannen ---
  takeTile(side: Side, c: number, r: number): Result {
    const { st, h } = this, k = tileKey(side, c, r), t = st.tiles[k];
    if (!hasTile(h, side, c, r) || t?.out) return no('Hier liegt keine Pfanne.');
    if (t?.vent) return no('Das ist die Durchgangspfanne.');
    if (st.hand) return no('Du hast schon eine Pfanne in der Hand.');
    if (parts(st, 'module', side).some((m) => { const [u, v] = [m.p[0], this.vOf(side, m.p)]; const tu = -roofOf(h).half + (c + 0.5) * roofOf(h).cw, tv = (r + 0.5) * roofOf(h).cl; return Math.abs(u - tu) < 0.6 && Math.abs(v - tv) < 0.95; })) return no('Darüber liegt ein Modul.');
    if (st.parts[`hook:${k}`] && st.parts[`tbolt:${k}`]) return no('An diesem Haken hängt schon die Schiene.');
    this.snap();
    st.hand = { ...newTile(), cut: t?.cut ?? '0'.repeat(NC * NR) };
    st.tiles[k] = { out: true };
    return this.done(ok(undefined, 'tile'));
  }
  private vOf(side: Side, p: V3): number { const f = roofOf(this.h); return (f.eaveZ - sgn(side) * p[2]) * f.cos + (p[1] - f.eaveY) * f.sin; }

  /** Wie gut passt der Ausschnitt zum Haken an dieser Stelle? */
  notch(side: Side, c: number, r: number, cut: string): { need: boolean; done: number; over: number } {
    const hk = this.st.parts[`hook:${tileKey(side, c, r)}`];
    let zone = 0, hit = 0, over = 0;
    const arm = hk ? armLocal(this.h, side, hk.p[0], c) : 99;
    for (let i = 0; i < NC; i++) for (let j = 0; j < NR; j++) {
      const inZone = Math.abs(cellX(i) - arm) <= NOTCH + 0.001, gone = cut[j * NC + i] === '1';
      if (inZone) { zone++; if (gone) hit++; } else if (gone && Math.abs(cellX(i) - arm) > NOTCH + 0.012) over++;
    }
    return { need: !!hk, done: zone ? hit / zone : 1, over };
  }
  insertTile(side: Side, c: number, r: number): Result {
    const { st, h } = this, k = tileKey(side, c, r);
    if (!st.hand) return no('Du hast keine Pfanne in der Hand.');
    if (!hasTile(h, side, c, r) || !st.tiles[k]?.out) return no('Hier ist kein Platz frei.');
    const n = this.notch(side, c, r, st.hand.cut);
    this.snap();
    const lifted = n.need && n.done < 0.9, leaky = n.over > 12;
    st.tiles[k] = { ...(st.hand.cut.includes('1') ? { cut: st.hand.cut } : {}), ...(lifted ? { lifted } : {}), ...(leaky ? { leaky } : {}) };
    st.hand = null;
    if (!Object.keys(st.tiles[k]).length) delete st.tiles[k];
    return this.done(ok(lifted ? 'Die Pfanne kippelt: Die Nase stößt noch an den Haken.' : n.need ? 'Die Pfanne liegt flach.' : undefined, 'tile'));
  }
  /** Bügellage des nächsten Hakens, dessen Pfanne noch fehlt */
  nextArm(u: number, v: number, side: Side): { c: number; r: number; arm: number } | null {
    const f = roofOf(this.h);
    let best: { c: number; r: number; arm: number } | null = null, bd = 1e9;
    for (const hk of parts(this.st, 'hook', side)) {
      const { c, r } = hookPos(hk);
      if (!this.st.tiles[tileKey(side, c, r)]?.out) continue;
      const d = Math.hypot(hk.p[0] - u, r * f.cl - v);
      if (d < bd) { bd = d; best = { c, r, arm: armLocal(this.h, side, hk.p[0], c) }; }
    }
    return best;
  }
  /** Zellen der Nase wegschleifen */
  grind(cellsHit: number[]): number {
    const t = this.st.hand;
    if (!t) return 0;
    const a = t.cut.split('');
    let n = 0;
    for (const i of cellsHit) if (a[i] === '0') { a[i] = '1'; n++; }
    if (n) t.cut = a.join('');
    return n;
  }
  breakTile(why: string): Result { this.st.hand = null; this.st.stats.broken++; return this.done({ ok: false, msg: why, sound: 'crack' }); }
  /** Nächster Platz auf dem Dach, an dem die Pfanne weder eine offene Stelle noch eine andere abgelegte Pfanne verdeckt */
  private spot(side: Side, u: number, v: number): [number, number] {
    const { st, h } = this, f = roofOf(h);
    const open = Object.entries(st.tiles).filter(([k, t]) => t.out && k.startsWith(side)).map(([k]) => { const [, c, r] = k.split(':'); return [-f.half + (+c + 0.5) * f.cw, (+r + 0.5) * f.cl - 0.03]; });
    const taken = [...open, ...st.laid.filter((x) => x.side === side).map((x) => [x.u, x.v])];
    const free = (a: number, b: number) => !taken.some(([x, y]) => Math.abs(a - x) < 0.32 && Math.abs(b - y) < 0.42);
    if (free(u, v)) return [u, v];
    const all: [number, number][] = [];
    for (let i = -14; i <= 14; i++) for (let j = -8; j <= 8; j++) { const a = u + i * 0.08, b = v + j * 0.08; if (Math.abs(a) < f.half - 0.2 && b > 0.2 && b < f.slope - 0.3 && free(a, b)) all.push([a, b]); }
    return all.sort((a, b) => Math.hypot(a[0] - u, a[1] - v) - Math.hypot(b[0] - u, b[1] - v))[0] ?? [u, v];
  }
  private putDown(t: HandTile, p: V3, side: Side | null, u: number, v: number): void {
    if (side) { [u, v] = this.spot(side, u, v); p = toWorld(this.h, side, u, v, 0.12); }
    this.st.hand = null;
    this.st.laid.push({ ...t, id: this.st.nextId++, side, u, v, p });
  }
  layTile(p: V3, side: Side | null, u: number, v: number): Result {
    const t = this.st.hand;
    if (!t) return no('Du hast keine Pfanne in der Hand.');
    this.snap();
    this.putDown(t, p, side, u, v);
    return this.done(ok('Pfanne abgelegt', 'tile'));
  }
  /** Wer mit einer Pfanne in der Hand ein Teil setzt, legt sie dabei neben der Arbeitsstelle ab */
  private putAside(s: Slot): void {
    const { h } = this, side = s.side ?? 'S', w = fromWorld(h, side, s.p), x = s.p[0] + (s.side ? 0 : 0.7);
    if (w.v > 0 && Math.abs(w.n) < 0.6) this.putDown(this.st.hand!, s.p, side, w.u, w.v);
    else this.putDown(this.st.hand!, [x, groundY(h, x), s.p[2] + (s.side ? sgn(side) * 0.8 : 0)], null, 0, 0);
  }
  pickLaid(id: number): Result {
    if (this.st.hand) return no('Du hast schon eine Pfanne in der Hand.');
    const i = this.st.laid.findIndex((x) => x.id === id);
    if (i < 0) return no('Weg.');
    const t = this.st.laid.splice(i, 1)[0];
    this.st.hand = { cut: t.cut, chalk: t.chalk, stress: t.stress };
    return this.done(ok(undefined, 'tile'));
  }
  spareTile(): Result {
    if (this.st.hand) return no('Du hast schon eine Pfanne in der Hand.');
    if (!this.use('tile')) return no(`Keine Ersatzpfanne dabei. ${this.whereText('tile')}`);
    this.st.hand = newTile();
    return this.done(ok('Ersatzpfanne in der Hand', 'tile'));
  }
  addShim(key: string, d: number): Result {
    const hk = this.st.parts[key];
    if (screwsOf(this.st, hk).some((s) => (s.tight ?? 0) >= 1)) return no('Der Haken ist schon festgeschraubt.');
    if (d > 0 && !this.use('shim')) return no(`Keine Plättchen dabei. ${this.whereText('shim')}`);
    if (d < 0 && !hk.shims) return no('Hier liegt kein Plättchen.');
    hk.shims = (hk.shims ?? 0) + d;
    if (d < 0) this.giveBack('shim', hk.side);
    return this.done(ok(`Luft zwischen Bügel und Ziegel: ${hookGap(hk)} mm`, 'tick'));
  }

  // --- Schrauben ---
  drive(p: Part, dt: number): boolean {
    if ((p.tight ?? 0) >= 1) return false;
    p.tight = Math.min(1, (p.tight ?? 0) + dt * 1.1);
    this.onChange();
    return true;
  }
  /** Warum sich diese Schraube noch nicht anziehen lässt */
  torqueBlock(p: Part): string | undefined { return this.creative ? undefined : torqueErr(this.st, p); }
  torque(p: Part, dt: number): void { p.nm = Math.min(60, (p.nm ?? 0) + dt * (p.item === 'tbolt' ? 17 : 9)); this.onChange(); }
  alignLine(id: string, d: number): Result {
    if (!(id in this.st.lines)) return no('Hier liegt noch keine Schiene.');
    if (parts(this.st, 'tbolt').some((b) => b.line === id && (b.nm ?? 0) > 0)) return no('Die Schrauben sind schon fest. Löse sie erst mit Rechtsklick.');
    this.st.lines[id] += d;
    return this.done(ok());
  }

  // --- Unfälle ---
  fall(): Result { this.st.stats.falls++; if (this.st.hand) { this.st.hand = null; this.st.stats.broken++; } return this.done({ ok: false, msg: 'Absturz!', sound: 'fall' }); }
  /** Handfeste Kollision: liegt hier ein Belag? */
  colAt(u: number): number { return colAt(this.h, u); }
}

/** Spielstände aus der Zeit, als das Stringkabel noch an der Schiene hing und man Stecker crimpte */
function modernize(h: House, st: State): void {
  if (st.cables) return;
  st.cables = 1;
  const bags = [st.belt, ...Object.values(st.site.lifts).flatMap((l) => [l.load, l.top])], old = Object.values(st.parts).filter((p) => p.item === 'cable' || (p.item as string) === 'mc4' || p.item === 'dc');
  for (const p of old) delete st.parts[p.key];
  for (const side of h.sides) {
    const sp = st.plan.sides[side]; if (!sp) continue;
    const o = stringOrder(sp);
    // Verbindungen zwischen Modulen, die nicht nebeneinander liegen, brauchen jetzt ein Verlängerungskabel
    for (const p of parts(st, 'plug', side)) { const i = p.h!; delete st.parts[p.key]; if (o[i + 1] && direct(o[i], o[i + 1])) st.parts[p.key] = p; else if (o[i + 1]) st.parts[`cable:${side}:${i}`] = { ...p, key: `cable:${side}:${i}`, item: 'cable' }; }
    // War der Strang schon angeschlossen, bleibt er es
    const pair = [st.el.dc[`${side}+`], st.el.dc[`${side}-`]], right = pair[0]?.[3] === '+' && pair[1]?.[3] === '-' && pair[0][2] === pair[1][2];
    for (const pol of ['+', '-'] as const) { const s = right ? slots(h, st, 'dc').find((x) => x.key === `dc:${side}:${pol}`) : undefined; const lab = st.parts[`label:${side}:${pol}`]; if (s && !s.err) { st.parts[s.key] = { ...s }; if (lab) { const p = portPos(h, st, st.el.dc[`${side}${pol}`]); lab.p = lab.a = lab.b = [p[0], p[1] - 0.1, p[2]]; } } else { delete st.el.dc[`${side}${pol}`]; delete st.parts[`label:${side}:${pol}`]; } }
  }
  if (Object.keys(st.el.dc).length < 2 * h.sides.filter((s) => st.plan.sides[s]).length) { st.power = false; st.el.dcOn = false; }
  for (const b of bags) for (const i of ['mc4', 'crimp', 'cable', 'dc']) delete (b as Record<string, number>)[i];
  if (st.site.carry && ['mc4', 'cable', 'dc'].includes(st.site.carry.item)) st.site.carry = null;
  for (const s of ['S', 'N'] as Side[]) { delete (st.site.out[s] as Record<string, number>).mc4; for (const i of ['cable', 'dc'] as Item[]) { st.site.out[s][i] = parts(st, i, s).length; delete st.site.extra[s][i]; } }
}

export const hookGap = (p: Part): number => (p.gap0 ?? 5) + 3 * (p.shims ?? 0);
export const torqueRange = (i: Item): [number, number] => (i === 'tbolt' ? [25, 30] : [12, 14.5]);
export const spindleOk = (p: Part): boolean => Math.abs((p.adj ?? 0) - (p.need ?? 0)) <= 0.0101;
export const padHeight = PAD_H;
