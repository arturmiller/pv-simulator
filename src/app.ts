import * as THREE from 'three';
import { BELTS, ITEMS, PHASE_NAME, PHASES, SCAFFOLD, USES } from './sim/catalog';
import { autobuild } from './sim/auto';
import { atBoard, BOARD_AT, boardHit } from './sim/board';
import { clampTight, dcSlots, dcWallPath, endLead, join, joints, type Lead, leadErr, moduleStep, openLeads, type Pol, type Step } from './sim/cables';
import { electric, usedSides, voltageAt } from './sim/electric';
import { Game, hookGap, measurePoints, newState, spindleOk, torqueRange, type MeasurePoint } from './sim/game';
import { colAt, dist, fromWorld, groundY, rafters, roofOf, tileKey, toWorld } from './sim/geometry';
import { billOfMaterials, cells, hookFits, lines, STOCK } from './sim/plan';
import { planFaults, scaffoldFaults } from './sim/scaffold';
import { phaseOf, report, screwInRafter, tasks } from './sim/rules';
import { cabinetHit, cableEnd, eDist, hookPos, hookSlot, hooksUnder, parts, pick, planLines, portPos, portsOf, REACH, roofHit, scaffolds, slots, ventSlot, type RoofHit } from './sim/slots';
import type { Item, LaidTile, Part, Phase, Result, Side, Slot, State, V3 } from './sim/types';
import { CRATED, isEmpty, LIFT_READY, LIFT_STEPS, liftGeo, liftParts, liftShown, loadOf, pickSpot, spots, type Spot, UP } from './sim/yard';
import { Player } from './player';
import { saveFile, store, type Settings } from './store';
import { Hud } from './ui/hud';
import { fullscreenButton, keys, menuScreen } from './ui/menu';
import { mode } from './ui/mode';
import { btn, de, el, key } from './ui/dom';
import { cabinetStep } from './sim/guide';
import { electricPanel, finishPanel, reportPanel, stockPanel } from './ui/panels';
import { extendLabel, openPlanner } from './ui/planner';
import { TouchControls } from './ui/touch';
import { Sfx } from './view/audio';
import { FlexView, type FlexInfo } from './view/flexview';
import { PartRenderer, itemGeo, shapeOf } from './view/partmesh';
import { toolGeo } from './view/tools';
import { World } from './view/world';
import { BoardView } from './view/boardview';
import { CableView } from './view/cableview';
import { YardView } from './view/yardview';

type Target =
  | { k: 'slot'; s: Slot } | { k: 'part'; p: Part } | { k: 'tile'; hit: RoofHit } | { k: 'open'; hit: RoofHit } | { k: 'lay'; hit: RoofHit | null }
  | { k: 'laid'; t: LaidTile } | { k: 'measure'; m: MeasurePoint } | { k: 'spot'; s: Spot } | { k: 'board' } | { k: 'cabinet' } | { k: 'cab'; p: V3; text: string; err?: string; end?: boolean; set?: boolean; run: () => void } | { k: 'info'; side: Side; text: string } | null;
/** Werkzeuge, mit denen man Kabel anfasst */
const WIRING: Item[] = ['hand', 'cable', 'dc'];
const JOINED: Item[] = ['plug', 'cable', 'dc'];
/** Modulkabel steckt man mit der Hand zusammen */
const toolFor = (i: Item | undefined): Item | undefined => (i === 'plug' ? 'hand' : i);
const NEXT: Partial<Record<Phase, Item[]>> = {
  geruest: ['pad', 'spindle', 'level', 'frame', 'ledger', 'diag', 'deck', 'hatch', 'post', 'bolt', 'guard', 'toe', 'holder', 'net', 'sign'],
  schienen: ['rail', 'joiner', 'cord', 'wrench', 'pa'],
  elektrik: ['vent', 'dc', 'bracket', 'inverter', 'hand', 'label'],
};

/** Dachmaterial je Bauabschnitt, das vor dem Aufstieg oben sein sollte */
const HAUL: Partial<Record<Phase, Item[]>> = { haken: ['hook', 'shim', 'screw', 'tile'], schienen: ['rail', 'joiner', 'tbolt', 'pa'], module: ['module', 'endc', 'midc', 'cable'], elektrik: ['vent', 'dc'] };

export class App {
  private renderer: THREE.WebGLRenderer;
  private cam = new THREE.PerspectiveCamera(70, 1, 0.03, 420);
  private canvas: HTMLCanvasElement;
  private hud = new Hud();
  readonly sfx = new Sfx();
  settings: Settings = store.settings();
  game: Game | null = null; world: World | null = null; player: Player | null = null; private pr: PartRenderer | null = null; private yard: YardView | null = null; private board: BoardView | null = null; private cables: CableView | null = null;
  /** Das Kabel in der Hand: eines der Modulkabel oder das freie Ende eines Strangkabels */
  private cab: { k: 'lead'; l: Lead } | { k: 'end'; side: Side; pol: Pol } | null = null;
  private step: Step | null = null; private followed: Item | null | undefined;
  private modal: HTMLElement | null = null; private menuEl: HTMLElement | null = null;
  tool: Item = 'tape'; gw: Phase = 'mass';
  private cut = STOCK; private target: Target = null;
  private keys = new Set<string>(); private down = false; private hold: { t: number; s?: Slot; p?: Part; spot?: Spot; warned?: boolean } | null = null;
  private flex: FlexView | null = null; private flexArm: number | null = null;
  private vm = new THREE.Group(); private vmKey = ''; private held: THREE.Mesh | null = null; private bob = 0; private kick = 0;
  private overlay = true; private ov = new THREE.Group();
  private spotCache: Spot[] = []; private need = new Map<Item, number>();
  private slotCache = new Map<string, Slot[]>(); private dirty = true; private saveT = 0; private lastPhase: Phase = 'mass';
  private locked = false; private free = false; private edge = 0; private raining = false; private flipA = 0; private issueMarks = new THREE.Group();
  private last = performance.now(); private vmX = 0.2;
  /** Blickwechsel auf eine angetippte Stelle, danach folgt der Handgriff */
  private turn: { yaw: number; pitch: number; left: number } | null = null;
  private touch = new TouchControls({
    look: (x, y) => { if (!this.playing()) return; this.turn = null; if (this.flex?.active) this.flex.move(x * 1.3, y * 1.3); else this.look(x * 1.7, y * 1.7); },
    tap: (x, y) => this.tap(x, y),
    primary: (on) => { this.sfx.unlock(); this.down = on; if (!on) this.primaryUp(); else if (this.playing() && !this.flex?.active) { this.turn = null; this.primaryDown(); } },
    secondary: () => { if (this.playing() && !this.flex?.active) this.secondary(); },
    use: () => { if (!this.playing()) return; if (this.flex?.active) this.stopFlex(); else if (this.canUse()) this.use(); else if (this.gw === 'abnahme') this.finish(); },
    next: () => { if (this.playing()) this.suggest(); },
    adjust: (d, fast) => { if (this.playing()) this.wheel(d, fast, true); },
    menu: () => { this.stopFlex(); this.pause(); },
  });

