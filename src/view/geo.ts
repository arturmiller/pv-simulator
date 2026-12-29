import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

/** Sammelt eingefärbte Grundkörper und verschmilzt sie zu einer Geometrie */
export class Geo {
  private list: THREE.BufferGeometry[] = [];
  private push(g: THREE.BufferGeometry, color: THREE.ColorRepresentation): this {
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.list.push(g);
    return this;
  }
  box(w: number, h: number, d: number, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, rot?: [number, number, number]): this {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
    g.translate(x, y, z);
    return this.push(g, color);
  }
  tube(a: [number, number, number], b: [number, number, number], r: number, color: THREE.ColorRepresentation, seg = 8, r2 = r): this {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r2, r, d.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return this.push(g, color);
  }
  torus(r: number, t: number, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, ry = 0): this {
    const g = new THREE.TorusGeometry(r, t, 6, 14);
    g.rotateY(ry); g.translate(x, y, z);
    return this.push(g, color);
  }
  sphere(r: number, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, seg = 8): this {
    const g = new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2)); g.translate(x, y, z);
    return this.push(g, color);
  }
  build(): THREE.BufferGeometry { return mergeGeometries(this.list, false)!; }
}

export const TILE_LEN = 0.42;
export const TILE_ZU = 0.032;
export const TILE_ZL = 0.075;
/** Querschnitt einer Flachdachpfanne: flaches Pfannental, Wulst auf einer Seite */
export function tileProfile(x: number): number {
  const d = x - 0.105;
  const roll = Math.abs(d) < 0.055 ? 0.036 * Math.cos((Math.PI * d) / 0.11) ** 2 : 0;
  const lip = x < -0.13 ? 0.012 * ((-0.13 - x) / 0.03) : 0;
  return roll + lip;
}
export function tileGeometry(withNose: boolean): THREE.BufferGeometry {
  const s = new THREE.Shape(), n = 26, x0 = -0.158, x1 = 0.162, th = 0.013;
  for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n, y = tileProfile(x) + th; if (i) s.lineTo(x, y); else s.moveTo(x, y); }
  for (let i = n; i >= 0; i--) { const x = x0 + ((x1 - x0) * i) / n; s.lineTo(x, tileProfile(x)); }
  let g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(s, { depth: TILE_LEN, bevelEnabled: false, steps: 1 });
  g.rotateX(Math.PI / 2); g.translate(0, TILE_LEN, 0);
  g = toCreasedNormals(g, 0.7);
  g.deleteAttribute('uv');
  const parts = [g];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => { const b = new THREE.BoxGeometry(w, h, d).toNonIndexed(); b.deleteAttribute('uv'); b.translate(x, y, z); parts.push(b); };
  if (withNose) box(0.28, 0.024, 0.02, 0, 0.012, -0.009);
  // Aufhängenasen am oberen Rand
  box(0.03, 0.015, 0.02, -0.08, TILE_LEN - 0.03, -0.009); box(0.03, 0.015, 0.02, 0.03, TILE_LEN - 0.03, -0.009);
  return mergeGeometries(parts, false)!;
}

export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
export function noiseTex(base: string, spread: number, size = 256, repeat: [number, number] = [1, 1], dots = 9000): THREE.CanvasTexture {
  return canvasTex(size, size, (c) => {
    c.fillStyle = base; c.fillRect(0, 0, size, size);
    for (let i = 0; i < dots; i++) {
      const l = Math.random() < 0.5 ? 0 : 255;
      c.fillStyle = `rgba(${l},${l},${l},${Math.random() * spread})`;
      const r = Math.random() * 3 + 0.5; c.fillRect(Math.random() * size, Math.random() * size, r, r);
    }
  }, repeat);
}
