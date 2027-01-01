import * as THREE from 'three';
import { dcRoofPath, dcWallPath, direct, endLead, extensionPath, jointPart, leadAt, type Lead, openLeads, type Pol, wallExit } from '../sim/cables';
import { toWorld } from '../sim/geometry';
import { stringOrder } from '../sim/plan';
import { N_MODULE, portPos, portsOf } from '../sim/slots';
import type { House, Side, State, V3 } from '../sim/types';
import { Geo } from './geo';

const BLACK = '#1b1e22', RING: Record<Pol, string> = { '+': '#e0402c', '-': '#2f7be0' };
const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
const line = (g: Geo, pts: V3[], r: number, c: string, seg = 7): void => { for (let i = 0; i + 1 < pts.length; i++) if (Math.hypot(...pts[i].map((x, k) => x - pts[i + 1][k])) > 0.002) { g.tube(pts[i], pts[i + 1], r, c, seg); g.sphere(r, c, ...pts[i + 1], 6); } };
/** Steckerhälfte von a nach b mit farbigem Ring für den Pol */
const plug = (g: Geo, a: V3, b: V3, pol: Pol, r = 0.0115): void => { const at = (t: number) => a.map((x, k) => x + (b[k] - x) * t) as V3; g.tube(a, b, r, BLACK, 10).tube(at(0.3), at(0.5), r * 1.25, RING[pol], 10); };