  constructor(private root: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.95;
    this.canvas = this.renderer.domElement; this.canvas.className = 'view'; this.canvas.tabIndex = 0;
    root.append(this.canvas, this.touch.pad, this.hud.root, this.touch.root); this.setTouch(mode.touch);
    this.hud.onPick = (i) => this.setTool(i); this.hud.root.classList.add('off');
    this.cam.rotation.order = 'YXZ'; this.cam.add(this.vm); this.vm.scale.setScalar(0.72); this.vm.position.set(0.2, -0.19, -0.42);
    this.apply(); this.events();
    this.showMenu();
    this.renderer.setAnimationLoop(() => this.frame());
  }
  apply(): void {
    store.setSettings(this.settings); this.sfx.toggle(this.settings.sound);
    const hi = this.settings.quality === 'hoch';
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, hi ? 2 : mode.touch ? 1.5 : 1)); this.renderer.shadowMap.enabled = hi;
    this.world?.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && 'needsUpdate' in m) m.needsUpdate = true; });
    this.resize();
  }
  private resize(): void { const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight; this.renderer.setSize(w, h, false); this.cam.aspect = w / h;
    // Im Hochformat das Blickfeld öffnen, sonst sieht man seitlich fast nichts
    const t = Math.max(Math.tan(Math.PI * 35 / 180), Math.tan(Math.PI * 25 / 180) / this.cam.aspect); this.cam.fov = Math.atan(t) * 360 / Math.PI; this.cam.updateProjectionMatrix();
    this.vmX = Math.min(0.2, 0.42 * t * this.cam.aspect * 0.55); this.flex?.fit(t * this.cam.aspect);
  }
  private setTouch(on: boolean): void { mode.touch = on; this.root.classList.toggle('by-touch', on); this.hud.rewrite(); if (!on) this.touch.release(); }
  private pressed: Node | null = null;
  /** Dreht den Blick auf die angetippte Stelle */
  private tap(x: number, y: number): void {
    if (!this.playing() || this.flex?.active) return; this.sfx.unlock();
    if (this.hud.bagOpen) { this.hud.closeBag(); return; }
    const r = this.canvas.getBoundingClientRect(), d = new THREE.Vector3(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2, 0.5).unproject(this.cam).sub(this.cam.position).normalize();
    const p = this.player!, yaw = Math.atan2(-d.x, -d.z), a = yaw - p.yaw; this.turn = { yaw: p.yaw + Math.atan2(Math.sin(a), Math.cos(a)), pitch: Math.max(-1.5, Math.min(1.45, Math.asin(d.y))), left: 0.14 };
  }
  private turning(dt: number): void {
    const t = this.turn, p = this.player!; if (!t) return;
    const k = Math.min(1, dt / t.left); p.yaw += (t.yaw - p.yaw) * k; p.pitch += (t.pitch - p.pitch) * k; t.left -= dt;
  }
  /** Was sich nur mit gedrückter Taste erledigen lässt, wird beim Antippen nur anvisiert */
  private needsHold(): boolean {
    const t = this.target; if (t?.k === 'part') return this.tool === 'driver' || this.tool === 'wrench';
    return t?.k === 'slot' && !t.s.err && ['hole', 'bracket', 'screw', 'tbolt'].includes(t.s.item);
  }
  private canUse(): boolean { return !!this.player!.climbs(this.game!.st) || this.nearBoard() || this.nearCabinet(); }
  private touchState(): void {
    const t = this.target, g = this.game!, flex = !!this.flex?.active, c = this.player!.climbs(g.st), adjust = !flex && ((this.tool === 'rail' && g.count('rail') > 0 && t?.k !== 'spot') || (t?.k === 'part' && (this.tool === 'level' || this.tool === 'cord')));
    const use = flex ? 'Flex weglegen' : c ? c.label : this.nearBoard() ? 'Bauplan öffnen' : this.nearCabinet() ? 'Zählerschrank' : this.gw === 'abnahme' ? 'Abnahme' : null;
    this.touch.update({ primary: flex ? 'Schleifen' : this.actionName(), ready: flex || (!!t && t.k !== 'info') || ((this.tool === 'flex' || this.tool === 'tile') && !this.game!.st.site.carry), use, adjust, flex });
  }
  private actionName(): string {
    const t = this.target, st = this.game!.st; if (this.needsHold()) return 'Halten';
    switch (t?.k) {
      case 'slot': return t.s.item === 'sign' ? 'Prüfen' : 'Setzen';
      case 'part': return this.gw === 'abbau' && this.tool === 'hand' ? 'Abbauen' : 'Setzen';
      case 'tile': return 'Nehmen';
      case 'open': return 'Einsetzen';
      case 'lay': return 'Ablegen';
      case 'laid': return 'Nehmen';
      case 'measure': return 'Messen';
      case 'board': case 'cabinet': return 'Öffnen';
      case 'cab': return this.cab && t.end ? 'Verbinden' : 'Nehmen';
      case 'spot': {
        const s = t.s, held = !!st.site.carry || !!st.belt.module || !!st.belt.rail;
        if (s.kind === 'build') return 'Aufbauen'; if (s.kind === 'switch') return 'Fahren';
        if (s.kind === 'stock') return st.site.carry ? 'Ablegen' : s.n ? 'Nehmen' : 'Bestellen';
        return s.kind === 'sled' && !s.up && held ? 'Ablegen' : s.item ? 'Nehmen' : s.kind === 'top' ? 'Abstellen' : 'Nehmen';
      }
      default: return this.tool === 'tape' ? 'Messen' : this.tool === 'flex' ? 'Flexen' : this.tool === 'tile' || this.tool === 'hand' ? 'Nehmen' : 'Setzen';
    }
  }

  // --- Ablauf ---
  showMenu(): void {
    this.save(); this.closeModal(false); this.sfx.quiet(); if (document.pointerLockElement) document.exitPointerLock();
    this.hud.root.classList.add('off'); this.menuEl?.remove();
    if (!this.world) { this.load(newState('garage', 'uebung')); autobuild(this.game!, 'module'); this.game!.st.parts = Object.fromEntries(Object.entries(this.game!.st.parts).filter(([, p]) => !SCAFFOLD.includes(p.item) && !['ring', 'holder'].includes(p.item))); this.game!.st.wasReleased = false; this.refresh(); this.game = null; }
    else this.game = null;
    this.menuEl = menuScreen({ settings: this.settings, apply: () => this.apply(), start: (h, m, fresh, from) => this.start(h, m, fresh, from), load: (st) => { this.load(st); this.enter(); } });
    this.root.append(this.menuEl);
  }
  start(house: string, mode: State['mode'], fresh: boolean, from?: Phase): void {
    this.sfx.unlock();
    const st = (!fresh && store.load(house, mode)) || newState(house, mode);
    this.load(st);
    const g = this.game!;
    if (mode === 'uebung' && from && from !== 'geruest') {
      autobuild(g, PHASES[PHASES.indexOf(from) - 1]); st.time = 0;
      if (HAUL[from]) g.stageTop(HAUL[from]!);
      if (from !== 'elektrik' && from !== 'abbau') { const s = scaffolds(g.h, st)[0]; this.player!.go({ label: '', to: this.player!.roofPoint(s.side, from === 'haken' ? cells(st.plan.sides[s.side]!)[0].u0 : 0, 0.5), roof: true }); this.player!.pitch = -0.6; }
      else if (from === 'elektrik') { this.player!.pos = [g.h.L / 2 + 2.1, groundY(g.h, g.h.L / 2 + 2.1), 0]; this.player!.yaw = Math.PI / 2; }
      this.refresh();
    }
    const brief = fresh && mode !== 'uebung';
    this.enter(!brief);
    if (brief) this.briefing();
  }
  private load(st: State): void {
    this.world?.dispose(); this.pr?.dispose(); this.yard?.dispose(); this.board?.dispose(); this.cables?.dispose(); this.cab = null; this.followed = undefined; this.flex?.dispose();
    this.game = new Game(st); this.game.onChange = () => { this.dirty = true; };
    this.world = new World(this.game.h); this.pr = new PartRenderer(this.game.h.tile); this.yard = new YardView(this.game.h, this.game.h.tile); this.board = new BoardView(this.game.h); this.cables = new CableView(this.game.h);
    this.world.scene.add(this.cables.group, this.board.group, this.pr.group, this.yard.group, this.cam, this.ov, this.issueMarks); this.issueMarks.clear();
    this.flex = new FlexView(this.cam, this.world.tileMat, this.game.h.tile);
    this.resize();
    this.player = new Player(this.game.h, [-0.6, groundY(this.game.h, 0), this.game.h.D / 2 + 3.4]);
    this.player.onStep = () => this.sfx.play('step'); this.player.onWarn = (m) => this.hud.toast(m, 'bad');
    this.player.onFall = () => this.fall();
    this.lastPhase = phaseOf(this.game.h, st); this.setGw(this.lastPhase); this.vmKey = ''; this.raining = false; this.refresh();
  }
  private enter(grab = true): void { this.menuEl?.remove(); this.menuEl = null; this.hud.root.classList.remove('off'); if (grab) this.grab(); }
  private briefing(): void {
    const g = this.game!, s = el('div', 'sheet'); s.style.maxWidth = '720px';
    s.append(el('h1', '', g.h.name), el('p', '', `${g.st.mode === 'frei' ? 'Freies Bauen: Du entscheidest, wie viele Module aufs Dach kommen.' : `Auftrag: ${g.h.target} Module, zusammen ${de((g.h.target * 440) / 1000, 1)} kWp.`} ${g.h.text}`), el('p', '', `Zuerst nimmst du mit dem Laser-Maßband das Aufmaß, dann zeichnest du an der Bautafel ${BOARD_AT} den Bauplan. Fehler verhindert das Spiel nicht, sie zeigen sich spätestens bei der Abnahme.`), el('h3', '', 'Steuerung'), el('div', '', keys()), btn('Los geht’s', () => this.closeModal(), 'main'));
    this.open(s);
  }
  private save(): void { if (this.game && this.game.st.mode !== 'uebung') store.save(this.game.st); }
  private fall(): void {
    const g = this.game!; if (g.st.stats.falls && performance.now() - this.edge < 1200) return; this.edge = performance.now();
    this.say(g.fall()); this.hud.fade('Absturz! Du beginnst wieder am Boden.');
    this.player!.roof = false; this.player!.pos = [this.player!.pos[0] * 0.3, groundY(g.h, 0), g.h.D / 2 + 3.4]; this.player!.yaw = 0; this.player!.pitch = 0;
  }

  // --- Fenster ---
  private open(sheet: HTMLElement): void { this.closeModal(false); this.stopFlex(); this.primaryUp(); this.down = false; this.turn = null; this.touch.release(); this.sfx.loop('lift', false); this.modal = el('div', 'modal'); this.modal.append(sheet); this.modal.setAttribute('role', 'dialog'); this.root.append(this.modal); if (document.pointerLockElement) document.exitPointerLock(); (sheet.querySelector('button.main') as HTMLElement | null)?.focus({ preventScroll: true }); }
  closeModal(grab = true): void { if (!this.modal) return; this.modal.remove(); this.modal = null; if (grab) this.grab(); }
  private pause(): void {
    if (this.modal || this.menuEl || !this.game) return;
    const s = el('div', 'sheet'), b = el('div', 'tabs'), works = el('div'); s.style.maxWidth = '680px';
    b.append(btn('Weiter', () => this.closeModal(), 'main'));
    if (mode.touch) {
      const g = this.game, run = (k: string) => () => { this.closeModal(); this.key(k, '', false); };
      b.append(btn('Material', run('f')), btn('Rückgängig', run('z')), btn(`Schutzausrüstung ${g.st.ppe ? 'ablegen' : 'anlegen'}`, run('h')), btn(`Planvorschau ${this.overlay ? 'aus' : 'an'}`, run('p')), ...fullscreenButton(() => this.closeModal()));
      const t = el('div', 'tabs'); for (const p of ['geruest', 'haken', 'schienen', 'module', 'elektrik', 'abbau'] as Phase[]) t.append(btn(PHASE_NAME[p], () => { this.closeModal(); this.setGw(p); }, p === this.gw ? 'on' : ''));
      works.append(el('h3', '', 'Gewerk wechseln'), t);
    }
    b.append(btn('Spielstand als Datei sichern', () => { void saveFile(`pv-simulator-${this.game!.h.id}.json`, JSON.stringify(this.game!.st)).then((m) => this.hud.toast(m, m.startsWith('Nicht') ? 'bad' : 'good')); }), btn('Abnahme', () => this.finish()), btn('Zur Hausauswahl', () => this.showMenu()));
    s.append(el('h2', '', 'Pause'), b, works, el('h3', '', 'Steuerung'), el('div', '', keys())); this.open(s);
  }
  private finish(): void {
    const g = this.game!;
    this.open(finishPanel(g, () => {
      const r = report(g.h, g.st); g.st.finished = true; if (g.st.mode === 'auftrag') store.setBest(g.h.id, r.stars); this.save();
      this.world!.setRain(true, r.leaks); this.raining = true; this.sfx.loop('rain', true); this.sfx.play(r.reached ? 'fanfare' : 'no');
      const p = this.player!, f = roofOf(g.h); p.roof = false; p.pos = [f.half * 0.75, groundY(g.h, f.half), g.h.D / 2 + 3.5]; p.yaw = 0.35; p.pitch = 0.5;
      this.open(reportPanel(g, r, () => { this.endRain(); this.showMenu(); }, () => { this.closeModal(); this.hud.toast('Undichte Stellen sind blau markiert. N startet die Abnahme erneut.'); }));
    }, () => this.closeModal()));
  }
  private endRain(): void { if (!this.raining) return; this.raining = false; this.world!.setRain(false); this.sfx.loop('rain', false); }
  private planner(): void {
    const g = this.game!;
    if (g.st.mode !== 'frei' && tasks(g.h, g.st, 'mass').some((t) => !t.have)) { this.hud.toast('Erst das Aufmaß fertig machen: Es fehlen noch Messpunkte.', 'bad'); return; }
    const work = (r: Result) => { this.say(r); this.markIssues([]); this.save(); };
    this.open(openPlanner(g.h, () => g.st, { extend: (s) => work(g.extendScaffold(s)), clear: (s) => work(g.clearScaffold(s)) }, (p) => { g.setPlan(p); this.save(); this.closeModal(); this.hud.toast('Bauplan übernommen', 'good'); }, () => this.closeModal()));
  }

  // --- Eingabe ---
  private grab(): void {
    if (mode.touch) return;
    this.canvas.focus({ preventScroll: true });
    try { const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined; r?.catch?.(() => { this.free = true; }); } catch { this.free = true; }
  }
  private events(): void {
    addEventListener('resize', () => this.resize());
    addEventListener('pointerdown', (e) => { const t = e.pointerType !== 'mouse'; if (t !== mode.touch) this.setTouch(t); this.pressed = e.target as Node; }, true);
    // Öffnet eine Taste beim Berühren ein Fenster, träfe der Klick beim Loslassen sonst schon dessen Inhalt
    addEventListener('click', (e) => { const m = this.modal; if (mode.touch && e.detail > 0 && m?.contains(e.target as Node) && this.pressed && this.pressed.isConnected && !m.contains(this.pressed)) { e.preventDefault(); e.stopPropagation(); } }, true);
    // Handys beenden Seiten im Hintergrund, ohne noch einmal Bescheid zu sagen
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.save(); this.touch.release(); } });
    new ResizeObserver(() => this.resize()).observe(this.root);
    document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === this.canvas; if (this.locked && (this.modal || this.menuEl)) { document.exitPointerLock(); return; } if (this.locked) this.free = false; else if (was && !this.modal && !this.menuEl) { if (this.flex?.active) this.stopFlex(); this.pause(); } });
    document.addEventListener('pointerlockerror', () => { this.free = true; });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.playing() || (!this.locked && !this.free)) return;
      if (this.flex?.active) { this.flex.move(e.movementX, e.movementY); return; }
      this.look(e.movementX, e.movementY);
      this.edgeX = this.free ? Math.max(-1, Math.min(1, (e.clientX / innerWidth - 0.5) * 2)) : 0; this.edgeY = this.free ? (e.clientY / innerHeight - 0.5) * 2 : 0;
    });
    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.playing() || mode.touch) return; this.sfx.unlock();
      if (!this.locked && !this.free) { this.grab(); return; }
      if (e.button === 0) { this.down = true; if (!this.flex?.active) this.primaryDown(); }
      if (e.button === 2) { if (this.flex?.active) this.stopFlex(); else this.secondary(); }
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) { this.down = false; this.primaryUp(); } });
    this.canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (this.playing()) this.wheel(e.deltaY < 0 ? 1 : -1, e.shiftKey); }, { passive: false });
    addEventListener('blur', () => { this.keys.clear(); this.down = false; this.primaryUp(); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.modal && this.game) { this.endRain(); this.closeModal(); return; }
      if (!this.playing() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code); if (e.repeat && !e.code.startsWith('Arrow')) return;
      this.key(e.key.toLowerCase(), e.code, e.shiftKey);
    });
    addEventListener('beforeunload', () => this.save());
  }
  private edgeX = 0; private edgeY = 0;
  private playing(): boolean { return !!this.game && !this.modal && !this.menuEl; }
  look(dx: number, dy: number): void { const p = this.player!, s = 0.0021 * this.settings.sens; p.yaw -= dx * s; p.pitch = Math.max(-1.5, Math.min(1.45, p.pitch - dy * s)); }
  private key(k: string, code: string, shift: boolean): void {
    const g = this.game!;
    if (this.flex?.active) { if (k === 'e' || code === 'Escape' || code.startsWith('Digit')) this.stopFlex(); if (!code.startsWith('Digit')) return; }
    if (code.startsWith('Digit')) { const n = (+code.slice(5) + 9) % 10, i = g.kit(this.gw)[n]; if (i) this.setTool(i); this.hud.openBag(); return; }
    switch (k) {
      case 'e': this.use(); break;
      case 'f': this.open(stockPanel(g, this.gw === 'mass' || this.gw === 'plan' ? 'geruest' : this.gw, () => this.closeModal())); break;
      case 'x': this.suggest(); break;
      case 'h': g.st.ppe = !g.st.ppe; this.sfx.play('cloth'); this.hud.toast(g.st.ppe ? 'Schutzbrille, Gehörschutz und Staubmaske angelegt' : 'Schutzausrüstung abgelegt', g.st.ppe ? 'good' : ''); break;
      case 'b': this.hud.toast(`Der Bauplan hängt an der Bautafel ${BOARD_AT}.`); break;
      case 'p': this.overlay = !this.overlay; this.dirty = true; this.hud.toast(this.overlay ? 'Planvorschau an' : 'Planvorschau aus'); break;
      case 't': { const o: Phase[] = ['geruest', 'haken', 'schienen', 'module', 'elektrik', 'abbau']; this.setGw(o[(o.indexOf(this.gw) + 1) % o.length]); break; }
      case 'z': this.say(g.undo()); break;
      case 'n': this.finish(); break;
      case 'arrowleft': this.cycle(-1); break;
      case 'arrowright': this.cycle(1); break;
      case 'arrowup': this.wheel(1, shift, true); break;
      case 'arrowdown': this.wheel(-1, shift, true); break;
      case 'escape': this.pause(); break;
      default: break;
    }
  }
  say(r: Result): void { this.sfx.play(r.sound); if (r.msg) this.hud.toast(r.msg, r.ok ? '' : 'bad'); }
  setTool(i: Item): void { if (this.tool !== i) { if (this.game?.st.hand && (i === 'flex' || this.tool === 'flex')) this.sfx.play('tile'); this.tool = i; this.hold = null; this.dirty = true; if (this.cab && (this.cab.k === 'lead' || !WIRING.includes(i))) this.cab = null; this.vmKey = ''; if (i === 'rail') this.cut = STOCK; } }
  setGw(p: Phase): void { this.gw = p; if (!BELTS[p].includes(this.tool)) this.setTool(this.game!.kit(p)[0]); if (!mode.touch) this.hud.openBag(); this.dirty = true; }

  private wheel(d: number, fast: boolean, adjustOnly = false): void {
    const g = this.game!, t = this.target; if (this.flex?.active) return;
    if (this.tool === 'level' && t?.k === 'part') { g.turnSpindle(t.p, d * (fast ? 0.05 : 0.01)); this.sfx.play('tick'); return; }
    if (this.tool === 'rail' && g.count('rail')) { this.cut = Math.round(Math.max(0.4, Math.min(STOCK, this.cut + d * (fast ? 0.25 : 0.02))) * 100) / 100; this.dirty = true; return; }
    if (this.tool === 'cord' && t?.k === 'part') { const r = g.alignLine(t.p.line!, d); if (!r.ok) this.say(r); else this.sfx.play('tick'); return; }
    if (adjustOnly) return;
    this.cycle(-d);
  }
  /** Blättert durch das, was man dabeihat */
  private cycle(d: number): void {
    const k = this.game!.kit(this.gw), n = k.indexOf(this.tool);
    this.setTool(k[n < 0 ? (d > 0 ? 0 : k.length - 1) : (n + d + k.length) % k.length]); this.hud.openBag();
  }
  private nextTool(): Item | undefined {
    const g = this.game!, ph = phaseOf(g.h, g.st);
    let i: Item | undefined;
    if (ph === 'haken') i = this.nextHookTool();
    else if (ph === 'module') i = toolFor(this.step?.item);
    else {
      const l = tasks(g.h, g.st, ph), k = l.findIndex((t) => t.have < t.need); i = k < 0 ? undefined : NEXT[ph]?.[k];
      if (ph === 'geruest' && i === 'deck' && l[7].have < l[7].need) i = 'hatch';
      if (i === 'holder') i = this.slotsOf('holder').some((s) => !s.err) ? 'holder' : this.slotsOf('ring').some((s) => !s.err) ? 'ring' : 'hammer';
    }
    return i;
  }
  private suggest(): void {
    const g = this.game!, ph = phaseOf(g.h, g.st); if (ph !== this.gw) this.setGw(ph);
    const i = this.nextTool();
    if (i) this.setTool(i); else this.hud.toast(ph === 'elektrik' ? 'Weiter geht es am Zählerschrank (E).' : 'Hier ist gerade kein Teil nötig.');
  }
  /** Beim Montieren kommt das nächste Werkzeug von selbst in die Hand, sobald ein Handgriff fertig ist */
  private follow(take = true): void {
    const i = toolFor(this.step?.item) ?? null, st = this.game!.st; let was = this.followed; this.followed = i;
    // Wer erst alle Klemmen festzieht, bekommt danach die Hand für die Kabel
    if (take && this.tool === 'wrench' && i === 'hand' && ![...parts(st, 'midc'), ...parts(st, 'endc')].some((p) => !clampTight(p) && !this.game!.torqueBlock(p))) was = was === undefined ? was : 'wrench';
    if (take && was !== undefined && i && i !== was && this.gw === 'module' && i !== this.tool && (ITEMS[i].tool || this.game!.count(i) > 0)) { this.setTool(i); if (!mode.touch) this.hud.openBag(); }
  }
  private nextHookTool(): Item {
    const g = this.game!, st = g.st, near = this.nearHook();
    if (!near) return Object.entries(st.tiles).some(([k, t]) => t.out && !st.parts[`hook:${k}`]) ? 'hook' : 'hand';
    if (hookGap(near) < 4 && !parts(st, 'screw').some((s) => s.key.startsWith(`screw:${near.key.slice(5)}:`) && (s.tight ?? 0) >= 1)) return 'shim';
    if (parts(st, 'screw').filter((s) => s.key.startsWith(`screw:${near.key.slice(5)}:`) && (s.tight ?? 0) >= 1).length < 2) return 'driver';
    const p = this.player!.pos, k = hookPos(near), at = (x: LaidTile): V3 => (x.side ? toWorld(g.h, x.side, x.u, x.v, 0.15) : x.p);
    const tile = st.hand ?? st.laid.filter((x) => dist(at(x), p) < 4).sort((a, b) => dist(at(a), p) - dist(at(b), p))[0];
    return !tile ? 'tile' : g.notch(k.side, k.c, k.r, tile.cut).done >= 0.9 ? 'hand' : 'flex';
  }
  /** Der nächstgelegene Haken, dessen Pfanne noch fehlt */
  private nearHook(): Part | null {
    const st = this.game!.st, p = this.player!.pos; let b: Part | null = null, bd = 3;
    for (const h of parts(st, 'hook')) { const k = hookPos(h); if (!st.tiles[tileKey(k.side, k.c, k.r)]?.out) continue; const d = dist(h.p, p); if (d < bd) { bd = d; b = h; } }
    return b;
  }
  private nearCabinet(): boolean { const e = eDist(this.game!.h, this.game!.st), p = this.player!.pos; return !this.player!.roof && Math.hypot(p[0] - e.cab[0], p[2] + 0.1) < 2.8 && p[1] < 1; }
  /** Nur hier lässt sich der Bauplan ansehen und zeichnen */
  private nearBoard(): boolean { return !this.player!.roof && atBoard(this.game!.h, this.player!.pos); }
  /** Der nächste Schritt führt an die Bautafel */
  private boardDue(): boolean { const g = this.game!, st = g.st; return st.plan.done ? this.lastPhase === 'geruest' && !st.released && planFaults(g.h, st.plan).length > 0 : this.lastPhase === 'plan'; }
  private cabinet(): void { this.open(electricPanel(this.game!, (r) => this.say(r), () => this.closeModal())); }
  private use(): void {
    const g = this.game!, c = this.player!.climbs(g.st);
    if (this.nearBoard() && !c) { this.planner(); return; }
    if (this.nearCabinet() && !c) { this.cabinet(); return; }
    if (!c) return;
    const heavy = c.ladder ? g.ladderBlock() : undefined;
    if (heavy) { this.say({ ok: false, msg: heavy, sound: 'no' }); return; }
    if (c.block) { this.hud.toast(c.block, 'bad'); this.sfx.play('no'); return; }
    this.player!.go(c); this.sfx.play('clank');
  }
  private layDown(hit: RoofHit | null): void {
    if (this.player!.roof && !hit) { this.hud.toast('Schau auf die Dachfläche, um die Pfanne abzulegen.', 'bad'); return; }
    this.say(hit ? this.game!.layTile(hit.p, hit.side, hit.u, hit.v) : this.game!.layTile(this.player!.dropSpot(), null, 0, 0));
  }

  // --- Zielen ---
  private ray(): [V3, V3] { const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion); return [this.player!.eye(), [d.x, d.y, d.z]]; }
  private slotsOf(i: Item): Slot[] { const k = `${i}:${i === 'rail' ? this.cut : ''}`; let s = this.slotCache.get(k); if (!s) { s = slots(this.game!.h, this.game!.st, i, this.cut); this.slotCache.set(k, s); } return s; }
  private aim(): void {
    const g = this.game!, st = g.st, [o, d] = this.ray(), i = this.tool, S = (s: Slot | null): Target => (s ? { k: 'slot', s } : null), P = (p: Part | null): Target => (p ? { k: 'part', p } : null);
    let t: Target = null;
    const hit = roofHit(g.h, o, d, REACH);
    const laid = (): Target => { const l = st.laid.map((x): Slot => { const p = x.side ? toWorld(g.h, x.side, x.u, x.v, 0.15) : x.p; return { key: String(x.id), item: 'tile', p, q: [0, 0, 0, 1], a: p, b: p, r: 0.24 }; }), a = pick(l, o, d); return a ? { k: 'laid', t: st.laid.find((x) => String(x.id) === a.key)! } : null; };
    switch (i) {
      case 'tape': { const m = measurePoints(g.h).filter((x) => !st.measured.includes(x.key)).map((x) => ({ ...x, a: x.p, b: x.p, r: 0.6, item: 'tape' as Item, q: [0, 0, 0, 1] as Slot['q'] })); const p = pick(m as unknown as Slot[], o, d, 60); t = p ? { k: 'measure', m: p as unknown as MeasurePoint } : null; break; }
      case 'hand': {
        const open = hit && st.tiles[tileKey(hit.side, hit.c, hit.r)]?.out;
        if (this.gw === 'abbau' && !st.hand) { t = P(pick(Object.values(st.parts).filter((p) => SCAFFOLD.includes(p.item) && p.item !== 'sign'), o, d)); break; }
        if (!st.hand && (t = this.aimCable(o, d))) break;
        // Beim Montieren nimmt ein Klick daneben keine Pfanne heraus
        if (this.cab || (this.gw === 'module' && !st.hand)) break;
        if (st.hand) t = hit && open ? { k: 'open', hit } : null;
        else t = laid() ?? (hit && !open ? { k: 'tile', hit } : null);
        break;
      }
      case 'flex': t = st.hand ? null : laid(); break;
      case 'tile': break;
      case 'level': t = P(pick(parts(st, 'spindle'), o, d, REACH, 1.3)); break;
      case 'hammer': t = S(pick(this.slotsOf('hole'), o, d)); break;
      case 'driver': {
        const loose = parts(st, 'screw').filter((s) => (s.tight ?? 0) < 1 && st.tiles[s.key.split(':').slice(1, 4).join(':')]?.out), a = pick([...loose, ...this.slotsOf('screw')], o, d, REACH, 1.5);
        t = a ? (a.key in st.parts ? P(a as Part) : S(a)) : null; break;
      }
      case 'wrench': { const l: Part[] = [...parts(st, 'tbolt'), ...parts(st, 'endc'), ...parts(st, 'midc')], under = l.filter((p) => (p.nm ?? 0) < torqueRange(p.item)[0]), a = pick([...under.filter((p) => !g.torqueBlock(p)), ...this.slotsOf('tbolt')], o, d) ?? pick(under, o, d) ?? pick(l, o, d); t = a ? (a.key in st.parts ? P(a as Part) : S(a)) : null; break; }
      case 'cord': t = P(pick(parts(st, 'rail'), o, d)); break;
      case 'meter': t = P(pick(joints(st), o, d)); break;
      case 'cable': case 'dc': t = this.aimCable(o, d); break;
      case 'hook': t = hit ? S(hookSlot(g.h, st, hit)) : null; break;
      case 'vent': t = hit ? S(ventSlot(g.h, st, hit)) : null; break;
      default: t = S(pick(this.slotsOf(i), o, d));
    }
    // Lager und Aufzug: oben zählt nur, was oben ist, unten nur, was unten ist
    const p = this.player!;
    if (!p.roof && !st.hand) {
      const s = pickSpot(this.spotCache.filter((x) => { const a = x.kind === 'stock' ? null : liftGeo(g.h, st, x.side); return x.up === (!!a && p.pos[1] > a.deck - 0.5); }), o, d, REACH);
      if (s) t = { k: 'spot', s };
      else if (!t) { const q = pickSpot(liftParts(g.h, st), o, d, REACH); if (q) t = { k: 'info', side: q.side, text: q.text }; }
    }
    if (!p.roof && boardHit(g.h, o, d, REACH) !== null) t = { k: 'board' };
    if (!p.roof && (!t || this.gw === 'elektrik') && cabinetHit(g.h, o, d, REACH)) t = { k: 'cabinet' };
    // Mit einer Pfanne in der Hand legt ein Klick sie ab, wenn es hier sonst nichts zu tun gibt
    if (st.hand && i !== 'flex' && (!t || (t.k === 'slot' && t.s.err))) t = { k: 'lay', hit };
    this.target = t; this.label();
    this.yard!.highlight(t?.k === 'spot' ? t.s : null, this.todoSpot());
    this.board!.highlight(t?.k === 'board', this.boardDue());
    this.cables!.xray(i === 'meter' || (t?.k === 'cab' && !!t.set));
    this.cables!.aim(t?.k === 'cab' ? t.p : null, this.cam.quaternion, t?.k === 'cab' && !!t.err);
    // Vorschau
    let gh: Slot | null = null;
    if (t?.k === 'slot' && !['screw', 'hole', 'shim'].includes(t.s.item)) gh = { ...t.s, err: g.blocker(t.s) };
    if (t?.k === 'part' && this.gw === 'abbau' && this.tool === 'hand') gh = { ...t.p, err: 'x' };
    this.pr!.setGhost(gh, !!gh && gh.item === 'hook' && !gh.err && !!this.offRafter(gh));
  }
  /** Kabel anvisieren: erst das eine Ende, dann das andere */
  private aimCable(o: V3, d: V3): Target {
    const g = this.game!, { h, st } = g, i: Item = this.tool === 'hand' ? 'plug' : this.tool, at = (key: string, p: V3, r: number): Slot => ({ key, item: 'plug', p, q: [0, 0, 0, 1], a: p, b: p, r }), leads = openLeads(h, st), ends = h.sides.flatMap((side) => (['+', '-'] as Pol[]).filter((pol) => st.parts[`dc:${side}:${pol}`] && !st.el.dc[`${side}${pol}`]).map((pol) => ({ side, pol })));
    // Was es nicht mehr gibt, hält man auch nicht mehr fest, etwa nach Rückgängig
    let c = this.cab; if (c && !(c.k === 'lead' ? leads.some((l) => l.key === (c as { l: Lead }).l.key) : ends.some((e) => e.side === (c as { side: Side }).side && e.pol === (c as { pol: Pol }).pol))) c = this.cab = null;
    const name = (pol: Pol) => (pol === '+' ? 'Pluskabel' : 'Minuskabel');
    if (i !== 'cable' && !this.player!.roof) {
      if (c?.k === 'end') {
        const end = `${c.side}${c.pol}`, q = pick(portsOf(h, st).map((x) => at(x, portPos(h, st, x), 0.055)), o, d);
        if (q) { const err = electric.dcBlock(g, end, q.key); return { k: 'cab', p: q.p, end: true, err, text: `${name(c.pol)} in Buchse ${q.key.replace('-', '−')} stecken`, run: () => { const r = electric.dc(g, end, q.key); this.say(r); if (r.ok) this.cab = null; } }; }
      }
      const held = c, q = pick(ends.filter((e) => !(held?.k === 'end' && held.side === e.side && held.pol === e.pol)).map((e) => at(`${e.side}${e.pol}`, cableEnd(h, st, e.side, e.pol), 0.07)), o, d);
      if (q) { const side = q.key[0] as Side, pol = q.key[1] as Pol; return { k: 'cab', p: q.p, text: `Strangkabel ${pol === '+' ? 'Plus' : 'Minus'}${h.sides.length > 1 ? `, ${h.sideNames[side]}` : ''}<small>Klick nimmt es in die Hand</small>`, run: () => { this.cab = { k: 'end', side, pol }; this.sfx.play('pick'); } }; }
    }
    const q = pick(leads.map((l) => at(l.key, l.p, 0.13)), o, d), l = q && leads.find((x) => x.key === q.key);
    if (!l) {
      const j = c ? null : pick(joints(st), o, d); if (!j) return null;
      return { k: 'cab', p: j.p, set: true, text: 'Modulkabel verbunden, geschützt unter dem Modul<small>Rechtsklick trennt sie</small>', run: () => this.sfx.play('no') };
    }
    if (c?.k === 'lead' && l.key !== c.l.key) {
      const s = join(h, st, c.l, l, i), err = typeof s === 'string' ? s : g.blocker(s);
      return { k: 'cab', p: l.p, end: true, err, text: `Mit dem ${name(l.pol)} verbinden`, run: () => { if (typeof s === 'string') return; const r = g.place(s); this.say(r); if (r.ok) this.cab = null; } };
    }
    if (c?.k === 'lead') return { k: 'cab', p: l.p, text: `${name(l.pol)} in der Hand<small>Klick lässt es wieder los</small>`, run: () => { this.cab = null; } };
    if (i === 'dc') {
      const s = dcSlots(h, st, l.side).find((x) => x.key === `dc:${l.side}:${l.pol}`), err = leadErr(st, l, i) ?? (s ? g.blocker(s) : undefined);
      return { k: 'cab', p: l.p, end: true, err, text: `Strangkabel auf das ${name(l.pol)} stecken`, run: () => { if (!s) return; const r = g.place(s); this.say(r); if (r.ok) this.cab = { k: 'end', side: l.side, pol: l.pol }; } };
    }
    const err = leadErr(st, l, i) ?? (i === 'cable' && g.count('cable') < 1 ? `Kein Verlängerungskabel dabei. ${g.whereText('cable')}` : undefined);
    return { k: 'cab', p: l.p, err, text: `${name(l.pol)} von diesem Modul<small>Klick nimmt es in die Hand</small>`, run: () => { this.cab = { k: 'lead', l }; this.sfx.play('pick'); } };
  }
  private syncCables(): void { const c = this.cab; this.cables!.sync(this.game!.st, c?.k === 'end' ? `${c.side}${c.pol}` : ''); }
  /** Zeichnet das Kabel, das man festhält, bis zum Fadenkreuz oder zum Ziel */
  private showCable(): void {
    const c = this.cab, t = this.target, v = this.cables!; this.syncCables(); if (!c) { v.hold(null); return; }
    const g = this.game!, [o, d] = this.ray(), low = this.player!.pos[1] < groundY(g.h, this.player!.pos[0]) + 1;
    const from = c.k === 'lead' ? c.l.p : low ? dcWallPath(g.h, g.st, c.side, c.pol)[3] : endLead(g.h, g.st, c.side, c.pol).p;
    const aimed = t?.k === 'cab' && (t.end || !!t.err) ? t : null, n = Math.min(0.9, Math.max(0.5, dist(o, from) * 0.8));
    v.hold(from, aimed ? aimed.p : [o[0] + d[0] * n, o[1] + d[1] * n - 0.06, o[2] + d[2] * n], !!aimed?.err);
  }
  /** Sagt, wohin der Haken müsste, wenn er nicht mittig auf dem Sparren sitzt */
  private offRafter(s: Slot): string | null {
    const h = this.game!.h, d = rafters(h, s.side!).map((r) => r - s.p[0]).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
    if (Math.abs(d) < 0.009) return null;
    const next = colAt(h, s.p[0] + d) !== colAt(h, s.p[0]);
    return `Nicht mittig: Der Sparren liegt ${Math.max(1, Math.round(Math.abs(d) * 100))} cm weiter ${(d > 0) === (s.side === 'S') ? 'rechts' : 'links'}${next ? ', unter der Pfanne daneben' : ''}`;
  }
  private label(): void {
    const g = this.game!, st = g.st, t = this.target; let s: '' | 'hit' | 'err' = '', h = '';
    if (t?.k === 'slot') {
      const err = g.blocker(t.s);
      s = err ? 'err' : 'hit'; h = err ? `<span class="err">${err}</span>` : ITEMS[t.s.item].name;
      if (t.s.item === 'rail') { const ln = planLines(g.h, st).find((x) => x.id === t.s.line)!, from = t.s.p[0] - t.s.len! / 2, end = from + t.s.len!, hk = hooksUnder(st, t.s.side!, ln.row, end - 0.08, end + 0.08).length; h = `${err ? h : `Schiene, Länge ${de(t.s.len!)} m`}<small>${key('↑')} ${key('↓')} oder Mausrad: ablängen. Bis Strangende fehlen ${de(ln.u1 - from)} m.${hk && end < ln.u1 - 0.03 ? ' Der Stoß läge genau auf einem Haken.' : ''}</small>`; }
      if (t.s.item === 'shim') { const k = st.parts[t.s.key]; h = `Luft zwischen Bügel und Ziegel: ${hookGap(k)} mm<small>${err ?? 'Klick legt ein Plättchen unter'}${err ? ' ' : ', '}Rechtsklick nimmt eins weg</small>`; }
      if (t.s.item === 'hook' && !err) { const off = this.offRafter(t.s); if (off) s = ''; h = `Dachhaken<small>${off ?? 'mittig auf dem Sparren'}</small>`; }
      if (t.s.item === 'sign' && !err) h = 'Kontrollgang machen und freigeben';
      if (['hole', 'bracket', 'screw', 'tbolt'].includes(t.s.item) && !err) h += '<small>gedrückt halten</small>';
      if (st.hand && !err && !['shim', 'sign'].includes(t.s.item)) h += '<small>Die Pfanne legst du dabei daneben ab</small>';
    } else if (t?.k === 'part') {
      s = 'hit'; const p = t.p; h = ITEMS[p.item].name;
      if (this.tool === 'meter') { const i = p.h!, v = voltageAt(st, p.side!, i); h = `${de(v, 1)} V<small>vom Stringanfang bis Modul ${i + 2}${v === 0 ? '. Weiter vorne im String ist eine Verbindung offen' : ''}</small>`; }
      if (p.item === 'tbolt' || p.item === 'endc' || p.item === 'midc') { const [a, b] = torqueRange(p.item); const why = this.tool === 'wrench' && g.torqueBlock(p); if (why) { s = 'err'; h = `<span class="err">${why}</span>`; } else h += `<small>${de(p.nm ?? 0, 0)} Nm, Soll ${a} bis ${Math.floor(b)} Nm${(p.nm ?? 0) >= a ? ((p.nm ?? 0) > b + 2 ? '. Überdreht, mit Rechtsklick lösen' : '. Fest') : ''}</small>`; }
      if (p.item === 'screw') h += '<small>gedrückt halten bis zum Anschlag</small>';
      if (this.gw === 'abbau' && this.tool === 'hand') h += '<small>Klick: abbauen</small>';
    } else if (t?.k === 'tile') { s = 'hit'; h = 'Dachpfanne herausnehmen'; if (this.tool === 'hand' && this.overlay && st.plan.sides[t.hit.side]) { const pl = this.plannedAt(t.hit); if (pl) h += '<small>geplanter Haken</small>'; } }
    else if (t?.k === 'open') { s = 'hit'; const n = g.notch(t.hit.side, t.hit.c, t.hit.r, st.hand!.cut); h = `Pfanne einsetzen<small>${n.need ? (n.done < 0.9 ? `Nase stößt an den Haken, Ausschnitt ${Math.round(n.done * 100)} %` : 'Ausschnitt passt') : ''}</small>`; }
    else if (t?.k === 'lay') { s = ''; h = this.player!.roof && !t.hit ? 'Schau auf die Dachfläche, um die Pfanne abzulegen.' : 'Klick: Pfanne hier ablegen'; }
    else if (t?.k === 'laid') { s = 'hit'; h = this.tool === 'flex' ? 'Pfanne aufnehmen und Nase ausschleifen' : 'Pfanne aufnehmen'; }
    else if (t?.k === 'measure') { s = 'hit'; h = `${t.m.label} messen`; }
    else if (t?.k === 'board') { s = 'hit'; h = `Bautafel<small>${st.plan.done ? 'Klick öffnet den Bauplan' : 'Klick: Bauplan zeichnen'}</small>`; }
    else if (t?.k === 'cabinet') { s = 'hit'; h = 'Zählerschrank<small>Klick öffnet ihn</small>'; }
    else if (t?.k === 'cab') { s = t.err ? 'err' : 'hit'; h = t.err ? `<span class="err">${t.err}</span>` : t.text; }
    else if (this.cab) h = this.cab.k === 'lead' ? 'Ziel auf das Kabel am anderen Modul<small>Rechtsklick lässt los</small>' : `Ziel auf eine ${this.cab.pol === '+' ? 'Plus' : 'Minus'}buchse unten am Wechselrichter<small>Rechtsklick lässt los</small>`;
    else if (t?.k === 'spot') { [s, h] = this.spotLabel(t.s); }
    else if (t?.k === 'info') h = `${t.text}${st.site.lifts[t.side].built < LIFT_READY ? `<small>Als Nächstes: ${LIFT_STEPS[st.site.lifts[t.side].built]}</small>` : ''}`;
    else if (this.tool === 'flex') { if (st.hand) { s = 'hit'; h = 'Klick: Nase ausschleifen'; } else h = st.laid.length ? 'Ziel auf eine abgelegte Dachpfanne.' : 'Nimm erst eine Dachpfanne heraus.'; }
    else if (this.tool === 'tile') h = 'Klick: Ersatzpfanne in die Hand nehmen';
    const c = this.player!.climbs(st), extra: string[] = [];
    if (mode.touch) { /* dafür gibt es die gelbe Taste */ } else if (c) extra.push(`${key('E')} ${c.label}`); else if (this.nearBoard()) extra.push(`${key('E')} Bauplan öffnen`); else if (this.nearCabinet() && t?.k !== 'cabinet') extra.push(`${key('E')} Zählerschrank und Wechselrichter`);
    this.hud.aimAt(s, `${h}${extra.length ? `<div style="margin-top:6px">${extra.join(' &nbsp; ')}</div>` : ''}`);
  }
  private plannedAt(h: RoofHit): boolean { const g = this.game!, sp = g.st.plan.sides[h.side]; if (!sp) return false; const f = roofOf(g.h); return lines(g.h, h.side, sp).some((l) => l.row === h.r && rafters(g.h, h.side, false).some((u) => u > l.u0 && u < l.u1 && Math.floor((u + f.half) / f.cw) === h.c)); }

  /** Die Stelle am Aufzug, an der es weitergeht, mit dem Text für das Schild darüber */
  private todoSpot(): { s: Spot; text: string } | null {
    const g = this.game!, st = g.st, p = this.player!; if (p.roof) return null;
    const find = (k: string, text: string) => { const s = this.spotCache.find((x) => x.key === k); return s ? { s, text } : null; };
    const near = this.side(), up = this.isUp(near), l = st.site.lifts[near], open = (x: Side) => liftShown(st, x) && st.site.lifts[x].built < LIFT_READY;
    const held = !!st.site.carry || g.count('module') > 0 || g.count('rail') > 0, side = open(near) ? near : held ? undefined : g.h.sides.find(open);
    if (side) {
      const n = st.site.lifts[side].built, step = `${n + 1}/${LIFT_READY} `;
      if (n === LIFT_READY - 1) return st.site.lifts[side].dir ? null : find(`switch:${side}:${this.isUp(side)}`, step + LIFT_STEPS[n]);
      // Der Aufzugkopf geht nur von oben, also zuerst die Leiter im Gerüst zeigen
      const k = n === 3 && !this.isUp(side) ? Object.values(st.parts).find((x) => x.item === 'hatch' && x.side === side && Math.abs(x.p[1] + 0.045 - 2 - p.pos[1]) < 0.95) : undefined;
      // Steht man schon an der Leiter, reicht der Hinweis an der Zielmarke
      if (k && p.climbs(st)?.ladder) return null;
      if (k) { const [x, y, z] = k.p; return { s: { key: 'climb', kind: 'build', side, n, up: false, box: { min: [x - 0.7, y - 1.9, z - 0.3], max: [x + 0.7, y - 0.3, z + 0.3] } }, text: `${step}Hier hochsteigen` }; }
      return find(`build:${side}`, step + LIFT_STEPS[n]);
    }
    if (up || !liftShown(st, near) || l.built < LIFT_READY || l.dir) return null;
    const call = find(`switch:${near}:false`, l.at > 0 ? 'Schlitten holen' : 'Hochschicken');
    if (held) return l.at > 0 || loadOf(l.load) >= 1 ? call : find(`sled:${near}`, 'Hier ablegen');
    return l.at > 0 && isEmpty(l.load) && isEmpty(l.top) && this.haul() ? call : null;
  }
  /** Nächster Handgriff beim Aufstellen des Aufzugs */
  private liftStep(side: Side, on = ''): string {
    const n = this.game!.st.site.lifts[side].built, up = this.player!.roof || this.isUp(side), head = `Aufzug aufstellen${on}, Schritt ${n + 1} von ${LIFT_READY}: ${LIFT_STEPS[n]}. `;
    if (n === LIFT_READY - 1) return `${head}Klick auf den gelben Schaltkasten am Aufzug.`;
    if (n === 3) return `${head}${up ? '' : 'Das geht nur von oben: Steig an der grün markierten Stelle im Gerüst die Leiter hoch.'}${up ? 'Klick auf die grün markierte Stelle neben dir.' : ''}`;
    return `${head}${up ? 'Steig hinunter. ' : ''}Klick auf die grün markierte Stelle.`;
  }

  private spotLabel(s: Spot): ['' | 'hit' | 'err', string] {
    const g = this.game!, st = g.st, l = st.site.lifts[s.side], c = st.site.carry, n = s.item ? ITEMS[s.item].name : '', crate = !!s.item && CRATED.includes(s.item), full = Math.round(loadOf(l.load) * 100);
    const held = c ? `Kiste ${ITEMS[c.item].name}` : (['module', 'rail'] as Item[]).filter((i) => st.belt[i]).map((i) => ITEMS[i].name)[0];
    const back = '<small>Rechtsklick legt zurück</small>';
    switch (s.kind) {
      case 'stock':
        if (c) return ['hit', `${held} zurückstellen`];
        if (!s.n) { const w = g.where(s.item!); return ['', `${n}: hier ist nichts mehr<small>${w.stock + w.load + w.top + w.belt ? (w.belt ? 'Du hast noch welche dabei.' : g.whereText(s.item!)) : 'Klick bestellt eine Nachlieferung, das kostet Punkte'}</small>`]; }
        return ['hit', `${crate ? 'Kiste ' : ''}${n}: ${s.n} Stück<small>${crate ? 'Klick nimmt die ganze Kiste' : `Klick nimmt ${Math.min(ITEMS[s.item!].pack, s.n)}`}</small>${g.count(s.item!) ? back : ''}`];
      case 'build': return ['hit', LIFT_STEPS[s.n]];
      case 'switch': return l.dir ? ['', 'Der Schlitten fährt'] : ['hit', `${l.built < LIFT_READY ? 'Probefahrt: ' : ''}Schlitten ${l.at < 0.5 ? 'hochfahren' : 'nach unten schicken'}<small>${isEmpty(l.load) ? 'leer' : `${full} % beladen`}</small>`];
      case 'sled':
        if (!s.up && held) return ['hit', `${held} auf den Schlitten legen<small>${full} % beladen</small>`];
        if (!s.item) return ['', `Schlitten, ${isEmpty(l.load) ? 'leer' : `${full} % beladen`}${!s.up && !isEmpty(l.load) ? '<small>Rechtsklick räumt alles zurück ins Lager</small>' : s.up && held ? '<small>Rechtsklick legt dein Material darauf</small>' : ''}`];
        return ['hit', `${crate ? 'Kiste ' : ''}${n}: ${s.n} Stück<small>${s.up ? (crate ? 'Klick füllt deinen Gürtel' : 'Klick nimmt es in die Hand') : 'Klick nimmt es wieder herunter'}</small>`];
      default:
        if (s.item) return ['hit', `${crate ? 'Kiste ' : ''}${n}: ${s.n} Stück<small>${crate ? 'Klick füllt deinen Gürtel' : 'Klick nimmt es in die Hand'}</small>`];
        return ['hit', `Ladebühne<small>Klick stellt Ladung vom Schlitten hier ab, gedrückt halten macht weiter${isEmpty(l.top) ? '' : '. Rechtsklick lädt alles auf den Schlitten'}</small>`];
    }
  }
  private useSpot(s: Spot): void {
    const g = this.game!, r = g.useSpot(s), i = s.item; this.say(r);
    // Genommenes Material gleich in die Hand
    if (r.ok && i && g.count(i)) { const b = BELTS[this.gw], t = b.includes(i) ? i : b.find((x) => USES[x] === i); if (t) this.setTool(t); }
    if (r.ok && s.kind === 'top' && !i) this.hold = { t: 0, spot: s };
  }

  // --- Handeln ---
  private primaryDown(): void {
    const g = this.game!, st = g.st, t = this.target; this.aim(); this.kick = 1; this.hud.closeBag();
    if (this.target?.k === 'lay') { this.layDown(this.target.hit); return; }
    if (this.target?.k === 'spot') { this.useSpot(this.target.s); return; }
    if (this.target?.k === 'board') { this.planner(); return; }
    if (this.target?.k === 'cabinet') { this.cabinet(); return; }
    if (this.target?.k === 'cab') { const c = this.target; if (c.err) this.say({ ok: false, msg: c.err, sound: 'no' }); else { c.run(); this.target = null; } return; }
    if (this.tool === 'flex') { this.startFlex(); return; }
    if (this.tool === 'tile') { this.say(g.spareTile()); return; }
    if (!t || t.k === 'info') { this.sfx.play('no'); return; }
    if (t.k === 'measure') this.say(g.measure(t.m.key));
    else if (t.k === 'tile') this.say(g.takeTile(t.hit.side, t.hit.c, t.hit.r));
    else if (t.k === 'laid') this.say(g.pickLaid(t.t.id));
    else if (t.k === 'open') this.say(g.insertTile(t.hit.side, t.hit.c, t.hit.r));
    else if (t.k === 'part') { if (this.gw === 'abbau' && this.tool === 'hand') this.say(g.remove(t.p)); else if (this.tool === 'driver' || this.tool === 'wrench') { const why = this.tool === 'wrench' && g.torqueBlock(t.p); if (why) this.say({ ok: false, msg: why, sound: 'no' }); else this.hold = { t: 0, p: t.p }; } }
    else if (t.k === 'slot') {
      const s = t.s;
      if (s.err) { this.say({ ok: false, msg: s.err, sound: 'no' }); return; }
      if (s.item === 'sign') { const r = g.release(s.side!, s); this.say(r.r); if (r.issues.length) { this.markIssues(r.issues.flatMap((i) => (i.p ? [i.p] : []))); this.issueSheet(r.issues.map((i) => i.text), s.side!); } else this.markIssues([]); return; }
      if (s.item === 'shim') { this.say(g.addShim(s.key, 1)); return; }
      if (['hole', 'bracket'].includes(s.item)) { this.hold = { t: 0, s }; return; }
      if (s.item === 'screw' || s.item === 'tbolt') { const r = g.place(s); if (!r.ok) { this.say(r); return; } this.sfx.play(r.sound); this.hold = { t: 0, p: st.parts[s.key] }; return; }
      this.say(g.place(s));
    }
  }
  private primaryHold(dt: number): void {
    const h = this.hold, g = this.game!; if (!h) return; h.t += dt;
    if (h.spot) { if (h.t > 0.45) { this.hold = null; this.useSpot(h.spot); } return; }
    if (h.p) {
      if (h.p.item === 'screw') { if (g.drive(h.p, dt)) this.sfx.loop('drill', true); else { this.sfx.loop('drill', false); if (!h.warned) { h.warned = true; this.sfx.play('click'); if (!screwInRafter(g.h, g.st, h.p)) this.hud.toast('Die Schraube findet kaum Halt im Holz.', 'bad'); } } }
      else { const [a] = torqueRange(h.p.item), b = h.p.nm ?? 0; g.torque(h.p, dt); this.sfx.loop('ratchet', true); if (b < a + 0.6 && h.p.nm! >= a + 0.6) this.sfx.play('torque'); }
      return;
    }
    const s = h.s!, need = { hole: 1.2, bracket: 1.4 }[s.item as 'hole'] ?? 1;
    this.sfx.loop('hammer', s.item === 'hole' || s.item === 'bracket');
    if (h.t >= need) { this.hold = null; this.sfx.loop('hammer', false); this.say(g.place(s)); }
  }
  private primaryUp(): void {
    const h = this.hold; this.hold = null; this.sfx.loop('hammer', false); this.sfx.loop('drill', false); this.sfx.loop('ratchet', false);
    if (!h || !this.game) return;
    if (h.p && h.p.item !== 'screw') { const [a, b] = torqueRange(h.p.item), n = h.p.nm ?? 0; this.hud.toast(`${de(n, 0)} Nm${n < a ? ', noch zu locker' : n > b + (h.p.item === 'tbolt' ? 2 : 1.5) ? ', überdreht. Mit Rechtsklick lösen' : ', passt'}`, n < a || n > b + 2 ? 'bad' : 'good');
      // Überdreht: Schlüssel in der Hand behalten, zum Lösen
      if (h.p.item !== 'tbolt') { this.step = moduleStep(this.game.h, this.game.st); this.follow(clampTight(h.p) && n <= b + 1.5); } }
  }
  private secondary(): void {
    const g = this.game!, st = g.st, [o, d] = this.ray();
    if (this.target?.k === 'spot') { this.say(g.clearSpot(this.target.s)); return; }
    if (this.cab) { this.cab = null; this.hud.toast('Kabel losgelassen'); return; }
    if (WIRING.includes(this.tool) && !this.player!.roof && this.gw !== 'abbau') { const q = pick(Object.entries(st.el.dc).map(([end, x]): Slot => { const a = portPos(g.h, st, x); return { key: end, item: 'dc', p: a, q: [0, 0, 0, 1], a, b: a, r: 0.055 }; }), o, d); if (q) { this.say(electric.undc(g, q.key)); return; } }
    if (this.tool === 'shim' && this.target?.k === 'slot') { this.say(g.addShim(this.target.s.key, -1)); return; }
    let allow: Item[] = BELTS[this.gw].flatMap((i) => (USES[i] ? [i, USES[i]!] : [i]));
    if (this.tool === 'driver') allow = ['screw']; else if (this.tool === 'wrench') allow = ['tbolt', 'endc', 'midc']; else if (this.tool === 'cable' || this.tool === 'dc' || (this.tool === 'hand' && this.gw === 'module')) allow = JOINED;
    else if (ITEMS[this.tool].tool !== true) allow = [this.tool]; else if (this.gw === 'abbau') allow = SCAFFOLD; else if (this.tool === 'hand') allow = [...allow, 'vent', ...JOINED];
    const l = Object.values(st.parts).filter((p) => allow.includes(p.item) && (p.item !== 'screw' || st.tiles[p.key.split(':').slice(1, 4).join(':')]?.out));
    const p = pick(l, o, d, REACH, p0(this.tool)); if (!p) { this.hud.toast('Hier ist nichts zum Ausbauen in Reichweite.'); return; }
    this.say(g.remove(p));
  }
  private issueSheet(l: string[], side: Side): void {
    const g = this.game!, s = el('div', 'sheet rep'), u = el('ul', 'iss'), b = el('div', 'tabs'), faults = scaffoldFaults(g.h, side, g.st.plan.sides[side]!), short = faults.filter((q) => q.add);
    s.append(el('h2', '', 'Kontrollgang: keine Freigabe'), el('p', '', 'Diese Mängel musst du beheben. Die Stellen sind rot markiert.'));
    for (const t of l) u.append(el('li', '', t));
    s.append(u);
    if (short.length) { s.append(el('p', '', 'Das Gerüst muss über die ganze Traufe reichen. Du musst es nicht abreißen: Bau am Ende ein kurzes Ausgleichsfeld an und setz dort die neuen Teile.')); b.append(btn(extendLabel(side, short), () => { this.say(g.extendScaffold(side)); this.markIssues([]); this.save(); this.closeModal(); }, 'main')); }
    else if (faults.length) s.append(el('p', '', `Der Fehler steckt im Bauplan, kein weiteres Teil behebt ihn. An der Bautafel ${BOARD_AT} kannst du das Gerüst abräumen und neu planen.`));
    b.append(btn('Zurück ans Gerüst', () => this.closeModal(), short.length ? '' : 'main')); s.append(b); this.open(s);
  }
  private markIssues(ps: V3[]): void { this.issueMarks.clear(); for (const p of ps) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), new THREE.MeshBasicMaterial({ color: '#ff4a36', transparent: true, opacity: 0.8, depthTest: false })); m.position.set(...p); m.renderOrder = 8; this.issueMarks.add(m); } }

  private startFlex(): void {
    const g = this.game!, t = this.target;
    if (!g.st.hand && t?.k === 'laid') this.say(g.pickLaid(t.t.id));
    const h = g.st.hand; this.flexDone = false;
    if (!h) { this.hud.toast(g.st.laid.length ? 'Ziel auf eine abgelegte Dachpfanne.' : 'Nimm erst mit den Händen (1) eine Dachpfanne heraus.', 'bad'); return; }
    const n = this.nearHook(); this.flexArm = null;
    if (n) { const k = hookPos(n); this.flexArm = g.nextArm(n.p[0], k.r * roofOf(g.h).cl, k.side)?.arm ?? null; }
    if (!g.st.ppe) { g.st.stats.noPpe++; this.hud.toast('Du flext ohne Schutzausrüstung! (H legt sie an)', 'bad'); }
    if (this.flexArm !== null) h.chalk = this.flexArm;
    this.flex!.start(g, this.flexArm); this.sfx.loop('flex', true); this.down = false;
  }
  private flexHint(i: FlexInfo): string {
    if (this.flexArm === null) return `Hier ist kein Haken, an dem du Maß nehmen kannst. ${mode.touch ? 'Leg die Flex weg' : `Beende mit ${key('E')}`} und stell dich an einen gesetzten Haken, dann ist der Bereich gelb markiert.`;
    if (i.done >= 0.9) return mode.touch ? 'Fertig. Leg die Flex weg.' : `Fertig. ${key('E')} oder Rechtsklick legt die Flex weg.`;
    if (i.off) return `${i.cutting ? '<b style="color:var(--bad)">Nicht hier schleifen.</b> ' : ''}Weiter nach ${i.off > 0 ? 'rechts' : 'links'} zum gelben Bereich.`;
    if (mode.touch) return 'Das Gelbe muss weg. Schleifen gedrückt halten und mit dem anderen Daumen langsam darüberziehen.';
    return 'Das Gelbe muss weg. Taste halten und langsam darüberziehen.';
  }
  private flexDone = false;
  private stopFlex(): void {
    if (!this.flex?.active) return;
    this.flex.stop(); this.sfx.loop('flex', false); this.sfx.loop('grind', false); this.dirty = true;
    // Ausschnitt fertig: Flex weglegen, dabei dreht sich die Pfanne zurück und lässt sich gleich einsetzen
    if (this.flexDone) this.setTool('hand');
  }

  // --- Darstellung ---
  private refresh(): void {
    const g = this.game!; this.slotCache.clear(); this.pr!.sync(g.st.parts, g.st.lines); this.world!.sync(g.st); this.yard!.sync(g.st); this.board!.sync(g.st); this.syncCables(); this.step = g.st.plan.done ? moduleStep(g.h, g.st) : null; if (!this.hold) this.follow(); this.spotCache = spots(g.h, g.st); this.countNeed(); this.player!.refresh(g.st); this.drawOverlay(); this.dirty = false;
    const ph = phaseOf(g.h, g.st);
    if (ph !== this.lastPhase) { const fwd = PHASES.indexOf(ph) > PHASES.indexOf(this.lastPhase); if (fwd) { this.hud.toast({ plan: 'Aufmaß fertig. Zeichne jetzt an der Bautafel den Bauplan.', geruest: 'Der Plan steht. Jetzt das Gerüst.', haken: 'Weiter mit den Dachhaken.', schienen: 'Alle Haken sitzen. Weiter mit den Schienen.', module: 'Die Unterkonstruktion steht. Jetzt die Module, eins nach dem anderen.', elektrik: 'Alle Module liegen. Weiter mit der Durchgangspfanne und den Strangkabeln.', abbau: 'Die Anlage läuft. Jetzt das Gerüst abbauen.', abnahme: 'Alles fertig. Mit N startest du die Abnahme.', mass: '' }[ph], 'good'); this.setGw(ph); } else if (this.gw === this.lastPhase) this.setGw(ph); this.lastPhase = ph; this.save(); }
  }
  private countNeed(): void {
    const g = this.game!, st = g.st; this.need.clear(); if (!st.plan.done) return;
    for (const [i, n] of billOfMaterials(g.h, st.plan)) this.need.set(i, n - parts(st, i).length);
    if ((this.need.get('hook') ?? 0) > 0) this.need.set('shim', 1);
  }
  private drawOverlay(): void {
    const g = this.game!, st = g.st; this.ov.clear(); this.ov.visible = this.overlay && !this.menuEl; if (!st.plan.done) return;
    const pts: number[] = [], hp: number[] = [], fine: number[] = [], L = (a: V3, b: V3, t = pts) => t.push(...a, ...b);
    const mk: number[] = [];
    // Abgelegte Pfannen umranden, sonst gehen sie auf dem Dach unter
    for (const t of st.laid) if (t.side) { const c = [[-0.16, -0.18], [0.16, -0.18], [0.16, 0.24], [-0.16, 0.24]].map(([a, b]) => toWorld(g.h, t.side!, t.u + a, t.v + b, 0.24)); c.forEach((x, i) => L(x, c[(i + 1) % 4], mk)); }
    for (const side of g.h.sides) {
      const sp = st.plan.sides[side]; if (!sp) continue; const W = (u: number, v: number, n = 0.13) => toWorld(g.h, side, u, v, n);
      if (this.gw !== 'elektrik' && this.gw !== 'abbau' && this.gw !== 'abnahme') for (const c of cells(sp)) { if (st.parts[`module:${side}:${c.r}.${c.c}`]) continue; const t = this.gw === 'module' && this.step?.keys.includes(`module:${side}:${c.r}.${c.c}`) ? hp : pts; L(W(c.u0, c.v0), W(c.u1, c.v0), t); L(W(c.u1, c.v0), W(c.u1, c.v1), t); L(W(c.u1, c.v1), W(c.u0, c.v1), t); L(W(c.u0, c.v1), W(c.u0, c.v0), t); }
      if (this.gw === 'haken' || this.gw === 'geruest') { const f = roofOf(g.h); for (const l of lines(g.h, side, sp)) rafters(g.h, side, false).forEach((u, ri) => { if (!hookFits(g.h, l, u) || sp.noHook.includes(`${l.r * 2 + l.k}:${ri}`)) return; if (parts(st, 'hook', side).some((h) => hookPos(h).r === l.row && Math.abs(h.p[0] - u) < 0.3)) return; const v = (l.row + 0.5) * f.cl; for (const s of [-1, 1]) L(W(u - 0.09, v - 0.09 * s, 0.14), W(u + 0.09, v + 0.09 * s, 0.14), hp); }); }
    }
    // Klemmen und Kabel, die als Nächstes dran sind
    const box = (side: Side, p: V3, n: number) => { const w = fromWorld(g.h, side, p), c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => toWorld(g.h, side, w.u + a * n, w.v + b * n, w.n + 0.02)); c.forEach((x, i) => L(x, c[(i + 1) % 4], fine)); };
    const s0 = this.gw === 'module' ? this.step : null;
    if (s0 && s0.item !== 'module') for (const k of s0.keys) {
      if (s0.item === 'plug' || s0.item === 'cable') { const i = +k.split(':')[2]; for (const l of openLeads(g.h, st)) if (l.side === s0.side && ((l.i === i && l.pol === '+') || (l.i === i + 1 && l.pol === '-'))) box(l.side, l.p, 0.075); }
      else { const p = st.parts[k] ?? this.slotsOf(s0.item).find((x) => x.key === k); if (p) box(s0.side, p.p, 0.06); }
    }
    // Elektrik: die Stellen umranden, an denen der nächste Schritt passiert
    const es = this.gw === 'elektrik' ? this.elecStep() : null, half = { dc: 0.1, bracket: 0.24, inverter: 0.3, label: 0.04 }[es?.mat as 'dc'];
    if (es && half) for (const s of slots(g.h, st, es.mat)) {
      if (s.err) continue;
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): V3 => { if (es.mat !== 'dc') return [s.p[0] + 0.03, s.p[1] + a * half, s.p[2] + b * half]; const w = fromWorld(g.h, s.side!, s.p); return toWorld(g.h, s.side!, w.u + a * half, w.v + b * half, w.n + 0.02); });
      c.forEach((x, i) => L(x, c[(i + 1) % 4], es.mat === 'dc' || es.mat === 'label' ? fine : hp));
    }
    if (this.gw === 'elektrik' && !es && !st.power) { const e = eDist(g.h, st).cab, c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): V3 => [e[0] + 0.25, e[1] + a * 0.5, e[2] + b * 0.33]); c.forEach((x, i) => L(x, c[(i + 1) % 4], hp)); }
    if (es?.tool === 'hand') for (const side of g.h.sides) for (const pol of ['+', '-'] as Pol[]) if (st.parts[`dc:${side}:${pol}`] && !st.el.dc[`${side}${pol}`]) { const p = cableEnd(g.h, st, side, pol), c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): V3 => [p[0] + 0.03, p[1] + a * 0.05, p[2] + b * 0.035]); c.forEach((x, i) => L(x, c[(i + 1) % 4], fine)); }
    if (this.gw === 'geruest' && !st.released) for (const sc of scaffolds(g.h, st)) { const s = sc.side === 'S' ? 1 : -1; for (const d of [sc.inner, sc.outer]) for (let b = 0; b < sc.bays; b++) L([sc.x[b], groundY(g.h, sc.x[b]) + 0.03, s * d], [sc.x[b + 1], groundY(g.h, sc.x[b + 1]) + 0.03, s * d]); for (const x of sc.x) L([x, groundY(g.h, x) + 0.03, s * sc.inner], [x, groundY(g.h, x) + 0.03, s * sc.outer]); }
    const add = (a: number[], c: string) => { if (!a.length) return; const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); const m = new THREE.LineSegments(q, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.95 })); this.ov.add(m); };
    add(pts, '#ffd45e');
    const strip = (a: number[], c: string, w = 0.016) => {
      if (!a.length) return; const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, w, w), new THREE.MeshBasicMaterial({ color: c }), a.length / 6), A = new THREE.Vector3(), B = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), M = new THREE.Matrix4();
      for (let i = 0; i < a.length / 6; i++) { A.fromArray(a, i * 6); B.fromArray(a, i * 6 + 3); const d = B.clone().sub(A), n = d.length(); m.setMatrixAt(i, M.compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(X, d.normalize()), new THREE.Vector3(n, 1, 1))); }
      m.frustumCulled = false; this.ov.add(m);
    };
    strip(hp, '#3dff8f'); strip(fine, '#3dff8f', 0.006); strip(mk, '#ffffff');
  }
  private mpMarks: THREE.Group | null = null;
  private measureMarks(): void {
    const g = this.game!, need = this.gw === 'mass';
    if (this.mpMarks) { this.mpMarks.removeFromParent(); this.mpMarks = null; }
    if (!need) return;
    this.mpMarks = new THREE.Group();
    for (const m of measurePoints(g.h)) if (!g.st.measured.includes(m.key)) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), new THREE.MeshBasicMaterial({ color: '#ff4a36', depthTest: false, transparent: true, opacity: 0.85 })); s.position.set(...m.p); s.renderOrder = 7; const r = 0.75 + Math.hypot(m.p[0] - this.player!.pos[0], m.p[2] - this.player!.pos[2]) * 0.06; s.scale.setScalar(r); this.mpMarks.add(s); }
    this.world!.scene.add(this.mpMarks);
  }
  private viewModel(dt: number): void {
    const st = this.game!.st, c = st.site.carry, k = st.hand ? 'tile' : c ? `kiste:${c.item}` : ITEMS[this.tool].tool || this.game!.count(this.tool) ? this.tool : 'hand';
    if (this.vmKey !== k) {
      this.vmKey = k; for (const c of [...this.vm.children]) this.vm.remove(c); this.held = null;
      if (st.hand) { const m = this.world!.tileMat.clone(); m.color.set(this.game!.h.tile); this.held = new THREE.Mesh(this.world!.heldTileGeo(), m); const gr = new THREE.Group(); this.held.position.set(0, -0.2, 0); gr.add(this.held); this.vm.add(gr); this.flipA = this.tool === 'flex' ? Math.PI : 0; }
      else if (c) { const m = this.yard!.crate(c.item), gr = new THREE.Group(); m.castShadow = false; m.scale.setScalar(0.62); m.position.set(-0.28, -0.12, -0.1); gr.rotation.set(0.35, 0, 0); gr.add(m); this.vm.add(gr); return; }
      else {
        const t = toolGeo(k as Item); let mesh: THREE.Mesh;
        if (t) { mesh = new THREE.Mesh(t.build(), vmMat); mesh.rotation.set(0.12, 0.16, 0); if (this.tool === 'meter' || this.tool === 'level' || this.tool === 'sign') mesh.rotation.set(0.1, 0.25, 0); }
        else { const s = shapeOf(itemGeo(k as Item), this.game!.h.tile); mesh = new THREE.Mesh(s.make(), s.mat); mesh.geometry.computeBoundingSphere(); const r = mesh.geometry.boundingSphere!; const f = Math.min(1, 0.17 / r.radius); mesh.scale.setScalar(f); mesh.position.copy(r.center).multiplyScalar(-f); const gr = new THREE.Group(); gr.rotation.set(0.35, -0.6, 0.15); gr.add(mesh); this.vm.add(gr); return; }
        this.vm.add(mesh);
      }
    }
    if (this.held && st.hand) { const t = this.tool === 'flex' ? Math.PI : 0; this.flipA += (t - this.flipA) * Math.min(1, dt * 9); const gr = this.held.parent!; gr.position.set(-0.17, 0.05, -0.12); gr.rotation.set(-0.65, this.flipA + 0.12, 0); }
    this.kick = Math.max(0, this.kick - dt * 5); const w = this.hold ? 0.002 : 0;
    this.vm.position.set(this.vmX + Math.sin(this.bob) * 0.006 + (Math.random() - 0.5) * w, -0.19 + Math.abs(Math.cos(this.bob)) * 0.006 + (Math.random() - 0.5) * w, -0.42 - Math.sin(this.kick * Math.PI) * 0.05);
  }
  private coach(): string {
    const g = this.game!, st = g.st, ph = phaseOf(g.h, st);
    if (this.gw !== ph && this.gw !== 'abbau') return 'Du arbeitest gerade an einem anderen Gewerk.';
    const haul = this.haul(); if (haul) return haul;
    switch (this.gw) {
      case 'mass': return 'Geh ums Haus und klick die roten Messpunkte mit dem Laser-Maßband an.';
      case 'plan': return `Geh zur grün umrandeten Bautafel ${BOARD_AT} und klick sie an. Dort legst du Module, Haken und Gerüst fest.`;
      case 'geruest': {
        const q = st.plan.done && !st.released ? planFaults(g.h, st.plan)[0] : undefined;
        if (q) return `${q.text}. Das behebst du im Bauplan an der Bautafel ${BOARD_AT}.`;
        if (tasks(g.h, st, 'geruest').slice(0, -1).every((t) => t.have >= t.need)) return `Alle Teile sitzen. Wähl mit ${key('X')} das Freigabeschild und mach den Kontrollgang.`;
        const i = this.nextTool(), m = i && (i === 'hammer' ? 'ring' : i);
        if (m && !ITEMS[m].tool && g.count(m) < 1) return this.fetch(m);
        return `Die gelben Linien am Boden zeigen den geplanten Stand. ${key('X')} wählt das nächste Teil.`;
      }
      case 'haken': {
        if (!this.player!.roof) return st.released ? 'Steig über den Durchstieg aufs Gerüst und mit E aufs Dach.' : 'Das Gerüst braucht eine gültige Freigabe.';
        const n = this.nearHook(), t = this.nextHookTool();
        if (t === 'hook') return st.hand ? 'Haken wählen und in die offene Stelle setzen. Die Pfanne legst du dabei daneben ab.' : 'Haken in die offene Stelle auf den Sparren setzen.';
        if (t === 'shim') return 'Zu wenig Luft: Haken mit Plättchen unterfüttern.';
        if (t === 'driver') return 'Zwei Schrauben setzen, eine oben und eine unten.';
        if (t === 'tile') return 'Hier liegt keine Pfanne mehr bereit. Nimm eine Ersatzpfanne.';
        if (t === 'flex') return !st.hand ? 'Flex wählen und auf die abgelegte Pfanne klicken.' : this.tool === 'flex' ? 'Klick, um die Nase auszuschleifen. Der Bereich, der weg muss, ist gelb markiert.' : 'Flex wählen. Die Pfanne dreht sich dabei von selbst um.';
        if (n) return st.hand ? 'Auf die offene Stelle klicken, um die Pfanne einzusetzen.' : 'Die ausgeschliffene Pfanne aufnehmen und einsetzen.';
        return st.hand ? 'Klick legt die Pfanne ab.' : 'Nimm an einem grünen Kreuz die Dachpfanne heraus.';
      }
      case 'schienen': return 'Schienen von unten nach oben auf die Haken legen, ausrichten, dann festziehen.';
      case 'module': {
        if (this.cab) return 'Du hältst das Kabel. Klick jetzt auf das Kabel des Nachbarmoduls.';
        const s = this.step; if (!s) return 'Alle Module liegen.';
        return `${!ITEMS[s.item].tool && g.count(s.item) < 1 ? `${this.fetch(s.item)} ` : this.tool === toolFor(s.item) ? '' : `${key('X')} wählt: ${ITEMS[toolFor(s.item)!].name}. `}${s.text}${g.h.sides.length > 1 ? ` (${g.h.sideNames[s.side]})` : ''}`;
      }
      case 'elektrik': return this.elecCoach();
      case 'abbau': {
        const s = st.power ? g.h.sides.find((x) => liftShown(st, x) && (!isEmpty(st.site.lifts[x].top) || !isEmpty(st.site.lifts[x].load) || st.site.lifts[x].at > 0)) : undefined, l = s && st.site.lifts[s], on = s && g.h.sides.length > 1 ? ` (${g.h.sideNames[s]})` : '';
        if (l?.dir) return 'Der Schlitten ist unterwegs.';
        if (l && !isEmpty(l.top)) return l.at < 1 ? (isEmpty(l.load) ? `Oben liegt noch Restmaterial${on}. Ruf den Schlitten hoch.` : `Räum erst den Schlitten aus${on}: Rechtsklick darauf.`) : loadOf(l.load) >= 1 ? `Schick den vollen Schlitten hinunter${on}.` : `Restmaterial muss hinunter${on}: Rechtsklick auf die Ladebühne lädt es auf den Schlitten.`;
        if (l) return l.at > 0 ? `Schick den Schlitten nach unten${on}, dann räumst du ihn aus.` : `Räum den Schlitten aus${on}: Rechtsklick darauf legt alles ins Lager.`;
        return st.power ? 'Von oben nach unten abbauen. Die Anker erst lösen, wenn darüber nichts mehr steht.' : 'Das Gerüst wird noch gebraucht, bis die Anlage läuft.';
      }
      default: return `Mit ${key('N')} startest du die Abnahme.`;
    }
  }
  /** Fehlt oben noch Material für diesen Abschnitt, geht das vor */
  private haul(): string | null {
    const g = this.game!, st = g.st, l = HAUL[this.gw]; if (st.site.carry) return this.fetch(st.site.carry.item);
    if (!l || st.hand || !st.released) return null;
    const miss = l.filter((i) => (this.need.get(i) ?? 0) > 0 && !g.count(i) && !g.where(i).top);
    if (miss.length) return this.fetch(miss[0], miss.slice(1));
    // Modul oder Schiene noch unten in der Hand
    if (!this.player!.roof && !this.isUp() && (g.count('module') || g.count('rail'))) return this.fetch(g.count('module') ? 'module' : 'rail');
    // Vor dem Schritt aufs Dach den Gürtel füllen. Die Ersatzpfanne holt man erst nach einem Bruch.
    const top = this.player!.roof ? undefined : l.find((x) => x !== 'tile' && (this.need.get(x) ?? 0) > 0 && !g.count(x) && g.where(x).top);
    if (top) return this.fetch(top);
    const i = this.nextTool(), m = i && (USES[i] ?? i);
    return this.gw !== 'elektrik' && m && l.includes(m) && !g.count(m) && (this.need.get(m) ?? 0) > 0 ? this.fetch(m) : null;
  }
  private side(): Side { const g = this.game!, s: Side = this.player!.pos[2] < 0 ? 'N' : 'S'; return g.st.plan.sides[s] ? s : g.h.sides[0]; }
  private isUp(s = this.side()): boolean { const a = liftGeo(this.game!.h, this.game!.st, s); return !!a && this.player!.pos[1] > a.deck - 0.5; }
  /** Nächster Handgriff, um an ein Material zu kommen, mit Ort */
  private fetch(i: Item, more: Item[] = []): string {
    const g = this.game!, st = g.st, n = ITEMS[i].name, crate = CRATED.includes(i), what = crate ? `die Kiste „${n}“` : `„${n}“`, w = g.where(i);
    if (!UP.includes(i)) return w.stock ? `Hol ${what} im Lager: Klick auf den Stapel. ${key('X')} wählt das Teil.` : `${n} ist aufgebraucht. Klick im Lager auf den leeren Platz, dann kommt Nachschub.`;
    const near = this.side(), has = (s: Side) => { const l = st.site.lifts[s]; return !!l.top[i] || !!l.load[i] || this.spotCache.some((x) => x.kind === 'stock' && x.side === s && x.item === i && x.n > 0); };
    const side = has(near) || st.site.carry ? near : g.h.sides.find(has) ?? near, l = st.site.lifts[side], up = this.player!.roof || this.isUp(side), on = side === near ? '' : ` (${g.h.sideNames[side]})`;
    if (!liftShown(st, side)) return g.whereText(i);
    if (l.built < LIFT_READY) return this.liftStep(side, on);
    const rest = more.filter((x) => !l.load[x]), call = l.dir ? 'Der Schlitten kommt gleich.' : `Hol den Schlitten herunter${on}: Klick auf den gelben Schaltkasten.`;
    if (st.site.carry || (!up && g.count(i) && !crate)) return l.at > 0 ? call : `Leg ${what} auf den Schlitten${on}: Klick darauf.`;
    if (l.top[i]) return `${up ? '' : 'Steig aufs Gerüst. '}${crate ? 'Füll deinen Gürtel' : `Nimm ${what}`} an der Ladebühne neben dem Aufzug${on}.`;
    if (l.load[i]) return l.dir ? 'Der Schlitten ist unterwegs. Steig inzwischen aufs Gerüst.' : l.at > 0.5 ? `${up ? '' : 'Steig aufs Gerüst. '}Nimm ${what} vom Schlitten${on} oder stell die Ladung auf die Ladebühne.` : `${rest.length && loadOf(l.load) < 1 ? `Lade noch dazu: ${rest.map((x) => ITEMS[x].name).join(', ')}. Dann schick` : 'Schick'} den Schlitten hoch${on}: Klick auf den gelben Schaltkasten.`;
    if (!has(side)) return `${n} ist aufgebraucht. Klick im Lager auf den leeren Platz, dann kommt Nachschub.`;
    if (l.at > 0) return call;
    return `${up ? 'Steig hinunter. ' : ''}Bring ${what} vom Lager auf den Schlitten${on}: erst Klick auf den Stapel, dann auf den Schlitten.${more.length ? ` Danach: ${more.map((x) => ITEMS[x].name).join(', ')}.` : ''}`;
  }
  /** Der erste offene Schritt der Elektrik bis zum Zählerschrank: Werkzeug, Material und wie viel davon fehlt */
  private elecStep(): { tool: Item; mat: Item; left: number } | null {
    const l = tasks(this.game!.h, this.game!.st, 'elektrik'), k = l.findIndex((t) => t.have < t.need), tool = NEXT.elektrik![k];
    return tool ? { tool, mat: USES[tool] ?? tool, left: l[k].need - l[k].have } : null;
  }
  private elecCoach(): string {
    const g = this.game!, st = g.st, s = this.elecStep(), roof = this.player!.roof;
    if (!s) {
      if (st.power) return 'Die Anlage ist am Netz.';
      const n = cabinetStep(g.h, st);
      return `${this.nearCabinet() ? 'Klick auf den grün umrandeten Zählerschrank' : `${roof ? 'Steig hinunter. ' : ''}Geh zum Zählerschrank, er hängt grün umrandet an der Giebelwand rechts am Haus`}. Dort: ${n.title} (Schritt ${n.n} von 8).`;
    }
    const c = this.cab;
    if (c?.k === 'end' && st.parts.inverter) return `Du hältst das ${c.pol === '+' ? 'Pluskabel' : 'Minuskabel'}. ${roof ? 'Steig hinunter und klick' : 'Klick'} unten am Wechselrichter auf eine ${c.pol === '+' ? 'rote Plusbuchse' : 'blaue Minusbuchse'}.`;
    if (!ITEMS[s.mat].tool && g.count(s.mat) < 1) {
      // Kleinteile für die späteren Schritte gleich mitnennen, das spart Wege
      const later = tasks(g.h, st, 'elektrik').slice(0, 6).map((t, i) => { const m = USES[NEXT.elektrik![i]] ?? NEXT.elektrik![i]; return { m, n: t.need - t.have - g.count(m) }; }).filter((x) => x.n > 0 && x.m !== s.mat && !ITEMS[x.m].bulk && !ITEMS[x.m].tool);
      const also = UP.includes(s.mat) ? [] : later.filter((x) => !UP.includes(x.m));
      return `${this.fetch(s.mat)}${also.length ? ` Nimm gleich mit: ${also.map((x) => `${x.n} × ${ITEMS[x.m].name}`).join(', ')}.` : ''}`;
    }
    const us = usedSides(g.h, st), side = us.find((x) => (s.mat === 'dc' ? !st.parts[`dc:${x}:+`] || !st.parts[`dc:${x}:-`] : !st.parts[`${s.mat}:${x}`])), on = us.length > 1 && side ? ` (${g.h.sideNames[side]})` : '';
    const pick = this.tool === s.tool ? '' : `${key('X')} wählt: ${ITEMS[s.tool].name}. `, wall = 'an der Giebelwand rechts am Haus';
    switch (s.tool) {
      case 'vent':
        if (!roof) return `Steig aufs Dach${on}. Dort kommt die Durchgangspfanne neben die Module.`;
        return st.hand || Object.values(st.tiles).some((t) => t.out) ? `${pick}Setz die Durchgangspfanne in die offene Stelle.` : `Nimm mit den Händen neben den Modulen eine Pfanne heraus${on}. Dort kommt die Durchgangspfanne hin.`;
      case 'dc': return `${pick}${roof ? '' : 'Steig aufs Dach. '}Klick mit dem Strangkabel auf das grün markierte freie Kabel am ersten und am letzten Modul${on}. Das andere Ende hängt danach am Wechselrichter.`;
      case 'bracket': return `${pick}Bohr den Wandhalter ${wall} fest, linke Maustaste gedrückt halten.`;
      case 'inverter': return `${pick}Häng den Wechselrichter ${wall} in den Wandhalter.`;
      case 'hand': return `${pick}Unter dem Wechselrichter hängen die Strangkabel, grün umrandet. Klick auf eins und dann auf die passende Buchse: Plus ist rot, Minus blau.`;
      default: return `${pick}Klick unter den Buchsen auf die grün umrandeten Stellen.`;
    }
  }
  private gauge(): string | null {
    const g = this.game!, t = this.target, h = this.hold;
    if (h?.p && h.p.item !== 'screw') { const [a, b] = torqueRange(h.p.item), max = h.p.item === 'tbolt' ? 45 : 24, n = h.p.nm ?? 0; return `${de(n, 0)} Nm<div class="bar"><div class="zone" style="left:${(a / max) * 100}%;width:${((b - a) / max) * 100}%"></div><div class="mark" style="left:${Math.min(99, (n / max) * 100)}%"></div></div>`; }
    if (h?.p) return `Einschraubtiefe<div class="bar"><div class="fill" style="width:${(h.p.tight ?? 0) * 100}%"></div></div>`;
    if (h?.s) { const need = { hole: 1.2, bracket: 1.4 }[h.s.item as 'hole'] ?? 1; return `${{ hole: 'Bohren', bracket: 'Festbohren' }[h.s.item as 'hole'] ?? ''}<div class="bar"><div class="fill" style="width:${Math.min(100, (h.t / need) * 100)}%"></div></div>`; }
    if (this.tool === 'level' && t?.k === 'part') { const d = (t.p.adj ?? 0) - (t.p.need ?? 0), ok = spindleOk(t.p); return `${ok ? 'Im Wasser' : d > 0 ? 'zu hoch, herunterdrehen' : 'zu niedrig, hochdrehen'}<div class="tube"><div class="bub" style="left:${Math.max(7, Math.min(93, 50 + d * 420))}%"></div></div><small>Mausrad oder ${key('↑')} ${key('↓')}, mit Umschalt schneller</small>`; }
    if (this.tool === 'cord' && t?.k === 'part') { const v = g.st.lines[t.p.line!] ?? 0; return `Abweichung zur Schnur: ${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} mm<div class="bar"><div class="zone" style="left:43%;width:14%"></div><div class="mark" style="left:${Math.max(1, Math.min(98, 50 + v * 3.4))}%"></div></div>`; }
    return null;
  }
  frame(): void {
    const now = performance.now();
    // Hinter offenen Fenstern reicht eine niedrige Bildrate
    if (this.modal && !this.raining && now - this.last < 160) return;
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    const w = this.world; if (!w) return;
    if (!this.game || this.menuEl) { const a = now / 26000, h = w.h, r = h.D / 2 + 11.5; this.vm.visible = false; this.ov.visible = false; this.pr?.setGhost(null); this.cam.position.set(Math.sin(a) * 6 + 3, 5.4, r); this.cam.lookAt(0, h.wallH * 0.55, 0); w.focus(new THREE.Vector3()); w.tick(dt, this.cam.position); this.renderer.render(w.scene, this.cam); return; }
    const g = this.game, p = this.player!; this.ov.visible = this.overlay;
    if (this.playing()) {
      g.st.time += dt;
      if (this.free && !this.flex!.active) { const e = (x: number) => (Math.abs(x) > 0.72 ? Math.sign(x) * (Math.abs(x) - 0.72) * 3.6 : 0); this.look(e(this.edgeX) * 640 * dt, e(this.edgeY) * 420 * dt); }
      this.turning(dt);
      const K = this.keys, T = this.touch, go = T.pace, dx = go ? T.x : +K.has('KeyD') - +K.has('KeyA'), dz = go ? T.y : +K.has('KeyS') - +K.has('KeyW');
      if (!this.flex!.active) { p.move(g.st, dx, dz, dt, go || (K.has('ShiftLeft') ? 1.7 : 1)); if (dx || dz) this.bob += dt * 8; }
      const k = g.tick(dt); this.sfx.loop('lift', k.moving);
      for (const a of k.arrived) { this.sfx.play('clank'); this.hud.toast(a.ready ? 'Probefahrt geschafft, der Aufzug ist betriebsbereit. Schick ihn wieder herunter und belade ihn.' : a.up ? 'Der Schlitten ist oben.' : 'Der Schlitten ist unten.', a.ready ? 'good' : ''); }
      if (k.moving) this.yard!.move(g.st);
      this.saveT += dt; if (this.saveT > 12) { this.saveT = 0; this.save(); }
    }
    const e = p.eye(); this.cam.position.set(...e); this.cam.rotation.set(p.pitch, p.yaw, 0);
    this.cam.updateMatrixWorld();
    if (this.dirty) this.refresh();
    if (this.flex!.active) {
      const i = this.flex!.update(g, dt, this.down && this.playing()); this.sfx.loop('grind', i.cutting); this.flexDone = i.done >= 0.9;
      this.hud.crossVisible(false); this.vm.visible = false; this.pr!.setGhost(null);
      this.hud.aimAt('', ''); this.hud.showGauge(`<div class="two"><div>Ausschnitt ${this.flexArm === null ? '' : `${Math.round(i.done * 100)} %`}<div class="bar"><div class="fill" style="width:${i.done * 100}%;background:var(--ok)"></div></div></div><div>Belastung der Pfanne<div class="bar"><div class="fill" style="width:${i.stress * 100}%;background:${i.stress > 0.6 ? 'var(--bad)' : 'var(--sun)'}"></div></div></div></div><small>${this.flexHint(i)}</small>`);
      if (i.broken) { this.stopFlex(); this.say(g.breakTile('Die Pfanne ist gebrochen. Ersatz liegt in der Kiste „Ersatzpfanne“.')); }
    } else {
      this.hud.crossVisible(true); this.vm.visible = true;
      if (this.playing()) { if (!this.hold) this.aim(); else if (this.down) this.primaryHold(dt); if (this.turn && this.turn.left <= 0) { this.turn = null; if (!this.needsHold()) { this.primaryDown(); this.primaryUp(); } } }
      this.showCable(); this.cables!.tick(dt); this.hud.showGauge(this.gauge()); this.viewModel(dt);
    }
    this.measureMarks(); if (mode.touch) this.touchState();
    this.hud.update(g, this.gw, this.tool, this.coach());
    w.focus(this.cam.position); w.tick(dt, this.cam.position);
    this.renderer.render(w.scene, this.cam);
  }
}
const vmMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
const p0 = (i: Item): number => (i === 'driver' ? 1.5 : 1);
