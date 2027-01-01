export type Side = 'S' | 'N';
export type V3 = [number, number, number];
export type Q4 = [number, number, number, number];

export type Item =
  | 'hand' | 'tape'
  // Gerüst
  | 'pad' | 'spindle' | 'level' | 'frame' | 'post' | 'bolt' | 'ledger' | 'diag' | 'deck' | 'hatch'
  | 'guard' | 'toe' | 'hammer' | 'hole' | 'ring' | 'holder' | 'net' | 'sign'
  // Dach
  | 'hook' | 'shim' | 'driver' | 'screw' | 'flex' | 'tile'
  // Schienen
  | 'rail' | 'joiner' | 'wrench' | 'tbolt' | 'cord' | 'pa'
  // Module
  | 'module' | 'plug' | 'cable' | 'endc' | 'midc' | 'meter'
  // Elektrik
  | 'vent' | 'dc' | 'bracket' | 'inverter' | 'battery' | 'label';

export type Phase = 'mass' | 'plan' | 'geruest' | 'haken' | 'schienen' | 'module' | 'elektrik' | 'abbau' | 'abnahme';

export interface Obstacle { side: Side; kind: 'chimney' | 'dormer'; u0: number; u1: number; v0: number; v1: number }

export interface House {
  id: string; name: string; text: string; news: string;
  /** Wandlänge entlang des Firsts, Haustiefe, Wandhöhe, Dachneigung in Grad */
  L: number; D: number; wallH: number; pitch: number;
  ovE: number; ovG: number;
  target: number;
  sides: Side[]; sideNames: Record<Side, string>;
  rafterGap: number; rafterJitter: number;
  slopeX: number;
  obstacles: Obstacle[];
  wall: string; tile: string; trim: string;
  /** Index einer Steckverbindung, die ab Werk nicht sauber einrastet */
  faultyPlug?: { side: Side; i: number };
  parMinutes: number;
}

export interface ScaffoldPlan {
  bays: number; bayLen: number; start: number; levels: number; gap: number;
  /** Nach dem Anbauen am stehenden Gerüst: Länge jedes Felds und die festgehaltene Höhe der Fußpunkte */
  lens?: number[]; base?: number;
}
export interface SidePlan {
  rows: number; cols: number; u0: number; v0: number;
  off: string[];
  /** Ziegelreihen der Schienen, zwei je Modulreihe */
  rails: number[];
  /** abgewählte Haken als "schiene:sparren" */
  noHook: string[];
  scaffold: ScaffoldPlan;
}
export interface Plan { sides: Partial<Record<Side, SidePlan>>; done: boolean }

export interface Slot {
  key: string; item: Item; p: V3; q: Q4;
  /** Greifstrecke in Weltkoordinaten und Fangradius */
  a: V3; b: V3; r: number;
  len?: number; h?: number;
  err?: string;
  /** Gerüstfeld, Schienenlinie usw. */
  line?: string; side?: Side; bad?: boolean;
}
export interface Part extends Slot {
  tight?: number; nm?: number; adj?: number; need?: number; shims?: number; gap0?: number; off?: number;
}

export interface TileState { out?: boolean; cut?: string; lifted?: boolean; leaky?: boolean; vent?: boolean }
export interface HandTile { cut: string; chalk: number | null; stress: number }
export interface LaidTile extends HandTile { id: number; side: Side | null; u: number; v: number; p: V3 }

export type Wire = 'L1' | 'L2' | 'L3' | 'N' | 'PE';
export interface Electric {
  mainOn: boolean; locked: boolean; tested: boolean;
  wires: Partial<Record<Wire, Wire>>;
  dc: Record<string, string>;
  dcOn: boolean; acOn: boolean;
  meas: Record<string, string>;
  pe: boolean;
}

export interface Stats { broken: number; falls: number; noPpe: number; shocks: number; offcut: number; taken: Partial<Record<Item, number>>; dismantle: number; tripped: number }

export type Bag = Partial<Record<Item, number>>;
/** at: 0 unten, 1 oben. built zählt die Handgriffe beim Aufstellen, gone heißt beim Gerüstabbau weggeräumt */
export interface Lift { at: number; dir: -1 | 0 | 1; load: Bag; top: Bag; built: number; gone?: boolean }
export interface Site {
  /** aus dem Lager genommen und nachbestellt, je Dachseite */
  out: Record<Side, Bag>; extra: Record<Side, Bag>;
  lifts: Record<Side, Lift>;
  /** Kiste in beiden Händen */
  carry: { item: Item; n: number } | null;
  orders: number;
}

export interface State {
  v: 1; house: string; mode: 'auftrag' | 'frei' | 'uebung';
  time: number; seed: number;
  measured: string[];
  plan: Plan;
  parts: Record<string, Part>;
  tiles: Record<string, TileState>;
  hand: HandTile | null;
  laid: LaidTile[];
  lines: Record<string, number>;
  belt: Bag;
  site: Site;
  /** verbraucht minus zurückbekommen, damit Rückgängig das Material richtig bucht */
  flow: Bag;
  ppe: boolean;
  released: boolean; wasReleased: boolean;
  el: Electric;
  power: boolean;
  dismantled: boolean;
  finished: boolean;
  stats: Stats;
  nextId: number;
  /** Modulkabel werden einzeln verbunden. Fehlt bei älteren Spielständen. */
  cables?: 1;
}

export interface Issue { cat: 'safety' | 'quality' | 'material'; text: string; n: number; pts: number; p?: V3 }
export interface Task { label: string; have: number; need: number }
export interface Result { ok: boolean; msg?: string; sound?: string }
