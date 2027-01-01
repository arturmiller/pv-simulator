import * as THREE from 'three';
import { cellX, NC, NOTCH, NR, type Game } from '../sim/game';
import { Geo, tileGeometry, tileProfile } from './geo';

const CW = 0.28 / NC, CH = 0.008, NONE = new THREE.Matrix4().makeScale(0, 0, 0);
/** `off`: seitlicher Abstand der Scheibe zum markierten Bereich, 0 wenn sie darin steht, positiv heißt im Bild zu weit links */
export interface FlexInfo { done: number; over: number; off: number; stress: number; cutting: boolean; broken: boolean }
const inZone = (i: number, arm: number | null): boolean => arm !== null && Math.abs(cellX(i) - arm) <= NOTCH + 0.001;

/** Nahansicht: umgedrehte Pfanne vor der Kamera, die Nase besteht aus einzelnen Zellen */
export class FlexView {
  readonly group = new THREE.Group();
  private inner = new THREE.Group();
  private cells: THREE.InstancedMesh;
  /** Der Teil der Nase, der weg muss, leuchtend gelb */
  private marked: THREE.InstancedMesh;
  private arrow: THREE.Mesh;
  private arm: number | null = null;
  private tool = new THREE.Group();
  private heat = new Float32Array(NC * NR);
  private guide = new THREE.Group();
  private x = -0.06; private y = -0.03;
  private speed = 0;
  private dust: THREE.Points; private vel = new Float32Array(600 * 3); private life = new Float32Array(600); private di = 0;
  private spin: THREE.Mesh;
  constructor(private cam: THREE.Camera, mat: THREE.Material, color: string) {
    const m = (mat as THREE.MeshStandardMaterial).clone(); m.color.set(color);
    const tile = new THREE.Mesh(tileGeometry(false), m); tile.receiveShadow = false;
    this.inner.add(tile);
    const cm = m.clone(); cm.color.offsetHSL(0, 0.02, 0.07);
    this.cells = new THREE.InstancedMesh(new THREE.BoxGeometry(CW * 0.98, CH * 0.98, 0.02), cm, NC * NR); this.cells.frustumCulled = false;
    this.marked = new THREE.InstancedMesh(this.cells.geometry, new THREE.MeshStandardMaterial({ color: '#ffb400', emissive: '#ff9d00', emissiveIntensity: 0.3, roughness: 0.8 }), NC * NR); this.marked.frustumCulled = false;
    const tri = new THREE.Shape(); tri.moveTo(0, 0); tri.lineTo(0.013, 0.02); tri.lineTo(-0.013, 0.02); tri.closePath();
    this.arrow = new THREE.Mesh(new THREE.ShapeGeometry(tri), new THREE.MeshBasicMaterial({ color: '#ffc400', toneMapped: false, side: THREE.DoubleSide }));
    this.inner.add(this.cells, this.marked, this.arrow, this.guide);
    const body = new THREE.Mesh(new Geo().tube([-0.008, -0.03, -0.022], [-0.05, -0.15, -0.075], 0.014, '#1c6f78', 12, 0.017).box(0.026, 0.026, 0.026, '#23282e', -0.012, -0.008, -0.014).build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }));
    this.spin = new THREE.Mesh(new Geo().tube([-0.0014, 0, 0], [0.0014, 0, 0], 0.034, '#4b5158', 28).tube([-0.004, 0, 0], [0.004, 0, 0], 0.008, '#c4cad0', 10).box(0.0032, 0.05, 0.004, '#777f87').build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
    this.tool.add(body, this.spin);
    this.inner.add(this.tool);
    this.inner.rotation.set(0, Math.PI, 0);
    this.group.add(this.inner);
    this.group.position.set(0, -0.03, -0.3); this.group.rotation.x = -0.3;
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(600 * 3).fill(99), 3)); dg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(600 * 3), 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ size: 0.0045, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false })); this.dust.frustumCulled = false; this.inner.add(this.dust);
    const l = new THREE.PointLight('#fff4e0', 0.5, 2); l.position.set(0.15, 0.25, 0.25); this.group.add(l);
    this.group.visible = false; cam.add(this.group);
  }
  /** `arm`: Lage des Hakenbügels auf der Nase, null wenn kein Haken in der Nähe ist */
  start(g: Game, arm: number | null): void {
    this.group.visible = true; this.heat.fill(0); this.arm = arm;
    // Neben dem markierten Bereich ansetzen, damit man ihn frei sieht
    this.x = arm === null ? 0.09 : arm + (arm < 0 ? 0.065 : -0.065); this.y = -0.035; this.draw(g);
  }
  /** Im Hochformat rückt die Pfanne weiter weg, damit sie ganz ins Bild passt */
  fit(halfWidth: number): void { this.group.position.z = -Math.max(0.3, 0.19 / halfWidth); }
  stop(): void { this.group.visible = false; }
  get active(): boolean { return this.group.visible; }
  /** Von hinten gesehen ist links und rechts vertauscht */
  move(dx: number, dy: number): void {
    const k = 0.00035, nx = Math.max(-0.15, Math.min(0.15, this.x - dx * k)), ny = Math.max(-0.05, Math.min(0.09, this.y - dy * k));
    this.speed += Math.hypot(nx - this.x, ny - this.y); this.x = nx; this.y = ny;
  }
  draw(g: Game): void {
    const cut = g.st.hand?.cut ?? '', m = new THREE.Matrix4();
    for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) {
      const k = j * NC + i, on = cut[k] === '0', s = on ? 1 : 0;
      m.makeScale(s, s, s * (1 - this.heat[k] * 0.5)); m.setPosition(cellX(i), 0.004 + j * CH, tileProfile(cellX(i)) - 0.01);
      const z = inZone(i, this.arm); (z ? this.marked : this.cells).setMatrixAt(k, m); (z ? this.cells : this.marked).setMatrixAt(k, NONE);
    }
    this.cells.instanceMatrix.needsUpdate = this.marked.instanceMatrix.needsUpdate = true;
    this.arrow.visible = this.arm !== null;
    if (this.arm !== null) this.arrow.position.set(this.arm, 0.033, tileProfile(this.arm) - 0.004);
    this.guide.clear();
    if (g.st.hand?.chalk != null) for (const d of [-0.0225, 0.0225]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.06, 0.001), new THREE.MeshBasicMaterial({ color: '#ffffff' })); b.position.set(g.st.hand.chalk + d, 0.05, tileProfile(g.st.hand.chalk + d) - 0.0015); this.guide.add(b); const b2 = b.clone(); b2.position.set(g.st.hand.chalk + d, 0.012, tileProfile(g.st.hand.chalk + d) - 0.0212); b2.scale.y = 0.42; this.guide.add(b2); }
  }
  private puff(n: number): void {
    const p = this.dust.geometry.attributes.position as THREE.BufferAttribute, c = this.dust.geometry.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < n; i++) {
      const k = this.di++ % 600, hot = Math.random() < 0.35;
      p.setXYZ(k, this.x, Math.max(0, this.y), -0.02); this.vel.set([(Math.random() - 0.5) * 0.25, -0.15 - Math.random() * 0.35, -Math.random() * 0.25], k * 3); this.life[k] = 0.5 + Math.random() * 0.4;
      if (hot) c.setXYZ(k, 1, 0.72, 0.25); else c.setXYZ(k, 0.72, 0.42, 0.32);
    }
    c.needsUpdate = true;
  }
  update(g: Game, dt: number, pressed: boolean): FlexInfo {
    const t = g.st.hand, arm = this.arm, info: FlexInfo = { done: 0, over: 0, off: 0, stress: t?.stress ?? 0, cutting: false, broken: false };
    if (!t) return info;
    const v = this.speed / Math.max(dt, 0.001); this.speed = 0;
    this.spin.rotation.x += dt * (pressed ? 60 : 0);
    const jit = pressed ? (Math.random() - 0.5) * 0.0006 : 0;
    this.tool.position.set(this.x + jit, this.y, (pressed ? -0.012 : -0.034) + jit);
    if (pressed) {
      const hit: number[] = [];
      for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) {
        const k = j * NC + i; if (t.cut[k] === '1') continue;
        const dx = Math.abs(cellX(i) - this.x), dy = 0.004 + j * CH - this.y;
        if (dx < 0.0055 && Math.abs(dy) < 0.034) { this.heat[k] += dt * 9; info.cutting = true; if (this.heat[k] >= 1) hit.push(k); }
      }
      if (hit.length) g.grind(hit);
      // Zu weit nach oben gezogen: Die Scheibe schneidet in den Ziegel selbst
      const intoTile = this.y > 0.058;
      if (intoTile) { t.stress += dt * 0.9; info.cutting = true; }
      if (info.cutting) { t.stress += dt * Math.max(0, v - 0.16) * 3.2; this.puff(4); }
      this.draw(g);
    }
    if (!info.cutting) t.stress = Math.max(0, t.stress - dt * 0.12);
    const p = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < 600; k++) { if (this.life[k] <= 0) { if (this.life[k] > -1) { p.setX(k, 99); this.life[k] = -2; } continue; } this.life[k] -= dt; p.setXYZ(k, p.getX(k) + this.vel[k * 3] * dt, p.getY(k) + this.vel[k * 3 + 1] * dt, p.getZ(k) + this.vel[k * 3 + 2] * dt); }
    p.needsUpdate = true;
    info.stress = t.stress; info.broken = t.stress >= 1;
    if (arm !== null) {
      let z = 0, h = 0;
      for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) { const inZ = inZone(i, arm), gone = t.cut[j * NC + i] === '1'; if (inZ) { z++; if (gone) h++; } else if (gone && Math.abs(cellX(i) - arm) > 0.032) info.over++; }
      info.done = h / z;
      const d = this.x - arm; info.off = Math.abs(d) <= NOTCH + 0.006 ? 0 : d;
    }
    return info;
  }
  dispose(): void { this.cam.remove(this.group); }
}
