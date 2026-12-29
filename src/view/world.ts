import * as THREE from 'three';
import { groundY, hash, hasTile, colCenter, rafters, RAFTER_W, roofOf, roofQ, sgn, tileKey, toWorld } from '../sim/geometry';
import { cableEnd, eDist, scaffolds } from '../sim/slots';
import type { House, Side, State, V3 } from '../sim/types';
import { canvasTex, Geo, noiseTex, tileGeometry, TILE_LEN, TILE_ZL, TILE_ZU } from './geo';

const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });

/** Haus, Gelände, Lagerplatz und Dachpfannen */
export class World {
  readonly scene = new THREE.Scene();
  readonly sun: THREE.DirectionalLight;
  private tiles: Record<Side, THREE.InstancedMesh>;
  private extra = new THREE.Group();
  private laid = new THREE.Group();
  readonly tileMat: THREE.MeshStandardMaterial;
  private tileGeo = tileGeometry(true);
  private rain: THREE.LineSegments | null = null;
  private leakGroup = new THREE.Group();
  private hemi: THREE.HemisphereLight;
  depot: V3;
  constructor(readonly h: House) {
    const s = this.scene;
    s.background = skyTex(); s.fog = new THREE.Fog('#cfe0ea', 60, 190);
    this.hemi = new THREE.HemisphereLight('#dcecff', '#8a8a6a', 1.5); s.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff1d8', 3.1);
    this.sun.position.set(14, 24, 20); this.sun.castShadow = true;
    const c = this.sun.shadow.camera; c.left = -17; c.right = 17; c.top = 17; c.bottom = -17; c.far = 70;
    this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.025;
    s.add(this.sun);
    this.tileMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 });
    this.depot = [0, groundY(h, 0), h.D / 2 + 6.4];
    this.ground(); this.house(); this.depotMesh();
    this.tiles = { S: this.tileMesh('S'), N: this.tileMesh('N') };
    s.add(this.extra, this.laid, this.leakGroup);
  }

  private add(g: Geo, mat: THREE.Material = vc, shadow = true): THREE.Mesh {
    const m = new THREE.Mesh(g.build(), mat); m.castShadow = shadow; m.receiveShadow = true; this.scene.add(m); return m;
  }

  private ground(): void {
    const h = this.h, plane = (w: number, d: number, seg: number, mat: THREE.Material, lift: number, z = 0) => {
      const g = new THREE.PlaneGeometry(w, d, seg, 1); g.rotateX(-Math.PI / 2);
      const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, groundY(h, p.getX(i)) + lift);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.position.z = z; m.receiveShadow = true; this.scene.add(m);
    };
    plane(320, 320, 2, new THREE.MeshStandardMaterial({ map: noiseTex('#7c9a52', 0.16, 256, [70, 70]), roughness: 1 }), -0.012);
    plane(h.L + 7, h.D + 6, 2, new THREE.MeshStandardMaterial({ map: noiseTex('#a69f92', 0.3, 256, [7, 6]), roughness: 1 }), -0.004);
    plane(h.L + 12, 5.5, 2, new THREE.MeshStandardMaterial({ map: noiseTex('#98928a', 0.22, 256, [9, 3]), roughness: 1 }), 0, h.D / 2 + 6.2);
    plane(260, 6, 2, new THREE.MeshStandardMaterial({ map: noiseTex('#5d6166', 0.14, 256, [60, 2]), roughness: 1 }), -0.006, h.D / 2 + 13);
    const trees = new Geo();
    for (let i = 0; i < 46; i++) {
      const a = hash(`t${i}`) * Math.PI * 2, r = 24 + hash(`q${i}`) * 55, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(z - (h.D / 2 + 13)) < 5) continue;
      const y = groundY(h, x), k = 0.8 + hash(`k${i}`) * 0.9, col = ['#4f7a3a', '#5d8a42', '#466f3a', '#6b8f45'][i % 4];
      trees.tube([x, y, z], [x, y + 2 * k, z], 0.2 * k, '#6b4f35', 6, 0.13 * k);
      if (i % 3 === 0) for (let j = 0; j < 3; j++) trees.tube([x, y + (1.2 + j * 1.5) * k, z], [x, y + (3.4 + j * 1.5) * k, z], (1.7 - j * 0.45) * k, col, 8, 0.05);
      else { trees.sphere(1.6 * k, col, x, y + 3.2 * k, z, 9); trees.sphere(1.2 * k, col, x + 0.9 * k, y + 2.7 * k, z + 0.4, 8); trees.sphere(1.1 * k, col, x - 0.8 * k, y + 3.6 * k, z - 0.5, 8); }
    }
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + 0.3; trees.sphere(34 + hash(`h${i}`) * 20, '#86a27a', Math.cos(a) * 165, -26, Math.sin(a) * 165, 14); }
    this.add(trees);
    // Nachbarhäuser
    const nb = new Geo();
    for (const [x, z, w, c] of [[-34, -8, 10, '#e4dccb'], [36, -4, 11, '#d9d4cc'], [-26, 34, 9, '#efe8da'], [30, 36, 10, '#dfd2bd']] as const) {
      const y = groundY(h, x); nb.box(w, 5, 8, c, x, y + 2.5, z);
      for (const s of [-1, 1]) nb.box(w + 0.8, 0.2, 5.9, '#8a4a36', x, y + 6.4, z + s * 2.2, [s * 0.62, 0, 0]);
      nb.box(w - 0.1, 2.9, 4.2, c, x, y + 5, z);
    }
    this.add(nb);
  }

  private house(): void {
    const h = this.h, f = roofOf(h), yb = Math.min(groundY(h, -h.L / 2), groundY(h, h.L / 2)) - 0.6, drop = 0.18 / f.cos;
    const sh = new THREE.Shape([new THREE.Vector2(-h.D / 2, yb), new THREE.Vector2(h.D / 2, yb), new THREE.Vector2(h.D / 2, h.wallH - drop), new THREE.Vector2(0, f.ridgeY - drop), new THREE.Vector2(-h.D / 2, h.wallH - drop)]);
    const wg = new THREE.ExtrudeGeometry(sh, { depth: h.L, bevelEnabled: false }); wg.rotateY(-Math.PI / 2); wg.translate(h.L / 2, 0, 0);
    const wall = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ map: noiseTex(h.wall, 0.07, 256, [0.5, 0.5]), roughness: 0.95 }));
    wall.castShadow = wall.receiveShadow = true; this.scene.add(wall);
    const g = new Geo(), wood = '#b88a57';
    for (const side of ['S', 'N'] as Side[]) {
      const m = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(...roofQ(h, side)));
      const rot = new THREE.Euler().setFromRotationMatrix(m), r: [number, number, number] = [rot.x, rot.y, rot.z];
      const put = (w: number, len: number, d: number, col: string, u: number, v: number, n: number) => { const p = toWorld(h, side, u, v, n); g.box(w, len, d, col, p[0], p[1], p[2], r); };
      for (const u of rafters(h, side)) put(RAFTER_W, f.slope, 0.17, '#c79a63', u, f.slope / 2, -0.085);
      put(2 * h.L / 2, f.slope - 0.1, 0.01, '#3a3029', 0, f.slope / 2, -0.172);
      for (let i = 0; i < f.rows; i++) {
        const v = i * f.cl + 0.045; let a = -f.half;
        const cuts = h.obstacles.filter((o) => o.side === side && v > o.v0 && v < o.v1).sort((x, y) => x.u0 - y.u0);
        for (const o of cuts) { put(o.u0 - a, 0.05, 0.03, wood, (a + o.u0) / 2, v, 0.015); a = o.u1; }
        put(f.half - a, 0.05, 0.03, wood, (a + f.half) / 2, v, 0.015);
      }
      for (const e of [-1, 1]) put(0.03, f.slope + 0.02, 0.24, h.trim, e * (f.half + 0.012), f.slope / 2, 0.0);
      // Rinne
      const p = toWorld(h, side, 0, 0, -0.02), z = p[2] + sgn(side) * 0.07;
      g.tube([-f.half - 0.02, p[1] - 0.04, z], [f.half + 0.02, p[1] - 0.04, z], 0.06, '#9aa3aa', 10);
      const fx = -h.L / 2 + 0.12, zz = sgn(side) * (h.D / 2 + 0.06);
      g.tube([fx, p[1] - 0.05, z], [fx, p[1] - 0.45, zz], 0.035, '#9aa3aa').tube([fx, p[1] - 0.45, zz], [fx, yb, zz], 0.035, '#9aa3aa');
    }
    // Firstziegel
    for (let x = -f.half + 0.16; x < f.half; x += 0.33) g.tube([x - 0.18, f.ridgeY + 0.05, 0], [x + 0.18, f.ridgeY + 0.065, 0], 0.125, h.tile, 10);
    // Fenster und Türen
    const win = (x: number, y: number, s: number, w = 1.1, hh = 1.2) => { const z = s * (h.D / 2 + 0.012); g.box(w + 0.16, hh + 0.16, 0.05, '#fbfbf9', x, y, z).box(w, hh, 0.06, '#54697a', x, y, z).box(0.05, hh, 0.07, '#fbfbf9', x, y, z).box(w + 0.3, 0.05, 0.16, '#c9c3b8', x, y - hh / 2 - 0.1, z); };
    const floors = h.wallH > 4 ? [1.5, 4.0] : [1.45], nWin = Math.max(2, Math.round(h.L / 3));
    for (const s of [-1, 1]) for (const [fi, y] of floors.entries()) for (let i = 0; i < nWin; i++) {
      const x = -h.L / 2 + (h.L * (i + 0.5)) / nWin;
      if (h.id !== 'garage' && s === 1 && fi === 0 && i === 1) { g.box(1.15, 2.2, 0.07, '#fbfbf9', x, groundY(h, x) + 1.1, h.D / 2 + 0.01).box(1.0, 2.08, 0.09, h.trim, x, groundY(h, x) + 1.05, h.D / 2 + 0.01); continue; }
      win(x, y + (h.id === 'garage' ? 0.1 : 0), s, h.id === 'garage' ? 0.9 : 1.1, h.id === 'garage' ? 0.6 : 1.2);
    }
    if (h.id === 'garage') { g.box(0.06, 2.2, 2.6, '#6b7178', -h.L / 2 - 0.01, 1.1, 0); for (let i = 1; i < 8; i++) g.box(0.07, 0.012, 2.6, '#4c5157', -h.L / 2 - 0.012, i * 0.275, 0); }
    // Zählerschrank
    const e = eDist(h, null as never);
    g.box(0.24, 0.95, 0.6, '#c7ccd1', e.cab[0] + 0.11, e.cab[1], e.cab[2]).box(0.245, 0.9, 0.55, '#dfe3e6', e.cab[0] + 0.115, e.cab[1], e.cab[2]).box(0.25, 0.09, 0.03, '#444b52', e.cab[0] + 0.12, e.cab[1], e.cab[2] + 0.2).box(0.246, 0.16, 0.16, '#f2c230', e.cab[0] + 0.117, e.cab[1] + 0.24, e.cab[2]);
    g.box(0.5, 0.04, 2.9, h.trim, e.cab[0] + 0.24, e.cab[1] + 0.95, 0.4);
    this.add(g);
    // Kamin und Gaube
    for (const o of h.obstacles) {
      const s = sgn(o.side), lo = toWorld(h, o.side, 0, o.v0, 0), hi = toWorld(h, o.side, 0, o.v1, 0), x = (o.u0 + o.u1) / 2, w = o.u1 - o.u0, og = new Geo();
      if (o.kind === 'chimney') {
        const top = f.ridgeY + 0.7, y0 = lo[1] - 0.3, z = (lo[2] + hi[2]) / 2, d = Math.abs(lo[2] - hi[2]);
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, top - y0, d), new THREE.MeshStandardMaterial({ map: brickTex([w * 1.6, (top - y0) * 1.6]), roughness: 0.95 }));
        b.position.set(x, (top + y0) / 2, z); b.castShadow = b.receiveShadow = true; this.scene.add(b);
        og.box(w + 0.14, 0.09, d + 0.14, '#9c9a95', x, top + 0.04, z).tube([x, top, z], [x, top + 0.35, z], 0.11, '#a65b3f', 12);
        og.box(w + 0.1, 0.02, 0.22, '#7d858c', x, lo[1] + 0.1, lo[2] + s * 0.05);
      } else {
        const y0 = lo[1] - 0.2, y1 = hi[1] + 0.12, d = Math.abs(lo[2] - hi[2]), z = (lo[2] + hi[2]) / 2;
        og.box(w, y1 - y0, d, h.wall, x, (y0 + y1) / 2, z).box(w + 0.3, 0.1, d + 0.25, '#6e767d', x, y1 + 0.05, z + s * 0.08);
        const zf = lo[2] + s * 0.012;
        og.box(1.9, 1.2, 0.05, '#fbfbf9', x, y0 + 1.15, zf).box(1.75, 1.05, 0.06, '#54697a', x, y0 + 1.15, zf).box(0.06, 1.05, 0.07, '#fbfbf9', x, y0 + 1.15, zf);
      }
      this.add(og);
    }
  }

  private depotMesh(): void {
    const [x, y, z] = this.depot, g = new Geo(), pal = (px: number, pz: number) => { for (let i = 0; i < 5; i++) g.box(1.2, 0.02, 0.12, '#b8925c', px, y + 0.14, pz - 0.34 + i * 0.17); for (const k of [-0.5, 0, 0.5]) g.box(0.1, 0.12, 0.8, '#a27f4d', px + k, y + 0.07, pz); };
    pal(x - 3, z); pal(x - 1.4, z); pal(x + 0.2, z); pal(x + 1.8, z);
    for (let i = 0; i < 14; i++) g.tube([x - 3.9, y + 0.19 + Math.floor(i / 5) * 0.05, z - 0.25 + (i % 5) * 0.1], [x - 2, y + 0.19 + Math.floor(i / 5) * 0.05, z - 0.25 + (i % 5) * 0.1], 0.024, '#b4bbc1');
    for (let i = 0; i < 6; i++) g.box(1.15, 0.05, 0.3, i % 2 ? '#c79a5e' : '#bd8f52', x - 1.4, y + 0.18 + Math.floor(i / 2) * 0.055, z - 0.17 + (i % 2) * 0.34);
    for (let i = 0; i < 8; i++) g.box(1.134, 0.03, 0.75, i % 2 ? '#14213c' : '#c9ced4', x + 0.2, y + 0.17 + i * 0.032, z);
    g.box(0.55, 0.3, 0.38, '#2f6fb0', x + 1.5, y + 0.3, z).box(0.55, 0.3, 0.38, '#d8402c', x + 2.1, y + 0.3, z).box(0.4, 0.22, 0.3, '#f0b429', x + 1.8, y + 0.56, z);
    // Transporter
    const vx = x + 5.6, vy = y + groundY(this.h, vx) - y;
    g.box(3.1, 1.75, 1.9, '#f4f5f6', vx, vy + 1.28, z + 0.2).box(1.2, 1.05, 1.85, '#f4f5f6', vx + 2.1, vy + 0.93, z + 0.2).box(0.75, 0.62, 1.7, '#3f5262', vx + 1.75, vy + 1.65, z + 0.2, [0, 0, -0.45]).box(1.9, 0.5, 0.02, '#e07b2a', vx - 0.2, vy + 1.4, z - 0.76);
    for (const wx of [-1, 1.9]) for (const wz of [-0.72, 1.12]) g.tube([vx + wx, vy + 0.36, z + wz - 0.12], [vx + wx, vy + 0.36, z + wz + 0.12], 0.36, '#23262a', 16);
    g.tube([x - 4.4, y, z - 0.3], [x - 4.4, y + 1.9, z - 0.3], 0.03, '#8b949c');
    this.add(g);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.42, 0.03), new THREE.MeshStandardMaterial({ map: canvasTex(440, 168, (c) => { c.fillStyle = '#ffb020'; c.fillRect(0, 0, 440, 168); c.fillStyle = '#1d2329'; c.font = 'bold 62px sans-serif'; c.textAlign = 'center'; c.fillText('Lagerplatz', 220, 105); }) }));
    sign.position.set(x - 4.4, y + 1.85, z - 0.32); sign.rotation.y = Math.PI; sign.castShadow = true;
    const s2 = sign.clone(); s2.rotation.y = 0; s2.position.z += 0.05; this.scene.add(sign, s2);
  }

  private tileMesh(side: Side): THREE.InstancedMesh {
    const h = this.h, f = roofOf(h), m = new THREE.InstancedMesh(this.tileGeo, this.tileMat, f.cols * f.rows), base = new THREE.Color(h.tile), c = new THREE.Color();
    for (let r = 0; r < f.rows; r++) for (let k = 0; k < f.cols; k++) {
      const v = hash(`${side}${k}.${r}`); c.copy(base).offsetHSL((v - 0.5) * 0.012, (v - 0.5) * 0.08, (hash(`l${k}.${r}`) - 0.5) * 0.07);
      m.setColorAt(r * f.cols + k, c);
    }
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m);
    return m;
  }

  sync(st: State): void {
    const h = this.h, f = roofOf(h), m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0);
    for (const side of ['S', 'N'] as Side[]) {
      const mesh = this.tiles[side], q = new THREE.Quaternion(...roofQ(h, side)), tilt = Math.atan2(TILE_ZL - TILE_ZU, TILE_LEN);
      const qt = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -tilt));
      const ql = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -tilt - 0.075));
      const sx = f.cw / 0.3;
      for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
        const t = st.tiles[tileKey(side, c, r)], gone = !hasTile(h, side, c, r) || t?.out || t?.vent, last = r === f.rows - 1;
        const p = toWorld(h, side, colCenter(h, c), r * f.cl, TILE_ZL + (t?.lifted ? 0.03 : 0));
        one.set(sx, last ? Math.min(1, (f.slope - r * f.cl) / TILE_LEN) : 1, 1);
        m.compose(new THREE.Vector3(...p), t?.lifted ? ql : qt, gone ? zero : one);
        mesh.setMatrixAt(r * f.cols + c, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    // Lift, DC-Leitung an der Wand
    this.extra.clear();
    const g = new Geo(); let any = false;
    if (st.wasReleased) for (const l of this.lifts(st)) {
      any = true; const s = sgn(l.side), gx = l.p[0], gy = groundY(h, gx), z0 = l.p[2] + s * 1.2;
      for (const d of [-0.28, 0.28]) g.tube([gx + d, gy, z0], [gx + d, l.p[1] + 0.2, l.p[2] + s * 0.62], 0.03, '#d8402c');
      const n = 9; for (let i = 0; i <= n; i++) { const t = i / n; g.tube([gx - 0.28, gy + (l.p[1] + 0.2 - gy) * t, z0 + (l.p[2] + s * 0.62 - z0) * t], [gx + 0.28, gy + (l.p[1] + 0.2 - gy) * t, z0 + (l.p[2] + s * 0.62 - z0) * t], 0.014, '#c9ced4', 6); }
      g.box(0.8, 0.05, 0.55, '#f0b429', gx, l.p[1] + 0.1, l.p[2] + s * 0.68).box(0.35, 0.22, 0.35, '#2f6fb0', gx - 0.18, l.p[1] + 0.24, l.p[2] + s * 0.68).box(0.3, 0.18, 0.3, '#d8402c', gx + 0.2, l.p[1] + 0.22, l.p[2] + s * 0.68);
    }
    const e = eDist(h, st);
    for (const side of h.sides) if (st.parts[`dc:${side}`]) {
      any = true; const z = side === 'S' ? 0.72 : 0.32, top = f.ridgeY - Math.abs(z) * f.tan - 0.4;
      g.tube([e.inv[0] + 0.02, top, z], [e.inv[0] + 0.02, e.inv[1] + 0.36, z], 0.02, '#5b636b');
      g.box(0.05, 0.05, 0.05, '#5b636b', e.inv[0] + 0.02, e.inv[1] + 0.34, z);
      // Beide Adern hängen hinter dem Wechselrichter herunter. Ohne Stecker schaut das blanke Kupfer heraus.
      for (const pol of ['+', '-'] as const) {
        const [x, y, zz] = cableEnd(h, st, side, pol), c = pol === '+' ? '#b3281e' : '#1c2126', w = e.inv[0] + 0.012;
        g.tube([w, e.inv[1] + 0.32, z], [w, e.inv[1], zz + 0.035], 0.005, c, 6).tube([w, e.inv[1], zz + 0.035], [w, y - 0.33, zz + 0.035], 0.005, c, 6).tube([w, y - 0.33, zz + 0.035], [x, y - 0.35, zz], 0.005, c, 6);
        if (!st.parts[`mc4:${side}:${pol}`]) g.tube([x, y - 0.35, zz], [x, y, zz], 0.005, c, 6).tube([x, y, zz], [x, y + 0.03, zz], 0.0035, '#d98e4a', 6);
      }
    }
    if (any) { const mm = new THREE.Mesh(g.build(), vc); mm.castShadow = true; this.extra.add(mm); }
    this.syncLaid(st);
  }
  syncLaid(st: State): void {
    this.laid.clear();
    const mat = this.tileMat.clone(); mat.color.set(this.h.tile);
    for (const t of st.laid) {
      const m = new THREE.Mesh(this.tileGeo, mat);
      if (t.side) { m.quaternion.set(...roofQ(this.h, t.side)); m.position.set(...toWorld(this.h, t.side, t.u, t.v - 0.18, 0.14)); }
      else { m.rotation.x = -Math.PI / 2; m.position.set(t.p[0], t.p[1] + 0.025, t.p[2] + 0.2); }
      m.castShadow = true; this.laid.add(m);
    }
  }
  lifts(st: State): { side: Side; p: V3 }[] {
    return st.wasReleased ? scaffolds(this.h, st).map((s) => ({ side: s.side, p: [s.x[0] + 0.55, s.base + s.levels * 2, sgn(s.side) * s.outer] as V3 })) : [];
  }
  heldTileGeo(): THREE.BufferGeometry { return this.tileGeo; }

  /** Schatten folgt dem Spieler nur grob, damit er nicht flimmert */
  focus(p: THREE.Vector3): void {
    const x = Math.round(p.x / 3) * 3, z = Math.round(p.z / 3) * 3 * 0.5;
    this.sun.target.position.set(x * 0.6, 2, z); this.sun.target.updateMatrixWorld();
    this.sun.position.set(x * 0.6 + 14, 26, z + 20);
  }

  setRain(on: boolean, leaks: V3[] = []): void {
    this.leakGroup.clear();
    if (!on) { if (this.rain) { this.scene.remove(this.rain); this.rain = null; } this.sun.intensity = 3.1; this.hemi.intensity = 1.5; this.scene.background = skyTex(); this.scene.fog = new THREE.Fog('#cfe0ea', 60, 190); return; }
    const n = 2600, a = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = (Math.random() - 0.5) * 40, y = Math.random() * 18, z = (Math.random() - 0.5) * 40; a.set([x, y, z, x + 0.03, y - 0.4, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#c9dbea', transparent: true, opacity: 0.5 })); this.rain.frustumCulled = false; this.scene.add(this.rain);
    this.sun.intensity = 0.7; this.hemi.intensity = 1.3; this.scene.background = new THREE.Color('#8b98a3'); this.scene.fog = new THREE.Fog('#8b98a3', 20, 90);
    const mat = new THREE.MeshBasicMaterial({ color: '#2f8fff', transparent: true, opacity: 0.85, depthTest: false });
    for (const p of leaks) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), mat); m.position.set(p[0], p[1] + 0.12, p[2]); m.renderOrder = 9; this.leakGroup.add(m); }
  }
  tick(dt: number, cam: THREE.Vector3): void {
    if (!this.rain) return;
    const p = this.rain.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 2) { let y = p.getY(i) - dt * 13; if (y < 0) y += 18; p.setY(i, y); p.setY(i + 1, y - 0.4); }
    p.needsUpdate = true; this.rain.position.set(cam.x, cam.y - 8, cam.z);
    this.leakGroup.children.forEach((m, i) => m.scale.setScalar(0.8 + 0.35 * Math.sin(performance.now() / 200 + i)));
  }
  dispose(): void {
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
  }
}
let sky: THREE.Texture | null = null;
function skyTex(): THREE.Texture {
  if (sky) return sky;
  sky = canvasTex(1024, 512, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, '#4f8fcb'); g.addColorStop(0.42, '#a9cfe8'); g.addColorStop(0.52, '#dfe9ea'); g.addColorStop(1, '#cfe0ea'); c.fillStyle = g; c.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 16; i++) { const x = hash(`c${i}`) * 1024, y = 90 + hash(`d${i}`) * 120; for (let j = 0; j < 9; j++) { const r = 14 + hash(`e${i}${j}`) * 26, px = x + (j - 4) * 17, gg = c.createRadialGradient(px, y, 1, px, y, r); gg.addColorStop(0, 'rgba(255,255,255,.55)'); gg.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gg; c.fillRect(px - r, y - r, r * 2, r * 2); } }
  });
  sky.mapping = THREE.EquirectangularReflectionMapping;
  return sky;
}
function brickTex(rep: [number, number]): THREE.Texture {
  return canvasTex(256, 256, (c) => { c.fillStyle = '#b9ada0'; c.fillRect(0, 0, 256, 256); for (let r = 0; r < 8; r++) for (let k = -1; k < 4; k++) { c.fillStyle = ['#9b4a36', '#a65440', '#8d4232', '#b0604a'][(r * 3 + k + 4) % 4]; c.fillRect(k * 64 + (r % 2) * 32 + 2, r * 32 + 2, 60, 28); } }, rep);
}
