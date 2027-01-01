import * as THREE from 'three';
import type { Item, Part, Slot } from '../sim/types';
import { canvasTex, Geo, tileGeometry } from './geo';

const GALV = '#b4bbc1', ALU = '#d5dade', STEEL = '#c4cad0', WOOD = '#c79a5e', RED = '#d8402c', BLACK = '#22262b', DARK = '#8b949c', YELLOW = '#f0b429';

export const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.5 });
const moduleMat = new THREE.MeshPhysicalMaterial({ roughness: 0.22, metalness: 0.1, clearcoat: 0.8, clearcoatRoughness: 0.12, map: moduleTex() });
const netMat = new THREE.MeshStandardMaterial({ map: netTex(), transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 0.9 });
const signMat = new THREE.MeshStandardMaterial({ map: signTex(), roughness: 0.6 });

function moduleTex(): THREE.Texture {
  return canvasTex(660, 1024, (c) => {
    c.fillStyle = '#101318'; c.fillRect(0, 0, 660, 1024);
    c.fillStyle = '#c9ced4'; c.fillRect(0, 0, 660, 10); c.fillRect(0, 1014, 660, 10); c.fillRect(0, 0, 10, 1024); c.fillRect(650, 0, 10, 1024);
    const w = 104, h = 54;
    for (let y = 0; y < 18; y++) for (let x = 0; x < 6; x++) {
      const px = 18 + x * w, py = 18 + y * h + (y > 8 ? 12 : 0), g = c.createLinearGradient(px, py, px + w, py + h);
      g.addColorStop(0, '#16233f'); g.addColorStop(1, '#0d1730'); c.fillStyle = g; c.fillRect(px + 1.5, py + 1.5, w - 3, h - 3);
      c.fillStyle = 'rgba(190,205,225,.22)'; for (let k = 1; k < 9; k++) c.fillRect(px + (k * w) / 9, py + 1, 1, h - 2);
    }
  });
}
function netTex(): THREE.Texture {
  return canvasTex(64, 64, (c) => { c.clearRect(0, 0, 64, 64); c.strokeStyle = '#e8762c'; c.lineWidth = 7; c.strokeRect(0, 0, 64, 64); }, [26, 20]);
}
function signTex(): THREE.Texture {
  return canvasTex(256, 340, (c) => {
    c.fillStyle = '#1f9d55'; c.fillRect(0, 0, 256, 340); c.fillStyle = '#fff'; c.textAlign = 'center';
    c.font = 'bold 34px sans-serif'; c.fillText('GERÜST', 128, 60); c.font = 'bold 27px sans-serif'; c.fillText('FREIGEGEBEN', 128, 98);
    c.fillRect(24, 125, 208, 180); c.fillStyle = '#223'; c.font = '19px sans-serif'; c.textAlign = 'left';
    ['Bauart: Rahmengerüst', 'Lastklasse 3', 'Breitenklasse W06', 'Dachfanggerüst', 'Geprüft: heute'].forEach((t, i) => c.fillText(t, 36, 158 + i * 31));
  });
}

export interface PartShape { key: string; mat: THREE.Material; make: () => THREE.BufferGeometry }
const tileMats = new Map<string, THREE.Material>();
const r2 = (x: number): number => Math.round(x * 200) / 200;

