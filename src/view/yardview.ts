import * as THREE from 'three';
import { ITEMS } from '../sim/catalog';
import { groundY, sgn } from '../sim/geometry';
import type { House, Item, Part, Side, State } from '../sim/types';
import { delivered, inStock, isEmpty, LIFT_READY, liftGeo, type LiftGeo, liftShown, pile, type Pose, ROW2, sledLoad, sledPos, sledRest, type Spot, STOCKED, switchPos, topLoad, topPos, TRACK, yardOrigin } from '../sim/yard';
import { canvasTex, Geo } from './geo';
import { PartRenderer } from './partmesh';

const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
const RED = '#d8402c', ALU = '#c9ced4', YELLOW = '#f0b429', DARK = '#3a4148', WOOD = '#b8925c';

/** Eine beschriftete Holzkiste je Sorte */
class Crates {
  private geo = new THREE.BoxGeometry(0.44, 0.3, 0.36);
  private mats = new Map<Item, THREE.Material[]>();
  make(p: Pose): THREE.Mesh {
    let m = this.mats.get(p.item);
    if (!m) {
      const wood = new THREE.MeshStandardMaterial({ color: '#c79a5e', roughness: 0.9 }), tex = canvasTex(352, 240, (c) => {
        c.fillStyle = '#c79a5e'; c.fillRect(0, 0, 352, 240); c.fillStyle = 'rgba(80,50,20,.35)'; for (const y of [58, 118, 178]) c.fillRect(0, y, 352, 4);
        c.fillStyle = '#fff8e6'; c.fillRect(22, 66, 308, 108); c.fillStyle = '#1d2329'; c.textAlign = 'center'; c.textBaseline = 'middle';
        const t = { tbolt: 'Hammerkopf', cable: 'Verlängerung', shim: 'Plättchen', label: 'Schilder', vent: 'Durchgang' }[p.item as 'vent'] ?? ITEMS[p.item].short;
        let s = 62; do { c.font = `bold ${s}px sans-serif`; s -= 2; } while (c.measureText(t).width > 290); c.fillText(t, 176, 122);
      });
      const lab = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
      m = [wood, wood, wood, wood, lab, lab]; this.mats.set(p.item, m);
    }
    const b = new THREE.Mesh(this.geo, m); b.position.set(p.p[0], p.p[1] + 0.15, p.p[2]); b.castShadow = b.receiveShadow = true;
    return b;
  }
  dispose(): void { this.geo.dispose(); for (const m of this.mats.values()) for (const x of m) { (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); } }
}
const asPart = (p: Pose, k: number): Part => ({ key: `lager:${p.item}:${k}`, item: p.item, p: p.p, q: p.q, a: p.p, b: p.p, r: 1, len: p.len });

