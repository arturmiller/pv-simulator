import * as THREE from 'three';
import type { Item } from '../sim/types';
import { itemGeo, shapeOf } from './partmesh';
import { toolGeo } from './tools';

const W = 176, H = 112;
/** Bilder fürs Inventar, einmal je Teil aus den Spielmodellen gezeichnet */
export class Icons {
  private r: THREE.WebGLRenderer | null = null; private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  private toolMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 }); private done = new Map<string, string>();
  constructor() {
    const sun = new THREE.DirectionalLight('#fff', 2.6); sun.position.set(-2, 4, 5);
    this.scene.add(new THREE.HemisphereLight('#fff', '#8d9aa5', 2.4), sun); this.cam.position.z = 8;
  }
  /** Bildadresse, oder leer, wenn der Browser keine zweite Zeichenfläche hergibt */
  get(i: Item, tile: string): string {
    const k = i === 'tile' || i === 'vent' ? `${i}${tile}` : i; let u = this.done.get(k);
    if (u === undefined) { try { u = this.draw(i, tile); } catch { u = ''; } this.done.set(k, u); }
    return u;
  }
  private draw(i: Item, tile: string): string {
    if (!this.r) { this.r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); this.r.setSize(W, H, false); }
    const t = toolGeo(i), s = t ? null : shapeOf(i === 'net' ? { ...itemGeo(i), key: 'lager' } : itemGeo(i), tile), geo = t ? t.build() : s!.make(), m = new THREE.Mesh(geo, t ? this.toolMat : s!.mat);
    // Lange Teile liegen schräg im Bild, Werkzeuge zeigen mit der Spitze nach links
    geo.computeBoundingBox(); const d = geo.boundingBox!.getSize(new THREE.Vector3());
    if (d.z > d.x * 1.3 && d.z > d.y * 1.3) m.rotation.set(0.35, 1.15, 0, 'XYZ'); else if (d.y > d.x * 3) m.rotation.set(0.2, 0.6, -0.9, 'ZXY'); else m.rotation.set(0.5, -0.5, 0);
    m.updateMatrixWorld(); const b = new THREE.Box3().setFromObject(m, true), c = b.getCenter(new THREE.Vector3()), q = b.getSize(new THREE.Vector3());
    const k = 1.08 * Math.max(q.x / W, q.y / H) / 2;
    Object.assign(this.cam, { left: c.x - k * W, right: c.x + k * W, top: c.y + k * H, bottom: c.y - k * H, near: 0.01, far: 40 }); this.cam.position.z = b.max.z + 5; this.cam.updateProjectionMatrix();
    this.scene.add(m); this.r.render(this.scene, this.cam); const u = this.r.domElement.toDataURL(); this.scene.remove(m); geo.dispose();
    return u;
  }
}