/** Form eines Teils. Gleiche Schlüssel werden gebündelt gezeichnet. */
export function shapeOf(p: Slot | Part, tileColor: string): PartShape {
  const q = p as Part, L = p.len ?? 1, S = (key: string, make: (g: Geo) => Geo, mat: THREE.Material = metal): PartShape => ({ key, mat, make: () => make(new Geo()).build() });
  switch (p.item) {
    case 'pad': return S('pad', (g) => g.box(0.34, 0.04, 0.24, '#a9814c', 0, 0.02, 0));
    case 'spindle': {
      const a = r2(q.adj ?? 0.18);
      return S(`spindle${a}`, (g) => g.box(0.15, 0.01, 0.15, GALV, 0, 0.005, 0).tube([0, 0, 0], [0, a + 0.1, 0], 0.017, DARK).tube([0, a - 0.025, 0], [0, a, 0], 0.034, YELLOW, 10).box(0.16, 0.014, 0.02, YELLOW, 0, a - 0.012, 0));
    }
    case 'frame': return S('frame', (g) => {
      for (const s of [-1, 1]) { g.tube([0, 0, s * 0.365], [0, 2, s * 0.365], 0.024, GALV); g.tube([0, 1.62, s * 0.365], [0, 1.95, s * 0.12], 0.014, GALV); g.box(0.06, 0.05, 0.06, YELLOW, 0, 1.02, s * 0.365); }
      return g.tube([0, 1.96, -0.365], [0, 1.96, 0.365], 0.022, GALV).tube([0, 0.12, -0.365], [0, 0.12, 0.365], 0.014, GALV);
    });
    case 'post': return S('post', (g) => g.tube([0, 0, 0], [0, 2, 0], 0.024, GALV).box(0.06, 0.05, 0.06, YELLOW, 0, 0.52, 0).box(0.06, 0.05, 0.06, YELLOW, 0, 1.02, 0));
    case 'bolt': return S('bolt', (g) => g.tube([-0.055, 0, 0], [0.06, 0, 0], 0.009, RED).tube([0.06, 0, 0], [0.072, 0, 0], 0.018, RED).torus(0.03, 0.004, RED, -0.05, -0.03, 0, Math.PI / 2));
    case 'ledger': return S(`ledger${L}`, (g) => g.tube([-L / 2, 0, 0], [L / 2, 0, 0], 0.024, GALV).box(0.07, 0.07, 0.08, DARK, -L / 2 + 0.03).box(0.07, 0.07, 0.08, DARK, L / 2 - 0.03));
    case 'diag': return S(`diag${L}`, (g) => g.tube([-L / 2, -0.85, 0], [L / 2, 0.85, 0], 0.021, GALV).box(0.06, 0.07, 0.07, DARK, -L / 2 + 0.02, -0.84).box(0.06, 0.07, 0.07, DARK, L / 2 - 0.02, 0.84));
    case 'deck': return S(`deck${L}`, (g) => g.box(L - 0.05, 0.02, 0.29, WOOD, 0, 0.035, 0).box(L - 0.02, 0.05, 0.018, ALU, 0, 0.02, 0.152).box(L - 0.02, 0.05, 0.018, ALU, 0, 0.02, -0.152).box(0.03, 0.05, 0.3, ALU, -L / 2 + 0.03, 0.02).box(0.03, 0.05, 0.3, ALU, L / 2 - 0.03, 0.02));
    // Im Lager liegt der Durchstieg mit eingeklappter Leiter, das Netz als Rolle
    case 'hatch': if (p.key.startsWith('lager')) return S(`hatchlager${L}`, (g) => { g.box(L - 0.1, 0.02, 0.62, WOOD, 0, 0.035, 0); for (const z of [-0.16, 0.16]) g.tube([-1, 0.07, z], [1, 0.07, z], 0.016, ALU); for (let i = 0; i < 8; i++) g.tube([-0.9 + i * 0.25, 0.07, -0.16], [-0.9 + i * 0.25, 0.07, 0.16], 0.012, ALU, 6); for (const z of [-0.32, 0.32]) g.box(L - 0.02, 0.05, 0.018, ALU, 0, 0.02, z); return g; });
      return S(`hatch${L}`, (g) => {
      const o = 0.75, s = L - 0.1 - o;
      g.box(s, 0.02, 0.62, WOOD, -L / 2 + 0.05 + s / 2, 0.035, 0).box(L - 0.02, 0.05, 0.018, ALU, 0, 0.02, 0.32).box(L - 0.02, 0.05, 0.018, ALU, 0, 0.02, -0.32).box(0.05, 0.05, 0.62, ALU, L / 2 - 0.05, 0.02);
      g.box(0.03, 0.6, 0.55, '#b88a4e', L / 2 - 0.06, 0.35, 0);
      const A: [number, number] = [-0.15, -1.98], B: [number, number] = [L / 2 - 0.35, 0.02];
      for (const z of [-0.16, 0.16]) g.tube([A[0], A[1], z], [B[0], B[1], z], 0.016, ALU);
      for (let i = 1; i < 8; i++) { const t = i / 8, x = A[0] + (B[0] - A[0]) * t, y = A[1] + (B[1] - A[1]) * t; g.tube([x, y, -0.16], [x, y, 0.16], 0.012, ALU); }
      return g;
    });
    case 'guard': return S(`guard${L}`, (g) => g.tube([-L / 2, 0, 0], [L / 2, 0, 0], 0.019, ALU).box(0.05, 0.05, 0.05, DARK, -L / 2 + 0.02).box(0.05, 0.05, 0.05, DARK, L / 2 - 0.02));
    case 'toe': return S(`toe${L}`, (g) => g.box(L - 0.02, 0.15, 0.024, '#d9b071'));
    case 'hole': return S('hole', (g) => g.tube([0, 0, 0], [0, 0, 0.006], 0.013, '#15110d', 12).tube([0, 0, 0], [0, 0, 0.003], 0.024, '#8d8274', 12));
    case 'ring': return S('ring', (g) => g.tube([0, 0, 0], [0, 0, 0.06], 0.008, STEEL).torus(0.028, 0.007, STEEL, 0, 0, 0.085, Math.PI / 2));
    case 'holder': return S(`holder${r2(L)}`, (g) => g.tube([0.05, 0, -L / 2 + 0.05], [0.05, 0, L / 2], 0.022, GALV).box(0.08, 0.07, 0.07, DARK, 0.02, 0, L / 2 - 0.05).box(0.08, 0.07, 0.07, DARK, 0.02, 0, L / 2 - 0.77));
    case 'net': if (p.key.startsWith('lager')) return S('netzrolle', (g) => g.tube([0, 0, -0.55], [0, 0, 0.55], 0.09, '#e8762c', 12));
      return { key: `net${L}`, mat: netMat, make: () => new THREE.PlaneGeometry(L, 1.98) };
    case 'sign': return { key: 'sign', mat: signMat, make: () => new THREE.BoxGeometry(0.36, 0.48, 0.012) };
    case 'hook': {
      const o = r2(q.off ?? 0), sh = q.shims ?? 0;
      return S(`hook${o}_${sh}`, (g) => {
        const z0 = 0.003 * sh;
        if (sh) g.box(0.09, 0.17, Math.max(0.002, z0), '#d9b173', 0, 0.195, z0 / 2);
        g.box(0.082, 0.165, 0.006, STEEL, 0, 0.195, z0 + 0.004);
        for (const [x, v] of [[-0.02, 0.155], [0.02, 0.155], [-0.02, 0.235], [0.02, 0.235]]) g.tube([x, v, z0 + 0.006], [x, v, z0 + 0.0085], 0.0075, '#23272b', 10);
        if (Math.abs(o) > 0.02) g.box(Math.abs(o) + 0.03, 0.03, 0.007, STEEL, o / 2, 0.128, z0 + 0.008);
        const pts: [number, number][] = [[0.128, 0.01 + z0], [0.085, 0.062], [-0.03, 0.066], [-0.045, 0.095], [-0.03, 0.134], [0.125, 0.134]];
        for (let i = 0; i + 1 < pts.length; i++) {
          const [a, b] = [pts[i], pts[i + 1]], dy = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dy, dz) + 0.006;
          g.box(0.03, len, 0.007, STEEL, o, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, [Math.atan2(dz, dy), 0, 0]);
        }
        return g;
      });
    }
    case 'shim': return S('shim', (g) => g.box(0.09, 0.17, 0.004, '#d9b173', -0.02, 0, 0, [0, 0, 0.15]).box(0.09, 0.17, 0.004, '#c99f5f', 0.02, 0, 0.006, [0, 0, -0.12]));
    case 'screw': { const t = Math.round((q.tight ?? 0) * 10) / 10, z = 0.06 * (1 - t); return S(`screw${t}`, (g) => { g.tube([0, 0, z - 0.002], [0, 0, z + 0.004], 0.0115, '#e2b33c', 12).tube([0, 0, z + 0.004], [0, 0, z + 0.0045], 0.005, '#3a3014', 6); if (z > 0.002) g.tube([0, 0, -0.005], [0, 0, z], 0.004, '#c99a2e', 6); return g; }); }
    case 'rail': return S(`rail${r2(L)}`, (g) => g.box(L, 0.036, 0.034, ALU, 0, 0, 0).box(L - 0.001, 0.012, 0.0345, '#6d757d', 0, 0, 0.0008).box(L - 0.001, 0.0365, 0.008, '#a9b1b8', 0, 0, 0));
    case 'joiner': return S('joiner', (g) => g.box(0.2, 0.05, 0.024, '#7d868e', 0, 0, -0.003).tube([-0.05, -0.028, 0], [-0.05, 0.028, 0], 0.006, BLACK, 6).tube([0.05, -0.028, 0], [0.05, 0.028, 0], 0.006, BLACK, 6));
    case 'tbolt': { const t = (q.nm ?? 0) > 5 ? 1 : 0; return S(`tbolt${t}`, (g) => g.tube([0, -0.055 + t * 0.006, -0.005], [0, -0.02, -0.005], 0.006, STEEL, 6).tube([0, -0.036 + t * 0.006, -0.005], [0, -0.026 + t * 0.006, -0.005], 0.013, '#eef1f4', 6)); }
    case 'cable': return S(`cable${r2(L)}`, (g) => { g.tube([-L / 2, 0, 0], [L / 2, 0, 0], 0.0045, BLACK, 5).tube([-L / 2, 0.012, 0], [L / 2, 0.012, 0], 0.0045, '#b3281e', 5); for (let x = -L / 2 + 0.2; x < L / 2; x += 0.6) g.box(0.012, 0.035, 0.018, '#111', x, 0, 0); return g; });
    case 'pa': return S('pa', (g) => g.box(0.03, 0.05, 0.02, STEEL, 0, 0, 0.02).tube([0, -0.03, 0.02], [-0.03, -0.12, -0.03], 0.005, '#7dbb2d', 6).tube([0, -0.05, 0.012], [-0.012, -0.08, -0.008], 0.0055, YELLOW, 6));
    case 'module': return { key: 'module', mat: moduleMat, make: moduleGeo };
    case 'plug': { const b = q.bad ? 0.012 : 0; return S(`plug${b}`, (g) => g.tube([-0.06, 0, 0], [-b, 0, 0], 0.009, BLACK).tube([b, 0, 0], [0.06, 0, 0], 0.011, BLACK).tube([-0.013 - b, 0, 0], [-0.005 - b, 0, 0], 0.0125, '#2b6fd6')); }
    case 'endc': case 'midc': return S(p.item, (g) => { if (p.item === 'midc') g.box(0.045, 0.06, 0.006, ALU, 0, 0, 0.004); else g.box(0.03, 0.06, 0.006, ALU, 0, 0, 0.004).box(0.014, 0.06, 0.036, ALU, (p.key.endsWith('L') ? -1 : 1) * 0.012, 0, -0.014); return g.tube([0, 0, 0.004], [0, 0, 0.014], 0.008, '#e9edf0', 6); });
    case 'vent': return S(`vent${tileColor}`, (g) => g.box(0.31, 0.41, 0.014, tileColor, 0, 0.2, 0.07, [-0.1, 0, 0]).tube([0, 0.22, 0.06], [0, 0.17, 0.2], 0.06, tileColor, 14).tube([0, 0.17, 0.2], [0, 0.165, 0.215], 0.075, tileColor, 14));
    case 'bracket': return S('bracket', (g) => g.box(0.44, 0.07, 0.02, STEEL, 0, 0.12, 0.01).box(0.05, 0.4, 0.015, STEEL, -0.15, 0, 0.008).box(0.05, 0.4, 0.015, STEEL, 0.15, 0, 0.008));
    case 'inverter': return S('inverter', (g) => g.box(0.46, 0.56, 0.19, '#eef0f2', 0, 0, 0.1).box(0.46, 0.13, 0.192, '#353c44', 0, -0.215, 0.1).box(0.16, 0.08, 0.01, '#0f1720', 0, 0.12, 0.196).box(0.02, 0.02, 0.01, '#37d67a', 0.13, 0.12, 0.196).box(0.05, 0.05, 0.03, '#c0392b', -0.15, -0.2, 0.2));
    case 'battery': return S('battery', (g) => g.box(0.62, 1.05, 0.24, '#eef0f2', 0, 0, 0).box(0.62, 0.05, 0.245, '#353c44', 0, 0.2, 0).box(0.02, 0.3, 0.01, '#37d67a', 0.24, -0.1, 0.122));
    case 'mc4': return S(`mc4${p.key.slice(-1)}`, (g) => g.tube([0, 0.07, 0], [0, -0.02, 0], 0.009, BLACK).tube([0, 0.012, 0], [0, -0.004, 0], 0.013, p.key.endsWith('+') ? '#d8402c' : '#2b6fd6').tube([0, -0.02, 0], [0, -0.35, 0], 0.005, p.key.endsWith('+') ? '#b3281e' : BLACK));
    case 'label': return S('label', (g) => g.box(0.05, 0.03, 0.004, '#fff8d8', 0, 0, 0.012).box(0.036, 0.004, 0.005, '#444', 0, 0.005, 0.012).box(0.036, 0.004, 0.005, '#444', 0, -0.005, 0.012));
    case 'dc': return S('dc', (g) => g.tube([0.02, 0.17, 0.2], [0.02, 0.17, 0.235], 0.006, BLACK, 6).tube([-0.02, 0.17, 0.2], [-0.02, 0.17, 0.235], 0.006, '#b3281e', 6));
    case 'tile': { let m = tileMats.get(tileColor); if (!m) tileMats.set(tileColor, (m = new THREE.MeshStandardMaterial({ color: tileColor, roughness: 0.8 }))); return { key: `tile${tileColor}`, mat: m, make: () => tileGeometry(true) }; }
    default: return S('dummy', (g) => g.box(0.05, 0.05, 0.05, '#ff00ff'));
  }
}
function moduleGeo(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1.134, 1.762, 0.03), uv = g.attributes.uv, n = g.attributes.normal;
  // Seiten und Rückseite bekommen die Rahmenfarbe aus dem Texturrand
  for (let i = 0; i < uv.count; i++) if (n.getZ(i) < 0.5) uv.setXY(i, 0.005, 0.5);
  return g;
}