/** Lagerplatz, Aufzug und alles, was darauf liegt */
export class YardView {
  readonly group = new THREE.Group();
  private stock: PartRenderer; private crates = new Crates(); private crateGroup = new THREE.Group();
  private lift = new THREE.Group();
  private sleds: Record<Side, { g: THREE.Group; pr: PartRenderer; crates: THREE.Group; body: THREE.Mesh; rope: THREE.Mesh }>;
  private mark: THREE.LineSegments;
  /** Der nächste Handgriff: grün gefüllter Kasten mit kräftigen Kanten und Schild darüber */
  private todo = new THREE.Group(); private fill: THREE.Mesh; private bars: THREE.InstancedMesh; private flag: THREE.Sprite; private flags = new Map<string, THREE.CanvasTexture>(); private todoKey = '';
  constructor(private h: House, tile: string) {
    this.stock = new PartRenderer(tile);
    const print = (big: string, small: string) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.8, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, map: canvasTex(640, 240, (c) => { c.fillStyle = '#1d2329'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 92px sans-serif'; c.fillText(big, 320, small ? 72 : 120); c.font = 'bold 62px sans-serif'; c.fillText(small, 320, 172); }) })); m.position.y = 0.049; m.receiveShadow = true; return m; };
    const ready = print('WAREN', 'hier ablegen'), lying = print('SCHLITTEN', '');
    const sled = () => {
      const g = new THREE.Group(), pr = new PartRenderer(tile), crates = new THREE.Group();
      const b = new Geo().box(1.9, 0.05, 0.86, YELLOW, 0, 0.02, 0).box(1.9, 0.09, 0.03, DARK, 0, 0.04, 0.44).box(1.9, 0.09, 0.03, DARK, 0, 0.04, -0.44).box(0.6, 0.1, 0.5, DARK, 0, -0.06, 0);
      const body = new THREE.Mesh(b.build(), vc); body.castShadow = body.receiveShadow = true;
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 6), new THREE.MeshStandardMaterial({ color: '#23262a' }));
      g.add(body, pr.group, crates, ready.clone(), lying.clone()); g.visible = rope.visible = false; this.group.add(g, rope);
      return { g, pr, crates, body, rope };
    };
    this.sleds = { S: sled(), N: sled() }; for (const k of [3, 4]) this.sleds.N.g.children[k].rotation.y = Math.PI;
    const line = (c: string) => { const l = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: c, depthTest: false, transparent: true })); l.visible = false; l.renderOrder = 9; this.group.add(l); return l; };
    this.mark = line('#ffffff');
    const green = (opacity: number) => new THREE.MeshBasicMaterial({ color: '#3dff8f', depthTest: false, depthWrite: false, transparent: true, opacity });
    this.fill = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), green(0.16)); this.bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), green(1), 12); this.bars.frustumCulled = false;
    // Feste Größe auf dem Bildschirm, damit man das Schild auch von weitem liest
    this.flag = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false })); this.flag.center.set(0.5, 0);
    this.fill.renderOrder = 8; this.bars.renderOrder = 9; this.flag.renderOrder = 10; this.todo.add(this.fill, this.bars, this.flag); this.todo.visible = false; this.group.add(this.todo);
    this.group.add(this.stock.group, this.crateGroup, this.lift);
    for (const s of h.sides) this.ground(s);
  }
  private ground(side: Side): void {
    const h = this.h, s = sgn(side), [x0, , z0] = yardOrigin(h, side), g = new Geo();
    const pallet = (dx: number, dz: number, w: number, d: number) => {
      const x = x0 + dx, y = groundY(h, x), z = z0 + s * dz, n = Math.max(3, Math.round(d / 0.18));
      for (let i = 0; i < n; i++) g.box(w, 0.025, d / n - 0.03, WOOD, x, y + 0.135, z - d / 2 + (i + 0.5) * (d / n));
      for (let i = 0; i <= Math.round(w / 0.7); i++) g.box(0.1, 0.12 + Math.abs(h.slopeX) * w, d, '#a27f4d', x - w / 2 + 0.05 + (i * (w - 0.1)) / Math.round(w / 0.7), y + 0.06 - Math.abs(h.slopeX) * w / 2, z);
    };
    pallet(0, 0, 1.85, 1.1); pallet(2.15, 0, 2.1, 0.5); pallet(5, 0, 3.3, 0.6); pallet(7.45, 0, 1.2, 0.5); pallet(8.3, 0, 0.6, 0.6); pallet(8.9, 0, 0.75, 0.45);
    // Regal für die Kisten, damit keine in der Luft steht, wenn die darunter schon oben ist
    const cx = x0 + 2.15, cy = groundY(h, cx) + 0.16;
    for (const q of [1, 2, 3]) g.box(2.06, 0.018, 0.4, '#8b949c', cx, cy + q * 0.32 - 0.01, z0);
    for (const dx of [-1.03, 1.03]) for (const dz of [-0.19, 0.19]) g.box(0.03, 0.97, 0.03, '#5b636b', cx + dx, cy + 0.48, z0 + dz);
    pallet(0, ROW2, 2.1, 1.2); pallet(2.65, ROW2 + 0.05, 2.6, 1.2); pallet(5.7, ROW2, 2.6, 1.15); pallet(7.75, ROW2, 0.8, 0.95); pallet(8.6, ROW2, 0.55, 1); pallet(9.3, ROW2, 1, 1.1);
    if (side === 'S') {
      const vx = x0 + 12.5, vy = groundY(h, vx), z = z0 + s * 1.2;
      g.box(3.1, 1.75, 1.9, '#f4f5f6', vx, vy + 1.28, z).box(1.2, 1.05, 1.85, '#f4f5f6', vx + 2.1, vy + 0.93, z).box(0.75, 0.62, 1.7, '#3f5262', vx + 1.75, vy + 1.65, z, [0, 0, -0.45]).box(1.9, 0.5, 0.02, '#e07b2a', vx - 0.2, vy + 1.4, z - 0.96);
      for (const wx of [-1, 1.9]) for (const wz of [-0.92, 0.92]) g.tube([vx + wx, vy + 0.36, z + wz - 0.12], [vx + wx, vy + 0.36, z + wz + 0.12], 0.36, '#23262a', 16);
    }
    const sx = x0 - 1.5, sy = groundY(h, sx); g.tube([sx, sy, z0], [sx, sy + 1.9, z0], 0.03, '#8b949c');
    const m = new THREE.Mesh(g.build(), vc); m.castShadow = m.receiveShadow = true; this.group.add(m);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.42, 0.03), new THREE.MeshStandardMaterial({ map: canvasTex(440, 168, (c) => { c.fillStyle = '#ffb020'; c.fillRect(0, 0, 440, 168); c.fillStyle = '#1d2329'; c.font = 'bold 62px sans-serif'; c.textAlign = 'center'; c.fillText('Lagerplatz', 220, 105); }) }));
    sign.position.set(sx, sy + 1.85, z0 - 0.045); sign.rotation.y = Math.PI; sign.castShadow = true;
    const s2 = sign.clone(); s2.rotation.y = 0; s2.position.z = z0 + 0.045; this.group.add(sign, s2);
  }

  private ladder(g: Geo, a: LiftGeo, from: number, to: number): void {
    // Die Bahn liegt unter dem Schlitten und reicht vom Boden bis an den Gerüstkopf
    const P = (t: number) => { const p = sledPos(a, t); return [p[0], p[1] - 0.16, p[2] - a.s * TRACK] as [number, number, number]; }, A = P(from), B = P(to);
    for (const d of [-0.28, 0.28]) g.tube([A[0] + d, A[1], A[2]], [B[0] + d, B[1], B[2]], 0.03, RED);
    const n = Math.max(2, Math.round(((to - from) * a.len) / 0.4));
    for (let i = 0; i <= n; i++) { const p = P(from + ((to - from) * i) / n); g.tube([p[0] - 0.28, p[1], p[2]], [p[0] + 0.28, p[1], p[2]], 0.014, ALU, 6); }
  }
  private drawLift(st: State, side: Side, g: Geo): boolean {
    const h = this.h, a = liftGeo(h, st, side), l = st.site.lifts[side]; if (!a || !liftShown(st, side)) return false;
    const [x, , z] = a.foot, s = a.s, gy = groundY(h, x), fz = z - s * TRACK, lie = (k: number) => z + s * (0.75 + k * 0.1);
    // Fuß mit Motor
    const mx = l.built > 0 ? x - 0.66 : x - 1.9, mz = l.built > 0 ? fz + s * 0.1 : z, my = gy + 0.22;
    g.box(0.9, 0.05, 0.6, DARK, l.built > 0 ? x : mx, gy + 0.03, mz).box(0.46, 0.04, 0.3, DARK, mx, gy + 0.07, mz).tube([mx - 0.22, my, mz], [mx + 0.04, my, mz], 0.1, '#2f6fb0', 16).box(0.1, 0.06, 0.1, '#2f6fb0', mx - 0.08, my + 0.12, mz);
    for (const d of [-0.2, -0.14, -0.08, -0.02]) g.tube([mx + d - 0.008, my, mz], [mx + d + 0.008, my, mz], 0.118, '#245789', 16);
    g.tube([mx + 0.06, my, mz], [mx + 0.2, my, mz], 0.075, '#23262a', 14); for (const d of [0.055, 0.205]) g.tube([mx + d - 0.008, my, mz], [mx + d + 0.008, my, mz], 0.125, ALU, 16);
    const lying = (k: number) => { for (const d of [-0.28, 0.28]) g.tube([x - 2.6, gy + 0.05 + k * 0.08, lie(0) + d], [x - 0.8, gy + 0.05 + k * 0.08, lie(0) + d], 0.03, RED); for (let i = 0; i < 5; i++) g.tube([x - 2.5 + i * 0.4, gy + 0.05 + k * 0.08, lie(0) - 0.28], [x - 2.5 + i * 0.4, gy + 0.05 + k * 0.08, lie(0) + 0.28], 0.014, ALU, 6); };
    if (l.built > 1) this.ladder(g, a, -0.06, 0.5); else lying(0);
    if (l.built > 2) this.ladder(g, a, 0.5, 1.04); else lying(1);
    if (l.built > 3) {
      const hz = s * (a.outer + 0.05);
      for (const d of [-0.34, 0.34]) g.tube([x + d, a.deck + 0.95, hz], [x + d, a.deck + 0.02, s * (a.outer + 0.75)], 0.022, DARK).box(0.09, 0.09, 0.09, YELLOW, x + d, a.deck + 0.95, hz);
      g.tube([x - 0.34, a.deck + 0.95, hz], [x + 0.34, a.deck + 0.95, hz], 0.022, DARK).tube([x - 0.06, a.deck + 0.86, hz + s * 0.06], [x + 0.06, a.deck + 0.86, hz + s * 0.06], 0.08, YELLOW, 14);
      // Ladebühne
      const c = topPos(a), zf = c[2] + s * 0.46;
      g.box(1.95, 0.05, 0.98, '#c79a5e', c[0], c[1] - 0.035, c[2]).box(1.95, 0.07, 0.03, ALU, c[0], c[1] - 0.03, zf + s * 0.03);
      for (const d of [-0.92, 0.92]) g.tube([c[0] + d, c[1] - 0.05, zf], [c[0] + d, c[1] - 0.95, s * (a.outer + 0.03)], 0.02, '#b4bbc1').tube([c[0] + d, c[1], zf], [c[0] + d, c[1] + 1, zf], 0.02, '#b4bbc1');
      for (const q of [0.5, 1]) g.tube([c[0] - 0.92, c[1] + q, zf], [c[0] + 0.92, c[1] + q, zf], 0.018, YELLOW);
    }
    if (l.built >= LIFT_READY - 1) for (const up of [false, true]) {
      const p = switchPos(h, a, up); g.tube([p[0], up ? p[1] - 0.4 : groundY(h, p[0]), p[2]], [p[0], p[1] + 0.02, p[2]], 0.025, '#8b949c');
      for (const d of [-0.075, 0.075]) g.box(0.24, 0.32, 0.12, YELLOW, p[0], p[1] + 0.18, p[2]).tube([p[0], p[1] + 0.26, p[2] + d], [p[0], p[1] + 0.26, p[2] + d * 1.15], 0.035, '#1f9d55', 12).tube([p[0], p[1] + 0.12, p[2] + d], [p[0], p[1] + 0.12, p[2] + d * 1.15], 0.035, RED, 12);
    }
    return true;
  }

  sync(st: State): void {
    const h = this.h, all: Record<string, Part> = {}; let n = 0; const put = (p: Pose) => { if (p.crate) this.crateGroup.add(this.crates.make(p)); else { const q = asPart(p, n++); all[q.key] = q; } };
    this.crateGroup.clear();
    for (const o of this.lift.children) (o as THREE.Mesh).geometry.dispose(); this.lift.clear();
    const g = new Geo(); let any = false;
    for (const side of h.sides) {
      const want = delivered(h, st)[side], len = st.plan.sides[side]?.scaffold.bayLen;
      for (const i of STOCKED) if (want[i] || st.site.extra[side][i]) pile(h, side, i, inStock(h, st, side, i), len).poses.forEach(put);
      any = this.drawLift(st, side, g) || any;
      const a = liftGeo(h, st, side), l = st.site.lifts[side], v = this.sleds[side], on = !!a && liftShown(st, side);
      if (a && on && !isEmpty(l.top)) topLoad(a, l.top).flatMap((x) => x.poses).forEach(put);
      v.g.children[3].visible = l.built >= LIFT_READY - 1; v.g.children[4].visible = !v.g.children[3].visible;
      v.g.visible = on; v.rope.visible = on && l.built >= LIFT_READY - 1;
      v.crates.clear(); const rec: Record<string, Part> = {}; let k = 0;
      for (const x of sledLoad(l.load)) for (const p of x.poses) if (p.crate) v.crates.add(this.crates.make(p)); else { const q = asPart(p, k++); rec[q.key] = q; }
      v.pr.sync(rec, {});
    }
    this.stock.sync(all, {});
    if (any) { const m = new THREE.Mesh(g.build(), vc); m.castShadow = m.receiveShadow = true; this.lift.add(m); }
    this.move(st);
  }
  /** Stellt nur die Schlitten neu, das läuft in jedem Bild */
  move(st: State): void {
    for (const side of this.h.sides) {
      const v = this.sleds[side]; if (!v.g.visible) continue;
      const a = liftGeo(this.h, st, side); if (!a) continue;
      // Noch nicht eingehängt: Der Schlitten liegt neben der Leiterbahn bereit
      if (st.site.lifts[side].built < LIFT_READY - 1) { v.g.position.set(...sledRest(this.h, a)); v.g.rotation.z = -Math.atan(this.h.slopeX); continue; }
      v.g.rotation.z = 0;
      const at = new THREE.Vector3(...sledPos(a, st.site.lifts[side].at)), p = at.clone().add(new THREE.Vector3(0, 0, -a.s * 0.43)), e = new THREE.Vector3(a.x, a.deck + 0.8, a.s * (a.outer + 0.12)), d = e.clone().sub(p);
      v.g.position.copy(at); v.rope.position.copy(p).add(e).multiplyScalar(0.5); v.rope.scale.y = d.length(); v.rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    }
  }
  crate(i: Item): THREE.Mesh { return this.crates.make({ item: i, p: [0, 0, 0], q: [0, 0, 0, 1] }); }
  private flagTex(text: string): THREE.CanvasTexture {
    let t = this.flags.get(text); if (t) return t;
    const m = document.createElement('canvas').getContext('2d')!, font = 'bold 44px sans-serif'; m.font = font; const w = Math.ceil(m.measureText(text).width) + 56;
    t = canvasTex(w, 104, (c) => { c.fillStyle = '#3dff8f'; c.beginPath(); c.roundRect(0, 0, w, 76, 16); c.fill(); c.beginPath(); c.moveTo(w / 2 - 20, 74); c.lineTo(w / 2 + 20, 74); c.lineTo(w / 2, 104); c.fill(); c.font = font; c.fillStyle = '#10261a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, 40); });
    this.flags.set(text, t); return t;
  }
  private showTodo(x: { s: Spot; text: string } | null, aimed: boolean): void {
    this.todo.visible = !!x && !aimed; if (!x) return;
    const key = JSON.stringify([x.s.box, x.text]); if (key === this.todoKey) return; this.todoKey = key;
    const { min, max } = x.s.box, c = [0, 1, 2].map((k) => (min[k] + max[k]) / 2), w = [0, 1, 2].map((k) => max[k] - min[k] + 0.02), M = new THREE.Matrix4(), Q = new THREE.Quaternion(); let n = 0;
    this.fill.position.set(c[0], c[1], c[2]); this.fill.scale.set(w[0], w[1], w[2]);
    for (const k of [0, 1, 2]) for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) { const p = [...c], z = [0.022, 0.022, 0.022], i = (k + 1) % 3, j = (k + 2) % 3; p[i] += a * w[i]; p[j] += b * w[j]; z[k] = w[k]; this.bars.setMatrixAt(n++, M.compose(new THREE.Vector3(...p), Q, new THREE.Vector3(...z))); }
    this.bars.instanceMatrix.needsUpdate = true;
    const t = this.flagTex(x.text), img = t.image as HTMLCanvasElement; this.flag.material.map = t; this.flag.material.needsUpdate = true;
    this.flag.position.set(c[0], max[1] + 0.08, c[2]); this.flag.scale.set((0.09 * img.width) / img.height, 0.09, 1);
  }
  highlight(s: Spot | null, todo: { s: Spot; text: string } | null): void {
    const set = (l: THREE.LineSegments, x: Spot | null | undefined) => { l.visible = !!x; if (x) { const { min: a, max: b } = x.box; l.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); l.scale.set(b[0] - a[0] + 0.02, b[1] - a[1] + 0.02, b[2] - a[2] + 0.02); } };
    set(this.mark, s); this.showTodo(todo, !!s && s.key === todo?.s.key);
  }
  dispose(): void { this.stock.dispose(); for (const t of this.flags.values()) t.dispose(); this.crates.dispose(); for (const s of Object.values(this.sleds)) s.pr.dispose(); }
}