/** Alle Kabel der Anlage: an den Modulen, auf dem Dach und an der Giebelwand */
export class CableView {
  readonly group = new THREE.Group();
  private solid = new THREE.Mesh(new THREE.BufferGeometry(), vc); private key = '';
  /** Das Kabel in der Hand: grün, wenn es passt, rot, wenn nicht */
  private heldMat = new THREE.MeshBasicMaterial({ color: '#3dff8f' }); private held = new THREE.Mesh(new THREE.BufferGeometry(), this.heldMat);
  private ring: THREE.Mesh;
  constructor(private h: House) {
    this.solid.castShadow = this.solid.receiveShadow = true; this.solid.frustumCulled = this.held.frustumCulled = false; this.held.visible = this.solid.visible = false;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.006, 8, 28), new THREE.MeshBasicMaterial({ color: '#3dff8f', depthTest: false, transparent: true })); this.ring.renderOrder = 9; this.ring.visible = false;
    this.group.add(this.solid, this.held, this.ring);
  }
  private lead(g: Geo, l: Lead): void {
    const w = (along: number, across: number, n: number): V3 => toWorld(this.h, l.side, l.u + (l.dv ? across : along * -l.du), l.v + (l.dv ? along * -l.dv : across), n), top = N_MODULE + 0.03, s = l.pol === '+' ? 1 : -1;
    // Kommt unter dem Rahmen hervor, in einem Bogen auf das Modul, der Stecker liegt längs der Kante
    line(g, [w(-0.11, -0.2 * s, N_MODULE - 0.02), w(-0.112, -0.19 * s, top), w(-0.08, -0.15 * s, top + 0.012), w(-0.03, -0.1 * s, top), w(0, -0.055 * s, top)], 0.0055, BLACK);
    plug(g, w(0, -0.055 * s, top), w(0, 0.05 * s, top), l.pol);
  }
  /** inHand: das Ende, das man gerade festhält, zum Beispiel „S+“. Es hängt dann nicht an der Wand. */
  sync(st: State, inHand = ''): void {
    const h = this.h, k = JSON.stringify([Object.values(st.parts).filter((p) => ['module', 'plug', 'cable', 'dc', 'vent', 'inverter'].includes(p.item)).map((p) => `${p.key}${p.bad ? '!' : ''}`), st.el.dc, inHand]);
    if (k === this.key) return; this.key = k;
    const g = new Geo(); let any = false;
    for (const l of openLeads(h, st)) { any = true; this.lead(g, l); }
    for (const side of h.sides) {
      const sp = st.plan.sides[side]; if (!sp) continue;
      const o = stringOrder(sp);
      for (let i = 0; i + 1 < o.length; i++) {
        const p = jointPart(st, side, i); if (!p) continue; any = true;
        const a = leadAt(h, side, o, i, '+'), b = leadAt(h, side, o, i + 1, '-');
        if (direct(o[i], o[i + 1])) {
          // Verbunden liegen beide Stecker in der Fuge zwischen den Modulen
          const at = (t: number, n: number): V3 => toWorld(h, side, a.eu + a.du * 0.01 + (a.dv ? t : 0), a.ev + a.dv * 0.01 + (a.dv ? 0 : t), n), z = N_MODULE + 0.012, gap = p.bad ? 0.008 : 0;
          line(g, [at(-0.22, N_MODULE - 0.04), at(-0.14, z), at(-0.07, z)], 0.0055, BLACK); line(g, [at(0.22, N_MODULE - 0.04), at(0.14, z), at(0.07, z)], 0.0055, BLACK);
          plug(g, at(-0.07, z), at(-gap, z), '+', 0.0095); plug(g, at(0.07, z), at(gap, z), '-', 0.0095);
        } else {
          line(g, extensionPath(h, a, b), 0.0055, BLACK);
          for (const l of [a, b]) { const at = (t: number): V3 => toWorld(h, side, l.eu + l.du * 0.03 + (l.dv ? t : 0), l.ev + l.dv * 0.03 + (l.dv ? 0 : t), N_MODULE); plug(g, at(-0.06), at(p.bad && l === a ? -0.01 : 0), l.pol); plug(g, at(0.06), at(0), l.pol === '+' ? '-' : '+'); }
        }
      }
      const pols = (['+', '-'] as Pol[]).filter((pol) => st.parts[`dc:${side}:${pol}`]);
      if (pols.length) this.pipe(g, st, side);
      for (const pol of pols) {
        any = true; line(g, dcRoofPath(h, st, side, pol), 0.0055, BLACK);
        const l = endLead(h, st, side, pol), at = (t: number): V3 => toWorld(h, side, l.eu + l.du * 0.03, l.ev + t, N_MODULE); plug(g, at(-0.06), at(0), pol); plug(g, at(0.06), at(0), pol);
        const w = dcWallPath(h, st, side, pol), e = w[w.length - 1], mine = inHand === `${side}${pol}`; line(g, mine ? w.slice(0, 4) : w, 0.0055, BLACK); if (!mine) plug(g, [e[0], e[1] - 0.07, e[2]], [e[0], e[1] + 0.03, e[2]], pol);
      }
    }
    // Buchsen unten am Wechselrichter
    if (st.parts.inverter) for (const x of portsOf(h, st)) { any = true; const p = portPos(h, st, x), pol = x[3] as Pol; g.box(0.05, 0.05, 0.05, '#14171a', p[0], p[1] + 0.055, p[2]).tube([p[0], p[1] + 0.035, p[2]], [p[0], p[1] + 0.008, p[2]], 0.02, RING[pol], 14); }
    this.solid.geometry.dispose(); this.solid.visible = any; if (any) this.solid.geometry = g.build();
  }
  private pipe(g: Geo, st: State, side: Side): void {
    const { top, out } = wallExit(this.h, st, side);
    g.tube([top[0], top[1], top[2]], [out[0], out[1] + 0.02, out[2]], 0.02, '#5b636b').box(0.05, 0.05, 0.05, '#5b636b', out[0], out[1] + 0.02, out[2]);
  }
  /** Kabel von a bis zur Hand oder zum Ziel, hängt leicht durch */
  hold(a: V3 | null, b?: V3, bad = false): void {
    this.held.visible = !!a && !!b; if (!a || !b) return;
    const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), pts: V3[] = [];
    for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + Math.sin(Math.PI * t) * (d < 0.6 ? 0.07 : 0.03), a[2] + (b[2] - a[2]) * t]); }
    const g = new Geo(); line(g, pts, 0.0075, '#ffffff'); const e = pts[13]; g.tube(e, b, 0.015, '#ffffff', 10).sphere(0.018, '#ffffff', ...a).sphere(0.018, '#ffffff', ...b);
    this.held.geometry.dispose(); this.held.geometry = g.build(); this.heldMat.color.set(bad ? '#ff5a48' : '#3dff8f');
  }
  /** Ring um den Stecker unter dem Fadenkreuz */
  aim(p: V3 | null, cam?: THREE.Quaternion, bad = false): void { this.ring.visible = !!p; if (!p) return; this.ring.position.set(...p); if (cam) this.ring.quaternion.copy(cam); (this.ring.material as THREE.MeshBasicMaterial).color.set(bad ? '#ff5a48' : '#3dff8f'); }
  dispose(): void { for (const m of [this.solid, this.held, this.ring]) m.geometry.dispose(); }
}