/** Bündelt alle verbauten Teile gleicher Form in je einem InstancedMesh */
export class PartRenderer {
  readonly group = new THREE.Group();
  private pools = new Map<string, { mesh: THREE.InstancedMesh; cap: number }>();
  private ghost: THREE.Mesh;
  private ghostKey = '';
  private geos = new Map<string, THREE.BufferGeometry>();
  private ghostMat = new THREE.MeshStandardMaterial({ color: '#4ade80', emissive: '#1f8f4d', emissiveIntensity: 0.55, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  constructor(private tileColor: string) {
    this.ghost = new THREE.Mesh(new THREE.BufferGeometry(), this.ghostMat);
    this.ghost.visible = false; this.ghost.renderOrder = 5; this.group.add(this.ghost);
  }
  geo(p: Slot | Part): { g: THREE.BufferGeometry; s: PartShape } {
    const s = shapeOf(p, this.tileColor);
    let g = this.geos.get(s.key);
    if (!g) { g = s.make(); this.geos.set(s.key, g); }
    return { g, s };
  }
  sync(parts: Record<string, Part>, lineDev: Record<string, number>): void {
    const by = new Map<string, Part[]>();
    for (const p of Object.values(parts)) { const k = shapeOf(p, this.tileColor).key; const a = by.get(k); if (a) a.push(p); else by.set(k, [p]); }
    for (const [k, v] of this.pools) if (!by.has(k)) v.mesh.count = 0;
    const m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion(), pos = new THREE.Vector3();
    for (const [k, list] of by) {
      let pool = this.pools.get(k);
      if (!pool || pool.cap < list.length) {
        if (pool) { this.group.remove(pool.mesh); pool.mesh.dispose(); }
        const { g, s } = this.geo(list[0]), cap = Math.max(8, Math.ceil(list.length * 1.6));
        const mesh = new THREE.InstancedMesh(g, s.mat, cap);
        mesh.castShadow = list[0].item !== 'net'; mesh.receiveShadow = true; mesh.frustumCulled = false;
        this.group.add(mesh); pool = { mesh, cap }; this.pools.set(k, pool);
      }
      list.forEach((p, i) => {
        q.set(...p.q); pos.set(...p.p);
        if (p.item === 'rail') { q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ((lineDev[p.line!] ?? 0) / 1000) * 1.5)); }
        pool!.mesh.setMatrixAt(i, m.compose(pos, q, one));
      });
      pool.mesh.count = list.length; pool.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  /** Rot: geht nicht, gelb: geht, sitzt aber schlecht, grün: passt */
  setGhost(s: Slot | null, warn = false): void {
    if (!s) { this.ghost.visible = false; return; }
    const { g, s: sh } = this.geo(s);
    if (sh.key !== this.ghostKey) { this.ghost.geometry = g; this.ghostKey = sh.key; }
    this.ghostMat.color.set(s.err ? '#f87171' : warn ? '#fbbf24' : '#4ade80'); this.ghostMat.emissive.set(s.err ? '#a01c1c' : warn ? '#a86a00' : '#1f8f4d');
    this.ghost.position.set(...s.p); this.ghost.quaternion.set(...s.q); this.ghost.visible = true;
  }
  dispose(): void { for (const p of this.pools.values()) p.mesh.dispose(); for (const g of this.geos.values()) g.dispose(); }
}
export const itemGeo = (i: Item): Slot => ({ key: i === 'mc4' ? 'mc4:S:+' : i, item: i, p: [0, 0, 0], q: [0, 0, 0, 1], a: [0, 0, 0], b: [0, 0, 0], r: 1, len: i === 'rail' ? 1.2 : i === 'holder' ? 0.9 : 0.73 });
