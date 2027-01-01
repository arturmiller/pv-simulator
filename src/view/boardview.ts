import * as THREE from 'three';
import { BOARD, boardPos } from '../sim/board';
import { roofOf } from '../sim/geometry';
import { fmtKwp } from '../sim/houses';
import { cells, lines, moduleCount, plannedHooks } from '../sim/plan';
import { scaffoldOf } from '../sim/scaffold';
import type { House, Side, State } from '../sim/types';
import { canvasTex, Geo } from './geo';

const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
const W = 1020, H = 690;

/** Die Bautafel im Gelände. Der fertige Bauplan ist darauf gezeichnet. */
export class BoardView {
  readonly group = new THREE.Group();
  private face = new THREE.MeshStandardMaterial({ roughness: 0.8, emissive: '#ffffff', emissiveIntensity: 0.45 });
  private frame: THREE.LineSegments; private key = '';
  constructor(private h: House) {
    const { w, h: bh, mid } = BOARD, top = mid + bh / 2, g = new Geo();
    for (const s of [-1, 1]) g.box(0.08, top + 0.3, 0.08, '#a27f4d', s * (w / 2 + 0.09), (top + 0.1) / 2 - 0.1, 0);
    g.box(w + 0.1, bh + 0.1, 0.05, '#b8925c', 0, mid, 0).box(w + 0.5, 0.05, 0.36, '#7a5a34', 0, top + 0.14, 0);
    const wood = new THREE.Mesh(g.build(), vc); wood.castShadow = wood.receiveShadow = true; this.group.add(wood);
    for (const s of [0, Math.PI]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, bh), this.face); m.position.set(0, mid, s ? -0.028 : 0.028); m.rotation.y = s; m.receiveShadow = true; this.group.add(m); }
    this.frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.16, bh + 0.16, 0.1)), new THREE.LineBasicMaterial({ depthTest: false, transparent: true }));
    this.frame.position.y = mid; this.frame.renderOrder = 9; this.frame.visible = false; this.group.add(this.frame);
    this.group.position.set(...boardPos(h)); this.group.rotation.y = BOARD.yaw;
  }
  /** Weiß umrandet, wenn man darauf zielt, grün, wenn hier der nächste Schritt wartet */
  highlight(aimed: boolean, due: boolean): void { this.frame.visible = aimed || due; (this.frame.material as THREE.LineBasicMaterial).color.set(aimed ? '#ffffff' : '#3dff8f'); }
  sync(st: State): void {
    const key = st.plan.done ? JSON.stringify(st.plan) : ''; if (key === this.key && this.face.map) return;
    this.key = key; this.face.map?.dispose(); this.face.map = this.face.emissiveMap = canvasTex(W, H, (c) => this.draw(c, st)); this.face.needsUpdate = true;
  }
  private draw(c: CanvasRenderingContext2D, st: State): void {
    const h = this.h, text = (t: string, x: number, y: number, size: number, col: string, align: CanvasTextAlign = 'left', bold = false) => {
      c.font = `${bold ? 'bold ' : ''}${size}px sans-serif`; c.fillStyle = col; c.textAlign = align; c.fillText(t, x, y, W - 60);
    };
    c.fillStyle = '#12395a'; c.fillRect(0, 0, W, H); c.fillStyle = '#ffb020'; c.fillRect(0, 0, W, 92);
    text('BAUPLAN', 30, 66, 56, '#1d2329', 'left', true); text(h.name, W - 30, 62, 36, '#1d2329', 'right');
    if (!st.plan.done) {
      c.strokeStyle = '#7fa3bf'; c.lineWidth = 4; c.setLineDash([20, 14]); c.strokeRect(70, 150, W - 140, H - 220); c.setLineDash([]);
      text('Noch kein Bauplan', W / 2, 380, 64, '#ffffff', 'center', true); text('Hier wird er gezeichnet.', W / 2, 446, 38, '#b9d2e6', 'center'); return;
    }
    const n = moduleCount(st.plan), sides = h.sides.filter((s) => st.plan.sides[s]), cw = W / sides.length;
    sides.forEach((s, i) => this.side(c, st, s, i * cw + 30, 150, cw - 60, H - 260, sides.length > 1));
    const hooks = sides.reduce((a, s) => a + plannedHooks(h, s, st.plan.sides[s]!).length, 0);
    text(`${n} Module, ${fmtKwp(n)}`, 30, H - 30, 40, '#ffffff', 'left', true); text(`${hooks} Dachhaken`, W - 30, H - 30, 36, '#b9d2e6', 'right');
  }
  /** Dachseite von vorn mit Modulen, Schienen, Haken und darunter dem Gerüst */
  private side(c: CanvasRenderingContext2D, st: State, side: Side, x0: number, y0: number, w: number, hh: number, named: boolean): void {
    const h = this.h, f = roofOf(h), sp = st.plan.sides[side]!, sc = scaffoldOf(h, side, sp), dir = side === 'S' ? 1 : -1, a = sc.x[0], b = sc.x[sc.bays];
    const half = Math.max(f.half, Math.abs(a), Math.abs(b)), k = Math.min(w / (2 * half), hh / (f.slope + 0.9)), mx = x0 + w / 2, by = y0 + (hh + (f.slope - 0.9) * k) / 2;
    const X = (u: number) => mx + dir * u * k, Y = (v: number) => by - v * k;
    const rect = (u0: number, u1: number, v0: number, v1: number) => [Math.min(X(u0), X(u1)), Y(v1), Math.abs(u1 - u0) * k, (v1 - v0) * k] as const;
    c.font = '30px sans-serif'; c.textAlign = 'center'; c.fillStyle = '#dcecf8'; if (named) c.fillText(h.sideNames[side], mx, y0 - 16);
    c.fillStyle = '#1d5a8a'; c.fillRect(...rect(-f.half, f.half, 0, f.slope)); c.lineWidth = 4; c.strokeStyle = '#dcecf8'; c.strokeRect(...rect(-f.half, f.half, 0, f.slope));
    for (const o of h.obstacles) if (o.side === side) { c.fillStyle = '#7b2f25'; c.fillRect(...rect(o.u0, o.u1, o.v0, o.v1)); }
    c.lineWidth = 3; c.strokeStyle = '#ffb81c'; c.fillStyle = '#0a1626';
    for (const q of cells(sp)) { const r = rect(q.u0, q.u1, q.v0, q.v1); c.fillRect(...r); c.strokeRect(...r); }
    c.strokeStyle = '#b9c6cf'; c.lineWidth = 4;
    for (const l of lines(h, side, sp)) { c.beginPath(); c.moveTo(X(l.u0), Y(l.v)); c.lineTo(X(l.u1), Y(l.v)); c.stroke(); }
    c.strokeStyle = '#ffb81c'; c.lineWidth = 4;
    for (let i = 0; i < sc.bays; i++) c.strokeRect(...rect(sc.x[i], sc.x[i + 1], -0.8, -0.3));
  }
  dispose(): void { this.face.map?.dispose(); this.face.dispose(); this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
}
